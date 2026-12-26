/**
 * "Save to team" is dimmed while the team already records exactly the gear
 * it would write (`teamHoldsGear`). Made-up ids.
 */
import { teamHoldsGear, type Team } from "./optimizer/model";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`teamHoldsGear: ${what}`);
};

const team = {
  entries: {
    "1": { savedAt: 1, gear: { "1": 100, "2": 101 } },
    "2": { savedAt: 1, gear: { "1": 200 } },
  },
} as unknown as Team;

ok(teamHoldsGear(team, new Map([[1, [101, 100]]])), "the same pieces in another order are held");
ok(
  teamHoldsGear(
    team,
    new Map([
      [1, [100, 101]],
      [2, [200]],
    ]),
  ),
  "every member named holds hers",
);
ok(!teamHoldsGear(team, new Map([[1, [100]]])), "one piece short is not held");
ok(!teamHoldsGear(team, new Map([[1, [100, 101, 102]]])), "one piece more is not held");
ok(!teamHoldsGear(team, new Map([[1, [100, 999]]])), "a different piece is not held");
ok(!teamHoldsGear(team, new Map([[3, [300]]])), "a member with no entry holds nothing");
ok(!teamHoldsGear(team, new Map()), "an empty save holds nothing");
ok(!teamHoldsGear(null, new Map([[1, [100, 101]]])), "no team holds nothing");
