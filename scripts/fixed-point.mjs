// The game's deterministic fixed-point number type, decoded — the one place
// the dump scripts agree on how a `Fixed` becomes a JSON number.
//
//   import { snapFixed, fixedScale } from "./fixed-point.mjs";
//   value: snapFixed(rawValue)
//
// WHY SNAPPING. The engine stores these as binary fixed-point (Q32.32), so a
// designer's 0.05 comes back 0.049999999813735485 and a 6.20 comes back
// 6.199999999953434. Written straight out, that dirt lands in the committed
// corpora: it survives every re-dump, churns diffs on nothing, and reads as
// false precision to anyone looking at the file. The SSOT says so in
// `game-surface.json` (`stageTuning`, and `staticData._fixedPointComment`):
// a Fixed must be read at its raw field, scaled by fracBits, AND SNAPPED.
//
// The GRID is the SSOT's too (`battle.decodeGrid`) — this file is the JS twin
// of `optimizer::pool::snap_fixed`, and the two must snap to the same places
// or the checked-in corpora and the solver decode one `Fixed` to two numbers.

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SURFACE = JSON.parse(
  readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "..", "shared", "game-surface.json"),
    "utf8",
  ),
);

/** SSOT `staticData.fixedPoint` — the raw field's name and the fraction bits. */
export const FIXED = SURFACE.staticData.fixedPoint;

/** The divisor a raw fixed-point integer is scaled by (2^fracBits). */
export const fixedScale = 2 ** FIXED.fracBits;

/** SSOT `battle.decodeGrid` — the grid a decoded `Fixed` snaps to, as a
 *  divisor (10000 = 1e-4). The Rust half reads the same number. */
export const DECODE_GRID = SURFACE.battle.decodeGrid;

/**
 * One raw fixed-point integer as the number the designer typed.
 * `null`/`undefined` in, `null` out — an absent Fixed is not a zero.
 */
export function snapFixed(raw) {
  if (raw == null) return null;
  return Math.round((Number(raw) / fixedScale) * DECODE_GRID) / DECODE_GRID;
}
