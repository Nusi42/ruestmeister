// A champion's affinity, and which of two is ahead. Both are fixed facts of
// the champion type, so nothing has to ask the game or a damage estimate for
// them. The table comes from the backend's hero corpus, champions learned
// since this build included (`loadLearnedGameData`, before the first render).
import gameSurface from "./gameSurface";
import { baseTypeId } from "./heroKind";

/** Attacker element → the element it beats. Whoever is absent (Void) beats
 *  nobody and is beaten by nobody. */
const BEATS: Readonly<Record<string, string>> = gameSurface.battle.formula.affinity.strongAgainst;

let table: Readonly<Record<string, string>> = {};

export function setAffinities(byTypeId: Readonly<Record<string, string>>): void {
  table = byTypeId;
}

/** The element of a champion type, by any of its ascension variants' ids. */
export function affinityOf(typeId: number): string | null {
  return table[typeId] ?? table[baseTypeId(typeId)] ?? null;
}

/** 1 when `attacker` is ahead of `target`, -1 when behind, 0 when even; null
 *  when either's affinity is not known. */
export function affinityEdge(attacker: number, target: number): number | null {
  const a = affinityOf(attacker);
  const t = affinityOf(target);
  if (a == null || t == null) return null;
  if (BEATS[a] === t) return 1;
  return BEATS[t] === a ? -1 : 0;
}
