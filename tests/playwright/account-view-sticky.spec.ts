/**
 * The viewed account is the USER's pick, and the bridge does not take it back
 * ("if I switch the account in the app, any time the
 * bridge sends new data the app switches back to the active account — so I
 * can't use the other accounts while the bridge is online").
 *
 * Two mechanisms in `state.tsx` conspired to produce that:
 *
 *   1. `sync()` called `setViewAccount(report.account_id)` unconditionally.
 *      The live poll runs on an interval AND on every window focus and
 *      visibility change, so each quiet tick re-pointed the app at the live
 *      account within seconds of a pick.
 *   2. `pickIsCurrent` compared `pickedAgainst` to `liveSocialId` by equality.
 *      That id is null whenever the bridge is offline, so a dropout — or a
 *      pick made while offline — read as an in-game account switch and retired
 *      the pick on its own.
 *
 * A pick is now retired only by a live id that NAMES a different account. The
 * Sync pill reads the account IN GAME, so while a saved account is shown it is
 * disabled with its reason; picking the live account turns it back on.
 */
import { BACKEND_MSG } from "../../src/appMessages";
import { expect, test, type Page } from "./fixtures";
import { afterCalls, mockTauri, readInvokeLog } from "./tauri-mock";

/** Two stored accounts; `acc-live` is the one the game is running. */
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

const SYNC_REPORT = {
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
};

async function boot(page: Page, extra: Record<string, unknown> = {}) {
  await mockTauri(page, {
    overrides: {
      store_accounts: ACCOUNTS,
      account_view: LIVE_VIEW,
      store_sync: SYNC_REPORT,
      ...extra,
    },
  });
  await page.goto("/");
}

/** The header switcher wears a Tooltip, so its accessible name is the tip,
 *  not its text — match the visible label instead (as keyed-results does). */
const switcher = (page: Page, label: string) => page.locator("button", { hasText: label });

/** Picks a stored account from the header's account menu. */
async function pick(page: Page, label: string) {
  await switcher(page, "Live Account").first().click();
  await page.getByRole("menuitem", { name: new RegExp(label) }).click();
}

test("a background sync does not take the account pick back", async ({ page }) => {
  await boot(page);
  await expect(switcher(page, "Live Account").first()).toBeVisible();

  await pick(page, "Other Account");
  await expect(switcher(page, "Other Account").first()).toBeVisible();

  // Let the live poll actually tick. It runs every 3 s behind a 2 s floor
  // (`LIVE_SYNC_POLL_MS` / `FOCUS_SYNC_MIN_MS` in state.tsx), and a
  // visibility change asks for one too — so wait past the interval rather
  // than only firing the event, which the floor would swallow.
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect
    .poll(
      async () => (await readInvokeLog(page)).filter((c) => c.command === "store_sync").length,
      {
        timeout: 15_000,
      },
    )
    .toBeGreaterThan(1);

  // Still the user's pick. (Home's "Account Name" card reads the LIVE game,
  // not the viewed account — it rightly keeps naming the account in game.)
  await expect(switcher(page, "Other Account").first()).toBeVisible();
  // ...and the app knows it is not looking at the live one.
  // The sentence DESCRIBES the button rather than naming it (`Explainer`),
  // so it rides the hover plate — which only exists while the pointer is on
  // the control.
  await switcher(page, "Other Account").first().hover();
  await expect(page.getByText(/Viewing a saved account/)).toBeVisible();
});

test("a bridge dropout does not retire the account pick", async ({ page }) => {
  // The bridge goes offline a few health polls in, so `liveSocialId` flips to
  // null. That is "not known", not "the game switched account" — comparing it
  // by equality retired the pick and handed the view to the stored fallback.
  // Online for the opening polls — long enough to make the pick against a
  // known live account — then offline for the rest of the run.
  await boot(page, {
    bridge_health: afterCalls(
      2,
      { state: "online", logged_in: true, scene: "Bastion" },
      { state: "offline", detail: { key: BACKEND_MSG.BRIDGE_UNREACHABLE } },
    ),
  });

  await pick(page, "Other Account");
  await expect(switcher(page, "Other Account").first()).toBeVisible();

  // Let the health poll carry the app into the offline state (the Home card
  // that only renders when the bridge is down)...
  await expect(page.getByText("Game not running or not connected.")).toBeVisible({
    timeout: 15_000,
  });

  // ...and the pick survives it. Offline is not an in-game account switch.
  await expect(switcher(page, "Other Account").first()).toBeVisible();
  // The sentence DESCRIBES the button rather than naming it (`Explainer`),
  // so it rides the hover plate — which only exists while the pointer is on
  // the control.
  await switcher(page, "Other Account").first().hover();
  await expect(page.getByText(/Viewing a saved account/)).toBeVisible();
});

test("Sync waits while a saved account is shown, and works again on the live one", async ({
  page,
}) => {
  // A sync reads the account in game; the pill shows the one viewed. While
  // they differ a click would update an account the pill does not show.
  await boot(page);
  await pick(page, "Other Account");
  await expect(switcher(page, "Other Account").first()).toBeVisible();
  await expect(page.getByTestId("sync-chip")).toBeDisabled();

  await switcher(page, "Other Account").first().click();
  await page.getByRole("menuitem", { name: /Live Account/ }).click();
  await expect(switcher(page, "Live Account").first()).toBeVisible();

  const before = (await readInvokeLog(page)).filter((c) => c.command === "store_sync").length;
  await page.getByTestId("sync-chip").click();
  await expect
    .poll(async () => (await readInvokeLog(page)).filter((c) => c.command === "store_sync").length)
    .toBeGreaterThan(before);
});
