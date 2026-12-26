/**
 * A page's "?" beside the app-bar title opens how it works. Every tab
 * renders, and a sentence that names a control carries that control's name,
 * never a raw {placeholder}.
 */
import corpus from "../../docs/reference/data/hero-affinities.json" with { type: "json" };
import type { Locator } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  ATHEL_DISTINCT,
  DEFAULT_RESPONSES,
  byArg,
  distinctHeroes,
  heroRow,
  mockTauri,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";

/** The champions and places the manuals' examples show, as the app names them. */
const HERO_ROWS = corpus.heroes
  .filter((h) => h.id % 10 === 0 && h.name != null)
  .map((h) => heroRow(h.id, h.name!, h.faction, h.affinity, h.rarity, h.role));
/** Base sheets for the Places manual's stage: without one a row has no stats. */
const STAGE_HEROES = new Set([21010, 4166, 4256, 2146, 3426, 3440, 3406, 2786, 2576, 1916]);
const HERO_STATS = Object.fromEntries(
  corpus.heroes
    .filter((h) => STAGE_HEROES.has(h.id))
    .map((h) => [h.id, { ...h.stats, boss: h.boss }]),
);

/** Settings with the Sellfile Creator in the sidebar, which is off by default. */
const CONFIG = {
  ...(DEFAULT_RESPONSES.get_config as Record<string, unknown>),
  sfc: { embed: true, serve: true, simple: true, autostart: false },
};

test.beforeEach(async ({ page }) => {
  await mockTauri(page, {
    overrides: { hero_search: HERO_ROWS, hero_stats: HERO_STATS, get_config: CONFIG },
  });
});

/** Every page with a manual, as the sidebar names it. */
const PAGES = [
  ["Battle", "How the Battle page works"],
  ["Routine", "How the Routine page works"],
  ["Farm", "How the Farm page works"],
  ["Arena stats", "How Arena stats works"],
  ["Gear", "How the Gear page works"],
  ["Champions", "How the Champions page works"],
  ["Teams", "How the Teams page works"],
  ["Optimizer", "How the Optimizer works"],
  ["Relics", "How the Relics page works"],
  ["Shard Tracker", "How the Shard Tracker works"],
  ["Index", "How the Index page works"],
  ["Places", "How the Places page works"],
  ["Sellfile Creator", "How the Sellfile Creator works"],
] as const;

/** `MANUAL_SHOTS=<folder>` keeps a picture of every tab, to look at. */
const SHOTS = process.env.MANUAL_SHOTS;

/** Walks a manual's tabs: text with no hole, and a picture for every section
 *  with every control it names on it. */
async function everyTab(manual: Locator, name: string) {
  // Up to eight tabs, each with several real cards.
  test.slow();
  const tabs = manual.getByRole("tab");
  await expect(tabs.first()).toBeVisible();
  for (let i = 0; i < (await tabs.count()); i++) {
    await tabs.nth(i).click();
    await expect(tabs.nth(i)).toHaveAttribute("aria-selected", "true");
    await expect(manual).not.toContainText("{");
    // Every section has a picture, and every control it names is on it
    // or listed as standing elsewhere (`ManualGroup.elsewhere`).
    await expect.soft(manual.locator("[data-no-shot]")).toHaveCount(0);
    await expect.soft(manual.locator("[data-unpinned]")).toHaveText([]);
    if (SHOTS) {
      const body = manual.locator("[data-manual-body]");
      // One picture per screenful: the card stays put while the text scrolls.
      for (let n = 0, more = true; more; n++) {
        // The app's own pictures load after the first paint.
        await expect
          .poll(() =>
            manual.evaluate((m) => [...m.querySelectorAll("img")].every((i) => i.complete)),
          )
          .toBe(true);
        await manual.screenshot({ path: `${SHOTS}/${name.replace(/ /g, "-")}-${i}-${n}.png` });
        more = await body.evaluate((e) => {
          const at = e.scrollTop;
          e.scrollTop += e.clientHeight - 60;
          return e.scrollTop > at;
        });
      }
    }
  }
}

for (const [nav, title] of PAGES) {
  test(`${nav}: every tab of the manual shows what it names`, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.goto("/");
    await page.getByRole("button", { name: nav, exact: true }).click();
    await page.getByRole("button", { name: title }).click();
    const manual = page.getByRole("dialog", { name: title });
    await everyTab(manual, nav);
    await manual.getByRole("button", { name: "Close" }).click();
    await expect(manual).toHaveCount(0);
  });
}

test("Battle manual: the cards section draws a card with what its lines describe", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle", exact: true }).click();
  await page.getByRole("button", { name: "How the Battle page works" }).click();
  const manual = page.getByRole("dialog", { name: "How the Battle page works" });
  await manual.getByRole("tab", { name: "Turns", exact: true }).click();
  const card = manual.locator("[data-card-granted]").locator("xpath=..");
  await expect(card).toContainText("6/9");
  await expect(card).toContainText("9/9");
  await expect(card).toContainText("−25%");
  await expect(card).toContainText("+10%");
  await card.screenshot({
    path: process.env.MANUAL_CARD_SHOT ?? test.info().outputPath("manual-battle-cards.png"),
  });
});

test("How the skill priorities work: every example stands beside its text", async ({ page }) => {
  // The test account's two champions, each with a first skill and a big one.
  const kit = (first: number) => [
    { typeId: first, name: "Slash", cooldown: 0, form: 1, side: "enemy" },
    { typeId: first + 1, name: "Storm", cooldown: 3, form: 1, side: "enemy" },
  ];
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      hero_kit: byArg("typeId", { 1001: kit(10011), [ATHEL_DISTINCT]: kit(10221) }),
      store_get: storeWithTeams(
        { t1: teamOf([60, 61], { name: "Crew", battle: { plan: [] } }) },
        { athelTypeId: ATHEL_DISTINCT },
      ),
    },
  });
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams", exact: true }).click();
  await page.getByRole("tab", { name: "Battle plan" }).click();
  await page.getByRole("button", { name: "How the skill priorities work" }).click();
  const manual = page.getByRole("dialog", { name: "How the skill priorities work" });
  await everyTab(manual, "Plan");

  // The example is in use: its own menu opens under the pins.
  await manual.getByRole("tab", { name: "A1, BEST, AUTO and GIVE UP" }).click();
  await manual.getByRole("button", { name: "What Best move aims for" }).click();
  await page.getByRole("menuitem", { name: "Most damage" }).click();
  await expect(manual.getByRole("button", { name: "What Best move aims for" })).toHaveText(
    "Most damage",
  );
});

test("a manual shows the real card, with a pin on every control its text names", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Battle", exact: true }).click();
  await page.getByRole("button", { name: "How the Battle page works" }).click();
  const manual = page.getByRole("dialog", { name: "How the Battle page works" });
  // The Run card as the page draws it, for an example team, and dead.
  await expect(manual.getByText("Battle plan", { exact: true }).first()).toBeVisible();
  // The press names the team's way; inert, so out of the accessibility tree.
  await expect(manual.getByRole("button", { name: "Battle plan" })).toHaveCount(0);
  // Run, Team, Equip team, Times — numbered in text order.
  const pins = manual.getByTestId("manual-pin");
  await expect(pins.first()).toBeVisible();
  expect(await pins.count()).toBeGreaterThanOrEqual(4);
  // A name in the text lights its pin.
  await manual.locator("p span", { hasText: "Times" }).first().hover();
  await expect(manual.locator("[data-testid=manual-pin][data-lit]")).toHaveCount(1);
});

test('a page without a manual has no "?"', async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Home", exact: true }).click();
  await expect(page.getByRole("button", { name: /^How the .* works$/ })).toHaveCount(0);
});

test('a page\'s own hover rides on the "?" — one icon beside the title', async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Gear", exact: true }).click();
  await page.getByRole("button", { name: "How the Gear page works" }).hover();
  await expect(page.getByRole("tooltip")).toContainText("opens the tag menu");
});

test("the Stats table in a narrow card keeps the enemy's numbers off Current", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("button", { name: "How the Optimizer works" }).click();
  const manual = page.getByRole("dialog", { name: "How the Optimizer works" });
  await manual.getByRole("tab", { name: "Scoring" }).click();
  // The eHP row: the widest numbers of the table.
  const row = manual.locator("tr", { hasText: "93,047" }).first();
  const now = row.getByText("93,047", { exact: true });
  const enemy = row.getByText("727,957", { exact: true });
  await expect(enemy).toBeVisible();
  await expect(async () => {
    const a = (await now.boundingBox())!;
    const b = (await enemy.boundingBox())!;
    // The number's box, not its cell: an overflowing number starts too early.
    const cell = (await row.locator("td", { hasText: "727,957" }).boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(cell.x);
    expect(cell.x).toBeGreaterThanOrEqual(a.x);
  }).toPass();
});

test("the Optimizer's manual draws the relation's own field and menu", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("button", { name: "How the Optimizer works" }).click();
  const manual = page.getByRole("dialog", { name: "How the Optimizer works" });
  await manual.getByRole("tab", { name: "Member limits", exact: true }).click();
  // The fields as the Stats tab draws them: "All" for every team-mate, a
  // portrait and the margin for one, and the loop's warning mark.
  const fields = manual.locator("[aria-haspopup=menu]");
  await expect(fields).toHaveCount(3);
  await expect(fields.nth(0)).toContainText("All");
  await expect(fields.nth(0)).toContainText("+1");
  await expect(fields.nth(1).locator("[data-portrait]")).toHaveCount(1);
  await expect(fields.nth(1)).toContainText("10");
  await expect(fields.nth(2)).toHaveAttribute("data-warn", "");
  // The menu's own rows, the dimmed one with its reason.
  for (const row of ["A number", "All members", "Only in a team"])
    await expect(manual.getByText(row, { exact: false }).first()).toBeVisible();
  await expect(manual.locator("li.Mui-disabled", { hasText: "Less than a champion" })).toHaveCount(
    1,
  );
});
