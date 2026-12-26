/**
 * A team edited on the Optimizer, changed back on the Teams page, is changed
 * back on the Optimizer too ("the recently changed
 * team is still wrong — in the menu, in the run queue, everywhere").
 *
 * One document, two screens, one write path — on an UNNAMED team, the kind a
 * membership edit in the Optimizer changes in place. The Optimizer is unmounted
 * while the Teams page edits, so it cannot hear the write; what it must do
 * is come back reading the store as it now is — the member bar, the team
 * picker's count and the queue's member rows all off the same plan.
 */
import { expect, test } from "./fixtures";
import { acceptConfirm } from "./confirm";
import { artifactRow, championRow, DEFAULT_RESPONSES, learns, mockTauri } from "./tauri-mock";
import { APPLY_PICKS, openSubject, subjectFrame } from "./picker";

/** Kael's team, already run once: a locked, finished entry in the queue. */
function dump() {
  const base = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  return {
    ...base,
    artifacts: { artifacts: [artifactRow(9001, 1), artifactRow(9002, 2)] },
    champions: {
      champions: [championRow(60, 1001, { "1": 9001 }), championRow(61, 1002, { "2": 9002 })],
    },
    bonuses: { heroes: { "60": { base: {}, total: {}, artifacts: {} } } },
    settings: { "60": { ehpPriority: 100 } },
    ui: { lastChampionId: 60, lastTeamId: "t1" },
    teams: {
      order: ["t1"],
      teams: {
        t1: {
          name: "CB team",
          unnamed: true,
          color: "#4dd0c0",
          entries: { "60": { savedAt: 1, gear: { "1": 9001 } } },
          plan: { members: [{ heroId: 60 }], reserveTop: 1, refreshSnapshot: false },
        },
      },
    },
    optimizerQueue: {
      entries: [
        {
          id: "a",
          kind: "team",
          state: "done",
          teamId: "t1",
          locked: true,
          members: { "60": "done" },
          outcomes: { "60": { score: 1, base: 0.5, builds: 1, finishedMs: 1 } },
        },
      ],
      reserved: {},
    },
  };
}

test("a change made on the Teams page is what the Optimizer shows when you come back", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: learns(dump()) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();

  // On the Optimizer: Athel joins the team. CB team fields only Kael, so
  // the dialog seeds on ONE CHAMPION — joining is
  // the team question, and it is said before it is ticked.
  const dialog = await openSubject(page, "Champions");
  await dialog.getByRole("button", { name: "A team" }).click();
  await dialog.getByText("Athel", { exact: false }).first().click();
  await dialog.getByRole("button", { name: APPLY_PICKS }).click();
  await expect(page.getByRole("button", { name: /^Athel Athel$/ })).toBeVisible();

  // On the Teams page: she is taken out again.
  await page.getByRole("button", { name: "Teams" }).click();
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();
  await expect(page.getByText("CB team").first()).toBeVisible();
  // Cards sort by name: Athel's Remove is the first.
  await page.getByRole("button", { name: "Remove", exact: true }).first().click();
  await acceptConfirm(page, "Remove");
  await expect(page.getByRole("button", { name: "Remove", exact: true })).toHaveCount(1);

  // Back on the Optimizer: the team is Kael alone again. The member bar is
  // GONE, not down to one chip — it needs two members,
  // so its absence is what says the removal came through.
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Athel Athel$/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^(Kael|Athel) (Kael|Athel)$/ })).toHaveCount(0);
  // …and the picker still offers the team, as the subject it is.
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();
  const teams = await openSubject(page, "Team");
  await expect(teams.getByRole("menuitem", { name: /CB team/ })).toBeVisible();
});
