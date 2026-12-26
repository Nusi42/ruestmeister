/**
 * A Min or Max that names team-mates (F16), on the Stats tab.
 *
 * The field's own menu (right-click) offers "A number" and "More than a
 * champion ›": ticks for "Every team-mate" and each other member; ticking
 * turns the field into the team-mates' portraits (or "All") and the margin. Alone, the row is dimmed
 * with its reason. The hover reads the number the relation comes to; a
 * relation that closes a loop wears a warning mark and names the loop; and a
 * relation names the PLACE, so a champion put in that place takes it over.
 *
 * Made-up roster ids: the fixture's Kael (60) and Athel (61), and Elhain
 * (62) where a team of three is needed.
 */
import { expect, test, type Page } from "./fixtures";
import {
  DEFAULT_RESPONSES,
  byArg,
  heroRow,
  mockTauri,
  storeWithTeams,
  teamOf,
  learns,
  readInvokeLog,
} from "./tauri-mock";
import { pickTeamNamed } from "./picker";
import { runSubject } from "./run-subject";

const KAEL = 60;
const IDLE_STATUS = DEFAULT_RESPONSES.optimizer_status as Record<string, unknown>;
const ATHEL = 61;
const ELHAIN = 62;
const SPD = 3;
/** The hero list with Elhain's kind in it, so the third member has a name. */
const HEROES = [
  ...(DEFAULT_RESPONSES.hero_search as unknown[]),
  heroRow(1033, "Elhain", "Dark Elves", "magic", "rare"),
];

/** A stat row's settings with `over` on SPD. */
function statsWith(over: Record<string, unknown>) {
  return Array.from({ length: 8 }, (_, axis) => (axis === SPD ? over : {}));
}

/** A team; `kael`/`athel` (and `third`) are the members' team copies (null
 *  = none). */
function team(kael: unknown, athel: unknown, members = [KAEL, ATHEL], third: unknown = null) {
  const copies = [kael, athel, third];
  return teamOf(members, {
    name: "Speed pair",
    battle: { place: null },
    plan: {
      members: members.map((heroId, i) => ({ heroId, presetId: null, settings: copies[i] })),
      enemy: null,
      context: null,
      reserveTop: 1,
      autoEquip: false,
      tagId: null,
      autoTagOn: false,
      refreshSnapshot: false,
    },
  });
}

/** The account with this team and both champions' SPD on record: Kael 150,
 *  Athel 141. */
function store(t: unknown) {
  const dump = storeWithTeams(
    { t1: t },
    { champions: [{ id: ELHAIN, typeId: 1033, name: "Elhain" }] },
  ) as Record<string, unknown>;
  dump.bonuses = {
    heroes: {
      [KAEL]: { base: { Speed: 100 }, total: { Speed: 50 }, artifacts: {} },
      [ATHEL]: { base: { Speed: 100 }, total: { Speed: 41 }, artifacts: {} },
      [ELHAIN]: { base: { Speed: 100 }, total: { Speed: 62 }, artifacts: {} },
    },
  };
  dump.ui = { lastChampionId: KAEL };
  return dump;
}

async function openOptimizer(page: Page, dump: unknown) {
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, { overrides: { store_get: learns(dump), hero_search: HEROES } });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
}

/** The team on screen, with `name`'s member picked. */
async function openMember(page: Page, dump: unknown, nth: number, name: string) {
  await openOptimizer(page, dump);
  await pickTeamNamed(page, /Speed pair/);
  await page.getByRole("button", { name: `${name} ${name}`, exact: true }).click();
}

/** Escape closes the submenu, then the menu — one press each, once the one
 *  before has closed: a press during its fade goes to the menu on its way out,
 *  and the one that stays open hides the page from every role. */
async function closeMenus(page: Page) {
  // By attribute: a role query leaves out the menu under the open one.
  const menus = page.locator('[role="menu"]');
  for (let open = await menus.count(); open > 0; open--) {
    await page.keyboard.press("Escape");
    await expect(menus).toHaveCount(open - 1);
  }
}

/** The SPD row of the Stats table, and its Min cell. */
const spdRow = (page: Page) =>
  page.getByRole("row").filter({ has: page.getByRole("cell", { name: "SPD", exact: true }) });
const minCell = (page: Page) => spdRow(page).getByRole("cell").nth(2);

/** The last `store_save_teams` the page made: the team as stored. */
async function savedTeam(page: Page) {
  const log = await readInvokeLog(page);
  const saves = log.filter((c) => c.command === "store_save_teams");
  const last = saves[saves.length - 1]?.args as
    | {
        teams?: {
          teams: Record<
            string,
            {
              plan: {
                members: {
                  heroId: number;
                  settings: {
                    stats: { minRel?: { mates: number[] | "all"; by: number } | null }[];
                  } | null;
                }[];
              };
              order: number[];
            }
          >;
        };
      }
    | undefined;
  return last?.teams?.teams.t1 ?? null;
}

test("a Min names a team-mate from the field's menu", async ({ page }) => {
  await openMember(page, store(team(null, null)), 1, "Kael");
  await minCell(page).getByRole("spinbutton").click({ button: "right" });
  const menu = page.getByRole("menu");
  await expect(menu).toContainText("SPD Min");
  await expect(menu.getByRole("menuitem", { name: /A number/ })).toBeVisible();
  await menu.getByRole("menuitem", { name: /More than a champion/ }).click();
  // The submenu lists the team-mate with the value it would read.
  const mate = page.getByRole("menuitem", { name: /Athel/ });
  await expect(mate).toContainText("SPD now 141");
  await mate.click();
  // A tick keeps the list open; Escape closes it, then the menu.
  await closeMenus(page);

  // The field holds the team-mate now: portrait and the margin, +1.
  const plate = minCell(page).getByRole("button", { name: /Min: Athel \+1/ });
  await expect(plate).toBeVisible();
  await expect(plate).toContainText("+1");
  await expect
    .poll(async () => {
      const t = await savedTeam(page);
      return t?.plan.members.find((m) => m.heroId === KAEL)?.settings?.stats[SPD].minRel?.mates;
    })
    .toEqual([ATHEL]);

  // Its menu: the margin, the reading, and the way back to a number.
  await plate.click();
  const relMenu = page.getByRole("menu");
  await expect(relMenu).toContainText("More by");
  await expect(relMenu).toContainText("Min 142");
  await expect(relMenu).toContainText(/Leader auras and blessings/);
  await relMenu.getByRole("menuitem", { name: /Back to a number/ }).click();
  await expect(minCell(page).getByRole("spinbutton")).toHaveValue("142");
});

test("alone, the relation is not offered and says why", async ({ page }) => {
  await openOptimizer(page, store(team(null, null)));
  // Single-champion mode: Kael on screen, no team.
  await minCell(page).getByRole("spinbutton").click({ button: "right" });
  const row = page.getByRole("menuitem", { name: /More than a champion/ });
  await expect(row).toBeVisible();
  await expect(row).toBeDisabled();
  await expect(row).toContainText("Only in a team");
});

test("the field's hover reads the number the relation comes to", async ({ page }) => {
  const kael = { stats: statsWith({ minRel: { mate: ATHEL, by: 10, unit: "flat", at: 1 } }) };
  await openMember(page, store(team(kael, null)), 1, "Kael");
  const plate = minCell(page).getByRole("button", { name: /Min: Athel \+10/ });
  await expect(plate).toContainText("+10");
  await plate.hover();
  const tip = page.getByRole("tooltip").filter({ hasText: "Min: Athel +10" });
  await expect(tip).toBeVisible();
  // Both run in this team run: the number is what it comes to on Athel's SPD now.
  await expect(tip).toContainText("Both run in this team run.");
  await expect(tip).toContainText("With the SPD of Athel now (141): Min 151.");
  // The team-mate's name is a name: the name look, apart from the sentence.
  const athel = tip.getByText("Athel", { exact: true }).last();
  expect(
    Number(await athel.evaluate((el) => getComputedStyle(el).fontWeight)),
  ).toBeGreaterThanOrEqual(600);
});

test("a relation that closes a loop is marked and named", async ({ page }) => {
  // Kael above Athel, set first; Athel above Kael, set last: Athel's is ignored.
  const kael = { stats: statsWith({ minRel: { mate: ATHEL, by: 1, unit: "flat", at: 1 } }) };
  const athel = { stats: statsWith({ minRel: { mate: KAEL, by: 1, unit: "flat", at: 2 } }) };
  await openMember(page, store(team(kael, athel)), 2, "Athel");
  const plate = minCell(page).getByRole("button", { name: /Min: Kael \+1/ });
  await expect(plate).toHaveAttribute("data-warn", "");
  await plate.hover();
  await expect(page.getByRole("tooltip").filter({ hasText: "Min: Kael" })).toContainText(
    "Athel > Kael > Athel can never hold. This relation was set last, so the run ignores it.",
  );
  // Kael's own relation stands: no mark there.
  await page.getByRole("button", { name: "Kael Kael", exact: true }).click();
  const kaelPlate = minCell(page).getByRole("button", { name: /Min: Athel \+1/ });
  await expect(kaelPlate).toBeVisible();
  await expect(kaelPlate).not.toHaveAttribute("data-warn");
});

test("a relation follows its place: emptied it is unset, filled it names the newcomer", async ({
  page,
}) => {
  // Kael's Min names a member this account does not own (a placeholder,
  // as an imported team leaves her).
  const kael = { stats: statsWith({ minRel: { mate: -2, by: 5, unit: "flat", at: 1 } }) };
  const t = team(kael, null, [KAEL, -2]) as Record<string, unknown>;
  t.absent = { "-2": { typeId: 7770, name: "Arbiter", champ: null } };
  await openMember(page, store(t), 1, "Kael");
  const gone = minCell(page).getByRole("button", { name: "Champion no longer here" });
  await expect(gone).toBeVisible();
  await gone.hover();
  await expect(
    page.getByRole("tooltip").filter({ hasText: "Champion no longer here" }),
  ).toContainText("The Min counts as unset");

  // Athel takes the place on the Teams page: the relation is theirs now.
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByText("Speed pair").first().click();
  await page.getByRole("button", { name: "Replace…" }).click();
  await page.getByRole("dialog").getByText("Athel").first().click();
  await expect
    .poll(async () => {
      const saved = await savedTeam(page);
      return saved?.plan.members.find((m) => m.heroId === KAEL)?.settings?.stats[SPD].minRel?.mates;
    })
    .toEqual([ATHEL]);

  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("button", { name: "Kael Kael", exact: true }).click();
  await expect(minCell(page).getByRole("button", { name: /Min: Athel \+5/ })).toBeVisible();
});

test("a team run holds the member who runs second to the first one's new build", async ({
  page,
}) => {
  // Kael's Min names Athel, +10. Kael runs first and reaches 362 SPD, so
  // Athel's run is held to at most 352: the relation's other side.
  const kael = {
    ehpPriority: 100,
    stats: statsWith({ minRel: { mate: ATHEL, by: 10, unit: "flat", at: 1 } }),
  };
  const athel = { ehpPriority: 100 };
  const run = {
    accountId: "test-social-1",
    championId: KAEL,
    elapsedMs: 1200,
    outcome: {
      builds: [
        {
          score: 1,
          totals: [1000, 0, 0, 362, 0, 0, 0, 0],
          piece_ids: [9001],
          sets: [],
          damage: null,
        },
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
  // Athel's build stays under the bound: 340 SPD.
  const athelRun = structuredClone({ ...run, championId: ATHEL });
  athelRun.outcome.builds[0].totals = [1000, 0, 0, 340, 0, 0, 0, 0];
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, {
    overrides: {
      store_get: learns(store(team(kael, athel))),
      // Each member's run answers as theirs.
      optimizer_run_account: byArg("championId", {
        [KAEL]: run,
        [ATHEL]: athelRun,
      }),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await pickTeamNamed(page, /Speed pair/);
  await runSubject(page);

  const runs = async () =>
    (await readInvokeLog(page))
      .filter((c) => c.command === "optimizer_run_account")
      .map((c) => ({
        id: c.args.championId as number,
        spd: (c.args.settings as { stats: { min: number | null; max: number | null }[] }).stats[
          SPD
        ],
      }));
  await expect.poll(async () => (await runs()).length).toBe(2);
  const [first, second] = await runs();
  // Kael first, free of the relation (Athel had no build yet)…
  expect(first.id).toBe(KAEL);
  expect(first.spd.min).toBeNull();
  // …then Athel, held below Kael's fresh 362 by the margin.
  expect(second.id).toBe(ATHEL);
  expect(second.spd.max).toBe(352);

  // Athel's Results band says what the run held them to, and from where.
  await page.getByRole("button", { name: "Athel Athel", exact: true }).click();
  await page.getByRole("tab", { name: /^Results/ }).click();
  await expect(page.getByText("SPD Max 352: 10 from Kael 362 in this run")).toBeVisible();

  // The build's SPD cell says how far it clears the bound, and which bound.
  const cell = page.locator("[data-team-bound]");
  await expect(cell).toHaveCount(1);
  await cell.hover();
  const tip = page.getByRole("tooltip").filter({ hasText: "less than the Max" });
  await expect(tip).toContainText("12 less than the Max");
  // SPD to two decimals heads the same plate (F19): one hover, not two.
  await expect(tip).toContainText("340.00");
  await expect(tip).toContainText("SPD Max 352: 10 from Kael 362 in this run");
});

test("a team member's result adopted after a reload keeps its team bounds", async ({ page }) => {
  // The queue saved the bounds before Athel's search started; the webview
  // then reloaded, and the backend hands the finished search back.
  const bound = {
    axis: SPD,
    kind: "max",
    value: 352,
    mate: KAEL,
    mateValue: 362,
    from: "run",
    theirs: true,
    by: 10,
    unit: "flat",
  };
  const kael = { stats: statsWith({ minRel: { mate: ATHEL, by: 10, unit: "flat", at: 1 } }) };
  const dump = store(team(kael, { ehpPriority: 100 })) as Record<string, unknown>;
  dump.ui = { lastChampionId: ATHEL, lastTeamId: "t1" };
  dump.optimizerQueue = {
    entries: [],
    reserved: {},
    held: {},
    liveBounds: { heroId: ATHEL, bounds: [bound] },
  };
  const result = {
    accountId: "test-social-1",
    championId: ATHEL,
    elapsedMs: 1200,
    inputDigest: "ran-with-bounds",
    outcome: {
      builds: [
        {
          score: 1,
          totals: [1000, 0, 0, 340, 0, 0, 0, 0],
          piece_ids: [9001],
          sets: [],
          damage: null,
        },
      ],
      evaluated: 1,
      checked: 1,
      complete: true,
      covered: 1,
      reduction: [],
    },
    pool: { owned: 2, total: 2 },
    currentDamage: null,
    currentScore: 0.5,
  };
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, {
    overrides: {
      store_get: learns(dump),
      optimizer_status: { ...IDLE_STATUS, result },
      // Today's digest of the run's settings WITH its bounds is the run's own.
      optimizer_input_digest: "ran-with-bounds",
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("tab", { name: /^Results/ }).click();
  await expect(page.getByText("SPD Max 352: 10 from Kael 362 in this run")).toBeVisible();
  // The stored run carries them…
  await expect
    .poll(async () =>
      (await readInvokeLog(page)).some(
        (c) =>
          c.command === "store_save_run" &&
          (c.args.run as { teamBounds?: unknown[] }).teamBounds?.length === 1,
      ),
    )
    .toBe(true);
  // …its digest is asked with the bound in the settings…
  await expect
    .poll(async () =>
      (await readInvokeLog(page)).some(
        (c) =>
          c.command === "optimizer_input_digest" &&
          (c.args.settings as { stats: { max: number | null }[] }).stats[SPD].max === 352,
      ),
    )
    .toBe(true);
  // …so the band does not read as moved inputs.
  await expect(page.getByText(/changed since/i)).toHaveCount(0);
});

/** A finished run's reply with one build at `spd` SPD, for `championId`. */
function runAt(championId: number, spd: number) {
  return {
    accountId: "test-social-1",
    championId,
    elapsedMs: 1200,
    outcome: {
      builds: [
        {
          score: 1,
          totals: [1000, 0, 0, spd, 0, 0, 0, 0],
          piece_ids: [9000 + championId],
          sets: [],
          damage: null,
        },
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
}

test("a Min names two team-mates, then every team-mate, from the ticks", async ({ page }) => {
  await openMember(page, store(team(null, null, [KAEL, ATHEL, ELHAIN])), 1, "Kael");
  await minCell(page).getByRole("spinbutton").click({ button: "right" });
  await page.getByRole("menuitem", { name: /More than a champion/ }).click();
  // Ticks: several picked in one visit — both pressed before the menu draws
  // again, as a quick hand (or a busy machine) does. The second tick must
  // keep the first.
  await page.getByRole("menuitem", { name: /Elhain/ }).waitFor();
  await page.evaluate(() => {
    const item = (name: string) =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((e) =>
        e.textContent?.includes(name),
      )!;
    item("Athel").click();
    item("Elhain").click();
  });
  await closeMenus(page);

  // At rest: both portraits and the margin, in the field's own frame.
  const plate = minCell(page).getByRole("button", { name: /Min: 2 members \+1/ });
  await expect(plate).toContainText("+1");
  await expect(plate.locator("[data-portrait]")).toHaveCount(2);
  await expect
    .poll(async () => {
      const t = await savedTeam(page);
      return t?.plan.members.find((m) => m.heroId === KAEL)?.settings?.stats[SPD].minRel?.mates;
    })
    .toEqual([ATHEL, ELHAIN]);
  // The hover names the one that sets the bound: Elhain, the faster.
  await plate.hover();
  await expect(page.getByRole("tooltip").filter({ hasText: "Min: 2 members +1" })).toContainText(
    "With the SPD of Elhain now (162): Min 163.",
  );

  // Every team-mate: the word stands where the portraits stood.
  await plate.click();
  await page.getByRole("menuitem", { name: /More than 2 members/ }).click();
  await page.getByRole("menuitem", { name: /All members/ }).click();
  await closeMenus(page);
  const every = minCell(page).getByRole("button", { name: /Min: all members \+1/ });
  await expect(every).toContainText("All");
  await expect(every).toContainText("+1");
  await expect
    .poll(async () => {
      const t = await savedTeam(page);
      return t?.plan.members.find((m) => m.heroId === KAEL)?.settings?.stats[SPD].minRel?.mates;
    })
    .toBe("all");
});

test("fastest in the team: the run reads the highest team-mate, and the band names them", async ({
  page,
}) => {
  // Kael runs LAST, so Athel (241) and Elhain (262) are already built.
  const kael = {
    ehpPriority: 100,
    stats: statsWith({ minRel: { mates: "all", by: 1, unit: "flat", at: 1 } }),
  };
  const mate = { ehpPriority: 100 };
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, {
    overrides: {
      store_get: learns(store(team(mate, mate, [ATHEL, ELHAIN, KAEL], kael))),
      hero_search: HEROES,
      optimizer_run_account: byArg("championId", {
        [ATHEL]: runAt(ATHEL, 241),
        [ELHAIN]: runAt(ELHAIN, 262),
        [KAEL]: runAt(KAEL, 270),
      }),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await pickTeamNamed(page, /Speed pair/);
  await runSubject(page);

  const kaelRun = async () =>
    (await readInvokeLog(page))
      .filter((c) => c.command === "optimizer_run_account" && c.args.championId === KAEL)
      .map((c) => (c.args.settings as { stats: { min: number | null }[] }).stats[SPD].min);
  await expect.poll(async () => (await kaelRun()).length).toBe(1);
  expect((await kaelRun())[0]).toBe(263);

  await page.getByRole("button", { name: "Kael Kael", exact: true }).click();
  await page.getByRole("tab", { name: /^Results/ }).click();
  await expect(
    page.getByText("SPD Min 263: Elhain 262 +1 from this run, the highest of 2"),
  ).toBeVisible();
});
