// Build guard: every gear set the corpus knows must have an icon asset
// in the local pack (art/sets/<setKindId>.webp, `npm run art:sync`) —
// a game patch that adds a set fails here loudly instead of shipping a
// silent fallback badge. Exceptions are visible, never silent.

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { localPackDir, NAMES_FILE, namesIn, namesText } from "./lib/local-pack.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

// Unreleased placeholder sets carry name:null in the corpus (dump-meta.mjs
// nulls the game's raw "… artifact set name" localization templates): nothing
// obtainable references them and SFC ships no art either, so they need no
// icon. A named set without art still fails.
const corpus = JSON.parse(
  readFileSync(join(root, "docs", "reference", "data", "artifact-sets.json"), "utf8"),
).sets;
const pack = localPackDir();
if (!pack) {
  console.log("set-icons: no local pack, nothing to check (scripts/lib/local-pack.mjs).");
  process.exit(0);
}
// The tests' placeholders go by these names (scripts/lib/local-pack.mjs).
if (readFileSync(NAMES_FILE, "utf8").replaceAll("\r\n", "\n") !== namesText(namesIn(pack))) {
  console.error(
    "art-names: tests/fixtures/art-names.json is not the pack's — run `npm run art:sync`.",
  );
  process.exit(1);
}
const dir = join(pack, "art", "sets");
const have = new Set(
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => f.endsWith(".webp"))
        .map((f) => Number(f.replace(".webp", "")))
    : [],
);

const missing = corpus.filter((s) => !have.has(s.setKindId) && s.name != null);
const excused = corpus.filter((s) => !have.has(s.setKindId) && s.name == null);

for (const s of excused)
  console.log(`set-icons: exempt (unreleased placeholder) — ${s.setKindId} ${s.key}`);
if (missing.length) {
  for (const s of missing)
    console.error(`set-icons: MISSING icon for set ${s.setKindId} (${s.name} / ${s.key})`);
  console.error(
    "set-icons: run `npm run art:sync -- --family sets`; a set drawn under a name of its own wants a line in icons.artifactArt.setStems (shared/game-surface.json).",
  );
  process.exit(1);
}
console.log(`set-icons: clean — ${have.size} assets cover the corpus.`);

// ---- shipped GEAR-PIECE art: no file may collapse set 0 onto faction 0 ----
// `art/gear/<setKindId>_<slotId>_<factionId>.webp` is read by
// `shippedGearArt`, which asks set-then-faction. A `0_<slot>_0` file puts the
// two absent values into one key: it answers the SET half for every set-less
// piece and so hides that piece's real per-faction art. The sync skips
// faction 0 for exactly this reason; this catches a file that slips in anyway
// (a hand copy, a stale checkout) rather than letting it ship a wrong picture.
const surface = JSON.parse(readFileSync(join(root, "shared", "game-surface.json"), "utf8"));
const gearDir = join(pack, "art", "gear");
const gearArt = existsSync(gearDir) ? readdirSync(gearDir).filter((f) => f.endsWith(".webp")) : [];
const shadowing = surface.artifacts.accessorySlots
  .map((slot) => `0_${slot}_0.webp`)
  .filter((f) => gearArt.includes(f));
if (shadowing.length) {
  for (const f of shadowing)
    console.error(`gear-art: ${f} would shadow every faction accessory for a set-0 piece`);
  console.error(
    "gear-art: faction 0 is not a faction — delete these files (see docs/reference/data/asset-icons.md).",
  );
  process.exit(1);
}
console.log(`gear-art: clean — ${gearArt.length} pieces, no set-0/faction-0 collision.`);
