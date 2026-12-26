/**
 * A champion is one thing, drawn three ways.
 *
 * The Champions screen, a picker and the Teams screen are the same champions
 * through the same view switch — grid, table, card — and each opens as its
 * OWN configured default, because the three are asked different questions.
 * These cover the seam: the defaults land per surface, the switch is the same
 * control everywhere, and one surface's choice never becomes another's.
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import { SUBJECT_BUTTON } from "./picker";

/** The shipped config with the three surface views set as named. */
function views(champions: string, picker: string, teams: string) {
  return {
    get_config: {
      ...(DEFAULT_RESPONSES.get_config as object),
      roster: {
        show_collection: true,
        show_vault: true,
        show_reserve: true,
        view_champions: champions,
        view_picker: picker,
        view_teams: teams,
      },
    },
  };
}

test("each surface opens as its OWN configured view", async ({ page }) => {
  // Deliberately all different, so a surface reading another's setting shows
  // up as the wrong view rather than passing by coincidence.
  await mockTauri(page, { overrides: views("table", "grid", "card") });
  await page.goto("/");

  // The Champions screen: a table, so it has table rows.
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.locator("tbody tr").first()).toBeVisible();

  // A picker: the portrait grid, so it has none.
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("button", { name: SUBJECT_BUTTON }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("tbody tr")).toHaveCount(0);
  await expect(dialog.getByText("Kael", { exact: false }).first()).toBeVisible();
  await page.keyboard.press("Escape");
});

test("the Champions screen can be switched to cards, and stays there", async ({ page }) => {
  await mockTauri(page, { overrides: views("table", "grid", "card") });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.locator("tbody tr").first()).toBeVisible();

  // The card view draws the champion's WORN gear and her stats in the cell —
  // the same body the hover plate shows, which is the point of it.
  await page.getByRole("button", { name: "Full cards" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await expect(page.getByText("Kael", { exact: false }).first()).toBeVisible();

  // Leaving the screen and coming back finds it as left (the retained
  // filter/view contract every champion list keeps).
  await page.getByRole("button", { name: "Gear" }).click();
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(0);
});

test("a picker's view is its own — switching it leaves the Champions screen alone", async ({
  page,
}) => {
  await mockTauri(page, { overrides: views("table", "grid", "card") });
  await page.goto("/");

  // Switch the PICKER to the table.
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("button", { name: SUBJECT_BUTTON }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Table with stats" }).click();
  await expect(dialog.locator("tbody tr").first()).toBeVisible();
  await page.keyboard.press("Escape");

  // The Champions screen is still the table it was configured as — and it is
  // a SEPARATE table, not the picker's: switching it to cards below must not
  // reach back into the dialog.
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await page.getByRole("button", { name: "Full cards" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(0);

  // The picker kept the table it was switched to.
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("button", { name: SUBJECT_BUTTON }).first().click();
  await expect(dialog.locator("tbody tr").first()).toBeVisible();
});
