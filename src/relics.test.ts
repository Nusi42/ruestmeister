/**
 * The relic arithmetic the Relics page plans with, held to the game's own
 * tables (docs/reference/data/relic-upgrade.md: 0→3 cost 39, 3→6 cost 75 —
 * measured live; Rare relics sell for 40).
 *
 * Run: `npm run test:unit` — this and its siblings, through vite. Plain
 * asserts, no framework and no Node types (this file sits in the app's
 * program, which has none).
 */
import {
  levelCost,
  rankNumber,
  relicSellPrice,
  STONES,
  stonePrices,
  topLevel,
  RELIC_TOP_RANK,
} from "./relics";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`relics: ${what}`);
};

ok(levelCost(0, 3) === 39, "levels 1..3 cost 10 + 13 + 16");
ok(levelCost(3, 6) === 75, "levels 4..6 cost 20 + 24 + 31");
ok(levelCost(0, 18) === 2182, "the whole ladder");
ok(levelCost(5, 5) === 0, "no levels, no cost");
ok(topLevel(1) === 3 && topLevel(4) === 12 && topLevel(6) === 18, "three levels per rank");
ok(RELIC_TOP_RANK === 6, "six ranks");
ok(rankNumber("Rank4") === 4 && rankNumber("Elsewhere") === 0, "rank names read by their prefix");
ok(relicSellPrice(2) === 40, "a Rare relic (Mask of Rage) sells for 40");
ok(STONES.length > 0, "the gem kinds ship");
const rare = STONES.find((s) => s.rarity === "Rare");
ok(
  rare != null && stonePrices(rare.id).sell === 20 && stonePrices(rare.id).takeOut === 40,
  "a Rare gem sells for 20 and costs 40 to take out",
);
