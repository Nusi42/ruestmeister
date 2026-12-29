/**
 * The two things the app may do BY ITSELF at start: warm the creator's frame,
 * and bring the game up when nothing answers on the bridge.
 *
 * Both are boot-time and invisible when they work, which is exactly what makes
 * them easy to regress silently — nothing on screen says "the frame was
 * preloaded", and a game autostart that stopped firing just looks like an
 * offline card. So the assertions are on the frame's existence and on the
 * invoke log, not on any visible state.
 */
import { BACKEND_MSG } from "../../src/appMessages";
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, fails, mockTauri, readInvokeLog } from "./tauri-mock";
import { SETTINGS_AUTOSAVE_MS } from "../../src/api";
import { openSettingsTab } from "./nav";

const OFFLINE = { state: "offline", detail: { key: BACKEND_MSG.BRIDGE_UNREACHABLE } };

/** The default config with the creator's two switches set. */
function creatorConfig(embed: boolean, autostart: boolean) {
  const base = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  return { ...base, sfc: { embed, serve: true, simple: true, autostart } };
}

/** The default config with the game's autostart set. */
function launchConfig(autostart: boolean) {
  const base = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  return { ...base, launch: { ...(base.launch as object), autostart } };
}

const creatorFrame = 'iframe[title="Sellfile Creator"]';

test("the creator's frame is built at start, without navigating there", async ({ page }) => {
  await mockTauri(page, { overrides: { get_config: creatorConfig(true, true) } });
  await page.goto("/");

  // Built — so the first visit finds it warm rather than cold-starting.
  await expect(page.locator(creatorFrame)).toHaveCount(1);
  // …and hidden: warming a page must never move the user off Home. The
  // sidebar's selected entry is what says where we are — the window has no
  // heading role by design (see app-shell.spec.ts).
  await expect(page.locator(creatorFrame)).toBeHidden();
  await expect(page.getByRole("button", { name: "Home" })).toHaveClass(/Mui-selected/);
});

test("without the setting, the frame waits for the first visit", async ({ page }) => {
  await mockTauri(page, { overrides: { get_config: creatorConfig(true, false) } });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Sellfile Creator" })).toBeVisible();

  await expect(page.locator(creatorFrame)).toHaveCount(0);
});

test("a creator the sidebar does not offer is never warmed up", async ({ page }) => {
  // `autostart` on but `embed` off: there is no page to warm, and building a
  // frame for one would run a whole second app the user cannot even reach.
  await mockTauri(page, { overrides: { get_config: creatorConfig(false, true) } });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();

  await expect(page.locator(creatorFrame)).toHaveCount(0);
});

test("with no bridge, the game is attached to rather than restarted", async ({ page }) => {
  await mockTauri(page, {
    overrides: { get_config: launchConfig(true), bridge_health: OFFLINE },
  });
  await page.goto("/");

  // Attach first: a game already open just has no bridge in it, and injecting
  // keeps what is on screen where a relaunch would throw it away.
  await expect
    .poll(async () => (await readInvokeLog(page)).map((c) => c.command))
    .toContain("game_attach");
  expect((await readInvokeLog(page)).map((c) => c.command)).not.toContain("game_launch");
});

test("with nothing to attach to, the game is started", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      get_config: launchConfig(true),
      bridge_health: OFFLINE,
      game_attach: fails("no game is running"),
    },
  });
  await page.goto("/");

  await expect
    .poll(async () => (await readInvokeLog(page)).map((c) => c.command))
    .toContain("game_launch");
});

// An install closes the app, and the next version finds the game open: it has
// to close it again to renew the game connection.
test("a newer version is answered before the game starts", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      get_config: launchConfig(true),
      bridge_health: OFFLINE,
      update_check: { version: "9.1.0", notes: "" },
    },
  });
  await page.goto("/");
  await expect(page.getByText(/^The game starts once you have answered/)).toBeVisible();
  const attached = async () =>
    (await readInvokeLog(page)).filter((c) => c.command === "game_attach").length;
  expect(await attached()).toBe(0);
  await page.getByRole("button", { name: "Later", exact: true }).click();
  await expect.poll(attached).toBe(1);
});

test("an update nobody answers holds the game for a minute only", async ({ page }) => {
  await page.clock.install();
  await mockTauri(page, {
    overrides: {
      get_config: launchConfig(true),
      bridge_health: OFFLINE,
      update_check: { version: "9.1.0", notes: "" },
    },
  });
  await page.goto("/");
  const waits = page.getByText(/^The game starts once you have answered/);
  await expect(waits).toBeVisible();
  await page.clock.runFor(61_000);
  await expect(waits).toHaveCount(0);
  await expect
    .poll(async () => (await readInvokeLog(page)).map((c) => c.command))
    .toContain("game_attach");
});

test("the game is left alone when the setting is off", async ({ page }) => {
  await mockTauri(page, {
    overrides: { get_config: launchConfig(false), bridge_health: OFFLINE },
  });
  await page.goto("/");
  // The offline card is up, so the app has settled on "no bridge" — the point
  // at which an autostart would have fired.
  await expect(page.getByRole("button", { name: "Start game" })).toBeVisible();

  const commands = (await readInvokeLog(page)).map((c) => c.command);
  expect(commands).not.toContain("game_attach");
  expect(commands).not.toContain("game_launch");
});

test("a healthy bridge is never restarted", async ({ page }) => {
  // Online at boot: the setting says "start the game if it isn't up", and it
  // is up. Killing a running game here would be the worst possible bug.
  await mockTauri(page, { overrides: { get_config: launchConfig(true) } });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();

  const commands = (await readInvokeLog(page)).map((c) => c.command);
  expect(commands).not.toContain("game_attach");
  expect(commands).not.toContain("game_launch");
});

/** A FieldRow's switch, found by the row's label (label paragraph, then control). */
function switchInRow(page: import("@playwright/test").Page, label: string) {
  return page.getByText(label, { exact: true }).locator("xpath=../..").getByRole("switch");
}

// Both switches must actually EXIST on Settings. Every other test in this file
// drives autostart off a mocked config, which is exactly how the game's switch
// once went missing from the page while the behaviour behind it kept working:
// a setting nobody can reach is a setting nobody has.
test("both autostart switches are on the Settings page", async ({ page }) => {
  await mockTauri(page, { overrides: { get_config: creatorConfig(true, true) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();

  await expect(switchInRow(page, "Start the game with the app")).toBeVisible();
  await openSettingsTab(page, "Features");
  await expect(switchInRow(page, "Load it at startup")).toBeVisible();
});

test("turning the game's autostart on is what gets written", async ({ page }) => {
  await mockTauri(page, {
    overrides: { get_config: launchConfig(false), save_config: null },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();

  await switchInRow(page, "Start the game with the app").check();
  await page.waitForTimeout(SETTINGS_AUTOSAVE_MS * 2);

  // The switch reaches `launch.autostart` and leaves the launch MODE alone —
  // they share one config section, and a patch that dropped `mode` would
  // silently reset how the bridge is loaded.
  const saved = (await readInvokeLog(page))
    .filter((c) => c.command === "save_config")
    .map((c) => (c.args.config as { launch: { mode: string; autostart: boolean } }).launch);
  expect(saved.at(-1)).toEqual({ mode: "inject", autostart: true });
});

test("the creator's warm-up switch is disabled until the page is offered", async ({ page }) => {
  // Off `embed`, there is no page to warm — and the reason has to be visible
  // rather than leaving a dead switch unexplained.
  await mockTauri(page, { overrides: { get_config: creatorConfig(false, true) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await openSettingsTab(page, "Features");

  await expect(switchInRow(page, "Load it at startup")).toBeDisabled();
});
