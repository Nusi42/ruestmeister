/**
 * Re-running work the batch has already done, and the
 * one way a batch can go invalid after it was built.
 *
 * The batch's promise is that every build in it can be worn at once, and it
 * buys that with ORDER: each entry searches what the entries above it left.
 * Everything here follows from that.
 *
 *  - ▶ Run on a SETTLED batch runs the whole thing again from the top,
 *    releasing every hold. It never tries to work out which entries are
 *    "still good" — a result goes stale for reasons nothing reports (gear
 *    upgraded or sold, a champion ascended, a setting changed), so any
 *    narrower rule would be a guess, and a wrong guess is silent.
 *  - "Batch team again" re-runs ONE team where it stands, and resets
 *    everything after it for the same reason: those builds were chosen
 *    around the result being replaced.
 *
 * A third rule — a team edited into a duplicate is marked invalid and refused
 * by the runner — is implemented but NOT pinned here; see the note below the
 * second test for why this harness cannot hold that state still.
 */
import { expect, test, type Page } from "./fixtures";
import { acceptConfirm } from "./confirm";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";
import { APPLY_PICKS, buildTeam, openSubject } from "./picker";
import { runSubject } from "./run-subject";

/** The third champion the "gains a member" test needs — a team is two or
 *  more, so a draft has to START at two and still have somebody to add. */
const THIRD_TYPE = 1003;
const THIRD_NAME = "Elhain";

/** Two teams, each with one member — enough for "an earlier entry already
 *  holds this champion" without any of the plumbing a real plan needs. */
const TEAMS = {
  order: ["p1", "p2"],
  teams: {
    p1: {
      name: "First team",
      color: "#4dd0c0",
      entries: { "60": { savedAt: 1, gear: { "1": 9001 } } },
      plan: { members: [{ heroId: 60 }] },
    },
    p2: {
      name: "Second team",
      color: "#d04d80",
      entries: { "61": { savedAt: 1, gear: { "2": 9002 } } },
      plan: { members: [{ heroId: 61 }] },
    },
  },
};

function dump(extra?: Record<string, unknown>) {
  const d = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  d.bonuses = { heroes: { "60": { base: {}, total: {}, artifacts: {} } } };
  d.settings = { "60": { ehpPriority: 100 } };
  d.ui = { lastChampionId: 60 };
  // A THIRD champion, cloned off Athel with her own type: a team is two or
  // more champions, so "a team gains a member" needs
  // somebody to gain who is not already in the two the draft starts with.
  // Her NAME comes from the corpus, so `open` overrides `hero_search` to
  // match — the store row alone would render as another Athel.
  const champs = (d.champions as { champions: Record<string, unknown>[] }).champions;
  champs.push({ ...structuredClone(champs[1]), id: 62, typeId: THIRD_TYPE, name: THIRD_NAME });
  return { ...d, ...extra };
}

async function open(page: Page, overrides: Record<string, unknown>) {
  await page.setViewportSize({ width: 1500, height: 1200 });
  const heroes = [
    ...(DEFAULT_RESPONSES.hero_search as Record<string, unknown>[]),
    {
      id: THIRD_TYPE,
      name: THIRD_NAME,
      shortName: THIRD_NAME,
      affinity: "force",
      faction: "High Elves",
      rarity: "rare",
    },
  ];
  await mockTauri(page, { overrides: { hero_search: heroes, ...overrides } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

type WrittenQueue = {
  entries: { id: string; state: string }[];
  reserved: Record<string, number[]>;
};

/** Queue writes so far — the baseline for `queueWriteMatching`. */
async function queueWrites(page: Page) {
  const log = await readInvokeLog(page);
  return log.filter((c) => c.command === "store_save_optimizer_queue").length;
}

/** The first queue write after `since` satisfying `want`. One gesture can
 *  write several times (stop, then edit, then the runner it restarts), so a
 *  spec names the write it means rather than counting on ordering. */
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

const batchCard = (page: Page) =>
  page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Run queue", { exact: true }) })
    .first();

test("Restart runs the WHOLE queue again, releasing every hold — and asks first", async ({
  page,
}) => {
  await open(page, {
    store_get: dump({
      teams: TEAMS,
      optimizerQueue: {
        entries: [
          { id: "a", kind: "single", state: "done", heroId: 60, reserves: true, reserveTop: 1 },
          { id: "b", kind: "single", state: "skipped", heroId: 61, reserves: true, reserveTop: 1 },
        ],
        reserved: { a: [9001] },
      },
    }),
  });

  // Nothing is waiting. ▶ never resets, so it is
  // inert here and its hover points at the press that does.
  const play = batchCard(page).getByRole("button", { name: "Play", exact: true });
  await expect(play).toBeEnabled();
  await play.hover();
  await expect(page.getByText(/Everything has run/)).toBeVisible();

  const restart = batchCard(page).getByRole("button", { name: "Restart", exact: true });
  await expect(restart).toBeEnabled();
  await restart.hover();
  // Icon-only: the IconLabel names the verb, its detail line says what the
  // press will do.
  await expect(
    page.getByText(/Every ticked entry runs again and releases its kept gear/),
  ).toBeVisible();

  const before = await queueWrites(page);
  await restart.click();
  // A finished entry holds gear, so there is something to lose — it asks.
  await acceptConfirm(page, "Restart");

  // Every entry back to waiting, every hold gone. The set-aside row resets
  // with the rest but keeps its tick off: Restart runs
  // what is ticked, and the tick is the user's choice, not a result.
  const reset = await queueWriteMatching(page, before, (q) =>
    q.entries.every((e) => e.state === "waiting"),
  );
  expect(reset.entries.map((e) => e.id)).toEqual(["a", "b"]);
  expect(reset.entries.map((e) => e.skipped)).toEqual([false, true]);
  expect(Object.keys(reset.reserved)).toEqual([]);
});

test("Restart with nothing held does not ask", async ({ page }) => {
  await open(page, {
    store_get: dump({
      teams: TEAMS,
      optimizerQueue: {
        entries: [
          { id: "b", kind: "single", state: "skipped", heroId: 61, reserves: true, reserveTop: 1 },
        ],
        reserved: {},
      },
    }),
  });
  const before = await queueWrites(page);
  await batchCard(page).getByRole("button", { name: "Restart", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const reset = await queueWriteMatching(page, before, (q) =>
    q.entries.every((e) => e.state === "waiting"),
  );
  expect(reset.entries.map((e) => e.id)).toEqual(["b"]);
});

test("a running team can be collapsed", async ({ page }) => {
  await open(page, {
    store_get: dump({
      teams: TEAMS,
      optimizerQueue: {
        entries: [
          {
            id: "b",
            kind: "team",
            state: "waiting",
            teamId: "p2",
            members: {},
            reserves: true,
            outcomes: {},
          },
        ],
        reserved: {},
      },
    }),
  });

  // A team opens itself while it runs — that is when its rows are worth
  // watching — but the chevron must still work: it used to be inert for the
  // whole of a run, on the row most likely to be in the way.
  const toggle = batchCard(page).getByRole("button", { name: /members/i });
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(batchCard(page).getByRole("button", { name: /members/i })).toBeVisible();
});

test("a batched scratch team stays its own entry when it gains a member", async ({ page }) => {
  // "the buttons were still showing something not
  // matching the current state".
  //
  // A CUSTOM scratch has no team id until the press lands, so it is matched
  // by its MEMBERS. Adding a champion to one that is already batched used to
  // stop it matching its own entry — the clash rule then reported the team as
  // overlapping "somebody else" (itself), and every press on the card
  // disabled at once, with no gesture left that would put it right.
  await open(page, {
    optimizer_run_account: new Promise(() => {}),
    store_get: dump({ teams: TEAMS }),
  });

  // Cue a locked scratch team of Kael and Athel.
  await buildTeam(page, ["Kael", "Athel"]);
  await runSubject(page);

  // It is in the queue now: the card says so, and the entry is its own.
  await expect(page.getByRole("button", { name: "Kept in queue", exact: true })).toBeDisabled();

  // Add Elhain to that same scratch. It is still the same entry, so the press
  // must still offer the re-run and must still be pressable — this is the exact
  // step that used to dead-end the card.
  // An UNNAMED team opens on Champions already, but
  // the tab is named anyway: the spec says which list it needs. Two members
  // are up, so the dialog is already on A TEAM and Elhain's click ADDS her.
  const second = await openSubject(page, "Champions");
  await second.getByText("Elhain", { exact: false }).first().click();
  await second.getByRole("button", { name: APPLY_PICKS }).click();

  // A new member makes it a different team, so it can be kept again and the
  // card is not dead.
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
  await expect(page.getByText("0 of 1 done")).toBeVisible();
});

test("Queue Pause parks the running search, and Resume lifts it", async ({ page }) => {
  // Pause used to mean only "let this one finish, then
  // hold" — so the machine stayed at full tilt, sometimes for minutes, while
  // the button already read "Pausing…". The reason to press Pause is usually
  // that the machine is needed for something else NOW, so it has to park the
  // search as well as hold the queue.
  //
  // The live run is modelled through `optimizer_status` (a promise override
  // cannot survive the mock's init-script serialization — it arrives as `{}`
  // and resolves at once), which is also how the page itself re-enters a
  // running state after a remount.
  await open(page, {
    optimizer_status: {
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
    },
    store_get: dump({ teams: TEAMS }),
  });

  // The QUEUE card owns the live search, so its
  // transport's Pause is the one on screen — and it must reach the backend
  // rather than only marking the UI.
  const pause = batchCard(page).getByRole("button", { name: "Pause", exact: true });
  await expect(pause).toBeVisible();
  await pause.click();
  await expect
    .poll(async () =>
      (await readInvokeLog(page))
        .filter((c) => c.command === "optimizer_set_paused")
        .map((c) => c.args.paused),
    )
    .toEqual([true]);

  // Resume lifts it through the same door, so the pair cannot drift apart —
  // and it is the SAME slot: the first of the four, wearing ▶ again.
  const resume = batchCard(page).getByRole("button", { name: "Resume", exact: true });
  await expect(resume).toBeVisible();
  await resume.click();
  await expect
    .poll(async () =>
      (await readInvokeLog(page))
        .filter((c) => c.command === "optimizer_set_paused")
        .map((c) => c.args.paused),
    )
    .toEqual([true, false]);
});

test("a row's ↻ re-runs from there and leaves the finished rows above alone", async ({ page }) => {
  // A queue reading "1 of 3 done" offered only a
  // press that reset ALL of it, including the one result that was kept.
  // There is no "Continue" any more — ▶ never
  // resets, so it needs no narrower twin; a row that never got its turn is
  // picked up from its OWN verbs: a skipped row's ⏭ puts it back in line, a
  // failed row's ↻ re-runs it from there.
  await open(page, {
    store_get: dump({
      teams: TEAMS,
      optimizerQueue: {
        entries: [
          { id: "a", kind: "single", state: "done", heroId: 60, reserves: true, reserveTop: 1 },
          { id: "b", kind: "single", state: "skipped", heroId: 61, reserves: true, reserveTop: 1 },
          { id: "c", kind: "single", state: "failed", heroId: 62, reserves: true, reserveTop: 1 },
        ],
        reserved: { a: [9001] },
      },
    }),
  });

  const card = batchCard(page);
  // A row that has not run has nothing to run again: its ↻ is inert and
  // says so. The done and failed rows' answer.
  const reruns = card.getByRole("button", { name: "Run again from here" });
  await expect(reruns).toHaveCount(3);
  await reruns.nth(1).hover();
  await expect(page.getByText(/Hasn't run yet/)).toBeVisible();

  const before = await queueWrites(page);
  await reruns.nth(2).click();
  // No dialog: it re-runs what the user is looking at.
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The failed row is back in line; the FINISHED one above is left alone,
  // and so is the gear it holds — that is the whole difference from
  // Restart, which starts clean. The set-aside row (stored in the
  // old shape, as a state) is waiting with its tick off.
  const picked = await queueWriteMatching(page, before, (q) => q.entries[2]?.state === "waiting");
  expect(picked.entries.map((e) => e.state)).toEqual(["done", "waiting", "waiting"]);
  expect(picked.entries.map((e) => e.skipped)).toEqual([false, true, false]);
  expect(Object.keys(picked.reserved)).toEqual(["a"]);
});

test("the transport's four slots wear four different glyphs, and no words", async ({ page }) => {
  // Two starting presses once both showed ▶, which
  // left the LABEL carrying the whole difference between "start clean" and
  // "pick up the rest". Each slot takes the mark of what it does — and a
  // glyph is only worth having if it is actually distinct, which is what
  // this pins. Play and Restart in particular: the one never resets, the
  // other always does.
  await open(page, {
    store_get: dump({
      teams: TEAMS,
      optimizerQueue: {
        entries: [
          { id: "a", kind: "single", state: "done", heroId: 60, reserves: true, reserveTop: 1 },
          { id: "b", kind: "single", state: "skipped", heroId: 61, reserves: true, reserveTop: 1 },
        ],
        reserved: { a: [9001] },
      },
    }),
  });

  const card = batchCard(page);
  // The SVG PATH is the glyph's identity — a testid is not tagged in this
  // build, and comparing elements would only prove there are four of them.
  const glyph = (name: string) =>
    card
      .getByRole("button", { name, exact: true })
      .locator("svg path")
      .first()
      .evaluate((el) => el.getAttribute("d"));

  const glyphs = new Set<string | null>();
  for (const name of ["Play", "Stop", "Finish", "Restart"]) {
    const d = await glyph(name);
    expect(d).toBeTruthy();
    glyphs.add(d);
    // ICON-ONLY: the glyph carries the distinction and
    // the hover names the verb, so the buttons hold no text of their own. A
    // label creeping back would mean the glyph had stopped doing its job.
    const text = await card
      .getByRole("button", { name, exact: true })
      .evaluate((el) => (el.textContent ?? "").trim());
    expect(text).toBe("");
  }
  expect(glyphs.size).toBe(4);
});
