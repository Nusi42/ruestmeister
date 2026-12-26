/**
 * The README's pictures, taken on the made-up demo account
 * (`demo-account.ts`) against the mocked backend.
 *
 * Run through `npm run readme:media` (which sets `README_SHOTS=1`; no
 * Playwright flag does it) it writes the PNGs to `docs/media/`. An ordinary
 * `npm run test:e2e` skips the whole file: the pictures are evidence for a
 * reader, not assertions, and a pixel that moves must never fail a build.
 * Review every picture before committing it.
 */
import { readFileSync } from "node:fs";
import { expect, test, type Page } from "./fixtures";
import {
  byArg,
  DEFAULT_RESPONSES,
  defaultConfigForTest,
  emitTauriEvent,
  mockTauri,
} from "./tauri-mock";
import { OPTIMIZER_DONE_EVENT, type OptimizerRunResult } from "../../src/api";
import deDE from "../../src/i18n/catalogs/de-DE";
import {
  DEMO_ACCOUNT_ID,
  DEMO_ACCOUNT_VIEW,
  DEMO_TEAM_IDS,
  demoGameHeroSearch,
  demoHeroStats,
  demoKits,
  demoRun,
  demoStore,
  demoTeams,
  demoArenaLog,
  demoClock,
  demoBattle,
  demoFarm,
  demoArenaSavedTeams,
  demoBoard,
  demoRelics,
  demoRelicPlan,
  demoLegLog,
  demoRoutines,
  demoSummons,
  DEMO_CHAMPIONS,
  DEMO_GEAR,
} from "./demo-account";

const OUT = "docs/media";
/** The workspace version, release part only: the About line the picture shows. */
const APP_VERSION = /^version = "([^"-]+)/m.exec(readFileSync("Cargo.toml", "utf8"))![1]!;
test.skip(process.env.README_SHOTS !== "1", "README pictures: npm run readme:media");

test.use({ viewport: { width: 1600, height: 960 }, colorScheme: "dark" });

async function boot(
  page: Page,
  store: Record<string, unknown> = demoStore(),
  more: Record<string, unknown> = {},
) {
  const account = {
    account_id: DEMO_ACCOUNT_ID,
    label: DEMO_ACCOUNT_VIEW.name,
    // Synced a moment ago, so the header's sync button reads a clock time.
    last_sync_ms: Date.now() - 60_000,
    artifacts: DEMO_GEAR.length,
    champions: DEMO_CHAMPIONS.length,
  };
  const config = defaultConfigForTest();
  const sync = DEFAULT_RESPONSES.store_sync as Record<string, unknown>;
  const now = await demoClock(page);
  await mockTauri(page, {
    overrides: {
      app_version: APP_VERSION,
      // Read at this build, or the What's new box opens over every picture.
      get_config: { ...config, about: { ...config.about, seen_version: APP_VERSION } },
      store_get: store,
      store_accounts: [account],
      account_view: DEMO_ACCOUNT_VIEW,
      // The start-up sync names the account it read; the view follows it.
      store_sync: { ...sync, account_id: DEMO_ACCOUNT_ID, label: DEMO_ACCOUNT_VIEW.name },
      account_board: demoBoard(),
      // The game's whole index, as the app gets it: the arena counts an
      // enemy by its base form, which the demo roster alone does not name.
      hero_search: demoGameHeroSearch(),
      hero_stats: demoHeroStats(),
      hero_kit: byArg("typeId", demoKits()),
      // The nav rail's figures: the board's resources and keys.
      resource_ids: demoBoard().resources,
      summons: demoSummons(),
      relic_inventory: demoRelics(),
      store_relic_plan: demoRelicPlan(),
      arena_saved_teams: demoArenaSavedTeams(),
      store_load_family: byArg("family", {
        arenaLog: demoArenaLog(now),
        routines: demoRoutines(),
        legLog: demoLegLog(now),
      }),
      ...more,
    },
  });
  await page.goto("/");
  await expect(page.getByRole("navigation")).toBeVisible();
}

async function shot(page: Page, name: string) {
  // Let images decode and layout settle; the pictures are not compared.
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}

test("champions", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await shot(page, "champions");
});

test("gear", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: "Gear" }).click();
  await shot(page, "gear");
});

test("battle plan", async ({ page }) => {
  await boot(page, { ...demoStore(), teams: demoTeams() });
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByText("Demon Lord UNM").first().click();
  await page.getByRole("tab", { name: "Battle plan" }).click();
  await shot(page, "battle-plan");
});

/** A support's setup as a player would make it, and as the demo run's builds
 *  bear out: survival and speed, a speed floor, speed boots and HP/DEF chest
 *  and gauntlets, glyphs assumed on speed, a speed lead in a spider fight.
 *  Stat rows run HP, ATK, DEF, SPD, RES, ACC, C.RATE, C.DMG. */
const stat = (priority: number, min: number | null = null) => ({
  priority,
  min,
  max: null,
  cap: null,
  withBuffs: false,
});
const DEMO_OPTIMIZER_SETTINGS = {
  stats: [stat(0), stat(0), stat(0), stat(100, 350), stat(0), stat(0), stat(0), stat(0)],
  ehpPriority: 50,
  slots: {
    "2": { mode: "search", mains: ["1:pct", "3:pct"], ascend: [], ascendNone: false },
    "3": { mode: "search", mains: ["1:pct", "3:pct"], ascend: [], ascendNone: false },
    "4": { mode: "search", mains: ["4:flat"], ascend: [], ascendNone: false },
  },
  glyphs: { "4:flat": { value: 6, exact: false } },
  context: { aura: [{ axis: 3, amount: 0.19 }], area: "SpiderCave", areaBonuses: {} },
};

test("optimizer", async ({ page }) => {
  const championId = DEMO_TEAM_IDS[0]!;
  await boot(page, {
    ...demoStore(),
    ui: { lastChampionId: championId },
    settings: { [championId]: DEMO_OPTIMIZER_SETTINGS },
  });
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  // The settings tabs, cut to the page's working area: the README shows
  // them small, side by side.
  for (const [tab, name] of [
    ["Stats", "optimizer-stats"],
    ["Scenario", "optimizer-scenario"],
    ["Slots & Glyphs", "optimizer-slots"],
  ] as const) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(800);
    await page.screenshot({
      path: `${OUT}/${name}.png`,
      clip: { x: 188, y: 56, width: 1044, height: 904 },
    });
  }
  const run = demoRun(championId);
  const done: OptimizerRunResult = {
    accountId: DEMO_ACCOUNT_ID,
    championId,
    elapsedMs: 41_000,
    outcome: {
      builds: run.builds,
      evaluated: 48_200_000,
      checked: 9_100_000,
      complete: true,
      reduction: [],
    },
    pool: DEFAULT_RESPONSES.optimizer_pool_preview as OptimizerRunResult["pool"],
    currentDamage: null,
    currentScore: run.currentScore,
  } as OptimizerRunResult;
  await emitTauriEvent(page, OPTIMIZER_DONE_EVENT, done);
  // At this width the last tab stands behind the strip's "…".
  await page.getByRole("tab", { name: "Other tabs" }).click();
  await page.getByRole("menuitem", { name: /^Results/ }).click();
  await shot(page, "optimizer");
});

test("home", async ({ page }) => {
  await boot(page);
  await shot(page, "home");
});

test("shard tracker", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: "Shard Tracker", exact: true }).click();
  await shot(page, "shard-tracker");
});

test("relics", async ({ page }) => {
  await boot(page);
  await page.getByRole("navigation").getByRole("button", { name: "Relics" }).click();
  // A relic picked: the side card offers its level up and rank up.
  await page.getByRole("list", { name: "Hallowed Hilt" }).getByRole("listitem").first().click();
  await page.mouse.move(1000, 24);
  await shot(page, "relics");
  // A rank 3 relic aimed at rank 6 level 18, its side panel alone: first as
  // the run starts (Basalt of rank 4 and 5 held back, so it falls short),
  // then with that Basalt allowed: the whole chain, food made on the way.
  await page.setViewportSize({ width: 1600, height: 1900 });
  await page
    .getByRole("img", { name: "Rank 3 · level 9 of 9", exact: true })
    .first()
    .scrollIntoViewIfNeeded();
  await page
    .getByRole("list", { name: "Golden Elixir" })
    .getByRole("listitem")
    .filter({ has: page.getByRole("img", { name: "Rank 3 · level 9 of 9", exact: true }) })
    .click();
  await page.getByRole("button", { name: "6", exact: true }).first().click();
  const panel = async (name: string) => {
    await page.mouse.move(1000, 24);
    await page.waitForTimeout(400);
    await page.screenshot({
      path: `${OUT}/${name}.png`,
      clip: { x: 1246, y: 272, width: 340, height: 1520 },
    });
  };
  await panel("relics-short");
  await page.getByRole("checkbox", { name: "Basalt rank 4" }).check();
  await page.getByRole("checkbox", { name: "Basalt rank 5" }).check();
  await panel("relics-enough");
});

test("arena stats", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: "Arena stats", exact: true }).click();
  // Each team against each enemy champion, and the hardest ones for a team.
  await page.getByRole("tab", { name: "Matchups", exact: true }).click();
  // Every enemy champion by name: the picture never shows the placeholder.
  await expect(page.getByText("Unknown champion")).toHaveCount(0);
  await shot(page, "arena-stats");
});

test("routine", async ({ page }) => {
  await boot(page, { ...demoStore(), teams: demoTeams() });
  await page.setViewportSize({ width: 2240, height: 1120 });
  await page.getByRole("button", { name: "Routine", exact: true }).click();
  // A battle of today's log opened under its row.
  await page.getByTestId("leg-log").getByText("Lantern Fox").first().click();
  await page.mouse.move(1000, 24);
  await shot(page, "routine");
});

test("battle", async ({ page }) => {
  await boot(page, { ...demoStore(), teams: demoTeams() }, demoBattle());
  await page.getByRole("button", { name: "Battle", exact: true }).click();
  await page.getByRole("button", { name: "Show the battle's stats" }).click();
  // Bad-el-Kazar opens into his skills: casts, damage each, debuffs landed.
  await page.getByTestId("stats-unit").nth(3).click();
  await page.mouse.move(1000, 24);
  await shot(page, "battle");
});

test("farm", async ({ page }) => {
  const farm = demoFarm();
  await boot(page, farm.store_get, farm);
  await page.getByRole("button", { name: "Farm", exact: true }).click();
  await shot(page, "farm");
});

test("farm in German", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("ruestmeister.lang", "de-DE"));
  // A reference screen's size (layout-parity.spec.ts, screen A): German is
  // fitted to lay out like English there, not at the narrower 1600.
  await page.setViewportSize({ width: 1920, height: 1001 });
  const farm = demoFarm();
  await boot(page, farm.store_get, farm);
  await page.getByRole("button", { name: deDE["nav.farm"] as string, exact: true }).click();
  await shot(page, "farm-de");
});
