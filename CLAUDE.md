# Rüstmeister — working rules

## One home per fact (details: `docs/ssot.md`)

- **Game strings** (model paths, type and field names, `l10n:` keys, asset
  bundles) live only in `shared/game-surface.json`; Rust, TypeScript and C#
  read it. About to write one in code? Add it there instead. The same file
  takes notes under `_key` (stripped, never shipped); `__key` is data.
- **Values Rust and TypeScript share** are generated: events from
  `shared/app-events.json`, constants from `shared/app-consts.json`
  (`npm run gen:events`), backend messages from `shared/app-messages.json`
  (`npm run gen:messages`). Never edit the generated files.
- **A page is explained once**, in its manual behind the "?" (`src/manuals/`).
  The user guide `userDocs/README.md` is generated from those manuals and
  `docs/user-guide.md` (`npm run gen:guide`). Never edit it by hand.
- **Every word a user reads** is in `src/i18n/catalogs/`, worded by
  `docs/wording.md`. The backend returns keys, never sentences. Never branch on
  user-facing text.
- **An exception to a check is visible**: the check's own allow comment with a
  reason. A check fails on any finding; there is no count to stay under.

## Read before you touch

| Before changing | Read |
|---|---|
| any screen, menu, dialog, button or hover | `docs/ui-rules.md` |
| text a user reads, or the user guide | `docs/wording.md` |
| a manifest in `shared/`, or code that talks to the game | `docs/ssot.md` |
| the shape of anything stored on disk | `docs/stored-data.md` |
| the live game (any probe) | `docs/reference/data/battle-engine.md`, "Safety rules" |

## No account data in the sources — only genuine game behaviour

Nothing committed names a real account or carries its data: no player or
account names, no user/account ids, no roster or instance ids, no one
account's live counts (roster tallies, revisions, resources). That covers
code, tests and fixtures, docs, SSOT annotations and commit messages alike —
the repository and its history are shared, so a leak there is permanent. An
opponent met in the arena is someone else's account: their name and ids never
leave the session.

What a probe found is written as the BEHAVIOUR it showed ("a champion moved:
the inventory tally fell by one"), a test fixture uses made-up ids, and a
script's usage line says `<id>`. Game data stays — type ids, skill, stage and
set ids, the game's own strings. Not even the main account's name: it lives
only in the maintainer's untracked `CLAUDE.local.md`.

## Where a piece of knowledge belongs

Each of these files has ONE job. Put a fact in the one whose job it is, and it
needs no cross-reference: a reader working on that subject is already there.

| Where | What belongs |
|---|---|
| `docs/BACKLOG.md` | **Open tasks only.** What is left, why it is blocked, where to start. No status, no history — when a task lands, delete it. An entry's title names its open problem, never a status ("what is left", "follow-ups"). |
| `MEMORY.md` | Machine hazards, and the reason behind a decision that looks arbitrary. Traps that cost a probe or a killed game. |
| `CLAUDE.md` | Working agreements — how we build here. The rules a change must obey. |
| `shared/game-surface.json` | Every game-specific string, plus `_comment` annotations on how a surface behaves and what was probed live (SSOT #1). |
| `docs/reference/data/` | How the GAME works: mechanics, formulas, corpora and the live captures behind them. One file per subject. |
| `docs/reference/` | How to REACH things in the game — navigation and extraction recipes. |
| `docs/<topic>.md` | How one of OUR subsystems works (`testing.md`, `releasing.md`, `gear-optimizer-spec.md`, …). |
| `docs/optimizer-queue.md` | How the Optimizer's run queue shares a champion between entries: free entries freely, reserving ones by order (the first builds her, later ones keep that build). |
| `docs/farm-spec.md` | The Farm page: farms with stop rules (event and tournament milestones included), leveling farms, food set once, the confirmed used-up list, the run, its energy and gear, and its record. |
| `docs/best-step.md` | How the BEST step searches: what it aims for, how far each aim looks, how a change to it is measured on copies of one battle, and what the damage tree measured. |
| `docs/face-cards.md` | What a champion portrait's hover shows: the `FaceSource` contract, the one card and its levels, and the rules each source follows (battle first, known team, scope, window). |
| `docs/modules.md` | Add-ons: signed files the app loads at its start, what one may use of the app (`src/moduleKit.ts`), when `MODULE_API` rises. |
| `docs/champion-models.md` | Which model and scene a champion has, and how Rüstmeister shows them with plaCast. |
| `plaCast/` | The submodule (its own MIT repo) that reads models and scenes off the game's files, draws them and exports a pose: `plaCast/docs/models.md`. Ships no game content: its pre-commit hook refuses it. |
| `docs/several-games.md` | Several Raid clients side by side: what the launcher and the game allow, switching the account in Plarium Play, and how the app closes and reaches one game only. |
| `docs/battle-runs.md` | When a Play accepts, retries and ends: the four levels, what accept does per place, the four endings a routine will read. |
| `docs/agent-access.md` | Agent access: the MCP server, the tool registry and its build guard, the chat window and its local model. |
| `docs/ssot.md` | The three single sources of truth in full: game strings and their annotations, generated constants, catalog text, and the check behind each. |
| `docs/ui-rules.md` | How every screen, menu, dialog, button and hover behaves and looks. |
| `docs/stored-data.md` | How a stored document's old shapes are migrated. |
| `docs/user-guide.md` | The user guide's handwritten part, and where each page's manual goes in it. `npm run gen:guide` builds `userDocs/README.md` from it. A fact about a page with a manual goes into that manual instead. |
| `docs/wording.md` | Every word a user reads: the reader, the glossary, the banned words, the limits. The ONE wording rule file; `check:wording` parses it. |
| `README.md` | The GitHub front page: what the app is, a tour, getting started, the architecture at a glance. Its banner is `docs/media/banner.svg`; its pictures are `npm run readme:media` on the made-up account in `tests/playwright/demo-account.ts`, never a real one. |
| `CONTRIBUTING.md` | How an outside contributor works here, and the contributor license agreement (AGPL-3.0-or-later, `LICENSE`, plus other terms from the maintainer). |
| `SECURITY.md` | How to report a security problem privately, and which versions get fixes. |
| `docs/git-workflow.md` | Checkouts and their roles, what each push runs (the pre-push hook), the private-data guard, the commit identity, the commit message rule, the post-edit hook, the GitHub settings for going public, rebase instead of merge, and why. |
| git history | What we already did. Nothing else keeps a changelog. |

**Adding a doc means adding a row here.** A file nobody can find is a file
nobody reads; the map is what makes "it is in docs/" a real answer.

`npm run check:notes` holds the first two to their job: it fails when an entry
describes finished work or has grown long enough to be reference material.

## Other

- **A remark that could be a general rule becomes one**: when the maintainer
  says something about one screen that could hold for all of them (consistency
  always does), ask whether it is a rule if in doubt, and write the answer into
  `docs/ui-rules.md` (or the guide whose job it is) in the same change, so a
  reviewer can rely on the guide instead of on memory.
- **Never auto-commit** — commit only when asked.
- **Only the master publishes, and branches are rebased, never merged**
  (`docs/git-workflow.md`). Work happens in a work folder. **No push runs a
  test**: before a branch moves on (merged into `main`, pushed to a sibling
  or into the master) run `npm run check:quick` in its work folder (the
  gates and the Playwright specs the branch can affect; `npm run
  check:full` for a change to something shared). Usually the master FETCHES
  the branch (a fetch runs no hook) and brings it onto `main` by rebase and
  `git merge --ff-only`; a work folder may also push straight into the
  master's `main`, fast-forward only, and any branch to a sibling. The master
  (marked by `RUESTMEISTER_CHECKOUT_ROLE=master` in its gitignored `.env.local`,
  set by `npm run guard-master`) is the only checkout that pushes to the
  public remote: `main` and `vX.Y.Z` tags only. `npm run release:win` runs
  the whole suite. A push from a maintainer's checkout runs four guards on the commits it adds: the
  private-data guard, the public identity (`scripts/lib/identity.mjs`, set
  in each checkout's local git config), the commit message rule, no merge
  commits; the commit-msg hook holds each commit to the identity and the
  message rule too. Commit messages are Conventional Commits with a subject
  of at most 72 characters (`docs/git-workflow.md`, "Commit messages").
  Never `--no-verify`; fix the finding. `npm ci` (or `npm run
  setup-checkout`) turns the hooks on and sets the checkout up for its role.
- **A feature lands with its docs**: the in-app help —
  the page manuals behind the "?" (`src/manuals/`, one file per page,
  `src/planManual.tsx`, their `manualShots/`) and every hover that explains a
  rule — says what the app does NOW, and `npm run gen:guide` carries the
  manuals into the user guide. What belongs to no page with a manual (first
  start, Home, Settings, backups) is written in `docs/user-guide.md`. A
  change that adds a crucial feature or changes how one behaves updates them
  in the same change; a paragraph about a control that moved or is gone is a
  bug. Write from the app's behaviour, never from an older doc. English is
  the source: a change writes `en-US` (and the manuals, the guide) first;
  German (`de-DE`) follows it, worded by the termbase in `docs/wording.md`
  and held to it by `npm run check:i18n`. A key German lacks yet falls back
  to English. More languages follow the same way (French, the other common
  European ones, Ukrainian, Russian, Brazilian Portuguese). The release notes
  in `userDocs/HISTORY.md` keep their German section.
- **A feature a user would name earns a herald's title** (`src/herald.ts`, the
  About box and the README's banner): "X of the Y" in both languages, then
  `npm run gen:banner`. A removed feature loses its title.
- **A flaky test is fixed when it is met**, not
  rerun until it goes green. Whoever sees a test fail and then pass fixes
  it in the same session — find the race (a read during a transition, a
  layout that settles after the first frame, a poll racing the mock) and
  wait on the state, never add a sleep or loosen what it proves. A failure
  that will not come back under `--repeat-each` and a full run is not
  dropped: its error and the run it came from go into `docs/BACKLOG.md`,
  so the next one to meet it starts from evidence.
- **A feature lands with its agent tool.** Everything a button can do is
  a tool in `src/agentTools.ts` (an MCP client and the chat window both
  drive the app through it). `npm run check:tools` fails the build for an
  `api.*` function or a `src/actions/` export no tool reaches; a UI-only
  feature it cannot see is the review question "where is its tool?".
  Details: `docs/agent-access.md`.
- **Check a change with `npm run check:quick -- <specs>`**, not the full run:
  under a minute plus the specs of the pages you changed (`-- farm`).
  Before a branch moves on, `npm run check:quick` with no spec runs the
  gates and only the specs the branch can affect (about 2 minutes for a
  change to one page; the whole suite for a change to something shared).
  `npm run check:full` (11 minutes, 16 from cold caches) forces the whole
  run anywhere. No push runs a test; `npm run release:win` runs the whole
  suite. `docs/testing.md`.
- **Lint and e2e: `npm run lint` and `npm run test:e2e`** — ESLint gates
  `npm run build` (zero errors AND zero warnings — keep it there), Playwright runs
  separately against a MOCKED Tauri backend, so the whole UI is testable
  without the game or a Rust build. A suppression must say why in the line
  above it. New fetch-for-a-subject state uses `useKeyedResult`
  (`src/uiSession.ts`), never `setX(null)` at the top of the effect. Details
  and the mock's contract: `docs/testing.md`.
- **Read-only when injected into a real account** — the bridge only reads (`/status`, `/inspect`, `/appmodel-inspect`, `/skill-names`, `/effect-names`, `/icon`, …). No state changes (no `/command`, `/sell`, `/upgrade` — that one spends silver and cannot be undone — navigation, fights) without asking first. `/call-held?set=` is a write route too, and the most general of them: it sets an arbitrary field on ANY held object, and `/context-call?…&hold=` can hold a live one. The shadow processor's own `set=` is the intended use (its objects are all bridge-made); pointed at a live object it edits the running game. A **script** that changes the account asks the same way — `confirmWrite` in `scripts/bridge-port.mjs`, i.e. `--yes` (`clan-boss`, `doom-tower`, `battle-step`).
- RE captures worth keeping go in `docs/reference/data/` (observations; the SSOT is the source of truth the code uses). Read `docs/reference/data/battle-engine.md` "Safety rules" BEFORE probing the live game — each rule cost a killed game.
- **Plugin rebuild + game (re)launch = `npm run bridge:inject`** (`pwsh scripts/bridge-inject.ps1`, add `-NoMinimize` to watch it) — the default inject flow: builds plugin/loader/payload, syncs the runtime bundle (`%LOCALAPPDATA%\ruestmeister\bridge-runtime`), cold-starts a **stock** Raid, injects, waits for the bridge on the configured port (default 42790). BepInEx loads plugins once at startup, so every C# change needs this cycle. `bridge:doorstop` (`deploy-plugin.ps1`) is the dev-only alternative and only works when the game folder actually carries a doorstop — it is not the path to reach for.
- **See what the game is doing: `pwsh scripts/game-screenshot.ps1`** (prints a PNG path). A probe and the real screen disagree often — a blocking message box, an ad overlay, a locked feature or a truncated dump all read as "nothing happened". Screenshot before theorising.
- **A UI proposal is shown as the app renders it**:
  screenshots of the running app on the mocked backend and the made-up demo
  account (`tests/playwright/demo-account.ts`, as `readme-shots.spec.ts`
  does), the current screen beside a prototype built from the app's own
  theme and components (a `dev/` harness, or a module the dev server loads
  into the running page). Never a hand-drawn HTML mock-up of the app.
- **Docs carry only what future work needs** — no "what we already did" lists anywhere; git history is the archive. Open tasks live in `docs/BACKLOG.md` (the single home); when a task lands, delete it there.
- **Memory is `MEMORY.md`, committed — never a per-clone agent memory store.**
  This repo has several clones (`.master`, `.win1`, `.win2`); anything written
  into an agent's own hidden memory is invisible to all the others, so project
  knowledge belongs in the repo. `MEMORY.md` holds what the code, this file and
  `docs/` do NOT already carry: machine hazards, and the reasons behind decisions that look arbitrary.
- **A champion in a fight is a SLOT, never a type id**: a team can field two of
  one champion (`docs/ui-rules.md`).
- **Old stored shapes are migrated by the one loader that reads them**, in the
  same commit that changes the shape (`docs/stored-data.md`).
- Tooling for anything we verify must be reusable and documented.
