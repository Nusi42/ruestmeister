# Backlog — THE open list

This file is the single home for open tasks. How the working system behaves
lives in code + `docs/reference/` (the game knowledge; start with
`data/battle-engine.md` and `data/battle-hud-context.md`); we keep NO
"what we already did" lists — when a task lands, delete it here (git history
is the archive). Ordering inside each tier is leverage, top first.

A path below that "has not run live" logs one `verify:` line at Info when
it does (release logs keep Info): `grep "verify:"` the app's log, and the
leg log and arena log in the store, before asking for a live test.

- **Freezes after the React Compiler**: aggregate `[busy]`/`[render]` from a
  session with the Routine page open; a ~1.8 s freeze follows each
  "fight archive: stored" line — find the component or effect.
  Context: Dev log lines `[slow call]`, `[busy]`, `[render]`, `[arena leg]`, `[forest leg]`, `[battle run]`, `[best line]`.
- **The damage search past one Demon Lord** (`damageSearch`): measured
  only on one Demon Lord setup over 60 moves (`docs/best-step.md`). Copy
  whole battles (300+ moves) and the World Boss / Hydra against Auto, the
  default (`greedy` 2, `expected`) against `none`, and score a champion
  fallen mid-line by the pace after the fall. A sound
  cut needs an upper estimate of each champion's best cast, setup debuffs
  included (the cut is off: it dropped setup lines).
  Context: Copies measured with `crates/autopilot/examples/measure_copy.rs`.
- **The gear sync across an upgrade** (`ArtifactReader.Index`) has not met
  a live upgrade: after a farm's `upgrade_piece`, no "change list was
  reset" walk. A walk mid-rebuild stores a half vault: guard `artifacts_raw`.
- **A quick run's last extra request**: our move's payloads (`pipe.flush`)
  could ride in the repeated batch — needs `/batch` lines run ONCE before
  the loop, guarded against an older plugin in the shared bundle.
- **Arena pick planning** costs ~1 s of TS after each battle: a new log
  refits the model (`fit` in `src/arenaModel.ts`: the fit plus five
  calibration folds, 250 `fitLogistic` rounds each). Either warm-start the
  folds or refit the calibration less often (judge with `arena:replay`),
  or fit off the main thread.
- **Tag Team's quick result**: ~6 s waitingResult → accepting; its overlay
  has no `_resultIsReady` (`quick_result_up` never reads true) but has
  `_isClosingAllowed` — check read-only whether it may close sooner.
- **Functions the compiler skips** (93: `??=`, `try`/`finally`, computed
  keys; `AppProvider` among them) — rewrite where a hot component is one.
- **Board damage vs hits**: one Hydra copy summed 113.97M of
  `LimitedDamageTaken` against 115.55M of hits by turn 151 (another fight
  matched) — find what takes hits the board does not count.
  Context: Copies measured with `crates/autopilot/examples/measure_copy.rs`.
- **The PvE board model's signs**: `ours.buffs` −0.37, `theirs.alive`
  +0.51, `ours.tm` −0.64, `theirs.ready` +0.20 decide every BEST choice no
  tried move wins or loses — fix the signs, measured on copies.
  Context: Copies measured with `crates/autopilot/examples/measure_copy.rs`.
- **The BEST line looks one turn ahead** (`searchChain`/`lineTurn`): two
  where that proves short-sighted, at ~10× the tries.
  Context: Copies measured with `crates/autopilot/examples/measure_copy.rs`.
- **A shadow's put-back grows with the fight — by its statistics**: a long
  Hydra's shadow went from ~31 to ~132 ms a move. A census of every kept
  point of a BEST copy of a Hydra Hard battle (`scripts/shadow-census.mjs`,
  658 commands, ~715 battle turns) found the `BattleStatistics` copy
  growing ~150 objects a command (16,726 at 99 commands, 102,406 at 658;
  `TurnStatistics` ~128 of them, one per hit or effect) and its put-back
  ~3 ms at 100 commands, ~21 ms at 658 (~0.2 µs an object: ~60 ms by
  1,900). The state grows 2,300 to 7,300 objects (~1 ms), the record one
  object a command (~0.1 ms). Skill expressions read the statistics, the
  whole fight included (`ExpressionVariables.StatisticsExtensions`), so a
  put-back must carry them all. Sharing `TurnStatistics` (SSOT
  `battle.shadow.snapshot.turnStatistics`, off by default): a census of
  the same points with it shared copies 84% fewer (11,654
  against 72,950 at 437 commands; ~26 a command, the lists and
  dictionaries that file them). Not proved: a record the engine edits
  after its command would leak into the kept point. To prove: in a Hydra
  fight `battle.keepSetup`, then `battle.copyFight` with `best: true`
  and a fixed depth twice, once with `shareTurnStatistics: true`, same
  other arguments: the two files must be byte-identical, and the shared
  run's `[best damage]` statistics copy flat beside the copied run's.
  Identical: flip `SHARE_TURN_STATISTICS` on; different: drop the share.
  Context: A ~2000-turn Hydra run.
- **The damage search searches again what the last search covered**
  (`follow` 1, `docs/best-step.md`): a turn whose battle went as the last
  line foresaw searches the line's own subtree again. Measure `follow` 2
  (or following while the live moves meet the line) against 1 on
  `battle.copyFight` copies of a long Hydra: the damage dealt and the
  search time per turn.
  Context: A ~2000-turn Hydra run.
- **Which side "protected from enemies" guards against is not probed.**
  The plan's filter (`weCanTakeOff` in `src/plans.ts`) takes it to be the
  side that did NOT place the effect. To settle it, cleanse a debuff that
  an enemy placed protected from enemies, and see whether it stays.
  Context: SSOT `battle.effect._protectionComment`.
- **A "protected" or "unprotected" buffs or debuffs condition** has not
  been seen counting live (the frame and its hover were).
  Context: SSOT `battle.effect._protectionComment`.
- **A boss fight's at-end score goal deciding won or lost is unproven
  live**: the board verdict is dropped for every clanBoss place.
  Compare a Chimera or Hydra leg's counts against the scores it reached.
  Context: Clan Boss, Faction Wars and Doom Tower legs: `src/keyLegs.ts`, `src/keyLegRun.ts`, `autopilot::key_state`.
- **A team with a bench at a Cursed City stage or a Doom Tower boss floor**
  has not run: check the game's picker takes the
  first champions the stage lets in, keeps the rest out, and the fight
  ends without the run stalling.
  Context: Clan Boss, Faction Wars and Doom Tower legs: `src/keyLegs.ts`, `src/keyLegRun.ts`, `autopilot::key_state`.
- **The leg dialog does not show which crypts are open**: the key state
  now carries them (`factionWars.open`, a model read, no screen); the
  dialog does not draw them yet.
  Context: Clan Boss, Faction Wars and Doom Tower legs: `src/keyLegs.ts`, `src/keyLegRun.ts`, `autopilot::key_state`.
- **A crypt opened after the map's difficulty switch has not run**: the
  switch itself ran by hand (SSOT `_difficultyComment`); the door then
  opening on that difficulty is the next thing to watch.
  Context: Clan Boss, Faction Wars and Doom Tower legs: `src/keyLegs.ts`, `src/keyLegRun.ts`, `autopilot::key_state`.
- **A leg's battle mode is stored in two fields, not one**: Cursed City
  keeps `planTeamId` + `best`, Grim Forest `plans` + `best` per difficulty
  and per boss row, while the other legs store one `how`. Give them one
  battle-mode field (auto | best | plan + its team), with a dated store
  step in `migrations.rs` and an old-shape test.
  Context: Clan Boss, Faction Wars and Doom Tower legs: `src/keyLegs.ts`, `src/keyLegRun.ts`, `autopilot::key_state`.
- **The next Demon Lord key's time is not on the model**: the plan takes it
  a whole period away. A read of it would let left-over keys go sooner.
  Context: Clan Boss, Faction Wars and Doom Tower legs: `src/keyLegs.ts`, `src/keyLegRun.ts`, `autopilot::key_state`.
- **Faction Wars: step back a stage after a loss**.
  A crypt's row on the Each day card gets a choice to drop
  one stage when its stage is lost, and again, until a stage is won, up to
  a number of stages (empty = no limit), each stage with the leg's own
  retries. Maybe down through Hard into Normal. Starts in `runFactionWars`
  (`src/keyLegRun.ts`) and the crypt row in `src/keyLegDialogs.tsx`.
  Context: Clan Boss, Faction Wars and Doom Tower legs: `src/keyLegs.ts`, `src/keyLegRun.ts`, `autopilot::key_state`.
- **A trait card offer also writes a stop note**: the leg takes the card
  and goes on, but in the same minute notes "the Grim Forest shows [OV]
  FoggyForestLevelUpCardSelectionOverlay — close it in game" (12 times).
  The pop-up closer meets the offer before the
  card is taken; it should leave it to the card step.
  Context: Grim Forest leg: `src/grimForest.ts`, `runGrimForest` in `src/keyLegRun.ts`, `autopilot::grim_forest`.
- **Redraws are capped per run**, not per day as designed: a day's count
  needs a store like the arena log's gems.
  Context: Grim Forest leg: `src/grimForest.ts`, `runGrimForest` in `src/keyLegRun.ts`, `autopilot::grim_forest`.
- **A boss row shows a name, not a face**: no face for a type the account
  does not own yet.
  Context: Grim Forest leg: `src/grimForest.ts`, `runGrimForest` in `src/keyLegRun.ts`, `autopilot::grim_forest`.
- **Goals on screen**: the chest quest, the charm goal and the stages
  passed against `stageGoal` steer the empty-step walk (`nextSpawnStep`),
  but nothing shows them yet.
  Context: Grim Forest leg: `src/grimForest.ts`, `runGrimForest` in `src/keyLegRun.ts`, `autopilot::grim_forest`.
- **A boss row's pick order and battle mode are two things, kept as one**.
  The pick order says which drawn champions play;
  the battle mode (a team's plan, Best move, auto) says how they play. A
  row on Best move must still have its own pick order. Untangle them in the
  boss row of `src/keyLegDialogs.tsx` and in how `runGrimForest` reads a
  row; lands with the one battle-mode field in "A leg's battle mode is stored in two fields, not one" above.
  Context: Grim Forest leg: `src/grimForest.ts`, `runGrimForest` in `src/keyLegRun.ts`, `autopilot::grim_forest`.
- **A Mimic fight the leg never saw end blocks the next start.** From a
  user's log (Hard, twice): the leg started the Mimic stage
  14022503, then wrote nothing for 50 minutes, then the Golden Goblin
  14022201's start was refused with `Battle_ParallelInvalidRegion`. The
  first time the game also logged in again 11 s after the Mimic's start.
  The Mimic battle stayed open on the server. Start from what a Mimic
  fight's end looks like (its result screen, or none) and why the run
  did not see it; watch one live with `scripts/battle-peek.mjs`.
  Context: Grim Forest leg: `src/grimForest.ts`, `runGrimForest` in `src/keyLegRun.ts`, `autopilot::grim_forest`.
- **A leg ended without a word after a lost goblin** (v0.3.44),
  so the Nightmare zone was never reached; the walk itself enters it.
  Left silent: `ctx.stopped()` after `ctx.between()`.
  Every turn is a `[forest turn]` log line now: the next report names it.
  Context: Grim Forest leg: `src/grimForest.ts`, `runGrimForest` in `src/keyLegRun.ts`, `autopilot::grim_forest`.
- **An aura per leg**. The leg dialog should let a
  leg pick the team's lead, and so its aura, offering only auras that act
  in the Grim Forest (an area-bound aura from elsewhere does nothing
  there; F1f has the area rules).
  Context: Grim Forest leg: `src/grimForest.ts`, `runGrimForest` in `src/keyLegRun.ts`, `autopilot::grim_forest`.
- **A bought refill was never run live** (`arena::refill`'s `Purchase`
  branch; SSOT `arena._refillComment`). A held one was. Watch the first
  leg that buys: whether a confirmation box comes up, and that the gems
  went (`cargo run -p autopilot --example arena_smoke -- refill tagTeam 15`
  at 0 tokens).
  Context: The Routine page plays Classic and Tag Team legs: `src/routineRun.tsx`.
- **A refill held as a black-market item was never collected live**
  (SSOT `inbox._refillItemsComment`). `arena::refill_at` collects it like an
  energy flask and expects the tokens to rise; should it land in the bag
  instead, it opens the window and refuses rather than buy. Watch the first
  one at 0 tokens: did the tokens rise on collect, or did the window show
  it `owned`? Write the answer into that comment.
- **Live Arena: the ban fallback ranks only two modes, four features are not built and several screens never met live**
  (leg `src/liveArenaRun.ts`, draft cards `src/liveDraftCards.tsx`). The ban fallback ranks only Classic and Tag
  Team enemies. Not built: "try the plan on the last draft", play-ahead (a
  turn's clock), waiting for the next window, "gear kept safe". Never met
  live: `CancelSearch`, the "no match found" box, a bought refill, the
  season claim (`liveArenaClaim`: each milestone and the season chest, and
  their screens closing), and a draft call that bans or leads (and "They
  banned", which reads our squad's banned slot).
  Context: The Routine page plays Classic and Tag Team legs: `src/routineRun.tsx`.
- **A leg waiting for a battle on screen has never written its note**:
  watch a Classic leg started during a Live Arena battle.
  Context: The Routine page plays Classic and Tag Team legs: `src/routineRun.tsx`.
- **Saved-team skill instructions on Auto.** A leg loads the saved team
  with `SelectPresetsForBattle` and then starts with `StartBattle(Int32[])`;
  whether that start keeps the team's skill instructions is not measured.
  The game's own `StartBattleClick` would — but it also raises the
  quick-battle and point-stop boxes, which the start path does not answer.
  Context: The Routine page plays Classic and Tag Team legs: `src/routineRun.tsx`.
- **Tag Team by battle plan has not run live**, and pre-play waits on it:
  a copy plays one battle, so a series needs a copy per battle.
  Context: The Routine page plays Classic and Tag Team legs: `src/routineRun.tsx`.
- **Tag Team: pick the quick teams together.** A match is one quick
  battle only when its three teams are on Quick battle (`matchIsQuick`);
  the pick does not prefer such a trio, so a mixed tick plays most
  matches one battle at a time. Start at the Tag Team pick in `arenaPlan.ts`.
  Context: The Routine page plays Classic and Tag Team legs: `src/routineRun.tsx`.
- **Equip before a battle** (`wear` in `src/routineRun.tsx`) is wired but
  never run live; watch the first leg with Gear on.
  Context: The Routine page plays Classic and Tag Team legs: `src/routineRun.tsx`.
- **Drive on an arena picker that remembers a saved team re-logs the
  game** (live, Classic). `game.drive` with no battle running
  fills the open picker itself; with the game's own saved team still
  picked, replacing a champion raises the saved-team warning
  (SSOT `heroesSelection.savedTeamWarning`), the drive does not answer it,
  the game throws and re-logs (no token spent). `arena.selectHeroes`
  drops the remembered teams first and then a drive starts cleanly: the
  drive's fill should take the same route.
  Context: The Routine page plays Classic and Tag Team legs: `src/routineRun.tsx`.
- **The record book has no shield column, sortable headers or key moments** (`src/recordBook.ts`, the Arena
  page's Record, Champions and Head to head tabs in
  `src/pages/arenaRecord.tsx`; canvas boards RB*). A shield column: no
  recording keeps what a shield absorbed. Sorting a table by its header
  (the canvas's "click a header to sort"). The canvas's "key moments" under
  a box score (first blood, the swing, the last KO) from the fight's
  history. Whether Summary, Matchups and Defence fold into the book's tabs
  is the user's call; they stand beside them for now.

### Arena chances

- **Arena: do `fights[].builds` and `picked` compare as they are?** The
  builds carry the arena bonuses, `picked` the account totals; `regearedIn`
  (`src/arenaModel.ts`) compares them on SPD, sets, relic and blessing with
  no correction. Check whether one is needed.

### Responsive layout

- **The Clock and Numbers settings do not reach every number on screen at
  once.** The React Compiler keeps a mounted component that formats a
  number or time without `t` (`numberLocale()`, `whenStamp`) from
  re-rendering when the setting changes; it catches up on its next render.
  The same limit a language switch has. Fix both together: make the format
  an input those components read (a context beside `t`).
- **Columns that still scroll as one or by hand** (`docs/ui-rules.md`,
  "Each column scrolls on its own"): only the Farm tab's board is on
  `ScrollColumn` (`CardGrid columns`). Left, in this order: `RailOrBar`'s
  rail and Farm Runs onto `ScrollColumn` (then delete `RUN_COLUMN`,
  `LAST_CARD`, `WHOLE_CARD`, `CARD_SCROLL` in `src/farm/FarmCard.tsx`);
  Settings (a host that fills the window, and a new placement after a
  search hides cards); the Optimizer's Scenario and Slots & Glyphs tabs
  (`FLEX_FILL` on the tab box, one kept scroll per lane); Food & brews
  (`FOOD_GRID` onto a `CardGrid` with a `lanes` table). Then retake
  `npm run readme:media`.

## A. Bridge / RE unblockers (each unlocks several downstream items)

- **Effect names are ours, not the game's** (Shatter
  showed as "Brutality", its internal family). `statusFamilies` names come
  from `effectKindNames`, else the family string split into words, so every
  effect without an entry shows an internal name, and nothing follows the
  game's language. Read each EffectType's localised name live (an l10n key
  on the static data, via a read-only route) into the SSOT and drop the hand
  list. While at it, confirm Veil 480 on a live board (Perfect Veil 481 read live)
  (`_statusFamiliesComment`).

- **The 3v3 arena's quick-battle result overlay has no `_resultIsReady`**
  (every poll warned `no field '_resultIsReady' on
  QuickBattleFinishArenaNXNOverlayContext`). `battle.finish.quickOverlay`
  was read live on the Demon Lord's overlay only; on this one
  `dungeon::quick_result_up` always answers false, so a run notices the
  fight is over only by another route, about 10 s late. Start: with a 3v3
  quick battle's result showing, `/context-inspect` the overlay (read-only)
  and find its own ready flag; then the SSOT says per overlay which field
  it reads.
- **"Continue Multi-Battle even if you lose" is left as the game has it**
  for a background crypt repeat and tower climb (`autopilot::background`,
  SSOT `keyLegs._backgroundComment`): decide whether a crypt clears it.
- **An access violation inside `BattleProcessor::ApplyCommand` under the
  bridge's Harmony postfix** (`BattleEvents.cs`) killed the game mid-battle
  on Auto, with no app request in flight. Start: read the native frame in
  the minidump it left, and check whether a nested `ApplyCommand` (a
  counter or an extra turn) is what the postfix re-enters. Keeping the
  evidence when it recurs: MEMORY.md.
- **A goal stop rule for a run** (run until event or tournament points are
  reached — a third stop rule beside count and losses; needs a read of the
  event's points), and the team picker's game presets (the picker's own
  saved teams — `HeroesSquadsContext` on the picker, unprobed). Nothing is
  drawn for either yet.
- **The Record card's cost and loot rows** (energy
  spent, silver brought, gear collected and maybe sold, per run). The
  numbers are on screen in the game and unprobed: the picker's `_startPrice`
  (ResourcesContext, `get_StartPrice`) is the energy per battle — times the
  super raid multiplier (`MultiRun/_multiplier`); the result screen's
  `_reward` (PrizesContext), `_rewardExp` and `OnShowArtifact` carry what a
  battle brought. Read them live with a picker and a result screen open,
  add the paths to SSOT `heroesSelection` / `dungeon.finish`, and the run
  sums them per battle into `BattleRecord` (`src/state.tsx`).
- **Super raid x3.** The switch is on/off and the game picks the factor
  (`MultiRun.ShouldAutoSwitchMultiplier`, `_hasEnoughForX2/X3`); faction wars
  offers x2 AND x3. To choose, the toggle is not
  enough: read what `OnToggle` cycles through on a faction-wars picker, or
  find a proven arg form for `set_BattleMultiplier`. A box the game has
  greyed out (not enough resources) answers `CanToggle` false and the run
  leaves it, logging only — the user sees the box.
- **Auto-climb is hidden** and every climb box is
  cleared before a driven start. Bring it back in `HIDDEN`
  (`src/runConsole.tsx`) and `switchesOf` (`src/plans.ts`) once a
  run counts stages on its own — see the next entry.
- **Auto-climb runs count stages by trusting the game.** After a win the loop
  waits for the next HUD and joins it (`waitForNextStage`, state.tsx); a
  climb the game stops at a boss floor reads as "no battle started". A read
  of the tower's own climb state would say why.

- **Siege picker: confirm the suffix lookup sees it.** The open picker is now
  any `[DV] *HeroesSelectionDialog` view (SSOT `heroesSelection.dialogSuffix`),
  measured live on Grim Forest and Cursed City. `/find-types`
  shows a SiegeHeroLockCause in the same namespace, so Siege should follow the
  shape — open its picker by hand, `curl localhost:42790/views`, and if the
  name does not end in the suffix, add it to `heroesSelection.dialogs` and
  widen the match. Siege may also lack `get_StageId` (no Observatory row),
  which the Battle page already reads as "one stat column".

- **A16 Siege and the coop World Boss have no door yet.** Story (12), Faction
  Wars (15) and Cursed City (5) are DONE — `FightPlace::StageArea`, the SSOT's
  `areas.areaDoors` table, `gamelink::open_stage_area` and a runner arm, with
  all three doors fired live (Story → `[DV] RegionDialog`, Faction
  Wars → `[DV] FractionWarsDialog`, Cursed City → `[DV] CursedCityHUD`).
  What is left is `SiegeLayer1` and `CooperationEventWorldBoss`, 2 places,
  still a bare `stage` so Play says it cannot open them. Neither has a
  per-region transition class (`/find-types`), so no
  `areas.areaDoors` line can open them: `SiegeActivityTransition` opens the
  siege MAP, a fight starts from a building spot's
  `SiegeBattleSelectionDialog`, and the World Boss has its own
  `CooperationEventWorldBossDialog`. Each needs a door of its own.
  ⚠ Faction Wars crypts ROTATE (2-3 open per day, 3 on Fridays) and the game
  says so on its own screen. Nothing models availability: a `FightPlace` that
  resolves is not a crypt that is enterable today.
  ⚠ Do not reach for the generic stage transition: it is for DUNGEON regions
  only and the server refuses it for other modes (SSOT
  `navigation._stageTransitionComment` records the live rejection).
## B. Half-auto battle execution

- **Best move in the Play menu during a battle**: the brain
  ("Let Best move play the rest") should also be a row of the **Run** card's
  Play menu wherever that menu lists **Auto battle**. Not one row: the
  brain lives on the Moves card (`bestPress`, `src/pages/BattlePage.tsx`
  ~2363, `startBest` ~2351) and `RunCard` (`src/runConsole.tsx:1137`,
  mounted at `BattlePage.tsx` ~3537) has no prop for it. Before a battle
  the menu already lists **Best move** next to **Auto battle**
  (`playWayRows`, `runConsole.tsx:203`, `placeWays` in `src/fightPlace.ts`)
  except for the team in the game, where `gameOnly` drops every driving way
  (`runConsole.tsx:230`) — decide whether BEST may drive that team. During
  a battle by hand the caret menu holds no ways (`wayRows` needs
  `!fighting`, `runConsole.tsx:1377`); while a run plays there is no caret
  at all (`RunningPresses`), so a row there needs a caret segment laid out
  in every state ("a press never moves a control"). Pass `bestPress` to
  `RunCard`, add a `MenuRow` with the brain's on/off, locked reason and
  detail, and pin the layout with a spec like
  `tests/playwright/optimizer-rail-holds-still.spec.ts`.

- **A turn of ours still waits ~0.7 s on the webview's main thread**
  (`[turn timing]` in `src/turnTiming.ts`: the steps, the long frames'
  scripts, and each `<Profiler>`'s render time per turn). The move list
  and the board cards now redraw only what changed; what is left is
  ~10 page renders a turn. Not yet measured on a Hydra board (140 heads,
  1000 turns): play one by plan and read the `React:` part of the line.
- **The engine's `DamageTaken` reads 0 at the Hydra, live and in the
  shadow alike** (`damage_so_far`, `take_events` in
  `src-tauri/src/lib.rs`). Every board of a whole Hydra Nightmare fight
  (1000 turns) read 0 on every head, while the hook's hits
  summed past 50 bn; Hydra Hard fights of an earlier build read it at about the
  hits' sum, and dungeons still read it on a later one. So the live-base
  restore is not the cause. The recorder and the shadow lift
  each board to the hits' sum, and a Hydra battle played out was judged
  on it live. Left: settle the cause — difficulty or a game update —
  with one Hydra Hard fight, and write it in
  `docs/reference/data/battle-engine.md`.
- **No search has found a line that meets the goal yet, so the way a found
  line is PLAYED is unproven live**: confirmed by a real play-ahead
  (`lineAsk`), then each live turn plays that answer's move
  (`playedAheadTurn`, `src/planDrive.ts`). Watch for `end: enough` and then
  no `[play ahead]` line; one means the live fight left the answer, and
  nothing searches again mid-fight.
  Context: `searchLine` in `src/lineSearch.ts`, its guard in `src/aheadGuard.ts`, `ruleDistance` in `src/plans.ts`; evidence in `%LOCALAPPDATA%\ruestmeister\logs\ruestmeister.log`: grep `[line search]` and `[play ahead]`.
- **The copy and the play-ahead can disagree, and a trusted copy is then
  wrong live.** A line the copy says meets the goal is played without a
  play-ahead. Count the `[line search] trusted line left at turn N` lines in
  `ruestmeister.log` against the `trusting the copy` ones, and fix the copy until
  they are rare (the entry below is the first place to look).
  Context: `trustedCopy` in `src/aheadGuard.ts`, `playedAheadTurn` in `src/planDrive.ts`.
- **The copy must play the play-ahead's fight**: compare the `why:` line's
  turn and damage with the end line's `in the copy: plan …`. They differed
  (given up on turn 534 in the copy, 749 ahead) until the copy got the cast
  log and the plan's GIVE UP; if they still differ, diff `walk` against the
  loop in `src/playAhead.ts` (what the plan and the rules are handed).
  Context: `searchLine` in `src/lineSearch.ts`, its guard in `src/aheadGuard.ts`, `ruleDistance` in `src/plans.ts`; evidence in `%LOCALAPPDATA%\ruestmeister\logs\ruestmeister.log`: grep `[line search]` and `[play ahead]`.
- **The points ignore WHY the goal is missed.** They are the casts before
  the line's end (`pointsOf`); a trial that
  an early cast moves is reached only as the reach doubles. Aim them at the
  failing rule: the casts of the champions that move the failing trial,
  within that trial's window.
  Context: `searchLine` in `src/lineSearch.ts`, its guard in `src/aheadGuard.ts`, `ruleDistance` in `src/plans.ts`; evidence in `%LOCALAPPDATA%\ruestmeister\logs\ruestmeister.log`: grep `[line search]` and `[play ahead]`.
- **`ruleDistance` is coarse**: a named condition's line counts 0 or 1; a
  quantified line ("any ally") measures one candidate; gaps of different
  metrics are summed on their own 0..1 scales. The `why:` line re-reads
  the rules on the END board only (`whyLine`), so a rule over the fight's
  history can read false there although it fired.
  Context: `searchLine` in `src/lineSearch.ts`, its guard in `src/aheadGuard.ts`, `ruleDistance` in `src/plans.ts`; evidence in `%LOCALAPPDATA%\ruestmeister\logs\ruestmeister.log`: grep `[line search]` and `[play ahead]`.
- **`MARK_EVERY` 50 rests on timings, not on the game's memory**: a mark
  late in a Hydra fight took 0.25-0.6 s and a move of ours walked
  0.13-0.25 s (slow-call lines only), which puts the best interval near 50
  and flat from ~35 to ~100. Unmeasured: the game's memory per mark (a
  census put one at ~110,000 objects at 658 commands) and the walk time a
  kept point really saves. Measure on a long kept setup
  (`battle.keepSetup`, `battle.searchLine`, `scripts/shadow-census.mjs`
  beside it, the game process's memory), with the `batch walk` and the
  `marked` counts of the point lines, at 25, 50 and 100 — "Safety rules"
  in `battle-engine.md` first.
  Context: `MARK_EVERY` in `src/lineSearch.ts`, `shadow_unmark` in `src-tauri/src/lib.rs`.
- **A kept line is shown as the plan's answer** (`playAheadStore.show`):
  check the Battle screen's board and Moves card follow it, and that no
  reader of the plan's answer mistakes a shown, still-missing line for one
  to play (a found line replaces it via `lineAsk`). No e2e covers it.
  Context: `searchLine` in `src/lineSearch.ts`, its guard in `src/aheadGuard.ts`, `ruleDistance` in `src/plans.ts`; evidence in `%LOCALAPPDATA%\ruestmeister\logs\ruestmeister.log`: grep `[line search]` and `[play ahead]`.

- **One turn loop for the line search and the play-ahead.** `walk` in
  `src/lineSearch.ts` copies the play-ahead's loop (`src/playAhead.ts`):
  during lane, plan decision, cast log, `chosenBy`, judging. Every fix to
  one must be repeated in the other; only `goalVerdict` is shared so far.

- **B0 The mode tile has no area art.** It draws a glyph; the design wants the
  game's area banner or boss portrait. Nothing serves area art today and
  the boss portraits the stage picker draws are unverified: one sync
  family plus a boss-portrait check, then the tile and the picker share it
  (`ModeTile` in `src/modeTile.tsx`). First offline pass over the
  launcher's bundle cache: `DungeonsMap`, `ArenaMap` and
  `FoggyForestMap` hold the map scenes' textures (`Dung_dragon1s`,
  `arena_map_background`, …), not tiles, and `BigIcons` is resource art —
  next stems to open are `DungeonsHUD`, `FeatureUnlockIcons`,
  `ChimeraChallengeIcons`, `DoomTowerAvatars`, `FoggyForestAvatars` and
  the `AllianceBossesDialog` / `Arena3x3Dialog` dialog bundles.
- **B0 The pool, swap rules, lead, run mode and gear team are kept in the model, hidden in the UI** until the modes come back:
  the pool (`bench`), swap rules, `lead`, `run_mode`, the gear team
  (`team_id`; `src/teamEquip.ts` now serves the Teams page alone). Their
  catalog keys were deleted with their screens, so restoring one means
  writing its copy again — deliberate: the words come back with the new
  design, not from the old one. The chores/queue are NOT on this list any
  more: they were deleted outright (B1), model and all.
- **B0 The move list's EXACT rows are incomplete.** A
  fight recorded with the plugin's hook (`battle.events`, one row per
  applied command: the engine's own per-hit damage, crits, heals, effect
  verdicts, the allies an ally attack called in, extra turns as their own
  rows) needs these to be complete:
  · a skill effect that applies SEVERAL statuses at once lists them under
  `StatusEffectInfos/#N`; the reader takes `#0` for every apply-effect
  action of that effect (the action's `EffectIterationNumber` is the
  candidate index — verify on a multi-status skill).
  · the video stage and `battle.replay` (agent tool) still fold a row's
  deltas as before; neither shows helpers or crits.
  · no Playwright fixture carries an exact row (`snapshotIndex`,
  `helpers`, `crit`, `resisted`) — the specs still cover the diff shape
  only.
  · the finish-table row match is by champion TYPE, so two copies of one
  champion may swap rows — the row carries `entity_id` and the snapshot
  does not, which is the fix.
- **B0 Per-skill use counts are not read.** They exist mid-fight
  (`BattleStatistics.StatisticsByHero[i].Skills`, a
  Dictionary<skillTypeId, count>, verified) and are not read.
  The card's skill plate could say "cast 3 times this fight"; the same
  object also carries per-hero `IsDead` and the stat sheet, and its
  `AddDeath` / `AddHeroKill` methods suggest kill counts are in there too.
- **B0 The video stage lags the board.** `videoStage.tsx` renders the
  same `ChampRow`, so it inherited the passive row and the number grid —
  but it passes no `skillText`, so every skill plate in an exported frame
  reads without its description, and it never expands the details footer.
  Harmless; worth a pass when the video is next touched.
- **Play ahead in a dungeon does not seem to judge the win right**:
  a dungeon's played-ahead fight is not read as won or
  lost the way the real fight ends, so the goal's verdict cannot be
  trusted there. Unconfirmed which part is wrong. Start at how a
  played-ahead end is judged: `stand.won ?? boardOutcome(snap)` in
  `src/playAhead.ts` (`judge`, `atEndInput`), and `boardOutcome` in
  `src/states.ts`. Suspects: a fight of several waves, where wave 1 wiped
  reads as WON although waves remain; a boss whose fall ends the fight
  while adds stand (Spider's Den), which reads as unknown, not won; and
  whether the shadow's `stand.won` is ever set for a dungeon. Check with
  one dungeon fight: compare the play-ahead's verdict with the real
  result screen, per wave.
- **B1a Play ahead by the plan, and the five ways a team fights** (layout
  B1 chosen). Open, in this order:
  1. Run live on the Battle page: a ran-out list tops up (`runsOutAsSaid`)
     rather than starting over. The backend half holds live (estimates on
     the session's record keep it open and match a fresh cast); the page's
     resume after Auto landed the moves is unit-tested only.
  2. The goal's verdict (`BattleGoalVerdict`, a badge on the played-ahead list's
     heading) does not weigh the retry budget or the attempt count yet:
     "retry" reads as not met whether or not a retry is left. Show it on
     the Goal line too, beside the live truth dots, once a run plays.
  3. The Battle plan tab's panel (`src/playAheadPanel.tsx`) plays ahead
     from the LIVE board only: the shadow is cast from the live record
     (`battle_shadow::cast`), so "from a recorded battle at a turn" needs a
     shadow built from a recording's Setup and its commands up to that turn
     — the same door as B1b's pre-fight roll-out. Battle page: the goal line
     shows the verdict and when it was last checked, "after each turn"
     reads "after a turn that differed".
- **B1c The Battle plan tab's row scrolls sideways below ~1420 px**
  The tab's row (kit rail, steps or goal, Moves card) scrolls sideways
  below a ~1420 px window (`CONTROLS.plans.besideMin` plus the card): at
  1280 the tab has 839 px. The Teams list is what takes the room.
- **B1c A board played ahead is read with no damage estimates**
  A board played ahead is read with no damage estimates and a
  one-snapshot timeline, as the play-ahead read it — so an "ever"
  condition can light the tree differently from what chose the move.
- **B1c Two places do not follow a team's first slot**
  Two places do not follow a team's first slot: the Battle page's Pick
  press leaves champions already standing in the game's picker where
  they are (`heroes_selection::select_squad`), so slot one is only
  certain on a run start; and a member's Aura card is filled from the
  leader by a press, never on its own when the order changes.
- **B1c A play-ahead keeps every board the plan decided on**
  A play-ahead keeps every board the plan decided on for as long as it
  plays (`timeline`, `src/playAhead.ts`): a thousand-move fight holds a
  thousand snapshots, and a plan with an "ever" condition scans them all
  on every turn of ours (`unitEver`, `src/plans.ts`). Keep what "ever"
  needs as running facts instead of the boards.
- **B1b BEST in a whole Chimera copy crashed the game** (aim
  trials): `error` at move 210 after 151 s, Raid at 1.6 GB, scene
  `Empty`. Start from the game's memory per BEST turn.
  Context: `src/bestMove.ts`, `shadow_moves`, the board model `src/boardModel.ts`.
- **B1b PvE has few losses to learn from** (about one in seven recorded PvE
  fights). Refit the
  defaults (`scripts/board-fit.mjs`) once more PvE losses are archived; a
  weight set per area (Doom Tower, Grim Forest, …) waits for the same.
  Context: `src/bestMove.ts`, `shadow_moves`, the board model `src/boardModel.ts`.
- **B1b Other shadow users still replay from turn 1.** `shadow_moves` keeps
  its point and restores copies (`battle_shadow::keep_point`/`restore`,
  battle-engine.md "State snapshot"), and so do a play-ahead's marks
  (`shadow_mark`/`shadow_restore`); the damage estimates' cast per aim
  and `cast_from_fork` in general still replay the record, ~7 ms a
  command. Move them onto the same keep/restore pair.
  Context: `src/bestMove.ts`, `shadow_moves`, the board model `src/boardModel.ts`.
- **B1b The damage look-ahead is fitted on one World Boss battle**
  (docs/best-step.md has the numbers and the copy tool). Measure the
  window and the damage tree at the Hydra and the Chimera the same way:
  a cast per head and the devour may answer otherwise. The damage still
  to come stays a stand-in, and an enemy that grows by ITS OWN turns
  (the World Boss's passive, from its 11th) is past any window.
  Context: `src/bestMove.ts`, `shadow_moves`, the board model `src/boardModel.ts`.
- **B1b Aiming for damage is unchecked at the Chimera and the Demon Lord**
  (a key: the Demon Lord's at the start, the Chimera's only on accept),
  and the trials aim (`aim: "trials"`, a battle goal reading a trial) has
  not met a live Chimera.
  Context: `src/bestMove.ts`, `shadow_moves`, the board model `src/boardModel.ts`.
- **B1b A move that swaps the processor's context loses its trials**
  (`apply_piped`, `crates/autopilot/src/battle_shadow.rs`, the `reheld`
  branch): the board is read again through `rehold_context`, but the
  trial entries of that move are dropped (`Vec::new()`), so a trials aim
  counts a second-form Chimera skill as earning nothing. Read the trial
  entries once more on the re-held context; check on a live Chimera.
  Context: `src/bestMove.ts`, `shadow_moves`, the board model `src/boardModel.ts`.
- **B1b "Clan Boss" alone names one boss in the UI** (docs/wording.md, Names
  the game owns): the key leg `keyLeg.clanBoss`, `routine.readyClanBoss`,
  `keyLeg.cbCollectRewards`, `backend.clanBossScreenNotOpen`,
  `enemy.maxHpCapPointFlat` and the user guide's Clan Boss leg mean the
  Demon Lord. Ask the user before renaming a leg; `fightPlace.kind.clanBoss`
  and `home.resourceGroup.clanBoss` mean all three and stay.
  Context: `src/bestMove.ts`, `shadow_moves`, the board model `src/boardModel.ts`.

- **B2 Plan language: richer conditions** (in PvE the enemy's skills and
  cooldowns are already readable).
- **B2c Dead ENEMIES are still unreachable.** `EvalInput.allies` now carries
  the fallen (revive targets, and per-unit `dead` conditions, need them), but
  `enemies` is living-only by contract: `estimates[].perTarget` is POSITIONAL
  against that array, so admitting the dead would shift every damage estimate
  onto the wrong champion. Nothing needs it yet — a cast never targets a dead
  enemy, and side-wide counts read `snapshot`. If a condition ever has to ask
  about one dead enemy specifically ("the enemy healer is down"), the fix is
  to key `perTarget` by unit id instead of index, and only then widen the
  array.
- **B2d Battle 2 after Save result is unmeasured.** Edit team after a save
  throws `AllianceChimera_LastBattleSetupIsNull`, so
  `dungeon::fight_again` now closes a saved result and the run opens the
  boss again. That close-then-open after a SAVE has not run live; if the
  game refuses it, the run ends `failed` and the next probe is `OnExitPressed`
  instead of `Close`. One live check spends a key at the Hydra or Chimera.
  Context: Rules: `docs/battle-runs.md`.
- **B2d Stop's two game paths are unmeasured live:** `dungeon::stop_battle`
  (give up → Edit team at the Hydra/Chimera, Close elsewhere) and
  `game_restart` at the Demon Lord. Compare the key count before and after
  the first real use of each; the Demon Lord's "closing keeps the key" is the
  account owner's word (MEMORY.md).
  Context: Rules: `docs/battle-runs.md`.
- **B2d Faction Wars' key is unread statically:** its price sits only in the
  `Resources.RawValues` dictionary (named members all zero, `_count` 1), so
  before a picker is open the Play press says "the game's picker shows the
  price". Opening that dictionary in the walker would close it. The same
  applies to Super Raid ×3 there (`price.superRaidFactor` is the dungeon's
  ×2). The arenas have no stage id, so no static price.
  Context: Rules: `docs/battle-runs.md`.
- **B2d Picker price → resource key** goes by the resource-art name fold
  (`resourceOfSprite`); a sprite no account key folds to is shown by its
  sprite name. Measured only on the Hydra picker (`AllianceHydraKey`).
  Context: Rules: `docs/battle-runs.md`.
- **B2b There is no at-end retry outside dungeons.** `restart_place` handles
  `FightPlace::Dungeon` only; every other variant returns "no driver", so
  their retry falls back to open-the-place-and-wait (the user taps the stage,
  as on the first attempt). Doom Tower's `OnQuickRestartPressed`/`Close` and
  Hydra's `OnRestartPressed`/`OnQuickRestartPressed` are mapped and need no
  long-way re-entry; arena, clan boss and Chimera need their `/views` walk.
  ⚠ A during-lane retry stays `giveUp` + restart, reusing the at-end `retry`
  semantics and budget rather than becoming a fifth verb.
  Live-arena bans belong with the team's swap rules, not here.
- **B2b The finish dialog's outcome is not read.** `outcome` already answers won/lost
  (derived from the last snapshot), so what the dialog would ADD is the game's
  own verdict plus score and final damage — and an outcome stored on the
  recording, so the backtest's end lane can fire on an archived fight.
- **B2b The Chimera trial's goal wording is not read.** The trials come from the engine and can drive
  give-up, but the goal WORDING ("Damage the Chimera while it is under a
  [Fear] debuff…") lives only in the panel; `TrialChainState.text` is optional
  and empty until someone walks it.
- **B2b The effect chooser is a flat list, not grouped by cause** — a `skill_effects(skillTypeIds)`
  corpus read plus the target's roster, giving "Chimera can apply / your team
  can apply / any champion / everything" instead of the flat `effect_kinds`
  list in `condChips.tsx`.
- **B3 The plan action `SkipTurn(Int64)` is not built.** (The GIVE UP step is in SSOT `battle._giveUpComment`.)
- **B5 Live-arena swap-rule apply/skip banner** at reveal.
- **B6 Turn-order rail FLIP animation.**
- **B7 A NOT around a battle goal's trial line** — `goalTrialTerms`
  (`src/plans.ts`) ignores a NOT on a group that encloses the trial line,
  so a retry rule written that way draws its trial dot inverted. Fix when a
  goal uses that shape or the dots disagree with the verdict.
- **B8 Tag Team by plan, two teams of one set of champions** — both take the
  first matching plan (`seriesPlanOf`, `src/arenaPlan.ts`). The round's
  number would tell them apart; do it when a user sees the wrong plan play.
- **B9 Find better skill casts has no clock**: a reach
  of 96 turns on a long battle may hold a Play for long. At the first live
  Play at a large reach, confirm Stop and "Play the best so far" end it
  promptly, else add a bound.

## C. Damage/stat model fidelity

- **Gemstone conditions the grant reading cannot resolve**: the area
  (`areaType == Dungeon_AreaTypeId`: Dungeon Delver, Take 'Em Down), the
  target's element (the Live Arena slayers: `relationTargetElement`),
  `REL_PRODUCER_DEF` (Tough Hide), the hit count this turn (Unrelenting
  Power, Rolling Force) and the enemies yet to act (Quickstrike). Their rows
  show and score nothing. `cargo run -p combat --example grant_sweep --
  --all | grep gemstone` lists them.

- **C1 Target-side defensive grants** (Diehard, Improved Parry) — the LIVE
  battle estimate still overshoots tanky defenders. The defensive reading
  itself SHIPPED (`grant_reading().taken`, SSOT
  `defensiveReading`) and the optimizer folds the champion's OWN defensive
  masteries into eHP with it; what is left is running the TARGET's grants
  through the same reading in `estimate_skill_with_grants`.
- **C2 Estimate validation round 2** vs real hits (A1-only fight), settling
  the `TRG_HP`-through-mitigation assumption.
- **C3 Event counters assumed zero** (kills this battle, hits this round,
  per-skill use counts) — the walker now reads Dictionary/Queue storages, so
  wire the counters through (`AppliedEffectsByKindId` decodes; `Challenges`
  still to be located on a live unit). The counters are SLOTS on
  `BattleCtx` (`kills`, `skill_uses`, `hits_on_target`,
  `hits_taken`, `is_pvp`, `is_default_skill`; SSOT `relationVars` pins them
  as slots) and the optimizer's Scenario sets them ("Battle so far" / "Hits
  so far"), so every mastery row resolves there. What is left is the LIVE
  side: `src-tauri/src/damage.rs` still passes zero / unknown for a real
  fight — read them off the board and the live estimate ramps too.
- **C5 Feed a live unit's DR into the battle board's per-unit eHP.** The
  per-effect deltas decode live (layout + StatKindId table in
  `battle-engine.md`): consume `StatImpactByEffects._statsImpactByEffect`
  per unit — `Item1` = fixed delta (fraction for percent stats, absolute
  for flat), `Item2` = StatKindId.
- **C8 Re-verify affinity constants** from a clean capture.
- **C17 The boss cap passives clamp channels we do not score.** The absolute
  cap shape landed (Demon Lord 75,000, Chimera 100,000–200,000 by
  tier — `maxHpDamageCapFlatSkills`), but those same passives ALSO cap
  per-tick Poison (10,000 at 2.5% / 20,000 at 5%), HP Burn (40,000), reflected
  damage and the Warmaster/Giant Slayer masteries (100,000), and Smite
  (100,000–350,000 by tier). None is in the SSOT, because the optimizer scores
  none of those channels separately today — a DoT/reflect objective would need
  them all at once. Additionally, the Demon Lord's 200008 tiers its cap by the
  ATTACKER'S rarity (75,000 Legendary+, 50,000 Epic, 15,000 Rare and below);
  we pin the Legendary figure, so an Epic-led Clan Boss estimate reads high on
  max-HP skills. Fix that one only when rarity becomes a scoring input.
  Details and the extraction sweep: `docs/reference/data/max-hp-damage-caps.md`.
- **C9 Vocabulary coverage** for the top unresolved corpus tokens
  (`ownerIsRelatedEffectTarget`, `relationTargetIsAlly`, `DMG_MUL`,
  `isOwnersTurn`, …) — see `docs/reference/data/skill-formula-analysis.md`.
- **C10 Granted-skill id-range classification** (mastery vs set vs
  blessing/relic sub-skill families).
- **C13 Server-side stage tuning lacks coverage and an entry route.**
  A stage tunes its enemies one of two mutually exclusive ways: its
  own `Modifiers` (in the stage corpus) or, carrying none, a per-slot bonus
  baked into the battle setup. The second kind is read from static data by
  `npm run game:stage-tuning` (`scripts/dump-stage-tuning.mjs`, SSOT
  `stageTuning`) into `docs/reference/data/stage-tuning.json`; the recorder
  also captures it live (`store.rs` `stage_tuning`, not account-keyed — it is
  the game's) and a capture wins over the seed. Which regions are of this kind
  is SSOT `areas.serverTunedRegions`, MEASURED never inferred; a listed
  region whose stage is absent from the file shows dashes, not the champion's
  untuned sheet. Mechanism and verification: `docs/reference/data/battle-engine.md`
  "Server-baked enemy tuning".
  TO DO: re-dump after a game update or a rotation change; add a region to
  `areas.serverTunedRegions` only once `--region <key>` PROVES its stages carry
  per-slot modifiers — "no modifier rows" is NOT that proof (419 of 446 bare
  stages are simply untuned and the corpus computes them right).
  ⚠ Do not rebuild a DERIVATION of these numbers: one was tried (the designer
  targets a base sheet, so multipliers look derivable), had no rule for minion
  slots and disagreed with the real data. Read the game.
  ⚠ HOW TO GET THERE AT ALL: Champion Proving Grounds has NO programmatic
  entry. There is no transition class, it is absent from the generic
  `Destination` enum, `ChampionJourneyDialogContext` exposes no opener, and
  the dungeon map's sectors carry no context for `/ui-invoke` to reach
  (`OnSectorPressed` takes no argument). The screen has to be opened by hand;
  everything after that drives fine. Finding a real route is its own task, and
  the run driver needs it before this mode can be automated.
  RULED OUT, do not re-walk: `ChampionJourneyData` / `StaticChampionJourneyData`
  (rewards only), `ChampionJourneySettings` + `ChampionJourneyStageConfig`
  (the SCORING model), `RotationPools` (which of YOUR champions you may field),
  the region and area records, and `Setup.Modifiers` (empty at battle level).
  Also do not re-derive the entry trap: `OpenDungeonOfType(219)` is the
  GENERIC dungeon opener and lists Proving Grounds stages at "0 energy" where
  the game charges keys — a door the game never uses; the real entry is
  `[DV] ChampionJourneyDialog`.
- **C16 Which enemy slot LEADS is not in the stage corpus**, so the aura the
  whole wave wears is attributed by assumption. `stageLeaderSlot` takes the
  wave's first BOARD slot, which is what the battle setup's `LeaderSlotIndex`
  read (0) on the one fight that was checked — Dragon's Lair Hard 10, live.
  A stage that leads with another slot wears the wrong aura, and on
  the HP axis that is an 18% error in either direction. Two ways to close it:
  read `LeaderSlotIndex` off a handful of live setups across shapes (campaign
  wave, dungeon boss, Hydra, arena) and see whether 0 is a rule or that fight's
  accident; or find the field on the STAGE record, which no walk has turned up
  yet. Until then the picker's cards and the Stats tab's Enemy column at least
  agree — both go through the one door.
- **C12 Which content the anomalous DNG axes actually count in** — a stage
  pick now answers the Dungeon toggle from the game's own area classification
  (SSOT `areas.dungeonAreas` = `Dungeon` alone, 18 regions). Whether the game
  also counts Doom Tower / Faction Wars / clan bosses as "in Dungeons" for
  those accessory bonuses is unverified; the current reading folds nothing
  there, which is the honest floor. One live check settles it.
- **C13 Named enemies state only HP/DEF/ATK** — a built-in enemy (Settings →
  Enemies) carries no SPD, RES, ACC or crit values, so the Stats tab's
  enemy column reads dashes on those five axes. That is the honest floor
  today: the numbers genuinely are not there, and inventing them would be
  inventing the fight. What is missing is REAL figures to put in — an endgame
  arena defender's typical SPD/RES/ACC band, read off live arena boards
  (`arena_board` already returns the defenders) rather than guessed. Two
  pieces: add the five axes to `appconfig::EnemyNumbers` (+ its TS twin and the
  Settings row, which already lays out one target per line), and decide the
  built-in defaults from real boards. The column then fills in on its own —
  it renders whatever axes the sheet states and dashes the rest.
- **C11 Fitting-room parity check** — the try-fitting flow (SSOT `checkroom`,
  `autopilot::checkroom`) hangs a build on the game's own rack, and the rack
  draws a **Total Stats** panel beside it: the GAME's numbers for exactly the
  build we scored. That is a free oracle for the sheet half of the optimizer,
  on real gear, with no fight and no spend. The reach is already mapped and
  read-only — `checkroom.heroStatsPath` (`_heroStats`, a `HeroStatsContext`
  with a `_stats` ContextList) — so what is left is walking that list, mapping
  its rows onto our stat axes (`artifacts.statKinds`), and reporting the two
  side by side with the deltas called out. Deliberately NOT part of the first
  cut (ship the staging first) — but it is the reason
  the staging was worth building beyond convenience, so it should not be lost.
  Note the panel is only populated while pieces are actually on the rack.

- **C19 Damage of a quick battle or an Auto team on the game's own skill
  presets** (not started). Today we field the team
  and play it ourselves, so the game never plays its own Auto and nothing
  measures what the team does on its saved skill instructions. Open: how
  to start a fight that the game plays on those presets (the arena leg's
  "Saved-team skill instructions on Auto" question is the same one), and
  how to read the damage it dealt afterwards, from the result screen or
  the fight's record.

## D. Icons / UI polish

- **The Sellfile Creator keeps the last account after a start on another**.
  The app starts on a different account than
  last time, but the creator still shows the old one until F5 reloads the
  whole window. Likely cause: `SellfileCreatorPage` asks `api.sfcFrameSrc()`
  once at mount (empty deps), so its URL can carry the account from before
  the switch. The creator also reads its launch parameters once at boot and
  persists them (`SfcResetProvider` comment). Start in
  `src/pages/SellfileCreatorPage.tsx`: key the frame (or a re-ask of its
  URL) by the current account, the way `SfcResetProvider` remounts it.

- **The stats' "Passives and effects" line, split.** `skillBreakdown`
  (`src/moveList.tsx`) files a credit that is not the actor's cast under one
  line per champion, and a passive or a tick landing INSIDE the champion's
  own turn under the active it cast — damage and debuff landings both. Split
  it into one line per passive and per effect kind (HP Burn, Poison): the
  recorder must name a credit's and an applied effect's SOURCE (skill id or
  effect kind) on `HistoryEntry.credits` / `applied` (`src/api.ts`, filled
  in `src-tauri`).

- **A played-ahead board's peek on hover**: resting on a move row's board mark shows the
  board cut to HP + shield, turn meter and effects, one line per unit. Wait
  until clicking through boards (`aheadBanner` in `BattlePage.tsx`) proves
  too slow in use. Also open: the Battle plan tab's rows played ahead have no
  menu yet; the Battle page's (`aheadMenuRows`) is the one to share.

- **D-fightArchive Keep/hide/delete a recorded fight, the way the run history
  does.** The fight menus offer whatever is RECENT; they should offer what the
  user KEPT ("we should have a similar interface (hide
  show lock delete etc) as we have in the optimizer history").
  WHERE IT STANDS: the run history already has the whole shape —
  `historyMenu.tsx` draws a lock and a ✕ as `PickAction`s per row, a
  "Clear all" footer, and a locked row outlives the cap, survives Clear all
  and refuses its own ✕; the STORE enforces all three, so the menu only
  draws state. The fight archive has none of it: `fightarchive.rs` exposes
  `archive`, `read_index`, `prune_and_read` and `load_fight` — no delete, no
  lock — and eviction is purely `max_fights` (1000) / `max_archive_mb` by
  age. `prune_index` already takes a `protect` key, which is the hook a lock
  would widen.
  WHAT IT TAKES: a `locked` flag on the archive index entry (its own migration
  step — old indexes have none), `fight_archive_delete` and
  `fight_archive_set_locked` commands, `prune_index` skipping locked fights,
  and then `FightDigestRow` gaining the two `PickAction`s (it already takes
  `actions`, which is how the archive dialog draws its ↗). Both seed menus and
  the picker get it for free — they share the row.

- **D0 Chimera trials on an archived fight.** A past-battle row should carry
  the trials count (`3/9`) with a hover naming which were achieved — asked for,
  deferred because the data is not stored.
  WHERE IT STANDS: `battle_trials` (`lib.rs`, `autopilot::battle::read_trials`)
  is a LIVE read off the boss and works only while a fight is on screen;
  `FightDigest` (`src-tauri/src/fightarchive.rs`) has no trials field, so an
  archived fight knows nothing about them. `trialStateOf` / `TrialState`
  (`plans.ts`) already shape the live read into `{done, chains}`.
  WHAT IT TAKES: capture the trial state when a Chimera fight is archived, add
  it to `FightDigest` behind `#[serde(default)]` (its own migration step, per
  the legacy rule in docs/stored-data.md — old digests have none and must stay readable), and
  render a `StatusMark` in `fightSeed.tsx`'s status track with the achieved trials in
  the hover. Note the honest limit: only fights archived AFTER the change ever
  show it, so every fight already on disk stays blank.

- **D1 Finish routing the UI through the catalogs.** The layer ships and gates
  the build; the house rules and the backend-message contract are in docs/ssot.md
  (SSOT #3). What is LEFT is the sweep itself: run a dev server under the
  `empty` language and convert whatever is still legible. That count went 169
  → ~71 with the shell, the optimizer surfaces, Settings, Teams, the
  plan/rules boards, the filter framework, Battle, Home and the stage picker;
  most of the remainder is the game's own vocabulary, which SSOT #1 says
  stays. `check-i18n`'s per-file residue is NOT the measure — it is mostly
  false positives.
- **D3 Champ table scroll still costs ~74 ms/step at 1500 champions.**
  Mount and re-render are fixed (the viewport is bounded again, lookups are
  Map-indexed, row `sx` is hoisted — 3.2 s → 0.18 s mount, 1.8 s → 0.17 s per
  tag toggle), but a scroll step is still ~74 ms against a 33 ms budget.
  What is left is per-row TOOLTIP weight: every row mounts one `IconLabel`
  (a MUI Tooltip) per worn set plus one per tag mark, so ~6–10 tooltips a
  row. Fix means rendering the icons plainly and hoisting ONE shared hover
  plate for the cell (or dropping to a native title) — a row-design change,
  so it wants a call before it is done.
  The CELL grids (portrait and card views, and the Gear screen's card grid)
  are memoized per cell — a scroll event skips every cell
  already on screen. What is still open there, in order, and only if a
  measurement says the card view still misses the frame: (a) the
  `flushSync` in the pane's `onScroll` commits the WHOLE `ChampTable` —
  toolbar, filter row, menus — per scroll event; moving the window state
  into `ChampGrid`/the table body would narrow that to the band. (b)
  `GRID_OVERSCAN = 8` rows was tuned for the ~100 px portrait cell; the
  378 px card cell keeps ~5 viewports of cards mounted each side, and the
  scrolling skeletons now cover the fast-flick case it was buying, so the
  card view can take 2–3. Measure with `champ-grid-scroll.spec.ts` (it
  reads per-frame blank pixels) before and after — the last few perf
  assumptions here were wrong.

- **D11 The Battle page re-renders like a storm.** The OOM it caused is
  fixed (React's dev build wrote one `performance.measure` per
  component render into the browser's unbounded User Timing buffer, ~38k
  entries per 10 s on this page; `main.tsx` empties it every 10 s — MEMORY
  has the measurement). The RATE is the open problem: between 4,000 and
  24,000 component renders per second were measured with a fight up (the
  higher figure with the game restarting). Something on the page renders at
  animation-frame rate — the icon poll, the 1 s clock, the 1 s snapshot poll
  handing every consumer a new `live` object — and finding it is a
  DevTools profiler session on the dev app. One such loop is gone
  the damage-estimate effect listed the per-render
  `orderedTeams` array in its dependencies, so every resolved estimate
  re-ran it — a request per render, forever, with a fight up. Measure
  again before hunting further; the profiler session is (`WEBVIEW2_ADDITIONAL_BROWSER_
  ARGUMENTS=--remote-debugging-port=9333`, then `Performance` with the
  Components track), not a guess. `loadedTimeline`, `loadedSnap` and
  `fights` are still whole-fight arrays in webview state; the Rust-side
  history walk is still O(n) per call (transient).
- **D10 Optimizer/app redesign: effect riders, three live checks and a per-axis gains graph are open.** The structure is in code
  already (primitives: `Card`/`CardGrid`/`FieldRow`, `IconLabel`/`HoverCard`,
  `gearGrid.tsx`, `StatusEffectsRow`); what is still open, in order:
  (a) effects follow-ups: the CONSTANT flat riders (Warmaster's `TRG_HP`
      hit) into the displayed damage NUMBER — start at
      `DamageObjective::rider`, where a constant is its `c0` alone; the
      two HP-share shields (Blood Shield 500153, Volcardiac Heart 3000019)
      into eHP as a constant `SET_SHIELD`-style factor;
  (c) remaining live checks: the three run-stop paths (cancel, manual
      Finish, auto-finish) during a real run · the light (parchment)
      scheme · the effect-icon warm firing on the session's first battle
      (`warm_effect_icons` — after one ordinary battle the effect pickers
      show real art forever; letter placeholders until then);
  (d) per-axis gains/losses graph: show what
      changing an axis would gain/cost, without meaningful extra compute.
      Two cheap layers: (1) EXACT marginal bars — the compiled damage form
      already carries per-axis coefficients (and eHP is analytic), so
      d(score)/d(point) per axis for the current best build is a
      microsecond read, no search data needed; (2) achievable-frontier
      lines — sample the solver's improving/leaf evaluations (masked
      counter, every Nth) into fixed per-axis buckets (axis value → best
      score seen) and draw "best damage at each SPD level" with the
      current build marked. Bounded memory, sampling keeps the hot loop
      honest; UI slot: a card on the run rail / Stats tab.
- **D2 Live-verify destroyed max HP** (one fight vs Marichka): confirm
  `<DestroyedHealth>` decodes as expected and the engine does NOT also fold
  destruction into `Stats.Health` (double-count check).
- **D4 Gear sets on champ cards** ("4× Lifesteal + 2× Speed") — proc sets are
  granted battle skills; stat sets are in `Bonuses`; out of battle
  `/champions` + `/artifacts` carry `setKindId`.
- **D6 Truth-checker in-battle mode** (guided "start a fight, then verify"
  flow for the screen-gated battle checks).
- **D13 The BATTLE tab's kit row misreads a skill two ways.** Both from one
  report (Tainted Spiderling in a live Spider's Den fight),
  both in `src/stats.ts`, and the stage picker gets both right already
  because it reads the corpus through `useKits`.
    · **A passive labelled "A1".** `isPassiveSkill` decides by the name's
      "[P]" suffix, because `BattleSkill` carries no flag. 305 VISIBLE
      skills disagree with that suffix — the corpus says `active: false`
      while the name has no "[P]" (Clutchmind, Unbending, Death Denied,
      Dire Defense, every "Set skill: …"). Fix: carry `passive` on
      `SkillText` (the backend's `KitSkill` already has it) and keep the
      suffix only as the fallback for a skill the corpus does not know.
    · **A real skill hidden entirely.** `isPlaceholderSkillName` drops any
      skill whose name is an unresolved l10n placeholder, so the spiderling
      shows one tile where the picker shows two. That rule exists for
      relic/blessing internals, but here it hides a castable A1. Note the
      name is unrecoverable — the running client itself returns the literal
      "Skill 256001 name" for that id (asked live), so the decision is how
      to DRAW a nameless-but-real skill, not how to name it.
- **D12 A stage's SPAWNED adds are missing from the picker.** A fight contains
  units the static lineup never lists — the boss summons them — and the corpus
  already carries the whole recipe. What is left: `dump-skills.mjs` does not
  emit it, so add `summons` to the distilled skill row, then surface those
  units in the picker. The Hydra's `pool` is the shape to reuse (part of the
  fight without standing on the board at turn one, round/slot -1, drawn with a
  "grows in" note). The mechanism, the live sweep and the three distinct
  spiderlings: `docs/reference/data/summoned-adds.md`.
- **D12 The Chimera's form in the move list.** A form change should stand
  as its own row ("turns into Lion"), and the Chimera's card and rows should
  carry the FORM's name (Ram/Lion/Viper) rather than "Chimera". Lead:
  `BattleHero.get_CurrentForm` is on the live hero (method list read)
  and not yet in the snapshot — add it to `UnitView` and the
  form names are SSOT `battle.skillKit.chimeraFormNames` (1-based). A
  head's fall, its regrowth and a devour already mark the row (`deaths`,
  `arrived`, `devoured` on `HistoryEntry`; verified on a live Hydra
  fight — a fallen head is a `HeroDead`, a regrown one a NEW unit).
  Not yet seen: a devour (none in 140 Normal turns); it rides the
  `IsDevoured` flag the timeline already reads.

## E. Automation backlog (none started)

**Siege page** (collect what we can offer before the UX).
Rules, numbers and read paths: `docs/reference/data/siege.md`. Needs a door
and a read model first. "Look" is read-only, "act" changes the account or the
clan and asks first.
- **Siege, always**: a status line (phase, countdown, medals, scrolls left, champions
  still free), a warning before a phase ends with scrolls unused or a milestone
  unclaimed (look); claiming milestones, resources and the chest (act).
- **Siege, Preparation**: which champions stand where; empty team slots;
  buildings to repair or upgrade, what is missing and what a level gives; each
  tower's traps and each Post's Conditions with who in the roster passes them; a
  defence planner that builds teams from champions not on defence, gears them in
  the Optimizer and counts the Bonuses; test fights against clan mates'
  defences, whose gear we read in full (look). Setting teams, traps and
  Conditions, giving Florins and Mana Orbs (act).
- **Siege, Battle**: the open buildings with teams left, value and
  the leader's order; a route to the Stronghold or a target over the path graph
  by teams left to beat; for each enemy team our best attack with a win chance
  (the arena model, the Post's Condition, the defenders' Bonuses, trap still
  armed or spent, the two uses per champion); a plan that spreads the
  champions over the scrolls left; the expected final medals of both sides
  with the tie-break; shrine refights not yet used (look). Starting an attack,
  a battle plan or Auto playing it, orders and reminders (act).
- **Siege, afterwards**: every member's scrolls used, wins, defences and gifts,
  against the Siege before; which defences held and which fell to what;
  clan mates' won and lost line-ups as evidence for the arena model (look).
- **Siege, open questions**: whether an attack can start without the booking
  screen; whether a hidden defender (trap 0) is in the client, which we must
  then not show; how extra attack scrolls are counted; the phase names besides
  `DefenseSetup` and `Battle`; what a building read costs, since only a look
  loads its teams.
- **Siege calendar is off by 3 h**: SSOT `arena.seasons.siege` runs 09:00 to
  09:00 UTC, the game's timer ends the battle at 12:00 (`siege.md`, "The
  cycle"). The last hours count as outside the Siege (`src/arenaStats.ts`).
  Read the start of the next battle, then move `startUtc`.

**Collect: a routine that says what it collects, and keeps room**. A Routine step that takes rewards out of the inbox and the other
places they wait, each kind with its own rule, and reports per kind what it
took and what it left:
· **artifacts** and **accessories**, each only while the vault keeps a set
  number of free slots (one limit per family);
· **champions**, the same against the roster's free slots; **relics**;
· **energy**, as flasks and as raw energy, only when the item runs out within
  a set number of days (the oldest first), so energy is not wasted at the cap;
· clan check-in, gem mine, quest claims, and what else turns up (clan
  treasure and timed rewards, section E's "Daily/collection" line).
It replaces `run_daily_collect` (`crates/autopilot/src/daily.rs`), which no
page reaches, only the `dailyCollect` agent tool: it claims every inbox item
whose type is not a notice, with no room check, and reports a command as
"dispatched" without reading what arrived. Keep `collect_and_wait`,
`claim_quests_with_item`, `claim_inbox_resource` and
`collect_clan_boss_rewards` (used elsewhere). Start from the inbox's item
shape (SSOT `inbox`), `claim_inbox_resource`'s pick by expiry, and the free
slot counts the Gear and Champions pages read. Each kind's first claim is a
write: ask before the first live try. If the routine is not wanted, delete
`run_daily_collect`, the `daily_collect` command, `api.dailyCollect` and
its tool instead.

**Shard Tracker: check the first Cursed Remnants summon live** (read
only). The shard and Prism hooks are proven; the Cursed Remnants hook
(`FreeSummonCmd`) installed but saw no summon. After the first one, read
`/call-events`, the Remnant card and the game's own Mercy screen together.
Then fix `_hooksComment` and `_remnantComment`.

**Farm shards for summon events and tournaments**.
A farm that summons Mystery Shards (and maybe other kinds) toward a
"summon rush" event's or tournament's milestones, with the Farm page's stop
rules (a milestone, a number of shards). Blocked on two things: a summon is a
write the app has never sent (find the game's summon command and ask before
the first live try), and event rules that score summons are a condition kind
the Farm page does not understand yet (`Shard` in SSOT `_eventsComment`).
Start from the event's `Shard` rule shape and the Shard Tracker's watch
(`summons.rs`), which already counts each summon as it lands.

**Progress: play the campaign and Faction Wars forward, for 3 stars**.
A **Progress** row in the Battle page's Play menu that plays
stage after stage until the end; the game does not move on to the next stage
by itself. Per stage it aims for 3 stars and replays a stage that ended with
fewer.
· **Campaign:** the stars come from the battle's result. Start from the
  dungeon run driver (`autopilot::dungeon::run_once`) and the per-stage stars
  in `Stages.StageData.BattleResultsByStageId` (F1g "Per-stage progress"), so
  the run starts at the first stage short of 3 stars.
· **Faction Wars:** each star is a condition of its own ("stun at least X
  enemies", "keep every champion above 50% HP"), not just a win. First probe
  where a stage keeps its star conditions and how the result reports each one
  met. Then the BEST step needs those conditions as goals; today it only aims
  to win. Crypts rotate (A, "Faction Wars crypts ROTATE"), so it plays only the
  open ones.

**Arenas beside a background run: a spec** — no spec drives a routine's
background run yet. A mocked one that holds a champion and sees her team
left out of an arena pick only for gear (gear on), and kept with gear off,
is the first to add (`free` in `runArena`).

**Mode rules the driver must respect** (each is a precondition or a
schedule, not a nicety):
- **A start button is often not the first step.** Recharge energy, claim the
  previous run's rewards, or collect pending wins can all gate it (clan bosses
  especially). Every run driver checks its preconditions and resolves them
  before pressing start — a silent no-op start looks exactly like a bug.
- **AUTO IS REMEMBERED, and it is remembered in three places** (cost this
  session's first capture attempt, which auto-played into
  a wipe before a single read landed). (a) The IN-FIGHT auto flag survives from
  the previous battle whatever the picker said — `battle_drive::ensure_manual`
  exists for exactly this and must be called right after every start, not just
  by turn-drivers but by anything that wants to READ a battle. (b) The picker
  carries its own `AutoBattleCheckbox`, and (c) some stages add an "auto climb"
  checkbox (`_autoClimbCheckbox` on the dungeon picker; `TryStartAutoClimb` /
  `PrepareAutoClimb` / `StartAutoClimb` beside it) which advances to the NEXT
  stage by itself — a driver that ignores it can run stages it never chose.
  Read `_selected/_value` on both before starting; neither is in the SSOT yet.
  The picker's checkbox DRIVES the in-fight flag, confirmed: found
  selected on the Champion Journey picker, cleared with
  `AutoBattleCheckbox.Set(false)`, and the battle then opened with
  `IsAutoBattle = 0` where every previous start had inherited auto. So clearing
  it before the start is the cheap half; `ensure_manual` after the start stays
  the guarantee, since only it sees what the fight actually came up as.
- **Potion Keeps rotate by day** (one of the four is always open) — the stage
  picker must check availability, not assume a fixed keep.
- **Minotaur = mastery scrolls, and they are per-champion**: the champion that
  needs masteries has to be IN the squad that farms it. Wire this into the
  mastery/progression planner, not just the farm loop.
- **2 clan-boss modes to drive** (Hydra, Chimera; the Demon Lord is the
  Clan Boss leg). Navigation for both is solved (SSOT
  `navigation.transitions`).
- **Named-squad start: Doom Tower, two clan bosses and the unseen pickers (Siege, event dungeons) are unconfirmed.**
  `StartBattle(System.Int32[])` on a heroes-selection context takes a named squad of hero INSTANCE ids
  (SSOT `heroesSelection.*`, `autopilot::heroes_selection::start_with`; picker facts in
  `docs/reference/data/heroes-picker.md`). Open:
  · Doom Tower and the other two clan bosses are captured but their start call is unconfirmed.
  · A picker we have never seen (Siege, event dungeons) is absent from `heroesSelection.dialogs`; the failure is a clear "no picker I recognise" — add it via `/views` on that screen.
  · Each new picker needs its play-itself boxes checked against `heroesSelection.unattended`: the names differ per picker and a box that is not listed is skipped SILENTLY.
  · `StartBattle(int[])` on the arena picker stays unverified (it costs a real arena fight); do not record it as broken.
- **Then: the runner's fight arms become run loops.** With a named squad
  startable, the dungeon and clan-boss arms in `runner.rs` no longer need to
  stop at "opened the screen" — they can pick the stage/difficulty, field the
  task's team and drive the fight, which is what `tasks.fightAuto` gates.
Daily/collection: clan treasure · timed/playtime rewards · advanced-quest
claims · free shop offers + daily Mystery Shard · Guardian Ring daily upgrade
(needs a fresh recipe) · 14-days/loyalty program (needs the program-id read;
zero-arg dispatch crashes the game) · market shard purchases (price-guarded).
Champion/gear maintenance: Daily Summon · daily artifact upgrade ·
Tavern/Great Hall upgrades · artifact auto-sell of junk.

## F. Roster / gear / progression

- **Relic tracker: the chance of each rarity when crafting relics**.
  The Shard Tracker's counterpart for relic
  crafting: per craft source, the chance the next craft is each rarity and
  what crafting everything held gives. Start: find where the game keeps
  the craft chances and any Mercy-like counter (probe read-only, record in
  `shared/game-surface.json`), and whether a craft runs a command the
  bridge can hook as the summon commands are (`_hooksComment`). The odds
  maths is `src/summons/odds.ts` (`chanceAt`, `haulOf`); reuse it, never
  copy it.

- **Farm run: the step down to a cheaper stage, live**.
  Built on the mock (`docs/farm-spec.md`, "Stepping down"). Check live, with
  a food farm in a dungeon and in the campaign whose last food needs little
  XP: the run opens the lower stage through the door (`row_of_stage_on`
  switches a Normal list over an open Hard one, and a Story list to the lower
  difficulty), fields the team there, ticks Super Raid where it was asked,
  and opens the farm's own stage again when the next battle needs it.

- **F12 Farm: the battle count ignores XP Boost and the time per battle.**
  XP Boost in it, one that ends mid-plan included, and the time per battle
  (the bill counts none, `totals` in `src/farm/plan.ts`).
  Context: the Farm is described in `docs/farm-spec.md`.
- **F12 Farm: no food from summons, no background Multi-Battle queue, no routine timing.**
  Food from summons; the game's Multi-Battle queue in the background
  (`crates/autopilot/src/background.rs`); timing with routines: a
  routine step "run the farm", a farm that starts by itself once the
  event it waits for begins (`waitingEvent` already shows the wait), a
  start time.
- **F12 Farm: event points after an upgrade, a brew, a feed and a rank-up are unchecked live.**
  No event paid points for gear upgrades when the stop at its points was
  built. Check live, when one runs, that the points have moved by the read
  right after an upgrade.
  The same for an event that pays for level-ups: how soon the points move
  after a brew, a feed and a rank-up (`POINTS_WAIT_MS` in
  `src/farm/run.tsx` is a guess).
- **F12 Farm: the Event Dungeon was built while it was closed and has not run.**
  When an event opens it, check live: the Farm offers it
  (`key_state::event_open`, the record was null until then), its stages
  still read as won, the door (`stageRoutedRegions`) lands on its stage
  list, its team picker is found and its auto-climb box stays off.
- **F12 Farm: some reward items have no picture.**
  Items without a picture still show a letter: 19 Foggy Forest chests,
  Name/Avatar Changer, Charm Chest, two resources (`resource-icons.json`);
  find how the game draws them if one shows up as a reward.

- **F12 Farm: reports from live use**.
  · **Own champions could hardly be picked before the start** until the
    champions were taken off the game's own team selection. Suspect: "Use the
    stage and team open in the game" (`fromGame`) is on by itself when no farm
    is stored (`src/pages/FarmPage.tsx`), and it disables the place, team and
    champion buttons (`src/farm/FarmEditor.tsx`). Reproduce it first. Picking
    in the app must work whatever the game has open.
  · **The time after each battle: time what is left.** The gear pass now
    patches the vault (`store_sync` with `patch`), but a patch the game
    refuses ("another login", "a relog" in the log) still walks every piece
    ("The background gear sync walks the whole vault", top of this file).
    A changed vault also comes back whole from the store and is decoded
    whole (`storedAccount`, `src/farm/gear.ts`). Time the other reads before
    each battle too.
  · **Check the drop and turn estimates live** when a Gear Hunters event or a
    turn tournament runs. Drops: that a `Battle_DungeonReward` rule pays per
    piece as `dropPoints` (`src/farm/points.ts`) takes it, and that
    accessories count like artifacts. Turns: that the points read right after
    a battle hold all of it (`refs` in `src/farm/run.tsx` gives late points
    to the next battle).

- **F1 Damage+eHP sharing ONE pool** is exact but slow on big pools (capped
  incomplete at 300 s on the 4.5k-piece account) — needs one JOINT
  4-coordinate frontier (HP×DEF-bucket×L×CD-bucket Pareto DP, merge-cap
  admissible). Interim answer: damage objective +
  HP/DEF min floors prunes fine.
  Context: Read `docs/reference/optimizer-performance.md` before touching the search; later features are gated via `src/capabilities.ts`.
- **F1 A tighter upper bound for hard setups**: with an SPD floor and a required
  set the best build is there in seconds, its proof can outlast the run. Two
  terms are still loose: every open slot takes the best stat bonus of any set,
  whether or not those sets fit together (`room.rs` settles that for damage
  sets), and the best of each stat may come from different pieces. A tight bound
  could also show `Outcome::limit` to the user, or end a run at a chosen gap.
  Context: `docs/reference/optimizer-performance.md`, "Several ways that take turns".
- **F1 Skill coverage** — 97.4% of kit skills scoreable (measure with
  `cargo run -p combat --example profile_sweep --release`, reference in
  `damage-formula.md`). The gaps are runtime-only shapes (effect-presence
  checks like TargetHasEffectOfKind, DEALT_DMG chains, per-battle counters
  — Off/Avg/On rows are the plan) plus `isCritical` riders (19 skills,
  deliberately NOT pinned: validate crit-rider semantics live before
  folding, else floors could overcount). One live check: a bilinear
  champion run (e.g. Razelvarg).
  Context: Read `docs/reference/optimizer-performance.md` before touching the search; later features are gated via `src/capabilities.ts`.
- **F1 Search speed, in order:** the 3D joint frontier (CD × SPD × CR) for the
  floor-donor root region · hierarchical run-gate blocks · seed the
  champion's CURRENTLY-WORN build when pool-legal · parallelize the
  PRELIMINARIES only if their share ever matters again (~8 s of a release
  run).
  Context: Read `docs/reference/optimizer-performance.md` before touching the search; later features are gated via `src/capabilities.ts`.
- **F1 Skill rotations** with per-skill weights (`optimizer.battle.rotation`).
  Context: Read `docs/reference/optimizer-performance.md` before touching the search; later features are gated via `src/capabilities.ts`.
- **F1 Boss preset stat tables → SSOT** (data flip — the custom enemy ships).
  Context: Read `docs/reference/optimizer-performance.md` before touching the search; later features are gated via `src/capabilities.ts`.
- **F1 Theorycraft gaps:** main-stat-by-level and ascension-by-level values are
  LEARNED from the SFC account-DB sample — deterministic but sparse, and a
  slot/rank/stat/level cell the sample never held is honestly skipped. A
  static-data capture of the real tables would close those gaps; substat
  rolls gained while leveling stay un-modeled floors until then.
  Context: Read `docs/reference/optimizer-performance.md` before touching the search; later features are gated via `src/capabilities.ts`.
- **F1 Team batch:** the never-sell hookup (F5), and equipping a whole team as
  ONE displacing batch against the vault ceiling — the runner equips member
  by member.
  Context: Read `docs/reference/optimizer-performance.md` before touching the search; later features are gated via `src/capabilities.ts`.
- **F1 Compare mode** shipped for all four stacks; **F1h** argues most of it
  should come back out.
  Context: Read `docs/reference/optimizer-performance.md` before touching the search; later features are gated via `src/capabilities.ts`.
- **Gear optimizer: asked for, not built**
  (`docs/gear-optimizer-spec.md` describes what is): a pivot rule "defensive
  stats once the damage reaches X% of the target's HP"; one-press presets Max
  Speed / Max Damage / Max eHP; saved slot and glyph templates; proc sets
  (Swift Parry, Merciless, …) valued through the damage engine, not only their
  stats; faster inexact precision tiers beside the exact search. Ask which
  are still wanted before building one.
- **F1f Confirm the aura's base.** Aura percentages fold as fractions of the
  champion's BASE stat, the same convention gear stat lines and mastery
  nodes use. If the game rides the geared sheet instead, the number is
  plausible rather than right — check one live champion under a known
  leader before trusting aura-weighted results. (The AREA half needs no
  such check: its values are the game's own, and their percent/flat
  semantics come from `BonusValue.IsAbsolute`.)
  Context: Aura and area bonuses: `store.rs::observatory_levels`, `AccountData.areaBonusLevels`, `pool::context_bonus`.
- **F1f Team mode has no leader fill.** The Scenario tab's Aura row fills from a
  picked leader; Team setup's copy of the same card does not, and cannot as
  the fill is written: scope is resolved against ONE recipient, and a team
  card's values are shared by everyone on it. Filling it needs a decision
  about what a scoped clause means for a mixed team — the intersection
  (only clauses reaching every member), the leader's own view, or per-member
  lines the model does not currently carry.
  Context: Aura and area bonuses: `store.rs::observatory_levels`, `AccountData.areaBonusLevels`, `pool::context_bonus`.
- **F1f Verify one full sync** with the new area read on the live account —
  it is ~15 extra probes beside the arena league, and best-effort by
  design (an empty read costs area bonuses, never the sync).
  Context: Aura and area bonuses: `store.rs::observatory_levels`, `AccountData.areaBonusLevels`, `pool::context_bonus`.
- **F1f Great Hall is still un-decomposed.** `CapitolBonusLevelByStatByElement`
  sits right beside the Observatory levels and is the per-AFFINITY twin of
  what now works. It rides inside the aggregate oracle `total` today, so
  reading it explicitly is only worth it if the per-source split is ever
  wanted (BACKLOG A10's column model).
  Context: Aura and area bonuses: `store.rs::observatory_levels`, `AccountData.areaBonusLevels`, `pool::context_bonus`.
- **F1g Per-stage progress** — your stars and what you have cleared are user
  state, behind `Stages.StageData.BattleResultsByStageId`. The gated
  `stagePicker.readStages` button is where that lands. The Farm's
  place picker already reads it (`src/farm/reach.ts`); stars are not
  shown yet.
  Context: `src/stagePicker.tsx`; the tree is `docs/reference/data/stages.json` from `scripts/dump-areas.mjs`.
- **F1g Grim Forest: a map view, and deck-aware scoring.** The mode is modelled
  in `docs/reference/data/foggy-forest.md` — read it first; it says why the
  picker groups by node kind rather than pretending zones are ladders. A map
  view is a layout WE derive (node coordinates are in the scene, not the
  model) and needs a live read to show YOUR run. Deck-aware scoring is the
  real prize: you commit 2×20 champions per rotation and each stage draws
  8+8 from them, so "which 40 to commit" is the useful question, not "the
  best build for this stage".
  Context: `src/stagePicker.tsx`; the tree is `docs/reference/data/stages.json` from `scripts/dump-areas.mjs`.
- **F1g Chimera FORMS are undecoded**, so the Affinity row labels a rotation by
  its OPENING champion only — honest but partial. The blocker is that
  `StaticData.AllianceData.ChimeraSequenceForms` does not walk through the
  dictionary reader (raw hash buckets), so its KEY type is the thing to
  identify first. Detail and the live probes:
  `docs/reference/data/chimera-forms.md`.
  Context: `src/stagePicker.tsx`; the tree is `docs/reference/data/stages.json` from `scripts/dump-areas.mjs`.
- **F1g Summoned minions are missing from a stage's champion list**
  (Spider's Den). The corpus already carries the recipe —
  `skill-formulas.json` effect `kind: "Summon"` with `params.SummonParams` —
  so the picker can walk each stage champion's kit, collect them and resolve
  the level/grade formulas against the summoner. That covers every summoner
  boss generically. Mark them like the Hydra's pooled heads ("grows in" →
  "summoned"): equally part of the fight, not on the board at turn one.
  Context: `src/stagePicker.tsx`; the tree is `docs/reference/data/stages.json` from `scripts/dump-areas.mjs`.
- **F1g Hydra head SUCCESSION is unmodelled.** The picker lists all six heads
  and marks the pooled two, but nothing models which head replaces which in
  what order, so a build is scored against one head at a time.
  Context: `src/stagePicker.tsx`; the tree is `docs/reference/data/stages.json` from `scripts/dump-areas.mjs`.
- **F1d Piece inspector: verdicts recompute on every settings edit, and accessories group without their faction** (the inspector lives inline on Pool &
  Search; verdicts from `pool::DropReason` + `optimizer::dominance_verdicts`,
  invariants guarded by the `verdicts_check` example; the account-wide sell
  lens shipped — Gear screen, `optimizer_sell_candidates`).
  Open: (b) verdicts recompute on
  every settings edit (one pass over ~4.5k pieces, currently fine —
  revisit if the Pool tab feels sticky); (c) accessories group as one
  no-set bucket — SFC sorts them by faction, but `UiPiece` carries no
  faction; plumb it from the store if the mixed accessory group reads
  messy. Tooling notes that stay relevant: `dev/inspector-harness.html`
  renders the real dialog over mock data in a plain browser (WebView2
  rejects synthetic input); refs inside MUI Dialogs attach in a SECOND
  commit (Portal) — measure DOM via ref CALLBACKS, never mount effects.
- **F1b Champion table: no per-slot gear detail, faction icons, gear-score sort or inline builds** (the table is the roster surface —
  `src/optimizer/champTable.tsx`, page variant on the Champions screen) ·
  per-slot gear detail (which piece sits in which slot, substats on
  hover) · the FACTION filter should show the factions' in-game ICONS
  (icon-only + `IconLabel` hover names) — the alliance
  grouping shipped with text labels because no faction icon kind
  exists on the bridge yet (needs the sprite path probed + a `GameIcon`
  kind) · gear-score / "worst geared" sort to find optimization candidates
  (needs the substat-efficiency metric below) · show a champion's
  saved+locked builds inline.
- **F1f The deep filters lack relic, substat efficiency, roll count, equipped-by, accessory faction and inbox freshness.** The registry (`src/filters/`) mounts on
  every collection surface; these dimensions are not in it yet:
  · **relic** as a deep-filter dimension. Everything else about relics ships —
    corpus, per-champion read, optimizer scoring — only the filter is missing.
  · **substat efficiency score** (per-roll bands are in
    `artifact-stat-ranges.json` `sub[star][variant]`) → a gear SORT control
    (efficiency / rolls / level; today `cmpPiecesSfc` is the only order) and
    the champ "worst geared" sort.
  · **roll-count popout** on the substat chip (SFC-style: wildcard "any stat
    has 4-5 rolls" plus per-stat 0-5 rows) — `UiStatLine.rolls` is decoded.
  · **equipped-by** select (searchable, avatars) on the gear catalog.
  · **accessory faction** — `DecodedPiece.required_faction` exists in Rust but
    never reaches `UiPiece` (a decoder change).
  · **inbox freshness:** the store sync keeps only what `/artifacts` returned
    at sync time, so a piece's `inbox` flag is as fresh as the last sync.
    (What an inbox piece IS, the shared id space and the no-glyph rule are in
    SSOT `inbox._gearComment`.)
- **F1c′ Skill-sprite warming.** The optimizer skill picker shows fallback
  letters for any champion the game hasn't RENDERED yet this install —
  skill atlases load lazily and `/icon-by-name` only searches loaded
  bundles (probed: `8210_f1_s1` unknown until Siegfrund is
  shown in-game; once seen, icons disk-cache forever). Same root cause as
  F1c's artifact art. The fix is a C#-side load-bundle-by-name helper
  (plugin cycle) — NOT navigation: the sync's old
  Champions-screen warm-up visibly hijacked the live game's screen on
  every app start (its disk-index gate never closed because the warm-up
  never fetched the gating sprite) and was removed. A sync must never drive the game's screen.
- **F1e Corpus resync for the new sets** — the example DB carries set id 1000
  (and SFC lists 1000..1004 as anomalous-eligible); `artifact-sets.json`
  predates the update, so those sets have no name/icon/bonus here yet.
  Re-run the set dump against the updated game, then `npm run art:sync`.
  Context: Evidence and the shipped model's semantics: `docs/reference/data/anomalous-accessories.md`.
- **F1e Verify the fold shapes live**: both families now fold from the
  Scenario (dealt × (1+Σ) into Damage, taken ÷ (1−Σ) into eHP; the
  Dungeon toggle adds its axes on top of the kind's). Two JUDGED
  assumptions behind that, derived from the documented modifier chain
  rather than probed — that the taken layer is genuinely separate from
  DEF mitigation, and that same-kind bonuses stack additively inside
  each sum. Confirm against one real hit and note the result in
  `docs/reference/data/anomalous-accessories.md`.
  Context: Evidence and the shipped model's semantics: `docs/reference/data/anomalous-accessories.md`.
- **F1e E2e mock gear shape**: `tests/playwright/tauri-mock.ts` artifact rows
  still speak a pre-decode shape (`slotTypeId`/`primaryBonus`), so gear
  cards render from empty pieces in e2e and anomalous display has no
  coverage. Align the mock with the bridge `/artifacts` shape (fixture
  source: `docs/reference/data/anomalous-artifacts.sample.json`).
  Context: Evidence and the shipped model's semantics: `docs/reference/data/anomalous-accessories.md`.
- **F1e Store import for RSLHelper DBs**: `scripts/import-rslhelper-gear.mjs`
  emits bridge-shaped rows; a dev-only store-snapshot import (synthetic
  account) would let the UI browse DB gear without the live game.
  Context: Evidence and the shipped model's semantics: `docs/reference/data/anomalous-accessories.md`.
- **F1e Re-sync note**: accounts synced with a older plugin carry
  raw game kind ids (13..20) in stored anomalous blocks — those decode as
  dropped/garbage; one fresh `store_sync` after a `bridge:inject` fixes.
  Context: Evidence and the shipped model's semantics: `docs/reference/data/anomalous-accessories.md`.
- **F1e Hot-path cost of the 16-axis space**: dfs copies two `[f64; STATS]`
  sheets per node and every suffix table doubled — measure with
  `search_bench` against the pre-widening baseline; if real, candidate
  mitigations are core-width running sheets with a narrow anomalous
  accumulator, or active-axis gating on the accumulation loops.
  Context: Evidence and the shipped model's semantics: `docs/reference/data/anomalous-accessories.md`.
- **F1e TS piece model**: anomalous lines ride a parallel `anomalous` channel
  (survives piece transforms only via object spread) while Rust unified
  them into the 16-axis line list — unify TS the same way when the next
  consumer forces the label/color/format tables to go 16-wide.
  Context: Evidence and the shipped model's semantics: `docs/reference/data/anomalous-accessories.md`.
- **F1i A free result can contradict a reserving one**: it searched the whole
  vault, so its build may want pieces the batch promised elsewhere. Correct
  by definition, surprising in practice — the row wants a "uses 2 pieces
  reserved by Siege A" note, and an equip-time warning if free runs ever gain
  auto-equip (today it is a team-plan feature only).
- **F1i Saving a named batch** ("Siege Monday", recalled next week) is where
  the design points — it argues for the batch becoming a first-class object
  with a name rather than an anonymous list.
- **F1i A padlock badge on gear is missing** (grid + detail, with a holder hover): today
  a piece the lock withholds is invisible where gear is chosen, and only the
  pool-dry note names the holder.

- **F1h Retire the mastery/blessing/relic alternatives stacks** — the RUNNER
  half SHIPPED, reworked into THE one runner and again
  into the BATCH model (`src/optimizer/queue.ts` +
  `queueRail.tsx`: every run press is an entry, singles and whole teams, one
  search at a time, the gear reserve, Team setup as the strip's first tab).
  What remains is the removal
  that ships
  the judgement behind it (a mastery/blessing/relic
  pick changes a stat fold, not the search space — cueing whole runs
  replaces comparing them in one run): take OUT `masteryAlternatives` +
  `blessingAlternatives`/`relicAlternatives` in the settings model, the
  mastery/blessing/relic halves of `grantVariants`/`grantKey`, the
  "Try another …" gestures and their cost lines, and the mastery half of the
  Results origin column. `runnableSetups`/`setupKey` and the setup half of the
  origin column STAY. `ProvenanceRow` stays too — one row per pick with its
  provenance and its way back is the right shape whether or not several picks
  can be authored at once; it just goes back to holding exactly one.

- **F2 Gear flows** (the equip primitive ships — `GameLink::equip_artifacts`,
  bridge `/equip`, SSOT `equip`): team-wide assignment · loadout
  snapshot/RESTORE (apply ships for one champion; restore needs the
  pre-equip loadout persisted per champion, and a restore is itself an
  equip plan) · gear-gap analysis → what to farm · artifact upgrade advisor.
  Equip-preview cost (minutes of "Checking…" over a
  mule batch): a batch now plans in ONE `/equip?targets=` call (maps built
  once, capacity census at most once over the batch's concatenated steps —
  which also closes the preview half of the cross-member vault-ceiling gap),
  and pure vault→empty plans skip the census outright. Still open: when the
  census DOES run (a displacing batch's one preview, and each member's
  execute), `ArtifactReader.Collect` is ONE main-thread stall (seconds, game
  frozen) — slice it like `/artifacts` (`WalkInSlices`) or cache the
  id→kind census (equips move ownership, never the piece universe, so it is
  equip-invariant).
- **F3 Reserved-hero set** from presets + protected list.
- **F4 Progression pipelines**: rank-up planner (recursive fodder chain) ·
  skill-up via duplicates · 6-star pipeline · sacred-ascend · champion
  inventory view.
- **F5 Never-sell guard — the two ends still open.** The guard itself is
  live (the Gear screen's staging and Mirror both read `neverSell`), but
  `optimizer_sell_candidates`' other half, `candidates`, has no reader, and
  `neverSell` stays EMPTY until build saving ships (F1b) — so the guard
  currently protects nothing it could not already see. Most likely `neverSell`
  should also feed the sellfile the creator builds.
- **F6 Stage inbox gear for sale.** The Gear screen's Stage buttons and
  Mirror (`src/sellStage.tsx`, driver `crates/autopilot/src/sell_stage.rs`,
  SSOT `sellScreen`) tick pieces in the CHAMPION screen's sell mode, and
  that screen cannot list inbox gear — the game sells those from its Inbox
  screen only. An inbox piece in the selection is held back with that reason
  today. Needs its own probe of the Inbox screen's sell mode and a second
  driver behind the same buttons (the family split stays; the inbox is a
  third round). Live check of any change: `cargo run -p autopilot --example
  sell_stage_smoke -- artifacts <ids>` (ticks, prints, cancels).
- **F9 An upgrade run keeps spending after a page change, and its cost table is an average.** The run itself is built and live
  (`autopilot::upgrade`, `upgrade_piece`, the panel's Start/Stop). (b) the run is a loop in the dialog's state: the dialog no longer closes while it walks, but the
  NAV does — switching pages unmounts it with the loop still spending and no
  Stop reachable. The app already owns one run at app level for exactly this
  (`battleRun` in `state.tsx`); the upgrade run belongs there (or in the run
  queue), with the dialog subscribing. (c) The per-level cost table is an AVERAGE per level
  reached: one instant command bills a whole walk in one figure, so the
  record spreads it evenly (`recordUpgrade`); exact per-level costs need the
  single-attempt command (`upgrade.command` in the SSOT, not driven).

- **F5b Set setups: build the pool once.** Optimize runs the exact search
  once per set setup (the Sets tab's `SetSetupBlock` stack), each with the
  full budget and its own pool, so N setups take N× the wall clock. Build
  the pool and the ghost potentials once for the common pool and let each
  setup differ only by its `required_sets` — that is the speed-up, and it
  makes the setups' scores comparable by construction. Set setups are the
  ONE stack worth keeping as a cross — see F1h.
- **F10 The FULL `/artifacts` read is still slow.** A gear change no longer
  pays it (the sync patches changed rows), but the first sync after a server
  push or a relog still walks every piece by reflection on the game's main
  thread: ~1 ms a row, 11-20 s in slices on a vault of thousands. Making it cheaper
  means FEWER INTEROP CROSSINGS, not faster lookups: emit only the fields the app consumes, or find a bulk/native path
  off the Artifact objects. ⚠ Read `docs/reference/sync-performance.md` first
  — three plausible optimisations were built and measured and bought nothing,
  and it says how to time an attempt so the same thing does not happen again.
- **F11 In-place champion EDITS have no cheap trigger.** Scope narrowed
  to exactly this — champion MOVES are solved (the
  per-location tallies, SSOT `paths.heroInventoryCount`/`heroStorageCount`,
  caught live in 19 s). What no probe sees is levelling/ranking/masteries:
  tested by levelling one champion twice (1→10, 10→15, the second with
  the bridge up throughout) and NOTHING moved — not the tallies, not
  `KnownGlobalHeroRevision`, not one of five dictionary counters. Cause:
  `Level`/`InStorage` are fields on the `Hero` OBJECT, so an edit writes no
  collection, and unlike a move it shifts no location count either. **Do
  not hunt for more counters** — the table and reasoning are in
  meta-model.md "Change probe". Today `FULL_READ_MAX_AGE_MS` (60 s) is what
  surfaces these, at one full read per minute while the game is live.
  Untested and cheap to check: a RANK-UP may move
  `HeroesCountByRarity._version`, since rarity is a dictionary KEY there.
  The general fix stays the push channel — `HeroesWrapper`'s `UserEvent`
  members (`Updated`, `LocksUpdated`, …), which are subscribe-only (no fire
  counter to poll, verified). That is a C# plugin change holding a delegate
  into game objects: crash-risk work, needs the `battle-engine.md` safety
  rules and a cold `bridge:inject` cycle.
  The real fix, and the way to delete the poll entirely: subscribe to the
  game's own `UserEvent` members on `HeroesWrapper` (`Updated`,
  `LocksUpdated`, `MarkersUpdated`, `AiPresetsUpdated`). That is a C#
  plugin change holding a delegate into game objects — crash-risk work,
  needs the `battle-engine.md` safety rules and a cold `bridge:inject`
  cycle. Prerequisite reading: how the plugin already survives main-thread
  callbacks (`OnMainThread`).
- **F12 Tags have no glyph, only colour dots**
  a GLYPH per tag — the marks are colour dots today; an icon picked from
  a small curated set would make "Optimized for" readable at a glance
  (`TagMarks` is the one renderer, so it is one place).
- **F12 The auto-tag is additive and anonymous**
  the auto-tag is ADDITIVE and anonymous — a piece tagged by a run for
  Kael and later by one for Athel carries one mark. Options: a per-piece
  "for whom" note surfaced in the mark's hover, and/or lifting the tag
  off a champion's previous top build when a new run for her finishes.
- **F12 A tag the account adds starts unprotected in every champion's Protect tags**
  a tag the account ADDS starts unprotected in every champion's Protect
  tags (`excludedTags` is authored per champion, without the account
  in hand); the fresh defaults protect every default tag.
- **F13 It is not persisted.** The cache lives in React state, so the first
  paint after every app start pays the sweep again. The pieces to do it
  with are all there: a `snapshots` family plus an `fnv1a64`
  (`store.rs:535`) digest over {sheet revision, masteries, blessing,
  relic, form, enemy defaults, app version} per champion, which would also
  make a re-sync that moved two champions re-read only those two. Measure
  the sweep on a 1,600-champion account before deciding it is needed.
  Context: The `optimizer_roster_damage` sweep, `useRosterDamage`, the roster table's sortable column and the champion hover plate.
- **F13 The Settings enemy carries 5 of the 10 fields a damage calc reads** —
  no `atk`, `dungeon`, `defDestroyed`, `cruelty` or `hpFrac`, so those
  fall back to `DEFAULT_ENEMY`. `dungeon` folds the
  anomalous dealt axes and `hpFrac` drives execute-style skills, so a
  champion built around either reads low. Either extend the card or say so
  in the column's hover.
  Context: The `optimizer_roster_damage` sweep, `useRosterDamage`, the roster table's sortable column and the champion hover plate.
- **F13 The sweep reads the champion's BASE form only.** A Mythical's alt-form kit
  is often the harder hitter, and `skill_profiles` already takes a form.
  Context: The `optimizer_roster_damage` sweep, `useRosterDamage`, the roster table's sortable column and the champion hover plate.
- **F14 Hydra and Chimera: learn from other clans' teams** (not started). The game shows the teams other clans fielded at
  the Hydra and the Chimera. Record each one seen — champions, their gear,
  the damage it reached, the Chimera trials it met — into a local database,
  so a player can search it and build a team from what worked for other
  clans. Open:
  · **Where the game shows them is not probed.** Find the screen and the
    model behind it with `/views` and `/inspect`; note whether gear and
    damage come with the team or need a second read. Paths go in the SSOT.
  · **Another clan's account data stays out.** Keep champion type ids,
    gear, stats, damage, difficulty and trials. Drop player and clan names
    and every account, hero or instance id before anything is stored. If
    the database is ever shared between users, that is a separate decision
    for the user.
  · **Store and search.** One `store.rs` family with its loader; a search
    by place, difficulty and champions owned; a "build this team" step that
    hands the found team to the Optimizer.
- **F16b Team-mate relations: fold the SPD aura in exactly** (deferred on purpose). A relation compares SPD without the
  leader's aura and start-of-battle effects; the margin is the buffer. An
  exact model needs the aura (it depends only on base SPD and the leader)
  and the two blessings that change it at battle start: Commanding Presence
  (3202, strengthens the team's aura) and Intimidating Presence (2102,
  strengthens it and weakens the enemy's), from
  `docs/reference/data/blessings.json`.
- **F17 Equip team and upgrade gear without a modal dialog** (not started). Both runs block the whole app today. Only a
  fight has to wait while one runs (both drive the game); the Optimizer and
  the other pages that only read stay usable. Needs a run indicator
  outside the dialog and Play / routines dimmed with the reason.
- **F18 Empowerment as a theorycraft in Level and ascension** (not started). The Optimizer's Scenario row scores a chosen
  level, rank and ascension (`pool::Raise`, the UI's `scoredRaise`); an
  empowerment field beside them would score her as if empowered. Start from
  what empowerment adds to her sheet: the game's own `CalcEmpowerBonus`
  (SSOT) and the champion's `empower` the roster already reads. The new
  field follows the row's rules: an empty field means her top, the flask
  lights only when the scored champion differs from her own, and Reset
  empties it with the others.
- **Usage record without a fight archive** — Last used counts a fight only
  after the one-time fill from the archive (`usage.rs`: `record` waits on
  `filled`, `after_sync` fills only with an archive folder). Where the log
  says `fight archive unavailable`, no fight is ever counted. Let the fill
  mark itself done without an archive.

## G. Infrastructure / process

- **`summons.spec.ts` fails for a while, then passes, cause unknown**:
  once one `toEqual` failed (1 failed, 5 passed) in the first full
  run after Void was added to the mock and the cards were sorted; it
  passed alone, then 6/6 and 18/18 under `--repeat-each=3`. The diff was
  not kept.
- **Two tests fail together at their 15 s timeout and pass alone**: in a
  `check:full` on a heavily loaded machine, `optimizer-queue.spec.ts`
  lines 287 and 312 timed out as a pair, then passed 6/6 under
  `--repeat-each=3`. Nothing in either test explains why both fail at
  once. Start from whether both share one worker's slow page start (the
  first `page.goto` of that worker).
- **fight-rules.spec.ts timed out whole**: in one full
  `check:full` run all 14 of its tests failed with `locator.click: Test
  timeout of 15000ms exceeded` on `getByRole('tab', { name: 'Battle plan'
  })` in `plan-sides.ts:19`, the tab resolved but never clicked. `tauri
  dev` and the game were started on the same machine during that run.
  Then 14/14 alone, 56/56 under `--repeat-each=4` and a full e2e run
  (1571 passed). Start from whether a worker's page stalls under load.
- **Flaky: `champion-model.spec.ts`, 11 of its tests at once**:
  in one full `npm run test:e2e` (1643 passed) they failed with
  `locator.click: Timeout 5000ms exceeded`, most on the menu item "3D
  model": visible, enabled and stable, and the log ends at "performing
  click action". The dev app and builds of other checkouts ran beside it.
  Then 42 of 42 under `--repeat-each=3`. Start from what the first model
  drawn blocks in each worker.
- **Flaky: `settings-layout.spec.ts:129` "a narrow window drops to one
  column" misses a tab click**: in one `check:full` at 8 workers (1983
  passed, 1 failed), in the `timing` project after the rest,
  `openTab(page, "Battle AI")` timed out: the tab "visible, enabled and
  stable", the log ends at "performing click action", as in the entries
  around this one. Another checkout's Playwright run and a cargo build ran
  beside it. Then 20 of 20 under `--repeat-each=20`, 160 of 160 of the
  `timing` project under `--repeat-each=5`, and the next full run clean.
  Start from what holds the page's main thread when the click is sent.
- **Flaky: the first pages of a `check:full` miss their first click**:
  in one `check:full -- --workers=2` (1916 passed, 17 failed) the first
  tests of `about-search.spec.ts` (127, 145), `account-forget.spec.ts`
  (54, 77) and `arena-chances-screen.spec.ts` (82, 101) failed with
  `locator.click: Timeout 5000ms exceeded`: the About button or the
  account switcher not found after `page.goto("/")`, or found ("visible,
  enabled and stable", the log ends at "performing click action") and the
  click never landed. `cargo test --workspace` ran beside them in the same
  `check:full`. Then 250 of 250 under `--repeat-each=10`. Start from
  whether a worker's first page start outlasts the 5 s click timeout
  while cargo compiles.
- **Flaky: `mastery-fill-filter.spec.ts:85` "the Mastery column marks
  partial masteries only" misses a click**: in one run of the chromium and
  timing projects at `--workers=3` (1979 passed, 1 failed), about 19
  minutes in, it failed with `locator.click: Timeout 5000ms exceeded`
  (the reporter kept no line). Then 20 of 20 under `--repeat-each=10`.
  Start from the Champions nav click after `page.goto("/")` under three
  loaded workers, as the entries beside this one.
- **Flaky: `farm.spec.ts:98` "a farm is made, set up and kept" finds no
  Farm row**: in one `check:full -- --workers=2` (1942 passed, 1 failed),
  about 20 minutes into Playwright, `openPage(page, "Farm")` timed out
  after 5 s. The page snapshot showed the About button and an EMPTY
  navigation: the nav rows had not rendered yet. Then 6 of 6 under
  `--repeat-each=6`. Start from what the nav waits on before it lists its
  rows, and whether that read outlasts 5 s under two loaded workers.
- **Flaky: `farm.spec.ts` "a farm is set to Best move and kept so" and "a
  press never moves a control on the Farm page"**: in one
  `check:quick -- farm agent-access` (141 passed) both timed out after 15 s
  in `pickRegion` (`stage-picker.ts:53`), waiting for the `stage-lineups`
  chunk to arrive. Then 8 of 8 under `--repeat-each=4`. Builds and browser
  tests of other checkouts ran beside it. Not the browser's limit of 250
  resource entries: the page has 25 there. Start from whether the chunk was
  asked for at all, or asked for and not answered.
- **Flaky: `optimizer-team-relation.spec.ts`, "a Min names …"**: once in 900
  repeats a `toBeVisible` met "element(s) not found" (the two tests ran
  together, so which one is not known; no trace was kept). The double Escape
  that failed 1 in 30 is fixed (`closeMenus`). Start from
  `-g "a Min names" --repeat-each=300 --trace=retain-on-failure`; a tick lost
  between two renders would be a bug of `relationField.tsx`, not of the test.
- **Flaky: every worker stalls for about 8 s at once**: in one `check:full`
  (1976 passed, 2 failed) the 8 tests running at that moment all took 9.4 to
  9.7 s instead of 1 to 2, and two of `roster-damage.spec.ts` met the 5 s
  action timeout on an app that had not drawn its nav. 255 of 255 under
  `--repeat-each=15`. All at once means the machine or the one preview server
  (`previewForTests`, `vite.config.ts`), not a spec. Start from timing the
  server's answers: it reads each asset once and keeps it. Seen again while
  8 other processes read the disk (four of `index-souls.spec.ts` failed, 48 of
  48 after), so a busy machine is enough.
  And with nothing else running: three of `routine-arena.spec.ts` for 14 s at
  one moment, eight tests (`relics`, `responsive-layout`,
  `record-holds-still`) for 15 s in another run; all green in the next. The
  server now says in the run's log when it stood still or answered late
  (`[preview]`): the next stall's log tells whether it is the server.
  It did once ("stood still: 5493 ms", every test at 14 s), and once a test
  timed out on a page chunk that never arrived, with the server silent.
  Measured then: two idle node processes never froze in 42 s, but starting
  `cmd.exe` took up to 0.5 s on a quiet machine and up to 10 s beside the
  tests. Start from what delays a new process (the virus scanner is the
  suspect, unproven); every browser context needs some.
  Seen in teardown too: `teams-play.spec.ts`, "a play-ahead battle that
  would be lost …", `Tearing down "context" exceeded the test timeout`
  in one `check:quick`, 30 of 30 after.
- **Flaky: `optimizer-nav-away.spec.ts`, all 6 tests, in teardown**: in
  one `check:quick` (1966 passed, 6 failed) every test of the file failed
  with `Tearing down "context" exceeded the test timeout of 15000ms` and
  `EBUSY: resource busy or locked, unlink
  '...\Temp\ruestmeister-pw-*\Default\chrome_debug.log'`. The dev app, cargo
  builds and rust-analyzer ran beside it. Then 18 of 18 under
  `--repeat-each=3` and the next full run clean of it. The spec runs on
  `pageClock`, so every test spends the warm context and closes a whole
  persistent Chrome (`fixtures.ts`, `context`); the `rm` of the worker's
  profile then meets the still-running Chrome. Start from whether a
  `pageClock` spec should take a fresh context instead of closing a warm
  browser after each test.

- **Two accounts at once: a session per account.** One app process holds a
  list of sessions — account id, bridge port, routine runner, screen — each
  game on its own bridge port (`docs/several-games.md`). A window shows one
  account: the account menu switches it, starts an account's game, or opens
  the account in a window of its own. Steps, in order:
  · **A list of running games**, each with process, port and account. Start
    still adopts any bridge it finds (`target_bridge_port`), and a restart
    beside another game leaves its own closed (`RESTART_OTHER_GAME_OPEN`).
  · **Fight and routine memory per game**: the statics in `autopilot`
    (`battle.rs`, `battle_shadow.rs`, `live_arena.rs`) and `runner.rs` are
    one for the app.
  · **Start for one account** switches Plarium Play to it, else asks the user
    to; the game that comes up is checked for the right account.
  · **No backend default account.** `most_recent_account()` (store.rs)
    answers every command that names none (lib.rs, optimizer_cmd.rs): make
    `accountId` required, a missing one an error.
  · **"Current account" for the MCP server**: a tool that lists the
    accounts with, for each, whether it is the one on screen and whether a
    game is logged into it (and on which bridge); a tool call names its
    account, or gets the one on screen when exactly one game agrees with it,
    else an error that lists the choices.
  · **Gems spent today** sit in `arenaLog.gems`, the Iron Twins refill too;
    a day's facts of the routine live in `legLog` (stages lost, the run).
    Move the non-arena spends there with a migration step when gems are
    next touched.
- **TypeScript 7 waits for typescript-eslint**, whose peer range stops
  below 6.1. Bump `typescript` once `npm view typescript-eslint
  peerDependencies` admits 7.
- **Flaky: `skill-rotation.spec.ts` "a Mythical's picker offers the
  rotation in her current form and across both", under a full run.** Failed
  once in a full `test:e2e` (1378 passed, the 32 after it did
  not run); passed alone and in 30 `--repeat-each` at 12 workers. The error
  text was lost: a rerun clears `test-results/`. Suspect the second
  `pickDamage` clicking the combobox while the first pick's menu is still
  closing. Next time, copy `error-context.md` before rerunning.
- **Flaky: `teams-share.spec.ts` exports, under a full run.** In one full
  `test:e2e` (1580 passed) four tests failed alike (lines 56,
  87, 130, 359): `expect.poll(exported).toBeTruthy()` waited 5 s for the
  `team_export` call after "Export to file…" and saw none. Passed 29/29
  alone and 50/50 under `--repeat-each=5`. The export works out the saved
  gear's stats first, so suspect that work outlasting the 5 s budget on a
  busy machine. Next time, keep `error-context.md`: it shows whether the
  menu closed and the save dialog was asked for.
- **Flaky: `teams-live-roles.spec.ts` "a champion dragged out of a role onto
  the bar leaves it", on a cold first run.** In `check:quick -- teams
  enemy-row` (130 specs, a fresh build running beside other checks) its
  `expect.poll(lastLive...roles[0].champs).toEqual([ATHEL_ID])` timed out at
  15 s; 4/4 and 4/4 under `--repeat-each=4` straight after, with and without
  the change in the tree. Suspect the pointer drag racing a layout that is
  still settling; keep `error-context.md` next time.
- **Flaky: the Results tab stalls the page for over 5 s under load.** In one
  `check:full` (1873 passed), `optimizer-results-layout.spec.ts:198` and
  `:320` failed, and so did five `team-groups.spec.ts` tests
  (`makeGroup`'s menuitem click, 15 s test timeout). Then
  `team-groups optimizer-results-layout --repeat-each=8 --workers=12`
  failed 5 of 176: four at `:131`, the Results tab click (Playwright says
  "click action done", then waits 5 s on "scheduled navigations"), and one
  at `:159`, `cell.evaluate`. Three more runs of that command went 0
  failed. A probe found no loop: about 10 React commits, settled in about
  230 ms idle (23 commits, 3.4 s under 6× CPU throttling), then none. The
  first render of the tab costs about 250 ms of main thread, which is what
  turns machine load into a stall. Suspect outside load. The lever would be
  a smaller first render; the busiest observer is the per-element
  truncation check in `components.tsx`.
- **Flaky: `optimizer-subject-bar.spec.ts:463` "clicking a NON-member in
  the picker leaves the page where it is"** failed once in `npm run
  check:full` (1629 passed), then passed 8× with
  `--repeat-each`. `buildTeam` (`picker.ts:64`) timed out after 5 s on its
  "New" press: the button was found, visible, enabled and stable, and the
  log ends at "performing click action". So the page took the press and did
  not answer. Suspect work that blocks the page after it, not a locator.
- **Flaky: `index-souls.spec.ts:100` and `:106`, and
  `optimizer-subject-bar.spec.ts:384` and `:397`, under a long quick check.**
  One `check:quick -- farm --workers=2` (1138 passed, other agents' checks
  running on the machine) failed the two souls tests at 10.1 s and 10.0 s
  and the two subject-bar tests at 212 ms and 0 ms, the last two in a row in
  one worker. 32/32 alone and 20/20 under `--repeat-each=5` straight after.
  The error text was lost (the rerun cleared `test-results/`); the 0 ms one
  suggests the worker's page died with the test before it. Next time, keep
  `error-context.md` before rerunning.
- **Flaky: one test of `routine-key-legs.spec.ts`, `farm-run.spec.ts` or
  `farm.spec.ts`, name not kept**. One run of the three specs
  together (`npx playwright test` on them, 133 passed) failed one test on
  `expect(locator).toBeVisible() failed`; the output was filtered, so the
  test's name and line are lost. It did not come back in three more runs
  of the three specs and `--repeat-each 4` (536 passed). Next sighting:
  keep the full report (`--reporter=list`) and note the test.
- **Flaky: `farm-run.spec.ts:1830` "History shows what a run used and its
  gear, thousands of pieces too"** failed once in `npm run check:quick --
  farm-run` (64 passed beside it): `locator.click: Timeout
  5000ms exceeded` on the Runs tab right after `boot` (line 1923); the call
  log ends at "performing click action". It did not come back in the next
  run of the spec (66 passed) or 8× under `--repeat-each 8`. The boot loads
  3,000 gear pieces: suspect the page still busy with them when the tab is
  pressed; wait on a state the boot settles into before the click.
- **Flaky: `farm.spec.ts:268` "the starred places list only what the account
  can play"** failed once in `npm run test:e2e -- battle-accept
  battle-run-console farm` (155 passed beside it):
  `locator.click: Timeout 5000ms exceeded` waiting for
  `getByRole('button', { name: 'Farm', exact: true })`, though the page
  snapshot of that failure shows a nav button "Farm". Then 3 of 3 on the
  last commit and 6 of 6 under `--repeat-each 6`. Suspect the nav button's
  accessible name while the page boots (a badge inside it, the Farm entry
  has more children than the others), not the click.
- **Flaky under CPU load: `farm.spec.ts` 122, 207, 825, 1292** failed
  together in `npm run check:quick -- farm` (135 passed beside
  them) while an unrelated process held the CPU at 100% (`build:bundle`
  took 5 min). 122 and 825: `page.waitForFunction` timeout inside
  `newFarm`; 1292: "Staying: 1." never shown before the navigation timeout
  (the scroll re-read did not come round in time). Rerun with
  `--workers=1`: 207, 825, 1292 passed, 122 failed on a 5 s
  `locator.click`; then 122 passed 3/3 under `--repeat-each 3`. Same day,
  CPU at 99% again: 2 unnamed farm specs failed in `check:quick -- farm`,
  the rerun failed only `farm.spec.ts:1989` on a 15 s `page.goto`, which
  then passed 5/5 under `--repeat-each 5`. Next sighting on an idle
  machine is a real race — start from `newFarm`'s wait.
- **Flaky: `optimizer-fight-seed.spec.ts` 330 and 354 together** in
  `npm run check:quick -- optimizer queue` (309 passed beside
  them): one `toHaveCount`, one `toBeVisible` failed; the run's output was
  not kept. Both passed 3/3 alone, the whole file passed 108/108 under
  `--repeat-each 4`, and the next `test:e2e -- optimizer queue` was clean.
  Next sighting: keep the error context and start from the seed's subject
  switch.
- **Flaky: five queue specs at once in `npm run check:quick -- optimizer
  queue`** (304 passed beside them): `queue-polish.spec.ts`
  182, 226, 256, `queue-rerun-alone.spec.ts` 250 and 360. 360 timed out
  at line 398 (`expect(plate).toHaveCount(0)`: the hover plate
  "keeps their builds" still up after `page.mouse.move(0, 0)`); the
  others were not read before the rerun. All five passed 3/3 under
  `--repeat-each 3`, and the next `check:quick -- optimizer queue` was
  clean. Next sighting: start from 360's plate, which lingers after the
  pointer leaves.
- **Flaky: `batch-rerun.spec.ts` "Restart runs the WHOLE queue again,
  releasing every hold — and asks first" and "a running team can be
  collapsed"** failed together in one full `npx playwright test` run
  (1244 passed, 32 did not run), then passed alone, 42× under
  `--repeat-each 6` at 16 workers and in the next full run (1278 passed).
  The error was not kept. Both failing at once points at something shared
  in the file's setup (the queue mock or its first render) rather than at
  either test's own steps; next time keep `test-results/` and read both
  `error-context.md` files first.
- **Flaky: `chat-window.spec.ts` "a download keeps running when the picker
  closes, and can be cancelled"** failed once in a full `npx playwright test`
  run (1149 passed beside it) and never again in ~100 runs, alone, at 16
  workers and in two more full runs. The error was not kept. Next time it
  fails, keep `test-results/` and read its `error-context.md` first: the
  test races a stalled fake download against Close, Send and Cancel, so the
  suspect is a step asserted before the bar it reads has settled.
- **Flaky: `battle-exact.spec.ts` "a skill that hits every enemy is asked
  again aimed at the one pointed at"** failed once in a full `check:full`
  run (1614 passed beside it): `expect(await askedAt(5)).toBe(0)`
  received 1. So a one-target `shadow_estimates` went to Mountain King,
  although the turn's ask had already answered her aimed. It did not come
  back in 20 runs alone or in 315 at 16 workers. The suspect: the peek at
  her ran while `answersRef` held the formula's answers, not the exact ones.
  That happens if the turn's ask re-ran, or a play-ahead cut it, after the
  tooltip showed 8376. Then `aimedHere` read false. Next time, keep
  `test-results/` and the invoke log, and check the order of the
  `shadow_estimates` calls.
- **Flaky: `chat-window.spec.ts` "opens with a fresh chat and lists the
  tools for its focus" and "sending without a model opens the picker"**
  failed in two full runs back to back (1503 tests, default
  workers: `expect(locator).toBeVisible()` on the window's first control)
  and passed 8 of 8 alone with `--repeat-each=4 --workers=4`. Both open
  `/?window=chat` cold, so the suspect is the chat window's first load under
  a full run's CPU taking longer than the 5 s expect timeout. Wait on the
  window's own ready state, not a longer timeout. The same two runs also
  failed `home-bridge-check.spec.ts` "a failed check reports itself"
  (`locator.click` timeout) and `routine-hydra.spec.ts` "a Hydra leg whose
  champion already fought is passed" (`toBeTruthy`) once each.
- **Flaky: `plan-board.spec.ts` "Add IF and Add IN … IF explain themselves
  in their hover"** failed once in a full `npx playwright test` run (1252
  passed beside it) and never again: 30× alone under `--repeat-each 30`,
  and the whole file 4× at 16 workers (444 passed). The error was not kept.
  The test already re-hovers inside `toPass` while the menu grows in, so the
  suspect is the 15 s `toPass` budget under a full run's load, or a card
  that opens and is shut by the next re-hover. Next time, keep
  `test-results/` and read its `error-context.md` first.
- **Flaky: `plan-board.spec.ts` "a condition, a group and a step can be
  turned off: they stay, and no longer count"** failed once in a 295-test
  run of every spec naming a battle mode (286 passed beside it),
  then passed 5× and 30× alone under `--repeat-each`, in the
  whole file, and in two more runs of those 295. The error was not kept.
  The suspect: a hover-revealed switch (`k4.hover()`, `castRow.hover()`)
  clicked while the row's buttons are still fading in under load, or a
  `rightClickPick` on a switch that re-rendered after the previous toggle.
  Keep `test-results/` next time and read its `error-context.md` first.
- **Flaky: `plan-board.spec.ts` "Alt+↓ moves the focused condition down its
  rail, and Delete removes it"** failed once in a 214-test run of the
  battle, turns, plan-board and stage-pick specs at 16 workers,
  then passed 5× alone and 4× in a 480-test repeat of those specs under load.
  The error was not kept. The suspect: a `focus()` on `terms.nth(i)` read
  while the previous key's re-order is still re-rendering the rail, so the
  key lands on the wrong condition. Keep `test-results/` next time.
- **Flaky: `fight-retry-reenters.spec.ts` (its first two tests: a lost fight
  the goal retries re-enters the place; a paused run presses nothing at the
  result screen) and `optimizer-nav-away.spec.ts` "auto-finish still fires
  after a trip to another page"** failed together once in a full
  `npm run test:e2e` (1172 passed beside them), then passed in
  the next full run and 88× under `--repeat-each 8`. The errors were not
  kept. Three specs that wait on a runner's timers failing in one run points
  at load, not the specs' logic: suspect a poll of the runner's state that
  reads before the mocked fight's result has landed. Keep `test-results/`.
- **Flaky: `farm.spec.ts` "an event without milestones shows its points
  and takes a target"** failed once in a run of `farm.spec`,
  `farm-run.spec` and `page-manuals.spec` (33 passed beside it): the fill
  of the "No target" field (spec line 339) timed out at "waiting for element
  to be visible, enabled and editable", with the input already found. It
  passed 8× alone and 3× in the whole file. `test-results/` was cleared by
  the repeat run. The suspect: the card renders before the stored farm
  loads, and the field is replaced while it is filled. Keep `test-results/`
  next time.
- **Flaky: `team-shared-enemy.spec.ts` "the header Reset leaves the team's
  fight alone; the team's own Reset clears it"** failed once in a full
  `npm run test:e2e` under heavy machine load (1176 passed beside it):
  after "Reset every tab" was confirmed, the second config
  menu's "Reset the team" opened no confirmation (`acceptConfirm`,
  `confirm.ts:21`, spec line 182, `toBeVisible` timed out). It passed 10×
  and then 48× at 16 workers under the same load. `test-results/` was
  cleared by the repeat run. The suspect: the step after the first reset
  asserts a value that was already there (`toHaveValue("211")`), so it waits
  for nothing, and the second menu is opened while the reset's settings
  write is still re-rendering the page. Keep `test-results/` next time.
  Met again, same line and error, in a full run (1198 passed);
  it passed 3× alone and in the next full run (1233 passed).
- **Flaky: `optimizer-fight-seed.spec.ts:684` "a run that changed gear
  stays one row, and its builds open from it"** failed once in a full
  `npm run test:e2e` (beside the `team-shared-enemy` failure
  above). Its error was lost: the run's output was cut to its last lines.
  It passed 3× alone and in the next full run. Keep the whole output and
  `test-results/` next time.
- **Flaky: `optimizer-fork-place.spec.ts:71` "taking a champion out of a
  named team keeps the fight it was aimed at"** failed once in a full
  `npm run test:e2e` (1201 passed): line 88,
  `subjectFrame(page).filter({ hasText: "Unnamed team" })` never became
  visible within 5 s — the line before it (no "CB team" frame) had passed,
  so the subject left the named team but the draft's frame did not show
  its name in time. It passed 10× with `--repeat-each` and in the next full
  run. The snapshot was lost to the repeat run; keep `test-results/` next
  time.
- **Flaky: `roster-damage.spec.ts:301` "a sync that moved ONE champion’s
  gear re-measures only her"** failed once in a full `npm run test:e2e`
  (1199 passed): the poll at line 329 waited for `[null]` and
  read `[null, [61]]` — the targeted sweep came BEFORE Sync was pressed. It
  passed 3× and 5× alone. The suspect: `store_get: afterCalls(1, …)` flips
  to the synced store on the second read, and an opening that reads the
  store twice gets it early. `afterCommand("store_sync", …)` is not the
  fix: with it the store never moves after Sync (tested), so the sync path
  reads the store through some other command — find which, and flip on it.
  The test at line 372 shares the fixture.
- **Flaky: `battle-exact.spec.ts`, 14 of its tests at once** (among them
  line 360 "with the game on Auto the card keeps the formula", line 443 "on
  the enemy's turn the Try row stays" and line 521 "a move that lands as
  played ahead is dropped off the roll-out") failed in one run of the
  battle, plan, Teams and routine-arena specs (285 passed beside them),
  each with `TimeoutError: locator.click: Timeout 5000ms
  exceeded`. That run took 4.1 min against 1.9 min for the same specs
  after, with the game and the dev app running beside it. They then passed
  19× alone, 76× under `--repeat-each 4` and in the next run of all 299.
  `test-results/` was overwritten by the reruns. The suspect: every test of
  one file timing out on its first click is load on the page's first
  render, not one spec's logic. Keep `test-results/` next time.
- **Flaky: `equip-dialog-layout.spec.ts` "a batch keeps its title and
  verbs in place through every phase" and "the dialog's own box never
  resizes"** failed in two runs of the five equip specs while tsc and
  ESLint ran beside them: after Stop, "Check and resume" never
  appeared (`toBeVisible` timed out, spec lines 181 and 199). They then
  passed 8× alone, 84× in a `--repeat-each 3` of those specs and in a full
  `npm run test:e2e` (1193 passed). The page snapshot was not kept. The
  suspect: Stop is read only BETWEEN champions and the mocked first write
  (`openBatch` `writeMs`, 1.2 s) settles before a loaded click lands, so
  the walk finishes and shows Close. A longer `writeMs` alone does not fix
  it: "Check and resume" then waits out the write past the 5 s expect
  timeout. A mock gate the test releases after the click would. Keep
  `test-results/`.
- **Flaky: `equip-save-to-team.spec.ts:315`** timed out at its first
  `page.goto("/")` once, in a run of the optimizer and equip
  specs while three other Playwright runs and vite builds shared the
  machine. It passed under `--repeat-each=3`. Nothing in the spec runs
  before the navigation, so the suspect is the dev server answering late
  under that load, not the spec; if it comes back on a quiet machine,
  start from the server's first response time.
- **Flaky: `equip-save-to-team.spec.ts:358`** "the team dialog tags what it
  proposes, before anything has moved" failed once in a full `npx playwright
  test` run (1249 passed beside it); its error was not kept. It
  passed 10 of 10 alone, 8 of 8 under `--repeat-each=8 --workers=12` with
  `optimizer-panels.spec.ts`, and in the next full run. Next time it fails,
  keep the error context: the suspect is the Tag menu's submenu
  ("Tag gear", then "Arena") opening while the dialog still settles.
- **Flaky: `gear-sfc.spec.ts`, `gear-select-by.spec.ts` and
  `gear-reworked.spec.ts`, many tests at once** failed in one full
  `npm run test:e2e` (41 failed, 1211 passed) while the dev app
  of this checkout ran and three `cargo-nextest` runs of other checkouts
  shared the machine. The errors were `locator.click: Timeout 5000ms
  exceeded` and `toBeVisible`/`toBeEnabled`/`toHaveValue` with "element(s)
  not found"; the run's output was cut to its last lines, so which line of
  which test is lost. They passed together alone (29), 155 of 155 under
  `--repeat-each=5`, and in the next two full runs (1252 passed on a quiet
  machine). The suspect is the load, not the specs; if they fail on a quiet
  machine, keep the whole output and `test-results/`, and start from what
  the Gear page renders after its first sync.
- **Flaky: `team-reorder.spec.ts:72`, `team-shared-pool.spec.ts:94` and
  `:132`, `team-unnamed.spec.ts:171` and `:197`, `teams-field.spec.ts:186`**
  failed together in one full `npx playwright test --workers=2` (1286 passed,
  18.8 min), right after a default-worker full run on the same
  machine had 34 failures, most of them `page.goto: Test timeout of 15000ms
  exceeded` and `locator.click: Timeout 5000ms exceeded`. The six passed 38
  of 38 with `--workers=1` and 114 of 114 under `--repeat-each=3`. Their
  errors were filtered out of the output. The suspect is load again; next time
  keep the whole output and `test-results/`.
- **Flaky: `npm run test:unit`, nine files in a row** (`keyLegTagKey`,
  `keyLegTwins`, `legLog`, `lineSearch`, `modelReadsGear`, `moveList`,
  `pace`, `playAheadStore`, `rosterOrder`) failed together in three runs,
  then passed in five later runs. Every failing run overlapped
  edits to `src/` files (catalogs, a new `.tsx`); the suspect is the vite
  module runner (`scripts/app-modules.mjs`) reloading mid-run. The errors
  were filtered out of the output: next time keep the `FAIL` line's stack.
- **Flaky: whole workers time out at their first click**
  (`battle-run-console`, `teams-field` and `teams-from-battle`, 14 tests; one
  each of `gear-accordion` and `settings-default-enemy`). One full run at six
  workers: `locator.click: Timeout 5000ms exceeded`, waiting for
  a navigation button the page snapshot shows. The five files then passed
  together at six workers. The next full run failed only
  `plan-board.spec.ts:709` (its "Add a line" click hung in "performing click
  action"), with the CPU at 93 % from OneDrive, Defender and another
  project's build. That test then passed 20 repeats. Two more full runs at
  three workers failed 20 and 11 other tests the same way, so fewer workers
  do not help. App start was no slower than on the commit before. Start from
  the machine's load while the run goes, not from these specs.
- **Flaky: `face-cards.spec.ts:295` "a day's line shows the gear its own
  team put on"** failed once in a full `npx playwright test` run
  (1621 passed beside it, nothing else running), then passed
  100× (the whole file, `--repeat-each=10`). The error was filtered out of
  the output and the repeat cleared `test-results/`. The suspect: its
  second `cardOf` hovers "Before" while the "Placed" card is still fading
  out after `mouse.move(2, 2)`, so `[data-face-card]` `.last()` can read
  the closing card. Next time keep `error-context.md` and check which card
  it read.
- **G1 Prompt before destructive actions** (sells, preset writes, rank-ups)
  — plus an audit log for every destructive action + battle result. EQUIP is
  settled: ONE preview→confirm dialog (`EquipPlanDialog` in
  `src/equipPlan.tsx` — the bridge plans against the LIVE equip map, the user
  confirms the exact per-slot moves) serves the optimizer, the presets batch
  and the champions table's spare-gear fill; route any new gear write through
  it rather than inventing a second pattern. Open here: the same treatment
  for the OTHER destructive verbs, and the audit log.
- **G2 Per-account store ("index.db") lacks history, a shown sync diff and a stale-sync nudge.**
  The store is `src-tauri/src/store.rs` (accounts keyed by social id; snapshots, saved+locked builds, optimizer settings).
  - **History**: auto-persist fight recordings (today in-memory, manual export per fight), battle results and the sell/audit log (G1) in the same `index.db`.
  - **Snapshot diffing**: SHOW the diff (what changed since the last sync) and nudge a stale sync after battle/sell tasks.
  - **Verify live once** that the per-account tasks doc (`tasksDoc`, keyed by um-id) migrates from `tasks.json` and the daily trigger skips another account's docs.
- **G3 Refresh-after-patch: some checks are verifiable only by invocation, and `/ui-tree` is unconfirmed.**
  Runbook and tools: `docs/reference/game-update.md`, `npm run game:verify` / `game:refresh`, `--example gear_rehearsal`.
  · Settle the "info: verifiable only by invocation" checks — method names, dungeon region ids.
  · Re-validate `/ui-tree` (the client exited serving it on an earlier version — unconfirmed; see the runbook's cautions).
- **G7 Game restarts resurrect a STALE plugin.** Seen live: the
  game's own relaunch (language switch) came back WITH a bridge — but an
  old plugin build (no `/view-containers`, no `root=app`), which mimics
  game drift in `game:verify`. Something loads BepInEx on plain launches
  (leftover doorstop in the game folder, or env inheritance from the
  injected parent) with an outdated DLL. Find the load mechanism, `game:clean`
  it, and make bridge-inject warn when the running plugin predates the
  workspace (a `/status` build tag would do).
- **G4 Code signing** for the installer (SmartScreen).
- **G5 Persistent battle history** — blocked: the game's `battleResults` file
  does not exist on the current version.
- **G7 e2e under load: 60 unrelated specs time out at 16 workers.**
  `check:full` (Farm branch) failed 60 specs across the stage
  picker, chat window, team sharing and optimizer seeding, all as 5 s
  `toBeVisible`/`locator.click` timeouts, while the machine sat near 50 % CPU
  from other processes (`build:bundle` alone took 132 s). The same bundle passed
  them with 2 workers and passed the whole suite (1397) with `--workers=8`.
  Start: cap `workers` in `playwright.config.ts` by core count or load, or
  find which waits read during a transition and pass only on an idle machine.
- **e2e: a battle "one minute ago" is yesterday's at 00:00 UTC.** About ten
  specs date a battle `Date.now() - 60_000` and look for it in Today; the game
  day turns at 00:00 UTC, so a test in that minute sees 0 rows
  (`arena-battle-clan.spec.ts:32`, once in a full run). Start: one helper that
  never dates before `dayStartMs(now)`, used in place of the literal.
- **G8 A stamped sellfile while the store cannot open**: untested.
  `StoreShelf::load` and `save` fall back to the folder while the `Store`
  state is absent (`src-tauri/src/sellfile_shelf.rs`).
  Confirm a stamped file in `sellfiles/` still loads. Start at the first
  store-open failure reported, or write a test of that path.

## H. Capture follow-ups (from our own live sessions)

TM slot4 anomaly (possible `TeamGuardian`; see
`docs/reference/data/turn-meter.md`) · exact tick-grid constant (cosmetic) ·
whether a direct TM-fill skill respects the 300 cap on living units ·
`generator.SelectTargetManually(int)` semantics (worked around via
`CreateCmdManually`, still unexplained). A future CB player re-derives its
boss-specific mechanics live with our own tooling when it lands (E-tier).

## J. Agent access: open tasks

- **G5 The API brain against a real server.** Ollama is not installed on
  the dev machine, so `apiProvider.ts` (schema mode's `json_schema` →
  `json_object` fallback, native `tools` → schema fallback) has only run
  against the Playwright mock. Install Ollama, pull a small tool-capable
  model, "Use this API" in the picker, ask for `app.status`.

## I. Live checks (need the game)

Each needs the live game or the next game patch; none has e2e coverage.

- **On a live account, before a release**
  · Shut a real PC down once through a routine and once through a farm with
    shut-down on, and once with Windows locked and its tick on: the
    `InitiateShutdownW` call (`src-tauri/src/shutdown.rs`), its
    `ERROR_MACHINE_LOCKED` answer and the question timers have not run live.
  · Equip with a finished background run whose results nobody saw; confirm
    the champions are freed (the see-or-clear route in `free_held_heroes`).
    Writes to the game.
  · Classic and Tag Team Arena beside a Background Multi-Battle (game
    11.90): the routine's arena-beside-run rule, its manual and the user
    guide rest on the patch notes, not a probe. Check at the first live
    arena step beside a run.
  · Gear sync after a battle: the patch path (the bridge's `continues`
    ticket, `ArtifactReader.Index`) has not run live. After
    `npm run bridge:inject`, farm two battles; the log should read "vault
    patched" across each result. If a walk lands mid-rebuild, guard
    `artifacts_raw` like `settled_index`.
  · Shared engine buffer pools (Best move's default copies) were proved
    byte-identical on one fight only. Repeat the `battle.copyFight`
    `sharePools: false` comparison on a Hydra or Chimera fight; if they
    differ, flip the default back.
  · Live Arena's own turn timer is not read: when its first 15 s starts
    against the app's `seen` (`[la turn]` lines, docs/battle-runs.md) is a
    guess. Look for it on the BattleHUD context in a Live Arena battle (the
    draft keeps its own at `_phase/_draftTimer/_timer`); add the read to
    SSOT `liveArena` and the line.
  · The Smite blessing badge on a board with Smite: `effectTextBlessings`
    maps it to Brimstone (4101) with no captured status.
  · Worn gemstones (`relic.stones`, ChampionReader): the slot read has not
    run live. After `npm run bridge:inject` and a sync, the Optimizer's
    Relic card should list the worn relic's gemstones as the game shows
    them. Whether Live Arena gemstones work only there is unprobed too
    (SSOT `relics._liveArenaStoneGroupComment`).
- **Pre-play with the game's Auto and custom skill instructions**
  (`AUTO_PLAN`, `docs/battle-runs.md`): the plain case is measured; a team
  whose champions carry the game's own per-champion Auto settings (a skill
  set to "never" or "first") is not. Set one in the game, play it with
  pre-play On, and compare the copy's moves with the game's turns. Blocked
  on the account, not the app: every saved team's
  `SkillPrioritiesSetups` reads `PriorityBySkillId` null, so no team carries
  instructions yet, and setting one is a change in the game the player
  makes.
- **With the release version: review the Farm's History** after its first
  runs, and compare it with the game.
  · Why each run ended, its battles and energy, the silver by source.
  · Rank-ups, feeds and brews: who was used up and for whom.
  · New gear: upgraded, kept and sold as the sellfile says.
  · A stage not won yet with Super Raid on: the first win at ×1, then Super
    Raid (the restart in `src/farm/run.tsx`, seen only on the mock).
  · Sand Devil and Phantom Shogun at stage 25: the Chaos Dust or Powder won
    against the estimate (about 0.08 a win, inferred from the drop table).
- **Effects are partly not drawn**: what is still left out is listed in "What is not drawn"
  in `plaCast/docs/models.md`; the work happens in plaCast.
  Context: `docs/champion-models.md`.
- **Skins are not shown**: `gameart::looks` reads the default look of each form only; the
  game data it reads lists the others beside it.
  Context: `docs/champion-models.md`.
- **Idea, not decided**: a model, scene or battle move, very faint and
  picked at random, behind plain dialogs.
  Context: `docs/champion-models.md`.
- **After the next game patch** — re-read each, and fix
  `shared/game-surface.json` if it moved:
  · The Farm's drops, silver and sale prices: run
    `node scripts/dump-stage-potions.mjs` with the game running
    (`npm run game:refresh` does not) and check a Potion Keep's wins.
  · The Events tab's reward pictures (`itemHelperType`, `itemIconMethod`):
    after `npm run game:refresh`, look at the milestone tiles.
  · `areaArt` (BattleModes sprite names, read off the client bundle):
    open Places and confirm the area pictures draw; a renamed
    sprite drops the art silently.
  · Held-champion gear rule: the game locks only the champions a background
    run holds, and the routine equips the rest beside it — one probe
    (`keyLegs.background._heldComment`). If an equip beside a run is refused
    for a champion not in it, revisit `EQUIP_IN_BACKGROUND` in
    `routineRun.tsx`.
  · Iron Twins refill price (`keyLegs.ironTwins.refillGems`, in its buy
    window) and the region `openDays` rotation (read).
  · `battle.formula.champEffects`: the effect kinds still name the skills'
    effects (matched against the skill corpus); a renamed kind
    drops champions from the Champions effect filter silently.
  · `bossPhases`: the Demon Lord and World-Killer boss-turn thresholds
    (from turn 10/20/50 and 11/16/21) were read off the passive
    descriptions; they draw the Turns graph's marks.
  · `bossTurnCaps`: the Tainted Demon Lord cap (75, stages
    15019001-15019005) is the owner's statement, not read off the game.
    Replace it once the engine's own turn counter is found.
  · The held static reads: Cursed City stage record, Faction War open days,
    arena free-list timing, the Live Arena schedule and the Tag Team session
    times. If a stage, crypt or free-list wait stops resolving, fix it there.
- **Flaky under load: timeouts when the machine is busy.** A `check:full` of
  the combined branch (1892 passed) failed 15
  tests in one burst while other worktrees ran `npm ci` and Playwright (73
  node/chrome processes): `cameras.spec.ts:24` (copies poll Expected 1,
  Received 0 after 5 s), `farm.spec.ts:293/308/318/358/370/382/489/504/539/575`
  (`locator.click` 5 s timeout on a visible, stable `farm-place` button),
  `mastery-fill-filter.spec.ts:85` and `max-ascended.spec.ts:38/71` (nav
  button click 5 s timeout right after goto), `max-booked.spec.ts:61` (15 s
  test timeout). All pass alone, 3x with 2 workers, and 150/150 farm +
  max-booked with 4 workers on base and combined (1.1 vs 1.3 min). Start: a
  click on a stable button taking over 5 s means the main thread is blocked
  (a long task on Farm or at app start) — measure long tasks under CPU
  throttling.
  Met again: `upgrade-run.spec.ts:446/469` failed in `openPage` (`nav.ts`
  :11, the Gear nav click) in a 2-worker run of upgrade-run, champ-own-aura,
  page-manuals, optimizer-results-layout and gear-statistics while other
  sessions loaded the machine; upgrade-run then passed 54/54 alone with
  `--repeat-each=2`.
  Met again: `farm.spec.ts` "the Events card's Reset drops the picked
  targets" failed in `openPage` (the Farm nav click, 5 s) in a 2-worker
  `check:quick -- farm` while a UX agent ran its own Playwright in a
  worktree; it then passed 15/15 with `--repeat-each=15`.
