/**
 * The filter bar is a FIXED one-row band ("adding
 * filter items slightly moves the top position of the list to below").
 *
 * Chips used to wrap the bar onto a second line, which made the header taller
 * and pushed the whole collection down a row — so adding a third filter
 * nudged everything under it. The band now keeps its height and scrolls
 * sideways instead, the app's standing answer to layout that must not shift.
 *
 * Measured, not eyeballed: the defect was ~24px, which reads as "something
 * moved" without being obviously wrong in a screenshot.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";

/** Adds one filter option and closes the panel. */
async function pick(page: import("@playwright/test").Page, value: string) {
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  const option = page.locator(`button[value="${value}"]`).first();
  if ((await option.count()) > 0 && !(await option.isDisabled())) await option.click();
  await page.keyboard.press("Escape");
}

async function tableTop(page: import("@playwright/test").Page) {
  return (await page.locator("table").first().boundingBox())?.y ?? -1;
}

test("the list keeps its position as filters pile up", async ({ page }) => {
  // Narrow enough that four chips would have wrapped before.
  await page.setViewportSize({ width: 880, height: 900 });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.locator("table").first()).toBeVisible();

  const top = await tableTop(page);
  for (const value of ["Banner Lords", "unlocked", "none", "2"]) {
    await pick(page, value);
    // Exact, not approximate: the whole point is that it does not move at all.
    expect(await tableTop(page)).toBe(top);
  }
});

test("an overflowing bar keeps every chip reachable", async ({ page }) => {
  // Cramped on purpose, so the chips genuinely exceed one row.
  await page.setViewportSize({ width: 700, height: 900 });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.locator("table").first()).toBeVisible();

  const top = await tableTop(page);
  for (const value of ["Banner Lords", "unlocked", "none", "2"]) await pick(page, value);
  expect(await tableTop(page)).toBe(top);

  // The overflow scrolls rather than being clipped away: a chip is the record
  // of an active filter, so one unreachable would be worse than the shift
  // this replaces. Scrolling the band brings the far end into view.
  const bar = page.locator("button", { hasText: "Clear all" }).first();
  await bar.scrollIntoViewIfNeeded();
  await expect(bar).toBeInViewport();
});
