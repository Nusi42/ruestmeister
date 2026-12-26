/**
 * The run headline when nothing the search found beats the gear already worn.
 *
 * Both endings used to claim a result they had not produced. A settled run
 * said "nothing better turned up" — which reads as "you are already optimal"
 * — and a complete one said "every combination searched", which reads as a
 * find. Meanwhile the reference row sat at the top of the very same table,
 * outranking every build (Bellower at 100.1%).
 *
 * The reference score is the SAME number the builds carry (Rust computes it
 * with the function the search maximizes), so the band can simply say what
 * the table already shows. The two endings stay distinct, because they mean
 * different things: a COMPLETE run that beat nothing is a real answer — the
 * worn gear is optimal for this pool — while a SETTLED one only stopped
 * early, so it says "yet".
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** A finished run whose best build scores `topScore` against a reference
 *  (currently worn) sheet scoring `currentScore`. */
function run(topScore: number, currentScore: number, complete: boolean) {
  return {
    championId: 60,
    builds: [
      {
        score: topScore,
        totals: [7000, 0, 0, 0, 0, 0, 0, 0],
        piece_ids: [],
        sets: [],
        damage: null,
      },
    ],
    survival: false,
    damageRun: false,
    complete,
    // A settled run ended on the quiet stretch, not a cancel — otherwise the
    // band reports the cancellation and never reaches the branch under test.
    stoppedConverged: !complete,
    currentDamage: null,
    currentScore,
    settings: { ehpPriority: 100 },
    finishedMs: 1_700_000_000_000,
    elapsedSeconds: 12,
    gearChangedMs: 1,
    poolPieces: 2,
  };
}

async function openResults(
  page: Page,
  {
    topScore,
    currentScore,
    complete,
  }: { topScore: number; currentScore: number; complete: boolean },
) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  const r = run(topScore, currentScore, complete);
  // Kael needs a stat capture, or the tab strip opens on Stats instead.
  dump.bonuses = {
    heroes: { "60": { base: { Health: 1000 }, total: { Health: 0 }, artifacts: {} } },
  };
  dump.ui = { lastChampionId: 60 };
  dump.runs = { 60: r };
  // The live settings ARE the run's, so no staleness line outranks the
  // headline under test.
  dump.settings = { 60: r.settings };
  dump.lastSyncMs = 1_700_000_000_000;
  dump.familyMs = { artifacts: 1, champions: 1, bonuses: 1 };

  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: /^Results/ }).click();
  await expect(page.getByText(/^Ran /)).toBeVisible();
}

test("a complete run that beat nothing says the current gear wins", async ({ page }) => {
  await openResults(page, { topScore: 0.9, currentScore: 1, complete: true });
  await expect(page.getByText(/current gear is the best build/)).toBeVisible();
  // The old wording claimed a search result where there was none.
  await expect(page.getByText(/all combinations searched/)).toHaveCount(0);
});

test("a settled run that beat nothing says so, and says 'yet'", async ({ page }) => {
  await openResults(page, { topScore: 0.9, currentScore: 1, complete: false });
  await expect(page.getByText(/current gear is still the best/)).toBeVisible();
  await expect(page.getByText(/nothing better turned up/)).toHaveCount(0);
});

test("a run that DID beat the worn gear keeps its ordinary headline", async ({ page }) => {
  await openResults(page, { topScore: 1.5, currentScore: 1, complete: true });
  await expect(page.getByText(/all combinations searched/)).toBeVisible();
  await expect(page.getByText(/current gear is the best/)).toHaveCount(0);
});

test("an exact tie counts as not beating it", async ({ page }) => {
  // Equal scores mean the search found nothing to gain — swapping gear for
  // an identical sheet is not a result worth reporting as one.
  await openResults(page, { topScore: 1, currentScore: 1, complete: true });
  await expect(page.getByText(/current gear is the best build/)).toBeVisible();
});

test("a gain too small to render counts as not beating it", async ({ page }) => {
  // The band and the gain label read the same run. A win of 0.001% prints as
  // "+0.0%" wherever a gain is shown, so a headline claiming a result next to
  // it is the same band-vs-table mismatch this whole spec is about — the
  // comparison carries slack just under the one decimal a gain is shown at.
  await openResults(page, { topScore: 1.00001, currentScore: 1, complete: true });
  await expect(page.getByText(/current gear is the best build/)).toBeVisible();
});

test("a gain that DOES render keeps the ordinary headline", async ({ page }) => {
  // +0.5% is well clear of the slack and rounds to a visible "+0.5%".
  await openResults(page, { topScore: 1.005, currentScore: 1, complete: true });
  await expect(page.getByText(/all combinations searched/)).toBeVisible();
});
