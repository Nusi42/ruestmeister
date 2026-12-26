#!/usr/bin/env node
// The game's half of what the C# plugin compiles against (gamebridge/refs):
// wrappers of Unity and .NET that BepInEx writes from the installed game, the
// first time the app starts it. They are the game's and Unity's, so they are
// not in this repository; everybody copies their own.
//
//   npm run refs:sync                       after a game update that brought
//                                           another Unity version
//   node scripts/refs-sync.mjs --missing    only what is not there yet; every
//                                           build of the plugin does this
//                                           (scripts/bepinex.ps1)
//
// The other half, BepInEx itself, comes out of vendor/bepinex.zip.

import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { runAsScript } from "./lib/run-as-script.mjs";

export const GAME_REFS = [
  "Il2CppSystem.Core.dll",
  "Il2CppSystem.dll",
  "Il2Cppmscorlib.dll",
  "UnityEngine.AssetBundleModule.dll",
  "UnityEngine.CoreModule.dll",
  "UnityEngine.ImageConversionModule.dll",
];

/** Copies the wrappers from `interop` to `refs`; what changed and what could
 *  not be found. */
export function syncRefs(interop, refs, onlyMissing) {
  const [changed, absent] = [[], []];
  for (const name of GAME_REFS) {
    const [from, to] = [join(interop, name), join(refs, name)];
    if (onlyMissing && existsSync(to)) continue;
    if (!existsSync(from)) absent.push(name);
    else if (!existsSync(to) || !readFileSync(from).equals(readFileSync(to))) {
      mkdirSync(refs, { recursive: true });
      copyFileSync(from, to);
      changed.push(name);
    }
  }
  return { changed, absent };
}

function main() {
  const refs = resolve(import.meta.dirname, "..", "gamebridge", "refs");
  const local = process.env.LOCALAPPDATA ?? "";
  const interop = join(local, "ruestmeister", "bridge-runtime", "BepInEx", "interop");
  const { changed, absent } = syncRefs(interop, refs, process.argv.includes("--missing"));
  if (changed.length) console.log(`refs:sync: ${changed.join(", ")} -> gamebridge/refs`);
  if (!absent.length) return 0;
  console.error(
    `refs:sync: ${absent.join(", ")} not found in ${interop}.\n` +
      "They are made from your own installed game: install a released Rüstmeister, click Start game on its Home page once, wait until the game light is green, and build again.",
  );
  return 1;
}

if (runAsScript(import.meta.url)) process.exitCode = main();
