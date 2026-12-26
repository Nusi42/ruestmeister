/**
 * THE HYDRA TAKES EACH CHAMPION ONCE PER ROTATION, on every difficulty
 * together. A routine's team leg whose champions
 * already fought there cannot start: it is passed with its reason, the start
 * is never sent, and the next team gets the key. The rule is the backend's
 * (`hydra_refusal`, the one the start applies); this spec holds the routine
 * to its answer.
 */
import { expect, test } from "./fixtures";
import {
  ATHEL_DISTINCT,
  byArg,
  distinctHeroes,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";
import { openPage } from "./nav";

const HYDRA = { t: "clanBoss", boss: "hydra", difficulty: "Hard", stageId: 8019002 };
const step = (id: string, teamId: string) => ({
  id,
  k: "team",
  teamId,
  times: 1,
  stopAfterMisses: 0,
  how: { way: "auto", superRaid: false },
  skipped: false,
});

test("a Hydra leg whose champion already fought is passed, and the next team starts", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams(
        {
          t1: teamOf([60], { name: "Used", battle: { place: HYDRA } }),
          t2: teamOf([61], { name: "Fresh", battle: { place: HYDRA } }),
        },
        { athelTypeId: ATHEL_DISTINCT },
      ),
      store_load_family: byArg("family", {
        arenaLog: null,
        routines: {
          list: [
            {
              id: "r1",
              name: "Hydra",
              steps: [step("s1", "t1"), step("s2", "t2")],
              cantStart: "skip",
              gemsPerDay: 0,
            },
          ],
          currentId: "r1",
        },
      }),
      place_gate: { open: true, level: null },
      // Champion 60 fought this rotation (on any difficulty), so a squad
      // holding her is refused.
      hydra_refusal: byArg("heroIds", {
        "60": { key: "backend.hydraChampionsUsed", params: { count: "1" } },
      }),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  // The used team's leg could not start, and its hover says why.
  await page.getByRole("img", { name: "Could not start" }).hover();
  await expect(
    page.getByText("1 of these champions already fought the Hydra this rotation").first(),
  ).toBeVisible();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "test_battle"))
    .toBe(true);
  // Only the fresh team was ever sent to the game.
  const starts = (await readInvokeLog(page)).filter((c) => c.command === "test_battle");
  const sent = starts.flatMap((c) =>
    ((c.args as { champs: [number, string, number | null][] }).champs ?? []).map((x) => x[2]),
  );
  expect(sent).not.toContain(60);
  expect(sent).toContain(61);
});
