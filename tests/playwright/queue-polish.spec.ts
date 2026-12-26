/**
 * Queue polish: Solo is hidden while empty and shows
 * as a drop zone during a drag; the only gear group is cleared, never
 * removed; the draft is a normal entry with a dashed border whose presses
 * work (they keep it first); a team goes into the LAST gear group, at its end.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog, slow } from "./tauri-mock";
import { pointerDrag } from "./drag";

const RUN_RESULT = {
  accountId: "test-social-1",
  championId: 60,
  elapsedMs: 1200,
  outcome: {
    builds: [
      { score: 1, totals: [1000, 0, 0, 0, 0, 0, 0, 0], piece_ids: [9001], sets: [], damage: null },
    ],
    evaluated: 1,
    checked: 1,
    complete: true,
    reduction: [],
  },
  pool: { owned: 2, total: 2 },
  currentDamage: null,
  currentScore: 0.5,
};

const team = (name: string, ids: number[]) => ({
  name,
  color: "#4dd0c0",
  unnamed: false,
  entries: Object.fromEntries(ids.map((h) => [String(h), { savedAt: 1, gear: {} }])),
  plan: { members: ids.map((heroId) => ({ heroId })), reserveTop: 1 },
});
const TEAMS = {
  order: ["t1", "t2"],
  teams: { t1: team("Lizardmen", [60, 61]), t2: team("Dwarves", [62, 63]) },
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

const waitingTeam = (id: string, teamId: string, group: string) => ({
  id,
  kind: "team",
  state: "waiting",
  teamId,
  members: {},
  skippedMembers: [],
  skipped: false,
  outcomes: {},
  group,
});

async function open(page: Page, queue: Record<string, unknown>, slowRun = false) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  const base = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  const dump = {
    ...base,
    champions: {
      champions: [champ(60, 1001), champ(61, 1002), champ(62, 1003), champ(63, 1004)],
    },
    bonuses: { heroes: { "60": { base: {}, total: {}, artifacts: {} } } },
    settings: { "60": { ehpPriority: 100 }, "61": { ehpPriority: 100 } },
    // The subject is the team Lizardmen: its draft goes into a gear group.
    ui: { lastTeamId: "t1" },
    teams: TEAMS,
    optimizerQueue: queue,
  };
  await mockTauri(page, {
    overrides: {
      store_get: dump,
      optimizer_run_account: slowRun ? slow(RUN_RESULT, 600_000) : RUN_RESULT,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByText("Run queue", { exact: true })).toBeVisible();
}

const group = (page: Page, kind: "solo" | "gear") => page.locator(`[data-queue-group="${kind}"]`);
const draftRow = (page: Page) => page.locator("[data-queue-draft]");

type Saved = {
  groups: string[];
  entries: { id: string; group: string; teamId?: string; skipped: boolean }[];
};
async function lastQueue(page: Page) {
  const log = await readInvokeLog(page);
  return log.filter((c) => c.command === "store_save_optimizer_queue").at(-1)?.args.queue as
    Saved | undefined;
}

test("Solo is hidden while empty and is a drop zone while an entry is dragged", async ({
  page,
}) => {
  await open(page, {
    groups: ["g1"],
    entries: [waitingTeam("a", "t2", "g1")],
    reserved: {},
    held: {},
  });
  await expect(group(page, "gear")).toBeVisible();
  await expect(group(page, "solo")).toHaveCount(0);
  await expect(page.getByText("empty · drop a team or champion here")).toHaveCount(0);
  const grip = group(page, "gear").getByLabel("Reorder").first();
  await pointerDrag(page, grip, group(page, "solo"));
  await expect.poll(async () => (await lastQueue(page))?.entries[0]?.group).toBe("solo");
  // Now it holds something, so it stays.
  await expect(group(page, "solo").getByRole("button", { name: "Dwarves" })).toBeVisible();
});

test("the only gear group is cleared, not removed", async ({ page }) => {
  await open(page, {
    groups: ["g1"],
    entries: [waitingTeam("a", "t2", "g1")],
    reserved: {},
    held: {},
  });
  await group(page, "gear").getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Remove group" })).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Clear group" }).click();
  // It asks first, as every big removal does.
  await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  await expect.poll(async () => (await lastQueue(page))?.entries.length).toBe(0);
  expect((await lastQueue(page))?.groups).toEqual(["g1"]);
  await expect(group(page, "gear")).toBeVisible();
});

test("with two gear groups the menu removes the group", async ({ page }) => {
  await open(page, { groups: ["g1", "g2"], entries: [], reserved: {}, held: {} });
  await group(page, "gear").nth(1).getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Clear group" })).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: "Remove group" })).toBeVisible();
});

test("a team goes into the last gear group, at its end", async ({ page }) => {
  await open(page, {
    groups: ["g1", "g2"],
    entries: [waitingTeam("a", "t2", "g2"), waitingTeam("b", "t2", "g1")],
    reserved: {},
    held: {},
  });
  await expect(page.getByRole("button", { name: "Into Group 2" })).toBeVisible();
  await page.getByRole("button", { name: "Keep in queue", exact: true }).click();
  await expect
    .poll(async () =>
      (await lastQueue(page))?.entries.filter((e) => e.group === "g2").map((e) => e.teamId),
    )
    .toEqual(["t2", "t1"]);
});

test("the draft is a normal entry with only a dashed border", async ({ page }) => {
  await open(page, { entries: [], reserved: {}, held: {} });
  const row = draftRow(page);
  await expect(row).toHaveCount(1);
  const look = await row.evaluate((el) => ({
    style: getComputedStyle(el).borderTopStyle,
    opacity: getComputedStyle(el).opacity,
  }));
  expect(look).toEqual({ style: "dashed", opacity: "1" });
  // Its tick, its presses and its bin are drawn as on any entry.
  await expect(row.getByRole("checkbox", { name: "Runs next time" }).first()).toBeVisible();
  await expect(row.getByRole("button", { name: "Run again from here" }).first()).toBeVisible();
  // Its bin takes it off the screen: with no other row, nothing is shown.
  await row.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(draftRow(page)).toHaveCount(0);
  await expect(page.getByText("Pick a champion or a team to work on.")).toBeVisible();
  expect((await lastQueue(page))?.entries ?? []).toHaveLength(0);
});

test("a press on the draft keeps it first: the tick", async ({ page }) => {
  await open(page, { entries: [], reserved: {}, held: {} }, true);
  await draftRow(page).getByRole("checkbox", { name: "Runs next time" }).first().click();
  await expect
    .poll(async () => (await lastQueue(page))?.entries.map((e) => e.skipped))
    .toEqual([true]);
  // It is a kept entry now: its border is the normal one.
  await expect(draftRow(page)).toHaveCount(0);
});

test("a rerun press on the draft keeps it and runs", async ({ page }) => {
  await open(page, { entries: [], reserved: {}, held: {} }, true);
  await draftRow(page).getByRole("button", { name: "Run again from here" }).first().click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  await expect.poll(async () => (await lastQueue(page))?.entries.length).toBe(1);
  await expect(draftRow(page)).toHaveCount(0);
});

test("Teams: Queue puts a team at the end of the last gear group; Optimize says where it goes", async ({
  page,
}) => {
  await open(page, {
    groups: ["g1", "g2"],
    entries: [waitingTeam("a", "t2", "g2")],
    reserved: {},
    held: {},
  });
  await page.getByRole("button", { name: "Teams" }).click();
  await page
    .getByRole("button", { name: /^Lizardmen/ })
    .first()
    .click();
  // `.last()`: the sidebar carries a "Queue" page button too.
  const optimize = page.getByRole("button", { name: "Optimize", exact: true }).last();
  await optimize.hover();
  await expect(page.getByText("Opens it in the Optimizer.")).toBeVisible();
  await page.getByRole("button", { name: "Queue", exact: true }).last().click();
  await expect
    .poll(async () =>
      (await lastQueue(page))?.entries.filter((e) => e.group === "g2").map((e) => e.teamId),
    )
    .toEqual(["t2", "t1"]);
});

test("a New gear group zone shows while dragging; dropping on it starts a group", async ({
  page,
}) => {
  await open(page, {
    groups: ["g1"],
    entries: [waitingTeam("a", "t2", "g1")],
    reserved: {},
    held: {},
  });
  await expect(page.locator('[data-queue-group="new"]')).toHaveCount(0);
  const grip = group(page, "gear").getByLabel("Reorder").first();
  await pointerDrag(page, grip, page.locator('[data-queue-group="new"]'));
  await expect.poll(async () => (await lastQueue(page))?.groups.length).toBe(2);
  const q = (await lastQueue(page))!;
  expect(q.entries[0].group).toBe(q.groups[1]);
  // The zone is gone again once the drag is over.
  await expect(page.locator('[data-queue-group="new"]')).toHaveCount(0);
});

test("the draft drags like any entry: a drop keeps it first, then moves it", async ({ page }) => {
  await open(page, { groups: ["g1"], entries: [], reserved: {}, held: {} });
  await pointerDrag(page, draftRow(page).getByLabel("Reorder").first(), group(page, "solo"));
  await expect
    .poll(async () => (await lastQueue(page))?.entries.map((e) => e.group))
    .toEqual(["solo"]);
  // Kept: a solid border, in Solo, and no draft is left behind.
  await expect(draftRow(page)).toHaveCount(0);
  await expect(group(page, "solo").getByRole("button", { name: "Lizardmen" })).toBeVisible();
});

test("the draft dropped on the New gear group zone is kept in a new group", async ({ page }) => {
  await open(page, { groups: ["g1"], entries: [], reserved: {}, held: {} });
  await pointerDrag(
    page,
    draftRow(page).getByLabel("Reorder").first(),
    page.locator('[data-queue-group="new"]'),
  );
  await expect.poll(async () => (await lastQueue(page))?.groups.length).toBe(2);
  const q = (await lastQueue(page))!;
  expect(q.entries.map((e) => e.group)).toEqual([q.groups[1]]);
  await expect(draftRow(page)).toHaveCount(0);
});

test("a cancelled draft drag keeps nothing", async ({ page }) => {
  await open(page, { groups: ["g1"], entries: [], reserved: {}, held: {} });
  const box = (await draftRow(page).getByLabel("Reorder").first().boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 30, { steps: 5 });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(draftRow(page)).toHaveCount(1);
  expect((await lastQueue(page))?.entries ?? []).toHaveLength(0);
});

test("pointing at a draft's rerun press says what it will do once kept", async ({ page }) => {
  // Entry "a" (team Dwarves) holds builds in the same gear group.
  await open(page, {
    groups: ["g1"],
    entries: [{ ...waitingTeam("a", "t2", "g1"), state: "done", members: { "62": "done" } }],
    reserved: { "a:62": [9001] },
    held: {},
  });
  await draftRow(page).getByRole("button", { name: "Run again from here" }).first().hover();
  await expect(page.getByText(/keeps? their builds?/)).toBeVisible();
  await expect(page.getByText("All your gear is open to them.")).toHaveCount(0);
});
