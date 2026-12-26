/**
 * Every big delete/remove/reset asks first, the same way:
 * a question as the title, one line on what goes and what stays,
 * Cancel beside the verb. ONE dialog serves the whole app (`ConfirmProvider`),
 * so this pins the shape once and then the rule at a few very different
 * sites — a reset, a delete inside another dialog, a clear.
 *
 * The rule itself: ask before removing a saved thing or resetting a panel; do
 * not ask when taking one item out of a list being edited in place. The last
 * test pins the "do not" half, so the ask never spreads to every ✕.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, presetRow, readInvokeLog } from "./tauri-mock";
import { acceptConfirm, confirmDialog, declineConfirm } from "./confirm";

const CONFIGS = {
  store_get: {
    ...(DEFAULT_RESPONSES.store_get as Record<string, unknown>),
    presets: [
      presetRow("cfg-a", "Arena Kael", { order: 0 }),
      presetRow("cfg-b", "Dragon 25", { order: 1 }),
    ],
  },
};

async function openOptimizer(page: Page, overrides: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
}

// The whole-setup Reset is a row of the config menu:
// each tab bar resets its own tab, so the header has no button of its own.
const headerReset = (page: Page) => ({
  click: async () => {
    await page.getByRole("button", { name: /No config/ }).click();
    await page.getByRole("menuitem", { name: /Reset every tab/ }).click();
  },
});

test("a reset asks; Cancel and Escape leave everything as it was", async ({ page }) => {
  await openOptimizer(page);
  // Something to lose: weight eHP.
  const ehpRow = page.getByRole("row", { name: /^eHP/ });
  await ehpRow.getByRole("slider").focus();
  await page.keyboard.press("End");
  await expect(ehpRow.getByRole("slider")).toHaveAttribute("aria-valuenow", "100");

  await headerReset(page).click();
  const dialog = confirmDialog(page);
  await expect(dialog).toBeVisible();
  // The shape: a question, what goes / what stays, Cancel + the verb.
  await expect(dialog.getByText(/^Reset every panel for Kael\?$/)).toBeVisible();
  await expect(dialog.getByText(/Every panel goes back to defaults/)).toBeVisible();
  await declineConfirm(page);
  await expect(ehpRow.getByRole("slider")).toHaveAttribute("aria-valuenow", "100");

  await headerReset(page).click();
  await expect(confirmDialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(confirmDialog(page)).toBeHidden();
  await expect(ehpRow.getByRole("slider")).toHaveAttribute("aria-valuenow", "100");
});

test("Enter is the verb: the confirmed reset lands", async ({ page }) => {
  await openOptimizer(page);
  const ehpRow = page.getByRole("row", { name: /^eHP/ });
  await ehpRow.getByRole("slider").focus();
  await page.keyboard.press("End");
  await expect(ehpRow.getByRole("slider")).toHaveAttribute("aria-valuenow", "100");

  await headerReset(page).click();
  await expect(confirmDialog(page)).toBeVisible();
  // The verb has focus, so Enter commits without a mouse trip.
  await page.keyboard.press("Enter");
  await expect(confirmDialog(page)).toBeHidden();
  await expect(ehpRow.getByRole("slider")).toHaveAttribute("aria-valuenow", "0");
});

test("a delete inside the Manage dialog asks, and Cancel deletes nothing", async ({ page }) => {
  await openOptimizer(page, CONFIGS);
  await page.getByRole("button", { name: "No config" }).click();
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: /^Manage…/ })
    .click();
  const manage = page.getByRole("dialog").filter({ hasText: "Saved configs" });
  // A row is ticked, then the footer deletes the ticked (the rows carry no bin of their own).
  const row = manage
    .locator(".MuiStack-root")
    .filter({ hasText: "Dragon 25" })
    .filter({ has: page.getByRole("checkbox") })
    .last();
  await row.getByRole("checkbox").check();
  const del = manage.getByRole("button", { name: /^Delete \(1\)/ });
  await del.click();

  const dialog = confirmDialog(page);
  await expect(dialog.getByText("Delete Dragon 25?")).toBeVisible();
  await declineConfirm(page);
  await expect(manage.getByText("Dragon 25")).toBeVisible();
  expect(
    (await readInvokeLog(page)).filter((c) => c.command === "store_delete_preset"),
  ).toHaveLength(0);

  await del.click();
  await acceptConfirm(page, "Delete");
  await expect(manage.getByText("Dragon 25")).toHaveCount(0);
  const deletes = (await readInvokeLog(page)).filter((c) => c.command === "store_delete_preset");
  expect(deletes).toHaveLength(1);
  expect(deletes[0].args.id).toBe("cfg-b");
});

test("the bulk Delete names the count", async ({ page }) => {
  await openOptimizer(page, CONFIGS);
  await page.getByRole("button", { name: "No config" }).click();
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: /^Manage…/ })
    .click();
  const manage = page.getByRole("dialog").filter({ hasText: "Saved configs" });
  for (const box of await manage.getByRole("checkbox").all()) await box.check();
  await manage.getByRole("button", { name: /^Delete \(2\)/ }).click();
  await expect(confirmDialog(page).getByText("Delete 2 configs?")).toBeVisible();
  await acceptConfirm(page, "Delete");
  expect(
    (await readInvokeLog(page)).filter((c) => c.command === "store_delete_preset"),
  ).toHaveLength(2);
});
