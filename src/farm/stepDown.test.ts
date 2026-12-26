/**
 * The step down to a cheaper stage (`src/farm/stepDown.ts`): it steps only
 * where every stop rule counts the same, the cheapest first. Made-up event
 * ids; the stage ids are the game's (Spider's Den, Story chapter 12).
 *
 * Run: `npm run test:unit`.
 */
import type { FightPlace } from "../api";
import type { StopRule } from "./model";
import { ZERO_COUNTERS, type EventNow, type StopCounters } from "./stop";
import { placeStageId } from "../fightPlace";
import { lowerStages, stepDown, type StageGives } from "./stepDown";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`farm/stepDown: ${what}`);
};

// The stages below: the lower rungs of the list, and every rung below it.
const spider = (stageId: number): FightPlace => ({
  t: "dungeon",
  region: "spider",
  difficulty: "Hard",
  stage: stageId % 100,
  stageId,
});
const below = lowerStages(spider(2092003));
ok(below.length === 27, "Hard 3: the 25 Normal stages and Hard 1 and 2");
ok(below.includes(2099025) && below.includes(2092002), "Normal 25 and Hard 2 are below");
ok(!below.includes(2092003) && !below.includes(2092004), "never the stage itself or above");
ok(lowerStages(spider(2099001)).length === 0, "Normal 1 has nothing below");
const story: FightPlace = {
  t: "stageArea",
  area: "Story",
  region: "Region12",
  difficulty: "Brutal",
  stage: 3,
  stageId: 1123003,
};
const storyBelow = lowerStages(story);
ok(storyBelow.includes(1122003) && storyBelow.includes(1121007), "Hard and Normal of the chapter");
ok(!storyBelow.includes(1124003), "never the difficulty above");

/** The stage a step picked; null: none. */
const at = (s: StageGives | null) => placeStageId(s?.place ?? null);

const zero: StopCounters = {
  ...ZERO_COUNTERS,
  stillLeveling: 1,
};
const stage = (stageId: number, energy: number, xp: number, more: Partial<StageGives> = {}) => ({
  place: spider(stageId),
  energy,
  places: 5,
  xp,
  silver: 1000,
  potions: {},
  points: { 7: 100 },
  ...more,
});
const HERE = stage(2092003, 16, 4000);
const N20 = stage(2099020, 12, 2000);
const N10 = stage(2099010, 8, 1000);
const lower = [N10, N20];
const maxLevel: StopRule = { kind: "allMaxLevel" };
const ask = (
  rules: StopRule[],
  needs: number[],
  more: Partial<Parameters<typeof stepDown>[0]> = {},
) => stepDown({ rules, counters: zero, events: [], here: HERE, lower, needs, times: 1, ...more });

// XP aims: the cheapest stage whose XP still covers each champion.
ok(at(ask([maxLevel], [1800])) === 2099020, "1,800 XP left: Normal 20 does it");
ok(at(ask([maxLevel], [900, 1800])) === 2099020, "the one needing most decides");
ok(at(ask([maxLevel], [900])) === 2099010, "900 XP left: Normal 10, the cheapest");
ok(ask([maxLevel], [3000]) === null, "3,000 XP left: no lower stage does it");
ok(
  at(ask([maxLevel], [3000], { times: 2 })) === 2099020,
  "a Super Raid at the lower stage doubles its XP too",
);
ok(ask([{ kind: "battles", count: 9 }], []) === null, "nobody levels, no rule met: no step");
ok(
  stepDown({
    rules: [maxLevel],
    counters: zero,
    events: [],
    here: HERE,
    lower: [{ ...N10, places: 4 }],
    needs: [500],
    times: 1,
  }) === null,
  "a stage that takes fewer champions is no step",
);
ok(
  stepDown({
    rules: [maxLevel],
    counters: zero,
    events: [],
    here: HERE,
    lower: [{ ...N10, energy: 16 }],
    needs: [500],
    times: 1,
  }) === null,
  "a stage as dear is no step",
);

// Event points: as many per battle, or the rule met all the same.
const target: StopRule = { kind: "eventTarget", eventId: 7, points: 1000 };
const ev = (points: number): EventNow[] => [{ id: 7, ended: false, points, milestones: [] }];
const scoring = [
  { ...N10, points: { 7: 40 } },
  { ...N20, points: { 7: 60 } },
];
const points = (have: number, needs: number[]) =>
  stepDown({
    rules: [maxLevel, target],
    counters: zero,
    events: ev(have),
    here: HERE,
    lower: scoring,
    needs,
    times: 1,
  });
ok(points(0, [900]) === null, "fewer points and far from the target: no step");
ok(
  at(points(950, [900])) === 2099020,
  "50 points left: Normal 10's 40 do not meet it, Normal 20's 60 do",
);
ok(at(points(970, [900])) === 2099010, "30 points left: Normal 10 meets it");
ok(
  stepDown({
    rules: [target],
    counters: zero,
    events: ev(0),
    here: HERE,
    lower: [{ ...N10, points: { 7: 100 } }],
    needs: [],
    times: 1,
  }) === null,
  "as many points but nobody levels and nothing met: no step",
);
ok(
  at(
    stepDown({
      rules: [target],
      counters: zero,
      events: ev(990),
      here: HERE,
      lower: [{ ...N10, points: { 7: 10 } }],
      needs: [],
      times: 1,
    }),
  ) === 2099010,
  "an event farm's last battle steps down where it meets the target",
);
ok(
  stepDown({
    rules: [maxLevel, target],
    counters: zero,
    events: ev(990),
    here: HERE,
    lower: [{ ...N10, points: { 7: null } }],
    needs: [500],
    times: 1,
  }) === null,
  "points not known at the lower stage: no step",
);

// Silver and drops: the same.
const silver: StopRule = { kind: "silverGained", count: 10_000 };
const withSilver = (gained: number) =>
  stepDown({
    rules: [maxLevel, silver],
    counters: { ...zero, silverGained: gained },
    events: [],
    here: HERE,
    lower: [{ ...N10, silver: 400 }],
    needs: [500],
    times: 1,
  });
ok(withSilver(0) === null, "less silver and far from the rule: no step");
ok(at(withSilver(9700)) === 2099010, "300 silver left: the lower stage meets it");
const drops: StopRule = { kind: "potionsGained", counts: { Orb_VoidLow: 3 } };
const withDrops = (gained: number, perWin: number) =>
  stepDown({
    rules: [maxLevel, drops],
    counters: { ...zero, potionsGained: { Orb_VoidLow: gained } },
    events: [],
    here: { ...HERE, potions: { Orb_VoidLow: 2 } },
    lower: [{ ...N10, potions: { Orb_VoidLow: perWin } }],
    needs: [500],
    times: 1,
  });
ok(withDrops(0, 1) === null, "fewer drops, three left: no step");
ok(at(withDrops(2, 1)) === 2099010, "one left: the lower stage's one meets it");
ok(at(withDrops(0, 2)) === 2099010, "as many drops per win: a step");
// Battles, time and losses count no gain.
ok(
  at(ask([maxLevel, { kind: "battles", count: 3 }, { kind: "lossesInRow", count: 3 }], [500])) ===
    2099010,
  "a battle count, losses: no hold on the step",
);
