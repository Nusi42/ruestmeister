// Which checkout this is: the master, a work folder of the master, or a plain
// clone (docs/git-workflow.md). The role is explicit configuration, never a
// path test: `RUESTMEISTER_CHECKOUT_ROLE=master` in the checkout's gitignored
// `.env.local` (or in the environment, which wins) marks the master. A work
// folder is a checkout whose `origin` is a local path to a marked master.
// Without any configuration a clone is plain and everything works as before.
//
// The CLI is scripts/checkout-role.mjs; tests in scripts/test/.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

/** The checkout's local settings file (gitignored, never committed). */
export const LOCAL_ENV = ".env.local";

/** The setting that names the checkout's role. */
export const ROLE_KEY = "RUESTMEISTER_CHECKOUT_ROLE";

/** The role that makes a checkout the master. */
export const MASTER_ROLE = "master";

/** The tracked git hooks, relative to a checkout's root. */
export const HOOKS_DIR = ".githooks";

/** The commits `git blame` looks past: bulk comment and format sweeps. */
export const BLAME_IGNORE_FILE = ".git-blame-ignore-revs";

/**
 * The checkout's settings: `.env.local` overlaid with `env`.
 *
 * @param {string} root
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {Record<string, string | undefined>}
 */
export function localSettings(root, env = process.env) {
  const file = path.join(root, LOCAL_ENV);
  const local = fs.existsSync(file) ? parseEnv(fs.readFileSync(file, "utf8")) : {};
  return { ...local, ...env };
}

/**
 * Whether the checkout at `root` is the master.
 *
 * @param {string} root
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {boolean}
 */
export function isMaster(root, env = process.env) {
  return localSettings(root, env)[ROLE_KEY] === MASTER_ROLE;
}

/**
 * `.env.local` text with the master role set; every other line is kept.
 *
 * @param {string} text the current `.env.local`, empty when there is none
 * @returns {string}
 */
export function markedAsMaster(text) {
  const own = new RegExp(`^\\s*${ROLE_KEY}\\s*=`);
  const kept = text.split(/\r?\n/).filter((line) => line.trim() !== "" && !own.test(line));
  return `${[...kept, `${ROLE_KEY}=${MASTER_ROLE}`].join("\n")}\n`;
}

/**
 * The URL of the checkout's `origin`, or `undefined` when it has none.
 *
 * @param {string} root
 * @returns {string | undefined}
 */
export function originOf(root) {
  try {
    const url = execFileSync("git", ["remote", "get-url", "origin"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return url === "" ? undefined : url;
  } catch {
    return undefined;
  }
}

/**
 * The root of the git checkout that contains `dir`.
 *
 * @param {string} dir
 * @returns {string}
 */
export function checkoutRoot(dir) {
  return execFileSync("git", ["rev-parse", "--show-toplevel"], {
    cwd: dir,
    encoding: "utf8",
  }).trim();
}

/**
 * Marks the checkout at `root` as the master: writes the role into its
 * `.env.local`. scripts/checkout-role.mjs then sets it up.
 *
 * @param {string} root
 */
export function guardMaster(root) {
  const file = path.join(root, LOCAL_ENV);
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
  fs.writeFileSync(file, markedAsMaster(text));
}
