/**
 * A clan-boss TIER IS SEVERAL FIGHTS, and every one of them is pickable.
 *
 * Once only the first was: the tier resolved to its first stage,
 * so Nightmare Demon Lord always meant the VOID lord and the other three
 * affinities could not be reached at all; the Hydra's six seasons and the
 * Chimera's four rotations were folded away by their shared region names.
 *
 * The tiers themselves now come from the game's own tables (corpus
 * `clanBosses`, dumped from StaticData.AllianceData) rather than from grouping
 * a stage list by champion level — which is also what lets them be NAMED, and
 * what settles that the Hydra runs four tiers where the SSOT once claimed five.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { UNNAMED_CHAMPION_RE, openEnemyPicker, pickRegion, unnamedChampion } from "./stage-picker";

async function openPicker(page: import("@playwright/test").Page) {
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

/** The champion cards in the line-up grid, matched on the one thing every card
 *  carries whether or not the corpus names its champion: a level line. (Boss
 *  types are absent from the mocked hero corpus, so their cards fall back to
 *  `#<typeId>` — which is the handle each fight is keyed on anyway.) */
const champCards = (dialog: import("@playwright/test").Locator) =>
  dialog.getByRole("button").filter({ hasText: /Lv \d+/ });

test("the Demon Lord offers all four affinities, not just the first", async ({ page }) => {
  const { dialog } = await openPicker(page);
  await pickRegion(dialog, "Demon Lord", "Demon Lord");

  // Six tiers, named by the game (AllianceBossTypeId), easiest first.
  for (const tier of ["Easy", "Normal", "Hard", "Brutal", "Nightmare", "Ultra Nightmare"]) {
    await expect(dialog.getByRole("button", { name: tier, exact: true })).toBeVisible();
  }

  // …and each tier is FOUR fights, one per affinity. The default tier is the
  // hardest, so this is Ultra Nightmare's four elemental lords.
  const affinities = ["Magic", "Force", "Spirit", "Void"];
  for (const affinity of affinities) {
    await expect(dialog.getByRole("button", { name: affinity, exact: true })).toBeVisible();
  }

  // Moving the affinity moves the CHAMPION — the whole point. Each lord is a
  // different hero type, so the card's id changes with the pick.
  const seen = new Set<string>();
  for (const affinity of affinities) {
    seen.add(await championIdAt(dialog, affinity));
  }
  expect(seen.size).toBe(4);
});

/**
 * Select a variant and read the champion it fields.
 *
 * The pressed-state assertion between the two is load-bearing: the card count
 * does not change with the variant (one lord either way), so without waiting
 * for the toggle to actually take, the read can race the re-render and return
 * the previous champion — which reads as "the picker ignores the affinity".
 */
async function championIdAt(
  dialog: import("@playwright/test").Locator,
  variant: string,
): Promise<string> {
  const button = dialog.getByRole("button", { name: variant, exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await expect(champCards(dialog)).toHaveCount(1);
  // A champion TYPE id, off the card's own stand-in name: the avatar's
  // INITIALS fallback also draws a "#2", which matched every lord alike and
  // made four different fights look like one.
  return (await champCards(dialog).first().innerText()).match(UNNAMED_CHAMPION_RE)?.[1] ?? "";
}

test("the Hydra shows six heads — four fighting, two that grow in", async ({ page }) => {
  const { dialog } = await openPicker(page);
  await pickRegion(dialog, "Hydra", "Hydra");

  // FOUR tiers, starting at Normal. The Hydra has no Easy and no Ultra
  // Nightmare, whatever the old shared difficulty table said.
  for (const tier of ["Normal", "Hard", "Brutal", "Nightmare"]) {
    await expect(dialog.getByRole("button", { name: tier, exact: true })).toBeVisible();
  }
  await expect(dialog.getByRole("button", { name: "Easy", exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Ultra Nightmare", exact: true })).toHaveCount(0);

  // Its seasons field different heads, so they are a rotation rather than an
  // affinity — six of them.
  for (const rotation of ["1", "2", "3", "4", "5", "6"]) {
    await expect(dialog.getByRole("button", { name: rotation, exact: true })).toBeVisible();
  }

  // Six heads in the roster: four on the board, two in the pool. The pooled
  // pair are pickable — they just are not there at turn one, and say so.
  await expect(champCards(dialog)).toHaveCount(6);
  await expect(champCards(dialog).filter({ hasText: "grows in" })).toHaveCount(2);
});

test("the Chimera offers all four rotations", async ({ page }) => {
  const { dialog } = await openPicker(page);
  await pickRegion(dialog, "Chimera", "Chimera");

  // Six tiers like the Demon Lord — the Hydra's four are the Hydra's alone.
  for (const tier of ["Easy", "Normal", "Hard", "Brutal", "Nightmare", "Ultra Nightmare"]) {
    await expect(dialog.getByRole("button", { name: tier, exact: true })).toBeVisible();
  }

  // Four fights per tier, one per rotation. The Chimera's table states no
  // element (unlike the Demon Lord's), so with no hero corpus to resolve the
  // opening champion's affinity the picker numbers them — which is the honest
  // fallback, and the row is still there and still four wide.
  for (const variant of ["1", "2", "3", "4"]) {
    const button = dialog.getByRole("button", { name: variant, exact: true });
    await expect(button).toBeVisible();
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(champCards(dialog)).toHaveCount(1);
  }
});

test("a clan-boss pick reopens on the same tier AND the same variant", async ({ page }) => {
  const { enemyCard, dialog } = await openPicker(page);
  await pickRegion(dialog, "Demon Lord", "Demon Lord");

  // Not the defaults: a middling tier and an affinity that is not the first.
  await dialog.getByRole("button", { name: "Brutal", exact: true }).click();
  await dialog.getByRole("button", { name: "Spirit", exact: true }).click();
  const picked = (await champCards(dialog).first().innerText()).match(UNNAMED_CHAMPION_RE)?.[1];
  await champCards(dialog).first().click();
  await dialog.getByRole("button", { name: "Use this enemy" }).click();

  // Reopening must land on the same FIGHT — the stored stage id names both the
  // tier and the variant, so neither is stored twice and neither can drift.
  await expect(enemyCard.getByText(/Demon Lord/)).toBeVisible();
  await enemyCard.getByTestId("enemy-stage").click();
  const reopened = page.getByRole("dialog");
  await expect(reopened.getByRole("button", { name: "Brutal", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(reopened.getByRole("button", { name: "Spirit", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(champCards(reopened).first()).toContainText(unnamedChampion(picked ?? ""));
});
