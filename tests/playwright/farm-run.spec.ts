/**
 * The farm run on the mocked backend (`docs/farm-spec.md`, P4): the ticked
 * farms play top to bottom, each until its first stop rule is met; a food
 * champion at their level is swapped for the next; Stop ends the run as
 * "you"; nobody the confirm dialog did not show is fielded; a ready
 * rank-up is made between battles with the confirmed food; and no press
 * moves a control while the run plays.
 *
 * The game plays each battle on auto: the HUD comes up after each start and
 * goes again (`hudAfter`), the recorder reads a win. The roster moves as the
 * game would after a battle: `store_get` answers a later roster once the
 * run has started a battle (`afterCommand` on `test_battle`). Every id and
 * name is made up.
 */
import { AGENT_CALL_EVENT } from "../../src/appEvents";
import gameSurface from "../../src/gameSurface";
import { DAY_MS } from "../../src/timeUnits";
import { expect, test, type Locator, type Page } from "./fixtures";
import { acceptConfirm, confirmDialog, declineConfirm } from "./confirm";
import { openPage } from "./nav";
import { pageOverflow } from "./settle";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";
import {
  afterCommand,
  byArg,
  DEFAULT_RESPONSES,
  defaultConfigForTest,
  emitTauriEvent,
  fails,
  heroRow,
  hudAfter,
  levelingNow,
  mockTauri,
  readInvokeLog,
  slow,
  storeWithChampions,
} from "./tauri-mock";

/** A dungeon stage: five places, 8 energy a battle. */
const STAGE = 2199001;
const PLACE = { t: "dungeon", region: "dragon", stage: 6, stageId: STAGE };
// A base form (last digit 0): the type id says the ascension, and food is unascended.
const FOOD_TYPE = 2000;

function unit(id: number, typeId: number, ownerId: number, hp: number) {
  return {
    slot: id,
    id,
    name: "",
    short_name: "",
    type_id: typeId,
    level: 60,
    grade: 6,
    ascension: 0,
    owner_id: ownerId,
    hp,
    damage_taken: 0,
    turn_meter: 0,
    stats: { Health: 10_000 },
    base_stats: {},
    skills: [],
    status: [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

/** The fight's last board: our champion stands, the enemy is down. */
const WON_BOARD = {
  in_battle: true,
  current_round: 1,
  current_turn: 2,
  active_hero_id: 1,
  active_hero_owner_id: 0,
  teams: [
    { index: 0, is_player: true, units: [unit(1, 1001, 0, 10_000)] },
    { index: 1, is_player: false, units: [unit(9, 5000, 1, 0)] },
  ],
};

const farm = (id: string, more: Record<string, unknown>) => ({
  id,
  place: PLACE,
  team: { members: [60], fill: "none" },
  goals: [],
  stop: [{ kind: "battles", count: 1 }],
  ...more,
});

/** A roster with these ★2 Common food champions (id → level) beside the
 *  fixture's Kael (60) and Athel (61) and two more farmers (80, 81), and a
 *  ★3 copy of the food (90): the best copy, which the food rules always keep,
 *  so every ★2 copy may be food. `stamp`
 *  is the champions family's write time: a later roster carries a later one,
 *  as a stored write does, or the decode reuses the roster it read before. */
function roster(food: Record<number, number>, stamp = 1) {
  const store = storeWithChampions([
    { id: 80, typeId: 1001, name: "Farmer" },
    { id: 81, typeId: 1001, name: "Farmer" },
    { id: 90, typeId: FOOD_TYPE, name: "Food" },
    ...Object.keys(food).map((id) => ({ id: Number(id), typeId: FOOD_TYPE, name: "Food" })),
  ]);
  store.champions.champions = store.champions.champions.map((c) =>
    c.id in food
      ? { ...c, grade: 2, level: food[c.id]!, skills: [] }
      : c.id === 90
        ? { ...c, grade: 3, level: 1, skills: [] }
        : c,
  );
  return { ...store, familyMs: { ...store.familyMs, champions: stamp } };
}

const FOOD = {
  // ★2 food feeds rank-ups here; the account default makes it XP food.
  byRank: { 2: { use: "rankUp", levelTo: 10 } },
  lastCopy: ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythical"],
  // The food sits in the collection, which the account default keeps.
  never: { collection: false },
};

/** The game around a run: auto battles that are won, the stage's XP. */
function game(farm: unknown, more: Record<string, unknown> = {}) {
  return {
    battle_hud_input: hudAfter("test_battle"),
    recorder_fights: [
      { index: 0, started_ms: Date.now() - 5_000, turns: 2, opponent: "", won: true },
    ],
    recorder_snapshot: WON_BOARD,
    hero_search: [
      ...(DEFAULT_RESPONSES.hero_search as unknown[]),
      heroRow(FOOD_TYPE, "Food", "Banner Lords", "Force", "Common"),
    ],
    leveling_now: levelingNow([{ stageId: STAGE, heroXp: 800, teamSize: 5, energy: 8 }]),
    store_load_family: byArg("family", {
      foodSettings: FOOD,
      farms: { farm },
      farmRuns: {
        list: [
          {
            id: "older",
            startedMs: Date.now() - DAY_MS,
            endedMs: Date.now() - 86_000_000,
            ending: "you",
            why: null,
            farms: [],
          },
        ],
      },
    }),
    ...more,
  };
}

/** `gap`: the Settings seconds between battles; 0 here so a run is not slowed. */
async function boot(page: Page, overrides: Record<string, unknown>, gap = 0) {
  await page.setViewportSize({ width: 1600, height: 1100 });
  await mockTauri(page, {
    overrides: {
      get_config: { ...defaultConfigForTest(), battles: { gap_seconds: gap } },
      ...overrides,
    },
  });
  await page.goto("/");
  await openPage(page, "Farm");
}

async function start(page: Page) {
  await page.getByRole("button", { name: "Start farm…" }).click();
  await page.getByRole("button", { name: /^(Use them up and start|Start)$/ }).click();
  // A start opens Runs; a run that ends at once is its newest row already.
  await expect(page.getByRole("tab", { name: "Runs", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
}

/** The squads the run fielded, battle by battle: hero ids per `test_battle`. */
async function fielded(page: Page): Promise<number[][]> {
  return (await readInvokeLog(page))
    .filter((c) => c.command === "test_battle")
    .map((c) => (c.args.champs as [number, string, number | null][]).map((x) => x[2] ?? 0));
}

/** The run's record as it was saved, the newest first. */
async function savedRuns(page: Page) {
  const saves = (await readInvokeLog(page)).filter(
    (c) => c.command === "store_save_family" && c.args.family === "farmRuns",
  );
  return (
    (saves.at(-1)?.args.value as { list: Record<string, unknown>[] } | undefined)?.list ?? null
  );
}

const strip = (page: Page) => page.getByTestId("farm-status-presses");

/** Waits for the run to end: its live view on the Runs tab gives way to its
 *  record, the newest row, picked. */
async function ended(page: Page, timeout = 15_000) {
  await expect(page.getByTestId("farm-run")).toHaveCount(0, { timeout });
  await expect(page.getByTestId("farm-history-run")).toBeVisible();
}

/** The newest row of the Runs tab: the run that plays, else the last kept. */
const latest = (page: Page) => page.getByTestId("farm-history").locator(":scope > *").first();

test("the farm plays until its stop rule", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(page, game(farm("f1", { stop: [{ kind: "battles", count: 2 }] })));
  await start(page);
  // Done: the run says so where its presses stood.
  await ended(page, 45_000);
  await expect(latest(page)).toContainText("Farm done");
  // The count of battles stays once the run is over.
  await expect(page.getByTestId("farm-history-farm")).toContainText("2 battles, 2 won");
  // Two battles of the farm's team.
  expect(await fielded(page)).toEqual([[60], [60]]);
  await expect(page.getByTestId("farm-happened")).toContainText("is done. Ends after 2 battles.");
  // One record, in front of the older one.
  const runs = await savedRuns(page);
  expect(runs?.map((r) => r.id === "older")).toEqual([false, true]);
  expect(runs?.[0]).toMatchObject({ ending: "done", why: null });
  expect(
    (runs?.[0]!.farms as { battles: number; end: string }[]).map((f) => [f.battles, f.end]),
  ).toEqual([[2, "rule"]]);
  // Runs lists the runs as rows, the new one on top, picked.
  await expect(latest(page)).toContainText("Farm done");
  await page.getByRole("tab", { name: "Farm", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start farm…" })).toBeEnabled();
});

/** What the run took, in order: the item claimed, or the gems it might spend. */
const took = async (page: Page) =>
  (await readInvokeLog(page)).flatMap((c) =>
    c.command === "energy_claim"
      ? [c.args.id]
      : c.command === "energy_buy"
        ? [`gems ${String(c.args.maxGems)}`]
        : [],
  );

/** A farm of two battles with no energy held, and the Run settings card's `refill`. */
const broke = (refill: unknown, more: Record<string, unknown>) =>
  game(null, {
    store_load_family: byArg("family", {
      farms: {
        farm: farm("f1", { stop: [{ kind: "battles", count: 2 }] }),
        run: { energy: null, refill },
      },
    }),
    // The price the battle run stops on.
    place_cost: {
      charged: "start",
      first: [{ resource: "Energy", amount: 8 }],
      later: [{ resource: "Energy", amount: 8 }],
      unread: false,
      spent: [],
    },
    ...more,
  });
const INBOX = [
  { id: 1, energy: 9000, flask: false, tillMs: Date.now() + 60 * DAY_MS },
  { id: 2, energy: 130, flask: true, tillMs: Date.now() + 50 * DAY_MS },
  { id: 3, energy: 130, flask: true, tillMs: Date.now() + 40 * DAY_MS },
];

test("out of energy, the run takes one flask and plays on", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(
    page,
    broke(
      { flasks: 5, packs: true, gems: 400 },
      {
        energy_stock: INBOX,
        energy_claim: 130,
        resource_snapshot: afterCommand("energy_claim", { Energy: 3 }, { Energy: 133 }),
      },
    ),
  );
  await page.getByRole("button", { name: "Start farm…" }).click();
  // What the run will take, not what there is: one flask of the two, no pack,
  // no gems. The card behind the dialog says the same.
  await expect(page.getByTestId("farm-confirm-totals")).toHaveText("≈2≈16");
  await expect(page.getByTestId("farm-confirm-sources")).toHaveText("3+1⇒130");
  await expect(page.getByTestId("farm-bill-sources")).toHaveText("3+1⇒130");
  // A count of battles is no estimate: nothing to warn about.
  await expect(page.getByTestId("farm-confirm-uncapped")).toHaveCount(0);
  await page.getByRole("button", { name: /^(Use them up and start|Start)$/ }).click();
  await ended(page, 45_000);
  // The flask that runs out first: the pack is far more than 16 energy.
  expect(await took(page)).toEqual([3]);
  expect(await fielded(page)).toHaveLength(2);
  await expect(page.getByTestId("farm-happened")).toContainText(
    "A flask from the Inbox gave 130 energy.",
  );
  expect((await savedRuns(page))?.[0]!.farms).toMatchObject([
    { refill: { flasks: 1, packs: 0, gems: 0, energy: 130 } },
  ]);
});

test("an agent's start of a run nothing limits asks with that warning", async ({ page }) => {
  const config = defaultConfigForTest() as { agent: object };
  const ask = async (stop: unknown[], energy: number | null) => {
    await boot(
      page,
      game(null, {
        get_config: {
          ...config,
          agent: { ...config.agent, enabled: true, allow_game: true },
        },
        store_load_family: byArg("family", {
          farms: {
            farm: farm("f1", { stop }),
            run: { energy, refill: { flasks: null, packs: true, gems: null } },
          },
        }),
      }),
    );
    await emitTauriEvent(page, AGENT_CALL_EVENT, {
      id: 1,
      method: "tools/call",
      params: {
        name: "ruestmeister.call",
        arguments: { name: "farm.start", args: { confirmed: [] } },
      },
      elicit: false,
    });
    return page.getByRole("dialog");
  };
  const losses = [{ kind: "lossesInRow", count: 2 }];
  await expect(await ask(losses, null)).toContainText("Nothing limits this run.");
  // With an energy limit it is the plain question.
  const limited = await ask(losses, 80);
  await expect(limited).toContainText("Start the farm?");
  await expect(limited).not.toContainText("Nothing limits this run.");
});

test("a run nothing limits says so before it starts, and counts what it may take", async ({
  page,
}) => {
  // No stop rule ends it, no energy limit, and flasks, packs and gems all free.
  await boot(
    page,
    game(null, {
      store_load_family: byArg("family", {
        farms: {
          farm: farm("f1", { stop: [{ kind: "lossesInRow", count: 2 }] }),
          run: { energy: null, refill: { flasks: null, packs: true, gems: null } },
        },
      }),
      place_cost: {
        charged: "start",
        first: [{ resource: "Energy", amount: 8 }],
        later: [{ resource: "Energy", amount: 8 }],
        unread: false,
        spent: [],
      },
      energy_stock: INBOX,
    }),
  );
  // The card counts the Inbox too, and says the gems come after.
  // No gem limit: every gem held (the mock's 3,400) buys 85 refills of 40,
  // each a flask's 130 energy.
  await expect(page.getByTestId("farm-bill-held")).toHaveText(
    "With your energy, the Inbox and your gems:",
  );
  // Where the energy comes from, joined by "+": 120 held, 2 flasks giving
  // 260, 1 pack giving 9,000, and 3,400 gems buying 85 refills of a flask's 130.
  await expect(page.getByTestId("farm-bill-sources")).toHaveText("120+2⇒260+1⇒9,000+3,400⇒11,050");
  await page.getByRole("button", { name: "Start farm…" }).click();
  await expect(page.getByTestId("farm-confirm-unbounded")).toHaveText(
    "Nothing limits this run.\nIt uses up every flask, energy pack and gem it may, until you stop it.",
  );
  // In red, not in the sentence colour around it.
  const colour = (l: Locator) => l.evaluate((el) => getComputedStyle(el).color);
  const warning = await colour(page.getByTestId("farm-confirm-unbounded"));
  expect(warning).not.toBe(await colour(page.getByTestId("farm-confirm-energy")));
  // Nothing counts it: all it may take, as on the card.
  await expect(page.getByTestId("farm-confirm-sources")).toHaveText(
    "120+2⇒260+1⇒9,000+3,400⇒11,050",
  );
  // One click does not start it: the word has to be typed.
  await page.getByRole("button", { name: "Start", exact: true }).click();
  const ask = page.getByRole("dialog", { name: "Start without a limit?" });
  const go = ask.getByRole("button", { name: "Start", exact: true });
  await expect(go).toBeDisabled();
  await ask.getByRole("textbox").fill("no");
  await expect(go).toBeDisabled();
  // Cancel goes back to the first dialog, and nothing has started.
  await ask.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(ask).toHaveCount(0);
  expect(await fielded(page)).toHaveLength(0);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await expect(ask.getByRole("textbox")).toHaveValue("");
  await ask.getByRole("textbox").fill("yes");
  await go.click();
  await expect(page.getByRole("tab", { name: "Runs", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("gems buy energy once the Inbox has none the run may take", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const gemsOnly = { flasks: 0, packs: false, gems: 80 };
  const energy_buy = { energy: 130, gems: 40 };
  const resource_snapshot = afterCommand("energy_buy", { Energy: 3 }, { Energy: 133 });
  // Energy in the Inbox the settings do not allow stays there: gems pay.
  await boot(page, broke(gemsOnly, { energy_stock: INBOX, energy_buy, resource_snapshot }));
  await expect(page.getByTestId("farm-bill-sources")).toHaveText("3+40⇒130");
  await start(page);
  await expect(latest(page)).toContainText("Farm done", { timeout: 45_000 });
  expect(await took(page)).toEqual(["gems 80"]);
  await expect(page.getByTestId("farm-happened")).toContainText("Bought 130 energy for 40 gems.");
});

test("what the run may take is not enough: the card and the dialog say so", async ({ page }) => {
  await boot(
    page,
    broke(
      { flasks: 0, packs: false, gems: 0 },
      { energy_stock: INBOX, resource_snapshot: { Energy: 11 } },
    ),
  );
  const says = "The energy the run may take pays for ≈1 battle. Then the run ends.";
  await expect(page.getByTestId("farm-bill-short")).toHaveText(says);
  await page.getByRole("button", { name: "Start farm…" }).click();
  await expect(page.getByTestId("farm-confirm-short")).toHaveText(says);
});

test("an estimate no energy limit caps is a warning", async ({ page }) => {
  await boot(
    page,
    broke(
      { flasks: null, packs: true, gems: null },
      {
        energy_stock: INBOX,
        events_now: battleEvent(0),
        store_load_family: byArg("family", {
          farms: {
            farm: farm("f1", { stop: [{ kind: "lossesInRow", count: 2 }] }),
            run: {
              energy: null,
              refill: { flasks: null, packs: true, gems: null },
              eventGoals: [{ eventId: 9, points: 500 }],
            },
          },
        }),
      },
    ),
  );
  await page.getByRole("button", { name: "Start farm…" }).click();
  // 50 battles of 8: 120 held, both flasks, then the pack; no gems before it.
  await expect(page.getByTestId("farm-confirm-totals")).toHaveText("≈50≈400");
  await expect(page.getByTestId("farm-confirm-sources")).toHaveText("120+2⇒260+1⇒9,000");
  await expect(page.getByTestId("farm-confirm-uncapped")).toBeVisible();
  await expect(page.getByTestId("farm-confirm-unbounded")).toHaveCount(0);
});

test("a refused claim is tried once, then the run ends", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(
    page,
    broke(
      { flasks: 5, packs: false, gems: 0 },
      {
        energy_stock: INBOX,
        energy_claim: { __mockError: JSON.stringify({ key: "backend.energyItemGone" }) },
        resource_snapshot: { Energy: 3 },
      },
    ),
  );
  await start(page);
  await expect(latest(page)).toContainText("Limit reached", { timeout: 45_000 });
  expect(await took(page)).toHaveLength(1);
  await expect(page.getByTestId("farm-happened")).toContainText("The run takes no more energy");
  // What ran short, in the battle run's own words.
  await expect(page.getByTestId("farm-happened")).toContainText(
    /The next battle did not start: .*Stopped: 3 of \d+/,
  );
});

test("a Super Raid farm ticks the box and counts what each battle ran at", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const fight = (multiplier: number) => [
    { index: 0, started_ms: Date.now() - 5_000, turns: 2, opponent: "", won: true, multiplier },
  ];
  await boot(
    page,
    game(farm("f1", { superRaid: true, stop: [{ kind: "battles", count: 2 }] }), {
      // The stage is not won yet: the game fights the first battle at x1.
      // The second, entered from the team selection again, runs at x2.
      recorder_fights: afterCommand("test_battle", fight(1), fight(2), 2),
    }),
  );
  await start(page);
  await ended(page, 45_000);
  const starts = (await readInvokeLog(page)).filter((c) => c.command === "test_battle");
  expect(starts.map((c) => (c.args.switches as { superRaid: boolean }).superRaid)).toEqual([
    true,
    true,
  ]);
  // Back to the team selection for the box, not "fight again".
  expect((await readInvokeLog(page)).filter((c) => c.command === "restart_place")).toEqual([]);
  // 8 energy, then 16.
  expect((await savedRuns(page))?.[0]!.farms).toMatchObject([{ battles: 2, energy: 24 }]);
});

test("a farm plays Best move when it says so, and Auto otherwise", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(page, game(farm("f1", { way: "best" })));
  await start(page);
  await ended(page, 45_000);
  // Best move drives the battle itself: the game's auto box stays unticked.
  const starts = (await readInvokeLog(page)).filter((c) => c.command === "test_battle");
  expect(starts.map((c) => (c.args.switches as { auto: boolean }).auto)).toEqual([false]);
});

test("a farm with pre-play on starts the game's Auto off, for the verdict first", async ({
  page,
}) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(page, game(farm("f1", { prePlay: "on" })));
  await start(page);
  // Pre-play with Auto: the app turns Auto on only
  // after the verdict, so the battle starts with the box unticked.
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "test_battle"))
    .toBe(true);
  const first = (await readInvokeLog(page)).find((c) => c.command === "test_battle");
  expect((first!.args.switches as { auto: boolean }).auto).toBe(false);
});

test("the game's saved team on the picker goes back on before every start", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // Opening the stage again shows the team last played there: the saved team
  // picked on the picker, read at the start, is selected again each time.
  await boot(
    page,
    game(farm("f1", { stop: [{ kind: "battles", count: 2 }] }), { picker_presets: [7] }),
  );
  await start(page);
  await ended(page, 45_000);
  const log = (await readInvokeLog(page)).map((c) => c.command);
  const picks = (await readInvokeLog(page)).filter((c) => c.command === "picker_select_presets");
  expect(picks.map((c) => c.args.ids)).toEqual([[7], [7]]);
  // Each one just before its start.
  for (const at of log.flatMap((c, i) => (c === "test_battle" ? [i] : [])))
    expect(log.slice(0, at).lastIndexOf("picker_select_presets")).toBeGreaterThan(
      log.slice(0, at).lastIndexOf("open_place"),
    );
});

test("a run takes the Settings seconds from one battle's start to the next", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(page, game(farm("f1", { stop: [{ kind: "battles", count: 2 }] })), 3);
  const began = Date.now();
  await start(page);
  await ended(page, 45_000);
  // Two battles: the second starts 3 seconds after the first did.
  expect(Date.now() - began).toBeGreaterThanOrEqual(2_800);
});

test("a Super Raid farm plays a normal battle where one is enough", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const fight = (multiplier: number) => [
    { index: 0, started_ms: Date.now() - 5_000, turns: 2, opponent: "", won: true, multiplier },
  ];
  const held = (silver: number) => ({ Silver: silver, Energy: 120 });
  await boot(
    page,
    game(
      farm("f1", {
        superRaid: true,
        // A battle count beside the goal does not hold on to Super Raids.
        stop: [
          { kind: "battles", count: 9 },
          { kind: "silverGained", count: 100_000 },
        ],
      }),
      {
        recorder_fights: afterCommand("test_battle", fight(2), fight(1), 2),
        // 80,000 from the Super Raid: the last 20,000 take one normal battle.
        resource_snapshot: afterCommand(
          "test_battle",
          held(1_000_000),
          afterCommand("test_battle", held(1_080_000), held(1_120_000), 2),
        ),
      },
    ),
  );
  await start(page);
  await ended(page, 45_000);
  const starts = (await readInvokeLog(page)).filter((c) => c.command === "test_battle");
  expect(starts.map((c) => (c.args.switches as { superRaid: boolean }).superRaid)).toEqual([
    true,
    false,
  ]);
  // 16 energy, then 8.
  expect((await savedRuns(page))?.[0]!.farms).toMatchObject([{ battles: 2, energy: 24 }]);
});

test("the silver rule counts from the silver held at the farm's start", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // 50,000 silver after the first battle: the rule's 40,000 is met then.
  const held = (silver: number) => ({ Silver: silver, Energy: 120 });
  await boot(
    page,
    game(farm("f1", { stop: [{ kind: "silverGained", count: 40_000 }] }), {
      resource_snapshot: afterCommand("test_battle", held(1_000_000), held(1_050_000)),
    }),
  );
  await start(page);
  await ended(page, 45_000);
  expect(await fielded(page)).toEqual([[60]]);
  await expect(page.getByTestId("farm-happened")).toContainText(
    "Ends once it has gained 40,000 silver.",
  );
});

test("a run that plays shows its silver once the battles brought some", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const held = (silver: number) => ({ Silver: silver, Energy: 120 });
  await boot(
    page,
    game(farm("f1", { stop: [{ kind: "battles", count: 50 }] }), {
      resource_snapshot: afterCommand("test_battle", held(1_000_000), held(1_050_000)),
    }),
  );
  await start(page);
  const silver = page.getByTestId("farm-history-silver");
  // No silver yet: no heading, no empty list.
  await expect(page.getByText("Dropped", { exact: true })).toBeVisible();
  await expect(silver).toHaveCount(0);
  // The dungeon's own silver, read between battles while the run plays.
  await expect(silver).toContainText("Battles and all else+50,000", { timeout: 20_000 });
  await strip(page).getByRole("button", { name: "Stop" }).click();
  await ended(page, 30_000);
});

test("the potion rule waits for every potion's number", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // Void Keep stage 4, the slots left empty. The default "nobody left to
  // level" must not end a farm that levels nobody.
  await boot(
    page,
    game(
      farm("f1", {
        place: { t: "dungeon", region: "voidKeep", stage: 4, stageId: 2019004 },
        stop: [
          { kind: "allMaxLevel" },
          { kind: "potionsGained", counts: { Orb_VoidLow: 3, Orb_VoidMid: 1 } },
        ],
      }),
      {
        // None held of the greater one: the game does not list it.
        resource_ids: afterCommand(
          "test_battle",
          { Orb_VoidLow: 40 },
          { Orb_VoidLow: 43, Orb_VoidMid: 1 },
        ),
      },
    ),
  );
  await start(page);
  await ended(page, 45_000);
  expect(await fielded(page)).toEqual([[60]]);
  await expect(page.getByTestId("farm-happened")).toContainText(
    "Ends once it has gained its drops.",
  );
});

test("with Nobody left to level off, the champions who stay play on alone", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // Food slots, but no goal and no food to level. A battle count ends it.
  await boot(
    page,
    game(
      farm("f1", {
        team: { members: [60], fill: "food" },
        stop: [{ kind: "battles", count: 1 }],
      }),
    ),
  );
  await start(page);
  await ended(page, 45_000);
  expect(await fielded(page)).toEqual([[60]]);
});

test("with Nobody left to level on, a farm that levels nobody plays no battle", async ({
  page,
}) => {
  await boot(
    page,
    game(
      farm("f1", {
        team: { members: [60], fill: "food" },
        stop: [{ kind: "allMaxLevel" }, { kind: "battles", count: 1 }],
      }),
    ),
  );
  await start(page);
  await ended(page);
  expect(await fielded(page)).toEqual([]);
});

test("a Sand Devil farm ends once it has its oils and Chaos Dust", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(
    page,
    game(
      farm("f1", {
        place: { t: "dungeon", region: "sandDevil", stage: 25, stageId: 2169025 },
        stop: [{ kind: "potionsGained", counts: { Orb_ArtifactHigh: 4, [CHAOS_DUST]: 1 } }],
      }),
      {
        resource_ids: afterCommand("test_battle", {}, { Orb_ArtifactHigh: 4 }),
        // An item, held apart from the resources.
        held_items: afterCommand("test_battle", { [CHAOS_DUST]: 7 }, { [CHAOS_DUST]: 8 }),
      },
    ),
  );
  await start(page);
  await ended(page, 45_000);
  expect(await fielded(page)).toEqual([[60]]);
  await expect(page.getByTestId("farm-happened")).toContainText(
    "Ends once it has gained its drops.",
  );
});

test("a masteries farm fields who lacks masteries, until nobody does", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  /** The roster with this many masteries learned per champion, else all 15. */
  const learned = (some: Record<number, number>, stamp: number) => {
    const store = roster({}, stamp);
    store.champions.champions = store.champions.champions.map((c) => ({
      ...c,
      masteries: Array.from({ length: some[c.id] ?? 15 }, (_, i) => 500_111 + i),
    }));
    return store;
  };
  await boot(
    page,
    game(
      farm("f1", {
        place: { t: "dungeon", region: "minotaur", stage: 15, stageId: STAGE },
        team: { members: [60], fill: "masteries" },
        // A new farm's own rules: the first one must not end it at once.
        stop: [{ kind: "allMaxLevel" }, { kind: "lossesInRow", count: 2 }],
      }),
      {
        // Athel and a farmer lack some; after the first battle nobody does.
        store_get: afterCommand("test_battle", learned({ 61: 3, 80: 9 }, 1), learned({}, 2)),
      },
    ),
  );
  await start(page);
  await ended(page, 45_000);
  // The farmer, then the most masteries first; one battle, then the rule.
  expect(await fielded(page)).toEqual([[60, 80, 61]]);
  await expect(page.getByTestId("farm-happened")).toContainText(
    "Ends when nobody needs levels or masteries",
  );
});

test("a food champion at their level makes way for the next, and only the confirmed play", async ({
  page,
}) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // Four farmers leave one place for food. 70 and 75 need levels; after
  // the first battle 70 is at 10 and a new food champion, 72, turns up —
  // one the confirm dialog never showed. After the second, 75 is at 10 too.
  await boot(
    page,
    game(
      farm("f1", {
        team: { members: [60, 61, 80, 81], fill: "food" },
        stop: [{ kind: "allMaxLevel" }],
      }),
      {
        store_get: afterCommand(
          "test_battle",
          roster({ 70: 1, 75: 1 }),
          afterCommand(
            "test_battle",
            roster({ 70: 10, 72: 1, 75: 1 }, 2),
            roster({ 70: 10, 72: 1, 75: 10 }, 3),
            2,
          ),
        ),
      },
    ),
  );
  await start(page);
  await ended(page, 45_000);
  const squads = await fielded(page);
  expect(squads).toEqual([
    [60, 61, 80, 81, 70],
    [60, 61, 80, 81, 75],
  ]);
  // 72 was never fielded: the confirm dialog did not show them.
  expect(squads.flat()).not.toContain(72);
  await expect(page.getByTestId("farm-happened")).toContainText("Team change:");
  await expect(latest(page)).toContainText("Farm done");
});

test("with New champions may become food on, a champion that dropped is used up", async ({
  page,
}) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // As above, 72 turns up after the first battle; this time the tick is on.
  const f = farm("f1", {
    team: { members: [60, 61, 80, 81], fill: "food" },
    stop: [{ kind: "allMaxLevel" }],
  });
  await boot(
    page,
    game(f, {
      store_get: afterCommand(
        "test_battle",
        roster({ 70: 1, 75: 1 }),
        afterCommand(
          "test_battle",
          roster({ 70: 10, 72: 1, 75: 1 }, 2),
          roster({ 70: 10, 72: 10, 75: 10 }, 3),
          2,
        ),
      ),
      store_load_family: byArg("family", {
        foodSettings: FOOD,
        farms: { farm: f, run: { newFood: true } },
      }),
    }),
  );
  await page.getByRole("button", { name: "Start farm…" }).click();
  await expect(page.getByTestId("farm-confirm-count")).toContainText(
    "New champions too, if the food filters allow them",
  );
  await page.getByRole("button", { name: /^(Use them up and start|Start)$/ }).click();
  await ended(page, 45_000);
  expect((await fielded(page)).flat()).toContain(72);
});

test("with Cheaper stage when it does the same on, the last battle plays a lower stage", async ({
  page,
}) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // Spider's Den Hard 3, four farmers and one place for food. 70 needs
  // 1,800 XP to their level 10: Normal 20 gives 2,000 a champion for 12
  // energy, Normal 10 only 1,000. The run plays Normal 20 instead of 16
  // energy at Hard 3, and the farm is done after it.
  const f = farm("f1", {
    place: { t: "dungeon", region: "spider", difficulty: "Hard", stage: 3, stageId: 2092003 },
    team: { members: [60, 61, 80, 81], fill: "food" },
    stop: [{ kind: "allMaxLevel" }],
  });
  await boot(
    page,
    game(f, {
      leveling_now: levelingNow([
        { stageId: 2092003, heroXp: 20_000, teamSize: 5, energy: 16 },
        { stageId: 2099020, heroXp: 10_000, teamSize: 5, energy: 12 },
        { stageId: 2099010, heroXp: 5_000, teamSize: 5, energy: 8 },
      ]),
      store_get: afterCommand("test_battle", roster({ 70: 9 }), roster({ 70: 10 }, 2)),
      store_load_family: byArg("family", {
        foodSettings: FOOD,
        farms: { farm: f, run: { stepDown: true } },
      }),
    }),
  );
  await start(page);
  await ended(page, 45_000);
  expect(await fielded(page)).toEqual([[60, 61, 80, 81, 70]]);
  await expect(page.getByTestId("farm-happened")).toContainText(
    "The battles play at Spider's Den · Stage 20 · Normal now.",
  );
  // Paid at the lower stage's price.
  expect((await savedRuns(page))?.[0]!.farms).toMatchObject([{ battles: 1, energy: 12 }]);
  // Off, the same farm plays its own stage.
  await boot(
    page,
    game(f, {
      leveling_now: levelingNow([
        { stageId: 2092003, heroXp: 20_000, teamSize: 5, energy: 16 },
        { stageId: 2099020, heroXp: 10_000, teamSize: 5, energy: 12 },
      ]),
      store_get: afterCommand("test_battle", roster({ 70: 9 }), roster({ 70: 10 }, 2)),
      store_load_family: byArg("family", {
        foodSettings: FOOD,
        farms: { farm: f, run: { stepDown: false } },
      }),
    }),
  );
  await start(page);
  await ended(page, 45_000);
  await expect(page.getByTestId("farm-happened")).not.toContainText("The battles play at");
  expect((await savedRuns(page))?.[0]!.farms).toMatchObject([{ battles: 1, energy: 16 }]);
});

test("a ready rank-up is made between battles with confirmed food", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // 70 is a ★2 at the top level, 71 and 72 are ★2 food at their level: a
  // ★3 to make before any battle.
  await boot(
    page,
    game(
      farm("f1", {
        team: { members: [60], fill: "food" },
        goals: [{ kind: "champion", heroId: 70, grade: 3, level: 1 }],
        stop: [{ kind: "goalsMet" }],
      }),
      {
        // The game took it: 70 at ★3, the food gone.
        store_get: afterCommand(
          "champion_rank_up",
          roster({ 70: 20, 71: 10, 72: 10 }),
          (() => {
            const after = roster({ 70: 20 }, 2);
            after.champions.champions = after.champions.champions.map((c) =>
              c.id === 70 ? { ...c, grade: 3, level: 1 } : c,
            );
            return after;
          })(),
        ),
        champions_refresh: true,
      },
    ),
  );
  await start(page);
  await expect(page.getByTestId("farm-happened")).toContainText("ranked up to ★3", {
    timeout: 45_000,
  });
  // The line shows her face, wearing the new rank's stars.
  const ranked = page
    .getByTestId("farm-happened")
    .locator(":scope > *", { hasText: "ranked up to ★3" });
  await expect(ranked.locator("svg")).toHaveCount(3);
  const asks = (await readInvokeLog(page)).filter((c) => c.command === "champion_rank_up");
  expect(asks[0]?.args.job).toEqual({ heroId: 70, toGrade: 3, materials: [71, 72], chickens: 0 });
  expect(asks[0]?.args.allowed).toEqual(expect.arrayContaining([71, 72]));
});

test("Food for goals fields only the food a goal's rank-up eats", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // 70 is a ★2 at the top level, her goal ★3. Her rank-up eats two ★2: 72
  // at 10 and 71 at 5, the cheapest to level. 75 (level 1) is food too, but
  // no goal needs her: Food would level her, Food for goals never fields her.
  // One battle takes 71 to 10, then the rank-up is made and the goal is met.
  const after = roster({ 70: 20, 75: 1 }, 3);
  after.champions.champions = after.champions.champions.map((c) =>
    c.id === 70 ? { ...c, grade: 3, level: 1 } : c,
  );
  await boot(
    page,
    game(
      farm("f1", {
        team: { members: [60, 61, 80, 81], fill: "goalFood" },
        goals: [{ kind: "champion", heroId: 70, grade: 3, level: 1 }],
        stop: [{ kind: "goalsMet" }],
      }),
      {
        leveling_now: {
          ...levelingNow([{ stageId: STAGE, heroXp: 40_000, teamSize: 5, energy: 8 }]),
          brews: { Magic: 0, Force: 0, Spirit: 0, Void: 0 },
        },
        store_get: afterCommand(
          "test_battle",
          roster({ 70: 20, 71: 5, 72: 10, 75: 1 }),
          afterCommand("champion_rank_up", roster({ 70: 20, 71: 10, 72: 10, 75: 1 }, 2), after),
        ),
        champions_refresh: true,
      },
    ),
  );
  // The card counts that one battle and lists only the two eaten.
  await expect(page.getByTestId("farm-totals")).toHaveText(/^18/);
  await expect(page.getByTestId("farm-used-up-count")).toHaveText("2 champions");
  await start(page);
  await ended(page, 45_000);
  expect(await fielded(page)).toEqual([[60, 61, 80, 81, 71]]);
  const asks = (await readInvokeLog(page)).filter((c) => c.command === "champion_rank_up");
  // Made once 71 reached 10: both at 10, the plan then lists them in roster order.
  expect(asks[0]?.args.job).toEqual({ heroId: 70, toGrade: 3, materials: [71, 72], chickens: 0 });
  await expect(latest(page)).toContainText("Farm done");
});

/** 70, a ★2 at the top level, whose goal asks for ascension 1; one step of
 *  her type costs three made-up potions, of which `held` are held. */
function ascending(held: number, stop: unknown[], fill = "food") {
  const f = farm("f1", {
    team: { members: [60], fill },
    goals: [{ kind: "champion", heroId: 70, grade: 2, level: 20, ascension: 1 }],
    stop,
  });
  return game(f, {
    store_get: afterCommand(
      "champion_ascend",
      roster({ 70: 20 }),
      (() => {
        const after = roster({ 70: 20 }, 2);
        after.champions.champions = after.champions.champions.map((c) =>
          c.id === 70 ? { ...c, typeId: FOOD_TYPE + 1 } : c,
        );
        return after;
      })(),
    ),
    champions_refresh: true,
    ascend_costs: { [FOOD_TYPE]: [{ Orb_ForceLow: 3 }, { Orb_ForceLow: 5 }] },
    resource_ids: { Orb_ForceLow: held },
  });
}

test("a goal's ascension is made once the rank allows it", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(page, ascending(5, [{ kind: "goalsMet" }]));
  await start(page);
  await expect(page.getByTestId("farm-happened")).toContainText("ascended to ascension 1", {
    timeout: 45_000,
  });
  await ended(page, 45_000);
  const asks = (await readInvokeLog(page)).filter((c) => c.command === "champion_ascend");
  expect(asks.map((c) => c.args.job)).toEqual([{ heroId: 70, to: 1 }]);
});

test("short of potions, the ascension waits and says why", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(page, ascending(1, [{ kind: "goalsMet" }, { kind: "battles", count: 1 }]));
  await start(page);
  await ended(page, 45_000);
  await expect(page.getByTestId("farm-happened")).toContainText(
    "is ready for ascension 1 but did not ascend: The account holds too few potions for this ascension",
  );
  expect((await readInvokeLog(page)).filter((c) => c.command === "champion_ascend")).toEqual([]);
});

test("a ready ascension is made before Nobody left to level ends the farm", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // Her level is reached and nobody else levels: only the ascension is left.
  await boot(page, ascending(5, [{ kind: "allMaxLevel" }, { kind: "battles", count: 3 }], "none"));
  await start(page);
  await ended(page, 45_000);
  const asks = (await readInvokeLog(page)).filter((c) => c.command === "champion_ascend");
  expect(asks.map((c) => c.args.job)).toEqual([{ heroId: 70, to: 1 }]);
  expect(await fielded(page)).toEqual([]);
  expect((await savedRuns(page))?.[0]).toMatchObject({
    farms: [{ end: "rule", rule: { kind: "allMaxLevel" } }],
  });
});

test("short of potions, an ascension does not keep the farm waiting", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // Only "All leveling goals met", which the ascension never meets: the farm
  // ends short, as for a rank-up short of food.
  await boot(page, ascending(1, [{ kind: "goalsMet" }], "none"));
  await start(page);
  await ended(page, 45_000);
  expect((await readInvokeLog(page)).filter((c) => c.command === "champion_ascend")).toEqual([]);
  expect(await fielded(page)).toEqual([]);
  expect((await savedRuns(page))?.[0]).toMatchObject({
    farms: [{ end: "short", short: "ascendWaiting" }],
  });
});

test("a full team uses up no food, though a rank-up is ready", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // Two ★2 at the top level and food beside them: with a free slot, a rank-up.
  const f = farm("f1", {
    team: { members: [60, 61, 80, 81, 90], fill: "food" },
    stop: [{ kind: "allMaxLevel" }, { kind: "battles", count: 1 }],
  });
  await boot(
    page,
    game(f, {
      store_get: roster({ 70: 20, 71: 20, 72: 20, 73: 20 }),
      store_load_family: byArg("family", {
        foodSettings: {
          byRank: { 2: { use: "rankUp", levelTo: 20, rankUp: true, keep: 0 } },
          never: { collection: false },
        },
        farms: { farm: f },
      }),
    }),
  );
  await start(page);
  await ended(page, 45_000);
  // It plays, and nobody is ranked up or fed.
  expect(await fielded(page)).toEqual([[60, 61, 80, 81, 90]]);
  const used = (await readInvokeLog(page)).filter((c) =>
    ["champion_rank_up", "champion_feed"].includes(c.command),
  );
  expect(used).toEqual([]);
});

test("Brews on: the brews go before the first battle", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // 70 is a ★2 Force goal at level 1: two Force brews of five fit before
  // the rank's top level (made-up tables: 38,000 XP, 18,750 a brew).
  const f = farm("f1", {
    team: { members: [60], fill: "food" },
    goals: [{ kind: "champion", heroId: 70, grade: 2, level: 20 }],
  });
  await boot(
    page,
    game(f, {
      store_get: roster({ 70: 1 }),
      champions_refresh: true,
      leveling_now: {
        ...levelingNow([{ stageId: STAGE, heroXp: 800, teamSize: 5, energy: 8 }]),
        brews: { Magic: 0, Force: 5, Spirit: 0, Void: 0 },
      },
      store_load_family: byArg("family", {
        foodSettings: {
          lastCopy: ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythical"],
          // The food sits in the collection, which the account default keeps.
          never: { collection: false },
          brews: { keep: { Magic: 0, Force: 0, Spirit: 0, Void: 0 }, barrels: 0 },
        },
        farms: { farm: f, run: { brews: { use: "any" } } },
      }),
    }),
  );
  await page.getByRole("button", { name: "Start farm…" }).click();
  await expect(page.getByTestId("farm-confirm-brew")).toHaveText(/^Food\sI+× 2$/);
  await expect(
    page.getByTestId("farm-confirm-brew").locator("[data-item=HeroLevelUpItemForce]"),
  ).toBeVisible();
  await page.getByRole("button", { name: /^(Use them up and start|Start)$/ }).click();
  await expect(page.getByTestId("farm-happened")).toContainText(
    /[AP]MFood\sI+ used 2 Force brews\./,
    {
      timeout: 45_000,
    },
  );
  const log = await readInvokeLog(page);
  const brewAt = log.findIndex((c) => c.command === "champion_brew");
  expect(log[brewAt]?.args.job).toEqual({ heroId: 70, affinity: "Force", count: 2 });
  const battleAt = log.findIndex((c) => c.command === "test_battle");
  expect(battleAt === -1 || brewAt < battleAt).toBe(true);
});

/** The game's tables with `force` Force brews held. */
const forceHeld = (force: number) => ({
  ...levelingNow([{ stageId: STAGE, heroXp: 800, teamSize: 5, energy: 8 }]),
  brews: { Magic: 0, Force: force, Spirit: 0, Void: 0 },
});

/** The ★2 Force goal 70 at level 1 on a food farm with brews on; the
 *  game answers `leveling_now` with `leveling`, and `stop` ends the farm. */
function brewing(leveling: unknown, stop: unknown[]) {
  const f = farm("f1", {
    team: { members: [60], fill: "food" },
    goals: [{ kind: "champion", heroId: 70, grade: 2, level: 20 }],
    stop,
  });
  return game(f, {
    store_get: roster({ 70: 1 }),
    champions_refresh: true,
    leveling_now: leveling,
    store_load_family: byArg("family", {
      foodSettings: {
        lastCopy: ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythical"],
        never: { collection: false },
        brews: { keep: { Magic: 0, Force: 0, Spirit: 0, Void: 0 }, barrels: 0 },
      },
      farms: { farm: f, run: { brews: { use: "any" } } },
    }),
  });
}

test("a brew is decided on the brews held after the last battle", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // None held at the start, five once a battle was played (the game gave
  // them, or they were bought): the run reads them before it brews.
  await boot(
    page,
    brewing(afterCommand("test_battle", forceHeld(0), forceHeld(5)), [
      { kind: "battles", count: 2 },
    ]),
  );
  await start(page);
  await ended(page, 45_000);
  const log = (await readInvokeLog(page)).map((c) => c.command);
  const brewAt = log.indexOf("champion_brew");
  expect(brewAt).toBeGreaterThan(log.indexOf("test_battle"));
  expect(await brewJobs(page)).toEqual([{ heroId: 70, affinity: "Force", count: 2 }]);
});

test("the Brews card shows the brews held once the run is over", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(
    page,
    brewing(afterCommand("champion_brew", forceHeld(5), forceHeld(3)), [
      { kind: "battles", count: 1 },
    ]),
  );
  await start(page);
  await ended(page, 45_000);
  await page.getByRole("tab", { name: "Food & brews" }).click();
  await expect(
    page
      .getByTestId("farm-brews-keep")
      .getByRole("group", { name: "Force Brew" })
      .getByRole("img", { name: "You have 3", exact: true }),
  ).toBeVisible();
});

/** A farm that levels the ★2 goal 70 with five Force brews and an XP Barrel,
 *  and ends at `points` in an event that pays 10 for each ★2 level-up. */
function training(points: number, more: Record<string, unknown>) {
  const f = farm("f1", {
    team: { members: [60], fill: "food" },
    goals: [{ kind: "champion", heroId: 70, grade: 2, level: 20 }],
  });
  return game(f, {
    champions_refresh: true,
    leveling_now: {
      ...levelingNow([{ stageId: STAGE, heroXp: 800, teamSize: 5, energy: 8 }]),
      brews: { Magic: 0, Force: 5, Spirit: 0, Void: 0 },
      xpBarrels: 1,
    },
    store_load_family: byArg("family", {
      foodSettings: {
        lastCopy: ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythical"],
        never: { collection: false },
        brews: {
          keep: { Magic: 0, Force: 0, Spirit: 0, Void: 0 },
          barrels: 0,
          barrelFrom: 20,
        },
      },
      farms: { farm: f, run: { brews: { use: "any" }, eventGoals: [{ eventId: 9, points }] } },
    }),
    ...more,
  });
}
const trainingEvent = (points: number) => {
  const e = gameSurface.leveling.events;
  return [
    {
      id: 9,
      title: "Made-up Training",
      state: e.runningState,
      startsAt: null,
      endsAt: null,
      points,
      milestones: [],
      rules: [
        {
          action: e.levelUpAction,
          points: 10,
          conditions: {
            [e.heroRuleField]: { [e.heroGradeField]: `${gameSurface.leveling.gradePrefix}2` },
          },
        },
      ],
      farmable: true,
    },
  ];
};
/** An event that pays 10 for every battle at a dungeon. */
const battleEvent = (points: number) => {
  const e = gameSurface.leveling.events;
  return trainingEvent(points).map((ev) => ({
    ...ev,
    rules: [{ action: e.dungeonBattleAction, points: 10, conditions: {} }],
  }));
};

test("battles that bring no event points end the farm", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const f = farm("f1", { stop: [{ kind: "noPointsInRow", count: 2 }] });
  await boot(
    page,
    game(f, {
      events_now: battleEvent(0),
      store_load_family: byArg("family", {
        foodSettings: FOOD,
        farms: { farm: f, run: { eventGoals: [{ eventId: 9, points: 500 }] } },
      }),
    }),
  );
  await start(page);
  await expect(latest(page)).toContainText("Failed", { timeout: 45_000 });
  expect((await savedRuns(page))?.[0]).toMatchObject({
    ending: "failed",
    why: "noPoints",
    farms: [{ battles: 2 }],
  });
});

test("a goal that levels in battle keeps battles without points from counting", async ({
  page,
}) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // Swap in Nobody, yet the goal takes a place: its level-ups score, so the
  // battles that bring no point yet are what the event waits for.
  const f = farm("f1", {
    goals: [{ kind: "champion", heroId: 70, grade: 2, level: 20 }],
    stop: [
      { kind: "noPointsInRow", count: 2 },
      { kind: "battles", count: 3 },
    ],
  });
  const both = battleEvent(0).map((ev) => ({
    ...ev,
    rules: [...ev.rules, ...trainingEvent(0)[0]!.rules],
  }));
  await boot(
    page,
    game(f, {
      store_get: roster({ 70: 1 }),
      events_now: both,
      store_load_family: byArg("family", {
        foodSettings: FOOD,
        farms: {
          farm: f,
          run: { brews: { use: "off" }, eventGoals: [{ eventId: 9, points: 500 }] },
        },
      }),
    }),
  );
  await start(page);
  await ended(page, 45_000);
  expect((await savedRuns(page))?.[0]).toMatchObject({ why: null, farms: [{ battles: 3 }] });
  expect(await fielded(page)).toEqual([
    [60, 70],
    [60, 70],
    [60, 70],
  ]);
});

test("a goal champion plays with Nobody swapped in: the last of a full team steps out", async ({
  page,
}) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const f = farm("f1", {
    team: { members: [60, 61, 80, 81, 90], fill: "none" },
    goals: [{ kind: "champion", heroId: 70, grade: 2, level: 20 }],
    stop: [{ kind: "goalsMet" }, { kind: "allMaxLevel" }, { kind: "battles", count: 1 }],
  });
  await boot(page, game(f, { store_get: roster({ 70: 1 }) }));
  await start(page);
  await ended(page, 45_000);
  expect(await fielded(page)).toEqual([[60, 61, 80, 81, 70]]);
});

test("a goal in the farm's own team plays on with it while they level", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const f = farm("f1", {
    team: { members: [60, 70], fill: "none" },
    goals: [{ kind: "champion", heroId: 70, grade: 2, level: 20 }],
    stop: [{ kind: "goalsMet" }, { kind: "allMaxLevel" }, { kind: "battles", count: 1 }],
  });
  await boot(page, game(f, { store_get: roster({ 70: 1 }) }));
  await start(page);
  await ended(page, 45_000);
  expect(await fielded(page)).toEqual([[60, 70]]);
});

test("with Nobody left to level on, a goal with Nobody swapped in ends the farm once reached", async ({
  page,
}) => {
  // 70 is at the goal already: nobody is left to level before the first battle.
  const f = farm("f1", {
    team: { members: [60], fill: "none" },
    goals: [{ kind: "champion", heroId: 70, grade: 2, level: 20 }],
    stop: [{ kind: "allMaxLevel" }, { kind: "battles", count: 5 }],
  });
  await boot(page, game(f, { store_get: roster({ 70: 20 }) }));
  await start(page);
  await ended(page);
  expect(await fielded(page)).toEqual([]);
  expect((await savedRuns(page))?.[0]).toMatchObject({
    farms: [{ end: "rule", rule: { kind: "allMaxLevel" } }],
  });
});

test("an event the farm never scores in: only the no-points rule bounds the run", async ({
  page,
}) => {
  const event = { kind: "eventPoints", eventId: 9, milestone: 1 };
  for (const [stop, warnings] of [
    [[event], 1],
    [[event, { kind: "noPointsInRow", count: 2 }], 0],
  ] as const) {
    await boot(
      page,
      game(null, {
        events_now: trainingEvent(0).map((ev) => ({
          ...ev,
          milestones: [{ id: 501, points: 500, rewards: [] }],
        })),
        store_load_family: byArg("family", {
          farms: {
            farm: farm("f1", { stop }),
            run: { energy: null, refill: { flasks: null, packs: true, gems: null } },
          },
        }),
      }),
    );
    await page.getByRole("button", { name: "Start farm…" }).click();
    await expect(page.getByTestId("farm-confirm-totals")).toBeVisible();
    await expect(page.getByTestId("farm-confirm-unbounded")).toHaveCount(warnings);
  }
});

const brewJobs = async (page: Page) =>
  (await readInvokeLog(page)).filter((c) => c.command === "champion_brew").map((c) => c.args.job);

test("while an event pays for levels the brews spread, also with no event picked", async ({
  page,
}) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // Two ★2 goals at level 1 and two brews: without the event the first one
  // takes both. A brew's first levels score more than the next ones.
  const f = farm("f1", {
    team: { members: [60], fill: "food" },
    goals: [70, 71].map((heroId) => ({ kind: "champion", heroId, grade: 2, level: 20 })),
    stop: [{ kind: "battles", count: 1 }],
  });
  await boot(
    page,
    training(50, {
      store_get: roster({ 70: 1, 71: 1 }),
      leveling_now: forceHeld(2),
      events_now: trainingEvent(0),
      store_load_family: byArg("family", {
        foodSettings: { ...FOOD, brews: { keep: { Force: 0 }, barrels: null } },
        farms: { farm: f, run: { brews: { use: "any" } } },
      }),
    }),
  );
  await start(page);
  await ended(page, 45_000);
  expect((await brewJobs(page)).slice(0, 2)).toEqual([
    { heroId: 70, affinity: "Force", count: 1 },
    { heroId: 71, affinity: "Force", count: 1 },
  ]);
});

test("a farm of 0 battles only uses the brews, says so, and plays nothing", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(page, brewing(forceHeld(5), [{ kind: "battles", count: 0 }]));
  await expect(page.getByTestId("farm-brews-only")).toContainText("the run only uses these brews");
  await page.getByRole("button", { name: "Start farm…" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("farm-brews-only")).toContainText("No battles and no energy");
  await expect(dialog.locator("[data-item=HeroLevelUpItemForce]")).toHaveText("× 2");
  await expect(dialog.getByTestId("farm-confirm-count")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Start", exact: true }).click();
  await ended(page, 45_000);
  expect(await brewJobs(page)).toEqual([{ heroId: 70, affinity: "Force", count: 2 }]);
  const log = (await readInvokeLog(page)).map((c) => c.command);
  for (const never of ["test_battle", "champion_rank_up", "champion_feed", "energy_claim"])
    expect(log).not.toContain(never);
});

test("0 typed into Battles stays, an emptied field is no limit", async ({ page }) => {
  await boot(page, brewing(forceHeld(5), []));
  const battles = page.getByRole("group", { name: "Battles" }).getByRole("spinbutton");
  await battles.fill("0");
  await battles.blur();
  await expect(page.getByTestId("farm-brews-only")).toBeVisible();
  await battles.fill("");
  await battles.blur();
  await expect(page.getByTestId("farm-brews-only")).toHaveCount(0);
  await expect(battles).toHaveValue("");
});

test("near an event target only the brews it needs go, and no XP Barrel", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // 50 points are five levels: 3,000 XP, one brew. The rank would take two.
  await boot(
    page,
    training(50, {
      store_get: afterCommand("champion_brew", roster({ 70: 1 }), roster({ 70: 14 }, 2)),
      events_now: afterCommand("champion_brew", trainingEvent(0), trainingEvent(130)),
    }),
  );
  await start(page);
  await ended(page, 45_000);
  expect(await brewJobs(page)).toEqual([{ heroId: 70, affinity: "Force", count: 1 }]);
  expect(await fielded(page)).toEqual([]);
});

test("no more brews go while the event has not counted the last ones", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // Four levels gained and no point counted: the next brews would be too many.
  await boot(
    page,
    training(170, {
      store_get: afterCommand("champion_brew", roster({ 70: 1 }), roster({ 70: 5 }, 2)),
      events_now: trainingEvent(0),
    }),
  );
  await start(page);
  await expect.poll(async () => (await fielded(page)).length, { timeout: 45_000 }).toBe(1);
  const log = (await readInvokeLog(page)).map((c) => c.command);
  expect(
    log.slice(0, log.indexOf("test_battle")).filter((c) => c === "champion_brew"),
  ).toHaveLength(1);
});

test("events that do not read end the farm as failed, not as over", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(page, training(50, { store_get: roster({ 70: 1 }), events_now: fails("no answer") }));
  await start(page);
  await ended(page, 45_000);
  expect(await brewJobs(page)).toEqual([]);
  expect(await fielded(page)).toEqual([]);
  const [run] = (await savedRuns(page))!;
  expect([run!.ending, run!.why]).toEqual(["failed", "noEvents"]);
});

test("XP food is fed to the goal before the first battle", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // 70 is the goal, 3,800 XP short of its top level; 71 to 73 are ★2 XP
  // food of 2,000 XP each: two are enough, the third stays.
  const f = farm("f1", {
    team: { members: [60], fill: "food" },
    goals: [{ kind: "champion", heroId: 70, grade: 2, level: 20 }],
    stop: [{ kind: "goalsMet" }],
  });
  await boot(
    page,
    game(f, {
      // The game took it: 70 at the top level, the food gone.
      store_get: afterCommand(
        "champion_feed",
        roster({ 70: 19, 71: 1, 72: 1, 73: 1 }),
        roster({ 70: 20, 73: 1 }, 2),
      ),
      champions_refresh: true,
      store_load_family: byArg("family", {
        foodSettings: {
          byRank: { 2: { use: "xp", levelTo: null } },
          lastCopy: ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythical"],
          never: { collection: false },
          xpWasteMax: 100,
        },
        farms: { farm: f },
      }),
    }),
  );
  await page.getByRole("button", { name: "Start farm…" }).click();
  await expect(page.getByTestId("farm-confirm-feeds")).toBeVisible();
  await page.getByRole("button", { name: /^(Use them up and start|Start)$/ }).click();
  await ended(page, 45_000);
  await expect(page.getByTestId("farm-happened")).toContainText(
    /[AP]MFood\sI+ used up 2 champions for XP\./,
  );
  const asks = (await readInvokeLog(page)).filter((c) => c.command === "champion_feed");
  expect(asks.map((a) => a.args)).toEqual([
    { account: "test-social-1", job: { heroId: 70, food: [71, 72] }, allowed: [71, 72] },
  ]);
  expect(await fielded(page)).toEqual([]);
  const runs = await savedRuns(page);
  const [done] = runs?.[0]!.farms as { spent: { k: string; food: { id: number }[] }[] }[];
  expect(done!.spent.map((s) => [s.k, s.food.map((c) => c.id)])).toEqual([["fed", [71, 72]]]);
  // History still shows who was fed: the food is gone from the account.
  await page.getByRole("tab", { name: "Runs" }).click();
  const used = page.getByTestId("farm-history-champions");
  await expect(used).toContainText("2 at ★2");
  await expect(used).toContainText("Fed for XP");
});

/** A roster whose gear is the fixture's two pieces plus `drops` (id → level),
 *  loose new pieces. */
function withDrops(drops: Record<number, number>, stamp: number) {
  const store = roster({});
  const row = store.artifacts.artifacts[0]!;
  return {
    ...store,
    artifacts: {
      artifacts: [
        ...store.artifacts.artifacts,
        ...Object.entries(drops).map(([id, level]) => ({ ...row, id: Number(id), level })),
      ],
    },
    familyMs: { ...store.familyMs, artifacts: stamp },
  };
}

/** The sellfile's answer: it keeps 9101 and would sell everything else. */
const VERDICTS = {
  fileName: "made-up.sfc",
  ruleCount: 1,
  receivedMs: 1,
  items: [9001, 9002, 9101, 9102].map((id) => ({ id, keep: id === 9101, matched: [] })),
};

test("new gear is upgraded and sold after the battle that dropped it, older gear is left alone", async ({
  page,
}) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const f = farm("f1", { stop: [{ kind: "battles", count: 2 }] });
  await boot(
    page,
    game(f, {
      store_get: afterCommand(
        "test_battle",
        withDrops({}, 1),
        afterCommand(
          "upgrade_piece",
          withDrops({ 9101: 0, 9102: 0 }, 2),
          afterCommand(
            "execute_sell",
            withDrops({ 9101: 4, 9102: 0 }, 3),
            withDrops({ 9101: 4 }, 4),
          ),
        ),
      ),
      sfc_verdicts: VERDICTS,
      upgrade_piece: {
        artifactId: 9101,
        levelBefore: 0,
        levelAfter: 4,
        silver: 1200,
        chance: null,
        upgraded: true,
      },
      store_load_family: byArg("family", {
        farms: {
          farm: f,
          run: {
            gear: {
              upgrade: { on: true, to: 4 },
              sell: { on: true, order: "upgradeThenSell" },
            },
          },
        },
      }),
    }),
  );
  const before = (await readInvokeLog(page)).length;
  await page.getByRole("button", { name: "Start farm…" }).click();
  await expect(page.getByRole("dialog")).toContainText("New pieces the sellfile sells are sold");
  await expect(page.getByRole("dialog")).toContainText(
    "The game cannot undo what the run uses up or sells.",
  );
  await page.getByRole("button", { name: /^(Use them up and start|Start)$/ }).click();
  // What happened shows each piece as it drops, is upgraded and is sold, while
  // the run plays: the pass after the first battle, in the gap before the
  // second.
  await expectGearLines(page, 45_000);
  await expect(page.getByTestId("farm-run")).toBeVisible();
  await ended(page, 45_000);
  const log = await readInvokeLog(page);
  expect(log.filter((c) => c.command === "upgrade_piece").map((c) => c.args)).toEqual([
    { account: "test-social-1", artifactId: 9101, target: 4, inbox: false },
  ]);
  expect(log.filter((c) => c.command === "execute_sell").map((c) => c.args.ids)).toEqual([[9102]]);
  // Every read of the game's gear patches the vault (the new and changed
  // pieces), never the Sync button's walk of every piece; and the store sends
  // back only what changed since the read before.
  const syncs = log.slice(before).filter((c) => c.command === "store_sync" && !c.args.quiet);
  expect(syncs.length).toBeGreaterThan(1);
  expect(syncs.every((c) => c.args.patch === true)).toBe(true);
  const firstBattle = log.findIndex((c) => c.command === "test_battle");
  expect(
    log.slice(firstBattle).filter((c) => c.command === "store_get" && c.args.known == null),
  ).toEqual([]);
  // Before the second battle, not at the farm's end.
  const battles = log.flatMap((c, i) => (c.command === "test_battle" ? [i] : []));
  expect(battles).toHaveLength(2);
  expect(log.findIndex((c) => c.command === "execute_sell")).toBeLessThan(battles[1]!);
  const runs = await savedRuns(page);
  expect((runs?.[0]!.farms as { gear: unknown }[])[0]!.gear).toMatchObject({
    upgraded: 1,
    sold: 1,
    silverSpent: 1200,
  });
  // History: each piece at the level it was kept or sold at.
  await page.getByRole("tab", { name: "Runs" }).click();
  await expect(page.getByTestId("farm-history-gear")).toContainText("+001+410");
  // History's What happened keeps the pieces, the sold one too.
  await expectGearLines(page);
});

/** The gear line of What happened in the test above: ONE line for the
 *  battle, with both pieces' icons, each marked by what happened to it —
 *  9101 upgraded to +4, 9102 sold at +0 — and the piece's card on hover. */
async function expectGearLines(page: Page, timeout?: number) {
  const lines = page
    .getByTestId("farm-happened")
    .locator(":scope > div")
    .filter({ has: page.getByTestId("farm-line-gear") });
  await expect(lines).toHaveCount(1, { timeout });
  await expect(lines).toContainText("Dropped 2 · Upgraded 1 · Sold 1", { timeout });
  const icons = lines.getByTestId("farm-line-gear").locator(":scope > *");
  await expect(icons).toHaveCount(2);
  await expect(icons.first()).toContainText("↑");
  await expect(icons.first()).toContainText("4");
  await expect(icons.last()).toContainText("✕");
  // The sold piece is gone from the account: its card comes from the run's
  // gear log.
  await icons.last().hover();
  await expect(page.getByTestId("farm-piece-card")).toBeVisible();
  await expect(page.getByRole("tooltip")).toContainText("Sold");
  await page.mouse.move(0, 0);
  await expect(page.getByTestId("farm-piece-card")).toHaveCount(0);
}

/** The sellfile's answer for the gear tests below: it keeps 9101 and 9103. */
const VERDICTS_3 = {
  ...VERDICTS,
  items: [9001, 9002, 9101, 9102, 9103, 9104].map((id) => ({
    id,
    keep: id === 9101 || id === 9103,
    matched: [],
  })),
};

test("a battle that dropped 2 and sold 2 shows one gear line", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const f = farm("f1", { stop: [{ kind: "battles", count: 1 }] });
  await boot(
    page,
    game(f, {
      store_get: afterCommand(
        "test_battle",
        withDrops({}, 1),
        afterCommand("execute_sell", withDrops({ 9102: 0, 9104: 0 }, 2), withDrops({}, 3)),
      ),
      sfc_verdicts: VERDICTS_3,
      store_load_family: byArg("family", {
        farms: {
          farm: f,
          run: {
            gear: { upgrade: { on: false, to: 4 }, sell: { on: true, order: "upgradeThenSell" } },
          },
        },
      }),
    }),
  );
  await start(page);
  await ended(page, 45_000);
  const lines = page
    .getByTestId("farm-happened")
    .locator(":scope > div")
    .filter({ has: page.getByTestId("farm-line-gear") });
  await expect(lines).toHaveCount(1);
  await expect(lines).toContainText("Dropped 2 · Sold 2");
  await expect(lines).not.toContainText("Upgraded");
  const icons = lines.getByTestId("farm-line-gear").locator(":scope > *");
  await expect(icons).toHaveCount(2);
  for (const icon of await icons.all()) await expect(icon).toContainText("✕");
  await icons.first().hover();
  await expect(page.getByTestId("farm-piece-card")).toBeVisible();
  await page.mouse.move(0, 0);
});

test("Gear so far shows every piece kept, upgraded and sold while the run plays", async ({
  page,
}) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const f = farm("f1", { stop: [{ kind: "battles", count: 50 }] });
  await boot(
    page,
    game(f, {
      store_get: afterCommand(
        "test_battle",
        withDrops({}, 1),
        afterCommand(
          "upgrade_piece",
          withDrops({ 9101: 0, 9102: 0, 9103: 4 }, 2),
          afterCommand(
            "execute_sell",
            withDrops({ 9101: 4, 9102: 0, 9103: 4 }, 3),
            withDrops({ 9101: 4, 9103: 4 }, 4),
          ),
        ),
      ),
      sfc_verdicts: VERDICTS_3,
      upgrade_piece: {
        artifactId: 9101,
        levelBefore: 0,
        levelAfter: 4,
        silver: 1200,
        chance: null,
        upgraded: true,
      },
      store_load_family: byArg("family", {
        farms: {
          farm: f,
          run: {
            gear: { upgrade: { on: true, to: 4 }, sell: { on: true, order: "upgradeThenSell" } },
          },
        },
      }),
    }),
  );
  await start(page);
  const soFar = page.getByTestId("farm-history-farmed");
  const group = (g: string) => soFar.getByTestId(`farm-gear-${g}`);
  const thumbs = (g: string) => group(g).getByTestId("farm-gear-thumbs").locator(":scope > *");
  await expect(thumbs("sold")).toHaveCount(1, { timeout: 45_000 });
  await expect(thumbs("kept")).toHaveCount(1);
  await expect(thumbs("upgraded")).toHaveCount(1);
  await expect(group("upgraded")).toContainText("Upgraded");
  await expect(thumbs("upgraded")).toContainText("↑");
  await expect(thumbs("sold")).toContainText("✕");
  // The frame keeps the piece's rarity; only the badge says what happened.
  for (const g of ["upgraded", "sold"]) {
    const [frame, badge] = await thumbs(g).evaluate((el) => {
      const all = [el, ...el.querySelectorAll("*")];
      const box = all.find((e) => getComputedStyle(e).borderTopWidth !== "0px");
      const mark = all.find((e) => e.children.length === 0 && /[↑✕]/.test(e.textContent ?? ""));
      return [
        box ? getComputedStyle(box).borderTopColor : null,
        mark ? getComputedStyle(mark).color : null,
      ];
    });
    expect(badge, `${g}: its badge`).not.toBeNull();
    expect(frame, `${g}: the frame is not the badge's colour`).not.toBe(badge);
  }
  // Still playing.
  await expect(page.getByTestId("farm-run")).toBeVisible();
  await thumbs("sold").hover();
  await expect(page.getByTestId("farm-piece-card")).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(page.getByTestId("farm-piece-card")).toHaveCount(0);
  await thumbs("kept").hover();
  await expect(page.getByTestId("farm-piece-card")).toBeVisible();
  await page.mouse.move(0, 0);
  // The card is the last of its column: the page never scrolls.
  for (const [width, height] of [
    [1600, 1000],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() => pageOverflow(page.getByRole("tablist", { name: "Farm views" })))
      .toBeLessThanOrEqual(0);
  }
  await page.getByTestId("farm-status-presses").getByRole("button", { name: "Stop" }).click();
});

test("with gear handling off, the first battle starts without reading the game's gear", async ({
  page,
}) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const f = farm("f1", { stop: [{ kind: "battles", count: 1 }] });
  const off = { upgrade: { on: false, to: 8, bySellfile: true }, sell: { on: false } };
  await boot(
    page,
    game(f, {
      store_load_family: byArg("family", {
        foodSettings: FOOD,
        farms: { farm: f, run: { gear: off } },
      }),
    }),
  );
  const before = (await readInvokeLog(page)).length;
  await start(page);
  await ended(page, 45_000);
  const log = (await readInvokeLog(page)).slice(before);
  const battle = log.findIndex((c) => c.command === "test_battle");
  expect(battle).toBeGreaterThan(0);
  // Only the background poll may have read the game meanwhile.
  expect(log.slice(0, battle).filter((c) => c.command === "store_sync" && !c.args.quiet)).toEqual(
    [],
  );
});

const CHAOS_DUST = gameSurface.stageDrops.chaosItems[0]!;

test("History shows which champion won which scrolls at the Minotaur", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const has = (id: number, Bronze: number, Silver: number, Gold: number) => ({
    id,
    got: { Bronze, Silver, Gold },
    full: false,
  });
  await boot(
    page,
    game(
      farm("f1", {
        place: { t: "dungeon", region: "minotaur", stage: 15, stageId: STAGE },
        team: { members: [60, 61], fill: "none" },
      }),
      {
        // One win's scrolls go to one champion of the team.
        mastery_scrolls: afterCommand(
          "test_battle",
          [has(60, 100, 20, 0), has(61, 7, 0, 0)],
          [has(60, 100, 33, 8), has(61, 7, 0, 0)],
        ),
      },
    ),
  );
  await start(page);
  await ended(page, 45_000);
  const run = (await savedRuns(page))![0]!;
  expect(run.farms).toMatchObject([
    { scrolls: [{ hero: { id: 60 }, got: { Silver: 13, Gold: 8 } }] },
  ]);
  expect((run.farms as { scrolls: unknown[] }[])[0]!.scrolls).toHaveLength(1);
});

test("History keeps what dropped besides gear", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const board = DEFAULT_RESPONSES.account_board as { resources: object; shards: object };
  await boot(
    page,
    game(farm("f1", { place: { t: "dungeon", region: "sandDevil", stage: 6, stageId: STAGE } }), {
      account_board: afterCommand("test_battle", board, {
        ...board,
        // Energy that refilled is no drop.
        resources: { ...board.resources, Energy: 130, Orb_ArtifactLow: 5 },
        shards: { ...board.shards, Ancient: 4 },
      }),
      // The item a win of stage 25 can give.
      held_items: afterCommand("test_battle", {}, { [CHAOS_DUST]: 1 }),
      store_get: afterCommand("test_battle", roster({}), roster({ 72: 1 }, 2)),
    }),
  );
  await start(page);
  await ended(page, 45_000);
  expect((await savedRuns(page))?.[0]).toMatchObject({
    items: [
      { item: "Orb_ArtifactLow", count: 5 },
      { item: "Ancient", count: 1 },
      { item: CHAOS_DUST, count: 1 },
    ],
    champions: [{ id: 72, typeId: FOOD_TYPE, grade: 2, level: 1 }],
  });
  // Who played stays on the ended run, with their rank and level.
  const team = (await savedRuns(page))?.[0]!.team as { id: number }[];
  expect(team.length).toBeGreaterThan(0);
  await expect(page.getByTestId("farm-history-team")).toContainText("★");
});

test("a farm on the game's team keeps showing it while the battles play", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(
    page,
    game(
      farm("f1", {
        fromGame: true,
        team: { members: [], fill: "none" },
        stop: [{ kind: "battles", count: 50 }],
      }),
      {
        // The team selection closes once a battle starts.
        picker_stage: afterCommand("test_battle", 1011002, null),
        picker_squad: afterCommand("test_battle", [60, 61], null),
      },
    ),
  );
  const settings = page.getByTestId("farm-settings");
  await expect(settings.locator("[data-face]")).toHaveCount(2);
  await start(page);
  await expect.poll(async () => (await fielded(page)).length).toBeGreaterThan(0);
  await page.getByRole("tab", { name: "Farm", exact: true }).click();
  await expect(settings.locator("[data-face]")).toHaveCount(2);
  await page.getByTestId("farm-status-presses").getByRole("button", { name: "Stop" }).click();
});

test("the page opened again while a run plays shows who stays without a pin", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const stageId = 1011002;
  const store = roster({ 70: 1, 71: 1, 72: 1 });
  // Level 60 stays by itself: the stored farm names nobody.
  store.champions.champions = store.champions.champions.map((c) =>
    c.id === 60 ? { ...c, grade: 6, level: 60 } : c,
  );
  await boot(page, {
    ...game(
      farm("f1", {
        fromGame: true,
        team: { members: [], fill: "food" },
        stop: [{ kind: "battles", count: 50 }],
      }),
    ),
    store_get: store,
    leveling_now: levelingNow([{ stageId, heroXp: 800, teamSize: 4, energy: 8 }]),
    picker_stage: afterCommand("test_battle", stageId, null),
    picker_squad: afterCommand("test_battle", [60, 70], null),
  });
  const settings = page.getByTestId("farm-settings");
  await expect(settings).toContainText("Staying: 1.");
  await start(page);
  await expect.poll(async () => (await fielded(page)).length).toBeGreaterThan(0);
  await openPage(page, "Champions");
  await openPage(page, "Farm");
  await page.getByRole("tab", { name: "Farm", exact: true }).click();
  await expect(settings).toContainText("Staying: 1.");
  await page.getByTestId("farm-status-presses").getByRole("button", { name: "Stop" }).click();
});

test("what dropped besides gear shows while the run plays", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const board = DEFAULT_RESPONSES.account_board as { resources: object; shards: object };
  await boot(
    page,
    game(farm("f1", { stop: [{ kind: "battles", count: 50 }] }), {
      account_board: afterCommand("test_battle", board, {
        ...board,
        shards: { ...board.shards, Ancient: 4 },
      }),
    }),
  );
  await start(page);
  // Read between battles, not once the run ends.
  await expect(page.getByTestId("farm-run")).toBeVisible();
  const farmed = page.getByTestId("farm-history-farmed");
  await expect(farmed.locator("[data-item=Ancient]")).toContainText("× 1");
  await page.getByTestId("farm-status-presses").getByRole("button", { name: "Stop" }).click();
});

test("History shows what a run used and its gear, thousands of pieces too", async ({ page }) => {
  const at = (id: number, grade: number, level: number) => ({
    id,
    typeId: FOOD_TYPE,
    grade,
    level,
  });
  const run = (id: string, daysAgo: number, name: string) => ({
    id,
    startedMs: Date.now() - daysAgo * DAY_MS,
    endedMs: Date.now() - daysAgo * DAY_MS + 60_000,
    ending: "done",
    why: null,
    silver: { start: 1_000_000, end: 1_050_000 },
    items: [
      { item: "Orb_AccessoryLow", count: 7 },
      { item: "Ancient", count: 2 },
    ],
    champions: [at(504, 3, 1)],
    // Champion 999 is not on the roster: eaten after the lines were said.
    log: [
      { atMs: Date.now() - daysAgo * DAY_MS, k: "swap", out: [999], in: [], who: [at(999, 3, 30)] },
      {
        atMs: Date.now() - daysAgo * DAY_MS,
        k: "rankedUp",
        hero: 999,
        grade: 4,
        who: [at(999, 3, 30)],
      },
    ],
    farms: [
      {
        farmId: "f1",
        name,
        battles: 900,
        won: 900,
        energy: 7200,
        end: "rule",
        rule: { kind: "battles", count: 900 },
        short: null,
        missing: [],
        rankUpsWaiting: 0,
        spent: [
          {
            k: "rankUp",
            hero: at(90, 3, 30),
            toGrade: 4,
            food: [at(501, 3, 10)],
            chickens: 2,
            silver: 30_000,
          },
          { k: "fed", hero: at(90, 4, 1), food: [at(502, 1, 1), at(503, 1, 1)], silver: 1_800 },
          { k: "brewed", hero: at(90, 4, 2), affinity: "Force", count: 3, silver: 21_000 },
        ],
        gear: { upgraded: 1000, sold: 2000, silverSpent: 100_000, silverEarned: 200_000 },
        scrolls: [{ hero: at(90, 6, 60), got: { Bronze: 24, Gold: 6 } }],
      },
    ],
  });
  // As `encodeFarmGear` writes them: every third is kept at +8, the rest
  // sold at +0. The last ten are rings: accessories show beside artifacts.
  const ring = gameSurface.artifacts.accessorySlots[0]!;
  const items = Array.from({ length: 3000 }, (_, i) => {
    const kept = i % 3 === 0;
    const set = 1 + (i % 4);
    const slot = i >= 2990 ? ring : 1;
    const main = [0, 0, 1, 100, 0, 0, 0];
    return [
      10_000 + i,
      slot,
      set,
      6,
      5,
      kept ? 8 : 0,
      0,
      0,
      kept ? 0 : 1,
      "1:flat",
      [main],
      [],
      null,
    ];
  });
  await boot(
    page,
    game(farm("f1"), {
      store_load_family: byArg("family", {
        farms: { farm: farm("f1") },
        farmRuns: { list: [run("new", 1, "The new run"), run("old", 61, "The old run")] },
        farmGear: { runs: [{ run: "new", items }] },
      }),
    }),
  );
  await page.getByRole("tab", { name: "Runs" }).click();
  // Past the kept days a run is gone.
  await expect(page.getByTestId("farm-history")).toContainText("The new run");
  await expect(page.getByTestId("farm-history")).not.toContainText("The old run");
  const used = page.getByTestId("farm-history-champions");
  await expect(used).toContainText("2 at ★1, 1 at ★3");
  // Food shows its rank and level as eaten (501 was ★3, level 10), not as now.
  const eaten = used.getByTestId("farm-food-then");
  await expect(eaten.first()).toContainText("Lv10");
  await expect(eaten.first().locator("svg")).toHaveCount(3);
  await expect(eaten.nth(1)).toContainText("Lv1");
  await expect(eaten.nth(1).locator("svg")).toHaveCount(1);
  // The log names a champion who is gone and shows her at the line's rank.
  const happened = page.getByTestId("farm-happened");
  await expect(happened).toContainText("Team change: Food out");
  await expect(happened).not.toContainText("no longer here");
  const rankedLine = happened.locator(":scope > *", { hasText: "Food ranked up to ★4" });
  await expect(rankedLine.locator("svg")).toHaveCount(4);
  const farmed = page.getByTestId("farm-history-farmed");
  await expect(farmed.locator("[data-item=Orb_AccessoryLow]")).toContainText("× 7");
  await expect(farmed.getByRole("img", { name: "Ancient Shard" })).toBeVisible();
  const scrolls = farmed.getByTestId("farm-history-scrolls");
  await expect(scrolls.locator("[data-item=Bronze]")).toContainText("× 24");
  await expect(scrolls.locator("[data-item=Gold]")).toContainText("× 6");
  await expect(scrolls.getByRole("img", { name: "Divine Scroll", exact: true })).toBeVisible();
  await expect(scrolls.locator("[data-item=Silver]")).toHaveCount(0);
  const things = page.getByTestId("farm-history-items");
  await expect(things.locator(`[data-item=${gameSurface.leveling.chickenItems[3]}]`)).toContainText(
    "× 2",
  );
  await expect(things.locator(`[data-item=${gameSurface.leveling.brewItems.Force}]`)).toContainText(
    "× 3",
  );
  // The battles are what no other line explains.
  const silver = page.getByTestId("farm-history-silver");
  await expect(silver).toContainText("Battles and all else+2,800");
  await expect(silver).toContainText("Gear sold+200,000");
  await expect(silver).toContainText("Change+50,000");
  await expect(page.getByTestId("farm-history-gear")).toContainText("+002,000+81,0000");
  await page.getByRole("button", { name: "Show gear…" }).click();
  const log = page.getByTestId("farm-gear-log");
  // Artifacts and accessories together, not artifacts alone.
  await expect(log).toContainText("3000 pieces");
  await expect(log).not.toContainText("of 3000 pieces");
  // Only the cards on screen are drawn.
  await expect(log.getByText("HP 100").first()).toBeVisible();
  expect(await log.getByText("HP 100").count()).toBeLessThan(400);
  await log.getByRole("button", { name: "Kept" }).click();
  await expect(log).toContainText("1000 of 3000 pieces");
});

test("History keeps every card in its column and fills the window below the runs", async ({
  page,
}) => {
  const at = (id: number) => ({ id, typeId: FOOD_TYPE, grade: 3, level: 30 });
  const farmOf = (name: string, spent: unknown[]) => ({
    farmId: "f1",
    name,
    battles: 9,
    won: 9,
    energy: 72,
    end: "rule",
    rule: { kind: "battles", count: 9 },
    short: null,
    missing: [],
    rankUpsWaiting: 0,
    spent,
  });
  // One run with a long log and rank-ups, one that read nothing.
  const busy = {
    id: "busy",
    startedMs: Date.now() - 60_000,
    endedMs: Date.now(),
    ending: "done",
    why: null,
    silver: { start: 1_000_000, end: 1_050_000 },
    log: Array.from({ length: 60 }, () => ({
      atMs: Date.now() - 60_000,
      k: "swap",
      out: [999],
      in: [],
      who: [at(999)],
    })),
    farms: [
      farmOf(
        "Busy run",
        Array.from({ length: 8 }, (_, i) => ({
          k: "rankUp",
          hero: at(90 + i),
          toGrade: 4,
          food: [at(500 + i)],
          chickens: 0,
          silver: 30_000,
        })),
      ),
    ],
  };
  const quiet = {
    id: "quiet",
    startedMs: Date.now() - 120_000,
    endedMs: Date.now() - 60_000,
    ending: "done",
    why: null,
    silver: { start: null, end: null },
    log: null,
    farms: [farmOf("Quiet run", [])],
  };
  await boot(
    page,
    game(farm("f1"), {
      store_load_family: byArg("family", {
        farms: { farm: farm("f1") },
        farmRuns: {
          list: [
            busy,
            quiet,
            ...Array.from({ length: 6 }, (_, i) => ({
              ...quiet,
              id: `old${i}`,
              farms: [farmOf(`Older run ${i + 1}`, [])],
            })),
          ],
        },
      }),
    }),
  );
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.getByRole("tab", { name: "Runs" }).click();
  const detail = page.getByTestId("farm-history-run");
  const titles = ["Played", "Dropped", "Silver", "Used", "What happened"];
  const xs = (of = titles) =>
    Promise.all(
      of.map(async (title) => (await detail.getByText(title, { exact: true }).boundingBox())!.x),
    );
  const happened = detail.locator(".MuiPaper-root", { hasText: "What happened" });
  const reachesFoot = async () => {
    const box = (await happened.boundingBox())!;
    return box.y + box.height;
  };
  // The page's scroll area (the nearest one around the tabs) and the
  // document: neither scrolls.
  await expect(page.getByTestId("farm-happened")).toBeVisible();
  const busyXs = await xs();
  // Three columns: the run, what dropped and the silver, what it used and what happened.
  expect(new Set(busyXs).size).toBe(3);
  // What happened runs down to the window's foot. Under Used it is whole
  // (`WHOLE_CARD`, "two scrollbars under Used"): its column scrolls, the
  // card's list does not as well. (This read "scrolls inside" and held on
  // a 6px overhang of the list; the card's end gap, `cardScrollEnd`, now
  // takes that overhang in.)
  expect(await reachesFoot()).toBeGreaterThan(1000 - 48);
  await expect
    .poll(() =>
      page.getByTestId("farm-happened").evaluate((el) => {
        const list = el.parentElement!;
        const column = list.closest(".MuiPaper-root")!.parentElement!.parentElement!;
        return [column.scrollHeight > column.clientHeight, list.scrollHeight > list.clientHeight];
      }),
    )
    .toEqual([true, false]);
  expect(await pageOverflow(page.getByRole("tablist").first())).toBeLessThanOrEqual(0);
  // The list keeps at least five runs in sight before the cards take the rest.
  const list = (await page.getByTestId("farm-history").boundingBox())!;
  const fifth = (await page.getByText("Older run 3", { exact: true }).boundingBox())!;
  expect(fifth.y + fifth.height).toBeLessThanOrEqual(list.y + list.height);
  await page.getByTestId("farm-history").getByText("Quiet run").click();
  await expect(page.getByTestId("farm-happened")).toHaveCount(0);
  // The cards with something to say stay where they were; a run that used
  // nobody and kept no lines draws no Used and no What happened card.
  expect(await xs(titles.slice(0, 3))).toEqual(busyXs.slice(0, 3));
  await expect(detail.getByText("Used", { exact: true })).toHaveCount(0);
  await expect(happened).toHaveCount(0);
  expect(await pageOverflow(page.getByRole("tablist").first())).toBeLessThanOrEqual(0);
  // The keys walk the list: one row, a page, either end.
  const shows = (name: string) =>
    expect(detail.locator(".MuiPaper-root").first()).toContainText(name);
  await page.keyboard.press("ArrowUp");
  await shows("Busy run");
  await page.keyboard.press("ArrowDown");
  await shows("Quiet run");
  await page.keyboard.press("PageDown");
  await shows("Older run 6");
  await page.keyboard.press("Home");
  await shows("Busy run");
  await page.keyboard.press("End");
  await shows("Older run 6");
  await page.keyboard.press("PageUp");
  await shows("Busy run");
  // Delete asks the bin's question for the picked run; Cancel keeps it.
  await page.keyboard.press("Delete");
  await expect(confirmDialog(page)).toContainText("Busy run");
  await declineConfirm(page);
  await shows("Busy run");
});

test("a short window scrolls the run's column, never the Champions card alone", async ({
  page,
}) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // Four champions: more rows than the last card's floor holds.
  const f = farm("f1", {
    team: { members: [60, 61, 80, 81], fill: "none" },
    stop: [{ kind: "battles", count: 50 }],
  });
  // Enough ended runs that the list would take the whole window.
  const older = Array.from({ length: 20 }, (_, i) => ({
    id: `old${i}`,
    startedMs: Date.now() - DAY_MS - i * 60_000,
    endedMs: Date.now() - DAY_MS - i * 60_000 + 30_000,
    ending: "you",
    why: null,
    farms: [],
  }));
  await boot(
    page,
    game(f, {
      store_load_family: byArg("family", {
        foodSettings: FOOD,
        farms: { farm: f },
        farmRuns: { list: older },
      }),
      store_get: roster({}),
    }),
  );
  await page.setViewportSize({ width: 1600, height: 560 });
  await start(page);
  const champs = page.getByTestId("farm-champions");
  await expect(champs).toBeVisible();
  const card = page
    .getByTestId("farm-history-run")
    .locator(".MuiPaper-root", { has: page.getByTestId("farm-champions") });
  // Nothing inside the card scrolls: it stands at its whole height.
  const inner = () =>
    card.evaluate((el) =>
      [el, ...el.querySelectorAll("*")].some(
        (x) =>
          /auto|scroll/.test(getComputedStyle(x).overflowY) && x.scrollHeight > x.clientHeight + 1,
      ),
    );
  expect(await inner()).toBe(false);
  // The run list keeps its height whether the playing run or an ended one is
  // picked.
  const listH = async () => (await page.getByTestId("farm-history").boundingBox())!.height;
  const playing = await listH();
  await latest(page).locator("xpath=following-sibling::*[1]").click();
  await expect(page.getByTestId("farm-run")).toHaveCount(0);
  expect(await listH()).toBe(playing);
  await page.getByTestId("farm-status-presses").getByRole("button", { name: "Stop" }).click();
});

test("a run is removed from History with its gear, after a question", async ({ page }) => {
  const run = (id: string, name: string) => ({
    id,
    startedMs: Date.now() - 60_000,
    endedMs: Date.now(),
    ending: "done",
    why: null,
    silver: { start: null, end: null },
    farms: [{ farmId: id, name, battles: 1, won: 1, energy: 8, end: "run", spent: [] }],
  });
  const gear = (id: string) => ({
    run: id,
    items: [[10_000, 1, 1, 6, 5, 0, 0, 0, 1, "1:flat", [[0, 0, 1, 100, 0, 0, 0]], [], null]],
  });
  await boot(
    page,
    game(farm("f1"), {
      store_load_family: byArg("family", {
        farms: { farm: farm("f1") },
        farmRuns: { list: [run("a", "Run A"), run("b", "Run B")] },
        farmGear: { runs: [gear("a"), gear("b")] },
      }),
    }),
  );
  await page.getByRole("tab", { name: "Runs" }).click();
  const saves = async () =>
    (await readInvokeLog(page)).filter(
      (c) =>
        c.command === "store_save_family" &&
        ["farmRuns", "farmGear"].includes(c.args.family as string),
    );
  const remove = page.getByRole("button", { name: "Remove Run A from history" });
  await remove.click();
  await declineConfirm(page);
  expect(await saves()).toHaveLength(0);
  await remove.click();
  await acceptConfirm(page, "Remove");
  await expect.poll(async () => (await saves()).length).toBe(2);
  const [runs, pieces] = (await saves()).map((c) => JSON.stringify(c.args));
  expect(runs).toContain("Run B");
  expect(runs).not.toContain("Run A");
  expect(pieces).toMatch(/run\W+b\W/);
  expect(pieces).not.toMatch(/run\W+a\W/);
});

test("an event that pays for upgrades ends the farm at its points", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const f = farm("f1", { stop: [{ kind: "battles", count: 5 }] });
  const e = gameSurface.leveling.events;
  const event = (points: number) => [
    {
      id: 9,
      title: "Made-up Upgrades",
      state: e.runningState,
      startsAt: null,
      endsAt: null,
      points,
      milestones: [{ id: 501, points: 50, rewards: [] }],
      rules: [4, 8, 12].map((level) => ({
        action: e.gearUpgradeAction,
        points: 60,
        conditions: { [e.gearRuleField]: { [e.gearLevelField]: level } },
      })),
      farmable: true,
    },
  ];
  await boot(
    page,
    game(f, {
      store_get: afterCommand("test_battle", withDrops({}, 1), withDrops({ 9101: 0, 9102: 0 }, 2)),
      sfc_verdicts: VERDICTS,
      events_now: afterCommand("upgrade_piece", event(0), event(60)),
      upgrade_piece: {
        artifactId: 9101,
        levelBefore: 0,
        levelAfter: 4,
        silver: 1200,
        chance: null,
        upgraded: true,
      },
      store_load_family: byArg("family", {
        farms: {
          farm: f,
          run: {
            gear: { upgrade: { on: true, to: 12 } },
            eventGoals: [{ eventId: 9, points: 50 }],
          },
        },
      }),
    }),
  );
  await start(page);
  await ended(page, 45_000);
  // One step to +4 reached the points: no second step, no second battle.
  const log = await readInvokeLog(page);
  expect(log.filter((c) => c.command === "upgrade_piece").map((c) => c.args.target)).toEqual([4]);
  const runs = await savedRuns(page);
  expect(
    (runs?.[0]!.farms as { battles: number; end: string; rule: unknown }[]).map((x) => [
      x.battles,
      x.end,
      x.rule,
    ]),
  ).toEqual([[1, "rule", { kind: "eventTarget", eventId: 9, points: 50 }]]);
});

test("Stop ends the run as yours", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(page, game(farm("f1", { stop: [{ kind: "battles", count: 50 }] })));
  await start(page);
  await expect.poll(async () => (await fielded(page)).length).toBeGreaterThan(0);
  await strip(page).getByRole("button", { name: "Stop" }).click();
  await ended(page, 30_000);
  await expect(latest(page)).toContainText("Stopped by you");
  await expect.poll(async () => (await savedRuns(page))?.[0]?.ending).toBe("you");
});

/** A farm of `battles` with the Run settings card's shut-down setting; the mock's
 *  shutdown answers, and the spec counts how often it was asked. Never a
 *  real PC: the command only reaches the mock. */
const shutsDown = (battles: number, shutdownOn?: string[], shutdownLocked?: boolean) =>
  game(null, {
    store_load_family: byArg("family", {
      foodSettings: FOOD,
      farms: {
        farm: farm("f1", { stop: [{ kind: "battles", count: battles }] }),
        run: { shutdownOn, shutdownLocked },
      },
    }),
    shutdown_pc: null,
  });
const shutdowns = async (page: Page) =>
  (await readInvokeLog(page)).filter((c) => c.command === "shutdown_pc").length;

test("with Shut down the PC on, the farm's end asks and shuts the PC down", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(page, shutsDown(1, ["done", "limit"], true));
  await page.getByRole("button", { name: "Start farm…" }).click();
  await expect(page.getByTestId("farm-confirm-shutdown")).toContainText(
    "Shuts down when the farm ends",
  );
  await page.getByRole("button", { name: /^(Use them up and start|Start)$/ }).click();
  // The question comes once the record is stored; nothing shuts down before it.
  await expect(confirmDialog(page)).toContainText("The farm has ended.", { timeout: 45_000 });
  expect((await savedRuns(page))?.[0]?.ending).toBe("done");
  expect(await shutdowns(page)).toBe(0);
  await acceptConfirm(page, "Shut down");
  await expect.poll(() => shutdowns(page)).toBe(1);
  // Ticked for a locked Windows: the call may force it.
  expect((await readInvokeLog(page)).find((c) => c.command === "shutdown_pc")?.args).toEqual({
    forceIfLocked: true,
  });
});

test("a refused shutdown is the last line of the run's stored log", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  const refused = "Windows is locked and refused the shutdown";
  await boot(page, { ...shutsDown(1, ["done", "limit"]), shutdown_pc: fails(refused) });
  await start(page);
  await expect(confirmDialog(page)).toContainText("The farm has ended.", { timeout: 45_000 });
  await acceptConfirm(page, "Shut down");
  await expect
    .poll(async () => ((await savedRuns(page))?.[0]?.log as unknown[] | undefined)?.at(-1))
    .toMatchObject({ k: "shutdownRefused", detail: refused });
});

test("the farm's end keeps the PC on while another window plays", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(page, { ...shutsDown(1, ["done", "limit"]), other_windows_busy: true });
  await start(page);
  // Looked at once the record is stored, and then nothing is asked.
  await expect
    .poll(
      async () =>
        (await readInvokeLog(page)).filter((c) => c.command === "other_windows_busy").length,
      { timeout: 45_000 },
    )
    .toBe(1);
  expect((await savedRuns(page))?.[0]?.ending).toBe("done");
  await expect(confirmDialog(page)).toBeHidden();
  expect(await shutdowns(page)).toBe(0);
});

test("with Shut down the PC off, the farm's end keeps the PC on", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(page, shutsDown(1));
  await start(page);
  await expect
    .poll(async () => (await savedRuns(page))?.[0]?.ending, { timeout: 45_000 })
    .toBe("done");
  await expect(confirmDialog(page)).toBeHidden();
  expect(await shutdowns(page)).toBe(0);
});

test("Stop never shuts the PC down, though the switch is on", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(page, shutsDown(50, ["done", "limit", "failed"]));
  await start(page);
  await expect.poll(async () => (await fielded(page)).length).toBeGreaterThan(0);
  await strip(page).getByRole("button", { name: "Stop" }).click();
  await expect
    .poll(async () => (await savedRuns(page))?.[0]?.ending, { timeout: 30_000 })
    .toBe("you");
  await expect(confirmDialog(page)).toBeHidden();
  expect(await shutdowns(page)).toBe(0);
});

test("while a run plays, the other tabs open and Runs brings the run back", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(page, game(farm("f1", { stop: [{ kind: "battles", count: 50 }] })));
  await start(page);
  const runs = page.getByRole("tab", { name: "Runs", exact: true });
  // A start opens Runs with the run on top, picked. No tab comes or goes.
  await expect(runs).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Playing" })).toHaveCount(0);
  await expect(latest(page)).toContainText("Playing");
  await expect.poll(async () => (await fielded(page)).length).toBeGreaterThan(0);
  // The Farm tab: its settings again, Start dead while the run plays.
  await page.getByRole("tab", { name: "Farm", exact: true }).click();
  await expect(page.getByTestId("farm-run")).toHaveCount(0);
  await expect(page.getByTestId("farm-settings")).toBeVisible();
  await expect(page.getByRole("button", { name: "Start farm…" })).toBeDisabled();
  // Back to the run, still playing; an older run picked shows its record.
  await runs.click();
  await expect(page.getByTestId("farm-run")).toBeVisible();
  await page.getByTestId("farm-history").locator(":scope > *").nth(1).click();
  await expect(page.getByTestId("farm-run")).toHaveCount(0);
  await latest(page).click();
  await expect(page.getByTestId("farm-run")).toBeVisible();
  await strip(page).getByRole("button", { name: "Stop" }).click();
  // Over, the run is a row like any other, picked; nothing is left to leave.
  await ended(page, 30_000);
  await expect(latest(page)).toContainText("Stopped by you");
  await page.getByRole("tab", { name: "Farm", exact: true }).click();
  await expect(page.getByRole("button", { name: "Start farm…" })).toBeEnabled();
});

/** Whether the gear pass after the first battle has asked the sellfile. */
const gearPassAsks = async (page: Page) => {
  const log = await readInvokeLog(page);
  const battle = log.findIndex((c) => c.command === "test_battle");
  return battle >= 0 && log.slice(battle).some((c) => c.command === "sfc_verdicts");
};

test("Finish before a team change plays no battle with the new team", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // The first battle brings 70 to their level: 75 is next.
  const f = farm("f1", {
    team: { members: [60, 61, 80, 81], fill: "food" },
    stop: [{ kind: "allMaxLevel" }],
  });
  await boot(page, {
    ...game(f),
    store_get: afterCommand("test_battle", roster({ 70: 1, 75: 1 }), roster({ 70: 10, 75: 1 }, 2)),
    sfc_verdicts: afterCommand("test_battle", VERDICTS, slow(VERDICTS, 4_000)),
    store_load_family: byArg("family", {
      foodSettings: FOOD,
      farms: { farm: f, run: { gear: { sell: { on: true } } } },
    }),
  });
  await start(page);
  await expect.poll(() => gearPassAsks(page), { timeout: 45_000 }).toBe(true);
  await strip(page).getByRole("button", { name: "Finish" }).click();
  await expect(latest(page)).toContainText("Stopped by you", { timeout: 45_000 });
  expect(await fielded(page)).toEqual([[60, 61, 80, 81, 70]]);
});

for (const press of ["Stop", "Finish"])
  test(`${press} while new gear is handled uses nobody up`, async ({ page }) => {
    test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
    const f = farm("f1", {
      team: { members: [60], fill: "food" },
      goals: [{ kind: "champion", heroId: 70, grade: 3, level: 1 }],
      stop: [{ kind: "goalsMet" }],
    });
    const around = game(f);
    await boot(page, {
      ...around,
      // The first battle brings 70 to the top level: the rank-up is ready then.
      store_get: afterCommand(
        "test_battle",
        roster({ 70: 19, 71: 10, 72: 10 }),
        roster({ 70: 20, 71: 10, 72: 10 }, 2),
      ),
      champions_refresh: true,
      sfc_verdicts: afterCommand("test_battle", VERDICTS, slow(VERDICTS, 4_000)),
      store_load_family: byArg("family", {
        foodSettings: FOOD,
        farms: { farm: f, run: { gear: { sell: { on: true } } } },
      }),
    });
    await start(page);
    // Pressed once the pass asks the sellfile, which answers later.
    await expect.poll(() => gearPassAsks(page), { timeout: 45_000 }).toBe(true);
    await strip(page).getByRole("button", { name: press }).click();
    await ended(page, 30_000);
    await expect(latest(page)).toContainText("Stopped by you");
    const log = await readInvokeLog(page);
    expect(log.filter((c) => c.command === "champion_rank_up")).toEqual([]);
  });

const box = async (l: Locator) => {
  const b = await l.boundingBox();
  return (
    b && { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }
  );
};

test("a press never moves a control while the farms run", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(page, game(farm("f1", { stop: [{ kind: "battles", count: 50 }] })));
  await start(page);
  const bar = strip(page);
  const watched = {
    first: page.getByTestId("farm-status-presses").getByRole("button").first(),
    finish: bar.getByRole("button", { name: "Finish" }),
    stop: bar.getByRole("button", { name: "Stop" }),
    rules: page.getByText("Stop rules", { exact: true }),
    dropped: page.getByText("Dropped", { exact: true }),
    happened: page.getByText("What happened", { exact: true }),
  };
  const read = async () =>
    Object.fromEntries(
      await Promise.all(Object.entries(watched).map(async ([k, l]) => [k, await box(l)])),
    );
  await expect.poll(async () => (await fielded(page)).length).toBeGreaterThan(0);
  const before = await read();
  await bar.getByRole("button", { name: "Pause" }).click();
  await expect(bar.getByRole("button", { name: "Resume" })).toBeVisible();
  expect(await read()).toEqual(before);
  await bar.getByRole("button", { name: "Resume" }).click();
  await expect(bar.getByRole("button", { name: "Pause" })).toBeVisible();
  expect(await read()).toEqual(before);
  // A battle lands: the counts move, the controls do not.
  const n = (await fielded(page)).length;
  await expect
    .poll(async () => (await fielded(page)).length, { timeout: 20_000 })
    .toBeGreaterThan(n);
  expect(await read()).toEqual(before);
  await bar.getByRole("button", { name: "Stop" }).click();
  await ended(page, 30_000);
});

test("the run estimates from this run alone, after its first battle", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // The farm's first look waits on a slow read, and a gap parts the
  // battles: each state stays long enough to be read.
  await boot(
    page,
    game(farm("f1", { stop: [{ kind: "battles", count: 3 }] }), {
      leveling_now: slow(
        levelingNow([{ stageId: STAGE, heroXp: 800, teamSize: 5, energy: 8 }]),
        2_000,
      ),
    }),
    2,
  );
  await start(page);
  const battle = page.getByTestId("farm-pace-battle");
  const left = page.getByTestId("farm-pace-left");
  const strip = page.getByTestId("farm-status");
  // Before the first battle: no estimate anywhere.
  await expect(battle).toHaveText("Battle 1");
  await expect(left).toHaveText("The time left shows after the first battle.");
  await expect(page.getByTestId("farm-status-battle")).toHaveText("Battle 1");
  await expect(page.getByTestId("farm-status-left")).toHaveText("");
  const stripBox = await box(strip);
  // After it: counted from this run alone, and updated with each battle.
  await expect(battle).toHaveText("Battle 2 of ≈3", { timeout: 30_000 });
  await expect(left).toHaveText(/^≈\d+m left$/);
  await expect(page.getByTestId("farm-status-battle")).toHaveText("Battle 2 of ≈3");
  await expect(page.getByTestId("farm-status-left")).toHaveText(/^≈\d+m left$/);
  // The numbers changed; the strip did not move or grow.
  expect(await box(strip)).toEqual(stripBox);
  await expect(battle).toHaveText("Battle 3 of ≈3", { timeout: 30_000 });
  expect(await box(strip)).toEqual(stripBox);
  // Once over, the strip goes; the run is the newest row, picked.
  await ended(page, 30_000);
  await expect(strip).toHaveCount(0);
  await expect(page.getByTestId("farm-history-farm")).toContainText("3 battles, 3 won");
});

test("the run that plays is three columns and the page never scrolls", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(page, game(farm("f1", { stop: [{ kind: "battles", count: 50 }] })));
  await start(page);
  await expect.poll(async () => (await fielded(page)).length).toBeGreaterThan(0);
  const columns = page
    .getByTestId("farm-run")
    .getByTestId("farm-history-run")
    .locator(":scope > div");
  await expect(columns).toHaveCount(3);
  for (const [width, height] of [
    [1600, 1000],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height });
    await expect
      .poll(() => pageOverflow(page.getByRole("tablist", { name: "Farm views" })))
      .toBeLessThanOrEqual(0);
  }
  // With room, the last card of a column ends at the column's bottom: it
  // fills it. Short of room the column scrolls past the card's floor.
  // Polled: a column that scrolled at the smaller size drops its end gap a
  // frame after the resize, once its content fits (`watchPageEnds`).
  await page.setViewportSize({ width: 1600, height: 1000 });
  await expect
    .poll(async () => {
      const column = (await columns.first().boundingBox())!;
      const last = (await columns.first().locator(":scope > div").last().boundingBox())!;
      return Math.abs(last.y + last.height - (column.y + column.height));
    })
    .toBeLessThanOrEqual(2);
  // Wide enough, the three stand side by side, top-aligned.
  await page.setViewportSize({ width: 1600, height: 1000 });
  const tops = await columns.evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return [Math.round(r.top), Math.round(r.left)];
    }),
  );
  expect(new Set(tops.map(([top]) => top)).size).toBe(1);
  expect(tops[0]![1]! < tops[1]![1]! && tops[1]![1]! < tops[2]![1]!).toBe(true);
  await page.getByTestId("farm-status-presses").getByRole("button", { name: "Stop" }).click();
});

test("the run strip stands on the tabs' line, never wraps, and opens the run", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await boot(page, game(farm("f1", { stop: [{ kind: "battles", count: 50 }] })));
  await start(page);
  const tabs = page.getByRole("tablist", { name: "Farm views" });
  const strip = page.getByTestId("farm-status");
  await page.getByRole("tab", { name: "Runs", exact: true }).click();
  await expect(strip).toBeVisible();
  const onTabsLine = async () => {
    // The strip of tabs as it shows: the list inside it is wider until the
    // tabs short of room have folded.
    const t = (await tabs
      .locator("xpath=ancestor::*[contains(@class, 'MuiTabs-root')][1]")
      .boundingBox())!;
    const s = (await strip.boundingBox())!;
    return {
      // Beside the tabs, within their band, one line high.
      right: s.x >= t.x + t.width - 1,
      sameLine: s.y >= t.y - 1 && s.y + s.height <= t.y + t.height + 1,
      h: Math.round(s.height),
    };
  };
  const wide = await onTabsLine();
  expect(wide.right && wide.sameLine).toBe(true);
  // Narrow: tabs fold behind the strip's last tab, and the run's strip keeps
  // its one line. The tabs overflow only until they have folded.
  await page.setViewportSize({ width: 900, height: 800 });
  await expect
    .poll(() =>
      tabs.evaluate((el) => {
        const s = el.closest(".MuiTabs-scroller")!;
        return { tabs: el.children.length, fits: s.scrollWidth <= s.clientWidth };
      }),
    )
    .toEqual({ tabs: 3, fits: true });
  const narrow = await onTabsLine();
  expect(narrow).toEqual(wide);
  const s = (await strip.boundingBox())!;
  expect(s.x + s.width).toBeLessThanOrEqual(900);
  // A click on it opens Runs with the run picked; its Stop stops the run.
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.getByRole("tab", { name: "Farm", exact: true }).click();
  await strip.getByRole("button", { name: "Runs" }).click();
  await expect(page.getByRole("tab", { name: "Runs", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByTestId("farm-run")).toBeVisible();
  await page.getByTestId("farm-status-presses").getByRole("button", { name: "Stop" }).click();
  await expect(latest(page)).toContainText("Stopped by you", { timeout: 30_000 });
  await expect(strip).toHaveCount(0);
});

test("an event milestone already reached ends its farm before a battle", async ({ page }) => {
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  // The game's own milestone ids are not 1, 2, 3: a rule saved as "Milestone 2"
  // must still find the second one. The battle count is only a backstop.
  await boot(
    page,
    game(
      farm("f1", {
        stop: [
          { kind: "eventPoints", eventId: 9, milestone: 2 },
          { kind: "battles", count: 3 },
        ],
      }),
      {
        events_now: [
          {
            id: 9,
            title: "Made-up Tournament",
            state: "Running",
            startsAt: null,
            endsAt: null,
            points: 700,
            milestones: [
              { id: 501, points: 250, rewards: [] },
              { id: 502, points: 600, rewards: [] },
              { id: 503, points: 1200, rewards: [] },
            ],
            rules: [],
            farmable: true,
          },
        ],
      },
    ),
  );
  await start(page);
  await ended(page, 45_000);
  expect(await fielded(page)).toEqual([]);
  const runs = await savedRuns(page);
  expect(
    (runs?.[0]!.farms as { battles: number; end: string }[]).map((f) => [f.battles, f.end]),
  ).toEqual([[0, "rule"]]);
});
