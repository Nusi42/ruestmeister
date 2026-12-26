/**
 * UNNAMED teams: a draft the Optimizer stores in order
 * to run it is a real team that nobody named — listed, runnable, its results
 * kept — and CHEAP: only the last N that nothing uses stay (N from Settings,
 * 10 by default, 0 allowed). Naming one, anywhere, keeps it for good.
 *
 *  - Cueing a draft stores it flagged `unnamed`, named by its fight and time alone; the
 *    subject bar offers "Name this team", and naming clears the flag.
 *  - Storing a new one sweeps the old unused ones beyond N. A team in the
 *    queue is never swept, nor is a named one; with N = 0 every idle
 *    unnamed team goes.
 *  - The Teams page lists them under their own head, whose trash press is
 *    "Delete all N".
 *  - A finished queue entry whose team gained a member says "1 not run yet".
 *  - Settings holds the count; it accepts 0.
 */
import { expect, test, type Page } from "./fixtures";
import { acceptConfirm } from "./confirm";
import {
  championRow,
  DEFAULT_RESPONSES,
  defaultConfigForTest,
  mockTauri,
  readInvokeLog,
} from "./tauri-mock";
import { buildTeam } from "./picker";
import { fieldRow } from "./fieldRow";
import { runSubject } from "./run-subject";
import { openSettingsTab } from "./nav";

type WrittenTeams = {
  order: string[];
  teams: Record<string, { name: string; unnamed?: boolean }>;
};

async function lastTeamsWrite(page: Page): Promise<WrittenTeams | undefined> {
  return (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").at(-1)?.args
    ?.teams as WrittenTeams | undefined;
}

function unnamedTeam(name: string, heroId: number) {
  return {
    name,
    color: "#4dd0c0",
    unnamed: true,
    entries: { [String(heroId)]: { savedAt: 1, gear: {} } },
    plan: { members: [{ heroId }], reserveTop: 1 },
  };
}

/** Two stored unnamed teams (u1 older than u2) and one named; the store can
 *  run Kael. `extra` overlays the dump. */
function dump(extra: Record<string, unknown> = {}) {
  const base = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  return {
    ...base,
    champions: {
      champions: [championRow(60, 1001, {}), championRow(61, 1002, {})],
    },
    bonuses: { heroes: { "60": { base: {}, total: {}, artifacts: {} } } },
    settings: { "60": { ehpPriority: 100 } },
    ui: { lastChampionId: 60 },
    teams: {
      order: ["u1", "u2", "n1"],
      teams: {
        u1: unnamedTeam("Dragon · 08/26 10:00", 61),
        u2: unnamedTeam("Arena · 08/27 09:30", 61),
        n1: { ...unnamedTeam("CB team", 61), unnamed: false },
      },
    },
    ...extra,
  };
}

function configKeeping(n: number) {
  const cfg = defaultConfigForTest();
  return { ...cfg, optimizer: { ...cfg.optimizer, unnamed_teams_kept: n } };
}

async function openOptimizer(page: Page, overrides: Record<string, unknown>) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Ke(ep|pt) in queue$/ })).toBeVisible();
}

/** Ticks the named champions into a draft and cues it, reserving. */
async function cueDraft(page: Page, names = ["Kael", "Athel"]) {
  await buildTeam(page, names);
  await runSubject(page);
  await expect.poll(async () => (await lastTeamsWrite(page))?.order.length ?? 0).toBeGreaterThan(0);
}

test("a cued draft is stored unnamed, and naming it keeps it", async ({ page }) => {
  await openOptimizer(page, { store_get: dump({ teams: null }) });
  await cueDraft(page);

  let teams = (await lastTeamsWrite(page))!;
  const id = teams.order[0];
  expect(teams.teams[id].unnamed).toBe(true);
  expect(teams.teams[id].name).toMatch(/^[A-Z][a-z]{2} \d{1,2} \d{2}:\d{2}/);
  // The subject bar shows it, and offers to name it.
  await expect(
    page.getByRole("button", { name: /^[A-Z][a-z]{2} \d{1,2} \d{2}:\d{2}/ }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Name this team" }).click();
  await page.getByRole("dialog").getByLabel("Team name").fill("Clan Boss fast");
  await page.getByRole("dialog").getByRole("button", { name: "Name", exact: true }).click();

  await expect
    .poll(async () => (await lastTeamsWrite(page))?.teams[id].name)
    .toBe("Clan Boss fast");
  teams = (await lastTeamsWrite(page))!;
  expect(teams.teams[id].unnamed).toBe(false);
  await expect(page.getByRole("button", { name: "Name this team" })).toHaveCount(0);
});

test("storing a new unnamed team sweeps the idle ones beyond the count", async ({ page }) => {
  await openOptimizer(page, {
    store_get: dump({
      // Three unnamed: u1 and u3 idle (u1 the older), u2 in the QUEUE — used,
      // so it stays whatever the count.
      teams: {
        order: ["u1", "u2", "u3", "n1"],
        teams: {
          u1: unnamedTeam("Dragon · 08/26 10:00", 61),
          // Its member is nobody on this roster (62), so the draft below can
          // hold BOTH champions without either being built above in the cue.
          // A team is two or more, so "Kael alone" is no longer a draft that
          // can be stored at all.
          u2: unnamedTeam("Arena · 08/27 09:30", 62),
          u3: unnamedTeam("Hydra · 08/27 18:00", 61),
          n1: { ...unnamedTeam("CB team", 61), unnamed: false },
        },
      },
      optimizerQueue: {
        entries: [
          {
            id: "q",
            kind: "team",
            state: "waiting",
            teamId: "u2",
            locked: true,
            members: {},
            outcomes: {},
          },
        ],
        reserved: {},
      },
    }),
    get_config: configKeeping(1),
  });
  await cueDraft(page);

  const teams = (await lastTeamsWrite(page))!;
  // The new one (the subject) and u2 (queued) stay; the named team is never
  // touched; of the two idle ones the count of one keeps the newer, u3, and
  // u1 is gone.
  expect(teams.order).toHaveLength(4);
  expect(teams.order).toContain("u2");
  expect(teams.order).toContain("u3");
  expect(teams.order).toContain("n1");
  expect(teams.order).not.toContain("u1");
});

test("a count of 0 keeps no idle unnamed team at all", async ({ page }) => {
  await openOptimizer(page, { store_get: dump(), get_config: configKeeping(0) });
  await cueDraft(page);

  const teams = (await lastTeamsWrite(page))!;
  expect(teams.order).toHaveLength(2);
  expect(teams.order).toContain("n1");
  expect(teams.order).not.toContain("u1");
  expect(teams.order).not.toContain("u2");
  // The one just stored is the subject — it is what "keep none" spares.
  expect(teams.teams[teams.order.find((x) => x !== "n1")!].unnamed).toBe(true);
});

test("the Teams page groups unnamed teams and deletes them in one ask", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { store_get: dump() } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(page.getByText("Unnamed · from the Optimizer")).toBeVisible();

  await page.getByRole("button", { name: "Delete all 2" }).click();
  await acceptConfirm(page, "Delete");
  await expect.poll(async () => (await lastTeamsWrite(page))?.order).toEqual(["n1"]);
  await expect(page.getByText("Unnamed · from the Optimizer")).toHaveCount(0);
});

test("a finished team entry says which members it never ran", async ({ page }) => {
  await openOptimizer(page, {
    store_get: dump({
      teams: {
        order: ["t1"],
        teams: {
          t1: {
            name: "CB team",
            color: "#4dd0c0",
            unnamed: false,
            entries: {},
            // Athel joined AFTER the run below finished.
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
            locked: true,
            members: { "60": "done" },
            outcomes: { "60": { score: 1, base: 0.5, builds: 1, finishedMs: 1 } },
          },
        ],
        reserved: {},
      },
    }),
  });
  await expect(page.getByText("1 not run yet")).toBeVisible();
});

test("Settings holds the count, and accepts 0", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await openSettingsTab(page, "Features");
  const field = fieldRow(page, "Keep unnamed teams").getByRole("spinbutton");
  await expect(field).toHaveValue("10");
  await field.fill("0");
  await expect
    .poll(async () => {
      const saves = (await readInvokeLog(page)).filter((c) => c.command === "save_config");
      const last = saves.at(-1)?.args as
        { config?: { optimizer?: { unnamed_teams_kept?: number } } } | undefined;
      return last?.config?.optimizer?.unnamed_teams_kept;
    })
    .toBe(0);
});
