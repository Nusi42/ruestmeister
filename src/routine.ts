// A ROUTINE — battles in a queue: steps played one after another (the
// "Routine" level of docs/battle-runs.md). A step is a team at its own place
// ×N, an arena step that picks its own enemies (src/arenaPlan.ts), or a key
// leg that spends a place's keys (src/keyLegs.ts).
// Stored per account in the store family `routines`; `decodeRoutines` is its
// ONE loader.

import { isArenaKind } from "./arenaLog";
import { num, nums } from "./decode";
import {
  LEG_WAYS,
  TAG_WAYS,
  newArenaStep,
  type ArenaStepSettings,
  type ArenaTeamWay,
  type StepAt,
} from "./arenaPlan";
import {
  decodeKeyStep,
  keyStepEquips,
  maxMinutesOf,
  waysOf,
  wholeHours,
  type KeyStep,
} from "./keyLegs";
import { uid } from "./model";
import type { FarmRun } from "./farm/model";
import { decodeGearSettings } from "./farm/store";
import { normalizeFightHow, prePlaysByIdOf, type FightHow } from "./plans";

export type TeamStep = {
  id: string;
  k: "team";
  /** `Teams` id — its place, plan and battle goal are read at run time. */
  teamId: string;
  /** Battles; 0 = until stopped. */
  times: number;
  stopAfterMisses: number;
  /** How it fights — the leg's own (a team stores
   *  no way). */
  how: FightHow;
  skipped: boolean;
  /** Before each battle, equip the team's saved gear. */
  gear: boolean;
  /** A battle still on after this many minutes is given up; null = no limit. */
  maxMinutes: number | null;
  /** What happens to the gear the step brings in; none = nothing. */
  newGear?: FarmRun["gear"];
};

/** An arena step brings in no gear: it never handles any. */
export type ArenaStep = {
  id: string;
  k: "arena";
  skipped: boolean;
  newGear?: never;
} & ArenaStepSettings;

/** The steps whose battles drop gear, so their dialog offers to upgrade and
 *  sell it: off until switched on. */
export const NEW_GEAR_STEPS = [
  "team",
  "cursedCity",
  "clanBoss",
  "grimForest",
  "liveArena",
] as const;
export const NEW_GEAR_OFF: FarmRun["gear"] = {
  upgrade: { on: false, to: 8, bySellfile: true },
  sell: { on: false, order: "sellThenUpgrade" },
};

export type RoutineStep = TeamStep | ArenaStep | KeyStep;

/** Whether a step puts saved gear on before it plays. */
export const stepEquips = (step: RoutineStep): boolean =>
  step.k === "team" || step.k === "arena" ? step.gear : keyStepEquips(step);

export type Routine = {
  id: string;
  name: string;
  steps: RoutineStep[];
  /** When a step cannot start (no energy, no tokens, a place locked). */
  cantStart: "skip" | "stop";
  /** Gems the whole routine may spend per day (UTC), every arena step together. */
  gemsPerDay: number;
  /** When the run ends — done, Stop, Finish or a failed leg — every
   *  champion whose gear a leg changed wears again what she wore when it began. */
  restoreGear: boolean;
  /** The ends that shut the PC down once the run is over; empty = never. */
  shutdownOn: RoutineEnd[];
  /** Where Windows refuses that shutdown because it is locked: by force,
   *  which closes every program and loses unsaved work. */
  shutdownLocked: boolean;
};

export type Routines = { list: Routine[]; currentId: string | null };

/** How a routine run ended, as its shut-down setting asks:
 *  every step played, a step could not start, a step failed.
 *  Stop and Finish are none of these and never shut the PC down. */
export const ROUTINE_ENDS = ["done", "cantStart", "failed"] as const;
export type RoutineEnd = (typeof ROUTINE_ENDS)[number];

/** How long each shut-down question waits for an answer (then: yes) — the
 *  hover names these, so they are said once. */
export const SHUTDOWN_ASK_MS = { start: 10_000, end: 60_000 } as const;

/** A run's end from its steps' endings: the worst one counts. A step the
 *  user ended (`you`: a Stop, Finish or the battle's own Stop) is none of
 *  them — null, so the run never shuts the PC down. */
export function routineEndOf(endings: readonly (string | null)[]): RoutineEnd | null {
  if (endings.includes("you")) return null;
  return endings.includes("failed")
    ? "failed"
    : endings.includes("cantStart")
      ? "cantStart"
      : "done";
}

/** The routine cut down to one of its steps, for "Play only this step":
 *  that step, played even while set aside, and the routine's end steps
 *  (gear back) as they are — but the PC shuts down only when `shutDown`
 *  says so. Null when the step is gone. */
export function onlyStepOf(routine: Routine, stepId: string, shutDown: boolean): Routine | null {
  const step = routine.steps.find((s) => s.id === stepId);
  if (!step) return null;
  return {
    ...routine,
    steps: [{ ...step, skipped: false }],
    shutdownOn: shutDown ? routine.shutdownOn : [],
  };
}

export function newRoutine(name: string): Routine {
  return {
    id: uid(),
    name,
    steps: [],
    cantStart: "skip",
    gemsPerDay: 50,
    restoreGear: false,
    shutdownOn: [],
    shutdownLocked: false,
  };
}

/** A new team leg plays the way Play would: by the plan where it has one. */
export function newTeamStep(teamId: string, how: FightHow): TeamStep {
  return {
    id: uid(),
    k: "team",
    teamId,
    times: 1,
    stopAfterMisses: 0,
    how,
    skipped: false,
    gear: false,
    maxMinutes: null,
  };
}

export function newArenaRoutineStep(kind: ArenaStepSettings["kind"]): ArenaStep {
  return { id: uid(), k: "arena", skipped: false, ...newArenaStep(kind) };
}

/** ONE BATTLE against one enemy, as Chances' Play starts it: the step the
 *  team was weighed for (its gear and ways; none, a new step's), playing
 *  only `teamIds` against only `enemyId`, once, no retry, no new list, no
 *  token refill (it would spend gems). A way given plays every team that way.
 *  The routine is the step's own, so the battle shows on its step; `name`
 *  names one made for no step. */
export function oneArenaBattle(
  base: ArenaLeg | null,
  kind: ArenaStepSettings["kind"],
  pick: { teamIds: readonly number[]; enemyId: number },
  way: ArenaTeamWay | null,
  name: string,
): Routine {
  const step = base?.step ?? newArenaRoutineStep(kind);
  const ways = way
    ? { ...step.ways, ...Object.fromEntries(pick.teamIds.map((id) => [String(id), way])) }
    : step.ways;
  return {
    ...(base?.routine ?? newRoutine(name)),
    steps: [
      {
        ...step,
        skipped: false,
        teamIds: [...pick.teamIds],
        only: pick.enemyId,
        times: 1,
        perDay: false,
        retries: 0,
        minChance: 0,
        maxTeamPower: null,
        maxAccountPower: null,
        avoid: { ...step.avoid, on: false },
        newList: { free: false, early: false, buy: false },
        refill: "none",
        ways,
      },
    ],
    shutdownOn: [],
  };
}

/** An arena step and the routine it stands in. */
export type ArenaLeg = { routine: Routine; step: ArenaStep };

/** Every arena leg of this kind that is on: the routine shown first, then
 *  the others. */
export function arenaLegs(routines: Routines | null, kind: ArenaStepSettings["kind"]): ArenaLeg[] {
  const list = routines?.list ?? [];
  return [
    ...list.filter((r) => r.id === routines?.currentId),
    ...list.filter((r) => r.id !== routines?.currentId),
  ].flatMap((routine) =>
    routine.steps.flatMap((step) =>
      step.k === "arena" && step.kind === kind && !step.skipped ? [{ routine, step }] : [],
    ),
  );
}

/** The arena leg that will meet this kind's enemies next: the first of
 *  `arenaLegs`. Null: no routine plays this arena. */
export const legFor = (routines: Routines | null, kind: ArenaStepSettings["kind"]) =>
  arenaLegs(routines, kind)[0] ?? null;

/** The rules the Avoided enemies list is judged by: those of the leg that
 *  meets them next, the usual ones where no routine plays this arena. */
export const avoidRulesOf = (leg: ArenaLeg | null, kind: ArenaStepSettings["kind"]) =>
  (leg?.step ?? newArenaStep(kind)).avoid;

/** The arena step a pick was weighed for, as stored now. Null: no step, or
 *  one that is gone. */
export function arenaStepAt(routines: Routines | null, at: StepAt | null): ArenaLeg | null {
  const routine = routines?.list.find((r) => r.id === at?.routineId);
  const step = routine?.steps.find((s): s is ArenaStep => s.id === at?.stepId && s.k === "arena");
  return routine && step ? { routine, step } : null;
}

/** A setting where null means "none": a stored null stays none, a number is
 *  kept, anything else is the default `d`. */
const numOrNone = (v: unknown, d: number | null) => (v === null ? null : (num(v, null) ?? d));

function decodeArena(x: Record<string, unknown>): ArenaStep | null {
  if (!isArenaKind(x.kind)) return null;
  const d = newArenaStep(x.kind);
  const avoid = (x.avoid ?? {}) as Record<string, unknown>;
  const list = (x.newList ?? {}) as Record<string, unknown>;
  return {
    id: typeof x.id === "string" ? x.id : uid(),
    k: "arena",
    skipped: x.skipped === true,
    kind: x.kind,
    times: Math.max(0, num(x.times, d.times)),
    // Added later; a leg saved before counts per run, as it did.
    perDay: x.perDay === true,
    maxTeamPower: num(x.maxTeamPower, null),
    maxAccountPower: num(x.maxAccountPower, null),
    minChance: Math.min(100, Math.max(0, num(x.minChance, d.minChance))),
    teamIds: nums(x.teamIds),
    // Added later; a leg saved before hides none.
    hiddenTeamIds: nums(x.hiddenTeamIds),
    pick: x.pick === "order" ? "order" : "best",
    retries: Math.max(0, num(x.retries, d.retries)),
    retryWith: x.retryWith === "same" ? "same" : "next",
    // Per team: Classic since store step 15, Tag Team since
    // store step 32, which spread its series-wide way.
    ways: waysOf(x.ways, x.kind === "classic" ? LEG_WAYS : TAG_WAYS),
    // Per team since store step 28, which spread the leg's one
    // switch over its teams; a value of its own since store step 35
    prePlay: x.kind === "classic" ? prePlaysByIdOf(x.prePlay) : {},
    gear: x.gear === true,
    avoid: {
      on: avoid.on !== false,
      forgetDays: numOrNone(avoid.forgetDays, d.avoid.forgetDays),
    },
    newList: { free: list.free !== false, early: list.early !== false, buy: list.buy === true },
    gemsPerDay: Math.max(0, num(x.gemsPerDay, d.gemsPerDay)),
    order: x.order === "fixed" ? "fixed" : "matched",
    refill: x.refill === "held" || x.refill === "buy" ? x.refill : "none",
    refillWithinHours:
      x.refillWithinHours === null
        ? null
        : (wholeHours(x.refillWithinHours) ?? d.refillWithinHours),
    // Added later; a leg saved before takes the default.
    minSessionMinutes: Math.max(0, num(x.minSessionMinutes, d.minSessionMinutes)),
    // A stored null is no limit; a number goes the way every leg's does.
    maxMinutes: x.maxMinutes === null ? null : (maxMinutesOf(x.maxMinutes) ?? d.maxMinutes),
  };
}

function decodeStep(raw: unknown): RoutineStep | null {
  const x = (raw ?? {}) as Record<string, unknown>;
  const step = decodeStepOwn(x);
  // Added later; a step saved before handles no gear.
  return step && step.k !== "arena" && x.newGear != null
    ? { ...step, newGear: decodeGearSettings(x.newGear, NEW_GEAR_OFF) }
    : step;
}

function decodeStepOwn(x: Record<string, unknown>): RoutineStep | null {
  if (x.k === "team" && typeof x.teamId === "string")
    return {
      id: typeof x.id === "string" ? x.id : uid(),
      k: "team",
      teamId: x.teamId,
      times: Math.max(0, num(x.times, 1)),
      stopAfterMisses: Math.max(0, num(x.stopAfterMisses, 0)),
      // Written from the team's own way by store step 14 (the team stored
      // it once); the guard is the shape check every way gets.
      how: normalizeFightHow(x.how),
      skipped: x.skipped === true,
      gear: x.gear === true,
      // Added later; a leg saved before has no limit.
      maxMinutes: maxMinutesOf(x.maxMinutes),
    };
  if (x.k === "arena") return decodeArena(x);
  return decodeKeyStep(x);
}

/** THE loader: a bad step falls away, never the routine. */
export function decodeRoutines(raw: unknown): Routines {
  const r = (raw ?? {}) as Record<string, unknown>;
  const list = (Array.isArray(r.list) ? r.list : []).flatMap((v): Routine[] => {
    const x = (v ?? {}) as Record<string, unknown>;
    if (typeof x.id !== "string") return [];
    return [
      {
        id: x.id,
        name: typeof x.name === "string" ? x.name : "",
        steps: (Array.isArray(x.steps) ? x.steps : []).flatMap((s) => decodeStep(s) ?? []),
        cantStart: x.cantStart === "stop" ? "stop" : "skip",
        gemsPerDay: Math.max(0, num(x.gemsPerDay, 50)),
        restoreGear: x.restoreGear === true,
        // Added later; a routine saved before never shuts down.
        shutdownOn: ROUTINE_ENDS.filter(
          (e) => Array.isArray(x.shutdownOn) && x.shutdownOn.includes(e),
        ),
        // Added later; a routine saved before never forces it.
        shutdownLocked: x.shutdownLocked === true,
      },
    ];
  });
  const currentId =
    typeof r.currentId === "string" && list.some((x) => x.id === r.currentId)
      ? r.currentId
      : (list[0]?.id ?? null);
  return { list, currentId };
}
