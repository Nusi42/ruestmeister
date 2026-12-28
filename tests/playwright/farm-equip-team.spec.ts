/**
 * EQUIP TEAM ON THE FARM PAGE: a farm that plays a saved team whose champions
 * wear other gear than it saved shows the Battle page's hanger beside the
 * team, and the press runs the same preview → confirm walk
 * (`battle-equip-team.spec.ts`). A team wearing its gear shows nothing; food
 * swapped into the empty places is never counted.
 */
import { expect, test, type Page } from "./fixtures";
import { openPage } from "./nav";
import {
  artifactRow,
  byArg,
  championRow,
  DEFAULT_RESPONSES,
  mockTauri,
  readInvokeLog,
  teamOf,
} from "./tauri-mock";

/** Kael (60) wears `kaelWears` in slot 1; a champion off the team (61) wears
 *  #9002 otherwise, and so is food the farm may swap in. The team saved Kael
 *  in #9002. */
function store(kaelWears: number) {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  return {
    ...base,
    artifacts: { artifacts: [artifactRow(9001, 1), artifactRow(9002, 1)] },
    champions: {
      champions: [
        championRow(60, 1001, { "1": kaelWears }),
        championRow(61, 1022, kaelWears === 9002 ? { "1": 9001 } : { "1": 9002 }),
      ],
    },
    teams: {
      order: ["p1"],
      teams: {
        p1: teamOf([60], {
          name: "Farm team",
          entries: { "60": { savedAt: 1, gear: { "1": 9002 } } },
        }),
      },
      groups: [],
    },
  };
}

const farms = byArg("family", {
  farms: {
    farm: {
      id: "f1",
      place: {
        t: "stageArea",
        area: "Story",
        region: "Region1",
        difficulty: "Normal",
        stage: 1,
        stageId: 1011001,
      },
      team: { teamId: "p1", members: [], fill: "food" },
      goals: [],
      stop: [{ kind: "lossesInRow", count: 3 }],
    },
  },
});

const step = {
  slot: 1,
  artifactId: 9002,
  displaced: 9001,
  fromHero: 61,
  action: "equip",
  done: false,
  error: null,
};

async function boot(page: Page, overrides: Record<string, unknown>) {
  await page.setViewportSize({ width: 1600, height: 1100 });
  await mockTauri(page, { overrides: { store_load_family: farms, ...overrides } });
  await page.goto("/");
  await openPage(page, "Farm");
  await expect(page.getByTestId("farm-settings")).toContainText("Saved team: Farm team");
}

test("Equip team beside a farm's saved team puts its gear back after a confirm", async ({
  page,
}) => {
  await boot(page, {
    store_get: store(9001),
    preview_equip_batch: [
      { heroId: 60, outcome: { planned: true, route: "bulk", steps: [step] }, error: null },
    ],
    execute_equip: { planned: false, route: "bulk", steps: [{ ...step, done: true }] },
  });
  const equip = page.getByTestId("farm-settings").getByRole("button", { name: "Equip team" });
  await expect(equip).toBeVisible();
  await expect(equip).toBeEnabled();
  expect((await readInvokeLog(page)).map((c) => c.command)).not.toContain("preview_equip_batch");

  await equip.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Equip team — Farm team")).toBeVisible();
  const planned = (await readInvokeLog(page)).filter((c) => c.command === "preview_equip_batch");
  expect(planned.length).toBe(1);
  // The team's member only: the food champion wearing the piece is not a target.
  expect(planned[0].args).toMatchObject({ targets: [{ heroId: 60, ids: [9002] }] });
  expect((await readInvokeLog(page)).map((c) => c.command)).not.toContain("execute_equip");

  await dialog.getByRole("button", { name: "Equip", exact: true }).click();
  await expect(page.getByText("1 of 1 piece moved")).toBeVisible();
  const writes = (await readInvokeLog(page)).filter((c) => c.command === "execute_equip");
  expect(writes.length).toBe(1);
  expect(writes[0].args).toMatchObject({ heroId: 60, ids: [9002] });
});

test("a farm's team wearing its saved gear keeps the Equip team slot, hidden", async ({ page }) => {
  await boot(page, { store_get: store(9002) });
  const slot = page
    .getByTestId("farm-settings")
    .getByRole("button", { name: "Equip team", includeHidden: true });
  await expect(slot).toHaveCount(1);
  await expect(slot).toBeHidden();
});
