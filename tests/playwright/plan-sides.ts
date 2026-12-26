/**
 * The Battle plan tab shows the steps OR the goal beside its Moves card
 * (`BattleTab` in TeamsPage.tsx); it opens on the steps. A spec that works on
 * the goal switches here, so the switch is spelled once.
 */
import type { Page } from "@playwright/test";

/** The switch. Scoped to its group: "Battle goal" alone also matches the copy chip
 *  ("Copy the goal from team"), and the button's name grows by the verdict
 *  dot's word when a rule would act. */
export function planSide(page: Page, side: "Skill priorities" | "Battle goal") {
  return page
    .getByRole("tablist", { name: "Skill priorities or battle goal" })
    .getByRole("tab", { name: side });
}

/** Opens the Battle plan tab of the team on screen, on its goal. */
export async function openBattleGoal(page: Page) {
  await page.getByRole("tab", { name: "Battle plan" }).click();
  await planSide(page, "Battle goal").click();
}
