/**
 * UNCLAIMED inbox gear: the account does not own it
 * yet, so it is hidden on the Gear screen and left out of optimizer runs
 * BY DEFAULT — both overridable, because planning around a reward you are
 * about to claim is a fair thing to want.
 *
 * The defaults are the whole point, so they are what these pin: a regression
 * here is silent (a piece quietly joining a sellfile or a build you cannot
 * equip), not a crash.
 */
import { expect, test } from "./fixtures";
import { mockTauri, storeWithPieces } from "./tauri-mock";

/** The default account plus two unclaimed pieces (ids well clear of the
 *  fixture's own, mirroring the live shape: same row, one extra flag). */
const withInbox = () =>
  storeWithPieces([
    { id: 99001, inbox: true },
    { id: 99002, inbox: true },
  ]);

test("the gear screen hides unclaimed pieces but still counts them", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: { store_get: withInbox() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  // 4 pieces on the account, 2 of them unclaimed: the summary states both
  // halves, so nothing is hidden without the screen saying so.
  await expect(page.getByText("2 of 4 pieces")).toBeVisible();
});

test("unclaimed gear reaches the screen once ownership is widened", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: { store_get: withInbox() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  // Owned and Inbox are independent toggles; both on = everything. "Owned"
  // is disabled while it is the only one on, so the list can never empty out
  // into a state that silently shows everything.
  await expect(page.locator('button[value="owned"]')).toBeDisabled();
  await page.locator('button[value="inbox"]').click();
  await page.keyboard.press("Escape");
  await expect(page.getByText("4 pieces")).toBeVisible();
});

test("an account with an empty inbox is never asked about ownership", async ({ page }) => {
  // The control is a question about an empty set there, so it stays away.
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Gear" }).click();
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(page.locator('button[value="inbox"]')).toHaveCount(0);
});

test("the optimizer offers the inbox switch, off, only when there is inbox gear", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1100 });
  await mockTauri(page, { overrides: { store_get: withInbox() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Slots & Glyphs", exact: true }).click();
  await expect(page.getByText("Unclaimed Inbox gear")).toBeVisible();
  // A build made of gear you cannot equip is not an answer, so: OFF. The
  // switch is the last one on the Gear pool card (the rows above it are the
  // other-champions one and the tag pickers).
  const inboxSwitch = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Gear pool", { exact: true }) })
    .first()
    .getByRole("switch")
    .last();
  await expect(inboxSwitch).not.toBeChecked();
  await inboxSwitch.check();
  await expect(inboxSwitch).toBeChecked();
});
