#!/usr/bin/env node
// Area/stage corpus dump — READ-ONLY, rerunnable. Refresh after game updates
// (it is part of `npm run game:refresh`), NOT per account and NOT per app
// start: none of this is account state.
//
//   docs/reference/data/stages.json        area -> regions -> per-difficulty stage ids
//   docs/reference/data/area-bonuses.json  the Observatory's per-level bonus table
//
//   node scripts/dump-areas.mjs [--port N]
//
// WHY A CORPUS AND NOT A LIVE READ. Stage lists have no static file anywhere
// in the app, and the UI path the SSOT knows (`paths.stagesPath`) addresses a
// stage by ROW INDEX inside a live screen — reading it means navigating the
// game there, which a background read must never do. The static data behind
// that screen, however, is just sitting on the AppModel, so one dump per game
// update gives the picker everything offline, forever.
//
// The two files are separate because they answer different questions and
// change on different schedules: `stages.json` is the map of the game,
// `area-bonuses.json` is what your account's Observatory adds when you fight
// somewhere on it.
//
// Everything here goes through `/appmodel-inspect` and `/probe-type`, which
// take a path or a type name as a VALUE — so this needs no plugin rebuild and
// no new SSOT entry to walk a new list.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  bridgePort,
  bridgeRead,
  membersOf as members,
  requireEnglishClient,
} from "./bridge-port.mjs";
import { FIXED, snapFixed } from "./fixed-point.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = join(root, "docs", "reference", "data");
const BASE = `http://localhost:${bridgePort()}`;
// The corpora hold English names: never write another language into them.
await requireEnglishClient(BASE);

const surface = JSON.parse(readFileSync(join(root, "shared", "game-surface.json"), "utf8"));

/** Engine stat NAME -> its statKinds id, so modifiers store numbers. */
const STAT_KIND_ID = Object.fromEntries(
  Object.entries(surface.artifacts.statKinds).map(([id, name]) => [name, Number(id)]),
);

const inspect = (path) => bridgeRead("/appmodel-inspect", { path });
const probeType = (name) => bridgeRead("/probe-type", { name });

/** The walked contents of a collection. The walker emits a LIST as `items`
 *  and a DICTIONARY as `entries` — reading only one of them silently yields
 *  an empty corpus, which is exactly what the first run of this script did. */
const listOf = (node) => node.items ?? [];
const dictOf = (node) => node.entries ?? [];

/** Enum name -> numeric value. */
async function enumMap(typeName) {
  const t = await probeType(typeName);
  if (!t.enum) throw new Error(`${typeName} is not an enum`);
  return Object.fromEntries(t.values.map((v) => [v.name, v.value]));
}

/** A `SharedLTextKey` member, resolved three ways: the key itself, the game's
 *  own localized text (CLIENT LANGUAGE at dump time — a language switch is a
 *  `game:refresh` event) and the English default, which survives that. */
async function textKey(path) {
  const m = members(await inspect(path));
  const key = m.Key ?? null;
  let name = null;
  if (key) {
    const loc = await bridgeRead("/localize-debug", { key });
    name = loc.results?.Client ?? null;
    // An unresolved key echoes itself back; that is not a name.
    if (name === key) name = null;
  }
  return {
    nameKey: key,
    name: name ?? m.DefaultValue ?? null,
    defaultName: m.DefaultValue ?? null,
  };
}

/** A `Fixed` member decoded to a real number.
 *
 *  SNAPPED deliberately (`snapFixed`). The game stores these as Q32.32, where
 *  a clean 2% is really 0.019999999785795808; keeping that in a checked-in
 *  corpus would put float noise into every `game:refresh` diff for a
 *  difference of 2e-10 — about a hundred-thousandth of one HP on an endgame
 *  champion. The raw value is a division away if it is ever wanted. */
async function fixedAt(path) {
  const m = members(await inspect(path));
  return snapFixed(m[FIXED.rawField]);
}

/** Stage stat modifiers, as compact tuples `[round, statKindId, value,
 *  flags]` — flags bit 1 = ABSOLUTE (flat points rather than a fraction of
 *  the stat), bit 2 = boss-only. BOTH kinds ADD to the champion's own stat:
 *  the Ultra-Nightmare Demon Lord's own speed is 170 and her stage adds 20,
 *  which is the 190 the clan-boss meta speed-tunes against.
 *
 *  This is where a dungeon's tuning lives — Dragon's Lair Hard 10 adds ACC
 *  330 / RES 290 to its boss, the Demon Lord tiers add ACC/RES per tier — on
 *  top of the champion's own sheet, which the app now computes (her type's
 *  base stats times the (level, grade) multiplier; see
 *  scripts/dump-hero-scale.mjs). */
async function modifiersOf(stageId) {
  let items;
  try {
    items = listOf(await inspect(`StaticData.StageData.StagesById.${stageId}.Modifiers`));
  } catch {
    return [];
  }
  return items
    .filter((m) => STAT_KIND_ID[m?.KindId] != null)
    .map((m) => [
      m.Round ?? 0,
      STAT_KIND_ID[m.KindId],
      m.Value ?? 0,
      (m.IsAbsolute ? 1 : 0) | (m.BossOnly ? 2 : 0),
    ]);
}

/** The champions a stage fields, as compact tuples `[heroTypeId, level, grade,
 *  flags]` — flags bit 1 = a boss slot, bit 2 = THE main boss.
 *
 *  Tuples rather than objects because this is the bulk of the corpus: roughly
 *  2900 stages of five champions each, and named keys would triple the bytes
 *  the app downloads for no extra truth.
 *
 *  Only the first formation is taken; its slot list already spans every round.
 *  The formation's OTHER list, `HydraPool`, is dumped separately by
 *  `hydraPoolOf` — those champions are not slots and must not be mixed in. */
async function lineupOf(stageId) {
  return slotsAt(`StaticData.StageData.StagesById.${stageId}.Formations.#0.HeroSlotsSetup`);
}

/**
 * The champions a Hydra stage can GROW, in the same tuple shape as a line-up.
 *
 * A Hydra raid fields four heads at once out of a roster of six: kill one and
 * another rises from this pool in its place (`StageHeroesFormation.HydraPool`,
 * confirmed live — Season 1 Nightmare fields Decay/Torment/
 * Suffering/Mischief and pools Blight/Wrath). The pool slots carry Round = -1
 * and Slot = -1 because they belong to no wave and no position, which is
 * exactly why they cannot ride in `champions`: a round filter would drop them
 * and a wave read would count them as present from turn one.
 *
 * Empty everywhere but the Hydra, so the key is omitted rather than written as
 * an empty list on ~2900 stages.
 */
async function hydraPoolOf(stageId) {
  return slotsAt(`StaticData.StageData.StagesById.${stageId}.Formations.#0.HydraPool`);
}

/** Champion tuples from any `List<ShortHeroSlotSetup>`. */
async function slotsAt(path) {
  let slots;
  try {
    slots = listOf(await inspect(path));
  } catch {
    return [];
  }
  return slots
    .filter((s) => typeof s?.HeroTypeId === "number")
    .map((s) => [
      s.HeroTypeId,
      s.Level ?? 0,
      // "Stars6" -> 6; the grade is a rank, and the digit is the whole of it.
      Number(String(s.Grade ?? "").replace(/\D/g, "")) || 0,
      (s.IsHeroBoss ? 1 : 0) | (s.IsMainBoss ? 2 : 0),
      // A stage fields up to three ROUNDS, and the slot list is all of them
      // end to end — flattening them lost which wave a champion belongs to.
      s.Round ?? 1,
    ]);
}

// ---------------------------------------------------------------------------
// stages.json — the map of the game
// ---------------------------------------------------------------------------

async function dumpStages() {
  const areaIds = await enumMap("SharedModel.Meta.Stages.AreaTypeId");
  const regionIds = await enumMap("SharedModel.Meta.Stages.RegionTypeId");

  // AreasById / RegionsById are dictionaries keyed by the enum, so every
  // lookup below is by NAME — no index arithmetic that a reordered list
  // could silently break.
  const areasNode = await inspect("StaticData.StageData.AreasById");
  const presentAreas = dictOf(areasNode).map((e) => e.key);

  const areas = [];
  const regions = [];
  // Stage line-ups are the BULK of this capture — ~2.5 MB against ~100 kB for
  // the tree — so they get their own file, which the picker loads on demand
  // rather than the app carrying it in its main bundle.
  const lineups = {};
  // Every stage record is walked once — a few thousand main-thread hops,
  // which is why this is a game-update script and not a sync.
  let walked = 0;
  let done = 0;
  for (const areaKey of presentAreas) {
    const base = `StaticData.StageData.AreasById.${areaKey}`;
    const label = await textKey(`${base}.Name`);
    const regionsNode = await inspect(`${base}.RegionsById`);
    const regionKeys = dictOf(regionsNode).map((e) => e.key);
    areas.push({ id: areaIds[areaKey] ?? null, key: areaKey, ...label, regions: regionKeys });

    for (const regionKey of regionKeys) {
      const rBase = `StaticData.StageData.RegionsById.${regionKey}`;
      const rLabel = await textKey(`${rBase}.Name`);
      const byDiff = await inspect(`${rBase}.StageIdsByDifficulty`);
      const difficulties = {};
      for (const { key: diff } of dictOf(byDiff)) {
        const list = await inspect(`${rBase}.StageIdsByDifficulty.${diff}`);
        // A stage's NUMBER is its position, which is how the game labels
        // them ("Stage 25"). Boss and secret-room positions come from the
        // stage records — the Doom Tower's 132 entries are 120 floors with a
        // boss every 10th, then its 12 secret rooms APPENDED, and a picker
        // that offered "stages 1..132" would be lying about all of it.
        const ids = listOf(list);
        const boss = [];
        const secret = [];
        // A Cursed City stage is a map node, not a rung: `links` (parallel to
        // `ids`) are the stage ids it opens onto, `awaken` the team's total
        // awakening an Awakened stage asks, by position.
        const links = [];
        const awaken = {};
        // Keyed by stage id: the lineups file is a flat lookup.
        for (let i = 0; i < ids.length; i++) {
          const m = members(await inspect(`StaticData.StageData.StagesById.${ids[i]}`));
          if (m.HasBoss === true) boss.push(i + 1);
          if (m.SecretChamber != null && m.SecretChamber !== "null") secret.push(i + 1);
          if (m.CursedCity != null && m.CursedCity !== "null") {
            const at = `StaticData.StageData.StagesById.${ids[i]}`;
            links[i] = listOf(await inspect(`${at}.CursedCity.RelatedStageIds`));
            const sc = members(await inspect(`${at}.StartCondition`));
            if (sc.DoubleAscendCondition != null && sc.DoubleAscendCondition !== "null")
              awaken[i + 1] = members(
                await inspect(`${at}.StartCondition.DoubleAscendCondition`),
              ).TotalGrades;
          }
          const lineup = await lineupOf(ids[i]);
          const mods = await modifiersOf(ids[i]);
          // Only the Hydra has one, and probing every stage for it would cost
          // ~2900 extra hops for ~24 answers — so ask where it can exist.
          const pool = m.IsHydra === true ? await hydraPoolOf(ids[i]) : [];
          if (lineup.length > 0 || mods.length > 0)
            lineups[ids[i]] = {
              champions: lineup,
              modifiers: mods,
              ...(pool.length > 0 ? { pool } : {}),
            };
          walked++;
        }
        difficulties[diff] = {
          ids,
          boss,
          secret,
          ...(links.length ? { links: ids.map((_, i) => links[i] ?? []) } : {}),
          ...(Object.keys(awaken).length ? { awaken } : {}),
        };
      }
      if (++done % 10 === 0) console.log(`  … ${done} regions, ${walked} stages`);
      regions.push({
        id: regionIds[regionKey] ?? null,
        key: regionKey,
        ...rLabel,
        area: areaKey,
        difficulties,
      });
    }
  }
  return { areas, regions, lineups };
}

// ---------------------------------------------------------------------------
// clan bosses — the game's OWN difficulty → stage tables
// ---------------------------------------------------------------------------

/**
 * A clan boss's tiers, straight from `StaticData.AllianceData`, replacing the
 * guess the picker used to make.
 *
 * WHY THIS EXISTS. A clan boss's stage list is not a ladder — the Demon Lord's
 * 24 stages are six tiers across four affinities, and the Hydra's six "season"
 * regions are the same four tiers over and over. With only the stage list to
 * go on, the picker grouped stages by champion LEVEL and hoped each group was
 * a tier. That happens to hold today, but it is a coincidence of the data and
 * it answers neither of the questions that matter: what the tier is CALLED,
 * and which enum member starts a fight there. Both are stated outright here.
 *
 * The three tables are shaped alike (`DifficultyId` → stages) except that the
 * Demon Lord splits its stages by AFFINITY (`StageIdByElement`) where the
 * other two just list them (`StageIds`), so an element-keyed boss keeps its
 * element and a list-keyed one reports `null`.
 */
async function dumpClanBosses() {
  const surfaceBosses = surface.clanBoss.bosses;
  const out = {};
  for (const [key, boss] of Object.entries(surfaceBosses)) {
    const table = CLAN_BOSS_TABLE[key];
    if (!table) continue;
    const byId = await inspect(`StaticData.AllianceData.${table}`);
    const tiers = [];
    for (const { key: diff } of dictOf(byId)) {
      const base = `StaticData.AllianceData.${table}.${diff}`;
      const m = members(await inspect(base));
      // Two shapes, one meaning. `StageIdByElement` keeps the affinity a stage
      // belongs to; `StageIds` is a bare list, so its entries have none.
      let stages;
      try {
        const byElement = dictOf(await inspect(`${base}.StageIdByElement`));
        stages = byElement.map((e) => ({ element: e.key, stageId: Number(e.value) }));
      } catch {
        stages = [];
      }
      if (stages.length === 0)
        stages = listOf(await inspect(`${base}.StageIds`)).map((id) => ({
          element: null,
          stageId: Number(id),
        }));
      tiers.push({
        id: diff,
        // The SSOT is where a tier's user-facing name and its enum VALUE live;
        // this is the join, so it carries the id the two sides agree on.
        health: m.Health ?? null,
        heroTypeId: m.HeroTypeId ?? null,
        level: m.Level ?? null,
        stages,
      });
    }
    out[boss.area] = { boss: key, difficultyEnum: boss.difficultyEnum, tiers };
  }
  return out;
}

/** Boss key → the `StaticData.AllianceData` dictionary holding its tiers. */
const CLAN_BOSS_TABLE = {
  demonLord: "BossTypeById",
  hydra: "HydraTypeById",
  chimera: "ChimeraTypeById",
};

// ---------------------------------------------------------------------------
// area-bonuses.json — what the account's Observatory adds, per area
// ---------------------------------------------------------------------------

async function dumpAreaBonuses() {
  const locationIds = await enumMap("SharedModel.Meta.Village.ObservatoryLocationId");
  const tiersNode = await inspect("StaticData.VillageData.ObservatoryTiers");
  const tierCount = Number(members(tiersNode).Count ?? 0);

  const tiers = [];
  for (let i = 0; i < tierCount; i++) {
    const base = `StaticData.VillageData.ObservatoryTiers.#${i}`;
    const tierId = members(await inspect(base)).TierId;
    const locNode = await inspect(`${base}.LocationIds`);
    const statsNode = await inspect(`${base}.BonusByStatKind`);

    const tracks = {};
    for (const { key: stat } of dictOf(statsNode)) {
      const listPath = `${base}.BonusByStatKind.${stat}`;
      const levels = Number(members(await inspect(listPath)).Count ?? 0);
      // `IsAbsolute` is the game's own answer to "percent or flat" — the one
      // question a screenshot cannot settle, because a track sitting at 0/10
      // shows no unit at all.
      const first = members(await inspect(`${listPath}.#0`));
      const perLevel = [];
      for (let lv = 0; lv < levels; lv++) perLevel.push(await fixedAt(`${listPath}.#${lv}.Value`));
      tracks[stat] = { percent: first.IsAbsolute === false, perLevel };
    }
    tiers.push({ tier: tierId, locations: listOf(locNode), tracks });
  }
  return { locationIds, tiers };
}

// ---------------------------------------------------------------------------

function write(name, doc) {
  const path = join(dataDir, name);
  writeFileSync(path, `${JSON.stringify(doc, null, 1)}\n`, "utf8");
  console.log(`wrote ${path}`);
}

const status = await bridgeRead("/status");
if (!status.logged_in) throw new Error("no active session — log the game in first");

const stages = await dumpStages();
const clanBosses = await dumpClanBosses();
write("stages.json", {
  _comment:
    "Where a fight can happen: every area, its regions, and each region's stages per difficulty. " +
    "A stage's NUMBER is its position in `ids` (the game labels them the same way); `boss` and " +
    "`secret` list the positions that are boss fights and secret rooms. A Cursed City ladder " +
    "adds `links` (parallel to `ids`: the stage ids each stage opens onto — its map) and " +
    "`awaken` (position → the team's total awakening an Awakened stage asks). " +
    "Dumped by scripts/dump-areas.mjs from StaticData.StageData — game data, not account state, " +
    "so it is refreshed on game updates only. `name` is the game's own English default; " +
    "`nameKey` localizes it.",
  _clanBossesComment:
    "A clan boss's stage list is NOT a ladder, so `clanBosses` states the game's own " +
    "difficulty → stage join (StaticData.AllianceData.{BossTypeById,HydraTypeById," +
    "ChimeraTypeById}) instead of leaving the picker to infer tiers by grouping stages on " +
    "champion level. Keyed by AreaTypeId, so a region found in the tree joins straight to it. " +
    "`tiers` run easiest-first; each lists the stages that ARE that tier — the Demon Lord one " +
    "per affinity (`element`), the Hydra one per season and the Chimera one per rotation " +
    "(`element` null, because those tables do not state one). The tier's user-facing NAME and " +
    "the enum value a battle command takes live in the SSOT (clanBoss.bosses[].difficulties), " +
    "keyed by the same `id`.",
  areas: stages.areas,
  regions: stages.regions,
  clanBosses,
});
console.log(`  ${stages.areas.length} areas, ${stages.regions.length} regions`);
for (const [area, cb] of Object.entries(clanBosses))
  console.log(`  ${area}: ${cb.tiers.length} tiers (${cb.tiers.map((t) => t.id).join(", ")})`);

write("stage-lineups.json", {
  _comment:
    "What a stage actually fields, keyed by stage id. `champions`: tuples " +
    "[heroTypeId, level, grade, flags, round] where flags bit 1 = a boss slot, bit 2 = THE " +
    "main boss, and round is which of the stage's up-to-three waves the slot belongs to. " +
    "`modifiers`: tuples [round, statKindId, value, flags] where flags bit 1 = ABSOLUTE (flat " +
    "points, not a fraction of the stat) and bit 2 = boss-only. BOTH kinds ADD to the champion's " +
    "own stat, exactly as a gear line does: the Ultra-Nightmare Demon Lord's own speed is 170 and " +
    "her stage adds 20, which is the 190 the clan-boss meta speed-tunes against. " +
    "`pool` (Hydra only) holds the heads the raid can GROW: four of the six fight at a time and " +
    "killing one raises a pooled head in its place, so these are part of the fight without being " +
    "on the board at turn one — same tuple shape, but Round and Slot are -1 because they belong " +
    "to no wave and no position. Tuples rather than objects because this is the bulk of the capture. Split from " +
    "stages.json so the app loads it only when a picker opens; champion NAMES are not here, the " +
    "app already carries the hero corpus. Dumped by scripts/dump-areas.mjs.",
  lineups: stages.lineups,
});
console.log(`  ${Object.keys(stages.lineups).length} stage line-ups`);

const bonuses = await dumpAreaBonuses();
write("area-bonuses.json", {
  _comment:
    "The Observatory's per-area stat bonuses (the game's AREA BONUSES screen). " +
    "`tiers` are its grades: each covers a set of locations and carries, per stat, the TOTAL at " +
    "each level 1..N (a lookup table, not increments). `percent` is the game's own IsAbsolute " +
    "inverted — percent values are fractions of the champion's base, flat ones add outright. " +
    "An account's own levels are NOT here: they live on " +
    "Village.VillageData.ObservatoryBonusLevelByStatByLocation and are read by the store sync. " +
    "Dumped by scripts/dump-areas.mjs.",
  locationIds: bonuses.locationIds,
  tiers: bonuses.tiers,
});
console.log(
  `  ${bonuses.tiers.length} tiers, ${Object.keys(bonuses.locationIds).length} locations`,
);
