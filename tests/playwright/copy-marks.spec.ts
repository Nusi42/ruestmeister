/**
 * Copies of one champion are told apart the same way everywhere: a fixed
 * number in the name, and on a portrait only where no name stands beside it
 * (`src/copyMarks.ts`, `src/copyBadge.tsx`).
 *
 * `COPY_SHOTS=<folder>` also writes a picture of each screen there.
 */
import { expect, test, type Page } from "./fixtures";
import { openPage, openSettingsTab } from "./nav";
import { SUBJECT_BUTTON } from "./picker";
import {
  byArg,
  DEFAULT_RESPONSES,
  defaultConfigForTest,
  mockTauri,
  readInvokeLog,
} from "./tauri-mock";
import {
  DEMO_ACCOUNT_ID,
  DEMO_ACCOUNT_VIEW,
  DEMO_CHAMPIONS,
  DEMO_GEAR,
  demoChampionId,
  demoGameHeroSearch,
  demoHeroStats,
  demoKits,
  demoStore,
  demoTeams,
} from "./demo-account";

const OUT = process.env.COPY_SHOTS;
test.use({ viewport: { width: 1600, height: 960 }, colorScheme: "dark" });

type Row = { id: number; typeId: number; marker: number; grade: number } & Record<string, unknown>;
const KAEL = demoChampionId(1510);
const KAEL_WEAK = 901;
const KAEL_RESERVE = 902;
const ARBITER = demoChampionId(3560);
const ARBITER_SECOND = 903;

/** The demo account with three Kaels (one in the reserve vault) and two
 *  Arbiters. The team fields the WEAKER Kael
 *  first, so her place (1st) and her number (II) differ. */
function store() {
  const base = demoStore();
  const rows = (base.champions as { champions: Row[] }).champions;
  const of = (id: number) => rows.find((r) => r.id === id)!;
  const copy = (id: number, from: number, more: Partial<Row>) => ({
    ...of(from),
    id,
    artifacts: [],
    relic: undefined,
    ...more,
  });
  const teams = demoTeams() as unknown as {
    teams: Record<
      string,
      {
        order: number[];
        entries: Record<string, unknown>;
        battle: { plan: Record<string, unknown>[] };
      }
    >;
  };
  const team = teams.teams["demo-cb"]!;
  team.order = [KAEL_WEAK, team.order[1]!, team.order[2]!, team.order[3]!, KAEL];
  team.entries = Object.fromEntries(team.order.map((id) => [String(id), { savedAt: 1, gear: [] }]));
  const kael = DEMO_CHAMPIONS.find((c) => c.id === KAEL)!.hero;
  const cast = (id: string, nth: number, slot: number) => ({
    kind: "cast",
    id,
    champ: { type_id: kael.id, name: kael.name, nth },
    skill: kael.kit[slot]!,
    target: { t: "gameDefault" },
  });
  team.battle.plan = [cast("k1", 1, 1), cast("k2", 2, 2), ...team.battle.plan];
  return {
    ...base,
    teams,
    champions: {
      champions: [
        ...rows,
        copy(KAEL_WEAK, KAEL, { grade: 5, level: 50, ascendLevel: 5 }),
        copy(KAEL_RESERVE, KAEL, { grade: 3, level: 1, ascendLevel: 0, inReserve: true }),
        copy(ARBITER_SECOND, ARBITER, { empowerLevel: 0 }),
      ],
    },
  };
}

async function boot(
  page: Page,
  on = true,
  numbers: Record<string, number> | null = null,
  account = store(),
  families: Record<string, unknown> = {},
) {
  const config = defaultConfigForTest();
  await mockTauri(page, {
    overrides: {
      get_config: {
        ...config,
        roster: { ...config.roster, show_reserve: true, tell_copies: on },
      },
      store_get: account,
      store_load_family: byArg("family", { copyNumbers: numbers && { numbers }, ...families }),
      store_accounts: [
        {
          account_id: DEMO_ACCOUNT_ID,
          label: DEMO_ACCOUNT_VIEW.name,
          last_sync_ms: Date.now() - 60_000,
          artifacts: DEMO_GEAR.length,
          champions: DEMO_CHAMPIONS.length + 3,
        },
      ],
      account_view: DEMO_ACCOUNT_VIEW,
      // The start-up sync names the account it read; the view follows it.
      store_sync: {
        ...(DEFAULT_RESPONSES.store_sync as Record<string, unknown>),
        account_id: DEMO_ACCOUNT_ID,
        label: DEMO_ACCOUNT_VIEW.name,
      },
      hero_search: demoGameHeroSearch(),
      hero_stats: demoHeroStats(),
      hero_kit: byArg("typeId", demoKits()),
    },
  });
  await page.goto("/");
  await expect(page.getByRole("navigation")).toBeVisible();
}

async function shot(page: Page, name: string) {
  if (!OUT) return;
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/${name}.png` });
}

const mark = (page: Page, of: string) => page.locator(`[data-copy-mark="${of}"]`);

test("a list names each copy; the portrait says it only where the name is hidden", async ({
  page,
}) => {
  await boot(page);
  await openPage(page, "Champions");
  await page
    .getByPlaceholder(/search/i)
    .first()
    .fill("Kael");
  const rows = page.locator("tbody tr").filter({ has: page.locator("[data-portrait]") });
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("Kael\u00A0I");
  await expect(rows.nth(1)).toContainText("Kael\u00A0II");
  // The search finds her by the name she is shown with.
  await page
    .getByPlaceholder(/search/i)
    .first()
    .fill("Kael II");
  await expect(rows).toHaveCount(1);
  await page
    .getByPlaceholder(/search/i)
    .first()
    .fill("Kael");
  // This window hides the names, so the portraits carry the number.
  await expect(page.locator("table[data-name-off]")).toHaveCount(1);
  await expect(mark(page, "II")).toBeVisible();
  await shot(page, "list-names-hidden");
  // The portrait view names every face: no number on a portrait.
  await page.getByRole("button", { name: "Portraits only" }).click();
  await expect(page.getByText("Kael\u00A0II", { exact: true })).toBeVisible();
  await expect(page.locator("[data-copy-mark]:visible")).toHaveCount(0);
  await page
    .getByPlaceholder(/search/i)
    .first()
    .fill("");
  await shot(page, "grid-names-shown");
});

test("the team and its plan mark the same copy the same way", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByText("Demon Lord UNM").first().click();
  await expect(page.locator("[data-copy-mark]:visible")).toHaveCount(0);
  await shot(page, "team");
  await page.getByRole("tab", { name: "Battle plan" }).click();
  // First in the team, yet Kael II: her place is not her number.
  const rail = page.getByTestId("rail-member");
  await expect(rail.first().locator("[data-copy-mark]")).toHaveAttribute("data-copy-mark", "II");
  await expect(rail.last().locator("[data-copy-mark]")).toHaveAttribute("data-copy-mark", "I");
  await expect(page.getByText(/^(1st|2nd)$/)).toHaveCount(0);
  await shot(page, "battle-plan");
  await page.getByRole("button", { name: "Who casts this" }).first().click();
  await expect(page.getByRole("menuitem")).toHaveText([/^Any Kael/, /^Kael\sI$/, /^Kael\sII$/]);
  await shot(page, "battle-plan-pick");
});

test("switched off, no list shows a mark; Reset asks first", async ({ page }) => {
  await boot(page, false);
  await page.getByRole("button", { name: "Champions", exact: true }).click();
  await page
    .getByPlaceholder(/search/i)
    .first()
    .fill("Kael");
  await expect(page.getByText("Kael", { exact: true }).first()).toBeVisible();
  await expect(page.locator("[data-copy-mark]")).toHaveCount(0);
  await openPage(page, "Settings");
  await openSettingsTab(page, "Lists & views");
  const on = page.getByRole("switch", { name: "Tell copies apart" });
  await on.scrollIntoViewIfNeeded();
  await on.click();
  await shot(page, "settings");
  await on
    .locator("xpath=ancestor::*[.//button][1]")
    .getByRole("button", { name: "Reset" })
    .click();
  await expect(page.getByText("Number all copies again?")).toBeVisible();
  await shot(page, "settings-reset");
});

test("the picker tells the copies apart", async ({ page }) => {
  await boot(page);
  await page.getByRole("button", { name: "Optimizer", exact: true }).click();
  await page.getByRole("button", { name: SUBJECT_BUTTON }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Kael\u00A0II", { exact: true }).first()).toBeVisible();
  await expect(dialog.locator("[data-copy-mark]:visible")).toHaveCount(0);
  // Equal copies stand in the order of their numbers.
  const arbiters = dialog.getByText(/^Arbiter\s/);
  await expect(arbiters).toHaveText([/^Arbiter\sI$/, /^Arbiter\sII$/]);
  await shot(page, "picker");
  // A team's faces stand without names: they carry the number.
  await dialog.getByRole("tab", { name: "Team" }).click();
  await expect(dialog.locator('[data-copy-mark="II"]:visible').first()).toBeVisible();
  await shot(page, "picker-teams");
});

/** The copy numbers as last saved. */
async function saved(page: Page) {
  const calls = (await readInvokeLog(page)).filter(
    (c) => c.command === "store_save_family" && c.args?.family === "copyNumbers",
  );
  return (calls.at(-1)?.args?.value as { numbers: Record<string, number> } | undefined)?.numbers;
}

test("the numbers are stored, and stored ones are kept", async ({ page }) => {
  // The other way round than the app would number them.
  await boot(page, true, { [KAEL]: 2, [KAEL_WEAK]: 1 });
  await openPage(page, "Teams");
  await page.getByText("Demon Lord UNM").first().click();
  await page.getByRole("tab", { name: "Battle plan" }).click();
  const rail = page.getByTestId("rail-member");
  await expect(rail.first().locator("[data-copy-mark]")).toHaveAttribute("data-copy-mark", "I");
  await expect(rail.last().locator("[data-copy-mark]")).toHaveAttribute("data-copy-mark", "II");
  // Only the Arbiters needed numbers.
  await expect
    .poll(() => saved(page))
    .toEqual({ [KAEL]: 2, [KAEL_WEAK]: 1, [ARBITER]: 1, [ARBITER_SECOND]: 2 });
});

test("her menu swaps two numbers", async ({ page }) => {
  await boot(page, true, { [KAEL]: 1, [KAEL_WEAK]: 2, [ARBITER]: 1, [ARBITER_SECOND]: 2 });
  await openPage(page, "Champions");
  await page.getByRole("button", { name: "Portraits only" }).click();
  await page
    .getByPlaceholder(/search/i)
    .first()
    .fill("Kael");
  await page.getByText("Kael\u00A0II", { exact: true }).click({ button: "right" });
  // The menu says whose it is, number and all.
  await expect(page.getByRole("menu").getByText(/^Kael\sII$/)).toBeVisible();
  await page.getByRole("menuitem", { name: "Copy number" }).click();
  await shot(page, "menu");
  await page.getByRole("menuitem", { name: /^Kael\sI(?!I)/ }).click();
  await expect.poll(async () => (await saved(page))?.[KAEL_WEAK]).toBe(1);
  expect((await saved(page))?.[KAEL]).toBe(2);
  // The faces on screen follow at once, the stronger first as before.
  await expect(page.getByText(/^Kael\sI+$/)).toHaveText([/^Kael\sII$/, /^Kael\sI$/]);
});

test("a portrait follows its number", async ({ page }) => {
  // The other way round than the app would number them.
  await boot(page, true, { [KAEL]: 2, [KAEL_WEAK]: 1, [ARBITER]: 1, [ARBITER_SECOND]: 2 });
  await openPage(page, "Champions");
  await page
    .getByPlaceholder(/search/i)
    .first()
    .fill("Kael");
  await expect(page.locator("table[data-name-off]")).toHaveCount(1);
  const marks = page.locator("[data-copy-mark]:visible");
  await expect(marks).toHaveText(["II", "I"]);
  await page.locator("tbody [data-portrait]").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "Copy number" }).click();
  await page.getByRole("menuitem", { name: /^Kael\sI(?!I)/ }).click();
  await expect(marks).toHaveText(["I", "II"]);
});

test("a plan's row stays with its champion when the team is rearranged", async ({ page }) => {
  await boot(page);
  await openPage(page, "Teams");
  await page.getByText("Demon Lord UNM").first().click();
  await page.getByRole("tab", { name: "Battle plan" }).click();
  const casts = page.getByRole("button", { name: "Who casts this" });
  await expect(casts.nth(0).locator("[data-copy-mark]")).toHaveAttribute("data-copy-mark", "II");
  // Kael II moves from the first place to the last: past Kael I.
  const first = page.getByTestId("rail-member").first().getByRole("button").first();
  await first.focus();
  for (let i = 0; i < 4; i++) {
    const at = page.getByTestId("rail-member").nth(i).getByRole("button").first();
    await at.focus();
    await at.press("Alt+ArrowDown");
    await expect(
      page
        .getByTestId("rail-member")
        .nth(i + 1)
        .locator("[data-copy-mark]"),
    ).toHaveAttribute("data-copy-mark", "II");
  }
  await expect(casts.nth(0).locator("[data-copy-mark]")).toHaveAttribute("data-copy-mark", "II");
  await expect(casts.nth(1).locator("[data-copy-mark]")).toHaveAttribute("data-copy-mark", "I");
  await shot(page, "plan-rearranged");
});

test("on a gear card the number and the vault mark keep apart", async ({ page }) => {
  // Every wearer sits in the vault and has a copy beside her.
  const all = store();
  const rows = all.champions.champions;
  all.champions.champions = rows.flatMap((r) => [
    { ...r, inStorage: true, inReserve: false },
    { ...r, id: r.id + 5000, artifacts: [], relic: undefined, inReserve: false },
  ]);
  await boot(page, true, null, all);
  await openPage(page, "Gear");
  const number = page.locator("[data-copy-mark]:visible").first();
  await expect(number).toBeVisible();
  const vault = number.locator("xpath=../..").getByTestId("wearer-vault");
  const [a, b] = [(await number.boundingBox())!, (await vault.boundingBox())!];
  expect(b.x + b.width).toBeLessThanOrEqual(a.x);
  await shot(page, "gear");
});

/** A battle of today against one enemy of each rarity: our teams by roster id,
 *  as the app picked them (`picked` names each copy, in order). */
function battle(kind: "classic" | "tagTeam", teams: number[][]) {
  const type = (id: number) => account0.find((r) => r.id === id)!.typeId;
  return {
    id: kind,
    kind,
    atMs: Date.now(),
    enemyId: 101,
    enemyName: `Enemy ${kind}`,
    enemyTeams: teams.map(() => ENEMIES),
    enemyPower: 900_000,
    enemyAccountPower: 5_000_000,
    teams: teams.map((ids, i) => ({ id: 200 + i, name: `Team ${i + 1}`, champs: ids.map(type) })),
    myPower: 870_000,
    won: true,
    points: 8,
    rounds: teams.map(() => true),
    chance: 0.6,
    how: "auto",
    picked: teams.flat().map((id) => ({ heroId: id, typeId: type(id), ally: true, stats: {} })),
  };
}
const account0 = store().champions.champions;
/** Mythrala (Legendary), Royal Guard (Epic), Warmaiden (Rare). */
const ENEMIES = [6740, 130, 820].map(
  (b) => account0.find((r) => r.id === demoChampionId(b))!.typeId,
);

test("Today's arena battles frame every face by rarity and number our copies", async ({ page }) => {
  const other = [4420, 4630, 960, 3670, 4710, 6200].map(demoChampionId);
  const steps = ["classic", "tagTeam"].map((kind) => ({
    id: kind,
    k: "arena",
    kind,
    teamIds: [200],
  }));
  await boot(page, true, null, store(), {
    arenaLog: {
      battles: [
        battle("classic", [[KAEL_WEAK, other[0]!, KAEL, ARBITER]]),
        battle("tagTeam", [
          [KAEL_WEAK, ...other.slice(0, 3)],
          [ARBITER_SECOND, ...other.slice(3, 5)],
          [other[5]!, KAEL],
        ]),
      ],
      avoided: [],
      gems: [],
    },
    routines: { list: [{ id: "r1", name: "Daily", steps }], currentId: "r1" },
    legLog: { legs: {} },
  });
  await openPage(page, "Routine");
  const row = (kind: string) => page.locator(`[data-battle-row="${kind}"]`);
  // Each copy as herself, by who fought: the weaker Kael stands first.
  await expect(row("classic").locator("[data-copy-mark]")).toHaveText(["II", "I", "I"]);
  // A Tag Team draws each team's first face; the rest wait in the "+N".
  await expect(row("tagTeam").locator("[data-copy-mark]")).toHaveText(["II", "II"]);
  await row("tagTeam").getByText("+1", { exact: true }).hover();
  await expect(page.getByRole("tooltip").getByText(/^Kael\sI$/)).toBeVisible();
  await page.mouse.move(0, 0);
  // The "+N" leaves the number its corner.
  const tta = row("tagTeam");
  const [n, more] = [
    (await tta.locator("[data-copy-mark]").first().boundingBox())!,
    (await tta.getByText("+3", { exact: true }).first().boundingBox())!,
  ];
  expect(more.y + more.height).toBeLessThanOrEqual(n.y);
  // Three rarities among the enemies, three frames, none the plain one.
  const frames = await row("classic")
    .locator("[data-portrait]")
    .evaluateAll((all) => all.slice(-3).map((e) => getComputedStyle(e).borderTopColor));
  expect(new Set(frames).size).toBe(3);
  await shot(page, "today");
  await row("tagTeam").screenshot(OUT ? { path: `${OUT}/today-row.png` } : {});
});
