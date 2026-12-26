/**
 * The Stats tab's Enemy column header leads to the card that owns the fight:
 * a champion whose enemy is LINKED to her team goes to the Team tab's Enemy
 * card (the Scenario tab shows that copy read-only); an unlinked one, or one
 * in no team, goes to the Scenario tab. Its hover says which.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri, storeWithTeams, teamOf } from "./tauri-mock";

function team(linkedEnemy: boolean) {
  return teamOf([60, 61], {
    name: "Pair",
    plan: {
      members: [
        { heroId: 60, presetId: null, settings: null, linkedEnemy },
        { heroId: 61, presetId: null, settings: null },
      ],
      enemy: null,
      context: null,
      reserveTop: 1,
      autoEquip: false,
      tagId: null,
      autoTagOn: false,
      refreshSnapshot: false,
    },
  });
}

async function open(page: Page, ui: Record<string, unknown>, linkedEnemy = true) {
  const store = {
    ...storeWithTeams({ t1: team(linkedEnemy) }),
    ui: { lastChampionId: 60, lastTab: "stats", ...ui },
  };
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, { overrides: { store_get: store } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
}

/** The Enemy column's header button: the column just left of Arena's (its
 *  name is the target's, which differs per state). */
const header = (page: Page) =>
  page
    .getByRole("columnheader", { name: /^Arena/ })
    .locator("xpath=preceding-sibling::*[1]")
    .getByRole("button")
    .first();

const selectedTab = (page: Page, name: string) =>
  expect(page.getByRole("tab", { name, exact: true })).toHaveAttribute("aria-selected", "true");

test("a linked enemy leads to the Team tab", async ({ page }) => {
  await open(page, { lastTeamId: "t1" });
  await header(page).hover();
  await expect(page.getByRole("tooltip")).toContainText(
    "linked to the team: click for the “Enemy” card on the “Team” tab",
  );
  await header(page).click();
  await selectedTab(page, "Team");
});

test("an unlinked enemy leads to the Scenario tab", async ({ page }) => {
  await open(page, { lastTeamId: "t1" }, false);
  await header(page).hover();
  await expect(page.getByRole("tooltip")).toContainText("click for the “Enemy” card");
  await expect(page.getByRole("tooltip")).not.toContainText(
    "linked to the team: click for the “Enemy” card on the “Team” tab",
  );
  await header(page).click();
  await selectedTab(page, "Scenario");
});

test("a champion in no team leads to the Scenario tab", async ({ page }) => {
  await open(page, {});
  await header(page).click();
  await selectedTab(page, "Scenario");
});
