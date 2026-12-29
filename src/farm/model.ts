/**
 * The Farm page's data model — the ONE definition every farm module, the
 * store loader and the page share. How it is used: `docs/farm-spec.md`
 * ("The model"). Planner outputs (`Bill` …) live in `plan.ts`; they are
 * computed, never stored.
 */
import type { FightPlace } from "../api";
import type { PrePlay } from "../plans";
import gameSurface, { type GameSurface } from "../gameSurface";
import { ascensionOf } from "../heroKind";
import type { UiPiece } from "../optimizer/model";

export type HeroId = number;

/** The ranks a champion can be food at. ★6 is never rank-up food: there is
 *  no rank above it. It can be XP food. */
export type FoodRank = 1 | 2 | 3 | 4 | 5 | 6;
/** The ranks a chicken item exists for — there is no ★1 chicken. */
export type ChickenRank = 2 | 3 | 4 | 5;

export type StopRule =
  /** Events AND tournaments: both are GlobalEvents, one rule. The points come
   *  from the milestone, read live. */
  | { kind: "eventPoints"; eventId: number; milestone: number }
  /** The points a user picked on the Events / Tournaments card — a
   *  milestone's, or any number. Added by the run (`farmStops`), never
   *  stored on a farm. */
  | { kind: "eventTarget"; eventId: number; points: number }
  /** On while the farm has goals. */
  | { kind: "goalsMet" }
  | { kind: "battles"; count: number }
  | { kind: "minutes"; count: number }
  | { kind: "lossesInRow"; count: number }
  /** Battles in a row that brought no point of the events the farm stops at
   *  (`noPointsNext`); nothing to count without such an event. */
  | { kind: "noPointsInRow"; count: number }
  /** Silver GAINED since the farm started, counted from what the account
   *  held then. */
  | { kind: "silverGained"; count: number }
  /** Drops (potions, oils, extracts, chaos items) GAINED since the farm
   *  started, by the game's id: met
   *  once EVERY one listed has its number. Only what the place drops
   *  (`potions.ts`). */
  | { kind: "potionsGained"; counts: Record<string, number> }
  /** Food places, no goals: nobody left to level. */
  | { kind: "allMaxLevel" };

/** Whether one of the stop rules is of this kind. */
export const hasStop = (stop: readonly StopRule[], kind: StopRule["kind"]): boolean =>
  stop.some((s) => s.kind === kind);
/** The stop rules without those of this kind. */
export const withoutStop = (stop: readonly StopRule[], kind: StopRule["kind"]): StopRule[] =>
  stop.filter((s) => s.kind !== kind);

/** What a farm puts in the places its own champions leave empty: food to
 *  level, only the food its leveling goals' rank-ups need (`goalFood`), ★6
 *  champions still short of masteries (a Minotaur farm: its scrolls go to
 *  the champions who play), or nobody. */
export type FarmFill = "food" | "goalFood" | "masteries" | "none";
/** How a farm plays each battle: the game's auto, or the app's Best move. */
export type FarmWay = "auto" | "best";
export const FARM_FILLS: readonly FarmFill[] = ["food", "goalFood", "masteries", "none"];

export type LevelingGoal =
  | {
      kind: "champion";
      heroId: HeroId;
      grade: number;
      level: number;
      /** The ascension the app ascends her to once her rank allows it;
       *  null: none (the default). */
      ascension: number | null;
    }
  | { kind: "stock"; grade: number; count: number };

/** The account's one farm (stored): a place, its team, its goals and when
 *  it stops. Named by its place. */
export interface Farm {
  id: string;
  place: FightPlace;
  team: {
    /** A saved team, or hand-picked members (the farmers). */
    teamId?: string;
    members: HeroId[];
    /** What the places the farmers leave empty take. Food: the goals first,
     *  then food up to its rank's "level it to". Goal food: the goals and
     *  only the food their rank-ups need. */
    fill: FarmFill;
  };
  /** Optional; goal champions take the empty places first. */
  goals: LevelingGoal[];
  /** Whom a masteries farm swaps in, in this order, each until they have
   *  every scroll. Kept while the farm fills its
   *  places another way. */
  scrollsFor: HeroId[];
  /** Each battle is a Super Raid: double the energy, double the loot, XP
   *  and event points, one battle's time (`raidFactor`). */
  superRaid: boolean;
  /** How each battle is played: the game's auto, or the app's Best move.
   *  Missing = auto. */
  way?: FarmWay;
  /** Pre-play before each battle: Off or On; a farm
   *  has no battle plan, so "Find better skill casts" is never played.
   *  Missing = off. */
  prePlay?: PrePlay;
  /** Plays the stage and the champions the game has open at the start;
   *  `place` and `team` keep what was set up here. */
  fromGame?: boolean;
  /** With `fromGame`: who keeps their slot when others are swapped in, by
   *  hero id. One not listed stays at the top level, at the Minotaur only
   *  without scrolls to win; somebody always does there (`gameFarm`). */
  stays?: Record<string, boolean>;
  /** With `fromGame` at the Minotaur: the game's team who came for scrolls
   *  (`gameFarm`). They play ahead of `scrollsFor` and leave once they have
   *  every scroll. Worked out on each read, never stored. */
  guests?: HeroId[];
  /** The first one met ends the farm. */
  stop: StopRule[];
}

export interface FoodRankRule {
  /** Rank-up food · XP food (fed whole) · not food. */
  use: "rankUp" | "xp" | "none";
  /** null = don't level. The one being ranked up always goes to max. */
  levelTo: number | null;
  /** Rank up what the food of this rank makes whole: every group of a base
   *  and its materials, once the floor below is kept. Rank-up food only. */
  rankUp: boolean;
  /** Food champions of this rank that always stay: nothing eats or ranks
   *  up the last `keep` of them. */
  keep: number;
}

/** Stored once per account. */
export interface FoodSettings {
  byRank: Record<FoodRank, FoodRankRule>;
  rarities: string[];
  /** A ticked switch keeps every champion it names. */
  never: {
    /** The game's own padlock. Off, the run unlocks the champion right before
     *  it uses her up (the game refuses locked material). */
    locked: boolean;
    /** In one of the app's named teams. */
    inTeam: boolean;
    /** Placed in a faction guardian slot the game has not finished. */
    guardian: boolean;
    /** Wears gear: off, the rank-up puts it back in the storage first. */
    gear: boolean;
    masteries: boolean;
    /** Ascended with potions (ascension above 0). */
    ascended: boolean;
    /** Where she is kept: the Collection, the Vault, the Reserve Vault. */
    collection: boolean;
    vault: boolean;
    reserve: boolean;
    bookedSkills: boolean;
    empowered: boolean;
    /** A champion some fusion recipe eats (by champion, every copy). */
    fusion: boolean;
  };
  /** The rarities whose last copy is never food: of each such champion,
   *  the best copy stays (`bestCopies`). */
  lastCopy: string[];
  /** The fusions the fusion rule ignores, by the hero type id they make. */
  ignoredFusions: number[];
  /** ITEMS, ★2–★5; Feast is never used by a farm in v1. Per rank, the
   *  chickens that always stay after a run; null = all of them (none used). */
  chickens: { keep: Record<ChickenRank, number | null>; first: boolean };
  /** XP food: the most XP one feed may waste, in percent of what the
   *  champion still needs. XP past her rank's max level is lost
   *  (docs/reference/data/leveling.md, section 2); a feed that would waste
   *  more takes lower-rank food instead. ★1 food never counts: it is free. */
  xpWasteMax: number;
  /** What always stays of the leveling items: brews per affinity (the
   *  game's word) and XP Barrels; null = all of them (none used).
   *  `barrelFrom`: a barrel only fills a rank whose top level is at least
   *  this (60: ★6 only). */
  brews: {
    keep: Record<string, number | null>;
    barrels: number | null;
    barrelFrom: number;
  };
}

/** The run's own settings, on the Farms tab (stored with the farms). */
export interface FarmRun {
  /** The most energy the run spends; null: no limit. */
  energy: number | null;
  /** What the run may take when a battle cannot be paid (`energy.ts`): so
   *  many flasks of the inbox, its packs, and so many gems for the whole run,
   *  spent once the inbox has no energy left that it may take. Null: no limit. */
  refill: { flasks: number | null; packs: boolean; gems: number | null };
  /** "Gear handling while farming", after every battle; run-wide: drops are not per farm. */
  gear: {
    /** `bySellfile`: only what the sellfile keeps, asked at each check on the
     *  way; off, every new piece goes to the level. */
    upgrade: { on: boolean; to: UpgradeLevel; bySellfile: boolean };
    sell: { on: boolean; order: "upgradeThenSell" | "sellThenUpgrade" };
  };
  /** The points picked per event on the Events / Tournaments card (a
   *  milestone's, or a number of the user's). Every farm of a
   *  run that scores in a running event stops there too (`farmStops`). */
  eventGoals: { eventId: number; points: number }[];
  /** When the run uses the brew plan: never, or whenever it saves energy —
   *  brews of the champion's own affinity only, or of any affinity. */
  brews: { use: BrewUse };
  /** A champion that is not on the account at the start and passes the food
   *  filters may be used up in the run; off: only those the confirm showed. */
  newFood: boolean;
  /** The endings that shut the PC down once the run is over; empty = never.
   *  Stop and Finish (`you`) never do. */
  shutdownOn: FarmShutdownEnd[];
  /** Where Windows refuses that shutdown because it is locked: by force,
   *  which closes every program and loses unsaved work. */
  shutdownLocked: boolean;
  /** A battle may play a cheaper stage of the same place where it does all
   *  the stop rules count the same (`stepDown.ts`); off: always the farm's stage. */
  stepDown: boolean;
}

/** The endings the Run settings card's shut-down setting can name: the switch is
 *  `done` and `limit` (the farm ended as set), the tick adds `failed`. */
export const FARM_SHUTDOWN_SWITCH = ["done", "limit"] as const;
export const FARM_SHUTDOWN_TICK = "failed";
export const FARM_SHUTDOWN_ENDS = [...FARM_SHUTDOWN_SWITCH, FARM_SHUTDOWN_TICK] as const;
export type FarmShutdownEnd = (typeof FARM_SHUTDOWN_ENDS)[number];

/** The levels new gear can go to. */
export const UPGRADE_LEVELS = [4, 8, 12, 16] as const;
export type UpgradeLevel = (typeof UPGRADE_LEVELS)[number];

/** The run's brews: none, own affinity only, any affinity. */
export type BrewUse = "off" | "own" | "any";

const HERO_TYPE = gameSurface.staticData.heroType;
/** A rank caps the level at its share of the top one (SSOT `_maxProgressComment`). */
export const maxLevelFor = (grade: number): number =>
  (grade * HERO_TYPE.maxLevel) / HERO_TYPE.maxGrade;

/** The Minotaur's region key (SSOT `navigation.dungeonRegions`). */
const MINOTAUR = "minotaur" satisfies keyof GameSurface["navigation"]["dungeonRegions"];
export const atMinotaur = (place: Farm["place"]): boolean =>
  place.t === "dungeon" && place.region === MINOTAUR;

/** The losses in a row a new farm ends after. */
export const NEW_FARM_LOSSES = 2;
/** Battles in a row without an event point that end a new farm. */
export const NEW_FARM_NO_POINTS = 3;

/** The top rank: no rank-up above it. */
export const TOP_RANK: number = HERO_TYPE.maxGrade;
/** `barrelFrom`'s range: a rank's top level, ★1's to the top rank's; the
 *  default is the top. */
export const BARREL_FROM = { min: maxLevelFor(1), max: maxLevelFor(TOP_RANK) } as const;
export const clampBarrelFrom = (n: number): number =>
  Math.min(BARREL_FROM.max, Math.max(BARREL_FROM.min, n));
/** The lowest rank a champion ascends at. */
export const ASCEND_FROM: number = HERO_TYPE.ascendFromGrade;
/** The highest ascension a rank allows: as far as the rank, none below
 *  `ASCEND_FROM`. */
export const ascensionCap = (grade: number): number => (grade >= ASCEND_FROM ? grade : 0);
export const FOOD_RANKS: readonly FoodRank[] = [1, 2, 3, 4, 5, 6];
export const CHICKEN_RANKS: readonly ChickenRank[] = [2, 3, 4, 5];
export const isChickenRank = (g: number): g is ChickenRank =>
  (CHICKEN_RANKS as readonly number[]).includes(g);
/** No chicken of any rank: a fresh tally to count into. */
export const noChickens = (): Record<ChickenRank, number> => ({ 2: 0, 3: 0, 4: 0, 5: 0 });

/** The champions the goals name. */
export const goalHeroIds = (goals: readonly LevelingGoal[]): HeroId[] =>
  goals.flatMap((g) => (g.kind === "champion" ? [g.heroId] : []));

/** A champion goal met by where she stands now: her rank and level, and her
 *  ascension when the goal asks for one, as far as the goal's rank allows. A level above the rank's top (the
 *  rank was lowered after it) means that top, as the planner reads it. */
export const goalMet = (
  c: { grade: number; level: number; typeId: number } | undefined,
  g: { grade: number; level: number; ascension?: number | null },
): boolean =>
  !!c &&
  ascensionOf(c.typeId) >= Math.min(g.ascension ?? 0, ascensionCap(Math.max(c.grade, g.grade))) &&
  (c.grade > g.grade ||
    (c.grade === g.grade && c.level >= Math.min(g.level, maxLevelFor(g.grade))));

// ── A run's record (stored, the Runs tab) ──────────────────────────────

/** The four endings every run shares (`docs/battle-runs.md`). */
export const FARM_RUN_ENDINGS = ["done", "you", "limit", "failed"] as const;
export type FarmRunEnding = (typeof FARM_RUN_ENDINGS)[number];

/** Why a run ended, where the ending alone does not say: the run's energy
 *  spent, the game out of what a battle costs, a farm lost too often in a
 *  row, too many battles in a row without an event point, a battle that
 *  broke, or events that did not read. */
export const FARM_RUN_WHYS = [
  "energy",
  "outOf",
  "lossStreak",
  "noPoints",
  "gameError",
  "noEvents",
] as const;
export type FarmRunWhy = (typeof FARM_RUN_WHYS)[number];

/** How one farm of a run ended: a stop rule met, short of food, the run
 *  ended while it played, or the run never reached it. */
export const FARM_ENDS = ["rule", "short", "run", "notReached"] as const;
export type FarmEnd = (typeof FARM_ENDS)[number];

/** Why a farm ran short: nobody left to level, a rank-up the app cannot do
 *  yet (the rank-up command), or the game's XP tables not read. */
export const SHORT_WHYS = [
  "noFood",
  "rankUpWaiting",
  "ascendWaiting",
  "noTables",
  "allMastered",
] as const;
export type ShortWhy = (typeof SHORT_WHYS)[number];

/** What a run did with the gear that dropped. */
export interface GearTally {
  /** Pieces that gained a level, and pieces sold. */
  upgraded: number;
  sold: number;
  silverSpent: number;
  silverEarned: number;
}

/** What a run took when its energy ran out: flasks and packs of the inbox,
 *  gems spent, and the energy all of it gave. */
export interface RefillTally {
  flasks: number;
  packs: number;
  gems: number;
  energy: number;
}

/** A champion as they were when the run used them: one used up is gone from
 *  the account, so their kind, rank and level are kept here. */
export interface ChampThen {
  id: HeroId;
  typeId: number;
  grade: number;
  level: number;
}

/** One thing a run spent on a champion (`hero`, as they were before it). */
export type SpentEntry = { hero: ChampThen; silver: number } & (
  | {
      k: "rankUp";
      toGrade: number;
      food: ChampThen[];
      /** Chickens of the champion's own rank. */
      chickens: number;
    }
  | { k: "fed"; food: ChampThen[] }
  /** `affinity` null: XP Barrels. */
  | { k: "brewed"; affinity: string | null; count: number }
);

/** The mastery scrolls one champion won, by the game's kind. */
export interface ScrollsWon {
  hero: ChampThen;
  got: Record<string, number>;
}

/** Every champion these entries used up. */
export const usedUpIn = (spent: readonly SpentEntry[]): ChampThen[] =>
  spent.flatMap((s) => (s.k === "brewed" ? [] : s.food));

/** One farm of a run, as it ended. */
export interface FarmRunFarm {
  farmId: string;
  name: string;
  battles: number;
  won: number;
  energy: number;
  end: FarmEnd;
  /** The stop rule met (`end` "rule"). */
  rule: StopRule | null;
  short: ShortWhy | null;
  /** What the farm's leveling goals still miss when it ended. */
  missing: { grade: number; count: number }[];
  /** What was used up and for whom, oldest first. */
  spent: SpentEntry[];
  /** Rank-ups that were ready and waited. */
  rankUpsWaiting: number;
  gear: GearTally;
  refill: RefillTally;
  /** At the Minotaur: who won scrolls. */
  scrolls: ScrollsWon[];
  /** What its wins scored under a turn rule, per team and gear
   *  (`refBattles.ts`). */
  refs: RefBattles[];
}

/** The normal wins (a Super Raid counts two) one team played at one stage
 *  under one turn rule, and the event points they brought. */
export interface RefBattles {
  stage: number;
  /** The champions, in id order. */
  team: HeroId[];
  /** The gear they wore (`gearOf`). */
  gear: string;
  /** The turn rule (`ruleOf`). */
  rule: string;
  wins: number;
  points: number;
}

/** So many of an item, a resource or a shard kind, by the game's id. */
export interface ItemCount {
  item: string;
  count: number;
}

export const FARM_LINE_KINDS = [
  "started",
  "farmStarted",
  "swap",
  "stage",
  "brewed",
  "brewWaiting",
  "fed",
  "feedWaiting",
  "rankedUp",
  "rankUpWaiting",
  "ascended",
  "ascendWaiting",
  "flask",
  "pack",
  "bought",
  "energyWaiting",
  "gear",
  "gearBattle",
  "gearWaiting",
  "farmEnded",
  "farmShort",
  "battleFailed",
  "battleOutOf",
  "ended",
  "shutdownRefused",
] as const;
export type FarmLineKind = (typeof FARM_LINE_KINDS)[number];

/** What one battle's gear pass did to a piece, in this order. */
export const GEAR_DIDS = ["dropped", "upgraded", "sold"] as const;
export type GearDid = (typeof GEAR_DIDS)[number];

/** A piece as a line of What happened drew it: what its icon needs, at the
 *  level it had then. A sold piece is gone from the account, so the line
 *  keeps it. `did`: what the battle's pass did to it (`gearBattle`), in
 *  `GEAR_DIDS` order; the last is its icon's mark. */
export const PIECE_THEN_KEYS = [
  "id",
  "set",
  "slot",
  "rank",
  "rarity",
  "level",
  "ascendLevel",
  "requiredFaction",
] as const;
export type PieceThen = Pick<UiPiece, (typeof PIECE_THEN_KEYS)[number]> & { did?: GearDid[] };

/** A piece as a line keeps it (`PieceThen`), marked with what was done to it.
 *  A key added to `PIECE_THEN_KEYS` fails here until it is copied too. */
export function pieceThen(p: Omit<PieceThen, "did">, did?: GearDid[]): PieceThen {
  const out: PieceThen = {
    id: p.id,
    set: p.set,
    slot: p.slot,
    rank: p.rank,
    rarity: p.rarity,
    level: p.level,
    ascendLevel: p.ascendLevel,
    requiredFaction: p.requiredFaction,
  };
  return did ? { ...out, did } : out;
}

/** One line of "What happened": a kind plus values, worded where it is
 *  drawn. Champions ride as ids, with who they were (`who`) so the line
 *  still names and shows one that is gone by then. */
export type FarmLine = {
  atMs: number;
  k: FarmLineKind;
  /** The farm the line is about (an index into the run's `list`). */
  farm?: number;
  rule?: StopRule;
  short?: ShortWhy;
  out?: HeroId[];
  in?: HeroId[];
  hero?: HeroId;
  /** The champions of `out`, `in` and `hero`, as they were when the line
   *  was said: one eaten a moment later keeps her name and face. */
  who?: ChampThen[];
  grade?: number;
  count?: number;
  /** New gear (a line from before `pieces`): `count` pieces upgraded, `sold`
   *  sold. Energy: `count` came. */
  sold?: number;
  /** The pieces a gear line is about: dropped, upgraded (at the level
   *  reached) or sold. `gearBattle`: every piece one battle's pass handled,
   *  each with what happened to it (`PieceThen.did`). */
  pieces?: PieceThen[];
  gems?: number;
  /** A brew's affinity, the game's own word; none: XP Barrels. */
  affinity?: string;
  ending?: FarmRunEnding;
  why?: FarmRunWhy | null;
  /** The stage the battles play from now on (`stage`). */
  stageId?: number;
  /** The battle run's own words for a failure — evidence, untranslated. */
  detail?: string;
  /** What the next battle lacked (`battleOutOf`), as the battle run's limit
   *  said it. */
  outOf?: { resource: string; need: number; have: number };
};

export interface FarmRunRecord {
  id: string;
  startedMs: number;
  endedMs: number;
  ending: FarmRunEnding;
  why: FarmRunWhy | null;
  /** The farm the run played: one entry. */
  farms: FarmRunFarm[];
  /** The silver held at the run's start and end; null when it did not read. */
  silver: { start: number | null; end: number | null };
  /** What the run brought in besides gear and silver (`gained.ts`). Null: not
   *  read, or a record from before it was kept. */
  items: ItemCount[] | null;
  champions: ChampThen[] | null;
  /** Every champion who played, at their last read rank and level, in the
   *  order they first played. Null: a record from before it was kept. */
  team: ChampThen[] | null;
  /** What the run said, oldest first (What happened). Null: a record from
   *  before it was kept. */
  log: FarmLine[] | null;
}

/** A Battles rule of 0: the run plays no battle and uses nobody up, it only
 *  uses the brews the plan has for now. */
export const isBrewsOnly = (rule: StopRule): boolean => rule.kind === "battles" && rule.count === 0;
export const brewsOnly = (farm: Pick<Farm, "stop">): boolean => farm.stop.some(isBrewsOnly);
