/**
 * Desktop list keys on the champion table: the
 * scroller holds focus, a click puts the cursor on its row, and from there
 * ↑ ↓ / Home / End move it (selecting in pick mode, browsing in select
 * mode), Ctrl+arrow moves without selecting, Shift+arrow extends the range,
 * Space / Ctrl+Space act on the cursor row, Enter picks it, Ctrl+A / Ctrl+I
 * / Esc are all / invert / clear. The mock's two-champion roster (Athel,
 * then Kael — the in-game order) is enough to prove every gesture.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { subjectFrame } from "./picker";
import { champCell } from "./roster";

const selectedRows = (page: import("@playwright/test").Page) =>
  page.locator("tbody tr.Mui-selected");

test.beforeEach(async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
});

test("arrows move a selecting cursor in pick mode; Ctrl browses, Shift ranges", async ({
  page,
}) => {
  // A click selects Athel (the first row) and puts the cursor there.
  await champCell(page, "Athel").click();
  await expect(selectedRows(page)).toHaveCount(1);
  await expect(selectedRows(page)).toContainText("Athel");

  // ↓ moves the cursor AND the selection (a list box).
  await page.keyboard.press("ArrowDown");
  await expect(selectedRows(page)).toHaveCount(1);
  await expect(selectedRows(page)).toContainText("Kael");
  // The cursor mark sits on the cursor row.
  await expect(page.locator('tbody tr[data-cursor="true"]')).toContainText("Kael");

  // Ctrl+↑ moves the cursor only; Ctrl+Space then toggles Athel in.
  await page.keyboard.press("Control+ArrowUp");
  await expect(selectedRows(page)).toHaveCount(1);
  await expect(page.locator('tbody tr[data-cursor="true"]')).toContainText("Athel");
  await page.keyboard.press("Control+Space");
  await expect(selectedRows(page)).toHaveCount(2);

  // End selects the last alone; Shift+Home extends the range to the first.
  await page.keyboard.press("End");
  await expect(selectedRows(page)).toHaveCount(1);
  await expect(selectedRows(page)).toContainText("Kael");
  await page.keyboard.press("Shift+Home");
  await expect(selectedRows(page)).toHaveCount(2);

  // Past the ends the cursor stays put.
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(selectedRows(page)).toHaveCount(1);
  await expect(selectedRows(page)).toContainText("Athel");
});

test("the portrait grid answers ← → too, on the same cursor", async ({ page }) => {
  await page.getByRole("button", { name: "Portraits only" }).click();
  const cursorCell = page.locator('[data-cursor="true"]');
  await page.getByText("Athel", { exact: true }).click();
  await expect(page.getByText("1 selected")).toBeVisible();
  await expect(cursorCell).toContainText("Athel");
  await page.keyboard.press("ArrowRight");
  await expect(cursorCell).toContainText("Kael");
  await expect(page.getByText("1 selected")).toBeVisible();
  // ← back, Shift+→ ranges over both.
  await page.keyboard.press("ArrowLeft");
  await expect(cursorCell).toContainText("Athel");
  await page.keyboard.press("Shift+ArrowRight");
  await expect(page.getByText("2 selected")).toBeVisible();
});

test("Ctrl+A, Ctrl+I and Esc are all, invert and clear", async ({ page }) => {
  await champCell(page, "Kael").click();
  await page.keyboard.press("Control+a");
  await expect(page.getByText("2 selected")).toBeVisible();
  await page.keyboard.press("Control+i");
  await expect(page.getByText(/\d+ selected/)).toHaveCount(0);
  await page.keyboard.press("Control+i");
  await expect(page.getByText("2 selected")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText(/\d+ selected/)).toHaveCount(0);
});

test("the header carries all / invert / clear as buttons", async ({ page }) => {
  const all = page.getByRole("button", { name: "Select all" });
  const invert = page.getByRole("button", { name: "Invert selection" });
  const clear = page.getByRole("button", { name: "Clear selection" });
  await expect(clear).toBeDisabled();
  await all.click();
  await expect(page.getByText("2 selected")).toBeVisible();
  await expect(all).toBeDisabled();
  await invert.click();
  await expect(page.getByText(/\d+ selected/)).toHaveCount(0);
  await expect(all).toBeEnabled();
  await invert.click();
  await clear.click();
  await expect(page.getByText(/\d+ selected/)).toHaveCount(0);
});

test("Enter picks the cursor row (the double-click)", async ({ page }) => {
  await champCell(page, "Athel").click();
  await page.keyboard.press("Enter");
  // The Champions page's pick jumps to the Optimizer with that champion.
  await expect(subjectFrame(page).getByRole("img", { name: "Athel", exact: true })).toBeVisible();
});

test("in select mode the arrows browse and Space toggles; Esc clears before it closes", async ({
  page,
}) => {
  // The pool-exclusions picker is the select-mode host.
  await page.setViewportSize({ width: 1500, height: 1200 });
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Slots & Glyphs", exact: true }).click();
  // The row's "+ Add" opens the picker (the empty state reads "none" beside it
  // since a pick row became one line).
  await page.getByRole("button", { name: "+ Add" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // These are TABLE-row gestures and a picker opens as the portrait grid
  // (Settings → Champion lists), so switch it to the table first — the same
  // click a user makes, and proof the switch keeps the dialog's state.
  await dialog.getByRole("button", { name: "Table with stats" }).click();
  const rows = dialog.locator("tbody tr.Mui-selected");

  // A click toggles Athel in and puts the cursor there; ↓ only browses.
  await dialog.getByText("Athel", { exact: false }).first().click();
  await expect(rows).toHaveCount(1);
  await page.keyboard.press("ArrowDown");
  await expect(rows).toHaveCount(1);
  await expect(dialog.locator('tbody tr[data-cursor="true"]')).toContainText("Kael");
  // Space toggles the cursor row in.
  await page.keyboard.press("Space");
  await expect(rows).toHaveCount(2);

  // First Esc clears the selection and keeps the dialog; the next closes it.
  await page.keyboard.press("Escape");
  await expect(rows).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

/** The roster keeps its selection across a remount, the same way the Gear
 *  screen does. Retained per SURFACE, so the champion
 *  PICKER — built from this very component — still opens with nothing ticked:
 *  it asks one question, and last time's answers are not this time's. */
test("the roster selection survives leaving the screen and coming back", async ({ page }) => {
  await champCell(page, "Athel").click();
  await expect(page.getByText("1 selected")).toBeVisible();

  await page.getByRole("navigation").getByRole("button", { name: "Gear" }).click();
  await expect(page.getByRole("button", { name: "Champions", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByText("1 selected")).toBeVisible();
});
