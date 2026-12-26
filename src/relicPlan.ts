// The Relics page's own document and the arithmetic behind its decisions:
//
//   · RULES — one sentence each, "Keep · the best 12 of each · of <these relics>":
//     a verdict, how many, and a filter value set (the relic catalog's own
//     dimensions, so a saved filter can start one). The rules run in their
//     order: the first that claims a relic decides it. An equipped relic is
//     never used up or sold, whatever a rule says. A Keep rule's number counts
//     only what nobody wears, unless the rule says "count worn ones too".
// Gemstones have their own rules (Keep or Sell).
//   · PLANS — the rank a relic should grow to, in an order: an earlier plan
//     takes the food first.
//   · THE LEDGER — per rank, what the account holds (Basalt, Food, spare)
//     against what the plans need.
//   · THE GROW PLANNER — the whole chain that takes one relic to a rank:
//     levelling, ranking up, and MAKING the food a rank lacks out of lower
//     relics (a rank-1 relic levelled to 3 and ranked up IS rank-2 food).
//
// Everything here is pure: the page and the agent tools share it, and
// `relicPlan.test.ts` holds it. The game's rules behind every number:
// docs/reference/data/relic-upgrade.md.
import { RARITY_ORDER } from "./heroKind";
import type { OwnedRelic, OwnedStone, RelicInventory } from "./api";
import { RELIC_RULES, relicInfo } from "./optimizer/model";
import {
  byRelicGroup,
  levelCost,
  rankNumber,
  RELIC_RARITIES,
  relicGroupOf,
  topLevel,
  RELIC_TOP_RANK,
} from "./relics";

// ---- the document ----------------------------------------------------------

export type Verdict = "keep" | "food" | "sell";
export type GemVerdict = "keep" | "sell";

/** How many of the matching relics a rule claims. "Best" = higher rank, then
 *  higher level. */
export type RuleCount =
  { kind: "all" } | { kind: "bestEach"; n: number } | { kind: "allButBestEach"; n: number };

/** A filter value set: dimension id → its ENCODED value (`encodeValue`), the
 *  same record a saved filter stores. */
export type FilterValues = Record<string, unknown>;

/** A rule that claims what its filter names; relic and gemstone rules
 *  differ only in their verdict. */
type CountRule<V> = {
  id: number;
  verdict: V;
  count: RuleCount;
  where: FilterValues;
  /** A Keep rule's number counts worn ones too (default: only unworn). */
  countWorn?: boolean;
};
/** A relic rule that claims what its filter names. */
export type FilterRule = CountRule<Verdict>;
/** The place of the relics marked by hand among the rules: each marked
 *  relic takes its mark here, so rules above it come first and rules below
 *  it only see the relics left. One at most. */
export type HandRule = { id: number; hand: true };
export type RelicRule = FilterRule | HandRule;
export const isHandRule = (r: RelicRule | GemRule): r is HandRule => "hand" in r;

/** A mark set by hand on one relic. */
export type Mark = "keep" | "food";
export type GemRule = CountRule<GemVerdict>;

/** What a Grow run may use. Keep relics, equipped relics and other plans'
 *  relics never. */
export type GrowUse = { food: boolean; spare: boolean; basalt: boolean[] };

export type RelicPlan = {
  /** The document's shape; the loader brings an older one up to it. */
  version: number;
  rules: RelicRule[];
  /** Relic instance id → its mark, decided where the hand rule stands. */
  marks: Record<string, Mark>;
  gemRules: GemRule[];
  /** Relic instance id → the rank it should grow to, in plan order. */
  plans: { relicId: number; rank: number }[];
  use: GrowUse;
};

const RANKS_BELOW_TOP = Math.max(0, RELIC_TOP_RANK - 1);

export const DEFAULT_USE: GrowUse = {
  food: true,
  spare: false,
  // Basalt of the two highest ranks starts held back: no relic drops at
  // rank 5, so its Basalt is the scarce kind.
  basalt: Array.from({ length: RANKS_BELOW_TOP }, (_, i) => i < RANKS_BELOW_TOP - 2),
};

/** The live document shape (see `loadRelicPlan`). */
export const PLAN_VERSION = 3;

/** Nothing read yet: no rules, nothing to write back. */
export const EMPTY_PLAN: RelicPlan = {
  version: PLAN_VERSION,
  rules: [],
  marks: {},
  gemRules: [],
  plans: [],
  use: DEFAULT_USE,
};

const rarities = (names: string[]): FilterValues => ({ rarity: { __set: names } });
// The rarities from the top down (SSOT `rarityOrder` is commonest first).
const [MYTHICAL, LEGENDARY, EPIC, RARE] = [...RARITY_ORDER].reverse();
/** The rules a document starts with, each one a user
 *  may change or delete; the numbers count unworn ones. Relics: every
 *  Mythical and Legendary kept, the best 12 of each Epic and 6 of each Rare,
 *  everything else Food. Gemstones: every Mythical kept, the best 12 of each
 *  Legendary, Epic and Rare, every one in a relic, everything else sold. */
export const DEFAULT_RULES: RelicRule[] = [
  { id: 1, verdict: "keep", count: { kind: "all" }, where: rarities([MYTHICAL]) },
  { id: 2, verdict: "keep", count: { kind: "all" }, where: rarities([LEGENDARY]) },
  { id: 3, verdict: "keep", count: { kind: "bestEach", n: 12 }, where: rarities([EPIC]) },
  { id: 4, verdict: "keep", count: { kind: "bestEach", n: 6 }, where: rarities([RARE]) },
  { id: 5, verdict: "food", count: { kind: "all" }, where: {} },
];
export const DEFAULT_GEM_RULES: GemRule[] = [
  { id: 1, verdict: "keep", count: { kind: "all" }, where: rarities([MYTHICAL]) },
  { id: 2, verdict: "keep", count: { kind: "bestEach", n: 12 }, where: rarities([LEGENDARY]) },
  { id: 3, verdict: "keep", count: { kind: "bestEach", n: 12 }, where: rarities([EPIC]) },
  { id: 4, verdict: "keep", count: { kind: "bestEach", n: 12 }, where: rarities([RARE]) },
  { id: 5, verdict: "keep", count: { kind: "all" }, where: { inRelic: { __set: ["yes"] } } },
  { id: 6, verdict: "sell", count: { kind: "all" }, where: {} },
];

/** Migration, version 2 (or none) to 3 (the numbers count
 *  unworn ones): rules saved before are replaced ONCE by the new defaults,
 *  marks included. */
function replaceRules(raw: Record<string, unknown>): Record<string, unknown> {
  return {
    ...raw,
    rules: DEFAULT_RULES,
    gemRules: DEFAULT_GEM_RULES,
    marks: {},
    version: PLAN_VERSION,
  };
}

/** Whether a stored document is older than the live shape, so the page
 *  writes back what the loader made of it. */
export const isOldPlan = (raw: unknown) => !isObj(raw) || raw.version !== PLAN_VERSION;

const isObj = (v: unknown): v is Record<string, unknown> =>
  v != null && typeof v === "object" && !Array.isArray(v);
const posInt = (v: unknown, fallback: number) =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : fallback;

function countOf(raw: unknown): RuleCount {
  if (!isObj(raw)) return { kind: "all" };
  const n = posInt(raw.n, 1);
  switch (raw.kind) {
    case "bestEach":
    case "allButBestEach":
      return { kind: raw.kind, n };
    default:
      return { kind: "all" };
  }
}

/** One stored rule's body, its verdict already checked. */
function ruleBody<V>(r: Record<string, unknown>, verdict: V, i: number): CountRule<V> {
  return {
    id: posInt(r.id, i + 1),
    verdict,
    count: countOf(r.count),
    where: isObj(r.where) ? r.where : {},
    ...(r.countWorn === true ? { countWorn: true } : null),
  };
}

/** The document's ONE loader: whatever is stored, in the live shape. A
 *  malformed entry is dropped rather than throwing. Older shapes run
 *  through the migration steps first, in order. */
export function loadRelicPlan(stored: unknown): RelicPlan {
  let raw: Record<string, unknown> = isObj(stored) ? stored : {};
  if (posInt(raw.version, 1) < 3) raw = replaceRules(raw);
  let hand = false;
  const rules: RelicRule[] = (Array.isArray(raw.rules) ? raw.rules : []).flatMap(
    (r, i): RelicRule[] => {
      if (!isObj(r)) return [];
      if (r.hand === true) {
        if (hand) return [];
        hand = true;
        return [{ id: posInt(r.id, i + 1), hand: true }];
      }
      return r.verdict === "keep" || r.verdict === "food" || r.verdict === "sell"
        ? [ruleBody(r, r.verdict, i)]
        : [];
    },
  );
  const marks = Object.fromEntries(
    Object.entries(isObj(raw.marks) ? raw.marks : {}).filter(
      ([id, m]) => posInt(Number(id), 0) > 0 && (m === "keep" || m === "food"),
    ),
  ) as Record<string, Mark>;
  const gemRules: GemRule[] = (Array.isArray(raw.gemRules) ? raw.gemRules : []).flatMap((r, i) =>
    isObj(r) && (r.verdict === "keep" || r.verdict === "sell") ? [ruleBody(r, r.verdict, i)] : [],
  );
  const plans = (Array.isArray(raw.plans) ? raw.plans : []).flatMap((p) =>
    isObj(p) && posInt(p.relicId, 0) > 0 && posInt(p.rank, 0) > 1
      ? [{ relicId: posInt(p.relicId, 0), rank: Math.min(RELIC_TOP_RANK, posInt(p.rank, 0)) }]
      : [],
  );
  const u = isObj(raw.use) ? raw.use : {};
  const basalt = Array.isArray(u.basalt) ? u.basalt : [];
  return {
    version: PLAN_VERSION,
    rules,
    marks,
    gemRules,
    plans,
    use: {
      food: typeof u.food === "boolean" ? u.food : DEFAULT_USE.food,
      spare: typeof u.spare === "boolean" ? u.spare : DEFAULT_USE.spare,
      basalt: DEFAULT_USE.basalt.map((d, i) =>
        typeof basalt[i] === "boolean" ? (basalt[i] as boolean) : d,
      ),
    },
  };
}

/** The relic rules, or the gemstone rules, back to their defaults. The
 *  defaults have no hand rule, so resetting the relic rules drops the marks. */
export function resetRules(plan: RelicPlan, which: "relics" | "gems"): RelicPlan {
  return which === "gems"
    ? { ...plan, gemRules: structuredClone(DEFAULT_GEM_RULES) }
    : { ...plan, rules: structuredClone(DEFAULT_RULES), marks: {} };
}

/** The next free rule id. */
export const nextRuleId = (rules: readonly { id: number }[]) =>
  rules.reduce((m, r) => Math.max(m, r.id), 0) + 1;

/** Marks one relic by hand, or clears its mark (`null`). The first mark
 *  puts the hand rule at the top of the relic rules; the user can move it. */
export function markRelic(plan: RelicPlan, relicId: number, mark: Mark | null): RelicPlan {
  const marks = { ...plan.marks };
  if (mark) marks[String(relicId)] = mark;
  else delete marks[String(relicId)];
  const rules: RelicRule[] =
    mark && !plan.rules.some(isHandRule)
      ? [{ id: nextRuleId(plan.rules), hand: true }, ...plan.rules]
      : plan.rules;
  return { ...plan, marks, rules };
}

// ---- verdicts --------------------------------------------------------------

/** "Best" order: higher rank, higher level, then the older relic. */
const better = (a: OwnedRelic, b: OwnedRelic) =>
  b.rank - a.rank || b.level - a.level || a.id - b.id;

/** Which of `matches` a count claims. `kindOf` groups "each kind". */
export function claimed<T>(
  matches: T[],
  count: RuleCount,
  order: (a: T, b: T) => number,
  kindOf: (x: T) => number,
): T[] {
  const sorted = [...matches].sort(order);
  if (count.kind === "all") return sorted;
  const byKind = new Map<number, T[]>();
  for (const x of sorted) byKind.set(kindOf(x), [...(byKind.get(kindOf(x)) ?? []), x]);
  return [...byKind.values()].flatMap((list) =>
    count.kind === "bestEach" ? list.slice(0, count.n) : list.slice(count.n),
  );
}

export type RuleVerdict<V> = { verdict: V; rule: number };

type Item = { id: number; typeId: number; equipped: boolean };

/** The rules in their order: the FIRST rule that claims an item decides it,
 *  and a later rule matches and counts only the items still undecided ("the
 *  best 2 of each" below a Keep rule means the best 2 of the rest). An
 *  equipped item is only ever claimed by Keep. A Keep rule's number counts
 *  only unworn items (`worn`) unless the rule counts worn ones too; the worn
 *  ones it matches are kept all the same, outside the number. */
function decide<T extends Item, V extends string>(
  items: readonly T[],
  rules: readonly { id: number; verdict: V; count: RuleCount; countWorn?: boolean }[],
  test: (rule: number) => (x: T) => boolean,
  order: (a: T, b: T) => number,
  worn: (x: T) => boolean,
): Map<number, RuleVerdict<V>> {
  const out = new Map<number, RuleVerdict<V>>();
  rules.forEach((rule, i) => {
    const t = test(i);
    const eligible = items.filter(
      (x) => !out.has(x.id) && t(x) && (rule.verdict === "keep" || !x.equipped),
    );
    const outside = rule.verdict === "keep" && !rule.countWorn ? eligible.filter(worn) : [];
    const counted = outside.length > 0 ? eligible.filter((x) => !worn(x)) : eligible;
    for (const x of [...claimed(counted, rule.count, order, (y) => y.typeId), ...outside])
      out.set(x.id, { verdict: rule.verdict, rule: rule.id });
  });
  return out;
}

/**
 * Every relic's verdict under the rules, in their order (`decide`), and which
 * rule gave it. A relic no rule claims has none. `matches(rule)` is the
 * rule's filter, resolved by the caller (the filter catalog lives in the UI
 * layer).
 */
export function relicVerdicts(
  relics: readonly OwnedRelic[],
  rules: readonly RelicRule[],
  marks: Readonly<Record<string, Mark>>,
  matches: (rule: FilterRule) => (r: OwnedRelic) => boolean,
): Map<number, RuleVerdict<Verdict>> {
  // The hand rule claims, at its place, every relic marked Keep, then every
  // one marked Food: the two never overlap, so their order is moot.
  const flat = rules.flatMap((r) =>
    isHandRule(r)
      ? (["keep", "food"] as const).map((v) => ({
          id: r.id,
          verdict: v as Verdict,
          count: { kind: "all" } as RuleCount,
          test: (x: OwnedRelic) => marks[String(x.id)] === v,
        }))
      : [{ ...r, test: matches(r) }],
  );
  return decide(
    relics,
    flat,
    (i) => flat[i].test,
    better,
    (x) => x.equipped,
  );
}

/** The same for gemstones ("best" is the rarer, then older). A gemstone in
 *  a relic is never sold from the sell screen; it is worn only when a
 *  champion wears that relic (`wornGems`, see `wornGemsOf`). */
export function gemVerdicts(
  stones: readonly OwnedStone[],
  rules: readonly GemRule[],
  matches: (rule: GemRule) => (s: OwnedStone) => boolean,
  rarityRank: (s: OwnedStone) => number,
  wornGems: ReadonlySet<number>,
): Map<number, RuleVerdict<GemVerdict>> {
  const order = (a: OwnedStone, b: OwnedStone) => rarityRank(b) - rarityRank(a) || a.id - b.id;
  return decide(
    stones,
    rules,
    (i) => matches(rules[i]),
    order,
    (s) => wornGems.has(s.id),
  );
}

// ---- who may be used up ----------------------------------------------------

export const holdsGemstones = (r: OwnedRelic) => r.sockets.some((s) => s.stoneId != null);

/** A spare relic: no rule claims it, unequipped, level 0, no gemstones. */
export const isSpare = (r: OwnedRelic, verdicts: ReadonlyMap<number, RuleVerdict<Verdict>>) =>
  !verdicts.has(r.id) && !r.equipped && r.level === 0 && !holdsGemstones(r);

/** Whether a relic may be used up under `use`: never equipped, never Keep,
 *  never holding gemstones (the command destroys them), never another plan's. */
export function usable(
  r: OwnedRelic,
  verdicts: ReadonlyMap<number, RuleVerdict<Verdict>>,
  use: GrowUse,
  reserved: ReadonlySet<number>,
): boolean {
  if (r.equipped || holdsGemstones(r) || reserved.has(r.id)) return false;
  const v = verdicts.get(r.id)?.verdict;
  if (v === "keep") return false;
  if (v === "food" || v === "sell") return use.food;
  return use.spare && isSpare(r, verdicts);
}

// ---- the ledger ------------------------------------------------------------

/** What one rank's items take: N items of rank N for rank N → N+1. Ranking a
 *  relic from `from` to `to` needs `from` items of rank `from`, … */
export function itemsNeeded(from: number, to: number): Map<number, number> {
  const out = new Map<number, number>();
  for (let k = from; k < to; k++) out.set(k, k);
  return out;
}

export type LedgerRow = {
  rank: number;
  basalt: number;
  food: number;
  spare: number;
  need: number;
  /** Basalt and Food against the need. */
  left: number;
};

export function ledger(
  inv: RelicInventory,
  verdicts: ReadonlyMap<number, RuleVerdict<Verdict>>,
  plans: RelicPlan["plans"],
): LedgerRow[] {
  const planned = new Set(plans.map((p) => p.relicId));
  const need = new Map<number, number>();
  for (const p of plans) {
    const r = inv.relics.find((x) => x.id === p.relicId);
    if (!r) continue;
    for (const [k, n] of itemsNeeded(r.rank, p.rank)) need.set(k, (need.get(k) ?? 0) + n);
  }
  return Array.from({ length: RANKS_BELOW_TOP }, (_, i) => {
    const rank = i + 1;
    const free = inv.relics.filter(
      (r) => r.rank === rank && !planned.has(r.id) && !r.equipped && !holdsGemstones(r),
    );
    const food = free.filter((r) => verdicts.get(r.id)?.verdict === "food").length;
    const spare = free.filter((r) => isSpare(r, verdicts)).length;
    const basalt = inv.basalt[i] ?? 0;
    const n = need.get(rank) ?? 0;
    return { rank, basalt, food, spare, need: n, left: basalt + food - n };
  });
}

// ---- the grow planner ------------------------------------------------------

/** A rarity's place, commonest first; one this app does not know goes last,
 *  so it is never the first eaten. */
const rarityPlace = (r: OwnedRelic) => {
  const i = RARITY_ORDER.indexOf(relicInfo(r.typeId)?.rarity ?? "");
  return i < 0 ? RARITY_ORDER.length : i;
};

/** The order food is used up in: the commoner rarity
 *  first (Rare, then Epic, then Legendary); within one, the game's first
 *  group (Standard) before the others, whose relics are harder to get; then
 *  the lower level, which cost less to make. */
export function foodOrder(a: OwnedRelic, b: OwnedRelic): number {
  return (
    rarityPlace(a) - rarityPlace(b) ||
    byRelicGroup(relicGroupOf(a.typeId), relicGroupOf(b.typeId)) ||
    a.level - b.level ||
    a.id - b.id
  );
}

export type Strategy = "balanced" | "saveBasalt" | "saveRelics";

export type GrowStep =
  | { kind: "level"; relicId: number; from: number; to: number; cost: number; madeFor?: number }
  | {
      kind: "rank";
      relicId: number;
      from: number;
      materialIds: number[];
      basalt: number;
      /** This rank up MAKES food for a higher rank (the relic is used up later). */
      madeFor?: number;
      /** Its food holds gemstones, lost with it (a hand pick only). */
      loseGems?: boolean;
      /** Its food was picked by hand. */
      picked?: boolean;
    };

export type GrowPlan = {
  steps: GrowStep[];
  /** The rank the relic reaches (its own, when nothing can be done). */
  reached: number;
  /** The level it ends at on that rank. */
  level: number;
  starstones: number;
  /** Basalt used per rank (index rank - 1). */
  basaltUsed: number[];
  /** Relics used up, in the order the steps use them. */
  usedUp: number[];
  /** Why it stops short of the goal, when it does: the Starstones for a
   *  level of its own, or the items of a rank up (which a hand pick can pay). */
  short: { rank: number; reason: "items" | "starstones" } | null;
};

type Pool = { relics: OwnedRelic[]; basalt: number[]; starstones: number };

/** A copy of `pool` a plan may use up without touching the original. */
const copyPool = (pool: Pool): Pool => ({
  relics: pool.relics.map((r) => ({ ...r })),
  basalt: [...pool.basalt],
  starstones: pool.starstones,
});

/** Food picked by hand for the relic's own rank up from one rank: exactly
 *  these relics and this much Basalt of that rank. Hand-picked relics may be
 *  ones no rule frees (a hand pick overrides the rules); its Basalt counts
 *  against what the account holds. */
export type FoodPick = { relics: OwnedRelic[]; basalt: number };

/** A hand pick as it is made — relic ids and Basalt — before it is checked. */
export type FoodChoice = { ids: ReadonlySet<number>; basalt: number };

/** The hand picks, by the rank they rank up FROM, that `relic` can take on
 *  its way to rank `goal`: a pick adds up to its rank (relics + Basalt =
 *  rank), for a rank up this goal makes, of relics of that rank on the
 *  account, not worn and not the relic itself, and of Basalt the account
 *  holds. A pick that does not is
 *  left out — the Grow panel and the agent tool check them the same way. */
export function foodPicks(
  relic: OwnedRelic,
  goal: number,
  inv: Pick<RelicInventory, "relics" | "basalt">,
  choices: Iterable<readonly [number, FoodChoice]>,
): Map<number, FoodPick> {
  const picks = new Map<number, FoodPick>();
  for (const [k, p] of choices) {
    if (k < relic.rank || k >= goal || p.ids.size + p.basalt !== k) continue;
    if (p.basalt < 0 || p.basalt > (inv.basalt[k - 1] ?? 0)) continue;
    const relics = inv.relics.filter(
      (r) => p.ids.has(r.id) && r.rank === k && !r.equipped && r.id !== relic.id,
    );
    if (relics.length === p.ids.size) picks.set(k, { relics, basalt: p.basalt });
  }
  return picks;
}

export type GrowGoal = {
  /** The rank to reach — the relic's own when it only levels. */
  rank: number;
  /** The level to end at on that rank; null leaves the level where the
   *  last rank up left it. */
  level: number | null;
  /** Hand picks by the rank they rank up FROM. */
  picks?: ReadonlyMap<number, FoodPick>;
};

/** Plans one relic's growth to `goal` on a working copy of the pool (which
 *  it CONSUMES — "Grow every plan" passes one pool through every plan).
 *  Each way to pay is an ORDER, not a ban: when its first choice runs out,
 *  the next one pays.
 *  - balanced: a relic of the rank, then Basalt, then a relic ranked up
 *    from lower ones;
 *  - saveBasalt ("Relics first"): a relic of the rank, then one ranked up
 *    from lower ones, Basalt last;
 *  - saveRelics ("Basalt first"): Basalt, then a relic of the rank, then
 *    one ranked up from lower ones. */
export function planGrowth(
  target: OwnedRelic,
  goal: number | GrowGoal,
  pool: Pool,
  strategy: Strategy,
): GrowPlan {
  const g: GrowGoal = typeof goal === "number" ? { rank: goal, level: null } : goal;
  const steps: GrowStep[] = [];
  const usedUp: number[] = [];
  const basaltUsed = Array.from({ length: RANKS_BELOW_TOP }, () => 0);
  let starstones = 0;
  let now = { ...target };
  let short: GrowPlan["short"] = null;
  // The relic being grown is never its own food, and a hand-picked relic
  // waits for its own step.
  const picked = new Set([...(g.picks?.values() ?? [])].flatMap((p) => p.relics.map((r) => r.id)));
  pool.relics = pool.relics.filter((r) => r.id !== target.id && !picked.has(r.id));
  for (const [rank, p] of g.picks ?? [])
    pool.basalt[rank - 1] = Math.max(0, (pool.basalt[rank - 1] ?? 0) - p.basalt);

  /** Takes the first relic of `rank` in food order out of the pool. */
  const takeRelic = (rank: number): OwnedRelic | null => {
    const at = pool.relics
      .map((r, i) => ({ r, i }))
      .filter(({ r }) => r.rank === rank)
      .sort((a, b) => foodOrder(a.r, b.r))[0];
    if (!at) return null;
    pool.relics.splice(at.i, 1);
    return at.r;
  };
  const takeBasalt = (rank: number): boolean => {
    if ((pool.basalt[rank - 1] ?? 0) <= 0) return false;
    pool.basalt[rank - 1] -= 1;
    basaltUsed[rank - 1] += 1;
    return true;
  };
  const pay = (cost: number): boolean => {
    if (cost > pool.starstones) return false;
    pool.starstones -= cost;
    starstones += cost;
    return true;
  };
  /** Marks where the plan stands; the returned call puts it back there. */
  const mark = () => {
    const at = {
      relics: [...pool.relics],
      basalt: [...pool.basalt],
      starstones: pool.starstones,
      steps: steps.length,
      usedUp: usedUp.length,
      basaltUsed: [...basaltUsed],
      spent: starstones,
    };
    return () => {
      pool.relics = at.relics;
      pool.basalt = at.basalt;
      pool.starstones = at.starstones;
      steps.length = at.steps;
      usedUp.length = at.usedUp;
      basaltUsed.splice(0, basaltUsed.length, ...at.basaltUsed);
      starstones = at.spent;
    };
  };

  /** Makes a relic of `rank` out of a lower one, appending its steps. */
  const make = (rank: number, forRank: number): OwnedRelic | null => {
    if (rank <= 1) return null;
    const base = takeRelic(rank - 1) ?? make(rank - 1, forRank);
    if (!base) return null;
    const top = topLevel(rank - 1);
    if (base.level < top) {
      const cost = levelCost(base.level, top);
      if (!pay(cost)) return null;
      steps.push({
        kind: "level",
        relicId: base.id,
        from: base.level,
        to: top,
        cost,
        madeFor: forRank,
      });
    }
    const items = gather(rank - 1, forRank);
    if (!items) return null;
    steps.push({ kind: "rank", relicId: base.id, from: rank - 1, ...items, madeFor: forRank });
    return { ...base, rank, level: top };
  };

  /** Gathers `rank` items of `rank` for one rank up, in the strategy's order. */
  function gather(rank: number, forRank: number): { materialIds: number[]; basalt: number } | null {
    const materialIds: number[] = [];
    let basalt = 0;
    const relic = (): boolean => {
      const r = takeRelic(rank);
      if (r) {
        materialIds.push(r.id);
        usedUp.push(r.id);
      }
      return r != null;
    };
    const stone = (): boolean => {
      if (!takeBasalt(rank)) return false;
      basalt++;
      return true;
    };
    const made = (): boolean => {
      const undo = mark();
      const m = make(rank, forRank);
      if (!m) {
        undo();
        return false;
      }
      materialIds.push(m.id);
      usedUp.push(m.id);
      return true;
    };
    const order =
      strategy === "saveRelics"
        ? [stone, relic, made]
        : strategy === "saveBasalt"
          ? [relic, made, stone]
          : [relic, stone, made];
    for (let i = 0; i < rank; i++) if (!order.some((way) => way())) return null;
    return { materialIds, basalt };
  }

  for (let k = now.rank; k < g.rank; k++) {
    // A rank up that cannot be gathered leaves nothing behind.
    const undo = mark();
    const before = now;
    const top = topLevel(k);
    if (now.level < top) {
      const cost = levelCost(now.level, top);
      if (!pay(cost)) {
        short = { rank: k, reason: "starstones" };
        break;
      }
      steps.push({ kind: "level", relicId: now.id, from: now.level, to: top, cost });
      now = { ...now, level: top };
    }
    const pick = g.picks?.get(k);
    if (pick) {
      basaltUsed[k - 1] += pick.basalt;
      usedUp.push(...pick.relics.map((r) => r.id));
      steps.push({
        kind: "rank",
        relicId: now.id,
        from: k,
        materialIds: pick.relics.map((r) => r.id),
        basalt: pick.basalt,
        loseGems: pick.relics.some(holdsGemstones),
        picked: true,
      });
    } else {
      const items = gather(k, k + 1);
      if (!items) {
        undo();
        now = before;
        short = { rank: k, reason: "items" };
        break;
      }
      steps.push({ kind: "rank", relicId: now.id, from: k, ...items });
    }
    now = { ...now, rank: k + 1 };
  }
  /** Levels the relic toward `limit`, as far as the Starstones go. */
  const levelUpTo = (limit: number) => {
    let to = limit;
    while (to > now.level && levelCost(now.level, to) > pool.starstones) to--;
    if (to <= now.level) return;
    const cost = levelCost(now.level, to);
    pay(cost);
    steps.push({ kind: "level", relicId: now.id, from: now.level, to, cost });
    now = { ...now, level: to };
  };
  const to = g.level == null ? null : Math.min(g.level, topLevel(now.rank));
  if (short) {
    // Short of the goal, the run still goes as far as it can: the relic
    // levels to the top of the rank it reaches.
    levelUpTo(topLevel(now.rank));
  } else if (to != null && now.level < to) {
    if (levelCost(now.level, to) > pool.starstones)
      short = { rank: now.rank, reason: "starstones" };
    levelUpTo(to);
  }
  return { steps, reached: now.rank, level: now.level, starstones, basaltUsed, usedUp, short };
}

/** The pool a Grow run may draw on. */
export function growPool(
  inv: RelicInventory,
  verdicts: ReadonlyMap<number, RuleVerdict<Verdict>>,
  use: GrowUse,
  reserved: ReadonlySet<number>,
): Pool {
  return {
    relics: inv.relics.filter((r) => usable(r, verdicts, use, reserved)).map((r) => ({ ...r })),
    basalt: inv.basalt.map((n, i) => (use.basalt[i] ? n : 0)),
    starstones: inv.starstones,
  };
}

/** One relic's three plans side by side, each on its own copy of the pool. */
export function compareStrategies(
  target: OwnedRelic,
  goal: number | GrowGoal,
  pool: Pool,
): Record<Strategy, GrowPlan> {
  return {
    balanced: planGrowth(target, goal, copyPool(pool), "balanced"),
    saveBasalt: planGrowth(target, goal, copyPool(pool), "saveBasalt"),
    saveRelics: planGrowth(target, goal, copyPool(pool), "saveRelics"),
  };
}

/** What one way to pay lacks to reach the goal, on top of what the pool
 *  holds: Starstones, and by rank (index rank - 1) the Basalt or the relics
 *  it would use next — relics for "Relics first", Basalt for the other two,
 *  each way's own order. `goalStarstones` is what the whole goal costs, held
 *  or not. */
export type Shortfall = {
  starstones: number;
  basalt: number[];
  relics: number[];
  goalStarstones: number;
};

/** Plans `strategy` again with Starstones without end, adding one of what
 *  that way pays with at the rank where it stops until it gets there — so
 *  food the pool can still MAKE is never counted as missing — and counts
 *  what it takes beyond the pool. Real food is used first (a stand-in relic
 *  has no rarity, so it is eaten last). */
export function shortfall(
  target: OwnedRelic,
  goal: number | GrowGoal,
  pool: Pool,
  strategy: Strategy,
): Shortfall {
  const relicsWay = strategy === "saveBasalt";
  const added = Array.from({ length: RANKS_BELOW_TOP }, () => 0);
  const standIns: OwnedRelic[] = [];
  let plan: GrowPlan;
  // Each round adds one item; a goal never takes more than every rank's
  // items, so the bound only guards against a plan that cannot be paid.
  for (let round = 0; ; round++) {
    plan = planGrowth(
      target,
      goal,
      {
        relics: [...pool.relics.map((r) => ({ ...r })), ...standIns],
        basalt: pool.basalt.map((n, i) => n + (relicsWay ? 0 : added[i])),
        starstones: Infinity,
      },
      strategy,
    );
    const k = plan.short?.rank;
    if (k == null || k < 1 || k > RANKS_BELOW_TOP || round > 100) break;
    added[k - 1] += 1;
    if (relicsWay)
      standIns.push({
        id: -(standIns.length + 1),
        typeId: -1,
        rank: k,
        level: 0,
        equipped: false,
        sockets: [],
      });
  }
  const relics = Array.from({ length: RANKS_BELOW_TOP }, () => 0);
  for (const id of plan.usedUp) {
    const s = standIns.find((r) => r.id === id);
    if (s) relics[s.rank - 1] += 1;
  }
  // A hand pick's Basalt is held, even where the pool may not use that rank's.
  const picks = typeof goal === "number" ? undefined : goal.picks;
  return {
    starstones: Math.max(0, plan.starstones - pool.starstones),
    basalt: plan.basaltUsed.map((n, i) =>
      Math.max(0, n - Math.max(pool.basalt[i] ?? 0, picks?.get(i + 1)?.basalt ?? 0)),
    ),
    relics,
    goalStarstones: plan.starstones,
  };
}

/** What makes `count` relics of `rank` out of the rank below: per relic one
 *  relic of that rank, levelled to its top and ranked up, and rank - 1 more
 *  items of it, relics or Basalt. The Starstones level those relics from 0,
 *  the level a new relic drops at (some rarity drops at each rank from 1 to
 *  4); one already levelled costs less. Null for rank 1, which has none
 *  below. */
export function fromRankBelow(
  rank: number,
  count: number,
): { rank: number; level: number; relics: number; either: number; starstones: number } | null {
  if (rank <= 1) return null;
  const level = topLevel(rank - 1);
  return {
    rank: rank - 1,
    level,
    starstones: count * levelCost(0, level),
    relics: count,
    either: count * (rank - 1),
  };
}

/** Missing relics (by rank, index rank - 1) as NEW relics of one rarity,
 *  and the Starstones that make them. A relic drops at its rarity's rank b
 *  (`basicRankByRarity`) at level 0. One of rank k made from new ones takes
 *  k!/b! of them: a relic of the rank below, levelled to that rank's top,
 *  plus k - 1 more of that rank as food (food is never levelled). Only the
 *  rarities that drop at or below every rank named, commonest first. */
export function asNewRelics(
  relics: readonly number[],
): { rarity: string; count: number; starstones: number }[] {
  const lowest = relics.findIndex((n) => n > 0) + 1;
  if (lowest === 0) return [];
  return RELIC_RARITIES.flatMap((rarity) => {
    const name = RELIC_RULES.basicRankByRarity[rarity];
    const b = name == null ? Infinity : rankNumber(name);
    if (!(b >= 1 && b <= lowest)) return [];
    let count = 0;
    let starstones = 0;
    // One relic of rank k: how many new ones, and their Starstones.
    let each = 1;
    let cost = 0;
    for (let k = b; k <= relics.length; k++) {
      if (k > b) {
        const from = k - 1 === b ? 0 : topLevel(k - 2);
        cost = k * cost + levelCost(from, topLevel(k - 1));
        each *= k;
      }
      count += (relics[k - 1] ?? 0) * each;
      starstones += (relics[k - 1] ?? 0) * cost;
    }
    return [{ rarity, count, starstones }];
  });
}

/** The way to pay the page suggests: Relics first when relics alone get
 *  there, else the first that gets there at all; null when none does. */
export function suggestStrategy(three: Record<Strategy, GrowPlan>): Strategy | null {
  const there = (s: Strategy) => three[s].short == null;
  if (there("saveBasalt") && three.saveBasalt.basaltUsed.every((n) => n === 0)) return "saveBasalt";
  return (["balanced", "saveRelics", "saveBasalt"] as const).find(there) ?? null;
}

/** Every plan in order, on ONE pool: an earlier plan takes the food first,
 *  and each goes as far as the pool lets it. A plan that stops short says
 *  what it lacks on top of what the plans before it left. */
export function planAll(
  inv: RelicInventory,
  plan: RelicPlan,
  verdicts: ReadonlyMap<number, RuleVerdict<Verdict>>,
  strategy: Strategy,
): { relicId: number; goal: number; growth: GrowPlan; lack: Shortfall | null }[] {
  const reserved = new Set(plan.plans.map((p) => p.relicId));
  const pool = growPool(inv, verdicts, plan.use, reserved);
  return plan.plans.flatMap((p) => {
    const target = inv.relics.find((r) => r.id === p.relicId);
    if (!target || target.rank >= p.rank) return [];
    const left = copyPool(pool);
    const growth = planGrowth(target, p.rank, pool, strategy);
    const lack = growth.short ? shortfall(target, p.rank, left, strategy) : null;
    return [{ relicId: p.relicId, goal: p.rank, growth, lack }];
  });
}
