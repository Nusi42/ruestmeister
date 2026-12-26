/**
 * A summoned add that died leaves the board; a fielded champion who died
 * stays.
 *
 * The engine keeps every dead unit in its team list, so a boss that
 * re-summons every few turns grew the card column without end. Which units
 * are summons comes from the corpus (`hero_summons`), the same read the
 * stage picker seeds adds from — never from a name or a slot number.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";
import gameSurface from "../../shared/game-surface.json" with { type: "json" };

// Death is a STATUS FLAG, never hp 0 (SSOT battle.heroState.deadFlag).
const DEAD_FLAG = gameSurface.battle.heroState.deadFlag;

const SENNA = 8730;
const SPIDER = 5000;
const SPIDERLING = 5001;

function unit(id: number, typeId: number, name: string, ownerId: number, dead: boolean) {
  return {
    slot: id,
    id,
    name,
    short_name: name,
    type_id: typeId,
    level: 60,
    grade: 6,
    ascension: 0,
    owner_id: ownerId,
    hp: dead ? 0 : 10_000,
    damage_taken: 0,
    turn_meter: 0,
    stats: { Health: 10_000, Speed: 200 },
    base_stats: {},
    skills: [],
    status: dead ? [DEAD_FLAG] : [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

const BOARD = {
  in_battle: true,
  current_round: 1,
  current_turn: 2,
  active_hero_id: 1,
  active_hero_owner_id: 0,
  teams: [
    { index: 0, is_player: true, units: [unit(1, SENNA, "Senna Amberheart", 0, false)] },
    {
      index: 1,
      is_player: false,
      units: [
        unit(9, SPIDER, "Skavag", 1, true),
        unit(10, SPIDERLING, "Spiderling standing", 1, false),
        unit(11, SPIDERLING, "Spiderling fallen", 1, true),
      ],
    },
  ],
};

test("a dead summon leaves the board, a dead boss stays on it", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      battle_state: BOARD,
      hero_summons: { [SPIDER]: [{ typeId: SPIDERLING, slotsLimit: 4, inheritsOwnerLevel: true }] },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await expect(page.getByText("Senna Amberheart").first()).toBeVisible();

  await expect(page.getByText("Skavag").first()).toBeVisible();
  await expect(page.getByText("Spiderling standing").first()).toBeVisible();
  await expect(page.getByText("Spiderling fallen")).toHaveCount(0);
});
