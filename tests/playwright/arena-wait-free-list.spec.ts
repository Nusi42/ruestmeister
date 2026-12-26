/**
 * AN ARENA LEG WAITING FOR ITS FREE LIST LOOKS AT THE GAME'S DATA, NOT THE
 * SCREEN. Every look used to read the enemy list again, which opens the
 * arena. Now the leg asks `arena_free_refresh` (a model read, no screen)
 * first: while the list is the same one and its free one is not back, the
 * enemy list is not read again. Any new list — free, bought, by hand —
 * moves the list's time, and then the leg reads the enemy list at once.
 */
import { addStep } from "./menus";
import { expect, test, type Page } from "./fixtures";
import { afterCalls, byArg, mockTauri, readInvokeLog } from "./tauri-mock";
import { openPage } from "./nav";

test.use({ pageClock: true });

const HEROES = [60, 61];
const LIST_AT = 1_800_000_000_000;
// Every enemy already beaten: nobody to play, so the leg waits for a list.
const board = {
  kind: "classic",
  enemies: [0, 1, 2].map((row) => ({
    row,
    userId: 900 + row,
    name: `Enemy ${row + 1}`,
    teamPower: 120_000,
    accountPower: 3_000_000,
    status: "won",
    playable: false,
    teams: [[7500 + row, 3560 + row, 9000 + row, 4100 + row]],
  })),
  freeRefresh: false,
  freeRefreshIn: "12m 30s",
  freeRefreshSecs: 750,
  refreshedMs: LIST_AT,
  refreshGems: 40,
  tokens: 10,
};

const reads = async (page: Page, cmd: string) =>
  (await readInvokeLog(page)).filter((c) => c.command === cmd).length;

async function boot(page: Page) {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      arena_saved_teams: [{ id: 201, name: "Speed", position: 1, heroIds: HEROES }],
      place_gate: { open: true, level: null },
      background_state: { active: false },
      arena_board: board,
      // Two looks find the same list; the third finds one made by hand.
      arena_free_refresh: afterCalls(
        2,
        { refreshedMs: LIST_AT, secs: 700 },
        { refreshedMs: LIST_AT + 60_000, secs: 900 },
      ),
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
  await expect(dialog).toHaveCount(0);
}

test("a wait for the free list reads the enemy list again only once the list changed", async ({
  page,
}) => {
  await boot(page);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText(/Waiting for the free new list/).first()).toBeVisible();
  expect(await reads(page, "arena_board")).toBe(1);

  // Two looks at the same list: the game's data only, the screen untouched.
  for (const n of [1, 2]) {
    await page.clock.runFor(31_000);
    await expect.poll(() => reads(page, "arena_free_refresh")).toBe(n);
    expect(await reads(page, "arena_board")).toBe(1);
  }

  // The list changed by hand: the next look reads the enemy list.
  await page.clock.runFor(31_000);
  await expect.poll(() => reads(page, "arena_board")).toBe(2);
});
