/**
 * A Live Arena step wears today's battles as dots, as Classic and Tag Team
 * steps do: green won, red lost.
 */
import { expect, test } from "./fixtures";
import { byArg, mockTauri } from "./tauri-mock";
import { openPage } from "./nav";

test("a Live Arena step shows today's battles as dots", async ({ page }) => {
  const live = (id: string, won: boolean, agoMs: number) => ({
    id,
    kind: "live",
    atMs: Date.now() - agoMs,
    enemyId: 101,
    enemyName: "Live Enemy",
    enemyTeams: [[3560, 9000]],
    enemyPower: 0,
    enemyAccountPower: 0,
    teams: [{ id: 201, name: "Pool" }],
    myPower: null,
    won,
    points: won ? 10 : -5,
    rounds: [],
    chance: null,
    tryN: 1,
    how: "auto",
  });
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: {
          battles: [live("b2", false, 60_000), live("b1", true, 120_000)],
          avoided: [],
          gems: [],
        },
        routines: {
          list: [{ id: "r1", name: "Daily", steps: [{ id: "s1", k: "liveArena", teamId: null }] }],
          currentId: "r1",
        },
        legLog: { legs: {} },
      }),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  // The dots stand beside the step's name, or under it in a narrow card;
  // their hover names the tally.
  const dots = page.locator("[data-day-dots]").filter({ visible: true });
  await expect(dots.locator("> *")).toHaveCount(2);
  await dots.hover();
  await expect(page.getByRole("tooltip")).toHaveText("Today: 1 won · 1 lost");
});
