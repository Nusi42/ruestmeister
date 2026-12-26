// The ONE app-wide clipboard for the sentence languages:
// a plan skill priority (an IF brings its whole subtree), a skill priority's own
// IF or IN … IF line, a condition inside an IF, a swap rule, a fight-rule row, a Live Arena draft call. Typed — a skill priority pastes into a
// plan, a condition into a condition group, a rule into its own lane — and
// held while the app runs, so a branch copied in one team pastes into
// another. Deliberately small: one slot, no history, no OS-clipboard text.
//
// Every paste hands out FRESH ids (ids are unique within one tree, and a
// copy may land beside its source); champion re-binding on a cross-team
// paste is the HOST's job (`rebindNodes`), because only it knows the team.

import { useEffect, useState, useSyncExternalStore } from "react";
import { uid } from "./model";
import {
  freshGroupIds,
  freshLineIds,
  freshTermIds,
  reassignIds,
  type CondTerm,
  type FightRule,
  type DraftCall,
  type PlanNode,
  type RuleLane,
  type SkillPriorityLine,
  type SwapRule,
} from "./plans";

export type ClipItem =
  | { kind: "step"; node: PlanNode }
  | { kind: "line"; line: SkillPriorityLine }
  | { kind: "cond"; term: CondTerm }
  | { kind: "swap"; rule: SwapRule }
  | { kind: "fightRule"; lane: RuleLane; rule: FightRule }
  | { kind: "draftCall"; call: DraftCall };

let slot: ClipItem | null = null;
const listeners = new Set<() => void>();

export function clipPut(item: ClipItem): void {
  slot = structuredClone(item);
  listeners.forEach((l) => l());
}

/** What the clipboard holds, ids already refreshed — safe to insert as-is. */
export function clipTake(): ClipItem | null {
  if (!slot) return null;
  const item = structuredClone(slot);
  switch (item.kind) {
    case "step":
      return { kind: "step", node: reassignIds([item.node])[0] };
    case "line":
      return { kind: "line", line: freshLineIds(item.line) };
    case "cond":
      return { kind: "cond", term: freshTermIds(item.term) };
    case "swap":
      return {
        kind: "swap",
        rule: { ...item.rule, id: uid(), cond: freshGroupIds(item.rule.cond) },
      };
    case "fightRule":
      return {
        kind: "fightRule",
        lane: item.lane,
        rule: { ...item.rule, id: uid(), cond: freshGroupIds(item.rule.cond) },
      };
    case "draftCall":
      return { kind: "draftCall", call: { ...item.call, id: uid() } };
  }
}

/** The clipped condition as it is — for asking whether a place can read it
 *  before pasting (`strandedIn`). Null = no condition held. */
export function clipCond(): CondTerm | null {
  return slot?.kind === "cond" ? slot.term : null;
}

export function clipKind(): ClipItem["kind"] | null {
  return slot?.kind ?? null;
}

/** The lane a clipped fight rule was cut/copied from — lanes speak different
 *  action languages, so a paste only lands in its own (hosts disable the
 *  cross-lane item and say why). */
export function clipRuleLane(): RuleLane | null {
  return slot?.kind === "fightRule" ? slot.lane : null;
}

/** Which kind of skill priority line the clipboard holds — the paste row names it
 *  ("Paste the IF line" / "Paste the IN … IF line"). Null = no line. */
export function clipLineKind(): SkillPriorityLine["t"] | null {
  return slot?.kind === "line" ? slot.line.t : null;
}

/** What the clipboard holds, re-rendering the caller whenever it changes.
 *  A store read, so the React Compiler sees the kind change: a hook that
 *  re-rendered and then read the slot directly had that read cached, and
 *  every paste stayed dead after a copy. */
export function useClipKind(): ClipItem["kind"] | null {
  return useSyncExternalStore(subscribeClip, clipKind);
}

function subscribeClip(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Is the Control key down right now — the drag-copies-instead-of-moves
 *  modifier (the Windows convention the file explorer taught). */
export function useCtrlHeld(): boolean {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const down = (e: KeyboardEvent) => e.key === "Control" && setHeld(true);
    const up = (e: KeyboardEvent) => e.key === "Control" && setHeld(false);
    const clear = () => setHeld(false);
    // POINTER events carry `ctrlKey` too, and they are the ones that keep
    // arriving during a drag. Key events alone missed the two cases that
    // matter: Ctrl pressed before the window had keyboard focus (so its
    // keydown went elsewhere), and a keyup swallowed while a drag has the
    // pointer captured — either way the drop read "not held" and MOVED a
    // card the user meant to copy. Every pointer
    // move re-reads the truth, so the flag cannot drift.
    const pointer = (e: PointerEvent | MouseEvent) => setHeld(e.ctrlKey);
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    window.addEventListener("pointermove", pointer);
    window.addEventListener("pointerdown", pointer);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
      window.removeEventListener("pointermove", pointer);
      window.removeEventListener("pointerdown", pointer);
    };
  }, []);
  return held;
}
