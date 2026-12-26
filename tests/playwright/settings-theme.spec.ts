/**
 * The Theme setting (Settings › Language & appearance): a pick re-colours the
 * whole app at once and is saved; a saved theme is the one the app starts in;
 * the colour-blind palette follows each theme with a variant that reads on
 * its ground. The contrast of every pairing is `src/themeContrast.test.ts`.
 */
import { expect, test } from "./fixtures";
import { defaultConfigForTest, mockTauri, readInvokeLog } from "./tauri-mock";

const html = (page: import("@playwright/test").Page) => page.locator("html");
/** Picks a theme from the Theme list: the one combobox showing a theme's name. */
const pickTheme = async (page: import("@playwright/test").Page, name: string) => {
  await page
    .getByRole("combobox")
    .filter({ hasText: /^(Navy|Dusk|Parchment|Mist)$/ })
    .click();
  await page.getByRole("option", { name, exact: true }).click();
};
const cssVar = (page: import("@playwright/test").Page, name: string) =>
  page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);

test("a picked theme is on at once, saved, and the colour-blind set follows it", async ({
  page,
}) => {
  await mockTauri(page);
  await page.goto("/");
  await expect(html(page)).toHaveAttribute("data-mui-color-scheme", "dark");
  await page.getByRole("button", { name: "Settings" }).click();

  await pickTheme(page, "Mist");
  await expect(html(page)).toHaveAttribute("data-mui-color-scheme", "mist");
  // Tinted, not white.
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(221, 226, 234)");
  await expect
    .poll(async () => {
      const saves = (await readInvokeLog(page)).filter((c) => c.command === "save_config");
      return (saves.at(-1)?.args?.config as { appearance?: { theme?: string } } | undefined)
        ?.appearance?.theme;
    })
    .toBe("mist");

  // Red-green on a light ground is the darker blue; on Navy it is the usual one.
  await page.getByRole("button", { name: "Red-green" }).click();
  await expect.poll(() => cssVar(page, "--mui-palette-success-main")).toBe("#006096");
  await pickTheme(page, "Navy");
  await expect(html(page)).toHaveAttribute("data-mui-color-scheme", "dark");
  await expect.poll(() => cssVar(page, "--mui-palette-success-main")).toBe("#0072B2");
  await pickTheme(page, "Dusk");
  await expect(html(page)).toHaveAttribute("data-mui-color-scheme", "dusk");
  await expect.poll(() => cssVar(page, "--mui-palette-success-main")).toBe("#3a9ee0");
});

test("the saved theme is the one the app starts in", async ({ page }) => {
  const config = defaultConfigForTest();
  await mockTauri(page, {
    overrides: {
      get_config: { ...config, appearance: { ...config.appearance, theme: "parchment" } },
    },
  });
  await page.goto("/");
  await expect(html(page)).toHaveAttribute("data-mui-color-scheme", "light");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(221, 213, 194)");
  // The light inks, not the bright ones the dark themes use.
  expect(await cssVar(page, "--ink-stat-4")).toBe("#735700");
});

test("a second window wears the saved theme too", async ({ page }) => {
  const config = defaultConfigForTest();
  await mockTauri(page, {
    overrides: { get_config: { ...config, appearance: { ...config.appearance, theme: "mist" } } },
  });
  await page.goto("/?window=chat");
  await expect(html(page)).toHaveAttribute("data-mui-color-scheme", "mist");
});
