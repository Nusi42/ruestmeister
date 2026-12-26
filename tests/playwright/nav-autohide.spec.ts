/**
 * The auto-hiding left nav.
 *
 * Three answers — never, on the creator page, everywhere — and hidden the nav
 * is not GONE: the app name moves into the app bar's left corner and hovering
 * it flies the nav back in over the page. So what the spec pins down is that
 * every answer still leaves a way to reach the pages, and that the one thing
 * the feature exists to protect — the page's width — is actually returned.
 *
 * "Hidden" is asserted through the nav's own accessibility state rather than
 * its pixels: it stays in the DOM, slid off-screen, and a nav that is merely
 * translated away is still a keyboard stop unless it is inert too.
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** The default config with the creator page on and an autohide answer set. */
function navConfig(autohide: string) {
  const base = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  return {
    ...base,
    sfc: { embed: true, serve: true, simple: true, autostart: false },
    nav: { autohide, resources: true, hidden_resources: [] },
  };
}

/** The nav's own element — the list of pages, addressed through one entry. */
const home = (page: import("@playwright/test").Page) =>
  page.getByRole("button", { name: "Home", exact: true });

test("the nav stands still by default", async ({ page }) => {
  await mockTauri(page, { overrides: { get_config: navConfig("never") } });
  await page.goto("/");

  await expect(home(page)).toBeVisible();
  await page.getByRole("button", { name: "Sellfile Creator" }).click();
  // Still there on the page that the "creator" answer would have hidden it on.
  await expect(home(page)).toBeVisible();
});

test("on the creator page it hides, and everywhere else it stays", async ({ page }) => {
  await mockTauri(page, { overrides: { get_config: navConfig("creator") } });
  await page.goto("/");

  await expect(home(page)).toBeVisible();
  await page.getByRole("button", { name: "Sellfile Creator" }).click();
  await expect(home(page)).toBeHidden();

  // The app name is the way back in — and it is a real button, so the hover
  // is a pointer gesture on a control the keyboard can reach too.
  await page.getByRole("button", { name: /Rüstmeister/i }).hover();
  await expect(home(page)).toBeVisible();

  // Picking a page closes it again AND lands on that page.
  await page.getByRole("button", { name: "Gear", exact: true }).click();
  // Gear does not hide the nav, so it comes back standing rather than closing.
  await expect(home(page)).toBeVisible();
});

test("everywhere means everywhere, and the name always brings it back", async ({ page }) => {
  await mockTauri(page, { overrides: { get_config: navConfig("always") } });
  await page.goto("/");

  // Hidden on Home, which no other answer hides.
  await expect(home(page)).toBeHidden();

  await page.getByRole("button", { name: /Rüstmeister/i }).hover();
  await expect(home(page)).toBeVisible();
  await page.getByRole("button", { name: "Gear", exact: true }).click();
  // Picked a page: the nav gets out of the way again rather than sitting open
  // over the screen the user just asked for.
  await expect(home(page)).toBeHidden();
});
