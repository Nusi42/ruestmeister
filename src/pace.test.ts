/**
 * The pace graph's series: what it adds up, per turn, and how it counts the
 * boss's turns and ours.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import type { HistoryEntry } from "./api";
import {
  nextSwallow,
  paceGuess,
  paceSeries,
  stackLabels,
  sumOf,
  turnOfBossTurn,
  turnsPerBossTurn,
  type PacePoint,
} from "./pace";
import { bossTurnCap } from "./gameSurface";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`pace: ${what}`);
};

const A = { ownerId: 0, id: 1 };
const B = { ownerId: 0, id: 2 };
const BOSS = { ownerId: 1, id: 9 };

/** A row: `who` acts on `turn`, crediting `dealt`/`healed` to itself. */
function row(
  index: number,
  turn: number,
  who: { ownerId: number; id: number },
  dealt: number,
  healed = 0,
  extra: Partial<HistoryEntry> = {},
): HistoryEntry {
  return {
    index,
    turn,
    round: 1,
    actorOwnerId: who.ownerId,
    actorId: who.id,
    actorTurn: 0,
    credits: [{ ownerId: who.ownerId, id: who.id, dealt, healed }],
    ...extra,
  } as HistoryEntry;
}

const history = [
  row(0, 1, A, 100),
  row(1, 2, B, 50, 30),
  // An extra command on the same turn: one point, both counted.
  row(2, 2, B, 25),
  row(3, 3, BOSS, 0, 0, { actorTurn: 1 }),
  row(4, 4, A, 200),
  row(5, 5, BOSS, 0, 0, { actorTurn: 2, round: 2 }),
];
/** The series of a fight that is over: its last point is the end. */
const ended = (rows: HistoryEntry[], ours: string[], boss: string | null) =>
  paceSeries(rows, ours, boss, [{ turn: 4, key: "0:2" }], null, true);
const s = ended(history, ["0:1", "0:2"], "1:9");

ok(s.points[0]!.turn === 1 && sumOf(s.points[0]!.dealt, null) === 0, "the series starts at 0");
ok(s.points.length === 6, `one point per turn, then the end (got ${s.points.length})`);
const last = s.points[s.points.length - 1]!;
ok(last.end === true && last.turn === 6, "the end follows the last turn");
// A point is its turn's START: turn 3 has turns 1 and 2 behind it.
ok(sumOf(s.points[2]!.dealt, null) === 175, "a turn's own damage counts from the next one");
{
  // A tick before the unit could choose is on the board its turn starts on.
  const tick = row(1, 2, B, 57, 0, { opening: row(1, 2, B, 7) });
  const live = paceSeries([row(0, 1, A, 100), tick], ["0:1", "0:2"], null);
  const [at2, now] = live.points.slice(-2) as [PacePoint, PacePoint];
  ok(at2.turn === 2 && sumOf(at2.dealt, null) === 107, "the opening counts, the cast does not");
  ok(now.turn === 3 && !now.end && sumOf(now.dealt, null) === 157, "now is the next turn's start");
}
ok(sumOf(last.dealt, null) === 375, `team dealt adds up (got ${sumOf(last.dealt, null)})`);
ok(sumOf(last.dealt, 1) === 75, "one champion's own part, the extra command included");
ok(sumOf(last.healed, null) === 30, "healing adds up apart from damage");
ok(last.boss === 2 && last.ours === 3, `boss turns 2, ours 3 (got ${last.boss}, ${last.ours})`);
ok(turnOfBossTurn(s, 2) === 5 && turnOfBossTurn(s, 3) === null, "a boss turn maps to its turn");

const tpb = turnsPerBossTurn(s);
ok(tpb.length === 2 && tpb[0]!.turns === 2 && tpb[1]!.turns === 1, "our turns per boss turn");

ok(
  s.marks.some((m) => m.kind === "swallowed" && m.turn === 4 && m.key === "0:2"),
  "a swallow from the timeline is a mark",
);
ok(
  s.marks.some((m) => m.kind === "round" && m.turn === 5 && m.round === 2),
  "a round change is a mark",
);

// A credit to someone not ours (the boss, an ally attack's guest) is not ours.
const other = ended([row(0, 1, BOSS, 999)], ["0:1"], "1:9");
ok(sumOf(other.points[1]!.dealt, null) === 0, "only our champions add up");

// --- the guess ---------------------------------------------------------
// This fight alone: the pace so far, drawn on to where the place ends.

const g = paceGuess(s, "chimera", null, "dealt", null, 1500)!;
ok(g != null && g.endBoss === 65, `Chimera runs to its 65th boss turn (got ${g?.endBoss})`);
ok(g.line[0]!.v === 375, "the guess starts where the fight stands");
ok(
  g.line.every((p, i) => i === 0 || p.v >= g.line[i - 1]!.v),
  "the guess never goes back down",
);
ok(g.line[1]!.boss === 3, "a boss-clocked guess names the boss turn of each point");
ok(
  Math.abs(g.line[g.line.length - 1]!.v - (375 / 2) * 65) < 1e-6,
  "the pace per boss turn so far, kept to the end",
);
// 5 turns for 2 boss turns: 63 boss turns more at that rate.
ok(Math.abs(g.end - (6 + 63 * 2.5)) < 1e-9, `the end sits at the recent rate (got ${g.end})`);
// The band: this fight's own turn-to-turn spread, wider further ahead.
ok(s.units === 3, `two champions and the boss have acted (got ${s.units})`);
ok(g.line[0]!.lo === 375 && g.line[0]!.hi === 375, "no band at now");
ok(
  g.line.every((p) => p.lo >= 375 && p.lo <= p.v && p.v <= p.hi),
  "the band holds the line, never below what is dealt",
);
ok(
  g.line.every((p, i) => i === 0 || p.hi - p.v >= g.line[i - 1]!.hi - g.line[i - 1]!.v),
  "the band widens further ahead",
);
const steady = ended(
  [
    row(0, 1, A, 100),
    row(1, 2, BOSS, 0, 0, { actorTurn: 1 }),
    row(2, 3, A, 100),
    row(3, 4, BOSS, 0, 0, { actorTurn: 2 }),
  ],
  ["0:1"],
  "1:9",
);
const flat = paceGuess(
  ended([row(0, 1, A, 100), row(1, 2, A, 100), row(2, 3, A, 100)], ["0:1"], null),
  "demonLord",
  null,
  "dealt",
  null,
  1500,
)!;
ok(
  flat.line.every((p) => p.lo === p.v && p.hi === p.v),
  "even turns: no band",
);
ok(
  paceGuess(steady, "demonLord", null, "dealt", null, 1500)!.line.some((p) => p.hi > p.v),
  "turns that dealt and turns that did not: a band",
);
// The fight's own cap stops it short.
const capped = paceGuess(s, "chimera", null, "dealt", null, 50)!;
ok(capped.line[capped.line.length - 1]!.turn <= 50, "never past the fight's turn cap");
ok(paceGuess(s, null, null, "dealt", null, 1500) == null, "a place without a guess draws none");
const quiet = ended([row(0, 1, BOSS, 0, 0, { actorTurn: 1 })], ["0:1"], "1:9");
ok(paceGuess(quiet, "chimera", null, "dealt", null, 1500) == null, "nothing dealt: no guess");
const noBoss = ended([row(0, 1, A, 100), row(1, 2, A, 100)], ["0:1"], "1:9");
ok(
  paceGuess(noBoss, "chimera", null, "dealt", null, 1500) == null,
  "no boss turn yet: no pace per boss turn",
);

// The Demon Lord runs on all turns to the fight's cap, at the pace so far.
const dl = paceGuess(s, "demonLord", null, "dealt", null, 1500)!;
ok(dl.end === 1500 && dl.endBoss == null, "Demon Lord ends at the fight's turn cap");
ok(
  Math.abs(dl.line[dl.line.length - 1]!.v - (375 + 75 * 1494)) < 1e-6,
  "375 in 5 turns, on to turn 1500",
);

// The slope is the recent pace: 10 a turn for eight turns, then 100 a
// turn — the line goes on at 100 a turn, not at the average.
const speeding = ended(
  Array.from({ length: 10 }, (_, i) => row(i, i + 1, A, i < 8 ? 10 : 100)),
  ["0:1"],
  null,
);
const fast = paceGuess(speeding, "demonLord", null, "dealt", null, 1500)!;
ok(
  Math.abs(fast.line[fast.line.length - 1]!.v - (280 + 100 * 1489)) < 1e-6,
  `the recent pace, not the average (got ${fast.line[fast.line.length - 1]!.v})`,
);

// One champion asked about, eaten on turn 100: the line stays level after.
const eaten = paceGuess(s, "chimera", null, "dealt", 0, 1500, 100)!;
const at100 = [...eaten.line].reverse().find((p) => p.turn <= 100)!;
ok(
  eaten.line.every((p) => p.turn <= 100 || p.v === at100.v),
  "an eaten champion deals nothing after the swallow",
);

// --- the next swallow ----------------------------------------------------

const mark = { key: "0:1", counter: 10, initial: 20, atTurn: 120 };
// 10 ticks since the last swallow on turn 60: 6 turns a tick, 10 to go.
ok(
  nextSwallow(mark, 120, 40, [{ turn: 60 }]) === 120 + 60 + 1,
  "the counter at this mark's own rate",
);
// Fewer than three ticks: this fight's turns per enemy turn (10 / 2 = 5).
ok(
  nextSwallow({ ...mark, counter: 19, atTurn: 10 }, 10, 2, []) === 10 + 19 * 5 + 1,
  "the fight's own enemy turns before the mark shows its rate",
);
ok(
  nextSwallow({ ...mark, counter: 19, atTurn: 10 }, 10, 0, []) == null,
  "no enemy turn yet: no guess",
);
ok(nextSwallow({ ...mark, atTurn: 100 }, 120, 40, []) == null, "an older board guesses nothing");
const withNext = paceSeries(history, ["0:1", "0:2"], "1:9", [], {
  ...mark,
  counter: 19,
  atTurn: 6,
});
ok(
  withNext.marks.some((m) => m.kind === "next" && m.key === "0:1"),
  "the marked champion is a mark ahead",
);
ok(last.foes === 2, `the boss's turns are the other side's (got ${last.foes})`);

// The Tainted Demon Lord ends on its own turn cap (SSOT `bossTurnCaps`);
// the Hydra on the fight's own cap.
ok(
  bossTurnCap(16019001) === 30 && bossTurnCap(16019006) === 30,
  "the Abyss Devourer ends at 30 boss turns",
);
ok(
  paceGuess(s, "worldBoss", 16019003, "dealt", null, 1500)!.endBoss === 30,
  "the Abyss Devourer's pace ends on its cap",
);
ok(
  paceGuess(s, "worldBoss", 15019001, "dealt", null, 1500)!.endBoss === 75,
  "the world boss ends on its cap",
);
ok(
  paceGuess(s, "hydra", null, "dealt", null, 1000)!.end === 1000,
  "the Hydra ends on the fight's turn cap",
);

// Labels of close marks stack; far ones share the lowest row.
{
  const at = stackLabels(
    [
      { x: 0, w: 50 },
      { x: 20, w: 50 },
      { x: 60, w: 50 },
      { x: 190, w: 50 },
    ],
    200,
  );
  ok(at.map((l) => l.row).join() === "0,1,0,0", "only labels that would touch stack");
  ok(at[3]!.end && at[3]!.x < 190 && !at[0]!.end, "one the edge would cut stands left of its mark");
}
