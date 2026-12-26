/**
 * The embedded SellfileCreator: a page that only exists when the setting says
 * so, framing the file the backend resolved.
 */
import { SETTINGS_AUTOSAVE_MS } from "../../src/api";
import { expect, test } from "./fixtures";
import { acceptConfirm, declineConfirm } from "./confirm";
import { afterCalls, DEFAULT_RESPONSES, fails, mockTauri, readInvokeLog } from "./tauri-mock";
import { openSettingsTab } from "./nav";

/** The default config with the creator switched on. */
function configWithSfc(embed: boolean) {
  const base = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  return { ...base, sfc: { embed, serve: true, simple: true, autostart: false } };
}

test("the nav entry is absent until the setting turns it on", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();

  await expect(page.getByRole("button", { name: "Sellfile Creator" })).toHaveCount(0);
});

test("with the setting on, the page frames the resolved file", async ({ page }) => {
  await mockTauri(page, {
    overrides: { get_config: configWithSfc(true) },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Sellfile Creator" }).click();

  // The creator is someone else's whole app: the page's job is to point a
  // frame at the file the backend resolved, nothing more.
  const frame = page.locator('iframe[title="Sellfile Creator"]');
  await expect(frame).toBeVisible();
  await expect(frame).toHaveAttribute("src", /SellfileCreator\.html/);
});

test("launches the creator on the account the feed serves, connected to the feed", async ({
  page,
}) => {
  // The creator keeps a workspace per account and routes inbound gear by its
  // stamp: opened bare it sits on whatever account it last had, and gear
  // stamped for another one is dropped with a mismatch toast.
  // Its own launch shape — the one RSL Helper uses — selects the
  // workspace (`playerid`/`playerName`) and points its connection at our
  // feed (`endpoint`), so a first open already shows the right gear.
  await mockTauri(page, { overrides: { get_config: configWithSfc(true) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Sellfile Creator" }).click();

  const src = await page.locator('iframe[title="Sellfile Creator"]').getAttribute("src");
  const url = new URL(src ?? "");
  expect(url.searchParams.get("playerid")).toBe("um42");
  expect(url.searchParams.get("playerName")).toBe("Test Account");
  expect(url.searchParams.get("endpoint")).toBe("ws://localhost:8080/");
  // Unnamed, the creator's UI calls whoever it talks to "RSL Helper" — a
  // different product the user may also be running.
  expect(url.searchParams.get("clientName")).toBe("Rüstmeister");
});

test("opens the creator simplified, or not, as configured", async ({ page }) => {
  // The creator reads `?simple` by PRESENCE — `?simple=false` would read as
  // ON — so "off" has to mean the param is absent entirely.
  await mockTauri(page, { overrides: { get_config: configWithSfc(true) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Sellfile Creator" }).click();

  const on = new URL(
    (await page.locator('iframe[title="Sellfile Creator"]').getAttribute("src")) ?? "",
  );
  expect(on.searchParams.has("simple")).toBe(true);

  await mockTauri(page, {
    overrides: {
      get_config: configWithSfc(true),
      sfc_frame: {
        path: "C:\\x\\SellfileCreator.html",
        playerId: null,
        playerName: null,
        endpoint: "ws://localhost:9090/",
        clientName: "Rüstmeister",
        simple: false,
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Sellfile Creator" }).click();

  const off = new URL(
    (await page.locator('iframe[title="Sellfile Creator"]').getAttribute("src")) ?? "",
  );
  expect(off.searchParams.has("simple")).toBe(false);
});

test("an account without an identity launches the creator without one", async ({ page }) => {
  // A never-probed account (the store's local placeholder) has gear but no
  // player id — a made-up one would bind the creator's workspace to nothing.
  await mockTauri(page, {
    overrides: {
      get_config: configWithSfc(true),
      sfc_frame: {
        path: "C:\\x\\SellfileCreator.html",
        playerId: null,
        playerName: null,
        endpoint: "ws://localhost:9090/",
        clientName: "Rüstmeister",
        simple: true,
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Sellfile Creator" }).click();

  const src = await page.locator('iframe[title="Sellfile Creator"]').getAttribute("src");
  const url = new URL(src ?? "");
  expect(url.searchParams.has("playerid")).toBe(false);
  expect(url.searchParams.has("playerName")).toBe(false);
  // The connection still points at OUR feed, on the configured port.
  expect(url.searchParams.get("endpoint")).toBe("ws://localhost:9090/");
});

test("says so plainly when the creator was not installed", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      get_config: configWithSfc(true),
      sfc_frame: {
        path: null,
        playerId: null,
        playerName: null,
        endpoint: "ws://localhost:8080/",
        clientName: "Rüstmeister",
        simple: true,
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Sellfile Creator" }).click();

  await expect(page.locator('iframe[title="Sellfile Creator"]')).toHaveCount(0);
  await expect(page.getByText(/Not installed with this build/)).toBeVisible();
});

test("the gear feed is served without anyone starting it", async ({ page }) => {
  await mockTauri(page, { overrides: { get_config: configWithSfc(true) } });
  await page.goto("/");

  // The creator dials a socket; nobody should have to go and start one first.
  // The feed reports itself in the app bar's status cluster, beside the
  // bridge — a live connection, not a settings action.
  await expect(page.getByText("Creator", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Settings" }).click();
  await expect(page.getByRole("button", { name: /start/i })).toHaveCount(0);
});

test("the creator badge sits before the bridge", async ({ page }) => {
  await mockTauri(page, { overrides: { get_config: configWithSfc(true) } });
  await page.goto("/");
  await expect(page.getByText("Creator", { exact: true })).toBeVisible();

  // The runner pill led this cluster until the queue went (B1); what is left
  // is the creator and the bridge, and the ORDER is still the point.
  const order = await page.evaluate(() => {
    // The pills name themselves (aria-label), which a page word of the same
    // spelling ("Game" in a list) does not.
    return [
      ...document.querySelectorAll(
        "[aria-pressed][aria-label=Creator], [aria-pressed][aria-label=Game]",
      ),
    ]
      .map((e) => ({ t: e.getAttribute("aria-label") ?? "", x: e.getBoundingClientRect().x }))
      .sort((a, b) => a.x - b.x)
      .map((e) => e.t);
  });
  expect(order).toEqual(["Creator", "Game"]);
});

test("a feed that is not listening says so instead of claiming to work", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      get_config: configWithSfc(true),
      // Meant to be listening (enabled) and not — the genuine failure (a
      // taken port).
      sfc_feed: {
        listening: false,
        enabled: true,
        boundPort: null,
        port: 8080,
        endpoint: "ws://localhost:8080/",
      },
    },
  });
  await page.goto("/");

  // An error-coloured badge, not a cheerful one that lies. StatusBadge
  // carries its state in the dot beside the label, so that is what to read.
  const badge = page.getByText("Creator", { exact: true });
  await expect(badge).toBeVisible();
  const dotColor = await badge.evaluate((el) => {
    const dot = el.parentElement!.querySelector("span, div");
    return getComputedStyle(dot!).backgroundColor;
  });
  const [r, g, b] = dotColor.match(/\d+/g)!.map(Number);
  expect(
    r > g + 30 && r > b + 30,
    `the creator badge should read as an error when nothing listens (dot is ${dotColor})`,
  ).toBe(true);
});

test("a feed switched off in settings is not reported as a fault", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      get_config: configWithSfc(true),
      // Off ON PURPOSE: nothing listens, and nothing is wrong.
      sfc_feed: {
        listening: false,
        enabled: false,
        boundPort: null,
        port: 8080,
        endpoint: "ws://localhost:8080/",
      },
    },
  });
  await page.goto("/");

  const badge = page.getByText("Creator", { exact: true });
  await expect(badge).toBeVisible();
  const dotColor = await badge.evaluate((el) => {
    const dot = el.parentElement!.querySelector("span, div");
    return getComputedStyle(dot!).backgroundColor;
  });
  const [r, g, b] = dotColor.match(/\d+/g)!.map(Number);
  expect(
    r > g + 30 && r > b + 30,
    `a deliberately disabled feed must not read as an error (dot is ${dotColor})`,
  ).toBe(false);
});

test("settings stay quiet when a save succeeds", async ({ page }) => {
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByRole("spinbutton").first().fill("42791");

  // A save that worked is not news — only a failure is.
  // The old "Saved" line congratulated the app for doing its job.
  await expect(page.getByText("Saved", { exact: true })).toHaveCount(0);
});

test("the entry sits directly above Settings", async ({ page }) => {
  await mockTauri(page, { overrides: { get_config: configWithSfc(true) } });
  await page.goto("/");

  // Where it goes was the ask: above Settings, the app's last entry.
  const labels = await page
    .getByRole("button", { name: /^(Optimizer|Sellfile Creator|Settings)$/ })
    .allInnerTexts();
  expect(labels).toEqual(["Optimizer", "Sellfile Creator", "Settings"]);
});

test("the feed switch takes effect at once and the badge follows it", async ({ page }) => {
  // The feed follows the setting LIVE: switching it off
  // closes the socket, switching it on opens it — no restart, and the badge
  // re-probes after the save rather than reporting boot-time state forever.
  const feedOf = (serve: boolean) => ({
    listening: serve,
    enabled: serve,
    boundPort: serve ? 8080 : null,
    port: 8080,
    endpoint: "ws://localhost:8080/",
  });
  await mockTauri(page, {
    overrides: {
      get_config: {
        ...configWithSfc(true),
        sfc: { embed: true, serve: true, simple: true, autostart: false },
      },
      // The first probe finds the feed up; the one after the save finds it
      // closed — what the save's rebind produces. The UI has to ask again.
      sfc_feed: afterCalls(1, feedOf(true), feedOf(false)),
      save_config: null,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await openSettingsTab(page, "Features");

  // The switch in the "Feed the creator" row (FieldRow: label paragraph, then control).
  const row = page.getByText("Feed the creator", { exact: true }).locator("xpath=../..");
  await row.getByRole("switch").uncheck();

  // Hover the PILL, not the word inside it: the creator pill is a switch now
  // (pressing it parks the exchange), so its hover plate is anchored on the
  // control and the label span beneath no longer receives the pointer.
  // The pill names itself; Settings also offers a "Creator" choice by its text.
  await page.locator("[aria-pressed][aria-label=Creator]").locator("..").hover();
  await expect(page.getByText(/off in “Settings”/)).toBeVisible();
});

test("a port the feed could not move to is marked beside the field", async ({ page }) => {
  // A changed port rebinds at once — but a taken port leaves the feed where
  // it was rather than trading a working feed for none. The number on screen
  // is then NOT the port the creator reaches, and the row says so.
  await mockTauri(page, {
    overrides: {
      get_config: {
        ...configWithSfc(true),
        ports: { ...(configWithSfc(true).ports as object), sfc: 8081 },
      },
      sfc_feed: {
        listening: true,
        enabled: true,
        boundPort: 8080,
        port: 8081,
        endpoint: "ws://localhost:8080/",
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await openSettingsTab(page, "Features");

  // The mark sits beside the port field; its hover says what happened.
  await page.getByRole("img", { name: "The feed is on another port" }).hover();
  await expect(page.getByRole("tooltip").getByText("The feed is on another port")).toBeVisible();
  await expect(page.getByText("Port 8081 is in use. The feed uses 8080 instead.")).toBeVisible();
});

test("the feed port is saved when the field is left, not while it is typed", async ({ page }) => {
  // The feed rebinds the moment the config saves. Saving per keystroke
  // would bind "42" and "425" on the way to "42590" — a port nobody meant,
  // and a dropped creator connection each time — so the field commits on
  // blur (or Enter) only, and a half-typed number never reaches the config.
  await mockTauri(page, { overrides: { get_config: configWithSfc(true), save_config: null } });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await openSettingsTab(page, "Features");

  const row = page.getByText("Feed port", { exact: true }).locator("xpath=../..");
  const field = row.getByRole("spinbutton");
  await field.fill("9");
  await field.pressSequentially("090");
  // Typed but not left: past the autosave debounce, still nothing written.
  await page.waitForTimeout(SETTINGS_AUTOSAVE_MS * 1.5);
  const portsSaved = async () =>
    (await readInvokeLog(page))
      .filter((c) => c.command === "save_config")
      .map((c) => (c.args.config as { ports: { sfc: number } }).ports.sfc);
  expect(await portsSaved()).toEqual([]);

  await field.press("Enter");
  await expect.poll(portsSaved).toEqual([9090]);
});

test("the creator survives a trip to another page", async ({ page }) => {
  // It is a whole second app in an iframe: unmounting reloads it, dropping
  // its WebSocket, the gear it synced and any rule in progress. A glance at
  // the Gear screen must not cost the user that.
  await mockTauri(page, { overrides: { get_config: configWithSfc(true) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Sellfile Creator" }).click();

  const frame = page.locator('iframe[title="Sellfile Creator"]');
  await expect(frame).toBeVisible();

  // Stamp the live element, so a survivor is provably the SAME node rather
  // than a fresh one that merely looks alike.
  await frame.evaluate((el) => el.setAttribute("data-kept", "yes"));

  await page.getByRole("button", { name: "Home" }).click();
  // Still mounted, just not shown.
  await expect(frame).toBeHidden();

  await page.getByRole("button", { name: "Sellfile Creator" }).click();
  await expect(frame).toBeVisible();
  await expect(frame).toHaveAttribute("data-kept", "yes");
});

test("a creator never opened is never mounted", async ({ page }) => {
  // Staying mounted is LAZY: a session that never opens the creator should
  // not pay for framing 14 MB of someone else's app.
  await mockTauri(page, { overrides: { get_config: configWithSfc(true) } });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();

  await expect(page.locator('iframe[title="Sellfile Creator"]')).toHaveCount(0);
});

// ── Resetting the creator ────────────────────────────
//
// The creator keeps its accounts, its saved work and its own settings in its
// OWN storage, which is a different origin — so the clearing happens inside
// the frame, backend-side, and what these specs pin is the frontend's half:
// it asks first, it opens the creator (the reset needs a frame to clear), it
// REMOUNTS afterwards, and it reports the three outcomes apart.

/** Settings' creator card, and the Reset button on it. */
async function openSettings(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: "Settings" }).click();
  await openSettingsTab(page, "Features");
  return page.getByRole("button", { name: "Reset", exact: true }).last();
}

test("resetting the creator asks first, and cancelling clears nothing", async ({ page }) => {
  // Throwing away the creator's accounts and saved work is exactly what the
  // app's one confirm dialog is for.
  await mockTauri(page, { overrides: { get_config: configWithSfc(true) } });
  await page.goto("/");
  await (await openSettings(page)).click();
  await declineConfirm(page);

  const calls = (await readInvokeLog(page)).filter((c) => c.command === "sfc_reset");
  expect(calls).toEqual([]);
});

test("a reset gives the creator a NEW frame, on a freshly built launch URL", async ({ page }) => {
  // The creator's launch parameters live in the storage a reset clears: it
  // reads them once at boot, persists them under its own prefix and strips
  // them from the address bar. So reloading the frame in place would bring it
  // back against a stripped URL and an empty store, having forgotten the
  // account, the port, our name and its view. Only a
  // new frame carries them again.
  await mockTauri(page, { overrides: { get_config: configWithSfc(true) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Sellfile Creator" }).click();

  const frame = page.locator('iframe[title="Sellfile Creator"]');
  await expect(frame).toBeVisible();
  // Same stamp trick as the survival spec: a frame that kept the attribute
  // is provably the SAME node, so LOSING it is what proves the remount.
  await frame.evaluate((el) => el.setAttribute("data-kept", "yes"));

  await (await openSettings(page)).click();
  await acceptConfirm(page, "Reset");

  // Success is a tick beside the button, not a sentence
  // — so it is found by its accessible name, which is what a
  // screen reader gets and the only thing an icon can be asserted on.
  await expect(page.getByRole("img", { name: "The creator was reset." })).toBeVisible();
  await page.getByRole("button", { name: "Sellfile Creator" }).click();
  await expect(frame).toBeVisible();
  await expect(frame).not.toHaveAttribute("data-kept", "yes");

  // And the new frame is launched properly — the whole reason it is a new
  // frame rather than a reload. All four params, as a first open gets them.
  const url = new URL((await frame.getAttribute("src")) ?? "");
  expect(url.searchParams.get("playerid")).toBe("um42");
  expect(url.searchParams.get("endpoint")).toBe("ws://localhost:8080/");
  expect(url.searchParams.get("clientName")).toBe("Rüstmeister");
  expect(url.searchParams.has("simple")).toBe(true);
});

test("a reset from Settings opens the creator, which is what it clears", async ({ page }) => {
  // The frame is mounted lazily, so a reset pressed in a session that never
  // opened the creator would have nothing to clear. It opens it first.
  await mockTauri(page, { overrides: { get_config: configWithSfc(true) } });
  await page.goto("/");
  await expect(page.locator('iframe[title="Sellfile Creator"]')).toHaveCount(0);

  await (await openSettings(page)).click();
  await acceptConfirm(page, "Reset");

  await expect(page.locator('iframe[title="Sellfile Creator"]')).toHaveCount(1);
});

test("a creator with nothing stored says so, rather than claiming a reset", async ({ page }) => {
  // A creator that stored nothing and a reset that silently failed look
  // identical from the UI, so both get the honest line rather than the
  // congratulatory one.
  await mockTauri(page, {
    overrides: {
      get_config: configWithSfc(true),
      sfc_reset: { removed: 0, framed: true },
    },
  });
  await page.goto("/");
  await (await openSettings(page)).click();
  await acceptConfirm(page, "Reset");

  await expect(page.getByText("The creator had nothing saved.")).toBeVisible();
});

test("a reset that fails says so", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      get_config: configWithSfc(true),
      sfc_reset: fails("the creator's page refused the reset"),
    },
  });
  await page.goto("/");
  await (await openSettings(page)).click();
  await acceptConfirm(page, "Reset");

  await expect(page.getByText("The creator could not be reset.")).toBeVisible();
});
