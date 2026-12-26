/**
 * The Enemy card's "Caps max-HP damage at" — the boss passive that clamps
 * damage from skills scaling on the ENEMY'S max HP
 * (docs/reference/data/max-hp-damage-caps.md).
 *
 * Two things matter here and neither is cosmetic. The row exists only for a
 * BOSS, because only bosses carry the passive — offering it for an Arena
 * target would invent a clamp the fight does not have. And a picked stage
 * fills the champion's OWN cap, because the value is a property of the
 * difficulty variant (Klyssus at Stage 6 caps nothing; only her top tier
 * does), so guessing 10%-because-boss would be wrong for most of the ladder.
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

/** The cap field, found through its own label row so it survives any
 *  reordering of the card's fields. */
function capField(page: import("@playwright/test").Page) {
  return fieldRow(enemyCard(page), "Caps max-HP damage at").getByRole("spinbutton");
}

test("the cap row belongs to a boss, and to nobody else", async ({ page }) => {
  await mockTauri(page);
  await openScenario(page);
  const card = enemyCard(page);
  const label = card.getByText("Caps max-HP damage at", { exact: true });

  // Nothing picked: the fight's rules are unknown, so no clamp is offered.
  await expect(label).toHaveCount(0);

  // A PvP champion carries no such passive — still no row.
  await card.getByRole("button", { name: "PvP champion", exact: true }).click();
  await expect(label).toHaveCount(0);

  // A wave enemy neither.
  await card.getByRole("button", { name: "Wave enemy", exact: true }).click();
  await expect(label).toHaveCount(0);

  // A boss does, prefilled with the legacy default rather than left blank.
  await card.getByRole("button", { name: "Boss", exact: true }).click();
  await expect(label).toHaveCount(1);
});

test("picking a stage fills the boss own cap, not the kind default", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      hero_stats: {
        // A boss whose OWN passive caps at 5% — the modern roster. If the
        // card took the kind default it would read 10% here, which is the
        // bug this whole row exists to prevent.
        "21010": {
          hp: 900,
          atk: 120,
          def: 100,
          spd: 100,
          res: 30,
          acc: 0,
          critRate: 15,
          critDmg: 50,
          boss: true,
          maxHpCap: 0.05,
        },
      },
    },
  });
  await openScenario(page);
  const card = enemyCard(page);

  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Normal", exact: true }).click();
  await dialog.getByRole("button", { name: "Use this enemy", exact: true }).click();

  // The pick made it a boss AND stated her own cap: 5%, straight off her
  // passive, not the 10% a boss-shaped guess would have filled.
  await expect(card.getByText("Caps max-HP damage at", { exact: true })).toHaveCount(1);
  await expect(capField(page)).toHaveValue("5");
});

test("a boss that caps in HP fills the flat unit, not a share", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      hero_stats: {
        // The Chimera shape: no fractional cap at all, and a LEVEL-BANDED
        // ladder in HP instead. A share cannot say this — 10% of a
        // Nightmare Chimera's bar is hundreds of times its real ceiling —
        // so a card that only spoke percent would have to lie or say
        // nothing, and it used to say nothing.
        "21010": {
          hp: 900,
          atk: 120,
          def: 100,
          spd: 100,
          res: 30,
          acc: 0,
          critRate: 15,
          critDmg: 50,
          boss: true,
          maxHpCapFlat: [
            [100, 100000],
            [150, 120000],
            [200, 140000],
            [250, 160000],
            [280, 180000],
            [300, 200000],
          ],
        },
      },
    },
  });
  await openScenario(page);
  const card = enemyCard(page);

  await openEnemyPicker(page);
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Normal", exact: true }).click();
  await dialog.getByRole("button", { name: "Use this enemy", exact: true }).click();

  // The row is there and it is showing the FLAT unit, because that is the
  // unit this boss's own passive states.
  await expect(card.getByText("Caps max-HP damage at", { exact: true })).toHaveCount(1);
  await expect(card.getByRole("button", { name: "Flat HP", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // The stage's champion is level 1 in the mock, so the lowest band wins —
  // the ladder is read "first band at or above this level", exactly as the
  // passive's own ownersLevel branches are.
  await expect(capField(page)).toHaveValue("100000");
});

test("the two cap units are exclusive — switching clears the other", async ({ page }) => {
  await mockTauri(page);
  await openScenario(page);
  const card = enemyCard(page);
  await card.getByRole("button", { name: "Boss", exact: true }).click();

  // A boss starts on the fractional unit at the legacy default.
  await expect(card.getByRole("button", { name: "% of max HP", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(capField(page)).toHaveValue("10");

  // Switching to HP prefills the Clan Boss's 75,000 rather than carrying the
  // 10 across — a number in the wrong unit would read as 10 HP.
  await card.getByRole("button", { name: "Flat HP", exact: true }).click();
  await expect(capField(page)).toHaveValue("75000");

  // And back: the share returns, the flat value does not linger.
  await card.getByRole("button", { name: "% of max HP", exact: true }).click();
  await expect(capField(page)).toHaveValue("10");
});

test('emptying the flat field keeps the HP unit — "does not cap" is an answer', async ({
  page,
}) => {
  await mockTauri(page);
  await openScenario(page);
  const card = enemyCard(page);
  await card.getByRole("button", { name: "Boss", exact: true }).click();
  await card.getByRole("button", { name: "Flat HP", exact: true }).click();
  await expect(capField(page)).toHaveValue("75000");

  // The row's own tip says to empty the field for a boss that does not cap.
  // In HP that clears the value to null — which must NOT be read as "the user
  // switched back to percent": a derived toggle flipped the unit mid-edit and
  // swapped a percentage field in under the cursor.
  await capField(page).fill("");
  await expect(card.getByRole("button", { name: "Flat HP", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(capField(page)).toHaveValue("");

  // And typing carries on in HP, not in percent.
  await capField(page).fill("120000");
  await expect(capField(page)).toHaveValue("120000");
  await expect(card.getByRole("button", { name: "Flat HP", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});
