/**
 * The farm page's stored documents (`src/farm/store.ts`): the live
 * shape loads as it was saved, nothing stored loads as the defaults, a
 * missing field takes its default, and a part that does not read whole is
 * dropped or defaulted.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import {
  decodeFarmRuns,
  decodeFarms,
  decodeFoodSettings,
  defaultFarmRun,
  defaultFoodSettings,
  keptRuns,
  runsWith,
  withScrollList,
} from "./store";
import type { AccountData } from "../optimizer/model";
import { normalizeFightPlace } from "../plans";
import type { Farm, FarmRunRecord } from "./model";
import type { FarmRuns } from "./store";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`FAIL: ${what}`);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Round-trips through JSON so number-keyed records compare by value. */
const json = (v: unknown): unknown => JSON.parse(JSON.stringify(v));

const PLACE = normalizeFightPlace({
  t: "stageArea",
  area: "Story",
  region: "Region12",
  difficulty: "Brutal",
  stage: 3,
  stageId: 9001,
})!;

// The live shape, every field away from its default, loads as saved.
const FARM: Farm = {
  id: "farm-a",
  place: PLACE,
  team: { teamId: "team-1", members: [11, 12], fill: "food" },
  goals: [
    { kind: "champion", heroId: 11, grade: 3, level: 30, ascension: 3 },
    { kind: "stock", grade: 2, count: 4 },
  ],
  scrollsFor: [13],
  stop: [
    { kind: "battles", count: 50 },
    { kind: "eventPoints", eventId: 9, milestone: 2 },
    { kind: "goalsMet" },
  ],
  superRaid: true,
};
const farmsLive = {
  farm: FARM,
  run: {
    energy: 3000,
    refill: { flasks: 10, packs: true, gems: 80 },
    gear: {
      upgrade: { on: true, to: 8, bySellfile: false },
      sell: { on: true, order: "sellThenUpgrade" },
    },
    eventGoals: [{ eventId: 9, points: 600 }],
    brews: { use: "own" },
    newFood: true,
    shutdownOn: ["done", "limit", "failed"],
    shutdownLocked: true,
    stepDown: true,
  },
};
ok(same(json(decodeFarms(json(farmsLive))), farmsLive), "the live farms document loads as saved");
{
  // A run stored before the tick has no field: off.
  const old = json(farmsLive) as { run: { newFood?: boolean } };
  delete old.run.newFood;
  ok(decodeFarms(old).run.newFood === false, "a stored run without newFood reads as off");
}
{
  // A run stored before the shut-down setting never shuts down; a foreign end is dropped.
  const old = json(farmsLive) as { run: { shutdownOn?: unknown } };
  delete old.run.shutdownOn;
  ok(same(decodeFarms(old).run.shutdownOn, []), "a stored run without shutdownOn never shuts down");
  old.run.shutdownOn = ["you", "failed"];
  ok(same(decodeFarms(old).run.shutdownOn, ["failed"]), "Stop is never a shut-down end");
  // A run stored before the tick for a locked Windows has no field: off.
  const unforced = json(farmsLive) as { run: { shutdownLocked?: boolean } };
  delete unforced.run.shutdownLocked;
  ok(!decodeFarms(unforced).run.shutdownLocked, "a stored run never forces a locked PC off");
  // A run stored before the step down has no field: off.
  const older = json(farmsLive) as { run: { stepDown?: boolean } };
  delete older.run.stepDown;
  ok(decodeFarms(older).run.stepDown === false, "a stored run without stepDown reads as off");
}
{
  // A goal stored before the ascension target has none; a step past the top rank is none.
  const goalAsc = (ascension: unknown) => {
    const g = decodeFarms({
      ...farmsLive,
      farm: { ...FARM, goals: [{ kind: "champion", heroId: 11, grade: 3, level: 30, ascension }] },
    }).farm?.goals[0];
    return g?.kind === "champion" ? g.ascension : "gone";
  };
  ok(goalAsc(undefined) === null, "a goal without an ascension asks for none");
  ok(goalAsc(0) === null && goalAsc(7) === null, "0 and a step past rank 6 ask for none");
  ok(goalAsc(6) === 6, "ascension 6 loads");
}
{
  // A rank tops at its own level: ★4 at 40.
  const g = decodeFarms({
    ...farmsLive,
    farm: { ...FARM, goals: [{ kind: "champion", heroId: 11, grade: 4, level: 50 }] },
  }).farm?.goals[0];
  ok(g?.kind === "champion" && g.level === 40, "a goal past its rank's top level loads at the top");
}
ok(
  decodeFarms({ ...farmsLive, farm: { ...FARM, way: "best" } }).farm?.way === "best",
  "Best move loads",
);
ok(
  decodeFarms({ ...farmsLive, farm: { ...FARM, way: "plan" } }).farm?.way === undefined,
  "a foreign way is auto",
);
ok(decodeFarms(farmsLive).farm?.way === undefined, "no way stored is auto");
ok(
  same(decodeFarms({ ...farmsLive, farm: { ...FARM, levelFood: false } }).farm, FARM),
  "the old `levelFood` is dropped",
);
const withEvery = json(farmsLive) as { run: { gear: { sell: object } } };
withEvery.run.gear.sell = { ...withEvery.run.gear.sell, every: { kind: "battles", count: 20 } };
ok(same(json(decodeFarms(withEvery)), farmsLive), "the old `every` of the gear is dropped");
const oldUpgrade = (to: unknown) =>
  decodeFarms({ run: { gear: { upgrade: { on: true, to } } } }).run.gear.upgrade;
ok(
  same(oldUpgrade("sellfileCheck"), { on: true, to: 12, bySellfile: true }),
  "the old level by the sellfile is +12 by the sellfile",
);
ok(same(oldUpgrade(8), { on: true, to: 8, bySellfile: true }), "an old level keeps its checks");
// A farm that plays what the game has open keeps its potions: its stored
// place is not where it plays. Null flasks and gems are no limit.
const gameLive = {
  farm: {
    ...FARM,
    fromGame: true,
    stays: { 11: true, 12: false },
    stop: [{ kind: "potionsGained", counts: { Orb_VoidLow: 5 } }],
  },
  run: { ...farmsLive.run, refill: { flasks: null, packs: false, gems: null } },
};
const gameRead = decodeFarms(json(gameLive));
ok(same(json(gameRead.run), gameLive.run), "no limit on flasks and gems loads as saved");
ok(gameRead.farm?.fromGame === true, "a farm from the game loads as one");
ok(same(gameRead.farm?.stays, gameLive.farm.stays), "who stays loads as saved");
ok(same(gameRead.farm?.stop, gameLive.farm.stop), "its potions stay asked for");
ok(
  decodeFarms({ ...gameLive, farm: { ...gameLive.farm, fromGame: false } }).farm?.stop.length === 0,
  "a farm at its own place drops potions that place has not",
);
const noRefill = decodeFarms({ run: { refill: {} } }).run.refill;
ok(noRefill.flasks === 0 && noRefill.gems === 0, "missing flasks and gems take none");
const foodLive = {
  ...defaultFoodSettings(),
  byRank: {
    ...defaultFoodSettings().byRank,
    3: { use: "xp", levelTo: null, rankUp: true, keep: 2 },
  },
  rarities: ["Common"],
  lastCopy: ["Epic", "Mythical"],
  never: { ...defaultFoodSettings().never, vault: false, reserve: true },
  ignoredFusions: [9],
  chickens: { keep: { 2: null, 3: 1, 4: 2, 5: 3 }, first: true },
  xpWasteMax: 10,
  brews: { keep: { Magic: 4, Force: 0, Spirit: null, Void: 1 }, barrels: 2, barrelFrom: 40 },
};
ok(
  same(json(decodeFoodSettings(json(foodLive))), json(foodLive)),
  "the live food settings load as saved",
);
// Missing fields take the defaults.
ok(
  same(decodeFarms({ farm: { id: "f", place: PLACE } }).farm, {
    id: "f",
    place: PLACE,
    team: { members: [], fill: "none" },
    goals: [],
    scrollsFor: [],
    stop: [],
    superRaid: false,
  }),
  "a farm missing its fields: no team, goals or rules",
);
// Void Keep stage 1 drops only lesser potions: any other would never be
// gained, and the farm would never end.
const keep = normalizeFightPlace({ t: "dungeon", region: "voidKeep", stage: 1, stageId: 2019001 });
const potionFarm = (counts: unknown) =>
  decodeFarms({ farm: { id: "f", place: keep, stop: [{ kind: "potionsGained", counts }] } }).farm
    ?.stop;
ok(
  same(potionFarm({ Orb_VoidLow: 5, Orb_VoidHigh: 2, Orb_MagicLow: 1 }), [
    { kind: "potionsGained", counts: { Orb_VoidLow: 5 } },
  ]),
  "only potions the stage drops are kept",
);
ok(same(potionFarm({ Orb_VoidHigh: 2, Orb_VoidLow: 0 }), []), "no potion left: no rule");
// A stored run that does not say to sell sells nothing and stays on its
// stage; the rest is the default.
const { gear: newGear, ...newRun } = defaultFarmRun();
const SELLS_NOTHING = {
  ...newRun,
  stepDown: false,
  gear: { ...newGear, sell: { ...newGear.sell, on: false } },
};
const storedRun = (run: unknown) => {
  const { gear, ...rest } = decodeFarms({ farm: null, run }).run;
  return { ...rest, gear };
};
ok(
  same(storedRun({}), SELLS_NOTHING),
  "an empty run is the default, but sells nothing and stays on its stage",
);
ok(same(decodeFoodSettings({}), defaultFoodSettings()), "an empty food document is the default");
const kept = decodeFoodSettings({
  brews: { keep: { Magic: 4, Force: 0, Fire: 9, Void: null }, barrels: 2 },
});
ok(
  same(kept.brews, {
    keep: { Magic: 4, Force: 0, Spirit: null, Void: null },
    barrels: 2,
    barrelFrom: 60,
  }),
  "brews kept per affinity the game knows (empty: all), XP Barrels kept",
);
const fused = decodeFoodSettings({ never: { fusion: false }, ignoredFusions: [9, "x"] });
ok(!fused.never.fusion && same(fused.ignoredFusions, [9]), "fusion rule and ignored fusions");

ok(
  decodeFoodSettings({ never: { inTeam: false } }).never.locked &&
    !decodeFoodSettings({ never: { locked: false } }).never.locked,
  "a document without the lock rule keeps locked champions out; a stored off stays off",
);

// Nothing stored: no farms, the default run, the default food.
{
  // A masteries farm from before the list gets everyone who lacks
  // masteries; a list already there, an empty one too, stays.
  const hero = { id: 21, grade: 6, masteryIds: [], inStorage: false, inReserve: false };
  const data = { champions: [hero] } as unknown as AccountData;
  const at = (fill: string, scrollsFor?: number[], place: unknown = PLACE) =>
    decodeFarms(withScrollList({ farm: { id: "f", place, team: { fill }, scrollsFor } }, data)).farm
      ?.scrollsFor;
  ok(same(at("masteries"), [21]), "no list: everyone who lacks masteries");
  ok(same(at("masteries", []), []), "an emptied list stays empty");
  ok(same(at("food"), []), "a food farm gets none");
  const minotaur = { t: "dungeon", region: "minotaur", stage: 15, stageId: 2109015 };
  ok(same(at("food", undefined, minotaur), [21]), "but at the Minotaur it farms masteries");
}
ok(same(decodeFarms(null), { farm: null, run: defaultFarmRun() }), "no farms document");
ok(same(decodeFoodSettings(undefined), defaultFoodSettings()), "no food document");
const food = defaultFoodSettings();
const FOOD_RANKS_ALL = [1, 2, 3, 4, 5, 6] as const;
ok(
  same(
    FOOD_RANKS_ALL.map((r) => [food.byRank[r].use, food.byRank[r].levelTo]),
    [
      ["xp", null],
      ["xp", null],
      ["rankUp", 10],
      ["rankUp", 21],
      ["rankUp", 25],
      ["none", null],
    ],
  ),
  "★1–★2 XP food, ★3–★5 rank-up food to 10, 21, 25, ★6 not food",
);
ok(
  Object.entries(food.never).every(([k, v]) => v === (k !== "reserve")),
  "every never rule on but the Reserve Vault",
);
ok(
  !food.chickens.first && same(food.chickens.keep, { 2: 0, 3: 0, 4: 20, 5: 25 }),
  "chickens: ★2–★3 may all go, 20 ★4 and 25 ★5 stay, only to fill a gap",
);
ok(same(food.rarities, ["Common", "Uncommon"]), "Common and Uncommon");
const six = decodeFoodSettings({ byRank: { 6: { use: "rankUp" } } });
ok(six.byRank[6].use === "none", "★6 is never rank-up food");
ok(
  decodeFoodSettings({ byRank: { 6: { use: "xp" } } }).byRank[6].use === "xp",
  "★6 may be XP food",
);
const anyChicken = decodeFoodSettings({ chickens: { keep: { 2: null, 3: "x" } } });
ok(
  anyChicken.chickens.keep[2] === null && anyChicken.chickens.keep[3] === 0,
  "chickens: null keeps all, junk falls back",
);
ok(
  FOOD_RANKS_ALL.every((r) => !food.byRank[r].rankUp && food.byRank[r].keep === 0),
  "no auto rank-up, no food floor",
);
const sixUp = decodeFoodSettings({ byRank: { 5: { rankUp: true, keep: 2 }, 6: { rankUp: true } } });
ok(sixUp.byRank[5].rankUp && sixUp.byRank[5].keep === 2, "rank-up and floor read");
ok(!sixUp.byRank[6].rankUp, "★6 never ranks up");
ok(
  same(newGear, {
    upgrade: { on: false, to: 8, bySellfile: true },
    sell: { on: true, order: "sellThenUpgrade" },
  }),
  "new gear is sold by the sellfile, not upgraded",
);

// What does not read whole.
ok(decodeFarms({ farm: { ...FARM, id: "" } }).farm === null, "no id is no farm");
ok(decodeFarms({ farm: { ...FARM, place: null } }).farm === null, "no place is no farm");
const broken = decodeFarms({
  farm: {
    ...FARM,
    id: "half",
    stop: [{ kind: "battles" }, { kind: "nope" }, { kind: "goalsMet" }],
    goals: [{ kind: "champion", heroId: 1, grade: 9, level: 1 }],
    team: { members: [1, "x", -2, 2.5] },
  },
  run: { energy: -1, gear: { sell: { order: "nope" } } },
});
ok(same(broken.farm?.stop, [{ kind: "goalsMet" }]), "a rule missing its number is dropped");
ok(broken.farm?.goals.length === 0, "a goal past ★6 is dropped");
ok(same(broken.farm?.team.members, [1]), "only hero ids");
ok(
  same(storedRun({ energy: -1, gear: { sell: { order: "nope" } } }), SELLS_NOTHING),
  "a run field that does not read is the default",
);
const goals = decodeFarms({
  run: {
    eventGoals: [
      { eventId: 9, points: 250 },
      { eventId: 9, points: 600 },
      { eventId: 4, points: 0 },
      { eventId: "x", points: 100 },
    ],
  },
}).run.eventGoals;
ok(same(goals, [{ eventId: 9, points: 250 }]), "one whole pick per event");
const partFood = decodeFoodSettings({ byRank: { 3: { use: "xp" } }, never: { masteries: false } });
ok(partFood.byRank[3].use === "xp" && partFood.byRank[3].levelTo === 10, "rank rule field-wise");
ok(
  !partFood.never.masteries && same(partFood.lastCopy, defaultFoodSettings().lastCopy),
  "never rules field-wise; no last-copy list takes the default",
);
ok(
  same(decodeFoodSettings({}).lastCopy, ["Rare", "Epic", "Legendary", "Mythical"]),
  "no last-copy list keeps Rare and up",
);
ok(
  same(decodeFoodSettings({ lastCopy: ["Epic", 3] }).lastCopy, ["Epic", "Mythical"]),
  "the list as stored, Mythical always in",
);
ok(
  same(decodeFoodSettings({ rarities: ["Common", "Mythical"] }).rarities, ["Common"]),
  "Mythical is never food",
);

// The farm runs: the live shape loads as saved, nothing stored is no runs,
// a record that does not read whole is dropped.
const RUN: FarmRunRecord = {
  id: "run-1",
  startedMs: 1800000000000,
  endedMs: 1800003600000,
  ending: "limit",
  why: "energy",
  farms: [
    {
      farmId: "farm-a",
      name: "Food to rank 3",
      battles: 12,
      won: 11,
      energy: 96,
      end: "rule",
      rule: { kind: "battles", count: 12 },
      short: null,
      missing: [{ grade: 3, count: 2 }],
      spent: [
        {
          hero: { id: 4, typeId: 40, grade: 3, level: 30 },
          silver: 900,
          k: "rankUp",
          toGrade: 4,
          food: [{ id: 5, typeId: 50, grade: 3, level: 1 }],
          chickens: 2,
        },
        {
          hero: { id: 4, typeId: 40, grade: 4, level: 1 },
          silver: 100,
          k: "fed",
          food: [{ id: 6, typeId: 50, grade: 1, level: 1 }],
        },
        {
          hero: { id: 4, typeId: 40, grade: 4, level: 2 },
          silver: 10,
          k: "brewed",
          affinity: null,
          count: 1,
        },
      ],
      rankUpsWaiting: 1,
      gear: { upgraded: 2, sold: 3, silverSpent: 400, silverEarned: 500 },
      refill: { flasks: 2, packs: 1, gems: 40, energy: 2100 },
      scrolls: [{ hero: { id: 4, typeId: 40, grade: 6, level: 60 }, got: { Bronze: 24, Gold: 6 } }],
      refs: [
        {
          stage: 2062010,
          team: [4, 5],
          gear: "4:11.16.0|5:",
          rule: '["T",{}]',
          wins: 6,
          points: 330,
        },
      ],
    },
  ],
  silver: { start: 1000, end: 2000 },
  items: [{ item: "Mystery", count: 2 }],
  champions: [{ id: 7, typeId: 70, grade: 3, level: 1 }],
  team: [{ id: 4, typeId: 40, grade: 4, level: 2 }],
  log: [
    { atMs: 1800000000000, k: "started", count: 1 },
    {
      atMs: 1800000060000,
      k: "swap",
      farm: 0,
      out: [4],
      in: [5],
      who: [
        { id: 4, typeId: 40, grade: 3, level: 30 },
        { id: 5, typeId: 50, grade: 1, level: 1 },
      ],
    },
    {
      atMs: 1800000120000,
      k: "gearBattle",
      farm: 0,
      pieces: [
        {
          id: 9,
          set: 1,
          slot: 1,
          rank: 6,
          rarity: 4,
          level: 8,
          ascendLevel: 0,
          requiredFaction: 0,
          did: ["dropped", "upgraded"],
        },
      ],
    },
    {
      atMs: 1800003500000,
      k: "battleOutOf",
      farm: 0,
      outOf: { resource: "Energy", need: 16, have: 3 },
    },
    { atMs: 1800003600000, k: "ended", ending: "limit", why: "energy" },
  ],
};
const runsLive: FarmRuns = { list: [RUN] };
ok(same(decodeFarmRuns(json(runsLive)), runsLive), "the live farm runs load as saved");
ok(same(decodeFarmRuns(null), { list: [] }), "no runs document");
// A record from before the spends were kept: none, and no silver.
const {
  silver: _silver,
  items: _items,
  champions: _champions,
  team: _team,
  log: _log,
  ...bare
} = RUN;
const { spent: _spent, scrolls: _scrolls, refs: _refs, ...bareFarm } = RUN.farms[0]!;
const oldRun = decodeFarmRuns({ list: [{ ...bare, farms: [{ ...bareFarm, usedUp: [] }] }] });
ok(
  same(oldRun.list[0]!.farms[0]!.spent, []) && oldRun.list[0]!.silver.start === null,
  "an older record has no spends and no silver",
);
ok(
  oldRun.list[0]!.items === null && oldRun.list[0]!.champions === null,
  "an older record does not know what it farmed",
);
ok(same(oldRun.list[0]!.farms[0]!.scrolls, []), "an older record has no scrolls");
ok(same(oldRun.list[0]!.farms[0]!.refs, []), "an older record has no reference battles");
ok(oldRun.list[0]!.log === null, "an older record has no log");
ok(oldRun.list[0]!.team === null, "an older record does not know who played");
const badLog = decodeFarmRuns({
  list: [
    { ...RUN, log: [{ atMs: 1, k: "nope" }, { k: "started" }, { atMs: 2, k: "flask", count: 5 }] },
  ],
});
ok(
  same(badLog.list[0]!.log, [{ atMs: 2, k: "flask", count: 5 }]),
  "a log line that does not read is dropped",
);
// One line per action, as stored before the one line per battle.
const PIECE_BEFORE = {
  id: 9,
  set: 1,
  slot: 1,
  rank: 6,
  rarity: 4,
  level: 0,
  ascendLevel: 0,
  requiredFaction: 0,
};
const actionLines = decodeFarmRuns({
  list: [{ ...RUN, log: [{ atMs: 4, k: "gearSold", farm: 0, pieces: [PIECE_BEFORE] }] }],
});
ok(
  same(actionLines.list[0]!.log, [
    { atMs: 4, k: "gearBattle", farm: 0, pieces: [{ ...PIECE_BEFORE, did: ["sold"] }] },
  ]),
  "an old line of one gear action becomes a battle line of that action",
);
const badPiece = decodeFarmRuns({
  list: [{ ...RUN, log: [{ atMs: 3, k: "gearBattle", pieces: [{ id: 1, set: 1 }] }] }],
});
ok(same(badPiece.list[0]!.log![0]!.pieces, []), "a piece of a line that does not read is dropped");
const DAY = 86_400_000;
ok(keptRuns([RUN], RUN.endedMs + 59 * DAY, undefined).length === 1, "60 days by default");
ok(keptRuns([RUN], RUN.endedMs + 61 * DAY, undefined).length === 0, "an older run goes");
ok(keptRuns([RUN], RUN.endedMs + 5 * DAY, 4).length === 0, "the setting's own days");
const again = { ...RUN, why: null, log: [] };
ok(
  same(runsWith([RUN, { ...RUN, id: "other" }], again, undefined), [
    again,
    { ...RUN, id: "other" },
  ]),
  "a run written again replaces itself",
);
const runs = decodeFarmRuns({
  list: [{ id: "x" }, { ...RUN, farms: [{ farmId: "" }, { farmId: "f", end: "?" }] }],
});
ok(runs.list.length === 1, "a record without a start or an end is dropped");
ok(
  runs.list[0].farms.length === 1 && runs.list[0].farms[0].end === "notReached",
  "a farm without an id is dropped, an unknown end is not reached",
);
ok(decodeFarms({ run: { energy: null } }).run.energy === null, "null is no limit");
ok(decodeFarms({ run: { energy: 300 } }).run.energy === 300, "a number stays");
ok(decodeFarms({ run: {} }).run.energy === defaultFarmRun().energy, "no number is the default");
