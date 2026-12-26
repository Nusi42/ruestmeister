/**
 * A run streams progress for ONE champion, and the queue keeps running while
 * the user clicks a different member of the team
 * ("clicking on a champ from a team in the run queue, while other champs are
 * still optimizing, shows a strange result in the score — it shows the
 * correct thing for like a second and then gets overwritten by garbage").
 *
 * The TOP event (`optimizer://top`, best-so-far every few seconds) names the
 * champion it is about. Its BUILDS were already read through that id, but the
 * two REFERENCE numbers beside them — the worn gear's score and damage — were
 * applied to whoever was on screen. So a freshly-opened champion painted its
 * own row, and the next tick of somebody else's search overwrote it: correct
 * for a second, then garbage.
 *
 * The score cell is where it showed. With the foreign builds correctly hidden
 * there is no best score to divide by, so `maxScore || 1` divides by one and
 * the RAW objective value prints as a percentage — the ten-digit number in the
 * report, overflowing a fixed-width column into the Sets icons beside it.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, emitTauriEvent, mockTauri } from "./tauri-mock";
import { SUBJECT_BUTTON } from "./picker";
import {
  OPTIMIZER_DONE_EVENT,
  OPTIMIZER_TOP_EVENT,
  type OptimizerRunResult,
  type SavedRun,
  type SolverBuild,
} from "../../src/api";

/** An oracle sheet in the store's own shape (`bonuses.heroes`), keyed by the
 *  game's stat names. The reference row exists only when a champion HAS a
 *  captured base + total pair — without one the table body is empty and this
 *  spec would assert nothing. */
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

/** A build carrying a recognisable score, as a live search reports it. */
function build(score: number, pieceId: number): SolverBuild {
  return {
    score,
    piece_ids: [pieceId],
    ascends: [null],
    shapes: [null],
    totals: new Array(16).fill(0),
    gear: new Array(16).fill(0),
    sets: [],
    damage: score,
  };
}

/** The raw objective value of the worn gear — a score is a fraction of what
 *  is reachable, so the honest cell is a low percentage, never this number. */
const FOREIGN_SCORE = 12313879.02;

/** Best-so-far for `championId`. */
const top = (championId: number, currentScore: number) => ({
  accountId: "test-social-1",
  championId,
  evaluated: 1000,
  checked: 500,
  builds: [build(950, 21)],
  currentDamage: 4242,
  currentScore,
});

const resultsTab = (page: Page) => page.getByRole("tab", { name: /^Results/ });
/** The worn-gear reference row: the table's only row before any build lands. */
const wornRow = (page: Page) => page.locator("table tbody tr").first();
/** Its SCORE cell — the third column (Hold, #, From-less, Score). Other cells
 *  carry their own dashes and empty delta slots, so the assertions have to
 *  name this one rather than search the whole row. */
const wornScore = (page: Page) => wornRow(page).locator("td").nth(2);

/** Boots the Optimizer on champion 60 (Kael), who carries captured sheets so
 *  her reference row renders. Champion 61 (Athel) is the other champion the
 *  queue could be crunching. */
async function boot(page: Page) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  dump.bonuses = {
    heroes: {
      60: { base: sheet(20000), total: sheet(5000), artifacts: sheet(0) },
      61: { base: sheet(18000), total: sheet(4000), artifacts: sheet(0) },
    },
  };
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await resultsTab(page).click();
  // The reference row is the thing under test — fail loudly here rather than
  // asserting against an empty table further down.
  await expect(wornRow(page)).toBeVisible();
}

test("another champion’s live progress never writes this champion’s score", async ({ page }) => {
  await boot(page);

  // Champion 60 has no run of her own, so her score cell says so with the
  // dash — a fraction of reachable needs a run's ghost pass to have a divisor.
  await expect(wornScore(page)).toHaveText("—");

  // The queue is meanwhile crunching champion 61 and reports its best-so-far,
  // carrying THAT champion's worn-gear score.
  await emitTauriEvent(page, OPTIMIZER_TOP_EVENT, top(61, FOREIGN_SCORE));

  // The bug: this row took the other champion's number and, with no builds to
  // divide by, printed it raw. The row must still read as "not scored".
  await expect(page.getByText("1231387902.0%")).toHaveCount(0);
  await expect(wornScore(page)).toHaveText("—");
  // Nothing of the other champion's run leaks in — its builds stay hidden too.
  await expect(resultsTab(page)).not.toHaveText(/Results \(1\)/);
});

test("this champion’s own live progress still fills the score in", async ({ page }) => {
  await boot(page);

  // The same event FOR champion 60 must land: the guard is about ownership,
  // not about suppressing live updates.
  await emitTauriEvent(page, OPTIMIZER_TOP_EVENT, top(60, 500));

  await expect(resultsTab(page)).toHaveText(/Results \(1\)/);
  // Her builds are showing, so the reference row now has a divisor and states
  // a real share instead of the dash.
  await expect(wornScore(page)).not.toHaveText("—");
});

/** A finished run for `championId`, as the backend reports it. */
const done = (championId: number): OptimizerRunResult => ({
  accountId: "test-social-1",
  championId,
  elapsedMs: 1000,
  outcome: {
    builds: [build(900, 11)],
    evaluated: 10,
    checked: 10,
    complete: true,
    covered: 1,
    reduction: [],
  },
  pool: DEFAULT_RESPONSES.optimizer_pool_preview as OptimizerRunResult["pool"],
  currentDamage: 100,
  currentScore: 100,
});

test("another champion finishing does not date this champion’s empty results", async ({ page }) => {
  await boot(page);

  // Nothing has ever been run for champion 60, so the tab says exactly that
  // and carries no provenance line.
  await expect(page.getByText(/No results yet/)).toBeVisible();
  await expect(page.getByText(/^Ran /)).toHaveCount(0);

  // The queue finishes champion 61. Its result is adopted as THE outcome —
  // that is how a queue run persists — but it describes a different champion.
  await emitTauriEvent(page, OPTIMIZER_DONE_EVENT, done(61));

  // The bug: "Ran <today>, N s" appeared above "No results yet", dating a run
  // this champion never had. The two sentences cannot both be true.
  await expect(page.getByText(/No results yet/)).toBeVisible();
  await expect(page.getByText(/^Ran /)).toHaveCount(0);
});

/** A finished run as the store holds one, per champion. */
const savedRun = (championId: number): SavedRun => ({
  championId,
  builds: [build(900, 11), build(800, 12)],
  survival: false,
  damageRun: false,
  complete: true,
  covered: 1,
  stoppedConverged: false,
  currentDamage: 100,
  currentScore: 100,
  settings: {} as SavedRun["settings"],
  finishedMs: 1750000000000,
  elapsedSeconds: 5,
  gearChangedMs: null,
  poolPieces: 10,
});

/**
 * The team case: a team run is on member 4 and the
 * user clicks member 1, who FINISHED minutes ago. Her stored results appeared,
 * then the running member's next tick blanked them — "overwritten with what
 * seems to be an empty results list", and only deselecting and re-selecting
 * her after the whole team finished brought them back for good.
 *
 * The page owns ONE outcome slot keyed by `outcomeChampion`. A tick for the
 * champion being SEARCHED claimed that slot, which disowned the run actually
 * on screen — the table then filtered every build out and read as empty.
 */
test("a running team member’s ticks never blank a finished member’s results", async ({ page }) => {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  dump.bonuses = {
    heroes: {
      60: { base: sheet(20000), total: sheet(5000), artifacts: sheet(0) },
      61: { base: sheet(18000), total: sheet(4000), artifacts: sheet(0) },
    },
  };
  // Champion 60 is the earlier member: her run is done and stored.
  dump.runs = { 60: savedRun(60) };
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await resultsTab(page).click();

  // Her two builds are on screen, restored from the store.
  await expect(resultsTab(page)).toHaveText(/Results \(2\)/);

  // The queue is still crunching champion 61 and reports best-so-far, twice.
  await emitTauriEvent(page, OPTIMIZER_TOP_EVENT, top(61, 500));
  await emitTauriEvent(page, OPTIMIZER_TOP_EVENT, top(61, 600));

  // Her results must still be hers — not an empty list.
  await expect(resultsTab(page)).toHaveText(/Results \(2\)/);
  await expect(page.getByText(/No results yet/)).toHaveCount(0);
});

/**
 * The run's own champion, picked again while it runs: her best-so-far was
 * on screen before the switch, and must be there at once on the way back —
 * not after the next top event, which comes only every ~5 s (the table
 * stood empty until then).
 */
test("switching back to the running champion shows her best-so-far at once", async ({ page }) => {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  dump.bonuses = {
    heroes: {
      60: { base: sheet(20000), total: sheet(5000), artifacts: sheet(0) },
      61: { base: sheet(18000), total: sheet(4000), artifacts: sheet(0) },
    },
  };
  // Champion 61 finished earlier; champion 60's search is live.
  dump.runs = { 61: savedRun(61) };
  await mockTauri(page, {
    overrides: {
      store_get: dump,
      optimizer_status: {
        running: true,
        accountId: "test-social-1",
        championId: 60,
        startedMs: 1_700_000_000_000,
        evaluated: 4200,
        checked: 990,
        best: 950,
        covered: 3,
        phase: "exhaustive",
        paused: false,
        result: null,
      },
    },
  });
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await resultsTab(page).click();
  await emitTauriEvent(page, OPTIMIZER_TOP_EVENT, top(60, 500));
  await expect(resultsTab(page)).toHaveText(/Results \(1\)/);

  const pickChampion = async (name: string) => {
    await page.getByRole("button", { name: SUBJECT_BUTTON }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("dialog").getByText(name).first().dblclick();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };
  // Away to the finished champion: her own two builds.
  await pickChampion("Athel");
  await expect(resultsTab(page)).toHaveText(/Results \(2\)/);
  // The search ticks while she is on screen.
  await emitTauriEvent(page, OPTIMIZER_TOP_EVENT, top(60, 500));
  await expect(resultsTab(page)).toHaveText(/Results \(2\)/);
  // Back: the held best-so-far, with no further event.
  await pickChampion("Kael");
  await expect(resultsTab(page)).toHaveText(/Results \(1\)/);
  await expect(page.locator("table tbody tr")).toHaveCount(2);
});

test("a tab whose label grows keeps the underline under it", async ({ page }) => {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  dump.bonuses = {
    heroes: { 60: { base: sheet(20000), total: sheet(5000), artifacts: sheet(0) } },
  };
  await mockTauri(page, {
    overrides: {
      store_get: dump,
      optimizer_status: {
        running: true,
        accountId: "test-social-1",
        championId: 60,
        startedMs: 1_700_000_000_000,
        evaluated: 4200,
        checked: 990,
        best: 950,
        covered: 3,
        phase: "exhaustive",
        paused: false,
        result: null,
      },
    },
  });
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await resultsTab(page).click();
  await expect(resultsTab(page)).toHaveText(/^Results$/);
  /** How far the strip's underline stands from the picked tab, either edge. */
  const apart = () =>
    page.evaluate(() => {
      const tab = document.querySelector('[role="tab"][aria-selected="true"]')!;
      const line = tab.closest(".MuiTabs-root")!.querySelector(".MuiTabs-indicator")!;
      const a = tab.getBoundingClientRect();
      const b = line.getBoundingClientRect();
      return Math.max(Math.abs(a.left - b.left), Math.abs(a.right - b.right));
    });
  await expect.poll(apart).toBeLessThan(1);
  const before = (await resultsTab(page).boundingBox())!.width;
  // A result lands: the label grows by its count.
  await emitTauriEvent(page, OPTIMIZER_TOP_EVENT, top(60, 500));
  await expect(resultsTab(page)).toHaveText(/Results \(1\)/);
  expect((await resultsTab(page).boundingBox())!.width).toBeGreaterThan(before);
  await expect.poll(apart).toBeLessThan(1);
});
