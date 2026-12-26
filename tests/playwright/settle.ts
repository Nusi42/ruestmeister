/**
 * Waiting for a laid-out page, for the specs that MEASURE one.
 *
 * A geometry spec asserts on `getBoundingClientRect`, so it must not read
 * until layout has stopped moving. Waiting for a text node ("Champion lists"
 * is visible) only proves ONE node mounted — the rest of the grid, the web
 * fonts and MUI's responsive columns can still be settling, and the numbers
 * read a frame too early. Alone that is invisible (the page settles in one
 * frame); under parallel workers the paint lands late and a different subset
 * of the layout specs fails every run.
 *
 * So: wait for the geometry ITSELF to hold still. No fixed sleep — a sleep is
 * either too short on a contended machine or wasted on an idle one.
 */
import type { Locator, Page } from "@playwright/test";

/**
 * Resolves once the page's transitions have run out and its layout has been
 * byte-identical for two consecutive
 * animation frames, with fonts loaded.
 *
 * `document.fonts.ready` matters because the app's type is the PLATFORM's own
 * face: it resolves immediately when the face is already there, and the widths
 * every FieldRow assertion depends on shift when it is not.
 */
export async function layoutSettled(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await document.fonts.ready;

    // A cheap fingerprint of everything the layout specs measure: each card
    // and each control they look at, by position and size.
    const fingerprint = () => {
      const parts: string[] = [];
      for (const el of document.querySelectorAll(
        ".MuiPaper-root, .MuiToggleButtonGroup-root, .MuiFormControl-root, .MuiButtonBase-root",
      )) {
        const r = el.getBoundingClientRect();
        parts.push(`${r.x},${r.y},${r.width},${r.height}`);
      }
      return parts.join("|");
    };

    const nextFrame = () =>
      new Promise((r) => {
        requestAnimationFrame(() => r(null));
      });

    // A CSS transition the last action started (the turn list folding its
    // grid column) may not have moved yet: two equal frames before it starts
    // read as "settled", and the node then slid out from under the pointer.
    // So one frame for the style change to land, then every running CSS
    // transition to finish. Transitions only: a keyframe animation may loop
    // or sit paused, and its `finished` then never comes.
    await nextFrame();
    await Promise.all(
      document
        .getAnimations()
        .filter((a) => a instanceof CSSTransition && a.playState === "running")
        .map((a) => a.finished.catch(() => null)),
    );

    let previous = fingerprint();
    // Bounded: a page that never stops moving must fail the assertion that
    // follows, not hang here until the test budget expires.
    for (let i = 0; i < 60; i++) {
      await nextFrame();
      const current = fingerprint();
      if (current === previous) return;
      previous = current;
    }
  });
}

/**
 * How far a page's own scroll area could scroll: 0 when the page fits its
 * window (`docs/ui-rules.md`, "One vertical scrollbar in a stack"). The scroll area is the
 * nearest `overflow-y: auto` parent of `anchor` (a node of the page, such as
 * its tab strip); the document itself counts too.
 */
export function pageOverflow(anchor: Locator): Promise<number> {
  return anchor.evaluate((el) => {
    let p = el.parentElement;
    while (p && getComputedStyle(p).overflowY !== "auto") p = p.parentElement;
    const doc = document.scrollingElement!;
    return Math.max(p ? p.scrollHeight - p.clientHeight : 0, doc.scrollHeight - doc.clientHeight);
  });
}
