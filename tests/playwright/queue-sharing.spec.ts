/**
 * ONE CHAMPION, SEVERAL ENTRIES (docs/optimizer-queue.md). A repeat press
 * never piles a copy of the same subject on: it runs its own entry again.
 * Different subjects share a champion: free entries freely, reserving ones
 * by order — the first builds them, a later one keeps that build. Nothing
 * leaves the queue, not on a press and not on a team edit.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog, slow } from "./tauri-mock";
import { runSubject } from "./run-subject";

function championRow(id: number, typeId: number) {
  return {
    id,
    typeId,
    level: 60,
    grade: 6,
    marker: 0,
    reserves: false,
    inStorage: false,
    inReserve: false,
    artifacts: {},
  };
}

/** Three champions and two stored teams. "Pair" is Kael (60) alone — a team a
 *  Kael-only subject fully covers. "Trio" is Kael + Athel + Elhain by default,
 *  which nothing here covers whole; `trioMembers` narrows it, for the specs
 *  that need the two teams to start out sharing nobody. */
function dump(queueEntries: unknown[] = [], opts: { trioMembers?: number[] } = {}) {
  const trio = opts.trioMembers ?? [60, 61, 62];
  const base = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  return {
    ...base,
    champions: {
      champions: [championRow(60, 1001), championRow(61, 1022), championRow(62, 1003)],
    },
    bonuses: {
      heroes: {
        "60": { base: {}, total: {}, artifacts: {} },
        "61": { base: {}, total: {}, artifacts: {} },
      },
    },
    settings: { "60": { ehpPriority: 100 }, "61": { ehpPriority: 100 } },
    ui: { lastChampionId: 60 },
    teams: {
      order: ["pair", "trio"],
      teams: {
        pair: {
          name: "Pair",
          color: "#4dd0c0",
          unnamed: false,
          entries: { "60": { savedAt: 1, gear: {} } },
          plan: { members: [{ heroId: 60 }], reserveTop: 1 },
        },
        trio: {
          name: "Trio",
          color: "#4dd0c0",
          unnamed: false,
          entries: Object.fromEntries(trio.map((h) => [String(h), { savedAt: 1, gear: {} }])),
          plan: { members: trio.map((heroId) => ({ heroId })), reserveTop: 1 },
        },
      },
    },
    optimizerQueue: { entries: queueEntries, reserved: {} },
  };
}

/** A reserving TEAM row, by the team it points at. */
function teamEntry(id: string, teamId: string) {
  return { id, kind: "team", state: "waiting", teamId, reserves: true, members: {}, outcomes: {} };
}

/** A finished run as the backend returns it, so a cued row RUNS rather than
 *  failing — a failure writes its own note over what these tests read. */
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

type SavedEntry = {
  id: string;
  kind: string;
  state: string;
  heroId?: number;
  teamId?: string;
  reserves?: boolean;
};

/** Every queue the app has written, oldest first. A LOOSE row clears itself
 *  when its run lands, so "was it ever added?" has to be asked of the whole
 *  series — the last write alone cannot answer it. */
async function savedQueues(page: Page): Promise<SavedEntry[][]> {
  return (await readInvokeLog(page))
    .filter((c) => c.command === "store_save_optimizer_queue")
    .map((c) => (c.args?.queue as { entries?: SavedEntry[] })?.entries ?? []);
}

/** The queue as it was last written to the store. */
async function savedEntries(page: Page): Promise<SavedEntry[]> {
  return (await savedQueues(page)).at(-1) ?? [];
}

/** The most rows for one champion that any single write ever held — the
 *  high-water mark a repeat press (a re-run, never a copy) caps. */
async function peakRowsFor(page: Page, heroId: number): Promise<number> {
  const counts = (await savedQueues(page)).map(
    (entries) => entries.filter((e) => e.kind === "single" && e.heroId === heroId).length,
  );
  return counts.length > 0 ? Math.max(...counts) : 0;
}

async function openOptimizer(page: Page) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

test("a kept champion is never kept twice: her free place is taken", async ({ page }) => {
  // The run stays IN FLIGHT (`slow`), so the row it is running does not
  // finish and clear itself — a free row that lands and clears would hide the
  // very state this is about: her free place TAKEN.
  await mockTauri(page, {
    overrides: { store_get: dump(), optimizer_run_account: slow(RUN_RESULT) },
  });
  await openOptimizer(page);

  await runSubject(page);
  await expect.poll(async () => await peakRowsFor(page, 60)).toBe(1);

  // Her place is TAKEN now: the Run card answers "Kept in queue", inert, and
  // says why — there is no press left that could add a second row.
  const kept = page.getByRole("button", { name: "Kept in queue", exact: true });
  await expect(kept).toBeDisabled();
  await kept.hover({ force: true });
  await expect(page.getByText(/Already in the queue/).first()).toBeVisible();
  await expect.poll(async () => await peakRowsFor(page, 60)).toBe(1);
});

test("a champion runs free on their own while their team runs free", async ({ page }) => {
  // "Trio" runs FREE. Optimize Kael on their own asks a different question,
  // so it joins beside it rather than being refused.
  await mockTauri(page, {
    overrides: {
      store_get: dump([{ ...teamEntry("trio-row", "trio"), reserves: false }]),
      optimizer_run_account: slow(RUN_RESULT),
    },
  });
  await openOptimizer(page);

  // A champion with no team on screen leads with the free press.
  await runSubject(page);

  await expect
    .poll(async () =>
      (await savedQueues(page)).some(
        (entries) =>
          entries.some((e) => e.id === "trio-row") &&
          entries.some((e) => e.kind === "single" && e.heroId === 60 && !e.reserves),
      ),
    )
    .toBe(true);
});

test("a team sharing a champion with a reserving team queues beside it", async ({ page }) => {
  // "Pair" (Kael alone) reserves. Queueing "Trio" (Kael + Athel + Elhain)
  // reserving is not refused and takes nothing out: Kael keeps Pair's build.
  await mockTauri(page, {
    overrides: { store_get: dump([teamEntry("pair-row", "pair")]) },
  });
  await openOptimizer(page);

  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByRole("button", { name: /^Trio/ }).first().click();

  // `.last()`: the sidebar carries a "Queue" page button too.
  const queue = page.getByRole("button", { name: "Queue", exact: true }).last();
  await expect(queue).toBeEnabled();
  await queue.hover();
  await expect(
    page.getByText("Adds it to the Optimizer's queue. You stay on this page."),
  ).toBeVisible();
  await queue.click();
  await expect
    .poll(async () => (await savedEntries(page)).map((e) => e.id).filter((id) => id === "pair-row"))
    .toEqual(["pair-row"]);
  await expect.poll(async () => (await savedEntries(page)).length).toBe(2);
});

test("a reserving champion an entry already builds is refused, and says which", async ({
  page,
}) => {
  // "Trio" reserves and builds Kael. Kael on their own, reserving, would
  // have nothing to run, so keeping her into the gear group is refused and names Trio.
  await mockTauri(page, {
    overrides: { store_get: dump([teamEntry("trio-row", "trio")]) },
  });
  await openOptimizer(page);

  // Into the gear group, where Trio builds her, the press is dead and names Trio.
  await page.getByRole("button", { name: /^Into / }).click();
  await page.getByRole("menuitem", { name: /^Gear group/ }).click();
  const keep = page.getByRole("button", { name: "Keep in queue", exact: true });
  await expect(keep).toBeDisabled();
  await keep.hover({ force: true });
  await expect(
    page.getByText(/Trio already has Kael\sII in that gear group/).first(),
  ).toBeVisible();
});

test("editing a cued team's members never takes an entry out", async ({ page }) => {
  // "Pair" (Kael alone) and "Trio" (Athel + Elhain) BOTH reserve and share
  // nobody.
  await mockTauri(page, {
    overrides: {
      store_get: dump([teamEntry("pair-row", "pair"), teamEntry("trio-row", "trio")], {
        trioMembers: [61, 62],
      }),
    },
  });
  await openOptimizer(page);
  await expect(page.getByText("0 of 2 done", { exact: true })).toBeVisible();

  // Now give "Trio" the champion "Pair" already builds. The edit lands, and
  // both entries stay: Kael is built above in Trio, the later entry.
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByRole("button", { name: /^Trio/ }).first().click();
  await page.getByRole("button", { name: "Add champions…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByText("Kael", { exact: false }).first().click();
  await dialog.getByRole("button", { name: "Add to team" }).click();
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByText("0 of 2 done", { exact: true })).toBeVisible();
  expect((await savedEntries(page)).map((e) => e.id)).toEqual(["pair-row", "trio-row"]);
});
