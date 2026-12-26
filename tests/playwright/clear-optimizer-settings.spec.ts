/**
 * Champions page → right-click → "Clear Optimizer settings".
 *
 * Puts a champion's whole optimizer setup back to the factory defaults in one
 * gesture — the alternative being eight per-panel Resets, per champion.
 *
 * Two claims:
 *
 *   1. It ASKS first. It throws away work that took a while to dial in, over
 *      however many champions are ticked, and nothing on screen shows what was
 *      lost — the house rule for a big removal.
 *   2. Cancelling writes NOTHING. A confirm that has already done the damage
 *      is not a confirm.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";
import { acceptConfirm, declineConfirm } from "./confirm";

/** A stored setup for Kael (60) that is plainly not the factory default. */
function dumpWithSettings() {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.settings = {
    "60": { stats: [], damage: { enemy: { spd: 999 } } },
  };
  return dump;
}

async function openChampions(page: Page) {
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dumpWithSettings() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByText("Kael", { exact: false }).first()).toBeVisible();
}

/** The settings writes the page has made, newest last. */
async function settingsWrites(page: Page) {
  return (await readInvokeLog(page)).filter((c) => c.command === "store_save_settings");
}

test("it asks before it clears, and clearing writes the defaults", async ({ page }) => {
  await openChampions(page);
  await page.getByText("Kael", { exact: false }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Clear Optimizer settings" }).click();

  await acceptConfirm(page, "Clear");

  // One champion ticked, one write — and it carries a fresh document rather
  // than the 999 SPD the store held.
  await expect.poll(async () => (await settingsWrites(page)).length).toBe(1);
  const wrote = (await settingsWrites(page))[0].args as {
    championId: number;
    settings: { damage: { enemy: { spd: number } } };
  };
  expect(wrote.championId).toBe(60);
  expect(wrote.settings.damage.enemy.spd).not.toBe(999);
});

test("cancelling clears nothing at all", async ({ page }) => {
  await openChampions(page);
  await page.getByText("Kael", { exact: false }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Clear Optimizer settings" }).click();

  await declineConfirm(page);

  // Not "no write yet" — no write ever. Given a moment to prove it.
  await page.waitForTimeout(300);
  expect(await settingsWrites(page)).toHaveLength(0);
});
