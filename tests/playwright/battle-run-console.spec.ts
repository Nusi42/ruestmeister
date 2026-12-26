/**
 * THE BATTLE SCREEN'S RUN PARTS (option A): the team
 * subject in the top bar, the ◆ Run card on the right — this many times, stop
 * after N losses, one split press — and the ◆ Record card reporting the
 * sitting as a row of ticks. The team's switches ride along to the backend.
 */
import { expect, test } from "./fixtures";
import { markBattleTeam, openBattleSubject, pickBattleChampions, pickBattleTeam } from "./picker";
import { heroRow, mockTauri, readInvokeLog, storeWithTeams, teamOf } from "./tauri-mock";

const SENNA = 8730;
const BALAR = 8640;
const SENNA_ID = 70;
const BALAR_ID = 71;

function store(battle: Record<string, unknown> = {}) {
  return {
    store_get: storeWithTeams(
      { t1: teamOf([SENNA_ID, BALAR_ID], { name: "Chimera Balar", battle }) },
      {
        champions: [
          { id: SENNA_ID, typeId: SENNA, name: "Senna Amberheart" },
          { id: BALAR_ID, typeId: BALAR, name: "Balar the Lost" },
        ],
      },
    ),
    hero_search: [
      heroRow(SENNA, "Senna Amberheart", "Sacred Order", "spirit", "legendary"),
      heroRow(BALAR, "Balar the Lost", "Knight Revenant", "void", "legendary"),
    ],
  };
}

test("the Run card plays the picked team on the open picker, N times, with its switches", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  // The game is on a champion picker that already holds these two.
  await mockTauri(page, {
    overrides: {
      ...store({
        how: { way: "auto", superRaid: false },
      }),
      picker_squad: [SENNA_ID, BALAR_ID],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();

  // Nobody is picked until the user picks (a guess
  // read as "it chose an arena team for my Chimera fight"). The subject is
  // the top bar's, the champion picker's shape.
  await pickBattleTeam(page, /Chimera Balar/);
  await expect(page.getByRole("button", { name: "Team: Chimera Balar" })).toBeVisible();
  // The press says how the picked team fights — the way is the team's.
  await expect(page.getByRole("button", { name: "Auto battle", exact: true })).toBeVisible();

  // Three battles this sitting, stopping after two losses in a row.
  const numbers = page.getByRole("spinbutton");
  await numbers.nth(0).fill("3");
  await numbers.nth(1).fill("2");

  // A picker is open, so the press plays HERE and asks nothing.
  await page.getByRole("button", { name: "Auto battle", exact: true }).click();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "test_battle"))
    .toBe(true);
  const call = (await readInvokeLog(page)).find((c) => c.command === "test_battle");
  expect(call?.args?.switches).toEqual({
    quick: false,
    auto: true,
    climb: false,
    background: false,
    superRaid: false,
  });
  // Nothing was opened: the team went onto the picker the game already had.
  expect((await readInvokeLog(page)).some((c) => c.command === "open_place")).toBe(false);

  // The Record card reports the sitting: battle 1 of 3, the tally, and the
  // multi-run's own Stop; the bar keeps the fight's. A fixed set of rows,
  // never one box per battle.
  await expect(page.getByText("1 of 3", { exact: true })).toBeVisible();
  await expect(page.getByText("0 won · 0 lost", { exact: true })).toBeVisible();
  await expect(page.getByText("Time per battle", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Finish", exact: true })).toBeVisible();
  // The hard stop is a press of its own beside it while a run plays.
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();
});

test("a pressed Finish turns in place until the game answers", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await mockTauri(page, {
    overrides: {
      ...store({ how: { way: "auto", superRaid: false } }),
      picker_squad: [SENNA_ID, BALAR_ID],
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await pickBattleTeam(page, /Chimera Balar/);
  await page.getByRole("spinbutton").nth(0).fill("3");
  await page.getByRole("button", { name: "Auto battle", exact: true }).click();
  const finish = page.getByRole("button", { name: "Finish", exact: true });
  const stop = page.getByRole("button", { name: "Stop", exact: true });
  await expect(finish).toBeVisible();
  const before = [await finish.boundingBox(), await stop.boundingBox()];
  // The battle under way plays to its end first: the glyph says it was heard.
  await finish.click();
  await expect(finish).toHaveAttribute("aria-busy", "true");
  await expect(finish.locator(".MuiCircularProgress-root")).toBeVisible();
  // Stop can still cut a slow Finish short, and nothing moved.
  await expect(stop).not.toHaveAttribute("aria-busy", "true");
  expect([await finish.boundingBox(), await stop.boundingBox()]).toEqual(before);
});

/** Dragon's Lair 1 — a dungeon, so the super raid switch is offered — with
 *  the game's own boxes read back: auto and super raid ticked in the game. */
const IN_GAME = {
  picker_squad: [SENNA_ID, BALAR_ID],
  picker_stage: 2069001,
  picker_switches: { quick: false, auto: true, climb: false, background: false, superRaid: true },
};

test("the squad in the game's picker is the subject, and plays as it stands", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await mockTauri(page, { overrides: { ...store(), ...IN_GAME } });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();

  // Nothing picked, a picker open: the team in the game is the subject, and
  // the press plays it AS THE GAME SHOWS IT — auto battle because its box
  // is ticked, super raid on because that one is; the plan-driven ways are
  // dead, because a team with no plan has nothing to drive; the climb boxes
  // are hidden.
  await expect(page.getByRole("button", { name: "Team: Team in the game" })).toBeVisible();
  const way = (name: string) =>
    page.getByRole("menuitem").filter({ has: page.getByText(name, { exact: true }) });
  await expect(page.getByRole("button", { name: "Auto battle", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Other ways to play" }).click();
  await expect(way("Auto battle")).toBeVisible();
  // Only what the game itself runs: no plan-driven way at all.
  await expect(way("Battle plan")).toHaveCount(0);
  // Super raid is the game's own box here: no field of ours.
  await expect(page.getByLabel("Super Raid")).toHaveCount(0);
  await expect(page.getByLabel("Auto-climb", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Background auto-climb")).toHaveCount(0);
  await page.keyboard.press("Escape");

  // Play sends the squad as it stands, with the sitting's switches.
  await page.getByRole("button", { name: "Auto battle", exact: true }).click();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "test_battle"))
    .toBe(true);
  const call = (await readInvokeLog(page)).find((c) => c.command === "test_battle");
  expect(call?.args?.champs).toEqual([
    [SENNA, "Senna Amberheart", SENNA_ID],
    [BALAR, "Balar the Lost", BALAR_ID],
  ]);
  expect(call?.args?.switches).toMatchObject({ auto: true, superRaid: true });
  // The run strip names it, rather than calling it a team no longer here.
  await expect(page.getByText("Team in the game", { exact: true }).first()).toBeVisible();
});

test("Save as team keeps the game's squad and its place", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await mockTauri(page, { overrides: { ...store(), ...IN_GAME } });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();

  // Save as team rides on the ROW whose squad it keeps — the one standing in
  // the game — rather than standing alone at the foot of the list, where it
  // had to guess which squad it meant.
  await page.getByRole("button", { name: "Team: Team in the game" }).click();
  await page
    .getByRole("dialog")
    .getByRole("menuitem", { name: /Picked in the game right now/ })
    .getByRole("button", { name: "Save as team" })
    .click();
  const field = page.getByRole("dialog").getByLabel("Team name");
  await field.fill("Dragon farm");
  await field.press("Enter");
  await expect
    .poll(async () => {
      const w = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").at(-1);
      const teams = (w?.args?.teams as { teams: Record<string, { name: string }> }) ?? null;
      return Object.values(teams?.teams ?? {}).find((x) => x.name === "Dragon farm") ?? null;
    })
    .toMatchObject({
      name: "Dragon farm",
      order: [SENNA_ID, BALAR_ID],
      battle: { place: { t: "dungeon" } },
    });
  // A team stores no way to fight: the one who plays says it.
  const saved = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").at(-1);
  expect(JSON.stringify(saved?.args)).not.toContain('"how"');
  // …and the saved team is the subject now.
  await expect(page.getByRole("button", { name: "Team: Dragon farm" })).toBeVisible();
});

test("without a picker, the press goes to the team's place", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await mockTauri(page, { overrides: { ...store(), picker_squad: null } });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();

  await pickBattleTeam(page, /Chimera Balar/);
  await page.getByRole("button", { name: "Auto battle", exact: true }).click();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "open_place"))
    .toBe(true);
});

test("a team too big for the open stage is refused before the game sees it", async ({ page }) => {
  // THE BUG: a six-champion Hydra team played on a
  // five-champion stage. The game answers with a modal, and a modal takes no
  // input underneath it while every bridge call still reports `ok` — so the
  // run believed it had started a fight and waited out the HUD timeout, with
  // Stop dead for the whole of it. Nothing ever compared the team's width
  // against the stage's.
  await page.setViewportSize({ width: 1920, height: 1000 });
  const SIX = [70, 71, 72, 73, 74, 75];
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams(
        {
          t1: teamOf(SIX, {
            name: "Hydra six",
            battle: {
              place: { t: "clanBoss", boss: "hydra", difficulty: "Brutal", stageId: null },
            },
          }),
        },
        {
          champions: SIX.map((id, i) => ({
            id,
            typeId: SENNA + i,
            name: `Champ ${i + 1}`,
          })),
        },
      ),
      hero_search: SIX.map((_, i) =>
        heroRow(SENNA + i, `Champ ${i + 1}`, "Sacred Order", "spirit", "legendary"),
      ),
      // A picker is open on an ORDINARY dungeon stage: it fields five.
      picker_squad: [],
      picker_stage: 2069001,
    },
  });
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button", { name: "Battle" }).click();

  await pickBattleTeam(page, /Hydra six/);
  await page.getByTestId("play-press").click();

  // It says which way round the mismatch is, in the app's own words…
  await expect(page.getByText("this stage takes 5 champions. The team has 6.")).toBeVisible();
  // …and the game is never asked to start it.
  expect((await readInvokeLog(page)).some((c) => c.command === "test_battle")).toBe(false);
});

test("ticked champions become an unnamed team the Run card plays", async ({ page }) => {
  // THE GAP: the Battle screen could play a stored
  // team or the squad standing in the game, and nothing else. Building one
  // out of champions meant saving a team first — so "play these two, once"
  // was a named thing on disk forever. The Optimizer had ticking all along;
  // this is the same gesture, answering the same question.
  await page.setViewportSize({ width: 1920, height: 1000 });
  // A picker is open on an ordinary stage: the unnamed team fights WHERE
  // the game is, which is what gives it a place at all.
  await mockTauri(page, {
    overrides: { ...store(), picker_squad: [], picker_stage: 2069001 },
  });
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button", { name: "Battle" }).click();

  // ONE press on every tab: Pick says what the subject is.
  await pickBattleChampions(page, ["Senna", "Balar"]);

  // The unnamed team is the subject, and it is what Play sends.
  await page.getByTestId("play-press").click();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "test_battle"))
    .toBe(true);
  const call = (await readInvokeLog(page)).find((c) => c.command === "test_battle");
  expect((call?.args?.champs as unknown[])?.length).toBe(2);
});

test("Pick fields the squad on the game's own picker", async ({ page }) => {
  // THE MERGE'S POINT: picking a team here used to
  // name a subject and nothing else — putting those champions in front of
  // the game meant doing it by hand. Pick writes them onto the picker the
  // user already has open, and stops there: no switches, no navigation, and
  // no fight started. The decision to fight stays theirs.
  await page.setViewportSize({ width: 1920, height: 1000 });
  await mockTauri(page, { overrides: { ...store(), picker_squad: [] } });
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button", { name: "Battle" }).click();

  await pickBattleTeam(page, /Chimera Balar/);

  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "picker_select"))
    .toBe(true);
  const call = (await readInvokeLog(page)).find((c) => c.command === "picker_select");
  // The team's champions, each with the COPY that fought — the same triples
  // `test_battle` takes, so one squad cannot be spelled two ways.
  expect(call?.args?.champs).toEqual([
    [SENNA, "Senna Amberheart", SENNA_ID],
    [BALAR, "Balar the Lost", BALAR_ID],
  ]);
  // …and nothing was started.
  expect((await readInvokeLog(page)).some((c) => c.command === "test_battle")).toBe(false);
});

test("Go there brings the game to the team's place and fields it", async ({ page }) => {
  // THE TOP RUNG: View reaches nothing outside this
  // screen, Pick sets the subject, and Go there moves the GAME. `open_place`
  // navigates AND taps the stage, which raises the champion picker — so the
  // squad goes in right behind it and the screen arrives ready to fight.
  // Nothing is started: that decision stays the user's.
  await page.setViewportSize({ width: 1920, height: 1000 });
  await mockTauri(page, { overrides: { ...store(), picker_squad: [] } });
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button", { name: "Battle" }).click();

  const dialog = await markBattleTeam(page, "Chimera Balar");
  await dialog.getByRole("button", { name: "Go there", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // The game was brought to the team's own place…
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "open_place"))
    .toBe(true);
  // …and the squad fielded on the picker that lands with it.
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "picker_select"))
    .toBe(true);
  // ONCE. The press used to field on the picker it was LEAVING as well, and
  // the row press is a toggle: two walks over one picker took a champion both
  // of them reached back out. The mock's picker is open throughout, so a
  // second walk would show here.
  await page.waitForTimeout(300);
  const fielded = (await readInvokeLog(page)).filter((c) => c.command === "picker_select");
  expect(fielded.length).toBe(1);
  // Still nothing started.
  expect((await readInvokeLog(page)).some((c) => c.command === "test_battle")).toBe(false);
});

test("picking the unnamed team again keeps it", async ({ page }) => {
  // The unnamed team and the game's own squad are both built by the same
  // builder and so carry the same id. The dialog told them apart by that id
  // alone: it opened with the unnamed team lit as "the squad in the game", and
  // Pick then committed the GAME's id — which the page answers by clearing the
  // unnamed team. Picking the team you had just built threw it away.
  await page.setViewportSize({ width: 1920, height: 1000 });
  await mockTauri(page, {
    overrides: { ...store(), picker_squad: [], picker_stage: 2069001 },
  });
  await page.goto("/");
  await page.getByRole("navigation").getByRole("button", { name: "Battle" }).click();

  await pickBattleChampions(page, ["Senna", "Balar"]);

  // Open it again: the unnamed team is the subject, so it is the row that is
  // picked, and Pick is armed for IT.
  const dialog = await openBattleSubject(page);
  await expect(dialog.getByRole("menuitem").filter({ hasText: "Unnamed team" })).toHaveCount(1);
  await dialog.getByRole("button", { name: "Pick", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  // Still those two champions, and still what Play sends.
  await page.getByTestId("play-press").click();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "test_battle"))
    .toBe(true);
  const call = (await readInvokeLog(page)).find((c) => c.command === "test_battle");
  expect((call?.args?.champs as unknown[])?.length).toBe(2);
});

test("a battle no run plays is stopped from Play's slot, priced at its place", async ({ page }) => {
  // A fight the game is already playing (by hand, or
  // started there) is no Play — its slot is the run's own Stop, saying what
  // stopping costs, and a picked team can still join it from the caret.
  await page.setViewportSize({ width: 1920, height: 1000 });
  await mockTauri(page, {
    overrides: {
      ...store(),
      in_battle: true,
      battle_state: {
        in_battle: true,
        current_round: 1,
        current_turn: 1,
        active_hero_id: -1,
        active_hero_owner_id: 0,
        teams: [],
        // The Spider's Den.
        setup: { stage_id: 2099001 },
      },
      place_cost: {
        charged: "start",
        first: [{ resource: "energy", amount: 8 }],
        later: [{ resource: "energy", amount: 8 }],
        unread: false,
        spent: [],
      },
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();

  await expect(page.getByRole("button", { name: "Play", exact: true })).toHaveCount(0);
  // A BATTLE BY HAND: the card is about it. Join
  // leads, dead while no picked team's champions fight it; the run's own
  // Pause turns the game's Auto off; the run settings are gone.
  await expect(page.getByRole("button", { name: /^Join with/ })).toBeDisabled();
  await expect(page.getByText("Times", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Pause", exact: true }).click();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "battle_auto_off"))
    .toBe(true);

  await page.getByRole("button", { name: "Stop", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Give up this battle?")).toBeVisible();
  await expect(dialog.getByText(/spent at the start/)).toBeVisible();
  await dialog.getByRole("button", { name: "Stop", exact: true }).click();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "stop_battle"))
    .toBe(true);
});
