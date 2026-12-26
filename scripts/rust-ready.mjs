#!/usr/bin/env node
// What the Rust gates need before a first build has made it (check-full.mjs
// runs this ahead of them), so a fresh clone passes them:
//
//   - every file src-tauri bundles from resources/: without them it does not
//     compile. A missing one becomes an EMPTY stand-in, which the app reads as
//     not there and a release refuses (release-win.ps1, `Assert-Staged`);
//   - the decision library crates/sfclink's tests load, built once.
import { spawnSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { runAsScript } from "./lib/run-as-script.mjs";

/** The bundled files under src-tauri/ that a build makes, off tauri.conf.json. */
export function stagedResources(conf) {
  return Object.keys(conf.bundle.resources).filter((p) => p.startsWith("resources/"));
}

/** Puts an empty file where one is missing; answers which. */
export function standIns(tauriDir, names) {
  const missing = names.filter((n) => !existsSync(join(tauriDir, n)));
  for (const n of missing) {
    mkdirSync(dirname(join(tauriDir, n)), { recursive: true });
    // Never truncates one that appeared meanwhile.
    closeSync(openSync(join(tauriDir, n), "a"));
  }
  return missing;
}

function main() {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const tauri = join(root, "src-tauri");
  const conf = JSON.parse(readFileSync(join(tauri, "tauri.conf.json"), "utf8"));
  const made = standIns(tauri, stagedResources(conf));
  if (made.length) console.log(`rust-ready: empty stand-ins for ${made.join(", ")}`);

  const engine = join(root, "SellfileCreator");
  const built = "wasm/target/x86_64-pc-windows-msvc/release/sfc_engine.dll";
  if (process.platform !== "win32" || existsSync(join(engine, built))) return 0;
  console.log("rust-ready: building the decision library, once per checkout");
  const build = join(engine, "scripts", "tooling", "build-sfc-engine.mjs");
  return spawnSync(process.execPath, [build], { cwd: engine, stdio: "inherit" }).status ?? 1;
}

if (runAsScript(import.meta.url)) process.exitCode = main();
