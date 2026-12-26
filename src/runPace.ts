// THE PACE A BATTLE IS PLAYING AT NOW — what the Record card's time left is
// counted from (`RunStep` "playing", `from`).
//
// Measured over the RECENT turns, never from the first one: a long fight's
// turns slow as it goes (the board grows, the searches deepen), so a pace
// taken from its start said far less than a long Hydra took. The span is
// wall-clock, so the play-ahead's wait and the searches of those turns count
// in it.

/** How many of the latest turns the pace is measured over. */
export const PACE_RECENT_TURNS = 100;

/** A turn the battle reached, and when. */
export type PaceMark = { turn: number; ms: number };

/** Notes `turn` reached at `ms` in `marks` (oldest first), and returns the
 *  mark the pace is measured from: the last one at least
 *  `PACE_RECENT_TURNS` turns back, else the first. Older marks are dropped;
 *  a turn that went BACK (a new round counting from 1) starts afresh. */
export function recentPaceFrom(marks: PaceMark[], turn: number, ms: number): PaceMark {
  const last = marks[marks.length - 1];
  if (last && turn < last.turn) marks.length = 0;
  if (marks[marks.length - 1]?.turn !== turn) marks.push({ turn, ms });
  while (marks.length > 1 && marks[1]!.turn <= turn - PACE_RECENT_TURNS) marks.shift();
  return marks[0]!;
}
