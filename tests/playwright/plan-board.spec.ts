/**
 * The TEAM-PLAN DECISION BOARD (team-wide + A1 +
 * copy binding + clipboard): the Teams page's
 * "Battle plan" face. Steps come from a KIT RAIL of the whole team's kits
 * (a face per champion, its skills as icon tiles whose
 * names wait in the hover), read as sentences of chips (every CAST opens
 * with its OWNER), move by key or drag, and the preview explains what every
 * chip evaluated to for whoever is ACTING — the rail's faces wear the
 * previewed board's turn meters as rings. The tree the page saves is read
 * back from the mocked `store_save_teams`, which is the one structural truth.
 */
import { DAY_MS } from "../../src/timeUnits";
import { menuRow, rightClickPick } from "./menus";
import { arriving, playOut, watchArrivals } from "./arrivals";
import { acceptConfirm } from "./confirm";
import { pointerDrag } from "./drag";
import { addLine, palette, pickReading, pickWhom } from "./cond-palette";
import { expect, test } from "./fixtures";
import gameSurface from "../../shared/game-surface.json" with { type: "json" };
import {
  ATHEL_DISTINCT,
  byArg,
  distinctHeroes,
  heroRow,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";

const DEAD_FLAG = gameSurface.battle.heroState.deadFlag;

const KAEL = 1001;
const SEER = 2001;
const SLASH = 10011; // kit rule: floor(skill/10) == floor(hero/10)
const HEAL = 10012;
const REVIVE = 10013;
const GUARD = 10014;

/** Kael's kit as the corpus command answers it: Slash hits, Mend heals, and
 *  Rise brings a corpse back — a revive is its OWN side, since aiming one at
 *  a living ally builds a command the battle loop then throws on. */
const KIT = [
  { typeId: SLASH, name: "Slash", cooldown: 0, form: 1, side: "enemy" },
  { typeId: HEAL, name: "Mend", cooldown: 0, form: 1, side: "ally" },
  { typeId: REVIVE, name: "Rise", cooldown: 0, form: 1, side: "deadAlly" },
  // Ally Protection: an ally skill that refuses its OWN caster — self-exclusion
  // is an axis of its own, not a fourth side.
  { typeId: GUARD, name: "Cover", cooldown: 0, form: 1, side: "ally", excludesSelf: true },
];

/** A cast owned by Kael — `skill` is the skill's type id. */
function cast(id: string, skill: number, target: unknown = { t: "gameDefault" }) {
  return { kind: "cast", id, champ: { type_id: KAEL, name: "Kael" }, skill, target };
}

/** The fixture account's owned copies: Kael (the store's own) and a Seer
 *  added for the board. */
const KAEL_ID = 60;
const SEER_ID = 62;
/** Three more members, for a team that overflows its field into the pool. */
const FILLERS = [64, 65, 66].map((id, i) => ({ id, typeId: 9101 + i, name: `Filler ${i + 1}` }));

/** `store_get` with the team under test (`t1`): these plan nodes, Kael and
 *  Seer fielded unless `order` says otherwise. */
function doc(
  nodes: unknown[] = [],
  extra: {
    order?: number[];
    battle?: Record<string, unknown>;
    champions?: { id: number; typeId: number; name: string }[];
    locked?: boolean;
    absent?: Record<string, { typeId: number; name: string }>;
  } = {},
) {
  return storeWithTeams(
    {
      t1: teamOf(extra.order ?? [KAEL_ID, SEER_ID], {
        name: "Crew",
        locked: extra.locked === true,
        ...(extra.absent && { absent: extra.absent }),
        battle: { plan: nodes, ...(extra.battle ?? {}) },
      }),
    },
    {
      athelTypeId: ATHEL_DISTINCT,
      champions: [{ id: SEER_ID, typeId: SEER, name: "Seer" }, ...(extra.champions ?? [])],
    },
  );
}

/** A battle unit with every field the board and the evaluator read. */
function unit(
  id: number,
  typeId: number,
  name: string,
  ownerId: number,
  hp: number,
  maxHp: number,
) {
  return {
    slot: id,
    id,
    name,
    short_name: name,
    type_id: typeId,
    level: 60,
    grade: 6,
    ascension: 0,
    owner_id: ownerId,
    hp,
    damage_taken: 0,
    turn_meter: 0.5,
    stats: { Health: maxHp, Defence: 1000, Attack: 2000 },
    base_stats: {},
    skills: [
      {
        name: "Slash",
        type_id: SLASH,
        cooldown: 0,
        max_cooldown: 0,
        level: 1,
        rank: 1,
        priority: 0,
        is_starter: true,
        disabled: false,
      },
      {
        name: "Mend",
        type_id: HEAL,
        cooldown: 2,
        max_cooldown: 4,
        level: 1,
        rank: 1,
        priority: 1,
        is_starter: false,
        disabled: false,
      },
      {
        name: "Cover",
        type_id: GUARD,
        cooldown: 0,
        max_cooldown: 3,
        level: 1,
        rank: 1,
        priority: 2,
        is_starter: false,
        disabled: false,
      },
    ],
    // Dead is the engine's flag, never "0 HP" (a clan boss reads 0 all fight).
    status: hp > 0 ? [] : [DEAD_FLAG],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

/** A recorded turn where Kael (at 30 % HP) is the one to act. */
const SNAPSHOT = {
  in_battle: true,
  current_round: 1,
  current_turn: 2,
  active_hero_id: 1,
  active_hero_owner_id: 0,
  teams: [
    {
      is_player: true,
      units: [unit(1, KAEL, "Kael", 0, 3_000, 10_000), unit(2, SEER, "Seer", 0, 9_000, 10_000)],
    },
    { is_player: false, units: [unit(9, 5000, "Chimera", 1, 50_000, 80_000)] },
  ],
};

const BOARD = {
  ...distinctHeroes(),
  // The corpus knows Seer too: a rail face is named by the MEMBER, board or
  // no board, so a champion the corpus cannot name would read as an id.
  hero_search: [
    heroRow(KAEL, "Kael", "Dark Elves", "magic", "rare"),
    heroRow(ATHEL_DISTINCT, "Athel", "Banner Lords", "force", "rare"),
    heroRow(SEER, "Seer", "High Elves", "spirit", "epic"),
  ],
  // Kits come from the corpus command, keyed by the champion asked for.
  hero_kit: byArg("typeId", { [KAEL]: KIT, [SEER]: [] }),
  effect_kinds: ["Poison", "DecreaseDefence"],
};

/** The team plan, as the backend last received it. */
async function savedNodes(page: Parameters<typeof readInvokeLog>[0]) {
  const calls = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  const teams = calls.at(-1)?.args?.teams as {
    teams: Record<string, { battle: { plan: Record<string, unknown>[] } }>;
  };
  return teams?.teams.t1.battle.plan;
}

/** An IF holding ONE condition: a fresh IF is empty,
 *  so its rail's "+" adds the line a condition starts from — "enemy · at least 1 —
 *  turns taken = 25" — set to "self · HP %", which is what most tests work on. */
async function addIf(page: Parameters<typeof readInvokeLog>[0]) {
  await page.getByRole("button", { name: "Add condition" }).click();
  await addLine(
    page,
    page
      .getByRole("group", { name: "IF skill priority" })
      .getByRole("button", { name: "Add a line" }),
  );
  await pickReading(page, /^HP %$/, "HP %");
  await pickWhom(page, "acting champion");
}

async function openBoard(page: Parameters<typeof readInvokeLog>[0]) {
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByRole("tab", { name: "Battle plan" }).click();
  await expect(page.getByText("The team's kits")).toBeVisible();
}

/** What the plan would play on the shown turn. The rail LIGHTS it (the framed sentence above the tree went) — the skill's tile on
 *  the acting champion's row, or AUTO / GIVE UP — and the sentence is that tile's
 *  hover. */
async function wouldPlay(
  page: Parameters<typeof readInvokeLog>[0],
  tile: string,
  sentence: string | RegExp,
) {
  const lit = page.locator("[data-lit]");
  await expect(lit).toHaveCount(1);
  await expect(lit).toHaveAccessibleName(tile);
  await lit.hover();
  await expect(page.getByRole("tooltip").getByText(sentence)).toBeVisible();
  await page.mouse.move(0, 0);
}

/** The tab's preview: one tile beside Drive, lit while the live battle is
 *  previewed. The board opens with it on. */
function previewTile(page: Parameters<typeof readInvokeLog>[0]) {
  return page.getByRole("button", { name: "Preview the live battle", exact: true });
}

test("switching the preview on and off never moves the board", async ({ page }) => {
  // Switching the preview's source moved the whole
  // board down by a few px.
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc() } });
  await openBoard(page);

  const boardTop = async () => (await page.getByText("The team's kits").boundingBox())?.y ?? -1;
  const top = await boardTop();
  await expect(previewTile(page)).toHaveAttribute("aria-pressed", "true");
  for (const pressed of ["false", "true", "false"]) {
    await previewTile(page).click();
    await expect(previewTile(page)).toHaveAttribute("aria-pressed", pressed);
    // Exact: the point is that it does not move at all.
    expect(await boardTop()).toBe(top);
  }
});

test("with no battle running, a plan with BEST says BEST waits for the start", async ({ page }) => {
  // The game makes the battle when it starts, so BEST has nothing to try before.
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([{ kind: "best", id: "b1" }]) } });
  await openBoard(page);
  await expect(
    page.getByText("No live battle. Best move picks its skill casts once the battle starts.", {
      exact: true,
    }),
  ).toBeVisible();
});

test("a BEST step aims as its battle goal or place says, or for what is picked on it", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([{ kind: "best", id: "b1" }]) } });
  await openBoard(page);
  await page.getByRole("button", { name: "What Best move aims for" }).click();
  await page.getByRole("menuitem", { name: /^Most damage/ }).click();
  await expect.poll(async () => (await savedNodes(page))?.[0]?.aim).toBe("damage");
  await page.getByRole("button", { name: "What Best move aims for" }).click();
  await page.getByRole("menuitem", { name: /^Most trials/ }).click();
  await expect.poll(async () => (await savedNodes(page))?.[0]?.aim).toBe("trials");
  await page.getByRole("button", { name: "What Best move aims for" }).click();
  await page.getByRole("menuitem", { name: /^Follow the goal/ }).click();
  await expect.poll(async () => (await savedNodes(page))?.[0]).toEqual({ kind: "best", id: "b1" });
});

test("without BEST, no battle running reads as before", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([cast("c1", SLASH)]) } });
  await openBoard(page);
  await expect(page.getByText("No live battle.", { exact: true })).toBeVisible();
});

test("the rail opens on everyone, and one face hides them all", async ({ page }) => {
  // Every champion's skills show by default. The pool
  // used to open hidden, which hid half of what the rail exists to show.
  // A pool needs more members than the field holds: classic arena fields
  // four, so five members put Seer (last in order) in the pool.
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      hero_kit: byArg("typeId", { [KAEL]: KIT, [SEER]: KIT }),
      store_get: doc([], {
        order: [KAEL_ID, ...FILLERS.map((f) => f.id), SEER_ID],
        battle: { place: { t: "arena", max_team_power: null } },
        champions: FILLERS,
      }),
    },
  });
  await openBoard(page);

  // Both champions' skills are there on open — the benched one included.
  await expect(page.getByRole("button", { name: "Add Slash" })).toHaveCount(2);

  // The skill's NAME is not printed in the rail — it lives in the hover and
  // on the step once placed.
  await expect(page.getByText("Slash", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Add Slash" }).first().hover();
  await expect(page.getByText("Kael · A1 · Slash")).toBeVisible();
  await page.mouse.move(0, 0);

  // The app's gesture for every sibling: Ctrl+click one FACE hides every
  // champion's steps...
  const shown = page.getByRole("button", { name: /^Hide .*'s skill priorities$/ });
  const everyone = await shown.count();
  await page
    .getByRole("button", { name: "Hide Kael's skill priorities" })
    .click({ modifiers: ["Control"] });
  await expect(shown).toHaveCount(0);
  // ...while their skills only dim: still there to drag and add.
  await expect(page.getByRole("button", { name: "Add Slash" })).toHaveCount(2);

  // ...and its right-click menu brings them all back.
  await rightClickPick(
    page,
    page.getByRole("button", { name: "Show Kael's skill priorities" }),
    "All of them",
  );
  await expect(shown).toHaveCount(everyone);

  // A plain click is still one champion only.
  await page.getByRole("button", { name: "Hide Kael's skill priorities" }).click();
  await expect(shown).toHaveCount(everyone - 1);
});

test("one at a time shows a single champion, and a click on them moves to the next", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([
        cast("c1", SLASH),
        {
          kind: "cast",
          id: "s1",
          champ: { type_id: SEER, name: "Seer" },
          skill: SLASH,
          target: { t: "gameDefault" },
        },
      ]),
    },
  });
  await page.setViewportSize({ width: 1600, height: 1400 });
  await openBoard(page);
  const rail = page.getByTestId("kit-rail");
  const skillPriorities = page.getByTestId("plan-skill-priorities");
  const casts = skillPriorities.getByRole("group", { name: "CAST skill priority" });
  await expect(casts).toHaveCount(2);

  // The switch stands in the rail's head and the Steps card's: one state.
  await rail.getByRole("button", { name: "Show one champion at a time" }).click();
  await expect(skillPriorities.getByRole("button", { name: "Show every champion" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Hide Kael's skill priorities" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show Seer's skill priorities" })).toBeVisible();
  await expect(casts).toHaveCount(1);

  // A click on the one shown moves to the next.
  await page.getByRole("button", { name: "Hide Kael's skill priorities" }).click();
  await expect(page.getByRole("button", { name: "Show Kael's skill priorities" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Hide Seer's skill priorities" })).toBeVisible();

  // A click on a hidden one shows them alone.
  await page.getByRole("button", { name: "Show Kael's skill priorities" }).click();
  await expect(page.getByRole("button", { name: "Hide Kael's skill priorities" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show Seer's skill priorities" })).toBeVisible();

  // Off, everyone shows again.
  await skillPriorities.getByRole("button", { name: "Show every champion" }).click();
  await expect(page.getByRole("button", { name: /^Show .*'s skill priorities$/ })).toHaveCount(0);
  await expect(casts).toHaveCount(2);
});

test("a hidden champion's steps fold to one thin row, and a press on it shows them again", async ({
  page,
}) => {
  const always = { t: "group", id: "g1", op: "and", terms: [hpBelow("k1", 99)] };
  const tree = [
    cast("c1", SLASH),
    // Only Kael's casts inside: folds with its neighbour.
    { kind: "if", id: "i1", cond: always, then: [cast("c2", HEAL)], else: [] },
    {
      kind: "cast",
      id: "s1",
      champ: { type_id: SEER, name: "Seer" },
      skill: SLASH,
      target: { t: "gameDefault" },
    },
    // An A1 is anyone's: the IF holding one stays.
    {
      kind: "if",
      id: "i2",
      cond: { ...always, id: "g2", terms: [hpBelow("k2", 99)] },
      then: [cast("c3", HEAL), { kind: "a1", id: "x1", target: { t: "gameDefault" } }],
      else: [],
    },
    // An empty IF hides no skill.
    {
      kind: "if",
      id: "i3",
      cond: { ...always, id: "g3", terms: [hpBelow("k3", 99)] },
      then: [],
      else: [],
    },
  ];
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(tree) } });
  await page.setViewportSize({ width: 1600, height: 1400 });
  await openBoard(page);
  const skillPriorities = page.getByTestId("plan-skill-priorities");
  const folds = skillPriorities.getByTestId("plan-fold");
  await expect(skillPriorities.getByRole("group", { name: "CAST skill priority" })).toHaveCount(4);

  await page.getByRole("button", { name: "Hide Kael's skill priorities" }).click();
  // c1 + i1 (and the c2 inside it) share one row; c3 folds inside i2.
  await expect(folds).toHaveText(["3 skill priorities hidden", "1 skill priority hidden"]);
  await expect(skillPriorities.getByRole("group", { name: "CAST skill priority" })).toHaveCount(1);
  await expect(skillPriorities.getByRole("group", { name: "IF skill priority" })).toHaveCount(2);
  // Thin: under a step row's height.
  expect((await folds.first().boundingBox())!.height).toBeLessThan(40);

  // Hidden, never disabled: nothing was saved.
  expect(await savedNodes(page)).toBeUndefined();

  await folds.first().click();
  await expect(folds).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Hide Kael's skill priorities" })).toBeVisible();
});

test("a member not on this account shows their kit in the rail, to read and not to add", async ({
  page,
}) => {
  // An imported team keeps a member this account does not own: their steps
  // still name their skills, so the rail shows them — under their own heading,
  // with no way to add a step that would never play.
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([cast("c1", SLASH)], {
        order: [-2, SEER_ID],
        absent: { "-2": { typeId: KAEL, name: "Kael" } },
      }),
    },
  });
  await openBoard(page);

  await expect(page.getByText("Not on this account")).toBeVisible();
  const rail = page.getByTestId("kit-rail");
  await expect(rail.getByRole("img", { name: "Slash" })).toBeVisible();
  await expect(rail.getByRole("button", { name: "Add Slash" })).toHaveCount(0);
  await rail.getByRole("img", { name: "Slash" }).hover();
  await expect(
    page.getByText("This champion is not on your account. A skill priority for them never casts."),
  ).toBeVisible();
});

test("a skill tile clicked in the rail becomes a cast on the right side, owned by its champion", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc() } });
  await openBoard(page);

  await page.getByRole("button", { name: "Add Slash" }).click();
  // The skill is its tile and its slot; the name is the chip's accessible
  // name and waits in its hover.
  const skill = page.getByRole("button", { name: /^Skill:/ });
  await expect(skill).toHaveAccessibleName("Skill: A1 · Slash");
  await expect(skill).toHaveText("A1");
  await expect(page.getByRole("button", { name: "Target", exact: true })).toHaveText(
    "the game picks",
  );
  // The cast opens with its OWNER — a team tree must say whose skill it is.
  // The chip is the owner's FACE; the name waits in its hover.
  // (`force`: a single copy has no menu, so the chip is a disabled button
  // and the hover belongs to the span around it. `force` skips the wait
  // for the row to stop moving, so the new step's opening is played out
  // first.)
  await playOut(page);
  await page.getByRole("button", { name: "Who casts this" }).hover({ force: true });
  await expect(page.getByText("Fires on Kael's turn.")).toBeVisible();

  // An ALLY skill starts aimed at an ally — never at the enemy the battle
  // engine would refuse (the cast that ends fights).
  await page.getByRole("button", { name: "Add Mend" }).click();
  await expect(page.getByRole("button", { name: "Target", exact: true }).nth(1)).toHaveText("ally");
  const nodes = await savedNodes(page);
  expect(nodes.map((n) => n.kind)).toEqual(["cast", "cast"]);
  expect(nodes[0].champ).toMatchObject({ type_id: KAEL, name: "Kael" });
  // The weakest ally: an ally, lowest HP % — the default, so no ranking is saved.
  expect(nodes[1].target).toEqual({ t: "where", side: "ally" });
});

test("the target chip disables what the skill cannot aim at, with the reason", async ({ page }) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([cast("c1", HEAL, { t: "where", side: "ally" })]) },
  });
  await openBoard(page);

  await page.getByRole("button", { name: "Target", exact: true }).click();
  const list = page.getByRole("listbox");
  await expect(list.getByRole("menuitem", { name: "self" })).toBeEnabled();
  await expect(list.getByRole("menuitem", { name: /^enemy(?! that)/ })).toHaveAttribute(
    "aria-disabled",
    "true",
  );
});

test("a target is one per side: ranked by any reading, narrowed by an IF, or in an order", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([cast("c1", SLASH, { t: "where", side: "enemy" })]) },
  });
  await openBoard(page);

  const target = page.getByRole("button", { name: "Target", exact: true });
  await expect(target).toHaveText("enemy");
  // Lowest HP % is how a side picks until told otherwise.
  await expect(page.getByRole("button", { name: "Which one first" })).toHaveText("lowest");
  await expect(page.getByRole("button", { name: "Ranked by" })).toHaveText("HP %");

  // Highest of any reading: the direction, then the reading.
  await page.getByRole("button", { name: "Which one first" }).click();
  await page.getByRole("listbox").getByRole("menuitem", { name: "highest" }).click();
  await page.getByRole("button", { name: "Ranked by" }).click();
  // Only a number ranks: a yes/no would never rule anybody out, so "has
  // effect" is the IF's to say; its count ranks.
  const readings = page.getByRole("listbox");
  await expect(readings.getByRole("menuitem", { name: /^has an effect/ })).toHaveCount(0);
  await expect(readings.getByRole("menuitem", { name: /^number of an effect/ })).toBeVisible();
  await readings.getByRole("menuitem", { name: /^turn meter %/ }).click();
  let nodes = await savedNodes(page);
  expect(nodes[0].target).toEqual({
    t: "where",
    side: "enemy",
    by: { dir: "highest", metric: { m: "tmPct" } },
  });

  // An IF narrows who: with no line on, everyone fits; a new line is about
  // the target.
  await target.click();
  await page
    .getByRole("listbox")
    .getByRole("menuitem", { name: /^an enemy who/ })
    .click();
  await expect(target).toHaveText("enemy that fits");
  await expect(page.getByText("everyone", { exact: true })).toBeVisible();
  await addLine(page, page.getByRole("button", { name: "Add a line", exact: true }));
  await expect(page.getByRole("button", { name: "Subject" })).toHaveText("the target");
  nodes = await savedNodes(page);
  expect(nodes[0].target).toMatchObject({
    t: "where",
    side: "enemy",
    by: { dir: "highest", metric: { m: "tmPct" } },
    cond: { t: "group", terms: [{ subject: { s: "it" } }] },
  });

  // Champions first to last.
  await page.getByRole("button", { name: "Which one first" }).click();
  await page
    .getByRole("listbox")
    .getByRole("menuitem", { name: /^champions in an order/ })
    .click();
  await expect(page.getByRole("button", { name: "Add a champion" })).toBeVisible();
  nodes = await savedNodes(page);
  expect(nodes[0].target).toMatchObject({ t: "where", by: { order: [] } });
});

test("a condition row reads as chips; the metric menu is grouped and typeable", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc() } });
  await openBoard(page);

  await addIf(page);
  await expect(page.getByRole("group", { name: "IF skill priority" })).toBeVisible();
  // Every chip is a picture AND its words.
  await expect(page.getByRole("button", { name: "Subject" })).toHaveAccessibleName(
    "Subject: acting champion",
  );
  await expect(page.getByRole("button", { name: "Subject" })).toHaveText("acting champion");
  await expect(page.getByRole("button", { name: "Metric" })).toHaveAccessibleName("Metric: HP %");
  await expect(page.getByRole("button", { name: "Metric" })).toHaveText("HP %");
  // HP % wears its unit.
  await expect(page.getByRole("button", { name: "Value" })).toHaveText("25 %");
  // The value is just the number: no "a number" chip in front of it.
  await expect(page.getByRole("button", { name: "Compared against" })).toHaveCount(0);
  // The reading's hover says the line whole, compare word and unit in it.
  await page.getByRole("button", { name: "Metric" }).hover();
  await expect(page.getByRole("tooltip")).toContainText(
    /The HP of acting champion is [a-z ]+ 25 %\./,
  );
  await page.mouse.move(0, 0);

  await pickReading(page, /number of debuffs/, "debuff");
  await expect(page.getByRole("button", { name: "Metric" })).toHaveText("number of debuffs");
  const nodes = await savedNodes(page);
  expect((nodes[0].cond as { terms: { metric: unknown }[] }).terms[0].metric).toEqual({
    m: "debuffCount",
  });
});

test("how many of ONE effect is a condition of its own: a count, with the effect to pick", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc() } });
  await openBoard(page);

  await addIf(page);
  await pickReading(page, /number of an effect/, "number of an effect");
  // The chip says the STATE alone: the effect stands in its own chip right
  // after it, and a sentence never says a thing twice.
  await expect(page.getByRole("button", { name: "Metric" })).toHaveText("how many");
  // A number to compare against — not "present" / "absent".
  await expect(page.getByRole("button", { name: "Comparison" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Value" })).toBeVisible();
  const nodes = await savedNodes(page);
  const metric = (nodes[0].cond as { terms: { metric: { m: string } }[] }).terms[0].metric;
  expect(metric.m).toBe("effectCount");

  // The same for the turns an effect has left.
  await pickReading(page, /^turns left on an effect/, "turns left");
  await expect(page.getByRole("button", { name: "Metric" })).toHaveText("turns left of");
  // The palette lists it once: the added-up count is the line's own setting.
  await expect(palette(page)).toHaveCount(0);

  // …and for every copy's turns added up: the longest poison and all the
  // poison there is are two questions, one row with a chip between them.
  await page.getByRole("button", { name: "How turns are counted" }).click();
  await page.getByRole("menuitem", { name: /^all added up/ }).click();
  await expect(page.getByRole("button", { name: "Metric" })).toHaveText("turns left of");
  const summed = await savedNodes(page);
  expect((summed[0].cond as { terms: { metric: { m: string } }[] }).terms[0].metric.m).toBe(
    "effectTurnsSum",
  );
});

test('"self is" names the acting champion — the per-champion branch guard', async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc(),
    },
  });
  await openBoard(page);

  await addIf(page);
  await pickReading(page, "acting champion is…");
  // The sentence: [self] [is] [pick a champion] — no cmp, no number.
  await expect(page.getByRole("button", { name: "Acting champion", exact: true })).toHaveText(
    "pick a champion",
  );
  await expect(page.getByRole("button", { name: "Comparison" })).toHaveCount(0);
  // WHO can act is one of the team: the list names its members and nobody
  // else — no search through every champion there is.
  await page.getByRole("button", { name: "Acting champion", exact: true }).click();
  const members = page.getByRole("listbox");
  await expect(members.getByRole("menuitem")).toHaveText([/Kael/, /Seer/]);
  await expect(page.getByRole("menuitem", { name: "Any champion…" })).toHaveCount(0);
  await members.getByRole("menuitem", { name: /Kael/ }).click();
  const nodes = await savedNodes(page);
  const metric = (nodes[0].cond as { terms: { metric: Record<string, unknown> }[] }).terms[0]
    .metric;
  expect(metric).toMatchObject({ m: "acting", type_id: KAEL, name: "Kael" });
});

test("the Chimera's form is one line: form, which time, which of its turns", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc() } });
  await openBoard(page);

  await addIf(page);
  // The form is the battle's own: the palette moves the line onto it.
  await pickReading(page, /Chimera form/);
  // [the battle] [Chimera form] [Ram] [every time] [all its turns] — no cmp, no number.
  await expect(page.getByRole("button", { name: "Comparison" })).toHaveCount(0);
  await page.getByRole("button", { name: "Which form" }).click();
  await page.getByRole("menuitem", { name: "Viper" }).click();
  await page.getByRole("button", { name: "Which time" }).click();
  // Viper comes twice a fight.
  await expect(page.getByRole("menuitem")).toHaveText(["every time", "1st time", "2nd time"]);
  await page.getByRole("menuitem", { name: "2nd time" }).click();
  await page.getByRole("button", { name: "Which Chimera turn" }).click();
  await page.getByRole("menuitem", { name: /−1/ }).click();
  const nodes = await savedNodes(page);
  const term = (nodes[0].cond as { terms: Record<string, unknown>[] }).terms[0];
  expect(term.metric).toEqual({ m: "chimeraForm", form: "viper", nth: 2, at: -1 });
  expect(term).toMatchObject({ cmp: "gte", value: { v: "lit", n: 1 } });
});

test("two copies of one champion are two rows: the row picked says which copy", async ({
  page,
}) => {
  // Two owned Kaels, both fielded: the list resolves each slot to ITS copy,
  // and the plan counts copies by slot order — so the second row is
  // the 2nd, shown with her own number: "Kael II".
  const twoKaels = { order: [KAEL_ID, 63], champions: [{ id: 63, typeId: KAEL, name: "Kael" }] };
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([], twoKaels) } });
  await openBoard(page);

  await addIf(page);
  await pickReading(page, "acting champion is…");
  await page.getByRole("button", { name: "Acting champion", exact: true }).click();
  const members = page.getByRole("listbox").getByRole("menuitem");
  await expect(members).toHaveText([/Kael/, /Kael/]);
  await members.nth(1).click();
  await expect(page.getByRole("button", { name: "Which copy" })).toHaveText(/^Kael\sII$/);
  const nodes = await savedNodes(page);
  const metric = (nodes[0].cond as { terms: { metric: Record<string, unknown> }[] }).terms[0]
    .metric;
  expect(metric).toMatchObject({ m: "acting", type_id: KAEL, name: "Kael", nth: 2 });
});

test("Enter adds an A1 step below, Tab nests it into the branch above, Delete removes", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([
        {
          kind: "if",
          id: "i1",
          cond: { t: "group", id: "g1", op: "and", terms: [] },
          then: [],
          else: [],
        },
      ]),
    },
  });
  await openBoard(page);

  // Focus the IF row (its drag handle is inside it; the row itself is the
  // focusable thing) and add a sibling — the champion-less default step.
  const ifRow = page.getByRole("group", { name: "IF skill priority" }).first();
  await ifRow.focus();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await savedNodes(page)).map((n) => n.kind)).toEqual(["if", "a1"]);

  // Tab on the new step nests it into the IF's THEN lane.
  const a1Row = page.getByRole("group", { name: "A1 skill priority" }).first();
  await a1Row.focus();
  await page.keyboard.press("Tab");
  await expect
    .poll(async () => {
      const nodes = await savedNodes(page);
      return nodes.length === 1 && (nodes[0].then as unknown[]).length === 1;
    })
    .toBe(true);

  // Delete on a plain step goes without asking.
  await page.getByRole("group", { name: "A1 skill priority" }).first().focus();
  await page.keyboard.press("Delete");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(async () => ((await savedNodes(page))[0].then as unknown[]).length).toBe(0);
});

test("undo and redo take back steps and goal rules, and their hover names the edit", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([cast("c1", SLASH), cast("c2", HEAL)]) },
  });
  await openBoard(page);
  const undo = page.getByRole("button", { name: "Undo", exact: true });
  const redo = page.getByRole("button", { name: "Redo", exact: true });
  await expect(undo).toBeDisabled();

  // Step 2 goes; the hover says which one Undo brings back.
  await page.getByRole("group", { name: "CAST skill priority" }).nth(1).focus();
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await savedNodes(page)).map((n) => n.id)).toEqual(["c1"]);
  await undo.hover();
  await expect(page.getByRole("tooltip").getByText("Remove CAST skill priority 2")).toBeVisible();
  await page.mouse.move(0, 0);

  // The keys, from anywhere on the page that is not a text field.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await savedNodes(page)).map((n) => n.id)).toEqual(["c1", "c2"]);
  await expect(undo).toBeDisabled();
  await page.keyboard.press("Control+y");
  await expect.poll(async () => (await savedNodes(page)).map((n) => n.id)).toEqual(["c1"]);
  await page.keyboard.press("Control+Shift+z");
  await expect(redo).toBeDisabled();

  // A goal rule added on the Goal side is undone from the Steps side, and
  // undo shows the goal so the change is on screen.
  await page
    .getByRole("tablist", { name: "Skill priorities or battle goal" })
    .getByRole("tab", { name: "Battle goal" })
    .click();
  await page.getByRole("button", { name: "Add a goal rule during the battle" }).click();
  await page
    .getByRole("tablist", { name: "Skill priorities or battle goal" })
    .getByRole("tab", { name: "Skill priorities" })
    .click();
  await undo.click();
  await expect(
    page.getByRole("button", { name: "Add a goal rule during the battle" }),
  ).toBeVisible();
  await redo.hover();
  await expect(page.getByRole("tooltip").getByText("Add a goal rule")).toBeVisible();
  await page.mouse.move(0, 0);
});

test("deleting a branch that holds branches asks first", async ({ page }) => {
  const inner = {
    kind: "if",
    id: "i2",
    cond: { t: "group", id: "g2", op: "and", terms: [] },
    then: [],
    else: [],
  };
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([
        {
          kind: "if",
          id: "i1",
          cond: { t: "group", id: "g1", op: "and", terms: [] },
          then: [inner],
          else: [],
        },
      ]),
    },
  });
  await openBoard(page);
  // The step's menu deletes it — and asks first, since it holds a branch.
  await rightClickPick(
    page,
    page.getByLabel("Drag IF skill priority").first(),
    "Delete skill priority",
  );
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Delete this branch?")).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  // Cancel deleted nothing: the page never saved.
  expect((await readInvokeLog(page)).some((c) => c.command === "store_save_teams")).toBe(false);
});

test("the live battle previews the turn: the path lights, the rail lights the skill, a chip explains its value", async ({
  page,
}) => {
  const tree = [
    {
      kind: "if",
      id: "i1",
      cond: {
        t: "group",
        id: "g1",
        op: "and",
        terms: [
          {
            t: "cond",
            id: "k1",
            subject: { s: "self" },
            metric: { m: "hpPct" },
            cmp: "lt",
            value: { v: "lit", n: 50 },
          },
        ],
      },
      then: [
        cast("c1", SLASH, {
          t: "where",
          side: "enemy",
          by: { dir: "lowest", metric: { m: "ehp" } },
        }),
      ],
      else: [],
    },
    { kind: "auto", id: "a1" },
  ];
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc(tree),
      in_battle: true,
      battle_state: SNAPSHOT,
    },
  });
  await openBoard(page);

  // The board OPENS on the LIVE battle — someone
  // opening a plan is usually watching a fight run.
  await expect(previewTile(page)).toHaveAttribute("aria-pressed", "true");
  // What the plan would play is LIT in the rail, and its hover says it in
  // the user's words, actor and target included. The framed sentence is gone.
  await wouldPlay(page, "Add Slash", "On this turn Kael would cast A1 · Slash on Chimera");
  await expect(page.getByText(/On this turn Kael would cast/)).toHaveCount(0);
  // The condition held (30 % < 50): its dot says so, the step that does not
  // get reached says so too.
  await expect(page.getByLabel("true").first()).toBeVisible();
  // …in its hover: a reason the reader asks for, not one every row spells
  // out.
  await page.getByLabel("not reached").first().hover();
  await expect(page.getByText("not reached")).toBeVisible();
  // Hover the metric chip: the actual comparison.
  await page.getByRole("button", { name: "Metric" }).hover();
  await expect(page.getByText("30 < 50 → true")).toBeVisible();
});

test("a duplicated champion binds a cast to one copy; the wrong copy skips it", async ({
  page,
}) => {
  // Two Kaels on the team; the cast starts unbound.
  // Two owned copies of Kael on one field — two members, both fielded.
  const twoKaels = { order: [KAEL_ID, 63], champions: [{ id: 63, typeId: KAEL, name: "Kael" }] };
  const snap = {
    ...SNAPSHOT,
    teams: [
      {
        is_player: true,
        units: [unit(1, KAEL, "Kael", 0, 3_000, 10_000), unit(2, KAEL, "Kael", 0, 9_000, 10_000)],
      },
      SNAPSHOT.teams[1],
    ],
  };
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([cast("c1", SLASH)], twoKaels),
      in_battle: true,
      battle_state: snap,
    },
  });
  await openBoard(page);

  // Unbound: either copy may fire it — the fired dot shows for copy 1's turn.
  // The lit dot stands alone; its word waits in the hover.
  await expect(page.getByText("Fires", { exact: true })).toHaveCount(0);
  // The dot is the step's mark on the spine, beside its row.
  await page
    .locator("[data-fall]")
    .filter({ has: page.locator('[data-skill-priority="c1"]') })
    .getByLabel("fires")
    .hover();
  await expect(page.getByText("Fires", { exact: true })).toBeVisible();

  // Bind it to the 2nd copy (by current slot order)…
  await page.getByRole("button", { name: "Who casts this" }).click();
  await page.getByRole("menuitem", { name: /^Kael\sII$/ }).click();
  // A bound copy shows its number on the face.
  await expect(page.getByRole("button", { name: "Who casts this" })).toHaveText(/II$/);
  expect((await savedNodes(page))[0].champ).toMatchObject({ type_id: KAEL, nth: 2 });

  // …and on copy 1's turn the step is skipped like a cooldown, with the why
  // in the dot's hover.
  // The dot is named by its reason, as its hover says it.
  await page.getByLabel(/^skipped · not Kael\sII's turn$/i).hover();
  await expect(page.getByRole("tooltip")).toContainText(/Skipped · Not Kael\sII's turn/);

  // The rail gives each copy its own row; a tile on the 2nd adds a cast of it.
  const rows = page.getByTestId("rail-member");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0).getByText("I", { exact: true })).toBeVisible();
  await expect(rows.nth(1).getByText("II", { exact: true })).toBeVisible();
  await rows.nth(1).getByRole("button", { name: /Slash/ }).click();
  expect((await savedNodes(page)).at(-1).champ).toMatchObject({ type_id: KAEL, nth: 2 });
});

test("the A1 step is anyone's: it fires for whoever is acting", async ({ page }) => {
  // Seer acts this turn; the tree's only step is the champion-less A1.
  const snap = { ...SNAPSHOT, active_hero_id: 2 };
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([{ kind: "a1", id: "x1", target: { t: "gameDefault" } }]),
      in_battle: true,
      battle_state: snap,
    },
  });
  await openBoard(page);

  await expect(page.getByRole("group", { name: "A1 skill priority" })).toBeVisible();
  // Seer has no kit in the library, so there is no tile to light: the Steps
  // card's head says it instead.
  await expect(page.locator("[data-lit]")).toHaveCount(0);
  await expect(page.getByTestId("plan-head-note")).toHaveText(
    "On this turn Seer would cast their A1 with the game's targeting",
  );
});

test("a face dragged from the rail onto the target chip names its unit", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([cast("c1", SLASH)]),
      battle_state: SNAPSHOT,
      in_battle: true,
    },
  });
  await openBoard(page);
  await expect(page.getByRole("button", { name: "Chimera" })).toBeVisible();

  await pointerDrag(
    page,
    page.getByRole("button", { name: "Chimera" }),
    page.getByRole("button", { name: "Target", exact: true }),
  );

  await expect(page.getByRole("button", { name: "Target", exact: true })).toHaveText("Chimera");
  // The save follows the chip, so it is waited for, never read once.
  await expect
    .poll(async () => (await savedNodes(page))?.[0]?.target)
    .toEqual({ t: "champ", order: [{ type_id: 5000, name: "Chimera" }] });
});

test("effects are chosen by their in-game name and icon, for conditions and targets alike", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([cast("c1", SLASH)]) } });
  await openBoard(page);

  // A condition on an effect: the chooser speaks the game's names, grouped.
  await addIf(page);
  await pickReading(page, /has an effect/);
  await expect(page.getByRole("button", { name: "Effect", exact: true })).toHaveText(
    "pick an effect",
  );
  await page.getByRole("button", { name: "Effect", exact: true }).click();
  // The shared catalogue grid (`EffectGrid`): buffs and debuffs side by side.
  const grid = page.locator(".MuiPopover-paper");
  await expect(grid.getByText("Debuffs", { exact: true })).toBeVisible();
  await expect(grid.getByText("Buffs", { exact: true })).toBeVisible();
  // A tiered debuff's row carries its magnitudes, then "any tier".
  await expect(grid.getByRole("button", { name: "Decrease DEF 30%", exact: true })).toBeVisible();
  await expect(grid.getByRole("button", { name: "Decrease DEF 60%", exact: true })).toBeVisible();
  await expect(grid.getByRole("button", { name: /^Decrease DEF any tier$/ })).toBeVisible();
  // Raw engine families never show as labels.
  await expect(grid.getByText(/DecreaseDefence30|ApplyDebuff/)).toHaveCount(0);
  await page.getByPlaceholder("Find…").fill("poison");
  await grid.getByRole("button", { name: "Poison 5%", exact: true }).click();
  await expect(page.getByRole("button", { name: "Effect", exact: true })).toHaveText(/Poison 5%$/);
  const nodes = await savedNodes(page);
  const cond = (nodes[1].cond as { terms: { metric: { m: string; kind: string } }[] }).terms[0];
  // …while the saved kind is the family the battle reports, so the rule matches live.
  expect(cond.metric).toMatchObject({ m: "effect", kind: "ContinuousDamage5p", tier: 81 });
});

test("a nested group carries its own bin, like every other term", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([cast("c1", SLASH)]) } });
  await openBoard(page);

  await addIf(page);
  // Three lines, the last two made a NESTED GROUP by Move in (the "+" adds a
  // line; a group is born from two real lines).
  const add = page.getByRole("button", { name: "Add a line", exact: true });
  await addLine(page, add);
  await addLine(page, add);
  await page.getByLabel("Drag condition").nth(2).click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Move in/ }).click();
  // Hidden at rest; the pointer on the group's head row brings it out.
  const nested = page.getByRole("group", { name: "nested condition group" });
  await expect(nested).toHaveCount(1);
  const bin = page.getByRole("button", { name: "Delete group" });
  await page.getByRole("button", { name: "Show the row buttons" }).first().click();
  await expect(bin).toBeHidden();
  await nested.getByLabel("Drag group").hover();
  await expect(bin).toBeVisible();

  await bin.click();
  await expect(bin).toHaveCount(0);
  // Back to the one condition the IF started with — the group is gone, not
  // its contents merged in.
  const cond = (await savedNodes(page))[1].cond as { terms: { t: string }[] };
  expect(cond.terms.map((x) => x.t)).toEqual(["cond"]);
});

test("a condition edits like an outline: Move in and out undo each other, a line goes outside, and a line takes a NOT", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([cast("c1", SLASH)]) } });
  await openBoard(page);
  type Term = { t: string; id: string; op?: string; not?: true; terms?: Term[] };
  const shape = (x: Term): string =>
    (x.not ? "not " : "") + (x.t === "cond" ? "c" : `${x.op}(${x.terms!.map(shape).join(",")})`);
  const saved = async () => (await savedNodes(page))[1].cond as Term;

  await addIf(page);
  const add = page.getByRole("button", { name: "Add a line", exact: true });
  await addLine(page, add);
  await addLine(page, add);
  await expect.poll(async () => shape(await saved())).toBe("and(c,c,c)");
  const rootId = (await saved()).id;

  // The grip's click opens the line's menu; Move in joins the line above.
  await page.getByLabel("Drag condition").nth(2).click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Move in/ }).click();
  await expect.poll(async () => shape(await saved())).toBe("and(c,or(c,c))");
  // Alt+← is Move out: the pair melts back, and the line keeps the keyboard.
  const lines = page.getByRole("group", { name: "Condition", exact: true });
  await lines.nth(2).focus();
  await page.keyboard.press("Alt+ArrowLeft");
  await expect.poll(async () => shape(await saved())).toBe("and(c,c,c)");
  // N negates the focused line; the pill says so and takes it back off.
  await expect(lines.nth(2)).toBeFocused();
  await page.keyboard.press("n");
  await expect.poll(async () => shape(await saved())).toBe("and(c,c,not c)");
  const pill = page.getByRole("button", { name: "Remove NOT from this line" });
  await expect(pill).toHaveText("NOT");
  await pill.click();
  await expect.poll(async () => shape(await saved())).toBe("and(c,c,c)");

  // The "++" beside the top rail's "+" adds a line OUTSIDE everything, by the other word…
  // It stands on the "+"'s row, right of it.
  const plusBox = (await add.boundingBox())!;
  const outside = page.getByRole("button", { name: "Add a line outside" });
  const outsideBox = (await outside.boundingBox())!;
  expect(outsideBox.x).toBeGreaterThanOrEqual(plusBox.x + plusBox.width - 1);
  expect(
    Math.abs(outsideBox.y + outsideBox.height / 2 - (plusBox.y + plusBox.height / 2)),
  ).toBeLessThanOrEqual(1);
  await outside.click();
  await expect.poll(async () => shape(await saved())).toBe("or(and(c,c,c),c)");
  expect((await saved()).id).toBe(rootId);
  // …and taking that line out again gives the condition back as it was.
  await rightClickPick(page, lines.nth(3), "Delete condition");
  await expect.poll(async () => shape(await saved())).toBe("and(c,c,c)");
  expect((await saved()).id).toBe(rootId);
});

test("a line moves up past a NOT group by its menu or by Alt+↑ from a chip, and Move in joins the two by OR", async ({
  page,
}) => {
  // AND[ a, NOT OR[b, c], d ] — d is the line just added under the group.
  const nodes = [
    {
      kind: "if",
      id: "i1",
      cond: {
        t: "group",
        id: "g1",
        op: "and",
        terms: [
          hpBelow("a", 50),
          {
            t: "group",
            id: "g2",
            op: "or",
            not: true,
            terms: [hpBelow("b", 30), hpBelow("c", 20)],
          },
          hpBelow("d", 10),
        ],
      },
      then: [cast("c1", SLASH)],
      else: [],
    },
  ];
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(nodes) } });
  await openBoard(page);
  type Term = { id: string; op?: string; not?: true; terms?: Term[] };
  const shape = (x: Term): string =>
    (x.not ? "!" : "") + (x.terms ? `${x.op}(${x.terms.map(shape).join(",")})` : x.id);
  const saved = async () => shape((await savedNodes(page))[0].cond as Term);

  // The line's menu: Move up, dead on the first line and live on the last.
  const grips = page.getByLabel("Drag condition");
  await grips.first().click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: /^Move up/ })).toBeDisabled();
  await page.keyboard.press("Escape");
  await grips.last().click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Move up/ }).click();
  await expect.poll(saved).toBe("and(a,d,!or(b,c))");

  // Alt+↓ from a chip just picked: the focus sits on the chip, not the row.
  const d = page.locator('[data-term="d"]');
  await d.getByRole("button", { name: "Comparison" }).click();
  await page.getByRole("menuitem", { name: /at most$/ }).click();
  await expect(d.getByRole("button", { name: "Comparison" })).toBeFocused();
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(saved).toBe("and(a,!or(b,c),d)");
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(saved).toBe("and(a,d,!or(b,c))");

  // Move in on the NOT group: it and the line above become one OR.
  await page
    .getByRole("group", { name: "nested condition group" })
    .getByLabel("Drag group")
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Move in/ }).click();
  await expect.poll(saved).toBe("and(a,or(d,!or(b,c)))");
});

test("True Fear is its own row — a named tier, not a magnitude", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([cast("c1", SLASH)]) } });
  await openBoard(page);

  await addIf(page);
  await pickReading(page, /has an effect/);
  await page.getByRole("button", { name: "Effect", exact: true }).click();
  const grid = page.locator(".MuiPopover-paper");
  // Both tiers of Fear are pickable. They share one family and carry no
  // percentage, so before named tiers existed the pair collapsed into one row
  // and True Fear could not be asked for at all.
  await page.getByPlaceholder("Find…").fill("fear");
  await expect(grid.getByRole("button", { name: "Fear", exact: true })).toBeVisible();
  await expect(grid.getByRole("button", { name: "True Fear", exact: true })).toBeVisible();
  // …and "any tier" named by BOTH — the weaker tier's
  // name alone would read as that tier.
  await expect(grid.getByRole("button", { name: /^Fear \/ True Fear any tier/ })).toBeVisible();

  await grid.getByRole("button", { name: "True Fear", exact: true }).click();
  await expect(page.getByRole("button", { name: "Effect", exact: true })).toHaveText(/True Fear$/);
  // Saved as the FAMILY plus the strong tier's type id — what the battle reports.
  const cond = (
    (await savedNodes(page))[1].cond as { terms: { metric: { kind: string; tier: number } }[] }
  ).terms[0];
  expect(cond.metric).toMatchObject({ m: "effect", kind: "Fear1", tier: 491 });
});

test("a step's menu names and rings it, pastes above it, and opens the menu around it", async ({
  page,
}) => {
  const cond = { t: "group", id: "g1", op: "and", terms: [hpLine("h1")] };
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([
        { kind: "auto", id: "a1" },
        { kind: "if", id: "i1", cond, then: [cast("c1", SLASH)], else: [] },
      ]),
    },
  });
  await openBoard(page);

  // Nothing on the clipboard: both pastes are dead, and each says why.
  const castRow = page.getByRole("group", { name: "CAST skill priority" });
  await castRow.click({ button: "right" });
  await expect(menuRow(page, "Paste above")).toContainText("Copy a skill priority first.");
  await expect(menuRow(page, "Paste below")).toContainText("Copy a skill priority first.");
  // The header names the step and what holds it; the step wears the ring.
  const menu = page.getByRole("menu");
  await expect(menu.getByText("CAST skill priority 3")).toBeVisible();
  await expect(menu.getByText("In IF skill priority 2")).toBeVisible();
  await expect(page.locator('[data-skill-priority="c1"][data-menu-open]')).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-menu-open]")).toHaveCount(0);

  // Copy the AUTO step; Paste above lands it right before the cast.
  await rightClickPick(page, page.getByRole("group", { name: "AUTO skill priority" }), "Copy");
  await rightClickPick(page, castRow, "Paste above");
  await expect
    .poll(async () => ((await savedNodes(page))[1].then as { kind: string }[]).map((n) => n.kind))
    .toEqual(["auto", "cast"]);

  // Its last row opens the menu of the IF around it, in its place.
  await rightClickPick(page, castRow, "Menu of IF skill priority 2");
  await expect(page.getByRole("menu").getByText("IF skill priority 2")).toBeVisible();
  await expect(menuRow(page, "Move onto its skill priority")).toBeVisible();
});

test("a menu's icons and labels are one size, with or without a detail line", async ({ page }) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([cast("c1", SLASH), { kind: "auto", id: "a1" }]) },
  });
  await openBoard(page);
  await page.getByRole("group", { name: "CAST skill priority" }).click({ button: "right" });
  // The first row cannot move up and says why; Move down has no detail line.
  await expect(menuRow(page, "Move up")).toContainText("Nothing above it.");
  await expect(menuRow(page, "Move down")).toBeVisible();
  // Computed sizes: the menu opens scaled, so its boxes are not settled yet.
  const sizes = await page.getByRole("menuitem").evaluateAll((rows) =>
    rows.map((r) => {
      const px = (sel: string) => getComputedStyle(r.querySelector(sel)!).fontSize;
      return `${px(".MuiListItemIcon-root svg")} ${px(".MuiListItemText-primary")}`;
    }),
  );
  expect(sizes.length).toBeGreaterThan(5);
  expect([...new Set(sizes)]).toEqual(["20px 14px"]);
  // A Delete is red as a whole: its label wears its icon's colour.
  const [icon, label] = await menuRow(page, "Delete skill priority").evaluate((r) =>
    [".MuiListItemIcon-root svg", ".MuiListItemText-primary"].map(
      (sel) => getComputedStyle(r.querySelector(sel)!).color,
    ),
  );
  expect(label).toBe(icon);
});

test("Duplicate makes one more of a step, leaving the clipboard alone", async ({ page }) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([cast("c1", SLASH), { kind: "auto", id: "a1" }]) },
  });
  await openBoard(page);

  // Something ELSE is on the clipboard, so a Duplicate that secretly copied
  // and pasted would both lose it and paste the wrong step.
  await page.getByRole("group", { name: "AUTO skill priority" }).click({ button: "right" });
  await menuRow(page, "Copy").click();

  await page.getByRole("group", { name: "CAST skill priority" }).click({ button: "right" });
  await menuRow(page, "Duplicate").click();
  await expect
    .poll(async () => (await savedNodes(page)).map((n) => n.kind))
    .toEqual(["cast", "cast", "auto"]);
  // Fresh ids: a duplicate is a step of its own, not a second reference.
  const nodes = await savedNodes(page);
  expect(nodes[0].id).not.toBe(nodes[1].id);

  // The clipboard still holds the AUTO step, untouched by the duplicate.
  await page.getByRole("group", { name: "AUTO skill priority" }).click({ button: "right" });
  await menuRow(page, "Paste below").click();
  await expect
    .poll(async () => (await savedNodes(page)).map((n) => n.kind))
    .toEqual(["cast", "cast", "auto", "auto"]);
});

test("two copies of one enemy are told apart by slot order", async ({ page }) => {
  const twoChimeras = {
    ...SNAPSHOT,
    teams: [
      SNAPSHOT.teams[0],
      {
        is_player: false,
        units: [
          unit(9, 5000, "Chimera", 1, 50_000, 80_000),
          unit(10, 5000, "Chimera", 1, 20_000, 80_000),
        ],
      },
    ],
  };
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([cast("c1", SLASH)]),
      battle_state: twoChimeras,
      in_battle: true,
    },
  });
  await openBoard(page);
  // Drop the SECOND Chimera on the target: the policy names that copy.
  await pointerDrag(
    page,
    page.getByRole("button", { name: "Chimera" }).nth(1),
    page.getByRole("button", { name: "Target", exact: true }),
  );
  await expect(page.getByRole("button", { name: "Target", exact: true })).toHaveText(
    /^Chimera\sII$/,
  );
  // The list's one face says which copy.
  await expect(page.getByRole("button", { name: /^Chimera\sII$/ }).last()).toHaveText("II");
  expect((await savedNodes(page))[0].target).toMatchObject({
    t: "champ",
    order: [{ type_id: 5000, nth: 2 }],
  });
});

test("the GIVE UP step gives the fight up: rail to tree, and the preview says so", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc(),
      in_battle: true,
      battle_state: SNAPSHOT,
    },
  });
  await openBoard(page);

  await page.getByRole("button", { name: "Add give up" }).click();
  await expect(page.getByRole("group", { name: "GIVE UP skill priority" })).toBeVisible();
  await expect.poll(async () => (await savedNodes(page)).map((n) => n.kind)).toEqual(["giveup"]);

  // The preview judges it like any leaf: it fires, GIVE UP is lit among the other
  // steps, and its hover says what would happen in the user's words.
  await wouldPlay(page, "Add give up", "On this turn Kael would give up");
});

test("a step cuts, copies and pastes — typed, with fresh ids, by key or menu", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([cast("c1", SLASH)]) } });
  await openBoard(page);

  // Ctrl+C on the focused row, Ctrl+V pastes a twin below it.
  const row = page.getByRole("group", { name: "CAST skill priority" }).first();
  await row.focus();
  await page.keyboard.press("Control+c");
  await page.keyboard.press("Control+v");
  await expect(page.getByRole("group", { name: "CAST skill priority" })).toHaveCount(2);
  const nodes = await savedNodes(page);
  expect(nodes.map((n) => n.kind)).toEqual(["cast", "cast"]);
  // A paste is a fresh step, not a shared reference.
  expect(nodes[0].id).not.toBe(nodes[1].id);

  // The right-click menu is the mouse twin; Cut removes and keeps the step.
  await page.getByRole("group", { name: "CAST skill priority" }).nth(1).click({ button: "right" });
  await menuRow(page, "Cut").click();
  await expect(page.getByRole("group", { name: "CAST skill priority" })).toHaveCount(1);
  await page.getByRole("group", { name: "CAST skill priority" }).first().click({ button: "right" });
  await menuRow(page, "Paste below").click();
  await expect(page.getByRole("group", { name: "CAST skill priority" })).toHaveCount(2);
});

test("a drag with Ctrl held drops a COPY of the step", async ({ page }) => {
  const tree = [cast("c1", SLASH), { kind: "auto", id: "a1" }];
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(tree) } });
  await openBoard(page);

  const handle = page.getByLabel("Drag CAST skill priority");
  const from = await handle.boundingBox();
  const target = await page.getByRole("group", { name: "AUTO skill priority" }).boundingBox();
  if (!from || !target) throw new Error("not laid out");
  await page.keyboard.down("Control");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2);
  // Below the AUTO row — the tail gap.
  await page.mouse.move(target.x + target.width / 2, target.y + target.height + 8, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.up("Control");

  await expect
    .poll(async () => (await savedNodes(page)).map((n) => n.kind))
    .toEqual(["cast", "auto", "cast"]);
});

test("a step drops between two others in a plan long enough to scroll", async ({ page }) => {
  // The tail band is not enough coverage: the INLINE bands take no layout
  // space (so opening a drag cannot resize the scroller and slide the list
  // under the pointer), and a band built with no measurable box of its own is
  // one dnd-kit never reports as the drop target. A short list hides it — the
  // page does not scroll, and a drop near where the step already sat lands in
  // the right order whether a band was hit or the drag was dropped on
  // nothing. So the list here is long enough to scroll, which is where the
  // bands stopped being hit at all.
  const tree = Array.from({ length: 14 }, (_, i) => cast(`c${i}`, SLASH));
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(tree) } });
  await openBoard(page);

  const rows = page.getByRole("group", { name: /skill priority$/ });
  const handle = page.getByLabel("Drag CAST skill priority").last();
  await handle.scrollIntoViewIfNeeded();
  const from = await handle.boundingBox();
  if (!from) throw new Error("not laid out");
  // A seam a few rows up the list and comfortably on screen, so what is under
  // test is the band's own hit box and not the pane's edges. Searched from
  // the dragged row UPWARDS: the first row from the top that clears a fixed
  // y can sit half under the scroll pane's top edge — the pointer then rests
  // in dnd-kit's auto-scroll zone, the list slides under it, and the drop
  // lands on nothing whenever the machine is busy enough (it did, once the
  // board strip left and every row moved up).
  let target: Awaited<ReturnType<typeof handle.boundingBox>> = null;
  for (let i = 13; i >= 0; i--) {
    const box = await rows.nth(i).boundingBox();
    if (box && box.y > 120 && box.y < from.y - 100) {
      target = box;
      break;
    }
  }
  if (!target) throw new Error("no on-screen seam");

  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2);
  await page.mouse.move(target.x + target.width / 2, target.y + 2, { steps: 12 });
  await page.mouse.up();

  // The last step left the end and landed at the seam it was dropped on.
  await expect
    .poll(async () => (await savedNodes(page)).map((n) => n.id))
    .not.toEqual(tree.map((n) => n.id));
  const after = (await savedNodes(page)).map((n) => n.id);
  expect(after).toHaveLength(14);
  expect(after.at(-1)).not.toBe("c13");
});

test("the right-hand side is a number, with another unit's value one press away", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc() } });
  await openBoard(page);
  await addIf(page);
  // HP % wears its unit.
  await expect(page.getByRole("button", { name: "Value" })).toHaveText("25 %");

  // The list under the number field is the way to another unit's reading.
  await page.getByRole("button", { name: "Value" }).click();
  await page.getByRole("menuitem", { name: /the enemy with the/ }).click();
  // The number chip is gone; the compared metric mirrors the left-hand one.
  await expect(page.getByRole("button", { name: "Value" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Compared against" })).toHaveText("enemy");
  // A ranked unit to compare against wears its ranking's own chips.
  await expect(page.getByRole("button", { name: "Ranked by", exact: true })).toHaveText("HP %");
  await expect(page.getByRole("button", { name: "Compared metric" })).toHaveText("HP %");
  const nodes = await savedNodes(page);
  expect((nodes[0].cond as { terms: { value: unknown }[] }).terms[0].value).toEqual({
    v: "ref",
    subject: {
      s: "enemy",
      pick: { p: "ranked", by: { dir: "lowest", metric: { m: "hpPct" } } },
    },
    metric: { m: "hpPct" },
  });

  // …and back to a plain number from the same chip.
  await page.getByRole("button", { name: "Compared against" }).click();
  await page.getByRole("menuitem", { name: /a number/ }).click();
  await expect(page.getByRole("button", { name: "Value" })).toBeVisible();
});

test("a Mythical shows two rows of tiles: both forms read A1…, and neither is dimmed", async ({
  page,
}) => {
  // The kit as captured for a Mythical: the base form, then the second
  // form's skills (ids past the metamorph offset, form 2).
  const BREATH = 810011;
  const ROAR = 810012;
  const kit = [
    ...KIT,
    { typeId: BREATH, name: "Dragon Breath", cooldown: 0, form: 2, side: "enemy" },
    { typeId: ROAR, name: "Dragon Roar", cooldown: 0, form: 2, side: "enemy" },
  ];
  // On the board Kael stands in the SECOND form: the engine's kit holds that
  // form's skills only, which is how a cast is mapped to the live kit too.
  const kael = unit(1, KAEL, "Kael", 0, 3_000, 10_000);
  const inSecondForm = {
    ...kael,
    kit_skill_ids: [BREATH, ROAR],
    skills: [
      { ...kael.skills[0], name: "Dragon Breath", type_id: BREATH },
      { ...kael.skills[0], name: "Dragon Roar", type_id: ROAR },
    ],
  };
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([]),
      hero_kit: byArg("typeId", { [KAEL]: kit, [SEER]: [] }),
      in_battle: true,
      battle_state: {
        ...SNAPSHOT,
        teams: [{ is_player: true, units: [inSecondForm] }, SNAPSHOT.teams[1]],
      },
    },
  });
  await openBoard(page);

  // Two rows under ONE face, form 1 then form 2.
  const first = page.getByRole("group", { name: "First form" });
  const second = page.getByRole("group", { name: "Second form" });
  await expect(first.getByRole("button")).toHaveCount(KIT.length);
  await expect(second.getByRole("button", { name: "Add Dragon Breath" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Hide Kael's skill priorities" })).toHaveCount(1);
  expect((await first.boundingBox())!.y).toBeLessThan((await second.boundingBox())!.y);

  // A form's row is NEVER dimmed for not being in play
  // — with no board, and on a board where Kael stands in the
  // second form.
  const opacity = (row: typeof first) => row.evaluate((el) => Number(getComputedStyle(el).opacity));
  await previewTile(page).click();
  expect(await opacity(first)).toBe(1);
  expect(await opacity(second)).toBe(1);
  await previewTile(page).click();
  await expect(page.getByRole("button", { name: "Hide Kael's skill priorities" })).toHaveAttribute(
    "data-turn",
    "acting",
  );
  expect(await opacity(first)).toBe(1);
  expect(await opacity(second)).toBe(1);

  // The second form numbers from A1 again, as the game does — and the id
  // never carries the form ("·2"): the hover says the form in words.
  await expect(second.getByRole("button").nth(1)).toHaveText("A2");
  await second.getByRole("button", { name: "Add Dragon Roar" }).hover();
  const tip = page.getByRole("tooltip");
  await expect(tip.getByText("Kael · A2 · Dragon Roar")).toBeVisible();
  await expect(tip.getByText("Second form")).toBeVisible();
  await page.mouse.move(0, 0);

  await second.getByRole("button", { name: "Add Dragon Roar" }).click();
  const skillPriority = page.getByRole("group", { name: "CAST skill priority" });
  await expect(skillPriority.getByRole("button", { name: /^Skill:/ })).toHaveText("A2");
  await expect(skillPriority.getByRole("button", { name: /^Skill:/ })).toHaveAccessibleName(
    "Skill: A2 · Dragon Roar",
  );
  await expect(page.getByText(/·2/)).toHaveCount(0);
  // The picker tells the two A1s apart by their form's heading.
  await skillPriority.getByRole("button", { name: /^Skill:/ }).click();
  const menu = page.getByRole("listbox");
  await expect(menu.getByText("First form", { exact: true })).toBeVisible();
  await expect(menu.getByText("Second form", { exact: true })).toBeVisible();
  await expect(menu.getByText(/·2/)).toHaveCount(0);
});

test("a Mythical in her second form passes a first-form step as not in this form", async ({
  page,
}) => {
  // Live report: Androc in his second form read "skill not in kit"
  // on every first-form step — the reason only knew the other way round.
  const BREATH = 810011;
  const kit = [
    ...KIT,
    { typeId: BREATH, name: "Dragon Breath", cooldown: 0, form: 2, side: "enemy" },
  ];
  const kael = unit(1, KAEL, "Kael", 0, 3_000, 10_000);
  const inSecondForm = {
    ...kael,
    kit_skill_ids: [BREATH],
    skills: [{ ...kael.skills[0], name: "Dragon Breath", type_id: BREATH }],
  };
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([cast("c1", SLASH), cast("c2", BREATH)]),
      hero_kit: byArg("typeId", { [KAEL]: kit, [SEER]: [] }),
      in_battle: true,
      battle_state: {
        ...SNAPSHOT,
        teams: [{ is_player: true, units: [inSecondForm] }, SNAPSHOT.teams[1]],
      },
    },
  });
  await openBoard(page);
  const run = (id: string) =>
    page.locator("[data-fall]").filter({ has: page.locator(`[data-skill-priority="${id}"]`) });
  await expect(run("c1")).toHaveAttribute("data-fall", "passed");
  await expect(run("c1")).toContainText("Skill not in this form");
  await expect(run("c2")).toHaveAttribute("data-fall", "stopped");
});

test("a Mythical's two same-named skills drag as themselves: the first form's lands as the first's", async ({
  page,
}) => {
  // Both forms carry a "Metamorph" (Androc: 85704 and 885704). The rail's
  // drag once keyed its tiles by NAME, so the second form's stood in for both.
  const MORPH1 = 10013;
  const MORPH2 = 810013;
  const kit = [
    ...KIT,
    { typeId: MORPH1, name: "Metamorph", cooldown: 4, form: 1, side: "selfcast", metamorph: true },
    { typeId: MORPH2, name: "Metamorph", cooldown: 4, form: 2, side: "selfcast", metamorph: true },
  ];
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([{ kind: "auto", id: "a1" }]),
      hero_kit: byArg("typeId", { [KAEL]: kit, [SEER]: [] }),
    },
  });
  await openBoard(page);

  const tile = page.getByRole("group", { name: "First form" }).getByRole("button", {
    name: "Add Metamorph",
  });
  const from = await tile.boundingBox();
  const target = await page.getByRole("group", { name: "AUTO skill priority" }).boundingBox();
  if (!from || !target) throw new Error("not laid out");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2);
  // Below the AUTO row — the tail gap.
  await page.mouse.move(target.x + target.width / 2, target.y + target.height + 8, { steps: 8 });
  await page.mouse.up();

  await expect
    .poll(async () => (await savedNodes(page)).map((n) => n.skill ?? n.kind))
    .toEqual(["auto", MORPH1]);
});

test("a cast row reads WHO, then WHAT: the face, the skill tile with its slot, the target", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([cast("c1", HEAL, { t: "where", side: "ally" })]),
      skill_texts: {
        [HEAL]: {
          name: "Mend",
          description: `Heals an ally by 20%. ${"Then places a Continuous Heal buff on that ally. ".repeat(4)}`,
          cooldown: 4,
          targets: null,
        },
      },
    },
  });
  await openBoard(page);

  const row = page.getByRole("group", { name: "CAST skill priority" });
  const owner = row.getByRole("button", { name: "Who casts this" });
  const skill = row.getByRole("button", { name: /^Skill:/ });
  const target = row.getByRole("button", { name: "Target", exact: true });
  const x = async (l: typeof owner) => (await l.boundingBox())!.x;
  expect(await x(owner)).toBeLessThan(await x(skill));
  expect(await x(skill)).toBeLessThan(await x(target));

  // The tile carries the short id; the NAME is not printed on the row…
  await expect(skill).toHaveText("A2");
  await expect(row.getByText("Mend")).toHaveCount(0);
  // …it waits in the hover, with what the hover always said.
  await skill.hover();
  const tip = page.getByRole("tooltip");
  await expect(tip.getByText("Kael · A2 · Mend")).toBeVisible();
  await expect(tip.getByText("targets an ally")).toBeVisible();
  // The game's own text, as the rail's tile shows it.
  const text = tip.getByText(/^Heals an ally by 20%\./);
  await expect(text).toBeVisible();
  // …at a reading measure, not one line as long as the text.
  expect((await text.boundingBox())!.width).toBeLessThanOrEqual(460);
  await page.mouse.move(0, 0);

  // The tile IS the skill picker.
  await skill.click();
  await page.getByRole("menuitem", { name: /A1 · Slash/ }).click();
  await expect(skill).toHaveText("A1");
  expect((await savedNodes(page))[0]).toMatchObject({ skill: SLASH, target: { t: "gameDefault" } });
});

/** A live board with a turn order worth reading: Kael is mid-turn (a unit's
 *  meter only resets at the END of its turn), Seer is closest behind. */
const TURNS = {
  ...SNAPSHOT,
  teams: [
    {
      is_player: true,
      units: [
        { ...unit(1, KAEL, "Kael", 0, 3_000, 10_000), turn_meter: 100 },
        { ...unit(2, SEER, "Seer", 0, 9_000, 10_000), turn_meter: 80 },
      ],
    },
    {
      is_player: false,
      units: [{ ...unit(9, 5000, "Chimera", 1, 50_000, 80_000), turn_meter: 40 }],
    },
  ],
};

/** A Hydra board: a head fell and grew back as a NEW unit, the fallen one
 *  still in the engine's list beside it. */
const HYDRA_REGROWN = {
  ...TURNS,
  // The Hydra, Normal (its first head's stage).
  setup: { stage_id: 8019001 },
  teams: [
    TURNS.teams[0],
    {
      is_player: false,
      units: [
        unit(9, 6000, "Head A", 1, 50_000, 80_000),
        unit(10, 6010, "Head B", 1, 0, 80_000),
        unit(11, 6010, "Head B", 1, 80_000, 80_000),
      ],
    },
  ],
};

test("a fallen Hydra head leaves the rail's enemies; the head that grew back stays", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([cast("c1", SLASH)]),
      battle_state: HYDRA_REGROWN,
      in_battle: true,
    },
  });
  await openBoard(page);
  const enemies = page.getByTestId("rail-enemies");
  await expect(enemies.getByRole("button", { name: "Head A" })).toHaveCount(1);
  await expect(enemies.getByRole("button", { name: "Head B" })).toHaveCount(1);
  await expect(enemies.getByRole("button")).toHaveCount(2);
});

test("the rail's faces wear the previewed board's turn meters: acting lit, next marked", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([cast("c1", SLASH)]),
      battle_state: TURNS,
      in_battle: true,
    },
  });
  await openBoard(page);

  const kael = page.getByRole("button", { name: "Hide Kael's skill priorities" });
  const seer = page.getByRole("button", { name: "Hide Seer's skill priorities" });
  await expect(kael).toHaveAttribute("data-tm", "100");
  await expect(kael).toHaveAttribute("data-turn", "acting");
  await expect(seer).toHaveAttribute("data-tm", "80");
  await expect(seer).toHaveAttribute("data-turn", "next");
  await expect(seer.getByLabel("acts next")).toBeVisible();
  await expect(kael.getByLabel("acts next")).toHaveCount(0);

  // The enemies have a row of their own: the same ringed face, no kit.
  const enemies = page.getByTestId("rail-enemies");
  await expect(page.getByText("Enemies", { exact: true })).toBeVisible();
  const chimera = enemies.getByRole("button", { name: "Chimera" });
  await expect(chimera).toHaveAttribute("data-tm", "40");
  await expect(chimera).not.toHaveAttribute("data-turn");
  // Ours and theirs are one component: one box.
  expect((await chimera.boundingBox())!.width).toBe((await kael.boundingBox())!.width);

  // The board strip is gone, and HP with it.
  await expect(page.getByText("vs", { exact: true })).toHaveCount(0);
  await expect(page.getByText(/HP \d/)).toHaveCount(0);

  // The enemies' block is GONE with the preview off: no heading, no
  // placeholder, no reserved boxes. It is the rail's last block, so nothing
  // above it moves; our own faces keep their ring's box.
  const heading = page.getByText("Enemies", { exact: true });
  const otherSkillPriorities = page.getByText("Other", { exact: true });
  const before = await kael.boundingBox();
  const seerBefore = await seer.boundingBox();
  const skillPrioritiesBefore = await otherSkillPriorities.boundingBox();
  await previewTile(page).click();
  await expect(kael).not.toHaveAttribute("data-tm");
  await expect(heading).toHaveCount(0);
  await expect(enemies).toHaveCount(0);
  await expect(page.getByText("no battle shown")).toHaveCount(0);
  expect(await kael.boundingBox()).toEqual(before);
  expect(await seer.boundingBox()).toEqual(seerBefore);
  expect(await otherSkillPriorities.boundingBox()).toEqual(skillPrioritiesBefore);

  // Back on: the block returns, and still nothing above it has moved.
  await previewTile(page).click();
  await expect(heading).toBeVisible();
  expect(await otherSkillPriorities.boundingBox()).toEqual(skillPrioritiesBefore);
});

/** The team's member order, as the backend last received it. */
async function savedOrder(page: Parameters<typeof readInvokeLog>[0]) {
  const calls = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  const teams = calls.at(-1)?.args?.teams as { teams: Record<string, { order: number[] }> };
  return teams?.teams.t1.order;
}

test("a face dragged between two others re-orders the team; Alt+↓ is its key twin", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([cast("c1", SLASH), { kind: "auto", id: "a1" }]) },
  });
  await openBoard(page);

  const kael = page.getByRole("button", { name: "Hide Kael's skill priorities" });
  const seer = page.getByRole("button", { name: "Hide Seer's skill priorities" });
  const from = await seer.boundingBox();
  const to = await kael.boundingBox();
  if (!from || !to) throw new Error("not laid out");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2);
  // The seam ABOVE Kael's row: Seer lands in front of him.
  await page.mouse.move(to.x + to.width / 2, to.y - 4, { steps: 8 });
  await expect(page.getByTestId("rail-insert-line")).toBeVisible();
  // A face is never a step: the tree opens no gap for it.
  await expect(page.getByText("…or at the end")).toHaveCount(0);
  await page.mouse.up();
  await expect.poll(() => savedOrder(page)).toEqual([SEER_ID, KAEL_ID]);
  // The press that started the drag did not hide anybody's skills.
  await expect(page.getByRole("button", { name: "Add Slash" })).toBeVisible();

  // The key twin, on the focused face: Seer leads now, Alt+↓ puts her back.
  await seer.focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(() => savedOrder(page)).toEqual([KAEL_ID, SEER_ID]);

  // A face dropped on the TREE goes nowhere, and a skill tile finds no seam
  // between two faces — it appends nothing and re-orders nothing.
  const saves = async () =>
    (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").length;
  const n = await saves();
  await pointerDrag(page, kael, page.getByRole("group", { name: "AUTO skill priority" }));
  const tile = await page.getByRole("button", { name: "Add Slash" }).boundingBox();
  const seam = await seer.boundingBox();
  if (!tile || !seam) throw new Error("not laid out");
  await page.mouse.move(tile.x + tile.width / 2, tile.y + tile.height / 2);
  await page.mouse.down();
  await page.mouse.move(tile.x + tile.width / 2 + 12, tile.y + tile.height / 2);
  await page.mouse.move(seam.x + seam.width / 2, seam.y - 4, { steps: 8 });
  await expect(page.getByTestId("rail-insert-line")).toHaveCount(0);
  await page.mouse.up();
  expect(await saves()).toBe(n);
});

/** The same turn, but Seer has fallen — what a revive plan is written
 *  against. Kael's Mend is off cooldown here, so a cast that names the corpse
 *  is judged on its TARGET and not skipped for being unavailable. */
function withReadyMend(u: ReturnType<typeof unit>) {
  return { ...u, skills: u.skills.map((s) => (s.type_id === HEAL ? { ...s, cooldown: 0 } : s)) };
}

const SNAPSHOT_WITH_A_CORPSE = {
  ...SNAPSHOT,
  teams: [
    {
      is_player: true,
      units: [
        withReadyMend(unit(1, KAEL, "Kael", 0, 3_000, 10_000)),
        unit(2, SEER, "Seer", 0, 0, 10_000),
      ],
    },
    SNAPSHOT.teams[1],
  ],
};

test("a revive targets a fallen ally — the one policy that sees the dead", async ({ page }) => {
  // Kael HAS the revive on this board, ready — otherwise the cast is skipped
  // as "not in the kit" and its target is never resolved at all. (The board
  // strip used to print "Seer", which let the last line pass on a cast that
  // never fired.)
  const [kael, seer] = SNAPSHOT_WITH_A_CORPSE.teams[0].units;
  const withRise = {
    ...kael,
    skills: [...kael.skills, { ...kael.skills[0], name: "Rise", type_id: REVIVE, priority: 3 }],
  };
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([cast("c1", REVIVE)]),
      battle_state: {
        ...SNAPSHOT_WITH_A_CORPSE,
        teams: [{ is_player: true, units: [withRise, seer] }, SNAPSHOT.teams[1]],
      },
      in_battle: true,
    },
  });
  await openBoard(page);

  // The fallen options are their own group, under the living ally ones.
  await page.getByRole("button", { name: "Target", exact: true }).click();
  const menu = page.getByRole("listbox");
  await expect(menu.getByText("Dead allies", { exact: true })).toBeVisible();
  await menu.getByRole("menuitem", { name: /first dead ally/ }).click();

  await expect(page.getByRole("button", { name: "Target", exact: true })).toHaveText(
    "first dead ally",
  );
  expect((await savedNodes(page))[0].target).toEqual({ t: "deadAlly", pick: "firstFallen" });

  // …and it RESOLVES to the corpse, which every other ally policy filters out.
  await wouldPlay(page, "Add Rise", /would cast .*Rise.* on Seer/);
});

test("a self-excluded skill cannot be aimed at its own caster, and skips it when picking", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([cast("c1", GUARD)]),
      battle_state: SNAPSHOT,
      in_battle: true,
    },
  });
  await openBoard(page);

  // "Self" is the one option the SIDE alone does not rule out — Cover is an
  // ally skill, and every other ally option stays open.
  await page.getByRole("button", { name: "Target", exact: true }).click();
  const menu = page.getByRole("listbox");
  const self = menu.getByRole("menuitem", { name: /^itself$|^self$/i });
  await expect(self).toBeVisible();
  await expect(self).toHaveAttribute("aria-disabled", "true");
  await menu.getByRole("menuitem", { name: /^ally(?! that)/ }).click();

  // Kael IS the weakest (3,000 of 10,000) and is the one casting — so the pick
  // has to fall through to Seer. The verdict names whoever it resolved to, so
  // aiming at the caster fails this rather than passing on a stray "Seer".
  await wouldPlay(page, "Add Cover", /would cast .*Cover.* on Seer/);
});

test("a fallen ally dropped on the target chip is named as a revive, not as a living pick", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([cast("c1", REVIVE)]),
      battle_state: SNAPSHOT_WITH_A_CORPSE,
      in_battle: true,
    },
  });
  await openBoard(page);

  // Ours are named by what a press does; the drag still carries the unit.
  const from = await page
    .getByRole("button", { name: "Hide Seer's skill priorities" })
    .boundingBox();
  const to = await page.getByRole("button", { name: "Target", exact: true }).boundingBox();
  if (!from || !to) throw new Error("not laid out");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2);
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();

  // `champ` would resolve against living ENEMIES and never fire; the drop has
  // to become the fallen-ally policy for the cast to mean anything.
  expect((await savedNodes(page))[0].target).toMatchObject({
    t: "deadChamp",
    order: [{ type_id: SEER, name: "Seer" }],
  });
});

test('"is dead" on a named ally can actually hold', async ({ page }) => {
  const tree = [
    {
      kind: "if",
      id: "i1",
      cond: {
        t: "group",
        id: "g1",
        op: "and",
        terms: [
          {
            t: "cond",
            id: "k1",
            subject: { s: "ally", pick: { p: "champ", type_id: SEER, name: "Seer" } },
            metric: { m: "dead", when: "now" },
            cmp: "gte",
            value: { v: "lit", n: 1 },
          },
        ],
      },
      then: [cast("c1", HEAL, { t: "deadAlly", pick: "firstFallen" })],
      else: [],
    },
  ];
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc(tree),
      battle_state: SNAPSHOT_WITH_A_CORPSE,
      in_battle: true,
    },
  });
  await openBoard(page);

  // Seer is down, so the branch fires — before, the dead were filtered out of
  // the candidate list and this could only ever read false.
  await expect(page.getByLabel("true").first()).toBeVisible();
  await wouldPlay(page, "Add Mend", /would cast .* on Seer/);
});
// ---- a condition reads DOWN its rails ----

/** A plain "self HP % < n" term. */
function hpBelow(id: string, n: number) {
  return {
    t: "cond",
    id,
    subject: { s: "self" },
    metric: { m: "hpPct" },
    cmp: "lt",
    value: { v: "lit", n },
  };
}

/** An IF whose condition is AND[ k1, OR g2[k2, k3], AND g3[k4], k5 ]. */
const RAILS = [
  {
    kind: "if",
    id: "i1",
    cond: {
      t: "group",
      id: "g1",
      op: "and",
      terms: [
        hpBelow("k1", 50),
        {
          t: "group",
          id: "g2",
          op: "or",
          terms: [hpBelow("k2", 30), hpBelow("k3", 20)],
        },
        { t: "group", id: "g3", op: "and", terms: [hpBelow("k4", 10)] },
        hpBelow("k5", 5),
      ],
    },
    then: [cast("c1", SLASH)],
    else: [],
  },
];

type SavedGroup = {
  id: string;
  op: string;
  terms: (SavedGroup | { id: string })[];
};

/** The saved condition of the first skill priority, as `id` / `id[…]` for a group. */
async function savedRails(page: Parameters<typeof readInvokeLog>[0]) {
  const shape = (g: SavedGroup): string =>
    g.terms.map((x) => ("terms" in x ? `${x.id}:${x.op}[${shape(x)}]` : x.id)).join(",");
  const cond = (await savedNodes(page))[0].cond as SavedGroup;
  return `${cond.op}[${shape(cond)}]`;
}

test("a group's pill flips AND and OR, and the plan saves the operator", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(RAILS) } });
  await openBoard(page);

  const skillPriority = page.getByRole("group", { name: "IF skill priority" });
  // The root rail's pill is the first, the OR rail's follows it. The third
  // rail holds ONE term and binds nothing, so it shows no pill.
  await expect(skillPriority.getByRole("button", { name: "AND", exact: true })).toHaveCount(1);
  await expect(skillPriority.getByRole("button", { name: "OR", exact: true })).toHaveCount(1);
  // No "and" / "or" joiner rows between the terms any more.
  await expect(skillPriority.getByRole("button", { name: "and / or" })).toHaveCount(0);

  await skillPriority.getByRole("button", { name: "AND", exact: true }).first().click();
  await expect.poll(() => savedRails(page)).toBe("or[k1,g2:or[k2,k3],g3:and[k4],k5]");
  await skillPriority.getByRole("button", { name: "OR", exact: true }).first().click();
  await expect.poll(() => savedRails(page)).toBe("and[k1,g2:or[k2,k3],g3:and[k4],k5]");
});

test("a right-click on a nested group's pill flips every sibling group", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(RAILS) } });
  await openBoard(page);

  // g2 is OR, g3 is AND. The gesture gives EVERY sibling this one's new
  // state — g2 turns AND, and g3 (already AND) stays; the root is no sibling.
  const nested = page.getByRole("group", { name: "nested condition group" });
  await nested.first().getByRole("button", { name: "OR", exact: true }).hover();
  await expect(page.getByText("Ctrl-click: all of them")).toBeVisible();
  await rightClickPick(
    page,
    nested.first().getByRole("button", { name: "OR", exact: true }),
    "All of them",
  );
  await expect.poll(() => savedRails(page)).toBe("and[k1,g2:and[k2,k3],g3:and[k4],k5]");
  // The step's own right-click menu did not open over it.
  await expect(menuRow(page, "Duplicate")).toHaveCount(0);

  // Ctrl-click is the same gesture: both nested rails turn OR together.
  await nested
    .first()
    .getByRole("button", { name: "AND", exact: true })
    .click({ modifiers: ["Control"] });
  await expect.poll(() => savedRails(page)).toBe("and[k1,g2:or[k2,k3],g3:or[k4],k5]");
});

test("a fresh IF is empty: no condition, no step, no ELSE; its + adds the first line", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc() } });
  await openBoard(page);
  await page.getByRole("button", { name: "Add condition" }).click();

  // Nothing is decided for the user: the rail says an
  // empty condition never holds and how to add one, the THEN lane how to
  // fill it, and there is no ELSE.
  const skillPriority = page.getByRole("group", { name: "IF skill priority" });
  const term = skillPriority.getByRole("group", { name: "Condition", exact: true });
  await expect(term).toHaveCount(0);
  await expect(skillPriority.getByText("Click + to add a condition.")).toBeVisible();
  await expect(skillPriority.getByText("Drag a skill or a skill priority here.")).toBeVisible();
  const saved = (await savedNodes(page))[0] as {
    cond: { terms: unknown[] };
    then: unknown[];
    else: unknown[];
  };
  expect(saved.cond.terms).toEqual([]);
  expect(saved.then).toEqual([]);
  expect(saved.else).toEqual([]);

  // Its "+" adds the line a condition starts from — the clock a boss plan is
  // built around — and that line has its bin like any other.
  await addLine(page, skillPriority.getByRole("button", { name: "Add a line" }));
  await expect(term).toHaveCount(1);
  await expect(term.getByRole("button", { name: "Subject" })).toHaveText("enemy");
  await expect(term.getByRole("button", { name: "Metric" })).toHaveText("turns taken");
  await rightClickPick(page, term, "Delete condition");
  await expect(term).toHaveCount(0);
  expect(((await savedNodes(page))[0].cond as { terms: unknown[] }).terms).toEqual([]);
});

test("what an edit adds opens where it lands and lights; the plan opening and a removal bring nothing in", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([cast("s1", SLASH)]) },
  });
  await openBoard(page);
  // The plan on screen is not an edit: nothing arrives with it.
  await expect(page.getByRole("group", { name: "IF skill priority" })).toHaveCount(0);
  await watchArrivals(page);
  expect(await arriving(page)).toEqual([]);

  // A new IF opens, and it alone — the step that was there does not move in.
  await page.getByRole("button", { name: "Add condition" }).click();
  const skillPriority = page.getByRole("group", { name: "IF skill priority" });
  await expect(skillPriority).toHaveCount(1);
  const ifId = (await savedNodes(page)).find((n) => n.kind === "if")?.id;
  await expect.poll(() => arriving(page)).toEqual([{ id: ifId, opens: true }]);
  await playOut(page);

  // Its first line arrives on its own, inside the IF that is already there.
  await addLine(page, skillPriority.getByRole("button", { name: "Add a line" }));
  const term = skillPriority.getByRole("group", { name: "Condition", exact: true });
  await expect(term).toHaveCount(1);
  // Polled: the box lights a frame before it opens, and a read between the
  // two sees `opens: false` (met under a full run's load).
  const termId = await term.getAttribute("data-arrive");
  await expect.poll(() => arriving(page)).toEqual([{ id: termId, opens: true }]);
  await playOut(page);

  // Taking it away brings nothing in.
  await rightClickPick(page, term, "Delete condition");
  await expect(term).toHaveCount(0);
  expect(await arriving(page)).toEqual([]);
});

test("an AUTO step takes its own lines from its menu, as an A1 does", async ({ page }) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([{ kind: "auto", id: "a1" }]) },
  });
  await openBoard(page);
  await page.getByRole("group", { name: "AUTO skill priority" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Add IF/ }).click();
  await expect
    .poll(async () => ((await savedNodes(page))[0].lines as { t: string }[] | undefined)?.[0]?.t)
    .toBe("when");
  await expect(page.getByRole("group", { name: "Condition of this skill priority" })).toBeVisible();
});

test("an IF's condition can be negated, and so can a group inside it — every sibling at once", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(RAILS) } });
  await openBoard(page);
  type Saved = { id: string; not?: true; terms?: Saved[] };
  const cond = async () => (await savedNodes(page))[0].cond as unknown as Saved;
  const negatedIds = (g: Saved): string[] => [
    ...(g.not ? [g.id] : []),
    ...(g.terms ?? []).flatMap(negatedIds),
  ];

  const skillPriority = page.getByRole("group", { name: "IF skill priority" });
  // The root: NOT beside its AND.
  await skillPriority.getByRole("button", { name: "AND", exact: true }).first().hover();
  await skillPriority.getByRole("button", { name: "Add NOT to this group" }).first().click();
  await expect.poll(async () => negatedIds(await cond())).toEqual(["g1"]);
  await skillPriority.getByRole("button", { name: "Remove NOT from this group" }).click();
  await expect.poll(async () => negatedIds(await cond())).toEqual([]);

  // A nested group's NOT is a row button: the card's toggle shows it, as its
  // menu says. Its right-click menu reaches its siblings: the other nested
  // groups of the same rail.
  const toggle = page.getByRole("button", { name: /^(Show|Hide) the row buttons$/ }).first();
  await toggle.click();
  await toggle.click({ button: "right" });
  await page
    .getByRole("menuitem", { name: /^NOT/ })
    .getByRole("button", { name: "When pointed at" })
    .click();
  await page.keyboard.press("Escape");
  const nested = page.getByRole("group", { name: "nested condition group" }).first();
  await nested.getByRole("button", { name: "OR", exact: true }).hover();
  await rightClickPick(
    page,
    nested.getByRole("button", { name: "Add NOT to this group" }),
    "All of them",
  );
  await expect.poll(async () => negatedIds(await cond())).toEqual(["g2", "g3"]);
  // A negated group keeps its head row even with ONE term: the NOT is there.
  const single = page.getByRole("group", { name: "nested condition group" }).nth(1);
  await expect(single.getByRole("button", { name: "Remove NOT from this group" })).toBeVisible();
});

test("an IF carries a note on its head row: one line, typed in place, kept on leaving", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(RAILS) } });
  await page.setViewportSize({ width: 1700, height: 1000 });
  await openBoard(page);

  // With nothing written the field waits for the pointer, like the bin.
  const skillPriority = page.getByRole("group", { name: "IF skill priority" });
  const note = skillPriority.getByRole("textbox", { name: "Note on this skill priority" });
  await expect(note).toBeHidden();
  // The head row is the strip above the IF cell: its grip, note and bin.
  await skillPriority.locator(".plan-if-head").first().hover();
  await expect(note).toBeVisible();
  const headTop = (await skillPriority.getByText("IF", { exact: true }).boundingBox())?.y;

  // Typed in place; nothing is saved until the field is left — one step of
  // the editor's undo, not one per letter. The row's own keys stay out of it.
  const text =
    "The Ram form's poison window: three poisons before its fourth turn, then the big hit";
  await note.click();
  await note.fill(text);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await savedNodes(page))[0].note).toBe(text);
  await expect(skillPriority).toHaveCount(1); // Enter added no step, Delete removed none

  // Centred on the CARD: the handle on one side and the bin on the other take
  // equal room, so the note's middle is the step's middle.
  const mid = async (l: typeof skillPriority) => {
    const b = await l.boundingBox();
    if (!b) throw new Error("not laid out");
    return b.x + b.width / 2;
  };
  expect(Math.abs((await mid(note)) - (await mid(skillPriority)))).toBeLessThanOrEqual(1);
  await expect(note).toHaveCSS("text-align", "center");

  // Written, it stays in sight — on ONE line: the head row is no taller, and a
  // note too long for it unrolls in the app's own hover.
  await page.mouse.move(0, 0);
  await expect(note).toBeVisible();
  expect((await skillPriority.getByText("IF", { exact: true }).boundingBox())?.y).toBe(headTop);
  await page.setViewportSize({ width: 1300, height: 1000 });
  await note.hover();
  await expect(page.getByRole("tooltip").getByText(text)).toBeVisible();

  // Emptied, the key is gone rather than stored empty.
  await note.click();
  await note.fill("   ");
  await note.blur();
  await expect.poll(async () => "note" in (await savedNodes(page))[0]).toBe(false);
});

test("a condition, a group and a step can be turned off: they stay, and no longer count", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(RAILS) } });
  await openBoard(page);
  type Saved = { id: string; off?: true; terms?: Saved[] };
  const cond = async () => (await savedNodes(page))[0].cond as unknown as Saved;
  const offIds = (g: Saved): string[] =>
    (g.terms ?? []).flatMap((x) => [...(x.off ? [x.id] : []), ...offIds(x)]);
  await page.getByRole("button", { name: "Show the row buttons" }).first().click();

  // A CONDITION — even a rail's only one: its switch waits beside its bin.
  const terms = page.getByRole("group", { name: "Condition", exact: true });
  const k4 = terms.nth(3); // the AND rail's single term
  await k4.hover();
  await k4.getByRole("button", { name: "Turn this condition off" }).click();
  await expect.poll(async () => offIds(await cond())).toEqual(["k4"]);
  // Off, the switch stays in sight — that is the state not to miss.
  await page.mouse.move(0, 0);
  await expect(k4.getByRole("button", { name: "Turn this condition on" })).toBeVisible();
  await k4.getByRole("button", { name: "Turn this condition on" }).click();
  await expect.poll(async () => offIds(await cond())).toEqual([]);
  // Back on, the key is gone rather than stored as "on".
  expect(JSON.stringify(await cond())).not.toContain("off");

  // Its menu reaches every sibling: the OR rail's two terms.
  const k2 = terms.nth(1);
  await rightClickPick(page, k2, "Turn all of them off");
  await expect.poll(async () => offIds(await cond())).toEqual(["k2", "k3"]);
  // The switch's own right-click is the condition's menu: it has none apart.
  await rightClickPick(
    page,
    k2.getByRole("button", { name: "Turn this condition on" }),
    "Turn all of them on",
  );
  await expect.poll(async () => offIds(await cond())).toEqual([]);

  // A GROUP turns off whole.
  const nested = page.getByRole("group", { name: "nested condition group" }).first();
  await nested.getByRole("button", { name: "OR", exact: true }).hover();
  await nested.getByRole("button", { name: "Turn this group off" }).click();
  await expect.poll(async () => offIds(await cond())).toEqual(["g2"]);

  // A STEP: the plan skips it, and its dot says why.
  const castRow = page.getByRole("group", { name: "CAST skill priority" });
  await castRow.hover();
  await castRow.getByRole("button", { name: "Turn this skill priority off" }).click();
  await expect
    .poll(async () => ((await savedNodes(page))[0].then as { off?: true }[])[0].off)
    .toBe(true);
});

test("Alt+↓ moves the focused condition down its rail, and Delete removes it", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(RAILS) } });
  await openBoard(page);

  const terms = page.getByRole("group", { name: "Condition", exact: true });
  await terms.nth(1).focus(); // k2, the first of the OR rail
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(() => savedRails(page)).toBe("and[k1,g2:or[k3,k2],g3:and[k4],k5]");
  // At the rail's end it stays: a term never leaves its rail by key.
  await terms.nth(2).focus();
  await page.keyboard.press("Alt+ArrowDown");
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(() => savedRails(page)).toBe("and[k1,g2:or[k2,k3],g3:and[k4],k5]");

  // The OR rail left holding one melts into it (the outline).
  await terms.nth(1).focus();
  await page.keyboard.press("Delete");
  await expect.poll(() => savedRails(page)).toBe("and[k1,k3,g3:and[k4],k5]");
  // A rail's LAST condition goes too, and a nested rail it empties goes with
  // it — as one a drag empties does. (An empty condition never holds; it
  // does not hold vacuously, so there is nothing left to protect.)
  await terms.nth(2).focus();
  await page.keyboard.press("Delete");
  await expect.poll(() => savedRails(page)).toBe("and[k1,k3,k5]");
});

test("a condition dragged from one rail to another changes groups", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(RAILS) } });
  // Tall enough that the last rail's grip is not clipped by the card's foot.
  await page.setViewportSize({ width: 1280, height: 1000 });
  await openBoard(page);

  // k1 (root rail) onto the OR rail's pill: the nearest gap is that rail's
  // first — the tie with the root's own seam above goes to the inner rail.
  const handles = page.getByLabel("Drag condition");
  const orPill = page
    .getByRole("group", { name: "nested condition group" })
    .first()
    .getByRole("button", { name: "OR", exact: true });
  await pointerDrag(page, handles.first(), orPill);
  await expect.poll(() => savedRails(page)).toBe("and[g2:or[k1,k2,k3],g3:and[k4],k5]");

  // …and the only condition of a rail dragged OUT takes its empty rail along.
  // Onto the ROOT rail's pill: the nearest gap is the root's first.
  const rootPill = page
    .getByRole("group", { name: "IF skill priority" })
    .getByRole("button", { name: "AND", exact: true })
    .first();
  await pointerDrag(page, handles.nth(3), rootPill);
  await expect.poll(() => savedRails(page)).toBe("and[k4,g2:or[k1,k2,k3],k5]");
});

test("the card's toggle shows the row buttons, each as its menu says", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(RAILS) } });
  await openBoard(page);
  const term = page.getByRole("group", { name: "Condition", exact: true }).first();
  const bin = term.getByRole("button", { name: "Delete condition" });
  const sw = term.getByRole("button", { name: "Turn this condition off" });
  const not = term.getByRole("button", { name: "Add NOT to this line" });
  const toggle = page.getByRole("button", { name: /^(Show|Hide) the row buttons$/ }).first();

  // Off: no row draws them, even pointed at.
  await term.hover();
  await expect(sw).toBeHidden();
  await expect(bin).toBeHidden();
  await expect(not).toBeHidden();

  // On, at the factory setting: switch and bin when pointed at.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await page.mouse.move(0, 0);
  await expect(bin).toBeHidden();
  await term.hover();
  await expect(bin).toBeVisible();
  await expect(sw).toBeVisible();
  await expect(not).toBeHidden();

  // Its right-click menu: the bin always, NOT when pointed at.
  await toggle.click({ button: "right" });
  const row = (name: string) => page.getByRole("menuitem", { name: new RegExp(`^${name}`) });
  await row("Bin").getByRole("button", { name: "Always" }).click();
  await row("NOT").getByRole("button", { name: "When pointed at" }).click();
  await page.keyboard.press("Escape");
  await page.mouse.move(0, 0);
  await expect(bin).toBeVisible();
  await term.hover();
  await expect(not).toBeVisible();

  // Off again: all hidden, whatever the menu says.
  await toggle.click();
  await page.mouse.move(0, 0);
  await expect(bin).toBeHidden();
});

test("a row's bin waits for the pointer, in a box it always reserves", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(RAILS) } });
  await openBoard(page);
  await page.getByRole("button", { name: "Show the row buttons" }).first().click();

  const term = page.getByRole("group", { name: "Condition", exact: true }).first();
  const bin = term.getByRole("button", { name: "Delete condition" });

  const cmp = term.getByRole("button", { name: "Comparison" });
  await expect(bin).toBeHidden();
  const before = await cmp.boundingBox();
  await term.hover();
  await expect(bin).toBeVisible();
  // Nothing moved to make room for it.
  expect(await cmp.boundingBox()).toEqual(before);
  // The keyboard brings it out as well.
  await page.mouse.move(0, 0);
  await expect(bin).toBeHidden();
  await term.focus();
  await expect(bin).toBeVisible();

  // A step's bin is the same: hidden until its own row is pointed at.
  const castRow = page.getByRole("group", { name: "CAST skill priority" });
  await page.mouse.move(0, 0);
  await term.blur();
  await expect(castRow.getByRole("button", { name: "Delete skill priority" })).toBeHidden();
  await castRow.hover();
  await expect(castRow.getByRole("button", { name: "Delete skill priority" })).toBeVisible();
});

test("the Moves card stays beside the tree, and the tab's cards take the height that is left", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(RAILS) } });
  // Wide enough for the Moves card beside the tree with the team list
  // standing too (it no longer folds on the Battle plan); narrower, the
  // turns are a sheet behind the Turns button.
  await page.setViewportSize({ width: 1900, height: 1000 });
  await openBoard(page);

  const skillPriority = page.getByRole("group", { name: "IF skill priority" });
  const moves = page.getByRole("group", { name: "Turns", exact: true });
  const beside = async () => {
    const tree = await skillPriority.boundingBox();
    const card = await moves.boundingBox();
    // Not laid out yet: the poll waits for both boxes rather than ending on
    // the first look, taken while the board was still mounting.
    if (!tree || !card) return null;
    return {
      right: card.x >= tree.x + tree.width,
      above: card.y < tree.y + tree.height,
    };
  };
  await expect.poll(beside).toEqual({ right: true, above: true });
  // No row of the tree wraps: a cast is one line high.
  const castRow = await page.getByRole("group", { name: "CAST skill priority" }).boundingBox();
  expect(castRow?.height).toBe(40);

  // Nothing stands below the three cards, so they run to the window's foot
  // together — and each scrolls itself, never the tab.
  const bottoms = async () => {
    const boxes = await Promise.all(
      [page.getByTestId("kit-rail"), page.getByTestId("plan-skill-priorities"), moves].map((l) =>
        l.boundingBox(),
      ),
    );
    return boxes.map((b) => Math.round((b?.y ?? 0) + (b?.height ?? 0)));
  };
  const level = async () => {
    const [rail, skillPriorities, card] = await bottoms();
    return rail === skillPriorities && skillPriorities === card && card > 1000 - 64 && card <= 1000;
  };
  await expect.poll(level).toBe(true);
  // The same card as the Battle page's, so the same way to turn its list.
  await expect(moves.getByRole("button", { name: "Newest turn at the top" })).toBeVisible();
  // The card is as wide as a row of its list, no wider.
  expect((await moves.boundingBox())?.width).toBe(350);

  // A window with no room beside the tree: the card never drops under it,
  // the turns become a sheet behind the bar's Turns button.
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(moves).toBeHidden();
  await page.getByRole("button", { name: "Turns", exact: true }).click();
  await expect(moves).toBeVisible();
});

test("the Steps card's toggle puts an IF's conditions side by side, and back", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(RAILS) } });
  // Room for two terms side by side: a term carries its switch and its bin,
  // and its compare chip says its word beside its sign.
  await page.setViewportSize({ width: 2200, height: 1000 });
  await openBoard(page);

  // The OR rail's two terms: one under the other, then side by side. (A
  // nested rail too wide for the line it shares takes a line of its own.)
  const terms = page.getByRole("group", { name: "Condition", exact: true });
  const tops = async () => {
    const a = await terms.nth(1).boundingBox();
    const b = await terms.nth(2).boundingBox();
    if (!a || !b) throw new Error("not laid out");
    return { sameLine: Math.abs(a.y - b.y) < 2, under: b.y >= a.y + a.height };
  };
  await expect.poll(tops).toEqual({ sameLine: false, under: true });
  const skillPriorityH =
    (await page.getByRole("group", { name: "IF skill priority" }).boundingBox())?.height ?? 0;

  await page.getByRole("button", { name: "Show conditions side by side" }).click();
  await expect.poll(tops).toEqual({ sameLine: true, under: false });
  // Across costs width, not height.
  const acrossH =
    (await page.getByRole("group", { name: "IF skill priority" }).boundingBox())?.height ?? 0;
  expect(acrossH).toBeLessThan(skillPriorityH);

  await page.getByRole("button", { name: "Show conditions one under another" }).click();
  await expect.poll(tops).toEqual({ sameLine: false, under: true });
});

test("a face dropped on a condition names it: as the subject, or as whose value it compares", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([RAILS[0]]),
      battle_state: SNAPSHOT,
      in_battle: true,
    },
  });
  await openBoard(page);
  const chimera = page.getByRole("button", { name: "Chimera" });
  await expect(chimera).toBeVisible();
  const first = page.getByRole("group", { name: "Condition", exact: true }).first();

  // On the VALUE: compare against that unit's own reading of the metric.
  await pointerDrag(page, chimera, first.getByRole("button", { name: "Value" }));
  await expect(first.getByRole("button", { name: "Value" })).toHaveCount(0);
  type Term = { subject: unknown; value: unknown };
  const term = async () => ((await savedNodes(page))[0].cond as { terms: Term[] }).terms[0];
  expect((await term()).value).toEqual({
    v: "ref",
    subject: { s: "enemy", pick: { p: "champ", type_id: 5000, name: "Chimera" } },
    metric: { m: "hpPct" },
  });

  // On the SUBJECT: the chip turns into that champion's face, named in words
  // for a screen reader and in the hover.
  await pointerDrag(page, chimera, first.getByRole("button", { name: /^Subject/ }));
  await expect(first.getByRole("button", { name: /^Subject/ })).toHaveAccessibleName(
    "Subject: enemy · Chimera",
  );
  expect((await term()).subject).toEqual({
    s: "enemy",
    pick: { p: "champ", type_id: 5000, name: "Chimera" },
  });
});

// ---- the corrections ----

test("a group with one term shows no AND / OR; the second term brings it, and moves nothing sideways", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc() } });
  // Wide enough that the tab's row does not scroll sideways: this measures
  // where a term STANDS, and a scrolled row would move it for another reason.
  await page.setViewportSize({ width: 1700, height: 1000 });
  await openBoard(page);
  await addIf(page);

  const skillPriority = page.getByRole("group", { name: "IF skill priority" });
  const pills = skillPriority.getByRole("button", { name: /^(AND|OR)$/ });
  const firstTerm = skillPriority.getByRole("group", { name: "Condition", exact: true }).first();
  await expect(firstTerm).toBeVisible();
  await expect(pills).toHaveCount(0);
  const before = await firstTerm.boundingBox();

  await addLine(page, skillPriority.getByRole("button", { name: "Add a line", exact: true }));
  await expect(skillPriority.getByRole("group", { name: "Condition", exact: true })).toHaveCount(2);
  await expect(pills).toHaveCount(1);
  const after = await firstTerm.boundingBox();
  // WHERE it stands — not how wide: the condition hugs its content now that
  // THEN stands beside it, so a rail that gains a head row may grow rightwards.
  expect(after!.x).toBe(before!.x);

  // Down to one again: the pill goes as it came.
  await rightClickPick(page, firstTerm, "Delete condition");
  await expect(pills).toHaveCount(0);
});

test("every nested group has a bin — the first one too, once it is the only term left", async ({
  page,
}) => {
  // AND[ OR[k2, k3] ]: the conditions beside the nested group are gone. The
  // rule that keeps a rail's LAST condition used to keep its last GROUP too,
  // so this one could never be taken out again.
  const tree = [
    {
      kind: "if",
      id: "i1",
      cond: {
        t: "group",
        id: "g1",
        op: "and",
        terms: [{ t: "group", id: "g2", op: "or", terms: [hpBelow("k2", 30), hpBelow("k3", 20)] }],
      },
      then: [cast("c1", SLASH)],
      else: [],
    },
  ];
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(tree) } });
  await openBoard(page);

  const nested = page.getByRole("group", { name: "nested condition group" });
  const bin = nested.getByRole("button", { name: "Delete group" });
  await page.getByRole("button", { name: "Show the row buttons" }).first().click();
  // Hidden at rest in a box it reserves, shown on the head row's hover.
  await expect(bin).toBeHidden();
  await nested.getByRole("button", { name: "OR", exact: true }).hover();
  await expect(bin).toBeVisible();
  await bin.click();

  // The group is gone with what it held, and the IF is left with NO
  // condition — which the rail says, with the way out of it.
  await expect(nested).toHaveCount(0);
  const cond = (await savedNodes(page))[0].cond as { terms: unknown[] };
  expect(cond.terms).toEqual([]);
  await expect(page.getByText("Click + to add a condition.")).toBeVisible();
});

test("every subject and every metric is an icon AND its words, and no two icons are alike", async ({
  page,
}) => {
  // Every option is PICKED once, some forty menus: three times the usual time.
  test.slow();
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc() } });
  await openBoard(page);
  await addIf(page);

  const subject = page.getByRole("button", { name: /^Subject:/ });
  const metric = page.getByRole("button", { name: /^Metric:/ });
  /** A chip's icon — its first svg; the chevron is its last — and its words. */
  const chipShows = async (chip: typeof subject) => ({
    icon: await chip
      .locator("svg")
      .first()
      .evaluate((el) => el.innerHTML),
    text: ((await chip.textContent()) ?? "").trim(),
  });

  const pal = palette(page);
  const whomRows = pal.getByRole("menu", { name: "On whom" }).getByRole("menuitem");
  // ---- whoms, in the palette: every row has its OWN icon, across a unit's
  // reading (HP %) and a side's (damage dealt)…
  const whomIcon = new Map<string, string>();
  for (const reading of [/^HP %$/, /^damage dealt/]) {
    await pickReading(page, reading, undefined, metric);
    await subject.click();
    const names = await whomRows.evaluateAll((els) =>
      els.map((r) => r.querySelector(".MuiTypography-root")?.textContent ?? ""),
    );
    const icons = await whomRows.evaluateAll((els) =>
      els.map((r) => r.querySelector("svg")?.innerHTML ?? ""),
    );
    await page.keyboard.press("Escape");
    // …and the chip wears the icon of the row that was picked, with its words.
    for (const [i, name] of names.entries()) {
      expect(icons[i], name).not.toBe("");
      whomIcon.set(name, icons[i]!);
      await subject.click();
      await whomRows.nth(i).click();
      await pal.getByRole("button", { name: "Change", exact: true }).click();
      const shows = await chipShows(subject);
      expect(shows.icon, name).toBe(icons[i]);
      expect(shows.text, name).not.toBe("");
    }
  }
  expect(new Set(whomIcon.values()).size).toBe(whomIcon.size);

  // ---- readings, in the palette: every family's rows, each its OWN icon.
  await metric.click();
  const families = pal.getByRole("menu", { name: "Kinds of check" }).getByRole("menuitem");
  const readings = pal.getByRole("menu", { name: "What to check" }).getByRole("menuitem");
  const rows: { family: number; index: number; name: string; icon: string }[] = [];
  for (let f = 0; f < (await families.count()); f++) {
    await families.nth(f).click();
    const icons = await readings.evaluateAll((els) =>
      els.map((r) => r.querySelector("svg")?.innerHTML ?? ""),
    );
    const names = await readings.allTextContents();
    icons.forEach((icon, index) => rows.push({ family: f, index, name: names[index]!, icon }));
  }
  expect(rows.every((r) => r.icon !== "")).toBe(true);
  expect(new Set(rows.map((r) => r.icon)).size).toBe(rows.length);
  await page.keyboard.press("Escape");
  // …and the chip wears the icon of the reading that was picked.
  for (const row of rows) {
    await metric.click();
    await families.nth(row.family).click();
    await readings.nth(row.index).click();
    await pal.getByRole("button", { name: "Change", exact: true }).click();
    const shows = await chipShows(metric);
    expect(shows.icon, row.name).toBe(row.icon);
    expect(shows.text, row.name).not.toBe("");
  }
});

test("a plan IF can ask about a whole side: my team · damage dealt", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc() } });
  await openBoard(page);
  await addIf(page);
  // The reading first: HP % has no team to read, damage dealt has.
  await pickReading(
    page,
    /^damage dealt/,
    undefined,
    page.getByRole("button", { name: /^Metric:/ }),
  );
  await pickWhom(page, "my team");
  await expect
    .poll(async () => {
      const cond = (await savedNodes(page))?.[0]?.cond as { terms: Record<string, unknown>[] };
      const [line] = cond?.terms ?? [];
      return line && { subject: line.subject, metric: line.metric };
    })
    .toEqual({ subject: { s: "team" }, metric: { m: "damageDealt" } });
});

test("a named champion's chip is their face and their name", async ({ page }) => {
  const tree = [
    {
      kind: "if",
      id: "i1",
      cond: {
        t: "group",
        id: "g1",
        op: "and",
        terms: [
          {
            ...hpBelow("k1", 50),
            subject: { s: "ally", pick: { p: "champ", type_id: SEER, name: "Seer" } },
          },
        ],
      },
      then: [cast("c1", SLASH)],
      else: [],
    },
  ];
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(tree) } });
  await openBoard(page);
  const subject = page.getByRole("button", { name: /^Subject:/ });
  await expect(subject).toHaveAccessibleName("Subject: ally · Seer");
  await expect(subject).toHaveText("Seer");
  // The picture is the face: the chip's only svg is its chevron.
  await expect(subject.locator("svg")).toHaveCount(1);
  await expect(subject.getByRole("img", { name: "Se" })).toBeVisible();
});

test("the Moves card's top is level with the Steps card's and the rail's, and it has no Try row", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc(RAILS), battle_state: SNAPSHOT, in_battle: true },
  });
  await page.setViewportSize({ width: 1600, height: 1000 });
  await openBoard(page);

  const moves = page.getByRole("group", { name: "Turns", exact: true });
  const skillPriorities = page.getByTestId("plan-skill-priorities");
  const rail = page.getByTestId("kit-rail");
  await expect(moves).toBeVisible();
  const tops = async () => ({
    moves: (await moves.boundingBox())!.y,
    steps: (await skillPriorities.boundingBox())!.y,
    rail: (await rail.boundingBox())!.y,
  });
  const live = await tops();
  expect(live.moves).toBe(live.steps);
  expect(live.rail).toBe(live.steps);
  // Beside the tree, not under it.
  expect((await moves.boundingBox())!.x).toBeGreaterThan((await skillPriorities.boundingBox())!.x);
  // …whatever the preview is on: nothing stands between the toolbar and them.
  for (let i = 0; i < 2; i++) {
    await previewTile(page).click();
    expect(await tops()).toEqual(live);
  }

  // Trying a move belongs to the Battle page.
  await expect(moves.getByText("Try", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Drop a skill and a target on the boxes.")).toHaveCount(0);
});

test("a condition dragged from one IF lands in another's", async ({ page }) => {
  const twoIfs = [
    {
      kind: "if",
      id: "i2",
      cond: { t: "group", id: "h1", op: "and", terms: [hpBelow("m1", 40), hpBelow("m2", 35)] },
      then: [cast("c2", SLASH)],
      else: [],
    },
    ...RAILS,
  ];
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(twoIfs) } });
  // Tall enough for both IFs: a drag that ends outside the window lands
  // nowhere.
  await page.setViewportSize({ width: 1600, height: 1400 });
  await openBoard(page);

  // k1 (the second IF's root rail) onto the first IF's pill: its first gap.
  const first = page.getByRole("group", { name: "IF skill priority" }).first();
  const second = page.getByRole("group", { name: "IF skill priority" }).nth(1);
  await pointerDrag(
    page,
    second.getByLabel("Drag condition").first(),
    first.getByRole("button", { name: "AND", exact: true }).first(),
  );
  await expect
    .poll(async () => {
      const nodes = await savedNodes(page);
      const ids = (n: Record<string, unknown>) =>
        (n.cond as { terms: { id: string }[] }).terms.map((x) => x.id).join();
      return nodes ? `${ids(nodes[0])} | ${ids(nodes[1])}` : "";
    })
    .toBe("k1,m1,m2 | g2,g3,k5");
});

test("an IF's truth is its dot alone: the word is the dot's name and waits in its hover", async ({
  page,
}) => {
  // Kael stands at 30 %: the IF is false, and the TURN step under it fires.
  const tree = [
    {
      kind: "if",
      id: "i1",
      cond: { t: "group", id: "g1", op: "and", terms: [hpBelow("k1", 10)] },
      then: [cast("c1", SLASH)],
      else: [],
    },
    { kind: "auto", id: "a1" },
  ];
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc(tree), battle_state: SNAPSHOT, in_battle: true },
  });
  await openBoard(page);

  // The dot is the IF's mark on the spine, level with its head.
  const dot = page
    .locator("[data-fall]")
    .filter({ has: page.locator('[data-skill-priority="i1"]') })
    .getByLabel("false")
    .first();
  await expect(dot).toBeVisible();
  // The colour says it: no word beside the dot…
  await expect(
    page.getByRole("group", { name: "IF skill priority" }).getByText("false"),
  ).toHaveCount(0);
  // …it waits in the hover, over what the condition compared.
  await dot.hover();
  const tip = page.getByRole("tooltip");
  await expect(tip.getByText("false", { exact: true })).toBeVisible();
  await expect(tip.getByText(/30 vs 10 → false/)).toBeVisible();
  await page.mouse.move(0, 0);
  // TURN is what fires: lit among the other steps.
  await wouldPlay(
    page,
    "Add let the game play this turn",
    "On this turn the game's auto plays Kael",
  );
});

test("an IF's THEN stands beside its condition where there is room, and below where there is not", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc() } });
  await page.setViewportSize({ width: 1700, height: 1000 });
  await openBoard(page);
  await addIf(page);

  const skillPriority = page.getByRole("group", { name: "IF skill priority" });
  const term = skillPriority.getByRole("group", { name: "Condition", exact: true }).first();
  const then = skillPriority.getByText("THEN", { exact: true });
  const wide = { term: await term.boundingBox(), then: await then.boundingBox() };
  expect(wide.then!.x).toBeGreaterThan(wide.term!.x + wide.term!.width);
  await page.screenshot({ path: "test-results/if-side-by-side.png" });

  await page.setViewportSize({ width: 700, height: 1000 });
  // The board re-lays out after the resize: wait for THEN to drop below,
  // reading both boxes fresh each time.
  await expect
    .poll(async () => {
      const [tb, hb] = [await term.boundingBox(), await then.boundingBox()];
      return hb!.y - (tb!.y + tb!.height - 1);
    })
    .toBeGreaterThan(0);
});

test("a locked team's board picks nothing up", async ({ page }) => {
  const twoIfs = [
    {
      kind: "if",
      id: "i2",
      cond: { t: "group", id: "h1", op: "and", terms: [hpBelow("m1", 40), hpBelow("m2", 35)] },
      then: [cast("c2", SLASH)],
      else: [],
    },
    ...RAILS,
  ];
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(twoIfs, { locked: true }) } });
  await page.setViewportSize({ width: 1600, height: 1400 });
  await openBoard(page);

  // The same drag that moves a condition on an unlocked team (above).
  const first = page.getByRole("group", { name: "IF skill priority" }).first();
  const second = page.getByRole("group", { name: "IF skill priority" }).nth(1);
  await pointerDrag(
    page,
    second.getByLabel("Drag condition").first(),
    first.getByRole("button", { name: "AND", exact: true }).first(),
  );
  await page.waitForTimeout(300);
  expect(await savedNodes(page)).toBeFalsy();
});

test("a locked team's board opens no editor at all", async ({ page }) => {
  // User reports ("I can not set debuffs < 10, idk why") and
  // a later one: a chip opened and took the pick, and the lock dropped it on
  // the way to the store — the edit looked made and was lost. Nothing that
  // cannot save may open: the chip is dead, the step's menu verbs are dead
  // with the reason, and only what READS (Copy) stays live.
  const skillPriority = {
    ...cast("c1", SLASH),
    lines: [
      { t: "when", id: "w1", cond: { t: "group", id: "g1", op: "and", terms: [hpLine("h1")] } },
    ],
  };
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([skillPriority, { kind: "auto", id: "a1" }], { locked: true }),
    },
  });
  await openBoard(page);
  await expect(page.getByRole("button", { name: "Comparison" })).toBeDisabled();

  await page.getByRole("group", { name: "CAST skill priority" }).first().click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: /^Delete/ })).toBeDisabled();
  await expect(page.getByRole("menuitem", { name: /^Cut/ })).toBeDisabled();
  await expect(page.getByRole("menuitem", { name: /^Copy/ })).toBeEnabled();
  await page.keyboard.press("Escape");

  // The keys that edit do nothing either.
  await page.getByRole("group", { name: "CAST skill priority" }).first().focus();
  await page.keyboard.press("Delete");
  await page.waitForTimeout(300);
  expect(await savedNodes(page)).toBeFalsy();
});

// ---- the seed: a board that starts from the place, not from nothing ----

/** What the empty board's button writes, read back off the save. */
async function seed(page: Parameters<typeof readInvokeLog>[0]) {
  await page.getByRole("button", { name: "Write a first plan" }).click();
  return savedNodes(page);
}

test("the seed cuts a plan into the place's phases, casting the big skills", async ({ page }) => {
  // An empty board is a lot of typing before it says
  // anything. The seed writes the shape — phases, and the big skills in each
  // — and the user edits from there.
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      hero_kit: byArg("typeId", { [KAEL]: KIT, [SEER]: KIT }),
      store_get: doc([], { battle: { place: { t: "stage", stageId: 7 } } }),
    },
  });
  await openBoard(page);

  const nodes = await seed(page);
  // Three rounds, then the TURN step that plays every turn no phase claimed.
  expect(nodes.map((n) => n.kind)).toEqual(["if", "if", "if", "auto"]);
  const round = (n: Record<string, unknown>) => {
    const cond = (n.cond as { terms: { value: { n: number } }[] }).terms[0];
    return cond.value.n;
  };
  expect(nodes.slice(0, 3).map(round)).toEqual([1, 2, 3]);

  // A phase casts each member's big skills, biggest first (the kit here runs
  // A1 Slash, A2 Mend, A3 Rise, A4 Cover) and never an A1: the trailing TURN
  // step is what plays those.
  const then = nodes[0].then as Record<string, unknown>[];
  expect(then.map((c) => c.skill)).toEqual([GUARD, REVIVE, HEAL, GUARD, REVIVE, HEAL]);
  expect(then.every((c) => c.kind === "cast")).toBe(true);
  expect(then.some((c) => c.skill === SLASH)).toBe(false);
});

test("a Mythical's metamorph is cast last of its body, whatever its number", async ({ page }) => {
  // She does not transform on her own — the skill must
  // be CAST — but casting it first would spend the opener's turn on it. It is
  // found by what it does, not by its slot: most are A4, some are not.
  const MORPH = 10013; // Rise's id, re-cast here as the A3 metamorph
  // Her second body, past the metamorph offset — a kit of its own, numbering
  // A1… from the start again.
  const ALT_1 = 810011;
  const ALT_2 = 810012;
  const ALT_3 = 810013;
  const mythKit = [
    { typeId: SLASH, name: "Slash", cooldown: 0, form: 1, side: "enemy" },
    { typeId: HEAL, name: "Mend", cooldown: 0, form: 1, side: "ally" },
    { typeId: MORPH, name: "Change", cooldown: 0, form: 1, side: "selfcast", metamorph: true },
    { typeId: ALT_1, name: "Alt hit", cooldown: 0, form: 2, side: "enemy" },
    { typeId: ALT_2, name: "Alt slam", cooldown: 0, form: 2, side: "enemy" },
    { typeId: ALT_3, name: "Alt storm", cooldown: 0, form: 2, side: "enemy" },
  ];
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      hero_kit: byArg("typeId", { [KAEL]: mythKit, [SEER]: [] }),
      store_get: doc([], {
        order: [KAEL_ID],
        battle: { place: { t: "arena", max_team_power: null } },
      }),
    },
  });
  await openBoard(page);

  const nodes = await seed(page);
  const casts = nodes.filter((n) => n.kind === "cast").map((n) => n.skill);
  // A2 first (the only big skill of body one), THEN the metamorph, and only
  // then the second body — never the metamorph before her opener. Each body
  // numbers from A1, and each body's A1 is left to the game the same way.
  expect(casts).toEqual([HEAL, MORPH, ALT_3, ALT_2]);
});

test("a one-round place gets no branch at all", async ({ page }) => {
  // Hydra runs one round, so there is nothing to cut: the casts stand at the
  // top level and the board reads as a plain priority list.
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      hero_kit: byArg("typeId", { [KAEL]: KIT, [SEER]: KIT }),
      store_get: doc([], {
        battle: { place: { t: "clanBoss", boss: "hydra", difficulty: "Normal", stageId: 1 } },
      }),
    },
  });
  await openBoard(page);

  const nodes = await seed(page);
  expect(nodes.some((n) => n.kind === "if")).toBe(false);
  expect(nodes.at(-1)?.kind).toBe("auto");
});

test("a plan that already holds steps is never offered the button", async ({ page }) => {
  // The way in stands where the emptiness is. A board with steps on it keeps
  // them: the seed reaches a full plan only through the agent tool, which
  // asks first.
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      hero_kit: byArg("typeId", { [KAEL]: KIT, [SEER]: KIT }),
      store_get: doc([cast("n1", SLASH)], { battle: { place: { t: "stage", stageId: 7 } } }),
    },
  });
  await openBoard(page);
  await expect(page.getByRole("button", { name: "Write a first plan" })).toHaveCount(0);
});

test("with no kits to read, the seed is not offered rather than offered empty", async ({
  page,
}) => {
  // A chip that could only write a wrong plan — or none — is not there, rather
  // than there and dead. (A team that fights NOWHERE cannot reach this at all:
  // it has no Battle plan face.)
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      hero_kit: byArg("typeId", { [KAEL]: [], [SEER]: [] }),
      store_get: doc([], { battle: { place: { t: "stage", stageId: 7 } } }),
    },
  });
  await openBoard(page);
  await expect(page.getByRole("button", { name: "Write a first plan" })).toHaveCount(0);
  // The caption naming the other two ways stays, so the board is never mute.
  await expect(page.getByText("Drop a skill priority here.")).toBeVisible();
});

// ---- a step's own lines, named conditions, ELSE IF ----

/** A condition line on self's HP % — true or false does not matter here. */
function hpLine(id: string) {
  return {
    t: "cond",
    id,
    subject: { s: "self" },
    metric: { m: "hpPct" },
    cmp: "lt",
    value: { v: "lit", n: 50 },
  };
}

/** The team's battle half, as the backend last received it. */
async function savedBattle(page: Parameters<typeof readInvokeLog>[0]) {
  const calls = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  const teams = calls.at(-1)?.args?.teams as {
    teams: Record<string, { battle: Record<string, unknown> }>;
  };
  return teams?.teams.t1.battle as {
    plan: Record<string, unknown>[];
    named: { id: string; name: string; cond: { terms: unknown[] } }[];
  };
}

test("an IF around one step moves onto it as its IF line, and wraps back", async ({ page }) => {
  const cond = { t: "group", id: "g1", op: "and", terms: [hpLine("h1")] };
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([
        { kind: "if", id: "i1", cond, then: [cast("c1", SLASH)], else: [] },
        { kind: "auto", id: "a1" },
      ]),
    },
  });
  await openBoard(page);

  await page
    .getByRole("group", { name: "IF skill priority" })
    .getByText("IF", { exact: true })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: /Move onto its skill priority/ }).click();
  await expect.poll(async () => (await savedNodes(page))[0].kind).toBe("cast");
  const moved = (await savedNodes(page))[0] as { lines: { t: string; cond: { id: string } }[] };
  expect(moved.lines).toHaveLength(1);
  expect(moved.lines[0]).toMatchObject({ t: "when", cond: { id: "g1" } });
  await expect(page.getByRole("group", { name: "Condition of this skill priority" })).toBeVisible();

  // Wrap in IF undoes it: the IF line becomes the IF's condition again.
  // From the IF LINE's menu: the line is what becomes the IF.
  await page
    .getByRole("group", { name: "Condition of this skill priority" })
    .getByText("IF", { exact: true })
    .first()
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: /Wrap in IF/ }).click();
  await expect.poll(async () => (await savedNodes(page))[0].kind).toBe("if");
  const wrapped = (await savedNodes(page))[0] as {
    cond: { id: string };
    then: { lines?: unknown }[];
  };
  expect(wrapped.cond.id).toBe("g1");
  expect(wrapped.then[0].lines).toBeUndefined();
});

test("a box that arrives around lines already on screen only lights: Move onto its step and Wrap in IF", async ({
  page,
}) => {
  const cond = { t: "group", id: "g1", op: "and", terms: [hpLine("h1")] };
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([{ kind: "if", id: "i1", cond, then: [cast("c1", SLASH)], else: [] }]),
    },
  });
  await openBoard(page);
  await watchArrivals(page);

  await page
    .getByRole("group", { name: "IF skill priority" })
    .getByText("IF", { exact: true })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: /Move onto its skill priority/ }).click();
  const line = page.getByRole("group", { name: "Condition of this skill priority" });
  await expect(line).toBeVisible();
  expect(await arriving(page)).toEqual([
    { id: await line.getAttribute("data-arrive"), opens: false },
  ]);
  await playOut(page);

  // Growing either from nothing would make what was already on screen
  // vanish and come back: the line keeps the IF's own condition, the IF the
  // step. Each lights where it stands.
  // From the IF LINE's menu: the line is what becomes the IF.
  await page
    .getByRole("group", { name: "Condition of this skill priority" })
    .getByText("IF", { exact: true })
    .first()
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: /Wrap in IF/ }).click();
  await expect.poll(async () => (await savedNodes(page))[0].kind).toBe("if");
  const ifId = (await savedNodes(page))[0].id;
  expect(await arriving(page)).toEqual([{ id: ifId, opens: false }]);
});

test("a step takes an IN … IF line; an IF with no line on says never, and keeps its lines", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([cast("c1", SLASH), { kind: "auto", id: "a1" }]) },
  });
  await openBoard(page);

  await page.getByRole("group", { name: "CAST skill priority" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Add IN … IF/ }).click();
  type Line = { t: string; only: { terms: { off?: true }[] } };
  const line = async () => ((await savedNodes(page))[0].lines as Line[] | undefined)?.[0];
  await expect.poll(async () => (await line())?.t).toBe("in");
  const skillPriorityLine = page.getByRole("group", { name: "Condition of this skill priority" });
  const rails = skillPriorityLine.getByRole("group", { name: "Condition", exact: true });
  const never = skillPriorityLine.getByText("Never", { exact: true });

  // Fresh, both halves are empty (no seeded line):
  // the IF under IN holds nothing, so never in that phase, and it says so.
  await expect(rails).toHaveCount(0);
  await expect(never).toBeVisible();

  // Given a line each, it has nothing to say.
  const adds = skillPriorityLine.getByRole("button", { name: "Add a line", exact: true });
  await addLine(page, adds.nth(0));
  await addLine(page, adds.nth(1));
  await expect(rails).toHaveCount(2);
  await expect(never).toHaveCount(0);

  // Its lines switched off: never in the phase, it says so, and the line stays.
  await rightClickPick(page, rails.nth(1), "Turn this condition off");
  await expect.poll(async () => (await line())?.only.terms[0].off).toBe(true);
  await expect(never).toBeVisible();

  // Empty says the same.
  await rightClickPick(page, rails.nth(1), "Delete condition");
  await expect.poll(async () => (await line())?.only.terms.length).toBe(0);
  await expect(never).toBeVisible();
});

test("the manual's examples are read by the plan itself, and trying them saves nothing", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([cast("c1", SLASH), { kind: "auto", id: "a1" }]) },
  });
  await openBoard(page);

  await page.getByRole("button", { name: "How the skill priorities work" }).click();
  const manual = page.getByRole("dialog", { name: "How the skill priorities work" });
  const result = manual.getByTestId("manual-result");

  // Every tab's paragraphs name their controls: no placeholder left unfilled.
  for (const tab of ["Skill priorities", "IF", "IF on a cast", "Target", "Battle goal"]) {
    await manual.getByRole("tab", { name: tab, exact: true }).click();
    await expect(manual).not.toContainText("{");
  }
  await manual.getByRole("tab", { name: "Skill priorities", exact: true }).click();

  // The examples are read by the plan itself: another board, another step.
  await expect(result.first()).toHaveText("Skill priority 1 fires.");
  await manual.getByRole("button", { name: "Skill on cooldown", exact: true }).click();
  await expect(result.first()).toHaveText("Skill priority 2 fires.");

  // A step held back by its own IF says which, with the condition's values.
  await manual.getByRole("tab", { name: "IF on a cast" }).click();
  await manual.getByLabel("skipped · its IF is false").first().hover();
  await expect(page.getByRole("tooltip")).toContainText("Skipped · Its IF is false");
  await expect(page.getByRole("tooltip")).toContainText("HP %");

  // An IF whose lane has nothing to fire hands on below it.
  await manual.getByRole("tab", { name: "IF", exact: true }).click();
  await manual.getByRole("button", { name: "HP 30% and skill on cooldown" }).click();
  await expect(result.first()).toHaveText("Skill priority 4 fires.");

  // The goal's lane, read on the result screen.
  await manual.getByRole("tab", { name: "Battle goal" }).click();
  await manual.getByRole("button", { name: "Lost", exact: true }).click();
  await expect(result.nth(-2)).toHaveText("Goal rule 1 is true. The app plays the battle again.");
  // The last example keeps a big result and retries the rest: Otherwise answers.
  await expect(result.last()).toHaveText(
    "No goal rule is true. The otherwise answer plays the battle again.",
  );
  await manual.getByRole("button", { name: "Damage dealt 800", exact: true }).click();
  await expect(result.last()).toHaveText(
    "Goal rule 1 is true. The result stays on screen. The app keeps the key and stops playing.",
  );
  await manual.getByRole("button", { name: "Close" }).click();
  await expect(manual).toHaveCount(0);
  expect(await savedNodes(page)).toBeUndefined();
});

test("Add IF and Add IN … IF explain themselves in their hover", async ({ page }) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([cast("c1", SLASH), { kind: "auto", id: "a1" }]) },
  });
  await openBoard(page);

  await page.getByRole("group", { name: "CAST skill priority" }).click({ button: "right" });
  // The menu is still growing in when the pointer first lands, and a hover
  // that starts mid-transition may never open its card: re-hover until it does.
  const hoverShows = async (item: RegExp, text: string) =>
    expect(async () => {
      await page.mouse.move(0, 0);
      await page.getByRole("menuitem", { name: item }).hover();
      await expect(page.getByText(text, { exact: false })).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 15000 });
  await hoverShows(/Add IF/, "A skill priority with no line fires whenever it can.");
  await hoverShows(/Add IN … IF/, "Fires while A and C are both true.");
});

test("the rail's IF and IN tiles dropped ON a step become its own lines", async ({ page }) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([cast("c1", SLASH), { kind: "auto", id: "a1" }]) },
  });
  await openBoard(page);
  const skillPriority = page.getByRole("group", { name: "CAST skill priority" });
  type Line = { t: string };
  const lines = async () => ((await savedNodes(page))?.[0].lines as Line[] | undefined) ?? [];

  // The IF tile: between steps it is a block; ON a step, that step's IF.
  await pointerDrag(page, page.getByRole("button", { name: "Add condition" }), skillPriority);
  await expect.poll(async () => (await lines()).map((l) => l.t)).toEqual(["when"]);
  expect((await savedNodes(page))!.map((n) => n.kind)).toEqual(["cast", "auto"]);

  // The IN tile lands only on a step, as its IN … IF.
  await pointerDrag(page, page.getByRole("button", { name: "IN … IF" }), skillPriority);
  await expect.poll(async () => (await lines()).map((l) => l.t)).toEqual(["when", "in"]);
});

test("an IF block dropped on its one step moves its condition onto it", async ({ page }) => {
  const cond = { t: "group", id: "g1", op: "and", terms: [hpLine("h1")] };
  const wrapped = { kind: "if", id: "i1", cond, then: [cast("c1", SLASH)], else: [] };
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([wrapped, { kind: "auto", id: "a1" }]) },
  });
  await openBoard(page);

  await pointerDrag(
    page,
    page.getByLabel("Drag IF skill priority").first(),
    page.getByRole("group", { name: "CAST skill priority" }),
  );
  await expect
    .poll(async () => (await savedNodes(page))?.map((n) => n.kind))
    .toEqual(["cast", "auto"]);
  const [skillPriority] = (await savedNodes(page))!;
  const line = (skillPriority.lines as { t: string; cond: { id: string } }[])[0];
  expect(line.t).toBe("when");
  expect(line.cond.id).toBe("g1");
});

test("a group given a name becomes one line, and deleting the name writes it back", async ({
  page,
}) => {
  const inner = { t: "group", id: "g2", op: "or", terms: [hpLine("h2"), hpLine("h3")] };
  const cond = { t: "group", id: "g1", op: "and", terms: [hpLine("h1"), inner] };
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([{ kind: "if", id: "i1", cond, then: [cast("c1", SLASH)], else: [] }]),
    },
  });
  await openBoard(page);

  // A right-click on its head opens the group's own menu (one in its middle is a line's).
  const nameIt = async () => {
    await page
      .getByRole("group", { name: "nested condition group" })
      .getByLabel("Drag group")
      .click({ button: "right" });
    await page.getByRole("menuitem", { name: /Name this group/ }).click();
  };
  const dialog = page.getByRole("dialog").filter({ hasText: "Named condition" });

  // A new one is not made until Save: opening the dialog writes nothing,
  // and Cancel leaves the group where it was.
  await nameIt();
  await expect(dialog.getByRole("button", { name: "Delete", exact: true })).toHaveCount(0);
  expect(await savedNodes(page)).toBeUndefined();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await savedNodes(page)).toBeUndefined();
  await expect(page.getByTestId("named-tile")).toHaveCount(0);

  await nameIt();
  await dialog.getByLabel("Name", { exact: true }).fill("Protected");
  await dialog.getByLabel("Name", { exact: true }).press("Enter");
  await dialog.getByRole("button", { name: "Save" }).click();

  await expect.poll(async () => (await savedBattle(page)).named?.[0]?.name).toBe("Protected");
  const named = (await savedBattle(page)).named[0];
  const line = ((await savedNodes(page))[0].cond as { terms: { t: string; ref?: string }[] })
    .terms[1];
  expect(line).toMatchObject({ t: "ref", ref: named.id });
  await expect(page.getByTestId("named-tile")).toContainText("Protected");

  // Deleting it asks, and its line is written out where it stood.
  await page.getByTestId("named-tile").click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await acceptConfirm(page, "Delete");
  await expect.poll(async () => (await savedBattle(page)).named.length).toBe(0);
  const back = ((await savedNodes(page))[0].cond as { terms: { t: string; op?: string }[] })
    .terms[1];
  expect(back).toMatchObject({ t: "group", op: "or" });
});

test("an ELSE that is one IF reads as an ELSE IF arm, and else if adds one", async ({ page }) => {
  const ifNode = (id: string, then: unknown[], otherwise: unknown[]) => ({
    kind: "if",
    id,
    cond: { t: "group", id: `${id}g`, op: "and", terms: [hpLine(`${id}h`)] },
    then,
    else: otherwise,
  });
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([ifNode("i1", [cast("c1", SLASH)], [ifNode("i2", [cast("c2", HEAL)], [])])]),
    },
  });
  await openBoard(page);

  await expect(page.getByText("ELSE IF", { exact: true })).toBeVisible();
  // Its ELSE lane is not drawn: the arm stands in the block's own frame.
  await expect(page.getByText("ELSE", { exact: true })).toHaveCount(0);
  // The arm's own ELSE is empty: it offers both ways on.
  await page.getByRole("button", { name: "Else if", exact: true }).click();
  await expect
    .poll(async () => {
      const top = (await savedNodes(page))[0] as { else: { else: { kind: string }[] }[] };
      return top.else[0].else[0]?.kind;
    })
    .toBe("if");
});

test("else opens an empty ELSE with no step; its bin takes it away", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc() } });
  await openBoard(page);
  await page.getByRole("button", { name: "Add condition" }).click();
  await page.getByRole("button", { name: "Else", exact: true }).click();

  const skillPriority = page.getByRole("group", { name: "IF skill priority" });
  await expect(skillPriority.getByText("ELSE", { exact: true })).toBeVisible();
  await expect
    .poll(async () => (await savedNodes(page))[0])
    .toMatchObject({ else: [], elseOpen: true });
  await expect(skillPriority.getByText("Drag a skill or a skill priority here.")).toHaveCount(2);

  await skillPriority.getByText("ELSE", { exact: true }).hover();
  await skillPriority.getByRole("button", { name: "Remove this ELSE" }).click();
  await expect(skillPriority.getByText("ELSE", { exact: true })).toHaveCount(0);
  await expect.poll(async () => "elseOpen" in (await savedNodes(page))[0]).toBe(false);
});

test("Make the ELSE an ELSE IF puts the ELSE's steps under a new IF", async ({ page }) => {
  const top = {
    kind: "if",
    id: "i1",
    cond: { t: "group", id: "i1g", op: "and", terms: [hpLine("i1h")] },
    then: [cast("c1", SLASH)],
    else: [cast("c2", HEAL)],
  };
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([top]) } });
  await openBoard(page);
  await page.getByRole("group", { name: "IF skill priority" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Make the ELSE an ELSE IF/ }).click();
  await expect
    .poll(async () => {
      const n = (await savedNodes(page))[0] as {
        else: { kind: string; then: { id: string }[] }[];
      };
      return [n.else.length, n.else[0]?.kind, n.else[0]?.then[0]?.id];
    })
    .toEqual([1, "if", "c2"]);
});

/** A CAST with one IF line — HP below 50 — for the line's own verbs. */
function castWithIf(id: string, skill: number) {
  return {
    ...cast(id, skill),
    lines: [
      {
        t: "when",
        id: `${id}w`,
        cond: { t: "group", id: `${id}g`, op: "and", terms: [hpLine(`${id}h`)] },
      },
    ],
  };
}

test("a step's line carries a note on its rule, and the note goes with it into an IF and back", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([castWithIf("c1", SLASH), { kind: "auto", id: "a1" }]) },
  });
  await openBoard(page);
  type Noted = { kind: string; note?: string; lines?: { note?: string }[] };
  const first = async () => (await savedNodes(page))[0] as Noted;

  const line = page.getByRole("group", { name: "Condition of this skill priority" });
  const tall = (await line.boundingBox())!.height;
  await line.getByText("IF", { exact: true }).hover();
  const note = line.getByRole("textbox", { name: "Note on this line" });
  await note.fill("heal once she drops");
  await note.press("Enter");
  await expect.poll(async () => (await first()).lines?.[0].note).toBe("heal once she drops");
  // The note stands IN the rule: the line is no taller for it.
  expect((await line.boundingBox())!.height).toBe(tall);

  // Wrap in IF: the line's note becomes the IF's.
  // From the IF LINE's menu: the line is what becomes the IF.
  await page
    .getByRole("group", { name: "Condition of this skill priority" })
    .getByText("IF", { exact: true })
    .first()
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: /Wrap in IF/ }).click();
  await expect.poll(async () => (await first()).kind).toBe("if");
  expect((await first()).note).toBe("heal once she drops");

  // Move onto its step: the IF's note becomes the line's again.
  await page
    .getByRole("group", { name: "IF skill priority" })
    .getByText("IF", { exact: true })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: /Move onto its skill priority/ }).click();
  await expect.poll(async () => (await first()).kind).toBe("cast");
  expect((await first()).lines?.[0].note).toBe("heal once she drops");
});

test("a line's menu duplicates it, and a copied line pastes onto another step with fresh ids", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([castWithIf("c1", SLASH), cast("c2", HEAL), { kind: "auto", id: "a1" }]),
    },
  });
  await openBoard(page);
  type Line = { id: string; cond: { id: string; terms: { id: string }[] } };
  const linesOf = async (i: number) =>
    ((await savedNodes(page))[i] as { lines?: Line[] }).lines ?? [];

  // Its ⋯ → Duplicate.
  const line = page.getByRole("group", { name: "Condition of this skill priority" });
  await line.getByText("IF", { exact: true }).hover();
  // The line's own ⋯ ends its row; its condition's stands inside it.
  await line.getByRole("button", { name: "More" }).last().click();
  await menuRow(page, "Duplicate").click();
  await expect.poll(async () => (await linesOf(0)).length).toBe(2);
  const [a, b] = await linesOf(0);
  expect(b.id).not.toBe(a.id);
  expect(b.cond.id).not.toBe(a.cond.id);
  expect(b.cond.terms[0].id).not.toBe(a.cond.terms[0].id);

  // Copy it; the other step's menu offers it by kind, and it lands fresh.
  await line.first().getByText("IF", { exact: true }).click({ button: "right" });
  await menuRow(page, "Copy").click();
  await page.getByRole("group", { name: "CAST skill priority" }).nth(1).click({ button: "right" });
  await page.getByRole("menuitem", { name: /Paste the IF line/ }).click();
  await expect.poll(async () => (await linesOf(1)).length).toBe(1);
  const [pasted] = await linesOf(1);
  expect(pasted.id).not.toBe(a.id);
  expect(pasted.cond.terms[0].id).not.toBe(a.cond.terms[0].id);
});

test("a ⋯ opens the menu a right-click opens, and Shift+F10 opens it from the keyboard", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([castWithIf("c1", SLASH), { kind: "auto", id: "a1" }]) },
  });
  await openBoard(page);

  const skillPriority = page.getByRole("group", { name: "CAST skill priority" });
  await skillPriority.hover();
  const more = skillPriority.getByRole("button", { name: "More" });
  await more.click();
  await expect(page.getByRole("menuitem", { name: /Add IF/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem", { name: /Add IF/ })).toHaveCount(0);
  // The closed menu hands focus back to its ⋯. Under load that landed AFTER
  // the focus() below, so Shift+F10 reached the button and not the row.
  await expect(more).toBeFocused();

  await skillPriority.focus();
  await expect(skillPriority).toBeFocused();
  await page.keyboard.press("Shift+F10");
  // The keyboard lands on the first row, whose hover card opens: the row
  // keeps its own name under it.
  await expect(page.getByRole("tooltip")).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /Add IF/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menuitem", { name: /Add IF/ })).toHaveCount(0);

  // A condition has its own ⋯; the Menu key opens the same menu.
  const term = page.getByRole("group", { name: "Condition", exact: true });
  await term.hover();
  await term.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("menuitem", { name: /Move up/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await term.focus();
  await page.keyboard.press("ContextMenu");
  await expect(page.getByRole("menuitem", { name: /Move up/ })).toBeVisible();
});

test("the shown turn falls down the steps: each passed one says why, the one that fires says so", async ({
  page,
}) => {
  const seerCast = {
    kind: "cast",
    id: "s1",
    champ: { type_id: SEER, name: "Seer" },
    skill: 20011,
    target: { t: "gameDefault" },
  };
  // Kael acts at 30 % HP: his IF "HP above 50" is false, so the fall passes
  // that step and stops at Slash; the A1 below is never reached.
  const above50 = { ...hpLine("h1"), cmp: "gt" };
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([
        {
          ...cast("c1", HEAL),
          lines: [
            { t: "when", id: "w1", cond: { t: "group", id: "g1", op: "and", terms: [above50] } },
          ],
        },
        seerCast,
        cast("c2", SLASH),
        { kind: "a1", id: "a9", target: { t: "gameDefault" } },
      ]),
      battle_state: TURNS,
      in_battle: true,
    },
  });
  await openBoard(page);
  const run = (id: string) =>
    page.locator("[data-fall]").filter({ has: page.locator(`[data-skill-priority="${id}"]`) });

  await expect(run("c1")).toHaveAttribute("data-fall", "passed");
  await expect(run("c1")).toContainText("Its IF is false");
  // Where it stops, the mark says "fires" (in its hover), not the row.
  await expect(run("c2")).toHaveAttribute("data-fall", "stopped");
  await expect(run("c2").getByLabel("fires")).toBeVisible();
  await expect(run("c2").getByText("Fires", { exact: true })).toHaveCount(0);
  await expect(run("a9")).toHaveAttribute("data-fall", "none");

  // Seer's step is not Kael's turn: the fall passes it, but it stands —
  // only the rail's press folds.
  await expect(run("s1")).toHaveAttribute("data-fall", "passed");
  await expect(page.getByTestId("plan-fold")).toHaveCount(0);
});

test("with no turn shown, nothing folds and the spine is dark", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([
        cast("c1", SLASH),
        {
          kind: "cast",
          id: "s1",
          champ: { type_id: SEER, name: "Seer" },
          skill: 20011,
          target: { t: "gameDefault" },
        },
      ]),
    },
  });
  await openBoard(page);
  await expect(page.locator('[data-skill-priority="s1"]')).toBeVisible();
  await expect(page.getByTestId("plan-fold")).toHaveCount(0);
  await expect(page.locator('[data-fall="passed"], [data-fall="stopped"]')).toHaveCount(0);
});

test("a condition of one line draws its rail as AND, whatever its stored operator", async ({
  page,
}) => {
  const one = { t: "group", id: "g1", op: "or", terms: [hpLine("h1")] };
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      store_get: doc([{ kind: "if", id: "i1", cond: one, then: [cast("c1", SLASH)], else: [] }]),
    },
  });
  await openBoard(page);
  // The rail is the term's parent: one line binds with nothing, so no dashes.
  const rail = page.getByRole("group", { name: "Condition", exact: true }).locator("..");
  await expect(rail).toHaveCSS("border-left-style", "solid");
});

test("a named ally list's face opens its menu: change, move, take out", async ({ page }) => {
  // The rows are MenuItems in the chip's Popover: without a MenuList around
  // them MUI threw and the app went black.
  const target = { t: "allyChamp", order: [{ type_id: KAEL, name: "Kael" }] };
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([cast("c1", SLASH, target)]) } });
  await openBoard(page);
  await page.getByRole("button", { name: "Kael" }).last().click();
  await expect(page.getByRole("menuitem", { name: "Move earlier" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Remove from the order" }).click();
  await expect
    .poll(async () => (await savedNodes(page))?.[0]?.target)
    .toEqual({ t: "allyChamp", order: [] });
});

test("a named target with nobody named yet says to pick a champion", async ({ page }) => {
  const target = { t: "allyChamp", order: [] };
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([cast("c1", SLASH, target)]) } });
  await openBoard(page);
  await expect(page.getByRole("button", { name: "Target", exact: true })).toHaveText(
    "named ally, in this order",
  );
  await expect(page.getByRole("button", { name: "Add a champion" })).toHaveText("pick a champion");
});

// Nobody to list — no board, no place with a stage — and the "+" opens the
// champion dialog at once, never a popover holding only "Any champion…".
test("a named enemy with nobody to list opens the champion dialog at once", async ({ page }) => {
  const target = { t: "champ", order: [] };
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([cast("c1", SLASH, target)]) } });
  await openBoard(page);
  await page.getByRole("button", { name: "Add a champion" }).click();
  await expect(page.getByRole("dialog").getByPlaceholder("Search name…")).toBeVisible();
});

// ---- the drop-to-delete bar, Ctrl-copy, the place check, target tiles ----

/** A target's own line: "the unit weighed · HP % < 50". */
const IT_LOW = {
  t: "cond",
  id: "w1",
  subject: { s: "it" },
  metric: { m: "hpPct" },
  cmp: "lt",
  value: { v: "lit", n: 50 },
};

test("a step or a condition dragged onto the bar goes", async ({ page }) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([...RAILS, { kind: "auto", id: "a1" }]) },
  });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await openBoard(page);
  // There only while something it can take is in flight.
  const bin = page.getByTestId("drop-bin");
  await expect(bin).toHaveCount(0);

  await pointerDrag(page, page.getByLabel("Drag condition").first(), bin);
  await expect.poll(() => savedRails(page)).toBe("and[g2:or[k2,k3],g3:and[k4],k5]");

  await pointerDrag(page, page.getByLabel("Drag AUTO skill priority"), bin);
  await expect.poll(async () => (await savedNodes(page)).map((n) => n.id)).toEqual(["i1"]);
  await expect(bin).toHaveCount(0);
});

test("a condition dragged with Ctrl held is copied, as a step is", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(RAILS) } });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await openBoard(page);

  const orPill = page
    .getByRole("group", { name: "nested condition group" })
    .first()
    .getByRole("button", { name: "OR", exact: true });
  await page.keyboard.down("Control");
  await pointerDrag(page, page.getByLabel("Drag condition").first(), orPill);
  await page.keyboard.up("Control");
  // k1 stays; a twin with a fresh id leads the OR rail.
  await expect
    .poll(() => savedRails(page))
    .toMatch(/^and\[k1,g2:or\[(?!k1,)[^,]+,k2,k3\],g3:and\[k4\],k5\]$/);
});

test("a condition dropped on a step's row away from every gap becomes its IF line", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([...RAILS, { kind: "auto", id: "a1" }]) },
  });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await openBoard(page);

  await pointerDrag(
    page,
    page.getByLabel("Drag condition").first(),
    page.getByRole("group", { name: "AUTO skill priority" }),
  );
  // k1 leaves the IF and stands alone as the TURN step's IF line.
  await expect.poll(() => savedRails(page)).toBe("and[g2:or[k2,k3],g3:and[k4],k5]");
  type Lined = { lines?: { t: string; cond: { terms: { id: string }[] } }[] };
  await expect
    .poll(async () => ((await savedNodes(page)) as Lined[])[1].lines?.[0]?.cond.terms[0]?.id)
    .toBe("k1");
});

test("a line a place cannot read does not paste there, and says which", async ({ page }) => {
  const filtered = cast("c2", SLASH, {
    t: "where",
    side: "enemy",
    cond: { t: "group", id: "wg", op: "and", terms: [IT_LOW] },
  });
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([...RAILS, filtered]) } });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await openBoard(page);

  const terms = page.getByRole("group", { name: "Condition", exact: true });
  await rightClickPick(page, terms.last(), "Copy");
  // A step's IF weighs nobody: "the unit weighed" has no meaning there.
  await terms.first().click({ button: "right" });
  const paste = menuRow(page, "Paste above");
  await expect(paste).toBeDisabled();
  await expect(paste).toContainText("cannot be checked here");
  await page.keyboard.press("Escape");
  // In a target's own IF it pastes.
  await rightClickPick(page, terms.last(), "Paste below");
  await expect.poll(async () => (await savedNodes(page))[1].target.cond.terms.length).toBe(2);
});

test("a whole side's line pastes into a target's IF", async ({ page }) => {
  const sideLine = {
    t: "cond",
    id: "k1",
    subject: { s: "enemies" },
    metric: { m: "damageTaken" },
    cmp: "gte",
    value: { v: "lit", n: 1 },
  };
  const step = { ...RAILS[0], cond: { t: "group", id: "g1", op: "and", terms: [sideLine] } };
  const filtered = cast("c2", SLASH, {
    t: "where",
    side: "enemy",
    cond: { t: "group", id: "wg", op: "and", terms: [IT_LOW] },
  });
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([step, filtered]) } });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await openBoard(page);

  const terms = page.getByRole("group", { name: "Condition", exact: true });
  await rightClickPick(page, terms.first(), "Copy");
  // It reads the same for every enemy weighed, so it gates the whole pick.
  await rightClickPick(page, terms.last(), "Paste below");
  await expect
    .poll(async () => (await savedNodes(page))[1].target.cond.terms[1]?.subject)
    .toEqual({ s: "enemies" });
});

test("a target tile dropped on a cast's target becomes it", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([cast("c1", SLASH)]) } });
  await openBoard(page);

  await pointerDrag(
    page,
    page.getByRole("button", { name: "an enemy who…", exact: true }),
    page.getByRole("button", { name: "Target", exact: true }),
  );
  await expect
    .poll(async () => (await savedNodes(page))[0].target)
    .toMatchObject({ t: "where", side: "enemy", cond: { t: "group", terms: [] } });
});

test("a step's whole line drags onto another step, and onto the bar", async ({ page }) => {
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([castWithIf("c1", SLASH), { kind: "auto", id: "a1" }]) },
  });
  await page.setViewportSize({ width: 1280, height: 1000 });
  await openBoard(page);
  type Lined = { id: string; lines?: { id: string }[] };
  const lineIds = async () =>
    ((await savedNodes(page)) as Lined[] | undefined)?.map((n) => (n.lines ?? []).map((l) => l.id));

  // Onto the TURN step: the line moves there.
  await pointerDrag(
    page,
    page.getByLabel("Drag line"),
    page.getByRole("group", { name: "AUTO skill priority" }),
  );
  await expect.poll(lineIds).toEqual([[], ["c1w"]]);

  // Onto the bar: it goes.
  await pointerDrag(page, page.getByLabel("Drag line"), page.getByTestId("drop-bin"));
  await expect.poll(lineIds).toEqual([[], []]);
});

test("a named condition dragged onto the bar is deleted after asking", async ({ page }) => {
  const named = {
    id: "n1",
    name: "Protected",
    cond: { t: "group", id: "ng", op: "and", terms: [hpLine("nh")] },
  };
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([cast("c1", SLASH)], { battle: { named: [named] } }) },
  });
  await openBoard(page);
  await expect(page.getByTestId("named-tile")).toContainText("Protected");
  await pointerDrag(page, page.getByTestId("named-tile"), page.getByTestId("drop-bin"));
  await acceptConfirm(page, "Delete");
  await expect.poll(async () => (await savedBattle(page)).named.length).toBe(0);
});

test("a named condition's editor wraps a long line instead of cutting its chips", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 900 });
  const effectLine = (id: string) => ({
    t: "cond",
    id,
    subject: { s: "self" },
    metric: { m: "effect", kind: "Fear1", tier: 491, prot: "protected", when: "now" },
    cmp: "eq",
    value: { v: "lit", n: 0 },
  });
  const named = {
    id: "n1",
    name: "Killable",
    cond: { t: "group", id: "ng", op: "or", terms: [effectLine("e1"), effectLine("e2")] },
  };
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([cast("c1", SLASH)], { battle: { named: [named] } }) },
  });
  await openBoard(page);
  // Beside the team list the board is too narrow for its rail: the kits,
  // named conditions with them, fold into a bar above the plan.
  await page.getByRole("button", { name: "The team's kits" }).click();
  await page.getByTestId("named-tile").click();
  const dialog = page.getByRole("dialog").filter({ hasText: "Named condition" });
  const line = dialog.getByRole("group", { name: "Condition", exact: true }).first();
  await expect(line).toBeVisible();

  // Each chip keeps its whole text: nothing in a line is cut short…
  const cut = await dialog
    .getByRole("group", { name: "Condition", exact: true })
    .evaluateAll(
      (rows) =>
        rows.flatMap((r) =>
          [...r.querySelectorAll<HTMLElement>("*")].filter(
            (e) =>
              getComputedStyle(e).textOverflow === "ellipsis" && e.scrollWidth > e.clientWidth + 1,
          ),
        ).length,
    );
  expect(cut).toBe(0);
  // …so the line takes a second row instead.
  const box = (await line.boundingBox())!;
  expect(box.height).toBeGreaterThan(50);
});

test("a chip naming a champion carries the champion card under its own words", async ({ page }) => {
  const named = {
    t: "cond",
    id: "nz",
    subject: { s: "enemy", pick: { p: "champ", type_id: 5000, name: "Chimera" } },
    metric: { m: "hpPct" },
    cmp: "lt",
    value: { v: "lit", n: 50 },
  };
  const node = {
    ...cast("c1", SLASH),
    lines: [{ t: "when", id: "w1", cond: { t: "group", id: "g1", op: "and", terms: [named] } }],
  };
  await mockTauri(page, {
    overrides: { ...BOARD, store_get: doc([node, { kind: "auto", id: "a1" }]) },
  });
  await openBoard(page);

  // An enemy named in a condition and never met: the chip's words, and no
  // card — nothing real is known of her.
  await page
    .getByRole("button", { name: /Chimera/ })
    .first()
    .hover();
  const plate = page.getByRole("tooltip");
  await expect(plate.getByText("enemy · Chimera")).toBeVisible();
  await expect(plate.getByText("SPD", { exact: true })).toHaveCount(0);
  await page.mouse.move(0, 0);
  await expect(plate).toHaveCount(0);

  // The cast's owner, ours: the account's copy of Kael, not a type card.
  await page.getByRole("button", { name: "Who casts this" }).first().locator("..").hover();
  await expect(plate.getByText("Kael").first()).toBeVisible();
});

test("an enemy met in the arena opens how she was met, not her bare type", async ({ page }) => {
  const named = {
    t: "cond",
    id: "nz",
    subject: { s: "enemy", pick: { p: "champ", type_id: 5000, name: "Chimera" } },
    metric: { m: "hpPct" },
    cmp: "lt",
    value: { v: "lit", n: 50 },
  };
  const node = {
    ...cast("c1", SLASH),
    lines: [{ t: "when", id: "w1", cond: { t: "group", id: "g1", op: "and", terms: [named] } }],
  };
  const build = {
    typeId: 5000,
    ally: false,
    heroId: 0,
    stats: {
      maxHp: 40000,
      attack: 2000,
      defence: 1500,
      speed: 180,
      resistance: 100,
      accuracy: 150,
      critChance: 0.5,
      critDamage: 1,
    },
    sets: {},
    setSkills: [],
    pieces: [],
    masteries: [],
    level: 60,
    grade: 6,
    empower: 0,
    blessing: 0,
    blessingGrade: 0,
    relic: 0,
    relicRank: 0,
    relicLevel: 0,
    aura: {},
  };
  const arenaLog = {
    battles: [
      {
        id: "b1",
        kind: "classic",
        // An enemy's build is read a day after its battle.
        atMs: Date.now() - 2 * DAY_MS,
        enemyId: 101,
        enemyName: "Someone",
        enemyTeams: [[5000]],
        enemyPower: 300_000,
        enemyAccountPower: 5_000_000,
        teams: [],
        myPower: 800_000,
        won: true,
        points: 8,
        rounds: [],
        chance: 0.6,
        tryN: 1,
        how: "auto",
        fights: [{ key: "f1", turns: 10, quick: false, units: [], builds: [build] }],
      },
    ],
    avoided: [],
    gems: [],
  };
  await mockTauri(page, {
    overrides: {
      ...BOARD,
      // An ARENA plan: an enemy in a plan for the arena shows her arena
      // average (a plan with no place shows her identity only).
      store_get: doc([node, { kind: "auto", id: "a1" }], {
        battle: { place: { t: "arena", max_team_power: null } },
      }),
      store_load_family: byArg("family", { arenaLog }),
    },
  });
  await openBoard(page);

  await page
    .getByRole("button", { name: /Chimera/ })
    .first()
    .hover();
  const plate = page.getByRole("tooltip");
  await expect(plate.getByText("As met in 1 battle")).toBeVisible();
});

test("a long plan reads the account once, not once per row", async ({ page }) => {
  // Every row's champion lookup used to read the whole account on its own: a
  // long plan fired hundreds of reads at once, and a store write queued
  // behind them froze the window for half a minute.
  const steps = Array.from({ length: 30 }, (_, i) => cast(`c${i}`, SLASH));
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc(steps) } });
  await openBoard(page);
  await expect(page.getByRole("group", { name: /skill priority/ })).toHaveCount(30);
  const reads = (await readInvokeLog(page)).filter((c) => c.command === "store_get");
  // One whole read; the rest only ask whether the account changed since
  // (`known`), and not once per row either.
  const whole = reads.filter((c) => (c.args as { known?: unknown }).known == null);
  expect(whole.length).toBe(1);
  expect(reads.length - whole.length).toBeLessThanOrEqual(3);
});

test("a head note too long for its slot ellipses before the buttons, whole on hover", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 750 });
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([{ kind: "best", id: "b1" }]) } });
  await openBoard(page);
  const sentence = "No live battle. Best move picks its skill casts once the battle starts.";
  const note = page.getByTestId("plan-head-note");
  const text = note.getByText(sentence, { exact: true });
  // Cut, not run under its neighbours: the text ends where its slot does.
  const { cut, end, slot } = await text.evaluate((el) => ({
    cut: el.scrollWidth > el.clientWidth,
    end: el.getBoundingClientRect().right,
    slot: el.parentElement!.getBoundingClientRect().right,
  }));
  expect(cut).toBe(true);
  expect(end).toBeLessThanOrEqual(slot);
  await text.hover();
  await expect(page.getByRole("tooltip").getByText(sentence, { exact: true })).toBeVisible();
});

test("the damage estimate is one reading: its chip picks the lowest or the highest end", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc() } });
  await openBoard(page);
  await addIf(page);
  await pickReading(page, /^damage estimate$/, "damage estimate");
  // The palette lists the estimate once; the line's own chip picks the end.
  const end = page.getByRole("button", { name: "Which end of the estimate" });
  await expect(end).toHaveText("lowest");
  await end.click();
  await page.getByRole("menuitem", { name: "highest" }).click();
  await expect(end).toHaveText("highest");
  await expect
    .poll(async () => {
      const cond = (await savedNodes(page))?.[0]?.cond as { terms: { metric: { m: string } }[] };
      return cond?.terms?.[0]?.metric.m;
    })
    .toBe("estMax");
});

test("a line kept as a template is added to any IF as a copy from the palette", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc() } });
  await openBoard(page);
  await addIf(page);
  await page.getByLabel("Drag condition").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Save as template/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Template name" }).fill("Low HP");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();

  // The palette's Templates family lists it; Add writes a copy.
  await page
    .getByRole("group", { name: "IF skill priority" })
    .getByRole("button", { name: "Add a line" })
    .click();
  const p = palette(page);
  await p.getByRole("menuitem", { name: "Templates" }).click();
  // Nothing picked yet: the line picked before is not what Add would write.
  await expect(p.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
  await expect(p.getByRole("menu", { name: "On whom" }).getByRole("menuitem")).toHaveCount(0);
  await p.getByRole("menuitem", { name: /^Low HP/ }).click();
  // Renamed in place; the palette lists the new name.
  await p.getByRole("button", { name: "Rename template" }).click();
  const rename = page
    .getByRole("dialog")
    .filter({ has: page.getByRole("textbox", { name: "Template name" }) });
  await rename.getByRole("textbox", { name: "Template name" }).fill("Low on HP");
  await rename.getByRole("button", { name: "Rename", exact: true }).click();
  await expect(rename).toBeHidden();
  await expect(p.getByRole("menuitem", { name: /^Low on HP/ })).toBeVisible();
  await expect(p.getByText("A template brings its own lines")).toBeVisible();
  await p.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByLabel("Drag condition")).toHaveCount(2);
  await expect
    .poll(async () => {
      const cond = (await savedNodes(page))?.[0]?.cond as {
        terms: { id: string; metric: { m: string } }[];
      };
      const terms = cond?.terms ?? [];
      return terms.length === 2 && terms[0].id !== terms[1].id ? terms[1].metric.m : null;
    })
    .toBe("hpPct");
});

test("a whole IF condition can be kept as a template from its menu", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc() } });
  await openBoard(page);
  await addIf(page);
  await page.getByRole("group", { name: "IF skill priority" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Save as template/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Template name" }).fill("Whole IF");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  await page
    .getByRole("group", { name: "IF skill priority" })
    .getByRole("button", { name: "Add a line" })
    .click();
  const p = palette(page);
  await p.getByRole("menuitem", { name: "Templates" }).click();
  await expect(p.getByRole("menuitem", { name: /^Whole IF/ })).toBeVisible();
});

test("the manual's example offers no templates: it keeps nothing", async ({ page }) => {
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc() } });
  await openBoard(page);
  await addIf(page);
  await page.getByLabel("Drag condition").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Save as template/ }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Template name" }).fill("Low HP");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();

  // The board's palette lists it; the manual's example board does not, and
  // its menus offer no "Save as template…" either.
  await page.getByRole("button", { name: "How the skill priorities work" }).click();
  const manual = page.getByRole("dialog", { name: "How the skill priorities work" });
  await manual.getByRole("tab", { name: "IF", exact: true }).click();
  await manual.getByRole("button", { name: "Add a line" }).first().click();
  const p = palette(page);
  await expect(p.getByRole("menuitem", { name: "Effects" })).toBeVisible();
  await expect(p.getByRole("menuitem", { name: "Templates" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(p).toBeHidden();
  await manual.getByLabel("Drag condition").first().click({ button: "right" });
  await expect(page.getByRole("menu").first()).toBeVisible();
  await expect(page.getByRole("menuitem", { name: /^Save as template/ })).toHaveCount(0);
});

test("Count and Stop on one line of a counting group give the same head back", async ({ page }) => {
  // Hydra heads with neither Decapitated nor Serpent's Will.
  const lacks = (id: string, kind: string) => ({
    t: "cond",
    id,
    subject: { s: "counted" },
    metric: { m: "effect", kind, when: "now" },
    cmp: "eq",
    value: { v: "lit", n: 0 },
  });
  const heads = {
    t: "group",
    id: "g1",
    op: "and",
    count: { side: "enemy", n: 2 },
    terms: [lacks("e1", "MinotaurIncreaseDamageTaken"), lacks("e2", "NewbieDefence")],
  };
  const node = { kind: "if", id: "i1", cond: heads, then: [cast("c1", SLASH)], else: [] };
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([node]) } });
  await openBoard(page);
  const inner = page.getByRole("group", { name: "nested condition group" });
  const saved = async () => (await savedBattle(page)).plan[0].cond;
  const count = async () => {
    await page.locator('[data-term="e2"]').focus();
    await page.keyboard.press("Shift+F10");
    await page.getByRole("menuitem", { name: "Count how many match" }).click();
    await expect(inner).toHaveCount(1);
    await expect.poll(async () => (await saved()).terms[1].count).toEqual({ side: "enemy", n: 1 });
  };

  // From the group's menu…
  await count();
  await inner.locator("[data-term]").first().focus();
  await page.keyboard.press("Shift+F10");
  const stop = page.getByRole("menuitem", { name: "Stop counting" });
  await expect(stop).toContainText("the one the group around it is counting");
  await stop.click();
  await expect(inner).toHaveCount(0);
  await expect.poll(saved).toEqual(heads);

  // …and from its "whom" chip.
  await count();
  await inner.getByRole("button", { name: "Whom to count" }).click();
  await stop.click();
  await expect(inner).toHaveCount(0);
  await expect.poll(saved).toEqual(heads);

  // "Any head" is still there to pick for one line.
  await page.locator('[data-term="e2"]').getByRole("button", { name: "Metric" }).click();
  await palette(page)
    .getByRole("menuitem", { name: /^any enemy/ })
    .click();
  await palette(page).getByRole("button", { name: "Change", exact: true }).click();
  await expect
    .poll(async () => (await saved()).terms[1].subject)
    .toEqual({ s: "enemy", pick: { p: "atLeast", n: 1 } });
  expect((await saved()).terms[0].subject).toEqual({ s: "counted" });
});

test("a group counts who meets all its lines, and stops again", async ({ page }) => {
  const lacks = (id: string, kind: string) => ({
    t: "cond",
    id,
    subject: { s: "enemy", pick: { p: "atLeast", n: 2 } },
    metric: { m: "effect", kind, when: "now" },
    cmp: "eq",
    value: { v: "lit", n: 0 },
  });
  const pair = {
    t: "group",
    id: "g2",
    op: "and",
    terms: [lacks("e1", "Mark"), lacks("e2", "NewbieDefence")],
  };
  const node = {
    kind: "if",
    id: "i1",
    cond: { t: "group", id: "g1", op: "or", terms: [hpLine("h1"), pair] },
    then: [cast("c1", SLASH)],
    else: [],
  };
  await mockTauri(page, { overrides: { ...BOARD, store_get: doc([node]) } });
  await openBoard(page);
  const group = page.getByRole("group", { name: "nested condition group" });
  const savedPair = async () => (await savedBattle(page)).plan[0].cond.terms[1];
  await expect(group.getByRole("button", { name: /^Subject/ })).toHaveCount(2);

  await group.locator('[data-term="g2"]').focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Count how many match" }).click();
  // The head says how many and whom; the lines leave that out.
  await expect(group.getByRole("button", { name: "How many" })).toContainText("at least 2");
  await expect(group.getByRole("button", { name: "Whom to count" })).toContainText("enemies");
  await expect(group.getByRole("button", { name: /^Subject/ })).toHaveCount(0);
  // …and its chips stand clear of the first line's.
  const howMany = (await group.getByRole("button", { name: "How many" }).boundingBox())!;
  const reading = (await group.getByRole("button", { name: "Metric" }).first().boundingBox())!;
  expect(howMany.y + howMany.height).toBeLessThanOrEqual(reading.y);
  await expect.poll(async () => (await savedPair()).count).toEqual({ side: "enemy", n: 2 });
  expect((await savedPair()).terms.map((x: { subject: unknown }) => x.subject)).toEqual([
    { s: "counted" },
    { s: "counted" },
  ]);

  await group.getByRole("button", { name: "How many" }).click();
  await page.getByRole("menuitem", { name: "at least 3" }).click();
  await expect.poll(async () => (await savedPair()).count.n).toBe(3);

  await group.getByRole("button", { name: "Whom to count" }).click();
  await page.getByRole("menuitem", { name: "Stop counting" }).click();
  await expect(group.getByRole("button", { name: /^Subject/ })).toHaveCount(2);
  await expect.poll(async () => (await savedPair()).count).toBeUndefined();
  expect((await savedPair()).terms[0].subject).toEqual({
    s: "enemy",
    pick: { p: "atLeast", n: 3 },
  });
});
