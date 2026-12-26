# Battle engine

## Safety rules — read BEFORE probing anything (each cost a killed game)

1. **Never invoke a method whose parameter TYPE you have not read.** Passing
   a `BattleHero` to `MakeSkillCommand(TurnAction)` kills the game instantly.
   `/context-inspect` dumps parameter types — read them first.
2. **Never walk battle-state paths after a fight ends.** The engine tears the
   objects down; check `State.BattleFinished` (or that `[DV] BattleHUD` is
   still open) first. `autopilot::battle` already guards this. (Lesson #5.)
3. **Never index a `List<T>` of value types** (`List<int>`) with `#N` — the
   walker refuses it now; read `elementType`/`values` from the list's dump.
   (Lesson #2.)
4. **Raw element walks must be opt-in**, gated on the class really being a
   `List`/array, with counts clamped to the backing array length. (Lesson #3.)
5. `/assets?q=` only sees sprites already instantiated in memory. A miss there
   does NOT mean the asset is absent — check `/bundles` + `/bundle-assets`.
6. Prefer read paths that have already run safely; treat any NEW dump path as
   a crash risk until it has.
7. **A stage's `Formations.#N` object kills the client**. Walking
   INTO a formation record — `StaticData.StageData.StagesById.<id>.Formations.#0`
   — took the game down instantly, no managed exception, nothing after it in
   the BepInEx log. Its CHILD list is safe and is what the corpus is built from
   (`…Formations.#0.HeroSlotsSetup`, thousands of stages, never a hiccup), as
   is the stage's own `Modifiers`. Read the children, never the formation
   itself. This is rule 6 in the concrete: a path that has not run before is a
   crash risk even when its neighbours are proven.
   ⚠ **Not every dead client is a bad probe.** The next `tauri dev` start
   KILLS the game when a bridge source changed — `shared/game-surface.json`
   included (a Rust-only edit no longer does) — so an SSOT edit made while the
   game is up looks exactly like a crash from whatever you probed last. Check that first (MEMORY.md, "the game dying is
   usually the build"); an hour was once nearly spent blaming a
   `Formations` walk that was innocent.
8. **LOOK at the game before theorising** — `pwsh scripts/game-screenshot.ps1`
   captures the client window and prints the PNG path. A probe result and the
   real screen disagree more often than you'd think: a blocking message box,
   an ad overlay, a locked feature, or a silently truncated dump all read as
   "the game did nothing". The script picks the largest visible top-level
   window (the BepInEx console is the other one), restores it from the
   off-screen spot Plarium Play parks it in, and falls back to a screen copy
   when `PrintWindow` hands back a blank frame. Dismiss the launch ad/offer
   overlays with `/overlay-close-all` first, and any `MessageBox` per
   SSOT `ui.messageBox`: not its report/support button, the fault is our own.
9. **A blessing record's `GradeBonuses` kills the client when walked by
   entry**: `StaticData.DoubleAscendData.Blessings.#0
   .GradeBonuses._entries.#5.value` — a `Dictionary<DoubleAscendGrade,
   User.BlessingBonus>` whose values are USER-model objects — took the game
   down on the first read, no managed exception, nothing after it in the
   BepInEx log (the Formations signature, rule 7). The dictionary's own dump
   (`entries` by name) and the neighbouring `BlessingStatsByRarity` walk
   (`_entries.#i.value.#N.StatBonusByKindId._entries.#j.value`, the
   mastery-bonus pattern) are fine and are what the awakening corpus is
   built from. Nothing needs `GradeBonuses`; do not walk it.
10. **An arena log ROW walked as itself took the client down**:
    `/inspect?path=Arena.ArenaData.Logs.#10` — the client was gone the moment
    it was asked (no build, no SSOT edit, no app restart around it; the
    Formations signature again). The list's own dump (`Arena.ArenaData.Logs`,
    each row's scalars as `items`) and the row's CHILDREN
    (`Logs.#N.Time`, `Logs.#N.OpponentSetup.HeroSlotSetups`) are what
    `autopilot::arena::defence_log` reads every visit and are fine. Read the
    list or a child, never the row object.
11. **Never pass a game guard (`UserReadGuard`, `UserEditGuard`) as a `new:`
    spec**. Its ctor takes the game's user lock and only its
    `Dispose` frees it; `new:` drops it undisposed, so the lock stays held
    and every later battle start hangs on the spinner — no crash, the game
    just stops answering edits until it is restarted. Pass it as `use:`,
    which the bridge disposes when the call returns. The tell is the GAME's
    log (`log.txt` in its build folder): `Possible deadlock on user guard
    opening` about 15 s after the call (MEMORY.md, "a battle start that
    hangs on the spinner").
12. **Never call `Get(i)` on an `Int32[]` through `/context-call`**.
    A held DTO's `Il2CppStructArray<int>` member answered
    `get_Length` fine; `Get` with `arg=0` killed the client on the spot,
    no reply. Read a value array from its dump, never by its indexer
    methods (rule 3, the array side of it).

## Nullable<Fixed> decode — SOLVED

Long-standing blocker (shield strength read as garbage, effect proc `chance`
undecodable → corpus sentinel −1). Cause: .NET lays `Nullable<T>` out as
**`hasValue` first, then `value`** — with `T = Fixed` (8 bytes, aligned 8)
the struct is 16 bytes and the payload sits at **offset + 8**. Every read at
the field's own offset therefore returned the FLAG (1/0), not the number.
Confirmed live on `AppliedEffect`: `InitializedShieldValue @144`,
`ShieldValue @160`, `CocoonValue @176` — a clean 16-byte stride, with the
field offset reading exactly 1 on units that had a shield.

The walker now emits `has` + `value` for every `Nullable` field (`value` is
the +8 payload, still `fixedScale`-encoded). Consumers read those, never the
raw `i32`/`i64` (SSOT `battle.effect.nullableHas` / `nullableValue`;
`autopilot::battle::nullable_fixed`). This also unblocks: `IgnoreDefValue`
(now on `EffectView`), `DamageThreshold`, `Counter`, `StoneSkinStrengthValue`,
`BombMultiplierValue`.

**MANAGED-side rule differs (solved, second half of the same
blocker):** the +8 rule above is for Nullable fields read INLINE by the raw
walker. When the interop layer returns a `Nullable<T>` (e.g. the skill-effect
`Chance` in the static-data dump), il2cpp has BOXED it — and boxing a
`Nullable<T>` yields **null (empty) or a boxed T**, never a boxed nullable.
The interop wrapper still applies Nullable-layout offsets to that boxed-T
pointer, so BOTH its accessor pairs (`HasValue`/`Value` and the lowercase
field pair) read past the object — every present chance decoded as the same
pool-adjacent garbage. Correct decode: wrapper `Pointer` → verify the class
is `Fixed` → payload at the boxed-value offset (+0x10). Verified live:
Pierce 0.4 / Grave Chill 0.2 / Art of Pain 0.3, matching their tooltips; the
corpus' `chance: -1` sentinels are gone (`SkillStatic.TryNullableFixed`,
`Inspector.TryScalar`).

## CRASH LESSON #7: allocate il2cpp objects through INTEROP, never raw

The first cut of int-array marshalling built the argument with the raw exports
`il2cpp_array_new_specific` + `il2cpp_gchandle_new` (root it so the il2cpp GC,
which does not scan CLR locals, cannot move/collect it mid-call). It killed the
game twice — no Unity crash dump, no managed exception, a native access
violation.

**The first diagnosis was wrong.** The initial theory blamed the ARGUMENT (hero
ids passed where preset indices were expected). A log bisect (each native step
announcing itself, since an AV is uncatchable) disproved it: the allocation and
the element writes both completed —

```
array: class=Int32[] len=3 · array: allocated 1644A936E40 · array: filled   ← then dead
```

— and the second crash came from `probe=1`, which **invokes no game method at
all**. The fatal step was the raw `il2cpp_gchandle_new` rooting call.

Fix: allocate through the interop layer —
`new Il2CppStructArray<int>(n)`, fill it, pass `.Pointer` as the argument slot
and `GC.KeepAlive` the wrapper across the invoke (the wrapper IS the root).
Verified live: `arrayClass Int32[]` matching the callee's parameter class, with
`[11,22,33]` read back out of the built array.

Rules taken from this:
1. Prefer `Il2CppInterop`'s allocation types over raw il2cpp exports. The raw
   API is fine for READING (that is all the walker does); creating and rooting
   objects is what the interop layer exists for.
2. New arg-marshalling proves itself WITHOUT invoking game code:
   `/context-call…&argInts=…&probe=1` builds the array, reads it back through
   the walker and stops. Split "is the marshalling right" from "is the argument
   right" — otherwise a crash has two candidate causes and you will pick wrong.
3. When an AV has no dump and no exception, LOG-bisect it: print before each
   native step, crash, read the log tail. That is what corrected this entry.
4. Zero-arg and array `/context-call`s now RENDER their return value, so an id
   space is read from the game (`SelectedHeroIds()`) rather than guessed.

## CRASH LESSON #6: don't walk a STRUCT's fields from a collection cell

Dictionary values are sometimes composite value types —
`StatImpactByEffects._statsImpactByEffect` is
`Dictionary<Int32, ValueTuple`3>`, the per-effect stat deltas C5 wants. A
decoder that enumerated the tuple's fields (`il2cpp_class_get_fields`, each read
at `value + offset − headerSize`) **killed the game three times** in a row,
including with static/literal fields filtered out and every read clamped to the
value's size. Best explanation: a generic value-type instantiation reached only
as a dictionary VALUE has never been class-inited, so its field metadata isn't
valid to enumerate (reference classes we walk always have live instances).

Rules taken from this:
1. A collection cell holding a composite value type renders as
   `{"type":…,"decoded":false}` by default — never guessed bytes, never an
   unguarded field walk. **An opt-in decoder now exists**
   (`/context-inspect…&decodeCells=1`, A11): it calls
   `il2cpp_runtime_class_init` on the cell's class FIRST (the missing step that
   caused the crashes), then walks instance fields with every offset checked
   against the struct's own instance size, reading each field at its own width;
   one nesting level recurses, deeper renders as a marker. Any inconsistency
   rejects the WHOLE cell back to the undecoded marker — a partly-guessed
   struct is worse than an honest one. Status: **VERIFIED on populated
   cells** — see below.

## Per-effect stat deltas — DECODED (was BACKLOG A11)

`BattleHero.StatImpactByEffects._statsImpactByEffect` is
`Dictionary<Int32, ValueTuple\`3>` and decodes cleanly with
`&decodeCells=1`. Captured live in a dragon fight (SSOT
`battle.hero.statImpact` / `statImpactDict`):

| tuple slot | meaning |
|---|---|
| `Item1` | the stat delta as **`Fixed` raw i64** — divide by `battle.fixedScale`. A FRACTION for percent stats (0.05 = +5 %), an ABSOLUTE for flat ones (75 = +75 DEF) |
| `Item2` | **`StatKindId`** — Health 1, Attack 2, Defence 3, Speed 4, Resistance 5, Accuracy 6, CriticalChance 7, CriticalDamage 8, CriticalHeal 9, IgnoreDefence 10 |
| `Item3` | `EffectContext` — the source (renders as a type marker; one level deeper) |

The **key is the effect id**, and for mastery-granted effects it is the mastery
skill id × 10 + a variant index. Three entries from the capture, each matching
the mastery's published value exactly — which is what proves the decode rather
than merely "it returned numbers":

| key | mastery (`/skill-names`) | Item1 | Item2 | reads as |
|---|---|---|---|---|
| 5001131 | Deadly Precision | 0.05 | 7 | +5 % C.RATE |
| 5001221 | Keen Strike | 0.10 | 8 | +10 % C.DMG |
| 5002121 | Tough Skin | 75.0 | 3 | +75 DEF |

So masteries fold their stat grants through this same dictionary — C5 can now
read real per-effect deltas (and C3's counters sit alongside).

### Driving a fight turn by turn (the rig that captured this)

`cargo run -p autopilot --example battle_probe -- <region> <row> [turns]`
starts a dungeon fight and advances it ONE turn at a time
(`battle_drive::flick_auto`), dumping state between turns. With auto-battle on,
a strong account finishes the fight before any probe can sample it — which is
precisely why this stayed unverified for so long.

**The in-battle Auto flag is a REMEMBERED client setting.** It survives from the
previous fight no matter what the selection dialog's auto checkbox said, so a
battle started with `auto_battle = false` can still come up on Auto — and
`flick_auto` then correctly refuses to act ("Auto already ON — left untouched")
while the fight auto-plays and the caller believes it is stepping.
`battle_drive::ensure_manual` forces it off; call it by POLLING for the HUD, not
after a fixed sleep, or Auto gets several free rounds first (observed: the
fight was already in round 3).
2. Any raw field walk must still filter to INSTANCE fields
   (`il2cpp_field_get_flags` without `STATIC 0x10` / `LITERAL 0x40`): a static
   field's "offset" indexes static storage, not the instance. `DumpContext`
   now applies this filter (`Il2CppUi.IsInstanceField`).
3. Test harnesses must honour lesson #5 themselves — one of the three crashes
   was a polling loop that kept walking as an auto-fight tore down, because the
   `BattleFinished` check had been dropped from the script.

## CRASH LESSON #5: never walk battle state after the fight ends

`BattleSnapshot` already treats `BattleFinished` as "not in battle" because the
engine TEARS DOWN the battle objects once a fight resolves. That guard exists
in `autopilot::battle`, but an ad-hoc `/context-inspect` on
`…/State/FirstTeam/Heroes/#N` has no such protection: run it just after a
battle ends and the walker follows freed pointers, killing the game.

Rule for manual probing (the code path already does this): read
`State.BattleFinished` — or simply `/views` for an open `[DV] BattleHUD` —
BEFORE walking any battle-state path, and stop the moment a fight resolves.

## CRASH LESSON #3: opt-in only for raw element walks

The primitive-list dump from lesson #2 ran at the END OF EVERY `DumpContext`,
gated only on "does the element class look like a value type". But
`il2cpp_class_get_element_class` answers for NON-array classes too, so dumping
an ordinary object (`ClientBattleMode._selectedSkillData`, a `SkillData`)
"found" elements inside it, read past the object, and killed the game.

Rule: anything that walks raw element memory must be gated on the object
REALLY being a collection — class name `List\`1…` (with `_items`/`_size`) or
`…[]` — never on a duck-typed probe. Element counts are additionally clamped
to the backing array's own length and a sane maximum.

## CRASH LESSON #2: primitive lists

Indexing a `List<int>` with `#N` (the relic's `SkillIds`) read the inline int
bytes as a POINTER and killed the game — the same fault class as the hero
dump, on the one path that lacked the guard (`ElementAt`'s `List<T>` branch
checked `_items`/`_size` but never the ELEMENT type). Fixed: the branch now
refuses value-type element lists, and primitive collections are instead read
safely as numbers from the list's own dump (`"elementType"`, `"values"`, up
to 256 entries). — full per-unit state (live capture)

Captured live during a Classic Arena manual fight. **The complete
battle simulation — both teams' units with HP, turn meter, stats, skills, and
effects — IS in the client model.** (It has to be: the client runs the
opponent's defense AI.) It is not on the HUD context; it hangs off the battle
engine, reached from a HUD action delegate's target.

## Path to the engine (from the BattleHUD context)
The battle `State`'s action delegates are bound to the engine, so follow one to
its `m_target`:

```
[DV] BattleHUD
  <CurrentState>k__BackingField            (State)
    SelectSkill                            (Action`1 delegate)
      m_target                             → ClientBattleMode      ← the engine
        Processor                          → BattleProcessor
          <Context>k__BackingField         → BattleContext
            State                          → BattleState
            Setup                          → BattleSetup
```

- `ClientBattleMode`: `Processor`, `_actorsUI` (Dictionary of unit UI), events
  `BattleStarted / CommandApplied / PreCommandApplied / BattleFinished`.
- `BattleProcessor`: `<Context>`, `Journal`, `_record`, `EngineVersion`.
- `BattleContext`: `Setup`, `State`, `Statistics`, `_decisionMaker` (the AI).
- `BattleState` (55 fields): `FirstTeam`, `SecondTeam`, `ActiveHero`,
  `CurrentRound`, `CurrentTurn`, `IsPlayerTeamFirst`, `BattleFinished`,
  `FocusedHeroId`, `_allHeroesCache`, …
- `BattleSetup` (43 fields): `FirstTeam`, `SecondTeam`, `StageId`,
  **`HeroesAiPresetId`** (opponent AI preset), `Modifiers`, `MaxTurnsCount`, …

## Turn counters: three different numbers (live, Chimera)

`State.CurrentTurn` is **not** any one unit's turn count — it ticks for every
unit on both teams, and the HUD's `_heroesTurns._currentTurns` mirrors it. A
rule phrased "the enemy has had 3 turns" wants `BattleHero.TurnCount`, the
unit's own counter. Read simultaneously in one Chimera fight:

| field | value | what it counts |
|---|---|---|
| `State.CurrentTurn` / HUD `_currentTurns` | 57 | every unit, both teams |
| `State.PlayerTurnCount` | 53 | the player's turns |
| boss `BattleHero.TurnCount` | 3 | that unit alone |
| champions' `TurnCount` | 14/10/11/10/9 | each unit alone |

**Verified against the game's own HUD** in a second fight: `TurnCount` 18 while
the panel read "CHIMERA TURN COUNT: 18/65", with `CurrentTurn` at 201 in the
same instant. So the Chimera counter the player sees is the BOSS's `TurnCount`,
and its 65 cap is the mode's own, NOT `MaxTurnsInBattle`.

`State.CurrentRound` (1 here) is the round, and `MaxTurnsInBattle` (1500 — 1000
in Hydra) the cap on the ALL-UNIT `CurrentTurn`, shown as the HUD's `_maxTurns`.

Note the HUD context's own `<CurrentState>` has **no** `CurrentTurn` field —
only `CurrentRound`. The engine `BattleState` behind `statePath` is the one
that carries it.

## The engine's own per-command results — the hook (live)

Everything a snapshot diff can only guess at — the damage of each hit and
whether it was a crit, the heals, whether an effect LANDED or was resisted,
the allies an ally attack called in, the extra turn a champion earned — the
engine reports itself, once per command, as the RETURN VALUE of
`BattleProcessor.ApplyCommand(BattleCommand)`: a `List<ProcessorResult>`.
The plugin's `BattleEvents` (a Harmony postfix on that method, installed
through `/battle-events?install=1` with the type and method from SSOT
`battle.events`) keeps the command and the list in a ring of 96, and each
record is walked through the ordinary `/context-inspect(-many)` routes as
`dialog=@battle-event:SEQ` (the list; paths start at `#N`) and
`@battle-event-arg:SEQ` (the command). `scripts/battle-events.mjs` prints
them; `autopilot::battle_events::read_from` is the recorder's reader and
`recorder_history` turns them into the move list's EXACT rows, each with
the board its turn starts on (`recorder_board`). `cargo run -p autopilot
--example battle_events` reads the held records through that same reader
and prints rows and boards — the check after a game update, no fight needed.

### Shadow processor — BUILT and verified

A second `BattleProcessor` beside the live fight, driven by
`scripts/battle-shadow.mjs` (the probe rig) and `autopilot::battle_shadow`
(the app: `shadow_estimates` behind every estimate on the battle screen for
the acting unit, the stepped session `shadow_open` / `shadow_advance` behind
every play-ahead and the move list's "Try") through the
bridge's held-object primitives (`meta-model.md` "Objects held across
requests"; SSOT `battle.shadow`). `cargo run -p autopilot --example
battle_shadow` is the live check of the app's driver.
Verified on Doom Tower Hard 89, three casts, two played live afterwards:

- **Build**: `Clone()` the live Setup (a DEEP copy — the clone's team
  setups are different objects — so the live setup is never touched),
  `new BattleProcessor(clone, new EmptyBattleJournal(), false)` — the live
  one's journal IS an `EmptyBattleJournal`, and the third ctor bool is
  `isPlayerTeamFirst` (its parameter name, read; the flag is set
  on the state after the start, below) — then `StartBattle()` (21 phases) and
  `ApplyCommand` per entry of the live `_record.Commands`. 22 ms for the
  build; a replayed command costs ~2.5 ms (Doom Tower 89: 20
  commands, build included, 55 ms).
- **A point a shadow reached is cast back from its own record** (verified,
  Doom Tower 89): the shadow's `_record.Commands` holds every
  command it applied, the replayed live ones first (0 at turn one, 3 after
  three AI moves; 6 = 3 live + 3 ahead), so replaying that list into a fresh
  shadow lands on the same turn, unit up and HP, and the next move plays
  identically, hit for hit (`battle_shadow::hold_fork` / `cast_from_fork`).
  The list is the shadow's own and grows with a move tried on it, so the
  count is taken when the point is kept.
- **A move can swap the processor's context** (seen, Classic
  Arena: Galathir's second-form A2 on a shadow whose record replayed his
  Metamorph). The context held at the build then reads a null `State`, while
  `get_Context` on the processor reads the board. `battle_shadow::apply_piped`
  takes the context afresh when the board after a move will not read, and
  says so (`Moved::reheld`): the AI's objects were made on the old context.
- **A wave's last kill brings the next wave in within the same command**
  (seen, Doom Tower 89): a shadow stepped move by move never
  shows the cleared board — the next read already holds the new wave at full
  HP, and `ShadowBoard::over` stays false. A reader that compares boards
  across that command (BEST's window) has to see the clear itself: every
  enemy the window began with dead or gone.
- **No setup exists before the fight starts** (read with
  `/find-types` and `/probe-type`). The `BattleSetup` (seed, both teams,
  stage) reaches the client as the start request's answer: the battle loading
  dialog's `BattleSetupState` is built from the setups the server sent
  (`BattleSetup` or a list of them, plus a `BattleRequestSourceId`), and
  `BattleSetupsCache` only keeps them on the device. No client type builds
  one from a team and a stage. So a shadow before turn one would need a setup
  made by hand and a made-up seed, which is a guess, not the game's answer.
  `BattleSetup` and `TeamSetup` both have a zero-argument constructor.
  `TeamSetup` keeps a wave's enemies in `HeroesByRound` (round = wave).
- **The wave is `BattleState.CurrentRound`**, from 1. It is in every snapshot
  (`current_round`), the shadow's included.
- **No copy of a fight as it stands — replay is the only way to a turn**
  (probed). `BattleState` has no clone, and `TakeSnapshot()` is a
  view of the heroes, not a restorable state. The game's MessagePack
  formatters (`BattleStateFormatter`, `BattleContextFormatter`, …) DO round-trip
  a state — the generic `MessagePackSerializer.Serialize<T>` /
  `Deserialize<T>(Stream)` (the non-generic overloads compile an expression
  tree, which IL2CPP refuses: "byref delegate"), 38 KB and 6 ms at turn 1 —
  but the form is a SUBSET: each hero comes back without `_type`, `_setup`,
  `PassiveBonuses`, `PhaseEffects`, `DamageStats`, `BlessingId`,
  `EmpowerLevel` and with `TurnCount` 0, while `CalcHash()` still matches (it
  hashes only that subset, so it proves nothing about a copy). The resume
  ctor `BattleProcessor(setup, state, record, isPlayerTeamFirst,
  isAutoBattleMode, journal)` does not take such a state as it is: it rebuilds
  the teams from the setup (`InitTeams`) and threw a NullReferenceException in
  `BattleHero.CacheEffects` on the copy.
- **Determinism, exact**: after the replay the shadow's board equals the
  live one field for field — HP, damage taken, turn meter, turn counts,
  cooldowns, `CurrentTurn/Round/AllTicks`, `ActiveHero`, and the RNG's four
  words (`State.Random`, a `FixedRandom` of UInt32 `_x _y _z _w`) — after 0,
  1 and 2 commands. A candidate applied to the shadow then played the
  live cast ahead to the cent: Lady Mikage's A1 8,375.55 on the Mountain King,
  Siegfrund's AoE 163,275.87 / 140,542.74 / 237,736.84 / 215,308.84 /
  165,070.11 across the five, with every defence-ignore contribution and
  every stamina move identical. The engine answers one candidate in
  80-160 ms, results included.
- **A candidate is the engine's own input shape**: `SkillCommand.FromInput(
  SkillType, BattleHero producer, BattleHero target, Boolean setOnCooldown,
  SkillModifiers null)` wrapped in `BattleCommand(Int64 userId, SkillCommand,
  Nullable<Int32> null)` — the SHADOW's hero and skill objects as arguments,
  never the live ones; `userId` and `setOnCooldown` mirrored from the last
  live command. `GetDefaultSkill()` on the processor is the free candidate
  (the active hero's default move — the FIRST kit skill, every time; not
  what Auto plays, see below).
- **What the client sets on the live state and the engine does not**: a
  scalar diff of live vs shadow `BattleState` shows exactly
  `IsPlayerTeamFirst` (client-set, true here) and the `PlayerTurnCount` it
  drives; the script mirrors the flag after `StartBattle`. Nothing else
  differs, and the results above were exact WITHOUT it — it matters to the
  AI (below), which looks for brains on whichever team is not the player's.
- **`_heroSkills` is a client cache, not engine state**: null on every unit
  that has not acted and on every shadow unit; the kit is `Skills` filtered
  by `<IsHeroSkill>k__BackingField` (SSOT `battle.skill.isHeroSkill`).
- **The ring stays clean**: the hook skips a held processor's instance
  (`Held.Holds`), so neither the replay nor a candidate reaches the
  recorder; a candidate's results are read off the held return
  (`@held:shadow-results`) with the same reader as the ring
  (`scripts/battle-results.mjs`, shared with `battle-events.mjs`).
- **The enemy's move — VERIFIED, the whole fight is reachable**: the live
  context's `_decisionMaker` is a `DecisionMaker` over a `UtilityAI` whose
  random provider AND effect evaluator are the live `BattleContext` itself
  (same pointer); the client's generator is an
  `EnemyTurnActionGenerator(context, decisionMaker)` whose
  `GenerateNext(context, Nullable<Int32> focused)` returns a `TurnAction
  {Skill, Producer, Target, SkillKindId}`. A shadow's context is built with
  a NULL decision maker; `battle-shadow.mjs try --ai` constructs
  `new DecisionMaker(shadowCtx, shadowCtx)`, hands it over with
  `SetDecisionMaker`, builds the generator on the same pair and turns the
  `TurnAction` into a command through `SkillCommand.FromInput(skill.Type,
  producer, target, true, null)`. Verified against two live enemy turns
  (Doom Tower Hard 89): `cast --upto N` to just before each
  enemy command, then `try --ai --no-cast` — Baron's Skypiercer (3804) on
  Siegfrund with 22,555.20 / 14,602.07 / 13,869.59 / 19,343.14 / 19,907.49
  across the five, Lua's Hail of Arrows (6204) on Siegfrund with all fifteen
  hits (4,169.69, 2,817.40, …) — pick, target and every value identical to
  the live record. The AI needs `IsPlayerTeamFirst` mirrored (it looks for
  brains on the other team). Cost: ~60 ms per enemy turn, results included.
- **The player's Auto move is the SAME generator** (verified live,
  Doom Tower Hard 89): the client's
  `ClientCommandGenerator.TurnActionGenerator` IS an
  `EnemyTurnActionGenerator`, and `GenerateNext` answers for a unit of ours
  too — the earlier "throws on a player's turn" was the null-`Nullable`
  binder bug. The shadow's pick for Marius (Galloping Thunder on Siegfrund,
  an ally) and for his extra turn (Death or Glory on Lua) matched the two
  Auto-played commands in the live record, skill and target. So one shadow
  plays a whole fight as the game would on Auto — `autopilot::battle_shadow::
  apply_ai` for whoever is up — and a roll-out never uses `GetDefaultSkill`
  for our side (it is always A1).
  **A CROWD-CONTROLLED TURN NEEDS NO COMMAND AT ALL** (measured
  over several hundred archived fights): every time a unit that
  was stunned, frozen or asleep took a turn (`turn_count` rose) and NOT ONCE
  did a command of its own go with it — it happened inside the command of
  whoever acted before. No `SkipTurn` (BattleCommandType 4) appears among
  thousands of archived commands; the kinds seen are 0 (skill) and 1
  (GiveUp). So
  the engine passes over such a unit by itself, the shadow — the same engine
  — does too, and a crowd-controlled unit is never "up" for a roll-out to
  play. VERIFIED LIVE on Doom Tower Hard 117 (Krisk alone against
  two Wurlim Frostkings, paused in manual at 12 commands, Krisk's
  `turn_count` 2 with no command of his — frozen both times): `battle-shadow
  cast` replayed the 12 and matched the live fight on turn, ticks, every
  unit's HP, turn meter, turn count and cooldowns, and the RNG's four words;
  `try --ai --upto N` for N = 0..11 named the recorded producer, skill and
  target all twelve times. A freeze changes nothing a roll-out has to know
  about. The roll-out's fallback (the AI names no `TurnAction` → play
  `GetDefaultSkill`, added after a live 1,500-move roll-out broke off at
  1,017 without an ending) is therefore NOT the crowd-control
  case it was written up as: what makes the AI come back empty is still
  unknown, and the default skill played there is a guess. Should a skip ever
  be wanted, the engine has the command: static `BattleCommand.SkipTurn(Int64
  userId)`, beside the ctor `(BattleCommandType, Int64)`. Two bridge lessons on the
  way: an il2cpp `Nullable<T>` METHOD argument must be an empty nullable, not
  a null reference (the binder now builds one for `n:`), and
  `/battle-events?clear=1` empties the ring but keeps counting `seq`.

- **The shadow's engine tracks the Chimera trials** (VERIFIED):
  a fresh shadow replayed through 251 live commands (Ultra Nightmare, the
  Lion form finished on Auto) read the boss's `Challenges` entry for entry
  equal to the live ones — armed, progress, target and the completion
  stamps (8000610 and 8000613 done, 8000614 part-way). Trials arm when a
  FORM becomes active (three `IsStarted` flipped at the boss's sixth turn,
  the Ultimate form carries none), so a roll-out from turn one shows
  nothing for ~90 turns and that is the game, not the shadow.
- **Cost, after batching**: a hop onto the render thread waits
  for the next frame (4–7 ms measured, more when the game is minimised),
  and a step used to be ~13 of them — the AI's pick, the command, its apply,
  then the results in three dependent waves, the board in two, the trials
  in one. `/batch` runs a whole list in ONE hop and `#*` in an inspect-many
  path expands to every element, so a step is ONE hop (pick + command +
  apply + the results tree + the board and the trials), a replay runs 16
  commands a hop, and the engine's own work (~5 ms a command, 251 commands
  in 1.2 s) is what is left. The payloads are picked out of the results
  tree, so they ride at the FRONT of the next move's hop, read before its
  command goes in (`battle_shadow::Pipe`; a move's event comes one move
  late, the last one by a flush). Measured on Doom Tower 89 Hard
  at 240 fps: ~20.5 ms a move as two hops, ~16 as one, the moves identical
  field for field — `cargo run -p autopilot --example shadow_pipe` replays
  that check (app closed; it plays the shadow twice the old way, which
  proves it deterministic, then piped). The app also keeps a
  roll-out whose moves played ahead LANDED instead of asking again — a fight
  on Auto used to re-ask a full replay on every record growth, and those
  replays queued behind each other on the render thread until the trial
  panel ran a boss turn behind.

Reading side, unchanged:

- **Any instance fires the hook.** The Harmony postfix is on the METHOD, so
  a shadow processor's `ApplyCommand` lands in the same ring — which is why
  the hook now asks `Held.Holds(__instance)` first.
- **The reader is `autopilot::battle_events::read_one`** (Rust, the ring) and
  `scripts/battle-results.mjs` (scripts, any root).
- **A record's anatomy** (above): one `ProcessorResult` per phase, each
  with its own `BattleStateSnapshot` taken after the phase; an EXTRA TURN is
  a second command by the same producer, so one candidate `ApplyCommand`
  answers that cast alone.
- **The snapshot's shape is self-contained** (SSOT `battle.events.snapshot`);
  a shadow's results reference the shadow's state, never the live one.

**Not the view's `ClientBattleMode.OnCommandApplied(AppliedCommand)`.** It
was hooked first (Harmony took the patch, no error) and never fired across
three driven turns — it is an inherited handler the ECS view does not route
through. The processor is the one door every command takes.

Shapes, read live on Doom Tower Hard 89:

- `ProcessorResult`: `ResultType` (the engine PHASE — `ResultType` enum:
  BeforeSkillProcessed 17, FearProcessing 16, ApplySkill 5, AfterSkillUsed
  18, AfterAllSkillsUsed 19, LifetimeChanged 12, EndTurn 6, StaminaChanged
  10, BeforeStartTurn 3, CooldownChanged 11, StartTurn 4, EndRound 7,
  StartRound 2, …), `Turn`, `Round`, `<SkillInfo>` (Producer / Skill /
  Target / Source), `Results` (the `ActionResult`s; `MergedResults` is null)
  and `<StateSnapshot>` — the engine's own `BattleStateSnapshot` AFTER that
  phase, a distinct object per phase (pointers differ down the list). Read
  live off 25 held records: the apply-skill phase's snapshot
  already carries the cast's damage and turn-meter moves; the end-turn phase
  (6) still names the ACTOR in `ActiveHeroId`; the stamina-changed phases
  (10) after it fill every bar, switch `ActiveHeroId` to the next unit and
  ZERO that unit's `Stamina` — the bar resets when a unit becomes active,
  not when its turn ends — and the phases after those carry the next turn's
  number. The LAST phase's snapshot (read live) is the board the
  next unit chooses on: it is up, its `TurnCount` already counts that turn,
  its opening effects ran, and across a round change the new enemies stand.
  After the last command it is the board the battle ended on. The recorder
  reads that one (`BattleEvent.next`, SSOT `battle.events.snapshot`), and a
  turn's board everywhere is the one it STARTS on (`recorder_board`):
  `FirstTeam`/`SecondTeam` are lists of `BattleHeroSnapshot` (`Id` = the
  battle-instance id, `TeamOwnerId`, `Health`/`DamageTaken`/`Stamina`/
  `DestroyedHealth` as Fixed, `IsDead`, `TurnCount`, `Stats` a BattleStats
  block, `AppliedEffects` of `AppliedEffectSnapshot`: `TypeId`, `KindId`,
  `UITurnLeft`, `ShieldValue` Nullable<Fixed>; `Skills` a 26-entry list of
  `BattleSkillSnapshot`, kit and grants alike — `IsHeroSkill` marks the kit,
  `Cooldown`/`MaxCooldown` are read, and the `SkillType` is one hop down with
  its `Id`). The snapshot carries no effect producer and no counter buff's
  stacks; the overlay keeps the window's for an effect of the same type.
  A record RUNS ON into the next turn's opening phases (their `Turn` is one
  higher): the bar fills, a poison tick, a passive firing at the start of
  the turn. The reader stamps every result with its phase's turn and
  `BattleEvent::own` hands the run-on ones to the next command's row, so a
  row is one turn start to end. They ran before that row's unit could
  choose, so the board the row starts on holds them; the row names them apart
  (`HistoryEntry.opening`) for the totals up to that board.
  The battle's last command has no next row and keeps its own run-on ones
  (its last snapshot has nobody up).
  The killing blow's record lands after the last poll that could read it —
  the fight finishes on the same tick — so the recorder reads the ring once
  more at fight end; the ring is the plugin's own and outlives the battle.
- **One command carries SEVERAL `ApplySkill` phases.** Lady Mikage's
  Imperial Decree (82503) ran nine: her own cast, her A1 (82501), a relic
  skill (3000043), then Siegfrund's 82101, Marius' 87301, Niamhe's 97901
  and Sabrael's 104201 — the ally attack — plus a blessing (4000007) and a
  mastery (500342). Five `ActivateSkill` actions with
  `ActivateSkillResult.FromTeamAttack = true` precede them. So an ally
  attack is: phases whose `SkillInfo.Producer` is not the command's
  producer. The recorder calls those units the row's `helpers`, keeping only
  ACTIVE kit skills (a passive is in the kit but not castable; set, relic
  and blessing skills are in no kit).
- **An extra turn is a second command by the same producer** (Marius:
  Galloping Thunder, then Death or Glory as commands #2 and #3), each with
  its own results. The 400 ms snapshot poll saw both in one window and the
  old row showed only the first — in the archive, 13% of windows held two
  casts by one actor. Now each is a row.
- `ActionResult`: `Target`, `_resultType` (`ActionResultType`: ActivateSkill
  3, HeroDead 4, HeroRevived 5, AppliedEffect 9, UnappliedEffect 10,
  StaminaChange 15, HealthChange 17, CalculatedDamage 18, Damage 19,
  CalculatedHeal 23, Heal 24, …), `_result` (the typed payload),
  `_optionalResultType`/`_optionalResult` (a damage action carries the
  calculated value as 18 and the applied one as 19 on the SAME object),
  `IsEffectApplied`, `IsEffectEvaded`, `ApplyFailReason` (None 0, Resisted
  1, Blocked 2, …, Evade 11), `IsMainEffectResult`, `EffectDescription` —
  an `EffectContext` naming the skill EFFECT (`Effect`, an `EffectType`
  whose `Id` 825031 is skill 82503's first effect, NOT a status id), its
  `Producer` and `Skill`. The status an effect action placed is one level
  down: `Effect/ApplyStatusEffectParams/StatusEffectInfos/#0` →
  `TypeId` (121 = the `AppliedEffect.EffectTypeId` the board keys on) and
  `Duration`. `EffectDescription/AppliedEffect` read null after the fact on
  every action probed.
- `DamageResult`: `_value` the damage APPLIED (17,169.82 on the first hit),
  `_multiplierValue` before defence, `HitType` (Normal 0, Crushing 1,
  Critical 2, Glancing 3), `ElementRelation`, `DefenceModifier`,
  `IsLethal`, `IsBlocked`, `ExcessiveValue`, the `AbsorbedBy*` nullables
  (shield, magma shield, cocoon, stone skin, block damage, unkillable,
  on guard…). `StaminaChangeResults`: `Value` asked, `ActualValue` moved —
  and the SYSTEM stamina results (the bar-filling between turns, the actor's
  reset, a dead unit zeroed) carry NO description; only a result with a
  producer is a skill's or effect's doing. `HealthChangeResult.Health` is
  the HP after a system change. `HeroDeadResult.Hero` names the fallen,
  and the action's description the killer.
- **A mastery that fires on a chance** (live): Helmsmasher
  (`500162`) reports one `ChangeDefenceModifier` (48) per hit it fired on,
  before that hit's damage, and an action of kind `None` for a failed roll.
  Its `ChangeDefenceModifierResult` reads `MultiplierValue` −0.25,
  `ResultDefIgnorePerc` the total after it (stops at −1), and
  `DefIgnoreDifferencePerc` what it added: 0 where all DEF was ignored
  already. Sets, relics and blessings that ignore DEF report the same kind.
- **A hero counter** (`HeroCounterWithId`) reports `ChangeHeroCounter` with
  `CounterId`, `OldValue` and `NewValue` each time it moves.
- Booleans arrive as the walker's `i32` hint with neighbouring bytes above
  the low one (`IsLethal = 65536` is false) — mask to `& 0xFF`, as always.

Cost: reading one command is three batched waves (phases; every action with
its target; the payloads of the action kinds the recorder uses) — 1.6 s for
the eight commands of three turns from a script, well under the recorder's
poll. The heal payload's field is a GUESS by symmetry (`_value`): no healer
has acted on a hooked fight yet — verify on the first heal and fix SSOT
`battle.events.payload.healValue`.

Rig, after a game restart: `node scripts/doom-tower.mjs --floor 89` (a cleared
floor replays free, manual mode forced) or `node scripts/clan-boss.mjs --boss
chimera --difficulty UltraNightmare` (a Chimera or Hydra at a named tier,
manual mode forced; the key is spent only when the RESULT is accepted, so
give up or kill the game instead), `node scripts/battle-step.mjs --turns 3`,
`node scripts/battle-events.mjs`, `node scripts/battle-ready.mjs` (the
readiness signals over a turn, and `--cast N --gate can` to time casts).

### State snapshot — a graph copy on the game's heap

A shadow used to be put back to a point by replaying its record from the
start, about 7 ms a command, and every move BEST tries needs that: past turn
100–200 of a Hydra the replays ate the time per turn. Now a point is KEPT
once (`battle_shadow::keep_point`) and each try plays on fresh copies of it
(`restore`), made by the plugin's `/graph-clone`: a deep copy of a held
object's graph on the il2cpp heap. The classes copied and shared are SSOT
`battle.shadow.snapshot`; what a try changes, and so what a restore puts
back, is the context's `State` and `Statistics` and the processor's record.

Proved live (Hydra Hard): 100 of the game's AI moves played on a restored
copy gave boards identical to 100 played on the original, heads dying and
regrowing included. At turn 300 the state is ~58,000 objects (most of them
the hit results the state keeps) and copies in ~90 ms.

The same copy keeps a shadow of the LIVE fight between asks (the live base,
`battle_shadow::cast_from_live_base`): the point the last open reached is
kept, its engine stays held, and the next open (or a live estimate) restores
it and replays only the commands recorded since. A live BEST asks on every
turn of ours, so without it the replay from the first turn grew with the
fight and came off the time per turn. Any other cast, the fight's end and
any failure drop it (`drop_all`); a shorter live record or another recorder
fight casts afresh.

Traps, each found the hard way:

- The game's own MessagePack round trip (`Serialize<BattleState>` /
  `Deserialize<BattleState>`, reachable through `/call-static` with a
  generic name) keeps every value but drops each hero's per-battle links
  (`_type`, `_setup`, `PassiveBonuses`, `PhaseEffects`, …) and each
  skill's static data: the AI then throws. It is no restore. The
  non-generic `Serialize(Type, …)` throws under il2cpp ("byref delegate"),
  and `BattleProcessor`'s (setup, state, record, …) ctor builds the teams
  anew from the setup.
- A recursive walk overflowed the stack and killed the game: the copy works
  through a queue.
- GC handles are pointer-sized in this Unity (`il2cpp_gchandle_new` returns
  one); a 32-bit binding crashed on free. One handle per object was also 30x
  slower than the walk: only the root is pinned.
- Some generic structs (a Dictionary's `Entry`, `ValueTuple`) report field
  offsets without the boxed header, and `il2cpp_class_array_element_size`
  gave a wrong stride for their arrays: a struct's offsets are taken against
  its smallest one, an element's size is its instance size less the header.
- `FixedRandom` (the dice) and the heroes' `BattleStats` /
  `ConditionalDamageStats` sit in Meta namespaces but change in battle:
  copied. `EffectDescription` sits under Skill but is a definition: shared.
- A census (`census=1`) checks every pointer read out of a struct with a
  system call before following it; a copy does not (that made the
  statistics take 2.3 s).

### A kept setup — copies of a fight with no fight open

The `Clone()` of the live Setup is an ordinary held object: it stays held
after the fight is given up and its result closed unkept (checked live,
Nightmare Hydra), and `new BattleProcessor(clone of it, …).StartBattle()`
builds a whole engine at turn 1 with the game sitting in the village. A
fight is therefore started ONCE only to clone its setup — no move played in
it, nothing accepted, no key spent — and every copy after that is built from
the kept clone (`battle_shadow::keep_setup` / `cast_kept`; agent tools
`battle.keepSetup`, `battle.copyFight`). Two things a copy cannot read off a
live fight are taken when the setup is kept: the live state's
`IsPlayerTeamFirst` mark and the turn cap.

The dice are the setup's own (its `RandomSeed`, an int read live
on a cloned Hydra setup), and a copy keeps them: it is deterministic — the
same plan dealt the same damage to the unit twice — and two plans compared
meet the same luck. Nothing rolls other dice: a
battle meets one set, so a copy on others shows a battle that never comes.

Speed, measured: a step is ~18 ms wall clock, ~9 ms of it work
in the bridge (the command's apply ~5 ms, reading results and board the
rest); a whole Hydra fight played by a plan without BEST, ~520 moves, takes
under a minute. The hop itself is ~4 ms at 240 fps, so batching several
moves into one hop would save little: what a step reads depends on the step
before.

## Per-unit damage — already on `BattleHero` (live)

`DamageTaken` (Fixed) is the running total the result screen reports, readable
mid-fight, for the boss and for every champion. **Verified against the
HUD**: a later read of the boss matched its "TOTAL DAMAGE" to the point. A side's damage DEALT is the other side's
taken summed — **no unit's dealt damage is stored while the fight runs.**

## Per-champion dealt / taken / healing — the RESULT SCREEN's table (live)

The game does keep per-champion damage dealt and healing, but it BUILDS them
for the result screen only. Probed on Dragon 1, mid-fight and at the
end: `BattleHero` has no such counter (`DamageStats`/`ConditionalDamageStats`
stays all zeros — it is the account rollup); `BattleContext.Statistics`
(`BattleStatistics`) holds `StatisticsByHero` → `HeroStatistics` = identity,
the stat sheet (`Stats`), **per-skill use counts** (`Skills`:
Dictionary<skillTypeId, count>), `IsDead`, per-round sheets — no damage;
`StatisticsPerRound` → `RoundStatistics` = `AutoMode` flags only; the
processor's `_processorResultCollector._results` is empty between commands;
the HUD context and its State carry no statistics member. Then the finish
dialog (`[DV] BattleFinishDungeonDialog`) came up with `_heroesStats` → one
`HeroBattleStatsContext` per champion: `_attack` / `_defence` / `_heal`
(`HeroBattleStatContext._absoluteValue._value`, Int64) read 5550 / 2514 / 2749
/ 1587 / 151 dealt, and `_defence` 954 on the champion whose `DamageTaken` had
read 954 — so `_attack` is dealt, `_defence` taken, `_heal` healing. `_avatar`
carries `<EntityId>` (the owned instance id) and `<BaseTypeId>`. The recorder
reads the table when the dialog appears (SSOT `battle.finish`) and stores it
on the fight; the move list's per-turn credits stand in while a fight runs.
Rig: `cargo run -p autopilot --example battle_stats_probe -- dragon 0 [turns] [members…]`.

⚠ `BattleHero.DamageStats` (`ConditionalDamageStats`: `DealtDamagePve`,
`DealtDamageBoss`, `TakenDamageDungeons`, …) is **not** this fight — it read
all zeros mid-Chimera. It is the lifetime/account rollup; use `DamageTaken`.

## Chimera trials — `BattleHero.Challenges` on the BOSS (live)

`Dictionary<i32, Challenge>`, **27 entries** (3 forms x 3 chains x 3 tiers),
ids `8000601`..`8000627`. It is populated on the boss only — a champion's is
empty — and `IsHeroBoss` read **0** on the Chimera, so find the owner by
whichever unit has a non-empty dictionary, never by the flag.

`Challenge` is a **reference** type, so `decodeCells=1` does NOT decode it (the
cell decoder handles value types; these render as a bare `{"type":"Challenge"}`
marker). Read each entry with the element hop instead — `Challenges/#N` —
which resolves to the real object. The dictionary's own dump still gives the
KEYS, so `#N` and key N line up positionally.

⚠ The KEYS are the opposite case, and it bites: an `i32` key IS a value-type
cell, so it needs `decodeCells=1` to yield `{"decoded":true,"m_value":8000601}`.
Without it every id reads `{"decoded":false}` with no number at all — so a
reader that requires ids bails and the mode looks trial-less. **One dictionary
read with the decoder on, then plain `#N` hops for the entries.**

| field | note |
|---|---|
| `IsStarted` | bool |
| `TargetProgress`, `CurrentProgress` | Fixed |
| `CounterLimit`, `CurrentCounter` | `Nullable<i32>` |
| `BasedOnDamage` | true = damage threshold, false = a plain count |
| `SelfTurnWhichCompleted` | `Nullable<i32>` — the completion witness |

Targets are computed per fight: the damage ones ran 200,000–3,000,000, and
`8000603`'s target was 8,044,258 — exactly the boss's full HP. Count trials
asked for 7, 12, 3, 20. **An un-armed trial reads target 0**, so completion is
`SelfTurnWhichCompleted` set, or `CurrentProgress >= TargetProgress` with a
target above zero — a bare `>=` calls all 27 complete at turn one.

Verified live with 4 trials completed: exactly 4 entries carried a
`SelfTurnWhichCompleted` (boss turns 9, 17, 17, 18 — all ≤ the boss's
`TurnCount` of 18), and each had `CurrentProgress == TargetProgress` (7/7,
1.5M/1.5M, 3M/3M, 10/10). The stamp and the progress test agreed on all 27.
Several un-completed trials read `IsStarted` 1 with progress part-way
(769,002/2,000,000), so `IsStarted` means ARMED, not done.

### The id layout — SOLVED

The 27 entries are **form-major**, in dictionary order:

```
index = form*9 + chain*3 + tier      (ids 8000601 + index)
  form  = index / 9        0 Ram · 1 Lion · 2 Viper   (TRIAL_FORMS order)
  chain = index / 3 % 3    the panel's "Trial #1..#3" under that form tab
  tier  = index % 3        0 Easy · 1 Normal · 2 Hard — CONSECUTIVE
```

A chain upgrades in place, so its three tiers are three separate entries and
the panel shows the LOWEST one not yet complete (all three done = "all done").

Established by capturing all three form tabs against one live read: entries
3, 4, 6 and 12 were the completed ones, which this arithmetic places at Ram
chain 1 Easy+Normal, Ram chain 2 Easy, and Lion chain 1 Easy — and that
reproduces every tab exactly, including Ram Trial#2 sitting on Hard (both
lower tiers checked), Ram Trial#3 and Lion Trial#2 on Normal, and Viper's nine
untouched and padlocked. Counting completions alone could NOT settle this —
three candidate groupings all yield 3/1/0 — it needed the per-chain tiers.

⚠ **Position is meaning.** Because the fold is by index, a dropped entry does
not lose one trial, it shifts every later one into the wrong chain; a partial
read must yield nothing rather than a misaligned list.

Note the panel has **4 tabs** — Ultimate Form carries no trials — so 27 is
3 x 3 x 3 and not 4 forms of anything.

### What the engine still does not carry

The game's trial screen (captured) is a tab per FORM — Ultimate,
Ram, Lion, Viper, one marked `(Active)` — each showing **3 trials**, and each
trial an Easy → Normal → Hard chain that upgrades in place. A completed tier
shows a check and the chain advances; a locked tier shows a padlock. The header
counts down in the boss's own turns ("will transform into this Form in 17 Boss
Turns" — i.e. `TurnCount`, not `CurrentTurn`).

Note **4 tabs, not 3**: Ultimate Form is a fourth, so 27 = 3 tiers x 9 chains,
and the `TRIAL_FORMS` triple in `plans.ts` does not by itself span the panel.

Trial text names the exact buff/debuff conditions ("Damage the Chimera while it
is under a [Fear] or [True Fear] debuff. Only counts damage from skills",
"…within 3 of its turns while under [Decrease DEF] and your Champions are under
[Perfect Veil]"), which is the wording the `text` field of a chain row wants.

The goal WORDING is panel-only: "Damage the Chimera while it is under a [Fear]
or [True Fear] debuff. Only counts damage from skills", "Place 7 unique debuffs
on the Chimera within 5 of its turns while your Champions are under [Increase
ACC] buffs". Nothing in `Challenge` carries it, so `TrialChainState.text` is
optional and stays empty on an engine read. `BasedOnDamage` is the only hint at
the KIND (damage threshold vs a plain count), which matches the two text
shapes: "Damage the Chimera while…" versus "Place N unique debuffs…".

## Server-baked enemy tuning — the second way a stage tunes a fight

A stage tunes its enemies **one of two mutually exclusive ways**, and knowing
which decides whether the app can state its numbers offline at all:

1. the stage carries its own `Modifiers` — the engine applies them, and
   `scripts/dump-areas.mjs` has them in `stage-lineups.json`; or
2. it carries **none**, and a per-slot bonus is baked into the battle setup
   instead. The stage's own `Modifiers` list is empty for these, but the
   numbers ARE in static data, one level down — see "Reading a server-tuned
   stage WITHOUT fighting it" below.

Read the second kind at
`Setup/SecondTeam/HeroSlotSetups/#N/ModifiersSetup` → `PercentBonus` /
`FlatBonus`, both ordinary `BattleStats` blocks (same field names, same
`fixedScale`). SSOT: `battle.setup.slotModifiers`. The slot names its
champion `HeroTypeId` (SSOT `battle.setup.slotHeroTypeId`) — a setup slot has
no `TypeId`; that is the live hero's field, and reading it here yields a
silent 0. `/probe-type?name=SharedModel.Battle.Core.Setup.HeroSlotSetup`
lists the record without a fight.

**The composition is the same in both cases** — `own × (1 + percent) + flat`,
the fraction first and the points after. Verified live on Champion
Proving Grounds stage 2199013, slot 0, to the decimal on every axis:

| axis | own (`PureBaseStats`) | tuning | engine (`BaseStats`) |
|---|---|---|---|
| HP | 592,905 | ×(1 + 4.910) | 3,504,068.55 |
| ATK | 7,297 | ×(1 − 0.100) | 6,567.30 |
| DEF | 6,081 | ×(1 − 0.170) | 5,047.23 |
| SPD | 130 | +170 | 300 |
| RES | 30 | +320 | 350 |
| ACC | 0 | +350 | 350 |

`PureBaseStats` is the champion's OWN sheet and `BaseStats` is the already
composed one — the only pair that verifies a capture, since the live blocks
alone cannot show what was added.

**They are DETERMINISTIC PER STAGE** (three fights, three different
`RandomSeed`s, byte-identical modifiers), which is what makes capturing them
worth doing: one observed fight pins a stage forever. They are **per slot and
not uniform** — the same stage read +491% HP on slot 0 and +560% HP with +65%
DEF on slots 2–3 — so no stage-wide factor can stand in for them.

Positive control for the first kind: Dragon's Lair Hard 10 has `ModifiersSetup`
**null** on every enemy slot while `Setup/_stage/Modifiers` holds all 18 rows,
and the live units match the corpus exactly. So a stage whose corpus entry has
rows is never of the second kind.

### A stage with NO rows is usually just UNTUNED — do not read it as unknown

The tempting inverse is wrong, and it is worth stating because it looks so
reasonable. Measured over the whole corpus: of 2,886 stages, 446
carry no modifier rows, and **419 of those need none**.

The discriminator is the CHAMPION LEVELS the stage fields:

| | champions | rows | why |
|---|---|---|---|
| Kaerok Castle **Normal** | L1 r1 | 6 | the rows do all the scaling |
| Kaerok Castle **Hard** | L17–L30 r3–r5 | 0 | the levels do it instead |
| Dragon's Lair **1–3** | L7, L9, L11 | 0 | same |
| Proving Grounds | L200–L300 r6 | 0 | **server-tuned — really unknown** |

So a bare stage is one of two very different things, and only the third column
tells them apart offline: a stage fielding champions at real levels and ranks
is fully computable from the corpus (`heroSheetAt`), while one fielding
end-game champions with neither rows nor plausible scaling is the server's.
Blanking the first kind throws away numbers we have.

Because level alone does not separate them cleanly, the app keys this on a
list of regions a dump or a live fight has PROVEN — SSOT
`areas.serverTunedRegions` (Champion Proving Grounds and the six Hydra
seasons). Nothing joins that list without a probe.

### Reading a server-tuned stage WITHOUT fighting it

**The tuning is in static data, one level below the stage record.** The stage's
own `Modifiers` list (what the stage corpus dumps) is empty for these modes;
the real numbers sit on each slot:

```
StaticData.StageData.StagesById.<id>.Formations.#0.HeroSlotsSetup.#N.Modifiers
StaticData.StageData.StagesById.<id>.Formations.#0.HydraPool.#N.Modifiers
```

That is a `BattleStatsModifierSetup`, the same shape the battle setup exposes
per enemy slot. `npm run game:stage-tuning` reads every stage of both tuned
modes this way (SSOT `stageTuning`) — 51 stages, 258 slots, no fight and no
screen open.

Three checks say it is right: Proving Grounds stage 1 reproduces a live unit
exactly; stage 2199013 agrees digit for digit with a battle setup read live;
and the static route matches an earlier dialog-based route on all 114 Proving
Grounds slots with zero differences.

⚠ **Read a `Fixed` one level deeper and SNAP it.** `/appmodel-inspect` renders
it as the opaque `<Fixed>`, so the number is at its `RawValue`; and the engine
stores these as binary fixed-point, so a designer's 6.20 comes back
6.199999999953434. Round to four decimals — all 258 values are then clean to
two, which is itself the check that the read is right.

⚠ **Never walk `Formations.#N` itself** (safety rule 7 above — it kills the
client). Its CHILD lists are safe and are what this reads.

⚠ **Do not try to DERIVE these.** It looks possible, because the designer picks
a target sheet rather than a scale — stage 12 slot 1 (own HP 1,094,580) and
stage 16 slot 1 (own HP 729,720) are different champions that both land on
3,502,656, via ×3.20 and ×4.80. A derivation built on that reproduced 6 of 7
known boss slots, had no rule for minion slots, and then disagreed with the
real data. Read the game instead.

## A unit — `BattleState.{FirstTeam,SecondTeam}` → `BattleTeam`
`BattleTeam`: `TeamOwnerId`, **`Heroes`** (`List<BattleHero>`), `TeamGuardian`,
`<LeaderHero>k__BackingField`, `_heroById`. Index a hero at `…/Heroes/#i`
(the List indexes directly; `Heroes/_items/#i` fails — raw array).
`LeaderHero` IS `Heroes/#0`, on both sides (live, a Doom Tower
fight started with `StartBattle(ids)`): the first id handed to the picker
leads, which is what makes a team's first slot its leader.

`OwnerUserId` distinguishes my team from the opponent: every hero of a side
carries that side's account id.

## `BattleHero` (52 fields)
**Reads cleanly now (plain ints):**
`TypeId` (champion), `<Id>`, `<OwnerUserId>`, `Grade`, `Level`,
`DoubleAscendGrade` (ascension), `EmpowerLevel`, `_relicType`, `Tier`,
`InventoryHeroId`, `SlotId`, `CurrentFormIndex`, `TurnCount`, `SkipNextTurn`,
`BlessingId`.

`Skills` = `List<BattleSkill>`; each `BattleSkill`: `TypeId`, `Cooldown`,
`MaxCooldown`, `CooldownReductionsCount`, `Level`, `Rank`, `<Priority>`,
`<IsStarter>`, `<Disabled>`, damage/heal/shield modifiers — all readable ints.

**Numbers — Raid `Fixed` value-type structs (read via the field dump `i64`):**
`Health`, `DamageTaken`, `<DestroyedHealth>`, `<Stamina>k__BackingField` (turn
meter), and `<Stats>k__BackingField` → `BattleStats` (`Health, Attack, Defence,
Speed, Resistance, Accuracy, CriticalChance, CriticalDamage, CriticalHeal,
IgnoreDefence`). `PureBaseStats` / `BaseStats` / `_originalStats` same shape.

- **`Fixed` decode: value = i64 / 2^32** (32.32 fixed-point). CONFIRMED live:
  i64 463856467968 / 2^32 = 108.0 exactly. Crit-chance/-damage decode to a fraction (×100 for %). Read the field's
  `i64` from the parent dump (the walker now emits `type` + `i32` + `i64` per
  field). A live read gives HP, TM and the stats as plain numbers, crit as fractions.

**Status + buffs/debuffs — `_heroState` (`HeroState`):**
- Boolean status flags: `IsStunned, IsFrozen, IsSleep, IsProvoked, IsInvincible,
  IsBlockDebuff, IsBlockHeal, IsDead, IsBurning, IsTaunt, IsEnfeeble, IsRages,
  IsEntangled, Feared, ActiveSkillsBlocked, …` (~35 flags). **C# bools are ONE
  byte — mask the walker's `i32` hint to the low byte** (`& 0xFF`): the upper
  bytes carry neighbouring struct bytes. Verified live: alive veiled
  units read `IsDead=256` (lo-byte 0 = not dead); a raw `!= 0` check falsely
  marked them dead. Same applies to `BattleSkill.<IsStarter>/<Disabled>`.
- **`AppliedEffects`** = `List<AppliedEffect>` — the active buffs/debuffs.
  Also `StealStatsEffects`.
- **`AppliedEffect`** fields: `EffectTypeId` (what it is), `TurnLeft` /
  `Lifetime` (duration), `ProducerId` + `_producer` (who cast it), `SkillTypeId`
  (from which skill), `Id`, `ApplyTurn`; plus type-specific payloads
  (`ShieldValue`, `StealStatsInfo`, `StoneSkinValue`, `Counter`, `GoldenArmorInfo`…).
- `StatImpactByEffects._statsImpactByEffect` is a `Dictionary` of net stat
  deltas per effect — readable since the walker's Dictionary/Queue support:
  the dump gains `"dict":{keyType,valueType,count,entries:[{key,value}…]}`,
  entry N's reference key/value are addressable as `@N`/`#N` path segments
  (`Queue`1` gains `"queue":{…}` in dequeue order, `#N` the same way).
  Value-type cells render at their own width; `Fixed` cells are raw i64
  (divide by `fixedScale`).

**Stat-source breakdown — `Bonuses` (`BattleBonuses`):** per-source `BattleStats`
pairs `…Flat` / `…Percent` for `Leader, Buildings, Arena, Artifacts, Modifiers,
Relic, Blessing, Academy, Empower, Siege, FoggyForest`. This is where gear /
leader / arena / relic / blessing / empower contributions live — keep it for full
champion intel.

## Replay / battle log — `BattleProcessor`
- `Journal` is `EmptyBattleJournal` in normal play (journaling off).
- **`_record` (`BattleRecord`)**: `Commands` (`List<BattleCommand>`), `EngineVersion`,
  `WarmupRandomCount`. `Commands` is the **complete action sequence** — one entry
  per action/turn, recorded for the whole fight.
  - `BattleCommand`: `Type` (`BattleCommandType`), `UserId`, `SkillCommand`,
    `CheatCommand`, `FocusedHeroId`, `SkipVisualization`.
  - `SkillCommand`: `SkillTypeId`, `Producer` + `Target` (both `BattleTarget`),
    `Source` (`SkillCommandSource` — manual/auto/AI), `SetOnCooldown`.
  - `BattleTarget`: `{ PlayerId (Int64), HeroId (Int32) }`.
- **Timing is in ticks**, not wall-seconds: `BattleState.AllTicks` (total),
  `TurnTicks`, `CurrentTurn`, `CurrentRound`, `VisualizedTurnsCount`,
  `PlayerTurnCount`. `MinDurationInSeconds` (Fixed) is the per-turn min viz time.

**Replay feasibility:** the client keeps the *current* state + the *command list*
(re-simulated for replay), NOT a per-turn snapshot history. So: the **action
timeline** (who cast what on whom, every turn) is fully available from
`_record.Commands`; **full per-unit state at a past turn** requires **live
capture** (snapshot as it plays) — it cannot be reconstructed afterward without
re-running the engine.

## Walker upgrades (done, committed pending)
1. **Safe raw-array indexing** — `ElementAt` now indexes reference-element IL2CPP
   arrays (`List<T>[]`, `BattleHero[]`) via the array ABI, gated on
   `il2cpp_class_get_element_class` + not-valuetype (value-element arrays refused).
2. **`i64` + `type` in the field dump** — `DumpContext` emits each field's type
   name and int64, so `Fixed` structs (HP/TM/stats) decode via i64/2^32.
3. **Dictionary`2 / Queue`1 traversal** — strictly class-name-gated
   (crash-lesson-#3 discipline; corefx `_entries`/`_count` and referencesource
   `entries`/`count` field flavors both resolved, counts clamped to the backing
   array, entry stride from `il2cpp_class_array_element_size`). Dumps emit
   `dict.entries` / `queue.items`; `#N` descends into a dict entry's VALUE or a
   queue element (dequeue order), `@N` into a dict entry's KEY — value-type
   cells are refused for descent and read from the dump instead, like
   primitive lists.

## Exact per-turn casts + exact kit

- **Exact cast attribution**: the recorder now reads `_record.Commands`
  INCREMENTALLY on every turn snapshot and stores each window's new commands
  on the recorded turn (`actions`: skill type id + producer/target hero ids).
  The video blinks the actually-cast skill — including A1s and
  cooldown-reset casts; the cooldown-jump inference remains only as a
  fallback when a window's log read failed.
- **Exact kit**: `BattleHero._heroSkills` is the engine's kit-only list
  (verified: exactly the 5 kit entries vs the 25+ mixed `Skills`). Read once
  per (unit, type id) into `UnitView.kit_skill_ids`; the id-arithmetic rule
  is now only a live-read fallback. A transformation swaps the type id and
  refreshes the cache naturally.
- **No per-skill use counter** exists on BattleSkill/BattleHero/HeroState —
  `SKILL_USED_CURRENT_ROUND`-style tokens are backed by dictionary/queue
  storages (`Challenges`, `AppliedEffectsByKindId`, `StatImpactByEffects`,
  `_skillsQueue`). The walker traverses those (see the
  Dictionary/Queue note above) — the counters are now a read away for the
  estimate pipeline (BACKLOG C3/C5).
- Engine dev flags confirm modeled mechanics: `IgnoreRandomDamage` (the ±10%
  roll exists as a toggleable feature), `EffectChanceAlwaysPassed`,
  `FormulaViewerEnabled`. Also of note: `State._lastHeroId`, per-hero
  `TurnCount`, `CurrentFormIndex` (multi-form sprite selection, someday),
  `_heroState.IsEnfeeble` (the "Enfeeble" flag seen in replays).
