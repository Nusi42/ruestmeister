/**
 * NEW GEAR PER STEP: a team step with gear handling
 * on sells what its battles dropped, as a farm does; older gear is left
 * alone. A step without the setting never reads the game's gear for it.
 */
import { expect, test } from "./fixtures";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";
import {
  afterCommand,
  byArg,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";
import { openPage } from "./nav";

const PLACE = { t: "dungeon", region: "dragon", stage: 6, stageId: 2199001 };

/** The account, with loose pieces `drops` added (id → level). */
function withDrops(drops: Record<number, number>, stamp: number) {
  const store = storeWithTeams({ t1: teamOf([60], { name: "Dragon", battle: { place: PLACE } }) });
  const row = store.artifacts.artifacts[0]!;
  return {
    ...store,
    artifacts: {
      artifacts: [
        ...store.artifacts.artifacts,
        ...Object.entries(drops).map(([id, level]) => ({ ...row, id: Number(id), level })),
      ],
    },
    familyMs: { ...(store as { familyMs?: object }).familyMs, artifacts: stamp },
  };
}

test("a team step sells the gear its battle dropped", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await mockTauri(page, {
    overrides: {
      // 9102 drops in the battle; the sellfile sells it and keeps 9101.
      store_get: afterCommand(
        "test_battle",
        withDrops({ 9101: 0 }, 1),
        afterCommand("execute_sell", withDrops({ 9101: 0, 9102: 0 }, 2), withDrops({ 9101: 0 }, 3)),
      ),
      sfc_verdicts: {
        fileName: "made-up.sfc",
        ruleCount: 1,
        receivedMs: 1,
        items: [9001, 9002, 9101, 9102].map((id) => ({ id, keep: id !== 9102, matched: [] })),
      },
      store_load_family: byArg("family", {
        arenaLog: null,
        routines: {
          list: [
            {
              id: "r1",
              name: "Gear",
              steps: [
                {
                  id: "s1",
                  k: "team",
                  teamId: "t1",
                  times: 1,
                  stopAfterMisses: 0,
                  how: { way: "quick", superRaid: false },
                  skipped: false,
                  gear: false,
                  newGear: { upgrade: { on: false }, sell: { on: true } },
                },
              ],
              cantStart: "skip",
              gemsPerDay: 0,
            },
          ],
          currentId: "r1",
        },
      }),
      place_gate: { open: true, level: null },
      recorder_fights: [
        { index: 0, started_ms: Date.now() - 5_000, turns: 2, opponent: "", won: true },
      ],
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect
    .poll(
      async () =>
        (await readInvokeLog(page))
          .filter((c) => c.command === "execute_sell")
          .map((c) => (c.args as { ids: number[] }).ids),
      { timeout: 45_000 },
    )
    .toEqual([[9102]]);
  await expect(page.getByText("New gear: 0 upgraded, 1 sold.").first()).toBeVisible();
});

test("a team step at an energy place plays until the energy runs out, off by default", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      store_get: withDrops({}, 1),
      place_cost: {
        charged: "start",
        first: [{ resource: "Energy", amount: 16 }],
        later: [{ resource: "Energy", amount: 16 }],
        unread: false,
        spent: [],
      },
      store_load_family: byArg("family", {
        arenaLog: null,
        routines: {
          list: [
            {
              id: "r1",
              name: "Energy",
              steps: [
                {
                  id: "s1",
                  k: "team",
                  teamId: "t1",
                  times: 3,
                  stopAfterMisses: 0,
                  how: { way: "quick", superRaid: false },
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
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByText("Dragon", { exact: true }).first().dblclick();
  const dialog = page.getByRole("dialog");
  const until = dialog.getByRole("switch", { name: "Until the energy runs out" });
  await expect(until).not.toBeChecked();
  // New gear is off until switched on.
  await expect(dialog.getByRole("switch", { name: "Sell new gear" })).not.toBeChecked();
  await until.click();
  await expect(until).toBeChecked();
  await expect(dialog.getByRole("spinbutton").first()).toBeDisabled();
});
