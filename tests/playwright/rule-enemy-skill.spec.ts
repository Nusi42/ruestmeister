/**
 * A skill condition reads the kit of the unit it is ABOUT.
 *
 * `skillReady` / `skillCooldown` are a kit SLOT ("A2"), and they used to read
 * `input.unit` — the champion taking the turn — whatever the condition's
 * subject said. So a rule written about the boss ("the Dragon's Scorch is
 * unlocked") silently answered about one of your own champions: not an error,
 * just a confidently wrong number (BACKLOG B0 c).
 *
 * The give-away is that both units have the SAME slot with DIFFERENT
 * cooldowns, so whichever unit is read decides the answer.
 */
import { expect, test } from "./fixtures";
import { openBattleGoal } from "./plan-sides";
import { distinctHeroes, mockTauri, storeWithTeams, teamOf } from "./tauri-mock";

const KAEL = 1001;
const CHIMERA = 5000;

/** A2's cooldown is the tell: the actor's is 0, the boss's is 3. */
const ACTOR_A2_COOLDOWN = 0;
const BOSS_A2_COOLDOWN = 3;

function skill(typeId: number, name: string, cooldown: number) {
  return {
    name,
    type_id: typeId,
    cooldown,
    max_cooldown: 4,
    level: 1,
    rank: 1,
    priority: 0,
    is_starter: false,
    disabled: false,
  };
}

function unit(
  id: number,
  typeId: number,
  name: string,
  ownerId: number,
  a2Cooldown: number,
  base: number,
) {
  const skills = [
    skill(base + 1, `${name} A1`, 0),
    skill(base + 2, `${name} A2`, a2Cooldown),
    skill(base + 3, `${name} A3`, 0),
  ];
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
    hp: 10_000,
    damage_taken: 0,
    turn_meter: 0.5,
    stats: { Health: 10_000 },
    base_stats: {},
    skills,
    // The kit, in order — the exact list the engine gives, so slot 1 is A2.
    kit_skill_ids: skills.map((s) => s.type_id),
    status: [] as string[],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

function snapshot() {
  return {
    in_battle: true,
    current_round: 1,
    current_turn: 1,
    active_hero_id: 1,
    active_hero_owner_id: 0,
    teams: [
      {
        is_player: true,
        units: [unit(1, KAEL, "Kael", 0, ACTOR_A2_COOLDOWN, 100_000)],
      },
      {
        is_player: false,
        units: [unit(9, CHIMERA, "Chimera", 1, BOSS_A2_COOLDOWN, 500_000)],
      },
    ],
  };
}

/** "the enemy's A2 cooldown ≥ 3" — true only if the BOSS's kit is read. */
const RULES = {
  during: [
    {
      id: "d1",
      cond: {
        t: "group",
        id: "g1",
        op: "and",
        terms: [
          {
            t: "cond",
            id: "c1",
            // `enemy` + a pick is ONE enemy unit. (`enemies` is the SIDE,
            // which resolves to no unit at all and so could never carry a kit.)
            subject: { s: "enemy" as const, pick: { p: "atLeast", n: 1 } },
            metric: { m: "skillCooldown", skill: 1 },
            cmp: "gte",
            value: { v: "lit", n: BOSS_A2_COOLDOWN },
          },
        ],
      },
      action: { a: "giveUp" },
    },
  ],
  atEnd: [],
  retry: { max: 2, then: "accept" },
};

function store() {
  return storeWithTeams(
    { t1: teamOf([70], { name: "Crew", battle: { battleGoal: RULES } }) },
    { champions: [{ id: 70, typeId: KAEL, name: "Kael" }] },
  );
}

test("an enemy's skill cooldown reads the ENEMY's kit, not the actor's", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: store(),
      battle_state: snapshot(),
      recorder_fights: [],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await openBattleGoal(page);

  // The hover shows the computed comparison. Reading the ACTOR's kit would
  // put 0 on the left (Kael's A2 is off cooldown) and the rule would be false;
  // reading the enemy's puts 3 there and it holds.
  await page
    .getByRole("group", { name: "during goal rule" })
    .getByRole("button", { name: "Metric" })
    .hover();
  await expect(page.getByText(`${BOSS_A2_COOLDOWN} ≥ ${BOSS_A2_COOLDOWN} → true`)).toBeVisible();
});
