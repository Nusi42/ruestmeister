#!/usr/bin/env node
// `check:full` as a plain clone runs it: no local pack, whatever this machine
// has (scripts/lib/local-pack.mjs). The whole suite plays placeholders. Run it
// before `main` goes to the public remote (docs/git-workflow.md).
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { PACK_ENV, PLACEHOLDER } from "./lib/local-pack.mjs";

const full = fileURLToPath(new URL("check-full.mjs", import.meta.url));
const run = spawnSync(process.execPath, [full, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, [PACK_ENV]: PLACEHOLDER },
});
process.exit(run.status ?? 1);
