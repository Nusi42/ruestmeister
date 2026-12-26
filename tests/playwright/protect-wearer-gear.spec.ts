/**
 * "Protect this champion's gear", on the wearer avatar of a build card.
 *
 * The gesture exists because of WHEN you want it: a proposed build names a
 * piece off someone you did not want touched, and that champion's avatar is
 * on screen under the piece. The menu entry writes the same list the Gear
 * pool card's "N champions excluded" button edits, so the two surfaces are
 * one setting reached two ways.
 *
 * What these pin:
 *
 *  - The entry is on the WEARER's menu (right-click the avatar), not the
 *    piece's own menu, and it toggles — the item that put a champion on the
 *    list is the one you look for to take them off again.
 *  - It writes `pool.excludedChampions` on the CURRENT champion's settings.
 *  - With "Other champions' gear" off there is nothing to protect anyone
 *    from, so the entry is inert — the same rule "Protect tags" follows.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";

/** Athel (61) wears piece 9002; the run below is KAEL's, so her avatar under
 *  that piece is another champion's — which is the whole case. */
const ATHEL = 61;

/** A finished run for Kael whose top build names the piece Athel wears. */
const RUN = {
  championId: 60,
  builds: [
    {
      score: 0.9,
      totals: [40000, 0, 2000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.025, 0, 0.025, 0],
      piece_ids: [9002],
      sets: [],
      damage: null,
    },
  ],
  survival: false,
  complete: true,
  settings: { ehpPriority: 100 },
  finishedMs: 1,
};

function capturedStore() {
  const dump = { ...(DEFAULT_RESPONSES.store_get as Record<string, unknown>) };
  dump.runs = { 60: RUN };
  // A piece's OWNER is resolved from the roster's own artifact map, not from
  // the piece row — so Athel has to be given 9002 for the wearer avatar to
  // render at all. The default fixture equips nobody.
  const champions = dump.champions as { champions: Record<string, unknown>[] };
  dump.champions = {
    ...champions,
    champions: champions.champions.map((c) =>
      c.id === ATHEL ? { ...c, artifacts: { "2": 9002 } } : c,
    ),
  };
  return dump;
}

async function openResults(page: Page) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: capturedStore() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: /^Results/ }).click();
}

/** The wearer avatar under the build card's gear icon — Athel's. */
const wearer = (page: Page) => page.getByRole("img", { name: /Athel/ }).first();

const entry = (page: Page) => page.getByRole("menuitem", { name: "Protect this champion's gear" });

/** The last settings document the UI wrote for Kael. */
async function lastSavedPool(page: Page) {
  const writes = (await readInvokeLog(page)).filter((c) => c.command === "store_save_settings");
  if (writes.length === 0) return null;
  const settings = writes[writes.length - 1].args.settings as {
    pool: { excludedChampions: number[] };
  };
  return settings.pool;
}

test("the wearer avatar offers it, and it writes the pool exclusion", async ({ page }) => {
  await openResults(page);
  await wearer(page).click({ button: "right" });
  await expect(entry(page)).toBeVisible();

  await entry(page).click();
  // Settings are debounced, so the write lands shortly after the press.
  await expect.poll(async () => (await lastSavedPool(page))?.excludedChampions).toEqual([ATHEL]);
});

test("it is a toggle — the same entry takes the champion back off the list", async ({ page }) => {
  await openResults(page);
  await wearer(page).click({ button: "right" });
  await entry(page).click();
  await expect.poll(async () => (await lastSavedPool(page))?.excludedChampions).toEqual([ATHEL]);

  await wearer(page).click({ button: "right" });
  await entry(page).click();
  await expect.poll(async () => (await lastSavedPool(page))?.excludedChampions).toEqual([]);
});

/** The row is a plain verb like the ones around it, so the only
 *  thing that says the toggle is ON is the trailing note. */
test("a protected champion says so on the row", async ({ page }) => {
  await openResults(page);
  await wearer(page).click({ button: "right" });
  await expect(entry(page)).not.toContainText("Protected");

  await entry(page).click();
  await expect.poll(async () => (await lastSavedPool(page))?.excludedChampions).toEqual([ATHEL]);

  await wearer(page).click({ button: "right" });
  await expect(entry(page)).toContainText("Protected");
});

test("it is inert while other champions' gear is switched off", async ({ page }) => {
  await openResults(page);
  // Turn the pool switch off on the Slots & Glyphs tab, then come back: with no
  // other champion's gear in the pool, there is nobody to protect anyone from.
  await page.getByRole("tab", { name: /^Slots & Glyphs/ }).click();
  const pool = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Gear pool", { exact: true }) })
    .first();
  const share = pool.locator(".MuiSwitch-input").first();
  if (await share.isChecked()) await share.click();

  await page.getByRole("tab", { name: /^Results/ }).click();
  await wearer(page).click({ button: "right" });
  await expect(entry(page)).toBeDisabled();
});
