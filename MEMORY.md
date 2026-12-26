# MEMORY

Durable knowledge an agent needs that the code, `CLAUDE.md` and `docs/` do not
already carry: machine/environment hazards, and the
hard-won lessons behind decisions that look arbitrary from the outside.

**This file is the memory.** It is committed, so every clone and every agent
sees the same thing. Never write project knowledge into a per-clone agent
memory store — other checkouts never see it, and this repo has several.

Rules for what belongs here:

- **Not** what the repo already states. Working agreements live in `CLAUDE.md`,
  open tasks in `docs/BACKLOG.md`, durable game knowledge in `docs/reference/`,
  and history in git. Don't restate them.
- **Not** "what we did" — no changelog, no status. If a fact stops being true,
  edit or delete it.
- Absolute dates, never "recently".
- **Keep `CLAUDE.md` lean** (after Anthropic's advice:
  under 200 lines). A rule a check already enforces, or the code's own comment
  explains, is not added there.

---

## The live game

What an agent may do in a live account is that account owner's to say, in their
own untracked `CLAUDE.local.md`; without a word there, ask.

**The bridge answers on `localhost`, NOT on `127.0.0.1`.** It is an HTTP.sys
listener (so `Get-NetTCPConnection` shows port 42790 owned by pid 4 / `System`,
never by `Raid` — that is the bridge, not a stray service), and its URL prefix
is registered for the `localhost` hostname alone. Any other spelling —
`127.0.0.1`, `[::1]` — gets HTTP.sys's own `400 Bad Request - Invalid Hostname`
page, which reads exactly like "the bridge is down" and has cost a hunt for a
non-existent proxy. So: `http://localhost:42790/...`, always.

**Clear the overlays before probing — this needs NO ask.** Raid stacks ad/offer dialogs on launch
and after some transitions. They shadow `/views` and `/context-inspect`, so a
probe silently reads the ad's context instead of the intended dialog — which
looks exactly like SSOT drift and has sent whole sessions chasing a phantom.
Dismissing one spends nothing and changes no account state, so it is NOT the
kind of "state change" the read-only rule is about — that rule is aimed at
sells/equips/claims and in-game keys. Use `/overlay-close-all`. Stopping to ask
about an offer popup wastes a turn and leaves the screenshot useless.

## Machine hazards

**Build one checkout through one path.** A folder reached through a junction has
two valid spellings; `scripts/vite-realpath.mjs` exists because vite's dep
optimizer straddles both and dev then dies on `Cannot read properties of
undefined (reading 'imports')`.

**Cargo hashes the source path into crate metadata** — which is why the
one-clone-one-path rule above matters beyond tidiness. Building the SAME
workspace through two different spellings of its path puts two builds of every
crate into one `target/`, and the next link fails with ``found crates
(`appconfig` and `appconfig`) with colliding StableCrateId values``. That bit
once (a 6.4 GB rebuild) when a junction gave every file two
spellings. With the clones now on plain paths there is one spelling per clone,
so simply staying inside the clone avoids it.

**Each clone loads its OWN `sfc_engine.dll`, and the choice is frozen for the
process** — so running the app from one clone after rebuilding the engine in
another judges gear with a STALE decision library, silently. `lib_path` prefers
the bundled `resources/sfc_engine.dll` over the submodule build, and
`decide::shared` caches the load in a `OnceLock` for the whole process lifetime:
there is no reload and no warning. The only tell is one line at startup,
`SFC decision library <ver> loaded from <path>` — read the PATH on it, not just
the version, because every clone reports the same version.

That cost an afternoon: SFC's screen sold a piece the app kept,
and the hunt went through the push path, the dynamic overrides and the mythical
bonus before the log showed sessions alternating between
`.win1\target\debug\resources` and `.win2\...` while only `.win2`'s engine had
been rebuilt. `.win1`'s copy was built 13:05 and so predated
SFC `6375e39a` "send a sell file with its overrides already applied" (15:35) —
an engine that CANNOT apply a pushed document's overrides, which is exactly the
symptom that was being chased in the app's own code.

**The version string cannot detect this and neither can the file size**: the two
DLLs were both `1.0.48-dev` and both 2,329,088 bytes, differing only by hash
(`a0f94143…` vs `8c4d41a7…`). Compare the MD5, or the mtime against the
submodule's last `wasm/` commit.

Two symptoms name this rather than a logic bug: the same sellfile decides
differently across app restarts, and the app's keep/sell totals differ from
SFC's own preview of the file it just pushed (the log prints those totals per
upload — `N sell / M keep of T (R rescued)` — so a run whose numbers jump
between pushes of the same file is this, not a rule). Before theorising about
rules, grep the log for that load line and confirm the clone on it is the one
you built in — `npm run sfc-engine:build` in the submodule writes only the
clone you run it from.

The staging itself is not the bug: `scripts/dev-bridge.ps1` rebuilds the engine
and re-stages it into `src-tauri\resources` on every dev start, skipping the
copy only when size and write time both match. What it cannot do is reach
ANOTHER clone's tree. So the stale clone is simply one that has not been
dev-started since the engine changed, and the cure is to start it through
`dev-bridge` (not to hand-copy a DLL between clones). Two ways it still slips
through, both of which only WARN: a running app holds the DLL open so Windows
refuses the overwrite and the previously staged copy survives the run, and a
tree that cannot build one gets a zero-byte stand-in (`lib_path` reads zero
bytes as "no library", so it degrades to the `.hsf` route rather than lying).

**Python on this machine writes CRLF**. `open(p, "w")` in text
mode turns every `\n` into `\r\n` on Windows, and a script that rewrites a
source file that way breaks two checks at once: the format gate fails on
files nobody meant to touch, and `check:wording` stops honouring a
`// wording-allow:` line (the comment no longer matches the line above the
key), so an old exception suddenly reads as a violation. Pass
`newline="\n"` when writing, or `sed -i 's/\r$//'` afterwards.

**npm intermittently truncates large registry responses.** Over roughly 16 MiB
it fails with `invalid json response body … Unterminated string in JSON at
position <N>`. Not the network: Node's own `fetch` returns the complete valid
document (16,610,564 bytes for `playwright`) every time, gzip and identity
alike, while npm stops ~19 KB short. The bug is in npm's fetch/cache stack.
Seen on `playwright`, `eslint-plugin-react-x`, `minimatch`. **Retry** — the
same install that failed repeatedly one hour has gone straight through later;
`npm cache verify` first clears a half-written entry. Pinning an exact version
does not help (npm fetches the full packument regardless). Never hand-write
lock entries from `node_modules` to work around it: that omits every optional
platform binary for other OSes and only breaks for the next person on macOS or
Linux.

**VS Code sets `ELECTRON_RUN_AS_NODE=1`,** and any Plarium Play spawned with it
inherited runs Electron as plain Node, breaking the preloader ("Start nicht
möglich"). This caused every early autonomous-launch failure. Strip it before
launching; `autopilot` does so defensively.

**Playwright's preview port is derived from the CHECKOUT PATH,** so clones run
their suites at the same time without colliding — no env var to remember.
`playwright.config.ts` hashes `process.cwd()` into 1430–1929 (same tree, same
port every run, so a stuck server stays recognisable) and, if that port is
occupied anyway, steps to the next free one. `reuseExistingServer` stays false
on purpose — a server from another tree would serve the wrong bundle.
`PLAYWRIGHT_PORT=1437 npx playwright test …` still pins a run by hand.

The trap if that code is ever reworked: Playwright evaluates the config once
per WORKER as well as in the runner, so the port must be decided once and
pinned (the config writes it back into `PLAYWRIGHT_PORT`). Probing afresh in
each worker finds the port vite just took, steps past it, and every spec dies
on ERR_CONNECTION_REFUSED against a port nothing serves.

**`core.autocrlf=true` on a clone leaves stray CRLF working copies, and the
build's format gate then fails on files nobody touched.** Seen on
`.win2`: `npm run build:app` died
on `scripts/vite-realpath.mjs` (prettier) and two `gamebridge/src/*.cs`
(dotnet format ENDOFLINE) — all clean in git, all CRLF on disk.
`git ls-files --eol | awk '$2=="w/crlf"'` lists them; `sed -i 's/\r$//'` on
the flagged source files fixes it with no content diff (`git diff` stays
empty). Also seen the same day: `node_modules` missing prettier although
`package.json` declares it — `npm install` restores it.

## Lessons that are not obvious from the code

**A dev stand-in that merely EXISTS can shadow the real artifact**.
`scripts/dev-bridge.ps1` stages a 0-byte `sfc_engine.dll`
because cargo refuses to build without the bundle resource. `lib_path` then
picked it over the real 2.2 MB build in the submodule, because it tested
`exists()` — so the app announced no `SfcFileAsSellfile`, SFC correctly sent a
compiled `.hsf`, and the push failed with "unknown method". The creator's HTML
stand-in carries a marker comment for exactly this reason; a library cannot,
so ZERO BYTES is its marker. `dev-bridge.ps1` now stages the real library when
it has been built, and the empty file only when it has not.

**A `.hsf` cannot express a safeguard rescue, and the difference is real
gear**. SFC's `cleanHsfForExport` strips the
`__source: "safeguards"` marker, so on the `.hsf` route a piece a Safeguard
rescued from a selling rule is indistinguishable from one nothing protected.
Measured with the real `lategame.sfc` preset against SFC's captured parity
vault: **4 of 34 pieces (12%) are rescued**, out of 598 safeguard rules in a
35,505-rule merged set. Every one of them reads as SELL on a `.hsf`. That is
why the app asks for the `.sfc` document instead whenever SFC's decision
library is loaded — not for a nicer label.

**The engine's deciding channel is `first_match`, not
`first_non_excluded_match`**. The evaluator PROMOTES a safeguard
keep-override into `first_match` and leaves `first_non_excluded_match` on the
sell rule that lost — the latter is the BASELINE ("what the sellfile says
without the safeguards"), which is the pair SFC's own `App.tsx` reads as
match/baseMatch. Resolving it the other way round reports SELL for every
rescued piece. It is INVISIBLE on a `.hsf`, where no rule can be a
keep-override source at all, so the bug sat in `apply.rs` unnoticed and would
have gone live the moment a `.sfc` was judged. Pinned by
`a_safeguard_rescue_decides_the_verdict`.

**Several dungeons ROTATE BY DAY OF WEEK, so a live probe of them proves less
than it looks.** The five Potion Keeps (Void/Spirit/Magic/Force/Arcane) and the
four Iron Twins affinities open on a weekly schedule; the elemental bosses
(Dragon, Ice Golem, Fire Knight, Spider, Minotaur) are always open. Faction Wars
is the same shape of constraint — 2-3 factions a day, 3 on Fridays — through a
different door (`navigation.battleModeRoutes.factionWars`, never
`OpenDungeonOfType`).

The trap: opening a CLOSED region still reaches the dungeon map and still lists
that region's own stage ids, so "it opened and the ids matched the corpus" is
NOT evidence the dungeon is enterable. In one probe all four Iron Twins
affinities were probed this way and passed; only one could actually have been
open that day (verified on the game's own screen: Iron Twins showed "8h 21m"
while a neighbouring keep read "Opens this Monday"). When a probe covers
schedule-gated content, say which day it ran and what that does NOT establish.

Availability is NOT guessed offline. The Iron Twins step reads it from the
game's own static data (each region's `OpenDays`, SSOT
`keyLegs._ironTwinsComment`) on the UTC day; nothing else models it. If
it ever must be, `DungeonsDialogContext` carries `_isDoubleAscend`,
`_regionInfo`, `_selectedDifficulty` and `SetCurrentDungeonsDialogRegion`.

**A fight you start will play ITSELF unless you turn Auto off INSIDE it**
(they called it before the evidence did). There are two
different settings and only the second decides:

- the picker's auto checkbox, per mode and inconsistent (Spider's Den has only
  `_autoClimbCheckbox` and no auto-battle box at all; Hydra has both an
  auto-battle box AND a quick-battle box), and
- `BattleHUD.State.IsAutoBattle`, a REMEMBERED client setting that survives
  from the previous fight whatever the checkbox said.

Measured: starting Spider's Den Hard 6 with the picker box verifiably off came
up `IsAutoBattle=1` and auto-played to VICTORY in 3 turns / 11 seconds. Twice,
before the cause was understood — and it does not fail loudly, it just looks
like a driver that never ran. So: poll for the flag to become READABLE (the
state object exists ~150 ms before the flag is on it, and a read in that gap
lies "auto is off"), then toggle `ChangeModeHit` until it reads 0.
`autopilot::battle_drive::{wait_for_hud, ensure_manual}` are exactly that.

Worse on Hydra: its quick-battle box defaults ON, and with it there is no
battle at all — `StartBattleClick` returns a result overlay directly. Its
`OnDiscardResultPressed` throws that away WITHOUT spending the key (used
successfully); `OnSaveResultPressed` commits. Clear the box with the
checkbox's own zero-arg `OnToggleClicked` and read `get_Active` back.

**Clearing them all is ONE call, and it already existed.**
`heroes_selection::apply_run_mode(link, dialog, RunMode::Half)` clears every
play-itself box for whatever picker is open; `dungeon::start_battle` now goes
through it and then puts the fight into manual itself. The lesson is the
finding, not the code: that helper sat written, correct and with ZERO callers
while two separate per-mode checkbox lists were built beside it — and a
session was spent re-deriving `OnToggleClicked` live that the SSOT had already
recorded as working. Grep the SSOT and the crate for a surface before probing
the game for it.

**A game command applies LOCALLY FIRST, so reading the model back proves what
the client guessed, not what the server allowed.** Learned driving
`BulkActivateArtifactCmd`: the equip map showed all five slots changed, the
bridge confirmed every one of them, and the run reported success — and the
server had refused the whole thing. It surfaced only as the game's generic
"currently experiencing some issues" box, and a relaunch showed the account
still wearing the old build. The client was left inconsistent in a way no
amount of waiting repaired (the displaced pieces vanished from the artifact
storage entirely, out of the game's OWN gear list too, until restart).

So, when probing any command that writes:

- **A read-back is not a verdict.** Confirming against the local model is
  necessary, not sufficient — that is what the walk's per-step confirm has
  always been, and it happens to be safe there only because each command is
  small and independently retried.
- **RELAUNCH to learn the truth.** Killing and re-injecting the client forces
  a fresh sync, and the state that comes back is the server's. It is the only
  cheap oracle we have; budget one per experiment that writes.
- **Watch for the error box** (`node scripts/message-box.mjs`) after any
  write-probe — it is often the ONLY sign of a rejection, it stacks silently,
  and `/views` shows it only as a `MessageBoxes` container entry. Dismiss with
  Continue: Support would report a fault our own write caused.
- **The game answers some refusals with a TOAST, which `/views` cannot see.**
  A UI call that "did nothing" may in fact have been answered: once a
  Doom Tower floor click drew an auto-closing "clear floor 1 first" alert that
  the user watched happen while every probe read as silence. It is not a
  `[DV]`/`[OV]` dialog and not a MessageBox. So before concluding a call was
  ignored, take a screenshot DURING it or ask the user what the screen said —
  "no dialog appeared" is not evidence the game did nothing.
- **After that error box, RESTART — do not dismiss and carry on**.
  The client is left in a poisoned state that looks fine:
  Continue closes the box, `/status` reads healthy and `/views` looks normal,
  so it invites you to keep probing on a session the server has already
  desynced from. `npm run bridge:inject`. The relaunch doubles as the honest
  oracle for what the server actually kept.

**Equip speed is the game's command pipeline, not our pauses — do not tune
them again.** Measured over hundreds of live champion equips, each
experiment checked by a relaunch: every equip command costs ~0.45 s, and the
client runs them one after another. Setting the bridge's `SettleMs` to 0 bought
nothing (the pause hides behind the queue), and firing every
`DeactivateArtifactsCmd` of a build before awaiting any bought nothing either —
the clear phase still took ~0.4 s per champion involved. Neither lost a
command. The only lever left is FEWER commands, which is what `EquipBatch`
does (clears grouped by owner across a wave): ~20 % on a real team swap, and
nothing a further batch could add. Its confirm window grows with the wave,
because queued commands land one by one — a single command's 8 s window gave
up on most of a few dozen activates. The big cost was ours: a store refresh after every
champion (~4 s each).

**GAME ART: never conclude "the asset does not exist" from `/assets?q=`, and
never match a bundle by its full name.** Cost the user two corrections in one
session — first searching `/assets?q=3000000` for relic art,
finding nothing, and concluding the sprites were absent; then, once pointed at
bundles, still expecting an unversioned bundle name. Both rules are already
written down in `docs/reference/data/asset-icons.md` — the failure was not
reading them before theorising.

The two doors, in order:

1. **`/bundles`** — what the client has loaded. Bundle names carry a REVISION
   suffix (`RelicIcons_1`, `HeroAvatars_29`, `FuseAvatarsLocal`), so match a
   bundle by its STEM, never `=== name`.
2. **`/bundle-assets?bundle=<name>`** — the asset PATHS inside it. This is what
   reveals a family's naming convention, and it is the ONLY reliable way to
   learn one.

`/assets?q=` only sees sprites already INSTANTIATED in memory. A miss there
means "not drawn yet", never "does not exist" — and asset bundles load lazily
per screen, so a fresh client has almost nothing.

Do not assume a family is keyed the way a neighbouring family is. Measured:
relics are keyed by their own type id (`UI/RelicIcons/83`) while
blessings are keyed by their enum KEY (`UI/BlessingIcons/Necromancy`) — and
NEITHER is named after its grant skill, which is what the mastery convention
suggested and what had silently left every blessing icon showing initials since
the feature shipped. Check the bundle listing, then write the convention into
the SSOT `icons` section.

**A family can have MORE THAN ONE art, and the difference is framing, not
size.** A blessing ships `UI/BlessingIcons/<key>` (the bare emblem, a full
scene with its own background) AND `UI/SmallBlessingIcons/<key>` (a flat glyph
with the game's frame, for a champion PORTRAIT). Measured: 47x64 vs
28x46, different aspect, not a rescale — CSS-shrinking the first can never
produce the second, and doing so is what made our portrait badges look wrong.
Before wiring one sprite, list the bundle and look for a `Small*`/`*_big`
sibling. Elements ship the same way (`force` + `force_big`).

**CHAMPION AVATARS have THREE conventions, and the third is not servable
today.** Chasing Ronda (7360) live — she renders on screen while
every documented route misses:
1. bundle asset `HeroAvatars/{id}` (most champions),
2. instantiated sub-sprite `{id}_avatar` (special acquisition, e.g. Duhr 6480),
3. **a per-champion SpriteAtlas whose TEXTURE is named
   `sactx-…-{baseId}_Spriteatlas-{hash}`** — loaded only while the game is
   DRAWING that champion, and a `Texture2D` rather than a named `Sprite`, so
   `/icon-by-name` (Sprite-only) cannot see it and no bundle lists `{id}`.

So a champion being VISIBLE on screen does not mean her art is reachable —
check `/assets?type=Texture2D&q=<baseId>` before concluding anything. Related:
`HeroAvatarsLocal` carries the 9xx twins' BOSS ids (21010..21120) but no bundle
carries their CHAMPION ids (910..990). This is why champion art comes from the
local pack or the installed game's files instead of being resolved live.

**SFC's asset pack already has the whole champion set, and it is keyed by the
ART's id, not the hero id.** That single fact explains the entire Ronda hunt: those champions
were never missing, only keyed differently — so a long RE dig into atlases and
on-disk bundles was solving the wrong problem. `scripts/sync-champ-icons.mjs`
fills gaps from the pack's `ico/champs/*.webp` (located through `scripts/sfc-checkout.mjs`) and closed 225 of the 226
in one run. **Check the SFC library FIRST when champion art seems unreachable.**



**Loading an AssetBundle from disk does NOT work under this interop, and
mounting many at once KILLS the client.** Measured while trying to
reach the 226 champion avatars whose bundles the client never mounts. The whole
set is cached on disk (`…\raid-shadow-legends\resources\<Bundle>_<ver>\<hash>\__data`),
so this looked like a five-minute win. It is not:
- `AssetBundle.LoadFromFile(path)` AND `LoadFromFile(path, crc, offset)` both
  bind a `ReadOnlySpan` overload the interop cannot marshal ("Method not found:
  `Il2CppSystem.ReadOnlySpan\`1.GetPinnableReference`").
- `LoadFromMemory(Il2CppStructArray<byte>)` dies to the il2cpp GC while the
  ~0.5 MB array is filled — even held with `GC.KeepAlive`.
- Mounting all 34 in one pass CRASHED the game outright.

So: a bundle-mount attempt drips ONE bundle at a time (`--mount N`, default 0),
and anything that copies a big buffer into Il2Cpp memory needs the pinned
il2cpp-level invoke shape `Il2CppUi` uses, not the convenience wrapper.

**The `UnityEngine.UIElementsModule` preload warning at inject is BENIGN —
leave it.** BepInEx logs one `Failed to preload …\interop\
UnityEngine.UIElementsModule.dll — FileNotFoundException` per startup and then
comes up entirely healthy. Investigated, and every tidy explanation
is wrong: the file is not stale (all 144 interop assemblies share one
generation tag for Unity 6000.3.18) and its identity is correct; it is not a
name collision with `unity-libs` (all 78 of those collide and 77 load fine);
and it is not the self-reference (17 interop assemblies reference their own
name, 16 load fine). It is a preload-ORDER artifact — BepInEx calls
`Assembly.Load(<simple name>)`, and for this one name the binding lands on the
2.4 MB `unity-libs` copy instead of the 672 kB interop one.

**Do NOT "fix" it by dropping the file**, which is the obvious move and is
wrong: `UnityEngine.HierarchyModule` and `UnityEngine.VectorGraphicsModule`
both reference it, so removing it trades one cosmetic warning for a real broken
binding. Nothing we do needs UI Toolkit anyway — the game's UI is uGUI and the
walker addresses `UIManager/Canvas (Ui Root)`.

**A battle start that hangs on the spinner is a leaked user lock.** The game
log (`<game build>/log.txt`) says `Possible deadlock on user guard opening`
and `User lock timeout`; its GuardTracker prints WHEN the holder took the
lock, so match that instant against the app log to find the call. The one
known cause: a game `UserGuard` built with the bridge's `new:` spec — its
ctor takes the lock and nothing disposes it. Use `use:` (SSOT
`navigation.transitions._guardTypeComment`). Cost a day of "the Clan Boss
quick battle is broken" before the game log was read; the
stuck lock only clears with a game restart (`npm run bridge:inject`).

**The game dying mid-session is usually the BUILD, not your probe.**
`scripts/dev-bridge.ps1` is tauri's `beforeDevCommand` (`npm run tauri dev` →
`npm run dev:bridge && npm run dev`). It is not a file watcher — it runs once
per dev start and compares timestamps: if any bridge source is newer than its
build marker it **force-stops `Raid`, `PlariumPlay` and `PlariumPlay.NetHost`**
to free the locked DLLs, then rebuilds and re-syncs the plugin. The watched set
is `gamebridge/*.cs`, `clrhost-loader`, `crates/clrhost-payload`,
`crates/injector` — **and `shared/game-surface.json`** (line ~95).

So an SSOT edit does not kill the game by itself; it ARMS the kill, and the
next `tauri dev` (or anything else starting the app) collects it. The death
therefore lands minutes after the edit, with no relation to whatever was
probed last — which is exactly what it looks like. Cost an investigation:
a `Formations` walk was blamed and was innocent.

A Rust edit does NOT need the game restarted — only a plugin or SSOT change
does. It used to kill it anyway: `tauri dev` restarts the app with a console
Ctrl+Break to the app's process group (`GenerateConsoleCtrlEvent`), and a game
the app had cold-started inherited that group through the PlariumPlay
launcher, so it died with the old app and the new one cold-started it again.
`spawn_launcher` now starts the launcher detached in its own group; an app-started game kept its pid across a
rebuild. If a game still dies on a Rust edit, look for another spawn of ours
without those flags.
Re-checked: four Rust-only rebuilds in a row kept an
`bridge:inject`-started game alive, and every kill followed an
SSOT edit — the two "Rust-only" kills reported earlier were most
likely SSOT edits too. Treat a kill after a pure Rust edit as news.
News: an edit to `crates/autopilot/examples/battle_shadow.rs`
alone (no SSOT, no plugin) restarted `tauri dev`, and the game died with
the old app inside a Doom Tower fight; the new app cold-started it again.
So while the app runs under `tauri dev`, do not edit anything under
`crates/` mid-probe, not even an example.

Expect to re-inject (`npm run bridge:inject`) after an SSOT edit if the bridge
is still needed. And before writing any new crash-safety rule into
`battle-engine.md`, rule this out — a false hazard there makes future work
avoid a safe read forever.

**Double-hooking `il2cpp_runtime_invoke` overflows the stack and kills the
game.** BepInEx already owns a detour there; the late-load shim *disposes* it
and installs a single clean one. Adding a second makes `_orig` re-enter the
hook. This crashed the game before it was understood — never add a parallel
detour.

**Late injection must preload the interop assemblies.** BepInEx's real trigger
calls `Il2CppInteropManager.PreloadInteropAssemblies()` immediately before
`Instance.Execute()`. A shim that calls `Execute()` directly skips it, so the
game's own types are never loaded, `AppModel` resolves null, and every model
read fails with "no active session" — while the bridge otherwise looks healthy.
The `/debug-session` endpoint exists to diagnose exactly this; keep it.

**A red `game:verify` is not necessarily game drift.** A STALE INJECTED PLUGIN
produces identical reds. Re-run `bridge:inject` before
touching `game-surface.json`.

**An in-game language switch is a `game:refresh` event.** The checked-in
corpora carry the client language of their dump, and an account re-sync never
touches them.

**Dispatching a command for an unavailable feature throws and pops an in-game
error dialog** (e.g. clan check-in with no clan). Every task declares a
precondition; that is why, not defensive habit.

**The lazy `.All` IEnumerable does not reflect safely under IL2CPP.** Use the
vault List (Count + indexer) plus the equipped map and `One(id)`.

**Never let a command build its arguments from defaults** — constructing a game
command with placeholder args crashes the client. Pass real values or use the
zero-arg constructor.

**Sell semantics: no match means KEEP.** A user correction — never sell gear a
sellfile did not explicitly call out. Real `.hsf` files encode "sell the rest"
as an explicit trailing catch-all, so no-match only arises for partial or
hand-written files.

**A sellfile rule's `LVLForCheck` is matched by EXACT equality, and gear
levels must be SNAPPED to a milestone before they meet it**. The
`.hsf` format has no "level ≥ N": a rule carries one `LVLForCheck`, and real
exports only ever use `{0, 4, 8, 12, 16}` plus the `99` "any" sentinel.
SFC's importer snaps every live level to the nearest of those
(`coerceGearInspectorLevel`, ties going DOWN) before evaluating, so a +9 piece
is judged as +8. We passed the raw level to the engine, so every off-milestone
piece — levels 1-3, 5-7, 9-11, 13-15, a large share of any vault — matched NO
level rule, fell through to "nothing matched", and was silently kept while SFC
sold it. This is the failure mode to suspect whenever our keep/sell disagrees
with SFC's on the same sellfile: the divergence is almost never in the rule
engine (we link SFC's own crate) but in the NORMALIZATION either side of it.
Compare `crates/sfclink/src/apply.rs::to_eval_item` against SFC's
`gearDbNormalizer.ts` field by field before suspecting anything else.

**A setless ACCESSORY is set `-99`, not 0** (`ACCESSORY_NO_SET_ID`) —
the fourth normalization divergence, and the one the user
spotted as "the spider accessories". "No set" is a real KIND of
ring/amulet/banner (those predating accessory sets), so SFC's `determineSet`
gives it a sentinel id and rules name that id: the reference sellfile has 397
rules naming `-99` and NONE naming 0. Sent as a raw 0, every
setless accessory matched no set rule and fell through to "kept by default". ARMOUR keeps a plain 0 — it is
genuinely setless rather than a kind of its own, and promoting it would hand
every setless chestplate to the accessory rules. The `-99` is how the ENGINE
is asked; the verdict still reports the piece's real set for display.

**SFC's accessory faction map has exactly one alias: code 4 → faction 13**
(`ACCESSORY_FACTION_BY_CODE`), unknown codes meaning "any" (0). Mirrored in
`faction_for`. Latent today: no gear or sellfile seen uses code 4, so it is a trap disarmed rather
than a verdict changed.

**Stats must be ROUNDED the way SFC rounds them before a rule threshold sees
them** — this was the real cause of the keep/sell disagreement,
and the level snapping above was not. The game stores stats in 32.32 fixed
point, so a substat the game's UI and SFC both call "12" decodes to
`11.999999964609742`. Measured on a real vault: **44% of the
substats** are non-integral like this, and each one silently
failed a `>= 12` rule. SFC's importer rounds at import (`roundStatValue`:
flat HP/ATK/DEF and SPD/RES/ACC to an INTEGER, percent stats to 2 decimals,
each component rounded separately then the sum rounded again in
`buildSubValueMap`), so its engine only ever sees clean values. Against a
real sellfile about 25% of the vault was being condemned by float noise. Whenever a
threshold looks "off by nothing", suspect the rounding, not the rule.

**Sellfiles are filed per account, and a mismatch is never REFUSED** — the
design and its history live in `docs/sfc-integration.md` ("The retained
sellfile is PERSISTED, one PER ACCOUNT") and `crates/sfclink/src/verdicts.rs`.
The reason worth keeping here: a tag that could only refuse left the Gear
filters disarmed on every account switch until the user exported again, which
is why lookup-by-account replaced comparison-and-reject.

**The deciding match is `first_non_excluded_match ?? first_match`**, never
`first_match` alone — SFC resolves it that way in both `ruleEval.ts` and the
engine's own `resolved_first_non_excluded.or(first_match)`. Moot for a stock
`.hsf` (the `__source: "safeguards"` marker that opens the keep-override
channel does not survive export), so it changes no verdict today, but reading
one field where SFC reads two is a trap left armed for whenever safeguard
provenance does start crossing the wire.

**`Tokens` is not obviously the classic-arena token** — it barely moved across a
fight (9.04 → 8.94). Confirm before using any resource as a loop stop condition.

**A freshly injected plugin can be the app's STALE copy, and it looks like a
missing route** (a hook the bundle's DLL carried answered
`unknown endpoint`). The payload builds CoreCLR's trusted-assembly list from
`%TEMP%\ruestmeister-loaderdir.txt`, and the APP (`autopilot::launcher`) rewrites
that pointer to its own `target\debug\resources` the moment it sees the
bridge down — a folder that also holds a copy of `ruestmeister_GameBridge.dll`
for deployment. A TPA entry wins assembly resolution by simple name over
`BepInEx\plugins\`, so the game ran whatever the app had staged, however
old. `bridge:inject` writes the pointer to `clrhost-loader\out` and the app
overwrites it seconds later; which one the payload read is a race. The
payload now drops the plugin DLL from that list (`crates/clrhost-payload`),
so the plugin can only ever come from the bundle. If a new route ever reads
as unknown again: `Get-Process Raid | % Modules` names the DLL's real path.

**React's DEVELOPMENT build is why the Battle screen OOMed**:
it writes one `performance.measure` per component render for
DevTools' component track, the browser's User Timing buffer is unbounded,
and the Battle page re-renders enough to add ~38,000 entries per 10 s — the
renderer reached 5 GB with the JS heap flat at ~300 MB, which is why every
heap-side theory came up empty. `main.tsx` empties the buffer every 10 s.
The render rate itself is a separate, open problem (BACKLOG).

**`bridge:inject` while the APP is up is a race the app usually wins, and its
attach yields a SILENT bridge** (three times). The app watches
for "Raid.exe running, bridge offline" and attaches its own payload one
second after the window is up — before the script's own settle — so the
script's payload fails `coreclr_initialize` (hr=0x80131022, already
initialized) and the app-injected CLR logs `Error loading [ruestmeister Game
Bridge]: Assembly with same name is already loaded` in `LogOutput.log`
(BepInEx disk logging is off in the bundle by default; turn `[Logging.Disk]
Enabled` on in `bridge-runtime\BepInEx\config\BepInEx.cfg` to see it — a
dev-build app leaves that file alone). After attaching, the app polls ~150 s
without acting again, and a relaunch inside that window comes up clean: run
`bridge:inject` TWICE back to back, or close the app first. The root cause
(what the app's attach loads twice) is open.

**A game crash's evidence is gone at the next start unless it is copied
first.** A native crash under a bridge hook leaves the managed stack in
BepInEx's `ErrorLog.log` and a minidump in
`%LOCALAPPDATA%\CrashDumps\Raid.exe.<pid>.dmp`. The dump stays; the error
log is OVERWRITTEN by the next game start, and a dump without it cannot be
tied to a hook. Copy `ErrorLog.log` beside the dump before relaunching.

**Injecting the payload TWICE into one game process does nothing, silently.**
`LoadLibraryW` on an already-loaded DLL only bumps its refcount — `DllMain`
does not run again — so a game that was injected once can never be injected
again for the life of that process. This is why "Attach to running game"
appeared broken for so long: the app restarting does not unload the payload
from `Raid.exe`, so the second attach injected nothing and then polled a dead
port for the full 150 s before blaming the bridge. `injector::has_module` is
the check that makes this answerable; the only real cure is restarting the
game. Never diagnose a silent bridge by injecting again.

**The bundle is SHARED between every clone on this machine.** All of
`.master`, `.win1` and `.win2` deploy into the same
`%LOCALAPPDATA%\ruestmeister\bridge-runtime`, so "is the installed plugin ours?"
cannot be answered from our own build alone — a sibling may have written it
minutes ago. `ruestmeister-bridge.json` (see `autopilot::bridge_stamp`) records
version + fingerprint + build time + which checkout wrote it, and the ordering
rule that matters is the last one: clones share a workspace version, so BUILD
TIME is the only honest tiebreaker between them. Getting this wrong means one
window silently reverting another's plugin, which presents as a game bug.

- **Bridge cost is round-trips, not bytes**. Every game call hops
  onto Unity's main thread and is drained once per `Update()` under a frame
  budget (`BridgePump`), so nine small reads cost nine frames however little
  they return. Making a payload smaller buys nothing; the only two levers are
  batching into one hop and not asking at all. The optimizer's per-champion
  capture was ~9 sequential calls (~14 for a Mythical) on every pick until it
  learned to fingerprint - see `capture_fingerprint` in `store.rs`.
  A second drain in `LateUpdate` was tried and gained nothing:
  still exactly one dependent hop per frame at 240 fps, because the next
  request is back only after LateUpdate ran. Fewer hops is the lever, not more
  drains. And `/pump-stats` `frames` counts frames that DID work, not the
  frame rate - read `UnityEngine.Time.get_frameCount` for that.
  The same holds for a mastery re-spec: the learned ids ride the roster row
  (`ChampionReader`), so the row moves and `capture_inputs` re-captures her.
  Never replace that with a probe sweep per sync: the sync polls every few
  seconds, and a large account costs ~27 extra round-trips each time.

- **A play-ahead by a plan stays slower than Auto, on purpose**.
  Measured on Doom Tower 89 Hard (the `play ahead: …` line in
  ruestmeister.log splits it): the plan decides in ~1 ms all told and the board's
  way to the webview is ~5 ms a turn of ours; the rest is the game reading
  the whole board on each turn of ours. Three ways to cut it were weighed
  and turned down. Handing over only the fields the plan's conditions name
  can drop a field a condition needs without a word. Skipping the hand-over
  for a unit no step fires for still owes every move its board. Reading the
  board in the move's own request (~15 %) leaves that move's row one stand
  late, so the row the plan's choice and its cast count are credited to
  shifts unless every exit of the loop collects it — a quiet way to make a
  plan miscount its own casts.

- **Cheap reads before searches, and the debounce is what orders them**
  The optimizer page fires four background fetches per champion
  selection. Three are synchronous store reads Rust-side (`pool_preview`,
  `skill_profile`, `effect_rows`) and draw the champion's skills and her
  target; the fourth (`stat_ceilings`) is `spawn_blocking` and runs eight stat
  ghost searches plus a time-capped eHP ghost. Issued together the SEARCH went
  first and the user waited on the wrong thing. Effect declaration order does
  not decide this once every debounce is zero - the ceiling scan carries an
  explicit floor (`CEILINGS_YIELD_MS`) so the reads are always issued first.

- **Decode both sides of a comparison against the SAME base**.
  `mergeSettings` fills unstated fields from a base, and the optimizer had two:
  a saved run decoded against a bare `defaultSettings()`, the live settings
  built from `defaultSettings(enemyDefaults(config))`. Eight fields NOBODY had
  edited then differed, and the Results tab claimed "the settings changed since
  this run" on essentially every restored run. The trap generalises: any
  "has this moved since?" over a decoded object compares decoders unless both
  sides go through one door - `settingsDiffer` is that door now. Watch the
  ordering too, since `config` loads asynchronously: decoding before it lands
  reintroduces the same split.

- **Teams and the Optimizer — the standing rules,
  and why each looks like a reversal but is not:**
  · A team born on the Optimizer is seeded with what its members wear at
  the press, and the "Save each winner" switch stays OFF. Not a reversal of
  an earlier call ("a run must not rewrite recorded gear unless asked"): the
  complaint was an ad-hoc team landing on the Teams page with NO champion
  in it (`entries: {}`) — the seed was wanted, not the switch. Both halves
  of a membership (`entries` for the Teams page, `plan.members` for the
  queue) move together through `withTeamMembers`; never write one without
  the other.
  · Drafts the Optimizer stores are UNNAMED teams that EXPIRE: the newest
  `optimizer.unnamed_teams_kept` idle ones stay (user picked 10, min 0,
  Settings screen), swept when the next one is stored; one in the queue, on
  screen or worn by a team never expires, and naming it keeps it for
  good. Chosen OVER "lock the team while the Optimizer holds it": the
  subject persists, so "held" would have been forever.
  · A membership edit in the Optimizer never changes a NAMED team — it
  forks to the draft, and Optimize stores that as an unnamed team beside
  it; an UNNAMED team and the draft take the edit in place. The Teams
  page's Add/Remove are how a named team changes. (Forking EVERY edit, the
  behaviour before, made a second unnamed team per tweak — "fine, it just
  wasn't consistent".)
  · Locking a TEAM in EVICTS the locked entries holding its champions (a
  running one is stopped and the queue goes on) instead of refusing — "the
  newer press wins"; a locked SINGLE still refuses. The scratch's own queue
  entry matches by id (a cued scratch becomes a stored team the screen
  moves onto), never by member overlap: overlap took a draft sharing one
  champion with Lizardmen for Lizardmen's re-run.
- **The run rail holds its shape (the "Steady Rail"
  proposal).**
  Two frames only — lean (empty/settled) and active (running, paused, or
  stopped part-way) — switched at queue start and queue settle, never per
  entry, pause, team/single or selection. ONE transport in the queue card
  (Play/Pause · Stop · Finish · Restart, four slots always drawn, inert
  never absent); the Run card is cost rows + press and draws no live block.
  ▶ never resets; ↻ always does and asks only when a done entry holds gear;
  a row's own ↻ is `rerunFrom`. "Continue" retired with that split. One
  `StateMark` for every subject. These REVERSE three earlier calls (Run
  resets a settled queue; Continue beside Run; the Run card owns the live
  readout) — deliberately, do not restore them.

- **The optimizer's cards, one bar and three shared cards.**
  Every settings tab carries ONE bar in the same place — a row above its
  cards, right-aligned: `Preset ▾ · Copy ▾ · Reset` — and no card resets
  anything; the page header keeps the whole-setup pair (Copy ▾ · Reset all).
  The unit a Copy moves is the CARD (`CARD_SCOPES`/`TAB_CARDS` in
  `model.ts`): the dialog opens with the bar's own cards pressed (every card
  from the header), a linked card is offered dead. A tab's preset and Reset
  take the whole tab; the preset slice alone leaves the Gear pool out (pool
  ids are account-specific). The team shares THREE cards through one list,
  `SHARED_CARDS` — Aura & area, Enemy, Gear pool — each with its own link on
  the member; a fourth is one entry plus its slice. This REVERSES the
  earlier "no team-level gear pool" call, deliberately: which pieces a run
  may take is a question about the whole team's gear. The Upgrades flags
  stay the member's own. Everything that aims the Enemy card goes through
  `src/optimizer/enemy.ts` — nothing else writes its place, source, kind or
  caps; the Stats tab's enemy column only NAMES the fight and jumps to the
  card. Area and Dungeon stay STORED (a fight at Nowhere has nothing to
  derive them from) but FOLLOW the place: both controls lock while a place
  is set, live only at Nowhere — chosen over deleting either (F1g's "two
  rows ask a similar question").

## Model decisions the user has ruled on

The words themselves live in `docs/wording.md` (the one wording rule
file); this list holds the decisions about the MODEL behind them.

- **Teams merged into teams**: there is ONE noun, the team —
  champions (owned copies, in field order), where it fights, one battle
  plan, its goal (the fight rules) and the gear it remembers. A fresh team
  fights NOWHERE (no field, no plan, no goal — one Members card) until a
  place is picked; a team of 300 for mass equipping is legitimate. The same team at another difficulty is a Clone.
  The arenas field FOUR champions; tag team arena is three teams of four;
  live arena and Grim Forest bring a POOL (40, 20 on Normal). The Teams page
  has three tabs — Team (where + field + pool + the goal at a glance),
  Battle plan (plan + goal), Gear — and no roster pane: adding champions is
  the Add button or an empty slot, both opening the one champion picker.
  Two Clears in ⋮ empty one half each (battle setup / optimizer setup).
  The team as the fight sees it is a `FieldedTeam` (src/teamFight.ts) — the
  word "lineup" left the identifiers, the catalog and the docs.
- **Where and Enemy are ONE thing** (a custom enemy is
  only what the stage picker cannot offer). So the enemy is ONE document, `EnemyConfig`
  (`damage.enemy`): its `place` (the same `FightPlace` a team's
  `Team.battle.place` holds — still the one store for where a team RUNS,
  laid into a linked member's enemy on the way in and left off a plan's
  shared copy), its `source` (what filled the numbers: the place's whole
  stage or one champion, a `named` numbers enemy, an archived battle, or
  null for hand-typed) and the numbers. Nothing else stores a place or a
  source: `context.place`, `enemySource` and `enemyId` are gone, and the
  store's second step folds them.
  The controls (`src/enemyRow.tsx`) come in two forms. TEAMS PAGE, card
  titled PURPOSE (`EnemyRow`): the kinds with their names — Nowhere, Arena,
  Tag team, Live arena, Misc (no Grim Forest toggle: the picker reaches
  it) — then Pick… (shown for Nowhere and a picked stage; an arena has
  nothing to pick, and its power cap takes the slot), then the place's
  name, ellipsed, never wrapped; the line reserves the cap field's height
  so nothing under it moves. A champion CAN be picked there (it lands on
  `TeamPlan.enemy`; the card writes both halves) but is not displayed —
  that detail is the Optimizer's. OPTIMIZER, card titled Enemy
  (`StageChip`): NO kinds — for the optimizer every kind but a picked stage
  is the same thing (numbers, no line-up), so the stage is ONE chip in the
  same row as the numbers enemies (Squishy, Sturdy, Tanky, the user's own),
  reading "Pick a stage…" until picked and the place's name after (plus the
  double-clicked champion and "(edited)"), ellipsed at the card's width;
  pressed while the numbers are the stage's, and still naming the place,
  unpressed, when a numbers enemy is pressed (a kind of opponent says
  nothing about where, so the place stays). Misc / the chip OPEN the picker
  (a stage is picked, never assumed); the way in lists starred fights
  first; the picker's `aim="stage"` takes the WHOLE STAGE unless a card was
  double-clicked. Editing the place in the Optimizer MOVES where the team
  runs (chosen over a read-only echo).
- **Named enemies are ONE list**: the built-in presets, the
  user's own numbers enemies and starred fights are all `NamedEnemy` in
  `config.enemies` — a placed one re-reads the corpus, a numbers one states
  its fight.
- **Legacy is resolved where data is READ** (the app has
  shipped): every stored document has one loader — the SQLite store on open
  and after a bundle restore (`src-tauri/src/migrations.rs`), the config
  file in `Config::load` (`crates/appconfig/src/migrate.rs`) — and past it
  no decoder tolerates a retired field, no struct carries an alias, no
  solver branch says "legacy". A stored shape changes only together with its
  dated step and a fixture of the old row. The migration for the merge
  lets the OPTIMIZER SIDE win where a team's `fight` and its plan's stage
  disagreed.
- **Retry is one setting on the team**: a count or unlimited, unlimited by
  default; never dots, never a per-task copy.
- **Battle is the fight as a RECORD**: the move list beside
  the board like a chess score, cards that show everything the game holds
  with no toggles (descriptions are hovers, never printed), the sheet for
  the selected champion UNDER the board, your team and the round's enemies
  side by side. The page must fit a 1200-pixel window.
- **Play**: opens the team's place (the stage picker stays),
  fields its champions, starts — and if a fight is already running, any
  place, any champions, it JOINS it and drives the champions the team
  names. The aim stays: its during lane gives up, its at-end lane retries.
- **A team row**, not a strip: place, name, faces, Play,
  Edit, a menu. No rule count, no plan label — "plan · 6 rules" was called
  useless.
- **No bare numeric literal where an enum or named identifier exists**
  A bare `4` hides `Element::Void`, and enum drift becomes
  invisible.


**A fight on Auto with "play ahead after each turn" used to flood the game connection.** Every record growth re-asked a roll-out, each one a FULL replay of the record (one render-thread hop per command), and the asks queued behind each other on the bridge until the live polls — the trial panel above all — ran a boss turn behind (screenshot: two trials done, "0 of 27"). Two things keep it from coming back: the page carries a roll-out forward while its moves played ahead land (`sameMove` in BattlePage.tsx) instead of asking again, and a replay stops between chunks once overtaken (`battle_shadow::cast_while`). If the panel ever lags again, look for a caller that asks per record growth before blaming the reader.

**A given-up clan-boss fight blocks ANOTHER boss until a re-log.** Give up a Chimera, exit its result screen, start a Hydra: the game's error box says `Battle_ParallelInvalidRegion` — and it does so after a fresh game restart too, while the same boss starts again fine. The box's Re-log in button (never Support) clears it; a Hydra started straight after. SSOT `clanBoss._giveUpComment`. So a probe that hops bosses re-logs between them, and a script that meets the box presses Re-log in rather than restarting the game.
The SAME boss refuses too, now and then (Hydra Hard): fights
given up at turn 30 and closed unkept, one after another — about every third
start answered "An error has occurred when trying to start a battle. Please
restart the application" (`heroes_selection` logs `start refused`), and the
app re-logged; the start after the re-log went through. So a probe that
fights a boss over and over budgets for a re-log every few starts and
re-checks that a fight is up rather than trusting the start's answer.
A Grim Forest fight given up BY HAND does the same (a Golden
Goblin on Hard): the same stage started again a few times, then a start
answered `Battle_ParallelInvalidRegion` — through `StartBattle(int[])` the
box, through the picker's button nothing at all — and the open stage asked
"End Battle?" when its picker was closed. Five champions, the start route
and the squad were all ruled out first; an hour went to them. So when a
forest start is refused, ask whether a fight was given up before
suspecting the team.

**In PvP the app shows no more of an opponent than the game's screen does.**
It is the parity rule (`src/providers.ts`), not a bug. The turn order several
turns ahead is the one exception, kept on purpose. An opponent's numbers show a day
after the battle, when they no longer help in a rematch right after it.
