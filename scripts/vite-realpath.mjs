// Runs vite with the cwd spelled the way node resolves it.
//
// Why this exists: vite's dep optimizer mixes two path conventions. It builds
// its output-lookup key with `path.relative(process.cwd(), …)` — the LITERAL
// cwd — while esbuild reports `metafile.outputs` keys relative to the REALPATH
// (esbuild resolves junctions/symlinks, as node does everywhere else). Reach
// the checkout through a junction and the two disagree:
//
//   esbuild key  : ../../../<junction>/checkout/node_modules/.vite/deps/react.js
//   vite expects : node_modules/.vite/deps/react.js
//
// `esbuildOutputFromId` then returns undefined and dev dies on
// `Cannot read properties of undefined (reading 'imports')` — which `tauri dev`
// surfaces as `"beforeDevCommand" terminated with a non-zero status code`.
// No vite option reconciles it: `preserveSymlinks` and `cacheDir` only move
// which side of the mismatch you land on.
//
// `<junction>` is a junction to `<real folder>`,
// so the repo has two equally valid spellings. Launching from the resolved one
// keeps cwd === realpath and the optimizer agrees with itself. Working through
// the junction stays supported — that's the point of doing this here rather
// than asking anyone to type a different path.
//
// Without a junction realpath() returns the cwd unchanged and this is a no-op.

import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const cwd = process.cwd();
let real = cwd;
try {
  real = realpathSync(cwd);
} catch {
  // Unreadable cwd is not this script's problem — let vite report it.
}

// vite's own bin, resolved from this file so the spawn can't pick up a
// different copy than the one the repo installed.
const viteBin = path.resolve(
  fileURLToPath(new URL("../node_modules/vite/bin/vite.js", import.meta.url)),
);

const child = spawn(process.execPath, [viteBin, ...process.argv.slice(2)], {
  cwd: real,
  stdio: "inherit",
});

child.on("exit", (code, signal) => {
  // Re-raise a signal death as a signal death so ctrl-c reads as ctrl-c and
  // tauri doesn't mistake it for a build failure.
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
