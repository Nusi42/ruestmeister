# Contributing to Rüstmeister

Thank you for helping. Before your first contribution can be merged, please
read and accept the contributor license agreement below.

## How to contribute

- Open an issue first for anything larger than a small fix, so the approach
  can be agreed on.
- Follow [`CLAUDE.md`](CLAUDE.md), the working rules every change obeys:
  every game string in `shared/game-surface.json`, every word a user reads
  in the catalogs and worded by [`docs/wording.md`](docs/wording.md), a
  feature lands with its docs and its agent tool.
- **No account data, ever.** Nothing you submit may name a real account or
  carry its data: no player names, account, roster or piece ids, no one
  account's counts — in code, tests, fixtures, docs or commit messages. A
  test uses made-up ids; what a probe found is written as the game's
  behaviour. No check does that for you in a clone of your own; the
  history is public and a leak there is permanent.
- Building, the commands and the layout: [`docs/TECHNICAL.md`](docs/TECHNICAL.md);
  the tests: [`docs/testing.md`](docs/testing.md).
- Once, and after a Playwright update: `npx playwright install chromium`, the
  browser the page tests run in.
- `npm ci` turns the git hooks on. Commit messages are Conventional Commits
  with a subject of at most 72 characters (the commit-msg hook checks them);
  the pre-push hook refuses merge commits.
  Run `npm run check:full` — build, lint, the Rust tests and the Playwright
  suite — before you open a pull request. Never skip a hook; fix what it
  found.
- History stays linear: a pull request is squash-merged, so its title follows the
  commit message rule ([`docs/git-workflow.md`](docs/git-workflow.md)); bring
  `main` into your branch by rebasing. Keep each commit one
  change that builds on its own.
- Anything that acts in a live game account (selling, upgrading, equipping,
  battles) is tested against the mocked backend, not against your account.
  If a change needs a live probe, say so in the issue first, and read the
  safety rules in `docs/reference/data/battle-engine.md` before you run one.

## Why there is an agreement

Rüstmeister is licensed under the GNU Affero General Public License v3.0 or
later ([`LICENSE`](LICENSE)). The maintainer also offers Rüstmeister under other
terms and needs the right to include every contribution in both. The
agreement keeps your copyright with you and grants that right; it does not
take away anything you may do with your own contribution.

The submodules SellfileCreator and plaCast are projects of their own, each with
its own license and contribution terms; contribute to them in their
repositories.

## Contributor license agreement

By submitting a contribution (a pull request, a patch or any other material
sent for inclusion in Rüstmeister), you agree to the following terms for that
contribution and every later one.

1. **Definitions.** "You" are the person or the legal entity submitting a
   contribution. "Contribution" is any original work of authorship,
   including changes and additions to existing work, that you submit for
   inclusion in Rüstmeister. "Maintainer" is the person who holds the copyright
   in Rüstmeister and publishes it, and anyone to whom the maintainer transfers
   the project.

2. **Copyright license.** You grant the maintainer a perpetual, worldwide,
   non-exclusive, no-charge, royalty-free, irrevocable license to use,
   reproduce, prepare derivative works of, publicly display, publicly
   perform, sublicense and distribute your contributions and such derivative
   works, under any terms the maintainer chooses: open-source licenses
   (including, but not limited to, the GNU Affero General Public License) as
   well as proprietary or commercial licenses.

3. **Patent license.** You grant the maintainer and everyone who receives
   Rüstmeister from the maintainer a perpetual, worldwide, non-exclusive,
   no-charge, royalty-free, irrevocable patent license to make, have made,
   use, offer to sell, sell, import and otherwise transfer your
   contributions, where such a license is needed for patent claims you can
   license that are necessarily infringed by your contribution alone or by
   its combination with Rüstmeister.

4. **Your rights stay yours.** You keep the copyright in your contributions
   and may use them in any other way you like. The maintainer is not
   obliged to use or publish a contribution.

5. **What you confirm.** Each contribution is your original work, or you
   have the right to submit it under these terms (for example, your employer
   has agreed, or it is code under a license that allows it, which you name
   in the submission). To your knowledge it does not infringe the rights of
   others. If you submit material of third parties, you say so and name its
   license.

6. **No warranty.** Unless required by law, you provide your contributions
   "as is", without warranties or conditions of any kind.

7. **Agreement.** You accept these terms by submitting a contribution and by
   confirming it in the pull request (a comment such as "I have read the
   contributor license agreement in CONTRIBUTING.md and accept it", or the
   signature requested by the repository's CLA tool, if one is set up).
