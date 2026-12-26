/**
 * ONE folding gesture, everywhere it applies (for the
 * gear headers; brought to every disclosure).
 *
 * A header folds its own group. CTRL/⌘ with it — or a RIGHT-CLICK, which asks
 * the same thing without a keyboard — gives every sibling group that same new
 * state. The stage rail is the case that wants it most: 14 areas over 73
 * regions, opened one at a time, and no other way to see the whole map at
 * once or to put it all away again.
 *
 * The gesture lives in `DisclosureTitle` itself, so what is pinned here is
 * that the stage rail HONOURS the `all` flag — a disclosure with no siblings
 * is free to ignore it.
 */
import { rightClickPick } from "./menus";
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { areaHeader, openEnemyPicker } from "./stage-picker";

/** Open the Scenario tab's stage picker on a clean account. */
async function openPicker(page: import("@playwright/test").Page) {
  await mockTauri(page, {});
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  await openEnemyPicker(page);
  return page.getByRole("dialog");
}

/** Every area header in the rail, expanded or not. */
const headers = (dialog: import("@playwright/test").Locator) =>
  dialog.locator("button[aria-expanded]");

test("Ctrl-click opens every area, and folds every area back", async ({ page }) => {
  const dialog = await openPicker(page);
  const all = headers(dialog);
  const total = await all.count();
  // The rail is a real map, not a two-item list — the gesture exists because
  // of this number.
  expect(total).toBeGreaterThan(5);

  await areaHeader(dialog, "Dungeons").click({ modifiers: ["ControlOrMeta"] });
  // Every header now reports itself open.
  for (let i = 0; i < total; i++) {
    await expect(all.nth(i)).toHaveAttribute("aria-expanded", "true");
  }

  // The same gesture on an OPEN header folds the lot — direction is taken
  // from the header the user actually pressed.
  await areaHeader(dialog, "Dungeons").click({ modifiers: ["ControlOrMeta"] });
  for (let i = 0; i < total; i++) {
    await expect(all.nth(i)).toHaveAttribute("aria-expanded", "false");
  }
});

test("right-click asks the same thing without a keyboard", async ({ page }) => {
  const dialog = await openPicker(page);
  const all = headers(dialog);
  const total = await all.count();

  await rightClickPick(page, areaHeader(dialog, "Dungeons"), "Expand all of them");
  for (let i = 0; i < total; i++) {
    await expect(all.nth(i)).toHaveAttribute("aria-expanded", "true");
  }
});

test("a plain click still folds only its own area", async ({ page }) => {
  const dialog = await openPicker(page);
  const dungeons = areaHeader(dialog, "Dungeons");
  const campaign = areaHeader(dialog, "Campaign");

  const before = await campaign.getAttribute("aria-expanded");
  await dungeons.click();
  await expect(dungeons).toHaveAttribute("aria-expanded", "true");
  // Its neighbour is exactly where it was.
  await expect(campaign).toHaveAttribute("aria-expanded", before!);
});
