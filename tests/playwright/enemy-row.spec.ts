/**
 * The Enemy card's ONE row (where a fight is and who is
 * fought there are the same thing — the stage picker just cannot offer a
 * custom enemy, which is why those stand beside the place as chips).
 *
 * The first cut of the merge put a Where row INSIDE the Enemy card as a
 * second row, over the chips, with the place stored on the context and the
 * fill's origin stored beside the numbers. The user rejected that. Three
 * claims pin the redesign:
 *
 *   1. The kind toggles, the place and the who-chips are one row, and the
 *      Misc kind OPENS the picker rather than assuming a stage; the pick
 *      lands as the whole stage in the same act.
 *   2. The enemy is ONE stored document: its place and its source ride
 *      `damage.enemy`, and nothing else on the row's document carries a
 *      second copy.
 *   3. A numbers enemy re-aims the numbers and leaves the place alone — a
 *      kind of opponent says nothing about where — and survives the place
 *      moving to Nowhere.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri, readInvokeLog, storeWithTeams, teamOf } from "./tauri-mock";
import { pickRegion, unnamedChampion } from "./stage-picker";
import { enemyCard, enemyField } from "./enemy-card";

/** Kaerok Castle Normal's opener. SPD 97 does not scale with level, so the
 *  number the sheet states is the number the card shows. */
const KAEROK_STATS = {
  "21010": {
    hp: 800,
    atk: 100,
    def: 90,
    spd: 97,
    res: 33,
    acc: 0,
    critRate: 15,
    critDmg: 50,
    boss: false,
  },
};

async function openScenario(page: Page) {
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, { overrides: { hero_stats: KAEROK_STATS } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  await expect(enemyCard(page).getByRole("spinbutton").first()).toBeVisible();
}

/** The stage chip — "Pick a place…" until one is picked, the place after. */
const stageChip = (page: Page) => enemyCard(page).getByTestId("enemy-stage");

/** A numbers enemy's chip. */
const chip = (page: Page, name: string) =>
  enemyCard(page).getByRole("button", { name, exact: true });

/** What was picked, on the stage chip — the place, and the champion on it
 *  when one was. Absent until a stage is picked. */
const picked = (page: Page) => enemyCard(page).getByTestId("enemy-picked");

/** Kaerok Castle Normal's opener, the one champion the mocked sheet names. */
const KAEROK = "21010";

/** Pick Kaerok Castle Normal through the stage chip. */
async function fightKaerok(page: Page) {
  await stageChip(page).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Normal", exact: true }).click();
  // The whole stage counts every round, so it is offered on the last
  // round too, where the boss stands alone.
  await dialog.getByRole("button", { name: "Use this enemy", exact: true }).click();
  await expect(dialog).toBeHidden();
}

/** The settings writes the page has made, newest last. */
async function settingsWrites(page: Page) {
  return (await readInvokeLog(page)).filter((c) => c.command === "store_save_settings");
}

test("the stage chip opens the picker, and the pick lands as the whole stage on it", async ({
  page,
}) => {
  await openScenario(page);
  // A fresh scenario has no stage and fights the configured default enemy —
  // both said on the one chip row.
  await expect(stageChip(page)).toHaveText("Pick a place…");
  await expect(stageChip(page)).toHaveAttribute("aria-pressed", "false");
  await expect(chip(page, "Squishy")).toHaveAttribute("aria-pressed", "true");

  await fightKaerok(page);

  // The chip names the place — the whole stage, so no champion beside it —
  // and is pressed: the enemy FOLLOWED the place, the stage's own numbers
  // are on the card and no numbers chip is pressed any more.
  await expect(stageChip(page)).toHaveAttribute("aria-pressed", "true");
  await expect(picked(page)).toHaveText(/Kaerok Castle/);
  await expect(picked(page)).not.toHaveText(/Champion/);
  await expect(chip(page, "Squishy")).toHaveAttribute("aria-pressed", "false");
  await expect(enemyField(page, "SPD")).toHaveValue("97");

  // Typing over a picked number marks the pick edited, right on that line.
  await enemyField(page, "SPD").fill("150");
  await enemyField(page, "SPD").blur();
  await expect(picked(page)).toHaveText(/Kaerok Castle.*\(edited\)/);
});

test("a double-clicked champion names herself beside the place", async ({ page }) => {
  await openScenario(page);
  await stageChip(page).click();
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Normal", exact: true }).click();
  await dialog
    .getByRole("button")
    .filter({ hasText: unnamedChampion(KAEROK) })
    .first()
    .dblclick();
  await expect(dialog).toBeHidden();
  await expect(picked(page)).toHaveText(new RegExp(`Kaerok Castle.*${unnamedChampion(KAEROK)}`));
});

test("the enemy is one stored document: the place and the source ride it", async ({ page }) => {
  await openScenario(page);
  await fightKaerok(page);

  await expect.poll(async () => (await settingsWrites(page)).length).toBeGreaterThan(0);
  const wrote = (await settingsWrites(page)).at(-1)!.args as {
    settings: {
      damage: { enemy: Record<string, unknown> } & Record<string, unknown>;
      context: Record<string, unknown>;
    };
  };
  const enemy = wrote.settings.damage.enemy;
  // A Story region has a per-region door (SSOT `areas.areaDoors`), so its
  // place is a `stageArea` carrying the area the door is keyed by. The
  // SOURCE's own "stage" is a different vocabulary — what the card was filled
  // from — and is unaffected.
  expect(enemy.place).toMatchObject({
    t: "stageArea",
    area: "Story",
    region: "Region1",
    difficulty: "Normal",
  });
  expect(enemy.source).toMatchObject({ t: "stage", who: null });
  expect(enemy.spd).toBe(97);
  // No second copy anywhere: the retired keys are not written, not even as
  // null — the decoder no longer knows them.
  expect(wrote.settings.context).not.toHaveProperty("place");
  expect(wrote.settings.damage).not.toHaveProperty("enemySource");
  expect(wrote.settings.damage).not.toHaveProperty("enemyId");
});

test("a numbers enemy re-aims the numbers and leaves the place where it was", async ({ page }) => {
  await openScenario(page);
  await fightKaerok(page);

  await chip(page, "Sturdy").click();
  await expect(enemyField(page, "DEF")).toHaveValue("6000");
  await expect(chip(page, "Sturdy")).toHaveAttribute("aria-pressed", "true");
  // Still at Kaerok: the place is where the fight is, the numbers are what
  // is fought — a kind of opponent moves the second and not the first. The
  // stage chip keeps naming the place, unpressed.
  await expect(stageChip(page)).toHaveAttribute("aria-pressed", "false");
  await expect(picked(page)).toHaveText(/Kaerok Castle/);
});

test("the Teams page takes a champion pick too, keeps it on the team, and shows the place alone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, {
    overrides: {
      hero_stats: KAEROK_STATS,
      store_get: storeWithTeams({
        t1: teamOf([60, 61], { name: "Crew", battle: { place: null } }),
      }),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Used at", { exact: true }) })
    .first();
  await card
    .getByRole("group", { name: "Kind of place" })
    .getByRole("button", { name: "Other" })
    .click();
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Normal", exact: true }).click();
  await dialog
    .getByRole("button")
    .filter({ hasText: unnamedChampion(KAEROK) })
    .first()
    .dblclick();
  await expect(dialog).toBeHidden();

  // Shown here: the place. Not the champion — that detail is the Optimizer's.
  const line = card.getByTestId("enemy-picked");
  await expect(line).toHaveText(/Kaerok Castle/);
  await expect(line).not.toHaveText(/Champion/);

  // Kept: the place on the battle half, the champion on the team's shared
  // enemy — which carries no place of its own.
  await expect
    .poll(
      async () =>
        (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").length,
    )
    .toBeGreaterThan(0);
  const saved = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").at(-1)!
    .args.teams as {
    teams: Record<
      string,
      {
        battle: { place: unknown };
        plan: { enemy: Record<string, unknown> & { source: unknown } };
      }
    >;
  };
  expect(saved.teams.t1.battle.place).toMatchObject({ t: "stageArea", region: "Region1" });
  expect(saved.teams.t1.plan.enemy.source).toMatchObject({
    t: "stage",
    who: { heroTypeId: Number(KAEROK) },
  });
  expect(saved.teams.t1.plan.enemy).not.toHaveProperty("place");
});
