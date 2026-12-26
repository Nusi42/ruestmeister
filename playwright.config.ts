import { testPack } from "./scripts/lib/local-pack.mjs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { PLAYWRIGHT_TIMEOUTS } from "./tests/playwright/timeouts";

/**
 * E2E against the real front-end with a MOCKED Tauri backend
 * (tests/playwright/tauri-mock.ts). The app itself is a desktop app, but every
 * backend call goes through one `invoke()` seam, so the whole UI runs in plain
 * Chromium with a deterministic backend — no game, no Rust build, no account.
 *
 * Scope: UI behaviour and the house rules that are easy to regress by hand
 * (one page title, hovers, counts in the filter row, icon fallbacks). The Rust
 * command contracts are NOT covered here — that is `cargo test`'s job.
 *
 * Chromium only: the app ships in a single WebView2 (Chromium) runtime on
 * Windows, so a Firefox pass would test a browser the app never runs in.
 */
const RESULTS_ROOT = "test-results";
/** The load-sensitive specs — see the `timing` project below. */
const TIMING_SPECS = [
  "**/settings-layout.spec.ts",
  "**/champ-grid-scroll.spec.ts",
  "**/app-shell.spec.ts",
];

// Vite is pinned to 1420 for `tauri dev`; the preview server gets its own port
// so an e2e run never collides with a dev server the user has open.
//
// This repo lives in several clones (`.master`, `.win1`, `.win2`) that are
// built and tested AT THE SAME TIME on one machine, so a single fixed preview
// port made two runs fight over one socket: `reuseExistingServer` is
// deliberately false (a stale server from another tree would serve the wrong
// bundle), so the loser died at once with "is already used".
//
// The port is therefore derived from the CHECKOUT PATH: same tree, same port
// every run — so a stuck server is recognisable and `curl`/devtools against a
// run are predictable — while two trees practically never collide. If one
// still does (a hash clash, or something unrelated already on that socket),
// `firstFreePort` steps forward until a port actually binds. `PLAYWRIGHT_PORT`
// still wins outright, for pinning a run by hand.
//
// A wide span on purpose: with only ~60 slots, two of the real clone names
// already hashed to the same port (birthday effect, not bad luck). 500 keeps
// the free-port fallback below a genuinely rare path, and 1430–1929 stays
// clear of 1420 (`tauri dev`) and of the bridge's 42790.
const PORT_BASE = 1430;
const PORT_SPAN = 500;

/** A stable port for THIS checkout: same directory → same number. */
function portForCheckout(): number {
  const key = process.cwd().toLowerCase().replace(/\\/g, "/");
  const digest = createHash("sha1").update(key).digest();
  return PORT_BASE + (digest.readUInt16BE(0) % PORT_SPAN);
}

/**
 * The first port at or after `start` that can actually be bound, wrapping
 * inside the range. Playwright reads this config before it starts anything, so
 * a synchronous probe is the only kind available — hence the `spawnSync` in
 * `isFree` rather than an async `net` listen.
 *
 * Racy by nature: another clone can take the port between this check and vite's
 * bind. That is fine — it is a narrow window, and the stable-per-checkout
 * number above is what keeps runs apart in practice; this is only the fallback.
 */
function firstFreePort(start: number): number {
  for (let i = 0; i < PORT_SPAN; i++) {
    const port = PORT_BASE + ((((start - PORT_BASE + i) % PORT_SPAN) + PORT_SPAN) % PORT_SPAN);
    if (isFree(port)) return port;
  }
  return start;
}

/**
 * Whether `port` can be bound on the loopback address, RIGHT NOW.
 *
 * In a child process on purpose. `net` reports `EADDRINUSE` as an async
 * 'error' EVENT, not as a throw from `listen` — so a try/catch in this process
 * would call every port free, silently defeating the fallback. Playwright reads
 * this config synchronously, so there is no event loop to await here; a
 * short-lived `node -e` that waits for the event and exits with its verdict is
 * how the answer is obtained without one.
 */
function isFree(port: number): boolean {
  const probe = `const s=require('net').createServer();\
s.once('error',()=>process.exit(1));\
s.listen({port:${port},host:'127.0.0.1',exclusive:true},()=>s.close(()=>process.exit(0)));`;
  const res = spawnSync(process.execPath, ["-e", probe], { timeout: 5_000 });
  return res.status === 0;
}

/**
 * Resolve the port ONCE per run, and pin it for everyone who re-reads this
 * file.
 *
 * Playwright evaluates this config more than once — the runner, then each
 * worker process — and a fresh `firstFreePort` in each of them does NOT agree:
 * the first evaluation starts vite on the port, so by the time a worker
 * evaluates, that port is taken and the worker steps to the NEXT one. The
 * suite then browsed 1557 while the server served 1556 and every spec died on
 * ERR_CONNECTION_REFUSED. Writing the answer back into the environment (which
 * Playwright passes down to the workers) makes every later evaluation read the
 * decision instead of re-making it — and it is the same variable a human can
 * set by hand to pin a run.
 */
function resolvePreviewPort(): number {
  const pinned = process.env.PLAYWRIGHT_PORT;
  if (pinned) return Number(pinned);
  const port = firstFreePort(portForCheckout());
  process.env.PLAYWRIGHT_PORT = String(port);
  return port;
}

const PREVIEW_PORT = resolvePreviewPort();
const PREVIEW_BASE_URL = `http://127.0.0.1:${PREVIEW_PORT}`;

// Without the game's pictures on this machine the suite plays placeholders.
testPack();

export default defineConfig({
  testDir: "./tests/playwright",
  timeout: PLAYWRIGHT_TIMEOUTS.testDefault,
  expect: { timeout: PLAYWRIGHT_TIMEOUTS.expectDefault },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // The suite used to fail on a DIFFERENT subset every run — layout specs that
  // measure widths, scroll specs that drive a wheel, a boot spec — and pass
  // alone. That reads like a timing race, and the worker count was cut 7 → 4
  // chasing it, but the real error under the failures is "Page crashed": the
  // renderer dies and whatever the spec did next reports as the failure. It is
  // not resource starvation (64 GB / 14 cores, ~38 GB free at run time) — it is
  // the GPU/shared-memory path, which `use.launchOptions` below turns off.
  // With that fixed the suite is stable. Eight, not a fraction of the cores:
  // half of 32 threads (16) left the machine nothing for the dev server and
  // the other checkouts, and two (the habit from the crash days) took the
  // suite half an hour. `--workers=N` still overrides it for one run.
  workers: 8,
  reporter: [["list"], ["html", { open: "never", outputFolder: `${RESULTS_ROOT}/reports` }]],
  use: {
    baseURL: PREVIEW_BASE_URL,
    actionTimeout: PLAYWRIGHT_TIMEOUTS.action,
    navigationTimeout: PLAYWRIGHT_TIMEOUTS.navigation,
    trace: "on-first-retry",
    // The app is a fixed desktop window; 1280x800 is a realistic size for it.
    viewport: { width: 1280, height: 800 },
    launchOptions: {
      // Why the renderer kept crashing (see `workers` above). Headless
      // Chromium still drives a GPU process and a shared-memory transport for
      // compositing; several instances painting a heavy bundle at once wedge
      // it, and the tab dies with "Page crashed". None of this changes what
      // the specs measure — layout and geometry come from Blink, not the GPU.
      args: [
        "--disable-gpu",
        // Chromium's shared-memory default is small; overflowing it is the
        // classic renderer-crash-under-parallelism cause.
        "--disable-dev-shm-usage",
        // Backgrounded windows get their timers and rasterisation throttled,
        // which is exactly what a parallel worker's tab is.
        "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding",
        "--disable-background-timer-throttling",
      ],
    },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
      outputDir: `${RESULTS_ROOT}/chromium`,
      testIgnore: TIMING_SPECS,
    },
    {
      // The specs that measure real geometry against real timings (a layout
      // width, a wheel's blank band, a boot) flaked under the full worker
      // count — a different one or two per run, all green alone or at two
      // workers (BACKLOG G0). They run AFTER the rest, one file
      // per worker, on a machine that has gone quiet, so a red here is a
      // regression and not the harness. Running one of them alone:
      // `npx playwright test settings-layout.spec.ts --no-deps`.
      name: "timing",
      testMatch: TIMING_SPECS,
      dependencies: ["chromium"],
      fullyParallel: false,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } },
      outputDir: `${RESULTS_ROOT}/timing`,
    },
  ],
  webServer: {
    // Build then serve: the e2e run must exercise the same bundle the release
    // ships, not a dev server with HMR shims in it.
    // `npx vite preview`, not `npm run preview --`: npm forwards the extra
    // args in a way vite reads as a positional config path ("preview"), and
    // the server dies with a confusing ENOENT before serving anything.
    // `build:bundle`, the last step of `build:app`, without its gates (format,
    // the guards, tsc): they took ~50 s of every run before the first test,
    // and `npm run build` already ran them in `check:full`. A gate is not an
    // e2e question — an unformatted spec or a stale glossary entry would fail
    // the whole run here as a server that "was not able to start".
    // `check:full` built this very bundle a step earlier and says so.
    command: `${process.env.PLAYWRIGHT_BUNDLE_BUILT ? "" : "npm run build:bundle && "}npx vite preview --host 127.0.0.1 --port ${PREVIEW_PORT} --strictPort`,
    url: `${PREVIEW_BASE_URL}/`,
    // Always start fresh so a stale bundle can never be silently reused.
    reuseExistingServer: false,
    stdout: "pipe",
    stderr: "pipe",
    timeout: 180_000,
  },
});
