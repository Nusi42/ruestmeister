/**
 * Stored data the current model does not recognise must DEGRADE, never crash.
 *
 * No legacy support (nothing has shipped, models migrate outright) — but that
 * is a separate promise from this one: whatever a store row happens to hold,
 * opening the Optimizer may not take the page down. The real report that
 * prompted this: a champion's stored settings still carried the retired
 * 16-row `stats` array (anomalous axes had sliders for one build), and the
 * Stats tab threw `Cannot read properties of undefined (reading 'priority')`
 * before rendering a single row.
 *
 * Everything below is a shape the normalizers (`mergeSettings`,
 * `normalizeSavedRun`, `decodeTags`) are the ONE door for. A throw here
 * means a door let something through.
 */
import { expect, test } from "./fixtures";
import { mockTauri } from "./tauri-mock";

/** The stat row shape the settings model uses. */
const statRow = (priority = 0) => ({ priority, min: null, max: null, cap: null });

/** Stored settings from before the anomalous axes lost their sliders: 16 rows,
 *  the last eight carrying weights and floors no UI can reach any more. */
const sixteenRowSettings = {
  stats: Array.from({ length: 16 }, (_, s) =>
    s >= 8 ? { priority: 40, min: 0.05, max: null, cap: null } : statRow(),
  ),
  ehpPriority: 50,
  slots: {},
  pool: { othersGear: true, excludedChampions: [], excludedTags: [] },
};

/** Every field the tabs iterate or index, holding something that is not what
 *  its type claims — the shapes that throw rather than render wrong. */
const typeConfusedSettings = {
  // Fewer rows than axes: indexing HP/DEF/C.RATE must still work.
  stats: [statRow(), null],
  ehpPriority: 50,
  // Objects where arrays belong (`.reduce`, `.includes`, `.map` sites).
  requiredSets: {},
  excludedSets: 3,
  tieTolerance: "3 percent",
  slots: { "1": { mains: "not-a-list", ascend: "not-a-set" } },
  pool: { othersGear: true, excludedChampions: 5, excludedTags: {} },
  glyphs: "not-an-object",
  masteries: "not-an-array",
  damage: {
    priority: 0,
    enemy: {
      kind: "nonsense",
      hp: "lots",
      place: { t: "dungeon", stage: "seven" },
      source: { t: "stage", who: "nobody", sheet: [1, 2] },
    },
  },
  context: { aura: "none", areaBonuses: [] },
};

/** A saved run whose builds the model cannot read: `inferRunMode` indexes
 *  `totals` during the STORE DECODE, so a bad row here took down the whole
 *  page rather than one tab. */
const brokenRun = {
  championId: 60,
  // A score high enough to reach the `totals` dereference, and no totals.
  builds: [null, { score: 5000 }, { score: 1, totals: [1, 2], piece_ids: [] }],
  survival: true,
  finishedMs: 1,
};

/** A saved run whose DIVISORS are not what they claim. They are
 *  handed straight back to Rust to re-score the reference row, so a shape
 *  the command cannot apply must read as "no divisors" — the row then keeps
 *  the score it was stored with, exactly as every run before this one does.
 *  A `stats` array of strings is the shape that would otherwise reach the
 *  backend as an array of NaN divisors and come back dividing by nothing. */
const brokenPotentialsRun = {
  championId: 60,
  builds: [{ score: 1, totals: [1, 2], piece_ids: [] }],
  survival: true,
  finishedMs: 1,
  currentScore: 0.5,
  potentials: { stats: ["lots", null], ehp: "plenty", damage: {} },
};

/** A queue whose held row is ONE BUILD'S pieces, flat — the shape every doc
 *  written before holding several builds carries, when a subject could hold only one.
 *  It must read back as that single build rather than as a row of one-piece
 *  builds, and a row of nonsense must read as no hold at all. */
const flatHold = {
  entries: [
    {
      id: "kael",
      kind: "single",
      state: "done",
      heroId: 60,
      presetId: null,
      settings: null,
      reserves: true,
      reserveTop: 1,
      outcome: null,
      skipped: false,
    },
  ],
  reserved: { kael: [9001, 9002] },
  held: { kael: [9001, 9002], ghost: "not a list" },
};

/**
 * An eHP-ONLY run in a fight that folds anomalous damage-taken axes.
 *
 * `inferRunMode` recognises such a run by its score BEING its eHP — and the
 * solver's eHP divides by `1 − Σ taken` (Rust `ehp_at`). Compared against the
 * unfolded curve, a run whose builds carry 🛡 substats stops being recognised,
 * `survival` reads false and the score column renders raw eHP as a percentage
 * — the "1142727276.4%" defect this inference exists to prevent, back again
 * through a different door.
 *
 * Boss target: the folded axes are PvE 🛡 (ANOM 4 → solver 12) and Boss 🛡
 * (ANOM 6 → solver 14). 0.025 each = Σ 0.05, so the score is the eHP of
 * HP 40,000 / DEF 2,000 divided by 0.95.
 */
const foldedSurvivalRun = {
  championId: 60,
  builds: [
    {
      score: 112563.59134970538,
      totals: [40000, 0, 2000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.025, 0, 0.025, 0],
      piece_ids: [],
      sets: [],
      damage: null,
    },
  ],
  // Deliberately NOT stored: a stored `true` short-circuits the inference and
  // this test would pass whatever the arithmetic did.
  survival: false,
  complete: true,
  settings: { ehpPriority: 100, damage: { enemy: { kind: "boss", dungeon: false } } },
  finishedMs: 1,
};

/** A scoreable skill whose axes reach into the SOLVER space (8..15). Profile
 *  axes are solver-width by nature while `settings.stats` is the classic 8, so
 *  every read indexed by a profile axis has to survive the gap — that is the
 *  shape the reported crash actually took. */
const solverWidthProfile = [
  {
    kitIndex: 0,
    form: 1,
    active: true,
    maxLevel: 1,
    level: 1,
    booked: 1,
    books: [],
    skillId: 1,
    name: "A1",
    description: null,
    formulas: ["3.0 ATK"],
    // ATK + C.DMG + two ANOMALOUS axes (8 = PvE ⚔, 10 = Boss ⚔).
    axes: [1, 7, 8, 10],
    partial: false,
    linear: { c0: 0, coeff: [0, 3, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
    reason: null,
    unresolvedFormula: [],
    unresolvedCondition: [],
  },
];

/** Opens the Optimizer. An uncaught page error fails the test on its own —
 *  the crash guard is an auto fixture in `./fixtures`, applied suite-wide. */
async function openOptimizer(page: import("@playwright/test").Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
}

for (const [name, dump, extra] of [
  ["16-row stats from the retired anomalous sliders", { settings: { 60: sixteenRowSettings } }, {}],
  ["type-confused settings fields", { settings: { 60: typeConfusedSettings } }, {}],
  ["a saved run whose builds have no totals", { runs: { 60: brokenRun } }, {}],
  ["a saved run whose divisors are nonsense", { runs: { 60: brokenPotentialsRun } }, {}],
  ["a queue holding one build in the flat shape", { optimizerQueue: flatHold }, {}],
  [
    "tags whose list and memberships are not what they claim",
    {
      tags: {
        list: [null, 3, { id: "x" }, { id: 0, label: 7, color: "red", hidden: "yes" }],
        champions: { "60": 7, "61": [0] },
        gear: "nope",
        autoTag: { topN: 1, tag: 99 },
      },
    },
    {},
  ],
  [
    "a damage profile whose axes reach past the stat rows",
    // A weighted Damage, so the tab evaluates axis ownership for real.
    { settings: { 60: { ...sixteenRowSettings, damage: { priority: 60 } } } },
    { optimizer_skill_profile: solverWidthProfile },
  ],
] as const) {
  test(`the Optimizer opens on ${name}`, async ({ page }) => {
    await mockTauri(page, {
      overrides: {
        ...extra,
        store_get: {
          accountId: "test-social-1",
          label: "Test Account",
          lastSyncMs: 1,
          artifacts: { artifacts: [] },
          champions: {
            champions: [
              {
                id: 60,
                typeId: 1001,
                name: "Kael",
                level: 60,
                stars: 6,
                rank: 6,
                artifacts: [],
              },
            ],
          },
          bonuses: {},
          tags: null,
          ui: null,
          builds: [],
          settings: {},
          presets: [],
          runs: {},
          familyMs: { artifacts: 1, champions: 1, bonuses: 1 },
          ...dump,
        },
      },
    });

    await openOptimizer(page);

    // Every settings tab renders — the Stats tab is where the reported crash
    // fired, Scenario reads the enemy, Gear pool reads the list fields.
    for (const tab of ["Stats", "Scenario", "Slots & Glyphs", "Candidates"]) {
      await page.getByRole("tab", { name: tab, exact: true }).click();
      await expect(page.getByRole("tab", { name: tab, exact: true })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    }

    // The eight real stat rows survive whatever the store held.
    await page.getByRole("tab", { name: "Stats", exact: true }).click();
    for (const label of ["HP", "ATK", "DEF", "SPD"]) {
      await expect(page.getByRole("cell", { name: label, exact: true })).toBeVisible();
    }
  });
}

test("an eHP run is still recognised when the fight folds damage-taken axes", async ({ page }) => {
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
        runs: { 60: foldedSurvivalRun },
        familyMs: { artifacts: 1, champions: 1, bonuses: 1 },
      },
    },
  });
  await openOptimizer(page);
  await page.getByRole("tab", { name: /^Results/ }).click();

  // Recognised as an eHP run, so the score column is each build's SHARE of the
  // best eHP — the only build here is the best one. Unrecognised, this cell
  // would read the raw eHP as a percentage (~11,256,359%).
  await expect(page.getByRole("cell", { name: "100.0%", exact: true }).first()).toBeVisible();
});

test("a stored enemy with no kind opens as a Wave enemy", async ({ page }) => {
  // MIGRATION: the enemy kind is never "none" — a stored scenario
  // that omits it (or holds null) loads as a Wave enemy, and the kind buttons
  // offer no way back to none.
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
        settings: { 60: { damage: { enemy: { hp: 1000, def: 100, level: 60, kind: null } } } },
        presets: [],
        runs: {},
        familyMs: { artifacts: 1, champions: 1, bonuses: 1 },
      },
    },
  });
  await openOptimizer(page);
  await page.getByRole("tab", { name: "Scenario", exact: true }).click();
  const wave = page.getByRole("button", { name: "Wave enemy", exact: true }).first();
  await expect(wave).toHaveAttribute("aria-pressed", "true");
  // Pressing the lit kind keeps it — there is no "none" to fall back to.
  await wave.click();
  await expect(wave).toHaveAttribute("aria-pressed", "true");
});
