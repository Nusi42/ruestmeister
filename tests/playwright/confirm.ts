/**
 * The app's ONE confirmation dialog (`ConfirmProvider` in components.tsx):
 * every big delete/remove/reset asks through it. Specs that drive such a
 * gesture answer it here, so the answer is spelled once.
 */
import { expect, type Page } from "@playwright/test";

/** The confirmation dialog — the modal that offers Cancel beside a verb.
 *  `.last()` because it may stack over another dialog (a Manage dialog). */
export function confirmDialog(page: Page) {
  return page
    .getByRole("dialog")
    .filter({ has: page.getByRole("button", { name: "Cancel", exact: true }) })
    .last();
}

/** Presses the dialog's verb ("Delete", "Reset", "Clear", …) and waits for it
 *  to go. */
export async function acceptConfirm(page: Page, verb: string) {
  const dialog = confirmDialog(page);
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: verb, exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** Presses Cancel and waits for the dialog to go. */
export async function declineConfirm(page: Page) {
  const dialog = confirmDialog(page);
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toBeHidden();
}
