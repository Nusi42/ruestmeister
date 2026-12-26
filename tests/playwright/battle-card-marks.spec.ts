/**
 * TWO MARKS ON A BATTLE CARD. Each team's leader wears
 * the leader's flag, hung on her portrait so no card moves: board slot 0 (the
 * game's `LeaderHero`), and in Live Arena the leader the draft chose, as the
 * arena log keeps it — no flag where the log holds no draft for the fight. An enemy wearing nothing (a PvE stage's
 * champion) has no Gear cell; one of ours wearing nothing keeps hers.
 */
import { expect, test } from "./fixtures";
import { byArg, defaultConfigForTest, mockTauri } from "./tauri-mock";
import type { Page } from "./fixtures";

function unit(slot: number, name: string, player: boolean) {
  const id = player ? slot + 1 : slot + 11;
  return {
    slot,
    id,
    name,
    short_name: name,
    // Tens apart: the last digit is the grade (`baseTypeId`).
    type_id: 8250 + id * 10,
    level: 60,
    grade: 6,
    ascension: 0,
    owner_id: player ? 0 : 1,
    hp: 10_000,
    damage_taken: 0,
    turn_count: 0,
    turn_meter: 0,
    stats: { Health: 10_000, Speed: 150 },
    base_stats: {},
    skills: [],
    kit_skill_ids: [],
    status: [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

const ALLIES = [unit(0, "Lady Mikage", true), unit(1, "Kael", true)];
const ENEMIES = [unit(0, "Mountain King", false), unit(1, "Rotos", false)];
const naked = (u: ReturnType<typeof unit>, ally: boolean) => ({
  ally,
  type_id: u.type_id,
  inventory_hero_id: 0,
  pieces: [],
  masteries: [],
});

/** The board up at `stageId`, the recorder's fight `fight`, and the log. */
async function openBoard(page: Page, stageId: number, arenaLog: unknown = null) {
  await mockTauri(page, {
    overrides: {
      get_config: {
        ...defaultConfigForTest(),
        about: { seen_version: "1.2.3" },
      },
      battle_state: {
        in_battle: true,
        current_round: 1,
        current_turn: 1,
        active_hero_id: 1,
        active_hero_owner_id: 0,
        setup: {
          random_seed: 1,
          stage_id: stageId,
          multiplier: 1,
          engine_version: 1,
          warmup_random_count: null,
          builds: [...ALLIES.map((u) => naked(u, true)), ...ENEMIES.map((u) => naked(u, false))],
        },
        teams: [
          { index: 0, is_player: true, units: ALLIES },
          { index: 1, is_player: false, units: ENEMIES },
        ],
      },
      battle_trials: [],
      recorder_fights: [{ index: 0, key: FIGHT, started_ms: 1, turns: 1, opponent: "" }],
      ...(arenaLog ? { store_load_family: byArg("family", { arenaLog }) } : {}),
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
  await expect(page.getByText("Rotos")).toBeVisible();
}

const FIGHT = "fight-1";

/** Whose card each leader's flag is on: the first unit name met walking up. */
async function flagged(page: Page): Promise<string[]> {
  const names = [...ALLIES, ...ENEMIES].map((u) => u.name);
  const owners = await page.locator("[data-lead-flag]").evaluateAll(
    (els, all) =>
      els.map((el) => {
        for (let n: Element | null = el; n; n = n.parentElement) {
          const hit = all.find((name) => n!.textContent?.includes(name));
          if (hit) return hit;
        }
        return null;
      }),
    names,
  );
  return owners.map(String).sort();
}

test("each team's leader wears the flag; a naked enemy has no Gear cell", async ({ page }) => {
  // Dragon's Lair: PvE.
  await openBoard(page, 2069001);
  await expect(page.locator("[data-lead-flag]")).toHaveCount(2);
  expect(await flagged(page)).toEqual(["Lady Mikage", "Mountain King"]);
  // Ours wearing nothing shows nine empty slots; theirs shows no Gear cell.
  await expect(page.locator("[data-empty-slots]")).toHaveCount(ALLIES.length);
});

const LIVE_ARENA = 9019001;

test("in Live Arena the draft's leaders wear the flag, not slot 0", async ({ page }) => {
  const step = (ours: boolean, typeId: number) => ({
    kind: "lead",
    ours,
    heroId: 0,
    typeId,
    atMs: 0,
    by: null,
  });
  await openBoard(page, LIVE_ARENA, {
    battles: [
      {
        id: "la1",
        kind: "live",
        atMs: Date.now() - 60_000,
        enemyId: 1,
        enemyName: "Opponent",
        enemyTeams: [ENEMIES.map((u) => u.type_id)],
        enemyPower: 0,
        enemyAccountPower: 0,
        teams: [{ id: 1, name: "Live", champs: ALLIES.map((u) => u.type_id) }],
        myPower: 0,
        won: true,
        points: 9,
        rounds: [],
        fights: [{ key: FIGHT, turns: 1, quick: false, units: [], builds: [] }],
        chance: 0.5,
        tryN: 1,
        how: "auto",
        draft: {
          teamId: "t1",
          weFirst: true,
          steps: [step(true, ALLIES[1]!.type_id), step(false, ENEMIES[1]!.type_id)],
          calls: [],
          banned: null,
          leader: null,
          theirBan: null,
          theirLeader: null,
          picksByGame: 0,
        },
      },
    ],
    avoided: [],
    gems: [],
  });
  await expect(page.locator("[data-lead-flag]")).toHaveCount(2);
  expect(await flagged(page)).toEqual(["Kael", "Rotos"]);
});

test("a Live Arena fight the log has no draft for marks no leader", async ({ page }) => {
  await openBoard(page, LIVE_ARENA);
  await expect(page.locator("[data-lead-flag]")).toHaveCount(0);
});
