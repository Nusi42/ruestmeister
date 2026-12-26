/**
 * A SET-ASIDE subject's holds bind the whole queue.
 *
 * "This champion is good enough — re-tune the others around her." The gesture
 * is: hold her build (or what she wears), untick her, run the rest. For that
 * to mean anything, three things have to hold:
 *
 *  - Her held pieces are OUT of every run above her. Order normally decides
 *    who wins a piece, and a row below holds nothing until it runs; a
 *    set-aside row is the exception, because it is not going to run and what
 *    it holds is spoken for.
 *  - Her reserve is written the moment she is set aside, run or not — a hold
 *    on a waiting row is otherwise only an instruction for its own run.
 *  - Restart and a row's ↻ pass over her the way the runner does: her result,
 *    her holds and her reserve all stay.
 */
import { expect, test, type Page } from "./fixtures";
import { acceptConfirm } from "./confirm";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";

/** A finished run as the backend returns it — Kael's, one build. */
const RUN_RESULT = {
  accountId: "test-social-1",
  championId: 60,
  elapsedMs: 1200,
  outcome: {
    builds: [
      { score: 2, totals: [2000, 0, 0, 0, 0, 0, 0, 0], piece_ids: [9001], sets: [], damage: null },
    ],
    evaluated: 1,
    checked: 1,
    complete: true,
    reduction: [],
  },
  pool: { owned: 2, total: 2 },
  currentDamage: null,
  currentScore: 0.5,
  potentials: { stats: [10000, 0, 0, 0, 0, 0, 0, 0], ehp: 1, damage: 1 },
};

type WrittenQueue = {
  entries: { id: string; state: string; skipped?: boolean }[];
  reserved: Record<string, number[]>;
  held: Record<string, number[][]>;
};

/** Kael (60) reserving and ticked in — the row that runs. */
const KAEL = {
  id: "a",
  kind: "single" as const,
  state: "waiting",
  heroId: 60,
  presetId: null,
  settings: null,
  reserves: true,
  reserveTop: 1,
  outcome: null,
  skipped: false,
};

/** Athel (61) reserving and SET ASIDE — the row that is good enough. */
const ATHEL_ASIDE = { ...KAEL, id: "b", heroId: 61, skipped: true };

/** The build Athel holds — the fixture's piece 9002, which she wears. */
const ATHELS_BUILD = [9002];

function dump(queue: Record<string, unknown>) {
  const d = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  d.bonuses = { heroes: { "60": { base: {}, total: {}, artifacts: {} } } };
  d.settings = { "60": { ehpPriority: 100 } };
  d.ui = { lastChampionId: 60 };
  d.optimizerQueue = queue;
  return d;
}

async function open(page: Page, queue: Record<string, unknown>) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: { store_get: dump(queue), optimizer_run_account: RUN_RESULT },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

const card = (page: Page) =>
  page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Run queue", { exact: true }) })
    .first();

/** The queue as last written to the store. */
async function savedQueue(page: Page): Promise<WrittenQueue | undefined> {
  const log = await readInvokeLog(page);
  const writes = log.filter((c) => c.command === "store_save_optimizer_queue");
  return writes[writes.length - 1]?.args?.queue as WrittenQueue | undefined;
}

test("a set-aside row's held build is kept out of the runs above it", async ({ page }) => {
  await open(page, {
    entries: [KAEL, ATHEL_ASIDE],
    reserved: { b: ATHELS_BUILD },
    held: { b: [ATHELS_BUILD] },
  });
  await card(page).getByRole("button", { name: "Play", exact: true }).click();

  // Kael's search is told to leave Athel's pieces alone, although Athel sits
  // BELOW her and has never run.
  await expect
    .poll(
      async () =>
        (await readInvokeLog(page)).filter((c) => c.command === "optimizer_run_account").length,
    )
    .toBeGreaterThan(0);
  const run = (await readInvokeLog(page)).find((c) => c.command === "optimizer_run_account")!;
  expect(run.args.championId).toBe(60);
  // The queue's hold rides its own wire field, apart from the account's own
  // exclusions (`solverSettings`), so a run's input digest can leave it out.
  const reserved = (run.args.settings as { pool: { reservedPieces: number[] } }).pool
    .reservedPieces;
  expect(reserved).toEqual(expect.arrayContaining(ATHELS_BUILD));
});

test("ticking a waiting row aside makes its held build bind, and ticking it back lets go", async ({
  page,
}) => {
  // Athel is ticked IN here, with a hold and no reserve: the hold is an
  // instruction for her own run, and binds nobody until she runs.
  await open(page, {
    entries: [KAEL, { ...ATHEL_ASIDE, skipped: false }],
    reserved: {},
    held: { b: [ATHELS_BUILD] },
  });
  const ticks = card(page).getByRole("checkbox", { name: "Runs next time" });
  await expect(ticks).toHaveCount(2);

  // Out: her claim is written at once.
  await ticks.nth(1).click();
  await expect.poll(async () => (await savedQueue(page))?.reserved).toEqual({ b: ATHELS_BUILD });
  // The tick's own hover says what being set aside now means.
  await ticks.nth(1).hover();
  await expect(page.getByText(/tick to run it/)).toBeVisible();

  // Back in: she will run, so her claim waits for her turn — the hold stays
  // as the instruction it was.
  await ticks.nth(1).click();
  await expect.poll(async () => (await savedQueue(page))?.reserved).toEqual({});
  expect((await savedQueue(page))?.held).toEqual({ b: [ATHELS_BUILD] });
});

/** A row that has run and holds its winner. */
const done = (entry: typeof KAEL, pieces: number[]) => ({
  ...entry,
  state: "done",
  outcome: { score: 1, base: 0.5, builds: 1, finishedMs: 1, pieces },
});

/** Kael and Athel both done and holding; Athel set aside. */
const BOTH_DONE = {
  entries: [done(KAEL, [9001]), done(ATHEL_ASIDE, ATHELS_BUILD)],
  reserved: { a: [9001], b: ATHELS_BUILD },
  held: { a: [[9001]], b: [ATHELS_BUILD] },
};

/** The write that reset Kael — her re-run lands a fresh hold on her moments
 *  later, so the LAST write is not the one to judge a reset by. */
async function resetWrite(page: Page): Promise<WrittenQueue> {
  let reset: WrittenQueue | undefined;
  await expect
    .poll(async () => {
      reset = (await readInvokeLog(page))
        .filter((c) => c.command === "store_save_optimizer_queue")
        .map((c) => c.args.queue as WrittenQueue)
        .find((q) => q.entries.find((e) => e.id === "a")?.state === "waiting");
      return reset != null;
    })
    .toBe(true);
  return reset!;
}

/** Athel exactly as she was: done, holding, reserving. */
function expectAthelUntouched(q: WrittenQueue) {
  expect(q.entries.find((e) => e.id === "b")?.state).toBe("done");
  expect(q.reserved.b).toEqual(ATHELS_BUILD);
  expect(q.held.b).toEqual([ATHELS_BUILD]);
}

test("Restart leaves a set-aside row's result and holds alone", async ({ page }) => {
  await open(page, BOTH_DONE);

  const restart = card(page).getByRole("button", { name: "Restart", exact: true });
  await restart.hover();
  await expect(page.getByText(/Every ticked entry runs again/)).toBeVisible();
  await restart.click();
  // Kael's hold is on the table, so it asks — and counts only hers.
  await expect(
    page.getByText(/1 finished entry runs again and releases 1 kept piece/),
  ).toBeVisible();
  await acceptConfirm(page, "Restart");

  // The reset itself: Kael back to waiting with her hold gone, Athel exactly
  // as she was.
  const reset = await resetWrite(page);
  expect(reset.held.a).toBeUndefined();
  expectAthelUntouched(reset);
  // And once Kael has run again, Athel is still as she was.
  await expect
    .poll(async () => (await savedQueue(page))?.entries.find((e) => e.id === "a")?.state)
    .toBe("done");
  expectAthelUntouched((await savedQueue(page))!);
});

test("a row's ↻ above a set-aside row leaves it alone too", async ({ page }) => {
  // Re-running Kael resets everything below her — except Athel, who is set
  // aside: her result is not chosen around Kael's, and what she holds is what
  // Kael's re-run must search around.
  await open(page, BOTH_DONE);
  await card(page).getByRole("button", { name: "Run again from here" }).first().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const reset = await resetWrite(page);
  expect(reset.held.a).toBeUndefined();
  expectAthelUntouched(reset);
});

test("Restart with only set-aside holds does not ask", async ({ page }) => {
  // Nothing Restart would release is held, so there is nothing to lose and
  // nothing to confirm — Athel's hold is not on the table.
  await open(page, {
    entries: [KAEL, { ...ATHEL_ASIDE, state: "done" }],
    reserved: { b: ATHELS_BUILD },
    held: { b: [ATHELS_BUILD] },
  });
  await card(page).getByRole("button", { name: "Restart", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(async () => (await savedQueue(page))?.reserved.b).toEqual(ATHELS_BUILD);
});
