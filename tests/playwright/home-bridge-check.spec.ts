/**
 * The startup bridge check — what replaced the "Set up game bridge" button.
 *
 * The app decides for itself whether the installed bridge needs installing or
 * updating, from files alone (no running game, no bridge round trip), and acts
 * on the answer. So the user is never asked to press anything; the card only
 * SPEAKS when something actually happened, and the two cases worth a line are
 * an update we performed and a sibling clone's newer bundle we deliberately
 * left alone — this machine runs several checkouts of this repo at once, and
 * without that line a bundle appearing to "revert itself" is undiagnosable.
 */
import { BACKEND_MSG } from "../../src/appMessages";
import { expect, test } from "./fixtures";
import { acceptConfirm, declineConfirm } from "./confirm";
import { fails, mockTauri, readInvokeLog } from "./tauri-mock";

const OFFLINE = { state: "offline", detail: { key: BACKEND_MSG.BRIDGE_UNREACHABLE } };

test("an up-to-date bridge says nothing at all", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      bridge_health: OFFLINE,
      bridge_check: { state: "current", note: null, deferred: false },
    },
  });
  await page.goto("/");

  // The card is up (so the assertion below is about silence, not about a
  // card that never rendered)…
  await expect(page.getByRole("button", { name: "Start game" })).toBeVisible();
  // …and setup is simply never mentioned. A line on every start is noise the
  // user would learn to skip past, which is how the real one gets missed.
  await expect(page.getByText(/bridge (installed|updated)/i)).toHaveCount(0);
  await expect(page.getByText(/keeping it/i)).toHaveCount(0);
});

test("an update the app performed is reported", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      bridge_health: OFFLINE,
      bridge_check: {
        state: "outdated",
        note: "Game bridge updated to 0.1.1-dev.",
        deferred: false,
      },
    },
  });
  await page.goto("/");

  await expect(page.getByText("Game bridge updated to 0.1.1-dev.")).toBeVisible();
  // Reporting is all it does — there is no button to press about it.
  await expect(page.getByRole("button", { name: /set up game bridge/i })).toHaveCount(0);
});

test("a newer bridge from another clone is kept, and the card says so", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      bridge_health: OFFLINE,
      bridge_check: {
        state: "newer",
        note: "A newer game bridge (0.2.0) is already installed — keeping it.",
        deferred: false,
      },
    },
  });
  await page.goto("/");

  await expect(
    page.getByText("A newer game bridge (0.2.0) is already installed — keeping it."),
  ).toBeVisible();
});

/** A check that throws must not take the launch buttons down with it: an
 *  existing bundle very likely still works, so the user's next move is
 *  unchanged and the card has to stay usable. */
test("a failed check reports itself and leaves the card usable", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      bridge_health: OFFLINE,
      bridge_check: fails("bundled plugin missing"),
    },
  });
  await page.goto("/");

  await expect(page.getByText(/couldn't check the game connection/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Start game" })).toBeEnabled();
});

/* Installing stops the game (the plugin DLL is locked while it runs). That is
 * fine for a button the user pressed and never fine for a check that runs by
 * itself — so the check does not decide: it reports `deferred` and the app
 * ASKS, through the one confirm dialog every consequential action uses. */

const DEFERRED = {
  state: "outdated",
  note: "A game bridge update is ready — it installs the next time the game starts.",
  deferred: true,
} as const;

test("an update that would stop the game asks before taking it", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      bridge_health: OFFLINE,
      bridge_check: DEFERRED,
      bridge_install: {
        state: "outdated",
        note: "Game bridge updated to 0.1.1-dev.",
        deferred: false,
      },
    },
  });
  await page.goto("/");

  // The question names the cost — the running game closes.
  await expect(page.getByText(/closes to install/i)).toBeVisible();
  await acceptConfirm(page, "Close game and update");

  await expect(page.getByText("Game bridge updated to 0.1.1-dev.")).toBeVisible();
});

/** Declining is a first-class answer, not a dead end: nothing is installed,
 *  the game keeps running, and the card says when the update will land. */
test("declining leaves the game alone and says when the update lands", async ({ page }) => {
  await mockTauri(page, {
    overrides: { bridge_health: OFFLINE, bridge_check: DEFERRED },
  });
  await page.goto("/");

  await declineConfirm(page);

  await expect(page.getByText(/installs the next time the game starts/i)).toBeVisible();
  // The whole point: a "no" must not stop the game, so the install command is
  // never reached.
  const log = await readInvokeLog(page);
  expect(log.map((c) => c.command)).not.toContain("bridge_install");
  await expect(page.getByRole("button", { name: "Start game" })).toBeEnabled();
});
