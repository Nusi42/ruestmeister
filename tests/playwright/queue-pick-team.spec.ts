/**
 * Picking a champion in the RUN QUEUE brings her team with her.
 *
 * This is not cosmetic. While a team is shown, the live settings document is
 * the TEAM's copy of the member — so opening a queued team member under no
 * team shows a DIFFERENT setup than the one her run was searched under, and
 * the gain the row just quoted came from. The row is a link to a result, so
 * it has to land on the setup that produced it.
 *
 * A LOOSE single is the other half of the same rule: it was queued loose, on
 * her own settings, deliberately. It clears the team rather than hunting for
 * one she may separately belong to — the queue entry, not the roster, is what
 * says which run the row is about.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import { subjectFrame } from "./picker";

const TEAMS = {
  order: ["t1"],
  teams: {
    t1: {
      name: "CB team",
      color: "#4dd0c0",
      entries: { "60": { savedAt: 1, gear: {} }, "61": { savedAt: 1, gear: {} } },
      // BOTH champions, and the pressed member below is the SECOND — so
      // "kept the champion I asked for" is distinguishable from "landed on
      // the team's first member", which is the way this can quietly go wrong.
      plan: { members: [{ heroId: 60 }, { heroId: 61 }] },
    },
  },
};

/** The queue holds the TEAM and, separately, a LOOSE run of a champion who
 *  is also in that team — the sharpest form of the rule: the same champion,
 *  two rows, and the row decides which setup opens. */
function dump() {
  const d = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  d.bonuses = { heroes: { "60": { base: {}, total: {}, artifacts: {} } } };
  d.settings = { "60": { ehpPriority: 100 } };
  d.ui = { lastChampionId: 60 };
  d.teams = TEAMS;
  d.optimizerQueue = {
    entries: [
      {
        id: "a",
        kind: "team",
        state: "waiting",
        teamId: "t1",
        reserves: true,
        members: {},
        outcomes: {},
      },
      { id: "b", kind: "single", state: "waiting", heroId: 61, reserves: false, outcome: null },
    ],
    reserved: {},
  };
  return d;
}

async function openOptimizer(page: Page) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

/** The subject control names whatever is shown — a team by its name over its
 *  place, or one champion by her own name. It is the one control that states
 *  the answer this rule is about.
 *
 *  Scoped to the SUBJECT control, not matched by name across the page: the
 *  queue rail draws a row carrying the very same team name, so a bare name
 *  match would pass on the row that was pressed rather than on the state it
 *  put the page into. */
const subjectSays = (page: Page, text: string) => subjectFrame(page).filter({ hasText: text });

test("a queued team member opens under her team", async ({ page }) => {
  await openOptimizer(page);
  // Nothing picked through a team yet — the subject is one champion, named
  // by her own name: the merged control shows the champion, and no team
  // name at all.
  await expect(subjectSays(page, "Kael")).toBeVisible();

  // Open the team's members and press its SECOND one.
  // A team waiting in the queue is already open.
  await expect(page.getByRole("button", { name: "Hide members" })).toBeVisible();
  // Solo is listed first, so the loose row is the first Athel and the team's member the last.
  await page.getByRole("button", { name: "Athel" }).last().click();

  // Her team came with her — the setup her queued run is searched under.
  await expect(subjectSays(page, "CB team")).toBeVisible();
  // A CLICK switches the champion and nothing else:
  // the tab stays where it was, so the press is not read as an ask for her
  // Results. Opening them is a DOUBLE-click, covered by
  // queue-champion-click.spec.ts against a row that HAS a result to show.
  await expect(page.getByRole("tab", { name: "Results" })).toHaveAttribute(
    "aria-selected",
    "false",
  );
});

test("a loose single stays loose — it does not adopt a team", async ({ page }) => {
  await openOptimizer(page);

  // Land on the team first, so "no team" below is a real change and not just
  // the state the page happened to start in.
  // A team waiting in the queue is already open.
  await expect(page.getByRole("button", { name: "Hide members" })).toBeVisible();
  // Solo is listed first, so the loose row is the first Athel and the team's member the last.
  const rail = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Run queue", { exact: true }) })
    .first();
  await rail.getByRole("button", { name: "Athel" }).last().click();
  await expect(subjectSays(page, "CB team")).toBeVisible();

  // The loose row is the SAME champion, queued separately — so this asks the
  // question the roster cannot answer: the entry decides, not the membership.
  await rail.getByRole("button", { name: "Athel" }).first().click();

  // It was queued loose, on her own settings — and it stays that way: the
  // subject is Athel alone, with no team name on it.
  await expect(subjectSays(page, "CB team")).toHaveCount(0);
  await expect(subjectSays(page, "Athel")).toBeVisible();
});
