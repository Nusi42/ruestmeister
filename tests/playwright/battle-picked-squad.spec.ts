/**
 * Between fights, the Battle page shows WHO is standing in the game's own
 * champion picker, with what they wear.
 *
 * The page said only "No live battle." — true and useless: the squad is
 * already chosen in game and the one screen named after battles could not
 * name it. Live reads the picker (`picker_squad`, the same poll the seed menu
 * uses) and draws each champion as the roster's own card, so the stats come
 * from the account rather than from a fight that has not started.
 *
 * LIVE only, and only while no fight runs: a reviewed turn is a record and the
 * picker is now, so the block must never sit beside a board.
 */
import { expect, test, type Page } from "./fixtures";
import { viewPastBattle } from "./picker";
import { DEFAULT_RESPONSES, mockTauri, openingRow } from "./tauri-mock";

/** The mock roster is Kael (roster id 60) and Athel (61) — the picker answers
 *  in that same hero-id space, which is why these are 60/61 and not type ids. */
const SQUAD = [60, 61];

/** Stage ids resolved against this build's own corpus (`stages.json`), so a
 *  case says what it means rather than hoping an id lands somewhere:
 *
 *  · 5092021 — Faction Wars, Demonspawn Crypt, Hard 21. Its area (`Fractions`)
 *    is the whole scope of the `FactionWar` Observatory row, so it HAS area
 *    bonuses. Read off the live game, which is why it is this one.
 *  · 2069001 — Dragon's Lair 1, Observatory row `DragonsLair`: the case the
 *    picker's dialog NAME could never answer, since one dungeon picker serves
 *    six different rows.
 *  · 1011001 — campaign, Region 1 Normal 1. No Observatory row covers the
 *    Story area at all, so there is nothing to add and nothing to show. */
const FACTION_WARS_HARD_21 = 5092021;
const DRAGONS_LAIR_1 = 2069001;
const CAMPAIGN_1 = 1011001;

/** Her own sheet, so the cards have numbers to add a bonus TO. Without a
 *  captured sheet `currentTotals` is null and the card draws "no stat capture
 *  yet" instead of a grid — which is what the default fixture does. */
const SHEET = { Health: 1000, Attack: 500, Defence: 400, Speed: 100 };

/** Level 5 on three tracks of the Faction Wars row. The per-level tables are
 *  the game's own (`area-bonuses.json`): Health is a PERCENT track at
 *  0.02/level, so level 5 is +10% (1000 → 1100), while Speed is FLAT at
 *  2/level, so level 5 is +10 points (100 → 110). One of each on purpose — the
 *  two compose differently, and a percent track read as flat is the bug this
 *  would catch. Ignore DEF is the track with no sheet axis (0.02/level, so
 *  +10%): it adds to her own fraction the way the solver folds it. */
const LEVELS = { FactionWar: { Health: 5, Speed: 5, IgnoreDefence: 5 } };

/** `store_get` carrying both halves: the captured sheets and the account's own
 *  Observatory levels. They live in the same `bonuses` family, so one
 *  override supplies both. */
function dumpWithBonuses(levels: Record<string, Record<string, number>> = LEVELS) {
  const dump = structuredClone(DEFAULT_RESPONSES.store_get) as Record<string, unknown>;
  dump.bonuses = {
    areaBonusLevels: levels,
    heroes: {
      "60": { base: SHEET, total: {} },
      "61": { base: SHEET, total: {} },
    },
  };
  return dump;
}

/** No fight anywhere: no live board and nothing recorded. */
const IDLE = {
  battle_state: {
    in_battle: false,
    current_round: 0,
    current_turn: 0,
    active_hero_id: 0,
    active_hero_owner_id: 0,
    teams: [],
  },
  recorder_fights: [],
};

async function openBattle(page: Page, more: Record<string, unknown> = {}) {
  await page.setViewportSize({ width: 1600, height: 1200 });
  await mockTauri(page, { overrides: { ...IDLE, ...more } });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();
}

test("the squad standing in the game's picker is shown while nothing is being fought", async ({
  page,
}) => {
  await openBattle(page, { picker_squad: SQUAD });

  // Titled by WHAT it is, the same words the seed menu's live row uses — one
  // fact, one spelling.
  await expect(page.getByText("Picked in the game right now")).toBeVisible();
  // Both champions, as cards: the name is the card's, and the stats beside it
  // are the account's (a fight would have none to give yet).
  await expect(page.getByText("Kael").first()).toBeVisible();
  await expect(page.getByText("Athel").first()).toBeVisible();
});

test("no picker open leaves the page as it was", async ({ page }) => {
  // The block comes and goes with the game's picker; its absence must not
  // disturb the line that was always there.
  await openBattle(page, { picker_squad: null });

  await expect(page.getByText("Picked in the game right now")).toHaveCount(0);
  await expect(page.getByText("No battle running and nothing recorded yet.")).toBeVisible();
});

/** One champion on a live board — the recorder's own view of the fight. */
const SENNA = {
  slot: 1,
  id: 1,
  name: "Senna Amberheart",
  short_name: "Senna",
  type_id: 8730,
  level: 60,
  grade: 6,
  ascension: 0,
  owner_id: 0,
  hp: 10_000,
  damage_taken: 0,
  turn_meter: 0,
  turn_count: 0,
  stats: { Health: 10_000, Speed: 200 },
  base_stats: {},
  skills: [],
  status: [],
  effects: [],
  relic_type: 0,
  empower_level: 0,
  blessing_id: 0,
  kit_skill_ids: [],
};

const FIGHTING = {
  in_battle: true,
  current_round: 1,
  current_turn: 1,
  active_hero_id: 1,
  active_hero_owner_id: 0,
  teams: [{ index: 0, is_player: true, units: [SENNA] }],
};

test("pressing Live after looking at a fight shows the squad, not the old board", async ({
  page,
}) => {
  // THE BUG: go back to a finished fight, press Live
  // while no fight is running and the game is still on champion selection —
  // and the cards did not come. `snap` is `useLastGood`, which HOLDS the last
  // non-null frame so the geometry stands while a reviewed turn loads, and the
  // board's gate read that held value. The reviewed frame's own `in_battle`
  // was captured true, so the board branch kept winning and the staging view
  // was unreachable. The gate reads the LIVE value now, per `useLastGood`'s
  // own contract: facts read live, only geometry reads the held frame.
  await openBattle(page, {
    store_get: dumpWithBonuses(),
    picker_squad: SQUAD,
    picker_stage: FACTION_WARS_HARD_21,
    // A fight in the recorder to go and look at, with nothing running now.
    recorder_fights: [{ index: 0, started_ms: 1, turns: 1, opponent: "Chimera", won: true }],
    recorder_digests: [
      {
        key: "k",
        startedMs: Date.now(),
        turns: 1,
        stageId: 0,
        engineVersion: 11700,
        allies: ["Senna Amberheart"],
        allyTypeIds: [8730],
        enemies: ["Chimera"],
        enemyTypeIds: [5000],
        hasBoss: false,
        skillsCast: [],
        effectsSeen: [],
        victory: true,
      },
    ],
    recorder_timeline: [{ index: 0, turn: 1, tick: 0, round: 1, unix_ms: 1 }],
    recorder_snapshot: FIGHTING,
    recorder_board: FIGHTING,
    recorder_history: [openingRow()],
  });

  // Look at the recorded fight: its board comes up.
  await viewPastBattle(page, "Chimera");
  await expect(page.getByText("Senna Lv60")).toBeVisible();

  // …then press Live. The board must go and the squad must come.
  await page.getByRole("button", { name: "Live" }).click();
  await expect(page.getByText("Senna Lv60")).toHaveCount(0);
  await expect(page.getByText("Picked in the game right now")).toBeVisible();
  await expect(page.getByText("Kael").first()).toBeVisible();
});

test("a running fight shows the board, never the picker block", async ({ page }) => {
  // The board is the whole point of the page once a fight exists, and the
  // picker's squad is stale the moment it starts.
  //
  // The board needs the recorder to KNOW the fight, not just the live
  // snapshot: the page draws from the recorder's fight list, so a board with
  // no fight behind it renders nothing (the first cut of this spec asserted
  // against exactly that and failed for its own fixture's reasons).
  await openBattle(page, {
    picker_squad: SQUAD,
    battle_state: FIGHTING,
    recorder_fights: [{ index: 0, started_ms: 1, turns: 1, opponent: "Hellrazor", won: null }],
    recorder_timeline: [{ index: 0, turn: 1, tick: 0, round: 1, unix_ms: 1 }],
    recorder_snapshot: FIGHTING,
    recorder_board: FIGHTING,
    recorder_history: [],
  });

  // The board names a champion by her SHORT name (`ChampRow`), so this is
  // "Senna", never the full "Senna Amberheart".
  await expect(page.getByText("Your team")).toBeVisible();
  await expect(page.getByText("Senna Lv60")).toBeVisible();
  await expect(page.getByText("Picked in the game right now")).toHaveCount(0);
});

test("a place with area bonuses adds a second stat column", async ({ page }) => {
  // The whole point: these champions are about to fight somewhere that buffs
  // them, and the card says what they will actually bring — her own sheet
  // beside the same sheet with this area's bonuses folded in.
  //
  // The place comes from the PICKER's own stage id, not from a saved team:
  // nothing else on screen knows where a fight is while a picker is up.
  await openBattle(page, {
    store_get: dumpWithBonuses(),
    picker_squad: SQUAD,
    picker_stage: FACTION_WARS_HARD_21,
  });

  await expect(page.getByText("Picked in the game right now")).toBeVisible();

  // The BLOCK's heading names the area the second column comes from, so the
  // numbers are not a mystery. It sits there rather than on each card because
  // a card's box is fixed and clipped. "Faction Wars" is the corpus's own name.
  await expect(
    page.getByText(/Picked in the game right now.*With Faction Wars bonuses/),
  ).toBeVisible();

  // Every stat is its OWN cell (`StatGrid` draws label | value | value), so
  // these assert the cells rather than a run of text: the accessibility tree
  // concatenates the row for display, but no single element holds "HP 1,000
  // 1,100" and matching that string is how the first cut of this spec failed.
  //
  // Each bonused value appears nowhere else on the page, which is what makes
  // the unscoped read precise: it is gone if the column is gone.
  //
  // HP is a PERCENT track — 1000 + 10% = 1,100, beside her own 1,000. SPD is a
  // FLAT one — 100 + 10 points = 110; a percent track applied as flat (or the
  // reverse) would read 100.1 or 200 instead. eHP is RECOMPUTED off the
  // bonused HP/DEF rather than repeated, which is what makes the column worth
  // having: more HP and more DEF is more eHP.
  await expect(page.getByText("1,000", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("1,100", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("100", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("110", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("1,248", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("1,373", { exact: true }).first()).toBeVisible();
  // Ignore DEF is not a sheet stat, but the area's share is a plain addend on
  // hers — the solver scores it that way — so the second cell is the sum, not
  // a dash: 0% of her own, 10% here.
  await expect(page.getByText("0%", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("10%", { exact: true }).first()).toBeVisible();
  // A stat the area does NOT move gets no second cell
  // (the column says what changes here, not the whole sheet again): ATK is
  // drawn once per card, two cards.
  await expect(page.getByText("500", { exact: true })).toHaveCount(2);
  // eHP and Damage read against THIS stage's enemies — the whole line-up,
  // the way the Enemy card fills for the place — with the bonuses folded in,
  // and each cell says so on hover. Damage is a second sweep for the squad
  // alone (the mock answers the same number for any enemy), beside the
  // roster's own reading in the first column.
  await page.getByText("1,373", { exact: true }).first().hover();
  await expect(page.getByRole("tooltip")).toContainText("enemies on this stage");
  const kaelHits = page.getByText("412,500", { exact: true });
  await expect(kaelHits).toHaveCount(2);
  await kaelHits.last().hover();
  // The eHP plate may still be fading out, so the damage one is picked by
  // what only it says.
  await expect(page.getByRole("tooltip").filter({ hasText: "Best damaging skill" })).toContainText(
    "enemies on this stage",
  );
});

test("a dungeon resolves its own bonus row, which its picker's name cannot", async ({ page }) => {
  // One [DV] DungeonHeroesSelectionDialog serves Dragon's Lair, Spider's Den,
  // both golem caves, the keeps and the ascend dungeons — six different
  // Observatory rows. The stage id is what tells them apart, so this pins that
  // a dungeon id lands on the DUNGEON's row and not on a neighbour's.
  await openBattle(page, {
    store_get: dumpWithBonuses({ DragonsLair: { Health: 5 } }),
    picker_squad: SQUAD,
    picker_stage: DRAGONS_LAIR_1,
  });

  await expect(page.getByText(/With Dragon's Lair bonuses/)).toBeVisible();
});

test("the campaign has no area bonuses, so the cards keep one column", async ({ page }) => {
  // No Observatory row covers the Story area — the game gives campaign stages
  // no area bonus at all — so there is nothing honest to put in a second
  // column and the cards stay as they are (one column).
  await openBattle(page, {
    store_get: dumpWithBonuses(),
    picker_squad: SQUAD,
    picker_stage: CAMPAIGN_1,
  });

  await expect(page.getByText("Picked in the game right now")).toBeVisible();
  await expect(page.getByText(/With .* bonuses/)).toHaveCount(0);
});

test("no area bonuses unlocked still reads eHP and Damage for the stage", async ({ page }) => {
  // The area HAS a row, but this account has nothing in it. The sheet stats
  // then repeat the first column and are not drawn — but eHP and Damage answer
  // "against the enemies HERE", which a bonus of zero does not make the same
  // question, so those two still read.
  await openBattle(page, {
    store_get: dumpWithBonuses({}),
    picker_squad: SQUAD,
    picker_stage: FACTION_WARS_HARD_21,
  });

  await expect(page.getByText("Picked in the game right now")).toBeVisible();
  await expect(page.getByText(/With .* bonuses/)).toHaveCount(0);

  // Her sheet is untouched, so every sheet stat is drawn ONCE per card: two
  // cards, two "1,000" — a second column repeating the first would make four.
  await expect(page.getByText("1,000", { exact: true })).toHaveCount(2);
  // Damage still reads, against this stage's enemies rather than the Settings
  // enemy — the first column's number beside the here column's, twice over.
  const kaelHits = page.getByText("412,500", { exact: true });
  await expect(kaelHits).toHaveCount(2);
  await kaelHits.last().hover();
  await expect(page.getByRole("tooltip").filter({ hasText: "Best damaging skill" })).toContainText(
    "enemies on this stage",
  );
});
