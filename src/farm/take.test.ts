/**
 * What one farm takes (`farmTake`): the forecast before the start agrees with
 * what the run does. Made-up ids and tables shaped like the game's.
 *
 * Run: `npm run test:unit`.
 */
import type { GameEvent, HeroRow, LevelingNow } from "../api";
import gameSurface from "../gameSurface";
import type { AccountData, UiChampion } from "../optimizer/model";
import type { Farm, FarmRun, FoodSettings } from "./model";
import { farmOutlook, farmTake, forecastView } from "./take";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`farm/take: ${what}`);
};
const E = gameSurface.leveling.events;

const champ = (id: number, grade: number, level: number, ascension: number) =>
  ({
    id,
    typeId: id * 10,
    ascension,
    grade,
    level,
    empower: 0,
    blessingGrade: 0,
    blessingId: 0,
    marker: 0,
    inStorage: false,
    inReserve: false,
    locked: false,
    xp: 0,
    masteryIds: [],
    skills: [],
    equipped: {},
    relic: null,
  }) as unknown as UiChampion;

const food: FoodSettings = {
  byRank: {
    1: { use: "rankUp", levelTo: null, rankUp: false, keep: 0 },
    2: { use: "rankUp", levelTo: null, rankUp: false, keep: 0 },
    3: { use: "rankUp", levelTo: null, rankUp: false, keep: 0 },
    4: { use: "rankUp", levelTo: null, rankUp: false, keep: 0 },
    5: { use: "none", levelTo: null, rankUp: false, keep: 0 },
    6: { use: "none", levelTo: null, rankUp: false, keep: 0 },
  },
  rarities: ["Common"],
  never: {
    locked: true,
    inTeam: true,
    guardian: true,
    gear: true,
    masteries: true,
    ascended: true,
    collection: false,
    vault: false,
    reserve: false,
    bookedSkills: true,
    empowered: true,
    fusion: true,
  },
  lastCopy: [],
  ignoredFusions: [],
  chickens: { keep: { 2: null, 3: null, 4: null, 5: null }, first: false },
  xpWasteMax: 10,
  brews: { keep: { Magic: 0 }, barrels: null, barrelFrom: 60 },
};

// Brews alone reach both goals: the forecast spends no energy. A dungeon
// stage, one ★6 farmer; A is ★5 and short of 50, B at the top of ★4 with
// her rank-up ready (four ★4 food held). One brew each fills ★5 to 50
// (24,500 and 23,500 XP of 25,000, within the 10 % waste). The stage's XP
// per place is not whole (6,566 over 5): one battle's XP rounds down.
{
  const [farmer, a, b] = [1, 2, 3];
  const data = {
    champions: [
      champ(farmer, 6, 60, 6),
      champ(a, 5, 3, 5),
      champ(b, 4, 40, 4),
      ...[10, 11, 12, 13].map((id) => champ(id, 4, 1, 0)),
    ],
    teams: { teams: {} },
    tags: { champions: {}, marks: { keep: null, food: null } },
    pieces: [],
  } as unknown as AccountData;
  const heroOf = (typeId: number) =>
    ({
      name: "Made-up",
      shortName: null,
      affinity: "Magic",
      faction: null,
      rarity: typeId >= 100 ? "Common" : "Legendary",
      role: null,
    }) as unknown as HeroRow;
  const stageId = 9001;
  const leveling = {
    xpPerLevel: Object.fromEntries(
      [1, 2, 3, 4, 5, 6].map((r) => [r, Array<number>(r * 10 - 1).fill(100 * r)]),
    ),
    rankMaterials: { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5 },
    rankSilver: { 2: 1500, 3: 4000, 4: 9600, 5: 22400, 6: 35200 },
    foodXp: {},
    foodSilver: {},
    stages: [{ stageId, heroXp: 6566, teamSize: 5, energy: 20 }],
    chickens: {},
    brews: { Magic: 5 },
    brewXp: { xp: 20000, ownAffinity: 25000, silver: 0 },
    xpBarrels: 0,
    barrelSilver: null,
    silver: null,
    xpBoost: null,
    passXpBoost: null,
    fusions: [],
    guardians: [],
  } as LevelingNow;
  const farm: Farm = {
    id: "f",
    place: { t: "dungeon", region: "spider", difficulty: "Normal", stage: 10, stageId },
    team: { members: [farmer], fill: "goalFood" },
    goals: [
      { kind: "champion", heroId: a, grade: 5, level: 50, ascension: 5 },
      { kind: "champion", heroId: b, grade: 5, level: 50, ascension: 5 },
    ],
    scrollsFor: [],
    superRaid: false,
    stop: [
      { kind: "goalsMet" },
      { kind: "lossesInRow", count: 2 },
      { kind: "noPointsInRow", count: 3 },
      { kind: "allMaxLevel" },
    ],
  };
  const run = {
    energy: null,
    refill: { flasks: null, packs: true, gems: null },
    gear: {
      upgrade: { on: false, to: 4, bySellfile: false },
      sell: { on: false, order: "upgradeThenSell" },
    },
    eventGoals: [],
    brews: { use: "own" },
    newFood: false,
    shutdownOn: [],
    shutdownLocked: false,
    stepDown: false,
  } as FarmRun;
  const take = farmTake(
    { farm, run, data, heroOf, food, leveling, scrolls: null, events: [], refs: [] },
    0,
  );
  ok(take.bill?.rankJobs.some((r) => r.heroId === b && r.toGrade === 5) ?? false, "B ranks up");
  ok(take.brewsAll.length === 2, "one brew row each, B's at ★5");
  ok(take.brewsReach, "the brews reach both goals");
  ok(take.needs === 0, `no energy: ${take.needs}`);
}

// The Run card's step down in the forecast: a goal champion leveling alone
// at Spider's Den Hard 3 (the game's stage ids). ★5 from level 1 to 50 is
// 24,500 XP: seven battles of 4,000, the last needing 500, which Normal 10
// (1,000 XP, 8 energy) gives for half Hard 3's 16 energy.
{
  const [farmer, a] = [1, 2];
  const data = {
    champions: [champ(farmer, 6, 60, 6), champ(a, 5, 1, 0)],
    teams: { teams: {} },
    tags: { champions: {}, marks: { keep: null, food: null } },
    pieces: [],
  } as unknown as AccountData;
  const heroOf = () =>
    ({ name: "Made-up", affinity: "Magic", rarity: "Legendary" }) as unknown as HeroRow;
  const leveling = {
    xpPerLevel: Object.fromEntries(
      [1, 2, 3, 4, 5, 6].map((r) => [r, Array<number>(r * 10 - 1).fill(100 * r)]),
    ),
    rankMaterials: {},
    rankSilver: {},
    foodXp: {},
    foodSilver: {},
    stages: [
      { stageId: 2092003, heroXp: 20000, teamSize: 5, energy: 16 },
      { stageId: 2099010, heroXp: 5000, teamSize: 5, energy: 8 },
    ],
    chickens: {},
    brews: {},
    brewXp: null,
    xpBarrels: 0,
    barrelSilver: null,
    silver: null,
    xpBoost: null,
    passXpBoost: null,
    fusions: [],
    guardians: [],
  } as unknown as LevelingNow;
  const farm: Farm = {
    id: "f",
    place: { t: "dungeon", region: "spider", difficulty: "Hard", stage: 3, stageId: 2092003 },
    team: { members: [farmer], fill: "none" },
    goals: [{ kind: "champion", heroId: a, grade: 5, level: 50, ascension: null }],
    scrollsFor: [],
    superRaid: false,
    stop: [{ kind: "goalsMet" }],
  };
  const needs = (stepDown: boolean) => {
    const run = {
      energy: null,
      refill: { flasks: null, packs: true, gems: null },
      gear: {
        upgrade: { on: false, to: 4, bySellfile: false },
        sell: { on: false, order: "upgradeThenSell" },
      },
      eventGoals: [],
      brews: { use: "off" },
      newFood: false,
      shutdownOn: [],
      shutdownLocked: false,
      stepDown,
    } as FarmRun;
    const x = { farm, run, data, heroOf, food, leveling, scrolls: null, events: [], refs: [] };
    const take = farmTake(x, 0);
    const o = farmOutlook(x, take, { energy: 1000, gems: null, items: [], atMs: 0 });
    const silver = o.gives.find((g) => g.id === "Silver")?.count;
    // farm.plan answers what the card shows: its bill is the forecast's.
    const view = forecastView(take, o);
    ok(
      view.bill?.totals.energy === o.energy && view.bill.totals.battles === o.battles,
      `the tool's bill is the card's: ${view.bill?.totals.energy} / ${o.energy}`,
    );
    ok(
      view.outlook.stages?.map((s) => `${s.stageId % 100}x${s.battles}`).join() ===
        (stepDown ? "3x6,10x1" : "3x7"),
      `the stages played: ${JSON.stringify(view.outlook.stages)}`,
    );
    return [take.bill?.totals.battles, take.bill?.totals.energy, take.needs, o.battles, silver];
  };
  // Silver by the game's drop table: 12,480 a win at Hard 3, 6,360 at Normal 10.
  ok(needs(false).join() === "7,112,112,7,87360", `off: 7 battles at 16: ${needs(false).join()}`);
  ok(
    needs(true).join() === "7,104,104,7,81240",
    `on: the last at 8, with its silver: ${needs(true).join()}`,
  );
  // A made-up event paying 30 a battle at Hard 3 and 10 at Normal 10; its
  // milestone of 100 ends the run. The card's stop line and farm.plan's row
  // are the forecast's: four battles at Hard 3, 64 energy.
  const ev = {
    id: 7,
    title: "Made-up Event",
    state: gameSurface.leveling.events.runningState,
    startsAt: null,
    endsAt: null,
    points: 0,
    milestones: [{ id: 1, points: 100, rewards: [] }],
    farmable: true,
    rules: ["Hard", "Normal"].map((d) => ({
      action: E.dungeonBattleAction,
      points: d === "Hard" ? 30 : 10,
      conditions: {
        [E.dungeonRuleField]: {
          [E.dungeonRegionField]: "SpiderCave",
          [E.dungeonDifficultyField]: d,
        },
      },
    })),
  } as unknown as GameEvent;
  const run = {
    energy: null,
    refill: { flasks: null, packs: true, gems: null },
    gear: {
      upgrade: { on: false, to: 4, bySellfile: false },
      sell: { on: false, order: "upgradeThenSell" },
    },
    eventGoals: [],
    brews: { use: "off" },
    newFood: false,
    shutdownOn: [],
    shutdownLocked: false,
    stepDown: true,
  } as FarmRun;
  const withEvent = {
    ...farm,
    stop: [...farm.stop, { kind: "eventPoints" as const, eventId: 7, milestone: 1 }],
  };
  const x = {
    farm: withEvent,
    run,
    data,
    heroOf,
    food,
    leveling,
    scrolls: null,
    events: [ev],
    refs: [],
  };
  const take = farmTake(x, 0);
  const o = farmOutlook(x, take, { energy: 1000, gems: null, items: [], atMs: 0 });
  const line = take.stops[0]?.reach;
  ok(
    line?.kind === "battles" && line.battles === 4 && line.energy === 64 && !line.afterEnd,
    `the stop line: ${JSON.stringify(line)}`,
  );
  ok(o.battles === 4 && o.energy === 64, `the run ends there: ${o.battles}, ${o.energy}`);
  const row = forecastView(take, o).points[0];
  ok(
    row?.eventId === 7 && row.milestone === 1 && JSON.stringify(row.reach) === JSON.stringify(line),
    `farm.plan's row is the card's line: ${JSON.stringify(row)}`,
  );
}
