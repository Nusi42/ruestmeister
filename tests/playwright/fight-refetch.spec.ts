/**
 * What the Battle tab REFETCHES while a fight is still running.
 *
 * BACKLOG D11 is an out-of-memory crash on a long fight (reported live during
 * a Hydra, the longest fight in the game). The lead was that the page re-reads
 * the WHOLE fight every time it grows by one turn — O(n) fetches of O(n) rows,
 * so O(n²) allocation over a fight — and the backlog asks for that to be
 * MEASURED before anything is changed, because the last three memory guesses
 * in this repo were all wrong.
 *
 * This is that measurement, and then the guard that keeps the fix in place:
 * the assertion is on the ROWS the page pulls across a growing fight, which is
 * the quantity that goes quadratic. A per-turn refetch of the whole history
 * pulls 1+2+…+n rows; reading each turn once pulls n.
 */
import { expect, test } from "./fixtures";
import { advancesPerCall, growsPerCall, mockTauri, readInvokeLog } from "./tauri-mock";

const SENNA = 8730;

function unit(id: number, typeId: number, name: string, ownerId: number) {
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
    hp: 10_000,
    damage_taken: 0,
    turn_meter: 0,
    stats: { Health: 10_000, Speed: 200 },
    base_stats: {},
    skills: [],
    status: [],
    effects: [],
    relic_type: 0,
    empower_level: 0,
    blessing_id: 0,
  };
}

/** A long fight, the shape D11 was reported on. */
const TURNS = 40;

const HISTORY = Array.from({ length: TURNS }, (_, i) => ({
  index: i,
  turn: i + 1,
  round: Math.floor(i / 5) + 1,
  actorTypeId: SENNA,
  actorName: "Senna Amberheart",
  actorIsPlayer: true,
  actorId: 1,
  actorOwnerId: 0,
  skillTypeId: 87301,
  actorKit: [[87301, "Slash"]],
  targetName: "Chimera",
  targetTypeId: 5000,
  skipped: false,
  deltas: [],
  credits: [],
  applied: [],
  expired: [],
  deaths: [],
}));

const TIMELINE = HISTORY.map((h) => ({
  index: h.index,
  turn: h.turn,
  tick: h.index,
  round: h.round,
  unix_ms: 1,
}));

const BATTLE = {
  in_battle: true,
  current_round: 1,
  current_turn: 1,
  active_hero_id: 1,
  active_hero_owner_id: 0,
  teams: [
    { index: 0, is_player: true, units: [unit(1, SENNA, "Senna Amberheart", 0)] },
    { index: 1, is_player: false, units: [unit(9, 5000, "Chimera", 1)] },
  ],
};

test("a growing fight is not re-read from the start on every turn", async ({ page }) => {
  await mockTauri(page, {
    overrides: {
      // The fight ADVANCES a turn per poll; that is what tells the page the
      // recording grew, and it is what the effect below keys on.
      battle_state: advancesPerCall(
        TIMELINE.map((t) => ({ ...BATTLE, current_turn: t.turn, current_round: t.round })),
      ),
      recorder_fights: [{ index: 0, started_ms: 1, turns: TURNS, opponent: "Chimera" }],
      // The fight GROWS: one more recorded turn per poll of `battle_state`,
      // exactly as a live fight does.
      recorder_timeline: growsPerCall("battle_state", TIMELINE),
      recorder_history: growsPerCall("battle_state", HISTORY),
      recorder_snapshot: BATTLE,
      recorder_board: BATTLE,
    },
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Battle" }).click();

  // Let the fight grow several turns, so a per-turn refetch has time to show.
  await expect
    .poll(
      async () =>
        (await readInvokeLog(page)).filter((c) => c.command === "recorder_history").length,
    )
    .toBeGreaterThanOrEqual(5);

  const asked = (await readInvokeLog(page))
    .filter((c) => c.command === "recorder_history")
    .map((c) => (c.args.from ?? 0) as number);

  // THE MEASUREMENT, kept as the guard. A read re-reads only the LAST row it
  // holds — that row may be the still-open window, which grows within a turn —
  // and never anything before it: `from` never goes backwards, and it keeps
  // pace with the recording instead of restarting. Before the fix every read
  // asked from 0 — 6 whole-fight reads over 5 turns, which is the quadratic
  // allocation D11 died of, and what this still fails on.
  expect(asked.length, `reads: ${JSON.stringify(asked)}`).toBeGreaterThanOrEqual(5);
  expect(
    asked.every((f, i) => i === 0 || f >= asked[i - 1]),
    `reads: ${JSON.stringify(asked)}`,
  ).toBe(true);
  // `from` must ADVANCE as the fight grows — that is what makes a read cost
  // the new rows rather than the whole fight. It may repeat a value (the
  // still-open window is re-read until a boundary closes it), but it must not
  // stay pinned: the D11 regression asked from 0 every single time, which is
  // the whole fight crossing the bridge per turn.
  expect(asked.at(-1), `reads: ${JSON.stringify(asked)}`).toBeGreaterThan(0);
  // And no read may hand back more than the open window plus the new turns:
  // `from` trails the rows held by exactly the one re-read row.
  expect(
    asked.every((f, i) => i === 0 || f - asked[i - 1] <= 1),
    `reads: ${JSON.stringify(asked)}`,
  ).toBe(true);

  // The TIMELINE is read on the same way: a whole one a beat was every step
  // of a 2000-turn Hydra across the bridge each second.
  const log = await readInvokeLog(page);
  const steps = log
    .filter((c) => c.command === "recorder_timeline")
    .map((c) => (c.args.from ?? 0) as number);
  expect(steps.length, `timeline reads: ${JSON.stringify(steps)}`).toBeGreaterThanOrEqual(3);
  expect(
    steps.every((f, i) => i === 0 || (f >= steps[i - 1] && f - steps[i - 1] <= 1)),
    `timeline reads: ${JSON.stringify(steps)}`,
  ).toBe(true);
  expect(steps.at(-1), `timeline reads: ${JSON.stringify(steps)}`).toBeGreaterThan(0);
  // What was decided is read once for the fight, never with every poll.
  expect(log.filter((c) => c.command === "recorder_decisions").length).toBeLessThanOrEqual(1);
});
