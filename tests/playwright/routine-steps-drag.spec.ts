/**
 * A ROUTINE'S STEPS MOVE BY DRAG AND DROP: a step
 * pulled below another is saved in its new place, and one let go on the
 * drop-to-delete bar leaves the routine.
 */
import { acceptConfirm, declineConfirm } from "./confirm";
import { pointerDrag } from "./drag";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { byArg, mockTauri, readInvokeLog, storeWithTeams, teamOf } from "./tauri-mock";
import { openPage } from "./nav";

const PLACE = { t: "campaign", stageId: 101 };
const step = (id: string, teamId: string) => ({
  id,
  k: "team",
  teamId,
  times: 1,
  stopAfterMisses: 0,
  how: { way: "auto", superRaid: false },
  skipped: false,
  gear: false,
});

async function boot(page: Page) {
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams({
        t1: teamOf([60], { name: "First team", battle: { place: PLACE } }),
        t2: teamOf([61], { name: "Second team", battle: { place: PLACE } }),
      }),
      store_load_family: byArg("family", {
        arenaLog: null,
        routines: {
          list: [
            {
              id: "r1",
              name: "Order",
              steps: [step("s1", "t1"), step("s2", "t2")],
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
}

const savedIds = async (page: Page) => {
  const saves = (await readInvokeLog(page)).filter(
    (c) =>
      c.command === "store_save_family" && (c.args as { family: string }).family === "routines",
  );
  const last = saves.at(-1)?.args as { value: { list: { steps: { id: string }[] }[] } } | undefined;
  return last?.value.list[0]?.steps.map((s) => s.id);
};

test("a step dragged below another is saved there", async ({ page }) => {
  await boot(page);
  const first = page.getByText("First team", { exact: true }).first();
  const second = page.getByText("Second team", { exact: true }).first();
  await expect(second).toBeVisible();
  await pointerDrag(page, first, second);
  await expect.poll(() => savedIds(page)).toEqual(["s2", "s1"]);
});

test("a step let go on the drop-to-delete bar leaves the routine", async ({ page }) => {
  await boot(page);
  const first = page.getByText("First team", { exact: true }).first();
  await expect(first).toBeVisible();
  await pointerDrag(page, first, page.getByText("Drop here to delete"));
  // It asks, as the menu's Remove: Cancel keeps the step.
  await declineConfirm(page);
  await expect(first).toBeVisible();
  expect(await savedIds(page)).not.toEqual(["s2"]);
  await pointerDrag(page, first, page.getByText("Drop here to delete"));
  await acceptConfirm(page, "Remove");
  await expect.poll(() => savedIds(page)).toEqual(["s2"]);
});
