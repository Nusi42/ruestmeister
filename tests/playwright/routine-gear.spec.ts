/**
 * A STEP WHOSE SAVED GEAR CANNOT BE EQUIPPED IS SKIPPED:
 * the equip's refusal is the step's line, the step is passed
 * as one that could not start, and the next step plays.
 */
import { expect, test } from "./fixtures";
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

const PLACE = { t: "campaign", stageId: 101 };
const step = (id: string, teamId: string, gear: boolean) => ({
  id,
  k: "team",
  teamId,
  times: 1,
  stopAfterMisses: 0,
  how: { way: "auto", superRaid: false },
  skipped: false,
  gear,
});

test("a step whose saved gear cannot be equipped is skipped, and the next one plays", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams(
        {
          // Kael's saved gear is Athel's piece: equipping it moves something.
          t1: teamOf([60], {
            name: "Geared",
            battle: { place: PLACE },
            entries: { "60": { savedAt: 1, gear: { "2": 9002 } } },
          }),
          t2: teamOf([61], { name: "Plain", battle: { place: PLACE } }),
        },
        { athelTypeId: ATHEL_DISTINCT },
      ),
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
            },
          ],
          currentId: "r1",
        },
      }),
      place_gate: { open: true, level: null },
      execute_equip: fails("no room"),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "test_battle"))
    .toBe(true);
  const log = await readInvokeLog(page);
  expect(log.some((c) => c.command === "execute_equip")).toBe(true);
  // Only the plain team was sent to the game.
  const sent = log
    .filter((c) => c.command === "test_battle")
    .flatMap((c) =>
      ((c.args as { champs: [number, string, number | null][] }).champs ?? []).map((x) => x[2]),
    );
  expect(sent).not.toContain(60);
  expect(sent).toContain(61);
  await page.getByRole("img", { name: "Could not start" }).hover();
  await expect(page.getByText("Saved gear of Geared could not be equipped").first()).toBeVisible();
});
