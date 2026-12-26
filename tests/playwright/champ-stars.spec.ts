/**
 * The star row's three layers: gold rank stars, purple
 * ascension over them, red AWAKENING over that.
 *
 * The nesting is the game's own rule — awakening ≤ ascension ≤ rank — and was
 * checked on live data before it was coded. That is what lets each layer simply recolour a
 * prefix of the one before it rather than compete for the same star.
 *
 * Colours are asserted as computed values because that is the whole feature:
 * the row's SHAPE never changes, only which stars are which colour, so a test
 * that only counted stars would pass with the feature removed.
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

const GOLD = "rgb(252, 211, 77)";
const PURPLE = "rgb(168, 85, 247)";
const RED = "rgb(239, 68, 68)";

/** A roster row. The typeId's ONES digit is the ascension (SSOT
 *  `heroIdDivisor` = 10), which is why 1004 means "ascension 4". */
function champ(id: number, typeId: number, awakening: number) {
  return {
    id,
    typeId,
    level: 60,
    grade: 6,
    marker: 0,
    locked: false,
    inStorage: false,
    inReserve: false,
    artifacts: {},
    ...(awakening > 0 ? { doubleAscend: { grade: awakening, blessingId: 1101 } } : {}),
  };
}

async function starColors(page: import("@playwright/test").Page, row: number) {
  // The identity cell only: other columns draw icons of their own (the
  // Last used clock), and those are not stars.
  const stars = page.locator("table tbody tr").nth(row).locator("td").first().locator("svg");
  const n = await stars.count();
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    out.push(await stars.nth(i).evaluate((e) => getComputedStyle(e).color));
  }
  return out;
}

async function openChampions(page: import("@playwright/test").Page, champions: unknown[]) {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  await page.setViewportSize({ width: 1400, height: 900 });
  await mockTauri(page, { overrides: { store_get: { ...base, champions: { champions } } } });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.locator("table tbody tr").first()).toBeVisible();
}

test("awakening paints red over the ascended purple, rank stays gold", async ({ page }) => {
  // 6 stars, ascension 4, awakening 2 → 2 red, 2 purple, 2 gold.
  await openChampions(page, [champ(60, 1004, 2)]);
  expect(await starColors(page, 0)).toEqual([RED, RED, PURPLE, PURPLE, GOLD, GOLD]);
});

test("a champion with no awakening keeps the old two-colour row", async ({ page }) => {
  // The regression that matters: adding a layer must not disturb the rows
  // that have none. Ascension 0 here, so every star is a rank star.
  await openChampions(page, [champ(60, 1010, 0)]);
  expect(await starColors(page, 0)).toEqual([GOLD, GOLD, GOLD, GOLD, GOLD, GOLD]);
});

test("a fully awakened champion shows no purple left", async ({ page }) => {
  // Awakening == ascension: the red layer covers the purple one exactly,
  // which is the boundary the nesting rule allows.
  await openChampions(page, [champ(60, 1003, 3)]);
  expect(await starColors(page, 0)).toEqual([RED, RED, RED, GOLD, GOLD, GOLD]);
});
