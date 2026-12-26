// Throw-away git repositories for the tooling tests (scripts/test/).
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** This checkout's root. */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** A network remote's URL (never contacted: the hook refuses or runs only local checks). */
export const NETWORK_URL = "https://example.com/repo.git";

/** git's "no object" id in pre-push ref lines. */
export const ZERO_SHA = "0".repeat(40);

/**
 * Runs git in `dir` without the user's hooks or identity; throws on failure.
 *
 * @param {string} dir
 * @param {string[]} args
 * @returns {string} stdout
 */
export function git(dir, args) {
  return execFileSync("git", args, {
    cwd: dir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/**
 * A new repository at `dir` on branch `main` with one commit ("chore: start").
 *
 * @param {string} dir
 * @returns {string} dir
 */
export function initRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  git(dir, ["init", "-q", "-b", "main"]);
  git(dir, ["config", "user.email", "sam@example.net"]);
  git(dir, ["config", "user.name", "Sam"]);
  git(dir, ["config", "core.autocrlf", "false"]);
  fs.writeFileSync(path.join(dir, "a.txt"), "a\n");
  git(dir, ["add", "a.txt"]);
  git(dir, ["-c", "core.hooksPath=no-hooks", "commit", "-q", "-m", "chore: start"]);
  return dir;
}

/**
 * Runs `body` with a fresh temporary directory and removes it afterwards.
 *
 * @param {string} prefix
 * @param {(dir: string) => void} body
 */
export function withTempDir(prefix, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  try {
    body(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
