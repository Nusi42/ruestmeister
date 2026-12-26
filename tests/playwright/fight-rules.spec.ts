/**
 * FIGHT RULES: give up during a fight, retry / accept / stop at the end —
 * the TEAM's own third face since the merge. These
 * cover authoring (sentence chips in two lanes), the verdict on the live
 * battle, the copy of one team's rules onto another, and a condition — or a
 * whole nested group — dragged from one rule's IF into another's.
 */
import { rightClickPick } from "./menus";
import { arriving, playOut, watchArrivals } from "./arrivals";
import { pointerDrag } from "./drag";
import { addLine, palette, pickWhom } from "./cond-palette";
import { expect, test } from "./fixtures";
import { openBattleGoal, planSide } from "./plan-sides";
import gameSurface from "../../shared/game-surface.json" with { type: "json" };
import {
  ATHEL_DISTINCT,
  distinctHeroes,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";

const DEAD_FLAG = gameSurface.battle.heroState.deadFlag;

const KAEL = 1001;

function unit(id: number, typeId: number, name: string, ownerId: number, hp: number) {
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
    damage_taken: 10_000 - hp,
    turn_meter: 0.5,
    stats: { Health: 10_000 },
    base_stats: {},
    skills: [],
    // Dead is the engine's flag, never "0 HP" (a clan boss reads 0 all fight).
    status: hp > 0 ? [] : [DEAD_FLAG],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

/** Turn 0: everyone up. Turn 1: Seer is dead. */
function snapshot(turn: number) {
  return {
    in_battle: true,
    current_round: 1,
    current_turn: turn + 1,
    active_hero_id: 1,
    active_hero_owner_id: 0,
    teams: [
      {
        is_player: true,
        units: [unit(1, KAEL, "Kael", 0, 8_000), unit(2, 2001, "Seer", 0, turn === 0 ? 9_000 : 0)],
      },
      { is_player: false, units: [unit(9, 5000, "Chimera", 1, 50_000)] },
    ],
  };
}

const RULES = {
  during: [
    {
      id: "d1",
      cond: {
        t: "group",
        id: "g1",
        op: "and",
        terms: [
          {
            t: "cond",
            id: "c1",
            subject: { s: "team" },
            metric: { m: "dead", when: "ever" },
            cmp: "gte",
            value: { v: "lit", n: 1 },
          },
        ],
      },
      action: { a: "giveUp" },
    },
  ],
  atEnd: [
    {
      id: "e1",
      cond: {
        t: "group",
        id: "g2",
        op: "and",
        terms: [
          {
            t: "cond",
            id: "c2",
            subject: { s: "battle" },
            metric: { m: "outcome" },
            cmp: "eq",
            value: { v: "lit", n: 0 },
          },
        ],
      },
      action: { a: "retry" },
    },
  ],
  retry: { max: 2, then: "accept" },
};

const KAEL_ID = 60;
const EMPTY_RULES = { during: [], atEnd: [], retry: { max: 2, then: "accept" } };

/** The account's teams: the one under test (`t1`, Kael fielded) with these
 *  rules, plus any others a spec needs. */
function store(rules: Record<string, unknown> = RULES, more: Record<string, unknown> = {}) {
  return storeWithTeams(
    { t1: teamOf([KAEL_ID], { name: "Crew", battle: { battleGoal: rules } }), ...more },
    { athelTypeId: ATHEL_DISTINCT },
  );
}

/** The rules of a team, as the backend last received them. */
async function lastRules(page: Parameters<typeof readInvokeLog>[0], id = "t1") {
  const calls = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  const teams = calls.at(-1)?.args?.teams as {
    teams: Record<string, { battle: { battleGoal: typeof RULES } }>;
  };
  return teams?.teams[id].battle.battleGoal;
}

/** The goal is one side of the Battle plan tab, beside the Moves card. */
async function openRulesFace(page: Parameters<typeof readInvokeLog>[0]) {
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await openBattleGoal(page);
}

test("the rules face is two lanes; a rule is a sentence of chips", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      effect_kinds: ["Poison"],
      store_get: store(EMPTY_RULES),
    },
  });
  await openRulesFace(page);

  await expect(page.getByText("Give up early")).toBeVisible();
  await expect(page.getByText("On the result screen", { exact: true })).toBeVisible();
  // What the lane does with a battle NO rule matched is said on the card: an
  // empty lane reads whether everybody survived…
  await expect(page.getByText("No goal rule → accept when won")).toBeVisible();

  await page.getByRole("button", { name: "Add a goal rule during the battle" }).click();
  const row = page.getByRole("group", { name: "during goal rule" });
  // A give-up rule starts empty: it never fires
  // until it is given a line. The lane's first line is about the team.
  await expect(row.getByText("Click + to add a condition.")).toBeVisible();
  await addLine(page, row.getByRole("button", { name: "Add a line" }));
  await expect(row.getByRole("button", { name: "Subject" })).toHaveText("my team");
  await expect(row.getByRole("button", { name: "Metric" })).toHaveText("alive or dead");
  await expect(row.getByRole("button", { name: "When" })).toHaveText("ever");
  // One answer is no choice: the during lane SAYS give up, and what follows.
  await expect(row.getByRole("button", { name: "Goal rule action" })).toHaveCount(0);
  await expect(row.getByText("give up", { exact: true })).toBeVisible();
  await expect(
    row.getByText("its result is then answered on the result screen below"),
  ).toBeVisible();

  // A side cannot have HP %: the metric menu only offers what a side can.
  // "turns taken" it CAN have — it sums the side's units' turns — so the lane
  // offers the same clock a plan step does instead of forcing a subject swap.
  // The rest of the clock reads the battle whatever the subject, so a side
  // does not repeat it.
  // In the palette every reading sits in its family; the whom column then
  // offers only who can carry it — a side for damage dealt, never for HP %.
  await row.getByRole("button", { name: "Metric" }).click();
  const pal = palette(page);
  const kinds = pal.getByRole("menu", { name: "Kinds of check" });
  const readings = pal.getByRole("menu", { name: "What to check" });
  const whom = pal.getByRole("menu", { name: "On whom" });
  await kinds.getByRole("menuitem", { name: "Alive & dead" }).click();
  await readings.getByRole("menuitem", { name: /damage dealt/ }).click();
  await expect(whom.getByRole("menuitem", { name: /^my team/ })).toBeVisible();
  await expect(readings.getByRole("menuitem", { name: /outcome/ })).toHaveCount(0);
  await kinds.getByRole("menuitem", { name: "Turns & time" }).click();
  await readings.getByRole("menuitem", { name: /turns taken/ }).click();
  await expect(whom.getByRole("menuitem", { name: /^my team/ })).toBeVisible();
  await kinds.getByRole("menuitem", { name: "Stats & shield" }).click();
  await readings.getByRole("menuitem", { name: "HP %", exact: true }).click();
  await expect(whom.getByRole("menuitem", { name: /^my team/ })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // The end lane offers the outcome; the during lane never does.
  await page.getByRole("button", { name: "Add a goal rule for the result screen" }).click();
  const end = page.getByRole("group", { name: "at end goal rule" });
  await expect(end.getByRole("button", { name: "Metric" })).toHaveText("outcome");
  // `exact`: the metric chip's name now says its metric ("Metric: outcome").
  await expect(end.getByRole("button", { name: "Outcome", exact: true })).toHaveText("is lost");
  await expect(end.getByRole("button", { name: "Goal rule action" })).toHaveText("retry");
  // …and one with a rule answers the rest with its Otherwise: accept until
  // the user picks another answer.
  const otherwise = page.getByRole("button", { name: "Answer when no goal rule matched" });
  await expect(otherwise).toHaveText("accept");
  await expect(page.getByText("No goal rule → accept when won")).toHaveCount(0);
  // + rule sits ABOVE the Otherwise: the Otherwise reads after every rule.
  const add = page.getByRole("button", { name: "Add a goal rule for the result screen" });
  const [addBox, otherwiseBox] = [await add.boundingBox(), await otherwise.boundingBox()];
  expect(addBox!.y).toBeLessThan(otherwiseBox!.y);
  await otherwise.click();
  await page.getByRole("menuitem", { name: /retry/ }).click();
  await expect(otherwise).toHaveText("retry");
  await expect.poll(async () => (await lastRules(page)).otherwise).toBe("retry");
  const saved = await lastRules(page);
  expect(saved.during).toHaveLength(1);
  expect(saved.atEnd).toHaveLength(1);
});

test("a rule and a line added to one open where they land and light; the goal opening and a removal bring nothing in", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: { ...distinctHeroes(), effect_kinds: ["Poison"], store_get: store(EMPTY_RULES) },
  });
  await openRulesFace(page);
  await expect(page.getByText("Give up early")).toBeVisible();
  await watchArrivals(page);
  expect(await arriving(page)).toEqual([]);

  // The new rule arrives whole, its IF with it.
  await page.getByRole("button", { name: "Add a goal rule during the battle" }).click();
  const row = page.getByRole("group", { name: "during goal rule" });
  await expect(row).toHaveCount(1);
  const ruleId = (await lastRules(page)).during[0].id;
  await expect.poll(() => arriving(page)).toEqual([{ id: ruleId, opens: true }]);
  await playOut(page);

  // A line added to its IF — empty until then — arrives on its own.
  await addLine(page, row.getByRole("button", { name: "Add a line" }));
  const terms = row.getByRole("group", { name: "Condition", exact: true });
  await expect(terms).toHaveCount(1);
  // Polled: the box lights a frame before it opens (plan-board.spec, same race).
  const termId = await terms.nth(0).getAttribute("data-arrive");
  await expect.poll(() => arriving(page)).toEqual([{ id: termId, opens: true }]);
  await playOut(page);

  await rightClickPick(page, terms.nth(0), "Delete condition");
  await expect(terms).toHaveCount(0);
  expect(await arriving(page)).toEqual([]);
});

test('the live battle is judged: "dead · ever" fires once someone died', async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: store(),
      battle_state: snapshot(1),
      in_battle: true,
    },
  });
  await openRulesFace(page);

  // Seer died — the rule fires, and the verdict says so in the card's head
  // row, beside the title.
  const verdict = page.getByTestId("battle-goal-verdict");
  const fallOf = (id: string) => page.locator(`[data-fall]:has([data-arrive="${id}"])`);
  const during = page.getByRole("group", { name: "during goal rule" });
  await expect(verdict).toHaveText(/Given up on this turn · result screen: /);
  // The rule's own dot stands alone: what it means waits in its hover.
  await expect(fallOf("d1").getByText("would give up now")).toHaveCount(0);
  await fallOf("d1").getByLabel("would give up now").first().hover();
  await expect(page.getByRole("tooltip").getByText("would give up now")).toBeVisible();
  await page.mouse.move(0, 0);
  await page
    .getByRole("group", { name: "during goal rule" })
    .getByRole("button", { name: "Metric" })
    .hover();
  await expect(page.getByText("1 ≥ 1 → true")).toBeVisible();

  // With the steps on screen the goal is out of sight, so its switch says the
  // verdict: a dot, the sentence in its hover — and its coming moved nothing.
  await page.mouse.move(0, 0);
  await planSide(page, "Skill priorities").click();
  await expect(during).toHaveCount(0);
  await planSide(page, "Battle goal").getByLabel("fires").hover();
  await expect(
    page.getByRole("tooltip").getByText(/Given up on this turn · result screen: /),
  ).toBeVisible();
  // With the preview off no rule is judged, and the switch says nothing.
  await page.getByRole("button", { name: "Preview the live battle", exact: true }).click();
  await expect(planSide(page, "Battle goal").getByLabel("fires")).toHaveCount(0);
});

test("the live turn falls down each lane's rules to the one that acts; with none shown the spine is dark", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: store({ ...RULES, during: [...RULES.during, { ...RULES.during[0], id: "d2" }] }),
      battle_state: snapshot(1),
      in_battle: true,
    },
  });
  await openRulesFace(page);
  const rule = (id: string) => page.locator(`[data-fall]:has([data-arrive="${id}"])`);

  // Seer died: the first rule acts, the one below it is never reached.
  await expect(rule("d1")).toHaveAttribute("data-fall", "stopped");
  await expect(rule("d1").getByLabel("would give up now")).toBeVisible();
  await expect(rule("d2")).toHaveAttribute("data-fall", "none");
  await expect(rule("d2").getByLabel("true · an earlier goal rule acts first")).toBeVisible();

  // No turn shown: every rule stands on a dark spine.
  await page.getByRole("button", { name: "Preview the live battle", exact: true }).click();
  await expect(rule("d1")).toHaveAttribute("data-fall", "none");
  await expect(page.locator('[data-fall="passed"], [data-fall="stopped"]')).toHaveCount(0);
  await page.getByRole("button", { name: "Preview the live battle", exact: true }).click();

  // The rule's ⋯ opens the menu a right-click opens; so does the Menu key.
  const during = page.getByRole("group", { name: "during goal rule" }).first();
  // The head row reveals it, as it does the bin.
  await during.getByLabel("Drag goal rule").hover();
  await during.getByRole("button", { name: "More" }).click();
  await expect(page.getByRole("menuitem", { name: /Duplicate/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await during.focus();
  await page.keyboard.press("Shift+F10");
  await expect(page.getByRole("menuitem", { name: /Duplicate/ })).toBeVisible();
});

test("a rule names an enemy off the shown board, and an ally out of the team", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: store(EMPTY_RULES),
      battle_state: snapshot(0),
      in_battle: true,
    },
  });
  await openRulesFace(page);
  await page.getByRole("button", { name: "Add a goal rule during the battle" }).click();
  const row = page.getByRole("group", { name: "during goal rule" });
  await addLine(page, row.getByRole("button", { name: "Add a line" }));

  // An ENEMY: whoever stands on the shown board, by name — and the champion
  // dialog under the list, for an enemy no board has shown yet.
  await pickWhom(page, "an enemy, by name…", row.getByRole("button", { name: /^Subject/ }));
  await row.getByRole("button", { name: "Named champion" }).click();
  await expect(page.getByText("In the battle")).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Any champion…" })).toBeVisible();
  await page.getByRole("listbox").getByRole("menuitem", { name: "Chimera" }).click();
  let subject = (await lastRules(page)).during[0].cond.terms[0].subject;
  expect(subject).toMatchObject({
    s: "enemy",
    pick: { p: "champ", type_id: 5000, name: "Chimera" },
  });

  // An ALLY: the team's own members and nobody else.
  await pickWhom(page, "an ally, by name…", row.getByRole("button", { name: /^Subject/ }));
  await row.getByRole("button", { name: "Named champion" }).click();
  await expect(page.getByRole("listbox").getByRole("menuitem")).toHaveText([/Kael/]);
  await expect(page.getByRole("menuitem", { name: "Any champion…" })).toHaveCount(0);
  await page.getByRole("listbox").getByRole("menuitem", { name: /Kael/ }).click();
  subject = (await lastRules(page)).during[0].cond.terms[0].subject;
  expect(subject).toMatchObject({ s: "ally", pick: { p: "champ", type_id: KAEL, name: "Kael" } });
});

test("copy-rules replaces from another team", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: store(RULES, {
        t2: teamOf([KAEL_ID], { name: "Empty crew", battle: { battleGoal: EMPTY_RULES } }),
      }),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();

  // Copy from the first into the second, on its Battle plan tab.
  await page.getByRole("button", { name: /Empty crew/ }).click();
  await openBattleGoal(page);
  await page.getByRole("button", { name: "Copy the goal from team" }).click();
  await page.getByRole("menuitem", { name: /Crew/ }).click();
  await expect(page.getByRole("group", { name: "during goal rule" })).toBeVisible();
  expect((await lastRules(page, "t2")).during).toHaveLength(1);
});

// ---- a term drags from one rule's IF into another's ----

/** "my team: dead · ever ≥ n" — legal in both lanes. */
function deadAtLeast(id: string, n: number) {
  return {
    t: "cond",
    id,
    subject: { s: "team" },
    metric: { m: "dead", when: "ever" },
    cmp: "gte",
    value: { v: "lit", n },
  };
}

/** Two rules during the battle — the first holds a nested OR group — and one
 *  at the end that reads the outcome, which only that lane can. */
const DRAG_RULES = {
  during: [
    {
      id: "d1",
      cond: {
        t: "group",
        id: "g1",
        op: "and",
        terms: [
          deadAtLeast("c1", 1),
          { t: "group", id: "n1", op: "or", terms: [deadAtLeast("c3", 3), deadAtLeast("c4", 4)] },
        ],
      },
      action: { a: "giveUp" },
    },
    {
      id: "d2",
      cond: {
        t: "group",
        id: "g2",
        op: "and",
        terms: [deadAtLeast("c6", 6), deadAtLeast("c7", 7)],
      },
      action: { a: "giveUp" },
    },
  ],
  atEnd: [
    {
      id: "e1",
      cond: {
        t: "group",
        id: "g9",
        op: "and",
        terms: [
          {
            t: "cond",
            id: "o1",
            subject: { s: "battle" },
            metric: { m: "outcome" },
            cmp: "eq",
            value: { v: "lit", n: 0 },
          },
          deadAtLeast("c8", 2),
        ],
      },
      action: { a: "retry" },
    },
  ],
  retry: { max: 2, then: "accept" },
};

type SavedGroup = { id: string; terms: (SavedGroup | { id: string })[] };
const shape = (g: SavedGroup): string =>
  `${g.id}[${g.terms.map((x) => ("terms" in x ? shape(x) : x.id)).join(",")}]`;

/** Every rule's IF as the backend last received it; "" before any save. */
async function savedWhens(page: Parameters<typeof readInvokeLog>[0]) {
  const rules = await lastRules(page);
  if (!rules) return "";
  return [...rules.during, ...rules.atEnd]
    .map((r) => shape(r.cond as unknown as SavedGroup))
    .join(" ");
}

async function openDragRules(page: Parameters<typeof readInvokeLog>[0]) {
  await mockTauri(page, {
    overrides: { ...distinctHeroes(), effect_kinds: [], store_get: store(DRAG_RULES) },
  });
  // Tall enough for the whole Goal card: a drag that ends outside the window
  // lands nowhere.
  await page.setViewportSize({ width: 1600, height: 1400 });
  await openRulesFace(page);
  await expect(page.getByRole("group", { name: "during goal rule" })).toHaveCount(2);
  await page.getByRole("group", { name: "at end goal rule" }).scrollIntoViewIfNeeded();
}

test("a rule's IF can be negated, carries a note, and offers not-equal", async ({ page }) => {
  await openDragRules(page);
  const rule = page.getByRole("group", { name: "during goal rule" }).first();
  type Saved = {
    note?: string;
    cond: { not?: true; terms: { id: string; not?: true; cmp?: string }[] };
  };
  const d1 = async () => (await lastRules(page))?.during[0] as unknown as Saved;

  // NOT, beside the AND it negates: it waits for the pointer while it is off
  // and stays in sight while it is on.
  const not = rule.getByRole("button", { name: "Add NOT to this group" });
  await expect(not.first()).toBeHidden();
  await rule.getByRole("button", { name: "AND", exact: true }).first().hover();
  await not.first().click();
  await expect.poll(async () => (await d1()).cond.not).toBe(true);
  await page.mouse.move(0, 0);
  const negated = rule.getByRole("button", { name: "Remove NOT from this group" });
  await expect(negated).toBeVisible();
  await expect(negated).toHaveText("NOT");
  // A nested group negates on its own; the root's stays as it was.
  const nested = rule.getByRole("group", { name: "nested condition group" });
  await rightClickPick(page, nested.getByLabel("Drag group"), "Add NOT");
  await expect.poll(async () => (await d1()).cond.terms[1].not).toBe(true);
  await negated.first().click();
  await expect.poll(async () => "not" in (await d1()).cond).toBe(false);

  // "Not equal" is one of the comparisons.
  await rule.getByRole("button", { name: "Comparison" }).first().click();
  await page.getByRole("menuitem", { name: /\bnot$/ }).click();
  await expect.poll(async () => (await d1()).cond.terms[0].cmp).toBe("neq");

  // A note on the rule IF's head row, as on a plan's IF: typed in place, kept on
  // leaving, centred on the card.
  await rule.getByText("IF", { exact: true }).hover();
  const note = rule.getByRole("textbox", { name: "Note on this goal rule" });
  await note.click();
  await note.fill("Too many down to finish the form");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await d1()).note).toBe("Too many down to finish the form");
  await expect(rule).toHaveCount(1);
  const mid = async (l: typeof rule) => {
    const b = await l.boundingBox();
    if (!b) throw new Error("not laid out");
    return b.x + b.width / 2;
  };
  expect(Math.abs((await mid(note)) - (await mid(rule)))).toBeLessThanOrEqual(1);
});

test("a nested group drags from one rule's IF into another's, children and all", async ({
  page,
}) => {
  await openDragRules(page);
  const second = page.getByRole("group", { name: "during goal rule" }).nth(1);
  // By the handle on the group's head row, onto the second rule's pill: the
  // nearest gap is that rail's first.
  await pointerDrag(
    page,
    page.getByLabel("Drag group"),
    second.getByRole("button", { name: "AND", exact: true }),
  );
  await expect.poll(() => savedWhens(page)).toBe("g1[c1] g2[n1[c3,c4],c6,c7] g9[o1,c8]");
  // It MOVED: one nested group on the board, now inside the second rule.
  await expect(page.getByRole("group", { name: "nested condition group" })).toHaveCount(1);
  await expect(second.getByRole("group", { name: "nested condition group" })).toHaveCount(1);
});

test("a single condition drags across rules, and across lanes where the lane can read it", async ({
  page,
}) => {
  await openDragRules(page);
  const second = page.getByRole("group", { name: "during goal rule" }).nth(1);
  await pointerDrag(
    page,
    page.getByLabel("Drag condition").first(),
    second.getByRole("button", { name: "AND", exact: true }),
  );
  // The IF it left holds one group now, and takes it over (the outline).
  await expect.poll(() => savedWhens(page)).toBe("g1[c3,c4] g2[c1,c6,c7] g9[o1,c8]");

  // "dead · ever" reads at the end as well: into the other lane it goes.
  const end = page.getByRole("group", { name: "at end goal rule" });
  await pointerDrag(
    page,
    second.getByLabel("Drag condition").first(),
    end.getByRole("button", { name: "AND", exact: true }),
  );
  await expect.poll(() => savedWhens(page)).toBe("g1[c3,c4] g2[c6,c7] g9[c1,o1,c8]");
});

test("the outcome cannot be dragged into a rule during the battle, and the card says why", async ({
  page,
}) => {
  await openDragRules(page);
  const end = page.getByRole("group", { name: "at end goal rule" });
  const first = page.getByRole("group", { name: "during goal rule" }).first();
  await pointerDrag(
    page,
    end.getByLabel("Drag condition").first(),
    first.getByRole("button", { name: "AND", exact: true }).first(),
  );
  await expect(page.getByRole("alert")).toHaveText("outcome cannot be checked during the battle.");
  // Nothing moved, nothing was saved.
  await expect(end.getByRole("button", { name: /^Metric: outcome/ })).toHaveCount(1);
  expect(await savedWhens(page)).toBe("");
});

test("a group dropped inside itself goes back where it was", async ({ page }) => {
  await openDragRules(page);
  const nested = page.getByRole("group", { name: "nested condition group" });
  // Onto its own last condition: the rails of a group in flight stay shut,
  // and no other rail is within reach there.
  await pointerDrag(
    page,
    page.getByLabel("Drag group"),
    nested.getByRole("button", { name: /^Subject:/ }).last(),
  );
  await expect(nested.getByRole("group", { name: "Condition", exact: true })).toHaveCount(2);
  await expect(page.getByRole("group", { name: "nested condition group" })).toHaveCount(1);
  expect(await savedWhens(page)).toBe("");
});

test("a whole rule turns off: it stays, dimmed, and no longer counts", async ({ page }) => {
  await mockTauri(page, { overrides: { ...distinctHeroes(), store_get: store() } });
  await openRulesFace(page);
  // The at-end lane has a rule that counts, so its Otherwise answers the rest
  // — accept, for a goal saved before Otherwise was a pick.
  await expect(page.getByRole("button", { name: "Answer when no goal rule matched" })).toHaveText(
    "accept",
  );

  const row = page.getByRole("group", { name: "at end goal rule" });
  // The rule's menu (its head row's right-click) turns it off.
  await rightClickPick(page, row.getByText("IF", { exact: true }), "Turn this goal rule off");
  await expect.poll(async () => (await lastRules(page)).atEnd[0]).toMatchObject({ off: true });
  // Off, it says nothing: the lane reads as one without a rule.
  await expect(page.getByText("No goal rule → accept when won")).toBeVisible();

  // And back on, the key is gone rather than stored false.
  await row.getByRole("button", { name: "Turn this goal rule on" }).click();
  await expect.poll(async () => "off" in ((await lastRules(page)).atEnd[0] as object)).toBe(false);
});

test("a give-up rule can say no search, and its mark holds the row still", async ({ page }) => {
  await mockTauri(page, { overrides: { ...distinctHeroes(), store_get: store() } });
  await openRulesFace(page);
  const row = page.getByRole("group", { name: "during goal rule" });
  const before = await row.boundingBox();
  // The rule's menu: a give-up never looks for
  // better skill casts when it says so.
  await rightClickPick(page, row.getByText("IF", { exact: true }), "No search for this rule");
  await expect
    .poll(async () => (await lastRules(page)).during[0])
    .toMatchObject({
      noSearch: true,
    });
  await expect(row.getByLabel("No search")).toBeVisible();
  expect(await row.boundingBox()).toEqual(before);
  // And back: the key is gone rather than stored false.
  await rightClickPick(page, row.getByText("IF", { exact: true }), "Search for this rule");
  await expect
    .poll(async () => "noSearch" in ((await lastRules(page)).during[0] as object))
    .toBe(false);
});

test("a rule or a condition dragged onto the bar goes", async ({ page }) => {
  await openDragRules(page);
  const bin = page.getByTestId("drop-bin");
  await pointerDrag(page, page.getByLabel("Drag goal rule").first(), bin);
  await expect.poll(async () => (await lastRules(page))?.during.map((r) => r.id)).toEqual(["d2"]);

  const endTerms = DRAG_RULES.atEnd[0].cond.terms.length;
  await pointerDrag(
    page,
    page
      .getByRole("group", { name: "at end goal rule" })
      .first()
      .getByLabel("Drag condition")
      .first(),
    bin,
  );
  await expect
    .poll(async () => (await lastRules(page))?.atEnd[0].cond.terms.length)
    .toBe(endTerms - 1);
});

test("a goal rule's condition is kept as a template from the rule's menu", async ({ page }) => {
  await mockTauri(page, { overrides: { ...distinctHeroes(), store_get: store() } });
  await openRulesFace(page);
  const row = page.getByRole("group", { name: "during goal rule" });
  await rightClickPick(page, row.getByText("IF", { exact: true }), "Save as template");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Template name" }).fill("Seer down");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toBeHidden();
  // Any palette that adds a line now lists it.
  await row.getByRole("button", { name: "Add a line" }).first().click();
  const p = palette(page);
  await p.getByRole("menuitem", { name: "Templates" }).click();
  await expect(p.getByRole("menuitem", { name: /^Seer down/ })).toBeVisible();
});
