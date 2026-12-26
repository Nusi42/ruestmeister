#!/usr/bin/env node
// Version SSOT guard: the app version lives in ONE place —
// `[workspace.package] version` in the root Cargo.toml.
//
// Every crate inherits it (`version.workspace = true`), the installer takes it
// from src-tauri's Cargo.toml, and neither tauri.conf.json nor package.json
// carries a version of its own. A second copy is a version that will drift:
// an installer stamped 0.1.0 over a binary that reports 0.2.0 is the kind of
// thing nobody notices until a user reports a bug against the wrong build.
//
// Run: node scripts/check-version.mjs   (also `npm run check:version`)

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const read = (...p) => readFileSync(join(ROOT, ...p), "utf8");
const problems = [];

// The one version. Read out of `[workspace.package]` specifically, so a
// dependency's `version = "…"` elsewhere in the file can't be mistaken for it.
/** The body of one TOML table, up to the next `[section]` header. */
const table = (toml, name) =>
  toml.split(new RegExp(`^\\[${name.replace(".", "\\.")}\\]$`, "m"))[1]?.split(/^\[/m)[0] ?? "";

const cargo = read("Cargo.toml");
const version = table(cargo, "workspace.package").match(/^\s*version\s*=\s*"([^"]+)"/m)?.[1];
if (!version) {
  console.error(
    "version guard: no `version` under [workspace.package] in Cargo.toml —\n" +
      "that is where the app version has to live.",
  );
  process.exit(1);
}

// Every crate must inherit rather than restate it.
for (const dir of ["src-tauri", ...crateDirs()]) {
  const own = table(read(...dir.split("/"), "Cargo.toml"), "package").match(
    /^\s*version\s*=\s*"([^"]+)"/m,
  );
  if (own) {
    problems.push(
      `${dir}/Cargo.toml pins version = "${own[1]}" — use \`version.workspace = true\``,
    );
  }
}

// Tauri falls back to src-tauri/Cargo.toml when the config has no version.
const tauriConf = JSON.parse(read("src-tauri", "tauri.conf.json"));
if (tauriConf.version !== undefined) {
  problems.push(
    `src-tauri/tauri.conf.json sets "version": "${tauriConf.version}" — remove the key; ` +
      "the installer then takes the version from Cargo.toml",
  );
}

// package.json is private and never published; a version there is dead weight
// that only invites drift.
const pkg = JSON.parse(read("package.json"));
if (pkg.version !== undefined) {
  problems.push(`package.json sets "version": "${pkg.version}" — remove the key; nothing reads it`);
}

// The one copy we cannot remove: BepInEx wants a version literal in the plugin
// attribute, and C# has no way to read Cargo.toml. So it is checked instead —
// a plugin reporting a different version than the app that shipped it is how
// "which build is this?" becomes unanswerable.
const plugin = read("gamebridge", "src", "GameBridgePlugin.cs");
const declared = plugin.match(/\[BepInPlugin\([^)]*,\s*"([^"]+)"\s*\)\]/)?.[1];
if (declared !== version) {
  problems.push(
    `gamebridge/src/GameBridgePlugin.cs declares BepInPlugin version "${declared}" — set it to "${version}"`,
  );
}

/** The `crates/*` workspace members. */
function crateDirs() {
  return readdirSync(join(ROOT, "crates"), { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => `crates/${e.name}`);
}

if (problems.length === 0) {
  console.log(`version guard: clean — app version ${version} (Cargo.toml, one place).`);
  process.exit(0);
}

console.error(
  `version guard: ${problems.length} duplicate version source(s).\n` +
    `The app version is ${version}, from [workspace.package] in Cargo.toml — keep it the only one.\n`,
);
for (const p of problems) console.error(`  ${p}`);
process.exit(1);
