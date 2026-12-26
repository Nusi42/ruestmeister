// Takes the game's pictures straight from the client's bundle files on disk —
// no game running, nothing "loaded" — into the local pack's art/ folder, which
// the build reads them from (scripts/lib/local-pack.mjs):
//   skills/<spriteName>.webp     every skill icon a skill record names,
//                                           under the game's own name (7490_s1,
//                                           8630_f2_s3, 200000_immunity)
//   docs/reference/data/skill-icons.json    skill id -> that sprite name
//   effects/<family>.webp        status-effect (buff/debuff) icons
//   markers/<id>.webp            champion tag markers
//   resources/<name>.webp        account-resource icons
//   shards/<name>.webp           summoning-shard icons (shard_1 …)
//   items/<name>.webp            black-market item icons (HeroSummonToken …)
//   gear/<set>_<slot>_<faction>.webp  gear pieces, sets/<set>.webp set emblems
//   {relics,gemstones,masteries,blessings,blessings-small}/<id>.webp, elements/<element>.webp
//
//   npm run art:sync [-- --family skills,gear,… --force --python <exe> --out <folder>]
//
// Needs the installed game and Python with UnityPy (`pip install UnityPy`).
// A first run makes about 7,000 pictures in some seven minutes, a later one
// only what a game update changed.
//
// WHY THIS EXISTS, and why it reads files rather than asking the bridge. The
// bridge can only serve a sprite the running client has instantiated, and a
// champion's skill atlas is resident only while the game is DRAWING her — in
// that form. So kit icons resolved for whoever the player had just looked at,
// and a Mythical's second form practically never (its atlas rides in the
// form-2 model bundle, which loads only mid-transformation). The launcher
// keeps every bundle the client ever downloaded under `resources/`, one
// directory each, as plain LZ4 UnityFS files (scripts/game-install.mjs) — the
// whole roster, forms included, champions the account does not own. This
// script walks those (UnityPy does the container/texture/atlas work, see
// extract-bundle-icons.py) and ships what it finds; the live /icon route stays
// as the fallback for a champion newer than the last sync.
//
// WHICH skill wears which picture is the game's own statement, read off its
// per-skill records (SSOT icons.bundleCache._skillRecordsComment) — never
// derived from the kit order, which is how 39 champions drew wrong icons.
//
// INCREMENTAL, and never stale: art/bundle-sources.json records the
// bundle every shipped picture came from (the launcher's cache folder, whose
// name carries the bundle version and content hash). A picture is decoded
// again only when its bundle is a different one — a game update that redraws
// a sprite under the same name is picked up by an ordinary run. `--force`
// re-pulls everything. A bundle present in several versions is read at its
// highest version only.
//
// Every bundle stem, asset path and sprite-name pattern comes from the SSOT
// (`icons.bundleCache` and the per-family keys beside it); the Python worker
// receives them as values and spells none of them.

import { spawnSync } from "node:child_process";
import { arg } from "./bridge-port.mjs";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { resourcesDir, streamingBundlesDir } from "./game-install.mjs";
import { NAMES_FILE, namesIn, namesText, packArtDir } from "./lib/local-pack.mjs";
import { WEBP_METHOD, WEBP_QUALITY } from "./webp.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const surface = JSON.parse(readFileSync(join(root, "shared", "game-surface.json"), "utf8"));
const icons = surface.icons;

/** Where the picture folders lie: the local pack's (scripts/lib/local-pack.mjs). */
const ART = arg("out", packArtDir());
const FORCE = process.argv.includes("--force");
const PYTHON = arg("python", process.env.PYTHON ?? "python");

/** Every champion type a boss SUMMONS, read off the skill corpus the same
 *  way the stage picker does (SSOT `battle.skillKit._summonComment`). These
 *  are non-boss rows with faction Unknown, so the champion filter below drops
 *  them unless they are named here — and the client draws every one. */
function summonedTypeIds() {
  const kk = surface.battle.skillKit;
  const corpus = JSON.parse(
    readFileSync(join(root, "docs", "reference", "data", "skill-formulas.json"), "utf8"),
  );
  const out = new Set();
  for (const skill of corpus.skills ?? []) {
    for (const effect of skill.effects ?? []) {
      const id = effect.params?.[kk.summonParamsField]?.[kk.summonBaseTypeField];
      if (id != null) out.add(id);
    }
  }
  return out;
}

/** Every champion type a STAGE can put in front of you — its line-ups, the
 *  Hydra's pool, and what a boss summons. The champion filter below drops
 *  faction-Unknown non-boss rows, which is right for the NPC twins and wrong
 *  for every one of these. */
function fieldedTypeIds() {
  const out = summonedTypeIds();
  const lineups = JSON.parse(
    readFileSync(join(root, "docs", "reference", "data", "stage-lineups.json"), "utf8"),
  ).lineups;
  for (const entry of Object.values(lineups ?? {})) {
    for (const slot of entry.champions ?? []) out.add(slot[0]);
    for (const slot of entry.pool ?? []) out.add(slot[0]);
  }
  return out;
}

const FIELDED = fieldedTypeIds();

/** sprite name → the base-champion ids drawn from it, from the hero corpus:
 *  her `avatar` where the dump recorded one, else her own id. Variants share
 *  the base champion's file, so only ids on the divisor are listed. */
function championTargets() {
  const corpus = JSON.parse(
    readFileSync(join(root, "docs", "reference", "data", "hero-affinities.json"), "utf8"),
  );
  const divisor = surface.battle.skillKit.heroIdDivisor;
  const out = new Map();
  for (const h of corpus.heroes ?? []) {
    if (h.id % divisor !== 0) continue;
    // Bosses carry faction "Unknown" and no `avatar`, and their sprite is
    // named for the FAMILY, not the champion (the Dragon's four affinities
    // all draw HeroAvatars/22060) — which the variant-0 id already is. See
    // icons.bundleCache._bossAvatarComment.
    // A boss's ADDS are neither a boss nor a player champion: non-boss rows
    // with faction Unknown (Small Spider, the three spiderlings, Eternal
    // Priest and Guard, Dreadbomb). They fight in the stage picker like
    // anyone else and the client draws them, so excluding them cost portraits
    // that exist. Any type a STAGE fields counts, not only the
    // summoned ones — the Frost Spiderlings are fielded without any skill
    // naming them, and their art ships all the same.
    if (!h.boss && (!h.faction || h.faction === "Unknown") && !FIELDED.has(h.id)) continue;
    const sprite = h.avatar ?? String(h.id);
    if (!out.has(sprite)) out.set(sprite, []);
    out.get(sprite).push(h.id);
  }
  // A boss's affinity variants are ONE champion — same kit, same name, one
  // sprite named for the lowest of them (22060 draws 22060..22090). They are
  // separate corpus rows with separate ids, so each one is added as a target
  // of its family's sprite; without this only the base id gets a file and the
  // other three affinities draw initials.
  const family = new Map();
  for (const h of corpus.heroes ?? []) {
    if (!h.boss || h.id % divisor !== 0 || !h.kit?.length) continue;
    const key = `${h.name}:${h.kit.join(",")}`;
    if (!family.has(key)) family.set(key, []);
    family.get(key).push(h.id);
  }
  for (const ids of family.values()) {
    const base = String(Math.min(...ids));
    if (!out.has(base)) continue;
    for (const id of ids) if (!out.get(base).includes(id)) out.get(base).push(id);
  }
  // An ADD's tier copies are one creature too, and the rule above cannot see
  // it: they are not bosses, and their kits DIFFER — the game gives each
  // difficulty its own skill ids over an identical sheet. Eight Frost
  // Spiderlings share one name, one affinity and one statline (HP 6250, SPD
  // 100), the game draws them with one picture, and only 25400 is named by a
  // sprite — so seven of the eight drew initials beside their own twin.
  // Same NAME and same SHEET is what makes them one.
  //
  // Every twin already has an entry of its own (they are all stage-fielded),
  // so the fold cannot pick a winner here — which id carries the art is the
  // BUNDLES' business. Each twin's entry is therefore given every twin's id,
  // and whichever sprite turns up in the cache writes files for the whole
  // group; the ones no sprite names simply never match.
  const twins = new Map();
  for (const h of corpus.heroes ?? []) {
    if (h.boss || h.id % divisor !== 0 || !h.name || !h.stats) continue;
    if (h.faction && h.faction !== "Unknown") continue;
    const key = `${h.name}:${JSON.stringify(h.stats)}`;
    if (!twins.has(key)) twins.set(key, []);
    twins.get(key).push(h.id);
  }
  for (const ids of twins.values()) {
    if (ids.length < 2) continue;
    for (const id of ids) {
      const entry = out.get(String(id));
      if (!entry) continue;
      for (const other of ids) if (!entry.includes(other)) entry.push(other);
    }
  }
  // The handful of boss sprites named for the boss instead of an id
  // (HeroAvatars/Chimera): every corpus row of that name draws it.
  for (const [sprite, name] of Object.entries(icons.bundleCache.bossNamedAvatars ?? {})) {
    const ids = (corpus.heroes ?? [])
      .filter((h) => h.boss && h.id % divisor === 0 && h.name === name)
      .map((h) => h.id);
    if (ids.length) out.set(sprite, ids);
  }
  // Portraits of what is no champion: the sheep one turns into in battle.
  for (const id of icons.bundleCache.extraAvatars) out.set(String(id), [id]);
  // SPRITES THE GAME NAMES BY SOMETHING OTHER THAN A BARE ID. Reading only
  // the plain shape cost 34 portraits the client actually has: Head of Wrath
  // drew initials beside its five lettered siblings because its sprite is
  // `26240-1`, and the Tainted Spiderlings (`25600-25630`), the Ogryn Tribe
  // Crypt adds (`25720_25730`) and the Small Minotaur (`25270_25300`) were
  // missing for the same reason. The shapes and the order to try them in are
  // the SSOT's (`_avatarNameShapesComment`) — a hyphen name is a RANGE only
  // when its tail is another id of the same width, so `26240-1` is one id
  // with a suffix while `22180-22210` is every tenth id between the ends.
  //
  // Only ids the CORPUS knows are claimed. A shaped name may claim an id the
  // plain map also lists: `championTargets` gives every boss a `<id>` entry
  // whether or not such a sprite EXISTS, and Head of Wrath's does not — its
  // picture is `26240-1`. So the guard is against a plain sprite that really
  // ships, which the caller checks by seeing that name in a bundle; here we
  // only refuse an id another SHAPED name already took.
  // The shaped names are added to the SAME map, so every consumer keeps
  // reading one sprite -> ids lookup: `spriteNames` is every name the avatar
  // bundles actually carry, gathered by the caller from the cache.
  const shapes = icons.bundleCache.avatarNameShapes ?? {};
  const claimed = new Set();
  const known = new Set((corpus.heroes ?? []).map((h) => h.id));
  const step = surface.battle.skillKit.heroIdDivisor;
  // A sprite whose name is not a bare id is resolved WHEN IT IS SEEN: the
  // bundles are read long after this map is built, so the shapes cannot be
  // enumerated up front. `shaped` answers for any name the map itself lacks.
  // A suffixed name NEVER outranks the plain sprite for the same id: 4570 and
  // 7240 ship both (`4570` beside `4570a`/`4570b`), and letting the variant
  // win overwrote the champion's real portrait with an alternate pose. Two
  // passes over the bundle names settle it — `plain` first, then the shaped
  // ones — so the order sprites happen to be read in cannot decide it.
  const plain = new Set();
  out.notePlain = (names) => {
    for (const n of names) if (/^\d+$/.test(n)) plain.add(Number(n));
  };
  out.shaped = (name) =>
    idsOfShapedName(name, shapes, known, claimed, step).filter((id) => !plain.has(id));
  return out;
}

/** The hero ids a non-plain sprite name draws, or [] when it names none. */
function idsOfShapedName(name, shapes, known, claimed, step) {
  const pick = (ids) => ids.filter((id) => known.has(id) && !claimed.has(id));
  let m;
  if (shapes.idRange && (m = new RegExp(shapes.idRange).exec(name))) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (b > a) {
      const all = [];
      for (let id = a; id <= b; id += step) all.push(id);
      const ids = pick(all);
      for (const id of ids) claimed.add(id);
      return ids;
    }
  }
  if (shapes.idPair && (m = new RegExp(shapes.idPair).exec(name))) {
    const ids = pick([Number(m[1]), Number(m[2])]);
    for (const id of ids) claimed.add(id);
    return ids;
  }
  if (shapes.idSuffixed && (m = new RegExp(shapes.idSuffixed).exec(name))) {
    const ids = pick([Number(m[1])]);
    for (const id of ids) claimed.add(id);
    return ids;
  }
  return [];
}

// ---- kit skill sprites ------------------------------------------------------

/** skill id -> the sprite the GAME says draws it (`""` = the game draws none),
 *  shipped for the app and the live icon route (SSOT
 *  icons.bundleCache._skillRecordsComment). Written by the skills pass below;
 *  nothing derives it. */
const SKILL_ICONS = join(root, "docs", "reference", "data", "skill-icons.json");

/** Which bundle holds which picture, for the app itself: it reads them off the
 *  player's own installed game where a build ships none (src-tauri/src/pictures.rs). */
const PICTURE_FILES = join(root, "docs", "reference", "data", "picture-files.json");

/** A sprite's own name: the last segment of its container path. */
const spriteName = (path) => path.slice(path.lastIndexOf("/") + 1);

/** What each family selects out of a bundle and where it lands. `nameRegex`
 *  is the SSOT's sprite-name formats with every placeholder widened to a
 *  number; `containerPrefix` is the asset folder the family's sprites live
 *  under; `records` (skills) selects the exact sprites the game's own records
 *  name. At least one per family — a bundle holds far more sprites than the
 *  ones we ship. */
const FAMILIES = {
  // Kit skill art: exactly the sprites the game's own skill records name
  // (see `surveySkills`), each under its own name. No name rule selects them.
  skills: {
    out: join(ART, "skills"),
    records: icons.bundleCache.skills.records,
  },
  // Champion portraits are keyed by HERO ID in the app, but the sprite is
  // named by the corpus `avatar` where that differs (Bystophus 980 is drawn
  // from HeroAvatars/21110 — SSOT heroType._visualComment). `targets` maps a
  // sprite name to the id(s) whose file it becomes; sprites it does not name
  // (bosses, NPC twins) are ignored.
  champs: {
    out: join(ART, "champs"),
    containerPrefix: `${icons.heroBundlePrefix}/`,
    targets: championTargets(),
  },
  effects: { out: join(ART, "effects"), containerPrefix: icons.effectIconPath },
  markers: {
    out: join(ART, "markers"),
    containerPrefix: icons.markerDefaultPath,
  },
  resources: {
    out: join(ART, "resources"),
    containerPrefix: icons.resourceIconPath,
  },
  shards: {
    out: join(ART, "shards"),
    containerPrefix: icons.shardIconPath,
  },
  // Black-market items: exactly the asset paths the game names for them
  // (the dump's `items[].path`) — most under the item folder, some not (an
  // event's points draw from the event's own bundle).
  items: {
    out: join(ART, "items"),
    paths: () => itemPaths(),
  },
  // The families below want exact asset paths and ship each sprite under the
  // ids a call site holds (`wants`): what the corpora list, nothing derived
  // from a folder's content.
  gear: { out: join(ART, "gear"), wants: gearWants, prune: true },
  sets: { out: join(ART, "sets"), wants: setWants },
  relics: byId("relics", icons.relicIconPath, "relics.json", "relics"),
  gemstones: byId("gemstones", icons.gemIconPath, "relics.json", "stones"),
  masteries: byId("masteries", icons.masteryIconPath, "mastery-tree.json", "masteries"),
  // Two pictures per blessing, a different framing rather than size: the pure
  // emblem, and the badge the game tags on a portrait. Named by the blessing's
  // enum key.
  blessings: byId("blessings", icons.blessingIconPath, "blessings.json", "blessings", "key"),
  "blessings-small": byId(
    "blessings-small",
    icons.smallBlessingIconPath,
    "blessings.json",
    "blessings",
    "key",
  ),
  elements: { out: join(ART, "elements"), wants: elementWants },
};

const corpus = (file) =>
  JSON.parse(readFileSync(join(root, "docs", "reference", "data", file), "utf8"));

/** A family whose sprites a corpus names one by one: `<path><row[named]>`
 *  ships as `<row.id>.webp`. */
function byId(family, path, file, rows, named = "id") {
  return {
    out: join(ART, family),
    wants: () => corpus(file)[rows].map((r) => ({ path: path + r[named], name: String(r.id) })),
  };
}

function elementWants() {
  // The corpus spells an element capitalised, its sprite is lower-case.
  return Object.keys(surface.statOracle.elements).flatMap((e) =>
    ["", icons.elementIconBigSuffix].map((big) => {
      const name = e.toLowerCase() + big;
      return { path: icons.elementIconPath + name, name };
    }),
  );
}

/** What the game may name a set's art by, best first: the SSOT's word where
 *  it is neither (`artifactArt._setStemsComment`), else the display name
 *  without spaces, else the key. */
function setStems(set) {
  const odd = icons.artifactArt.setStems[set.setKindId];
  const names = odd ? [odd] : [set.name?.replace(/\s+/g, ""), set.key];
  return [...new Set(names.filter(Boolean))];
}

/** Gear pieces, as `shippedGearArt` (src/icons.tsx) asks for them: by set and
 *  slot (`<set>_<slot>_0`), and an accessory whose set has no art of its own
 *  by faction and slot (`0_<slot>_<faction>`). Faction 0 is "Unknown", not a
 *  faction: its file would answer for every set-less accessory. */
function gearWants() {
  const art = icons.artifactArt;
  const accessory = new Set(surface.artifacts.accessorySlots);
  const out = [];
  for (const set of corpus("artifact-sets.json").sets)
    for (const stem of setStems(set))
      for (const [slot, word] of Object.entries(art.slotWords)) {
        const own = accessory.has(Number(slot)) ? art.accessorySetPath : art.setPath;
        // Most sets have no accessory art, some no main gear.
        out.push({
          path: `${own}${stem}_${word}`,
          name: `${set.setKindId}_${slot}_0`,
          optional: true,
        });
      }
  for (const [faction, key] of Object.entries(surface.artifacts.factions)) {
    if (Number(faction) === 0) continue;
    const stem = art.factionStems[faction] ?? key;
    for (const slot of accessory)
      out.push({
        path: `${art.accessoryFactionPath}${stem}_${art.slotWords[slot]}`,
        name: `0_${slot}_${faction}`,
      });
  }
  return out;
}

/** Set emblems. A set that exists only as accessories has none in the game;
 *  it wears its banner — but only where no picture is there yet, so one cut
 *  out by hand stays. */
function setWants() {
  const art = icons.artifactArt;
  const banner = art.slotWords[Math.max(...surface.artifacts.accessorySlots)];
  return corpus("artifact-sets.json").sets.flatMap((set) => {
    // A placeholder the game has not released: nothing names or draws it.
    if (set.name == null) return [];
    const name = String(set.setKindId);
    return [
      ...setStems(set).map((stem) => ({ path: art.setIconPath + stem, name })),
      ...setStems(set).map((stem) => ({
        path: `${art.accessorySetPath}${stem}_${banner}`,
        name,
        fill: true,
      })),
    ];
  });
}

/** Every black-market item's asset path, from the dump (dump-resource-icons.mjs),
 *  and the mastery scrolls', which the SSOT names. */
function itemPaths() {
  const file = join(root, "docs", "reference", "data", "resource-icons.json");
  const items = JSON.parse(readFileSync(file, "utf8")).items ?? {};
  const scrolls = Object.values(surface.leveling.masteryScrolls.icons);
  return [
    ...new Set([...Object.values(items).flatMap((x) => (x.path ? [x.path] : [])), ...scrolls]),
  ];
}

// ---- locating bundle files --------------------------------------------------

/** `Name_11.67.0` → { stem: "Name", version: [11, 67, 0] }; no version → null. */
function splitVersion(name) {
  const m = /^(.*)_(\d+(?:\.\d+)*)$/.exec(name);
  return m ? { stem: m[1], version: m[2].split(".").map(Number) } : null;
}
function newer(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return false;
}

/** The `__data` file inside a resources-cache bundle directory, or null. */
function cachedBundleFile(dir) {
  if (!existsSync(dir)) return null;
  let best = null;
  for (const sub of readdirSync(dir, { withFileTypes: true })) {
    if (!sub.isDirectory()) continue;
    const data = join(dir, sub.name, "__data");
    if (!existsSync(data)) continue;
    const t = statSync(data).mtimeMs;
    if (best == null || t > best.t) best = { file: data, t };
  }
  return best?.file ?? null;
}

/** Highest-version file per bundle stem, over both roots. `stems` names the
 *  shared bundles; `dirPatterns` selects cache directories by name (the
 *  per-champion bundles, which share no stem). */
function locateBundles({ bundles = [], dirPatterns = [] }) {
  const best = new Map(); // stem -> { version, file }
  const offer = (stem, version, file) => {
    const cur = best.get(stem);
    if (cur == null || newer(version, cur.version)) best.set(stem, { version, file });
  };
  const res = resourcesDir();
  const cacheDirs = existsSync(res)
    ? readdirSync(res, { withFileTypes: true }).filter((d) => d.isDirectory())
    : [];
  const patterns = dirPatterns.map((p) => new RegExp(p));
  for (const d of cacheDirs) {
    const split = splitVersion(d.name);
    if (split == null) continue;
    const wanted = bundles.includes(split.stem) || patterns.some((re) => re.test(d.name));
    if (!wanted) continue;
    const file = cachedBundleFile(join(res, d.name));
    if (file) offer(split.stem, split.version, file);
  }
  // The base set is filed by STEM (no version in the directory name), so the
  // patterns are tested against the stem there. The starter roster's champion
  // bundles live here rather than in the download cache.
  const sa = streamingBundlesDir();
  const baseStems = existsSync(sa)
    ? readdirSync(sa, { withFileTypes: true })
        .filter((d) => d.isDirectory() && patterns.some((re) => re.test(d.name)))
        .map((d) => d.name)
    : [];
  for (const stem of new Set([...bundles, ...baseStems])) {
    const dir = join(sa, stem);
    if (!existsSync(dir)) continue;
    for (const ver of readdirSync(dir, { withFileTypes: true })) {
      if (!ver.isDirectory() || !/^\d+(\.\d+)*$/.test(ver.name)) continue;
      for (const n of readdirSync(join(dir, ver.name), { withFileTypes: true })) {
        const file = join(dir, ver.name, n.name, "WindowsPlayer", `${stem}_${ver.name}.unity3d`);
        if (existsSync(file)) offer(stem, ver.name.split(".").map(Number), file);
      }
    }
  }
  return [...best.values()]
    .map((b) => ({ file: b.file, source: sourceOf(b.file) }))
    .sort((a, b) => (a.file < b.file ? -1 : 1));
}

/** Which bundle a file IS: its path below the install root. The cache folder
 *  names the version and the content hash (`Name_11.75.0/<hash>/__data`), so
 *  a re-download or an update is a different source. */
function sourceOf(file) {
  return relative(dirname(resourcesDir()), file).replace(/\\/g, "/");
}

// ---- the source ledger ------------------------------------------------------

const LEDGER = join(ART, "bundle-sources.json");

function readLedger() {
  try {
    return JSON.parse(readFileSync(LEDGER, "utf8")).sources ?? {};
  } catch {
    return {};
  }
}

function writeLedger(sources) {
  const sorted = Object.fromEntries(Object.entries(sources).sort(([a], [b]) => (a < b ? -1 : 1)));
  const doc = {
    _comment:
      "WRITTEN by scripts/sync-bundle-icons.mjs — do not edit. `<family>/<sprite>` -> the bundle that sprite was last decoded from (its path below the install root: cache folder with version and content hash). A sprite is decoded again only when its bundle is a different one, so a redrawn picture is picked up without --force. Not shipped: nothing in the app reads it.",
    sources: sorted,
  };
  writeFileSync(LEDGER, JSON.stringify(doc, null, 1) + "\n");
}

// ---- the skills survey -------------------------------------------------------

/** Runs the worker over one job and hands back its stdout, one parsed object
 *  per line — or null, with the exit code set, when it could not run. */
function runWorker(scratch, name, payload) {
  const jobPath = join(scratch, `${name}.json`);
  writeFileSync(jobPath, JSON.stringify(payload));
  const run = spawnSync(PYTHON, [join(root, "scripts", "extract-bundle-icons.py"), jobPath], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["ignore", "pipe", "inherit"],
  });
  if (run.error) {
    console.error(
      `could not run ${PYTHON}: ${run.error.message} (pass --python <exe> or set PYTHON)`,
    );
    process.exitCode = 1;
    return null;
  }
  if (run.status !== 0) {
    console.error(`extractor exited with ${run.status}`);
    process.exitCode = 1;
    return null;
  }
  return run.stdout
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

/** The first half of the skills pass: every skill record and every sprite
 *  address in the skill bundles, nothing decoded. Answers skill id -> the
 *  sprite name the game draws it with, the exact paths to extract and the
 *  bundles holding them — or null when the survey is incomplete, because a
 *  partial map would prune pictures that are still right. */
function surveySkills(scratch, bundles) {
  const rec = FAMILIES.skills.records;
  const lines = runWorker(scratch, "survey", {
    families: {
      skills: {
        records: {
          containerPrefix: rec.containerPrefix,
          fields: { id: rec.idField, icon: rec.iconField },
        },
        index: true,
      },
    },
    jobs: bundles.map(({ file }) => ({ family: "skills", file })),
  });
  if (!lines) return null;
  const errors = lines.filter((l) => l.error);
  if (errors.length > 0) {
    console.error(`skills: ${errors.length} bundle(s) could not be surveyed — nothing changed:`);
    for (const e of errors.slice(0, 10)) console.error(`  ${e.file}: ${e.error}`);
    process.exitCode = 1;
    return null;
  }
  const bundleOf = new Map(bundles.map((b) => [b.file, b]));
  const holder = new Map(); // sprite path -> the bundle holding it
  const iconOf = new Map(); // skill id -> sprite path ("" = the game draws none)
  const conflicts = [];
  for (const l of lines) {
    if (l.paths) for (const path of l.paths) holder.set(path, bundleOf.get(l.file));
    if (!l.record) continue;
    const id = Number(l.record.id);
    if (!Number.isInteger(id) || id <= 0) continue;
    const icon = l.record.icon ?? "";
    const had = iconOf.get(id);
    if (had == null || had === "") iconOf.set(id, icon);
    else if (icon && icon !== had) conflicts.push(`${id}: ${had} vs ${icon} (${l.file})`);
  }
  // A sprite ships under its own NAME, so two different paths wearing one
  // name (or one name in two cases, on a case-blind disk) would share a file
  // and one skill would draw the other's picture. None do today; if a game
  // update makes one, stop rather than ship it wrong.
  const pathOfName = new Map();
  for (const path of new Set(iconOf.values())) {
    if (!path) continue;
    const folded = spriteName(path).toLowerCase();
    const other = pathOfName.get(folded);
    if (other && other !== path) {
      console.error(`skills: ${other} and ${path} would ship as one file — nothing changed.`);
      process.exitCode = 1;
      return null;
    }
    pathOfName.set(folded, path);
  }
  if (conflicts.length > 0) {
    console.log(
      `skills: ${conflicts.length} skill(s) named differently by two bundles (the first kept):`,
    );
    for (const c of conflicts.slice(0, 10)) console.log(`  ${c}`);
  }
  const paths = [...pathOfName.values()];
  const missing = paths.filter((p) => !holder.has(p));
  if (missing.length > 0) {
    console.log(
      `skills: ${missing.length} named sprite(s) are in no bundle on disk: ${missing.slice(0, 8).join(" ")}`,
    );
  }
  const names = new Map([...iconOf].map(([id, path]) => [id, path ? spriteName(path) : ""]));
  return {
    names,
    paths: paths.filter((p) => holder.has(p)),
    bundles: [...new Set(paths.map((p) => holder.get(p)).filter(Boolean))],
  };
}

/** The name a file in `dir` really has for `name`, ignoring case — or null.
 *  One readdir per folder per run, since it is asked once per written file. */
const listing = new Map();
function caseTwin(dir, name) {
  if (!listing.has(dir)) {
    const byFold = new Map();
    for (const f of readdirSync(dir)) {
      if (f.endsWith(".webp"))
        byFold.set(f.slice(0, -".webp".length).toLowerCase(), f.slice(0, -5));
    }
    listing.set(dir, byFold);
  }
  const byFold = listing.get(dir);
  const found = byFold.get(name.toLowerCase()) ?? null;
  byFold.set(name.toLowerCase(), name); // what is on disk once this write lands
  return found;
}

function writeSkillIcons(names) {
  const sorted = [...names].sort((a, b) => a[0] - b[0]);
  const doc = {
    _comment:
      'WRITTEN by scripts/sync-bundle-icons.mjs from the game\'s own skill records (SSOT icons.bundleCache._skillRecordsComment) — do not edit. skill id -> the sprite the game draws it with, shipped as art/skills/<name>.webp of the local pack; "" = the game draws no icon for it. Read by src/icons.tsx and the backend icon route; a skill absent here (newer than the last sync) falls back to the kit-slot guess.',
    icons: Object.fromEntries(sorted.map(([id, name]) => [String(id), name])),
  };
  writeFileSync(SKILL_ICONS, JSON.stringify(doc, null, 1) + "\n");
}

/** The bundle's name without its version, from a source (`sourceOf`). */
function stemOf(source) {
  const parts = source.split("/");
  const base = parts.indexOf("AssetBundles");
  return base >= 0 ? parts[base + 1] : (splitVersion(parts[1])?.stem ?? parts[1]);
}

/** Writes PICTURE_FILES: `drawn` is family -> bundle -> sprite path -> the
 *  names it ships as. A family this run did not read keeps its lines. */
function writePictureFiles(drawn) {
  const families = existsSync(PICTURE_FILES)
    ? JSON.parse(readFileSync(PICTURE_FILES, "utf8")).families
    : {};
  const by = ([a], [b]) => (a < b ? -1 : 1);
  for (const [family, stems] of drawn)
    families[family] = Object.fromEntries(
      [...stems].sort(by).map(([stem, paths]) => [
        stem,
        // A sprite that ships under its own name is its path alone.
        [...paths]
          .sort(by)
          .map(([path, names]) =>
            names.length === 1 && names[0] === spriteName(path) ? path : [path, ...names],
          ),
      ]),
    );
  const comment =
    "WRITTEN by scripts/sync-bundle-icons.mjs - do not edit. Picture kind -> game bundle (no version) -> the sprites in it: a path alone ships under its last part, a list is the path and the names it ships as. Read by the app (src-tauri/src/pictures.rs), which takes the pictures out of the player's own installed game.";
  const lines = Object.entries(families)
    .sort(by)
    .map(([family, stems]) => {
      const rows = Object.entries(stems).map(
        ([stem, list]) => `   ${JSON.stringify(stem)}: ${JSON.stringify(list)}`,
      );
      return `  ${JSON.stringify(family)}: {\n${rows.join(",\n")}\n  }`;
    });
  writeFileSync(
    PICTURE_FILES,
    `{\n "_comment": ${JSON.stringify(comment)},\n "families": {\n${lines.join(",\n")}\n }\n}\n`,
  );
}

/** The pictures a family should have and this machine's game files lack. */
function missingOf(family, spec, found) {
  const has = (path) => found.has(`${family}:${path}`);
  if (spec.wanted) {
    const drawn = new Set(spec.wanted.filter((w) => has(w.path)).map((w) => w.name));
    const missing = new Set(
      spec.wanted.filter((w) => !w.optional && !drawn.has(w.name)).map((w) => w.name),
    );
    // No set has all its slots drawn, but a released one has some: with none,
    // the game renamed its art (`artifactArt.setStems`).
    if (family === "gear") {
      const sets = new Set([...drawn].map((name) => name.split("_")[0]));
      for (const s of corpus("artifact-sets.json").sets)
        if (s.name != null && !sets.has(String(s.setKindId)))
          missing.add(`set ${s.setKindId} (${s.name})`);
    }
    return [...missing];
  }
  if (spec.paths)
    return spec
      .paths()
      .filter((p) => !has(p))
      .map(spriteName);
  // Portraits: a champion a player can own and no file draws.
  if (!spec.targets) return [];
  const files = new Set(readdirSync(spec.out).map((f) => f.replace(/\.webp$/, "")));
  const divisor = surface.battle.skillKit.heroIdDivisor;
  return corpus("hero-affinities.json")
    .heroes.filter((h) => h.id % divisor === 0 && !h.boss && h.faction && h.faction !== "Unknown")
    .filter((h) => !files.has(String(h.id)))
    .map((h) => `${h.id} (${h.name})`);
}

// ---- main -------------------------------------------------------------------

async function main() {
  const wanted = (arg("family", Object.keys(FAMILIES).join(",")) ?? "").split(",").filter(Boolean);
  for (const f of wanted) {
    if (!FAMILIES[f]) {
      console.error(`unknown family '${f}' — one of ${Object.keys(FAMILIES).join(", ")}`);
      process.exitCode = 1;
      return;
    }
  }
  if (!existsSync(resourcesDir()) && !existsSync(streamingBundlesDir())) {
    console.error(`no game install found under ${resourcesDir()} — set RUESTMEISTER_GAME_ROOT`);
    process.exitCode = 1;
    return;
  }

  const scratch = join(tmpdir(), "ruestmeister-bundle-icons");
  rmSync(scratch, { recursive: true, force: true });
  mkdirSync(scratch, { recursive: true });
  const started = Date.now();
  const ledger = readLedger();
  const jobs = [];
  const families = {};
  const bundlesPer = {};
  /** The sprite names the skills family ships, once its survey completed. */
  let skillNames = null;
  for (const family of wanted) {
    const spec = FAMILIES[family];
    let bundles = locateBundles(icons.bundleCache[family] ?? {});
    let paths = spec.paths ? spec.paths() : null;
    if (spec.wants) {
      spec.wanted = spec.wants();
      paths = [...new Set(spec.wanted.map((w) => w.path))];
    }
    if (spec.records) {
      const survey = surveySkills(scratch, bundles);
      if (!survey) continue;
      writeSkillIcons(survey.names);
      skillNames = new Set([...survey.names.values()].filter(Boolean));
      paths = survey.paths;
      bundles = survey.bundles;
    }
    bundlesPer[family] = bundles.length;
    mkdirSync(spec.out, { recursive: true });
    const shipped = new Set(
      readdirSync(spec.out)
        .filter((f) => f.endsWith(".webp"))
        .map((f) => f.slice(0, -".webp".length)),
    );
    // A sprite is skipped inside the worker (before the decode) when it was
    // last decoded from the very bundle it is in now and every file it
    // becomes is still here — which keeps a rerun quick without ever keeping
    // a picture its bundle has since redrawn.
    const skip = {};
    if (!FORCE) {
      for (const [key, source] of Object.entries(ledger)) {
        if (!key.startsWith(`${family}/`)) continue;
        const sprite = key.slice(family.length + 1);
        const files = spec.wanted
          ? spec.wanted.filter((w) => spriteName(w.path) === sprite).map((w) => w.name)
          : spec.targets
            ? (spec.targets.get(sprite) ?? [])
            : [sprite];
        if (files.length > 0 && files.every((f) => shipped.has(String(f)))) skip[sprite] = source;
      }
    }
    for (const { file, source } of bundles) jobs.push({ family, file, source });
    families[family] = {
      out: join(scratch, family),
      nameRegex: spec.nameRegex ?? null,
      containerPrefix: spec.containerPrefix ?? null,
      paths,
      skip,
    };
  }
  for (const family of Object.keys(families))
    console.log(`${family}: ${bundlesPer[family]} bundle file(s) to read`);
  if (jobs.length === 0) return;

  const lines = runWorker(scratch, "job", {
    webp: { quality: WEBP_QUALITY, method: WEBP_METHOD },
    jobs,
    families,
  });
  if (!lines) return;

  const tally = Object.fromEntries(wanted.map((f) => [f, { exported: 0, present: 0 }]));
  const errors = [];
  /** Files already claimed in this run — the first sprite to claim one keeps it. */
  const written = new Set();
  // Which ids a PLAIN sprite provides, before deciding what a shaped name may
  // claim — 4570 ships `4570` and `4570a`, and the variant must not overwrite
  // the champion's own portrait. Read off the whole result set first, so the
  // order the worker happened to emit sprites in cannot decide it.
  for (const spec of Object.values(FAMILIES)) {
    spec.targets?.notePlain?.(lines.map((l) => l.name).filter(Boolean));
  }
  // Where several sprites may draw one file, the first wanted wins, whatever
  // order the bundles were read in.
  const rank = (r) => {
    const i = FAMILIES[r.family]?.wanted?.findIndex((w) => w.path === r.path) ?? 0;
    return i < 0 ? Infinity : i;
  };
  const ranked = new Map(lines.map((r) => [r, r.error ? 0 : rank(r)]));
  lines.sort((a, b) => ranked.get(a) - ranked.get(b));
  const found = new Set();
  const drawn = new Map(Object.keys(families).map((f) => [f, new Map()]));
  const named = new Set();
  for (const r of lines) {
    if (!r.error) found.add(`${r.family}:${r.path ?? r.name}`);
    if (r.error) {
      errors.push(r);
      continue;
    }
    // A family keyed through `targets` writes the sprite once per id it serves and
    // drops sprites nothing is keyed by (a boss's, an NPC twin's); skills ship
    // under the name their records use.
    const spec = FAMILIES[r.family];
    const all = spec.records
      ? [spriteName(r.path)]
      : spec.wanted
        ? spec.wanted.filter((w) => w.path === r.path).map((w) => w.name)
        : spec.targets
          ? [...new Set(spec.targets.get(r.name) ?? spec.targets.shaped?.(r.name) ?? [])].map(
              String,
            )
          : [r.name];
    const key = `${r.family}/${r.name}`;
    // Which sprite draws a name, the best one first (`ranked`).
    const mine = all.filter((name) => !named.has(`${r.family}/${name}`));
    if (mine.length > 0) {
      for (const name of mine) named.add(`${r.family}/${name}`);
      const stems = drawn.get(r.family);
      const stem = stemOf(r.source ?? ledger[key]);
      if (!stems.has(stem)) stems.set(stem, new Map());
      stems.get(stem).set(r.path, mine);
    }
    if (r.skipped) {
      tally[r.family].present++;
      continue;
    }
    const names = all.filter(
      (name) =>
        !spec.wanted?.some((w) => w.path === r.path && w.name === name && w.fill) ||
        !caseTwin(spec.out, name),
    );
    // A file on disk is rewritten only when it came from ANOTHER bundle: a
    // sprite re-read because a new name now shares it (a Proving Grounds copy
    // aliasing a boss's own atlas) must not re-encode the file beside it.
    const redrawn = FORCE || ledger[key] !== r.source;
    for (const name of names) {
      const file = `${r.family}/${name}`;
      if (written.has(file)) continue;
      written.add(file);
      // The disk is case-blind but the app's lookup is not: `7950_S1` written
      // over an old `7950_s1.webp` would keep the old spelling, which then
      // answers no lookup (and the prune below would delete it). A file whose
      // name differs only by case is replaced, not reused.
      const onDisk = caseTwin(spec.out, name);
      if (onDisk && onDisk !== name) rmSync(join(spec.out, `${onDisk}.webp`));
      else if (!redrawn && onDisk) continue;
      copyFileSync(r.webp, join(spec.out, `${name}.webp`));
      tally[r.family].exported++;
    }
    // A sprite nothing is keyed by leaves no file, so no line either.
    if (names.length > 0) ledger[key] = r.source;
    else delete ledger[key];
    rmSync(r.webp, { force: true });
  }

  // The launcher downloads some bundles only when the game first needs them,
  // so a run says which pictures it could not have.
  for (const family of Object.keys(families)) {
    const spec = FAMILIES[family];
    const missing = missingOf(family, spec, found);
    if (missing.length > 0)
      console.log(
        `${family}: ${missing.length} picture(s) not in the game's files here: ${missing.slice(0, 12).join(" ")}${missing.length > 12 ? " …" : ""} (the game downloads some only when it first shows them)`,
      );
    // Nothing asks for a file under another name.
    if (spec.prune && missing.length === 0) {
      const names = new Set(spec.wanted.map((w) => w.name));
      for (const f of readdirSync(spec.out))
        if (f.endsWith(".webp") && !names.has(f.slice(0, -".webp".length)))
          rmSync(join(spec.out, f));
    }
  }

  // The skills folder holds exactly what the records name: a picture no skill
  // wears any more (a rework dropped it, or a name rule once shipped a
  // decoration) is removed, so a stale file can never answer a lookup.
  let pruned = 0;
  if (skillNames) {
    const out = FAMILIES.skills.out;
    for (const f of readdirSync(out)) {
      if (!f.endsWith(".webp") || skillNames.has(f.slice(0, -".webp".length))) continue;
      rmSync(join(out, f));
      pruned++;
    }
    for (const key of Object.keys(ledger)) {
      if (key.startsWith("skills/") && !skillNames.has(key.slice("skills/".length)))
        delete ledger[key];
    }
  }
  writeLedger(ledger);
  writePictureFiles(drawn);
  // The tests without a pack draw a placeholder per name.
  if (ART === packArtDir()) writeFileSync(NAMES_FILE, namesText(namesIn(dirname(ART))));
  rmSync(scratch, { recursive: true, force: true });

  for (const family of Object.keys(families)) {
    const t = tally[family];
    console.log(
      `${family}: ${t.exported} exported, ${t.present} already present -> ${FAMILIES[family].out}`,
    );
  }
  if (pruned > 0) console.log(`skills: ${pruned} picture(s) no skill record names, removed`);
  if (errors.length > 0) {
    console.log(`${errors.length} bundle(s) could not be read:`);
    for (const e of errors.slice(0, 10)) console.log(`  ${e.file}: ${e.error}`);
    if (errors.length > 10) console.log(`  … +${errors.length - 10}`);
  }
  console.log(`done in ${Math.round((Date.now() - started) / 1000)} s`);
}

await main();
