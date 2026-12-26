#!/usr/bin/env node
// The `src/**/*.test.ts` checks, RUN — they gate the build now rather than
// waiting for someone to remember the command.
//
// Each of those files is a plain script of `ok(cond, what)` asserts that
// throws on the first failure (see src/nameGen.test.ts for the shape). There
// is no framework and no `test()` wrapper, deliberately: the checks are small
// enough that a describe/it scaffold would be longer than what it wraps.
//
// Why vite runs them rather than node: they import the app's own modules the
// way the app spells them (`./nameGen`, no extension), which is bundler
// resolution. Node strips the TypeScript fine but cannot resolve those, and
// `tsx` — which their header comments still name — is not a dependency of
// this repo at all, so `npx tsx` only ever worked by downloading it or
// finding a global copy. Vite is already here, already knows this project's
// resolution, and its module runner is the supported way to ask for it. It
// also means a test sees the same module graph the app does, plugins and all.
//
// Gates `npm run build` (not `build:app`, a release's beforeBuildCommand);
// run alone as `npm run test:unit`.

import { globSync } from "node:fs";
import { relative } from "node:path";
import { appModules, ROOT } from "./app-modules.mjs";
import { localPackDir, PACK_ENV, PLACEHOLDER } from "./lib/local-pack.mjs";

// Without the game's pictures (a plain clone, a build without a pack) the
// tests read their names off the placeholders, as the e2e suite does.
if (localPackDir() == null) process.env[PACK_ENV] = PLACEHOLDER;

// plaCast's viewer is compiled into the app, so its checks gate our build too.
const files = ["src/**/*.test.ts", "plaCast/viewer/*.test.ts"]
  .flatMap((glob) => globSync(glob, { cwd: ROOT }))
  .sort();
if (files.length === 0) {
  console.error("test:unit — no src/**/*.test.ts found. Did they move?");
  process.exit(1);
}

const app = await appModules();
let failed = 0;
for (const file of files) {
  const name = relative(ROOT, file).replace(/\\/g, "/");
  try {
    // A throw from any `ok()` inside propagates out of the import — the whole
    // point of the assert style these files use.
    await app.load(file);
    console.log(`  ok   ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL ${name}`);
    console.error(`       ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  }
}

await app.close();

if (failed > 0) {
  console.error(`\ntest:unit — ${failed} of ${files.length} failed.`);
  process.exit(1);
}
console.log(`\ntest:unit — ${files.length} files ok.`);
