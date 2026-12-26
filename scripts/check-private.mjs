#!/usr/bin/env node
// The private-data guard (docs/git-workflow.md): no value from the private
// pattern list (scripts/lib/private-patterns.mjs) in what the repository
// holds or publishes. Findings name the pattern's file and line, never the value.
//
//   node scripts/check-private.mjs         every tracked file (names and text)
//   node scripts/check-private.mjs --push [--remote <name>]  the commits a
//       push adds: messages, author and committer, added lines (git's
//       pre-push ref lines on stdin)
//
// The pre-push hook runs it (scripts/lib/push-plan.mjs); `npm run
// check:private` runs the first form. Without any pattern file it fails in the
// master and its work folders and passes in a plain clone.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

import { checkoutRoot } from "./lib/checkout-role.mjs";
import {
  findPrivate,
  loadPatterns,
  missingPatternsMessage,
  noPatternsHead,
  requiresPatterns,
} from "./lib/private-patterns.mjs";
import {
  checkoutRole,
  hasCommit,
  parsePushLines,
  pushedRange,
  remoteArg,
} from "./lib/push-plan.mjs";

/** Separates the commits in the `git log` output read by {@link pushedFindings}. */
const COMMIT_MARK = "\u0001";

/**
 * Findings in every tracked file: its path, and its text unless it is binary.
 *
 * @param {string} root
 * @param {{ line: number, re: RegExp }[]} patterns
 * @returns {string[]}
 */
function treeFindings(root, patterns) {
  const files = execFileSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter(Boolean);
  const found = [];
  for (const file of files) {
    found.push(...findPrivate(file, patterns, "(file name)").map((f) => `${file} ${f}`));
    const full = path.join(root, file);
    // A submodule is a directory here; a deleted file is not there.
    if (!fs.existsSync(full) || !fs.statSync(full).isFile()) continue;
    const bytes = fs.readFileSync(full);
    if (bytes.includes(0)) continue;
    found.push(...findPrivate(bytes.toString("utf8"), patterns, file));
  }
  return found;
}

/**
 * Findings in the commits a push adds (ref lines on stdin).
 *
 * @param {string} root
 * @param {{ line: number, re: RegExp }[]} patterns
 * @param {string} input git's pre-push ref lines
 * @returns {string[]}
 */
function pushedFindings(root, patterns, input) {
  const found = [];
  for (const ref of parsePushLines(input)) {
    const range = pushedRange(ref, (sha) => hasCommit(root, sha), remoteArg(process.argv));
    if (range === undefined) continue;
    const log = execFileSync(
      "git",
      [
        "log",
        `--format=${COMMIT_MARK}%H%n%an <%ae>%n%cn <%ce>%n%B`,
        "-p",
        "-U0",
        "--no-color",
        "--no-ext-diff",
        ...range,
      ],
      { cwd: root, encoding: "utf8", maxBuffer: 1024 * 1024 * 1024 },
    );
    let sha = "";
    let inDiff = false;
    for (const line of log.split(/\r?\n/)) {
      if (line.startsWith(COMMIT_MARK)) {
        sha = line.slice(COMMIT_MARK.length, COMMIT_MARK.length + 10);
        inDiff = false;
        continue;
      }
      if (line.startsWith("diff --git ")) inDiff = true;
      if (!inDiff) {
        found.push(...findPrivate(line, patterns, `${sha} message or identity`));
      } else if (line.startsWith("+") && !line.startsWith("+++ ")) {
        found.push(...findPrivate(line.slice(1), patterns, `${sha} added line`));
      }
    }
  }
  return found.map((f) => f.replace(/:1:\d+: /, ": "));
}

const root = checkoutRoot(process.cwd());
const patterns = loadPatterns();
if (patterns === undefined && requiresPatterns(checkoutRole(root))) {
  console.error(missingPatternsMessage("private"));
  process.exitCode = 1;
} else if (patterns === undefined) {
  console.log(`${noPatternsHead("private")}, a plain clone, nothing to check`);
} else {
  const push = process.argv.includes("--push");
  const found = push
    ? pushedFindings(root, patterns, fs.readFileSync(0, "utf8"))
    : treeFindings(root, patterns);
  if (found.length === 0) {
    console.log(`private: clean (${push ? "pushed commits" : "tracked files"})`);
  } else {
    for (const f of found) console.error(f);
    console.error(
      `\nprivate: ${found.length} finding(s). Remove the value (the finding names its pattern ` +
        "by file and line), or replace it with a placeholder; never copy it anywhere else.",
    );
    process.exitCode = 1;
  }
}
