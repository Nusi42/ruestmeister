/**
 * The milestone tiles under an event's line (`src/farm/eventTrack.ts`):
 * under their marks where there is room, never overlapping, never past an end.
 *
 * Run: `npm run test:unit`. Plain asserts, no framework.
 */
import { tileSlots } from "./eventTrack";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`farm/eventTrack: ${what}`);
};
const apart = (left: number[], tile: number, gap: number) =>
  left.every((x, i) => i === 0 || x >= left[i - 1]! + tile + gap);

// Room for all: each centred under its mark.
{
  const { left, span } = tileSlots([0.25, 0.75], 1000, 100, 10);
  ok(span === 1000, "the line keeps its width");
  ok(left[0] === 200 && left[1] === 700, "centred under the marks");
}
// Crowded marks: pushed apart, the last pulled back inside.
{
  const marks = [0.02, 0.1, 0.25, 0.45, 0.7, 1];
  const { left } = tileSlots(marks, 1000, 130, 6);
  ok(apart(left, 130, 6), "no two tiles overlap");
  ok(left[0]! >= 0 && left[5]! <= 1000 - 130, "none past either end");
  ok(left[5] === 870, "the last sits at the end under its mark");
}
// Too many for the width: side by side, the line drawn wider.
{
  const { left, span } = tileSlots([0.1, 0.2, 0.3, 0.4], 300, 100, 10);
  ok(span === 430, "the line grows to hold them");
  ok(apart(left, 100, 10) && left[0] === 0 && left[3] === 330, "side by side");
}
