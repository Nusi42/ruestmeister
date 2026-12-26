/**
 * The farm page's bridge to the planner: the roster mapper and the confirm
 * dialog's list. Made-up ids and tables.
 *
 * Run: `npm run test:unit`.
 */
import type { LevelingNow, RosterChamp } from "../api";
import {
  toFarmChamp,
  usedUpList,
  confirmedSet,
  xpBoostFactor,
  farmPlaces,
  farmStage,
  foodLevels,
  asPlayed,
  battleTeam,
  foodPlaces,
  goalSeats,
  levelPlaces,
  allLacking,
  idleWhy,
  masterySeekers,
  scrollIds,
  scrollQueue,
  BREW_ITEMS,
  brewItem,
  brewsUsed,
} from "./roster";
import { scrollNeeds, winsOf } from "./scrolls";
import type { Farm } from "./model";
import type { Bill, BrewRow } from "./plan";
import { decodeTags, deleteTag, isMarkTag, type AccountData } from "../optimizer/model";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`farm/roster: ${what}`);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const row: RosterChamp = {
  id: 7,
  typeId: 70,
  baseId: 70,
  name: "Made-up",
  shortName: null,
  affinity: "Force",
  faction: null,
  rarity: "Rare",
  role: null,
  ascension: 0,
  grade: 3,
  level: 12,
  empower: 0,
  blessingGrade: 0,
  blessingId: 0,
  marker: 0,
  inStorage: false,
  inReserve: false,
  locked: false,
  xp: 340,
  masteries: false,
  bookedSkills: true,
};

const c = toFarmChamp(row, { hasGear: false, hasRelic: false, inTeam: true, mark: "food" });
ok(c.xp === 340, "xp inside the level carries through");
ok(!c.masteries && c.bookedSkills, "masteries and booked skills carry through");
ok(c.inTeam && !c.hasGear && c.mark === "food", "the extras carry through");
ok(c.grade === 3 && c.level === 12 && c.rarity === "Rare", "rank, level, rarity");
ok(
  !toFarmChamp(row, { hasGear: true, hasRelic: false, inTeam: false, mark: null }).empowered,
  "empower 0",
);
ok(
  toFarmChamp(
    { ...row, empower: 2 },
    { hasGear: false, hasRelic: false, inTeam: false, mark: null },
  ).empowered,
  "empowered",
);

// The confirm dialog lists exactly the bill's used-up champions.
const bill: Bill = {
  levelJobs: [],
  rankJobs: [
    { heroId: 1, toGrade: 3, materials: [11, 12], chickens: 0, missing: 0, silver: 0 },
    { heroId: 2, toGrade: 4, materials: [13], chickens: 2, missing: 0, silver: 0 },
  ],
  usedUp: [11, 12, 13],
  chickens: { 2: 0, 3: 2, 4: 0, 5: 0 },
  shortages: [],
  byRank: [],
  totals: { battles: 0, energy: 0, silver: 0 },
  xpFood: [],
  done: false,
};
const list = usedUpList("f1", bill);
ok(same(list.usedUp, [11, 12, 13]), "exactly usedUp");
ok(
  same(
    list.rankUps.map((r) => r.materials),
    [[11, 12], [13]],
  ),
  "the rank-up tree",
);
ok(list.chickens[3] === 2, "chicken counts");
bill.usedUp.push(99);
ok(!list.usedUp.includes(99), "a copy, not the bill's own array");
ok(
  same(
    [...confirmedSet([list, usedUpList("f2", { ...bill, usedUp: [12, 20] })])],
    [11, 12, 13, 1, 2, 20],
  ),
  "the confirmed set: everyone the dialog shows, once each",
);
// Food a farm only levels is listed apart, once, and is confirmed too.
const leveledOnly = usedUpList("f3", {
  ...bill,
  rankJobs: [],
  usedUp: [],
  levelJobs: [5, 5, 6].map((heroId) => ({
    heroId,
    affinity: "",
    grade: 1,
    fromLevel: 1,
    toLevel: 10,
    xp: 1,
    battles: 1,
    why: "food" as const,
  })),
});
ok(same(leveledOnly.leveled, [5, 6]), "leveled food, once each");
ok(same([...confirmedSet([leveledOnly])], [5, 6]), "leveled food is confirmed");

// The XP boosts on now: none ×1, the item boost and the pass's added.
{
  const now = (item: number | null, pass: number | null) =>
    ({
      xpBoost: item == null ? null : { power: item, endsAt: 1 },
      passXpBoost: pass == null ? null : { power: pass, endsAt: 1 },
    }) as LevelingNow;
  ok(xpBoostFactor(now(null, null)) === 1, "no boost");
  ok(xpBoostFactor(now(100, null)) === 2, "XP Boost +100 %");
  ok(xpBoostFactor(now(100, 50)) === 2.5, "the pass's steps add");
}

// The Food marks are the app's own two tags: kept by the loader while they
// exist, and never deleted.
{
  const raw = {
    list: [
      { id: 0, label: "Keep", color: "#ffffff", hidden: true },
      { id: 1, label: "Food", color: "#ffffff", hidden: false },
      { id: 2, label: "Other", color: "#ffffff", hidden: false },
    ],
    champions: { "7": [0, 2] },
    marks: { keep: 0, food: 9 },
  };
  const tags = decodeTags(raw);
  ok(tags.marks.keep === 0 && tags.marks.food === null, "a mark at a missing tag reads as none");
  ok(deleteTag(tags, 0) === tags, "the Keep mark is never deleted");
  ok(isMarkTag(tags, 0) && !isMarkTag(tags, 2), "isMarkTag");
  const gone = deleteTag(tags, 2);
  ok(same(gone.champions, { "7": [0] }) && same(gone.marks, tags.marks), "another tag still goes");
}

// A farm's places are its stage's own count once the game is read (a campaign
// stage takes 4), else the place's field of five.
{
  const farm = {
    id: "f",
    place: { t: "stage", region: "R", difficulty: "Normal", stage: 3, stageId: 1003 },
    team: { members: [7], fill: "food" },
    goals: [],
    stop: [],
  } as unknown as Farm;
  const data = { teams: { teams: {} } } as unknown as AccountData;
  const now = { stages: [{ stageId: 1003, heroXp: 800, teamSize: 4, energy: 4 }] } as LevelingNow;
  ok(farmPlaces(farm, now) === 4, "the stage's own team size");
  ok(foodPlaces(farm, data, now) === 3, "one farmer leaves three food slots");
  const full = { ...farm, team: { ...farm.team, members: [7, 8, 9, 10] } };
  ok(asPlayed(full, data, now).team.fill === "none", "a full team swaps no food in");
  ok(asPlayed(farm, data, now) === farm, "with a free slot it does");
  ok(farmPlaces(farm, null) === 5, "unread: the place's field");

  // A Super Raid doubles a battle's XP and energy, where the place has it.
  const raid = { ...farm, superRaid: true };
  ok(farmStage(raid, now)?.energy === 4, "a place without the box: one battle");
  const campaign = { ...raid, place: { ...farm.place, t: "stageArea", area: "Story" } } as Farm;
  const twice = farmStage(campaign, now);
  ok(twice?.energy === 8 && twice.heroXp === 1600 && twice.teamSize === 4, "a Super Raid");
}

// A goal champion with levels to gain takes a place whatever "Swap in" says:
// with a full team the farm's own step out from the last one, the first one
// always stays, and nobody steps out for food.
{
  const farm = {
    id: "f",
    place: { t: "stage", region: "R", difficulty: "Normal", stage: 3, stageId: 1003 },
    team: { members: [1, 2, 3, 4], fill: "none" },
    goals: [
      { kind: "champion", heroId: 21, grade: 6, level: 60, ascension: null },
      { kind: "champion", heroId: 22, grade: 6, level: 60, ascension: null },
      { kind: "champion", heroId: 23, grade: 5, level: 50, ascension: null },
    ],
    stop: [],
  } as unknown as Farm;
  const data = {
    teams: { teams: {} },
    champions: [
      { id: 21, grade: 5, level: 50 },
      { id: 22, grade: 6, level: 1 },
      { id: 23, grade: 5, level: 50 },
    ],
  } as unknown as AccountData;
  const now = { stages: [{ stageId: 1003, heroXp: 800, teamSize: 4, energy: 4 }] } as LevelingNow;
  ok(same(goalSeats(farm, data, now), [21, 22]), "a met goal takes no place");
  ok(foodPlaces(farm, data, now) === 0, "Nobody: no food place");
  ok(levelPlaces(farm, data, now) === 2, "the two goals take places in a full team");
  const own = { ...farm, team: { members: [1, 2, 21, 4], fill: "none" } } as unknown as Farm;
  ok(same(goalSeats(own, data, now), [22]), "a goal in the team takes no other place");
  ok(levelPlaces(own, data, now) === 2, "but levels in battle");
  const masteries = { ...farm, team: { ...farm.team, fill: "masteries" } } as Farm;
  ok(levelPlaces(masteries, data, now) === 0, "a masteries farm stays as it was");
  const food = { ...farm, team: { members: [1], fill: "food" } } as unknown as Farm;
  ok(levelPlaces(food, data, now) === 3, "food: the empty places, the goals among them");
  const alone = { ...farm, team: { members: [1], fill: "none" } } as unknown as Farm;
  ok(levelPlaces(alone, data, now) === 2, "Nobody with free places: the goals' only");
  const many = { ...farm, goals: [...farm.goals, ...farm.goals, ...farm.goals] } as Farm;
  const more = {
    ...data,
    champions: [24, 25, 26].map((id) => ({ id, grade: 4, level: 1 })),
  } as unknown as AccountData;
  const four = {
    ...many,
    goals: [24, 25, 26].map((heroId) => ({ kind: "champion", heroId, grade: 5, level: 1 })),
  } as unknown as Farm;
  ok(levelPlaces(four, more, now) === 3, "the first own champion keeps a place");

  const goals = new Set([21, 22]);
  ok(
    same(battleTeam([1, 2, 3, 4], [21, 22], goals, 4, false), [1, 2, 21, 22]),
    "the last two step out for two goals",
  );
  ok(
    same(battleTeam([1, 2, 3, 4], [21, 22, 23], new Set([21, 22, 23]), 4, false), [1, 21, 22, 23]),
    "three goals: only the first stays",
  );
  ok(
    same(battleTeam([1, 2], [21, 9, 22, 8], goals, 4, true), [1, 2, 21, 22]),
    "the goals take the empty places before food",
  );
  ok(
    same(battleTeam([1, 2], [21, 9, 8], goals, 4, true), [1, 2, 21, 9]),
    "food takes the empty place the goals leave",
  );
  ok(
    same(battleTeam([1, 2, 3, 4], [9, 8], goals, 4, true), [1, 2, 3, 4]),
    "nobody steps out for food",
  );
  ok(same(battleTeam([], [21, 22], goals, 4, false), [21, 22]), "without own champions");
}

// A masteries farm fills its empty places with the champions picked for it,
// in their order; its own champions, lower ranks, the full ones and the
// Vault's never.
{
  const champ = (id: number, grade: number, masteries: number, more: object = {}) => ({
    id,
    grade,
    masteryIds: Array.from({ length: masteries }, (_, i) => 500_000 + i),
    inStorage: false,
    inReserve: false,
    ...more,
  });
  const data = {
    teams: { teams: {} },
    champions: [
      champ(1, 6, 3),
      champ(2, 6, 15),
      champ(3, 5, 0),
      champ(4, 6, 9),
      champ(5, 6, 0, { inStorage: true }),
      champ(6, 6, 12),
      champ(7, 6, 1),
      champ(8, 6, 0),
    ],
  } as unknown as AccountData;
  const farm = (fill: string) =>
    ({
      id: "m",
      place: { t: "dungeon", region: "minotaur", stage: 10, stageId: 1 },
      team: { members: [7], fill },
      goals: [],
      stop: [],
      scrollsFor: [8, 2, 5, 7, 6, 1, 4],
    }) as unknown as Farm;
  ok(
    same(
      allLacking(data).map((c) => c.id),
      [6, 4, 1, 7, 8],
    ),
    "everyone: the closest to done first",
  );
  ok(
    same(masterySeekers(farm("masteries"), data, null), [8, 6, 1, 4]),
    "the picked ones in their order, without the full, the Vault's and the team's",
  );
  const two = { ...farm("masteries"), scrollsFor: [4] };
  ok(same(masterySeekers(two, data, null), [4]), "nobody who was not picked");
  ok(same(scrollIds(two, data, null), [4, 7]), "the team's own count too");
  const fullTeam = { ...two, team: { members: [7, 1, 2, 3, 8], fill: "masteries" as const } };
  ok(same(scrollIds(fullTeam, data, null), [1, 7, 8]), "a full team swaps nobody in");
  ok(
    same(masterySeekers(farm("masteries"), data, null, new Set([6, 1])), [8, 4]),
    "who has every scroll makes way",
  );
  ok(same(scrollIds(farm("masteries"), data, null), [1, 4, 6, 7, 8]), "whose scrolls are asked");
  const came = { ...farm("masteries"), scrollsFor: [8, 4], guests: [4, 6] };
  ok(same(scrollQueue(came), [4, 6, 8]), "the game's team goes first, a picked one counts once");
  ok(same(masterySeekers(came, data, null), [4, 6, 8]), "and is swapped in in that order");
  ok(same(scrollIds(came, data, null), [4, 6, 7, 8]), "their scrolls are asked too");
  // A farm whose "nobody lacks masteries" is met already plays no battle.
  const idle = (members: number[], scrollsFor: number[], stop: object[], scrolled?: number[]) =>
    idleWhy(
      { ...farm("masteries"), team: { members, fill: "masteries" }, scrollsFor, stop } as Farm,
      data,
      null,
      new Set(scrolled),
    );
  const rule = [{ kind: "allMaxLevel" }];
  ok(idle([2], [], rule) === "allMastered", "the team's own has every mastery");
  ok(idle([2], [], []) === null, "without the rule they farm on alone");
  ok(idle([2], [4], rule) === null, "a picked one still lacks some");
  ok(idle([2], [4], rule, [4]) === "allMastered", "the picked one has every scroll");
  ok(idle([7], [], rule) === null, "the team's own lacks some");
  ok(idle([], [], []) === "nobody", "nobody plays");
  ok(idle([], [], [{ kind: "battles", count: 0 }]) === null, "only brews: needs nobody");
  // Scrolls still to win, as wins at a Minotaur stage.
  const at = (stageId: number): Farm => ({
    ...farm("masteries"),
    place: { t: "dungeon", region: "minotaur", stage: 1, stageId } as unknown as Farm["place"],
  });
  const got = (id: number, Bronze: number, Silver: number, Gold: number) => ({
    id,
    got: { Bronze, Silver, Gold },
    full: Gold === 950,
  });
  const read = [
    got(1, 0, 0, 0),
    got(4, 100, 600, 941),
    got(6, 100, 600, 950),
    got(7, 100, 600, 950),
    got(8, 72, 600, 950),
  ];
  ok(
    same(scrollNeeds(at(2109015), data, null, read), [
      { heroId: 1, wins: 4 + 45 + 106, left: { Bronze: 100, Silver: 600, Gold: 950 } },
      { heroId: 4, wins: 1, left: { Bronze: 0, Silver: 0, Gold: 9 } },
      { heroId: 8, wins: 1, left: { Bronze: 28, Silver: 0, Gold: 0 } },
    ]),
    "each kind over its average, who has all left out",
  );
  ok(winsOf(scrollNeeds(at(2109015), data, null, read)) === 157, "champions add up");
  ok(winsOf(scrollNeeds(at(2109010), data, null, read)) === Infinity, "no Divine at stage 10");
  ok(scrollNeeds(at(2109015), data, null, read.slice(1)) === null, "one unread: not counted");
  ok(masterySeekers(farm("food"), data, null).length === 0, "a food farm seeks nobody");
  ok(foodPlaces(farm("masteries"), data, null) === 0, "a masteries farm levels no food");
}

// The by-rank counts: food only, by level against "level it to", and the
// rank-ups the plan makes from each rank (a goal champion's own is not food's).
{
  const champs = [
    { id: 1, grade: 3, level: 1 },
    { id: 2, grade: 3, level: 5 },
    { id: 3, grade: 3, level: 10 },
    { id: 4, grade: 3, level: 30 },
    { id: 5, grade: 3, level: 1 },
  ];
  const data = { champions: champs } as unknown as AccountData;
  const food = { byRank: { 3: { levelTo: 10 } } } as unknown as Parameters<typeof foodLevels>[1];
  const rankUp = (heroId: number) => ({
    heroId,
    toGrade: 4,
    materials: [],
    chickens: 0,
    missing: 0,
    silver: 0,
  });
  const levels = foodLevels(
    data,
    food,
    new Set([1, 2, 3, 4]),
    { ...bill, rankJobs: [rankUp(4), rankUp(-1), rankUp(9)] },
    new Set([9]),
  );
  ok(
    same(levels[3], { untouched: 1, partWay: 1, atLevel: 1, max: 1, maxNeeded: 2, made: 0 }) &&
      levels[4]!.made === 2,
    "food by level, the plan's rank-ups from ★3, the ★4 they make",
  );
}

{
  // The brews a plan pours, in the game's order; none known: all four.
  const row = (affinity: string | null) => ({ affinity }) as BrewRow;
  ok(BREW_ITEMS.length === 4, "four brews");
  ok(same(brewsUsed(null), BREW_ITEMS) && same(brewsUsed([]), BREW_ITEMS), "no plan: all four");
  const used = brewsUsed(["Void", "Magic", "Void", null].map(row));
  ok(
    same(used, [brewItem("Magic"), brewItem("Void")]),
    "the plan's brews once each, in order, the barrel left out",
  );
}
