/**
 * The stage picker's rail FOLDS, and no place is hidden by its name.
 *
 * Two rules, one screen:
 *
 * (1) 14 areas over 73 regions is a scroll with no shape, so areas collapse
 *     and only the one holding the pick the dialog opened on starts expanded.
 *
 * (2) Regions that SHARE a name used to be dropped — the tree kept the first
 *     and discarded the rest. That is why three of the four Iron Twins keeps
 *     could not be picked at all: `*DoubleAscendDungeon` is four separate
 *     regions of 15 stages, one per affinity, and every one of them is called
 *     "Iron Twins Fortress". A fold that hides a fight is a bug, not a tidy-up.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { areaHeader, openEnemyPicker, pickRegion, regionButton } from "./stage-picker";

/** The four affinity keeps are ONE place with an element to pick (SSOT
 *  `areas.regionGroups`), so the rail names the group and the pane offers its
 *  members — exactly as the Demon Lord's four elemental lords work. */
const IRON_TWINS = "Iron Twins Fortress";

/**
 * The four Iron Twins bosses, one per keep. The picker reads a group member's
 * affinity from the champions it FIELDS rather than from its region name, so
 * without these in the corpus the row can only number its members — which is
 * the honest fallback, but not the behaviour this spec is about.
 */
const IRON_TWINS_HEROES = [
  { id: 26430, affinity: "Void" },
  { id: 26410, affinity: "Spirit" },
  { id: 26400, affinity: "Magic" },
  { id: 26420, affinity: "Force" },
].map((h) => ({
  ...h,
  name: "Iron Twins",
  shortName: "Iron Twins",
  faction: "Unknown",
  rarity: "Common",
}));

async function openPicker(
  page: import("@playwright/test").Page,
  overrides?: Record<string, unknown>,
) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, overrides ? { overrides } : undefined);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  const enemyCard = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemy kind", { exact: true }) })
    .first();
  await openEnemyPicker(page);
  return { enemyCard, dialog: page.getByRole("dialog") };
}

test("areas start folded, and opening one reveals its places", async ({ page }) => {
  const { dialog } = await openPicker(page);

  // Nothing picked, so nothing is open: the areas are headers, the regions
  // behind them are not on screen.
  await expect(areaHeader(dialog, "Dungeons")).toBeVisible();
  await expect(areaHeader(dialog, "Campaign")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Dragon's Lair", exact: true })).toBeHidden();

  await areaHeader(dialog, "Dungeons").click();
  await expect(dialog.getByRole("button", { name: "Dragon's Lair", exact: true })).toBeVisible();
  // Its neighbours stay shut — opening one area is not opening all of them.
  await expect(dialog.getByRole("button", { name: "Kaerok Castle", exact: true })).toBeHidden();

  // And it folds back.
  await areaHeader(dialog, "Dungeons").click();
  await expect(dialog.getByRole("button", { name: "Dragon's Lair", exact: true })).toBeHidden();
});

test("every Iron Twins keep is reachable, behind one rail entry", async ({ page }) => {
  const { dialog } = await openPicker(page, { hero_search: IRON_TWINS_HEROES });

  // ONE entry in the rail — four rows saying the same words would be no
  // better than the fold that used to hide three of them.
  await pickRegion(dialog, "Dungeons", IRON_TWINS);

  // …and all four keeps behind it, on the pane's affinity row. Their stages
  // field one affinity each, which is what the row is read from.
  for (const affinity of ["Void", "Spirit", "Magic", "Force"]) {
    const button = dialog.getByRole("button", { name: affinity, exact: true });
    await expect(button).toBeVisible();
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
  }

  // The keep is a 15-stage dungeon whichever element you pick, and switching
  // element keeps you where you were rather than dropping you at the top.
  await expect(dialog.getByText("Stage 15")).toBeVisible();
});

test("reopening a pick opens that pick's area", async ({ page }) => {
  const { enemyCard, dialog } = await openPicker(page);

  await pickRegion(dialog, "Dungeons", "Dragon's Lair");
  await dialog
    .getByRole("button")
    .filter({ hasText: /Champion \d/ })
    .first()
    .click();
  await dialog.getByRole("button", { name: "Use this enemy" }).click();

  // Reopen: Dungeons is already expanded and the stored region is right there
  // — no hunting for the area that the dialog itself knows.
  await expect(enemyCard.getByText(/Dragon's Lair/)).toBeVisible();
  await enemyCard.getByTestId("enemy-stage").click();
  const reopened = page.getByRole("dialog");
  await expect(reopened.getByRole("button", { name: "Dragon's Lair", exact: true })).toBeVisible();
  // Everything else stays folded.
  await expect(reopened.getByRole("button", { name: "Kaerok Castle", exact: true })).toBeHidden();
});

test("the keys walk the places in sight, and the champion rows", async ({ page }) => {
  const { dialog } = await openPicker(page);
  await pickRegion(dialog, "Dungeons", "Dragon's Lair");
  const lair = regionButton(dialog, "Dragon's Lair");
  await expect(lair).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("ArrowDown");
  await expect(lair).not.toHaveAttribute("aria-current", "true");
  await expect(dialog.locator('[aria-current="true"]')).toHaveCount(1);
  await page.keyboard.press("ArrowUp");
  await expect(lair).toHaveAttribute("aria-current", "true");

  // The boss round: the whole stage, then its one champion.
  const whole = dialog.getByRole("button", { name: /^Highest on this stage/ });
  const boss = dialog.getByRole("button", { name: /^1 Champion/ });
  await boss.click();
  await expect(boss).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ArrowUp");
  await expect(whole).toHaveAttribute("aria-pressed", "true");
  await expect(boss).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("End");
  await expect(boss).toHaveAttribute("aria-pressed", "true");
});
