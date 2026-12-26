/**
 * Teams → Optimize lands on the team's FIRST member, and the Teams page comes
 * back as it was left.
 *
 * Two halves of one gesture. The jump moves the subject to member 1
 * unconditionally — unlike the Optimizer's own team picker, which keeps a
 * champion who is already a member: this press arrives from another screen,
 * so whoever the Optimizer was last left on is not a pick the user just made,
 * and landing on her reads as the wrong champion.
 *
 * The return trip is the other half. The Teams page unmounts on a sidebar
 * switch, so which team was up, the rail's search and the open tab are
 * retained (`useSessionState`) rather than rebuilt — while every dialog,
 * menu and anchor stays per-mount, because reopening one nobody asked for is
 * a gesture the user never made.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import { subjectFrame } from "./picker";

/** Two teams; the first has Athel BEFORE Kael in its plan, so "member 1" is
 *  the plan's order and not the roster's — the whole point of the assertion. */
const TEAMS = {
  order: ["t1", "t2"],
  groups: [],
  teams: {
    t1: {
      name: "CB team",
      color: "#4dd0c0",
      entries: { "60": { savedAt: 1, gear: {} }, "61": { savedAt: 1, gear: {} } },
      plan: { members: [{ heroId: 61 }, { heroId: 60 }] },
    },
    t2: {
      name: "Dungeon team",
      color: "#4dd0c0",
      entries: { "60": { savedAt: 1, gear: {} }, "61": { savedAt: 1, gear: {} } },
      plan: { members: [{ heroId: 60 }, { heroId: 61 }] },
    },
  },
};

async function openTeams(page: Page) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  // The Optimizer is left on KAEL — the champion the jump must move off.
  dump.ui = { lastChampionId: 60 };
  dump.teams = TEAMS;
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(page.getByText("CB team").first()).toBeVisible();
}

/** A member chip in the Optimizer's team bar: a toggle button, which the
 *  header's champion button is not. */
function memberChip(page: Page, name: string) {
  return page.locator("button[aria-pressed]").filter({ hasText: new RegExp(`^${name}$`) });
}

test("Optimize lands on the team's first member, not on whoever was last selected", async ({
  page,
}) => {
  await openTeams(page);
  await page.getByRole("button", { name: "Optimize", exact: true }).click();

  // It arrives on Team setup, about the team that was showing.
  await expect(page.getByRole("tab", { name: "Team" })).toHaveAttribute("aria-selected", "true");
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();

  // Team setup is ABOUT the team, so no member chip is lit there — the champion
  // on screen is read on a champion tab, where the subject bar names her.
  await page.getByRole("tab", { name: "Stats" }).click();
  // Member 1 of "CB team" is Athel, and she is the subject — even though the
  // Optimizer's stored memory left it on Kael, who is member 2. Read off the
  // MEMBER CHIPS: the subject button draws the whole team now, so Kael's
  // face is on screen either way and "Kael is nowhere" stopped being the
  // question. Which member is LIT is the one that was ever being asked.
  await expect(memberChip(page, "Athel")).toHaveAttribute("aria-pressed", "true");
  await expect(memberChip(page, "Kael")).toHaveAttribute("aria-pressed", "false");
});

test("the Teams page comes back on the team and tab it was left on", async ({ page }) => {
  await openTeams(page);

  // Pick the SECOND team and open a tab that is not the default.
  await page.getByText("Dungeon team").first().click();
  await expect(page.getByRole("button", { name: "Optimize", exact: true })).toBeVisible();
  // "Gear" also names a sidebar page, so the tablist is what disambiguates.
  const teamTabs = page.getByRole("tablist", { name: "Team tabs" });
  await teamTabs.getByRole("tab", { name: "Gear" }).click();
  await expect(teamTabs.getByRole("tab", { name: "Gear" })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  // Away…
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await expect(page.getByRole("table")).toBeVisible();
  // …and back: the same team, still on the same tab — not the rail's top row
  // on the default tab.
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(teamTabs.getByRole("tab", { name: "Gear" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  // The rail marks the shown team's row selected (MUI's `Mui-selected`) — the
  // page's own title is a plain Typography with no role to ask for.
  await expect(page.getByRole("button", { name: /^Dungeon team/ })).toHaveClass(/Mui-selected/);
  await expect(page.getByRole("button", { name: /^CB team/ })).not.toHaveClass(/Mui-selected/);
});
