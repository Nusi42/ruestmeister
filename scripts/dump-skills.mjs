#!/usr/bin/env node
// Skill-corpus dump + distill — READ-ONLY, rerunnable. THE reconfirmation tool
// for skill data: run it after every game update (and after new champions
// arrive) to refresh the distilled corpus the damage engine is built on.
//
//   node scripts/dump-skills.mjs [--port N] [--raw <path>] [--chunk 200]
//
// Needs the bridge's /skill-types endpoint (game running with a current
// plugin). What it does:
//   1. pages /skill-types (generic reflected records) across ALL skills;
//   2. distills them via the SSOT's staticData.skillType field names into OUR
//      schema  → docs/reference/data/skill-formulas.json   (checked in;
//      crates/combat's tests re-parse every formula in it, and the app embeds
//      it for damage estimates — rebuild after refreshing);
//   3. regenerates docs/reference/data/skill-formula-analysis.md (identifier
//      frequency, formula families, vocabulary coverage) — diff it to see what
//      a patch changed.
//
// Game truth: names come from /skill-names (localized); all field names come
// from shared/game-surface.json — nothing game-specific lives in this file.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { arg, bridgeFetch, bridgePort, requireEnglishClient } from "./bridge-port.mjs";
import { gameBuildId } from "./game-install.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const surface = JSON.parse(readFileSync(join(root, "shared", "game-surface.json"), "utf8"));

const PORT = bridgePort();
const CHUNK = Math.min(Number(arg("chunk", "200")), 500);
const RAW_OUT = arg("raw", null);
/** Re-distill from a saved raw dump (no game needed) — for distiller fixes. */
const FROM_RAW = arg("from-raw", null);
const BASE = `http://localhost:${PORT}`;
// The corpora hold English names: never write another language into them.
await requireEnglishClient(BASE);
const get = (u) => bridgeFetch(BASE + u).then((r) => r.json());

const SD = surface.staticData;
const ST = SD.skillType;
const EF = ST.effect;
const FORMULA = surface.battle.formula;

/** Value at a dotted path of a dumped record (e.g. nameKeyPath). */
const at = (obj, dotted) =>
  dotted.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), obj);

/**
 * Recursively cleans a dumped param object for the corpus: drops nulls,
 * `__type` markers, and delegate values (the C# dump renders interop
 * `Func`/`Action` wrappers as objects typed so — huge reflection noise on
 * plugins that predate the delegate skip). Everything else passes through:
 * the corpus is the COMPLETE record of what an effect does.
 */
function clean(value) {
  if (Array.isArray(value)) {
    const items = value.map(clean).filter((v) => v !== undefined);
    return items.length > 0 ? items : undefined;
  }
  if (value && typeof value === "object") {
    const type = value.__type ?? "";
    if (/^(Func|Action)`?/.test(type)) return undefined;
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k === "__type") continue;
      const c = clean(v);
      if (c !== undefined) out[k] = c;
    }
    return Object.keys(out).length > 0 ? out : undefined;
  }
  return value ?? undefined;
}

function distillSkill(rec, names, descs) {
  const id = rec[SD.idField];
  const effects = (rec[ST.effectsField] ?? [])
    .filter((e) => e && typeof e === "object")
    .map((e) => {
      // COMPLETE representation: every non-null "…Params" block plus the
      // relation/value-range objects ride along (cleaned), so nothing an
      // effect does — status placement, destroy-HP, revive strength, … —
      // is lost between dumps. The Rust SkillDef reads the modeled subset
      // and ignores the rest.
      const params = {};
      for (const [k, v] of Object.entries(e)) {
        const isParams = k.endsWith(ST.paramsSuffix) && k !== EF.targetParamsField;
        if ((isParams || k === EF.relationField || k === EF.valueRangeField) && v != null) {
          const c = clean(v);
          if (c !== undefined) params[k] = c;
        }
      }
      // Chance is Nullable<Fixed>; plugins decode it raw
      // (hasValue/+8 rule — battle-engine.md), so real probabilities flow
      // through (Warmaster 0.6, Giant Slayer 0.3). The sanity guard stays
      // for old raw dumps / layout drift: a PRESENT value outside (0,1]
      // becomes -1 = "present but unknown", which the engine treats as
      // <100% (widens the range, never trusted).
      const rawChance = e[EF.chanceField];
      const chance = rawChance == null ? null : rawChance > 0 && rawChance <= 1 ? rawChance : -1;
      return {
        id: e[SD.idField],
        kind: e[SD.effectKindField] ?? null,
        category: e[SD.effectCategoryField] ?? null,
        group: e[EF.groupField] ?? null,
        condition: e[EF.conditionField] ?? null,
        chance,
        count: e[EF.countField] ?? 1,
        stack: e[EF.stackCountField] ?? 1,
        mult: e[EF.multiplierField] ?? null,
        targetType: e[EF.targetParamsField]?.[EF.targetTypeField] ?? null,
        target: clean(e[EF.targetParamsField]) ?? null,
        ...(Object.keys(params).length > 0 ? { params } : {}),
      };
    });
  const books = (rec[ST.levelBonusesField] ?? [])
    .filter((b) => b && typeof b === "object")
    .map((b) => ({
      type: b[ST.bonusTypeField] ?? null,
      damage: b[ST.bonusTypeField] === ST.damageBonusType,
      value: b[ST.bonusValueField] ?? 0,
    }));
  return {
    id,
    name: names[String(id)] ?? at(rec, ST.nameKeyPath) ?? null,
    // Localized via /skill-descriptions when the bridge is up; the baked
    // DefaultValue is a placeholder for anything newer than the build.
    description: descs[String(id)] ?? at(rec, ST.descriptionKeyPath) ?? null,
    active: rec[ST.groupField] === ST.activeGroup,
    // The game's own "listed on the champion screen" flag — a hidden helper
    // (Taras 74906, the counterattack for a hit on Marichka) is a real skill
    // with a placeholder name that no kit listing shows. A raw dump from
    // before the field was read carries nothing, and that reads as visible.
    visible: rec[ST.visibilityField] == null || rec[ST.visibilityField] === ST.visibleValue,
    group: rec[ST.groupField] ?? null,
    targets: rec[ST.targetsField] ?? null,
    cooldown: rec[ST.cooldownField] ?? 0,
    maxLevel: rec[ST.maxLevelField] ?? 0,
    books,
    effects,
  };
}

// ------------------------------- analysis ----------------------------------

const IDENT = /[A-Za-z_][A-Za-z0-9_]*/g;

function vocabCovers(token) {
  if (FORMULA.vars[token]) return true;
  // Cast-time constants (plain formulas) and the pinned/slot relation
  // tokens (grant reading; slot-typed ones resolve in plain formulas too)
  // all resolve somewhere in the estimate pipeline — as does the running
  // damage-multiplier variable itself.
  if (FORMULA.castVars && token in FORMULA.castVars) return true;
  if (FORMULA.relationVars && token in FORMULA.relationVars) return true;
  if (token === FORMULA.damageMulVar) return true;
  if (token.startsWith(FORMULA.relationTargetPrefix)) {
    const rest = token.slice(FORMULA.relationTargetPrefix.length);
    // REL_TRG_* collapses onto the cast target in the grant reading.
    return !!FORMULA.vars[rest] || (FORMULA.relationVars && rest in FORMULA.relationVars);
  }
  if (token.startsWith(FORMULA.targetPrefix))
    return !!FORMULA.vars[token.slice(FORMULA.targetPrefix.length)];
  return false;
}

function analyze(skills) {
  const idents = new Map();
  const kinds = new Map();
  const families = new Map();
  const uncovered = new Map();
  let formulaCount = 0;
  let damageSkills = 0;

  const bump = (map, key) => map.set(key, (map.get(key) ?? 0) + 1);
  const family = (mult) => {
    if (/^\d+(\.\d+)?\*[A-Za-z_][A-Za-z0-9_]*$/.test(mult)) return "constant × single stat";
    if (mult.includes("||") || mult.includes("&&") || mult.includes("=="))
      return "branching (boolean-gated)";
    if (/[A-Za-z_][A-Za-z0-9_]*\(/.test(mult)) return "uses game helper function";
    return "arithmetic (multi-term)";
  };

  for (const s of skills) {
    let hasDamage = false;
    for (const e of s.effects) {
      if (e.kind) bump(kinds, e.kind);
      if (e.kind === FORMULA.damageKind && e.mult) hasDamage = true;
      for (const src of [e.mult, e.condition]) {
        if (!src) continue;
        formulaCount++;
        if (src === e.mult) bump(families, family(src));
        for (const m of src.matchAll(IDENT)) {
          const tok = m[0];
          bump(idents, tok);
          // Calls resolve at runtime only; flag non-call tokens the vocabulary misses.
          if (!vocabCovers(tok) && !src.includes(`${tok}(`)) bump(uncovered, tok);
        }
      }
    }
    if (hasDamage) damageSkills++;
  }
  return { idents, kinds, families, uncovered, formulaCount, damageSkills };
}

function table(map, limit = Infinity) {
  const rows = [...map.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return rows
    .slice(0, limit)
    .map(([k, v]) => `| \`${k}\` | ${v} |`)
    .join("\n");
}

function report(skills, total) {
  const a = analyze(skills);
  return `# Skill-formula corpus — analysis

**Regenerated by \`scripts/dump-skills.mjs\` — do not edit; re-run after a game
update and diff.** Corpus: ${skills.length} of ${total} skills dumped,
${a.damageSkills} with damage formulas, ${a.formulaCount} formula/condition
strings total. The distilled corpus lives in \`skill-formulas.json\`
(schema: crates/combat \`SkillDef\`); the expression grammar and pipeline are
documented in \`damage-formula.md\`.

## Formula families (MultiplierFormula shapes)

| family | count |
|---|---|
${table(a.families)}

## Effect kinds seen

| KindId | count |
|---|---|
${table(a.kinds)}

## Identifiers by frequency

| token | uses |
|---|---|
${table(a.idents)}

## Tokens the vocabulary does NOT cover (estimates report these as unresolved)

Game helper calls (\`Name(...)\`) are always runtime-only and not listed here.

| token | uses |
|---|---|
${table(a.uncovered)}
`;
}

// --------------------------------- main ------------------------------------

async function main() {
  let raw;
  let total;
  let names = {};
  let descs = {};
  if (FROM_RAW) {
    raw = JSON.parse(readFileSync(FROM_RAW, "utf8")).filter(Boolean);
    total = raw.length;
    // Names still come from the bridge when it's up; otherwise key fallback.
    names = await get("/skill-names").catch(() => ({}));
    descs = await get("/skill-descriptions").catch(() => ({}));
    console.log(`re-distilling ${raw.length} records from ${FROM_RAW}`);
  } else {
    try {
      await get("/status");
    } catch {
      console.error(`bridge unreachable on :${PORT} — start the game first (or use --from-raw)`);
      process.exitCode = 1;
      return;
    }
    names = await get("/skill-names").catch(() => ({}));
    descs = await get("/skill-descriptions").catch(() => ({}));
    raw = [];
    total = Infinity;
    for (let from = 0; from < total; from += CHUNK) {
      const page = await get(`/skill-types?from=${from}&count=${CHUNK}`);
      if (page.error) {
        console.error(
          `/skill-types failed: ${page.error} — old plugin? rebuild + restart the game`,
        );
        process.exitCode = 1;
        return;
      }
      total = page.total;
      raw.push(...(page.items ?? []).filter(Boolean));
      console.log(`dumped ${raw.length}/${total}`);
    }
  }

  if (RAW_OUT) {
    writeFileSync(RAW_OUT, JSON.stringify(raw, null, 1));
    console.log(`raw dump -> ${RAW_OUT}`);
  }

  const skills = raw
    .map((rec) => distillSkill(rec, names, descs))
    .filter((s) => s.id != null)
    .sort((x, y) => x.id - y.id);

  const dataDir = join(root, "docs", "reference", "data");
  const corpus = {
    _comment:
      "DISTILLED skill corpus (schema: crates/combat SkillDef; produced by scripts/dump-skills.mjs from the bridge's /skill-types). Regenerate after every game update, then: cargo test -p combat && rebuild the app (the corpus is embedded). skill-formula-analysis.md is regenerated alongside.",
    source: "bridge /skill-types",
    // Which game build this was read from: the app re-checks the skills it
    // cares about whenever the installed build differs (src-tauri learned.rs).
    gameBuild: gameBuildId(),
    total,
    skills,
  };
  writeFileSync(join(dataDir, "skill-formulas.json"), JSON.stringify(corpus, null, 1));
  writeFileSync(join(dataDir, "skill-formula-analysis.md"), report(skills, total));
  console.log(`distilled ${skills.length} skills -> docs/reference/data/skill-formulas.json`);
  console.log("analysis -> docs/reference/data/skill-formula-analysis.md");
  console.log("next: cargo test -p combat  (grammar/vocab drift fails there first)");
}

await main();
