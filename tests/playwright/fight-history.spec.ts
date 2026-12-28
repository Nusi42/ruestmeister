/**
 * The battle board's forecast and its record. They answer different questions
 * and must not be confused: the turn rail FORECASTS who acts next, the move
 * list RECORDS who already acted, with what, and what it did.
 *
 * The rail is a glance strip — one line, whatever does not fit is clipped. It
 * used to wrap, which pushed the board down every time a fast champion showed
 * up in the forecast.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { viewPastBattle } from "./picker";
import { layoutSettled } from "./settle";
import { mockTauri, readInvokeLog } from "./tauri-mock";

const SENNA = 8730;
const BALAR = 8640;

function unit(id: number, typeId: number, name: string, ownerId: number, speed: number) {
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
    stats: { Health: 10_000, Speed: speed },
    base_stats: {},
    skills: [],
    status: [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

const BATTLE = {
  in_battle: true,
  current_round: 2,
  current_turn: 3,
  active_hero_id: 1,
  active_hero_owner_id: 0,
  teams: [
    {
      index: 0,
      is_player: true,
      units: [unit(1, SENNA, "Senna Amberheart", 0, 200), unit(2, BALAR, "Balar the Lost", 0, 180)],
    },
    { index: 1, is_player: false, units: [unit(9, 5000, "Chimera", 1, 150)] },
  ],
};

/** One move row's board-change fields, empty. */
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

/** Four recorded rows: the opening boundary (the board before anyone acted,
 *  which carries no turn of its own), two casts, and one window with nothing
 *  logged. */
const HISTORY = [
  {
    index: 0,
    // The first snapshot is a boundary, not a turn: no window closed on it.
    turn: null,
    round: 1,
    actorTypeId: 0,
    actorName: null,
    actorIsPlayer: false,
    actorId: 0,
    actorOwnerId: 0,
    skillTypeId: 0,
    actorKit: [],
    ...QUIET,
  },
  {
    index: 1,
    turn: 1,
    round: 1,
    actorTypeId: SENNA,
    actorName: "Senna Amberheart",
    actorIsPlayer: true,
    actorId: 1,
    actorOwnerId: 0,
    skillTypeId: 87301,
    actorKit: [
      [87301, "Slash"],
      [87302, "Cleave"],
    ],
    ...QUIET,
    targetName: "Chimera",
    targetTypeId: 5000,
    // The cast took 4,200 off the Chimera, credited to Senna.
    deltas: [
      { ownerId: 1, id: 9, name: "Chimera", isPlayer: false, damage: 4200, heal: 0, turnMeter: 0 },
    ],
    credits: [{ ownerId: 0, id: 1, dealt: 4200, healed: 0 }],
  },
  {
    index: 2,
    turn: 2,
    round: 1,
    actorTypeId: BALAR,
    actorName: "Balar the Lost",
    actorIsPlayer: true,
    actorId: 2,
    actorOwnerId: 0,
    skillTypeId: 86402,
    actorKit: [
      [86401, "Strike"],
      [86402, "Doom Bolt"],
    ],
    ...QUIET,
    // A team fill: both allies gained 30%, so the row averages to one figure
    // rather than repeating it per champion.
    deltas: [
      { ownerId: 0, id: 1, name: "Senna", isPlayer: true, damage: 0, heal: 0, turnMeter: 30 },
      {
        ownerId: 0,
        id: 3,
        name: "Ally",
        isPlayer: true,
        damage: 0,
        heal: 0,
        turnMeter: 30,
      },
    ],
  },
  // A window whose cast log failed to read — the row still exists.
  {
    index: 3,
    turn: 3,
    round: 2,
    actorTypeId: 0,
    actorName: null,
    actorIsPlayer: false,
    actorId: 0,
    actorOwnerId: 0,
    skillTypeId: 0,
    actorKit: [],
    ...QUIET,
  },
];

test.beforeEach(async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      recorder_fights: [{ index: 0, started_ms: 1, turns: 4, opponent: "Chimera" }],
      recorder_timeline: HISTORY.map((h) => ({
        index: h.index,
        turn: h.turn,
        tick: h.index,
        round: h.round,
        unix_ms: 1,
      })),
      recorder_snapshot: BATTLE,
      recorder_board: BATTLE,
      recorder_history: HISTORY,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
});

test("the move list writes each turn down: who, what, on whom, and what it did", async ({
  page,
}) => {
  await expect(page.getByRole("group", { name: "Turns (arrow keys)" })).toBeVisible();
  // A row is the turn's SHAPE, not a sentence: the kit position the champion
  // card also uses (Senna cast A1, Balar A2), the turn, the target's FACE, and
  // what it cost. The skill's NAME and the target's belong to the hover.
  await expect(page.getByText("A1", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("A2", { exact: true }).first()).toBeVisible();
  // What the cast did rides beside it — damage, healing and the turn meter
  // it moved, each its own column.
  await expect(page.getByText("−4200").first()).toBeVisible();
  // Balar's cast filled BOTH allies by 30%: the row shows the one figure,
  // not the same number twice.
  await expect(page.getByText("30%", { exact: true }).first()).toBeVisible();
  // A turn with no recorded cast still gets its row — as a glyph, never as a
  // sentence — and each round heads its own block.
  await expect(page.getByText("no cast recorded")).toHaveCount(0);
  await expect(page.getByText("Round 2", { exact: true })).toBeVisible();
  await expect(page.getByText("Round 1", { exact: true })).toBeVisible();
  // The hover: who → whom as its title, the cast — skill NAME and all — as
  // its first line; that is the one place the name still appears.
  await page.getByText("A1", { exact: true }).first().hover();
  await expect(page.getByText("Senna Amberheart → Chimera").first()).toBeVisible();
  await expect(page.getByText("A1 Slash", { exact: true }).first()).toBeVisible();
});

test("a move and its hover mark the mastery that fired", async ({ page }) => {
  // Two of Senna's hits on the Chimera set off Giant Slayer (500163).
  const [start, cast, ...rest] = HISTORY;
  const history = [
    start,
    {
      ...cast!,
      deltas: [{ ...cast!.deltas[0]!, crit: true, procs: [[500163, 2]], byOwnerId: 0, byId: 1 }],
    },
    ...rest,
  ];
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      recorder_fights: [{ index: 0, started_ms: 1, turns: 4, opponent: "Chimera" }],
      recorder_timeline: HISTORY.map((h) => ({
        index: h.index,
        turn: h.turn,
        tick: h.index,
        round: h.round,
        unix_ms: 1,
      })),
      recorder_snapshot: BATTLE,
      recorder_board: BATTLE,
      recorder_history: history,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  // The row says it too, with the count its hover lists.
  const row = page.locator("[data-move='1']");
  await expect(row.getByRole("img", { name: "Giant Slayer", exact: true })).toBeVisible();
  await expect(row.getByText("×2", { exact: true })).toBeVisible();
  await page.getByText("A1", { exact: true }).first().hover();
  const plate = page.getByRole("tooltip");
  await expect(plate.getByText("−4200!", { exact: true })).toBeVisible();
  await expect(plate.getByRole("img", { name: "Giant Slayer", exact: true })).toBeVisible();
  await expect(plate.getByText("×2", { exact: true })).toBeVisible();
});

test("an enemy's row shows its OWN turn beside the battle's", async ({ page }) => {
  // The boss's second turn, on the battle's fourth: the clock a clan boss, a
  // Hydra and the Chimera's trials run on.
  const BOSS_ROW = {
    ...HISTORY[3],
    index: 4,
    turn: 4,
    actorName: "Chimera",
    actorId: 5,
    actorOwnerId: 1,
    actorTurn: 2,
  };
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      recorder_fights: [{ index: 0, started_ms: 1, turns: 5, opponent: "Chimera" }],
      recorder_timeline: [...HISTORY, BOSS_ROW].map((h) => ({
        index: h.index,
        turn: h.turn,
        tick: h.index,
        round: h.round,
        unix_ms: 1,
      })),
      recorder_snapshot: BATTLE,
      recorder_board: BATTLE,
      recorder_history: [...HISTORY, BOSS_ROW],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();

  const moves = page.getByRole("group", { name: "Turns (arrow keys)" });
  const row = moves.getByRole("button").filter({ hasText: /^4\s*2/ });
  await expect(row).toHaveCount(1);
  // Said in words in the row's hover; a row of ours carries no such line.
  await row.hover();
  await expect(page.getByText("Their turn 2")).toBeVisible();
});

test("what else a move did is marks on its row — and one of them even in the folded card", async ({
  page,
}) => {
  // One move that did three things: a Hydra took Senna, Balar fell, and the
  // boss's minion fell. Their Balar was hit too and STOOD: a fall names its
  // unit by key, so the mirror copy is no one fallen.
  const BUSY_ROW = {
    ...HISTORY[3],
    index: 4,
    turn: 4,
    actorName: "Chimera",
    actorId: 9,
    actorOwnerId: 1,
    devoured: [{ ownerId: 0, id: 1, isPlayer: true, name: "Senna Amberheart" }],
    deaths: [
      { ownerId: 0, id: 2, isPlayer: true, name: "Balar the Lost" },
      { ownerId: 1, id: 8, isPlayer: false, name: "Minion" },
    ],
    deltas: [
      {
        ownerId: 0,
        id: 2,
        typeId: BALAR,
        name: "Balar the Lost",
        isPlayer: true,
        damage: 100,
        heal: 0,
        turnMeter: 0,
      },
      {
        ownerId: 1,
        id: 7,
        typeId: BALAR,
        name: "Balar the Lost",
        isPlayer: false,
        damage: 100,
        heal: 0,
        turnMeter: 0,
      },
    ],
  };
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      recorder_fights: [{ index: 0, started_ms: 1, turns: 5, opponent: "Chimera" }],
      recorder_timeline: [...HISTORY, BUSY_ROW].map((h) => ({
        index: h.index,
        turn: h.turn,
        tick: h.index,
        round: h.round,
        unix_ms: 1,
      })),
      recorder_snapshot: BATTLE,
      recorder_board: BATTLE,
      recorder_history: [...HISTORY, BUSY_ROW],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  const moves = page.getByRole("group", { name: "Turns (arrow keys)" });

  // The open card has room for all three, most telling first.
  const marks = ["Devoured: Senna Amberheart", "Dead: Balar the Lost", "Dead enemies: Minion"];
  for (const m of marks) await expect(moves.getByLabel(m)).toHaveCount(1);
  // …as glyphs, never as words on the row.
  await expect(moves.getByText("devoured")).toHaveCount(0);

  // Folded, the row keeps ONE — the most telling — and its hover says the rest.
  await page.getByRole("button", { name: "Shrink the turn list" }).click();
  await expect(moves.getByLabel(marks[0])).toHaveCount(1);
  await expect(moves.getByLabel(marks[1])).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Show the full turn list" })).toBeVisible();
  // The card is still settling to its folded width when the pointer first
  // lands, and a hover that starts mid-resize may never open (a full run
  // missed it once): hover once the layout holds still.
  await layoutSettled(page);
  await moves.getByLabel(marks[0]).hover();
  const tip = page.getByRole("tooltip");
  await expect(tip.getByText(marks[1])).toBeVisible();
  await expect(tip.getByText(marks[2])).toBeVisible();
});

test("a revived champion's mark hovers with her portrait and her name in the name look", async ({
  page,
}) => {
  const REVIVE_ROW = {
    ...HISTORY[3],
    index: 4,
    turn: 4,
    revived: [{ ownerId: 0, id: 2, isPlayer: true, name: "Balar the Lost" }],
    deltas: [
      {
        ownerId: 0,
        id: 2,
        typeId: BALAR,
        name: "Balar the Lost",
        isPlayer: true,
        damage: 0,
        heal: 100,
        turnMeter: 0,
      },
    ],
  };
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      recorder_fights: [{ index: 0, started_ms: 1, turns: 5, opponent: "Chimera" }],
      recorder_timeline: [...HISTORY, REVIVE_ROW].map((h) => ({
        index: h.index,
        turn: h.turn,
        tick: h.index,
        round: h.round,
        unix_ms: 1,
      })),
      recorder_snapshot: BATTLE,
      recorder_board: BATTLE,
      recorder_history: [...HISTORY, REVIVE_ROW],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  const moves = page.getByRole("group", { name: "Turns (arrow keys)" });
  const mark = moves.getByLabel("Back in the battle: Balar the Lost");
  await expect(mark).toHaveCount(1);
  await layoutSettled(page);
  await mark.hover();
  const chip = page.getByRole("tooltip").locator("[data-champ-name]");
  await expect(chip).toContainText("Balar the Lost");
  await expect(chip.locator("img").first()).toBeVisible();
  await expect(chip.getByText("Balar the Lost", { exact: true })).toHaveCSS("font-weight", "600");
});

test("every unit a mark names shows her portrait, though the move gave her no damage row", async ({
  page,
}) => {
  // A unit that joined, was devoured or came back has no row in the move's
  // own damage list: the recorder carries her type on the unit itself.
  const unit = (id: number, name: string) => ({
    ownerId: 0,
    id,
    isPlayer: true,
    name,
    typeId: BALAR,
  });
  const ROW = {
    ...HISTORY[3],
    index: 4,
    turn: 4,
    deltas: [],
    deaths: [],
    devoured: [unit(1, "Senna Amberheart")],
    revived: [unit(2, "Balar the Lost")],
    arrived: [unit(3, "Head of Wrath"), unit(4, "Head of Envy")],
  };
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      recorder_fights: [{ index: 0, started_ms: 1, turns: 5, opponent: "Chimera" }],
      recorder_timeline: [...HISTORY, ROW].map((h) => ({
        index: h.index,
        turn: h.turn,
        tick: h.index,
        round: h.round,
        unix_ms: 1,
      })),
      recorder_snapshot: BATTLE,
      recorder_board: BATTLE,
      recorder_history: [...HISTORY, ROW],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  const moves = page.getByRole("group", { name: "Turns (arrow keys)" });
  await layoutSettled(page);
  for (const [label, names] of [
    ["Devoured: Senna Amberheart", ["Senna Amberheart"]],
    ["Back in the battle: Balar the Lost", ["Balar the Lost"]],
    ["Joined the battle: Head of Wrath, Head of Envy", ["Head of Wrath", "Head of Envy"]],
  ] as const) {
    await moves.getByLabel(label).hover();
    const chips = page.getByRole("tooltip").locator("[data-champ-name]");
    await expect(chips).toHaveCount(names.length);
    for (const [i, name] of names.entries()) {
      await expect(chips.nth(i)).toContainText(name);
      await expect(chips.nth(i).locator("img").first()).toBeVisible();
    }
    await page.mouse.move(0, 0);
  }
});

test("the card's filter narrows the list to a champion, a skill or what happened; a right-click clears it and keeps the clicked move in view", async ({
  page,
}) => {
  // A fight long enough to scroll: Senna on every turn, Balar's one Doom Bolt
  // in the middle of it.
  const LONG = Array.from({ length: 81 }, (_, i) =>
    i === 0
      ? HISTORY[0]
      : i === 40
        ? { ...HISTORY[2], index: i, turn: i }
        : { ...HISTORY[1], index: i, turn: i },
  );
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      recorder_fights: [{ index: 0, started_ms: 1, turns: LONG.length, opponent: "Chimera" }],
      recorder_timeline: LONG.map((h) => ({
        index: h.index,
        turn: h.turn,
        tick: h.index,
        round: h.round,
        unix_ms: 1,
      })),
      recorder_snapshot: BATTLE,
      recorder_board: BATTLE,
      recorder_history: LONG,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  const moves = page.getByRole("group", { name: "Turns (arrow keys)" });
  const rows = moves.locator("[data-move]");
  // The opening row and 80 turns: the list shows the turns.
  await expect(rows).toHaveCount(80);

  // Offered off the rows, as ICONS: a row per champion — the face, then the
  // skills they cast as kit slots — and the names in the hovers.
  const chip = moves.getByRole("button", { name: "Filter the turns" });
  await chip.click();
  const senna = page.getByRole("group", { name: "Senna Amberheart" });
  await expect(senna.getByRole("button", { name: "Senna Amberheart" })).toBeVisible();
  await expect(senna.getByRole("button", { name: "A1 Slash" })).toHaveText("A1");
  const bolt = page
    .getByRole("group", { name: "Balar the Lost" })
    .getByRole("button", { name: "A2 Doom Bolt" });
  // The flyout fades in: a hover that lands while it is still opening arms
  // no plate (1 run in 20 before this wait), so the pointer moves only onto
  // a flyout that has finished opening.
  await expect(page.locator(".MuiPopover-paper")).toHaveCSS("opacity", "1");
  await bolt.hover();
  await expect(page.getByRole("tooltip").getByText("A2 Doom Bolt")).toBeVisible();
  await bolt.click();

  // One move matches. The chip stays a glyph; its hover says what narrows
  // the list, and the glyph beside it is how to be rid of it.
  await expect(rows).toHaveCount(1);
  await expect(chip).toHaveText("");
  await chip.hover();
  await expect(page.getByText("Balar the Lost · A2 · Doom Bolt")).toBeVisible();
  const showAll = moves.getByRole("button", { name: "Show every turn" });
  await expect(showAll).toBeVisible();
  await page.mouse.move(0, 0);
  const balar = moves.locator('[data-move="40"]');
  await balar.click();

  // It shows every move again — with the clicked one still in view — and
  // goes, with nothing left to clear.
  await showAll.click();
  await expect(showAll).toHaveCount(0);
  await expect(rows).toHaveCount(80);
  await expect(chip).toHaveText("");
  await expect(balar).toBeInViewport();
  // Not by luck of where the list happened to stand: it is a long scroll away
  // from both ends.
  await expect(moves.locator('[data-move="1"]')).not.toBeInViewport();
  await expect(moves.locator('[data-move="80"]')).not.toBeInViewport();
});

// Hydra, Normal: its enemies are heads (`stage-lineups.json`).
const HYDRA_STAGE = 8019001;
const HEAD = 26050;

/** The Battle page over a fight whose enemies are `cast`: one turn each, in
 *  order, as [unit id, type, name, skill]. */
async function openEnemyTurns(
  page: Page,
  cast: [number, number, string, number][],
  more: { stage?: number; overrides?: Record<string, unknown> } = {},
) {
  const rows = [
    ...HISTORY.slice(0, 2),
    ...cast.map(([id, typeId, name, skill], i) => ({
      ...HISTORY[1],
      ...QUIET,
      index: i + 2,
      turn: i + 2,
      actorTypeId: typeId,
      actorName: name,
      actorIsPlayer: false,
      actorId: id,
      actorOwnerId: 1,
      skillTypeId: skill,
      actorKit: [
        [101, "Bite"],
        [102, "Roar"],
      ],
    })),
  ];
  const units = new Map(cast.map(([id, typeId, name]) => [id, unit(id, typeId, name, 1, 150)]));
  const board = {
    ...BATTLE,
    ...(more.stage && {
      setup: {
        random_seed: 0,
        stage_id: more.stage,
        multiplier: 1,
        engine_version: 0,
        warmup_random_count: null,
      },
    }),
    teams: [BATTLE.teams[0], { index: 1, is_player: false, units: [...units.values()] }],
  };
  await mockTauri(page, {
    overrides: {
      battle_state: board,
      recorder_fights: [{ index: 0, started_ms: 1, turns: rows.length, opponent: "Enemy" }],
      recorder_timeline: rows.map((h) => ({
        index: h.index,
        turn: h.turn,
        tick: h.index,
        round: h.round,
        unix_ms: 1,
      })),
      recorder_snapshot: board,
      recorder_board: board,
      recorder_history: rows,
      ...more.overrides,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  const moves = page.getByRole("group", { name: "Turns (arrow keys)" });
  await expect(moves.locator("[data-move]")).toHaveCount(cast.length + 1);
  await moves.getByRole("button", { name: "Filter the turns" }).click();
  return moves.locator("[data-move]");
}

test("the filter lists a Hydra head once, however often it grew back", async ({ page }) => {
  const rows = await openEnemyTurns(
    page,
    [
      [9, HEAD, "Head of Decay", 102],
      [10, 26100, "Head of Blight", 101],
      [11, HEAD, "Head of Decay", 101],
      [12, HEAD, "Head of Decay", 102],
    ],
    { stage: HYDRA_STAGE },
  );
  const decay = page.getByRole("group", { name: "Head of Decay" });
  await expect(decay).toHaveCount(1);
  await expect(page.getByRole("group", { name: "Head of Blight" })).toHaveCount(1);
  // Every skill any of them cast, once, in kit order.
  await expect(decay.getByRole("button")).toHaveText(["", "A1", "A2"]);
  // A pick matches the fallen head's turns and its successors' alike.
  await decay.getByRole("button", { name: "A2 Roar" }).click();
  await expect(rows).toHaveCount(2);
  await page.getByRole("button", { name: "Filter the turns" }).click();
  await decay.getByRole("button", { name: "Head of Decay" }).click();
  await expect(rows).toHaveCount(3);
});

test("the filter lists a boss's summons once and two fielded copies apart", async ({ page }) => {
  const rows = await openEnemyTurns(
    page,
    [
      [9, 5000, "Skavag", 101],
      [10, 5010, "Spiderling", 101],
      [11, 5010, "Spiderling", 101],
      [12, BALAR, "Balar the Lost", 101],
      [13, BALAR, "Balar the Lost", 101],
    ],
    {
      overrides: {
        hero_summons: { 5000: [{ typeId: 5010, slotsLimit: 4, inheritsOwnerLevel: true }] },
      },
    },
  );
  await expect(page.getByRole("group", { name: "Spiderling" })).toHaveCount(1);
  const copies = page.getByRole("group", { name: "Balar the Lost" });
  await expect(copies).toHaveCount(2);
  await copies.first().getByRole("button", { name: "Balar the Lost" }).click();
  await expect(rows).toHaveCount(1);
});

test("the stats fold's trial grid stands on the list's own lines", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      battle_trials: Array.from({ length: 27 }, (_, i) => ({
        id: 8000601 + i,
        started: i === 0,
        progress: i === 0 ? 100 : 0,
        target: 100,
        based_on_damage: true,
        completed_on_turn: i === 0 ? 7 : null,
      })),
      recorder_fights: [{ index: 0, started_ms: 1, turns: 4, opponent: "Chimera" }],
      recorder_timeline: HISTORY.map((h) => ({
        index: h.index,
        turn: h.turn,
        tick: h.index,
        round: h.round,
        unix_ms: 1,
      })),
      recorder_snapshot: BATTLE,
      recorder_board: BATTLE,
      recorder_history: HISTORY,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await page.getByRole("button", { name: "Show the battle's stats" }).click();
  const moves = page.getByRole("group", { name: "Turns (arrow keys)" });
  const x = async (l: ReturnType<typeof moves.locator>) => {
    const b = await l.boundingBox();
    if (!b) throw new Error("not laid out");
    return Math.round(b.x);
  };
  // The first trial's cells start where the rows' actor faces stand: the fold
  // and the list under it read as one table.
  const face = moves.locator('[data-move="1"] img').first();
  const cell = moves.getByTestId("trial-cell").first();
  expect(await x(cell)).toBe(await x(face));
});

test("the list starts with turn one, whose board is the one before anyone acted", async ({
  page,
}) => {
  // The recorder's opening row (no turn: the board before anyone acted) is no
  // row of the list — a row shows the board its turn STARTS on, so turn one's
  // own row already shows that board.
  const moves = page.getByRole("group", { name: "Turns (arrow keys)" });
  const rows = moves.locator("[data-move]");
  await expect(rows.first()).toHaveAttribute("data-move", "1");
  await expect(moves.locator('[data-move="0"]')).toHaveCount(0);
  // Senna acted on turn 1, and her row says so.
  const senna = page.getByText("A1", { exact: true }).first().locator("..");
  await expect(senna.getByText("1", { exact: true })).toBeVisible();
  // A click on it asks for the board turn one starts on: row 1's.
  await senna.click();
  await expect
    .poll(async () =>
      (await readInvokeLog(page))
        .filter((c) => c.command === "recorder_board")
        .map((c) => c.args.row),
    )
    .toContain(1);
});

test("clicking a move shows that turn, and Live is the way back", async ({ page }) => {
  // The turn is picked in the MOVES card, which is the one surface with a row
  // per turn. The bar's chevrons walk the battles now,
  // so "am I detached from live" is read off the Live toggle itself.
  const live = page.getByRole("button", { name: "Live" });
  await page.getByText("A1", { exact: true }).first().click();
  await expect(live).toHaveAttribute("aria-pressed", "false");
  await live.click();
  await expect(live).toHaveAttribute("aria-pressed", "true");
});

test("the moves card steps turns with the arrow keys", async ({ page }) => {
  // THE LIST IS OLDEST FIRST until its order is turned, so ↓ is the NEWER
  // turn — the higher index. The cursor ring is painted by the focused pane on the current row, the shared
  // idiom the champion table and the gear grid already use.
  const cursor = page.locator('[data-cursor="true"]');
  // A click seeds the cursor AND lands focus on the pane, which is what makes
  // the arrows work straight afterwards.
  await page.getByText("A1", { exact: true }).first().click();
  await expect(cursor).toHaveCount(1);

  // THE PANE must hold focus, or the keys reach the body and nothing happens.
  // Asserted rather than assumed: two earlier cuts of this test failed with
  // the cursor frozen, and "the handler never ran" and "the handler ran but
  // the row did not follow" look identical from the outside.
  // THE PANE must hold focus, or the keys reach the body and nothing happens.
  // Asserted rather than assumed: the cursor froze through several plausible
  // fixes, and "the handler never ran" is indistinguishable from "the handler
  // ran and the row did not follow" without looking at this.
  // The MOVES pane specifically, BY ITS NAME — this page carries twenty
  // focusable nodes, nineteen of them MUI buttons, so "inside something
  // focusable" would pass on the wrong element. It used to be identified as
  // "the focusable ancestor that scrolls", which stopped meaning the pane the
  // moment the list took over its own scrolling.
  await expect(page.getByRole("group", { name: "Turns (arrow keys)" })).toBeFocused();

  // ↓ goes from the clicked turn 1 to turn 2.
  const before = (await cursor.textContent()) ?? "";
  await page.keyboard.press("ArrowDown");
  // The turn on screen CHANGED — proven at the backend seam, not by the paint:
  // a new row re-keys the board read, so a key that moved the state shows
  // up as a `recorder_board` for another row.
  await expect
    .poll(
      async () => (await readInvokeLog(page)).filter((c) => c.command === "recorder_board").length,
    )
    .toBeGreaterThan(1);
  await expect(cursor).not.toHaveText(before);
  // …and ↑ comes back to it: up is OLDER.
  await page.keyboard.press("ArrowUp");
  await expect(cursor).toHaveText(before);

  // Home is the top of the list as drawn: turn one, the state before anyone
  // acted. There is no row above it.
  const live = page.getByRole("button", { name: "Live" });
  await page.keyboard.press("Home");
  await expect(cursor).toHaveAttribute("data-move", "1");
  await expect(live).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("ArrowUp");
  await expect(cursor).toHaveAttribute("data-move", "1");
  // End is past the newest turn, which is now: Live, no turn's start.
  await page.keyboard.press("End");
  await expect(cursor).toHaveCount(0);
  await expect(live).toHaveAttribute("aria-pressed", "true");
});

test("a finished fight shows the game's own per-champion numbers on its last turn", async ({
  page,
}) => {
  // The result screen's table, read by the recorder when the fight ended:
  // on the final turn the cards show THESE, not the move list's credits.
  await mockTauri(page, {
    overrides: {
      battle_state: { ...BATTLE, in_battle: false, teams: [] },
      recorder_fights: [
        {
          index: 0,
          started_ms: 1,
          turns: 4,
          opponent: "Chimera",
          result: [
            {
              entity_id: 16,
              base_type_id: SENNA,
              dealt: 5550,
              taken: 5853,
              healed: 911,
              dead: true,
            },
            { entity_id: 2, base_type_id: BALAR, dealt: 2514, taken: 1955, healed: 0, dead: true },
          ],
        },
      ],
      // The PICKER's own source: its menu is built from the digests, not from
      // the recorder's fight list, and choosing the fight there is the only
      // way onto a finished board now (see the click below).
      recorder_digests: [
        {
          key: "k",
          startedMs: Date.now(),
          turns: 4,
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
        },
      ],
      recorder_timeline: HISTORY.map((h) => ({
        index: h.index,
        turn: h.turn,
        tick: h.index,
        round: h.round,
        unix_ms: 1,
      })),
      recorder_snapshot: BATTLE,
      recorder_board: BATTLE,
      recorder_history: HISTORY,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  // Live shows the STAGING view once a fight is over,
  // so the finished fight is chosen in the picker — there is no board on
  // screen to click a move in.
  await viewPastBattle(page, "Chimera");
  await expect(page.getByText("5550", { exact: true })).toBeVisible();
  await expect(page.getByText("911", { exact: true })).toBeVisible();
});

test("a turn is the battle state it STARTS on, and the last row is the end", async ({ page }) => {
  // Turn 1's cast deals 4,200; 500 of turn 2's 900 ticked before its
  // champion could choose, so the state turn 2 starts on holds them.
  const [start, cast, second, last] = HISTORY;
  const dealt = (n: number) => [{ ownerId: 0, id: 1, dealt: n, healed: 0 }];
  const history = [
    start,
    cast,
    {
      ...second!,
      credits: dealt(900),
      opening: { ...second!, skillTypeId: 0, credits: dealt(500) },
    },
    last,
  ];
  await mockTauri(page, {
    overrides: {
      battle_state: { ...BATTLE, in_battle: false, teams: [] },
      recorder_fights: [
        {
          index: 0,
          started_ms: 1,
          turns: 4,
          opponent: "Chimera",
          won: false,
        },
      ],
      // The PICKER's own source: its menu is built from the digests, not from
      // the recorder's fight list, and choosing the fight there is the only
      // way onto a finished board now (see the click below).
      recorder_digests: [
        {
          key: "k",
          startedMs: Date.now(),
          turns: 4,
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
        },
      ],
      recorder_timeline: HISTORY.map((h) => ({
        index: h.index,
        turn: h.turn,
        tick: h.index,
        round: h.round,
        unix_ms: 1,
      })),
      recorder_snapshot: BATTLE,
      recorder_board: BATTLE,
      recorder_history: history,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  // Live shows the STAGING view once a fight is over,
  // so the finished fight is chosen in the picker — there is no board on
  // screen to click a move in.
  await viewPastBattle(page, "Chimera");
  const end = page.getByTestId("move-ending");
  const boards = async () =>
    (await readInvokeLog(page))
      .filter((c) => c.command === "recorder_board")
      .map((c) => (c.args as { row: number }).row);
  const senna = page.getByText(/^(4200|4700|5100)$/);
  // It opens on its end, one past the last row, with everything counted.
  await expect(end).toHaveAttribute("aria-pressed", "true");
  await expect(end).toHaveText("Lost on turn 3.");
  await expect(senna).toHaveText("5100");
  expect((await boards()).at(-1)).toBe(4);
  // Turn 2 starts with turn 1 behind it, and with what ticked before it.
  await page.locator("[data-move='2']").click();
  await expect(end).toHaveAttribute("aria-pressed", "false");
  await expect(senna).toHaveText("4700");
  expect((await boards()).at(-1)).toBe(2);
  // Turn 1 starts with nothing done.
  await page.locator("[data-move='1']").click();
  await expect(senna).toHaveCount(0);
  await end.click();
  await expect(end).toHaveAttribute("aria-pressed", "true");
  await expect(senna).toHaveText("5100");
});

test("the turn-order rail stays on ONE line", async ({ page }) => {
  const rail = page.getByText("Turn order", { exact: true }).locator("..");
  await expect(rail).toBeVisible();

  // Every badge shares the row's vertical centre: a wrapped rail would put
  // some of them on a second line, which is the regression this guards.
  const box = await rail.boundingBox();
  expect(box, "the rail must be measurable").toBeTruthy();
  // One row of ~24px badges; a second line would roughly double this.
  expect(box!.height).toBeLessThan(48);
});
