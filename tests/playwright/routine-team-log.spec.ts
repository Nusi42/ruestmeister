/**
 * A TEAM STEP LOGS EACH BATTLE THE MOMENT IT IS OVER:
 * one line per battle — its team, its champions, how it ended,
 * how long it took — written while the step still plays, as a key leg's
 * are, never held back to the step's end.
 */
import { expect, test } from "./fixtures";
import { PLAYWRIGHT_TIMEOUTS } from "./timeouts";
import {
  ATHEL_DISTINCT,
  byArg,
  distinctHeroes,
  mockTauri,
  readInvokeLog,
  storeWithTeams,
  teamOf,
} from "./tauri-mock";
import { applyFamilyPatch, type FamilyPatch } from "../../src/familyPatch";
import { openPage } from "./nav";

// A dungeon: the one place a run can enter again for its next battle.
const PLACE = { t: "dungeon", region: "dragon", stage: 6, stageId: 2199001 };

function unit(id: number, typeId: number, ownerId: number, hp: number) {
  return {
    slot: id,
    id,
    name: "",
    short_name: "",
    type_id: typeId,
    level: 60,
    grade: 6,
    ascension: 0,
    owner_id: ownerId,
    hp,
    damage_taken: 0,
    turn_meter: 0,
    stats: { Health: 10_000 },
    base_stats: {},
    skills: [],
    status: [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

/** The fight's last board: our champion stands, the enemy is down. */
const WON_BOARD = {
  in_battle: true,
  current_round: 1,
  current_turn: 2,
  active_hero_id: 1,
  active_hero_owner_id: 0,
  teams: [
    { index: 0, is_player: true, units: [unit(1, 8730, 0, 10_000)] },
    { index: 1, is_player: false, units: [unit(9, 5000, 1, 0)] },
  ],
};

type SavedLegLog = {
  legs?: Record<string, { text: string; heroIds: number[]; won?: boolean | null }[]>;
  runs?: Record<string, unknown>;
};

test("a team step's battles are lines of its log, each written as it ends", async ({ page }) => {
  // A quick battle settles for 2 s before its result counts, and lines go
  // to the store in 2 s batches.
  test.setTimeout(PLAYWRIGHT_TIMEOUTS.realTimeSettles);
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams(
        { t1: teamOf([61], { name: "Farm", battle: { place: PLACE } }) },
        { athelTypeId: ATHEL_DISTINCT },
      ),
      store_load_family: byArg("family", {
        arenaLog: null,
        legLog: { legs: {} },
        routines: {
          list: [
            {
              id: "r1",
              name: "Farm",
              steps: [
                {
                  id: "s1",
                  k: "team",
                  teamId: "t1",
                  times: 2,
                  stopAfterMisses: 0,
                  how: { way: "quick", superRaid: false },
                  skipped: false,
                  gear: false,
                },
              ],
              cantStart: "skip",
              gemsPerDay: 0,
            },
          ],
          currentId: "r1",
        },
      }),
      place_gate: { open: true, level: null },
      // The recorder saw each fight end in a win.
      recorder_fights: [
        { index: 0, started_ms: Date.now() - 5_000, turns: 2, opponent: "", won: true },
      ],
      recorder_snapshot: WON_BOARD,
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  await page.getByRole("button", { name: "Play", exact: true }).click();

  // The log as each write left it: a whole save, then the changes after it
  // (`store_patch_family` sends only what changed).
  const saves = async () => {
    const out: SavedLegLog[] = [];
    let doc: SavedLegLog | null = null;
    for (const c of await readInvokeLog(page)) {
      if (c.args?.family !== "legLog") continue;
      if (c.command === "store_save_family") doc = c.args.value as SavedLegLog;
      else if (c.command === "store_patch_family" && doc)
        doc = applyFamilyPatch(doc, c.args.patch as FamilyPatch);
      else continue;
      out.push(doc);
    }
    return out;
  };
  const battles = (l: SavedLegLog) => (l.legs?.s1 ?? []).filter((x) => "won" in x);
  // The run is over once its record is stored.
  await expect
    .poll(async () => (await saves()).some((l) => l.runs?.r1 != null), { timeout: 45_000 })
    .toBe(true);
  const all = await saves();
  // Both battles logged, each as its team with its champions, and won.
  const last = all[all.length - 1]!;
  // The team's name is marked as a name (`markName`: invisible isolates).
  expect(battles(last).map((x) => [x.text, x.heroIds, x.won])).toEqual([
    ["\u2068Farm\u2069", [61], true],
    ["\u2068Farm\u2069", [61], true],
  ]);
  // The first was stored on its own, before the second battle ended and
  // before the run did: per battle, not at the end. Not a race: the batch
  // takes the first line 2 s after its battle (LEG_LOG_FLUSH_MS), and the
  // next quick battle cannot end sooner than its own 2 s settle
  // (QUICK_SETTLE_MS) after the re-entry.
  expect(all.some((l) => battles(l).length === 1 && l.runs?.r1 == null)).toBe(true);
});

test("the same battle again and again is one fold of Today, opened by a click", async ({
  page,
}) => {
  // Three battles of one team in a row, a gear note after each, and one
  // battle of another team after them.
  const at = Date.now() - 60_000;
  const line = (i: number, text: string, heroIds: number[]) => [
    { atMs: at + i * 2_000, text, heroIds, won: i !== 1, battleMs: 15_000, turns: 4 },
    { atMs: at + i * 2_000 + 1_000, text: "New gear: 0 upgraded, 1 sold.", heroIds: [] },
  ];
  await mockTauri(page, {
    overrides: {
      ...distinctHeroes(),
      store_get: storeWithTeams(
        { t1: teamOf([61], { name: "Farm", battle: { place: PLACE } }) },
        { athelTypeId: ATHEL_DISTINCT },
      ),
      store_load_family: byArg("family", {
        arenaLog: null,
        legLog: {
          legs: {
            s1: [
              ...line(0, "Den 10", [61]),
              ...line(1, "Den 10", [61]),
              ...line(2, "Den 10", [61]),
              ...line(3, "Den 11", [61]),
            ],
          },
        },
        routines: {
          list: [
            {
              id: "r1",
              name: "Farm",
              steps: [
                {
                  id: "s1",
                  k: "team",
                  teamId: "t1",
                  times: 0,
                  stopAfterMisses: 0,
                  how: { way: "auto", superRaid: false },
                  skipped: false,
                  gear: false,
                },
              ],
              cantStart: "skip",
              gemsPerDay: 0,
            },
          ],
          currentId: "r1",
        },
      }),
    },
  });
  await page.goto("/");
  await openPage(page, "Routine");
  const log = page.getByTestId("leg-log");
  const fold = log.getByTestId("leg-log-fold");
  // One fold for the three, with its count; the other stage's battle and
  // its note stand on their own.
  await expect(fold).toHaveCount(1);
  await expect(fold).toContainText("Den 10");
  await expect(fold.getByRole("img", { name: "3 battles, 2 won", exact: true })).toBeVisible();
  // Its count says how they ended: no mark of one battle on it.
  await expect(log.getByLabel("Won", { exact: true })).not.toHaveCount(0);
  await expect(fold.getByLabel("Won", { exact: true })).toHaveCount(0);
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  await expect(log.getByText("Den 11")).toHaveCount(1);
  await expect(log.getByText("New gear: 0 upgraded, 1 sold.")).toHaveCount(1);
  // Opened, it shows each battle and each note under it.
  await fold.click();
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await expect(log.getByText("New gear: 0 upgraded, 1 sold.")).toHaveCount(4);
  await expect(log.getByText("Den 10")).toHaveCount(4);
});
