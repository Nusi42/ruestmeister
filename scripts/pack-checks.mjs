#!/usr/bin/env node
// Runs each local pack's `release-check.mjs` (scripts/lib/local-pack.mjs) on
// this checkout; `npm run release:win` does so before it builds. One that
// fails stops the release. Without a pack, or with none that has a check,
// there is nothing to run.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { localPackDirs } from "./lib/local-pack.mjs";

const root = resolve(import.meta.dirname, "..");
for (const dir of localPackDirs()) {
  const check = join(dir, "release-check.mjs");
  if (!existsSync(check)) continue;
  console.log(`pack-checks: ${check}`);
  const run = spawnSync(process.execPath, [check, root], { stdio: "inherit" });
  if (run.status !== 0) process.exit(1);
}
console.log("pack-checks: ok");
