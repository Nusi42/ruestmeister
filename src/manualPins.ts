/**
 * Where a manual's numbers go (`pageManual.tsx`): beside the control they
 * name, on the spot that covers the least of the card. Plain geometry in one
 * pixel space, so it is tested without a page.
 */
export type Rect = { x: number; y: number; w: number; h: number };

/** The room between a control and its number. */
const GAP = 2;
/** Covering another number is worse than covering the card: both are then
 *  unreadable. Leaving the frame is worst, the number would be cut off. */
const OVER_BADGE = 8;
const OUTSIDE = 50;

function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** The spots around a control, the preferred one first: a tie keeps it. */
function spots(c: Rect, w: number, h: number): Rect[] {
  const [left, right] = [c.x - w - GAP, c.x + c.w + GAP];
  const [above, below] = [c.y - h - GAP, c.y + c.h + GAP];
  const midX = c.x + (c.w - w) / 2;
  const midY = c.y + (c.h - h) / 2;
  const endX = c.x + c.w - w;
  return [
    [right, midY],
    [left, midY],
    [midX, above],
    [c.x, above],
    [endX, above],
    [midX, below],
    [c.x, below],
    [endX, below],
    // A corner may read as the neighbour's, so it comes last.
    [right, above],
    [left, above],
    [right, below],
    [left, below],
  ].map(([x, y]) => ({ x, y, w, h }));
}

/** One spot per control, in order. `taken` is what the card shows (its
 *  texts, icons and fields), `frame` the room the numbers may use. */
export function placeBadges(
  controls: Rect[],
  badge: { w: number; h: number },
  taken: Rect[],
  frame: Rect,
): Rect[] {
  const placed: Rect[] = [];
  const area = badge.w * badge.h;
  for (const c of controls) {
    let best: Rect | null = null;
    let least = Infinity;
    for (const s of spots(c, badge.w, badge.h)) {
      const cost =
        taken.reduce((n, r) => n + overlap(s, r), 0) +
        OVER_BADGE * placed.reduce((n, r) => n + overlap(s, r), 0) +
        OUTSIDE * (area - overlap(s, frame));
      if (cost < least - 0.01) [best, least] = [s, cost];
    }
    placed.push(best!);
  }
  return placed;
}
