/**
 * The Results provenance line's SETTINGS warning ("the settings changed since
 * this run — re-run to match").
 *
 * It claims the live settings no longer match the ones that produced the
 * builds on screen, which is only worth saying when it is true. It was said
 * on essentially every restored run ("we pretty much
 * always show it"), because the comparison was a raw `JSON.stringify` of two
 * objects that are never BUILT the same way:
 *
 *  - the live settings come from `defaultSettings()` plus reducer edits, in
 *    JS insertion order;
 *  - a run's settings come back through SQLite as a `serde_json::Value` — a
 *    `BTreeMap`, so alphabetically sorted — and are then rebuilt by
 *    `mergeSettings`, whose `{...base, ...s, ...overrides}` shape orders keys
 *    by whatever the stored copy happened to carry.
 *
 * Same values, different string. `settingsDiffer` compares them structurally,
 * which is what the call site always meant — and what these specs pin, from
 * the direction that actually regressed: a run whose settings are UNCHANGED
 * must stay quiet however its stored copy was ordered.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";
import { openViewTab } from "./nav";

const SETTINGS_WARNING = /settings changed since/i;

/** Settings with several keys set, so key ORDER is a thing that can differ.
 *  Nested objects and a `Record`-shaped `slots` are the shapes that carried
 *  the bug — a flat object would pass even unsorted. */
const RAN_WITH = {
  ehpPriority: 100,
  form: 1,
  blessingId: null,
  relicId: null,
  masteries: [500112, 500121],
  pool: { level16: true, maxAscension: false, excludedChampions: [7, 9] },
  slots: { "1": { mode: "any" }, "2": { mode: "any" } },
  damage: { priority: 0, skillTypeId: null },
};

/** The same settings with every object's keys REVERSED — exactly what the
 *  store round-trip does to them, and structurally the identical value. */
function reorderDeep(value: unknown): unknown {
  if (value == null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(reorderDeep);
  const entries = Object.entries(value as Record<string, unknown>).reverse();
  return Object.fromEntries(entries.map(([k, v]) => [k, reorderDeep(v)]));
}

async function openResults(page: Page, { ranWith, live }: { ranWith: unknown; live: unknown }) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = {
    heroes: { "60": { base: { Health: 1000 }, total: { Health: 0 }, artifacts: {} } },
  };
  dump.ui = { lastChampionId: 60 };
  dump.runs = {
    60: {
      championId: 60,
      builds: [
        { score: 1, totals: [7000, 0, 0, 0, 0, 0, 0, 0], piece_ids: [], sets: [], damage: null },
      ],
      survival: false,
      damageRun: false,
      complete: true,
      stoppedConverged: false,
      currentDamage: null,
      currentScore: 0.5,
      settings: ranWith,
      finishedMs: 1_700_000_000_000,
      elapsedSeconds: 12,
      // Gear pinned unmoved, so any warning on screen is the settings one.
      gearChangedMs: 1,
      poolPieces: 2,
    },
  };
  // `undefined` = no stored settings row for this champion, which is what
  // sends the live side down `freshSettings()` instead of the stored decoder.
  dump.settings = live === undefined ? {} : { 60: live };
  dump.lastSyncMs = 1_700_000_600_000;
  dump.familyMs = { artifacts: 1, champions: 1, bonuses: 1 };

  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  // Exact: a page carrying a saved run also renders an "Optimizer" action,
  // and the nav item is the one meant here.
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await openViewTab(page, /^Results/);
  // Wait on the provenance line, so an absent warning is proven rather than
  // merely early.
  await expect(page.getByText(/^Ran /)).toBeVisible();
}

test("settings that only came back in a different key order stay quiet", async ({ page }) => {
  // Identical values, and the stored copy ordered the way the store round-trip
  // orders it. Nothing changed, so nothing is claimed.
  await openResults(page, { ranWith: reorderDeep(RAN_WITH), live: RAN_WITH });
  await expect(page.getByText(SETTINGS_WARNING)).toHaveCount(0);
});

test("a run whose settings nobody has touched stays quiet", async ({ page }) => {
  // THE REGRESSION ("we pretty much always show it").
  //
  // The champion has a saved run and NO stored settings row — so the live side
  // is `freshSettings()`, i.e. `defaultSettings(enemyDefaults(config))`, while
  // the run's settings are decoded by `mergeSettings` against a BARE
  // `defaultSettings()`. Neither side states a thing the other does not, and
  // the user has edited nothing; the two nonetheless disagreed on seven fields
  // that exist only as defaults — `damage.enemy.def/atk/spd/res/acc/kind/
  // ignoreDef` — because one decoder was seeded from the app config and the
  // other was not. The enemy is the only slice a config seeds, which is
  // precisely why the base has to travel with every decode.
  //
  // `live: undefined` is the whole point here: a stored settings row would
  // send both sides through the same decoder and hide the bug.
  await openResults(page, { ranWith: {}, live: undefined });
  await expect(page.getByText(SETTINGS_WARNING)).toHaveCount(0);
});

test("the same run with settings stored for the champion stays quiet too", async ({ page }) => {
  // The other decode path for the same claim: both sides from one stored JSON.
  await openResults(page, { ranWith: { ehpPriority: 100 }, live: { ehpPriority: 100 } });
  await expect(page.getByText(SETTINGS_WARNING)).toHaveCount(0);
});

test("a run that really was scored with other priorities warns", async ({ page }) => {
  // The other direction of the same pair: the live side states a DIFFERENT
  // priority, which is a real edit and must still be reported.
  await openResults(page, { ranWith: { ehpPriority: 100 }, live: { ehpPriority: 0 } });
  await expect(page.getByText(SETTINGS_WARNING)).toBeVisible();
});

test("identical settings stay quiet", async ({ page }) => {
  await openResults(page, { ranWith: RAN_WITH, live: RAN_WITH });
  await expect(page.getByText(SETTINGS_WARNING)).toHaveCount(0);
});

test("settings that really changed still warn", async ({ page }) => {
  // The warning must survive the fix: a real edit is what it is for.
  await openResults(page, {
    ranWith: RAN_WITH,
    live: { ...RAN_WITH, ehpPriority: 40 },
  });
  await expect(page.getByText(SETTINGS_WARNING)).toBeVisible();
  await expect(page.getByText(/Run again to match/)).toBeVisible();
});

test("a changed value nested inside a reordered object still warns", async ({ page }) => {
  // Sorting keys must not flatten the comparison into "same shape, same
  // thing" — the VALUES are still compared, at every depth.
  await openResults(page, {
    ranWith: reorderDeep(RAN_WITH),
    live: { ...RAN_WITH, pool: { ...RAN_WITH.pool, level16: false } },
  });
  await expect(page.getByText(SETTINGS_WARNING)).toBeVisible();
});
