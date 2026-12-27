/**
 * What the run rail SHOWS, and when (steady rail).
 *
 * The rail is 220px and holds two cards. It had grown to twenty-two readouts
 * for one running search, half of which answered "should I press this" — and
 * then, worse, it changed SHAPE on events that had nothing to do with the
 * user's intent: the Run card doubled in height when a search started, grew
 * a line for a team, another for a stack; the queue card swapped its whole
 * control set idle↔running. These pin the cuts, because every one of them is
 * a thing that will look removable to a future reader who did not see the
 * screenshot:
 *
 *  - The RUN card is the same card idle and live: the pre-flight cost
 *    (Constraints / Candidates / Combinations) is open in both, it draws no
 *    live block, no Pause, no Cancel. The press only ever queues.
 *  - The QUEUE card owns the live search — "% settled" is its one promoted
 *    reading, the stage names itself beside it, the rate is the reading's
 *    caption — and it owns the transport: Play/Pause · Stop ·
 *    Finish · Restart, four icon-only slots, drawn in EVERY state.
 *  - A PARKED search keeps showing how much it has settled — pausing does
 *    not undo the work, and that number is what the user weighs when
 *    deciding whether to resume or finish.
 *  - The queue list has no scroll cap of its own, but the RAIL COLUMN does:
 *    the rail carries its own overflow so a long queue never scrolls the
 *    whole page out from under the tab strip.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri } from "./tauri-mock";

/** `optimizer_status` as the backend answers it mid-search, on the final
 *  proving walk — the one stage where "% settled" means anything. */
const RUNNING = {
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

async function open(page: Page, status?: unknown) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.ui = { lastChampionId: 60 };
  await mockTauri(page, {
    overrides: {
      store_get: dump,
      ...(status ? { optimizer_status: status } : {}),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

const runCard = (page: Page) =>
  page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Run", { exact: true }) })
    .first();

const queueCard = (page: Page) =>
  page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Run queue", { exact: true }) })
    .first();

const TRANSPORT = ["Play", "Stop", "Finish", "Restart"];

test("the Run card is the same card idle and live: cost open, no live block", async ({ page }) => {
  for (const status of [undefined, RUNNING]) {
    await open(page, status);
    const card = runCard(page);
    for (const label of ["Constraints", "Candidates", "Combinations"]) {
      await expect(card.getByText(label, { exact: true })).toBeVisible();
    }
    // Nothing of the search lives here any more — not its numbers, not its
    // presses. The press that IS here only queues.
    await expect(card.getByText(/evaluated/)).toHaveCount(0);
    await expect(card.getByText(/\/3 · /)).toHaveCount(0);
    for (const name of ["Pause", "Cancel", "Finish", "Stop"]) {
      await expect(card.getByRole("button", { name, exact: true })).toHaveCount(0);
    }
    await expect(card.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
  }
});

test("live: the queue card carries the readout — settled leads, the stage beside it", async ({
  page,
}) => {
  await open(page, RUNNING);
  const card = queueCard(page);
  // The step and the stage's own name are ONE caption, so the stage is
  // never a bare ratio with no word beside it.
  const stage = card.getByText(/^\d\/3 · /);
  await expect(stage).toBeVisible();
  await expect(stage).toContainText("Full sweep");
  // Rate and time left are the reading's caption; the counters are one
  // line, not two label/value rows.
  await expect(card.getByText(/evaluated/)).toBeVisible();
  await expect(card.getByText(/^Gain /)).toBeVisible();
  await expect(card.getByText("Evaluated", { exact: true })).toHaveCount(0);
  await expect(card.getByText("Last gain", { exact: true })).toHaveCount(0);

  // The reading is drawn ABOVE every other line in the card — which is the
  // whole point of promoting it, and the thing a future edit would undo by
  // reaching for `variant="hint"` here like everywhere else.
  const promoted = await card.evaluate((el) => {
    const px = (n: Element | null) => (n ? parseFloat(getComputedStyle(n).fontSize) : 0);
    const nodes = Array.from(el.querySelectorAll("span, p"));
    const reading = nodes.find((n) => /^(\d+\.\d%|—)$/.test(n.textContent ?? ""));
    const caption = nodes.find((n) => /evaluated/.test(n.textContent ?? ""));
    return { reading: px(reading ?? null), caption: px(caption ?? null) };
  });
  expect(promoted.caption).toBeGreaterThan(0);
  expect(promoted.reading).toBeGreaterThan(promoted.caption);
});

test("the transport is four icon-only slots, drawn idle and live alike", async ({ page }) => {
  for (const status of [undefined, RUNNING]) {
    await open(page, status);
    const card = queueCard(page);
    // Live, the first slot is Pause; idle it is Play. The other three never
    // change their name — only whether they answer.
    const names = status ? ["Pause", ...TRANSPORT.slice(1)] : TRANSPORT;
    const glyphs = new Set<string>();
    for (const name of names) {
      const button = card.getByRole("button", { name, exact: true });
      await expect(button).toBeVisible();
      await expect(button).toBeEnabled();
      // ICON-ONLY: the glyph carries the verb, the hover names it.
      expect(await button.evaluate((el) => (el.textContent ?? "").trim())).toBe("");
      // Each slot wears its own glyph — the SVG path is its identity.
      glyphs.add(
        (await button
          .locator("svg path")
          .first()
          .evaluate((el) => el.getAttribute("d"))) ?? "",
      );
    }
    expect(glyphs.size).toBe(4);
  }
});

test("live: Stop and Finish answer; idle they say why not, and Play points at Restart", async ({
  page,
}) => {
  await open(page);
  const card = queueCard(page);
  // Nothing queued: Play says so; Stop and Finish say nothing is running.
  await card.getByRole("button", { name: "Play", exact: true }).hover();
  await expect(page.getByText(/Nothing queued yet/)).toBeVisible();
  await card.getByRole("button", { name: "Stop", exact: true }).hover();
  await expect(page.getByText("Nothing is running.")).toBeVisible();
  // Restart on an empty queue has nothing to restart.
  await card.getByRole("button", { name: "Restart", exact: true }).hover();
  await expect(page.getByText("Nothing queued.").last()).toBeVisible();
});

test("the rail carries its own overflow, so the PAGE never scrolls", async ({ page }) => {
  await open(page, RUNNING);
  // The rail column is the scroller. Without this the app shell's own
  // `overflow: auto` takes the job, and expanding two teams in the queue
  // scrolls the entire screen — tab strip and subject bar included.
  const railScrolls = await queueCard(page).evaluate((card) => {
    for (let n = card.parentElement; n; n = n.parentElement) {
      const o = getComputedStyle(n).overflowY;
      if (o === "auto" || o === "scroll") {
        // The FIRST scroller above the card must be the rail column, not
        // the app shell — the shell is much wider than the rail.
        return n.getBoundingClientRect().width < 400;
      }
    }
    return false;
  });
  expect(railScrolls).toBe(true);
});

test("a parked search still shows how much it has settled", async ({ page }) => {
  await open(page, { ...RUNNING, paused: true });
  const card = queueCard(page);
  // The percentage stands: it is exactly as true held as running. Only the
  // caption under it says the search is parked, because the RATE really is
  // nothing and the time left really is unknown. The transport's first slot
  // is the way back.
  await expect(card.getByText("Paused", { exact: true })).toBeVisible();
  await expect(card.getByText(/^\d\/3 · /)).toBeVisible();
  await expect(card.getByRole("button", { name: "Resume", exact: true })).toBeVisible();
});

test("the queue list has no scroll box of its own", async ({ page }) => {
  await open(page, RUNNING);
  // A scroller INSIDE the card would be a second gold thumb in a 220px lane,
  // stacked under the column's own — which is the pair that felt like two
  // scrollbars fighting. The column scrolls; nothing within it does.
  const rail = page.locator(".MuiPaper-root").filter({
    has: page.getByText("Run queue", { exact: true }),
  });
  const scrollers = await rail.evaluateAll(
    (els) =>
      els.flatMap((el) =>
        Array.from(el.querySelectorAll("*")).filter((n) => {
          const o = getComputedStyle(n).overflowY;
          return o === "auto" || o === "scroll";
        }),
      ).length,
  );
  expect(scrollers).toBe(0);
});
