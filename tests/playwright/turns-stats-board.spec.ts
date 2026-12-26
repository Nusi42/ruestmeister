/**
 * THE TURNS CARD'S STATS AND THE PRE-PLAYED BOARD.
 *
 * The stats show the battle so far OR what is pre-played — a view switch,
 * never the two side by side — and a champion opens into its skills: casts,
 * what each cast did, how many of its debuffs landed; and how many debuffs
 * the champion shrugged off. A move pre-played puts the board it was
 * decided on onto the Battle page's own board, framed, with the way back.
 */
import { expect, test } from "./fixtures";
import {
  advancesPerCall,
  heroRow,
  mockTauri,
  readInvokeLog,
  slow,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";

const SENNA = 8730;
const SENNA_ID = 70;
const A1 = 82501;
const A2 = 82502;

function unit(id: number, typeId: number, name: string, player: boolean, hp = 10_000) {
  const skills = (player ? [A1, A2] : [typeId * 10 + 1]).map((type_id, i) => ({
    name: `Skill ${i + 1}`,
    type_id,
    cooldown: 0,
    max_cooldown: 0,
    level: 1,
    rank: 1,
    priority: 0,
    is_starter: i === 0,
    disabled: false,
  }));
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
    hp,
    damage_taken: 0,
    turn_count: 0,
    turn_meter: 0,
    stats: { Health: 10_000, Speed: 150 },
    base_stats: {},
    skills,
    kit_skill_ids: skills.map((s) => s.type_id),
    status: [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

/** Our Lady Mikage is up against a Mountain King. */
function battle(mikageHp: number, acting = 1) {
  return {
    in_battle: true,
    current_round: 1,
    current_turn: 1,
    active_hero_id: acting,
    active_hero_owner_id: acting === 5 ? 1 : 0,
    teams: [
      { index: 0, is_player: true, units: [unit(1, 8250, "Lady Mikage", true, mikageHp)] },
      { index: 1, is_player: false, units: [unit(5, 4270, "Mountain King", false)] },
    ],
  };
}
const LIVE = battle(10_000);

/** A debuff placed on `on` by `by` (exact rows carry who placed it). */
function debuff(on: "us" | "them", resisted: boolean) {
  const us = { owner: 0, id: 1, type: 8250 };
  const them = { owner: 1, id: 5, type: 4270 };
  const [target, by] = on === "them" ? [them, us] : [us, them];
  return {
    unitName: on === "them" ? "Mountain King" : "Lady Mikage",
    unitIsPlayer: on === "us",
    unitTypeId: target.type,
    unitOwnerId: target.owner,
    unitId: target.id,
    kind: "DecreaseDefence",
    name: "Decrease DEF",
    typeId: 1,
    turns: 2,
    resisted,
    byOwnerId: by.owner,
    byId: by.id,
    byTypeId: by.type,
    byName: null,
  };
}

function row(
  index: number,
  ours: boolean,
  skillTypeId: number,
  dealt: number,
  applied: ReturnType<typeof debuff>[] = [],
) {
  return {
    index,
    exact: true,
    turn: index + 1,
    round: 1,
    actorTypeId: ours ? 8250 : 4270,
    actorName: ours ? "Lady Mikage" : "Mountain King",
    actorIsPlayer: ours,
    actorId: ours ? 1 : 5,
    actorOwnerId: ours ? 0 : 1,
    skillTypeId,
    actorKit: ours
      ? [
          [A1, "Skill 1"],
          [A2, "Skill 2"],
        ]
      : [[42701, "Slam"]],
    targetName: ours ? "Mountain King" : "Lady Mikage",
    targetTypeId: ours ? 4270 : 8250,
    skipped: false,
    deltas: [],
    credits: dealt ? [{ ownerId: ours ? 0 : 1, id: ours ? 1 : 5, dealt, healed: 0 }] : [],
    applied,
    expired: [],
    deaths: [],
  };
}

/** Mikage: A1 twice (1000 + 3000), A2 once with two debuffs of which one
 *  stuck; the boss's one debuff on her, shrugged off. */
const HISTORY = [
  row(0, true, A1, 1000),
  row(1, false, 42701, 500, [debuff("us", true)]),
  row(2, true, A1, 3000),
  row(3, true, A2, 2000, [debuff("them", false), debuff("them", true)]),
];

const RECORDED = {
  battle_state: LIVE,
  battle_trials: [],
  recorder_fights: [{ index: 0, started_ms: 1, turns: 4, moves: 4, opponent: "Mountain King" }],
  recorder_timeline: HISTORY.map((h) => ({
    index: h.index,
    turn: h.turn,
    tick: h.index,
    round: 1,
    unix_ms: 1,
  })),
  recorder_snapshot: LIVE,
  recorder_board: LIVE,
  recorder_history: HISTORY,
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

/** A team with a plan on screen, and a shadow that plays three moves: ours
 *  (its board kept), the boss's, ours again (its board kept — Mikage hurt). */
const PLAYED_AHEAD = {
  store_get: storeWithTeams(
    { t1: teamOf([SENNA_ID], { name: "Crew", battle: { plan: [{ kind: "auto", id: "p1" }] } }) },
    // Crew fields the champion on the board: during a battle by hand the Run
    // card lists only the teams fighting it.
    { champions: [{ id: SENNA_ID, typeId: 8250, name: "Lady Mikage" }] },
  ),
  hero_search: [heroRow(SENNA, "Senna Amberheart", "Sacred Order", "spirit", "legendary")],
  battle_state: LIVE,
  battle_trials: [],
  recorder_fights: [],
  shadow_estimates: [],
  shadow_open: { ...STAND, rows: [], stop: "ours", snapshot: LIVE },
  shadow_advance: advancesPerCall([
    {
      ...STAND,
      rows: [row(0, true, A1, 1000), row(1, false, 42701, 500)],
      stop: "ours",
      snapshot: battle(4_000),
    },
    {
      ...STAND,
      rows: [row(2, true, A2, 2000)],
      stop: "end",
      turn: 3,
      finished: true,
      won: true,
      snapshot: null,
    },
  ]),
};

type Page = Parameters<Parameters<typeof test>[2]>[0]["page"];

async function pickCrew(page: Page) {
  await page.getByRole("button", { name: "Pick a team", exact: true }).click();
  await page.getByRole("menuitem", { name: /Crew/ }).first().click();
}

test("a champion opens into its skills: casts, each, landed, and what it resisted", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: RECORDED });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await page.getByRole("button", { name: "Show the battle's stats" }).click();

  // One view at a time: nothing is pre-played, so that tab is dead.
  await expect(page.getByRole("tab", { name: "So far" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Pre-played" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );

  // The boss's debuff she shrugged off, on her own line.
  await expect(page.getByTestId("stats-resisted")).toHaveText("1");

  const mikage = page.getByTestId("stats-unit");
  await expect(mikage).toHaveAttribute("aria-expanded", "false");
  await mikage.click();
  await expect(mikage).toHaveAttribute("aria-expanded", "true");
  const lines = page.getByTestId("stats-skill");
  await expect(lines).toHaveCount(2);
  // "Each" is per cast of THAT skill.
  await expect(lines.nth(0)).toContainText("×2 · 2000 each");
  await expect(lines.nth(1)).toContainText("×1 · 2000 each");
  // One of A2's two debuffs on the boss stuck.
  await expect(lines.nth(1).getByTestId("stats-landed")).toHaveText("50%");

  // Its right-click is its menu: this one, or all of them.
  await mikage.click({ button: "right" });
  await page.getByRole("menuitem", { name: /Collapse all of them/ }).click();
  await expect(mikage).toHaveAttribute("aria-expanded", "false");
  await expect(lines).toHaveCount(0);
});

test("switching pre-play on shows what it plays", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: PLAYED_AHEAD });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await pickCrew(page);
  await page.getByRole("button", { name: "Show the battle's stats" }).click();
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  await expect(page.getByLabel("By the plan", { exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Pre-played" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  // Mikage's two moves ahead: 1000 + 2000.
  await expect(page.getByTestId("stats-unit")).toContainText("3000");
});

test("the graph says when nothing is played yet, and draws the pre-played turns", async ({
  page,
}) => {
  // An empty graph says so in its middle; the turns
  // pre-played run on past now as a fainter line.
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: PLAYED_AHEAD });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await pickCrew(page);
  await page.getByRole("button", { name: "Show the graph" }).click();
  await expect(page.getByTestId("pace-empty")).toHaveText("No turns yet.");
  await expect(page.getByTestId("pace-played")).toHaveCount(0);
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  await expect(page.getByTestId("pace-played")).toBeAttached();
  await expect(page.getByTestId("pace-empty")).toHaveCount(0);
  const graph = page.getByRole("img", { name: "The battle so far, turn by turn" });
  const box = (await graph.boundingBox())!;
  await page.mouse.move(box.x + box.width - 12, box.y + box.height / 2);
  const readout = page.getByTestId("pace-readout");
  await expect(readout).toContainText("Pre-played");
  await expect(readout).toContainText("3000");
});

test("a move pre-played puts the board it was decided on onto the page", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      ...PLAYED_AHEAD,
      damage_estimates: [
        {
          skillTypeId: A1,
          skillName: "Skill 1",
          bookMultiplier: 1,
          perTarget: [
            {
              min: 7000,
              max: 9000,
              partial: false,
              effects: [],
              affinity: null,
              defShred: 0,
              dmgAmp: 1,
              unmodeled: [],
            },
          ],
        },
      ],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await pickCrew(page);
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  await expect(page.getByLabel("By the plan", { exact: true })).toBeVisible();

  const banner = page.getByTestId("ahead-board-banner");
  await expect(banner).toHaveCount(0);

  // Our second move: the board as her turn starts — Mikage hurt.
  await page.locator('[data-move="next-2"]').click();
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("Turn 3, round 1");
  await expect(page.locator("[data-ahead-board]")).toBeVisible();
  // Its enemy portrait carries the formula's numbers, read off THAT board
  // — the shadow is not built at a turn pre-played.
  await page.locator("[data-ahead-board]").getByRole("img", { name: "Mo", exact: true }).hover();
  await expect(page.getByRole("tooltip").getByText(/^A1 Skill 1 · 7000–9000/)).toBeVisible();
  const read = (await readInvokeLog(page)).filter((c) => c.command === "damage_estimates");
  expect(read.some((c) => (c.args.attacker as { hp: number }).hp === 4_000)).toBe(true);

  // The boss's move shows the next board kept: the same one.
  await page.locator('[data-move="next-1"]').click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: /Show the next battle state/ })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Back to now/ })).toBeVisible();
  await page.getByRole("menuitem", { name: /Back to now/ }).click();
  await expect(banner).toHaveCount(0);

  // The arrows in the banner walk the kept boards; Back to now leaves them.
  await page.locator('[data-move="next-0"]').click();
  await expect(banner).toContainText("Turn 1, round 1");
  await page.getByRole("button", { name: "Later pre-played battle state" }).click();
  await expect(banner).toContainText("Turn 3, round 1");
  await page.getByRole("button", { name: "Back to now" }).click();
  await expect(banner).toHaveCount(0);
  await expect(page.locator("[data-ahead-board]")).toHaveCount(0);
});

test("a move pre-played opens its board while the rest is still being played", async ({ page }) => {
  // The moves that came in are clickable at once —
  // waiting for the whole fight to be pre-played first was dead time.
  const [first, last] = (PLAYED_AHEAD.shadow_advance as { rows: unknown[] }).rows;
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: { ...PLAYED_AHEAD, shadow_advance: advancesPerCall([first, slow(last, 4000)]) },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await pickCrew(page);
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();

  const banner = page.getByTestId("ahead-board-banner");
  await page.locator('[data-move="next-0"]').click();
  await expect(banner).toContainText("Turn 1, round 1");
  // Opened while the last move is still being played — and it stays up
  // once that move is in.
  await expect(page.locator('[data-move="next-2"]')).toHaveCount(0);
  await expect(page.locator('[data-move="next-2"]')).toBeVisible({ timeout: 10_000 });
  await expect(banner).toContainText("Turn 1, round 1");
});

test("the stats show whole, their total under their rows; the moves give way", async ({ page }) => {
  // A short window: one champion opened is already taller than half the card.
  await page.setViewportSize({ width: 1500, height: 440 });
  await mockTauri(page, { overrides: RECORDED });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await page.getByRole("button", { name: "Show the battle's stats" }).click();
  await page.getByTestId("stats-unit").click();
  const card = page.getByRole("group", { name: "Turns (arrow keys)" });
  const scroll = page.getByTestId("stats-scroll");
  // Never a box of its own that cuts a row under the total.
  expect(await scroll.evaluate((el) => el.scrollHeight > el.clientHeight + 1)).toBe(false);
  const cardBox = (await card.boundingBox())!;
  const total = (await page.getByText("Total", { exact: true }).boundingBox())!;
  expect(total.y + total.height).toBeLessThanOrEqual(cardBox.y + cardBox.height);
});

test("stats opened over moves pre-played, with no tab picked yet, open on them", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  // Landed moves too, so So far can be picked.
  await mockTauri(page, { overrides: { ...PLAYED_AHEAD, ...RECORDED, battle_state: LIVE } });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await pickCrew(page);
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  await expect(page.getByLabel("By the plan", { exact: true })).toBeVisible();
  // The stats were closed while it pre-played: their first opening leads
  // with what was played.
  await page.getByRole("button", { name: "Show the battle's stats" }).click();
  await expect(page.getByRole("tab", { name: "Pre-played" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  // A pick is kept: closed and opened again, So far stays.
  await page.getByRole("tab", { name: "So far" }).click();
  await page.getByRole("button", { name: "Hide the battle's stats" }).click();
  await page.getByRole("button", { name: "Show the battle's stats" }).click();
  await expect(page.getByRole("tab", { name: "So far" })).toHaveAttribute("aria-selected", "true");
});

test("a landed move clicked keeps the moves pre-played and the press alive", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: { ...PLAYED_AHEAD, ...RECORDED, battle_state: LIVE } });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await pickCrew(page);
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  await expect(page.locator('[data-move="next-2"]')).toBeVisible();

  // A look back at a landed move: it once took the
  // play-ahead off the list and left the press dead until Live was found.
  await page.locator('[data-move="1"]').click();
  await expect(page.getByLabel("By the plan", { exact: true })).toBeVisible();
  await expect(page.locator('[data-move="next-2"]')).toBeVisible();
  const press = page.getByRole("button", { name: "Stop pre-playing" });
  await expect(press).toBeEnabled();
  await expect(page.getByText("No battle in progress.")).toHaveCount(0);
});

test("a board pre-played puts the stats where it stands", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: PLAYED_AHEAD });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await pickCrew(page);
  await page.getByRole("button", { name: "Show the battle's stats" }).click();
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  // Mikage's two moves ahead: 1000 + 2000.
  await expect(page.getByTestId("stats-unit")).toContainText("3000");

  // Her second move's board: Played
  // ahead stays where the play-ahead ends, and So far is the battle up to
  // the board — before her second move — in the play-ahead's accent.
  await page.locator('[data-move="next-2"]').click();
  await expect(page.getByTestId("ahead-board-banner")).toBeVisible();
  await expect(page.getByTestId("stats-unit")).toContainText("3000");
  await page.getByRole("tab", { name: "So far" }).click();
  await expect(page.getByTestId("stats-unit")).toContainText("1000");
  // The boss's row can be picked too: So far counts its move, and the board
  // is the next one kept.
  await page.locator('[data-move="next-1"]').click();
  await expect(page.getByTestId("ahead-board-banner")).toBeVisible();
  await expect(page.getByTestId("stats-unit")).toContainText("1000");
  await page.getByRole("tab", { name: "Pre-played" }).click();
  await expect(page.getByTestId("stats-unit")).toContainText("3000");
  // Back to now: the stats are the live battle's again.
  await page.getByRole("button", { name: "Back to now" }).click();
  await expect(page.getByRole("tab", { name: "So far" })).toHaveAttribute("aria-disabled", "true");
});

test("a running battle with no picker open plays as the saved team of its champions", async ({
  page,
}) => {
  // Mid-fight the page matched nobody, since the
  // match read only the picker — and the first build of the board's match
  // set state on every render and blacked the page out.
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams(
        { t1: teamOf([71], { name: "Mikage crew" }) },
        { champions: [{ id: 71, typeId: 8250, name: "Lady Mikage" }] },
      ),
      battle_state: {
        ...LIVE,
        setup: {
          random_seed: 0,
          stage_id: 4019021,
          multiplier: 1,
          engine_version: 0,
          warmup_random_count: null,
        },
      },
      battle_trials: [],
      recorder_fights: [],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await expect(page.getByText("Mikage crew").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Pre-play", exact: true })).toBeEnabled();
});

test("the graph opens beside the stats and reads what landed, turn by turn", async ({ page }) => {
  // A second tile, right of the stats one, opens the
  // pace graph; the readout in its corner says what the line says.
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: RECORDED });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await page.getByRole("button", { name: "Show the graph" }).click();
  const graph = page.getByRole("img", { name: "The battle so far, turn by turn" });
  await expect(graph).toBeVisible();
  // The views and whose line, as the Turns card's own controls.
  await expect(page.getByRole("button", { name: "Damage", exact: true })).toBeVisible();
  // Pointing at the far right reads the whole fight so far: 6000 dealt.
  const box = (await graph.boundingBox())!;
  await page.mouse.move(box.x + box.width - 12, box.y + box.height / 2);
  await expect(page.getByTestId("pace-readout")).toContainText("6000");
  await page.mouse.move(4, 4);
  await expect(page.getByTestId("pace-readout")).toHaveCount(0);
  // The tile is a toggle: pressed again, the graph is gone.
  await page.getByRole("button", { name: "Hide the graph" }).click();
  await expect(graph).toHaveCount(0);
});

/** A Chimera fight ten boss turns in. */
const CHIMERA_STAGE = 13019001;
function chimeraAt() {
  const rows = Array.from({ length: 20 }, (_, i) => {
    const ours = i % 2 === 0;
    const r = row(i, ours, ours ? A1 : 42701, ours ? 1000 + i * 50 : 0);
    return { ...r, actorTurn: ours ? 0 : (i + 1) / 2 };
  });
  const live = { ...battle(10_000), current_turn: 20, setup: { stage_id: CHIMERA_STAGE } };
  return { rows, live };
}

test("a boss fight's graph draws the guess to its end, and reads it past now", async ({ page }) => {
  // At a long boss fight the line goes on dashed to
  // where the fight ends (Chimera: its 65th boss turn), from this fight's
  // own pace alone and always drawn; past now the readout says "at this
  // pace" and every figure wears "≈". The forms are the game's own order.
  const { rows, live } = chimeraAt();
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      ...RECORDED,
      battle_state: live,
      recorder_snapshot: live,
      recorder_board: live,
      recorder_history: rows,
      recorder_timeline: rows.map((h) => ({
        index: h.index,
        turn: h.turn,
        tick: h.index,
        round: 1,
        unix_ms: 1,
      })),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await page.getByRole("button", { name: "Show the graph" }).click();
  const graph = page.getByRole("img", { name: "The battle so far, turn by turn" });
  await expect(graph).toBeVisible();
  await expect(page.getByTestId("pace-form").first()).toBeAttached();
  const box = (await graph.boundingBox())!;
  await page.mouse.move(box.x + box.width - 14, box.y + box.height / 2);
  const readout = page.getByTestId("pace-readout");
  await expect(readout).toContainText("at this pace");
  await expect(readout).toContainText("≈");
  // The band: how much this fight's last turns varied.
  await expect(readout).toContainText(" – ");
  await expect(page.getByTestId("pace-band")).toBeAttached();
  // The end, one line under the graph; its hover names the turn: Chimera
  // ends on its 65th boss turn.
  const end = page.getByTestId("pace-end");
  await expect(end).toContainText("≈");
  await expect(end).not.toContainText("turn");
  await end.hover();
  await expect(page.getByRole("tooltip").filter({ hasText: "boss turn 65" })).toBeVisible();
  // Off, the plot shows only the turns so far; the line under it still
  // says where the battle ends, in the same place.
  const at = await end.boundingBox();
  await page.getByRole("button", { name: "To the battle's end" }).click();
  await expect(page.getByTestId("pace-band")).toHaveCount(0);
  await expect(end).toContainText("≈");
  expect(await end.boundingBox()).toEqual(at);
});

test("the World Boss's marks never draw their labels over each other", async ({ page }) => {
  // 25 boss turns: past all three steps of its passive (SSOT `bossPhases`).
  const rows = Array.from({ length: 50 }, (_, i) => {
    const ours = i % 2 === 0;
    const r = row(i, ours, ours ? A1 : 42701, ours ? 1000 : 0);
    return { ...r, actorTurn: ours ? 0 : (i + 1) / 2 };
  });
  const live = { ...battle(10_000), current_turn: 50, setup: { stage_id: 15019001 } };
  await mockTauri(page, {
    overrides: {
      ...RECORDED,
      battle_state: live,
      recorder_snapshot: live,
      recorder_board: live,
      recorder_history: rows,
      recorder_timeline: rows.map((h) => ({
        index: h.index,
        turn: h.turn,
        tick: h.index,
        round: 1,
        unix_ms: 1,
      })),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await page.getByRole("button", { name: "Show the graph" }).click();
  const graph = page.getByRole("img", { name: "The battle so far, turn by turn" });
  const labels = page.getByTestId("pace-phase");
  await expect(labels).toHaveText(["Stats up", "Stats up more", "Damage up more"]);
  await expect(async () => {
    const frame = (await graph.boundingBox())!;
    const boxes = await Promise.all(
      (await labels.all()).map(async (l) => (await l.boundingBox())!),
    );
    for (const [i, a] of boxes.entries()) {
      expect(a.x).toBeGreaterThanOrEqual(frame.x);
      expect(a.x + a.width).toBeLessThanOrEqual(frame.x + frame.width);
      for (const b of boxes.slice(i + 1)) {
        const apart =
          a.x + a.width <= b.x || b.x + b.width <= a.x || Math.abs(a.y - b.y) >= a.height - 3;
        expect(apart).toBe(true);
      }
    }
  }).toPass();
});

test("a boss fight's guess goes on from where the pre-play stopped", async ({ page }) => {
  // The pre-played turns are read like played ones,
  // so before any turn has landed a pre-play alone says where the damage
  // ends. Chimera: the boss's turns ride on its rows.
  const { rows } = chimeraAt();
  const live = { ...LIVE, setup: { stage_id: CHIMERA_STAGE } };
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      ...PLAYED_AHEAD,
      battle_state: live,
      shadow_open: { ...STAND, rows: [], stop: "ours", snapshot: live },
      shadow_advance: advancesPerCall([
        { ...STAND, rows, stop: "end", turn: 21, finished: false, snapshot: null },
      ]),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await pickCrew(page);
  await page.getByRole("button", { name: "Show the graph" }).click();
  const end = page.getByTestId("pace-end");
  await expect(end).toBeEmpty();
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  await expect(page.getByTestId("pace-played")).toBeAttached();
  await expect(end).toContainText("≈");
  await expect(page.getByTestId("pace-band")).toBeAttached();
  // Off, only the turns so far: the pre-played stretch goes with the guess,
  // while the line under the graph still says where the battle ends.
  await page.getByRole("button", { name: "To the battle's end" }).click();
  await expect(page.getByTestId("pace-played")).toHaveCount(0);
  await expect(page.getByTestId("pace-band")).toHaveCount(0);
  await expect(end).toContainText("≈");
});

test("the graph's pop-out tile opens its own window", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: RECORDED });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await page.getByRole("button", { name: "Show the graph" }).click();
  await page.getByRole("button", { name: "Open the graph in its own window" }).click();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "pace_open"))
    .toBe(true);
});
