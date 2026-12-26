/**
 * A name in a hover is shown, not just said (`docs/ui-rules.md`): a champion
 * a hover's sentence names wears her face before her name, and every name
 * there is drawn in the name look, apart from the sentence around it.
 */
import { expect, test, type Locator, type Page } from "./fixtures";
import { byArg, mockTauri } from "./tauri-mock";
import { openPage } from "./nav";
import { pickRegion } from "./stage-picker";

const weight = (l: Locator) => l.evaluate((el) => getComputedStyle(el).fontWeight);

const skill = (typeId: number, name: string) => ({
  name,
  type_id: typeId,
  cooldown: 0,
  max_cooldown: 3,
  level: 1,
  rank: 0,
  priority: 0,
  is_starter: false,
  disabled: false,
});

const unit = (id: number, player: boolean, effects: unknown[], skills: unknown[] = []) => ({
  slot: id,
  id,
  name: player ? "Ally" : "Enemy",
  short_name: player ? "Ally" : "Enemy",
  type_id: player ? 8250 : 4270,
  level: 60,
  grade: 6,
  ascension: 0,
  owner_id: player ? 0 : 1,
  hp: 10_000,
  damage_taken: 0,
  turn_count: 0,
  turn_meter: 0,
  stats: { Health: 10_000, Speed: 150 },
  base_stats: {},
  skills,
  kit_skill_ids: [],
  status: [],
  effects,
  relic_type: 0,
  empower_level: 0,
  blessing_id: 0,
});

/** A board: our unit wears a debuff the enemy placed with "Crushing Blow",
 *  and counts toward that skill of hers. */
async function board(page: Page) {
  await mockTauri(page, {
    overrides: {
      battle_state: {
        in_battle: true,
        current_round: 1,
        current_turn: 1,
        active_hero_id: 1,
        active_hero_owner_id: 0,
        teams: [
          {
            index: 0,
            is_player: true,
            units: [
              Object.assign(
                unit(1, true, [
                  {
                    name: "Decrease DEF",
                    kind: null,
                    icon: null,
                    category: "StatusDebuff",
                    type_id: 151,
                    turn_left: 2,
                    lifetime: 2,
                    producer_id: 5,
                    skill_type_id: 4271,
                    shield_value: null,
                    ignore_def_value: null,
                    counter: null,
                    initial_counter: null,
                    protection: null,
                  },
                ]),
                { skill_counters: [{ skill_type_id: 4271, value: 2, limit: 5, fires: true }] },
              ),
            ],
          },
          {
            index: 1,
            is_player: false,
            units: [unit(5, false, [], [skill(4271, "Crushing Blow")])],
          },
        ],
      },
      battle_trials: [],
      recorder_fights: [],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
}

test("an effect's hover shows who placed it: her face, her name and the skill as names", async ({
  page,
}) => {
  await board(page);
  await page.locator("[data-effect-frame]").first().hover();
  const plate = page.getByRole("tooltip");
  await expect(plate).toContainText("Placed by Enemy, Crushing Blow");
  const who = plate.locator("[data-champ-name]");
  await expect(who).toHaveCount(1);
  await expect(who.locator("[data-portrait]")).toHaveCount(1);
  // The face opens nothing of its own inside the plate.
  await expect(who.locator('[data-face="noCard:inPlate"]')).toHaveCount(1);
  expect(Number(await weight(who.getByText("Enemy", { exact: true })))).toBeGreaterThanOrEqual(600);
  expect(
    Number(await weight(plate.getByText("Crushing Blow", { exact: true }))),
  ).toBeGreaterThanOrEqual(600);
});

test("a plain hover draws the name its sentence marks, and its anchor keeps its name", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1100 });
  await mockTauri(page);
  await page.goto("/");
  await openPage(page, "Farm");
  await page.getByRole("button", { name: "Pick a place…", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Fight here" }).click();

  const reset = page.getByRole("button", { name: "Reset the Run settings panel to defaults" });
  await reset.hover();
  const plate = page.getByRole("tooltip");
  await expect(plate).toHaveText("Reset the Run settings panel to defaults");
  const name = plate.getByText("the Run settings panel", { exact: true });
  expect(Number(await weight(name))).toBeGreaterThanOrEqual(600);
  // Still found by its words while the plate is open.
  await expect(reset).toHaveCount(1);
});

test("a counter kept by another champion's skill shows her face and name", async ({ page }) => {
  await board(page);
  await page.locator("[data-card-granted] > *").first().hover();
  const plate = page.getByRole("tooltip");
  await expect(plate).toContainText("This counter belongs to a skill of Enemy.");
  const who = plate.locator("[data-champ-name]");
  await expect(who.locator("[data-portrait]")).toHaveCount(1);
  expect(Number(await weight(who.getByText("Enemy", { exact: true })))).toBeGreaterThanOrEqual(600);
});

test("a Live Arena battle's hover shows its leaders and bans by face and name", async ({
  page,
}) => {
  const step = (kind: "lead" | "ban", ours: boolean, typeId: number) => ({
    kind,
    ours,
    heroId: 0,
    typeId,
    atMs: 0,
    by: null,
  });
  const live = {
    id: "live",
    kind: "live",
    atMs: Date.now() - 60_000,
    enemyId: 500,
    enemyName: "Live Rival",
    enemyTeams: [[3560, 9000]],
    enemyPower: 0,
    enemyAccountPower: 0,
    teams: [{ id: 0, name: "Draft team", champs: [3560] }],
    won: true,
    points: 9,
    rounds: [],
    how: "auto",
    fights: [],
    draft: {
      teamId: "t-live",
      weFirst: true,
      steps: [step("lead", true, 3560), step("ban", false, 7500), step("lead", false, 9000)],
      us: { points: 7500 },
      them: { userId: 500, points: 8000, clan: null },
      draftMs: 60_000,
      battleMs: 200_000,
    },
  };
  await page.setViewportSize({ width: 1600, height: 900 });
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: { battles: [live], avoided: [], gems: [] } }),
    },
  });
  await page.goto("/");
  await openPage(page, "Arena stats");
  await page.getByRole("tab", { name: "Live Arena" }).click();
  await page.getByRole("tab", { name: "Battles" }).click();
  const row = page.locator("[data-battle-row]").filter({ hasText: "Live Rival" });
  await row.locator("[data-when]").hover();
  const plate = page.getByRole("tooltip");
  await expect(plate).toContainText("Your leader");
  // Three champions named, each by her face; the step nobody took stays a dash.
  await expect(plate.locator("[data-champ-name] [data-portrait]")).toHaveCount(3);
});
