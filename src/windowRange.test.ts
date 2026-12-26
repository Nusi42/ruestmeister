/**
 * `windowRange` — the two clamps and the two roundings, which are the whole
 * function. Run: `npm run test:unit`.
 */
import { windowRange } from "./windowRange";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`windowRange: ${what}`);
};
const same = (got: [number, number], start: number, end: number) =>
  got[0] === start && got[1] === end;

// At the top: nothing above to overscan into.
ok(same(windowRange(0, 100, 10, 1000, 5), 0, 15), "the top clamps at 0");
// Mid-list, a partly covered row at each edge is drawn.
ok(same(windowRange(95, 100, 10, 1000, 0), 9, 20), "partial rows at both edges count");
// At the end: never past the list.
ok(same(windowRange(9900, 100, 10, 1000, 5), 985, 1000), "the end clamps at count");
// A list shorter than the viewport is drawn whole.
ok(same(windowRange(0, 500, 10, 3, 8), 0, 3), "a short list is whole");
