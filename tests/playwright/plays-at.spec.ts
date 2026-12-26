/**
 * The Team tab's Plays at card: ONE place — where a
 * routine or a key leg fields the team and what it is built against — and
 * every team has a battle plan, one that plays nowhere too. The rule that
 * picks between teams is covered by `src/playsAt.test.ts`.
 *
 * A team that plays nowhere has no field: everyone is its pool, on the Team
 * tab and on the kit rail alike. The pool searches and filters on its title
 * row, and a rail past twelve champions gets the same filter.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri, storeWithTeams, teamOf } from "./tauri-mock";

/** Thirteen more champions beside Kael (60) and Athel (61). */
const EXTRA = Array.from({ length: 13 }, (_, i) => ({
  id: 100 + i,
  typeId: 5000 + i * 10,
  name: `Extra ${i}`,
}));

async function open(page: Page, ids: number[]) {
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams(
        { t1: teamOf(ids, { name: "Crew", battle: { place: null } }) },
        { champions: EXTRA },
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams", exact: true }).click();
}

test("a team that plays nowhere has one Plays at card and a battle plan", async ({ page }) => {
  await open(page, [60, 61]);
  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Used at", { exact: true }) });
  await expect(card).toHaveCount(1);
  await expect(page.getByText("Built against", { exact: true })).toHaveCount(0);
  await page.getByRole("tab", { name: "Battle plan" }).click();
  await expect(page.getByRole("tab", { name: "Skill priorities" })).toBeVisible();
  // The way is picked on the Play press, never on a card of its own.
  await expect(page.getByText("How it fights", { exact: true })).toHaveCount(0);
  // No field, so no team's kits above a pool: one Pool, and two champions
  // need no filter.
  const rail = page.getByTestId("kit-rail");
  await expect(rail.getByText("Pool", { exact: true })).toHaveCount(1);
  await expect(rail.getByText("The team's kits", { exact: true })).toHaveCount(0);
  await expect(page.getByTestId("kit-rail").getByPlaceholder("Search name…")).toHaveCount(0);
});

test("the Pool card searches its champions", async ({ page }) => {
  await open(page, [60, 61]);
  const members = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Reserves", { exact: true }) })
    .first();
  await expect(members.getByRole("button", { name: "Filter" })).toBeVisible();
  const search = members.getByPlaceholder("Search name…");
  await expect(members.getByText("Athel")).toBeVisible();
  await search.fill("Kael");
  await expect(members.getByText("Athel")).toHaveCount(0);
  await expect(members.getByText("Kael").first()).toBeVisible();
});

test("a kit rail past twelve champions gets the champion filter", async ({ page }) => {
  // Kael and twelve more: thirteen, past the threshold.
  await open(page, [60, ...EXTRA.slice(0, 12).map((c) => c.id)]);
  await page.getByRole("tab", { name: "Battle plan" }).click();
  const rail = page.getByTestId("kit-rail");
  await expect(rail.getByTestId("rail-member")).toHaveCount(13);
  // The rail's bar: the name search, Filter and Clear filter
  // — no count.
  await expect(rail.getByRole("button", { name: "Filter" })).toBeVisible();
  await expect(rail.getByPlaceholder("Search name…")).toBeVisible();
  await expect(rail.getByText(/\d+ champions/)).toHaveCount(0);
  await expect(rail.getByRole("button", { name: "Clear filter" })).toHaveCount(0);
  // A search typed on the Team tab narrows the rail too, and its Clear
  // filter clears it.
  await page.getByRole("tab", { name: "Team" }).click();
  await page.getByPlaceholder("Search name…").fill("Kael");
  await page.getByRole("tab", { name: "Battle plan" }).click();
  await expect(rail.getByTestId("rail-member")).toHaveCount(1);
  await rail.getByRole("button", { name: "Clear filter" }).click();
  await expect(rail.getByTestId("rail-member")).toHaveCount(13);
});
