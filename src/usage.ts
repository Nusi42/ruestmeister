// When a piece of gear or a champion was last used in a counted fight —
// the Rust usage record (`src-tauri/src/usage.rs`), shipped in the store
// dump. Recorded fights count, and the quick and background battles the app
// played itself.

import { DAY_MS } from "./timeUnits";

/** One piece's or champion's use, as stored. */
export type UsageEntry = {
  /** When the last counted fight started (ms). */
  lastMs: number;
  /** Counted fights it was in (recorded, or played by the app unrecorded). */
  fights: number;
  /** Where the last fight ran (0 = unknown). */
  stageId: number;
  /** Who wore the piece in the last fight (roster id; 0 = unknown). */
  heroId: number;
  /** That champion's type id, so a sold wearer still has a name. */
  typeId: number;
};

export type Usage = {
  /** Piece id → use. */
  pieces: Map<number, UsageEntry>;
  /** Champion roster id → use. */
  champions: Map<number, UsageEntry>;
};

export const NO_USAGE: Usage = { pieces: new Map(), champions: new Map() };

function entries(raw: unknown): Map<number, UsageEntry> {
  const out = new Map<number, UsageEntry>();
  if (raw == null || typeof raw !== "object") return out;
  for (const [id, v] of Object.entries(raw as Record<string, Partial<UsageEntry>>)) {
    const n = Number(id);
    if (!Number.isFinite(n) || v == null) continue;
    out.set(n, {
      lastMs: Number(v.lastMs) || 0,
      fights: Number(v.fights) || 0,
      stageId: Number(v.stageId) || 0,
      heroId: Number(v.heroId) || 0,
      typeId: Number(v.typeId) || 0,
    });
  }
  return out;
}

/** The record's one decoder: anything unreadable is an empty record. */
export function decodeUsage(raw: unknown): Usage {
  const r = (raw ?? {}) as { pieces?: unknown; champions?: unknown };
  return { pieces: entries(r.pieces), champions: entries(r.champions) };
}

/** The last day of each bucket that has one. */
export const USAGE_DAYS = { week: 7, month: 30, quarter: 90 } as const;

/** The Last used filter's buckets, apart from each other so every one has
 *  a count: never, within 7 days, 8 to 30, 31 to 90, older. Ticking several
 *  gives their union — SFC's "within 30 days" is the first three ticked. */
export const USAGE_BUCKETS = ["never", "week", "month", "quarter", "older"] as const;
export type UsageBucket = (typeof USAGE_BUCKETS)[number];

export function usageBucket(lastMs: number, nowMs: number): UsageBucket {
  if (lastMs <= 0) return "never";
  const days = (nowMs - lastMs) / DAY_MS;
  return days <= USAGE_DAYS.week
    ? "week"
    : days <= USAGE_DAYS.month
      ? "month"
      : days <= USAGE_DAYS.quarter
        ? "quarter"
        : "older";
}

/** How fresh a last use is: the mark's colour, read off the filter's
 *  buckets so the two never disagree. Within 30 days is recent, past 90 is
 *  stale, between is neither; never used is its own state. */
const FRESHNESS = {
  never: "never",
  week: "recent",
  month: "recent",
  quarter: "plain",
  older: "stale",
} as const satisfies Record<UsageBucket, string>;
export function usageFreshness(lastMs: number, nowMs: number) {
  return FRESHNESS[usageBucket(lastMs, nowMs)];
}
