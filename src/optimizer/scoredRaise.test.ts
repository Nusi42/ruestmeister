/**
 * `scoredRaise`: the level, rank and ascension the Level and ascension row
 * scores a champion at stay inside the game's caps — the UI's mirror of Rust
 * `Raise::level_rank` and `ascended_variant`, which pin the same cases.
 *
 * Run: `npm run test:unit`.
 */
import { scoredRaise } from "./model";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`scoredRaise: ${what}`);
};

// A made-up Epic (starting rank 4) at level 29, unascended; her type tops
// out at ascension 3.
const champ = { level: 29, grade: 4, ascension: 0, rarityId: 4 };
const top = 3;
const at = (
  ascendedLevel: number | null,
  ascendedRank: number | null,
  ascendedAscension: number | null,
  maxAscended = true,
) =>
  Object.values(
    scoredRaise(champ, { maxAscended, ascendedLevel, ascendedRank, ascendedAscension }, top),
  ).join("/");

ok(at(null, null, null, false) === "29/4/0", "off: her own");
ok(at(null, null, null) === "60/6/3", "empty: the top of each");
ok(at(null, 4, null) === "40/4/3", "a rank alone: its level cap");
ok(at(29, 4, 0) === "29/4/0", "her own, typed in");
ok(at(55, 4, null) === "40/4/3", "above the rank's cap: the cap");
ok(at(20, 2, null) === "20/4/3", "below her starting rank: that rank");
ok(at(null, null, 9) === "60/6/3", "above her top ascension: her top");
// Ascension needs rank 2 and goes no higher than the rank: a made-up
// Common (starting rank 1) whose type tops out at 6.
const common = { level: 10, grade: 1, ascension: 0, rarityId: 1 };
const of = (ascendedRank: number | null, ascendedAscension: number | null) =>
  scoredRaise(
    common,
    { maxAscended: true, ascendedLevel: null, ascendedRank, ascendedAscension },
    6,
  ).ascension;
ok(of(1, null) === 0, "rank 1 cannot ascend");
ok(of(3, null) === 3, "empty: as far as the rank");
ok(of(3, 5) === 3, "above the rank: the rank");
ok(of(null, null) === 6, "rank 6: her top");
