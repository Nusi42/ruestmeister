/**
 * The Enemy card's "Ignore DEF" against a PICKED stage.
 *
 * The value is the enemy's own, as an attacker, and eHP multiplies our DEF by
 * (1 − it). No corpus carries it: the hero sheet has eight axes and this is
 * not one of them, and a kit that ignores DEF does so per skill and often on a
 * chance, so there is no single number to read off a champion. A stage pick
 * therefore always lands in the "we do not know" case, and the honest answer
 * is 0 rather than whatever the field happened to hold.
 *
 * That inheritance is the bug this pins: a "Sturdy" preset leaves 50% behind,
 * and carrying it into a dungeon boss halves the DEF term of every eHP scored
 * for that fight — silently, since the number still looks deliberate.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { openEnemyPicker, pickRegion } from "./stage-picker";
import { fieldRow } from "./fieldRow";

function enemyCard(page: import("@playwright/test").Page) {
  return page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemy kind", { exact: true }) })
    .first();
}

async function openScenario(page: import("@playwright/test").Page) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  await expect(enemyCard(page).getByRole("spinbutton").first()).toBeVisible();
}

/** The Ignore DEF field, found through its own label row so it survives any
 *  reordering of the card's fields. */
function ignoreDefField(page: import("@playwright/test").Page) {
  return fieldRow(enemyCard(page), "Ignore DEF").getByRole("spinbutton");
}

test("picking a stage clears an inherited Ignore DEF", async ({ page }) => {
  await mockTauri(page);
  await openScenario(page);
  const card = enemyCard(page);

  // A PvP-shaped preset puts a real number in the field first — this is the
  // value that must NOT survive the pick.
  await card.getByRole("button", { name: "Sturdy", exact: true }).click();
  await expect(ignoreDefField(page)).toHaveValue("50");

  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Normal", exact: true }).click();
  await dialog.getByRole("button", { name: "Use this enemy", exact: true }).click();

  // The picked champion's own value — unknowable here, so 0, not the 50%
  // an arena defender was standing in for a moment ago.
  await expect(ignoreDefField(page)).toHaveValue("0");
});

test("a typed Ignore DEF does not survive a stage pick either", async ({ page }) => {
  await mockTauri(page);
  await openScenario(page);

  // Hand-entered rather than preset-shaped: same rule, since the pick states
  // a different fight and the old number was about the previous one.
  await ignoreDefField(page).fill("35");
  await expect(ignoreDefField(page)).toHaveValue("35");

  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Normal", exact: true }).click();
  await dialog.getByRole("button", { name: "Use this enemy", exact: true }).click();

  await expect(ignoreDefField(page)).toHaveValue("0");
});
