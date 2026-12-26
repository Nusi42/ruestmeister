/**
 * Picking a BOSS in the stage picker leaves the Enemy card set to "Boss".
 *
 * It used to land on "Wave enemy" (Dragon's Lair Hard
 * 10, the dragon herself). The Enemy card read the stage slot's own "main" bit,
 * and that bit is set on exactly two of the ~36 000 slots the corpus ships —
 * false for every dungeon boss. The picker itself never believed it: its cards
 * are marked "boss" off the champion TYPE (`HeroBaseStats.boss`, the game's
 * `BossData`), which is what the pick now carries.
 *
 * The wrong target is not cosmetic: it decides which boss-gated skill branches
 * score and which accessory bonuses (PvE ⚔ + Boss ⚔) count.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { openEnemyPicker, pickRegion, unnamedChampion } from "./stage-picker";

/** Dragon's Lair Hard 10, wave 3: one champion, type 26486 — and the stage
 *  gives her slot no flags at all, which is the whole point of this spec. */
const DRAGON_TYPE_ID = 26486;

/** The corpus answer for her type. `boss` is the only reliable signal there
 *  is; the numbers just have to be a plausible sheet. */
const DRAGON_BASE = {
  hp: 800,
  atk: 700,
  def: 600,
  spd: 170,
  res: 200,
  acc: 0,
  critRate: 15,
  critDmg: 50,
  boss: true,
};

test("picking a stage's boss sets the Enemy card's target to Boss", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: { hero_stats: { [String(DRAGON_TYPE_ID)]: DRAGON_BASE } },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();

  // Nothing picked yet: the target is the honest unknown.
  const enemyCard = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemy kind", { exact: true }) })
    .first();
  const boss = enemyCard.getByRole("button", { name: "Boss", exact: true });
  const wave = enemyCard.getByRole("button", { name: "Wave enemy", exact: true });
  await expect(boss).toHaveAttribute("aria-pressed", "false");
  await expect(wave).toHaveAttribute("aria-pressed", "false");

  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  // The picker's own defaults land on the fight this spec is about: the
  // strongest difficulty (Hard), the highest stage (10), the last wave (3).
  await pickRegion(dialog, "Dungeons", "Dragon's Lair");

  // Her row wears the boss mark — and that reading is what the pick must
  // carry out.
  // The mocked hero corpus does not name her, so the card falls back to her
  // type id, which is the one thing this fight is keyed on anyway.
  const champCard = dialog
    .getByRole("button")
    .filter({ hasText: unnamedChampion(DRAGON_TYPE_ID) })
    .first();
  await expect(champCard.getByLabel("Boss", { exact: true })).toBeVisible();
  await champCard.click();
  await dialog.getByRole("button", { name: "Use this enemy" }).click();

  await expect(boss).toHaveAttribute("aria-pressed", "true");
  await expect(wave).toHaveAttribute("aria-pressed", "false");

  // And Dragon's Lair is DUNGEON content, which the pick answers too. It used
  // to be left on whatever the previous fight had set: a fresh dungeon pick
  // under-folded the DNG accessory axes, and a dungeon pick followed by a Doom
  // Tower one folded them into a fight that is not one.
  await expect(enemyCard.getByRole("switch", { name: "Dungeon", exact: true })).toBeChecked();
});

test("a stage pick in non-dungeon content clears the Dungeon flag", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();

  const enemyCard = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemy kind", { exact: true }) })
    .first();
  const dungeon = enemyCard.getByRole("switch", { name: "Dungeon", exact: true });

  // Tick it by hand first (it needs a target, so name one), then pick a place
  // the game does not call a dungeon — the pick must take it back off.
  await enemyCard.getByRole("button", { name: "Boss", exact: true }).click();
  await dungeon.click();
  await expect(dungeon).toBeChecked();

  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  // A Faction Wars crypt: ordinary numbered stages, and an area the game does
  // not count as a dungeon.
  await pickRegion(dialog, "Faction Wars", "Banner Lord Crypt");
  const anyChamp = dialog
    .getByRole("button")
    .filter({ hasText: /Champion \d/ })
    .first();
  await anyChamp.click();
  await dialog.getByRole("button", { name: "Use this enemy" }).click();

  await expect(dungeon).not.toBeChecked();
});
