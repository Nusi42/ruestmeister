/**
 * A team deleted on the Teams page is gone from the Optimizer's team picker.
 * One teams document, two caches, one write
 * path: every teams write fans out through `teamsSync` in the same tick, so
 * the Optimizer's session sees the deletion without a reload — and a session
 * that was ON that team falls back to the ad-hoc scratch rather than
 * restoring a subject that is not there any more.
 */
import { expect, test } from "./fixtures";
import { acceptConfirm } from "./confirm";
import { DEFAULT_RESPONSES, learns, mockTauri } from "./tauri-mock";
import { openSubject, subjectFrame } from "./picker";

const TEAMS = {
  order: ["t1", "t2"],
  teams: {
    t1: {
      name: "CB team",
      color: "#4dd0c0",
      entries: { "60": { savedAt: 1, gear: {} } },
      plan: null,
    },
    t2: {
      name: "Dungeon team",
      color: "#4dd0c0",
      entries: { "61": { savedAt: 1, gear: {} } },
      plan: null,
    },
  },
};

test("deleting a team on the Teams page removes it from the Optimizer's picker", async ({
  page,
}) => {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60, lastTeamId: "t1" };
  dump.teams = TEAMS;
  await page.setViewportSize({ width: 1600, height: 1200 });
  // The Optimizer refetches the store on every mount, so the store has to
  // REMEMBER the deletion for the remount to show it — as the real one does.
  await mockTauri(page, { overrides: { store_get: learns(dump) } });
  await page.goto("/");

  // The Optimizer opens ON the team about to be deleted.
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();

  await page.getByRole("button", { name: "Teams" }).click();
  await expect(page.getByText("CB team").first()).toBeVisible();
  await page.locator('[data-row-menu="Team"]').getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Delete team" }).click();
  await acceptConfirm(page, "Delete");

  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  // The session fell back to the scratch — its subject is not "CB team"…
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toHaveCount(0);
  // …and the subject dialog's Team tab offers the surviving team only.
  const dialog = await openSubject(page, "Team");
  await expect(dialog.getByRole("menuitem", { name: /Dungeon team/ })).toBeVisible();
  await expect(dialog.getByRole("menuitem", { name: /CB team/ })).toHaveCount(0);
});
