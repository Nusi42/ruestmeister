// WHO STILL STANDS ON A BOARD (Hydra, battle plan): the engine keeps every dead unit in its
// team list for good, so a boss that re-summons, or a Hydra whose heads grow back as
// NEW units, grew every list of a side without end — past sixty heads by
// turn 900. The Battle screen's cards and the battle plan's enemy faces both
// draw a side through `useStandingFilter`, so one rule says who leaves.
//
// The Turns card's filter asks the other half (`useSpawnedRule`): its rows
// outlive the unit that made them, so there a head or an add never leaves,
// it shares one entry with the others of its kind.

import { useMemo } from "react";
import type { BattleSnapshot, BattleUnit, HistoryEntry } from "./api";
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
function useSummonedTypes(typeIds: number[]): Set<number> {
  // Per TYPE, cached for the session (`useHeroSummons`): a fetch keyed on
  // "the types on the board" read as empty each time a summon arrived, and
  // every spent add's card came back for the refetch frame.
  const byOwner = useHeroSummons(typeIds);
  return new Set([...byOwner.values()].flatMap((adds) => (adds ?? []).map((u) => u.typeId)));
}

/** Whether this fight's enemies are Hydra heads. A head rises from the stage's
 *  pool, not from a skill's summon record, so `hero_summons` never names it —
 *  and the head that grows back is a NEW unit, the fallen one stays dead in
 *  the team list for good. */
function headsRegrow(snapshot: BattleSnapshot | null): boolean {
  return isHydraPlace(snapshot?.setup ? placeOfStageId(snapshot.setup.stage_id) : null);
}

/** Whether a type is one of the summoned ones, at any ascension. */
function isSummoned(typeId: number, summoned: Set<number>): boolean {
  return summoned.has(typeId) || summoned.has(baseTypeId(typeId));
}

/** A dead unit nobody fielded — a summon that was killed or dismissed, or
 *  (`fallenHead`) a Hydra head, whose place a regrown one takes. */
function isSpentSummon(u: BattleUnit, summoned: Set<number>, fallenHead: boolean): boolean {
  return isDead(u) && (fallenHead || isSummoned(u.type_id, summoned));
}

const boardTypes = (snapshot: BattleSnapshot | null): number[] =>
  snapshot ? snapshot.teams.flatMap((tm) => tm.units.map((u) => u.type_id)) : [];

/** Whether a unit of this type on this side SPAWNS in the fight again and
 *  again — a Hydra head, a summon — so one unit of it is no champion of its
 *  own. `board` is any board of the fight; the rows add the types it does not
 *  hold (a later wave's summoner). Stable while the answer is. */
export function useSpawnedRule(
  board: BattleSnapshot | null,
  rows: readonly HistoryEntry[],
): (typeId: number, isPlayer: boolean) => boolean {
  const seen = useMemo(() => {
    const types = new Set(boardTypes(board));
    for (const e of rows) {
      types.add(e.actorTypeId);
      for (const d of e.deltas) types.add(d.typeId ?? 0);
    }
    types.delete(0);
    return [...types];
  }, [board, rows]);
  const summoned = useSummonedTypes(seen);
  const heads = headsRegrow(board);
  // The set is a new object every render; its content is what counts.
  const key = [...summoned].sort((a, b) => a - b).join(",");
  return useMemo(() => {
    const types = new Set(key ? key.split(",").map(Number) : []);
    return (typeId, isPlayer) => (heads && !isPlayer) || isSummoned(typeId, types);
  }, [key, heads]);
}

/** Whether a unit of `snapshot` still belongs on its side's list: not a spent
 *  summon, nor a fallen Hydra head. `isPlayer` = the unit's side is ours. */
export function useStandingFilter(
  snapshot: BattleSnapshot | null,
): (u: BattleUnit, isPlayer: boolean) => boolean {
  const summoned = useSummonedTypes(boardTypes(snapshot));
  const heads = headsRegrow(snapshot);
  return (u, isPlayer) => !isSpentSummon(u, summoned, heads && !isPlayer);
}
