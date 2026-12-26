/**
 * The Relics page's decisions: rule verdicts (in rule order, the four
 * counts, an equipped relic never used up), the ledger, and the Grow planner
 * — including the chain that MAKES rank-2 food out of rank-1 relics when the
 * rank runs short. Made-up ids throughout.
 *
 * Run: `npm run test:unit` — this and its siblings, through vite. Plain
 * asserts, no framework and no Node types (this file sits in the app's
 * program, which has none).
 */
import type { OwnedRelic, RelicInventory } from "./api";
import { levelCost } from "./relics";
import {
  claimed,
  compareStrategies,
  foodOrder,
  foodPicks,
  growPool,
  ledger,
  isOldPlan,
  loadRelicPlan,
  markRelic,
  resetRules,
  DEFAULT_RULES,
  DEFAULT_GEM_RULES,
  isHandRule,
  EMPTY_PLAN,
  planAll,
  planGrowth,
  relicVerdicts,
  gemVerdicts,
  asNewRelics,
  fromRankBelow,
  shortfall,
  suggestStrategy,
  type FilterRule,
} from "./relicPlan";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`relicPlan: ${what}`);
};

const relic = (
  id: number,
  typeId: number,
  rank: number,
  level: number,
  extra: Partial<OwnedRelic> = {},
): OwnedRelic => ({
  id,
  typeId,
  rank,
  level,
  equipped: false,
  sockets: [],
  ...extra,
});

// ---- counts --------------------------------------------------------------
const byNum = (a: number, b: number) => a - b;
const kindOfTens = (x: number) => Math.floor(x / 10);
ok(
  claimed([11, 12, 21, 22, 23], { kind: "bestEach", n: 1 }, byNum, kindOfTens).join() === "11,21",
  "best N of each kind",
);
ok(
  claimed([11, 12, 21, 22, 23], { kind: "allButBestEach", n: 1 }, byNum, kindOfTens).join() ===
    "12,22,23",
  "all but the best N of each kind",
);

// ---- verdicts --------------------------------------------------------------
const relics = [
  relic(1, 2, 1, 0),
  relic(2, 2, 1, 0),
  relic(3, 2, 1, 3),
  relic(4, 20, 4, 9, { equipped: true }),
];
const everything = () => () => true;
const kindIs = (typeId: number) => () => (r: OwnedRelic) => r.typeId === typeId;
const keepBest: FilterRule = {
  id: 1,
  verdict: "keep",
  count: { kind: "bestEach", n: 1 },
  where: {},
};
const sellAll: FilterRule = { id: 2, verdict: "sell", count: { kind: "all" }, where: {} };
const foodBest: FilterRule = {
  id: 3,
  verdict: "food",
  count: { kind: "bestEach", n: 1 },
  where: {},
};
const v = relicVerdicts(relics, [keepBest, sellAll], {}, everything);
ok(v.get(3)?.verdict === "keep" && v.get(4)?.verdict === "keep", "the first rule decides");
ok(v.get(1)?.rule === 2 && v.get(2)?.rule === 2, "a later rule takes what is left");
const swapped = relicVerdicts(relics, [sellAll, keepBest], {}, everything);
ok(swapped.get(3)?.verdict === "sell", "the order of the rules decides, not the verdict");
ok(swapped.get(4)?.verdict === "keep", "an equipped relic falls through to Keep");
const rest = relicVerdicts(relics, [keepBest, foodBest], {}, everything);
ok(
  rest.get(1)?.verdict === "food" && !rest.has(2),
  "a later rule's best are the best of the relics still undecided",
);
const narrow = relicVerdicts(relics, [{ ...keepBest, where: {} }], {}, kindIs(20));
ok(narrow.size === 1 && narrow.has(4), "a rule decides only what its filter names");
const worn = relicVerdicts(
  relics,
  [{ id: 1, verdict: "sell", count: { kind: "all" }, where: {} }],
  {},
  everything,
);
ok(!worn.has(4), "an equipped relic is never sold");

// A Keep number counts only what nobody wears; worn matches are kept outside it.
{
  const owned = [
    relic(1, 2, 3, 0, { equipped: true }),
    relic(2, 2, 2, 0),
    relic(3, 2, 1, 0),
    relic(4, 2, 1, 0),
  ];
  const keepOne: FilterRule = {
    id: 1,
    verdict: "keep",
    count: { kind: "bestEach", n: 1 },
    where: {},
  };
  const eat: FilterRule = { id: 2, verdict: "food", count: { kind: "all" }, where: {} };
  const by = (rules: FilterRule[]) => relicVerdicts(owned, rules, {}, everything);
  const plain = by([keepOne, eat]);
  ok(
    plain.get(1)?.verdict === "keep" &&
      plain.get(2)?.verdict === "keep" &&
      plain.get(3)?.verdict === "food",
    "a worn relic is kept outside the number: the best unworn one is kept too",
  );
  const withWorn = by([{ ...keepOne, countWorn: true }, eat]);
  ok(
    withWorn.get(1)?.verdict === "keep" && withWorn.get(2)?.verdict === "food",
    "with the option the worn one uses up the number",
  );
}

// A gemstone is worn only when a champion wears its relic.
{
  const stones = [
    { id: 1, typeId: 5, equipped: true },
    { id: 2, typeId: 5, equipped: true },
    { id: 3, typeId: 5, equipped: false },
  ];
  const rule = {
    id: 1,
    verdict: "keep" as const,
    count: { kind: "bestEach" as const, n: 1 },
    where: {},
  };
  const any = () => () => true;
  const rank = () => 0;
  const g = gemVerdicts(stones, [rule], any, rank, new Set([1]));
  ok(
    g.get(1)?.verdict === "keep" && g.get(2)?.verdict === "keep" && !g.has(3),
    "a gemstone in a worn relic is outside the number; one in an unworn relic counts",
  );
}

// Marks by hand decide at the hand rule's place among the rules.
const marked = markRelic(markRelic(EMPTY_PLAN, 1, "keep"), 4, "food");
ok(
  marked.rules.length === 1 && "hand" in marked.rules[0],
  "the first mark puts the hand rule at the top",
);
const byHand = relicVerdicts(relics, [...marked.rules, sellAll], marked.marks, everything);
ok(byHand.get(1)?.verdict === "keep", "a relic marked Keep is kept");
ok(byHand.get(2)?.verdict === "sell", "an unmarked relic falls through to the rules below");
ok(byHand.get(4)?.verdict === undefined, "an equipped relic marked Food is never food");
const handLast = relicVerdicts(relics, [sellAll, ...marked.rules], marked.marks, everything);
ok(handLast.get(1)?.verdict === "sell", "a rule above the hand rule comes first");
ok(
  markRelic(marked, 1, null).marks["1"] === undefined &&
    markRelic(marked, 1, null).rules.length === 1,
  "clearing a mark keeps the hand rule where the user put it",
);

// ---- the ledger ------------------------------------------------------------
const inv: RelicInventory = {
  relics: [
    relic(10, 9, 2, 6), // the relic to grow, rank 2 at its top level
    relic(11, 2, 1, 0),
    relic(12, 2, 1, 0),
    relic(13, 2, 1, 0),
    relic(14, 2, 1, 0),
    relic(15, 11, 2, 0),
    relic(16, 11, 2, 0, { sockets: [{ shape: "Circle", stoneId: 7 }] }),
  ],
  stones: [],
  basalt: [0, 0, 0, 0, 0],
  starstones: 10_000,
};
const food = relicVerdicts(
  inv.relics,
  [{ id: 1, verdict: "food", count: { kind: "all" }, where: {} }],
  {},
  everything,
);
const rows = ledger(inv, food, [{ relicId: 10, rank: 3 }]);
ok(
  rows[0].food === 4 && rows[1].food === 1,
  "food counts per rank, gemstone holders and the planned relic excluded",
);
ok(rows[1].need === 2 && rows[1].left === -1, "rank 2 needs 2 and holds 1");

// ---- the grow planner ------------------------------------------------------
const pool = growPool(
  inv,
  food,
  { food: true, spare: false, basalt: [true, true, true, false, false] },
  new Set([10]),
);
ok(!pool.relics.some((r) => r.id === 16), "a relic holding gemstones is never planned in");
const plan = planGrowth(inv.relics[0], 3, pool, "balanced");
ok(plan.reached === 3 && plan.short == null, "rank 2 → 3 reached");
// Rank 2 holds one food relic: the second is MADE from a rank-1 relic —
// levelled 0 → 3 (39 Starstones) and ranked up with one more rank-1 relic.
const made = plan.steps.filter((s) => s.madeFor != null);
ok(made.length === 2, "one level step and one rank step make the missing rank-2 relic");
ok(made[0].kind === "level" && made[0].cost === 39, "the made relic is levelled 0 → 3 for 39");
const last = plan.steps[plan.steps.length - 1];
ok(
  last.kind === "rank" && last.relicId === 10 && last.materialIds.length === 2,
  "the final rank up uses two rank-2 relics",
);
ok(plan.starstones === 39 && plan.usedUp.length === 3, "39 Starstones, three relics used up");

const selfPool = growPool(
  inv,
  food,
  { food: true, spare: false, basalt: [true, true, true, false, false] },
  new Set(),
);
const self = planGrowth(inv.relics[0], 3, selfPool, "balanced");
ok(!self.usedUp.includes(10), "the relic being grown is never its own food");

const short = planGrowth(
  relic(20, 9, 2, 6),
  3,
  { relics: [], basalt: [0, 0, 0, 0, 0], starstones: 0 },
  "balanced",
);
ok(
  short.reached === 2 && short.steps.length === 0 && short.short?.rank === 2,
  "nothing to use: stops at its own rank, untouched",
);
const broke = planGrowth(
  relic(20, 9, 2, 6),
  3,
  { relics: [], basalt: [0, 0, 0, 0, 0], starstones: 0 },
  "balanced",
);
ok(broke.short?.reason === "items", "no Starstones held, but it is the items that lack");
const unleveled = planGrowth(
  relic(20, 9, 2, 0),
  3,
  { relics: [], basalt: [0, 0, 0, 0, 0], starstones: 100000 },
  "balanced",
);
ok(
  unleveled.level === 6 &&
    unleveled.reached === 2 &&
    unleveled.steps.length === 1 &&
    unleveled.short?.reason === "items",
  "a rank up that cannot be paid still levels it to the top of its rank",
);
const poor = planGrowth(
  relic(20, 9, 2, 0),
  3,
  { relics: [], basalt: [0, 0, 0, 0, 0], starstones: levelCost(0, 4) },
  "balanced",
);
ok(poor.level === 4 && poor.steps.length === 1, "short of Starstones too: as far as they go");
const ranked = planGrowth(
  relic(20, 9, 2, 6),
  { rank: 3, level: 9 },
  { relics: [], basalt: [0, 2, 0, 0, 0], starstones: 0 },
  "balanced",
);
ok(
  ranked.reached === 3 && ranked.level === 6 && ranked.short != null,
  "the rank reached without the Starstones for its level",
);
const empty = () => ({ relics: [], basalt: [0, 0, 0, 0, 0], starstones: 0 });
const lackBasalt = shortfall(relic(20, 9, 2, 6), 3, empty(), "saveRelics");
ok(
  lackBasalt.basalt[1] === 2 &&
    lackBasalt.relics.every((n) => n === 0) &&
    lackBasalt.starstones === 0,
  "Basalt first lacks two rank-2 Basalt",
);
const lackRelics = shortfall(relic(20, 9, 2, 0), 3, empty(), "saveBasalt");
ok(
  lackRelics.relics[1] === 2 &&
    lackRelics.basalt.every((n) => n === 0) &&
    lackRelics.starstones > 0 &&
    lackRelics.goalStarstones === lackRelics.starstones,
  "Relics first lacks two rank-2 relics and the Starstones to level it",
);

// Five rank-5 relics from rank 4: five relics to rank up, four items each.
const below = fromRankBelow(5, 5);
ok(
  below?.rank === 4 && below.level === 12 && below.relics === 5 && below.either === 20,
  "what the rank below takes",
);
// Level 0 → 9 is 260 and 9 → 12 is 284, for each of the five.
ok(below?.starstones === 5 * (260 + 284), "their Starstones, from level 0");
ok(fromRankBelow(1, 1) == null, "nothing is below rank 1");

// Missing relics as new ones: rank 4 ×3 and rank 5 ×5 from Legendary
// (drops at rank 3) is 3·4 + 5·4·5; Rare (rank 1) 3·4! + 5·5!.
const fresh = new Map(asNewRelics([0, 0, 0, 3, 5]).map((f) => [f.rarity, f.count]));
ok(fresh.get("Legendary") === 112 && fresh.get("Rare") === 672, "new relics by rarity");
// Their Starstones from Legendary: a rank-4 one levels its base 0 → 9 (260);
// a rank-5 one is five of those plus its base 9 → 12 (284): 3·260 + 5·1,584.
ok(
  asNewRelics([0, 0, 0, 3, 5]).find((f) => f.rarity === "Legendary")?.starstones === 8700,
  "the Starstones that make them",
);
ok(
  !asNewRelics([0, 1, 0, 0, 0]).some((f) => f.rarity === "Legendary"),
  "too high a rarity: left out",
);

// The three strategies on the same pool: Basalt where it may, or never.
const withBasalt = { ...inv, basalt: [5, 5, 0, 0, 0] };
const three = compareStrategies(
  withBasalt.relics[0],
  3,
  growPool(
    withBasalt,
    food,
    { food: true, spare: false, basalt: [true, true, true, false, false] },
    new Set([10]),
  ),
);
ok(
  three.saveBasalt.basaltUsed.every((n) => n === 0),
  "Save Basalt uses none",
);
ok(
  three.saveRelics.basaltUsed[1] === 2 && three.saveRelics.usedUp.length === 0,
  "Save relics pays rank 2 with Basalt only",
);
ok(three.balanced.usedUp.length >= 1, "Balanced uses relics first");

// Every plan on one pool: the first takes the food, the second goes short.
const two = planAll(
  { ...inv, relics: [...inv.relics, relic(30, 9, 2, 6)] },
  loadRelicPlan({
    plans: [
      { relicId: 10, rank: 3 },
      { relicId: 30, rank: 3 },
    ],
    use: { food: true },
  }),
  food,
  "balanced",
);
ok(
  two[0].growth.reached === 3 && two[1].growth.reached === 2,
  "an earlier plan takes the food first",
);
// The second still has two rank-1 relics to make one rank-2 relic from:
// it lacks ONE rank-2 Basalt, not two.
ok(
  two[0].lack == null && two[1].lack?.basalt[1] === 1 && two[1].lack.starstones === 0,
  "a short plan lacks only what the leftovers cannot make",
);

// Each way is an order, not a ban: Relics first falls back to Basalt when
// no relic of the rank is left and none can be made.
const lone = { relics: [], basalt: [0, 2, 0, 0, 0], starstones: 0 };
const fallback = planGrowth(
  relic(40, 9, 2, 6),
  3,
  { ...lone, basalt: [...lone.basalt] },
  "saveBasalt",
);
ok(fallback.short == null && fallback.basaltUsed[1] === 2, "Relics first pays with Basalt last");
ok(
  suggestStrategy(compareStrategies(relic(40, 9, 2, 6), 3, lone)) === "balanced",
  "no relic to use: the suggestion is not Relics first",
);
ok(suggestStrategy(three) === "saveBasalt", "relics alone get there: Relics first is suggested");

// The goal's level: on its own rank it is a single level step; above it,
// the level after the last rank up.
const levelOnly = planGrowth(
  relic(50, 9, 2, 3),
  { rank: 2, level: 5 },
  { ...lone, starstones: 10_000 },
  "balanced",
);
ok(
  levelOnly.steps.length === 1 &&
    levelOnly.steps[0].kind === "level" &&
    levelOnly.steps[0].to === 5,
  "the relic's own rank levels it and nothing else",
);
const thenLevel = planGrowth(
  relic(51, 9, 2, 6),
  { rank: 3, level: 9 },
  { relics: [], basalt: [0, 2, 0, 0, 0], starstones: 10_000 },
  "balanced",
);
const lastStep = thenLevel.steps[thenLevel.steps.length - 1];
ok(lastStep.kind === "level" && lastStep.to === 9, "a higher rank ends at the goal's level");

// Food picked by hand pays that rank up exactly, even a relic no rule frees,
// and the plan keeps its hands off it before then.
const keepIt = relic(60, 2, 2, 0, { sockets: [{ shape: "Circle", stoneId: 7 }] });
const handPick = planGrowth(
  relic(61, 9, 2, 6),
  { rank: 3, level: null, picks: new Map([[2, { relics: [keepIt], basalt: 1 }]]) },
  { relics: [keepIt], basalt: [0, 1, 0, 0, 0], starstones: 0 },
  "balanced",
);
const pickStep = handPick.steps[0];
ok(
  pickStep.kind === "rank" &&
    pickStep.materialIds.join() === "60" &&
    pickStep.basalt === 1 &&
    pickStep.loseGems === true,
  "the hand pick is the step's food, its gemstones named as lost",
);

// Food is used up commonest rarity first, then the game's first group, then
// the lower level. Kinds from the corpus: 2 Mask of Rage (Rare), 12 Golden
// Elixir (Epic); a level-3 Rare goes before a level-0 Epic.
const order = [relic(70, 12, 1, 0), relic(71, 2, 1, 3), relic(72, 2, 1, 0)].sort(foodOrder);
ok(order.map((r) => r.id).join() === "72,71,70", "Rare before Epic, the lower level first");

// ---- the loader ------------------------------------------------------------
// Migration to version 3 (the numbers count unworn ones): rules saved before
// are replaced ONCE by the new defaults, marks included, and the page says so.
const v1 = {
  rules: [
    { id: 7, verdict: "sell", count: { kind: "all" }, where: {} },
    { id: 8, hand: true },
  ],
  marks: { "5": "keep" },
  gemRules: [],
  plans: [{ relicId: 3, rank: 4 }],
  use: { food: true },
};
const v3 = loadRelicPlan(v1);
ok(isOldPlan(v1) && !isOldPlan(JSON.parse(JSON.stringify(v3))), "the loader writes version 3");
ok(
  v3.rules.length === 5 && v3.gemRules.length === 6 && v3.plans.length === 1,
  "an older document gets the new default rules, its plans kept",
);
ok(
  "verdict" in v3.rules[4] && v3.rules[4].verdict === "food" && v3.gemRules[5].verdict === "sell",
  "the defaults end with everything else Food, everything else Sell",
);
ok(Object.keys(v3.marks).length === 0, "its marks go");
ok(loadRelicPlan(null).rules.length === 5, "nothing saved: defaults");
ok(
  loadRelicPlan({ ...v3, rules: [] }).rules.length === 0,
  "deleting the defaults sticks once the document is version 3",
);
ok(
  loadRelicPlan({
    ...v3,
    rules: [
      { id: 1, verdict: "keep", count: { kind: "bestEach", n: 2 }, where: {}, countWorn: true },
    ],
  }).rules.some((r) => "countWorn" in r && r.countWorn === true),
  "the worn option survives the loader",
);
const loaded = loadRelicPlan({
  version: 3,
  rules: [{ verdict: "bogus" }, { id: 5, verdict: "keep", count: { kind: "bestEach", n: 12 } }],
  plans: [{ relicId: 3, rank: 9 }],
});
const kept = loaded.rules[0];
ok(
  loaded.rules.length === 1 && "count" in kept && kept.count.kind === "bestEach",
  "a malformed rule is dropped, a good one kept",
);
ok(loaded.plans[0].rank === 6, "a target past the top rank reads as the top rank");

// ---- hand picks (foodPicks) -------------------------------------------------
{
  const grown = relic(100, 1, 2, 20);
  const owned = [
    grown,
    relic(101, 1, 2, 1),
    relic(102, 1, 2, 1, { equipped: true }),
    relic(103, 1, 3, 1),
  ];
  const pick = (ids: number[], basalt: number) => ({ ids: new Set(ids), basalt });
  const inv = { relics: owned, basalt: [0, 1, 5, 0, 0] };
  const holds = foodPicks(grown, 4, inv, [[2, pick([101], 1)]]);
  ok(
    holds.get(2)?.relics[0]?.id === 101 && holds.get(2)?.basalt === 1,
    "a pick that adds up holds",
  );
  ok(foodPicks(grown, 4, inv, [[2, pick([101], 0)]]).size === 0, "short of its rank: left out");
  ok(foodPicks(grown, 4, inv, [[2, pick([102], 1)]]).size === 0, "a worn relic: left out");
  ok(foodPicks(grown, 4, inv, [[2, pick([100], 1)]]).size === 0, "the relic itself: left out");
  ok(
    foodPicks(grown, 4, inv, [[2, pick([103], 1)]]).size === 0,
    "a relic of another rank: left out",
  );
  ok(
    foodPicks(grown, 4, inv, [[2, pick([], 2)]]).size === 0,
    "more Basalt than the account holds: left out",
  );
  // The pool may not use rank-2 Basalt, but the pick pays with the one held.
  const lack = shortfall(
    grown,
    { rank: 4, level: null, picks: holds },
    { relics: [], basalt: [0, 0, 0, 0, 0], starstones: 0 },
    "saveRelics",
  );
  ok(lack.basalt[1] === 0 && lack.basalt[2] === 3, "a hand pick's Basalt is not missing");
  ok(
    foodPicks(grown, 3, inv, [[3, pick([103], 2)]]).size === 0,
    "a rank up the goal does not make",
  );
}

// ---- reset -----------------------------------------------------------------
{
  const worn = { ...EMPTY_PLAN, rules: [], gemRules: [], marks: { "5": "keep" as const } };
  const back = resetRules(worn, "relics");
  ok(back.rules.length === DEFAULT_RULES.length && !back.rules.some(isHandRule), "reset: defaults");
  ok(Object.keys(back.marks).length === 0, "reset: the marks go with the hand rule");
  ok(back.gemRules.length === 0, "reset: relic rules leave the gemstone rules");
  const gems = resetRules(worn, "gems");
  ok(gems.gemRules.length === DEFAULT_GEM_RULES.length, "reset: gemstone defaults");
  ok(Object.keys(gems.marks).length === 1 && gems.rules.length === 0, "reset: gems leave the rest");
}
