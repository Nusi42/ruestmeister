/**
 * The champion filters' Grim Forest section: the
 * champions in a difficulty's committed deck, and those given a Grim Forest
 * role — offered on every champion list, not only in the leg's dialog.
 */
import { expect, test } from "./fixtures";
import { mockTauri, storeWithTeams, teamOf } from "./tauri-mock";

test("the champion filters narrow by Grim Forest deck and role", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1050 });
  const store = storeWithTeams({
    deck: teamOf([60], { name: "Grim Forest Hard", followsDeck: "Hard" }),
  });
  await mockTauri(page, {
    overrides: {
      store_get: {
        ...store,
        teams: {
          ...store.teams,
          forest: {
            roles: [
              { id: "dd", name: null, champs: [] },
              { id: "reviver", name: null, champs: [61] },
            ],
          },
        },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  // Only Kael is in the Hard deck.
  await page.locator('button[value="Hard"]').click();
  await expect(page.getByText(/^1 of \d+ champions$/)).toBeVisible();
  await page.locator('button[value="Hard"]').click();
  await expect(page.getByText(/^1 of \d+ champions$/)).toHaveCount(0);
  // Only Athel is a reviver.
  await page.locator('button[value="reviver"]').click();
  await expect(page.getByText(/^1 of \d+ champions$/)).toBeVisible();
});
