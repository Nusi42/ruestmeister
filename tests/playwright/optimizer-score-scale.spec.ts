/**
 * The score column must never print a raw solver score as a percentage.
 *
 * This defect came back four times (after Reset, after a webview reload, on a
 * queued team member, on an eHP run — "1142727276.4%", "4796222.9%"). Each fix
 * repaired the ONE path that had been reported, because the score's display
 * MODE travelled to the table separately from the BUILDS it described: a
 * session flag, a mirrored predicate over the LIVE settings, and a stored
 * boolean, any of which could be missing, stale, or another champion's.
 *
 * The structural fix is `scoreScale` (`src/optimizer/model.ts`): the mode is
 * READ OFF the builds being drawn, whose scores cannot lie about what ranked
 * them. There is no mode to pass, so there is no way to pair one wrongly —
 * these tests pin the paths that each got it wrong before.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, emitTauriEvent, mockTauri } from "./tauri-mock";
import { OPTIMIZER_TOP_EVENT, type SavedRun, type SolverBuild } from "../../src/api";

const sheet = (hp: number) => ({
  Health: hp,
  Attack: 1000,
  Defence: 900,
  Speed: 200,
  Resistance: 100,
  Accuracy: 100,
  CriticalChance: 0.5,
  CriticalDamage: 1,
});

/** A DAMAGE-ONLY build: the solver ranks by raw expected damage, so `score`
 *  IS `damage` — the shape `inferRunMode` recognises, and the shape that
 *  printed as a ten-digit percentage. */
function damageBuild(damage: number, pieceId: number): SolverBuild {
  return {
    score: damage,
    piece_ids: [pieceId],
    ascends: [null],
    shapes: [null],
    totals: new Array(16).fill(0),
    gear: new Array(16).fill(0),
    sets: [],
    damage,
  };
}

const RAW_TOP = 1142727276.4;
const RAW_SECOND = 571363638.2;

/** A stored run whose FLAGS LIE: `damageRun: false` on builds that are plainly
 *  damage-ranked. This is exactly what the store holds for runs written before
 *  the flags existed, and for any run adopted after a webview reload. The
 *  table must ignore the flags and read the builds. */
const lyingRun = (championId: number): SavedRun => ({
  championId,
  builds: [damageBuild(RAW_TOP, 11), damageBuild(RAW_SECOND, 12)],
  survival: false,
  damageRun: false,
  complete: true,
  covered: 1,
  stoppedConverged: false,
  currentDamage: 285681819.1,
  currentScore: 285681819.1,
  settings: {} as SavedRun["settings"],
  finishedMs: 1750000000000,
  elapsedSeconds: 5,
  gearChangedMs: null,
  poolPieces: 10,
});

const resultsTab = (page: Page) => page.getByRole("tab", { name: /^Results/ });

/** The SCORE cells only. A stat column legitimately exceeds 100% (crit damage
 *  reads "200%"), so the assertion has to name the one column that cannot:
 *  a score is a share, and a share above 100% is the defect. The column is
 *  third on a build row (#, Score, ...) and second on the worn reference row,
 *  which has no index — read by header position rather than by guessing. */
async function scorePercents(page: Page): Promise<number[]> {
  const headers = await page.locator("table thead th").allTextContents();
  const col = headers.findIndex((h) => h.trim().startsWith("Score"));
  expect(col).toBeGreaterThanOrEqual(0);
  const rows = page.locator("table tbody tr");
  const out: number[] = [];
  for (let i = 0; i < (await rows.count()); i++) {
    // The worn row omits the leading index cell, so it has one td fewer and
    // its score sits one column left.
    const tds = rows.nth(i).locator("td");
    const shift = (await tds.count()) < headers.length ? 1 : 0;
    const text = (await tds.nth(col - shift).textContent()) ?? "";
    const m = /(\d+(?:\.\d+)?)%/.exec(text.trim());
    if (m) out.push(Number(m[1]));
  }
  return out;
}

async function boot(page: Page, dumpPatch: (d: Record<string, unknown>) => void) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  dump.bonuses = {
    heroes: {
      60: { base: sheet(20000), total: sheet(5000), artifacts: sheet(0) },
      61: { base: sheet(18000), total: sheet(4000), artifacts: sheet(0) },
    },
  };
  dumpPatch(dump);
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await resultsTab(page).click();
}

test("a restored raw-scored run never renders its score as a raw percent", async ({ page }) => {
  // The app comes up on champion 60, whose stored run is damage-ranked and
  // whose stored flags say it is not. This is the restore path in the
  // report: open the app, land on the champion, read the table.
  await boot(page, (d) => {
    d.runs = { 60: lyingRun(60) };
  });

  await expect(resultsTab(page)).toHaveText(/Results \(2\)/);
  // The literal number from the report must not appear anywhere...
  await expect(page.getByText(`${RAW_TOP.toFixed(1)}%`)).toHaveCount(0);
  // ...nor any other percentage outside the possible range.
  // ...and no score cell reads above 100%, whatever the digits.
  const scores = await scorePercents(page);
  expect(scores.length).toBeGreaterThan(0);
  expect(scores.filter((v) => v > 100)).toEqual([]);
  // The display is the RELATIVE one a raw run gets: the top build is the
  // list's best, so it reads as 100.0%.
  expect(scores).toContain(100);
});

test("a raw-scored run stays correct when another champion is still running", async ({ page }) => {
  // The queued-member shape: champion 60's run is on screen while the queue
  // crunches champion 61. Its ticks used to claim the page's one outcome slot
  // and leave the mode describing the wrong champion.
  await boot(page, (d) => {
    d.runs = { 60: lyingRun(60) };
  });
  await expect(resultsTab(page)).toHaveText(/Results \(2\)/);

  await emitTauriEvent(page, OPTIMIZER_TOP_EVENT, {
    accountId: "test-social-1",
    championId: 61,
    evaluated: 1000,
    checked: 500,
    builds: [damageBuild(999999999, 21)],
    currentDamage: 4242,
    currentScore: 12313879.02,
  });

  // Champion 60's results are untouched, and still read relatively.
  await expect(resultsTab(page)).toHaveText(/Results \(2\)/);
  const scores = await scorePercents(page);
  expect(scores.filter((v) => v > 100)).toEqual([]);
  expect(scores).toContain(100);
});

/**
 * The shapes that actually broke, taken from real stored runs on a live
 * account. Each one rendered a raw score as a percentage under
 * the old value-matching inference, and each fails for a DIFFERENT reason —
 * which is why fixing them one at a time never held:
 *
 *   • an eHP run whose stored settings describe no enemy at all, while its
 *     scores are eHP folded by a real fight's damage-taken reduction (1.3298).
 *     The fold cannot be recomputed, so it can never be matched.  ("54,482,600.9%")
 *   • an eHP run whose implied fold wobbles across its own builds by 3e-5 —
 *     genuine, and 30x outside the old 1e-6 tolerance.            ("88,626,731.1%")
 *   • a damage run whose score and its own `damage` differ by 6.5e-6, again
 *     from ordinary solver rounding.                              ("3,371,143.0%")
 *
 * All three are simply RAW — orders of magnitude above the 0..1 a weighted run
 * scores — and that is now the whole test.
 */
/** The worn gear's own reference numbers ride on the builds' scale, so a
 *  fixture has to keep them there — worn gear scores BELOW the best build,
 *  which is the point of ranking against it. */
const rawRun = (championId: number, builds: SolverBuild[]): SavedRun => ({
  ...lyingRun(championId),
  builds,
  currentScore: builds[builds.length - 1].score * 0.8,
  currentDamage: (builds[builds.length - 1].damage ?? 0) * 0.8,
});

/** eHP-ranked: `score` is the champion's eHP folded by a fight the stored
 *  settings do not describe, so nothing about it can be recomputed. */
function ehpBuild(score: number, pieceId: number): SolverBuild {
  const totals = new Array(16).fill(0);
  totals[0] = 113716.2; // HP
  totals[2] = 7209.37; // DEF
  return {
    score,
    piece_ids: [pieceId],
    ascends: [null],
    shapes: [null],
    totals,
    gear: new Array(16).fill(0),
    sets: [],
    // An eHP run still reports a damage figure; it is simply not what ranked
    // the list, and it is nowhere near the score.
    damage: 15281.62,
  };
}

test("an eHP run whose fight was never stored still reads as a share", async ({ page }) => {
  await boot(page, (d) => {
    d.runs = { 60: rawRun(60, [ehpBuild(544826.0093415334, 11), ehpBuild(537673.8221, 12)]) };
  });
  await expect(resultsTab(page)).toHaveText(/Results \(2\)/);
  const scores = await scorePercents(page);
  expect(scores.length).toBeGreaterThan(0);
  expect(scores.filter((v) => v > 100)).toEqual([]);
  expect(scores).toContain(100);
});

test("a damage run rounded past the old tolerance still reads as a share", async ({ page }) => {
  // score 33711.43021934568 vs damage 33711.64502401112 — 6.5e-6 apart, which
  // the old exact match rejected outright.
  const near = (score: number, damage: number, pieceId: number): SolverBuild => ({
    ...damageBuild(damage, pieceId),
    score,
  });
  await boot(page, (d) => {
    d.runs = {
      60: rawRun(60, [near(33711.43021934568, 33711.64502401112, 11), near(30011.11, 30011.3, 12)]),
    };
  });
  await expect(resultsTab(page)).toHaveText(/Results \(2\)/);
  const scores = await scorePercents(page);
  expect(scores.filter((v) => v > 100)).toEqual([]);
  expect(scores).toContain(100);
});
