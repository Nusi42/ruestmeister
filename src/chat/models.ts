/**
 * The models the chat offers: a curated slice of MLC's prebuilt list, in
 * four tiers, with what the list itself does not say — how a model calls a
 * tool, and what it is for. Sizes, VRAM and context come from the list at
 * run time (`prebuiltAppConfig`), never typed here, so an upgraded
 * `@mlc-ai/web-llm` moves the numbers by itself.
 *
 * "Show all" unfolds the rest of the list for the curious; a model not in
 * `CURATED` is offered as tier `other` with schema tool calls.
 */
import {
  functionCallingModelIds,
  ModelType,
  prebuiltAppConfig,
  type ModelRecord,
} from "@mlc-ai/web-llm";
import type { I18nKey } from "../i18n";
import type { GpuInfo } from "./webllm";

export type ModelTier = "tiny" | "light" | "balanced" | "strong" | "other";
/** How the chat gets a tool call out of the model: its own tool-call format
 *  (`native`, models trained for it — the loop hands them the tools on the
 *  request) or a constrained JSON answer (`schema`, every model). */
export type ToolUse = "native" | "schema";

export type ModelChoice = {
  id: string;
  tier: ModelTier;
  toolUse: ToolUse;
  /** The list's own numbers. */
  vramMB: number;
  contextWindow: number;
  lowResource: boolean;
  /** What the picker says it is for — a catalog key. */
  forKey: I18nKey;
};

/** The curated ids, in picker order (strongest first within a tier). */
// MLC's prebuilt list stops at the 9B class (~6.5 GB) below its one 70B
// (31 GB): there is nothing for a 16 or 24 GB card to fill itself with, so
// the strong tier IS the ceiling for those cards too (checked).
const CURATED: { id: string; tier: ModelTier; forKey: I18nKey }[] = [
  { id: "Qwen3.5-9B-q4f16_1-MLC", tier: "strong", forKey: "chat.forStrong" },
  { id: "gemma-2-9b-it-q4f16_1-MLC", tier: "strong", forKey: "chat.forStrong" },
  { id: "Qwen3-8B-q4f16_1-MLC", tier: "strong", forKey: "chat.forStrong" },
  { id: "Hermes-3-Llama-3.1-8B-q4f16_1-MLC", tier: "strong", forKey: "chat.forStrong" },
  { id: "Llama-3.1-8B-Instruct-q4f16_1-MLC", tier: "strong", forKey: "chat.forStrong" },
  { id: "Qwen2.5-7B-Instruct-q4f16_1-MLC", tier: "strong", forKey: "chat.forStrong" },
  { id: "Qwen3.5-4B-q4f16_1-MLC", tier: "balanced", forKey: "chat.forBalanced" },
  { id: "Qwen3-4B-q4f16_1-MLC", tier: "balanced", forKey: "chat.forBalanced" },
  { id: "Phi-4-mini-instruct-q4f16_1-MLC", tier: "balanced", forKey: "chat.forBalanced" },
  { id: "Qwen2.5-3B-Instruct-q4f16_1-MLC", tier: "balanced", forKey: "chat.forBalanced" },
  { id: "Llama-3.2-3B-Instruct-q4f16_1-MLC", tier: "balanced", forKey: "chat.forBalanced" },
  { id: "Qwen3.5-2B-q4f16_1-MLC", tier: "light", forKey: "chat.forLight" },
  { id: "Qwen3-1.7B-q4f16_1-MLC", tier: "light", forKey: "chat.forLight" },
  { id: "Qwen2.5-1.5B-Instruct-q4f16_1-MLC", tier: "light", forKey: "chat.forLight" },
  { id: "Llama-3.2-1B-Instruct-q4f16_1-MLC", tier: "light", forKey: "chat.forLight" },
  { id: "Qwen3.5-0.8B-q0f16-MLC", tier: "tiny", forKey: "chat.forTiny" },
  { id: "Qwen2.5-0.5B-Instruct-q4f16_1-MLC", tier: "tiny", forKey: "chat.forTiny" },
  { id: "SmolLM2-360M-Instruct-q4f16_1-MLC", tier: "tiny", forKey: "chat.forTiny" },
];

const DEFAULT_CONTEXT = 4096;

function choiceOf(record: ModelRecord, tier: ModelTier, forKey: I18nKey): ModelChoice {
  return {
    id: record.model_id,
    tier,
    toolUse: functionCallingModelIds.includes(record.model_id) ? "native" : "schema",
    vramMB: Math.round(record.vram_required_MB ?? 0),
    contextWindow: record.overrides?.context_window_size ?? DEFAULT_CONTEXT,
    lowResource: record.low_resource_required === true,
    forKey,
  };
}

/** The curated models that the shipped MLC list still knows, in order. */
export function curatedModels(): ModelChoice[] {
  const byId = new Map(prebuiltAppConfig.model_list.map((r) => [r.model_id, r]));
  return CURATED.flatMap(({ id, tier, forKey }) => {
    const record = byId.get(id);
    return record ? [choiceOf(record, tier, forKey)] : [];
  });
}

/** Every other model in the list — chat models only, the curated ones left
 *  out — for the "show all" fold. */
export function otherModels(): ModelChoice[] {
  const curated = new Set(CURATED.map((c) => c.id));
  return prebuiltAppConfig.model_list
    .filter(
      (r) => !curated.has(r.model_id) && (r.model_type == null || r.model_type === ModelType.LLM),
    )
    .map((r) => choiceOf(r, "other", "chat.forOther"));
}

export function modelChoice(id: string): ModelChoice | undefined {
  return [...curatedModels(), ...otherModels()].find((m) => m.id === id);
}

export type Fit = "fits" | "tight" | "tooBig" | "unknown";

/** Whether a model fits this PC. WebGPU does not report VRAM, so the answer
 *  rests on what the user said the card has (`vramGB`), and falls back to
 *  the list's own low-resource flag when they said nothing. */
export function fitOf(model: ModelChoice, gpu: GpuInfo | null, vramGB: number | null): Fit {
  if (!gpu) return "tooBig";
  if (vramGB != null) {
    const have = vramGB * 1024;
    if (model.vramMB <= have * 0.8) return "fits";
    if (model.vramMB <= have) return "tight";
    return "tooBig";
  }
  if (model.vramMB > gpu.maxBufferMB * 4) return "tooBig";
  return model.lowResource ? "fits" : "unknown";
}
