/**
 * BEST PLAYS THE REST: in a battle played by hand —
 * any champions, no team — the brain on Turns hands every turn of ours to
 * BEST until it is clicked again. While it plays, pre-playing waits: both
 * would ask the one copy of the battle.
 */
import { expect, test } from "./fixtures";
import { afterCommand, mockTauri, readInvokeLog } from "./tauri-mock";

function unit(id: number, typeId: number, name: string, player: boolean) {
  const skill = typeId * 10 + 1;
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
    damage_taken: 0,
    turn_count: 0,
    turn_meter: 0,
    stats: { Health: 10_000, Speed: 150 },
    base_stats: {},
    skills: [
      {
        name: "Skill 1",
        type_id: skill,
        cooldown: 0,
        max_cooldown: 0,
        level: 1,
        rank: 1,
        priority: 0,
        is_starter: true,
        disabled: false,
      },
    ],
    kit_skill_ids: [skill],
    status: [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

/** The enemy is up: BEST waits for a turn of ours, so nothing is cast. */
const BATTLE = {
  in_battle: true,
  current_round: 1,
  current_turn: 2,
  active_hero_id: 5,
  active_hero_owner_id: 1,
  teams: [
    { index: 0, is_player: true, units: [unit(1, 8250, "Lady Mikage", true)] },
    { index: 1, is_player: false, units: [unit(5, 4270, "Mountain King", false)] },
  ],
};

test("the brain hands the turns to BEST and back, and pre-playing waits", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      battle_hud_input: { open: true, waiting: false, auto: false },
      battle_trials: [],
      recorder_fights: [],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();

  const start = page.getByRole("button", { name: "Let Best move play the rest", exact: true });
  await expect(start).toBeEnabled();

  // What Best move aims for is its right-click: the place's own, until picked.
  await start.click({ button: "right" });
  const menu = page.getByRole("menu");
  for (const aim of ["Follow the place", "Win fastest", "Most damage", "Most trials"])
    await expect(menu.getByRole("menuitem", { name: new RegExp(`^${aim}`) })).toBeVisible();
  // A pick also starts Best move.
  await menu.getByRole("menuitem", { name: /^Most damage/ }).click();
  await expect(menu).toBeHidden();

  const stop = page.getByRole("button", { name: "Play the turns yourself", exact: true });
  await expect(stop).toBeVisible();
  // One copy of the battle, one asker: pre-playing waits, and says why.
  await expect(page.getByRole("button", { name: "Pre-play", exact: true })).toBeDisabled();

  await stop.click();
  await expect(start).toBeEnabled();
  await expect(page.getByRole("button", { name: "Pre-play", exact: true })).toBeEnabled();

  // A plain click starts it as well.
  await start.click();
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(start).toBeEnabled();
});

/** The game pauses ITSELF near its turn cap (SSOT `battle._pauseComment`):
 *  while Best move drives, the runner presses Continue — and only on that
 *  pause, never on the player's own. */
for (const turnLimit of [true, false]) {
  test(`a ${turnLimit ? "turn-limit" : "player's own"} pause ${turnLimit ? "gets" : "never gets"} Continue`, async ({
    page,
  }) => {
    await mockTauri(page, {
      overrides: {
        battle_state: BATTLE,
        battle_hud_input: { open: true, waiting: false, auto: false, turn_limit_pause: turnLimit },
        battle_resume_turn_limit: turnLimit,
        battle_trials: [],
        recorder_fights: [],
      },
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Battle" }).click();
    await page.getByRole("button", { name: "Let Best move play the rest", exact: true }).click();
    const calls = async (command: string) =>
      (await readInvokeLog(page)).filter((c) => c.command === command).length;
    // Several polls of the paused fight, so an absence below means something.
    await expect.poll(() => calls("battle_hud_input")).toBeGreaterThan(3);
    expect((await calls("battle_resume_turn_limit")) > 0).toBe(turnLimit);
  });
}

/** Continue resumes the SAME fight: the HUD answers again a beat later, and
 *  that gap is not the fight's end — Best move keeps the turns. */
test("Best move outlasts the gap after Continue", async ({ page }) => {
  const paused = { open: true, waiting: false, auto: false, turn_limit_pause: true };
  const gap = { open: false, waiting: false, auto: false, turn_limit_pause: false };
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      battle_hud_input: afterCommand("battle_resume_turn_limit", paused, gap),
      battle_resume_turn_limit: true,
      battle_trials: [],
      recorder_fights: [],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await page.getByRole("button", { name: "Let Best move play the rest", exact: true }).click();
  const calls = async (command: string) =>
    (await readInvokeLog(page)).filter((c) => c.command === command).length;
  await expect.poll(() => calls("battle_resume_turn_limit")).toBeGreaterThan(0);
  // Several polls into the gap, so a drive still on means something.
  const at = await calls("battle_hud_input");
  await expect.poll(() => calls("battle_hud_input")).toBeGreaterThan(at + 3);
  await expect(
    page.getByRole("button", { name: "Play the turns yourself", exact: true }),
  ).toBeVisible();
});
