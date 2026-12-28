// How the LIVE SEARCH is spelled — stages, clocks, rates, the (i) beside the
// stage line. These used to sit at the bottom of `OptimizerPage.tsx`, next
// to the Run card that drew the live block; the block moved into the run
// queue's card (the search is the queue's, so its
// readout belongs to the queue), and the helpers moved with it into a module
// both can import. Pure functions of the watcher's state and a translate
// function, so the readout reads the same wherever it is drawn.

import { localNumbers } from "../i18n/locale";
import type { SearchPhase } from "../api";
import { TipContent, clockLabel } from "../components";
import { useT, type I18nKey, type TranslateFn } from "../i18n";
import type { searchWatch } from "./queue";
import { NO_VALUE } from "../theme";

/** Bound checks per second, compact: the number climbs into the millions.
 *  Always three significant digits from a thousand up ("1.23 k", "12.3 k",
 *  "123 k", "1.23 M"), so a rate that redraws every second keeps one length
 *  and only its digits change. The unit is picked AFTER rounding: 999,600
 *  is "1.00 M", never "1,000 k". */
export function fmtRate(t: TranslateFn, rate: number): string {
  if (rate >= 999_500) return t("optimizer.millions", { n: THREE_DIGITS.format(rate / 1e6) });
  if (rate >= 999.5) return t("optimizer.thousands", { n: THREE_DIGITS.format(rate / 1e3) });
  return WHOLE.format(rate);
}
const THREE_DIGITS = localNumbers({
  minimumSignificantDigits: 3,
  maximumSignificantDigits: 3,
});
const WHOLE = localNumbers({ maximumFractionDigits: 0 });

/** Wall-clock the live subject has actually been SEARCHING — parked time
 *  excluded, so a paused run's clock holds still. The watcher's heartbeat
 *  tags `nowMs` and ticks the epoch once a second, which both keeps this
 *  fresh and keeps the render pure. */
export function searchElapsedMs(w: typeof searchWatch): number | null {
  return w.startMs == null
    ? null
    : Math.max(0, (w.pausedSince ?? w.nowMs) - w.startMs - w.parkedMs);
}

/** Stage vocabulary for the run rail — short and plain;
 *  the detail lives in the stage tip. A run may skip stages
 *  (they depend on the config), so the step can jump. The bar shows each
 *  stage's OWN progress and restarts when the stage advances. */
/*  A module-level table holds catalog KEYS, translated where the row renders
 *  — the same rule the app-bar's NAV list follows. */
const PHASES: Record<SearchPhase, { step: number; label: I18nKey }> = {
  prepare: { step: 1, label: "optimizer.phasePreparing" },
  seed: { step: 2, label: "optimizer.phaseFindingBuilds" },
  exhaustive: { step: 3, label: "optimizer.phaseFullSearch" },
};

/** How many stages a run goes through: the "/3" beside each one's number. */
export const STAGE_COUNT = Object.keys(PHASES).length;

/** The stage a phase names, falling back to the first one.
 *
 *  `SearchPhase` is a closed union, so a bare `PHASES[phase]` type-checks as
 *  total — but the value arrives from Rust over IPC, where the union is a
 *  promise rather than a guarantee. A phase this build does not know then
 *  reads `undefined` and blanks the whole page on `.step`, and the run it
 *  would have been describing is exactly the one the user cannot afford to
 *  lose sight of. One rename away, so it is spelled out here rather than at
 *  the call site. */
export const phaseStage = (phase: SearchPhase | null | undefined) =>
  (phase != null && PHASES[phase]) || PHASES.prepare;

/** The (i) beside the stage line: one line per stage (no wall of text). */
export function StageTip() {
  const t = useT();
  return (
    <TipContent
      points={[
        t("optimizer.stageTipPrepare"),
        t("optimizer.stageTipSeed"),
        t("optimizer.stageTipExhaustive"),
        t("optimizer.stageTipConverge"),
      ]}
      note={t("optimizer.stageTipNote")}
    />
  );
}

/** "Last gain": how long since the best score improved, CLOCK-SHAPED like
 *  the elapsed readout beside it — "0:08", not "8 s ago" (the phrase broke the card's number-and-unit lane, and its
 *  "…" default read as broken). "2:00" appears exactly when the 2-minute
 *  amber cue does, which the old minutes-floor rule existed to guarantee.
 *  Progress events tick ~1/s while running, which keeps this fresh without
 *  its own timer; an em dash is the no-tag reading, same as a value the
 *  card does not have yet. */
export function gainValue(t: TranslateFn, at: number | null): string {
  if (at == null) return NO_VALUE;
  return clockLabel(t, Math.max(0, Date.now() - at));
}

/** Remaining time of the CURRENT stage. Per-stage because each stage
 *  restarts its bar — and honest about its nature:
 *  coverage is not linear in time, so this swings early and settles.
 *
 *  STEADY by construction: the estimate itself is
 *  taken on the stage track when a coverage report lands, from a smoothed
 *  rate (`StageTrack.etaMs`); between reports this only counts it down. So
 *  the number moves the way a countdown moves, and a report nudges it
 *  rather than re-deriving it. The digits are coarsened too — "~45 s" in
 *  fives, two significant figures past a day — since a third digit on an
 *  extrapolation is precision the estimate does not have. */

// The time-left estimate lived here once (`stageEta`, with its
// seconds→years ladder). It estimated the CURRENT STAGE, which read as a
// prediction about the run and agreed with nothing else on the card, so the
// caption dropped it: the rate and the elapsed clock say what is happening
// without claiming to know when it ends. `StageTrack.etaMs` still carries
// the estimate if a future readout wants it.
