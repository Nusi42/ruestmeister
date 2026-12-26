// A thing just added to a plan or a battle goal ARRIVES: it opens
// from nothing where it lands, so what stood below slides down to make room,
// is brought into view, and wears the same fading light as a skill priority lit from
// the Moves card. Without it an added skill priority, IF line or condition line simply
// appeared somewhere in a long tree, and the reader had to hunt for what
// their press had done.
//
// Which box a thing arrives in is the markup's to say: `data-arrive={id}` on
// the ONE element that holds it whole — a skill priority's run with its spine, a skill priority's
// own line, a battle goal's rule, a condition's line, a nested group. The hook only
// diffs ids.

import { useLayoutEffect, useRef } from "react";
import { CONTROLS, PALETTE_VAR, withAlpha } from "./theme";
import {
  ARRIVE_MS,
  ARRIVE_POP_FRAMES,
  arriveOpenFrames,
  DID_IT_MS,
  EASE_OUT_CSS,
  prefersStill,
} from "./motion";

/** More new things than this at once (a draft, a pasted plan) only light:
 *  a dozen boxes all growing at once reads as the page jumping. */
const MAX_OPENING = 6;

/** Tags a light (`lightUp`), so a new one can find the one still fading. */
const LIGHT_ID = "ruestmeister-light";

/** The light a lit row wears — an arrival's and a skill priority's lit from the
 *  Moves card alike. */
export const LIGHT_COLOR = withAlpha(PALETTE_VAR.primary, CONTROLS.plans.dropRing);

/**
 * Lights `rows` for a moment: `color` fading back to each row's own
 * background over `DID_IT_MS`. Imperative on purpose — the light is a
 * one-off on rows that are already drawn, and lighting the same row again
 * must play it again, which a style that did not change never would.
 */
export function lightUp(rows: HTMLElement[], color: string): Animation[] {
  const easing = prefersStill() ? "steps(1, end)" : "ease-out";
  return rows.map((el) => {
    // A light still fading goes first: measured through it, the row's own
    // background would read as half-lit, and the new light would end there
    // and then snap.
    for (const a of el.getAnimations()) if (a.id === LIGHT_ID) a.cancel();
    return el.animate(
      [{ backgroundColor: color }, { backgroundColor: getComputedStyle(el).backgroundColor }],
      { id: LIGHT_ID, duration: DID_IT_MS, easing },
    );
  });
}

/** Grows `el` from nothing to the size it now has: its height down a
 *  column, a pop in a row laid across (`arriveOpenFrames`). */
function openUp(el: HTMLElement): Animation {
  const parent = el.parentElement && getComputedStyle(el.parentElement);
  const across =
    parent != null && parent.display.endsWith("flex") && parent.flexDirection.startsWith("row");
  const timing = { duration: ARRIVE_MS, easing: EASE_OUT_CSS };
  if (across) return el.animate(ARRIVE_POP_FRAMES, timing);
  const a = el.animate(arriveOpenFrames(el), timing);
  // What does not fit yet is clipped while it grows, not spilled over the
  // rows below — DOWN only: `clip` (unlike `hidden`) leaves the other axis
  // visible, so a mark hung out to the left onto the spine (`SpineMark`)
  // still shows. The element's own inline style is its again after.
  const was = el.style.overflowY;
  el.style.overflowY = "clip";
  const back = () => {
    el.style.overflowY = was;
  };
  a.addEventListener("finish", back);
  a.addEventListener("cancel", back);
  return a;
}

/**
 * Plays the arrival of every id in `ids` that the last commit did not hold.
 *
 * `scope` is WHOSE ids these are (a team): a new scope is another plan on
 * screen, not an edit, and lights nothing — nor does the first commit.
 * `ids` must be a new set only when the plan changed (memoised on it).
 *
 * A thing that arrives AROUND things that were already there (Wrap in IF)
 * only lights: growing it from nothing would make the skill priorities inside it
 * vanish and come back.
 */
export function useArrivals(scope: string, ids: ReadonlySet<string>): void {
  const color = LIGHT_COLOR;
  const seenRef = useRef<{ scope: string; ids: ReadonlySet<string> } | null>(null);
  // Before the paint, so the first frame already shows the new box closed.
  useLayoutEffect(() => {
    const was = seenRef.current;
    seenRef.current = { scope, ids };
    if (!was || was.scope !== scope || was.ids === ids) return;
    // Most edits add nothing (a note typed, a chip picked, a removal): those
    // never touch the DOM.
    if (![...ids].some((id) => !was.ids.has(id))) return;
    const fresh = (el: Element) => {
      const id = el.getAttribute("data-arrive");
      return id != null && ids.has(id) && !was.ids.has(id);
    };
    // The whole page, not the board: a named condition's lines are the plan's
    // too (`planIds`), and they are edited in a dialog — a portal outside it.
    const all = [...document.querySelectorAll<HTMLElement>("[data-arrive]")];
    const found = all.filter(fresh);
    // The outermost only: a new IF brings a new condition with it, and the
    // IF arriving is the one arrival.
    const arrived = found.filter((el) => !found.some((o) => o !== el && o.contains(el)));
    if (!arrived.length) return;
    const moving = !prefersStill() && arrived.length <= MAX_OPENING;
    const opened = arrived.flatMap((el) => {
      const wraps = [...el.querySelectorAll("[data-arrive]")].some((inner) => !fresh(inner));
      return moving && !wraps ? [openUp(el)] : [];
    });
    lightUp(arrived, color);
    // Into view once it has its full size — "nearest" measured on a box
    // still growing would stop short of it.
    const first = arrived[0];
    const show = () =>
      first.scrollIntoView({ block: "nearest", behavior: moving ? "smooth" : "auto" });
    if (opened.length) void Promise.all(opened.map((a) => a.finished)).then(show, () => {});
    else show();
  }, [scope, ids, color]);
}
