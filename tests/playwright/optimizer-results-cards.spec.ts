/**
 * The Optimizer's Results tab as ONE card: the run's status in its title
 * row, the table (its header row pinned, the only part that scrolls), a
 * rule, and the open build — its 3×3 field and, at the card's right edge,
 * its buttons, their top at the field's.
 *
 * The card fills the tab. The table keeps room for its header row, five
 * results and the three reference rows, whatever it holds (a search that
 * has found nothing yet, another champion), so the build never moves. The
 * build stands at the card's foot, its field scaled down to fit what is
 * left, never above its own size, its buttons always at theirs; when it
 * would not fit even at
 * `CONTROLS.resultsTable.fit.minScale` it stands at its own size and the
 * card's body scrolls. The field stands centred under the table, in both
 * of the table's row forms.
 * Spare height goes to the table, between it and the build. The gear saved
 * before belongs to the champion's queue entry: it survives a re-run and
 * goes with the entry. The rows beside the ranking can be dismissed.
 *
 * Demo account: made-up ids.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, defaultConfigForTest, mockTauri } from "./tauri-mock";
import { pageOverflow } from "./settle";
import {
  DEMO_ACCOUNT_ID,
  DEMO_ACCOUNT_VIEW,
  DEMO_CHAMPIONS,
  DEMO_GEAR,
  demoBoard,
  demoClock,
  demoHeroSearch,
  demoHeroStats,
  demoRun,
  demoStore,
  demoTeams,
} from "./demo-account";
import { subjectFrame } from "./picker";

test.use({ colorScheme: "dark" });

const champ = (base: number) => DEMO_CHAMPIONS.find((c) => c.hero.id - (c.hero.id % 10) === base)!;
/** Both in the demo's arena team: A has a copy of her saved gear from
 *  before, B none. */
const A = champ(6200);
const B = champ(4750);
const gearOf = (ids: number[]) => Object.fromEntries(ids.map((p, i) => [String(i + 1), p]));
const wornOf = (id: number) => DEMO_GEAR.filter((p) => p.heroId === id).map((p) => p.id);
const stat = (priority: number) => ({
  priority,
  min: null,
  max: null,
  cap: null,
  withBuffs: false,
});

type O = {
  width: number;
  height: number;
  /** Keep a copy of A's saved gear from before on her queue entry. */
  before?: boolean;
  /** A's run as stored before the copy moved to the queue: it carries the
   *  saved gear at its start itself. */
  legacy?: boolean;
  /** Builds per run. */
  builds?: number;
  /** Results shown (Settings). */
  shown?: number;
  /** A's search is live and has found nothing yet: no run of hers stored. */
  live?: boolean;
};

async function boot(page: Page, o: O) {
  await page.setViewportSize({ width: o.width, height: o.height });
  const config = defaultConfigForTest();
  const sync = DEFAULT_RESPONSES.store_sync as Record<string, unknown>;
  const now = await demoClock(page);
  const store = demoStore() as Record<string, unknown>;
  const teams = demoTeams() as unknown as {
    teams: Record<string, { order: number[]; entries: unknown }>;
  };
  const settings = {
    stats: [stat(0), stat(0), stat(0), stat(40), stat(0), stat(0), stat(0), stat(0)],
    ehpPriority: 0,
    damage: { priority: 0, skillTypeId: null, critMode: "avg", rotation: null },
  };
  const BEFORE_TMP = [wornOf(A.id)[0]!, ...demoRun(A.id).builds[11]!.piece_ids.slice(1)];
  const runOf = (id: number) => {
    const run = demoRun(id);
    return {
      championId: id,
      builds: run.builds.slice(0, o.builds ?? 11),
      complete: true,
      stoppedConverged: false,
      currentDamage: null,
      currentScore: run.builds[3]!.score,
      potentials: null,
      settings,
      finishedMs: now - 600_000,
      elapsedSeconds: 41,
      ...(id === A.id && o.legacy ? { savedAtStart: { gear: gearOf(BEFORE_TMP) } } : {}),
    };
  };
  const runA = demoRun(A.id).builds;
  // Saved now: her 12th build. Saved before: the same with her worn first piece.
  const savedA = runA[11]!.piece_ids;
  const beforeA = [wornOf(A.id)[0]!, ...savedA.slice(1)];
  const arena = teams.teams["demo-arena"];
  arena.entries = {
    [String(A.id)]: { savedAt: 1, gear: gearOf(savedA) },
    [String(B.id)]: { savedAt: 1, gear: gearOf(demoRun(B.id).builds[11]!.piece_ids) },
  };
  await mockTauri(page, {
    overrides: {
      get_config: {
        ...config,
        about: { ...config.about, seen_version: DEFAULT_RESPONSES.app_version },
        ...(o.shown != null && { optimizer: { ...config.optimizer, results_shown: o.shown } }),
      },
      store_get: {
        ...store,
        teams,
        ui: { ...(store.ui ?? {}), lastChampionId: A.id, lastTeamId: "demo-arena" },
        settings: { [A.id]: settings, [B.id]: settings },
        runs: o.live ? { [B.id]: runOf(B.id) } : { [A.id]: runOf(A.id), [B.id]: runOf(B.id) },
        optimizerQueue: {
          entries: [
            {
              id: "e-a",
              kind: "single",
              state: "done",
              heroId: A.id,
              presetId: null,
              teamCopy: null,
              group: "gear",
              reserveTop: 1,
              outcome: null,
              skipped: false,
            },
          ],
          groups: ["gear"],
          ...(o.before
            ? {
                savedBefore: [
                  { entryId: "e-a", teamId: "demo-arena", heroId: A.id, gear: gearOf(beforeA) },
                ],
              }
            : {}),
        },
      },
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
      ...(o.live && {
        optimizer_status: {
          running: true,
          accountId: DEMO_ACCOUNT_ID,
          championId: A.id,
          startedMs: now - 30_000,
          evaluated: 4200,
          checked: 990,
          best: null,
          covered: 0,
          phase: "exhaustive",
          paused: false,
          result: null,
        },
      }),
      store_sync: { ...sync, account_id: DEMO_ACCOUNT_ID, label: DEMO_ACCOUNT_VIEW.name },
      account_board: demoBoard(),
      hero_search: demoHeroSearch(),
      hero_stats: demoHeroStats(),
      optimizer_retotal_builds: {
        // In the order asked: the saved gear, then the gear saved before.
        builds: [runA[11]!, { ...runA[11]!, piece_ids: beforeA, score: 0.5 }],
        currentDamage: null,
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).first().click();
  // A narrow window folds the last tabs under "Other tabs".
  const more = page.getByRole("tab", { name: "Other tabs" });
  await expect(page.getByRole("tab", { name: "Stats", exact: true })).toBeVisible();
  if (await more.isVisible()) {
    await more.click();
    await page.getByRole("menuitem", { name: /^Results/ }).click();
  } else
    await page
      .getByRole("tab", { name: /^Results/ })
      .first()
      .click();
  await expect(page.locator("[data-results-build]")).toBeVisible();
  await expect(page.locator("table tbody tr").first()).toBeVisible();
}

/** Work on another member of the team: her face in the subject strip. */
async function pick(page: Page, c: typeof A) {
  await subjectFrame(page).getByRole("img", { name: c.hero.name }).first().click();
  await expect(page.locator("table tbody tr").first()).toBeVisible();
}

const boxOf = async (page: Page, sel: string) => (await page.locator(sel).first().boundingBox())!;
const BEFORE = "Saved before";
const rowsNamed = (page: Page, name: string) =>
  page.locator("table tbody tr").filter({ has: page.getByRole("img", { name, exact: true }) });
const beforeRows = (page: Page) => rowsNamed(page, BEFORE);
const HIDE = "Hide this row";

/** The queue as last written to the store. */
const savedQueue = (page: Page) =>
  page.evaluate(() => {
    const log = (window as unknown as { __invokeLog: { command: string; args: unknown }[] })
      .__invokeLog;
    const last = log.filter((c) => c.command === "store_save_optimizer_queue").at(-1);
    return (last?.args as { queue?: Record<string, unknown> } | undefined)?.queue ?? null;
  });

/** Where the card and the build stand, and the tab's own height. */
async function cards(page: Page) {
  const card = await boxOf(page, "[data-results-table]");
  const build = await boxOf(page, "[data-results-build]");
  const tab = (await page
    .locator("[data-results-table]")
    .evaluate((el) => el.parentElement!.getBoundingClientRect().toJSON())) as DOMRect;
  return { card, build, tab };
}

/** The build's scale, as the tab set it. */
const scaleOf = async (page: Page) =>
  Number(await page.locator("[data-results-build]").getAttribute("data-scale"));

/** The whole 3×3 field is on screen: inside every clipping box around it. */
const fieldWhole = (page: Page) =>
  page.locator("[data-pieces-field] > *").evaluate((el) => {
    const r = el.getBoundingClientRect();
    if (r.bottom > window.innerHeight + 0.5) return false;
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (getComputedStyle(p).overflowY === "visible") continue;
      const q = p.getBoundingClientRect();
      if (r.top < q.top - 0.5 || r.bottom > q.bottom + 0.5) return false;
    }
    return true;
  });

/** How far a box can scroll up and down. */
const overflowOf = (page: Page, sel: string) =>
  page.locator(sel).evaluate((el) => el.scrollHeight - el.clientHeight);

/** The table pane shows its header row and at least `n` whole rows. */
const showsRows = (page: Page, n: number) =>
  page.locator("[data-results-rows]").evaluate((pane, n) => {
    const head = pane.querySelector("thead")!.getBoundingClientRect().height;
    const rows = [...pane.querySelectorAll("tbody tr")].map(
      (r) => r.getBoundingClientRect().height,
    );
    const need = head + rows.slice(0, n).reduce((a, b) => a + b, 0);
    return pane.clientHeight >= Math.min(need, pane.scrollHeight) - 1;
  }, n);

/** The build at the card's foot: the card's own bottom padding under it.
 *  The field centred under the table. */
async function buildAtFoot(page: Page) {
  const at = await cards(page);
  const pad = await page
    .locator("[data-results-table] > .MuiPaper-root")
    .evaluate((el) => parseFloat(getComputedStyle(el).paddingBottom));
  // The cards as drawn: always three columns.
  const field = await page.locator("[data-pieces-field] > *").evaluate((grid) => {
    const r = [...grid.children].map((c) => c.getBoundingClientRect());
    const x = Math.min(...r.map((b) => b.left));
    return { x, width: Math.max(...r.map((b) => b.right)) - x };
  });
  expect(await columnsOf(page)).toBe(3);
  expect(Math.abs(at.card.y + at.card.height - (at.build.y + at.build.height) - pad)).toBeLessThan(
    1.5,
  );
  // The table as drawn: a table wider than its pane scrolls sideways in it.
  const table = await boxOf(page, "[data-results-rows] table");
  const pane = await boxOf(page, "[data-results-rows]");
  const left = Math.max(table.x, pane.x);
  const right = Math.min(table.x + table.width, pane.x + pane.width);
  const off = Math.abs(field.x + field.width / 2 - (left + right) / 2);
  // Centred — unless the 3×3 field has too little room for that: then it
  // stands as close to centre as the buttons' column lets it, and too
  // narrow even so, it scrolls sideways in its own box.
  if (off >= 1 && !(await fieldScrolls(page))) {
    const buttons = await boxOf(page, "[data-build-buttons]");
    expect(off).toBeLessThan(buttons.width / 2);
  }
}

/** The pieces field's columns, as laid out. */
const columnsOf = (page: Page) =>
  page
    .locator("[data-pieces-field] > *")
    .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);

/** The pieces field is wider than its box and scrolls sideways in it. */
const fieldScrolls = (page: Page) =>
  page.locator("[data-pieces-field]").evaluate((el) => el.scrollWidth > el.clientWidth + 1);

/** The table is in its one-line form. */
const oneLine = async (page: Page) =>
  (await page.locator("[data-results-rows]").getAttribute("data-one-line")) != null;

for (const [width, height] of [
  [1920, 1080],
  [1095, 1155],
] as const)
  test(`the build stands still across builds, champions and rows (${width}x${height})`, async ({
    page,
  }) => {
    await boot(page, { width, height, before: true });
    await expect(beforeRows(page)).toHaveCount(1);
    await expect(page.locator("[data-results-pieces]")).toBeVisible();
    const at = await cards(page);
    // One card filling the tab, the page's gap under it.
    expect(at.card.width).toBe(at.tab.width);
    expect(Math.abs(at.card.y + at.card.height - (at.tab.y + at.tab.height))).toBeLessThanOrEqual(
      1,
    );
    expect(at.card.y + at.card.height).toBeLessThan(height - 8);
    await buildAtFoot(page);
    expect(await pageOverflow(page.locator("[data-results-table]"))).toBe(0);
    // The whole field, under a rule that ends the table.
    expect(await fieldWhole(page)).toBe(true);
    const rule = await boxOf(page, "[data-results-body] > hr");
    const pane = await boxOf(page, "[data-results-rows]");
    expect(rule.y).toBeGreaterThanOrEqual(pane.y + pane.height - 1);
    expect(rule.y + rule.height).toBeLessThanOrEqual(at.build.y + 1);
    // The buttons in a column at the card's right edge, their top at the
    // field's, right of it.
    const field = await boxOf(page, "[data-pieces-field] > *");
    const buttons = page.locator("[data-build-buttons]").getByRole("button");
    const tag = (await buttons.filter({ hasText: "Tag" }).boundingBox())!;
    const equip = (await buttons.filter({ hasText: "Equip" }).boundingBox())!;
    const column = await boxOf(page, "[data-build-buttons]");
    expect(Math.abs(column.y - field.y)).toBeLessThanOrEqual(1);
    expect(column.x).toBeGreaterThanOrEqual(field.x + field.width);
    expect(equip.y + equip.height).toBeLessThanOrEqual(tag.y);
    expect(Math.abs(equip.x - tag.x)).toBeLessThanOrEqual(1);
    expect(tag.x + tag.width).toBeGreaterThan(at.card.x + at.card.width - 40);
    // No build open: the field stands empty, at the same place and size;
    // the buttons are gone.
    await page.locator("table tbody tr.Mui-selected td").nth(2).click();
    await expect(page.locator("[data-results-pieces]")).toHaveCount(0);
    await expect(page.locator("[data-build-buttons]")).toHaveCount(0);
    // To the pixel: a scaled field is drawn at a rounded scale.
    expect((await cards(page)).build.y).toBeCloseTo(at.build.y, 0);
    expect((await cards(page)).build.height).toBeCloseTo(at.build.height, 0);
    // Another champion, without the row of the gear saved before: the
    // table keeps its room.
    await pick(page, B);
    await expect(beforeRows(page)).toHaveCount(0);
    expect((await cards(page)).build.y).toBeCloseTo(at.build.y, 0);
    const after = await boxOf(page, "[data-results-rows]");
    expect(Math.max(Math.abs(after.y - pane.y), Math.abs(after.height - pane.height))).toBeLessThan(
      0.5,
    );
    await page.locator("table tbody tr").last().locator("td").nth(2).click();
    await expect(page.locator("[data-results-pieces]")).toBeVisible();
    expect((await cards(page)).build.y).toBeCloseTo(at.build.y, 0);
  });

test("the run's status stands in the card's title row, nothing above it", async ({ page }) => {
  await boot(page, { width: 1600, height: 900 });
  const card = page.locator("[data-results-table]");
  const status = card.locator("[data-card-head] [data-run-status]");
  await expect(status).toBeVisible();
  await expect(status).toContainText(/Ran /);
  // On the title's own line, at its end.
  const title = await card.locator("[data-card-head]").getByText("Builds").boundingBox();
  const box = (await status.boundingBox())!;
  expect(Math.abs(box.y + box.height / 2 - (title!.y + title!.height / 2))).toBeLessThan(4);
  // The card opens the tab.
  const at = await cards(page);
  expect(at.card.y).toBe(at.tab.y);
});

test("each reference row opens its gear like a build, by click and by key", async ({ page }) => {
  await boot(page, { width: 1600, height: 900, before: true });
  const detail = page.locator("[data-results-build]");
  const current = rowsNamed(page, "Current");
  const saved = rowsNamed(page, "Saved");
  const before = beforeRows(page);
  // The current gear: worn already, so nothing to equip or try on.
  await current.locator("td").nth(2).click();
  await expect(current).toHaveClass(/Mui-selected/);
  await expect(page.locator("[data-results-pieces]")).toBeVisible();
  await expect(detail.getByRole("button", { name: "Tag" })).toBeVisible();
  await expect(detail.getByRole("button", { name: "Equip" })).toHaveCount(0);
  await expect(detail.getByRole("button", { name: "Try on" })).toHaveCount(0);
  // The saved gear, then the gear saved before, by the arrow key.
  await page.locator("[data-results-rows]").focus();
  await page.keyboard.press("ArrowDown");
  await expect(saved).toHaveClass(/Mui-selected/);
  await expect(detail.getByRole("button", { name: "Equip" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(before).toHaveClass(/Mui-selected/);
  await expect(detail.getByRole("button", { name: "Equip" })).toBeVisible();
  await page.keyboard.press("ArrowUp");
  await expect(saved).toHaveClass(/Mui-selected/);
  // The hide press does not pick its row.
  await current.getByRole("button", { name: HIDE }).click();
  await expect(current).toHaveCount(0);
  await expect(saved).toHaveClass(/Mui-selected/);
});

test("a tall window shows the build at its own size; the table takes the rest", async ({
  page,
}) => {
  await boot(page, { width: 2560, height: 1600 });
  expect(await scaleOf(page)).toBe(1);
  expect(await fieldWhole(page)).toBe(true);
  await buildAtFoot(page);
  // The spare height is the table's, down to the rule over the build.
  const pane = await boxOf(page, "[data-results-rows]");
  const rule = await boxOf(page, "[data-results-body] > hr");
  expect(rule.y - (pane.y + pane.height)).toBeLessThan(16);
  expect(await overflowOf(page, "[data-results-rows]")).toBeLessThanOrEqual(0);
});

test("a live search with nothing found yet keeps the table's room", async ({ page }) => {
  await boot(page, { width: 1920, height: 1080 });
  const pane = await boxOf(page, "[data-results-rows]");
  const build = (await cards(page)).build;
  await boot(page, { width: 1920, height: 1080, live: true });
  await expect(page.getByText("Searching…")).toBeVisible();
  const after = await boxOf(page, "[data-results-rows]");
  expect(Math.max(Math.abs(after.y - pane.y), Math.abs(after.height - pane.height))).toBeLessThan(
    0.5,
  );
  const now = (await cards(page)).build;
  expect(now.y).toBeCloseTo(build.y, 0);
  expect(now.height).toBeCloseTo(build.height, 0);
  await buildAtFoot(page);
});

test("a reference row's glyph and its hide press stand side by side, live or not", async ({
  page,
}) => {
  const widths: number[] = [];
  for (const live of [true, false]) {
    await boot(page, { width: 1920, height: 1080, before: true, live });
    if (live) await expect(page.getByText("Searching…")).toBeVisible();
    for (const name of ["Current", "Saved", BEFORE]) {
      const row = rowsNamed(page, name);
      if ((await row.count()) === 0) continue;
      const glyph = await row.getByRole("img", { name, exact: true }).boundingBox();
      const hide = row.getByRole("button", { name: HIDE });
      if ((await hide.count()) === 0) continue;
      await row.hover();
      const press = (await hide.boundingBox())!;
      // Apart on the line: the press starts after the glyph ends.
      expect(press.x).toBeGreaterThanOrEqual(glyph!.x + glyph!.width);
    }
    widths.push((await boxOf(page, "[data-results-rows] thead th:nth-child(2)")).width);
  }
  // The column as wide while the search runs as after it.
  expect(widths[0]).toBeCloseTo(widths[1], 0);
});

test("a low window keeps the table's rows and scales the build to fit under them", async ({
  page,
}) => {
  await boot(page, { width: 1920, height: 1080, before: true });
  await expect(beforeRows(page)).toHaveCount(1);
  // Three reference rows and five results.
  expect(await showsRows(page, 8)).toBe(true);
  const scale = await scaleOf(page);
  expect(scale).toBeLessThan(1);
  expect(scale).toBeGreaterThanOrEqual(0.5);
  expect(await fieldWhole(page)).toBe(true);
  // The field shrinks, its buttons do not: a control keeps the app's one
  // size, as tall as the Run card's own button.
  const own = (await page.getByRole("button", { name: "Keep in queue" }).boundingBox())!;
  for (const name of ["Equip", "Try on", "Tag"]) {
    const b = (await page
      .locator("[data-build-buttons]")
      .getByRole("button", { name, exact: true })
      .boundingBox())!;
    expect(b.height).toBeCloseTo(own.height, 0);
  }
  // Only the table scrolls.
  expect(await overflowOf(page, "[data-results-rows]")).toBeGreaterThan(0);
  expect(await overflowOf(page, "[data-results-body]")).toBeLessThanOrEqual(0);
  expect(await pageOverflow(page.locator("[data-results-table]"))).toBe(0);
  // Taller again, the build grows back.
  await page.setViewportSize({ width: 1600, height: 1400 });
  await expect.poll(() => scaleOf(page)).toBe(1);
});

for (const [width, height] of [
  [1600, 900],
  [958, 1002],
  [1600, 700],
] as const)
  test(`not fitting even at the smallest scale, the build stands at its own size and the card's body scrolls (${width}x${height})`, async ({
    page,
  }) => {
    await boot(page, { width, height, before: true });
    expect(await showsRows(page, 8)).toBe(true);
    expect(await scaleOf(page)).toBe(1);
    expect(await overflowOf(page, "[data-results-body]")).toBeGreaterThan(0);
    expect(await pageOverflow(page.locator("[data-results-table]"))).toBe(0);
    // Scrolled to the end, the build stands at the card's foot; its
    // buttons stay in view, right of the field, pinned under the body's top.
    await page.locator("[data-results-body]").evaluate((el) => (el.scrollTop = el.scrollHeight));
    await buildAtFoot(page);
    const body = await boxOf(page, "[data-results-body]");
    const buttons = await boxOf(page, "[data-build-buttons]");
    const field = await boxOf(page, "[data-pieces-field] > *");
    expect(buttons.y).toBeGreaterThanOrEqual(body.y);
    expect(buttons.y + buttons.height).toBeLessThanOrEqual(body.y + body.height);
    expect(buttons.x).toBeGreaterThanOrEqual(field.x + field.width);
  });

test("the field stands centred under the table in both its row forms", async ({ page }) => {
  await boot(page, { width: 2560, height: 1130, before: true });
  expect(await oneLine(page)).toBe(true);
  await buildAtFoot(page);
  await page.setViewportSize({ width: 1095, height: 1155 });
  await expect.poll(() => oneLine(page)).toBe(false);
  await buildAtFoot(page);
});

test("the wheel over the table scrolls it; its header row and the build stay", async ({ page }) => {
  await boot(page, { width: 1920, height: 1080, before: true });
  const rows = page.locator("[data-results-rows]");
  const head = async () => (await boxOf(page, "[data-results-rows] thead th")).y;
  const title = async () => (await boxOf(page, "[data-results-table] [data-card-head]")).y;
  const [h0, t0, b0] = [await head(), await title(), (await cards(page)).build];
  await rows.evaluate((el) => (el.scrollTop = 0));
  const box = await boxOf(page, "[data-results-rows] tbody tr");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 200);
  await expect.poll(() => rows.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect([await head(), await title()]).toEqual([h0, t0]);
  expect((await cards(page)).build).toEqual(b0);
  expect(await overflowOf(page, "[data-results-body]")).toBeLessThanOrEqual(0);
  expect(await pageOverflow(page.locator("[data-results-table]"))).toBe(0);
});

test("the current gear's row hides while she wears that gear", async ({ page }) => {
  await boot(page, { width: 1600, height: 900 });
  const worn = rowsNamed(page, "Current");
  await expect(worn).toHaveCount(1);
  // Only the rows beside the ranking can be hidden, and the saved gear's not.
  await expect(rowsNamed(page, "Saved").getByRole("button", { name: HIDE })).toHaveCount(0);
  await worn.getByRole("button", { name: HIDE }).hover();
  await expect(page.getByRole("tooltip")).toContainText("comes back when this champion's gear");
  await worn.getByRole("button", { name: HIDE }).click();
  await expect(worn).toHaveCount(0);
  await expect
    .poll(async () => ((await savedQueue(page))?.wornHidden as Record<string, number[]>)?.[A.id])
    .toEqual([...wornOf(A.id)].sort((a, b) => a - b));
});

test("hiding the row of the gear saved before deletes the copy", async ({ page }) => {
  await boot(page, { width: 1600, height: 900, before: true });
  const hide = beforeRows(page).getByRole("button", { name: HIDE });
  await hide.hover();
  await expect(page.getByRole("tooltip")).toContainText("The gear saved before is let go.");
  await hide.click();
  await expect(beforeRows(page)).toHaveCount(0);
  await expect.poll(async () => (await savedQueue(page))?.savedBefore).toEqual([]);
});

test("the gear saved before survives a re-run and goes with its entry", async ({ page }) => {
  await boot(page, { width: 1600, height: 900, before: true });
  await expect(beforeRows(page)).toHaveCount(1);
  const queue = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Run queue", { exact: true }) })
    .first();
  await queue.getByRole("button", { name: "Run again from here" }).first().click();
  await expect
    .poll(async () => {
      const q = await savedQueue(page);
      const entries = (q?.entries ?? []) as { state: string }[];
      return [entries[0]?.state !== "done", (q?.savedBefore as unknown[] | undefined)?.length];
    })
    .toEqual([true, 1]);
  await expect(beforeRows(page)).toHaveCount(1);
  await queue.getByRole("button", { name: "Remove", exact: true }).first().click();
  await expect.poll(async () => (await savedQueue(page))?.savedBefore).toEqual([]);
  await expect(beforeRows(page)).toHaveCount(0);
});

test("a run's own gear from its start no longer makes a row", async ({ page }) => {
  await boot(page, { width: 1600, height: 900, legacy: true });
  await expect(rowsNamed(page, "Saved")).toHaveCount(1);
  await expect(beforeRows(page)).toHaveCount(0);
});

/** Every column header's left edge and width, from the bookmark column's. */
const headerCols = (page: Page) =>
  page.locator("[data-results-rows] thead tr").evaluate((tr) => {
    const cells = [...tr.children].map((c) => c.getBoundingClientRect());
    const x0 = cells[0]!.left;
    return cells.map((r) => [Math.round((r.left - x0) * 10) / 10, Math.round(r.width * 10) / 10]);
  });

// The two champions' builds differ in their sets and in their changes'
// widths ("-14,086" against "+6,762"): neither moves a column.
for (const [width, height] of [
  [958, 1002],
  [1095, 1155],
  [1920, 1080],
] as const)
  test(`switching champions keeps every column where it was (${width}x${height})`, async ({
    page,
  }) => {
    await boot(page, { width, height });
    const a = await headerCols(page);
    await pick(page, B);
    expect(await headerCols(page)).toEqual(a);
  });

for (const [width, height] of [
  [958, 1002],
  [1095, 1155],
  [700, 1002],
] as const)
  test(`the pieces field stays 3×3 and scrolls sideways when it does not fit (${width}x${height})`, async ({
    page,
  }) => {
    await boot(page, { width, height });
    expect(await columnsOf(page)).toBe(3);
    const field = page.locator("[data-pieces-field]");
    const fits = await field.evaluate((el) => {
      const grid = el.firstElementChild!;
      const r = [...grid.children].map((c) => c.getBoundingClientRect());
      return (
        Math.max(...r.map((b) => b.right)) - Math.min(...r.map((b) => b.left)) <= el.clientWidth + 1
      );
    });
    expect(await fieldScrolls(page)).toBe(!fits);
    // Scrolled to its end, the third column is in view; the buttons stay
    // right of the field, and nothing else scrolls sideways.
    await field.evaluate((el) => (el.scrollLeft = el.scrollWidth));
    const box = await boxOf(page, "[data-pieces-field]");
    const last = await boxOf(page, "[data-pieces-field] > * > :nth-child(3)");
    expect(last.x + last.width).toBeLessThanOrEqual(box.x + box.width + 1);
    const buttons = await boxOf(page, "[data-build-buttons]");
    expect(buttons.x).toBeGreaterThanOrEqual(box.x + box.width - 1);
    expect(
      await page.locator("[data-results-body]").evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(0);
    // `RESULTS_SHOTS=1`: the picture, scrolled back to the field's start
    // (`optimizer-results-layout.spec.ts` keeps the others).
    if (process.env.RESULTS_SHOTS === "1") {
      await field.evaluate((el) => (el.scrollLeft = 0));
      await page.mouse.move(0, 0);
      await page.screenshot({
        path: `${process.env.RESULTS_SHOTS_DIR ?? "test-results/results-layout"}/results-field-${process.env.RESULTS_SHOTS_TAG ?? "now"}-${width}x${height}.png`,
      });
    }
  });
