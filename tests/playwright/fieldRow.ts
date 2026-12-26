/**
 * One settings row (`FieldRow`) by its label: the row is a group named by
 * it, so a spec reaches the row's control without counting the divs
 * around the label — a label's own wrapper is a div too, and a
 * `div.filter(has label).last()` landed on it the day it became one.
 */
import type { Locator, Page } from "@playwright/test";

export function fieldRow(scope: Page | Locator, label: string): Locator {
  return scope.getByRole("group", { name: label, exact: true });
}
