// The one place the Relics page's derived facts are worked out — where each
// relic's wearer stands, the relic kinds owned, and the verdicts the relic and
// gemstone rules give. The page and the agent tools both read the account
// through here, so a rule means the same thing to a click and to an agent.
import type { RelicInventory } from "./api";
import {
  GEM_DIMS,
  matcherOf,
  RELIC_DIMS,
  type GemFilterCtx,
  type RelicFilterCtx,
} from "./filters/relicDims";
import type { TranslateFn } from "./i18n";
import { champLocation, relicInfo, type ChampLocation } from "./optimizer/model";
import { gemVerdicts, relicVerdicts, type FilterValues, type RelicPlan } from "./relicPlan";
import { RARITY_ORDER } from "./heroKind";
import { STONE_BY_ID } from "./relics";

/** A synced champion row, as far as relics care. */
type ChampRow = { relic: { id?: number } | null; inStorage: boolean; inReserve: boolean };

const NO_VERDICTS = new Map();

/** Relic instance id → where the champion wearing it stands. */
export function wornInOf(champions: readonly ChampRow[]): Map<number, ChampLocation> {
  const out = new Map<number, ChampLocation>();
  for (const c of champions) {
    const id = c.relic?.id;
    if (id != null) out.set(id, champLocation(c));
  }
  return out;
}

/** The gemstones sitting in a relic a champion wears. */
export const wornGemsOf = (inv: RelicInventory): Set<number> =>
  new Set(
    inv.relics.flatMap((r) =>
      r.equipped ? r.sockets.flatMap((s) => (s.stoneId == null ? [] : [s.stoneId])) : [],
    ),
  );

/** The relic kinds the account holds, by name. */
export function relicKindsOf(inv: RelicInventory): { id: number; name: string }[] {
  return [...new Set(inv.relics.map((r) => r.typeId))]
    .map((id) => ({ id, name: relicInfo(id)?.name ?? "" }))
    .filter((k) => k.name)
    .sort((a, b) => a.name.localeCompare(b.name));
}

const gemRarityRank = (s: { typeId: number }) =>
  RARITY_ORDER.indexOf(STONE_BY_ID.get(s.typeId)?.rarity ?? "");

/** Every verdict the rules give, and the filter contexts a rule is read in. */
export function verdictsOf(
  inv: RelicInventory,
  plan: RelicPlan,
  wornIn: ReadonlyMap<number, ChampLocation>,
  t: TranslateFn,
) {
  const ruleCtx: RelicFilterCtx = {
    t,
    wornIn,
    kinds: relicKindsOf(inv),
    planned: new Set(plan.plans.map((p) => p.relicId)),
    marked: new Set(Object.keys(plan.marks).map(Number)),
    verdicts: NO_VERDICTS,
    forRule: true,
    // A rule never searches by name; the page puts its own fold in.
    fold: (s) => s,
  };
  const worn = wornGemsOf(inv);
  const gemRuleCtx: GemFilterCtx = {
    t,
    verdicts: NO_VERDICTS,
    worn,
    forRule: true,
  };
  const matcher = (rule: { where: FilterValues }) => matcherOf(RELIC_DIMS, rule.where, ruleCtx);
  const verdicts = relicVerdicts(inv.relics, plan.rules, plan.marks, matcher);
  // What the rules alone say, every mark left out: where clearing a mark
  // lands. ponytail: all marks out, not just one relic's; a "best N" rule
  // another mark shifts can differ — recompute per relic if that bites.
  const ruleVerdicts = relicVerdicts(inv.relics, plan.rules, {}, matcher);
  const gems = gemVerdicts(
    inv.stones,
    plan.gemRules,
    (rule) => matcherOf(GEM_DIMS, rule.where, gemRuleCtx),
    gemRarityRank,
    worn,
  );
  return { verdicts, ruleVerdicts, gemVerdicts: gems, ruleCtx, gemRuleCtx };
}
