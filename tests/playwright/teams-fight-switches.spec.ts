/**
 * HOW A TEAM FIGHTS is said by whoever PLAYS it: a
 * team stores no way. The Play press names the way it plays; its caret
 * lists the ways the team's PLACE offers, each with the line that says what
 * it costs, the plan-driven ones dead without a plan. A pick sets what the
 * press plays and starts nothing; it holds for the sitting, on every page.
 */
import { expect, test, type Page } from "./fixtures";
import { heroRow, mockTauri, readInvokeLog, storeWithTeams, teamOf } from "./tauri-mock";

const SENNA = 8730;
const SENNA_ID = 70;

function store(battle: Record<string, unknown> = {}) {
  return {
    store_get: storeWithTeams(
      { t1: teamOf([SENNA_ID], { name: "Crew", battle }) },
      {
        champions: [{ id: SENNA_ID, typeId: SENNA, name: "Senna Amberheart" }],
      },
    ),
    hero_search: [heroRow(SENNA, "Senna Amberheart", "Sacred Order", "spirit", "legendary")],
  };
}

async function openPlanTab(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByRole("tab", { name: "Battle plan" }).click();
}

/** One option of the Play menu's pre-play row. */
function prePlayOption(page: Page, name: string) {
  return page
    .getByRole("group", { name: "Pre-play", exact: true })
    .getByRole("button", { name, exact: true });
}

/** A row of the Play press's caret, by its name. */
function wayRow(page: Page, name: string) {
  return page.getByRole("menuitem").filter({ has: page.getByText(name, { exact: true }) });
}

test("a clan boss team offers all four ways and pre-play; a pick sets the press, which plays it", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  // A plan, so the plan-driven ways can play.
  await mockTauri(page, { overrides: store({ plan: [{ kind: "auto", id: "p1" }] }) });
  await openPlanTab(page);

  // A team with a plan at a boss whose key is spent on every battle plays
  // by the plan, and the press says so; there is no card for the way.
  await expect(page.getByRole("button", { name: "Battle plan", exact: true })).toBeVisible();
  await expect(page.getByText("How it fights", { exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Other ways to play" }).click();
  for (const name of ["Play by hand", "Quick battle", "Auto battle", "Battle plan"])
    await expect(wayRow(page, name)).toBeVisible();
  // A menu of verbs and settings is read, never filtered,
  // however many entries its blocks add.
  await expect(page.getByPlaceholder("Filter", { exact: true })).toHaveCount(0);
  // Pre-play is no way of its own: one row of three under the ways,
  // Off at a boss that spends a key on every battle. The
  // search is dimmed while the plan's own numbers say 0 turns back.
  await expect(wayRow(page, "Battle plan, checked ahead")).toHaveCount(0);
  await expect(prePlayOption(page, "Off")).toHaveAttribute("aria-pressed", "true");
  await expect(prePlayOption(page, "On")).toBeEnabled();
  await expect(prePlayOption(page, "Find better skill casts")).toBeDisabled();
  await expect(
    page.getByText(
      "The app drives every turn by the battle plan. The goal decides what happens at the end.",
    ),
  ).toBeVisible();
  // A boss has no ladder to climb, so no climb switch is drawn for it.
  await expect(page.getByRole("switch", { name: "Auto-climb", exact: true })).toHaveCount(0);

  // A pick SETS the press: it is ticked, the press is renamed, nothing
  // starts and nothing is saved on the team.
  await wayRow(page, "Quick battle").click();
  await expect(wayRow(page, "Quick battle")).toHaveClass(/Mui-selected/);
  // A quick battle is the game's alone: pre-play is dimmed, never hidden.
  await expect(prePlayOption(page, "On")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Quick battle", exact: true })).toBeVisible();
  expect((await readInvokeLog(page)).some((c) => c.command === "test_battle")).toBe(false);
  expect((await readInvokeLog(page)).some((c) => c.command === "store_save_teams")).toBe(false);

  // The pick holds across pages: the Battle page's Run card plays it too.
  await page.getByRole("button", { name: "Battle", exact: true }).click();
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  await expect(page.getByRole("button", { name: "Quick battle", exact: true })).toBeVisible();

  // …and the press plays it.
  await page.getByTestId("play-press").click();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "test_battle"))
    .toBe(true);
  const call = (await readInvokeLog(page)).find((c) => c.command === "test_battle");
  expect(call?.args?.switches).toMatchObject({ quick: true, auto: true });
});

test("a dungeon team offers super raid, hides the climb boxes, and has no plan to drive", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: store({
      place: {
        t: "dungeon",
        region: "DragonsLair",
        difficulty: "Hard",
        stage: 20,
        stageId: 2069020,
      },
    }),
  });
  await openPlanTab(page);

  // No plan: the press plays on auto, and says so.
  await expect(page.getByRole("button", { name: "Auto battle", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Other ways to play" }).click();
  // Hidden for now; the run clears the game's box.
  await expect(page.getByRole("switch", { name: "Auto-climb", exact: true })).toHaveCount(0);
  await expect(page.getByRole("switch", { name: "Background auto-climb" })).toHaveCount(0);
  // No quick battle on a dungeon picker.
  await expect(wayRow(page, "Quick battle")).toHaveCount(0);
  await expect(wayRow(page, "Battle plan")).toHaveAttribute("aria-disabled", "true");
  // BEST brings its own one-step plan: it is live
  // without a battle plan. Pre-play is live with Auto too;
  // the search needs a plan.
  await expect(wayRow(page, "Best move")).not.toHaveAttribute("aria-disabled", "true");
  await expect(prePlayOption(page, "On")).toBeEnabled();
  await expect(prePlayOption(page, "Find better skill casts")).toBeDisabled();
  await wayRow(page, "Best move").click();
  await prePlayOption(page, "On").click();
  await expect(prePlayOption(page, "On")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  // The press keeps the battle mode's word; pre-play is its mark.
  await expect(page.getByRole("button", { name: "Best move", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Other ways to play" }).click();
  // Super raid is how the RUN is driven: a field of "This run" under the
  // ways, and flipping it starts nothing.
  await expect(page.getByText("This run", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Super raid")).not.toBeChecked();
  await page.getByLabel("Super raid").click();
  await expect(page.getByLabel("Super raid")).toBeChecked();
  expect((await readInvokeLog(page)).some((c) => c.command === "test_battle")).toBe(false);
  // BEST is played by the app, turn by turn: the game's auto box stays off.
  await prePlayOption(page, "Off").click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Best move", exact: true }).click();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "test_battle"))
    .toBe(true);
  const call = (await readInvokeLog(page)).find((c) => c.command === "test_battle");
  expect(call?.args?.switches).toMatchObject({ quick: false, auto: false });
});

test("the plan tab plays the live battle ahead by the plan, beside the tree", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  const unit = (id: number, typeId: number, name: string, player: boolean) => ({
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
        type_id: typeId * 10 + 1,
        cooldown: 0,
        max_cooldown: 0,
        level: 1,
        rank: 1,
        priority: 0,
        is_starter: true,
        disabled: false,
      },
    ],
    kit_skill_ids: [typeId * 10 + 1],
    status: [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  });
  const battle = {
    in_battle: true,
    current_round: 1,
    current_turn: 1,
    active_hero_id: 1,
    active_hero_owner_id: 0,
    teams: [
      { index: 0, is_player: true, units: [unit(1, SENNA, "Senna Amberheart", true)] },
      { index: 1, is_player: false, units: [unit(5, 4270, "Mountain King", false)] },
    ],
  };
  const row = {
    index: 0,
    exact: true,
    turn: 1,
    round: 1,
    actorTypeId: SENNA,
    actorName: "Senna Amberheart",
    actorIsPlayer: true,
    actorId: 1,
    actorOwnerId: 0,
    skillTypeId: SENNA * 10 + 1,
    actorKit: [[SENNA * 10 + 1, "Skill 1"]],
    targetName: "Mountain King",
    targetTypeId: 4270,
    skipped: false,
    deltas: [],
    credits: [],
    applied: [],
    expired: [],
    deaths: [],
  };
  const stand = {
    session: 1,
    turn: 1,
    finished: false,
    won: null,
    replayed: 0,
    maxTurns: 1500,
    trials: [],
  };
  await mockTauri(page, {
    overrides: {
      ...store({ plan: [{ kind: "auto", id: "p1" }] }),
      in_battle: true,
      battle_state: battle,
      shadow_open: { ...stand, rows: [], stop: "ours", snapshot: battle },
      shadow_advance: {
        ...stand,
        rows: [row],
        stop: "end",
        turn: 2,
        finished: true,
        won: true,
        snapshot: null,
      },
    },
  });
  await openPlanTab(page);

  // The card is the Battle page's Moves card — one component, two screens:
  // the same frame and the same name.
  await expect(page.getByRole("group", { name: "Turns", exact: true })).toBeVisible();
  await expect(page.getByText("Nothing pre-played yet.")).toBeVisible();
  await page.getByRole("button", { name: "Pre-play", exact: true }).click();

  // The heading that names the plan, the goal's word, and the row (the
  // panel's rows are not picked, so they are not buttons: the skill slot
  // is what the row shows of the move).
  await expect(page.getByLabel("By the plan", { exact: true })).toBeVisible();
  await expect(page.getByText("On course").first()).toBeVisible();
  await expect(page.getByText("A1", { exact: true }).last()).toBeVisible();
  expect((await readInvokeLog(page)).filter((c) => c.command === "shadow_close")).toHaveLength(1);
});

test("without a live battle the plan tab's play-ahead press is dead and says why", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: store({ plan: [{ kind: "auto", id: "p1" }] }) });
  await openPlanTab(page);
  await expect(page.getByRole("button", { name: "Pre-play", exact: true })).toBeDisabled();
  await expect(page.getByText("No battle in progress.")).toBeVisible();
});
