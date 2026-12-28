/**
 * Two details of the Teams page's team card:
 *
 *   1. The problem badge for a plan bound to a copy the team lacks names the
 *      champion by her SHORT name, in the name look, and counts without the
 *      plural slip ("only 1 of them", never "1 copies").
 *   2. The "Used at" row keeps its geometry whether a place is picked or not:
 *      the place's tile (34 px) is taller than the toggles (30 px), and a row
 *      reserved at the toggles' height grew by the difference and moved them.
 */
import { expect, test } from "./fixtures";
import {
  ATHEL_DISTINCT,
  distinctHeroes,
  heroRow,
  mockTauri,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";

const KAEL = 1001;
const KAEL_ID = 60;
const ATHEL_ID = 61;

async function open(page: Parameters<typeof mockTauri>[0]) {
  const base = distinctHeroes();
  await mockTauri(page, {
    overrides: {
      ...base,
      // The corpus names her in full; the short name is what the badge wears.
      hero_search: [
        { ...heroRow(KAEL, "Kael the Bold", "Dark Elves", "magic", "rare"), shortName: "Kael" },
        heroRow(ATHEL_DISTINCT, "Athel", "Banner Lords", "force", "rare"),
      ],
      store_get: storeWithTeams(
        {
          t1: teamOf([KAEL_ID, ATHEL_ID], {
            name: "Pair",
            battle: {
              plan: [
                {
                  kind: "cast",
                  id: "c1",
                  // The second copy of a champion the team fields once.
                  champ: { type_id: KAEL, name: "Kael the Bold", nth: 2 },
                  skill: 10011,
                  target: { t: "gameDefault" },
                },
              ],
            },
          }),
        },
        { athelTypeId: ATHEL_DISTINCT },
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
}

test("the bound-copy badge wears the short name in the name look and counts one", async ({
  page,
}) => {
  await open(page);
  const badge = page.getByText(/names another/);
  await expect(badge).toBeVisible();
  await expect(badge).toHaveText("A skill priority names another Kael, but the team has only 1.");
  const name = badge.locator("span", { hasText: "Kael" });
  await expect(name).toHaveCSS("font-weight", "600");
});

test("the Used at row does not move when a place is picked", async ({ page }) => {
  await open(page);
  const nowhere = page.getByRole("button", { name: "Nowhere", exact: true });
  const row = nowhere.locator("xpath=..").locator("xpath=..");
  // A place is picked: the tile and the place's name stand in the row.
  await expect(page.getByTestId("enemy-picked")).toBeVisible();
  const placed = { row: await row.boundingBox(), toggles: await nowhere.boundingBox() };
  await nowhere.click();
  await expect(page.getByTestId("enemy-picked")).toBeHidden();
  expect({ row: await row.boundingBox(), toggles: await nowhere.boundingBox() }).toEqual(placed);
});
