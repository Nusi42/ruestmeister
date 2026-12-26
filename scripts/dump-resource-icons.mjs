#!/usr/bin/env node
// Resource-icon dump — READ-ONLY, rerunnable (part of `npm run game:refresh`).
//
//   node scripts/dump-resource-icons.mjs [--port N]
//
// Asks the game, for EVERY resource id it knows, which picture it draws and
// what it calls it — its own ResourceTypeIdExtensions.IconUrl / Name, through
// the bridge's read-only /call-static — and writes
// docs/reference/data/resource-icons.json, which the Home board reads. Never
// a name rule: 60 of the 185 ids draw a picture not named like the id (all 16
// faction keys share one), which is the table this captures. Every type,
// method and prefix comes from the SSOT (`resourceIds`,
// `staticData.localization`); nothing game-specific is spelled here.

import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bridgeGet as get, bridgePort, requireEnglishClient } from "./bridge-port.mjs";
import { packArtDir } from "./lib/local-pack.mjs";
import { pngToWebp } from "./webp.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const surface = JSON.parse(readFileSync(join(root, "shared", "game-surface.json"), "utf8"));
const R = surface.resourceIds;
const SH = surface.shards;
const L10N = surface.staticData.localization.keyScheme;
const OUT = join(root, "docs", "reference", "data", "resource-icons.json");
/** Where item pictures ship (sync-bundle-icons.mjs fills it from the bundles). */
const ITEM_ART = join(packArtDir(), "items");
const BASE = `http://localhost:${bridgePort()}`;
// The corpora hold English names: never write another language into them.
await requireEnglishClient(BASE);
/** The game's localized faction names, by faction key (the hero dump's). */
const FACTIONS = JSON.parse(
  readFileSync(join(root, "docs", "reference", "data", "hero-affinities.json"), "utf8"),
).factions;

/** Which one of several resources that share a name this id is — its
 *  faction, difficulty or rarity (SSOT resourceIds._variantComment). Null
 *  when the id carries none of them. */
function variantOf(id) {
  if (id.startsWith(R.factionKeyPrefix)) {
    const name = FACTIONS[id.slice(R.factionKeyPrefix.length)];
    return name ? { faction: name } : null;
  }
  const difficulty = id.split("_").find((seg) => R.difficultyTokens.includes(seg));
  if (difficulty) return { difficulty: difficulty.toLowerCase() };
  const token = Object.keys(R.rarityByToken)
    .sort((a, b) => b.length - a.length)
    .find((t) => id.endsWith(t));
  return token ? { rarity: R.rarityByToken[token] } : null;
}

/** The game's own name, or null where it hands back an untranslated key. */
const gameName = (label) => (label && !label.startsWith(L10N) ? label : null);

/** The localized text of an l10n key, as the game's own name (or null). */
const localized = async (key) =>
  gameName((await get("/localize-debug", { key }).catch(() => null))?.results?.Client);

/** The helper's answer for one id, or null when it has none. */
async function ask(method, value, type = R.helperType) {
  const r = await get("/call-static", { type, method, arg: value });
  if (!r.ok) throw new Error(`${method}(${value}): ${r.error ?? "failed"}`);
  return typeof r.returned === "string" && r.returned ? r.returned : null;
}

/** The l10n key the game names a resource by (SSOT resourceIds.nameKeysMember),
 *  or null when the id has none. */
async function keyOf(value) {
  const r = await get("/type-call", {
    type: R.helperType,
    path: R.nameKeysMember,
    method: "get_Item",
    arg: value,
  }).catch(() => null);
  return typeof r?.returned === "string" && r.returned.startsWith(L10N) ? r.returned : null;
}

async function main() {
  const probe = await get("/probe-type", { name: R.enumType }).catch(() => null);
  if (!probe?.enum || !Array.isArray(probe.values)) {
    console.error(`bridge unreachable on ${BASE}, or ${R.enumType} is not an enum there`);
    process.exitCode = 1;
    return;
  }
  const resources = {};
  for (const { name, value } of probe.values) {
    const [url, label, nameKey] = await Promise.all([
      ask(R.iconMethod, value),
      ask(R.nameMethod, value),
      keyOf(value),
    ]);
    resources[name] = {
      // The game's own number for the id — its order runs every tier family
      // Rare < Epic < Legendary < Mythical and Normal < Hard, so the board
      // sorts by it instead of spelling a rarity rule of its own.
      order: value,
      // The sprite's own name: the last segment of its asset path.
      icon: url ? url.slice(url.lastIndexOf("/") + 1) : null,
      // The game's own name, in the account's language.
      name: gameName(label),
      // The l10n key behind that name: the app reads it in the client's
      // language (game_names.rs) and shows it over the English above.
      nameKey,
    };
  }
  // Only a SHARED name needs telling apart; everywhere else the name says it.
  const uses = new Map();
  for (const r of Object.values(resources))
    if (r.name) uses.set(r.name, (uses.get(r.name) ?? 0) + 1);
  for (const [id, r] of Object.entries(resources)) {
    const variant = r.name && uses.get(r.name) > 1 ? variantOf(id) : null;
    if (variant) r.variant = variant;
  }
  // Summoning shards are not resources: their own kind enum, their picture
  // and name keyed by the kind's NUMBER (SSOT shards).
  const shardProbe = await get("/probe-type", { name: SH.enumType });
  const shards = {};
  for (const { name, value } of shardProbe.values ?? []) {
    shards[name] = {
      order: value,
      art: "shard",
      icon: SH.iconFormat.replace("{id}", String(value)),
      name: await localized(SH.nameKey.replace("{id}", String(value))),
    };
  }
  // The summon currencies held as black-market ITEMS (Prism Crystals): after
  // the shard kinds, their picture the item's own (UI/Icons/Bmi/<id>).
  const itemProbe = await get("/probe-type", { name: SH.itemEnumType });
  const itemNumber = new Map((itemProbe.values ?? []).map((v) => [v.name, v.value]));
  for (const [i, id] of SH.summonItems.entries()) {
    const value = itemNumber.get(id);
    shards[id] = {
      order: 1000 + i,
      art: "item",
      icon: id,
      name: value == null ? null : await localized(SH.itemNameKey.replace("{id}", String(value))),
    };
  }
  // Every black-market item by its NAME, with the game's number for it: an
  // event's milestone names its item prizes by number, and the shipped
  // picture (the local pack's art/items/<name>.webp, UI/Icons/Bmi/<name>) by name.
  const items = {};
  for (const { name, value } of itemProbe.values ?? []) {
    const url = await ask(SH.itemIconMethod, value, SH.itemHelperType).catch(() => null);
    items[name] = {
      order: value,
      // The sprite's own name, the game's answer: many items share one.
      icon: url ? url.slice(url.lastIndexOf("/") + 1) : null,
      // Its whole asset path: sync-bundle-icons.mjs takes the picture from
      // there, which is not always the item folder (an event's points).
      path: url || null,
      name: await localized(SH.itemNameKey.replace("{id}", String(value))),
    };
  }
  // A numbered random chest names a sprite nobody carries: the game draws it
  // by its tier, through its chest helper (SSOT shards._chestComment).
  const chestProbe = await get("/probe-type", { name: SH.chestTypeEnum });
  const chestNumber = new Map((chestProbe.values ?? []).map((v) => [v.name, v.value]));
  const BREW = surface.leveling.brewUp;
  for (const [name, item] of Object.entries(items)) {
    if (!item.icon || existsSync(join(ITEM_ART, `${item.icon}.webp`))) continue;
    const data = await get("/appmodel-inspect", {
      path: `${BREW.itemDataPath}.${name}.${SH.chestDataField}`,
    }).catch(() => null);
    const tier = data?.members?.find((m) => m.name === SH.chestTypeField)?.value;
    const value = chestNumber.get(tier);
    if (value == null) continue;
    const url = await ask(SH.chestIconMethod, value, SH.chestHelperType).catch(() => null);
    if (!url) continue;
    item.icon = url.slice(url.lastIndexOf("/") + 1);
    item.path = url;
    item.name = gameName(
      await ask(SH.chestNameMethod, value, SH.chestHelperType).catch(() => null),
    );
  }
  // An item picture the bundles on disk do not hold (a chicken, a glyph, Chaos
  // Ore — they ride in atlases) is taken from the running game where it has
  // the sprite loaded (/icon-by-name, read-only) and shipped beside them.
  let harvested = 0;
  for (const icon of new Set(Object.values(items).map((x) => x.icon))) {
    if (!icon || existsSync(join(ITEM_ART, `${icon}.webp`))) continue;
    const r = await get("/icon-by-name", { name: icon }).catch(() => null);
    if (!r?.png) continue;
    const png = join(tmpdir(), `ruestmeister-item-${icon}.png`);
    writeFileSync(png, Buffer.from(r.png, "base64"));
    pngToWebp(png, join(ITEM_ART, `${icon}.webp`), { deleteSource: true });
    rmSync(png, { force: true });
    harvested++;
  }
  // A shard held as an item draws no item picture anywhere on disk; it is
  // the shard the game gives the same name, so it wears that shard's.
  for (const item of Object.values(items)) {
    if (!item.name || (item.icon && existsSync(join(ITEM_ART, `${item.icon}.webp`)))) continue;
    const shard = Object.entries(shards).find(([, s]) => s.art === "shard" && s.name === item.name);
    if (shard) item.shard = shard[0];
  }
  const doc = {
    _comment:
      "WRITTEN by scripts/dump-resource-icons.mjs from the running game (SSOT resourceIds) — do not edit. Resource id (ResourceTypeId member) -> the sprite the game draws it with (src/assets/resources/<icon>.webp) and the game's own name for it in the account's language (null where the game has none) and `nameKey`, the l10n key that name is (the game's names in another client language are read by it: docs/ssot.md, \"Game names\"); `order` is the game's own number for the id (the board sorts by it); `variant` (faction / difficulty / rarity) tells apart the resources that share one name. `shards` holds the summoning shards the same way, keyed by the game's shard kind (not a resource — SSOT shards), then the summon currencies held as black-market items (Prism Crystals, by item id); `art` names the icon family its picture ships in. `items` holds every black-market item (BlackMarketItemId member -> its number as `order`, the sprite the game draws it with as `icon` (src/assets/items/<icon>.webp; many items share one), its asset `path` (where scripts/sync-bundle-icons.mjs takes it from), the game's own name, and `shard`: the shard kind whose picture an item with no picture of its own wears, matched by the game's name). Read by the Home board and the Farm page's milestone tiles.",
    resources,
    shards,
    items,
  };
  writeFileSync(OUT, JSON.stringify(doc, null, 1) + "\n");
  const named = Object.values(resources).filter((r) => r.name).length;
  console.log(
    `resource-icons: ${probe.values.length} ids (${named} named), ${Object.keys(shards).length} shard kinds, ${Object.keys(items).length} items (${harvested} item pictures taken from the game) -> ${OUT}`,
  );
}

await main();
