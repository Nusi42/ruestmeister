// The push decision (scripts/lib/push-plan.mjs, docs/git-workflow.md) for
// every combination of checkout role, remote URL and pushed refs, and the
// roles themselves. Run: npm run test:scripts
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

import { LOCAL_ENV, ROLE_KEY } from "../lib/checkout-role.mjs";
import {
  IDENTITY,
  LINEAR,
  MESSAGES,
  PRIVATE_PUSHED,
  PRIVATE_TREE,
  LINEAR_SINCE,
  checkoutRole,
  isAncestor,
  isLocalUrl,
  isMasterUrl,
  isNewMerge,
  masterOf,
  parsePushLines,
  publishCommand,
  publishable,
  pushPlan,
  pushedRange,
  remoteArg,
} from "../lib/push-plan.mjs";
import { NETWORK_URL, ZERO_SHA, git, initRepo, withTempDir } from "./temp-repo.mjs";

const LOCAL_URLS = [
  "C:\\work\\master",
  "C:/work/master",
  "\\\\host\\share\\master",
  "/home/sam/master",
  "../master",
  "./master",
  "file:///C:/work/master",
];
const NETWORK_URLS = [NETWORK_URL, "ssh://git@example.com/r.git", "git@example.com:r.git"];

const OLD = "b".repeat(40);
const NEW = "a".repeat(40);
const MAIN = {
  localRef: "refs/heads/main",
  localSha: NEW,
  remoteRef: "refs/heads/main",
  remoteSha: OLD,
};
const TAG = {
  localRef: "refs/tags/v1.2.3",
  localSha: NEW,
  remoteRef: "refs/tags/v1.2.3",
  remoteSha: ZERO_SHA,
};
/** The four guards every push runs. */
const GUARDS = [PRIVATE_PUSHED.id, IDENTITY.id, MESSAGES.id, LINEAR.id];
/** A ref line pushing `localRef` to `remoteRef`. */
const ref = (/** @type {string} */ localRef, remoteRef = localRef, remoteSha = OLD) => ({
  localRef,
  localSha: NEW,
  remoteRef,
  remoteSha,
});
/** OLD is under NEW: a fast-forward. */
const ff = (/** @type {string} */ old, /** @type {string} */ sha) => old === OLD && sha === NEW;

/** @param {ReturnType<typeof pushPlan>} plan */
const ids = (plan) => ("steps" in plan ? plan.steps.map((s) => s.id) : plan.refusal);

test("a remote URL is local when it names a path", () => {
  for (const url of LOCAL_URLS) assert.equal(isLocalUrl(url), true, url);
  for (const url of NETWORK_URLS) assert.equal(isLocalUrl(url), false, url);
});

test("no push runs a test", () => {
  const plans = [];
  for (const role of /** @type {const} */ (["plain", "work", "master"])) {
    for (const url of [...LOCAL_URLS, ...NETWORK_URLS]) {
      plans.push(pushPlan({ role, url, refs: [MAIN] }));
      plans.push(pushPlan({ role, url, refs: [MAIN], intoMaster: true, fastForward: ff }));
    }
  }
  for (const plan of plans) {
    if ("steps" in plan) {
      for (const step of plan.steps) assert.doesNotMatch(step.args.join(" "), /check-full/);
    }
  }
});

test("a plain clone runs the guard and the linear check for every push", () => {
  for (const url of [...LOCAL_URLS, ...NETWORK_URLS]) {
    assert.deepEqual(ids(pushPlan({ role: "plain", url, refs: [MAIN] })), [
      PRIVATE_PUSHED.id,
      LINEAR.id,
    ]);
  }
});

test("a work folder pushes any branch to a sibling with the four guards", () => {
  for (const url of LOCAL_URLS) {
    for (const r of [ref("refs/heads/WIN2"), ref("refs/heads/x", "refs/heads/y", ZERO_SHA)]) {
      assert.deepEqual(ids(pushPlan({ role: "work", url, refs: [r] })), GUARDS);
    }
  }
});

test("into the master: main by fast-forward with the four guards, from any checkout", () => {
  for (const role of /** @type {const} */ (["work", "plain", "master"])) {
    for (const refs of [
      [MAIN],
      [ref("refs/heads/WIN1", "refs/heads/main")],
      [ref("HEAD", "refs/heads/main")],
      [ref("refs/heads/main", "refs/heads/main", ZERO_SHA)],
    ]) {
      const plan = pushPlan({ role, url: "C:\\m", refs, intoMaster: true, fastForward: ff });
      assert.deepEqual(ids(plan), GUARDS, `${role} ${refs[0].localRef}`);
    }
  }
});

test("into the master: no other ref, no deletion", () => {
  for (const r of [
    ref("refs/heads/WIN1"),
    ref("refs/heads/main", "refs/heads/other"),
    ref("refs/tags/v1.2.3"),
    { ...MAIN, localSha: ZERO_SHA },
  ]) {
    const plan = pushPlan({
      role: "work",
      url: "C:\\m",
      refs: [MAIN, r],
      intoMaster: true,
      fastForward: ff,
    });
    assert.ok("refusal" in plan, r.remoteRef);
    assert.match(plan.refusal, /the master takes only main/);
    assert.ok(plan.refusal.includes(`${r.localRef} -> ${r.remoteRef}`));
  }
});

test("into the master: main never moves but by fast-forward", () => {
  const plan = pushPlan({
    role: "work",
    url: "C:\\m",
    refs: [MAIN],
    intoMaster: true,
    fastForward: () => false,
  });
  assert.ok("refusal" in plan);
  assert.match(plan.refusal, /moves only by fast-forward/);
  // Without a test of its own, nothing counts as a fast-forward.
  assert.ok("refusal" in pushPlan({ role: "work", url: "C:\\m", refs: [MAIN], intoMaster: true }));
});

test("a work folder never pushes to a network remote, and is told the master's command", () => {
  for (const url of NETWORK_URLS) {
    const plan = pushPlan({ role: "work", url, refs: [MAIN], master: "C:\\m" });
    assert.ok("refusal" in plan);
    assert.match(
      plan.refusal,
      /a work folder pushes only to the master's main or a sibling work folder/,
    );
    assert.ok(plan.refusal.includes(publishCommand("C:\\m")));
  }
});

test("the master pushes any branch to a local path with the four guards", () => {
  for (const url of LOCAL_URLS) {
    for (const refs of [[MAIN], [ref("refs/heads/x")], [ref("refs/tags/pre-rebase")]]) {
      assert.deepEqual(ids(pushPlan({ role: "master", url, refs })), GUARDS);
    }
  }
});

test("the master publishes main and release tags with the four guards and the tracked-file guard", () => {
  for (const url of NETWORK_URLS) {
    for (const refs of [[MAIN], [TAG], [MAIN, TAG], []]) {
      assert.deepEqual(ids(pushPlan({ role: "master", url, refs })), [...GUARDS, PRIVATE_TREE.id]);
    }
  }
});

test("the master publishes nothing but main and release tags", () => {
  const others = [
    ref("refs/heads/WIN1", "refs/heads/WIN1"),
    ref("refs/heads/WIN1", "refs/heads/main"),
    ref("refs/heads/main", "refs/heads/other"),
    ref("refs/tags/pre-rebase", "refs/tags/pre-rebase"),
    ref("refs/tags/v1.2", "refs/tags/v1.2"),
    ref("refs/tags/v1.2.3", "refs/tags/v1.2.4"),
  ];
  for (const other of others) {
    const plan = pushPlan({ role: "master", url: NETWORK_URL, refs: [MAIN, other] });
    assert.ok("refusal" in plan, other.localRef);
    assert.ok(plan.refusal.includes(`${other.localRef} -> ${other.remoteRef}`));
  }
  assert.equal(publishable(MAIN), true);
  assert.equal(publishable(TAG), true);
  assert.equal(publishable(ref("refs/tags/v0.3.26-rc.1", "refs/tags/v0.3.26-rc.1")), true);
});

test("git's pre-push ref lines are parsed, blank lines skipped", () => {
  const sha = "a".repeat(40);
  assert.deepEqual(parsePushLines(`refs/heads/main ${sha} refs/heads/main ${ZERO_SHA}\n\n`), [
    {
      localRef: "refs/heads/main",
      localSha: sha,
      remoteRef: "refs/heads/main",
      remoteSha: ZERO_SHA,
    },
  ]);
});

test("what a push adds: not on the remote's tracking branches, not under its old value", () => {
  const local = "a".repeat(40);
  const old = "b".repeat(40);
  assert.equal(
    pushedRange({ localSha: ZERO_SHA, remoteSha: old }, () => true, "github"),
    undefined,
  );
  assert.deepEqual(
    pushedRange({ localSha: local, remoteSha: ZERO_SHA }, () => true, "github"),
    [local, "--not", "--remotes=github"],
  );
  assert.deepEqual(
    pushedRange({ localSha: local, remoteSha: old }, () => true, "github"),
    [local, "--not", "--remotes=github", old],
  );
  // A remote value this repository does not have cannot be excluded.
  assert.deepEqual(
    pushedRange({ localSha: local, remoteSha: old }, () => false, "github"),
    [local, "--not", "--remotes=github"],
  );
  // A push to a bare URL has no tracking branches to leave out.
  assert.deepEqual(
    pushedRange({ localSha: local, remoteSha: old }, () => true),
    [local, "--not", old],
  );
  assert.equal(remoteArg(["--push", "--remote", "origin"]), "origin");
  assert.equal(remoteArg(["--push"]), undefined);
});

test("the role comes from .env.local or the environment and from origin, never from a path", () => {
  withTempDir("ruestmeister-role-", (base) => {
    const master = initRepo(path.join(base, "OneDrive", "master"));
    const work = path.join(base, "work");
    git(base, ["clone", "-q", master, work]);
    const env = {};
    assert.equal(checkoutRole(master, env), "plain");
    assert.equal(checkoutRole(work, env), "plain");
    assert.equal(checkoutRole(master, { [ROLE_KEY]: "master" }), "master");

    fs.writeFileSync(path.join(master, LOCAL_ENV), `${ROLE_KEY}=master\n`);
    assert.equal(checkoutRole(master, env), "master");
    assert.equal(checkoutRole(work, env), "work");
    assert.equal(path.resolve(masterOf(work) ?? ""), path.resolve(master));

    // A network origin is never a master.
    git(work, ["remote", "set-url", "origin", NETWORK_URL]);
    assert.equal(checkoutRole(work, env), "plain");
  });
});

test("a merge falls under the linear rule from the day the rule took effect", () => {
  assert.equal(LINEAR_SINCE, Date.parse("2026-10-31T00:00:00Z") / 1000);
  assert.equal(isNewMerge(LINEAR_SINCE), true);
  assert.equal(isNewMerge(LINEAR_SINCE + 86_400), true);
  assert.equal(isNewMerge(LINEAR_SINCE - 1), false);
});

test("a fast-forward is an ancestor; an unknown commit is none", () => {
  withTempDir("ruestmeister-ff-", (base) => {
    const repo = initRepo(base);
    const first = git(repo, ["rev-parse", "HEAD"]).trim();
    git(repo, [
      "-c",
      "core.hooksPath=no-hooks",
      "commit",
      "-q",
      "--allow-empty",
      "-m",
      "chore: next",
    ]);
    const next = git(repo, ["rev-parse", "HEAD"]).trim();
    assert.equal(isAncestor(repo, first, next), true);
    assert.equal(isAncestor(repo, next, first), false);
    assert.equal(isAncestor(repo, "c".repeat(40), next), false);
  });
});

test("a local URL leads into the master only when that checkout is marked", () => {
  withTempDir("ruestmeister-into-", (base) => {
    const master = initRepo(path.join(base, "master"));
    const work = path.join(base, "work");
    git(base, ["clone", "-q", master, work]);
    assert.equal(isMasterUrl(work, master), false);
    fs.writeFileSync(path.join(master, LOCAL_ENV), `${ROLE_KEY}=master\n`);
    assert.equal(isMasterUrl(work, master), true);
    assert.equal(isMasterUrl(work, "../master"), true);
    assert.equal(isMasterUrl(work, NETWORK_URL), false);
  });
});
