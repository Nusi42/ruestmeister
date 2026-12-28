/**
 * The champion card's HEADER — the same two lines the hover plate shows:
 *
 *   · the name FALLS BACK before it truncates: the full name where it fits,
 *     the game's short name where only that fits, an ellipsis last;
 *   · relic / blessing / mastery ride the name line as icons, right-aligned
 *     and never clipped — the name gives way to them, not the reverse;
 *   · her tags sit on the RIGHT of the "Lv · faction" line, one line only;
 *   · her aura holds the FOOT of the map column, level with the last stat
 *     row — the set legend takes what is left between the map and it.
 *
 * Pinned against the fixed card box, where a header that pushed past the
 * edge used to cut the icon cluster in half.
 */
import { expect, test, type Page } from "./fixtures";
import { layoutSettled } from "./settle";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import { champCell } from "./roster";

const LONG = "Siegfrund the Nephilim, Scourge of the Seven Seas";
const SHORT = "Siegfrund";

/** Kael renamed to something no 312px card can hold, with a short name to
 *  fall back to; Athel keeps a name that fits. Kael is tagged Arena. */
const HEADER_FIXTURE = {
  hero_search: [
    {
      id: 1001,
      name: LONG,
      shortName: SHORT,
      affinity: "magic",
      faction: "Dark Elves",
      rarity: "rare",
    },
    {
      id: 1022,
      name: "Athel",
      shortName: "Athel",
      affinity: "force",
      faction: "Banner Lords",
      rarity: "rare",
    },
  ],
  store_get: {
    ...(DEFAULT_RESPONSES.store_get as Record<string, unknown>),
    tags: { champions: { "60": [0] } },
  },
};

/** The card's name element: the parent of the probe that carries her full
 *  name (only a name with a short form to fall back to carries one). */
function nameOf(page: Page) {
  return page.getByText(LONG, { exact: true }).locator("..");
}

async function openCards(page: Page) {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: HEADER_FIXTURE });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await page.getByRole("button", { name: "Full cards" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await layoutSettled(page);
}

test("a name that does not fit the card falls back to the short name", async ({ page }) => {
  await openCards(page);
  // The short form is what the eye gets. The name element also carries the
  // full name as an unseen measuring probe — which is how it is found (the
  // probe's parent), and why `useInnerText`: plain text matching would count
  // the probe. The long one is measured, never read.
  await expect(nameOf(page)).toHaveText(SHORT, { useInnerText: true });
  await expect(page.getByText(LONG, { exact: true })).toBeHidden();
  // A name that fits stays whole.
  await expect(page.getByText("Athel", { exact: true })).toBeVisible();
});

test("the identity icons are whole and right-aligned; tags share the level line", async ({
  page,
}) => {
  await openCards(page);
  const name = nameOf(page);
  // Kael's relic (the fixture's Unholy Grail) is her one identity icon, so
  // it IS the cluster. The tags are right-aligned to the same column edge
  // on the line below, so the two right edges must agree — that edge is
  // the card's; the icon used to be cut in half past it.
  const relic = page.getByRole("img", { name: "Unholy Grail" }).first();
  await expect(relic).toBeVisible();
  const level = page.getByText("Lv 60 · Dark Elves", { exact: true });
  // Off the sidebar: it has an "Arena" page of its own.
  const tag = page.getByText("Arena", { exact: true }).and(page.locator(":not(nav *)")).first();
  await expect(tag).toBeVisible();
  const [relicBox, nameBox, levelBox, tagBox] = await Promise.all([
    relic.boundingBox(),
    name.boundingBox(),
    level.boundingBox(),
    tag.boundingBox(),
  ]);
  expect(relicBox && nameBox && levelBox && tagBox).toBeTruthy();
  const right = (b: { x: number; width: number }) => b.x + b.width;
  expect(Math.abs(right(relicBox!) - right(tagBox!))).toBeLessThan(1.5);
  expect(relicBox!.x).toBeGreaterThan(right(nameBox!) - 0.5);

  // The tag label sits on the SAME line as "Lv 60 · Dark Elves", to its
  // right — not on a row of its own under the body.
  expect(Math.abs(levelBox!.y - tagBox!.y)).toBeLessThan(4);
  expect(tagBox!.x).toBeGreaterThan(right(levelBox!));
});

test("the hover plate reads the same header", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides: HEADER_FIXTURE });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  // Hovering her row's portrait opens the plate, whose body sets its width
  // and whose name line fits into it.
  await champCell(page, SHORT).hover();
  await expect(page.getByText("Lv 60 · Dark Elves", { exact: true })).toBeVisible();
  const level = page.getByText("Lv 60 · Dark Elves", { exact: true });
  const tag = page.getByText("Arena", { exact: true }).last();
  await expect(tag).toBeVisible();
  const [levelBox, tagBox] = await Promise.all([level.boundingBox(), tag.boundingBox()]);
  expect(Math.abs(levelBox!.y - tagBox!.y)).toBeLessThan(4);
});

/** A captured sheet, so the stat column is drawn at full height — the aura
 *  aligns to ITS bottom, and with no capture there is nothing to align to. */
const SHEET = {
  Health: 20000,
  Attack: 3000,
  Defense: 2500,
  Speed: 200,
  Resistance: 100,
  Accuracy: 150,
  CriticalChance: 80,
  CriticalDamage: 200,
};

test("the aura sits at the foot of the map column, level with the last stat row", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, {
    overrides: {
      ...HEADER_FIXTURE,
      hero_stats: {
        1001: {
          hp: 125,
          atk: 93,
          def: 82,
          spd: 107,
          res: 30,
          acc: 0,
          critRate: 15,
          critDmg: 50,
          boss: false,
          aura: [
            {
              stat: "Health",
              absolute: false,
              amount: 0.25,
              area: null,
              element: null,
              faction: null,
            },
          ],
        },
      },
      store_get: {
        ...(HEADER_FIXTURE.store_get as Record<string, unknown>),
        bonuses: { heroes: { "60": { base: SHEET, total: SHEET } } },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await page.getByRole("button", { name: "Full cards" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(0);
  await layoutSettled(page);

  const aura = page.getByText("+25% HP", { exact: true });
  // The last stat row of the column: Damage where the host offers the
  // roster sweep (the Champions screen does), Ignore DEF otherwise — the
  // LAST of the two in the card is the bottom row either way. The card's
  // height budget is the stat column's plus a few px of slack, so the aura
  // on the card's bottom line is level with that row within the slack.
  const last = page.getByText(/^(Damage|Ignore DEF)$/).last();
  await expect(aura).toBeVisible();
  const [auraBox, lastBox] = await Promise.all([aura.boundingBox(), last.boundingBox()]);
  expect(auraBox && lastBox).toBeTruthy();
  const bottom = (b: { y: number; height: number }) => b.y + b.height;
  expect(Math.abs(bottom(auraBox!) - bottom(lastBox!))).toBeLessThan(12);
  // No "Aura" word in the card — the glyph says it.
  await expect(page.getByText("Aura", { exact: true })).toHaveCount(0);
});

/** A one-member team of Kael (tagged Arena, with an aura), the way the
 *  member-views spec builds one. */
function teamFixture() {
  const base = structuredClone(HEADER_FIXTURE.store_get) as Record<string, unknown>;
  return {
    ...HEADER_FIXTURE,
    hero_stats: {
      1001: {
        hp: 125,
        atk: 93,
        def: 82,
        spd: 107,
        res: 30,
        acc: 0,
        critRate: 15,
        critDmg: 50,
        boss: false,
        aura: [
          {
            stat: "Speed",
            absolute: false,
            amount: 0.19,
            area: null,
            element: null,
            faction: null,
          },
        ],
      },
    },
    store_get: {
      ...base,
      teams: {
        order: ["t1"],
        teams: {
          t1: {
            id: "t1",
            name: "CB team",
            color: null,
            entries: { "60": { savedAt: 1_700_000_000_000, gear: {} } },
            plan: null,
          },
        },
      },
    },
  };
}

test("the Teams member card carries her tags on the level line and her aura", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await mockTauri(page, { overrides: teamFixture() });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page
    .getByRole("tablist", { name: "Team tabs" })
    .getByRole("tab", { name: /^Gear/ })
    .click();
  await page.getByRole("button", { name: "Full cards" }).click();
  await layoutSettled(page);
  const level = page.getByText("Lv 60 · Dark Elves", { exact: true }).first();
  await expect(level).toBeVisible();
  // Off the sidebar: it has an "Arena" page of its own.
  const tag = page.getByText("Arena", { exact: true }).and(page.locator(":not(nav *)")).first();
  await expect(tag).toBeVisible();
  const [levelBox, tagBox] = await Promise.all([level.boundingBox(), tag.boundingBox()]);
  expect(Math.abs(levelBox!.y - tagBox!.y)).toBeLessThan(4);
  expect(tagBox!.x).toBeGreaterThan(levelBox!.x + levelBox!.width);
  // Her aura, in the card — and not a word over it.
  await expect(page.getByText("+19% SPD", { exact: true })).toBeVisible();
  await expect(page.getByText("Aura", { exact: true })).toHaveCount(0);
});
