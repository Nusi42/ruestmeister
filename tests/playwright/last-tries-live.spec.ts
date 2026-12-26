/**
 * Last tries shows the try AT WORK as it goes, not
 * only once a try has ended: while the battle is played, a live top row
 * names it Playing, with the damage our side has dealt so far, the damage
 * per battle turn and the turn that is up. Before this, the list stayed
 * hidden until the first try ended — minutes of a long fight with nothing
 * to read.
 */
import { expect, test } from "./fixtures";
import { afterCalls, heroRow, mockTauri, storeWithTeams, teamOf } from "./tauri-mock";

// The app's own windows are waited out on the page clock, not slept through.
test.use({ pageClock: true });

const SENNA = 8730;
const BALAR = 8640;
const SENNA_ID = 70;
const BALAR_ID = 71;

function unit(id: number, typeId: number, name: string, ownerId: number, taken = 0) {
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
    hp: 1_000_000,
    damage_taken: taken,
    turn_meter: 0,
    stats: { Health: 1_000_000 },
    base_stats: {},
    skills: [],
    status: [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

/** Battle turn 4, Balar is up, and the enemy has taken 40,000 so far. */
const MID_FIGHT = {
  in_battle: true,
  current_round: 2,
  current_turn: 4,
  active_hero_id: 2,
  active_hero_owner_id: 0,
  teams: [
    {
      is_player: true,
      units: [unit(1, SENNA, "Senna Amberheart", 0), unit(2, BALAR, "Balar the Lost", 0)],
    },
    { is_player: false, units: [unit(9, 5000, "Chimera", 1, 40_000)] },
  ],
};

const BALAR_PLAN = [
  {
    kind: "cast",
    id: "c1",
    champ: { type_id: BALAR, name: "Balar the Lost" },
    skill: 886401,
    target: { t: "gameDefault" },
  },
];

/** Any goal rule makes the run one that retries, which is what lists tries. */
const RETRY_ON_LOSS = {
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
};

test("the try being played has a live row in Last tries before any try ends", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      store_get: storeWithTeams(
        {
          t1: teamOf([SENNA_ID, BALAR_ID], {
            name: "Chimera Balar",
            battle: { plan: BALAR_PLAN, battleGoal: RETRY_ON_LOSS },
          }),
        },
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
      battle_state: MID_FIGHT,
      // The fight is on and stays on; our turn comes up after a poll.
      battle_hud_input: afterCalls(
        1,
        { open: true, waiting: false, auto: false },
        { open: true, waiting: true, auto: false },
      ),
    },
  });
  // Wide enough for the Run and Record cards beside the board.
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByTestId("play-press").click();
  await page.getByRole("button", { name: "Battle" }).click();

  const row = page.getByTestId("last-tries-playing");
  await expect(row).toBeVisible();
  // When · Damage · Per turn · Turn · Battle goal: 40,000 over 4 turns.
  await expect(row.locator("td")).toHaveText(["Playing", "40.0k", "10.0k", "4", "—"]);
  // No try has ended: the live row is the list's only row.
  await expect(page.getByTestId("last-tries").locator("tbody tr")).toHaveCount(1);
});
