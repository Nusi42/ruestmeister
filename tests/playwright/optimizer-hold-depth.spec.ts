/**
 * `Reserve top builds` MARKS ITS WINNER.
 *
 * The depth is the standing answer to "which builds does she hold?", and it
 * filled the gear reserve silently: the rail said "6 held" while every
 * reserve mark on the Results table sat empty, so nothing on screen said WHICH
 * build the queue was holding for her.
 *
 * A finished reserving run now marks its winner. The WINNER, not the top-N
 * union: a hold names one build and the table matches a row by its exact
 * piece set, so a union of three builds would match no row at all and mean
 * nothing on screen. The reserve still holds the whole depth — this only
 * says which of those builds is hers.
 *
 * A hand-set hold outranks it, the way it outranks the depth's reserve: the
 * user's own answer is not overwritten by the run's.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";

/** The winner's pieces — what the reserve mark must end up holding. */
const WINNER = [9001, 9002];

/** A finished run as the backend returns it: two builds, the winner first. */
const RUN_RESULT = {
  accountId: "test-social-1",
  championId: 60,
  elapsedMs: 1200,
  outcome: {
    builds: [
      { score: 2, totals: [2000, 0, 0, 0, 0, 0, 0, 0], piece_ids: WINNER, sets: [], damage: null },
      { score: 1, totals: [1000, 0, 0, 0, 0, 0, 0, 0], piece_ids: [9003], sets: [], damage: null },
    ],
    evaluated: 2,
    checked: 2,
    complete: true,
    reduction: [],
  },
  pool: { owned: 3, total: 3 },
  currentDamage: null,
  currentScore: 0.5,
  potentials: { stats: [10000, 0, 0, 0, 0, 0, 0, 0], ehp: 1, damage: 1 },
};

type WrittenQueue = {
  entries: { id: string; state: string }[];
  reserved: Record<string, number[]>;
  /** Each subject's HELD BUILDS — a list of them, since several may be held
   *  at once and the reserve is their union. */
  held: Record<string, number[][]>;
};

/** The queue as last written to the store. */
async function savedQueue(page: Page): Promise<WrittenQueue | undefined> {
  const log = await readInvokeLog(page);
  const writes = log.filter((c) => c.command === "store_save_optimizer_queue");
  const last = writes[writes.length - 1];
  return last?.args?.queue as WrittenQueue | undefined;
}

async function open(page: Page) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = { heroes: { "60": { base: {}, total: {}, artifacts: {} } } };
  dump.settings = { "60": { ehpPriority: 100 } };
  dump.ui = { lastChampionId: 60 };
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump, optimizer_run_account: RUN_RESULT } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

/** Runs Kael into a gear group: a lone champion goes into Solo, so the Run
 *  card's Into picks the group before Keep and ▶. */
async function cueReserving(page: Page) {
  await page.getByRole("button", { name: /^Into / }).click();
  await page.getByRole("menuitem", { name: /^Gear group/ }).click();
  await page.getByRole("button", { name: "Keep in queue", exact: true }).click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
}

/** The gear champion 60 wears in the fixture — `artifact(9001, …, 60)`. */
const WORN = [9001];

/** A reserving entry for Kael that has already run, so her Results table is
 *  up and the queue has a row to hold gear in. */
const RESERVING_KAEL = {
  id: "kael",
  kind: "single" as const,
  state: "done",
  heroId: 60,
  presetId: null,
  settings: null,
  reserves: true,
  reserveTop: 1,
  outcome: null,
  skipped: false,
};

/** A stored run for Kael, so the Results tab has a table at all. */
const STORED_RUN = {
  championId: 60,
  builds: [
    { score: 1, totals: [7000, 0, 0, 0, 0, 0, 0, 0], piece_ids: [9002], sets: [], damage: null },
  ],
  survival: false,
  damageRun: false,
  complete: true,
  stoppedConverged: false,
  currentDamage: null,
  currentScore: 0.5,
  settings: { ehpPriority: 100 },
  finishedMs: 1_700_000_000_000,
  elapsedSeconds: 12,
  gearChangedMs: 1,
  poolPieces: 2,
};

test("the gear she already WEARS can be held, like any proposed build", async ({ page }) => {
  // "Keep what she has on" is as real an answer as picking a proposed build:
  // a champion the user is happy with should be able to fence her gear off
  // from the rest of the queue without re-equipping anything.
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = {
    heroes: { "60": { base: { Health: 1000 }, total: { Health: 0 }, artifacts: {} } },
  };
  // She has to actually WEAR something: `equipped` is read off the CHAMPION
  // row's own slot→piece map (`decodeAccount`: `equipped: c.artifacts ?? {}`),
  // not off the artifacts family's owner column — so a champion the fixture
  // leaves at `artifacts: []` wears nothing, and a worn row with no pieces is
  // no build to hold. Piece 9001 is slot 1 and already belongs to her.
  const champs = dump.champions as { champions: { id: number }[] };
  champs.champions = champs.champions.map((c) =>
    c.id === 60 ? { ...c, artifacts: { "1": WORN[0] } } : c,
  );
  dump.ui = { lastChampionId: 60 };
  dump.runs = { 60: STORED_RUN };
  dump.settings = { 60: STORED_RUN.settings };
  dump.optimizerQueue = { entries: [RESERVING_KAEL], reserved: {}, held: {} };

  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: /^Results/ }).click();
  await expect(page.getByText(/^Ran /)).toBeVisible();

  // The worn row is the table's first, and the hold press is its first cell.
  const wornHold = page.locator("table tbody tr").first().getByRole("button").first();
  await expect(wornHold).toHaveAccessibleName(/Keep its gear/);
  await wornHold.click();

  // What she wears is now among what the queue holds for her.
  await expect
    .poll(async () => Object.values((await savedQueue(page))?.held ?? {}))
    .toEqual([[WORN]]);
  // And the press states the new fact, so it can be pressed back.
  await expect(wornHold).toHaveAccessibleName(/Kept/);
});

test("several builds can be held at once, and the reserve is their union", async ({ page }) => {
  // "Keep my options open": holding a second build
  // does not swap the first, it JOINS it — every held build stays buildable,
  // and the queue reserves the union so nothing below can take any of them.
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = {
    heroes: { "60": { base: { Health: 1000 }, total: { Health: 0 }, artifacts: {} } },
  };
  const champs = dump.champions as { champions: { id: number }[] };
  champs.champions = champs.champions.map((c) =>
    c.id === 60 ? { ...c, artifacts: { "1": WORN[0] } } : c,
  );
  dump.ui = { lastChampionId: 60 };
  dump.runs = { 60: STORED_RUN };
  dump.settings = { 60: STORED_RUN.settings };
  dump.optimizerQueue = { entries: [RESERVING_KAEL], reserved: {}, held: {} };

  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: /^Results/ }).click();
  await expect(page.getByText(/^Ran /)).toBeVisible();

  const rows = page.locator("table tbody tr");
  // Row 0 is the worn reference row; row 1 is the run's only build (9002).
  const wornHold = rows.nth(0).getByRole("button").first();
  const buildHold = rows.nth(1).getByRole("button").first();

  await wornHold.click();
  await expect
    .poll(async () => Object.values((await savedQueue(page))?.held ?? {}))
    .toEqual([[WORN]]);

  // The second press ADDS rather than replaces — the offer says as much.
  await expect(buildHold).toHaveAccessibleName(/Keep this build too/);
  await buildHold.click();
  await expect
    .poll(async () => Object.values((await savedQueue(page))?.held ?? {}))
    .toEqual([[WORN, STORED_RUN.builds[0].piece_ids]]);
  // Both reserve marks read as held, and the reserve is the two builds pooled.
  await expect(wornHold).toHaveAccessibleName(/Kept/);
  await expect(buildHold).toHaveAccessibleName(/Kept/);
  expect(Object.values((await savedQueue(page))?.reserved ?? {})).toEqual([
    [...WORN, ...STORED_RUN.builds[0].piece_ids],
  ]);

  // Pressing a held build again releases THAT one and leaves the other.
  await wornHold.click();
  await expect
    .poll(async () => Object.values((await savedQueue(page))?.held ?? {}))
    .toEqual([[STORED_RUN.builds[0].piece_ids]]);
});

test("a reserving run holds its winner, so the table says which build it keeps", async ({
  page,
}) => {
  await open(page);
  await cueReserving(page);
  // The entry's id is generated, so both halves are read through the one key
  // the queue wrote rather than named literally.
  await expect
    .poll(async () => Object.values((await savedQueue(page))?.reserved ?? {}))
    // The reserve carries the depth's pieces...
    .toEqual([WINNER]);
  // ...and the HOLDS name the builds those pieces came from, so the depth is
  // visible on the table rather than the reserve being a silent number. The
  // fixture runs at depth 1, so one reserve mark: the winner's.
  const queue = await savedQueue(page);
  expect(Object.values(queue?.held ?? {})).toEqual([[WINNER]]);
});
