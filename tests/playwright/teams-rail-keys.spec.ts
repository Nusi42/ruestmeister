/**
 * THE TEAMS RAIL under the keyboard: ↑ ↓ Home End move
 * the shown team through the app's one cursor idiom — the pane holds focus
 * and the shown row wears the ACCENT ring, never the shared near-white one
 * that read as a white border twice before. And a delete moves to the team
 * BELOW the one that went, else the one above, never back to the top.
 *
 * Delete is the rail's own key. It is the menu's
 * Delete by another route, so it asks the same way and a LOCKED team refuses
 * it the same way.
 */
import { expect, test, type Page } from "./fixtures";
import { acceptConfirm, declineConfirm } from "./confirm";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

const TEAMS = {
  order: ["t1", "t2", "t3"],
  teams: {
    t1: { name: "Alpha team", color: "#4dd0c0", entries: {}, plan: null },
    t2: { name: "Bravo team", color: "#4dd0c0", entries: {}, plan: null },
    t3: { name: "Charlie team", color: "#4dd0c0", entries: {}, plan: null },
  },
};

async function openTeams(page: Page) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.teams = TEAMS;
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(page.getByText("Alpha team").first()).toBeVisible();
}

/** The rail row of a team — the button whose text starts with the name. */
const railRow = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}`) }).first();

test("the arrows walk the rail, and the shown row wears the accent ring", async ({ page }) => {
  await openTeams(page);
  // A click seeds the cursor and lands focus on the pane.
  await railRow(page, "Alpha team").click();
  await expect(railRow(page, "Alpha team")).toHaveAttribute("data-cursor", "true");
  await page.keyboard.press("ArrowDown");
  await expect(railRow(page, "Bravo team")).toHaveAttribute("data-cursor", "true");
  await page.keyboard.press("End");
  await expect(railRow(page, "Charlie team")).toHaveAttribute("data-cursor", "true");
  await page.keyboard.press("ArrowUp");
  await expect(railRow(page, "Bravo team")).toHaveAttribute("data-cursor", "true");
  await page.keyboard.press("Home");
  await expect(railRow(page, "Alpha team")).toHaveAttribute("data-cursor", "true");

  // The ring on the cursor row is the ACCENT colour, the theme's primary —
  // asserted on the computed outline, because "not white" is the whole
  // point and only the paint can prove it.
  const outline = await railRow(page, "Alpha team").evaluate((el) => {
    const s = getComputedStyle(el);
    return { color: s.outlineColor, width: s.outlineWidth };
  });
  expect(outline.width).not.toBe("0px");
  expect(outline.color).not.toMatch(/rgb\(2[0-9][0-9], 2[0-9][0-9], 2[0-9][0-9]\)/);
});

test("Delete on the rail asks, and removes the shown team", async ({ page }) => {
  await openTeams(page);
  await railRow(page, "Bravo team").click();

  // Cancelling keeps it: the key is the menu's Delete, ask included.
  await page.keyboard.press("Delete");
  await declineConfirm(page);
  await expect(railRow(page, "Bravo team")).toBeVisible();

  await page.keyboard.press("Delete");
  await acceptConfirm(page, "Delete");
  await expect(page.getByText("Bravo team")).toHaveCount(0);
});

test("deleting the shown team moves to the one below it, else the one above", async ({ page }) => {
  await openTeams(page);
  await railRow(page, "Bravo team").click();
  await railRow(page, "Bravo team").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete team" }).click();
  await acceptConfirm(page, "Delete");
  // Bravo went; Charlie, below it, is shown — not Alpha at the top.
  await expect(page.getByText("Bravo team")).toHaveCount(0);
  await expect(railRow(page, "Charlie team")).toHaveAttribute("data-cursor", "true");

  // Charlie is last: with nothing below, the one above is shown.
  await railRow(page, "Charlie team").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete team" }).click();
  await acceptConfirm(page, "Delete");
  await expect(railRow(page, "Alpha team")).toHaveAttribute("data-cursor", "true");
});
