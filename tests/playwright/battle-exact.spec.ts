/**
 * THE GAME'S OWN ANSWER on the battle screen.
 *
 * For the unit whose turn it is, a shadow of the fight casts each skill and
 * the enemy cards show what WILL land — one number, not a range — with the
 * cast's consequences in the hover. And Pre-play plays the moves that follow
 * into the move list, ending with the outcome. Both come from the backend;
 * the screen only has to read them.
 */
import { expect, test } from "./fixtures";
import { openPage } from "./nav";
import {
  afterCalls,
  afterCommand,
  byArg,
  mockTauri,
  readInvokeLog,
  playedAhead,
} from "./tauri-mock";
import { openPastBattles } from "./picker";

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

const ESTIMATE = (typeId: number, min: number, max: number) => ({
  skillId: typeId,
  min,
  max,
  partial: false,
  effects: [],
  bookMultiplier: 1,
  affinity: null,
  defShred: 0,
  dmgAmp: 1,
  unmodeled: [],
});

const ANSWERS = [
  {
    skillTypeId: 82501,
    skillName: "Skill 1",
    bookMultiplier: 1,
    perTarget: [
      {
        ...ESTIMATE(82501, 8375.55, 8375.55),
        exact: true,
        answer: {
          lethal: false,
          hpLeft: 1624.45,
          effects: [
            { effectTypeId: 121, name: "Decrease DEF", targetId: 5, applied: true, fail: 0 },
          ],
          totalDamage: 8375.55,
          helpers: [],
          turnMeter: 25,
          extraTurn: false,
          healed: 0,
        },
      },
    ],
  },
];

test("the acting unit's numbers on the enemy portrait are the game's own", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      battle_trials: [],
      recorder_fights: [],
      shadow_estimates: ANSWERS,
      // The formula's range, which must NOT be what the card shows here.
      damage_estimates: [
        {
          skillTypeId: 82501,
          skillName: "Skill 1",
          bookMultiplier: 1,
          perTarget: [ESTIMATE(82501, 7000, 9000)],
        },
      ],
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");

  // The opponent's portrait lists each skill with what it does: one number
  // — the exact one — and no range, the cast's consequences under it.
  await page.getByRole("img", { name: "Mo", exact: true }).hover();
  const plate = page.getByRole("tooltip");
  await expect(plate.getByText("A1 Skill 1 · 8376")).toBeVisible();
  await expect(plate.getByText(/7000–9000/)).toHaveCount(0);
  await expect(plate.getByText("Estimate", { exact: true })).toHaveCount(0);
  await expect(plate.getByText("1624 HP left.")).toBeVisible();
});

test("the numbers stay the acting champion's when another one is clicked", async ({ page }) => {
  const ours = BATTLE.teams[0];
  await mockTauri(page, {
    overrides: {
      battle_state: {
        ...BATTLE,
        teams: [
          { ...ours, units: [...ours.units, unit(2, 9100, "Kael", true, [91001])] },
          BATTLE.teams[1],
        ],
      },
      battle_trials: [],
      recorder_fights: [],
      shadow_estimates: ANSWERS,
      damage_estimates: [
        {
          skillTypeId: 82501,
          skillName: "Skill 1",
          bookMultiplier: 1,
          perTarget: [ESTIMATE(82501, 7000, 9000)],
        },
      ],
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");

  // Clicking Kael shows her sheet, but the game can only be asked for the
  // champion whose turn it is: no guess for Kael.
  await page.getByRole("img", { name: "Ka", exact: true }).click();
  await page.getByRole("img", { name: "Mo", exact: true }).hover();
  await expect(page.getByRole("tooltip").getByText("A1 Skill 1 · 8376")).toBeVisible();
  const log = await readInvokeLog(page);
  expect(
    log.some(
      (c) => c.command === "damage_estimates" && (c.args.attacker as { id: number }).id === 2,
    ),
  ).toBe(false);
});

test("pointing at one of ours asks what the skills aimed at her would do, and only those", async ({
  page,
}) => {
  const ours = BATTLE.teams[0];
  // Skill 1 is aimed at an enemy, Skill 2 at an ally.
  const kit = [
    { typeId: 82501, name: "Skill 1", cooldown: 0, form: 1, side: "enemy" },
    { typeId: 82502, name: "Skill 2", cooldown: 0, form: 1, side: "ally" },
  ];
  const heal = [
    {
      skillTypeId: 82502,
      skillName: "Skill 2",
      bookMultiplier: 1,
      perTarget: [
        {
          ...ESTIMATE(82502, 0, 0),
          exact: true,
          answer: {
            lethal: false,
            hpLeft: 9000,
            effects: [
              { effectTypeId: 41, name: "Increase ATK", targetId: 2, applied: true, fail: 0 },
            ],
            totalDamage: 0,
            helpers: [],
            turnMeter: 0,
            extraTurn: false,
            healed: 2000,
          },
        },
      ],
    },
  ];
  await mockTauri(page, {
    overrides: {
      battle_state: {
        ...BATTLE,
        teams: [
          { ...ours, units: [...ours.units, unit(2, 9100, "Kael", true, [91001])] },
          BATTLE.teams[1],
        ],
      },
      battle_trials: [],
      recorder_fights: [],
      hero_kit: byArg("typeId", { 8250: kit }),
      shadow_estimates: byArg("skillTypeIds", { 82501: ANSWERS, 82502: heal }),
      damage_estimates: [
        {
          skillTypeId: 82501,
          skillName: "Skill 1",
          bookMultiplier: 1,
          perTarget: [ESTIMATE(82501, 7000, 9000)],
        },
        {
          skillTypeId: 82502,
          skillName: "Skill 2",
          bookMultiplier: 1,
          perTarget: [ESTIMATE(82502, 0, 0)],
        },
      ],
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");

  // The enemy lists only the skill that may be aimed at her.
  await page.getByRole("img", { name: "Mo", exact: true }).hover();
  const plate = page.getByRole("tooltip");
  await expect(plate.getByText("A1 Skill 1 · 8376")).toBeVisible();
  await expect(plate.getByText(/^A2 /)).toHaveCount(0);

  // Kael is asked once the pointer rests on her: Skill 2 only.
  await page.getByRole("img", { name: "Ka", exact: true }).hover();
  await expect(plate.getByText("9000 HP left.")).toBeVisible();
  await expect(plate.getByText("Increase ATK landed ×1.")).toBeVisible();
  await expect(plate.getByText(/^A1 /)).toHaveCount(0);
  const asked = (await readInvokeLog(page)).filter(
    (c) =>
      c.command === "shadow_estimates" &&
      (c.args.targets as { id: number }[]).some((tg) => tg.id === 2),
  );
  expect(asked.map((c) => c.args.skillTypeIds)).toEqual([[82502]]);
});

test("a skill that hits every enemy is asked again aimed at the one pointed at", async ({
  page,
}) => {
  // The turn's ask casts the skill once, aimed at Mountain King; it reaches
  // Gorgorab too, but aimed there it could answer more.
  const answer = (hpLeft: number, aimed: boolean) => ({
    ...ESTIMATE(82501, 8375.55, 8375.55),
    exact: true,
    answer: {
      lethal: false,
      hpLeft,
      effects: [],
      totalDamage: 16751.1,
      helpers: [],
      turnMeter: 0,
      extraTurn: false,
      healed: 0,
      aimed,
    },
  });
  await mockTauri(page, {
    overrides: {
      battle_state: {
        ...BATTLE,
        teams: [
          BATTLE.teams[0],
          {
            ...BATTLE.teams[1],
            units: [...BATTLE.teams[1].units, unit(6, 4280, "Gorgorab", false, [42801])],
          },
        ],
      },
      battle_trials: [],
      recorder_fights: [],
      shadow_estimates: [
        {
          skillTypeId: 82501,
          skillName: "Skill 1",
          bookMultiplier: 1,
          perTarget: [answer(1624.45, true), answer(1624.45, false)],
        },
      ],
      damage_estimates: [
        {
          skillTypeId: 82501,
          skillName: "Skill 1",
          bookMultiplier: 1,
          perTarget: [ESTIMATE(82501, 7000, 9000), ESTIMATE(82501, 7000, 9000)],
        },
      ],
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");
  const askedAt = async (id: number) =>
    (await readInvokeLog(page)).filter(
      (c) =>
        c.command === "shadow_estimates" &&
        (c.args.targets as { id: number }[]).length === 1 &&
        (c.args.targets as { id: number }[])[0].id === id,
    ).length;

  // Aimed at her already: pointing at her asks nothing more.
  await page.getByRole("img", { name: "Mo", exact: true }).hover();
  await expect(page.getByRole("tooltip").getByText("A1 Skill 1 · 8376")).toBeVisible();
  await page.mouse.move(0, 0);
  // Reached from Mountain King's cast: asked again, aimed at her (once more
  // if the play-ahead took the shadow from the first ask mid-way).
  await page.getByRole("img", { name: "Go", exact: true }).hover();
  await expect.poll(() => askedAt(6)).toBeGreaterThan(0);
  expect(await askedAt(5)).toBe(0);
});

test("with the game on Auto the card keeps the formula, and the shadow is not asked", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      battle_trials: [],
      recorder_fights: [],
      battle_hud_input: { open: true, waiting: true, auto: true, turns: 1, skills: [] },
      shadow_estimates: ANSWERS,
      damage_estimates: [
        {
          skillTypeId: 82501,
          skillName: "Skill 1",
          bookMultiplier: 1,
          perTarget: [ESTIMATE(82501, 7000, 9000)],
        },
      ],
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");

  await page.getByRole("img", { name: "Mo", exact: true }).hover();
  const plate = page.getByRole("tooltip");
  await expect(plate.getByText(/^A1 Skill 1 · 7000–9000/)).toBeVisible();
  // Marked once as an estimate, with no line under the skill on how it
  // was guessed.
  await expect(plate.getByText("Estimate", { exact: true })).toBeVisible();
  const log = await readInvokeLog(page);
  expect(log.some((c) => c.command === "shadow_estimates")).toBe(false);
});

test("the moves that follow play on their own, to the battle's end", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      battle_trials: [],
      recorder_fights: [],
      shadow_estimates: ANSWERS,
      ...playedAhead({ rows: [], finished: true, won: true, turn: 14, maxTurns: 1500 }),
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");
  // Off until asked for: the press switches it on.
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();

  // Unasked: the fight left to Auto, pre-played into the list.
  await expect(page.getByLabel("If left to Auto", { exact: true })).toBeVisible();
  // A play-ahead that reached the END says who won, and when — not how
  // many moves it took — in its heading's hover, never under its last move.
  await expect(page.getByTestId("move-ending")).toHaveCount(0);
  await page.getByLabel("If left to Auto", { exact: true }).hover();
  await expect(page.getByText("Won on turn 14.")).toBeVisible();
  await expect(page.getByText(/after 0 turns/)).toHaveCount(0);
  await page.mouse.move(0, 0);
  // No count of turns, and no Try row: Pre-play
  // plays to the battle's end until pressed again.
  await expect(page.getByRole("button", { name: /\d+ turns$/ })).toHaveCount(0);
  await expect(page.getByText("Try", { exact: true })).toHaveCount(0);

  // Folded to the rail, the card still shows the moves pre-played.
  await page.getByRole("button", { name: "Shrink the turn list" }).click();
  await expect(page.getByLabel("If left to Auto", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Show the full turn list" }).click();
});

test("a play-ahead cut short still shows, with the battle's stats", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      battle_state: { ...BATTLE, active_hero_id: 5, active_hero_owner_id: 1 },
      battle_trials: [],
      recorder_fights: [],
      shadow_estimates: [],
      ...playedAhead({
        rows: [],
        finished: false,
        won: null,
        turn: 3,
        maxTurns: 1000,
        stop: "budget",
      }),
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");
  // Off until asked for: the press switches it on.
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();

  await expect(page.getByLabel("If left to Auto", { exact: true })).toBeVisible();
  // How it ended is in the play-ahead heading's hover.
  await page.locator('[role="img"]', { hasText: "——" }).first().hover();
  await expect(page.getByText("Still going after 0 turns.")).toBeVisible();
  await page.mouse.move(0, 0);

  // The stats fold: totals per champion, and what the moves ahead would add.
  await page.getByRole("button", { name: "Show the battle's stats" }).click();
  await expect(page.getByText("Total", { exact: true })).toBeVisible();
  await expect(page.getByText("Damage", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "Hide the battle's stats" }).click();
  await expect(page.getByText("Total", { exact: true })).toHaveCount(0);

  // Stopped: nothing pre-plays on its own, and the moves pre-played
  // stay; the press follows the battle again.
  await page.getByRole("button", { name: "Stop pre-playing" }).click();
  await expect(page.getByLabel("If left to Auto", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Stop pre-playing" })).toBeVisible();
  await expect(page.getByLabel("If left to Auto", { exact: true })).toBeVisible();
});

/** A move row as the recorder and the shadow both shape one. */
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

test("a move that lands as pre-played is dropped off the roll-out, not asked again", async ({
  page,
}) => {
  const said = [
    move(0, 1, 1, 82501, 1),
    move(1, 2, 1, 42701, 5),
    move(2, 3, 2, 82501, 1),
    move(3, 4, 2, 42701, 5),
  ];
  const fight = {
    index: 0,
    started_ms: 0,
    turns: 1,
    moves: 0,
    opponent: "Mountain King",
    stage_id: 0,
    result: [],
    team_id: null,
    decisions: {},
    won: null,
  };
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      battle_trials: [],
      shadow_estimates: ANSWERS,
      ...playedAhead({
        rows: said,
        finished: true,
        won: true,
        turn: 5,
        maxTurns: 1500,
        stop: "end",
      }),
      // The move list already holds the first move the roll-out will say;
      // the record admits it a few polls in — the very move the roll-out
      // said, so the answer stands with that row dropped off its front.
      recorder_fights: afterCalls(3, [fight], [{ ...fight, moves: 1 }]),
      recorder_history: [said[0]],
      recorder_timeline: [],
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");
  // Off until asked for: the press switches it on.
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  await expect(page.getByLabel("If left to Auto", { exact: true })).toBeVisible();
  // Four rows pre-played, and the ones in the next round under its heading.
  await expect(page.getByText("Round 2", { exact: true })).toBeVisible();

  // Once the record has grown by the move pre-played, the roll-out is still
  // up (three rows, the next round's heading with them) and the shadow was
  // asked exactly once.
  await expect
    .poll(
      async () => (await readInvokeLog(page)).filter((c) => c.command === "recorder_fights").length,
      { timeout: 15_000 },
    )
    .toBeGreaterThan(5);
  await expect(page.getByLabel("If left to Auto", { exact: true })).toBeVisible();
  await expect(page.getByText("Round 2", { exact: true })).toBeVisible();
  expect((await readInvokeLog(page)).filter((c) => c.command === "shadow_open")).toHaveLength(1);
});

test("a turn that lands asks the next turn's numbers before it pre-plays again", async ({
  page,
}) => {
  // The user picks the next move from the exact
  // numbers; the turns ahead can wait for them.
  const said = [move(0, 1, 1, 82501, 1), move(1, 2, 1, 42701, 5)];
  const fight = {
    index: 0,
    started_ms: 0,
    turns: 1,
    moves: 0,
    opponent: "Mountain King",
    stage_id: 0,
    result: [],
    team_id: null,
    decisions: {},
    won: null,
  };
  await mockTauri(page, {
    overrides: {
      // The board and the record move on the same poll: a move that is NOT
      // the one said lands, and it is the same champion's turn again.
      battle_state: afterCalls(3, BATTLE, { ...BATTLE, current_turn: 2 }),
      recorder_fights: afterCalls(3, [fight], [{ ...fight, moves: 1 }]),
      recorder_history: [move(0, 1, 1, 82502, 1)],
      recorder_timeline: [],
      battle_trials: [],
      damage_estimates: [],
      shadow_estimates: ANSWERS,
      ...playedAhead({ rows: said, finished: true, won: true, turn: 5, maxTurns: 1500 }),
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();

  const shadow = async () =>
    (await readInvokeLog(page))
      .map((c) => c.command)
      .filter((c) => c === "shadow_estimates" || c === "shadow_open");
  await expect
    .poll(async () => (await shadow()).filter((c) => c === "shadow_open").length, {
      timeout: 15_000,
    })
    .toBe(2);
  const calls = await shadow();
  const first = calls.indexOf("shadow_open");
  const again = calls.lastIndexOf("shadow_open");
  expect(calls.slice(first + 1, again)).toContain("shadow_estimates");
});

test("a new fight clears the moves of the one before it, reviewed row and all", async ({
  page,
}) => {
  // Clicking a move row detaches the view onto that row (`showTurn`). It used
  // to pin the FIGHT as well, and the pin outlived the fight: the next battle
  // was fought behind the finished one's move list.
  const fight = (index: number, startedMs: number, opponent: string) => ({
    index,
    started_ms: startedMs,
    turns: 1,
    moves: 1,
    opponent,
    stage_id: 0,
    result: [],
    team_id: null,
    decisions: {},
    won: null,
  });
  const first = move(0, 1, 1, 82501, 1);
  // The second fight's own first move, by the enemy — a row the first fight
  // does not have, so the list can only be showing one of the two.
  const second = move(0, 1, 1, 42701, 5);
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      battle_trials: [],
      shadow_estimates: [],
      ...playedAhead({ rows: [], finished: false, won: null, turn: 1, maxTurns: 1500 }),
      recorder_fights: afterCalls(
        4,
        [fight(0, 1, "Mountain King")],
        [fight(0, 1, "Mountain King"), fight(1, 2, "Mountain King")],
      ),
      // Keyed on the FIGHT asked for, the way the recorder itself is: each
      // fight has its own rows, so the list can only be showing one of them.
      recorder_history: byArg("fight", { "0": [first], "1": [second] }),
      recorder_timeline: [],
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");

  // A move ROW is a button, and its cells name it: the turn, the actor's face
  // (its fallback letter), the kit slot and the target's face. So "L … M" is
  // our move and "M … L" is theirs — one row apiece, and the list can only be
  // showing one fight.
  const ourMove = page.getByRole("button", { name: "1 L A1 M" });
  const theirMove = page.getByRole("button", { name: "1 M A1 L" });
  await expect(ourMove).toBeVisible();
  // Reviewing it — the gesture that used to pin the fight as well as the row.
  await ourMove.click();
  await expect(page.getByRole("button", { name: "Live" })).not.toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // The second fight appears; its own move — the enemy's, a row the first fight
  // never had — takes the card, our move goes with the fight it belonged to,
  // and the reviewed row goes with it: it named a move of that fight.
  await expect(theirMove).toBeVisible({ timeout: 15_000 });
  await expect(ourMove).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Live" })).toHaveAttribute("aria-pressed", "true");
});

test("a new fight on the index of the one that ended does not inherit its moves", async ({
  page,
}) => {
  // The recorder keeps a window of fights and drains the oldest, so the fight
  // that starts next can land on the very INDEX the one that just ended
  // held. The move list was tagged by that index: it read the old rows as
  // its own, asked only for the rows after them, and glued the new fight's
  // moves onto the old fight's list. Tagged by
  // start time, the new fight starts from nothing.
  const fight = (startedMs: number, opponent: string) => ({
    index: 0,
    started_ms: startedMs,
    turns: 2,
    moves: 2,
    opponent,
    stage_id: 0,
    result: [],
    team_id: null,
    decisions: {},
    won: null,
  });
  // The first fight: two moves of ours. The second: two of the enemy's, so
  // any row of ours on screen can only have come from the first.
  const ours = [move(0, 1, 1, 82501, 1), move(1, 2, 1, 82501, 1)];
  const theirs = [move(0, 1, 1, 42701, 5), move(1, 2, 1, 42701, 5)];
  // The recorder honours `from`: the suffix, not the whole list.
  const rowsOf = (rows: ReturnType<typeof move>[]) =>
    byArg("from", { "0": rows, "1": rows.slice(1) });
  const FLIP = 6;
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      battle_trials: [],
      shadow_estimates: [],
      ...playedAhead({ rows: [], finished: false, won: null, turn: 1, maxTurns: 1500 }),
      recorder_fights: afterCalls(FLIP, [fight(1, "Mountain King")], [fight(2, "Lady Mikage")]),
      // The rows flip with the fight list: on the poll that brings the new
      // fight up, the recorder's index 0 already answers with ITS rows.
      recorder_history: afterCommand("recorder_fights", rowsOf(ours), rowsOf(theirs), FLIP + 1),
      recorder_timeline: [],
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");

  const ourFirst = page.getByRole("button", { name: "1 L A1 M" });
  const theirSecond = page.getByRole("button", { name: "2 M A1 L" });
  await expect(ourFirst).toBeVisible();
  await expect(page.getByRole("button", { name: "2 L A1 M" })).toBeVisible();

  // The next fight is up, on the same index. Its second move is on screen,
  // and NOTHING of the first fight is: not glued in front of it, not held.
  await expect(theirSecond).toBeVisible({ timeout: 15_000 });
  await expect(page.getByRole("button", { name: "1 M A1 L" })).toBeVisible();
  await expect(ourFirst).toHaveCount(0);
  await expect(page.getByRole("button", { name: "2 L A1 M" })).toHaveCount(0);
});

test("a fight that falls out of the recorder's window drops the selection back to live", async ({
  page,
}) => {
  // The recorder keeps ten fights and DRAINS the oldest past that, which
  // shifts every index down under a selection that never moved. Pinned by
  // index, the selection came to mean a different fight — and the play-ahead
  // list of a fight nobody picked could not be got rid of.
  // Pinned by START TIME it either finds its fight or follows
  // live again.
  const fight = (index: number, startedMs: number, opponent: string) => ({
    index,
    started_ms: startedMs,
    turns: 1,
    moves: 1,
    opponent,
    stage_id: 0,
    result: [],
    team_id: null,
    decisions: {},
    won: null,
  });
  const ours = move(0, 1, 1, 82501, 1);
  const theirs = move(0, 1, 1, 42701, 5);
  await mockTauri(page, {
    overrides: {
      battle_state: { ...BATTLE, in_battle: false },
      battle_trials: [],
      shadow_estimates: [],
      ...playedAhead({ rows: [], finished: false, won: null, turn: 1, maxTurns: 1500 }),
      // The window drains: the fight at index 0 is gone, and the fight that
      // WAS index 1 is index 0 now.
      recorder_fights: afterCalls(
        6,
        [fight(0, 1, "Mountain King"), fight(1, 2, "Lady Mikage")],
        [fight(0, 2, "Lady Mikage")],
      ),
      recorder_history: byArg("fight", { "0": [ours], "1": [theirs] }),
      recorder_timeline: [],
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");

  // Pin the OLDER fight — index 0 while both are held.
  await page.getByRole("button", { name: "Older battle" }).click();
  await expect(page.getByRole("button", { name: "Live" })).not.toHaveAttribute(
    "aria-pressed",
    "true",
  );

  // It drains away. The selection does not silently become the fight that
  // inherited index 0 — it follows live again, which is the only fight left.
  await expect(page.getByRole("button", { name: "Live" })).toHaveAttribute("aria-pressed", "true", {
    timeout: 15_000,
  });
});

test("Older steps past the recorder's window onto a fight kept on disk", async ({ page }) => {
  // Memory holds the last few fights; the archive holds the rest. At the
  // oldest fight in memory, ◀ opens the newest archived fight older than it
  // — never one already held, never a newer one.
  const fight = (index: number, startedMs: number) => ({
    index,
    started_ms: startedMs,
    turns: 1,
    moves: 1,
    opponent: "Mountain King",
    stage_id: 0,
    result: [],
    team_id: null,
    decisions: {},
    won: null,
  });
  const digest = (key: string, startedMs: number) => ({ key, startedMs, turns: 1, stageId: 0 });
  await mockTauri(page, {
    overrides: {
      battle_state: { ...BATTLE, in_battle: false },
      battle_trials: [],
      recorder_fights: [fight(0, 3_000)],
      recorder_history: [],
      recorder_timeline: [],
      fight_archive_list: [digest("held", 3_000), digest("old", 2_000), digest("older", 1_000)],
      fight_archive_open: 0,
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");

  await page.getByRole("button", { name: "Older battle" }).click();
  await expect
    .poll(async () =>
      (await readInvokeLog(page))
        .filter((c) => c.command === "fight_archive_open")
        .map((c) => c.args.key),
    )
    .toEqual(["old"]);
});

test("Past battles opens any kept fight straight from a list", async ({ page }) => {
  // ◀ ▶ step one fight at a time; the list beside them jumps to the one
  // wanted.
  await mockTauri(page, {
    overrides: {
      battle_state: { ...BATTLE, in_battle: false },
      battle_trials: [],
      recorder_fights: [],
      recorder_digests: [],
      recorder_history: [],
      recorder_timeline: [],
      fight_archive_list: [archiveDigest("new", 3_000), archiveDigest("old", 1_000)],
      fight_archive_open: 0,
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");

  await page.getByRole("button", { name: "Past battles" }).click();
  await page.getByRole("menuitem").last().click();
  await expect
    .poll(async () =>
      (await readInvokeLog(page))
        .filter((c) => c.command === "fight_archive_open")
        .map((c) => c.args.key),
    )
    .toEqual(["old"]);
});

test("the blessing sits on the card, named on its own hover", async ({ page }) => {
  // Relic and blessing moved out of the portrait's hover onto the card's
  // name line, left of the sets.
  const predator = { ...unit(1, 8250, "Predator", true, [82501]), blessing_id: 1102 };
  await mockTauri(page, {
    overrides: {
      battle_state: {
        ...BATTLE,
        teams: [{ ...BATTLE.teams[0]!, units: [predator] }, BATTLE.teams[1]!],
      },
      battle_trials: [],
      recorder_fights: [],
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");

  await page.getByRole("img", { name: "Temporal Chains", exact: true }).hover();
  await expect(
    page.getByRole("tooltip").getByText("Temporal Chains", { exact: true }),
  ).toBeVisible();
});

test("a portrait's hover is her card as the fight began, her leader's aura left out", async ({
  page,
}) => {
  // The engine's turn-one sheet holds the leader's aura; the card states her
  // own: 177 SPD read, 30 of it the aura.
  const sheet = { Health: 20_000, Attack: 1_000, Defence: 1_000, Speed: 147 };
  const setup = {
    stats: { ...sheet, Speed: 177 },
    baseStats: sheet,
    pureBaseStats: sheet,
    aura: { Speed: 30 },
    relic: 0,
    blessing: 0,
    level: 60,
    grade: 6,
    blessingGrade: 0,
    empower: 0,
    granted: [],
    pieces: [],
    masteries: [],
  };
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      battle_trials: [],
      recorder_fights: [{ index: 0, key: "live", started_ms: 1, turns: 1, opponent: "" }],
      fight_archive_digest: {
        ...archiveDigest("live", 1),
        allyTypeIds: [8250],
        allyHeroIds: [0],
        allyUnitIds: [1],
        allyGear: [{}],
        allySetup: [setup],
      },
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");

  await page.getByRole("img", { name: "La", exact: true }).hover();
  const plate = page.getByRole("tooltip");
  await expect(plate.getByText("147", { exact: true })).toBeVisible();
  await expect(plate.getByText("177", { exact: true })).toHaveCount(0);
});

test("a co-op mate's champion shows the gear she fought in, not our copy's", async ({ page }) => {
  // The battle names a copy the account does not hold; an older record kept
  // our own copy's pieces for her.
  const sheet = { Health: 20_000, Attack: 1_000, Defence: 1_000, Speed: 147 };
  const piece = (slot: number) => ({ slot, set: 4, rank: 6, rarity: 5, ascend: 0 });
  const setup = {
    ...{ stats: sheet, baseStats: sheet, pureBaseStats: sheet, granted: [], masteries: [] },
    ...{ relic: 0, blessing: 0, level: 60, grade: 6, blessingGrade: 0, empower: 0 },
    pieces: [1, 2, 3, 4].map(piece),
  };
  await mockTauri(page, {
    overrides: {
      battle_state: BATTLE,
      battle_trials: [],
      recorder_fights: [{ index: 0, key: "live", started_ms: 1, turns: 1, opponent: "" }],
      fight_archive_digest: {
        ...archiveDigest("live", 1),
        allyTypeIds: [8250],
        allyHeroIds: [990_001],
        allyUnitIds: [1],
        allyGear: [{ "1": 424_242 }],
        allySetup: [setup],
      },
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");

  await page.getByRole("img", { name: "La", exact: true }).hover();
  const plate = page.getByRole("tooltip");
  await expect(plate.getByText("147", { exact: true })).toBeVisible();
  // Her four pieces of the battle: two full sets of two.
  await expect(plate.getByText(/[x×]\s?2/)).toBeVisible();
});

test("with fights kept on disk, an idle page never says nothing was recorded", async ({ page }) => {
  // Memory holds no fight after a restart, but the archive does: the line
  // read "nothing recorded yet" over a list of past battles.
  await mockTauri(page, {
    overrides: {
      battle_state: { ...BATTLE, in_battle: false },
      battle_trials: [],
      recorder_fights: [],
      recorder_digests: [],
      fight_archive_list: [archiveDigest("kept", 1_000)],
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");
  await expect(page.getByText("No battle running.", { exact: true })).toBeVisible();
  await expect(page.getByText("No battle running and nothing recorded yet.")).toHaveCount(0);
});

test("Past battles folds a run into one row, and its battles open one by one", async ({ page }) => {
  // A farm run is ONE row; hovering it opens the run's battles, and any of
  // them opens on a click.
  const run = (key: string, startedMs: number) => ({
    ...archiveDigest(key, startedMs),
    allyTypeIds: [8250],
    enemyTypeIds: [4270],
  });
  await mockTauri(page, {
    overrides: {
      battle_state: { ...BATTLE, in_battle: false },
      battle_trials: [],
      recorder_fights: [],
      recorder_digests: [],
      recorder_history: [],
      recorder_timeline: [],
      fight_archive_list: [run("c", 3_000), run("b", 2_000), run("a", 1_000)],
      fight_archive_open: 0,
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");

  await page.getByRole("button", { name: "Past battles" }).click();
  const menus = page.getByRole("menu");
  await expect(menus.first().getByRole("menuitem")).toHaveCount(1);
  await menus.first().getByRole("menuitem").hover();
  await expect(menus.last().getByRole("menuitem")).toHaveCount(3);
  await menus.last().getByRole("menuitem").nth(1).click();
  await expect
    .poll(async () =>
      (await readInvokeLog(page))
        .filter((c) => c.command === "fight_archive_open")
        .map((c) => c.args.key),
    )
    .toEqual(["b"]);
});

test("Past battles folds a farm run into one row across its champion swaps", async ({ page }) => {
  // A farm swaps champions between battles as they level, so the team fold
  // split its run into a row per swap. Every battle
  // the run played carries its id, and the history folds by that. A battle
  // no farm played keeps a row of its own, even with the same team.
  const battle = (key: string, startedMs: number, typeId: number, farmRunId?: string) => ({
    ...archiveDigest(key, startedMs),
    allyTypeIds: [typeId],
    enemyTypeIds: [4270],
    ...(farmRunId && { farmRunId }),
  });
  await mockTauri(page, {
    overrides: {
      battle_state: { ...BATTLE, in_battle: false },
      battle_trials: [],
      recorder_fights: [],
      recorder_digests: [],
      recorder_history: [],
      recorder_timeline: [],
      fight_archive_list: [
        battle("c", 4_000, 8250, "run-1"),
        battle("b", 3_000, 8251, "run-1"),
        battle("a", 2_000, 8250, "run-1"),
        battle("own", 1_000, 8250),
      ],
      fight_archive_open: 0,
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");

  await page.getByRole("button", { name: "Past battles" }).click();
  const menus = page.getByRole("menu");
  const rows = menus.first().getByRole("menuitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Farm:");
  await expect(rows.last()).not.toContainText("Farm:");
  await rows.first().hover();
  await expect(menus.last().getByRole("menuitem")).toHaveCount(3);
  await menus.last().getByRole("menuitem").nth(1).click();
  await expect
    .poll(async () =>
      (await readInvokeLog(page))
        .filter((c) => c.command === "fight_archive_open")
        .map((c) => c.args.key),
    )
    .toEqual(["b"]);
});

test("the subject dialog's Past battle tab folds a farm run like Past battles", async ({
  page,
}) => {
  // A farm run is several repeats of one battle, so
  // every list of past battles folds it into one row, champion swaps or not.
  // The champions here are on no roster, so committing a battle VIEWS it —
  // which names the battle the pick applied.
  const battle = (key: string, startedMs: number, typeId: number, farmRunId?: string) => ({
    ...archiveDigest(key, startedMs),
    allyTypeIds: [typeId],
    enemyTypeIds: [4270],
    ...(farmRunId && { farmRunId }),
  });
  await mockTauri(page, {
    overrides: {
      battle_state: { ...BATTLE, in_battle: false },
      battle_trials: [],
      recorder_fights: [],
      recorder_digests: [],
      recorder_history: [],
      recorder_timeline: [],
      fight_archive_list: [
        battle("c", 4_000, 8250, "run-1"),
        battle("b", 3_000, 8251, "run-1"),
        battle("a", 2_000, 8250, "run-1"),
        battle("own", 1_000, 8250),
      ],
      fight_archive_open: 0,
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");

  const dialog = await openPastBattles(page);
  const rows = dialog.getByRole("menuitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("Farm:");
  await expect(rows.last()).not.toContainText("Farm:");
  await rows.first().hover();
  const battles = page.getByRole("menu").last().getByRole("menuitem");
  await expect(battles).toHaveCount(3);
  await battles.nth(1).click();
  await expect
    .poll(async () =>
      (await readInvokeLog(page))
        .filter((c) => c.command === "fight_archive_open")
        .map((c) => c.args.key),
    )
    .toEqual(["b"]);
});

test("a fast wheel through a thousand past battles never crashes the list", async ({ page }) => {
  // A quick spin of a free-running wheel swapped the window's rows faster
  // than the menu's keyboard bookkeeping settled: "Maximum update depth
  // exceeded". The crash guard fails the spec on it.
  await mockTauri(page, {
    overrides: {
      battle_state: { ...BATTLE, in_battle: false },
      battle_trials: [],
      recorder_fights: [],
      recorder_digests: [],
      recorder_history: [],
      recorder_timeline: [],
      fight_archive_list: Array.from({ length: 1000 }, (_, i) => ({
        ...archiveDigest(`f${i}`, 1_000_000 - i * 60_000),
        enemyTypeIds: [5000 + i],
      })),
    },
  });
  await page.goto("/");
  await openPage(page, "Battle");
  await page.getByRole("button", { name: "Past battles" }).click();
  const first = page.getByRole("menu").getByRole("menuitem").first();
  await first.hover();
  for (let i = 0; i < 80; i++) await page.mouse.wheel(0, i < 40 ? 3000 : -3000);
  await page.waitForTimeout(500);
  await expect(page.getByRole("menu").getByRole("menuitem").first()).toBeVisible();
});
