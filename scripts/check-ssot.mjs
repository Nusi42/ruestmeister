#!/usr/bin/env node
// SSOT guard: fails if a reverse-engineered game constant is hardcoded in source
// instead of living in the one manifest, shared/game-surface.json.
//
// The whole point of the architecture is that game-specific strings — model
// paths, type names, field names, localization keys, asset-bundle names — live
// ONCE in game-surface.json (reviewed on each game update), and the C# plugin is
// a generic reflection walker driven by those values (passed in via HTTP query),
// while Rust/TS reference surface().* rather than literals. When the game
// updates, you fix one file.
//
// Escape hatch: a genuine exception (e.g. the AppModel bootstrap type the walker
// needs before it can read anything) must be justified inline with a trailing
//     // ssot-allow: <reason>
// comment on the same line. That keeps every exception visible in review.
//
// Run: node scripts/check-ssot.mjs   (also `npm run check:ssot`)

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const ALLOW = /ssot-allow/;

// Directories we never scan (build output, deps, the manifest itself, the SSOT
// loader/struct definitions, and tests which legitimately assert on constants).
const SKIP_DIR = new Set([
  "target",
  "node_modules",
  "bin",
  "obj",
  "out",
  "dist",
  ".git",
  "refs",
  "reference", // third-party reference material (captured mods/dumps), not our code
]);
const SKIP_FILE = [
  "shared/game-surface.json", // the one place constants are allowed
  "crates/gamelink/src/surface.rs", // the typed SSOT loader (field names are Rust idents)
];

// Infrastructure namespaces (frameworks/libraries/BCL), NOT reverse-engineered
// game constants — referencing these by name is normal library interop, so a
// dotted path under one of these prefixes is not a violation.
const INFRA_PREFIXES = [
  "BepInEx",
  "Il2CppInterop",
  "Il2Cpp",
  "Doorstop",
  "System",
  "UnityEngine",
  "Microsoft",
  "Mono",
  "Newtonsoft",
];
const isInfra = (literal) => {
  const stem = literal.replace(/"/g, "").split(".")[0];
  return INFRA_PREFIXES.includes(stem);
};

// A dotted path of >=3 PascalCase segments inside a string literal — i.e. a game
// type/model path like "Client.Model.AppModel" or "StaticData.SkillData.SkillTypes".
const DOTTED_PATH = /"[A-Z][A-Za-z0-9]*(?:\.[A-Z][A-Za-z0-9]*){2,}"/;
// A localization key literal.
const L10N = /"l10n:/;
// C# reflection field access with a hardcoded game field name:
//   Read(x, "Id") / Read(Read(app,"StaticData"),"EffectData") / field_i32(x,"Health")
//   Reflect.Get(x, "ArtifactDataByHeroId") / Reflect.IntOf(art, "KindId")
// The generic walker must take these from a variable (SSOT), never a literal.
// The Reflect.* forms shipped literals unseen for a while (the equipper's
// map fields) — they are first-class violations now.
// A LEADING UNDERSCORE counts. C# backing fields ("_value", "_level") are
// game constants exactly as much as the properties over them, and a rule
// that insisted on an uppercase initial let a hand-rolled "_value" walk sit
// in the dungeon reader unseen. The underscore is stripped before the ABI
// check below, so a wrapper's own backing field still reads as .NET shape.
const REFLECT_LITERAL =
  /\b(?:Read|field_i32|field_i64|IndexAt|Reflect\s*\.\s*(?:Get|GetAny|IntOf|StringOf|BoolOf|NullableInt|NullableBool))\s*\([^,]*,\s*"(_?[A-Za-z][A-Za-z0-9]*)"/;
// Collection/ABI member names a generic walker reads on any object graph — these
// are .NET/Il2Cpp shape, not game constants, so they don't count as violations.
// Value/HasValue are the Nullable<T>/KeyValuePair/wrapper-property canon — the
// game's own value wrappers (Fixed) use the same names, so a rename there is a
// .NET-shape change, not a game-constant one.
const ABI_MEMBERS = new Set([
  "Keys",
  "Values",
  "Count",
  "Item",
  "Length",
  "Comparer",
  "Capacity",
  "Value",
  "HasValue",
]);
// A backing field is NOT exempt just because a public member shares its name.
// `Value` is exempt because a generic walker reads it on any wrapper; `_value`
// is the game's OWN IntProperty payload, which the SSOT already names
// (`dungeon.finish.propertyValue`) — and it is precisely the literal that sat
// unseen in the dungeon reader. Exempting it would re-open the hole this rule
// was widened to close, so the underscore forms stay in scope.

const RULES = {
  ".cs": [
    ["dotted-game-path", DOTTED_PATH],
    ["l10n-key", L10N],
    ["reflection-field-literal", REFLECT_LITERAL],
  ],
  ".rs": [
    ["dotted-game-path", DOTTED_PATH],
    ["l10n-key", L10N],
    ["reflection-field-literal", REFLECT_LITERAL],
  ],
  ".ts": [
    ["dotted-game-path", DOTTED_PATH],
    ["l10n-key", L10N],
  ],
  ".tsx": [
    ["dotted-game-path", DOTTED_PATH],
    ["l10n-key", L10N],
  ],
};

function ext(name) {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i);
}

function walk(dir, out) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const rel = relative(ROOT, full).split(sep).join("/");
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIR.has(entry)) walk(full, out);
    } else if (RULES[ext(entry)] && !SKIP_FILE.includes(rel)) {
      out.push({ full, rel });
    }
  }
}

const files = [];
walk(ROOT, files);

const violations = [];
const exempted = []; // whole-file exemptions (tracked debt) — reported, not hidden
for (const { full, rel } of files) {
  const rules = RULES[ext(full)];
  const src = readFileSync(full, "utf8");
  // A file may declare itself a tracked exception with a top-of-file
  //   // ssot-allow-file: <reason>
  // for pre-existing debt not yet migrated. Reported so it stays visible.
  const fileAllow = src.match(/ssot-allow-file:\s*(.*)/);
  if (fileAllow) {
    exempted.push({ rel, reason: fileAllow[1].trim() });
    continue;
  }
  const lines = src.split(/\r?\n/);
  lines.forEach((line, i) => {
    if (ALLOW.test(line)) return; // explicitly justified exception
    const trimmed = line.trim();
    // Skip comment lines — a game path named in a doc comment is documentation,
    // not a hardcoded constant. (Trailing comments on code lines still scan.)
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
    for (const [rule, re] of rules) {
      const m = line.match(re);
      if (m) {
        if (rule === "dotted-game-path" && isInfra(m[0])) break;
        if (rule === "reflection-field-literal" && ABI_MEMBERS.has(m[1])) break;
        violations.push({ rel, line: i + 1, rule, text: m[0].trim() });
        break;
      }
    }
  });
}

// A second, DATA-side check with the same purpose: every dungeon region the app
// can open must join to the stage corpus, because that join is where its
// display name comes from. Without it a region falls back to our own key and
// the UI says "provingGrounds 27" — which is how this check came to exist.
{
  const surface = JSON.parse(readFileSync(join(ROOT, "shared", "game-surface.json"), "utf8"));
  const corpus = JSON.parse(
    readFileSync(join(ROOT, "docs", "reference", "data", "stages.json"), "utf8"),
  );
  const named = new Map(corpus.regions.map((r) => [r.id, r.name]));
  for (const [navKey, id] of Object.entries(surface.navigation.dungeonRegions)) {
    if (named.get(id) == null) {
      violations.push({
        rel: "shared/game-surface.json",
        line: 0,
        rule: "unnamed-dungeon-region",
        text: `${navKey} (RegionTypeId ${id}) has no name in the stage corpus`,
      });
    }
  }
}

for (const e of exempted) {
  console.log(`SSOT guard: exempt (tracked debt) — ${e.rel}: ${e.reason}`);
}

if (violations.length === 0) {
  console.log("SSOT guard: clean — no hardcoded game constants found.");
  process.exit(0);
}

console.error(
  `SSOT guard: ${violations.length} hardcoded game constant(s) found.\n` +
    `Move them into shared/game-surface.json and drive the code from surface().*,\n` +
    `or justify a genuine exception inline with  // ssot-allow: <reason>\n`,
);
for (const v of violations) {
  console.error(`  ${v.rel}:${v.line}  [${v.rule}]  ${v.text}`);
}
process.exit(1);
