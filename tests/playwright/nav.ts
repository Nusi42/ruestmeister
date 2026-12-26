/**
 * Opening a page from the nav rail. A page's name is matched EXACTLY: other
 * buttons carry it inside a longer name (the top bar's routine chip reads
 * "Routine run"), and a loose match fails every spec in strict mode the day
 * one appears. One helper, so that rule is written once.
 */
import { expect, type Page } from "@playwright/test";

/** Clicks the nav row named exactly `name`. */
export async function openPage(page: Page, name: string): Promise<void> {
  await page.getByRole("button", { name, exact: true }).click();
}

/** Opens one of the Settings page's tabs (App, Features, Battle AI, Lists &
 *  views). A tab shows its own cards alone; App is the one open at first. */
export async function openSettingsTab(page: Page, tab: string): Promise<void> {
  await page.getByRole("tab", { name: tab, exact: true }).click();
}

/** Opens a view tab by name: on the strip, or behind the strip's "Other
 *  tabs" when the strip has folded it. Waits for whichever the strip shows,
 *  so a strip still measuring is never read as missing a tab. */
export async function openViewTab(page: Page, name: string | RegExp): Promise<void> {
  const tab = page.getByRole("tab", { name, exact: typeof name === "string" });
  const more = page.locator("[data-more-tab]").first();
  await expect(tab.or(more).first()).toBeVisible();
  if (await tab.isVisible()) return tab.click();
  await more.click();
  await page.getByRole("menuitem", { name, exact: typeof name === "string" }).click();
}
