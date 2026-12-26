/**
 * The Teams page's TEAM tab — the field (teams merged into teams):
 * champions are added through the one champion picker (the
 * Add button, or an empty slot), slots are tiles that move, and every drag
 * has a menu or key twin — which is what these drive. One spec exercises the
 * pointer drag itself; the tabs and the inline
 * problem badges live here too. The structural truth is read back from the
 * mocked `store_save_teams`: a team carries its fight.
 */
import { expect, test } from "./fixtures";
import { acceptConfirm, declineConfirm } from "./confirm";
import { pointerDrag } from "./drag";
import { planSide } from "./plan-sides";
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

const KAEL = 1001;
const ATHEL = ATHEL_DISTINCT;
/** The fixture account's owned copies. */
const KAEL_ID = 60;
const ATHEL_ID = 61;
const NAME: Record<number, string> = { [KAEL_ID]: "Kael", [ATHEL_ID]: "Athel" };

function store(team: Record<string, unknown> = {}) {
  return storeWithTeams(
    { t1: teamOf([KAEL_ID, ATHEL_ID], { name: "Pair", ...team }) },
    { athelTypeId: ATHEL },
  );
}

/** A slot or pool tile — dnd-kit makes it a button named after the champion. */
function tile(page: Parameters<typeof readInvokeLog>[0], name: string) {
  return page.getByRole("button", { name, exact: true });
}

/** The team the page last saved, as the backend received it. */
async function lastSaved(page: Parameters<typeof readInvokeLog>[0]) {
  const calls = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams");
  const teams = calls.at(-1)?.args?.teams as {
    teams: Record<
      string,
      { order: number[]; battle: { plan: { kind: string }[]; battleGoal: { during: unknown[] } } }
    >;
  };
  return teams?.teams.t1;
}
const fieldNames = (team: { order: number[] } | undefined) => team?.order.map((id) => NAME[id]);

async function openTeam(page: Parameters<typeof readInvokeLog>[0]) {
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(tile(page, "Kael")).toBeVisible();
}

test("Add champions… opens the picker; a tick lands in the next slot", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams({ t1: teamOf([], { name: "Empty" }) }, { athelTypeId: ATHEL }),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(page.getByText("0 / 5")).toBeVisible();

  // No roster pane: the picker is a dialog, and it is the champ table.
  await page.getByRole("button", { name: "Add champions…" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText(/\d+ (of \d+ )?champions/)).toBeVisible();
  await dialog.getByText("Kael", { exact: false }).first().click();
  await dialog.getByRole("button", { name: /Add to team/ }).click();

  // The champion now sits in slot 1 as a tile.
  await expect(tile(page, "Kael")).toBeVisible();
  await expect(page.getByText("1 / 5")).toBeVisible();
  expect((await lastSaved(page))?.order).toEqual([KAEL_ID]);
});

test("an empty slot opens the same picker", async ({ page }) => {
  await mockTauri(page, { overrides: { ...distinctHeroes(), store_get: store() } });
  await openTeam(page);
  await page.getByText("empty").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("a tile moves by menu", async ({ page }) => {
  await mockTauri(page, { overrides: { ...distinctHeroes(), store_get: store() } });
  await openTeam(page);

  // Right-click = the drag's menu twin.
  await tile(page, "Athel").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move left" }).click();
  expect(fieldNames(await lastSaved(page))).toEqual(["Athel", "Kael"]);
});

test("a tile's menu opens the plan tab soloed on that champion", async ({ page }) => {
  // Kael has one cast in the team tree; Athel is never named.
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: store({
        battle: {
          plan: [
            {
              kind: "cast",
              id: "c1",
              champ: { type_id: KAEL, name: "Kael" },
              skill: 10011,
              target: { t: "gameDefault" },
            },
          ],
        },
      }),
      hero_kit: byArg("typeId", {
        [KAEL]: [{ typeId: 10011, name: "Slash", cooldown: 0, form: 1, side: "enemy" }],
      }),
    },
  });
  await openTeam(page);
  await expect(page.getByText("2 / 5")).toBeVisible();

  // The tile's MENU is the door. It opens the Battle
  // plan tab with only this champion's tiles shown in the kit rail.
  await tile(page, "Kael").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Skill priorities for Kael" }).click();
  await expect(page.getByRole("group", { name: "CAST skill priority" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add Slash" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Show Athel's skill priorities" })).toBeVisible();
});

test("Alt+arrow on a focused slot swaps it with its neighbour", async ({ page }) => {
  await mockTauri(page, { overrides: { ...distinctHeroes(), store_get: store() } });
  await openTeam(page);

  await tile(page, "Kael").focus();
  await page.keyboard.press("Alt+ArrowRight");
  expect(fieldNames(await lastSaved(page))).toEqual(["Athel", "Kael"]);
});

test("dragging a slot tile onto another swaps them", async ({ page }) => {
  await mockTauri(page, { overrides: { ...distinctHeroes(), store_get: store() } });
  await openTeam(page);

  const from = await tile(page, "Athel").boundingBox();
  const to = await tile(page, "Kael").boundingBox();
  if (!from || !to) throw new Error("tiles not laid out");
  // dnd-kit's pointer sensor arms after a few px of travel, so the drag is
  // a down, a nudge, the move, and the release.
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2);
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
  await page.mouse.up();

  await expect.poll(async () => fieldNames(await lastSaved(page))).toEqual(["Athel", "Kael"]);
});

/** Three on the field — with two, an insert and a swap read the same. */
const GALEK_ID = 62;
const GALEK = 1003;
const TRIO_NAME: Record<number, string> = { ...NAME, [GALEK_ID]: "Galek" };
const trioNames = (team: { order: number[] } | undefined) => team?.order.map((id) => TRIO_NAME[id]);
function trio(team: Record<string, unknown> = {}) {
  return {
    ...distinctHeroes(),
    hero_search: [
      heroRow(KAEL, "Kael", "Dark Elves", "magic", "rare"),
      heroRow(ATHEL, "Athel", "Banner Lords", "force", "rare"),
      heroRow(GALEK, "Galek", "Orcs", "magic", "rare"),
    ],
    store_get: storeWithTeams(
      { t1: teamOf([KAEL_ID, ATHEL_ID, GALEK_ID], { name: "Trio", ...team }) },
      { athelTypeId: ATHEL, champions: [{ id: GALEK_ID, typeId: GALEK, name: "Galek" }] },
    ),
  };
}

test("dragging a tile BETWEEN two others inserts it, and the field never shifts", async ({
  page,
}) => {
  await mockTauri(page, { overrides: trio() });
  await openTeam(page);

  const from = await tile(page, "Galek").boundingBox();
  const kael = await tile(page, "Kael").boundingBox();
  const athel = await tile(page, "Athel").boundingBox();
  if (!from || !kael || !athel) throw new Error("tiles not laid out");
  // The middle of the gap between Kael and Athel.
  const gapX = (kael.x + kael.width + athel.x) / 2;
  const y = kael.y + kael.height / 2;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2);
  await page.mouse.move(gapX, y, { steps: 8 });
  // The gap lights while the drag would land there — and lighting it moves
  // nothing: the zone is an overlay, not a sibling in the row.
  await expect(page.getByTestId("field-insert-line")).toBeVisible();
  expect(await tile(page, "Athel").boundingBox()).toEqual(athel);
  await page.mouse.up();

  // Inserted: Athel and everyone after shift. A swap would read Kael, Galek,
  // Athel too with three — so the second drag tells them apart.
  await expect
    .poll(async () => trioNames(await lastSaved(page)))
    .toEqual(["Kael", "Galek", "Athel"]);
  // The save lands before the row redraws: wait for the tiles themselves to
  // stand in the new order, or the boxes read below are the old places and
  // the second drag drops on Kael's middle (a swap) instead of the gap.
  // In order is not enough: the tiles slide into their places, and a box read
  // mid-slide puts the gap on Kael's tile. Settled = the same boxes twice.
  const xOf = async (name: string) => (await tile(page, name).boundingBox())?.x ?? NaN;
  let before = "";
  await expect
    .poll(async () => {
      const xs = [await xOf("Kael"), await xOf("Galek"), await xOf("Athel")];
      const now = JSON.stringify(xs);
      const still = now === before;
      before = now;
      return still && xs[0]! < xs[1]! && xs[1]! < xs[2]!;
    })
    .toBe(true);

  const last = await tile(page, "Athel").boundingBox();
  const first = await tile(page, "Kael").boundingBox();
  if (!last || !first) throw new Error("tiles not laid out");
  await page.mouse.move(last.x + last.width / 2, last.y + last.height / 2);
  await page.mouse.down();
  await page.mouse.move(last.x + last.width / 2 + 12, last.y + last.height / 2);
  // The row's opening gap: the first tile's left edge.
  await page.mouse.move(first.x + 2, y, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => trioNames(await lastSaved(page)))
    .toEqual(["Athel", "Kael", "Galek"]);
});

test("the gaps beside the dragged tile stay dark, and its middle still swaps", async ({ page }) => {
  await mockTauri(page, { overrides: trio() });
  await openTeam(page);

  const kael = await tile(page, "Kael").boundingBox();
  const athel = await tile(page, "Athel").boundingBox();
  const galek = await tile(page, "Galek").boundingBox();
  if (!kael || !athel || !galek) throw new Error("tiles not laid out");
  const y = kael.y + kael.height / 2;
  await page.mouse.move(kael.x + kael.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(kael.x + kael.width / 2 + 12, y);
  // Kael's own trailing gap: dropping there would change nothing.
  await page.mouse.move((kael.x + kael.width + athel.x) / 2, y, { steps: 8 });
  await expect(page.getByTestId("field-insert-line")).toHaveCount(0);
  // On to Galek's middle: a swap, first with last.
  await page.mouse.move(galek.x + galek.width / 2, y, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () => trioNames(await lastSaved(page)))
    .toEqual(["Galek", "Athel", "Kael"]);
});

test("a team that fights nowhere inserts BETWEEN two members too", async ({ page }) => {
  await mockTauri(page, { overrides: trio() });
  await openTeam(page);
  await page.getByRole("button", { name: "Nowhere" }).click();
  await expect(page.getByText("Reserves", { exact: true })).toBeVisible();

  const from = await tile(page, "Galek").boundingBox();
  const kael = await tile(page, "Kael").boundingBox();
  const athel = await tile(page, "Athel").boundingBox();
  if (!from || !kael || !athel) throw new Error("tiles not laid out");
  const y = kael.y + kael.height / 2;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2);
  await page.mouse.move((kael.x + kael.width + athel.x) / 2, y, { steps: 8 });
  await expect(page.getByTestId("field-insert-line")).toBeVisible();
  await page.mouse.up();
  await expect
    .poll(async () => trioNames(await lastSaved(page)))
    .toEqual(["Kael", "Galek", "Athel"]);
});

test("the first fielded champion wears the leads mark, and Move first puts one there", async ({
  page,
}) => {
  await mockTauri(page, { overrides: trio() });
  await openTeam(page);

  // One mark, on the first tile.
  const mark = page.getByRole("img", { name: "Leads the team" });
  await expect(mark).toHaveCount(1);
  const kael = await tile(page, "Kael").boundingBox();
  const at = await mark.boundingBox();
  if (!kael || !at) throw new Error("mark not laid out");
  expect(at.x).toBeGreaterThanOrEqual(kael.x);
  expect(at.x + at.width).toBeLessThanOrEqual(kael.x + kael.width);
  // Its hover says what leading means.
  await mark.hover();
  await expect(page.getByRole("tooltip")).toContainText("The team gets their aura.");

  // The insert's menu twin: the last member to the front, the rest one back.
  await tile(page, "Galek").click({ button: "right" });
  await page.getByRole("menuitem", { name: /Move first/ }).click();
  expect(trioNames(await lastSaved(page))).toEqual(["Galek", "Kael", "Athel"]);
  // …and the mark went with the slot, not with the champion.
  const galek = await tile(page, "Galek").boundingBox();
  const moved = await mark.boundingBox();
  if (!galek || !moved) throw new Error("mark not laid out");
  expect(moved.x).toBeGreaterThanOrEqual(galek.x);
  expect(moved.x + moved.width).toBeLessThanOrEqual(galek.x + galek.width);

  // The key twin.
  await tile(page, "Athel").focus();
  await page.keyboard.press("Alt+Home");
  expect(trioNames(await lastSaved(page))).toEqual(["Athel", "Galek", "Kael"]);
});

test("the tabs switch in place and edit one team", async ({ page }) => {
  await mockTauri(page, { overrides: { ...distinctHeroes(), store_get: store() } });
  await openTeam(page);

  // The plan tab: add an A1 step from the kit rail — it lands on the TEAM.
  await page.getByRole("tab", { name: "Battle plan" }).click();
  await page.getByRole("button", { name: "Add use A1 — whoever is acting" }).click();
  await expect(page.getByRole("group", { name: "A1 skill priority" })).toBeVisible();
  let saved = await lastSaved(page);
  expect(saved?.battle.plan.map((n) => n.kind)).toEqual(["a1"]);

  // The goal, on the same tab, takes the steps' place beside the Moves
  // card: the two lanes.
  await planSide(page, "Battle goal").click();
  await expect(page.getByRole("group", { name: "A1 skill priority" })).toHaveCount(0);
  await expect(page.getByText("Give up early")).toBeVisible();
  await page.getByRole("button", { name: "Add a goal rule during the battle" }).click();
  saved = await lastSaved(page);
  expect(saved?.battle.battleGoal.during).toHaveLength(1);

  // Back on the Team tab, the same team: both edits stayed with it.
  await page.getByRole("tablist", { name: "Team tabs" }).getByRole("tab", { name: "Team" }).click();
  await expect(tile(page, "Kael")).toBeVisible();
  saved = await lastSaved(page);
  expect(saved?.battle.plan.map((n) => n.kind)).toEqual(["a1"]);
  expect(saved?.battle.battleGoal.during).toHaveLength(1);
});

test("a champion the plan names but nobody fields raises nothing: no chip, no dialog", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams(
        {
          t1: teamOf([ATHEL_ID], {
            name: "Wrong",
            battle: {
              plan: [
                {
                  kind: "cast",
                  id: "c1",
                  champ: { type_id: KAEL, name: "Kael" },
                  skill: 10011,
                  target: { t: "gameDefault" },
                },
              ],
            },
          }),
        },
        { athelTypeId: ATHEL },
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await expect(page.getByText("Wrong").first()).toBeVisible();
  await expect(page.getByText(/acts in the plan/)).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the goal card reads the rules at a glance and opens the plan tab", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: store({
        battle: {
          battleGoal: {
            during: [],
            atEnd: [
              {
                id: "e1",
                cond: {
                  t: "group",
                  id: "g1",
                  op: "and",
                  terms: [
                    {
                      t: "cond",
                      id: "c1",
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
          },
        },
      }),
    },
  });
  await openTeam(page);
  await expect(page.getByText(/→ retry/)).toBeVisible();
  await expect(page.getByText("retries at most 2 times · then accept")).toBeVisible();
  await page.getByText("retries at most 2 times · then accept").click();
  await expect(
    page.getByRole("button", { name: "Add a goal rule for the result screen" }),
  ).toBeVisible();
});

test("a plan that is driving keeps its Stop while the goal is shown", async ({ page }) => {
  await mockTauri(page, { overrides: { ...distinctHeroes(), store_get: store() } });
  await openTeam(page);
  await page.getByRole("tab", { name: "Battle plan" }).click();

  // Driving stands on both sides: armed from the goal, too. With no battle
  // it starts the team's run, whose Stop is the header's — the drive's is the
  // plan toolbar's, the last one.
  const stops = page.getByRole("button", { name: "Stop", exact: true });
  await planSide(page, "Battle goal").click();
  await page.getByRole("button", { name: "Drive until you click “Stop”" }).click();
  await expect(stops).toHaveCount(2);

  // Looking at the goal neither stops it nor hides the way to stop it.
  await planSide(page, "Battle goal").click();
  await expect(stops).toHaveCount(2);
  await stops.last().click();
  // The drive is off; the run it started stays, held.
  await expect(stops).toHaveCount(1);
  await planSide(page, "Skill priorities").click();
  await expect(page.getByRole("button", { name: "Drive until you click “Stop”" })).toBeVisible();
});

test("a battle turn reached hands the turn back, and Drive goes back to until you click Stop", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: store(),
      // Our turn is up on battle turn 20 — well past the stop.
      in_battle: true,
      battle_hud_input: { open: true, waiting: true, auto: false },
      battle_state: {
        in_battle: true,
        current_round: 2,
        current_turn: 19,
        active_hero_id: 1,
        active_hero_owner_id: 0,
        teams: [
          { is_player: true, units: [{ id: 1, owner_id: 0, turn_count: 4 }] },
          { is_player: false, units: [{ id: 9, owner_id: 0, turn_count: 3 }] },
        ],
      },
    },
  });
  await openTeam(page);
  await page.getByRole("tab", { name: "Battle plan" }).click();
  await page.getByRole("button", { name: "Where driving stops" }).click();
  await page
    .getByRole("menuitem", { name: /At battle turn/ })
    .getByRole("spinbutton")
    .fill("12");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Drive until battle turn 12" }).click();

  await expect(page.getByRole("button", { name: "Drive until you click “Stop”" })).toBeVisible();
  const log = await readInvokeLog(page);
  expect(log.some((c) => /^battle_(flick_auto|cast)$/.test(c.command))).toBe(false);
});

test("typing a stop's number chooses it, the Drive button names it, and drives to it", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...distinctHeroes(), store_get: store() } });
  await openTeam(page);
  await page.getByRole("tab", { name: "Battle plan" }).click();

  // The press wears its stop: nobody could tell the menu set it up while the
  // stop lived in the hover alone.
  await expect(page.getByRole("button", { name: "Drive until you click “Stop”" })).toHaveText(
    "until you click “Stop”",
  );
  // The menu only chooses: typing the number picks the row, nothing drives.
  // Its heading begins the sentence each row ends.
  await page.getByRole("button", { name: "Where driving stops" }).click();
  await expect(page.getByText("Driving stops", { exact: true })).toBeVisible();
  const row = page.getByRole("menuitem", { name: /After enemy turn/ });
  await row.getByRole("spinbutton").fill("6");
  await expect(row).toContainText("You play the allied turn after enemy turn 6.");
  await page.keyboard.press("Escape");
  await expect(page.getByText(/^running/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Drive until enemy turn 6" })).toHaveText(
    "to enemy turn 6",
  );

  await page.getByRole("button", { name: "Drive until enemy turn 6" }).click();
  // With no battle, Drive starts the team's run (its Stop is in the page's
  // header); the drive's own Stop is the plan toolbar's, the last one.
  const driveStop = page.getByRole("button", { name: "Stop", exact: true }).last();
  await driveStop.hover();
  await expect(page.getByText("running · to enemy turn 6")).toBeVisible();
  await driveStop.click();
  await expect(page.getByRole("button", { name: "Drive until enemy turn 6" })).toBeVisible();
});

test("a team that fights nowhere has one members card and still a battle plan", async ({
  page,
}) => {
  await mockTauri(page, { overrides: { ...distinctHeroes(), store_get: store() } });
  await openTeam(page);
  await expect(page.getByText("Battle goal", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Nowhere" }).click();
  await expect(page.getByText("Battle goal", { exact: true })).toHaveCount(0);
  await expect(page.getByText("Reserves", { exact: true })).toBeVisible();
  await expect(page.getByText("empty")).toHaveCount(0);
  // Every team has a battle plan: Play plays the
  // picker the game has open, with nowhere of its own to enter.
  await expect(page.getByRole("tab", { name: "Battle plan" })).toHaveCount(1);
  const saved = (await readInvokeLog(page)).filter((c) => c.command === "store_save_teams").at(-1)
    ?.args?.teams as { teams: Record<string, { battle: { place: unknown } }> };
  expect(saved.teams.t1.battle.place).toBeNull();
});

test("Drive one turn with only a picker open starts the battle in manual and casts nothing", async ({
  page,
}) => {
  await mockTauri(page, {
    overrides: { ...distinctHeroes(), store_get: store(), in_battle: false, picker_open: true },
  });
  await openTeam(page);
  await page.getByRole("tab", { name: "Battle plan" }).click();
  await page.getByRole("button", { name: "Drive one turn" }).click();

  // Starting the battle IS the one step: turn 1 is the next press's.
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "test_battle"))
    .toBe(true);
  // The start was the step: the drive is over, its press back.
  await expect(page.getByRole("button", { name: "Drive one turn" })).toBeVisible();
  // A battle we start is a run: Play's slot holds the
  // run's presses, held at its first turn.
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible();
  const log = await readInvokeLog(page);
  const start = log.find((c) => c.command === "test_battle");
  expect(start?.args?.switches).toMatchObject({ auto: false, quick: false });
  expect(log.some((c) => /^battle_(flick_auto|cast)$/.test(c.command))).toBe(false);
});

test("Drive with no battle and no picker opens the team's place first", async ({ page }) => {
  await mockTauri(page, {
    overrides: { ...distinctHeroes(), store_get: store(), in_battle: false, picker_open: false },
  });
  await openTeam(page);
  await page.getByRole("tab", { name: "Battle plan" }).click();
  // Live: it opens the place as Play does, fields the
  // team there and starts in manual — so nothing is started yet here.
  const once = page.getByRole("button", { name: "Drive one turn" });
  await expect(once).toBeEnabled();
  await once.click();
  await expect
    .poll(async () => (await readInvokeLog(page)).some((c) => c.command === "open_place"))
    .toBe(true);
  expect((await readInvokeLog(page)).some((c) => c.command === "test_battle")).toBe(false);
});

// THE POOL'S EDGES: a pool tile dragged to the
// pool's front or into the open space past its last tile used to land
// nowhere — the front had no insert zone (its order index is the field's
// end gap), and the open space ignored a pool member.
test("a pool tile moves to the pool's front and to its end", async ({ page }) => {
  const extra = [0, 1, 2, 3].map((i) => ({
    id: 100 + i,
    typeId: 5000 + i * 10,
    name: `Extra ${i}`,
  }));
  await page.setViewportSize({ width: 1700, height: 1200 });
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      hero_search: [
        heroRow(KAEL, "Kael", "Dark Elves", "magic", "rare"),
        heroRow(ATHEL, "Athel", "Banner Lords", "force", "rare"),
        ...extra.map((c) => heroRow(c.typeId, c.name, "Orcs", "magic", "rare")),
      ],
      store_get: storeWithTeams(
        {
          t1: teamOf([KAEL_ID, ATHEL_ID, ...extra.map((c) => c.id)], {
            name: "Crew",
            battle: { place: { t: "arena", max_team_power: null } },
          }),
        },
        { athelTypeId: ATHEL, champions: extra },
      ),
    },
  });
  await openTeam(page);
  const names = (team: { order: number[] } | undefined) =>
    team?.order.map((id) => NAME[id] ?? `Extra ${id - 100}`);
  const drag = async (name: string, x: number, y: number) => {
    const from = (await tile(page, name).boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2);
    await page.mouse.move(x, y, { steps: 8 });
    await page.mouse.move(x + 1, y);
  };

  // The field holds four (Kael, Athel, Extra 0, Extra 1); the pool, two.
  // The pool's last let go just left of its first tile: an insert in front
  // (the row's front reaches out past its edge, as far as a seam does).
  const first = (await tile(page, "Extra 2").boundingBox())!;
  await drag("Extra 3", first.x - 4, first.y + first.height / 2);
  await expect(page.getByTestId("field-insert-line")).toBeVisible();
  await page.mouse.up();
  await expect
    .poll(async () => names(await lastSaved(page)))
    .toEqual(["Kael", "Athel", "Extra 0", "Extra 1", "Extra 3", "Extra 2"]);

  // The pool's first into the open space past its last tile: to the end.
  const last = (await tile(page, "Extra 2").boundingBox())!;
  await drag("Extra 3", last.x + last.width * 3, last.y + last.height / 2);
  await page.mouse.up();
  await expect
    .poll(async () => names(await lastSaved(page)))
    .toEqual(["Kael", "Athel", "Extra 0", "Extra 1", "Extra 2", "Extra 3"]);
});

test("a member dragged onto the bar leaves the team, after asking", async ({ page }) => {
  await mockTauri(page, { overrides: { ...distinctHeroes(), store_get: store() } });
  await openTeam(page);
  // The bar floats at the window's foot only while a member is in flight.
  const bin = page.getByTestId("drop-bin");
  await expect(bin).toHaveCount(0);

  await pointerDrag(page, tile(page, "Kael"), bin);
  await declineConfirm(page);
  await expect(tile(page, "Kael")).toBeVisible();

  await pointerDrag(page, tile(page, "Kael"), bin);
  await acceptConfirm(page, "Remove");
  await expect(tile(page, "Kael")).toHaveCount(0);
  await expect.poll(async () => fieldNames(await lastSaved(page))).toEqual(["Athel"]);
});

test("the bar takes a champion while the page scrolls under it", async ({ page }) => {
  // Short enough that the page scrolls, and the pointer rests on the bar
  // while auto-scroll runs: the bar is fixed, so it must still be the drop
  // (the scrolled page read the pointer elsewhere).
  await page.setViewportSize({ width: 1280, height: 480 });
  await mockTauri(page, { overrides: { ...distinctHeroes(), store_get: store() } });
  await openTeam(page);
  await pointerDrag(page, tile(page, "Kael"), page.getByTestId("drop-bin"), 800);
  await acceptConfirm(page, "Remove");
  await expect.poll(async () => fieldNames(await lastSaved(page))).toEqual(["Athel"]);
});
