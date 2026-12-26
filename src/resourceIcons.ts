// The game's own pictures, names and order for every resource id and shard
// kind, dumped by scripts/dump-resource-icons.mjs. The ONE typing of that
// file: the Home board and the agent's resource read both take it from here.
import resourceIcons from "../docs/reference/data/resource-icons.json";
import { fillId, gameText, layGameNames, onGameNames } from "./gameNames";
import gameSurface from "./gameSurface";

/** Which one of several resources that share a name this is. */
export type ResourceVariant = { faction?: string; difficulty?: "normal" | "hard"; rarity?: string };

/** Resource id → the picture the game draws it with, its own name for it,
 *  the game's order and — where several share that name — which one it is. */
export const RESOURCE_ICONS = resourceIcons.resources as Record<
  string,
  {
    order: number;
    icon: string | null;
    name: string | null;
    /** The l10n key `name` is: the game's name in the client's language. */
    nameKey?: string | null;
    variant?: ResourceVariant;
  }
>;

// A resource is named in the game client's language, like every game name
// (docs/ssot.md, "Game names"); the dump's English is the fallback.
onGameNames(() => {
  for (const r of Object.values(RESOURCE_ICONS)) layGameNames(r, { name: gameText(r.nameKey) });
});

/** Shard kind (or summon item) → its picture and the icon family it ships
 *  in, the game's name for it, and the game's order. */
export const SHARDS = resourceIcons.shards as Record<
  string,
  { order: number; art: string; icon: string; name: string | null }
>;

/** The picture to draw a resource id with (`GameIcon kind="resource"`): the
 *  game's own where the dump knows it, else the id itself, which GameIcon
 *  folds onto the nearest sprite. */
export const resourceArt = (id: string): string => RESOURCE_ICONS[id]?.icon ?? id;

/** Sprite → the resource ids the game draws with it, built once (the
 *  pictures never change; the names do, so callers read those at use). */
const idsBySprite = (() => {
  const out = new Map<string, string[]>();
  for (const [id, r] of Object.entries(RESOURCE_ICONS)) {
    if (r.icon) out.set(r.icon, [...(out.get(r.icon) ?? []), id]);
  }
  return out;
})();

/** THE rule for which resources a sprite stands for: the id itself where it
 *  is one, else every id the game draws with that sprite (`FractionWarKey`
 *  → the sixteen crypt keys). Empty when the dump knows neither. */
export const resourcesOfSprite = (sprite: string): readonly string[] =>
  RESOURCE_ICONS[sprite] ? [sprite] : (idsBySprite.get(sprite) ?? []);

/** Black-market item name → the game's number for it, its picture and name. */
export const ITEMS = resourceIcons.items as Record<
  string,
  { order: number; icon: string | null; path: string | null; name: string | null; shard?: string }
>;

// A shard kind is named by its kind's number, a black-market item (Prism
// Crystals among them) by its item number — the keys `summon_name_keys` in
// game_names.rs reads.
const SHARD_KEYS = gameSurface.shards;
const itemText = (id: string): string | null => {
  const n = ITEMS[id]?.order;
  const text = n == null ? null : gameText(fillId(SHARD_KEYS.itemNameKey, n));
  // Only the raw l10n template, the item's id spelled out ("Random chest_
  // silver2"): a numbered chest is named by its tier instead (SSOT
  // `shards._chestComment`), which the built name already is.
  return text?.replace(/\s/g, "").toLowerCase() === id.toLowerCase() ? null : text;
};
onGameNames(() => {
  for (const [id, item] of Object.entries(ITEMS)) layGameNames(item, { name: itemText(id) });
  for (const [id, s] of Object.entries(SHARDS)) {
    const name = s.art === "item" ? itemText(id) : gameText(fillId(SHARD_KEYS.nameKey, s.order));
    layGameNames(s, { name });
  }
});

/** The game's own name for an item, a shard kind or a resource, by its id;
 *  the id itself where the dump has none. */
export const gameNameOf = (id: string): string =>
  ITEMS[id]?.name ?? SHARDS[id]?.name ?? RESOURCE_ICONS[id]?.name ?? id;

const byOrder = <T extends { order: number }>(table: Record<string, T>) =>
  new Map(Object.values(table).map((x) => [x.order, x]));
const itemByNumber = byOrder(ITEMS);
const resourceByNumber = byOrder(RESOURCE_ICONS);

/** What to draw an event reward with: the icon kind and sprite for
 *  `GameIcon`, and the game's name for the hover. A number the dump does
 *  not know draws the placeholder under no name. */
export function rewardArt(reward: { kind: "item" | "resource"; id: number }): {
  kind: "item" | "resource" | "shard";
  icon: string;
  name: string | null;
} {
  if (reward.kind === "item") {
    const hit = itemByNumber.get(reward.id);
    // A shard held as an item has no item picture: it wears the shard's.
    const shard = hit?.shard ? SHARDS[hit.shard] : undefined;
    if (shard) return { kind: "shard", icon: shard.icon, name: hit!.name };
    return { kind: "item", icon: hit?.icon ?? String(reward.id), name: hit?.name ?? null };
  }
  const hit = resourceByNumber.get(reward.id);
  return { kind: "resource", icon: hit?.icon ?? String(reward.id), name: hit?.name ?? null };
}
