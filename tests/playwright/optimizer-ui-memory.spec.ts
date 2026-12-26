/**
 * The optimizer's UI MEMORY — what a restart brings back
 * ("the last selected champ gets selected but not its team").
 *
 * `lastChampionId` was already durable; the SUBJECT around her was not, so
 * the page reopened on half of what was left. All of it now rides the one
 * `optimizerUi` store family:
 *
 *  - the picked TEAM (null = the Custom scratch), validated on load so a
 *    team deleted between sessions falls back to the scratch rather than
 *    restoring a subject that is not there;
 *  - the last TAB, because landing on Stats is what made a restored team
 *    look unrestored — the team's name only shows on Team setup;
 *  - the unnamed CUSTOM scratch plan.
 *
 * Every write goes through one `saveUi`, which always sends every field:
 * the store replaces the whole family per write, so a partial writer would
 * wipe its neighbours. That invariant is pinned here too.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri, readInvokeLog, DEFAULT_RESPONSES } from "./tauri-mock";
import { pickTeamNamed, subjectFrame } from "./picker";

const TEAMS = {
  order: ["p1"],
  teams: {
    p1: {
      name: "CB team",
      color: "#4dd0c0",
      entries: { "61": { savedAt: 1, gear: { "2": 9002 } } },
    },
  },
};

function dumpWith(ui: Record<string, unknown>, extra?: Record<string, unknown>) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = { heroes: { "60": { base: {}, total: {}, artifacts: {} } } };
  dump.settings = { "60": { ehpPriority: 100 } };
  dump.teams = TEAMS;
  dump.ui = ui;
  return { ...dump, ...extra };
}

async function open(page: Page, dump: Record<string, unknown>) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

/** The LAST ui document written — the store replaces the family per write,
 *  so the newest is the whole truth. */
async function lastUi(page: Page) {
  const log = await readInvokeLog(page);
  const writes = log.filter((c) => c.command === "store_save_ui");
  if (writes.length === 0) return null;
  return (writes[writes.length - 1].args as { ui: Record<string, unknown> }).ui;
}

test("a stored team is restored beside the champion, on the tab it was left on", async ({
  page,
}) => {
  await open(page, dumpWith({ lastChampionId: 60, lastTeamId: "p1", lastTab: "team" }));
  // The team came back, which is the bug this pins: the team picker names it
  // rather than falling back to the Custom scratch.
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();
  // The champion came back AS A MEMBER OF IT. The two memories are stored
  // apart and nothing ever promised they agree — `p1` holds 61, while the
  // remembered champion is 60 — so the restore reconciles them rather than
  // showing a team beside somebody it never heard of.
  // Before `setSubject` this read "Kael".
  await expect(page.getByRole("button", { name: /Athel/ }).first()).toBeVisible();
  // …on the tab it was left on, which is where the team's name lives.
  await expect(page.getByRole("tab", { name: "Team" })).toHaveAttribute("aria-selected", "true");
});

test("a team deleted between sessions falls back to the scratch, never a dangling subject", async ({
  page,
}) => {
  // The store remembers a team the teams document no longer has.
  await open(page, dumpWith({ lastChampionId: 60, lastTeamId: "gone-team" }));
  // The subject is the Custom scratch — the same place a first run starts.
  // The merged control names what it is about, so an
  // empty scratch reads as the champion alone: no team name on it, and the
  // remembered champion in its place.
  await expect(subjectFrame(page).filter({ hasText: /team/i })).toHaveCount(0);
  await expect(subjectFrame(page).getByRole("img", { name: "Kael", exact: true })).toBeVisible();
});

test("an unknown tab id cannot strand the page on a tab this build has not got", async ({
  page,
}) => {
  await open(page, dumpWith({ lastChampionId: 60, lastTab: "a-tab-from-the-future" }));
  // It fell back to the default rather than selecting nothing.
  await expect(page.getByRole("tab", { name: "Stats" })).toHaveAttribute("aria-selected", "true");
});

test("the unnamed scratch plan survives a restart", async ({ page }) => {
  await open(
    page,
    dumpWith({
      lastChampionId: 60,
      scratchPlan: { members: [{ heroId: 60 }, { heroId: 61 }] },
    }),
  );
  // Two members restored = a TEAM, so the Team setup tab is offered at all
  // (it is hidden below two champions).
  await expect(page.getByRole("tab", { name: "Team" })).toBeVisible();
});

test("a scratch is NOT restored over a team — the team is the subject", async ({ page }) => {
  await open(
    page,
    dumpWith({
      lastChampionId: 60,
      lastTeamId: "p1",
      scratchPlan: { members: [{ heroId: 60 }, { heroId: 61 }] },
    }),
  );
  // The team wins; the scratch stays put rather than hiding behind it and
  // surfacing later as a surprise.
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();
});

test("a page left empty reopens empty; picking a subject ends that", async ({ page }) => {
  await open(page, dumpWith({ lastChampionId: 60, subjectEmpty: true }));
  await expect(page.getByText("Pick a champion or a team to work on.")).toBeVisible();
  await pickTeamNamed(page, /CB team/);
  await expect(page.getByText("Pick a champion or a team to work on.")).toHaveCount(0);
  await expect.poll(async () => (await lastUi(page))?.subjectEmpty).toBe(false);
});

test("every ui write carries every field — the family is replaced, not merged", async ({
  page,
}) => {
  await open(page, dumpWith({ lastChampionId: 60, lastTeamId: "p1", lastTab: "team" }));
  // Change ONE thing…
  await page.getByRole("tab", { name: "Stats" }).click();
  await expect.poll(async () => (await lastUi(page))?.lastTab).toBe("stats");
  // …and the others must still be in the document, not wiped by a partial
  // write. This is the whole reason `saveUi` sends the lot.
  const ui = await lastUi(page);
  // 61, not the 60 that was stored: `p1` does not hold 60, so the restore
  // moved the subject to the team's own member and the next write records
  // the champion actually on screen. The POINT of this test is that the
  // other fields survive a one-field write, which they do either way.
  expect(ui?.lastChampionId).toBe(61);
  expect(ui?.lastTeamId).toBe("p1");
  expect(ui).toHaveProperty("formSkills");
  expect(ui).toHaveProperty("scratchPlan");
});
