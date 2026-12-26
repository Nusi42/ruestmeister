/**
 * The skill rotation: every skill is scored by how
 * often it is cast. It is ONE choice in the Stats tab's skill picker — the
 * rotation, or a single skill — and the Scenario tab's Own champion card
 * shows its shares only while it is the pick: each active skill's cooldown
 * and the share of turns the default gives it (cast when ready, A1 on the
 * turns left over). A typed % replaces that one skill's share.
 */
import { expect, test, type Page } from "./fixtures";
import { layoutSettled } from "./settle";
import { mockTauri, readInvokeLog } from "./tauri-mock";

const profile = (
  kitIndex: number,
  skillId: number,
  name: string,
  cooldown: number,
  auto: number,
) => ({
  kitIndex,
  form: 1,
  active: true,
  maxLevel: 1,
  level: 1,
  booked: 1,
  books: [],
  rotation: { form: 1, kitIndex, skillId, cooldown, damaging: true, auto, casts: auto },
  skillId,
  name,
  description: null,
  formulas: ["3.0 ATK"],
  axes: [1],
  partial: false,
  linear: { c0: 0, coeff: [0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  reason: null,
  unresolvedFormula: [],
  unresolvedCondition: [],
});

const profiles = [profile(0, 100101, "Pierce", 0, 2 / 3), profile(1, 100102, "Rend", 3, 1 / 3)];

async function open(page: Page, tab: string) {
  await page.getByRole("tab", { name: tab }).click();
  await layoutSettled(page);
}

async function pickDamage(page: Page, option: RegExp) {
  await open(page, "Stats");
  await page
    .locator('[role="combobox"]')
    // "None" while damage is unused: a pick from there turns it on.
    .filter({ hasText: /Pierce|Rend|Skill rotation|^None$/ })
    .click();
  await page.getByRole("option", { name: option }).click();
}

test("the rotation is a pick in the skill picker, and its shares reach the scorer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { optimizer_skill_profile: profiles } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();

  await pickDamage(page, /^Skill rotation/);
  await open(page, "Scenario");
  await expect(page.getByText("A1 Pierce")).toBeVisible();
  await expect(page.getByText("the turns left over")).toBeVisible();
  await expect(page.getByText("every 3 turns")).toBeVisible();
  // Each skill shows its share; its slider starts at the default weight.
  await expect(page.getByText("33%")).toBeVisible();
  const rend = page.getByRole("slider").nth(1);
  await expect(rend).toHaveValue("33");
  // Moving it stores a weight, and the way back lights up.
  await rend.focus();
  await page.keyboard.press("ArrowRight");
  await expect
    .poll(async () =>
      (await readInvokeLog(page)).some(
        (c) =>
          c.command === "optimizer_skill_profile" &&
          (
            c.args.settings as
              { damage?: { rotation?: { casts?: Record<string, number> } } } | undefined
          )?.damage?.rotation?.casts?.["100102"] === 0.34,
      ),
    )
    .toBe(true);
  await page.getByRole("button", { name: "Back to cooldowns" }).click();
  await expect(page.getByRole("button", { name: "Back to cooldowns" })).toBeDisabled();

  // A single skill picked: the rotation's shares go.
  await pickDamage(page, /Pierce/);
  await open(page, "Scenario");
  await expect(page.getByText("every 3 turns")).toHaveCount(0);
});

test("a Mythical's picker offers the rotation in the form on screen and across both", async ({
  page,
}) => {
  const alt = { ...profile(0, 800101, "Alt Strike", 0, 0), form: 2 };
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { optimizer_skill_profile: [...profiles, alt] } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await pickDamage(page, /both forms/);
  await expect
    .poll(async () =>
      (await readInvokeLog(page)).some(
        (c) =>
          c.command === "optimizer_skill_profile" &&
          (c.args.settings as { damage?: { rotation?: { bothForms?: boolean } } } | undefined)
            ?.damage?.rotation?.bothForms === true,
      ),
    )
    .toBe(true);
  await pickDamage(page, /base form/);
  await expect(
    page.locator('[role="combobox"]').filter({ hasText: "Skill rotation · base form" }),
  ).toBeVisible();
});

test("while damage is unused, a skill whose stat is weighted is refused before the click", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { optimizer_skill_profile: profiles } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await open(page, "Stats");
  // ATK carries a priority of its own; both skills scale with it.
  const atk = page.getByRole("row").filter({ hasText: /^ATK/ }).getByRole("slider");
  await atk.focus();
  await page.keyboard.press("ArrowRight");
  await expect(atk).not.toHaveValue("0");

  const picker = page.locator('[role="combobox"]').filter({ hasText: /^None$/ });
  // The hover says why before the menu opens.
  await picker.hover();
  await expect(page.getByRole("tooltip")).toContainText(
    "Skills that scale with ATK can't be picked while those stats have a priority.",
  );
  await picker.click();
  for (const name of [/Pierce/, /Rend/, /^Skill rotation/]) {
    const option = page.getByRole("option", { name });
    await expect(option).toHaveAttribute("aria-disabled", "true");
    await expect(option).toContainText("Set their priority to 0 first.");
  }
});
