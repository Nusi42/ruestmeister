/**
 * A ROUTINE'S STOP AND FINISH ARE THE BATTLE PAGE'S:
 * the same three
 * presses, and in Live Arena a Stop while the leg looks for an enemy asks
 * the game to stop looking. Finish and Stop are dead until it answers.
 * Stopped looking, the routine ends; an enemy found first drops the Stop
 * and the draft is played as normal.
 */
import { addStep } from "./menus";
import { expect, test } from "./fixtures";
import {
  ATHEL_DISTINCT,
  byArg,
  distinctHeroes,
  mockTauri,
  readInvokeLog,
  slow,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";
import { openPage } from "./nav";

const QUEST = { progress: "0/5", ready: false };

async function playLiveLeg(page: Parameters<typeof readInvokeLog>[0], found: string) {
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
      // The game answers a few seconds after the call-off is asked.
      live_arena_find: slow(found, 4_000),
      live_arena_cancel_search: true,
      // The draft that follows when an enemy came first: it fails after a
      // while, so the leg ends there and the spec reads what came before.
      live_arena_draft: slow(null, 4_000),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();
  await addStep(page, "Live Arena");
  await page.getByRole("dialog").getByRole("button", { name: "Save step" }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  // Looking for an enemy: Stop asks the game to stop looking.
  await expect(page.getByText("Looking for an enemy").first()).toBeVisible();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Finish", exact: true })).toBeDisabled();
  await expect
    .poll(async () =>
      (await readInvokeLog(page)).some((c) => c.command === "live_arena_cancel_search"),
    )
    .toBe(true);
}

test("a Stop while Live Arena looks for an enemy ends the routine once the game stops looking", async ({
  page,
}) => {
  await playLiveLeg(page, "noOpponent");
  await expect(page.getByRole("button", { name: "Play", exact: true })).toBeVisible();
  // Stopped at once: no second look for an enemy, no draft.
  const log = await readInvokeLog(page);
  expect(log.filter((c) => c.command === "live_arena_find")).toHaveLength(1);
  expect(log.some((c) => c.command === "live_arena_draft")).toBe(false);
});

test("an enemy found before the game stops looking drops the Stop, and the draft is played", async ({
  page,
}) => {
  await playLiveLeg(page, "draft");
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "live_arena_draft"))
    .toBe(true);
  // While the draft plays, the dropped Stop is a press again, not one still
  // waiting for the game.
  const stop = page.getByRole("button", { name: "Stop", exact: true });
  await expect(stop).toBeEnabled();
  await expect(stop).not.toHaveAttribute("aria-busy", "true");
});
