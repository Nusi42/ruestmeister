/**
 * Reopening a stored stage pick reopens THE SAME FIGHT.
 *
 * The picker defaults to the strongest tier, and the stored pick fed it only a
 * region and a stage number — so a *Dragon's Lair Normal 25* pick reopened on
 * Hard, which has ten stages. Stage 25 then indexed past the end of Hard's
 * ladder: no stage id, no line-up, an empty champion list, Apply stuck
 * disabled, and a footer still reading "Stage 25" while the slider sat at 10.
 * Doom Tower Normal floor 120 reopened as Hard floor 120 under a label that
 * spells neither difficulty.
 *
 * The fix reads the tier back out of the stored stage ID — the game's own ids
 * are unique, so an id names its ladder and nothing has to be stored twice.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { openEnemyPicker, pickRegion } from "./stage-picker";

test("reopening a pick keeps its difficulty, not the strongest one", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();

  const enemyCard = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemy kind", { exact: true }) })
    .first();

  // Dragon's Lair carries Normal (25 stages) and Hard (10) — the picker opens
  // on Hard. Move to Normal, whose stage 25 does not exist on Hard at all.
  await openEnemyPicker(page);
  let dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Dungeons", "Dragon's Lair");
  await dialog.getByRole("button", { name: "Normal", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Normal", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // The highest stage of that ladder is the picker's default, so this is 25.
  await expect(dialog.getByText("Stage 25")).toBeVisible();
  await dialog
    .getByRole("button")
    .filter({ hasText: /Champion \d/ })
    .first()
    .click();
  await dialog.getByRole("button", { name: "Use this enemy" }).click();

  // Reopen from the Where row: same tier, same stage — not Hard, and not
  // Hard's clamped 10. The place reads back by its stage id, so the tier is
  // the one it was picked on.
  await expect(enemyCard.getByText(/Dragon's Lair/)).toBeVisible();
  await enemyCard.getByTestId("enemy-stage").click();
  dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Normal", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(dialog.getByRole("button", { name: "Hard", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await expect(dialog.getByText("Stage 25")).toBeVisible();
});
