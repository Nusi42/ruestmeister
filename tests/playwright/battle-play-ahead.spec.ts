/**
 * PLAY AHEAD BY THE PLAN: with a team on screen that
 * has a plan and a way that drives, the moves that follow are played by the
 * STEPPED shadow — our side by the plan, the enemy by the game's AI — and
 * never by the one-shot roll-out, which plays ours with the game's Auto.
 */
import { expect, test } from "./fixtures";
import {
  advancesPerCall,
  afterCommand,
  DEFAULT_RESPONSES,
  heroRow,
  mockTauri,
  readInvokeLog,
  slow,
  storeWithTeams,
  teamOf,
  playedAhead,
} from "./tauri-mock";

// The app's own windows are waited out on the page clock, not slept through.
test.use({ pageClock: true });

const SENNA = 8730;
const SENNA_ID = 70;

function unit(id: number, typeId: number, name: string, player: boolean) {
  const skill = typeId * 10 + 1;
  return {
    slot: id,
    id,
    name,
    short_name: name,
    type_id: typeId,
    level: 60,
    grade: 6,
    ascension: 0,
    owner_id: player ? 0 : 1,
    hp: 10_000,
    damage_taken: 0,
    turn_count: 0,
    turn_meter: 0,
    stats: { Health: 10_000, Speed: 150 },
    base_stats: {},
    skills: [
      {
        name: "Skill 1",
        type_id: skill,
        cooldown: 0,
        max_cooldown: 0,
        level: 1,
        rank: 1,
        priority: 0,
        is_starter: true,
        disabled: false,
      },
    ],
    kit_skill_ids: [skill],
    status: [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

/** Our Lady Mikage is up against a Mountain King. The teams the specs pick
 *  field her: during a battle by hand the Run card lists only the teams
 *  fighting it. */
const BATTLE = {
  in_battle: true,
  current_round: 1,
  current_turn: 1,
  active_hero_id: 1,
  active_hero_owner_id: 0,
  teams: [
    { index: 0, is_player: true, units: [unit(1, 8250, "Lady Mikage", true)] },
    { index: 1, is_player: false, units: [unit(5, 4270, "Mountain King", false)] },
  ],
};

const ROW = {
  index: 0,
  exact: true,
  turn: 1,
  round: 1,
  actorTypeId: 8250,
  actorName: "Lady Mikage",
  actorIsPlayer: true,
  actorId: 1,
  actorOwnerId: 0,
  skillTypeId: 82501,
  actorKit: [[82501, "Skill 1"]],
  targetName: "Mountain King",
  targetTypeId: 4270,
  skipped: false,
  deltas: [],
  credits: [],
  applied: [],
  expired: [],
  deaths: [],
};

const STAND = {
  session: 7,
  turn: 1,
  finished: false,
  won: null,
  replayed: 0,
  maxTurns: 1500,
  trials: [],
};

test("a team with a plan is pre-played by its plan, not by Auto", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams(
        {
          t1: teamOf([SENNA_ID], {
            name: "Crew",
            battle: { plan: [{ kind: "auto", id: "p1" }] },
          }),
        },
        { champions: [{ id: SENNA_ID, typeId: 8250, name: "Lady Mikage" }] },
      ),
      hero_search: [heroRow(SENNA, "Senna Amberheart", "Sacred Order", "spirit", "legendary")],
      battle_state: BATTLE,
      battle_trials: [],
      recorder_fights: [],
      shadow_estimates: [],
      // Opened with our unit up: the board goes over for the plan's word…
      shadow_open: { ...STAND, rows: [], stop: "ours", snapshot: BATTLE },
      // …and the one move played on ends the fight.
      shadow_advance: {
        ...STAND,
        rows: [ROW],
        stop: "end",
        turn: 2,
        finished: true,
        won: true,
        snapshot: null,
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  // Off until asked for: the press switches it on.
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();

  // No team on screen yet: the fight is left to Auto.
  await expect(page.getByLabel("If left to Auto", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Pick a team", exact: true }).click();
  // A battle runs by hand: the Team row lists only the teams fighting it.
  await page.getByRole("menuitem", { name: /Crew/ }).first().click();

  // The team's plan plays our side: the heading says so, and the row the
  // shadow played is the list. The goal is judged on it: no rule, a win —
  // on course.
  await expect(page.getByLabel("By the plan", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "1 L A1 M" })).toBeVisible();
  await expect(page.getByText("On course").first()).toBeVisible();
  const log = await readInvokeLog(page);
  const calls = (name: string) => log.filter((c) => c.command === name).length;
  // Two asks, one shadow: the Auto one before the team was picked, then the
  // plan's.
  expect(calls("shadow_open")).toBe(2);
  expect(calls("shadow_advance")).toBe(2);
  expect(calls("shadow_close")).toBe(2);
  const advances = log.filter((c) => c.command === "shadow_advance");
  // Auto plays our side inside the shadow; the plan's ask decides it here.
  expect(advances[0]?.args?.autoOurs).toBe(true);
  expect(advances[1]?.args?.autoOurs).toBe(false);
  // The plan's word on the auto step was "auto", so no pick went over.
  expect(advances[1]?.args?.pick ?? null).toBeNull();
  // There is one shadow and several askers: the session the open named is
  // the one played on and the one closed — never "whichever is open".
  expect(advances[1]?.args?.session).toBe(STAND.session);
  expect(log.findLast((c) => c.command === "shadow_close")?.args?.session).toBe(STAND.session);
});

test("a play-ahead that loses says the goal would not be met", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams(
        {
          t1: teamOf([SENNA_ID], {
            name: "Crew",
            battle: { plan: [{ kind: "auto", id: "p1" }] },
          }),
        },
        { champions: [{ id: SENNA_ID, typeId: 8250, name: "Lady Mikage" }] },
      ),
      hero_search: [heroRow(SENNA, "Senna Amberheart", "Sacred Order", "spirit", "legendary")],
      battle_state: BATTLE,
      battle_trials: [],
      recorder_fights: [],
      shadow_estimates: [],
      shadow_open: { ...STAND, rows: [], stop: "ours", snapshot: BATTLE },
      // Our side falls: with no at-end rule the goal is a win
      // (`atEndOtherwise`), and this battle is lost.
      shadow_advance: {
        ...STAND,
        rows: [ROW],
        stop: "end",
        turn: 2,
        finished: true,
        won: false,
        snapshot: null,
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  // Off until asked for: the press switches it on.
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  await page.getByRole("button", { name: "Pick a team", exact: true }).click();
  // A battle runs by hand: the Team row lists only the teams fighting it.
  await page.getByRole("menuitem", { name: /Crew/ }).first().click();

  await expect(page.getByText("Would not meet the goal").first()).toBeVisible();
  await expect(page.getByText("On course")).toHaveCount(0);
});

test("a play-ahead the Battle page was given is already on the plan tab's card", async ({
  page,
}) => {
  // THE ONE PLAY-AHEAD: there is one shadow, so an
  // answer one screen was given serves the other — the plan tab shows it
  // without a press, and no second shadow is cast for it.
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams(
        {
          t1: teamOf([SENNA_ID], { name: "Crew", battle: { plan: [{ kind: "auto", id: "p1" }] } }),
        },
        { champions: [{ id: SENNA_ID, typeId: 8250, name: "Lady Mikage" }] },
      ),
      hero_search: [heroRow(SENNA, "Senna Amberheart", "Sacred Order", "spirit", "legendary")],
      battle_state: BATTLE,
      in_battle: true,
      battle_trials: [],
      recorder_fights: [],
      shadow_estimates: [],
      shadow_open: { ...STAND, rows: [], stop: "ours", snapshot: BATTLE },
      shadow_advance: {
        ...STAND,
        rows: [ROW],
        stop: "end",
        turn: 2,
        finished: true,
        won: true,
        snapshot: null,
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  // The team first, so the one ask is the plan's.
  await page.getByRole("button", { name: "Pick a team", exact: true }).click();
  // A battle runs by hand: the Team row lists only the teams fighting it.
  await page.getByRole("menuitem", { name: /Crew/ }).first().click();
  // Off until asked for: the press switches it on.
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  await expect(page.getByText("On course").first()).toBeVisible();

  await page.getByRole("button", { name: "Teams", exact: true }).click();
  await page.getByRole("tab", { name: "Battle plan" }).click();
  const card = page.getByRole("group", { name: "Turns", exact: true });
  await expect(card.getByLabel("By the plan", { exact: true })).toBeVisible();
  await expect(card.getByText("On course").first()).toBeVisible();
  const opened = (await readInvokeLog(page)).filter((c) => c.command === "shadow_open");
  expect(opened).toHaveLength(1);
});

test("a BEST step plays the move that leaves the best board, and its row says what it tried", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  // Two enemies: Lady Mikage's one skill makes two moves.
  const TWO = {
    ...BATTLE,
    teams: [
      BATTLE.teams[0]!,
      {
        index: 1,
        is_player: false,
        units: [unit(5, 4270, "Mountain King", false), unit(6, 4271, "Rotos", false)],
      },
    ],
  };
  const side = (hp: number) => ({ alive: 1, hp, tm: 0, buffs: 0, debuffs: 0, cc: 0, ready: 0 });
  const outcome = (theirHp: number, targetId: number) => ({
    pick: { skillTypeId: 82501, targetId, targetOwnerId: 1 },
    rows: [ROW],
    short: { ours: side(1), theirs: side(theirHp) },
    long: { ours: side(1), theirs: side(theirHp) },
    stop: "budget",
    won: null,
  });
  // A try of the BEST line: our next turn, the board it left.
  const tryStand = (theirHp: number) => ({
    ...STAND,
    rows: [ROW],
    stop: "ours",
    turn: 2,
    finished: false,
    won: null,
    snapshot: TWO,
    board: { ours: side(1), theirs: side(theirHp), round: 1 },
  });
  const config = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      // No time for the plan to play the moves on: judged on the board
      // the game's Auto leaves.
      get_config: {
        ...config,
        battle_model: {
          ...(config.battle_model as object),
          pve_budget_ms: 0,
          setups: [
            {
              id: "own:fast",
              name: "Fast",
              budget_ms: 0,
              damage: {
                min_depth: 1,
                max_depth: 0,
                leaf: "greedy",
                leaf_n: 2,
                score: "pace",
                follow: 1,
                follow_from_end: false,
                cut: false,
                slack: 1,
              },
            },
          ],
          setup: "own:fast",
        },
      },
      store_get: storeWithTeams(
        {
          t1: teamOf([SENNA_ID], { name: "Crew", battle: { plan: [{ kind: "best", id: "b1" }] } }),
        },
        { champions: [{ id: SENNA_ID, typeId: 8250, name: "Lady Mikage" }] },
      ),
      hero_search: [heroRow(SENNA, "Senna Amberheart", "Sacred Order", "spirit", "legendary")],
      battle_state: TWO,
      battle_trials: [],
      recorder_fights: [],
      shadow_estimates: [],
      shadow_open: { ...STAND, rows: [], stop: "ours", snapshot: TWO },
      // Aimed at the Mountain King the enemy keeps more HP than at Rotos:
      // each try of the BEST line stops at our next turn with its board.
      shadow_moves: [outcome(0.8, 5), outcome(0.3, 6)],
      // The pre-play's own moves (no `quick`) play to the end.
      shadow_advance: {
        __mockByArg: "quick",
        values: {
          true: {
            __mockByArg: "pick.targetId",
            values: { "5": tryStand(0.8), "6": tryStand(0.3) },
          },
          undefined: {
            ...STAND,
            rows: [ROW],
            stop: "end",
            turn: 2,
            finished: true,
            won: true,
            snapshot: null,
          },
        },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await page.getByRole("button", { name: "Pick a team", exact: true }).click();
  await page.getByRole("menuitem", { name: /Crew/ }).first().click();
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();

  const row = page.getByRole("button", { name: "1 L A1 M" });
  await expect(row).toBeVisible();
  // Both moves tried on the copy, each to our next turn.
  const tried = (await readInvokeLog(page))
    .filter((c) => c.command === "shadow_advance")
    .map((c) => (c.args?.pick as { targetId?: number } | null)?.targetId);
  expect(tried).toEqual(expect.arrayContaining([5, 6]));
  await row.hover();
  await expect(
    page.getByText("Best move tried 2 skill casts. The next best is Skill 1 on Mountain King."),
  ).toBeVisible();
});

/** How many times the log shows `command`. */
function calls(log: { command: string }[], command: string): number {
  return log.filter((c) => c.command === command).length;
}

/** The store both screens need: one team with a plan, fighting on. */
function crewStore() {
  return {
    store_get: storeWithTeams(
      {
        t1: teamOf([SENNA_ID], { name: "Crew", battle: { plan: [{ kind: "auto", id: "p1" }] } }),
      },
      { champions: [{ id: SENNA_ID, typeId: 8250, name: "Lady Mikage" }] },
    ),
    hero_search: [heroRow(SENNA, "Senna Amberheart", "Sacred Order", "spirit", "legendary")],
    battle_state: BATTLE,
    in_battle: true,
    battle_trials: [],
    shadow_estimates: [],
    shadow_open: { ...STAND, rows: [], stop: "ours", snapshot: BATTLE },
  };
}

test("leaving the Battle page for the plan tab does not stop the play-ahead it was playing", async ({
  page,
}) => {
  // Switching from Battle to Teams › Battle plan
  // mid-fight stopped pre-playing — the page dropped its ask as it
  // unmounted, and a play-ahead by the plan stops at its next step once
  // dropped. The move comes back late here, so the switch lands mid-ask.
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      ...crewStore(),
      recorder_fights: [],
      shadow_advance: slow(
        { ...STAND, rows: [ROW], stop: "end", turn: 2, finished: true, won: true, snapshot: null },
        1500,
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  // The team first, so the one ask is the plan's.
  await page.getByRole("button", { name: "Pick a team", exact: true }).click();
  // A battle runs by hand: the Team row lists only the teams fighting it.
  await page.getByRole("menuitem", { name: /Crew/ }).first().click();
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  await expect.poll(async () => calls(await readInvokeLog(page), "shadow_advance")).toBe(1);

  // Left while the move is still on its way.
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  await page.getByRole("tab", { name: "Battle plan" }).click();
  const card = page.getByRole("group", { name: "Turns", exact: true });
  // It played on to the end, and the tab shows it: the verdict of a fight
  // played out, not a play-ahead cut short.
  await expect(card.getByText("On course").first()).toBeVisible();
  const log = await readInvokeLog(page);
  expect(calls(log, "shadow_open")).toBe(1);
  // Pre-playing is the Battle page's own, shown on the tab too: its Stop.
  await expect(card.getByRole("button", { name: "Stop pre-playing" })).toBeVisible();
});

test("the plan tab lists the moves that landed, and its switch pre-plays on its own", async ({
  page,
}) => {
  // ONE CARD, ONE BEHAVIOUR: the tab's Turns card
  // lists the fight so far above the moves pre-played, as the Battle page does,
  // and "pre-play after each turn" asks without a press.
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      ...crewStore(),
      recorder_fights: [
        { index: 0, started_ms: 1, turns: 1, moves: 1, opponent: "Mountain King", stage_id: 0 },
      ],
      recorder_history: [ROW],
      shadow_advance: {
        ...STAND,
        replayed: 1,
        rows: [{ ...ROW, index: 1, turn: 2 }],
        stop: "end",
        turn: 3,
        finished: true,
        won: true,
        snapshot: null,
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  await page.getByRole("tab", { name: "Battle plan" }).click();
  const card = page.getByRole("group", { name: "Turns", exact: true });

  // The move that landed, with nothing pre-played yet.
  await expect(card.getByText("A1", { exact: true })).toHaveCount(1);
  await expect(card.getByLabel("By the plan", { exact: true })).toHaveCount(0);
  expect(calls(await readInvokeLog(page), "shadow_open")).toBe(0);

  // Pressed: the moves pre-played come, under the move.
  await card.getByRole("button", { name: "Pre-play", exact: true }).click();
  await expect(card.getByLabel("By the plan", { exact: true })).toBeVisible();
  await expect(card.getByText("A1", { exact: true })).toHaveCount(2);
  await expect(card.getByText("On course").first()).toBeVisible();
});

test("between turns pre-played the press is armed; a click stops it, Clear throws the moves away", async ({
  page,
}) => {
  // Red only while a play-ahead plays. Waiting for the
  // next turn it is armed; one click ends the wait and keeps the moves played
  // ahead. Throwing them away is the list's own button, never a click count.
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      battle_trials: [],
      recorder_fights: [],
      shadow_estimates: [],
      ...playedAhead({
        rows: [ROW],
        finished: true,
        won: true,
        turn: 2,
        maxTurns: 1500,
        stop: "end",
      }),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  await expect(page.getByLabel("If left to Auto", { exact: true })).toBeVisible();

  const armed = page.getByRole("button", { name: "Stop pre-playing" });
  await expect(armed).toHaveAttribute("aria-pressed", "true");
  await armed.click();
  await expect(page.getByLabel("If left to Auto", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Clear the pre-played turns" }).click();
  await expect(page.getByLabel("If left to Auto", { exact: true })).toHaveCount(0);
  // Cleared, not kept: the next press asks the shadow again.
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  await expect(page.getByLabel("If left to Auto", { exact: true })).toBeVisible();
  const asks = (await readInvokeLog(page)).filter((c) => c.command === "shadow_open");
  expect(asks).toHaveLength(2);
});

test("switching to the Battle page and back neither cuts off nor replays the plan tab's play-ahead", async ({
  page,
}) => {
  // The test HOLDS 11 s of fixed time (a 6 s advance, two 2.5 s quiet
  // windows that prove nothing more is asked), which the default budget
  // barely covers and a loaded full run overran: give it a budget sized for
  // those waits instead of shortening what they prove.
  test.slow();
  // The tab's play-ahead was playing, the Battle page
  // (with no team of its own) asked its own question as it mounted, and the
  // tab's play-ahead started over on the way back. The page's switch waits
  // while another asker's ask is in flight, as the tab's does.
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      ...crewStore(),
      recorder_fights: [],
      shadow_advance: slow(
        { ...STAND, rows: [ROW], stop: "end", turn: 2, finished: true, won: true, snapshot: null },
        6000,
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  await page.getByRole("tab", { name: "Battle plan" }).click();
  const card = page.getByRole("group", { name: "Turns", exact: true });
  await card.getByRole("button", { name: "Pre-play", exact: true }).click();
  await expect.poll(async () => calls(await readInvokeLog(page), "shadow_advance")).toBe(1);

  await page.getByRole("button", { name: "Battle", exact: true }).click();
  await expect(page.getByRole("button", { name: "Stop pre-playing" })).toBeVisible();
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  await page.getByRole("tab", { name: "Battle plan" }).click();
  await expect(card.getByText("On course").first()).toBeVisible({ timeout: 10_000 });
  let log = await readInvokeLog(page);
  expect(calls(log, "shadow_open")).toBe(1);

  // ONE VIEW PER FIGHT: the page, with no team of
  // its own, shows what the tab pre-played and asks nothing else — and
  // back on the tab, it is still there and is not played again.
  await page.getByRole("button", { name: "Battle", exact: true }).click();
  await expect(page.getByLabel("By the plan", { exact: true })).toBeVisible();
  await page.clock.runFor(2500);
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  await page.getByRole("tab", { name: "Battle plan" }).click();
  await expect(card.getByText("On course").first()).toBeVisible();
  await page.clock.runFor(2500);
  log = await readInvokeLog(page);
  expect(calls(log, "shadow_open")).toBe(1);
});

test("moves that no longer hold stay on the list in italic until fresher ones come", async ({
  page,
}) => {
  // A move landed that the play-ahead did not say.
  // Its rows stay, in italic and said so, rather than the list going blank;
  // with "after each turn" on the next play-ahead replaces them as it comes.
  await page.setViewportSize({ width: 1500, height: 1000 });
  const fight = (moves: number) => [
    { index: 0, started_ms: 1, turns: moves, moves, opponent: "Mountain King", stage_id: 0 },
  ];
  const ahead = (index: number) => ({ ...ROW, index, turn: index + 1 });
  await mockTauri(page, {
    overrides: {
      ...crewStore(),
      // The first play-ahead says turn 2 is Skill 1; Skill 2 lands instead.
      recorder_fights: afterCommand("shadow_advance", fight(1), fight(2)),
      recorder_history: afterCommand(
        "shadow_advance",
        [ROW],
        [ROW, { ...ahead(1), skillTypeId: 82502 }],
      ),
      shadow_advance: advancesPerCall([
        {
          ...STAND,
          replayed: 1,
          rows: [ahead(1), ahead(2)],
          stop: "end",
          turn: 4,
          finished: true,
          won: true,
          snapshot: null,
        },
        slow({
          ...STAND,
          replayed: 2,
          rows: [ahead(2)],
          stop: "end",
          turn: 4,
          finished: true,
          won: true,
          snapshot: null,
        }),
      ]),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  await page.getByRole("tab", { name: "Battle plan" }).click();
  const card = page.getByRole("group", { name: "Turns", exact: true });
  await card.getByRole("button", { name: "Pre-play", exact: true }).click();

  await expect(
    card.getByText("These no longer hold. A different skill cast landed."),
  ).toBeVisible();
  await expect(card.locator('[data-move="next-2"]')).toHaveCSS("font-style", "italic");
});

test("the team picked on the Battle page is still picked after a trip to Teams", async ({
  page,
}) => {
  // Switching screens must not reset what was set up.
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      ...crewStore(),
      recorder_fights: [],
      shadow_advance: {
        ...STAND,
        rows: [ROW],
        stop: "end",
        turn: 2,
        finished: true,
        won: true,
        snapshot: null,
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await page.getByRole("button", { name: "Pick a team", exact: true }).click();
  // A battle runs by hand: the Team row lists only the teams fighting it.
  await page.getByRole("menuitem", { name: /Crew/ }).first().click();

  await page.getByRole("button", { name: "Teams", exact: true }).click();
  await page.getByRole("button", { name: "Battle", exact: true }).click();
  // Pre-played by the team's plan, not by the game's Auto: still Crew.
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  await expect(page.getByLabel("By the plan", { exact: true })).toBeVisible();
  await expect(page.getByLabel("If left to Auto", { exact: true })).toHaveCount(0);
});

test("Play on Teams during a battle plays that battle, or says other champions fight it", async ({
  page,
}) => {
  // Play never starts another battle while one is in
  // progress. The game fights with Lady Mikage here.
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      ...crewStore(),
      store_get: storeWithTeams(
        {
          t1: teamOf([SENNA_ID], { name: "Crew" }),
          // A plan: the run drives the battle, though the game's Auto plays it.
          t2: teamOf([71], { name: "Mikage crew", battle: { plan: [{ kind: "auto", id: "p1" }] } }),
        },
        {
          champions: [
            { id: SENNA_ID, typeId: SENNA, name: "Senna Amberheart" },
            { id: 71, typeId: 8250, name: "Lady Mikage" },
          ],
        },
      ),
      recorder_fights: [],
      battle_hud_input: { open: true, waiting: false, auto: true },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  const play = page.getByTestId("play-press");

  // Crew is not on the board: Play is dead, and says why.
  await page.getByText("Crew", { exact: true }).first().click();
  await expect(play).toBeDisabled();

  // Mikage crew is: Play plays the battle that is on, and opens no place.
  await page.getByText("Mikage crew", { exact: true }).first().click();
  await expect(play).toBeEnabled();
  await play.click();
  await expect(page.getByText("Mikage crew").first()).toBeVisible();
  expect(calls(await readInvokeLog(page), "open_place")).toBe(0);
  // The game's Auto plays it: the run still follows the fight's turns, and
  // says who plays them.
  await expect(page.getByText(/^The game's Auto is playing turn \d+$/).first()).toBeVisible();
});

test("Teams opens on the team the Battle page plays the battle as", async ({ page }) => {
  // No button to jump between the screens — coming
  // to Teams mid-battle shows the team that is fighting, not the first one.
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      ...crewStore(),
      store_get: storeWithTeams(
        {
          t1: teamOf([SENNA_ID], { name: "Crew" }),
          t2: teamOf([71], { name: "Mikage crew" }),
        },
        {
          champions: [
            { id: SENNA_ID, typeId: SENNA, name: "Senna Amberheart" },
            { id: 71, typeId: 8250, name: "Lady Mikage" },
          ],
        },
      ),
      battle_state: {
        ...BATTLE,
        setup: {
          random_seed: 0,
          stage_id: 4019021,
          multiplier: 1,
          engine_version: 0,
          warmup_random_count: null,
        },
      },
      recorder_fights: [],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await expect(page.getByText("Mikage crew").first()).toBeVisible();
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  // Mikage crew is the one shown: its Play plays the battle that is on.
  await expect(page.getByTestId("play-press")).toBeEnabled();
});

/** The plan tab's pre-play IS the Battle page's, whichever saved team the
 *  page would have named the battle by: two teams of the same champions fit
 *  it alike, and the page once pre-played the battle again by the other
 *  one's plan. */
for (const picked of ["Crew", "Second crew"]) {
  test(`the Battle page shows what the plan tab pre-played for ${picked}, and asks nothing again`, async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize({ width: 1500, height: 1000 });
    const battle = { plan: [{ kind: "auto", id: "p1" }] };
    await mockTauri(page, {
      overrides: {
        ...crewStore(),
        store_get: storeWithTeams(
          {
            t1: teamOf([SENNA_ID], { name: "Crew", battle }),
            t2: teamOf([SENNA_ID], { name: "Second crew", battle }),
          },
          { champions: [{ id: SENNA_ID, typeId: 8250, name: "Lady Mikage" }] },
        ),
        battle_state: {
          ...BATTLE,
          setup: {
            random_seed: 0,
            stage_id: 4019021,
            multiplier: 1,
            engine_version: 0,
            warmup_random_count: null,
          },
        },
        recorder_fights: [
          {
            index: 0,
            started_ms: 1,
            turns: 1,
            moves: 1,
            opponent: "Mountain King",
            stage_id: 4019021,
          },
        ],
        recorder_history: [ROW],
        shadow_advance: {
          ...STAND,
          replayed: 1,
          rows: [{ ...ROW, index: 1, turn: 2 }],
          stop: "end",
          turn: 2,
          finished: true,
          won: true,
          snapshot: null,
        },
      },
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Teams", exact: true }).click();
    await page.getByText(picked, { exact: true }).first().click();
    await page.getByRole("tab", { name: "Battle plan" }).click();
    const card = page.getByRole("group", { name: "Turns", exact: true });
    await card.getByRole("button", { name: "Pre-play", exact: true }).click();
    await expect(card.getByText("On course").first()).toBeVisible();

    await page.getByRole("button", { name: "Battle", exact: true }).click();
    await expect(page.getByLabel("By the plan", { exact: true })).toBeVisible();
    await page.clock.runFor(2500);
    expect(calls(await readInvokeLog(page), "shadow_open")).toBe(1);
  });
}
