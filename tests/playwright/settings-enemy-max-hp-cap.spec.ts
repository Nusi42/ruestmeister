/**
 * The DEFAULTS column of Settings → Enemies carries the max-HP clamp
 * too (the defaults became that column).
 *
 * The Scenario card already asks it per champion; this is the value a NEW
 * champion's card starts from, so the two must agree on the rules — the row
 * belongs to a boss and to nobody else, and it keeps the three answers apart:
 * a number (this boss caps there), 0 (the cap takes everything) and empty
 * (this boss does not cap at all). Empty is not zero, which is why the field
 * is nullable rather than defaulting to 0.
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";
import { enemiesCard, enemyCell } from "./enemy-card";
import { fieldRow } from "./fieldRow";
import { openSettingsTab } from "./nav";

const enemyCard = enemiesCard;

/** The Defaults column's SHARE cap, by its own row label — so it survives any
 *  reordering of the table's rows. The table states the two cap shapes as two
 *  rows; this is the "% of max HP" one. */
const capField = (page: import("@playwright/test").Page) =>
  enemyCell(page, "Defaults", "Caps max-HP damage");

/** Set the Defaults column's enemy KIND — a Select in the table, where the
 *  standalone card used to offer a toggle group. */
async function setKind(page: import("@playwright/test").Page, kind: string) {
  const cell = await enemyCell(page, "Defaults", "Enemy kind");
  await cell.click();
  await page.getByRole("option", { name: kind, exact: true }).click();
}

async function openSettings(page: import("@playwright/test").Page) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await openSettingsTab(page, "Battle AI");
  await expect(enemyCard(page).getByText("Enemy kind", { exact: true })).toBeVisible();
}

/** The enemy block of the last config the screen wrote, or null while the
 *  edit is still inside the autosave debounce — every read polls, so a spec
 *  never races the timer. */
async function lastSavedEnemy(page: import("@playwright/test").Page) {
  const writes = (await readInvokeLog(page)).filter((c) => c.command === "save_config");
  if (writes.length === 0) return null;
  return (writes[writes.length - 1].args.config as { enemy: Record<string, unknown> }).enemy;
}

test("the cap row belongs to a boss, and to nobody else", async ({ page }) => {
  await mockTauri(page);
  await openSettings(page);
  const card = enemyCard(page);
  const label = card.getByText("Caps max-HP damage", { exact: true });

  // The shipped default aims at an arena defender, which carries no such
  // passive — so the row is absent before anything is touched.
  await expect(label).toHaveCount(0);

  // A wave enemy neither.
  await setKind(page, "Wave enemy");
  await expect(label).toHaveCount(0);

  // A boss does, prefilled with the legacy default rather than left blank.
  await setKind(page, "Boss");
  await expect(label).toHaveCount(1);
  await expect(await capField(page)).toHaveValue("10");

  // Picking away from the boss takes the clamp with it: the number was about
  // the boss, and a wave enemy must not inherit it.
  await setKind(page, "Wave enemy");
  await expect(label).toHaveCount(0);
  await expect
    .poll(async () => await lastSavedEnemy(page))
    .toMatchObject({ kind: "wave", max_hp_cap: null });
});

test('an emptied cap is "does not cap", which is not the same as 0', async ({ page }) => {
  await mockTauri(page);
  await openSettings(page);
  await setKind(page, "Boss");

  // A boss off the modern roster: the user says 5%.
  (await capField(page)).fill("5");
  await expect.poll(async () => (await lastSavedEnemy(page))?.max_hp_cap).toBeCloseTo(0.05, 5);

  // 0 is a real answer — "the cap takes everything" — and must survive as a
  // number rather than collapsing into the empty state.
  (await capField(page)).fill("0");
  await expect.poll(async () => (await lastSavedEnemy(page))?.max_hp_cap).toBe(0);

  // Emptying the field is the OTHER answer: this boss does not cap at all.
  (await capField(page)).fill("");
  await expect.poll(async () => (await lastSavedEnemy(page))?.max_hp_cap).toBeNull();
  await expect(await capField(page)).toHaveAttribute("placeholder", "∞");
});

test("a saved cap is what a fresh champion Scenario card starts at", async ({ page }) => {
  // The whole point of the setting: it seeds new work. 5% here must reach the
  // optimizer's own Enemy card for a champion that has never been set up.
  await mockTauri(page, {
    overrides: {
      get_config: {
        ...(DEFAULT_RESPONSES.get_config as Record<string, unknown>),
        enemy: {
          hp: 140000,
          def: 4500,
          level: 60,
          kind: "boss",
          ignore_def: 0.25,
          max_hp_cap: 0.05,
        },
      },
    },
  });
  await page.setViewportSize({ width: 1600, height: 1200 });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();

  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemy kind", { exact: true }) })
    .first();
  await expect(card.getByText("Caps max-HP damage at", { exact: true })).toHaveCount(1);
  await expect(fieldRow(card, "Caps max-HP damage at").getByRole("spinbutton")).toHaveValue("5");
});
