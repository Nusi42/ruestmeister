// Account-wide GEAR STATISTICS — what this app's own upgrade runs did.
//
// Two questions the record answers:
//   · how much silver has been spent upgrading, in total;
//   · when a MILESTONE roll lands (the levels where a substat gains one), which
//     stat does it land on, on which slot?
//
// Only the app's own runs are recorded. An upgrade done by hand in the game is
// invisible here, deliberately: attributing it would mean diffing every sync's
// vault against the last, which is exactly the per-sync work the "must not slow
// the app down" rule forbids.
//
// # Why this is counters and not a log
//
// The obvious shape — one row per upgrade, aggregated when the screen opens —
// is the one that gets slow. A year of runs is tens of thousands of rows to
// parse out of the store on every account load, and the store dump is already
// read on every page mount.
//
// So the record is PRE-AGGREGATED: a handful of counters, updated in place as
// each upgrade lands. It is O(1) per upgrade and a fixed few kB no matter how
// long the account has been played, which is what makes it free to carry in the
// account dump beside everything else. The cost is that individual upgrades
// cannot be replayed — an acceptable trade for a statistics screen, which asks
// aggregate questions by definition.
//
// The bucket keys are the SMALLEST thing that answers the questions asked:
// level or milestone × stat, × the piece's slot, rank, rarity and set (rank
// and rarity were asked for: a level's price depends on them). Adding a
// dimension multiplies the buckets, so anything further should be asked for
// before it is added.

/** An upgrade grants a substat roll every FOURTH level. The game's own rule,
 *  and the only game fact this module holds.
 *
 *  It deliberately does NOT import the level ceiling from `model.ts`: that
 *  module imports this one (to decode the record into `AccountData`), and a
 *  cycle between them is a real runtime failure, not a lint nit — the second
 *  module to evaluate sees the first's bindings uninitialised and the whole
 *  app fails to boot. Callers that need the ceiling already have it. */
export const ROLL_EVERY = 4;

/** The milestone levels up to `maxLevel` — the caller passes the ceiling it
 *  already holds (`MAX_LEVEL`), keeping this module free of `model.ts`. */
export function rollMilestones(maxLevel: number): number[] {
  return Array.from({ length: Math.floor(maxLevel / ROLL_EVERY) }, (_, i) => (i + 1) * ROLL_EVERY);
}

/** Whether reaching `level` grants a substat roll. */
export function isRollMilestone(level: number): boolean {
  return level > 0 && level % ROLL_EVERY === 0;
}

/**
 * Which piece an observation came from, as far as the run knew: the
 * dimensions the statistics screen filters by. `-1`
 * = not recorded — every observation made before these were, and a piece
 * the run could not read. A filter on one of them leaves such an
 * observation out; with no filter on, it counts like any other.
 */
export type PieceDims = { slot: number; rank: number; rarity: number; set: number };

/** Not recorded. A roll's milestone is this when one walk passed several:
 *  the piece tells which substats rose, not at which of the levels. */
export const UNKNOWN = -1;

const NO_DIMS: PieceDims = { slot: UNKNOWN, rank: UNKNOWN, rarity: UNKNOWN, set: UNKNOWN };

/** A piece's dims as the record keeps them; every one unknown when the run
 *  could not read the piece. */
export const pieceDims = (p: PieceDims | undefined): PieceDims =>
  p ? { slot: p.slot, rank: p.rank, rarity: p.rarity, set: p.set } : NO_DIMS;

const dimsKey = (p: Partial<PieceDims>) =>
  [p.slot, p.rank, p.rarity, p.set].map((v) => v ?? UNKNOWN).join("|");

function parseDims(parts: readonly string[]): PieceDims | null {
  if (parts.length !== 4) return null;
  const [slot, rank, rarity, set] = parts.map(Number) as [number, number, number, number];
  return [slot, rank, rarity, set].every(Number.isInteger) ? { slot, rank, rarity, set } : null;
}

/**
 * One milestone observation's bucket key:
 * `slot|milestone|statKey|unlock|rank|rarity|set`, `unlock` being `+` for a
 * substat the milestone opened and `-` for one it raised.
 *
 * A STRING key rather than nested maps: it is one JSON object in the store,
 * one lookup to bump, and it survives the tolerant decode without a recursive
 * walk. `statKey` is the model's own `"statId:flat|pct"` vocabulary, so the
 * screen can label a bucket with the same names the gear cards use.
 */
export function bucketKey(
  piece: Partial<PieceDims> & { slot: number },
  milestone: number,
  statKey: string,
  unlocked = false,
): string {
  const [slot, ...rest] = dimsKey(piece).split("|");
  return [slot, milestone, statKey, unlocked ? "+" : "-", ...rest].join("|");
}

export type RollBucket = PieceDims & {
  milestone: number;
  statKey: string;
  unlocked: boolean;
};

/** A bucket key, parsed back. `null` for anything that is not one — the decode
 *  is tolerant, and a malformed key costs its own bucket, never the screen.
 *  Only the live shape reads; the loader migrates older ones
 *  (`liveBucketKey`). */
export function parseBucketKey(key: string): RollBucket | null {
  const parts = key.split("|");
  if (parts.length !== 7 || (parts[3] !== "+" && parts[3] !== "-") || parts[2] === "") return null;
  const dims = parseDims([parts[0]!, ...parts.slice(4)]);
  const milestone = Number(parts[1]);
  if (!dims || !Number.isInteger(milestone)) return null;
  return { ...dims, milestone, statKey: parts[2]!, unlocked: parts[3] === "+" };
}

/** Migration (rank, rarity and set recorded): a roll key in the
 *  live shape. The older `slot|milestone|statKey`, and the same with a
 *  trailing `|+` for an unlock, read with the piece's other dims unknown.
 *  `null` for anything that is no key at all. */
function liveBucketKey(key: string): string | null {
  if (parseBucketKey(key)) return key;
  const parts = key.split("|");
  const unlocked = parts.length > 3 && parts[parts.length - 1] === "+";
  const statKey = parts.slice(2, unlocked ? -1 : undefined).join("|");
  const slot = Number(parts[0]);
  const milestone = Number(parts[1]);
  if (!Number.isInteger(slot) || !Number.isInteger(milestone) || statKey === "") return null;
  return bucketKey({ slot }, milestone, statKey, unlocked);
}

/** One per-level cost bucket's key: `level|chance|slot|rank|rarity|set`,
 *  `chance` empty when it could not be read.
 *
 *  The chance BAND rides along when it was readable, because a cost drawn
 *  from a random process only means something beside the odds that produced
 *  it — "level 15 cost 900k at chance 2" is a fact; "level 15 cost 900k" is
 *  an anecdote. Rank and rarity ride along because the game's price for a
 *  level depends on them: an average over every piece fits none of them. */
export function levelKey(
  level: number,
  chance: number | undefined,
  piece: Partial<PieceDims>,
): string {
  return `${level}|${chance ?? ""}|${dimsKey(piece)}`;
}

export type CostBucket = PieceDims & { level: number; chance: number | null };

/** A level-bucket key, parsed back. `null` for anything that is not one.
 *  Only the live shape reads; the loader migrates older ones
 *  (`liveLevelKey`). */
export function parseLevelKey(key: string): CostBucket | null {
  const parts = key.split("|");
  if (parts.length !== 6) return null;
  const level = Number(parts[0]);
  const chance = parts[1] === "" ? null : Number(parts[1]);
  const dims = parseDims(parts.slice(2));
  if (!dims || !Number.isInteger(level) || (chance != null && !Number.isInteger(chance)))
    return null;
  return { ...dims, level, chance };
}

/** Migration (rank, rarity and set recorded): a level key in the
 *  live shape. The older `level` and `level|chance` read with the piece
 *  unknown. `null` for anything that is no key at all. */
function liveLevelKey(key: string): string | null {
  if (parseLevelKey(key)) return key;
  const [level, band = "", ...rest] = key.split("|");
  if (rest.length > 0) return null;
  const live = `${level}|${band}|${dimsKey(NO_DIMS)}`;
  return parseLevelKey(live) ? live : null;
}

/** Every cost observation bucket with its totals — what the screen filters. */
export function costBuckets(stats: GearStats): (CostBucket & { silver: number; count: number })[] {
  return Object.entries(stats.levels).flatMap(([key, held]) => {
    const parsed = parseLevelKey(key);
    return parsed && held.count > 0 ? [{ ...parsed, silver: held.silver, count: held.count }] : [];
  });
}

/** Every roll bucket with its count — what the screen filters. */
export function rollBuckets(stats: GearStats): (RollBucket & { count: number })[] {
  return Object.entries(stats.rolls).flatMap(([key, count]) => {
    const parsed = parseBucketKey(key);
    return parsed && count > 0 ? [{ ...parsed, count }] : [];
  });
}

/** The account's gear record. Every field is a running total — nothing here
 *  grows with the number of upgrades, only with the number of DISTINCT
 *  combinations (level or milestone × stat, × slot, rank, rarity and set)
 *  the account's runs have met, which is bounded by the game. */
export type GearStats = {
  /** Total silver the app's upgrade runs have spent. */
  silverSpent: number;
  /** How many upgrade steps landed (one per level gained). */
  upgrades: number;
  /** How many of those failed — the game's own failed-upgrade outcome. */
  failures: number;
  /** `bucketKey` → how many milestone rolls landed on that stat, at that
   *  milestone, on that kind of piece. */
  rolls: Record<string, number>;
  /** `levelKey` → what reaching that level has cost, and how often it has been
   *  reached. Two counters rather than a list, so an average is available
   *  without keeping a row per upgrade — the same reason `rolls` is counters.
   *
   *  This is the answer to "what will taking a piece to +12 cost me": it
   *  accumulates over time, and one observation is a whole level (every
   *  attempt inside it), which is the granularity the game hands back. */
  levels: Record<string, { silver: number; count: number }>;
  /** When the record last changed (epoch ms) — the screen states it so an
   *  empty screen can say "nothing recorded yet" rather than looking broken. */
  updatedMs: number;
};

/** An account with no history yet. Frozen: it is handed out as a default and
 *  must never be mutated in place by a caller. */
export const EMPTY_GEAR_STATS: GearStats = Object.freeze({
  silverSpent: 0,
  upgrades: 0,
  failures: 0,
  rolls: Object.freeze({}) as Record<string, number>,
  levels: Object.freeze({}) as Record<string, { silver: number; count: number }>,
  updatedMs: 0,
});

/** A finite, non-negative integer, or 0 — the one coercion every counter in
 *  the tolerant decode goes through. */
function count(raw: unknown): number {
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
}

/** The stored record still holds a key in an older shape: the loader that
 *  read it writes the live record back (docs/stored-data.md), once. */
export function gearStatsStale(raw: unknown): boolean {
  if (raw == null || typeof raw !== "object") return false;
  const g = raw as { rolls?: unknown; levels?: unknown };
  const keys = (o: unknown) => (o && typeof o === "object" ? Object.keys(o) : []);
  return (
    keys(g.rolls).some((k) => !parseBucketKey(k)) || keys(g.levels).some((k) => !parseLevelKey(k))
  );
}

/**
 * Tolerant decode of the stored family — THE one door, like `decodeTags`, and
 * the one place an older key shape is read (`liveBucketKey`, `liveLevelKey`):
 * past it every key is live. Two keys that migrate to one bucket add up.
 *
 * A store row in any other shape reads as an empty record rather than throwing:
 * a statistics screen that renders nothing is a far better failure than an
 * account that will not load.
 */
export function decodeGearStats(raw: unknown): GearStats {
  if (raw == null || typeof raw !== "object") return EMPTY_GEAR_STATS;
  const g = raw as Partial<GearStats>;
  const rolls: Record<string, number> = {};
  if (g.rolls != null && typeof g.rolls === "object") {
    for (const [key, value] of Object.entries(g.rolls as Record<string, unknown>)) {
      // A key that is not a bucket names no bucket — dropped rather than kept
      // as a row the screen cannot label.
      const n = count(value);
      const live = liveBucketKey(key);
      if (n > 0 && live) rolls[live] = (rolls[live] ?? 0) + n;
    }
  }
  // Per-level costs, same tolerance as the roll buckets: a malformed key or a
  // non-numeric counter costs its own bucket, never the screen.
  const levels: Record<string, { silver: number; count: number }> = {};
  if (g.levels != null && typeof g.levels === "object") {
    for (const [key, value] of Object.entries(g.levels as Record<string, unknown>)) {
      const live = liveLevelKey(key);
      if (value == null || typeof value !== "object" || !live) continue;
      const held = value as { silver?: unknown; count?: unknown };
      const n = count(held.count);
      const before = levels[live] ?? { silver: 0, count: 0 };
      if (n > 0)
        levels[live] = { silver: before.silver + count(held.silver), count: before.count + n };
    }
  }
  return {
    silverSpent: count(g.silverSpent),
    upgrades: count(g.upgrades),
    failures: count(g.failures),
    rolls,
    levels,
    updatedMs: count(g.updatedMs),
  };
}

/**
 * One LEVEL's outcome, as the run reports it.
 *
 * A level, not an attempt — that is the granularity the game hands back and
 * the granularity the record needs. The fast upgrade
 * route resolves however many attempts a level takes in about a second and
 * only moves the silver total, so `silver` here is the whole level's cost
 * including every failed try inside it. Asking for per-attempt figures would
 * mean a round trip each, and the record asks aggregate questions anyway.
 */
export type UpgradeOutcome = Partial<PieceDims> & {
  /** The slot the piece sits in (`UiPiece.slot`); its rank, rarity and set
   *  (`PieceDims`) ride along when the run knows the piece. */
  slot: number;
  /** The level the piece started at, and the one it REACHED — one backend
   *  call walks every level between, so an outcome is a RANGE of levels
   *  and the record spreads it over them (a milestone level among them is
   *  what grants a roll). Equal = the piece did not move (out of silver, a
   *  rejected command), which the record counts as a failure. */
  levelBefore: number;
  levelAfter: number;
  /** Silver the whole walk cost — every attempt of every level, landed or
   *  lost. Measured as the account's silver before minus after. */
  silver: number;
  /** The game's own stated chance BAND for this level, as it read before the
   *  attempt (`UpgradeChances.UpgradeChance(artifact)` — the screen's
   *  "Upgrade Chance: High"). A band, not a percentage. Recorded because a
   *  cost drawn from a random process only means something beside the odds
   *  that produced it; absent when it could not be read. */
  chance?: number;
};

/** One substat roll a walk brought: the milestone (`UNKNOWN` when the walk
 *  passed several), the stat in the model's `"statId:flat|pct"` vocabulary,
 *  and whether the milestone UNLOCKED it rather than raised one that was
 *  there. Those are different questions ("what does a fresh line roll as" vs
 *  "what gets fed"), so the bucket key keeps them apart. */
export type Roll = Pick<RollBucket, "milestone" | "statKey" | "unlocked">;

/**
 * One step folded into the record. Pure, and returns a NEW object: the caller
 * owns when it is written, and the store save stays its decision.
 *
 * O(1) — one object spread and one counter bump — which is what lets a run call
 * it after every single piece without the run getting slower as it goes.
 */
export function recordUpgrade(stats: GearStats, outcome: UpgradeOutcome, nowMs: number): GearStats {
  const gained = Math.max(0, outcome.levelAfter - outcome.levelBefore);
  const failed = gained === 0;
  const silver = Math.max(0, Math.round(outcome.silver));
  const next: GearStats = {
    silverSpent: stats.silverSpent + silver,
    upgrades: stats.upgrades + gained,
    failures: stats.failures + (failed ? 1 : 0),
    rolls: stats.rolls,
    levels: stats.levels,
    updatedMs: nowMs,
  };
  if (!failed) {
    // One walk bills every level it crossed in one figure; the game does not
    // say what each cost. Spread evenly: an AVERAGE per level reached, which
    // is what the cost table asks — "what does a level cost" — and the
    // honest reading of a figure that covers several.
    const perLevel = silver / gained;
    const levels = { ...stats.levels };
    for (let level = outcome.levelBefore + 1; level <= outcome.levelAfter; level++) {
      const key = levelKey(level, outcome.chance, outcome);
      const held = levels[key] ?? { silver: 0, count: 0 };
      levels[key] = { silver: held.silver + Math.round(perLevel), count: held.count + 1 };
    }
    next.levels = levels;
  }
  return next;
}

/** One piece's whole walk folded into the record: what its steps cost, and
 *  where its rolls landed (`upgradeTo`). */
export function recordWalk(
  stats: GearStats,
  piece: PieceDims | undefined,
  walk: {
    steps: readonly (Omit<UpgradeOutcome, "slot" | "chance"> & { chance: number | null })[];
    rolls: readonly Roll[];
  },
  nowMs: number,
): GearStats {
  const dims = pieceDims(piece);
  let out = stats;
  for (const { levelBefore, levelAfter, silver, chance } of walk.steps) {
    const step = { ...dims, levelBefore, levelAfter, silver, chance: chance ?? undefined };
    out = recordUpgrade(out, step, nowMs);
  }
  if (!walk.rolls.length) return out;
  const rolls = { ...out.rolls };
  for (const r of walk.rolls) {
    const key = bucketKey(dims, r.milestone, r.statKey, r.unlocked);
    rolls[key] = (rolls[key] ?? 0) + 1;
  }
  return { ...out, rolls };
}

/** The roll grid the statistics screen draws: slot × stat, at one milestone
 *  or (`null`) every one. Each cell's share is of its SLOT's rolls, so a row
 *  reads "where did this slot's rolls go"; `peak` is the largest share, the
 *  one the screen paints deepest. Slots and stat keys are the observed ones
 *  only, in the order the caller sorts them. */
export type RollGrid = {
  slots: number[];
  statKeys: string[];
  /** `slot|statKey` → rolls. */
  cells: Map<string, number>;
  /** slot → rolls in that row. */
  rowTotals: Map<number, number>;
  peak: number;
};

export function rollGrid(
  buckets: readonly (RollBucket & { count: number })[],
  milestone: number | null,
): RollGrid {
  const cells = new Map<string, number>();
  const rowTotals = new Map<number, number>();
  const statKeys = new Set<string>();
  for (const { count: n, ...parsed } of buckets) {
    if (milestone != null && parsed.milestone !== milestone) continue;
    statKeys.add(parsed.statKey);
    const cell = `${parsed.slot}|${parsed.statKey}`;
    cells.set(cell, (cells.get(cell) ?? 0) + n);
    rowTotals.set(parsed.slot, (rowTotals.get(parsed.slot) ?? 0) + n);
  }
  let peak = 0;
  for (const [cell, n] of cells) {
    const total = rowTotals.get(Number(cell.split("|")[0])) ?? 0;
    if (total > 0) peak = Math.max(peak, n / total);
  }
  return { slots: [...rowTotals.keys()], statKeys: [...statKeys], cells, rowTotals, peak };
}

/** One average per level from +1 to `maxLevel`, the chance bands folded
 *  together (weighted by how often each was reached); `null` where the level
 *  was never reached. The bars of the cost chart. */
export function levelAverages(
  buckets: readonly (CostBucket & { silver: number; count: number })[],
  maxLevel: number,
): ({ avg: number; count: number } | null)[] {
  const by = new Map<number, { silver: number; count: number }>();
  for (const c of buckets) {
    const held = by.get(c.level) ?? { silver: 0, count: 0 };
    by.set(c.level, { silver: held.silver + c.silver, count: held.count + c.count });
  }
  return Array.from({ length: maxLevel }, (_, i) => {
    const held = by.get(i + 1);
    return held ? { avg: Math.round(held.silver / held.count), count: held.count } : null;
  });
}

/** What taking a piece from +0 to `level` costs: the sum of every level's
 *  average on the way. `null` while a level on the way was never reached —
 *  a sum with a gap in it would read as a price and be too low. */
export function costToReach(
  averages: readonly ({ avg: number } | null)[],
  level: number,
): number | null {
  let sum = 0;
  for (let i = 0; i < level; i++) {
    const held = averages[i];
    if (!held) return null;
    sum += held.avg;
  }
  return sum;
}
/** Total observations — the denominator every percentage on the screen is
 *  read against, and what tells "no data" from "no rolls on this stat". */
export function totalRolls(stats: GearStats): number {
  let n = 0;
  for (const v of Object.values(stats.rolls)) n += v;
  return n;
}
