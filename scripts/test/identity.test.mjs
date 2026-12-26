// The public commit identity (scripts/lib/identity.mjs, docs/git-workflow.md);
// the hooks that enforce it are driven through git in hooks.test.mjs.
// Run: npm run test:scripts
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  COMMIT_IDENTITY,
  formatIdentity,
  holdsIdentity,
  isPublicIdentity,
  parseIdent,
} from "../lib/identity.mjs";

test("git's ident lines are read with and without a date", () => {
  assert.deepEqual(parseIdent("Sam Doe <sam@example.net> 1730000000 +0100\n"), {
    name: "Sam Doe",
    email: "sam@example.net",
  });
  assert.deepEqual(parseIdent("Sam <sam@example.net>"), { name: "Sam", email: "sam@example.net" });
  assert.equal(parseIdent(""), undefined);
  assert.equal(parseIdent("no address"), undefined);
});

test("only the public name AND address pass", () => {
  assert.equal(isPublicIdentity(COMMIT_IDENTITY), true);
  assert.equal(isPublicIdentity(parseIdent(`${formatIdentity(COMMIT_IDENTITY)} 1 +0000`)), true);
  assert.equal(isPublicIdentity({ ...COMMIT_IDENTITY, name: "sam" }), false);
  assert.equal(isPublicIdentity({ ...COMMIT_IDENTITY, email: "sam@example.net" }), false);
  assert.equal(isPublicIdentity(undefined), false);
  assert.match(COMMIT_IDENTITY.email, /@users\.noreply\.github\.com$/);
});

test("the name is the login the no-reply address spells", () => {
  assert.match(COMMIT_IDENTITY.name, /^[A-Za-z0-9-]+$/);
  assert.equal(
    COMMIT_IDENTITY.email,
    `${COMMIT_IDENTITY.email.split("+")[0]}+${COMMIT_IDENTITY.name}@users.noreply.github.com`,
  );
});

test("the master and work folders are held to it, a plain clone is not", () => {
  assert.equal(holdsIdentity("master"), true);
  assert.equal(holdsIdentity("work"), true);
  assert.equal(holdsIdentity("plain"), false);
});
