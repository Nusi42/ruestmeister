/**
 * The STAGE star — the favorite that re-applies "Use this enemy".
 *
 * It used to live on the stage slider's row, which meant it only existed
 * where a slider did. A place with a SINGLE stage (a clan boss tier), a
 * roguelike map and a node-group shape all draw no slider, so on those the
 * stage could not be starred at all — while the
 * button the star mirrors sat right there in the footer.
 *
 * So it lives in the footer now, beside that button, and these drive both
 * shapes: a laddered place that still has its slider, and one that never had
 * one. The champions' own stars are a DIFFERENT favorite and stay on their
 * cards; the two are told apart by their whole readings, never by a shared
 * noun, which is what the aria names below assert.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri, readInvokeLog } from "./tauri-mock";
import { openEnemyPicker, pickRegion } from "./stage-picker";

async function openPicker(page: Page) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  await openEnemyPicker(page);
  return page.getByRole("dialog");
}

/** The stage star, by its own whole reading — never a noun shared with the
 *  champion cards' star. */
const stageStar = (dialog: ReturnType<Page["getByRole"]>) =>
  dialog.getByRole("button", { name: /Star the whole stage$/ });

test("a place with no stage slider can still be starred", async ({ page }) => {
  const dialog = await openPicker(page);
  await pickRegion(dialog, "Demon Lord", "Demon Lord");

  // The shape this guards: one fight per tier, so no ladder to slide along.
  await expect(dialog.getByText("Stage", { exact: true })).toBeHidden();

  await expect(stageStar(dialog)).toBeVisible();
  await stageStar(dialog).click();

  // The favorite is a NAMED ENEMY on the config — read back from the write,
  // because the mocked `save_config` does not echo a new config into the app.
  const saved = (await readInvokeLog(page)).filter((c) => c.command === "save_config").at(-1)?.args
    ?.config as { enemies?: { who: unknown; place: unknown }[] } | undefined;
  expect(saved?.enemies).toHaveLength(1);
  // No champion on it: the star saves the STAGE, and claiming one champion
  // would put a name on a sheet none of them has.
  expect(saved?.enemies?.[0].who).toBeNull();
  expect(saved?.enemies?.[0].place).toBeTruthy();
});

test("a laddered place keeps its star too, now in the footer", async ({ page }) => {
  const dialog = await openPicker(page);
  await pickRegion(dialog, "Campaign", "Kaerok Castle");

  // This one DOES slide — the star is not the slider's, it is the stage's.
  await expect(dialog.getByText("Stage", { exact: true })).toBeVisible();
  await expect(stageStar(dialog)).toBeVisible();
});
