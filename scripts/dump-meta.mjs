#!/usr/bin/env node
// Meta-corpus dump + distill — READ-ONLY, rerunnable. Refresh after game
// updates. Produces the three account-independent corpora the roster/optimizer
// track reads offline (BACKLOG A5/A7/A9):
//
//   docs/reference/data/blessings.json      blessing id -> key/name/rarity/divinity (+ per-rank text)
//   docs/reference/data/relics.json         relic id    -> name/rarity/group/granted skills (+ per-level text)
//   docs/reference/data/artifact-sets.json  setKindId  -> key/name/pieces/stat+skill bonuses/texts
//   docs/reference/data/mastery-tree.json   mastery id -> tree/row/col/parents/children (+name)
//   docs/reference/data/skill-books.json    skill book type -> the game's level-list label
//
//   node scripts/dump-meta.mjs [--port N] [--only blessings|relics|sets|masteries|books]
//
// Needs the bridge's /static-list + /static-names endpoints (a plugin
// that has them). All list paths and field names come from the SSOT
// (shared/game-surface.json); ids are numeric (enum ids resolve through
// /static-names' `_key` join) so battle-side ints (BlessingId, setKindId)
// look up directly.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bridgeFetch, bridgePort, requireEnglishClient } from "./bridge-port.mjs";
import { snapFixed } from "./fixed-point.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const surface = JSON.parse(readFileSync(join(root, "shared", "game-surface.json"), "utf8"));

const argv = process.argv.slice(2);
const flag = (name) => {
  const i = argv.indexOf(name);
  return i === -1 ? null : argv[i + 1];
};

const PORT = bridgePort();
const BASE = `http://localhost:${PORT}`;
// The corpora hold English names: never write another language into them.
await requireEnglishClient(BASE);
const get = (u) => bridgeFetch(BASE + u).then((r) => r.json());

const SD = surface.staticData;
const dataDir = join(root, "docs", "reference", "data");

/** Every record of an SSOT-named static list (fields whitelist mandatory). */
async function staticList(key, fields) {
  const page = await get(
    `/static-list?key=${encodeURIComponent(key)}&fields=${encodeURIComponent(fields.join(","))}&from=0&count=500`,
  );
  if (page.error) throw new Error(`/static-list ${key}: ${page.error}`);
  return page.items ?? [];
}

/** Numeric-id -> {_key, <field>: localized} map of an SSOT-named list.
 * `idField` overrides the SSOT default for records whose id member is named
 * differently (ArtifactSetInfo keys on ArtifactSetKindId). */
async function staticNames(key, fields, idField) {
  const idPart = idField ? `&idField=${encodeURIComponent(idField)}` : "";
  const map = await get(
    `/static-names?key=${encodeURIComponent(key)}&fields=${encodeURIComponent(fields.join(","))}${idPart}`,
  );
  if (map.error) throw new Error(`/static-names ${key}: ${map.error}`);
  return map;
}

/** One l10n key through the game's own Localizer (`/localize-debug` tries
 * every storage; the static-data texts answer from Server). Null when the
 * game has no text for it — the Localizer then echoes the key itself, which
 * is how a blessing rank that changes only stats reads as "no text". */
async function localize(key) {
  const j = await get(`/localize-debug?key=${encodeURIComponent(key)}`);
  const results = j?.results ?? {};
  const text = results.Server ?? results.Client ?? null;
  return typeof text === "string" && text.length > 0 && text !== key ? text : null;
}

/** Joins list records (enum ids render as NAMES) to numeric ids via _key. */
function numericIdByEnumKey(names) {
  const byKey = {};
  for (const [id, entry] of Object.entries(names)) {
    if (entry?._key) byKey[entry._key] = Number(id);
  }
  return byKey;
}

async function dumpBlessings() {
  const B = SD.blessing;
  const records = await staticList("staticData.blessingsPath", [
    SD.idField,
    B.rarityField,
    B.divinityField,
  ]);
  const names = await staticNames("staticData.blessingsPath", [B.nameField, B.descriptionField]);
  const idByKey = numericIdByEnumKey(names);
  const rules = await awakeningRules();
  const rankCount = Math.max(0, ...Object.values(rules.statsByRarity).map((r) => r.grades.length));
  const blessings = [];
  for (const r of records) {
    const key = r[SD.idField];
    const id = idByKey[key];
    if (id == null) continue;
    blessings.push({
      id,
      key,
      name: names[String(id)]?.[B.nameField] ?? null,
      description: names[String(id)]?.[B.descriptionField] ?? null,
      rarity: r[B.rarityField] ?? null,
      divinity: r[B.divinityField] ?? null,
      // What each awakening rank adds, in the game's words — the key is
      // rebuilt from the SSOT template (its record kills the client when
      // walked; see `staticData.blessing._levelDescriptionComment`). Ranks
      // without a text (stat-only ranks) are simply absent.
      levels: await blessingLevels(id, rankCount),
    });
  }
  blessings.sort((a, b) => a.id - b.id);
  const out = {
    _comment:
      "DISTILLED blessing corpus: BlessingTypeId (numeric — matches the battle-side BlessingId int) -> key/name/rarity/divinity/description, and `levels`: what each awakening rank ADDS in the game's own words ([{rank, description}], only the ranks that change the skill — the champion screen's per-star list, key per SSOT staticData.blessing.levelDescriptionKey), plus `rules`: the stat bonuses an awakening RANK grants, by the champion's RARITY (they do not depend on the blessing) — statsByRarity[rarityName] = { rarity: HeroRarity int, grades: [ { grade, bonuses: [ { stat, value, absolute } ] } ] }, one entry per rank 1..6, each rank's bonus on top of the ranks below it. Captured through the walk the SSOT staticData._doubleAscendComment describes. The hero's own rank is her DoubleAscendGrade. Regenerated by scripts/dump-meta.mjs.",
    source: "bridge /static-list + /static-names + /appmodel-inspect + /localize-debug",
    rules,
    blessings,
  };
  writeFileSync(join(dataDir, "blessings.json"), JSON.stringify(out, null, 1));
  console.log(`blessings: ${blessings.length} -> docs/reference/data/blessings.json`);
}

/** A blessing's per-rank texts: the SSOT key template with the id and the
 * rank (zero-padded to `levelDescriptionRankDigits`) filled in, asked of the
 * Localizer per rank; ranks the game has no line for are left out. */
async function blessingLevels(id, rankCount) {
  const B = SD.blessing;
  const levels = [];
  for (let rank = 1; rank <= rankCount; rank++) {
    const key = B.levelDescriptionKey
      .replace("{id}", String(id))
      .replace("{rank}", String(rank).padStart(B.levelDescriptionRankDigits, "0"));
    const description = await localize(key);
    if (description != null) levels.push({ rank, description });
  }
  return levels;
}

/**
 * The awakening RULES: what an awakening rank is worth in stats, per champion
 * rarity — walked exactly like `masteryBonuses` (dictionary `_entries.#i`
 * with `hashCode` as the enum int, the list by `#N`, the inner dictionary
 * through `_entries` again). SSOT `staticData._doubleAscendComment` says
 * which neighbouring path must NOT be walked.
 */
async function awakeningRules() {
  const D = SD.doubleAscend;
  const byRarity = `${D.dataPath}.${D.blessingStatsByRarityField}`;
  const dict = await get(`/appmodel-inspect?path=${encodeURIComponent(byRarity)}`);
  const names = (dict.entries ?? []).map((e) => e.key);
  const statsByRarity = {};
  for (let i = 0; i < names.length; i++) {
    const entry = await inspect(`${byRarity}._entries.#${i}`);
    const listPath = `${byRarity}._entries.#${i}.value`;
    const count = (await inspect(listPath))?._size ?? 0;
    const grades = [];
    for (let g = 0; g < count; g++) {
      const stats = await inspect(`${listPath}.#${g}`);
      const bonusesPath = `${listPath}.#${g}.${D.statBonusByKindIdField}`;
      const bonusCount = (await inspect(bonusesPath))?._count ?? 0;
      const bonuses = [];
      for (let b = 0; b < bonusCount; b++) {
        const bonus = await readStatBonus(`${bonusesPath}._entries.#${b}.value`);
        bonuses.push(bonus ?? { stat: null, value: null, absolute: null });
      }
      // The grade renders by NAME (Stars6); its rank is the list position.
      grades.push({ grade: g + 1, gradeName: stats?.[D.gradeField] ?? null, bonuses });
    }
    statsByRarity[names[i]] = { rarity: entry?.hashCode ?? null, grades };
  }
  return { statsByRarity };
}

/** One StatBonus record at `path`, decoded. The generic renderer stops at
 *  its Fixed value (a type marker), so the value is walked one level further
 *  and read through its raw field, in fixed point. Every bonus the game
 *  stores — a set tier's, a mastery's, a relic ladder's rung, a blessing
 *  rank's — is this one shape, read here once. Null when nothing is there. */
async function readStatBonus(path) {
  const SB = SD.artifactSet.statBonus;
  const bonus = await inspect(path);
  if (!bonus) return null;
  const fixed = await inspect(`${path}.${SB.valueField}`);
  const raw = fixed?.[SB.rawValueField];
  return {
    stat: bonus[SB.statField] ?? null,
    value: snapFixed(raw),
    absolute: bonus[SB.absoluteField] ?? null,
  };
}

/** One flat object dump at a model path ({member name -> value}), or null. */
async function inspect(path) {
  const j = await get(`/appmodel-inspect?path=${encodeURIComponent(path)}`);
  if (j.error || !j.members) return null;
  return Object.fromEntries(j.members.map((m) => [m.name, m.value]));
}

/**
 * The tier list of a VARIABLE set. The generic list renderer stops one level
 * deep (a tier's StatBonuses arrives as a type marker), so each tier's
 * bonuses are walked explicitly via /appmodel-inspect — Fixed values there
 * are markers too, decoded through their raw field.
 */
async function subSetTiers(setIndex) {
  const S = SD.artifactSet;
  const basePath = `${SD.artifactSetInfosPath}.#${setIndex}.${S.subSetInfosField}`;
  const tiers = [];
  for (let t = 0; ; t++) {
    const tier = await inspect(`${basePath}.#${t}`);
    if (!tier) break;
    const count = tier[S.subSet.countField];
    const statBonuses = [];
    for (let s = 0; ; s++) {
      const bonusPath = `${basePath}.#${t}.${S.subSet.statBonusesField}.#${s}`;
      const bonus = await readStatBonus(bonusPath);
      if (!bonus) break;
      statBonuses.push(bonus);
    }
    // Tiers grant their OWN battle skill (ignore-DEF ladders, AoE damage
    // riders — found live; the set-level SkillBonus is null on
    // every variable set, so dropping this hid those grants entirely).
    const skillBonus = await inspect(`${basePath}.#${t}.${S.skillBonusField}`);
    const skillTypeId = skillBonus?.[S.skillBonus.skillTypeIdField] ?? null;
    if (count > 0 && (statBonuses.length > 0 || skillTypeId != null)) {
      // The tier's own line, as the game's tooltip writes it ("Set Bonus
      // (9 pcs.): …"): its Description key, asked of the Localizer.
      const descKey = (await inspect(`${basePath}.#${t}.${S.subSet.descriptionField}`))?.[
        SD.localization.keyField
      ];
      const description = descKey ? await localize(descKey) : null;
      tiers.push({
        count,
        ...(description != null ? { description } : {}),
        statBonuses,
        ...(skillTypeId != null
          ? { skillBonus: { [S.skillBonus.skillTypeIdField]: skillTypeId } }
          : {}),
      });
    }
  }
  return tiers;
}

/** A localized text, or null when the Localizer returned only the baked
 * placeholder template for the record's enum key ("IncreaseStaminaAndSpdAndAcc"
 * -> "Increase stamina and spd and acc artifact set name") — i.e. the game has
 * no real localization: an unreleased record living in static data only.
 * A template always APPENDS words to the key, so only a strictly longer
 * match is a placeholder — in English several real set names ARE their key
 * verbatim (Defense, Accuracy, Resistance, Shield; found when
 * the client language flipped and this nulled genuine names). */
function localizedOrNull(text, key) {
  if (typeof text !== "string" || text.length === 0) return null;
  const squeezed = text.replaceAll(" ", "").toLowerCase();
  const k = String(key).toLowerCase();
  return squeezed.startsWith(k) && squeezed.length > k.length ? null : text;
}

/** A PRIMITIVE list's elements (List<int>, List<StatKindId>) — the walker
 * returns those as `items`, which is the ONLY safe way to read them: indexing
 * one with `#N` reads the inline value bytes as a pointer and kills the game
 * (battle-engine.md CRASH LESSON #2). Empty for a null/absent list. */
async function primitiveItems(path) {
  const j = await get(`/appmodel-inspect?path=${encodeURIComponent(path)}`);
  return Array.isArray(j?.items) ? j.items : [];
}

/**
 * Relic static data (94 RelicType records). Unlike blessings, relic ids are
 * plain Int32 — no enum `_key` join, so /static-list carries the id directly
 * and /static-names only supplies the localized text.
 *
 * What ships and why: the SKILL ids are the relic's combat effect (the damage
 * track scores them like any other grant), and StatsBonus names WHICH stats a
 * relic carries in the order they OPEN. Their values are a function of the
 * owned relic's level through the RULES below (`relicRules`) — static data,
 * so the ladders ship beside the identities and the account's own relic row
 * supplies only the level they are read at.
 */
async function dumpRelics() {
  const R = SD.relic;
  const records = await staticList("staticData.relicsPath", [
    SD.idField,
    R.rarityField,
    R.superGroupField,
    R.groupField,
    R.statusField,
  ]);
  const names = await staticNames("staticData.relicsPath", [R.nameField, R.descriptionField]);
  const relics = [];
  for (const [i, r] of records.entries()) {
    const id = r[SD.idField];
    if (id == null) continue;
    const text = names[String(id)] ?? {};
    const base = `${SD.relicsPath}.#${i}`;
    relics.push({
      id,
      name: localizedOrNull(text[R.nameField], `relic/name?id=${id}`) ?? null,
      description: localizedOrNull(text[R.descriptionField], `relic/description?id=${id}`) ?? null,
      rarity: r[R.rarityField] ?? null,
      superGroup: r[R.superGroupField] ?? null,
      group: r[R.groupField] ?? null,
      status: r[R.statusField] ?? null,
      // The combat effect — 3000xxx sub-skills, joined against the skill
      // corpus exactly like a blessing's 600xxx grant.
      skillIds: await primitiveItems(`${base}.${R.skillIdsField}`),
      // Which stats the relic carries (values are level-dependent account
      // state — see the doc comment).
      statsBonus: await primitiveItems(`${base}.${R.statsBonusField}`),
      // Its gem slots' shapes in the game's order: the slots every relic of
      // this kind has, owned or not.
      sockets: await primitiveItems(`${base}.${R.socketsField}`),
      // What each skill level of its effect adds, in the game's words.
      skillLevels: await relicSkillLevels(base),
    });
  }
  relics.sort((a, b) => a.id - b.id);
  const rules = await relicRules();
  const out = {
    _comment:
      "DISTILLED relic corpus: relic Id (plain Int32) -> name/description/rarity/superGroup/group/status, the SkillIds its effect grants (3000xxx sub-skills, joinable against skill-formulas.json like a blessing's 600xxx grant), StatsBonus — WHICH stats the relic carries, in the order they open — sockets (its gem slots' shapes in the game's order, RelicType.Sockets) and skillLevels: what each SKILL LEVEL of the effect adds in the game's own words ([{level, description}], levels 2..6; the description is the level-1 wording; from RelicType.SkillLevelDescriptions per SSOT staticData.relic._skillLevelDescriptionsComment). `rules` turns those names into values: statOpeningLevels[i] is the relic level at which a relic's i-th stat opens, and that stat is then read at statValueByLevel[stat][relicLevel - statOpeningLevels[i]] (verified live against a captured sheet; SSOT staticData.relic._rulesComment). Every value is flat points except CriticalDamage, a fraction that adds directly to the crit axis. maxLevelByRank is the level ceiling per rank; basicRankByRarity the rank a relic drops at. skillLevelByRelicLevel[relicLevel] is the level the granted skill is read at (the formulas' relicSkillLevel var), asked of the game's own GetRelicSkillLevelByRelicLevel per level. A champion wears exactly ONE relic (HeroActivatedRelicsLimit = 1). `rules` also carries the price tables (levelPrices keyed by the level REACHED; sellPrices/deactivationPrices and the stone* pair keyed by rarity; each a resource-name -> amount map), rankUpItemByRank (the Basalt item one rank-up item of that rank costs) and the storage caps. `stones` lists the gem kinds: id, name, description, rarity, shape (a gem fits only a socket of its shape), superGroup, skillIds. superGroups, groups, stoneGroups and stoneShapes are [{key, name}] in the order the game lists them, named as the game names them (SSOT staticData.relic._groupNamesComment). Regenerated by scripts/dump-meta.mjs.",
    source: "bridge /static-list + /static-names + /appmodel-inspect + /localize-debug",
    rules,
    relics,
    stones: await relicStones(),
    // What the game calls each group and shape, in the order it lists them.
    superGroups: await enumNames(R.superGroupEnumType, R.superGroupExtType, R.groupNameMethod),
    groups: await enumNames(R.groupEnumType, R.groupExtType, R.groupNameMethod),
    stoneGroups: await enumNames(
      R.stoneSuperGroupEnumType,
      R.stoneSuperGroupExtType,
      R.stoneGroupNameMethod,
    ),
    stoneShapes: await enumNames(R.shapeEnumType, R.shapeExtType, R.shapeNameMethod),
  };
  writeFileSync(join(dataDir, "relics.json"), JSON.stringify(out, null, 1));
  const named = relics.filter((r) => r.name != null).length;
  console.log(
    `relics: ${relics.length} (${named} named, ${relics.filter((r) => r.skillIds.length > 0).length} with a granted skill) -> docs/reference/data/relics.json`,
  );
}

/** A relic's per-skill-level texts: the record's own SkillLevelDescriptions
 * list ({CombinedId '<relicId>_<skillLevel>', Description key}), each key
 * asked of the Localizer. The list is reference-typed, so `#j` is safe. */
async function relicSkillLevels(relicBase) {
  const R = SD.relic;
  const LB = R.skillLevelBonus;
  const listPath = `${relicBase}.${R.skillLevelDescriptionsField}`;
  const list = await get(`/appmodel-inspect?path=${encodeURIComponent(listPath)}`);
  const items = Array.isArray(list?.items) ? list.items : [];
  const out = [];
  for (let j = 0; j < items.length; j++) {
    const combined = String(items[j]?.[LB.combinedIdField] ?? "");
    const level = Number(combined.split("_")[1]);
    if (!Number.isFinite(level)) continue;
    const key = (await inspect(`${listPath}.#${j}.${LB.descriptionField}`))?.[
      SD.localization.keyField
    ];
    const description = key ? await localize(key) : null;
    if (description != null) out.push({ level, description });
  }
  return out.sort((a, b) => a.level - b.level);
}

/**
 * The relic RULES — what turns a relic's named stats into values (SSOT
 * `staticData.relic._rulesComment`): the per-stat value ladder by relic
 * level, the levels at which a relic's 1st/2nd/3rd stat opens, the level
 * ceiling per rank and the rank a rarity drops at. Static data, not account
 * state, so it ships with the identities; the account's relic row supplies
 * the LEVEL a ladder is read at.
 *
 * The dictionaries are walked through `_entries.#i` like `masteryBonuses`
 * (an enum key's NAME comes from the dictionary's own `entries`, listed in
 * the same order); a stat's ladder is a reference-type list, so `#level`
 * indexes it safely.
 */
async function relicRules() {
  const R = SD.relic;
  const root = R.dataPath;
  const dump = async (member) =>
    get(`/appmodel-inspect?path=${encodeURIComponent(`${root}.${member}`)}`);
  const entryMap = async (member) =>
    Object.fromEntries(((await dump(member)).entries ?? []).map((e) => [e.key, e.value]));
  const statOpeningLevels = await primitiveItems(`${root}.${R.statOpeningLevelsField}`);
  const maxLevelByRank = await entryMap(R.maxLevelByRankField);
  const basicRankByRarity = await entryMap(R.basicRankByRarityField);
  const ladders = `${root}.${R.statValueByLevelField}`;
  const statValueByLevel = {};
  for (const [i, e] of ((await dump(R.statValueByLevelField)).entries ?? []).entries()) {
    const ladderPath = `${ladders}._entries.#${i}.value`;
    const count = (await inspect(ladderPath))?._size ?? 0;
    const values = [];
    for (let level = 0; level < count; level++) {
      const bonus = await readStatBonus(`${ladderPath}.#${level}`);
      values.push({ value: bonus?.value ?? null, absolute: bonus?.absolute ?? null });
    }
    statValueByLevel[e.key] = values;
  }
  // The granted skill's level per relic level, asked of the game's own
  // method (the dictionary's Int32 values render as a pointer through the
  // walker — see the SSOT comment): one static call per level, 0 up to the
  // highest rank's ceiling, indexed by relic level.
  const top = Math.max(0, ...Object.values(maxLevelByRank));
  const skillLevelByRelicLevel = [];
  for (let level = 0; level <= top; level++) {
    const args = `ap:${root};i:${level}`;
    const call = await get(
      `/call-static?type=${encodeURIComponent(surface.statOracle.relicExtensionsType)}&method=${encodeURIComponent(R.skillLevelMethod)}&args=${encodeURIComponent(args)}`,
    );
    if (!call.ok || typeof call.returned !== "number") {
      throw new Error(`relic skill level at ${level}: ${JSON.stringify(call).slice(0, 200)}`);
    }
    skillLevelByRelicLevel.push(call.returned);
  }
  // Price tables: each value is a Resources whose amounts sit in its raw
  // dictionary keyed by resource name — read entry by entry, never by #N on
  // the dictionary itself (the masteryBonusByIdPath pattern).
  const prices = async (member) => {
    const out = {};
    for (const [i, e] of ((await dump(member)).entries ?? []).entries()) {
      const raw = await get(
        `/appmodel-inspect?path=${encodeURIComponent(`${root}.${member}._entries.#${i}.value.${surface.price.rawValues}`)}`,
      );
      out[e.key] = Object.fromEntries((raw.entries ?? []).map((x) => [x.key, x.value]));
    }
    return out;
  };
  const scalar = async (member) =>
    ((await get(`/appmodel-inspect?path=${encodeURIComponent(root)}`)).members ?? []).find(
      (m) => m.name === member,
    )?.value ?? null;
  return {
    statOpeningLevels,
    statValueByLevel,
    maxLevelByRank,
    basicRankByRarity,
    skillLevelByRelicLevel,
    levelPrices: await prices(R.levelPricesField),
    sellPrices: await prices(R.sellPricesField),
    deactivationPrices: await prices(R.deactivationPricesField),
    stoneSellPrices: await prices(R.stoneSellPricesField),
    stoneDeactivationPrices: await prices(R.stoneDeactivationPricesField),
    rankUpItemByRank: await entryMap(R.rankUpItemByRankField),
    maxStorageRelics: await scalar(R.maxStorageRelicsField),
    maxStorageStones: await scalar(R.maxStorageStonesField),
  };
}

/** An enum's members in value order (None = 0 skipped), each with the name
 * the game's own view-model extension gives it: [{key, name}]. */
async function enumNames(enumType, extType, method) {
  const probe = await get(`/probe-type?name=${encodeURIComponent(enumType)}`);
  if (!probe.enum)
    throw new Error(`${enumType}: not an enum (${JSON.stringify(probe).slice(0, 200)})`);
  const out = [];
  for (const { name: key, value } of [...probe.values].sort((a, b) => a.value - b.value)) {
    if (value === 0) continue;
    const call = await get(
      `/call-static?type=${encodeURIComponent(extType)}&method=${encodeURIComponent(method)}&arg=${value}`,
    );
    if (!call.ok)
      throw new Error(`${extType}.${method}(${key}): ${JSON.stringify(call).slice(0, 200)}`);
    out.push({ key, name: call.returned });
  }
  return out;
}

/** Gem (relic stone) kinds — identity, shape, rarity, group, effect text. */
async function relicStones() {
  const S = SD.relicStone;
  const records = await staticList("staticData.relicStonesPath", [
    SD.idField,
    S.rarityField,
    S.shapeField,
    S.superGroupField,
  ]);
  const names = await staticNames("staticData.relicStonesPath", [S.nameField, S.descriptionField]);
  const stones = [];
  for (const [i, r] of records.entries()) {
    const id = r[SD.idField];
    if (id == null) continue;
    const text = names[String(id)] ?? {};
    stones.push({
      id,
      name: text[S.nameField] ?? null,
      description: text[S.descriptionField] ?? null,
      rarity: r[S.rarityField] ?? null,
      shape: r[S.shapeField] ?? null,
      superGroup: r[S.superGroupField] ?? null,
      skillIds: await primitiveItems(`${SD.relicStonesPath}.#${i}.${S.skillIdsField}`),
    });
  }
  return stones.sort((a, b) => a.id - b.id);
}

async function dumpArtifactSets() {
  const S = SD.artifactSet;
  const records = await staticList("staticData.artifactSetInfosPath", [
    S.kindField,
    S.countField,
    S.statBonusField,
    S.statBonusesField,
    S.subSetInfosField,
    S.skillBonusField,
  ]);
  const names = await staticNames(
    "staticData.artifactSetInfosPath",
    [S.nameField, S.shortDescriptionField, S.descriptionField],
    S.kindField,
  );
  const idByKey = numericIdByEnumKey(names);
  const SB = S.statBonus;
  const bonus = (b) =>
    b == null
      ? null
      : {
          stat: b[SB.statField] ?? null,
          value: b[SB.valueField] ?? null,
          absolute: b[SB.absoluteField] ?? null,
        };
  const sets = [];
  for (let index = 0; index < records.length; index++) {
    const r = records[index];
    const key = r[S.kindField];
    const id = idByKey[key];
    if (id == null) continue;
    const single = bonus(r[S.statBonusField]);
    const multi = (r[S.statBonusesField] ?? []).map(bonus).filter(Boolean);
    // Variable sets: per-piece-count tiers (bonuses are TOTALS at that
    // count, not increments) — the classic fields are empty on them.
    const subSets =
      Array.isArray(r[S.subSetInfosField]) && r[S.subSetInfosField].length > 0
        ? await subSetTiers(index)
        : [];
    sets.push({
      setKindId: id,
      key,
      name: localizedOrNull(names[String(id)]?.[S.nameField], key),
      shortDescription: localizedOrNull(names[String(id)]?.[S.shortDescriptionField], key),
      description: localizedOrNull(names[String(id)]?.[S.descriptionField], key),
      pieces: r[S.countField] ?? null,
      statBonuses: multi.length > 0 ? multi : single ? [single] : [],
      ...(subSets.length > 0 ? { subSets } : {}),
      // Proc sets grant a battle skill; carried as-dumped for the optimizer.
      skillBonus: r[S.skillBonusField] ?? null,
    });
  }
  sets.sort((a, b) => a.setKindId - b.setKindId);
  const out = {
    _comment:
      "DISTILLED artifact-set corpus: setKindId (numeric — matches /artifacts' setKindId) -> name/pieces/stat bonuses (value is a fraction unless absolute)/proc skill. Regenerated by scripts/dump-meta.mjs. description is the game's full set text; a variable set's tiers carry their own tooltip line (description, 'Set Bonus (N pcs.): …'). name/shortDescription/description are null when the game's Localizer returned only the baked placeholder template ('… artifact set name') — an UNRELEASED set that exists in static data only; the UI hides those.",
    source: "bridge /static-list + /static-names + /appmodel-inspect + /localize-debug",
    sets,
  };
  writeFileSync(join(dataDir, "artifact-sets.json"), JSON.stringify(out, null, 1));
  console.log(`artifact sets: ${sets.length} -> docs/reference/data/artifact-sets.json`);
}

/**
 * masteryBonusByIdPath (Dictionary<int, StatBonus>) -> { masteryId: bonus }.
 * The generic walker renders dict ITEMS as null, so this walks the .NET
 * dictionary's `_entries` array directly (BCL internals, not game names —
 * for a non-negative int key the entry's `hashCode` IS the key; static data
 * never deletes, so the first `_count` entries are all live).
 */
async function masteryBonuses() {
  const dictPath = SD.masteryBonusByIdPath;
  const dict = await inspect(dictPath);
  const count = dict?._count ?? 0;
  const byId = {};
  for (let i = 0; i < count; i++) {
    const entry = await inspect(`${dictPath}._entries.#${i}`);
    const id = entry?.hashCode;
    if (id == null) continue;
    const bonus = await readStatBonus(`${dictPath}._entries.#${i}.value`);
    if (!bonus) continue;
    // Lore of Steel is the one record whose StatKindId renders as -1
    // (no enum member): its Value is the SET-BONUS AMPLIFIER fraction.
    const { stat } = bonus;
    byId[id] = { ...bonus, stat: stat === "-1" || stat === -1 ? null : stat };
  }
  return byId;
}

/** Mastery id -> the game's own description text, from the skill corpus
 *  (mastery ids ARE skill ids). Empty when that dump has never run. */
function masteryDescriptions() {
  const path = join(dataDir, "skill-formulas.json");
  if (!existsSync(path)) {
    console.warn("skill-formulas.json missing — masteries dump without descriptions");
    return {};
  }
  const skills = JSON.parse(readFileSync(path, "utf8")).skills ?? [];
  return Object.fromEntries(
    skills.filter((s) => s.description).map((s) => [String(s.id), s.description]),
  );
}

async function dumpMasteryTree() {
  const M = SD.mastery;
  const records = await staticList("staticData.masteryTypesPath", [
    SD.idField,
    M.treeField,
    M.rowField,
    M.columnField,
    M.parentIdsField,
    M.childIdsField,
  ]);
  // Mastery ids ARE skill ids (battle.skillKit.masteryIdRange) — names come
  // from the localized skill-name map, and so does the DESCRIPTION: the
  // skill corpus `scripts/dump-skills.mjs` already wrote carries the game's
  // own text for every one of them (66/66), and two thirds of the tree has
  // no stat bonus at all — without it those nodes are a name and an icon.
  // Read from the file rather than re-asking the bridge: `game:refresh` runs
  // the skill dump first, so it is always the same game build's text.
  const skillNames = await get("/skill-names").catch(() => ({}));
  const skillDescriptions = masteryDescriptions();
  const bonuses = await masteryBonuses();
  const masteries = records
    .map((r) => ({
      id: r[SD.idField],
      name: skillNames[String(r[SD.idField])] ?? null,
      description: skillDescriptions[String(r[SD.idField])] ?? null,
      tree: r[M.treeField] ?? null,
      row: r[M.rowField] ?? null,
      column: r[M.columnField] ?? null,
      parents: r[M.parentIdsField] ?? [],
      children: r[M.childIdsField] ?? [],
      // Plain stat-node bonus, or the set-bonus amplifier (stat null,
      // absolute false — Lore of Steel); absent on proc/battle masteries.
      ...(bonuses[r[SD.idField]] ? { bonus: bonuses[r[SD.idField]] } : {}),
    }))
    .filter((m) => m.id != null)
    .sort((a, b) => a.id - b.id);
  const out = {
    _comment:
      "DISTILLED mastery tree: mastery id (a skill id, 500xxx) -> localized name + the game's own description text (joined from skill-formulas.json, since mastery ids ARE skill ids) + tree/row/column position + parent/child edges + out-of-battle stat bonus where the mastery has one (value is a fraction unless absolute; stat null + absolute false = the Lore-of-Steel SET-BONUS AMPLIFIER, applied per game-surface statOracle._masteriesComment). Regenerated by scripts/dump-meta.mjs. Per-hero learned masteries come from the session model (paths.heroById -> paths.heroMasteryField -> paths.heroMasteriesListField), null until learned.",
    source: "bridge /static-list + /skill-names + /appmodel-inspect",
    masteries,
  };
  writeFileSync(join(dataDir, "mastery-tree.json"), JSON.stringify(out, null, 1));
  const withBonus = masteries.filter((m) => m.bonus).length;
  console.log(
    `masteries: ${masteries.length} (${withBonus} with stat bonus) -> docs/reference/data/mastery-tree.json`,
  );
}

/**
 * How the game labels a skill's level list ("Level 2: Damage +5%") — one
 * format per SkillBonusType, `{0}` the bonus as a whole number. Six strings,
 * but the game's own, so they are captured rather than typed: the UI shows
 * a skill's books in the game's words under its description.
 */
async function dumpSkillBooks() {
  const keys = SD.skillType.bookLabelKeys;
  const labels = {};
  for (const [type, key] of Object.entries(keys)) {
    const text = await localize(key);
    if (text == null) throw new Error(`no label for book type ${type} (${key})`);
    labels[type] = text;
  }
  const out = {
    _comment:
      "The game's own label per skill book type (SkillBonusType -> the skill screen's level-list format, {0} = the bonus as a whole number: a percent for every type but CooltimeTurn, which is turns). Joined against skill-formulas.json `books[].type`. Keys per SSOT staticData.skillType.bookLabelKeys. Regenerated by scripts/dump-meta.mjs --only books.",
    source: "bridge /localize-debug",
    labels,
  };
  writeFileSync(join(dataDir, "skill-books.json"), JSON.stringify(out, null, 1));
  console.log(
    `skill books: ${Object.keys(labels).length} labels -> docs/reference/data/skill-books.json`,
  );
}

async function main() {
  try {
    await get("/status");
  } catch {
    console.error(`bridge unreachable on :${PORT} — start the game first`);
    process.exitCode = 1;
    return;
  }
  const only = flag("--only");
  const wanted = (name) => only == null || only === name;
  if (wanted("blessings")) await dumpBlessings();
  if (wanted("relics")) await dumpRelics();
  if (wanted("sets")) await dumpArtifactSets();
  if (wanted("masteries")) await dumpMasteryTree();
  if (wanted("books")) await dumpSkillBooks();
}

await main();
