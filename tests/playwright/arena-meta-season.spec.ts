/**
 * Settings › Arena's meta day and its share: an
 * untouched setting reads the fixed 2026-12-09 at 25%, and a change is
 * saved. The Arena page's "This season" Period reads only the battles
 * since the arena's season began, and is dimmed on All.
 */
import { DAY_MS } from "../../src/timeUnits";
import { expect, test, type Page } from "./fixtures";
import { openPage, openSettingsTab } from "./nav";
import { byArg, DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";
import {
  DEMO_ACCOUNT_ID,
  DEMO_ACCOUNT_VIEW,
  DEMO_CHAMPIONS,
  DEMO_GEAR,
  demoStore,
} from "./demo-account";
import gameSurface from "../../shared/game-surface.json" with { type: "json" };

const NOW = Date.now();
/** Classic's season start as the app times it (SSOT `arena.seasons`). */
const SEASON = (() => {
  const c = gameSurface.arena.seasons.classic;
  const start = Date.parse(c.startUtc);
  const cycle = (c.seasonMinutes + c.breakMinutes) * 60_000;
  return start + Math.floor((NOW - start) / cycle) * cycle;
})();
const battle = (i: number, atMs: number) => ({
  id: `b${i}`,
  kind: "classic",
  atMs,
  enemyId: 100 + i,
  enemyName: `Opponent ${i}`,
  enemyTeams: [[1510]],
  enemyPower: 300_000,
  enemyAccountPower: 5_000_000,
  teams: [{ id: 2, name: "Arena speed", champs: [] }],
  myPower: 870_000,
  won: true,
  points: 8,
  rounds: [],
  fights: [],
  chance: 0.6,
  tryN: 1,
  how: "auto",
});
/** One battle this season, one two days before it (inside 30 days). */
const LOG = {
  battles: [battle(1, Math.max(SEASON, NOW - 1000)), battle(2, SEASON - 2 * DAY_MS)],
  avoided: [],
  gems: [],
  defences: [],
};

async function boot(page: Page) {
  const board = DEFAULT_RESPONSES.account_board as Record<string, unknown>;
  const sync = DEFAULT_RESPONSES.store_sync as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      store_get: demoStore(),
      store_accounts: [
        {
          account_id: DEMO_ACCOUNT_ID,
          label: DEMO_ACCOUNT_VIEW.name,
          last_sync_ms: NOW - 60_000,
          artifacts: DEMO_GEAR.length,
          champions: DEMO_CHAMPIONS.length,
        },
      ],
      account_view: DEMO_ACCOUNT_VIEW,
      store_sync: { ...sync, account_id: DEMO_ACCOUNT_ID, label: DEMO_ACCOUNT_VIEW.name },
      account_board: { ...board, account: DEMO_ACCOUNT_VIEW },
      store_load_family: byArg("family", { arenaLog: LOG, routines: null }),
    },
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();
}

/** A battle's row on the Battles tab, by its enemy. */
const row = (page: Page, i: number) =>
  page.getByRole("button", { name: new RegExp(`\\bOpponent ${i}\\b`) });

type Arena = { meta_changed_on?: string; meta_share_pct?: number };
async function lastArena(page: Page): Promise<Arena | undefined> {
  const wrote = (await readInvokeLog(page)).filter((c) => c.command === "save_config").at(-1);
  return (wrote?.args.config as { arena?: Arena } | undefined)?.arena;
}

test("the meta day and its share default to 2026-12-09 at 25% and save", async ({ page }) => {
  await boot(page);
  await openPage(page, "Settings");
  await openSettingsTab(page, "Battle AI");
  const day = page.getByRole("textbox", { name: "Meta changed on", exact: true });
  await expect(day).toHaveValue("2026-12-09");
  const share = page
    .getByText("Older battles count", { exact: true })
    .locator("xpath=../..")
    .locator("input");
  await expect(share).toHaveValue("25");

  await day.fill("2026-12-20");
  await expect.poll(async () => (await lastArena(page))?.meta_changed_on).toBe("2026-12-20");
  await share.fill("0");
  await expect.poll(async () => (await lastArena(page))?.meta_share_pct).toBe(0);
});

test("This season reads only the battles since the arena's season began", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: "Arena stats" }).click();
  await page.getByRole("tab", { name: "Battles", exact: true }).click();
  await expect(row(page, 1)).toBeVisible();
  await expect(row(page, 2)).toBeVisible();

  await page.getByRole("button", { name: "This season", exact: true }).click();
  await expect(row(page, 1)).toBeVisible();
  await expect(row(page, 2)).toHaveCount(0);

  // All the arenas have no one season: dimmed, and the page reads 30 days.
  await page.getByRole("tab", { name: "All", exact: true }).click();
  await expect(page.getByRole("button", { name: "This season", exact: true })).toBeDisabled();
  await expect(row(page, 2)).toBeVisible();
  // Back in Classic, the season is picked again.
  await page.getByRole("tab", { name: "Classic", exact: true }).click();
  await expect(row(page, 2)).toHaveCount(0);
});
