/**
 * The Grim Forest is a MAP, and a numbered slider lies about it.
 *
 * Every other place in the game is a ladder: stage 6 sits between 5 and 7 and
 * you work along it. The Grim Forest does not work that way — the same 403 map
 * slots sit in the same positions every rotation, but what SITS on each slot
 * and which links are open are re-rolled, and consecutive stage ids are not
 * neighbours at all (only 1 of 22 `E` pairs and 8 of 98 `M` pairs are linked;
 * see `docs/reference/data/foggy-forest.md`). So "Stage 7" there names nothing
 * a player can find on their map.
 *
 * What they CAN plan against is the kind of node — an ambush, a side boss, a
 * mimic — which is the axis the pane offers instead. Three things are guarded:
 *
 *   1. the node row exists and the number slider does NOT, for this area only;
 *   2. every stage stays reachable behind it (the same test the region fold
 *      has to pass — a fold that hides a fight is a bug, not a tidy-up);
 *   3. ordinary areas are untouched and still slide by number.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { UNNAMED_CHAMPION_RE, openEnemyPicker, pickRegion } from "./stage-picker";

/** The area and one of its four zones, as the rail names them. */
const GRIM_FOREST = "Grim Forest";
const NIGHTMARE_ZONE = "Nightmare zone";

/** The Nightmare zone is the small one — 10 stages per difficulty, six side
 *  bosses and four skull bosses — so its whole node set fits in an assertion.
 *  Labels are ours (SSOT `areas.foggyForestNodes`); the game has no localized
 *  name for a node kind. */
const NIGHTMARE_NODES = ["Side boss", "Skull boss"];

async function openPicker(page: Page) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page);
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

/** A `FieldRow`'s label, which is how the pane's axes are told apart. */
const row = (dialog: ReturnType<Page["getByRole"]>, label: string) =>
  dialog.getByText(label, { exact: true });

test("a Grim Forest zone offers node kinds, not a stage number", async ({ page }) => {
  const { dialog } = await openPicker(page);
  await pickRegion(dialog, GRIM_FOREST, NIGHTMARE_ZONE);

  // The axis that means something.
  await expect(row(dialog, "Node")).toBeVisible();
  for (const node of NIGHTMARE_NODES) {
    await expect(dialog.getByRole("button", { name: new RegExp(`^${node}`) })).toBeVisible();
  }

  // And the one that does not. "Stage" is the ladder label every other area
  // uses; its presence here is the regression this guards.
  await expect(row(dialog, "Stage")).toBeHidden();
});

test("every node of a kind stays reachable behind the row", async ({ page }) => {
  const { dialog } = await openPicker(page);
  await pickRegion(dialog, GRIM_FOREST, NIGHTMARE_ZONE);

  // Six side bosses on this zone, so the button counts them and a second row
  // picks between them — folding them to one entry would hide five fights.
  await dialog.getByRole("button", { name: /^Side boss/ }).click();
  await expect(dialog.getByRole("button", { name: "Side boss ×6" })).toBeVisible();
  await expect(row(dialog, "Which one")).toBeVisible();
  await expect(dialog.getByText("1 of 6", { exact: true })).toBeVisible();

  // A kind whose stages are fewer still gets its own row rather than
  // borrowing the previous one's count.
  await dialog.getByRole("button", { name: /^Skull boss/ }).click();
  await expect(dialog.getByText("1 of 4", { exact: true })).toBeVisible();
});

test("the pick is named by its node kind, never by a stage number", async ({ page }) => {
  const { enemyCard, dialog } = await openPicker(page);
  await pickRegion(dialog, GRIM_FOREST, NIGHTMARE_ZONE);
  await dialog.getByRole("button", { name: /^Skull boss/ }).click();

  // Confirming needs an enemy chosen — the pick names one champion, not a
  // whole wave. Four digits or more: `#2` is the avatar's fallback glyph, not
  // a champion type.
  await dialog.getByRole("button").filter({ hasText: UNNAMED_CHAMPION_RE }).first().click();
  await dialog.getByRole("button", { name: "Use this enemy" }).click();

  // "Grim Forest · Skull boss" — the zone plus what the fight IS. A number
  // here would be the same lie in the footer instead of the pane.
  await expect(enemyCard).toContainText("Skull boss");
  await expect(enemyCard).not.toContainText(/Stage \d/);
});

test("an ordinary area still slides by number", async ({ page }) => {
  const { dialog } = await openPicker(page);
  await pickRegion(dialog, "Dungeons", "Dragon's Lair");

  // The roguelike axis is the Grim Forest's alone — a dungeon IS a ladder and
  // must keep its slider.
  await expect(row(dialog, "Stage")).toBeVisible();
  await expect(row(dialog, "Node")).toBeHidden();
});

test("a node row that wraps stays above the row under it", async ({ page }) => {
  // The Medium zone's nine kinds wrap onto two lines,
  // and with a long champion list below, the pane squeezed the node row so
  // its second line lay under "Which one".
  const { dialog } = await openPicker(page);
  await pickRegion(dialog, GRIM_FOREST, "Medium zone");
  await dialog.getByRole("button", { name: /^Boss minion/ }).click();
  const which = row(dialog, "Which one");
  await expect(which).toBeVisible();
  const whichTop = (await which.boundingBox())!.y;
  const nodes = dialog.getByRole("button", { name: /×\d+$|^Main boss$/ });
  const n = await nodes.count();
  expect(n).toBeGreaterThan(1);
  for (let i = 0; i < n; i++) {
    const box = (await nodes.nth(i).boundingBox())!;
    expect(box.y + box.height, `node ${i} ends above "Which one"`).toBeLessThanOrEqual(whichTop);
  }
});
