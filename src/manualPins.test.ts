/**
 * A manual's numbers cover neither the card nor each other while a free spot
 * is left, and never leave the frame (`manualPins.ts`).
 *
 * Run: `npm run test:unit`.
 */
import { placeBadges, type Rect } from "./manualPins";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`manualPins: ${what}`);
};
const hit = (a: Rect, b: Rect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

const badge = { w: 20, h: 18 };
const frame = { x: 0, y: 0, w: 300, h: 200 };

const one = { x: 100, y: 100, w: 50, h: 20 };
ok(placeBadges([one], badge, [one], frame)[0].x === 152, "beside its end when that is free");

const next = { x: 152, y: 100, w: 60, h: 20 };
const moved = placeBadges([one], badge, [one, next], frame)[0];
ok(!hit(moved, next) && !hit(moved, one), "a neighbour's text is not covered");

// Column headers side by side: every number stands free.
const row = [0, 1, 2, 3].map((i) => ({ x: 60 + i * 44, y: 100, w: 42, h: 16 }));
const set = placeBadges(row, badge, row, frame);
ok(
  set.every((s, i) => row.every((r) => !hit(s, r)) && set.every((o, j) => i === j || !hit(s, o))),
  "headers in one row keep their numbers apart",
);

const edge = { x: 270, y: 0, w: 30, h: 20 };
const inside = placeBadges([edge], badge, [edge], frame)[0];
ok(inside.x >= 0 && inside.x + inside.w <= 300 && inside.y >= 0, "stays inside the frame");
