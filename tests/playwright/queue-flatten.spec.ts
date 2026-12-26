/**
 * Flatten (docs/optimizer-queue.md): a gear group's header carries a toggle;
 * flat, the group is one numbered order across its teams with each champion
 * once (her other copy a "+1" badge), a row drags across team boundaries, and
 * pressing the toggle again restores the team blocks with the order remembered.
 * A running group's toggle is inert: `queueFlatten.test.ts` holds the rule,
 * and the layout pictures (`optimizer-layout-shots`) the look.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";
import { pointerDrag } from "./drag";

const team = (name: string, heroId: number) => ({
  name,
  color: "#4dd0c0",
  unnamed: false,
  entries: { [String(heroId)]: { savedAt: 1, gear: {} } },
  plan: { members: [{ heroId }], reserveTop: 1 },
});
const TEAMS = {
  order: ["t1", "t2", "t3"],
  teams: { t1: team("Alpha", 60), t2: team("Bravo", 61), t3: team("Charlie", 61) },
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

const waitingTeam = (id: string, teamId: string) => ({
  id,
  kind: "team",
  state: "waiting",
  teamId,
  group: "gear",
  members: {},
  skippedMembers: [],
  skipped: false,
  outcomes: {},
});

const QUEUE = {
  groups: ["gear"],
  entries: [waitingTeam("a", "t1"), waitingTeam("b", "t2"), waitingTeam("c", "t3")],
  reserved: {},
  held: {},
};

async function open(page: Page, queue: Record<string, unknown>) {
  const base = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, {
    overrides: {
      store_get: {
        ...base,
        champions: { champions: [champ(60, 1001), champ(61, 1002)] },
        bonuses: { heroes: { "60": { base: {}, total: {}, artifacts: {} } } },
        settings: { "60": { ehpPriority: 100 }, "61": { ehpPriority: 100 } },
        ui: { lastChampionId: 60 },
        teams: TEAMS,
        optimizerQueue: queue,
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByText("Run queue", { exact: true })).toBeVisible();
}

const gear = (page: Page) => page.locator('[data-queue-group="gear"]');
const flatRows = (page: Page) => gear(page).locator("[data-queue-flat-row]");

async function lastQueue(page: Page) {
  const log = await readInvokeLog(page);
  return log.filter((c) => c.command === "store_save_optimizer_queue").at(-1)?.args.queue as
    | {
        flat: string[];
        flatOrder: Record<string, { entryId: string; heroId: number }[]>;
      }
    | undefined;
}

test("Flatten: one order across the teams, her second copy a +1, drag, and back", async ({
  page,
}) => {
  await open(page, QUEUE);
  const toggle = gear(page).locator('[data-group-slot="flatten"]');
  await expect(gear(page).getByRole("button", { name: "Alpha" })).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(toggle).toHaveAccessibleName("Back to team by team");
  // Each champion once: two rows for three team entries, her copy a badge.
  await expect(flatRows(page)).toHaveCount(2);
  await expect(gear(page).getByText("+1", { exact: true })).toHaveCount(1);
  await expect(gear(page).getByRole("button", { name: "Alpha" })).toHaveCount(0);
  await expect.poll(async () => (await lastQueue(page))?.flat).toEqual(["gear"]);

  // Her second row drags above the first, across the team boundary.
  const first = flatRows(page).nth(0);
  const second = flatRows(page).nth(1);
  // The name is the row's one button with words in it, and the grip.
  const nameButton = second.locator("button", { hasText: /\S/ }).first();
  const secondName = ((await nameButton.textContent()) ?? "").trim();
  await pointerDrag(page, nameButton, first);
  await expect(flatRows(page).nth(0)).toContainText(secondName);
  await expect.poll(async () => (await lastQueue(page))?.flatOrder.gear?.[0]?.heroId).toBe(61);

  // Back: the team blocks return and the flat order is kept.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(flatRows(page)).toHaveCount(0);
  await expect(gear(page).getByRole("button", { name: "Alpha" })).toBeVisible();
  await expect(gear(page).getByRole("button", { name: "Charlie" })).toBeVisible();
  await expect.poll(async () => (await lastQueue(page))?.flat).toEqual([]);
  expect((await lastQueue(page))?.flatOrder.gear?.[0]?.heroId).toBe(61);
});

test("a queue stored before Flatten reads back team by team", async ({ page }) => {
  await open(page, QUEUE);
  await expect(gear(page).getByRole("button", { name: "Bravo" })).toBeVisible();
  await expect.poll(async () => (await lastQueue(page))?.flat).toEqual([]);
});
