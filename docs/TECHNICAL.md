# Rüstmeister — technical documentation

Personal Raid: Shadow Legends companion — a Rust + Tauri desktop app driving
the game through an injected C# bridge (BepInEx plugin served over HTTP on
localhost). Reads battle state, records fights turn-by-turn, replays them
in-app or as rendered videos, estimates damage from the game's own skill
formulas, runs the gear optimizer, and executes battle plans (manual casts)
behind explicit user action. No screen automation, ever.

This is the way into `docs/`; [`CLAUDE.md`](../CLAUDE.md) lists every file there. The working rules live in
[`CLAUDE.md`](../CLAUDE.md), in full in [`ui-rules.md`](ui-rules.md),
[`ssot.md`](ssot.md) and [`stored-data.md`](stored-data.md); machine hazards and the
reasons behind odd-looking decisions live in [`MEMORY.md`](../MEMORY.md).
User-facing text lives in [`userDocs/`](../userDocs/) and ships with the app;
how every word a user reads is chosen is [`wording.md`](wording.md), the one
wording rule file, which `npm run check:wording` enforces.

## Start here

| Doc | What it is for |
| --- | --- |
| [`BACKLOG.md`](BACKLOG.md) | **The** open-task list. One home; a landed task is deleted, not archived. |
| [`releasing.md`](releasing.md) | `npm run release:win`: the version cycle, the gates, what the installer contains, release notes. |
| [`testing.md`](testing.md) | Lint and the Playwright suite against the mocked backend — how the whole UI is tested without the game. |
| [`wording.md`](wording.md) | Every word a user reads: the reader, the glossary, the banned words, the limits. `check:wording` parses it. |

## Building and running

Prerequisites: Rust (stable, MSVC, installed with rustup), a .NET 6+ SDK, Node
22.13+ or 24+. `npm ci` also installs the Sellfile Creator: its WebAssembly
tools and test browsers, about 1.3 GB.

```powershell
git clone --recurse-submodules <repo> ruestmeister
cd ruestmeister
npm install
npm run tauri dev
```

- `--recurse-submodules` pulls `SellfileCreator` from its public GitHub
  repository. Forgot it? Repair with `git submodule update --init --recursive`.
  A clone that works ON SellfileCreator points the submodule at the local SFC
  repository instead, once, in its own `.git/config` (never in
  `.gitmodules`): `git config submodule.vendor/sellfilecreator.url
  <path-to-SellfileCreator.master>`, then `git -c protocol.file.allow=always
  submodule update` — git refuses `file://` submodule clones by default.
  Either way, SFC is pushed before Rüstmeister: the commit Rüstmeister pins must exist
  on GitHub for anyone else's clone.
  SFC's game art is not in the submodule — see
  [`sfc-integration.md`](sfc-integration.md) for its asset pack.
  `plaCast` comes the same way and is worked on the same way
  (`submodule.plaCast.url`).
- **The game's pictures are not in the repository.** A build takes them from
  the local pack (`virtual:local-pack`, `scripts/lib/local-pack.mjs`): the
  folder `RUESTMEISTER_LOCAL_PACK` names (empty: build without), else the one
  in `~/.config/ruestmeister/local-pack-dir.txt`, else `local-pack/` in the
  checkout. `npm run art:sync` fills it from the installed game's files
  ([`reference/data/asset-icons.md`](reference/data/asset-icons.md), "Offline
  extraction"). `src/shippedArt.ts` is the one reader; `check:art` refuses a
  tracked picture that is not our own.
- **What a build does not ship, the app cuts out of the installed game**
  (`src-tauri/src/pictures.rs`, `gameart::sprites`): `art:sync` writes which
  bundle holds which picture (`docs/reference/data/picture-files.json`), the
  page asks for one by a `gameart` address, and the first ask keeps the whole
  bundle's pictures under `%LOCALAPPDATA%\ruestmeister\pictures`. Only a
  picture neither has is asked of the running game.
- **The game's libraries are not in the repository.** The C# projects compile
  against `gamebridge/refs/`. Its Il2Cpp*/UnityEngine* wrappers are made from
  the installed game, so everybody has their own: install a released
  Rüstmeister, click **Start game** once, and the next build copies them
  (`scripts/refs-sync.mjs`; `npm run refs:sync` after a game update that
  changed Unity). Until then `npm run tauri dev` runs without the game
  connection, and no installer can be built. The BepInEx half comes out of the vendored `vendor/bepinex.zip`
  (`scripts/bepinex.ps1`).
- **A dev start touches your PC.** `npm run tauri dev` closes Raid and Plarium
  Play when a source of the game connection is newer than its last build. The
  dev app shares its data and its single-instance lock with an installed
  Rüstmeister: close that one first, and back your data up (Settings › Backup).
- Everything else self-stages, with no network once NuGet has the .NET 6
  reference pack: `dev-bridge.ps1` (tauri's
  beforeDevCommand) builds the bridge and stages `src-tauri/resources/*` from
  build outputs and the vendored zip. `vendor/` carries both the BepInEx binary
  build (`bepinex.zip`) and the BepInEx sources of exactly that build
  (`bepinex-source.zip`). The libraries inside it that are other projects' are
  named in `scripts/gen-third-party-notices.mjs`. To bump the pin, run
  `scripts/update-bepinex.ps1` (the one place upstream servers are contacted —
  fetches the latest bleeding-edge build, or `-Build N`, plus its matching
  source commit from GitHub), retest the bridge, and commit the new zips.

Day to day:

| Command | Does |
| --- | --- |
| `npm run build` | The build gate: eslint, clippy, unit and tooling tests, the static guards, `tsc`, vite (`testing.md`). |
| `npm run test:e2e` | Playwright against the mocked Tauri backend. |
| `cargo check -p ruestmeister` · `cargo test -p combat --lib` | The app and the skill-formula engine. In a fresh clone run `node scripts/rust-ready.mjs` first: it puts stand-ins where the bundled files go. |
| `npm run art:sync` | Take the game's pictures out of the installed game into the local pack. |
| `npm run bridge:inject` | Rebuild the plugin and cold-start a stock Raid with it injected — the default inject flow. |
| `pwsh scripts/game-screenshot.ps1` | See what the game is actually showing. Screenshot before theorising. |
| `npm run release:win-dev` | Build an installer into `releases/`. The real release is the maintainer's (`releasing.md`): it needs the update key. |

## Layout

- `src/` — React frontend. Pages under `src/pages/`; one card renderer
  (`champCard.tsx`) for board and video; design primitives in
  `components.tsx`, tokens in `theme.ts`.
- `src-tauri/` — the Tauri app: commands, recorder, runner, damage estimates,
  icon index, profile backup/sync.
- `crates/` — `gamelink` (bridge client + SSOT reader), `autopilot`
  (battle/arena/daily drivers), `combat` (skill-formula engine), `optimizer`,
  `sfclink` (SellfileCreator
  WebSocket host), `appconfig`, and the injection pair `injector` /
  `clrhost-payload` (`probe-payload` is the dev probe).
- `gamebridge/` — the C# BepInEx bridge plugin: a generic reflection walker
  that takes game paths as values, never as literals.
- `clrhost-loader/` — the managed load-trigger shim for the no-doorstop
  injection route.
- `shared/` — the SSOTs: `game-surface.json` (every game constant),
  `app-events.json` / `app-consts.json` (cross-language constants, codegen'd),
  `embedded-manifests.json` (every JSON compiled into a shipped artifact).
- `scripts/` — guards, codegen, dumps, probes; `scripts/release/` the release
  pipeline.
- `userDocs/` — README, HISTORY, DISCLAIMER: what ships
  beside the exe and renders in the app's About screen. The README is
  generated from `docs/user-guide.md` and the page manuals (`npm run gen:guide`).
- `vendor/` — the pinned BepInEx build and source, and license texts nothing
  shipped carries.
- `SellfileCreator/` — submodule; see below.
- `plaCast/` — submodule, MIT: `crates/gameart` reads champion models and
  scenes off the game's files, `viewer/` draws them and exports a pose. Its
  own app and checks; Rüstmeister compiles both parts from it
  ([`champion-models.md`](champion-models.md)).

## Design and integration

| Doc | What it is for |
| --- | --- |
| [`gear-optimizer-spec.md`](gear-optimizer-spec.md) | How the gear optimizer is shaped — everything that influences a build's quality, and where the page sets it. |
| [`sfc-integration.md`](sfc-integration.md) | How SellfileCreator is vendored as a submodule, its rule engine shared, and its HTML embedded. |
| [`gear-actions.md`](gear-actions.md) | What the app DOES to a piece — selling vs upgrading, the tag vetoes, and the two guards. |

## The game

| Doc | What it is for |
| --- | --- |
| [`reference/README.md`](reference/README.md) | Index of the reverse-engineering notes: how the game works and how to reach things in it. |
| [`reference/game-surface.md`](reference/game-surface.md) | IL2CPP navigation recipes — per-feature targets, MVVM context paths. |
| [`reference/game-ids.md`](reference/game-ids.md) | ID tables (slots/stats/effects/masteries/regions), fixed-point decode, gotchas. |
| [`reference/game-update.md`](reference/game-update.md) | Game-update runbook: what to run after a patch, in order. |
| [`game-updates.md`](game-updates.md) | Why that runbook exists — which drift is loud, which is silent. |
| [`reference/data/`](reference/data/) | The observed corpora (skill formulas, sets, stage tuning, …) the app embeds **stripped** of annotations, and the battle-engine notes. Read `battle-engine.md` "Safety rules" before probing a live game. |

## Release tooling

| Doc | What it is for |
| --- | --- |
| [`CREATE-RELEASE-NOTES.md`](CREATE-RELEASE-NOTES.md) | The prompt `npm run release-notes:catchup` drives Claude with (single-pass / reducer). |
| [`CREATE-RELEASE-NOTES-WORKER.md`](CREATE-RELEASE-NOTES-WORKER.md) | The map-worker half for large release windows. |
| [`RELEASE-NOTES-QUOTE.md`](RELEASE-NOTES-QUOTE.md) | The closing step: one movie quote per language that fits the release (`-NoQuote` skips it). |

`userDocs/HISTORY.md` is the output: a shipped, user-facing changelog. It is
the one deliberate exception to "no what-we-already-did lists in docs" — that
rule is about internal notes duplicating git history, and this file is read by
people who install the app.
