/**
 * A LONG FIGHT ON THE BATTLE PAGE stays cheap per turn.
 *
 * A Hydra runs to about 2000 turns. With every row of the Turns card in the
 * page, each landed turn re-laid the whole list out and the page's main
 * thread was blocked for seconds per turn late in the fight — a run then took
 * far longer than its estimate. The list draws only the rows near its view
 * (`MoveList`), so what a turn costs no longer grows with the fight.
 *
 * Two checks: the rows in the page stay a window, not the fight (a count, so
 * it cannot flake), and the main thread's long tasks while turns land stay
 * under a budget a whole-list render could never meet.
 * `PERF=1` prints the figures.
 */
import { expect, test } from "./fixtures";
import { openPage } from "./nav";
import { advancesPerCall, growsPerCall, mockTauri } from "./tauri-mock";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";

const TURNS = 2000;
/** Rows already recorded when the page opens: the fight is late. */
const LATE = TURNS - 40;

function unit(id: number, typeId: number, name: string, ownerId: number) {
  return {
    slot: id,
    id,
    name,
    short_name: name,
    type_id: typeId,
    level: 60,
    grade: 6,
    ascension: 0,
    owner_id: ownerId,
    hp: 10_000,
    damage_taken: 0,
    turn_meter: 0,
    stats: { Health: 10_000, Speed: 200 },
    base_stats: {},
    skills: [],
    status: [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

const ALLIES = [
  [1, 8730, "Senna Amberheart"],
  [2, 8250, "Lady Mikage"],
  [3, 4270, "Mountain King"],
] as const;

const HISTORY = Array.from({ length: TURNS }, (_, i) => {
  const ours = i % 4 !== 3;
  const [id, typeId, name] = ours ? ALLIES[i % 3] : [9, 5000, "Hydra"];
  return {
    index: i,
    exact: true,
    turn: i + 1,
    round: 1,
    actorTypeId: typeId,
    actorName: name,
    actorIsPlayer: ours,
    actorId: id,
    actorOwnerId: ours ? 0 : 1,
    actorTurn: Math.floor(i / 4) + 1,
    skillTypeId: typeId * 10 + 1,
    actorKit: [[typeId * 10 + 1, "Strike"]],
    targetName: ours ? "Hydra" : "Senna Amberheart",
    targetTypeId: ours ? 5000 : 8730,
    skipped: false,
    deltas: [],
    credits: [],
    applied: [],
    expired: [],
    deaths: [],
  };
});

const TIMELINE = HISTORY.map((h) => ({
  index: h.index,
  turn: h.turn,
  tick: h.index,
  round: 1,
  unix_ms: 1,
}));

const BATTLE = {
  in_battle: true,
  current_round: 1,
  current_turn: 1,
  active_hero_id: 1,
  active_hero_owner_id: 0,
  teams: [
    {
      index: 0,
      is_player: true,
      units: ALLIES.map(([id, typeId, name]) => unit(id, typeId, name, 0)),
    },
    { index: 1, is_player: false, units: [unit(9, 5000, "Hydra", 1)] },
  ],
};

/** The most rows a window may hold: a tall screen's worth and the overscan. */
const WINDOW_MAX = 200;
/** The longest the main thread may be blocked by one turn landing. A whole
 *  2000-row list took seconds; a window takes tens of milliseconds. */
const TASK_BUDGET_MS = 400;

test("a 2000-turn fight: a window of rows, and a turn costs no more than early on", async ({
  page,
}) => {
  // A whole-list render takes seconds a turn: let it show as a figure, not a timeout.
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await mockTauri(page, {
    overrides: {
      // A turn lands per poll, the way a fight under way moves.
      battle_state: advancesPerCall(
        TIMELINE.slice(LATE).map((t) => ({ ...BATTLE, current_turn: t.turn })),
      ),
      recorder_fights: [
        {
          index: 0,
          started_ms: 1,
          turns: TURNS,
          moves: TURNS,
          opponent: "Hydra",
          stage_id: 0,
          result: [],
          team_id: null,
          decisions: {},
          won: null,
        },
      ],
      recorder_timeline: growsPerCall("battle_state", TIMELINE, 1, LATE),
      recorder_history: growsPerCall("battle_state", HISTORY, 1, LATE),
      recorder_snapshot: BATTLE,
      recorder_board: BATTLE,
      battle_trials: [],
      damage_estimates: [],
      shadow_estimates: [],
    },
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __longTasks: number[] };
    w.__longTasks = [];
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.__longTasks.push(e.duration);
    }).observe({ type: "longtask", buffered: true });
  });
  await page.goto("/");
  const opened = Date.now();
  await openPage(page, "Battle");
  // The newest turns are in view: the list follows the fight.
  await expect(page.locator(`[data-move="${LATE + 2}"]`)).toBeVisible();
  const firstShown = Date.now() - opened;
  // Turns land: the long tasks from here on are what a turn costs.
  const opening = await page.evaluate(() => {
    const w = window as unknown as { __longTasks: number[] };
    const was = w.__longTasks;
    w.__longTasks = [];
    return was;
  });
  if (process.env.PERF)
    console.log(`PERF| opening long tasks ${opening.map(Math.round).join(", ")}`);
  await expect(page.locator(`[data-move="${LATE + 7}"]`)).toBeVisible({
    timeout: PLAYWRIGHT_TIMEOUTS.testLong,
  });
  const tasks = await page.evaluate(
    () => (window as unknown as { __longTasks: number[] }).__longTasks,
  );
  const rows = await page.locator("[data-move]").count();
  const worst = Math.max(0, ...tasks);
  if (process.env.PERF)
    console.log(
      `PERF| first shown ${firstShown} ms | rows in page ${rows} | long tasks while 5 turns landed: ${tasks.length}, worst ${Math.round(worst)} ms, total ${Math.round(tasks.reduce((a, b) => a + b, 0))} ms`,
    );
  expect(rows, "rows in the page").toBeLessThanOrEqual(WINDOW_MAX);
  expect(worst, `long tasks: ${tasks.map(Math.round).join(", ")}`).toBeLessThan(TASK_BUDGET_MS);

  // THE KEYS STILL WALK THE WHOLE FIGHT: a row far outside the window is
  // drawn, kept in view and marked when the keys land on it.
  await page.locator(`[data-move="${LATE + 2}"]`).click();
  await expect(page.getByRole("group", { name: "Turns (arrow keys)" })).toBeFocused();
  const cursor = page.locator('[data-cursor="true"]');
  await page.keyboard.press("Home");
  await expect(cursor).toHaveAttribute("data-move", "0");
  await expect(cursor).toBeInViewport();
  await page.keyboard.press("ArrowDown");
  await expect(cursor).toHaveAttribute("data-move", "1");
  await expect(cursor).toBeInViewport();
  // Scrolled back down by hand, the rows there are drawn again.
  await page.locator(`[data-move="1"]`).hover();
  await page.mouse.wheel(0, 100_000);
  await expect(page.locator(`[data-move="${LATE}"]`)).toBeInViewport();
  expect(await page.locator("[data-move]").count()).toBeLessThanOrEqual(WINDOW_MAX);
});
