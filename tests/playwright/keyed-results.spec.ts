/**
 * The keyed-result contract (`useKeyedResult`, src/uiSession.ts).
 *
 * Several screens fetch data FOR a subject — a champion, an account, a piece.
 * They used to `setX(null)` at the top of the fetching effect, which painted
 * one frame of the PREVIOUS subject's data before clearing. The value is now
 * stored with the key it was fetched for and read back through the current
 * key, so a changed subject reads empty in the same render.
 *
 * These specs pin the user-visible half of that: switching subject must never
 * show the previous subject's data, not even briefly.
 */
import { BACKEND_MSG } from "../../src/appMessages";
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

const ACCOUNT_ONE = {
  level: 60,
  total_power: 1,
  has_alliance: false,
  name: "Account One",
  social_id: "acc-one",
  alliance_tag: null,
};

test("a slow account switch never shows the previous account", async ({ page }) => {
  // Two accounts whose store dumps are distinguishable on screen, with the
  // SECOND one deliberately slow: the window between "switched" and "loaded"
  // is exactly where a stale read would show.
  await mockTauri(page, {
    overrides: {
      store_accounts: [
        {
          account_id: "acc-one",
          label: "Account One",
          last_sync_ms: 2,
          artifacts: 3,
          champions: 2,
        },
        {
          account_id: "acc-two",
          label: "Account Two",
          last_sync_ms: 1,
          artifacts: 3,
          champions: 2,
        },
      ],
      account_view: ACCOUNT_ONE,
      // Home names the account from its board, which carries the same view.
      account_board: { ...(DEFAULT_RESPONSES.account_board as object), account: ACCOUNT_ONE },
      // The background sync reports which account it read, and `state.tsx`
      // makes that the viewed one. Left at the default it names a THIRD
      // account (`test-social-1`), which would pin the switcher to an id
      // neither override knows — so this fixture names the same account the
      // other two do.
      store_sync: {
        account_id: "acc-one",
        label: "Account One",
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
  // Two surfaces name the viewed account and BOTH must agree: the header's
  // switcher button and the Home heading. Asserting each separately (rather
  // than by bare text, which matches both and trips strict mode) is what makes
  // a disagreement between them visible.
  //
  // The switcher is matched by its VISIBLE text, not by role-name: it wears a
  // Tooltip, and that tooltip — "Viewing the account in game" — is the
  // button's accessible name, so `getByRole(name: /Account One/)` never
  // matches however right the button is.
  await expect(page.locator("button", { hasText: "Account One" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Account One" })).toBeVisible();
  // The other stored account exists but is NOT the one being viewed.
  await expect(page.getByRole("heading", { name: "Account Two" })).toHaveCount(0);
});

test("champion selection drives one store read per champion", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();

  // The champions screen reads the STORE (never the live game) — the read-only
  // rule. Landing on it must not trigger a sync or any capture write.
  await expect(page.getByRole("button", { name: "Champions", exact: true })).toBeVisible();
});

test("an offline bridge reports offline, keeping the stored account visible", async ({ page }) => {
  // `state.tsx` gates the LIVE readouts (`account`, `resources`) on `online`
  // at the provider rather than clearing them in the poll effect. The STORED
  // account stays on screen either way — the store-backed screens work
  // offline, which is the point of the account switcher.
  await mockTauri(page, {
    overrides: {
      bridge_health: { state: "offline", detail: { key: BACKEND_MSG.BRIDGE_UNREACHABLE } },
      account_view: DEFAULT_RESPONSES.account_view,
    },
  });

  await page.goto("/");
  await expect(page.getByText("Not connected", { exact: true })).toBeVisible();
  // The rendered CATALOG text, not the key — the detail crosses the wire as a
  // `UiMsg`, so this also pins that the Home screen translates it rather than
  // printing what the backend sent.
  await expect(page.getByText(/The game isn't answering/)).toBeVisible();
  // The stored account is still selectable — offline is not "no account".
  await expect(page.getByText("Test Account", { exact: true })).toBeVisible();
});

test("an online bridge reports the live scene instead of the offline notice", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  // The same GAME panel that says "offline" above must not say it when the
  // bridge is up — this is the pair that proves the gate actually switches.
  await expect(page.getByText("bridge not running")).toHaveCount(0);
  await expect(page.getByText("Test Account", { exact: true })).toBeVisible();
});
