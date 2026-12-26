// What the table's and the grid's gestures do to a selection.

import { flipIds, rangeIds, withIds } from "./selection";

const is = (got: Set<number> | null, want: string, what: string) => {
  const text = got && [...got].join();
  if (text !== want) throw new Error(`selection: ${what} (got ${text})`);
};

const prev = new Set([1, 2]);
is(flipIds(prev, [2, 3]), "1,3", "a flip takes out what was in and adds what was not");
is(withIds(prev, [2, 3], true), "1,2,3", "a named set adds its members");
is(withIds(prev, [2, 3], false), "1", "unticking it takes them out");
is(prev, "1,2", "the selection before is never changed in place");

const shown = [5, 6, 7, 8];
const at = new Map(shown.map((id, i) => [id, i]));
is(rangeIds(shown, at, 7, 5), "5,6,7", "a range runs either way");
if (rangeIds(shown, at, null, 5) || rangeIds(shown, at, 9, 5))
  throw new Error("selection: no range without an anchor on screen");
