/**
 * There is ONE champion picker: the champ table, hosted
 * by the optimizer, the Champions screen AND the team dialogs. The
 * thinner live-bridge list that used to serve the plan flows is gone, so these
 * cover the seam that replaced it — the dialog names itself, and one click
 * picks (there is nothing else to do in a modal whose only job is picking).
 */
import { expect, test } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, teamOf } from "./tauri-mock";
import { APPLY_PICKS, openSubject, pickTeamNamed, SUBJECT_BUTTON, subjectFrame } from "./picker";

test.beforeEach(async ({ page }) => {
  await mockTauri(page);
});

/** A stored team fielding ONE champion (Kael, 60), so a double-click is what
 *  makes it two — the fixture roster holds only Kael and Athel. */
const ONE_MEMBER_TEAM = {
  order: ["t1"],
  teams: {
    t1: teamOf([60], {
      name: "CB team",
    }),
  },
};

test("the Teams page adds champions through the champ table, as a dialog", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();

  // A new team is named first (the rail's New team), then filled.
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "New team" }).click();
  await page.getByLabel("Team name").fill("Crew");
  await page.getByRole("button", { name: "Create" }).click();

  // The picker is the champ table in a dialog — the shared filter row's
  // count summary says so — and one apply takes every ticked champion.
  await page.getByRole("button", { name: "Add champions…" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/\d+ (of \d+ )?champions/)).toBeVisible();
  await dialog.getByText("Kael", { exact: false }).first().click();
  await dialog.getByRole("button", { name: /Add to team/ }).click();

  // A new team fights nowhere, so the champion lands in its pool.
  await expect(page.getByText("Reserves", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Kael", { exact: true })).toBeVisible();
});

test("the optimizer picker is a multi-picker, and says which champions", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();

  const open = page.getByRole("button", { name: SUBJECT_BUTTON }).first();
  await expect(open).toBeVisible();
  await open.click();

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // ONE dialog for the subject, with three lists to answer it,
  // so its title names what it holds rather than the roster
  // alone.
  await expect(dialog.getByText("Champions and teams", { exact: true })).toBeVisible();
  // …and the roster is behind the Champions tab.
  await dialog.getByRole("tab", { name: "Champions", exact: true }).click();

  // A single click TICKS (the row is readable as stats); it must not close
  // the dialog the way the plan picker's does.
  const row = dialog.getByText("Kael", { exact: false }).first();
  await row.click();
  await expect(dialog).toBeVisible();
});

test("the optimizer picker commits the ticked champions from its footer", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();

  const open = page.getByRole("button", { name: SUBJECT_BUTTON }).first();
  await open.click();

  const dialog = page.getByRole("dialog");
  await dialog.getByText("Kael", { exact: false }).first().click();
  await dialog.getByRole("button", { name: APPLY_PICKS }).click();

  await expect(dialog).toBeHidden();
  // The header slot now carries the champion the footer committed.
  await expect(subjectFrame(page).getByRole("img", { name: "Kael", exact: true })).toBeVisible();
});

test("double-clicking a row REPLACES the pick while no team is up", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();

  const open = page.getByRole("button", { name: SUBJECT_BUTTON }).first();
  await open.click();

  // A double-click COMMITS, the way ticking and pressing the footer would.
  // With a single champion (or nobody) on screen the roster is a subject
  // list, so committing means she takes the pick and it stays single — no
  // team is built out from under a user who never asked for one.
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Kael", { exact: false }).first().dblclick();

  await expect(dialog).toBeHidden();
  await expect(subjectFrame(page).getByRole("img", { name: "Kael", exact: true })).toBeVisible();
  // Still single: no team bar chips appeared.
  await expect(page.getByRole("button", { name: /^\d+ \w+ \w+$/ })).toHaveCount(0);
});

test("double-clicking a row ADDS to the team while one is up", async ({ page }) => {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.teams = ONE_MEMBER_TEAM;
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();

  // A stored team is up, so the roster is a MEMBERSHIP list. Reaching it
  // through the saved team rather than an ad-hoc draft keeps the two-champion
  // fixture enough: the team starts with one member and the double-click is
  // what makes it two.
  await pickTeamNamed(page, /CB team/);
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();
  // Her chip is NOT the evidence the team is up: the member bar needs two
  // members, and this team starts with one. The
  // subject bar naming the team is what says we got there.
  await expect(page.getByRole("button", { name: /^\d+\s/ })).toHaveCount(0);

  // The double-click joins her to the member already there and takes the
  // screen — one gesture where ticking plus the footer press were two. The
  // dialog opens on the TEAM tab with a team up, so the roster is asked for
  // by name.
  const dialog = await openSubject(page, "Champions");
  await dialog.getByText("Athel", { exact: false }).first().dblclick();

  await expect(dialog).toBeHidden();
  // Two members now, and the newcomer is the subject — the member already
  // there was not replaced: the double-click APPENDS her to the plan, so the
  // member already there keeps her place at the front.
  await expect(page.getByRole("button", { name: /^Kael Kael$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Athel Athel$/ })).toBeVisible();
});
