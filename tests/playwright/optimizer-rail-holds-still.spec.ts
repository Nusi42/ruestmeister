/**
 * A press never moves a control (standing rule, docs/ui-rules.md). The Optimizer's
 * rail is where it bit: the run queue card mounted its live block only while
 * a search ran, so pressing a row's "run again" pushed that very row — and
 * the button under the pointer — five lines down, and the header's ⋯ went
 * away and slid the counter beside it.
 *
 * The spec presses a row's run button with a search held in flight and reads
 * the rail's controls before, during and after: none of them may move.
 */
import { expect, test, type Locator, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog, slow } from "./tauri-mock";

/** Kael (60) picked, captured, with something to score — a store that runs. */
function runnableDump() {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = { heroes: { "60": { base: {}, total: {}, artifacts: {} } } };
  dump.settings = { "60": { ehpPriority: 100 } };
  dump.ui = { lastChampionId: 60 };
  return dump;
}

/** A finished run as the backend returns it. */
const RUN_RESULT = {
  accountId: "test-social-1",
  championId: 60,
  elapsedMs: 1200,
  outcome: {
    builds: [
      { score: 1, totals: [1000, 0, 0, 0, 0, 0, 0, 0], piece_ids: [9001], sets: [], damage: null },
    ],
    evaluated: 1,
    checked: 1,
    complete: true,
    reduction: [],
  },
  pool: { owned: 2, total: 2 },
  currentDamage: null,
  currentScore: 0.5,
};

const box = async (l: Locator) => {
  const b = await l.boundingBox();
  return b && { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width) };
};

async function runs(page: Page) {
  return (await readInvokeLog(page)).filter((c) => c.command === "optimizer_run_account").length;
}

test("pressing run moves nothing on the rail", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: { store_get: runnableDump(), optimizer_run_account: slow(RUN_RESULT, 3000) },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();

  // A RESERVING run, so Kael's row stays in the queue once it finishes.
  await page.getByRole("button", { name: /^Into / }).click();
  await page.getByRole("menuitem", { name: /^Gear group/ }).click();
  await page.getByRole("button", { name: "Keep in queue", exact: true }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "store_save_run"), {
      timeout: 10_000,
    })
    .toBe(true);
  const again = page.getByRole("button", { name: "Run only this one" });
  await expect(again).toBeEnabled();

  const watched = {
    again,
    press: page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ }).first(),
    play: page.getByRole("button", { name: "Play", exact: true }),
    counter: page.getByText(/^\d+ of \d+ done$/),
  };
  const read = async () =>
    Object.fromEntries(
      await Promise.all(Object.entries(watched).map(async ([k, l]) => [k, await box(l)])),
    );
  const before = await read();

  const n = await runs(page);
  await again.click();
  // In flight: the run was asked for and has not answered.
  await expect.poll(() => runs(page)).toBeGreaterThan(n);
  expect(await read()).toEqual(before);

  // And settled again.
  await expect(again).toBeEnabled({ timeout: 10_000 });
  expect(await read()).toEqual(before);
});
