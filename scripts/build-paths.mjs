#!/usr/bin/env node
// Prints, as JSON, the environment a shipped build runs under
// (scripts/lib/build-paths.mjs): CARGO_ENCODED_RUSTFLAGS with a
// --remap-path-prefix for every folder of this machine, _CL_ and _LINK_ for
// MSVC. The release scripts set these before the first cargo, cl or link
// call; the values are computed here, at build time, and never committed.
//
//   node scripts/build-paths.mjs [--target-dir <dir>]
import { buildEnv, liveMachinePaths, takeTargetDir } from "./lib/build-paths.mjs";
import { checkoutRoot } from "./lib/checkout-role.mjs";

const targetDir = takeTargetDir(process.argv.slice(2));
const paths = liveMachinePaths({ repoRoot: checkoutRoot(process.cwd()), targetDir });
process.stdout.write(JSON.stringify(buildEnv(paths, process.env)));
