# Lint and end-to-end tests

Three gates beside the five SSOT/UI checks: **ESLint** and the **unit checks**
(both in `npm run build`) and **Playwright** (`npm run test:e2e`, separate — a
browser suite must not sit in the path of every build).

```
npm run lint        # eslint . with its cache (node_modules/.cache/eslint)
npm run lint:fix    # the few autofixable ones
npm run test:unit   # src/**/*.test.ts, through vite
npm run test:e2e    # builds the bundle (no gates), serves it, drives Chromium
npm run test:e2e:ui # the same, in Playwright's watch UI
npm run build       # lint, clippy, unit, script tests, gates, tsc, vite build, side by side
npm run build:app   # every gate except lint, tsc, then the bundle
npm run test:scripts # the tooling tests in scripts/test/ (node:test)
npm run check:quick -- farm # while developing: what is not committed, and the specs named
npm run check:quick # before a branch moves on: the gates, the specs the branch can affect
npm run check:full  # everything: cargo test --workspace, then the whole Playwright suite, `timing` included
```

**While developing, run `npm run check:quick`** with the specs of the pages
you changed by name (`-- farm routine`). Lint and formatting
look at the files not committed yet, the static gates, `tsc` and the unit tests
at everything; the Rust tests run when Rust or a manifest changed, the tooling
tests when `scripts/` did. It cannot see a page broken by a change to something
shared whose specs nobody named: `check:quick` without a name can (below).
A `--flag=value` among the names goes to Playwright as given, in every run.

**Playwright runs 8 workers** (`workers` in `playwright.config.ts`), in
every run: `test:e2e`, `check:quick`, `check:full`. Pass
`--workers=N` only to change that for one run.

**The full local run** is `npm run check:full` (`scripts/check-full.mjs`),
and it is the way to force the whole suite anywhere; it lints without
eslint's cache. There is no hosted CI and **no push runs a test**
(`docs/git-workflow.md`): a person or an agent runs `npm run check:quick`
before a branch moves on (`check:full` for a change to something shared),
and `npm run release:win` runs the whole suite in its gates, the one whole
run before a release (`docs/releasing.md`). Everything before Playwright runs
side by side, and one run names every step that failed; Playwright runs
alone after it, on the bundle just built. Snapshot and fixture tests (the
Rust tests against checked-in fixtures, the Playwright suite) are part of it.

### What check:quick plays — `npm run check:quick` with no spec

Run by hand before a branch moves on (no hook runs it), `npm run
check:quick` with no spec named runs every gate of `check:full` but two
cut to what changed. "Changed" is the tree as it is (what is not
committed and new files included: the run checks the tree, not the
commits) against the last tree a `check:quick` without a spec or a
`check:full` passed on in
this checkout, which the coverage map keeps (below); before the first, the
point where the branch left the master's `main` (`git merge-base HEAD
origin/main`). A failed run moves nothing, so the next run measures from
the same place.

- **Rust** (clippy, `cargo test`) runs only when the change reaches what Rust
  reads: a `.rs` file, a `Cargo` manifest, anything under `crates/`,
  `src-tauri/`, `shared/` or `tests/fixtures/`, a corpus in
  `docs/reference/data/` (`RUST` in `scripts/lib/affected-specs.mjs`).
- **Playwright** plays only the specs the change can affect
  (`affectedSpecs` there), which the run prints with the reason. A changed
  spec plays itself; a changed helper, or a file a test file imports
  directly, plays every spec that imports it.

**The app's own files are placed by coverage**, not imports: the shell
imports nearly every module and every spec boots the shell, so imports
cannot tell which spec reaches a line. Each Playwright run under
`check-full.mjs` records, per spec, which functions of the bundle ran (V8's
coverage, traced back through the bundle's source map to the file and the
line each function starts on) and which catalog keys `translate` read
(`tests/playwright/coverage.ts`), into `node_modules/.cache/spec-map.json`,
with each file's content as it was then (`git hash-object -w`). `check:quick` then
diffs each changed file against that content and parses both versions
(TypeScript's parser):

- a changed line inside a function plays the specs that ran the innermost
  function holding it (or, if none ran that one, the next one out);
- a changed catalog entry plays the specs that read its key;
- an import line, a type, a comment, a new function and code no spec ran
  play nothing (what calls new code changed too);
- anything else outside a function (a constant, a table, a statement)
  plays the whole suite.

The map moves only on a run that passed: the whole suite replaces it, any
other run adds to the specs it played. A failed run leaves it alone, so the
next run still sees the change it failed on.

The whole suite runs instead when the change is to something every spec
shares (`src/App.tsx`, `main.tsx`, `components.tsx`, `theme.ts`,
`src/state*`, `fixtures.ts`, `tauri-mock.ts`, `timeouts.ts`, `coverage.ts`,
the Playwright and vite configs, `index.html`, `package.json` and its
lock), when a file no spec ran a function of (data, a stylesheet) has no
direct importer a spec ran either, when a file lies in no map at all, when
there is nothing to measure from, and while there is no coverage map yet: the first
run of a fresh checkout (or after `npm ci` wiped `node_modules`) plays
everything and writes the map. A change that cannot reach the bundle (docs,
Rust, the hooks, the tooling, a unit test) plays no spec.

It is a guide, not a proof. Coverage does not see a module's top-level code
(the whole suite covers that), code in a web worker, or what a page did
before it reloaded; a function the source map files on another line than
its first is found only through the function around it. So the whole suite
runs in `npm run release:win` before a release (and in `check:full` when
asked). A spec `check:quick` did not play and a whole run fails is a hole in
the map: write it down in `docs/BACKLOG.md`, with the
file and line that changed.

### ESLint's cache

`npm run lint` keeps a cache in `node_modules/.cache/eslint/`: a file whose
text did not change keeps its last findings. The type-aware rules (below)
read other files' types, so a change to a type in one file can raise a
finding in another file the cache then skips. `check:full` and the Lint
gate of `npm run release:win` lint with `npx eslint .`, without the cache,
so such a finding stops the release at the latest; deleting the folder
forces a clean lint anywhere.

## The tooling tests — `scripts/test/*.test.mjs`

The hooks and guards are tested with `node:test`: the push decision for every
combination of role, remote and refs (`push-plan.test.mjs`), the real
`.githooks/pre-push` and `.githooks/commit-msg` driven through git in
throw-away repositories (`git push`, `git commit` and
`git hook run --to-stdin=<file> pre-push`, `hooks.test.mjs`), the command
that marks and sets up the checkouts, the post-edit loader, the commit identity
(`identity.test.mjs`), the commit message rule (`commit-message.test.mjs`), and the note and pattern helpers (`notes.test.mjs`). They run in `npm run build`.

## The unit checks — `src/**/*.test.ts`

The handful of pure functions worth pinning directly: a join that decides which
champion wears a captured build (`fightGear`), the predicate that says a place
is PvP (`fightPlace`), a name generator's collision loop (`nameGen`), a
stored-document migration (`chat/store`). Each is a plain script of

```ts
const ok = (cond: boolean, what: string) => {
  if (!cond) throw new Error(`fightPlace: ${what}`);
};
```

asserts that throws on the first failure — no framework, no `describe`/`it`. A
check small enough to state in one line does not earn a scaffold longer than
itself. Anything needing a rendered component is a Playwright spec instead.

`scripts/run-unit-tests.mjs` imports each file through a **vite module runner**,
not bare node. They import the app's own modules the way the app spells them
(`./nameGen`, no extension) — bundler resolution, which node cannot do; and
`tsx`, which these files' comments once named, is not a dependency
of this repo at all, so `npx tsx` only ever worked by finding a global copy or
downloading one. Vite is already here and already knows this project's
resolution, so a module under test sees the same graph the app does.

A new `src/**/*.test.ts` is picked up by the glob with nothing to register.

It sits in `build`, beside eslint and clippy, rather than in `build:app`, so the
bundle never waits on it. Playwright's webServer runs only the bundle step
(`npm run build:bundle`), and not even that under `check:full` and
`check:quick`, which just built it.

The vite module runner it uses lives in `scripts/app-modules.mjs`, shared
with any script that needs the app's modules in node.

## Arena chances — `npm run arena:replay`

The arena model (`src/arenaModel.ts`) is judged on the real log, not by feel.
`scripts/arena-replay.mjs` (the work is in `src/arenaReplay.ts`) replays it
battle by battle in time order: the model learns from the battles BEFORE one
and gives that one its chance, as a leg would have, and every chance is then
held against what happened. It reads the app's store read-only (`--db`,
`--account`, or `--file` for a saved log; `--fade`/`--from`/`--regear` and
the meta day `--meta <YYYY-MM-DD|none>` with its share `--share <percent>`
default to Settings › Arena), and prints per arena:

- **log-loss and Brier** — lower is better; each beside its "flat" value, the
  score of saying the win rate every time. A model above its flat value adds
  noise.
- **AUC** — how often a won battle got a higher chance than a lost one (0.5 is
  a coin flip).
- **by chance** — per tenth of the chance, battles and the share won. A
  calibrated model wins about what it says.
- **shown** — the same scores for the chances the app showed at the time
  (older models among them), and how first tries against a defence beaten
  before went, with the winner again or another team.

A change to the model is measured with it before it ships: run it, change,
run again. It takes under a minute on a few hundred battles. The log is
account data — read in place, never copied into the repository.

## ESLint — what it is here for

`tsc` owns types; `check-ssot` / `check-ui-tokens` / `check-manifests` own the
game-constant and design-token rules. ESLint's job is the **React-specific
correctness neither can see**: stale hook dependencies, effects that shouldn't
exist, refs read during render, dead exports.

The ruleset is ported from SellfileCreator (`@eslint-react`, `react-hooks` v7
with its React-Compiler rules, `you-might-not-need-an-effect`, `import-x`),
minus SFC-specific bits. Where both plugins ship the same check, the
`@eslint-react` twin is off and `react-hooks` (the React team's own,
compiler-backed) wins — otherwise every defect is reported twice.

**Type-aware rules, on `src/` only.** They read the types (`projectService`,
about 20 s of the lint run) to catch what `tsc` allows: a promise nobody
awaits or one used where a callback's answer is read, a `switch` that misses a
member of its union, a bare `sort()` of numbers (10 before 9), a throw of a
non-error, and above all an object turned into text — in a template literal,
a `+`, `String()` or a `.join()` — which shows "[object Object]" on screen.
`eslint.config.js` lists them, and says why two that look obvious are off.
The usual cause is a React node where a string was meant: `nameMarks(...)`
returns a node, so a sentence that is joined or interpolated passes the MARKED
STRING (`markName` inside `t(...)`) and calls `nameMarks` where it renders.
A hover needs no `nameMarks` at all: `hoverMarks` draws the marks in a string.

**The tree is at zero errors AND zero warnings — keep it there.** A warning
that is allowed to linger teaches everyone to ignore the next one. Fix it, or
suppress it with the reason in the line above; if a whole rule does not fit
this codebase, turn it off in `eslint.config.js` with the rationale (three are:
see `no-array-index-key`, `no-event-handler`, and the `@eslint-react` twins of
rules `react-hooks` already owns).

Suppressions fall into exactly these groups:

1. **`void asyncFn()` in an effect.** The compiler traces into the callback and
   sees a `setState`; it runs after an `await`, so the cascading-render warning
   does not apply. Fetching on mount is what effects are for.
2. **The Optimizer's `session` cache** (`src/pages/OptimizerPage.tsx`). A
   module-level object that deliberately outlives the component so a sidebar
   switch keeps a running search and its results. Writing it is the design; the
   compiler flags any write to a module-scope binding.
3. **A reset that belongs with its subscription** — clearing the previous run's
   readouts in the same effect that subscribes to the new run's events.
4. **Measuring the DOM** — a `ResizeObserver` writing the measured height is
   external-system sync, not state derived from a prop.
5. **A child reporting what only it computed** — the gear grid hands its group
   count up rather than making both hosts rebuild the whole windowing pipeline.
6. **`flushSync` in the champion grid's scroll handler**
   (`src/optimizer/champTable.tsx`). The one place React's scheduling loses to
   the browser: it has already scrolled the pixels, so a virtualized window
   that re-renders on a later frame paints blank where the cells have not
   caught up. `dom-no-flush-sync` objects to the synchronous commit, which is
   exactly what is wanted here. Measured over every frame of a fast wheel:
   33px blank without it, 8px (the grid's own padding) with it —
   `champ-grid-scroll.spec.ts` fails if it is removed.

Anything else should be fixed, not suppressed. Note the directive must sit on
the line the rule REPORTS (often the `setState` call inside the effect, not the
`useEffect` line) — ESLint flags a misplaced one as an unused directive, which
is itself a warning.

### The keyed-result pattern

The most common real defect the linter found: a fetch effect that starts with
`setX(null)` to clear the previous subject's data. That paints one frame of the
**wrong** subject and costs a second render pass to correct.

`useKeyedResult` (`src/uiSession.ts`) is the fix, used across the optimizer,
gear, battle and plans screens: store the value **with the key it was fetched
for**, read it back through the current key. A changed subject reads `null` in
the same render, with no effect and no extra pass.

```ts
const [readRows, setRowsFor] = useKeyedResult<Row[]>();
const key = `${accountId}:${championId}`;
const rows = readRows(key);          // null until THIS key's fetch lands
useEffect(() => {
  let alive = true;
  void api.rows(championId).then((r) => alive && setRowsFor(key, r));
  return () => { alive = false; };
}, [key, championId]);
```

Where the same shape appears inline (`icons.tsx`, `gearDetail.tsx`,
`champTable.tsx`'s scroll offset) it is the identical idea written out: a
`{ key, value }` state read through the current key.

### If `npm install` dies on a large registry response

npm can intermittently truncate multi-megabyte packuments, failing with:

```
invalid json response body at https://registry.npmjs.org/playwright
reason: Unterminated string in JSON at position 16591444
```

This is npm's fetch/cache stack, not the network: the registry serves
16,610,564 bytes of valid JSON (checked with Node's own `fetch`, gzip and
identity alike), and npm stops ~19 KB short, just under 16 MiB. It hits the
biggest packuments — `playwright`, `eslint-plugin-react-x`, `minimatch`.
Version pinning does not help; npm fetches the full document regardless.

**Retry — it is intermittent, not fatal.** The same `npm install` that failed
repeatedly one hour has gone straight through later. `npm cache verify` before
a retry clears any half-written entry left behind by an interrupted attempt.

Do **not** hand-write lock entries from `node_modules` to work around it: that
omits every optional platform binary (the `@rollup/*`, `@esbuild/*`,
`@unrs/resolver-binding-*` set for other OSes — 62 of them here), and only
breaks for whoever next installs on macOS or Linux. Let npm write the lockfile.

## Playwright — a mocked Tauri backend

The app is a Tauri desktop app, but **every** backend call goes through one
`invoke()` seam (`src/api.ts`), and the Tauri client library reads
`window.__TAURI_INTERNALS__`. `tests/playwright/tauri-mock.ts` defines that
object in an init script, so the real UI runs in ordinary Chromium against a
deterministic backend — no game, no Rust build, no account.

```ts
import { expect, test } from './fixtures';   // NOT '@playwright/test'
import { mockTauri } from './tauri-mock';

await mockTauri(page, { overrides: { bridge_health: { state: 'offline', … } } });
await page.goto('/');
```

### The game's pictures in a run

They are not in the repository (`scripts/lib/local-pack.mjs`). With a local
pack the suite plays the bundle with the real ones; without, a bundle of
placeholders: a drawn box per picture, by the names in
`tests/fixtures/art-names.json`, so a spec finds its `<img>` on any machine.
`RUESTMEISTER_LOCAL_PACK=placeholder` forces that build, and `npm run
check:public` is `check:full` with it: what a plain clone gets. A spec never asks what
a picture shows. `npm run art:sync` keeps the names file, and
`check:seticons` fails where it and the pack disagree.

### `test` comes from `./fixtures` — the crash guard

Every spec imports `test` and `expect` from **`tests/playwright/fixtures.ts`**,
never from `@playwright/test` directly. It re-exports Playwright's own,
extended with one **auto** fixture: an uncaught page error fails the test it
happened in.

This is not optional politeness. A React render that **throws** blanks the
screen without failing an assertion that only looks for text — the page simply
has none, so `toHaveCount(0)` and `not.toBeVisible()` pass on a dead page, and
even a positive assertion fails with a timeout that reads like a bad locator.
Two crashes reached the user exactly that way (a stale backend payload decoded
in a render, then a module-init order bug tsc cannot see) with every spec
green.

The guard is an auto fixture rather than a line in each spec's helper because
a hand-rolled `page.on('pageerror', …)` only ever covers the page *that*
helper opens, and leaves every other spec blind.

A spec that DELIBERATELY provokes an uncaught throw adds a pattern to
`ALLOWED` in `fixtures.ts`, with the reason beside it — the list is empty on
purpose, since the app is expected to survive every payload the mock can hand
it.

More comes with that import:

- **A warm browser, a new page.** A test's `context` is not a new incognito
  context but a persistent one its worker keeps (`fixtures.ts`). Most of a
  test's start was the browser compiling the 8 MB bundle, about 420 ms of
  every `goto`; a persistent profile keeps V8's code cache on disk, so from
  its third load on a `goto` takes 100-150 ms. A trivial boot test went from
  630 ms to 410 ms at four workers. Nothing of the APP is shared: each test
  still gets a new page, so a fresh document, fresh modules and its own
  `mockTauri` — specs need no change and no reset of their own. The contract:
  - **Wiped before each test:** the origin's localStorage, IndexedDB, Cache
    Storage and service workers (before the page loads anything), and every
    cookie. sessionStorage is per page, so a new page starts without it. The
    page's viewport is set to the test's own (`test.use({ viewport })`).
  - **Closed after each test:** every page the test opened.
  - **Spent by a write to the context:** a test that calls the clock
    (`page.clock` is the context's; `pageClock`, `demoClock`), or the
    context's `route`, `addInitScript`, `exposeBinding`/`exposeFunction`,
    `grantPermissions`, `setOffline`, `setGeolocation`,
    `setExtraHTTPHeaders`, `setHTTPCredentials` or `on`, has its context
    closed after it, and the next test launches the browser again on the same
    profile (about 150 ms; the code cache is still on disk). So a spec may
    write to the context freely; it only costs a relaunch. Write to the PAGE
    instead (`page.route`, `page.addInitScript`) where it can.
  - **One warm browser per set of context options:** a spec with its own
    `colorScheme`, `locale`, `timezoneId` or `deviceScaleFactor` gets a
    browser of its own in the worker, warm in its turn.
  - **A fresh context instead** on a retry (so its trace is recorded), with
    video on, and for a spec that says `test.use({ freshContext: true })` —
    with its reason beside it. No spec needs that today.
  - `warm-context.spec.ts` holds the wipe to it: a test after another in one
    worker finds none of its stored value and cookie.
- **`expect.poll` asks every 50 ms** unless a call passes its own
  `intervals`. Playwright's own back-off sleeps up to a second after the
  answer is already there; against a mock that answers at once, that is pure
  waiting.
- **`test.use({ pageClock: true })`** puts a spec file's pages on
  Playwright's clock, installed before the first `goto`. Time still flows on
  its own; what it adds is `page.clock.runFor(ms)`, which fires the page's
  timers for `ms` of page time at once. A spec that waits out one of the
  app's own windows (a debounce, a convergence window, a retry delay) runs
  the clock forward instead of calling `page.waitForTimeout`. It is opt-in
  because the fake timers slow every page a little, which only pays where a
  spec skips a wait.
- **Coverage for check:quick.** Under `check-full.mjs` the `page` fixture
  records what the test ran (`coverage.ts`, "What check:quick plays" above). A
  page a spec opens outside the fixture is not recorded: hand it to
  `coverPage` the way the fixture does. A spec the map has never seen run
  plays with every change to the app.
- **`responsive-layout.spec.ts`** holds one test a responsive-layout rule
  (`src/responsive.tsx`, `docs/ui-rules.md`), each at the window width the
  rule is about, on the made-up demo account.

- **`DEFAULT_RESPONSES`** is a small self-consistent account (2 champions,
  2 pieces, bridge online). Add commands there, keyed by the exact name from
  `src/api.ts`. An unmocked command **rejects with its own name** rather than
  resolving `undefined` — a silent undefined surfaces later as an unrelated
  render crash with nothing pointing at the cause.
- **Fixtures must match the real shape exactly.** The Home page reads
  `doc.trigger.mode` unguarded; a missing key is a blank screen, not a warning.
  When a fixture mirrors a source-side default (`emptyDoc()`), keep them in step.
- **The default two champions are VARIANTS of one hero.** Kael is type 1001
  and Athel 1002, and under the game's own id rule (SSOT `heroIdDivisor` =
  10) those are ascension variants of the same champion — fine for gear and
  filter specs, wrong for anything that reasons about "the same champion" (a
  plan made for Kael fits Athel). Specs on the team-fight surfaces spread
  **`distinctHeroes()`** into their
  overrides, which gives Athel `ATHEL_DISTINCT` (1022) in both the store and
  the hero corpus.
- **Drag gestures** (dnd-kit) are driven with `page.mouse`: down on the
  source, a nudge of a dozen pixels (the pointer sensor arms after a short
  travel), a stepped move to the target, up. Every drag on the Teams page's
  field has a menu or key twin, and the specs test the semantics through
  THOSE — one spec per surface exercises the pointer path itself, and the
  structural truth is read back from the mocked `store_save_teams` (a team
  carries its fight: `teamOf`, `makeTeam`, `storeWithTeams` in
  `tauri-mock.ts` build one).
- **The move list** reads `recorder_history` rows in their full shape —
  `deltas`, `credits`, `applied`, `expired`, `deaths`, `targetName`,
  `skipped`, `roundStart` (see `HistoryEntry` in `src/api.ts`); a fixture
  that lists a row must carry them all (`fight-history.spec.ts` spreads a
  `QUIET` row), and the default answers an empty fight. `skill_texts`
  (the icons' hover plates) defaults to `{}`.
  The Battle page, the Battle plan tab and the video open a row's board
  through `recorder_board` (by ROW index); a fight's enemy sheet and its
  outcome are read off `recorder_snapshot` (by recorded turn), so a
  battle-page spec mocks both.
- **Play** from a team's header or the Battle bar asks `battle_hud_input`
  first; with no fight running it calls `open_place`, polls `picker_open`
  and then `test_battle` — the defaults say the place opened and the picker
  is there at once, so a spec reaches `test_battle` without staging the
  game's screens. Both are write commands for the read-only guard.
- **`byArg(name, values)`** answers a command per VALUE of one argument —
  the recorder returning a different snapshot for turn 0 and turn 1, which is
  what a fight-rules backtest ("dead · ever") needs; an unlisted value
  resolves null like a turn past the recording.
- **`readInvokeLog(page)`** returns every call the UI made — that is how the
  read-only rule is tested (browsing must never reach `execute_*`, `navigate`,
  `queue_*`, …).
- **`emitTauriEvent(page, name, payload)`** pushes a backend event (runner
  status, optimizer progress) as the Rust side would — once something in the
  page listens for it. A page subscribes in an effect after its first render,
  so an event sent right after a navigation could otherwise land before
  anyone listens; an event nothing ever listens for fails with its name.
- **Dropped files** ride the same event plumbing: `dropFiles(page, paths)`
  emits `tauri://drag-enter` then `tauri://drag-drop` (see
  `drop-file.spec.ts`). What the file IS comes from the `identify` mock, not
  from the path in the event — the app identifies before it interprets, so a
  spec changes `identify` to test a different kind of file, and overriding it
  with `kind: null` plus a `detail` is how the unrecognised-file path is
  exercised.
- **`presetRow(id, name, opts)`** builds one saved-config row for
  `store_get.presets`. The place fields a spec cares about (`hidden`, `order`,
  and `scope`/`slice` for a panel preset) live in the row's opaque payload, so
  the helper writes them the way the app does; `settings` is merged through the
  app's own decoder, so pass only the part under test.
- **`SLOW` / `slow(value, ms)`** answers a command LATE, so a spec can observe
  the UI's in-flight state (a busy button's "…" label, a spinner). A function
  responder cannot express a delay — `addInitScript` serializes its argument,
  so only plain data crosses into the page — hence the sentinel. It resolves
  rather than hanging: a promise that never settles keeps the page working
  past the test's end.
- **The mock's store never LEARNS a write — unless asked.** By default
  `store_get` answers the same dump however many `store_save_*` calls came
  before, so a screen that edits and is then refetched shows the pristine
  dump again. With the bridge online the app's first auto-sync bumps
  `syncEpoch` and refetches exactly like that; a spec that edits through the
  UI and reads the result back on screen runs the bridge OFFLINE
  (`tags.spec.ts`), or asserts the write itself via `readInvokeLog`.
  **`learns(dump)`** on `store_get` is the third way: the whole-family saves
  (`store_save_teams` → `teams`, `store_save_tags`,
  `store_save_optimizer_queue`, `store_save_ui`) overlay the dump from then
  on, so a screen that REMOUNTS and refetches — the Optimizer does, on every
  mount — sees what another screen wrote, the way the real store shows it
  (`teams-delete-reaches-optimizer.spec.ts`).
- **A MUI Menu or Dialog hides the rest of the app from role queries** while
  it is open (`aria-hidden` on the app root), so `getByRole` behind it finds
  nothing — press Escape and wait for it to go before counting what a menu
  action changed on the page.
- **Change page through the navigation landmark** —
  `page.getByRole("navigation").getByRole("button", { name: "Gear" })` —
  whenever a table is on screen: the nav rail is a `<nav>`, and a page's own
  controls share page names (the roster's Gear column sorts under a "Gear"
  button), so a bare `getByRole("button", { name: "Gear" })` is ambiguous the
  moment the champion table is mounted.

Beyond `invoke`, the mock must also provide `__TAURI_INTERNALS__.metadata`
(read synchronously by `getCurrentWindow()` at import time) and the separate
`__TAURI_EVENT_PLUGIN_INTERNALS__.unregisterListener` global (called by every
listener cleanup). Both were found by reading the built bundle:

```bash
grep -o "__TAURI_INTERNALS__\.[a-zA-Z_]*" dist/assets/index-*.js | sort -u
```

That is the technique to reach for whenever a new Tauri API starts throwing
"cannot read properties of undefined" in a spec.

### Finding a settings row: `fieldRow(scope, label)`

A `FieldRow` with a text label is a group named by that label, so
`fieldRow(card, "Ignore DEF").getByRole("spinbutton")`
(`tests/playwright/fieldRow.ts`) reaches its control. Never find a row by
`locator("div").filter({ has: label }).last()`: the label sits in a div of
its own, and the day it became one, every spec written that way landed on
the label and found no control.

### What this does and does not cover

Covered: UI behaviour and the house rules that are easy to regress by hand —
one page title, hovers, counts in the filter row, icon fallbacks, read-only
browsing.

**Not covered: the Rust side.** A command renamed or reshaped in Rust keeps
passing here, because the mock answers to the name the front-end asks for.
That contract belongs to `cargo test` and `npm run game:verify`.

Chromium only — the app ships in a single WebView2 (Chromium) runtime, so a
Firefox pass would test a browser the app never runs in.

### Known flake: "Target crashed" under parallel load

At the old default of half the threads (16 workers here) the suite now and
then lost a renderer: the failure read `Target crashed` from
`locator.click` or `page.evaluate` (inside `layoutSettled`), never as a
layout assertion, on a DIFFERENT spec each run. A bare spec that renders
Home OFFLINE (`bridge_health: {state:'offline'}`) and asserts one button
was enough to reproduce it. At 8 workers, the default now, full runs have
been clean; the renderer's fragility itself was never found. If it comes
back, a crash on an unrelated spec is not evidence a change broke anything:
confirm with `npx playwright test --workers=1`, and write the run into
`docs/BACKLOG.md`.

### The `timing` project: geometry specs run last

`settings-layout`, `champ-grid-scroll` and `app-shell` measure real widths,
blank bands and boot timing, and flaked under the full worker count — a
different one or two per run, green alone or at two workers. They live in
their own Playwright project, `timing`, which `dependencies` puts AFTER the
main `chromium` pass and `fullyParallel: false` keeps to one worker per
file, so they run on a machine that has gone quiet and a red there is a
regression. Running one alone would first run its dependency (the whole
suite): pass `--no-deps` — `npx playwright test settings-layout --no-deps`.
`npm run check:full` runs them, and `check:quick` without a spec runs the chosen ones
after the rest (with `--no-deps`: Playwright plays a project's
dependencies in full whatever the filter); `npm run test:e2e` alone does
not.
Add a new geometry-measuring spec to `TIMING_SPECS` in
`playwright.config.ts`, not to the default project.

### Timeouts

Budgets are named in `tests/playwright/timeouts.ts`; raw numeric literals in
`test.setTimeout()` are a lint error. A longer timeout never makes a correct
test pass faster and never fixes a broken one — diagnose the wait instead.

## Drag timings — `PERF=1 npx playwright test perf-drag.spec.ts --reporter=list`

Not a gate: it prints, per board, how long a drag takes to START (until
the drop-to-delete bar shows) and what each pointer MOVE costs, on a
300-champion team — the Team tab, the Optimizer strip, its queue entry
folded and with its members open — and on a 100-IF battle plan. Compare
before and after a change on the same machine (`git stash push -- src`,
run, `git stash pop`, run). A move that costs more than a frame or two
means something above the dragged thing re-renders on every move: drag
state held in a page component, or a list without a memoized row. The
patterns that keep it cheap are in `dnd.ts` and `components.tsx`
(`DropBin`, `DragGhost`, `droppable`, `DragGrip`).

## Long fights — `battle-long-fight.spec.ts`

A Hydra runs to about 2000 turns, and everything the Battle page does per
turn must cost the NEW turn, not the fight. The spec opens a 2000-row fight
that grows a turn per poll and fails when the Turns card holds more than a
window of rows in the page (`MoveList` draws the rows near its view, from
150 rows on), when one landed turn blocks the page past its budget, or when
the keys no longer reach a row outside the window. `PERF=1` prints the
opening's long tasks and each turn's. Its Rust twin is
`src-tauri/src/recorder_cost_tests.rs`: the fight list's row must not grow
with the fight (what was decided is read apart, `recorder_decisions`), and
the timeline, like the move rows, is read on from the last step held
(`fight-refetch.spec.ts` holds the page to that). `cargo test -p ruestmeister
recorder_read_costs -- --ignored --nocapture` prints what each poll read
costs at 500, 2000 and 4000 windows.

## Layout jumps — `layout-jumps.spec.ts`

A screen is laid out before it is painted (`docs/ui-rules.md`). In the
ordinary suite the spec opens every page on the demo account, with the mock
answering after the delays a live read has (`store_*` 10-30 ms, every other
command 80-150 ms), samples the boxes of the visible text and media each frame
from the click until nothing changes, and fails a page whose opening (first
visit and return) moves content by more than 60 px or a layout shift above
0.02. `LAYOUT_JUMPS=1 npx playwright test layout-jumps.spec.ts
--project=chromium --workers=6` is the diagnosis: every tab of every page, both
visits, one `JUMP|` line each (`JUMP!` above 8 px; `JUMP_DELAY=0` for no wait,
`JUMP_PAGES=^farm`, `JUMP_SHOTS=1` for pictures) and the figures in
`test-results/layout-jumps/`. A shift of a text's own width when its text
changed is not counted.

## Layout parity — `LAYOUT_PARITY=<folder> npx playwright test layout-parity.spec.ts`

Not a gate: German must keep the English layout. A line break, a clip or a
row that grows only in German is a finding; one English has too is not.
The spec boots the demo account on the user's two screens (A 1920×1001 at
2×, B 2194×1155 at 1.75×), English and German side by side, and crawls:

- every sidebar page, each tab of its tab row and each tab's own tabs;
- on each of those, every closed expander (`aria-expanded="false"`, not a
  menu) opened, then the view measured again (`<id>.x`);
- every popup opener — `aria-haspopup`, a combobox, a label ending in "…",
  a button with an end icon or a drop-down arrow (structural only, so both
  languages pick the same ones) — clicked, its dialog, menu or list
  measured (`<id>.p<n>`); one level inside it: its tabs, expanders, own
  openers and a menu's items;
- every hover anchor (an ⓘ, an icon button with a label, a `title`) on a
  page or tab view, its plate measured (`<id>.h<n>`);
- a first row's context menu, the saved-filter menu, the header's openers,
  the account menu, the sidebar once, About with its tabs;
- extra boots: the Optimizer on a TEAM subject (`optTeam`) and with a
  finished run (`optRun`), the Battle page with a fight on the board
  (`battle`). The main boot carries a champion subject and a routine with
  one step of each kind.

Views pair by id, elements by DOM path. A finding, ranked:

1. a cut: an ellipsis (`scrollWidth > clientWidth`), a line clamp
   (`-webkit-line-clamp` on it or an ancestor with `scrollHeight >
   clientHeight`), an ancestor with hidden overflow its text runs past; a
   row, frame or the window that overflows sideways only in German;
2. a new break: one line in English, more in German; an item of a
   wrapping flex row or grid that stands on a later line of its row than
   in English (each child's line is counted from the tops);
3. a row or a frame (card, dialog, toolbar, tab row, plate) that only
   grows — dropped when something inside it already is a finding;
4. text several lines in English too that takes more in German (prose, a
   plate): reported, low.

The folder gets `report.md` (by key, then by view, with an `en-US`/`de-DE`
screenshot pair per view) and `report.json`.

- `LAYOUT_PARITY_DE_OVERRIDES=<file.json>` lays `{ "<key>": "<German>" }`
  over the served bundle's German catalog, to measure a rewording before
  it lands.
- `LAYOUT_PARITY_PAGES=<regex>` walks only the pages and boots whose id
  matches (`^p08` is the ninth sidebar entry, `^optTeam`, `^battle`,
  `^about`; ids are in the report), with every view under them.
  Each boot's views are kept as `views-<screen>-<lang>-<boot>.json` and the
  report is built from all of them, so a re-run of one boot into the same
  folder replaces only that boot (a page of the main boot re-measured alone
  replaces the whole main boot: use a fresh folder for that).
  `LAYOUT_PARITY_REPORT=1` crawls nothing and rebuilds the report from the
  saved views.
- `-g "screen A"` runs one screen. A whole run takes a long while; run it in
  the background.

## Layout survey — `npm run ux:survey`

Not part of `test:e2e` or a release: run it after a change to a page's
layout. `tests/playwright/ux-survey.spec.ts` shoots every page and tab of
the demo account at eight window sizes, from a 1920-px desktop through a
window snapped to half a 4K screen (at 200% and 175% scaling) down to a
390-px phone at 3× scaling, and measures each shot; `scripts/ux-survey.mjs`
scores those measurements by the layout gates (overlaps, sideways page
scroll, cut text, lost tabs, small touch targets, holes, wrapping toolbars,
misplaced controls, a ⋯ not at its row end, column-paging tabs, stacked
table rows, and Z for the scroll rules of `docs/ui-rules.md` — a box that
scrolls inside another, a tab strip or a card head that scrolls away, a
fade, a card that scrolls inside on a phone, a scroll owner that flips
between two sizes of one size class, a fitted list with a scrollbar over
nothing; the list with what each counts heads
the script). Gate Z scrolls each card's box to read its head and
puts it back, so a shot is taken before the measurement. It writes
the gate table to `<out>/gate.md`, every finding to `<out>/gate-detail.txt`,
and exits 1 when any gate counts one.

- `--pages=farm,arena` and `--vp=G,R` narrow a run (it then adds to the
  last one's shots); `--out=<dir>` (default: the system temp folder).
- `--built` reuses the last `npm run build:bundle`.
- A whole run takes 15–25 minutes; run it in the background.

Its page list, boot and tab helpers live in `tests/playwright/survey-pages.ts`,
shared with `column-scroll-pages.spec.ts`: part of `test:e2e`, it walks the
same pages and every tab at 1920×1080 and fails when a box shared by
side-by-side columns scrolls as one (`docs/ui-rules.md`, "Each column scrolls
on its own").

## Seeing the real app

The mocked suite proves the UI logic. To see the actual desktop app, the
project's own visual pass drives the running dev app over WebView2's CDP port
and screenshots every screen:

```powershell
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = "--remote-debugging-port=9333"
npm run tauri dev
node dev/visual-pass.mjs <outDir> 9333   # prints one PNG per screen + console errors
```

A blank frame or a non-zero console-error count is a failed pass. Use it after
any change to shared rendering (cards, tables, icons, the effect/state shape of
a screen) — the mocked suite cannot see layout.

The Routine page has a layout pass of its own on the mocked backend: every
state a run goes through (list read, team picker, saved teams, battle,
waiting, ended, the log), Classic and Tag Team, short and long names, each
at the default window (1100×750) and at 1920×1080. Beside each PNG it writes
what scrolls and which text is cut. A run is frozen in a state by a call
that does not answer in time.

```powershell
$env:ROUTINE_SHOTS = "1"; $env:ROUTINE_SHOTS_DIR = "<outDir>"
npx playwright test routine-layout-shots
```

Run it before and after a layout change and compare the pictures; an
ordinary `test:e2e` skips it.

The Optimizer page has the same kind of pass, on the made-up demo account
(`demo-account.ts`): a single champion, a team of five (subject strip, team
bar, Team tab), and the run queue empty, with one team waiting, with a team
running (frozen by a search that does not answer), with a finished team
(kept pieces, member rows with their presses) and with a 30+ character team
and champion name. Each state is named by state and size, at 1100×750 and
1920×1080, with the same scroll/cut note beside it. A task that changes what
the Optimizer shows adds its states to the spec and runs it before and after.

```powershell
$env:OPTIMIZER_SHOTS = "1"; $env:OPTIMIZER_SHOTS_DIR = "<outDir>"
npx playwright test optimizer-layout-shots --project=chromium
```

The "?" manuals are also the page chapters of the user guide, where they stand
without pictures: run `npm run gen:guide` after a change to one, and
`npm run gen:guide -- --print farm` to read one that way.

They have their own check in the ordinary suite
(`page-manuals.spec.ts`): it opens every manual and every tab, and fails on a
section without a picture or on a control the text names that has no number on
its picture. A control that is deliberately not on the picture goes in the
section's `elsewhere` list. To look at the result, save a picture of each tab:

```powershell
$env:MANUAL_SHOTS = "<outDir>"
npx playwright test page-manuals --project=chromium
```

## Debugging with someone else's account

A tester's account is a file. The store (`%APPDATA%\ruestmeister\index.db`) keys
every table except `stage_tuning` by `account_id`, so a second account is extra
rows rather than a migration — theirs can sit beside yours and the app's
account picker shows both. The Optimizer works offline from the store, so their
champions run here without their game.

The way in is the app's own: they click Export beside the account in the
account menu, you import the zip in yours (`docs/user-guide.md`, "Send an
account to someone"; `src-tauri/src/accountfile.rs`). It brings their CPU, their
optimizer settings, their logs and their note along, and holds no key. The
import dialog shows how long and on how many cores their Optimizer ran: set
yours alike to see what they saw.

For an app from before the export, ask them to close it and send `%APPDATA%\ruestmeister\index.db`, nothing
else: `config.toml` beside it can hold their keys (agent access, the chat's API).

Then merge the account you want by script, with the app CLOSED (it holds the store open):

```
node scripts/merge-account.mjs --list <donor.db>              # which accounts, how many rows
node scripts/merge-account.mjs <donor.db> <accountId>         # dry run, writes nothing
node scripts/merge-account.mjs <donor.db> <accountId> --apply # backs up index.db first
```

Only rows carrying that `account_id` move; a donor table or column this
revision doesn't know is reported and skipped rather than guessed at.

When a champion's numbers look wrong — two copies of one champion scoring a
config a factor apart is the classic shape — check the stored sheet she is
being scored on before the optimizer. The sync reuses captured sheets while
nothing they were computed from moved, and this prints the row the game
reports now beside the sheet the store holds, with what does not add up:

```
node scripts/store-captures.mjs                    # summary for the most recent account
node scripts/store-captures.mjs --name Taras       # every champion of that name, in detail
node scripts/store-captures.mjs --stale            # only champions whose sheet is not theirs
```

Read-only, fine beside the running app, and works on a merged donor account
too (`--account <um-id>`).

To reproduce one champion's result headlessly — the same pool, potentials and
search the Optimize button runs:

```
cargo run -p optimizer --release --example store_run -- <accountId> <championId> [capSeconds]
```

`dump=<file>` freezes the run inputs into a permanent fixture
(`crates/optimizer/cases/`) so the case outlives their gear changing.

Their data is theirs: keep the donor out of the repo (a `Case` dump is what a
fixture commits, never the store), and delete it when the debugging is done.
