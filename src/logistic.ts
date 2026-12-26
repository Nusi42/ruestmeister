// THE LEARNED MODELS' SHARED CORE: how a past fight still counts, and the
// one logistic fit both the arena chances (`src/arenaModel.ts`) and the
// board model (`src/boardModel.ts`) are learned with. Pure: no React, no api.

import { DAY_MS } from "./timeUnits";

/** How much a fight still counts (Settings): its weight halves every
 *  `fadeDays` (0 = never), and one older than `fromDays` counts nothing
 *  (0 = every fight). The arena's alone (Settings › Arena; the board model
 *  sets none): `regearPct`, the power move that tells an enemy's regear
 *  (`powerMoved`), none set, the shipped share; `metaMs`, the day the meta
 *  changed, a fight before it counting `metaShare` (0..1) of what it would,
 *  0 = nothing. */
export type LearnFrom = {
  nowMs: number;
  fadeDays: number;
  fromDays: number;
  regearPct?: number;
  metaMs?: number;
  metaShare?: number;
};
export const LEARN_ALL: LearnFrom = { nowMs: 0, fadeDays: 0, fromDays: 0 };

export function weightOf(atMs: number, h: LearnFrom): number {
  const age = Math.max(0, h.nowMs - atMs);
  if (h.fromDays > 0 && age > h.fromDays * DAY_MS) return 0;
  const before = h.metaMs != null && atMs < h.metaMs ? (h.metaShare ?? 1) : 1;
  return before * (h.fadeDays > 0 ? 0.5 ** (age / (h.fadeDays * DAY_MS)) : 1);
}

/** The value at the middle of the weight: the smallest `x` whose own
 *  weight and every smaller one's pass half the total. When the weight
 *  below reaches exactly half, `tie` says which side: `upper` (default,
 *  with equal weights the upper middle of an even count, as
 *  `xs.sort()[n / 2]`), `lower`, or `mid`, the two averaged (the plain
 *  median). Weightless values do not count; null when nothing weighs. */
export function weightedMedian(
  xs: readonly { x: number; wt: number }[],
  tie: "upper" | "lower" | "mid" = "upper",
): number | null {
  const s = xs.filter((p) => p.wt > 0).sort((a, b) => a.x - b.x);
  const half = s.reduce((sum, p) => sum + p.wt, 0) / 2;
  let run = 0;
  for (const [i, p] of s.entries()) {
    run += p.wt;
    const next = s[i + 1];
    // Exactly half below (within rounding): the middle sits between this
    // value and the next.
    if (Math.abs(run - half) < 1e-9 && next && tie !== "upper")
      return tie === "lower" ? p.x : (p.x + next.x) / 2;
    if (run > half + 1e-9 || !next) return p.x;
  }
  return null;
}

/** One example: its features by name, won or not, and how much it counts. */
export type Row = { f: ReadonlyMap<string, number>; y: 0 | 1; wt: number };

export const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const ITERATIONS = 250;
const RATE = 0.5;

/**
 * Fits a weight per feature: weighted logistic loss plus each feature's
 * pull toward its centre (`pullOf` its strength, `centreOf` where it pulls
 * to — 0 unless said), by full-batch AdaGrad. A few thousand examples of a
 * few dozen features fit in milliseconds. Answers the weights with the
 * names in the order they were first met.
 */
export function fitLogistic(
  rows: readonly Row[],
  pullOf: (name: string) => number,
  centreOf: (name: string) => number = () => 0,
): { names: string[]; w: Float64Array } {
  const index = new Map<string, number>();
  const idx = (k: string) => {
    let i = index.get(k);
    if (i == null) {
      i = index.size;
      index.set(k, i);
    }
    return i;
  };
  // Every row's features in ONE pair of flat arrays (row r is
  // `start[r]..start[r+1]`): the loop below walks memory in order.
  const start = new Int32Array(rows.length + 1);
  rows.forEach((r, k) => (start[k + 1] = start[k]! + r.f.size));
  const fi = new Int32Array(start[rows.length]!);
  const fx = new Float64Array(fi.length);
  rows.forEach((r, k) => {
    let j = start[k]!;
    for (const [name, x] of r.f) {
      fi[j] = idx(name);
      fx[j++] = x;
    }
  });
  const ys = Float64Array.from(rows, (r) => r.y);
  const wts = Float64Array.from(rows, (r) => r.wt);
  const n = index.size;
  const names = [...index.keys()];
  const pull = Float64Array.from(names.map(pullOf));
  const centre = Float64Array.from(names.map(centreOf));
  // Starting at the centre: a short log moves little from it.
  const w = Float64Array.from(centre);
  const g2 = new Float64Array(n);
  const grad = new Float64Array(n);
  for (let it = 0; it < ITERATIONS; it++) {
    for (let k = 0; k < n; k++) grad[k] = pull[k]! * (w[k]! - centre[k]!);
    for (let r = 0; r < rows.length; r++) {
      const a = start[r]!;
      const b = start[r + 1]!;
      let z = 0;
      for (let j = a; j < b; j++) z += w[fi[j]!]! * fx[j]!;
      const e = wts[r]! * (sigmoid(z) - ys[r]!);
      for (let j = a; j < b; j++) grad[fi[j]!]! += e * fx[j]!;
    }
    for (let k = 0; k < n; k++) {
      g2[k]! += grad[k]! * grad[k]!;
      if (g2[k]! > 0) w[k]! -= (RATE * grad[k]!) / Math.sqrt(g2[k]!);
    }
  }
  return { names, w };
}
