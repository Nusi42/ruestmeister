/**
 * Leaving the Optimizer mid-run and coming back.
 *
 * The page is conditionally rendered in `App.tsx`, so a sidebar switch
 * UNMOUNTS it — but the search lives in Rust, not in the component, and
 * `optimizer_cancel` addresses the one running search rather than a handle the
 * page holds. On remount the page asks `optimizer_status` and re-enters the
 * running state, which is what keeps Cancel wired to the run that is actually
 * crunching.
 *
 * So the risk is not that Cancel targets the wrong run; it is that the page
 * comes back looking IDLE (no Cancel at all) while the search keeps burning
 * CPU with no way to stop it short of a restart.
 */
import { expect, test, type Page } from "./fixtures";
import {
  afterCalls,
  DEFAULT_RESPONSES,
  emitTauriEvent,
  mockTauri,
  readInvokeLog,
} from "./tauri-mock";
import { OPTIMIZER_PROGRESS_EVENT } from "../../src/api";
import { SUBJECT_BUTTON } from "./picker";

// The app's own windows are waited out on the page clock, not slept through.
test.use({ pageClock: true });

/** `optimizer_status` as the backend answers it mid-search. The account must
 *  match the loaded one or the page rightly ignores the run as another's. */
const RUNNING_STATUS = {
  running: true,
  accountId: "test-social-1",
  championId: 60,
  startedMs: 1_700_000_000_000,
  evaluated: 4200,
  checked: 990,
  best: 12345,
  covered: 3,
  phase: "exhaustive",
  paused: false,
  result: null,
};

const IDLE_STATUS = { ...(DEFAULT_RESPONSES.optimizer_status as object) };

async function boot(page: Page, status: unknown) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  await mockTauri(page, { overrides: { store_get: dump, optimizer_status: status } });
  // Wide enough for the run rail beside the tabs (narrower, it is a bar).
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto("/");
}

const gotoPage = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true }).click();

/** The queue card — since the steady rail it owns the live
 *  search's readout and its transport. */
const queueCard = (page: Page) =>
  page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Run queue", { exact: true }) })
    .first();

/** The transport's Stop. Always drawn; it only ANSWERS while a search is
 *  live, and says "Nothing is running." in its hover otherwise. */
const stopButton = (page: Page) => page.getByRole("button", { name: "Stop", exact: true });

/** The live block: the search's own readout, on screen only while the queue
 *  is active. */
const liveBlock = (page: Page) => queueCard(page).getByText(/evaluated/);

test("Stop still stops the run after leaving the Optimizer and coming back", async ({ page }) => {
  await boot(page, RUNNING_STATUS);

  await gotoPage(page, "Optimizer");
  await expect(liveBlock(page)).toBeVisible();

  // Away to Settings — this unmounts OptimizerPage — and back.
  await gotoPage(page, "Settings");
  await expect(stopButton(page)).toHaveCount(0);
  await gotoPage(page, "Optimizer");

  // The run is still live, so the readout must be back...
  await expect(liveBlock(page)).toBeVisible();

  // ...and pressing Stop must actually reach the backend.
  await stopButton(page).click();
  const log = await readInvokeLog(page);
  expect(log.filter((c) => c.command === "optimizer_cancel")).toHaveLength(1);
});

test("a phase this build does not know still renders the run", async ({ page }) => {
  // `SearchPhase` is a closed union in TS, but the value crosses IPC from
  // Rust: one phase rename there and the stage lookup reads `undefined`.
  // Blanking the page would strand the very run the user came to stop, so the
  // stage line falls back instead.
  await boot(page, { ...RUNNING_STATUS, phase: "a-phase-from-the-future" });

  await gotoPage(page, "Optimizer");
  await expect(liveBlock(page)).toBeVisible();
  // The stage caption sits beside the reading and names the fallback stage
  // rather than rendering nothing: the step, then the stage's own name.
  await expect(page.getByText(/^\d\/4 · /)).toBeVisible();
});

test("a run that ENDED while away leaves no live readout behind", async ({ page }) => {
  // Running for the first mount's poll, idle from the remount's on: the
  // search finished while the page was unmounted. (The remount polls more
  // than once — data load and reattach both land — so every poll after the
  // first must read idle, or the page re-enters the running state.)
  await boot(page, afterCalls(1, RUNNING_STATUS, IDLE_STATUS));

  await gotoPage(page, "Optimizer");
  await expect(liveBlock(page)).toBeVisible();

  // Settings must really be ON screen before coming back: the page body
  // follows the nav at low priority, so a click straight after would drop
  // the Settings build and never unmount the Optimizer at all.
  await gotoPage(page, "Settings");
  await expect(stopButton(page)).toHaveCount(0);
  await gotoPage(page, "Optimizer");

  // The readout is gone with the run (hidden, its lines still holding their
  // place so nothing below moves), and Stop — still drawn, the transport
  // never loses a slot — says it has nothing to act on.
  await expect(liveBlock(page)).toBeHidden();
  await stopButton(page).hover();
  await expect(page.getByText("Nothing is running.")).toBeVisible();
  // The Run card's press is back to asking: nothing runs.
  await expect(page.getByRole("button", { name: "Keep in queue", exact: true })).toBeVisible();
});

/** A run whose convergence window is short enough to watch in a test. */
async function bootConverging(page: Page) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  const cfg = structuredClone(DEFAULT_RESPONSES.get_config) as {
    optimizer: Record<string, unknown>;
  };
  cfg.optimizer = { ...cfg.optimizer, auto_finish: true, converge_seconds: 5 };
  await mockTauri(page, {
    overrides: { store_get: dump, optimizer_status: RUNNING_STATUS, get_config: cfg },
  });
  await page.setViewportSize({ width: 1500, height: 1000 });
  await page.goto("/");
}

const cancelCount = async (page: Page) =>
  (await readInvokeLog(page)).filter((c) => c.command === "optimizer_cancel").length;

/** One gain, then silence — the shape of a run that has settled. */
const GAIN = {
  championId: 60,
  evaluated: 10_000,
  checked: 5_000,
  best: 12_345,
  covered: 10,
  phase: "exhaustive",
};

test("a run on ANOTHER champion stays visible and stoppable", async ({ page }) => {
  // The search is account-wide and outlives the page, and since the
  // rework the run rail shows the LIVE search no matter which
  // champion is picked — watching a run never means re-finding its subject.
  await page.setViewportSize({ width: 1500, height: 1000 });
  await boot(page, RUNNING_STATUS);
  await gotoPage(page, "Optimizer");
  await expect(liveBlock(page)).toBeVisible();

  // Athel (61) is the OTHER champion in the mock account; Kael (60) is the
  // one the backend reports as running.
  await page.getByRole("button", { name: SUBJECT_BUTTON }).first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  // A single click only selects in the table; the double-click commits.
  await page.getByRole("dialog").getByText("Athel").first().dblclick();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The rail still shows the live run and NAMES its subject — in the queue
  // card's live block, the same way a row names its champion...
  await expect(queueCard(page).getByText("Kael", { exact: true }).first()).toBeVisible();
  await expect(liveBlock(page)).toBeVisible();
  // ...and the Run card keeps its press while it runs: a second subject is
  // lined up behind the live one, never started on top of it (one search
  // per account).
  await expect(page.getByRole("button", { name: "Keep in queue", exact: true })).toBeVisible();
  // The live run is still Kael's — neither press displaced it.
  await expect(queueCard(page).getByText("Kael", { exact: true }).first()).toBeVisible();

  // The stop it offers still reaches the backend.
  await stopButton(page).click();
  const log = await readInvokeLog(page);
  expect(log.filter((c) => c.command === "optimizer_cancel")).toHaveLength(1);
});

test("auto-finish still fires after a trip to another page", async ({ page }) => {
  await bootConverging(page);
  await gotoPage(page, "Optimizer");
  await expect(liveBlock(page)).toBeVisible();

  // The last gain lands while the Optimizer is on screen...
  await emitTauriEvent(page, OPTIMIZER_PROGRESS_EVENT, GAIN);
  await page.clock.runFor(1000);

  // ...then the user looks at Settings and comes back. The run is quiet, so
  // it emits nothing further — which is exactly why the convergence inputs
  // have to survive the unmount: rebuilt from nothing, the window restarts
  // and never elapses, and the run keeps going with a Cancel that never
  // flips to Finish.
  await gotoPage(page, "Settings");
  await page.clock.runFor(1000);
  await gotoPage(page, "Optimizer");
  await page.clock.runFor(8000);

  expect(await cancelCount(page)).toBeGreaterThan(0);
});

test("auto-finish waits the whole time set, however much is proved", async ({ page }) => {
  await bootConverging(page); // converge_seconds: 5
  await gotoPage(page, "Optimizer");
  await expect(liveBlock(page)).toBeVisible();

  // Half the space is settled, and the last gain has landed.
  await emitTauriEvent(page, OPTIMIZER_PROGRESS_EVENT, { ...GAIN, covered: 0.5 });
  await page.clock.runFor(4000);
  expect(await cancelCount(page)).toBe(0);

  await page.clock.runFor(3000);
  expect(await cancelCount(page)).toBe(1);
});

test("the convergence window is not restarted by the trip away", async ({ page }) => {
  // The sharper form of the test above: the run's last gain lands, then the
  // user leaves for LONGER than the convergence window and comes back. The
  // window must have elapsed WHILE AWAY — the search is quiet, so nothing
  // rebuilds the clock on return. Re-tagging the stage's `t0` on the first
  // event after a remount restarted it every visit, so a run watched from
  // another page never converged and the timer never stopped it.
  await bootConverging(page); // converge_seconds: 5
  await gotoPage(page, "Optimizer");
  await expect(liveBlock(page)).toBeVisible();

  // Stage 4 begins, THEN the last gain lands inside it. `converged` counts
  // from whichever is later, so from here the stage's own `t0` is the clock
  // that matters — and it is the one a remount used to re-tag.
  await emitTauriEvent(page, OPTIMIZER_PROGRESS_EVENT, { ...GAIN, best: 1 });
  await page.clock.runFor(200);
  await emitTauriEvent(page, OPTIMIZER_PROGRESS_EVENT, GAIN);
  await page.clock.runFor(500);
  expect(await cancelCount(page)).toBe(0); // not yet converged

  // Away for longer than the whole window. The run is quiet throughout, so
  // nothing rebuilds either clock while the page is unmounted.
  await gotoPage(page, "Settings");
  await page.clock.runFor(6000);
  await gotoPage(page, "Optimizer");

  // One keep-alive tick is all the quiet run emits. Both convergence inputs
  // are already spent — the last gain AND the stage's own start — so this
  // must SETTLE the run, not restart its clock. `converged` takes the later
  // of the two, so a re-tagged `stage.t0` alone is enough to keep it
  // running forever, which is exactly the shape the user hit.
  await emitTauriEvent(page, OPTIMIZER_PROGRESS_EVENT, { ...GAIN, covered: 11 });
  await expect(async () => expect(await cancelCount(page)).toBeGreaterThan(0)).toPass({
    timeout: 3000,
  });
  // ...and it settled on the evidence it already had, rather than after a
  // second full window: a restarted clock would need another 5 s.
  expect(await cancelCount(page)).toBeGreaterThan(0);
});
