/**
 * ONE folding gesture, everywhere it applies (for the
 * gear grid; extended to the run queue).
 *
 * A chevron folds its own group. CTRL/⌘ with it — or a RIGHT-CLICK, which
 * asks the same thing without a keyboard — gives every sibling group that
 * same new state. The queue's teams are siblings under one card, so the
 * gesture belongs here for the same reason it belongs on a gear header.
 *
 * What this pins: the all-toggle takes its direction from the row the user
 * pressed (opening that one opens all, folding it folds all), and the plain
 * click still touches only its own team.
 */
import { rightClickPick } from "./menus";
import { expect, test } from "./fixtures";
import { mockTauri, DEFAULT_RESPONSES } from "./tauri-mock";

const TEAMS = {
  order: ["p1", "p2"],
  teams: {
    p1: {
      name: "CB team",
      color: "#4dd0c0",
      entries: { "60": { savedAt: 1, gear: {} } },
      plan: { members: [{ heroId: 60 }, { heroId: 61 }] },
    },
    p2: {
      name: "Arena team",
      color: "#f0a24d",
      entries: { "62": { savedAt: 1, gear: {} } },
      plan: { members: [{ heroId: 62 }, { heroId: 63 }] },
    },
  },
};

function dump() {
  const d = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  d.bonuses = { heroes: { "60": { base: {}, total: {}, artifacts: {} } } };
  // Every member weights a stat, so each one waits to search.
  d.settings = Object.fromEntries(["60", "61", "62", "63"].map((h) => [h, { ehpPriority: 100 }]));
  // On the first team, which is kept: so the screen's subject makes no draft
  // row to add marks of its own.
  d.ui = { lastChampionId: 60, lastTeamId: "p1" };
  d.teams = TEAMS;
  d.optimizerQueue = {
    entries: [
      {
        id: "a",
        kind: "team",
        state: "waiting",
        teamId: "p1",
        reserves: true,
        members: {},
        outcomes: {},
      },
      {
        id: "b",
        kind: "team",
        state: "waiting",
        teamId: "p2",
        reserves: true,
        members: {},
        outcomes: {},
      },
    ],
    reserved: {},
  };
  return d;
}

/** The member marks are the tell: one per member of an OPEN team, none for a
 *  folded one. Counting them counts what is unfolded — over a floor of TWO,
 *  the team headers' own marks (a waiting team wears
 *  the same hourglass its members do). */
const marks = (page: import("@playwright/test").Page) =>
  page.getByRole("img", { name: "Waiting its turn" });

test("a plain click folds only its own team", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();

  const chevrons = page.getByRole("button", { name: /^(Show|Hide) members$/ });
  await expect(chevrons).toHaveCount(2);
  // A team WAITING in the queue is unfolded: both teams, four members.
  await expect(marks(page)).toHaveCount(6);

  await chevrons.first().click();
  // Two members folded — the FIRST team's. The second stayed open.
  await expect(marks(page)).toHaveCount(4);
});

test("Ctrl-click opens every team, and folds every team back", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();

  const chevrons = page.getByRole("button", { name: /^(Show|Hide) members$/ });
  // Both teams start open. The gesture on an OPEN row folds everything,
  // direction taken from the row pressed.
  await chevrons.first().click({ modifiers: ["ControlOrMeta"] });
  await expect(marks(page)).toHaveCount(2);

  // And on a folded row it opens every team, all four members.
  await chevrons.first().click({ modifiers: ["ControlOrMeta"] });
  await expect(marks(page)).toHaveCount(6);
});

test("right-click asks the same thing without a keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();

  const chevrons = page.getByRole("button", { name: /^(Show|Hide) members$/ });
  await rightClickPick(page, chevrons.last(), "Collapse all of them");
  await expect(marks(page)).toHaveCount(2);

  await rightClickPick(page, chevrons.last(), "Expand all of them");
  await expect(marks(page)).toHaveCount(6);
});
