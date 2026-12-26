/**
 * The reference row re-scores when her gear MOVES.
 *
 * The row's score describes the loadout she wore when the run finished, and
 * equipping one of that run's own builds changes exactly that. The stored
 * number then belongs to gear she is not wearing — while the headline
 * ("nothing beat your current gear") and every build's gain go on dividing
 * by it. So the run keeps its ghost-pass DIVISORS, and the row is re-derived
 * against them by the same function the search maximizes.
 *
 * What each half of that costs, pinned here because both are removable-
 * looking:
 *
 *  - The divisors are the whole reason this is possible. A score is a
 *    FRACTION OF WHAT IS REACHABLE, and only a run's ghost pass establishes
 *    the denominator — which is why `optimizer_retotal_builds` refuses to
 *    re-derive scores and this command takes the potentials as an argument.
 *    A run stored before they were kept has none, and its row must go on
 *    behaving exactly as it always did rather than inventing a number.
 *  - The ask is gated on the settings still standing. Potentials measure one
 *    pool under one set of rules; past a settings edit, a score against them
 *    is a fraction of a ceiling nobody is aiming at any more.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** The run's own divisors, as Rust hands them out. Opaque to the frontend —
 *  it passes them straight back — so the values only have to be well-shaped. */
const POTENTIALS = { stats: [10000, 0, 0, 0, 0, 0, 0, 0], ehp: 1, damage: 1 };

/** A finished run for Kael scoring `currentScore` on the gear she wore when
 *  it ended. `potentials` is what lets the row be re-derived later. */
function run(currentScore: number, potentials: unknown) {
  return {
    championId: 60,
    builds: [
      {
        score: 1,
        totals: [7000, 0, 0, 0, 0, 0, 0, 0],
        piece_ids: [],
        sets: [],
        damage: null,
      },
    ],
    survival: false,
    damageRun: false,
    complete: true,
    stoppedConverged: false,
    currentDamage: null,
    currentScore,
    potentials,
    settings: { ehpPriority: 100 },
    finishedMs: 1_700_000_000_000,
    elapsedSeconds: 12,
    gearChangedMs: 1,
    poolPieces: 2,
  };
}

/** The worn-gear reference row's SCORE cell. Its cells are Hold, #, Score:
 *  the hold column leads every row and the rank cell is empty
 *  on this row, so the score is the THIRD. Both leading cells are drawn, or
 *  every number after them reads under the wrong heading. */
const wornScore = (page: Page) => page.locator("table tbody tr").first().locator("td").nth(2);

async function openResults(
  page: Page,
  { potentials, scored }: { potentials: unknown; scored?: number },
) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  const r = run(0.5, potentials);
  // Kael needs a stat capture, or the tab strip opens on Stats instead.
  dump.bonuses = {
    heroes: { "60": { base: { Health: 1000 }, total: { Health: 0 }, artifacts: {} } },
  };
  dump.ui = { lastChampionId: 60 };
  dump.runs = { 60: r };
  // The live settings ARE the run's: a staleness banner would mean the
  // divisors no longer describe the rules, and the row would rightly refuse
  // to re-score.
  dump.settings = { 60: r.settings };
  dump.lastSyncMs = 1_700_000_000_000;
  dump.familyMs = { artifacts: 1, champions: 1, bonuses: 1 };

  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: {
      store_get: dump,
      ...(scored != null ? { optimizer_score_worn: scored } : {}),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: /^Results/ }).click();
  await expect(page.getByText(/^Ran /)).toBeVisible();
}

test("the row shows what her gear scores NOW, not what it scored when the run ended", async ({
  page,
}) => {
  // The run stored 0.5; the backend re-scores her current gear at 0.8 —
  // which is what equipping one of the run's builds would do to it.
  await openResults(page, { potentials: POTENTIALS, scored: 0.8 });
  await expect(wornScore(page)).toHaveText("80.0%");
  // The stored number is gone, not merely joined: a row showing both would
  // be two answers to one question.
  await expect(wornScore(page)).not.toHaveText("50.0%");
});

test("a run that kept no divisors leaves the row exactly as it was", async ({ page }) => {
  // Every run stored before divisors were kept. Nothing can re-derive its row — only
  // a ghost pass produces divisors — so the stored score stands, and the
  // backend is never asked.
  await openResults(page, { potentials: null, scored: 0.8 });
  await expect(wornScore(page)).toHaveText("50.0%");
});

test("a refusal from the backend leaves the run's own score on screen", async ({ page }) => {
  // The default mock answer fails (no capture). A row that blanked or threw
  // on that would lose a number it already had, for a question it only asked
  // as an improvement.
  await openResults(page, { potentials: POTENTIALS });
  await expect(wornScore(page)).toHaveText("50.0%");
});
