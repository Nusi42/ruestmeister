/**
 * A champion in a roster table, by her name. A table too narrow for every
 * column shows her portrait alone (the name goes where that brings one more
 * whole column into view, `docs/ui-rules.md`), so she is found by her row's
 * text, never by the name's own box.
 */
import type { Locator, Page } from "@playwright/test";

/** Her row. */
export const champRow = (scope: Page | Locator, name: string) =>
  scope.getByRole("row").filter({ hasText: name }).first();

/** Her identity cell — portrait and name — where her hover and menu sit. */
export const champCell = (scope: Page | Locator, name: string) =>
  champRow(scope, name).getByRole("cell").first();
