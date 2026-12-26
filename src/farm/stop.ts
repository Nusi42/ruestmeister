/**
 * Stop rules (`docs/farm-spec.md`, "Stop rules"): which rule ends a farm now, and how
 * far each one is for the bars. Pure: the run passes its counters and the
 * events as read this cycle.
 */
import type { FarmRunWhy, StopRule } from "./model";

export interface StopCounters {
  battles: number;
  energySpent: number;
  /** Minutes since the farm started — the run computes it from its clock. */
  minutes: number;
  lossesInRow: number;
  /** Battles in a row without a point of an event the farm stops at. */
  noPointsInRow: number;
  goalsDone: number;
  goalsTotal: number;
  /** Champions on the farm still below their target level; on a masteries
   *  farm, those who still lack masteries. */
  stillLeveling: number;
  /** Silver held now minus silver held at the farm's start; null when
   *  either read failed (the silver rule then never ends the farm). */
  silverGained: number | null;
  /** The same for each potion the potion rule lists, by resource id. */
  potionsGained: Record<string, number> | null;
}

/** A farm's counters before its first battle. */
export const ZERO_COUNTERS: StopCounters = {
  battles: 0,
  energySpent: 0,
  minutes: 0,
  lossesInRow: 0,
  noPointsInRow: 0,
  goalsDone: 0,
  goalsTotal: 0,
  stillLeveling: 0,
  silverGained: 0,
  potionsGained: {},
};

/** The rules that end a run as failed, and the why each gives. They bound a
 *  streak, so none of them says how far a farm is. */
export const FAIL_RULES: { readonly [K in StopRule["kind"]]?: FarmRunWhy } = {
  lossesInRow: "lossStreak",
  noPointsInRow: "noPoints",
};

/** One event or tournament as read live. A gone event is simply absent. */
export interface EventNow {
  id: number;
  ended: boolean;
  points: number;
  /** `id` is the milestone's 1-based place in the band, as `StopRule.milestone` stores it. */
  milestones: { id: number; points: number }[];
}

export type StopWhy = "met" | "ended";

const milestonePoints = (ev: EventNow, id: number) =>
  ev.milestones.find((m) => m.id === id)?.points;

function check(rule: StopRule, c: StopCounters, events: EventNow[]): StopWhy | null {
  switch (rule.kind) {
    case "eventPoints": {
      const ev = events.find((e) => e.id === rule.eventId);
      if (!ev || ev.ended) return "ended";
      // A milestone this band does not list is never reached: no guessing.
      const target = milestonePoints(ev, rule.milestone);
      return target !== undefined && ev.points >= target ? "met" : null;
    }
    case "eventTarget": {
      const ev = events.find((e) => e.id === rule.eventId);
      if (!ev || ev.ended) return "ended";
      return ev.points >= rule.points ? "met" : null;
    }
    case "goalsMet":
      return c.goalsTotal > 0 && c.goalsDone >= c.goalsTotal ? "met" : null;
    case "battles":
      return c.battles >= rule.count ? "met" : null;
    case "minutes":
      return c.minutes >= rule.count ? "met" : null;
    case "lossesInRow":
      return c.lossesInRow >= rule.count ? "met" : null;
    case "noPointsInRow":
      return c.noPointsInRow >= rule.count ? "met" : null;
    case "silverGained":
      return c.silverGained != null && c.silverGained >= rule.count ? "met" : null;
    case "potionsGained": {
      const gained = c.potionsGained;
      if (gained == null) return null;
      return Object.entries(rule.counts).every(([id, n]) => (gained[id] ?? 0) >= n) ? "met" : null;
    }
    case "allMaxLevel":
      return c.stillLeveling === 0 ? "met" : null;
  }
}

/** The battles in a row without an event point, after `battles` more. They
 *  count only where a battle itself should score (`expected`): one that only
 *  levels champions may bring none for a while and be right. */
export const noPointsNext = (
  row: number,
  p: { battles: number; gained: boolean; expected: boolean },
): number => (p.gained ? 0 : p.expected ? row + p.battles : row);

/** The first rule met, in the farm's order, and why. */
export function firstMet(
  rules: StopRule[],
  counters: StopCounters,
  events: EventNow[],
): { rule: StopRule; why: StopWhy } | null {
  for (const rule of rules) {
    const why = check(rule, counters, events);
    if (why) return { rule, why };
  }
  return null;
}

/** What one NORMAL battle (no Super Raid) brings on average. A number not
 *  known yet is left out. */
export interface OneBattle {
  /** Points by event id. */
  points: Record<number, number>;
  silver?: number;
  /** Potions by resource id. */
  potions: Record<string, number>;
}

/** Whether one normal battle already brings a counting rule to its end: a
 *  Super Raid would then spend its second half for nothing. Battles, time
 *  and losses count no gain, so they never ask for a normal battle. */
export function oneBattleEnds(
  rules: StopRule[],
  c: StopCounters,
  events: EventNow[],
  one: OneBattle,
): boolean {
  return rules.some((rule) => {
    if (rule.kind === "potionsGained") {
      const gained = c.potionsGained;
      return (
        gained != null &&
        Object.entries(rule.counts).every(
          ([id, n]) => n - (gained[id] ?? 0) <= Math.ceil(one.potions[id] ?? 0),
        )
      );
    }
    const per =
      rule.kind === "silverGained"
        ? one.silver
        : rule.kind === "eventPoints" || rule.kind === "eventTarget"
          ? one.points[rule.eventId]
          : undefined;
    const at = per ? progress(rule, c, events) : null;
    return !!per && !!at && at.target - at.now <= per;
  });
}

/** Where a rule's bar stands. null = no bar (gone event, unknown milestone,
 *  "nobody left to level", silver or potions not read). */
export function progress(
  rule: StopRule,
  c: StopCounters,
  events: EventNow[],
): { now: number; target: number } | null {
  switch (rule.kind) {
    case "eventPoints": {
      const ev = events.find((e) => e.id === rule.eventId);
      const target = ev && milestonePoints(ev, rule.milestone);
      return ev && target !== undefined ? { now: ev.points, target } : null;
    }
    case "eventTarget": {
      const ev = events.find((e) => e.id === rule.eventId);
      return ev ? { now: ev.points, target: rule.points } : null;
    }
    case "goalsMet":
      return { now: c.goalsDone, target: c.goalsTotal };
    case "battles":
      return { now: c.battles, target: rule.count };
    case "minutes":
      return { now: c.minutes, target: rule.count };
    case "lossesInRow":
      return { now: c.lossesInRow, target: rule.count };
    case "noPointsInRow":
      return { now: c.noPointsInRow, target: rule.count };
    case "silverGained":
      return c.silverGained == null
        ? null
        : { now: Math.max(0, c.silverGained), target: rule.count };
    case "potionsGained": {
      const gained = c.potionsGained;
      if (gained == null) return null;
      // Never past a potion's own number: plenty of one hides no other.
      const rows = Object.entries(rule.counts);
      return {
        now: rows.reduce((sum, [id, n]) => sum + Math.min(n, Math.max(0, gained[id] ?? 0)), 0),
        target: rows.reduce((sum, [, n]) => sum + n, 0),
      };
    }
    case "allMaxLevel":
      return null;
  }
}
