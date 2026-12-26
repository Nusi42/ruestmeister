/**
 * What an edit ADDS to a plan or a goal arrives (`useArrivals`,
 * src/arrival.ts): it opens where it lands and lights. A spec reads which
 * boxes arrived, and plays every animation out so the next edit's check
 * sees only what that edit starts.
 *
 * The animations are RECORDED as they start, not sampled while they run:
 * the opening lasts 220 ms, and under a full run's load a read could come
 * after it had already ended and see nothing (met in fight-rules.spec).
 */
import type { Page } from "@playwright/test";

type Recorded = { el: HTMLElement; a: Animation }[];
type Watched = Window & { __arrivals?: Recorded };

/** Starts recording every animation a `data-arrive` box runs. Call it once
 *  the page is open and before the first edit whose arrival a spec reads. */
export async function watchArrivals(page: Page) {
  await page.evaluate(() => {
    const w = window as Watched;
    if (w.__arrivals) return;
    const log: Recorded = (w.__arrivals = []);
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (this: Element, ...args: Parameters<typeof animate>) {
      const a = animate.apply(this, args);
      if (this instanceof HTMLElement && this.dataset.arrive != null) log.push({ el: this, a });
      return a;
    };
  });
}

/** The boxes that arrived since the last {@link playOut} — the `data-arrive`
 *  of every one still on the page that ran an animation, in page order —
 *  and whether each OPENED (grew) or only lit. */
export async function arriving(page: Page) {
  return page.evaluate(() => {
    const log = (window as Watched).__arrivals;
    if (!log) throw new Error("arriving() before watchArrivals(page)");
    return [...document.querySelectorAll<HTMLElement>("[data-arrive]")].flatMap((el) => {
      const runs = log.filter((r) => r.el === el).map((r) => r.a);
      if (!runs.length) return [];
      const opens = runs.some((a) =>
        (a.effect as KeyframeEffect).getKeyframes().some((k) => "height" in k),
      );
      return [{ id: el.dataset.arrive, opens }];
    });
  });
}

/** Plays every running animation to its end, and forgets what arrived so
 *  far. Also what a `force`d pointer action waits on: it skips the wait for
 *  a box to stop moving, and a box still opening is not yet where it will be. */
export async function playOut(page: Page) {
  // An endless one (the card ornaments' glint) has no end to jump to —
  // `finish()` throws on it — and arrives nothing, so it is left running.
  await page.evaluate(() => {
    document
      .getAnimations()
      .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
      .forEach((a) => a.finish());
    (window as Watched).__arrivals?.splice(0);
  });
}
