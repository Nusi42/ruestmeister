/**
 * A ROUTINE NEVER TAKES THE SCREEN FROM A MATCH (a
 * routine waiting only on its background run opened the next Faction Wars
 * crypt in the middle of the player's Live Arena match). A Live Arena
 * search or draft shows no battle, so the routine waits on the wider read
 * (`match_on_screen`), and only once nothing of the match has shown for a
 * while: the gap between a draft and its battle is not its end.
 */
import { addStep } from "./menus";
import { expect, test } from "./fixtures";
import {
  afterCalls,
  ATHEL_DISTINCT,
  byArg,
  distinctHeroes,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";
import { openPage } from "./nav";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";

const QUEST = { progress: "0/5", ready: false };

test("a leg waits while the player is in a Live Arena draft, and starts once it is over", async ({
  page,
}) => {
  // The wait looks every 5 s and wants 10 s of nothing on screen.
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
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
      // The player's own draft: no battle HUD, but a match all the same.
      battle_on_screen: false,
      match_on_screen: afterCalls(1, true, false),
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
      live_arena_find: "noOpponent",
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();
  await addStep(page, "Live Arena");
  await page.getByRole("dialog").getByRole("button", { name: "Save step" }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();

  await expect(
    page.getByText("Waiting for the battle or Live Arena match to end").first(),
  ).toBeVisible();
  // Nothing touches the game's screen while the player is in the match.
  const during = await readInvokeLog(page);
  expect(during.some((c) => c.command === "live_arena_claim")).toBe(false);
  expect(during.some((c) => c.command === "live_arena_find")).toBe(false);

  // Over: the leg plays, but only after the match read clear more than once.
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "live_arena_find"), {
      timeout: PLAYWRIGHT_TIMEOUTS.realTimeSettles,
    })
    .toBe(true);
  const log = await readInvokeLog(page);
  const firstClaim = log.findIndex((c) => c.command === "live_arena_claim");
  const looks = log.slice(0, firstClaim).filter((c) => c.command === "match_on_screen");
  expect(looks.length).toBeGreaterThanOrEqual(3);
});
