/**
 * The Stats tab's enemy column is not just a readout — it NAMES the fight and
 * leads to where it is picked, and the enemy's numbers become your own floors.
 *
 * Three claims, each a separate way the column used to fall short:
 *
 *   1. With nothing picked the column was absent entirely, so the one screen
 *      that compares you to the enemy gave no way to name one — the user had to
 *      find the Scenario tab. It always renders now: the header names the fight
 *      the Enemy card holds and JUMPS to that card (the
 *      card is the ONE door onto the fight; the column's own menu and picker
 *      were a second door that re-aimed a linked team from a screen that said
 *      nothing about it).
 *   2. The enemy's own value and the bracketed "what you need" were one
 *      right-aligned run, which pushed the real RES and ACC values left of every
 *      other row's number. They are two rules now: the values line up down the
 *      column, the brackets hang off to the right.
 *   3. The numbers you have to BEAT are clickable, and write that row's Min.
 *      RES and ACC aim at the bracket (the accuracy/resistance the curve asks
 *      for); SPD aims at theirs + 1, because turn order is strictly
 *      greater-than and a tie does not give you the turn.
 *
 * Asserted against the Min FIELD's value rather than against styling: the claim
 * is that the click sets a real bound the solver will honour.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri, readInvokeLog } from "./tauri-mock";
import { openEnemyPicker, pickRegion, unnamedChampion } from "./stage-picker";
import { enemyCard, enemyCell, statsEnemyCell } from "./enemy-card";
import { openSettingsTab } from "./nav";

/** The champion Kaerok Castle Normal opens with. RES 30 / ACC 0 keep the two
 *  debuff thresholds small enough to state exactly (see
 *  `stage-pick-debuff-need.spec.ts`), and SPD 97 is a number no other column
 *  here carries. */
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

/** The Optimizer, on an account with a champion selected, on the Stats tab. */
async function openStats(page: Page) {
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, { overrides: { stage_tuning: {}, hero_stats: SHEET } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await toStats(page);
}

const toStats = (page: Page) => page.getByRole("tab", { name: "Stats", exact: true }).click();
const toScenario = (page: Page) => page.getByRole("tab", { name: "Scenario", exact: true }).click();

/** One stat's row, by the name in its first cell. */
const row = (page: Page, stat: string) =>
  page.getByRole("row").filter({ has: page.getByRole("cell", { name: stat, exact: true }) });

/** Settings → the Enemies card. Matched on the innermost Paper that
 *  holds the title, so it does not resolve to the whole card grid. */
const targetsCard = (page: Page) =>
  page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemies", { exact: true }) })
    .last();

/** That row's Min field — the first of the row's two bare number inputs. */
const minField = (page: Page, stat: string) => row(page, stat).getByRole("spinbutton").first();

/** A named enemy's chip on the Enemy card's one chip row. */
const chip = (page: Page, name: string) =>
  enemyCard(page).getByRole("button", { name, exact: true });

/** The picker, from the ONE place it opens: the Enemy card's stage chip. */
async function openPicker(page: Page) {
  await toScenario(page);
  await openEnemyPicker(page);
}

/** Pick Kaerok Castle Normal's opener, then come back to the column. */
async function pickKaerok(page: Page) {
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Normal", exact: true }).click();
  await dialog
    .getByRole("button")
    .filter({ hasText: unnamedChampion(KAEROK) })
    .first()
    .dblclick();
  await expect(dialog).toBeHidden();
  await toStats(page);
}

test("the column names the fight the Enemy card holds, and leads back to it", async ({ page }) => {
  await openStats(page);

  // A fresh scenario already IS a fight — the configured Enemy defaults, which
  // ship matching "Squishy" — so the column names that rather than sitting
  // empty.
  await expect(page.getByRole("button", { name: "Squishy", exact: true })).toBeVisible();
  await openPicker(page);
  await pickKaerok(page);

  // Picked on the card, the column names the champion — and that name is
  // the way back to the card, not an editor of its own.
  const header = page.getByRole("button", { name: unnamedChampion(KAEROK) });
  await expect(header).toBeVisible();
  await header.click();
  await expect(page.getByRole("tab", { name: "Scenario", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("a built-in enemy pressed on the card is what the column states", async ({ page }) => {
  await openStats(page);
  await toScenario(page);

  // The three shipped ones are one press each on the card's chip row.
  for (const name of ["Squishy", "Sturdy", "Tanky"]) await expect(chip(page, name)).toBeVisible();
  await chip(page, "Sturdy").click();

  // The column STATES it — it names the enemy and shows its real numbers.
  await toStats(page);
  await expect(page.getByRole("button", { name: "Sturdy" })).toBeVisible();
  await expect(row(page, "HP")).toContainText("175,000");
  await expect(row(page, "DEF")).toContainText("6,000");

  // …and dashes where the enemy genuinely has no such stat. A built-in one
  // states only what decides gear value, so inventing a SPD here would be
  // inventing the fight.
  await expect(row(page, "SPD")).toContainText("—");
  await expect(row(page, "RES")).toContainText("—");
});

test("the built-in targets are FIXED in Settings — name and numbers alike", async ({ page }) => {
  await openStats(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await openSettingsTab(page, "Battle AI");

  // The shipped three state a shared vocabulary: "Sturdy" has to mean the same
  // numbers in a note, a screenshot and this app, so nothing about one is
  // writable. The name lives in the column HEADER — the
  // table is transposed, so a target is a column and its name heads it.
  const card = targetsCard(page);
  const name = card.getByRole("textbox").first();
  await expect(name).toHaveValue("Squishy");
  await expect(name).toBeDisabled();

  // Its numbers are inert too, and they still READ — greyed, not blanked, so
  // the card still answers "how do these enemies differ".
  //
  // Asked for Squishy's OWN cell: the table's first column is the pinned
  // Defaults, which is editable by design, so `spinbutton.first()`
  // would now assert the opposite of what this test is about.
  const firstNumber = await enemyCell(page, "Squishy", "HP");
  await expect(firstNumber).toBeDisabled();
  await expect(firstNumber).toHaveValue("140000");

  // …and the Defaults column beside it is NOT fixed: it is not a shared
  // vocabulary, it is this account's own starting fight.
  await expect(await enemyCell(page, "Defaults", "HP")).toBeEnabled();
});

test("a user's own enemy is editable, and the card's chip row follows its name", async ({
  page,
}) => {
  await openStats(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await openSettingsTab(page, "Battle AI");
  const card = targetsCard(page);

  // Adding one is the way to aim at different numbers, and everything about
  // it is writable — the fixity is the built-ins', not the card's.
  await card.getByRole("button", { name: "Add an enemy" }).click();
  const name = card.getByRole("textbox").last();
  await expect(name).toBeEnabled();
  await name.fill("Glass cannon");

  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await toScenario(page);
  // The shipped three are all still offered, by their shipped names, beside
  // the new one.
  await expect(chip(page, "Glass cannon")).toBeVisible();
  await expect(chip(page, "Squishy")).toBeVisible();
});

test("a built-in target can be hidden but never removed", async ({ page }) => {
  await openStats(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await openSettingsTab(page, "Battle AI");

  // The three built-in ones offer no way to delete them: with nothing but
  // built-ins in the list, no "Remove" exists at all.
  await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(0);

  // Hiding is what puts one away, and it keeps its numbers: the switch is the
  // gesture, offered on every target rather than only on the built-in ones.
  const card = targetsCard(page);
  await card.locator(".MuiSwitch-input").first().uncheck();

  // Gone from the card's chip row — but still listed in Settings, so it can
  // be switched back on.
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await toScenario(page);
  await expect(chip(page, "Sturdy")).toBeVisible();
  await expect(chip(page, "Squishy")).toHaveCount(0);

  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await openSettingsTab(page, "Battle AI");
  await expect(card.getByRole("textbox").first()).toHaveValue("Squishy");
});

test("a user-added target CAN be removed", async ({ page }) => {
  await openStats(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await openSettingsTab(page, "Battle AI");
  const card = targetsCard(page);

  await card.getByRole("button", { name: "Add an enemy" }).click();
  // Exactly one "Remove" — the new one's. The built-ins beside it have none,
  // which is what makes the row appear at all.
  await expect(card.getByRole("button", { name: "Remove" })).toHaveCount(1);
  await card.getByRole("button", { name: "Remove" }).click();
  // …and with it gone the row goes too, since nothing is removable again.
  await expect(card.getByRole("button", { name: "Remove" })).toHaveCount(0);
});

test("the whole stage is its own target, at the hardest value per axis", async ({ page }) => {
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, {
    overrides: {
      stage_tuning: {},
      // Dragon's Lair Hard 10 round 1's first two slots. They are each
      // hardest on a DIFFERENT axis, which is the whole claim: the fold takes
      // SPD from one and RES from the other, so taking either champion's
      // sheet whole would miss one of them. SPD, RES and ACC do not scale
      // with level (`heroSheetAt`), so these ARE the numbers that show.
      hero_stats: {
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
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await openPicker(page);

  // A wave with more than one champion — that is when "the whole stage" is a
  // different answer from "this champion".
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Dungeons", "Dragon's Lair");
  // The whole stage counts every round, so it is offered even on the
  // last round, where the dragon stands alone.
  // From the stage chip, the whole stage is picked until a champion is
  // (the chip's picker aims at the stage, never at one champion).
  await dialog.getByRole("button", { name: "Use this enemy", exact: true }).click();
  await expect(dialog).toBeHidden();
  await toStats(page);

  // The column names the STAGE rather than a champion, since it describes no
  // single one of them.
  await expect(page.getByRole("button", { name: /Dragon's Lair/ })).toBeVisible();

  // Each axis at the highest ANY champion reaches. SPD does not scale and the
  // stage does not tune it here, so the higher of the two bases (110, not 90)
  // shows outright — proof the fold takes a maximum rather than one slot's
  // sheet. RES lands well above the OTHER champion's 30 base for the same
  // reason, with the stage's own tuning on top of the 300.
  expect(await row(page, "SPD").innerText()).toContain("110");

  // The enemy column's own cell, so the Min/Max fields and the bracketed
  // "what you need" cannot be mistaken for the value.
  const resCell = await statsEnemyCell(page, "RES");
  const res = Number((await resCell.innerText()).split(/\s+/)[0].replace(/[.,]/g, ""));
  expect(res).toBeGreaterThanOrEqual(300);
});

test("a starred fight comes back as a one-click named enemy", async ({ page }) => {
  await openStats(page);
  await toScenario(page);

  // Nothing starred yet, so the stage chip goes straight to the picker.
  const stageChip = enemyCard(page).getByTestId("enemy-stage");
  await stageChip.click();
  await expect(page.getByRole("menuitem", { name: /Kaerok/ })).toHaveCount(0);

  // Star the champion on her card, then leave WITHOUT applying: a named enemy is
  // saved on its own, not as a side effect of picking the fight.
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Normal", exact: true }).click();
  await dialog.getByRole("button", { name: "Star", exact: true }).first().click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();

  // The star wrote ONE named enemy into the config's `enemies` — a PLACED
  // one: the place, the wave and the champion, and no numbers of its own
  // (they are read from the corpus whenever it is chosen).
  const saved = (await readInvokeLog(page)).filter((c) => c.command === "save_config");
  const enemies = (saved.at(-1)?.args.config as { enemies: Record<string, unknown>[] }).enemies;
  expect(enemies).toHaveLength(1);
  expect(enemies[0]).toMatchObject({
    label: /Kaerok Castle/,
    hidden: false,
    place: { t: "stageArea", area: "Story", region: "Region1", difficulty: "Normal" },
    who: { heroTypeId: Number(KAEROK) },
    numbers: null,
  });

  // The chip now opens the starred-fights menu first, naming it by the fight
  // it was starred on, and picking it applies that fight — no dialog in
  // between. The column then names her.
  await stageChip.click();
  const fav = page.getByRole("menuitem", { name: /Kaerok Castle/ });
  await expect(fav).toBeVisible();
  await fav.click();
  await toStats(page);
  await expect(page.getByRole("button", { name: unnamedChampion(KAEROK) })).toBeVisible();
});

test("clicking an enemy's RES and ACC sets the accuracy and resistance you need", async ({
  page,
}) => {
  await openStats(page);
  await openPicker(page);
  await pickKaerok(page);

  // Both Min fields start empty — nothing here has been aimed at yet.
  await expect(minField(page, "ACC")).toHaveValue("");
  await expect(minField(page, "RES")).toHaveValue("");

  // The same two numbers the picker's card quotes, at the shipped chances (95%
  // to land, 90% to resist): their RES 30 → 44 accuracy, their ACC 0 → 106
  // resistance. Clicking the bracket is what puts them in.
  await row(page, "RES")
    .getByRole("button", { name: /^\(44\)$/ })
    .click();
  await expect(minField(page, "ACC")).toHaveValue("44");

  await row(page, "ACC")
    .getByRole("button", { name: /^\(106\)$/ })
    .click();
  await expect(minField(page, "RES")).toHaveValue("106");
});

test("clicking an enemy's SPD asks for the speed that BEATS it, not the one that ties", async ({
  page,
}) => {
  await openStats(page);
  await openPicker(page);
  await pickKaerok(page);

  // Turn order is strictly greater-than: at their own 97 you do not reliably
  // move first, so the floor the click writes is 98.
  await row(page, "SPD").getByRole("button", { name: "97", exact: true }).click();
  await expect(minField(page, "SPD")).toHaveValue("98");
});
