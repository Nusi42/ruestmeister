/**
 * The gear grid's selection verbs: the Gear screen gets
 * the Champions screen's handling, one for one — a header row of all / invert
 * / clear beside a checklist button whose menu repeats them and then lists the
 * tags, plus the desktop list keys on the grid itself.
 *
 * Gear presets are champion→gear snapshots, not sets of pieces, so the menu
 * here offers TAGS only — that difference is pinned below too.
 */
import { BACKEND_MSG } from "../../src/appMessages";
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** "Arena" is tag id 0 — the first of the defaults a fresh account shows. */
const ARENA = 0;
/** The Gear screen reads the STORE; offline is the honest fixture (see
 *  tags.spec.ts — with the game live the auto-sync re-reads the dump). */
const OFFLINE = { state: "offline", detail: { key: BACKEND_MSG.BRIDGE_UNREACHABLE } };

/** The fixture's two pieces, one of them tagged Arena. */
function taggedStore() {
  return {
    ...(DEFAULT_RESPONSES.store_get as Record<string, unknown>),
    tags: { gear: { "9001": [ARENA] } },
  };
}

async function openGear(page: Page, overrides: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: { bridge_health: OFFLINE, ...overrides } });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText("2 pieces")).toBeVisible();
}

/** The two fixture cards, in the grid's order (both +16). */
const cards = (page: Page) => page.getByText("+16", { exact: true });

test("the header carries all / invert / clear as buttons", async ({ page }) => {
  await openGear(page);
  const all = page.getByRole("button", { name: "Select all" });
  const invert = page.getByRole("button", { name: "Invert selection" });
  const clear = page.getByRole("button", { name: "Clear selection" });

  // Nothing selected: clearing is inert, selecting all is live.
  await expect(clear).toBeDisabled();
  await all.click();
  await expect(page.getByText("2 selected")).toBeVisible();
  // Everything shown is selected — "all" has nothing left to do.
  await expect(all).toBeDisabled();

  await invert.click();
  await expect(page.getByText(/\d+ selected/)).toHaveCount(0);
  await expect(all).toBeEnabled();
  await invert.click();
  await expect(page.getByText("2 selected")).toBeVisible();
  await clear.click();
  await expect(page.getByText(/\d+ selected/)).toHaveCount(0);
  await expect(clear).toBeDisabled();
});

test("a click toggles: clicking a selected card takes it back out", async ({ page }) => {
  await openGear(page);
  // The grid is a pile the user ticks — a plain click
  // adds, a second plain click on the same card removes, no modifier needed.
  await cards(page).first().click();
  await expect(page.getByText("1 selected")).toBeVisible();
  await cards(page).nth(1).click();
  await expect(page.getByText("2 selected")).toBeVisible();
  await cards(page).first().click();
  await expect(page.getByText("1 selected")).toBeVisible();
  await cards(page).nth(1).click();
  await expect(page.getByText(/\d+ selected/)).toHaveCount(0);
});

test("Ctrl+A, Ctrl+I and Esc are all, invert and clear on the grid", async ({ page }) => {
  await openGear(page);
  // A click focuses the scroll pane, so the keys land on the grid.
  await cards(page).first().click();
  await expect(page.getByText("1 selected")).toBeVisible();

  await page.keyboard.press("Control+a");
  await expect(page.getByText("2 selected")).toBeVisible();
  await page.keyboard.press("Control+i");
  await expect(page.getByText(/\d+ selected/)).toHaveCount(0);
  await page.keyboard.press("Control+i");
  await expect(page.getByText("2 selected")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByText(/\d+ selected/)).toHaveCount(0);
});

test("the arrows move a cursor, and Space toggles the card under it", async ({ page }) => {
  await openGear(page);
  const cursorCard = page.locator('[data-cursor="true"]');
  await cards(page).first().click();
  await expect(page.getByText("1 selected")).toBeVisible();

  // → moves the cursor AND the selection (a list box, like the roster).
  await page.keyboard.press("ArrowRight");
  await expect(cursorCard).toHaveCount(1);
  await expect(page.getByText("1 selected")).toBeVisible();
  // Ctrl+← browses back without touching the selection; Ctrl+Space adds.
  await page.keyboard.press("Control+ArrowLeft");
  await expect(page.getByText("1 selected")).toBeVisible();
  await page.keyboard.press("Control+Space");
  await expect(page.getByText("2 selected")).toBeVisible();

  // Home selects the first alone; Shift+End ranges over both.
  await page.keyboard.press("Home");
  await expect(page.getByText("1 selected")).toBeVisible();
  await page.keyboard.press("Shift+End");
  await expect(page.getByText("2 selected")).toBeVisible();
});

test("the select menu carries the tags, and ticks combine", async ({ page }) => {
  await openGear(page, { store_get: taggedStore() });
  // The header's Select all first: both pieces.
  await page.getByRole("button", { name: "Select all", exact: true }).click();
  await expect(page.getByText("2 selected")).toBeVisible();
  await page.getByRole("button", { name: "Select by tag" }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByText("Tags · 1", { exact: true })).toBeVisible();

  // The tag row reads as complete for its own members, and its deselect
  // button takes only those back out.
  const arena = menu.getByRole("menuitem", { name: /Arena/ });
  await expect(arena.getByRole("checkbox")).toBeChecked();
  await arena.getByRole("button", { name: "Deselect Arena" }).click();
  await expect(page.getByText("1 selected")).toBeVisible();

  // Clear starts over; the menu stays open for the next pick.
  await menu.getByRole("menuitem", { name: "Clear selection" }).click();
  await expect(page.getByText(/\d+ selected/)).toHaveCount(0);
  await expect(menu).toBeVisible();
});

test("a partly selected tag shows a dash", async ({ page }) => {
  // Arena marks BOTH pieces, so a hand-picked one leaves it half selected.
  const dump = taggedStore();
  dump.tags = { gear: { "9001": [ARENA], "9002": [ARENA] } };
  await openGear(page, { store_get: dump });
  await cards(page).first().click();
  await expect(page.getByText("1 selected")).toBeVisible();

  await page.getByRole("button", { name: "Select by tag" }).click();
  const arena = page.getByRole("menu").getByRole("menuitem", { name: /Arena/ });
  const box = arena.getByRole("checkbox");
  await expect(box).not.toBeChecked();
  await expect(box).toHaveAttribute("data-indeterminate", "true");
  // A click on the row COMPLETES the set.
  await arena.click();
  await expect(page.getByText("2 selected")).toBeVisible();
  await expect(box).toBeChecked();
});

test("with no tags on these pieces the menu still carries Clear", async ({ page }) => {
  await openGear(page);
  await page.getByRole("button", { name: "Select all", exact: true }).click();
  await page.getByRole("button", { name: "Select by tag" }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: /No tags on these pieces yet/ })).toBeVisible();
  await menu.getByRole("menuitem", { name: /Clear selection/ }).click();
  await expect(page.getByText(/\d+ selected/)).toHaveCount(0);
});

// The optimizer's piece inspector hosts the SAME grid and the same
// `GearSelectionActions`, so its buttons are these buttons. It is not covered
// here: that panel only renders once the champion has a stat capture, which
// the mock's roster does not have (it shows the "no capture yet" hint
// instead), and the shared component is what the tests above exercise.

/** Leaving the screen and coming back finds the selection as left — the same
 *  promise the filter, sort and view already make.
 *  Retained per SCREEN, so a dialog built from the same grid still opens
 *  fresh; a picker's ticks would otherwise be answers nobody gave. */
test("the selection survives leaving the screen and coming back", async ({ page }) => {
  await openGear(page);
  await page.getByText("+16", { exact: true }).first().click();
  await expect(page.getByText("1 selected")).toBeVisible();

  // Away…
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByRole("table")).toBeVisible();
  // …and back.
  await page.getByRole("navigation").getByRole("button", { name: "Gear" }).click();
  await expect(page.getByText("1 selected")).toBeVisible();
});
