/**
 * THE ROUTINE AND ARENA PAGES: a routine is legs
 * played one after another, an arena leg's settings are its dialog, and the
 * Arena page shows what the legs recorded and whom they avoid — removing one
 * enemy is immediate, clearing the list asks first.
 */
import { addStep, menuRow, rightClickPick } from "./menus";
import { expect, test } from "./fixtures";
import { acceptConfirm } from "./confirm";
import {
  afterCommand,
  ATHEL_DISTINCT,
  byArg,
  distinctHeroes,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";
import { openPage, openViewTab } from "./nav";

const NOW = Date.now();

const battle = (i: number, won: boolean) => ({
  id: `b${i}`,
  kind: "classic",
  atMs: NOW - i * 60_000,
  enemyId: 100 + i,
  enemyName: `Enemy ${i}`,
  enemyTeams: [[3560, 9000]],
  enemyPower: 300_000,
  enemyAccountPower: 5_000_000,
  teams: [{ id: 105, name: "Go 2nd" }],
  myPower: 870_000,
  won,
  points: won ? 8 : -8,
  rounds: [],
  chance: 0.6,
  tryN: 1,
  how: "auto",
});

const LOG = {
  battles: [battle(1, true), battle(2, true), battle(3, false)],
  avoided: [
    {
      kind: "classic",
      enemyId: 103,
      name: "Enemy 3",
      teams: [[3560, 9000]],
      power: 300_000,
      lostAtMs: NOW - 180_000,
      losses: 1,
      byHand: false,
    },
    {
      kind: "classic",
      enemyId: 104,
      name: "Enemy 4",
      teams: [[7500]],
      power: 120_000,
      lostAtMs: NOW - 240_000,
      losses: 0,
      byHand: true,
    },
  ],
  gems: [{ atMs: NOW - 1000, gems: 5, kind: "classic" }],
};

const DEFENCE = {
  kind: "classic",
  atMs: NOW - 30_000,
  enemyId: 200,
  enemyName: "Attacker 1",
  attackers: [[3560, 9000]],
  defence: [[7500, 3560]],
  won: true,
  points: 3,
  rounds: [],
};

const saves = async (page: import("@playwright/test").Page, family: string) =>
  (await readInvokeLog(page)).filter(
    (c) => c.command === "store_save_family" && c.args.family === family,
  );

test("the Arena page shows the record and edits the avoided list", async ({ page }) => {
  await mockTauri(page, {
    overrides: { store_load_family: byArg("family", { arenaLog: LOG, routines: null }) },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Arena stats" }).click();

  // Three battles, two won, the gems a new list cost, the team that played.
  await page.getByRole("tab", { name: "Summary" }).click();
  await expect(page.getByText("67%").first()).toBeVisible();
  await expect(page.getByText("Go 2nd").first()).toBeVisible();
  await page.getByRole("tab", { name: "Battles" }).click();
  await expect(page.getByText("Enemy 1", { exact: true }).first()).toBeVisible();

  await openViewTab(page, /^Avoided enemies/);
  await expect(page.getByText("Enemy 3", { exact: true })).toBeVisible();
  await expect(page.getByText("by hand")).toBeVisible();

  // One out, from the enemy's menu: no question, saved at once.
  await rightClickPick(page, page.getByText("Enemy 3", { exact: true }), "Play them again");
  await expect(page.getByText("Enemy 3", { exact: true })).toHaveCount(0);
  await expect.poll(async () => (await saves(page, "arenaLog")).length).toBe(1);

  // All out: asked first.
  await page.getByRole("button", { name: "Clear the list…" }).click();
  await acceptConfirm(page, "Clear");
  await expect(page.getByText("Nobody is avoided.")).toBeVisible();
  const last = (await saves(page, "arenaLog")).at(-1)!.args.value as { avoided: unknown[] };
  expect(last.avoided).toHaveLength(0);
});

test("a routine gets an arena leg from its dialog", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      arena_saved_teams: [{ id: 105, name: "Go 2nd", position: 5, heroIds: [1, 2] }],
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");

  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();
  await expect(page.getByText("No steps yet. Add one below.")).toBeVisible();

  await addStep(page, "Classic Arena");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("checkbox", { name: "Go 2nd" })).toBeVisible();
  await dialog.getByRole("checkbox", { name: "Go 2nd" }).check();
  // A count a day: what the daily quest asks, however often the routine runs.
  await dialog.getByRole("radio", { name: /A day/ }).check();
  await dialog.getByRole("button", { name: "Save step" }).click();

  // The leg card shows the team it may field, with its record so far.
  await expect(page.getByText("not played")).toBeVisible();
  await expect(page.getByText("5 battles a day")).toBeVisible();
  const saved = (await saves(page, "routines")).at(-1)!.args.value as {
    list: { steps: { kind: string; teamIds: number[] }[] }[];
  };
  expect(saved.list[0]!.steps[0]).toMatchObject({
    kind: "classic",
    teamIds: [105],
    times: 5,
    perDay: true,
  });

  // The leg's menu (its right-click, as every row's) names it and removes it.
  const leg = page.getByText("not played");
  await leg.click({ button: "right" });
  await expect(page.getByRole("menu").getByText("Step 1")).toBeVisible();
  await menuRow(page, "Remove step").click();
  // A step holds its setup: it asks first.
  await acceptConfirm(page, "Remove");
  await expect(leg).toHaveCount(0);
  const after = (await saves(page, "routines")).at(-1)!.args.value as {
    list: { steps: unknown[] }[];
  };
  expect(after.list[0]!.steps).toEqual([]);

  // When it runs holds the routine's rules: what a leg that cannot start does.
  await page.getByRole("button", { name: "Stop the routine" }).click();
  await expect
    .poll(async () => {
      const v = (await saves(page, "routines")).at(-1)!.args.value as {
        list: { cantStart: string }[];
      };
      return v.list[0]!.cantStart;
    })
    .toBe("stop");
});

test("an arena leg's team list finds by name or champion and hides teams per leg", async ({
  page,
}) => {
  // A leg stored before teams could be hidden: no hiddenTeamIds at all.
  const routines = {
    list: [
      {
        id: "r1",
        name: "Arena",
        steps: [{ id: "s1", k: "arena", kind: "classic", teamIds: [105] }],
        cantStart: "skip",
        gemsPerDay: 0,
      },
    ],
    currentId: "r1",
  };
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_load_family: byArg("family", { arenaLog: null, routines }),
      // Champion 60 is Kael, 61 Athel (made-up ids of the mock account).
      arena_saved_teams: [
        { id: 105, name: "Go 2nd", position: 5, heroIds: [60] },
        { id: 106, name: "Pain", position: 6, heroIds: [61] },
        { id: 107, name: "Spider speed", position: 7, heroIds: [60, 61] },
      ],
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  const leg = page.getByText("not played").first();
  await leg.dblclick();
  const dialog = page.getByRole("dialog");
  const row = (name: string) => dialog.getByRole("checkbox", { name });
  // The old leg loads with every team listed.
  for (const name of ["Go 2nd", "Pain", "Spider speed"]) await expect(row(name)).toBeVisible();

  // The search box matches a team's name, then a champion's.
  const find = dialog.getByPlaceholder("Name or champion…");
  await find.fill("spider");
  await expect(row("Spider speed")).toBeVisible();
  await expect(row("Go 2nd")).toHaveCount(0);
  await expect(row("Pain")).toHaveCount(0);
  await find.fill("athel");
  await expect(row("Pain")).toBeVisible();
  await expect(row("Spider speed")).toBeVisible();
  await expect(row("Go 2nd")).toHaveCount(0);
  await find.fill("");

  // A ticked team plays: it cannot be hidden.
  await expect(dialog.getByRole("button", { name: "Hide Go 2nd" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Hide Pain" }).click();
  await expect(row("Pain")).toHaveCount(0);
  // Show hidden brings it back, dimmed, with its way back into the list.
  await dialog.getByRole("button", { name: "Show hidden (1)" }).click();
  await expect(row("Pain")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Show Pain" })).toBeVisible();
  await dialog.getByRole("button", { name: "Hide them again" }).click();
  await expect(row("Pain")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Save step" }).click();
  await expect
    .poll(async () => {
      const v = (await saves(page, "routines")).at(-1)?.args.value as
        { list: { steps: { hiddenTeamIds: number[] }[] }[] } | undefined;
      return v?.list[0]!.steps[0]!.hiddenTeamIds;
    })
    .toEqual([106]);

  // Reopened, the leg still hides it.
  await leg.dblclick();
  await expect(row("Go 2nd")).toBeVisible();
  await expect(row("Pain")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Show hidden (1)" }).click();
  await dialog.getByRole("button", { name: "Show Pain" }).click();
  await dialog.getByRole("button", { name: "Hide them again" }).click();
  await expect(row("Pain")).toBeVisible();
});

test("a Tag Team leg gives each team its own battle mode, quick by default", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      arena_saved_teams: [
        { id: 105, name: "Go 2nd", position: 5, heroIds: [1, 2] },
        { id: 106, name: "Pain", position: 6, heroIds: [3, 4] },
      ],
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();
  await addStep(page, "Tag Team Arena");
  const dialog = page.getByRole("dialog");
  const ways = dialog.getByRole("group", { name: "Battle mode" });
  // A team not ticked does not play: its way is dead until it is.
  await expect(ways.nth(1).getByRole("button", { name: "Auto battle" })).toBeDisabled();
  await expect(ways.nth(1).getByRole("button", { name: "Quick battle" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await dialog.getByRole("checkbox", { name: "Go 2nd" }).check();
  await dialog.getByRole("checkbox", { name: "Pain" }).check();
  await expect(ways.nth(1).getByRole("button", { name: "Auto battle" })).toBeEnabled();
  // The app looks for no best move against another player.
  await expect(ways.getByRole("button", { name: "Best move" })).toHaveCount(0);
  // A way per team: Quick battle until picked.
  await expect(ways).toHaveCount(2);
  await expect(ways.first().getByRole("button", { name: "Quick battle" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await ways.nth(1).getByRole("button", { name: "Auto battle" }).click();
  await dialog.getByRole("button", { name: "Save step" }).click();
  const saved = (await saves(page, "routines")).at(-1)!.args.value as {
    list: { steps: Record<string, unknown>[] }[];
  };
  const step = saved.list[0]!.steps[0]!;
  expect(step).toMatchObject({ kind: "tagTeam", ways: { "106": "auto" } });
  expect(step.how).toBeUndefined();
});

test("a battle or a whole enemy is left out of the chance calculation, and the list says so", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: { ...LOG, defences: [DEFENCE] },
        routines: null,
      }),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Arena stats" }).click();
  await page.getByRole("tab", { name: "Battles" }).click();
  await expect(page.getByText("The win chance uses 3 of 3 battles.")).toBeVisible();
  // Our team's name stands over our faces, as the enemy's over theirs.
  await expect(page.getByRole("button").filter({ hasText: /^Go 2nd\s*Enemy 1/ })).toBeVisible();
  // A defence row stands the same way round: ours first, then theirs.
  await page.getByRole("tab", { name: "Defence" }).click();
  await expect(page.getByRole("button").filter({ hasText: /^\s*Attacker 1/ })).toBeVisible();
  await page.getByRole("tab", { name: "Battles" }).click();

  // One battle, from its row's menu: it stays listed, badged.
  await page.getByText("Enemy 1", { exact: true }).first().click({ button: "right" });
  await menuRow(page, "Leave this battle out").click();
  await expect(page.getByText("The win chance uses 2 of 3 battles.")).toBeVisible();
  await expect(page.getByText("1 left out")).toBeVisible();
  const last = async () =>
    (await saves(page, "arenaLog")).at(-1)!.args.value as {
      leftOutBattles: string[];
      leftOutEnemies: number[];
    };
  expect((await last()).leftOutBattles).toEqual(["b1"]);

  // A whole enemy, by their user id — never their name.
  await page.getByText("Enemy 2", { exact: true }).first().click({ button: "right" });
  await menuRow(page, "Leave this enemy out of the win chance").click();
  await expect(page.getByText("The win chance uses 1 of 3 battles.")).toBeVisible();
  expect((await last()).leftOutEnemies).toEqual([102]);

  // And counted again.
  await page.getByText("Enemy 1", { exact: true }).first().click({ button: "right" });
  await menuRow(page, "Count this battle again").click();
  await expect(page.getByText("The win chance uses 2 of 3 battles.")).toBeVisible();
});

test("a recorded battle opens: both teams and how each champion ended", async ({ page }) => {
  const unit = (typeId: number, ally: boolean, dealt: number) => ({
    typeId,
    ally,
    dealt,
    taken: 1000,
    healed: 0,
    tried: 4,
    landed: 3,
    resisted: 1,
  });
  const fought = {
    ...battle(1, true),
    fights: [{ key: "k1", turns: 7, units: [unit(3560, true, 214_000), unit(9000, false, 5000)] }],
  };
  const series = {
    ...battle(2, false),
    id: "tt",
    kind: "tagTeam",
    enemyName: "Ironclad",
    enemyTeams: [[3560], [9000], [7500]],
    teams: [
      { id: 1, name: "Speed" },
      { id: 2, name: "Control" },
      { id: 3, name: "Tanky" },
    ],
    rounds: [true, false, false],
    fights: [],
  };
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: { battles: [battle(2, true), fought, series], avoided: [], gems: [] },
        routines: null,
      }),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Arena stats" }).click();

  // The Battles tab: the list on one side, the picked battle beside it.
  await page.getByRole("tab", { name: "Battles" }).click();
  await page.getByText("Enemy 1", { exact: true }).first().click();
  await expect(page.getByRole("img", { name: "7 turns", exact: true })).toBeVisible();
  await expect(page.getByText("214.0k")).toHaveCount(2); // the champion's row, and the team total
  await expect(page.getByText("3/4", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Their team", { exact: true })).toBeVisible();

  // An older battle kept no numbers: no table, and no line about it.
  await page.getByText("Enemy 2", { exact: true }).first().click();
  await expect(page.getByText("Their team", { exact: true })).toHaveCount(0);

  // The find box narrows the list by enemy, team or champion.
  await page.getByPlaceholder("Find an enemy, team or champion").fill("Enemy 2");
  await expect(page.getByText("Enemy 1", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Enemy 2", { exact: true }).first()).toBeVisible();
  await page.getByPlaceholder("Find an enemy, team or champion").fill("");

  // Won and Lost are each on or off; both on shows everything, like both off.
  const result = page.getByRole("group", { name: "Result" });
  await result.getByRole("button", { name: "Lost" }).click();
  await expect(page.getByText("Nothing matches.")).toBeVisible();
  await result.getByRole("button", { name: "Won" }).click();
  await expect(page.getByText("Enemy 1", { exact: true }).first()).toBeVisible();
  await result.getByRole("button", { name: "Lost" }).click();
  await expect(page.getByText("Enemy 1", { exact: true }).first()).toBeVisible();
  await result.getByRole("button", { name: "Won" }).click();

  // Tag Team is a tab of its own; a series shows its three rounds at once.
  await page.getByRole("tab", { name: "Tag Team" }).click();
  await page.getByText("Ironclad", { exact: true }).first().click();
  await expect(page.getByText("Round 1")).toBeVisible();
  await expect(page.getByText("Round 3")).toBeVisible();
  await expect(page.getByText("Control", { exact: true }).first()).toBeVisible();
});

// "What did enemies build around this champion?": the find box looks at one
// side only, in all three arenas.
test("the battles are searched on one side, the found round first", async ({ page }) => {
  const KAEL = 1001;
  const of = (kind: string, i: number, ours: number[][], theirs: number[][]) => ({
    ...battle(i, true),
    id: `${kind}${i}`,
    kind,
    enemyName: `${kind} ${i}`,
    enemyTeams: theirs,
    teams: ours.map((champs, k) => ({ id: k + 1, name: ["Speed", "Control", "Tanky"][k], champs })),
    fights: [],
  });
  const four = (id: number) => [id, id, id, id];
  const [K, A] = [four(KAEL), four(ATHEL_DISTINCT)];
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_load_family: byArg("family", {
        arenaLog: {
          battles: [
            ...["classic", "live"].flatMap((k) => [of(k, 2, [K], [A]), of(k, 1, [A], [K])]),
            of("tagTeam", 2, [K, A, A], [A, A, A]),
            of("tagTeam", 1, [A, A, A], [A, A, K]),
          ],
          avoided: [],
          gems: [],
        },
        routines: null,
      }),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Arena stats" }).click();
  const find = page.getByPlaceholder("Find an enemy, team or champion");
  const side = page.getByRole("group", { name: "Search in" });
  for (const [tab, kind] of [
    ["Classic", "classic"],
    ["Live Arena", "live"],
    ["Tag Team", "tagTeam"],
  ]) {
    await page.getByRole("tab", { name: tab, exact: true }).click();
    await page.getByRole("tab", { name: "Battles" }).click();
    const met = page.getByText(`${kind} 1`, { exact: true });
    const fielded = page.getByText(`${kind} 2`, { exact: true });
    await find.fill("kael");
    await expect(met.first()).toBeVisible();
    await expect(fielded.first()).toBeVisible();
    await side.getByRole("button", { name: "Theirs" }).click();
    await expect(met.first()).toBeVisible();
    await expect(fielded).toHaveCount(0);
    if (kind === "tagTeam") {
      // Their third team has the champion: that round leads the row, ours too.
      await expect(page.getByText("Tanky · Speed · Control").first()).toBeVisible();
      await page.screenshot({ path: "test-results/arena-find-side.png" });
    }
    // Both on reads as both off: either side.
    await side.getByRole("button", { name: "Yours" }).click();
    await expect(fielded.first()).toBeVisible();
    await expect(met.first()).toBeVisible();
    await side.getByRole("button", { name: "Theirs" }).click();
    await expect(fielded.first()).toBeVisible();
    await expect(met).toHaveCount(0);
    await side.getByRole("button", { name: "Yours" }).click();
    await expect(met.first()).toBeVisible();
  }
});

test("a battle played by hand in the game joins the record", async ({ page }) => {
  // Our attack in the game's own log (made-up ids), and the fight the app
  // recorded for it two minutes before; the team is none of the saved ones.
  const row = {
    userId: 777,
    name: "Hand Enemy",
    atMs: NOW - 60_000,
    mine: true,
    won: true,
    points: 9,
    attackers: [[3560, 9000]],
    rounds: [],
    // The defence's exact power: with the enemy and the team, what tells
    // the try (`triesOf`).
    power: 512_000,
  };
  const digest = {
    key: "hand1",
    startedMs: NOW - 180_000,
    turns: 11,
    hasBoss: false,
    allyTypeIds: [7500],
    allyHeroIds: [42],
    enemyTypeIds: [9000, 3560],
    allySetup: [],
    enemySetup: [],
  };
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: { battles: [], avoided: [], gems: [] },
        routines: null,
      }),
      arena_defence_log: byArg("kind", {
        classic: { rows: [row], defence: [] },
        tagTeam: { rows: [], defence: [] },
      }),
      recorder_digests: [digest],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Arena stats" }).click();

  await expect
    .poll(async () => {
      const last = (await saves(page, "arenaLog")).at(-1)?.args.value as
        { battles: { how: string; fights: { key: string }[] }[] } | undefined;
      return last?.battles.map((b) => `${b.how}:${b.fights.map((f) => f.key).join()}`).join();
    })
    .toBe("hand:hand1");
  await page.getByRole("tab", { name: "Battles" }).click();
  await page.getByText("Hand Enemy", { exact: true }).first().click();
  // On the page, not in a hover: the click leaves the pointer on the row, and
  // where its detail line is cut, its hover repeats the text in a tooltip.
  await expect(
    page.locator("#root").getByRole("img", { name: "Played by hand", exact: true }).first(),
  ).toBeVisible();
  await expect(page.locator("#root").getByText("Try 1 · 9 points", { exact: true })).toBeVisible();
  // A team the game never saved shows its faces alone: no "not saved" line.
  await expect(page.getByText("Not a saved team")).toHaveCount(0);
});

// THE RECORD BOOK: Live Arena keeps its battles with
// their draft.
test("the Record tab keeps Live Arena's W-L", async ({ page }) => {
  const live = (i: number, won: boolean) => ({
    id: `l${i}`,
    kind: "live",
    atMs: NOW - i * 60_000,
    enemyId: 500 + i,
    enemyName: `Rival ${i}`,
    enemyTeams: [[3560, 9000]],
    teams: [{ id: 0, name: "Draft team", champs: [3560] }],
    won,
    points: won ? 9 : -4,
    rounds: [],
    how: "auto",
    fights: [],
    draft: {
      teamId: "t-live",
      weFirst: i % 2 === 0,
      steps: [
        {
          kind: "pick",
          ours: true,
          heroId: 1,
          typeId: 3560,
          atMs: 5_000,
          by: { k: "order", i: 0 },
        },
        { kind: "pick", ours: false, heroId: 0, typeId: 9000, atMs: 30_000, by: null },
        {
          kind: "ban",
          ours: true,
          heroId: 0,
          typeId: 9000,
          atMs: 40_000,
          by: { k: "order", i: 0 },
        },
        { kind: "ban", ours: false, heroId: 1, typeId: 3560, atMs: 45_000, by: null },
        { kind: "lead", ours: true, heroId: 1, typeId: 3560, atMs: 50_000, by: { k: "game" } },
        { kind: "lead", ours: false, heroId: 0, typeId: 9000, atMs: 55_000, by: null },
      ],
      us: { points: 7500 },
      them: { userId: 500 + i, points: 8000 },
      draftMs: 60_000,
      battleMs: 200_000,
    },
  });
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: {
          battles: [live(4, true), live(3, true), live(2, false), live(1, true), battle(1, true)],
          avoided: [],
          gems: [],
        },
        routines: null,
      }),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Arena stats" }).click();
  await page.getByRole("tab", { name: "Live Arena" }).click();
  // Live Arena has no list: only the record and the battles.
  await expect(page.getByRole("tab", { name: "Summary" })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Record" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByText("3-1 · .750")).toBeVisible();
  // One team: no Standings card, the season says it.
  await expect(page.getByText("Standings")).toHaveCount(0);
  await expect(page.getByText("You picked first")).toBeVisible();
  await page.screenshot({ path: "test-results/record-live.png", fullPage: true });

  // A header says what it counts and sorts by it:
  // picking second went 2-0 (1.000), first 1-1 (.500).
  const splits = page.getByText("Splits").locator("xpath=ancestor::*[.//text()='Split'][1]");
  const pct = splits.getByRole("button", { name: "PCT" });
  await pct.hover();
  await expect(page.getByText("Share of battles won.")).toBeVisible();
  const y = async (text: string) => (await splits.getByText(text).boundingBox())!.y;
  expect(await y("You picked first")).toBeLessThan(await y("You picked second"));
  await pct.click();
  expect(await y("You picked second")).toBeLessThan(await y("You picked first"));
  await pct.click();
  expect(await y("You picked first")).toBeLessThan(await y("You picked second"));

  // Champions: ours by default, theirs a click away.
  await page.getByRole("tab", { name: "Champions", exact: true }).click();
  await expect(page.getByText("Your champions")).toBeVisible();
  await page.getByRole("button", { name: "Theirs" }).click();
  await expect(page.getByText("Champions you meet")).toBeVisible();
  // A name search sits over the table: nobody matches a made-up name.
  const find = page.getByPlaceholder("Find a champion");
  await find.fill("zzzz");
  await expect(page.getByText("Nothing matches")).toBeVisible();
  await find.press("Escape");
  await expect(page.getByText("Nothing matches")).toHaveCount(0);
  await page.screenshot({ path: "test-results/record-champs.png", fullPage: true });

  // Head to head: the teams that played, the records, every day.
  await page.getByRole("tab", { name: "Head to head" }).click();
  await expect(page.getByText("Teams that played")).toBeVisible();
  await expect(page.getByText("Longest win streak")).toBeVisible();
  await page.screenshot({ path: "test-results/record-h2h.png", fullPage: true });

  // A battle opens as its box score: the points before and after.
  await page.getByRole("tab", { name: "Battles" }).click();
  await page.getByText("Rival 4", { exact: true }).first().click();
  await page.screenshot({ path: "test-results/record-row.png" });
  await expect(page.getByText("Your points")).toBeVisible();
  await expect(page.getByText("Picks, bans and leaders")).toBeVisible();
  // Why a step went that way is a mark; its words are its name and hover.
  await expect(page.getByRole("img", { name: "Ban order 1" })).toBeVisible();
  await expect(page.getByRole("img", { name: "The game picked" })).toBeVisible();
  // Compact: every step is there, each on ONE line (its side and seconds
  // beside its name, not under it).
  const steps = page.getByTestId("draft-step");
  await expect(steps).toHaveCount(6);
  for (const step of await steps.all()) {
    const tile = (await step.boundingBox())!;
    const name = (await step.locator("span").first().boundingBox())!;
    expect(tile.height).toBeLessThan(name.height * 2);
  }

  // All: the Classic battle joins the record; no list tabs.
  await page.getByRole("tab", { name: "All", exact: true }).click();
  await page.getByRole("tab", { name: "Record" }).click();
  await expect(page.getByText("4-1 · .800")).toBeVisible();
  // Not on the strip, nor folded behind it.
  await expect(page.getByRole("tab", { name: "Avoided enemies" })).toHaveCount(0);
  await expect(page.locator("[data-more-tab]")).toHaveCount(0);
});

test("a team saved in the game while the app runs shows the next time a step dialog opens", async ({
  page,
}) => {
  // The game gains a team after the page loaded (from the first save on). It
  // used to show only after a restart.
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      arena_saved_teams: afterCommand(
        "store_save_family",
        [{ id: 105, name: "Go 2nd", position: 5, heroIds: [1, 2] }],
        [
          { id: 105, name: "Go 2nd", position: 5, heroIds: [1, 2] },
          { id: 106, name: "Fresh Team", position: 6, heroIds: [3, 4] },
        ],
      ),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();
  await expect(page.getByText("No steps yet. Add one below.")).toBeVisible();

  await addStep(page, "Classic Arena");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("checkbox", { name: "Fresh Team" })).toBeVisible();
});

test("a Tag Team leg marks a team no battle can take, and why", async ({ page }) => {
  // Two of our teams save one piece (made-up id 9002); the others own theirs.
  // All placed at the arena: the step takes gear only from teams it lists.
  const gear = (piece: number) => (h: number) => ({
    entries: { [String(h)]: { savedAt: 1, gear: { "1": piece } } },
    battle: { place: { t: "arena", max_team_power: null } },
  });
  const teams = {
    a: teamOf([60], gear(9002)(60)),
    b: teamOf([61], gear(9002)(61)),
    c: teamOf([62], gear(9003)(62)),
    d: teamOf([63], gear(9004)(63)),
    // The same champions as "Third", kept for another place: never its gear.
    e: teamOf([62], { entries: { "62": { savedAt: 1, gear: { "1": 9002 } } } }),
  };
  const champions = [62, 63].map((id) => ({ id, typeId: 9100 + id, name: `Champ ${id}` }));
  const routines = {
    list: [
      {
        id: "r1",
        name: "Tag",
        steps: [
          { id: "s1", k: "arena", kind: "tagTeam", gear: true, teamIds: [105, 106, 107, 108] },
        ],
      },
    ],
    currentId: "r1",
  };
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams(teams, { champions }),
      store_load_family: byArg("family", { arenaLog: null, routines }),
      arena_saved_teams: ["Go 2nd", "Pain", "Third", "Fourth"].map((name, i) => ({
        id: 105 + i,
        name,
        position: i + 1,
        heroIds: [60 + i],
      })),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByText("not played").first().dblclick();
  const dialog = page.getByRole("dialog");
  // The game's rows wear their mark, not a line of text.
  await expect(dialog.getByLabel("Saved in the game", { exact: true })).toHaveCount(4);
  // Go 2nd and Pain share a piece, yet each plays beside Third and Fourth:
  // both play, but never with each other — orange, not red. Third and
  // Fourth play with every other team: no sign.
  await expect(dialog.getByLabel("In no battle", { exact: true })).toHaveCount(0);
  await expect(dialog.getByLabel("Not with every team", { exact: true })).toHaveCount(2);
  // Each of the two fits one battle: itself, Third and Fourth.
  await expect(dialog.getByText("1", { exact: true })).toHaveCount(2);
  // Fourth unticked: the three left hold no battle — Third's two partners
  // share a piece, so even it, clashing with nobody, never plays.
  await dialog.getByRole("checkbox", { name: "Fourth" }).uncheck();
  const warns = dialog.getByLabel("In no battle", { exact: true });
  await expect(warns).toHaveCount(3);
  await page.screenshot({});
  await warns.first().hover();
  const tip = page.getByRole("tooltip");
  // Go 2nd still fits beside Third, but Third's other partner clashes.
  await expect(tip).toContainText("Fits beside it, but in no battle");
  await expect(tip).toContainText("Third");
  await expect(tip).toContainText("Shares saved gear");
  await expect(tip).toContainText("Pain");
});

test("a game's team stands where its copy at the arena does, not a copy kept elsewhere", async ({
  page,
}) => {
  const atArena = { battle: { place: { t: "arena", max_team_power: null } } };
  // First in the Teams list: Pain's champions kept for another place.
  const teams = {
    x: teamOf([61], { name: "Pain (dungeon)" }),
    g: teamOf([60], { ...atArena, name: "Go 2nd (TTA)" }),
    p: teamOf([61], { ...atArena, name: "Pain (TTA)" }),
  };
  const routines = {
    list: [
      {
        id: "r1",
        name: "Tag",
        steps: [{ id: "s1", k: "arena", kind: "tagTeam", teamIds: [105] }],
      },
    ],
    currentId: "r1",
  };
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams(teams),
      store_load_family: byArg("family", { arenaLog: null, routines }),
      arena_saved_teams: [
        { id: 105, name: "Go 2nd", position: 1, heroIds: [60] },
        { id: 106, name: "Pain", position: 2, heroIds: [61] },
      ],
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByText("not played").first().dblclick();
  const dialog = page.getByRole("dialog");
  const order = () =>
    dialog
      .getByRole("checkbox")
      .evaluateAll((els) =>
        els.map((e) => e.getAttribute("aria-label")).filter((n) => n && !n.startsWith("Show")),
      );
  await expect.poll(order).toEqual(["Go 2nd", "Go 2nd (TTA)", "Pain", "Pain (TTA)"]);
});

test("with gear on, a game's team no arena team of ours matches shows it has no saved gear", async ({
  page,
}) => {
  const atArena = { battle: { place: { t: "arena", max_team_power: null } } };
  // Go 2nd has a copy at the arena; Pain only one kept for another place.
  const teams = {
    g: teamOf([60], { ...atArena, name: "Go 2nd (CA)" }),
    x: teamOf([61], { name: "Pain (dungeon)" }),
  };
  const routines = (gear: boolean) => ({
    list: [
      {
        id: "r1",
        name: "Classic",
        steps: [{ id: "s1", k: "arena", kind: "classic", gear, teamIds: [105] }],
      },
    ],
    currentId: "r1",
  });
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams(teams),
      store_load_family: byArg("family", { arenaLog: null, routines: routines(true) }),
      arena_saved_teams: [
        { id: 105, name: "Go 2nd", position: 1, heroIds: [60] },
        { id: 106, name: "Pain", position: 2, heroIds: [61] },
      ],
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByText("not played").first().dblclick();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("No saved gear", { exact: true })).toHaveCount(1);
  await dialog.getByRole("switch", { name: /Equip the saved gear/ }).click();
  await expect(dialog.getByLabel("No saved gear", { exact: true })).toHaveCount(0);
});

test("coming back to the app with a step dialog open reads the game's teams again", async ({
  page,
}) => {
  // A team changed in the game shows without reopening the dialog;
  // with no dialog open, a return reads nothing.
  await mockTauri(page, {
    overrides: { store_load_family: byArg("family", { arenaLog: null, routines: null }) },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();
  const reads = async () =>
    (await readInvokeLog(page)).filter((c) => c.command === "arena_saved_teams").length;
  await addStep(page, "Classic Arena");
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect.poll(reads).toBeGreaterThan(0);
  const before = await reads();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(reads).toBe(before + 1);
});

test("a hand fight's points end where a routine fight's do", async ({ page }) => {
  // A fight played by hand has no chance and no powers: its facts box is
  // empty yet as wide, so its points do not drift right of the others'.
  const hand = { ...battle(4, true), points: 7, chance: null, myPower: null, how: "hand" };
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: { ...LOG, battles: [battle(1, true), hand] },
        routines: null,
      }),
    },
  });
  // Wide enough that the rows show their facts at all.
  await page.setViewportSize({ width: 1900, height: 1000 });
  await page.goto("/");
  await page.getByRole("button", { name: "Arena stats" }).click();
  await page.getByRole("tab", { name: "Battles" }).click();
  await expect(page.locator("[data-vs-power]").first()).toBeVisible();
  const right = (text: string) =>
    page
      .getByText(text, { exact: true })
      .first()
      .evaluate((e) => Math.round(e.getBoundingClientRect().right));
  await expect(page.getByText("+7", { exact: true })).toBeVisible();
  expect(await right("+7")).toBe(await right("+8"));
});
