/**
 * An account no sync has named yet (one brought in from a file, say) reads
 * as "Unnamed account" in the account menu — a name is words, an id is
 * evidence — and its id rides the row's hover.
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

const ACCOUNTS = [
  { account_id: "acc-live", label: "Live Account", last_sync_ms: 2, artifacts: 3, champions: 2 },
  { account_id: "acc-nameless", label: null, last_sync_ms: 1, artifacts: 3, champions: 2 },
];

test("an account with no name reads as one, its id only in the hover", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_accounts: ACCOUNTS,
      account_view: {
        level: 60,
        total_power: 1,
        has_alliance: false,
        name: "Live Account",
        social_id: "acc-live",
        alliance_tag: null,
      },
      // The live account's auto-sync answers for THAT account. The default
      // reply names the fixture's other account, and a loud sync points the
      // view at whatever it synced — so whenever it landed before the click
      // (a busy machine), the header read that unknown account as
      // "Unnamed account" and "Live Account" was nowhere to click.
      store_sync: {
        ...(DEFAULT_RESPONSES.store_sync as object),
        account_id: "acc-live",
        label: "Live Account",
      },
    },
  });
  await page.goto("/");
  await page.locator("button", { hasText: "Live Account" }).first().click();

  const row = page.getByRole("menuitem", { name: /Unnamed account/ });
  await expect(row).toBeVisible();
  await expect(page.getByRole("menu")).not.toContainText("acc-nameless");

  await row.getByText("Unnamed account").hover();
  await expect(page.getByRole("tooltip")).toContainText("acc-nameless");
});
