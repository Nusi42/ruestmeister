/**
 * What the fight has COST, on the screen that watches it.
 *
 * The engine carries both numbers the whole time, but the game itself only
 * shows them once the fight is over — so the board reads them live: damage
 * dealt (the enemy side's damage TAKEN, since no unit stores a dealt figure)
 * and, in Chimera, the trial board.
 *
 * The trials are the fiddly half. The engine hands over 27 flat entries and
 * the panel groups them 3 forms x 3 trials x 3 tiers, so POSITION IS MEANING
 * and a chain shows the lowest tier it has not finished.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";

function unit(id: number, typeId: number, name: string, player: boolean, damageTaken: number) {
  return {
    slot: id,
    id,
    name,
    short_name: name,
    type_id: typeId,
    level: 60,
    grade: 6,
    ascension: 0,
    owner_id: player ? 0 : 1,
    hp: 10_000,
    damage_taken: damageTaken,
    turn_count: player ? 11 : 18,
    turn_meter: 0,
    stats: { Health: 10_000, Speed: 150 },
    base_stats: {},
    skills: [],
    status: [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

const BATTLE = {
  in_battle: true,
  current_round: 1,
  // The battle-wide tick, which is NOT the boss's own turn count — the two
  // differ by an order of magnitude in a real Chimera fight.
  current_turn: 224,
  active_hero_id: 1,
  active_hero_owner_id: 0,
  teams: [
    {
      index: 0,
      is_player: true,
      units: [unit(1, 8730, "Senna Amberheart", true, 26_515)],
    },
    { index: 1, is_player: false, units: [unit(9, 26916, "Chimera", false, 20_263_616)] },
  ],
};

test("the board shows what the fight has cost each champion, before it ends", async ({ page }) => {
  await mockTauri(page, {
    overrides: { battle_state: BATTLE, battle_trials: [], recorder_fights: [] },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();

  // The per-unit cost, on the champion's own card: what she has taken,
  // and how many turns SHE has had (11, not the battle-wide 224).
  await expect(page.getByText("Taken", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("26.5k", { exact: true })).toBeVisible();
  await expect(page.getByText("11", { exact: true })).toBeVisible();
});
