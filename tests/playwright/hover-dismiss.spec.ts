/**
 * A hover goes away when its anchor is no longer under the pointer, even
 * when the pointer itself never moved (hovers that
 * stayed up for good after a wheel or an overlay). MUI closes a plate only
 * on its anchor's `mouseleave`, and the app's webview often sends none.
 *
 * Headless Chromium heals itself: after a scroll it sends the boundary
 * events the webview leaves out, so a plain wheel test passes with the bug
 * present (verified). The test therefore takes those events away, which is
 * the condition the guard in `Tooltip` (`src/components.tsx`) exists for.
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** The default account store, with a roster big enough to scroll. */
function rosterOf(n: number) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as {
    champions: { champions: unknown[] };
  };
  dump.champions.champions = Array.from({ length: n }, (_, i) => ({
    id: 1000 + i,
    typeId: 1001 + (i % 50),
    name: `Champ ${i}`,
    level: 60,
    grade: 6,
    ascendLevel: 5,
    empowerLevel: 0,
    blessingGrade: 0,
    marker: 0,
    inStorage: false,
    inReserve: false,
    locked: false,
    artifacts: [],
  }));
  return dump;
}

test("a hover closes when the wheel scrolls its anchor away", async ({ page }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  await mockTauri(page, {
    overrides: {
      store_get: rosterOf(300),
      get_config: {
        ...(DEFAULT_RESPONSES.get_config as object),
        roster: { show_collection: true, show_vault: true, show_reserve: true },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  // The first body row's portrait: its hover is the champion's card.
  const anchor = page.getByRole("row").nth(1).getByRole("img").first();
  await anchor.hover();
  await expect(page.getByRole("tooltip")).toBeVisible();
  // From here on no boundary event reaches the page, as in the webview.
  await page.evaluate(() => {
    for (const type of ["mouseover", "mouseout", "pointerover", "pointerout"])
      window.addEventListener(type, (e) => e.stopImmediatePropagation(), { capture: true });
  });

  // The pointer stays put; only the list moves under it.
  await page.mouse.wheel(0, 200);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
});
