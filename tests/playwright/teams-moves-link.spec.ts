/**
 * THE MOVES CARD TALKS TO THE PLAN (Teams › Battle plan). A move of ours pre-played remembers the steps that chose it:
 * resting on its row rings them in the tree, and a click puts the tree's
 * preview on the board that move was decided on — "why did it do that?".
 * The card has no Try row here: trying a move belongs to the Battle page.
 */
import { expect, test } from "./fixtures";
import {
  ATHEL_DISTINCT,
  advancesPerCall,
  byArg,
  distinctHeroes,
  heroRow,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";

const KAEL = 1001;
const SEER = 2001;
const KAEL_ID = 60;
const SEER_ID = 62;
const SLASH = 10011; // kit rule: floor(skill/10) == floor(hero/10)
const MEND = 10012;
const BOLT = 20011;

const KIT = [
  { typeId: SLASH, name: "Slash", cooldown: 0, form: 1, side: "enemy" },
  { typeId: MEND, name: "Mend", cooldown: 4, form: 1, side: "ally" },
];
const SEER_KIT = [{ typeId: BOLT, name: "Bolt", cooldown: 0, form: 1, side: "enemy" }];

function skill(typeId: number, name: string, cooldown: number) {
  return {
    name,
    type_id: typeId,
    cooldown,
    max_cooldown: 4,
    level: 1,
    rank: 1,
    priority: 0,
    is_starter: cooldown === 0,
    disabled: false,
  };
}

function unit(
  id: number,
  typeId: number,
  name: string,
  ownerId: number,
  hp: number,
  turnMeter: number,
) {
  const skills =
    typeId === KAEL
      ? [skill(SLASH, "Slash", 0), skill(MEND, "Mend", 2)]
      : typeId === SEER
        ? [skill(BOLT, "Bolt", 0)]
        : [];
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
    hp,
    damage_taken: 0,
    turn_count: 0,
    turn_meter: turnMeter,
    stats: { Health: 10_000, Defence: 1000, Attack: 2000, Speed: 150 },
    base_stats: {},
    skills,
    kit_skill_ids: skills.map((s) => s.type_id),
    status: [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

/** A board: who acts, Kael's HP (the plan's IF reads it) and his turn meter
 *  (the rail's ring shows it). */
function board(acting: number, kaelHp: number, kaelTm: number) {
  return {
    in_battle: true,
    current_round: 1,
    current_turn: 1,
    active_hero_id: acting,
    active_hero_owner_id: acting >= 9 ? 1 : 0,
    teams: [
      {
        index: 0,
        is_player: true,
        units: [unit(1, KAEL, "Kael", 0, kaelHp, kaelTm), unit(2, SEER, "Seer", 0, 9_000, 20)],
      },
      {
        index: 1,
        is_player: false,
        units: [unit(9, 5000, "Chimera", 1, 50_000, 40), unit(10, 5010, "Imp", 1, 8_000, 10)],
      },
    ],
  };
}

/** The LIVE board: Kael healthy (the IF is false here), his meter at 30. */
const LIVE = board(1, 9_000, 30);
/** The board the shadow hands over for Kael's move pre-played: hurt (the IF
 *  is TRUE here), his meter full. */
const AHEAD_KAEL = board(1, 3_000, 100);
/** …and for Seer's: nothing in the plan names them, so the TURN step plays. */
const AHEAD_SEER = board(2, 3_000, 0);

/** IF self below half HP THEN Slash — else the game plays the turn. */
const PLAN = [
  {
    kind: "if",
    id: "i1",
    cond: {
      t: "group",
      id: "g1",
      op: "and",
      terms: [
        {
          t: "cond",
          id: "k1",
          subject: { s: "self" },
          metric: { m: "hpPct" },
          cmp: "lt",
          value: { v: "lit", n: 50 },
        },
      ],
    },
    then: [
      {
        kind: "cast",
        id: "c1",
        champ: { type_id: KAEL, name: "Kael" },
        skill: SLASH,
        target: { t: "where", side: "enemy", by: { dir: "lowest", metric: { m: "ehp" } } },
      },
    ],
    else: [],
  },
  { kind: "auto", id: "a1" },
];

function row(index: number, actor: ReturnType<typeof unit>, skillTypeId: number) {
  return {
    index,
    exact: true,
    turn: index + 1,
    round: 1,
    actorTypeId: actor.type_id,
    actorName: actor.name,
    actorIsPlayer: actor.owner_id === 0,
    actorId: actor.id,
    actorOwnerId: actor.owner_id,
    skillTypeId,
    actorKit: actor.skills.map((s) => [s.type_id, s.name]),
    targetName: actor.owner_id === 0 ? "Chimera" : "Kael",
    targetTypeId: actor.owner_id === 0 ? 5000 : KAEL,
    skipped: false,
    deltas: [],
    credits: [],
    applied: [],
    expired: [],
    deaths: [],
  };
}

const STAND = {
  session: 1,
  turn: 1,
  finished: false,
  won: null,
  replayed: 0,
  maxTurns: 1500,
  trials: [],
};
const [kael, seer] = LIVE.teams[0].units;
const chimera = LIVE.teams[1].units[0];

const BASE = {
  ...distinctHeroes(),
  hero_search: [
    heroRow(KAEL, "Kael", "Dark Elves", "magic", "rare"),
    heroRow(ATHEL_DISTINCT, "Athel", "Banner Lords", "force", "rare"),
    heroRow(SEER, "Seer", "High Elves", "spirit", "epic"),
  ],
  hero_kit: byArg("typeId", { [KAEL]: KIT, [SEER]: SEER_KIT }),
  effect_kinds: [],
  store_get: storeWithTeams(
    { t1: teamOf([KAEL_ID, SEER_ID], { name: "Crew", battle: { plan: PLAN } }) },
    { athelTypeId: ATHEL_DISTINCT, champions: [{ id: SEER_ID, typeId: SEER, name: "Seer" }] },
  ),
  in_battle: true,
  battle_state: LIVE,
  battle_trials: [],
  recorder_fights: [],
};

/** Three moves: Kael's (by the IF's THEN), the enemy's, Seer's (by TURN). */
const THREE_MOVES = {
  ...BASE,
  shadow_open: { ...STAND, rows: [], stop: "ours", snapshot: AHEAD_KAEL },
  shadow_advance: advancesPerCall([
    {
      ...STAND,
      rows: [row(0, kael, SLASH), row(1, chimera, 50001)],
      stop: "ours",
      snapshot: AHEAD_SEER,
    },
    {
      ...STAND,
      rows: [row(2, seer, BOLT)],
      stop: "end",
      turn: 3,
      finished: true,
      won: true,
      snapshot: null,
    },
  ]),
};

type P = Parameters<typeof readInvokeLog>[0];

async function openPlanTab(page: P) {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByRole("tab", { name: "Battle plan" }).click();
  await expect(page.getByText("The team's kits")).toBeVisible();
}

const card = (page: P) => page.getByRole("group", { name: "Turns", exact: true });
/** The steps ringed as "chose the move under the pointer", by their ids. */
const chosen = (page: P) =>
  page
    .locator('[data-chosen="true"]')
    .evaluateAll((els) => els.map((e) => e.getAttribute("data-skill-priority")));

async function playAhead(page: P) {
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();
  await expect(page.getByLabel("By the plan", { exact: true })).toBeVisible();
}

test("resting on a move of ours pre-played rings exactly the steps that chose it", async ({
  page,
}) => {
  await mockTauri(page, { overrides: THREE_MOVES });
  await openPlanTab(page);
  await playAhead(page);

  // Two of the three rows are ours, and only those answer the pointer.
  const ours = card(page).locator("[data-linked]");
  await expect(ours).toHaveCount(2);
  expect(await chosen(page)).toEqual([]);

  // Kael's move: the IF held on the board it was decided on (30 % HP), so
  // the IF and its THEN cast chose it — though the LIVE board, which the
  // tree previews, has the IF false.
  await ours.nth(0).hover();
  await expect.poll(() => chosen(page)).toEqual(["i1", "c1"]);

  // The enemy's move: nothing of the plan chose it.
  await card(page).getByText("2", { exact: true }).hover();
  await expect.poll(() => chosen(page)).toEqual([]);

  // Seer's: the plan names no skill of theirs, so the TURN step did.
  await ours.nth(1).hover();
  await expect.poll(() => chosen(page)).toEqual(["a1"]);

  // The keyboard reaches the same rows: one tab stop, ↓ to the next.
  await page.mouse.move(0, 0);
  await expect.poll(() => chosen(page)).toEqual([]);
  await ours.nth(0).focus();
  await expect.poll(() => chosen(page)).toEqual(["i1", "c1"]);
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => chosen(page)).toEqual(["a1"]);
});

/** The steps wearing the flash a clicked move gives them. */
async function lit(page: Parameters<typeof mockTauri>[0]) {
  return page
    .locator("[data-skill-priority]")
    .evaluateAll((els) =>
      els
        .filter((e) => e.getAnimations().length > 0)
        .map((e) => e.getAttribute("data-skill-priority")),
    );
}

test("a clicked move lights the steps that chose it for a moment, and the tree scrolls to them", async ({
  page,
}) => {
  await mockTauri(page, { overrides: THREE_MOVES });
  await openPlanTab(page);
  await playAhead(page);
  // A window too short for the plan: the Steps card scrolls, and the step
  // that acted starts out of sight.
  await page.setViewportSize({ width: 1600, height: 460 });

  const scroller = page.getByTestId("plan-skill-priorities-scroll");
  const turnSkillPriority = page.locator('[data-skill-priority="a1"]');
  const inView = async () => {
    const host = await scroller.boundingBox();
    const row = await turnSkillPriority.boundingBox();
    if (!host || !row) throw new Error("not laid out");
    return row.y >= host.y - 1 && row.y + row.height <= host.y + host.height + 1;
  };
  expect(await lit(page)).toEqual([]);
  expect(await inView()).toBe(false);

  // Seer's move: the TURN step chose it — the last of the plan.
  await card(page).locator("[data-linked]").nth(1).click();
  await expect.poll(() => lit(page)).toEqual(["a1"]);
  await expect.poll(inView).toBe(true);
  // A flash, not a state: it fades away on its own.
  await expect.poll(() => lit(page), { timeout: 5000 }).toEqual([]);

  // The same move clicked again plays it again.
  await card(page).locator("[data-linked]").nth(1).click();
  await expect.poll(() => lit(page)).toEqual(["a1"]);
});

test("a click puts the tree's preview on the board the move was decided on, and the preview tile is the way back", async ({
  page,
}) => {
  await mockTauri(page, { overrides: THREE_MOVES });
  await openPlanTab(page);
  await playAhead(page);

  const ring = page.getByRole("button", { name: "Hide Kael's skill priorities" });
  const live = page.getByRole("button", { name: "Preview the live battle", exact: true });
  // The condition's own truth dot (a fired IF's head dot only says "fires").
  const ifRow = page.getByRole("group", { name: "Condition" });
  // The LIVE board: Kael's meter at 30, and the IF false.
  await expect(ring).toHaveAttribute("data-tm", "30");
  await expect(ifRow.getByLabel("false")).toBeVisible();
  const boardTop = (await page.getByText("The team's kits").boundingBox())?.y;

  const move = card(page).locator("[data-linked]").first();
  await move.hover();
  await expect(
    page.getByText(
      "Click to see that turn's skill priority. The plan reads the pre-played battle state.",
    ),
  ).toBeVisible();
  await move.click();

  // The board pre-played: the meter full, the IF TRUE — and the badge
  // beside the tile says what is up, the tile still lit.
  await expect(ring).toHaveAttribute("data-tm", "100");
  await expect(ifRow.getByLabel("true")).toBeVisible();
  await expect(page.getByText("Turn 1, pre-played")).toBeVisible();
  await expect(live).toHaveAttribute("aria-pressed", "true");
  await expect(move).toHaveAttribute("aria-pressed", "true");
  // Nothing moved.
  expect((await page.getByText("The team's kits").boundingBox())?.y).toBe(boardTop);

  // The tile, pressed, is the way back…
  await live.click();
  await expect(ring).toHaveAttribute("data-tm", "30");
  await expect(page.getByText("Turn 1, pre-played")).toHaveCount(0);
  await expect(live).toHaveAttribute("aria-pressed", "true");
  await expect(move).toHaveAttribute("aria-pressed", "false");

  // …and so is Escape.
  await move.click();
  await expect(ring).toHaveAttribute("data-tm", "100");
  await page.keyboard.press("Escape");
  await expect(ring).toHaveAttribute("data-tm", "30");
});

test("every move of ours keeps its board, however far it is pre-played", async ({ page }) => {
  // Further than the 60 boards an older build kept, then the end.
  const FAR = 80;
  const stands = Array.from({ length: FAR }, (_, i) => ({
    ...STAND,
    rows: [row(i, kael, SLASH)],
    stop: "ours",
    snapshot: AHEAD_KAEL,
  }));
  await mockTauri(page, {
    overrides: {
      ...BASE,
      shadow_open: { ...STAND, rows: [], stop: "ours", snapshot: AHEAD_KAEL },
      shadow_advance: advancesPerCall([
        ...stands,
        { ...STAND, rows: [], stop: "end", finished: true, won: true, snapshot: null },
      ]),
    },
  });
  await openPlanTab(page);
  await playAhead(page);

  const ours = card(page).locator("[data-linked]");
  await expect(ours).toHaveCount(FAR);
  const ring = page.getByRole("button", { name: "Hide Kael's skill priorities" });

  // The last move of all shows its board, and its step is lit.
  const far = ours.last();
  await far.hover();
  await expect.poll(() => chosen(page)).toEqual(["i1", "c1"]);
  await expect(
    page.getByText(
      "Click to see that turn's skill priority. The plan reads the pre-played battle state.",
    ),
  ).toBeVisible();
  await far.click();
  await expect(ring).toHaveAttribute("data-tm", "100");
  await expect.poll(() => lit(page)).toEqual(["i1", "c1"]);
});

test("the board the goal stopped the fight on is the closing row, and a click shows it", async ({
  page,
}) => {
  // The goal gives up when Seer is up: on the board after the last move,
  // which no move of ours follows to keep.
  const seerUp = {
    t: "cond",
    id: "r1c",
    subject: { s: "self" },
    metric: { m: "acting", type_id: SEER, name: "Seer" },
    cmp: "gte",
    value: { v: "lit", n: 1 },
  };
  await mockTauri(page, {
    overrides: {
      ...BASE,
      store_get: storeWithTeams(
        {
          t1: teamOf([KAEL_ID, SEER_ID], {
            name: "Crew",
            battle: {
              plan: PLAN,
              battleGoal: {
                during: [
                  {
                    id: "r1",
                    cond: { t: "group", id: "r1g", op: "and", terms: [seerUp] },
                    action: { a: "giveUp" },
                  },
                ],
                atEnd: [],
              },
            },
          }),
        },
        { athelTypeId: ATHEL_DISTINCT, champions: [{ id: SEER_ID, typeId: SEER, name: "Seer" }] },
      ),
      shadow_open: { ...STAND, rows: [], stop: "ours", snapshot: AHEAD_KAEL },
      shadow_advance: advancesPerCall([
        {
          ...STAND,
          rows: [row(0, kael, SLASH), row(1, chimera, 50001)],
          stop: "ours",
          snapshot: AHEAD_SEER,
        },
      ]),
    },
  });
  await openPlanTab(page);
  await playAhead(page);

  const end = card(page).locator("[data-ahead-end]");
  // The words are the result screen's answer: no rule there, a battle given
  // up is a battle lost, so it would retry.
  await expect(end).toHaveText(/Given up · result screen: retry/);
  const ring = page.getByRole("button", { name: "Hide Kael's skill priorities" });
  await expect(ring).toHaveAttribute("data-tm", "30");

  // The WHOLE LINE is the row, as wide as a move's, and its hover holds
  // the whole text however far it is ellipsed.
  const widthOf = async (l: ReturnType<typeof card>) => (await l.boundingBox())?.width ?? 0;
  const moveWidth = await widthOf(card(page).locator("[data-linked]").first());
  expect(Math.abs((await widthOf(end)) - moveWidth)).toBeLessThan(2);
  await end.hover();
  await expect(
    page.getByRole("tooltip").getByText("Given up · result screen: retry", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Click to see the battle state it ended on. The goal reads it."),
  ).toBeVisible();
  await end.click();
  // Seer's board: Kael's meter spent, the badge naming where it ended.
  await expect(ring).toHaveAttribute("data-tm", "0");
  await expect(page.getByText("Turn 1, the end")).toBeVisible();
  await expect(end).toHaveAttribute("aria-pressed", "true");
  // The goal, judged on it, gives up.
  await page.getByRole("tab", { name: "Battle goal" }).click();
  await expect(page.getByTestId("battle-goal-verdict")).toContainText(
    "Given up on this turn · result screen: retry",
  );

  // A second click takes it down.
  await end.click();
  await expect(page.getByText("Turn 1, the end")).toHaveCount(0);
  await expect(end).toHaveAttribute("aria-pressed", "false");
});

test("the stats fold lists the team before any play-ahead has answered", async ({ page }) => {
  await mockTauri(page, { overrides: THREE_MOVES });
  await openPlanTab(page);

  // The live board's champions, read once: the table does not wait for an
  // answer's own board — it fills in from the first move pre-played.
  await card(page).getByRole("button", { name: "Show the battle's stats" }).click();
  await expect(card(page).getByText("Total", { exact: true })).toBeVisible();
  await expect(card(page).getByText("Kael").first()).toBeVisible();
});

test("a landed move picked puts So far on the battle up to its turn", async ({ page }) => {
  const dealt = (index: number, damage: number) => ({
    ...row(index, kael, SLASH),
    credits: [{ ownerId: 0, id: kael.id, dealt: damage, healed: 0 }],
  });
  await mockTauri(page, {
    overrides: {
      ...BASE,
      recorder_fights: [{ index: 0, started_ms: 1, turns: 2, moves: 2, opponent: "Chimera" }],
      recorder_history: [dealt(0, 1000), dealt(1, 3000)],
      recorder_board: LIVE,
    },
  });
  await openPlanTab(page);
  await card(page).getByRole("button", { name: "Show the battle's stats" }).click();
  const kaelStats = card(page).getByTestId("stats-unit").first();
  await expect(kaelStats).toContainText("4000");
  // His second turn starts with the first one's damage dealt, no more.
  await card(page).locator('[data-move="1"]').click();
  await expect(kaelStats).toContainText("1000");
});

test("the tab's Moves card has no Try row: it plays the plan ahead, nothing else", async ({
  page,
}) => {
  // Trying a move belongs to the Battle page, where the fight is on screen:
  // here the card plays the PLAN ahead, nothing else.
  await mockTauri(page, { overrides: THREE_MOVES });
  await openPlanTab(page);
  await expect(card(page).getByText("Try", { exact: true })).toHaveCount(0);
  await expect(card(page).getByRole("button", { name: "skill", exact: true })).toHaveCount(0);

  // What it pre-plays is headed as the plan's.
  await playAhead(page);
});

test("a stopped play-ahead keeps the moves it played: Stop is a pause, not a clear", async ({
  page,
}) => {
  // The stop usually lands BETWEEN two steps — the
  // shadow then answers "stopped" with nothing new, and the rows played so
  // far are the answer. (It used to answer with an error, and the ask failed
  // with an empty list.)
  await mockTauri(page, {
    overrides: {
      ...BASE,
      shadow_open: { ...STAND, rows: [], stop: "ours", snapshot: AHEAD_KAEL },
      shadow_advance: advancesPerCall([
        { ...STAND, rows: [row(0, kael, SLASH)], stop: "ours", snapshot: AHEAD_KAEL },
        { ...STAND, rows: [row(1, kael, SLASH)], stop: "ours", snapshot: AHEAD_KAEL },
        { ...STAND, rows: [], stop: "stopped", snapshot: null },
      ]),
    },
  });
  await openPlanTab(page);
  await playAhead(page);

  await expect(card(page).locator("[data-linked]")).toHaveCount(2);
  // How it ended is in the play-ahead heading's hover.
  await page.locator('[role="img"]', { hasText: "——" }).first().hover();
  await expect(page.getByText("Stopped after 2 turns.")).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(card(page).getByText("The game gave no answer.")).toHaveCount(0);
  // A pause keeps its shadow: nothing was closed.
  const calls = async (name: string) =>
    (await readInvokeLog(page)).filter((c) => c.command === name);
  expect(await calls("shadow_close")).toHaveLength(0);
});

test("Play continues a stopped play-ahead from where it stood, on the same shadow", async ({
  page,
}) => {
  // A real pause. The plan is unchanged and no move
  // landed, so the press lifts the stop on the SAME shadow (no second open),
  // and the moves it had stay in front of the ones it plays now.
  await mockTauri(page, {
    overrides: {
      ...BASE,
      shadow_open: { ...STAND, rows: [], stop: "ours", snapshot: AHEAD_KAEL },
      shadow_advance: advancesPerCall([
        { ...STAND, rows: [row(0, kael, SLASH)], stop: "ours", snapshot: AHEAD_KAEL },
        { ...STAND, rows: [], stop: "stopped", snapshot: null },
        // The continue: nothing played, where it stands.
        { ...STAND, rows: [], stop: "ours", snapshot: AHEAD_KAEL },
        { ...STAND, rows: [row(1, kael, SLASH)], stop: "end", finished: true, won: true },
      ]),
    },
  });
  await openPlanTab(page);
  await playAhead(page);
  // How it ended is in the play-ahead heading's hover.
  await page.locator('[role="img"]', { hasText: "——" }).first().hover();
  await expect(page.getByText("Stopped after 1 turn.")).toBeVisible();
  await page.mouse.move(0, 0);

  // Every-turn is on, so the slot is Stop; stopped, it offers to continue.
  await card(page).getByRole("button", { name: "Stop pre-playing" }).click();
  await card(page).getByRole("button", { name: "Continue pre-playing" }).click();
  await expect(card(page).locator("[data-linked]")).toHaveCount(2);
  const log = await readInvokeLog(page);
  expect(log.filter((c) => c.command === "shadow_open")).toHaveLength(1);
  const advances = log.filter((c) => c.command === "shadow_advance");
  expect(advances.map((c) => c.args?.resume ?? false)).toEqual([false, false, true, false]);
  // Played to its end now, so the shadow is closed; the press is on again.
  expect(log.filter((c) => c.command === "shadow_close")).toHaveLength(1);
  await expect(card(page).getByRole("button", { name: "Stop pre-playing" })).toBeVisible();
});
