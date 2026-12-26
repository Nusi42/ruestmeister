/**
 * Siege battles played by hand: the Arena page's Siege
 * tab learns them from the recorded fights. A test battle against a clan
 * member's defence is marked and left out of the win chance until "Count
 * test battles" is on; a real one counts. Both name their enemy.
 */
import { expect, test, type Page } from "./fixtures";
import { byArg, mockTauri, readInvokeLog } from "./tauri-mock";
import { openSettingsTab } from "./nav";

const NOW = Date.now();
const SIEGE_STAGE = 11019001;
const fought = (key: string, atMs: number, friendly: boolean, enemyUserId: number) => ({
  key,
  startedMs: atMs,
  turns: 21,
  stageId: SIEGE_STAGE,
  engineVersion: 0,
  allies: [],
  allyTypeIds: [4426, 3566, 4756, 6206],
  allyHeroIds: [],
  enemies: [],
  enemyTypeIds: [4426, 3566, 4756, 6206],
  allyUnitIds: [],
  enemyUnitIds: [],
  hasBoss: false,
  skillsCast: [],
  effectsSeen: [],
  victory: true,
  friendly,
  enemyUserId,
  enemyName: `Opponent ${enemyUserId}`,
  // The mock's account: the archive's fights of other accounts never join.
  account: "test-social-1",
});
const FIGHTS = [
  fought("test", NOW - 7_200_000, true, 7),
  fought("real", NOW - 3_600_000, false, 8),
];

type Saved = { countTestFights: boolean; leftOutBattles: string[]; battles: { id: string }[] };
const lastSaved = async (page: Page) =>
  (await readInvokeLog(page))
    .filter((c) => c.command === "store_save_family" && c.args.family === "arenaLog")
    .at(-1)?.args.value as Saved | undefined;

const row = (page: Page, id: number) =>
  page.getByRole("button", { name: new RegExp(`\\bOpponent ${id}\\b`) });

test("a Siege test battle is marked and left out until test battles count", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      fight_archive_list: FIGHTS,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Arena stats" }).click();
  await page.getByRole("tab", { name: "Siege", exact: true }).click();
  await page.getByRole("tab", { name: "Battles", exact: true }).click();

  // Both battles join, named; only the test one is marked and left out.
  await expect(row(page, 7)).toBeVisible();
  await expect(row(page, 8)).toBeVisible();
  await expect(row(page, 7).getByRole("img", { name: "Test battle", exact: true })).toBeVisible();
  await expect(row(page, 8).getByRole("img", { name: "Test battle", exact: true })).toHaveCount(0);
  await expect.poll(async () => (await lastSaved(page))?.leftOutBattles).toEqual(["hand-test"]);

  // Settings' "Count test battles" (app-wide) brings it back at the next
  // read of the log; switched off, it is left out again.
  const count = page.getByRole("switch", { name: "Count test battles" });
  const turn = async () => {
    await page.getByRole("button", { name: "Settings" }).click();
    await openSettingsTab(page, "Battle AI");
    await count.click();
    await page.getByRole("button", { name: "Arena stats" }).click();
  };
  await turn();
  await expect.poll(async () => (await lastSaved(page))?.countTestFights).toBe(true);
  expect((await lastSaved(page))?.leftOutBattles).toEqual([]);
  await turn();
  await expect.poll(async () => (await lastSaved(page))?.leftOutBattles).toEqual(["hand-test"]);
});
