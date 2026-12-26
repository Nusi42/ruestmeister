/**
 * What a given-up try's row shows once a search for better skill casts
 * ends without a line to play (`shownAfterSearch`, `src/aheadGuard.ts`):
 * the kept line's verdict — its live play-ahead first, else the copy's —
 * and the plan's where nothing was kept or the kept line's verdict would
 * not give the try up.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import type { BattleGoalVerdict, ShadowRollout } from "./api";
import {
  quietRule,
  shownAfterSearch,
  trustedCopy,
  tryWords,
  type AheadVerdict,
} from "./aheadGuard";
import type { BattleGoal, FightRule } from "./plans";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`aheadGuard: ${what}`);
}

// Rollouts that reached a give-up (`decided`), and one that broke off.
const live = { stop: "giveUp", rows: [] } as unknown as ShadowRollout;
const copy = { stop: "giveUp", rows: [] } as unknown as ShadowRollout;
const brokeOff = { stop: "open", rows: [] } as unknown as ShadowRollout;

const verdict = (damage: number, giveUp = true) =>
  ({
    giveUp,
    battleGoal: null,
    trials: null,
    trialState: null,
    endTurn: 9,
    damage,
  }) as AheadVerdict;
const plan = verdict(100);
// Each rollout judged to its own numbers; `metGoal` is a line whose verdict
// keeps the battle going.
const metGoal = { stop: "giveUp", rows: [] } as unknown as ShadowRollout;
const judge = (d: ShadowRollout) =>
  d === live ? verdict(300) : d === copy ? verdict(200) : verdict(400, d !== metGoal);

const shown = (changed: number, l: ShadowRollout | null, c: ShadowRollout | null) =>
  shownAfterSearch(plan, { changed, live: l, copy: c }, judge).damage;

ok(shown(0, live, copy) === 100, "nothing kept: the plan's own numbers");
ok(shown(2, live, copy) === 300, "a kept line's live play-ahead comes first");
ok(shown(2, null, copy) === 200, "else the copy's, where it reached an end");
ok(shown(2, null, brokeOff) === 100, "a copy that broke off says nothing: the plan's");
ok(shown(2, null, null) === 100, "no rollout at all: the plan's");
ok(
  shown(2, metGoal, copy) === 100,
  "a kept line whose verdict would not give the try up: the plan's",
);

// ONE LINE A TRY: ids, time, what it dealt, its goal, best so far.
{
  const pick = { skillTypeId: 101, targetId: 7, targetOwnerId: 2 };
  ok(
    tryWords({ pick, ms: 9123, dealt: 500, goal: "met, dist 0.000", best: true }, 2, 7) ===
      "try 3/7 (skill 101 on 2:7): 9.1s, dealt 500 (met, dist 0.000), best so far",
    "a try that met the goal",
  );
  ok(
    tryWords({ pick, ms: 40, dealt: null, best: false }, 0, 1) ===
      "try 1/1 (skill 101 on 2:7): 0.0s, failed",
    "a try whose copy threw",
  );
}

console.log("aheadGuard: ok");

// NO SEARCH FOR THIS RULE: the rule that decided the
// miss — the during rule that gave up, else the result-screen rule — says
// whether the search looks; a rule switched off says nothing.
{
  const rule = (id: string, a: FightRule["action"]["a"], extra: Partial<FightRule> = {}) =>
    ({ id, cond: { t: "group", op: "and", terms: [] }, action: { a }, ...extra }) as FightRule;
  const aim = (during: FightRule[], atEnd: FightRule[]) =>
    ({
      battleGoal: { during, atEnd, otherwise: "accept", retry: { max: null, then: "accept" } },
      named: [],
    }) as unknown as BattleGoal;
  const said = (over: Partial<BattleGoalVerdict>) =>
    ({
      met: false,
      by: "during",
      ruleId: null,
      action: "giveUp",
      turn: 3,
      ...over,
    }) as BattleGoalVerdict;
  const quiet = rule("d1", "giveUp", { noSearch: true });
  ok(quietRule(said({ gaveUpRuleId: "d1" }), aim([quiet], [])) === "d1", "a quiet give-up rule");
  ok(
    quietRule(said({ gaveUpRuleId: "d1" }), aim([rule("d1", "giveUp")], [])) === null,
    "a plain one looks",
  );
  ok(
    quietRule(said({ gaveUpRuleId: "d1" }), aim([{ ...quiet, off: true }], [])) === null,
    "a rule switched off says nothing",
  );
  ok(
    quietRule(
      said({ by: "atEnd", ruleId: "e1" }),
      aim([], [rule("e1", "retry", { noSearch: true })]),
    ) === "e1",
    "a quiet result-screen retry",
  );
}

// THE COPY'S WORD: trusted only when decided and met; else the caller asks.
ok(trustedCopy({ rollout: copy, goal: { met: true } }) === copy, "a met, decided copy is trusted");
ok(trustedCopy({ rollout: copy, goal: { met: false } }) === null, "a missed goal is not trusted");
ok(trustedCopy({ rollout: copy, goal: null }) === null, "no goal verdict is asked");
ok(trustedCopy({ rollout: null, goal: { met: true } }) === null, "no rollout is asked");
ok(trustedCopy({ rollout: brokeOff, goal: { met: true } }) === null, "an undecided copy is asked");
