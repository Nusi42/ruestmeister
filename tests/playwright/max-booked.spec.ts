/**
 * The Scenario tab's "Max booked" switch: the damage
 * track scores every skill with all its books read unless the switch is off,
 * in which case each skill reads at the level the champion has actually
 * booked it to. On by default — a build is judged on the champion at her
 * best — and a THEORYCRAFT only while it lifts a skill she has not finished
 * booking. The skill picker names the level a number reads at, and lists the
 * game's own level list under the description.
 */
import { expect, test, type Page } from "./fixtures";
import { layoutSettled } from "./settle";
import { mockTauri, readInvokeLog } from "./tauri-mock";
import { fieldRow } from "./fieldRow";

/** Kael's A1 with two books read of four (level 2 of 5) — what the Rust
 *  profile emits: `level` is the level SCORED (max, the switch being on),
 *  `booked` her own. */
const profiles = [
  {
    kitIndex: 0,
    form: 1,
    active: true,
    maxLevel: 5,
    level: 5,
    booked: 2,
    books: [
      { type: "Attack", damage: true, value: 0.05 },
      { type: "EffectChance", damage: false, value: 0.1 },
      { type: "CooltimeTurn", damage: false, value: 1 },
      { type: "Attack", damage: true, value: 0.05 },
    ],
    skillId: 100101,
    name: "Pierce",
    description: "Attacks 1 enemy.",
    formulas: ["3.0 ATK"],
    axes: [1, 7],
    partial: false,
    linear: { c0: 0, coeff: [0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    reason: null,
    unresolvedFormula: [],
    unresolvedCondition: [],
  },
];

async function openOptimizer(page: Page, tab: string, rows = profiles) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { optimizer_skill_profile: rows } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  // Not exact: a tab wears its state marks in its name ("Scenario
  // theorycraft" while Max booked lifts a skill).
  await page.getByRole("tab", { name: tab }).click();
  await layoutSettled(page);
}

/** The Own champion card — the one holding the switch. */
function ownCard(page: Page) {
  return fieldRow(page, "Max booked");
}

test("Max booked is on by default, and a theorycraft only while it lifts a skill", async ({
  page,
}) => {
  await openOptimizer(page, "Scenario");
  const card = ownCard(page);
  const toggle = card.getByRole("switch").first();
  await expect(toggle).toBeChecked();
  // Her A1 is booked to 2 of 5, so scoring it at 5 is a theorycraft.
  await expect(card.getByRole("img", { name: "theorycraft" })).toBeVisible();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(card.getByRole("img", { name: "theorycraft" })).toHaveCount(0);
  // The switch reaches the scorer: the profiles are re-read with it off.
  await expect
    .poll(async () =>
      (await readInvokeLog(page)).some(
        (c) =>
          c.command === "optimizer_skill_profile" &&
          (c.args.settings as { damage?: { maxBooked?: boolean } } | undefined)?.damage
            ?.maxBooked === false,
      ),
    )
    .toBe(true);
});

test("a champion with every book read has the switch on and greyed", async ({ page }) => {
  // A book read cannot be unread: nothing is left to switch.
  await openOptimizer(page, "Scenario", [{ ...profiles[0], booked: 5 }]);
  const card = ownCard(page);
  const toggle = card.getByRole("switch").first();
  await expect(toggle).toBeChecked();
  await expect(toggle).toBeDisabled();
  await expect(card.getByRole("img", { name: "theorycraft" })).toHaveCount(0);
});

test("the skill picker lists the game's level list and the level scored", async ({ page }) => {
  await openOptimizer(page, "Stats");
  // A champion with no saved settings scores no damage: the picker reads
  // "None", and the skills are listed in it all the same.
  await page
    .locator('[role="combobox"]')
    .filter({ hasText: /Pierce|Skill rotation|^None$/ })
    .click();
  const row = page.getByRole("option", { name: /Pierce/ });
  // The game's own wording per level; the level scored, and hers.
  await expect(row).toContainText("Level 2: Damage +5%");
  await expect(row).toContainText("Level 3: Buff/Debuff Chance +10%");
  await expect(row).toContainText("Level 4: Cooldown -1");
  await expect(row).toContainText("Scored at level 5 of 5, booked to 2.");
});
