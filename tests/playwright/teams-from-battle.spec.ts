/**
 * "From a battle" on the Teams page — the champions
 * you just fought with ARE the team you want to build, so the recorder's
 * fights make one directly here. The menu offers the LIVE fight (from the
 * recorder's memory, as soon as its first turn lands) above the archived
 * ones, which is why the button no longer says "last".
 *
 * The same `useFightSeeds` the Optimizer's "Plan a past battle" and the
 * team fight view already reads, so the join it does (hero TYPE id against the
 * roster, missing champions dropped) is pinned by
 * `optimizer-fight-seed.spec.ts` and not repeated. What this file pins is the
 * TEAMS side: the fight becomes a team, named after its champions, with them
 * as members — in ONE save, which is the part that broke when the team and
 * its members were written separately.
 */
import { expect, test, type Page } from "./fixtures";
import { mockTauri, readInvokeLog } from "./tauri-mock";

/** The mock roster is Kael (roster id 60, TYPE id 1001) and Athel (61, 1022).
 *  A fight names TYPE ids — never 60/61, or the spec cannot fail on the
 *  battle-instance-id bug it inherits the fixture from.
 *
 *  `stageId` 1250 is in NO ladder on purpose — it is the "place we cannot
 *  name" case, which must still seed a team. A fight whose stage DOES resolve
 *  is `DRAGON_FIGHT` below. */
const FIGHT = {
  key: "0000001700000-stage1250",
  startedMs: Date.now() - 30 * 60_000,
  turns: 12,
  stageId: 1250,
  engineVersion: 11700,
  allies: ["Kael", "Athel"],
  allyTypeIds: [1001, 1022],
  enemies: ["Hellrazor"],
  enemyTypeIds: [22066],
  hasBoss: true,
  skillsCast: [403],
  effectsSeen: ["Stun"],
  victory: false,
};

/** The same fight, fought somewhere the corpus can place: Dragon's Lair
 *  stage 7 (`2069007`), whose region 206 is in `navigation.dungeonRegions` and
 *  so resolves all the way to a `FightPlace`. */
const DRAGON_FIGHT = { ...FIGHT, key: "0000001700000-stage2069007", stageId: 2069007 };

async function openTeams(
  page: Page,
  fights: unknown[] = [FIGHT],
  more: Record<string, unknown> = {},
) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { fight_archive_list: fights, ...more } });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
}

test("a past fight becomes a team, named after who fought it", async ({ page }) => {
  await openTeams(page);

  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "From a battle" }).click();
  await page.getByRole("menuitem", { name: /Kael.*Athel/ }).click();

  // The team is made and shown — named by its champions, since stage 1250
  // is a place this build cannot name (a placed fight is named by its stage).
  await expect(page.getByText("Kael · Athel").first()).toBeVisible();

  // ONE save carries the team AND its members: created first and filled by a
  // second write, the second read the render's stale teams and dropped the
  // team it was meant to fill.
  const writes = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  expect(writes).toHaveLength(1);
  const gp = writes[0].args.teams as {
    order: string[];
    teams: Record<string, { name: string; entries: Record<string, unknown> }>;
  };
  expect(gp.order).toHaveLength(1);
  const team = gp.teams[gp.order[0]];
  expect(team.name).toBe("Kael · Athel");
  // Members are the ROSTER ids the type ids joined to, snapshots and all.
  expect(Object.keys(team.entries).sort()).toEqual(["60", "61"]);
});

test("an empty archive says so rather than opening a menu with nothing in it", async ({ page }) => {
  await openTeams(page, []);
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "From a battle" }).click();
  await expect(page.getByRole("menuitem", { name: /No recent battles|no recent/i })).toBeVisible();
});

test("a team seeded from a battle is aimed at where that battle ran", async ({ page }) => {
  // The dragon itself (type 22083, wave 3 of stage 2069007): the one sheet
  // the whole-stage fold needs to state a number at all.
  await openTeams(page, [DRAGON_FIGHT], {
    hero_stats: {
      "22083": {
        hp: 20000,
        atk: 900,
        def: 700,
        spd: 110,
        res: 40,
        acc: 0,
        critRate: 15,
        critDmg: 50,
        boss: true,
      },
    },
  });

  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "From a battle" }).click();
  await page.getByRole("menuitem", { name: /Kael.*Athel/ }).click();

  // The point of the whole feature: the team knows WHERE, not just who. The
  // seed used to drop the archive's stage, so every team born this way opened
  // at Nowhere and the user re-picked a place they had just fought.
  //
  // The save lands once the stage has RESOLVED (the aim below reads the
  // line-up corpus), so it is polled for rather than read off the log at once.
  await expect
    .poll(
      async () =>
        (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").length,
    )
    .toBeGreaterThan(0);
  const writes = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  const gp = writes.at(-1)!.args.teams as {
    order: string[];
    teams: Record<
      string,
      {
        name: string;
        battle: { place: unknown };
        plan: { enemy: { source: unknown; hp: number; def: number } | null } | null;
      }
    >;
  };
  // LOSSLESS: the difficulty and the game's own stage id ride along, so the
  // team reopens on exactly the ladder the battle ran on.
  const team = gp.teams[gp.order[0]];
  // Named by WHERE it fought, not who: the champions
  // are on the row's faces already, and a farm team is known by its stage.
  expect(team.name).toBe("Dragon's Lair · Stage 7 · Normal");
  expect(team.battle.place).toEqual({
    t: "dungeon",
    region: "dragon",
    difficulty: "None",
    stage: 7,
    stageId: 2069007,
  });
  // AND aimed there: the place alone left the
  // Optimizer's Team setup Enemy card naming the stage over all-zero numbers
  // until the user re-picked the stage by hand. The team's shared enemy is
  // the whole stage, numbers filled — the same write the Where row makes.
  expect(team.plan?.enemy?.source).toMatchObject({ t: "stage" });
  expect(team.plan?.enemy?.hp).toBeGreaterThan(0);
  expect(team.plan?.enemy?.def).toBeGreaterThan(0);
});

test("a seeded stage with no corpus rows reads the captured tuning", async ({ page }) => {
  // Champion Proving Grounds carries no tuning rows of its own; the
  // recorder's capture is the only witness (the
  // seeded team opened on the settings defaults where the picker states the
  // fight's numbers). SPD 130 own + 170 captured = 300, and nothing else
  // touches SPD, so 300 in the saved plan means the capture was folded.
  await openTeams(page, [{ ...FIGHT, key: "0000001700000-stage2199027", stageId: 2199027 }], {
    hero_stats: {
      "23670": {
        hp: 592905,
        atk: 7297,
        def: 6081,
        spd: 130,
        res: 30,
        acc: 0,
        critRate: 15,
        critDmg: 50,
        boss: false,
      },
    },
    stage_tuning: {
      "2199027": [
        {
          slot: 0,
          type_id: 23670,
          percent: { Health: 4.91, Attack: -0.1, Defence: -0.17 },
          flat: { Speed: 170, Resistance: 320, Accuracy: 350 },
        },
      ],
    },
  });

  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "From a battle" }).click();
  await page.getByRole("menuitem", { name: /Kael.*Athel/ }).click();

  await expect
    .poll(
      async () =>
        (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").length,
    )
    .toBeGreaterThan(0);
  const gp = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").at(-1)!
    .args.teams as {
    order: string[];
    teams: Record<string, { plan: { enemy: { spd: number } | null } | null }>;
  };
  expect(gp.teams[gp.order[0]].plan?.enemy?.spd).toBe(300);
});

test("a battle whose stage we cannot place still seeds its champions", async ({ page }) => {
  // Best-effort, never a failure: a capture with no setup (`stageId` 0) or an
  // id from newer content than this build's corpus must seed exactly as it did
  // before — members in, place simply unset.
  await openTeams(page, [FIGHT]);

  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "From a battle" }).click();
  await page.getByRole("menuitem", { name: /Kael.*Athel/ }).click();

  const writes = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  const gp = writes.at(-1)!.args.teams as {
    order: string[];
    teams: Record<string, { battle: { place: unknown }; entries: Record<string, unknown> }>;
  };
  const team = gp.teams[gp.order[0]];
  expect(team.battle.place).toBeNull();
  expect(Object.keys(team.entries).sort()).toEqual(["60", "61"]);
});

test("the fight being fought right now is offered before it is archived", async ({ page }) => {
  // A fight reaches the archive only when it ENDS, and then only once the
  // result dialog has been read — up to 15 s later, and never at all for a
  // fight whose dialog does not resolve. Everything a seed needs is settled at
  // the first turn, so the recorder's MEMORY is the other source: an empty
  // archive with a live fight in it still offers that fight.
  await openTeams(page, [], { recorder_digests: [FIGHT] });

  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "From a battle" }).click();
  await page.getByRole("menuitem", { name: /Kael.*Athel/ }).click();

  const writes = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  const gp = writes.at(-1)!.args.teams as {
    order: string[];
    teams: Record<string, { entries: Record<string, unknown> }>;
  };
  expect(Object.keys(gp.teams[gp.order[0]].entries).sort()).toEqual(["60", "61"]);
});

test("one fight in both memory and the archive is offered once", async ({ page }) => {
  // The live row and the archived row are the same fight digested twice, so
  // they share a key — union, never concatenate, or the menu shows the battle
  // you just fought twice over.
  await openTeams(page, [FIGHT], { recorder_digests: [FIGHT] });

  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "From a battle" }).click();
  await expect(page.getByRole("menuitem", { name: /Kael.*Athel/ })).toHaveCount(1);
});

test("the squad standing in the game's picker is offered above the past fights", async ({
  page,
}) => {
  // Roster ids, not type ids: the picker answers in the game's own hero-id
  // space, which IS the roster's — unlike an archived fight, which carries
  // type ids and has to be joined.
  await openTeams(page, [FIGHT], { picker_squad: [60, 61] });

  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "From a battle" }).click();
  const live = page.getByRole("menuitem").filter({ hasText: "Picked in the game right now" });
  await expect(live).toBeVisible();
  await live.click();

  const writes = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  const gp = writes.at(-1)!.args.teams as {
    order: string[];
    teams: Record<string, { entries: Record<string, unknown> }>;
  };
  expect(Object.keys(gp.teams[gp.order[0]].entries).sort()).toEqual(["60", "61"]);
});

test("no picker open means no live row, and the archive still shows", async ({ page }) => {
  // The live row comes and goes with the game's own picker; its absence must
  // not disturb the menu that was always there.
  await openTeams(page, [FIGHT], { picker_squad: null });

  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "From a battle" }).click();
  await expect(
    page.getByRole("menuitem").filter({ hasText: "Picked in the game right now" }),
  ).toHaveCount(0);
  await expect(page.getByRole("menuitem", { name: /Kael.*Athel/ })).toBeVisible();
});

test("a farm run is one row across its champion swaps, and each team opens from it", async ({
  page,
}) => {
  // A farm run is several repeats of one battle: it
  // folds into one row even though the farm swapped champions, and its
  // chevron offers each team the run fielded. A battle no farm played keeps
  // a row of its own, even with the same team.
  await openTeams(page, [
    { ...FIGHT, key: "farm-2", allies: ["Kael"], allyTypeIds: [1001], farmRunId: "run-1" },
    { ...FIGHT, key: "farm-1", startedMs: FIGHT.startedMs - 60_000, farmRunId: "run-1" },
    { ...FIGHT, key: "own", startedMs: FIGHT.startedMs - 120_000 },
  ]);
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "From a battle" }).click();

  const farm = page.getByRole("menuitem").filter({ hasText: "Farm:" });
  await expect(farm).toHaveCount(1);
  await expect(page.getByRole("menuitem", { name: /Kael.*Athel/ })).toHaveCount(1);

  await farm.hover();
  const teams = page.getByRole("menu").last().getByRole("menuitem");
  await expect(teams).toHaveCount(2);
  // The older battle's team — Kael AND Athel, where the row seeds Kael alone.
  await teams.last().click();
  await expect
    .poll(async () => {
      const w = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").at(-1);
      const gp = w?.args.teams as
        | { order: string[]; teams: Record<string, { entries: Record<string, unknown> }> }
        | undefined;
      return gp ? Object.keys(gp.teams[gp.order[0]].entries).sort() : null;
    })
    .toEqual(["60", "61"]);
});
