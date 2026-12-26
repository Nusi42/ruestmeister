/**
 * The Results provenance line's gear warning ("your gear has changed since —
 * re-run to match").
 *
 * It answers "do these builds still describe my vault", so it has to key on
 * the vault's CONTENT, not on when a sync last ran.
 *
 * A run carries a digest of what it was computed FROM (the
 * candidates, the champion's stats, the scoring), and the band compares that
 * with today's digest instead — gear moving anywhere else in the vault no
 * longer counts. The vault-tag specs below are the fallback a run stored
 * before the digest still reads. Those differ constantly:
 * a sync re-reads the same gear and tags the account clock anyway, and a
 * sync that only moved champions, masteries or the league does too. Keying on
 * the clock cried wolf on every quiet re-read — a warning that fires when
 * nothing moved teaches the user to ignore the one time something did.
 *
 * The store already draws the line: an unchanged family keeps its
 * `updated_ms` (`write_snapshots`), so `familyMs.artifacts` moves only when
 * the gear JSON actually differs. That is what the run records and compares.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

// The staleness headline: it leads the run band now, rather
// than trailing the provenance line, so it opens a sentence and is capitalized.
const GEAR_WARNING = /Gear or champion stats changed since/;

/** A finished run whose pool was the vault as of gear tag `gearChangedMs`.
 *  `complete` is overridable: a run that was CANCELLED is still stale, and the
 *  band must not drop the warning because it had a cancellation to report. */
function runAt(gearChangedMs: number | null, complete = true, inputDigest: string | null = null) {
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
    complete,
    stoppedConverged: false,
    currentDamage: null,
    currentScore: 0.5,
    settings: { ehpPriority: 100 },
    finishedMs: 1_700_000_000_000,
    elapsedSeconds: 12,
    gearChangedMs,
    inputDigest,
    poolPieces: 2,
  };
}

/** The default account with a finished run for Kael, opened on Results.
 *  `familyMs` is the store's per-family content tag; `lastSyncMs` is the
 *  account's sync clock. The specs below move them independently — that
 *  separation is the whole point. */
async function openResults(
  page: Page,
  {
    ranAtGear,
    nowGear,
    lastSyncMs,
    complete = true,
    ranDigest = null,
    nowDigest = null,
  }: {
    ranAtGear: number | null;
    nowGear: number;
    lastSyncMs: number;
    complete?: boolean;
    /** The run's own input digest, and what the backend answers today. */
    ranDigest?: string | null;
    nowDigest?: string | null;
  },
) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  const run = runAt(ranAtGear, complete, ranDigest);
  // Kael needs a stat capture, or the tab strip opens on Stats with a
  // "no capture yet" alert and Results is never rendered.
  dump.bonuses = {
    heroes: { "60": { base: { Health: 1000 }, total: { Health: 0 }, artifacts: {} } },
  };
  dump.ui = { lastChampionId: 60 };
  dump.runs = { 60: run };
  // The live settings ARE the run's, so the settings half of the line stays
  // quiet and any warning on screen is the gear one.
  dump.settings = { 60: run.settings };
  dump.lastSyncMs = lastSyncMs;
  dump.familyMs = { artifacts: nowGear, champions: 1, bonuses: 1 };

  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump, optimizer_input_digest: nowDigest } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: /^Results/ }).click();
  // The provenance line rides above the results — wait for it, not a build
  // row, so a missing warning is proven absent rather than merely early.
  await expect(page.getByText(/^Ran /)).toBeVisible();
}

test("a sync that changed no gear stays quiet", async ({ page }) => {
  // Six syncs since the run (clock far ahead), all reading back the same
  // vault (gear tag unmoved). Nothing about the pool moved, so nothing to
  // re-run for.
  await openResults(page, {
    ranAtGear: 1,
    nowGear: 1,
    lastSyncMs: 1_700_000_600_000,
  });
  await expect(page.getByText(GEAR_WARNING)).toHaveCount(0);
});

test("gear that actually changed warns", async ({ page }) => {
  // Same account, one real vault change since the run: a piece was upgraded,
  // sold or equipped elsewhere.
  await openResults(page, {
    ranAtGear: 1,
    nowGear: 2,
    lastSyncMs: 1_700_000_600_000,
  });
  await expect(page.getByText(GEAR_WARNING)).toBeVisible();
  await expect(page.getByText(/Run again to match/)).toBeVisible();
});

test("a run with no recorded gear tag does not guess", async ({ page }) => {
  // A row stored before the tag existed cannot be compared — say nothing
  // rather than claim staleness that may not be there.
  await openResults(page, {
    ranAtGear: null,
    nowGear: 9,
    lastSyncMs: 1_700_000_600_000,
  });
  await expect(page.getByText(GEAR_WARNING)).toHaveCount(0);
});

test("a STOPPED run whose gear moved still says so", async ({ page }) => {
  // Two things to report at once. Staleness is the more actionable of the
  // two, so it takes the band's one headline (the band is two
  // fixed lines now, never a stack of sentences) — and the stop is not
  // dropped for it: it rides the footnote line as a fact. A band that lost
  // either (a regression) left the user trusting builds that name
  // pieces they may no longer own.
  await openResults(page, {
    ranAtGear: 1,
    nowGear: 2,
    lastSyncMs: 1_700_000_600_000,
    complete: false,
  });
  await expect(page.getByText(GEAR_WARNING)).toBeVisible();
  await expect(page.getByText(/Stopped before it finished/)).toBeVisible();
});

test("gear moving elsewhere does not warn when the run's inputs did not", async ({ page }) => {
  // The vault changed since the run — a piece upgraded on someone else, or
  // this run's own build put on — but the digest of what the run read is the
  // same today: nothing to re-run for.
  await openResults(page, {
    ranAtGear: 1,
    nowGear: 2,
    lastSyncMs: 1_700_000_600_000,
    ranDigest: "aaaa",
    nowDigest: "aaaa",
  });
  await expect(page.getByText(GEAR_WARNING)).toHaveCount(0);
});

test("a changed input warns even when no gear moved", async ({ page }) => {
  // The vault tag never moved, but the champion's stats did (a mastery
  // respec, a new area bonus): the digest says so.
  await openResults(page, {
    ranAtGear: 1,
    nowGear: 1,
    lastSyncMs: 1_700_000_600_000,
    ranDigest: "aaaa",
    nowDigest: "bbbb",
  });
  await expect(page.getByText(GEAR_WARNING)).toBeVisible();
});
