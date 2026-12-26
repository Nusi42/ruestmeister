/**
 * A CLICK on a champion in the run queue switches the champion and nothing
 * else — the tab stays where it was. A DOUBLE-click is
 * the ask for her Results tab. The member chips above the tabs answer the
 * same way.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

const KAEL = {
  id: "a",
  kind: "single" as const,
  state: "done",
  heroId: 60,
  presetId: null,
  settings: null,
  reserves: true,
  reserveTop: 1,
  outcome: { score: 1, base: 0.5, builds: 1, finishedMs: 1, pieces: [9001] },
  skipped: false,
};
const ATHEL = { ...KAEL, id: "b", heroId: 61, outcome: { ...KAEL.outcome, pieces: [9002] } };

async function open(page: Page) {
  const d = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  d.bonuses = {
    heroes: {
      "60": { base: {}, total: {}, artifacts: {} },
      "61": { base: {}, total: {}, artifacts: {} },
    },
  };
  d.settings = { "60": { ehpPriority: 100 }, "61": { ehpPriority: 100 } };
  d.ui = { lastChampionId: 60 };
  d.optimizerQueue = { entries: [KAEL, ATHEL], reserved: {}, held: {} };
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

const selectedTab = (page: Page) => page.getByRole("tab", { selected: true });

test("a click switches the champion and keeps the tab; a double-click opens her Results", async ({
  page,
}) => {
  await open(page);
  // Somewhere that is not Results, so a silent switch would show.
  await page.getByRole("tab", { name: "Sets", exact: true }).click();
  await expect(selectedTab(page)).toHaveText(/^Sets/);

  await card(page)
    .getByRole("button", { name: /^Athel/ })
    .click();
  await expect(page.getByRole("button", { name: "Kept in queue", exact: true })).toBeVisible();
  await expect(selectedTab(page)).toHaveText(/^Sets/);

  await card(page).getByRole("button", { name: /^Kael/ }).dblclick();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
  await expect(selectedTab(page)).toHaveText(/^Results/);
});
