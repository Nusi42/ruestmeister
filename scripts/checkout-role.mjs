#!/usr/bin/env node
// Sets up a checkout's role, hooks and git config (docs/git-workflow.md):
//
//   node scripts/checkout-role.mjs setup [dir]         set the checkout up for
//       its role; `npm ci` / `npm install` run it, `npm run setup-checkout`
//       alone. Prints every setting it changed; a second run changes nothing.
//   node scripts/checkout-role.mjs guard-master [dir]  mark the master
//       (RUESTMEISTER_CHECKOUT_ROLE=master in its .env.local), then `setup`
//   node scripts/checkout-role.mjs role [dir]          print master, work or plain
//
// `setup`, in every checkout: the tracked hooks (core.hooksPath) and the
// commits `git blame` looks past. In the master and a work folder: the public
// identity. In the master: receive.denyCurrentBranch=updateInstead, so a work
// folder may push its main (git updates the master's files, and refuses
// while they hold changes). In a work folder: no push URL on `origin`, so it
// pushes to the master. Mark the master first: a work folder is one only
// once its origin is marked. `dir` defaults to the current directory.
import { execFileSync } from "node:child_process";

import { BLAME_IGNORE_FILE, HOOKS_DIR, checkoutRoot, guardMaster } from "./lib/checkout-role.mjs";
import { COMMIT_IDENTITY } from "./lib/identity.mjs";
import { checkoutRole } from "./lib/push-plan.mjs";

const USAGE = "usage: node scripts/checkout-role.mjs setup|guard-master|role [dir]";

/**
 * A setting of the checkout's local git config, `undefined` when unset.
 *
 * @param {string} root
 * @param {string} key
 * @returns {string | undefined}
 */
function getConfig(root, key) {
  try {
    return execFileSync("git", ["config", "--local", "--get", key], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return undefined;
  }
}

/**
 * Sets the checkout up for its role.
 *
 * @param {string} root
 * @param {"master" | "work" | "plain"} role
 * @returns {string[]} what it changed, one line each
 */
function setupCheckout(root, role) {
  /** @type {string[]} */
  const changed = [];
  const config = (/** @type {string[]} */ args) =>
    execFileSync("git", ["config", "--local", ...args], { cwd: root, stdio: "ignore" });
  const set = (/** @type {string} */ key, /** @type {string} */ value) => {
    if (getConfig(root, key) === value) return;
    config([key, value]);
    changed.push(`${key} = ${value}`);
  };
  set("core.hooksPath", HOOKS_DIR);
  set("blame.ignoreRevsFile", BLAME_IGNORE_FILE);
  if (role !== "plain") {
    set("user.name", COMMIT_IDENTITY.name);
    set("user.email", COMMIT_IDENTITY.email);
  }
  if (role === "master") set("receive.denyCurrentBranch", "updateInstead");
  const pushUrl = getConfig(root, "remote.origin.pushurl");
  if (role === "work" && pushUrl !== undefined) {
    config(["--unset-all", "remote.origin.pushurl"]);
    changed.push(`remote.origin.pushurl removed (was ${pushUrl}): origin pushes to the master`);
  }
  return changed;
}

const [command, dir = process.cwd()] = process.argv.slice(2);
try {
  const root = checkoutRoot(dir);
  if (command === "setup" || command === "guard-master") {
    if (command === "guard-master") guardMaster(root);
    const role = checkoutRole(root);
    for (const line of setupCheckout(root, role)) console.log(`checkout-role: ${line}`);
    console.log(`checkout-role: ${root} is set up as ${role}.`);
  } else if (command === "role") {
    console.log(checkoutRole(root));
  } else {
    console.error(USAGE);
    process.exitCode = 1;
  }
} catch (error) {
  const why = error instanceof Error ? error.message : String(error);
  // `npm install` from a source archive has no git checkout: no hooks then.
  // Not fatal, but said: a setting it failed to write (identity, push URL)
  // must not go unnoticed.
  if (command === "setup") {
    console.warn(`checkout-role: setup did not finish: ${why}`);
    process.exitCode = 0;
  } else {
    console.error(`checkout-role: ${why}`);
    process.exitCode = 1;
  }
}
