// PLAYING A ROUTINE: its steps one after another, at the app root so leaving
// the Routine page does not stop it (the same reason the battle run lives in
// AppProvider). A team step is a Play (`startBattleRun`, ×N); an arena step
// reads the enemy list, picks enemy and team (src/arenaPlan.ts), opens that
// enemy's picker, loads the game's saved team(s) onto it, and plays the one
// battle through the same `startBattleRun` — so auto, the battle plan, Pause
// and Stop behave exactly as on the Battle page. Endings follow
// docs/battle-runs.md: Stop and a failed step stop the routine, a step that
// cannot start is skipped or stops it, as the routine says.

import { inSeason } from "./arenaStats";
import { useModuleSettings } from "./modules";
import { getCurrentWindow, UserAttentionType } from "@tauri-apps/api/window";
import { battleOnScreen, matchOnScreen, matchOnScreenRead } from "./battleGate";
import { silence } from "./battleRunner";
import { areaPlaysBesideRun, placeSwitches, playableBesideRun } from "./fightPlace";
import { peekSessionState, sendSessionState, sleep, useSentState } from "./uiSession";
import { farmPlaying } from "./farm/run";
import { gearNow, gearOn, gearPass, newGear, silverNow } from "./farm/gear";
import { screenLock } from "./screenLock";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  api,
  ARENA_LOG_FAMILY,
  LEG_LOG_FAMILY,
  ROUTINES_FAMILY,
  uiMsg,
  EQUIP_SYNC_HOLD,
  uiMsgFromError,
  uiMsgOfError,
  BACKEND_MSG,
  storeAfterEquip,
  type AppConfig,
  type ArenaBoard,
  type EquipOutcome,
  type ArenaResult,
  type FightDigest,
  type SavedTeam,
  DEFAULT_ROUTINE_LOG_KEEP_DAYS,
} from "./api";
import {
  attackJoins,
  decodeArenaLog,
  emptyArenaLog,
  fightBuilds,
  pickedBuild,
  fightsToFill,
  gemsToday,
  idsKey,
  battlesToday,
  mergeAttacks,
  fillResults,
  fillClans,
  ARENA_KINDS,
  handFightKind,
  HAND_FIGHT_SPAN_MS,
  mergeDefences,
  markOldSiegeTests,
  mergeHandFights,
  countTestFights,
  metTeams,
  recordBattle,
  spendGems,
  withBuilds,
  type ArenaBattle,
  type ArenaKind,
  type ArenaFight,
  type ArenaLog,
  type UnitBuild,
  type ArenaHow,
  restedLog,
  withRested,
} from "./arenaLog";
import { DAY_MS, dayStartMs, MINUTE_MS, sameDay } from "./timeUnits";
import { arr, nums, str } from "./decode";
import { devLap } from "./devLog";
import {
  appArenaTeams,
  arenaLegTeams,
  arenaPlaceOf,
  battleLimitMinutes,
  matchIsQuick,
  tagBattleWay,
  isAppTeam,
  legGemsLeft,
  gemsForRefill,
  refillTerms,
  sessionClock,
  TAG_TEAM_SESSIONS,
  learnFromConfig,
  listMove,
  matchingTeam,
  seriesPlanOf,
  newArenaStep,
  nextOf,
  planBoard,
  retryPick,
  unfieldable,
  type AppTeams,
  type ArenaPick,
  type ArenaStepSettings,
  type BoardPlan,
  type LearnFrom,
  type Skip,
  type StepAt,
} from "./arenaPlan";
import { kitOfChamp } from "./arenaModel";
import gameSurface from "./gameSurface";
import {
  champIndex,
  ACC_AXIS,
  champDisplayName,
  currentTotals,
  pieceIndex,
  RES_AXIS,
  SPD_AXIS,
  type AccountData,
  type Team,
  type TeamGearEntry,
  type UiChampion,
  type UiPiece,
  savedEquipped,
  teamSavedPieces,
  teamStatPreview,
} from "./optimizer/model";
import {
  isHydraPlace,
  newPlace,
  teamPlanOf,
  BEST_PLAN,
  withoutRetries,
  type FieldedTeam,
} from "./plans";
import { keyLegGatePlace, runKeyLeg } from "./keyLegRun";
import { FINISH_LOOK_MS } from "./liveArenaRun";
import {
  classicWayOf,
  isSavedTeamLeg,
  keyStepEquips,
  legGearTeams,
  namesGearTeam,
  rowTeam,
  gearClash,
  gearTeamsFor,
  type KeyStep,
} from "./keyLegs";
import { confirmRef, markName, spanLabel, whenClockExact } from "./components";
import { shutdownAtEnd } from "./shutdown";
import {
  arenaLegs,
  decodeRoutines,
  onlyStepOf,
  routineEndOf,
  SHUTDOWN_ASK_MS,
  stepEquips,
  type ArenaStep,
  type Routine,
  type RoutineStep,
  type Routines,
  type TeamStep,
} from "./routine";
import { fightSummary } from "./moveList";
import { useApp, wonOf, type RunOptions } from "./state";
import {
  fieldGameSquad,
  fieldTeam,
  equipManyTracked,
  gearBack,
  gearToFree,
  gearToPut,
  onlyMembers,
  sharedSavedPiece,
  teamLegFighters,
  wornOf,
  wornOfRoster,
  type GearEquip,
  type HeroOf,
} from "./teamFight";
import { useListJoin, useT, type I18nKey, type TranslateFn } from "./i18n";
import { familyWriter, loadStored, saveStored, useStoredFamily } from "./storage";
import { accountNow, useAccount } from "./optimizer/useAccount";

/** Flashes the taskbar button when a run ends behind other windows; Windows
 *  stops it once the window is in front. Best effort: no window API, no flash. */
async function flashTaskbar() {
  try {
    const w = getCurrentWindow();
    if (!(await w.isFocused())) await w.requestUserAttention(UserAttentionType.Informational);
  } catch {
    // ignore: the flash is a courtesy
  }
}

const STEP_STATES = ["waiting", "live", "done", "skipped", "failed"] as const;
export type StepState = (typeof STEP_STATES)[number];

/** How an arena pick fights: Classic by its team's own way.
 *  Tag Team: quick when all three of
 *  its teams are, else "plan" when one of its battles is driven (each by
 *  its own team's way, `tagBattleWay`), else auto. */
function pickHow(
  step: ArenaStep,
  teams: Parameters<typeof classicWayOf>[1],
  saved: readonly SavedTeam[],
  pick: Pick<ArenaPick, "teamIds">,
): ArenaHow | "best" {
  if (step.kind !== "classic") {
    if (matchIsQuick(step, pick.teamIds)) return "quick";
    return pick.teamIds.some((id) => tagBattleWay(step, id) !== "auto") ? "plan" : "auto";
  }
  const id = pick.teamIds[0] ?? 0;
  return classicWayOf(step, teams, saved.find((s) => s.id === id) ?? { id, heroIds: [] });
}

/** How the log records a pick's way: BEST is the app driving, so "plan". */
// ponytail: the log knows auto, plan and quick; BEST is logged as "plan"
// until the record book tells them apart.
const loggedHow = (how: ArenaHow | "best", quick = false): ArenaHow =>
  quick ? "quick" : how === "plan" || how === "best" ? "plan" : "auto";

/** A pick's teams as the log names them: each saved team in battle order,
 *  its name and its champions (type ids). */
function squadOf(
  pick: Pick<ArenaPick, "teamIds">,
  saved: readonly SavedTeam[],
  champById: ReadonlyMap<number, UiChampion>,
): ArenaBattle["teams"] {
  const byId = new Map(saved.map((s) => [s.id, s]));
  return pick.teamIds.map((id) => ({
    id,
    name: byId.get(id)?.name ?? "",
    champs: (byId.get(id)?.heroIds ?? []).flatMap((h) => champById.get(h)?.typeId ?? []),
  }));
}

/** A step as the app log names it: its kind and place word, never a name. */
const stepWord = (step: RoutineStep): string =>
  step.k === "team" ? `team ${step.how.way}` : step.k === "arena" ? `arena ${step.kind}` : "key";

/** How a step ended, in the routine's words. `cantStart` = it never got to
 *  play (no tokens, no energy, no team); `you` = Stop or Finish. */
const STEP_ENDINGS = ["done", "you", "cantStart", "failed"] as const;
export type StepEnding = (typeof STEP_ENDINGS)[number];

/** A step's saved gear could not be equipped (`wear`): the step is passed. */
class GearFailed extends Error {}
/** A step needs a gear change while a background run is going: the step is
 *  not passed but played later, once the run is over. A
 *  `GearFailed`, so every catch that lets a failed equip through lets this
 *  one through too. */
class GearHeld extends GearFailed {}
/** What a champion the background battles hold does when her saved gear
 *  cannot go on — nothing moves onto or off a champion of a run that is
 *  going or whose result is not taken yet. `waits`: the step plays after
 *  the battles (`GearHeld`). `fights`: she fights in what she wears (Tag
 *  Team Arena). `skips`: the stage is passed and the step plays its next
 *  (Cursed City, Grim Forest) — a `GearHeld` its leg
 *  catches through `KeyLegCtx.gearHeld`. */
type HeldGear = "waits" | "fights" | "skips";

export type StepRun = {
  state: StepState;
  ending: StepEnding | null;
  won: number;
  lost: number;
  points: number;
  /** The last thing the step said (a catalog phrase, rendered). */
  note: string;
};

/** One line of a leg's log: something it said, or a battle it played —
 *  where, with whom, and how it ended. */
export type LegLine = {
  atMs: number;
  text: string;
  heroIds: number[];
  /** A battle's ending; absent on a note. */
  won?: boolean | null;
  /** A key battle's stage, so its rounds can be drawn again; absent where
   *  the leg named none. */
  stageId?: number;
  /** How long the battle took; absent where it was
   *  not timed (a note, a fight the run joined). */
  battleMs?: number;
  /** How many turns the battle ran; absent where it was not watched (a
   *  background battle, a note). */
  turns?: number;
  /** The app team whose saved gear the line's champions wore (an equip, or
   *  a battle after one): its faces hover that gear. Absent where the step
   *  put none on, or the line is older than the field. */
  gearTeamId?: string;
};

/** A routine's last run as the Steps card shows it once it is over: when,
 *  and how each step ended. */
export type RunRecord = Pick<RoutineRunState, "startedMs" | "endedMs" | "steps">;

/** EVERYTHING each leg said and played, oldest first, per leg id (a key leg
 *  kept only its last line, so a stopped leg told nothing) — what the leg's
 *  "today" card lists. Stored, so the day outlives an app restart. */
export type LegLog = {
  legs: Record<string, LegLine[]>;
  /** Each routine's last run, by routine id (the Steps card
   *  shows the day's run after a restart too). */
  runs: Record<string, RunRecord>;
  /** Stages lost today, so a later run of the day passes them (`lostToday`). */
  lost: StageLoss[];
};

/** A Cursed City or Grim Forest stage lost through its retries. `place` is
 *  the routine step's kind; `difficulty` its own spelling. */
export type StageLoss = { atMs: number; place: string; difficulty: string; stageId: number };

/** THE STAGES LOST TODAY: a Cursed City or Grim
 *  Forest stage lost through its retries stays passed until 00:00 UTC, so a
 *  later run of the day goes straight past it instead of spending its
 *  retries there again. Only a lost battle counts — a stage passed for any
 *  other reason (no team, a locked boss, held gear) may play again. */
export function lostToday(
  log: LegLog,
  place: string,
  difficulty: string,
  nowMs: number,
): ReadonlySet<number> {
  const dayStart = dayStartMs(nowMs);
  return new Set(
    log.lost
      .filter((l) => l.atMs >= dayStart && l.place === place && l.difficulty === difficulty)
      .map((l) => l.stageId),
  );
}

/** Records a stage lost at `atMs`; only today's are read, so older ones go. */
export function loseStage(
  log: LegLog,
  place: string,
  difficulty: string,
  stageId: number,
  atMs: number,
): LegLog {
  const dayStart = dayStartMs(atMs);
  const keep = log.lost.filter((l) => l.atMs >= dayStart);
  return { ...log, lost: [...keep, { atMs, place, difficulty, stageId }] };
}

/** Why an arena leg cannot start (`unfieldable`), in the routine's words. */
const NEVER_FIELDS: Record<NonNullable<ReturnType<typeof unfieldable>>, I18nKey> = {
  none: "routine.noTeamsTicked",
  gone: "routine.tickedGone",
  few: "routine.tooFewTicked",
  share: "routine.noTrio",
};

/** How long a leg's lines gather before they are stored together. */
const LEG_LOG_FLUSH_MS = 2_000;
/** The most lines a leg keeps; past it the oldest go, whatever the kept
 *  days allow. */
// ponytail: the whole log is one stored document, rewritten per flush; a
// year of a busy step is a few MB. Move lines into rows of their own if a
// write ever shows up as slow.
const LEG_LOG_MAX = 20_000;
/** How long the log keeps a line: the setting (`recorder.
 *  routine_log_keep_days`), in ms. */
export const legLogKeepMs = (days: number | undefined) =>
  (days ?? DEFAULT_ROUTINE_LOG_KEEP_DAYS) * DAY_MS;

/** The leg log's one loader. */
export function decodeLegLog(raw: unknown): LegLog {
  const legs = ((raw ?? {}) as { legs?: unknown }).legs;
  const out: LegLog = {
    legs: {},
    runs: decodeRuns((raw as { runs?: unknown } | null)?.runs),
    lost: decodeLost((raw as { lost?: unknown } | null)?.lost),
  };
  if (!legs || typeof legs !== "object") return out;
  for (const [id, lines] of Object.entries(legs)) {
    if (!Array.isArray(lines)) continue;
    out.legs[id] = lines.flatMap((v): LegLine[] => {
      const x = (v ?? {}) as Record<string, unknown>;
      if (typeof x.atMs !== "number" || typeof x.text !== "string") return [];
      const heroIds = nums(x.heroIds);
      const line: LegLine = { atMs: x.atMs, text: x.text, heroIds };
      if (typeof x.won === "boolean" || x.won === null) line.won = x.won;
      if (typeof x.stageId === "number") line.stageId = x.stageId;
      if (typeof x.battleMs === "number") line.battleMs = x.battleMs;
      if (typeof x.turns === "number") line.turns = x.turns;
      if (typeof x.gearTeamId === "string") line.gearTeamId = x.gearTeamId;
      return [line];
    });
  }
  return out;
}

/** The stored stage losses; one that does not read whole is dropped. */
function decodeLost(raw: unknown): StageLoss[] {
  return arr(raw).flatMap((v): StageLoss[] => {
    const x = (v ?? {}) as Record<string, unknown>;
    return typeof x.stageId === "number" && typeof x.atMs === "number"
      ? [{ atMs: x.atMs, place: str(x.place), difficulty: str(x.difficulty), stageId: x.stageId }]
      : [];
  });
}

/** The stored runs; a run or a step that does not read whole is dropped. */
function decodeRuns(raw: unknown): Record<string, RunRecord> {
  const out: Record<string, RunRecord> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [id, v] of Object.entries(raw)) {
    const x = (v ?? {}) as Record<string, unknown>;
    if (typeof x.startedMs !== "number" || !x.steps || typeof x.steps !== "object") continue;
    const steps: Record<string, StepRun> = {};
    for (const [sid, sv] of Object.entries(x.steps)) {
      const y = (sv ?? {}) as Record<string, unknown>;
      const state = STEP_STATES.find((k) => k === y.state);
      if (!state) continue;
      steps[sid] = {
        state,
        ending: STEP_ENDINGS.find((k) => k === y.ending) ?? null,
        won: typeof y.won === "number" ? y.won : 0,
        lost: typeof y.lost === "number" ? y.lost : 0,
        points: typeof y.points === "number" ? y.points : 0,
        note: typeof y.note === "string" ? y.note : "",
      };
    }
    out[id] = {
      startedMs: x.startedMs,
      endedMs: typeof x.endedMs === "number" ? x.endedMs : null,
      steps,
    };
  }
  return out;
}

/** The log with `line` added to leg `id`, capped, and every line older
 *  than `keepMs` dropped — a leg left with none goes too, so a deleted
 *  leg's lines do not stay forever. */
export function withLegLine(log: LegLog, id: string, line: LegLine, keepMs: number): LegLog {
  const from = line.atMs - keepMs;
  const legs: LegLog["legs"] = {};
  for (const [k, lines] of Object.entries(log.legs)) {
    const kept = lines.filter((l) => l.atMs >= from);
    if (kept.length) legs[k] = kept;
  }
  legs[id] = [...(legs[id] ?? []), line].slice(-LEG_LOG_MAX);
  return { ...log, legs };
}

/** Where one arena battle is, in the order it goes: the list read, the
 *  enemy's picker opened, the saved team(s) loaded, the battle, its result. */
export const ARENA_PHASES = ["list", "opening", "loading", "playing", "result"] as const;
export type ArenaPhase = (typeof ARENA_PHASES)[number];

/** What the arena step that is playing sees right now. */
export type ArenaNow = {
  stepId: string;
  board: ArenaBoard | null;
  plan: BoardPlan | null;
  next: ArenaPick | null;
  saved: SavedTeam[];
  /** This step's battles, newest last. */
  battles: ArenaBattle[];
  gemsSpent: number;
  phase: ArenaPhase;
  /** The battle being set up or played; null while the list is read. */
  playing: {
    pick: ArenaPick;
    /** Which try against this enemy (1 = the first). */
    tryN: number;
    /** When the battle started, on the run's clock (`runClockMs`) — the one
     *  the leg's limit runs on; null
     *  while it is still being set up. */
    startedMs: number | null;
    limitMs: number | null;
  } | null;
  /** Waiting for a free new list: when it comes, as the game words it.
   *  Null while the leg is not waiting. */
  waitingFor: string | null;
};

/** The enemy list an arena step read last, with when (Arena stats'
 *  Chances, outside a run): kept for the app's session under its account,
 *  never stored. */
export type LastArenaList = {
  board: ArenaBoard;
  plan: BoardPlan | null;
  saved: SavedTeam[];
  atMs: number;
  /** Read off the screen the player had open in the game (Arena stats'
   *  Chances), not by a routine's step. */
  shown?: true;
};
const lastListKey = (accountId: string, kind: ArenaKind) => `arena:lastList:${accountId}:${kind}`;
/** That list, or null when none was read this session. */
export const lastArenaList = (accountId: string | null | undefined, kind: ArenaKind) =>
  (accountId && peekSessionState<LastArenaList>(lastListKey(accountId, kind))) || null;
/** `lastArenaList` for a page: draws again when a list is read. */
export const useLastArenaList = (accountId: string | null | undefined, kind: ArenaKind) =>
  useSentState<LastArenaList>(lastListKey(accountId ?? "", kind)) ?? null;

/** A battle still playing (`RoutineRunState.open`): its line, and for an
 *  arena leg the battle as known so far — enemy, teams, chance, try — drawn
 *  as its row will be, without an ending. */
export type OpenLine = LegLine & { battle?: ArenaBattle };

export type RoutineRunState = {
  routineId: string;
  startedMs: number;
  endedMs: number | null;
  steps: Record<string, StepRun>;
  currentStepId: string | null;
  arena: ArenaNow | null;
  /** What the key leg that is playing plays now (a difficulty, a crypt's
   *  stage, a floor) and with whom. */
  keyNow: { stepId: string; what: string; heroIds: number[]; stageId: number | null } | null;
  /** THE BATTLE STILL PLAYING, per step: the line
   *  Today shows at its top until the battle's own row is written — what
   *  it plays, with whom, since when (`atMs`); no ending yet. Never stored:
   *  a run that stops leaves nothing behind. Per step, as two lanes can
   *  play at once. */
  open: Record<string, OpenLine>;
  /** Battles a key leg wrote to the arena log (Live Arena): a page showing
   *  the log reads it again on each. */
  logged: number;
  /** Lines written to the leg log: a page showing it reads it again on each. */
  legLogged: number;
  /** The run's pause clock: `runClockMs` reads the time it has played. */
  clock: PauseClock;
  /** Stop or Finish asked the game to call off a Live Arena search, and
   *  its answer has not come yet: both wait for it. */
  callingOff: boolean;
  done: boolean;
};

/** When the run was paused (null: it plays) and how long it stood paused
 *  before that. */
export type PauseClock = { at: number | null; total: number };
const PLAYING: PauseClock = { at: null, total: 0 };

/** The run's own time at `now`: wall time less every pause, standing still
 *  while paused — the clock a leg's battle limit and its card both read. */
export const runClockMs = (c: PauseClock, now: number) => (c.at ?? now) - c.total;

/** The run stands paused. */
export const runPaused = (c: PauseClock) => c.at != null;

/** `c` paused or played on at `now`. */
const pausedAt = (c: PauseClock, on: boolean, now: number): PauseClock =>
  on
    ? c.at == null
      ? { ...c, at: now }
      : c
    : c.at == null
      ? c
      : { at: null, total: c.total + now - c.at };

/** What a start needs that only a page (or an agent tool) holds. */
export type RoutineDeps = { data: AccountData; heroOf: HeroOf };

/** "Play only this step": the step, and whether the PC shuts down after it
 *  where the routine would — unset asks, the answer no unless chosen. */
export type OnlyStep = { stepId: string; shutDown?: boolean };

type Control = {
  run: RoutineRunState | null;
  start: (routine: Routine, deps: RoutineDeps, only?: OnlyStep) => Promise<void>;
  /** `closeGame`: the Demon Lord's Stop, asked for first (`RunningPresses`). */
  stop: (how?: { closeGame?: boolean }) => void;
  finish: () => void;
  pause: (on: boolean) => void;
  /** The one start set for a time, if any. */
  later: StartLater | null;
  /** Sets it (one at a time: a new one replaces it), or clears it. */
  startLater: (s: StartLater | null) => void;
};

/** A routine to start once, at `atMs`, on the account `accountId`. */
export type StartLater = { routineId: string; accountId: string; atMs: number };

/** That start as one line, for the Routine page and the status pill. */
export const startsLine = (t: TranslateFn, name: string, atMs: number, nowMs: number): string =>
  t(sameDay(atMs, nowMs) ? "routine.startsAt" : "routine.startsTomorrow", {
    name: markName(name),
    time: whenClockExact(atMs),
  });

const RoutineContext = createContext<Control | null>(null);

/** The routine control for code outside the tree (agent tools). Set by the
 *  provider; null until it mounts. */
export const routineControl: { current: Control | null } = { current: null };

export function useRoutine(): Control {
  const c = use(RoutineContext);
  if (!c) throw new Error("useRoutine outside RoutineProvider");
  return c;
}

/** Reads the game's own arena log for `kinds` and answers the merge to apply
 *  to the log AS STORED when it is written — kept beyond the game's rolling
 *  window: who attacked our defence (`mergeDefences`), and our own attacks a
 *  leg did not record, the battles played by hand (`mergeAttacks`), with the
 *  fights the app recorded for them. `known` (the log as last read) only
 *  spares reading fights of rows already kept. A read; a kind that cannot
 *  be read is skipped, attacks wait while the saved teams cannot be read,
 *  and a merge with nothing new hands the same log back, so a caller saves
 *  only on a change. */
export async function readGameArenaLog(
  kinds: readonly ArenaKind[],
  known: ArenaLog,
  pieces: ReadonlyMap<number, UiPiece> = new Map(),
): Promise<(log: ArenaLog) => ArenaLog> {
  const got = (
    await Promise.all(
      kinds.map((k) =>
        api
          .arenaDefenceLog(k)
          .then((d) => [k, d] as const)
          .catch(() => null),
      ),
    )
  ).filter((g) => g != null);
  // Only an attack of ours the log does not hold yet needs the saved teams
  // and the archive's whole index (3.5-5.6 s a look,
  // with nothing to join): one already logged is paired without them.
  const attacks = got.some(([k, d]) => attackJoins(known, k, d.rows, []).length > 0);
  const saved = attacks ? await api.arenaSavedTeams().catch(() => null) : null;
  const digests = saved ? await recordedFights() : [];
  const fights = new Map<string, ArenaFight>();
  for (const [k, d] of saved ? got : [])
    for (const j of attackJoins(known, k, d.rows, digests))
      for (const f of j.fights) {
        const x = await fightOfDigest(f, pieces);
        if (x) fights.set(f.key, x);
      }
  // A fight whose history cannot be read keeps its builds.
  const fightOf = (d: FightDigest): ArenaFight => fights.get(d.key) ?? digestFight(d, pieces, []);
  // The log's rows carry each enemy's clan off the game's notes, by user id:
  // a battle played by hand takes it there, an enemy never listed too.
  return (log) =>
    fillClans(
      got.reduce((l, [k, d]) => {
        const x = fillResults(mergeDefences(l, k, d.rows, d.defence), k, d.rows);
        return saved ? mergeAttacks(x, k, d.rows, digests, saved, fightOf) : x;
      }, log),
      got.flatMap(([, d]) => d.rows),
    );
}

/** How far back each account's archive was last read for fights played by
 *  hand, this session: a read goes back only that far, less a span for a
 *  fight whose result came late. */
// ponytail: kept in memory, so a session's first read pages the whole
// archive (two caps of 1 000 fights); store the mark if that shows as slow.
const handReadTo = new Map<string, number>();
const ARCHIVE_PAGE = 200;

/** THE LIVE ARENA AND SIEGE BATTLES PLAYED BY HAND:
 *  the recorded fights of those areas the log lacks, merged in
 *  (`mergeHandFights`) with each fight's builds. Newest first, back to this
 *  account's last read. The archive is the app's own: the game need not run.
 *  Applied last on every read of the log, it also gives each battle without
 *  its enemy's clan the one known for them (`fillClans`). */
export async function readHandFights(
  accountId: string,
  known: ArenaLog,
  pieces: ReadonlyMap<number, UiPiece> = new Map(),
  countTests = false,
): Promise<(log: ArenaLog) => ArenaLog> {
  const since = (handReadTo.get(accountId) ?? 0) - HAND_FIGHT_SPAN_MS;
  const readAt = Date.now();
  const found: FightDigest[] = await api.recorderDigests().catch(() => []);
  for (let offset = 0; ; offset += ARCHIVE_PAGE) {
    const page = await api
      .fightArchiveList(undefined, { offset, limit: ARCHIVE_PAGE })
      .catch(() => [] as FightDigest[]);
    found.push(...page);
    const last = page[page.length - 1];
    if (page.length < ARCHIVE_PAGE || !last || last.startedMs < since) break;
  }
  const held = new Set(known.battles.flatMap((b) => b.fights.map((f) => f.key)));
  const digests = [...new Map(found.map((d) => [d.key, d])).values()].filter(
    (d) =>
      d.account === accountId &&
      d.startedMs >= since &&
      handFightKind(d.stageId) != null &&
      !held.has(d.key),
  );
  // Each new fight's history once, for both sides' damage and healing: a
  // fight the log holds is never read again.
  const read = new Map<string, ArenaFight>();
  for (const d of digests) {
    const f = await fightOfDigest(d, pieces);
    if (f) read.set(d.key, f);
  }
  const fightOf = (d: FightDigest): ArenaFight => read.get(d.key) ?? digestFight(d, pieces, []);
  // A fight archived before the battle said: the Siege calendar answers.
  const isTest = (d: FightDigest) => d.friendly ?? !inSeason("siege", d.startedMs);
  // Settings' "Count test battles" (app-wide) reaches this account's log
  // here, at its read: switched since, every test battle moves.
  // ponytail: a routine's chances read the log as the last read left it;
  // sync there too if a switch between two reads ever matters.
  // The mark moves only once the merge is taken: a read dropped on the way
  // (the page left) leaves its fights to the next one.
  // The lists read this session name each enemy's clan, which the game's
  // own log never does (`fillClans`).
  const listed = ARENA_KINDS.flatMap((k) => lastArenaList(accountId, k)?.board.enemies ?? []);
  return (log) => {
    handReadTo.set(accountId, readAt);
    return fillClans(
      mergeHandFights(
        markOldSiegeTests(
          log.countTestFights === countTests ? log : countTestFights(log, countTests),
          (ms) => !inSeason("siege", ms),
        ),
        accountId,
        digests,
        fightOf,
        isTest,
      ),
      listed,
    );
  };
}

/** Every fight the app recorded: the archive's index and the ones still in
 *  memory, the archived row winning (`recorderDigests`). */
async function recordedFights(): Promise<FightDigest[]> {
  const [live, archived] = await Promise.all([
    api.recorderDigests().catch(() => []),
    api.fightArchiveList().catch(() => []),
  ]);
  return [...new Map([...live, ...archived].map((d) => [d.key, d])).values()];
}

type ArenaLogRead = [ArenaLog, (next: ArenaLog) => void, boolean];

/** One read of an account's arena log, re-read whenever a battle of the
 *  playing routine lands. */
function useArenaLogRead(accountId: string | null): ArenaLogRead {
  const { run } = useRoutine();
  const [log, save] = useStoredFamily(
    accountId,
    ARENA_LOG_FAMILY,
    decodeArenaLog,
    `${run?.arena?.battles.length ?? 0}|${run?.logged ?? 0}|${run?.done ?? false}`,
  );
  const empty = useMemo(() => emptyArenaLog(), []);
  const moduleSet = useModuleSettings();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `providers` may answer anew when an add-on's setting changes
  const shown = useMemo(() => (log ? restedLog(log) : null), [log, moduleSet]);
  const saveShown = useCallback(
    (next: ArenaLog) => save(log ? withRested(next, log) : next),
    [save, log],
  );
  return [shown ?? empty, saveShown, log != null];
}

const ArenaLogContext = createContext<{ accountId: string; read: ArenaLogRead } | null>(null);

/** THE ARENA LOG, READ ONCE FOR THE WHOLE APP: on a
 *  long-played account it is tens of megabytes, and every screen and face
 *  that showed it used to read and decode its own copy. Read for the account
 *  the readers follow (`useAccount`'s shared cache). */
export function ArenaLogProvider({ children }: { children: ReactNode }) {
  const { data } = useAccount({ fetch: false });
  const accountId = data?.accountId ?? null;
  const [log, save, read] = useArenaLogRead(accountId);
  // `save` is stable per document (`useStoredFamily`), so readers wake only
  // when the account, the log or whether it was read moves.
  const value = useMemo(
    () => (accountId ? { accountId, read: [log, save, read] as ArenaLogRead } : null),
    [accountId, log, save, read],
  );
  return <ArenaLogContext value={value}>{children}</ArenaLogContext>;
}

/** The account's arena log as a page shows it, its save, and whether it has
 *  been read yet (an empty log until then). The app's one shared copy
 *  (`ArenaLogProvider`) for the account on screen; a read of its own only
 *  for another account. A save through either reaches the store. */
export function useArenaLog(accountId: string | null): ArenaLogRead {
  const shared = use(ArenaLogContext);
  const mine = shared != null && shared.accountId === accountId;
  const own = useArenaLogRead(mine ? null : accountId);
  return mine ? shared.read : own;
}

/** The account's leg log as a page shows it — re-read whenever the playing
 *  routine writes a line. */
export function useLegLog(accountId: string | null): LegLog | null {
  const { run } = useRoutine();
  return useStoredFamily(accountId, LEG_LOG_FAMILY, decodeLegLog, run?.legLogged ?? 0)[0];
}

type RoutinesRead = [Routines | null, (next: Routines) => void];

/** Moves on every save from outside the React tree, so each read re-reads. */
let routinesEpoch = 0;
const routinesWake = new Set<() => void>();
const onRoutinesSaved = (wake: () => void) => {
  routinesWake.add(wake);
  return () => void routinesWake.delete(wake);
};

/** Saves the routines from outside the React tree (an agent tool): the
 *  store, then every read of them, so the header's pill and the pages show
 *  the saved document rather than the one they read before. */
export async function saveRoutinesFromOutside(accountId: string, doc: Routines): Promise<void> {
  await saveStored({ account: accountId }, ROUTINES_FAMILY, doc);
  routinesEpoch += 1;
  for (const wake of routinesWake) wake();
}

/** One read of an account's routines, re-read after a save from outside. */
function useRoutinesRead(accountId: string | null): RoutinesRead {
  const epoch = useSyncExternalStore(onRoutinesSaved, () => routinesEpoch);
  return useStoredFamily(accountId, ROUTINES_FAMILY, decodeRoutines, epoch);
}

const RoutinesContext = createContext<{ accountId: string; read: RoutinesRead } | null>(null);

/** THE ROUTINES, ONE COPY FOR THE WHOLE APP: the
 *  header's pill, the Routine page and the Arena page each held their own
 *  read, so a box turned off on the page still played — and asked about
 *  the shutdown — from the pill. Read for the decoded account, else the one
 *  the app views: the header's pill lists the routines from the start,
 *  before any page decodes the account. */
export function RoutinesProvider({ children }: { children: ReactNode }) {
  const { data } = useAccount({ fetch: false });
  const { viewAccount } = useApp();
  const accountId = data?.accountId ?? viewAccount;
  const [routines, save] = useRoutinesRead(accountId);
  const value = useMemo(
    () => (accountId ? { accountId, read: [routines, save] as RoutinesRead } : null),
    [accountId, routines, save],
  );
  return <RoutinesContext value={value}>{children}</RoutinesContext>;
}

/** The account's routines as a page shows them, and their save: the app's
 *  one shared copy (`RoutinesProvider`) for the account on screen, so a save
 *  anywhere shows everywhere; a read of its own only for another account. */
export function useRoutines(accountId: string | null): RoutinesRead {
  const shared = use(RoutinesContext);
  const mine = shared != null && shared.accountId === accountId;
  const own = useRoutinesRead(mine ? null : accountId);
  return mine ? shared.read : own;
}

/** The account's routines as stored NOW — what a run starts from, so an
 *  edit made anywhere (a page, an agent tool) is never played around. A
 *  failed read rejects. */
export async function routinesNow(accountId: string): Promise<Routines> {
  return decodeRoutines(await loadStored({ account: accountId }, ROUTINES_FAMILY));
}

/** Where the arena leg's time goes, step by step (15-20 s
 *  between Tag Team battles): each mark logs the time since the
 *  last one. Dev builds only (`devLap`).
 *  ponytail: one module-wide clock — a second arena leg in the other lane
 *  would interleave its laps with this one's. */
const arenaLap = devLap("arena leg");

/** The live sync hold a routine run takes (`holdLiveSync` in AppState). */
const ROUTINE_SYNC_HOLD = "routine";

/** How often a leg waiting for a battle on screen to end looks again. */
const BATTLE_LOOK_MS = 5_000;
/** How long nothing of a match must show before it counts as over: a Live
 *  Arena draft closes a few seconds before its battle comes up. */
const MATCH_GONE_MS = 10_000;
/** How long a hold that read no match lets the next hold skip its read.
 *  The game still refuses to change the screen over a match it sees. */
const HOLD_FRESH_MS = 2_000;
/** How long the step waits between looks while it waits for a free list. */
const WAIT_POLL_MS = 30_000;
/** How often a leg waiting for the background battles to end looks again. */
const BACKGROUND_LOOK_MS = 5_000;
/** A worn-gear read this recent is not repeated before the next equip
 *  (`readWorn`): shorter than any battle, longer than a pick's equips. */
const WORN_FRESH_MS = 10_000;
/** How long the closing put-back waits for the game to log in again. */
const RELOG_WAIT_MS = 120_000;

/** Whether the game is logged in, waiting up to `ms` for it. */
async function loggedInWithin(ms: number): Promise<boolean> {
  const until = Date.now() + ms;
  for (;;) {
    const h = await api.bridgeHealth().catch(() => null);
    if (h?.state === "online" && h.logged_in) return true;
    if (Date.now() >= until) return false;
    await sleep(2_000);
  }
}

/** Waits `ms` in half-second steps, cut short once `done()`. */
async function pollWait(ms: number, done: () => boolean): Promise<void> {
  for (let w = 0; w < ms / 500 && !done(); w++) await sleep(500);
}
/** The least a wait for a free list lasts: a countdown already run out (or
 *  overdue, '-3d -11h') while the list is still not free must not turn the
 *  wait into a busy loop of board reads. */
const WAIT_MIN_MS = 2_000;
/** The wait for a free list: the poll, or just past the game's countdown
 *  when that comes sooner. */
const freeListWaitMs = (secs: number | null) =>
  secs == null ? WAIT_POLL_MS : Math.min(WAIT_POLL_MS, Math.max(WAIT_MIN_MS, (secs + 1) * 1000));
/** How long a result screen is waited for after the battle run ends. */
const RESULT_WAIT_MS = 45_000;
/** How long a Tag Team series without a time limit may still run. */
const SERIES_WAIT_MS = 30 * MINUTE_MS;

/** The fights the recorder holds that began at or after `fromMs` — the one
 *  battle (Tag Team: the series) just played, as the routine plays one at a
 *  time — each summed per champion for the arena log. A fight that cannot be
 *  read is left out: the battle is still recorded, without its stats. */
async function foughtSince(
  fromMs: number,
  max: number,
  pieces: ReadonlyMap<number, UiPiece>,
): Promise<ArenaFight[]> {
  const digests = await api.recorderDigests().catch(() => []);
  const out: ArenaFight[] = [];
  for (const d of digests
    .filter((x) => x.startedMs >= fromMs)
    .sort((a, z) => a.startedMs - z.startedMs)
    .slice(0, max)) {
    const f = await fightOfDigest(d, pieces);
    if (f) out.push(f);
  }
  return out;
}

/** One recorded fight for the arena log: its builds, and `units` summed per
 *  champion (empty where its history could not be read). */
const digestFight = (
  d: FightDigest,
  pieces: ReadonlyMap<number, UiPiece>,
  units: ArenaFight["units"],
): ArenaFight => ({
  key: d.key,
  turns: d.turns,
  quick: false,
  units,
  builds: fightBuilds(d, pieces),
});

/** One recorded fight for the arena log, summed per champion; null when its
 *  history cannot be read. */
async function fightOfDigest(
  d: FightDigest,
  pieces: ReadonlyMap<number, UiPiece>,
): Promise<ArenaFight | null> {
  const at = await api.fightArchiveOpen(d.key).catch(() => null);
  const rows = at == null ? null : await api.recorderHistory(at).catch(() => null);
  return rows ? digestFight(d, pieces, fightSummary(rows, d)) : null;
}

/** A battle's fights for the arena log: the recorded ones, else — a quick
 *  battle records none — the result screen's table, where the game showed
 *  one (Classic). */
async function fightsOf(
  fromMs: number,
  kind: ArenaKind,
  result: ArenaResult | null,
  pieces: ReadonlyMap<number, UiPiece>,
): Promise<ArenaFight[]> {
  const fought = await foughtSince(fromMs, gameSurface.arena.boards[kind].teamsPerBattle, pieces);
  if (fought.length || !result) return fought;
  // Classic: the one table; Tag Team: one per round.
  const tables = kind === "tagTeam" ? result.rounds.map((r) => r.heroes) : [result.heroes];
  if (!tables.some((x) => x.length)) return [];
  return tables.map((heroes) => ({
    key: "",
    turns: 0,
    quick: true,
    units: heroes.map((h) => ({
      ...h,
      tried: 0,
      landed: 0,
      resisted: 0,
      turns: 0,
      kills: 0,
      died: false,
      buffs: 0,
      skills: [],
    })),
    builds: [],
  }));
}

/** Fight keys this session already asked the archive for — a capture pruned
 *  since is not asked for again on every start. */
const askedForBuilds = new Set<string>();

/** Builds for the log's past fights whose captures the archive still holds
 *  (`fightArchiveDigest` reads files only; the game is not asked). */
async function pastBuilds(
  log: ArenaLog,
  pieces: ReadonlyMap<number, UiPiece>,
): Promise<Map<string, UnitBuild[]>> {
  const out = new Map<string, UnitBuild[]>();
  for (const key of fightsToFill(log)) {
    if (askedForBuilds.has(key)) continue;
    askedForBuilds.add(key);
    const d = await api.fightArchiveDigest(key).catch(() => null);
    const builds = d ? fightBuilds(d, pieces) : [];
    if (builds.length) out.set(key, builds);
  }
  return out;
}

/** The leg's limit on one battle (Tag Team: a match), in ms; null = none. */
const limitMsOf = (step: ArenaStep, pick: Pick<ArenaPick, "teamIds">) => {
  const m = battleLimitMinutes(step, step.kind !== "classic" && matchIsQuick(step, pick.teamIds));
  return m == null ? null : m * MINUTE_MS;
};

/** How long a give-up that left the battle up waits before it is asked again. */
const GIVE_UP_AGAIN_MS = 10_000;

/** THE LEG'S BATTLE LIMIT (every leg): a battle still
 *  on screen past `limitMs` is given up, and asked again while it stays up.
 *  `perBattle`: each battle counted from when it came up (a leg of several
 *  battles); else the whole watch from its start (a Tag Team series is one
 *  limit). It runs on the run's clock (`pauseClock`), which stands still
 *  while the routine is paused, and asks nothing while paused (a paused
 *  routine gave its battle up). `onOver` is told once
 *  per battle given up. The answer ends the watch and waits for it. */
function giveUpPast(
  limitMs: number,
  perBattle: boolean,
  pauseClock: () => PauseClock,
  onOver: () => void,
) {
  const clock = () => runClockMs(pauseClock(), Date.now());
  let running = true;
  const watch = (async () => {
    let since: number | null = perBattle ? null : clock();
    let askedMs = 0;
    while (running) {
      await sleep(1000);
      if (!running) break;
      if (runPaused(pauseClock())) continue;
      // The whole-watch clock needs no read before the limit.
      if (since != null && clock() - since < limitMs) continue;
      if (!(await battleOnScreen())) {
        if (perBattle) {
          since = null;
          askedMs = 0;
        }
        continue;
      }
      since ??= clock();
      if (clock() - since < limitMs || Date.now() - askedMs < GIVE_UP_AGAIN_MS) continue;
      if (askedMs === 0) onOver();
      askedMs = Date.now();
      await api.battleGiveUp().catch(() => null);
    }
  })();
  return async () => {
    running = false;
    await watch;
  };
}

const newStepRun = (): StepRun => ({
  state: "waiting",
  ending: null,
  won: 0,
  lost: 0,
  points: 0,
  note: "",
});

/** What the arena model reads of our champions, from the account as it is
 *  now: their types, their stats (a pick's gear terms) and their builds (its
 *  build terms). One place for the run and for the page that scores a past
 *  battle again, so both judge alike. `gearOf`: the saved gear a champion
 *  will fight in (a step with Gear on, `savedGearOf`) — her stats and sets
 *  are read in it, not in what she wears now. */
export function modelReads(
  data: AccountData,
  gearOf?: (heroId: number, gearTeam?: string | null) => TeamGearEntry | undefined,
) {
  const pieceById = pieceIndex(data.pieces);
  const champById = champIndex(data.champions);
  const typeOf = (heroId: number) => champById.get(heroId)?.typeId;
  // An imported member's build to reach (`target`) is nothing `wear` puts on.
  const savedOf = (heroId: number, gearTeam?: string | null) => {
    const e = gearOf?.(heroId, gearTeam);
    return e && !e.target ? e : undefined;
  };
  const statsOf = (heroId: number, gearTeam?: string | null) => {
    const c = champById.get(heroId);
    const e = savedOf(heroId, gearTeam);
    const tot = c ? ((e && teamStatPreview(c, e, pieceById)?.saved) ?? currentTotals(c)) : null;
    return tot
      ? { speed: tot[SPD_AXIS]!, accuracy: tot[ACC_AXIS]!, resistance: tot[RES_AXIS]! }
      : undefined;
  };
  const kitOf = (heroId: number, gearTeam?: string | null) => {
    const c = champById.get(heroId);
    const e = savedOf(heroId, gearTeam);
    if (!c) return null;
    if (!e) return kitOfChamp(c, pieceById);
    const { equipped, pieces } = savedEquipped(c, e, pieceById);
    return kitOfChamp({ ...c, equipped }, pieces);
  };
  return { pieceById, champById, typeOf, statsOf, kitOf };
}

/** WHAT AN ARENA STEP PLANS WITH — the one rule for the run and for Arena
 *  stats' Chances: the game's saved teams and ours (`appArenaTeams`), the
 *  teams its list shows (`legView`), Tag Team's gear clash, and the model's
 *  reads. With Gear on, a pick is scored in the gear `playOne` puts on:
 *  each champion's saved gear in the first ticked team fielding her. */
export function arenaStepSetup(
  data: AccountData,
  step: ArenaStepSettings,
  gameSaved: readonly SavedTeam[],
) {
  const legView = arenaLegTeams(data.teams, step);
  const saved = [...gameSaved, ...appArenaTeams(data.teams)];
  const clash = step.gear && step.kind === "tagTeam" ? gearClash(legView, saved) : undefined;
  const reads = modelReads(
    data,
    step.gear
      ? savedGearOf(
          legView,
          step.teamIds.flatMap((id) => saved.find((s) => s.id === id) ?? []),
        )
      : undefined,
  );
  return { legView, saved, clash, reads };
}

/** THE LIST WEIGHED FOR EVERY ROUTINE (Arena stats' Chances): every
 *  routine's arena steps of `kind`, each team once in the gear its step puts
 *  on (`arenaStepSetup`). Classic weighs each ticked team
 *  alone, Tag Team each step's teams together. A row keeps every pick, best
 *  first (`all`), named by its routine unless that is `currentId`'s. No
 *  step at all: every team, in the gear it wears now. */
export function routinesPlan(
  routines: Routines | null,
  kind: ArenaKind,
  board: ArenaBoard,
  log: ArenaLog,
  data: AccountData,
  gameSaved: readonly SavedTeam[],
  learnFrom: LearnFrom,
  nowMs: number,
): { plan: BoardPlan; saved: SavedTeam[] } {
  const plans: { plan: BoardPlan; from: string | null; at: StepAt | null }[] = [];
  const seen = new Set<string>();
  let saved: SavedTeam[] = [...gameSaved, ...appArenaTeams(data.teams)];
  const weigh = (step: ArenaStepSettings, from: string | null, at: StepAt | null) => {
    const setup = arenaStepSetup(data, step, gameSaved);
    saved = setup.saved;
    const groups = kind === "classic" ? step.teamIds.map((id) => [id]) : [step.teamIds];
    for (const ids of groups) {
      const key = idsKey(ids);
      if (!ids.length || seen.has(key)) continue;
      seen.add(key);
      const { typeOf, statsOf, kitOf } = setup.reads;
      plans.push({
        from,
        at,
        plan: planBoard(
          { ...step, teamIds: ids },
          board,
          log,
          setup.saved,
          nowMs,
          setup.clash,
          learnFrom,
          typeOf,
          statsOf,
          kitOf,
        ),
      });
    }
  };
  // The routine shown first: a team other routines play too is its own.
  for (const { routine, step } of arenaLegs(routines, kind))
    weigh(step, routine.id === routines?.currentId ? null : routine.name, {
      routineId: routine.id,
      stepId: step.id,
    });
  if (!plans.length) weigh({ ...newArenaStep(kind), teamIds: saved.map((s) => s.id) }, null, null);
  // Open picks before those under their line, then the higher chance.
  const rank = (x: { skip: Skip | null; pick: ArenaPick }) => (x.skip == null ? 1 : 0);
  const rows = board.enemies.map((enemy, i) => {
    const at = plans.map((p) => ({ ...p.plan.rows[i]!, from: p.from, stepAt: p.at }));
    const picks = at
      .flatMap((r) =>
        r.pick ? [{ skip: r.skip, pick: r.pick, from: r.from, stepAt: r.stepAt }] : [],
      )
      .sort((a, b) => rank(b) - rank(a) || b.pick.p - a.pick.p);
    const best = picks[0];
    return {
      enemy,
      skip: best ? best.skip : (at[0]?.skip ?? ("noTeam" as const)),
      pick: best?.pick ?? null,
      all: picks.map((x) => ({ pick: x.pick, from: x.from, at: x.stepAt })),
    };
  });
  return { plan: { next: nextOf(rows), rows }, saved };
}

/** READS THE LIST THE PLAYER HAS OPEN IN THE GAME, weighed for every routine
 *  (`routinesPlan`), and keeps it as the last one, marked `shown` — the one
 *  way in for Chances and its agent tool. Opens nothing. Null: that arena is
 *  not on the game's screen. */
export async function readShownList(
  kind: ArenaKind,
  data: AccountData,
  config: AppConfig | null,
  log: ArenaLog,
): Promise<LastArenaList | null> {
  const board = await api.arenaBoardShown(kind);
  if (!board) return null;
  const atMs = Date.now();
  const list: LastArenaList = {
    board,
    ...(await everyTeamOn(board, data, config, log)),
    atMs,
    shown: true,
  };
  sendSessionState(lastListKey(data.accountId, kind), list);
  return list;
}

/** Every routine's teams on `board` as things stand now (`routinesPlan`):
 *  the list the player has open, or one a step planned with its own teams
 *  only. About as long as a step's own plan (1.6 s on a long log), so asked
 *  for only where it shows. */
export async function everyTeamOn(
  board: ArenaBoard,
  data: AccountData,
  config: AppConfig | null,
  log: ArenaLog,
): Promise<{ plan: BoardPlan; saved: SavedTeam[] }> {
  const [gameSaved, routines] = await Promise.all([
    api.arenaSavedTeams().catch((): SavedTeam[] => []),
    routinesNow(data.accountId),
  ]);
  const now = Date.now();
  const learn = learnFromConfig(config, now);
  return routinesPlan(routines, board.kind, board, log, data, gameSaved, learn, now);
}

/** Each champion's saved gear in the first of `saved`'s teams that fields
 *  her (`rowTeam`): what `wear` puts on her before an arena battle. With
 *  `gearTeam`, that team of ours's instead: the copy a Tag Team battle
 *  wears (`Clash.worn`). */
export function savedGearOf(teams: AppTeams | null | undefined, saved: readonly SavedTeam[]) {
  const out = new Map<number, TeamGearEntry>();
  for (const s of saved) {
    const team = rowTeam(teams, s)?.team;
    for (const h of s.heroIds) {
      const e = team?.entries[String(h)];
      if (e && !out.has(h)) out.set(h, e);
    }
  }
  return (heroId: number, gearTeam?: string | null) =>
    (gearTeam ? teams?.teams[gearTeam]?.entries[String(heroId)] : undefined) ?? out.get(heroId);
}

export function RoutineProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const listOf = useListJoin();
  const app = useApp();
  const [run, setRun] = useState<RoutineRunState | null>(null);
  const stopRef = useRef(false);
  // A routine is playing: a second start (a double press, an agent tool)
  // would drive the game from two loops at once.
  const liveRef = useRef(false);
  const finishRef = useRef(false);
  const clockRef = useRef<PauseClock>(PLAYING);
  const runNow = useCallback(() => runClockMs(clockRef.current, Date.now()), []);
  // A Live Arena search under way: Stop and Finish ask the game to call it
  // off instead of ending the routine on the spot (`KeyLegCtx.search`).
  const searchRef = useRef<{
    callOff: () => Promise<unknown>;
    asked: "stop" | "finish" | null;
  } | null>(null);
  // The playing run's leg-log writer: its record joins the same queue as
  // its lines, so neither write overwrites the other.
  const legWriterRef = useRef<ReturnType<typeof familyWriter<LegLog>> | null>(null);
  const appRef = useRef(app);
  useEffect(() => {
    appRef.current = app;
  });

  const patch = useCallback((f: (r: RoutineRunState) => RoutineRunState) => {
    setRun((r) => (r ? f(r) : r));
  }, []);
  const patchStep = useCallback(
    (id: string, f: (s: StepRun) => StepRun) =>
      patch((r) => ({ ...r, steps: { ...r.steps, [id]: f(r.steps[id] ?? newStepRun()) } })),
    [patch],
  );

  // The run whose record is stored (by its start), so it is stored once.
  const recordedRef = useRef<number | null>(null);
  useEffect(() => {
    const write = legWriterRef.current;
    if (!run?.done || !write || recordedRef.current === run.startedMs) return;
    recordedRef.current = run.startedMs;
    const record: RunRecord = { startedMs: run.startedMs, endedMs: run.endedMs, steps: run.steps };
    void write((l) => ({ ...l, runs: { ...l.runs, [run.routineId]: record } }))
      .then(() => patch((r) => ({ ...r, legLogged: r.legLogged + 1 })))
      .catch(() => {});
  }, [run, patch]);

  const start = useCallback(
    async (asked: Routine, deps: RoutineDeps, only?: OnlyStep) => {
      if (liveRef.current) return;
      // A farm equips and navigates between its battles: a step then would
      // take its champions and its screen.
      if (farmPlaying()) {
        console.info("[routine] not started: a farm is playing");
        void confirmRef.current?.({
          title: t("routine.farmPlaying"),
          detail: t("routine.farmPlayingDetail"),
          action: t("common.ok"),
        });
        return;
      }
      // ONE STEP ALONE: played as the whole routine is, its gear put back as
      // the routine says, but the PC stays on unless the user picks the
      // shutdown — a question only where the routine has one.
      let shutDown = only?.shutDown;
      if (only && shutDown === undefined) {
        shutDown = false;
        if (asked.shutdownOn.length && confirmRef.current) {
          const go = await confirmRef.current({
            title: t("routine.onlyStepTitle"),
            detail: t("routine.onlyStepDetail"),
            action: t("routine.onlyStepKeepOn"),
            alt: { label: t("routine.onlyStepShutDown"), onPick: () => (shutDown = true) },
            timeoutMs: SHUTDOWN_ASK_MS.start,
            timeoutAnswer: true,
          });
          if ((!go && !shutDown) || liveRef.current) return;
        }
      }
      const routine = only ? onlyStepOf(asked, only.stepId, shutDown === true) : asked;
      if (!routine) return;
      // A routine that shuts the PC down says so first; unanswered, it
      // starts — Cancel does not start it. One step
      // whose shutdown the user just chose is not asked again.
      if (!only && routine.shutdownOn.length && confirmRef.current) {
        const go = await confirmRef.current({
          title: t("routine.shutdownStartTitle"),
          detail: t("routine.shutdownStartDetail"),
          action: t("routine.shutdownStart"),
          timeoutMs: SHUTDOWN_ASK_MS.start,
          timeoutAnswer: true,
        });
        console.info(`[routine] shutdown-at-end question at start: ${go ? "start" : "cancelled"}`);
        if (!go || liveRef.current) return;
      }
      console.info(`[routine] started: ${routine.steps.length} step(s)`);
      liveRef.current = true;
      stopRef.current = false;
      finishRef.current = false;
      clockRef.current = PLAYING;
      void api.liveArenaHold(false).catch(() => {});
      const accountId = deps.data.accountId;
      setRun({
        routineId: routine.id,
        startedMs: Date.now(),
        endedMs: null,
        steps: Object.fromEntries(routine.steps.map((s) => [s.id, newStepRun()])),
        currentStepId: null,
        arena: null,
        keyNow: null,
        open: {},
        logged: 0,
        legLogged: 0,
        clock: PLAYING,
        callingOff: false,
        done: false,
      });
      // A leg's line goes to the stored leg log — two runs' lines of one
      // day both stay.
      // Lines go in batches: a busy leg writes several a second, and each
      // write is a whole load and save of the log, and a re-read by every
      // card that shows it.
      const writeLegLog = familyWriter(accountId, LEG_LOG_FAMILY, decodeLegLog);
      legWriterRef.current = writeLegLog;
      let pendingLines: { stepId: string; line: LegLine }[] = [];
      let flushTimer: ReturnType<typeof setTimeout> | null = null;
      const flushLines = async () => {
        if (flushTimer) clearTimeout(flushTimer);
        flushTimer = null;
        const lines = pendingLines;
        pendingLines = [];
        if (!lines.length) return;
        const keepMs = legLogKeepMs(appRef.current.config?.recorder.routine_log_keep_days);
        await writeLegLog((l) =>
          lines.reduce((x, p) => withLegLine(x, p.stepId, p.line, keepMs), l),
        )
          .then(() => patch((r) => ({ ...r, legLogged: r.legLogged + 1 })))
          .catch(() => {});
      };
      const logLine = (stepId: string, line: LegLine) => {
        pendingLines.push({ stepId, line });
        flushTimer ??= setTimeout(() => void flushLines(), LEG_LOG_FLUSH_MS);
      };
      /** The battle a step now plays, for Today's top line; null once its
       *  row is written or the step ends. */
      const openLine = (stepId: string, line: OpenLine | null) =>
        patch((r) => {
          const { [stepId]: _was, ...rest } = r.open;
          return { ...r, open: line ? { ...rest, [stepId]: line } : rest };
        });
      /** What a leg is doing now: its card only. */
      const stepStatus = (stepId: string, s: string) =>
        patchStep(stepId, (r) => ({ ...r, note: s }));
      /** Why a leg ended, an error, a spend: its card and its log — a leg
       *  that stops with only its card saying why leaves nothing behind once
       *  the run is over. */
      const stepNote = (stepId: string, s: string, heroIds: number[] = []) => {
        stepStatus(stepId, s);
        logLine(stepId, { atMs: Date.now(), text: s, heroIds });
      };
      // The log as this run last wrote it — what its reads go by. Only a
      // read that worked seeds the writer: an empty log stood in for an
      // unreadable one would be written over the real one.
      const rawLog: unknown = await loadStored({ account: accountId }, ARENA_LOG_FAMILY).catch(
        () => undefined,
      );
      let log = decodeArenaLog(rawLog ?? null);
      const writeArenaLog = familyWriter(
        accountId,
        ARENA_LOG_FAMILY,
        decodeArenaLog,
        rawLog === undefined ? null : log,
      );
      // The Arena page, the Routine page and agent tools edit the avoided
      // list while a routine plays: every write goes through the writer.
      const updateLog = async (f: (l: ArenaLog) => ArenaLog) => {
        log = await writeArenaLog(f);
      };
      /** The routine's own gems a day, less what every leg spent today. */
      const routineGemsLeft = (nowMs: number) => routine.gemsPerDay - gemsToday(log, nowMs);
      const { pieceById, champById, typeOf } = modelReads(deps.data);
      // Past battles logged before builds were kept get theirs from the
      // archive, in the background — reading files never waits on a battle.
      void pastBuilds(log, pieceById)
        .then((got) => (got.size ? updateLog((l) => withBuilds(l, got)) : undefined))
        .catch(() => {});
      // Who wears what as the legs move it, and what they wore at the start —
      // as the GAME says it, where it answers; the stored roster lags any
      // move made outside the app.
      const gameWorn = async () => wornOfRoster(await api.championsList().catch(() => null));
      const started = await gameWorn();
      /** When `worn` was last read from the game; 0 = never. */
      let wornReadAt = started ? Date.now() : 0;
      const worn = started ?? wornOf(deps.data.champions);
      const wornAtStart = new Map(worn);
      /** `worn` read from the game again, before anything is decided from
       *  it: the record follows only the routine's own equips, so a piece
       *  moved by anything else left a champion it thought geared fighting
       *  half-geared. An unread answer keeps it. */
      const readWorn = async () => {
        // Read moments ago (a Tag Team pick equips its teams back to back):
        // `worn` has followed our own equips since, and a move from outside
        // inside that window is not worth a full roster read per team.
        if (Date.now() - wornReadAt < WORN_FRESH_MS) return;
        const live = await gameWorn();
        if (!live) return;
        wornReadAt = Date.now();
        worn.clear();
        for (const [h, g] of live) worn.set(h, g);
      };
      /** Waits while the player is in a match — a battle on the game's
       *  screen, a Live Arena search or draft — saying so on the leg's
       *  line. False when the run was stopped meanwhile. */
      const matchOff = async (stepId: string): Promise<boolean> => {
        // A read the game did not take is a freeze: the battle is still
        // there until the game ANSWERS that it is gone, or stays silent for
        // `LOST_MS` (then the next leg finds out for itself).
        const quiet = silence();
        const on = async () => (await matchOnScreenRead(quiet)) ?? !quiet.failed();
        if (!(await on())) return true;
        stepStatus(stepId, t("routine.waitingBattleEnd"));
        // Over once nothing of it has shown for `MATCH_GONE_MS`: the gap
        // between a draft and its battle is not the end of the match.
        let goneSince: number | null = null;
        while (!stopped()) {
          await sleep(BATTLE_LOOK_MS);
          if (await on()) goneSince = null;
          else if (Date.now() - (goneSince ??= Date.now()) >= MATCH_GONE_MS) break;
        }
        return !stopped();
      };
      // Every round of every leg starts here: paused, it waits; a match on
      // screen — a battle played by hand, a Live Arena search, draft or
      // battle — it never takes the screen from (a
      // Classic leg waiting out its free list in place pulled the game out
      // of a Live Arena battle).
      // A hold right after one that read the screen clear skips the read
      // (`HOLD_FRESH_MS`): a key leg holds at the top of its round and again
      // before it opens its place, each a few game reads. `again` reads
      // anyway — the game has just said a match is on.
      let clearAt = 0;
      const holdWhilePaused = async (stepId: string, again = false) => {
        while (runPaused(clockRef.current) && !stopRef.current) await sleep(500);
        if (!again && Date.now() - clearAt < HOLD_FRESH_MS) return;
        if (await matchOff(stepId)) clearAt = Date.now();
      };
      /** NEW GEAR PER STEP: a step with gear
       *  handling upgrades and sells what dropped since it began, as a farm
       *  does (`gearPass`) — after each battle of a team step, between the
       *  stages of a city or forest step, and once at the step's end. Keyed
       *  by step: the pieces held when it began. */
      const gearBefore = new Map<string, ReadonlySet<number> | null>();
      const gearBegin = async (step: RoutineStep) => {
        const g = step.newGear;
        if (!g || !gearOn(g) || gearBefore.has(step.id)) return;
        try {
          gearBefore.set(step.id, new Set((await gearNow(t, accountId)).pieces.map((p) => p.id)));
        } catch (e) {
          gearBefore.set(step.id, null);
          stepNote(step.id, uiMsgFromError(t, e));
        }
      };
      /** One pass over the step's new gear; a failure is said and the step
       *  goes on, the next pass takes what is left. */
      const gearStep = async (step: RoutineStep) => {
        const before = gearBefore.get(step.id);
        if (!before || !step.newGear || stopRef.current) return;
        const did = { upgraded: 0, sold: 0 };
        appRef.current.holdLiveSync("routine-gear", true);
        try {
          const answer = await gearPass({
            t,
            accountId,
            settings: step.newGear,
            subject: newGear(before),
            goals: [],
            guardTeamGear: appRef.current.config?.gear.guard_team_gear,
            held: async () => {
              while (runPaused(clockRef.current) && !stopRef.current) await sleep(500);
              return !stopRef.current;
            },
            silver: silverNow,
            onDone: (x) => {
              did.upgraded += x.upgraded ?? 0;
              did.sold += x.sold ?? 0;
            },
          });
          if (answer.end === "noSellfile") {
            gearBefore.set(step.id, null);
            stepNote(step.id, t("farm.gearNoSellfile"));
          } else if (did.upgraded || did.sold) stepNote(step.id, t("routine.gearDid", did));
        } catch (e) {
          stepNote(step.id, uiMsgFromError(t, e));
        } finally {
          appRef.current.holdLiveSync("routine-gear", false);
        }
      };
      /** A Play of the routine's starts as paused as the routine is, and
       *  Resume plays it in its own way. */
      const startRun = async (
        team: FieldedTeam,
        options: Omit<RunOptions, "paused">,
        /** The leg's battle limit (`maxMinutes`): null = none. */
        limit: { stepId: string; minutes: number | null } | null = null,
      ) => {
        const minutes = limit?.minutes ?? null;
        if (!limit || minutes == null || options.how.way === "quick")
          return appRef.current.startBattleRun(team, {
            ...options,
            paused: runPaused(clockRef.current),
          });
        // Each battle of the run counted from when it came up.
        const stopWatch = giveUpPast(
          minutes * MINUTE_MS,
          true,
          () => clockRef.current,
          () => {
            stepNote(limit.stepId, t("routine.timeUp", { minutes }));
          },
        );
        try {
          return await appRef.current.startBattleRun(team, {
            ...options,
            paused: runPaused(clockRef.current),
          });
        } finally {
          await stopWatch();
        }
      };

      // A place the account cannot play yet (its level, or no clan for a
      // clan boss) is never opened: the game would only raise its error. An
      // unread gate goes ahead, as before.
      const locked = async (step: RoutineStep): Promise<boolean> => {
        const place =
          step.k === "team"
            ? deps.data.teams.teams[step.teamId]?.battle.place
            : step.k === "arena"
              ? arenaPlaceOf(step.kind)
              : keyLegGatePlace(step);
        const gate = place ? await api.placeGate(place).catch(() => null) : null;
        if (!gate || gate.open) return false;
        // Closed at a level the account already has: the clan is what is
        // missing (a clan boss), not the level.
        const have = appRef.current.account?.level;
        const need = gate.level;
        stepNote(
          step.id,
          need != null && (have == null || have < need)
            ? t("routine.placeLocked", { level: need })
            : t("routine.placeLockedClan"),
        );
        return true;
      };

      /** The last step that began: the run's closing put-back writes there. */
      let lastStepId: string | null = null;
      /** WHETHER A BACKGROUND RUN IS GOING — ours or not: the game changes no
       *  gear on a champion the run holds (`EQUIP_IN_BACKGROUND`). A leg beside the run that would equip one of them is
       *  played after it (`wear`, `GearHeld`); `freeFor` puts what it can on
       *  before the run starts.
       *  The game is asked, so a run the routine did not start counts too;
       *  an unread answer lets the equip try, and fail as the game refuses. */
      const runGoing = async () => !!(await api.backgroundState().catch(() => null))?.active;
      /** All of `equips` in one batch, under the live poll's hold every equip
       *  takes (`EQUIP_SYNC_HOLD`). `failed` then hears each one that failed;
       *  one that throws ends the reporting. A batch that could not run at
       *  all failed for every champion. The store is brought forward ONCE,
       *  from every outcome, before the hold lifts (see `equipManyTracked`). */
      const equipEach = async (
        equips: GearEquip[],
        failed: (e: unknown, heroId: number) => void,
        gone?: number[],
      ) => {
        appRef.current.holdLiveSync(EQUIP_SYNC_HOLD, true);
        const outcomes: EquipOutcome[] = [];
        try {
          const failures = await equipManyTracked(
            deps.data.accountId,
            worn,
            equips,
            outcomes,
            gone,
          ).catch((error: unknown) => equips.map((e) => ({ heroId: e.heroId, error })));
          for (const f of failures) failed(f.error, f.heroId);
        } finally {
          if (outcomes.length) await storeAfterEquip(deps.data.accountId, outcomes);
          appRef.current.holdLiveSync(EQUIP_SYNC_HOLD, false);
        }
      };
      /** Every champion whose gear differs from the start equipped again
       *  with what they wore then; `stepId`'s row says so. One that fails
       *  gets a line; nothing more can be done for it. */
      const putBack = async (stepId: string | null) => {
        await readWorn();
        const back = gearBack(wornAtStart, worn);
        if (!back.length) return;
        const heroIds = back.map((e) => e.heroId);
        // A start the game refused is answered by logging in again
        // (`heroes_selection`): every equip now would fail. Wait for it.
        if (!(await loggedInWithin(RELOG_WAIT_MS))) {
          if (stepId)
            logLine(stepId, { atMs: Date.now(), text: t("routine.gearBackNoGame"), heroIds });
          return;
        }
        // A background run still going (Stop leaves the game's run going):
        // every champion keeps what she wears — the game would refuse.
        if (await runGoing()) {
          if (stepId)
            logLine(stepId, {
              atMs: Date.now(),
              text: t("routine.gearBackHeld"),
              heroIds,
            });
          return;
        }
        if (stepId) stepStatus(stepId, t("routine.puttingGearBack"));
        // One line per reason, naming every champion it hit — not one each.
        const failed = new Map<string, number[]>();
        await equipEach(back, (e, heroId) => {
          const why = uiMsgFromError(t, e);
          failed.set(why, [...(failed.get(why) ?? []), heroId]);
        });
        if (stepId)
          for (const [why, ids] of failed)
            logLine(stepId, {
              atMs: Date.now(),
              text: t("routine.gearBackFailed", { why }),
              heroIds: ids,
            });
      };
      /** `stepId:heroId` already told a saved piece of hers is gone. */
      const goneSaid = new Set<string>();
      /** A step's saved gear on its champions — `team`'s (the battle plan's
       *  team where the leg names one), else the app
       *  team with exactly these champions (none: nothing to equip). Only
       *  `heroIds` are equipped where given — the champions THIS battle
       *  fields, not the plan team's whole pool. What it equipped is a line
       *  naming the team and the champions. An equip
       *  that fails writes a line, puts every champion back in the gear they
       *  wore at the start and throws `GearFailed`: the step is passed.
       *  Answers the id of the team whose gear they wear, for the log. */
      const wear = async (
        stepId: string,
        heroIds: readonly number[],
        team?: Team,
        /** What a champion the background battles hold does (`HeldGear`). */
        heldDoes: HeldGear = "waits",
      ) => {
        const m = team ?? matchingTeam(deps.data.teams, heroIds)?.team;
        // Its id, for the lines that name the gear (`LegLine.gearTeamId`).
        const gearTeamId = Object.entries(deps.data.teams?.teams ?? {}).find(
          ([, x]) => x === m,
        )?.[0];
        const needed = (h: number) => !heroIds.length || heroIds.includes(h);
        // One piece saved on two members can never be worn by both: each
        // battle's equip would take it back from the other, forever. The
        // step is skipped with the names, so the team can be saved again.
        // Only where both fight here: a pool's bench shares harmlessly.
        const namesOf = (ids: readonly number[]) =>
          listOf(ids.map((h) => markName(champDisplayName(champById.get(h), deps.heroOf, t))));
        const shared = m ? sharedSavedPiece(m, needed) : null;
        if (m && shared) {
          stepNote(
            stepId,
            t("routine.gearShared", { team: markName(m.name), names: namesOf(shared.heroIds) }),
            shared.heroIds,
          );
          throw new GearFailed();
        }
        if (!m) return;
        await readWorn();
        const todo = gearToPut(m, worn).filter((e) => needed(e.heroId));
        // Nothing to move leaves the step's line as the leg last set it.
        if (!todo.length) return gearTeamId;
        stepStatus(stepId, t("routine.puttingOnGear"));
        // A champion a background run holds is refused BY THE GAME, one by
        // one (the backend leaves her out, `EQUIP_IN_BACKGROUND`); the free
        // ones are equipped beside the run. She
        // fights in the run, so the leg waits for it (`GearHeld`).
        const held: number[] = [];
        const gone: number[] = [];
        try {
          await equipEach(
            todo,
            (e, heroId) => {
              if (uiMsgOfError(e)?.key === BACKEND_MSG.EQUIP_IN_BACKGROUND) held.push(heroId);
              else throw e;
            },
            gone,
          );
        } catch (e) {
          const text = t("routine.gearFailed", {
            team: markName(m.name),
            why: uiMsgFromError(t, e),
          });
          await putBack(stepId);
          // Last, so the step's line keeps why it was skipped.
          stepNote(
            stepId,
            text,
            todo.map((x) => x.heroId),
          );
          throw new GearFailed();
        }
        const done = todo.map((x) => x.heroId).filter((h) => !held.includes(h));
        if (done.length)
          logLine(stepId, {
            atMs: Date.now(),
            text: t("routine.gearPutOn", { team: markName(m.name), names: namesOf(done) }),
            heroIds: done,
            ...(gearTeamId != null ? { gearTeamId } : null),
          });
        // Once per step and champion: her saved gear stays unworn, so every
        // battle equips her again and finds the piece gone again.
        const newlyGone = gone.filter((h) => !goneSaid.has(`${stepId}:${h}`));
        for (const h of newlyGone) goneSaid.add(`${stepId}:${h}`);
        if (newlyGone.length)
          logLine(stepId, {
            atMs: Date.now(),
            text: t("routine.gearGone", { names: namesOf(newlyGone) }),
            heroIds: newlyGone,
          });
        if (!held.length) return gearTeamId;
        if (heldDoes === "fights") stepNote(stepId, t("routine.gearHeldFights"), held);
        else {
          stepNote(
            stepId,
            t(heldDoes === "skips" ? "routine.gearHeldStage" : "routine.gearHeld"),
            held,
          );
          throw new GearHeld();
        }
        return gearTeamId;
      };

      /** The teams whose saved gear a leg puts on, as far as they are known
       *  before it plays: a team leg's and Live Arena's one team, an arena
       *  leg's ticked ones (ours and the game's saved teams with an app
       *  team's champions), a city or forest leg's gear team(s) (known up front, so they are freed like the rest).
       *  `gameSaved` reads the game's saved teams, once for every arena leg. */
      const legTeams = async (
        step: RoutineStep,
        gameSaved: () => Promise<SavedTeam[]>,
      ): Promise<Team[]> => {
        const teams = deps.data.teams;
        if (step.k === "team" || step.k === "liveArena") {
          const team = step.teamId ? teams.teams[step.teamId] : undefined;
          if (!team) return [];
          // A team leg fields only some of its members; Live Arena's draft
          // can pick any of them.
          return step.k === "team"
            ? [
                onlyMembers(
                  team,
                  teamLegFighters(team, (h) => champById.has(h)),
                ),
              ]
            : [team];
        }
        if (step.k !== "arena") return (legGearTeams(step, teams) ?? []).map((g) => g.team);
        const game = await gameSaved();
        const ticked = new Set(step.teamIds);
        // A saved arena team's row names the champions it fields: never the
        // app team's reserves.
        const view = arenaLegTeams(teams, step);
        return [...game, ...appArenaTeams(teams)].flatMap((s) => {
          const team = ticked.has(s.id) ? rowTeam(view, s)?.team : undefined;
          return team ? [onlyMembers(team, s.heroIds)] : [];
        });
      };
      /** Before a background run locks `runIds` (just equipped with their
       *  saved gear): each piece they wear that a team of a later leg with
       *  gear on has saved goes onto that team now (`gearToFree`), so the leg
       *  plays BESIDE the run rather than after it. An equip that fails here
       *  costs nothing: the leg equips again when it plays. */
      const freeFor = async (runIds: readonly number[]) => {
        let game: Promise<SavedTeam[]> | undefined;
        const gameSaved = () => (game ??= api.arenaSavedTeams().catch(() => []));
        const later: Team[] = [];
        for (const s of routine.steps)
          if (!s.skipped && stepEquips(s) && !begun.has(s.id) && besideRun(s))
            later.push(...(await legTeams(s, gameSaved)));
        if (!later.length) return;
        await readWorn();
        const runsTeam = matchingTeam(deps.data.teams, runIds)?.team;
        // No saved gear for the run: what they wear is what it fights in.
        const runSaved = runsTeam
          ? teamSavedPieces(runsTeam)
          : new Set(runIds.flatMap((h) => Object.values(worn.get(h) ?? {})));
        const todo = gearToFree(later, runIds, runSaved, worn);
        if (todo.length) await equipEach(todo, () => {});
      };

      const runTeam = async (step: TeamStep): Promise<StepEnding> => {
        const team = deps.data.teams.teams[step.teamId];
        const fielded = team && fieldTeam(step.teamId, team, champById, deps.heroOf, t);
        if (!fielded) {
          stepNote(step.id, t("routine.noTeam"));
          return "cantStart";
        }
        // The Hydra takes each champion once per rotation: a team it would
        // refuse is never sent to its screen, and the next team gets the key.
        // The backend's rule, the one the start applies (`hydraRefusal`).
        const heroIds = fielded.slots.flatMap((s) => (s.hero_id != null ? [s.hero_id] : []));
        if (isHydraPlace(fielded.place)) {
          const why = await api.hydraRefusal(heroIds).catch(() => null);
          if (why) {
            stepNote(step.id, uiMsg(t, why));
            return "cantStart";
          }
        }
        // Only who can fight gets gear: the field, or a pool whole
        // (`teamLegFighters`).
        if (step.gear)
          await wear(
            step.id,
            teamLegFighters(team, (h) => champById.has(h)),
            team,
          );
        // Each battle a line of the step's log the moment it is over, as a
        // key leg's: Today lists it while the step
        // plays, and keeps the last one once nothing plays. The
        // next one plays at once, so it is open from there.
        const playingLine = (): LegLine => ({
          atMs: Date.now(),
          text: markName(team.name),
          heroIds,
        });
        openLine(step.id, playingLine());
        const br = await startRun(
          fielded,
          {
            times: step.times,
            stopAfterMisses: step.stopAfterMisses,
            useHere: false,
            // Super Raid only where the place has it: a step kept on through
            // a change of team plays its new place without (its price unread).
            how: {
              ...step.how,
              superRaid: step.how.superRaid && placeSwitches(fielded.place).superRaid,
            },
            // Its time so far counts from the start, not from the time
            // between battles before it.
            onStart: () => openLine(step.id, playingLine()),
            onBattle: async (r) => {
              logLine(step.id, {
                atMs: r.endedMs,
                text: markName(team.name),
                heroIds,
                won: wonOf(r.result),
                ...(r.ms != null ? { battleMs: r.ms } : null),
                ...(r.turns != null ? { turns: r.turns } : null),
              });
              openLine(step.id, playingLine());
              await gearStep(step);
            },
          },
          { stepId: step.id, minutes: step.maxMinutes },
        );
        const results = br.results;
        patchStep(step.id, (s) => ({
          ...s,
          won: results.filter((x) => x.result === "won").length,
          lost: results.filter((x) => x.result === "lost").length,
          note: br.note,
        }));
        switch (br.endReason) {
          case "you":
            return "you";
          case "failed":
            return "failed";
          case "limit":
            return br.limit?.k === "outOf" && results.length === 0 ? "cantStart" : "done";
          default:
            return "done";
        }
      };

      // A key leg (src/keyLegRun.ts): the game's saved teams of its place's
      // group, read once per kind of leg.
      const savedTeams = new Map<KeyStep["k"], SavedTeam[]>();
      /** `beside`: the leg plays beside a background run (the second lane),
       *  so it takes the screen per stage. */
      const runKey = async (step: KeyStep, beside = false): Promise<StepEnding | "waiting"> => {
        // The Cursed City and the Grim Forest play the game's pick per stage,
        // or ours.
        if (!savedTeams.has(step.k))
          savedTeams.set(
            step.k,
            isSavedTeamLeg(step.k) ? await api.keyLegSavedTeams(step.k).catch(() => []) : [],
          );
        // What the leg is on, so the battle that ends is logged with it.
        let playing: { what: string; heroIds: number[]; stageId: number | null } | null = null;
        // When the battle Today shows as playing began; null between battles.
        let opened: number | null = null;
        // The team whose saved gear the battle being played wears.
        let gearTeamId: string | undefined;
        const note = (s: string) => stepNote(step.id, s);
        // A city or forest stage a held champion would fight is passed; the
        // leg plays its next (`HeldGear`).
        const heldDoes: HeldGear =
          step.k === "cursedCity" || step.k === "grimForest" ? "skips" : "waits";
        // A city or forest leg wears its gear team's gear and nothing else
        // (one source); the others their switch.
        const stepWear = async (heroIds: readonly number[], team?: Team) => {
          gearTeamId = (namesGearTeam(step) ? team != null : keyStepEquips(step))
            ? await wear(step.id, heroIds, team, heldDoes)
            : undefined;
        };
        /** The battle being played, on top of Today since `opened`. */
        const showPlaying = () => {
          if (!playing) return;
          const { what, heroIds, stageId } = playing;
          openLine(step.id, {
            atMs: opened ?? Date.now(),
            text: what,
            heroIds,
            ...(stageId != null ? { stageId } : null),
            ...(gearTeamId != null ? { gearTeamId } : null),
          });
        };
        return runKeyLeg(step, {
          t,
          data: deps.data,
          heroOf: deps.heroOf,
          champById,
          wear: stepWear,
          saved: savedTeams.get(step.k) ?? [],
          note,
          status: (s) => stepStatus(step.id, s),
          counted: (won, log = true, battleMs, turns) => {
            if (log)
              logLine(step.id, {
                atMs: Date.now(),
                text: playing?.what ?? "",
                heroIds: playing?.heroIds ?? [],
                won,
                ...(playing?.stageId != null ? { stageId: playing.stageId } : null),
                ...(battleMs != null ? { battleMs } : null),
                ...(turns != null ? { turns } : null),
                ...(gearTeamId != null ? { gearTeamId } : null),
              });
            patchStep(step.id, (s) => ({
              ...s,
              won: s.won + (won === true ? 1 : 0),
              lost: s.lost + (won === false ? 1 : 0),
            }));
            opened = null;
            openLine(step.id, null);
          },
          now: (what, heroIds, stageId = null) => {
            // The same battle named again (its team found) keeps its start.
            const same = opened != null && playing?.what === what && playing.stageId === stageId;
            playing = { what, heroIds, stageId };
            if (!same) opened = Date.now();
            patch((r) => ({ ...r, keyNow: { stepId: step.id, what, heroIds, stageId } }));
            showPlaying();
          },
          play: async (team, gearFrom, presets) => {
            // A Live Arena battle begins in its draft, so it never equips
            // here: the leg wore its team's gear before the first search.
            if (step.k !== "liveArena")
              await stepWear(
                team.slots.flatMap((x) => x.hero_id ?? []),
                gearFrom,
              );
            return startRun(
              team,
              {
                times: 1,
                stopAfterMisses: 0,
                useHere: true,
                how: team.how,
                presets,
                // Its time so far counts from the start, not from the time
                // between battles before it.
                onStart: () => {
                  opened = Date.now();
                  showPlaying();
                },
              },
              { stepId: step.id, minutes: step.maxMinutes },
            );
          },
          stopped,
          stopNow: () => stopRef.current,
          paused: () => runPaused(clockRef.current),
          search: async (find, calledOff) => {
            const s: NonNullable<typeof searchRef.current> = {
              callOff: () => api.liveArenaCancelSearch(),
              asked: null,
            };
            searchRef.current = s;
            try {
              const r = await find();
              if (s.asked && calledOff(r))
                (s.asked === "stop" ? stopRef : finishRef).current = true;
              // An opponent came first: Finish plays the match out, a Stop
              // is dropped — asked again, it walks out of the draft.
              else if (s.asked === "finish") finishRef.current = true;
              else if (s.asked) note(t("routine.callOffTooLate", { stop: t("battleRun.stop") }));
              return r;
            } finally {
              searchRef.current = null;
              patch((r) => ({ ...r, callingOff: false }));
            }
          },
          hold: (again) => holdWhilePaused(step.id, again),
          screen: beside ? (fn) => screen.run(fn) : (fn) => fn(),
          freeFor: (runIds) => (keyStepEquips(step) ? freeFor(runIds) : Promise.resolve()),
          gearHeld: (e) => e instanceof GearHeld,
          backgroundOver: async () => {
            // A read the game did not take is not an ending: the run is going
            // until the game ANSWERS it is over, or stays silent for
            // `LOST_MS`, else one hiccup spends the held stages' one retry.
            const quiet = silence();
            const going = async () => {
              const s = await api.backgroundState().catch(() => null);
              if (!s) return !quiet.failed();
              quiet.answered();
              return s.active;
            };
            while (!stopped() && (await going())) await pollWait(BACKGROUND_LOOK_MS, stopped);
            return !stopped();
          },
          yieldScreen: () => {
            if (beside) return;
            screen.release();
            lane2 ??= playBesideRun();
          },
          takeScreen: async () => {
            if (beside) return;
            await screen.acquire();
            // Back to the leg whose run it is.
            patch((r) => ({ ...r, currentStepId: step.id, arena: null, keyNow: null }));
          },
          gemsLeft: () => routineGemsLeft(Date.now()),
          spendGems: (kind, gems) => updateLog((l) => spendGems(l, kind, gems, Date.now())),
          // A log that cannot be read skips nothing: the stages are tried
          // again rather than the whole leg failing on a skip list.
          lostToday: async (place, difficulty) =>
            lostToday(
              decodeLegLog(
                await loadStored({ account: accountId }, LEG_LOG_FAMILY).catch(() => null),
              ),
              place,
              difficulty,
              Date.now(),
            ),
          loseStage: async (place, difficulty, stageId) => {
            await writeLegLog((l) => loseStage(l, place, difficulty, stageId, Date.now()));
          },
          recordBattle: async (b) => {
            await updateLog((l) => recordBattle(l, b));
            patch((r) => ({ ...r, logged: r.logged + 1 }));
          },
          fightsSince: (fromMs) => foughtSince(fromMs, 1, pieceById),
          pickedBuild: (heroId) => {
            const c = champById.get(heroId);
            return c ? pickedBuild(c, pieceById) : null;
          },
          // Beside a background run no leg steps aside: the second lane has
          // no turn to come back in.
          tagTeamComing: () =>
            !beside &&
            routine.steps.some(
              (s) => !s.skipped && s.k === "arena" && s.kind === "tagTeam" && !ended.has(s.id),
            ),
          // Beside a background run the arena legs that stepped aside wait
          // for the first lane, whose list (`waiting`) they are on.
          between: async () => {
            await gearStep(step);
            if (beside || !(await playDueArenas())) return;
            // Back to this leg.
            patch((r) => ({ ...r, currentStepId: step.id, arena: null, keyNow: null }));
            patchStep(step.id, (s) => ({ ...s, state: "live" }));
          },
        });
      };

      // The soonest a leg that stepped aside wants to look again.
      let nextLookMs = WAIT_POLL_MS;
      // When each arena leg that stepped aside has its free list again.
      const arenaDue = new Map<string, number>();
      // An arena leg that stepped aside while it waited for a free list
      // picks up where it was when it comes back.
      const arenaCarry = new Map<
        string,
        { played: number; mine: ArenaBattle[]; gemsSpent: number }
      >();
      // An arena leg waiting for its free list: the list it waits on (when it
      // last changed) and the board and plan it showed then.
      const arenaWaitOn = new Map<
        string,
        { refreshedMs: number; board: ArenaBoard; plan: BoardPlan }
      >();
      /** `mayYield`: another leg can play meanwhile, so a wait for a free
       *  list hands over ("waiting") instead of waiting here. `beside`: the
       *  leg plays in the second lane, so it lends the screen out while it
       *  waits here, and the run's leg can start its next run meanwhile. */
      const runArena = async (
        step: ArenaStep,
        mayYield: boolean,
        beside: boolean,
      ): Promise<StepEnding | "waiting"> => {
        const kind = step.kind;
        const status = (s: string) => stepStatus(step.id, s);
        const note = (s: string) => stepNote(step.id, s);
        const tokenKey = gameSurface.arena.boards[kind].tokens;
        // Said at once: the first board read takes a while, and a leg that
        // is live with nothing to say reads as stuck.
        status(t("routine.readingList"));
        /** A token to play with — refilled when the leg says so, inside the
         *  leg's and the routine's gems a day. */
        const haveTokens = async (have: number | null): Promise<boolean> => {
          if ((have ?? 0) >= 1) return true;
          if (step.refill === "none") {
            note(t("routine.outOfTokens"));
            return false;
          }
          const now = Date.now();
          // Tag Team's day ends at the 00:00 UTC token refill; Classic has
          // no session, so its terms are the hours window and the gems.
          const terms = refillTerms({
            gems:
              step.refill === "buy"
                ? gemsForRefill(legGemsLeft(step, log, routineGemsLeft(now), now), lastPrice)
                : 0,
            withinHours: step.refillWithinHours,
            minSessionMinutes: step.minSessionMinutes,
            ...(kind === "tagTeam"
              ? sessionClock(TAG_TEAM_SESSIONS, now)
              : { leftMin: null, nextOpenMin: null }),
          });
          try {
            const r = await api.arenaRefill(kind, terms.gems, terms.heldWithinMinutes);
            if (r.gems > 0) {
              gemsSpent += r.gems;
              lastPrice = r.gems;
              await updateLog((l) => spendGems(l, kind, r.gems, Date.now()));
            }
            note(r.item ? t("routine.refillUsed") : t("routine.refillBought", { gems: r.gems }));
            return true;
          } catch (e) {
            note(
              terms.late
                ? t("routine.refillLate", { n: step.minSessionMinutes })
                : t("routine.outOfTokensWhy", { why: uiMsgFromError(t, e) }),
            );
            return false;
          }
        };
        // The game's saved teams and ours (`appArenaTeams`). An account
        // below level 30 has no saved teams; a failed read still leaves ours,
        // and fails the leg only when there are none.
        let gameSaved: SavedTeam[] = [];
        try {
          gameSaved = await api.arenaSavedTeams();
        } catch (e) {
          note(uiMsgFromError(t, e));
          if (!appArenaTeams(deps.data.teams).length) return "failed";
        }
        const { legView, saved, clash, reads } = arenaStepSetup(deps.data, step, gameSaved);
        // Teams that can never form a battle: no new list changes that, so
        // the leg cannot start rather than refresh and wait for ever.
        const never = unfieldable(step, saved, clash);
        if (never) {
          note(t(never === "share" && step.gear ? "routine.noTrioGear" : NEVER_FIELDS[never]));
          return "cantStart";
        }
        const carry = arenaCarry.get(step.id);
        arenaCarry.delete(step.id);
        const mine: ArenaBattle[] = [...(carry?.mine ?? [])];
        let gemsSpent = carry?.gemsSpent ?? 0;
        let lastPrice = 0;
        let played = carry?.played ?? 0;
        /** The leg steps aside: it picks up here when it comes back. */
        const carryOn = () => arenaCarry.set(step.id, { played, mine, gemsSpent });
        /** The leg's count is reached: this run's battles, or the game day's. */
        const enough = () =>
          step.times > 0 &&
          (step.perDay ? battlesToday(log, kind, Date.now()) : played) >= step.times;
        // What the page sees: the board as last read, and where the battle
        // now being set up or played is (`stage`).
        let phase: ArenaPhase = "list";
        let waitingFor: string | null = null;
        let playing: ArenaNow["playing"] = null;
        let shown: { board: ArenaBoard | null; plan: BoardPlan | null } = {
          board: null,
          plan: null,
        };
        const publish = () =>
          patch((r) => ({
            ...r,
            arena: {
              stepId: step.id,
              board: shown.board,
              plan: shown.plan,
              next: shown.plan?.next ?? null,
              saved,
              battles: [...mine],
              gemsSpent,
              phase,
              playing,
              waitingFor,
            },
          }));
        const show = (board: ArenaBoard | null, plan: BoardPlan | null) => {
          shown = { board, plan };
          // The list as last read, kept for Arena stats' Chances once the
          // step is over.
          if (board)
            sendSessionState<LastArenaList>(lastListKey(deps.data.accountId, kind), {
              board,
              plan,
              saved,
              atMs: Date.now(),
            });
          publish();
        };
        /** Waits for the free list, on the list last read. True: the steps
         *  beside this one play meanwhile, and the leg returns "waiting". */
        const waitForList = async (secs: number | null): Promise<boolean> => {
          const waitMs = freeListWaitMs(secs);
          if (mayYield) {
            carryOn();
            nextLookMs = Math.min(nextLookMs, waitMs);
            arenaDue.set(step.id, Date.now() + waitMs);
            return true;
          }
          const wait = () => pollWait(waitMs, stopped);
          await (beside ? screen.lend(wait) : wait());
          return false;
        };
        const stage = (p: ArenaPhase, now: Partial<NonNullable<ArenaNow["playing"]>> = {}) => {
          phase = p;
          playing = p === "list" ? null : playing && { ...playing, ...now };
          publish();
        };
        const begin = (pick: ArenaPick, tryN: number, how: ArenaHow | "best") => {
          phase = "opening";
          playing = {
            pick,
            tryN,
            startedMs: null,
            limitMs: limitMsOf(step, pick),
          };
          publish();
          const byId = new Map(saved.map((s) => [s.id, s]));
          const atMs = Date.now();
          openLine(step.id, {
            atMs,
            text: pick.enemy.name,
            heroIds: pick.teamIds.flatMap((id) => byId.get(id)?.heroIds ?? []),
            battle: {
              id: `playing-${step.id}`,
              kind,
              atMs,
              enemyId: pick.enemy.userId,
              enemyName: pick.enemy.name,
              enemyClan: pick.enemy.clan,
              enemyClanName: pick.enemy.clanName,
              enemyTeams: pick.enemy.teams,
              enemyPower: pick.enemy.teamPower,
              enemyAccountPower: pick.enemy.accountPower,
              teams: squadOf(pick, saved, champById),
              myPower: null,
              won: null,
              points: null,
              rounds: [],
              chance: pick.p,
              why: pick.each,
              how: loggedHow(how),
              fights: [],
              picked: [],
              draft: null,
            },
          });
        };
        for (;;) {
          await holdWhilePaused(step.id);
          if (stopped()) return "you";
          if (enough()) {
            if (step.perDay)
              note(
                t("routine.dayPlayed", {
                  played: battlesToday(log, kind, Date.now()),
                  count: step.times,
                }),
              );
            return "done";
          }
          // Waiting for the free list: the game's data says first whether the
          // list changed or the free one is back. Any new list — free, bought,
          // by hand too — moves its time, so a list still the same is not
          // opened again only to be found the same.
          const waitOn = arenaWaitOn.get(step.id);
          if (waitOn) {
            const f = await api.arenaFreeRefresh(kind).catch(() => null);
            if (f && f.refreshedMs === waitOn.refreshedMs && f.secs > 0) {
              waitingFor = spanLabel(t, f.secs * 1000);
              show(waitOn.board, waitOn.plan);
              status(t("routine.waitingFreeList", { when: waitingFor }));
              if (await waitForList(f.secs)) return "waiting";
              continue;
            }
            arenaWaitOn.delete(step.id);
          }
          stage("list");
          arenaLap("back at the list");
          let board: ArenaBoard;
          try {
            board = await api.arenaBoard(kind);
            arenaLap("list read");
          } catch (e) {
            note(uiMsgFromError(t, e));
            return "failed";
          }
          if (!(await haveTokens(board.tokens))) return played ? "done" : "cantStart";
          // The game's own log of who attacked our defence, kept beyond its
          // rolling window. A read; a failure costs only this merge.
          await updateLog(await readGameArenaLog([kind], log, pieceById));
          arenaLap("game's arena log read");
          const now = Date.now();
          // Every team whose gear the run holds: the leg plays after it —
          // never on a list it would buy or wait out for want of a team.
          const plan = planBoard(
            step,
            board,
            log,
            saved,
            now,
            clash,
            learnFromConfig(appRef.current.config, now),
            typeOf,
            reads.statsOf,
            reads.kitOf,
          );
          show(board, plan);
          arenaLap("pick planned");
          if (!plan.next) {
            const move = listMove(step, board, plan, log, routineGemsLeft(now), now);
            if (move.k === "end") {
              note(t("routine.nobodyLeft"));
              return played ? "done" : "cantStart";
            }
            // Waiting only while it waits: a new list it now takes (free or
            // bought) ends the wait on the page too.
            waitingFor = move.k === "wait" ? board.freeRefreshIn : null;
            publish();
            if (move.k === "wait") {
              status(t("routine.waitingFreeList", { when: board.freeRefreshIn }));
              if (board.refreshedMs != null)
                arenaWaitOn.set(step.id, { refreshedMs: board.refreshedMs, board, plan });
              if (await waitForList(board.freeRefreshSecs)) return "waiting";
              continue;
            }
            try {
              const r = await api.arenaRefresh(kind, move.k === "buy" ? move.gems : 0);
              if (r.gems > 0) {
                gemsSpent += r.gems;
                await updateLog((l) => spendGems(l, kind, r.gems, Date.now()));
              }
              if (r.free) status(t("routine.newListFree"));
              else note(t("routine.newListBought", { gems: r.gems }));
            } catch (e) {
              note(uiMsgFromError(t, e));
              return played ? "done" : "failed";
            }
            continue;
          }
          waitingFor = null;
          // One enemy: the battle, and its retries.
          let pick: ArenaPick = plan.next;
          const tried: number[][] = [];
          for (let tryN = 1; ; tryN++) {
            tried.push(pick.teamIds);
            const how = pickHow(step, legView, saved, pick);
            begin(pick, tryN, how);
            const fromMs = Date.now();
            const res = await playOne(step, pick, saved, stage).catch((e: unknown) => {
              // Gear the background battles hold: the leg plays again after
              // them, and carries on with what it played and spent.
              if (e instanceof GearHeld) carryOn();
              throw e;
            });
            // The battle's clock as the live card ran it (null: never began).
            // `stage` sets it from inside playOne, which TS cannot see.
            const battleFrom = (playing as ArenaNow["playing"])?.startedMs ?? null;
            if (res === "failed") return "failed";
            const squad = res.teamNames;
            // The battle's end, taken before the fights are read: that read
            // is no part of the battle's time.
            const endMs = Date.now();
            const fights = await fightsOf(fromMs, kind, res.result, pieceById);
            arenaLap("fights read");
            // Stopped before the battle began: nothing to keep. One stopped
            // while it ran is kept with all that is known of it, its result
            // too where it was read; else the game's own log brings it
            // (`fillResults`).
            if (res.stopped && !res.began) return "you";
            const b: ArenaBattle = {
              id: `${endMs}-${pick.enemy.userId}`,
              kind,
              atMs: endMs,
              enemyId: pick.enemy.userId,
              enemyName: res.result?.enemyName ?? pick.enemy.name,
              enemyClan: pick.enemy.clan,
              enemyClanName: pick.enemy.clanName,
              enemyTeams: metTeams(pick.enemy.teams, fights),
              enemyPower: pick.enemy.teamPower,
              enemyAccountPower: pick.enemy.accountPower,
              teams: squad,
              myPower: res.result?.playerPower ?? null,
              won: res.result?.won ?? null,
              points: res.result?.points ?? null,
              rounds: (res.result?.rounds ?? []).map((x) => x.won),
              chance: pick.p,
              why: pick.each,
              ...(battleFrom != null ? { battleMs: endMs - battleFrom } : null),
              how: loggedHow(how, res.result?.quick),
              fights,
              picked: res.picked,
              draft: null,
            };
            mine.push(b);
            played += 1;
            await updateLog((l) => recordBattle(l, b));
            openLine(step.id, null);
            arenaLap("battle logged");
            patchStep(step.id, (s) => ({
              ...s,
              won: s.won + (b.won === true ? 1 : 0),
              lost: s.lost + (b.won === false ? 1 : 0),
              points: s.points + (b.points ?? 0),
            }));
            show(board, plan);
            if (res.stopped) return "you";
            if (b.won !== false || tryN > step.retries) break;
            await holdWhilePaused(step.id);
            if (stopped()) break;
            if (enough()) break;
            // A retry: the same enemy, still playable after a loss, picked
            // again with that loss learned (`retryPick`).
            const again = retryPick(
              step,
              pick,
              tried,
              log,
              saved,
              clash,
              learnFromConfig(appRef.current.config, Date.now()),
              typeOf,
              reads.statsOf,
              reads.kitOf,
            );
            if (!again) break;
            // Tokens unread: the retry goes ahead, as it did before refills —
            // an unread count is not an empty one.
            const have = await api.resourceSnapshot().catch(() => null);
            if (have && !(await haveTokens(have[tokenKey] ?? null))) return "done";
            pick = again;
          }
        }
      };

      /** One battle against `pick`: open, load the saved team(s), field, play,
       *  read the result. */
      const playOne = async (
        step: ArenaStep,
        pick: ArenaPick,
        saved: SavedTeam[],
        /** Says where the battle is (the run's live card reads it). */
        stage: (p: ArenaPhase, now?: { startedMs?: number | null }) => void,
      ): Promise<
        | "failed"
        | {
            result: ArenaResult | null;
            teamNames: ArenaBattle["teams"];
            /** Our champions as picked (`ArenaBattle.picked`). */
            picked: UnitBuild[];
            /** Stop ended it: the leg plays no more, and keeps what is known
             *  of the battle where it `began`. */
            stopped: boolean;
            began: boolean;
          }
      > => {
        const { kind } = step;
        const legView = arenaLegTeams(deps.data.teams, step);
        const how = pickHow(step, legView, saved, pick);
        const byId = new Map(saved.map((s) => [s.id, s]));
        const teamNames = squadOf(pick, saved, champById);
        const status = (s: string) => stepStatus(step.id, s);
        // The app team(s) with these champions: their saved gear, and for
        // a Classic pick (one team) its battle plan (manual).
        // Tag Team with gear: among the teams of ours with each team's
        // champions, the ones whose saved gear leaves every piece to one.
        const matches =
          (step.gear && kind === "tagTeam" ? gearTeamsFor(legView, byId, pick.teamIds) : null) ??
          pick.teamIds.map((id) => rowTeam(legView, { id, heroIds: byId.get(id)?.heroIds ?? [] }));
        const teams = matches.flatMap((m) => m ?? []);
        const matched = kind === "classic" ? (teams[0] ?? null) : null;
        // Each picked team's saved gear on the champions it fields — never
        // its reserves — before the enemy opens, so a
        // Classic pick that must wait leaves nothing open. A champion of the
        // background battles: Classic waits for her gear;
        // Tag Team fights in what she wears.
        // ONE equip for every picked team: the bridge refuses a batch the
        // vault cannot hold before it moves a piece, so a pick whose second
        // team cannot be geared never gears its first. The teams share no
        // champion and no saved piece (`gearClash`), so one merged team is
        // exactly their saved gear.
        if (step.gear) {
          const parts = pick.teamIds.flatMap((id, i) => {
            const m = matches[i];
            return m ? [onlyMembers(m.team, byId.get(id)?.heroIds ?? [])] : [];
          });
          const [first] = parts;
          if (first)
            await wear(
              step.id,
              parts.flatMap((p) => Object.keys(p.entries).map(Number)),
              {
                ...first,
                name: listOf(parts.map((p) => p.name)),
                entries: Object.assign({}, ...parts.map((p) => p.entries)) as Team["entries"],
              },
              kind === "classic" ? "waits" : "fights",
            );
        }
        arenaLap("gear worn");
        try {
          status(t("routine.opening", { enemy: markName(pick.enemy.name) }));
          await api.arenaOpenEnemy(kind, pick.enemy.userId);
          arenaLap("enemy opened");
          stage("loading");
          // Any of our teams in the pick: every champion picked one by one,
          // in battle order; the game's saved teams alone load as saved.
          const squad = pick.teamIds.some(isAppTeam)
            ? await api.arenaSelectHeroes(
                kind,
                pick.teamIds.flatMap((id) => byId.get(id)?.heroIds ?? []),
              )
            : await api.arenaSelectTeams(kind, pick.teamIds);
          arenaLap("teams fielded");
          const champs = squad.flatMap((id) => champById.get(id) ?? []);
          // Each champion as picked, in the gear she really wears — the game's
          // read `wear` just took, so one the background battles kept in her
          // own gear is not counted in the saved one.
          // ponytail: the PIECES are the account's as the routine started — a
          // piece upgraded since counts at its old level; read them per pick if it matters.
          const picked = champs.map((c) => {
            const gear = worn.get(c.id);
            return pickedBuild(gear ? { ...c, equipped: gear } : c, pieceById);
          });
          const place = arenaPlaceOf(kind);
          let fielded: FieldedTeam | null = null;
          if ((how === "plan" || how === "best") && matched) {
            fielded = fieldTeam(
              matched.id,
              { ...matched.team, battle: { ...matched.team.battle, place } },
              champById,
              deps.heroOf,
              t,
            );
          }
          // TAG TEAM, A WAY PER TEAM:
          // each battle of the series plays its own team's way — by the
          // plan of the app team with that battle's champions, or
          // the game's Auto on each turn.
          const series =
            kind === "tagTeam" && how === "plan"
              ? teamNames.map(({ champs: types }, i) => {
                  const m = matches[i];
                  const way = tagBattleWay(step, pick.teamIds[i] ?? 0);
                  return {
                    types,
                    plan:
                      way === "best"
                        ? { nodes: [...BEST_PLAN], named: [] }
                        : way === "plan" && m?.team.battle.plan.length
                          ? teamPlanOf(m.team.battle)
                          : null,
                  };
                })
              : null;
          const seriesPlan = series?.find((x) => x.plan)?.plan ?? null;
          // No app team to drive: the game plays it — a "plan" leg without a
          // matching team plays on auto, never by hand. BEST drives a game
          // squad too: it needs no plan.
          const byPlan = how === "best" || fielded != null || seriesPlan != null;
          // The team's own pre-play (Classic; Tag Team
          // has none: three battles on one screen).
          const prePlay =
            kind === "classic" ? (step.prePlay[String(pick.teamIds[0] ?? 0)] ?? "off") : "off";
          fielded ??= fieldGameSquad(
            champs,
            place,
            teamNames.map((x) => x.name).join(" · "),
            deps.heroOf,
          );
          // The arena step retries itself (another team, or another order);
          // the run never does — a retry there would re-open the same enemy
          // from its result screen. EITHER team: the game's squad carries the
          // default rules, whose unlimited retries turned every lost battle
          // into a re-entry that never came back — the leg hung, the loss
          // unrecorded.
          fielded = withoutRetries(fielded);
          // The series' run needs A plan to drive; each turn takes its own.
          if (seriesPlan) fielded = { ...fielded, plan: seriesPlan.nodes, named: [] };
          status(t("routine.playing", { enemy: markName(pick.enemy.name) }));
          // THE LEG'S TIME LIMIT: a battle (Tag Team: the series) still on
          // after it is given up — every battle HUD that comes up after the
          // limit, so a series that goes on to its next battle is given up
          // there too. A stall on Auto otherwise runs for 40 minutes. It
          // watches until the result is read, not only while the battle run
          // lasts: that run ends where the HUD first closes.
          const startedMs = runNow();
          stage("playing", { startedMs });
          const limitMs = limitMsOf(step, pick);
          const stopLimit =
            limitMs != null
              ? giveUpPast(
                  limitMs,
                  false,
                  () => clockRef.current,
                  () => status(t("routine.timeUp", { minutes: limitMs / MINUTE_MS })),
                )
              : null;
          try {
            const br = await startRun(fielded, {
              times: 1,
              stopAfterMisses: 0,
              useHere: true,
              // Pre-play: the team's own, whoever
              // plays its turns (with the game's Auto too).
              how: {
                way: byPlan
                  ? how === "best"
                    ? "best"
                    : "plan"
                  : how === "quick"
                    ? "quick"
                    : "auto",
                superRaid: false,
                prePlay,
              },
              ...(series && { planFor: (_actor, snap) => seriesPlanOf(series, snap) }),
            });
            arenaLap("battle run");
            // STOP gave the battle up (the routine's, or the Battle page's
            // own); FINISH played it out, so its result is read as any
            // battle's and counts (a finished
            // battle was missing from Today).
            const began = br.tryStartedMs != null || br.results.length > 0 || br.tries.length > 0;
            if (stopRef.current || (br.endReason === "you" && !finishRef.current))
              return { result: null, teamNames, picked, stopped: true, began };
            if (br.endReason === "failed") {
              stepNote(step.id, br.note);
              return "failed";
            }
            // A Tag Team series on Auto may still have battles to play when
            // the run comes back: its result is waited for as long as the
            // series may last.
            const wait =
              kind === "tagTeam" && how !== "quick"
                ? Math.max(0, (limitMs ?? SERIES_WAIT_MS) - (runNow() - startedMs)) + RESULT_WAIT_MS
                : RESULT_WAIT_MS;
            stage("result");
            // Asked in short looks, so Stop still lands during a long wait.
            // On the run's clock: a pause does not use the wait up, and
            // looks while paused are whole ones.
            const until = runNow() + wait;
            let result: ArenaResult | null = null;
            while (!result && !stopRef.current && runNow() < until) {
              const left = runPaused(clockRef.current) ? FINISH_LOOK_MS : until - runNow();
              result = await api.arenaFinish(kind, Math.min(FINISH_LOOK_MS, left));
            }
            arenaLap("result read");
            return { result, teamNames, picked, stopped: stopRef.current, began: true };
          } finally {
            await stopLimit?.();
          }
        } catch (e) {
          stepNote(step.id, uiMsgFromError(t, e));
          return "failed";
        }
      };

      // Every leg played so far, so one played beside a background run is
      // not played again in its turn.
      const begun = new Set<string>();
      /** Every leg that has ended in this run (not one stepped aside). */
      const ended = new Set<string>();
      /** Legs put off because a background run held their gear (`GearHeld`). */
      const deferred = new Set<string>();
      const screen = screenLock();
      /** The second lane, once a background run started it. */
      let lane2: Promise<void> | undefined;
      /** The first lane halted the routine: the second stops too. */
      let quit = false;
      /** Every step's ending, for how the run ended (`shutdownOn`). */
      const endings: StepEnding[] = [];
      /** The legs' loop ran to its end (no error escaped it). */
      let reachedEnd = false;
      /** A team leg the second lane is playing: a halt finishes its Play. */
      let besideTeam = false;
      const halt = () => {
        quit = true;
        if (besideTeam) appRef.current.finishBattleRun();
      };
      const play = async (
        step: RoutineStep,
        mayYield: boolean,
        beside = false,
      ): Promise<StepEnding | "waiting"> => {
        begun.add(step.id);
        lastStepId = step.id;
        console.info(`[routine] step started: ${stepWord(step)}`);
        patch((r) => ({ ...r, currentStepId: step.id, arena: null, keyNow: null }));
        patchStep(step.id, (s) => ({ ...s, state: "live" }));
        // No leg starts under a match on screen: it steps aside while
        // others can play, else waits for it (`matchOff`).
        if (mayYield && (await matchOnScreen())) {
          patchStep(step.id, (s) => ({
            ...s,
            state: "waiting",
            note: t("routine.waitingBattleEnd"),
          }));
          arenaDue.set(step.id, Date.now() + WAIT_POLL_MS);
          nextLookMs = Math.min(nextLookMs, WAIT_POLL_MS);
          return "waiting";
        }
        if (!(await matchOff(step.id))) {
          patchStep(step.id, (s) => ({ ...s, state: "done", ending: "you" }));
          return "you";
        }
        // A leg that throws (a start refused as busy, a lost bridge) has
        // failed — never a rejection that leaves the routine live forever.
        await gearBegin(step);
        const result = await (async () =>
          (await locked(step))
            ? "cantStart"
            : step.k === "team"
              ? await runTeam(step)
              : step.k === "arena"
                ? await runArena(step, mayYield, beside)
                : await runKey(step, beside))().catch((e: unknown) => {
          // Gear a background run holds: the leg plays again after the run,
          // in its turn in the routine's order (`GearHeld`).
          if (e instanceof GearHeld) return "held" as const;
          // The equip already wrote its line and put the gear back.
          if (e instanceof GearFailed) return "cantStart" as const;
          stepNote(step.id, uiMsgFromError(t, e));
          return "failed" as const;
        });
        // However it ended, no battle of it plays on.
        openLine(step.id, null);
        // The last battle's drops, unless the user stopped the step.
        if (result !== "held" && result !== "waiting" && result !== "you") await gearStep(step);
        // Not begun after all: the routine's own order reaches it again.
        if (result === "held") {
          begun.delete(step.id);
          deferred.add(step.id);
          patchStep(step.id, (s) => ({ ...s, state: "waiting" }));
          return "waiting";
        }
        const ending: StepEnding | "waiting" = result;
        if (ending !== "waiting")
          console.info(`[routine] step ended: ${stepWord(step)} -> ${ending}`);
        if (ending !== "waiting") {
          endings.push(ending);
          ended.add(step.id);
        }
        patchStep(step.id, (s) =>
          ending === "waiting"
            ? { ...s, state: "waiting" }
            : {
                ...s,
                state: ending === "failed" ? "failed" : ending === "cantStart" ? "skipped" : "done",
                ending,
              },
        );
        return ending;
      };
      /** A leg whose battles the game plays beside a background run: a key
       *  leg in a free area, an arena or Live Arena leg, or a team placed
       *  where a run leaves free (`playableBesideRun`). */
      const besideRun = (step: RoutineStep) =>
        step.k === "cursedCity" || step.k === "grimForest"
          ? areaPlaysBesideRun(gameSurface.keyLegs[step.k].area)
          : step.k === "liveArena"
            ? playableBesideRun(newPlace("liveArena"))
            : step.k === "arena"
              ? playableBesideRun(arenaPlaceOf(step.kind))
              : step.k === "team" &&
                playableBesideRun(deps.data.teams.teams[step.teamId]?.battle.place ?? null);
      /** THE SECOND LANE, started by the first background run: every leg not
       *  played yet that can play beside a run, in the routine's order, each
       *  to its end — a city leg taking the screen per stage, so the run's
       *  leg can start its next run between two of them; an arena leg all
       *  but its waits for a free list; a team leg for its whole Play. */
      // ponytail: a leg here that fails or cannot start does not halt the
      // routine — its own card says so; the first lane goes on.
      const playBesideRun = async () => {
        for (const step of routine.steps) {
          if (stopped()) return;
          if (step.skipped || begun.has(step.id) || !besideRun(step)) continue;
          if (step.k !== "team" && step.k !== "arena") await play(step, false, true);
          else {
            // An arena leg holds the screen but for a wait for a free list
            // (`runArena`'s `beside`); a team leg for its whole Play.
            // A halt ends an arena leg through `quit`, a team leg's Play here.
            besideTeam = step.k === "team";
            await screen.run(() => play(step, false, true)).finally(() => (besideTeam = false));
          }
        }
      };
      /** The arena legs that stepped aside and whose free list is due now,
       *  played in turn — between two battles of another leg. True when one
       *  played. */
      const playDueArenas = async (): Promise<boolean> => {
        let any = false;
        for (const step of [...waiting]) {
          if (stopped()) break;
          if ((arenaDue.get(step.id) ?? Infinity) > Date.now()) continue;
          any = true;
          const e = await play(step, true);
          if (e === "waiting") continue;
          waiting.splice(waiting.indexOf(step), 1);
          // A leg that halts the routine halts the leg it came between too.
          if (halts(e)) halt();
        }
        return any;
      };
      const halts = (e: StepEnding | "waiting") =>
        e === "you" || e === "failed" || (e === "cantStart" && routine.cantStart === "stop");
      const over = () => stopRef.current || finishRef.current;
      /** Over, or the first lane halted while the second plays on (`quit`). */
      const stopped = () => over() || quit;

      // A leg waiting for a free list steps aside for the legs after it,
      // and comes back once they are through.
      const waiting: RoutineStep[] = [];
      // The first lane — the routine's order — holds the screen, and lends it
      // out only while it watches a background run.
      await screen.acquire();
      // The background gear sync waits while the routine plays:
      // between battles it walked the whole vault, ~20 s of the
      // game's frames, and every leg's reads queued behind it. Releasing the
      // hold syncs once, so the store catches up when the run ends.
      appRef.current.holdLiveSync(ROUTINE_SYNC_HOLD, true);
      try {
        for (const step of routine.steps)
          if (step.skipped) patchStep(step.id, (s) => ({ ...s, state: "skipped" }));
        const legs = routine.steps.filter((s) => !s.skipped);
        let halted = false;
        for (const [i, step] of legs.entries()) {
          if (over()) break;
          if (begun.has(step.id)) continue;
          // A leg that cannot play beside a background run that is going
          // lets the later legs that can play first, and only then asks
          // to stop the run.
          if (!besideRun(step) && (await api.backgroundState().catch(() => null))?.active) {
            await screen.lend(() => {
              lane2 = Promise.resolve(lane2).then(playBesideRun);
              return lane2;
            });
            if (stopped()) break;
          }
          const e = await play(step, i < legs.length - 1 || waiting.length > 0);
          if (e === "waiting") waiting.push(step);
          else if (halts(e) || quit) {
            halted = true;
            break;
          }
        }
        // Only waiting legs left: each in turn, stepping aside for the others
        // while its list is not free; the last one waits where it is.
        while (!halted && waiting.length && !over()) {
          let yielded = 0;
          nextLookMs = WAIT_POLL_MS;
          for (const step of [...waiting]) {
            if (over()) break;
            const e = await play(step, waiting.length > 1);
            if (e === "waiting") {
              yielded++;
              continue;
            }
            waiting.splice(waiting.indexOf(step), 1);
            if (halts(e)) {
              halted = true;
              break;
            }
          }
          if (!halted && yielded > 0 && yielded === waiting.length)
            await pollWait(nextLookMs, over);
        }
        // A leg that halts the routine halts the second lane too.
        if (halted) halt();
        reachedEnd = true;
      } finally {
        try {
          // A run cut short by an error no leg caught ended as a failure.
          if (!reachedEnd) endings.push("failed");
          // The second lane plays out on the screen the first lane leaves.
          screen.release();
          await lane2;
          // A leg still stepped aside when the run ends (Stop, Finish, another
          // leg halting) has ended too — never left looking not started.
          const putOff = routine.steps.filter(
            (s) => deferred.has(s.id) && !begun.has(s.id) && !waiting.includes(s),
          );
          for (const step of [...waiting, ...putOff]) {
            const played = arenaCarry.get(step.id)?.played ?? 0;
            const ending: StepEnding = over() ? "you" : played > 0 ? "done" : "cantStart";
            endings.push(ending);
            patchStep(step.id, (s) => ({
              ...s,
              state: ending === "cantStart" ? "skipped" : "done",
              ending,
            }));
          }
          // Gear back as it was, however the run ended. A closed game fails
          // each equip; the champion keeps the team's gear.
          if (routine.restoreGear) await putBack(lastStepId);
          // The last lines are stored before the run reads as over.
          await flushLines();
          // Ended while paused (Finish, a halt): the draft is the plan's again,
          // or a later draft would answer none of its turns.
          void api.liveArenaHold(false).catch(() => {});
          liveRef.current = false;
          patch((r) => ({ ...r, done: true, endedMs: Date.now(), currentStepId: null }));
          void flashTaskbar();
          // Shut the PC down where the run ended as the routine asks; never
          // after Stop or Finish. The question shuts it down unanswered.
          const end = routineEndOf(endings);
          console.info(
            `[routine] ended: ${end ?? "none"}${over() ? " (stopped by the user)" : ""}, shutdown ${
              !over() && end && routine.shutdownOn.includes(end) ? "asked" : "not asked"
            }`,
          );
          if (!over() && end && routine.shutdownOn.includes(end))
            // Refused: the last step's log says why. A routine started during
            // the question keeps the PC on.
            await shutdownAtEnd(
              t,
              "routine.shutdownEndDetail",
              () => liveRef.current,
              async (e) => {
                if (lastStepId) stepNote(lastStepId, uiMsgFromError(t, e));
                await flushLines();
              },
              routine.shutdownLocked,
            );
        } finally {
          appRef.current.holdLiveSync(ROUTINE_SYNC_HOLD, false);
        }
      }
    },
    [patch, patchStep, t, listOf, runNow],
  );

  /** Pauses or plays on: the run's clock, which is also the gate every leg
   *  waits at (`runPaused`). */
  const holdRun = useCallback(
    (on: boolean) => {
      clockRef.current = pausedAt(clockRef.current, on, Date.now());
      const clock = clockRef.current;
      patch((r) => ({ ...r, clock }));
    },
    [patch],
  );

  /** True when a search was under way: the game is asked to call it off,
   *  and its answer decides (`KeyLegCtx.search`). */
  const callOff = useCallback(
    (asked: "stop" | "finish") => {
      const s = searchRef.current;
      if (!s) return false;
      if (!s.asked) {
        s.asked = asked;
        patch((r) => ({ ...r, callingOff: true }));
        void s.callOff().catch(() => {});
      }
      return true;
    },
    [patch],
  );
  const stop = useCallback(
    (how?: { closeGame?: boolean }) => {
      if (callOff("stop")) return;
      stopRef.current = true;
      holdRun(false);
      void api.liveArenaHold(false).catch(() => {});
      appRef.current.stopBattleRun(how);
    },
    [holdRun, callOff],
  );
  const finish = useCallback(() => {
    if (callOff("finish")) return;
    finishRef.current = true;
    appRef.current.finishBattleRun();
  }, [callOff]);
  const pause = useCallback(
    (on: boolean) => {
      holdRun(on);
      appRef.current.pauseBattleRun(on);
      // A Live Arena draft under way is the player's while paused.
      void api.liveArenaHold(on).catch(() => {});
    },
    [holdRun],
  );

  // START ONCE AT A TIME: this time only, nothing
  // stored. When it comes the routine and the account are read fresh, as
  // the status pill's Play reads them; a routine playing then, another
  // account in view or a routine gone, and it does not start.
  // ponytail: kept in memory — an app restart forgets it; store it when a
  // start has to outlive one.
  const [later, setLater] = useState<StartLater | null>(null);
  useEffect(() => {
    if (!later) return;
    const id = setTimeout(
      () => {
        setLater(null);
        void (async () => {
          const { syncEpoch, viewAccount, config } = appRef.current;
          if (viewAccount !== later.accountId) return;
          const deps = await accountNow(syncEpoch, viewAccount, config);
          const routine = (await routinesNow(later.accountId)).list.find(
            (r) => r.id === later.routineId,
          );
          if (deps && routine) await start(routine, deps);
        })().catch(console.warn);
      },
      Math.max(0, later.atMs - Date.now()),
    );
    return () => clearTimeout(id);
  }, [later, start]);

  const control = useMemo(
    () => ({ run, start, stop, finish, pause, later, startLater: setLater }),
    [run, start, stop, finish, pause, later],
  );
  useEffect(() => {
    routineControl.current = control;
  }, [control]);
  return <RoutineContext value={control}>{children}</RoutineContext>;
}
