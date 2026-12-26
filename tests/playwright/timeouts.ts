/**
 * Every Playwright budget in one place.
 *
 * A longer timeout never makes a correct test pass faster and never fixes a
 * broken one — it only makes the failure slower. So budgets are NAMED here
 * rather than written as numbers at the call site: raw literals in
 * `test.setTimeout()` are lint-errors (see eslint.config.js), which forces any
 * change to be a visible edit to this file instead of a quiet bump in a spec.
 *
 * If a test is slow, diagnose the WAIT — the wrong locator, a `waitFor` that
 * blocks its full budget on a missed transition, a genuinely slow path — and
 * fix that. Growing a number here should be the last resort, not the first.
 */
export const PLAYWRIGHT_TIMEOUTS = {
  /** Default per-test budget. The mocked app answers instantly; anything
   *  slower than this is a hang, not a slow machine. */
  testDefault: 15_000,
  /** For specs that walk several screens in one test. */
  testLong: 30_000,
  /** Default expect() budget — a UI assertion against a mocked backend. */
  expectDefault: 5_000,
  /** One user action (click, fill). */
  action: 5_000,
  /** Page load, including the Vite-served bundle on a cold preview. */
  navigation: 15_000,
  /** A spec that waits through the app's own real-time settles — a quick
   *  battle's 2 s before its result counts, the store's 2 s write batches —
   *  several times over. */
  realTimeSettles: 60_000,
  /** The opt-in drag TIMINGS (`perf-drag.spec.ts`, `PERF=1` only): a
   *  300-champion account renders slowly on purpose — that is what it times. */
  perfDrag: 240_000,
  /** The opt-in LAYOUT PARITY walk (`layout-parity.spec.ts`, `LAYOUT_PARITY`
   *  only): every page, tab, popup and hover, in two languages at once. */
  layoutParity: 5_400_000,
  /** The opt-in UX SURVEY (`ux-survey.spec.ts`, `UX_SURVEY=1` only): one
   *  page at one window size, every tab and sub-tab shot and measured. */
  uxSurvey: 300_000,
  /** The opt-in LAYOUT JUMPS diagnosis (`layout-jumps.spec.ts`, `LAYOUT_JUMPS=1`):
   *  every tab of one page, both visits, each waited out. */
  layoutJumps: 150_000,
} as const;
