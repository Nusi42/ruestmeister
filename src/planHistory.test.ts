/**
 * The Battle plan's undo history: what an edit is called in the hover, and
 * the stacks under it — merged keystrokes, redo cleared by a new edit, and a
 * plan changed elsewhere dropping what no longer leads to it.
 *
 * Run: `npm run test:unit`.
 */
import {
  nextPlanEdit,
  planEditOf,
  planKey,
  recordPlanEdit,
  stepPlanHistory,
  type PlanEdit,
  type PlanState,
} from "./planHistory";
import { markName } from "./nameMark";
import { emptyBattleRules, type PlanNode } from "./plans";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`planHistory: ${what}`);
};
const same = (a: PlanState | undefined, b: PlanState) => a != null && planKey(a) === planKey(b);
const said = (e: PlanEdit | null) =>
  e ? `${e.key} ${JSON.stringify(e.params ?? {})} ${e.side ?? ""}`.trim() : "none";

const a1 = (id: string): PlanNode => ({ kind: "a1", id, target: { t: "gameDefault" } });
const turn = (id: string): PlanNode => ({ kind: "auto", id });
const iff = (id: string, then: PlanNode[] = []): Extract<PlanNode, { kind: "if" }> => ({
  kind: "if",
  id,
  cond: { t: "group", id: `${id}g`, op: "and", terms: [] },
  then,
  else: [],
});
const state = (plan: PlanNode[], extra: Partial<PlanState> = {}): PlanState => ({
  plan,
  battleGoal: emptyBattleRules(),
  named: [],
  ...extra,
});
const edit = (before: PlanNode[], after: PlanNode[]) =>
  said(planEditOf(state(before), state(after)));

// ---- The words ------------------------------------------------------------

ok(
  edit([a1("a")], [a1("a"), turn("b")]) ===
    'planHistory.addSkillPriority {"keyword":"AUTO","n":2} skillPriorities',
  "one step added names its keyword and number",
);
ok(
  edit([a1("a"), turn("b")], [a1("a")]) ===
    'planHistory.removeSkillPriority {"keyword":"AUTO","n":2} skillPriorities',
  "a removed step is numbered as it was",
);
ok(
  edit([a1("a"), turn("b"), a1("c")], [turn("b"), a1("c"), a1("a")]) ===
    'planHistory.moveSkillPriority {"keyword":"A1","n":3} skillPriorities',
  "one step dragged down is one move",
);
ok(
  edit([iff("i", [a1("x"), a1("y")])], []) ===
    'planHistory.removeSkillPriority {"keyword":"IF","n":1} skillPriorities',
  "an IF removed takes its steps with it as one edit",
);
ok(
  edit([a1("a")], [iff("w", [a1("a")])]) ===
    'planHistory.addSkillPriority {"keyword":"IF","n":1} skillPriorities',
  "Wrap in IF reads as the IF added",
);
ok(
  edit([iff("i", [a1("a")]), a1("b")], [iff("i", []), a1("b"), a1("a")]) ===
    'planHistory.moveSkillPriority {"keyword":"A1","n":3} skillPriorities',
  "a step out of its IF is a move",
);
ok(
  edit([a1("a")], [{ ...a1("a"), off: true }]) ===
    'planHistory.editSkillPriority {"keyword":"A1","n":1} skillPriorities',
  "a step's own change is a change",
);
ok(
  edit([a1("a"), a1("b")], []) === 'planHistory.editSkillPriorities {"count":2} skillPriorities',
  "two steps is a count",
);
const rule = {
  id: "r",
  cond: { t: "group" as const, id: "g", op: "and" as const, terms: [] },
  action: { a: "giveUp" as const },
};
ok(
  said(
    planEditOf(state([]), state([], { battleGoal: { ...emptyBattleRules(), during: [rule] } })),
  ) === "planHistory.addRule {} battleGoal",
  "a goal rule added shows the goal",
);
ok(
  said(
    planEditOf(
      state([]),
      state([], { battleGoal: { ...emptyBattleRules(), retry: { max: 3, then: "accept" } } }),
    ),
  ) === "planHistory.editRetry {} battleGoal",
  "the retry budget is its own edit",
);
const named = {
  id: "n",
  name: "Burn up",
  cond: { t: "group" as const, id: "ng", op: "and" as const, terms: [] },
};
ok(
  said(planEditOf(state([a1("a")]), state([turn("t")], { named: [named] }))) ===
    `planHistory.addNamed {"name":"${markName("Burn up")}"}`,
  "naming a group is the named condition, whatever it rewrote",
);

// ---- The stacks -----------------------------------------------------------

const T = "team";
const s0 = state([]);
const s1 = state([a1("a")]);
const s2 = state([a1("a"), turn("b")]);
recordPlanEdit(T, s0, s1, 0);
recordPlanEdit(T, s1, s2, 5_000);
ok(
  said(nextPlanEdit(T, s2, false)).startsWith("planHistory.addSkillPriority"),
  "the last edit is up",
);
ok(nextPlanEdit(T, s1, false) == null, "a plan the history did not leave is not undone");
const back = stepPlanHistory(T, s2, false);
ok(same(back?.state, s1), "undo writes the plan before");
ok(
  said(nextPlanEdit(T, s1, true)).startsWith("planHistory.addSkillPriority"),
  "and it can be redone",
);
ok(same(stepPlanHistory(T, s1, true)?.state, s2), "redo writes the plan after");

// A new edit after an undo clears redo.
stepPlanHistory(T, s2, false);
const s3 = state([turn("c")]);
recordPlanEdit(T, s1, s3, 10_000);
ok(nextPlanEdit(T, s3, true) == null, "a new edit clears redo");

// Keystrokes in one IF's note merge into one step back.
const t1 = state([turn("c"), iff("k")]);
recordPlanEdit(T, s3, t1, 20_000);
const note = (text: string): PlanState => state([turn("c"), { ...iff("k"), note: text }]);
recordPlanEdit(T, t1, note("a"), 30_000);
recordPlanEdit(T, note("a"), note("ab"), 30_200);
recordPlanEdit(T, note("ab"), note("abc"), 30_400);
ok(same(stepPlanHistory(T, note("abc"), false)?.state, t1), "typing merges into one step back");

// A change from elsewhere drops what no longer leads here.
const elsewhere = state([a1("z")]);
recordPlanEdit(T, elsewhere, state([a1("z"), a1("y")]), 40_000);
ok(
  same(stepPlanHistory(T, state([a1("z"), a1("y")]), false)?.state, elsewhere),
  "the new edit undoes",
);
ok(nextPlanEdit(T, elsewhere, false) == null, "and nothing from before it is left");

// Two quick Deletes on the same "skill priority 2" are two steps back, not one.
const D = "deletes";
const d3 = state([a1("a"), turn("b"), turn("c")]);
const d2 = state([a1("a"), turn("c")]);
const d1 = state([a1("a")]);
recordPlanEdit(D, d3, d2, 50_000);
recordPlanEdit(D, d2, d1, 50_200);
ok(same(stepPlanHistory(D, d1, false)?.state, d2), "a quick second remove is its own step");
