/**
 * The battle screen says whether the fight was WON, and clicking a move does
 * not rebuild the screen.
 *
 * Two complaints, one screen. The verdict was simply absent: the page showed
 * the round, the damage and every move, but nothing that answered "did I win
 * this?" — and judging by eye off the last frame is the mistake that lets a
 * timed-out fight read as a win, so the badge reads the RECORDER's verdict
 * (every enemy down on the last recorded turn) and wears the SAME
 * `OutcomeMark` the past-battles list does — one fact, one spelling.
 *
 * The rebuild was a gate: the board renders on `snap`, clicking a move
 * detaches from live, and the reviewed frame is a FETCH that reads null until
 * it lands. The whole board unmounted to the "no live battle" line and
 * repainted a moment later. `useLastGood` holds the last good snapshot so the
 * geometry stands while the next one loads.
 */
import { expect, test, type Page } from "./fixtures";
import { listedRows, openPastBattles, viewPastBattle } from "./picker";
import { mockTauri } from "./tauri-mock";

const SENNA = 8730;

function unit(id: number, typeId: number, name: string, ownerId: number, hp: number) {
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
    hp,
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

/** A finished fight's board: the enemy is down, the ally is standing. */
const BOARD = {
  in_battle: true,
  current_round: 1,
  current_turn: 2,
  active_hero_id: 1,
  active_hero_owner_id: 0,
  teams: [
    { index: 0, is_player: true, units: [unit(1, SENNA, "Senna Amberheart", 0, 10_000)] },
    { index: 1, is_player: false, units: [unit(9, 5000, "Chimera", 1, 0)] },
  ],
};

const QUIET = {
  targetName: null,
  targetTypeId: 0,
  skipped: false,
  deltas: [],
  credits: [],
  applied: [],
  expired: [],
  deaths: [],
};

const HISTORY = [0, 1].map((i) => ({
  index: i,
  turn: i + 1,
  round: 1,
  actorTypeId: SENNA,
  actorName: "Senna Amberheart",
  actorIsPlayer: true,
  actorId: 1,
  actorOwnerId: 0,
  skillTypeId: 87301,
  actorKit: [[87301, "Slash"]],
  ...QUIET,
}));

const TIMELINE = HISTORY.map((h) => ({
  index: h.index,
  turn: h.turn,
  tick: h.index,
  round: h.round,
  unix_ms: 1,
}));

/** A recorded fight whose verdict the backend already decided.
 *
 *  `recorder_digests` carries the same fight as the PICKER's source: since
 *  Live means now, a finished fight is reached by
 *  choosing it, and the picker's menu is built from the digests rather than
 *  from the recorder's own list. Without one the menu reads "No battles
 *  recorded yet" while its button still names the fight. */
function recorded(won: boolean | null) {
  return {
    overrides: {
      battle_state: { ...BOARD, in_battle: false, teams: [] },
      recorder_fights: [
        { index: 0, started_ms: 1, turns: HISTORY.length, opponent: "Chimera", won },
      ],
      recorder_digests: [digest({ victory: won })],
      recorder_timeline: TIMELINE,
      recorder_snapshot: BOARD,
      recorder_board: BOARD,
      recorder_history: HISTORY,
    },
  };
}

/** Opens the Battle page on a FINISHED fight's board.
 *
 *  Live means NOW, so with no fight running it shows
 *  the staging view rather than the last fight's final frame — a finished
 *  fight is read by choosing it, and clicking one of its moves is the gesture
 *  that does so (`showTurn` detaches the view onto that fight).
 *
 *  Before that call the board simply stayed up on the finished fight, which
 *  is why these specs used to assert it straight after opening the page. */
async function openFinished(page: Page, won: boolean | null) {
  await mockTauri(page, recorded(won));
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  // THROUGH THE PICKER, because that is the only way in: with Live on the
  // staging view there is no board and no move list to click — the moves card
  // lives inside the board's own gate. (Two earlier cuts of this spec clicked
  // a move, which is the gesture that existed only in the behaviour this call
  // removed.)
  await viewPastBattle(page, "Chimera");
  await expect(page.getByText("Senna Amberheart").first()).toBeVisible();
}

test("a won fight says so", async ({ page }) => {
  await openFinished(page, true);

  await expect(page.getByRole("img", { name: "Won" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Lost" })).toHaveCount(0);
});

test("a lost fight says so", async ({ page }) => {
  await openFinished(page, false);

  await expect(page.getByRole("img", { name: "Lost" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Won" })).toHaveCount(0);
});

test("an undecided fight is never drawn as a loss", async ({ page }) => {
  await openFinished(page, null);

  // No mark at all rather than a guessed one — the archive's list does the
  // same for a digest whose outcome never resolved.
  await expect(page.getByRole("img", { name: "Lost" })).toHaveCount(0);
  await expect(page.getByRole("img", { name: "Won" })).toHaveCount(0);
});

test("with no fight running and no picker, Live shows the last fight's log, named", async ({
  page,
}) => {
  // Between fights the page shows what there is to read: with no squad on a
  // picker (the result screen, a loading screen) that is the newest recorded
  // fight's log, named beside the picker so it never reads as live.
  // A squad on the picker takes the screen instead —
  // battle-picked-squad.spec covers that side.
  await mockTauri(page, recorded(true));
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();

  await expect(page.getByRole("button", { name: "Live" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Senna Amberheart").first()).toBeVisible();
  await expect(page.locator("[data-fight-name]")).toBeVisible();
  await expect(page.getByText("No battle running.")).toHaveCount(0);
});

test("a fight still being fought is never marked lost", async ({ page }) => {
  // A LIVE fight: the board is up and the recorder's verdict for it is the
  // board fallback, which reads a loss because the enemy is still standing.
  // Detaching the view (clicking a move) must not turn that into a red cross.
  await mockTauri(page, {
    overrides: {
      battle_state: BOARD,
      recorder_fights: [
        { index: 0, started_ms: 1, turns: HISTORY.length, opponent: "Chimera", won: false },
      ],
      recorder_timeline: TIMELINE,
      recorder_snapshot: BOARD,
      recorder_board: BOARD,
      recorder_history: HISTORY,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  // A live battle has no verdict yet: no mark at all.
  await expect(page.locator("[data-fight-name]")).toBeVisible();
  await expect(page.getByRole("img", { name: "Lost" })).toHaveCount(0);

  await page.getByText("A1", { exact: true }).first().click();
  await expect(page.getByRole("img", { name: "Lost" })).toHaveCount(0);
});

test("stepping between moves keeps the board up instead of rebuilding the screen", async ({
  page,
}) => {
  await openFinished(page, true);

  const board = page.getByText("Senna Amberheart").first();
  await expect(board).toBeVisible();

  // Click a SECOND move: the board must STAY. Before `useLastGood` the
  // reviewed snapshot read null for a frame and this collapsed to the
  // no-fight line.
  await page.getByText("A1", { exact: true }).last().click();
  await expect(board).toBeVisible();
  await expect(page.getByText("No battle running.")).toHaveCount(0);
});

/** One archived fight, as the picker's own source sees it. Declared as a
 *  `function` so `recorded()` above can call it — hoisting is what lets the
 *  fixture and the picker's source stay next to the tests that read them. */
const NOW = Date.now();

function digest(over: Record<string, unknown>) {
  return {
    key: "k",
    startedMs: NOW,
    turns: HISTORY.length,
    stageId: 0,
    engineVersion: 11700,
    allies: ["Senna Amberheart"],
    allyTypeIds: [SENNA],
    enemies: ["Chimera"],
    enemyTypeIds: [5000],
    hasBoss: false,
    skillsCast: [],
    effectsSeen: [],
    victory: false,
    ...over,
  };
}

test("the fight picker is the past-battles list, not a list of its own", async ({ page }) => {
  // It used to be a select whose options read "#1 · Chimera · 2t · 1:00:00 AM"
  // — a raw index, a hand-rolled turn count and a hand-formatted clock — over
  // the RECORDER's ten-fight memory window alone, so yesterday's battle was in
  // the archive dialog and missing from the picker whose whole job is choosing
  // one. Now it is the same digest row the archive
  // draws, over memory ∪ archive, filed under day headings.
  await mockTauri(page, {
    overrides: {
      battle_state: { ...BOARD, in_battle: false, teams: [] },
      recorder_fights: [
        { index: 0, started_ms: 1, turns: HISTORY.length, opponent: "Chimera", won: false },
      ],
      // Memory holds the recent one; the archive holds the older one that the
      // recorder's own window has already dropped.
      recorder_digests: [digest({})],
      fight_archive_list: [
        digest({
          key: "old",
          // A minute earlier, so both land under the same day heading and the
          // ordering is still newest-first.
          startedMs: NOW - 60_000,
          enemies: ["Hellrazor"],
          // A DIFFERENT opponent, by id as well as by name: with no stage
          // recorded the enemies are what tells two fights apart, so a row
          // per fight needs them to actually differ.
          enemyTypeIds: [22066],
          hasBoss: true,
          victory: true,
        }),
      ],
      recorder_timeline: TIMELINE,
      recorder_snapshot: BOARD,
      recorder_board: BOARD,
      recorder_history: HISTORY,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();

  // Following live with nothing running and no squad on a picker, the
  // newest fight's log is up — and NAMED, so it never reads as live.
  await expect(page.locator("[data-fight-name]")).toBeVisible();

  const menu = await openPastBattles(page);
  // The ARCHIVED fight is offered too — the whole point: it is not in the
  // recorder's memory window, and the old picker could not show it at all.
  // Both are drawn by their OPPONENTS' portraits under the place
  // — these captures recorded no stage, so the names are on the
  // faces rather than in the rows' titles.
  await expect(menu.getByRole("img", { name: "Hellrazor" })).toBeVisible();
  await expect(menu.getByRole("img", { name: "Chimera" })).toBeVisible();
  // Filed under a day heading, the way the past-battles list files its rows.
  await expect(menu.getByText("Today")).toBeVisible();
  // And the boss it was fought against is a mark, not a word in a label.
  await expect(menu.getByRole("img", { name: "Boss" })).toHaveCount(1);

  // Picking one names it beside the button — by who was fought, never by
  // an index.
  await menu
    .getByRole("menuitem")
    .filter({ has: page.getByRole("img", { name: "Chimera" }) })
    .click();
  await expect(page.locator("[data-fight-name]")).toContainText("Chimera");
  await expect(page.locator("[data-fight-name]")).not.toContainText("#");
});

test("the fight picker holds the whole archive, read a page at a time", async ({ page }) => {
  // No depth and no switch: the archive arrives in
  // pages of 100 and the list draws only the rows on screen, so 120 fights
  // are all there once the second page lands.
  await mockTauri(page, {
    overrides: {
      battle_state: { ...BOARD, in_battle: false, teams: [] },
      recorder_fights: [
        { index: 0, started_ms: 1, turns: HISTORY.length, opponent: "Chimera", won: false },
      ],
      recorder_digests: [],
      // 120 DISTINGUISHABLE fights: consecutive fights a reader could not
      // tell apart fold into one row, so a fixture of identical ones would
      // measure the folding rather than the cap. These carry no stage, so
      // their opponents are what separates them.
      fight_archive_list: Array.from({ length: 120 }, (_, i) =>
        digest({ key: `f${i}`, startedMs: NOW - i * 60_000, enemyTypeIds: [5000 + i] }),
      ),
      recorder_timeline: TIMELINE,
      recorder_snapshot: BOARD,
      recorder_board: BOARD,
      recorder_history: HISTORY,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  const menu = await openPastBattles(page);

  // The list is WINDOWED, so what it holds is read off its height.
  expect(await menu.getByRole("menuitem").count()).toBeLessThan(100);
  await expect.poll(() => listedRows(menu)).toBeGreaterThan(110);
  expect(await listedRows(menu)).toBeLessThan(130);
});
