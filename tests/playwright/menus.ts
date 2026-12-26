/**
 * A right-click opens a MENU, everywhere ("one row,
 * one menu"): a thing's menu (`RowMenu`) or a control's (`useControlMenus`).
 * A spec that meant a right-click to DO something now opens the menu and
 * picks the row that does it.
 */
import type { Locator, Page } from "@playwright/test";

/** The open menu's row whose label starts with `label` (its detail line and
 *  key hint follow in the accessible name). */
export function menuRow(page: Page, label: string): Locator {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return page.getByRole("menuitem", { name: new RegExp(`^${escaped}`) });
}

/** Right-clicks `target` and picks `label` from the menu it opens. */
export async function rightClickPick(page: Page, target: Locator, label: string): Promise<void> {
  await target.click({ button: "right" });
  await menuRow(page, label).click();
}

/** The Routine page's Add step menu: opens it and picks the kind `label`. */
export async function addStep(page: Page, label: string): Promise<void> {
  await page.getByRole("button", { name: "Add step" }).click();
  await menuRow(page, label).click();
}
