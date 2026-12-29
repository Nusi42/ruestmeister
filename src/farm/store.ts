// THE FARM PAGE'S STORED DOCUMENTS, each with its ONE loader:
//   `FARMS_FAMILY`         the ordered farm list and the run's own settings
//   `FOOD_SETTINGS_FAMILY` what food is, once per account
//   `FARM_RUNS_FAMILY`     one record per run, newest first (the Runs tab)
//   `FARM_GEAR_FAMILY`     the gear each run brought in (`gearLog.ts`)
// All are authored (the profile bundle carries them, `store.rs`). The loader
// takes whatever the store holds and hands out the live shape of `model.ts`;
// nothing past it knows another one. The live shape is the only one ever
// released: decode and validate, defaults for what is missing or invalid. A
// later shape adds a dated migration step in front of the decoders.

import { useEffect, useMemo, useSyncExternalStore } from "react";
import {
  api,
  DEFAULT_FARM_HISTORY_KEEP_DAYS,
  FARMS_FAMILY,
  FARM_GEAR_FAMILY,
  FARM_RUNS_FAMILY,
  FOOD_SETTINGS_FAMILY,
  type FusionRecipe,
  type HeroRow,
} from "../api";
import { arr, oneOf, str, strs } from "../decode";
import gameSurface from "../gameSurface";
import { RARITY_ORDER, TOP_RARITY } from "../heroKind";
import { normalizeFightPlace } from "../plans";
import type { AccountData } from "../optimizer/model";
import { loadStored, saveStored, useStoredFamily } from "../storage";
import { DAY_MS } from "../timeUnits";
import { useKeyedResult } from "../uiSession";
import { decodeFarmGear, encodeFarmGear, type FarmGear, type GearLogItem } from "./gearLog";
import { storedAccount } from "./gear";
import { allLacking, foodIds } from "./roster";
import {
  CHICKEN_RANKS,
  FARM_FILLS,
  BARREL_FROM,
  PIECE_THEN_KEYS,
  clampBarrelFrom,
  FARM_SHUTDOWN_ENDS,
  FARM_ENDS,
  FARM_LINE_KINDS,
  FARM_RUN_ENDINGS,
  FARM_RUN_WHYS,
  FOOD_RANKS,
  GEAR_DIDS,
  SHORT_WHYS,
  TOP_RANK,
  maxLevelFor,
  UPGRADE_LEVELS,
} from "./model";
import { fitToPlace } from "./potions";
import { dropReached } from "./points";
import type { GameEvent } from "../api";
import type {
  ChampThen,
  FarmLine,
  FarmLineKind,
  Farm,
  FarmRun,
  FarmRunFarm,
  FarmRunRecord,
  FarmRunWhy,
  FoodRank,
  FoodRankRule,
  FoodSettings,
  GearDid,
  HeroId,
  LevelingGoal,
  PieceThen,
  RefBattles,
  ShortWhy,
  SpentEntry,
  StopRule,
} from "./model";

/** The account's one farm (null until a place is picked) and the run's settings. */
export type Farms = { farm: Farm | null; run: FarmRun };

/** A rarity list with the top rarity (never food, and its last copy always
 *  stays) in (`on`) or out, in the game's order. */
export const withTop = (list: readonly string[], on: boolean): string[] =>
  RARITY_ORDER.filter((r) => (r === TOP_RARITY ? on : list.includes(r)));

/** Food as a new account starts: ★1 and ★2 are XP
 *  food; ★3, ★4 and ★5 feed rank-ups, leveled to 10, 21 and 25 on the way
 *  (what event points pay for); ★6 is not food; Common and Uncommon; every
 *  "never" rule on but the Reserve Vault, so food comes from there; ★2 and
 *  ★3 chickens without a limit, ★4 and ★5 none, and only to fill a gap. */
export function defaultFoodSettings(): FoodSettings {
  return {
    byRank: {
      1: { use: "xp", levelTo: null, rankUp: false, keep: 0 },
      2: { use: "xp", levelTo: null, rankUp: false, keep: 0 },
      3: { use: "rankUp", levelTo: 10, rankUp: false, keep: 0 },
      4: { use: "rankUp", levelTo: 21, rankUp: false, keep: 0 },
      5: { use: "rankUp", levelTo: 25, rankUp: false, keep: 0 },
      6: { use: "none", levelTo: null, rankUp: false, keep: 0 },
    },
    rarities: RARITY_ORDER.slice(0, 2),
    // Rare and up: a Common or Uncommon last copy may be food.
    lastCopy: RARITY_ORDER.slice(2),
    never: {
      locked: true,
      inTeam: true,
      guardian: true,
      gear: true,
      masteries: true,
      ascended: true,
      collection: true,
      vault: true,
      reserve: false,
      bookedSkills: true,
      empowered: true,
      fusion: true,
    },
    ignoredFusions: [],
    chickens: { keep: { 2: 0, 3: 0, 4: 20, 5: 25 }, first: false },
    xpWasteMax: 25,
    brews: { keep: brewKeepOf({}), barrels: null, barrelFrom: BARREL_FROM.max },
  };
}

/** The Run card as a new account starts: the energy held and no more. New gear
 *  is sold by the sellfile and not upgraded. */
export function defaultFarmRun(): FarmRun {
  return {
    energy: null,
    refill: { flasks: 0, packs: false, gems: 0 },
    gear: {
      upgrade: { on: false, to: 8, bySellfile: true },
      sell: { on: true, order: "sellThenUpgrade" },
    },
    eventGoals: [],
    brews: { use: "off" },
    newFood: false,
    shutdownOn: [],
    shutdownLocked: false,
    // On for a new account: a cheaper stage that does
    // the same only saves energy.
    stepDown: true,
  };
}

// ── Field guards ───────────────────────────────────────────────────────────

type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Rec) : {};
const bool = (v: unknown, d: boolean): boolean => (typeof v === "boolean" ? v : d);
/** A whole number ≥ 0, else null — a rule or goal missing its number is
 *  dropped, never filled with a 0 that would end a farm at once. */
const count = (v: unknown): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null;
const countOr = (v: unknown, d: number): number => count(v) ?? d;
const heroIds = (v: unknown): HeroId[] =>
  arr(v).filter((x): x is number => typeof x === "number" && Number.isInteger(x) && x > 0);

function decodeStop(v: unknown): StopRule | null {
  const x = rec(v);
  switch (x.kind) {
    case "eventPoints": {
      const eventId = count(x.eventId);
      const milestone = count(x.milestone);
      return eventId == null || milestone == null ? null : { kind: x.kind, eventId, milestone };
    }
    case "goalsMet":
    case "allMaxLevel":
      return { kind: x.kind };
    case "battles":
    case "minutes":
    case "lossesInRow":
    case "noPointsInRow":
    case "silverGained": {
      const n = count(x.count);
      return n == null ? null : { kind: x.kind, count: n };
    }
    case "potionsGained": {
      const counts = Object.entries(rec(x.counts)).flatMap(([id, v]) => {
        const n = count(v);
        return n ? [[id, n] as const] : [];
      });
      return counts.length ? { kind: x.kind, counts: Object.fromEntries(counts) } : null;
    }
    default:
      return null;
  }
}

function decodeGoal(v: unknown): LevelingGoal | null {
  const x = rec(v);
  const grade = count(x.grade);
  if (grade == null || grade < 1 || grade > TOP_RANK) return null;
  if (x.kind === "champion") {
    const [heroId] = heroIds([x.heroId]);
    const level = count(x.level);
    // None unless a whole step up to the top rank is set: a document without it reads as none.
    const asc = count(x.ascension);
    const ascension = asc != null && asc >= 1 && asc <= TOP_RANK ? asc : null;
    return heroId == null || level == null
      ? null
      : // A rank tops at its own level: an older goal may ask past it.
        { kind: x.kind, heroId, grade, level: Math.min(level, maxLevelFor(grade)), ascension };
  }
  if (x.kind === "stock") {
    const n = count(x.count);
    return n == null ? null : { kind: x.kind, grade, count: n };
  }
  return null;
}

/** One farm, or null when it does not read whole: no id, or no place a
 *  run could open. */
function decodeFarm(v: unknown): Farm | null {
  const x = rec(v);
  if (typeof x.id !== "string" || !x.id) return null;
  const place = normalizeFightPlace(x.place);
  if (!place) return null;
  const team = rec(x.team);
  const farm: Farm = {
    id: x.id,
    place,
    team: {
      ...(typeof team.teamId === "string" && team.teamId ? { teamId: team.teamId } : {}),
      members: heroIds(team.members),
      // Missing: nobody fills the empty places, so nobody is used up unasked.
      fill: oneOf(team.fill, FARM_FILLS, "none"),
    },
    goals: arr(x.goals).flatMap((g) => decodeGoal(g) ?? []),
    scrollsFor: [...new Set(heroIds(x.scrollsFor))],
    stop: arr(x.stop).flatMap((s) => decodeStop(s) ?? []),
    // A `levelFood` once stood here. It is dropped: food slots
    // always level food once the goals leave a place.
    // Missing: single battles, so a farm stored before spends no more.
    superRaid: x.superRaid === true,
    // Missing (stored before `way` existed): the game's auto, as it always played.
    ...(x.way === "best" ? { way: "best" as const } : {}),
    // Missing (stored before `prePlay` existed): no pre-play, as it always played.
    // A farm has no battle plan to search with: "search" reads as On.
    ...(x.prePlay === "on" || x.prePlay === "search" ? { prePlay: "on" as const } : {}),
    // Missing: the place and team set up here.
    ...(x.fromGame === true ? { fromGame: true } : {}),
    ...(x.stays
      ? {
          stays: Object.fromEntries(
            Object.entries(rec(x.stays)).filter(([, v]) => typeof v === "boolean"),
          ) as Record<string, boolean>,
        }
      : {}),
  };
  // A farm that plays what the game has open is fitted to that stage, not to this place.
  return farm.fromGame ? farm : fitToPlace(farm);
}

/** New gear's handling as stored (a farm run's, a routine step's); `d` when
 *  a field does not read. A sale cannot be undone: a store that does not say
 *  sells only when nothing was stored at all (`fresh`) and `d` sells. */
export function decodeGearSettings(
  v: unknown,
  d: FarmRun["gear"],
  fresh = v == null,
): FarmRun["gear"] {
  const gear = rec(v);
  const up = rec(gear.upgrade);
  const sell = rec(gear.sell);
  return {
    upgrade: {
      on: bool(up.on, d.upgrade.on),
      // "sellfileCheck" once stood among the levels: it went to
      // +12, and every level asked the sellfile on the way.
      to: up.to === "sellfileCheck" ? 12 : oneOf(up.to, UPGRADE_LEVELS, d.upgrade.to),
      bySellfile: bool(up.bySellfile, true),
    },
    // An `every` once said when both run. It is dropped: they run
    // after every battle.
    sell: {
      on: bool(sell.on, fresh && d.sell.on),
      order: oneOf(sell.order, ["upgradeThenSell", "sellThenUpgrade"] as const, d.sell.order),
    },
  };
}

function decodeRun(v: unknown): FarmRun {
  const d = defaultFarmRun();
  const x = rec(v);
  const refill = rec(x.refill);
  return {
    // null: no limit.
    energy: count(x.energy),
    // A `gemsPerDay` once stood here that nothing ever spent. It
    // is dropped, not carried over: a run spends gems only where it was asked.
    refill: {
      // Null is no limit; missing or unreadable takes none.
      flasks: refill.flasks === null ? null : (count(refill.flasks) ?? d.refill.flasks),
      packs: bool(refill.packs, d.refill.packs),
      gems: refill.gems === null ? null : (count(refill.gems) ?? d.refill.gems),
    },
    gear: decodeGearSettings(x.gear, d.gear, v == null),
    // One pick per event; a pick missing its numbers is dropped.
    eventGoals: arr(x.eventGoals)
      .flatMap((v) => {
        const g = rec(v);
        const eventId = count(g.eventId);
        const points = count(g.points);
        return eventId != null && points != null && points > 0 ? [{ eventId, points }] : [];
      })
      .filter((g, i, all) => all.findIndex((o) => o.eventId === g.eventId) === i),
    brews: { use: oneOf(rec(x.brews).use, ["off", "own", "any"] as const, d.brews.use) },
    // Missing in a run stored before the tick: off, as the run always was.
    newFood: bool(x.newFood, d.newFood),
    // Added later; a run stored before never shuts down.
    shutdownOn: FARM_SHUTDOWN_ENDS.filter(
      (e) => Array.isArray(x.shutdownOn) && x.shutdownOn.includes(e),
    ),
    // Added later; a run stored before never forces it.
    shutdownLocked: bool(x.shutdownLocked, d.shutdownLocked),
    // Missing in a run stored before the tick: off, as the run
    // always played the farm's own stage. Nothing stored: the default, on.
    stepDown: bool(x.stepDown, v == null ? d.stepDown : false),
  };
}

// ── The loaders ────────────────────────────────────────────────────────────

/** THE loader of the farms: a farm that does not read whole is none,
 *  nothing stored is no farm and the default Run card. */
export function decodeFarms(raw: unknown): Farms {
  const x = rec(raw);
  return { farm: decodeFarm(x.farm), run: decodeRun(x.run) };
}

/** THE loader of the food settings: every field the store does not hold
 *  whole is the default's. */
export function decodeFoodSettings(raw: unknown): FoodSettings {
  const d = defaultFoodSettings();
  const x = rec(raw);
  const byRank = rec(x.byRank);
  const never = rec(x.never);
  const chickens = rec(x.chickens);
  const keepChickens = rec(chickens.keep);
  const rankRule = (r: FoodRank): FoodRankRule => {
    const y = rec(byRank[r]);
    const level = count(y.levelTo);
    return {
      // ★6 is never rank-up food: that value falls back to the default.
      use: oneOf(
        y.use,
        r === TOP_RANK ? (["xp", "none"] as const) : (["rankUp", "xp", "none"] as const),
        d.byRank[r].use,
      ),
      levelTo:
        y.levelTo === null ? null : level != null && level >= 1 ? level : d.byRank[r].levelTo,
      // ★6 has no rank above it.
      rankUp: r !== TOP_RANK && bool(y.rankUp, d.byRank[r].rankUp),
      keep: countOr(y.keep, d.byRank[r].keep),
    };
  };
  return {
    byRank: Object.fromEntries(FOOD_RANKS.map((r) => [r, rankRule(r)])) as FoodSettings["byRank"],
    // The top rarity is never food and always keeps its last copy, whatever
    // a document says.
    rarities: withTop(Array.isArray(x.rarities) ? strs(x.rarities) : d.rarities, false),
    lastCopy: withTop(Array.isArray(x.lastCopy) ? strs(x.lastCopy) : d.lastCopy, true),
    never: {
      // `locked` was a switch, then fixed, and is a switch
      // again: a document without it keeps locked champions out, as it did.
      locked: bool(never.locked, d.never.locked),
      inTeam: bool(never.inTeam, d.never.inTeam),
      guardian: bool(never.guardian, d.never.guardian),
      gear: bool(never.gear, d.never.gear),
      masteries: bool(never.masteries, d.never.masteries),
      ascended: bool(never.ascended, d.never.ascended),
      collection: bool(never.collection, d.never.collection),
      vault: bool(never.vault, d.never.vault),
      reserve: bool(never.reserve, d.never.reserve),
      bookedSkills: bool(never.bookedSkills, d.never.bookedSkills),
      empowered: bool(never.empowered, d.never.empowered),
      fusion: bool(never.fusion, d.never.fusion),
    },
    ignoredFusions: Array.isArray(x.ignoredFusions)
      ? x.ignoredFusions.filter((n): n is number => Number.isInteger(n))
      : d.ignoredFusions,
    chickens: {
      keep: Object.fromEntries(
        // null is "keep all", a stored value of its own.
        CHICKEN_RANKS.map((r) => [
          r,
          keepChickens[r] === undefined
            ? d.chickens.keep[r]
            : keepChickens[r] === null
              ? null
              : countOr(keepChickens[r], 0),
        ]),
      ) as FoodSettings["chickens"]["keep"],
      first: bool(chickens.first, d.chickens.first),
    },
    xpWasteMax: countOr(x.xpWasteMax, d.xpWasteMax),
    brews: {
      keep: brewKeepOf(rec(rec(x.brews).keep)),
      barrels: keepOrAll(rec(x.brews).barrels),
      barrelFrom: clampBarrelFrom(countOr(rec(x.brews).barrelFrom, d.brews.barrelFrom)),
    },
  };
}

/** A count that always stays; null (all) where none is stored. */
const keepOrAll = (v: unknown): number | null => count(v) ?? null;

/** One count per brew affinity the game knows; all where none is stored. */
function brewKeepOf(stored: Rec): Record<string, number | null> {
  return Object.fromEntries(
    Object.keys(gameSurface.leveling.brewItems).map((a) => [a, keepOrAll(stored[a])]),
  );
}

/** The farm runs, newest first. */
export type FarmRuns = { list: FarmRunRecord[] };

/** The runs History keeps at `now`: none older than the setting's days
 *  (`recorder.farm_history_keep_days`). */
export const keptRuns = (
  list: readonly FarmRunRecord[],
  now: number,
  days: number | undefined,
): FarmRunRecord[] => {
  const from = now - (days ?? DEFAULT_FARM_HISTORY_KEEP_DAYS) * DAY_MS;
  return list.filter((r) => r.endedMs >= from);
};

/** The stored runs with `record` in front; written again, a run is there once. */
export const runsWith = (
  list: readonly FarmRunRecord[],
  record: FarmRunRecord,
  days: number | undefined,
): FarmRunRecord[] =>
  keptRuns([record, ...list.filter((r) => r.id !== record.id)], record.endedMs, days);

function decodeThen(v: unknown): ChampThen | null {
  const x = rec(v);
  const [id, typeId, grade, level] = [x.id, x.typeId, x.grade, x.level].map(count);
  return id == null || typeId == null || grade == null || level == null
    ? null
    : { id, typeId, grade, level };
}

/** A gear pass said one line per action; it says one line per
 *  battle now (`gearBattle`), each piece marked with what happened to it. An
 *  old line becomes a battle line of its one action. */
const GEAR_LINE_BEFORE: Partial<Record<string, GearDid>> = {
  gearDropped: "dropped",
  gearUpgraded: "upgraded",
  gearSold: "sold",
};

function decodePieceThen(v: unknown, was?: GearDid): PieceThen | null {
  const x = rec(v);
  const out: Partial<PieceThen> = {};
  for (const k of PIECE_THEN_KEYS) {
    const n = count(x[k]);
    if (n == null) return null;
    out[k] = n;
  }
  const did = was
    ? [was]
    : arr(x.did).filter((d): d is GearDid => GEAR_DIDS.includes(d as GearDid));
  return did.length ? { ...(out as PieceThen), did } : (out as PieceThen);
}

function decodeLine(v: unknown): FarmLine | null {
  const x = rec(v);
  const atMs = count(x.atMs);
  const was = GEAR_LINE_BEFORE[str(x.k)];
  const k = was ? "gearBattle" : x.k;
  if (atMs == null || !FARM_LINE_KINDS.includes(k as FarmLineKind)) return null;
  const n = (k: string) => count(x[k]) ?? undefined;
  const text = (k: string) => str(x[k]) || undefined;
  const ends = oneOf(x.ending, FARM_RUN_ENDINGS, "failed");
  return {
    atMs,
    k: k as FarmLineKind,
    farm: n("farm"),
    rule: decodeStop(x.rule) ?? undefined,
    short: SHORT_WHYS.includes(x.short as ShortWhy) ? (x.short as ShortWhy) : undefined,
    out: Array.isArray(x.out) ? heroIds(x.out) : undefined,
    in: Array.isArray(x.in) ? heroIds(x.in) : undefined,
    hero: n("hero"),
    stageId: n("stageId"),
    who: Array.isArray(x.who) ? x.who.flatMap((c) => decodeThen(c) ?? []) : undefined,
    grade: n("grade"),
    count: n("count"),
    sold: n("sold"),
    pieces: Array.isArray(x.pieces)
      ? x.pieces.flatMap((p) => decodePieceThen(p, was) ?? [])
      : undefined,
    gems: n("gems"),
    affinity: text("affinity"),
    ending: x.ending == null ? undefined : ends,
    why: FARM_RUN_WHYS.includes(x.why as FarmRunWhy)
      ? (x.why as FarmRunWhy)
      : x.why === null
        ? null
        : undefined,
    detail: text("detail"),
    outOf: decodeOutOf(x.outOf),
  };
}

function decodeOutOf(v: unknown): FarmLine["outOf"] {
  const x = rec(v);
  const resource = str(x.resource);
  const need = count(x.need);
  const have = count(x.have);
  return resource && need != null && have != null ? { resource, need, have } : undefined;
}

function decodeSpent(v: unknown): SpentEntry | null {
  const x = rec(v);
  const hero = decodeThen(x.hero);
  if (!hero) return null;
  const base = { hero, silver: countOr(x.silver, 0) };
  const food = arr(x.food).flatMap((f) => decodeThen(f) ?? []);
  switch (x.k) {
    case "rankUp":
      return {
        ...base,
        k: "rankUp",
        toGrade: countOr(x.toGrade, hero.grade + 1),
        food,
        chickens: countOr(x.chickens, 0),
      };
    case "fed":
      return { ...base, k: "fed", food };
    case "brewed":
      return {
        ...base,
        k: "brewed",
        affinity: str(x.affinity) || null,
        count: countOr(x.count, 0),
      };
    default:
      return null;
  }
}

function decodeRunFarm(v: unknown): FarmRunFarm | null {
  const x = rec(v);
  if (typeof x.farmId !== "string" || !x.farmId) return null;
  const end = oneOf(x.end, FARM_ENDS, "notReached");
  const gear = rec(x.gear);
  const refill = rec(x.refill);
  return {
    farmId: x.farmId,
    name: str(x.name),
    battles: countOr(x.battles, 0),
    won: countOr(x.won, 0),
    energy: countOr(x.energy, 0),
    end,
    rule: end === "rule" ? decodeStop(x.rule) : null,
    short: SHORT_WHYS.includes(x.short as ShortWhy) ? (x.short as ShortWhy) : null,
    missing: arr(x.missing).flatMap((m) => {
      const y = rec(m);
      const grade = count(y.grade);
      const n = count(y.count);
      return grade == null || n == null ? [] : [{ grade, count: n }];
    }),
    // Older records have none: their `usedUp` was always empty.
    spent: arr(x.spent).flatMap((s) => decodeSpent(s) ?? []),
    rankUpsWaiting: countOr(x.rankUpsWaiting, 0),
    // Older records have none: nothing was touched then.
    gear: {
      upgraded: countOr(gear.upgraded, 0),
      sold: countOr(gear.sold, 0),
      silverSpent: countOr(gear.silverSpent, 0),
      silverEarned: countOr(gear.silverEarned, 0),
    },
    // Records from before the run could take energy have none.
    refill: {
      flasks: countOr(refill.flasks, 0),
      packs: countOr(refill.packs, 0),
      gems: countOr(refill.gems, 0),
      energy: countOr(refill.energy, 0),
    },
    // Older records have none.
    scrolls: arr(x.scrolls).flatMap((s) => {
      const hero = decodeThen(rec(s).hero);
      const got = Object.entries(rec(rec(s).got)).flatMap(([kind, v]) => {
        const n = count(v);
        return n ? [[kind, n] as const] : [];
      });
      return hero && got.length ? [{ hero, got: Object.fromEntries(got) }] : [];
    }),
    // Older records have none.
    refs: arr(x.refs).flatMap((v) => {
      const y = rec(v);
      const stage = count(y.stage);
      const wins = count(y.wins);
      const points = typeof y.points === "number" && Number.isFinite(y.points) ? y.points : null;
      return stage == null || !wins || points == null || typeof y.rule !== "string"
        ? []
        : [{ stage, team: heroIds(y.team), gear: str(y.gear), rule: y.rule, wins, points }];
    }),
  };
}

/** Every reference battle the kept runs hold (`refBattles.ts`). */
export const pastRefs = (runs: FarmRuns | null): RefBattles[] =>
  runs?.list.flatMap((r) => r.farms.flatMap((f) => f.refs)) ?? [];

/** The account's farm runs as stored NOW. A failed read rejects. */
export async function farmRunsLoad(accountId: string): Promise<FarmRuns> {
  return decodeFarmRuns(await loadStored({ account: accountId }, FARM_RUNS_FAMILY));
}

/** THE loader of the farm runs: a record without an id, a start or an end
 *  is dropped; nothing stored is no runs. */
export function decodeFarmRuns(raw: unknown): FarmRuns {
  const list = arr(rec(raw).list).flatMap((v): FarmRunRecord[] => {
    const x = rec(v);
    const startedMs = count(x.startedMs);
    const endedMs = count(x.endedMs);
    if (typeof x.id !== "string" || !x.id || startedMs == null || endedMs == null) return [];
    return [
      {
        id: x.id,
        startedMs,
        endedMs,
        ending: oneOf(x.ending, FARM_RUN_ENDINGS, "failed"),
        why: FARM_RUN_WHYS.includes(x.why as FarmRunWhy) ? (x.why as FarmRunWhy) : null,
        farms: arr(x.farms).flatMap((f) => decodeRunFarm(f) ?? []),
        silver: { start: count(rec(x.silver).start), end: count(rec(x.silver).end) },
        // Older records have neither: null, not "nothing".
        items: Array.isArray(x.items)
          ? x.items.flatMap((i) => {
              const item = str(rec(i).item);
              const n = count(rec(i).count);
              return item && n ? [{ item, count: n }] : [];
            })
          : null,
        champions: Array.isArray(x.champions)
          ? x.champions.flatMap((c) => decodeThen(c) ?? [])
          : null,
        // Older records have no team: null, not "nobody played".
        team: Array.isArray(x.team) ? x.team.flatMap((c) => decodeThen(c) ?? []) : null,
        // Older records have none: null, not "nothing happened".
        log: Array.isArray(x.log) ? x.log.flatMap((l) => decodeLine(l) ?? []) : null,
      },
    ];
  });
  return { list };
}

// ── Load, save, and the pages' read ───────────────────────────────────────

/** Moves on every save, so a page showing a document re-reads what an agent
 *  tool (or another page) saved. */
let epoch = 0;
const wakes = new Set<() => void>();
const onSaved = (wake: () => void) => {
  wakes.add(wake);
  return () => void wakes.delete(wake);
};
const saved = () => {
  epoch += 1;
  for (const wake of wakes) wake();
};

/** The account's farms as stored NOW. A failed read rejects. */
export async function farmsLoad(accountId: string): Promise<Farms> {
  return decodeFarms(await loadFarms({ account: accountId }));
}

/** A masteries farm in the shape from before its list of champions. One stored
 *  at the Minotaur with another fill reads as one too (`fitToPlace`). */
const lacksScrollList = (raw: unknown): boolean => {
  const farm = rec(rec(raw).farm);
  return (
    farm.scrollsFor === undefined &&
    (rec(farm.team).fill === "masteries" || decodeFarm(farm)?.team.fill === "masteries")
  );
};

/** A farms document whose masteries farm names no list gets everyone who lacks
 *  masteries; any other comes back as it is. */
export const withScrollList = (raw: unknown, data: AccountData): unknown =>
  lacksScrollList(raw)
    ? {
        ...rec(raw),
        farm: { ...rec(rec(raw).farm), scrollsFor: allLacking(data).map((c) => c.id) },
      }
    : raw;

/** The stored farms, brought to the live shape where that takes the account.
 *  A masteries farm swapped in everyone who lacked masteries; it
 *  swaps in the champions picked for it now. One stored before gets all of
 *  them as its list, once. */
async function loadFarms(owner: { account: string }): Promise<unknown> {
  const raw = await loadStored(owner, FARMS_FAMILY);
  if (!lacksScrollList(raw)) return raw;
  const data = await storedAccount(owner.account);
  if (!data) return raw;
  const next = withScrollList(raw, data);
  // A write that fails must not read as "no farm": the next load tries again.
  await saveStored(owner, FARMS_FAMILY, next).catch(() => {});
  return next;
}

/** Saves the account's farms whole, and tells every reader. */
export async function farmsSave(accountId: string, doc: Farms): Promise<void> {
  await saveStored({ account: accountId }, FARMS_FAMILY, doc);
  saved();
}

/** Takes the picks the events' points have reached out of the STORED farms
 *  (`dropReached`). A run under way keeps the rules it started with: it holds
 *  its own copy. Never rejects: a best-effort tidy-up, and a failed read or
 *  write loses nothing — the next events read drops the same picks again. */
export async function farmsDropReached(
  accountId: string,
  events: readonly Pick<GameEvent, "id" | "points">[],
): Promise<void> {
  try {
    const doc = await farmsLoad(accountId);
    const eventGoals = dropReached(doc.run.eventGoals, events);
    if (eventGoals !== doc.run.eventGoals)
      await farmsSave(accountId, { ...doc, run: { ...doc.run, eventGoals } });
  } catch {
    // Tidy-up only; see above.
  }
}

/** The account's food settings as stored NOW. A failed read rejects. */
export async function foodSettingsLoad(accountId: string): Promise<FoodSettings> {
  return decodeFoodSettings(await loadStored({ account: accountId }, FOOD_SETTINGS_FAMILY));
}

/** Saves the account's food settings whole, and tells every reader. */
export async function foodSettingsSave(accountId: string, doc: FoodSettings): Promise<void> {
  await saveStored({ account: accountId }, FOOD_SETTINGS_FAMILY, doc);
  saved();
}

/** The account's farms as a page shows them, and their save. Null until
 *  the first read lands. */
export function useFarms(accountId: string | null): [Farms | null, (next: Farms) => void] {
  const v = useSyncExternalStore(onSaved, () => epoch);
  return useStoredFamily(accountId, FARMS_FAMILY, decodeFarms, v, loadFarms);
}

/** The account's food settings as a page shows them, and their save. */
export function useFoodSettings(
  accountId: string | null,
): [FoodSettings | null, (next: FoodSettings) => void] {
  const v = useSyncExternalStore(onSaved, () => epoch);
  return useStoredFamily(accountId, FOOD_SETTINGS_FAMILY, decodeFoodSettings, v);
}

/** Adds one run's record and its new gear in front of the stored ones, drops
 *  the runs older than `keepDays` with their gear, and tells every reader. A
 *  run written again replaces itself (`runsWith`). */
export async function farmRunAdd(
  accountId: string,
  record: FarmRunRecord,
  gear: readonly GearLogItem[],
  keepDays: number | undefined,
): Promise<void> {
  const owner = { account: accountId };
  const now = decodeFarmRuns(await loadStored(owner, FARM_RUNS_FAMILY));
  const doc: FarmRuns = { list: runsWith(now.list, record, keepDays) };
  await saveStored(owner, FARM_RUNS_FAMILY, doc);
  // ponytail: the gear of every kept run is one document, rewritten per run;
  // a row per run if that ever shows up as slow.
  const held = await farmGearLoad(accountId);
  const kept = new Set(doc.list.map((r) => r.id));
  const runs = [
    ...(gear.length ? [{ run: record.id, items: [...gear] }] : []),
    ...held.runs.filter((r) => r.run !== record.id && kept.has(r.run)),
  ];
  if (gear.length || runs.length !== held.runs.length)
    await saveStored(owner, FARM_GEAR_FAMILY, encodeFarmGear({ runs }));
  saved();
}

/** Removes one run and its gear from the history, and tells every reader.
 *  False when no such run is stored. */
export async function farmRunRemove(accountId: string, id: string): Promise<boolean> {
  const owner = { account: accountId };
  const { list } = decodeFarmRuns(await loadStored(owner, FARM_RUNS_FAMILY));
  if (!list.some((r) => r.id === id)) return false;
  const doc: FarmRuns = { list: list.filter((r) => r.id !== id) };
  await saveStored(owner, FARM_RUNS_FAMILY, doc);
  const held = await farmGearLoad(accountId);
  const runs = held.runs.filter((r) => r.run !== id);
  if (runs.length !== held.runs.length)
    await saveStored(owner, FARM_GEAR_FAMILY, encodeFarmGear({ runs }));
  saved();
  return true;
}

/** The gear of the account's kept runs as stored NOW. */
export async function farmGearLoad(accountId: string): Promise<FarmGear> {
  return decodeFarmGear(await loadStored({ account: accountId }, FARM_GEAR_FAMILY));
}

/** The gear the account's farm runs brought in, as the Runs tab shows it. */
export function useFarmGear(accountId: string | null): FarmGear | null {
  const v = useSyncExternalStore(onSaved, () => epoch);
  return useStoredFamily(accountId, FARM_GEAR_FAMILY, decodeFarmGear, v)[0];
}

/** The account's farm runs as the Runs tab shows them. */
export function useFarmRuns(accountId: string | null): FarmRuns | null {
  const v = useSyncExternalStore(onSaved, () => epoch);
  return useStoredFamily(accountId, FARM_RUNS_FAMILY, decodeFarmRuns, v)[0];
}

/** Who may be food now (`foodIds`) and who is a faction guardian, for a
 *  screen outside the Farm page (the Champions screen's filters): it
 *  reads the farms, the food settings and the game's fusions and guardians.
 *  Undefined until they land; with no game, no fusion keeps anyone. */
export function useFoodIds(
  data: AccountData | null,
  heroOf: (typeId: number) => HeroRow | undefined,
): { food?: Set<HeroId>; guardians?: Set<HeroId> } {
  const accountId = data?.accountId ?? null;
  const [farms] = useFarms(accountId);
  const [food] = useFoodSettings(accountId);
  // `read` false: the game did not answer, so nobody is known a guardian.
  const [game, setGame] = useKeyedResult<{
    fusions: FusionRecipe[];
    guardians: HeroId[];
    read: boolean;
  }>();
  useEffect(() => {
    if (!accountId) return;
    let alive = true;
    void api.levelingNow([]).then(
      (r) => alive && setGame(accountId, { ...r, read: true }),
      () => alive && setGame(accountId, { fusions: [], guardians: [], read: false }),
    );
    return () => {
      alive = false;
    };
  }, [accountId, setGame]);
  const read = accountId ? game(accountId) : null;
  return useMemo(
    () => ({
      food:
        data && farms && food && read
          ? foodIds(data, heroOf, food, farms.farm ? [farms.farm] : [], read)
          : undefined,
      guardians: read?.read ? new Set(read.guardians) : undefined,
    }),
    [data, heroOf, farms, food, read],
  );
}
