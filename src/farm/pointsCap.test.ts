/**
 * The XP an event target still needs (`src/farm/pointsCap.ts`). Made-up
 * points and tables.
 *
 * Run: `npm run test:unit`.
 */
import gameSurface from "../gameSurface";
import { brewsWithin, foodWithin, levelPoints, pointsOwed, xpCap } from "./pointsCap";
import type { PointRule } from "./points";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`farm/pointsCap: ${what}`);
};

const E = gameSurface.leveling.events;
const G = gameSurface.leveling.gradePrefix;
const rule = (action: string, grade: number, points: number, more = {}): PointRule => ({
  action,
  points,
  conditions: { [E.heroRuleField]: { [E.heroGradeField]: `${G}${grade}`, ...more } },
});
const rules = [rule(E.levelUpAction, 5, 6), rule(E.rankUpAction, 5, 100)];
const champ = { id: 1, grade: 5, level: 1, xp: 0, rarity: "Rare", affinity: "Magic" };
/** 1,000 XP a level. */
const table = { 4: Array<number>(39).fill(1000), 5: Array<number>(49).fill(1000) };
const cap = (missing: number, c = champ, r = rules) => xpCap([{ rules: r, missing }], c, table);

// --- The XP for the missing points ------------------------------------------
ok(cap(10) === 2000, "10 points at 6 a level are two levels");
ok(cap(10, { ...champ, xp: 300 }) === 1700, "the XP inside the level counts");
ok(cap(49 * 6) === null, "the whole rank is needed: no limit");
ok(cap(48 * 6) === 48_000, "one level short of the top is a limit");
ok(cap(10, { ...champ, grade: 4 }) === null, "a rank that scores nothing has no limit");
ok(cap(10, champ, [rule(E.levelUpAction, 5, 6, { Unknown: 1 })]) === 0, "unknown: one at a time");
ok(
  xpCap(
    [
      { rules, missing: 60 },
      { rules, missing: 6 },
    ],
    champ,
    table,
  ) === 1000,
  "the nearest target ends the farm, so it sets the limit",
);

// --- What the running events pay for a level --------------------------------
{
  const running = { state: E.runningState, rules };
  const pays = levelPoints([running, running, { state: "over", rules }], [champ]);
  ok(pays?.(1, 5).level === 12, "running events add up, others do not count");
  ok(pays?.(1, 4).rankUp === 200 && pays(1, 4).level === 0, "the rank-up pays by the rank reached");
  ok(pays?.(9, 5).level === 0, "a champion who is gone scores nothing");
  ok(levelPoints([{ ...running, rules: [] }], [champ]) === undefined, "no event pays for levels");
}

// --- Items for it -----------------------------------------------------------
ok(brewsWithin(null, 5, 1500) === 5, "no limit: every brew");
ok(brewsWithin(2000, 5, 1500) === 2 && brewsWithin(0, 5, 1500) === 1, "rounded up, at least one");
const food = [
  { id: 1, xp: 3000 },
  { id: 2, xp: 1500 },
  { id: 3, xp: 1000 },
];
const within = (n: number | null) => foodWithin(n, food).join();
ok(within(null) === "1,2,3", "no limit: all the food");
ok(within(2000) === "2,3", "the biggest that fits, then the smallest over the rest");
ok(within(0) === "3", "unknown: the smallest one");
ok(within(1000) === "3" && within(9000) === "1,2,3", "an exact fit, and too little food");

// --- What the event owes ----------------------------------------------------
const owed = (before: typeof champ, now: typeof champ) =>
  pointsOwed({ rules }, [before], [now]).points;
ok(owed(champ, { ...champ, level: 4 }) === 18, "three levels");
ok(owed(champ, { ...champ, xp: 900 }) === 0, "XP without a level scores nothing");
ok(
  owed({ ...champ, grade: 4, level: 40 }, champ) === 100,
  "a rank-up scores, its level 1 does not",
);
