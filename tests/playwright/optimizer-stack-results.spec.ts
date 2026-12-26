/**
 * A run over several set setups keeps EVERY setup's builds ("when it finished
 * with 3 gear-set setups and I switch screens and come back, only the last of
 * the 3 is visible in the results screen").
 *
 * Two events carry per-setup results, and BOTH used to replace rather than
 * accumulate:
 *
 *  - DONE (`optimizer://done`) fires once per setup — one `optimizer_run_account`
 *    call each. It is the stack's bookkeeper whenever the run loop is not
 *    there to be it (a webview reload drops the loop, the search keeps going).
 *    Adopting each payload on its own replaced the setup before it, so the
 *    last setup to finish was the whole answer.
 *  - TOP (`optimizer://top`, best-so-far every ~5 s) carries only the search
 *    CURRENTLY running, so it must be shown ON TOP of the setups already
 *    finished, never instead of them.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, emitTauriEvent, mockTauri } from "./tauri-mock";
import {
  OPTIMIZER_DONE_EVENT,
  OPTIMIZER_TOP_EVENT,
  type SolverBuild,
  type OptimizerRunResult,
} from "../../src/api";

/** A build carrying a recognisable score — Results ranks on it, and the tab's
 *  own count is how many builds the run is currently offering. */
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

/** One setup's finished search, as the backend reports it. */
const done = (builds: SolverBuild[], complete = true): OptimizerRunResult => ({
  accountId: "test-social-1",
  championId: 60,
  elapsedMs: 1000,
  outcome: { builds, evaluated: 10, checked: 10, complete, reduction: [] },
  pool: DEFAULT_RESPONSES.optimizer_pool_preview as OptimizerRunResult["pool"],
  currentDamage: 100,
  currentScore: 100,
});

const top = (builds: SolverBuild[]) => ({
  accountId: "test-social-1",
  championId: 60,
  evaluated: 1000,
  checked: 500,
  builds,
  currentDamage: 100,
  currentScore: 100,
});

const resultsTab = (page: Page) => page.getByRole("tab", { name: /^Results/ });

async function boot(page: Page) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
}

test("each setup that finishes ADDS its builds rather than replacing the last", async ({
  page,
}) => {
  await boot(page);

  // Setup 1 finishes: two builds.
  await emitTauriEvent(page, OPTIMIZER_DONE_EVENT, done([build(900, 11), build(800, 12)]));
  await expect(resultsTab(page)).toHaveText(/Results \(2\)/);

  // Setup 2 finishes with one build. The run has now produced THREE builds
  // across two setups, and Results is every setup ranked together — this is
  // the count that read "1" while the bug was live.
  await emitTauriEvent(page, OPTIMIZER_DONE_EVENT, done([build(950, 21)]));
  await expect(resultsTab(page)).toHaveText(/Results \(3\)/);

  // Setup 3 too, for the exact shape the user reported.
  await emitTauriEvent(page, OPTIMIZER_DONE_EVENT, done([build(700, 31)]));
  await expect(resultsTab(page)).toHaveText(/Results \(4\)/);
});

test("a live search’s interim tops do not erase the setups already finished", async ({ page }) => {
  await boot(page);

  // One setup is done and its builds are the standing answer...
  await emitTauriEvent(page, OPTIMIZER_DONE_EVENT, done([build(900, 11), build(800, 12)]));
  await expect(resultsTab(page)).toHaveText(/Results \(2\)/);

  // ...while the NEXT setup streams its best-so-far. Those are additional
  // candidates, not a replacement: the finished setup's two builds stay.
  await emitTauriEvent(page, OPTIMIZER_TOP_EVENT, top([build(950, 21)]));
  await expect(resultsTab(page)).toHaveText(/Results \(3\)/);
});

/**
 * A stopped run says how much of the space it actually SETTLED.
 * "Best builds found so far" reads like "very nearly the best";
 * on a floored damage run the honest share is routinely a fraction of a
 * percent, and the two readings lead to opposite decisions.
 */
test("a stopped run states the share of the space it settled", async ({ page }) => {
  await boot(page);

  // A stopped run that proved 0.043% — the real Nais figure. The share is a
  // footnote fact on the run band ("settled 0.04%"); the caveat is its hover.
  await emitTauriEvent(page, OPTIMIZER_DONE_EVENT, {
    ...done([build(900, 11)], false),
    outcome: { ...done([build(900, 11)], false).outcome, covered: 0.00043 },
  });

  await resultsTab(page).click();
  await expect(page.getByText(/\bSettled (none|under|almost|\d)/)).toContainText("0.04%");
});

test("a fraction too small to round still reads as a quantity", async ({ page }) => {
  await boot(page);

  await emitTauriEvent(page, OPTIMIZER_DONE_EVENT, {
    ...done([build(900, 11)], false),
    outcome: { ...done([build(900, 11)], false).outcome, covered: 0.00001 },
  });

  // Never "0.0%" — that reads as a bug, or as nothing at all.
  await resultsTab(page).click();
  await expect(page.getByText(/\bSettled (none|under|almost|\d)/)).toContainText("under 0.01%");
});

test("a complete run makes no coverage claim — it settled everything", async ({ page }) => {
  await boot(page);

  await emitTauriEvent(page, OPTIMIZER_DONE_EVENT, {
    ...done([build(900, 11)], true),
    outcome: { ...done([build(900, 11)], true).outcome, covered: 1 },
  });

  await resultsTab(page).click();
  await expect(page.getByText(/\bSettled (none|under|almost|\d)/)).toHaveCount(0);
});

/**
 * The results table takes the arrow keys, through the
 * app's one cursor idiom: the PANE holds focus, ↑ ↓ Home End move the open
 * row, and a click seeds the cursor so the keys work straight after the mouse.
 */
test("the results table steps builds with the arrow keys", async ({ page }) => {
  await boot(page);
  await emitTauriEvent(
    page,
    OPTIMIZER_DONE_EVENT,
    done([build(900, 11), build(800, 12), build(700, 13)]),
  );
  await resultsTab(page).click();

  // The open row is the one MUI marks selected; its second cell is the rank.
  const rank = page.locator("tr.Mui-selected td").nth(1);
  // Click rank 2 — not the top row, whose click would CLOSE the open card.
  await page.getByRole("cell", { name: "2", exact: true }).click();
  await expect(rank).toHaveText("2");

  await page.keyboard.press("ArrowDown");
  await expect(rank).toHaveText("3");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowUp");
  await expect(rank).toHaveText("1");
  // End is the last ranked build; Home the top row as drawn.
  await page.keyboard.press("End");
  await expect(rank).toHaveText("3");
  await page.keyboard.press("Home");
  await expect(page.locator("tr.Mui-selected")).toHaveCount(1);
  await expect(rank).not.toHaveText("3");
});
