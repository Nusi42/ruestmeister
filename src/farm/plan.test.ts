/**
 * The leveling planner and the food verdict (`docs/farm-spec.md`, "The leveling planner").
 * Made-up ids and tables shaped like the game's (`leveling.md`).
 *
 * Run: `npm run test:unit`.
 */
import { bestCopies, fusionKeep, isFood, newFood, type FarmChamp } from "./food";
import { goalMet, type FoodSettings, type LevelingGoal } from "./model";
import {
  afterFeeding,
  brewAdvice,
  brewAdviceAll,
  feedAdvice,
  brewWorth,
  ascendStep,
  ascendTotal,
  levelOrder,
  levelTotals,
  mixAffinities,
  planLeveling,
  type LevelTables,
  type Bill,
  type PlanOptions,
} from "./plan";
import { playRun } from "./forecast";

const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`farm/plan: ${what}`);
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const champ = (id: number, grade: number, extra: Partial<FarmChamp> = {}): FarmChamp => ({
  id,
  typeId: id * 10,
  baseId: id,
  grade,
  level: 1,
  xp: 0,
  rarity: "Common",
  affinity: "Magic",
  locked: false,
  ascended: false,
  place: "collection",
  hasGear: false,
  hasRelic: false,
  inTeam: false,
  masteries: false,
  bookedSkills: false,
  empowered: false,
  mark: null,
  ...extra,
});
const range = (from: number, n: number, grade: number) =>
  Array.from({ length: n }, (_, i) => champ(from + i, grade));

const settings = (over: Partial<FoodSettings> = {}): FoodSettings => ({
  byRank: {
    1: { use: "rankUp", levelTo: null, rankUp: false, keep: 0 },
    2: { use: "rankUp", levelTo: null, rankUp: false, keep: 0 },
    3: { use: "rankUp", levelTo: null, rankUp: false, keep: 0 },
    4: { use: "rankUp", levelTo: null, rankUp: false, keep: 0 },
    5: { use: "rankUp", levelTo: null, rankUp: false, keep: 0 },
    6: { use: "none", levelTo: null, rankUp: false, keep: 0 },
  },
  rarities: ["Common", "Uncommon"],
  never: {
    locked: true,
    inTeam: true,
    guardian: true,
    gear: true,
    masteries: true,
    ascended: true,
    collection: false,
    vault: false,
    reserve: false,
    bookedSkills: true,
    empowered: true,
    fusion: true,
  },
  lastCopy: [],
  ignoredFusions: [],
  chickens: { keep: { 2: null, 3: null, 4: null, 5: null }, first: false },
  xpWasteMax: 10,
  brews: { keep: {}, barrels: null, barrelFrom: 60 },
  ...over,
});

const tables: LevelTables = {
  xpPerLevel: Object.fromEntries(
    [1, 2, 3, 4, 5, 6].map((r) => [r, Array<number>(r * 10 - 1).fill(100 * r)]),
  ),
  rankMaterials: { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5 },
  rankSilver: { 2: 1500, 3: 4000, 4: 9600, 5: 22400, 6: 35200 },
  xpPerBattle: 1000,
  energyPerBattle: 8,
  rarityOrder: ["Common", "Uncommon", "Rare"],
  fusions: [],
  guardians: [],
};
const opts = (over: Partial<PlanOptions> = {}): PlanOptions => ({
  chickensHeld: { 2: 0, 3: 0, 4: 0, 5: 0 },
  places: 1,
  ...over,
});
const goal = (heroId: number, grade: number, level = grade * 10): LevelingGoal => ({
  kind: "champion",
  heroId,
  grade,
  level,
  ascension: null,
});

// --- a ★5 → ★6 tree with exact counts ---------------------------------------
{
  const roster = [champ(1, 5, { level: 50 }), ...range(100, 25, 4)];
  const bill = planLeveling(roster, [goal(1, 6, 60)], settings(), tables, opts());
  ok(bill.rankJobs.length === 6, "five ★5 made plus the goal's own rank-up");
  ok(bill.usedUp.length === 25, "all 25 ★4 are eaten, five of them as ★5");
  ok(new Set(bill.usedUp).size === bill.usedUp.length, "no hero twice in usedUp");
  ok(!bill.usedUp.includes(1), "the goal champion is never eaten");
  const last = bill.rankJobs[bill.rankJobs.length - 1];
  ok(last.heroId === 1 && last.toGrade === 6, "the goal ranks up last");
  ok(same(last.materials, [100, 105, 110, 115, 120]), "each made ★5 is its tree's lowest id");
  const mats = bill.rankJobs.flatMap((j) => j.materials);
  ok(new Set(mats).size === mats.length, "no material eaten twice");
  ok(
    bill.shortages.length === 0 && bill.totals.silver === 5 * 22400 + 35200,
    "silver from the table",
  );
  ok(bill.levelJobs.length === 6, "five ★4 bases to 40, the goal ★6 to 60");
  ok(
    bill.levelJobs.filter((j) => j.why === "rankUp").every((j) => j.toLevel === 40),
    "bases go to max",
  );
  // ★4: 39 levels × 400 = 15,600 XP = 16 battles; ★6: 59 × 600 = 35,400 = 36.
  ok(bill.totals.battles === 5 * 16 + 36 && bill.totals.energy === 116 * 8, "battles and energy");
  ok(!bill.done, "not done yet");
  // Same input, any roster order → the same bill.
  const again = planLeveling([...roster].reverse(), [goal(1, 6, 60)], settings(), tables, opts());
  ok(same(bill, again), "same input gives the same bill");
}

// --- chickens first vs last --------------------------------------------------
{
  const roster = [champ(1, 2, { level: 20 }), champ(10, 2), champ(11, 2)];
  const withChickens = (first: boolean) =>
    settings({ chickens: { keep: { 2: 4, 3: null, 4: null, 5: null }, first } });
  const held = opts({ chickensHeld: { 2: 5, 3: 0, 4: 0, 5: 0 } });
  const first = planLeveling(roster, [goal(1, 3)], withChickens(true), tables, held);
  ok(first.chickens[2] === 1 && same(first.usedUp, [10]), "chicken first, then one ★2");
  const last = planLeveling(roster, [goal(1, 3)], withChickens(false), tables, held);
  ok(last.chickens[2] === 0 && same(last.usedUp, [10, 11]), "chicken last: food first");
  const lacking = planLeveling(roster.slice(0, 2), [goal(1, 3)], withChickens(false), tables, held);
  ok(lacking.chickens[2] === 1 && same(lacking.usedUp, [10]), "chicken last fills the gap");
  const none = planLeveling(roster, [goal(1, 3)], withChickens(true), tables, opts());
  ok(none.chickens[2] === 0, "never more chickens than held");
  const free = settings({ chickens: { keep: { 2: 0, 3: null, 4: null, 5: null }, first: true } });
  const all = planLeveling(roster, [goal(1, 3)], free, tables, held);
  ok(all.chickens[2] === 2 && same(all.usedUp, []), "no limit: every chicken held may go");
}

// --- shortage at depth 3 -------------------------------------------------------
{
  // ★3 → ★4 eats three ★3; each made ★3 costs six ★1 (a ★2 base + two ★2).
  const bare = planLeveling([champ(1, 3, { level: 30 })], [goal(1, 4)], settings(), tables, opts());
  ok(same(bare.shortages, [{ why: "food", grade: 1, count: 18 }]), "18 ★1 missing");
  const some = [champ(1, 3, { level: 30 }), ...range(100, 4, 1)];
  const bill = planLeveling(some, [goal(1, 4)], settings(), tables, opts());
  ok(same(bill.shortages, [{ why: "food", grade: 1, count: 14 }]), "the ★1 held count against it");
  // The run card, per rank: needed = held + chickens + made + missing.
  const row = (b: typeof bill, g: number) => b.byRank.find((r) => r.grade === g);
  ok(
    same(
      bare.byRank.map((r) => [r.grade, r.needed, r.missing]),
      [
        [3, 3, 3],
        [2, 9, 9],
        [1, 18, 18],
      ],
    ),
    "nothing held: every rank lacks what the goal needs, highest first",
  );
  ok(row(bill, 1)?.held === 4 && row(bill, 1)?.missing === 14, "★1: 4 held, 14 missing");
  ok(
    bill.byRank.every((r) => r.needed === r.held + r.chickens + r.made + r.missing),
    "every rank adds up",
  );
  ok(
    bill.rankJobs.some((j) => j.missing > 0),
    "a rank-up says what it lacks",
  );
  // The run stops at the rank-up it cannot make: no level after it counts.
  ok(
    bare.levelJobs.every((j) => j.grade === 3) && bare.totals.battles === 0,
    "level 30 at ★3: the ★4 levels after the missing rank-up are not counted",
  );
  const half = planLeveling([champ(1, 3, { level: 20 })], [goal(1, 4)], settings(), tables, opts());
  // ★3 levels 20 → 30: 10 × 300 = 3,000 XP = 3 battles.
  ok(
    same(
      half.levelJobs.map((j) => [j.grade, j.toLevel]),
      [[3, 30]],
    ) &&
      half.totals.battles === 3 &&
      half.totals.energy === 24 &&
      half.totals.silver === 0,
    "only the levels up to the rank-up it cannot make, and none of its silver",
  );
  // Nobody swapped in, too few chickens: ★5 → ★6 short.
  const chick = planLeveling(
    [champ(1, 5, { level: 40 })],
    [goal(1, 6, 60)],
    settings({ chickens: { keep: { 2: 0, 3: 0, 4: 0, 5: 0 }, first: true } }),
    tables,
    opts({ allowed: new Set(), levelFood: false, chickensHeld: { 2: 0, 3: 0, 4: 0, 5: 2 } }),
  );
  ok(
    chick.rankJobs[chick.rankJobs.length - 1]?.chickens === 2 &&
      chick.levelJobs.every((j) => j.grade === 5) &&
      chick.totals.battles === 5,
    "two chickens of five: ★5 40 → 50 counted (5,000 XP, 5 battles), ★6 not",
  );
  // Food for the goals: only what the goal's rank-up eats or ranks up
  // levels, held food first (cheapest in XP), a ★3 made from ★2 for the
  // rest. No other food levels and nothing ranks up on its own.
  const forGoals = settings({
    byRank: {
      ...settings().byRank,
      1: { use: "rankUp", levelTo: 5, rankUp: true, keep: 0 },
      2: { use: "rankUp", levelTo: null, rankUp: true, keep: 0 },
      3: { use: "rankUp", levelTo: 10, rankUp: true, keep: 0 },
    },
  });
  const goalFood = [
    champ(1, 3, { level: 30 }),
    champ(301, 3, { level: 5 }),
    champ(302, 3, { level: 10 }),
    ...range(400, 6, 2),
    ...range(500, 4, 1),
  ];
  const onlyGoals = planLeveling(goalFood, [goal(1, 4, 40)], forGoals, tables, {
    ...opts(),
    levelFood: "goals",
  });
  ok(
    same(
      onlyGoals.levelJobs.map((j) => [j.heroId, j.why, j.toLevel]),
      [
        [301, "food", 10],
        [400, "rankUp", 20],
        [400, "food", 10],
        [1, "goal", 40],
      ],
    ) &&
      same(
        onlyGoals.rankJobs.map((j) => [j.heroId, j.toGrade, j.materials]),
        [
          [400, 3, [401, 402]],
          [1, 4, [302, 301, 400]],
        ],
      ),
    "food for the goals: 301 and the ★3 made to 10, its ★2 base, the goal; no ★1, no auto rank-up",
  );
  const allFood = planLeveling(goalFood, [goal(1, 4, 40)], forGoals, tables, {
    ...opts(),
    levelFood: true,
  });
  ok(
    allFood.rankJobs.length > onlyGoals.rankJobs.length &&
      allFood.levelJobs.some((j) => j.heroId >= 500),
    "all food: the ★1 level and auto rank-up runs",
  );
  // Food of one rarity, ★3 leveled to 10 and ranked up; a ★4 eats three,
  // the cheapest in XP first: what she lacks up to 10, or what she gained
  // past it (a base's progress). The one at max (the next base) last.
  const ranked = settings({
    byRank: { ...settings().byRank, 3: { use: "rankUp", levelTo: 10, rankUp: true, keep: 0 } },
  });
  const eaten = (food: FarmChamp[]) =>
    planLeveling([champ(1, 3, { level: 30 }), ...food], [goal(1, 4, 40)], ranked, tables, {
      ...opts(),
      levelFood: false,
    }).rankJobs.find((j) => j.toGrade === 4)?.materials ?? [];
  const at = (id: number, level: number) => champ(id, 3, { level });
  ok(
    same(eaten([at(300, 30), at(301, 1), at(302, 11), at(303, 9), at(304, 10)]), [304, 303, 302]),
    "10, then 9 and 11 (one level off, the lower first)",
  );
  ok(
    same(eaten([at(301, 1), at(302, 11), at(305, 12), at(306, 29)]), [302, 305, 301]),
    "11, 12, then 1: 29 is one level from a base",
  );
  ok(
    same(eaten([at(300, 30), at(301, 1), at(303, 9)]), [303, 301, 300]),
    "the max-level base last",
  );
  // A made material short of food blocks the rank-up that eats it too.
  ok(
    some.length > 0 && bill.levelJobs.every((j) => j.heroId !== 1 || j.grade === 3),
    "a made ★3 short of ★1 blocks the goal's rank-up",
  );
  const gone = planLeveling([], [goal(9, 2)], settings(), tables, opts());
  ok(same(gone.shortages, [{ why: "heroGone", heroId: 9 }]), "a goal champion no longer here");
}

// --- lock / gear / team / Keep never picked ----------------------------------
{
  const roster = [
    champ(1, 1, { level: 10 }),
    champ(2, 1, { locked: true }),
    champ(3, 1, { hasGear: true }),
    champ(4, 1, { inTeam: true }),
    champ(5, 1, { mark: "keep" }),
    champ(6, 1),
  ];
  const bill = planLeveling(roster, [goal(1, 2)], settings(), tables, opts());
  ok(same(bill.usedUp, [6]), "only the plain one is food");
  const ctx = {
    farmers: new Set<number>(),
    goalHeroes: new Set<number>(),
    bestCopy: new Map([[9, 9]]),
    fusionKeep: new Set<number>(),
    guardians: new Set([930]),
  };
  const why = (c: FarmChamp) => {
    const v = isFood(c, settings(), ctx);
    return v.ok ? "ok" : v.why;
  };
  {
    // Who joins the allowed set: new (not at the start, not allowed yet) and food.
    const fresh = [champ(40, 1), champ(41, 1, { locked: true }), champ(42, 1), champ(43, 1)];
    ok(
      same(newFood(fresh, new Set([42]), new Set([43]), settings(), ctx), [40]),
      "new champions that pass isFood join; the locked, the old and the allowed do not",
    );
    ok(
      same(
        newFood(
          [champ(44, 1, { mark: "food", locked: true })],
          new Set(),
          new Set(),
          settings(),
          ctx,
        ),
        [44],
      ),
      "a Food mark beats the lock for a new champion",
    );
  }
  ok(why(roster[1]) === "locked", "lock");
  ok(why(roster[2]) === "gear", "gear");
  ok(why(roster[3]) === "inTeam", "team");
  ok(why(champ(930, 1, { mark: "food" })) === "guardian", "a faction guardian, Food mark or not");
  const noGuard = settings({ never: { ...settings().never, guardian: false } });
  ok(isFood(champ(930, 1), noGuard, ctx).ok, "the guardian rule off");
  ok(why(roster[4]) === "keep", "Keep beats Food");
  ok(why(champ(7, 1, { locked: true, mark: "food" })) === "ok", "the Food mark beats the lock");
  const unlockedRule = settings({ never: { ...settings().never, locked: false } });
  ok(isFood(roster[1]!, unlockedRule, ctx).ok, "the lock rule off: a locked champion is food");
  const loose = settings({
    never: { ...settings().never, inTeam: false, gear: false },
  });
  ok(why(champ(20, 1, { ascended: true })) === "ascended", "ascended");
  ok(why(champ(21, 1, { place: "vault" })) === "ok", "the Vault is food by default");
  const noVault = settings({ never: { ...settings().never, vault: true } });
  ok(!isFood(champ(21, 1, { place: "vault" }), noVault, ctx).ok, "the Vault rule keeps her");
  ok(!isFood(roster[1]!, loose, ctx).ok, "the lock rule on keeps a locked champion");
  ok(why(champ(22, 1, { hasRelic: true, mark: "food" })) === "relic", "a relic wearer");
  for (const c of roster.slice(2, 4))
    ok(isFood(c, loose, ctx).ok, `rule off: ${String(c.id)} may be food`);
  ok(why(champ(8, 6)) === "maxRank", "★6 is never food");
  ok(
    why(champ(9, 6, { mark: "food" })) === "maxRank",
    "★6 is never rank-up food, Food mark or not",
  );
  const six = settings({
    byRank: { ...settings().byRank, 6: { use: "xp", levelTo: null, rankUp: false, keep: 0 } },
  });
  const sixV = isFood(champ(9, 6), six, ctx);
  ok(sixV.ok && sixV.use === "xp", "★6 may be XP food");
  ok(!isFood(champ(9, 6), settings(), ctx).ok, "★6 not XP food is never food");
  const xpOne = settings({
    byRank: { ...settings().byRank, 1: { use: "xp", levelTo: null, rankUp: false, keep: 0 } },
  });
  const xpV = isFood(champ(9, 1), xpOne, ctx);
  ok(xpV.ok && xpV.use === "xp", "XP food is food");
  const xpPlan = planLeveling([champ(1, 2), champ(9, 1)], [goal(1, 3)], xpOne, tables, opts());
  ok(
    !xpPlan.usedUp.includes(9) && xpPlan.xpFood[0]?.heroId === 9,
    "XP food is fed, never rank-up material",
  );
  const last = settings({ lastCopy: ["Common"] });
  ok(!isFood(champ(9, 1), last, ctx).ok, "the last copy is kept");
  ok(
    isFood(champ(9, 1, { rarity: "Uncommon" }), last, ctx).ok,
    "a last copy of a rarity not picked may be food",
  );
  // Two copies: exactly one stays — the higher rank, then the higher level.
  const twins = [champ(20, 2, { baseId: 7, level: 5 }), champ(21, 2, { baseId: 7, level: 9 })];
  const tctx = { ...ctx, bestCopy: bestCopies(twins) };
  ok(isFood(twins[0]!, last, tctx).ok, "the lesser copy may be food");
  ok(!isFood(twins[1]!, last, tctx).ok, "the better copy is kept");
  const trio = [...twins, champ(22, 3, { baseId: 7, level: 1 })];
  ok(bestCopies(trio).get(7) === 22, "rank beats level");
  const plan2 = planLeveling(twins, [{ kind: "stock", grade: 3, count: 1 }], last, tables, opts());
  ok(plan2.usedUp.length <= 1 && !plan2.usedUp.includes(21), "two copies: never both used up");
  // A fusion keeps as many copies as it names, the best first; matched by
  // base form, so an ascended material type still names her.
  const fusions = [
    {
      outputTypeId: 900,
      outputGrade: 5,
      usageLimit: 1,
      materials: [{ typeId: 71, grade: 2, level: 20 }],
    },
  ];
  const fused = [champ(30, 2, { baseId: 70 }), champ(31, 2, { baseId: 70, level: 9 })];
  const fctx = { ...ctx, fusionKeep: fusionKeep(fused, fusions, []) };
  ok(!isFood(fused[1]!, settings(), fctx).ok, "the better copy waits for the fusion");
  ok(isFood(fused[0]!, settings(), fctx).ok, "a spare copy is still food");
  ok(fusionKeep(fused, fusions, [900]).size === 0, "an ignored fusion keeps nobody");
  const twice = [
    { ...fusions[0]!, materials: [...fusions[0]!.materials, ...fusions[0]!.materials] },
  ];
  ok(fusionKeep(fused, twice, []).size === 2, "named twice: two copies kept");
  const stock3 = [{ kind: "stock" as const, grade: 3, count: 1 }];
  const plan3 = planLeveling(fused, stock3, settings(), { ...tables, fusions }, opts());
  ok(!plan3.usedUp.includes(31), "the planner eats no copy a fusion needs");
}

// --- the Food mark beats the rarity rule ---------------------------------------
{
  const roster = [
    champ(1, 1, { level: 10 }),
    champ(7, 1, { rarity: "Rare", mark: "food" }),
    champ(8, 1, { rarity: "Rare" }),
  ];
  const bill = planLeveling(
    roster,
    [goal(1, 2)],
    settings({ rarities: ["Common"] }),
    tables,
    opts(),
  );
  ok(same(bill.usedUp, [7]), "Food-marked Rare is eaten, the other Rare is not");
}

// --- the confirmed set, farmers ------------------------------------------------
{
  const roster = [champ(1, 1, { level: 10 }), champ(8, 1), champ(9, 1)];
  const allowed = planLeveling(
    roster,
    [goal(1, 2)],
    settings(),
    tables,
    opts({ allowed: new Set([9]) }),
  );
  ok(same(allowed.usedUp, [9]), "only the confirmed one is used up");
  const empty = planLeveling(
    roster,
    [goal(1, 2)],
    settings(),
    tables,
    opts({ allowed: new Set() }),
  );
  ok(empty.usedUp.length === 0 && empty.shortages.length === 1, "nothing confirmed → shortage");
  const farmed = planLeveling(roster, [goal(1, 2)], settings(), tables, opts({ farmers: [8] }));
  ok(same(farmed.usedUp, [9]), "a farmer is never food");
}

// --- two goals in order --------------------------------------------------------
{
  const roster = [champ(1, 1, { level: 10 }), champ(2, 1, { level: 10 }), champ(3, 1)];
  const bill = planLeveling(roster, [goal(1, 2), goal(2, 2)], settings(), tables, opts());
  ok(
    same(bill.rankJobs[0].materials, [3]) && bill.rankJobs[0].heroId === 1,
    "the first goal eats first",
  );
  ok(bill.rankJobs[1].heroId === 2 && bill.rankJobs[1].missing === 1, "the second goal is short");
  ok(!bill.usedUp.includes(2), "a goal champion is never food for another goal");
}

// --- stock goal ------------------------------------------------------------------
{
  const roster = [champ(50, 2), ...range(100, 4, 1)];
  const stock: LevelingGoal = { kind: "stock", grade: 2, count: 3 };
  const bill = planLeveling(roster, [stock], settings(), tables, opts());
  ok(bill.rankJobs.length === 2, "two ★2 made");
  ok(same(bill.usedUp, [101, 103]), "only the materials are used up; the bases are the stock");
  ok(bill.shortages.length === 0 && !bill.done, "enough ★1, not done");
  const full = planLeveling(range(50, 3, 2), [stock], settings(), tables, opts());
  ok(full.done && full.rankJobs.length === 0, "three ★2 held: done");
}

// --- levels: food stops at levelTo, the one ranked up goes to max -------------
{
  const byRank = {
    ...settings().byRank,
    1: { use: "rankUp" as const, levelTo: 5, rankUp: false, keep: 0 },
  };
  const roster = [champ(1, 2, { level: 20 }), ...range(100, 6, 1)];
  const bill = planLeveling(roster, [goal(1, 3)], settings({ byRank }), tables, opts());
  const job = (id: number) => bill.levelJobs.find((j) => j.heroId === id);
  ok(job(100)?.toLevel === 10 && job(100)?.why === "rankUp", "the base goes to max");
  ok(job(101)?.toLevel === 5 && job(101)?.why === "food", "the eaten ★1 stops at levelTo");
  // No goals: the empty places level the food to levelTo and no further.
  const idle = planLeveling(range(100, 2, 1), [], settings({ byRank }), tables, opts());
  ok(
    idle.levelJobs.every((j) => j.toLevel === 5) && idle.levelJobs.length === 2,
    "no goals: to levelTo",
  );
  ok(
    planLeveling(range(100, 2, 1), [], settings(), tables, opts()).done,
    "levelTo null: nobody to level",
  );
}

// --- XP food: never eaten by a rank-up; leveled only to a level set ---------------
{
  const byRank = {
    ...settings().byRank,
    1: { use: "xp" as const, levelTo: 5, rankUp: false, keep: 0 },
  };
  const roster = [champ(1, 1, { level: 10 }), champ(3, 1)];
  const bill = planLeveling(roster, [goal(1, 2)], settings({ byRank }), tables, opts());
  ok(
    !bill.levelJobs.some((j) => j.heroId === 3) && !bill.usedUp.includes(3),
    "XP food is not fielded for a goal nor eaten",
  );
  const idle = planLeveling([champ(3, 1)], [], settings({ byRank }), tables, opts());
  ok(
    idle.levelJobs.length === 1 && idle.levelJobs[0]!.toLevel === 5,
    "no goals: XP food with a level set levels to it first",
  );
  // Level up food: beside a goal too; off, only the goal.
  const both = (levelFood: boolean) =>
    planLeveling(roster, [goal(1, 2)], settings({ byRank }), tables, { ...opts(), levelFood });
  ok(
    both(true).levelJobs.some((j) => j.heroId === 3 && j.toLevel === 5) &&
      !both(false).levelJobs.some((j) => j.heroId === 3),
    "Level up food levels food beside the goals",
  );
  const asIs = { ...byRank, 1: { ...byRank[1], levelTo: null } };
  ok(
    planLeveling([champ(3, 1)], [], settings({ byRank: asIs }), tables, opts()).levelJobs.length ===
      0,
    "XP food without a level is fed as it is",
  );
}

// --- brews -----------------------------------------------------------------------
{
  const brew = { xp: 12500, ownAffinity: 18750, silver: 7000 };
  ok(
    brewWorth(brew.ownAffinity, 500, 1) === 1.5 * brewWorth(brew.xp, 500, 1),
    "own affinity is worth ×1.5",
  );
  ok(
    brewWorth(brew.xp, 500, 2) === brewWorth(brew.xp, 500, 1) / 2,
    "XP Boost divides a brew's worth",
  );
  const roster = [
    champ(1, 6, { affinity: "Magic" }),
    champ(2, 6, { affinity: "Magic", level: 50 }),
    champ(3, 6, { affinity: "Void", level: 59 }),
  ];
  const big: LevelTables = {
    ...tables,
    xpPerLevel: { ...tables.xpPerLevel, 6: Array<number>(59).fill(20000) },
  };
  const bill = planLeveling(
    roster,
    [goal(1, 6, 60), goal(2, 6, 60), goal(3, 6, 60)],
    settings(),
    big,
    opts(),
  );
  const at = (over: Partial<Parameters<typeof brewAdvice>[1]>) =>
    brewAdvice(bill, {
      xpPerEnergy: 500,
      boost: 1,
      places: 1,
      stock: { Magic: 5, Void: 1 },
      keep: { Magic: 3, Void: 3 },
      brew,
      otherAffinity: true,
      barrels: null,
      ...over,
    });
  const rows = at({});
  const of = (r: typeof rows, id: number, a: string) =>
    r.find((x) => x.heroId === id && x.affinity === a)?.brews ?? 0;
  ok(rows[0]?.heroId === 1 && of(rows, 1, "Magic") === 2, "most XP left first, never below keep");
  ok(
    of(rows, 2, "Magic") === 0 && of(rows, 3, "Void") === 0,
    "shared by affinity; Void below keep",
  );
  ok(rows[0]!.energySaved === 2 * (18750 / 500), "energy saved by own-affinity brews");
  ok(at({ keep: {} }).length === 0, "no count set: every brew stays");
  ok(at({ boost: 2 })[0]!.energySaved === rows[0]!.energySaved / 2, "boost halves the saving");
  ok(
    at({ places: 3 })[0]!.energySaved === rows[0]!.energySaved / 3,
    "one battle levels every place: the saving is shared",
  );
  // Own affinity first, then another affinity's brews to the XP still needed.
  const off = at({
    stock: { Magic: 0, Void: 0, Force: 2 },
    keep: { Magic: 0, Force: 0, Spirit: 0, Void: 0 },
  });
  ok(of(off, 1, "Force") === 2, "another affinity's brews when the own ones run out");
  // The Void champion needs 20,000 XP: one own brew (18,750) fits, the
  // 1,250 left takes no other brew (12,500 would pass the top).
  const own = at({
    stock: { Magic: 0, Void: 1, Force: 5 },
    keep: { Magic: 0, Force: 0, Spirit: 0, Void: 0 },
  });
  ok(of(own, 3, "Void") === 1 && of(own, 3, "Force") === 0, "no brew past the rank's top");
  // One last brew may pass the top while its waste is within the limit.
  const overshoot = (wasteMax: number) =>
    at({
      stock: { Magic: 0, Void: 2, Force: 0 },
      keep: { Magic: 0, Force: 0, Spirit: 0, Void: 0 },
      otherAffinity: false,
      wasteMax,
    }).find((r) => r.heroId === 3 && r.affinity === "Void");
  // The Void champion needs 20,000 XP: one brew (18,750) fits, 1,250 left;
  // another own brew would lose 17,500 (87.5%).
  ok(overshoot(0)?.brews === 1, "no limit: whole brews only");
  ok(overshoot(80)?.brews === 1, "over the limit: no brew past the top");
  const last = overshoot(90);
  ok(last?.brews === 2, "within the limit: one more brew past the top");
  ok(last!.energySaved === 20000 / 500, "only the XP used saves energy");
  // Food the bill levels drinks too: least energy left is the one aim.
  const foodJob = { heroId: 5, affinity: "Force", grade: 2, fromLevel: 1, toLevel: 20 };
  const food = brewAdvice(
    { ...bill, levelJobs: [{ ...foodJob, xp: 40000, battles: 80, why: "food" }] },
    {
      xpPerEnergy: 500,
      boost: 1,
      places: 1,
      stock: { Force: 99 },
      keep: { Magic: 0, Force: 0, Spirit: 0, Void: 0 },
      brew,
      otherAffinity: true,
      barrels: null,
    },
  );
  ok(of(food, 5, "Force") === 2, "food the bill levels drinks too: least energy left is the aim");
  // A goal two ranks up: only the XP of the rank she holds counts.
  const climb = planLeveling(
    [champ(4, 3, { affinity: "Magic" })],
    [goal(4, 5, 50)],
    settings(),
    { ...big, xpPerLevel: { ...big.xpPerLevel, 3: Array<number>(29).fill(20000) } },
    opts(),
  );
  const [row] = brewAdvice(climb, {
    xpPerEnergy: 500,
    boost: 1,
    places: 1,
    stock: { Magic: 99 },
    keep: { Magic: 0, Force: 0, Spirit: 0, Void: 0 },
    brew,
    otherAffinity: true,
    barrels: null,
  });
  const atThree = climb.levelJobs
    .filter((j) => j.heroId === 4 && j.grade === 3)
    .reduce((a, j) => a + j.xp, 0);
  ok(row?.grade === 3 && row.xp === atThree, "only the rank she holds");
  ok(row.brews === Math.floor(atThree / brew.ownAffinity), "whole brews, none past the top");
  ok(row.silver === row.brews * brew.silver, "a brew's silver");
  // The silver held caps the plan: whole brews only, none past it.
  const poor = at({ silver: brew.silver * 1.5 });
  ok(
    poor.reduce((n, r) => n + r.brews, 0) === 1 && poor[0]!.silver === brew.silver,
    "no more silver spent than the account holds",
  );
  ok(at({ silver: 0 }).length === 0, "no silver: no brews");
  // Barrels: where they add the most XP the brews leave. Hero 1 needs
  // 59 × 20,000, the most.
  const barrel = (held: number, keep = 0, stock = { Magic: 5, Void: 1 }) =>
    at({
      stock,
      keep: { Magic: 0, Force: 0, Spirit: 0, Void: 0 },
      barrels: { held, keep, silver: 500000, fromLevel: 10 },
    });
  const one = barrel(1);
  const barrelOf = (r: typeof rows, id: number) =>
    r.find((x) => x.heroId === id && x.affinity == null);
  ok(
    barrelOf(one, 1)?.brews === 1 && one.filter((r) => r.affinity == null).length === 1,
    "one barrel, the biggest need",
  );
  ok(
    barrelOf(one, 1)!.energySaved === (59 * 20000) / 500 && barrelOf(one, 1)!.silver === 500000,
    "a barrel saves her whole rank",
  );
  ok(of(one, 1, "Magic") === 0 && of(one, 2, "Magic") === 5, "her brews go to the next champion");
  // Silver for brews but not for a barrel: the brews alone.
  const short = at({
    stock: { Magic: 5, Void: 1 },
    keep: { Magic: 0, Force: 0, Spirit: 0, Void: 0 },
    barrels: { held: 1, keep: 0, silver: 500000, fromLevel: 10 },
    silver: 100000,
  });
  ok(
    short.every((r) => r.affinity != null) && short.length > 0,
    "a barrel the silver cannot pay for: brews instead",
  );
  ok(
    barrel(1, 1).every((r) => r.affinity != null),
    "never below the barrels that always stay",
  );
  // Spare barrels reach even a small rest (hero 3: 1,250 XP past her own
  // brew): least energy is the aim. Her Void brew then goes to another.
  const nine = barrel(9);
  ok(
    barrelOf(nine, 3) != null && of(nine, 3, "Void") === 0 && of(nine, 2, "Void") === 0,
    "a spare barrel takes a small rest too",
  );
  // A barrel goes to a later rank when that rank needs more: it waits.
  // ★5 → ★6: her ★5 levels take 24,500 XP, her ★6 levels 1,180,000.
  const sixUp = planLeveling(
    [champ(4, 5, { affinity: "Magic" })],
    [goal(4, 6, 60)],
    // Five ★5 chickens: the rank-up is made, so her ★6 levels count.
    settings({ chickens: { keep: { 2: 0, 3: 0, 4: 0, 5: 0 }, first: true } }),
    big,
    opts({ chickensHeld: { 2: 0, 3: 0, 4: 0, 5: 5 } }),
  );
  const later = brewAdvice(sixUp, {
    xpPerEnergy: 500,
    boost: 1,
    places: 1,
    stock: {},
    keep: { Magic: 0, Force: 0, Spirit: 0, Void: 0 },
    brew,
    otherAffinity: true,
    barrels: { held: 1, keep: 0, silver: 500000, fromLevel: 10 },
  });
  ok(later.length === 0, "the barrel waits for the bigger rank");
  // The whole bill (the outlook): each rank brews from what the ranks below
  // left, a later rank's barrel included.
  const every = brewAdviceAll(sixUp, {
    xpPerEnergy: 500,
    boost: 1,
    places: 1,
    stock: { Magic: 2 },
    keep: { Magic: 0 },
    brew,
    otherAffinity: false,
    barrels: { held: 1, keep: 0, silver: 1, fromLevel: 10 },
  });
  ok(
    same(
      every.map((r) => [r.grade, r.affinity, r.brews]),
      [
        [5, "Magic", 1],
        [6, null, 1],
      ],
    ),
    "one brew at ★5, the barrel at ★6",
  );
  const held = brewAdvice(sixUp, {
    xpPerEnergy: 500,
    boost: 1,
    places: 1,
    stock: { Magic: 2 },
    keep: { Magic: 0 },
    brew,
    otherAffinity: false,
    barrels: null,
  });
  ok(held.length === 1 && held[0]!.grade === 5, "the Brew button's plan stays at the rank held");
  // Barrels only for ranks whose top level is high enough: ★5 tops at 50.
  const fiveOnly = brewAdvice(sixUp, {
    xpPerEnergy: 500,
    boost: 1,
    places: 1,
    stock: {},
    keep: {},
    brew,
    otherAffinity: true,
    barrels: { held: 2, keep: 0, silver: 1, fromLevel: 60 },
  });
  ok(fiveOnly.length === 0, "no barrel below the level set: the ★6 one waits");
  // A barrel fills the whole rank: a goal that stops below its top takes none.
  const below = (level: number) =>
    brewAdvice(
      planLeveling(
        [champ(4, 6, { affinity: "Magic" })],
        [goal(4, 6, level)],
        settings(),
        big,
        opts(),
      ),
      {
        xpPerEnergy: 500,
        boost: 1,
        places: 1,
        stock: {},
        keep: {},
        brew,
        otherAffinity: true,
        barrels: { held: 1, keep: 0, silver: 1, fromLevel: 60 },
      },
    );
  ok(below(60).length === 1 && below(59).length === 0, "no barrel for a goal below the rank's top");
  // Own affinity only: no other affinity's brews.
  ok(
    at({ stock: { Magic: 0, Void: 0, Force: 2 }, keep: { Force: 0 }, otherAffinity: false })
      .length === 0,
    "own affinity only",
  );
  // An event pays for levels: the brews spread over the cheap low levels.
  const steep = Array.from({ length: 59 }, (_, i) => 2000 * (i + 1));
  const job = (heroId: number, grade: number, fromLevel: number, toLevel: number) => ({
    heroId,
    affinity: "Magic",
    grade,
    fromLevel,
    toLevel,
    xp: steep.slice(fromLevel - 1, toLevel - 1).reduce((n, x) => n + x, 0),
    battles: 1,
    why: "food" as const,
  });
  const spreadOver = (
    levelJobs: ReturnType<typeof job>[],
    count: number,
    scoring: boolean,
    rankJobs: typeof bill.rankJobs = [],
    silver: number | null = null,
  ) =>
    brewAdvice(
      { ...bill, levelJobs, rankJobs },
      {
        xpPerEnergy: 500,
        boost: 1,
        places: 1,
        stock: { Magic: count },
        keep: { Magic: 0 },
        brew,
        otherAffinity: true,
        barrels: null,
        silver,
        scoring: scoring
          ? {
              points: (_, grade) => ({ level: grade, rankUp: 300 }),
              xpPerLevel: { 4: steep, 5: steep },
            }
          : undefined,
      },
    );
  const fresh = [job(11, 5, 1, 50), job(12, 5, 1, 50), job(13, 5, 30, 50)];
  const wide = spreadOver(fresh, 4, true);
  ok(
    of(wide, 11, "Magic") === 2 && of(wide, 12, "Magic") === 2 && of(wide, 13, "Magic") === 0,
    "an event pays for levels: low levels first, spread",
  );
  const deep = spreadOver(fresh, 4, false);
  ok(deep.length === 1 && of(deep, 11, "Magic") === 4, "no event: the biggest need first");
  const energy = (r: typeof rows) => r.reduce((n, x) => n + x.energySaved, 0);
  ok(energy(wide) === energy(deep), "spreading saves the same energy");
  ok(
    of(spreadOver([job(11, 4, 1, 40), job(12, 5, 1, 50)], 1, true), 12, "Magic") === 1,
    "the rank that pays more per level goes first",
  );
  const few = spreadOver(fresh, 4, true, [], 2 * brew.silver);
  ok(
    of(few, 11, "Magic") === 1 && of(few, 12, "Magic") === 1,
    "short of silver: what it pays for goes where it scores most",
  );
  // Five brews short of a rank-up worth 300 points: that one first.
  const nearTop = [job(11, 5, 1, 50), job(14, 5, 49, 50)];
  const up = (missing: number) => [
    { heroId: 14, toGrade: 6, materials: [], chickens: 0, missing, silver: 0 },
  ];
  ok(of(spreadOver(nearTop, 5, true, up(0)), 14, "Magic") === 5, "a rank-up in reach goes first");
  ok(
    of(spreadOver(nearTop, 4, true, up(0)), 14, "Magic") === 0 &&
      of(spreadOver(nearTop, 5, true, up(1)), 14, "Magic") === 0,
    "not when the brews or the materials do not get there",
  );
  // Both want their rank-up, 10 brews each for 11 held: what the first one
  // drinks puts the second one's out of reach, and its points with it.
  const two = [job(14, 5, 49, 50), job(15, 5, 49, 50), job(11, 5, 1, 50)];
  const both = spreadOver(two, 7, true, [...up(0), { ...up(0)[0]!, heroId: 15 }]);
  ok(
    of(both, 14, "Magic") === 5 && of(both, 15, "Magic") === 0 && of(both, 11, "Magic") === 2,
    "a rank-up the brews left no longer reach scores nothing",
  );
  const grades = new Map([[1, 5]]);
  ok(
    barrel(1).length > 0 &&
      at({ grades, barrels: { held: 1, keep: 0, silver: 1, fromLevel: 10 } }).every(
        (r) => r.heroId !== 1,
      ),
    "a champion not at the bill's rank waits",
  );
}

// --- the battles and energy of what is left to level ---------------------------
{
  const jobs = [{ xp: 2500 }, { xp: 500 }];
  ok(
    same(levelTotals(jobs, { xpPerBattle: 1000, energyPerBattle: 8 }, 2), {
      battles: 2,
      energy: 16,
    }),
    "one battle levels both places",
  );
  ok(
    same(levelTotals(jobs, { xpPerBattle: 2000, energyPerBattle: 16, times: 2 }, 2), {
      battles: 2,
      energy: 16,
    }),
    "a Super Raid's energy in normal battles",
  );
  ok(levelTotals([], { xpPerBattle: 1000, energyPerBattle: 8 }, 0).energy === 0, "nothing left");
}

// --- mixed affinity order ---
{
  const j = (grade: number, affinity: string, id: number) => ({ grade, affinity, id });
  const order = mixAffinities([
    j(3, "Magic", 1),
    j(2, "Force", 2),
    j(2, "Force", 3),
    j(2, "Void", 4),
    j(2, "Force", 5),
    j(2, "Magic", 6),
  ]).map((x) => x.id);
  ok(same(order, [2, 4, 6, 3, 5, 1]), "lowest rank first, affinities taking turns");
}

// --- auto rank-up -------------------------------------------------------------
{
  const up = (g: 1 | 2 | 3, over: { keep?: number } = {}) =>
    settings({
      byRank: {
        ...settings().byRank,
        [g]: { use: "rankUp", levelTo: null, rankUp: true, keep: over.keep ?? 0 },
      },
    });
  // ★3 eats 3 of ★3: 9 ★3 make two groups of 4, one left over.
  const nine = range(10, 9, 3);
  const bill = planLeveling(nine, [], up(3), tables, opts());
  ok(bill.rankJobs.length === 2 && bill.rankJobs.every((j) => j.toGrade === 4), "two ★3 → ★4");
  ok(bill.usedUp.length === 6, "each eats three");
  ok(!bill.done, "rank-ups left: not done");
  ok(
    planLeveling(nine, [], up(3), tables, { ...opts(), levelFood: false }).rankJobs.length === 0,
    "Level up food off: no auto rank-up",
  );
  const kept = planLeveling(nine, [], up(3, { keep: 2 }), tables, opts());
  ok(kept.rankJobs.length === 1 && kept.usedUp.length === 3, "the floor keeps two out of it");
  const chick = planLeveling(
    range(10, 3, 3),
    [],
    settings({
      byRank: { ...up(3).byRank },
      chickens: { keep: { 2: null, 3: 1, 4: null, 5: null }, first: false },
    }),
    tables,
    opts({ chickensHeld: { 2: 0, 3: 2, 4: 0, 5: 0 } }),
  );
  ok(
    chick.rankJobs.length === 1 && chick.rankJobs[0].chickens === 1,
    "a chicken fills the gap, one stays",
  );
  // ★1 then ★2: four ★1 make two ★2, which make one ★3 (★2 eats 2).
  const chain = settings({
    byRank: {
      ...settings().byRank,
      1: { use: "rankUp", levelTo: null, rankUp: true, keep: 0 },
      2: { use: "rankUp", levelTo: null, rankUp: true, keep: 0 },
    },
  });
  const ones = planLeveling(range(10, 6, 1), [], chain, tables, opts());
  ok(
    same(
      ones.rankJobs.map((j) => j.toGrade),
      [2, 2, 2, 3],
    ),
    "made ★2s rank up again",
  );
  // The base: brews held pick its affinity, else the one closest to max.
  const mixed = [
    champ(10, 3, { affinity: "Magic", level: 20 }),
    champ(11, 3, { affinity: "Void" }),
    champ(12, 3),
    champ(13, 3),
  ];
  const near = planLeveling(mixed, [], up(3), tables, opts());
  ok(near.rankJobs[0].heroId === 10, "no brews: closest to max");
  const brewed = planLeveling(mixed, [], up(3), tables, opts({ brews: { Void: 3 } }));
  ok(brewed.rankJobs[0].heroId === 11, "brews held pick the affinity");
}

// --- what always stays counts the food a run may not use ---------------------
{
  const keep1 = settings({
    byRank: { ...settings().byRank, 1: { use: "rankUp", levelTo: null, rankUp: false, keep: 2 } },
  });
  const roster = [champ(1, 1, { level: 10 }), ...range(100, 3, 1)];
  const asked = planLeveling(roster, [goal(1, 2, 1)], keep1, tables, opts());
  ok(same(asked.usedUp, [100]), "one of three is spare");
  const run = planLeveling(
    roster,
    [goal(1, 2, 1)],
    keep1,
    tables,
    opts({ allowed: new Set([100]) }),
  );
  ok(same(run.usedUp, [100]), "the run, allowed only that one, still uses it");
}

// --- XP food: who is fed to whom ---------------------------------------------
{
  const xp = settings({
    byRank: {
      ...settings().byRank,
      1: { use: "xp", levelTo: null, rankUp: false, keep: 1 },
      3: { use: "xp", levelTo: null, rankUp: false, keep: 0 },
    },
  });
  const food = {
    foodXp: { 1: Array<number>(10).fill(300), 3: Array<number>(30).fill(5000) },
    foodSilver: { 1: 10, 3: 30 },
    wasteMax: 10,
    xpPerEnergy: 100,
  };
  // ★4 level 1 → 40: 39 × 400 = 15,600 XP.
  const roster = [champ(1, 4), ...range(100, 5, 1), ...range(300, 4, 3)];
  const bill = planLeveling(roster, [goal(1, 4)], xp, tables, opts({ levelFood: false }));
  ok(bill.xpFood.length === 4 + 4, "one ★1 always stays");
  const [row] = feedAdvice(bill, food);
  // Three ★3 and two ★1 fit (15,600); a fourth ★3 would be lost.
  ok(same(row!.food, [300, 301, 302, 100, 101]), "the food that gives most first, none lost");
  ok(row!.gained === 15_600 && row!.energySaved === 156 && row!.silver === 110, "its figures");
  ok(afterFeeding(bill, [row!]).levelJobs.length === 0, "nothing left for brews and battles");
  // 500 XP needed: a ★3 wastes 4,500, far over 10%; a ★1 is free to waste.
  const near = { ...bill, levelJobs: [{ ...bill.levelJobs[0]!, xp: 500 }] };
  ok(same(feedAdvice(near, food)[0]!.food, [100, 101]), "★1 food may waste");
  const only3 = { ...near, xpFood: near.xpFood.filter((f) => f.grade === 3) };
  ok(feedAdvice(only3, food).length === 0, "over the waste limit nobody is fed");
  ok(feedAdvice(only3, { ...food, wasteMax: 900 }).length === 1, "within it one is");
  ok(feedAdvice(bill, { ...food, silver: 30 })[0]!.food.length === 1, "no more than the silver");
  // XP food with a level set waits for it; the confirm lists it all the same.
  const first = planLeveling(
    [champ(1, 4), champ(300, 3)],
    [goal(1, 4)],
    settings({
      byRank: { ...xp.byRank, 3: { use: "xp", levelTo: 10, rankUp: false, keep: 0 } },
    }),
    tables,
    opts({ levelFood: true }),
  );
  ok(feedAdvice(first, food).length === 0, "still leveling: not fed yet");
  ok(feedAdvice(first, { ...food, all: true })[0]!.food[0] === 300, "but it may be, later");
}

// A goal's level above its rank's top means that top.
const at = (grade: number, level: number, ascension = 0) => ({
  grade,
  level,
  typeId: 120 + ascension,
});
ok(goalMet(at(3, 30), { grade: 3, level: 60 }), "★3 at its top level meets ★3, 60");
ok(!goalMet(at(3, 29), { grade: 3, level: 60 }), "one level short does not");
// An ascension asked for counts, as far as the goal's rank allows.
ok(!goalMet(at(3, 30, 2), { grade: 3, level: 30, ascension: 3 }), "one ascension short");
ok(goalMet(at(3, 30, 3), { grade: 3, level: 30, ascension: 3 }), "ascension reached");
ok(goalMet(at(3, 30, 3), { grade: 3, level: 30, ascension: 5 }), "★3 allows ascension 3 only");
ok(goalMet(at(3, 30), { grade: 3, level: 30, ascension: null }), "none asked: none needed");

// --- a capped run: the bill as far as its battles get ------------------------
/** The bill as far as `limit` energy gets (`playRun`), one battle 1,000 XP a
 *  place for 8 energy; null when the whole bill fits. */
const capBill = (bill: Bill, roster: FarmChamp[], limit: number, raid = 1) =>
  playRun({
    bill,
    roster,
    places: 1,
    farmers: [],
    playsOn: false,
    raid,
    here: {
      place: { t: "dungeon", region: "spider", difficulty: "Normal", stage: 10, stageId: 2099010 },
      energy: 8,
      places: 5,
      xp: 1000,
      silver: undefined,
      potions: {},
      points: {},
    },
    lower: [],
    rules: [],
    events: [],
    goalsTotal: 0,
    limit,
  }).capped;
{
  const roster = [champ(1, 5, { level: 50 }), ...range(100, 25, 4)];
  const bill = planLeveling(roster, [goal(1, 6, 60)], settings(), tables, opts());
  // The energy of `k` battles.
  const cap = (k: number, times = 1) => [k * times * 8, times] as const;
  ok(capBill(bill, roster, ...cap(200)) === null, "room for the whole bill: no cap");
  // Base 100 levels in battles 1–16 and ranks up before battle 17; 105
  // levels in 17–20. Nothing else ranks up.
  const k = capBill(bill, roster, ...cap(20))!;
  ok(k.totals.battles === 20 && k.totals.energy === 160, "20 battles, their energy");
  ok(
    same(
      k.rankJobs.map((j) => j.heroId),
      [100],
    ),
    "only the first base ranks up",
  );
  ok(same(k.usedUp, [101, 102, 103, 104]), "only its food is used up");
  ok(k.usedUp.length < bill.usedUp.length && k.totals.silver === 22400, "and its silver");
  ok(
    same(
      k.levelJobs.map((j) => [j.heroId, j.xp]),
      [
        [100, 15600],
        [105, 4000],
      ],
    ),
    "the XP so far",
  );
  ok(!k.done, "a capped bill is not done");
  const none = capBill(bill, roster, ...cap(0))!;
  ok(none.totals.battles === 0 && none.usedUp.length === 0, "no battle: nobody used up");
  // A Super Raid counts two normal battles: 10 of them get as far as 20.
  const raid = capBill(bill, roster, ...cap(10, 2))!;
  ok(raid.totals.battles === 10 && same(raid.usedUp, k.usedUp), "Super Raids count double");
}

// --- the goals take the places first ----------------------------------------
{
  // A ★4 goal and ★1 food: the food alone would come first (lowest rank).
  const roster = [champ(1, 4, { level: 1 }), ...range(200, 3, 1)];
  const bill = planLeveling(
    roster,
    [goal(1, 4)],
    settings({
      byRank: { ...settings().byRank, 1: { use: "rankUp", levelTo: 5, rankUp: false, keep: 0 } },
    }),
    tables,
    opts({ levelFood: true, places: 2 }),
  );
  ok(
    same(
      mixAffinities(bill.levelJobs).map((j) => j.heroId),
      [200, 201, 202, 1],
    ),
    "by rank alone the goal comes last",
  );
  const order = levelOrder(bill.levelJobs).map((j) => j.heroId);
  ok(same(order, [1, 200, 201, 202]), "the goal first, the food in the places left");
  // A base made for the goal's rank-up is the goal's too; food leveled to
  // its "level it to" before it is eaten is not.
  const tree = planLeveling(
    [champ(1, 2, { level: 20 }), champ(50, 1), champ(51, 1), champ(52, 1)],
    [goal(1, 3)],
    settings({
      byRank: { ...settings().byRank, 1: { use: "rankUp", levelTo: 5, rankUp: false, keep: 0 } },
    }),
    tables,
    opts(),
  );
  ok(
    tree.levelJobs.every((j) => !!j.forGoal === (j.why !== "food")),
    "the goal's own jobs and its bases count for it, food to its level does not",
  );
  // A capped run: the goal's XP comes before the food's.
  const cap = capBill(bill, roster, 8)!;
  ok(
    same(
      cap.levelJobs.map((j) => j.heroId),
      [1],
    ),
    "one place, one battle: the goal levels",
  );
}

// --- the ascension a goal asks for --------------------------------------------
{
  // Made-up costs: step a costs a + 1 Orb_TestLow and one Orb_TestMid.
  const steps = [0, 1, 2, 3, 4, 5].map((a) => ({ Orb_TestLow: a + 1, Orb_TestMid: 1 }));
  const want = (ascension: number | null, grade = 6) => ({
    kind: "champion" as const,
    heroId: 1,
    grade,
    level: grade * 10,
    ascension,
  });
  const held = { Orb_TestLow: 3, Orb_TestMid: 5 };
  const she = (grade: number, ascension: number) => ({ grade, typeId: 10 + ascension });
  ok(ascendStep(she(6, 0), want(null), steps, held) === null, "none asked: no step");
  ok(ascendStep(she(6, 3), want(3), steps, held) === null, "at the goal: no step");
  ok(
    same(ascendStep(she(6, 1), want(3), steps, held), { to: 2, cost: steps[1] }),
    "one step up, with its cost",
  );
  ok(
    same(ascendStep(she(2, 2), want(3), steps, held), { to: 3, wait: "rank" }),
    "never above her rank now: it waits for the rank-up",
  );
  ok(
    same(ascendStep(she(1, 0), want(1, 2), steps, held), { to: 1, wait: "rank" }),
    "none below the lowest ascending rank",
  );
  ok(
    same(ascendStep(she(6, 3), want(5), steps, held), { to: 4, wait: "potions" }),
    "short of potions: it waits",
  );
  ok(
    same(ascendStep(she(6, 0), want(1), null, held), { to: 1, wait: "unknown" }),
    "costs not read: it waits",
  );
  ok(ascendStep(she(6, 2), want(6), steps.slice(0, 2), held) === null, "never past her type's top");
  ok(
    ascendStep(she(3, 3), want(6, 3), steps, held) === null,
    "never past what the goal's rank allows",
  );
  ok(
    same(ascendTotal(she(6, 1), want(3), steps), { Orb_TestLow: 5, Orb_TestMid: 2 }),
    "the potions still to spend, from where she stands to the goal",
  );
}
