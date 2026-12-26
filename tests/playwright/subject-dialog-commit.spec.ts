/**
 * THE SUBJECT DIALOG COMMITS THE SAME WAY ON EVERY TAB.
 *
 * One press, and it says only what it does: OK takes what is picked, NEW is
 * the press that MAKES something — a team out of ticked champions, or a team
 * out of the champions that fought a battle. No counts and no names in the
 * label: the list above already shows what is picked.
 *
 * And the lists behave like lists: a single click SELECTS and leaves the
 * dialog open, the press commits, and a double click does both. Nothing on
 * screen explains the double click, and nothing needs to.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, teamOf } from "./tauri-mock";
import { openSubject, subjectFrame } from "./picker";

const TEAMS = {
  order: ["t1", "t2"],
  groups: [],
  teams: {
    t1: teamOf([60, 61], {
      name: "CB team",
      color: "#7c9c5a",
      plan: { members: [{ heroId: 60 }, { heroId: 61 }] },
    }),
    t2: teamOf([61], {
      name: "Arena squad",
      color: "#b07a3a",
      plan: { members: [{ heroId: 61 }] },
    }),
  },
};

async function openOnTeam(page: Page) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60, lastTeamId: "t1" };
  dump.teams = TEAMS;
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

/** The dialog's own footer verbs, left to right. */
function footerVerbs(page: Page) {
  return page
    .getByRole("dialog")
    .locator(".MuiDialogActions-root button")
    .allTextContents()
    .then((v) => v.map((x) => x.trim()).filter(Boolean));
}

test("the press is NEW where it makes something, OK where it takes a pick", async ({ page }) => {
  await openOnTeam(page);
  const dialog = await openSubject(page, "Champions");

  // Ticked champions BECOME a team, so the press makes something.
  await expect.poll(() => footerVerbs(page)).toEqual(["Cancel", "New"]);

  // One champion is a champion that already exists: the press takes her.
  await dialog.getByRole("button", { name: "One champion" }).click();
  await expect.poll(() => footerVerbs(page)).toEqual(["Cancel", "OK"]);

  // A stored team already exists too.
  await dialog.getByRole("tab", { name: "Team" }).click();
  await expect.poll(() => footerVerbs(page)).toEqual(["Cancel", "OK"]);
});

test("a click selects and the press commits; a double click does both", async ({ page }) => {
  await openOnTeam(page);
  const dialog = await openSubject(page, "Team");

  // ONE click picks the row and the dialog stays open — the press is what
  // commits, so a click that closed it would leave no way to change a mind.
  const row = dialog.getByRole("menuitem").filter({ hasText: "Arena squad" }).first();
  await row.click();
  // Still open, and the row now reads as the chosen one — a modal hides the
  // page behind it from the a11y tree, so what the header says is only
  // readable once this closes.
  await expect(dialog).toBeVisible();
  await expect(row).toHaveClass(/Mui-selected/);

  await dialog.getByRole("button", { name: "OK", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(subjectFrame(page)).toContainText("Arena squad");
});

test("a double click on a team row commits it outright", async ({ page }) => {
  await openOnTeam(page);
  const dialog = await openSubject(page, "Team");
  await dialog.getByRole("menuitem").filter({ hasText: "Arena squad" }).first().dblclick();
  await expect(dialog).toHaveCount(0);
  await expect(subjectFrame(page)).toContainText("Arena squad");
});

test("editing the unnamed team UPDATES it rather than making a second one", async ({ page }) => {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();

  // Build the unnamed team: there is none yet, so this press MAKES one.
  const dialog = await openSubject(page, "Champions");
  await dialog.getByRole("button", { name: "A team" }).click();
  // The dialog seeds the champion already on screen, so clear before
  // ticking — otherwise the first click takes HER off again.
  await dialog.getByRole("button", { name: "Clear selection" }).click();
  await dialog.getByText("Kael", { exact: false }).first().click();
  await dialog.getByText("Athel", { exact: false }).first().click();
  await expect.poll(() => footerVerbs(page)).toEqual(["Cancel", "New"]);
  await dialog.getByRole("button", { name: "New", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // Reopening over that unnamed team, the ticks EDIT it — an unnamed team
  // takes a membership edit itself — so the press says Update, not New.
  await openSubject(page, "Champions");
  await expect.poll(() => footerVerbs(page)).toEqual(["Cancel", "Update"]);
});

test("a tick survives the filter that hides its row", async ({ page }) => {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();

  const dialog = await openSubject(page, "Champions");
  await dialog.getByRole("button", { name: "A team" }).click();
  await dialog.getByRole("button", { name: "Clear selection" }).click();
  await dialog.getByText("Kael", { exact: false }).first().click();
  await dialog.getByText("Athel", { exact: false }).first().click();

  // THE SEARCH BOX IS HOW YOU REACH A CHAMPION, never a second way to untick
  // one. Typing a name that matches only ONE of the two ticked used to hand
  // the frame just the rows still SHOWN, so the press counted one champion,
  // went dead below two — and had it committed, it would have dropped the
  // other silently.
  await dialog.getByPlaceholder("Search name…").fill("Kael");
  await expect.poll(() => footerVerbs(page)).toEqual(["Cancel", "New"]);
  await dialog.getByRole("button", { name: "New", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // BOTH of them are the team, not just the one the filter left standing.
  await expect(subjectFrame(page)).toContainText("Unnamed team");
  await openSubject(page, "Champions");
  await expect(page.getByRole("dialog")).toContainText("2 selected");
});

test("OK is dead on the Team tab until a row is picked", async ({ page }) => {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  // A lone champion and no stored team on screen: nothing on the Team tab is
  // picked, so its press has nothing to take.
  dump.ui = { lastChampionId: 60 };
  dump.teams = TEAMS;
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();

  const dialog = await openSubject(page, "Team");
  // It used to read `pickedTeam !== undefined`, which a `string | null` can
  // never be — so the press stood live over a tab where nothing was chosen.
  await expect(dialog.getByRole("button", { name: "OK", exact: true })).toBeDisabled();

  // One click on a row, and there is something to take.
  await dialog.getByRole("menuitem").filter({ hasText: "Arena squad" }).first().click();
  await expect(dialog.getByRole("button", { name: "OK", exact: true })).toBeEnabled();
});

test("a LOCKED team does not block picking champions — the edit forks", async ({ page }) => {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60, lastTeamId: "t1" };
  dump.teams = {
    ...TEAMS,
    teams: { ...TEAMS.teams, t1: { ...TEAMS.teams.t1, locked: true } },
  };
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();

  // The lock protects the TEAM, not the user's way out of it. Ticking
  // champions while a locked team is up is picking who to work on next, and
  // it forks exactly as a named team's edit does — the team is untouched
  // either way. `setMembers` used to refuse this outright, with no dialog
  // and no message: a press that looked live and did nothing.
  const dialog = await openSubject(page, "Champions");
  const press = dialog.getByRole("button", { name: "New", exact: true });
  await expect(press).toBeEnabled();
  await press.click();
  await expect(dialog).toHaveCount(0);
  // It landed on a draft — the locked team is no longer the subject…
  await expect(subjectFrame(page)).toContainText("Unnamed team");
  // …and it still exists, untouched, to go back to.
  await expect(page.getByRole("tab", { name: "Team" })).toBeEnabled();
});
