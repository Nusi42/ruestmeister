/**
 * Where an event's milestone tiles sit under its true-scale line: each as
 * close under its own mark as it can be, none overlapping, none past either
 * end. Pure: the card measures its width and draws what this answers.
 */

/** The tiles' left edges (px) and the width they need in all. `marks` are
 *  the milestones' places on the line, 0..1 in ascending order; `width` the
 *  line's length, `tile` one tile's width and `gap` the space between two.
 *  When the tiles do not fit in `width` they line up side by side and
 *  `span` says how much wider the line must be drawn. */
export function tileSlots(
  marks: readonly number[],
  width: number,
  tile: number,
  gap: number,
): { left: number[]; span: number } {
  const need = marks.length * tile + Math.max(0, marks.length - 1) * gap;
  const span = Math.max(width, need);
  // Centred under the mark, inside the line.
  const left = marks.map((m) => Math.min(Math.max(0, m * span - tile / 2), span - tile));
  // Pushed right past the one before, then pulled back left from the end.
  for (let i = 1; i < left.length; i++) left[i] = Math.max(left[i]!, left[i - 1]! + tile + gap);
  for (let i = left.length - 1; i >= 0; i--) {
    const cap = i === left.length - 1 ? span - tile : left[i + 1]! - tile - gap;
    left[i] = Math.min(left[i]!, cap);
  }
  return { left, span };
}
