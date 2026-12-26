/**
 * A queued team's members reorder by dragging a name within the team
 * — the name is the drag source, no handle.
 */
import { expect, test, type Page } from "./fixtures";
import { pointerDrag } from "./drag";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

async function open(page: Page) {
  const d = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  d.bonuses = { heroes: { "60": { base: {}, total: {}, artifacts: {} } } };
  d.settings = { "60": { ehpPriority: 100 } };
  d.ui = { lastChampionId: 60, lastTeamId: "p1" };
  d.teams = {
    order: ["p1"],
    teams: {
      p1: {
        name: "CB team",
        color: "#4dd0c0",
        entries: { "60": { savedAt: 1, gear: {} }, "61": { savedAt: 1, gear: {} } },
        plan: { members: [{ heroId: 60 }, { heroId: 61 }] },
      },
    },
  };
  d.optimizerQueue = {
    entries: [
      { id: "t", kind: "team", state: "waiting", teamId: "p1", reserves: true, members: {} },
    ],
    reserved: {},
  };
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: d } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
}

const card = (page: Page) =>
  page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Run queue", { exact: true }) })
    .first();

test("a queued team's member drags into another place by her name", async ({ page }) => {
  await open(page);
  // A team waiting in the queue is already open.
  await expect(card(page).getByRole("button", { name: "Hide members" })).toBeVisible();
  const kael = card(page).getByRole("button", { name: /^Kael/ });
  const athel = card(page).getByRole("button", { name: /^Athel/ });
  expect((await athel.boundingBox())!.y).toBeGreaterThan((await kael.boundingBox())!.y);

  await pointerDrag(page, athel, kael);

  await expect
    .poll(async () => (await athel.boundingBox())!.y < (await kael.boundingBox())!.y)
    .toBe(true);
});
