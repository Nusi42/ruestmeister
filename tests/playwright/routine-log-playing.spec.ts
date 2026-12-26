/**
 * TODAY SHOWS THE BATTLE STILL PLAYING: a step's
 * battle stands at the top of the day's log from its start — what it
 * plays, with whom, its time counting up, a turning "Playing" mark — until
 * the battle's own row is written. It is never stored, so a step that ends
 * without a battle leaves nothing behind.
 */
import { addStep } from "./menus";
import { expect, test, type Page } from "./fixtures";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";
import {
  ATHEL_DISTINCT,
  byArg,
  distinctHeroes,
  hudAfter,
  mockTauri,
  readInvokeLog,
  slow,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";
import { openPage } from "./nav";

const QUEST = { progress: "0/5", ready: false };

test("a Live Arena leg's battle is Today's top line through its search and draft", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams(
        { t1: teamOf([60, 61], { name: "Live", battle: { place: { t: "liveArena" } } }) },
        { athelTypeId: ATHEL_DISTINCT },
      ),
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      place_gate: { open: true, level: null },
      background_state: { active: false },
      live_arena_claim: 0,
      live_arena_state: {
        open: true,
        timer: "2h",
        timerSecs: 7_200,
        tokens: 3,
        dailyBattles: QUEST,
        wins: QUEST,
        ready: 0,
        periods: [],
      },
      // An enemy after a while, then a draft that fails: the leg ends
      // without a battle, so nothing of it may stay.
      live_arena_find: slow("draft", 3_000),
      live_arena_draft: slow(null, 3_000),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();
  await addStep(page, "Live Arena");
  await page.getByRole("dialog").getByRole("button", { name: "Save step" }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();

  const log = page.getByTestId("leg-log");
  const mark = log.getByLabel("Playing", { exact: true });
  // Looking for an enemy: the line stands, marked as playing.
  await expect(log.getByText("Looking for an enemy")).toBeVisible();
  await expect(mark).toHaveCount(1);
  // The draft is the same battle's next part: one line, its new words.
  await expect(log.getByText("Picking champions, the ban and the leader")).toBeVisible();
  await expect(log.getByText("Looking for an enemy")).toHaveCount(0);
  await expect(mark).toHaveCount(1);
  // The draft failed and the leg ended: no battle is playing any more.
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  await expect(page.getByLabel("Playing", { exact: true })).toHaveCount(0);
});

test("a Classic Arena leg's battle is Today's top line from the enemy it opens", async ({
  page,
}) => {
  const enemy = (row: number) => ({
    row,
    userId: 900 + row,
    name: `Enemy ${row + 1}`,
    teamPower: 120_000,
    accountPower: 3_000_000,
    status: "none",
    playable: true,
    teams: [[7500 + row, 3560 + row, 9000 + row, 4100 + row]],
  });
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      arena_saved_teams: [{ id: 201, name: "Speed", position: 1, heroIds: [60, 61] }],
      place_gate: { open: true, level: null },
      background_state: { active: false },
      arena_board: {
        kind: "classic",
        enemies: [0, 1, 2].map(enemy),
        freeRefresh: false,
        freeRefreshIn: "12m 30s",
        freeRefreshSecs: 750,
        refreshGems: 40,
        tokens: 10,
      },
      // The run holds while the enemy's picker opens: the battle has begun.
      arena_open_enemy: slow(null, 600_000),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();
  await addStep(page, "Classic Arena");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox", { name: "Speed" }).check();
  await dialog.getByRole("button", { name: "Save step" }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();

  const log = page.getByTestId("leg-log");
  // The enemy it plays, by name, marked as playing; no battle row yet.
  await expect(log.getByLabel("Playing", { exact: true })).toHaveCount(1);
  await expect(log.getByText(/^Enemy \d$/)).toHaveCount(1);
});

// A dungeon: the one place a run can enter again for its next battle.
const PLACE = { t: "dungeon", region: "dragon", stage: 6, stageId: 2199001 };

function unit(id: number, typeId: number, ownerId: number, hp: number) {
  return {
    slot: id,
    id,
    name: "",
    short_name: "",
    type_id: typeId,
    level: 60,
    grade: 6,
    ascension: 0,
    owner_id: ownerId,
    hp,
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

test("a team step's battle plays at Today's top, then gives way to its row", async ({ page }) => {
  // A quick battle settles for 2 s before its result counts.
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams(
        { t1: teamOf([61], { name: "Farm", battle: { place: PLACE } }) },
        { athelTypeId: ATHEL_DISTINCT },
      ),
      store_load_family: byArg("family", {
        arenaLog: null,
        legLog: { legs: {} },
        routines: {
          list: [
            {
              id: "r1",
              name: "Farm",
              steps: [
                {
                  id: "s1",
                  k: "team",
                  teamId: "t1",
                  times: 1,
                  stopAfterMisses: 0,
                  how: { way: "quick", superRaid: false },
                  skipped: false,
                  gear: false,
                },
              ],
              cantStart: "skip",
              gemsPerDay: 0,
            },
          ],
          currentId: "r1",
        },
      }),
      place_gate: { open: true, level: null },
      recorder_fights: [
        { index: 0, started_ms: Date.now() - 5_000, turns: 2, opponent: "", won: true },
      ],
      recorder_snapshot: {
        in_battle: true,
        current_round: 1,
        current_turn: 2,
        active_hero_id: 1,
        active_hero_owner_id: 0,
        teams: [
          { index: 0, is_player: true, units: [unit(1, 8730, 0, 10_000)] },
          { index: 1, is_player: false, units: [unit(9, 5000, 1, 0)] },
        ],
      },
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "Play", exact: true }).click();

  const log = page.getByTestId("leg-log");
  const mark = log.getByLabel("Playing", { exact: true });
  // The battle plays: its team's line, marked as playing.
  await expect(mark).toHaveCount(1);
  await expect(log.getByText("Farm")).toHaveCount(1);
  // Over: the battle's own row, won, and no line still playing.
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible({
    timeout: 45_000,
  });
  await expect(mark).toHaveCount(0);
  await expect(log.getByText("Farm")).toHaveCount(1);
});

test("a Quick battle held by the game's turn-limit pause gets Continue, then ends", async ({
  page,
}) => {
  // A quick battle settles for 2 s before its result counts.
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams(
        { t1: teamOf([61], { name: "Farm", battle: { place: PLACE } }) },
        { athelTypeId: ATHEL_DISTINCT },
      ),
      store_load_family: byArg("family", {
        arenaLog: null,
        legLog: { legs: {} },
        routines: {
          list: [
            {
              id: "r1",
              name: "Farm",
              steps: [
                {
                  id: "s1",
                  k: "team",
                  teamId: "t1",
                  times: 1,
                  stopAfterMisses: 0,
                  how: { way: "quick", superRaid: false },
                  skipped: false,
                  gear: false,
                },
              ],
              cantStart: "skip",
              gemsPerDay: 0,
            },
          ],
          currentId: "r1",
        },
      }),
      place_gate: { open: true, level: null },
      // The game's own turn-cap pause stands until Continue is pressed.
      battle_hud_input: hudAfter("test_battle", 0, true),
      battle_resume_turn_limit: true,
      recorder_fights: [
        { index: 0, started_ms: Date.now() - 5_000, turns: 2, opponent: "", won: true },
      ],
      recorder_snapshot: {
        in_battle: true,
        current_round: 1,
        current_turn: 2,
        active_hero_id: 1,
        active_hero_owner_id: 0,
        teams: [
          { index: 0, is_player: true, units: [unit(1, 8730, 0, 10_000)] },
          { index: 1, is_player: false, units: [unit(9, 5000, 1, 0)] },
        ],
      },
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "Play", exact: true }).click();

  // Continue is pressed and the step ends: no leg is left playing.
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible({
    timeout: 45_000,
  });
  const log = await readInvokeLog(page);
  expect(log.some((c) => c.command === "battle_resume_turn_limit")).toBe(true);
});

/** A Classic Arena routine of one leg whose battle plays for a while on
 *  the mock, started and shown playing on Today. `fightAt`: when the
 *  recorder's one fight began. */
async function playArenaLeg(page: Page, fightAt: number) {
  const enemy = {
    row: 0,
    userId: 900,
    name: "Enemy 1",
    teamPower: 120_000,
    accountPower: 3_000_000,
    status: "none",
    playable: true,
    teams: [[7500, 3560, 9000, 4100]],
  };
  // The battle runs for a while, long enough for a press to land in it.
  const polls = 25;
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      arena_saved_teams: [{ id: 201, name: "Speed", position: 1, heroIds: [60, 61] }],
      place_gate: { open: true, level: null },
      background_state: { active: false },
      arena_board: {
        kind: "classic",
        enemies: [enemy],
        freeRefresh: false,
        freeRefreshIn: "12m 30s",
        freeRefreshSecs: 750,
        refreshGems: 40,
        tokens: 10,
      },
      arena_open_enemy: null,
      arena_select_teams: [60, 61],
      picker_squad: [60, 61],
      battle_hud_input: hudAfter("test_battle", polls),
      recorder_fights: [{ index: 0, started_ms: fightAt, turns: 2, opponent: "", won: true }],
      arena_finish: {
        won: true,
        points: 21,
        enemyName: "Enemy 1",
        enemyPower: 120_000,
        playerPower: 110_000,
        quick: false,
        rounds: [],
        heroes: [],
      },
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();
  await addStep(page, "Classic Arena");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("checkbox", { name: "Speed" }).check();
  await dialog.getByRole("button", { name: "Save step" }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const log = page.getByTestId("leg-log");
  // Playing: the battle's row as it will be, the enemy's name on it.
  await expect(log.getByLabel("Playing", { exact: true })).toHaveCount(1);
  await expect(log.getByText("Enemy 1")).toHaveCount(1);
  return log;
}

test("Finish while a Classic Arena battle plays keeps the battle and its result", async ({
  page,
}) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const log = await playArenaLeg(page, Date.now());
  await page.getByRole("button", { name: "Finish", exact: true }).click();
  // Played out: the routine ends, the battle stays, won, and nothing plays.
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible({
    timeout: 45_000,
  });
  await expect(log.getByLabel("Playing", { exact: true })).toHaveCount(0);
  await expect(log.getByText("Enemy 1")).toHaveCount(1);
  await expect(log.getByLabel("Won", { exact: true })).toHaveCount(1);
});

test("Stop while a Classic Arena battle plays keeps the battle, its result unknown", async ({
  page,
}) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // The recorder's fight began after the leg opened the enemy: it ran.
  const log = await playArenaLeg(page, Date.now() + 60_000);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible({
    timeout: 45_000,
  });
  // Given up: the battle stays, no ending read (the game's own log brings
  // it), and nothing plays.
  await expect(log.getByLabel("Playing", { exact: true })).toHaveCount(0);
  await expect(log.getByText("Enemy 1")).toHaveCount(1);
  await expect(log.getByLabel(/^(Won|Lost)$/)).toHaveCount(0);
});
