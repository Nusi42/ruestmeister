/**
 * EQUIP TEAM ON THE RUN CARD: the picked team's saved gear goes back on the
 * champions Play fields, through the same preview → confirm walk the Teams
 * page runs. The hanger beside the Team row stands only while one of them
 * wears other gear, and its slot is laid out either way — equipping never
 * moves the row.
 */
import { expect, test } from "./fixtures";
import { pickBattleTeam } from "./picker";
import {
  artifactRow,
  championRow,
  DEFAULT_RESPONSES,
  mockTauri,
  readInvokeLog,
  teamOf,
} from "./tauri-mock";

/** Kael (60) wears `kaelWears` in slot 1; Athel (61) wears #9002. The team
 *  saved Kael in #9002. */
function dump(kaelWears: number) {
  const base = DEFAULT_RESPONSES.store_get as Record<string, unknown>;
  return {
    ...base,
    artifacts: { artifacts: [artifactRow(9001, 1), artifactRow(9002, 1)] },
    champions: {
      champions: [
        championRow(60, 1001, { "1": kaelWears }),
        championRow(61, 1022, kaelWears === 9002 ? {} : { "1": 9002 }),
      ],
    },
    teams: {
      order: ["p1"],
      teams: {
        p1: teamOf([60], {
          name: "CB team",
          entries: { "60": { savedAt: 1, gear: { "1": 9002 } } },
        }),
      },
      groups: [],
    },
  };
}

const step = {
  slot: 1,
  artifactId: 9002,
  displaced: 9001,
  fromHero: 61,
  action: "equip",
  done: false,
  error: null,
};

test("Equip team on the Run card puts the saved gear back after a confirm", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      store_get: dump(9001),
      preview_equip_batch: [
        { heroId: 60, outcome: { planned: true, route: "bulk", steps: [step] }, error: null },
      ],
      execute_equip: { planned: false, route: "bulk", steps: [{ ...step, done: true }] },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await pickBattleTeam(page, /CB team/);

  const equip = page.getByRole("button", { name: "Equip team" });
  await expect(equip).toBeVisible();
  await expect(equip).toBeEnabled();
  // Showing it reads nothing from the game.
  expect((await readInvokeLog(page)).map((c) => c.command)).not.toContain("preview_equip_batch");

  await equip.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Equip team — CB team")).toBeVisible();
  await expect(page.getByText("1 piece would move", { exact: false })).toBeVisible();
  const planned = (await readInvokeLog(page)).filter((c) => c.command === "preview_equip_batch");
  expect(planned.length).toBe(1);
  expect(planned[0].args).toMatchObject({ targets: [{ heroId: 60, ids: [9002] }] });
  // Nothing is written before the confirm.
  expect((await readInvokeLog(page)).map((c) => c.command)).not.toContain("execute_equip");

  await dialog.getByRole("button", { name: "Equip", exact: true }).click();
  await expect(page.getByText("1 of 1 piece moved")).toBeVisible();
  const writes = (await readInvokeLog(page)).filter((c) => c.command === "execute_equip");
  expect(writes.length).toBe(1);
  expect(writes[0].args).toMatchObject({ heroId: 60, ids: [9002] });
});

test("a team wearing its saved gear keeps the Equip team slot, hidden", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: { store_get: dump(9002) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await pickBattleTeam(page, /CB team/);

  await expect(page.getByRole("button", { name: "Team: CB team" })).toBeVisible();
  // Laid out (so it holds its room) but not shown.
  const slot = page.getByRole("button", { name: "Equip team", includeHidden: true });
  await expect(slot).toHaveCount(1);
  await expect(slot).toBeHidden();
});

test("a Grim Forest team counts its whole pool, not the first five", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  const store = dump(9001);
  // Kael (drifted) is SIXTH: the fight picks its five from the whole deck.
  const pool = [62, 63, 64, 65];
  store.champions.champions.push(...pool.map((id) => championRow(id, 1022, {})));
  store.teams.teams.p1 = teamOf([61, ...pool, 60], {
    name: "CB team",
    entries: {
      ...Object.fromEntries([61, ...pool].map((id) => [String(id), { savedAt: 1, gear: {} }])),
      "60": { savedAt: 1, gear: { "1": 9002 } },
    },
    battle: { place: { t: "grimForest", difficulty: "Normal", stage: null, stageId: null } },
  });
  await mockTauri(page, { overrides: { store_get: store } });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await pickBattleTeam(page, /CB team/);

  await expect(page.getByRole("button", { name: "Equip team" })).toBeVisible();
});
