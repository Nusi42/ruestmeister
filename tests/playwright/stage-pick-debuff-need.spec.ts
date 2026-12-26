/**
 * Beside an enemy's RES and ACC, the app shows what YOU need against it: the
 * accuracy that lands a debuff often enough, and the resistance that shrugs
 * theirs off often enough — each at its own configured chance.
 *
 * The two are deliberately NOT symmetric, and that is the whole reason both are
 * worth showing. The game's own curve favours accuracy heavily: beating an
 * enemy's resistance by ~13 already lands 95%, while resisting their debuffs
 * that often needs ~147 over their accuracy. A build reading only one of those
 * numbers plans the wrong stat — which is also why the two are configured
 * separately and ship at 95% and 90%.
 *
 * Asserted as NUMBERS rather than as styling: the arithmetic is the claim, and
 * a curve constant fat-fingered in the SSOT would still render something
 * plausible-looking.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { openEnemyPicker, pickRegion, stageRow, unnamedChampion } from "./stage-picker";

test("a stage champion's card says what accuracy and resistance you need", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: {
      stage_tuning: {},
      // RES 30 / ACC 0 on the champion Kaerok Castle Normal opens with, so the
      // thresholds are small enough to state exactly.
      hero_stats: {
        "21010": {
          hp: 800,
          atk: 100,
          def: 90,
          spd: 97,
          res: 30,
          acc: 0,
          critRate: 15,
          critDmg: 50,
          boss: false,
        },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();

  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Normal", exact: true }).click();

  const card = dialog
    .getByRole("button")
    .filter({ hasText: unnamedChampion(21010) })
    .first();
  await expect(card).toBeVisible();

  // The two shipped defaults, which are deliberately different: 95% to LAND
  // and 90% to RESIST. RES 30 → 44 accuracy (their RES + ~13.4); ACC 0 → 106
  // resistance (their ACC + ~105.3). Bracketed so neither can be read as the
  // champion's own stat.
  await expect(card).toContainText("(44)");
  await expect(card).toContainText("(106)");
});

test("the whole stage is picked first, and stays picked as the slider moves", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();

  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Dungeons", "Champion Proving Grounds");

  // Something is always picked (with nothing picked the
  // dialog could not apply). It is the WHOLE STAGE, the table's first row:
  // the first champion used to stand in, so the
  // button took her without anyone choosing her.
  const whole = stageRow(dialog, "Highest on this stage");
  const use = dialog.getByRole("button", { name: "Use this enemy", exact: true });
  await expect(whole).toHaveAttribute("aria-pressed", "true");
  const before = await use.boundingBox();

  // And a new stage keeps it rather than clearing — this is the drag case,
  // where every slider step used to blank the selection.
  await dialog.getByRole("slider").first().fill("5");
  await expect(whole).toHaveAttribute("aria-pressed", "true");

  // Picking a champion keeps the button's one name and its box:
  // the row says what is picked, the button never moves.
  await stageRow(dialog, "Lv ").click();
  await expect(whole).toHaveAttribute("aria-pressed", "false");
  expect(await use.boundingBox()).toEqual(before);
});

test("double-clicking a champion card picks it and closes the dialog", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: {
      hero_stats: {
        "21010": {
          hp: 800,
          atk: 100,
          def: 90,
          spd: 97,
          res: 30,
          acc: 0,
          critRate: 15,
          critDmg: 50,
          boss: false,
        },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();

  const enemyCard = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemy kind", { exact: true }) })
    .first();
  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Normal", exact: true }).click();

  // "This one, done" — the same payload the footer
  // button sends, so the card ends up naming the champion either way.
  await dialog.getByRole("button").filter({ hasText: "Lv " }).first().dblclick();
  await expect(dialog).toBeHidden();
  // The Enemy row names the place, and her beside it.
  await expect(enemyCard.getByTestId("enemy-picked")).toHaveText(/Kaerok Castle.*Champion \d+/);
});
