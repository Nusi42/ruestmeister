// Undo / redo for a team's Battle plan tab — how it fights, its skill priorities, its
// battle goal and the named conditions both use. Every edit is kept as the whole plan before and after
// it, so undo writes back the one and redo the other.
//
// An entry says WHAT it did as a catalog key plus values (`PlanEdit`),
// translated where the hover shows it. A finished sentence would have picked
// the language at the moment of the edit.
//
// History is per team and lives as long as the window, so switching teams
// or pages keeps it. It follows the SAVED plan. An entry only applies while
// the plan still is what it left behind: a change from anywhere else (the
// Team tab, an agent) drops the history for that team rather than writing
// an old plan over it.

import type { I18nKey, TParams } from "./i18n";
import { markName } from "./nameMark";
import {
  findNode,
  nodeKindInfo,
  skillPriorityNumbers,
  type BattleRules,
  type NamedCond,
  type PlanNode,
  type TeamBattle,
} from "./plans";

/** The part of a team the history covers. */
export type PlanState = Pick<TeamBattle, "plan" | "battleGoal" | "named">;

/** What one edit did, for the hover: a catalog key and its values, and
 *  which side of the tab it happened on (none = both or neither) — undo
 *  shows that side, so what it takes back is on screen. */
export type PlanEdit = { key: I18nKey; params?: TParams; side?: "skillPriorities" | "battleGoal" };

type Entry = {
  before: PlanState;
  after: PlanState;
  beforeKey: string;
  afterKey: string;
  edit: PlanEdit;
  at: number;
};
type Stacks = { past: Entry[]; future: Entry[] };

/** How many edits back a team remembers. */
const DEPTH = 100;
/** Edits that say the same thing this close together are one step — a
 *  number or a note typed key by key would otherwise be one undo per key. */
const MERGE_MS = 1000;
/** The edits that come key by key. An add or a remove is never typed: two
 *  quick Deletes on "skill priority 2" are two steps back, not one. */
const TYPED = new Set<I18nKey>([
  "planHistory.editSkillPriority",
  "planHistory.editRule",
  "planHistory.editRetry",
  "planHistory.editNamed",
]);

const histories = new Map<string, Stacks>();

export function planStateOf(b: PlanState): PlanState {
  return { plan: b.plan, battleGoal: b.battleGoal, named: b.named };
}

/** Key order ignored: the saved copy may come back with its keys sorted. */
export function planKey(v: unknown): string {
  return JSON.stringify(v, (_, x: unknown) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : x,
  );
}

function sameEdit(a: PlanEdit, b: PlanEdit): boolean {
  return planKey(a) === planKey(b);
}

/** Records `before` → `after` for `teamId`. Nothing when nothing changed. */
export function recordPlanEdit(
  teamId: string,
  before: PlanState,
  after: PlanState,
  now = Date.now(),
): void {
  const beforeKey = planKey(planStateOf(before));
  const afterKey = planKey(planStateOf(after));
  if (beforeKey === afterKey) return;
  const edit = planEditOf(before, after);
  let h = histories.get(teamId);
  // The plan moved on without us: what we remember no longer leads here.
  if (!h || (h.past.length > 0 && h.past[h.past.length - 1].afterKey !== beforeKey)) {
    h = { past: [], future: [] };
    histories.set(teamId, h);
  }
  h.future = [];
  const top = h.past[h.past.length - 1];
  if (top && now - top.at < MERGE_MS && TYPED.has(edit.key) && sameEdit(top.edit, edit)) {
    if (top.beforeKey === afterKey) h.past.pop();
    else Object.assign(top, { after: planStateOf(after), afterKey, at: now });
    return;
  }
  h.past.push({
    before: planStateOf(before),
    after: planStateOf(after),
    beforeKey,
    afterKey,
    edit,
    at: now,
  });
  if (h.past.length > DEPTH) h.past.shift();
}

/** The edit undo (or redo) would take back on `current` — null when there
 *  is none, or the plan changed since. */
export function nextPlanEdit(teamId: string, current: PlanState, redo: boolean): PlanEdit | null {
  const h = histories.get(teamId);
  const e = redo ? h?.future[h.future.length - 1] : h?.past[h.past.length - 1];
  if (!e) return null;
  return (redo ? e.beforeKey : e.afterKey) === planKey(planStateOf(current)) ? e.edit : null;
}

/** Steps the history once: the plan to write and what it takes back. The
 *  caller writes it. */
export function stepPlanHistory(
  teamId: string,
  current: PlanState,
  redo: boolean,
): { state: PlanState; edit: PlanEdit } | null {
  const h = histories.get(teamId);
  if (!h || !nextPlanEdit(teamId, current, redo)) return null;
  const e = redo ? h.future.pop()! : h.past.pop()!;
  (redo ? h.past : h.future).push(e);
  return { state: redo ? e.after : e.before, edit: e.edit };
}

/** `battle` with a stepped plan put back — what the history does not cover
 *  (the place, the team's other settings) stays as it is. */
export function withPlanState(battle: TeamBattle, state: PlanState): TeamBattle {
  return { ...battle, ...state };
}

// ---- What an edit did ------------------------------------------------------

type Verb = "add" | "remove" | "move" | "edit";
/** One thing in a list: which list it sits in, the thing that holds that
 *  list, and its own content (a block's children are theirs, not its). */
type Item = { id: string; list: string; parent: string | null; body: string };

function skillPriorityItems(
  nodes: PlanNode[],
  list = "",
  parent: string | null = null,
  out: Item[] = [],
) {
  for (const n of nodes) {
    const own = n.kind === "if" ? { ...n, then: [], else: [] } : n;
    out.push({ id: n.id, list, parent, body: planKey(own) });
    if (n.kind === "if") {
      skillPriorityItems(n.then, `${n.id}:then`, n.id, out);
      skillPriorityItems(n.else, `${n.id}:else`, n.id, out);
    }
  }
  return out;
}

function ruleItems(rules: BattleRules): Item[] {
  return (["during", "atEnd"] as const).flatMap((lane) =>
    rules[lane].map((r) => ({ id: r.id, list: lane, parent: null, body: planKey(r) })),
  );
}

function namedItems(named: readonly NamedCond[]): Item[] {
  return named.map((n) => ({ id: n.id, list: "", parent: null, body: planKey(n) }));
}

/** The positions of `now` that left the order they had in `was`: everything
 *  outside its longest run still in order. One step dragged is one move. */
function outOfOrder(was: string[], now: string[]): string[] {
  const pos = now.map((id) => was.indexOf(id));
  const len = pos.map(() => 1);
  const prev = pos.map(() => -1);
  for (let i = 0; i < pos.length; i++)
    for (let j = 0; j < i; j++)
      if (pos[j] < pos[i] && len[j] + 1 > len[i]) {
        len[i] = len[j] + 1;
        prev[i] = j;
      }
  const keep = new Set<number>();
  for (let at = len.indexOf(Math.max(0, ...len)); at >= 0; at = prev[at]) keep.add(at);
  return now.filter((_, i) => !keep.has(i));
}

/** What happened to each thing that changed. A skill priority that only went along
 *  with its block (added inside a new IF, moved out of one taken away) is
 *  the block's edit, not one of its own. */
function diffItems(a: Item[], b: Item[]): Map<string, Verb> {
  const was = new Map(a.map((i) => [i.id, i]));
  const is = new Map(b.map((i) => [i.id, i]));
  const verbs = new Map<string, Verb>();
  for (const i of b) if (!was.has(i.id)) verbs.set(i.id, "add");
  for (const i of a) if (!is.has(i.id)) verbs.set(i.id, "remove");
  for (const list of new Set(b.map((i) => i.list))) {
    const kept = b.filter((i) => i.list === list && was.get(i.id)?.list === list).map((i) => i.id);
    const order = a.filter((i) => i.list === list && kept.includes(i.id)).map((i) => i.id);
    for (const id of outOfOrder(order, kept)) verbs.set(id, "move");
  }
  for (const i of b) {
    const p = was.get(i.id);
    if (p && p.list !== i.list) verbs.set(i.id, "move");
    else if (p && !verbs.has(i.id) && p.body !== i.body) verbs.set(i.id, "edit");
  }
  for (const [id, v] of [...verbs]) {
    const newParent = is.get(id)?.parent;
    const oldParent = was.get(id)?.parent;
    if (
      (v !== "remove" && newParent && verbs.get(newParent) === "add") ||
      (v !== "add" && oldParent && verbs.get(oldParent) === "remove")
    )
      verbs.delete(id);
  }
  return verbs;
}

const SKILL_PRIORITY_KEYS: Record<Verb, I18nKey> = {
  add: "planHistory.addSkillPriority",
  remove: "planHistory.removeSkillPriority",
  move: "planHistory.moveSkillPriority",
  edit: "planHistory.editSkillPriority",
};
const RULE_KEYS: Record<Verb, I18nKey> = {
  add: "planHistory.addRule",
  remove: "planHistory.removeRule",
  move: "planHistory.moveRule",
  edit: "planHistory.editRule",
};
const NAMED_KEYS: Record<Verb, I18nKey> = {
  add: "planHistory.addNamed",
  remove: "planHistory.removeNamed",
  move: "planHistory.editNamed",
  edit: "planHistory.editNamed",
};

function skillPrioritiesEdit(before: PlanNode[], after: PlanNode[]): PlanEdit | null {
  const verbs = diffItems(skillPriorityItems(before), skillPriorityItems(after));
  if (verbs.size === 0) return null;
  if (verbs.size > 1)
    return {
      key: "planHistory.editSkillPriorities",
      params: { count: verbs.size },
      side: "skillPriorities",
    };
  const [[id, verb]] = verbs;
  const nodes = verb === "remove" ? before : after;
  const kind = findNode(nodes, id)?.kind ?? "cast";
  return {
    key: SKILL_PRIORITY_KEYS[verb],
    params: { keyword: nodeKindInfo(kind).keyword, n: skillPriorityNumbers(nodes).get(id) ?? 0 },
    side: "skillPriorities",
  };
}

function rulesEdit(before: BattleRules, after: BattleRules): PlanEdit | null {
  const verbs = diffItems(ruleItems(before), ruleItems(after));
  if (verbs.size > 1)
    return { key: "planHistory.editRules", params: { count: verbs.size }, side: "battleGoal" };
  if (verbs.size === 1) return { key: RULE_KEYS[[...verbs.values()][0]], side: "battleGoal" };
  return planKey(before.retry) !== planKey(after.retry)
    ? { key: "planHistory.editRetry", side: "battleGoal" }
    : null;
}

function namedEdit(before: readonly NamedCond[], after: readonly NamedCond[]): PlanEdit | null {
  const verbs = diffItems(namedItems(before), namedItems(after));
  if (verbs.size === 0) return null;
  if (verbs.size > 1) return { key: "planHistory.editNamedCount", params: { count: verbs.size } };
  const [[id, verb]] = verbs;
  const name = (verb === "remove" ? before : after).find((n) => n.id === id)?.name ?? "";
  return { key: NAMED_KEYS[verb], params: { name: markName(name) } };
}

/** What `before` → `after` did, in the words the hover uses. */
export function planEditOf(before: PlanState, after: PlanState): PlanEdit {
  const skillPriorities = skillPrioritiesEdit(before.plan, after.plan);
  const rules = rulesEdit(before.battleGoal, after.battleGoal);
  const named = namedEdit(before.named, after.named);
  const all = [skillPriorities, rules, named].filter((e): e is PlanEdit => e != null);
  if (all.length === 1) return all[0];
  // Naming a group (or taking a name away) rewrites the lines that use it:
  // the named condition is what the user did.
  if (named && named.key !== "planHistory.editNamedCount") return named;
  return { key: "planHistory.editPlan" };
}
