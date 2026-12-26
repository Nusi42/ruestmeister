/**
 * Playing a fight with a whole team — the Teams page's Play. The rule that
 * makes it work: a slot names a champion by KIND, the runner casts by what a
 * skill IS in the live kit, and a champion the plan never names gets the
 * game's own auto for the turn. Play jumps to the Battle page, where the run
 * keeps going from app state; a run that cannot start says so there.
 */
import { expect, type Page, test } from "./fixtures";
import {
  afterCalls,
  advancesPerCall,
  byArg,
  fails,
  heroRow,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";

// The app's own windows are waited out on the page clock, not slept through.
test.use({ pageClock: true });

const SENNA = 8730; // first in the turn order, no plan
const BALAR = 8640; // has a plan
const SENNA_ID = 70;
const BALAR_ID = 71;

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
    stats: { Health: 10_000 },
    base_stats: {},
    skills: [],
    status: [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

function battleWith(activeId: number) {
  return {
    in_battle: true,
    current_round: 1,
    current_turn: 1,
    active_hero_id: activeId,
    active_hero_owner_id: 0,
    teams: [
      {
        is_player: true,
        units: [unit(1, SENNA, "Senna Amberheart", 0), unit(2, BALAR, "Balar the Lost", 0)],
      },
      { is_player: false, units: [unit(9, 5000, "Chimera", 1)] },
    ],
  };
}

/** The account owns both, and the team fields them in this order. */
/** A plan that names Balar only, so Senna is the unplanned one — and the
 *  team HAS a plan, which is what leaves auto battle in the user's hands. */
const BALAR_PLAN = [
  {
    kind: "cast",
    id: "c1",
    champ: { type_id: BALAR, name: "Balar the Lost" },
    skill: 886401,
    target: { t: "gameDefault" },
  },
];

function store(battle: Record<string, unknown> = {}) {
  return {
    store_get: storeWithTeams(
      {
        t1: teamOf([SENNA_ID, BALAR_ID], {
          name: "Chimera Balar",
          battle: { plan: BALAR_PLAN, ...battle },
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
  };
}

async function play(page: Parameters<typeof readInvokeLog>[0]) {
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByTestId("play-press").click();
}

/** Plays the team by its plan, checked ahead: the way is picked in the
 *  Play press's caret (a team stores no way; a pick starts nothing), then the press plays it. */
async function playAhead(page: Parameters<typeof readInvokeLog>[0]) {
  // Wide enough for the Record card beside the board, where the run's end says why.
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByRole("button", { name: "Other ways to play" }).click();
  await page
    .getByRole("menuitem")
    .filter({ has: page.getByText("Battle plan", { exact: true }) })
    .click();
  // Pre-play: its own row under the ways.
  await page
    .getByRole("group", { name: "Pre-play", exact: true })
    .getByRole("button", { name: "On", exact: true })
    .click();
  await page.keyboard.press("Escape");
  await page.getByTestId("play-press").click();
  // Play stays on Teams; the run is watched on the Battle page.
  await page.getByRole("button", { name: "Battle" }).click();
}

test("Play sends the team's champions to the backend and stays on Teams", async ({ page }) => {
  await mockTauri(page, { overrides: store() });
  await play(page);
  // Play stays on the Teams page; while the run plays
  // the press's slot holds its own presses — the Run card's, Stop among them.
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Finish", exact: true })).toBeVisible();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "test_battle"))
    .toBe(true);

  const call = (await readInvokeLog(page)).find((c) => c.command === "test_battle");
  expect(call, "Play must reach the backend — reporting a string is the old bug").toBeTruthy();
  // The team's own champions go over, as (type_id, name) pairs, in field order.
  expect(call?.args?.champs).toEqual([
    [SENNA, "Senna Amberheart", SENNA_ID],
    [BALAR, "Balar the Lost", BALAR_ID],
  ]);
  // …and its run mode, which decides the game's own two checkboxes.
  expect(call?.args?.switches).toEqual({
    quick: false,
    auto: false,
    climb: false,
    background: false,
    superRaid: false,
  });
});

test("with no picker open, Play says so instead of failing silently", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...store(),
      test_battle: fails(
        "The game is connected, but no fight is running and no champion picker I recognise is open.",
      ),
    },
  });
  await play(page);
  // Reported beside the team's tabs: Play stays on the Teams page, so a run
  // that could not start must say so there.
  await expect(page.getByText(/no champion picker I recognise is open/)).toBeVisible();
});

test("a champion with no plan gets the game auto for its turn", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...store(),
      battle_hud_input: { open: true, waiting: true, auto: false },
      battle_state: battleWith(1), // Senna — the unplanned one — is up
    },
  });
  await play(page);

  // Senna has no line in the plan, so her turn is handed to the game. The
  // run's turn lines are not drawn any more, so the
  // flick itself is what is waited for.
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "battle_flick_auto"))
    .toBe(true);

  const log = await readInvokeLog(page);
  expect(log.some((c) => c.command === "battle_flick_auto")).toBe(true);
  expect(log.some((c) => c.command === "battle_cast")).toBe(false);
});

test("a fight that has not loaded yet is not called over", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...store(),
      battle_hud_input: afterCalls(
        3,
        { open: false, waiting: false, auto: false },
        { open: true, waiting: true, auto: false },
      ),
      battle_state: battleWith(1),
    },
  });
  await play(page);

  // Senna has no line in the plan, so her turn is handed to the game. The
  // run's turn lines are not drawn any more, so the
  // flick itself is what is waited for.
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "battle_flick_auto"))
    .toBe(true);
  await expect(page.getByText(/The battle is over/)).toBeHidden();
});

test("a paused run leaves our turn standing until it is resumed", async ({ page }) => {
  const HELD = 6;
  await mockTauri(page, {
    overrides: {
      ...store(),
      // The enemy is up for the first polls: time to pause before our turn.
      battle_hud_input: afterCalls(
        HELD,
        { open: true, waiting: false, auto: false },
        { open: true, waiting: true, auto: false },
      ),
      battle_state: battleWith(1),
    },
  });
  await play(page);
  await page.getByRole("button", { name: "Pause" }).click();

  // Our turn comes up and is polled several times over — and nothing plays.
  const hudPolls = async () =>
    (await readInvokeLog(page)).filter((c) => c.command === "battle_hud_input").length;
  await expect.poll(hudPolls, { timeout: 20_000 }).toBeGreaterThan(HELD + 3);
  const played = async () =>
    (await readInvokeLog(page)).some((c) => /^battle_(flick_auto|cast)$/.test(c.command));
  expect(await played()).toBe(false);

  await page.getByRole("button", { name: "Resume" }).click();
  await expect.poll(played).toBe(true);
});

test("the run can be stopped, and stops asking the game for turns", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...store(),
      battle_hud_input: { open: true, waiting: true, auto: false },
      battle_state: battleWith(1),
    },
  });
  await play(page);

  const stop = page.getByRole("button", { name: "Stop", exact: true });
  await expect(stop).toBeVisible();
  await expect(page.getByRole("button", { name: "Finish" })).toBeVisible();
  await stop.click();
  // …and once stopped, the run's presses are gone. (The mock's battle still
  // runs, so the slot is THAT battle's Stop now.)
  await expect(page.getByRole("button", { name: "Finish" })).toHaveCount(0);
  // STOP gets out of the battle in the game too: given up, its result left
  // without accepting (docs/battle-runs.md).
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "stop_battle"))
    .toBe(true);

  const settled = (await readInvokeLog(page)).filter(
    (c) => c.command === "battle_flick_auto",
  ).length;
  await page.clock.runFor(1500);
  const after = (await readInvokeLog(page)).filter((c) => c.command === "battle_flick_auto").length;
  expect(after).toBe(settled);
});

test("a plan's skill is cast by what it IS in the live kit, not by its position", async ({
  page,
}) => {
  const snap = battleWith(2);
  const balar = snap.teams[0].units[1];
  balar.skills = [
    {
      name: "Dragon Breath",
      type_id: 886401,
      cooldown: 0,
      max_cooldown: 0,
      level: 1,
      rank: 1,
      priority: 0,
      is_starter: true,
      disabled: false,
    },
  ];
  await mockTauri(page, {
    overrides: {
      ...store({
        plan: [
          {
            kind: "cast",
            id: "c1",
            champ: { type_id: BALAR, name: "Balar the Lost" },
            skill: 886401,
            target: { t: "gameDefault" },
          },
        ],
      }),
      battle_hud_input: { open: true, waiting: true, auto: false },
      battle_state: snap,
      hero_kit: byArg("typeId", {
        [BALAR]: [
          { typeId: 86401, name: "Slash", cooldown: 0, form: 1, side: "enemy" },
          { typeId: 86402, name: "Mend", cooldown: 0, form: 1, side: "ally" },
          { typeId: 886401, name: "Dragon Breath", cooldown: 0, form: 2, side: "enemy" },
        ],
      }),
      battle_cast: { acted: true, detail: "ok" },
    },
  });
  await play(page);
  await expect
    .poll(
      async () =>
        (await readInvokeLog(page)).find((c) => c.command === "battle_cast")?.args?.kitIndex,
    )
    .toBe(0);
});

test("the run's decisions stay off a fight the recorder had before this try", async ({ page }) => {
  // Back to back fights (a Grim Forest leg, a retry) each count turns from 1,
  // and the run's lines are keyed by turn alone. Until the recorder opens the
  // new try's fight its last fight is the one before — whose turn 2 used to
  // read "Planned: Dragon Breath. Another skill was cast instead.", a line
  // made in the NEXT fight.
  const snap = { ...battleWith(2), current_turn: 2 };
  snap.teams[0].units[1].skills = [
    {
      name: "Dragon Breath",
      type_id: 886401,
      cooldown: 0,
      max_cooldown: 0,
      level: 1,
      rank: 1,
      priority: 0,
      is_starter: true,
      disabled: false,
    },
  ];
  const row = (index: number, turn: number) => ({
    index,
    turn,
    round: 1,
    actorTypeId: BALAR,
    actorName: "Balar the Lost",
    actorIsPlayer: true,
    actorId: 2,
    actorOwnerId: 0,
    skillTypeId: 86401,
    actorKit: [[86401, "Slash"]],
    targetName: "Chimera",
    targetTypeId: 5000,
    skipped: false,
    deltas: [],
    credits: [],
    applied: [],
    expired: [],
    deaths: [],
  });
  const before = [row(0, 1), row(1, 2)];
  await mockTauri(page, {
    overrides: {
      ...store(),
      battle_hud_input: { open: true, waiting: true, auto: false },
      battle_state: snap,
      hero_kit: byArg("typeId", {
        [BALAR]: [{ typeId: 886401, name: "Dragon Breath", cooldown: 0, form: 2, side: "enemy" }],
      }),
      battle_cast: { acted: true, detail: "ok" },
      // The fight before this try: begun long before any press.
      recorder_fights: [{ index: 0, started_ms: 1, turns: 3, moves: 2, opponent: "Chimera" }],
      recorder_history: before,
      recorder_timeline: before.map((h) => ({
        index: h.index,
        turn: h.turn,
        tick: h.index,
        round: 1,
        unix_ms: 1,
      })),
      recorder_snapshot: snap,
      recorder_board: snap,
    },
  });
  await play(page);
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "battle_cast"))
    .toBe(true);
  await page.getByRole("button", { name: "Battle" }).click();
  await expect(page.locator('[data-move="1"]')).toContainText("A1");
  await expect(page.getByText("Another skill was cast instead.")).toHaveCount(0);
});

/** The fight the recorder holds while a play-ahead battle runs. The run waits
 *  for the recorder to have opened THIS try's fight before it asks for its
 *  play-ahead — the answer is labelled with it, and the Battle screen
 *  finds it by that label — so a spec with no recorded fight models a
 *  recorder that is not running, and waits the full fifteen seconds for it.
 *  Stamped far ahead: the run only asks that it began with the try. */
const LIVE_FIGHT = {
  index: 0,
  started_ms: 4_102_444_800_000,
  turns: 1,
  moves: 0,
  opponent: "Chimera",
  won: null,
};

test("a play-ahead battle that would be lost is given up before the plan casts", async ({
  page,
}) => {
  // The way `ahead`: on our turn the battle is played
  // ahead by the plan first; a play-ahead that ENDS in a loss gives the
  // battle up right there, to be retried — no cast is made.
  const snap = battleWith(2);
  const stand = {
    session: 1,
    turn: 1,
    finished: false,
    won: null,
    replayed: 0,
    maxTurns: 1500,
    trials: [],
  };
  await mockTauri(page, {
    overrides: {
      ...store({}),
      battle_hud_input: { open: true, waiting: true, auto: false },
      battle_state: snap,
      recorder_fights: [LIVE_FIGHT],
      shadow_open: { ...stand, rows: [], stop: "ours", snapshot: snap },
      shadow_advance: {
        ...stand,
        rows: [],
        stop: "end",
        turn: 3,
        finished: true,
        won: false,
        snapshot: null,
      },
      battle_give_up: { ended: true, detail: "ok" },
      battle_cast: { acted: true, detail: "ok" },
    },
  });
  await playAhead(page);
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "battle_give_up"))
    .toBe(true);
  const log = await readInvokeLog(page);
  expect(log.filter((c) => c.command === "shadow_open").length).toBeGreaterThan(0);
  expect(log.some((c) => c.command === "battle_cast")).toBe(false);
  expect(log.some((c) => c.command === "battle_flick_auto")).toBe(false);
});

test("a play-ahead battle plays no turn until a play-ahead has said the goal is in reach", async ({
  page,
}) => {
  // The play-ahead comes back with NO verdict here (the second engine
  // answers nothing). The turn used to be played anyway and the question
  // asked again on the next; now the turn is held, the play-ahead asked
  // again, and a try that can never be judged ends the run — no cast, no
  // Auto flick, no give-up.
  const snap = battleWith(2);
  await mockTauri(page, {
    overrides: {
      ...store({
        plan: [{ kind: "auto", id: "p1" }],
      }),
      battle_hud_input: { open: true, waiting: true, auto: false },
      battle_state: snap,
      recorder_fights: [LIVE_FIGHT],
      shadow_open: fails("no shadow"),
      battle_cast: { acted: true, detail: "ok" },
    },
  });
  await playAhead(page);
  await expect(
    page.getByText("the battle could not be pre-played. No turn was played"),
  ).toBeVisible({
    timeout: 30_000,
  });
  const log = await readInvokeLog(page);
  expect(log.filter((c) => c.command === "shadow_open").length).toBeGreaterThanOrEqual(2);
  expect(log.some((c) => c.command === "battle_cast")).toBe(false);
  expect(log.some((c) => c.command === "battle_flick_auto")).toBe(false);
  expect(log.some((c) => c.command === "battle_give_up")).toBe(false);
});

test("a play-ahead battle waits for the recorder to open ITS fight before it judges anything", async ({
  page,
}) => {
  // Right after a restart the recorder still shows the PREVIOUS try's fight.
  // A play-ahead held from it "stands" against its own record, and its
  // verdict used to be passed on the new fight — a try given up the moment it
  // began, with no play-ahead at all. With only an
  // old fight on record the run holds its turn: nothing asked, nothing cast,
  // nothing given up.
  const snap = battleWith(2);
  await mockTauri(page, {
    overrides: {
      ...store({
        plan: [{ kind: "auto", id: "p1" }],
      }),
      battle_hud_input: { open: true, waiting: true, auto: false },
      battle_state: snap,
      recorder_fights: [{ ...LIVE_FIGHT, started_ms: 1 }],
      battle_give_up: { ended: true, detail: "ok" },
      battle_cast: { acted: true, detail: "ok" },
    },
  });
  await playAhead(page);
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "test_battle"), {
      timeout: 20_000,
    })
    .toBe(true);
  await page.clock.runFor(5_000);
  const log = await readInvokeLog(page);
  expect(log.some((c) => c.command === "shadow_open")).toBe(false);
  expect(log.some((c) => c.command === "battle_cast")).toBe(false);
  expect(log.some((c) => c.command === "battle_give_up")).toBe(false);
});

test("a play-ahead battle that would be won is played on by the plan", async ({ page }) => {
  const snap = battleWith(2);
  const balar = snap.teams[0].units[1];
  balar.skills = [
    {
      name: "Slash",
      type_id: 86401,
      cooldown: 0,
      max_cooldown: 0,
      level: 1,
      rank: 1,
      priority: 0,
      is_starter: true,
      disabled: false,
    },
  ];
  const stand = {
    session: 1,
    turn: 1,
    finished: false,
    won: null,
    replayed: 0,
    maxTurns: 1500,
    trials: [],
  };
  await mockTauri(page, {
    overrides: {
      ...store({
        plan: [
          {
            kind: "cast",
            id: "c1",
            champ: { type_id: BALAR, name: "Balar the Lost" },
            skill: 86401,
            target: { t: "gameDefault" },
          },
        ],
      }),
      battle_hud_input: { open: true, waiting: true, auto: false },
      battle_state: snap,
      recorder_fights: [LIVE_FIGHT],
      hero_kit: byArg("typeId", {
        [BALAR]: [{ typeId: 86401, name: "Slash", cooldown: 0, form: 1, side: "enemy" }],
      }),
      shadow_open: { ...stand, rows: [], stop: "ours", snapshot: snap },
      shadow_advance: {
        ...stand,
        rows: [],
        stop: "end",
        turn: 3,
        finished: true,
        won: true,
        snapshot: null,
      },
      battle_cast: { acted: true, detail: "ok" },
    },
  });
  await playAhead(page);
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "battle_cast"))
    .toBe(true);
  expect((await readInvokeLog(page)).some((c) => c.command === "battle_give_up")).toBe(false);
});

test("a play-ahead battle is pre-played ONCE a try, then the plan is followed", async ({
  page,
}) => {
  // The play-ahead is the go or no-go at the start.
  // It used to be asked again on every turn whose play-ahead no longer stood
  // — which against a boss that targets at random is every turn, a whole
  // play-ahead to the fight's end before each one. Here no play-ahead ever
  // stands; the run must cast on regardless and ask for nothing more.
  const snap = battleWith(2);
  const balar = snap.teams[0].units[1];
  balar.skills = [
    {
      name: "Slash",
      type_id: 86401,
      cooldown: 0,
      max_cooldown: 0,
      level: 1,
      rank: 1,
      priority: 0,
      is_starter: true,
      disabled: false,
    },
  ];
  const stand = {
    session: 1,
    turn: 1,
    finished: false,
    won: null,
    replayed: 0,
    maxTurns: 1500,
    trials: [],
  };
  await mockTauri(page, {
    overrides: {
      ...store({
        plan: [
          {
            kind: "cast",
            id: "c1",
            champ: { type_id: BALAR, name: "Balar the Lost" },
            skill: 86401,
            target: { t: "gameDefault" },
          },
        ],
      }),
      battle_hud_input: { open: true, waiting: true, auto: false },
      battle_state: snap,
      // The record GROWS with every read, and its rows never come back
      // (`recorder_history` below): no play-ahead stands past the turn it
      // was made on, which is what a boss with random targets does to one.
      recorder_fights: advancesPerCall(
        Array.from({ length: 4000 }, (_, n) => [{ ...LIVE_FIGHT, turns: n + 1, moves: n + 1 }]),
      ),
      recorder_history: [],
      hero_kit: byArg("typeId", {
        [BALAR]: [{ typeId: 86401, name: "Slash", cooldown: 0, form: 1, side: "enemy" }],
      }),
      shadow_open: { ...stand, rows: [], stop: "ours", snapshot: snap },
      shadow_advance: {
        ...stand,
        rows: [],
        stop: "end",
        turn: 3,
        finished: true,
        won: true,
        snapshot: null,
      },
      battle_cast: { acted: true, detail: "ok" },
    },
  });
  await playAhead(page);
  const count = async (name: string) =>
    (await readInvokeLog(page)).filter((c) => c.command === name).length;
  // The first cast is past the try's one play-ahead.
  await expect.poll(() => count("battle_cast"), { timeout: 20_000 }).toBeGreaterThanOrEqual(1);
  // The Moves card's OWN play-ahead is a separate asker on the same second
  // engine, and a play-ahead battle switches it OFF as it starts
  // — so what is counted below is the run's asking alone.
  await expect(page.getByRole("button", { name: "Pre-play", exact: true })).toBeVisible();
  await page.clock.runFor(1_500);
  const asked = await count("shadow_open");
  const cast = await count("battle_cast");
  await expect
    .poll(() => count("battle_cast"), { timeout: 20_000 })
    .toBeGreaterThanOrEqual(cast + 3);
  expect(await count("shadow_open")).toBe(asked);
});

test("a team bigger than its field plays as a pool: the picker takes the first it lets in", async ({
  page,
}) => {
  // The whole team goes in rank order with the field
  // as the size; the backend fields the first five the stage lets in.
  const extra = [72, 73, 74, 75, 76].map((id, i) => ({
    id,
    typeId: 9200 + i * 10,
    name: `Pool ${i + 1}`,
  }));
  await mockTauri(page, {
    overrides: {
      ...store(),
      store_get: storeWithTeams(
        {
          t1: teamOf([SENNA_ID, BALAR_ID, ...extra.map((e) => e.id)], {
            name: "Pool",
            battle: { plan: BALAR_PLAN },
          }),
        },
        {
          champions: [
            { id: SENNA_ID, typeId: SENNA, name: "Senna Amberheart" },
            { id: BALAR_ID, typeId: BALAR, name: "Balar the Lost" },
            ...extra,
          ],
        },
      ),
    },
  });
  await play(page);
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "test_battle"))
    .toBe(true);
  const call = (await readInvokeLog(page)).find((c) => c.command === "test_battle")!;
  expect((call.args.champs as unknown[]).length).toBe(7);
  expect(call.args.size).toBe(5);
});

test("Best move never aims at a veiled enemy while another stands open", async ({ page }) => {
  const snap = battleWith(2);
  const skill = { name: "Slash", type_id: 86401, cooldown: 0, max_cooldown: 0, level: 1, rank: 1 };
  Object.assign(snap.teams[0].units[1], { skills: [skill] });
  const veiled = { ...unit(8, 5010, "Shade", 1), effects: [{ kind: "Invisible1" }] };
  snap.teams[1].units.unshift(veiled as unknown as ReturnType<typeof unit>);
  await mockTauri(page, {
    overrides: {
      ...store({ plan: [{ kind: "best", id: "b1" }] }),
      battle_hud_input: { open: true, waiting: true, auto: false },
      battle_state: snap,
      hero_kit: byArg("typeId", {
        [BALAR]: [{ typeId: 86401, name: "Slash", cooldown: 0, form: 1, side: "enemy" }],
      }),
      battle_cast: { acted: true, refused: false, detail: "ok" },
    },
  });
  await play(page);
  await expect
    .poll(
      async () =>
        (await readInvokeLog(page)).find((c) => c.command === "battle_cast")?.args?.targetHeroId,
    )
    .toBe(9);
});

/** A battle at its first move, Balar up, whose copy plays three of Balar's
 *  casts to a win: what a pre-play and a Best move search both answer. */
async function battleWithLine(page: Page, over: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1500, height: 1000 });
  const snap = battleWith(2);
  const skill = { name: "Slash", type_id: 86401, cooldown: 0, max_cooldown: 0, level: 1, rank: 1 };
  Object.assign(snap.teams[0].units[1], { skills: [skill], kit_skill_ids: [86401] });
  snap.teams[1].units.push(unit(8, 5010, "Shade", 1));
  const row = (index: number) => ({
    index,
    exact: true,
    turn: index + 1,
    round: 1,
    actorTypeId: BALAR,
    actorName: "Balar the Lost",
    actorIsPlayer: true,
    actorId: 2,
    actorOwnerId: 0,
    skillTypeId: 86401,
    actorKit: [[86401, "Slash"]],
    targetName: "Chimera",
    targetTypeId: 5000,
    targetId: 9,
    targetOwnerId: 1,
    skipped: false,
    deltas: [],
    credits: [],
    applied: [],
    expired: [],
    deaths: [],
  });
  const side = (hp: number) => ({ alive: 1, hp, tm: 0, buffs: 0, debuffs: 0, cc: 0, ready: 0 });
  const stand = {
    session: 7,
    turn: 1,
    finished: false,
    won: null,
    replayed: 0,
    maxTurns: 1500,
    trials: [],
    ms: 0,
  };
  await mockTauri(page, {
    overrides: {
      ...store({ plan: [{ kind: "best", id: "b1", aim: "win" }] }),
      in_battle: true,
      battle_hud_input: { open: true, waiting: true, auto: false },
      battle_state: snap,
      battle_trials: [],
      recorder_fights: [
        { index: 0, started_ms: 1, turns: 1, moves: 0, opponent: "Chimera", stage_id: 0 },
      ],
      recorder_history: [],
      hero_kit: byArg("typeId", {
        [BALAR]: [{ typeId: 86401, name: "Slash", cooldown: 0, form: 1, side: "enemy" }],
      }),
      battle_cast: { acted: true, refused: false, detail: "ok" },
      shadow_open: { ...stand, rows: [], stop: "ours", snapshot: snap },
      shadow_advance: {
        ...stand,
        rows: [row(0), row(1), row(2)],
        stop: "end",
        turn: 3,
        finished: true,
        won: true,
        snapshot: null,
        board: { ours: side(1), theirs: side(0), round: 1 },
      },
      ...over,
    },
  });
}

test("while a run plays with Best move, both Turns cards list the line it found", async ({
  page,
}) => {
  // The brain's own list, for a team's run too:
  // no pre-play is asked for, the line the search chose is what comes.
  await battleWithLine(page);
  await play(page);
  await page.getByRole("tab", { name: "Battle plan" }).click();
  const card = page.getByRole("group", { name: "Turns", exact: true });
  await expect(card.getByLabel("By Best move", { exact: true })).toBeVisible({ timeout: 20_000 });
  // The filter offers what the line holds, though no move landed yet.
  const offered = page
    .getByRole("group", { name: "Balar the Lost" })
    .getByRole("button", { name: "A1 Slash" });
  await card.getByRole("button", { name: "Filter the turns" }).click();
  await expect(offered).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(offered).toBeHidden();
  await page.getByRole("button", { name: "Battle", exact: true }).click();
  await expect(page.getByLabel("By Best move", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Filter the turns" }).click();
  await expect(offered).toBeVisible();
});

test("Best move's line opens no board of a pre-play that still stands", async ({ page }) => {
  await battleWithLine(page, { store_get: storeWithTeams({}) });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle", exact: true }).click();
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  const linked = page.locator("[data-move][data-linked]");
  await expect(linked).toHaveCount(3);
  await page.getByRole("button", { name: "Let Best move play the rest", exact: true }).click();
  await expect(page.getByLabel("By Best move", { exact: true })).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[data-move^="next-"]')).toHaveCount(3);
  await expect(linked).toHaveCount(0);
});

/** A Live Arena turn writes its `[la turn]` line (docs/battle-runs.md): the
 *  clock the app assumed, the skill sent and what the recording shows the
 *  champion used — the one way to tell afterwards that a move landed. */
test("a Live Arena turn says in the log when it was played and that it landed", async ({
  page,
}) => {
  const lines: string[] = [];
  page.on("console", (m) => m.text().startsWith("[la turn]") && lines.push(m.text()));
  const snap = battleWith(2);
  snap.teams[0].units[1].skills = [
    {
      name: "Dragon Breath",
      type_id: 886401,
      cooldown: 0,
      max_cooldown: 0,
      level: 1,
      rank: 1,
      priority: 0,
      is_starter: true,
      disabled: false,
    },
  ];
  const s = store();
  await mockTauri(page, {
    overrides: {
      ...s,
      store_get: storeWithTeams(
        {
          t1: teamOf([SENNA_ID, BALAR_ID], {
            name: "Live Balar",
            battle: { plan: BALAR_PLAN, place: { t: "liveArena" } },
          }),
        },
        {
          champions: [
            { id: SENNA_ID, typeId: SENNA, name: "Senna Amberheart" },
            { id: BALAR_ID, typeId: BALAR, name: "Balar the Lost" },
          ],
        },
      ),
      battle_hud_input: { open: true, waiting: true, auto: false },
      battle_state: snap,
      hero_kit: byArg("typeId", {
        [BALAR]: [{ typeId: 886401, name: "Dragon Breath", cooldown: 0, form: 2, side: "enemy" }],
      }),
      battle_cast: { acted: true, refused: false, detail: "ok" },
      recorder_fights: [{ index: 0, started_ms: 1, turns: 2, opponent: "", stage_id: 0 }],
      recorder_history: [
        { index: 1, turn: 1, actorId: 2, actorIsPlayer: true, skillTypeId: 886401 },
      ],
    },
  });
  await play(page);
  await expect.poll(() => lines.find((l) => l.startsWith("[la turn] turn 1 "))).toBeTruthy();
  expect(
    lines.some((l) => /^\[la turn\] start · HUD \+\d+\.\ds · first turn of ours 1 seen/.test(l)),
  ).toBe(true);
  expect(lines.find((l) => l.startsWith("[la turn] turn 1 "))).toMatch(
    /^\[la turn\] turn 1 · seen \+\d+\.\ds · clock 15s · sent A1 \+\d+\.\ds · used A1 · landed$/,
  );
});
