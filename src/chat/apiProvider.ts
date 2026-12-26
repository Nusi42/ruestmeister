/**
 * The chat's OTHER brain: an OpenAI-shaped chat API — OpenAI, OpenRouter,
 * Ollama, LM Studio — behind the same `Completion` seam the local model
 * serves (`loop.ts`). The request goes through Rust (`llm_request`): the key
 * lives in the config on this machine and never enters the webview.
 *
 * Schema mode rides the API's own structured output (`json_schema`); a
 * server that does not know it gets a second try with `json_object`, which
 * every OpenAI-shaped server has, plus the schema spelled out in the prompt.
 * Tool calls go native first (`tools` on the request); a server or model
 * that refuses them answers null once and the loop stays in schema mode.
 */
import { api } from "../api";
import { nativeTools, type Completion, type NativeCompletion, type PromptMessage } from "./loop";

export type ApiSettings = { url: string; model: string; contextWindow: number };

/** The saved API settings, when a URL is set. */
export async function apiSettings(): Promise<ApiSettings | null> {
  const c = await api.getConfig();
  if (!c.agent.api_url.trim()) return null;
  return { url: c.agent.api_url, model: c.agent.api_model, contextWindow: c.agent.api_context };
}

type ApiMessage = {
  content?: unknown;
  tool_calls?: { function?: { name?: unknown; arguments?: unknown } }[];
};

function messageOf(response: unknown): ApiMessage {
  const r = response as { choices?: { message?: ApiMessage }[] };
  return r.choices?.[0]?.message ?? {};
}

function textOf(response: unknown): string {
  const content = messageOf(response).content;
  return typeof content === "string" ? content : "";
}

/** The first tool call off an OpenAI-shaped message, arguments parsed. */
export function toolCallOf(
  message: ApiMessage,
): { name: string; args: Record<string, unknown> } | null {
  const fn = message.tool_calls?.[0]?.function;
  if (!fn || typeof fn.name !== "string") return null;
  let args: Record<string, unknown> = {};
  if (typeof fn.arguments === "string") {
    try {
      const v = JSON.parse(fn.arguments);
      if (v && typeof v === "object") args = v as Record<string, unknown>;
    } catch {
      // Unparseable arguments: the tool gets none and reports what it misses.
    }
  } else if (fn.arguments && typeof fn.arguments === "object") {
    args = fn.arguments as Record<string, unknown>;
  }
  return { name: fn.name, args };
}

export function apiNativeCompletion(model: string): NativeCompletion {
  let refused = false;
  return async (messages, tools) => {
    if (refused) return null;
    try {
      const m = messageOf(
        await api.llmRequest({
          model,
          messages,
          temperature: 0.2,
          tools: nativeTools(tools),
          tool_choice: "auto",
        }),
      );
      return { say: typeof m.content === "string" ? m.content : "", call: toolCallOf(m) };
    } catch {
      refused = true;
      return null;
    }
  };
}

export function apiCompletion(model: string): Completion {
  return async (messages: PromptMessage[], schema: object | null) => {
    const base = { model, messages, temperature: 0.2 };
    if (!schema) return textOf(await api.llmRequest(base));
    try {
      return textOf(
        await api.llmRequest({
          ...base,
          response_format: { type: "json_schema", json_schema: { name: "answer", schema } },
        }),
      );
    } catch {
      // Older servers: plain JSON mode, the shape asked for in words.
      const asked: PromptMessage[] = [
        ...messages,
        {
          role: "user",
          content: `Answer with one JSON object matching ${JSON.stringify(schema)}.`,
        },
      ];
      return textOf(
        await api.llmRequest({
          ...base,
          messages: asked,
          response_format: { type: "json_object" },
        }),
      );
    }
  };
}
