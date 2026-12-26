/**
 * A PICK LIST'S FILTER STAYS PUT while its rows scroll under it.
 *
 * The box is how you reach a row a thousand down, so scrolling to that row
 * must not take the box off screen — and a list long enough to need a filter
 * is exactly a list long enough to scroll. It is `position: sticky` on the
 * paper, which is the scroller.
 *
 * The drift this also pins: the LIST carried MUI's padding above the box,
 * outside it, and that padding scrolled away before the box reached the top,
 * so it slid a couple of pixels and only then caught. The gap above the field
 * is the box's own padding (`PopoutSearch`), which sticks with it — and it is
 * as wide as the gap at the field's side, so the field never touches the
 * popout's top edge.
 */
import { DAY_MS } from "../../src/timeUnits";
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** Enough runs that the history menu scrolls and grows a filter. */
const ROWS = Array.from({ length: 30 }, (_, i) => ({
  id: `r${i}`,
  championId: 60,
  championName: "Kael",
  finishedMs: 1_700_000_000_000 - i * DAY_MS,
  score: 1,
  builds: 1,
}));

async function open(page: Page) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump, store_history_list: ROWS } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

test("the history filter does not drift before it sticks", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Run history" }).click();
  const box = page.getByPlaceholder("Champion or team name…");
  await expect(box).toBeVisible();
  // The menu GROWS open (a scale transform): measured mid-way, the field sits
  // scaled inside a scaled paper and the "before" is not where it rests.
  await expect
    .poll(() =>
      page.evaluate(() => getComputedStyle(document.querySelector(".MuiMenu-paper")!).transform),
    )
    .toBe("none");
  const before = (await box.boundingBox())!.y;

  // The field stands as far from the paper's top as from its left edge.
  const gaps = await box.evaluate((el) => {
    const field = el.closest(".MuiOutlinedInput-root")!.getBoundingClientRect();
    const paper = el.closest(".MuiMenu-paper") as HTMLElement;
    const p = paper.getBoundingClientRect();
    return {
      top: field.top - (p.top + paper.clientTop),
      left: field.left - (p.left + paper.clientLeft),
    };
  });
  expect(gaps.top).toBeGreaterThan(0);
  expect(Math.abs(gaps.top - gaps.left)).toBeLessThan(1);

  // Scroll the menu's own scroller.
  await page.evaluate(() => {
    const paper = document.querySelector(".MuiMenu-paper") as HTMLElement | null;
    paper?.scrollBy(0, 400);
  });
  await page.waitForTimeout(400);
  const after = (await box.boundingBox())!.y;
  // Sub-pixel only: the box is where it was, not a few pixels lower.
  expect(Math.abs(after - before)).toBeLessThan(1);
});
