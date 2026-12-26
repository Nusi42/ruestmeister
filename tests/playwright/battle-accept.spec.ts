/**
 * ACCEPT MEANS THE GAME COUNTS IT (docs/battle-runs.md).
 *
 * The goal's accept verdict used to press nothing, so a Chimera or Hydra
 * battle was never saved: no key spent, no damage counted, and the next
 * battle's Edit team threw the result away. These pin the three halves of
 * the fix: an accepted battle is accepted in the game, "stop playing" never
 * accepts (its key is kept), and a run with no key left ends as a limit
 * before it starts anything. The Run card says what a battle costs.
 */
import { expect, test } from "./fixtures";
import { pickBattleTeam } from "./picker";
import {
  afterCalls,
  heroRow,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";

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
    status: dead ? ["IsDead"] : [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

/** Over and lost — at the Chimera the team always falls in the end. */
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

/** Retry every lost battle — with a budget of none, so the budget's "then"
 *  decides at once. */
const RETRY_THEN_STOP = {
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
            metric: { m: "outcome" },
            cmp: "eq",
            value: { v: "lit", n: 0 },
          },
        ],
      },
      action: { a: "retry" },
    },
  ],
  retry: { max: 0, then: "stopQueue" },
};

const CHIMERA_KEY = {
  charged: "accept",
  first: [{ resource: "AllianceChimeraKeys", amount: 1 }],
  later: [{ resource: "AllianceChimeraKeys", amount: 1 }],
  unread: false,
  spent: [],
};

function overrides(keys: number, rules?: Record<string, unknown>) {
  return {
    store_get: storeWithTeams(
      {
        t1: teamOf([SENNA_ID, BALAR_ID], {
          name: "Chimera Balar",
          battle: {
            place: { t: "clanBoss", boss: "chimera", difficulty: "UltraNightmare", stageId: null },
            how: { way: "off", superRaid: false },
            ...(rules ? { battleGoal: rules } : {}),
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
    place_cost: CHIMERA_KEY,
    accept_result: true,
    resource_snapshot: { AllianceChimeraKeys: keys, Energy: 120 },
    picker_squad: [SENNA_ID, BALAR_ID],
    battle_state: FINISHED_LOST,
    recorder_fights: [{ index: 0, started_ms: 1, turns: 1, opponent: "Chimera" }],
    recorder_snapshot: FINISHED_LOST,
    recorder_board: FINISHED_LOST,
    // The fight runs and then ends, so the result is the goal's to judge.
    battle_hud_input: afterCalls(
      2,
      { open: true, waiting: false, auto: false },
      { open: false, waiting: false, auto: false },
    ),
  };
}

async function openBattle(page: Parameters<typeof readInvokeLog>[0]) {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await pickBattleTeam(page, /Chimera Balar/);
}

const called = async (page: Parameters<typeof readInvokeLog>[0], command: string) =>
  (await readInvokeLog(page)).some((c) => c.command === command);

test("an accepted Chimera battle is accepted in the game, and the Run card names its key", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: overrides(2, { during: [], atEnd: [], retry: { max: 0, then: "accept" } }),
  });
  await openBattle(page);

  // The key a battle takes sits ON the Play press; what, when and how many
  // you hold is its hover. No separate cost row.
  const play = page.getByTestId("play-press");
  await expect(play).toContainText("1");
  await play.hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText("One battle: 1 Alliance Chimera Keys");
  await expect(tip).toContainText("A retry or a stop keeps it");
  await expect(tip).toContainText("You have 2 Alliance Chimera Keys");

  await play.click();
  // No goal means "win": the loss is a missed goal, no retry is left, and
  // the budget says accept — which, at the Chimera, is the game's "Save result".
  await expect.poll(() => called(page, "accept_result"), { timeout: 20_000 }).toBe(true);
});

test("stop playing never accepts, and says the key is kept", async ({ page }) => {
  await mockTauri(page, { overrides: overrides(2, RETRY_THEN_STOP) });
  await openBattle(page);
  await page.getByTestId("play-press").click();

  // The end mark says which limit ended it, and that the key is kept.
  await expect(page.getByRole("img", { name: /^Retries used up \(0\)/ })).toBeVisible({
    timeout: 20_000,
  });
  expect(await called(page, "accept_result")).toBe(false);
});

test("with no key left the run ends as a limit before any battle starts", async ({ page }) => {
  // No fight is running: the picker is up, waiting for the start.
  await mockTauri(page, {
    overrides: { ...overrides(0), battle_hud_input: { open: false, waiting: false, auto: false } },
  });
  await openBattle(page);
  await page.getByTestId("play-press").click();

  await expect(page.getByRole("img", { name: /^0 of 1 Alliance Chimera Keys/ })).toBeVisible({
    timeout: 20_000,
  });
  // Nothing was fielded, nothing started, nothing accepted.
  expect(await called(page, "test_battle")).toBe(false);
  expect(await called(page, "accept_result")).toBe(false);
});

test("the open picker's price is the one on Play: a stage won before takes the rerun key", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      ...overrides(2),
      // Champion Proving Grounds: a first win takes a key, a later one a rerun
      // key — static data cannot tell which; the game's picker can.
      place_cost: {
        charged: "win",
        first: [{ resource: "ChampionJourneyKeys", amount: 1 }],
        later: [{ resource: "ChampionJourneyRerunKeys", amount: 1 }],
        unread: false,
        spent: [],
      },
      picker_price: [{ sprite: "ChampionJourney_RerunKey", amount: 1 }],
      resource_snapshot: { ChampionJourneyKeys: 3, ChampionJourneyRerunKeys: 2 },
    },
  });
  await openBattle(page);
  await page.getByTestId("play-press").hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText("One battle: 1 Champion Journey Rerun Keys");
  await expect(tip).toContainText("Taken only for a victory");
  await expect(tip).not.toContainText("Won before");
});

test("Stop at the Demon Lord asks, then closes the game instead of giving up", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...overrides(2),
      place_cost: {
        charged: "finish",
        first: [{ resource: "AllianceBossKey", amount: 1 }],
        later: [{ resource: "AllianceBossKey", amount: 1 }],
        unread: false,
        spent: [],
      },
      resource_snapshot: { AllianceBossKey: 2 },
      // A battle is running, and keeps running until something ends it.
      battle_hud_input: { open: true, waiting: false, auto: false },
    },
  });
  await openBattle(page);
  await page.getByTestId("play-press").click();

  const stop = page.getByRole("button", { name: "Stop", exact: true });
  // The Play press's own hover is still fading out after the click; point
  // at Stop only once it is gone, so the hover read is Stop's alone.
  await page.mouse.move(0, 0);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await stop.hover();
  await expect(page.getByRole("tooltip")).toContainText("Closes the game before the battle ends");
  await stop.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Close the game to keep the key?");
  await dialog.getByRole("button", { name: "Close the game" }).click();

  await expect.poll(() => called(page, "game_restart"), { timeout: 10_000 }).toBe(true);
  // Never the give-up: an ended Demon Lord battle takes its key.
  expect(await called(page, "stop_battle")).toBe(false);
  expect(await called(page, "battle_give_up")).toBe(false);
});

test("a background run in the way asks first, and a refusal starts nothing", async ({ page }) => {
  // A background run is going, and the Chimera cannot be played beside it
  // (src/battleGate.ts).
  await mockTauri(page, {
    overrides: {
      ...overrides(2),
      battle_hud_input: { open: false, waiting: false, auto: false },
      background_state: { active: true, battles: 1, victories: 1, stageId: 0 },
    },
  });
  await openBattle(page);
  await page.getByTestId("play-press").click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("A background battle is running")).toBeVisible();
  await expect(dialog.getByText(/No answer in (\d+m )?\d+s counts as “Cancel”\./)).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  await expect(dialog).toBeHidden();
  expect(await called(page, "background_stop")).toBe(false);
  expect(await called(page, "test_battle")).toBe(false);
  expect(await called(page, "open_place")).toBe(false);
});
