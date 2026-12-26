/**
 * THE DRAFT, KEEP IN QUEUE AND ▶ (Optimizer rework).
 *
 * The screen's subject waits as ONE dimmed row at the bottom of the queue.
 * Picking another subject replaces it, so browsing never piles entries up;
 * Keep in queue turns it into an entry; ▶ runs the queue with the draft in it
 * and keeps it. A subject that is already an entry is lit and its press reads
 * "Kept in queue", inert, in the same box.
 */
import { expect, test, type Page } from "./fixtures";
import { AGENT_CALL_EVENT } from "../../src/appEvents";
import { DEFAULT_RESPONSES, emitTauriEvent, mockTauri, readInvokeLog, slow } from "./tauri-mock";
import { buildTeam, pickTeamNamed } from "./picker";

/** A finished run as the backend returns it (held in flight with `slow`). */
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

const TEAMS = {
  order: ["a", "b", "c"],
  teams: Object.fromEntries(
    [
      ["a", "Team Alpha", [60, 61]],
      ["b", "Team Bravo", [62, 63]],
      ["c", "Team Charlie", [64, 65]],
    ].map(([id, name, ids]) => [
      id,
      {
        name,
        color: "#4dd0c0",
        entries: Object.fromEntries(
          (ids as number[]).map((h) => [String(h), { savedAt: 1, gear: {} }]),
        ),
        plan: { members: (ids as number[]).map((heroId) => ({ heroId })) },
      },
    ]),
  ),
};

async function open(page: Page) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  const d = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  d.teams = TEAMS;
  d.ui = { lastTeamId: "a" };
  d.optimizerQueue = { entries: [], reserved: {} };
  await mockTauri(page, { overrides: { store_get: d } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

/** The queue rows' team names, in order (a row's name link is its first
 *  button named after the team). */
const queueCard = (page: Page) =>
  page
    .locator(".MuiPaper-root")
    .filter({ has: page.getByText("Run queue", { exact: true }) })
    .first();
const rows = (page: Page, name: string) =>
  queueCard(page).getByRole("button", { name, exact: true });

test("another subject replaces the draft; nothing piles up", async ({ page }) => {
  await open(page);
  await expect(rows(page, "Team Alpha")).toHaveCount(1); // the draft row
  await pickTeamNamed(page, /Team Bravo/);
  await expect(rows(page, "Team Bravo")).toHaveCount(1);
  await expect(rows(page, "Team Alpha")).toHaveCount(0);
  // Nothing was kept: the card counts no entries.
  await expect(page.getByText(/\d+ of \d+ done/)).toHaveCount(0);
});

test("Keep in queue keeps it, and the next subject is a new draft", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Keep in queue", exact: true }).click();
  const kept = page.getByRole("button", { name: "Kept in queue", exact: true });
  await expect(kept).toBeDisabled();
  await expect(page.getByText("0 of 1 done")).toBeVisible();
  await pickTeamNamed(page, /Team Bravo/);
  await expect(page.getByRole("button", { name: "Keep in queue", exact: true })).toBeEnabled();
  await expect(page.getByText("0 of 1 done")).toBeVisible();
  // Back on the kept one: it is the subject again, so no draft and "Kept".
  await pickTeamNamed(page, /Team Alpha/);
  await expect(page.getByRole("button", { name: "Kept in queue", exact: true })).toBeDisabled();
});

test("removing the row on screen shows the row below, else above, else nothing", async ({
  page,
}) => {
  await open(page);
  // Alpha and Bravo kept, Charlie the draft below them; Alpha on screen.
  await page.getByRole("button", { name: "Keep in queue", exact: true }).click();
  await pickTeamNamed(page, /Team Bravo/);
  await page.getByRole("button", { name: "Keep in queue", exact: true }).click();
  await pickTeamNamed(page, /Team Alpha/);
  const bin = (name: string) =>
    queueCard(page)
      .locator("[data-queue-entry]")
      .filter({ has: page.getByRole("button", { name, exact: true }) })
      .getByRole("button", { name: "Remove", exact: true });
  // Alpha goes: Bravo, the row below it, takes the screen (lit, kept).
  await bin("Team Alpha").click();
  await expect(rows(page, "Team Alpha")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Kept in queue", exact: true })).toBeDisabled();
  await expect(page.getByText("0 of 1 done")).toBeVisible();
  // Bravo goes, the last row: nothing on screen, no draft.
  await bin("Team Bravo").click();
  await expect(page.getByText("Pick a champion or a team to work on.")).toBeVisible();
  await expect(queueCard(page).locator("[data-queue-entry]")).toHaveCount(0);
  // Picking a team again brings its draft back.
  await pickTeamNamed(page, /Team Charlie/);
  await expect(rows(page, "Team Charlie")).toHaveCount(1);
});

test("the agent's dequeue moves the page too, and an empty page is remembered", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  const d = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  d.teams = TEAMS;
  d.ui = { lastTeamId: "a" };
  const entry = (id: string, teamId: string) => ({
    id,
    kind: "team",
    state: "waiting",
    teamId,
    members: {},
    skippedMembers: [],
    skipped: false,
    outcomes: {},
    group: "gear",
  });
  d.optimizerQueue = { entries: [entry("qa", "a"), entry("qb", "b")], reserved: {} };
  const base = DEFAULT_RESPONSES.get_config as Record<string, unknown>;
  await mockTauri(page, {
    overrides: {
      store_get: d,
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
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: "Kept in queue", exact: true })).toBeDisabled();
  const dequeue = (id: string) =>
    emitTauriEvent(page, AGENT_CALL_EVENT, {
      id: 1,
      method: "tools/call",
      params: { name: "ruestmeister.call", arguments: { name: "optimizer.dequeue", args: { id } } },
      elicit: false,
    });
  // Alpha is on screen: the agent takes it out and Bravo takes the screen.
  await dequeue("qa");
  await expect(rows(page, "Team Alpha")).toHaveCount(0);
  await expect(page.getByText("0 of 1 done")).toBeVisible();
  await expect(page.getByRole("button", { name: "Kept in queue", exact: true })).toBeDisabled();
  // Bravo, the last row: the page is empty, and the UI memory says so.
  await dequeue("qb");
  await expect(page.getByText("Pick a champion or a team to work on.")).toBeVisible();
  await expect
    .poll(async () => {
      const writes = (await readInvokeLog(page)).filter((c) => c.command === "store_save_ui");
      return (writes.at(-1)?.args as { ui?: { subjectEmpty?: boolean } } | undefined)?.ui
        ?.subjectEmpty;
    })
    .toBe(true);
});

test("Play runs the kept entry and the draft, and keeps both", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Keep in queue", exact: true }).click();
  await pickTeamNamed(page, /Team Charlie/);
  await page.getByRole("button", { name: "Play", exact: true }).click();
  // Both ran (the mock answers at once) and both stay: a team is reserving.
  await expect(page.getByText("2 of 2 done")).toBeVisible();
});

test("the unsaved scratch team is a draft too, and Play stores and runs it", async ({ page }) => {
  await open(page);
  await buildTeam(page, ["Kael", "Athel"]);
  // Two champions picked in the scratch: it waits in the queue as the draft,
  // and the idle line says what Play will run.
  await expect(queueCard(page).getByText(/^Runs /)).toBeVisible();
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByText("1 of 1 done")).toBeVisible();
});

test("the idle line names everything Play will run, the draft last", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Keep in queue", exact: true }).click();
  await pickTeamNamed(page, /Team Bravo/);
  await expect(queueCard(page).getByText("Runs Team Alpha, then Team Bravo")).toBeVisible();
  await page.getByRole("button", { name: "Keep in queue", exact: true }).click();
  await pickTeamNamed(page, /Team Charlie/);
  await expect(queueCard(page).getByText("Runs Team Alpha and 2 more")).toBeVisible();
});

test("the rows sit at the same y idle and running", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  const d = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  d.teams = TEAMS;
  d.ui = { lastTeamId: "a" };
  d.bonuses = {
    heroes: Object.fromEntries(
      [60, 61, 62, 63].map((h) => [String(h), { base: {}, total: {}, artifacts: {} }]),
    ),
  };
  d.settings = Object.fromEntries([60, 61, 62, 63].map((h) => [String(h), { ehpPriority: 100 }]));
  d.optimizerQueue = { entries: [], reserved: {} };
  await mockTauri(page, {
    overrides: { store_get: d, optimizer_run_account: slow(RUN_RESULT, 600_000) },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("button", { name: "Keep in queue", exact: true }).click();
  await pickTeamNamed(page, /Team Bravo/);
  const alpha = rows(page, "Team Alpha");
  const bravo = rows(page, "Team Bravo");
  const before = [await alpha.boundingBox(), await bravo.boundingBox()];
  await page.getByRole("button", { name: "Play", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pause", exact: true })).toBeVisible();
  const after = [await alpha.boundingBox(), await bravo.boundingBox()];
  expect(after.map((b) => b!.y)).toEqual(before.map((b) => b!.y));
});
