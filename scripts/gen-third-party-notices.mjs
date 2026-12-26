#!/usr/bin/env node
// Writes src-tauri/resources/THIRD_PARTY_NOTICES.txt — the attributions the installer
// ships. Four sources, because four things are distributed:
//
//   1. npm runtime dependencies, the indirect ones too (package-lock.json,
//      what is not `dev`) — compiled into the web UI — and plaCast's viewer.
//      Dev dependencies never reach a user and are not listed.
//   2. Every Rust crate linked into the binaries (`cargo metadata`, workspace
//      members excluded) — all of them ship, so all of them are named.
//   3. The bundled in-game runtime (vendor/bepinex.zip) — a pinned upstream
//      build distributed verbatim, declared by hand below because nothing in
//      the build graph knows what is inside that zip.
//   4. The embedded SellfileCreator (its page and its decision library),
//      built from the submodule: its npm runtime dependencies, and every
//      crate of its Rust workspace — the wasm engine inside the page and
//      sfc_engine.dll. SFC's own notices list only the npm half, so both are
//      read from the submodule here with the same two readers.
//
// Run: node scripts/gen-third-party-notices.mjs   (also `npm run gen:notices`).
// GENERATED, never committed: it depends on every lockfile and on the
// submodule's install, so a committed copy is stale the moment any of them
// moves. The release script generates it fresh; a dev tree gets an empty
// stand-in like every other staged resource. The output is user-facing and
// names no file of this repo.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const OUT = join(ROOT, "src-tauri", "resources", "THIRD_PARTY_NOTICES.txt");
const SFC = join(ROOT, "SellfileCreator");

// Where a canonical copy of each license text lives in node_modules. One
// representative package per license; the text is the same everywhere.
const LICENSE_TEXT_SOURCES = {
  MIT: "react/LICENSE",
  "Apache-2.0": "typescript/LICENSE.txt",
  ISC: "semver/LICENSE",
  "BSD-2-Clause": "eslint-scope/LICENSE",
  "BSD-3-Clause": "source-map/LICENSE",
};

// For the rest, a crate that uses the license ships its text under one of
// these names; the first shipped crate carrying it provides the copy. Looked
// up at run time, so a registry path with a version in it is never written.
const CRATE_LICENSE_FILES = {
  Zlib: /^LICENSE-ZLIB/i,
  "Unicode-3.0": /^LICENSE-UNICODE/i,
  "BSL-1.0": /^LICENSE-BOOST/i,
  "0BSD": /^LICENSE-0BSD/i,
  Unlicense: /^UNLICENSE/i,
  "CC0-1.0": /^LICENSE-CC0/i,
  "MIT-0": /^LICENSE-MIT-0/i,
  "MPL-2.0": /^LICENSE-MPL/i,
};

// The in-game runtime the app installs into Raid (vendor/bepinex.zip). Pinned
// by scripts/update-bepinex.ps1; this block is the license record for it.
const BUNDLED_RUNTIME = [
  {
    name: "BepInEx (IL2CPP, bleeding-edge build)",
    license: "LGPL-2.1-only",
    url: "https://github.com/BepInEx/BepInEx",
    note:
      "Distributed unmodified inside resources/bepinex.zip. Its source for the " +
      "exact pinned build is kept alongside the binary (bepinex-source.zip) and " +
      "is available on request, as the LGPL requires.",
  },
  {
    name: "Il2CppInterop",
    license: "LGPL-3.0-only",
    url: "https://github.com/BepInEx/Il2CppInterop",
    note: "Distributed unmodified. Its source is at the address above, and on request.",
  },
  {
    name: "UnityDoorstop (winhttp.dll)",
    license: "LGPL-2.1-only",
    url: "https://github.com/NeighTools/UnityDoorstop",
    note: "Distributed unmodified. Its source is at the address above, and on request.",
  },
  { name: "Dobby", license: "Apache-2.0", url: "https://github.com/BepInEx/Dobby" },
  {
    name: "Cpp2IL (Cpp2IL.Core, LibCpp2IL, WasmDisassembler, StableNameDotNet)",
    license: "MIT",
    url: "https://github.com/SamboyCoding/Cpp2IL",
  },
  { name: "Disarm", license: "MIT", url: "https://github.com/SamboyCoding/Disarm" },
  { name: "AsmResolver", license: "MIT", url: "https://github.com/Washi1337/AsmResolver" },
  { name: "Mono.Cecil", license: "MIT", url: "https://github.com/jbevain/cecil" },
  {
    name: "Capstone.NET (Gee.External.Capstone), with the Capstone engine",
    license: "MIT AND BSD-3-Clause",
    url: "https://github.com/9ee1/Capstone.NET",
  },
  {
    name: "AssetRipper.CIL",
    license: "MIT",
    url: "https://github.com/AssetRipper/AssetRipper.CIL",
  },
  {
    name: "AssetRipper.Primitives",
    license: "MIT",
    url: "https://github.com/AssetRipper/AssetRipper.Primitives",
  },
  { name: "SemanticVersioning", license: "MIT", url: "https://github.com/adamreeve/semver.net" },
  { name: "HarmonyX", license: "MIT", url: "https://github.com/BepInEx/HarmonyX" },
  { name: "MonoMod", license: "MIT", url: "https://github.com/MonoMod/MonoMod" },
  { name: "Iced", license: "MIT", url: "https://github.com/icedland/iced" },
  {
    name: ".NET 6 runtime",
    license: "MIT",
    url: "https://github.com/dotnet/runtime",
    note: "The managed runtime BepInEx IL2CPP hosts; shipped inside bepinex.zip.",
  },
];

/** plaCast, our own MIT submodule: its viewer is part of the web interface. */
const PLACAST = {
  name: "plaCast viewer",
  version: JSON.parse(readFileSync(join(ROOT, "plaCast", "package.json"), "utf8")).version ?? "",
  license: "MIT",
  url: "https://github.com/Nusi42/plaCast",
  dir: join(ROOT, "plaCast"),
};

function normalizeUrl(value) {
  if (!value) return "";
  const raw = typeof value === "string" ? value : (value.url ?? "");
  return raw
    .replace(/^git\+/, "")
    .replace(/^git:\/\//, "https://")
    .replace(/^ssh:\/\/git@/, "https://")
    .replace(/\.git$/, "");
}

/** What of `package-lock.json` reaches a user: every package not only a dev
 *  one's, the indirect ones too. */
function npmDependencies(root) {
  const { packages } = JSON.parse(readFileSync(join(root, "package-lock.json"), "utf8"));
  const rows = new Map();
  for (const [at, entry] of Object.entries(packages)) {
    const dir = join(root, at);
    if (!at.startsWith("node_modules/") || entry.dev || entry.devOptional || entry.link) continue;
    // An optional one for another system is not installed, so not shipped.
    if (!existsSync(join(dir, "package.json"))) continue;
    const meta = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    const license =
      typeof meta.license === "string" ? meta.license : (meta.license?.type ?? "UNKNOWN");
    const name = meta.name ?? at.slice(at.lastIndexOf("node_modules/") + 13);
    rows.set(`${name}@${meta.version}`, {
      name,
      version: meta.version ?? "?",
      license,
      url: normalizeUrl(meta.homepage || meta.repository),
      dir,
    });
  }
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** `manifest` is the workspace's Cargo.toml; `targets` the platforms its
 *  shipped binaries are built for. */
function cargoCrates(manifest, targets) {
  // Resolved for the shipped targets only: the full graph carries gtk/objc2/
  // android crates that never link into a Windows binary.
  const json = execFileSync(
    "cargo",
    [
      "metadata",
      "--format-version",
      "1",
      "--manifest-path",
      manifest,
      ...targets.flatMap((t) => ["--filter-platform", t]),
    ],
    {
      cwd: ROOT,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const meta = JSON.parse(json);
  const members = new Set(meta.workspace_members);
  const seen = new Map();
  for (const p of meta.packages) {
    if (members.has(p.id)) continue;
    // Only what the build actually resolves — `packages` already is the
    // resolved graph, so this is every crate that can end up linked.
    const key = `${p.name}@${p.version}`;
    if (seen.has(key)) continue;
    seen.set(key, {
      name: p.name,
      version: p.version,
      license: p.license ?? (p.license_file ? `see ${p.license_file}` : "UNKNOWN"),
      url: p.repository ?? p.homepage ?? (p.source ? "" : PLACAST.url),
      // plaCast's crates carry their licence in the repository's root.
      dir: p.source ? dirname(p.manifest_path) : PLACAST.dir,
    });
  }
  return [...seen.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
}

function table(rows) {
  const w = (k) => Math.max(...rows.map((r) => String(r[k]).length), k.length);
  const cols = ["name", "version", "license"];
  const line = (r) =>
    cols.map((c) => String(r[c]).padEnd(w(c))).join("  ") + (r.url ? `  ${r.url}` : "");
  return [
    line({ name: "Name", version: "Version", license: "License", url: "Source" }),
    ...rows.map(line),
  ].join("\n");
}

/** The text for one SPDX id: a node_modules copy first, else the first
 *  shipped crate that carries a matching license file. */
function licenseTextFor(spdx, crates) {
  const rel = LICENSE_TEXT_SOURCES[spdx];
  if (rel) {
    const p = join(ROOT, "node_modules", rel);
    if (existsSync(p)) return readFileSync(p, "utf8");
  }
  // mediabunny is the one MPL package and carries its own text.
  const mpl = join(ROOT, "node_modules", "mediabunny", "LICENSE");
  if (spdx === "MPL-2.0" && existsSync(mpl)) return readFileSync(mpl, "utf8");
  // Texts nothing shipped carries (the bundled runtime has none of its own).
  const vendored = join(ROOT, "vendor", "licenses", `${spdx.replace(/-only$/, "")}.txt`);
  if (existsSync(vendored)) return readFileSync(vendored, "utf8");
  const pattern = CRATE_LICENSE_FILES[spdx];
  if (pattern) {
    for (const c of crates) {
      if (!existsSync(c.dir)) continue;
      const hit = readdirSync(c.dir).find((f) => pattern.test(f));
      if (hit) return readFileSync(join(c.dir, hit), "utf8");
    }
  }
  // A crate under this one license ALONE can only mean it by its plain
  // LICENSE file (webpki-roots: CDLA-Permissive-2.0).
  for (const c of crates) {
    if (c.license !== spdx || !existsSync(c.dir)) continue;
    const hit = readdirSync(c.dir).find((f) => /^LICENSE(\.(md|txt))?$/i.test(f));
    if (hit) return readFileSync(join(c.dir, hit), "utf8");
  }
  return null;
}

const RULE = "=".repeat(72);

/** The licence files a component carries itself: of a choice, the one it is
 *  used under; a NOTICE always. */
function ownFiles({ dir, license }) {
  if (!dir || !existsSync(dir)) return [];
  const files = readdirSync(dir).filter((f) => /^(LICEN[CS]E|COPYING|NOTICE|UNLICENSE)/i.test(f));
  const notices = files.filter((f) => /^NOTICE/i.test(f));
  const texts = files.filter((f) => !/^NOTICE/i.test(f));
  const [id] = chosenLicenses(license);
  const word = id.split("-")[0].toLowerCase();
  const chosen = texts.filter((f) => f.toLowerCase().includes(word));
  const plain = texts.filter((f) => /^(LICEN[CS]E|COPYING)(\.(md|txt))?$/i.test(f));
  const use = chosen.length ? chosen : plain.length ? plain : texts;
  return [...use, ...notices].map((f) => readFileSync(join(dir, f), "utf8").trim());
}

/** Each component's own licence text with its copyright line, equal texts
 *  once; and those that carry none. */
function ownTexts(rows) {
  const by = new Map();
  const bare = [];
  for (const row of rows) {
    const texts = ownFiles(row).filter(Boolean);
    if (!texts.length) bare.push(row);
    for (const text of texts) {
      const key = text.replace(/\s+/g, " ");
      const at = by.get(key) ?? { text, names: new Set() };
      at.names.add(row.name);
      by.set(key, at);
    }
  }
  const blocks = [...by.values()].map(
    ({ text, names }) => `${RULE}\n${wrapped([...names].sort())}\n${RULE}\n\n${text}\n`,
  );
  return { text: blocks.join("\n"), bare };
}

/** Names on lines of at most 72 characters. */
function wrapped(names) {
  const lines = [""];
  for (const n of names) {
    const last = lines[lines.length - 1];
    if (last && last.length + n.length + 2 > 72) lines.push(n);
    else lines[lines.length - 1] = last ? `${last}, ${n}` : n;
  }
  return lines.join(",\n");
}

function licenseTexts(usedSpdx, crates) {
  const out = [];
  const missing = [];
  for (const spdx of [...usedSpdx].sort()) {
    const text = licenseTextFor(spdx, crates);
    if (text == null) {
      missing.push(spdx);
      continue;
    }
    out.push(`${RULE}\n${spdx}\n${RULE}\n\n${text.trim()}\n`);
  }
  return { text: out.join("\n"), missing };
}

if (!existsSync(join(SFC, "node_modules"))) {
  console.error("notices: the SellfileCreator submodule is not installed — run npm ci first");
  process.exit(1);
}
const npm = [...npmDependencies(ROOT), PLACAST];
const crates = cargoCrates(join(ROOT, "Cargo.toml"), ["x86_64-pc-windows-msvc"]);
const sfcNpm = npmDependencies(SFC);
// The page's engine is wasm, the decision library a Windows DLL.
const sfcCrates = cargoCrates(join(SFC, "wasm", "Cargo.toml"), [
  "wasm32-unknown-unknown",
  "x86_64-pc-windows-msvc",
]);

// Which license texts to append. A package offered under a CHOICE ("MIT OR
// Apache-2.0") is used under one of them — the first of PREFERRED it offers —
// so only that text is owed. "AND" means every part applies.
const PREFERRED = ["MIT", "Apache-2.0", "BSD-3-Clause", "BSD-2-Clause", "ISC"];
function chosenLicenses(expr) {
  const alternatives = String(expr)
    .replace(/[()]/g, "")
    .split(/\s+OR\s+|\//)
    .map((x) => x.trim());
  const pick = PREFERRED.find((id) => alternatives.includes(id)) ?? alternatives[0];
  return pick.split(/\s+AND\s+/).map((x) => x.trim());
}
const own = ownTexts([...npm, ...crates, ...sfcNpm, ...sfcCrates]);
const used = new Set();
for (const r of [...own.bare, ...BUNDLED_RUNTIME]) {
  for (const id of chosenLicenses(r.license)) used.add(id);
}
// The LGPL 3 is a set of permissions on top of the GPL 3.
if (used.has("LGPL-3.0-only")) used.add("GPL-3.0-only");

const licenses = licenseTexts(used, [...crates, ...sfcCrates]);

const text = `Rüstmeister — Third-Party Notices
${"=".repeat(72)}

Rüstmeister includes the following third-party software. Each is the work of its
respective authors and is used under the license named beside it. Where a
license requires the full text to accompany the software, it follows at the
end of this file.


1. Web interface (npm packages compiled into the app)
${"-".repeat(72)}
${table(npm)}


2. Application binaries (Rust crates linked into ruestmeister.exe and the bridge)
${"-".repeat(72)}
${table(crates)}


3. Bundled in-game runtime (resources/bepinex.zip)
${"-".repeat(72)}
${BUNDLED_RUNTIME.map((r) => `${r.name}\n  License: ${r.license}\n  Source:  ${r.url}${r.note ? `\n  ${r.note}` : ""}`).join("\n\n")}


4. Sellfile Creator (the embedded creator page and its decision library)
${"-".repeat(72)}
npm packages compiled into the page:

${table(sfcNpm)}

Rust crates compiled into its engine and its decision library:

${table(sfcCrates)}


5. License texts
${"-".repeat(72)}
Software offered under a choice of licenses is used under the first of
MIT, Apache-2.0, BSD-3-Clause, BSD-2-Clause or ISC that it offers; that is the
text reproduced here. First the texts as the components carry them, each with
the components it is from:

${own.text}

The plain licenses of the bundled runtime, and of these components, which
carry no text of their own:

${wrapped([...new Set(own.bare.map((r) => r.name))].sort()) || "none"}

${licenses.text}`;

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, text.replace(/\r?\n/g, "\n"), "utf8");
if (licenses.missing.length)
  console.warn(`notices: no license text found for: ${licenses.missing.join(", ")}`);
console.log(
  `notices: ${npm.length} npm packages, ${crates.length} crates, ${BUNDLED_RUNTIME.length} bundled components, SellfileCreator ${sfcNpm.length} npm packages + ${sfcCrates.length} crates -> src-tauri/resources/THIRD_PARTY_NOTICES.txt`,
);
