/**
 * How a routine run ended, for its shut-down setting,
 * and the loader's default for a routine saved before it.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import {
  arenaLegs,
  arenaStepAt,
  avoidRulesOf,
  decodeRoutines,
  legFor,
  newArenaRoutineStep,
  newRoutine,
  oneArenaBattle,
  onlyStepOf,
  routineEndOf,
} from "./routine";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`FAIL: ${what}`);
}

ok(routineEndOf(["done", "done"]) === "done", "every step played");
ok(routineEndOf(["done", "cantStart"]) === "cantStart", "a step that could not start");
ok(routineEndOf(["cantStart", "failed", "done"]) === "failed", "a failed step counts first");
ok(routineEndOf([]) === "done", "nothing to play is done");
ok(routineEndOf(["done", "you"]) === null, "a step the user ended never shuts down");

const old = decodeRoutines({ list: [{ id: "r", steps: [] }] });
ok(old.list[0]!.shutdownOn.length === 0, "a routine saved before never shuts down");
const kept = decodeRoutines({
  list: [{ id: "r", steps: [], shutdownOn: ["failed", "x", "done"] }],
});
ok(kept.list[0]!.shutdownOn.join() === "done,failed", "known ends kept, in order");
ok(!old.list[0]!.shutdownLocked, "a routine saved before never forces a locked PC off");
ok(
  decodeRoutines({ list: [{ id: "r", steps: [], shutdownLocked: true }] }).list[0]!.shutdownLocked,
  "the tick for a locked Windows is kept",
);
// The arena leg's battle limit reads as every leg's: whole minutes, at least 1.
const limitOf = (maxMinutes: unknown) => {
  const step = decodeRoutines({
    list: [{ id: "r", steps: [{ k: "arena", kind: "classic", maxMinutes }] }],
  }).list[0]!.steps[0]!;
  return step.k === "arena" ? step.maxMinutes : "not arena";
};
ok(limitOf(2.5) === 3, "a fraction rounds to whole minutes");
ok(limitOf(0) === 1, "at least one minute");
ok(limitOf(null) === null, "a stored null is no limit");
// "Play only this step": that step alone, set aside or not; the PC stays on
// unless asked, the gear setting rides along.
const two = decodeRoutines({
  list: [
    {
      id: "r",
      restoreGear: true,
      shutdownOn: ["done"],
      steps: [
        { id: "a", k: "arena", kind: "classic" },
        { id: "b", k: "arena", kind: "tagTeam", skipped: true },
      ],
    },
  ],
}).list[0]!;
const only = onlyStepOf(two, "b", false)!;
ok(only.steps.length === 1 && only.steps[0]!.id === "b", "only that step plays");
ok(!only.steps[0]!.skipped, "a set-aside step plays when asked alone");
ok(only.shutdownOn.length === 0 && only.restoreGear, "PC stays on, gear goes back");
ok(onlyStepOf(two, "a", true)!.shutdownOn.join() === "done", "shut down when asked");
ok(onlyStepOf(two, "gone", false) === null, "a step that is gone plays nothing");
// The leg's hidden teams: a leg saved before hides none.
const hiddenOf = (extra: object) => {
  const step = decodeRoutines({
    list: [{ id: "r", steps: [{ k: "arena", kind: "classic", teamIds: [5], ...extra }] }],
  }).list[0]!.steps[0]!;
  return step.k === "arena" ? step.hiddenTeamIds.join() : "not arena";
};
ok(hiddenOf({}) === "", "an old leg hides no team");
ok(hiddenOf({ hiddenTeamIds: [7, "x", 9] }) === "7,9", "hidden team ids kept");
// Pre-play is a setting of its own; the store moves the old
// shapes (`migrations.rs`, step 35), so only the live words are read.
const stepOf = (step: object) =>
  decodeRoutines({ list: [{ id: "r", steps: [step] }] }).list[0]!.steps[0]!;
{
  const team = stepOf({
    k: "team",
    teamId: "t",
    how: { way: "plan", superRaid: false, prePlay: "on", search: { turns: 8 } },
  });
  ok(
    team.k === "team" && team.how.way === "plan" && team.how.prePlay === "on",
    "a team step keeps its way and pre-play",
  );
  ok(team.k === "team" && !("search" in team.how), "…a search beside it is not kept");
  const arena = stepOf({
    k: "arena",
    kind: "classic",
    teamIds: [5, 6],
    prePlay: { 5: "search", 6: { turns: 4 } },
  });
  ok(
    arena.k === "arena" && arena.prePlay["5"] === "search" && arena.prePlay["6"] === "off",
    "a Classic leg's pre-play per team; a foreign value off",
  );
}

// ── the arena legs of every routine, and one battle on a leg ────────────────
{
  const leg = (skipped = false) => ({ ...newArenaRoutineStep("classic"), skipped });
  const a = { ...newRoutine("A"), steps: [leg()] };
  const b = { ...newRoutine("B"), steps: [leg(true), leg()] };
  const rs = { list: [a, b], currentId: b.id };
  ok(
    arenaLegs(rs, "classic")
      .map((l) => l.step.id)
      .join() === [b.steps[1]!.id, a.steps[0]!.id].join(),
    "the shown routine's legs first, a skipped one never",
  );
  const at = { routineId: a.id, stepId: a.steps[0]!.id };
  ok(arenaStepAt(rs, at)?.step === a.steps[0], "a pick's own step");
  ok(arenaStepAt(rs, { ...at, stepId: "gone" }) === null, "a step that is gone is none");

  const own = { ...leg(), refill: "buy" as const, avoid: { on: true, forgetDays: 3 } };
  const base = { routine: a, step: own };
  ok(avoidRulesOf(base, "classic").forgetDays === 3, "the leg's own avoid rules");
  ok(avoidRulesOf(legFor(rs, "tagTeam"), "tagTeam").on, "no leg: the usual rules");
  const one = oneArenaBattle(base, "classic", { teamIds: [5], enemyId: 9 }, null, "x").steps[0]!;
  ok(one.k === "arena" && one.refill === "none", "one battle never buys a token refill");
}
console.log("routine: ok");
