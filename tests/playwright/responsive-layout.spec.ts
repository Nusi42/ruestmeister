/**
 * THE RESPONSIVE LAYOUT (`src/responsive.tsx`, `docs/ui-rules.md`) on the
 * made-up demo account (`demo-account.ts`): one test a rule, each at the
 * window width the rule is about.
 *
 * - Arena stats' Chances shows the list a playing arena step reads, and
 *   Today's head says what the run does.
 * - A wide table scrolls sideways under its pinned first column.
 * - A phone's scrolled table still shows its rows once the window is wide.
 * - A phone's stage picker goes on to the place the game shows.
 * - A toolbar's ⋯ ends its row, after the main press.
 * - A narrow window's full-screen champion card shows her model too.
 * - A phone keeps the Battle page's Run bar in sight.
 * - A phone's Matchups row marks a champion left out of the win chance.
 * - The icon rail's Chat is an icon like every other entry.
 * - A packed table's rule runs on past its columns in the cells' colour.
 * - The Routine log's battle rows carry no rule, as its step lines do not.
 * - The Teams screen's reserves stand in one even grid of roster cells.
 */
import { expect, test, type Locator, type Page } from "./fixtures";
import {
  byArg,
  defaultConfigForTest,
  DEFAULT_RESPONSES,
  emitTauriEvent,
  fails,
  mockTauri,
  readInvokeLog,
  slow,
} from "./tauri-mock";
import { openViewTab } from "./nav";
import { openEnemyPicker } from "./stage-picker";
import { AGENT_CALL_EVENT } from "../../src/appEvents";
import { BACKEND_MSG } from "../../src/appMessages";
import {
  DEMO_ACCOUNT_ID,
  DEMO_ACCOUNT_VIEW,
  DEMO_CHAMPIONS,
  DEMO_GEAR,
  demoArenaBoard,
  demoArenaLog,
  demoClock,
  demoArenaSavedTeams,
  demoBattle,
  demoBoard,
  demoGameHeroSearch,
  demoHeroStats,
  demoKits,
  demoLegLog,
  demoRoutines,
  demoStore,
  demoTeams,
} from "./demo-account";

const PHONE = { width: 412, height: 915 };
/** Under 1280 px the sidebar is the icon rail. */
const RAIL = { width: 1000, height: 900 };

async function boot(page: Page, mocks: Record<string, unknown> = {}) {
  const sync = DEFAULT_RESPONSES.store_sync as Record<string, unknown>;
  const now = await demoClock(page);
  await mockTauri(page, {
    overrides: {
      get_config: defaultConfigForTest(),
      store_get: { ...demoStore(), teams: demoTeams() },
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
      resource_ids: demoBoard().resources,
      champion_model: fails(JSON.stringify({ key: BACKEND_MSG.MODEL_NOT_HERE })),
      arena_saved_teams: demoArenaSavedTeams(),
      store_load_family: byArg("family", {
        arenaLog: demoArenaLog(now),
        routines: demoRoutines(),
        legLog: demoLegLog(now),
      }),
      ...mocks,
    },
  });
  await page.goto("/");
  await expect(page.getByRole("navigation")).toBeAttached();
}

/** Opens a page by its nav label; on a phone the bottom bar keeps four
 *  pages and the rest wait under its More. */
async function openNav(page: Page, name: string) {
  const nav = page.getByRole("navigation").getByRole("button", { name, exact: true });
  if (!(await nav.count())) {
    await page.getByRole("navigation").getByRole("button", { name: "More" }).click();
    await page.getByRole("presentation").getByRole("button", { name, exact: true }).click();
    return;
  }
  await nav.click();
}

/** Whether `more` is the last control of its row: no button right of it
 *  on its line. */
const endsItsRow = (more: Locator) =>
  more.evaluate((b) => {
    const r = b.getBoundingClientRect();
    const mid = (r.top + r.bottom) / 2;
    return ![...document.querySelectorAll("button")].some((o) => {
      if (o === b) return false;
      const q = o.getBoundingClientRect();
      return q.width > 0 && q.top < mid && q.bottom > mid && q.left >= r.right - 1;
    });
  });

test("a playing arena step: Today says what it does, Chances shows its list", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  const listAt = Date.now() - 20 * 60_000;
  // Every enemy already beaten: the step reads its list and waits there.
  await boot(page, {
    place_gate: { open: true, level: null },
    background_state: { active: false },
    arena_free_refresh: { refreshedMs: listAt, secs: 2292 },
    arena_board: demoArenaBoard(true, listAt),
    arena_open_enemy: slow(null, 600_000),
  });
  await openNav(page, "Routine");
  const step = page.locator("[data-page-body]").getByText("Classic Arena", { exact: true });
  await step.first().click({ button: "right" });
  await page.getByRole("menuitem", { name: /Play only this step/ }).click();

  await expect(page.getByTestId("run-now")).toContainText(/Waiting for the free new list/);

  await openNav(page, "Arena stats");
  await page.getByRole("tab", { name: "Classic", exact: true }).click();
  await openViewTab(page, "Chances");
  await expect(page.getByText("The list the routine plays now")).toBeVisible();
  const board = demoArenaBoard(true, listAt);
  await expect(page.getByText(board.enemies[0]!.name, { exact: true }).first()).toBeVisible();

  // The agent's way in: arena.chances reads the same list, and open=true
  // brings the tab back on a page that already shows another.
  await openViewTab(page, "Record");
  await expect(page.getByText("The list the routine plays now")).toBeHidden();
  await emitTauriEvent(page, AGENT_CALL_EVENT, {
    id: 1,
    method: "tools/call",
    params: {
      name: "ruestmeister.call",
      arguments: { name: "arena.chances", args: { kind: "classic", open: true } },
    },
    elicit: false,
  });
  await expect(page.getByText("The list the routine plays now")).toBeVisible();
  const reply = async () =>
    JSON.stringify((await readInvokeLog(page)).find((c) => c.command === "agent_reply")?.args);
  await expect.poll(reply).toContain('\\"source\\":\\"live\\"');
  expect(await reply()).toContain(board.enemies[0]!.name);
});

test("a wide table scrolls sideways under its pinned first column", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await boot(page);
  await openNav(page, "Champions");
  const first = page.locator("tbody tr").first().locator("td").first();
  await expect(first).toBeVisible();
  const scrolled = await first.evaluate((td) => {
    let box = td.parentElement;
    while (box && !/auto|scroll/.test(getComputedStyle(box).overflowX)) box = box.parentElement;
    const second = td.nextElementSibling!;
    const before = [td.getBoundingClientRect().left, second.getBoundingClientRect().left];
    box!.scrollLeft = 200;
    return {
      moved: box!.scrollLeft,
      first: td.getBoundingClientRect().left - before[0]!,
      second: second.getBoundingClientRect().left - before[1]!,
    };
  });
  // The rest moved under it; the first column stayed where it was.
  expect(scrolled.moved).toBeGreaterThan(0);
  expect(scrolled.second).toBeLessThan(0);
  expect(Math.abs(scrolled.first)).toBeLessThan(1);
  await expect(page.locator("table[data-scrolled]")).toHaveCount(1);
});

test("a scrolled table keeps its head and rows when the window widens", async ({ page }) => {
  await page.setViewportSize({ width: 690, height: 500 });
  await boot(page);
  await openNav(page, "Champions");
  const head = page.locator("thead").first();
  await expect(page.locator("tbody tr").first()).toBeVisible();
  // The page scrolls here, and its scroll moves the head down.
  await page.locator("tbody tr").first().hover();
  await page.mouse.wheel(0, 700);
  await expect.poll(() => head.evaluate((h) => h.style.transform)).toContain("translateY");
  await page.setViewportSize({ width: 1600, height: 500 });
  await expect.poll(() => head.evaluate((h) => h.style.transform)).toBe("");
  // A drawn row stands right under the head, at the offset the list kept.
  await expect
    .poll(() =>
      head.evaluate((h) => {
        const { left, bottom } = h.querySelector("th")!.getBoundingClientRect();
        return document.elementFromPoint(left + 40, bottom + 40)?.closest("tbody tr td") != null;
      }),
    )
    .toBe(true);
});

test("a phone's stage picker opens the place the game shows", async ({ page }) => {
  await page.setViewportSize({ width: 690, height: 1000 });
  await boot(page, { picker_stage: 5092021 });
  await openNav(page, "Optimizer");
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  const dialog = await openEnemyPicker(page);
  const back = dialog.getByRole("button", { name: "All places" });
  await expect(back).toHaveCount(0);
  await dialog.getByRole("button", { name: "Show the game's stage" }).click();
  await expect(back).toBeVisible();
});

test("the routine's ⋯ ends its toolbar, after Play", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await boot(page);
  await openNav(page, "Routine");
  const play = page.getByRole("button", { name: "Play", exact: true });
  await expect(play).toBeVisible();
  const toolbar = page.locator("[data-page-body]");
  const more = toolbar.getByRole("button", { name: "More", exact: true }).first();
  const [p, m] = [(await play.boundingBox())!, (await more.boundingBox())!];
  expect(m.x).toBeGreaterThanOrEqual(p.x + p.width);
  expect(await endsItsRow(more)).toBe(true);
});

test("a narrow window's full-screen champion card shows her model too", async ({ page }) => {
  await page.setViewportSize({ width: 690, height: 1000 });
  await boot(page);
  await openNav(page, "Champions");
  await page.locator("tbody td", { hasText: "Gnut" }).first().click();
  const sheet = page.locator(".MuiDrawer-paper");
  await expect(sheet).toBeVisible();
  await expect(
    sheet.getByText("Drag to turn, Shift-drag to move. Scroll to zoom.", { exact: true }),
  ).toBeVisible();
});

test("a phone keeps the Battle page's Run bar in sight", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await boot(page, demoBattle());
  await openNav(page, "Battle");
  // The demo's battle is played by hand: the bar names the team and stops it.
  await expect(page.getByRole("button", { name: "Pick a team" })).toBeInViewport();
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeInViewport();
});

test("a phone's Matchups row marks a champion left out of the win chance", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await boot(page);
  await openNav(page, "Arena stats");
  await openViewTab(page, "Matchups");
  // The word has no room in a phone's pinned cell: the leave-out glyph, lit
  // and pressed, as on a wide window.
  await expect(
    page.getByRole("button", { name: "Leave out of win chance", pressed: true }),
  ).toBeVisible();
});

test("the header's pills keep their words while they fit, whatever the window", async ({
  page,
}) => {
  // The icon rail's width: room for the words beside a short title.
  await page.setViewportSize(RAIL);
  await boot(page);
  const optimizer = page.getByRole("button", { name: "Optimizer run" });
  await expect(optimizer).toHaveText("Optimizer");
  const header = page.locator("[data-view]").locator("..");
  // Narrower: the words would push the bar wide, so the pills drop them and
  // nothing spills.
  await page.setViewportSize({ width: 700, height: 900 });
  await expect(optimizer).toHaveText("");
  expect(await header.evaluate((h) => h.scrollWidth - h.clientWidth)).toBeLessThanOrEqual(0);
  // Wide again: the words come back.
  await page.setViewportSize(RAIL);
  await expect(optimizer).toHaveText("Optimizer");
});

test("the icon rail's Chat is an icon like every other entry", async ({ page }) => {
  await page.setViewportSize(RAIL);
  const config = defaultConfigForTest();
  await boot(page, { get_config: { ...config, agent: { ...config.agent, ai_chat: true } } });
  const nav = page.getByRole("navigation");
  const chat = nav.getByRole("button", { name: "Chat", exact: true });
  await expect(chat).toBeVisible();
  // Every rail entry, Chat included, shows its icon alone, its name in the hover.
  for (const entry of await nav.getByRole("button").all()) expect(await entry.innerText()).toBe("");
  // So the rail never scrolls sideways.
  expect(await nav.evaluate((n) => n.scrollWidth - n.clientWidth)).toBeLessThanOrEqual(0);
  await chat.hover();
  await expect(page.getByRole("tooltip")).toContainText("Chat");
});

test("a packed table's rule runs on past its columns in the cells' colour", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await boot(page);
  await openNav(page, "Champions");
  const row = page.locator("tbody tr").first();
  await expect(row).toBeVisible();
  const [cell, filler] = await row.evaluate((tr) => [
    getComputedStyle(tr.cells[0]!).borderBottomColor,
    getComputedStyle(tr, "::after").borderBottomColor,
  ]);
  expect(filler).toBe(cell);
});

test("the Routine log's battle rows carry no rule, as its step lines do not", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await boot(page);
  await openNav(page, "Routine");
  const rows = page.getByTestId("leg-log").locator("[data-battle-row]");
  await expect(rows.first()).toBeVisible();
  const ruled = await rows.evaluateAll(
    (all) =>
      all
        .flatMap((r) => [r, ...r.querySelectorAll("*")])
        .filter((e) => {
          // A rule: a bottom border alone (a portrait's frame runs all round).
          const st = getComputedStyle(e);
          const has = (w: string, style: string) => style !== "none" && parseFloat(w) > 0;
          return (
            has(st.borderBottomWidth, st.borderBottomStyle) &&
            !has(st.borderTopWidth, st.borderTopStyle)
          );
        }).length,
  );
  expect(ruled).toBe(0);
});

test("the Teams screen's reserves stand in one even grid of roster cells", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const t = demoTeams();
  const cb = t.teams["demo-cb"];
  // Names of every length, a team that plays nowhere: all of them reserves.
  const order = DEMO_CHAMPIONS.slice(0, 20).map((c) => c.id);
  const teams = {
    ...t,
    order: ["demo-res", ...t.order],
    teams: {
      ...t.teams,
      "demo-res": {
        ...cb,
        name: "Reserve list",
        order,
        entries: Object.fromEntries(order.map((id) => [String(id), { savedAt: 1, gear: [] }])),
        battle: { ...cb.battle, place: null, plan: [] },
      },
    },
  };
  await boot(page, { store_get: { ...demoStore(), teams } });
  await openNav(page, "Teams");
  await page.getByRole("button", { name: /^Reserve list/ }).click();
  await expect(page.getByText("Reserves", { exact: true })).toBeVisible();
  const tiles = page.locator(".skin-drag-handle");
  await expect(tiles).toHaveCount(order.length);
  const boxes = await tiles.evaluateAll((all) => all.map((e) => e.getBoundingClientRect()));
  // One width, whatever the name; each row's tiles at one height.
  expect(new Set(boxes.map((b) => Math.round(b.width))).size).toBe(1);
  expect(new Set(boxes.map((b) => Math.round(b.height))).size).toBe(1);
  // The element, blessing and relic marks never cover the name: a name on
  // one line starts under them, one on two lines moves them onto the art.
  const cells = await tiles.evaluateAll((all) =>
    all.map((e) => {
      const row = e.querySelector("[data-badge-row]")?.getBoundingClientRect();
      const name = e.querySelector<HTMLElement>("[data-name]")!;
      const range = document.createRange();
      range.selectNodeContents(name);
      const tops = new Set(
        [...range.getClientRects()].filter((q) => q.width > 0).map((q) => Math.round(q.top)),
      );
      return {
        covered: row != null && row.bottom > name.getBoundingClientRect().top + 0.5,
        lines: tops.size,
      };
    }),
  );
  expect(cells.filter((c) => c.covered)).toEqual([]);
  expect(cells.some((c) => c.lines === 1)).toBe(true);
  expect(cells.some((c) => c.lines === 2)).toBe(true);
});

test("a page's tab band rests where it pins: it never jumps as the page scrolls", async ({
  page,
}) => {
  await boot(page);
  // Arena's band stands in a Stack, which zeroes its children's margins:
  // the band rested a padding lower than its pin, and the strip jumped up
  // as the page began to scroll.
  // Each page by a tab of its own: the first tab on screen right after the
  // click can still be the last page's.
  for (const [nav, tab] of [
    ["Arena stats", "Classic"],
    ["Farm", "Farm"],
    ["Settings", "App"],
  ] as const) {
    await page.getByRole("button", { name: nav, exact: true }).click();
    const band = page.getByRole("tab", { name: tab, exact: true });
    await expect(band).toBeVisible();
    const pull = await band.evaluate((el) => {
      let b: HTMLElement | null = el;
      while (b && getComputedStyle(b).position !== "sticky") b = b.parentElement;
      const s = getComputedStyle(b!);
      return { mt: parseFloat(s.marginTop), top: parseFloat(s.top) };
    });
    expect(pull.mt, nav).toBe(pull.top);
  }
});
