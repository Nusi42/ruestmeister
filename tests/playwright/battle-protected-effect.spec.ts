/**
 * A PROTECTED buff wears the game's yellow border on the battle board, and its
 * hover says what that means: the other side cannot take it off.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";

const effect = (typeId: number, name: string, protection: unknown) => ({
  name,
  kind: null,
  icon: null,
  category: "StatusBuff",
  type_id: typeId,
  turn_left: 2,
  lifetime: 2,
  producer_id: 1,
  skill_type_id: 0,
  shield_value: null,
  ignore_def_value: null,
  counter: null,
  initial_counter: null,
  protection,
});

const unit = (id: number, player: boolean, effects: unknown[]) => ({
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
  skills: [],
  kit_skill_ids: [],
  status: [],
  effects,
  relic_type: 0,
  empower_level: 0,
  blessing_id: 0,
});

test("a protected buff wears the yellow border and says why", async ({ page }) => {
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
              unit(1, true, [
                effect(511, "Protected buff", { mode: "ProtectedFromEnemies", chance: null }),
                effect(280, "Plain buff", null),
              ]),
            ],
          },
          { index: 1, is_player: false, units: [unit(5, false, [])] },
        ],
      },
      battle_trials: [],
      recorder_fights: [],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();

  const frames = page.locator("[data-effect-frame]");
  await expect(frames).toHaveCount(2);
  const [protectedFrame, plainFrame] = [frames.nth(0), frames.nth(1)];
  const color = (l: typeof protectedFrame) =>
    l.evaluate((el) => getComputedStyle(el).borderTopColor);
  expect(await color(protectedFrame)).toBe("rgb(245, 196, 0)");
  expect(await color(plainFrame)).not.toBe("rgb(245, 196, 0)");

  await protectedFrame.hover();
  await expect(page.getByText("Protected: enemies cannot take it off")).toBeVisible();
  await page.mouse.move(0, 0);
  await plainFrame.hover();
  await expect(page.getByText("Plain buff")).toBeVisible();
  await expect(page.getByText(/^Protected:/)).toHaveCount(0);
});
