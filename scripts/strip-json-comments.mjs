#!/usr/bin/env node
// Strips annotation keys from a shared JSON manifest for the build.
//
// The manifests in `shared/embedded-manifests.json` get compiled into shipped
// artifacts, and they carry a lot of prose: what a path is for, what a live
// probe found, what NOT to touch. That prose is for whoever maintains the file
// after a game update — it has no business in a distributed binary, where it is
// dead weight and can carry account-identifying notes from live probing.
//
// The convention, exactly:
//
//   `_foo`   annotation — stripped, always, debug and release alike.
//   `__foo`  DATA — survives. (artifact-sets.json carries `__type` on 42 set
//            skill bonuses; a blanket underscore rule would silently delete the
//            optimizer's proc-skill data.)
//
// The committed files keep every word; only what is embedded is stripped.
//
// Rust does the same thing itself (`crates/gamelink/build.rs`,
// `src-tauri/build.rs`) because a cargo build must not need node; this script
// serves the TypeScript and C# sides. `scripts/check-manifests.mjs` holds all of
// them to the same list.
//
// Usage: node scripts/strip-json-comments.mjs <in.json> <out.json>

import { readFileSync, writeFileSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");

/** True for an annotation key: one leading underscore, never two. */
export const isAnnotation = (key) => /^_[^_]/.test(key);

/** Recursively drops annotation keys. */
export function stripAnnotations(value) {
  if (Array.isArray(value)) return value.map(stripAnnotations);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => !isAnnotation(k))
        .map(([k, v]) => [k, stripAnnotations(v)]),
    );
  }
  return value;
}

/** The manifests that get compiled into a shipped artifact. */
export function embeddedManifests() {
  return JSON.parse(readFileSync(join(ROOT, "shared", "embedded-manifests.json"), "utf8"))
    .manifests;
}

// CLI mode, and ONLY when run as a script. This module is also imported as a
// library (vite.config.ts, check-manifests.mjs); without this guard the block
// below read whatever the HOST process's argv happened to hold — `vite preview
// --host 127.0.0.1` made the config load die on `readFileSync("preview")`.
// Both sides go through realpath before comparing, because the two spellings
// arrive resolved differently: node resolves `import.meta.url` through
// junctions/symlinks, but leaves `process.argv[1]` exactly as the caller typed
// it. `<junction>` is a junction to `<real folder>`
// (see scripts/vite-realpath.mjs, which exists for the same junction), so a
// build invoking this script through the junction compared
//   <real folder>\...\strip-json-comments.mjs   (meta.url)
//   <junction>\...\strip-json-comments.mjs            (argv[1])
// found them unequal, and silently skipped the strip — exit 0, no output, no
// file written. MSBuild's Exec reported success, the plugin embedded whatever
// stale intermediate was already on disk, and the shipped bridge answered from
// a game-surface.json older than the code that read it.
const realpath = (p) => {
  try {
    return realpathSync(p);
  } catch {
    return p; // Not on disk (or unreadable) — compare what we were given.
  }
};
const runAsScript =
  process.argv[1] != null &&
  realpath(fileURLToPath(import.meta.url)) === realpath(resolve(process.argv[1]));

// Named as the entry script but not recognised as it — the CLI block below
// would silently do nothing and still exit 0, which is the failure the realpath
// fix above just removed. Refuse loudly instead of shipping a stale manifest, so
// any future way for the two spellings to diverge fails the build rather than
// the user's game bridge.
//
// Keyed on argv[1] naming THIS file, not merely on argv being non-empty: when
// this module is imported as a library the argv belongs to the host process
// (`vite preview --host 127.0.0.1`), and that must stay a no-op.
const invokedAsThisScript =
  process.argv[1] != null && realpath(resolve(process.argv[1])).endsWith("strip-json-comments.mjs");
if (!runAsScript && invokedAsThisScript) {
  console.error(
    `strip-json-comments.mjs: invoked with arguments but not detected as the entry script\n` +
      `  import.meta.url -> ${realpath(fileURLToPath(import.meta.url))}\n` +
      `  process.argv[1] -> ${process.argv[1] == null ? "(none)" : realpath(resolve(process.argv[1]))}\n` +
      `Refusing to continue: the manifest would silently not be stripped.`,
  );
  process.exit(1);
}

const [input, output] = runAsScript ? process.argv.slice(2) : [];
if (input && output) {
  const raw = readFileSync(input, "utf8");
  const stripped = JSON.stringify(stripAnnotations(JSON.parse(raw)));
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, stripped);
  console.log(
    `stripped ${input} -> ${output} ` +
      `(${(raw.length / 1024).toFixed(1)} kB -> ${(stripped.length / 1024).toFixed(1)} kB)`,
  );
}
