# Git workflow: checkouts, pushes, linear history

How changes travel from a working checkout to the public repository, and the
decisions behind it.

## Checkouts and roles

A maintainer may keep several checkouts of this repository:

- **The master** (`<master>`), on `main`. It receives branches, moves `main`
  by fast-forward only, builds releases from a clean tree
  (`docs/releasing.md`) and is the only checkout that publishes. It is marked
  by explicit configuration, never by its path: `RUESTMEISTER_CHECKOUT_ROLE=master`
  in its gitignored `.env.local`. `npm run guard-master` (in the master) writes
  that line and sets it up (below).
- **Work folders** (`<work root>/<name>`, each on its own branch): every change
  is made, built and tested in one. A work folder's `origin` is the master's
  local path; that is how the tooling knows it is one. Usually the master
  fetches a work folder's branch; a work folder may also push straight into
  the master's `main` (fast-forward only), and work folders push any branch
  to each other.
- **A plain clone** (no master, e.g. a contributor's): builds, tests and
  commits as usual; its pushes run the private-data guard and no merge
  commits.

`node scripts/checkout-role.mjs role` prints the role of the current checkout.

### Setting a checkout up

`npm run setup-checkout` (`node scripts/checkout-role.mjs setup`; `npm ci`
runs it too) sets the checkout up for its role and prints every setting it
changed; a second run changes nothing. Mark the master first
(`npm run guard-master` in it, which then sets it up): a work folder is one
only once its `origin` is marked.

| Checkout | What `setup` sets in its local git config |
|---|---|
| Any | `core.hooksPath=.githooks`, `blame.ignoreRevsFile=.git-blame-ignore-revs` |
| The master and a work folder | `user.name` / `user.email`: the public identity (below) |
| The master | `receive.denyCurrentBranch=updateInstead` |
| A work folder | no `remote.origin.pushurl`, so `origin` pushes to the master |

git refuses a push into the branch a non-bare repository has checked out.
`receive.denyCurrentBranch=updateInstead` lets it through and updates the
master's files with it, and refuses while the master's tracked files or
index differ from its `HEAD`: commit or stash in the master first.

### Remotes

Plain git config, set once per checkout. In each work folder `origin` is the
master's path (fetch and push), plus one remote per sibling work folder,
named by its branch (`git remote add <SIBLING> <work root>/<sibling>`). In
the master, one remote per work folder (`git remote add <NAME> <work
root>/<name>`), plus `github`. A work folder pushes a branch to a sibling
(`git push <SIBLING> <branch>`) or its branch onto the master's main (`git
push origin <branch>:main`); git refuses a push into the branch a sibling
has checked out.

## The hooks

The hooks are tracked in `.githooks/` and turned on by `npm ci` /
`npm install` (`prepare` runs `node scripts/checkout-role.mjs setup`, which
sets `core.hooksPath`). `npm run setup-checkout` does the same alone.

The same command sets `blame.ignoreRevsFile` to `.git-blame-ignore-revs`, so
`git blame` looks past the commits listed there; GitHub's blame view reads
the file on its own. List a commit that only sweeps comments or formatting
across many files, so each line keeps the commit that wrote it. A rebase
changes a hash: the master adds the line once the sweep is on `main`, in a
commit of its own.

The pre-push hook (`scripts/pre-push.mjs`) asks one function,
`pushPlan({ role, url, refs })` in `scripts/lib/push-plan.mjs`, what a push
runs. A remote is **local** when its URL is a path (`C:\…`, `/…`, `../x`,
`\\host\share`, `file://…`) and a **network** remote otherwise.

**No push runs a test.** The master mostly fetches, and a fetch runs no
hook, so a test on push would guard only the rare push. Before a branch
moves on (merged into `main`, pushed to a sibling or into the master), a
person or an agent runs `npm run check:quick` in its work folder: the gates
and the Playwright specs the branch can affect (`docs/testing.md`, "What
check:quick plays"); `npm run check:full` for a change to something shared.
`npm run release:win` runs the whole suite in its gates, the one whole run
before a release (`docs/releasing.md`).

Every push from a maintainer's checkout runs the same four guards on the
commits it adds (a plain clone's: the table below): the
private-data guard, the public identity, the message rule, no merge commits.

| Pushing checkout | Remote | What may go | What runs |
|---|---|---|---|
| Any | the master (a local path to a checkout marked as the master) | only `main`, by fast-forward (or created); any other ref, a deletion and a forced update are refused | the four guards |
| Work folder | local (a sibling work folder) | any branch | the four guards |
| Work folder | network | refused; the message names the master's publish command | |
| Master | local (a work folder) | any branch | the four guards |
| Master | network | only `main` and release tags `v<semver>` | the four guards and the private-data guard on every tracked file |
| Plain clone | any | anything | the private-data guard on the pushed commits, no merge commits |

A push into the master's `main` is a fast-forward when the master's `main`
is an ancestor of the pushed commit in the pushing checkout; one the work
folder has not fetched yet is not, so `git fetch origin`, rebase onto
`origin/main` and push again.

The pushed commits are those on none of the PUSHED-TO remote's tracking
branches and not under its old value. Only that remote's branches count: the
master also tracks the work folders (`WIN1/*`), and every commit of a `main`
fast-forwarded to a fetched branch sits on one of those. The hook runs its
decision on load, never behind an "is main module" test, so it cannot
silently pass. Never push with `--no-verify`: fix the finding.

### The private-data guard

`scripts/check-private.mjs` reads regular expressions (one per line,
case-blind, `#` for comments) from two files outside every repository, read
together:

- `~/.config/common/private-patterns.txt` — shared by all the owner's
  repositories;
- `~/.config/ruestmeister/private-patterns.txt` — this repository's own. A pattern
  the common file already has does not belong here; a repository's own
  pattern never moves into the common file.

`RUESTMEISTER_PRIVATE_PATTERNS` replaces both with its own list of files,
separated like `PATH`. A missing file is skipped. The master and its work
folders must have at least one: without any the guard fails there rather
than pass with nothing checked. A plain clone (a contributor's machine)
passes without one. No pattern may match the name of another of the owner's
public projects — it would break that repository's guard. Findings name the
pattern's file and line (`common/private-patterns.txt:3`), never the value. `npm run check:private` checks the tracked files; `--push` checks
the messages, identities and added lines of the commits a push adds. The
release privacy scanner (`npm run check:shipped`, `docs/releasing.md`) reads
the same files and holds every shipped file to it.

### The commit identity

Every commit of the master and its work folders carries one identity,
`Nusi42 <167581605+Nusi42@users.noreply.github.com>` (`COMMIT_IDENTITY` in
`scripts/lib/identity.mjs`), as author and as committer: GitHub's no-reply
address, so no personal address and no machine account name reaches the
history. Each of those checkouts sets it in its local git config (`npm run
setup-checkout` does):

```sh
git config user.name "<login>"   # the GitHub login, as the address spells it
git config user.email "167581605+Nusi42@users.noreply.github.com"
```

The commit-msg hook (`.githooks/commit-msg`, `scripts/check-identity.mjs
--commit`) refuses a commit under any other author or committer, and the
pre-push hook refuses a pushed commit that carries one. A plain clone is not
held to it: a contributor commits under their own name. Findings never print
the identity they refused.

### Commit messages

Conventional Commits in plain English: `<type>(<scope>): <summary>`, a type
of feat, fix, perf, refactor, test, docs, build, ci, chore, style or revert,
an optional lower-case scope (the area: `battle`, `optimizer`, `bridge`,
`release`, …), an imperative summary, the whole subject at most 72
characters and without a closing period. A blank line, then a body wrapped
at 72 that says what changed and why. Releases are `chore(release): 0.3.26`.
An agent's commits end with its `Co-Authored-By` line; never a
Claude-Session line or a claude.ai link.

The commit-msg hook (`scripts/check-commit-msg.mjs`, rule in
`scripts/lib/commit-message.mjs`) checks it in every checkout, and the
pre-push hook checks the messages of the commits every push adds.

### The Claude Code post-edit hook

`.claude/settings.json` runs `scripts/post-edit.mjs` from the session's
folder (`$CLAUDE_PROJECT_DIR`), which is often the master and lags behind the
work folders. So that file stays a small, stable loader: it finds the checkout
that holds the edited file and runs that checkout's own
`scripts/lib/after-edit.mjs`, which strips the front-matter keys Claude Code
writes into a note (originSessionId, `modified`, `node_type`) and then runs the
per-edit checks (`ssot-hook`, `format-hook`, `notes-hook`, `wording-hook`).
`npm run check:notes` refuses an originSessionId line in a note.

The same hook runs after every `Bash` and `PowerShell` call, because a shell
edit passes none of the checks above, and on Windows it often writes CRLF
(Python's text mode, PowerShell's `Set-Content`). Git stores LF anyway, so a
diff shows nothing, but Prettier reads the working tree and the format gate
fails. So after a shell call `afterShell` rewrites every changed file that
`.gitattributes` stores as LF and that holds CRLF, then formats those files.

A clone checked out before `.gitattributes` existed may still hold CRLF
files that nobody has touched since. `git ls-files --eol | grep w/crlf`
lists them. Where the content matches the index, delete those files and run
`git checkout --` on them.

## Rebase, never merge

Branches are combined by rebasing onto the target and fast-forwarding, never
with a merge commit, so `main` is a straight line, which is also what a
ruleset requiring linear history on the public `main` expects. To bring a work folder's branch onto
`main`:

```sh
# in the work folder: the gates and the specs the branch can affect
npm run check:quick
# in the master: fetch the branch, rebase a copy onto main, then fast-forward
git fetch <NAME>
git switch -C integrate <NAME>/<branch>
git rebase main
git switch main
git merge --ff-only integrate
git branch -D integrate
# publish: the pre-push hook runs the guards (no tests)
npm run check:public                  # the whole suite as a plain clone runs it
git push github main
```

Pull requests on GitHub are squash-merged (the only merge button GitHub
offers here): the pull request's title becomes the commit message, so it
is written by the rule above. The owner does not go through a pull request:
the master pushes the rebased `main` directly, every commit kept, which a
ruleset on the public `main` allows by making the owner its only bypass
(see "GitHub settings"). A squash-merged commit keeps its
contributor's identity; the master takes it with `git pull --ff-only github
main` before it integrates anything else.

When `main` has not moved since the branch started, `git merge --ff-only
<NAME>/<branch>` in the master is enough. A work folder catches up with
`git fetch origin && git rebase origin/main`, and may then push the branch
onto the master's `main` itself: `git push origin <branch>:main`.

`scripts/check-linear.mjs` (in the pre-push hook, on every push) refuses a merge commit among the commits a push adds: those on no
remote-tracking branch and not under the remote's old value.

## GitHub settings

GitHub's free plan offers these only for public repositories, so they are
set once, each read back afterwards:

1. Private vulnerability reporting on (`SECURITY.md` points to it):
   `gh api -X PUT 'repos/{owner}/{repo}/private-vulnerability-reporting'`
2. Secret scanning and push protection on:
   `gh api -X PATCH 'repos/{owner}/{repo}' -F
   "security_and_analysis[secret_scanning][status]=enabled" -F
   "security_and_analysis[secret_scanning_push_protection][status]=enabled"`
3. A ruleset on `main`: block deletion and force pushes, require linear
   history, the repository admin (the owner) as the only bypass actor, so
   the master's direct push of the rebased `main` still lands.

Also set: Dependabot alerts on, Actions off (there are no
workflows; verification is local), squash-only merging for pull requests.

## Decisions

- **Only the master publishes.** One checkout pushes to the public remote, and
  it pushes only `main` and release tags. Why: a branch pushed from a work
  folder by mistake cannot reach the public repository. The master builds
  releases here (unlike a git-only master) because a release is built from
  a clean tree of exactly the published commit.
- **The role is configuration, not a path.** A path test (a folder name, a
  synced drive) would lock out anyone who clones into a similar place.
- **One public commit identity.** The repository is public; an author line is published with every commit and cannot be taken
  back without rewriting the history. GitHub's no-reply address links the
  commits to the account without exposing an address.
- **A missing pattern file fails the maintainer's checkouts.** A guard that
  passes with nothing to check looks the same as one that checked and found
  nothing.
  The list stays outside the repository, so the values it names are never
  copied in.
- **Into the master only `main`, by fast-forward.** The master usually
  fetches; when a work folder pushes instead, it can only move `main`
  forward, never add a branch or rewrite what the master has.
- **No push runs a test; no hosted CI.** The master mostly fetches, and a
  fetch runs no hook, so a test in the pre-push hook guarded only the rare
  push and slowed it. Verification is local and explicit: `npm run
  check:quick` before a branch moves on, `npm run check:full` to force
  everything, and the whole suite in `npm run release:win` before a
  release. The guards stay on every push: they are fast, and what they
  catch (private data, a foreign identity, a merge) cannot be taken back
  once published.
- **Rebase, never merge.** A straight `main` reads as a list of changes and
  bisects cleanly.
