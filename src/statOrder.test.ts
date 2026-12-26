/** Stats are shown in the game's own order; the axis index stays the solver's. */
import { ANOM_BASE, STAT_LABELS, STAT_ORDER, byStatOrder, inStatOrder } from "./optimizer/model";

const same = (got: unknown, want: unknown, what: string) => {
  if (JSON.stringify(got) !== JSON.stringify(want))
    throw new Error(`${what}: ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
};

same(
  inStatOrder(STAT_LABELS).map(([, label]) => label),
  ["HP", "ATK", "DEF", "SPD", "C.RATE", "C.DMG", "RES", "ACC"],
  "the champion sheet's order",
);
same(
  [...STAT_ORDER].sort((a, b) => a - b),
  STAT_LABELS.map((_, axis) => axis),
  "every stat once",
);
// "None" (-1) leads, the anomalous stats follow the eight.
same([ANOM_BASE, 4, 6, -1, 3].sort(byStatOrder), [-1, 3, 6, 4, ANOM_BASE], "sorting mixed axes");
console.log("statOrder: ok");
