/**
 * A TEAM STEP'S SUPER RAID: the step dialog offers
 * the switch where the team's place has Super Raid, and greys it out with
 * its reason where it has none — never hidden (docs/ui-rules.md). The step
 * keeps it in `how.superRaid`, the shape every team step already stores.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { openPage } from "./nav";
import { byArg, mockTauri, readInvokeLog, slow, storeWithTeams, teamOf } from "./tauri-mock";

const DUNGEON = { t: "dungeon", region: "dragon", stage: 6, stageId: 2199001 };
const ARENA = { t: "arena", max_team_power: null };

/** The routine's one team step, open in its dialog. */
async function openTeamStep(page: Page, more: Record<string, unknown> = {}) {
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams({
        t1: teamOf([61], { name: "Dragon team", battle: { place: DUNGEON } }),
        t2: teamOf([62], { name: "Arena team", battle: { place: ARENA } }),
      }),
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
                  times: 0,
                  stopAfterMisses: 0,
                  how: { way: "auto", superRaid: false },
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
      ...more,
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByText("Dragon team").first().dblclick();
  return page.getByRole("dialog");
}

test("the team step's Super raid is live at a dungeon and greyed out with its reason elsewhere", async ({
  page,
}) => {
  const dialog = await openTeamStep(page);
  const raid = dialog.getByRole("switch", { name: "Super raid" });
  await expect(raid).toBeEnabled();
  await expect(raid).not.toBeChecked();
  await raid.check();
  await expect(raid).toBeChecked();
  await expect(dialog.getByText("The team's place has no Super Raid.")).toHaveCount(0);

  // An arena has no Super Raid: the switch stays, dead, and says why.
  await dialog.getByRole("button", { name: /^Team/ }).click();
  await page.getByRole("menuitem", { name: /Arena team/ }).click();
  await expect(raid).toBeDisabled();
  await expect(raid).not.toBeChecked();
  await expect(dialog.getByText("The team's place has no Super Raid.")).toBeVisible();

  // Back at the dungeon the step's own setting is there again, and saved.
  await dialog.getByRole("button", { name: /^Team/ }).click();
  await page.getByRole("menuitem", { name: /Dragon team/ }).click();
  await expect(raid).toBeChecked();
  await dialog.getByRole("button", { name: "Save step" }).click();
  await expect
    .poll(async () =>
      JSON.stringify(
        (await readInvokeLog(page))
          .filter((c) => c.command.startsWith("store_") && JSON.stringify(c.args).includes('"s1"'))
          .at(-1)?.args,
      ),
    )
    .toContain('"superRaid":true');
});

test("a change that asks for the price again moves nothing while it is asked", async ({ page }) => {
  // Every price takes its time, so each look below falls inside the wait.
  const energy = [{ resource: "Energy", amount: 8 }];
  const dialog = await openTeamStep(page, {
    place_cost: slow(
      { charged: "start", first: energy, later: energy, unread: false, spent: [] },
      3000,
    ),
  });
  const untilSpent = dialog.getByRole("switch", { name: "Until the energy runs out" });
  await expect(untilSpent).toBeVisible();
  const asked = async () =>
    (await readInvokeLog(page)).filter((c) => c.command === "place_cost").length;
  const before = await asked();
  const height = (await dialog.boundingBox())!.height;

  await dialog.getByRole("switch", { name: "Super raid" }).check();
  await expect.poll(asked).toBe(before + 1);
  expect(await untilSpent.count()).toBe(1);
  expect((await dialog.boundingBox())!.height).toBe(height);
});
