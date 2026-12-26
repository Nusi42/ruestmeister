// The one identity every commit of the maintainer's checkouts carries
// (docs/git-workflow.md): GitHub's no-reply address, so no personal address
// or machine account name reaches the history. The master and its work folders
// set it as `user.name` / `user.email` in their local git config; the
// commit-msg hook refuses a commit under any other author or committer, and
// the pre-push hook refuses a pushed commit that carries one
// (scripts/check-identity.mjs). A plain clone (a contributor's) is not held
// to it.
//
// Tests in scripts/test/identity.test.mjs and scripts/test/hooks.test.mjs.

/**
 * GitHub's no-reply address of the maintainer's account. The login is spelled
 * only here, inside the address: the private-data guard refuses it anywhere
 * but there and in a github.com URL.
 */
const NO_REPLY = "167581605+Nusi42@users.noreply.github.com";

/** The public commit identity: the GitHub login and its no-reply address. */
export const COMMIT_IDENTITY = Object.freeze({
  name: NO_REPLY.slice(NO_REPLY.indexOf("+") + 1, NO_REPLY.indexOf("@")),
  email: NO_REPLY,
});

/**
 * `Name <email>` of an identity.
 *
 * @param {{ name: string, email: string }} who
 * @returns {string}
 */
export function formatIdentity(who) {
  return `${who.name} <${who.email}>`;
}

/**
 * The name and e-mail of an ident line as `git var GIT_AUTHOR_IDENT` prints
 * it (`Name <email> 1730000000 +0100`), or `undefined` when it is not one.
 *
 * @param {string} line
 * @returns {{ name: string, email: string } | undefined}
 */
export function parseIdent(line) {
  const match = /^(.*?) <([^>]*)>(?: \d+ [+-]\d{4})?$/.exec(line.trim());
  return match === null ? undefined : { name: match[1], email: match[2] };
}

/**
 * Whether `who` is the public identity.
 *
 * @param {{ name: string, email: string } | undefined} who
 * @returns {boolean}
 */
export function isPublicIdentity(who) {
  return (
    who !== undefined && who.name === COMMIT_IDENTITY.name && who.email === COMMIT_IDENTITY.email
  );
}

/**
 * The roles held to the public identity: the maintainer's checkouts.
 *
 * @param {"master" | "work" | "plain"} role
 * @returns {boolean}
 */
export function holdsIdentity(role) {
  return role !== "plain";
}
