/**
 * The optimizer's run history: the button beside the
 * champion picker, the list behind it, and the rule for what lands there.
 *
 * - Every Optimize the user lets run joins the history WITH its results; one
 *   cancelled within its first seconds does not.
 * - A row can be removed on its own; picking one brings the run back —
 *   champion, settings and builds.
 * - A row can be LOCKED: Clear all steps over it and its own ✕ is refused
 *   until it is unlocked. The cap side of the pin is
 *   the store's (`cargo test`); what is proved here is what the user sees.
 *
 * The cap, the "same setup + champion listed once" rule and the delete guard
 * live in the Rust store (`cargo test` covers them); here the UI is proved
 * against what the store answers.
 */
import { expect, test, type Page } from "./fixtures";
import { DEFAULT_RESPONSES, mockTauri, readInvokeLog, slow } from "./tauri-mock";
import { acceptConfirm } from "./confirm";
import { subjectFrame, pickTeamNamed } from "./picker";
import { runSubject } from "./run-subject";

/** A history row as the store lists it — Kael (60) ran an eHP setup. */
function historyRow(
  id: string,
  championId: number,
  championName: string,
  summary: string,
  locked = false,
) {
  return {
    id,
    championId,
    finishedMs: 1_700_000_000_000,
    meta: { championName, summary, builds: 3, complete: true, theorycraft: false },
    locked,
  };
}

/** The full entry the store hands over on pick: settings + the run. */
const KAEL_ENTRY = {
  championName: "Kael",
  run: {
    championId: 60,
    builds: [
      { score: 1, totals: [1000, 0, 0, 0, 0, 0, 0, 0], piece_ids: [], sets: [], damage: null },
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
  },
};

/** The default account with a stat capture on Kael and an eHP objective on
 *  him — what it takes for Optimize to be enabled. */
function runnableStore() {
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

async function openOptimizer(page: Page, overrides: Record<string, unknown>) {
  await page.setViewportSize({ width: 1500, height: 1000 });
  await mockTauri(page, { overrides });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
}

const historyButton = (page: Page) => page.getByRole("button", { name: "Run history" });

test("the history sits right of the champion picker and says when it is empty", async ({
  page,
}) => {
  await openOptimizer(page, {});
  // The whole SUBJECT control, not just its opening half: the face strip is
  // a sibling inside the same frame, so the opener's own box stops short of
  // the control the history actually sits beside.
  const picker = subjectFrame(page);
  const history = historyButton(page);
  await expect(history).toBeVisible();
  const [p, h] = await Promise.all([picker.boundingBox(), history.boundingBox()]);
  expect(h!.x).toBeGreaterThan(p!.x + p!.width - 1);
  // Same row, centred on the picker — but a plain control's height, not the
  // picker's: only a control that carries two lines is that tall.
  expect(Math.abs(h!.y + h!.height / 2 - (p!.y + p!.height / 2))).toBeLessThan(2);
  expect(Math.round(h!.height)).toBe(30);

  await history.click();
  await expect(page.getByRole("menu").getByText("No runs yet")).toBeVisible();
});

test("rows list champion, builds and setup; ✕ removes one; picking restores the run", async ({
  page,
}) => {
  await openOptimizer(page, {
    store_history_list: [
      historyRow("run-a", 60, "Kael", "eHP · theorycraft"),
      historyRow("run-b", 61, "Athel", "ATK + C.RATE"),
    ],
    store_history_get: KAEL_ENTRY,
  });
  await historyButton(page).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByText("Kael")).toBeVisible();
  await expect(menu.getByText("Athel")).toBeVisible();
  // The setup is the row's own line and the build count is its own column:
  // they used to be one dot-joined string, which is what
  // made the row read as machine output.
  await expect(menu.getByText("eHP · theorycraft")).toBeVisible();
  await expect(menu.getByText("3 builds").first()).toBeVisible();

  // Removing is the row's own gesture — it asks (a run is a saved thing),
  // then the row goes, and only that row.
  await menu.getByRole("button", { name: "Remove Athel from history" }).click();
  await acceptConfirm(page, "Remove");
  await expect(menu.getByText("Athel")).toHaveCount(0);
  await expect(menu.getByText("Kael")).toBeVisible();
  const deletes = (await readInvokeLog(page)).filter((c) => c.command === "store_history_delete");
  expect(deletes).toHaveLength(1);
  expect(deletes[0].args.ids).toEqual(["run-b"]);

  // Picking fetches the full entry and puts the run back: the champion is
  // selected, its settings are written as his, and Results shows the builds.
  await menu.getByText("Kael").click();
  await expect(page.getByRole("menu")).toBeHidden();
  const log = await readInvokeLog(page);
  expect(log.some((c) => c.command === "store_history_get" && c.args.id === "run-a")).toBe(true);
  expect(
    log.some(
      (c) =>
        c.command === "store_save_settings" &&
        c.args.championId === 60 &&
        (c.args.settings as { ehpPriority: number }).ehpPriority === 100,
    ),
  ).toBe(true);
  await expect(page.getByRole("tab", { name: /^Results \(1\)/ })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByText(/Restored the run from/)).toBeVisible();
});

test("a run that was let run joins the history with its results", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableStore(),
    optimizer_run_account: RUN_RESULT,
  });
  await expect(page.getByRole("button", { name: "Keep in queue", exact: true })).toBeEnabled();
  await runSubject(page);

  await expect
    .poll(async () => (await readInvokeLog(page)).filter((c) => c.command === "store_history_add"))
    .toHaveLength(1);
  const add = (await readInvokeLog(page)).find((c) => c.command === "store_history_add")!;
  expect(add.args.championId).toBe(60);
  // The setup is the settings the run scored — the store keys the row on it.
  expect((add.args.setup as { ehpPriority: number }).ehpPriority).toBe(100);
  // …and the entry carries the builds, so the run can be brought back later.
  const entry = add.args.entry as { run: { builds: unknown[]; championId: number } };
  expect(entry.run.championId).toBe(60);
  expect(entry.run.builds).toHaveLength(1);
  // The list is re-read so it shows what the store kept.
  expect(
    (await readInvokeLog(page)).filter((c) => c.command === "store_history_list").length,
  ).toBeGreaterThanOrEqual(2);
});

test("a cancelled run is dropped — nothing recorded, the subject waits again", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableStore(),
    // The search "runs" for a moment, then reports back — long enough to
    // press Cancel, short enough to see the run end.
    optimizer_run_account: slow(RUN_RESULT, 1500),
  });
  await runSubject(page);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  // The run ends (the mocked search answers) — Optimize is back and the
  // subject sits waiting in the queue for a resume
  // (Stop drops the search; Finish is the gesture that keeps its best)…
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
  // The row is back in line, and says so with its state mark: Stop leaves the
  // subject where it stood, and the row wears the transport's own ■ until
  // Play picks it up (the live block's subject line carries the same mark).
  await expect(
    page.getByRole("img", { name: "Stopped — “Play” resumes it" }).first(),
  ).toBeVisible();
  // …and a dropped search records nothing: no stored run, no history row.
  expect((await readInvokeLog(page)).some((c) => c.command === "store_save_run")).toBe(false);
  expect((await readInvokeLog(page)).filter((c) => c.command === "store_history_add")).toHaveLength(
    0,
  );
});

test("locking a run: the store is told, and the row refuses its own ✕", async ({ page }) => {
  await openOptimizer(page, {
    store_history_list: [
      historyRow("run-a", 60, "Kael", "eHP · theorycraft"),
      historyRow("run-b", 61, "Athel", "ATK + C.RATE"),
    ],
  });
  await historyButton(page).click();
  const menu = page.getByRole("menu");

  // Locking is one click — no confirm; it takes nothing away.
  await menu.getByRole("button", { name: "Lock Kael's run" }).click();
  const locks = (await readInvokeLog(page)).filter((c) => c.command === "store_history_set_locked");
  expect(locks).toHaveLength(1);
  expect(locks[0].args).toMatchObject({ id: "run-a", locked: true });

  // The row now offers to UNLOCK, and its remove button is disabled — the
  // pin has to come off first.
  await expect(menu.getByRole("button", { name: "Unlock Kael's run" })).toBeVisible();
  await expect(menu.getByRole("button", { name: "Remove Kael from history" })).toBeDisabled();
  // The unlocked neighbour is untouched.
  await expect(menu.getByRole("button", { name: "Remove Athel from history" })).toBeEnabled();
});

test("Clear all keeps the locked runs and says so", async ({ page }) => {
  await openOptimizer(page, {
    store_history_list: [
      historyRow("run-a", 60, "Kael", "eHP · theorycraft", true),
      historyRow("run-b", 61, "Athel", "ATK + C.RATE"),
      historyRow("run-c", 62, "Elhain", "SPD"),
    ],
  });
  await historyButton(page).click();
  const menu = page.getByRole("menu");
  // The entry states the split before it is pressed.
  await expect(menu.getByText("removes 2, keeps 1 locked")).toBeVisible();

  await menu.getByText("Clear history…").click();
  await acceptConfirm(page, "Clear");
  // Only the unlocked ids are sent — the store would refuse the locked one
  // anyway, but the UI must not pretend it went.
  const deletes = (await readInvokeLog(page)).filter((c) => c.command === "store_history_delete");
  expect(deletes).toHaveLength(1);
  expect(deletes[0].args.ids).toEqual(["run-b", "run-c"]);

  // The locked run is still listed after the clear.
  await historyButton(page).click();
  await expect(page.getByRole("menu").getByText("Kael")).toBeVisible();
  await expect(page.getByRole("menu").getByText("Athel")).toHaveCount(0);
});

test("with every run locked there is nothing to clear", async ({ page }) => {
  await openOptimizer(page, {
    store_history_list: [historyRow("run-a", 60, "Kael", "eHP", true)],
  });
  await historyButton(page).click();
  const clear = page.getByRole("menu").getByText("Clear history…");
  await expect(clear).toBeVisible();
  await expect(page.getByRole("menu").getByText("all 1 locked")).toBeVisible();
  // Disabled rather than offering a dialog that could take nothing.
  await expect(
    page.getByRole("menu").getByRole("menuitem", { name: /Clear history/ }),
  ).toHaveAttribute("aria-disabled", "true");
});

test("a delete the store refuses puts the row back", async ({ page }) => {
  // The list believes both are unlocked, but the store pinned 'run-b'
  // meanwhile and removes nothing. The optimistic list is then wrong by that
  // row, so the UI must re-read rather than leave it missing.
  await openOptimizer(page, {
    store_history_list: [
      historyRow("run-a", 60, "Kael", "eHP · theorycraft"),
      historyRow("run-b", 61, "Athel", "ATK + C.RATE"),
    ],
    store_history_delete: 0,
  });
  await historyButton(page).click();
  const menu = page.getByRole("menu");
  await menu.getByRole("button", { name: "Remove Athel from history" }).click();
  await acceptConfirm(page, "Remove");
  // The re-read restores it — the row never really went.
  await expect(menu.getByText("Athel")).toBeVisible();
  expect(
    (await readInvokeLog(page)).filter((c) => c.command === "store_history_list").length,
  ).toBeGreaterThanOrEqual(2);
});

/**
 * A TEAM lists as ONE row. A team is optimized as one
 * act — its members run in order, each holding its winning gear back from the
 * next — so five champions are one thing that happened, not five. The
 * members' own runs are still saved per champion; it is only the history LIST
 * that stopped repeating them.
 */

/** A team row as the store lists it: champion 0, and the team in its meta. */
function teamHistoryRow(id: string, teamName: string) {
  return {
    id,
    championId: 0,
    finishedMs: 1_700_000_000_000,
    meta: {
      championName: null,
      // A two-champion team fits in the faces, so its line says nothing about
      // who ran — the portraits do.
      summary: "",
      builds: 5,
      complete: true,
      theorycraft: false,
      team: {
        teamId: "t1",
        teamName,
        members: [
          { heroId: 60, name: "Kael" },
          { heroId: 61, name: "Athel" },
        ],
      },
    },
    locked: false,
  };
}

/** One member's run inside a team entry. */
function memberRun(championId: number) {
  return {
    championId,
    builds: [
      { score: 1, totals: [1000, 0, 0, 0, 0, 0, 0, 0], piece_ids: [], sets: [], damage: null },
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
}

const TEAM_ENTRY = {
  championName: null,
  run: memberRun(60),
  team: {
    teamId: "t1",
    teamName: "Hydra crew",
    members: [
      { heroId: 60, name: "Kael" },
      { heroId: 61, name: "Athel" },
    ],
  },
  memberRuns: [memberRun(60), memberRun(61)],
};

test("a team run lists as one row, named for the team", async ({ page }) => {
  await openOptimizer(page, {
    store_history_list: [teamHistoryRow("team-a", "Hydra crew")],
  });
  await historyButton(page).click();
  const menu = page.getByRole("menu");

  // ONE row for the whole act — the team's name, not a champion's.
  await expect(menu.getByText("Hydra crew")).toBeVisible();
  // Its members are the portraits, NOT the line: a team the faces can show
  // whole never names anyone in text.
  await expect(menu.getByText(/champions/)).toHaveCount(0);
  await expect(menu.getByText(/Kael · Athel/)).toHaveCount(0);
  // The builds count is the team's total, across every member.
  await expect(menu.getByText(/5 builds/)).toBeVisible();
  // …and its members ARE the row's portraits — what says "team" is the
  // strip, not a badge beside the name.
  const row = menu.getByRole("menuitem", { name: /Hydra crew/ });
  expect(await row.locator("img").count()).toBe(2);
});

test("picking a team row puts the whole team back", async ({ page }) => {
  const dump = runnableStore();
  dump.teams = {
    order: ["t1"],
    teams: {
      t1: {
        id: "t1",
        name: "Hydra crew",
        color: null,
        entries: {},
        // The team still fields exactly the champions that ran — that is
        // what lets the row restore the TEAM rather than a draft of it.
        plan: {
          members: [
            { heroId: 60, presetId: null, ownScenario: false },
            { heroId: 61, presetId: null, ownScenario: false },
          ],
        },
      },
    },
  };
  await openOptimizer(page, {
    store_get: dump,
    store_history_list: [teamHistoryRow("team-a", "Hydra crew")],
    store_history_get: TEAM_ENTRY,
  });

  await historyButton(page).click();
  await page.getByRole("menu").getByText("Hydra crew").click();
  await expect(page.getByRole("menu")).toBeHidden();

  // The TEAM is the subject again — not just one of its champions…
  await expect(subjectFrame(page).filter({ hasText: "Hydra crew" })).toBeVisible();
  // …its members are back in the bar in the order they ran…
  await expect(page.getByRole("tab", { name: "Team" })).toBeVisible();
  await expect(page.locator("button[aria-pressed]").filter({ hasText: /^Kael$/ })).toBeVisible();
  await expect(page.locator("button[aria-pressed]").filter({ hasText: /^Athel$/ })).toBeVisible();

  // …and every member's settings were written back, not only the first's.
  const saves = (await readInvokeLog(page)).filter((c) => c.command === "store_save_settings");
  expect(saves.some((c) => c.args.championId === 60)).toBe(true);
  expect(saves.some((c) => c.args.championId === 61)).toBe(true);
});

test("a team row whose team is gone comes back as an ad-hoc draft", async ({ page }) => {
  await openOptimizer(page, {
    store_get: runnableStore(),
    store_history_list: [teamHistoryRow("team-a", "Hydra crew")],
    store_history_get: TEAM_ENTRY,
  });

  await historyButton(page).click();
  await page.getByRole("menu").getByText("Hydra crew").click();

  // The team was deleted since, so the run comes back as a draft rather than
  // being refused — the run is what the user asked for, not the team record.
  await expect(subjectFrame(page).filter({ hasText: "Unnamed team" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Team" })).toBeVisible();
  await expect(page.getByText(/The team is gone/)).toBeVisible();
});

test("running a team writes ONE history row, not one per member", async ({ page }) => {
  const dump = runnableStore();
  // Both members are runnable: a capture and an objective each.
  dump.bonuses = {
    heroes: {
      "60": { base: {}, total: {}, artifacts: {} },
      "61": { base: {}, total: {}, artifacts: {} },
    },
  };
  dump.settings = { "60": { ehpPriority: 100 }, "61": { ehpPriority: 100 } };
  dump.teams = {
    order: ["t1"],
    teams: {
      t1: {
        id: "t1",
        name: "Hydra crew",
        color: null,
        entries: {},
        plan: {
          members: [
            { heroId: 60, presetId: null, ownScenario: false },
            { heroId: 61, presetId: null, ownScenario: false },
          ],
        },
      },
    },
  };
  await openOptimizer(page, { store_get: dump, optimizer_run_account: RUN_RESULT });

  await pickTeamNamed(page, /Hydra crew/);
  await runSubject(page);

  // BOTH members' runs are saved for their champions — nothing is lost…
  await expect
    .poll(async () => (await readInvokeLog(page)).filter((c) => c.command === "store_save_run"))
    .toHaveLength(2);

  // …but the HISTORY got exactly one row: the team, not its members.
  const adds = (await readInvokeLog(page)).filter((c) => c.command === "store_history_add");
  expect(adds).toHaveLength(1);
  const add = adds[0];
  // Champion 0 is the team namespace, and the setup names the team — which is
  // what makes the store's own dedupe mean "one row per team".
  expect(add.args.championId).toBe(0);
  expect(add.args.setup).toEqual({ team: "t1" });
  const meta = add.args.meta as { team?: { teamName: string; members: unknown[] }; builds: number };
  expect(meta.team?.teamName).toBe("Hydra crew");
  expect(meta.team?.members).toHaveLength(2);
  // The builds count is the whole team's.
  expect(meta.builds).toBe(2);
  // …and the entry carries one run PER MEMBER, in the order they ran — which
  // is what a pick needs to put the whole team back. (The ids are both 60
  // here: the mock answers every search with the same fixed result. What is
  // proved is the COUNT and the order, which is what the code decides.)
  const entry = add.args.entry as { memberRuns: unknown[] };
  expect(entry.memberRuns).toHaveLength(2);
});

/**
 * A FULL team's row: "the history drop down seems to
 * not carry the last optimized champ of a team, at least not in the icons".
 *
 * A team is at most six champions, and the row drew three faces — so the
 * members that ran LAST, which are exactly the ones a just-finished run is
 * about, had no portrait. Six faces show the whole team.
 *
 * And whatever the row has room to DRAW, filtering must still find every
 * member: the summary names only its first few before "+N", so a search for
 * a later member matched nothing at all.
 */

/** Six champions, in run order — a full team. */
const SIX = [
  { heroId: 60, name: "Kael" },
  { heroId: 61, name: "Athel" },
  { heroId: 62, name: "Elhain" },
  { heroId: 63, name: "Galek" },
  { heroId: 64, name: "Bellower" },
  { heroId: 65, name: "Sulfuryion" },
];

/** A full team's row. Six members are exactly what the faces can draw, so
 *  its line names nobody and counts nothing — the portraits are the roster. */
function fullTeamRow(id: string) {
  return {
    id,
    championId: 0,
    finishedMs: 1_700_000_000_000,
    meta: {
      championName: null,
      summary: "",
      builds: 12,
      complete: true,
      theorycraft: false,
      team: { teamId: "t6", teamName: "Hydra crew", members: SIX },
    },
    locked: false,
  };
}

test("a full team draws every member’s face, the last-run ones included", async ({ page }) => {
  // The face cap was 3, so a member listed 4th or later had no portrait. The
  // fixture roster holds two champions, so the row puts the pair the store
  // knows in the LAST two seats — under the old cap neither would draw, and
  // under six both do. (A face needs a roster champion: an id the account
  // does not have has no art to show, which is why the run order matters
  // here rather than the raw member count.)
  const late = [
    { heroId: 900, name: "Ghost A" },
    { heroId: 901, name: "Ghost B" },
    { heroId: 902, name: "Ghost C" },
    { heroId: 903, name: "Ghost D" },
    { heroId: 60, name: "Kael" },
    { heroId: 61, name: "Athel" },
  ];
  await openOptimizer(page, {
    store_history_list: [
      {
        ...fullTeamRow("team-six"),
        meta: {
          ...fullTeamRow("team-six").meta,
          team: { teamId: "t6", teamName: "Hydra crew", members: late },
        },
      },
    ],
  });
  await historyButton(page).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByText("Hydra crew")).toBeVisible();

  // Both members that ran LAST show their face — the very ones a cap of
  // three dropped.
  await expect(menu.getByRole("img", { name: /Kael/ })).toBeVisible();
  await expect(menu.getByRole("img", { name: /Athel/ })).toBeVisible();
});

test("a member the summary never names is still found by the filter", async ({ page }) => {
  // Enough rows that the filter box appears at all (it arrives from 8 rows).
  const rows = [
    fullTeamRow("team-six"),
    ...Array.from({ length: 8 }, (_, i) => historyRow(`r${i}`, 60, "Kael", "eHP")),
  ];
  await openOptimizer(page, { store_history_list: rows });
  await historyButton(page).click();
  const menu = page.getByRole("menu");

  // "Sulfuryion" ran last, and the summary names NO member at all now — so
  // the only thing that can find her is the member list itself.
  await menu.getByPlaceholder(/filter|search|name/i).fill("Sulfuryion");
  await expect(menu.getByText("Hydra crew")).toBeVisible();
  await expect(menu.getByText("No run matches")).toHaveCount(0);
});

/**
 * What a run WAS, versus what it looked for. The
 * detail line grew to the point of wrapping — a date, a build count, "stopped
 * early", a member roster and two trailing words. The states of the run are
 * badges beside the name now, and the line keeps only what differs between
 * two runs of the same champion.
 */
test("a run’s states are badges, not words on the detail line", async ({ page }) => {
  await openOptimizer(page, {
    store_history_list: [
      {
        id: "run-x",
        championId: 60,
        finishedMs: 1_700_000_000_000,
        meta: {
          championName: "Kael",
          summary: "eHP",
          builds: 4,
          // Stopped before it finished, theorycrafted, second form.
          complete: false,
          theorycraft: true,
        },
        locked: false,
      },
    ],
  });
  await historyButton(page).click();
  const menu = page.getByRole("menu");

  // Each state is a MARK: a glyph that carries the word as its name.
  await expect(menu.getByRole("img", { name: "partial" })).toBeVisible();
  await expect(menu.getByRole("img", { name: "theorycraft" })).toBeVisible();
  // The FORM is not one of the states a row wears:
  // a run reads by its champion and what it searched for.
  await expect(menu.getByText("Alt form", { exact: true })).toHaveCount(0);
  // …and none of them is ALSO prose on the line, which stays the SETUP and
  // nothing else — the build count is its own column now.
  await expect(menu.getByText(/stopped early/)).toHaveCount(0);
  await expect(menu.getByText("eHP", { exact: true })).toBeVisible();
  await expect(menu.getByText("4 builds")).toBeVisible();
});

test("only a team too big for its faces counts its champions", async ({ page }) => {
  // Seven members: six draw, so the line has to say how many there were.
  const seven = [...SIX, { heroId: 66, name: "Coldheart" }];
  await openOptimizer(page, {
    store_history_list: [
      {
        ...fullTeamRow("team-seven"),
        meta: {
          ...fullTeamRow("team-seven").meta,
          summary: "7 champions",
          team: { teamId: "t7", teamName: "Clan Boss", members: seven },
        },
      },
    ],
  });
  await historyButton(page).click();
  const menu = page.getByRole("menu");
  await expect(menu.getByText("Clan Boss")).toBeVisible();
  await expect(menu.getByText(/7 champions/)).toBeVisible();
});
