/**
 * The pace a battle's time left is counted from (`src/runPace.ts`).
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { PACE_RECENT_TURNS, recentPaceFrom, type PaceMark } from "./runPace";

function ok(cond: unknown, what: string) {
  if (!cond) throw new Error(`runPace: ${what}`);
}

// A battle whose turns take 1 s for its first 300 turns, then 3 s.
{
  const marks: PaceMark[] = [];
  let ms = 0;
  let from: PaceMark = { turn: 0, ms: 0 };
  for (let turn = 1; turn <= 400; turn++) {
    ms += turn <= 300 ? 1000 : 3000;
    from = recentPaceFrom(marks, turn, ms);
  }
  const pace = (ms - from.ms) / (400 - from.turn);
  ok(from.turn === 400 - PACE_RECENT_TURNS, `measured from turn ${from.turn}`);
  ok(pace === 3000, `the recent pace, not the start's: ${pace} ms a turn`);
  ok(marks.length <= PACE_RECENT_TURNS + 1, `old marks are dropped: ${marks.length} held`);
  // Asked again on the same turn (a search, then the cast): nothing moves.
  ok(recentPaceFrom(marks, 400, ms + 500) === from, "a turn is marked once");
}

// Early on, the first turn played is where it is measured from.
{
  const marks: PaceMark[] = [];
  recentPaceFrom(marks, 5, 100);
  ok(recentPaceFrom(marks, 9, 900).turn === 5, "the first mark while the span is short");
  // A new round counts its turns from 1 again: the pace starts afresh.
  ok(recentPaceFrom(marks, 1, 1000).turn === 1, "a turn that went back starts afresh");
}

console.log("runPace: ok");
