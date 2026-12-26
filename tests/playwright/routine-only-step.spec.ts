/**
 * PLAY ONLY THIS STEP: a step's menu plays that step
 * alone, through the routine's own run — its gear goes back at the end as
 * the routine says, and a routine that shuts the PC down asks first, the
 * PC kept on unless the user picks the shutdown.
 */
import { expect, test } from "./fixtures";
import { acceptConfirm } from "./confirm";
import { rightClickPick } from "./menus";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";
import {
  ATHEL_DISTINCT,
  byArg,
  distinctHeroes,
  fails,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";
import { openPage } from "./nav";

// A dungeon, as `routine-team-log.spec.ts` plays a quick battle to its end.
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

/** The fight's last board: our champion stands, the enemy is down. */
const WON_BOARD = {
  in_battle: true,
  current_round: 1,
  current_turn: 2,
  active_hero_id: 1,
  active_hero_owner_id: 0,
  teams: [
    { index: 0, is_player: true, units: [unit(1, 8730, 0, 10_000)] },
    { index: 1, is_player: false, units: [unit(9, 5000, 1, 0)] },
  ],
};
const step = (id: string, teamId: string, gear: boolean) => ({
  id,
  k: "team",
  teamId,
  times: 1,
  stopAfterMisses: 0,
  how: { way: "quick", superRaid: false },
  skipped: false,
  gear,
});

test("Play only this step plays that step, puts the gear back and keeps the PC on", async ({
  page,
}) => {
  // A quick battle settles for 2 s before its result counts.
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const store = storeWithTeams(
    {
      // Kael's saved gear is the piece Athel wears: the step moves it to him.
      t1: teamOf([60], {
        name: "Geared",
        battle: { place: PLACE },
        entries: { "60": { savedAt: 1, gear: { "2": 9002 } } },
      }),
      t2: teamOf([61], { name: "Plain", battle: { place: PLACE } }),
    },
    { athelTypeId: ATHEL_DISTINCT },
  );
  const athel = store.champions.champions.find((c) => c.id === 61)!;
  (athel as { artifacts: unknown }).artifacts = { "2": 9002 };
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: store,
      store_load_family: byArg("family", {
        arenaLog: null,
        routines: {
          list: [
            {
              id: "r1",
              name: "Gear",
              steps: [step("s1", "t1", true), step("s2", "t2", false)],
              cantStart: "skip",
              gemsPerDay: 0,
              restoreGear: true,
              shutdownOn: ["done"],
            },
          ],
          currentId: "r1",
        },
      }),
      place_gate: { open: true, level: null },
      // The recorder saw the fight end in a win.
      recorder_fights: [
        { index: 0, started_ms: Date.now() - 5_000, turns: 2, opponent: "", won: true },
      ],
      recorder_snapshot: WON_BOARD,
      // The game's roster unread: who wears what follows the run's own
      // equips, so the put-back is what this run moved.
      champions_list: fails("unread"),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await rightClickPick(page, page.getByText("Geared").first(), "Play only this step");
  await acceptConfirm(page, "Keep the PC on");

  // The gear goes back once the step is over: Athel wears her piece again.
  const athelBack = (log: Awaited<ReturnType<typeof readInvokeLog>>) =>
    log.some(
      (c) =>
        c.command === "execute_equip" &&
        (c.args as { heroId: number }).heroId === 61 &&
        (c.args as { ids: number[] }).ids.includes(9002),
    );
  await expect
    .poll(async () => athelBack(await readInvokeLog(page)), { timeout: 45_000 })
    .toBe(true);
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();

  const log = await readInvokeLog(page);
  // Only the geared step's team was sent to the game.
  const sent = log
    .filter((c) => c.command === "test_battle")
    .flatMap((c) =>
      ((c.args as { champs: [number, string, number | null][] }).champs ?? []).map((x) => x[2]),
    );
  expect(sent).toContain(60);
  expect(sent).not.toContain(61);
  // Kael's equip came first, the gear back after the battle.
  const equips = log.filter((c) => c.command === "execute_equip");
  expect((equips[0]!.args as { heroId: number }).heroId).toBe(60);
  // The PC stays on: no shutdown question, no shutdown.
  await expect(page.getByText("Shut down the PC?")).toHaveCount(0);
  expect(log.some((c) => c.command === "shutdown_pc")).toBe(false);
});
