// The orders the game sorts champions by, and a champion's KIND from her type
// id. An alt form (an ascension variant, Nightmare, awakened, …) carries its
// own type id, while the hero corpus, the shipped art and the kits mostly know
// only the base form's — so every lookup by type id tries hers, then her base
// form's. Spelled once, here.

import gameSurface from "./gameSurface";

/** How far two champions' type ids lie apart; an ascension takes the ids between. */
export const HERO_DIV = gameSurface.battle.skillKit.heroIdDivisor;

/** The game's rarities, commonest first: champions, relics and gemstones alike. */
export const RARITY_ORDER: readonly string[] = gameSurface.staticData.heroType.rarityOrder;
/** The rarest: a Mythical champion has a second form. */
export const TOP_RARITY = RARITY_ORDER[RARITY_ORDER.length - 1]!;
/** The affinities in the order the game's roster sorts them. */
export const AFFINITY_ROSTER_ORDER: readonly string[] =
  gameSurface.staticData.heroType.affinityRosterOrder;

/** The type id of her base form (ascension 0). */
export function baseTypeId(typeId: number): number {
  return Math.floor(typeId / HERO_DIV) * HERO_DIV;
}

/** Her ascension, as the type id spells it. */
export function ascensionOf(typeId: number): number {
  return typeId - baseTypeId(typeId);
}

/**
 * Whether a champion answers a search box — THE match every champion search
 * runs. `needle` is the box's text, trimmed and folded
 * (`useFold`), as are the names compared with it. A whole number is an id:
 * her roster id, her battle unit id, or her type id with or without its
 * ascension (10846 or 10840), each matched whole — "10" is no part of 10846.
 * Anything else is found in any of her names, short or full. An empty needle
 * matches everyone.
 */
export function champHit(
  needle: string,
  fold: (text: string) => string,
  c: {
    names: readonly (string | null | undefined)[];
    typeId?: number | null;
    ids?: readonly (number | null | undefined)[];
  },
): boolean {
  if (needle === "") return true;
  if (/^\d+$/.test(needle)) {
    const n = Number(needle);
    if (c.ids?.includes(n)) return true;
    if (c.typeId != null && (c.typeId === n || baseTypeId(c.typeId) === n)) return true;
  }
  return c.names.some((name) => name != null && fold(name).includes(needle));
}

/** The row for her kind in a table keyed by type id: her own, else her base
 *  form's. */
export function rowOfKind<T>(
  byType: ReadonlyMap<number, T> | null | undefined,
  typeId: number,
): T | undefined {
  return byType?.get(typeId) ?? byType?.get(baseTypeId(typeId));
}
