/**
 * The run queue's ticks carry the app's "all of them" gesture:
 * Ctrl/⌘-click or right-click on any tick gives every sibling
 * tick its new state — every entry, or every member of that team.
 */
import { rightClickPick } from "./menus";
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";

type WrittenQueue = {
  entries: { id: string; skipped?: boolean; skippedMembers?: number[] }[];
};

const KAEL = {
  id: "a",
  kind: "single" as const,
  state: "waiting",
  heroId: 60,
  presetId: null,
  settings: null,
  reserves: true,
  reserveTop: 1,
  outcome: null,
  skipped: false,
};
const ATHEL = { ...KAEL, id: "b", heroId: 61 };

const TEAMS = {
  order: ["p1"],
  teams: {
    p1: {
      name: "CB team",
      color: "#4dd0c0",
      entries: { "60": { savedAt: 1, gear: {} }, "61": { savedAt: 1, gear: {} } },
      plan: { members: [{ heroId: 60 }, { heroId: 61 }, { heroId: 62 }, { heroId: 63 }] },
    },
  },
};
const TEAM_ENTRY = {
  id: "t",
  kind: "team" as const,
  state: "waiting",
  teamId: "p1",
  reserves: true,
  members: {},
  skippedMembers: [],
  skipped: false,
  outcomes: {},
};

async function open(page: Page, queue: Record<string, unknown>) {
  const d = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  d.bonuses = { heroes: { "60": { base: {}, total: {}, artifacts: {} } } };
  d.settings = { "60": { ehpPriority: 100 } };
  d.ui = { lastChampionId: 60 };
  d.teams = TEAMS;
  d.optimizerQueue = queue;
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: d } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

const card = (page: Page) =>
  page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Run queue", { exact: true }) })
    .first();

/** The kept entries only: the page's own subject waits below them as a draft
 *  (dashed), with presses of its own. */
const kept = (page: Page) => card(page).locator("[data-queue-entry]:not([data-queue-draft])");

async function savedQueue(page: Page): Promise<WrittenQueue | undefined> {
  const log = await readInvokeLog(page);
  const writes = log.filter((c) => c.command === "store_save_optimizer_queue");
  return writes[writes.length - 1]?.args?.queue as WrittenQueue | undefined;
}

test("Ctrl-click on an entry's tick sets every entry aside, right-click brings all back", async ({
  page,
}) => {
  await open(page, { entries: [KAEL, ATHEL], reserved: {}, held: {} });
  const ticks = card(page).getByRole("checkbox", { name: "Runs next time" });
  await expect(ticks).toHaveCount(2);
  // The hover says the gesture is there.
  await ticks.first().hover();
  await expect(page.getByText("Ctrl-click: all of them")).toBeVisible();

  await ticks.first().click({ modifiers: ["ControlOrMeta"] });
  await expect
    .poll(async () => (await savedQueue(page))?.entries.map((e) => e.skipped))
    .toEqual([true, true]);
  await expect(ticks.nth(1)).not.toBeChecked();

  await rightClickPick(page, ticks.nth(1), "All of them");
  await expect
    .poll(async () => (await savedQueue(page))?.entries.map((e) => e.skipped))
    .toEqual([false, false]);
  await expect(ticks.first()).toBeChecked();
});

test("the same gesture on a member's tick reaches every member of that team", async ({ page }) => {
  await open(page, { entries: [TEAM_ENTRY], reserved: {}, held: {} });
  // A team waiting in the queue is already open.
  await expect(card(page).getByRole("button", { name: "Hide members" })).toBeVisible();
  const ticks = kept(page).getByRole("checkbox", { name: "Runs next time" });
  // The team's own tick, then four members'.
  await expect(ticks).toHaveCount(5);

  await rightClickPick(page, ticks.nth(1), "All of them");
  await expect
    .poll(async () => (await savedQueue(page))?.entries[0]?.skippedMembers?.length)
    .toBe(4);
  // The team's own tick is not a member: it stays.
  expect((await savedQueue(page))?.entries[0]?.skipped).toBe(false);

  await ticks.nth(2).click({ modifiers: ["ControlOrMeta"] });
  await expect
    .poll(async () => (await savedQueue(page))?.entries[0]?.skippedMembers?.length)
    .toBe(0);
});
