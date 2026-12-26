/**
 * Forgetting a stored account from the header's account menu:
 * it asks first — presets, builds and history go with it — the
 * store is told, the list re-reads, and the account IN GAME cannot be
 * forgotten (the next sync would bring it straight back).
 */
import { expect, test, type Page } from "./fixtures";
import { acceptConfirm, declineConfirm } from "./confirm";
import { afterCalls, mockTauri, readInvokeLog } from "./tauri-mock";

const ACCOUNTS = [
  { account_id: "acc-live", label: "Live Account", last_sync_ms: 2, artifacts: 3, champions: 2 },
  { account_id: "acc-other", label: "Other Account", last_sync_ms: 1, artifacts: 3, champions: 2 },
];

const LIVE_VIEW = {
  level: 60,
  total_power: 1,
  has_alliance: false,
  name: "Live Account",
  social_id: "acc-live",
  alliance_tag: null,
};

async function boot(page: Page) {
  await mockTauri(page, {
    overrides: {
      // The list as boot reads it (twice: on mount and once the live account
      // is known), then as it reads once the account is gone.
      store_accounts: afterCalls(2, ACCOUNTS, [ACCOUNTS[0]]),
      account_view: LIVE_VIEW,
      store_sync: {
        account_id: "acc-live",
        label: "Live Account",
        artifacts: 0,
        champions: 0,
        oracle_ok: 0,
        oracle_failed: 0,
        oracle_reused: 0,
        league: "gold",
        last_sync_ms: 2,
        changed: false,
      },
    },
  });
  await page.goto("/");
}

const switcher = (page: Page, label: string) => page.locator("button", { hasText: label });

const deletes = async (page: Page) =>
  (await readInvokeLog(page)).filter((c) => c.command === "store_delete_account");

test("forgetting a stored account asks, then removes it from the list", async ({ page }) => {
  await boot(page);
  await switcher(page, "Live Account").first().click();
  const forgetOther = page.getByRole("button", { name: "Forget Other Account" });
  await expect(forgetOther).toBeEnabled();

  // Cancel leaves everything as it was.
  await forgetOther.click();
  await declineConfirm(page);
  expect(await deletes(page)).toEqual([]);

  await switcher(page, "Live Account").first().click();
  await page.getByRole("button", { name: "Forget Other Account" }).click();
  await acceptConfirm(page, "Forget");

  await expect.poll(() => deletes(page)).toHaveLength(1);
  expect((await deletes(page))[0].args).toEqual({ accountId: "acc-other" });

  // The list re-read without it.
  await switcher(page, "Live Account").first().click();
  await expect(page.getByRole("menuitem", { name: /Other Account/ })).toHaveCount(0);
});

test("the account in game cannot be forgotten", async ({ page }) => {
  await boot(page);
  await switcher(page, "Live Account").first().click();
  await expect(page.getByRole("button", { name: "Forget Live Account" })).toBeDisabled();
});
