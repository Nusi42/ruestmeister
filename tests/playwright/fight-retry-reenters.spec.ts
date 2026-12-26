/**
 * An at-end `retry` RE-ENTERS the place; it does not merely loop.
 *
 * The aim's at-end lane could always decide "retry", and the run would go
 * round its loop again — but the loop reopens the place, and when a fight ends
 * the RESULT SCREEN is still up. Navigation happens behind that dialog, so the
 * next attempt landed under the previous fight's finish screen and sat waiting
 * for a champion picker that never came: the lane looked inert (BACKLOG
 * B2b a).
 *
 * `restart_place` is what actually re-enters — it closes the finish dialog and
 * drives region → stage → start — and nothing in the app reached it. This is
 * the guard that it does.
 */
import { expect, test } from "./fixtures";
import {
  afterCalls,
  fails,
  heroRow,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";

// The app's own windows are waited out on the page clock, not slept through.
test.use({ pageClock: true });

const SENNA = 8730;
const BALAR = 8640;
const SENNA_ID = 70;
const BALAR_ID = 71;

function unit(id: number, typeId: number, name: string, ownerId: number, dead: boolean) {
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
    hp: dead ? 0 : 9_000,
    damage_taken: 0,
    turn_meter: 0,
    stats: { Health: 10_000 },
    base_stats: {},
    skills: [],
    // Death is a STATUS FLAG (SSOT battle.heroState.deadFlag), never hp 0:
    // `isDead` reads the flag, so a 0-hp unit with no flag is still standing
    // and the fight reads as unfinished.
    status: dead ? ["IsDead"] : [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

/** The fight is over and LOST: our side is down, the enemy is standing. */
const FINISHED_LOST = {
  in_battle: false,
  current_round: 3,
  current_turn: 9,
  active_hero_id: 0,
  active_hero_owner_id: 0,
  teams: [
    {
      index: 0,
      is_player: true,
      units: [
        unit(1, SENNA, "Senna Amberheart", 0, true),
        unit(2, BALAR, "Balar the Lost", 0, true),
      ],
    },
    { index: 1, is_player: false, units: [unit(9, 5000, "Chimera", 1, false)] },
  ],
};

/** Retry whenever the fight was lost — the rule this whole path exists for. */
const RETRY_ON_LOSS = {
  during: [],
  atEnd: [
    {
      id: "e1",
      cond: {
        t: "group",
        id: "g1",
        op: "and",
        terms: [
          {
            t: "cond",
            id: "c1",
            subject: { s: "battle" },
            // outcome == 0 is a LOSS (1 is a win).
            metric: { m: "outcome" },
            cmp: "eq",
            value: { v: "lit", n: 0 },
          },
        ],
      },
      action: { a: "retry" },
    },
  ],
  retry: { max: 2, then: "accept" },
};

function store(rules: Record<string, unknown>) {
  return {
    store_get: storeWithTeams(
      {
        t1: teamOf([SENNA_ID, BALAR_ID], {
          name: "Chimera Balar",
          battle: {
            // A DUNGEON place: the one shape `restart_place` can re-enter.
            place: { t: "dungeon", region: "dragon", stage: 6, stageId: 2199001 },
            battleGoal: rules,
          },
        }),
      },
      {
        champions: [
          { id: SENNA_ID, typeId: SENNA, name: "Senna Amberheart" },
          { id: BALAR_ID, typeId: BALAR, name: "Balar the Lost" },
        ],
      },
    ),
    hero_search: [
      heroRow(SENNA, "Senna Amberheart", "Sacred Order", "spirit", "legendary"),
      heroRow(BALAR, "Balar the Lost", "Knight Revenant", "void", "legendary"),
    ],
    battle_state: FINISHED_LOST,
    // The recorder saw the fight end, which is what the at-end lane reads.
    recorder_fights: [{ index: 0, started_ms: 1, turns: 1, opponent: "Chimera" }],
    recorder_snapshot: FINISHED_LOST,
    recorder_board: FINISHED_LOST,
    // The fight RUNS and then ENDS: the runner only reports "battleOver" once
    // it has seen the HUD and then seen it go, which is the state an at-end
    // lane is defined against. A HUD that never opens reads as "never started"
    // and the lane is skipped entirely.
    battle_hud_input: afterCalls(
      2,
      { open: true, waiting: false, auto: false },
      { open: false, waiting: false, auto: false },
    ),
  };
}

async function play(page: Parameters<typeof readInvokeLog>[0]) {
  // Wide enough for the Run and Record cards beside the board.
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByTestId("play-press").click();
  // Play stays on Teams; the Record card is the Battle page's.
  await page.getByRole("button", { name: "Battle" }).click();
}

test("a lost fight the aim says to retry re-enters the place", async ({ page }) => {
  await mockTauri(page, { overrides: store(RETRY_ON_LOSS) });
  await play(page);

  await page.clock.runFor(8_000);

  // It re-enters the team's OWN place — a retry that reopened something else
  // would spend keys on the wrong fight.
  const call = (await readInvokeLog(page)).find((c) => c.command === "restart_place");
  expect(call?.args?.fight).toMatchObject({ t: "dungeon", region: "dragon", stage: 6 });

  // A RETRY IS NOT A BATTLE, so the Record card counts the tries — as
  // numbers under glyphs, what each counts said in its hover and nowhere on
  // the card (no sentences, no log).
  await expect(page.getByText("Tries", { exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: /^Tries so far: [2-9]/ })).toBeVisible();
  await expect(page.getByRole("img", { name: /^Played out: [1-9]/ })).toBeVisible();
  await expect(page.getByRole("img", { name: "Given up early: 0" })).toBeVisible();
  await expect(page.getByText(/Played out, retried/)).toHaveCount(0);
  // Each try's battle goal is its marks only: nothing
  // gave these up early, so the row's goal cell is the retry glyph and the
  // goal rule's number — and its hover card names the rule, its lane and
  // what it did.
  const goal = page.getByTestId("last-tries").locator("tbody tr").first().locator("td").last();
  await expect(goal).toHaveText("1");
  // The try was played to its end without a move of ours (the HUD never
  // waited), as the game's Auto plays: its turn is the battle's, not a dash.
  const turn = page.getByTestId("last-tries").locator("tbody tr").first().locator("td").nth(3);
  await expect(turn).toHaveText("1");
  await goal.getByText("1", { exact: true }).hover();
  await expect(page.getByText("Goal rule 1", { exact: true })).toBeVisible();
  await expect(page.getByText("On the result screen", { exact: true })).toBeVisible();
});

test("with no retries the lost fight is left alone", async ({ page }) => {
  await mockTauri(page, {
    overrides: store({ during: [], atEnd: [], retry: { max: 0, then: "accept" } }),
  });
  await play(page);

  // Give the run the same room the retry case needed, then assert it did NOT
  // re-enter: a retry past "at most 0" would spend what the user never
  // allowed, so this must be an explicit check rather than an absence of one.
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "test_battle"), {
      timeout: 20_000,
    })
    .toBe(true);
  await page.clock.runFor(2_000);
  const log = await readInvokeLog(page);
  expect(log.filter((c) => c.command === "restart_place")).toHaveLength(0);
});

test("retry at most 1 time retries once", async ({ page }) => {
  await mockTauri(page, {
    overrides: store({ ...RETRY_ON_LOSS, retry: { max: 1, then: "stopQueue" } }),
  });
  await play(page);
  // "At most 1" is one retry — it used to be read as one TRY, so no retry.
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "restart_place"), {
      timeout: 20_000,
    })
    .toBe(true);
});

test("a give-up with no goal is not accepted while retries are left", async ({ page }) => {
  await mockTauri(page, {
    overrides: store({
      during: [],
      atEnd: [],
      retry: { max: null, then: "accept" },
    }),
  });
  await play(page);
  // No at-end rule: the goal is a win, the loss is missed, and it is retried.
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "restart_place"), {
      timeout: 20_000,
    })
    .toBe(true);
  expect((await readInvokeLog(page)).some((c) => c.command === "accept_result")).toBe(false);
});

test("a paused run presses nothing at the result screen", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...store({ during: [], atEnd: [], retry: { max: 0, then: "accept" } }),
      // The game plays a while, so Pause lands before the result.
      battle_hud_input: afterCalls(
        8,
        { open: true, waiting: false, auto: true },
        { open: false, waiting: false, auto: false },
      ),
    },
  });
  await play(page);
  await page.getByRole("button", { name: "Pause" }).click();
  await page.clock.runFor(8_000);
  const log = await readInvokeLog(page);
  expect(log.some((c) => c.command === "accept_result" || c.command === "restart_place")).toBe(
    false,
  );
  // Resumed, the battle's own verdict is carried out.
  await page.getByRole("button", { name: "Resume" }).click();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "accept_result"), {
      timeout: 20_000,
    })
    .toBe(true);
});

test("a restart met by a silent bridge is waited out, not the end of the run", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...store(RETRY_ON_LOSS),
      // The game freezes while the fight loads: the press hears nothing.
      restart_place: afterCalls(1, fails('{"key":"backend.bridgeUnreachable"}'), {
        started: true,
        detail: { key: "backend.restartFromResult" },
      }),
    },
  });
  await play(page);
  // The fight is on screen once the bridge answers again: that press went
  // through, so it is not pressed twice, and the run goes on.
  await page.clock.runFor(10_000);
  const log = await readInvokeLog(page);
  expect(log.filter((c) => c.command === "restart_place")).toHaveLength(1);
  // The run went on: the Record card counts a second try.
  await expect(page.getByRole("img", { name: /^Tries so far: [2-9]/ })).toBeVisible();
});
