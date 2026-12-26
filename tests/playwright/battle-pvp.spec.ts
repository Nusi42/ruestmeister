/**
 * A PvP BATTLE SHOWS NO MORE OF AN OPPONENT THAN THE GAME DOES (`FightView`,
 * `MoveAdvisor`, src/providers.ts): HP and shields as shares, no stats, no
 * cooldowns, no gear, but her relic, her blessing and her main mastery; the moves that landed are listed, and nothing is played
 * ahead or estimated. A PvE battle shows everything, and so does a recorded
 * PvP battle a day later.
 */
import blessings from "../../docs/reference/data/blessings.json" with { type: "json" };
import masteries from "../../docs/reference/data/mastery-tree.json" with { type: "json" };
import relics from "../../docs/reference/data/relics.json" with { type: "json" };
import { DAY_MS } from "../../src/timeUnits";
import { expect, test, type Page } from "./fixtures";
import { defaultConfigForTest, mockTauri, readInvokeLog } from "./tauri-mock";

function unit(id: number, name: string, player: boolean) {
  return {
    slot: id,
    id,
    name,
    short_name: name,
    type_id: 8250 + id,
    level: 60,
    grade: 6,
    ascension: 0,
    owner_id: player ? 0 : 1,
    hp: 47_317,
    damage_taken: 0,
    turn_count: 0,
    turn_meter: 0,
    stats: { Health: 94_634, Speed: 287, Defence: 4_321 },
    base_stats: {},
    skills: [
      {
        name: "Skill 1",
        type_id: 82501 + id,
        cooldown: 3,
        max_cooldown: 4,
        level: 1,
        rank: 1,
        priority: 0,
        is_starter: true,
        disabled: false,
      },
    ],
    kit_skill_ids: [82501 + id],
    status: [],
    effects: [
      {
        name: "Shield",
        kind: "Shield",
        category: "buff",
        type_id: 280,
        turn_left: 2,
        lifetime: 0,
        producer_id: id,
        skill_type_id: 1,
        shield_value: 18_927,
      },
    ],
    // 0 in a real battle, either side: the setup alone knows the relic.
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

/** A battle AT a place: `setup.stage_id` is what names the mode on screen. */
const battleAt = (stageId: number) => ({
  in_battle: true,
  current_round: 1,
  current_turn: 1,
  active_hero_id: 1,
  active_hero_owner_id: 0,
  setup: {
    random_seed: 1,
    stage_id: stageId,
    multiplier: 1,
    engine_version: 1,
    warmup_random_count: null,
    builds: [
      {
        ally: false,
        type_id: 8255,
        inventory_hero_id: 5,
        pieces: [{ slot: 1, set: 4, rank: 6, rarity: 5, level: 16, ascend: 0 }],
        // Warmaster at the foot of her tree, and one on the way to it.
        masteries: [500161, 500112],
        ascend_grade: 4,
        blessing: 1101,
        relic: { type_id: 1, rank: 5, level: 37 },
      },
    ],
  },
  teams: [
    { index: 0, is_player: true, units: [unit(1, "Lady Mikage", true)] },
    { index: 1, is_player: false, units: [unit(5, "Mountain King", false)] },
  ],
});

// Real stage ids, from the corpus the app itself reads.
const PVP = {
  "Classic Arena": 3019001,
  "Tag Team": 6019001,
  "Live Arena": 9019001,
  Siege: 11019001,
};
const DRAGONS_LAIR = 2069001;

const WORN = [
  relics.relics.find((r) => r.id === 1)!.name,
  blessings.blessings.find((b) => b.id === 1101)!.name,
  masteries.masteries.find((m) => m.id === 500161)!.name,
];
const ON_THE_WAY = masteries.masteries.find((m) => m.id === 500112)!.name;

async function openBattle(page: Page, stageId: number) {
  await mockTauri(page, {
    overrides: {
      get_config: defaultConfigForTest(),
      battle_state: battleAt(stageId),
      battle_trials: [],
      recorder_fights: [],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await expect(page.getByText("Mountain King")).toBeVisible();
}

const moves = (page: Page) => page.getByRole("group", { name: "Turns (arrow keys)" });
const enemy = (page: Page) => page.locator("[data-side=theirs] > *").nth(1);
const bar = (page: Page) => page.getByRole("tooltip").last();
/** Points at the enemy's HP bar: the first thing of the card's second row. */
const hoverBar = (page: Page) =>
  enemy(page).locator("> *").nth(1).locator("> *").first().locator("> *").first().hover();

for (const [mode, stageId] of Object.entries(PVP))
  test(`${mode}: shares, no stats, the moves listed and nothing played ahead`, async ({ page }) => {
    await openBattle(page, stageId);
    await expect(moves(page)).toBeVisible();
    await hoverBar(page);
    await expect(bar(page).getByText("HP 50%")).toBeVisible();
    await expect(bar(page).getByText(/^\+20% Shield/)).toBeVisible();
    // The totals alone: no stat, and nothing of hers in points anywhere.
    await expect(enemy(page).locator("[data-card-numbers] > *")).toHaveCount(3);
    const text = await enemy(page).innerText();
    // What she wears, as the game shows it: by name, and no more.
    const worn = (name: string) => enemy(page).getByRole("img", { name, exact: true });
    for (const name of WORN) await expect(worn(name)).toBeVisible();
    await expect(worn(ON_THE_WAY)).toHaveCount(0);
    await worn(WORN[0]!).hover();
    await expect(bar(page)).toContainText(WORN[0]!);
    // The rarity behind the name, in its own colour, and on no other line.
    await expect(bar(page).getByText("Rare", { exact: true })).toHaveCount(1);
    await expect(bar(page)).not.toContainText("37");
    await expect(bar(page).locator("[data-item-art] img")).toHaveCount(1);
    await worn(WORN[1]!).hover();
    await expect(bar(page)).toContainText(WORN[1]!);
    await expect(bar(page).locator("[data-item-art] img")).toHaveCount(1);
    // Her main mastery alone: its picture and what it does, no empty trees.
    await worn(WORN[2]!).hover();
    const plate = bar(page);
    await expect(plate).toContainText(WORN[2]!);
    await expect(plate.locator("[data-item-art] img")).toHaveCount(1);
    await expect(plate.locator("img")).toHaveCount(1);
    await expect(plate).not.toContainText("Offense");
    for (const n of ["287", "4,321", "4321", "47.3k", "94.6k"]) expect(text).not.toContain(n);
    await expect(page.getByRole("button", { name: "Pre-play", exact: true })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Let Best move play the rest" })).toHaveCount(0);
    const asked = (await readInvokeLog(page)).map((c) => c.command);
    for (const c of ["shadow_open", "shadow_estimates", "damage_estimates"])
      expect(asked).not.toContain(c);
  });

test("a PvE battle shows the enemy whole and plays ahead", async ({ page }) => {
  await openBattle(page, DRAGONS_LAIR);
  await hoverBar(page);
  await expect(bar(page).getByText("HP 47.3k / 94.6k")).toBeVisible();
  await expect(enemy(page).getByText("287")).toBeVisible();
  await expect(moves(page)).toBeVisible();
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "shadow_open"))
    .toBe(true);
});

for (const [when, days, shown] of [
  ["within a day", 0.5, false],
  ["a day later", 1.5, true],
] as const)
  test(`a recorded arena battle ${when} ${shown ? "shows" : "keeps back"} the numbers`, async ({
    page,
  }) => {
    const board = battleAt(PVP["Classic Arena"]);
    await mockTauri(page, {
      overrides: {
        battle_state: { ...board, in_battle: false, teams: [] },
        battle_trials: [],
        recorder_fights: [
          { index: 0, key: "f", started_ms: Date.now() - days * DAY_MS, turns: 1, opponent: "" },
        ],
        recorder_history: [
          {
            index: 0,
            snapshotIndex: 0,
            turn: 1,
            round: 1,
            actorId: 1,
            actorOwnerId: 0,
            actorName: "Lady Mikage",
            actorTypeId: 8251,
            actorIsPlayer: true,
            exact: true,
            skillTypeId: 82502,
            actorKit: [[82502, "Skill 1"]],
            targetId: 5,
            targetOwnerId: 1,
            targetName: "Mountain King",
            targetTypeId: 8255,
            deltas: [],
            applied: [],
            expired: [],
            deaths: [],
            skipped: false,
            credits: [],
          },
        ],
        recorder_board: board,
      },
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Battle" }).click();
    await expect(page.getByText("Mountain King")).toBeVisible();
    await expect(enemy(page).getByText("287")).toHaveCount(shown ? 1 : 0);
    await expect(enemy(page).locator("[data-card-numbers] > *")).toHaveCount(shown ? 6 : 3);
  });
