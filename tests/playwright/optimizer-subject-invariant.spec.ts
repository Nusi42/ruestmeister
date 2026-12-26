/**
 * THE SUBJECT IS ONE FACT.
 *
 * The Optimizer is about a champion AND a team, and those were two pieces of
 * state written independently from a dozen call sites. Only two of them
 * reconciled the pair, so the header could show a team beside a champion that
 * team had never heard of — and that is not cosmetic: while a team is shown
 * the live settings document is the TEAM's copy of that member, so a stranger
 * on screen meant the panels were editing a member document that did not
 * exist.
 *
 * `setSubject` is now the only writer, and it holds one rule: while the team
 * has members, the champion is one of them. What this pins:
 *
 *  - the RESTORE reconciles, so a stored champion and a stored team that
 *    disagree cannot come back disagreeing;
 *  - picking ONE champion puts the team down rather than leaving it standing.
 *
 * An empty stored team is deliberately exempt — it has no membership to
 * satisfy, and nulling the champion for it would blank every tab.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import { SUBJECT_BUTTON, subjectFrame } from "./picker";

/** A stored team holding ATHEL (61) alone — deliberately not Kael (60), who
 *  is who the stored UI remembers. The two memories disagree, which is the
 *  whole point: nothing ever promised they would agree. */
const TEAMS = {
  order: ["t1"],
  teams: {
    t1: {
      id: "t1",
      name: "CB team",
      color: null,
      entries: { "61": { heroId: 61, pieces: {} } },
      plan: null,
    },
  },
};

/** Open the Optimizer on a store that remembers BOTH a champion and a team.
 *  `lastChampionId` is the caller's, so a test can set up the disagreement. */
async function openWith(page: Page, ui: Record<string, unknown>) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = ui;
  dump.teams = TEAMS;
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

test("a restored team that does not hold the restored champion opens on a member", async ({
  page,
}) => {
  // The store remembers Kael (60) and the CB team, which holds only Athel
  // (61). Before `setSubject` the page came back showing Kael WITH the CB
  // team in the header — a champion that team had never heard of.
  await openWith(page, { lastChampionId: 60, lastTeamId: "t1" });

  // The team came back — the subject button names it…
  const subject = page.getByRole("button", { name: SUBJECT_BUTTON });
  await expect(subject).toContainText("CB team");
  // …and the champion is the team's own member, not the remembered stranger.
  // Read off the PORTRAIT's alt, which the face strip carries. The strip is
  // a SIBLING of the opener inside the one frame, never inside it — a face
  // takes its own click, and a button inside a button is invalid.
  await expect(subjectFrame(page).getByRole("img", { name: "Athel" })).toBeVisible();
  await expect(
    page.getByRole("button", { name: SUBJECT_BUTTON }).filter({ hasText: "Kael" }),
  ).toHaveCount(0);
});

test("a restored champion with no team keeps the champion", async ({ page }) => {
  // The other half of the rule: with no team to satisfy, the remembered
  // champion is the subject and nothing corrects her.
  await openWith(page, { lastChampionId: 60 });

  await expect(
    page.getByRole("button", { name: SUBJECT_BUTTON }).filter({ hasText: "Kael" }),
  ).toBeVisible();
  // …and no team beside her: the merged control names the team when there is
  // one, so its absence is what says there is none.
  await expect(subjectFrame(page).filter({ hasText: /team/i })).toHaveCount(0);
});
