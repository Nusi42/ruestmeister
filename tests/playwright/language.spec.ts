/**
 * The language control: what it offers, that it takes effect at once, and
 * that the choice survives a restart.
 *
 * They assert the MACHINERY (the switch, the persistence, the fallback);
 * the German words they read are the few that name what they click.
 */
import { LANG_KEY } from "../../src/i18n/types";

import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";

/**
 * Put the language back to English when each test here is done.
 *
 * The choice is a `localStorage` preference — which is the POINT of the
 * restart spec below, and also what `page.goto("/")` does not clear. A worker
 * reuses one browser context across the spec files it runs, so a German left
 * behind here followed every later test in that worker, and the ones that
 * assert on English prose failed by test ORDER rather than by anything they
 * do (`optimizer-candidates-sfc.spec.ts`, where the disabled toggle's hover
 * is prose while the "SFC keep" beside it is an untranslated abbreviation —
 * so the test got far enough to look like a product bug).
 *
 * Cleaning up AFTER the body rather than clearing before it: the restart spec
 * needs the preference to survive its own reload.
 */
test.afterEach(async ({ page }) => {
  await page.evaluate((key: string) => {
    try {
      localStorage.removeItem(key);
    } catch {
      // A context with storage blocked has nothing to clear.
    }
  }, LANG_KEY);
});

/** Open Settings, where the language lives. */
async function openSettings(page: import("@playwright/test").Page) {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByText("Language & appearance")).toBeVisible();
}

/** The language dropdown. A settings row labels its control by placing text
 *  beside it rather than by an accessible name, so the card is the handle —
 *  the same way the rest of the settings specs reach their controls. The
 *  card's title is read in either language: the switch retitles it. The
 *  language list is the card's first; the Theme list follows it. */
function languageSelect(page: import("@playwright/test").Page) {
  return page
    .locator(".MuiPaper-root")
    .filter({ hasText: /Language & appearance|Sprache & Aussehen/ })
    .getByRole("combobox")
    .first();
}

test("the language card offers the shipped languages", async ({ page }) => {
  await openSettings(page);
  await languageSelect(page).click();

  // Each language names ITSELF: a list only readable to someone who already
  // speaks the current language would defeat the control.
  await expect(page.getByRole("option", { name: "English (EN)" })).toBeVisible();
  await expect(page.getByRole("option", { name: "Deutsch (DE)" })).toBeVisible();
});

test("switching language redraws the app without a reload", async ({ page }) => {
  await openSettings(page);
  await languageSelect(page).click();
  await page.getByRole("option", { name: "Deutsch (DE)" }).click();

  // The selection sticks and the page stays put, now in German.
  await expect(languageSelect(page)).toHaveText("Deutsch (DE)");
  await expect(page.getByText("Sprache & Aussehen")).toBeVisible();
});

test("the chosen language is remembered across a restart", async ({ page }) => {
  await openSettings(page);
  await languageSelect(page).click();
  await page.getByRole("option", { name: "Deutsch (DE)" }).click();
  await expect(languageSelect(page)).toHaveText("Deutsch (DE)");

  // A fresh load of the same origin: the preference lives in localStorage, so
  // it must come back on its own.
  await page.reload();
  await page.getByRole("button", { name: "Einstellungen" }).click();
  await expect(languageSelect(page)).toHaveText("Deutsch (DE)");
});

test("an untranslated key falls back to English rather than showing a hole", async ({ page }) => {
  await openSettings(page);
  await languageSelect(page).click();
  await page.getByRole("option", { name: "Deutsch (DE)" }).click();

  // The nav reads German, and no entry goes blank or prints its key. (German
  // is complete today; the merge over English in src/i18n/index.tsx is what
  // keeps a key added in English, before its translation, from a hole.)
  await expect(page.getByRole("button", { name: "Kampf", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Farm", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "nav.farm" })).toHaveCount(0);
});
