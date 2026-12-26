// WHO STILL STANDS ON A BOARD (Hydra, battle plan): the engine keeps every dead unit in its
// team list for good, so a boss that re-summons, or a Hydra whose heads grow back as
// NEW units, grew every list of a side without end — past sixty heads by
// turn 900. The Battle screen's cards and the battle plan's enemy faces both
// draw a side through `useStandingFilter`, so one rule says who leaves.

import type { BattleSnapshot, BattleUnit } from "./api";
import { useHeroSummons } from "./champIdentity";
import { placeOfStageId } from "./fightPlace";
import { isHydraPlace } from "./plans";
import { baseTypeId } from "./heroKind";
import { isDead } from "./stats";

/**
 * The champion TYPES anyone on the board can summon, so a spawned add that
 * died can leave the board. A FIELDED champion who dies stays: her card is
 * where the fight is read. The link is structured, from the corpus
 * (`hero_summons`), the same read the stage picker seeds adds from.
 */
function useSummonedTypes(units: BattleUnit[]): Set<number> {
  // Per TYPE, cached for the session (`useHeroSummons`): a fetch keyed on
  // "the types on the board" read as empty each time a summon arrived, and
  // every spent add's card came back for the refetch frame.
  const byOwner = useHeroSummons(units.map((u) => u.type_id));
  return new Set([...byOwner.values()].flatMap((adds) => (adds ?? []).map((u) => u.typeId)));
}

/** Whether this fight's enemies are Hydra heads. A head rises from the stage's
 *  pool, not from a skill's summon record, so `hero_summons` never names it —
 *  and the head that grows back is a NEW unit, the fallen one stays dead in
 *  the team list for good. */
function headsRegrow(snapshot: BattleSnapshot | null): boolean {
  return isHydraPlace(snapshot?.setup ? placeOfStageId(snapshot.setup.stage_id) : null);
}

/** A dead unit nobody fielded — a summon that was killed or dismissed, or
 *  (`fallenHead`) a Hydra head, whose place a regrown one takes. */
function isSpentSummon(u: BattleUnit, summoned: Set<number>, fallenHead: boolean): boolean {
  return (
    isDead(u) && (fallenHead || summoned.has(u.type_id) || summoned.has(baseTypeId(u.type_id)))
  );
}

/** Whether a unit of `snapshot` still belongs on its side's list: not a spent
 *  summon, nor a fallen Hydra head. `isPlayer` = the unit's side is ours. */
export function useStandingFilter(
  snapshot: BattleSnapshot | null,
): (u: BattleUnit, isPlayer: boolean) => boolean {
  const summoned = useSummonedTypes(snapshot ? snapshot.teams.flatMap((tm) => tm.units) : []);
  const heads = headsRegrow(snapshot);
  return (u, isPlayer) => !isSpentSummon(u, summoned, heads && !isPlayer);
}
