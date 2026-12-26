/**
 * A team that shares a champion with a reserving entry already in the queue
 * joins it beside that entry (docs/optimizer-queue.md). The earlier entry
 * builds the shared champion; in the new one they are BUILT ABOVE — they
 * keep that build and sit its run out while the rest run. Nothing leaves the
 * queue, from the Optimizer's press and from the Teams page's Queue alike.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog } from "./tauri-mock";
import { buildTeam } from "./picker";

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

/** "Lizardmen" (Kael) locked and finished in the queue; "Arena" (Kael +
 *  Athel) stored beside it, overlapping on Kael. The store can run Kael. */
function dump() {
  const base = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  return {
    ...base,
    champions: { champions: [championRow(60, 1001), championRow(61, 1002)] },
    bonuses: { heroes: { "60": { base: {}, total: {}, artifacts: {} } } },
    // Both weight a stat: a member with none keeps her gear and never searches.
    settings: { "60": { ehpPriority: 100 }, "61": { ehpPriority: 100 } },
    ui: { lastChampionId: 60 },
    teams: {
      order: ["t1", "t2"],
      teams: {
        t1: {
          name: "Lizardmen",
          color: "#4dd0c0",
          unnamed: false,
          entries: { "60": { savedAt: 1, gear: {} } },
          plan: { members: [{ heroId: 60 }], reserveTop: 1 },
        },
        t2: {
          name: "Arena",
          color: "#4dd0c0",
          unnamed: false,
          entries: { "60": { savedAt: 1, gear: {} }, "61": { savedAt: 1, gear: {} } },
          plan: { members: [{ heroId: 60 }, { heroId: 61 }], reserveTop: 1 },
        },
      },
    },
    optimizerQueue: {
      entries: [
        {
          id: "a",
          kind: "team",
          state: "done",
          teamId: "t1",
          reserves: true,
          members: { "60": "done" },
          outcomes: { "60": { score: 1, base: 0.5, builds: 1, finishedMs: 1 } },
        },
      ],
      reserved: {},
    },
  };
}

/** A finished run as the backend returns it, so the cued team RUNS rather
 *  than failing. */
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

async function queuedTeamIds(page: Page) {
  const write = (await readInvokeLog(page))
    .filter((c) => c.command === "store_save_optimizer_queue")
    .at(-1);
  const queue = write?.args?.queue as
    { entries: { kind: string; teamId?: string; reserves?: boolean }[] } | undefined;
  return queue?.entries.filter((e) => e.kind === "team").map((e) => e.teamId);
}

/** Every champion a run was started for, in order. */
async function runChampions(page: Page): Promise<number[]> {
  return (await readInvokeLog(page))
    .filter((c) => c.command === "optimizer_run_account")
    .map((c) => Number(c.args?.championId));
}

test("a draft sharing a champion with a reserving team joins beside it", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, {
    overrides: { store_get: dump(), optimizer_run_account: RUN_RESULT },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();

  // A draft of Kael and Athel — Lizardmen's reserving row builds Kael.
  await buildTeam(page, ["Kael", "Athel"]);

  // The press is live, and says beforehand that Kael keeps that build.
  const press = page.getByRole("button", { name: "Keep in queue", exact: true });
  await expect(press).toBeEnabled();
  await press.hover();
  await expect(page.getByText("Kael keeps the build from Lizardmen above.")).toBeVisible();
  await press.click();
  await page.getByRole("button", { name: "Play", exact: true }).click();

  // Lizardmen stays, the draft lands after it.
  await expect
    .poll(async () => {
      const ids = await queuedTeamIds(page);
      return ids?.length === 2 && ids[0] === "t1";
    })
    .toBe(true);
  // The draft's run searched Athel alone: Kael's build is Lizardmen's.
  await expect.poll(() => runChampions(page)).toEqual([61]);
  // The rail marks Kael in the draft with who builds them.
  await expect(
    page.getByRole("img", { name: /Built above — keeps the build from Lizardmen/ }),
  ).toHaveCount(1);
});

test("the Teams page's Queue press joins an overlapping team beside it", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump() } });
  await page.goto("/");
  // The stored queue is adopted into the session by the Optimizer's load —
  // the Teams page reads that session, so the Optimizer opens first.
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
  await page.getByRole("button", { name: "Teams" }).click();
  // Off the sidebar: it has an "Arena" page of its own.
  await page
    .getByRole("button", { name: /^Arena/ })
    .and(page.locator(":not(nav *)"))
    .first()
    .click();

  // `.last()`: the sidebar has a "Queue" page button too.
  const queue = page.getByRole("button", { name: "Queue", exact: true }).last();
  await expect(queue).toBeEnabled();
  await queue.hover();
  await expect(
    page.getByText("Adds it to the Optimizer's queue. You stay on this page."),
  ).toBeVisible();
  await queue.click();
  await expect.poll(() => queuedTeamIds(page)).toEqual(["t1", "t2"]);
});

test("a team whose every member is built above says so on its card", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the stored dump is an untyped fixture
  const store = dump() as { teams: any; optimizerQueue: any };
  store.teams.order.push("t3");
  store.teams.teams.t3 = {
    ...structuredClone(store.teams.teams.t1),
    name: "Echo",
    plan: { members: [{ heroId: 60 }], reserveTop: 1 },
  };
  store.optimizerQueue.entries.push({
    id: "b",
    kind: "team",
    state: "waiting",
    teamId: "t3",
    reserves: true,
    members: {},
    skippedMembers: [],
    skipped: false,
    outcomes: {},
  });
  await mockTauri(page, { overrides: { store_get: store, optimizer_run_account: RUN_RESULT } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByText("Echo", { exact: true })).toBeVisible();

  // The card's line says why it has nothing to run, and its mark names the builder.
  await expect(page.getByText("All built above")).toBeVisible();
  await expect(
    page.getByRole("img", { name: /Built above — keeps the build from Lizardmen/ }).first(),
  ).toBeVisible();

  // Its member is listed with the same mark.
  await page.getByRole("button", { name: "Show members" }).last().click();
  await expect(
    page.getByRole("img", { name: /Built above — keeps the build from Lizardmen/ }),
  ).toHaveCount(2);
});
