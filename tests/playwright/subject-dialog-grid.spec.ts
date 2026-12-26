/**
 * THE SUBJECT DIALOG HOLDS SEVEN CHAMPION PORTRAITS IN A ROW,
 * and holds them WITH A SCROLLBAR in the list.
 *
 * The scrollbar is the whole point of this spec. Headless Chromium draws an
 * OVERLAY bar of zero width, so a measurement taken without forcing a classic
 * one says seven fit while a real window shows six — which is exactly what
 * happened: the frame was sized from a green measurement and shipped drawing
 * six.
 *
 * The grid's column count is `floor((measured + gap) / (cell + gap))` over the
 * width its box actually gets, so everything the frame takes on the way in —
 * the dialog body's padding, the scroll box's hairline, the bar itself and the
 * grid's own padding — comes off before the cells are counted.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri, storeWithChampions } from "./tauri-mock";
import { openSubject } from "./picker";

/** Enough champions that the list genuinely scrolls. */
const MANY = Array.from({ length: 60 }, (_, i) => ({
  id: 200 + i,
  typeId: 22_000 + i,
  name: `Filler ${i}`,
}));

async function openPicker(page: Page) {
  const dump = storeWithChampions(MANY) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  // A CLASSIC scrollbar, because that is what a real window draws and the
  // headless default (overlay, zero width) is what hid this.
  await page.addStyleTag({
    content: "*::-webkit-scrollbar{width:17px !important;height:17px !important}",
  });
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
  return openSubject(page, "Champions");
}

test("seven portraits stand in a row, scrollbar and all", async ({ page }) => {
  await openPicker(page);
  await expect
    .poll(async () =>
      // The WIDEST grid in the dialog is the portrait grid — a steady chip's
      // label is a one-column grid of its own.
      page.evaluate(() =>
        Math.max(
          0,
          ...[...document.querySelectorAll('[role="dialog"] *')]
            .map((e) => getComputedStyle(e).gridTemplateColumns)
            .filter((c) => c.includes("px"))
            .map((c) => c.split(" ").length),
        ),
      ),
    )
    .toBe(7);
});
