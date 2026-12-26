// How far an upgrade goes toward an event's points (`src/upgradeStop.ts`).
import type { GameEvent } from "./api";
import gameSurface from "./gameSurface";
import { type BridgeArtifact, decodePiece } from "./optimizer/model";
import { goalReached, nextLevel, rollsLanded, upgradesScore } from "./upgradeStop";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`upgradeStop: ${what}`);
};
const E = gameSurface.leveling.events;

const rule = (points: number, level?: number) => ({
  action: E.gearUpgradeAction,
  points,
  conditions: level == null ? {} : { [E.gearRuleField]: { [E.gearLevelField]: level } },
});
const event = (rules: GameEvent["rules"], points = 0): GameEvent => ({
  id: 7,
  title: "",
  state: E.runningState,
  startsAt: null,
  endsAt: null,
  points,
  milestones: [],
  rules,
  farmable: true,
});
const goal = [{ eventId: 7, points: 100 }];
const pays = event([rule(0, 1), rule(10, 4), rule(20, 8), rule(40, 12)]);

ok(upgradesScore(pays), "a rule that pays for an upgrade");
ok(!upgradesScore(event([rule(0, 4)])), "a rule of 0 points pays nothing");
ok(nextLevel(0, 12, goal, [pays]) === 4, "to the first level that pays, past those that do not");
ok(nextLevel(5, 12, goal, [pays]) === 8, "from inside a step");
ok(nextLevel(0, 3, goal, [pays]) === 3, "never past the target");
ok(nextLevel(12, 16, goal, [pays]) === 16, "no level left that pays");
ok(nextLevel(0, 12, goal, [event([rule(5)])]) === 1, "a rule without a level pays for each");
ok(nextLevel(0, 12, [], [pays]) === 12, "no goal: straight to the target");
ok(goalReached(goal, [pays]) === null, "short of the goal");
ok(goalReached(goal, [{ ...pays, points: 100 }]) === goal[0], "reached");

const stat = (id: number, level: number, isAbsolute = 1) => ({
  id,
  isAbsolute,
  level,
  statValue: 1000 * (level + 1),
  mValue: 0,
  glyphValue: 0,
});
const at = (level: number, secondary: ReturnType<typeof stat>[]) =>
  decodePiece(
    {
      id: 1,
      kindId: 4,
      setKindId: 1,
      rankId: 6,
      rarityId: 3,
      level,
      readOnly: false,
      primary: stat(4, 0),
      secondary,
    } as unknown as BridgeArtifact,
    null,
  );
const landed = (a: ReturnType<typeof at>, b: ReturnType<typeof at>) =>
  rollsLanded(a, b)
    .map((r) => `${r.milestone} ${r.statKey}${r.unlocked ? " opened" : ""}`)
    .join();
const fresh = at(0, [stat(1, 0), stat(2, 0, 0)]);
ok(landed(fresh, at(3, [stat(1, 0), stat(2, 0, 0)])) === "", "no milestone passed, no roll");
ok(landed(fresh, at(4, [stat(1, 0), stat(2, 1, 0)])) === "4 2:pct", "a substat raised");
ok(
  landed(fresh, at(5, [stat(1, 0), stat(2, 0, 0), stat(5, 0, 0)])) === "4 5:pct opened",
  "a substat opened",
);
ok(
  landed(fresh, at(8, [stat(1, 0), stat(2, 0, 0), stat(12, 1, 0)])) ===
    "-1 12:pct opened,-1 12:pct",
  "two at once: which level is unknown, an accessory's own stat counts",
);
ok(
  landed(fresh, at(8, [stat(1, 0), stat(2, 1, 0)])) === "",
  "counts that do not add up say nothing",
);
console.log("upgradeStop: ok");
