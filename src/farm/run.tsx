/**
 * THE FARM RUN (`docs/farm-spec.md`, "The cycle" and "The run"): the
 * account's one farm, until its first stop rule is met. One provider for the
 * app (mounted beside `RoutineProvider`), so a run outlives the page that
 * started it.
 *
 * Battles go through the Play button's own run (`startBattleRun`, `times: 0`)
 * — so the battle gate (`src/battleGate.ts`), Pause, Finish and Stop are the
 * Battle page's. After each battle its `onBattle` re-reads the farm's
 * champions and the events, re-plans, and answers: the same team plays again
 * (the run enters the place again, `restart_place`), or `"end"` — a swap
 * (a new run opens the place and fields the new team through `test_battle`,
 * the picker select plus the start), a stop rule met, or the run over.
 *
 * The run keeps no plan between battles: every look re-plans from the live
 * roster, limited to the champions the confirm dialog showed. Nobody else is
 * fielded but a farm's own team and its goal champions.
 */
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  api,
  uiMsgFromError,
  type FightPlace,
  type GameEvent,
  type HeroScrolls,
  type LevelingNow,
} from "../api";
import { placeLabel, placeStageId, samePlace } from "../fightPlace";
import { useT, type TranslateFn } from "../i18n";
import { uid } from "../model";
import { baseTypeId } from "../heroKind";
import { champIndex, type AccountData, type UiChampion } from "../optimizer/model";
import { newFightHow, withoutRetries, type FieldedTeam } from "../plans";
import { raidTimes } from "../placeCost";
import { routineControl } from "../routineRun";
import { useApp, type BattleRecord, type BattleRun } from "../state";
import { fieldGameSquad, fieldTeam, type HeroOf } from "../teamFight";
import { MINUTE_MS } from "../timeUnits";
import { shutdownAtEnd } from "../shutdown";
import { sleep } from "../uiSession";
import { upgradesScore, type PointsGoal } from "../upgradeStop";
import { readEventClosed } from "./gameFarm";
import {
  storedAccount,
  addTally,
  gearNow,
  gearOn,
  gearPass,
  newGear,
  resourceNow,
  silverNow,
} from "./gear";
import { itemsGained, ScrollLog, stockNow } from "./gained";
import { noteSeen, type GearLogItem } from "./gearLog";
import type {
  ChampThen,
  FarmLine,
  Farm,
  FarmRunEnding,
  FarmRunFarm,
  FarmRunRecord,
  FarmRunWhy,
  HeroId,
  ItemCount,
  PieceThen,
  ShortWhy,
  SpentEntry,
  StopRule,
  GearTally,
  RefillTally,
} from "./model";
import { foodContext, newFood, type FarmChamp } from "./food";
import {
  GEAR_DIDS,
  goalHeroIds,
  goalMet,
  hasStop,
  isBrewsOnly,
  maxLevelFor,
  atMinotaur,
  pieceThen,
} from "./model";
import { ascendStep, levelOrder, type LevelJob, type RankJob } from "./plan";
import {
  battlePoints,
  dropReached,
  eventOpen,
  farmScore,
  farmStops,
  placeWhere,
  stopEventIds,
  turnRuleAt,
  waitingEvent,
} from "./points";
import { lineIds, thenOf } from "./lineWho";
import { addRef, gearOf, refPerWin, ruleOf, teamOf, type RefKey } from "./refBattles";
import { brewsWithin, foodWithin, levelPoints, pointsOwed, xpCap } from "./pointsCap";
import { ITEMS } from "../resourceIcons";
import { ENERGY_KEY, potionCounts, potionsAt, silverAt } from "./potions";
import {
  battleTeam,
  farmBrews,
  farmFeeds,
  farmMembers,
  farmPlaces,
  farmPointsInput,
  farmRoster,
  asPlayed,
  foodPlaces,
  lackingMasteries,
  levelPlaces,
  levelTables,
  masterySeekers,
  normalEnergy,
  planFarm,
  playsOn,
  raidFactor,
  scrollIds,
} from "./roster";
import { scrollNeeds, winsOf } from "./scrolls";
import { stageGives, stagesGive, stepDown, stepDownStages } from "./stepDown";
import { allowedItems, energyNeeded, mayRefill, nextItem } from "./energy";
import {
  FAIL_RULES,
  firstMet,
  noPointsNext,
  oneBattleEnds,
  type EventNow,
  type StopCounters,
} from "./stop";
import type { Look } from "./pace";
import {
  farmRunAdd,
  farmRunsLoad,
  farmsDropReached,
  farmsLoad,
  foodSettingsLoad,
  pastRefs,
} from "./store";

/** What a gear pass said, as a line's piece keeps it (`PieceThen.did`). */
const PASS_DID = {
  gearDropped: "dropped",
  gearUpgraded: "upgraded",
  gearSold: "sold",
} as const;

/** The account's energy now; null when it does not read. */
export const energyNow = (): Promise<number | null> => resourceNow(ENERGY_KEY);

/** How long the run waits for an event to count levels already gained. How
 *  soon the game does is not measured (`docs/BACKLOG.md`, F12). */
const POINTS_WAIT_MS = 10_000;

/** The running events; null when three reads failed. Never an empty list
 *  then: that would read as "the event is over". */
async function readEvents(): Promise<GameEvent[] | null> {
  for (let left = 2; ; left--) {
    try {
      return await api.eventsNow();
    } catch {
      if (left === 0) return null;
      await sleep(1_000);
    }
  }
}

/** The drops of the potion rule held now, by id (one held none of may not be
 *  listed); null when they do not read. */
const potionsNow = async (ids: readonly string[]): Promise<Record<string, number> | null> => {
  const items = ids.filter((id) => ITEMS[id]);
  return Promise.all([api.resourceIds(), items.length ? api.heldItems(items) : {}]).then(
    ([resources, held]) => ({ ...resources, ...held }),
    () => null,
  );
};

/** What a start needs that only a page (or an agent tool) holds. */
export type FarmDeps = {
  data: AccountData;
  heroOf: HeroOf;
  /** The farm as the page showed it, with the game's stage and team in it. */
  farm?: Farm;
};

/** A start the run refused: one plays already, a battle or a routine plays,
 *  no farm is ticked, its place waits for an event, or its stop rules name an
 *  event that has not started (`waitingEvent`). */
export type StartAnswer =
  | { ok: true }
  | { ok: false; why: "busy" | "battleBusy" | "noFarms" | "eventClosed" | "eventWaiting" };

export type FarmRunState = {
  id: string;
  startedMs: number;
  endedMs: number | null;
  ending: FarmRunEnding | null;
  why: FarmRunWhy | null;
  /** The farm as it was at the start: one entry, as `farms`. */
  list: Farm[];
  /** Each farm's tally, parallel to `list`. */
  farms: FarmRunFarm[];
  /** The farm playing now; null before the first and once the run is over. */
  at: number | null;
  /** Who plays the farm's battles now. */
  team: HeroId[];
  /** The playing farm's counters and events as last read — the bars. */
  counters: StopCounters | null;
  events: EventNow[];
  /** What the run's pace counts from (`pace.ts`): when the playing farm
   *  started, when its last battle ended, and its first look's counters and
   *  events. */
  farmStartedMs: number | null;
  battleEndedMs: number | null;
  first: Look | null;
  /** Energy the run spent, and its budget (null: no limit). */
  energy: number;
  budget: number | null;
  /** How many champions the confirm dialog showed. */
  confirmed: number;
  lines: FarmLine[];
  /** The new gear so far, as History keeps it (`gearLog.ts`): every piece
   *  whole, a sold one too, so a hover shows its card. */
  gear: GearLogItem[];
  /** What dropped besides gear so far (`itemsGained`), read between
   *  battles; null until the first read. */
  items: ItemCount[] | null;
  /** The silver held at the start and at the last read between battles, so
   *  the Dropped card shows what the battles brought while the run plays. */
  silver: { start: number | null; end: number | null };
  paused: boolean;
  done: boolean;
};

type Control = {
  run: FarmRunState | null;
  start: (confirmed: ReadonlySet<HeroId>, deps: FarmDeps) => Promise<StartAnswer>;
  pause: (on: boolean) => void;
  finish: () => void;
  stop: () => void;
};

/** Exported for the manual's picture of a run (`manualShots/farm.tsx`). */
export const FarmRunContext = createContext<Control | null>(null);

/** The farm run's control for code outside the tree (agent tools). Set by
 *  the provider; null until it mounts. */
export const farmControl: { current: Control | null } = { current: null };

/** Whether a farm plays now. */
export const farmPlaying = (): boolean => farmControl.current?.run?.done === false;

export function useFarmRun(): Control {
  const c = use(FarmRunContext);
  if (!c) throw new Error("useFarmRun outside FarmRunProvider");
  return c;
}

/**
 * A ready rank-up (the champion at its rank's top level, every material at
 * hand) through the rank-up command, which refuses in Rust right before the
 * write (`docs/farm-spec.md`, "Rank-up command"). Null = it landed and the
 * run re-reads; else why it was refused, and the run says "rank-up waiting".
 */
async function rankUp(
  t: TranslateFn,
  accountId: string,
  job: RankJob,
  allowed: ReadonlySet<HeroId>,
): Promise<string | null> {
  return api.championRankUp(accountId, job, [...allowed]).then(
    () => null,
    (e: unknown) => uiMsgFromError(t, e),
  );
}

/**
 * Unlocks the food the roster reads locked, right before it is used up: the
 * game and the commands refuse locked material, and the food settings let
 * one through only when "In-game lock" is off. Null = nothing left locked;
 * else why not (the use then waits).
 */
async function unlockFood(
  t: TranslateFn,
  accountId: string,
  ids: readonly HeroId[],
  byId: ReadonlyMap<HeroId, UiChampion>,
): Promise<string | null> {
  const locked = ids.filter((id) => byId.get(id)?.locked);
  if (!locked.length) return null;
  return api.setHeroLocks(accountId, locked, false).then(
    (missed) => (missed.length ? t("champMenu.lockMissed", { count: missed.length }) : null),
    (e: unknown) => uiMsgFromError(t, e),
  );
}

const sameTeam = (a: readonly HeroId[], b: readonly HeroId[]) =>
  a.length === b.length &&
  [...a].sort((x, y) => x - y).join() === [...b].sort((x, y) => x - y).join();

/** The champion goals met now. A stock goal counts only once the bill says
 *  every goal is met (`Bill.done`). */
function goalsDone(farm: Farm, data: AccountData): number {
  const byId = new Map(data.champions.map((c) => [c.id, c]));
  return farm.goals.filter((g) => g.kind === "champion" && goalMet(byId.get(g.heroId), g)).length;
}

/** A rank-up the app could do now: the champion at the top level of the
 *  rank below, every material at that rank and done leveling there (`now`,
 *  the plan's jobs at the rank each holds: food leveled to its "level it to"
 *  first), nothing missing. */
function ready(
  job: RankJob,
  byId: Map<number, UiChampion>,
  now: readonly Pick<LevelJob, "heroId" | "xp">[],
): boolean {
  const c = byId.get(job.heroId);
  const below = job.toGrade - 1;
  return (
    !!c &&
    job.missing === 0 &&
    c.grade === below &&
    c.level >= maxLevelFor(below) &&
    job.materials.every(
      (m) => byId.get(m)?.grade === below && !now.some((j) => j.heroId === m && j.xp > 0),
    )
  );
}

/** The fight view of one farm's battle: the farm's saved team (its plan and
 *  goal) with these champions on the field, or the champions alone. The
 *  run judges results itself, so the goal retries nothing. */
function fieldFarm(
  farm: Farm,
  ids: readonly HeroId[],
  data: AccountData,
  heroOf: HeroOf,
  t: TranslateFn,
): FieldedTeam | null {
  const byId = new Map(data.champions.map((c) => [c.id, c]));
  const champs = ids.flatMap((id) => byId.get(id) ?? []);
  if (!champs.length) return null;
  const squad = fieldGameSquad(champs, farm.place, placeLabel(t, farm.place), heroOf);
  const team = farm.team.teamId ? data.teams.teams[farm.team.teamId] : undefined;
  const saved = team && fieldTeam(farm.team.teamId!, team, byId, heroOf, t);
  return withoutRetries(
    saved ? { ...saved, place: farm.place, slots: squad.slots, bench: [] } : squad,
  );
}

export const toEvents = (evs: Awaited<ReturnType<typeof api.eventsNow>>): EventNow[] =>
  evs.map((e) => ({
    id: e.id,
    ended: !eventOpen(e, Date.now()),
    points: e.points,
    // A stored rule names its milestone by its 1-based place in the band, the
    // number the Farms tab shows ("Milestone 3"); the game's own milestone id
    // is not that number, so matching on it would never end the farm.
    milestones: e.milestones.map((m, i) => ({ id: i + 1, points: m.points })),
  }));

const newFarmTally = (farm: Farm, t: TranslateFn): FarmRunFarm => ({
  farmId: farm.id,
  name: placeLabel(t, farm.place),
  battles: 0,
  won: 0,
  energy: 0,
  end: "notReached",
  rule: null,
  short: null,
  missing: [],
  spent: [],
  rankUpsWaiting: 0,
  gear: { upgraded: 0, sold: 0, silverSpent: 0, silverEarned: 0 },
  refill: { flasks: 0, packs: 0, gems: 0, energy: 0 },
  scrolls: [],
  refs: [],
});

/** What the look after a battle decided. */
type Next =
  /** `times`: 2 a Super Raid, 1 a normal battle. `place`: the farm's stage,
   *  or a cheaper one that does the same; `per`: a normal battle's energy there. */
  | { k: "play"; team: HeroId[]; times: number; place: FightPlace; per: number }
  | { k: "farmEnd"; end: "rule"; rule: StopRule }
  | { k: "farmEnd"; end: "short"; short: ShortWhy }
  | { k: "runEnd"; ending: FarmRunEnding; why: FarmRunWhy | null; rule?: StopRule };

/** Stop or Finish was pressed. */
const BY_YOU: Next = { k: "runEnd", ending: "you", why: null };

export function FarmRunProvider({ children }: { children: ReactNode }) {
  const t = useT();
  const app = useApp();
  const [run, setRun] = useState<FarmRunState | null>(null);
  const appRef = useRef(app);
  useEffect(() => {
    appRef.current = app;
  });
  const liveRef = useRef(false);
  const stopRef = useRef(false);
  const finishRef = useRef(false);
  const pausedRef = useRef(false);

  const patch = useCallback((f: (r: FarmRunState) => FarmRunState) => {
    setRun((r) => (r ? f(r) : r));
  }, []);

  const start = useCallback(
    async (confirmed: ReadonlySet<HeroId>, deps: FarmDeps): Promise<StartAnswer> => {
      if (liveRef.current) return { ok: false, why: "busy" };
      const battle = appRef.current.battleRunNow();
      const routine = routineControl.current?.run;
      if ((battle && !battle.done) || (routine && !routine.done))
        return { ok: false, why: "battleBusy" };
      const accountId = deps.data.accountId;
      const [doc, food] = await Promise.all([farmsLoad(accountId), foodSettingsLoad(accountId)]);
      // A farm that plays what the game has open needs the page's reading of it.
      const given = deps.farm ?? (doc.farm?.fromGame ? null : doc.farm);
      const list = given ? [given] : [];
      if (!list.length) return { ok: false, why: "noFarms" };
      if (await readEventClosed(list[0]!.place)) return { ok: false, why: "eventClosed" };
      // Only a farm that names an event reads them here.
      if (
        (doc.run.eventGoals.length > 0 || stopEventIds(list[0]!.stop).length > 0) &&
        waitingEvent(
          list[0]!,
          doc.run.eventGoals,
          await api.eventsNow(true).catch(() => []),
          Date.now(),
        )
      )
        return { ok: false, why: "eventWaiting" };
      // The game's Saved Team on the picker, read before the first battle
      // opens the stage again and the game forgets it: every start puts it
      // back (`RunOptions.presets`). A start with other champions drops it.
      const presets = (await api.pickerPresets().catch(() => null)) ?? [];
      // Another start may have come first while the game was read.
      if (liveRef.current) return { ok: false, why: "busy" };
      liveRef.current = true;
      stopRef.current = false;
      finishRef.current = false;
      pausedRef.current = false;
      const id = uid();
      const startedMs = Date.now();
      const tallies = list.map((f) => newFarmTally(f, t));
      const lines: FarmLine[] = [];
      let data = deps.data;
      // A line keeps who its champions were: one used up a moment later is
      // still named and shown (`FarmLine.who`). `again`: the index of a line
      // said before, which this one takes the place of. Returns its index.
      const say = (line: Omit<FarmLine, "atMs">, again?: number): number => {
        const at = champIndex(data.champions);
        const who = lineIds(line).flatMap((id): ChampThen[] => {
          const c = at.get(id);
          return c ? [thenOf(c)] : [];
        });
        const l: FarmLine = { atMs: Date.now(), ...line, ...(who.length && { who }) };
        if (again != null) {
          lines[again] = l;
          patch((r) => ({ ...r, lines: r.lines.map((x, j) => (j === again ? l : x)) }));
          return again;
        }
        lines.push(l);
        patch((r) => ({ ...r, lines: [...r.lines, l] }));
        return lines.length - 1;
      };
      const tally = (i: number, f: (x: FarmRunFarm) => FarmRunFarm) => {
        tallies[i] = f(tallies[i]!);
        const next = tallies[i]!;
        patch((r) => ({ ...r, farms: r.farms.map((x, j) => (j === i ? next : x)) }));
      };
      setRun({
        id,
        startedMs,
        endedMs: null,
        ending: null,
        why: null,
        list,
        farms: tallies,
        at: null,
        team: [],
        counters: null,
        events: [],
        farmStartedMs: null,
        battleEndedMs: null,
        first: null,
        energy: 0,
        budget: doc.run.energy,
        confirmed: confirmed.size,
        lines: [],
        gear: [],
        items: null,
        silver: { start: null, end: null },
        paused: false,
        done: false,
      });
      say({ k: "started", count: list.length });

      let energy = 0;
      // What the run took so far, over all its farms. A refusal ends it: the
      // run goes on with the energy held.
      let refillOff = false;
      const took = (k: keyof RefillTally) => tallies.reduce((n, x) => n + x.refill[k], 0);
      let ending: FarmRunEnding = "done";
      let why: FarmRunWhy | null = null;
      /** Waits while paused; false once stopped. */
      const held = async () => {
        while (pausedRef.current && !stopRef.current) await sleep(250);
        return !stopRef.current;
      };
      /** Whether the run may press on: waits while paused, false once the user
       *  pressed Stop or Finish. Asked again after every long wait. */
      const goesOn = async () => (await held()) && !finishRef.current;
      /** When the last battle ended (ms); 0 before the first. The time
       *  between battles is the battle run's own (`keepGap` in state.tsx). */
      let battleEndedMs = 0;

      // The milestones picked on the Events / Tournaments card: read once, they end
      // every farm that scores in their event (`farmStops`).
      const namesEvent = list.some((f) => stopEventIds(f.stop).length > 0);
      const eventsRead = doc.run.eventGoals.length || namesEvent ? await readEvents() : [];
      const picked = eventsRead ?? [];
      // A pick whose points are reached is dropped from the store and from this
      // run's rules at its start; from then on the run keeps the rules it began with.
      const eventGoals = dropReached(doc.run.eventGoals, picked);
      const dropPicks = (events: GameEvent[] | null) =>
        events && void farmsDropReached(accountId, events);
      dropPicks(eventsRead);
      // Without them the farm would not know where to stop.
      if (!eventsRead) {
        ending = "failed";
        why = "noEvents";
      }

      // Gear handling while farming: every piece held now is older than the run and
      // never touched. Without that list nothing is.
      const gear = doc.run.gear;
      const gearSay = (i: number, e: unknown) =>
        say({ k: "gearWaiting", farm: i, detail: uiMsgFromError(t, e) });
      let heldAtStart: ReadonlySet<number> | null = null;
      let champsAtStart: ReadonlySet<HeroId> | null = null;
      // Who the run may use up: the confirmed, and with the Run settings card's tick the
      // new champions that pass the food filters, added each cycle.
      const allowed = new Set(confirmed);
      try {
        // Without gear handling only History reads them: the page's account,
        // as the background sync left it, and no read of the game.
        const now = gearOn(gear) ? await gearNow(t, accountId) : data;
        heldAtStart = new Set(now.pieces.map((p) => p.id));
        champsAtStart = new Set(now.champions.map((c) => c.id));
      } catch (e) {
        if (gearOn(gear)) gearSay(0, e);
      }
      let gearBefore = gearOn(gear) ? heldAtStart : null;
      // What History keeps: the new gear and champions, and the silver and the
      // stock before and after.
      const gearLog = new Map<number, GearLogItem>();
      // Every champion who played, as last read: History's Champions card.
      const whoPlayed = new Map<HeroId, ChampThen>();
      const notePlayed = (ids: readonly HeroId[], from: readonly UiChampion[]) => {
        const at = champIndex(from);
        for (const id of ids) {
          const c = at.get(id);
          if (c) whoPlayed.set(id, thenOf(c));
        }
      };
      const stockStart = await stockNow(accountId);
      /** What dropped besides gear since the start, net of what the run
       *  spent (`itemsGained`); null when the stock will not read. */
      const itemsSoFar = async () => {
        const now = stockStart && (await stockNow(accountId));
        return stockStart && now
          ? itemsGained(
              stockStart,
              now,
              tallies.flatMap((x) => x.spent),
            )
          : null;
      };
      const silverStart = await silverNow();
      patch((r) => ({ ...r, silver: { start: silverStart, end: silverStart } }));
      // What past runs scored under turn rules (`refBattles.ts`).
      const refsAtStart = pastRefs(await farmRunsLoad(accountId).catch(() => null));

      farms: for (let i = 0; eventsRead && i < list.length; i++) {
        const stored = list[i]!;
        const farmStart = Date.now();
        tally(i, (x) => ({ ...x, end: "run" }));
        patch((r) => ({
          ...r,
          at: i,
          team: [],
          counters: null,
          events: [],
          farmStartedMs: farmStart,
          battleEndedMs: null,
          first: null,
        }));
        say({ k: "farmStarted", farm: i });
        const stageId = placeStageId(stored.place);
        // Read again after each brew and battle: the brews and barrels held go down.
        let leveling: LevelingNow | null =
          stageId == null ? null : await api.levelingNow([stageId]).catch(() => null);
        /** When `leveling` was last read (ms). */
        let stockAt = Date.now();
        /** Reads the game's tables and stock again; a failed read keeps the last. */
        const readStock = async () => {
          const now = stageId == null ? null : await api.levelingNow([stageId]).catch(() => null);
          if (now) {
            leveling = now;
            stockAt = Date.now();
          }
        };
        const own = asPlayed(stored, data, leveling);
        const input = farmPointsInput(
          own,
          farmRoster(data, deps.heroOf),
          data,
          food,
          leveling,
          gear,
          refsAtStart,
        );
        const farm: Farm = {
          ...own,
          stop: farmStops(own, eventGoals, picked, input, Date.now()),
        };
        // The run card's rule bars show the picked milestones too.
        list[i] = farm;
        patch((r) => ({ ...r, list: r.list.map((f, j) => (j === i ? farm : f)) }));
        const raid = raidFactor(farm);
        /** A normal battle's energy; a Super Raid costs `raid` times it. */
        const energyPer = normalEnergy(farm, leveling);
        // The Run settings card's step down: the stages below the farm's, their tables
        // read once (static data).
        const lowerIds = stepDownStages(farm, doc.run.stepDown);
        const lowerRead = lowerIds.length
          ? await api.levelingNow(lowerIds).catch(() => null)
          : null;
        /** The normal battles won so far (a Super Raid counts twice), and the
         *  event points at the farm's start: what one brings on average. */
        let wonTimes = 0;
        let pointsAtStart: Record<number, number> | null = null;
        /** What one normal battle scores per event before one is won: the
         *  estimate (drops, upgrades, past battles of the same team). */
        const estimate = battlePoints(picked, input, raid);
        const where = placeWhere(farm.place);
        /** Under a turn rule: the team that played last and the gear it wore,
         *  and the wins and points before its battle (`refBattles.ts`). */
        let played: { key: Omit<RefKey, "rule">; won: number; points: Map<number, number> } | null =
          null;
        /** This team's points per normal win under the event's turn rule:
         *  past battles of the very same team, gear and stage, and this run's. */
        const turnPerWin = (ev: GameEvent): number | null => {
          const rule = where && turnRuleAt(ev.rules, where);
          if (!rule || !played) return null;
          const refs = [...refsAtStart, ...tallies.flatMap((x) => x.refs)];
          return refPerWin(refs, { ...played.key, rule: ruleOf(rule) });
        };
        // Masteries farm: who has every scroll. It only grows, so after the
        // first read only who played is asked again.
        const scrolled = new Set<HeroId>();
        let askScrolls = scrollIds(farm, data, leveling);
        const givesScrolls = atMinotaur(farm.place);
        // For History: who won how many, from before their first battle.
        const scrollLog = new ScrollLog();
        // Everyone's scrolls as last read: the energy still needed.
        const scrollsNow = new Map<HeroId, HeroScrolls>();
        const readScrolls = async () => {
          const ids = askScrolls;
          askScrolls = [];
          if (!ids.length) return;
          const read = await api.masteryScrolls(ids).catch(() => []);
          for (const s of read) {
            scrollsNow.set(s.id, s);
            if (s.full) scrolled.add(s.id);
          }
          scrollLog.note(read);
          const won = scrollLog.won();
          if (!won.length) return;
          const byId = champIndex(data.champions);
          tally(i, (x) => ({
            ...x,
            scrolls: won.flatMap(({ id, got }) => {
              const c = byId.get(id);
              return c
                ? [{ hero: thenOf(c), got }]
                : // Used up since: as last known.
                  x.scrolls.filter((s) => s.hero.id === id);
            }),
          }));
        };
        const dropPer = Object.fromEntries(potionsAt(farm.place).map((p) => [p.id, p.perWin]));
        // The game refused Super Raid once and the place was opened again for it.
        let askedAgain = false;
        const goalHeroes = goalHeroIds(farm.goals);
        const waited = new Set<string>();
        const ranked = new Set<string>();
        // The goals that ask for an ascension, and their types' steps: a
        // champion's base type stays hers whatever she ascends to.
        const ascGoals = farm.goals.flatMap((g) =>
          g.kind === "champion" && g.ascension != null ? [g] : [],
        );
        const ascSteps = ascGoals.length
          ? await api
              .ascendCosts(
                ascGoals.flatMap((g) => champIndex(data.champions).get(g.heroId)?.typeId ?? []),
              )
              .catch(() => null)
          : null;
        const ascended = new Set<string>();
        const ascRefused = new Map<string, string>();
        // A brew row is sent once as the champion stands, and never again once
        // refused: a refusal is said once, not retried.
        const brewTried = new Set<string>();
        const feedTried = new Set<string>();
        let lossesInRow = 0;
        // Battles in a row without a point of the farm's event stops, the
        // points and the battle count they were last counted at.
        let noPointsInRow = 0;
        let pointsSeen: { battles: number; points: Map<number, number> } | null = null;
        const noPointsMax = farm.stop.find((s) => s.kind === "noPointsInRow")?.count ?? Infinity;
        /** The energy the farm still needs, as last counted; null: unknown. */
        let stillNeeds: number | null = null;
        let team: HeroId[] = [];
        const needs = (k: StopRule["kind"]) => hasStop(farm.stop, k);
        // The silver rule counts from what the account holds now.
        const silverAtStart = needs("silverGained") ? await silverNow() : null;
        // So does the potion rule.
        const potions = Object.keys(potionCounts(farm.stop));
        const potionsAtStart = potions.length ? await potionsNow(potions) : null;

        // The event points the farm stops at.
        const pointGoals: PointsGoal[] = farm.stop.flatMap((s) => {
          if (s.kind !== "eventPoints" && s.kind !== "eventTarget") return [];
          const ev = picked.find((e) => e.id === s.eventId);
          const points =
            s.kind === "eventTarget" ? s.points : ev?.milestones[s.milestone - 1]?.points;
          return ev && points != null ? [{ eventId: ev.id, points }] : [];
        });
        // Those that upgrading this farm's drops scores in.
        const upgradeGoals = pointGoals.filter(
          (g) => gear.upgrade.on && picked.some((e) => e.id === g.eventId && upgradesScore(e)),
        );
        /** The roster and the events as the last look read them. */
        let seen: { roster: FarmChamp[]; events: GameEvent[] } | null = null;
        /** The battle count when an event did not count levels in time: no
         *  food or brews until the next battle, or they would be counted from
         *  points that are too low. */
        let lateAt = -1;
        /** The events, read until they count what the champions gained since
         *  the last look; null when they do not read. */
        const eventsSettled = async (roster: FarmChamp[]): Promise<GameEvent[] | null> => {
          let events = await readEvents();
          const last = seen;
          if (last) {
            // The battle that would end the farm for bringing nothing: its
            // points get the time to arrive.
            const lastChance =
              pointsSeen != null &&
              tallies[i]!.battles > pointsSeen.battles &&
              noPointsInRow + 1 >= noPointsMax;
            const due = pointGoals.flatMap((g) => {
              const ev = last.events.find((e) => e.id === g.eventId);
              if (!ev) return [];
              const { points, sure } = pointsOwed(ev, last.roster, roster);
              const least = ev.points + (sure && !lastChance ? points : Math.max(1, points));
              return [{ id: ev.id, sure: sure && points > 0, until: Math.min(g.points, least) }];
            });
            const late = () =>
              due.filter((d) => {
                const ev = events?.find((e) => e.id === d.id);
                return ev && eventOpen(ev, Date.now()) && ev.points < d.until;
              });
            const end = Date.now() + POINTS_WAIT_MS;
            while (late().length && Date.now() < end && !stopRef.current && !finishRef.current) {
              await sleep(500);
              events = await readEvents();
            }
            if (late().some((d) => d.sure)) lateAt = tallies[i]!.battles;
          }
          if (events) seen = { roster, events };
          dropPicks(events);
          return events;
        };
        let gearSeen = 0;
        /** One pass over the new gear, once after every battle; a failure is
         *  said, the farm goes on and the next pass takes what is left. */
        const gearStep = async () => {
          const before = gearBefore;
          const { battles } = tallies[i]!;
          if (!before || battles === gearSeen) return;
          // ONE line for the battle: every piece the pass handled, each with
          // what happened to it, said again as the pass goes.
          const touched = new Map<number, PieceThen>();
          let line: number | undefined;
          appRef.current.holdLiveSync("farm-gear", true);
          try {
            const answer = await gearPass({
              t,
              accountId,
              settings: gear,
              subject: newGear(before),
              goals: upgradeGoals,
              log: { items: gearLog, before },
              guardTeamGear: appRef.current.config?.gear.guard_team_gear,
              held,
              silver: silverNow,
              onPieces: (k, pieces) => {
                const now = PASS_DID[k];
                for (const p of pieces) {
                  const had = touched.get(p.id)?.did ?? [];
                  touched.set(
                    p.id,
                    pieceThen(
                      p,
                      GEAR_DIDS.filter((d) => d === now || had.includes(d)),
                    ),
                  );
                }
                line = say({ k: "gearBattle", farm: i, pieces: [...touched.values()] }, line);
                const gearNowSeen = [...gearLog.values()];
                patch((r) => ({ ...r, gear: gearNowSeen }));
              },
              onDone: (step: Partial<GearTally>) => {
                tally(i, (x) => ({ ...x, gear: addTally(x.gear, step) }));
              },
            });
            gearSeen = battles;
            if (answer.end === "noSellfile") {
              gearBefore = null;
              say({ k: "gearWaiting", farm: i, detail: t("farm.gearNoSellfile") });
            }
          } catch (e) {
            gearSay(i, e);
          } finally {
            appRef.current.holdLiveSync("farm-gear", false);
          }
        };
        /** Takes ONE item of the inbox, or buys one flask; false when there is
         *  nothing the settings allow. `have` is the energy held. */
        const takeEnergy = async (have: number): Promise<boolean> => {
          const use = doc.run.refill;
          if (!mayRefill(use)) return false;
          const items = await api.energyStock();
          const now = Date.now();
          const short = stillNeeds == null ? 0 : stillNeeds - have;
          const item = nextItem(allowedItems(items, use, took("flasks"), now), short, now);
          const add = (step: Partial<RefillTally>) =>
            tally(i, (x) => ({
              ...x,
              refill: {
                flasks: x.refill.flasks + (step.flasks ?? 0),
                packs: x.refill.packs + (step.packs ?? 0),
                gems: x.refill.gems + (step.gems ?? 0),
                energy: x.refill.energy + (step.energy ?? 0),
              },
            }));
          if (item) {
            const came = await api.energyClaim(item.id);
            add({ [item.flask ? "flasks" : "packs"]: 1, energy: came });
            say({ k: item.flask ? "flask" : "pack", farm: i, count: came });
            return true;
          }
          // Gems once no item the settings allow is left; what they do not
          // allow keeps nothing from being bought.
          const gems = use.gems == null ? Number.MAX_SAFE_INTEGER : use.gems - took("gems");
          if (gems <= 0) return false;
          const bought = await api.energyBuy(gems);
          add({ gems: bought.gems, energy: bought.energy });
          say({ k: "bought", farm: i, count: bought.energy, gems: bought.gems });
          return true;
        };
        /** The next battle, paid for where the settings allow it. Without the
         *  energy for a Super Raid a normal battle plays; without any the
         *  battle run says so and the run ends. */
        const paid = async (n: Next): Promise<Next> => {
          if (n.k !== "play" || n.per <= 0) return n;
          for (;;) {
            const have = await energyNow();
            if (have == null || have >= n.per * n.times) return n;
            if (!(await goesOn())) return BY_YOU;
            try {
              if (!refillOff && (await takeEnergy(have))) continue;
            } catch (e) {
              refillOff = true;
              say({ k: "energyWaiting", farm: i, detail: uiMsgFromError(t, e) });
              // A refusal may come after the energy did.
              continue;
            }
            return n.times > 1 && have >= n.per ? { ...n, times: 1 } : n;
          }
        };
        /** Steps 1–4 of the cycle, then the energy for the battle. Finish may
         *  be pressed meanwhile, and a team change starts a new battle run,
         *  which knows nothing of it: so none starts. */
        const look = async (): Promise<Next> => {
          const n = await paid(await decide());
          return n.k === "play" && (stopRef.current || finishRef.current) ? BY_YOU : n;
        };

        /** Steps 1–4 of the cycle: re-read, stop rules, rank-ups, the team. */
        const decide = async (): Promise<Next> => {
          if (stopRef.current || finishRef.current) return BY_YOU;
          await gearStep();
          // A pass takes a while: nothing is used up after a press in it.
          if (!(await goesOn())) return BY_YOU;
          // 1 — the farm's champions, forced: a level moves nothing the
          // minute's sync watches. And the events its rules read.
          const members = farmMembers(farm, data, leveling);
          const ids = [...new Set([...members, ...team, ...goalHeroes])];
          if (ids.length) await api.championsRefresh(accountId, ids).catch(() => false);
          data = (await storedAccount(accountId)) ?? data;
          notePlayed([...whoPlayed.keys()], data.champions);
          // The stock moves outside the run too (the game, a Brew press): what
          // a brew or rank-up spends is decided on a read since the last battle.
          if (stockAt < battleEndedMs) await readStock();
          // What dropped so far, shown while the run plays.
          const items = await itemsSoFar();
          if (items) patch((r) => ({ ...r, items }));
          const silver = await silverNow();
          if (silver != null) patch((r) => ({ ...r, silver: { ...r.silver, end: silver } }));
          const potionsHeld = potionsAtStart == null ? null : await potionsNow(potions);
          const roster = farmRoster(data, deps.heroOf);
          if (doc.run.newFood && champsAtStart)
            for (const id of newFood(
              roster,
              champsAtStart,
              allowed,
              food,
              foodContext(roster, food, members, goalHeroIds(farm.goals), {
                fusions: leveling?.fusions ?? [],
                guardians: leveling?.guardians ?? [],
              }),
            ))
              allowed.add(id);
          patch((r) => (r.confirmed === allowed.size ? r : { ...r, confirmed: allowed.size }));
          const gameEvents =
            needs("eventPoints") || needs("eventTarget") ? await eventsSettled(roster) : [];
          if (!gameEvents) return { k: "runEnd", ending: "failed", why: "noEvents" };
          // The read may have waited for the points.
          if (!(await goesOn())) return BY_YOU;
          const events = toEvents(gameEvents);
          // What the last team's wins scored under a turn rule: kept on the
          // record, for this run and the next (`refBattles.ts`).
          const pointsNow = new Map(gameEvents.map((e) => [e.id, e.points]));
          if (played && where && wonTimes > played.won) {
            const { key, won, points } = played;
            for (const ev of gameEvents) {
              const rule = turnRuleAt(ev.rules, where);
              const before = points.get(ev.id);
              if (rule && before != null)
                tally(i, (x) => ({
                  ...x,
                  refs: addRef(
                    x.refs,
                    { ...key, rule: ruleOf(rule) },
                    wonTimes - won,
                    ev.points - before,
                  ),
                }));
            }
            played = { key, won: wonTimes, points: pointsNow };
          }
          const noBattle = farm.stop.find(isBrewsOnly);
          // Without battles nobody is used up: the whole roster is planned, as
          // the dialog did.
          const bill = planFarm(farm, roster, data, food, leveling, noBattle ? undefined : allowed);
          // The plan the battles level for: the goals' places and the food's.
          // Without either nobody levels in battle.
          const fought = levelPlaces(farm, data, leveling) ? bill : null;
          const byId = new Map(data.champions.map((c) => [c.id, c]));
          // A job is playable now when it levels the champion at the rank
          // they hold; a later rank waits for its rank-up.
          const now = (bill?.levelJobs ?? []).filter((j) => byId.get(j.heroId)?.grade === j.grade);
          // 1b — the ascensions the goals ask for, each once the rank allows
          // it (the ascend command), before any stop rule can end the farm.
          // Short of potions it waits and says why.
          const stock = ascGoals.length ? await api.resourceIds().catch(() => null) : null;
          let ascWaiting = 0;
          const ascReady: HeroId[] = [];
          for (const g of noBattle ? [] : ascGoals) {
            const c = byId.get(g.heroId);
            const step = c && ascendStep(c, g, ascSteps?.[baseTypeId(c.typeId)] ?? null, stock);
            if (!step || ("wait" in step && step.wait === "rank")) continue;
            const key = `${g.heroId}:${step.to}`;
            if (!(await goesOn())) return BY_YOU;
            const refused =
              "wait" in step
                ? t(step.wait === "potions" ? "backend.ascendShort" : "farm.ascendUnavailable")
                : ascended.has(key)
                  ? null
                  : // A step the game refused is not sent again this run.
                    (ascRefused.get(key) ??
                    (await api.championAscend(accountId, g.heroId, step.to).then(
                      () => null,
                      (e: unknown) => {
                        const why = uiMsgFromError(t, e);
                        ascRefused.set(key, why);
                        return why;
                      },
                    )));
            if (refused == null && !ascended.has(key)) {
              ascended.add(key);
              say({ k: "ascended", farm: i, hero: g.heroId, count: step.to });
              await api.championsRefresh(accountId, [g.heroId]).catch(() => false);
              return decide();
            }
            ascWaiting += 1;
            if (!("wait" in step)) ascReady.push(g.heroId);
            if (!waited.has(`asc:${key}`)) {
              waited.add(`asc:${key}`);
              say({
                k: "ascendWaiting",
                farm: i,
                hero: g.heroId,
                count: step.to,
                detail: refused ?? undefined,
              });
            }
          }
          const goalsTotal = farm.team.fill === "masteries" ? 0 : farm.goals.length;
          await readScrolls();
          const seekers = masterySeekers(farm, data, leveling, scrolled);
          const goalEvents = gameEvents.filter((e) => pointGoals.some((g) => g.eventId === e.id));
          const battlesNow = tallies[i]!.battles;
          if (pointsSeen && battlesNow > pointsSeen.battles) {
            const before = pointsSeen.points;
            const open = goalEvents.filter((e) => eventOpen(e, Date.now()));
            noPointsInRow = noPointsNext(noPointsInRow, {
              battles: battlesNow - pointsSeen.battles,
              gained: open.some((e) => e.points > (before.get(e.id) ?? e.points)),
              // Level-ups still to come score on their own time.
              expected:
                open.length > 0 &&
                !(
                  fought &&
                  open.some((e) => farmScore(e.rules, { ...input, bill: fought }).plan !== 0)
                ),
            });
          }
          if (!pointsSeen || battlesNow > pointsSeen.battles)
            pointsSeen = { battles: battlesNow, points: pointsNow };
          const counters: StopCounters = {
            battles: battlesNow,
            energySpent: tallies[i]!.energy,
            minutes: Math.floor((Date.now() - farmStart) / MINUTE_MS),
            lossesInRow,
            noPointsInRow,
            goalsDone: bill?.done ? goalsTotal : Math.min(goalsTotal, goalsDone(farm, data)),
            goalsTotal,
            // Who levels at the rank they hold, ranks up next (step 3
            // comes after this check) or ascends next. On a masteries farm:
            // who plays and still lacks masteries.
            stillLeveling:
              farm.team.fill === "masteries"
                ? lackingMasteries([...members, ...seekers], data, scrolled)
                : new Set([
                    ...now.map((j) => j.heroId),
                    ...(bill?.rankJobs ?? []).flatMap((j) =>
                      ready(j, byId, now) ? [j.heroId] : [],
                    ),
                    // An ascension the potions held pay for, refused or not
                    // yet read back (1b).
                    ...ascReady,
                  ]).size,
            silverGained: silver == null || silverAtStart == null ? null : silver - silverAtStart,
            potionsGained:
              potionsHeld == null || potionsAtStart == null
                ? null
                : Object.fromEntries(
                    potions.map((id) => [id, (potionsHeld[id] ?? 0) - (potionsAtStart[id] ?? 0)]),
                  ),
          };
          patch((r) => ({ ...r, counters, events, first: r.first ?? { counters, events } }));
          tally(i, (x) => ({
            ...x,
            missing: (bill?.shortages ?? []).flatMap((s) =>
              s.why === "food" ? [{ grade: s.grade, count: s.count }] : [],
            ),
          }));
          // 2 — the first stop rule met. A farm of 0 battles ends on that rule
          // only after its brews (3b).
          const met = firstMet(
            // Nobody lacking masteries does not keep the brews from being used.
            farm.stop.filter((r) => r !== noBattle && !(noBattle && r.kind === "allMaxLevel")),
            counters,
            events,
          );
          const failed = met && FAIL_RULES[met.rule.kind];
          if (failed) return { k: "runEnd", ending: "failed", why: failed, rule: met.rule };
          if (met) return { k: "farmEnd", end: "rule", rule: met.rule };
          if (!noBattle && doc.run.energy != null && energy + energyPer > doc.run.energy)
            return { k: "runEnd", ending: "limit", why: "energy" };
          // A Super Raid is only the faster way: a normal battle plays where
          // one is enough (the least energy wins), or
          // where the run's energy has no room for two.
          pointsAtStart ??= Object.fromEntries(events.map((e) => [e.id, e.points]));
          const began = pointsAtStart;
          const perWin = (gained: number) => (wonTimes ? gained / wonTimes : 0);
          const one = {
            // Under a turn rule what this team scores, else the run's own
            // average once a battle is won, the estimate until then.
            points: Object.fromEntries(
              gameEvents.map((e) => [
                e.id,
                turnPerWin(e) ??
                  (wonTimes ? perWin(e.points - (began[e.id] ?? e.points)) : (estimate[e.id] ?? 0)),
              ]),
            ),
            // The stage's own until a win is measured.
            silver: wonTimes
              ? perWin(counters.silverGained ?? 0)
              : (silverAt(farm.place, leveling) ?? 0),
            potions: dropPer,
          };
          const oneEnds = oneBattleEnds(farm.stop, counters, events, one);
          stillNeeds = energyNeeded({
            rules: farm.stop,
            counters,
            events,
            one,
            bill: fought,
            scrollWins: winsOf(scrollNeeds(farm, data, leveling, [...scrollsNow.values()])),
            energyPer,
            times: raid,
            limitLeft: doc.run.energy == null ? null : doc.run.energy - energy,
          });
          const singleXp = levelTables({ ...farm, superRaid: false }, leveling)?.xpPerBattle ?? 0;
          const play = (who: HeroId[]): Next => {
            const levelsOne =
              (needs("goalsMet") || needs("allMaxLevel")) &&
              now.some((j) => who.includes(j.heroId) && j.xp <= singleXp);
            const noRoom =
              doc.run.energy != null && raidTimes(doc.run.energy - energy, energyPer, raid) < raid;
            const times = oneEnds || levelsOne || noRoom ? 1 : raid;
            const own = { k: "play", team: who, times, place: farm.place, per: energyPer } as const;
            // A cheaper stage that does the same (the Run settings card's step down).
            const here =
              lowerRead && leveling && stageGives(farm, farm.place, leveling, gameEvents, input);
            const lower =
              lowerRead && here
                ? stepDown({
                    rules: farm.stop,
                    counters,
                    events,
                    here,
                    lower: stagesGive(farm, lowerIds, lowerRead, gameEvents, input),
                    needs: now.flatMap((j) => (who.includes(j.heroId) && j.xp > 0 ? [j.xp] : [])),
                    times,
                  })
                : null;
            const next = lower ? { ...own, place: lower.place, per: lower.energy } : own;
            // The stage this battle plays, a stepped-down one included.
            const playedStage = placeStageId(next.place);
            if (playedStage != null)
              played = {
                key: { stage: playedStage, team: teamOf(who), gear: gearOf(who, data.pieces) },
                won: wonTimes,
                points: pointsNow,
              };
            return next;
          };
          /** Champions as they are before something is spent on them. */
          const then = (id: HeroId): ChampThen => {
            const c = byId.get(id);
            return { id, typeId: c?.typeId ?? 0, grade: c?.grade ?? 0, level: c?.level ?? 0 };
          };
          const spend = (s: SpentEntry) => tally(i, (x) => ({ ...x, spent: [...x.spent, s] }));
          // 3 — every ready rank-up (the rank-up command).
          let waiting = 0;
          for (const job of (!noBattle && bill?.rankJobs) || []) {
            if (!ready(job, byId, now)) continue;
            const key = `${job.heroId}:${job.toGrade}`;
            // The food is gone for good: never after a Stop, never while paused.
            if (!(await goesOn())) return BY_YOU;
            // Sent once: a roster that still reads the old rank must not
            // send it again.
            const refused = ranked.has(key)
              ? null
              : ((await unlockFood(t, accountId, job.materials, byId)) ??
                (await rankUp(t, accountId, job, allowed)));
            if (refused == null && !ranked.has(key)) {
              ranked.add(key);
              say({ k: "rankedUp", farm: i, hero: job.heroId, grade: job.toGrade });
              spend({
                k: "rankUp",
                hero: then(job.heroId),
                toGrade: job.toGrade,
                food: job.materials.map(then),
                chickens: job.chickens,
                silver: job.silver,
              });
              // The champion and the food it used up, read again: the
              // team read above does not cover them.
              await api
                .championsRefresh(accountId, [job.heroId, ...job.materials])
                .catch(() => false);
              return decide();
            }
            waiting += 1;
            if (!waited.has(key)) {
              waited.add(key);
              tally(i, (x) => ({ ...x, rankUpsWaiting: x.rankUpsWaiting + 1 }));
              say({
                k: "rankUpWaiting",
                farm: i,
                hero: job.heroId,
                grade: job.toGrade,
                detail: refused ?? undefined,
              });
            }
          }
          // No more XP than the event points the farm stops at still need.
          const champs = new Map(roster.map((c) => [c.id, c]));
          const openGoals = pointGoals.flatMap((g) => {
            const ev = gameEvents.find((e) => e.id === g.eventId);
            return ev && eventOpen(ev, Date.now())
              ? [{ rules: ev.rules, missing: g.points - ev.points }]
              : [];
          });
          const capOf = (id: HeroId): number | null => {
            const c = champs.get(id);
            return c && leveling ? xpCap(openGoals, c, leveling.xpPerLevel) : null;
          };
          const mayGiveXp = lateAt !== tallies[i]!.battles;
          // 3a — XP food, what the plan can feed now. Before the brews: they
          // are kept for what food does not cover.
          for (const row of (!noBattle &&
            mayGiveXp &&
            farmFeeds(farm, bill, data, leveling, food)) ||
            []) {
            const gives = (id: HeroId) => {
              const c = champs.get(id);
              return (c && leveling?.foodXp[c.grade]?.[c.level - 1]) ?? 0;
            };
            const r = {
              ...row,
              food: foodWithin(
                capOf(row.heroId),
                row.food.map((id) => ({ id, xp: gives(id) })),
              ),
            };
            const key = `${r.heroId}:${r.grade}:${r.food.join()}`;
            if (feedTried.has(key) || !(await held())) continue;
            feedTried.add(key);
            const refused =
              (await unlockFood(t, accountId, r.food, byId)) ??
              (await api
                .championFeed(accountId, { heroId: r.heroId, food: r.food }, [...allowed])
                .then(
                  () => null,
                  (e: unknown) => uiMsgFromError(t, e),
                ));
            // Refused or not: a batch before the refusal may have landed.
            await api.championsRefresh(accountId, [r.heroId, ...r.food]).catch(() => false);
            let gone = r.food;
            if (refused != null) {
              const left = new Set((await storedAccount(accountId))?.champions.map((c) => c.id));
              gone = left.size ? r.food.filter((id) => !left.has(id)) : [];
            }
            if (gone.length) {
              spend({
                k: "fed",
                hero: then(r.heroId),
                food: gone.map(then),
                silver: gone.reduce(
                  (n, id) => n + (leveling?.foodSilver[byId.get(id)?.grade ?? 0] ?? 0),
                  0,
                ),
              });
              say({ k: "fed", farm: i, hero: r.heroId, count: gone.length });
            }
            if (refused != null) {
              say({ k: "feedWaiting", farm: i, hero: r.heroId, detail: refused });
              // Part of it landed: the levels and points moved.
              if (gone.length) return decide();
              continue;
            }
            await readStock();
            return decide();
          }
          // 3b — brews and XP Barrels, whenever the plan finds energy they
          // save (the Run settings card's Brews): a rank-up opens a new rank's XP.
          // A stock read older than the last battle (it failed) brews nothing.
          if (doc.run.brews.use !== "off" && mayGiveXp && stockAt >= battleEndedMs) {
            // A barrel fills the whole rank: not for who needs less.
            const noBarrel = new Set(
              (bill?.levelJobs ?? []).flatMap((j) => (capOf(j.heroId) === null ? [] : [j.heroId])),
            );
            const use = doc.run.brews.use;
            const plan = (events: GameEvent[]) =>
              farmBrews(
                farm,
                bill,
                data,
                leveling,
                food,
                use,
                levelPoints(events, roster),
                noBarrel,
              ) ?? [];
            let rows = plan(gameEvents);
            // No stop rule reads the events, but they say whom a brew scores
            // most on. A read that fails only costs the order.
            if (rows.length && !gameEvents.length) {
              const running = await api.eventsNow().catch(() => []);
              if (!(await goesOn())) return BY_YOU;
              if (running.length) rows = plan(running);
            }
            for (const row of rows) {
              const c = champs.get(row.heroId);
              const brew = leveling?.brewXp;
              const brews =
                row.affinity === null || !brew
                  ? row.brews
                  : brewsWithin(
                      capOf(row.heroId),
                      row.brews,
                      row.affinity === c?.affinity ? brew.ownAffinity : brew.xp,
                    );
              const r = { ...row, brews, silver: (row.silver / row.brews) * brews };
              const kind = `${r.heroId}:${r.grade}:${r.affinity ?? ""}`;
              const key = `${kind}:${c?.level}:${c?.xp}`;
              if (brewTried.has(kind) || brewTried.has(key) || !(await held())) continue;
              brewTried.add(key);
              const job = { heroId: r.heroId, affinity: r.affinity, count: r.brews };
              const refused = await api.championBrew(accountId, job).then(
                () => null,
                (e: unknown) => uiMsgFromError(t, e),
              );
              if (refused != null) {
                brewTried.add(kind);
                say({ k: "brewWaiting", farm: i, hero: r.heroId, detail: refused });
                continue;
              }
              spend({
                k: "brewed",
                hero: then(r.heroId),
                affinity: r.affinity,
                count: r.brews,
                silver: r.silver,
              });
              say({
                k: "brewed",
                farm: i,
                hero: r.heroId,
                count: r.brews,
                affinity: r.affinity ?? undefined,
              });
              // Her new level: step 1 reads only the team and the goals.
              await api.championsRefresh(accountId, [r.heroId]).catch(() => false);
              await readStock();
              return decide();
            }
          }
          if (noBattle) return { k: "farmEnd", end: "rule", rule: noBattle };
          // 4 — the team: the farmers, then the next leveling jobs, what the
          // goals need first and food in the places left (`levelOrder`).
          // Only champions the confirm showed, or a goal's.
          if (farm.team.fill === "masteries") {
            return members.length || seekers.length
              ? play([...members, ...seekers])
              : { k: "farmEnd", end: "short", short: "allMastered" };
          }
          // A goal champion takes a place whatever "Swap in" says
          // (`battleTeam`): the farm's own step out for them, never for food.
          // Nobody levels in battle: the farm's own play, unless a goal waits
          // only for an ascension the run cannot make (1b). Then it ends as a
          // rank-up short of food does, never waiting for potions.
          if (!levelPlaces(farm, data, leveling))
            return ascWaiting && !playsOn(farm)
              ? { k: "farmEnd", end: "short", short: "ascendWaiting" }
              : play(members);
          if (!bill) return { k: "farmEnd", end: "short", short: "noTables" };
          const may = new Set([...allowed, ...goalHeroes]);
          const want = [
            ...new Set(
              levelOrder(now).flatMap((j) =>
                may.has(j.heroId) && !members.includes(j.heroId) ? [j.heroId] : [],
              ),
            ),
          ];
          const who = battleTeam(
            members,
            want,
            new Set(goalHeroes),
            farmPlaces(farm, leveling),
            foodPlaces(farm, data, leveling) > 0,
          );
          const feed = who.filter((id) => !members.includes(id));
          // A goal among the farm's own still levels with them.
          const ownLevel = now.some((j) => members.includes(j.heroId));
          if (!feed.length && members.length && (ownLevel || playsOn(farm))) return play(members);
          if (!feed.length)
            return {
              k: "farmEnd",
              end: "short",
              short: waiting ? "rankUpWaiting" : ascWaiting ? "ascendWaiting" : "noFood",
            };
          return play(who);
        };

        /** The stage the battles play now: the farm's, until a step down. */
        let at = farm.place;
        let next = await look();
        while (next.k === "play") {
          if (!(await goesOn())) {
            next = BY_YOU;
            break;
          }
          const { team: want, times, place, per } = next;
          if (!samePlace(place, at))
            say({ k: "stage", farm: i, stageId: placeStageId(place) ?? 0 });
          at = place;
          if (team.length && !sameTeam(team, want))
            say({
              k: "swap",
              farm: i,
              out: team.filter((h) => !want.includes(h)),
              in: want.filter((h) => !team.includes(h)),
            });
          team = want;
          notePlayed(team, data.champions);
          patch((r) => ({ ...r, team: want }));
          const fielded = fieldFarm({ ...farm, place }, team, data, deps.heroOf, t);
          if (!fielded) {
            next = { k: "farmEnd", end: "short", short: "noFood" };
            break;
          }
          if (givesScrolls) {
            askScrolls = team.filter((id) => !scrollLog.has(id));
            await readScrolls();
          }
          if (!(await goesOn())) {
            next = BY_YOU;
            break;
          }
          let after: Next | null = null;
          let ran: BattleRun;
          try {
            ran = await appRef.current.startBattleRun(fielded, {
              times: 0,
              stopAfterMisses: 0,
              useHere: false,
              how: {
                ...newFightHow(),
                way: farm.way ?? "auto",
                superRaid: times > 1,
                prePlay: farm.prePlay ?? "off",
              },
              paused: pausedRef.current,
              // Every battle remembers this run: the history folds it by that.
              farmRunId: id,
              presets,
              onBattle: async (r: BattleRecord) => {
                battleEndedMs = Date.now();
                // By what the game fought it at: it refuses Super Raid on a
                // stage not won yet, and without the energy for it.
                const foughtAt = r.multiplier ?? times;
                const spent = per * foughtAt;
                energy += spent;
                if (r.result === "won") wonTimes += foughtAt;
                if (givesScrolls) askScrolls = team;
                lossesInRow =
                  r.result === "lost" ? lossesInRow + 1 : r.result === "won" ? 0 : lossesInRow;
                tally(i, (x) => ({
                  ...x,
                  battles: x.battles + 1,
                  won: x.won + (r.result === "won" ? 1 : 0),
                  energy: x.energy + spent,
                }));
                patch((s) => ({ ...s, energy, battleEndedMs }));
                after = await look();
                // A stage's first win opens Super Raid, and only the team
                // selection has its box: go back there, once.
                if (times > 1 && r.multiplier === 1 && r.result === "won" && !askedAgain) {
                  askedAgain = true;
                  return "end";
                }
                // "Fight again" keeps the last battle's Super Raid, so a change
                // of it goes through the team selection like a swap. So does
                // another stage: the battle run opens the place anew.
                if (!(
                  after.k === "play" &&
                  after.times === times &&
                  samePlace(after.place, place) &&
                  sameTeam(after.team, team)
                ))
                  return "end";
                return undefined;
              },
            });
          } catch (e) {
            say({ k: "battleFailed", farm: i, detail: uiMsgFromError(t, e) });
            next = { k: "runEnd", ending: "failed", why: "gameError" };
            break;
          }
          // Read through a widened copy: it is set inside the callback.
          const heard = after as Next | null;
          if (ran.endReason === "done" && heard) {
            next = heard;
            continue;
          }
          if (ran.endReason === "failed") {
            say({ k: "battleFailed", farm: i, detail: ran.note });
            next = { k: "runEnd", ending: "failed", why: "gameError" };
          } else if (ran.endReason === "limit") {
            // What ran short, as the battle run said it: the ending alone
            // does not name it.
            if (ran.limit?.k === "outOf") {
              const { resource, need, have } = ran.limit;
              say({ k: "battleOutOf", farm: i, outOf: { resource, need, have } });
            }
            next = { k: "runEnd", ending: "limit", why: "outOf" };
          } else next = BY_YOU;
        }
        // The last battle's scrolls, where the run ended without another look.
        await readScrolls();
        // The last battle's drops where no look came after it, unless the user
        // stopped the run or the game broke.
        const broke = next.k === "runEnd" && (next.why === "gameError" || next.why === "noEvents");
        if (!stopRef.current && !broke) await gearStep();
        // The farm is over: its rule, its shortage, or the run's end.
        if (next.k === "farmEnd") {
          const n = next;
          tally(i, (x) => ({
            ...x,
            end: n.end,
            rule: n.end === "rule" ? n.rule : null,
            short: n.end === "short" ? n.short : null,
          }));
          say(
            n.end === "rule"
              ? { k: "farmEnded", farm: i, rule: n.rule }
              : { k: "farmShort", farm: i, short: n.short },
          );
          continue farms;
        }
        if (next.k === "runEnd") {
          const n = next;
          if (n.rule) tally(i, (x) => ({ ...x, end: "rule", rule: n.rule! }));
          ending = n.ending;
          why = n.why;
          break farms;
        }
      }

      // The new gear as it stands now: what no pass looked at, too. And the new
      // champions: the run uses up only confirmed ones, so all are still here.
      let newChamps: ChampThen[] | null = null;
      if (heldAtStart && tallies.some((x) => x.battles > 0))
        try {
          const { pieces, champions } = await gearNow(t, accountId);
          newChamps = champions.filter((c) => !champsAtStart?.has(c.id)).map(thenOf);
          notePlayed([...whoPlayed.keys()], champions);
          const judged = await api.sfcVerdicts(accountId).catch(() => null);
          const byId = new Map(judged?.items.map((v) => [v.id, v]));
          noteSeen(gearLog, pieces, heldAtStart, (id) => byId.get(id));
          const gearAtEnd = [...gearLog.values()];
          patch((r) => ({ ...r, gear: gearAtEnd }));
        } catch {
          // The game is gone: what the passes saw stays.
        }
      const silverEnd = await silverNow();
      const items = await itemsSoFar();
      const endedMs = Date.now();
      say({ k: "ended", ending, why });
      liveRef.current = false;
      patch((r) => ({ ...r, endedMs, ending, why, at: null, done: true, paused: false }));
      const record: FarmRunRecord = {
        id,
        startedMs,
        endedMs,
        ending,
        why,
        farms: tallies,
        silver: { start: silverStart, end: silverEnd },
        items,
        champions: newChamps,
        team: [...whoPlayed.values()],
        log: lines,
      };
      const store = () =>
        farmRunAdd(
          accountId,
          record,
          [...gearLog.values()],
          appRef.current.config?.recorder.farm_history_keep_days,
        ).catch(() => {});
      await store();
      // Shut the PC down as the Run settings card asks, once the record is stored;
      // never after Stop or Finish. A run started during the question keeps
      // the PC on; a refusal is the run's last line, stored with it.
      if ((doc.run.shutdownOn as readonly FarmRunEnding[]).includes(ending))
        await shutdownAtEnd(
          t,
          "farm.shutdownEndDetail",
          () =>
            liveRef.current ||
            routineControl.current?.run?.done === false ||
            appRef.current.battleRunNow()?.done === false,
          async (e) => {
            say({ k: "shutdownRefused", detail: uiMsgFromError(t, e) });
            await store();
          },
          doc.run.shutdownLocked,
        );
      return { ok: true };
    },
    [patch, t],
  );

  const pause = useCallback(
    (on: boolean) => {
      pausedRef.current = on;
      patch((r) => ({ ...r, paused: on }));
      const b = appRef.current.battleRunNow();
      if (b && !b.done) appRef.current.pauseBattleRun(on);
    },
    [patch],
  );
  const finish = useCallback(() => {
    finishRef.current = true;
    const b = appRef.current.battleRunNow();
    if (b && !b.done) appRef.current.finishBattleRun();
  }, []);
  const stop = useCallback(() => {
    stopRef.current = true;
    const b = appRef.current.battleRunNow();
    if (b && !b.done) appRef.current.stopBattleRun();
  }, []);

  const control: Control = { run, start, pause, finish, stop };
  useEffect(() => {
    farmControl.current = control;
  });
  return <FarmRunContext value={control}>{children}</FarmRunContext>;
}
