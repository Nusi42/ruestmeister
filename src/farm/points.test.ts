/**
 * What a farm scores in an event (`src/farm/points.ts`). Made-up rules
 * shaped like the game's (`leveling.md` §1): condition names come from the
 * SSOT, regions and points are invented.
 *
 * Run: `npm run test:unit`.
 */
import stageCorpus from "../../docs/reference/data/stages.json";
import gameSurface from "../gameSurface";
import type { Farm } from "./model";
import type { Bill } from "./plan";
import { playRun, type Ahead } from "./forecast";
import type { StageGives } from "./stepDown";
import {
  farmScore,
  dropReached,
  farmStops,
  predictTarget,
  placeWhere,
  predictStop,
  type FarmPointsInput,
  type PlaceWhere,
  type PointRule,
  waitingEvent,
} from "./points";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`farm/points: ${what}`);
};

const E = gameSurface.leveling.events;
const G = gameSurface.leveling.gradePrefix;

const hero = (action: string, points: number, cond: Record<string, string | string[]>) =>
  ({ action, points, conditions: { [E.heroRuleField]: cond } }) as PointRule;
const levelUp = (grade: number, points: number) =>
  hero(E.levelUpAction, points, { [E.heroGradeField]: `${G}${grade}` });
const rankUp = (grade: number, points: number) =>
  hero(E.rankUpAction, points, { [E.heroGradeField]: `${G}${grade}` });
const dungeon = (action: string, points: number, cond: Record<string, string | number>) =>
  ({ action, points, conditions: { [E.dungeonRuleField]: cond } }) as PointRule;

const den: PlaceWhere = { region: "Den", difficulty: "Normal", number: 12, dungeon: true };
const facts = () => ({ rarity: "Rare", affinity: "Magic" });

/** A bill of one ★1 food leveled 1 → 10 and ranked to ★2, over 10 battles. */
const bill = {
  levelJobs: [
    {
      heroId: 1,
      affinity: "Magic",
      grade: 1,
      fromLevel: 1,
      toLevel: 10,
      xp: 0,
      battles: 10,
      why: "food",
    },
  ],
  rankJobs: [{ heroId: 1, toGrade: 2, materials: [2], chickens: 0, missing: 0, silver: 0 }],
  usedUp: [2],
  chickens: { 2: 0, 3: 0, 4: 0, 5: 0 },
  shortages: [],
  byRank: [],
  totals: { battles: 10, energy: 80, silver: 0 },
  xpFood: [],
  done: false,
} as Bill;

const input = (over: Partial<FarmPointsInput> = {}): FarmPointsInput => ({
  where: den,
  times: 1,
  upgradeTo: null,
  drops: null,
  turnPoints: () => null,
  bill,
  heroOf: facts,
  ...over,
});

/** A made-up drop table: two pieces a win, ranks 5 and 6, Epic and Legendary. */
const drops = { pieces: 2, rank: { "5": 0.75, "6": 0.25 }, rarity: { "4": 0.5, "5": 0.5 } };
const close = (a: number | null, b: number) => a !== null && Math.abs(a - b) < 1e-9;

// --- Gear upgrades: they score only while the run upgrades what drops --------
{
  const rule = {
    action: E.gearUpgradeAction,
    points: 10,
    conditions: { [E.gearRuleField]: { [E.gearLevelField]: 4 } },
  };
  ok(!farmScore([rule], input()).scores, "no upgrades: no points");
  const blind = farmScore([rule], input({ upgradeTo: 8 }));
  ok(blind.scores && blind.perBattle === null, "upgrades on, no drop table: how much is unknown");
  // Both pieces reach +4 on the way to +8: 2 × 10.
  const on = farmScore([rule], input({ upgradeTo: 8, drops, bill: null }));
  ok(close(on.perBattle, 20), "every piece reaching the level pays once");
  ok(
    farmScore([rule], input({ upgradeTo: 4, drops, bill: null, times: 2 })).perBattle === 40,
    "a Super Raid drops twice the gear",
  );
  const level12 = { ...rule, conditions: { [E.gearRuleField]: { [E.gearLevelField]: 12 } } };
  ok(
    !farmScore([level12], input({ upgradeTo: 8, drops, bill: null })).scores,
    "a level above the run's target pays nothing",
  );
  // Rank 6 only, every level: 2 × 0.25 pieces × 8 levels × 3.
  const six = {
    action: E.gearUpgradeAction,
    points: 3,
    conditions: { [E.gearRuleField]: { [E.gearRankField]: "Six" } },
  };
  ok(
    close(farmScore([six], input({ upgradeTo: 8, drops, bill: null })).perBattle, 12),
    "a rule naming no level pays for every level of the pieces of its rank",
  );
  const set = {
    action: E.gearUpgradeAction,
    points: 3,
    conditions: { [E.gearRuleField]: { SetKindId: "Speed" } },
  };
  ok(
    farmScore([set], input({ upgradeTo: 8, drops, bill: null })).perBattle === null,
    "a field the estimate does not know: unknown",
  );
}

// --- Drops (Gear Hunters): the average of a win, by the stage's drop table ----
{
  const at = (cond: Record<string, string>, points: number) =>
    ({
      action: E.dungeonRewardAction,
      points,
      conditions: {
        [E.gearRuleField]: cond,
        [E.dungeonRuleField]: { [E.dungeonRegionField]: "Den" },
      },
    }) as PointRule;
  // A piece meets its rank rule and its rarity rule apart: 2 × 0.25 × 10
  // for rank 6, 2 × 0.5 × 4 for Legendary.
  const rules = [at({ [E.gearRankField]: "Six" }, 10), at({ [E.gearRarityField]: "Legendary" }, 4)];
  const s = farmScore(rules, input({ drops, bill: null }));
  ok(close(s.perBattle, 9), "rank and rarity rules add up over the drop table");
  ok(
    !farmScore([at({ [E.gearRankField]: "One" }, 5)], input({ drops, bill: null })).scores,
    "a rank the stage never drops scores nothing",
  );
  ok(
    farmScore(rules, input({ drops: null, bill: null })).perBattle === null,
    "no drop table: unknown",
  );
}

// --- Collected gear (Gear Hunters as the game runs it, seen):
// every piece pays, wherever it drops; the same average of a win -----------
{
  const at = (cond: Record<string, string>, points: number) =>
    ({ action: E.gearCollectAction, points, conditions: { [E.gearRuleField]: cond } }) as PointRule;
  const rules = [at({ [E.gearRankField]: "Six" }, 10), at({ [E.gearRarityField]: "Legendary" }, 4)];
  ok(
    close(farmScore(rules, input({ drops, bill: null })).perBattle, 9),
    "a collect rule scores what a win drops, by the drop table",
  );
  ok(
    close(farmScore(rules, input({ drops, bill: null, times: 2 })).perBattle, 18),
    "a Super Raid collects twice the gear",
  );
  ok(
    farmScore(rules, input({ drops: null, bill: null })).perBattle === null,
    "no drop table: unknown",
  );
}

// --- Turns: only past battles of the very same team, gear and stage ---------
{
  const turns = {
    action: E.dungeonTurnAction,
    points: 0,
    conditions: {
      [E.dungeonRuleField]: { [E.dungeonRegionField]: "Den", [E.dungeonNumberField]: 12 },
      [E.turnRuleField]: { MinPoints: 4 },
    },
  } as PointRule;
  const none = farmScore([turns], input({ bill: null }));
  ok(none.perBattle === null && none.afterFirst, "no past battle: counted after the first");
  const known = farmScore([turns], input({ bill: null, turnPoints: () => 30 }));
  ok(known.perBattle === 30 && !known.afterFirst, "a matching past battle counts");
  ok(
    !farmScore([turns], input({ where: { ...den, number: 3 }, bill: null })).afterFirst,
    "another stage: no turn rule here",
  );
}

// --- Champion Training: level-ups by rank, rank-ups by the rank reached -----
{
  const rules = [levelUp(1, 2), levelUp(2, 9), rankUp(2, 5), rankUp(3, 50)];
  const s = farmScore(rules, input());
  ok(s.scores && s.plan === 9 * 2 + 5, "nine ★1 level-ups and one rank-up to ★2");
  ok(s.perBattle === 0, "the place itself scores nothing");
}

// --- hero conditions by rarity and affinity ---------------------------------
{
  const rare = hero(E.levelUpAction, 3, { [E.heroRarityField]: "Rare" });
  const epic = hero(E.levelUpAction, 3, { [E.heroRarityField]: "Epic" });
  ok(farmScore([rare], input()).plan === 27, "a Rare food matches a Rare rule");
  ok(!farmScore([epic], input()).scores, "an Epic rule pays nothing for Rare food");
  const force = hero(E.levelUpAction, 1, { [E.heroElementsField]: ["Force", "Void"] });
  ok(!farmScore([force], input()).scores, "a Magic champion misses a Force/Void rule");
  ok(
    farmScore([rare], input({ heroOf: () => undefined })).plan === null,
    "a champion the roster does not know cannot be judged",
  );
  // A hero field the app cannot judge yet: unknown, never a guess.
  const level = hero(E.levelUpAction, 3, { Level: "10" });
  const s = farmScore([level], input());
  ok(s.scores && s.plan === null, "an unknown hero field makes the plan unknown");
}

// --- a dungeon win, per battle at the place ---------------------------------
{
  const D = (cond: Record<string, string | number>, points = 4) =>
    dungeon(E.dungeonBattleAction, points, { [E.dungeonRegionField]: "Den", ...cond });
  const rules = [
    D({ [E.dungeonDifficultyField]: "Normal", [E.dungeonMinField]: 1, [E.dungeonMaxField]: 10 }, 3),
    D(
      { [E.dungeonDifficultyField]: "Normal", [E.dungeonMinField]: 11, [E.dungeonMaxField]: 25 },
      7,
    ),
    D({ [E.dungeonDifficultyField]: "Hard" }, 30),
  ];
  const s = farmScore(rules, input({ bill: null }));
  ok(s.scores && s.perBattle === 7 && s.plan === null, "stage 12 Normal is the 11..25 rule");
  ok(
    farmScore(rules, input({ bill: null, times: 2 })).perBattle === 2 * s.perBattle!,
    "a Super Raid scores twice",
  );
  const elsewhere = farmScore(rules, input({ where: { ...den, region: "Lair" }, bill: null }));
  ok(!elsewhere.scores, "another dungeon scores nothing");
  const lair = { id: 3, title: "", state: "Running", startsAt: null, endsAt: null, points: 0 };
  ok(
    predictTarget(
      [{ ...lair, milestones: [], rules, farmable: true }],
      3,
      1,
      input({ where: { ...den, region: "Lair" }, bill: null }),
      null,
    ).reach.kind === "none",
    "a farm that scores nothing there never reaches it",
  );
  // Place points and plan points add up.
  const both = farmScore([...rules, levelUp(1, 1)], input());
  ok(both.perBattle === 7 && both.plan === 9, "battle and plan points side by side");
}

// --- drops, turns: the place scores, how much is unknown --------------------
{
  const drop = {
    action: E.dungeonRewardAction,
    points: 2,
    conditions: {
      Artifact: { Rank: "Two" },
      [E.dungeonRuleField]: { [E.dungeonRegionField]: "Den" },
    },
  } as PointRule;
  const s = farmScore([drop], input({ bill: null }));
  ok(s.scores && s.perBattle === null, "a drop rule at this dungeon scores, by luck");
  const orbs = {
    action: E.dungeonRewardAction,
    points: 3,
    conditions: { Resource: {} },
  } as PointRule;
  ok(farmScore([orbs], input({ bill: null })).scores, "a drop rule naming no dungeon: any dungeon");
  ok(
    !farmScore([orbs], input({ where: { ...den, dungeon: false }, bill: null })).scores,
    "…but not a campaign stage",
  );
  const turns = {
    action: E.dungeonTurnAction,
    points: 0,
    conditions: {
      [E.dungeonRuleField]: { [E.dungeonRegionField]: "Den", [E.dungeonNumberField]: 12 },
      [E.turnRuleField]: { MinPoints: 4 },
    },
  } as PointRule;
  const t = farmScore([turns], input({ bill: null }));
  ok(t.scores && t.perBattle === null, "a turn-attack rule scores here, how much is unknown");
  ok(
    !farmScore([turns], input({ where: { ...den, number: 3 }, bill: null })).scores,
    "not stage 3",
  );
}

// --- other actions are not a farm's, and a place without a stage ------------
{
  const arena = { action: "Other", points: 9, conditions: {} } as PointRule;
  ok(!farmScore([arena], input()).scores, "an action no farm takes scores nothing");
  const D = dungeon(E.dungeonBattleAction, 5, { [E.dungeonRegionField]: "Den" });
  ok(!farmScore([D], input({ where: null, bill: null })).scores, "no stage, no place points");
}

// --- a stop rule's prediction ------------------------------------------------
{
  const ev = {
    id: 9,
    title: "Made-up Tournament",
    state: "Running",
    startsAt: null,
    endsAt: null,
    points: 20,
    milestones: [
      { id: 501, points: 50, rewards: [] },
      { id: 502, points: 90, rewards: [] },
    ],
    rules: [dungeon(E.dungeonBattleAction, 7, { [E.dungeonRegionField]: "Den" })],
    farmable: true,
  };
  // The farm's own champion plays on at 7 points a battle, 10 energy each.
  const here: StageGives = {
    place: { t: "dungeon", region: "spider", difficulty: "Normal", stage: 12, stageId: 2099012 },
    energy: 10,
    places: 5,
    xp: 0,
    silver: 0,
    potions: {},
    points: { 9: 7 },
  };
  const played = playRun({
    bill: null,
    roster: [],
    places: 0,
    farmers: [1],
    playsOn: true,
    raid: 1,
    here,
    lower: [],
    rules: [],
    events: [
      {
        id: 9,
        ended: false,
        points: 20,
        milestones: [50, 90].map((points, i) => ({ id: i + 1, points })),
      },
    ],
    goalsTotal: 0,
    limit: null,
  });
  const ahead: Ahead = { battles: played.battles, run: played.run, here };
  const p = predictStop([ev], 9, 2, input({ bill: null }), ahead);
  ok(p.milestone?.points === 90, "milestone N is the Nth in the band");
  ok(
    p.reach.kind === "battles" && p.reach.battles === 10 && p.reach.energy === 100,
    "70 points to go at 7 a battle: the forecast plays on to the last milestone",
  );
  ok(
    predictStop([ev], 9, 2, input({ bill: null }), null).reach.kind === "unknown",
    "no forecast: unknown",
  );
  ok(
    predictStop([ev], 8, 1, input(), ahead).reach.kind === "unknown",
    "an event not running: unknown",
  );
  ok(predictStop([ev], 9, 3, input(), ahead).milestone === null, "no such milestone");

  // Points picked on the Events / Tournaments card end every farm that scores in it.
  const farm = (stop: Farm["stop"]) => ({ stop }) as Farm;
  const goal = [{ eventId: 9, points: 75 }];
  const pickedRule = { kind: "eventTarget", eventId: 9, points: 75 };
  ok(
    JSON.stringify(farmStops(farm([{ kind: "battles", count: 5 }]), goal, [ev], input(), 0)) ===
      JSON.stringify([{ kind: "battles", count: 5 }, pickedRule]),
    "the pick follows the farm's own rules",
  );
  ok(
    farmStops(farm([]), goal, [ev], input({ where: null }), 0).length === 0,
    "a farm that scores nothing there keeps its own rules",
  );
  ok(
    farmStops(farm([]), goal, [{ ...ev, endsAt: 1000 }], input(), 2000).length === 0,
    "an event that is over adds nothing",
  );
  ok(farmStops(farm([]), goal, [], input(), 0).length === 0, "an event not listed adds nothing");
  // "Nobody left to level" stays on a farm with goals, also with Nobody
  // swapped in; a farm that levels nobody skips it.
  const nobody = (goals: Farm["goals"]) =>
    ({
      stop: [{ kind: "allMaxLevel" }],
      team: { members: [], fill: "none" },
      goals,
    }) as unknown as Farm;
  ok(farmStops(nobody([]), [], [], input(), 0).length === 0, "nobody levels: skipped");
  ok(
    farmStops(
      nobody([{ kind: "champion", heroId: 1, grade: 6, level: 60, ascension: null }]),
      [],
      [],
      input(),
      0,
    ).length === 1,
    "a goal levels: kept",
  );
  const own = [{ kind: "eventPoints" as const, eventId: 9, milestone: 1 }];
  ok(farmStops(farm(own), goal, [ev], input(), 0).length === 1, "the farm's own rule wins");
  // A pick whose points are reached is dropped; others stay, and a run
  // that kept the goals it started with still stops there.
  const picks = [
    { eventId: 9, points: 75 },
    { eventId: 4, points: 10 },
  ];
  ok(dropReached(picks, [{ id: 9, points: 74 }]) === picks, "not reached: the same list");
  ok(
    JSON.stringify(dropReached(picks, [{ id: 9, points: 75 }])) ===
      JSON.stringify([{ eventId: 4, points: 10 }]),
    "reached: only that event's pick goes",
  );
  ok(dropReached(picks, []) === picks, "an event not read keeps its pick");
  ok(
    farmStops(farm([]), picks, [ev], input(), 0).some((s) => s.kind === "eventTarget"),
    "a run holding its start goals keeps the rule",
  );
  // A target of the user's: 55 points to go at 7 a battle.
  const tp = predictTarget([ev], 9, 75, input({ bill: null }), ahead);
  ok(tp.milestone?.n === null && tp.milestone.points === 75, "a target has no milestone number");
  ok(tp.reach.kind === "battles" && tp.reach.battles === 8, "55 points to go at 7 a battle");

  // A farm whose rule names an event not started yet waits for it.
  const later = { ...ev, id: 11, state: "Announced", startsAt: 5_000, milestones: [], rules: [] };
  const sooner = { ...later, id: 12, startsAt: 3_000 };
  const on11 = farm([{ kind: "eventPoints", eventId: 11, milestone: 1 }]);
  ok(waitingEvent(on11, [], [ev, later], 1_000)?.id === 11, "its own rule names one to come");
  ok(waitingEvent(on11, [], [ev, later], 6_000) === null, "past its start it waits no more");
  ok(waitingEvent(farm([]), [], [ev, later], 1_000) === null, "a farm naming none never waits");
  ok(
    waitingEvent(on11, [{ eventId: 12, points: 5 }], [later, sooner], 1_000)?.id === 12,
    "a pick counts too, and the first to start is named",
  );
  ok(
    waitingEvent(farm([{ kind: "eventPoints", eventId: 9, milestone: 1 }]), [], [ev], 1_000) ===
      null,
    "a running event is no wait",
  );
}

// --- the place as the rules name it -------------------------------------------
{
  type Region = { key: string; area: string; difficulties: Record<string, { ids: number[] }> };
  const regions = stageCorpus.regions as unknown as Region[];
  const ladder = Object.entries(E.ladderDifficulty)[0]!;
  const region = regions.find(
    (r) => gameSurface.areas.dungeonAreas.includes(r.area) && r.difficulties[ladder[0]],
  )!;
  const id = region.difficulties[ladder[0]]!.ids[2]!;
  const where = placeWhere({
    t: "stage",
    region: region.key,
    difficulty: ladder[0],
    stage: 3,
    stageId: id,
  } as Farm["place"]);
  ok(
    where?.region === region.key && where.number === 3 && where.dungeon,
    "a dungeon stage by its region and number",
  );
  ok(where?.difficulty === ladder[1], "the ladder's difficulty in the rules' spelling");
  ok(placeWhere({ t: "liveArena" }) === null, "an arena has no stage");
}
