/**
 * The champion table's HEADER DOES NOT MOVE as the selection changes
 * (with two screenshots of the same toolbar a row apart).
 *
 * Two things made it move. The live "{n} selected" appeared at the first
 * tick and grew with the count — "395 selected" is wider than "2 selected" —
 * and the actions row wraps, so past three digits the view toggles beside it
 * were pushed onto a line of their own. A toolbar that reflows while you use
 * it moves the control you were reaching for.
 *
 * Both halves are fixed here: the count has a reserved, ellipsing slot
 * (`CONTROLS.slots.selectedCount`) and is always drawn, and the actions wrap
 * as ONE block rather than breaking apart mid-group.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import { openSubject } from "./picker";

async function openPicker(page: Page) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
  return openSubject(page, "Champions");
}

test("the toolbar's controls hold their place however many are selected", async ({ page }) => {
  const dialog = await openPicker(page);
  // A control at the END of the actions group — the far side of the count,
  // so anything that moves the count moves this.
  const toggle = dialog.getByRole("button", { name: "Sort by" });

  // Nothing ticked: the count is empty, but its slot is already held.
  const empty = await toggle.boundingBox();

  await dialog.getByText("Kael", { exact: false }).first().click();
  const one = await toggle.boundingBox();

  // Everyone: the count is at its widest, which is what used to wrap the row.
  await dialog.getByRole("button", { name: "Select all" }).click();
  // Off the button, so its hover plate cannot cover what is being measured.
  await page.mouse.move(900, 900);
  const many = await toggle.boundingBox();

  expect(one!.y).toBe(empty!.y);
  expect(one!.x).toBe(empty!.x);
  expect(many!.y).toBe(empty!.y);
  expect(many!.x).toBe(empty!.x);
});
