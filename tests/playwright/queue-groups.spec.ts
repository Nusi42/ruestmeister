/**
 * The run queue is groups (docs/optimizer-queue.md): Solo and gear groups,
 * always drawn, an entry moves between them by drag, two gear groups hold
 * nothing against each other, and a queue stored before groups reads back
 * with its reserving entries in the Gear group and its free ones in Solo.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";
import { pointerDrag } from "./drag";

const TEAMS = {
  order: ["t1"],
  teams: {
    t1: {
      name: "Lizardmen",
      color: "#4dd0c0",
      unnamed: false,
      entries: { "60": { savedAt: 1, gear: {} }, "61": { savedAt: 1, gear: {} } },
      plan: { members: [{ heroId: 60 }, { heroId: 61 }], reserveTop: 1 },
    },
  },
};

const champ = (id: number, typeId: number) => ({
  id,
  typeId,
  level: 60,
  grade: 6,
  marker: 0,
  reserves: false,
  inStorage: false,
  inReserve: false,
  artifacts: {},
});

function dump(queue: Record<string, unknown>) {
  const base = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  return {
    ...base,
    champions: { champions: [champ(60, 1001), champ(61, 1002)] },
    bonuses: { heroes: { "60": { base: {}, total: {}, artifacts: {} } } },
    settings: { "60": { ehpPriority: 100 }, "61": { ehpPriority: 100 } },
    ui: { lastChampionId: 60 },
    teams: TEAMS,
    optimizerQueue: queue,
  };
}

const waitingTeam = (id: string, group?: string) => ({
  id,
  kind: "team",
  state: "waiting",
  teamId: "t1",
  members: {},
  skippedMembers: [],
  skipped: false,
  outcomes: {},
  ...(group ? { group } : { reserves: true }),
});

async function open(page: Page, queue: Record<string, unknown>) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump(queue) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByText("Run queue", { exact: true })).toBeVisible();
}

const group = (page: Page, kind: "solo" | "gear") => page.locator(`[data-queue-group="${kind}"]`);

async function lastQueue(page: Page) {
  const log = await readInvokeLog(page);
  return log.filter((c) => c.command === "store_save_optimizer_queue").at(-1)?.args.queue as
    { groups: string[]; entries: { id: string; group: string }[] } | undefined;
}

test("Solo and the gear group are always drawn, each with its empty line", async ({ page }) => {
  await open(page, { entries: [], reserved: {}, held: {} });
  await expect(group(page, "solo")).toContainText("Solo");
  await expect(group(page, "gear")).toContainText("Gear group");
  // The screen's champion waits as the draft in Solo; the gear group is empty.
  await expect(group(page, "gear")).toContainText("empty · drop a team or champion here");
});

test("a queue stored before groups reads back: reserving in the Gear group, free in Solo", async ({
  page,
}) => {
  await open(page, {
    entries: [
      waitingTeam("a"),
      { id: "b", kind: "single", state: "waiting", heroId: 61, reserves: false, reserveTop: 0 },
    ],
    reserved: {},
    held: {},
  });
  await expect(group(page, "gear").getByRole("button", { name: "Lizardmen" })).toBeVisible();
  await expect(group(page, "solo").getByRole("button", { name: "Athel" })).toBeVisible();
  // The live shape is written back.
  await expect
    .poll(async () => JSON.stringify((await lastQueue(page))?.entries.map((e) => e.group)))
    .toBe(JSON.stringify(["solo", "gear"]));
});

test("dragging an entry onto another group moves it", async ({ page }) => {
  await open(page, {
    entries: [
      { id: "b", kind: "single", state: "waiting", heroId: 61, reserves: false, reserveTop: 0 },
    ],
    reserved: {},
    held: {},
  });
  const row = group(page, "solo").getByLabel("Reorder").first();
  await pointerDrag(page, row, group(page, "gear").getByText("Gear group", { exact: true }));
  await expect
    .poll(async () => (await lastQueue(page))?.entries.find((e) => e.id === "b")?.group)
    .toBe("gear");
  await expect(group(page, "gear").getByRole("button", { name: "Athel" })).toBeVisible();
});

test("two gear groups are named by place, and a group's menu removes it", async ({ page }) => {
  await open(page, {
    groups: ["g1", "g2"],
    entries: [waitingTeam("a", "g1"), waitingTeam("c", "g2")],
    reserved: {},
    held: {},
  });
  const groups = page.locator('[data-queue-group="gear"]');
  await expect(groups.nth(0)).toContainText("Group 1");
  await expect(groups.nth(1)).toContainText("Group 2");
  // The same team in both groups: nothing is kept between them, so neither
  // team shows a member as built above.
  await expect(page.getByRole("img", { name: /^Built above/ })).toHaveCount(0);

  await groups.nth(1).getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Remove group" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  await expect
    .poll(async () => JSON.stringify((await lastQueue(page))?.groups))
    .toBe(JSON.stringify(["g1"]));
  await expect(page.locator('[data-queue-group="gear"]').first()).toContainText("Gear group");
});
