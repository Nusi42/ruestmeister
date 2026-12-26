// The commit message rule (scripts/lib/commit-message.mjs,
// docs/git-workflow.md); the hooks that run it are driven through git in
// hooks.test.mjs. Run: npm run test:scripts
import assert from "node:assert/strict";
import { test } from "node:test";

import { MAX_SUBJECT, commitMessageProblems, messageText } from "../lib/commit-message.mjs";

test("a Conventional Commits subject with an optional scope passes", () => {
  for (const ok of [
    "fix(battle): decide won or lost by one rule",
    "feat: add relics",
    "refactor(ui)!: rename the portrait sizes",
    "chore(release): 0.3.26",
    "docs(git): describe the identity\n\nWhy it matters.\n\nCo-Authored-By: A <a@example.net>",
    "Merge branch 'side'",
  ]) {
    assert.deepEqual(commitMessageProblems(ok), [], ok);
  }
});

test("a subject that is not one, too long, or ends with a period is refused", () => {
  assert.match(commitMessageProblems("Fixed the thing")[0], /must read/);
  assert.match(commitMessageProblems("Fix(ui): x")[0], /must read/);
  assert.match(commitMessageProblems("fix(UI): x")[0], /must read/);
  const long = `fix: ${"x".repeat(MAX_SUBJECT)}`;
  assert.match(commitMessageProblems(long).join(), /characters long/);
  assert.match(commitMessageProblems("fix: keep it.").join(), /period/);
  assert.match(commitMessageProblems("fix: keep it\nbody").join(), /blank line/);
});

test("session trailers, claude.ai links and unfinished work are refused", () => {
  assert.match(commitMessageProblems("fix: x\n\nClaude-Session: abc").join(), /session trailer/);
  assert.match(commitMessageProblems("fix: x\n\nsee https://claude.ai/x").join(), /claude\.ai/);
  assert.match(commitMessageProblems("fix: WIP on x").join(), /finished work/);
});

test("git's comment lines and everything below the scissors line are not the message", () => {
  const raw =
    "fix: x\n\nbody\n# Please enter\n# ------------------------ >8 ------------------------\ndiff";
  assert.equal(messageText(raw).trim(), "fix: x\n\nbody");
});
