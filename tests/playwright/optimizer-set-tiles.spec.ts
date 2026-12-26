/**
 * A set tile's presses (docs/ui-rules.md, "A toggle in a wall"): one click
 * takes a lit tile back to neutral, the corner glyph excludes and includes,
 * the state line of a set with several counts changes the count, and the
 * right-click menu holds every one of these verbs.
 */
import { expect, test, type Page } from "./fixtures";
import { layoutSettled } from "./settle";
import { mockTauri } from "./tauri-mock";

/** Set ids from `docs/reference/data/artifact-sets.json`. */
const SET = { speed: 4, cursed: 12, stoneSkin: 48 } as const;

async function openSetsTab(page: Page) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Sets", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Sets", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await layoutSettled(page);
}

const tile = (page: Page, id: number) => page.locator(`button[value="${id}"]`).first();
/** The tile's cell: the tile, its corner glyph and its state-line press. */
const cell = (page: Page, id: number) => tile(page, id).locator("xpath=ancestor::div[1]");

async function pick(page: Page, row: string) {
  await page.getByRole("menuitem").filter({ hasText: row }).first().click();
  await expect(page.getByRole("menu")).toHaveCount(0);
}

test("one click clears a set required at 9 pieces", async ({ page }) => {
  await openSetsTab(page);
  await tile(page, SET.stoneSkin).click();
  await pick(page, "9 pieces");
  await expect(tile(page, SET.stoneSkin)).toContainText("9 pieces");

  // No picker on the way back: the lit tile's click is the clear.
  await tile(page, SET.stoneSkin).click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(tile(page, SET.stoneSkin)).toHaveAttribute("aria-pressed", "false");
  await expect(tile(page, SET.stoneSkin)).not.toContainText("pieces");
});

test("the corner glyph excludes a set and includes it again", async ({ page }) => {
  await openSetsTab(page);
  const ban = cell(page, SET.cursed).getByRole("button", { name: "Exclude this set" });
  // Out of sight until the tile is pointed at.
  await expect(ban).toBeHidden();
  await tile(page, SET.cursed).hover();
  await expect(ban).toBeVisible();
  await ban.click();
  await expect(tile(page, SET.cursed)).toContainText("excluded");

  // Excluded, the glyph stays in sight away from the pointer.
  await page.mouse.move(0, 0);
  const lift = cell(page, SET.cursed).getByRole("button", { name: "Stop excluding this set" });
  await expect(lift).toBeVisible();
  await lift.click();
  await expect(tile(page, SET.cursed)).not.toContainText("excluded");
});

test("the state line of a set with several counts changes the count", async ({ page }) => {
  await openSetsTab(page);
  await tile(page, SET.speed).click();
  await pick(page, "2 pieces");
  await expect(tile(page, SET.speed)).toContainText("required");

  await cell(page, SET.speed).getByRole("button", { name: "Change the piece count" }).click();
  await pick(page, "4 pieces");
  await expect(tile(page, SET.speed)).toContainText("4 pieces");
});

test("the right-click menu holds the counts, not required and the ban", async ({ page }) => {
  await openSetsTab(page);
  await tile(page, SET.speed).click({ button: "right" });
  const rows = page.getByRole("menuitem");
  for (const row of ["2 pieces", "4 pieces", "6 pieces", "Not required", "Exclude this set"])
    await expect(rows.filter({ hasText: row })).toHaveCount(1);
  await page.keyboard.press("Escape");

  // A set with one count says Require instead of its counts.
  await tile(page, SET.cursed).click({ button: "right" });
  await expect(rows.filter({ hasText: "Require this set" })).toHaveCount(1);
  await expect(rows.filter({ hasText: "Not required" })).toHaveCount(1);
  await pick(page, "Exclude this set");
  await expect(tile(page, SET.cursed)).toContainText("excluded");
});
