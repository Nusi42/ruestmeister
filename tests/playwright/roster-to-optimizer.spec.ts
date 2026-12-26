/**
 * THE ROSTER'S OWN WAY INTO THE OPTIMIZER.
 *
 * A double click — or the row menu's Optimize — hands the Optimizer a whole
 * SUBJECT, not just a champion:
 *
 *  - one champion, and the page is about her;
 *  - several ticked, and they are an unnamed team — the same draft the
 *    subject dialog's Champions tab builds, so the two gestures cannot land
 *    on two subjects that look alike;
 *  - and either way it REPLACES what was there. The jump used to set the
 *    champion alone, so a team already up on the Optimizer kept standing and
 *    the invariant pulled the pick back to one of ITS members — the champion
 *    just double-clicked never appeared at all.
 *
 * A right click on a row OUTSIDE the selection is about that row: the ticks
 * belong to the rows that carry them, and four ticked elsewhere must not
 * turn a click on a fifth into a team nobody asked for.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, teamOf } from "./tauri-mock";
import { pickTeamNamed, subjectFrame } from "./picker";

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

async function openRoster(page: Page) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  dump.teams = TEAMS;
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
}

const row = (page: Page, name: string) => page.getByText(name, { exact: false }).first();

test("a double click opens the Optimizer on that champion", async ({ page }) => {
  await openRoster(page);
  await row(page, "Athel").dblclick();
  await expect(subjectFrame(page).getByRole("img", { name: "Athel", exact: true })).toBeVisible();
});

test("several ticked become an unnamed team", async ({ page }) => {
  await openRoster(page);
  await row(page, "Kael").click();
  await row(page, "Athel").click({ modifiers: ["Control"] });
  // The row menu's press, which is the gesture that carries a SELECTION — a
  // double click cannot: its first click already replaced the ticks with the
  // row under it, which is what picking one champion means.
  await row(page, "Athel").click({ button: "right" });
  await page
    .getByRole("menu")
    .getByText(/^Optimize these/)
    .click();

  await expect(subjectFrame(page)).toContainText("Unnamed team");
  // …and it is a real team on that page: the Team setup tab is alive.
  await expect(page.getByRole("tab", { name: "Team" })).toBeEnabled();
});

test("the press says which of the two it is about to do", async ({ page }) => {
  await openRoster(page);
  await row(page, "Kael").click({ button: "right" });
  await expect(page.getByRole("menu").getByText("Optimize this champion")).toBeVisible();
  await page.keyboard.press("Escape");

  await row(page, "Kael").click();
  await row(page, "Athel").click({ modifiers: ["Control"] });
  await row(page, "Athel").click({ button: "right" });
  await expect(
    page.getByRole("menu").getByText("Optimize these champions as a team"),
  ).toBeVisible();
});

test("a row outside the selection is about that row", async ({ page }) => {
  await openRoster(page);
  // ONE ticked, and the menu opened on ANOTHER champion: the tick is not
  // hers, so the press is about the row under the pointer alone — and the
  // page lands on her, not on a team of the two.
  await row(page, "Kael").click();
  await row(page, "Athel").click({ button: "right" });
  await expect(page.getByRole("menu").getByText("Optimize this champion")).toBeVisible();
  await page.getByRole("menu").getByText("Optimize this champion").click();
  await expect(subjectFrame(page).getByRole("img", { name: "Athel", exact: true })).toBeVisible();
  await expect(subjectFrame(page)).not.toContainText("Unnamed team");
});

test("it replaces a team the Optimizer was already on", async ({ page }) => {
  await openRoster(page);
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
  await pickTeamNamed(page, /CB team/);
  await expect(subjectFrame(page)).toContainText("CB team");

  // Back to the roster, and one champion: the team goes. It used to STAY,
  // and `setSubject`'s invariant then pulled the pick back to a member of
  // it — so the champion just double-clicked never reached the screen.
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await row(page, "Athel").dblclick();
  await expect(subjectFrame(page).getByRole("img", { name: "Athel", exact: true })).toBeVisible();
  await expect(subjectFrame(page)).not.toContainText("CB team");
  await expect(page.getByRole("tab", { name: "Team" })).toBeDisabled();
});
