/**
 * The Farm page on the mocked backend (`docs/farm-spec.md`, P5): a farm is
 * made, set up and kept; the Food tab saves; the confirm dialog lists exactly
 * what the planner says the run uses up; and no press moves a control.
 *
 * The mock's account is the fixture's; the game's XP and rank-up tables are
 * made-up numbers in the game's shape (`levelingNow`). By default no stage
 * reads, so a farm made through the picker counts nothing; the confirm test
 * names its stage and puts food on the roster, so the planner's bill is real.
 */
import gameSurface from "../../src/gameSurface";
import { DAY_MS } from "../../src/timeUnits";
import { expect, test, type Locator, type Page } from "./fixtures";
import { acceptConfirm } from "./confirm";
import { openPage } from "./nav";
import { pageOverflow } from "./settle";
import { pickRegion, regionButton } from "./stage-picker";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";
import {
  afterCalls,
  byArg,
  DEFAULT_RESPONSES,
  defaultConfigForTest,
  dungeonRules,
  fails,
  heroRow,
  levelingNow,
  mockTauri,
  readInvokeLog,
  storeWithChampions,
  teamOf,
  trainingRules,
} from "./tauri-mock";

async function boot(page: Page, overrides: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1600, height: 1100 });
  await mockTauri(page, { overrides });
  await page.goto("/");
  await openPage(page, "Farm");
}

/** One of the Farm page's tabs. */
const tab = (page: Page, name: "Farm" | "Events" | "Food & brews") =>
  page.getByRole("tab", { name, exact: true }).click();

/** "Pick a place…" → the full picker, at once while no place is starred. */
async function openPicker(page: Page) {
  await page.getByRole("button", { name: "Pick a place…", exact: true }).click();
  return page.getByRole("dialog");
}

/** The open stage made the farm: its switch off, the place button opens the picker. */
async function pickerFromGame(page: Page) {
  await page.getByRole("switch", { name: "Use the stage and team open in the game" }).click();
  await page.getByTestId("farm-place").click();
  return page.getByRole("dialog");
}

/** A starred place, as the config keeps it. */
const star = (id: string, label: string, place: Record<string, unknown>) => ({
  id,
  label,
  hidden: false,
  place,
  round: null,
  who: null,
  numbers: null,
});
const campaign = (stage: number) => ({
  t: "stageArea",
  area: "Story",
  region: "Region1",
  difficulty: "Normal",
  stage,
  stageId: 1011000 + stage,
});
/** A place picked → the farm's settings show. */
async function newFarm(page: Page) {
  const dialog = await openPicker(page);
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await dialog.getByRole("button", { name: "Fight here" }).click();
  await expect(page.getByTestId("farm-settings")).toBeVisible();
}

/** The last saved copy of one of the page's families. */
async function lastSaved(page: Page, family: string): Promise<Record<string, unknown> | null> {
  const saves = (await readInvokeLog(page)).filter(
    (c) => c.command === "store_save_family" && c.args.family === family,
  );
  return (saves.at(-1)?.args.value as Record<string, unknown>) ?? null;
}

const box = async (l: Locator) => {
  const b = await l.boundingBox();
  return b && { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width) };
};

test("a farm is made, set up and kept", async ({ page }) => {
  await boot(page);
  await expect(
    page.getByText("Pick a place here. You can also open a stage's team selection in the game."),
  ).toBeVisible();
  await newFarm(page);

  await page.getByRole("group", { name: "Battles" }).getByRole("spinbutton").fill("20");

  // Kept: away and back, and in the store.
  await openPage(page, "Champions");
  await openPage(page, "Farm");
  await expect(page.getByTestId("farm-settings")).toBeVisible();
  const saved = await lastSaved(page, "farms");
  const farm = saved?.farm as { stop: { kind: string }[] };
  // A new farm stops after 2 losses in a row.
  expect(farm.stop.map((s) => s.kind)).toEqual([
    "allMaxLevel",
    "lossesInRow",
    "noPointsInRow",
    "battles",
  ]);
});

test("Reset puts the Run settings card back to its defaults; a stop rule has no menu", async ({
  page,
}) => {
  await boot(page);
  await newFarm(page);
  const field = (name: string) => page.getByRole("group", { name }).getByRole("spinbutton");
  await field("Battles").fill("20");
  await field("Losses in a row").fill("");
  await field("Energy for the run").fill("300");
  await expect(field("Losses in a row")).toHaveValue("");
  const stepDown = page.getByRole("switch", { name: "Cheaper stage when it does the same" });
  // On by default: turned off here, Reset turns it back on.
  await expect(stepDown).toBeChecked();
  await stepDown.click();
  await expect(stepDown).not.toBeChecked();

  // A goal brings "All leveling goals met"; a right-click on it opens no menu.
  await page.getByRole("button", { name: "Add food stock" }).click();
  await page.getByText("All leveling goals met", { exact: true }).click({ button: "right" });
  await expect(page.getByRole("menu")).toHaveCount(0);

  await page.getByRole("button", { name: "Reset the Run settings panel to defaults" }).click();
  await acceptConfirm(page, "Reset");
  await expect(field("Battles")).toHaveValue("");
  await expect(field("Losses in a row")).toHaveValue("2");
  await expect(field("Energy for the run")).toHaveValue("");
  await expect(stepDown).toBeChecked();
  const farm = (await lastSaved(page, "farms"))?.farm as { stop: { kind: string }[] };
  // The goal stays, and with it the rule that ends the farm once it is met.
  expect(farm.stop.map((s) => s.kind)).toEqual([
    "goalsMet",
    "allMaxLevel",
    "lossesInRow",
    "noPointsInRow",
  ]);
});

test("Reset puts the gear card back to its defaults and leaves the Run settings card", async ({
  page,
}) => {
  // With a sellfile: without one the card is off.
  await boot(page, { sfc_verdicts: { items: [] } });
  await newFarm(page);
  const energy = page.getByRole("group", { name: "Energy for the run" }).getByRole("spinbutton");
  await energy.fill("300");
  await energy.blur();
  const gear = page.getByTestId("farm-gear");
  const sell = gear.getByRole("switch", { name: "Sell new gear" });
  // A new farm sells by the sellfile and upgrades nothing.
  await expect(sell).toBeChecked();
  const upgrade = gear.getByRole("group", { name: "Upgrade new gear" });
  const check = gear.getByRole("switch", { name: "By sellfile" });
  const sellFirst = gear.getByRole("button", { name: "Sell and upgrade" });
  await expect(upgrade.getByRole("button", { name: "Off" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // Nothing is upgraded: no piece to ask the sellfile for, and no order.
  await expect(check).toBeDisabled();
  await expect(check).not.toBeChecked();
  await expect(sellFirst).toBeDisabled();
  // With a level both are back as they were picked.
  await upgrade.getByRole("button", { name: "+16" }).click();
  await expect(check).toBeChecked();
  await expect(sellFirst).toHaveAttribute("aria-pressed", "true");
  // Without sales there is no order either.
  await sell.click();
  await expect(sell).not.toBeChecked();
  await expect(check).toBeEnabled();
  await expect(sellFirst).toBeDisabled();

  await page
    .getByRole("button", { name: "Reset the Gear handling while farming panel to defaults" })
    .click();
  await acceptConfirm(page, "Reset");
  await expect(sell).toBeChecked();
  expect((await lastSaved(page, "farms"))?.run).toMatchObject({
    energy: 300,
    gear: {
      upgrade: { on: false, to: 8, bySellfile: true },
      sell: { on: true, order: "sellThenUpgrade" },
    },
  });
});

test("the Event Dungeon is a place only while its event runs, with that event's drops", async ({
  page,
}) => {
  const stageId = 2189030;
  const at = (won: unknown[], drops: unknown) => ({
    stages_won: won,
    leveling_now: levelingNow([{ stageId, heroXp: 15_000, teamSize: 5, energy: 20, drops }]),
    store_load_family: byArg("family", {
      farms: {
        farm: {
          id: "f1",
          place: { t: "dungeon", region: "eventDungeon", stage: 30, stageId },
          team: { members: [1], fill: "none" },
          goals: [],
          stop: [{ kind: "battles", count: 10 }],
        },
      },
    }),
  });
  const start = page.getByRole("button", { name: "Start farm…" });
  const pick = async () => {
    await page.getByTestId("farm-place").click();
    const dialog = page.getByRole("dialog");
    await dialog.getByPlaceholder(/./).first().fill("event");
    return dialog;
  };

  await boot(page, at([{ region: "Region1", difficulty: "Normal", best: 3 }], null));
  await expect(start).toBeDisabled();
  await expect(page.getByTestId("farm-brings")).toHaveCount(0);

  await boot(
    page,
    at([{ region: "EventDungeon", difficulty: "None", best: 30 }], {
      items: { Silver: 13_000, ShardAncient: 0.5 },
      gear: 49_000,
    }),
  );
  await expect(start).toBeEnabled();
  // Ten battles, Super Raid off: ten times what one win gives.
  await expect(page.getByTestId("farm-brings")).toContainText("130,000");
  await expect(page.getByTestId("farm-brings")).toContainText("≈490,000");
  const dialog = await pick();
  await expect(dialog.getByRole("slider")).toHaveAttribute("aria-valuemax", "31");
});

test("the place picker offers only the stages the account can play", async ({ page }) => {
  // Campaign 1-3 won: Kaerok Castle Normal up to its 4th stage, nothing else
  // of the campaign; a dungeon's first stage stays open.
  await boot(page, { stages_won: [{ region: "Region1", difficulty: "Normal", best: 3 }] });
  const dialog = await openPicker(page);
  // Campaign and dungeons only: no clan boss, no arena, no tower.
  await expect(dialog.locator("[aria-expanded]")).toHaveCount(2);
  await pickRegion(dialog, "Campaign", "Kaerok Castle");
  await expect(regionButton(dialog, "Sewers of Arnoc")).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Hard", exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("slider")).toHaveAttribute("aria-valuemax", "4");
  await pickRegion(dialog, "Dungeons", "Dragon's Lair");
  await expect(dialog.getByRole("slider")).toHaveCount(0);
});

test("the starred places list only what the account can play", async ({ page }) => {
  await boot(page, {
    stages_won: [{ region: "Region1", difficulty: "Normal", best: 3 }],
    get_config: {
      ...defaultConfigForTest(),
      enemies: [
        star("next", "Open stage", campaign(4)),
        star("closed", "Closed stage", campaign(5)),
        // No ladder to judge it by: a clan boss is no farm place.
        star("boss", "Clan boss", {
          t: "clanBoss",
          boss: "chimera",
          difficulty: "UltraNightmare",
          stageId: null,
        }),
      ],
    },
  });
  await page.getByRole("button", { name: "Pick a place…", exact: true }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByText("Open stage")).toBeVisible();
  await expect(menu.getByText("Closed stage")).toHaveCount(0);
  await expect(menu.getByText("Clan boss")).toHaveCount(0);
});

test("the picker goes to the stage open in the game", async ({ page }) => {
  // Minotaur stage 3, with nothing read about the stages won.
  await boot(page, { picker_stage: 2109003 });
  const dialog = await pickerFromGame(page);
  await dialog.getByRole("button", { name: "Show the game's stage" }).click();
  await expect(dialog.getByRole("slider")).toHaveAttribute("aria-valuenow", "3");
  // Go there moves the game; the pick is still to be made.
  await dialog.getByRole("button", { name: "Go there", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Opened" })).toBeVisible();
  await dialog.getByRole("button", { name: "Fight here" }).click();
  await expect(page.getByTestId("farm-settings")).toBeVisible();
  const farm = (await lastSaved(page, "farms"))?.farm;
  expect(farm).toMatchObject({ place: { stageId: 2109003 }, team: { fill: "masteries" } });
});

test("a Minotaur farm picked in the app starts on Masteries", async ({ page }) => {
  await boot(page);
  const dialog = await openPicker(page);
  await pickRegion(dialog, "Dungeons", "Minotaur's Labyrinth");
  await dialog.getByRole("button", { name: "Fight here" }).click();
  await expect(page.getByTestId("farm-settings")).toBeVisible();
  // Its scrolls go to who plays.
  expect((await lastSaved(page, "farms"))?.farm).toMatchObject({ team: { fill: "masteries" } });
});

test("a Potion Keep farm asks for the potions its stage drops", async ({ page }) => {
  // The wins come from the run played ahead: it needs the stage's tables.
  await boot(page, {
    picker_stage: 2019004,
    leveling_now: levelingNow([{ stageId: 2019004, heroXp: 1000, teamSize: 5, energy: 14 }]),
  });
  const dialog = await pickerFromGame(page);
  await dialog.getByRole("button", { name: "Show the game's stage" }).click();
  await dialog.getByRole("button", { name: "Fight here" }).click();
  await expect(page.getByTestId("farm-settings")).toBeVisible();
  const field = (name: string) => page.getByRole("group", { name, exact: true });
  // Void Keep stage 4: lesser and greater, never the superior one.
  await expect(field("Superior Void Potion")).toHaveCount(0);
  await field("Greater Void Potion").getByRole("spinbutton").fill("2");
  await field("Lesser Void Potion").getByRole("spinbutton").fill("10");
  // 10 at 1.34 a win, twice that in a Super Raid: on for a new farm. After
  // three Super Raids one normal battle may bring the last Greater one, so
  // the run plays normal ones: the fifth battle brings the tenth.
  await expect(field("Lesser Void Potion")).toContainText("≈5 wins");
  await page.getByRole("switch", { name: "Super Raid" }).click();
  await expect(field("Lesser Void Potion")).toContainText("≈8 wins");
  await expect
    .poll(async () => (await lastSaved(page, "farms"))?.farm)
    .toMatchObject({
      // It is played for its potions: food running out must not end it.
      team: { fill: "none" },
      superRaid: false,
      stop: expect.arrayContaining([
        { kind: "potionsGained", counts: { Orb_VoidMid: 2, Orb_VoidLow: 10 } },
      ]),
    });
  await expect(page.getByRole("switch", { name: "Nobody left to level" })).toBeDisabled();
  // Pre-play: Off for a new farm; a farm has no battle
  // plan, so the search stays dimmed.
  const prePlay = (name: string) =>
    page.getByRole("group", { name: "Pre-play", exact: true }).getByRole("button", { name });
  await expect(prePlay("Off")).toHaveAttribute("aria-pressed", "true");
  await expect(prePlay("Find better skill casts")).toBeDisabled();
  await prePlay("On").click();
  await expect
    .poll(async () => (await lastSaved(page, "farms"))?.farm)
    .toMatchObject({
      prePlay: "on",
    });
});

test("a stage in the game the farm cannot play is named, not shown", async ({ page }) => {
  // Campaign 1-5 open in the game, won up to 1-3.
  await boot(page, {
    picker_stage: 1011005,
    stages_won: [{ region: "Region1", difficulty: "Normal", best: 3 }],
  });
  const dialog = await openPicker(page);
  await dialog.getByRole("button", { name: "Show the game's stage" }).click();
  await expect(page.getByText(/Kaerok Castle.* is not in this list\./)).toBeVisible();
  await expect(dialog.getByRole("slider")).toHaveCount(0);
});

test("with no starred place the account can play, the picker opens at once", async ({ page }) => {
  await boot(page, {
    stages_won: [{ region: "Region1", difficulty: "Normal", best: 3 }],
    get_config: {
      ...defaultConfigForTest(),
      enemies: [star("closed", "Closed stage", campaign(5))],
    },
  });
  await expect(await openPicker(page)).toBeVisible();
  await expect(page.getByRole("menu")).toHaveCount(0);
});

test("the Food tab saves", async ({ page }) => {
  await boot(page);
  await tab(page, "Food & brews");
  // The rank grid: one row per rank, inside its card (a field's unit once
  // split into a cell of its own and pushed the grid past the page).
  const grid = page.getByTestId("farm-by-rank");
  const rows = await grid.getByRole("spinbutton").all();
  const tops = await Promise.all(rows.map(async (r) => (await r.boundingBox())!.y));
  const firstStars = await grid.getByText("★1", { exact: true }).boundingBox();
  expect(Math.abs(tops[0]! - firstStars!.y)).toBeLessThan(firstStars!.height);
  expect(new Set(tops.map(Math.round)).size).toBe(6);
  const viewport = page.viewportSize()!.width;
  expect((await grid.boundingBox())!.x + (await grid.boundingBox())!.width).toBeLessThan(viewport);
  // Five columns fit the card: nothing spills past it into a scrollbar.
  expect(await grid.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page
    .getByRole("group", { name: "Rarities" })
    .getByRole("checkbox", { name: "Common", exact: true })
    .click();
  // Mythical is fixed: never food, and its last copy always stays.
  const mythical = (group: string) =>
    page.getByRole("group", { name: group }).getByRole("checkbox", { name: "Mythical" });
  await expect(mythical("Rarities")).toBeDisabled();
  await expect(mythical("Rarities")).not.toBeChecked();
  await expect(mythical("Keep the last copy")).toBeDisabled();
  await expect(mythical("Keep the last copy")).toBeChecked();
  await page.getByRole("button", { name: "Before food" }).click();
  // Auto rank-up: only rank-up food ranks up (★1 is XP food by default).
  await expect(grid.getByRole("checkbox", { name: "Rank up ★1 food" })).toBeDisabled();
  await grid.getByRole("checkbox", { name: "Rank up ★3 food" }).click();
  await expect
    .poll(async () => {
      const food = await lastSaved(page, "foodSettings");
      const byRank = food?.byRank as Record<number, { rankUp: boolean }> | undefined;
      return (
        food && {
          rarities: food.rarities,
          first: (food.chickens as { first: boolean }).first,
          rankUp3: byRank?.[3]?.rankUp,
        }
      );
    })
    .toEqual({ rarities: ["Uncommon"], first: true, rankUp3: true });
});

/** Food as these specs plan it: ★1–★3 feed rank-ups, leveled to 10 on the
 *  way (the account default makes ★1–★2 XP food, which no plan eats yet). */
const RANK_UP_FOOD = {
  // The food sits in the collection, which the account default keeps.
  never: { collection: false },
  // Every rarity keeps its last copy: 69 below stays as the best one.
  lastCopy: ["Common", "Uncommon", "Rare", "Epic", "Legendary", "Mythical"],
  byRank: {
    1: { use: "rankUp", levelTo: 10 },
    2: { use: "rankUp", levelTo: 10 },
    3: { use: "rankUp", levelTo: 10 },
  },
};

/** A made-up stage the farm below plays: Kaerok Castle 1, two places. */
const STAGE = 1011001;
// A base form (last digit 0): the type id says the ascension, and food is unascended.
const FOOD_TYPE = 2000;

/** The farm making one ★3 from ★2 food; the
 *  roster holds three ★2 copies of one Common champion and nothing else to
 *  eat, beside a ★3 copy (69) the food rules keep as the best one. The
 *  planner ranks the first ★2 (70) up and uses up the other two. */
const PLANNED = {
  store_get: (() => {
    const store = storeWithChampions(
      [69, 70, 71, 72].map((id) => ({ id, typeId: FOOD_TYPE, name: "Food" })),
    );
    store.champions.champions = store.champions.champions.map((c) =>
      c.id >= 69 ? { ...c, grade: c.id === 69 ? 3 : 2, level: 1, skills: [] } : c,
    );
    return store;
  })(),
  hero_search: [
    ...(DEFAULT_RESPONSES.hero_search as unknown[]),
    heroRow(FOOD_TYPE, "Food", "Banner Lords", "Force", "Common"),
  ],
  leveling_now: levelingNow([{ stageId: STAGE, heroXp: 800, teamSize: 2, energy: 4 }]),
  store_load_family: byArg("family", {
    foodSettings: RANK_UP_FOOD,
    farms: {
      farm: {
        id: "f1",
        place: {
          t: "stageArea",
          area: "Story",
          region: "Region1",
          difficulty: "Normal",
          stage: 1,
          stageId: STAGE,
        },
        team: { members: [], fill: "food" },
        goals: [{ kind: "stock", grade: 3, count: 1 }],
        stop: [{ kind: "goalsMet" }],
      },
    },
  }),
};

test("a hover draws the choices it names in blue, apart from its words", async ({ page }) => {
  await boot(page);
  await tab(page, "Food & brews");
  const head = page.getByTestId("farm-by-rank").getByText("Use as", { exact: true });
  await head.locator("xpath=..").locator("svg").hover();
  const plate = page.getByRole("tooltip");
  await expect(plate).toContainText("used up when a champion of the same rank ranks up");
  const plain = await plate.evaluate((el) => getComputedStyle(el).color);
  for (const name of ["Rank-up food", "XP food", "Not food"]) {
    const mark = plate.getByText(`“${name}”`, { exact: true });
    await expect(mark).toBeVisible();
    await expect(mark).not.toHaveCSS("color", plain);
  }
});

test("The run card lists exactly what the run uses up, the dialog counts it", async ({ page }) => {
  await boot(page, PLANNED);
  // The run card, per rank (Needed, Held, Chickens, Made, Missing): one ★3
  // made from a held ★2 that eats two more held ★2.
  const ranks = page.getByTestId("farm-bill-ranks");
  await expect(ranks.getByRole("img", { name: "Chickens" })).toBeVisible();
  await expect(ranks).toHaveText(/^RankNeededHeld.?MadeMissing★310010★233000$/);
  const list = page.getByTestId("farm-used-up");
  const farms = list.getByTestId("farm-confirm-farm");
  // 70 ranks up to ★3 and uses up 71 and 72.
  await expect(farms).toHaveCount(1);
  const rankUps = farms.first().getByTestId("farm-confirm-rankups");
  await expect(rankUps).toContainText("Food");
  await expect(rankUps).not.toContainText("★");
  // The stars say the rank: ★3 once made, the food at ★2.
  const stars = (i: number) => rankUps.locator("[data-face]").nth(i).locator("svg");
  await expect(stars(0)).toHaveCount(3);
  await expect(stars(1)).toHaveCount(2);
  // Food says its name on hover; no champion card opens.
  await rankUps.locator("[data-face]").nth(1).hover();
  await expect(page.getByRole("tooltip")).toHaveText(/^Food\sI+$/);
  await expect(page.locator("[data-face-card]")).toHaveCount(0);
  // Many faces wrap: the list never scrolls sideways.
  expect(await list.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  // The rank-up row: the champion's own face, then the two it uses up.
  await expect(farms.first().locator("[data-face]")).toHaveCount(3);
  await page.getByRole("button", { name: "Start farm…" }).click();
  const dialog = page.getByRole("dialog", { name: "Start the farm?" });
  await expect(dialog.getByTestId("farm-confirm-count")).toHaveText(
    "At most 2 champions and 0 chickens",
  );
  const start = dialog.getByRole("button", { name: "Use them up and start" });
  await expect(start).toHaveClass(/destructive/i);
});

test("an energy limit that ends the run early counts only its battles", async ({ page }) => {
  // No brews: the base levels in battle alone: 95 battles, 380 energy, 3,000
  // silver. One champion takes one place, however many the stage has.
  await boot(page, {
    ...PLANNED,
    leveling_now: {
      ...PLANNED.leveling_now,
      brews: { Magic: 0, Force: 0, Spirit: 0, Void: 0 },
    },
  });
  const totals = page.getByTestId("farm-totals");
  await expect(totals).toHaveText("953803,000");
  await expect(page.getByTestId("farm-bill-cap")).toHaveCount(0);
  const energy = page.getByRole("group", { name: "Energy for the run" }).getByRole("spinbutton");
  await energy.fill("40");
  await energy.blur();
  // 40 energy pays 10 battles: the base is not at its top yet, so nothing
  // ranks up and nobody is used up.
  await expect(page.getByTestId("farm-bill-cap")).toHaveText(
    "“Energy for the run” stops the run after 10 battles. This card counts only those.",
  );
  await expect(totals).toHaveText("10400");
  await expect(page.getByTestId("farm-used-up-count")).toHaveText("0 champions");
  await page.getByRole("button", { name: "Start farm…" }).click();
  const dialog = page.getByRole("dialog", { name: "Start the farm?" });
  await expect(dialog.getByTestId("farm-confirm-count")).toHaveText("—");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  // Too little for one battle (4 energy each): the card counts nothing.
  await energy.fill("3");
  await energy.blur();
  await expect(page.getByTestId("farm-no-battle")).toHaveText(
    "“Energy for the run” pays for no battle here. One costs 4 energy.",
  );
  await expect(totals).toHaveCount(0);
  await expect(page.getByTestId("farm-brings")).toHaveCount(0);
});

test("a farm with no food slots levels and uses up nobody", async ({ page }) => {
  const farms = PLANNED.store_load_family.values.farms;
  await boot(page, {
    ...PLANNED,
    store_load_family: byArg("family", {
      foodSettings: RANK_UP_FOOD,
      farms: { farm: { ...farms.farm, team: { members: [], fill: "none" } } },
    }),
  });
  const list = page.getByTestId("farm-used-up");
  await expect(list.getByTestId("farm-confirm-farm")).toBeAttached();
  await expect(list).not.toContainText("The app cannot count this farm now.");
  await expect(list).not.toContainText("Leveled only");
  await expect(list.locator("[data-face]")).toHaveCount(0);
  // Nothing is used up: the dialog's button is the plain one.
  await page.getByRole("button", { name: "Start farm…" }).click();
  const dialog = page.getByRole("dialog", { name: "Start the farm?" });
  await expect(dialog.getByTestId("farm-confirm-count")).toHaveText("—");
  await expect(dialog.getByRole("button", { name: "Start", exact: true })).toBeVisible();
});

/** PLANNED with a full team (the stage takes two), Swap in Nobody and 70 (a
 *  ★2 Force champion at level 1) as a goal. */
function goalNobody(goal: Record<string, unknown>, more: Record<string, unknown> = {}) {
  const farms = PLANNED.store_load_family.values.farms;
  return {
    ...PLANNED,
    store_load_family: byArg("family", {
      foodSettings: RANK_UP_FOOD,
      farms: {
        farm: {
          ...farms.farm,
          team: { members: [60, 61], fill: "none" },
          goals: [{ kind: "champion", heroId: 70, ...goal }],
        },
      },
      ...more,
    }),
  };
}

test("a goal champion takes a place with Nobody swapped in: the card counts their battles", async ({
  page,
}) => {
  await boot(page, {
    ...goalNobody({ grade: 2, level: 20 }),
    leveling_now: { ...PLANNED.leveling_now, brews: { Magic: 0, Force: 0, Spirit: 0, Void: 0 } },
  });
  // 38,000 XP at 400 a battle in the place the last of the team leaves: 95
  // battles of 4 energy, never all the energy held.
  await expect(page.getByTestId("farm-totals")).toHaveText("953800");
  await expect(page.getByTestId("farm-bill-held")).toHaveCount(0);
  await expect(page.getByTestId("farm-brews-reach")).toHaveCount(0);
});

test("a rank-up short of chickens: the card counts the battles up to it, not past it", async ({
  page,
}) => {
  // ★2 level 1 → ★3 level 10, Nobody swapped in, one chicken of the two the
  // rank-up eats: the run ends at ★2's top. 38,000 XP at 400 a battle: 95
  // battles of 4 energy; the ★3 levels and the rank-up's silver are not counted.
  await boot(page, {
    ...goalNobody({ grade: 3, level: 10 }),
    leveling_now: {
      ...PLANNED.leveling_now,
      brews: { Magic: 0, Force: 0, Spirit: 0, Void: 0 },
      chickens: { 2: 1, 3: 0, 4: 0, 5: 0 },
    },
  });
  await expect(page.getByTestId("farm-totals")).toHaveText("953800");
  // What is missing still says so.
  await expect(page.getByTestId("farm-bill-ranks")).toContainText("★2");
});

test("brews that reach every rank of a goal count no battle for it", async ({ page }) => {
  // ★2 level 20 (38,000 XP) then ★3 level 10 (13,500 XP), the rank-up from
  // two chickens. Three Force brews reach ★2's top, the fourth ★3's goal.
  const farms = PLANNED.store_load_family.values.farms;
  await boot(page, {
    ...goalNobody({ grade: 3, level: 10 }),
    leveling_now: {
      ...PLANNED.leveling_now,
      brews: { Magic: 0, Force: 5, Spirit: 0, Void: 0 },
      chickens: { 2: 2, 3: 0, 4: 0, 5: 0 },
    },
    store_load_family: byArg("family", {
      foodSettings: {
        ...RANK_UP_FOOD,
        xpWasteMax: 50,
        brews: { keep: { Magic: 0, Force: 0, Spirit: 0, Void: 0 }, barrels: 0 },
      },
      farms: {
        farm: {
          ...farms.farm,
          team: { members: [60, 61], fill: "none" },
          goals: [{ kind: "champion", heroId: 70, grade: 3, level: 10 }],
        },
        run: { brews: { use: "own" } },
      },
    }),
  });
  await expect(page.getByTestId("farm-brews-reach")).toHaveText(
    "Brews alone reach every leveling goal. No battle is counted for them.",
  );
  // No battle, no energy, the rank-up's silver.
  await expect(page.getByTestId("farm-totals")).toHaveText("003,000");
  await expect(
    page.getByTestId("farm-rail").getByText("Brews", { exact: true }).locator(".."),
  ).toHaveText("Brews4");
  // The goal's own Brew stays at the rank held: three now.
  await expect(
    page.getByTestId("farm-goal-brew").locator("[data-item=HeroLevelUpItemForce]"),
  ).toHaveText("× 3");
});

test("Nobody left to level is on with the first goal, also with Nobody swapped in", async ({
  page,
}) => {
  const farms = PLANNED.store_load_family.values.farms;
  await boot(page, {
    ...PLANNED,
    store_load_family: byArg("family", {
      foodSettings: RANK_UP_FOOD,
      farms: {
        farm: { ...farms.farm, team: { members: [60, 61], fill: "none" }, goals: [], stop: [] },
      },
    }),
  });
  const nobody = page.getByRole("switch", { name: "Nobody left to level" });
  // The farm levels nobody: off, and its hover says why.
  await expect(nobody).toBeDisabled();
  await expect(nobody).not.toBeChecked();
  await page.getByRole("button", { name: "Add food stock" }).click();
  await expect(nobody).toBeEnabled();
  await expect(nobody).toBeChecked();
  await expect
    .poll(async () =>
      (
        (await lastSaved(page, "farms"))?.farm as { stop: { kind: string }[] } | undefined
      )?.stop.map((s) => s.kind),
    )
    .toEqual(["goalsMet", "allMaxLevel"]);
});

/** PLANNED with a ★1 copy (73) beside the ★2 food, 70 as a goal to ★3
 *  level 1 and two places, Swap in on `fill`; `members` take one each. */
function goalFood(fill: string, members: number[] = []) {
  const farms = PLANNED.store_load_family.values.farms;
  const store = storeWithChampions(
    [69, 70, 71, 72, 73].map((id) => ({ id, typeId: FOOD_TYPE, name: "Food" })),
  );
  store.champions.champions = store.champions.champions.map((c) =>
    c.id >= 69 ? { ...c, grade: c.id === 69 ? 3 : c.id === 73 ? 1 : 2, level: 1, skills: [] } : c,
  );
  return {
    ...PLANNED,
    store_get: store,
    leveling_now: { ...PLANNED.leveling_now, brews: { Magic: 0, Force: 0, Spirit: 0, Void: 0 } },
    store_load_family: byArg("family", {
      foodSettings: RANK_UP_FOOD,
      farms: {
        farm: {
          ...farms.farm,
          team: { members, fill },
          goals: [{ kind: "champion", heroId: 70, grade: 3, level: 1 }],
        },
      },
    }),
  };
}

test("Food for goals levels only the food the goals' rank-ups need", async ({ page }) => {
  await boot(page, goalFood("goalFood"));
  const fill = page.getByRole("group", { name: "Swap in" });
  await expect(fill.getByRole("button", { name: "Food for goals" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  // 70 to ★2's top (38,000 XP), 71 and 72 to 10 (9,000 each) before the
  // rank-up eats them, in two places at 400 a battle: 70 alone takes 95
  // battles of 4 energy, the food levels beside her; the rank-up's 3,000
  // silver. The ★1 (73) levels nowhere.
  const totals = page.getByTestId("farm-totals");
  await expect(totals).toHaveText("953803,000");
  // The rank-up row: 70, then the two it eats.
  await expect(page.getByTestId("farm-used-up").locator("[data-face]")).toHaveCount(3);
  await expect(page.getByTestId("farm-used-up-count")).toHaveText("2 champions");
  // Food levels the ★1 to 10 too (4,500 XP, 12 battles), in the place 70
  // leaves free: no battle more.
  await fill.getByRole("button", { name: "Food", exact: true }).click();
  await expect(totals).toHaveText("953803,000");
});

test("with one place free, the ★1 that Food levels costs battles", async ({ page }) => {
  // A farmer of the farm's own takes one place: 70, then 71 and 72 (23
  // battles each, a battle's 400 XP over their 9,000), one at a time.
  await boot(page, goalFood("goalFood", [60]));
  const totals = page.getByTestId("farm-totals");
  await expect(totals).toHaveText("1415643,000");
  // Food levels the ★1 to 10 too: 12 battles more.
  await page
    .getByRole("group", { name: "Swap in" })
    .getByRole("button", { name: "Food", exact: true })
    .click();
  await expect(totals).toHaveText("1536123,000");
});

test("Food for goals is offered only with a leveling goal and a free slot", async ({ page }) => {
  await boot(page, goalFood("goalFood"));
  const fill = page.getByRole("group", { name: "Swap in" });
  const goalOption = fill.getByRole("button", { name: "Food for goals" });
  await expect(goalOption).toBeEnabled();
  // The last goal goes: the farm swaps in nobody, and the option is dead.
  await page.getByTestId("farm-goals").getByRole("button", { name: "Remove all" }).click();
  await acceptConfirm(page, "Remove");
  await expect(goalOption).toBeDisabled();
  await expect(fill.getByRole("button", { name: "Nobody" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect
    .poll(
      async () =>
        ((await lastSaved(page, "farms"))?.farm as { team: { fill: string } } | undefined)?.team
          .fill,
    )
    .toBe("none");
  // A goal again, but a full team: still no free slot for food.
  await boot(page, {
    ...goalFood("none"),
    store_load_family: byArg("family", {
      foodSettings: RANK_UP_FOOD,
      farms: {
        farm: {
          ...PLANNED.store_load_family.values.farms.farm,
          team: { members: [60, 61], fill: "none" },
          goals: [{ kind: "champion", heroId: 70, grade: 3, level: 1 }],
        },
      },
    }),
  });
  await expect(goalOption).toBeDisabled();
});

test("a full team with Food on levels and uses up nobody", async ({ page }) => {
  const farms = PLANNED.store_load_family.values.farms;
  await boot(page, {
    ...PLANNED,
    store_load_family: byArg("family", {
      foodSettings: RANK_UP_FOOD,
      // The stage takes two champions.
      // New champions may be food, but there is no place for one.
      farms: {
        farm: { ...farms.farm, goals: [], team: { members: [60, 61], fill: "food" } },
        run: { newFood: true },
      },
    }),
  });
  await expect(page.getByText("Your team has no free slot. Nobody is swapped in.")).toBeVisible();
  const rail = page.getByTestId("farm-rail");
  await expect(rail.getByTestId("farm-confirm-farm")).toBeAttached();
  await expect(rail.locator("[data-face]")).toHaveCount(0);
  await expect(rail).not.toContainText("are food now");
  await startButton(page).click();
  await expect(page.getByTestId("farm-confirm-count")).toHaveText("—");
});

test("a masteries farm counts the energy until nobody lacks scrolls", async ({ page }) => {
  const stageId = 2109015;
  const store = storeWithChampions(
    [901, 902].map((id) => ({ id, typeId: FOOD_TYPE, name: "Food" })),
  );
  // Nobody else is ★6.
  store.champions.champions = store.champions.champions.map((c) => ({
    ...c,
    grade: c.id >= 901 ? 6 : 5,
    level: 50,
    masteries: [],
  }));
  await boot(page, {
    ...PLANNED,
    store_get: store,
    leveling_now: levelingNow([{ stageId, heroXp: 1000, teamSize: 5, energy: 14 }]),
    store_load_family: byArg("family", {
      farms: {
        farm: {
          id: "f1",
          place: { t: "dungeon", region: "minotaur", difficulty: "None", stage: 15, stageId },
          team: { members: [], fill: "masteries" },
          goals: [],
          superRaid: true,
          stop: [{ kind: "allMaxLevel" }, { kind: "lossesInRow", count: 2 }],
        },
      },
    }),
    mastery_scrolls: [
      { id: 901, got: { Bronze: 0, Silver: 0, Gold: 0 }, full: false },
      { id: 902, got: { Bronze: 100, Silver: 600, Gold: 860 }, full: false },
    ],
  });
  // The "nobody left" rule says what it counts on a masteries farm.
  await expect(page.getByRole("switch", { name: "Nobody lacks masteries" })).toBeChecked();
  await expect(
    page.getByRole("group", { name: "Swap in" }).getByRole("button", { name: "Masteries" }),
  ).toBeVisible();
  // 155 wins for one, 10 for the other: 165 × 14 energy, as Super Raids.
  await expect(page.getByTestId("farm-totals")).toHaveText("≈83≈2,3101006001,040");
  // A farm stored before the list gets everyone who lacks masteries, once.
  const list = page.getByTestId("farm-goals");
  await expect(list.locator("[data-face]")).toHaveCount(2);
  await expect(list).toContainText("≈155 wins");
  await expect(list).toContainText("≈2,170");
  await expect(list).toContainText("≈140");
  await expect(page.getByTestId("farm-each")).toHaveCount(0);
  const saved = async () => (await lastSaved(page, "farms"))?.farm;
  expect(await saved()).toMatchObject({ scrollsFor: [901, 902] });
  await page.getByRole("button", { name: "Start farm…" }).click();
  await expect(page.getByTestId("farm-confirm-totals")).toHaveText("≈83≈2,310");
  await page.keyboard.press("Escape");
  // One less to win scrolls for: 10 wins, and the list alone decides.
  await list.getByRole("button", { name: "Remove", exact: true }).first().click();
  await expect(page.getByTestId("farm-totals")).toHaveText("≈5≈14090");
  expect(await saved()).toMatchObject({ scrollsFor: [902] });
  await list.getByRole("button", { name: "Add all who lack masteries" }).click();
  await expect(page.getByTestId("farm-totals")).toHaveText("≈83≈2,3101006001,040");
  expect(await saved()).toMatchObject({ scrollsFor: [902, 901] });
  await expect(list.getByRole("button", { name: "Add all who lack masteries" })).toBeDisabled();
});

test("a masteries farm where nobody lacks scrolls cannot start", async ({ page }) => {
  const stageId = 2109015;
  const store = storeWithChampions([{ id: 901, typeId: FOOD_TYPE, name: "Food" }]);
  // No ★6 champion: nobody the Minotaur's scrolls help.
  store.champions.champions = store.champions.champions.map((c) => ({ ...c, grade: 5 }));
  await boot(page, {
    ...PLANNED,
    store_get: store,
    leveling_now: levelingNow([{ stageId, heroXp: 1000, teamSize: 5, energy: 14 }]),
    store_load_family: byArg("family", {
      farms: {
        farm: {
          id: "f1",
          place: { t: "dungeon", region: "minotaur", difficulty: "None", stage: 15, stageId },
          team: { members: [901], fill: "masteries" },
          goals: [],
          scrollsFor: [],
          superRaid: false,
          stop: [{ kind: "allMaxLevel" }],
        },
      },
    }),
  });
  await expect(page.getByTestId("farm-no-battle")).toHaveText(
    "Nobody is left who still needs masteries.",
  );
  await expect(page.getByTestId("farm-totals")).toHaveCount(0);
  await expect(startButton(page)).toBeDisabled();
  // The Minotaur is farmed for masteries alone.
  const rule = page.getByRole("switch", { name: "Nobody lacks masteries" });
  await expect(rule).toBeChecked();
  await expect(rule).toBeDisabled();
  const fill = page.getByRole("group", { name: "Swap in" });
  await expect(fill.getByRole("button", { name: "Masteries" })).toBeEnabled();
  await expect(fill.getByRole("button", { name: "Nobody" })).toBeDisabled();
  await expect(fill.getByRole("button", { name: "Food", exact: true })).toBeDisabled();
  await expect(fill.getByRole("button", { name: "Food for goals" })).toBeDisabled();
});

test("who has every scroll is not offered for scrolls", async ({ page }) => {
  const stageId = 2109015;
  const store = storeWithChampions(
    [901, 902].map((id) => ({ id, typeId: FOOD_TYPE, name: "Food" })),
  );
  // Both lack masteries; one only has to learn them.
  store.champions.champions = store.champions.champions.map((c) => ({
    ...c,
    grade: c.id >= 901 ? 6 : 5,
    masteries: [],
  }));
  await boot(page, {
    ...PLANNED,
    store_get: store,
    leveling_now: levelingNow([{ stageId, heroXp: 1000, teamSize: 5, energy: 14 }]),
    store_load_family: byArg("family", {
      farms: {
        farm: {
          id: "f1",
          place: { t: "dungeon", region: "minotaur", difficulty: "None", stage: 15, stageId },
          // Stored before the Minotaur was for masteries alone.
          team: { members: [], fill: "food" },
          goals: [],
          scrollsFor: [],
          superRaid: false,
          stop: [],
        },
      },
    }),
    mastery_scrolls: [
      { id: 901, got: { Bronze: 100, Silver: 600, Gold: 950 }, full: true },
      { id: 902, got: { Bronze: 100, Silver: 600, Gold: 860 }, full: false },
    ],
  });
  await page.getByRole("button", { name: "Add all who lack masteries" }).click();
  await expect(page.getByTestId("farm-goals").locator("[data-face]")).toHaveCount(1);
  await expect(page.getByTestId("farm-totals")).toHaveText("≈10≈14090");
  expect((await lastSaved(page, "farms"))?.farm).toMatchObject({
    team: { fill: "masteries" },
    scrollsFor: [902],
    stop: [{ kind: "allMaxLevel" }],
  });
});

test("a potion farm counts the energy for its potions", async ({ page }) => {
  const stageId = 2019012;
  await boot(page, {
    ...PLANNED,
    leveling_now: levelingNow([{ stageId, heroXp: 1000, teamSize: 5, energy: 10 }]),
    store_load_family: byArg("family", {
      farms: {
        farm: {
          id: "f1",
          place: { t: "dungeon", region: "voidKeep", difficulty: "None", stage: 12, stageId },
          team: { members: [], fill: "none" },
          goals: [],
          superRaid: false,
          stop: [{ kind: "potionsGained", counts: { Orb_VoidMid: 47, Orb_VoidHigh: 63 } }],
        },
      },
    }),
  });
  // 100 and 400 wins; the same wins drop both, so the farm takes 400.
  await expect(page.getByTestId("farm-totals")).toHaveText("≈400≈4,000");
  const each = page.getByTestId("farm-each");
  await expect(each).toContainText("≈1,000");
  await expect(each).toContainText("≈4,000");
});

test("a farm shows the silver and shards it brings, and what its gear sells for", async ({
  page,
}) => {
  const stageId = 2092010;
  const open = async (stop: object[]) => {
    await boot(page, {
      ...PLANNED,
      leveling_now: levelingNow([{ stageId, heroXp: 1000, teamSize: 5, energy: 20 }]),
      store_load_family: byArg("family", {
        farms: {
          farm: {
            id: "f1",
            place: { t: "dungeon", region: "spider", difficulty: "Hard", stage: 10, stageId },
            team: { members: [1], fill: "none" },
            goals: [],
            superRaid: false,
            stop,
          },
        },
      }),
    });
    return page.getByTestId("farm-brings");
  };
  // A silver target: 10 wins at 14,860 silver each.
  const target = await open([{ kind: "silverGained", count: 148_600 }]);
  await expect(page.getByTestId("farm-totals")).toHaveText("≈10≈200");
  await expect(page.getByTestId("farm-each")).toContainText("148,600");
  await expect(target).toContainText("≈148,600");
  await expect(target).toContainText("≈0.05");
  await expect(target).toContainText("If you sell the gear that drops≈710,480");
  // Nothing to count by: the 120 energy held pays 6 wins.
  const held = await open([{ kind: "lossesInRow", count: 2 }]);
  await expect(page.getByText("With the energy you hold now:")).toBeVisible();
  await expect(page.getByTestId("farm-totals")).toHaveText("≈6≈120");
  await expect(held).toContainText("≈89,160");
});

test("a farm the game cannot count uses up nobody", async ({ page }) => {
  await boot(page);
  await newFarm(page);

  await page.getByRole("button", { name: "Start farm…" }).click();
  const dialog = page.getByRole("dialog", { name: "Start the farm?" });
  await expect(dialog).toBeVisible();
  // Nobody on the farm: no stage of it reads.
  await expect(dialog).toContainText("The app cannot count this farm now.");
  await expect(dialog.locator("[data-face]")).toHaveCount(0);
  // Nothing is used up: the button is not the red one.
  const start = dialog.getByRole("button", { name: "Start", exact: true });
  await expect(start).not.toHaveClass(/destructive/i);
  await start.click();
  await expect(dialog).toHaveCount(0);
  // The run starts and finds no food to play with: that farm ends short.
  // A start opens Runs, where the run then stands as the newest row.
  await expect(page.getByRole("tab", { name: "Runs", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("the events card shows each event's milestones", async ({ page }) => {
  // A made-up tournament: 400 points so far, three milestones.
  await boot(page, {
    // A farm: the Run settings card, which lists the picks, shows with one.
    store_load_family: PLANNED.store_load_family,
    events_now: [
      {
        id: 9,
        title: "Made-up Tournament",
        state: "Running",
        startsAt: null,
        endsAt: null,
        points: 400,
        milestones: [
          { id: 1, points: 250, rewards: [{ kind: "resource", id: 2, count: 1000 }] },
          { id: 2, points: 600, rewards: [{ kind: "item", id: 5, count: 1 }] },
          // A champion as the prize: Kael, of the mocked corpus.
          { id: 3, points: 1200, rewards: [{ kind: "hero", id: 1001, count: 1 }] },
        ],
        rules: [],
        farmable: true,
      },
      {
        // Announced, not running: behind the Past and coming tile.
        id: 10,
        title: "Made-up Coming Event",
        state: "Teaser",
        startsAt: Date.now() + DAY_MS,
        endsAt: Date.now() + 4 * DAY_MS,
        points: 0,
        milestones: [],
        rules: [],
        farmable: false,
      },
    ],
  });
  await tab(page, "Events");
  await expect(page.getByTestId("farm-event")).toHaveCount(1);
  await expect(page.getByTestId("farm-event-other")).toHaveCount(0);
  // One event: no line; a second listed is set apart by a thin one.
  await expect(page.getByTestId("farm-event-divider")).toHaveCount(0);
  await page.getByRole("button", { name: "Past and coming events" }).click();
  await expect(page.getByTestId("farm-event-other")).toContainText("Made-up Coming Event");
  await expect(page.getByTestId("farm-event-divider")).toHaveCount(1);
  await expect(page.getByTestId("farm-event-other")).toContainText("Starts");
  await page.getByRole("button", { name: "Past and coming events" }).click();
  const event = page.getByTestId("farm-event");
  // Collapsed at first: one short tile per milestone, its rewards beside it.
  await expect(event.getByRole("button", { name: /^250 / })).toBeVisible();
  await expect(event.getByRole("button", { name: /^1,200 / })).toBeVisible();
  // A milestone already reached is no stop: its tile cannot be picked.
  await expect(event.getByRole("button", { name: /^250 / })).toBeDisabled();
  await expect(event.getByRole("button", { name: /^600 / })).toBeEnabled();
  await page.getByRole("button", { name: "Show to scale" }).click();
  await expect(event).toHaveCount(1);
  await expect(event).toContainText("Made-up Tournament");
  await expect(event).toContainText("400 points");
  for (const n of [1, 2, 3])
    await expect(event.getByText(`Milestone ${n}`, { exact: true })).toBeVisible();
  await expect(event.getByText("Reached")).toHaveCount(1);
  // Each tile holds its words, and none spills over the title above them.
  const title = await event.getByText("Made-up Tournament").boundingBox();
  for (const n of [1, 2, 3]) {
    const tile = event.getByRole("button", { name: new RegExp(`^Milestone ${n}\\b`) });
    const fits = await tile.evaluate(
      (el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight,
    );
    expect(fits, `milestone ${n} holds its text`).toBe(true);
    const box = await tile.boundingBox();
    expect(box!.y).toBeGreaterThanOrEqual(title!.y + title!.height);
  }
  // Each reward shows the game's picture of it, named on the picture.
  await expect(event.locator("img[src]")).toHaveCount(3);
  await event.locator("img[src]").nth(1).hover();
  await expect(page.getByRole("tooltip").filter({ hasText: "Live Arena Refill" })).toBeVisible();
  // A champion is her portrait: it opens her card, named by the corpus.
  await event.locator("img[src]").nth(2).hover();
  const card = page.locator('[data-face-card="kind:identity"]');
  await expect(card).toContainText("Kael");
  await page.mouse.move(0, 0);
  await expect(card).toHaveCount(0);
  // The tiles fit under the line without scrolling, none over another.
  const track = event.getByTestId("farm-event-track");
  expect(await track.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  const boxes = await Promise.all(
    [1, 2, 3].map((n) =>
      event.getByRole("button", { name: new RegExp(`^Milestone ${n}\\b`) }).boundingBox(),
    ),
  );
  for (let i = 1; i < boxes.length; i++)
    expect(boxes[i]!.x).toBeGreaterThanOrEqual(boxes[i - 1]!.x + boxes[i - 1]!.width);
  // Each tile says its gap to the milestone before.
  await expect(event.getByText("+600", { exact: true })).toBeVisible();
  // Nothing is picked until a tile is clicked.
  const tile3 = event.getByRole("button", { name: /^Milestone 3\b/ });
  const picks = page.getByTestId("farm-run-picks");
  await expect(event.getByRole("button", { pressed: true })).toHaveCount(0);
  await tab(page, "Farm");
  await expect(picks).toHaveText("No target picked");
  // A pick is kept on the run and listed on the Run settings card; a click on it
  // again drops it.
  await tab(page, "Events");
  await tile3.click();
  await expect(tile3).toHaveAttribute("aria-pressed", "true");
  await tab(page, "Farm");
  await expect(picks).toContainText("Made-up Tournament: 1,200 points");
  const goals = async () =>
    ((await lastSaved(page, "farms"))?.run as { eventGoals: unknown[] } | undefined)?.eventGoals;
  await expect.poll(goals).toEqual([{ eventId: 9, points: 1200 }]);
  await tab(page, "Events");
  await tile3.click();
  await expect(tile3).toHaveAttribute("aria-pressed", "false");
  await expect.poll(goals).toEqual([]);
  // The Run settings card's ✕ drops a pick too.
  await tile3.click();
  await tab(page, "Farm");
  await picks.getByRole("button", { name: "Drop this target" }).click();
  await expect(picks).toHaveText("No target picked");
  await tab(page, "Events");
  await expect(tile3).toHaveAttribute("aria-pressed", "false");
  // Any number is a target too; no tile is lit for it.
  const field = event.getByPlaceholder("No target");
  await field.fill("900");
  await field.blur();
  await expect.poll(goals).toEqual([{ eventId: 9, points: 900 }]);
  await expect(event.getByRole("button", { pressed: true })).toHaveCount(0);
  await tab(page, "Farm");
  await expect(picks).toContainText("Made-up Tournament: 900 points");
});

test("an event without milestones shows its points and takes a target", async ({ page }) => {
  await boot(page, {
    // A farm: the Run settings card, which lists the picks, shows with one.
    store_load_family: PLANNED.store_load_family,
    events_now: [
      {
        id: 12,
        title: "Made-up Path",
        state: "Running",
        startsAt: null,
        endsAt: null,
        points: 70,
        milestones: [],
        rules: [],
        farmable: false,
      },
    ],
  });
  await tab(page, "Events");
  const event = page.getByTestId("farm-event");
  await expect(event).toContainText("Made-up Path");
  await expect(event).toContainText("70 points");
  await event.getByPlaceholder("No target").fill("500");
  await event.getByPlaceholder("No target").blur();
  await tab(page, "Farm");
  await expect(page.getByTestId("farm-run-picks")).toContainText("Made-up Path: 500 points");
});

/** A made-up running event: no points yet, two milestones. */
const event = (id: number, title: string, rules: unknown[]) => ({
  id,
  title,
  state: "Running",
  startsAt: null,
  endsAt: null,
  points: 0,
  milestones: [
    { id: 801, points: 10, rewards: [] },
    { id: 802, points: 20, rewards: [] },
  ],
  rules,
  farmable: true,
});

/** PLANNED with its ticked farm also ending at milestone 2 of `eventId`. */
function plannedTo(eventId: number, events: unknown[]) {
  const { farm } = PLANNED.store_load_family.values.farms;
  return {
    ...PLANNED,
    events_now: events,
    store_load_family: byArg("family", {
      foodSettings: RANK_UP_FOOD,
      farms: {
        farm: { ...farm, stop: [...farm.stop, { kind: "eventPoints", eventId, milestone: 2 }] },
      },
    }),
  };
}

test("the battles to a milestone are counted for a farm that scores there", async ({ page }) => {
  // A Champion Training-like tournament: the ticked farm's food levels and
  // ranks up, so its plan scores.
  await boot(page, plannedTo(9, [event(9, "Made-up Training", trainingRules())]));
  await tab(page, "Events");
  const card = page.getByTestId("farm-event");
  await page.getByRole("button", { name: "Show to scale" }).click();
  await expect(
    card
      .getByText(/^≈\d+ battles$/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  await expect(card.getByText(/^Battles counted for /)).toBeVisible();
  await tab(page, "Farm");

  // The farm's own stop rule says the same, with the event and its milestone.
  const stop = page.getByTestId("farm-stop-event");
  await expect(stop).toContainText("Made-up Training");
  await expect(stop).toContainText("Milestone 2: 20 points");
  await expect(stop).toContainText("0 of 20 points");
  await expect(stop).toContainText(/Reaches it after ≈\d+ battles/);

  await expect(page.getByTestId("farm-confirm-milestone")).toHaveText(
    /^Made-up Training: milestone 2 after ≈\d+ battles$/,
  );

  // The milestone ends the run before the plan does: the card counts the
  // battles up to it, as the start dialog does.
  const numbers = async (id: string) =>
    (await page.getByTestId(id).innerText()).match(/[\d,]+/g)?.slice(0, 2);
  const onCard = await numbers("farm-totals");
  await page.getByRole("button", { name: "Start farm…" }).click();
  await expect(page.getByTestId("farm-confirm-totals")).toBeVisible();
  expect(await numbers("farm-confirm-totals")).toEqual(onCard);
});

test("a picked milestone ends the farm when it scores in its event", async ({ page }) => {
  // The farm names no event; the milestone picked on the card ends it.
  const farms = (PLANNED.store_load_family.values as { farms: { run?: object } }).farms;
  await boot(page, {
    ...PLANNED,
    events_now: [event(9, "Made-up Training", trainingRules())],
    store_load_family: byArg("family", {
      foodSettings: RANK_UP_FOOD,
      farms: { ...farms, run: { ...farms.run, eventGoals: [{ eventId: 9, points: 20 }] } },
    }),
  });
  await tab(page, "Events");
  const card = page.getByTestId("farm-event");
  await page.getByRole("button", { name: "Show to scale" }).click();
  await expect(card.getByRole("button", { name: /^Milestone 2\b/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await tab(page, "Farm");
  await expect(page.getByTestId("farm-confirm-milestone")).toHaveText(
    /^Made-up Training: 20 points after ≈\d+ battles$/,
  );
});

test("a farm that stops in an event not started yet waits for its start", async ({ page }) => {
  // An announced tournament: listed with its start, no milestones yet.
  const startsAt = Date.now() + 2 * DAY_MS;
  await boot(
    page,
    plannedTo(12, [
      { ...event(12, "Made-up Coming", []), state: "Announced", startsAt, milestones: [] },
    ]),
  );
  const waiting = page.getByTestId("farm-event-waiting");
  await expect(waiting).toContainText("Waits for Made-up Coming.");
  await expect(waiting).toContainText("Starts");
  // The start as the app stamps a time: its date and its clock.
  const stamp = await page.evaluate(
    (ms) =>
      new Date(ms).toLocaleString([], {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }),
    startsAt,
  );
  await expect(waiting).toContainText(stamp);
  const start = page.getByRole("button", { name: "Start farm…" });
  await expect(start).toBeDisabled();
  // It waits in the card that holds the start.
  await expect(
    page.getByTestId("farm-rail").getByText("What the run needs", { exact: true }),
  ).toBeVisible();
  await expect(page.getByTestId("farm-rail").getByTestId("farm-event-waiting")).toBeVisible();
});

test("a pick whose points the event has reached is dropped from the store", async ({ page }) => {
  const farms = (PLANNED.store_load_family.values as { farms: { run?: object } }).farms;
  await boot(page, {
    ...PLANNED,
    // 20 points are reached: its pick goes; the other event's pick stays.
    events_now: [
      { ...event(9, "Made-up Training", trainingRules()), points: 20 },
      event(11, "Made-up Other", trainingRules()),
    ],
    store_load_family: byArg("family", {
      foodSettings: RANK_UP_FOOD,
      farms: {
        ...farms,
        run: {
          ...farms.run,
          eventGoals: [
            { eventId: 9, points: 20 },
            { eventId: 11, points: 20 },
          ],
        },
      },
    }),
  });
  await expect
    .poll(
      async () => ((await lastSaved(page, "farms"))?.run as { eventGoals: unknown[] })?.eventGoals,
    )
    .toEqual([{ eventId: 11, points: 20 }]);
});

test("a farm is set to Best move and kept so", async ({ page }) => {
  await boot(page);
  await newFarm(page);
  await page
    .getByRole("group", { name: "Battle mode" })
    .getByRole("button", { name: "Best move" })
    .click();
  await expect
    .poll(async () => ((await lastSaved(page, "farms"))?.farm as { way?: string })?.way)
    .toBe("best");
});

test("a dungeon event no farm scores in counts no battles", async ({ page }) => {
  await boot(page, { events_now: [event(11, "Made-up Divers", dungeonRules("MadeUpCave"))] });
  await tab(page, "Events");
  const card = page.getByTestId("farm-event");
  await page.getByRole("button", { name: "Show to scale" }).click();
  await expect(card.getByRole("button", { name: /^Milestone 1\b/ })).toBeVisible();
  // No farm scores there yet, so no tile counts battles.
  await expect(card.getByText(/^≈\d+ battles$/).filter({ visible: true })).toHaveCount(0);
});

test("a farm whose place scores nothing in its event is warned", async ({ page }) => {
  // The farm plays a campaign stage; the event pays for battles in a dungeon.
  await boot(page, plannedTo(11, [event(11, "Made-up Divers", dungeonRules("MadeUpCave"))]));
  await expect(page.getByTestId("farm-stop-event")).toContainText(
    "This farm scores no points in this event.",
  );
  await expect(page.getByTestId("farm-confirm-milestone")).toHaveText(
    "Made-up Divers: this farm does not reach milestone 2",
  );
});

/** The farm above, playing what the game has open; `open`: its stage and team. */
const fromGame = (open: { stage: number | null; squad: number[] }, farm: object = {}) => ({
  ...PLANNED,
  picker_stage: open.stage,
  picker_squad: open.squad,
  store_load_family: byArg("family", {
    foodSettings: RANK_UP_FOOD,
    farms: {
      farm: { ...PLANNED.store_load_family.values.farms.farm, fromGame: true, ...farm },
    },
  }),
});
const startButton = (page: Page) => page.getByRole("button", { name: "Start farm…" });
const savedFarm = async (page: Page) => (await lastSaved(page, "farms"))?.farm;

test("a stage open in the game makes the farm, and its team plays as it stands", async ({
  page,
}) => {
  await boot(page, {
    ...PLANNED,
    store_load_family: null,
    picker_stage: 1011002,
    picker_squad: [69, 70],
  });
  const own = page.getByRole("switch", { name: "Use the stage and team open in the game" });
  await expect(own).toBeChecked();
  await expect(page.getByTestId("farm-settings")).toContainText("Team in the game");
  await expect(page.getByTestId("farm-settings").locator("[data-face]")).toHaveCount(2);
  await expect(startButton(page)).toBeEnabled();
  // The first edit stores it; the game's team is never stored.
  await page.getByRole("group", { name: "Battles" }).getByRole("spinbutton").fill("20");
  await expect
    .poll(() => savedFarm(page))
    .toMatchObject({
      fromGame: true,
      place: { stageId: 1011002 },
      team: { members: [], fill: "none" },
    });
});

test("the champions who stay are picked on the game's team", async ({ page }) => {
  await boot(page, fromGame({ stage: 1011002, squad: [69, 70] }));
  const card = page.getByTestId("farm-settings");
  // Nobody is level 60, so nobody stays yet.
  await expect(card).toContainText("Click the champions who stay.");
  await expect(startButton(page)).toBeDisabled();
  await card.locator("[data-face]").first().click();
  await expect(card).toContainText("Staying: 1.");
  await expect(startButton(page)).toBeEnabled();
  // The place and team set up in the app stay stored.
  await expect
    .poll(() => savedFarm(page))
    .toMatchObject({ stays: { 69: true }, place: { stageId: STAGE }, team: { members: [] } });
});

test("at the Minotaur who needs no scrolls stays, and somebody always does", async ({ page }) => {
  const stageId = 2109015;
  const ids = [901, 902, 903];
  const store = storeWithChampions(ids.map((id) => ({ id, typeId: FOOD_TYPE, name: "Food" })));
  // Three level 60 champions short of masteries; one has every scroll.
  store.champions.champions = store.champions.champions.map((c) => ({
    ...c,
    grade: c.id >= 901 ? 6 : 5,
    level: c.id >= 901 ? 60 : 50,
    masteries: [],
  }));
  const none = { Bronze: 0, Silver: 0, Gold: 0 };
  const open = (squad: number[], scrollsFor: number[] = []) => ({
    ...fromGame({ stage: stageId, squad }, { scrollsFor }),
    store_get: store,
    leveling_now: levelingNow([{ stageId, heroXp: 1000, teamSize: 5, energy: 14 }]),
    mastery_scrolls: [
      { id: 901, got: none, full: false },
      { id: 902, got: none, full: true },
      { id: 903, got: none, full: false },
    ],
  });
  // The pin is the only svg on a face: its badges are pictures.
  const pinned = (n: number) =>
    page.getByTestId("farm-settings").locator("[data-face]").nth(n).locator("svg");
  await boot(page, open([901, 902, 903]));
  await expect(page.getByTestId("farm-settings")).toContainText("Staying: 1.");
  await expect(pinned(1)).toBeVisible();
  await expect(startButton(page)).toBeEnabled();
  // All are listed as the team's, without being picked; the one who is done says so.
  await expect(page.getByTestId("farm-goals").getByText("in the team")).toHaveCount(3);
  await expect(page.getByTestId("farm-goals").getByText("Has every scroll")).toHaveCount(1);
  // The list keeps the order they play in: the team's, then the picked ones.
  const rows = page.getByTestId("farm-goals").locator("[data-face]");
  await boot(page, open([901, 902], [903, 901]));
  await expect(page.getByTestId("farm-goals").getByText("in the team")).toHaveCount(2);
  await expect(rows).toHaveCount(3);
  await expect(
    page
      .getByTestId("farm-goals")
      .getByText(/in the team|wins/)
      .first(),
  ).toHaveText("in the team");
  // All still lack scrolls: one is pinned all the same.
  await boot(page, open([901, 903]));
  await expect(page.getByTestId("farm-settings")).toContainText("Staying: 1.");
  await expect(startButton(page)).toBeEnabled();
});

test("at the Minotaur the farm waits until the team's scrolls are read", async ({ page }) => {
  const stageId = 2109015;
  const store = storeWithChampions(
    [901, 902].map((id) => ({ id, typeId: FOOD_TYPE, name: "Food" })),
  );
  store.champions.champions = store.champions.champions.map((c) => ({
    ...c,
    grade: 6,
    level: 60,
    masteries: [],
  }));
  const got = { Bronze: 0, Silver: 0, Gold: 0 };
  await boot(page, {
    ...fromGame({ stage: stageId, squad: [901, 902] }),
    store_get: store,
    leveling_now: levelingNow([{ stageId, heroXp: 1000, teamSize: 5, energy: 14 }]),
    // The first reads fail.
    mastery_scrolls: afterCalls(2, fails("no answer"), [
      { id: 901, got, full: false },
      { id: 902, got, full: true },
    ]),
  });
  const card = page.getByTestId("farm-settings");
  await expect(card).toContainText("Reading the team's mastery scrolls…");
  await expect(startButton(page)).toBeDisabled();
  // No number while it is not known who plays: it would be wrong, then jump.
  await expect(page.getByTestId("farm-totals")).toHaveCount(0);
  await expect(page.getByTestId("farm-brings")).toHaveCount(0);
  const controls = () =>
    page
      .getByRole("button")
      .evaluateAll((all) =>
        all
          .filter((e) => e.checkVisibility({ visibilityProperty: true }))
          .map((e) => [e.getBoundingClientRect().x, e.getBoundingClientRect().y]),
      );
  const before = await controls();
  // It asks again by itself.
  await expect(card).toContainText("Staying: 1.", { timeout: PLAYWRIGHT_TIMEOUTS.navigation });
  await expect(startButton(page)).toBeEnabled();
  await expect(page.getByTestId("farm-totals")).toBeVisible();
  // And no control moved.
  expect(await controls()).toEqual(before);
});

test("without a team selection open in the game the farm cannot start", async ({ page }) => {
  await boot(page, fromGame({ stage: null, squad: [] }));
  await expect(
    page.getByRole("button", { name: "Open a stage's team selection in the game." }),
  ).toBeDisabled();
  await expect(startButton(page)).toBeDisabled();
  // Off again, the farm's own place is back.
  await page.getByRole("switch", { name: "Use the stage and team open in the game" }).click();
  await expect(page.getByRole("button", { name: /Kaerok Castle/ })).toBeEnabled();
  await expect(startButton(page)).toBeEnabled();
});

test("the drops to gain are the open stage's, and none while no stage is open", async ({
  page,
}) => {
  const place = { t: "dungeon", region: "sandDevil", stage: 25, stageId: 2169025 };
  await boot(page, fromGame({ stage: null, squad: [] }, { place }));
  await expect(startButton(page)).toBeDisabled();
  const drops = page.getByText("Drops gained", { exact: true });
  await expect(drops).toHaveCount(0);
  // Off, the farm plays its own place: that one's drops.
  await page.getByRole("switch", { name: "Use the stage and team open in the game" }).click();
  await expect(drops).toBeVisible();
  await expect(page.getByRole("group", { name: "Chaos Dust", exact: true })).toBeVisible();
});

test("an emptied flasks or gems field is no limit", async ({ page }) => {
  await boot(page, PLANNED);
  for (const name of ["Energy flasks", "Gems for the run"]) {
    const field = page.getByRole("group", { name }).getByRole("spinbutton");
    await expect(field).toHaveValue("0");
    await field.fill("");
    await field.blur();
    await expect(field).toHaveAttribute("placeholder", "No limit");
  }
  await expect
    .poll(async () => (await lastSaved(page, "farms"))?.run)
    .toMatchObject({ refill: { flasks: null, gems: null } });
});

test("teams built for the farm's place head the list, and Farm there moves the farm", async ({
  page,
}) => {
  const team = (name: string, stage: number, area = campaign(stage) as object) => ({
    ...(teamOf([69], { name }) as object),
    battle: { place: area, plan: [] },
  });
  await boot(page, {
    ...PLANNED,
    store_get: {
      ...PLANNED.store_get,
      teams: {
        groups: [],
        order: ["far", "away", "here"],
        teams: {
          far: team("Far team", 5),
          away: team("Away team", 2),
          here: team("Home team", 1),
        },
      },
    },
    stages_won: [{ region: "Region1", difficulty: "Normal", best: 2 }],
  });
  const card = page.getByTestId("farm-settings");
  const pick = async (name: string) => {
    await card.getByRole("button", { name: /^(Use a saved team|Saved team: )/ }).click();
    await page.getByRole("menuitem").filter({ hasText: name }).click();
  };
  await card.getByRole("button", { name: "Use a saved team" }).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByText("Built for this place")).toBeVisible();
  await expect(menu.getByRole("menuitem").first()).toContainText("Home team");
  await menu.getByRole("menuitem").first().click();
  await expect(card).toContainText("Built for this place");
  const there = card.getByRole("button", { name: "Farm there" });
  await expect(there).toBeHidden();
  // Won up to stage 2: stage 5 cannot be farmed.
  await pick("Far team");
  await expect(there).toBeDisabled();
  await pick("Away team");
  await there.click();
  await expect(card).toContainText("Built for this place");
  await expect.poll(() => savedFarm(page)).toMatchObject({ place: { stageId: 1011002 } });
});

test("a press never moves a control on the Farm page", async ({ page }) => {
  await boot(page);
  await newFarm(page);
  const watched = {
    fill: page.getByText("Swap in", { exact: true }),
    stopTitle: page.getByText("Stop when", { exact: true }),
    losses: page.getByText("Losses in a row", { exact: true }),
    billTitle: page.getByText("What the run needs", { exact: true }),
  };
  const read = async () =>
    Object.fromEntries(
      await Promise.all(Object.entries(watched).map(async ([k, l]) => [k, await box(l)])),
    );
  const before = await read();
  // Slots without food keep the goals: brews level them.
  const slots = page.getByRole("group", { name: "Swap in" });
  const take = (name: string) => slots.getByRole("button", { name, exact: true }).first().click();
  // Only the Minotaur has Masteries.
  await expect(slots.getByRole("button", { name: "Masteries", exact: true })).toHaveCount(0);
  await take("Nobody");
  await expect(page.getByTestId("farm-goals")).toBeVisible();
  expect(await read()).toEqual(before);
  await take("Food");
  expect(await read()).toEqual(before);

  // Start farm… and a dialog let go move nothing on the Run settings card. The run
  // itself holds still in farm-run.spec.ts.
  const run = {
    start: page.getByRole("button", { name: "Start farm…" }),
    gear: page.getByText("Gear handling while farming", { exact: true }),
  };
  const readRun = async () =>
    Object.fromEntries(
      await Promise.all(Object.entries(run).map(async ([k, l]) => [k, await box(l)])),
    );
  const idle = await readRun();
  await run.start.click();
  await page
    .getByRole("dialog", { name: "Start the farm?" })
    .getByRole("button", { name: "Cancel" })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await readRun()).toEqual(idle);
});

test("the tabs and The run card stay in view while the settings scroll", async ({ page }) => {
  await boot(page, PLANNED);
  await page.setViewportSize({ width: 1400, height: 500 });
  const tabs = page.getByRole("tablist", { name: "Farm views" });
  const start = page.getByRole("button", { name: "Start farm…" });
  const before = await box(tabs);
  // The pinned band takes no room of its own: the tabs stand at the page's padding.
  const gap = await tabs.evaluate((el) => {
    let host = el.parentElement!;
    while (getComputedStyle(host).overflowY !== "auto") host = host.parentElement!;
    const pad = parseFloat(getComputedStyle(host).paddingTop);
    return el.getBoundingClientRect().top - host.getBoundingClientRect().top - pad;
  });
  expect(Math.round(gap)).toBe(0);
  await page.getByText("Gear handling while farming", { exact: true }).scrollIntoViewIfNeeded();
  await page.mouse.move(400, 300);
  await page.mouse.wheel(0, 3000);
  await expect(page.getByText("Place and team", { exact: true })).not.toBeInViewport();
  expect(await box(tabs)).toEqual(before);
  // Not under the tabs.
  await expect(start).toBeInViewport({ ratio: 1 });
  await start.click({ trial: true });
});

test("The run card ends at the window's bottom, its list scrolls inside", async ({ page }) => {
  const farms = PLANNED.store_load_family.values.farms;
  const store = storeWithChampions(
    Array.from({ length: 400 }, (_, i) => ({ id: 1000 + i, typeId: FOOD_TYPE, name: "Food" })),
  );
  store.champions.champions = store.champions.champions.map((c) =>
    c.id >= 1000 ? { ...c, grade: 2, level: 1, skills: [] } : c,
  );
  await boot(page, {
    ...PLANNED,
    store_get: store,
    store_load_family: byArg("family", {
      foodSettings: RANK_UP_FOOD,
      farms: { farm: { ...farms.farm, goals: [{ kind: "stock", grade: 3, count: 100 }] } },
    }),
  });
  // Wide enough for the rail beside two lanes of settings.
  await page.setViewportSize({ width: 1600, height: 760 });
  const list = page.getByTestId("farm-used-up").locator("xpath=..");
  await expect.poll(() => list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  const bottom = async () => {
    const rail = await page.getByTestId("farm-rail").boundingBox();
    return rail!.y + rail!.height;
  };
  await expect.poll(bottom).toBeLessThanOrEqual(760);
});

test("a champion's menu marks them Keep with a tag of the app", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1100 });
  await mockTauri(page);
  await page.goto("/");
  await openPage(page, "Champions");
  await page.getByRole("row").filter({ hasText: "Kael" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Food mark" }).click();
  await page.getByRole("menuitem", { name: /^Keep/ }).click();
  // The first Keep mark makes its tag, puts it on Kael (60) and remembers it.
  await expect
    .poll(async () => {
      const w = (await readInvokeLog(page)).filter((c) => c.command === "store_save_tags").pop();
      const tags = w?.args.tags as
        | {
            list: { id: number; label: string }[];
            champions: Record<string, number[]>;
            marks: { keep: number | null };
          }
        | undefined;
      const keep = tags?.list.find((x) => x.label === "Keep");
      return (
        keep && {
          on: tags!.champions["60"]?.includes(keep.id),
          tag: tags!.marks.keep === keep.id,
        }
      );
    })
    .toEqual({ on: true, tag: true });
});

test("Food now is a panel that counts and lists who a run may use up", async ({ page }) => {
  await boot(page, PLANNED);
  await tab(page, "Food & brews");
  // 70–72 are food; 69, the best copy, is the last copy the rules keep.
  await expect(page.getByTestId("farm-food-count")).toHaveText("3 champions");
  await expect(page.getByTestId("farm-food-list").locator("xpath=./div/*")).toHaveCount(3);
});

/** Food of three kinds, ranks and rarities, no farm: Alpha (Common) ★3 and
 *  a ★2 at level 20, Brute (Rare) ★1, Cleric (Uncommon) ★2 at level 1. */
const MIXED_FOOD = (() => {
  const kinds = [
    { id: 80, typeId: 2000, name: "Alpha", grade: 3, level: 1 },
    { id: 81, typeId: 2100, name: "Brute", grade: 1, level: 1 },
    { id: 82, typeId: 2200, name: "Cleric", grade: 2, level: 1 },
    { id: 83, typeId: 2000, name: "Alpha", grade: 2, level: 20 },
  ];
  const store = storeWithChampions(kinds);
  store.champions.champions = store.champions.champions.map((c) => {
    const k = kinds.find((x) => x.id === c.id);
    return k ? { ...c, grade: k.grade, level: k.level, skills: [] } : c;
  });
  return {
    store_get: store,
    hero_search: [
      ...(DEFAULT_RESPONSES.hero_search as unknown[]),
      heroRow(2000, "Alpha", "Banner Lords", "Force", "Common"),
      heroRow(2100, "Brute", "Banner Lords", "Magic", "Rare"),
      heroRow(2200, "Cleric", "Banner Lords", "Spirit", "Uncommon"),
    ],
    store_load_family: byArg("family", {
      foodSettings: {
        never: { collection: false },
        rarities: ["Common", "Uncommon", "Rare"],
        lastCopy: [],
        byRank: { 1: { use: "xp" }, 2: { use: "xp" }, 3: { use: "xp" } },
      },
    }),
  };
})();

/** The Food now list's faces by name, top left to bottom right. */
async function foodOrder(page: Page) {
  return page
    .getByTestId("farm-food-list")
    .getByRole("option")
    .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
}

test("Food now sorts in the in-game order, by rank or by rarity", async ({ page }) => {
  await boot(page, MIXED_FOOD);
  await tab(page, "Food & brews");
  const list = page.getByTestId("farm-food-list");
  await expect(list.getByRole("option")).toHaveCount(4);
  // In-game order (the default) — the game's By Rank: stars, then level before rarity.
  await expect.poll(() => foodOrder(page)).toEqual(["Alpha", "Alpha", "Cleric", "Brute"]);
  const sort = page.getByRole("button", { name: "Sort by" });
  await sort.click();
  await page.getByRole("menuitem", { name: "Rank", exact: true }).click();
  // ★3, then the ★2s by rarity, then ★1.
  await expect.poll(() => foodOrder(page)).toEqual(["Alpha", "Cleric", "Alpha", "Brute"]);
  await sort.click();
  await page.getByRole("menuitem", { name: "Rarity", exact: true }).click();
  await expect.poll(() => foodOrder(page)).toEqual(["Brute", "Cleric", "Alpha", "Alpha"]);
  // Each face wears its stars and opens no champion card on hover.
  await list.getByRole("option").first().hover();
  await expect(list.getByRole("option").first().locator("svg").first()).toBeVisible();
  await expect(page.getByRole("tooltip")).toHaveCount(0);
});

test("Food now walks by key; Shift widens, Ctrl+A takes all", async ({ page }) => {
  await boot(page, MIXED_FOOD);
  await tab(page, "Food & brews");
  const list = page.getByTestId("farm-food-list");
  const picked = () =>
    list
      .locator('[aria-selected="true"]')
      .evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  await list.focus();
  // In-game order: Alpha, Alpha, Cleric, Brute.
  await page.keyboard.press("ArrowDown");
  await expect.poll(picked).toEqual(["Alpha"]);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect.poll(picked).toEqual(["Cleric"]);
  await page.keyboard.press("Shift+ArrowDown");
  await expect.poll(picked).toEqual(["Cleric", "Brute"]);
  await page.keyboard.press("Home");
  await expect.poll(picked).toEqual(["Alpha"]);
  await page.keyboard.press("Control+a");
  await expect(list.locator('[aria-selected="true"]')).toHaveCount(4);
});

test("Food now narrows by the champion filter", async ({ page }) => {
  await boot(page, MIXED_FOOD);
  await tab(page, "Food & brews");
  const list = page.getByTestId("farm-food-list");
  await expect(list.getByRole("option")).toHaveCount(4);
  await page.getByTestId("farm-rail").getByPlaceholder("Search name…").fill("alp");
  await expect.poll(() => foodOrder(page)).toEqual(["Alpha", "Alpha"]);
  await page.getByTestId("farm-rail").getByRole("button", { name: "Clear filter" }).click();
  await expect(list.getByRole("option")).toHaveCount(4);
  // The filter panel's Rarity: Rare alone.
  await page.getByTestId("farm-rail").getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "Rare", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect.poll(() => foodOrder(page)).toEqual(["Brute"]);
});

test("Food now selects like every list: click, Ctrl, Shift, Ctrl+A, Select all, Clear", async ({
  page,
}) => {
  await boot(page, MIXED_FOOD);
  await tab(page, "Food & brews");
  const faces = page.getByTestId("farm-food-list").getByRole("option");
  const picked = () =>
    faces.evaluateAll((els) => els.map((e) => e.getAttribute("aria-selected") === "true"));
  await expect(faces).toHaveCount(4);
  await faces.nth(0).click();
  await expect.poll(picked).toEqual([true, false, false, false]);
  await faces.nth(2).click({ modifiers: ["Shift"] });
  await expect.poll(picked).toEqual([true, true, true, false]);
  await faces.nth(1).click({ modifiers: ["ControlOrMeta"] });
  await expect.poll(picked).toEqual([true, false, true, false]);
  await page.keyboard.press("ControlOrMeta+a");
  await expect.poll(picked).toEqual([true, true, true, true]);
  const rail = page.getByTestId("farm-rail");
  await rail.getByRole("button", { name: "Clear selection" }).click();
  await expect.poll(picked).toEqual([false, false, false, false]);
  await rail.getByRole("button", { name: "Select all" }).click();
  await expect.poll(picked).toEqual([true, true, true, true]);
  // A right-click on one of several opens one menu over all of them.
  await faces.nth(3).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Food mark" }).click();
  await page.getByRole("menuitem", { name: /^Keep/ }).click();
  await expect
    .poll(async () => {
      const w = (await readInvokeLog(page)).filter((c) => c.command === "store_save_tags").pop();
      const tags = w?.args.tags as
        { champions: Record<string, number[]>; marks: { keep: number | null } } | undefined;
      const keep = tags?.marks.keep;
      return [80, 81, 82, 83].filter((id) => keep != null && tags!.champions[id]?.includes(keep));
    })
    .toEqual([80, 81, 82, 83]);
});

test("Food now stands in the rail right of the settings, Your food now at its top", async ({
  page,
}) => {
  await boot(page, PLANNED);
  for (const width of [2000, 1600]) {
    // After boot, which sets its own size.
    await page.setViewportSize({ width, height: 1000 });
    await tab(page, "Food & brews");
    const box = async (text: string) =>
      (await page.getByText(text, { exact: true }).first().boundingBox())!;
    const rail = page.getByTestId("farm-rail");
    // The rail is the Battle rail's width, whatever the window.
    await expect.poll(async () => (await rail.boundingBox())!.width).toBeLessThan(width / 2);
    const right = (await rail.boundingBox())!.x;
    for (const card of ["Who may be food", "Chickens", "Brews", "What food is for, by rank"]) {
      const b = await box(card);
      expect(b.x + b.width, card).toBeLessThan(right);
    }
    const now = await box("Food now");
    const levels = (await page.getByTestId("farm-food-levels").boundingBox())!;
    const count = (await page.getByTestId("farm-food-count").boundingBox())!;
    const list = (await page.getByTestId("farm-food-list").boundingBox())!;
    // Top down: the card's title, Your food now, the count, the list.
    expect(now.x).toBeGreaterThanOrEqual(right);
    expect(levels.y).toBeGreaterThan(now.y);
    expect(count.y).toBeGreaterThan(levels.y + levels.height);
    expect(list.y).toBeGreaterThan(count.y);
    // The rank sheet holds the settings only.
    await expect(rail.getByText("Your food now", { exact: true })).toBeVisible();
    await expect(page.getByTestId("farm-by-rank")).not.toContainText("Your food now");
  }
  // Too narrow for the rail beside two lanes: the rail is a bar over the
  // settings, its Details the whole rail.
  await page.setViewportSize({ width: 1280, height: 1000 });
  await expect(page.getByTestId("rail-bar")).toBeVisible();
  await expect(page.getByTestId("farm-rail")).toHaveCount(0);
  // Four settings columns at most beside the rail: the rank sheet fills the
  // hole under Chickens and Brews, not the row under "Who".
  await page.setViewportSize({ width: 2400, height: 1000 });
  await expect
    .poll(async () => {
      const who = await page.getByText("Who may be food", { exact: true }).boundingBox();
      const rank = await page.getByText("What food is for, by rank", { exact: true }).boundingBox();
      return !!who && !!rank && rank.x > who.x + who.width;
    })
    .toBe(true);
});

test("the Farm and Food tabs and History fit the window: only their own columns scroll", async ({
  page,
}) => {
  const run = (i: number) => ({
    id: `r${i}`,
    startedMs: Date.now() - (i + 1) * DAY_MS,
    endedMs: Date.now() - (i + 1) * DAY_MS + 60_000,
    ending: "done",
    why: null,
    farms: [
      {
        farmId: "f1",
        name: "Made-up farm",
        battles: 90,
        won: 90,
        energy: 720,
        end: "rule",
        rule: { kind: "battles", count: 90 },
        short: null,
        missing: [],
        rankUpsWaiting: 0,
        spent: [],
      },
    ],
  });
  // Many food champions and many runs: both lists are long.
  const store = storeWithChampions(
    Array.from({ length: 300 }, (_, i) => ({ id: 1000 + i, typeId: FOOD_TYPE, name: "Food" })),
  );
  store.champions.champions = store.champions.champions.map((c) =>
    c.id >= 1000 ? { ...c, grade: 2, level: 1, skills: [] } : c,
  );
  await boot(page, {
    ...PLANNED,
    store_get: store,
    store_load_family: byArg("family", {
      ...PLANNED.store_load_family.values,
      farmRuns: { list: Array.from({ length: 30 }, (_, i) => run(i)) },
    }),
  });
  // Short enough that the settings, laid in lanes, still overflow their column.
  for (const [width, height] of [
    [1600, 700],
    [1280, 800],
  ]) {
    await page.setViewportSize({ width, height });
    // The Farm tab: the settings column holds its own scrollbar, beside the
    // rail and under the tabs; the page has none.
    await tab(page, "Farm");
    const settings = page.getByText("Place and team", { exact: true });
    await expect(settings).toBeVisible();
    await expect
      .poll(() =>
        settings.evaluate((el) => {
          let p = el.parentElement;
          while (p && getComputedStyle(p).overflowY !== "auto") p = p.parentElement;
          return (
            !!p &&
            !p.querySelector('[data-testid="farm-rail"]') &&
            !p.querySelector('[role="tablist"]') &&
            p.scrollHeight > p.clientHeight
          );
        }),
      )
      .toBe(true);
    await expect
      .poll(() => pageOverflow(page.getByRole("tablist", { name: "Farm views" })))
      .toBeLessThanOrEqual(0);
    await tab(page, "Food & brews");
    // At 1280 the rail is a bar: Food now is behind its Details.
    const barred = width < 1600;
    if (barred) await page.getByTestId("rail-bar").getByRole("button", { name: "Details" }).click();
    const list = page.getByTestId("farm-food-list");
    // Every copy but the best, which the rules keep.
    await expect(list.locator("xpath=./div/*")).toHaveCount(299);
    // The food list scrolls in its card; the page does not.
    await expect.poll(() => list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    if (barred) {
      await page.keyboard.press("Escape");
      await expect(list).toHaveCount(0);
    }
    await expect
      .poll(() => pageOverflow(page.getByRole("tablist", { name: "Farm views" })))
      .toBeLessThanOrEqual(0);
    await page.getByRole("tab", { name: "Runs", exact: true }).click();
    await expect(page.getByTestId("farm-history-farm")).toBeVisible();
    const runs = page.getByTestId("farm-history");
    await expect.poll(() => runs.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await expect
      .poll(() => pageOverflow(page.getByRole("tablist", { name: "Farm views" })))
      .toBeLessThanOrEqual(0);
  }
});

test("a card alone in its column scrolls its body, and the wheel over a card scrolls", async ({
  page,
}) => {
  const farm = {
    farmId: "f1",
    name: "Made-up farm",
    battles: 90,
    won: 90,
    energy: 720,
    end: "rule",
    rule: { kind: "battles", count: 90 },
    short: null,
    missing: [],
    rankUpsWaiting: 0,
    spent: [],
  };
  const t0 = Date.now() - DAY_MS;
  // Many runs and one long What happened: no Used above it.
  const run = (i: number) => ({
    id: `r${i}`,
    startedMs: t0 - i * DAY_MS,
    endedMs: t0 - i * DAY_MS + 60_000,
    ending: "done",
    why: null,
    farms: [farm],
    log: Array.from({ length: 200 }, (_, n) => ({
      atMs: t0 - i * DAY_MS + n * 1000,
      k: "bought",
      farm: 0,
      count: 130,
      gems: 40,
    })),
  });
  await boot(page, {
    ...PLANNED,
    store_load_family: byArg("family", {
      ...PLANNED.store_load_family.values,
      farmRuns: { list: Array.from({ length: 12 }, (_, i) => run(i)) },
    }),
  });
  // Wide: the three columns side by side, What happened alone in its column
  // scrolls inside its card. Narrower (the T size): the columns wrap and the
  // run's box scrolls them as one; no column, no card scrolls inside it.
  for (const [width, height, inCard] of [
    [2580, 1420, true],
    [1095, 1155, false],
  ] as const) {
    await page.setViewportSize({ width, height });
    await page.getByRole("tab", { name: "Runs", exact: true }).click();
    const happened = page.getByTestId("farm-happened");
    await expect(happened).toBeVisible();
    // The nearest box around the lines that has something to scroll.
    const owner = () =>
      happened.evaluate((el) => {
        let p = el.parentElement;
        while (
          p &&
          !(
            /auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1
          )
        )
          p = p.parentElement;
        return {
          inCard: !!p && el.closest(".MuiPaper-root")!.contains(p),
          top: p?.scrollTop ?? -1,
          // Every box between the lines and the owner is as tall as it holds.
          nested: (() => {
            for (let q = el.parentElement; q && q !== p; q = q.parentElement)
              if (
                /auto|scroll/.test(getComputedStyle(q).overflowY) &&
                q.scrollHeight > q.clientHeight + 1
              )
                return true;
            return false;
          })(),
        };
      });
    await expect.poll(async () => (await owner()).inCard).toBe(inCard);
    expect((await owner()).nested).toBe(false);
    // The wheel over the card scrolls its owner (a column as tall as its
    // card, in a box that scrolls, once ate every wheel turn).
    const box = (await happened.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, Math.min(box.y + 60, height - 40));
    await page.mouse.wheel(0, 400);
    await expect.poll(async () => (await owner()).top).toBeGreaterThan(0);
    // Its head stays in view while the lines scroll.
    const head = page.locator("[data-card-head]").filter({ hasText: "What happened" });
    await expect(head).toBeInViewport();
    await expect
      .poll(() => pageOverflow(page.getByRole("tablist", { name: "Farm views" })))
      .toBeLessThanOrEqual(0);
    // Back to the top for the next size.
    await page.mouse.wheel(0, -100_000);
  }
});

test("the in-game lock is a tick under Never food", async ({ page }) => {
  await boot(page, PLANNED);
  await tab(page, "Food & brews");
  const lock = page.getByRole("checkbox", { name: "In-game lock", exact: true });
  await expect(lock).toBeChecked();
  await lock.click();
  await expect.poll(async () => (await lastSaved(page, "foodSettings"))?.never.locked).toBe(false);
});

test("a fusion keeps its champions until it is unticked", async ({ page }) => {
  await boot(page, {
    hero_search: [
      ...(DEFAULT_RESPONSES.hero_search as unknown[]),
      heroRow(FOOD_TYPE, "Food", "Banner Lords", "Force", "Common"),
    ],
    leveling_now: {
      ...levelingNow([]),
      fusions: [{ outputTypeId: FOOD_TYPE, outputGrade: 5, usageLimit: 1, materials: [] }],
    },
  });
  await tab(page, "Food & brews");
  // One line on the page; the fusions themselves are in a dialog.
  const kept = page.getByTestId("farm-fusions-kept");
  await expect(kept).toHaveText("Keeps champions for 1 of 1 fusion");
  await page.getByRole("button", { name: "Pick fusions…" }).click();
  const dialog = page.getByRole("dialog", { name: "Fusions" });
  const fusion = dialog.getByRole("checkbox", { name: "Food ★5", exact: true });
  await expect(fusion).toBeChecked();
  await fusion.click();
  await expect
    .poll(async () => (await lastSaved(page, "foodSettings"))?.ignoredFusions)
    .toEqual([FOOD_TYPE]);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(kept).toHaveText("Keeps champions for 0 of 1 fusion");
  // The rule off: the line hides in place, and nothing below it moves.
  const keep = page.getByText("Food now", { exact: true });
  const before = await keep.boundingBox();
  await page.getByRole("checkbox", { name: "Needed for a fusion", exact: true }).click();
  await expect(kept).toBeHidden();
  expect(await keep.boundingBox()).toEqual(before);
});

test("the Champions screen filters faction guardians", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1050 });
  // Kael (60) sits in an open guardian slot.
  await mockTauri(page, { overrides: { leveling_now: { ...levelingNow([]), guardians: [60] } } });
  await page.goto("/");
  await openPage(page, "Champions");
  await page.getByRole("button", { name: "Filter", exact: true }).click();
  await page.getByRole("button", { name: "Faction guardian", exact: true }).click();
  await page.keyboard.press("Escape");
  const rows = page.getByRole("row").filter({ hasText: /\S/ });
  await expect(page.getByRole("row").filter({ hasText: "Kael" })).toHaveCount(1);
  await expect(rows).toHaveCount(2); // the header and Kael
});

test("leveling goals line up in columns", async ({ page }) => {
  const farms = PLANNED.store_load_family.values.farms;
  await boot(page, {
    ...PLANNED,
    store_load_family: byArg("family", {
      foodSettings: RANK_UP_FOOD,
      farms: {
        farm: {
          ...farms.farm,
          goals: [
            { kind: "champion", heroId: 69, grade: 3, level: 30 },
            { kind: "champion", heroId: 1, grade: 6, level: 60 },
            { kind: "stock", grade: 2, count: 1 },
          ],
        },
      },
    }),
  });
  const goals = page.getByTestId("farm-goals");
  // Wait for the stored farm: read before it lands, the card has no rows yet.
  await expect(goals.getByRole("spinbutton")).toHaveCount(8);
  const fields = await goals.getByRole("spinbutton").all();
  const xs = await Promise.all(fields.map(async (f) => Math.round((await f.boundingBox())!.x)));
  // Rank fields share one x, the Level / Count fields another, a champion's
  // Ascension (on the line under the goal) a third.
  expect(new Set([xs[0], xs[3], xs[6]]).size).toBe(1);
  expect(new Set([xs[1], xs[4], xs[7]]).size).toBe(1);
  expect(new Set([xs[2], xs[5]]).size).toBe(1);
});

test("a goal asks for no ascension until one is set, and shows what it takes", async ({ page }) => {
  const farms = PLANNED.store_load_family.values.farms;
  const base = Math.floor(FOOD_TYPE / 10) * 10;
  await boot(page, {
    ...PLANNED,
    // Made-up costs: two steps for the food's type.
    ascend_costs: { [base]: [{ Orb_ForceLow: 3, Orb_ArcaneLow: 2 }, { Orb_ForceLow: 5 }] },
    resource_ids: { Orb_ForceLow: 4, Orb_ArcaneLow: 9 },
    store_load_family: byArg("family", {
      foodSettings: RANK_UP_FOOD,
      // Stored without an ascension: none.
      farms: {
        farm: { ...farms.farm, goals: [{ kind: "champion", heroId: 70, grade: 2, level: 20 }] },
      },
    }),
  });
  const goals = page.getByTestId("farm-goals");
  const field = goals.getByTestId("farm-goal-ascension").getByRole("spinbutton");
  await expect(field).toHaveValue("");
  await expect(field).toHaveAttribute("placeholder", "none");
  await expect(goals.getByTestId("farm-goal-ascend")).toHaveCount(0);
  // Never below her rank now (★2); her level stays within the rank's top.
  const rankField = goals.getByRole("spinbutton").first();
  await rankField.fill("1");
  await expect
    .poll(
      async () =>
        ((await lastSaved(page, "farms"))?.farm as { goals: unknown[] } | undefined)?.goals[0],
    )
    .toMatchObject({ grade: 2, level: 20 });
  // ★2 allows ascension 2 at most: a higher one is saved as 2.
  await field.fill("5");
  await expect
    .poll(
      async () =>
        ((await lastSaved(page, "farms"))?.farm as { goals: unknown[] } | undefined)?.goals[0],
    )
    .toMatchObject({ kind: "champion", heroId: 70, ascension: 2 });
  // The plan: both steps' potions against those held, and the shortfall.
  // One row of potions; their counts are its hover.
  const line = goals.getByTestId("farm-goal-ascend");
  await expect(line.locator("img, svg")).not.toHaveCount(0);
  await line.hover();
  const tip = page.getByRole("tooltip");
  // Its label and field stand in the Rank columns of the row above.
  const left = async (l: import("@playwright/test").Locator) => (await l.boundingBox())!.x;
  const rank = goals.getByText("Rank", { exact: true });
  const asc = goals.getByTestId("farm-goal-ascension").getByText("Ascension", { exact: true });
  // Read once the grid settles: the potions arrive after the field and
  // may move the columns while the two are read.
  const gap = async (a: typeof asc, b: typeof asc) =>
    Math.round(Math.abs((await left(a)) - (await left(b))));
  await expect.poll(() => gap(asc, rank)).toBe(0);
  await expect.poll(() => gap(field, goals.getByRole("spinbutton").first())).toBe(0);
  await expect(tip).toContainText("8(4 held)");
  await expect(tip).toContainText("2(9 held)");
  await expect(tip).toContainText("The potions held do not cover every step.");
  // Emptied, the goal asks for none again.
  await field.fill("");
  await expect
    .poll(
      async () =>
        ((await lastSaved(page, "farms"))?.farm as { goals: unknown[] } | undefined)?.goals[0],
    )
    .toMatchObject({ ascension: null });
  await expect(goals.getByTestId("farm-goal-ascend")).toHaveCount(0);
});

test("the first goal on Nobody swaps in Food for goals", async ({ page }) => {
  const farms = PLANNED.store_load_family.values.farms;
  await boot(page, {
    ...PLANNED,
    store_load_family: byArg("family", {
      foodSettings: RANK_UP_FOOD,
      farms: { farm: { ...farms.farm, team: { members: [60], fill: "none" }, goals: [] } },
    }),
  });
  const fill = page.getByRole("group", { name: "Swap in" });
  await expect(fill.getByRole("button", { name: "Nobody" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Add champions", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Select all" }).click();
  await dialog.getByRole("button", { name: /^Add \d+ as goals$/ }).click();
  await expect(fill.getByRole("button", { name: "Food for goals" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect
    .poll(
      async () =>
        ((await lastSaved(page, "farms"))?.farm as { team: { fill: string } } | undefined)?.team
          .fill,
    )
    .toBe("goalFood");
});

test("a goal's picker offers only champions below level 60", async ({ page }) => {
  await boot(page, PLANNED);
  await page.getByRole("button", { name: "Add champions", exact: true }).click();
  const dialog = page.getByRole("dialog");
  // Several may be ticked: nothing ticked, nothing to add.
  await expect(dialog.getByRole("button", { name: "Add 0 as goals" })).toBeDisabled();
  const all = PLANNED.store_get.champions.champions as { level: number }[];
  const below = all.filter((c) => c.level < 60).length;
  expect(below).toBeLessThan(all.length);
  await expect(dialog.getByText(new RegExp(`(^|of )${below} champions`))).toBeVisible();
});

test("the Chickens card shows the chickens held per rank", async ({ page }) => {
  await boot(page, {
    leveling_now: { ...levelingNow([]), chickens: { 2: 7, 3: 0, 4: 2, 5: 0 } },
  });
  await tab(page, "Food & brews");
  for (const [rank, held] of [
    [2, 7],
    [3, 0],
    [4, 2],
    [5, 0],
  ])
    await expect(
      page
        .getByRole("group", { name: `Rank ${rank} Chicken` })
        .getByRole("img", { name: `You have ${held}`, exact: true }),
    ).toBeVisible();
});

test("a goal's brew line offers her brews and sends them", async ({ page }) => {
  const farms = PLANNED.store_load_family.values.farms;
  await boot(page, {
    ...PLANNED,
    leveling_now: {
      ...levelingNow([{ stageId: STAGE, heroXp: 800, teamSize: 2, energy: 4 }]),
      brews: { Magic: 0, Force: 5, Spirit: 0, Void: 0 },
    },
    champions_refresh: true,
    store_load_family: byArg("family", {
      // Nothing always stays: every brew may go.
      foodSettings: {
        ...RANK_UP_FOOD,
        brews: { keep: { Magic: 0, Force: 0, Spirit: 0, Void: 0 }, barrels: 0 },
      },
      farms: {
        farm: { ...farms.farm, goals: [{ kind: "champion", heroId: 70, grade: 2, level: 20 }] },
      },
    }),
  });
  // 70 is a ★2 Force champion at level 1: two of five Force brews fit (made-up
  // tables: 38,000 XP to the top level, 18,750 a brew of her own affinity).
  const line = page.getByTestId("farm-goal-brew");
  await expect(line.locator("[data-item=HeroLevelUpItemForce]")).toHaveText("× 2");
  await expect(line).toContainText("for 14,000 silver");
  // Her own Brew sends her part of the plan.
  await line.getByRole("button", { name: "Brew", exact: true }).click();
  await expect
    .poll(async () =>
      (await readInvokeLog(page))
        .filter((c) => c.command === "champion_brew")
        .map((c) => c.args.job),
    )
    .toEqual([{ heroId: 70, affinity: "Force", count: 2 }]);
});

test("with nothing left to brew safely, Brew warns and still reaches her level", async ({
  page,
}) => {
  const farms = PLANNED.store_load_family.values.farms;
  await boot(page, {
    ...PLANNED,
    leveling_now: {
      ...levelingNow([{ stageId: STAGE, heroXp: 800, teamSize: 2, energy: 4 }]),
      brews: { Magic: 0, Force: 5, Spirit: 0, Void: 0 },
    },
    champions_refresh: true,
    store_load_family: byArg("family", {
      // Every Force brew stays: the plan has none for her.
      foodSettings: {
        ...RANK_UP_FOOD,
        brews: { keep: { Magic: 0, Force: null, Spirit: 0, Void: 0 }, barrels: 0 },
      },
      farms: {
        farm: { ...farms.farm, goals: [{ kind: "champion", heroId: 70, grade: 2, level: 20 }] },
      },
    }),
  });
  // 38,000 XP to her top level, 18,750 a brew: three, the last one past it.
  const line = page.getByTestId("farm-goal-brew");
  await expect(line.getByTestId("farm-brew-forced")).toBeVisible();
  await expect(line.locator("[data-item=HeroLevelUpItemForce]")).toHaveText("× 3");
  await line.getByRole("button", { name: "Brew", exact: true }).click();
  await expect
    .poll(async () =>
      (await readInvokeLog(page))
        .filter((c) => c.command === "champion_brew")
        .map((c) => c.args.job),
    )
    .toEqual([{ heroId: 70, affinity: "Force", count: 3 }]);
});

test("with none of her own affinity left, Brew warns again and uses another", async ({ page }) => {
  const farms = PLANNED.store_load_family.values.farms;
  await boot(page, {
    ...PLANNED,
    leveling_now: {
      ...levelingNow([{ stageId: STAGE, heroXp: 800, teamSize: 2, energy: 4 }]),
      brews: { Magic: 5, Force: 0, Spirit: 0, Void: 0 },
    },
    champions_refresh: true,
    store_load_family: byArg("family", {
      foodSettings: {
        ...RANK_UP_FOOD,
        brews: { keep: { Magic: 0, Force: 0, Spirit: 0, Void: 0 }, barrels: 0 },
      },
      farms: {
        farm: { ...farms.farm, goals: [{ kind: "champion", heroId: 70, grade: 2, level: 20 }] },
        // The run brews her own affinity only.
        run: { ...farms.run, brews: { use: "own" } },
      },
    }),
  });
  // Own affinity only in the run: no Force left, so Magic, 12,500 XP each:
  // four reach her 38,000.
  const line = page.getByTestId("farm-goal-brew");
  await expect(line.getByTestId("farm-brew-forced")).toBeVisible();
  await expect(line.locator("[data-item=HeroLevelUpItemMagic]")).toHaveText("× 4");
  await line.getByRole("button", { name: "Brew", exact: true }).click();
  await expect
    .poll(async () =>
      (await readInvokeLog(page))
        .filter((c) => c.command === "champion_brew")
        .map((c) => c.args.job),
    )
    .toEqual([{ heroId: 70, affinity: "Magic", count: 4 }]);
});

test("the Food & brews tab keeps brews and XP Barrels", async ({ page }) => {
  await boot(page, {
    ...PLANNED,
    leveling_now: { ...levelingNow([]), xpBarrels: 3 },
  });
  await tab(page, "Food & brews");
  const card = page.getByTestId("farm-brews-keep");
  await expect(
    card
      .getByRole("group", { name: "Magic Brew" })
      .getByRole("img", { name: "You have 3", exact: true }),
  ).toBeVisible();
  const barrels = card.getByRole("group", { name: "XP Barrel", exact: true });
  await barrels.getByRole("spinbutton").fill("1");
  await expect
    .poll(
      async () => ((await lastSaved(page, "foodSettings"))?.brews as { barrels?: number })?.barrels,
    )
    .toBe(1);
});

test("Remove all empties the goals after asking, and is off for an empty list", async ({
  page,
}) => {
  const farms = PLANNED.store_load_family.values.farms;
  await boot(page, {
    ...PLANNED,
    store_load_family: byArg("family", {
      foodSettings: RANK_UP_FOOD,
      farms: {
        farm: {
          ...farms.farm,
          goals: [
            { kind: "champion", heroId: 69, grade: 3, level: 30 },
            { kind: "stock", grade: 2, count: 1 },
          ],
        },
      },
    }),
  });
  const goals = page.getByTestId("farm-goals");
  const removeAll = goals.getByRole("button", { name: "Remove all" });
  await expect(removeAll).toBeEnabled();
  await removeAll.click();
  await expect(page.getByRole("dialog")).toContainText("Remove all 2 leveling goals?");
  await acceptConfirm(page, "Remove");
  await expect(goals.getByRole("spinbutton")).toHaveCount(0);
  await expect(removeAll).toBeDisabled();
});

test("a stop on an event that scores nothing is named above the held energy's numbers", async ({
  page,
}) => {
  const farms = PLANNED.store_load_family.values.farms;
  const stored = (rules: unknown[]) => ({
    ...PLANNED,
    events_now: [event(11, "Made-up Divers", rules)],
    store_load_family: byArg("family", {
      foodSettings: RANK_UP_FOOD,
      farms: {
        farm: {
          ...farms.farm,
          goals: [],
          stop: [{ kind: "eventPoints", eventId: 11, milestone: 2 }],
          team: { members: [69, 70], fill: "none" },
        },
      },
    }),
  });
  // The event pays for dungeon battles; the farm plays a campaign stage.
  await boot(page, stored(dungeonRules("MadeUpCave")));
  const note = page.getByTestId("farm-uncounted");
  await expect(note).toContainText("Made-up Divers, 20 points: this farm scores no points");
  await expect(note).toContainText("energy you hold now pays");
});

test("an event that pays by drops or turns: the card counts drops, turns after the first battle", async ({
  page,
}) => {
  const stageId = 2092010;
  const e = gameSurface.leveling.events;
  const open = async (rule: object) => {
    await boot(page, {
      ...PLANNED,
      events_now: [event(11, "Made-up Hunters", [rule])],
      leveling_now: levelingNow([{ stageId, heroXp: 1000, teamSize: 5, energy: 20 }]),
      store_load_family: byArg("family", {
        farms: {
          farm: {
            id: "f1",
            place: { t: "dungeon", region: "spider", difficulty: "Hard", stage: 10, stageId },
            team: { members: [1], fill: "none" },
            goals: [],
            superRaid: false,
            stop: [{ kind: "eventPoints", eventId: 11, milestone: 2 }],
          },
        },
      }),
    });
    return page.getByTestId("farm-stop-event");
  };
  const here = { [e.dungeonDifficultyField]: "Hard", [e.dungeonNumberField]: 10 };
  // 0.995 pieces a win, 32% of them rank 6, 10 points each: 20 points in 7 wins.
  const drops = await open({
    action: e.dungeonRewardAction,
    points: 10,
    conditions: { [e.gearRuleField]: { [e.gearRankField]: "Six" }, [e.dungeonRuleField]: here },
  });
  await expect(drops).toContainText("Reaches it after ≈7 battles");
  // No battle of this team here before: counted after the first one.
  const turns = await open({
    action: e.dungeonTurnAction,
    points: 0,
    conditions: { [e.dungeonRuleField]: here, [e.turnRuleField]: { MinPoints: 4 } },
  });
  await expect(turns).toContainText("The battles are counted after the first one.");
  await expect(page.getByTestId("farm-uncounted")).toContainText(
    "Made-up Hunters, 20 points: this event pays by turns",
  );
});

test("the Run settings card's New champions tick is off at first and is kept", async ({ page }) => {
  await boot(page, PLANNED);
  const tick = page.getByRole("switch", { name: "New champions may become food" });
  await expect(tick).not.toBeChecked();
  await tick.click();
  await expect
    .poll(async () => ((await lastSaved(page, "farms"))?.run as { newFood?: boolean })?.newFood)
    .toBe(true);
});

test("the Run settings card's shut-down switch is off at first, and its tick waits for it", async ({
  page,
}) => {
  await boot(page, PLANNED);
  const shutdown = page.getByRole("switch", { name: "Shut down the PC when the farm ends" });
  const failed = page.getByRole("switch", { name: "Even when the farm failed" });
  const saved = async () =>
    ((await lastSaved(page, "farms"))?.run as { shutdownOn?: string[] } | undefined)?.shutdownOn;
  await expect(shutdown).not.toBeChecked();
  await expect(failed).toBeDisabled();
  await shutdown.click();
  await expect.poll(saved).toEqual(["done", "limit"]);
  await failed.click();
  await expect.poll(saved).toEqual(["done", "limit", "failed"]);
  const locked = page.getByRole("switch", { name: "Even when Windows is locked" });
  await expect(locked).not.toBeChecked();
  await locked.click();
  await expect
    .poll(
      async () =>
        ((await lastSaved(page, "farms"))?.run as { shutdownLocked?: boolean })?.shutdownLocked,
    )
    .toBe(true);
  // Off clears the ticks too.
  await shutdown.click();
  await expect.poll(saved).toEqual([]);
  await expect(failed).not.toBeChecked();
  await expect(locked).not.toBeChecked();
  await expect(locked).toBeDisabled();
});

test("the Run settings card's Cheaper stage switch is on at first and is kept", async ({
  page,
}) => {
  await boot(page, PLANNED);
  const tick = page.getByRole("switch", { name: "Cheaper stage when it does the same" });
  await expect(tick).toBeChecked();
  await tick.click();
  await expect
    .poll(async () => ((await lastSaved(page, "farms"))?.run as { stepDown?: boolean })?.stepDown)
    .toBe(false);
});

test("a switch explains itself behind its ⓘ, and a click there leaves it as it is", async ({
  page,
}) => {
  await boot(page, PLANNED);
  const tick = page.getByRole("switch", { name: "Cheaper stage when it does the same" });
  const info = page.locator("label", { has: tick }).getByTestId("info-tip");
  await info.hover();
  await expect(page.getByRole("tooltip")).toContainText("costs less energy");
  await info.click();
  await expect(tick).toBeChecked();
});

test("each stop rule with a number explains itself behind its ⓘ", async ({ page }) => {
  await boot(page, PLANNED);
  await page.getByRole("group", { name: "Losses in a row" }).getByTestId("info-tip").hover();
  await expect(page.getByRole("tooltip")).toContainText("A win starts the count again");
});

test("a label over several rows sits on the first and is bracketed by a line", async ({ page }) => {
  await boot(page);
  await tab(page, "Food & brews");
  const rows = await page.getByRole("group").evaluateAll((els) =>
    els
      .filter((r) => getComputedStyle(r).display === "grid" && r.children.length === 2)
      .map((r) => {
        const label = r.children[0]!.getBoundingClientRect();
        const col = r.children[1]!;
        const first = (col.firstElementChild ?? col).getBoundingClientRect();
        return {
          name: r.getAttribute("aria-label"),
          labelTop: label.top,
          firstTop: first.top,
          colTop: col.getBoundingClientRect().top,
          colH: col.getBoundingClientRect().height,
          line: parseFloat(getComputedStyle(col, "::before").height) || 0,
        };
      }),
  );
  const never = rows.find((r) => r.name === "Never food")!;
  expect(never.colH).toBeGreaterThan(40);
  // The label starts where its options start, not centred against the block.
  expect(Math.abs(never.labelTop - never.colTop)).toBeLessThanOrEqual(2);
  expect(Math.abs(never.labelTop - never.firstTop)).toBeLessThanOrEqual(8);
  expect(never.line).toBeGreaterThan(never.colH - 2);
  // A one-row field shows no line.
  const single = rows.filter((r) => r.colH <= 38);
  expect(single.length).toBeGreaterThan(0);
  for (const r of single) expect(r.line).toBe(0);
});

const resetBtn = (page: Page, card: string) =>
  page.getByRole("button", { name: `Reset the ${card} panel to defaults` });

test("each Food card's Reset puts back only its own part", async ({ page }) => {
  await boot(page);
  await tab(page, "Food & brews");
  const food = async () =>
    (await lastSaved(page, "foodSettings")) as {
      rarities: string[];
      chickens: { first: boolean };
      brews: { barrelFrom: number };
      xpWasteMax: number;
    };
  const rarity = page
    .getByRole("group", { name: "Rarities" })
    .getByRole("checkbox", { name: "Common", exact: true });
  const barrel = page
    .getByRole("group", { name: "Use XP Barrels to reach level" })
    .getByRole("spinbutton");
  const waste = page
    .getByRole("group", { name: "XP food and brews waste at most" })
    .getByRole("spinbutton");
  await rarity.click();
  await page.getByRole("button", { name: "Before food" }).click();
  await barrel.fill("30");
  await barrel.blur();
  await waste.fill("10");
  await waste.blur();
  await expect.poll(async () => (await food()).xpWasteMax).toBe(10);
  expect((await food()).rarities).toEqual(["Uncommon"]);

  await resetBtn(page, "Who may be food").click();
  await acceptConfirm(page, "Reset");
  await expect.poll(async () => (await food()).rarities).toEqual(["Common", "Uncommon"]);
  expect((await food()).xpWasteMax).toBe(10);

  await resetBtn(page, "Chickens").click();
  await acceptConfirm(page, "Reset");
  await expect.poll(async () => (await food()).chickens.first).toBe(false);
  expect((await food()).brews.barrelFrom).toBe(30);

  await resetBtn(page, "Brews").click();
  await acceptConfirm(page, "Reset");
  await expect.poll(async () => (await food()).brews.barrelFrom).toBe(60);
  expect((await food()).xpWasteMax).toBe(10);

  await resetBtn(page, "What food is for, by rank").click();
  await acceptConfirm(page, "Reset");
  await expect.poll(async () => (await food()).xpWasteMax).toBe(25);
  await expect(barrel).toHaveValue("60");
});

test("Place and team and Leveling each have a Reset", async ({ page }) => {
  await boot(page);
  await newFarm(page);
  const farm = async () =>
    (await lastSaved(page, "farms"))?.farm as {
      fromGame?: boolean;
      goals: unknown[];
      team: { fill: string };
      stop: { kind: string }[];
    };
  const game = page.getByRole("switch", { name: "Use the stage and team open in the game" });
  await game.click();
  await page.getByRole("button", { name: "Add food stock" }).click();
  await page.getByRole("button", { name: "Nobody" }).click();
  await expect.poll(async () => (await farm()).goals.length).toBe(1);
  expect((await farm()).team.fill).toBe("none");

  await resetBtn(page, "Place and team").click();
  await acceptConfirm(page, "Reset");
  await expect.poll(async () => (await farm()).fromGame).toBeFalsy();
  expect((await farm()).goals.length).toBe(1);
  expect((await farm()).team.fill).toBe("none");

  await resetBtn(page, "Leveling").click();
  await acceptConfirm(page, "Reset");
  await expect.poll(async () => (await farm()).goals.length).toBe(0);
  expect((await farm()).team.fill).toBe("food");
  expect((await farm()).stop.map((s) => s.kind)).not.toContain("goalsMet");
});

test("the Events card's Reset drops the picked targets", async ({ page }) => {
  await boot(page, {
    store_load_family: PLANNED.store_load_family,
    events_now: [
      {
        id: 9,
        title: "Made-up Tournament",
        state: "Running",
        startsAt: null,
        endsAt: null,
        points: 400,
        milestones: [{ id: 3, points: 1200, rewards: [] }],
        rules: [],
        farmable: true,
      },
    ],
  });
  await tab(page, "Events");
  await page.getByRole("button", { name: /^1,200$/ }).click();
  const goals = async () =>
    ((await lastSaved(page, "farms"))?.run as { eventGoals: unknown[] } | undefined)?.eventGoals;
  await expect.poll(goals).toEqual([{ eventId: 9, points: 1200 }]);
  await resetBtn(page, "Events / Tournaments").click();
  await acceptConfirm(page, "Reset");
  await expect.poll(goals).toEqual([]);
});
