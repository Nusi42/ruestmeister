/**
 * The Scenario tab's fight is folded into the numbers BESIDE the gear, not just
 * into the solver.
 *
 * Every backend call folds the scenario's aura and area bonuses into the
 * champion context AND into the "right now" column the reference Min/Max are
 * read against (Rust `pool::apply_context_bonus`). The frontend kept its own
 * Current from the captured oracle sheet alone, so the two disagreed the moment
 * an aura existed: "Reachable" moved, "Current" sat still, a Min typed by
 * reading Current was satisfied by builds that looked worse than Current, and
 * every Results delta against the reference row was off by the aura.
 *
 * The other half of the same story is the Area-bonus row: a value is stored
 * under the area it belongs to, so with no area picked there is nowhere to put
 * one — the fields used to accept a number and drop it on the next render.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** An oracle capture, keyed the way the engine spells its stats (SSOT
 *  `artifacts.statKinds`) — the shape `sheetToAxes` decodes. Round numbers, so
 *  the arithmetic under test is legible in the assertion. */
const SHEET = {
  base: { Health: 15_000, Attack: 1_000, Defence: 1_000, Speed: 100, Accuracy: 10 },
  total: { Health: 5_000, Attack: 500, Defence: 200, Speed: 20 },
  artifacts: { Health: 5_000, Attack: 500, Defence: 200, Speed: 20 },
};

/** The default account with a captured sheet on champion 60. A capture lives
 *  in the bonuses family, keyed by champion id — the roster row carries no
 *  sheet of its own (`decodeChampions` joins the two). */
function withSheet() {
  const store = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  return { store_get: { ...store, bonuses: { heroes: { "60": SHEET } } } };
}

async function openOptimizer(page: Page, tab: string) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: withSheet() });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: tab, exact: true }).click();
}

/** The Aura & area card, whichever tab it is on. */
const auraCard = (page: Page) =>
  page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Aura & area", { exact: true }) })
    .first();

test("an aura moves the Stats tab's Current column", async ({ page }) => {
  await openOptimizer(page, "Scenario");

  // HP +20% of a 15,000 base = +3,000, on top of base 15,000 + total 5,000.
  await auraCard(page).getByRole("button", { name: "+ Add", exact: true }).click();
  const popover = page
    .locator(".MuiPopover-paper")
    .filter({ has: page.getByText("Aura", { exact: true }) })
    .first();
  // The clauses run in AURA_AXES order, which opens on HP.
  await popover.getByRole("spinbutton").first().fill("20");
  await page.keyboard.press("Tab");
  await expect(auraCard(page).getByText("+20%", { exact: true })).toBeVisible();

  // The catalogue is a Modal: while it is open the rest of the app is
  // aria-hidden, so the tabs are unreachable until it closes.
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Stats", exact: true }).click();
  // The HP row itself — `hasText: 'HP'` would match eHP's row first.
  const hpRow = page
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: "HP", exact: true }) })
    .first();
  // 15,000 + 5,000 + 3,000 — NOT the 20,000 the oracle sheet alone says.
  await expect(hpRow).toContainText("23,000");
});

test("an ACC aura adds flat points, not a share of base ACC", async ({ page }) => {
  // In the game an ACC or RES aura is flat: +30 ACC on
  // a base of 10 reads 40, where a percent would have read 13.
  await openOptimizer(page, "Scenario");
  await auraCard(page).getByRole("button", { name: "+ Add", exact: true }).click();
  const popover = page
    .locator(".MuiPopover-paper")
    .filter({ has: page.getByText("Aura", { exact: true }) })
    .first();
  // AURA_AXES order: HP, ATK, DEF, SPD, C.RATE, RES, ACC. A percent field
  // writes its "%", a points field writes none — 30 and 30% never look alike.
  const fieldBox = (i: number) =>
    popover
      .locator(".MuiInputBase-root")
      .filter({ has: page.getByRole("spinbutton") })
      .nth(i);
  await expect(fieldBox(0)).toContainText("%");
  await expect(fieldBox(6)).not.toContainText("%");
  await popover.getByRole("spinbutton").nth(6).fill("30");
  await page.keyboard.press("Tab");
  // Points carry no percent sign.
  await expect(auraCard(page).getByText("+30", { exact: true })).toBeVisible();

  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Stats", exact: true }).click();
  const accRow = page
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: "ACC", exact: true }) })
    .first();
  await expect(accRow).toContainText("40");
});

test("a stat reads its numbers with buffs only when its box is ticked", async ({ page }) => {
  // Damage always counts the picked buffs; a stat's box decides whether its
  // Min/Max/Cap — and the numbers beside them — do too.
  await openOptimizer(page, "Scenario");
  const own = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Own champion", { exact: true }) })
    .first();
  await own.getByRole("button", { name: "+ Add" }).click();
  await page.locator(".MuiPopover-paper").getByRole("button", { name: "Increase SPD 30%" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("tab", { name: "Stats", exact: true }).click();

  const box = page.getByRole("checkbox", { name: "SPD with buffs" });
  await expect(box).not.toBeChecked();
  // Only a stat a pick moves offers it.
  await expect(page.getByRole("checkbox", { name: "ATK with buffs" })).toBeHidden();
  const spdRow = page.getByRole("row").filter({ has: box });
  // Unticked: the plain 100 + 20.
  await expect(spdRow).toContainText("120");
  // Ticked: 120 × 1.3 — and the plain number is on the value's hover.
  await box.click();
  await expect(spdRow).toContainText("156");
  await spdRow.getByText("156", { exact: true }).hover();
  await expect(page.getByText("Without buffs: 120", { exact: true })).toBeVisible();
});

test("an area-bonus field waits for an area instead of swallowing the number", async ({ page }) => {
  await openOptimizer(page, "Scenario");
  const card = auraCard(page);

  // Nothing picked: the whole track list is still shown (it says what the row
  // is capable of), but no field will take a value it cannot store.
  const hpField = card.getByRole("spinbutton").first();
  await expect(hpField).toBeDisabled();

  // Pick an area and the same field comes alive.
  await card.getByRole("combobox").first().click();
  await page.getByRole("option").nth(1).click();
  await expect(card.getByRole("spinbutton").first()).toBeEnabled();
});
