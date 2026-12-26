/**
 * THE ROUTINE PAGE HOLDS STILL WHILE IT PLAYS (the
 * standing rule "a press never moves a control", docs/ui-rules.md). The page used
 * to mount a side column, swap cards and flip its order when a run started.
 * Now every card stands in every state: Play turns into Pause · Finish ·
 * Stop in one slot, and an arena step starting only changes what the cards
 * say.
 *
 * The spec reads the cards' titles and the presses before Play and while an
 * arena step plays (held at its enemy list read), and expects them equal.
 */
import { addStep } from "./menus";
import { expect, test, type Locator, type Page } from "./fixtures";
import { byArg, mockTauri, slow } from "./tauri-mock";
import { openPage } from "./nav";

const HEROES = [60, 61];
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
const board = {
  kind: "classic",
  enemies: [0, 1, 2].map(enemy),
  freeRefresh: false,
  freeRefreshIn: "12m 30s",
  freeRefreshSecs: 750,
  refreshGems: 40,
  tokens: 10,
};

const box = async (l: Locator) => {
  const b = await l.boundingBox();
  return b && { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width) };
};

async function boot(page: Page) {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      arena_saved_teams: [{ id: 201, name: "Speed", position: 1, heroIds: HEROES }],
      place_gate: { open: true, level: null },
      background_state: { active: false },
      // The run holds at its first enemy list read.
      arena_board: slow(board, 600_000),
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

test("pressing Play moves no card and no press", async ({ page }) => {
  await boot(page);
  const title = (name: string) => page.getByText(name, { exact: true }).first();
  const play = page.getByRole("button", { name: "Play", exact: true });
  const watched = {
    steps: title("Steps"),
    settings: title("When it runs"),
    // The step's own way to its enemy list.
    chances: page.getByRole("button", { name: "Chances", exact: true }),
    log: title("Today, every step"),
  };
  const read = async () =>
    Object.fromEntries(
      await Promise.all(Object.entries(watched).map(async ([k, l]) => [k, await box(l)])),
    );
  const before = await read();
  for (const [k, b] of Object.entries(before)) expect(b, `${k} is on screen idle`).not.toBeNull();
  // Play's group ends with its caret.
  const playBox = await page.getByRole("button", { name: "Routine menu" }).boundingBox();

  await play.click();
  const stop = page.getByRole("button", { name: "Stop", exact: true });
  await expect(stop).toBeVisible();
  await expect(page.getByText("Reading the enemy list").first()).toBeVisible();
  expect(await read()).toEqual(before);
  // The presses stand in Play's slot: they end where Play ended.
  const stopBox = await stop.boundingBox();
  expect(Math.round(stopBox!.x + stopBox!.width)).toBe(Math.round(playBox!.x + playBox!.width));

  // The run clock ticks in two-digit minutes and seconds,
  // so its box does not change as the seconds pass.
  const clock = page.getByText(/^\d{2}m \d{2}s$/).first();
  await expect(clock).toBeVisible();
  const first = await clock.textContent();
  const width = (await clock.boundingBox())!.width;
  await expect(clock).not.toHaveText(first!, { timeout: 5000 });
  expect((await clock.boundingBox())!.width).toBe(width);
});

/** The run line takes the room left of the presses, so it is cut only when
 *  the toolbar itself is full — never beside an empty gap
 *  ("Schritt 1 von 1" was cut with half the toolbar free). */
test("the run line uses the toolbar's free room and is not cut", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  const line = page.getByText(/^Playing step 1 of 1/);
  await expect(line).toBeVisible();
  const cut = await line.evaluate((el) => el.scrollWidth > el.clientWidth);
  expect(cut, "the run line is cut").toBe(false);
  // Its column reaches well past the old fixed 300 px at this width.
  const column = line.locator("xpath=ancestor::div[contains(@class,'MuiStack-root')][1]");
  expect((await column.boundingBox())!.width).toBeGreaterThan(600);
});
