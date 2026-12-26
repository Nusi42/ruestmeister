/**
 * The app's one gesture for "all of them" on a filter row: Ctrl/⌘-click or
 * right-click gives every option of the row the clicked one's new state
 * (it replaced the row's older right-click = "show
 * only this", since one right-click cannot mean two things across the app).
 *
 * On a row where all-on folds to "no filter" the gesture is "clear the row"
 * from either side; on a tile wall it reaches one tier.
 */
import { rightClickPick } from "./menus";
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

async function openChampFilter(page: import("@playwright/test").Page) {
  await page.setViewportSize({ width: 1500, height: 1050 });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(page.locator('button[value="collection"]').first()).toBeVisible();
}

test("right-click offers every option the clicked one's new state", async ({ page }) => {
  await openChampFilter(page);
  const collection = page.locator('button[value="collection"]').first();
  const vault = page.locator('button[value="vault"]').first();
  const reserve = page.locator('button[value="reserve"]').first();
  // Both places start on (the shipped default shows collection + vault).
  await expect(collection).toHaveAttribute("aria-pressed", "true");
  await expect(vault).toHaveAttribute("aria-pressed", "true");

  // Vault is on, so its new state is OFF — and so is everyone's.
  await rightClickPick(page, vault, "All of them");
  await expect(collection).toHaveAttribute("aria-pressed", "false");
  await expect(vault).toHaveAttribute("aria-pressed", "false");

  // Ctrl-click is the same gesture: collection's new state is ON, for all
  // three — pressed even where nobody is (the vault, the reserve), since a
  // full row is the row's own resting look for "everything".
  await collection.click({ modifiers: ["Control"] });
  await expect(collection).toHaveAttribute("aria-pressed", "true");
  await expect(vault).toHaveAttribute("aria-pressed", "true");
  await expect(reserve).toHaveAttribute("aria-pressed", "true");
});

test("the gesture is taught on the hover, not left to be discovered", async ({ page }) => {
  await openChampFilter(page);
  await page.locator('button[value="collection"]').first().hover();
  await expect(page.getByText("Ctrl-click: all of them")).toBeVisible();
});

test("selecting every option keeps them all pressed, not none", async ({ page }) => {
  await openChampFilter(page);
  const bl = page.locator('button[value="Banner Lords"]').first();
  const de = page.locator('button[value="Dark Elves"]').first();
  // Untouched: nothing pressed, everything shown — the resting look.
  await expect(bl).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("2 champions")).toBeVisible();

  await bl.click();
  await expect(page.getByText("1 of 2 champions")).toBeVisible();

  // Selecting the LAST option is stored as "no filter" (`collapseFull`), and
  // that used to clear every button — picking everything looked exactly like
  // picking nothing. The buttons must keep saying
  // what the user chose.
  await de.click();
  await expect(bl).toHaveAttribute("aria-pressed", "true");
  await expect(de).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("2 champions")).toBeVisible();

  // And a click then REMOVES one, which is what a pressed button should do.
  await de.click();
  await expect(bl).toHaveAttribute("aria-pressed", "true");
  await expect(de).toHaveAttribute("aria-pressed", "false");
  await expect(page.getByText("1 of 2 champions")).toBeVisible();
});

test("emptying Place shows every place, not none", async ({ page }) => {
  // All three places occupied, so none of the options is out of reach.
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  const cs = (base.champions as { champions: Record<string, unknown>[] }).champions;
  await page.setViewportSize({ width: 1400, height: 950 });
  await mockTauri(page, {
    overrides: {
      store_get: {
        ...base,
        champions: {
          champions: [
            { ...cs[0], id: 60, inStorage: false, inReserve: false },
            { ...cs[1], id: 61, inStorage: true, inReserve: false },
            { ...cs[0], id: 62, inStorage: false, inReserve: true },
          ],
        },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await expect(page.locator('button[value="collection"]').first()).toBeVisible();

  // Opens on the Settings default: collection + vault, not the reserve.
  await expect(page.getByText("2 of 3 champions")).toBeVisible();

  await page.locator('button[value="collection"]').first().click();
  await expect(page.getByText("1 of 3 champions")).toBeVisible();

  // Switching the LAST place off is legitimate and reads as "no filter"
  // — the convention every other dimension follows.
  // Place used to forbid it, which left the row dead-ended one click short.
  await page.locator('button[value="vault"]').first().click();
  await expect(page.getByText("3 champions")).toBeVisible();
  for (const v of ["collection", "vault", "reserve"]) {
    await expect(page.locator(`button[value="${v}"]`).first()).toBeEnabled();
  }
});

test("an option nothing can reach does not answer the gesture", async ({ page }) => {
  await openChampFilter(page);
  // The fixture account has nobody in the reserve vault, so that option is
  // disabled under the other filters; the gesture declines from a button the
  // user cannot otherwise press.
  const reserve = page.locator('button[value="reserve"]').first();
  await expect(reserve).toBeDisabled();
  const collection = page.locator('button[value="collection"]').first();
  // A disabled button swallows the event; assert the STATE is untouched.
  await reserve.dispatchEvent("contextmenu");
  await expect(collection).toHaveAttribute("aria-pressed", "true");
  await expect(reserve).toHaveAttribute("aria-pressed", "false");
});
