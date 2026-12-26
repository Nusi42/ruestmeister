/**
 * RUN ONLY THIS ONE: the fine-tune after a full run.
 *
 * Everyone has a build; one champion gets another look. The press re-runs
 * her and nothing else — no other row is reset, everyone else keeps what they
 * hold (finished rows BELOW her included, exactly as if they were set aside),
 * and the queue stops when she is done rather than going on to whatever else
 * is waiting. Her own tick does not matter.
 */
import { AGENT_CALL_EVENT } from "../../src/appEvents";
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, emitTauriEvent, mockTauri, readInvokeLog, slow } from "./tauri-mock";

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
  entries: {
    id: string;
    state: string;
    skipped?: boolean;
    members?: Record<string, string>;
  }[];
  reserved: Record<string, number[]>;
  held: Record<string, number[][]>;
};

const KAEL = {
  id: "a",
  kind: "single" as const,
  state: "done",
  heroId: 60,
  presetId: null,
  settings: null,
  reserves: true,
  reserveTop: 1,
  outcome: { score: 1, base: 0.5, builds: 1, finishedMs: 1, pieces: [9001] },
  skipped: false,
};
/** Athel, done and holding, BELOW Kael — the row a "from here" re-run would
 *  reset, and a solo one must not. */
const ATHEL = { ...KAEL, id: "b", heroId: 61, outcome: { ...KAEL.outcome, pieces: [9002] } };
const ATHELS_BUILD = [9002];

/** One team of both, both members done. */
const TEAMS = {
  order: ["p1"],
  teams: {
    p1: {
      name: "CB team",
      color: "#4dd0c0",
      entries: { "60": { savedAt: 1, gear: {} }, "61": { savedAt: 1, gear: {} } },
      plan: { members: [{ heroId: 60 }, { heroId: 61 }] },
    },
  },
};
const TEAM_ENTRY = {
  id: "t",
  kind: "team" as const,
  state: "done",
  teamId: "p1",
  reserves: true,
  members: { "60": "done", "61": "done" },
  skippedMembers: [],
  skipped: false,
  outcomes: {
    "60": { score: 1, base: 0.5, builds: 1, finishedMs: 1, pieces: [9001] },
    "61": { score: 1, base: 0.5, builds: 1, finishedMs: 1, pieces: [9002] },
  },
};

function dump(queue: Record<string, unknown>) {
  const d = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  d.bonuses = { heroes: { "60": { base: {}, total: {}, artifacts: {} } } };
  d.settings = { "60": { ehpPriority: 100 }, "61": { ehpPriority: 100 } };
  d.ui = { lastChampionId: 60 };
  d.teams = TEAMS;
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

/** The kept entries only: the page's own subject waits below them as a draft
 *  (dashed), with presses of its own. */
const kept = (page: Page) => card(page).locator("[data-queue-entry]:not([data-queue-draft])");

async function savedQueue(page: Page): Promise<WrittenQueue | undefined> {
  const log = await readInvokeLog(page);
  const writes = log.filter((c) => c.command === "store_save_optimizer_queue");
  return writes[writes.length - 1]?.args?.queue as WrittenQueue | undefined;
}

const runs = async (page: Page) =>
  (await readInvokeLog(page)).filter((c) => c.command === "optimizer_run_account");

test("a single's solo re-run searches around the row below and runs nothing else", async ({
  page,
}) => {
  await open(page, {
    entries: [KAEL, ATHEL],
    reserved: { a: [9001], b: ATHELS_BUILD },
    held: { a: [[9001]], b: [ATHELS_BUILD] },
  });
  const solo = kept(page).getByRole("button", { name: "Run only this one" });
  await expect(solo).toHaveCount(2);
  await solo.first().hover();
  await expect(page.getByText(/Runs only this champion again/)).toBeVisible();
  await solo.first().click();

  // Kael's search leaves Athel's held pieces alone, although Athel is BELOW
  // her — a "from here" re-run would have reset Athel instead.
  await expect.poll(async () => (await runs(page)).length).toBe(1);
  const run = (await runs(page))[0];
  expect(run.args.championId).toBe(60);
  // The queue's hold rides its own wire field, apart from the account's own
  // exclusions (`solverSettings`), so a run's input digest can leave it out.
  const reserved = (run.args.settings as { pool: { reservedPieces: number[] } }).pool
    .reservedPieces;
  expect(reserved).toEqual(expect.arrayContaining(ATHELS_BUILD));

  // Kael is done again; Athel was never touched; nothing else ran.
  await expect
    .poll(async () => (await savedQueue(page))?.entries.map((e) => e.state))
    .toEqual(["done", "done"]);
  const after = (await savedQueue(page))!;
  expect(after.reserved.b).toEqual(ATHELS_BUILD);
  expect(after.held.b).toEqual([ATHELS_BUILD]);
  expect((await runs(page)).length).toBe(1);
});

test("a set-aside single still runs alone, and the queue stops after her", async ({ page }) => {
  // Kael is ticked OUT and Athel is WAITING below her: a Play would run Athel
  // and skip Kael. The solo press does the opposite — Kael, and only Kael.
  await open(page, {
    entries: [
      { ...KAEL, skipped: true },
      { ...ATHEL, state: "waiting", outcome: null },
    ],
    reserved: { a: [9001] },
    held: { a: [[9001]] },
  });
  await kept(page).getByRole("button", { name: "Run only this one" }).first().click();
  await expect.poll(async () => (await runs(page)).length).toBe(1);
  expect((await runs(page))[0].args.championId).toBe(60);
  await expect
    .poll(async () => (await savedQueue(page))?.entries.map((e) => e.state))
    .toEqual(["done", "waiting"]);
  // Still ticked out, and Athel never ran.
  const after = (await savedQueue(page))!;
  expect(after.entries[0].skipped).toBe(true);
  expect((await runs(page)).length).toBe(1);
});

test("a team member's solo re-run leaves her team-mates as they were", async ({ page }) => {
  await open(page, {
    entries: [TEAM_ENTRY],
    reserved: { "t:60": [9001], "t:61": ATHELS_BUILD },
    held: { "t:60": [[9001]], "t:61": [ATHELS_BUILD] },
  });
  // The member rows carry the press; Kael's is the first.
  await card(page).getByRole("button", { name: "Show members" }).click();
  const solo = kept(page).getByRole("button", { name: "Run only this one" });
  await expect(solo).toHaveCount(2);
  await solo.first().click();

  await expect.poll(async () => (await runs(page)).length).toBe(1);
  const run = (await runs(page))[0];
  expect(run.args.championId).toBe(60);
  // The queue's hold rides its own wire field, apart from the account's own
  // exclusions (`solverSettings`), so a run's input digest can leave it out.
  const reserved = (run.args.settings as { pool: { reservedPieces: number[] } }).pool
    .reservedPieces;
  expect(reserved).toEqual(expect.arrayContaining(ATHELS_BUILD));

  await expect.poll(async () => (await savedQueue(page))?.entries[0]?.members?.["60"]).toBe("done");
  const after = (await savedQueue(page))!;
  expect(after.entries[0].state).toBe("done");
  expect(after.entries[0].members?.["61"]).toBe("done");
  expect(after.reserved["t:61"]).toEqual(ATHELS_BUILD);
  expect(after.held["t:61"]).toEqual([ATHELS_BUILD]);
  expect((await runs(page)).length).toBe(1);
});

test("while the queue runs, no row can be started alone", async ({ page }) => {
  // Kael is the live search (a run that answers long after the spec is
  // done — a bare pending promise cannot cross into the page), Athel waits
  // her turn below her. The fine-tune is a press for a settled queue: on a
  // running one it would only stop the run under way, so every solo press
  // is inert and says so.
  await page.setViewportSize({ width: 1500, height: 1200 });
  await mockTauri(page, {
    overrides: {
      store_get: dump({
        entries: [
          { ...KAEL, state: "waiting", outcome: null },
          { ...ATHEL, state: "waiting", outcome: null },
        ],
        reserved: {},
        held: {},
      }),
      optimizer_run_account: slow(RUN_RESULT),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await card(page).getByRole("button", { name: "Play", exact: true }).click();
  await expect.poll(async () => (await runs(page)).length).toBe(1);

  const solo = kept(page).getByRole("button", { name: "Run only this one" });
  await solo.nth(1).hover();
  await expect(page.getByText(/The queue is running/)).toBeVisible();
  await solo.nth(1).click();
  await solo.nth(0).click();
  // Nothing happened: one search, Kael's, still the only one.
  expect((await runs(page)).length).toBe(1);
  expect((await savedQueue(page))?.entries.map((e) => e.state)).toEqual(["live", "waiting"]);
});

test("an agent runs one champion alone without the Optimizer page having been opened", async ({
  page,
}) => {
  // The run goes through the page's one run context: the tool opens the
  // page itself, so a press from the chat window or an MCP client needs no
  // visit first — and runs exactly what the rail's own press runs.
  await openForAgent(page);
  await callAgent(page, "optimizer.rerunAlone", { id: "a" });
  await expect.poll(async () => (await runs(page)).length).toBe(1);
  expect((await runs(page))[0].args.championId).toBe(60);
  await expect.poll(async () => (await agentReply(page))?.content[0]?.text).toMatch(/running/);
  expect((await agentReply(page))?.isError).toBeFalsy();
  await expect
    .poll(async () => (await savedQueue(page))?.entries.map((e) => e.state))
    .toEqual(["done", "done"]);
  expect((await runs(page)).length).toBe(1);
});

test("an agent reads the stored queue before the Optimizer page has been opened", async ({
  page,
}) => {
  await openForAgent(page);
  await callAgent(page, "optimizer.queue", {});
  await expect
    .poll(async () => (await agentReply(page))?.content[0]?.text)
    .toMatch(/^a|single|60|/m);
  expect((await agentReply(page))?.content[0]?.text).toMatch(/^b|single|61|/m);
});

/** The app on Home, Kael and Athel both done in the queue, the agent door
 *  open with writes allowed — the Optimizer page never visited. */
async function openForAgent(page: Page) {
  const base = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      store_get: dump({
        entries: [KAEL, ATHEL],
        reserved: { a: [9001], b: ATHELS_BUILD },
        held: { a: [[9001]], b: [ATHELS_BUILD] },
      }),
      optimizer_run_account: RUN_RESULT,
      get_config: {
        ...base,
        agent: {
          ...(base.agent as object),
          enabled: true,
          allow_write: true,
          token: "t".repeat(32),
        },
      },
    },
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Home" })).toBeVisible();
}

async function callAgent(page: Page, name: string, args: Record<string, unknown>) {
  await emitTauriEvent(page, AGENT_CALL_EVENT, {
    id: 1,
    method: "tools/call",
    params: { name: "ruestmeister.call", arguments: { name, args } },
    elicit: false,
  });
}

async function agentReply(page: Page) {
  return (await readInvokeLog(page)).find((c) => c.command === "agent_reply")?.args.result as
    { isError?: boolean; content: { text: string }[] } | undefined;
}

test("a member's Run again from here runs her and the members after her", async ({ page }) => {
  await open(page, {
    entries: [TEAM_ENTRY],
    reserved: { "t:60": [9001], "t:61": ATHELS_BUILD },
    held: { "t:60": [[9001]], "t:61": [ATHELS_BUILD] },
  });
  await card(page).getByRole("button", { name: "Show members" }).click();
  const from = kept(page).getByRole("button", { name: "Run again from here" });
  // The header's, then one per member: Athel's is the last.
  await expect(from).toHaveCount(3);
  await from.nth(2).click();
  await expect.poll(async () => (await runs(page)).length).toBe(1);
  expect((await runs(page))[0].args.championId).toBe(61);
  await expect.poll(async () => (await savedQueue(page))?.entries[0]?.members?.["61"]).toBe("done");
  // Kael sits above her: untouched, nothing re-run.
  const after = (await savedQueue(page))!;
  expect(after.entries[0].members?.["60"]).toBe("done");
  expect(after.reserved["t:60"]).toEqual([9001]);
  expect((await runs(page)).length).toBe(1);
});

test("pointing at a member's press marks who keeps a build and who runs again", async ({
  page,
}) => {
  await open(page, {
    entries: [TEAM_ENTRY],
    reserved: { "t:60": [9001], "t:61": ATHELS_BUILD },
    held: { "t:60": [[9001]], "t:61": [ATHELS_BUILD] },
  });
  await card(page).getByRole("button", { name: "Show members" }).click();
  const from = kept(page).getByRole("button", { name: "Run again from here" });
  await from.nth(2).hover();
  // The member above keeps her build: one padlock, in her row.
  await expect(kept(page).getByRole("img", { name: "Build kept" })).toHaveCount(1);
  await expect(kept(page).getByRole("img", { name: "Runs again" })).toHaveCount(1);
  await expect(page.getByText(/keeps? their builds?/)).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(kept(page).getByRole("img", { name: "Build kept" })).toHaveCount(0);
});

test("pointing at a rerun press moves nothing in the rail", async ({ page }) => {
  await open(page, {
    entries: [TEAM_ENTRY],
    reserved: { "t:60": [9001], "t:61": ATHELS_BUILD },
    held: { "t:60": [[9001]], "t:61": [ATHELS_BUILD] },
  });
  await card(page).getByRole("button", { name: "Show members" }).click();
  // Every button's box, to the pixel. The padlocks and arrows are drawn into
  // slots every row reserves, so no button may shift when they appear.
  const boxes = () =>
    card(page)
      .getByRole("button")
      .evaluateAll((els) =>
        els.map((el) => {
          const b = el.getBoundingClientRect();
          return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)];
        }),
      );
  // The state glyphs' boxes: a mark takes one's place in the same box.
  const marks = () =>
    card(page)
      .getByRole("img")
      .evaluateAll((els) =>
        els.map((el) => {
          const b = el.getBoundingClientRect();
          return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)];
        }),
      );
  const plate = page.getByText(/keeps? their builds?|All your gear is open to them/);
  const rest = await boxes();
  const restMarks = await marks();
  for (const name of ["Run only this one", "Run again from here"])
    for (const press of await card(page).getByRole("button", { name }).all()) {
      await press.hover();
      await expect(plate).toBeVisible();
      expect(await boxes()).toEqual(rest);
      expect(await marks()).toEqual(restMarks);
      await page.mouse.move(0, 0);
      await expect(plate).toHaveCount(0);
    }
});
