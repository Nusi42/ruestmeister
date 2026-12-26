/**
 * The Results table's "From" column — which alternative produced a build,
 * with set setups (F5b) and grant variants crossed into one stack.
 *
 * The column carries the table's longest free text, and the table is
 * `nowrap` + fixed layout: an unconstrained cell paints its tag straight over
 * the Score beside it. So the geometry is pinned
 * here, not just the wording.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri } from "./tauri-mock";

/** The widest pairing the corpora can produce: the longest blessing name
 *  against the longest relic name, under a named setup. Anything narrower
 *  would let a regression through. */
const WIDEST_BLESSING = 2102; // Intimidating Presence
const WIDEST_RELIC = 20; // Volcardiac Heart

/** A stored run over TWO setups × TWO grant variants, i.e. the four-search
 *  stack the column exists for. Scores descend so the ranked order is stable. */
const stackedRun = {
  championId: 60,
  builds: [0, 1, 2, 3].map((n) => ({
    score: 100 - n,
    totals: [40000, 0, 2000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.025, 0, 0.025, 0],
    piece_ids: [],
    sets: [],
    damage: null,
    setup: n % 2,
    grant: n < 2 ? 0 : 1,
  })),
  survival: false,
  complete: true,
  settings: {
    ehpPriority: 100,
    damage: { enemy: { kind: "boss", dungeon: false } },
    // The two authored grant picks, which is what names the variants.
    blessingId: WIDEST_BLESSING,
    blessingAlternatives: [null],
    relicId: WIDEST_RELIC,
    relicAlternatives: [],
    setAlternatives: [{ requiredSets: [{ set: 1, pieces: 2 }], excludedSets: [] }],
  },
  finishedMs: 1,
};

async function openResults(page: Page) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: {
      store_get: {
        accountId: "test-social-1",
        label: "Test Account",
        lastSyncMs: 1,
        artifacts: { artifacts: [] },
        champions: {
          champions: [
            { id: 60, typeId: 1001, name: "Kael", level: 60, stars: 6, rank: 6, artifacts: [] },
          ],
        },
        bonuses: {},
        tags: null,
        ui: null,
        builds: [],
        settings: {},
        presets: [],
        runs: { 60: stackedRun },
        familyMs: { artifacts: 1, champions: 1, bonuses: 1 },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: /^Results/ }).click();
}

test("a stacked run names which alternative each build came from", async ({ page }) => {
  await openResults(page);
  await expect(page.getByRole("columnheader", { name: "From" })).toBeVisible();
  const first = page.getByRole("row").filter({ hasText: "10000.0%" }).first();
  // The setup half is TEXT (a setup has no art), the grant half is the ART —
  // its name rides the image's alt and the hover, the way every other grant
  // surface in the app draws one.
  await expect(first).toContainText("Alternative");
  // Cell 0 is the HOLD press, cell 1 the rank — the From tag is the third.
  const from = first.getByRole("cell").nth(2);
  await expect(from.getByRole("img", { name: "Intimidating Presence" })).toBeVisible();
  await expect(from.getByRole("img", { name: "Volcardiac Heart" })).toBeVisible();
  // A screen reader sees no icons, so the CELL still carries the whole tag.
  await expect(from).toHaveAttribute(
    "aria-label",
    "Alternative 1 · Intimidating Presence · Volcardiac Heart",
  );
});

test("the grant art explains itself on hover, never with a native title", async ({ page }) => {
  await openResults(page);
  const from = page
    .getByRole("row")
    .filter({ hasText: "10000.0%" })
    .first()
    .getByRole("cell")
    .nth(2);
  const art = from.getByRole("img", { name: "Intimidating Presence" });
  // House rule: the icons take no `title` — the wrapper explains them.
  await expect(art).not.toHaveAttribute("title", /./);
  await art.hover();
  // The hover names it AND says what it is, the same pair the picker shows.
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText("Intimidating Presence");
  await expect(tip).toContainText("Light");
});

test("the From tag never paints over the Score beside it", async ({ page }) => {
  await openResults(page);
  const row = page.getByRole("row").filter({ hasText: "10000.0%" }).first();
  const from = row.getByRole("cell").nth(2);
  const score = row.getByRole("cell").nth(3);
  const fromBox = await from.boundingBox();
  const scoreBox = await score.boundingBox();
  expect(fromBox).not.toBeNull();
  expect(scoreBox).not.toBeNull();
  // The cell must END before the score cell begins. This was the reported bug
  // with names in the column, and drawing art instead is only a fix while the
  // CONTENT also fits — so the content is measured too, not just the box.
  expect(fromBox!.x + fromBox!.width).toBeLessThanOrEqual(scoreBox!.x + 1);
  const fits = await from.evaluate((el) => el.scrollWidth <= el.clientWidth);
  expect(fits).toBe(true);
});

test("a half that reads the same on every build is not named", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  // One setup, two grant variants: naming "Alternative 1" on every row would tell
  // the builds apart not at all and eat the width the grant half needs.
  await mockTauri(page, {
    overrides: {
      store_get: {
        accountId: "test-social-1",
        label: "Test Account",
        lastSyncMs: 1,
        artifacts: { artifacts: [] },
        champions: {
          champions: [
            { id: 60, typeId: 1001, name: "Kael", level: 60, stars: 6, rank: 6, artifacts: [] },
          ],
        },
        bonuses: {},
        tags: null,
        ui: null,
        builds: [],
        settings: {},
        presets: [],
        runs: {
          60: {
            ...stackedRun,
            builds: stackedRun.builds.map((b) => ({ ...b, setup: 0 })),
            settings: { ...stackedRun.settings, setAlternatives: [] },
          },
        },
        familyMs: { artifacts: 1, champions: 1, bonuses: 1 },
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: /^Results/ }).click();
  const first = page.getByRole("row").filter({ hasText: "10000.0%" }).first();
  const from = first.getByRole("cell").nth(2);
  await expect(from.getByRole("img", { name: "Intimidating Presence" })).toBeVisible();
  await expect(first).not.toContainText("Alternative");
});
