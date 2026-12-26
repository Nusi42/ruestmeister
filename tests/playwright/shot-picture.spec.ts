/**
 * THE CAMERA'S PICTURE IS THE SCREEN: a picture of
 * a live node (`nodeShotBytes`) once came out empty — the off-screen host's
 * position went into the picture — and then with white borders — the frame
 * lacked the `vstage` class the theme's colours hang on. Each picture here
 * is decoded and held to: dark ground, and the height of what it pictures.
 */
import { expect, test } from "./fixtures";
import { mockTauri, storeWithTeams, teamOf } from "./tauri-mock";
import { expectDarkGround, picture } from "./shot";

test("the mastery trees and the team's gear come out whole and dark", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, {
    overrides: { store_get: storeWithTeams({ t1: teamOf([60], { name: "Crew" }) }) },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await page.getByText("Kael", { exact: false }).first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Masteries", exact: true }).click();
  const trees = page.getByRole("dialog").getByText("Attack", { exact: true }).locator("../..");
  const treesHeight = (await trees.boundingBox())!.height;
  const mastery = await picture(page, /picture of the mastery trees/);
  expectDarkGround(mastery.corner);
  expect(mastery.height).toBeGreaterThanOrEqual(treesHeight);
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Teams" }).click();
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();
  const list = page.locator('[data-shot="team-gear"]');
  const listHeight = (await list.boundingBox())!.height;
  const gear = await picture(page, /picture of the team's gear/);
  expectDarkGround(gear.corner);
  // The card's buttons stay out of the picture (`data-shot-skip`) and the
  // card shrinks to what is left (`data-shot-fit`): shorter than on screen,
  // yet still the card's identity and gear.
  expect(gear.height).toBeLessThan(listHeight + 100);
  expect(gear.height).toBeGreaterThan(200);
});
