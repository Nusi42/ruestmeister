/**
 * The Scenario tab's Enemy card and the Stats tab's enemy column are ONE
 * fight, not two views that happen to agree at pick time.
 *
 * They already shared the WRITE path — both surfaces open the same picker and
 * both land in `damage.enemy` through `applyStagePick` / `applyNamedEnemy`.
 * They did not share the READ path: with a stage champion picked the column
 * read the live corpus sheet (`useStageFight`), and with a whole stage picked
 * it read a frozen whole-stage sheet — both bypassing the card. So the
 * card stayed editable, the solver scored against the edit, and the column
 * kept printing the untouched corpus number.
 *
 * The claim here is the one the user actually cares about: change a stat on
 * one screen and the other says the same thing, whatever named the fight. A
 * pick FILLS the card; it does not lock it.
 *
 * SPD is the axis under test because it does not scale with level
 * (`heroSheetAt`), so the number a mocked base states is the number that
 * shows — an edit is unambiguous rather than lost in the tuning arithmetic.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import { openEnemyPicker, pickRegion, unnamedChampion } from "./stage-picker";
import { enemyField, statsEnemyCell } from "./enemy-card";

/** Kaerok Castle Normal's opener. SPD 97 is a number nothing else here
 *  carries, so the column cannot be showing someone else's. */
const KAEROK = "21010";
const SHEET = {
  [KAEROK]: {
    hp: 800,
    atk: 100,
    def: 90,
    spd: 97,
    res: 30,
    acc: 0,
    critRate: 15,
    critDmg: 50,
    boss: false,
  },
};

/** Dragon's Lair Hard 10 round 1's first two slots — each hardest on a
 *  different axis, which is what makes "the whole stage" its own answer. */
const LAIR = {
  "3500": {
    hp: 125,
    atk: 93,
    def: 82,
    spd: 110,
    res: 30,
    acc: 0,
    critRate: 15,
    critDmg: 50,
    boss: false,
  },
  "6570": {
    hp: 95,
    atk: 95,
    def: 85,
    spd: 90,
    res: 300,
    acc: 0,
    critRate: 15,
    critDmg: 50,
    boss: false,
  },
};

async function openOptimizer(page: Page, heroStats: object) {
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, { overrides: { stage_tuning: {}, hero_stats: heroStats } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
}

const tab = (page: Page, name: string) => page.getByRole("tab", { name, exact: true }).click();

/** The card's SPD field, BY LABEL — never by position: the card's rows were
 *  reordered into the enemy order every other surface reads, and
 *  an index would have quietly started asserting about the next stat along. */
const spdField = (page: Page) => enemyField(page, "SPD");

async function setSpd(page: Page, value: string) {
  const spd = spdField(page);
  await spd.fill(value);
  await spd.blur();
}

/** The picker opens from the Enemy card's stage chip — the ONE door onto the
 *  fight. The Stats column's header only names the
 *  fight and leads to that card. */
async function openPicker(page: Page) {
  await tab(page, "Scenario");
  await openEnemyPicker(page);
}

test("a stage champion fills the Enemy card, and an edit there reaches the Stats column", async ({
  page,
}) => {
  await openOptimizer(page, SHEET);
  // The column's header is the way to the card, not an editor of its own.
  await tab(page, "Stats");
  await page.getByRole("button", { name: "Squishy", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Scenario", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await openPicker(page);

  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Normal", exact: true }).click();
  await dialog
    .getByRole("button")
    .filter({ hasText: unnamedChampion(KAEROK) })
    .first()
    .dblclick();
  await expect(dialog).toBeHidden();

  // The pick filled the card: the column states her own SPD.
  await tab(page, "Stats");
  await expect(await statsEnemyCell(page, "SPD")).toContainText("97");

  // The Scenario tab holds the SAME number — one fight, stated twice.
  await tab(page, "Scenario");
  await expect(spdField(page)).toHaveValue("97");

  // Now change it there. This is the user's repro.
  await setSpd(page, "150");

  // …and the Stats column follows. It used to keep printing the corpus 97.
  await tab(page, "Stats");
  await expect(await statsEnemyCell(page, "SPD")).toContainText("150");

  // The pick is still NAMED — editing a stat re-aims the fight, it does not
  // forget whose fight it was.
  await expect(page.getByRole("button", { name: unnamedChampion(KAEROK) })).toBeVisible();
});

test("a whole-stage target is editable the same way", async ({ page }) => {
  await openOptimizer(page, LAIR);
  await openPicker(page);

  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Dungeons", "Dragon's Lair");
  // The whole stage counts every round, so it is offered even on the
  // last round, where the dragon stands alone.
  // From the stage chip, the whole stage is picked until a champion is.
  await dialog.getByRole("button", { name: "Use this enemy", exact: true }).click();
  await expect(dialog).toBeHidden();

  // The fold took the higher of the two bases.
  await tab(page, "Stats");
  await expect(await statsEnemyCell(page, "SPD")).toContainText("110");

  // The fold reached the card too, rather than living only in the frozen
  // whole-stage sheet the column used to read.
  await tab(page, "Scenario");
  await expect(spdField(page)).toHaveValue("110");

  await setSpd(page, "175");
  await tab(page, "Stats");
  await expect(await statsEnemyCell(page, "SPD")).toContainText("175");

  // Still the whole stage, still named as such.
  await expect(page.getByRole("button", { name: /Dragon's Lair/ })).toBeVisible();
});

test("a named target is editable the same way", async ({ page }) => {
  await openOptimizer(page, SHEET);

  // A preset already shared the read path, so this is the regression guard:
  // the case that worked must keep working now that all three go one way.
  await tab(page, "Scenario");
  await setSpd(page, "123");
  await tab(page, "Stats");
  await expect(await statsEnemyCell(page, "SPD")).toContainText("123");
});
