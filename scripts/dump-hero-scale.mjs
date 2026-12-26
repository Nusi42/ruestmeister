#!/usr/bin/env node
// Champion stat SCALE dump — READ-ONLY, rerunnable. Refresh after game updates
// that touch levelling or ranks.
//
//   node scripts/dump-hero-scale.mjs [--port N] [--check 200]
//
// WHAT IT MEASURES. A champion's scaling stats are her TYPE's base sheet times
// ONE multiplier that depends only on (level, grade):
//
//     stat = round(DefaultBaseStats × m(level, grade))
//     hp   = round(DefaultBaseStats.Health × m) × 15        (health counts in 15s)
//
// verified live across grades 3..6, levels 1..350 and four champion
// types — ATK, DEF and HP always yield the same multiplier to within the
// rounding the game applies to each stat, and two types at the same
// (level, grade) yield the same one. SPD, RES and ACC do not scale at all.
//
// WHY IT NEEDS THE GAME. The multiplier lives inside the stat calculator, which
// takes a HERO — and owned heroes stop at level 60 while a stage's champions
// run to 350, so there is nothing in range to fit a curve on (and fitting one
// would be a guess). The bridge's /hero-stats clones an owned hero, grafts a
// champion type + level + rank onto the COPY (SSOT `paths.hero*Field`) and
// returns the game's own answer; this script asks it once per (level, grade)
// the game's stages actually use — 366 of them — and pins each multiplier to
// the interval every observation agrees on.
//
// Writes docs/reference/data/hero-stat-scale.json (embedded by the app —
// rebuild after refreshing). `--check N` re-asks the game for N random real
// (type, level, grade) triples from the stage line-ups and fails if the table
// does not reproduce the game's numbers exactly.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { arg, bridgeGet as get, bridgePort } from "./bridge-port.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const surface = JSON.parse(readFileSync(join(root, "shared", "game-surface.json"), "utf8"));
const dataDir = join(root, "docs", "reference", "data");

const PORT = bridgePort(process.argv);

const P = surface.paths;
const SD = surface.staticData;
const SO = surface.statOracle;
const FORM = SO.metamorphForms.First;
/**
 * HP is counted in FIFTEENS. The type record stores the small number, the
 * multiplier applies to THAT, and the ×15 comes last — the rounding sits
 * between the two, which is why a champion's health is always a multiple of
 * 15 and why scaling the big number instead misses by a few points (measured:
 * 71 of 80 stage champions off by 2..7 HP that way, none this).
 */
const HP_SCALE = surface.staticData.heroType.hpUnit;

/** The game's own sheet for a champion type at a level and rank. */
async function sheetOf(heroPath, typeId, level, grade) {
  const res = await get("/hero-stats", {
    hero: heroPath,
    heroType: `${SD.heroTypeByIdPath}.#${typeId}`,
    level,
    grade,
    form: FORM,
    statsType: SO.extensionsType,
    statsMethod: SO.baseStatsMethod,
    members: [P.heroTypeRefField, P.heroTypeIdField, P.heroLevelField, P.heroGradeField].join(","),
  });
  if (res.error) throw new Error(`hero-stats ${typeId}@${level}/${grade}: ${res.error}`);
  const scale = surface.battle.fixedScale;
  const s = res.stats;
  return {
    hp: s.Health / scale,
    atk: s.Attack / scale,
    def: s.Defence / scale,
  };
}

/**
 * The game's Fixed is an i64 of 2^32 sub-units, so a decoded stat cannot pass
 * 2^31 — the boss types with six-figure base HP hit that ceiling well before
 * level 350 and read exactly the maximum. Such an observation says nothing
 * about the multiplier and must not narrow it.
 */
const FIXED_MAX = 2 ** 31;
const saturated = (value) => value >= FIXED_MAX - 1;

/**
 * The multiplier interval one rounded observation allows: the game printed
 * `value`, so the true product sat within half a unit of it.
 */
function interval(value, base) {
  if (!base || saturated(value)) return null;
  return [(value - 0.5) / base, (value + 0.5) / base];
}

function intersect(a, b) {
  if (!a) return b;
  if (!b) return a;
  return [Math.max(a[0], b[0]), Math.min(a[1], b[1])];
}

async function main() {
  try {
    await get("/status", {});
  } catch {
    console.error(`bridge unreachable on :${PORT} — start the game first`);
    process.exitCode = 1;
    return;
  }

  // A template hero to clone: any champion the account owns.
  const roster = await get("/champions", {});
  const template = (roster.champions ?? [])[0];
  if (!template) {
    console.error("no champions on this account — nothing to clone");
    process.exitCode = 1;
    return;
  }
  const heroPath = `${P.heroById}.#${template.id}`;

  // Champion types with the LARGEST bases pin the multiplier tightest (the
  // rounding is half a unit whatever the base is).
  const types = [];
  for (let from = 0; from < Infinity; from += 200) {
    const page = await get("/static-list", {
      key: "staticData.heroTypesPath",
      fields: `${SD.idField},${SD.heroType.baseStatsField}`,
      from,
      count: 200,
    });
    if (page.error) throw new Error(`/static-list: ${page.error}`);
    for (const item of page.items ?? []) {
      const stats = item[SD.heroType.baseStatsField];
      if (stats)
        types.push({
          id: item[SD.idField],
          hp: stats.Health,
          atk: stats.Attack,
          def: stats.Defence,
        });
    }
    if (from + 200 >= page.total) break;
  }
  // Every (level, grade) the game's own stages field.
  const lineups = JSON.parse(readFileSync(join(dataDir, "stage-lineups.json"), "utf8")).lineups;
  const pairs = new Set();
  for (const entry of Object.values(lineups)) {
    for (const [, level, grade] of entry.champions ?? []) pairs.add(`${level}:${grade}`);
  }
  const wanted = [...pairs]
    .map((k) => k.split(":").map(Number))
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]);

  // References across the SIZE RANGE, not just the biggest. A big base pins
  // the multiplier tightest — the rounding is half a unit whatever the base
  // is — but the giant boss types saturate the Fixed partway up the ladder
  // and say nothing after that. Taking a spread means the giants pin the low
  // and middle rows to a billionth while ordinary champions carry the top,
  // and no row ends up pinned only as tightly as its smallest witness (the
  // 15-point miss on a billion-HP Hydra head, measured).
  const sized = [...types]
    .filter((t) => t.hp > 0 && t.atk > 0 && t.def > 0)
    .sort((a, b) => b.hp * HP_SCALE + b.atk + b.def - (a.hp * HP_SCALE + a.atk + a.def));
  const hardest = wanted.reduce((a, b) => (b[0] * 10 + b[1] > a[0] * 10 + a[1] ? b : a));
  const refs = sized.slice(0, 4); // the giants — tightest where they still fit
  for (const cand of sized) {
    if (refs.length >= 8) break;
    if (refs.some((r) => r.id === cand.id)) continue;
    const s = await sheetOf(heroPath, cand.id, hardest[0], hardest[1]);
    if (saturated(s.hp) || saturated(s.atk) || saturated(s.def)) continue;
    refs.push(cand); // …and the biggest that survive the top of the ladder
  }
  console.log(`champion types: ${types.length}; references ${refs.map((r) => r.id).join(", ")}`);
  console.log(`measuring ${wanted.length} (level, grade) pairs × ${refs.length} references`);

  const scale = {};
  let widest = 0;
  for (const [level, grade] of wanted) {
    let range = null;
    for (const ref of refs) {
      const s = await sheetOf(heroPath, ref.id, level, grade);
      range = intersect(range, interval(s.atk, ref.atk));
      range = intersect(range, interval(s.def, ref.def));
      // Health is tested for the ceiling BEFORE its /15: the clamp lands on
      // the full number, and a fifteenth of it looks perfectly ordinary.
      range = intersect(range, saturated(s.hp) ? null : interval(s.hp / HP_SCALE, ref.hp));
    }
    if (range == null) throw new Error(`every reference saturated at ${level}/${grade}`);
    if (range[0] > range[1]) throw new Error(`no single multiplier fits ${level}/${grade}`);
    widest = Math.max(widest, range[1] - range[0]);
    // Kept to nine places: the surviving interval can be as narrow as ~1e-6,
    // and a multiplier rounded coarser than its own interval would land
    // outside it — off by one on some champion's ATK, for no reason at all.
    scale[`${level}:${grade}`] = Math.round(((range[0] + range[1]) / 2) * 1e9) / 1e9;
    if (Object.keys(scale).length % 40 === 0)
      console.log(`  ${Object.keys(scale).length}/${wanted.length}`);
  }
  console.log(`widest surviving interval: ${widest.toExponential(2)}`);

  const out = {
    _comment:
      "Champion stat SCALE: 'level:grade' -> the ONE multiplier that turns a champion type's DefaultBaseStats into her real stats (HP's base is ×15; SPD/RES/ACC do not scale). stat = round(base × m). Measured against the game's own calculator by scripts/dump-hero-scale.mjs — one entry per (level, grade) the game's stages use. Regenerate after a game update that touches levelling or ranks.",
    source: "bridge /hero-stats (GetBaseStats on a detached hero)",
    pairs: Object.keys(scale).length,
    scale,
  };
  writeFileSync(join(dataDir, "hero-stat-scale.json"), JSON.stringify(out, null, 1));
  console.log(
    `wrote ${Object.keys(scale).length} multipliers -> docs/reference/data/hero-stat-scale.json`,
  );

  const checks = Number(arg("check", 0));
  if (checks > 0) await verify(heroPath, types, lineups, scale, checks);
}

/** Re-asks the game for real stage champions and compares against the table. */
async function verify(heroPath, types, lineups, scale, count) {
  const byId = new Map(types.map((t) => [t.id, t]));
  const triples = new Set();
  for (const entry of Object.values(lineups)) {
    for (const [typeId, level, grade] of entry.champions ?? [])
      triples.add(`${typeId}:${level}:${grade}`);
  }
  const all = [...triples];
  const step = Math.max(1, Math.floor(all.length / count));
  let checked = 0;
  const wrong = [];
  for (let i = 0; i < all.length && checked < count; i += step) {
    const [typeId, level, grade] = all[i].split(":").map(Number);
    const base = byId.get(typeId);
    if (!base) continue;
    const m = scale[`${level}:${grade}`];
    const actual = await sheetOf(heroPath, typeId, level, grade);
    checked++;
    const want = {
      hp: Math.round(base.hp * m) * HP_SCALE,
      atk: Math.round(base.atk * m),
      def: Math.round(base.def * m),
    };
    for (const k of ["hp", "atk", "def"]) {
      if (Math.abs(want[k] - actual[k]) > 0) {
        wrong.push(`${typeId}@${level}/${grade} ${k}: table ${want[k]} vs game ${actual[k]}`);
      }
    }
  }
  console.log(`checked ${checked} real stage champions — ${wrong.length} mismatches`);
  for (const line of wrong.slice(0, 20)) console.log(`  ${line}`);
  if (wrong.length > 0) process.exitCode = 1;
}

await main();
