/**
 * The farm page's bridge from the account to the planner: ONE mapper from a
 * roster row to `FarmChamp`, the tables the planner needs, and a farm's
 * bill. Pure; the page, the confirm dialog and the agent tool `farm.plan`
 * all plan through `planFarm`.
 */
import type { FusionRecipe, HeroRow, LevelingNow, RankUpJob, RosterChamp } from "../api";
import { placeStageId, placeSwitches } from "../fightPlace";
import { fieldSize } from "../plans";
import gameSurface from "../gameSurface";
import type { I18nKey } from "../i18n";
import { masteryFillOf, rosterRowOf, type AccountData, type UiChampion } from "../optimizer/model";
import { foodContext, isFood, type FarmChamp } from "./food";
import {
  atMinotaur,
  brewsOnly,
  FOOD_RANKS,
  goalHeroIds,
  hasStop,
  maxLevelFor,
  TOP_RANK,
  type ChickenRank,
  type Farm,
  type FarmRun,
  type FoodRank,
  type FoodSettings,
  type HeroId,
  type RefBattles,
  noChickens,
} from "./model";
import {
  brewAdvice,
  brewAdviceAll,
  feedAdvice,
  planLeveling,
  type Bill,
  type BrewRow,
  type FeedRow,
  type LevelPoints,
  type LevelTables,
} from "./plan";
import { heroFactsOf, placeWhere, type FarmPointsInput } from "./points";
import { gearDropsAt } from "./potions";
import { gearOf, refPerWin, ruleOf, teamOf } from "./refBattles";

/** What the roster row does not carry: gear, the app's teams, her mark. */
export interface FarmChampExtra {
  hasGear: boolean;
  hasRelic: boolean;
  inTeam: boolean;
  mark: FarmChamp["mark"];
}

/** THE mapper: one roster row as the planner sees it. */
export function toFarmChamp(row: RosterChamp, extra: FarmChampExtra): FarmChamp {
  return {
    id: row.id,
    typeId: row.typeId,
    baseId: row.baseId,
    grade: row.grade,
    level: row.level,
    xp: row.xp,
    masteries: row.masteries,
    bookedSkills: row.bookedSkills,
    rarity: row.rarity ?? "",
    affinity: row.affinity ?? "",
    locked: row.locked,
    ascended: row.ascension > 0,
    place: row.inStorage ? "vault" : row.inReserve ? "reserve" : "collection",
    hasGear: extra.hasGear,
    hasRelic: extra.hasRelic,
    inTeam: extra.inTeam,
    empowered: row.empower > 0,
    mark: extra.mark,
  };
}

/** Every champion in one of the app's NAMED teams. */
export function inAppTeams(data: AccountData): Set<HeroId> {
  const ids = new Set<HeroId>();
  for (const team of Object.values(data.teams.teams)) {
    if (team.unnamed) continue;
    for (const id of team.order) ids.add(id);
  }
  return ids;
}

/** The whole roster as the planner sees it. */
export function farmRoster(
  data: AccountData,
  heroOf: (typeId: number) => HeroRow | undefined,
): FarmChamp[] {
  const teams = inAppTeams(data);
  const { keep, food } = data.tags.marks;
  return data.champions.map((c: UiChampion) => {
    const tags = data.tags.champions[String(c.id)] ?? [];
    return toFarmChamp(rosterRowOf(c, heroOf), {
      hasGear: Object.values(c.equipped).some((id) => id > 0),
      hasRelic: c.relic != null,
      inTeam: teams.has(c.id),
      mark:
        keep != null && tags.includes(keep)
          ? "keep"
          : food != null && tags.includes(food)
            ? "food"
            : null,
    });
  });
}

/** Who the food settings let a run use up now, over every farm: no farm's
 *  own champions and no goal champion. The Food tab's look and the
 *  Champions screen's Food filter both ask here. With the game not read, the
 *  fusion and guardian rules keep nobody. */
export function foodIds(
  data: AccountData,
  heroOf: (typeId: number) => HeroRow | undefined,
  food: FoodSettings,
  farms: readonly Farm[],
  game: { fusions: readonly FusionRecipe[]; guardians: readonly HeroId[] },
): Set<HeroId> {
  const roster = farmRoster(data, heroOf);
  const ctx = foodContext(
    roster,
    food,
    farms.flatMap((f) => farmMembers(f, data, null)),
    farms.flatMap((f) => goalHeroIds(f.goals)),
    game,
  );
  return new Set(roster.filter((c) => isFood(c, food, ctx).ok).map((c) => c.id));
}

/** The XP boosts on now as one factor: the XP Boost and the forge pass's
 *  added (100 + 50 = ×2.5), as measured on a dungeon battle with both on
 *  (`leveling.md` §5).
 *  ponytail: the boost is counted for the whole plan, even past its end;
 *  split the plan at `endsAt` if a run ever outlasts one. */
export const xpBoostFactor = (now: LevelingNow): number =>
  1 + ((now.xpBoost?.power ?? 0) + (now.passXpBoost?.power ?? 0)) / 100;

/** How many battles one battle of the farm counts as: a Super Raid doubles
 *  its energy, loot, XP and event points. */
export const raidFactor = (farm: Farm): number =>
  farm.superRaid && placeSwitches(farm.place).superRaid ? gameSurface.price.superRaidFactor : 1;

/** One battle at the farm's stage: its XP, places and energy, a Super Raid's
 *  doubled; none while unread or for a place without a stage. */
export const farmStage = (farm: Farm, now: LevelingNow | null) => {
  const id = placeStageId(farm.place);
  const stage = id == null ? undefined : now?.stages.find((s) => s.stageId === id);
  const times = raidFactor(farm);
  return stage && { ...stage, heroXp: stage.heroXp * times, energy: stage.energy * times };
};

/** A normal battle's energy at the farm's stage; a Super Raid costs
 *  `raidFactor` times it. 0 while not read. */
export const normalEnergy = (farm: Farm, now: LevelingNow | null): number =>
  (farmStage(farm, now)?.energy ?? 0) / raidFactor(farm);

/** The game's XP, rank-up and silver tables for one farm's place, or null
 *  while the app cannot read them (no game, or a place without a stage):
 *  every count that needs them then shows as unavailable, never invented.
 *  One battle's XP per champion is the stage's team XP split over its places
 *  (`docs/reference/data/leveling.md` §8, measured in §5), times the
 *  XP boosts on now. */
export function levelTables(farm: Farm, now: LevelingNow | null): LevelTables | null {
  const stage = farmStage(farm, now);
  if (!now || !stage || stage.teamSize <= 0 || stage.heroXp <= 0) return null;
  return {
    xpPerLevel: now.xpPerLevel,
    rankMaterials: now.rankMaterials,
    rankSilver: now.rankSilver,
    xpPerBattle: Math.floor((stage.heroXp / stage.teamSize) * xpBoostFactor(now)),
    energyPerBattle: stage.energy,
    times: raidFactor(farm),
    rarityOrder: gameSurface.staticData.heroType.rarityOrder,
    fusions: now.fusions,
    guardians: now.guardians,
  };
}

/** How many champions the farm's stage takes: the stage's own count once
 *  the game is read (most campaign stages take 4, 1-1 takes 2), else the
 *  place's field. */
export function farmPlaces(farm: Farm, now: LevelingNow | null): number {
  const stage = farmStage(farm, now);
  return stage && stage.teamSize > 0 ? stage.teamSize : fieldSize(farm.place);
}

/** The farm's own champions: a saved team's fighters, or the hand-picked ones. */
export function farmMembers(farm: Farm, data: AccountData, now: LevelingNow | null): HeroId[] {
  const team = farm.team.teamId ? data.teams.teams[farm.team.teamId] : undefined;
  return team ? team.order.slice(0, farmPlaces(farm, now)) : farm.team.members;
}

/** The places the farm's own champions leave empty. */
const emptyPlaces = (farm: Farm, data: AccountData, now: LevelingNow | null): number =>
  Math.max(0, farmPlaces(farm, now) - farmMembers(farm, data, now).length);

/** Whether the farm swaps food in: all of it, or only what its goals need. */
const fillsFood = (farm: Farm): boolean =>
  farm.team.fill === "food" || farm.team.fill === "goalFood";

/** The places a farm levels food in: its empty places, while it fills them with food. */
export function foodPlaces(farm: Farm, data: AccountData, now: LevelingNow | null): number {
  return fillsFood(farm) ? emptyPlaces(farm, data, now) : 0;
}

/** The goal champions with levels still to gain, in the goals' order. None
 *  on a masteries farm. */
function goalsLeveling(farm: Farm, data: AccountData): HeroId[] {
  if (farm.team.fill === "masteries") return [];
  const byId = new Map(data.champions.map((c) => [c.id, c]));
  return farm.goals.flatMap((g) => {
    if (g.kind !== "champion") return [];
    const c = byId.get(g.heroId);
    const top = Math.min(g.level, maxLevelFor(g.grade));
    return c && (c.grade < g.grade || (c.grade === g.grade && c.level < top)) ? [c.id] : [];
  });
}

/** The goal champions who take a place in battle: those with levels still to
 *  gain who are not the farm's own, whatever "Swap in" says. */
export function goalSeats(farm: Farm, data: AccountData, now: LevelingNow | null): HeroId[] {
  const own = new Set(farmMembers(farm, data, now));
  return goalsLeveling(farm, data).filter((id) => !own.has(id));
}

/** The places a farm levels champions in: one per goal champion that still
 *  needs levels (her own place in the team, or one she takes), and the empty
 *  places while it fills them with food. A goal may take every place but
 *  one: the farm's first own champion always plays. */
export function levelPlaces(farm: Farm, data: AccountData, now: LevelingNow | null): number {
  const own = farmMembers(farm, data, now).length;
  const room = Math.max(0, farmPlaces(farm, now) - Math.min(1, own));
  const goals = goalsLeveling(farm, data).length;
  const seats = goalSeats(farm, data, now).length;
  return Math.max(Math.min(seats, room) + goals - seats, foodPlaces(farm, data, now));
}

/**
 * Who plays the next battle (step 4 of the cycle): the farm's own champions,
 * then `want` in its order (`levelOrder`: the goals' jobs first). A goal
 * champion takes a free place, else the farm's own step out from the last
 * one back, as few as needed. The first one always stays: the stage needs
 * someone who wins it. Food (`food`) takes only places the farm's own leave
 * free: nobody steps out for food.
 */
export function battleTeam(
  members: readonly HeroId[],
  want: readonly HeroId[],
  goals: ReadonlySet<HeroId>,
  size: number,
  food: boolean,
): HeroId[] {
  const seated = want
    .filter((id) => goals.has(id))
    .slice(0, Math.max(0, size - Math.min(1, members.length)));
  const stay = members.slice(0, Math.max(0, Math.min(members.length, size - seated.length)));
  const fed = food
    ? want
        .filter((id) => !goals.has(id))
        .slice(0, Math.max(0, size - members.length - seated.length))
    : [];
  const picked = new Set([...seated, ...fed]);
  return [...stay, ...want.filter((id) => picked.has(id))];
}

/** The farm as it plays: food needs a free place, and food for the goals
 *  needs a goal. Without either nobody is swapped in, leveled or used up, as
 *  with "Nobody" (a full team planned hundreds of food champions). */
export const asPlayed = (farm: Farm, data: AccountData, now: LevelingNow | null): Farm =>
  fillsFood(farm) &&
  (!emptyPlaces(farm, data, now) || (farm.team.fill === "goalFood" && !farm.goals.length))
    ? { ...farm, team: { ...farm.team, fill: "none" } }
    : farm;

/** Whether a farm with food slots goes on with its own champions once nobody
 *  is left to level: after potions, or without goals and with "nobody left to
 *  level" off. A farm with goals ends: more battles
 *  would not bring the food it is short of. */
export const playsOn = (farm: Farm): boolean =>
  hasStop(farm.stop, "potionsGained") || (!farm.goals.length && !hasStop(farm.stop, "allMaxLevel"));

/** Nobody: no champion's scrolls were read. */
const NONE: ReadonlySet<HeroId> = new Set();

/** A ★6 champion (the rank that reaches level 60) the Minotaur still helps:
 *  short of a mastery, and not in `scrolled` (`api.masteryScrolls`: every scroll
 *  won, the masteries only left to learn). */
export const lacksMasteries = (
  c: Pick<UiChampion, "id" | "grade" | "masteryIds">,
  scrolled: ReadonlySet<HeroId> = NONE,
): boolean => c.grade === TOP_RANK && masteryFillOf(c.masteryIds) !== "full" && !scrolled.has(c.id);

/** How many of these champions still lack masteries: what "nobody left"
 *  counts on a masteries farm. */
export const lackingMasteries = (
  ids: readonly HeroId[],
  data: AccountData,
  scrolled: ReadonlySet<HeroId> = NONE,
): number => data.champions.filter((c) => ids.includes(c.id) && lacksMasteries(c, scrolled)).length;

/** Every ★6 champion in the collection still short of masteries: the most
 *  learned first (the closest to done), then the lowest id. */
export const allLacking = (data: AccountData, scrolled: ReadonlySet<HeroId> = NONE): UiChampion[] =>
  data.champions
    .filter((c) => lacksMasteries(c, scrolled) && !c.inStorage && !c.inReserve)
    .sort((a, b) => b.masteryIds.length - a.masteryIds.length || a.id - b.id);

/** Whom a masteries farm swaps in, in order: the game's team who came for
 *  scrolls, then the picked champions. */
export const scrollQueue = (farm: Farm): HeroId[] => [
  ...new Set([...(farm.guests ?? []), ...farm.scrollsFor]),
];

/** Whose scrolls a masteries farm asks about: its own champions and, with a
 *  place left for them, the picked ones in the collection, as long as a
 *  mastery is missing. */
export const scrollIds = (farm: Farm, data: AccountData, now: LevelingNow | null): HeroId[] => {
  if (farm.team.fill !== "masteries") return [];
  const own = new Set(farmMembers(farm, data, now));
  const picked = new Set(emptyPlaces(farm, data, now) ? scrollQueue(farm) : []);
  return data.champions
    .filter(
      (c) =>
        lacksMasteries(c) && (own.has(c.id) || (picked.has(c.id) && !c.inStorage && !c.inReserve)),
    )
    .map((c) => c.id);
};

/** Who fills a masteries farm's empty places: `scrollQueue` in its order,
 *  those in the collection still short of a mastery and of scrolls,
 *  never one of the farm's own. */
export function masterySeekers(
  farm: Farm,
  data: AccountData,
  now: LevelingNow | null,
  scrolled: ReadonlySet<HeroId> = NONE,
): HeroId[] {
  if (farm.team.fill !== "masteries") return [];
  const own = new Set(farmMembers(farm, data, now));
  const lacking = new Set(allLacking(data, scrolled).map((c) => c.id));
  return scrollQueue(farm)
    .filter((id) => lacking.has(id) && !own.has(id))
    .slice(0, emptyPlaces(farm, data, now));
}

/** Why a masteries farm would end before its first battle: nobody plays, or
 *  its "nobody lacks masteries" rule is met already. Null: it plays, or it is
 *  another farm. One of 0 battles needs nobody: it only uses brews. */
export function idleWhy(
  farm: Farm,
  data: AccountData,
  now: LevelingNow | null,
  scrolled: ReadonlySet<HeroId> = NONE,
): "nobody" | "allMastered" | null {
  if (farm.team.fill !== "masteries" || !atMinotaur(farm.place) || brewsOnly(farm)) return null;
  const members = farmMembers(farm, data, now);
  if (!members.length && !scrollQueue(farm).length) return "nobody";
  const plays = [...members, ...masterySeekers(farm, data, now, scrolled)];
  const ruled = hasStop(farm.stop, "allMaxLevel");
  return !plays.length || (ruled && !lackingMasteries(plays, data, scrolled))
    ? "allMastered"
    : null;
}

/** What the page says for each. */
export const IDLE_WHY = {
  nobody: "farm.scrollsNone",
  allMastered: "farm.short.allMastered",
} satisfies Record<NonNullable<ReturnType<typeof idleWhy>>, I18nKey>;

/** Chicken items held per rank (none while the game is not read). */
export const chickensHeld = (now: LevelingNow | null): Record<ChickenRank, number> => ({
  2: now?.chickens[2] ?? 0,
  3: now?.chickens[3] ?? 0,
  4: now?.chickens[4] ?? 0,
  5: now?.chickens[5] ?? 0,
});

/** One farm's bill, or null while the tables are unavailable. A farm without
 *  a place for food levels only its goals and uses up nobody. */
export function planFarm(
  farm: Farm,
  roster: FarmChamp[],
  data: AccountData,
  food: FoodSettings,
  now: LevelingNow | null,
  allowed?: ReadonlySet<HeroId>,
): Bill | null {
  const tables = levelTables(farm, now);
  if (!tables) return null;
  const members = farmMembers(farm, data, now);
  const fills = foodPlaces(farm, data, now) > 0;
  // No food slots: the goals are still planned (they take places of their
  // own, `goalSeats`), and no champion is food here. Food for the goals
  // levels only what their rank-ups eat or rank up.
  return planLeveling(roster, farm.goals, food, tables, {
    farmers: members,
    allowed: fills ? allowed : new Set(),
    levelFood: fills && (farm.team.fill === "goalFood" ? "goals" : true),
    chickensHeld: chickensHeld(now),
    places: Math.max(1, levelPlaces(farm, data, now)),
    brews: now?.brews,
  });
}

/** The four brews, one per affinity, in the game's affinity order. */
export const BREW_ITEMS: readonly string[] = Object.values(gameSurface.leveling.brewItems);

/** The brews a plan pours, in `BREW_ITEMS` order; none known: all four. */
export const brewsUsed = (rows: readonly BrewRow[] | null): readonly string[] => {
  const used = BREW_ITEMS.filter((item) =>
    rows?.some((r) => r.affinity != null && brewItem(r.affinity) === item),
  );
  return used.length ? used : BREW_ITEMS;
};

/** The item a brew row uses: the brew of its affinity, or the XP Barrel. */
export const brewItem = (affinity: string | null): string =>
  affinity == null
    ? gameSurface.leveling.xpBarrelItem
    : ((gameSurface.leveling.brewItems as Record<string, string>)[affinity] ?? affinity);

/** Who the farm feeds to whom: what can be fed now, or (`all`) everyone the
 *  whole plan may feed. Null while the game's tables or the place's XP are
 *  not read. */
export function farmFeeds(
  farm: Farm,
  bill: Bill | null,
  data: AccountData,
  now: LevelingNow | null,
  food: FoodSettings,
  all = false,
): FeedRow[] | null {
  const stage = farmStage(farm, now);
  if (!bill || !now || !stage || stage.teamSize <= 0 || stage.energy <= 0) return null;
  return feedAdvice(bill, {
    foodXp: now.foodXp,
    foodSilver: now.foodSilver,
    wasteMax: food.xpWasteMax,
    xpPerEnergy:
      (stage.heroXp / stage.teamSize / stage.energy) *
      xpBoostFactor(now) *
      Math.max(1, levelPlaces(farm, data, now)),
    grades: new Map(data.champions.map((c) => [c.id, c.grade])),
    silver: now.silver,
    all,
  });
}

/** One farm's brew plan: per champion it levels, the brews and XP Barrels
 *  to use now and the energy they save. A champion at her rank's top level
 *  is not listed: her next XP waits for a rank-up. Null while the game's
 *  tables, the place's XP or what a brew gives are not read. */
export function farmBrews(
  farm: Farm,
  bill: Bill | null,
  data: AccountData,
  now: LevelingNow | null,
  food: FoodSettings,
  /** The run's brews: own affinity only, or any. */
  use: "own" | "any",
  /** What the running events pay (`levelPoints`): the brews go where they
   *  score most. */
  points: LevelPoints | undefined,
  noBarrel?: ReadonlySet<HeroId>,
  /** Every rank of the bill (`brewAdviceAll`), not only the rank held. */
  all = false,
): BrewRow[] | null {
  const stage = farmStage(farm, now);
  if (!bill || !now?.brewXp || !stage || stage.teamSize <= 0 || stage.energy <= 0) return null;
  return (all ? brewAdviceAll : brewAdvice)(bill, {
    scoring: points && { points, xpPerLevel: now.xpPerLevel },
    xpPerEnergy: stage.heroXp / stage.teamSize / stage.energy,
    boost: xpBoostFactor(now),
    places: Math.max(1, levelPlaces(farm, data, now)),
    stock: now.brews,
    keep: food.brews.keep,
    brew: now.brewXp,
    otherAffinity: use === "any",
    wasteMax: food.xpWasteMax,
    noBarrel,
    barrels:
      now.barrelSilver == null
        ? null
        : {
            held: now.xpBarrels,
            keep: food.brews.barrels,
            silver: now.barrelSilver,
            fromLevel: food.brews.barrelFrom,
          },
    grades: new Map(data.champions.map((c) => [c.id, c.grade])),
    silver: now.silver,
  });
}

/** The food of one rank now, by level: never leveled (level 1), part way
 *  to its "level it to", at that level, at max. `levelTo` null: no level
 *  set, so nobody is at it. `maxNeeded`: the farm's plan ranks up this
 *  many from this rank, and each first goes to max (auto rank-up, or
 *  food made for a goal). */
export interface FoodLevels {
  untouched: number;
  partWay: number;
  atLevel: number;
  max: number;
  maxNeeded: number;
  /** New food of this rank the plan's rank-ups make, at level 1. They
   *  chain: a made ★4 may be ranked up again into a ★5. */
  made: number;
}

export function foodLevels(
  data: AccountData,
  food: FoodSettings,
  foodNow: ReadonlySet<HeroId>,
  bill: Bill | null,
  goalHeroes: ReadonlySet<HeroId>,
): Record<number, FoodLevels> {
  const out: Record<number, FoodLevels> = {};
  for (const r of FOOD_RANKS)
    out[r] = { untouched: 0, partWay: 0, atLevel: 0, max: 0, maxNeeded: 0, made: 0 };
  for (const c of data.champions) {
    const row = out[c.grade];
    if (!row || !foodNow.has(c.id)) continue;
    const top = maxLevelFor(c.grade);
    const to = food.byRank[c.grade as FoodRank]?.levelTo ?? null;
    if (c.level >= top) row.max++;
    else if (c.level <= 1) row.untouched++;
    else if (to != null && c.level >= to) row.atLevel++;
    else row.partWay++;
  }
  for (const j of bill?.rankJobs ?? []) {
    if (goalHeroes.has(j.heroId)) continue;
    if (out[j.toGrade - 1]) out[j.toGrade - 1]!.maxNeeded++;
    if (out[j.toGrade]) out[j.toGrade]!.made++;
  }
  return out;
}

/** What the confirm dialog lists for one farm: exactly its bill's used-up
 *  champions, its rank-ups (who, to what rank, eating whom), its chickens,
 *  and the food it only levels (a farm without goals). */
export interface UsedUpList {
  farmId: string;
  usedUp: HeroId[];
  rankUps: RankUpJob[];
  chickens: Record<ChickenRank, number>;
  /** Who may be fed to whom for XP (`farmFeeds`, `all`). */
  feeds: FeedRow[];
  /** Food the bill levels and neither uses up nor ranks up. */
  leveled: HeroId[];
}

export function usedUpList(farmId: string, bill: Bill, feeds: FeedRow[] = []): UsedUpList {
  const shown = new Set([
    ...bill.usedUp,
    ...bill.rankJobs.map((j) => j.heroId),
    ...feeds.flatMap((r) => r.food),
  ]);
  // A rank-up of a champion not there yet cannot be made: it uses no chicken.
  const chickens = noChickens();
  for (const j of bill.rankJobs)
    if (j.heroId !== -1 && j.chickens) chickens[(j.toGrade - 1) as ChickenRank] += j.chickens;
  return {
    farmId,
    feeds,
    leveled: [
      ...new Set(
        bill.levelJobs.flatMap((j) => (j.why === "food" && !shown.has(j.heroId) ? [j.heroId] : [])),
      ),
    ],
    usedUp: [...bill.usedUp],
    rankUps: bill.rankJobs.map((j) => ({
      heroId: j.heroId,
      toGrade: j.toGrade,
      materials: j.materials,
      chickens: j.chickens,
    })),
    chickens,
  };
}

/** Every champion the confirm dialog shows, once: those used up, those
 *  ranked up, those fed, and the food only leveled. The run fields nobody else but a
 *  farm's own team and its goal champions. */
export const confirmedSet = (lists: UsedUpList[]): Set<HeroId> =>
  new Set(
    lists.flatMap((l) => [
      ...l.usedUp,
      ...l.rankUps.flatMap((r) => (r.heroId === -1 ? [] : [r.heroId])),
      ...l.feeds.flatMap((r) => r.food),
      ...l.leveled,
    ]),
  );

/** What the event predictions need of one farm: its place as the rules name
 *  it, its plan (only while it levels someone in battle), the facts a hero condition judges, the gear its stage drops and
 *  what its team scored under a turn rule before. Plan once, predict per
 *  milestone with `predictStop`. Shown only: the run stops on the live tally. */
export function farmPointsInput(
  farm: Farm,
  roster: FarmChamp[],
  data: AccountData,
  food: FoodSettings,
  now: LevelingNow | null,
  /** The run's gear settings: upgrading what drops scores too. */
  gear: FarmRun["gear"],
  /** The reference battles of the kept runs (`pastRefs`). */
  refs: readonly RefBattles[],
): FarmPointsInput {
  const stage = placeStageId(farm.place);
  // The team is known before the start only when nobody takes a place.
  const members = farmMembers(farm, data, now);
  const known =
    (farm.team.fill === "none" || !emptyPlaces(farm, data, now)) &&
    !goalSeats(farm, data, now).length;
  const team = teamOf(members);
  const worn = known ? gearOf(members, data.pieces) : "";
  return {
    upgradeTo: gear.upgrade.on ? gear.upgrade.to : null,
    drops: gearDropsAt(farm.place),
    turnPoints: (rule) =>
      known && stage != null
        ? refPerWin(refs, { stage, team, gear: worn, rule: ruleOf(rule) })
        : null,
    where: placeWhere(farm.place),
    times: raidFactor(farm),
    bill: levelPlaces(farm, data, now) ? planFarm(farm, roster, data, food, now) : null,
    heroOf: heroFactsOf(roster),
  };
}
