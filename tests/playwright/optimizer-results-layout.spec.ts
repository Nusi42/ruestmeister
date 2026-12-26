/**
 * The Optimizer's Results tab lays out the same for every champion at one
 * width: a build's diffs stand beside its values where the table, measured
 * over every column a queued champion can show, fits so; under them
 * elsewhere. Every champion has the Damage column: without a damage aim its
 * listed rows are read once, afterwards. The tab is one card: the table
 * (its header row pinned, the only part that scrolls) over the open build,
 * so picking, walking or closing a build never moves the page.
 *
 * `RESULTS_SHOTS=1` also writes pictures into `RESULTS_SHOTS_DIR` (default
 * `test-results/results-layout`), named by `RESULTS_SHOTS_TAG`.
 *
 * Demo account: made-up ids.
 */
import { mkdirSync } from "node:fs";
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, defaultConfigForTest, mockTauri, readInvokeLog } from "./tauri-mock";
import {
  DEMO_ACCOUNT_ID,
  DEMO_ACCOUNT_VIEW,
  DEMO_CHAMPIONS,
  demoClock,
  demoHeroSearch,
  demoHeroStats,
  demoRun,
  demoStore,
} from "./demo-account";

test.use({ colorScheme: "dark" });

const id = DEMO_CHAMPIONS.find((c) => c.hero.id - (c.hero.id % 10) === 6200)!.id;
const stat = (priority: number) => ({
  priority,
  min: null,
  max: null,
  cap: null,
  withBuffs: false,
});

/** Solver axes of three anomalous stats: PvE ⚔ and Boss 🛡 count against a
 *  boss, PvP ⚔ does not. */
const PVE_DEALT = 8;
const PVP_DEALT = 9;
const BOSS_TAKEN = 14;
/** The anomalous totals of build `i` (rank i + 1): rank 1 carries PvE ⚔ and
 *  Boss 🛡, rank 2 only PvP ⚔, the rest none. */
const anomOf = (i: number): Record<number, number> =>
  i === 0 ? { [PVE_DEALT]: 0.04, [BOSS_TAKEN]: 0.06 } : i === 1 ? { [PVP_DEALT]: 0.05 } : {};

/** The damage a champion without a damage aim reads for her listed rows. */
const PLAIN_DAMAGE = 1_234_567;

/** `few`: no damage aim — the stats, eHP, Ignore DEF and the Damage read
 *  afterwards. `many`: a damage aim, in a boss fight, and builds with
 *  anomalous substats. Rank 1 opens. */
async function open(page: Page, cols: "few" | "many", width: number, height = 1000) {
  await page.setViewportSize({ width, height });
  const config = defaultConfigForTest();
  const sync = DEFAULT_RESPONSES.store_sync as Record<string, unknown>;
  const now = await demoClock(page);
  const store = demoStore() as Record<string, unknown>;
  const many = cols === "many";
  const builds = demoRun(id)
    .builds.slice(0, 11)
    .map((b, i) => ({
      ...b,
      damage: many ? 4_200_000 - i * 61_000 : null,
      totals: many ? b.totals.map((v, k) => anomOf(i)[k] ?? v) : b.totals,
    }));
  const settings = {
    stats: [stat(0), stat(0), stat(0), stat(40), stat(0), stat(0), stat(0), stat(0)],
    ehpPriority: 0,
    damage: {
      priority: many ? 100 : 0,
      skillTypeId: 62003,
      critMode: "avg",
      rotation: null,
      enemy: { kind: "boss", dungeon: false },
    },
  };
  await mockTauri(page, {
    overrides: {
      get_config: {
        ...config,
        about: { ...config.about, seen_version: DEFAULT_RESPONSES.app_version },
      },
      store_get: {
        ...store,
        ui: { ...(store.ui ?? {}), lastChampionId: id },
        settings: { [id]: settings },
        runs: {
          [id]: {
            championId: id,
            builds,
            complete: true,
            stoppedConverged: false,
            currentDamage: many ? 3_100_000 : null,
            currentScore: builds[3]!.score,
            potentials: null,
            settings,
            finishedMs: now - 600_000,
            elapsedSeconds: 41,
          },
        },
      },
      store_accounts: [
        {
          account_id: DEMO_ACCOUNT_ID,
          label: DEMO_ACCOUNT_VIEW.name,
          last_sync_ms: Date.now() - 60_000,
          artifacts: 0,
          champions: DEMO_CHAMPIONS.length,
        },
      ],
      account_view: DEMO_ACCOUNT_VIEW,
      store_sync: { ...sync, account_id: DEMO_ACCOUNT_ID, label: DEMO_ACCOUNT_VIEW.name },
      hero_search: demoHeroSearch(),
      hero_stats: demoHeroStats(),
      // The listed rows' damage on the roster's enemy (no damage aim).
      optimizer_retotal_builds: {
        builds: builds.map((b, i) => ({ ...b, damage: PLAIN_DAMAGE + i })),
        currentDamage: PLAIN_DAMAGE - 1000,
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).first().click();
  await page
    .getByRole("tab", { name: /^Results/ })
    .first()
    .click();
  const rows = page.locator("table tbody tr");
  await expect(page.getByRole("tab", { name: /^Results \(11\)/ })).toBeVisible();
  if (many) await expect(page.getByRole("columnheader", { name: /^Damage/ })).toBeVisible();
  // The first build opens its pieces (the row above it is the gear she wears).
  // A run on screen may open it already: a second click would close it.
  const top = rows.nth(1);
  await expect(top.locator("td").nth(2)).toBeVisible();
  if (!(await top.evaluate((r) => r.classList.contains("Mui-selected"))))
    await top.locator("td").nth(2).click();
  await expect(page.locator("[data-results-pieces]")).toBeVisible();
}

/** Where a box stands on the page. */
const boxOf = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;

/** How far the page has scrolled: every scroller around the tab, summed. */
const pageScroll = (page: Page) =>
  page.locator("[data-results-table]").evaluate((el) => {
    let sum = window.scrollY;
    for (let p = el.parentElement; p; p = p.parentElement) sum += p.scrollTop;
    return sum;
  });

/** The diff stands under its value, not beside it: a stat cell's diff
 *  starts below where its value's text ends. */
async function diffsUnder(page: Page) {
  const cell = page.locator("table tbody tr").last().locator("td").nth(4);
  return cell.evaluate((td) => {
    const span = td.querySelector("span.MuiTypography-root")!;
    const walk = document.createTreeWalker(td, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    range.selectNodeContents(walk.nextNode()!);
    return span.getBoundingClientRect().top >= range.getBoundingClientRect().bottom - 1;
  });
}

/** The rows' pane: its width, the one-line threshold it is held to, and
 *  how wide the packed columns are. */
const paneOf = (page: Page) =>
  page.locator("[data-results-rows]").evaluate((el) => ({
    width: el.clientWidth,
    min: Number(el.getAttribute("data-one-line-min")),
    oneLine: el.hasAttribute("data-one-line"),
    sideways: el.scrollWidth > el.clientWidth,
    cols: [...el.querySelectorAll("thead th")].reduce(
      (w, th) => w + th.getBoundingClientRect().width,
      0,
    ),
  }));

test("a wide tab sets each diff beside its value, a narrow one under it, for every champion", async ({
  page,
}) => {
  // Four boots of the app in one test: about 7 s alone, past the default
  // budget when the whole suite runs beside it.
  test.slow();
  for (const cols of ["few", "many"] as const) {
    await open(page, cols, 2560);
    expect((await paneOf(page)).oneLine).toBe(true);
    expect(await diffsUnder(page)).toBe(false);
    await open(page, cols, 1280);
    expect((await paneOf(page)).oneLine).toBe(false);
    expect(await diffsUnder(page)).toBe(true);
  }
});

test("one line where the measured table fits its pane, two lines a pixel narrower", async ({
  page,
}) => {
  await open(page, "many", 2560);
  // The pane exactly as wide as the threshold.
  const at = await paneOf(page);
  await page.setViewportSize({ width: 2560 - (at.width - at.min), height: 1000 });
  await expect(page.locator("[data-results-rows][data-one-line]")).toBeVisible();
  const pane = await paneOf(page);
  expect(pane.width).toBe(pane.min);
  // Every column fits, with every diff beside its value.
  expect(pane.sideways).toBe(false);
  expect(pane.cols).toBeLessThanOrEqual(pane.width);
  // Measured off the text, not a wide margin: the threshold is under the
  // width the old fixed slots asked for (1616 px without From).
  expect(pane.min).toBeLessThan(1616);
  // A pixel narrower, the diffs go under the values.
  await page.setViewportSize({ width: 2560 - (at.width - at.min) - 1, height: 1000 });
  await expect(page.locator("[data-results-rows]:not([data-one-line])")).toBeVisible();
  expect(await diffsUnder(page)).toBe(true);
});

test("champions with and without a damage aim keep one row form and one row height", async ({
  page,
}) => {
  // Six boots of the app in one test: under a loaded full run they took
  // past the default budget.
  test.slow();
  for (const width of [2560, 1600, 1280]) {
    const seen: { oneLine: boolean; min: number; row: number }[] = [];
    for (const cols of ["few", "many"] as const) {
      await open(page, cols, width);
      await expect(page.getByRole("columnheader", { name: /^Damage/ })).toBeVisible();
      const pane = await paneOf(page);
      const row = (await page.locator("table tbody tr").nth(2).boundingBox())!.height;
      seen.push({ oneLine: pane.oneLine, min: pane.min, row });
    }
    expect(seen[1]).toEqual(seen[0]);
  }
});

test("without a damage aim the listed rows read their damage, and only they", async ({ page }) => {
  await open(page, "few", 1600);
  const rows = page.locator("table tbody tr");
  // Rank 1 and the current gear, in the Damage column (the last).
  await expect(rows.nth(1).locator("td").last()).toContainText(
    PLAIN_DAMAGE.toLocaleString("en-US"),
  );
  await expect(rows.nth(0).locator("td").last()).toContainText(
    (PLAIN_DAMAGE - 1000).toLocaleString("en-US"),
  );
  // One call, its builds the ranked rows on screen — never the run's other
  // candidates.
  const asks = (await readInvokeLog(page)).filter((c) => c.command === "optimizer_retotal_builds");
  expect(asks).toHaveLength(1);
  const listed = (await rows.count()) - 1;
  expect((asks[0]!.args as { builds: unknown[] }).builds).toHaveLength(listed);
});

test("only the table scrolls, under its pinned header row", async ({ page }) => {
  await open(page, "many", 1920, 1080);
  // The card ends inside the window: the page itself does not scroll.
  const card = await boxOf(page, "[data-results-table]");
  expect(card.y + card.height).toBeLessThanOrEqual(1080);
  const rows = page.locator("[data-results-rows]");
  // The list is taller than its pane: it scrolls, its header row stays put.
  expect(await rows.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  const headTop = async () => (await boxOf(page, "[data-results-rows] thead th")).y;
  const before = await headTop();
  await rows.evaluate((el) => (el.scrollTop = el.scrollHeight));
  expect(await rows.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await headTop()).toBe(before);
  // The card's body around the table and the build does not.
  const body = page.locator("[data-results-body]");
  expect(await body.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
  expect(await pageScroll(page)).toBe(0);
});

test("closing or picking a build moves nothing on the page", async ({ page }) => {
  await open(page, "many", 1920, 1080);
  const table = await boxOf(page, "[data-results-table]");
  const build = await boxOf(page, "[data-results-build]");
  const rows = page.locator("table tbody tr");
  // The build closes: its field stays, empty, at its own size, and the
  // table stays where it was.
  await rows.nth(1).locator("td").nth(2).click();
  await expect(page.locator("[data-results-pieces]")).toHaveCount(0);
  expect(await boxOf(page, "[data-results-table]")).toEqual(table);
  // To the pixel: a scaled field is drawn at a rounded scale.
  const near = async () => {
    const b = await boxOf(page, "[data-results-build]");
    expect(b.y).toBeCloseTo(build.y, 0);
    expect(b.height).toBeCloseTo(build.height, 0);
  };
  await near();
  // Picking another build moves nothing either.
  await rows.nth(4).locator("td").nth(2).click();
  await expect(page.locator("[data-results-pieces]")).toBeVisible();
  expect(await boxOf(page, "[data-results-table]")).toEqual(table);
  await near();
  expect(await pageScroll(page)).toBe(0);
});

test("walking the builds by key keeps the open one in its pane", async ({ page }) => {
  await open(page, "many", 1280, 800);
  await page.locator("[data-results-rows]").focus();
  await page.keyboard.press("End");
  const last = page.locator("table tbody tr").last();
  await expect(last).toHaveClass(/Mui-selected/);
  const pane = await boxOf(page, "[data-results-rows]");
  const row = (await last.boundingBox())!;
  expect(row.y).toBeGreaterThanOrEqual(pane.y);
  expect(row.y + row.height).toBeLessThanOrEqual(pane.y + pane.height + 1);
  await page.keyboard.press("Home");
  await expect(page.locator("table tbody tr").first()).toHaveClass(/Mui-selected/);
  const head = await boxOf(page, "[data-results-rows] thead");
  const first = (await page.locator("table tbody tr").first().boundingBox())!;
  // In view, not under the pinned header row.
  expect(first.y).toBeGreaterThanOrEqual(head.y + head.height - 1);
  expect(await pageScroll(page)).toBe(0);
});

test("anomalous substats mark the number they change, in this fight only", async ({ page }) => {
  await open(page, "many", 1600);
  // No column of their own.
  await expect(page.getByRole("columnheader", { name: /⚔|🛡/ })).toHaveCount(0);
  const rows = page.locator("table tbody tr");
  // Rank 1: PvE ⚔ raises the damage, Boss 🛡 the eHP.
  const taken = rows.nth(1).locator("[data-anom-mark=taken]");
  await expect(taken).toHaveText("🛡");
  await expect(rows.nth(1).locator("[data-anom-mark=dealt]")).toHaveText("⚔");
  // Rank 2: PvP ⚔ does not count against a boss.
  await expect(rows.nth(2).locator("[data-anom-mark]")).toHaveCount(0);
  await taken.hover();
  await expect(page.getByRole("tooltip")).toHaveText(
    "Anomalous substats lower the damage taken in this battle:Boss 🛡 6.00%",
  );
  // The mark keeps its lane: rank 1's eHP ends where rank 3's does.
  const right = (i: number) =>
    rows
      .nth(i)
      .locator("td")
      .nth(12)
      .evaluate((td) => {
        const r = document.createRange();
        r.selectNodeContents(td.firstChild!);
        return r.getBoundingClientRect().right;
      });
  expect(await right(1)).toBe(await right(3));
});

test.describe("pictures", () => {
  test.skip(process.env.RESULTS_SHOTS !== "1", "layout pictures: RESULTS_SHOTS=1");
  const OUT = process.env.RESULTS_SHOTS_DIR ?? "test-results/results-layout";
  const TAG = process.env.RESULTS_SHOTS_TAG ?? "now";
  mkdirSync(OUT, { recursive: true });
  for (const [width, height] of [
    [1600, 900],
    // Size T of the survey (half a 4K screen at 175%), and a 2400 px window.
    [1095, 1155],
    [2400, 1300],
  ] as const)
    for (const row of ["open", "none"] as const)
      test(`${width}x${height}, ${row}`, async ({ page }) => {
        await open(page, "many", width, height);
        if (row === "none") {
          await page.locator("table tbody tr").nth(1).locator("td").nth(2).click();
          await expect(page.locator("table tbody tr.Mui-selected")).toHaveCount(0);
        }
        await page.mouse.move(0, 0);
        // The tab strip's underline slides to Results first.
        await page.waitForTimeout(500);
        await page.screenshot({
          path: `${OUT}/results-panes-${TAG}-${row}-${width}x${height}.png`,
        });
      });
});
