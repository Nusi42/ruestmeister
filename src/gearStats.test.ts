// The statistics screen's aggregations: per-level averages, the cost to
// reach a level, and the slot × stat roll grid.
import {
  costBuckets,
  costToReach,
  decodeGearStats,
  gearStatsStale,
  EMPTY_GEAR_STATS,
  levelAverages,
  parseBucketKey,
  parseLevelKey,
  recordWalk,
  rollBuckets,
  rollGrid,
} from "./gearStats";

const same = (a: unknown, b: unknown, what: string) => {
  if (JSON.stringify(a) !== JSON.stringify(b))
    throw new Error(`gearStats: ${what}: ${JSON.stringify(a)}`);
};

const stats = decodeGearStats({
  silverSpent: 1,
  upgrades: 1,
  failures: 0,
  // slot|milestone|statKey: boots (6) twice at +12, once at +4.
  rolls: { "6|12|4:flat": 3, "6|12|1:pct": 1, "6|4|4:flat": 2, "1|4|2:flat": 5 },
  // Level 2 in two chance bands: folded by weight, (100 + 400) / (1 + 2).
  levels: {
    "1": { silver: 30, count: 3 },
    "2|1": { silver: 100, count: 1 },
    "2|2": { silver: 400, count: 2 },
    "4": { silver: 90, count: 1 },
  },
  updatedMs: 1,
});

const avgs = levelAverages(costBuckets(stats), 4);
same(
  avgs,
  [{ avg: 10, count: 3 }, { avg: 167, count: 3 }, null, { avg: 90, count: 1 }],
  "averages",
);
same(costToReach(avgs, 2), 177, "reach +2");
// Level 3 was never reached: no price for +4, rather than one that is too low.
same(costToReach(avgs, 4), null, "reach across a gap");

const every = rollGrid(rollBuckets(stats), null);
same(every.rowTotals.get(6), 6, "boots' rolls");
same(every.cells.get("6|4:flat"), 5, "boots SPD, every milestone");
// The weapon's one stat holds its whole row: the deepest share.
same(every.peak, 1, "peak");

const at12 = rollGrid(rollBuckets(stats), 12);
same(at12.slots, [6], "only boots rolled at +12");
same(at12.peak, 0.75, "SPD's share of boots at +12");

// The keys: what a run writes now carries the piece; the loader migrates the
// older shapes to it, the piece unknown (-1).
const piece = { slot: 6, rank: 6, rarity: 5, set: 3 };
const run = recordWalk(
  EMPTY_GEAR_STATS,
  piece,
  {
    steps: [{ levelBefore: 11, levelAfter: 12, silver: 900, chance: 2 }],
    rolls: [{ milestone: 12, statKey: "4:flat", unlocked: false }],
  },
  1,
);
same(costBuckets(run), [{ ...piece, level: 12, chance: 2, silver: 900, count: 1 }], "cost key");
same(
  rollBuckets(run),
  [{ ...piece, milestone: 12, statKey: "4:flat", unlocked: false, count: 1 }],
  "roll key",
);
const unknown = { slot: -1, rank: -1, rarity: -1, set: -1 };
const migrated = decodeGearStats({
  rolls: { "4|12|1:pct|+": 1, "4|12|1:pct": 2 },
  // Two keys of one bucket add up; a malformed band is dropped. ("8" comes
  // first: an object lists its integer keys first.)
  levels: {
    "15|2": { silver: 10, count: 1 },
    "15|2|-1|-1|-1|-1": { silver: 20, count: 1 },
    "8": { silver: 5, count: 1 },
    "8|x": { silver: 5, count: 1 },
  },
});
same(
  costBuckets(migrated),
  [
    { ...unknown, level: 8, chance: null, silver: 5, count: 1 },
    { ...unknown, level: 15, chance: 2, silver: 30, count: 2 },
  ],
  "old level keys",
);
same(
  rollBuckets(migrated),
  [
    { ...unknown, slot: 4, milestone: 12, statKey: "1:pct", unlocked: true, count: 1 },
    { ...unknown, slot: 4, milestone: 12, statKey: "1:pct", unlocked: false, count: 2 },
  ],
  "old roll keys",
);
// Past the loader only the live shape parses.
same(parseLevelKey("8"), null, "an old level key outside the loader");
same(parseBucketKey("4|12|1:pct|+"), null, "an old roll key outside the loader");

// Old keys are written back once; a live record is not written again.
same(gearStatsStale({ rolls: { "4|12|1:pct": 1 }, levels: {} }), true, "old roll key stale");
same(gearStatsStale({ levels: { "15|2": { silver: 1, count: 1 } } }), true, "old level key stale");
same(gearStatsStale(run), false, "live record not stale");
same(gearStatsStale(migrated), false, "migrated record not stale");
