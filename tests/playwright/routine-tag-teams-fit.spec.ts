/**
 * A TAG TEAM DEFENCE ON ARENA STATS' CHANCES: an enemy's three
 * teams stand on ONE line while every face still shows; only where that line
 * would hide a face behind a "+N" do they stack, one team per line — a card
 * narrower than the least window leaves. Either way the card never scrolls
 * sideways.
 */
import type { Locator } from "@playwright/test";
import { expect, test, type Page } from "./fixtures";
import { byArg, mockTauri, slow } from "./tauri-mock";
import { openPage, openViewTab } from "./nav";

const team = (k: number) => [7500 + k, 3560 + k, 9000 + k, 4100 + k];
const battle = {
  id: "b1",
  kind: "tagTeam",
  atMs: Date.now() - 60_000,
  enemyId: 101,
  enemyName: "Tag Enemy",
  enemyTeams: [team(0), team(10), team(20)],
  enemyPower: 900_000,
  enemyAccountPower: 5_000_000,
  teams: [
    { id: 201, name: "One" },
    { id: 202, name: "Two" },
    { id: 203, name: "Three" },
  ],
  myPower: 870_000,
  won: true,
  points: 8,
  rounds: [true, true],
  chance: 0.6,
  tryN: 1,
  how: "auto",
};

/** The step plays and waits at its list (every enemy beaten): Chances on
 *  Arena stats shows that list. */
async function openList(page: Page, width: number) {
  await page.setViewportSize({ width, height: 1080 });
  const listAt = Date.now() - 20 * 60_000;
  await mockTauri(page, {
    overrides: {
      arena_saved_teams: [201, 202, 203].map((id, i) => ({
        id,
        name: ["One", "Two", "Three"][i],
        position: i + 1,
        // Three teams that share no champion: a match can be made.
        heroIds: [60 + 2 * i, 61 + 2 * i],
      })),
      place_gate: { open: true, level: null },
      background_state: { active: false },
      arena_free_refresh: { refreshedMs: listAt, secs: 2292 },
      arena_board: {
        kind: "tagTeam",
        enemies: [
          {
            row: 0,
            userId: battle.enemyId,
            name: battle.enemyName,
            teamPower: battle.enemyPower,
            accountPower: battle.enemyAccountPower,
            status: "won",
            playable: false,
            teams: battle.enemyTeams,
          },
        ],
        freeRefresh: false,
        freeRefreshIn: "38m 12s",
        freeRefreshSecs: 2292,
        refreshedMs: listAt,
        refreshGems: 500,
        tokens: 18,
      },
      arena_open_enemy: slow(null, 600_000),
      store_load_family: byArg("family", {
        arenaLog: { battles: [battle], avoided: [], gems: [] },
        routines: {
          list: [
            {
              id: "r1",
              name: "Daily",
              steps: [{ id: "s1", k: "arena", kind: "tagTeam", teamIds: [201, 202, 203] }],
            },
          ],
          currentId: "r1",
        },
        legLog: { legs: {} },
      }),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByTestId("run-now")).toContainText(/Waiting for the free new list/);
  await openPage(page, "Arena stats");
  // A narrow page folds the arena and the period into one press.
  const folded = page.getByRole("button", { name: "Arena and period", exact: true });
  const kind = page.getByRole("tab", { name: "Tag Team", exact: true });
  await expect(kind.or(folded).first()).toBeVisible();
  if (await kind.isVisible()) await kind.click();
  else {
    await folded.click();
    await page.getByRole("button", { name: "Tag Team", exact: true }).click();
    await page.keyboard.press("Escape");
  }
  await openViewTab(page, "Chances");
  const grid = page.getByTestId("enemy-teams").first();
  await expect(grid).toBeVisible();
  return grid;
}

/** The teams' rows, top to bottom, and whether the grid's box spills. */
const layout = (grid: Locator) =>
  grid.evaluate((el) => {
    const tops = [...el.children].map((c) => Math.round(c.getBoundingClientRect().top));
    let spills = false;
    for (let p: HTMLElement | null = el; p; p = p.parentElement)
      if (p.scrollWidth > p.clientWidth + 1 && getComputedStyle(p).overflowX !== "visible")
        spills = true;
    return { rows: new Set(tops).size, spills };
  });

test("a wide card keeps the three teams on one line, every face shown", async ({ page }) => {
  const grid = await openList(page, 1920);
  await expect.poll(() => layout(grid)).toEqual({ rows: 1, spills: false });
  await expect(grid.getByText(/^\+\d+$/)).toHaveCount(0);
});

// The card stacks the teams only under the room their overlapped faces
// need (`teamsInLineMinW`), which even the least window leaves it.
test("at the least window the teams still stand on one line, every face shown", async ({
  page,
}) => {
  const grid = await openList(page, 640);
  await expect.poll(() => layout(grid)).toEqual({ rows: 1, spills: false });
  await expect(grid.getByText(/^\+\d+$/)).toHaveCount(0);
});
