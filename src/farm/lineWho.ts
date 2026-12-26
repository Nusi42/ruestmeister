/**
 * The champions of one "What happened" line, drawn and named from what the
 * line kept (`FarmLine.who`) where the account no longer has them. Pure, so
 * a unit test holds it (`lineWho.test.ts`).
 */
import type { RosterChamp } from "../api";
import { baseTypeId } from "../heroKind";
import type { TranslateFn } from "../i18n";
import { champDisplayName, champRowOf, stageEnemyRow, type UiChampion } from "../optimizer/model";
import type { HeroOf } from "../teamFight";
import type { ChampThen, FarmLine, HeroId } from "./model";

/** A champion as the run had her, as a roster row: her kind, rank and level
 *  are known, the rest is plain (`stageEnemyRow`). Her kind unknown to the
 *  game's list, she has no name: the line says one in words. */
export function thenRow(c: ChampThen, heroOf: HeroOf): RosterChamp {
  const hero = heroOf(c.typeId) ?? heroOf(baseTypeId(c.typeId));
  return {
    ...stageEnemyRow({ heroTypeId: c.typeId, level: c.level, grade: c.grade }, hero),
    id: c.id,
    name: hero?.name ?? null,
  };
}

/** A champion as a line keeps her (`ChampThen`). */
export const thenOf = (c: Pick<UiChampion, "id" | "typeId" | "grade" | "level">): ChampThen => ({
  id: c.id,
  typeId: c.typeId,
  grade: c.grade,
  level: c.level,
});

/** The champions a line is about, in the order it names them. */
export const lineIds = (l: Pick<FarmLine, "out" | "in" | "hero">): HeroId[] => [
  ...(l.out ?? []),
  ...(l.in ?? []),
  ...(l.hero == null ? [] : [l.hero]),
];

/** Faces for champion ids, each at `grade` where one is given: the account's
 *  own where she is still here, else her as `kept` has her, else null (a
 *  ghost). Without `grade`: `kept`'s rank, else her rank now. The used-up
 *  rows and the log read alike by this one function. */
export function facesAt(
  ids: readonly HeroId[],
  champById: ReadonlyMap<number, UiChampion>,
  heroOf: HeroOf,
  grade?: number,
  kept?: ReadonlyMap<HeroId, ChampThen>,
): (RosterChamp | null)[] {
  return ids.map((id) => {
    const then = kept?.get(id);
    const row = champRowOf(id, champById, heroOf) ?? (then ? thenRow(then, heroOf) : null);
    return row && { ...row, grade: grade ?? then?.grade ?? row.grade };
  });
}

/** The faces of a line, one per champion it names. Each wears the rank of
 *  that line (a rank-up's new rank), else the rank she had then. */
export function lineFaces(
  l: FarmLine,
  champById: ReadonlyMap<number, UiChampion>,
  heroOf: HeroOf,
): RosterChamp[] {
  const atRank = l.k === "rankedUp" || l.k === "rankUpWaiting" ? l.grade : undefined;
  const kept = new Map((l.who ?? []).map((c) => [c.id, c]));
  return facesAt(lineIds(l), champById, heroOf, atRank, kept).flatMap((f) => f ?? []);
}

/** Her name for the line's words: today's where she is here, else the one of
 *  her kind the line kept. A kind the game's list lacks is said in words. */
export function lineName(
  id: HeroId,
  l: FarmLine,
  champById: ReadonlyMap<number, UiChampion>,
  heroOf: HeroOf,
  t: TranslateFn,
): string {
  const here = champById.get(id);
  if (here) return champDisplayName(here, heroOf, t);
  const kept = l.who?.find((c) => c.id === id);
  return (kept && thenRow(kept, heroOf).name) || champDisplayName(undefined, heroOf, t);
}
