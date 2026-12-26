// Fills GAPS in the shipped champion portraits from SellfileCreator's asset
// pack, into the local pack's art/champs/<baseHeroId>.webp
//
//   node scripts/sync-champ-icons.mjs [path-to-sfc-asset-pack]
//   node scripts/sync-champ-icons.mjs --to-sfc [path-to-sfc-asset-pack]
//
// `--to-sfc` runs the same gap fill the other way: a portrait we have that the
// pack lacks (a champion released since the pack was extracted) is copied into
// the pack's ico/champs, so SellfileCreator's next build shows it. The pack's
// own files are never replaced. The pack is outside every repository, so this
// changes no tracked file.
//
// WHY A SECOND SOURCE. `dump-heroes.mjs --icons` pulls portraits from the
// running client, which can only serve art it has already LOADED — avatar
// bundles mount per champion as the game draws them, so a champion the account
// does not own, or the player has never scrolled past, is simply unfetchable
// (Ronda, the 9xx campaign-boss twins). SFC's asset pack already carries the
// whole set, extracted the same way but keyed by the id the ART uses, which is
// not always the hero id — which is exactly why those champions looked
// "missing" rather than "named differently".
//
// GAP FILL ONLY, and deliberately so: whatever the live pull got is the
// client's own current art and stays untouched. This adds the files that pull
// cannot reach, so a rerun after a game update still prefers freshly pulled
// art and this only ever backfills.
//
// Same source and the same copy-never-redeclare rule as `sync-bundle-icons.mjs`.

import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { dataDir, readJson, requireArtDir, surface } from "./lib/sync-icons.mjs";
import { packArtDir } from "./lib/local-pack.mjs";
import { sfcAssetPack } from "./sfc-checkout.mjs";

const toSfc = process.argv[2] === "--to-sfc";
const pack = sfcAssetPack(process.argv[toSfc ? 3 : 2]);
const icoDir = pack && join(pack, "ico", "champs");
const outDir = join(packArtDir(), "champs");

requireArtDir("sync-champ-icons", "champion", icoDir);

// The other way needs no corpus: same key on both sides (base hero id).
if (toSfc) {
  // A missing name is a missing champion.
  const inPack = new Set(readdirSync(icoDir));
  const missing = readdirSync(outDir).filter((f) => /^\d+\.webp$/.test(f) && !inPack.has(f));
  for (const f of missing) copyFileSync(join(outDir, f), join(icoDir, f));
  console.log(
    `champions: ${missing.length} added to the SFC pack, ${inPack.size} already there -> ${icoDir}`,
  );
  process.exit(0);
}

/** How many un-covered champions the closing report names before it counts the
 *  rest — enough to act on, short enough to stay one line. */
const REPORT_LIMIT = 12;

const divisor = surface.battle.skillKit.heroIdDivisor;

// The corpus decides WHICH ids are champions — the art folder alone would also
// hand us bosses and retired rows. Variants share the variant-0 art, so one
// file per base id serves all of them (SSOT icons comment).
const heroes = readJson(join(dataDir, "hero-affinities.json")).heroes ?? [];
const baseIds = [
  ...new Set(
    heroes.filter((h) => h.faction && h.faction !== "Unknown").map((h) => h.id - (h.id % divisor)),
  ),
].sort((a, b) => a - b);
const nameOf = new Map();
for (const h of heroes) {
  const b = h.id - (h.id % divisor);
  if (!nameOf.has(b)) nameOf.set(b, h.name);
}

const available = new Set(
  readdirSync(icoDir)
    .filter((f) => /^\d+\.webp$/.test(f))
    .map((f) => Number(f.replace(".webp", ""))),
);

mkdirSync(outDir, { recursive: true });
// A portrait already present is covered. Both sources write .webp now, so the
// two formats here are only a safety net for a stray legacy .png — one would
// still count as coverage rather than being silently overwritten.
const present = new Set(
  readdirSync(outDir)
    .filter((f) => /^\d+\.(png|webp)$/.test(f))
    .map((f) => Number(f.replace(/\.(png|webp)$/, ""))),
);

let copied = 0;
const unavailable = [];
for (const id of baseIds) {
  if (present.has(id)) continue;
  if (!available.has(id)) {
    unavailable.push(id);
    continue;
  }
  copyFileSync(join(icoDir, `${id}.webp`), join(outDir, `${id}.webp`));
  copied++;
}

console.log(
  `champions: ${copied} filled from SFC, ${present.size} already present, ${unavailable.length} in neither -> ${outDir}`,
);
if (unavailable.length > 0) {
  console.log(
    `  no art anywhere for: ${unavailable
      .slice(0, REPORT_LIMIT)
      .map((id) => `${id} ${nameOf.get(id) ?? ""}`.trim())
      .join(", ")}${
      unavailable.length > REPORT_LIMIT ? ` … +${unavailable.length - REPORT_LIMIT}` : ""
    }`,
  );
}
