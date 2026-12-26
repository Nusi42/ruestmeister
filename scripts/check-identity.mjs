#!/usr/bin/env node
// Every commit of the master and its work folders carries the public identity
// (scripts/lib/identity.mjs, docs/git-workflow.md):
//
//   node scripts/check-identity.mjs --commit  the commit being made: its
//       author and committer (`git var`); the commit-msg hook runs it
//   node scripts/check-identity.mjs --push [--remote <name>]  the commits a
//       push adds (git's pre-push ref lines on stdin); the pre-push hook runs it
//
// A plain clone passes: a contributor commits under their own name.
//
// Runs on load, never behind an "is this the main module" test: a hook that
// silently did nothing would let every commit through.
import { execFileSync } from "node:child_process";
import fs from "node:fs";

import { checkoutRoot } from "./lib/checkout-role.mjs";
import {
  COMMIT_IDENTITY,
  formatIdentity,
  holdsIdentity,
  isPublicIdentity,
  parseIdent,
} from "./lib/identity.mjs";
import {
  checkoutRole,
  hasCommit,
  parsePushLines,
  pushedRange,
  remoteArg,
} from "./lib/push-plan.mjs";

/** Separates the fields in the `git log` output read by {@link pushedFindings}. */
const FIELD = "\u0001";

/**
 * Findings for the commit being made.
 *
 * @param {string} root
 * @returns {string[]}
 */
function commitFindings(root) {
  const found = [];
  for (const [role, variable] of [
    ["author", "GIT_AUTHOR_IDENT"],
    ["committer", "GIT_COMMITTER_IDENT"],
  ]) {
    let line = "";
    try {
      line = execFileSync("git", ["var", variable], {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
    } catch {
      // No identity configured at all: git refuses the commit anyway.
    }
    const who = parseIdent(line);
    if (!isPublicIdentity(who)) found.push(`this commit: the ${role} is not the public identity`);
  }
  return found;
}

/**
 * Findings in the commits a push adds.
 *
 * @param {string} root
 * @param {string} input git's pre-push ref lines
 * @param {string | undefined} remote the remote pushed to
 * @returns {string[]}
 */
function pushedFindings(root, input, remote) {
  const found = [];
  for (const ref of parsePushLines(input)) {
    const range = pushedRange(ref, (sha) => hasCommit(root, sha), remote);
    if (range === undefined) continue;
    const log = execFileSync(
      "git",
      ["log", `--format=%h${FIELD}%an${FIELD}%ae${FIELD}%cn${FIELD}%ce`, ...range],
      { cwd: root, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 },
    );
    for (const line of log.split("\n").filter(Boolean)) {
      const [sha, an, ae, cn, ce] = line.split(FIELD);
      if (!isPublicIdentity({ name: an, email: ae }))
        found.push(`${sha}: the author is not the public identity`);
      if (!isPublicIdentity({ name: cn, email: ce }))
        found.push(`${sha}: the committer is not the public identity`);
    }
  }
  return found;
}

const root = checkoutRoot(process.cwd());
const push = process.argv.includes("--push");
if (!holdsIdentity(checkoutRole(root))) {
  console.log("identity: a plain clone, nothing to check");
} else {
  const found = push
    ? pushedFindings(root, fs.readFileSync(0, "utf8"), remoteArg(process.argv))
    : commitFindings(root);
  if (found.length === 0) {
    console.log(
      `identity: ${push ? "every pushed commit" : "this commit"} is ${formatIdentity(COMMIT_IDENTITY)}`,
    );
  } else {
    for (const f of found) console.error(f);
    console.error(
      `\nidentity: commits here carry ${formatIdentity(COMMIT_IDENTITY)} as author and ` +
        "committer. Set it in this checkout:\n" +
        `  git config user.name "${COMMIT_IDENTITY.name}"\n` +
        `  git config user.email "${COMMIT_IDENTITY.email}"\n` +
        "then redo the commit (`git commit --amend --reset-author` for the last one; " +
        '`git rebase --exec "git commit --amend --no-edit --reset-author" <base>` for several).',
    );
    process.exitCode = 1;
  }
}
