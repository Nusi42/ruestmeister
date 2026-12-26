#!/usr/bin/env node
// No merge commits in what a push adds (docs/git-workflow.md): branches are
// combined by rebasing onto the target and a fast-forward, so `main` stays a
// straight line. Run by the pre-push hook (scripts/lib/push-plan.mjs) on
// pushes to and from the master; reads git's ref lines on stdin and checks
// the pushing checkout. Older merge commits already on a remote are not
// what a push adds and are never reported, and neither is a merge made
// before the rule (`isNewMerge`): the history rewrite gave those
// new ids, so they travel in the push that publishes it.
import { execFileSync } from "node:child_process";
import fs from "node:fs";

import { checkoutRoot } from "./lib/checkout-role.mjs";
import { hasCommit, isNewMerge, parsePushLines, pushedRange, remoteArg } from "./lib/push-plan.mjs";

const root = checkoutRoot(process.cwd());
const merges = [];
for (const ref of parsePushLines(fs.readFileSync(0, "utf8"))) {
  const range = pushedRange(ref, (sha) => hasCommit(root, sha), remoteArg(process.argv));
  if (range === undefined) continue;
  const out = execFileSync("git", ["log", "--merges", "--format=%ct %h %s", ...range], {
    cwd: root,
    encoding: "utf8",
  });
  for (const line of out.split("\n").filter(Boolean)) {
    const [when, ...rest] = line.split(" ");
    if (isNewMerge(Number(when))) merges.push(rest.join(" "));
  }
}

if (merges.length === 0) {
  console.log("linear: no merge commits to push");
} else {
  for (const merge of merges) console.error(`merge commit ${merge}`);
  console.error(
    `\nlinear: ${merges.length} merge commit(s) in the push. Combine branches by rebasing ` +
      "onto the target branch (`git rebase <target>`, then `git merge --ff-only`), never " +
      "with a merge commit (docs/git-workflow.md).",
  );
  process.exitCode = 1;
}
