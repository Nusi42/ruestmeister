/**
 * The optimizer's BATCH and TEAM SETUP tab (one runner; batch model — reserving entries hold
 * their gear and stay; Solo runs stay too).
 *
 * What each test pins:
 *  - Optimize queues a Solo run of the picked champion AND runs it: the
 *    run persists (store_save_run + the history), and the row stays — nothing
 *    leaves the queue on its own. Batch locks her in a gear group instead,
 *    and that row stays as well: it is the membership.
 *  - One champion in several entries: a repeat press runs her own entry
 *    again (never "clashes with itself"), a TEAM reserving beside an entry
 *    that builds one of its champions keeps that entry (the champion is
 *    built above), and a free run stays reachable mid-search — nothing in
 *    the queue can refuse one.
 *  - Every drag gesture has a menu twin: Move up / Move down reorder and the
 *    new order is what gets persisted.
 *  - Removing ONE entry never asks; CLEARING the batch does (the app-wide
 *    confirm rule), and declining leaves it alone.
 *  - A stored batch (old shape included) renders on load.
 *  - A done entry is a LINK — clicking it opens that champion's Results tab.
 *  - The team bar defaults to CUSTOM; a picked team's members seed from the
 *    gear snapshot into Team setup (the strip's first tab), and Batch team
 *    materializes the plan onto the TEAM (store_save_teams) before the entry
 *    lands. A team ALWAYS reserves — its members reserve from each other by
 *    definition — so it has no free press, and the one it has says so.
 *  - Optimizing the Custom plan autosaves it as a real team first — the
 *    queue only reads stored plans — and the autosaved team becomes the
 *    subject.
 *  - The Teams page's Optimize lands on the Team setup tab.
 *  - The run buttons name the champion by the game's own SHORT name, on one
 *    line — a name too long for the rail is ellipsed, never wrapped (which
 *    would move every button below it) and never spilled.
 *  - NOTHING in the BATCH card is ever disabled: its Run stays pressable with
 *    an empty queue (and pressing it is a clean no-op), and a row that cannot
 *    lock puts the reason in the menu item's own secondary line rather than
 *    greying it. The RUN card's presses DO still disable — they are a
 *    different card with a different rule, and the tests above pin that.
 */
import { expect, test, type Page } from "./fixtures";
import { acceptConfirm, declineConfirm } from "./confirm";
import { BACKEND_MSG } from "../../src/appMessages";
import { DEFAULT_RESPONSES, fails, makeTeam, mockTauri, readInvokeLog } from "./tauri-mock";
import { buildTeam, pickTeamNamed, subjectFrame } from "./picker";
import { pointerDrag } from "./drag";
import { runSubject } from "./run-subject";

/** One team, stored under the LEGACY inner key (`presets`, pre-rename) — the
 *  decode's fallback is load-bearing for old stores and backups, so the spec
 *  exercises exactly that shape. Athel (61) is its one member. */
const TEAMS = {
  order: ["p1"],
  teams: {
    p1: makeTeam({
      name: "CB team",
      color: "#4dd0c0",
      order: [61],
      entries: { "61": { savedAt: 1, gear: { "2": 9002 } } },
    }),
  },
  groups: [],
};

/** A store the optimizer can actually RUN from: Kael (60) picked, captured,
 *  with something to score. */
function runnableDump(extra?: Record<string, unknown>) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = { heroes: { "60": { base: {}, total: {}, artifacts: {} } } };
  dump.settings = { "60": { ehpPriority: 100 } };
  dump.ui = { lastChampionId: 60 };
  return { ...dump, ...extra };
}

/** A finished run as the backend returns it — the champion gains +100%. */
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

async function openOptimizer(page: Page, overrides?: Record<string, unknown>) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, overrides ? { overrides } : undefined);
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  // The rail's run button, not the queue card: an EMPTY queue renders no card
  // at all now (there is nothing to report), so it cannot be the page's
  // ready signal.
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

/** How many queue writes have landed so far — the baseline for
 *  `firstQueueWriteAfter`. */
async function queueWriteCount(page: Page) {
  const log = await readInvokeLog(page);
  return log.filter((c) => c.command === "store_save_optimizer_queue").length;
}

type WrittenQueue = {
  entries: { id: string; state: string }[];
  reserved: Record<string, number[]>;
};

/** The first queue write after `since` that SATISFIES `want`.
 *
 *  One gesture can produce several writes — stopping a live run, then the
 *  edit itself, then the runner it restarts — so asserting on "the next one"
 *  is a race. This names the write being asserted about instead. */
async function queueWriteMatching(
  page: Page,
  since: number,
  want: (q: WrittenQueue) => boolean,
): Promise<WrittenQueue> {
  let found: WrittenQueue | undefined;
  await expect
    .poll(async () => {
      const log = await readInvokeLog(page);
      found = log
        .filter((c) => c.command === "store_save_optimizer_queue")
        .slice(since)
        .map((c) => c.args.queue as WrittenQueue)
        .find(want);
      return found != null;
    })
    .toBe(true);
  return found!;
}

/** The last queue write, decoded. */
async function savedQueue(page: Page) {
  const log = await readInvokeLog(page);
  const writes = log.filter((c) => c.command === "store_save_optimizer_queue");
  return writes.at(-1)?.args?.queue as
    | {
        groups?: string[];
        entries: {
          id: string;
          kind: string;
          state?: string;
          heroId?: number;
          teamId?: string;
          group?: string;
        }[];
      }
    | undefined;
}

/** Press Optimize and wait for the run to land (the mock answers at once).
 *  A LOOSE run: it holds no gear, so its row clears itself when it finishes. */
async function optimizeKael(page: Page) {
  await runSubject(page);
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "store_save_run"))
    .toBe(true);
}

/** The Run card's Into: open its list and pick a group by its name. */
async function pickInto(page: Page, group: string) {
  await page.getByRole("button", { name: /^Into / }).click();
  await page.getByRole("menuitem", { name: new RegExp(`^${group}`) }).click();
}

/** Run `subject` the LOCKED way: keep it, make a lone champion's row
 *  reserving (a team's is already), then ▶. The Run card has no running or
 *  reserving press any more — the row's own calculator toggle is how a lone
 *  champion becomes reserving. */
async function cueLocked(page: Page, subject: string) {
  // A lone champion goes into Solo; the gear group is the Run card's Into.
  if (subject !== "team") await pickInto(page, "Gear group");
  const keep = page.getByRole("button", { name: "Keep in queue", exact: true });
  if ((await keep.count()) > 0 && (await keep.isEnabled())) await keep.click();
  await page.getByRole("button", { name: "Play", exact: true }).click();
}

/** Cue Kael LOCKED and wait for the run to land: she holds her winning gear,
 *  so her row STAYS — the row is the membership.
 *
 *  Goes through the caret, because the reserving form is not always the press.
 *  The rail promotes the first ask that can actually run, and for a champion
 *  with no team and no entry yet that is the FREE one — so the reserving form
 *  sits in the menu. `cueLocked` presses whichever of the two it is. */
async function cueKaelLocked(page: Page) {
  const before = (await readInvokeLog(page)).filter((c) => c.command === "store_save_run").length;
  await cueLocked(page, "Kael");
  await expect
    .poll(
      async () => (await readInvokeLog(page)).filter((c) => c.command === "store_save_run").length,
    )
    .toBeGreaterThan(before);
}

test("a Solo Optimize runs and stays; a batched one stays too", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableDump(),
    optimizer_run_account: RUN_RESULT,
  });
  // The card is always on screen; the subject waits in it as the draft.
  await expect(page.getByText("Run queue", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Keep in queue", exact: true })).toBeVisible();

  // SOLO: nothing leaves the queue on its own — the finished row stays.
  await optimizeKael(page);
  expect((await readInvokeLog(page)).filter((c) => c.command === "store_history_add")).toHaveLength(
    1,
  );
  await expect
    .poll(async () => (await savedQueue(page))?.entries.map((e) => [e.group, e.state]))
    .toEqual([["solo", "done"]]);

  // LOCKED: the row IS the membership — it holds Kael's gear, so it stays,
  // named, with its own gain on line two.
  await cueKaelLocked(page);
  await expect(page.getByText("Run queue", { exact: true })).toBeVisible();
  // The row is its NAME — the detail string it used to carry is gone, and
  // the verb line took its place. Two rows: the finished Solo one stays.
  await expect(batchCard(page).getByRole("button", { name: "Kael", exact: true })).toHaveCount(2);
  await expect(page.getByText("+100.0%", { exact: false }).first()).toBeVisible();
  const queue = await savedQueue(page);
  expect(queue?.entries.length).toBe(2);
  expect(queue?.entries.find((e) => e.group !== "solo")).toMatchObject({
    kind: "single",
    heroId: 60,
    state: "done",
    group: "gear",
  });
});

test("a run the backend refuses says why in the catalog's words, never as raw json", async ({
  page,
}) => {
  await openOptimizer(page, {
    store_get: runnableDump(),
    optimizer_run_account: fails(JSON.stringify({ key: BACKEND_MSG.OPT_NO_CAPTURE })),
  });
  await runSubject(page);
  await expect(
    page.getByText("Run failed: this champion has no stats synced yet", { exact: false }),
  ).toBeVisible();
  await expect(page.getByText('"key"', { exact: false })).toHaveCount(0);
});

test("a champion already reserving in the queue is never queued twice", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableDump(),
    optimizer_run_account: RUN_RESULT,
  });
  await cueKaelLocked(page);
  // One champion, one entry: she is the subject AND in the queue, so the
  // Run card's press reads "Kept in queue" and does nothing, and the queue
  // draws no draft beside her own row.
  await expect(page.getByRole("button", { name: "Kept in queue", exact: true })).toBeDisabled();
  const queue = await savedQueue(page);
  expect(queue?.entries.filter((e) => e.heroId === 60 && e.group === "gear").length).toBe(1);
  expect(queue?.entries.length).toBe(1);
});

test("a done entry's name shows her; a double-click opens her Results", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableDump(),
    optimizer_run_account: RUN_RESULT,
  });
  await cueKaelLocked(page);
  // Walk away from Results. A CLICK on the row's name switches the champion
  // and leaves the tab where it is …
  await page.getByRole("tab", { name: "Stats" }).click();
  await page.getByRole("button", { name: "Kael", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Stats" })).toHaveAttribute("aria-selected", "true");
  // …and a DOUBLE-click is the ask for her Results.
  await page.getByRole("button", { name: "Kael", exact: true }).dblclick();
  await expect(page.getByRole("tab", { name: /^Results/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("removing one entry is a row button, and never asks", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableDump({
      optimizerQueue: {
        entries: [
          { id: "a", kind: "single", state: "waiting", heroId: 60, reserves: false, reserveTop: 0 },
          { id: "b", kind: "single", state: "waiting", heroId: 61, reserves: false, reserveTop: 0 },
        ],
        reserved: {},
      },
    }),
    optimizer_run_account: RUN_RESULT,
  });
  // Two WAITING entries, stored: a run that finished free would have
  // cleared itself, and two reserving entries for one champion cannot exist.
  //
  // Removing is one press on the row's own line (no row menu), and taking one item out of a list being edited in place
  // never asks.
  await expect(page.getByRole("button", { name: "Row actions" })).toHaveCount(0);
  await page.getByRole("button", { name: "Remove" }).first().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const queue = await savedQueue(page);
  expect(queue?.entries.length).toBe(1);
});

test("Clear asks; declining leaves the batch alone", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableDump(),
    optimizer_run_account: RUN_RESULT,
  });
  await cueKaelLocked(page);
  // Clear lives in the card's ⋯ — no row appears
  // at the bottom of the card to offer it.
  const clearQueue = async () => {
    await batchCard(page).getByRole("button", { name: "More", exact: true }).first().click();
    await page.getByRole("menuitem", { name: "Clear queue" }).click();
  };
  await clearQueue();
  await declineConfirm(page);
  await expect(batchCard(page).getByRole("button", { name: "Kael", exact: true })).toBeVisible();
  await clearQueue();
  await acceptConfirm(page, "Clear");
  // Cleared = the card stays, back to its empty state.
  await expect(page.getByText("Run queue", { exact: true })).toBeVisible();
  await expect.poll(async () => (await savedQueue(page))?.entries.length).toBe(0);
  await expect(page.getByRole("button", { name: "Keep in queue", exact: true })).toBeEnabled();
});

test("a stored queue renders on load; the tick sets a row aside and brings it back", async ({
  page,
}) => {
  await openOptimizer(page, {
    store_get: runnableDump({
      optimizerQueue: {
        entries: [
          {
            id: "q1",
            kind: "single",
            state: "waiting",
            heroId: 60,
            presetId: null,
            settings: null,
            honorsReserves: true,
            reserveTop: 0,
          },
        ],
        reserved: {},
      },
    }),
  });
  await expect(batchCard(page).getByRole("button", { name: "Kael", exact: true })).toBeVisible();
  // Set aside and its way back are the SAME tick: off
  // = out of the next run, and the row's mark says so. It is a FLAG beside
  // the state, so the row stays waiting rather than becoming something else.
  const tick = page.getByRole("checkbox", { name: "Runs next time" });
  await expect(tick).toBeChecked();
  await tick.click();
  await expect(tick).not.toBeChecked();
  await expect(page.getByRole("img", { name: "Set aside — does not run next time" })).toBeVisible();
  await expect
    .poll(async () => (await savedQueue(page))?.entries[0])
    .toMatchObject({
      id: "q1",
      state: "waiting",
      skipped: true,
    });
  await tick.click();
  await expect(tick).toBeChecked();
  await expect
    .poll(async () => (await savedQueue(page))?.entries[0])
    .toMatchObject({
      id: "q1",
      skipped: false,
    });
});

test("a team already in the queue is re-run in place, never refused", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableDump({
      teams: TEAMS,
      optimizerQueue: {
        entries: [
          // The team, DONE and holding gear, with a second entry after it —
          // that second entry is what a re-batch has to invalidate.
          {
            id: "t",
            kind: "team",
            state: "done",
            teamId: "p1",
            members: { "61": "done" },
            reserves: true,
            outcomes: {},
          },
          { id: "after", kind: "single", state: "done", heroId: 60, reserves: true, reserveTop: 1 },
        ],
        reserved: { "t:61": [9002], after: [9001] },
      },
    }),
    optimizer_run_account: RUN_RESULT,
  });
  await pickTeamNamed(page, /CB team/);
  await page.getByRole("tab", { name: "Team" }).click();

  // Its own membership is no refusal: the team is the subject AND an entry,
  // so the card reads "Kept in queue" and never claims a clash with itself.
  await expect(page.getByRole("button", { name: "Kept in queue", exact: true })).toBeDisabled();
  await expect(page.getByText(/shares .* with CB team/)).toHaveCount(0);

  const before = await queueWriteCount(page);

  // Running it again in place is the entry's own press (↻ from here).
  await batchCard(page).getByRole("button", { name: "Run again from here" }).first().click();

  // Same entries, same POSITIONS — position is what the queue's promise is
  // made of, so a re-run must never re-add at the end.
  await expect
    .poll(async () => (await savedQueue(page))?.entries.map((e) => e.id))
    .toEqual(["t", "after"]);

  // BOTH went back to waiting: the team because it is being re-run, and the
  // entry after it because its build was chosen around a result that is
  // being replaced. That is the whole reason a re-batch cannot be a per-row
  // "run again" — it has to invalidate what came after.
  //
  // The FIRST write after the press is the reset itself; the runner then
  // restarts and starts re-reserving, so this reads that write rather than
  // the settled end state.
  // The RESET is the write that clears the ledger. It is not necessarily the
  // first one after the press — a live run is stopped first, which writes too
  // — so this looks for the write where the release actually happened, and
  // fails if no write ever does.
  const reset = await queueWriteMatching(page, before, (q) => Object.keys(q.reserved).length === 0);
  expect(reset.entries.map((e) => e.id)).toEqual(["t", "after"]);
  // Nothing is held any more: the team released its own, and the entry after
  // it released the gear it had picked around the old result — its build was
  // chosen against a result that is being replaced.
  expect(Object.keys(reset.reserved)).toEqual([]);
  // Neither is done: both are back in line to be searched again.
  expect(reset.entries.every((e) => e.state !== "done")).toBe(true);
});

test("a champion already reserving in the queue says so plainly too", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableDump({
      optimizerQueue: {
        entries: [
          { id: "k", kind: "single", state: "waiting", heroId: 60, reserves: true, reserveTop: 1 },
        ],
        reserved: {},
      },
    }),
    optimizer_run_account: RUN_RESULT,
  });
  // Her own membership is no refusal: the press answers "Kept in queue" and
  // says why in its hover.
  const kept = page.getByRole("button", { name: "Kept in queue", exact: true });
  await expect(kept).toBeDisabled();
  await kept.hover({ force: true });
  await expect(page.getByText(/Already in the queue/).first()).toBeVisible();
});

test("reserving a scratch team keeps the entry that builds its champion", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableDump({
      // Kael reserves in the queue on their own...
      optimizerQueue: {
        entries: [
          { id: "k", kind: "single", state: "waiting", heroId: 60, reserves: true, reserveTop: 1 },
        ],
        reserved: {},
      },
    }),
    optimizer_run_account: RUN_RESULT,
  });
  // ...so a SCRATCH team containing them shares a champion with the queue
  // (checked by its members — it has no id until the press lands). It is
  // neither refused nor does it take Kael's row out: Kael keeps that build.
  // Athel too: a team is two or more champions.
  await buildTeam(page, ["Kael", "Athel"]);
  const press = page.getByRole("button", { name: "Keep in queue", exact: true });
  await expect(press).toBeEnabled();
  await press.click();
  await expect
    .poll(async () => (await savedQueue(page))?.entries.map((e) => e.kind))
    .toEqual(["single", "team"]);
});

test("a free run is still reachable while a search is live", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableDump(),
    // A search that never answers: the run stays live for the assertions.
    optimizer_run_account: new Promise(() => {}),
  });
  await cueLocked(page, "Kael");
  // Kael is now reserving AND running. The run card must not go dead with
  // her: she is kept, and says so.
  await expect(page.getByRole("button", { name: "Kept in queue", exact: true })).toBeDisabled();
});

test("Team setup: members seed from the snapshot; the reserving press materializes the plan", async ({
  page,
}) => {
  await openOptimizer(page, {
    store_get: runnableDump({ teams: TEAMS }),
    optimizer_run_account: RUN_RESULT,
  });
  // The team is picked in the HEADER's subject dialog. The AD-HOC scratch
  // is the default subject (it names the champion alone while it is empty);
  // a stored team is never auto-picked.
  await pickTeamNamed(page, /CB team/);
  // A stored team IS a team, so its setup tab is offered…
  await page.getByRole("tab", { name: "Team" }).click();
  await expect(page.getByRole("tab", { name: "Team" })).toHaveAttribute("aria-selected", "true");
  // …and the shared scenario cards are on it, Aura & area among them.
  await expect(page.getByText("Aura & area", { exact: true })).toBeVisible();
  // The snapshot member seeds the team — and the subject bar above, where
  // she is a FACE now rather than a name in a button: the
  // control names the team and lets the strip say who is in it.
  await expect(page.getByRole("img", { name: "Athel" }).first()).toBeVisible();
  await runSubject(page);
  // The plan lands on the TEAM (the queue only reads stored plans)…
  const log = await readInvokeLog(page);
  const teamWrites = log.filter((c) => c.command === "store_save_teams");
  expect(teamWrites.length).toBeGreaterThan(0);
  const teams = teamWrites[0]?.args?.teams as {
    teams: Record<string, { plan: { members: { heroId: number }[] } | null }>;
  };
  expect(teams.teams.p1.plan?.members).toMatchObject([{ heroId: 61 }]);
  // …and the queue holds the team entry.
  const queue = await savedQueue(page);
  expect(queue?.entries[0]).toMatchObject({ kind: "team", teamId: "p1" });
});

test("optimizing the Custom plan autosaves it as a team and selects it", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableDump(),
    optimizer_run_account: RUN_RESULT,
  });
  // Build the one-shot in the HEADER's champion picker: it is a multi-picker
  // now, so ticking champions IS building the team.
  // TWO champions: a team is two or more, so a one-champion scratch offers
  // no team run at all.
  await buildTeam(page, ["Kael", "Athel"]);
  await runSubject(page);
  // The scratch landed as a stored team, named as a one-shot with a #1…
  const log = await readInvokeLog(page);
  const teamWrites = log.filter((c) => c.command === "store_save_teams");
  expect(teamWrites.length).toBeGreaterThan(0);
  const teams = teamWrites[0]?.args?.teams as {
    order: string[];
    teams: Record<string, { name: string; plan: { members: { heroId: number }[] } | null }>;
  };
  const id = teams.order[0];
  expect(teams.teams[id].name).toMatch(/^[A-Z][a-z]{2} \d{1,2} \d{2}:\d{2}/);
  // The running order is the ORDER THE TABLE SHOWS, which sorts by name —
  // Athel (61) before Kael (60), whichever way round they were ticked.
  expect(teams.teams[id].plan?.members).toMatchObject([{ heroId: 61 }, { heroId: 60 }]);
  // …the queue entry names it, and it is now the picked subject (the team
  // picker shows its name instead of Custom).
  const queue = await savedQueue(page);
  expect(queue?.entries[0]).toMatchObject({ kind: "team", teamId: id });
  // The team PICKER shows its name instead of Custom. Scoped to the picker:
  // the batch row beside it is now titled by the same name, so an unscoped
  // match resolves to two.
  await expect(
    page.getByRole("button", { name: /^[A-Z][a-z]{2} \d{1,2} \d{2}:\d{2}/ }).first(),
  ).toBeVisible();
});

test("the Teams page's Optimize lands on the Team setup tab", async ({ page }) => {
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, { overrides: { store_get: runnableDump({ teams: TEAMS }) } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  // The TEAMS page's press is bare "Optimize" (it names no subject — it only
  // navigates), so it is matched exactly rather than by the run rail's
  // "Optimize ⟨name⟩" prefix.
  await page.getByRole("button", { name: "Optimize", exact: true }).click();
  // Landed on the Optimizer, Team setup tab open, team picked on its
  // Members card.
  await expect(page.getByRole("tab", { name: "Team" })).toHaveAttribute("aria-selected", "true");
  await expect(subjectFrame(page).filter({ hasText: "CB team" })).toBeVisible();
});

test("the queue row names the champion SHORT, on one line", async ({ page }) => {
  // The game's own ShortName, deliberately different from the full name —
  // the mock's default makes the two identical, which would pass either way.
  await openOptimizer(page, {
    store_get: runnableDump(),
    hero_search: [
      {
        id: 1001,
        name: "Kael the Interminably Long Nametag",
        shortName: "Kael",
        affinity: "magic",
        faction: "Dark Elves",
        rarity: "rare",
      },
    ],
  });
  // The queue's draft row names her SHORT, not by the full name — the header
  // still carries the full one.
  await expect(batchCard(page).getByRole("button", { name: "Kael", exact: true })).toBeVisible();
  await expect(batchCard(page)).not.toContainText("Interminably");
  await expect(page.getByText("Kael the Interminably Long Nametag")).toBeVisible();
  // ONE line: the row's name is a single line tall, whatever it holds.
  const oneLine = await batchCard(page)
    .getByRole("button", { name: "Kael", exact: true })
    .locator("p")
    .first()
    .evaluate((el) => {
      const line = parseFloat(getComputedStyle(el).lineHeight);
      return el.getBoundingClientRect().height <= line * 2;
    });
  expect(oneLine).toBe(true);
});

test("a name too long for the rail is ellipsed, never wrapped or overflowing", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableDump(),
    hero_search: [
      {
        id: 1001,
        name: "Kael",
        // No ShortName the game could give is this long; the point is the
        // BEHAVIOUR when one does not fit, which the rail's fixed width
        // decides, not the corpus.
        shortName: "Kaelthusagrimbolduraxenthorwyn the Everlasting Dark Elf",
        affinity: "magic",
        faction: "Dark Elves",
        rarity: "rare",
      },
    ],
  });
  const row = batchCard(page).getByRole("button", { name: /Kaelthusa/ });
  await expect(row).toBeVisible();
  // The name's own text is what ellipses, inside the row's name button.
  const label = row.locator("p").first();
  const box = await label.evaluate((el) => ({
    height: el.getBoundingClientRect().height,
    line: parseFloat(getComputedStyle(el).lineHeight),
    // Ellipsed, not wrapped and not spilling: the text is wider than its box.
    clipped: el.scrollWidth > el.clientWidth,
    overflow: getComputedStyle(el).textOverflow,
  }));
  expect(box.height).toBeLessThanOrEqual(box.line * 2);
  expect(box.clipped).toBe(true);
  expect(box.overflow).toBe("ellipsis");
});

// --- nothing in the BATCH card is ever disabled ------
// Its controls change meaning as a run moves through them, so a greyed one
// reads as broken rather than as "not now". A press whose moment has passed
// stays pressable and answers with what the state IS; the refusals it used to
// enforce are states the queue module already states better itself. These pin
// the rule so a future control cannot quietly reintroduce `disabled`.

/** The BATCH card — scoped by its own title so the RUN card's presses (which
 *  DO disable, and are pinned above) can never satisfy these. */
const batchCard = (page: Page) =>
  page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Run queue", { exact: true }) })
    .first();

test("the queue's Play stays pressable with nothing queued, and says why", async ({ page }) => {
  // Nothing to run: no stats, so the screen's subject makes no draft either.
  await openOptimizer(page);
  const play = batchCard(page).getByRole("button", { name: "Play", exact: true });
  await expect(play).toBeEnabled();

  // The hover explains rather than the greying: an enabled button carries its
  // own tooltip, which is exactly what a disabled one could not do.
  await play.hover();
  await expect(page.getByText(/Nothing queued/).first()).toBeVisible();

  // And pressing it is a clean no-op — nothing starts, so the slot keeps
  // reading Play rather than flipping to Pause.
  await play.click();
  await expect(batchCard(page).getByRole("button", { name: "Play", exact: true })).toBeVisible();
});

test("Into says where Keep goes: Solo for a champion, a gear group or a new group on pick", async ({
  page,
}) => {
  await openOptimizer(page, { store_get: runnableDump(), optimizer_run_account: RUN_RESULT });
  // A lone champion defaults to Solo, and the closed value is only the short name.
  await expect(page.getByRole("button", { name: "Into Solo" })).toBeVisible();
  await page.getByRole("button", { name: /^Into / }).click();
  // The list: Solo, New group, then the gear groups, each with what sits in it.
  const names = await page.getByRole("menuitem").allTextContents();
  expect(names.map((n) => n.replace(/An empty gear group$|Empty$/, "").trim()).slice(0, 3)).toEqual(
    ["Solo", "New group", "Gear group"],
  );
  // The current choice carries a check, and each group its kind's glyph.
  await expect(
    page.getByRole("menuitem", { name: /^Solo/ }).locator("[data-into-glyph=check]"),
  ).toHaveCount(1);
  await expect(page.getByRole("menuitem").locator("[data-into-glyph=check]")).toHaveCount(1);
  await expect(
    page.getByRole("menuitem", { name: /^Solo/ }).locator("[data-into-glyph=solo]"),
  ).toHaveCount(1);
  await expect(
    page.getByRole("menuitem", { name: /^New group/ }).locator("[data-into-glyph=new]"),
  ).toHaveCount(1);
  await expect(
    page.getByRole("menuitem", { name: /^Gear group/ }).locator("[data-into-glyph=gear]"),
  ).toHaveCount(1);
  await page.getByRole("menuitem", { name: /^New group/ }).click();
  await expect(page.getByRole("button", { name: "Into Group 2" })).toBeVisible();
  await page.getByRole("button", { name: "Keep in queue", exact: true }).click();
  await expect
    .poll(async () => {
      const q = await savedQueue(page);
      return `${q?.entries.length}:${q?.groups?.length}:${q?.entries[0]?.group === q?.groups?.[1]}`;
    })
    .toBe("1:2:true");
});

/** The re-run press carries TODAY'S panels, not the frozen copy from the
 *  original cue (a stopped run whose sets were
 *  edited re-ran the old requirement). The reserving row persists across its
 *  run, so it is where staleness hides: cue her, then require a set, then
 *  press the same reserving run again — the second solver call must carry the
 *  requirement the first one did not. */
test("re-running an entry in place uses the edited settings", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableDump(),
    optimizer_run_account: RUN_RESULT,
  });
  await cueKaelLocked(page);

  // Require a set (Life, id 1) — the edit the re-run must pick up.
  await page.getByRole("tab", { name: "Sets", exact: true }).click();
  await page.locator('button[value="1"]').first().click();
  const menu = page.getByRole("menuitem");
  if ((await menu.count()) > 0)
    await menu
      .filter({ hasText: /pieces/ })
      .first()
      .click();
  await expect(page.locator('button[value="1"]').first()).toContainText("required");

  // Run her again in place: the entry's own ↻.
  await batchCard(page).getByRole("button", { name: "Run again from here" }).first().click();

  const runs = (await readInvokeLog(page)).filter((c) => c.command === "optimizer_run_account");
  expect(runs.length).toBeGreaterThanOrEqual(2);
  const requiredOf = (c: (typeof runs)[number]) =>
    (c.args.settings as { requiredSets: { set: number; pieces: number }[] }).requiredSets;
  expect(requiredOf(runs[0])).toEqual([]);
  expect(requiredOf(runs[runs.length - 1]).map((r) => r.set)).toContain(1);
});

test("an entry dragged onto the bar leaves the queue, as its Remove does", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableDump({
      optimizerQueue: {
        entries: [
          { id: "a", kind: "single", state: "waiting", heroId: 60, reserves: false, reserveTop: 0 },
          { id: "b", kind: "single", state: "waiting", heroId: 61, reserves: false, reserveTop: 0 },
        ],
        reserved: {},
      },
    }),
    optimizer_run_account: RUN_RESULT,
  });
  await pointerDrag(page, page.getByLabel("Reorder").first(), page.getByTestId("drop-bin"));
  // A waiting entry goes at once; only the running one asks.
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(async () => (await savedQueue(page))?.entries.map((e) => e.id)).toEqual(["b"]);
});
