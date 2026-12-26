/**
 * The Relics page: the account's relics read live,
 * folded by the game's group, then by relic; a picked relic is levelled up, ranked up (one
 * of three ready ways to pay, or a hand pick) or GROWN — the whole chain, food
 * made from lower relics included — after one question each; gemstones are
 * picked with a click, which shows or ticks them in the game as “In the game” says; rules say Keep · Food · Sell; and
 * the ledger grows every plan in one run. The backend is called with exactly
 * what the page shows. Made-up ids and amounts throughout.
 */
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { afterCalls, mockTauri, readInvokeLog } from "./tauri-mock";

/** Corpus kinds: Mask of Rage (Rare), Golden Elixir (Epic), Volcardiac Heart
 *  (Mythical); gemstone kind 1 is a Rare one. */
const MASK = 2;
const ELIXIR = 12;
const HEART = 20;

const relic = (id: number, typeId: number, rank: number, level: number, extra = {}) => ({
  id,
  typeId,
  rank,
  level,
  equipped: false,
  sockets: [{ shape: "Circle", stoneId: null }],
  ...extra,
});

const INVENTORY = {
  relics: [
    relic(11, MASK, 1, 3),
    relic(12, MASK, 1, 0),
    relic(13, MASK, 1, 0, { sockets: [{ shape: "Circle", stoneId: 900 }] }),
    relic(14, MASK, 1, 0),
    relic(15, MASK, 1, 0),
    relic(21, HEART, 4, 9, { equipped: true }),
    relic(31, ELIXIR, 2, 6),
    relic(32, ELIXIR, 2, 0),
  ],
  stones: [
    { id: 900, typeId: 1, equipped: true },
    { id: 901, typeId: 1, equipped: false },
  ],
  basalt: [0, 0, 0, 0, 0],
  starstones: 500,
};

/** Every relic is Food, and the Grow run may use Food. */
/** A document in the live shape with no rules: what most specs start from. */
const NO_RULES = {
  version: 3,
  rules: [],
  gemRules: [],
  plans: [],
  use: { food: true, spare: false, basalt: [true, true, true, false, false] },
};

const FOOD_PLAN = {
  version: 3,
  rules: [{ id: 1, verdict: "food", count: { kind: "all" }, where: {} }],
  gemRules: [],
  plans: [{ relicId: 31, rank: 3 }],
  use: { food: true, spare: false, basalt: [true, true, true, false, false] },
};

async function openRelics(page: Page, overrides: Record<string, unknown> = {}) {
  await mockTauri(page, {
    overrides: {
      store_relic_plan: NO_RULES,
      relic_inventory: INVENTORY,
      relic_level_up: {
        before: INVENTORY.relics[5],
        after: { ...INVENTORY.relics[5], level: 12 },
        starstonesSpent: 284,
      },
      relic_rank_up: {
        before: INVENTORY.relics[0],
        after: { ...INVENTORY.relics[0], rank: 2 },
        starstonesSpent: 0,
      },
      relic_tick_for_sale: { kind: "stones", ids: [901] },
      ...overrides,
    },
  });
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button", { name: "Relics" }).click();
}

const card = (page: Page, text: string) =>
  page
    .getByRole("button", { pressed: false })
    // A card says its rank and level as the level meter's name, not as text.
    .filter({ has: page.getByRole("img", { name: text, exact: true }) })
    .first();

const calls = async (page: Page, command: string) =>
  (await readInvokeLog(page)).filter((c) => c.command === command);

test("folds the relics by the game's group, then by relic", async ({ page }) => {
  await openRelics(page);
  await expect(page.getByRole("list", { name: "Mask of Rage" }).getByRole("listitem")).toHaveCount(
    5,
  );
  await expect(
    page.getByRole("list", { name: "Volcardiac Heart" }).getByRole("listitem"),
  ).toHaveCount(1);
  // The game calls the General group Standard.
  const group = page.getByRole("button", { name: /^Standard/, expanded: true });
  await expect(group).toContainText("8");
  // A relic folds alone; Ctrl-click on the group folds every group.
  await page.getByRole("button", { name: /^Mask of Rage/, expanded: true }).click();
  await expect(page.getByRole("list", { name: "Mask of Rage" })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Volcardiac Heart" })).toHaveCount(1);
  await group.click();
  await expect(page.getByRole("list", { name: "Volcardiac Heart" })).toHaveCount(0);
});

test("the keys walk the cards in sight, and the gemstone tiles", async ({ page }) => {
  await openRelics(page);
  const cards = page
    .getByRole("list", { name: "Mask of Rage" })
    .getByRole("listitem")
    .locator(":scope > [aria-pressed]");
  await cards.nth(0).click();
  await expect(cards.nth(0)).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("ArrowRight");
  await expect(cards.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(cards.nth(0)).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.press("ArrowLeft");
  await expect(cards.nth(0)).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("tab", { name: "Gemstones" }).click();
  const tiles = page.locator("[data-gem-line='1']").getByRole("button");
  await tiles.nth(0).click();
  await page.keyboard.press("ArrowDown");
  await expect(tiles.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(tiles.nth(0)).toHaveAttribute("aria-pressed", "false");
});

test("one glyph collapses every group, and expands them all again", async ({ page }) => {
  await openRelics(page);
  // The top bar's glyph folds every group.
  await page.getByRole("button", { name: "Collapse every group" }).first().click();
  await expect(page.getByRole("list", { name: "Volcardiac Heart" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Standard/, expanded: false })).toBeVisible();
  // Expanding reaches the relic folds inside, too.
  await page.getByRole("button", { name: "Expand every group" }).first().click();
  await expect(page.getByRole("list", { name: "Mask of Rage" })).toHaveCount(1);
  await expect(page.getByRole("list", { name: "Volcardiac Heart" })).toHaveCount(1);
});

test("a relic bar's glyph folds the relics of its group and nothing else", async ({ page }) => {
  await openRelics(page);
  // The glyph sits on the bar, beside its button.
  const maskBar = page.getByRole("button", { name: /^Mask of Rage/ }).locator("..");
  await maskBar.getByRole("button", { name: "Collapse every group" }).click();
  await expect(page.getByRole("list", { name: "Mask of Rage" })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Volcardiac Heart" })).toHaveCount(0);
  // The group above stays open: only its relics folded.
  await expect(page.getByRole("button", { name: /^Standard/, expanded: true })).toBeVisible();
  await maskBar.getByRole("button", { name: "Expand every group" }).click();
  await expect(page.getByRole("list", { name: "Mask of Rage" })).toHaveCount(1);
  await expect(page.getByRole("list", { name: "Volcardiac Heart" })).toHaveCount(1);
});

test("a card shows its gem slots by shape and its verdict as a mark", async ({ page }) => {
  await openRelics(page, { store_relic_plan: FOOD_PLAN });
  await expect(page.getByRole("img", { name: "No gemstone" }).first()).toBeVisible();
  await expect(page.getByRole("img", { name: "Food" }).first()).toBeVisible();
});

test("on its own rank the panel only levels, after one question", async ({ page }) => {
  await openRelics(page);
  await card(page, "Rank 4 · level 9 of 12").click();
  // Options are bare numbers under their caption.
  await page
    .getByRole("group", { name: "Grow to rank" })
    .getByRole("button", { name: "4", exact: true })
    .click();
  await expect(page.getByText("Level 12 · skill level", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Level up to 12" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Level Volcardiac Heart up to 12?");
  await expect(dialog).toContainText("It costs 284 Starstones.");
  await dialog.getByRole("button", { name: "Level up to 12" }).click();
  await expect(page.getByText(/^Done: 1 steps?\.$/)).toBeVisible();
  expect(await calls(page, "relic_level_up")).toEqual([
    { command: "relic_level_up", args: { relicId: 21, toLevel: 12 } },
  ]);
});

test("food picked by hand pays a rank up nothing else may pay", async ({ page }) => {
  await openRelics(page);
  await card(page, "Rank 1 · level 3 of 3").click();
  // No rule frees a relic: nothing the run may use pays rank 1 → 2.
  await page
    .getByRole("group", { name: "Level", exact: true })
    .getByRole("button", { name: "3", exact: true })
    .click();
  await expect(
    page.getByText("Nothing this run may use reaches this rank and level."),
  ).toBeVisible();
  // What is missing stands on the panel, and the dead button names the goal.
  await expect(page.getByText("Stops at rank 1, level 3.")).toBeVisible();
  await expect(page.getByText("Still needed for rank 2, level 3:")).toBeVisible();
  await expect(
    page
      .getByRole("group", { name: "Still needed for rank 2, level 3:" })
      .getByRole("group", { name: "Basalt, rank 1" }),
  ).toContainText("×1");
  await expect(page.getByRole("button", { name: "Grow to rank 2, level 3" })).toBeDisabled();
  // Relics first lacks a relic instead; the words' hover counts it as new ones.
  await page.getByRole("button", { name: "Relics first", exact: true }).click();
  await expect(page.getByRole("group", { name: "Relics, rank 1" })).toContainText("★1 ×1");
  // The way's own hover closes first: one fading out is a second tooltip.
  await page.mouse.move(0, 0);
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await page.getByText("Still needed for rank 2, level 3:").hover();
  await expect(page.getByRole("tooltip")).toContainText("The same as new relics of one rarity:");
  await page.mouse.move(0, 0);
  await page.getByRole("button", { name: "Change food…" }).click();
  await expect(page.getByText("0 of 1 picked")).toBeVisible();
  // The relic holding gemstones lists last, marked.
  await page.getByRole("checkbox", { name: "Mask of Rage" }).first().click();
  await expect(page.getByText("1 of 1 picked")).toBeVisible();
  await page.getByRole("button", { name: "Grow to rank 2" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Grow Mask of Rage to rank 2?");
  await dialog.getByRole("button", { name: "Grow to rank 2" }).click();
  await expect(page.getByText(/^Done: 1 steps?\.$/)).toBeVisible();
  const [call] = await calls(page, "relic_rank_up");
  expect(call.args).toMatchObject({ relicId: 11, basalt: 0, loseGems: false });
  expect((call.args as { materialIds: number[] }).materialIds).toEqual([12]);
});

test("a rank in reach with too few Starstones for its level says both", async ({ page }) => {
  await openRelics(page, {
    relic_inventory: { ...INVENTORY, basalt: [1, 0, 0, 0, 0], starstones: 0 },
  });
  await card(page, "Rank 1 · level 3 of 3").click();
  await expect(page.getByText("Stops at rank 2, level 3.")).toBeVisible();
  await expect(page.getByText("Still needed for rank 2, level 6:")).toBeVisible();
  await expect(
    page
      .getByRole("group", { name: "Still needed for rank 2, level 6:" })
      .getByRole("group", { name: "Starstones" }),
  ).toContainText(/[1-9]/);
  // The run that can start names where it ends, not the goal.
  await expect(page.getByRole("button", { name: "Grow to rank 2, level 3" })).toBeEnabled();
});

test("a missing Basalt's hover says what makes it from the rank below", async ({ page }) => {
  await openRelics(page);
  await card(page, "Rank 2 · level 6 of 6").click();
  const missing = page.getByRole("group", { name: "Still needed for rank 3, level 9:" });
  // Two rank-2 items are missing: each takes a rank-1 relic to rank up and
  // one more rank-1 item.
  await missing.getByRole("group", { name: "Basalt, rank 2" }).hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText("You can use rank 2 relics instead.");
  await expect(tip).toContainText("To make 2 rank 2 relics:");
  // 39 Starstones each.
  await expect(tip).toContainText("Level 2 rank 1 relics from 0 to 3 for 78 Starstones.");
  await expect(tip).toContainText("Rank them up with 2 more rank 1 relics or rank 1 Basalt.");
});

test("a cost's hover colours each item, and a control's name keeps its blue", async ({ page }) => {
  await openRelics(page, { store_relic_plan: FOOD_PLAN });
  await card(page, "Rank 2 · level 6 of 6").click();
  const colorOf = (l: Locator) => l.evaluate((e) => getComputedStyle(e).color);
  const ways = page.getByRole("group", { name: "How to pay" });
  await ways.getByRole("button", { name: "Relics first" }).hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText(/Reaches rank 3\. \d+ Starstones, 0 Basalt, 3 relics used up\./);
  const colors = [
    await colorOf(tip.getByText(/^\d+ Starstones$/)),
    await colorOf(tip.getByText("0 Basalt", { exact: true })),
    await colorOf(tip.getByText("3 relics", { exact: true })),
  ];
  expect(new Set(colors).size).toBe(3);
  await page.mouse.move(0, 0);
  await expect(tip).toHaveCount(0);
  // The reason names the way and the items: the way is one blue name.
  const way = page.getByText("“Relics first”", { exact: true });
  await expect(way).toBeVisible();
  expect(colors).not.toContain(await colorOf(way));
});

test("Grow runs the whole chain, making the rank-2 food it lacks from rank-1 relics", async ({
  page,
}) => {
  await openRelics(page, { store_relic_plan: FOOD_PLAN });
  await card(page, "Rank 2 · level 6 of 6").click();
  // The plan's saved rank is the goal; relics alone get there.
  await expect(
    page
      .getByRole("group", { name: "Grow to rank" })
      .getByRole("button", { name: "3", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Suggested: “Relics first”.", { exact: false })).toBeVisible();
  await expect(page.getByText("Reaches rank 3.")).toBeVisible();
  // One rank-2 Elixir is food; the second rank-2 item is a Mask levelled
  // 0 → 3 and ranked up with another Mask.
  await expect(page.getByText("+0 → +3")).toBeVisible();
  // The food glyph's hover names every relic the run uses up.
  await page.getByRole("group", { name: "Relics used up" }).hover();
  await expect(page.getByRole("tooltip")).toContainText("Relics used up");
  await expect(page.getByRole("tooltip")).toContainText("Mask of Rage");
  await expect(page.getByRole("tooltip")).toContainText("R2 · 0");
  await page.mouse.move(0, 0);
  await page.getByRole("button", { name: "Grow to rank 3" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Grow Golden Elixir to rank 3?");
  // The relics it uses up are art and names, not a sentence; alike copies share a row.
  await expect(dialog).toContainText("These relics are used up:");
  await expect(dialog.getByText("Mask of Rage")).toHaveCount(1);
  await expect(dialog).toContainText("2×");
  await dialog.getByRole("button", { name: "Grow to rank 3" }).click();
  await expect(page.getByText(/^Done: \d+ steps\.$/)).toBeVisible();
  const sent = (await readInvokeLog(page)).filter(
    (c) => c.command === "relic_level_up" || c.command === "relic_rank_up",
  );
  expect(sent[0]).toEqual({ command: "relic_level_up", args: { relicId: 12, toLevel: 3 } });
  // The goal's level is the rank's top by default: the run ranks the
  // Elixir up, then levels it.
  expect(sent[sent.length - 2]).toMatchObject({ command: "relic_rank_up", args: { relicId: 31 } });
  expect(sent[sent.length - 1]).toMatchObject({ command: "relic_level_up", args: { relicId: 31 } });
});

test("a pick does in the game what “In the game” says: nothing, show it, or tick it", async ({
  page,
}) => {
  await openRelics(page);
  await page.getByRole("tab", { name: "Gemstones" }).click();
  const line = page.locator("[data-gem-line='1']");
  const inRelic = line.getByRole("button").nth(0);
  const loose = line.getByRole("button").nth(1);
  await expect(line.getByRole("button")).toHaveCount(2);
  // Off: a pick stays in the app.
  await loose.click();
  await expect(loose).toHaveAttribute("aria-pressed", "true");
  expect(await calls(page, "relic_tick_for_sale")).toEqual([]);
  expect(await calls(page, "relic_show_in_game")).toEqual([]);
  // Show: a pick shows it in the game.
  await page.getByRole("button", { name: "Show", exact: true }).click();
  await loose.click();
  await expect
    .poll(() => calls(page, "relic_show_in_game"))
    .toEqual([{ command: "relic_show_in_game", args: { kind: "stones", id: 901 } }]);
  // Tick: a pick ticks it; one in a relic is refused, with why.
  await page.getByRole("button", { name: "Tick", exact: true }).click();
  await inRelic.click();
  await expect(
    page.getByText("In a relic. The game sells only loose gemstones.").last(),
  ).toBeVisible();
  await loose.click();
  await expect(
    page.getByText("1 ticked in the game's relic storage. Nothing was sold."),
  ).toBeVisible();
  expect(await calls(page, "relic_tick_for_sale")).toEqual([
    { command: "relic_tick_for_sale", args: { kind: "stones", ids: [901], ticked: true } },
  ]);
  // Ticks live only under Tick: Off clears them, in the game and on the tile.
  const mark = loose.getByRole("img", { name: "Ticked" });
  await expect(mark).toBeVisible();
  await page.getByRole("button", { name: "Off", exact: true }).click();
  await expect.poll(() => calls(page, "relic_leave_sell_mode")).toHaveLength(1);
  await expect(mark).toBeHidden();
});

test("a rule is a sentence; adding one saves it and it says how many it keeps", async ({
  page,
}) => {
  await openRelics(page);
  await page.getByRole("tab", { name: "Rules" }).click();
  await page.getByRole("button", { name: "Add a rule" }).first().click();
  // Keep · All · of every one: it keeps all eight relics.
  await expect(page.locator("[data-rule='1']").getByText("Keeps 8")).toBeVisible();
  const saves = await calls(page, "store_save_relic_plan");
  expect((saves.at(-1)?.args as { plan: { rules: unknown[] } }).plan.rules).toEqual([
    { id: 1, verdict: "keep", count: { kind: "all" }, where: {} },
  ]);
});

test("nothing saved gets the default rules once, and is written back", async ({ page }) => {
  await openRelics(page, { store_relic_plan: null });
  await page.getByRole("tab", { name: "Rules" }).click();
  // Relics: Mythical and Legendary kept, the best 12 Epic, the best 6 Rare,
  // everything else Food. Gemstones: five keep rules, everything else Sell.
  await expect(page.locator("[data-rule]")).toHaveCount(11);
  const saves = await calls(page, "store_save_relic_plan");
  const saved = (saves[0]?.args as { plan: { version: number; rules: unknown[] } }).plan;
  expect(saved.version).toBe(3);
  expect(saved.rules).toHaveLength(5);
  // Nothing was replaced: no note.
  await expect(page.getByText(/The numbers of your rules now count/)).toBeHidden();
});

test("rules saved before are replaced once", async ({ page }) => {
  await openRelics(page, {
    store_relic_plan: {
      version: 2,
      rules: [{ id: 7, verdict: "sell", count: { kind: "all" }, where: {} }],
      gemRules: [],
      marks: { "11": "keep" },
      plans: [],
      use: { food: true, spare: false, basalt: [true, true, true, false, false] },
    },
  });
  await page.getByRole("tab", { name: "Rules" }).click();
  await expect(page.locator("[data-rule]")).toHaveCount(11);
  const saves = await calls(page, "store_save_relic_plan");
  const first = (saves[0]?.args as { plan: { marks: object } }).plan;
  expect(first.marks).toEqual({});
});

test("a Keep rule's number can count worn ones too", async ({ page }) => {
  await openRelics(page, {
    store_relic_plan: {
      ...NO_RULES,
      rules: [{ id: 1, verdict: "keep", count: { kind: "bestEach", n: 1 }, where: {} }],
    },
  });
  await page.getByRole("tab", { name: "Rules" }).click();
  const rule = page.locator("[data-rule='1']").first();
  const box = rule.getByRole("checkbox", { name: "Count worn ones too" });
  await expect(box).not.toBeChecked();
  await box.check();
  const saves = await calls(page, "store_save_relic_plan");
  const plan = saves.at(-1)?.args as { plan: { rules: { countWorn?: boolean }[] } };
  expect(plan.plan.rules[0].countWorn).toBe(true);
  await expect(box).toBeChecked();
});

test("a relic marked by hand decides where its rule stands", async ({ page }) => {
  await openRelics(page, { store_relic_plan: FOOD_PLAN });
  // Every relic is Food by the rule; one is marked Keep by hand.
  await card(page, "Rank 2 · level 0 of 6").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Mark Keep" }).click();
  const saves = await calls(page, "store_save_relic_plan");
  const plan = (saves.at(-1)?.args as { plan: { rules: unknown[]; marks: unknown } }).plan;
  // The first mark puts the hand rule at the top.
  expect(plan.rules[0]).toEqual({ id: 2, hand: true });
  expect(plan.marks).toEqual({ "32": "keep" });
  // The card shows a small hand on its verdict mark, and only that card.
  await expect(card(page, "Rank 2 · level 0 of 6").locator("[data-hand-mark]")).toHaveCount(1);
  await expect(page.locator("[data-hand-mark]")).toHaveCount(1);
  await page.getByRole("tab", { name: "Rules" }).click();
  await expect(page.locator("[data-rule]").first()).toContainText("Marked by hand");
  await expect(page.locator("[data-rule]").first()).toContainText("Keeps 1 · 0 as food");
  // Its bin asks first: the marks go with it.
  await page.locator("[data-rule]").first().getByRole("button", { name: "Delete rule" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Delete the marks of 1 relic?");
  await dialog.getByRole("button", { name: "Delete rule" }).click();
  const after = await calls(page, "store_save_relic_plan");
  expect((after.at(-1)?.args as { plan: { marks: unknown } }).plan.marks).toEqual({});
});

test("a click on a card's verdict steps its mark: Keep, Food, then the rule's again", async ({
  page,
}) => {
  await openRelics(page, { store_relic_plan: FOOD_PLAN });
  const relic = card(page, "Rank 2 · level 0 of 6");
  const marksAfterClick = async (name: string) => {
    await relic.getByRole("button", { name }).click();
    const saves = await calls(page, "store_save_relic_plan");
    return (saves.at(-1)?.args as { plan: { marks: unknown } }).plan.marks;
  };
  // Food by the rule: Keep by hand, then back to no mark — Food by hand
  // would say what the rule says already, so it is skipped.
  expect(await marksAfterClick("Food")).toEqual({ "32": "keep" });
  expect(await marksAfterClick("Keep")).toEqual({});
  // The click stayed on the mark: the card was not picked.
  await expect(relic).toHaveAttribute("aria-pressed", "false");
});

test("a click on a rule's Keep steps on to Food, not to Keep by hand", async ({ page }) => {
  await openRelics(page, {
    store_relic_plan: {
      ...FOOD_PLAN,
      rules: [{ id: 1, verdict: "keep", count: { kind: "all" }, where: {} }],
    },
  });
  const relic = card(page, "Rank 2 · level 0 of 6");
  const marks = async () =>
    ((await calls(page, "store_save_relic_plan")).at(-1)?.args as { plan: { marks: unknown } }).plan
      .marks;
  await relic.getByRole("button", { name: "Keep" }).click();
  expect(await marks()).toEqual({ "32": "food" });
  // From Food by hand straight back to the rule's Keep.
  await relic.getByRole("button", { name: "Food" }).click();
  expect(await marks()).toEqual({});
});

test("the ledger counts what the plans need per rank and grows every plan", async ({ page }) => {
  await openRelics(page, { store_relic_plan: FOOD_PLAN });
  await page.getByRole("tab", { name: "Ledger" }).click();
  await expect(page.locator("[data-ledger-rank='2'] td").nth(4)).toHaveText("2");
  await page.getByRole("button", { name: /Grow every plan ·/ }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Grow 1 plan?");
  await dialog.getByRole("button", { name: "Grow" }).click();
  await expect(page.getByText(/^Done: \d+ steps\.$/)).toBeVisible();
  expect((await calls(page, "relic_rank_up")).at(-1)).toMatchObject({ args: { relicId: 31 } });
});

test("the ledger says what the plans cost, also when too few Starstones are held", async ({
  page,
}) => {
  await openRelics(page, {
    store_relic_plan: { ...FOOD_PLAN, plans: [{ relicId: 31, rank: 4 }] },
    relic_inventory: { ...INVENTORY, starstones: 0 },
  });
  await page.getByRole("tab", { name: "Ledger" }).click();
  // The goal's cost, not what a run without Starstones could pay of it.
  await expect(page.getByText(/^Plans need [1-9]\d* Starstones\. You have 0\.$/)).toBeVisible();
});

test("a plan that stops short names what it lacks in its one hover", async ({ page }) => {
  await openRelics(page, {
    store_relic_plan: { ...FOOD_PLAN, plans: [{ relicId: 31, rank: 4 }] },
    relic_inventory: { ...INVENTORY, starstones: 0 },
  });
  await page.getByRole("tab", { name: "Ledger" }).click();
  await page.getByText(/^Stops at rank \d/).hover();
  const tip = page.getByRole("tooltip");
  const missing = tip.getByRole("group", { name: /^Still needed to reach rank 4/ });
  await expect(missing).toContainText(/Starstones\s*\d+/);
  const item = missing.getByRole("group", { name: /^(Basalt|Relics), rank \d$/ }).first();
  // Written out: the name is not left to a second hover inside this one.
  await expect(item).toHaveText(/(Basalt|Relics), rank \d\s*×\d+$/);
});

test("food can be picked by hand with no Starstones held", async ({ page }) => {
  await openRelics(page, { relic_inventory: { ...INVENTORY, starstones: 0 } });
  // Its level is at the top: only the items of the rank up are missing.
  await card(page, "Rank 1 · level 3 of 3").click();
  await expect(page.getByRole("button", { name: "Change food…" })).toBeVisible();
});

test("without the game the page says so instead of reading", async ({ page }) => {
  await openRelics(page, { bridge_health: { state: "offline" } });
  await expect(page.getByText("Connect the game to see your relics.")).toBeVisible();
  expect(await calls(page, "relic_inventory")).toEqual([]);
});

const lastPlan = async (page: Page) =>
  (await calls(page, "store_save_relic_plan")).at(-1)?.args as
    | {
        plan: {
          rules: { id: number }[];
          gemRules: { id: number }[];
          marks: Record<string, string>;
        };
      }
    | undefined;

test("Reset puts the relic rules back, takes the marks along and says how many", async ({
  page,
}) => {
  await openRelics(page, {
    store_relic_plan: { ...FOOD_PLAN, rules: [{ id: 1, hand: true }], marks: { "32": "keep" } },
  });
  await page.getByRole("tab", { name: "Rules" }).click();
  await page.getByRole("button", { name: "Reset" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("marks of 1 relic is deleted");
  await dialog.getByRole("button", { name: "Reset" }).click();
  const plan = (await lastPlan(page))?.plan;
  expect(plan?.rules).toHaveLength(5);
  expect(plan?.marks).toEqual({});
});

test("Reset on the gemstone rules leaves the relic rules alone", async ({ page }) => {
  await openRelics(page, { store_relic_plan: FOOD_PLAN });
  await page.getByRole("tab", { name: "Rules" }).click();
  await page.getByRole("button", { name: "Reset" }).nth(1).click();
  await page.getByRole("dialog").getByRole("button", { name: "Reset" }).click();
  const plan = (await lastPlan(page))?.plan;
  expect(plan?.gemRules).toHaveLength(6);
  expect(plan?.rules).toHaveLength(1);
});

test("the search box finds relics by the name as typed", async ({ page }) => {
  await openRelics(page);
  await page.getByPlaceholder("Search name…").fill("heart");
  await expect(page.getByRole("list", { name: "Volcardiac Heart" })).toHaveCount(1);
  await expect(page.getByRole("list", { name: "Mask of Rage" })).toHaveCount(0);
});

test("a gemstone filter tells the ones in a worn relic from the others", async ({ page }) => {
  await openRelics(page, {
    relic_inventory: {
      ...INVENTORY,
      relics: [
        relic(21, HEART, 4, 9, { equipped: true, sockets: [{ shape: "Circle", stoneId: 900 }] }),
        relic(13, MASK, 1, 0, { sockets: [{ shape: "Circle", stoneId: 901 }] }),
      ],
      stones: [
        { id: 900, typeId: 1, equipped: true },
        { id: 901, typeId: 1, equipped: true },
        { id: 902, typeId: 1, equipped: false },
      ],
    },
  });
  await page.getByRole("tab", { name: "Gemstones" }).click();
  await page.getByRole("button", { name: "Filter" }).first().click();
  await page.getByRole("button", { name: "Worn", exact: true }).click();
  await expect(page.getByText("1 of 3")).toBeVisible();
});

test("a Food relic that grows is marked Food again, unless Keep as food is unticked", async ({
  page,
}) => {
  await openRelics(page, { store_relic_plan: FOOD_PLAN });
  await card(page, "Rank 2 · level 6 of 6").click();
  await expect(page.getByRole("checkbox", { name: "Keep as food" })).toBeChecked();
  await page.getByRole("button", { name: "Grow to rank 3" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Grow to rank 3" }).click();
  await expect(page.getByText(/^Done: \d+ steps\.$/)).toBeVisible();
  await expect.poll(async () => (await lastPlan(page))?.plan.marks).toEqual({ "31": "food" });
});

test("unticked, a grown Food relic gets no mark", async ({ page }) => {
  await openRelics(page, { store_relic_plan: FOOD_PLAN });
  await card(page, "Rank 2 · level 6 of 6").click();
  await page.getByRole("checkbox", { name: "Keep as food" }).uncheck();
  await page.getByRole("button", { name: "Grow to rank 3" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Grow to rank 3" }).click();
  await expect(page.getByText(/^Done: \d+ steps\.$/)).toBeVisible();
  expect((await lastPlan(page))?.plan.marks ?? {}).toEqual({});
});

test.describe("while the page is open", () => {
  test.use({ pageClock: true });

  test("a relic the game hands out shows up without leaving the page", async ({ page }) => {
    const more = { ...INVENTORY, relics: [...INVENTORY.relics, relic(16, MASK, 1, 0)] };
    await openRelics(page, { relic_inventory: afterCalls(1, INVENTORY, more) });
    await expect(page.getByText("7 / 300")).toBeVisible();
    // One resource poll later the new relic is read.
    await page.clock.runFor(10_000);
    await expect(page.getByText("8 / 300")).toBeVisible();
  });
});
