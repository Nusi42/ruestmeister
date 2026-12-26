/**
 * How far a farm run is and how far it still goes (`docs/farm-spec.md`,
 * "The page", Running), counted ONLY from this run so far: the battles played, the
 * time they took, the energy they spent, and what each stop rule gained
 * since the farm's first look. Nothing stored and no plan, so before the
 * first battle there is no estimate. Pure.
 */
import type { StopRule } from "./model";
import type { FarmRunState } from "./run";
import { MINUTE_MS } from "../timeUnits";
import { FAIL_RULES, progress, type EventNow, type StopCounters } from "./stop";

/** The counters and events as one look read them. */
export interface Look {
  counters: StopCounters;
  events: EventNow[];
}

export interface PaceInput {
  stop: readonly StopRule[];
  /** Battles the farm played. */
  battles: number;
  /** Energy the run spent, and its budget (null: no limit). */
  energy: number;
  budget: number | null;
  /** When the farm started, and when its last battle ended (ms). */
  startedMs: number;
  battleEndedMs: number | null;
  /** The farm's first look, before its first battle, and its last. */
  first: Look | null;
  last: Look | null;
}

export interface Pace {
  /** ≈ battles in all, those played included; null: nothing counts it yet. */
  total: number | null;
  /** ≈ ms still to play; null: unknown. */
  leftMs: number | null;
}

const NONE: Pace = { total: null, leftMs: null };

export function farmPace(p: PaceInput, nowMs: number): Pace {
  const b = p.battles;
  if (b <= 0 || p.battleEndedMs == null) return NONE;
  const perMs = Math.max(0, p.battleEndedMs - p.startedMs) / b;
  // The battles each rule still needs at this run's pace; the first met ends
  // the farm, so the fewest count.
  const lefts: number[] = [];
  if (p.budget != null && p.energy > 0)
    lefts.push(Math.floor((p.budget - p.energy) / (p.energy / b)));
  for (const rule of p.stop) {
    if (rule.kind === "battles") lefts.push(rule.count - b);
    else if (rule.kind === "minutes") {
      if (perMs > 0)
        lefts.push(Math.ceil((rule.count * MINUTE_MS - (nowMs - p.startedMs)) / perMs));
    } else if (!(rule.kind in FAIL_RULES) && p.first && p.last) {
      const now = progress(rule, p.last.counters, p.last.events);
      const was = progress(rule, p.first.counters, p.first.events);
      const gained = now && was ? now.now - was.now : 0;
      if (now && gained > 0) lefts.push(Math.ceil(((now.target - now.now) * b) / gained));
    }
  }
  if (!lefts.length) return NONE;
  const left = Math.max(0, Math.min(...lefts));
  return { total: b + left, leftMs: perMs > 0 ? left * perMs : null };
}

/** A run's pace as the Runs tab and its strip show it: the battles played
 *  over all farms, the battle `n` playing now (once over, the last played),
 *  and the playing farm's estimate as of its last battle, so it moves when a
 *  battle lands and not between. Never fewer battles than `n`. */
export function runPace(run: FarmRunState): Pace & { played: number; n: number } {
  const farm = run.at == null ? null : run.list[run.at]!;
  const tally = run.at == null ? null : run.farms[run.at]!;
  const played = run.farms.reduce((n, f) => n + f.battles, 0);
  const n = run.done ? played : (tally?.battles ?? 0) + 1;
  if (run.done || !farm || !tally || run.farmStartedMs == null) return { ...NONE, played, n };
  const pace = farmPace(
    {
      stop: farm.stop,
      battles: tally.battles,
      energy: run.energy,
      budget: run.budget,
      startedMs: run.farmStartedMs,
      battleEndedMs: run.battleEndedMs,
      first: run.first,
      last: run.counters && { counters: run.counters, events: run.events },
    },
    run.battleEndedMs ?? run.farmStartedMs,
  );
  return { ...pace, total: pace.total == null ? null : Math.max(pace.total, n), played, n };
}
