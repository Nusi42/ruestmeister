/**
 * Copy moves CARDS, ticked in the dialog.
 *
 * The old copy moved a whole tab or nothing, from two rows inside the preset
 * menu. Now every tab bar and the page header carry the same `[Copy ▾]`; the
 * dialog's footer button NAMES the cards that will move (a count
 * said how much moves but never what), opens a menu ticked for the tab it was
 * opened from (every card from the header), and only the ticked ones move.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { enemyField, setEnemyField } from "./enemy-card";
import { APPLY_PICKS, SUBJECT_BUTTON } from "./picker";

/** The footer button's label with the Scenario tab's six cards ticked: three
 *  names in the menu's own order, then a count for the tail. */
const cardsButton = "Own champion, Masteries, Blessing +3 more";

async function openOptimizer(page: Page) {
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  await expect(enemyField(page, "SPD")).toBeVisible();
}

/** Put ONE champion on screen through the header picker. */
async function showChampion(page: Page, name: string) {
  await page.getByRole("button", { name: SUBJECT_BUTTON }).first().click();
  const picker = page.getByRole("dialog");
  await picker.getByText(name, { exact: false }).first().click();
  await picker.getByRole("button", { name: APPLY_PICKS }).click();
  await expect(picker).toHaveCount(0);
}

test("there is ONE Copy, in the header, and it opens with the tab's own cards ticked", async ({
  page,
}) => {
  await openOptimizer(page);
  const copies = page.getByRole("button", { name: "Copy", exact: true });
  await expect(copies).toHaveCount(1);

  await copies.last().click();
  await page.getByRole("menuitem", { name: /Copy to champions/ }).click();
  const dialog = page.getByRole("dialog");
  // The footer button NAMES the Scenario tab's six cards — three of them,
  // then a count for the tail. Inside, the Scenario cards are ticked and
  // another tab's is not — one tick away, not a second trip.
  await dialog.getByRole("button", { name: cardsButton }).click();
  const menu = page.getByRole("menu");
  const tick = (name: string) => menu.getByRole("menuitem", { name }).getByRole("checkbox");
  await expect(tick("Enemy")).toBeChecked();
  await expect(tick("Stats")).not.toBeChecked();
  await menu.getByRole("menuitem", { name: "Stats" }).click();
  await expect(tick("Stats")).toBeChecked();
  await page.keyboard.press("Escape");
  // Stats joins the front of the list — the button reads in the menu's own
  // order, not the order the cards were ticked.
  await expect(
    dialog.getByRole("button", { name: "Stats, Own champion, Masteries +4 more" }),
  ).toBeVisible();
});

test("only the ticked cards move", async ({ page }) => {
  await openOptimizer(page);
  await setEnemyField(page, "SPD", "177");

  await page.getByRole("button", { name: "Copy", exact: true }).last().click();
  await page.getByRole("menuitem", { name: /Copy to champions/ }).click();
  const dialog = page.getByRole("dialog");
  // Untick everything but the Enemy card.
  await dialog.getByRole("button", { name: cardsButton }).click();
  const menu = page.getByRole("menu");
  for (const card of ["Own champion", "Masteries", "Blessing", "Relic", "Aura & area"])
    await menu.getByRole("menuitem", { name: card }).click();
  // The LAST one on cannot come off — a copy of nothing would close the
  // dialog as if it had worked.
  const enemyItem = menu.getByRole("menuitem", { name: "Enemy" });
  await expect(enemyItem).toBeDisabled();
  await expect(enemyItem).toContainText("At least one card has to move");
  await page.keyboard.press("Escape");
  await expect(dialog.getByRole("button", { name: "Enemy", exact: true })).toBeVisible();
  // Every row the dialog offers opens TICKED — copying
  // to everyone is what the gesture is nearly always for, so Athel needs no
  // click; a click here would take her OUT.
  await dialog.getByRole("button", { name: "Copy to them" }).click();
  await expect(dialog).toHaveCount(0);

  await showChampion(page, "Athel");
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  await expect(enemyField(page, "SPD")).toHaveValue("177");
});
