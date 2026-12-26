// The Web Worker that hosts the WebLLM engine (`webllm.ts`): inference runs
// here, off the chat window's main thread, so tokens stream while the
// window stays responsive. Nothing but the handler — the engine's own
// message protocol is the whole file.
import { WebWorkerMLCEngineHandler } from "@mlc-ai/web-llm";

const handler = new WebWorkerMLCEngineHandler();
self.onmessage = (msg: MessageEvent) => {
  handler.onmessage(msg);
};
