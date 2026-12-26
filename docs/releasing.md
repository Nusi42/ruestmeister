# Building a release

```powershell
npm run release:win
```

Produces one Windows installer and drops it in `releases/`:

```
releases/ruestmeister_<version>_x64-setup.exe
```

`releases/` is gitignored — a built installer is ~67 MB and is not something
the repo carries. It is also the ledger the script checks: if the installer for
a version is already there, that version shipped and the build refuses to start.

NSIS only: it installs per-user, needs no elevation, and is what an update
replaces ("Updates"). An MSI would be a second artifact to build, sign and test
for nothing this app needs.

`npm run release:win-dev` is the fast loop — it keeps the `-dev` version, skips
the release gates, does not bump, and never writes to the tree. Add
`-SkipPlugin` (either script) to reuse what is already staged when iterating on
the app alone.

**A release builds from zero by default.** Before any gate runs, `release:win`
does `npm run clean` (`cargo clean` in this workspace **and** in the
SellfileCreator submodule's `wasm` workspace) and then `npm ci`, whose
`prepare` hook installs the submodule too. What ships is built from the commit,
never from whatever an incremental tree happened to be holding, and a stale
artifact is exactly the failure nobody finds until a user does.

```powershell
npm run release:win                  # clean, the default
npm run release:win -- -Bump minor   # same, for a feature release
npm run release:win -- -NoClean      # reuse the tree, guarantee given up
npm run release:win-dev              # not a release at all
```

`npm ci` installs what the lockfile pins rather than whatever a drifted
`node_modules` happened to hold — the same difference a stale artifact hides.
It costs a full rebuild of every crate, which is the price of a release rather
than something to opt into.

`-NoClean` is the deliberate exception: a re-run after a release failed late,
or an iteration where the cold rebuild costs more than it proves. Use it
knowing what it gives up — a `-NoClean` build is **not** known to come from the
commit alone, so it is not what you want for a version that reaches users.

SellfileCreator's own `release:win` is structurally identical: same default,
same two ways past it, same ordering, cleaning what that project builds (its
`wasm` workspace and `dist.app`).

## Versioning

The app version lives **once**, in `[workspace.package]` of the root
`Cargo.toml`. Every crate inherits it and the installer reads it from
`src-tauri/Cargo.toml` (`tauri.conf.json` deliberately has no `version` key;
`package.json` has none either). `npm run check:version` enforces that and
gates the build.

Two other files necessarily restate it, and `scripts/release/version.ps1` is
the one thing that writes all three together:

- `Cargo.lock` — records the inherited version for every workspace crate.
- `gamebridge/src/GameBridgePlugin.cs` — the `[BepInPlugin(…)]` attribute,
  because C# cannot read `Cargo.toml`. `check-version.mjs` holds it to exact
  equality with the Cargo version.

### The `-dev` cycle

Between releases the tree carries a prerelease version:

```
Cargo.toml: 0.1.0-dev
  npm run release:win  ->  builds v0.1.0, drops the installer
                       ->  tree becomes 0.1.1-dev
```

That is what makes a released version unique: the bump happens the moment the
release succeeds, so the number just shipped is gone from the tree before the
script exits.

The run always SHIPS the version already in the tree; `-Bump` only picks the
one developed against next. It defaults to `patch` — the ordinary case — and
everything below the bumped component resets to 0:

```
from 0.1.2:
  npm run release:win                   ->  tree becomes 0.1.3-dev   (default)
  npm run release:win -- -Bump minor    ->  tree becomes 0.2.0-dev
  npm run release:win -- -Bump major    ->  tree becomes 1.0.0-dev
```

So a feature release is a flag, not a hand edit. To ship a number the
sequence would not reach at all, set it once with `Set-AppVersion` (it writes
every file that carries the version, together) keeping the `-dev` suffix, then
run the script.

A failure anywhere restores all three files byte for byte — a broken release
never leaves a half-stamped tree. The bump deliberately happens *outside* that
undo: restoring after a successful build would hand back the version that
already shipped.

The suffix is left alone for `tauri dev`, `cargo build` and `release:win-dev`.
tauri-bundler accepts a semver prerelease on the NSIS path — it drops the
suffix from the numeric `VIProductVersion` field and keeps the full string in
`FileVersion` — so nothing needs to strip it.

### Release commits and tags

A release is marked by an annotated **`vX.Y.Z` tag**, and only by the tag —
commit subjects are prose, not a marker. Each release is two commits and a
tag, all written by `npm run release:win`; the tag is local, because a build
handed out by hand is a release too, and putting it on GitHub is the separate,
optional `npm run release:publish`:

1. `chore(release): X.Y.Z` — the version files at exactly `X.Y.Z`, plus any other
   tracked file the run changed (the tree was clean at the start, so
   `git add -u` stages only the run's own edits). Its tree is what the
   installer was built from, and it is the commit that is **tagged**.
2. `chore(release): start N-dev` — only the bump.

`release:win` refuses a version whose tag already exists, and hands over to
`release:publish` through `releases/ruestmeister_X.Y.Z.release.json` (gitignored,
next to the installer): the version, the installer's name and the release
commit. `npm run release:publish` (`-- -Version X.Y.Z` to pick one, default the
newest manifest; `-- -Yes` skips the prompt; `-- -NoGitHubRelease` only
pushes) checks everything first — the commit on `main`, the tag on that
commit (it tags it, should the tag be missing), a `## vX.Y.Z` entry in the release commit's
`userDocs/HISTORY.md`, `gh` logged in, the privacy scan of the installer and
the release text — shows the release text and asks for
`yes`. Then it runs `git push github main --follow-tags` and creates
the GitHub release on the pushed tag (`--verify-tag`) with that HISTORY entry
as text, the installer and `latest.json` attached. Each step accepts work already done, so a
re-run after a failure continues.

Release and publish run in the master, the only checkout that pushes to the
public remote (`docs/git-workflow.md`). Its pre-push hook lets only `main` and
`vX.Y.Z` tags through and runs the guards on what the push adds (the
private-data guard, also on every tracked file, the public identity, the
message rule, no merge commits); it runs no tests. A push from a work folder
to `github` is refused.

## Updates

An installed app asks for a newer version at its start and every 6 hours, and
offers it on Home and in the header (`src/updates.tsx`,
`src-tauri/src/updates.rs`, `tauri-plugin-updater`). It installs only when the
user says so, and only once nothing of the app's is running.

- **What it reads**: `latest.json` on the newest GitHub release, one anonymous
  GET (`plugins.updater.endpoints` in `tauri.conf.json`). `release:publish`
  writes it with `scripts/release/update-manifest.mjs`: the version, its
  HISTORY entry, the installer's address and its signature.
- **What it trusts**: an installer signed with the updater key, for the version
  `latest.json` names (`requireSignedVersion`), so an older installer cannot
  come back under a new number. The public half of the key is
  `plugins.updater.pubkey`. `release:win` signs with
  `~/.config/ruestmeister/updater.key`: it refuses to build without it, builds
  the app first and only then packs it with the key at hand, so no dependency's
  build script runs beside it. A password, where the key has one, comes from
  `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`. Both scripts check the signature.
- **The key is made once**: `npx tauri signer generate -w
  ~/.config/ruestmeister/updater.key`, then the text of `updater.key.pub` goes
  into `tauri.conf.json`. Keep the file and its password backed up: without
  them no installed app takes another update, and every user installs by hand
  once more. It is not Windows code signing.
- **A broken release** is deleted on GitHub: "latest" is then the one before
  it. An app that already took it gets the next version.
- **A `-dev` version never asks**, and neither does a build without a public
  key. To try an update out, point the app at a manifest of your own with
  `RUESTMEISTER_UPDATE_URL`; the signature is checked all the same.

## What the release script does

`scripts/release/release-win.ps1` in order:

1. **Preflight** — refuses a dirty working tree (a release must be reproducible
   from a commit), a version already tagged, and one already built into
   `releases/`.
2. Strips `-dev` and writes the version to all three files, then sets the
   build-path environment for the rest of the run ("No build-machine paths").
3. **Clean** (the default; `-DevBuild` and `-NoClean` skip it) — `npm run clean`
   over both Rust workspaces, then `npm ci`, which pulls the submodule's install.
   Before the gates, because the gates compile: cleaning after them would throw
   away what they just built.
4. **Gates** — the static guards, then the tests: lint (`npx eslint .`,
   without eslint's cache), clippy, the unit and script tests, the Rust tests
   and the Playwright suite. These are the one whole run before a release:
   no push runs a test (`docs/git-workflow.md`), and the branches came in
   after `check:quick` only. A 5-second `[Y/n]` (or `-SkipTests`) skips all
   the tests at once, and then they run nowhere. The static guards still run.
   A local pack may bring a check of its own (`scripts/pack-checks.mjs`).
5. Builds the C# plugin, the injection payloads, the embedded
   SellfileCreator and its decision library. It stages them and deletes
   anything unexpected it finds staged.
6. `npm run tauri build` with `src-tauri/tauri.release.conf.json`, which
   cuts `beforeBuildCommand` down to `build:app` (static guards, `tsc`,
   vite). The tests already ran in step 4, or you skipped them.
7. **Ship check** — greps the finished binaries for the text of the manifests' annotations,
   then the **privacy scan** of every file the installer packs and of the
   installer ("No build-machine paths").
8. Copies the installer to `releases/`.
9. Commits the release, bumps to the next `-dev`, re-checks the version
   guard, commits the bump and writes the manifest for `release:publish`.

## What the installed program is

```
ruestmeister.exe                       the app; the web UI is compiled in
README.txt                        what this is, first run
HISTORY.txt                       what changed per version
DISCLAIMER.txt                    not a Plarium product, no warranty
LICENSE.txt                       the source's license (AGPL-3.0-or-later)
LICENSE-RELEASE.txt               what of the release that license covers
THIRD_PARTY_NOTICES.txt           attributions, generated at release (npm run gen:notices)
resources\ruestmeister_GameBridge.dll  the in-game bridge plugin
resources\ruestmeister_Loader.dll      managed load-trigger shim
resources\ruestmeister_Payload.dll     native CLR-host payload injected into Raid
resources\bepinex.zip             BepInEx IL2CPP runtime (pinned)
resources\SellfileCreator.html    the embedded SellfileCreator
resources\sfc_engine.dll          its decision library
```

That list is spelled out file-by-file under `bundle.resources` in
`tauri.conf.json`, not globbed — a stray file in the staging folder cannot
reach a user, and adding a resource is a deliberate edit. The release script
also deletes anything unexpected it finds staged.

`SellfileCreator.html` ships whether or not `sfc.embed` is on: the setting
decides whether the page is OFFERED, not whether the file is installed, so
turning it on never sends anyone looking for a download.

The README, HISTORY and DISCLAIMER files are `userDocs/`, which has two
consumers — the installer puts them beside the exe as `.txt`, and the app
compiles README and HISTORY into its About screen. One text, both places.
The release holds more than the public source (the game's pictures), which
`LICENSE-RELEASE.txt` says. That works only while every dependency asks for its
notice and no more: `check:licences`, one of the static guards, holds a new one
to it.
The README is generated from the in-app help (`npm run gen:guide`).
Nothing in `userDocs/` may name a file, script or internal of this
repository: it is user-facing.
`THIRD_PARTY_NOTICES.txt` is generated, never committed
(`scripts/gen-third-party-notices.mjs` into `src-tauri/resources/`: npm
runtime deps, every crate linked on Windows, the bundled BepInEx runtime, and
the embedded SellfileCreator's npm packages and wasm/DLL crates) — the release
script generates it from the install it just made, and a dev tree carries an
empty stand-in;
the two LGPL texts it needs and nothing shipped carries live in
`vendor/licenses/`.

## What is deliberately not in it

The JSON manifests listed in `shared/embedded-manifests.json` — the
game-surface SSOT and the reference corpora — are embedded **stripped**: `_foo`
annotation keys are dropped by each toolchain, `__foo` data keys are kept (see
`docs/ssot.md`). That keeps the probe notes out of the exe, the plugin DLL and the
web bundle; the SSOT alone goes from 554 kB to 116 kB.

Two things enforce it: `npm run check:manifests` (in the build chain) catches a
manifest embedded without stripping, and the release script's *Ship check* greps
the finished binaries for annotation keys read out of the manifests themselves —
so deleting one annotation can't quietly make the check vacuous.

## No build-machine paths

Nothing a user can download may name the computer it was built on: not the
home folder or the Windows user name, not the checkout, the cargo registry
(`~/.cargo/registry/...`), the rustup toolchain (`~/.rustup/toolchains/...`),
the target, temp or cloud-sync folders, nor anything in the private-pattern
files, the shared `~/.config/common/private-patterns.txt` and this
repository's `~/.config/ruestmeister/private-patterns.txt` (`docs/git-workflow.md`,
"The private-data guard"). The public GitHub
account and the repository URL may appear. This is enforced by the release,
not by care: panic locations carry registry and toolchain paths, and
`env!("CARGO_MANIFEST_DIR")` and the C# PDB paths carry the checkout.

**At build time** `release:win` (and `release:win-dev`) runs
`scripts/build-paths.mjs` before its first build and sets what it prints, for
every compile of the run — gates, payload, SellfileCreator's wasm and decision
library, `tauri build`:

- `CARGO_ENCODED_RUSTFLAGS`: a `--remap-path-prefix=<folder>=<neutral>` for
  the home folder, the checkout, the target folder, `CARGO_HOME`,
  `RUSTUP_HOME`, `rustc --print sysroot`, temp and cloud-sync, inner folders
  last (rustc takes the last match), each drive letter in both cases. Flags
  already in `CARGO_ENCODED_RUSTFLAGS` or `RUSTFLAGS` are kept. A
  `rustflags` key in a `.cargo/config.toml` would be overridden by it; none
  of ours has one, keep it that way.
- `_CL_`: `/d1trimfile:<folder>\` per folder, for the C the cc crate compiles
  (zstd, sqlite, vswhom) — `__FILE__` becomes relative.
- `_LINK_`: `/PDBALTPATH:%_PDB%`, so the PE debug directory names the PDB by
  file name, not by its path in the target folder.

The values are computed on the build machine and never committed. The two
C# projects take `<PathMap>` (checkout to `/_/`) from the root
`Directory.Build.props`, which covers the
PDB path and any embedded source path. Shipped Rust code reads no
build-machine value: `CARGO_MANIFEST_DIR` is behind `cfg(debug_assertions)`
(the dev fallbacks of `src-tauri`, the bridge stamp's `source`, which a
release fills with its version); tests, build scripts and dev-only examples
may use it. The vite bundle has no source maps (vite's default).

**Before anything ships**, `scripts/check-shipped.mjs` (the privacy scanner)
reads every file byte for byte as UTF-8 and UTF-16LE and searches for this
machine's real values: the folders above, the user name (`USERNAME`, `USER`,
the home folder's last part, as a whole word) and the private patterns. It
unpacks zips, nested ones too, and base64 `data:` URIs (the embedded
SellfileCreator inlines its wasm that way). An NSIS installer's payload is
LZMA, unreadable to a search and random enough that a four-letter value turns
up by chance, so in an installer only the folders are searched — which is why
release:win scans each file the installer packs (the exe, every bundled
resource, the user docs) before trusting the installer. The exe embeds
compressed assets too: there a hit with fewer than 8 readable bytes around it
and compressed data on both sides (512 bytes each, at 7 bits per byte or more)
is chance and does not count. A finding names the
file, the byte offset and the kind (`registry`, `toolchain`, `sysroot`,
`checkout`, `target`, `home`, `temp`, `cloud-sync`, `user-name`,
`private-pattern <file>:<line>`), never the value.

SellfileCreator's two files (`SellfileCreator.html`, `sfc_engine.dll`) are
searched for the folders and the user name only. Its own release checks its
content against its own pattern lists, on its terms; our patterns would judge
the public text of a project this repository does not write.

- release:win runs it after `tauri build`, beside the ship check; a finding
  stops the release before the installer is dropped in `releases/`.
- release:publish runs it on the installer and the release text before it
  asks; a finding publishes nothing.
- `npm run check:shipped -- <file or folder>...` scans anything by hand, for
  instance a downloaded release asset.

Tests: `scripts/test/build-paths.test.mjs`, `scripts/test/ship-scan.test.mjs`.

## Release notes

```powershell
npm run release-notes:catchup
```

Drives Claude over the commits since the last release tag and writes the
entry into `userDocs/HISTORY.md` — which the app shows under **What's new**. Small
releases run single-pass; large ones fan out to workers and a reducer. The
prompts are `docs/CREATE-RELEASE-NOTES.md` and its `-WORKER` twin; maintainer
follow-ups land in `PRE-RELEASE-CHECKLIST.md`. A last pass
(`docs/RELEASE-NOTES-QUOTE.md`) ends each language block with one movie quote
that fits the release, as a thank-you to whoever read that far; `-NoQuote` or
`RELEASE_NOTES_QUOTE=0` skips it, and a failed pass only warns.

It finds releases by their `vX.Y.Z` tags (`release:win` writes them), and a
clone without tags must `git fetch --tags`
first (with none reachable but a non-empty HISTORY.md it stops rather than
treat the whole history as one release).

## Where the build output goes

Cargo's default `<root>\target`, unless `CARGO_TARGET_DIR` or a `target-dir` in
an (untracked) `.cargo/config.toml` redirects it — the script resolves all
three. `target/` is gitignored; in a cloud-synced checkout exclude it
from the sync.

## What a target machine needs

- **Nothing to build with.** No Rust, Node, or .NET SDK: the installer
  carries the compiled binary, the web UI, and the plugin.
- **WebView2**, which ships with Windows 11.
- The game itself, installed through its own launcher.

## Automatic bridge setup

The installer bundles BepInEx (pinned build) alongside the plugin, and the app
installs both **on its own at startup** — there is no button, and the user is
never asked to set the bridge up. `bridge_check` compares what is deployed
against what the build carries and, when ours is newer, extracts the loader if
absent (never over an existing install — that would clobber config and cached
interop) and deploys the plugin. First launch after an install is slow while
the loader generates interop assemblies.

The comparison is made from **files alone** — a stamp file
(`ruestmeister-bridge.json`) next to the deployed plugin, so it needs neither a
running game nor a bridge round trip, and costs one small read on the common
"already current" path. The stamp is believed only while the installed plugin
keeps the length and write time it records; a plugin a dev script copied in is
hashed instead. On a machine running several clones of this repo they
all share one bundle, so a bundle a SIBLING deployed more recently is reported
and left alone rather than overwritten; see `autopilot::bridge_stamp`.

## Not yet automated

Code signing — without it Windows SmartScreen warns on first run.
