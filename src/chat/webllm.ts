/**
 * WebLLM in this app: a model the user downloads once (into the webview's
 * cache, `%LOCALAPPDATA%\ruestmeister-webview`) and runs on the GPU through
 * WebGPU, in a worker of the chat window (`llmWorker.ts`). No key, no
 * vendor, nothing leaves the PC after the download.
 *
 * The one place the `@mlc-ai/web-llm` API is spoken. The chat sees a
 * `LocalModel` with an OpenAI-shaped `complete`/`stream`, a probe for the
 * GPU, and the cache's download/remove.
 */
import {
  CreateWebWorkerMLCEngine,
  deleteModelAllInfoInCache,
  hasModelInCache,
  prebuiltAppConfig,
  type ChatCompletion,
  type ChatCompletionChunk,
  type ChatCompletionRequest,
  type InitProgressReport,
  type WebWorkerMLCEngine,
} from "@mlc-ai/web-llm";

export type GpuInfo = {
  vendor: string;
  architecture: string;
  description: string;
  /** The biggest single buffer the adapter allows, in MB — the one number
   *  WebGPU gives that bounds a model's weights. */
  maxBufferMB: number;
};

/** The slice of WebGPU this probe reads. Declared here rather than pulling
 *  in `@webgpu/types` for three fields: the engine speaks WebGPU itself. */
type GpuLike = {
  requestAdapter(): Promise<{
    info: { vendor: string; architecture: string; description: string };
    limits: { maxBufferSize: number };
  } | null>;
};

/** What this PC can run a model on, or null when WebGPU is not there. */
export async function probeGpu(): Promise<GpuInfo | null> {
  const gpu = (navigator as Navigator & { gpu?: GpuLike }).gpu;
  if (!gpu) return null;
  try {
    const adapter = await gpu.requestAdapter();
    if (!adapter) return null;
    const info = adapter.info;
    return {
      vendor: info.vendor,
      architecture: info.architecture,
      description: info.description,
      maxBufferMB: Math.round(adapter.limits.maxBufferSize / (1024 * 1024)),
    };
  } catch {
    return null;
  }
}

export type LoadProgress = InitProgressReport;

/** The message a cancelled `load` rejects with — a marker the caller
 *  compares against, never shown: a cancel is not a failure to report. */
export const LOAD_CANCELLED = "load-cancelled";

/** Whether the weights are already in the cache (a load then costs only the
 *  GPU upload, no download). */
export function isDownloaded(modelId: string): Promise<boolean> {
  return hasModelInCache(modelId, prebuiltAppConfig);
}

/** Drops the weights from the cache. The next load downloads them again. */
export function removeDownload(modelId: string): Promise<void> {
  return deleteModelAllInfoInCache(modelId, prebuiltAppConfig);
}

/** A loaded model: one engine in one worker, answering OpenAI-shaped
 *  requests. `unload` frees the GPU and ends the worker. */
export class LocalModel {
  private constructor(
    readonly id: string,
    readonly contextWindow: number,
    private readonly engine: WebWorkerMLCEngine,
    private readonly worker: Worker,
  ) {}

  /** Downloads (when not cached) and loads `modelId` with the given context
   *  window — the KV cache is what grows with it, so a smaller window fits
   *  a smaller card. `onProgress` sees the shard fetches, then the load.
   *
   *  `cancel` ends it: MLC has no abort for a reload, so the only way out is
   *  to end the worker doing the fetching — the promise then rejects with
   *  `LOAD_CANCELLED`. Shards already written stay in the cache, so a
   *  cancelled download resumes rather than restarts. */
  static load(
    modelId: string,
    contextWindow: number,
    onProgress: (report: LoadProgress) => void,
  ): { promise: Promise<LocalModel>; cancel: () => void } {
    const worker = new Worker(new URL("./llmWorker.ts", import.meta.url), { type: "module" });
    let cancelled = false;
    const promise = CreateWebWorkerMLCEngine(
      worker,
      modelId,
      { appConfig: prebuiltAppConfig, initProgressCallback: onProgress },
      { context_window_size: contextWindow },
    ).then(
      (engine) => {
        // The cancel landed while the engine was finishing: honour it.
        if (cancelled) {
          worker.terminate();
          throw new Error(LOAD_CANCELLED);
        }
        return new LocalModel(modelId, contextWindow, engine, worker);
      },
      (e) => {
        worker.terminate();
        throw cancelled ? new Error(LOAD_CANCELLED) : e;
      },
    );
    return {
      promise,
      cancel: () => {
        cancelled = true;
        // Ending the worker is what makes the pending call reject.
        worker.terminate();
      },
    };
  }

  complete(request: ChatCompletionRequest): Promise<ChatCompletion> {
    return this.engine.chat.completions.create({ ...request, stream: false });
  }

  async *stream(request: ChatCompletionRequest): AsyncIterable<ChatCompletionChunk> {
    const chunks = await this.engine.chat.completions.create({ ...request, stream: true });
    for await (const chunk of chunks) yield chunk;
  }

  /** Stops whatever is generating; the pending call ends with what it had. */
  interrupt(): void {
    this.engine.interruptGenerate();
  }

  async unload(): Promise<void> {
    try {
      await this.engine.unload();
    } finally {
      this.worker.terminate();
    }
  }
}
