/**
 * The Optimizer's Stats and Results tabs around the gear a build is read
 * against.
 *
 * Stats: the damage block says "None" while no run uses damage, and its skill
 * comes back once the priority is raised. Results: up to three reference
 * rows, the gear worn now, the gear the team saved, and the gear it had saved
 * before it was saved over while she is queued (kept with her queue entry),
 * while that differs. A ranked build that IS one
 * of them carries that row's mark instead, and the row goes away; one gear
 * can match several builds, and one build both gears.
 *
 * Demo account: made-up ids.
 */
import { expect, test, type Page } from "./fixtures";
import {
  byArg,
  DEFAULT_RESPONSES,
  defaultConfigForTest,
  emitTauriEvent,
  mockTauri,
} from "./tauri-mock";
import { OPTIMIZER_DONE_EVENT, type OptimizerRunResult } from "../../src/api";
import { OPTIMIZER_TOP_EVENT } from "../../src/appEvents";
import {
  DEMO_ACCOUNT_ID,
  DEMO_ACCOUNT_VIEW,
  DEMO_CHAMPIONS,
  DEMO_GEAR,
  demoArenaLog,
  demoBoard,
  demoClock,
  demoHeroSearch,
  demoHeroStats,
  demoKits,
  demoRun,
  demoStore,
  demoTeams,
} from "./demo-account";

test.use({ colorScheme: "dark" });

const id = DEMO_CHAMPIONS.find((c) => c.hero.id - (c.hero.id % 10) === 6200)!.id;
const stat = (priority: number, min: number | null = null) => ({
  priority,
  min,
  max: null,
  cap: null,
  withBuffs: false,
});
const skill = (i: number, skillId: number, name: string, q: number) => ({
  kitIndex: i,
  form: 1,
  active: true,
  maxLevel: 5,
  level: 5,
  booked: 5,
  books: [],
  rotation: null,
  skillId,
  name,
  description: null,
  formulas: [`${q}*ATK`],
  axes: [1, 6, 7],
  partial: false,
  linear: { c0: 0, coeff: [0, q, 0, 0, 0, 0, 0, 0] },
  reason: null,
  unresolvedFormula: [],
  unresolvedCondition: [],
});
const run = demoRun(id);
const dmg = (t: number[]) => Math.round(t[1]! * 4.6 * (1 + Math.min(1, t[6]!) * t[7]!));
const builds = run.builds
  .map((b) => ({ ...b, damage: dmg(b.totals) }))
  .sort((a, b) => b.damage - a.damage)
  .map((b, _, all) => ({ ...b, score: b.damage / all[0]!.damage }));
const worn = Object.fromEntries(
  DEMO_GEAR.filter((p) => p.heroId === id).map((p) => [String(p.kindId), p.id]),
);
const gearOf = (b: { piece_ids: number[] }) =>
  Object.fromEntries(b.piece_ids.map((p, i) => [String(i + 1), p]));

type O = {
  unused?: boolean;
  worn?: number[];
  saved?: "own" | "worn" | "gone" | number;
  /** A stored run, and the copy of her saved gear from before kept with
   *  her queue entry: another gear, the saved one, rank `n`'s, or none
   *  (`absent`: the run carries one of its own, as stored before the copy
   *  moved to the queue — it makes no row). */
  before?: "other" | "same" | "absent" | number;
};
async function boot(page: Page, o: O) {
  await page.setViewportSize({ width: 1600, height: 960 });
  const config = defaultConfigForTest();
  const sync = DEFAULT_RESPONSES.store_sync as Record<string, unknown>;
  const now = await demoClock(page);
  const store = demoStore() as Record<string, unknown>;
  const teams = demoTeams() as unknown as {
    teams: Record<string, { order: number[]; entries: unknown }>;
  };
  const list = builds.slice(0, 11);
  const wornIds = Object.values(worn) as number[];
  for (const i of o.worn ?? [])
    list[i] = {
      ...list[i]!,
      piece_ids: wornIds,
      ascends: [],
      shapes: [],
      setup: i % 2,
    } as (typeof list)[number];
  const own = { ...builds[11]!, score: 0.71, damage: Math.round(builds[0]!.damage * 0.71) };
  const savedBuild =
    typeof o.saved === "number"
      ? list[o.saved]!
      : o.saved === "worn"
        ? { ...own, piece_ids: wornIds }
        : own;
  // Her own saved gear with its first piece swapped for the one she wears:
  // gear neither worn, saved now nor ranked.
  const other = {
    ...own,
    score: 0.66,
    damage: Math.round(builds[0]!.damage * 0.66),
    piece_ids: [worn["1"]!, ...own.piece_ids.slice(1)],
  };
  const t0 = teams.teams["demo-arena"];
  if (!t0.order.includes(id)) t0.order = [id, ...t0.order.slice(0, 3)];
  const gear: Record<string, number> = gearOf(savedBuild);
  let kept: Record<string, unknown> | undefined;
  if (o.saved === "gone") {
    // A piece sold since: the team kept how it looked.
    gear["1"] = 990_001;
    kept = {
      "990001": {
        slot: 1,
        set: 1,
        rank: 6,
        rarity: 5,
        level: 16,
        ascendLevel: 0,
        requiredFaction: 0,
        mainKey: "1:flat",
        lines: [{ stat: 1, flat: true, value: 2000, rolls: 0, glyph: 0, myth: 0, kind: "primary" }],
        anomalous: [],
      },
    };
  }
  t0.entries = Object.fromEntries(
    t0.order.map((h: number) => [
      String(h),
      { savedAt: 1, gear: h === id && o.saved != null ? gear : {}, pieces: kept },
    ]),
  );
  const settings = {
    stats: [stat(0), stat(0), stat(0), stat(40, 230), stat(0), stat(0, 200), stat(0), stat(0)],
    ehpPriority: 0,
    damage: { priority: o.unused ? 0 : 100, skillTypeId: 62003, critMode: "avg", rotation: null },
  };
  const atStart =
    o.before === "other"
      ? gearOf(other)
      : o.before === "same"
        ? gear
        : typeof o.before === "number"
          ? gearOf(list[o.before]!)
          : null;
  const runs =
    o.before == null
      ? {}
      : {
          runs: {
            [id]: {
              championId: id,
              builds: list,
              complete: true,
              stoppedConverged: false,
              currentDamage: Math.round(builds[0]!.damage * 0.78),
              currentScore: 0.78,
              potentials: null,
              settings,
              finishedMs: now - 600_000,
              elapsedSeconds: 41,
              ...(o.before === "absent" ? { savedAtStart: { gear: gearOf(other) } } : {}),
            },
          },
          optimizerQueue: {
            entries: [
              {
                id: "e1",
                kind: "single",
                state: "done",
                heroId: id,
                presetId: null,
                teamCopy: null,
                group: "gear",
                reserveTop: 1,
                outcome: null,
                skipped: false,
              },
            ],
            groups: ["gear"],
            savedBefore: atStart
              ? [{ entryId: "e1", teamId: "demo-arena", heroId: id, gear: atStart }]
              : [],
          },
        };
  await mockTauri(page, {
    overrides: {
      get_config: {
        ...config,
        about: { ...config.about, seen_version: DEFAULT_RESPONSES.app_version },
      },
      store_get: {
        ...store,
        teams,
        ui: {
          ...(store.ui ?? {}),
          lastChampionId: id,
          ...(o.saved != null ? { lastTeamId: "demo-arena" } : {}),
        },
        settings: { [id]: settings },
        ...runs,
      },
      store_accounts: [
        {
          account_id: DEMO_ACCOUNT_ID,
          label: DEMO_ACCOUNT_VIEW.name,
          last_sync_ms: Date.now() - 60_000,
          artifacts: DEMO_GEAR.length,
          champions: DEMO_CHAMPIONS.length,
        },
      ],
      account_view: DEMO_ACCOUNT_VIEW,
      store_sync: { ...sync, account_id: DEMO_ACCOUNT_ID, label: DEMO_ACCOUNT_VIEW.name },
      account_board: demoBoard(),
      hero_search: demoHeroSearch(),
      hero_stats: demoHeroStats(),
      hero_kit: byArg("typeId", demoKits()),
      store_load_family: byArg("family", { arenaLog: demoArenaLog(now) }),
      optimizer_stat_ceilings: {
        values: [92400, 7350, 4980, 341, 512, 566, 1, 3.24],
        ehp: 214_000,
        ehpLowerBound: true,
        complete: true,
      },
      optimizer_skill_profile: [
        skill(0, 62001, "Shatterbolt", 3.9),
        skill(1, 62002, "Hailburn", 5.2),
        skill(2, 62003, "Cyan Slash", 6.6),
      ],
      optimizer_retotal_builds: {
        // In the order asked: the saved gear, then the gear saved before.
        builds: [savedBuild, other],
        currentDamage: Math.round(builds[0]!.damage * 0.78),
      },
    },
  });
  await page.goto("/");
  await expect(page.getByRole("navigation").first()).toBeVisible();
  await page.getByRole("button", { name: "Optimizer", exact: true }).first().click();
  await expect(page.getByRole("tab", { name: "Stats", exact: true })).toBeVisible();
  return list;
}
const tab = (page: Page, name: RegExp) => page.getByRole("tab", { name }).first().click();
async function land(page: Page, list: typeof builds) {
  await emitTauriEvent(page, OPTIMIZER_DONE_EVENT, {
    accountId: DEMO_ACCOUNT_ID,
    championId: id,
    elapsedMs: 41_000,
    outcome: {
      builds: list,
      evaluated: 48_200_000,
      checked: 9_100_000,
      complete: true,
      reduction: [],
    },
    pool: DEFAULT_RESPONSES.optimizer_pool_preview,
    currentDamage: Math.round(builds[0]!.damage * 0.78),
    currentScore: 0.78,
    potentials: { stats: Array(18).fill(1), ehp: 1, damage: 1 },
  } as unknown as OptimizerRunResult);
  await expect(page.getByRole("tab", { name: /^Results \(11\)/ })).toBeVisible();
}
async function results(page: Page, o: O) {
  const list = await boot(page, o);
  await tab(page, /^Results/);
  await land(page, list);
  return page.locator("table tbody tr");
}
const WORN_MARK = "Current gear";
const SAVED_MARK = "Saved gear of Arena speed";
const BEFORE_MARK = "Saved gear of Arena speed before it changed";
/** The ranked rows carrying a mark, by rank. */
const marked = async (page: Page, name: string) => {
  const rows = page.locator("table tbody tr");
  const out: number[] = [];
  for (let i = 0; i < (await rows.count()); i++)
    if ((await rows.nth(i).getByRole("img", { name, exact: true }).count()) > 0)
      out.push(Number((await rows.nth(i).locator("td").nth(1).textContent())?.trim()));
  return out;
};

test("unused damage reads None, and raising its priority brings the skill back", async ({
  page,
}) => {
  await boot(page, { unused: true });
  await tab(page, /^Stats$/);
  const picker = page.getByRole("combobox").filter({ hasText: /None|Cyan Slash/ });
  await expect(picker).toHaveText("None");
  // It only LOOKS unused: both controls still take a pick.
  await expect(picker).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: "Never", exact: true })).toBeEnabled();
  await page.getByText("None", { exact: true }).hover();
  await expect(page.getByRole("tooltip")).toContainText("This run doesn't use damage yet.");
  // The first slider is Damage's own.
  await page.getByRole("slider").first().focus();
  await page.keyboard.press("End");
  await expect(picker).toHaveText("A3 · Cyan Slash");
});

test("picking a skill from None turns damage on at full priority", async ({ page }) => {
  await boot(page, { unused: true });
  await tab(page, /^Stats$/);
  const damage = page.getByRole("slider").first();
  // A crit reading is stored, but it does not turn damage on.
  await page.getByRole("button", { name: "Always", exact: true }).click();
  await expect(damage).toHaveAttribute("aria-valuenow", "0");
  const picker = page.getByRole("combobox").filter({ hasText: /None|Hailburn/ });
  await picker.click();
  await page.getByRole("option", { name: /Hailburn/ }).click();
  await expect(picker).toHaveText("A2 · Hailburn");
  await expect(damage).toHaveAttribute("aria-valuenow", "100");
});

test("each crit reading and both damage headings explain themselves", async ({ page }) => {
  await boot(page, {});
  await tab(page, /^Stats$/);
  await page.getByRole("button", { name: "Always", exact: true }).hover();
  await expect(page.getByRole("tooltip")).toHaveText(
    "The app assumes this skill always crits, whatever the C.RATE.",
  );
  for (const head of ["Skill", "Critical hit"]) {
    const cell = page.getByRole("columnheader", { name: head, exact: true });
    await expect(cell.locator("svg")).toHaveCount(1);
  }
});

test("the enemy's heading stays clear of Current in a narrow window", async ({ page }) => {
  await boot(page, {});
  await tab(page, /^Stats$/);
  await page.setViewportSize({ width: 900, height: 960 });
  // The table lays out again after the resize: poll until both headings
  // stand and are measured on the narrow layout.
  const current = page.getByRole("columnheader", { name: /^Current/ }).filter({ visible: true });
  const enemy = page.getByRole("columnheader", { name: /^Custom enemy/ }).filter({ visible: true });
  await expect
    .poll(async () => {
      const [c, e] = [await current.first().boundingBox(), await enemy.first().boundingBox()];
      // Under 900: the narrow layout, not the wide one before it.
      return c != null && e != null && e.x < 900 && e.x >= c.x + c.width - 1;
    })
    .toBe(true);
});

test("unused damage still shows the Damage column on the Results tab", async ({ page }) => {
  await results(page, { unused: true, saved: "own" });
  await expect(page.getByRole("columnheader", { name: /^Damage/ })).toHaveCount(1);
});

test("with nothing matching, Current and Saved stand above the results", async ({ page }) => {
  const rows = await results(page, { saved: "own" });
  await expect(rows.nth(0).getByRole("img", { name: "Current", exact: true })).toBeVisible();
  await expect(rows.nth(1).getByRole("img", { name: "Saved", exact: true })).toBeVisible();
  await expect(rows.nth(2).locator("td").nth(1)).toHaveText("1");
  expect(await marked(page, WORN_MARK)).toEqual([]);
  expect(await marked(page, SAVED_MARK)).toEqual([]);
});

test("one gear matching several builds marks each, and its row goes", async ({ page }) => {
  const rows = await results(page, { saved: "own", worn: [1, 4, 6] });
  await expect(rows.nth(0).getByRole("img", { name: "Saved", exact: true })).toBeVisible();
  await expect(
    page.locator("table tbody").getByRole("img", { name: "Current", exact: true }),
  ).toHaveCount(0);
  expect(await marked(page, WORN_MARK)).toEqual([2, 5, 7]);
});

test("the saved gear matching a build marks it instead of its row", async ({ page }) => {
  const rows = await results(page, { saved: 4 });
  await expect(rows.nth(0).getByRole("img", { name: "Current", exact: true })).toBeVisible();
  await expect(
    page.locator("table tbody").getByRole("img", { name: "Saved", exact: true }),
  ).toHaveCount(0);
  expect(await marked(page, SAVED_MARK)).toEqual([5]);
});

test("both gears on one build: two marks, and no rows above", async ({ page }) => {
  const rows = await results(page, { saved: "worn", worn: [2] });
  await expect(rows.nth(0).locator("td").nth(1)).toHaveText("1");
  expect(await marked(page, WORN_MARK)).toEqual([3]);
  expect(await marked(page, SAVED_MARK)).toEqual([3]);
});

test("worn and saved alike with no match share one row", async ({ page }) => {
  const rows = await results(page, { saved: "worn" });
  await expect(rows.nth(0).getByRole("img", { name: "Current", exact: true })).toBeVisible();
  await expect(rows.nth(0).getByRole("img", { name: "Saved", exact: true })).toBeVisible();
  await expect(rows.nth(1).locator("td").nth(1)).toHaveText("1");
});

test("a saved piece that is gone keeps the row and says so", async ({ page }) => {
  const rows = await results(page, { saved: "gone" });
  await expect(rows.nth(1).getByRole("img", { name: "Saved", exact: true })).toBeVisible();
  await rows.nth(1).getByRole("img", { name: "Saved", exact: true }).hover();
  await expect(page.getByRole("tooltip")).toContainText("no longer on the account");
});

test("a champion without a team has only her current gear", async ({ page }) => {
  const rows = await results(page, {});
  await expect(rows.nth(0).getByRole("img", { name: "Current", exact: true })).toBeVisible();
  await expect(
    page.locator("table tbody").getByRole("img", { name: "Saved", exact: true }),
  ).toHaveCount(0);
});

test("a run in progress keeps the Damage column and the table's width", async ({ page }) => {
  // The last run on screen did not use damage; this one does. Both show it.
  await results(page, { saved: "own", unused: true });
  const damageHead = page.getByRole("columnheader", { name: /^Damage/ });
  await expect(damageHead).toHaveCount(1);
  await tab(page, /^Stats$/);
  await page.getByRole("slider").first().focus();
  await page.keyboard.press("End");
  await tab(page, /^Results/);
  const tableWidth = () =>
    page
      .locator("table")
      .first()
      .evaluate((t) => t.getBoundingClientRect().width);
  const before = await tableWidth();
  // Mid-run: the best builds so far, their damage not counted yet.
  await emitTauriEvent(page, OPTIMIZER_TOP_EVENT, {
    accountId: DEMO_ACCOUNT_ID,
    championId: id,
    evaluated: 1_000,
    checked: 500,
    builds: builds.slice(0, 3).map((b) => ({ ...b, damage: null })),
    currentDamage: null,
    currentScore: 0.78,
  });
  // The live builds join the ones on screen.
  await expect(page.getByRole("tab", { name: /^Results \(14\)/ })).toBeVisible();
  await expect(damageHead).toBeVisible();
  // The live builds changed no column: the table is as wide as it was. It
  // may be wider than its pane (it scrolls sideways in it), but never
  // stretches the card or the page.
  expect(await tableWidth()).toBe(before);
  const pageFits = await page.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
  expect(pageFits).toBe(true);
});

/** A stored run on screen, as after an app start. */
async function stored(page: Page, o: O) {
  await boot(page, o);
  await tab(page, /^Results/);
  await expect(page.getByRole("tab", { name: /^Results \(11\)/ })).toBeVisible();
  return page.locator("table tbody tr");
}

test("saved gear saved over while queued keeps the gear from before", async ({ page }) => {
  const rows = await stored(page, { saved: "own", before: "other" });
  await expect(rows.nth(0).getByRole("img", { name: "Current", exact: true })).toBeVisible();
  await expect(rows.nth(1).getByRole("img", { name: "Saved", exact: true })).toBeVisible();
  await expect(rows.nth(2).getByRole("img", { name: "Saved before", exact: true })).toBeVisible();
  await expect(rows.nth(3).locator("td").nth(1)).toHaveText("1");
  await rows.nth(2).getByRole("img", { name: "Saved before", exact: true }).hover();
  await expect(page.getByRole("tooltip")).toContainText(
    "The team's saved gear changed while this champion was in the run queue.",
  );
});

test("the gear saved before the run matching a build marks it", async ({ page }) => {
  await stored(page, { saved: "own", before: 4 });
  await expect(
    page.locator("table tbody").getByRole("img", { name: "Saved before", exact: true }),
  ).toHaveCount(0);
  expect(await marked(page, BEFORE_MARK)).toEqual([5]);
});

test("a copy equal to the saved gear adds no row", async ({ page }) => {
  const rows = await stored(page, { saved: "own", before: "same" });
  await expect(rows.nth(1).getByRole("img", { name: "Saved", exact: true })).toBeVisible();
  await expect(rows.nth(2).locator("td").nth(1)).toHaveText("1");
  await expect(
    page.locator("table tbody").getByRole("img", { name: "Saved before", exact: true }),
  ).toHaveCount(0);
});

test("a run's own gear from its start shows no such row", async ({ page }) => {
  const rows = await stored(page, { saved: "own", before: "absent" });
  await expect(rows.nth(0).getByRole("img", { name: "Current", exact: true })).toBeVisible();
  await expect(rows.nth(1).getByRole("img", { name: "Saved", exact: true })).toBeVisible();
  await expect(rows.nth(2).locator("td").nth(1)).toHaveText("1");
  await expect(
    page.locator("table tbody").getByRole("img", { name: "Saved before", exact: true }),
  ).toHaveCount(0);
});
