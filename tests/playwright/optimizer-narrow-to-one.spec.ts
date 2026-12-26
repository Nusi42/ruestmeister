/**
 * FROM A TEAM BACK TO ONE CHAMPION ("if I have a
 * team selected in the optimizer, how can I now optimize a single champ?").
 *
 * The Team tab used to carry a "Single champion" row and no longer does —
 * picking one champion is what the Champions tab is for. The dialog's footer
 * says WHICH question is being asked, so the way back
 * is "One champion" and then her row, and this pins that it works from a
 * NAMED team, which is the case with the most machinery behind it: a named
 * team's membership edit normally forks, but narrowing below two ends the
 * team instead, moving the subject to the champion and leaving the stored
 * team exactly as it was.
 *
 * It also pins what the PRESS says while doing it. The label branched on the
 * team before the count, so a named team made it read "New team from these
 * (1)" — the opposite of what the press was about to do. It names HER now.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog, teamOf } from "./tauri-mock";
import { APPLY_PICKS, openSubject, subjectFrame } from "./picker";

/** A stored, NAMED team of both fixture champions. */
const TEAMS = {
  order: ["t1"],
  teams: {
    t1: teamOf([60, 61], {
      name: "CB team",
      color: "#7c9c5a",
      plan: { members: [{ heroId: 60 }, { heroId: 61 }] },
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
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();
}

test("narrowing a named team to one champion works on her, and makes no team", async ({ page }) => {
  await openOnTeam(page);

  const dialog = await openSubject(page, "Champions");
  // Say ONE CHAMPION, then click Kael: a plain click REPLACES in that mode,
  // so the team's two ticks become her one.
  await dialog.getByRole("button", { name: "One champion" }).click();
  await dialog.getByText("Kael", { exact: false }).first().click();

  // ONE champion already exists, so the press only TAKES her: "OK", never the
  // "New" that makes a team — even over a named team, whose membership edits
  // otherwise read "New".
  await expect(dialog.getByRole("button", { name: "New", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "OK", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // The page is about HER: no team on the subject control, and the Team
  // setup tab is dead (one champion is not a team anywhere on this page).
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toHaveCount(0);
  await expect(subjectFrame(page).getByRole("img", { name: "Kael", exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Team" })).toBeDisabled();
  // …and the queue's draft is hers, which is the whole point of the gesture.
  await expect(page.getByRole("button", { name: "Keep in queue", exact: true })).toBeVisible();
});

test("the stored team keeps the members it had — narrowing is a change of subject", async ({
  page,
}) => {
  await openOnTeam(page);
  const dialog = await openSubject(page, "Champions");
  await dialog.getByRole("button", { name: "One champion" }).click();
  await dialog.getByText("Kael", { exact: false }).first().click();
  await dialog.getByRole("button", { name: APPLY_PICKS }).click();
  await expect(dialog).toHaveCount(0);

  // Whatever was written, the stored team still fields both. A narrowing
  // that quietly took a champion out of a NAMED team would be exactly the
  // promise a name is supposed to make.
  const writes = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  for (const w of writes) {
    const teams = w.args.teams as { teams: Record<string, { plan?: { members?: unknown[] } }> };
    expect(teams.teams.t1?.plan?.members ?? [{}, {}]).toHaveLength(2);
  }
});
