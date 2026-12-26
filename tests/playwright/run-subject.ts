/**
 * RUNNING THE SUBJECT ON SCREEN, the way a user does now: keep it in the
 * queue, then ▶. The Run card has no running press any more — its one button
 * keeps the subject, and the queue's ▶ runs the queue with the subject in it
 * (and keeps it). A subject that is already kept just plays.
 */
import { type Page } from "@playwright/test";

/** Keep in queue, when the card still offers it. */
export async function keepSubject(page: Page) {
  await page.getByRole("button", { name: "Keep in queue", exact: true }).click();
}

/** Keep the subject (unless it is kept), then press ▶. */
export async function runSubject(page: Page) {
  const keep = page.getByRole("button", { name: "Keep in queue", exact: true });
  if ((await keep.count()) > 0 && (await keep.isEnabled())) await keep.click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
}
