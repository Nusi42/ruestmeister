/**
 * The Enemy card's named enemies and its `Clear` both mean "start from a
 * clean fight" — they reset the WHOLE card, then apply whatever the preset
 * names.
 *
 * The point is that a preset must not be scored against leftovers. Moving only
 * DEF and HP would leave a DEF-destroyed percentage, a Cruelty shred or a
 * status effect behind from the last target, and the run would quietly aim at
 * a fight nobody configured.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { openEnemyPicker, pickRegion } from "./stage-picker";
import { enemyCard, enemyField } from "./enemy-card";

async function openScenario(page: import("@playwright/test").Page) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  await expect(enemyCard(page).getByRole("spinbutton").first()).toBeVisible();
}

test("a Common target resets the card, then applies its own numbers", async ({ page }) => {
  await mockTauri(page);
  await openScenario(page);
  const card = enemyCard(page);
  // BY LABEL, never by position: the card's rows were reordered into the enemy
  // order every other surface reads, and an index would have
  // silently started asserting about the neighbouring stat.
  const def = enemyField(page, "DEF");
  const destroyed = enemyField(page, "DEF destroyed");

  // Something the previous target left behind.
  await destroyed.fill("30");
  await card.getByRole("button", { name: "Tanky", exact: true }).click();

  await expect(def).toHaveValue("7500");
  // Reset, not merged: the preset never mentions DEF destroyed.
  await expect(destroyed).toHaveValue("0");
});

test("the default enemy's chip puts the whole card back, not just the stage", async ({ page }) => {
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
  await openScenario(page);
  const card = enemyCard(page);
  const def = enemyField(page, "DEF");
  const destroyed = enemyField(page, "DEF destroyed");

  // A picked stage fills the card from the champion it fields…
  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Normal", exact: true }).click();
  await dialog.getByRole("button", { name: "Use this enemy", exact: true }).click();
  await expect(def).toHaveValue("195");
  await destroyed.fill("30");

  // …and the configured default's chip takes all of it back, not only the
  // stage label — to the Enemy defaults (Settings), not to a number of the
  // card's own. There is no Clear: this chip is it.
  await card.getByRole("button", { name: "Squishy", exact: true }).click();
  await expect(def).toHaveValue("4500");
  await expect(destroyed).toHaveValue("0");
});

test("a picked stage fills every axis the card holds, not just HP/DEF/ATK", async ({ page }) => {
  // The stage sheet states eight axes and the card has fields for six. It used
  // to copy only HP/DEF/ATK, so SPD/RES/ACC kept showing the PREVIOUS target's
  // numbers while the Stats column (reading the live sheet) showed the
  // stage's — two surfaces disagreeing about one fight.
  // No `stage_tuning` override: a stage nothing states the tuning for reads
  // EVERY axis as null by contract (`stageEnemySheet`), which is the honest
  // "we do not know this" — and would make this assertion vacuous.
  await mockTauri(page, {
    overrides: {
      hero_stats: {
        "21010": {
          hp: 800,
          atk: 100,
          def: 90,
          spd: 97,
          res: 33,
          acc: 0,
          critRate: 15,
          critDmg: 50,
          boss: false,
        },
      },
    },
  });
  await openScenario(page);

  // Squishy's SPD, before any stage is picked.
  expect(await enemyField(page, "SPD").inputValue()).toBe("250");

  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Normal", exact: true }).click();
  await dialog.getByRole("button", { name: "Use this enemy", exact: true }).click();

  // SPD, RES and ACC do not scale with level, so the champion's own bases are
  // exactly what the card must now read — never the arena defender's 250/600.
  expect(await enemyField(page, "SPD").inputValue()).toBe("97");
  expect(await enemyField(page, "RES").inputValue()).toBe("33");
});

test("the whole stage states its own level, not the last target's", async ({ page }) => {
  // "Use this enemy" wrote hp/def/atk and the caps but never the level,
  // so a Nightmare-tier stage was scored at whatever level the previous
  // target had — an arena defender's 60. The level DIVIDES in the damage
  // formulas, so this one moved real numbers.
  await mockTauri(page, {
    overrides: {
      stage_tuning: {},
      hero_stats: {
        "3500": {
          hp: 125,
          atk: 93,
          def: 82,
          spd: 110,
          res: 30,
          acc: 0,
          critRate: 15,
          critDmg: 50,
          boss: false,
        },
        "6570": {
          hp: 95,
          atk: 95,
          def: 85,
          spd: 90,
          res: 300,
          acc: 0,
          critRate: 15,
          critDmg: 50,
          boss: false,
        },
      },
    },
  });
  await openScenario(page);

  // The configured default's level, before any stage is picked.
  expect(await enemyField(page, "Level").inputValue()).toBe("60");

  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Dungeons", "Dragon's Lair");
  // From the stage chip, the whole stage is picked until a champion is,
  // and the button names it.
  await dialog.getByRole("button", { name: "Use this enemy", exact: true }).click();
  await expect(dialog).toBeHidden();

  // The stage's own champions are levelled far above an arena defender, so
  // any honest fold lands above 60. The exact number is the corpus's to state.
  const level = Number(await enemyField(page, "Level").inputValue());
  expect(level).toBeGreaterThan(60);
});
