#!/usr/bin/env node
// The build gate and the local runs (docs/testing.md), in one list of steps
// so they cannot drift apart:
//
//   npm run build        lint, clippy, unit and script tests, every gate, tsc,
//                        the bundle (`--build`)
//   npm run check:full   the same, cargo test --workspace, then the whole
//                        Playwright suite against the mocked backend, eslint
//                        without its cache. The way to force everything; no
//                        push runs it (release:win runs the whole suite).
//   npm run check:quick  before a branch moves on (`--quick`, no spec named):
//                        the same gates, the Rust ones only when the branch
//                        changes what Rust sees, and only the Playwright specs
//                        the branch can affect (scripts/lib/affected-specs.mjs).
//                        No push runs it: a person or an agent does.
//   npm run check:quick -- <spec>...   while developing: what the changes not
//                        yet committed can break, in under a minute, plus the
//                        Playwright specs named (`-- farm`).
//
// Any other `--flag=value` goes to Playwright as given, in every run:
// `npm run check:quick -- farm --workers=2` on a busy machine.
//
// Steps that do not need each other run side by side, each one's output shown
// whole once it ends. The Playwright suite runs alone, last: it measures
// layouts and waits in real time, and a busy machine makes it flake. Every
// Playwright run here records which source files each spec ran
// (tests/playwright/coverage.ts), the map check:quick chooses its specs by.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, rmSync, mkdirSync } from "node:fs";
import { join } from "node:path";

import {
  RUST,
  SPEC_MAP,
  affectedSpecs,
  branchChanges,
  foldCoverage,
  gitTouch,
  readMaps,
  worktreeTree,
} from "./lib/affected-specs.mjs";
import { checkoutRoot } from "./lib/checkout-role.mjs";
import { testPack } from "./lib/local-pack.mjs";

const buildOnly = process.argv.includes("--build");
// The bundle built here is the one the Playwright suite plays.
if (!buildOnly) testPack();
/** The specs a quick run plays. */
const specs = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const quickRun = process.argv.includes("--quick");
/** `check:quick -- <spec>...`: the uncommitted changes, the specs named. */
const quick = quickRun && specs.length > 0;
/** `check:quick` with no spec: the gates, the specs the branch can affect. */
const pick = quickRun && specs.length === 0;
/** Playwright's own flags (`--workers=2`), handed on to the suite as given. */
const playwrightFlags = process.argv
  .slice(2)
  .filter((a) => a.startsWith("--") && a.length > 2 && !["--build", "--quick"].includes(a));
const root = checkoutRoot(process.cwd());
/** The run's own name: a quick run never reads as the full one. */
const NAME = quickRun ? "check:quick" : buildOnly ? "build" : "check:full";

if (!existsSync(join(root, "node_modules"))) {
  console.error(`${NAME}: no node_modules in ${root}: run \`npm ci\` first.`);
  process.exit(1);
}

/** eslint with its cache (node_modules/.cache/eslint). The full run lints
 *  without it: a type-aware rule's finding in a file whose own text did not
 *  change, after a type it reads changed elsewhere, is one a cache misses. */
const LINT = !quickRun && !buildOnly ? "npx eslint ." : "npm run lint";

const READY = "node scripts/rust-ready.mjs";
const CARGO = `${READY} && npm run check:clippy && cargo test --workspace`;
/** tsc, knowing from its last run what has not changed. */
const TSC = "npx tsc --incremental --tsBuildInfoFile node_modules/.cache/tsc.tsbuildinfo";

/** The whole-tree checks every run makes. */
const ALWAYS = ["npm run check:static", "npm run check:guide", TSC, "npm run test:unit"];

/** The files not committed yet, new and deleted ones included (a rename is
 *  both), as git spells them. */
function changedFiles() {
  const git = (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).split("\0").filter(Boolean);
  return [
    ...git("diff", "--name-only", "--no-renames", "-z", "HEAD"),
    ...git("ls-files", "--others", "--exclude-standard", "-z"),
  ];
}

/** A quick run: whole-tree checks that are fast, the rest for what changed. */
function quickSteps() {
  const changed = changedFiles();
  const touched = (re) => changed.filter((f) => re.test(f));
  /** `command` on those of the files that still exist; `whole` where cmd.exe
   *  would refuse so long a line (8191 characters). */
  const on = (command, files, whole) => {
    const list = files.filter((f) => existsSync(join(root, f))).map((f) => `"${f}"`);
    const line = [command, ...list].join(" ");
    return list.length > 0 && (line.length > 8000 ? whole : line);
  };
  const CODE = /\.(tsx?|jsx?|mjs|cjs)$/;
  return [
    on(
      "npx eslint --no-warn-ignored --cache --cache-location node_modules/.cache/eslint/",
      touched(CODE),
      "npm run lint",
    ),
    on(
      "node scripts/format.mjs --check",
      [...touched(CODE), ...touched(/\.(rs|cs)$/)],
      "npm run check:format",
    ),
    ...ALWAYS,
    touched(/^(scripts|\.githooks)\//).length && "npm run test:scripts",
    // The manifests are compiled into the Rust crates.
    touched(RUST).length && CARGO,
    "npm run build:bundle",
  ].filter(Boolean);
}

/**
 * check:quick's choice without a spec: what changed since the last check that passed here (or,
 * before the first, since the branch left the master's `main`), the Rust
 * gates only if Rust can see it, the specs it can affect. With neither to
 * measure from, everything.
 */
function affectedChoice() {
  const maps = readMaps(root);
  const branch = branchChanges(root, maps.coverage?.tree);
  if (!branch) return { rust: true, e2e: { all: "nothing to measure the change from" } };
  const { base, tree, changes } = branch;
  return {
    tree,
    rust: changes.some((c) => RUST.test(c.file)),
    e2e: affectedSpecs(changes, maps, gitTouch(root, base)),
  };
}
const choice = pick ? affectedChoice() : undefined;
/** A Playwright flag that may play less than the specs chosen (`--grep`). */
const narrowed = playwrightFlags.some((f) => !f.startsWith("--workers"));
/** The tree this run checks, for the next check:quick to measure from: its
 *  own or a full check's, not one with specs named (it plays only those). */
const tested = quick || buildOnly || narrowed ? undefined : (choice?.tree ?? worktreeTree(root));
if (choice) {
  const { e2e } = choice;
  console.log(`${NAME}: Rust gates ${choice.rust ? "run" : "skipped: nothing Rust reads changed"}`);
  console.log(
    "all" in e2e
      ? `${NAME}: the whole Playwright suite: ${e2e.all}`
      : `${NAME}: ${e2e.specs.length} Playwright spec(s) the change can affect` +
          (e2e.specs.length ? `:\n  ${e2e.specs.join("\n  ")}` : ""),
  );
}

/** Side by side. Cargo's own steps share one lock, so they are one chain. */
const FULL_STEPS = [
  LINT,
  buildOnly ? `${READY} && npm run check:clippy` : (choice?.rust ?? true) && CARGO,
  "npm run test:scripts",
  "npm run check:format",
  ...ALWAYS,
  "npm run build:bundle",
].filter(Boolean);

const seconds = (since) => `${Math.round((Date.now() - since) / 1000)} s`;

/** One command line through the shell, so `npm` resolves to npm.cmd on
 *  Windows. `live` shows its output as it comes, else whole at its end. */
function run(step, { live = false, env = {} } = {}) {
  const since = Date.now();
  const argv = Array.isArray(step);
  return new Promise((done) => {
    const child = spawn(argv ? step[0] : step, argv ? step.slice(1) : [], {
      cwd: root,
      shell: !argv,
      stdio: live ? "inherit" : ["ignore", "pipe", "pipe"],
      env: { ...process.env, ...env },
    });
    const out = [];
    child.stdout?.on("data", (d) => out.push(d));
    child.stderr?.on("data", (d) => out.push(d));
    child.on("error", (e) => out.push(Buffer.from(`${e.message}\n`)));
    child.on("close", (code) => {
      const ok = code === 0;
      const label = argv ? "playwright test" : step;
      process.stdout.write(Buffer.concat(out));
      console.log(`\n${NAME}: ${ok ? "ok" : "FAILED"} "${label}" (${seconds(since)})`);
      done(ok ? null : label);
    });
  });
}

/** Playwright's own command line, without a shell. */
const PLAYWRIGHT = [process.execPath, join(root, "node_modules/@playwright/test/cli.js"), "test"];
/** A spec file as Playwright's file filter (a pattern on the path). */
const specFilter = (spec) =>
  `[\\\\/]${spec
    .split("/")
    .pop()
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`;

/**
 * The Playwright runs, in order. The whole suite is one: `timing` runs the
 * rest first, then its own specs (docs/testing.md). A choice of specs is
 * two, since Playwright plays a project's dependencies in full whatever the
 * filter: the chosen specs of the rest, then those of `timing` alone.
 */
function suites() {
  if (buildOnly) return [];
  if (quick) return [[...PLAYWRIGHT, "--project=chromium", ...specs]];
  if (!choice || "all" in choice.e2e) return [[...PLAYWRIGHT, "--project=timing"]];
  const filters = choice.e2e.specs.map(specFilter);
  if (!filters.length) return [];
  return [
    [...PLAYWRIGHT, "--project=chromium", "--pass-with-no-tests", ...filters],
    [...PLAYWRIGHT, "--project=timing", "--no-deps", "--pass-with-no-tests", ...filters],
  ];
}

const start = Date.now();
const e2e = suites();
const mapRun = join(root, "node_modules/.cache/spec-map-run");
if (e2e.length) {
  // The bundle carries its source maps for the coverage map.
  process.env.RUESTMEISTER_SOURCEMAP = "1";
  rmSync(mapRun, { recursive: true, force: true });
  mkdirSync(mapRun, { recursive: true });
}
// Every one is waited for: one run names all that is wrong.
const steps = quick ? quickSteps() : FULL_STEPS;
const failed = (await Promise.all(steps.map((step) => run(step)))).filter(Boolean);
if (!failed.length && e2e.length) {
  // The bundle was built above: Playwright serves that one.
  for (const argv of e2e) {
    const result = await run([...argv, ...playwrightFlags], {
      live: true,
      env: { PLAYWRIGHT_BUNDLE_BUILT: "1", RUESTMEISTER_SPEC_MAP_DIR: mapRun },
    });
    if (result) failed.push(result);
  }
}
// Only a run that passed moves the map: a failed one keeps its older
// versions and tree, so the next check:quick still sees what failed as a change.
if (!failed.length && (e2e.length || tested)) {
  const whole = e2e.length > 0 && !quick && !narrowed && (!choice || "all" in choice.e2e);
  foldCoverage(root, mapRun, whole, tested);
  console.log(`${NAME}: the coverage map now holds the specs played (${SPEC_MAP})`);
}
if (failed.length) {
  console.error(`\n${NAME}: failed: ${failed.join(", ")}`);
  process.exit(1);
}
console.log(`\n${NAME}: all steps passed (${seconds(start)}).`);
