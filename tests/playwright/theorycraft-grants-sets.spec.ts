/**
 * The theorycraft surfaces of the Optimizer.
 *
 *  - Masteries, Blessing and Relic (Scenario tab): ONE pick each,
 *    defaulting to what the champion has, changed in place via
 *    "Edit…" and restored by the trailing control. Alternatives were tried and
 *    taken back out — the pick changes a stat fold rather than the search
 *    space, and a run QUEUE is the general answer (BACKLOG F1h).
 *  - Sets: alternative set setups (F5b) — the ONE stack worth crossing, since
 *    a set requirement reshapes which gear is admissible. The run searches
 *    once per setup and ranks the results together; adding one is always
 *    offered, and REPEATS are dropped at run time rather than refused while
 *    being typed.
 */
import type { ChampionEffectRow } from "../../src/api";
import { expect, test, type Page } from "./fixtures";
import { layoutSettled } from "./settle";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** The default dump carries no mastery capture, so the mastery card shows its
 *  "nothing recorded" message instead of the picks. The card's OWN specs need
 *  a champion who has some. */
function storeWithMasteries() {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = { heroes: { "60": { masteryIds: [500112, 500121], masteries: { Attack: 75 } } } };
  return dump;
}

/** The Blessing card and the Relic card — one each,
 *  told apart by the restore control only that card holds. */
function blessingCard(page: Page) {
  return page
    .locator("div")
    .filter({ has: page.getByRole("button", { name: /^Restore equipped blessing$/ }) })
    .filter({ has: page.getByText("Blessing", { exact: true }) })
    .last();
}
function relicCard(page: Page) {
  return page
    .locator("div")
    .filter({ has: page.getByRole("button", { name: /^Restore equipped relic$/ }) })
    .filter({ has: page.getByText("Relic", { exact: true }) })
    .last();
}

/** Require setup 1's first set. A set tile is icon-only, so it is the
 *  numbered-value toggle carrying no text — unlike the header's
 *  Champion/Team mode pair. Sets with several viable piece counts answer a
 *  click with a count menu, which is the pre-existing gesture. */
async function requireFirstSet(page: Page) {
  await page.locator("button[value]").filter({ hasText: /^$/ }).first().click();
  const menu = page.getByRole("menuitem");
  if ((await menu.count()) > 0)
    await menu
      .filter({ hasText: /pieces/ })
      .first()
      .click();
}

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

test("a grant pick is changed in place, and restored from the same row", async ({ page }) => {
  await openOptimizer(page, "Scenario");
  const card = blessingCard(page);
  await expect(card).toBeVisible();
  // The fixture champion wears relic type 1 and NO blessing — each stated
  // plainly on its own card.
  await expect(relicCard(page)).toContainText("Unholy Grail");
  await expect(card).toContainText(/No blessing equipped/i);
  // The champion's own state wears no tag; only a theorycraft does.
  await expect(card.getByRole("img", { name: "theorycraft" })).toHaveCount(0);
  const restore = card.getByRole("button", { name: /^Restore equipped blessing$/ });
  // Always mounted, greyed while the pick already IS the equipped one.
  await expect(restore).toBeVisible();
  await expect(restore).toBeDisabled();
  // "Edit…" changes THIS pick — there is no add gesture any more.
  await expect(card.getByRole("button", { name: /^Try another/ })).toHaveCount(0);
  await card.getByRole("button", { name: "Edit…" }).first().click();
  // The picker narrows as you type.
  const search = page.getByPlaceholder("Search blessing…");
  await expect(search).toBeFocused();
  await search.fill("ward of");
  await expect(page.getByRole("button", { name: "Ward of the Fallen" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Phantom Touch" })).toHaveCount(0);
  await search.fill("");
  await page.getByRole("button", { name: "Ward of the Fallen" }).click();
  await expect(card).toContainText("Ward of the Fallen");
  // What it is sits beside the name.
  await expect(card).toContainText("Legendary · Dark");
  await expect(card.getByRole("img", { name: "theorycraft" }).first()).toBeVisible();
  await expect(restore).toBeEnabled();
  // A scored blessing offers its awakening rank; hers (none) is the default,
  // and a rank typed in is a theorycraft the restore takes back with the pick.
  const rank = card.getByPlaceholder("0");
  await expect(rank).toBeVisible();
  await rank.fill("6");
  await expect(card.getByRole("img", { name: "theorycraft" })).toHaveCount(1);
  // A Legendary at rank 6: the ranks stack to what the game's own
  // calculator returns (HP 7,500 + 1,000).
  await expect(card).toContainText("+8,500 HP");
  // The effect row wears the blessing's own art, and its hover lists what
  // every awakening rank adds in the game's words — the scored rank marked,
  // the game's text under it — whatever the fight scores.
  await card.getByRole("img", { name: "Ward of the Fallen" }).first().hover();
  const ranks = page.getByRole("tooltip", { name: /Ward of the Fallen/ });
  await expect(ranks).toContainText("1Starts Round with 1");
  await expect(ranks).toContainText("6Starts Round with 3");
  await expect(ranks).toContainText("High Awakening Bonus");
  await page.mouse.move(0, 0);
  await restore.click();
  await expect(card).not.toContainText("Ward of the Fallen");
  await expect(card.getByRole("img", { name: "theorycraft" })).toHaveCount(0);
});

test("the equipped relic is valued at its level, and another level can be tried", async ({
  page,
}) => {
  await openOptimizer(page, "Scenario");
  const card = relicCard(page);
  await expect(card).toBeVisible();
  // What it is — rarity, group, her relic's rank and level — beside the name.
  await expect(card).toContainText("Rare · Standard · Rank 3 · Level 9");
  // Kael's Unholy Grail is level 9. A relic's i-th stat opens at the i-th
  // opening level (0 / 9 / 15) and is read that many rungs DOWN its ladder:
  // ATK at rung 9, HP just opened at rung 0, C.DMG not open yet — which IS
  // a value, +0, never a bare name.
  await expect(card).toContainText("+204 ATK");
  await expect(card).toContainText("+900 HP");
  await expect(card).toContainText("+0% C.DMG");
  // The level field defaults to her relic's own level, and names the skill
  // level the grant reads at — relic level 9 steps it to 3.
  const level = card.getByPlaceholder("9");
  await expect(level).toBeVisible();
  await expect(card).toContainText("Effect at skill level 3");
  // Trying another level is a theorycraft of the SAME relic: the row marks
  // it Changed (the chip's hover says at which level), every value follows
  // (C.DMG opens at 15), and the relic's restore takes the level back too.
  await level.fill("15");
  await expect(card.getByRole("img", { name: "theorycraft" }).first()).toBeVisible();
  await expect(card).toContainText("Effect at skill level 5");
  await expect(card).toContainText("+306 ATK");
  await expect(card).toContainText("+2,424 HP");
  await expect(card).toContainText("+6% C.DMG");
  const restore = card.getByRole("button", { name: /^Restore equipped relic$/ });
  await expect(restore).toBeEnabled();
  await restore.click();
  await expect(card).toContainText("+204 ATK");
  await expect(card).not.toContainText("+306 ATK");
  await expect(restore).toBeDisabled();
  // The skill level is named ONCE, beside the level that sets it — the
  // row's own line does not repeat it.
  await expect(card.getByText(/Effect at skill level/)).toHaveCount(1);
  // The effect row wears the relic's art; its hover says what every skill
  // level adds in the game's own words (the corpus's per-level text), the
  // level in play marked, the game's text with it — nothing of it read
  // off the scorer.
  // Every row of the relic wears its art — the picker row, then one per
  // grant skill — so the FIRST effect row is the second such image.
  await card.getByRole("img", { name: "Unholy Grail" }).first().hover();
  const levels = page.getByRole("tooltip", { name: /Unholy Grail/ });
  await expect(levels).toContainText("6–8Damage +1%");
  await expect(levels).toContainText("18Damage +2%");
  await expect(levels).toContainText("Wearer deals 2% more damage");
  await page.mouse.move(0, 0);
  // A grant the Scenario cannot score still says what one unit is worth.
  await expect(card).toContainText(
    "Not counted. It would add +3% damage per turn of cooldown left on enemy skills",
  );
  // The catalogue reads each relic at its drop rank's ceiling — a Rare drops
  // at Rank 1, level 3 — with its game text, valued stats and level table,
  // so a row already says what picking it scores.
  // The relic row's Edit is the card's second (the blessing row comes first).
  await card.getByRole("button", { name: "Edit…" }).last().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByText("Unholy Grail", { exact: true }).hover();
  // Named: the mouse's path across the grid can leave a neighbour's plate
  // open for a beat.
  const plate = page.getByRole("tooltip", { name: /Unholy Grail/ });
  await expect(plate).toContainText("+104 ATK");
  await expect(plate).toContainText("6–8Damage +1%");
  await page.keyboard.press("Escape");
});

test("picking what the champion already has is the way back", async ({ page }) => {
  await openOptimizer(page, "Scenario");
  const card = blessingCard(page);
  await card.getByRole("button", { name: "Edit…" }).first().click();
  await page.getByRole("button", { name: "Ward of the Fallen" }).click();
  await expect(card.getByRole("img", { name: "theorycraft" }).first()).toBeVisible();
  // The fixture champion wears none, so "no blessing" IS the equipped state —
  // picking it clears the theorycraft rather than pinning an identical one.
  await card.getByRole("button", { name: "Edit…" }).first().click();
  await page.getByRole("button", { name: /Score with no blessing/i }).click();
  await expect(card.getByRole("button", { name: /^Restore equipped blessing$/ })).toBeDisabled();
});

test("the mastery card offers one page, edited in place", async ({ page }) => {
  await openOptimizer(page, "Scenario", { store_get: storeWithMasteries() });
  // No add gesture, and no cost line: one page is all a run scores.
  await expect(page.getByRole("button", { name: "Try another set" })).toHaveCount(0);
  await expect(page.getByText(/\d+ sets —/)).toHaveCount(0);
  const restore = page.getByRole("button", { name: "Restore equipped masteries" });
  await expect(restore).toBeVisible();
  await expect(restore).toBeDisabled();
  // Editing a node makes it a theorycraft; the chip says so and the way back
  // lights up. The Masteries card renders before Blessing & relic, so its
  // Edit is the first on the tab.
  await page.getByRole("button", { name: "Edit…" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // Deadly Precision, which this champion does NOT have.
  await dialog.getByRole("img", { name: "Deadly Precision", exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("img", { name: "theorycraft" }).first()).toBeVisible();
  await expect(restore).toBeEnabled();
});

test("the mastery editor opens with her own picks already selected", async ({ page }) => {
  await openOptimizer(page, "Scenario", { store_get: storeWithMasteries() });
  await page.getByRole("button", { name: "Edit…" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  // She has Blade Disciple (500112) and Heart of Glory (500121) and no
  // theorycraft. Opening the editor used to draw the bare theorycraft — null
  // here — so every node read as unpicked and the tree looked empty.
  //
  // Blade Disciple is hers; Deadly Precision she does NOT have.
  const ringOf = (name: string) =>
    dialog
      .getByRole("img", { name, exact: true })
      .locator("xpath=ancestor::*[contains(@class,'MuiBox-root')][1]")
      .evaluate((el) => getComputedStyle(el).borderTopWidth);
  // A pick is ringed; a node she has not taken is not.
  expect(parseFloat(await ringOf("Blade Disciple"))).toBeGreaterThan(1);
  expect(parseFloat(await ringOf("Deadly Precision"))).toBeLessThanOrEqual(1);
  // And her picks stand out from the ones she skipped: the unpicked node is
  // dimmed and drained of colour, the picked one is not.
  const lookOf = (name: string) =>
    dialog
      .getByRole("img", { name, exact: true })
      .locator("xpath=ancestor::*[contains(@class,'MuiStack-root')][1]")
      .evaluate((el) => {
        const s = getComputedStyle(el);
        return { opacity: parseFloat(s.opacity), filter: s.filter };
      });
  const mine = await lookOf("Blade Disciple");
  const notMine = await lookOf("Deadly Precision");
  expect(mine.opacity).toBeGreaterThan(notMine.opacity);
  expect(mine.filter === "none" || mine.filter === "").toBe(true);
  // Showing her own picks is not a theorycraft, so the way back stays off.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Restore equipped masteries" })).toBeDisabled();
});

test("a long effect description wraps instead of scrolling the card", async ({ page }) => {
  await openOptimizer(page, "Scenario", { store_get: storeWithMasteries() });
  // The reported defect: descriptions this long held one line and
  // pushed a horizontal scrollbar into the card instead of wrapping.
  const prose = page.getByText(/Increases damage inflicted against targets/).first();
  await expect(prose).toBeVisible();
  const box = await prose.boundingBox();
  const card = page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText(/Increases damage inflicted against targets/) })
    .last();
  const cardBox = await card.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(cardBox!.width);
  // Wrapped, not held on one line: several lines tall for a sentence this long.
  expect(box!.height).toBeGreaterThan(20);
  // And the card itself never scrolls sideways.
  const overflow = await card.evaluate((el) => {
    for (const n of [el, ...Array.from(el.querySelectorAll("*"))] as HTMLElement[]) {
      if (n.scrollWidth > n.clientWidth + 1)
        return `${n.className}: ${n.scrollWidth}>${n.clientWidth}`;
    }
    return null;
  });
  expect(overflow).toBeNull();
});

test("a grant that moves with the build says how it moves", async ({ page }) => {
  // Typed as the wire row, so a renamed field breaks the spec, not the screen.
  const row = (
    r: Pick<ChampionEffectRow, "skillId" | "name"> & Partial<ChampionEffectRow>,
  ): ChampionEffectRow => ({
    description: null,
    ig: 0,
    dmul: 0,
    rider: 0,
    taken: 0,
    active: true,
    unresolved: [],
    chance: null,
    modeled: true,
    ...r,
  });
  await openOptimizer(page, "Scenario", {
    optimizer_effect_rows: [
      // A share of her own DEF, two bonuses while her MAX HP is under the
      // enemy's, and a rider that scales with her ATK.
      row({
        skillId: 3000049,
        name: "Sinners' Cloak",
        stats: [{ axis: 2, value: 120, share: { from: 2, k: 0.12 } }],
      }),
      row({
        skillId: 3000052,
        name: "Skull of Treason",
        gates: [
          {
            axis: 0,
            threshold: 100_000,
            above: false,
            strict: true,
            ig: 0.2,
            dmul: 0.5,
            taken: 0,
            active: true,
          },
        ],
      }),
      // `>=`: the threshold itself counts.
      row({
        skillId: 3000060,
        name: "Vigor Mortis",
        gates: [
          {
            axis: 1,
            threshold: 3_000,
            above: true,
            strict: false,
            ig: 0,
            dmul: 0.1,
            taken: 0,
            active: true,
          },
        ],
      }),
      row({
        skillId: 3000035,
        name: "Moondeath Orchid",
        rider: 400,
        riderShare: { from: 1, k: 0.4 },
      }),
    ],
  });
  const card = relicCard(page);
  await expect(card).toContainText("+12% of DEF");
  // Each of a gate's channels carries the condition, not only the last.
  await expect(card).toContainText("Ignores 20% of the enemy's DEF while HP is below 100,000");
  await expect(card).toContainText("+50% damage while HP is below 100,000");
  await expect(card).toContainText("+10% damage while ATK is at least 3,000");
  await expect(card).toContainText("Bonus damage of 40% ATK");
  // A rider that moves with the build reorders builds: it is no constant.
  await expect(card.getByText("constant — ranking unchanged")).toHaveCount(0);
});

test("adding a setup is always offered, and repeats cost no search", async ({ page }) => {
  await openOptimizer(page, "Sets");
  const add = page.getByRole("button", { name: "Add alternative" });
  // Always enabled: adding a block is how you START
  // authoring one, so it must not wait for the previous to say something.
  await expect(add).toBeEnabled();
  await add.click();
  // Two empty setups are the SAME setup — the run drops the repeat rather
  // than searching identical gear twice, and the tab says so. Scoped to the
  // tab: the run cost is ALSO stated beside Optimize (where the press is
  // committed to), so a bare page-wide match is ambiguous by design.
  const summary = page.getByText(/runs?, ranked together/);
  await expect(summary).toContainText(/1 run\b/);
  await expect(summary).toContainText(/1 duplicate skipped/);
  // Once setup 1 says something, the two differ and both are worth a search.
  await requireFirstSet(page);
  await expect(summary).toContainText(/2 runs/);
});

test("the Sets tab names the champion's current sets", async ({ page }) => {
  await openOptimizer(page, "Sets");
  // Every rule on this tab is a change from what she has on, so the tab says
  // what that is. The fixture champion wears no
  // complete set, which is stated rather than left blank.
  await expect(page.getByText("Wears now")).toBeVisible();
  await expect(page.getByText("no complete set")).toBeVisible();
});

test("adding a setup names both, and removing takes the tab back to one", async ({ page }) => {
  await openOptimizer(page, "Sets");
  await requireFirstSet(page);
  await page.getByRole("button", { name: "Add alternative" }).click();
  // A lone setup is just "the sets" and carries no heading; a second one
  // makes both name themselves.
  await expect(page.getByText("Alternative 1", { exact: true })).toBeVisible();
  await expect(page.getByText("Alternative 2", { exact: true })).toBeVisible();
  await expect(page.getByText(/runs?, ranked together/)).toContainText(/2 runs/i);
  // Every setup carries Remove while there are two — the second here.
  await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(2);
  await page.getByRole("button", { name: "Remove" }).last().click();
  await expect(page.getByText("Alternative 2", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Alternative 1", { exact: true })).toHaveCount(0);
  // The last setup can never go: with one left, no Remove is offered.
  await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(0);
});

test("removing the FIRST setup keeps the second's rules", async ({ page }) => {
  // Only the alternatives after the first could go.
  await openOptimizer(page, "Sets");
  // Setup 1 requires a set; setup 2 stays empty — the two differ.
  await requireFirstSet(page);
  await page.getByRole("button", { name: "Add alternative" }).click();
  const required = page.getByRole("button", { name: /^✓/ });
  await expect(required).toHaveCount(1);
  await page.getByRole("button", { name: "Remove" }).first().click();
  // One setup left — the second, which required nothing.
  await expect(page.getByText("Alternative 1", { exact: true })).toHaveCount(0);
  await expect(required).toHaveCount(0);
});
