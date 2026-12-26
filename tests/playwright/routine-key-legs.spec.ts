/**
 * THE KEY LEGS: a
 * Demon Lord leg lists every difficulty as "every day", "left-over keys" or
 * off, and its key plan says where each key of the day goes; a Doom Tower
 * leg can climb in the background; a Cursed City leg plays Hard first; a
 * Grim Forest leg keeps its retries and redraws; a Live Arena leg keeps
 * how many gems a day its bought refills may cost (its draft is the team's).
 */
import { addStep, menuRow } from "./menus";
import { DAY_MS } from "../../src/timeUnits";
import { expect, test } from "./fixtures";
import { pointerDrag } from "./drag";
import { byArg, mockTauri, readInvokeLog, storeWithTeams, teamOf } from "./tauri-mock";
import { openPage } from "./nav";

const KEY_STATE = {
  clanBoss: {
    keys: 2,
    maxKeys: 2,
    keyHours: 6,
    refreshHourUtc: 10,
    startMs: Date.now() - 3_600_000,
    damage: { Nightmare: 41_000_000 },
    spent: { Nightmare: 1 },
    quickMax: "UltraNightmare",
    topPercent: 6,
  },
  factionWars: { keys: {}, best: [], hardOpen: false },
  doomTower: null,
  cursedCity: null,
  grimForest: null,
};

test("a Demon Lord leg plans the day's keys and is saved", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      // The Demon Lord's picker lists its own group of saved teams, not the
      // arenas' (their list must not show up here).
      arena_saved_teams: [{ id: 7, name: "Arena Team", position: 1, heroIds: [3] }],
      key_leg_saved_teams: [{ id: 105, name: "CB Team", position: 5, heroIds: [1, 2] }],
      key_leg_state: KEY_STATE,
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();

  await addStep(page, "Demon Lord");
  const dialog = page.getByRole("dialog");
  // Nightmare's top chest is won today; Ultra Nightmare was never played, so
  // no left-over key is spent until a key there says what one deals.
  await expect(dialog.getByText("Top chest won today")).toBeVisible();
  await expect(
    dialog.getByText("Left-over keys wait until Ultra Nightmare has been played today."),
  ).toBeVisible();
  await expect(dialog.getByText("Play again within 6 h. Then no key is lost.")).toBeVisible();

  // ONE team plays: picked from a list, never ticked.
  await dialog.getByRole("button", { name: "Team", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: /Arena Team/ })).toHaveCount(0);
  await page.getByRole("menuitem", { name: /CB Team/ }).click();
  // HOW EACH TEAM FIGHTS is on its own row: a game
  // team with no plan of ours behind it starts on Quick battle, and its
  // Play by plan is dead. Four ways are a drop-down in this column.
  const way = dialog.getByRole("combobox", { name: "Battle mode" });
  await expect(way).toHaveText("Quick battle");
  await way.click();
  await expect(page.getByRole("option", { name: "Battle plan" })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
  await page.getByRole("option", { name: "Auto battle" }).click();
  await dialog.getByRole("button", { name: "Save step" }).click();

  await expect(page.getByText("Every day: Ultra Nightmare, Nightmare")).toBeVisible();
  const saved = (await readInvokeLog(page))
    .filter((c) => c.command === "store_save_family" && c.args.family === "routines")
    .at(-1)!.args.value as { list: { steps: unknown[] }[] };
  expect(saved.list[0]!.steps[0]).toMatchObject({
    k: "clanBoss",
    finish: ["UltraNightmare", "Nightmare"],
    spare: ["Brutal", "Hard"],
    teamId: 105,
    ways: { "105": "auto" },
  });
});

test("a Doom Tower leg can climb in the background", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      key_leg_state: KEY_STATE,
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();

  await addStep(page, "Doom Tower");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("checkbox", { name: "Hard" })).toBeChecked();
  // Bosses and secret rooms: dead while the climb
  // plays them its own way, live under a background climb.
  const bossWay = dialog.getByRole("group", { name: "Bosses and secret rooms" });
  await expect(bossWay.getByRole("button", { name: "Best move" })).toBeDisabled();
  await dialog.getByRole("radio", { name: /Background auto-climb/ }).check();
  await bossWay.getByRole("button", { name: "Best move" }).click();
  // The silver keys farm one boss per rotation, the highest won by default.
  // The rows carry no caption (each rotation's name heads them); the farm's
  // choices still name themselves to a screen reader.
  await expect(dialog.getByRole("group", { name: "Boss to farm" }).first()).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Highest won" }).first()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await dialog.getByRole("button", { name: "Save step" }).click();
  await expect(page.getByText("Around every boss")).toBeVisible();
  await expect(page.getByText("Background", { exact: true })).toBeVisible();
  const saved = (await readInvokeLog(page))
    .filter((c) => c.command === "store_save_family" && c.args.family === "routines")
    .at(-1)!.args.value as { list: { steps: unknown[] }[] };
  expect(saved.list[0]!.steps[0]).toMatchObject({ how: "background", bossHow: "best" });
});

test("a Faction Wars crypt is one line: difficulty, stage and team", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      key_leg_state: KEY_STATE,
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();

  await addStep(page, "Faction Wars");
  const dialog = page.getByRole("dialog");
  // The empty choices read as values, not as a collapsed list.
  await expect(dialog.getByText("Highest won").first()).toBeVisible();
  // No team picked: the crypt plays the team the game keeps on its picker.
  await expect(dialog.getByText("The game's team").first()).toBeVisible();
  const row = dialog.getByRole("group", { name: "Banner Lord Crypt" });
  const stage = dialog.getByText("Highest won").first();
  const [a, b] = [await row.boundingBox(), await stage.boundingBox()];
  expect(Math.abs((a?.y ?? 0) - (b?.y ?? 100))).toBeLessThan(20);
});

test("a crypt plays BEST with its own pre-play, and its row holds still", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      key_leg_state: KEY_STATE,
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();
  await addStep(page, "Faction Wars");
  const dialog = page.getByRole("dialog");
  // One pre-play chip per crypt: live on Auto too.
  const prePlay = dialog.getByRole("button", { name: "Pre-play", exact: true });
  await expect(prePlay.first()).toBeEnabled();
  // Only Off, On or the search: its settings are each team's own, on the
  // Teams page — a leg carries none.
  await expect(dialog.getByText("Look for better skill casts")).toHaveCount(0);
  await expect(dialog.getByText("How far back")).toHaveCount(0);
  await expect(dialog.getByText("Not before turn")).toHaveCount(0);
  const before = await prePlay.first().boundingBox();
  // BEST needs no battle plan: the game's team on the picker plays it.
  await dialog.getByRole("combobox", { name: "Battle mode" }).first().click();
  await page.getByRole("option", { name: "Best move", exact: true }).click();
  expect(
    await prePlay
      .first()
      .boundingBox()
      .then((b) => b && { x: b.x, y: b.y }),
  ).toEqual(before && { x: before.x, y: before.y });
  await prePlay.first().click();
  // Best move never searches: that option is dimmed, with its reason.
  await expect(
    page.getByRole("menuitem").filter({ hasText: "Find better skill casts" }),
  ).toHaveAttribute("aria-disabled", "true");
  await page.getByRole("menuitem").filter({ hasText: /^On/ }).click();
  await expect(prePlay.first()).toContainText("Pre-play");
  // The next crypt keeps its own: still Off.
  await expect(prePlay.nth(1)).toContainText("Pre-play: Off");
  await dialog.getByRole("button", { name: "Save step" }).click();

  const saved = (await readInvokeLog(page))
    .filter((c) => c.command === "store_save_family" && c.args.family === "routines")
    .at(-1)!.args.value as { list: { steps: { rows: unknown[]; prePlay?: unknown }[] }[] };
  const step = saved.list[0]!.steps[0]!;
  expect(step.prePlay).toBeUndefined();
  expect(step.rows[0]).toMatchObject({ how: "best", prePlay: "on" });
  expect(step.rows[1]).toMatchObject({ how: "auto", prePlay: "off" });
});

test("the nav rail shows the key resources, short and summed", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      resource_ids: {
        Silver: 91_700_000,
        AllianceBossKey: 1.97,
        FractionWarKey_Orcs: 3,
        FractionWarKey_Dwarves: 4,
        DoomTowerGoldKey: 5,
        Token: 9,
        Energy: 7124.4,
      },
    },
  });
  await page.goto("/");
  const figure = (key: string) => page.locator(`[data-rail-resource="${key}"]`);
  // A big figure reads the battle screens' short way.
  await expect(figure("Silver")).toHaveText("91.7M");
  // A key filling up keeps one decimal, cut: 1.97 is not two keys yet.
  await expect(figure("AllianceBossKey")).toHaveText("1.9");
  // Every crypt's keys together.
  await expect(figure("FractionWarKey_")).toHaveText("7");
  await expect(figure("DoomTowerGoldKey")).toHaveText("5");
  // Classic tokens fill up too: one decimal even when whole, below the cap.
  await expect(figure("Token")).toHaveText("9.0");
  // At or past its cap a filling resource is whole.
  await expect(figure("Energy")).toHaveText("7124");
  // Held by nobody is none.
  await expect(figure("ChampionJourney_RerunKey")).toHaveText("0");
});

test("at the least height the rail scrolls to its last figure; the icon rail drops them", async ({
  page,
}) => {
  // The narrowest window with the wide rail, at tauri.conf.json's minHeight.
  await page.setViewportSize({ width: 1280, height: 540 });
  await mockTauri(page, { overrides: { resource_ids: { ChampionJourney_RerunKey: 2 } } });
  await page.goto("/");
  const last = page.locator('[data-rail-resource="ChampionJourney_RerunKey"]');
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(last).toHaveText("2");
  // Narrower, the nav is an icon rail: Home shows the resources instead.
  await page.setViewportSize({ width: 1279, height: 540 });
  await expect(page.locator("[data-rail-resource]")).toHaveCount(0);
});

test("the settings switch takes the rail's resources away", async ({ page }) => {
  await mockTauri(page, { overrides: { resource_ids: { Gem: 40 } } });
  await page.goto("/");
  const gems = page.locator('[data-rail-resource="Gem"]');
  await expect(gems).toHaveText("40");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("switch", { name: "Show resources in the sidebar" }).click();
  await expect(gems).toHaveCount(0);
});

test("a rail figure hidden from its menu comes back from the panel's", async ({ page }) => {
  await mockTauri(page, { overrides: { resource_ids: { Gem: 40 } } });
  await page.goto("/");
  const gems = page.locator('[data-rail-resource="Gem"]');
  await expect(gems).toHaveText("40");
  await gems.click({ button: "right" });
  await menuRow(page, "Hide").click();
  await expect(gems).toHaveCount(0);
  // It is a setting: saved in the config, where an agent reaches it too.
  await expect
    .poll(async () => {
      const saves = (await readInvokeLog(page)).filter((c) => c.command === "save_config");
      const last = saves.at(-1)?.args as { config: { nav: { hidden_resources: string[] } } };
      return last?.config.nav.hidden_resources;
    })
    .toEqual(["Gem"]);
  // A figure's menu leads to the panel's, as every row's leads to its owner's.
  await page.locator('[data-rail-resource="Energy"]').click({ button: "right" });
  await menuRow(page, "Menu of Resources").click();
  await menuRow(page, "Show all").click();
  await expect(gems).toHaveText("40");
});

test("a key leg's day outlives a restart: its card lists the stored log", async ({ page }) => {
  // No routine has played in this session — what the app sees after a restart.
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: null,
        routines: { list: [{ id: "r1", name: "Daily", steps: [{ id: "s1", k: "clanBoss" }] }] },
        legLog: {
          legs: {
            s1: [
              { atMs: Date.now() - 60_000, text: "Ultra Nightmare", heroIds: [], won: true },
              { atMs: Date.now() - 2 * DAY_MS, text: "Brutal", heroIds: [], won: false },
            ],
          },
        },
      }),
      key_leg_state: KEY_STATE,
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  const card = page.getByTestId("leg-log");
  await expect(card.getByText("Ultra Nightmare")).toBeVisible();
  // Today only: the line from two days ago stays out.
  await expect(card.getByText("Brutal")).toHaveCount(0);
});

test("a Cursed City leg plays Hard first and keeps its retries", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      key_leg_state: {
        ...KEY_STATE,
        // Two Hard stages won this rotation (Cobblemarket 1 and 2).
        cursedCity: { keys: 8, keysRequired: 3, passed: [10012001, 10012002], keyStages: {} },
      },
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();

  await addStep(page, "Cursed City");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("checkbox", { name: "Hard" })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "Normal" })).toBeChecked();
  // 100 stages and Amius per difficulty.
  await expect(dialog.getByText("2 of 101 won")).toBeVisible();
  // Hardest first and Amius first unless asked otherwise.
  await expect(dialog.getByRole("button", { name: "Hardest first" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await dialog.getByRole("button", { name: "Easiest first" }).click();
  await dialog.getByRole("button", { name: "Last", exact: true }).click();
  // No team has a battle plan: the picker is dead, the game's auto plays.
  await expect(dialog.getByRole("radio", { name: /Battle plan/ })).toBeDisabled();
  await dialog.getByRole("spinbutton").last().fill("2");
  await dialog.getByRole("button", { name: "Save step" }).click();

  await expect(page.getByRole("img", { name: "2 retries", exact: true })).toBeVisible();
  await expect(page.getByText("Easiest first")).toBeVisible();
  await expect(page.getByText("Amius last")).toBeVisible();
  await expect(page.getByText("The app uses the game's team on every stage.")).toBeVisible();
  const saved = (await readInvokeLog(page))
    .filter((c) => c.command === "store_save_family" && c.args.family === "routines")
    .at(-1)!.args.value as { list: { steps: unknown[] }[] };
  expect(saved.list[0]!.steps[0]).toMatchObject({
    k: "cursedCity",
    difficulties: ["Hard", "Normal"],
    planTeamId: null,
    retries: 2,
    order: "easiest",
    amius: "last",
  });
});

test("a Cursed City leg puts on the gear of the one gear team it names", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams({ t1: teamOf([60, 61], { name: "City Farm" }) }),
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      key_leg_state: KEY_STATE,
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();
  await addStep(page, "Cursed City");
  const dialog = page.getByRole("dialog");
  // GEAR TEAM: no switch, one team, apart from the
  // battle mode; none until picked.
  await expect(dialog.getByText("Equip the saved gear", { exact: false })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Gear team", exact: true }).click();
  await page.getByRole("menuitem", { name: /City Farm/ }).click();
  await dialog.getByRole("radio", { name: /Best move/ }).check();
  await dialog.getByRole("button", { name: "Save step" }).click();
  const saved = (await readInvokeLog(page))
    .filter((c) => c.command === "store_save_family" && c.args.family === "routines")
    .at(-1)!.args.value as { list: { steps: Record<string, unknown>[] }[] };
  const step = saved.list[0]!.steps[0]!;
  expect(step).toMatchObject({ k: "cursedCity", gearTeamId: "t1", best: true, planTeamId: null });
  expect(step.gear).toBeUndefined();
});

test("a Grim Forest leg plays Hard first and keeps its redraws", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      key_leg_state: {
        ...KEY_STATE,
        grimForest: {
          energy: 27,
          per: {
            Hard: {
              decks: [],
              cards: [101, 406],
              redraws: 4,
              charms: 14,
              crowns: 0,
              spawns: [],
              chests: null,
            },
            Normal: {
              decks: [],
              cards: [],
              redraws: 2,
              charms: 0,
              crowns: 0,
              spawns: [],
              chests: null,
            },
          },
          difficulty: null,
          slots: [],
          charmGoal: null,
        },
      },
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();

  await addStep(page, "Grim Forest");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("checkbox", { name: "Hard" })).toBeChecked();
  await expect(dialog.getByRole("checkbox", { name: "Normal" })).toBeChecked();
  await expect(dialog.getByText("27 Distorted Energy today.", { exact: false })).toBeVisible();
  // The tab's difficulty says what the game holds for it, inside its frame.
  const frame = dialog.getByTestId("forest-difficulty");
  await expect(
    frame.getByText("14 charms · 4 redraw tokens · 2 trait cards you have"),
  ).toBeVisible();
  await frame.getByRole("tab", { name: "Normal" }).click();
  await expect(
    frame.getByText("0 charms · 2 redraw tokens · 0 trait cards you have"),
  ).toBeVisible();
  await frame.getByRole("tab", { name: "Hard" }).click();
  // The plan is the difficulty's; the limits are
  // the leg's, outside the frame.
  await expect(frame.getByText("Battle mode", { exact: true })).toHaveCount(1);
  await expect(frame.getByText("Retries", { exact: true })).toHaveCount(0);
  // No deck committed in game yet: no deck team to show.
  await expect(dialog.getByText("No deck is set in the game yet.").first()).toBeVisible();
  // The number in the innermost row that holds the label.
  const field = (label: string) =>
    dialog
      .locator("div")
      .filter({ has: page.getByText(label, { exact: true }) })
      .filter({ has: page.getByRole("spinbutton") })
      .last()
      .getByRole("spinbutton");
  await field("Retries").fill("2");
  // A number field: a click selects it whole, so
  // typing replaces it; emptied, it STAYS empty while you are in it, and
  // only leaving puts the value the leg settled on back.
  const keep = field("Redraws a run");
  await keep.click();
  await page.keyboard.type("7");
  await expect(keep).toHaveValue("7");
  await page.keyboard.press("Backspace");
  await expect(keep).toHaveValue("");
  await keep.blur();
  await expect(keep).toHaveValue("0");
  await keep.fill("3");
  // Trait cards: the tie breakers' control, every
  // stat always in it. A press takes none out; a drag moves SPD to the front.
  const hard = dialog.getByTestId("trait-order").first();
  await hard.getByRole("button", { name: "Ignore DEF" }).click();
  await expect(hard.getByRole("button", { name: "Ignore DEF" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const stats = hard.getByRole("button", { pressed: true });
  await pointerDrag(page, stats.nth(1), stats.nth(0));
  // The leader aura: one order, every key always in it;
  // a drag puts ATK/DEF before SPD.
  const aura = dialog.getByTestId("forest-leader-aura").first();
  const auraKeys = aura.getByRole("button", { pressed: true });
  await expect(auraKeys).toHaveCount(5);
  await pointerDrag(page, auraKeys.nth(1), auraKeys.nth(0));
  // The roles: the account's own, three to start; a
  // fourth is added, and Hard's pick order takes the damage dealers first.
  await expect(dialog.getByRole("textbox", { name: "Role name" })).toHaveCount(3);
  await dialog.getByRole("button", { name: "Add role" }).click();
  await expect(dialog.getByRole("textbox", { name: "Role name" })).toHaveCount(4);
  // Every role stands in the order at 0; DD, the
  // first, is given a count straight away.
  const picks = dialog.getByTestId("forest-picks").first();
  await expect(picks.getByRole("spinbutton")).toHaveCount(4);
  await picks.getByRole("spinbutton").first().fill("1");
  // The toggle beside the count makes the line a must.
  const must = picks.getByRole("button", { name: "Must have" });
  await expect(must).toHaveCount(4);
  await expect(must.first()).toHaveAttribute("aria-pressed", "false");
  await must.first().click();
  await expect(must.first()).toHaveAttribute("aria-pressed", "true");
  // Fill sits under the pick order, as on a Live Arena team.
  await picks.getByRole("button", { name: "One of each first" }).click();
  await dialog.getByRole("button", { name: "Save step" }).click();

  await expect(page.getByRole("img", { name: "2 retries", exact: true })).toBeVisible();
  const saved = (await readInvokeLog(page))
    .filter((c) => c.command === "store_save_family" && c.args.family === "routines")
    .at(-1)!.args.value as { list: { steps: unknown[] }[] };
  expect(saved.list[0]!.steps[0]).toMatchObject({
    k: "grimForest",
    difficulties: ["Hard", "Normal"],
    plans: {},
    // The first try's pick order (a pick order per try).
    retries: 2,
    redrawAfter: null,
    redraws: 3,
  });
  const firstTry = (
    saved.list[0]!.steps[0] as { picks: Record<string, { lines: unknown[]; fill: string }[]> }
  ).picks.Hard![0]!;
  expect(firstTry.fill).toBe("each");
  const firstLines = firstTry.lines;
  expect(firstLines.slice(0, 3)).toEqual([
    { roleId: "dd", count: 1, must: true },
    { roleId: "debuffer", count: 0 },
    { roleId: "reviver", count: 0 },
  ]);
  expect(firstLines).toHaveLength(4);
  const traits = (saved.list[0]!.steps[0] as { traits: Record<string, string[]> }).traits;
  expect(traits.Hard!.slice(0, 2)).toEqual(["Speed", "IgnoreDefence"]);
  expect(traits.Hard).toHaveLength(9);
  const leaders = (saved.list[0]!.steps[0] as { leaders: Record<string, string[]> }).leaders;
  expect(leaders.Hard).toEqual(["skillStat", "Speed", "Accuracy", "Resistance", "CriticalChance"]);
  // The roles are saved with the account's teams, not the leg.
  const teams = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").at(-1)!
    .args.teams as { forest: { roles: { id: string }[] } };
  expect(teams.forest.roles.map((r) => r.id).slice(0, 3)).toEqual(["dd", "debuffer", "reviver"]);
  expect(teams.forest.roles).toHaveLength(4);
});

test("a Live Arena leg buys refills up to its gems and is saved", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      key_leg_state: KEY_STATE,
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();

  await addStep(page, "Live Arena");
  const dialog = page.getByRole("dialog");
  // No team is placed at Live Arena: the leg drafts from the first one there.
  await expect(dialog.getByRole("button", { name: "Team" })).toBeDisabled();
  await dialog.getByRole("radio", { name: /buy more with gems/ }).check();
  // The last number field: the gems its refills may cost a day.
  await dialog.getByRole("spinbutton").last().fill("50");
  // Beside it: the minutes Live Arena must still be open for gems to buy.
  const spins = dialog.getByRole("spinbutton");
  const minutes = spins.nth((await spins.count()) - 2);
  await expect(minutes).toHaveValue("20");
  await minutes.fill("25");
  await dialog.getByRole("button", { name: "Save step" }).click();

  await expect(page.getByText("Until tokens run out")).toBeVisible();
  await expect(
    page.getByText("No team is used at Live Arena. Set one on the “Teams” page."),
  ).toBeVisible();
  const saved = (await readInvokeLog(page))
    .filter((c) => c.command === "store_save_family" && c.args.family === "routines")
    .at(-1)!.args.value as { list: { steps: unknown[] }[] };
  expect(saved.list[0]!.steps[0]).toMatchObject({
    k: "liveArena",
    teamId: null,
    times: 0,
    gear: false,
    seasonRewards: true,
    refill: "buy",
    perDay: false,
    refillWithinHours: 168,
    gemsPerDay: 50,
    minSessionMinutes: 25,
  });
});

test("an Iron Twins leg buys the key refill on the affinities it is switched on for", async ({
  page,
}) => {
  // Today (UTC): one keep is open, another opens tomorrow.
  const today = new Date().getUTCDay();
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", { arenaLog: null, routines: null }),
      key_leg_saved_teams: [{ id: 105, name: "Twins Team", position: 5, heroIds: [1, 2] }],
      key_leg_state: {
        ...KEY_STATE,
        ironTwins: {
          keys: 4,
          maxKeys: 6,
          openDays: {
            VoidDoubleAscendDungeon: [(today + 1) % 7],
            SpiritDoubleAscendDungeon: [today],
          },
          best: { SpiritDoubleAscendDungeon: 12 },
        },
      },
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "No routine yet" }).click();
  await page.getByRole("button", { name: "New routine" }).click();

  await addStep(page, "Iron Twins Fortress");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("4 of 6 keys")).toBeVisible();
  await expect(dialog.getByText("Open today")).toHaveCount(1);
  await expect(dialog.getByText("Highest won (12)")).toBeVisible();
  // One switch per affinity: each day buys its own refill, or none.
  const refill = dialog.getByRole("switch", { name: "Buy the key refill" });
  await expect(refill).toHaveCount(4);
  await refill.nth(1).click();
  // Each affinity is Off | On, as a crypt's Off | Normal | Hard.
  await dialog.getByRole("button", { name: "Off", exact: true }).first().click();
  // A loss keeps its key: the leg may try again, up to the retries in a row.
  await dialog.getByRole("spinbutton").last().fill("3");
  await dialog.getByRole("button", { name: "Save step" }).click();

  await expect(page.getByText("Buys the key refill")).toBeVisible();
  const saved = (await readInvokeLog(page))
    .filter((c) => c.command === "store_save_family" && c.args.family === "routines")
    .at(-1)!.args.value as { list: { steps: { rows: unknown[]; retries: number }[] }[] };
  expect(saved.list[0]!.steps[0]!.retries).toBe(3);
  const rows = saved.list[0]!.steps[0]!.rows;
  expect(rows).toHaveLength(4);
  // A new affinity plays the game's own team on its picker until one is picked.
  expect(rows[0]).toMatchObject({ on: false, teamId: null, refill: false, how: "auto" });
  expect(rows[1]).toMatchObject({ region: "SpiritDoubleAscendDungeon", refill: true });
});

test("while nothing plays, the Steps card shows today's ended run", async ({ page }) => {
  const now = Date.now();
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: null,
        routines: { list: [{ id: "r1", name: "Daily", steps: [{ id: "s1", k: "clanBoss" }] }] },
        legLog: {
          legs: {
            s1: [{ atMs: now - 60_000, text: "Ultra Nightmare", heroIds: [], won: true }],
          },
          // The run stored when it ended: a restart still shows it today.
          runs: {
            r1: {
              startedMs: now - 120_000,
              endedMs: now - 30_000,
              steps: {
                s1: { state: "done", ending: "done", won: 1, lost: 0, points: 0, note: "" },
              },
            },
          },
        },
      }),
      key_leg_state: KEY_STATE,
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  // The run's span and tally in the card's head, the step's own under it.
  await expect(page.getByText(/ – .* · 1 won · 0 lost · 0 points$/)).toBeVisible();
  await expect(page.getByRole("img", { name: "Done", exact: true })).toBeVisible();
});

test("the city plays BEST without a team, and a forest boss row has its own", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: null,
        routines: {
          list: [
            {
              id: "r1",
              name: "Daily",
              steps: [
                {
                  id: "gf",
                  k: "grimForest",
                  difficulties: ["Hard"],
                  bosses: { Hard: [{ typeIds: [7], planTeamId: null, picks: null }] },
                },
              ],
            },
          ],
        },
      }),
      key_leg_state: KEY_STATE,
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");

  // Cursed City: BEST is a battle mode of its own, and needs no team.
  await addStep(page, "Cursed City");
  let dialog = page.getByRole("dialog");
  const prePlay = (name: string) =>
    dialog
      .getByRole("group", { name: "Pre-play", exact: true })
      .getByRole("button", { name, exact: true });
  await dialog.getByRole("radio", { name: /^Best move/ }).check();
  // Best move never searches: that option is dimmed.
  await expect(prePlay("Find better skill casts")).toBeDisabled();
  await prePlay("On").click();
  await expect(prePlay("On")).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: "Save step" }).click();
  const savedSteps = async () =>
    (
      (await readInvokeLog(page))
        .filter((c) => c.command === "store_save_family" && c.args.family === "routines")
        .at(-1)!.args.value as { list: { steps: Record<string, unknown>[] }[] }
    ).list[0]!.steps;
  expect((await savedSteps()).find((s) => s.k === "cursedCity")).toMatchObject({
    best: true,
    planTeamId: null,
    // Pre-play is a word of its own.
    prePlay: "on",
  });

  // Grim Forest: the stored boss row follows the difficulty, so its own
  // pre-play is dead until it picks BEST.
  await page.getByText("Grim Forest", { exact: true }).first().dblclick();
  dialog = page.getByRole("dialog");
  const bosses = dialog.getByTestId("forest-bosses");
  await dialog.getByRole("radio", { name: /^Best move/ }).check();
  const rowSwitch = bosses.getByRole("button", { name: "Pre-play", exact: true });
  await expect(rowSwitch).toContainText("Pre-play: —");
  // Measured against its own card: the dialog may scroll the menu's
  // anchor into view, which moves the viewport, not the row.
  const at = async () => {
    const [r, b] = [await rowSwitch.boundingBox(), await bosses.boundingBox()];
    // Where it ends: it stands at the row's right end, and its words may
    // grow as its value changes.
    return r && b && { right: Math.round(r.x + r.width - b.x), y: r.y - b.y, height: r.height };
  };
  const before = await at();
  await bosses.getByRole("button", { name: /Battle plan/ }).click();
  await page.getByRole("menuitem", { name: /^Best move/ }).click();
  await expect(rowSwitch).toContainText("Pre-play: Off");
  expect(await at()).toEqual(before);
  await rowSwitch.click();
  await page.getByRole("menuitem").filter({ hasText: /^On/ }).click();
  await dialog.getByRole("button", { name: "Save step" }).click();
  expect((await savedSteps()).find((s) => s.k === "grimForest")).toMatchObject({
    best: ["Hard"],
    bosses: { Hard: [{ typeIds: [7], best: true, planTeamId: null, prePlay: "on" }] },
  });
});

test("a forest boss row is copied to the other difficulty, replacing the row there", async ({
  page,
}) => {
  // 28000 is the Main boss, 27020 a Mimic, 27066 a Minion: on both maps.
  const row = (typeIds: number[], best = false) => ({
    typeIds,
    planTeamId: null,
    best,
    picks: null,
  });
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: null,
        routines: {
          list: [
            {
              id: "r1",
              name: "Daily",
              steps: [
                {
                  id: "gf",
                  k: "grimForest",
                  difficulties: ["Hard"],
                  bosses: {
                    Hard: [row([28000], true)],
                    Normal: [row([27020]), row([27066, 28000])],
                  },
                },
              ],
            },
          ],
        },
      }),
      key_leg_state: KEY_STATE,
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByText("Grim Forest", { exact: true }).first().dblclick();
  const dialog = page.getByRole("dialog");
  const copy = dialog.getByTestId("forest-bosses").getByRole("button", { name: "To Normal" });
  // Normal is not ticked: nothing to copy to yet.
  await expect(copy).toBeDisabled();
  await dialog.getByRole("checkbox", { name: "Normal" }).check();
  await expect(copy).toBeEnabled();
  await copy.click();
  await dialog.getByRole("button", { name: "Save step" }).click();
  const steps = (
    (await readInvokeLog(page))
      .filter((c) => c.command === "store_save_family" && c.args.family === "routines")
      .at(-1)!.args.value as { list: { steps: Record<string, unknown>[] }[] }
  ).list[0]!.steps;
  // The row holding the Main boss went whole; the copy took its place.
  expect(steps[0]).toMatchObject({
    bosses: {
      Hard: [{ typeIds: [28000], best: true }],
      Normal: [
        { typeIds: [27020], best: false },
        { typeIds: [28000], best: true },
      ],
    },
  });
});

test("a forest difficulty's pick order, aura and gear team are copied to the other", async ({
  page,
}) => {
  const picks = [{ lines: [{ roleId: "dd", count: 2 }], fill: "each" }];
  await mockTauri(page, {
    overrides: {
      store_load_family: byArg("family", {
        arenaLog: null,
        routines: {
          list: [
            {
              id: "r1",
              name: "Daily",
              steps: [
                {
                  id: "gf",
                  k: "grimForest",
                  difficulties: ["Hard", "Normal"],
                  picks: { Hard: picks },
                  leaders: { Normal: ["Speed"] },
                  gearTeams: { Hard: { k: "none" } },
                },
              ],
            },
          ],
        },
      }),
      key_leg_state: KEY_STATE,
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByText("Grim Forest", { exact: true }).first().dblclick();
  const dialog = page.getByRole("dialog");
  const frame = dialog.getByTestId("forest-difficulty");
  // The block's copy, not a boss row's (there are none).
  await frame.getByRole("button", { name: "To Normal" }).click();
  await dialog.getByRole("button", { name: "Save step" }).click();
  const steps = (
    (await readInvokeLog(page))
      .filter((c) => c.command === "store_save_family" && c.args.family === "routines")
      .at(-1)!.args.value as { list: { steps: Record<string, unknown>[] }[] }
  ).list[0]!.steps;
  expect(steps[0]).toMatchObject({
    picks: { Hard: picks, Normal: picks },
    gearTeams: { Hard: { k: "none" }, Normal: { k: "none" } },
  });
  // Hard's aura was never set: Normal's goes back to the same default.
  expect((steps[0] as { leaders: Record<string, unknown> }).leaders.Normal).toBeUndefined();
});
