#!/usr/bin/env node
// WHICH ASCENSION POTIONS, OILS, EXTRACTS AND CHAOS ITEMS A STAGE DROPS and
// which silver, shards and mastery scrolls it gives, how many a win gives on
// average, what its gear sells for and of which ranks and rarities it is, read
// from STATIC DATA by stage id: no fight, no screen open.
//
//   node scripts/dump-stage-potions.mjs            every stage a farm can play
//   node scripts/dump-stage-potions.mjs --print    print, don't write
//
// Writes docs/reference/data/stage-potions.json, which the Farm page reads.
// Every game name comes from shared/game-surface.json (SSOT `stageDrops`).

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bridgeFetch, bridgePort } from "./bridge-port.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SURFACE = JSON.parse(readFileSync(join(ROOT, "shared", "game-surface.json"), "utf8"));
const D = SURFACE.stageDrops;
const DATA = join(ROOT, "docs", "reference", "data");
const OUT = join(DATA, "stage-potions.json");
const BASE = `http://localhost:${bridgePort()}`;

const COUNTED = ["potions", "gearAscension"].flatMap(
  (id) => SURFACE.resourceGroups.find((g) => g.id === id).prefixes,
);
/** The id of a row's drop, where a farm can count it. */
const dropOf = (r) => {
  if (r[D.temporary]) return null;
  const id = r[D.type] === D.resourceType ? r[D.resource] : null;
  if (id && COUNTED.some((p) => id.startsWith(p))) return id;
  return r[D.type] === D.itemType && D.chaosItems.includes(r[D.item]) ? r[D.item] : null;
};

const ITEMS = JSON.parse(readFileSync(join(DATA, "resource-icons.json"), "utf8")).items;
const SILVER = SURFACE.resources.find((r) => r.spendSignal === "silver").name;
/** The silver or the shard kind of a row: shown, no farm counts them as drops. */
const alsoOf = (r) => {
  if (r[D.temporary]) return null;
  if (r[D.type] === D.resourceType) return r[D.resource] === SILVER ? SILVER : null;
  return r[D.type] === D.itemType ? (ITEMS[r[D.item]]?.shard ?? null) : null;
};
const round4 = (v) => Number(v.toFixed(4));
const rounded = (won) => Object.fromEntries(Object.entries(won).map(([k, v]) => [k, round4(v)]));

/** The rows of one of a stage's lists; none for a stage without it. */
const rowsOf = (id, list) => listOf(id, list, "items");
async function listOf(id, list, rows) {
  const path = `${SURFACE.price.stagePath}.${id}.${list}`;
  const j = await (
    await bridgeFetch(`${BASE}/appmodel-inspect?path=${encodeURIComponent(path)}`)
  ).json();
  if (j.error) {
    // No table at all is an answer; anything else is a broken read.
    if (String(j.error).includes("null or missing")) return [];
    throw new Error(`stage ${id}: ${j.error}`);
  }
  const read = j[rows];
  if (read.length !== (j.count ?? read.length))
    throw new Error(`stage ${id}: ${read.length}/${j.count} rows`);
  return read;
}

async function ask(method, ...args) {
  const specs = [`ap:${D.gear.dataPath}`, ...args.map((a) => `i:${a}`)].join(";");
  const q = new URLSearchParams({
    type: SURFACE.statOracle.artifactExtensionsType,
    method,
    args: specs,
  });
  const j = await (await bridgeFetch(`${BASE}/call-static?${q}`)).json();
  if (!j.ok || typeof j.returned !== "number") throw new Error(`${method}: ${JSON.stringify(j)}`);
  return j.returned;
}
const prices = new Map();
/** What the game pays for a piece. */
async function sellPrice({ slot, rank, rarity, set }) {
  const key = [slot, rank, rarity, set].join();
  if (!prices.has(key))
    prices.set(
      key,
      await ask(D.gear.sellMethod, await ask(D.gear.priceMethod, slot, rank, rarity, set), rank),
    );
  return prices.get(key);
}
/** The price is a product of one factor each (SSOT), so its average is the
 *  product of theirs, each taken against this piece. */
const PIECE = { slot: 6, rank: 6, rarity: 1, set: 0 };
/** Also adds the row's `pieces` to `shares`: per part ("rank", "rarity"),
 *  the pieces of each value, by the game's number. */
async function averageSale(id, tables, pieces, shares) {
  const base = await sellPrice(PIECE);
  let silver = base;
  for (const [part, list] of Object.entries(tables)) {
    const odds = await listOf(id, list, "entries");
    if (!odds.length) {
      if (part === "set") continue;
      throw new Error(`stage ${id}: gear without ${list}`);
    }
    const sum = odds.reduce((n, e) => n + e.value, 0);
    let mean = 0;
    for (const e of odds) {
      mean += ((e.value / sum) * (await sellPrice({ ...PIECE, [part]: e.key }))) / base;
      if (part in shares)
        shares[part][e.key] = (shares[part][e.key] ?? 0) + (pieces * e.value) / sum;
    }
    silver *= mean;
  }
  return silver;
}

const { regions } = JSON.parse(readFileSync(join(DATA, "stages.json"), "utf8"));
const { areas, exceptRegions } = SURFACE.areas.lifetimeResults;
// Not the regions that come and go: the Event Dungeon's gear differs per event.
const ids = regions
  .filter((r) => areas.includes(r.area) && !exceptRegions.includes(r.key))
  .flatMap((r) => Object.values(r.difficulties).flatMap((d) => d.ids));
const stages = {};
const also = {};
const gear = {};
const gearDrops = {};
const scrolls = {};
for (const id of ids) {
  const won = {};
  const more = {};
  const add = (r, chance) => {
    const n = (chance * (r[D.min] + r[D.max])) / 2;
    const drop = dropOf(r);
    if (drop) won[drop] = (won[drop] ?? 0) + n;
    const other = alsoOf(r);
    if (other) more[other] = (more[other] ?? 0) + n;
  };
  const table = await rowsOf(id, D.list);
  // One row is drawn, its weight out of what the rows add up to.
  const sum = table.reduce((n, r) => n + (r[D.temporary] ? 0 : r[D.weight]), 0);
  let sold = 0;
  let pieces = 0;
  const shares = { rank: {}, rarity: {} };
  for (const r of table) {
    if (r[D.temporary]) continue;
    const chance = r[D.weight] / sum;
    add(r, chance);
    const tables = D.gear.kinds[r[D.type]];
    if (!tables) continue;
    const n = (chance * (r[D.min] + r[D.max])) / 2;
    pieces += n;
    sold += n * (await averageSale(id, tables, n, shares));
  }
  if (sold) gear[id] = Math.round(sold);
  const share = (by) =>
    rounded(Object.fromEntries(Object.entries(by).map(([k, v]) => [k, v / pieces])));
  if (pieces)
    gearDrops[id] = {
      pieces: round4(pieces),
      rank: share(shares.rank),
      rarity: share(shares.rarity),
    };
  // Here each row stands alone, its weight the chance.
  for (const r of await rowsOf(id, D.everyWin)) add(r, r[D.weight]);
  if (Object.keys(won).length) stages[id] = rounded(won);
  if (Object.keys(more).length) also[id] = rounded(more);
  const kinds = (await rowsOf(id, D.scrolls)).filter((r) => r[D.max] > 0);
  if (kinds.length)
    scrolls[id] = Object.fromEntries(kinds.map((r) => [r[D.type], (r[D.min] + r[D.max]) / 2]));
}
const doc = {
  _comment:
    "WRITTEN by scripts/dump-stage-potions.mjs from the running game (SSOT stageDrops) — do not edit. Stage id -> the ascension potions, oils, extracts and chaos items it can drop (the game's ids) and how many one win gives on average, by the game's own drop weights. A stage not listed drops none; the Event Dungeon is left out, its drops differ per event. `also`: the same for silver and the shard kinds, which no farm counts as drops. `gear`: the silver one win's gear sells for on average. `gearDrops`: the pieces of gear one win drops on average (artifacts and accessories together), and the share of them at each rank and each rarity, by the game's number (SSOT artifacts.ranks, artifacts.rarities); the Farm counts event points for drops and upgrades from them. `scrolls`: the same for the mastery scrolls, by the game's kind; one win gives one kind, the champion's next. Read by the Farm page.",
  stages,
  also,
  gear,
  gearDrops,
  scrolls,
};
if (process.argv.includes("--print")) console.log(JSON.stringify(doc, null, 1));
else writeFileSync(OUT, `${JSON.stringify(doc, null, 1)}\n`);
console.log(
  `stage-potions: ${Object.keys(stages).length} of ${ids.length} stages drop what a farm counts, ${Object.keys(scrolls).length} give scrolls`,
);
