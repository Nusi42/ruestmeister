/**
 * Every page of the app on the made-up demo account (`demo-account.ts`)
 * against the mocked backend, and the state each is shown in: the walk the
 * layout survey (`ux-survey.spec.ts`) and the column rule
 * (`column-scroll-pages.spec.ts`) share.
 */
import { readFileSync } from "node:fs";
import { expect, type Page } from "./fixtures";
import {
  afterCalls,
  byArg,
  DEFAULT_RESPONSES,
  defaultConfigForTest,
  emitTauriEvent,
  fails,
  mockTauri,
  slow,
} from "./tauri-mock";
import { BACKEND_MSG } from "../../src/appMessages";
import { OPTIMIZER_DONE_EVENT, type OptimizerRunResult } from "../../src/api";
import { layoutSettled } from "./settle";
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
  demoArenaBoard,
  demoBoard,
  demoRelics,
  demoRelicPlan,
  demoLegLog,
  demoRoutines,
  demoSummons,
  DEMO_CHAMPIONS,
  DEMO_GEAR,
  demoAvoided,
  demoFarmRuns,
} from "./demo-account";

const APP_VERSION = /^version = "([^"-]+)/m.exec(readFileSync("Cargo.toml", "utf8"))![1]!;

export const championId = DEMO_TEAM_IDS[0]!;
const stat = (priority: number, min: number | null = null) => ({
  priority,
  min,
  max: null,
  cap: null,
  withBuffs: false,
});
/** The README's optimizer setup (readme-shots.spec.ts). */
const OPT_SETTINGS = {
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

/** The demo routine ran "this morning", two hours long, three hours ago:
 *  before 04:00 that run started yesterday and Today's log is empty. A
 *  survey in that window moves the whole world (the fixtures' clock and the
 *  page's) on to 04:00 of the same day. */
const EARLY_SHIFT_MS = (() => {
  const d = new Date();
  const sinceMidnight = d.getTime() - new Date(d).setHours(0, 0, 0, 0);
  return Math.max(0, 4 * 3_600_000 - sinceMidnight);
})();
/** `work` on the moved clock, which goes back after it: this process runs other
 *  specs too, and a clock left ahead dated their battles after the page's day. */
async function onSurveyClock(work: () => Promise<void>): Promise<void> {
  const realNow = Date.now;
  if (EARLY_SHIFT_MS) Date.now = () => realNow() + EARLY_SHIFT_MS;
  try {
    await work();
  } finally {
    Date.now = realNow;
  }
}

export const boot = (
  page: Page,
  kind: "plain" | "battle" | "farm",
  mocks: Record<string, unknown> = {},
): Promise<void> => onSurveyClock(() => bootNow(page, kind, mocks));

async function bootNow(
  page: Page,
  kind: "plain" | "battle" | "farm",
  mocks: Record<string, unknown>,
) {
  if (EARLY_SHIFT_MS) await page.clock.install({ time: Date.now() });
  const farm = kind === "farm" ? demoFarm() : null;
  const store = farm
    ? farm.store_get
    : {
        ...demoStore(),
        teams: demoTeams(),
        ui: { lastChampionId: championId },
        settings: { [championId]: OPT_SETTINGS },
      };
  const config = defaultConfigForTest();
  const sync = DEFAULT_RESPONSES.store_sync as Record<string, unknown>;
  const now = await demoClock(page);
  // A long Avoided enemies list and long farm runs: a card alone in its tab.
  const surveyArenaLog = { ...demoArenaLog(now), avoided: demoAvoided(now) };
  if (farm) {
    const fam = farm.store_load_family as { values: Record<string, unknown> };
    fam.values = { ...fam.values, arenaLog: surveyArenaLog, farmRuns: demoFarmRuns(now) };
  }
  await mockTauri(page, {
    overrides: {
      app_version: APP_VERSION,
      // The optional Sellfile Creator page is on, so it is surveyed too.
      get_config: {
        ...config,
        about: { ...config.about, seen_version: APP_VERSION },
        sfc: { ...config.sfc, embed: true },
      },
      store_get: store,
      store_accounts: [
        {
          account_id: DEMO_ACCOUNT_ID,
          label: DEMO_ACCOUNT_VIEW.name,
          last_sync_ms: Date.now() - 60_000,
          artifacts: DEMO_GEAR.length,
          champions: DEMO_CHAMPIONS.length,
        },
      ],
      account_view: DEMO_ACCOUNT_VIEW,
      store_sync: { ...sync, account_id: DEMO_ACCOUNT_ID, label: DEMO_ACCOUNT_VIEW.name },
      account_board: demoBoard(),
      hero_search: demoGameHeroSearch(),
      hero_stats: demoHeroStats(),
      hero_kit: byArg("typeId", demoKits()),
      // The Damage column filled, as after the roster's sweep: made-up
      // figures on each champion's first skill.
      optimizer_roster_damage: {
        complete: true,
        rows: DEMO_CHAMPIONS.map((c, i) => ({
          championId: c.id,
          damage: 60_000 + ((i * 37) % 29) * 23_500,
          skillTypeId: c.hero.kit[0],
          kitIndex: 0,
          partial: i % 7 === 3,
        })),
      },
      resource_ids: demoBoard().resources,
      // The demo has no game files: a model panel says so, as on a PC that
      // never opened the champion in the game.
      champion_model: fails(JSON.stringify({ key: BACKEND_MSG.MODEL_NOT_HERE })),
      summons: demoSummons(),
      relic_inventory: demoRelics(),
      store_relic_plan: demoRelicPlan(),
      arena_saved_teams: demoArenaSavedTeams(),
      store_load_family: byArg("family", {
        arenaLog: surveyArenaLog,
        routines: demoRoutines(),
        legLog: demoLegLog(now),
      }),
      ...(kind === "battle" ? demoBattle() : {}),
      ...(farm ?? {}),
      ...mocks,
    },
  });
  await page.goto("/");
  await expect(page.getByRole("navigation")).toBeAttached();
}

/** The demo's Classic Arena list last changed 20 minutes ago. */
const LIST_AT_MS = Date.now() - 20 * 60_000;
/** A routine's Classic Arena step can play: the game answers its reads. */
const ARENA_STEP_MOCKS = {
  place_gate: { open: true, level: null },
  background_state: { active: false },
  arena_saved_teams: demoArenaSavedTeams(),
  arena_free_refresh: { refreshedMs: LIST_AT_MS, secs: 2292 },
};
/** Opens a page by its nav label; false when its button was not in view. */
export async function openNav(page: Page, nav: string): Promise<boolean> {
  const navButton = page.getByRole("navigation").getByRole("button", { name: nav, exact: true });
  if (!(await navButton.count())) {
    // A phone's bottom bar keeps four pages; the rest are under More.
    await page.getByRole("navigation").getByRole("button", { name: "More" }).click();
    await page.getByRole("presentation").getByRole("button", { name: nav, exact: true }).click();
    return true;
  }
  const seen = await navButton.isVisible();
  await navButton.evaluate((el: HTMLElement) => el.click());
  return seen;
}

/** The Routine page's Classic Arena step, played on its own. */
async function playArenaStep(page: Page) {
  const name = page.locator("[data-page-body]").getByText("Classic Arena", { exact: true }).first();
  // Sent to the name itself: on a phone the window's drag strip lies over
  // it and would take a click.
  await name.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const box = (await name.boundingBox())!;
  await name.dispatchEvent("contextmenu", {
    bubbles: true,
    clientX: box.x + box.width / 2,
    clientY: box.y + box.height / 2,
  });
  await page.getByRole("menuitem", { name: /Play only this step/ }).click();
}

/** Every page of `NAV` (src/App.tsx), its nav label, and the state it is
 *  surveyed in. `prep` runs after the page opened; a failure is recorded. */
export const PAGES: {
  key: string;
  nav: string;
  boot?: "battle" | "farm";
  /** Commands answered for this page beside the demo's. */
  mocks?: Record<string, unknown>;
  /** Run after the boot, before the page is opened (another page's state). */
  pre?: (page: Page) => Promise<void>;
  /** More states, after the walk: each shot by `capture` under its name. */
  states?: (page: Page, capture: (tabs: string[]) => Promise<void>) => Promise<void>;
  prep?: (page: Page) => Promise<void>;
  /** A last state to show, after the tabs: its name, or null when the
   *  window has none (the phone's champion card). */
  last?: (page: Page) => Promise<string | null>;
}[] = [
  { key: "home", nav: "Home" },
  {
    key: "battle",
    nav: "Battle",
    boot: "battle",
    prep: async (page) => {
      // A phone shows the board and the turns as two tabs.
      const turns = page.getByRole("tab", { name: "Turns", exact: true });
      if (await turns.isVisible()) await turns.click();
      await page.getByRole("button", { name: "Show the battle's stats" }).click();
      const units = page.getByTestId("stats-unit");
      await units.nth(Math.min(3, (await units.count()) - 1)).click();
    },
    // The board's other half: the enemies' cards, scrolled to.
    last: async (page) => {
      const board = page.getByRole("tab", { name: "Board", exact: true });
      if (await board.isVisible()) await board.click();
      const enemies = page.getByText("Enemies", { exact: true });
      if (!(await enemies.count())) return null;
      await enemies.first().evaluate((el) => el.scrollIntoView({ block: "start" }));
      return "enemies";
    },
  },
  {
    key: "routine",
    nav: "Routine",
    // The Classic Arena step played on its own: first every enemy is beaten
    // and it waits for the free list; played again, a new list, and the
    // battle opens (and holds there).
    mocks: {
      ...ARENA_STEP_MOCKS,
      arena_board: afterCalls(
        1,
        demoArenaBoard(true, LIST_AT_MS),
        demoArenaBoard(false, LIST_AT_MS),
      ),
      arena_open_enemy: slow(null, 600_000),
    },
    prep: async (page) => {
      await page.getByTestId("leg-log").getByText("Lantern Fox").first().click();
    },
    states: async (page, capture) => {
      await playArenaStep(page);
      await expect(page.getByText(/Waiting for the free new list/).first()).toBeAttached();
      await capture(["waiting"]);
      await page.getByRole("button", { name: "Stop", exact: true }).click();
      await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
      await playArenaStep(page);
      await expect(page.getByTestId("leg-log").getByLabel("Playing", { exact: true })).toHaveCount(
        1,
      );
      await capture(["running"]);
      // The step's chances: Arena stats' Chances.
      await page
        .getByRole("button", { name: /^Win chance \d+%/ })
        .first()
        .click();
      await expect(page.locator("[data-view=arena]")).toHaveCount(1);
      await settle(page);
      await capture(["chances"]);
    },
  },
  { key: "farm", nav: "Farm", boot: "farm" },
  {
    key: "arena",
    nav: "Arena stats",
    // A routine played the Classic Arena step before: its list is the last
    // one the app read (the battle it opened went nowhere).
    mocks: {
      ...ARENA_STEP_MOCKS,
      arena_board: demoArenaBoard(false, LIST_AT_MS),
      arena_open_enemy: slow(null, 2_000),
    },
    pre: async (page) => {
      await openNav(page, "Routine");
      await expect(page.locator("[data-view=routine]")).toHaveCount(1, { timeout: 15_000 });
      await playArenaStep(page);
      await expect(page.getByTestId("leg-log").getByLabel("Playing", { exact: true })).toHaveCount(
        1,
      );
      await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible({
        timeout: 20_000,
      });
    },
    // The walk leaves the arena strip on its last tab (All), which has no
    // Chances: Classic's Chances once more. A window that
    // folds the arena into a sheet stays on Classic, and its walk shot it.
    states: async (page, capture) => {
      const classic = page.getByRole("tab", { name: "Classic", exact: true });
      if (!(await classic.isVisible())) return;
      await classic.click();
      await settle(page);
      // Chances, and Avoided enemies: a card alone on its tab.
      for (const [name, re] of [
        ["Chances", /^Chances$/],
        ["Avoided enemies", /^Avoided enemies/],
      ] as const) {
        const tab = page.getByRole("tab", { name: re });
        if (await tab.count()) await tab.first().evaluate((el: HTMLElement) => el.click());
        else {
          const more = page.locator("[data-more-tab]");
          if (!(await more.count())) return;
          await more.first().click();
          const row = page.getByRole("menuitem", { name: re });
          if (!(await row.count())) return void (await page.keyboard.press("Escape"));
          await row.click();
        }
        await settle(page);
        await capture([name]);
      }
    },
  },
  {
    key: "champions",
    nav: "Champions",
    // A narrow window: a tap on a row opens her card full screen.
    last: async (page) => {
      if (!(await page.locator("tbody td").first().isVisible())) return null;
      await page.locator("tbody td", { hasText: "Gnut" }).first().click();
      const sheet = page.locator(".MuiDrawer-paper");
      if (!(await sheet.isVisible())) return null;
      return "card";
    },
  },
  { key: "gear", nav: "Gear" },
  {
    key: "teams",
    nav: "Teams",
    prep: async (page) => {
      await page.getByText("Demon Lord UNM").first().click();
    },
  },
  {
    key: "optimizer",
    nav: "Optimizer",
    prep: async (page) => {
      const run = demoRun(championId);
      const done = {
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
      // The Results tab, on the strip or behind its "More" tab.
      await expect
        .poll(async () => {
          if (await page.getByRole("tab", { name: /^Results/ }).count()) return true;
          const more = page.locator("[data-more-tab]").first();
          if (!(await more.count())) return false;
          await more.click();
          const has = await page.getByRole("menuitem", { name: /^Results/ }).count();
          await page.keyboard.press("Escape");
          await expect(page.locator(".MuiMenu-root")).toHaveCount(0);
          return has > 0;
        })
        .toBe(true);
    },
  },
  {
    key: "relics",
    nav: "Relics",
    prep: async (page) => {
      await page.getByRole("list", { name: "Hallowed Hilt" }).getByRole("listitem").first().click();
    },
  },
  { key: "summons", nav: "Shard Tracker" },
  { key: "index", nav: "Index" },
  {
    key: "places",
    nav: "Places",
    // A place picked: its stages beside the list, or (narrow) in its place.
    prep: async (page) => {
      await page.getByPlaceholder("Search places and champions").fill("Dragon");
      // While searching, an area's header picks its first match.
      await page
        .getByRole("button", { name: /dungeons/i })
        .first()
        .click();
      await expect(page.getByText("Pick a place on the left.")).toHaveCount(0);
      // The stage line-ups load on demand: the table, not its "…".
      await expect(page.getByText("…", { exact: true })).toHaveCount(0, { timeout: 30_000 });
    },
  },
  { key: "sfc", nav: "Sellfile Creator" },
  { key: "settings", nav: "Settings" },
];

/** The Sellfile Creator's app build, as the submodule holds it. */
export const SFC_PAGE = `${process.cwd()}/SellfileCreator/dist.app/index.html`;

/** The page's tab strips now on screen (not the nav, a dialog or a menu). */
export function visibleTablists(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('[role="tablist"]')]
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.width > 0 &&
          r.height > 0 &&
          !el.closest('nav, [role="dialog"], [role="presentation"], [role="tooltip"]')
        );
      })
      .map((el) => el.getAttribute("aria-label") ?? ""),
  );
}

export async function settle(page: Page) {
  // Not "networkidle": it waits for 500 ms with no request at all, a race a
  // loaded machine or a framed app that keeps reconnecting (the Sellfile
  // Creator's WebSocket) loses — the backend is mocked, so the page is
  // loaded once its document is; what it draws is awaited below.
  await page.waitForLoadState("load");
  await page.evaluate(() =>
    Promise.all(
      [...document.images]
        // An image fires load or error, never "loadend"; a lazy one off
        // screen never loads at all, so only the ones on screen are awaited.
        .filter((i) => !i.complete && i.loading !== "lazy" && i.getBoundingClientRect().width > 0)
        .map(
          (i) =>
            new Promise((r) => {
              i.addEventListener("load", r, { once: true });
              i.addEventListener("error", r, { once: true });
            }),
        ),
    ),
  );
  await layoutSettled(page);
}
