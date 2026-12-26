// The account's relics and gems — what the Relics page and its agent tools
// share: the gem kinds and the price tables out of the relic corpus
// (docs/reference/data/relics.json `stones`, `rules`), and the arithmetic a
// level up or rank up is planned with. The relic identities, stat ladders
// and skill bands stay where the optimizer already keeps them (model.ts).
// The game's rules behind every number: docs/reference/data/relic-upgrade.md.
import relicsCorpus from "../docs/reference/data/relics.json";
import gameSurface from "./gameSurface";
import { RARITY_ORDER } from "./heroKind";
import type { I18nKey, TranslateFn } from "./i18n";
import { RELIC_RULES, relicRankName, RELICS, relicInfo } from "./optimizer/model";

/** One gem kind. */
export type StoneInfo = {
  id: number;
  /** Empty when the game has no name for it — the UI words that. */
  name: string;
  description: string | null;
  rarity: string | null;
  /** A gem fits only a gem slot of its own shape. */
  shape: string | null;
  superGroup: string | null;
};

type RawStone = Partial<StoneInfo> & { id: number; skillIds?: number[] };
type ResourceAmounts = Record<string, number>;
type RawPrices = {
  levelPrices?: Record<string, ResourceAmounts>;
  sellPrices?: Record<string, ResourceAmounts>;
  deactivationPrices?: Record<string, ResourceAmounts>;
  stoneSellPrices?: Record<string, ResourceAmounts>;
  stoneDeactivationPrices?: Record<string, ResourceAmounts>;
  rankUpItemByRank?: Record<string, string>;
  maxStorageRelics?: number | null;
  maxStorageStones?: number | null;
};

/** A group or shape as the game names it; the list is in the game's order. */
export type GameNamed = { key: string; name: string };

const corpus = relicsCorpus as {
  stones?: RawStone[];
  rules?: RawPrices;
  superGroups?: GameNamed[];
  groups?: GameNamed[];
  stoneGroups?: GameNamed[];
  stoneShapes?: GameNamed[];
};

/** The relic groups (the game's super groups) in the order the game lists them. */
export const RELIC_GROUPS: GameNamed[] = corpus.superGroups ?? [];
/** The event groups inside a relic group, in the game's order. */
export const RELIC_SUBGROUPS: GameNamed[] = corpus.groups ?? [];
export const STONE_GROUPS: GameNamed[] = corpus.stoneGroups ?? [];
export const STONE_SHAPES: GameNamed[] = corpus.stoneShapes ?? [];

/** A rarity's name in the app's language (the client's own word when the
 *  game is connected); an unknown one as it came. */
export const rarityName = (t: TranslateFn, rarity: string): string =>
  RARITY_ORDER.includes(rarity) ? t(`rarity.${rarity.toLowerCase()}` as I18nKey) : rarity;

/** The game's name for `key` in `list`; the key itself when the corpus has
 *  none (a group a game update added). */
export const listName = (list: readonly GameNamed[], key: string): string =>
  list.find((g) => g.key === key)?.name ?? key;

/** `key`'s place in the game's order; unknown keys sort last. */
export const gameOrder = (list: readonly GameNamed[], key: string): number => {
  const i = list.findIndex((g) => g.key === key);
  return i < 0 ? list.length : i;
};

/** A relic's group (the game's super group); "" when the corpus has none. */
export const relicGroupOf = (typeId: number): string => relicInfo(typeId)?.superGroup ?? "";

/** Sorts relic group keys in the game's order, unknown ones last. */
export const byRelicGroup = (a: string, b: string): number =>
  gameOrder(RELIC_GROUPS, a) - gameOrder(RELIC_GROUPS, b);

export const STONES: StoneInfo[] = (corpus.stones ?? []).map((s) => ({
  id: s.id,
  name: s.name ?? "",
  description: s.description ?? null,
  rarity: s.rarity ?? null,
  shape: s.shape ?? null,
  superGroup: s.superGroup ?? null,
}));
/** The rarities relics and gemstones come in, commonest first — the ones
 *  their corpus holds, so a filter offers no rarity none can have. */
export const RELIC_RARITIES: readonly string[] = RARITY_ORDER.filter((n) =>
  RELICS.some((r) => r.rarity === n),
);
export const STONE_RARITIES: readonly string[] = RARITY_ORDER.filter((n) =>
  STONES.some((s) => s.rarity === n),
);

export const STONE_BY_ID = new Map(STONES.map((s) => [s.id, s]));

/** A gemstone's battle skill id → the gemstone. The game gives these skills
 *  no player's name ("Stone Skill Rare 4000010" at best). */
export const STONE_BY_SKILL: ReadonlyMap<number, StoneInfo> = new Map(
  (corpus.stones ?? []).flatMap((s) =>
    (s.skillIds ?? []).map((id) => [id, STONE_BY_ID.get(s.id)!] as const),
  ),
);

const RAW = corpus.rules ?? {};

/** The one amount a price table entry holds (every relic price is in a
 *  single resource: Starstones). */
const amount = (r: ResourceAmounts | undefined): number =>
  r == null ? 0 : (Object.values(r).find((v) => typeof v === "number") ?? 0);

/** The resource id the level ladder prices in (Starstones) — read off the
 *  ladder itself, as the backend's `relics::rules` does. */
export const STARSTONE = Object.keys(Object.values(RAW.levelPrices ?? {})[0] ?? {})[0] ?? "";

/** The Starstones it costs to REACH each level. */
const LEVEL_PRICE = new Map(
  Object.entries(RAW.levelPrices ?? {}).map(([level, cost]) => [Number(level), amount(cost)]),
);

export const RELIC_STORAGE = {
  relics: RAW.maxStorageRelics ?? 0,
  stones: RAW.maxStorageStones ?? 0,
};

/** "Rank4" → 4 (the game names ranks by this prefix). */
export function rankNumber(name: string): number {
  const prefix = gameSurface.battle.setup.build.relicRankPrefix;
  return name.startsWith(prefix) ? Number(name.slice(prefix.length)) || 0 : 0;
}

/** Basalt's item name → its rank, rank 1 first: what the game's own rank-up
 *  table takes, as the backend's `relics::rules` reads it. */
export const BASALT_RANK: ReadonlyMap<string, number> = new Map(
  Object.entries(RAW.rankUpItemByRank ?? {})
    .map(([rank, item]): [string, number] => [item, rankNumber(rank)])
    .sort((a, b) => a[1] - b[1]),
);

/** The highest level a relic of `rank` reaches. */
export function topLevel(rank: number): number {
  return RELIC_RULES.maxLevelByRank[relicRankName(rank)] ?? 0;
}

/** The highest rank a relic reaches. */
export const RELIC_TOP_RANK = Math.max(
  0,
  ...Object.keys(RELIC_RULES.maxLevelByRank).map(rankNumber),
);

/** Starstones from level `from` up to `to`. */
export function levelCost(from: number, to: number): number {
  let sum = 0;
  for (let l = from + 1; l <= to; l++) sum += LEVEL_PRICE.get(l) ?? 0;
  return sum;
}

/** What a relic of `typeId` sells for, by its rarity. */
export function relicSellPrice(typeId: number): number {
  const rarity = relicInfo(typeId)?.rarity;
  return rarity == null ? 0 : amount(RAW.sellPrices?.[rarity]);
}

/** What taking a relic of `typeId` off its champion costs. */
export function relicUnequipPrice(typeId: number): number {
  const rarity = relicInfo(typeId)?.rarity;
  return rarity == null ? 0 : amount(RAW.deactivationPrices?.[rarity]);
}

/** What a gem of `typeId` sells for, and what taking it out of a relic costs. */
export function stonePrices(typeId: number): { sell: number; takeOut: number } {
  const rarity = STONE_BY_ID.get(typeId)?.rarity;
  if (rarity == null) return { sell: 0, takeOut: 0 };
  return {
    sell: amount(RAW.stoneSellPrices?.[rarity]),
    takeOut: amount(RAW.stoneDeactivationPrices?.[rarity]),
  };
}
