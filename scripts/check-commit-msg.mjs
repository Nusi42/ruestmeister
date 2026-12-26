#!/usr/bin/env node
// The commit message rule (scripts/lib/commit-message.mjs,
// docs/git-workflow.md):
//
//   node scripts/check-commit-msg.mjs <message file>  the commit being made;
//       the commit-msg hook runs it in every checkout
//   node scripts/check-commit-msg.mjs --push [--remote <name>]  the commits
//       a push adds (git's pre-push ref lines on stdin); the pre-push hook
//       runs it on pushes to and from the master
//
// Runs on load, never behind an "is this the main module" test.
import { execFileSync } from "node:child_process";
import fs from "node:fs";

import { checkoutRoot } from "./lib/checkout-role.mjs";
import { commitMessageProblems, messageText } from "./lib/commit-message.mjs";
import { hasCommit, parsePushLines, pushedRange, remoteArg } from "./lib/push-plan.mjs";

/** Separates the commits in the `git log` output read by {@link pushedProblems}. */
const COMMIT_MARK = "\u0001";

/**
 * Problems in the messages of the commits a push adds.
 *
 * @param {string} root
 * @param {string} input git's pre-push ref lines
 * @param {string | undefined} remote
 * @returns {string[]}
 */
function pushedProblems(root, input, remote) {
  const found = [];
  for (const ref of parsePushLines(input)) {
    const range = pushedRange(ref, (sha) => hasCommit(root, sha), remote);
    if (range === undefined) continue;
    const log = execFileSync("git", ["log", `--format=${COMMIT_MARK}%h%n%B`, ...range], {
      cwd: root,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
    });
    for (const entry of log.split(COMMIT_MARK).filter(Boolean)) {
      const [sha, ...body] = entry.split("\n");
      for (const p of commitMessageProblems(body.join("\n"))) found.push(`${sha}: ${p}`);
    }
  }
  return found;
}

const argv = process.argv.slice(2);
const push = argv.includes("--push");
const [file] = argv;
let problems;
if (push) {
  problems = pushedProblems(
    checkoutRoot(process.cwd()),
    fs.readFileSync(0, "utf8"),
    remoteArg(argv),
  );
} else if (file === undefined) {
  console.error("usage: node scripts/check-commit-msg.mjs <message file> | --push");
  process.exit(1);
} else {
  problems = commitMessageProblems(messageText(fs.readFileSync(file, "utf8")));
}
if (problems.length === 0) {
  console.log(`commit message: ${push ? "every pushed message follows" : "follows"} the rule`);
} else {
  for (const p of problems) console.error(`commit message: ${p}`);
  console.error(
    '\nSee docs/git-workflow.md "Commit messages" (e.g. "fix(battle): keep the turn on a ' +
      'retry"); never use --no-verify.',
  );
  process.exitCode = 1;
}
