/**
 * THE STATS TAB'S ARENA COLUMN: the champion as met on
 * the other side in arena battles — each stat's typical value over its range.
 * It must fill on the Optimizer straight after start, not only once the
 * Arena or Routine page has been opened.
 */
import { DAY_MS } from "../../src/timeUnits";
import { expect, test, type Page } from "./fixtures";
import deDE from "../../src/i18n/catalogs/de-DE";
import { byArg, mockTauri } from "./tauri-mock";

const NOW = Date.now();

/** One enemy build of Kael (the Optimizer's first champion), made-up numbers. */
const build = (speed: number) => ({
  typeId: 1001,
  ally: false,
  heroId: 0,
  stats: { speed, maxHp: speed * 100, defence: 1_000 },
  sets: {},
  setSkills: [],
  pieces: [],
  masteries: [],
  level: 60,
  grade: 6,
  empower: 0,
  blessing: 0,
  blessingGrade: 0,
  relic: 0,
  relicRank: 0,
  relicLevel: 0,
  aura: {},
});

const battle = (i: number, speed: number) => ({
  id: `b${i}`,
  kind: "classic",
  // An enemy's build is read a day after its battle.
  atMs: NOW - 2 * DAY_MS - i * 60_000,
  enemyId: 100 + i,
  enemyName: `Enemy ${i}`,
  enemyTeams: [[1001]],
  enemyPower: 300_000,
  enemyAccountPower: 5_000_000,
  teams: [],
  myPower: 870_000,
  won: true,
  points: 8,
  rounds: [],
  fights: [{ key: `f${i}`, turns: 1, quick: false, units: [], builds: [build(speed)] }],
  chance: 0.6,
  tryN: 1,
  how: "auto",
});

const LOG = { battles: [battle(1, 210), battle(2, 230), battle(3, 250)] };

async function openStats(page: Page, log: unknown) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: { store_load_family: byArg("family", { arenaLog: log, routines: null }) },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Stats", exact: true }).click();
  return page
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: "SPD", exact: true }) })
    .first();
}

test("the Arena column fills on the Optimizer opened first", async ({ page }) => {
  const spdRow = await openStats(page, LOG);
  // The median of three equal-weight battles, over the range they span.
  await expect(spdRow).toContainText("230");
  await expect(spdRow).toContainText("210–250");
  // eHP is spread per build too, so its cell carries a median over a range.
  const ehpRow = page
    .getByRole("row")
    .filter({ has: page.getByRole("cell", { name: "eHP", exact: true }) })
    .first();
  await expect(ehpRow).toContainText(/\d–\d/);
  // Their SPD aims like the enemy column's: the Min that outruns it.
  await spdRow.getByRole("button", { name: "230", exact: true }).click();
  await expect(spdRow.getByRole("spinbutton").first()).toHaveValue("231");
});

// Arena values never move the table: a row with them stands exactly as high
// as one without, and the column keeps its width.
test("arena values add no height and no width", async ({ page }) => {
  const empty = await openStats(page, null);
  await expect(empty).toContainText("SPD");
  const before = (await empty.boundingBox())!.height;
  const header = page.getByRole("columnheader").filter({ hasText: /^Arena/ });
  const width = (await header.boundingBox())!.width;
  const filled = await openStats(page, LOG);
  await expect(filled).toContainText("210–250");
  expect((await filled.boundingBox())!.height).toBe(before);
  // One width, met or not.
  expect((await header.boundingBox())!.width).toBe(width);
  // …and the range under the last row stays inside the table: no scrollbar.
  const overflow = await page
    .getByRole("table")
    .filter({ hasText: "Reachable" })
    .evaluate((t) => t.parentElement!.scrollHeight - t.parentElement!.clientHeight);
  expect(overflow).toBe(0);
  await page.screenshot({ path: test.info().outputPath("arena-column.png") });
});

// The range under the median reads in full — an eHP in the millions
// included — in both languages, and never pushes the table out of its card.
for (const [lang, statsTab] of [
  ["en-US", "Stats"],
  ["de-DE", deDE["optimizer.tabStats"]],
] as const) {
  test(`the Arena range is not cut with an ellipsis (${lang})`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1200 });
    await page.addInitScript((l) => localStorage.setItem("ruestmeister.lang", l), lang);
    // maxHp = speed * 100, so the eHP range runs into the millions.
    const big = { battles: [battle(1, 210_000), battle(2, 230_000), battle(3, 310_000)] };
    await mockTauri(page, {
      overrides: { store_load_family: byArg("family", { arenaLog: big, routines: null }) },
    });
    await page.goto("/");
    await page.getByRole("button", { name: "Optimizer", exact: true }).click();
    await page.getByRole("tab", { name: statsTab, exact: true }).click();
    const card = page.getByRole("table").filter({ hasText: "Arena" }).first();
    const ranges = card.locator("tbody td span").filter({ hasText: /\d[–-]\d/ });
    await expect(ranges.first()).toBeVisible();
    expect(await ranges.count()).toBeGreaterThan(1);
    await page.screenshot({ path: test.info().outputPath(`arena-range-${lang}.png`) });
    const cut = await ranges.evaluateAll((els) =>
      els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent),
    );
    expect(cut).toEqual([]);
    // The table keeps inside its card: nothing scrolls sideways.
    const overflow = await card.evaluate(
      (t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
}

// THE SETS TAB'S "MET IN ARENA": the set combinations
// the arena met her in, the most worn first, each a framed chip whose menu
// adds it as one more alternative.
test("the Sets tab lists the set combinations met and adds one as an alternative", async ({
  page,
}) => {
  const worn = (i: number, sets: Record<string, number>) => {
    const b = battle(i, 200);
    b.fights[0]!.builds[0] = { ...build(200), sets } as (typeof b.fights)[0]["builds"][0];
    return b;
  };
  // Lifesteal (9) is a 4-piece set, Speed (4) a 2-piece one.
  const log = {
    battles: [worn(1, { "9": 4, "4": 2 }), worn(2, { "9": 4, "4": 2 }), worn(3, { "4": 6 })],
  };
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: { store_load_family: byArg("family", { arenaLog: log, routines: null }) },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Sets", exact: true }).click();
  await expect(page.getByText("Met in arena", { exact: true })).toBeVisible();
  const combos = page.getByRole("button", { name: "Sets met in arena" });
  await expect(combos).toHaveCount(2);
  await expect(combos.first()).toContainText("67%");
  await page.screenshot({ path: test.info().outputPath("sets-met.png") });
  await combos.first().click();
  await page.getByRole("menuitem", { name: /Add alternative/ }).click();
  await expect(page.getByText("Alternative 2", { exact: true })).toBeVisible();
});

// THE SCENARIO TAB'S "MET IN ARENA": the blessing,
// relic and capstone masteries the arena met her with, in each card's title
// row; a card whose kind was never met says nothing.
test("the Scenario cards show what the arena met her wearing", async ({ page }) => {
  const worn = (i: number) => {
    const b = battle(i, 200);
    b.fights[0]!.builds[0] = {
      ...build(200),
      blessing: 1101,
      blessingGrade: 3,
      relic: 1,
      masteries: [500161],
    } as (typeof b.fights)[0]["builds"][0];
    return b;
  };
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: { battles: [worn(1), worn(2)] },
        routines: null,
      }),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  // One line per card: masteries, blessing, relic.
  await expect(page.getByText("Met in arena", { exact: true })).toHaveCount(3);
  await page.screenshot({ path: test.info().outputPath("scenario-met.png") });
});
