/**
 * The panel redesign, guarded where it is easy to regress by hand.
 *
 * Each test below pins ONE decision from that round, and each of those
 * decisions was a defect first:
 *  - Slots & Ascension was nine tall tiles, an idiom nothing else in the
 *    optimizer used, with "✓ searched" spelled out nine times and the third
 *    mode reachable only by right-click.
 *  - An Effects chip showed its strength and nothing else, so a full row read
 *    "60% 60%" and identifying a pick meant hovering it.
 *  - Protect tags rendered live even with other champions' gear switched
 *    off, where nothing it stores can have any effect.
 *  - Every panel now carries the page header's own preset control, scoped to
 *    that panel.
 */
import { expect, test, type Page } from "./fixtures";
import { acceptConfirm, declineConfirm } from "./confirm";
import { layoutSettled } from "./settle";
import { DEFAULT_RESPONSES, mockTauri, storeWithTeams, teamOf } from "./tauri-mock";
import { pickTeamNamed } from "./picker";

/** Protect tags hides entirely until a tag marks at least one champion,
 *  so a test of its behaviour has to tag somebody first. */
const TAGGED = {
  store_get: {
    ...(DEFAULT_RESPONSES.store_get as Record<string, unknown>),
    tags: { champions: { "60": [0], "61": [1] } },
  },
};

async function openOptimizer(page: Page, tab: string, overrides?: Record<string, unknown>) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, overrides ? { overrides } : undefined);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: tab, exact: true }).click();
  await expect(page.getByRole("tab", { name: tab, exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await layoutSettled(page);
}

test("Slots & Ascension is a sheet: one row per slot, three named modes", async ({ page }) => {
  await openOptimizer(page, "Slots & Glyphs");
  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Slots & Ascension", { exact: true }) })
    .first();

  // Nine slots, nine tiles — a locked one keeps its place on the board rather
  // than leaving a hole in the grid.
  for (const slot of [
    "Weapon",
    "Helmet",
    "Shield",
    "Gauntlets",
    "Chestplate",
    "Boots",
    "Ring",
    "Amulet",
    "Banner",
  ])
    await expect(card.getByText(slot, { exact: true })).toBeVisible();

  // …and the two that are locked say what would unlock them.
  await expect(card.getByText("unlocks at ascension 5")).toBeVisible();
  await expect(card.getByText("unlocks at ascension 6")).toBeVisible();

  // All three modes are visible per tile, as ICONS carrying their names.
  // The third used to be right-click-only.
  const first = card.getByRole("group").first();
  for (const mode of ["Search", "Keep worn", "Empty"])
    await expect(first.getByRole("button", { name: mode, exact: true })).toBeVisible();

  // A slot in its default state says nothing loud — the tiles that differ are
  // the ones you see. "searched" appeared nine times before.
  await expect(card.getByText("searched")).toHaveCount(0);
});

/**
 * The board exists because the sheet before it changed height whenever a pick
 * changed: the mode toggle is one indivisible group, so once the stat chips
 * claimed enough width it wrapped and took all nine rows with it (measured
 * 42px → 99px). A grid cannot do that — this is the guard.
 */
test("picking main stats never changes the board's height", async ({ page }) => {
  await openOptimizer(page, "Slots & Glyphs");
  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Slots & Ascension", { exact: true }) })
    .first();
  const before = (await card.boundingBox())!.height;

  // Gauntlets: the multi-main slot, and the case that used to wrap.
  await card.getByRole("button", { name: "any" }).first().click();
  const picker = page.locator(".MuiPopover-paper");
  const options = picker.getByRole("button");
  const n = await options.count();
  for (let i = 2; i < Math.min(n, 8); i++) await options.nth(i).click();
  await page.keyboard.press("Escape");
  await layoutSettled(page);

  expect((await card.boundingBox())!.height).toBe(before);
});

/** "None" in a slot's main-stat pick clears the ticks in the popover only (an
 *  empty allow-list means "all", so nothing has no stored form): closing with
 *  no pick leaves the stored value, a pick stores exactly that stat. */
test("None in a slot's main-stat pick is a draft: no pick keeps the slot, a pick stores one", async ({
  page,
}) => {
  await openOptimizer(page, "Slots & Glyphs");
  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Slots & Ascension", { exact: true }) })
    .first();
  const picker = page.locator(".MuiPopover-paper");
  const options = picker.locator("button.MuiToggleButton-root");
  const allUnticked = async () => {
    for (let i = 0; i < (await options.count()); i++)
      await expect(options.nth(i)).toHaveAttribute("aria-pressed", "false");
  };

  const chips = await card.innerText();
  await card.getByRole("button", { name: "any" }).first().click();
  expect(await options.count()).toBeGreaterThan(1);
  await expect(options.first()).toHaveAttribute("aria-pressed", "true");

  // (1) None, then close without a pick: store and tile chip unchanged.
  await picker.getByRole("button", { name: "None", exact: true }).click();
  await allUnticked();
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  expect(await card.innerText()).toBe(chips);
  await card.getByRole("button", { name: "any" }).first().click();
  await expect(options.first()).toHaveAttribute("aria-pressed", "true");

  // (2) None, then stat 2: exactly that one is stored.
  await picker.getByRole("button", { name: "None", exact: true }).click();
  await allUnticked();
  const name2 = (await options.nth(1).innerText()).trim();
  await options.nth(1).click();
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
  await card.getByRole("button", { name: name2 }).first().click();
  await expect(options.nth(1)).toHaveAttribute("aria-pressed", "true");
  for (let i = 0; i < (await options.count()); i++)
    if (i !== 1) await expect(options.nth(i)).toHaveAttribute("aria-pressed", "false");
});

test("an Effects chip names itself, and only its ✕ removes it", async ({ page }) => {
  await openOptimizer(page, "Scenario");
  const enemy = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemy", { exact: true }) })
    .first();

  // An empty row explains itself instead of showing a lone button.
  await expect(enemy.getByText("none", { exact: true })).toBeVisible();

  await enemy.getByRole("button", { name: "+ Add" }).click();
  const popover = page.locator(".MuiPopover-paper");
  await expect(popover).toBeVisible();
  // Pick the first offered strength of the first enabled effect.
  await popover.getByRole("button", { name: /%$/ }).first().click();
  await page.keyboard.press("Escape");
  await layoutSettled(page);

  // The chip carries a NAME, not just a number. Before, the name lived on the
  // hover plate and a row of picks read "60% 60%".
  const chip = enemy.locator(".MuiStack-root").filter({ hasText: /%/ }).last();
  await expect(chip).toBeVisible();
  const removes = enemy.getByRole("button", { name: /^Remove / });
  await expect(removes).toHaveCount(1);

  // Removing is the marked gesture and nothing else: the chip body opens the
  // strength editor rather than destroying the pick.
  await expect(enemy.getByText("none", { exact: true })).toHaveCount(0);
  await removes.first().click();
  await layoutSettled(page);
  await expect(enemy.getByText("none", { exact: true })).toBeVisible();
});

test("the Effects catalogue is the whole game's, named, side by side, and filterable", async ({
  page,
}) => {
  // One grid for every "which effect?": names beside
  // the icons, buffs and debuffs as columns, a filter on top — and every
  // effect the game knows, not only the ones that move the numbers.
  await openOptimizer(page, "Scenario");
  const enemy = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemy", { exact: true }) })
    .first();
  await enemy.getByRole("button", { name: "+ Add" }).click();
  const grid = page.locator(".MuiPopover-paper");
  await expect(grid.getByText("Buffs", { exact: true })).toBeVisible();
  await expect(grid.getByText("Debuffs", { exact: true })).toBeVisible();

  await page.getByPlaceholder("Find…").fill("fervor");
  await expect(grid.getByText("Fervor", { exact: true })).toBeVisible();
  await expect(grid.getByText("Increase ATK", { exact: true })).toHaveCount(0);

  // Hex folds nothing, yet it is pickable: carried, it is seen by the
  // "if the target has …" skills.
  await page.getByPlaceholder("Find…").fill("hex");
  await grid.getByRole("button", { name: "Hex carried" }).click();
  await page.keyboard.press("Escape");
  await expect(enemy.getByRole("button", { name: "Remove Hex" })).toBeVisible();
});

test("a filled pick row clears in one gesture, and asks first", async ({ page }) => {
  // The clear ✕ sits BESIDE Add: emptying a full row
  // used to mean hunting every chip's own ✕.
  await openOptimizer(page, "Scenario");
  const enemy = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemy", { exact: true }) })
    .first();

  // Empty: only Add is offered — there is nothing to clear.
  await expect(enemy.getByRole("button", { name: /^Clear / })).toHaveCount(0);

  await enemy.getByRole("button", { name: "+ Add" }).click();
  const popover = page.locator(".MuiPopover-paper");
  await popover.getByRole("button", { name: /%$/ }).first().click();
  await page.keyboard.press("Escape");
  await layoutSettled(page);

  // Filled: the clear appears, and clearing a whole list ASKS like every
  // other big removal — cancelling leaves the picks alone.
  const clear = enemy.getByRole("button", { name: "Clear Effects" });
  await expect(clear).toBeVisible();
  await clear.click();
  await declineConfirm(page);
  await expect(enemy.getByText("none", { exact: true })).toHaveCount(0);

  await clear.click();
  await acceptConfirm(page, "Clear");
  await layoutSettled(page);
  await expect(enemy.getByText("none", { exact: true })).toBeVisible();
});

test("a pick row holds one line: two chips, then a count with everything on its hover", async ({
  page,
}) => {
  // Rows grew a line per pick; now the slots tab's
  // count rule applies: up to two are chips, more become "{n} picked".
  await openOptimizer(page, "Scenario");
  const enemy = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemy", { exact: true }) })
    .first();
  const row = enemy.getByText("Effects", { exact: true }).locator("../..");
  const before = (await row.boundingBox())!.height;

  await enemy.getByRole("button", { name: "+ Add" }).click();
  const popover = page.locator(".MuiPopover-paper");
  // An effect with no strength is one press, named "{effect} carried".
  const ons = popover.getByRole("button", { name: / carried$/ });
  for (let i = 0; i < 4; i++) await ons.nth(i).click();
  await page.keyboard.press("Escape");
  await layoutSettled(page);

  // Past two, no chip is drawn — only the count.
  await expect(enemy.getByRole("button", { name: /^Remove / })).toHaveCount(0);
  const more = enemy.getByText("4 picked", { exact: true });
  await expect(more).toBeVisible();
  expect((await row.boundingBox())!.height).toBe(before);

  // The hover lists all four, display only: no ✕ to mis-click.
  await more.hover();
  const plate = page.locator(".MuiTooltip-tooltip");
  await expect(plate.locator(".MuiStack-root").filter({ hasText: /\S/ })).toHaveCount(4 + 1);
  await expect(plate.getByRole("button", { name: /^Remove / })).toHaveCount(0);
});

test("chips wrap with whole names, and a squeezed one stays inside its border", async ({
  page,
}) => {
  // The chip's border shrank while its contents kept their width and spilled
  // over the next chip: the hover wrapper around
  // the body was a rigid flex item. Now the body is the item and gives.
  await openOptimizer(page, "Scenario");
  const enemy = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Enemy", { exact: true }) })
    .first();
  await enemy.getByRole("button", { name: "+ Add" }).click();
  const popover = page.locator(".MuiPopover-paper");
  // Two DIFFERENT effects: every press is named by its effect AND its
  // strength, so the first two 25% presses belong to two rows.
  const tiers = popover.getByRole("button", { name: / 25%$/ });
  await tiers.nth(0).click();
  await tiers.nth(1).click();
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 760, height: 1200 });
  await layoutSettled(page);

  // ✕ → hover span → the chip itself.
  const chips = enemy.getByRole("button", { name: /^Remove / }).locator("../..");
  await expect(chips).toHaveCount(2);
  const inside = () =>
    chips.evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth + 1));
  const cut = () =>
    chips.evaluateAll((els) =>
      els.some((el) =>
        Array.from(el.querySelectorAll("p, span")).some((n) => n.scrollWidth > n.clientWidth + 1),
      ),
    );
  // Side by side they would cut each other: the second takes its own line.
  expect(await inside()).toBe(true);
  expect(await cut()).toBe(false);
  // A line too narrow for even one name is the only place it is cut.
  await chips.first().evaluate((el) => {
    el.parentElement!.style.flex = "0 0 110px";
  });
  await expect.poll(cut).toBe(true);
  expect(await inside()).toBe(true);
});

test("Protect tags hides until a tag marks somebody", async ({ page }) => {
  await openOptimizer(page, "Slots & Glyphs");
  const pool = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Gear pool", { exact: true }) })
    .first();
  await expect(pool.getByText("Other champions' gear", { exact: true })).toBeVisible();
  await expect(pool.getByText("Protect tags", { exact: true })).toHaveCount(0);
});

test("Protect tags is inert while the pool it protects is switched off", async ({ page }) => {
  await openOptimizer(page, "Slots & Glyphs", TAGGED);
  const pool = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Gear pool", { exact: true }) })
    .first();
  await expect(pool.getByText("Protect tags", { exact: true })).toBeVisible();

  // With gear sharing off, no other champion's gear is in the pool, so no
  // tag can be taken from and the row cannot do anything. It used to render
  // live regardless and store a choice that had no effect.
  const share = pool.locator(".MuiSwitch-input").first();
  if (await share.isChecked()) await share.click();
  await layoutSettled(page);
  const protect = pool.getByText("Protect tags", { exact: true }).locator("../..");
  await expect(protect.getByRole("button", { name: "+ Add" })).toBeDisabled();

  await share.click();
  await layoutSettled(page);
  await expect(protect.getByRole("button", { name: "+ Add" })).toBeEnabled();
});

for (const [tab, panel] of [
  ["Stats", "Stats"],
  ["Scenario", "Scenario"],
  ["Sets", "Sets"],
  ["Slots & Glyphs", "Slots & Glyphs"],
] as const) {
  test(`${panel} carries its own preset control`, async ({ page }) => {
    await openOptimizer(page, tab);
    // Same shape as the page header's `[config ▾] [Reset]`, one level down.
    await expect(page.getByRole("button", { name: "No preset" }).first()).toBeVisible();
    await page.getByRole("button", { name: "No preset" }).first().click();
    const menu = page.locator(".MuiMenu-paper");
    await expect(menu.getByText("Save as…", { exact: true })).toBeVisible();
    await expect(menu.getByText(`No saved ${panel} presets yet`, { exact: true })).toBeVisible();
  });
}

/**
 * COPY cards between champions — the one-shot half of
 * the preset control. A preset answers "keep this setup and load it
 * anywhere"; copying answers "make her like him", which is the far more
 * common gesture and used to mean saving a preset nobody wanted.
 *
 * ONE `[Copy ▾]`, in the header (the tab bars' own
 * went); it opens with the tab on screen's cards ticked.
 */

test("Copy offers copying in both directions", async ({ page }) => {
  await openOptimizer(page, "Stats");
  await page.getByRole("button", { name: "Copy", exact: true }).last().click();

  const menu = page.getByRole("menu");
  await expect(menu.getByRole("menuitem", { name: /Copy from champion/ })).toBeVisible();
  await expect(menu.getByRole("menuitem", { name: /Copy to champions/ })).toBeVisible();
});

test("the copy picker is scoped to the team, and the scope can be dropped", async ({ page }) => {
  // A SAVED team of ONE out of the mock's two-champion roster, so the scope
  // has something to hide: Kael is in the team, Athel is on the account and
  // not. Saved, because one champion ticked and applied is no team at all;
  // a saved team is one however few it holds.
  await openOptimizer(page, "Stats", {
    store_get: storeWithTeams({ t1: teamOf([60], { name: "CB team" }) }),
  });
  await pickTeamNamed(page, /CB team/);

  await page.getByRole("button", { name: "Copy", exact: true }).last().click();
  await page.getByRole("menuitem", { name: /Copy to champions/ }).click();

  // Scoped to the team BY DEFAULT: copying a panel is nearly always about the
  // champions already on screen, and a long roster buries them.
  const dialog = page.getByRole("dialog");
  const scope = dialog.getByRole("button", { name: "This team" });
  await expect(scope).toHaveAttribute("aria-pressed", "true");
  await expect(dialog.getByText("Kael", { exact: false }).first()).toBeVisible();
  await expect(dialog.getByText("Athel", { exact: false })).toHaveCount(0);

  // …but it is a toggle, not a wall: copying to a champion outside the team
  // is rarer, not forbidden, so one click gives back the whole roster.
  await scope.click();
  await expect(scope).toHaveAttribute("aria-pressed", "false");
  await expect(dialog.getByText("Athel", { exact: false }).first()).toBeVisible();
});

test("with no team on screen the copy picker offers no scope at all", async ({ page }) => {
  await openOptimizer(page, "Stats");

  await page.getByRole("button", { name: "Copy", exact: true }).last().click();
  await page.getByRole("menuitem", { name: /Copy to champions/ }).click();

  // One champion is not a team — there is nothing to narrow TO, so the
  // toggle is absent rather than present and meaningless.
  await expect(page.getByRole("dialog").getByRole("button", { name: "This team" })).toHaveCount(0);
});

test("the copy picker narrows to the queue, and switching to a list ticks it", async ({ page }) => {
  // Athel waits in the queue; Kael is on screen and in no team, so the
  // queue is the only list offered — on by default, its champions ticked.
  const store = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  store.optimizerQueue = {
    entries: [
      {
        id: "q1",
        kind: "single",
        state: "waiting",
        heroId: 61,
        presetId: null,
        settings: null,
        reserves: true,
        reserveTop: 1,
        skipped: false,
      },
    ],
    reserved: {},
    held: {},
  };
  await openOptimizer(page, "Stats", { store_get: store });
  await page.getByRole("button", { name: "Copy", exact: true }).last().click();
  await page.getByRole("menuitem", { name: /Copy to champions/ }).click();

  const dialog = page.getByRole("dialog");
  const queue = dialog.getByRole("button", { name: "This queue" });
  await expect(queue).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "Table with stats" }).click();
  await expect(dialog.locator("tbody tr")).toHaveCount(1);
  await expect(dialog.locator("tbody tr.Mui-selected")).toHaveCount(1);
  await expect(dialog.getByText("Athel", { exact: false }).first()).toBeVisible();

  // Widening keeps the ticks: Kael shows, unticked.
  await queue.click();
  await expect(dialog.locator("tbody tr")).toHaveCount(2);
  await expect(dialog.locator("tbody tr.Mui-selected")).toHaveCount(1);
});

/**
 * The copy dialog's two answers — WHICH CARDS and WHICH CHAMPIONS — each say
 * what they hold rather than how much of it.
 */

test("the cards button names the cards, and counts only the tail", async ({ page }) => {
  // Stats is ONE card, so the button is that card's name and nothing else.
  await openOptimizer(page, "Stats");
  await page.getByRole("button", { name: "Copy", exact: true }).last().click();
  await page.getByRole("menuitem", { name: /Copy to champions/ }).click();
  // Scoped to the footer: the table's own controls also carry these words.
  const footer = page.locator(".MuiDialogActions-root");
  await expect(footer.getByRole("button", { name: "Stats" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Scenario is six, past the three the footer can spell — so three names,
  // then a count for the rest. A bare "6 cards" says how much moves, never
  // what, which is the entire question the dialog asks.
  await openOptimizer(page, "Scenario");
  await page.getByRole("button", { name: "Copy", exact: true }).last().click();
  await page.getByRole("menuitem", { name: /Copy to champions/ }).click();
  await expect(
    page
      .locator(".MuiDialogActions-root")
      .getByRole("button", { name: "Own champion, Masteries, Blessing +3 more" }),
  ).toBeVisible();
});

test("copy-to opens with everyone ticked, and the verb dies when emptied", async ({ page }) => {
  await openOptimizer(page, "Stats");
  await page.getByRole("button", { name: "Copy", exact: true }).last().click();
  await page.getByRole("menuitem", { name: /Copy to champions/ }).click();

  const dialog = page.getByRole("dialog");
  const apply = page.getByRole("button", { name: "Copy to them" });
  await expect(apply).toBeEnabled();

  // Everyone the dialog offers is ticked: copying to the champions on screen
  // is what the gesture is nearly always for. Untick to aim narrower.
  await dialog.getByRole("button", { name: "Table with stats" }).click();
  const rows = dialog.locator("tbody tr");
  const selected = dialog.locator("tbody tr.Mui-selected");
  const n = await rows.count();
  await expect(selected).toHaveCount(n);

  // Emptied, the verb goes dead rather than closing on a press that copies
  // to nobody.
  for (let i = 0; i < n; i++) await rows.nth(i).click({ modifiers: ["Control"] });
  await expect(selected).toHaveCount(0);
  await expect(apply).toBeDisabled();
});

/**
 * "All exact" covers EVERY glyph stat, the empty ones included.
 * Exact with no value means "strip the glyphs" — a real thing to
 * ask of the whole sheet — and a button named "all" that quietly skipped the
 * empty rows left them saying the opposite of what it claimed.
 */
test("All exact ticks every glyph stat, the empty ones too", async ({ page }) => {
  await openOptimizer(page, "Slots & Glyphs");
  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Glyph floors", { exact: true }) })
    .first();

  // Nothing is filled in, so this used to be disabled and do nothing at all.
  const rows = await card.getByRole("button", { name: "Exact", exact: true }).count();
  const ticked = () => card.locator('button[aria-pressed="true"]').count();
  expect(await ticked()).toBe(0);

  await card.getByRole("button", { name: "All exact" }).click();
  expect(await ticked()).toBe(rows);

  // The same button is the way back — pressing it again must not read as
  // broken, which is why it toggles rather than greying out.
  await card.getByRole("button", { name: "All floors" }).click();
  expect(await ticked()).toBe(0);
});

/**
 * …and coming back leaves the sheet as it was found.
 * "All exact" fills 0 into every empty stat; without this, "All floors" left
 * those zeroes behind as floors of "at least 0" — which constrain nothing,
 * yet mark the row touched and the run theorycrafted.
 */
test("All floors clears the zeroes it filled in, and keeps a typed floor", async ({ page }) => {
  await openOptimizer(page, "Slots & Glyphs");
  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Glyph floors", { exact: true }) })
    .first();
  // A touched row is the one showing a clear button — the sheet's own mark.
  const touched = () => card.locator('button[aria-label="Reset floor"]:visible').count();
  expect(await touched()).toBe(0);

  // One REAL floor, typed. It is the user's, not ours, so it must survive.
  const first = card.locator("input[type=text], input[type=number]").first();
  await first.fill("5");
  await expect.poll(touched).toBe(1);

  await card.getByRole("button", { name: "All exact" }).click();
  await expect.poll(touched).toBe(9);

  // Back to floors: the eight zeroes we filled in go, the typed 5 stays.
  await card.getByRole("button", { name: "All floors" }).click();
  await expect.poll(touched).toBe(1);
  await expect(first).toHaveValue("5");
});
