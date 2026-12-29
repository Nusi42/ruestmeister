/**
 * Several games at once (docs/several-games.md): the account menu marks every
 * account in game, moves the window to one of them, or opens it in a window of
 * its own. What the app does once is the main window's alone.
 */
import { AGENT_CALL_EVENT } from "../../src/appEvents";
import { expect, test, type Page } from "./fixtures";
import {
  afterCommand,
  DEFAULT_RESPONSES,
  emitSfcSelection,
  mockTauri,
  readInvokeLog,
} from "./tauri-mock";

const stored = (account_id: string, label: string) => ({
  account_id,
  label,
  last_sync_ms: 1,
  artifacts: 3,
  champions: 2,
});
const ACCOUNTS = [stored("acc-one", "First Account"), stored("acc-two", "Second Account")];
const view = (social_id: string, name: string) => ({
  level: 60,
  total_power: 1,
  has_alliance: false,
  name,
  social_id,
  alliance_tag: null,
});
const inGame = (account_id: string, name: string, here = false, elsewhere = false) => ({
  account_id,
  name,
  here,
  elsewhere,
});
const online = (port: number) => ({ state: "online", logged_in: true, scene: "Bastion", port });

const TWO_GAMES = {
  store_accounts: ACCOUNTS,
  accounts_in_game: [
    inGame("acc-one", "First Account", true),
    inGame("acc-two", "Second Account"),
    inGame("acc-new", "New Account"),
  ],
  account_view: afterCommand(
    "account_show",
    view("acc-one", "First Account"),
    view("acc-two", "Second Account"),
  ),
  bridge_health: afterCommand("account_show", online(42790), online(42791)),
  store_sync: afterCommand(
    "account_show",
    { ...ACCOUNTS[0], changed: false },
    { ...ACCOUNTS[1], changed: false },
  ),
};

const button = (page: Page, label: string) =>
  page
    .locator("header, body")
    .getByRole("button", {
      name: label,
      exact: true,
    })
    .first();
const calls = async (page: Page, command: string) =>
  (await readInvokeLog(page)).filter((c) => c.command === command);

test("a click on another account in game moves the window to its game", async ({ page }) => {
  await mockTauri(page, { overrides: TWO_GAMES });
  await page.goto("/");
  await button(page, "First Account").click();
  const second = page.getByRole("menuitem", { name: /Second Account/ });
  await expect(second).toContainText("In game");
  // In game, and never synced here.
  await expect(page.getByRole("menuitem", { name: /New Account/ })).toContainText("In game");
  const before = (await calls(page, "account_view")).length;
  await second.click();
  await expect(button(page, "Second Account")).toBeVisible();
  expect((await calls(page, "account_show"))[0].args).toMatchObject({
    account: "acc-two",
    changing: false,
  });
  // The other game's own account and resources are read, not the last one's kept.
  await expect.poll(async () => (await calls(page, "account_view")).length).toBeGreaterThan(before);
  await expect(page.getByTestId("sync-chip")).toBeEnabled();
});

test("an account shown in another window stays there", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...TWO_GAMES,
      accounts_in_game: [
        inGame("acc-one", "First Account", true),
        inGame("acc-two", "Second Account", false, true),
      ],
      account_show: "other_window",
      account_view: view("acc-one", "First Account"),
      bridge_health: online(42790),
    },
  });
  await page.goto("/");
  await button(page, "First Account").click();
  const second = page.getByRole("menuitem", { name: /Second Account/ });
  await expect(second).toContainText("In game, in another window");
  await second.click();
  await expect.poll(async () => (await calls(page, "account_show")).length).toBe(1);
  await expect(button(page, "First Account")).toBeVisible();
});

test("an account in game opens in a window of its own", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...TWO_GAMES,
      store_accounts: [...ACCOUNTS, stored("acc-off", "Offline Account")],
    },
  });
  await page.goto("/");
  await button(page, "First Account").click();
  const own = (label: string) =>
    page.getByRole("button", { name: `Open ${label} in its own window` });
  await expect(own("Second Account")).toBeEnabled();
  await expect(own("First Account")).toBeDisabled();
  await expect(own("Offline Account")).toBeDisabled();
  await own("Second Account").click();
  await expect
    .poll(async () => (await calls(page, "account_window_open")).map((c) => c.args))
    .toEqual([{ account: "acc-two" }]);
  await expect(button(page, "First Account")).toBeVisible();
});

test("an account's own window shows that account and leaves the main window's work", async ({
  page,
}) => {
  const offline = { state: "offline", detail: { key: "backend.bridgeUnreachable" } };
  await mockTauri(page, {
    window: "account1",
    overrides: { store_accounts: ACCOUNTS, bridge_health: offline },
  });
  await page.goto("/?account=acc-two");
  await expect(button(page, "Second Account")).toBeVisible();
  await expect.poll(async () => (await calls(page, "window_busy")).length).toBeGreaterThan(0);
  // An agent's call is the main window's to answer.
  const hears = await page.evaluate(
    (name) => (window as unknown as { __listening: (n: string) => boolean }).__listening(name),
    AGENT_CALL_EVENT,
  );
  expect(hears).toBe(false);
  const log = (await readInvokeLog(page)).map((c) => c.command);
  for (const once of [
    "bridge_check",
    "game_attach",
    "game_launch",
    "take_over_state",
    "update_check",
  ])
    expect(log, once).not.toContain(once);
});

test("the Sellfile Creator opens on the account the window moves to", async ({ page }) => {
  const config = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  const frame = (playerId: string) => ({
    ...(DEFAULT_RESPONSES.sfc_frame as Record<string, unknown>),
    playerId,
  });
  await mockTauri(page, {
    overrides: {
      ...TWO_GAMES,
      get_config: { ...config, sfc: { embed: true, serve: true, simple: true, autostart: true } },
      sfc_frame: afterCommand("account_show", frame("acc-one"), frame("acc-two")),
    },
  });
  await page.goto("/");
  const creator = page.locator('iframe[title="Sellfile Creator"]');
  await expect(creator).toHaveAttribute("src", /playerid=acc-one/);
  await button(page, "First Account").click();
  await page.getByRole("menuitem", { name: /Second Account/ }).click();
  await expect(creator).toHaveAttribute("src", /playerid=acc-two/);
  expect((await calls(page, "sfc_frame")).at(-1)!.args).toEqual({ account: "acc-two" });
});

test("a creator's selection reaches the window of its account alone", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Gear", exact: true }).click();
  await expect(page.getByText("2 pieces")).toBeVisible();
  const selected = page.getByText(/^\d+ selected/).first();
  await emitSfcSelection(page, [9001, 9002], { account: "another-account" });
  await emitSfcSelection(page, [9001], { account: "test-social-1" });
  await expect(selected).toHaveText(/^1 selected/);
  await emitSfcSelection(page, [9001, 9002], { account: "another-account" });
  await emitSfcSelection(page, [9002], { account: "test-social-1" });
  await expect(selected).toHaveText(/^1 selected/);
});
