// What the pre-push hook runs for a push (docs/git-workflow.md), decided in
// one function, `pushPlan`, from the pushing checkout's role and the
// remote's URL. scripts/pre-push.mjs runs the plan; tests in
// scripts/test/push-plan.test.mjs (every combination) and
// scripts/test/hooks.test.mjs (the hook itself, through git).
//
// No push runs a test: the master mostly fetches, and a fetch runs no hook.
// Every push runs the same four guards on the commits it adds: the
// private-data guard, the public identity, the message rule, no merge
// commits. A person or an agent runs `npm run check:quick` before a branch
// moves on; `npm run release:win` runs the whole suite.
//
// - Into the master (a local path to a checkout marked as one), from any
//   checkout: only `main`, by fast-forward.
// - The master pushes to a local path (a work folder) anything, and to a
//   network remote only `main` and release tags (`v<semver>`), there also
//   with the private-data guard on every tracked file.
// - A work folder (its `origin` is the master) pushes to a local path
//   anything; to a network remote nothing.
// - A plain clone (no master) runs only the private-data guard and no merge
//   commits on every push.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isMaster, originOf } from "./checkout-role.mjs";

/** The remote the master publishes to. */
export const PUBLIC_REMOTE = "github";

/** The branch the master publishes. */
export const PUBLISH_BRANCH = "main";

/** A release tag: `v` and a semantic version (scripts/release/release-win.ps1 writes them). */
export const RELEASE_TAG = /^v\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/**
 * The command that publishes `main` from the master.
 *
 * @param {string} master the master checkout's path
 * @returns {string}
 */
export function publishCommand(master) {
  return `git -C "${master}" push ${PUBLIC_REMOTE} ${PUBLISH_BRANCH}`;
}

/** URLs that name a path on this machine; everything else is a network remote. */
const LOCAL_URL = [
  /^[A-Za-z]:[\\/]/, // C:\… or C:/…
  /^\\\\/, // \\host\share
  /^\//, // /…
  /^\.\.?(?:[\\/]|$)/, // ./x, ../x
  /^file:\/\//i,
];

/**
 * Whether a remote URL is a local path (`C:\…`, `/…`, `../x`,
 * `\\host\share`, `file://…`); `https://…`, `ssh://…`, `git@host:…` and
 * every other form are network remotes.
 *
 * @param {string} url
 * @returns {boolean}
 */
export function isLocalUrl(url) {
  return LOCAL_URL.some((re) => re.test(url.trim()));
}

/**
 * The directory a local remote URL names, resolved against `root`.
 *
 * @param {string} root the checkout the URL is configured in
 * @param {string} url a URL for which {@link isLocalUrl} holds
 * @returns {string}
 */
export function localPath(root, url) {
  const trimmed = url.trim();
  return /^file:\/\//i.test(trimmed) ? fileURLToPath(trimmed) : path.resolve(root, trimmed);
}

/**
 * The master a work folder pushes to (its local `origin`, marked as the
 * master), or `undefined` when the checkout has none.
 *
 * @param {string} root
 * @returns {string | undefined}
 */
export function masterOf(root) {
  const origin = originOf(root);
  if (origin === undefined || !isLocalUrl(origin)) return undefined;
  const dir = localPath(root, origin);
  // Only the origin's own .env.local counts, not this process's environment.
  return isMaster(dir, {}) ? dir : undefined;
}

/**
 * Whether a remote URL leads into a master: a local path to a checkout marked
 * as one. A push there may only fast-forward `main`.
 *
 * @param {string} root the pushing checkout
 * @param {string} url the remote's URL
 * @returns {boolean}
 */
export function isMasterUrl(root, url) {
  return isLocalUrl(url) && isMaster(localPath(root, url), {});
}

/**
 * The role of the checkout at `root`.
 *
 * @param {string} root
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {"master" | "work" | "plain"}
 */
export function checkoutRole(root, env = process.env) {
  if (isMaster(root, env)) return "master";
  return masterOf(root) === undefined ? "plain" : "work";
}

/**
 * Parses the ref lines git's pre-push hook reads on stdin
 * (`<local ref> <local sha> <remote ref> <remote sha>`).
 *
 * @param {string} text
 * @returns {{ localRef: string, localSha: string, remoteRef: string, remoteSha: string }[]}
 */
export function parsePushLines(text) {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .filter((parts) => parts.length >= 4)
    .map(([localRef, localSha, remoteRef, remoteSha]) => ({
      localRef,
      localSha,
      remoteRef,
      remoteSha,
    }));
}

/** The object id git reports for "no object" (a deletion, a new ref). */
const NO_OBJECT = /^0+$/;

/**
 * Whether the commit `old` is `sha` or an ancestor of it in the repository at
 * `root`: a push from `old` to `sha` is a fast-forward. False when `old` is
 * not in the repository (the master moved since the last fetch).
 *
 * @param {string} root
 * @param {string} old
 * @param {string} sha
 * @returns {boolean}
 */
export function isAncestor(root, old, sha) {
  try {
    execFileSync("git", ["merge-base", "--is-ancestor", old, sha], { cwd: root, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether the repository at `root` has the commit `sha`.
 *
 * @param {string} root
 * @param {string} sha
 * @returns {boolean}
 */
export function hasCommit(root, sha) {
  try {
    execFileSync("git", ["cat-file", "-e", `${sha}^{commit}`], { cwd: root, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/**
 * The revision arguments (`git log` / `git rev-list`) that select what a
 * ref line adds: commits on no remote-tracking branch OF THE REMOTE PUSHED
 * TO and not under the remote's old value. `undefined` for a deletion.
 *
 * Only that remote's branches count: the master also tracks the work
 * folders (`WIN1/*`), and a `main` fast-forwarded to a fetched branch would
 * otherwise reach the public remote with nothing checked. Without a remote
 * name (a push to a bare URL) only the old value is excluded.
 *
 * @param {{ localSha: string, remoteSha: string }} ref
 * @param {(sha: string) => boolean} known whether the repository has that commit
 * @param {string} [remote] the configured remote's name
 * @returns {string[] | undefined}
 */
export function pushedRange(ref, known, remote) {
  if (NO_OBJECT.test(ref.localSha)) return undefined;
  const range = [ref.localSha, "--not"];
  if (remote !== undefined) range.push(`--remotes=${remote}`);
  if (!NO_OBJECT.test(ref.remoteSha) && known(ref.remoteSha)) range.push(ref.remoteSha);
  return range;
}

/** When "rebase, never merge" took effect: 2026-10-31 00:00 UTC, in seconds. */
export const LINEAR_SINCE = Date.UTC(2026, 9, 31) / 1000;

/**
 * Whether a merge commit falls under the linear-history rule: committed on
 * or after {@link LINEAR_SINCE}. Older merges are history; they stay, and
 * a rewrite that gives them new ids may publish them again.
 *
 * @param {number} committedAt the committer date, in seconds
 * @returns {boolean}
 */
export function isNewMerge(committedAt) {
  return committedAt >= LINEAR_SINCE;
}

/** The option that names the remote a step checks a push to. */
export const REMOTE_OPTION = "--remote";

/**
 * The remote named by `--remote <name>` in a step's arguments.
 *
 * @param {string[]} argv
 * @returns {string | undefined}
 */
export function remoteArg(argv) {
  const at = argv.indexOf(REMOTE_OPTION);
  return at === -1 ? undefined : argv[at + 1];
}

/**
 * Whether `name` is a remote configured in the repository at `root` (git
 * passes a bare URL as the name when a push names no remote).
 *
 * @param {string} root
 * @param {string} name
 * @returns {boolean}
 */
export function isConfiguredRemote(root, name) {
  const remotes = execFileSync("git", ["remote"], { cwd: root, encoding: "utf8" });
  return remotes.split(/\r?\n/).includes(name);
}

/**
 * Whether the master may push this ref: `main` to `main`, or a release tag
 * to itself.
 *
 * @param {{ localRef: string, remoteRef: string }} ref
 * @returns {boolean}
 */
export function publishable(ref) {
  const branch = `refs/heads/${PUBLISH_BRANCH}`;
  if (ref.localRef === branch && ref.remoteRef === branch) return true;
  const tag = ref.localRef.replace(/^refs\/tags\//, "");
  return ref.localRef === ref.remoteRef && tag !== ref.localRef && RELEASE_TAG.test(tag);
}

/**
 * One check of a push: a script of this repository, run with node in the
 * pushing checkout. A step that reads the ref lines (`stdin`) is also told
 * the remote's name ({@link REMOTE_OPTION}) when it is a configured one.
 *
 * @typedef {{ id: string, title: string, args: string[], stdin?: boolean }} PushStep
 */

/** @type {PushStep} */
export const PRIVATE_PUSHED = {
  id: "private-push",
  title: "No private data in the pushed commits (messages, identities, added lines)",
  args: ["scripts/check-private.mjs", "--push"],
  stdin: true,
};

/** @type {PushStep} */
export const IDENTITY = {
  id: "identity",
  title: "Every pushed commit carries the public identity (scripts/lib/identity.mjs)",
  args: ["scripts/check-identity.mjs", "--push"],
  stdin: true,
};

/** @type {PushStep} */
export const MESSAGES = {
  id: "messages",
  title: "Every pushed commit message follows the rule (scripts/lib/commit-message.mjs)",
  args: ["scripts/check-commit-msg.mjs", "--push"],
  stdin: true,
};

/** @type {PushStep} */
export const LINEAR = {
  id: "linear",
  title: "No merge commits in the pushed history",
  args: ["scripts/check-linear.mjs"],
  stdin: true,
};

/** @type {PushStep} */
export const PRIVATE_TREE = {
  id: "private",
  title: "No private data in the tracked files",
  args: ["scripts/check-private.mjs"],
};

/** The guards every push runs on the commits it adds. */
const GUARDS = [PRIVATE_PUSHED, IDENTITY, MESSAGES, LINEAR];

/**
 * Why a push into the master is refused, or `undefined` when it only
 * fast-forwards `main` (or creates it).
 *
 * @param {{ localRef: string, localSha: string, remoteRef: string, remoteSha: string }[]} refs
 * @param {(old: string, sha: string) => boolean} fastForward whether `old` is an ancestor of `sha`
 * @returns {string | undefined}
 */
function intoMasterRefusal(refs, fastForward) {
  const branch = `refs/heads/${PUBLISH_BRANCH}`;
  const other = refs.filter((r) => r.remoteRef !== branch || NO_OBJECT.test(r.localSha));
  if (other.length > 0) {
    return (
      `the master takes only ${PUBLISH_BRANCH}, not ` +
      `${other.map((r) => `${r.localRef} -> ${r.remoteRef}`).join(", ")}.\n` +
      `Rebase the branch onto origin/${PUBLISH_BRANCH}, then: git push origin <branch>:${PUBLISH_BRANCH}`
    );
  }
  const moved = refs.filter(
    (r) => !NO_OBJECT.test(r.remoteSha) && !fastForward(r.remoteSha, r.localSha),
  );
  if (moved.length > 0) {
    return (
      `the master's ${PUBLISH_BRANCH} moves only by fast-forward, and it is not under ${moved[0].localRef}.\n` +
      `git fetch origin, rebase onto origin/${PUBLISH_BRANCH}, push again.`
    );
  }
  return undefined;
}

/**
 * What a push runs, or why it is refused.
 *
 * @param {{ role: "master" | "work" | "plain", url: string,
 *   refs: { localRef: string, localSha: string, remoteRef: string, remoteSha: string }[],
 *   master?: string, intoMaster?: boolean,
 *   fastForward?: (old: string, sha: string) => boolean }} push
 *   `master`: the master's path, named in a work folder's refusal
 *   `intoMaster`: the remote is a master ({@link isMasterUrl})
 *   `fastForward`: whether `old` is an ancestor of `sha` ({@link isAncestor})
 * @returns {{ steps: PushStep[] } | { refusal: string }}
 */
export function pushPlan({
  role,
  url,
  refs,
  master = "<master>",
  intoMaster = false,
  fastForward = () => false,
}) {
  if (intoMaster) {
    const refusal = intoMasterRefusal(refs, fastForward);
    return refusal === undefined ? { steps: GUARDS } : { refusal };
  }
  if (role === "plain") return { steps: [PRIVATE_PUSHED, LINEAR] };
  if (isLocalUrl(url)) return { steps: GUARDS };
  if (role === "work") {
    return {
      refusal:
        `a work folder pushes only to the master's ${PUBLISH_BRANCH} or a sibling work folder, not to ${url}.\n` +
        "Bring the branch onto the master's main, then publish from the master:\n" +
        `  ${publishCommand(master)}`,
    };
  }
  const other = refs.filter((ref) => !publishable(ref));
  if (other.length > 0) {
    return {
      refusal:
        `the master publishes only ${PUBLISH_BRANCH} and release tags, not ` +
        `${other.map((r) => `${r.localRef} -> ${r.remoteRef}`).join(", ")}.`,
    };
  }
  return { steps: [...GUARDS, PRIVATE_TREE] };
}
