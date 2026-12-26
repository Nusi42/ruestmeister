/**
 * The Run and Record cards hold still while a run plays:
 * numbers that tick keep their width (a running time reads
 * "00m 05s", tabular digits), every row is laid out from the start — the
 * run's Time left used to arrive with its first estimate and push Last
 * tries down — and the cards say each thing on one row: the place with
 * the team's retries, Times beside Stop after misses.
 *
 * The spec starts a run that retries, mid-fight, and reads the boxes of the
 * Record card's rows and of Last tries while the page clock runs on: none
 * of them may move or change width.
 */
import { expect, test, type Locator, type Page } from "./fixtures";
import { afterCalls, heroRow, mockTauri, storeWithTeams, teamOf } from "./tauri-mock";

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

/** A goal rule makes the run one that retries: the Tries rows and Last tries. */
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

const box = async (l: Locator) => {
  const b = await l.boundingBox();
  return b && { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width) };
};

/** A rail row by its label: the row itself. */
const row = (page: Page, label: string) =>
  page.getByText(label, { exact: true }).locator("xpath=..");

async function start(page: Page) {
  await page.setViewportSize({ width: 1920, height: 1000 });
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
      battle_hud_input: afterCalls(
        1,
        { open: true, waiting: false, auto: false },
        { open: true, waiting: true, auto: false },
      ),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Teams" }).click();
  await page.getByTestId("play-press").click();
  await page.getByRole("button", { name: "Battle" }).click();
  await expect(page.getByTestId("last-tries-playing")).toBeVisible();
}

test("the Run card says the place and the retries on one row", async ({ page }) => {
  await start(page);
  const place = row(page, "Place · retries");
  await expect(place).toContainText("Retries at most 2 times");
  // Times and Stop after misses share one row.
  const times = await box(page.getByText("Times", { exact: true }));
  const misses = await box(page.getByText("Stop after misses", { exact: true }));
  expect(times && misses && Math.abs(times.y - misses.y)).toBe(0);
});

test("nothing on the Record card moves while the run plays on", async ({ page }) => {
  await start(page);
  // Every row stands from the start: Time left before it has an estimate.
  await expect(row(page, "Time left")).toBeVisible();
  const watched = [
    row(page, "Tries"),
    row(page, "Most often by"),
    row(page, "Time so far"),
    row(page, "Time left"),
    page.getByTestId("last-tries"),
    // The ticking value itself: a running time keeps its width.
    row(page, "Time so far").locator(":scope > *").last(),
  ];
  const before = await Promise.all(watched.map(box));
  for (let i = 0; i < 3; i += 1) {
    await page.clock.runFor(7_000);
    expect(await Promise.all(watched.map(box))).toEqual(before);
  }
  await expect(row(page, "Time so far")).toContainText(/^Time so far\d\dm \d\ds$/);
});
