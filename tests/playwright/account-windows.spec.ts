/**
 * Several games at once (docs/several-games.md): the account menu marks every
 * account in game, moves the window to one of them, or opens it in a window of
 * its own. What the app does once is the main window's alone.
 */
import {
  ACCOUNT_START_EVENT,
  AGENT_CALL_EVENT,
  CONFIG_SAVED_EVENT,
  SYNC_PROGRESS_EVENT,
} from "../../src/appEvents";
import { LANG_KEY } from "../../src/i18n/types";
import { expect, test, type Page } from "./fixtures";
import {
  afterCommand,
  defaultConfigForTest,
  DEFAULT_RESPONSES,
  emitSfcSelection,
  emitTauriEvent,
  mockTauri,
  readInvokeLog,
  SLOW,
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

test("a long read of the game before does not hold up the next one's", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...TWO_GAMES,
      store_sync: afterCommand("account_show", SLOW, { ...ACCOUNTS[1], changed: false }),
    },
  });
  await page.goto("/");
  await expect.poll(async () => (await calls(page, "store_sync")).length).toBe(1);
  await emitTauriEvent(page, SYNC_PROGRESS_EVENT, {
    phase: "stats",
    done: 10,
    total: 1000,
    share: 0.03,
  });
  await expect(page.getByText("3%")).toBeVisible();
  await button(page, "First Account").click();
  await page.getByRole("menuitem", { name: /Second Account/ }).click();
  await expect(button(page, "Second Account")).toBeVisible();
  await expect(page.getByText("3%")).toHaveCount(0);
  await expect.poll(async () => (await calls(page, "store_sync")).length).toBeGreaterThan(1);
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
  // Its game is closed: the slot starts it instead.
  await expect(own("Offline Account")).toHaveCount(0);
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

const OFFLINE_TOO = {
  ...TWO_GAMES,
  store_accounts: [...ACCOUNTS, stored("acc-off", "Offline Account")],
};

const step = (page: Page, account: string | null, name: string) =>
  emitTauriEvent(page, ACCOUNT_START_EVENT, { account, step: name });

test("an account that is not in game is started and shown, asked for once", async ({ page }) => {
  await mockTauri(page, { overrides: OFFLINE_TOO });
  await page.goto("/");
  const start = async () => {
    await button(page, "First Account").click();
    await page.getByRole("button", { name: "Start Offline Account" }).click();
  };
  await start();
  const ask = page.getByRole("dialog", { name: "Start another game?" });
  await ask.getByRole("button", { name: "Cancel" }).click();
  expect(await calls(page, "account_start")).toEqual([]);
  await start();
  await ask.getByRole("button", { name: "Start" }).click();
  await expect
    .poll(async () => (await calls(page, "account_start")).map((c) => c.args))
    .toEqual([{ account: "acc-off" }]);
  await expect
    .poll(async () => (await calls(page, "account_show")).map((c) => c.args.account))
    .toEqual(["acc-off"]);
});

test("the dialog says what the start needs, and comes back for the user", async ({ page }) => {
  await mockTauri(page, { overrides: { ...OFFLINE_TOO, account_start: SLOW } });
  await page.addInitScript(() => localStorage.setItem("ruestmeister.accountStartAsked", "1"));
  await page.goto("/");
  await button(page, "First Account").click();
  await page.getByRole("button", { name: "Start Offline Account" }).click();
  await expect.poll(async () => (await calls(page, "account_start")).length).toBe(1);
  await step(page, "acc-off", "launcher");
  const dialog = page.getByRole("dialog", { name: "Starting Offline Account" });
  await expect(dialog).toContainText("Plarium Play closes and opens again");
  await dialog.getByRole("button", { name: "Hide" }).click();
  await expect(dialog).toHaveCount(0);
  // No second start while one runs.
  await button(page, "First Account").click();
  await expect(page.getByRole("menuitem", { name: /Offline Account/ })).toContainText("Starting…");
  await expect(page.getByRole("button", { name: "Start Offline Account" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await step(page, "acc-off", "pick");
  await expect(dialog).toContainText("start the game there");
  await dialog.getByRole("button", { name: "Stop the start" }).click();
  await expect.poll(async () => (await calls(page, "account_start_cancel")).length).toBe(1);
  await emitTauriEvent(page, ACCOUNT_START_EVENT, null);
  await expect(dialog).toHaveCount(0);
});

test("another account than the wanted one is shown and named", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...OFFLINE_TOO,
      account_start: { account_id: "acc-two", name: "Second Account" },
    },
  });
  await page.addInitScript(() => localStorage.setItem("ruestmeister.accountStartAsked", "1"));
  await page.goto("/");
  await button(page, "First Account").click();
  await page.getByRole("button", { name: "Start Offline Account" }).click();
  await expect(page.getByRole("dialog", { name: "Another account started" })).toContainText(
    "Second Account",
  );
  await expect
    .poll(async () => (await calls(page, "account_show")).map((c) => c.args.account))
    .toEqual(["acc-two"]);
});

test("a new account is chosen in Plarium Play", async ({ page }) => {
  await mockTauri(page, { overrides: { ...OFFLINE_TOO, account_start: SLOW } });
  await page.addInitScript(() => localStorage.setItem("ruestmeister.accountStartAsked", "1"));
  await page.goto("/");
  await button(page, "First Account").click();
  await page.getByRole("menuitem", { name: /Start another account/ }).click();
  await expect
    .poll(async () => (await calls(page, "account_start")).map((c) => c.args))
    .toEqual([{ account: null }]);
  await step(page, null, "pick");
  await expect(page.getByRole("dialog", { name: "Starting another account" })).toContainText(
    "Pick the account in Plarium Play",
  );
});

test("settings saved in another window show here, and a save here keeps them", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("button", { name: "Red-green" })).toBeVisible();

  const config = defaultConfigForTest();
  const theirs = { ...config, appearance: { ...config.appearance, theme: "mist" } };
  await page.evaluate(async (saved) => {
    const { __TAURI_INTERNALS__: tauri } = window as unknown as {
      __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<unknown> };
    };
    await tauri.invoke("save_config", { config: saved });
  }, theirs);
  await emitTauriEvent(page, CONFIG_SAVED_EVENT, null);
  await expect(page.locator("html")).toHaveAttribute("data-mui-color-scheme", "mist");

  await page.getByRole("button", { name: "Red-green" }).click();
  await expect.poll(async () => (await calls(page, "save_config")).length).toBe(2);
  const saved = (await calls(page, "save_config"))[1]!.args!.config as typeof theirs;
  expect(saved.appearance.theme).toBe("mist");
  expect(saved.appearance.color_blind).not.toBe(config.appearance.color_blind);
});

test("a language picked in another window is this one's too", async ({ page, context }) => {
  await mockTauri(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Settings" })).toBeVisible();
  const other = await context.newPage();
  await mockTauri(other);
  await other.goto("/");
  await other.evaluate((key) => localStorage.setItem(key, "de-DE"), LANG_KEY);
  await expect(page.getByRole("button", { name: "Einstellungen" })).toBeVisible();
  await other.evaluate((key) => localStorage.removeItem(key), LANG_KEY);
  await expect(page.getByRole("button", { name: "Settings" })).toBeVisible();
  await other.close();
});
