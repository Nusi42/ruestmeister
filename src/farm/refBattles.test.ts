/**
 * Reference battles for turn rules (`src/farm/refBattles.ts`): a past
 * battle counts only with the very same team, gear, stage (and so
 * difficulty) and turn rule. Made-up ids.
 *
 * Run: `npm run test:unit`.
 */
import gameSurface from "../gameSurface";
import type { PointRule } from "./points";
import { addRef, gearOf, refPerWin, ruleOf, teamOf, type RefKey } from "./refBattles";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`farm/refBattles: ${what}`);
};

const E = gameSurface.leveling.events;
const rule = (min: number) =>
  ({
    action: E.dungeonTurnAction,
    points: 0,
    conditions: { [E.turnRuleField]: { MinPoints: min } },
  }) as PointRule;

const pieces = [
  { id: 101, level: 16, ascendLevel: 0, owner: 1 },
  { id: 102, level: 12, ascendLevel: 1, owner: 1 },
  { id: 201, level: 16, ascendLevel: 0, owner: 2 },
  { id: 301, level: 0, ascendLevel: 0, owner: null },
];
const team = [2, 1];
const key: RefKey = {
  stage: 1010,
  team: teamOf(team),
  gear: gearOf(team, pieces),
  rule: ruleOf(rule(4)),
};

// The first battle makes the reference; the next ones move its average.
const one = addRef([], key, 1, 30);
ok(refPerWin(one, key) === 30, "after the first won battle its points count");
const two = addRef(one, key, 2, 90);
ok(two.length === 1 && refPerWin(two, key) === 40, "later wins of the same team join its average");
ok(refPerWin([], key) === null, "nothing played: no estimate");

// The slot order does not make another team; anything else does.
ok(refPerWin(two, { ...key, team: teamOf([1, 2]) }) === 40, "the same champions in another order");
ok(refPerWin(two, { ...key, team: teamOf([1, 3]) }) === null, "another team: no match");
ok(refPerWin(two, { ...key, stage: 1011 }) === null, "another stage or difficulty: no match");
ok(refPerWin(two, { ...key, rule: ruleOf(rule(5)) }) === null, "another turn table: no match");
const upgraded = pieces.map((p) => (p.id === 102 ? { ...p, level: 16 } : p));
ok(
  refPerWin(two, { ...key, gear: gearOf(team, upgraded) }) === null,
  "an upgraded piece: no match",
);
const swapped = pieces.map((p) => (p.id === 301 ? { ...p, owner: 2 } : p));
ok(refPerWin(two, { ...key, gear: gearOf(team, swapped) }) === null, "a piece put on: no match");
ok(
  gearOf(team, [...pieces].reverse()) === key.gear,
  "the gear text does not hang on the vault's order",
);
// Another team's battles stand apart.
const other = addRef(two, { ...key, team: [1, 3] }, 1, 10);
ok(other.length === 2 && refPerWin(other, key) === 40, "another team's battles stay apart");
