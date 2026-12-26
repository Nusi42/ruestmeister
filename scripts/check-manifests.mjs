#!/usr/bin/env node
// Embedded-manifest guard: every JSON compiled into a shipped artifact must be
// embedded STRIPPED of its annotation keys.
//
// Where it can rot, per toolchain:
//
//   Rust  — `include_str!` takes a literal path, so one direct `include_str!(
//           "../docs/…json")` in shipping code puts the raw file back in the exe
//           with nothing to notice it. That is what this guard hunts. Code under
//           `examples/` or `#[cfg(test)]` never ships and may read the committed
//           file freely.
//   TS    — nothing to check per import: the vite plugin strips at LOAD time, by
//           path, so every importer gets the stripped copy. What must hold is
//           that the plugin is actually wired up, which is checked directly.
//   C#    — the csproj embeds the stripped copy it generates; a second
//           EmbeddedResource pointing at a manifest would bypass that.
//
// It also reports each manifest's key shape, so a regenerated corpus that grows
// new annotation or `__data` keys shows up in the build log rather than silently
// changing what the strip rule removes.
//
// Run: node scripts/check-manifests.mjs   (also `npm run check:manifests`)

import { readFileSync, readdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { embeddedManifests, isAnnotation } from "./strip-json-comments.mjs";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
const problems = [];

const SKIP_DIR = new Set([
  "target",
  "node_modules",
  "bin",
  "obj",
  "out",
  "dist",
  ".git",
  "refs",
  "SellfileCreator",
  "hero-icons",
  "data",
]);

/** Rust sources that end up in a shipped binary (no examples, no tests). */
function shippingRustSources(dir = ROOT, acc = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIP_DIR.has(entry.name) && entry.name !== "examples" && entry.name !== "tests") {
        shippingRustSources(join(dir, entry.name), acc);
      }
    } else if (entry.name.endsWith(".rs")) {
      acc.push(join(dir, entry.name));
    }
  }
  return acc;
}

const manifests = embeddedManifests();
const rustSources = shippingRustSources();

// The vite plugin is the whole TS story — if it is not wired in, every import
// ships the raw file.
const viteConfig = readFileSync(join(ROOT, "vite.config.ts"), "utf8");
if (!/plugins:\s*\[\s*stripManifestAnnotations\(\)/.test(viteConfig)) {
  problems.push(
    "vite.config.ts no longer lists stripManifestAnnotations() first in plugins — " +
      "every JSON the UI imports would ship with its annotations",
  );
}

for (const manifest of manifests) {
  const basename = manifest.path.split("/").pop();
  const sanctioned = new Set(manifest.embeddedBy.map((p) => p.split("/").join(sep)));

  for (const file of rustSources) {
    const rel = relative(ROOT, file);
    if (sanctioned.has(rel)) continue;
    const text = readFileSync(file, "utf8");
    // Everything from the first `#[cfg(test)]` on is test-only and never ships.
    const testsFrom = text.indexOf("#[cfg(test)]");
    const shipping = testsFrom >= 0 ? text.slice(0, testsFrom) : text;
    // An include_str! naming the manifest by its real path — i.e. not via OUT_DIR.
    const direct = new RegExp(
      `include_(str|bytes)!\\s*\\(\\s*"[^"]*${basename.replace(".", "\\.")}"`,
    );
    shipping.split(/\r?\n/).forEach((lineText, i) => {
      if (direct.test(lineText)) {
        problems.push(
          `${rel}:${i + 1} embeds ${manifest.path} directly — ` +
            `strip it in a build.rs and include from OUT_DIR (${manifest.embeddedBy.join(", ")})`,
        );
      }
    });
  }

  // Report the shape the strip rule will see.
  const json = JSON.parse(readFileSync(join(ROOT, ...manifest.path.split("/")), "utf8"));
  const annotations = new Set();
  const data = new Set();
  (function walk(value) {
    if (Array.isArray(value)) return value.forEach(walk);
    if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) {
        if (isAnnotation(k)) annotations.add(k);
        else if (k.startsWith("__")) data.add(k);
        walk(v);
      }
    }
  })(json);
  console.log(
    `  ${manifest.path}: ${annotations.size} annotation key(s) stripped` +
      (data.size ? `, ${data.size} __data key(s) kept (${[...data].join(", ")})` : ""),
  );
}

if (problems.length === 0) {
  console.log(`manifest guard: clean — ${manifests.length} embedded manifests, all stripped.`);
  process.exit(0);
}

console.error(
  `manifest guard: ${problems.length} manifest(s) embedded without stripping.\n` +
    `Annotation keys (and any live-probe notes in them) would ship. See docs/ssot.md.\n`,
);
for (const p of problems) console.error(`  ${p}`);
process.exit(1);
