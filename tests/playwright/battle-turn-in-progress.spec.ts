/**
 * THE TURN IN PROGRESS is a row of the Turns card from the moment its actor is
 * known: the turn number and the actor's face, the skill and the result empty,
 * filled in place when the turn lands. The END row stands alone once the fight
 * is over.
 */
import { expect, test } from "./fixtures";
import { openPage } from "./nav";
import { afterCommand, mockTauri } from "./tauri-mock";
import { viewPastBattle } from "./picker";

function unit(id: number, typeId: number, name: string, player: boolean, skills: number[]) {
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
    skills: skills.map((typeId, i) => ({
      name: `Skill ${i + 1}`,
      type_id: typeId,
      cooldown: 0,
      max_cooldown: 0,
      level: 1,
      rank: 1,
      priority: 0,
      is_starter: i === 0,
      disabled: false,
    })),
    kit_skill_ids: skills,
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
  current_turn: 1,
  active_hero_id: 1,
  active_hero_owner_id: 0,
  teams: [
    { index: 0, is_player: true, units: [unit(1, 8250, "Lady Mikage", true, [82501, 82502])] },
    { index: 1, is_player: false, units: [unit(5, 4270, "Mountain King", false, [42701])] },
  ],
};

function move(index: number, turn: number, round: number, skill: number, actorId: number) {
  return {
    index,
    exact: true,
    turn,
    round,
    actorTypeId: actorId === 1 ? 8250 : 4270,
    actorName: actorId === 1 ? "Lady Mikage" : "Mountain King",
    actorIsPlayer: actorId === 1,
    actorId,
    actorOwnerId: actorId === 1 ? 0 : 1,
    skillTypeId: skill,
    actorKit: actorId === 1 ? [[82501, "Skill 1"]] : [[42701, "Slam"]],
    targetName: actorId === 1 ? "Mountain King" : "Lady Mikage",
    targetTypeId: actorId === 1 ? 4270 : 8250,
    skipped: false,
    deltas: [],
    credits: [],
    applied: [],
    expired: [],
    deaths: [],
  };
}

/** An archived fight's digest, every field the past-battle list reads. */
const archiveDigest = (key: string, startedMs: number) => ({
  key,
  startedMs,
  turns: 1,
  stageId: 0,
  engineVersion: 0,
  allies: [],
  allyTypeIds: [],
  allyHeroIds: [],
  enemies: ["Mountain King"],
  enemyTypeIds: [],
  allyUnitIds: [],
  enemyUnitIds: [],
  hasBoss: false,
  skillsCast: [],
  effectsSeen: [],
  victory: null,
  allyGear: [],
  allySetup: [],
  enemySetup: [],
});

const FIGHT = {
  index: 0,
  started_ms: 0,
  turns: 3,
  moves: 2,
  opponent: "Mountain King",
  stage_id: 0,
  result: [],
  team_id: null,
  decisions: {},
  won: null,
};

test("an enemy acting twice, then our champion's turn: three rows, the last still empty", async ({
  page,
}) => {
  const ENEMY_TWICE = [move(0, 1, 1, 42701, 5), move(1, 2, 1, 42701, 5)];
  // Her turn is on: the record holds two rows, the board is on turn 3.
  const ours = { ...BATTLE, current_turn: 3 };
  await mockTauri(page, {
    overrides: {
      battle_state: afterCommand("turn_lands", ours, {
        ...ours,
        current_turn: 4,
        active_hero_id: 5,
        active_hero_owner_id: 1,
      }),
      recorder_fights: afterCommand("turn_lands", [FIGHT], [{ ...FIGHT, moves: 3, turns: 4 }]),
      recorder_history: afterCommand("turn_lands", ENEMY_TWICE, [
        ...ENEMY_TWICE,
        move(2, 3, 1, 82501, 1),
      ]),
      recorder_timeline: [],
      battle_trials: [],
      damage_estimates: [],
      shadow_estimates: [],
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");

  const rows = page.locator("[data-move]");
  await expect(rows).toHaveCount(3);
  const mine = page.locator('[data-move="2"]');
  // The row has her turn number and her face; no skill yet.
  await expect(mine).toContainText("3");
  await expect(mine).toHaveAttribute("data-actor", "0:1");
  await expect(mine).not.toContainText("A1");
  // It is the board on screen: marked as the row shown, and a click keeps it live.
  await expect(mine).toHaveAttribute("data-current", "true");

  // The turn lands (the mock's own command stands for the game moving on): the SAME row fills in, and the enemy's next turn is the new one.
  await page.evaluate(() =>
    (
      window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string) => Promise<unknown> } }
    ).__TAURI_INTERNALS__
      .invoke("turn_lands")
      .catch(() => {}),
  );
  await expect(page.locator('[data-move="2"]')).toContainText("A1");
  // An enemy's turn in progress works the same way.
  await expect(page.locator('[data-move="3"]')).toHaveAttribute("data-actor", "1:5");
  await expect(rows).toHaveCount(4);
});

test("the turn in progress claims no other cast; a landed one that differs does", async ({
  page,
}) => {
  // The plan has decided her turn before the cast lands: the row in
  // progress has no skill yet, and once said "Another skill was cast
  // instead." on every turn of ours.
  const ENEMY = [move(0, 1, 1, 42701, 5), move(1, 2, 1, 42701, 5)];
  const ours = { ...BATTLE, current_turn: 3 };
  await mockTauri(page, {
    overrides: {
      battle_state: afterCommand("turn_lands", ours, {
        ...ours,
        current_turn: 4,
        active_hero_id: 5,
        active_hero_owner_id: 1,
      }),
      recorder_fights: afterCommand("turn_lands", [FIGHT], [{ ...FIGHT, moves: 3, turns: 4 }]),
      recorder_history: afterCommand("turn_lands", ENEMY, [...ENEMY, move(2, 3, 1, 82501, 1)]),
      recorder_decisions: {
        3: { kind: "cast", skill: "Skill 2", target: "Mountain King", fired: true },
      },
      recorder_timeline: [],
      battle_trials: [],
      damage_estimates: [],
      shadow_estimates: [],
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");
  await expect(page.locator('[data-move="2"]')).toHaveAttribute("data-actor", "0:1");
  await expect(page.getByText("Another skill was cast instead.")).toHaveCount(0);

  // She casts Skill 1, not the planned Skill 2: now the line is true.
  await page.evaluate(() =>
    (
      window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string) => Promise<unknown> } }
    ).__TAURI_INTERNALS__
      .invoke("turn_lands")
      .catch(() => {}),
  );
  await expect(page.locator('[data-move="2"]')).toContainText("A1");
  await expect(page.getByText("Another skill was cast instead.")).toHaveText(
    /Planned: .?Skill 2.? on .?Mountain King.?\./,
  );
});

test("no row is in progress once the fight is over", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      battle_state: { ...BATTLE, in_battle: false, teams: [], current_turn: 3 },
      recorder_fights: [{ ...FIGHT, started_ms: 1, won: true }],
      recorder_snapshot: BATTLE,
      recorder_board: BATTLE,
      recorder_digests: [
        { ...archiveDigest("k", Date.now()), turns: 3, enemyTypeIds: [4270], victory: true },
      ],
      recorder_history: [move(0, 1, 1, 42701, 5), move(1, 2, 1, 42701, 5)],
      recorder_timeline: [0, 1, 2].map((index) => ({
        index,
        turn: index || null,
        tick: index,
        round: 1,
        unix_ms: 1,
      })),
      battle_trials: [],
      damage_estimates: [],
      shadow_estimates: [],
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");
  await viewPastBattle(page, "Mountain King");
  await expect(page.getByTestId("move-ending")).toBeVisible();
  await expect(page.locator("[data-move]")).toHaveCount(2);
});
