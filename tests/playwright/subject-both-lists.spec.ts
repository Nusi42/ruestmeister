/**
 * TWO ROWS THAT BELONG TO NEITHER LIST, so they stand in BOTH.
 *
 *  - the SQUAD IN THE GAME'S PICKER right now: not saved, so not really a
 *    team; never fought, so not really a past battle;
 *  - the UNNAMED TEAM: a team you are working on, but with no name and no
 *    battle behind it either.
 *
 * Arguing each into one tab only makes the reader guess which. They go in
 * both, drawn by ONE component apiece so the two lists cannot drift into
 * spelling them differently.
 *
 * And the PRESS still says what it does on whichever list it was picked
 * from: taking the unnamed team is OK (it exists), seeding the live squad is
 * New (it makes a team out of who is standing there).
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, teamOf } from "./tauri-mock";
import { buildTeam, openSubject, pickTeamNamed, subjectFrame } from "./picker";

const TEAMS = {
  order: ["t1"],
  groups: [],
  teams: {
    t1: teamOf([60, 61], {
      name: "CB team",
      color: "#7c9c5a",
      plan: { members: [{ heroId: 60 }, { heroId: 61 }] },
    }),
  },
};

const LIVE_ROW = "Picked in the game right now";
const ADHOC_ROW = "Unnamed team";

async function openOptimizer(page: Page, extra: Record<string, unknown> = {}) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  dump.teams = TEAMS;
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump, ...extra } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

function footerVerbs(page: Page) {
  return page
    .getByRole("dialog")
    .locator(".MuiDialogActions-root button")
    .allTextContents()
    .then((v) => v.map((x) => x.trim()).filter(Boolean));
}

/** A draft on screen AND a stored team up, so both rows have something to
 *  show and neither is the subject. */
async function draftAndTeam(page: Page) {
  await buildTeam(page, ["Kael", "Athel"]);
  await expect(subjectFrame(page)).toContainText(ADHOC_ROW);
  await pickTeamNamed(page, /CB team/);
  await expect(subjectFrame(page)).toContainText("CB team");
}

test("both rows stand in the Team tab AND in Past battle", async ({ page }) => {
  await openOptimizer(page, { picker_squad: [60, 61] });
  await draftAndTeam(page);

  const dialog = await openSubject(page, "Team");
  await expect(dialog.getByRole("menuitem").filter({ hasText: LIVE_ROW })).toBeVisible();
  await expect(dialog.getByRole("menuitem").filter({ hasText: ADHOC_ROW })).toBeVisible();

  await dialog.getByRole("tab", { name: "Past battle" }).click();
  await expect(dialog.getByRole("menuitem").filter({ hasText: LIVE_ROW })).toBeVisible();
  await expect(dialog.getByRole("menuitem").filter({ hasText: ADHOC_ROW })).toBeVisible();
});

test("the unnamed team is TAKEN from either list, and the press says OK", async ({ page }) => {
  await openOptimizer(page, { picker_squad: [60, 61] });
  await draftAndTeam(page);

  // From PAST BATTLE, the tab whose every other row MAKES a team.
  const dialog = await openSubject(page, "Past battle");
  await dialog.getByRole("menuitem").filter({ hasText: ADHOC_ROW }).click();
  await expect.poll(() => footerVerbs(page)).toEqual(["Cancel", "OK"]);
  await dialog.getByRole("button", { name: "OK", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(subjectFrame(page)).toContainText(ADHOC_ROW);
});

test("the live squad MAKES a team from the Team tab, and the press says New", async ({ page }) => {
  await openOptimizer(page, { picker_squad: [60, 61] });
  await draftAndTeam(page);

  const dialog = await openSubject(page, "Team");
  await dialog.getByRole("menuitem").filter({ hasText: LIVE_ROW }).click();
  // It is not a stored team, so the press is the one that MAKES something —
  // the same word the Past battle tab's own rows carry.
  await expect.poll(() => footerVerbs(page)).toEqual(["Cancel", "New"]);
});

test("picking one row unpicks the other", async ({ page }) => {
  await openOptimizer(page, { picker_squad: [60, 61] });
  await draftAndTeam(page);
  const dialog = await openSubject(page, "Team");

  const live = dialog.getByRole("menuitem").filter({ hasText: LIVE_ROW });
  const adhoc = dialog.getByRole("menuitem").filter({ hasText: ADHOC_ROW });
  const stored = dialog.getByRole("menuitem").filter({ hasText: "CB team" });

  await live.click();
  await expect(live).toHaveClass(/Mui-selected/);
  await expect(adhoc).not.toHaveClass(/Mui-selected/);

  await adhoc.click();
  await expect(adhoc).toHaveClass(/Mui-selected/);
  await expect(live).not.toHaveClass(/Mui-selected/);

  await stored.click();
  await expect(stored).toHaveClass(/Mui-selected/);
  await expect(adhoc).not.toHaveClass(/Mui-selected/);
  await expect(live).not.toHaveClass(/Mui-selected/);
});
