# BattleHUD context — live capture

Captured live during a Classic Arena manual fight (logged in, injected
bridge). This is reference data for the battle driver and future exploration.

## The battle-driver recipe (what the runner builds on — verified live)

- **Manual cast**: two calls on `ClientCommandGenerator`
  (`…/m_target/_generator`): `CreateCmdManually(targetHeroId, kitSkillIndex)`
  builds the `BattleCommand`, `RequestCommand()` makes the battle loop execute
  it. `kitSkillIndex` indexes OUR `kit_skill_ids` order; `targetHeroId` is a
  snapshot battle-instance id. Wired: SSOT `battle.hud.methods` →
  `gamelink::context_call_two` → `battle_drive::cast_skill` → Tauri
  `battle_cast` → the Plans apply loop.
- **Target legality is mandatory, and the price is the whole FIGHT.** An
  ally-only skill aimed at an enemy builds a command the loop cannot execute
  AND corrupts the turn (the game raises its own error dialog). Measured:
  Marichka's `75002 "Font of Tenacity"` (`AllAllies`) was aimed at
  a Hydra head four times; the turn never advanced, then the battle ENDED and
  the client dropped to the Village needing a `bridge:inject` restart. So this
  is not "the cast is ignored" — it costs the run.
  Sides come from the corpus: `combat::Vocab::target_side()` → the `hero_kit`
  command's `side` per skill; the tree editor hides illegal policies and the
  apply loop picks its default target by side.
  **Anything ad-hoc that casts must ask the same classifier.** It reads the
  skill's own `targets` token first (SSOT `battle.formula.castTargets`:
  `AliveAllies`/`AliveEnemies`/`Producer`, …) and only for skills without one
  the EFFECTS' `target_type` (SSOT `battle.formula.targetSides`, enemy wins
  over ally). The two are different vocabularies; a skill that touches both
  sides is where the effect rule went wrong (153 healer/buffer skills read as
  enemy, two Hydra fights lost). Note the effect rule falls back
  to `Selfcast` when no token matches, so treat "not enemy" as "do not
  auto-aim at an enemy" rather than as a positive ally reading.
- **A cast the loop cannot execute has THREE causes and ONE symptom.** Illegal
  target side, a skill on COOLDOWN, and (presumably) any other rejected command
  all look identical from outside: `CreateCmdManually` + `RequestCommand` both
  return ok, and the turn simply never advances. Measured on the second
  Hydra fight lost this way — Lady Mikage's `82502` was cast, then re-cast six
  times while on cooldown, and the battle ended in the game's error box.
  So a driver needs all three guards, and the third is the one that actually
  saves the run:
  1. classify the target side (above) and never aim a non-enemy skill at an
     enemy;
  2. read `Skills/#<idx>.Cooldown` and refuse anything above 0;
  3. **compare `State.CurrentTurn` before and after every cast and STOP if it
     did not move.** One refused cast is harmless; retrying it is what kills
     the battle. Never loop a cast without this check.
- **The error box that follows is the REPORT box.** Title "ERROR", body "Would
  you like to send us an error report about this Battle?", buttons No/Yes.
  Press **No** (`_buttons/_list/#0.OnClick`) or `CrossAction` — the
  report would describe a fault our own cast caused, not one of the game. The client returns to the Village and the fight is lost.
- **One-turn auto flick** (`ChangeModeHit` + `IsAutoBattle` readback +
  `_currentTurns` poll) — the fallback for unplanned champs. Never flick
  while `_isWaitingForUserInput == false`: a turn is already resolving.
- **THE CAST IS THE TWO TAPS** (settled live, Doom Tower Hard
  71, SSOT `battle.hud.methods._castComment`): `TrySelectSkill(SkillData)`
  on the HUD root (its bool = the game taking the skill), then
  `TrySelectTarget(heroId)` on the mode — the command is applied within
  10 ms AND the HUD does its bookkeeping: the waiting flag drops, the
  selection clears, the bar's buttons go, the generator stops waiting; all
  come back with the next turn. The generator's own
  `CreateCmdManually` + `RequestCommand` applied the same command but left
  the HUD untouched (the bar drawn, the skill selected, the flag up — the
  "skill bar does not update" the user saw), and a tap-way cast after a
  generator-way one in the same fight WEDGED it (nothing waiting, the
  generator unable to handle a command, the turn meter stuck). The
  earlier conclusion below that the tap path is visual-only was reached
  without the HUD select first; it is wrong.
- **Commit signals (re-measured live, Doom Tower and Live
  Arena)**: the ONE that holds everywhere is the engine's applied-command
  capture (`/battle-events`, a new record of the battle on screen) — and,
  since the cast goes the tap way, the waiting flag dropping right after
  it:
  - `_isWaitingForUserInput` does NOT drop when the next turn is ours again
    (the next ally, or an extra turn) — it stayed 1 throughout;
    `_currentTurns` never moves in Live Arena.
  - The engine may apply a built command on its next frame, BEFORE
    `RequestCommand` — read the capture's mark before `CreateCmdManually`.
  - A command sent while the previous turn still plays out is DROPPED (no
    record, nothing ever applied) — about every second cast of a plan, each
    then played by the fallback flick. **The gate is the generator's own
    `CanHandleGeneratedCommand`** (SSOT `battle.hud.generatorCanHandle`,
    measured with `scripts/battle-ready.mjs` at 50 ms): false from the poll
    that saw the apply, true again ~550 ms later (with `_currentTurns`, where
    that moves), and a cast sent the moment it came back was applied. No
    other flag shows the window: the waiting flag, the generator's
    `IsWaitingForManualCommand`, `ClientBattleMode.get_CanSelectSkill`, the
    skill items' `_enabled`, `_isHideButtons`, `SelectSkillEnabled`, the HUD's
    23 display properties and the drawn skill bar (it empties under Auto
    only) all read "ready" straight through. `battle_drive::read_waiting`
    reads the gate with the flag, so every cast and flick waits for it.
  - **A Mythical's second body is on the bar.** After a Metamorph cast the
    HUD's `_activeSkills` lists the second form's five ids (Sabrael 8104201…
    8104205, read at 100 ms through two fights), so the cast
    path's target and cooldown checks (`battle_drive::skill_now`) find them;
    she walked First → Second → First → Second by casting Metamorph in each
    body, every cast applied. The engine swaps her kit under the same type
    id, so a move's kit is read as it stood when the cast was made
    (`kit_as_cast`), or the Metamorph row reads as a bare id.
  - **A secret skill is not on the bar until the game unlocks it** (Gharol's
    second-body Cornered Animal, read live): the HUD's
    `_activeSkills` holds four items for her six-skill body, the engine's
    `BattleSkill` carries `IsHiddenSecretSkill` 1 beside Cooldown 0 — and a
    `CreateCmdManually` at its kit index is still APPLIED, so the engine is
    no guard. The app folds the flag into the skill's `disabled`
    (`UnitView`), the plan refuses the step as blocked by the game, and
    `cast_skill` sends nothing for a skill the bar does not list or whose
    `SkillData.IsBlockedSkill` is set. The unlock was not observed live.
  - **Block Active Skills is a HERO flag** (Granyt Doorkeep under Lydia's
    Nullification and Aothar's Brand, Doom Tower Hard 88 and 71):
    `_heroState.ActiveSkillsBlocked` goes 1 while every `BattleSkill.Disabled`
    stays 0; on the bar `SkillData.IsBlockedSkill` goes 1 on every active but
    the first (A2, A3 marked; A1 and the passive not). `kitSkills`
    (`src/stats.ts`) folds the flag into the kit the same way. Elegaius's
    Spirits of Spite RAISES cooldowns, which hid this on floor 88 at first.
  - **Never resend a cast that was not applied.** Resends after a late one
    ended the battle in the error box (~20 sends of one A1). One
    send, a long wait (`battle_drive::cast_skill`).
- **The game's own target rule**: `ClientBattleMode.GetAcceptableTargets(
  SkillData)` → `Dictionary<heroId, ElementRelation>` — what the screen
  lights up for a tapped skill (SSOT `battle.hud.methods.acceptableTargets`;
  the SkillData sits at `_activeSkills/_list/#N/<Data>k__BackingField`).
  Live: an A1 answered the enemies, an ally skill the allies, a passive its
  owner. A command outside it ends a Live Arena battle as a loss.
- **Bridge call surface**: `/context-call` takes no arg · one int/bool
  (`arg`) · an OBJECT by walker path (`argPath`) · two ints (`arg`+`arg2`) ·
  int+object · an `Int32[]` (`argInts=1,2,3`) optionally plus a
  `Nullable<Int32>` (`argOpt=<int>|null`). The array form binds the overload by
  PARAMETER TYPE, allocates with the callee's own array class and roots it
  against the il2cpp GC; `&probe=1` builds and reads the array back WITHOUT
  invoking (prove the marshalling before risking a call — crash lesson #7).
  Zero-arg and array calls render their return value.
  `/context-inspect` dumps method parameter types — read them before calling
  anything (safety rule #1 in `battle-engine.md`), and for anything that starts
  or commits, capture the argument's MEANING too.
- Other generic primitives: `/call-static?…&args=` (typed multi-arg statics —
  `i:`/`l:`/`b:`/`f:`/`s:`/`n:` plus `p:`/`ap:` for an object at a model path)
  and `/type-call?type=…&path=<staticMember>&method=…` (call on the object held
  by a type's STATIC member, e.g. the navigation `Transitions`).

- View / dialog: `[DV] BattleHUD` → context type `BattleHUDContext`
- Battle scene: `<League>Arena` (the arena scene is named after the league)
- Reached via `/context-inspect?dialog=[DV] BattleHUD&path=…`

## Reading convention
Scalar values are read from the **parent context's field dump `i32` hint** at the
field's offset — value-type fields cannot be descended into (the walker refuses,
by crash-safety design). Reference-field `i32` values are pointers (garbage as
numbers) and must be ignored. `ContextProperty<int>` (e.g. `_cooldown`): read the
property object's own dump `_value` i32.

## Battle meta-state — `<CurrentState>k__BackingField` (type `State`)
Captured values in parentheses.

| field | offset | note |
|---|---|---|
| `StageId` | 20 | (3019001) arena stage |
| `RoundsCount` | 24 | (1) |
| `CurrentRound` | 28 | (0) |
| `BossesNumber` | 32 | (0) |
| `MaxTurnsInBattle` | 148 | (1500) turn cap |
| `IsAutoBattle` | — | bool |
| `Speed` / `AreaId` / `RegionTypeId` | — | |
| `CanSelectSkill`, `IsHardDifficulty`, `IsGoldenGoblin` | — | bool/flags |

The `State` also holds action delegates the battle engine pushes to
(`SelectSkill`, `ChangeMode`, `PushActiveSkillData`, `PushBossSkillData`, …) —
not walkable, but they confirm the engine → HUD data flow.

## Acting hero's skills — `_activeSkills` → `_list` (List) → `#N` (`SkillContext`)
Captured: 3 active skills, cooldown 0 (ready).

| field | note |
|---|---|
| `<TypeId>k__BackingField` | skill type id (i32) |
| `<Id>k__BackingField` | instance id |
| `_cooldown` | `ContextProperty<int>` → read its dump `_value` i32 |
| `_cooldownProgress`, `_level` | |
| `_isPassive`, `_isSelected`, `_isBlockedSkill` | bool |
| `_name`, `_description`, `_icon` | string/ref |

## Turn info — `_heroesTurns` (`HeroesTurnsContext`)
`_currentTurns`, `_maxTurns`, `_turnsToPause`, `_turnsToAlert`, `_areaId`,
`_regionTypeId`. Plus `_isWaitingForUserInput` on BattleHUDContext = it is our
manual turn (waiting for skill input).

## Actions (methods on `BattleHUDContext`)
`ClickOnSkill(1)`, `TrySelectSkill(1)`, `OnSelectSkill(1)`, `DeselectAllSkills`,
`EnableAutoBattle`, `HeroesTurnsState(1)`, `ResolveCurrentlySelectedSkillId(2)`,
`OnChangeSpeedHit`, `OnPauseClick`, `ChangeModeHit`. → enough for an auto/manual
battle driver.

## Auto-battle one-turn flick — VALIDATED live (arena, manual fight)

The half-auto runner's "unplanned champ takes one in-game-auto turn" primitive
works, end to end, with three bridge calls:

- **Toggle**: `GET /context-call?dialog=[DV] BattleHUD&method=ChangeModeHit`
  (0-arg — it IS the Auto button; `EnableAutoBattle` also exists but the
  toggle + readback below is deterministic either way).
- **Truth**: `State.IsAutoBattle` (bool, offset 16 in
  `<CurrentState>k__BackingField`'s field dump) — read via
  `/context-inspect?dialog=[DV] BattleHUD&path=<CurrentState>k__BackingField`.
  Observed 0 → (ChangeModeHit) → 1 → (ChangeModeHit) → 0, exact.
- **Progress**: `_heroesTurns._currentTurns` (i32, offset 136) counts ALL
  units' turns; `_isWaitingForUserInput` (bool, offset 348 on the root
  context) = an allied champ is waiting for manual input.

Observed sequence (speed 1): manual, `waiting=1`, turns=1 → Auto ON → the
pending allied action executed within ~530 ms (turns 1→2) → Auto OFF (read
back 0) → enemy turns played on their own (turns 2→6 — enemy actions never
wait regardless of mode) → engine halted at the next allied turn with
`waiting=1`.

Runner recipe: read `IsAutoBattle` (expect 0) → `ChangeModeHit` → poll
`_currentTurns` until it increments (≈500 ms at speed 1) → `ChangeModeHit`
→ confirm `IsAutoBattle`=0. Toggling off right after the increment keeps the
window to a single allied action even when two allied turns are adjacent in
the TM order. Implemented: `autopilot::battle_drive::flick_auto` (Tauri
`battle_flick_auto`), driven by SSOT `battle.hud`.

## Skill-cast probe (SOLVED in Round 8 below)

Probed live in a manual arena fight (3 active skills 62501/62502/62503, A1
preselected — `_isSelected/_value` = 1 on #0 by default):

- `ClickOnSkill(0)` / `ClickOnSkill(1)` via `/context-call`: **no effect** on
  selection or turns. The OLD bridge marshalled every arg as bool (0/1), so
  the int parameter only ever received 0/1 — consistent with the arg being a
  **skill id** (62502…), not an index. Unproven either way until re-probed.
- `SkillContext.OnClick()` (0-arg, on `_activeSkills/_list/#1`): no effect —
  the tile click flow likely runs through `OnClickStateChanged(pressed)` UI
  plumbing, not this VM method.
- `SkillContext.SetSelected(true)`: flips the VM `_isSelected` flag (read
  back 1) but does NOT drive the engine (no exclusive deselect of A1, no
  cast). `SetSelectedAndActivate(true)`: same, no cast.

**Bridge upgrade shipped with this session** (`ContextTools.Call` +
`Il2CppUi.InvokeInt`): `/context-call` arg now accepts any integer ("true"/
"false" still map to 1/0 — same 4-byte marshalling, zero regression).

**Round 2 (int-arg bridge live, user's Apply-once traces 22:47):**
`cast_skill(typeId)` reported `selected=true` but the second `ClickOnSkill`
never cast (A1 was the decision, and A1 is preselected by default — so
"ClickOnSkill(typeId) selects" is still unproven for A2/A3). Conclusion: the
HUD click path is VISUAL-ONLY; the cast commit lives engine-side.

**Round 5 — the manual-cast API, and a hard safety lesson.**

The command-producing object is `ClientBattleMode._generator`
(**`ClientCommandGenerator`**): `SelectSkill(1)`, `SelectTargetManually(1)`,
`MakeSkillCommand(1)`, `CreateCmdManually(2)`, `RequestManualModeCmd(0)`,
`Generate(1)`, plus fields `_selectedSkillId` (`Nullable<int>`),
`IsWaitingForManualCommand`, `_skillsApplicableToDeadEnemies`.

Established live:
- `generator.SelectSkill(<skill TYPE id>)` **works** — `_selectedSkillId` read
  back exactly `86802` / `97502`. So the skill argument is the TYPE ID.
- `mode.TrySelectTarget(<BattleHero object>)` is **accepted** (no throw) —
  its parameter is a reference, which is why every int attempt was a silent
  no-op. `/context-call` gained `argPath` (object argument by walker path).
- `generator.SelectTargetManually(int|object)` **throws**; `RequestManualModeCmd()`
  returns ok but produces nothing. So selection alone never submits: the real
  submit path still eludes us. Prime suspect: `CreateCmdManually(2)` — likely
  `(skillId, targetHero)`, now callable since `/context-call` accepts
  `arg` + `argPath` together (int + object).
- Target ids in the RECORD are battle-instance ids, and legality matters: the
  auto-played command shows hero 2 casting `86803` at hero **0 (an ally)**,
  so ally-only skills are rejected on enemies.

**Round 8 — the cast EXECUTES, and target legality is not optional.**

`generator.RequestCommand()` is the missing hand-off: build with
`CreateCmdManually(targetHeroId, kitSkillIndex)`, then `RequestCommand()` and
the battle loop consumes it. Verified end to end — `CreateCmdManually(4,1)` +
`RequestCommand()` produced recorded command `skill=86802 producer=2 target=4`
with `_currentTurns` 1 → 2. (`ApplyCommand`, `NotifyThatCommandGenerated` and
`Processor.ApplySkillCommand` are all dead ends: the first two are inert, the
third throws.)

**Illegal targets are worse than a no-op.** Casting an ally-only skill at an
enemy (A3 "Behold the Banner", target types `AllAllies/Producer/RelationTarget`,
aimed at an enemy) built a command that the loop could NOT execute and the game
raised its own "send us an error report" dialog — i.e. we corrupted that battle
turn. So the cast side is now derived from the corpus: the skill's own cast
target token (SSOT `battle.formula.castTargets`), else its effects' target
types (SSOT `battle.formula.targetSides`, enemy wins over ally, else
selfcast) — `Vocab::target_side()`, served per skill by `hero_kit`; the tree
editor only offers legal target policies, and the apply loop picks its default
target from the skill's side instead of "first living enemy".

**Round 7 — `CreateCmdManually` DECODED (builds a real command).**

`generator.CreateCmdManually(Int32, Int32)` is **`(targetHeroId, kitSkillIndex)`**
— proven live, not inferred: calling `(1, 4)` while hero 2 was acting produced
a recorded `BattleCommand` with `producer=2`, `skill=86805`, `target=1`.
Skill `86805` is the champion's FIFTH kit entry (index 4), and `1` is a
battle-instance hero id — so argument order and both id spaces are settled.
The skill index matches our own `kit_skill_ids` order, i.e. a plan's skill
index maps to this call directly.

Two further facts from the same run:
- The generator refuses to build a second command while one is pending
  (a following `CreateCmdManually(4, 1)` returned ok and produced nothing).
- **Creating ≠ executing.** `_record.Commands` is a LOG: the built command
  sits there, `_currentTurns` does not move and `_isWaitingForUserInput`
  stays 1. `mode.ApplyCommand(cmd)` and `generator.NotifyThatCommandGenerated(cmd)`
  are accepted but inert (the latter merely appends a duplicate log entry);
  `Processor.ApplySkillCommand(cmd)` throws.

So the missing link is the hand-off that makes the battle loop CONSUME a
generated command. Candidates, in order: `generator.RequestCommand()` /
`RequestManualModeCmd()` immediately after a successful create (the generator
likely holds the pending command and these pump it); the
`AfterCommandGenerated` / `Generate(Action<BattleCommand>)` delegate path
(needs constructing a delegate — not reachable through `/context-call`);
`Processor.ProcessSkills(Func<SkillCommand>)`, same delegate problem.

**Round 6 — the SIGNATURES, now that the dump shows them:**

```
ClientCommandGenerator          ClientBattleMode
  SelectSkill(Int32)              SelectSkill(SkillData)        ← OBJECT, not int!
  SelectTargetManually(Int32)     TrySelectTarget(Int32)        ← INT, not object!
  CreateCmdManually(Int32,Int32)  GetAcceptableTargets(SkillData)
  MakeSkillCommand(TurnAction)    GetPotentialTargets(SkillData)
  Generate(Action<BattleCommand>) SkipTurn(Int64)
  RequestManualModeCmd()          ApplyCommand(BattleCommand)
```

This retro-explains everything: every `mode.SelectSkill(<int>)` fed an int
where a `SkillData` POINTER was expected (silently wrong, and a crash risk),
and every `mode.TrySelectTarget(<object>)` fed a pointer where an int was
expected. Only `generator.SelectSkill(Int32)` was ever type-correct — which is
exactly the one call that verifiably worked.

Still failing: `generator.SelectTargetManually(<hero id>)` throws for every
living enemy id with a skill selected and `IsWaitingForManualCommand` true —
so its int is some other handle (target index? actor id?). Next, in order:
1. `generator.CreateCmdManually(skillTypeId, targetId)` — the direct
   two-int factory; `/context-call` now takes `arg` + `arg2` for it.
2. If that rejects the id too, `mode.SelectSkill(<SkillData object>)` first —
   a real `SkillData` is reachable at `…/m_target/_selectedSkillData`, and per
   skill via the HUD's `SkillContext.get_Data()` — then `TrySelectTarget(int)`.

**CRASH LESSON #4 — never invoke a method whose parameter TYPE is unknown.**
Sweeping `MakeSkillCommand(<hero>)` / `Generate(<hero>)` with a guessed object
killed the game instantly: native code cast the pointer to the expected type
and dereferenced garbage. Our dump only exposed method ARITY, so guessing was
structurally invited. Fixed: `DumpContext` now emits `"params":[type,…]` per
method (`il2cpp_method_get_param` + `il2cpp_type_get_name`). Rule: read the
signature first; if a parameter type is unknown or unmatched, do NOT call.

**Round 3 — the driver object is `ClientBattleMode`.** `State.SelectSkill`
is an `Action<int>` and its `m_target` IS the driver; invoking the delegate's
`Invoke` reached it but committed nothing. Dumping `m_target` gave the real
API (live):

```
ClientBattleMode: SelectSkill(1), TrySelectTarget(1), GetPotentialTargets(1),
GetAcceptableTargets(1), RefreshTargetIndicators(0), SkipTurn(1),
ApplyCommand(1), GenerateNextCommand(0), GiveUp(0), get_CanSelectSkill(0),
UseCheatSkill(2), …
```

That matches the game's own two-tap flow, and explains every earlier miss:
**SelectSkill only SELECTS** (and raises the target indicators);
**TrySelectTarget COMMITS**. So a cast is:

1. `/context-call path=<CurrentState>k__BackingField/SelectSkill/m_target
   method=SelectSkill arg=<skillTypeId | index>`
2. `… method=TrySelectTarget arg=<target battle-instance id>`
3. verify: `_heroesTurns._currentTurns` increments.

Implemented as `autopilot::battle_drive::cast_skill(skill_type_id,
target_hero_id)` (SSOT `battle.hud.modePath` + `methods.selectSkill` /
`selectTarget`): it tries the select argument as the TYPE ID first, falls
back to the HUD list INDEX, verifies selection through `_isSelected`, then
commits at the target, and reports which argument worked (`selectArg`).
The Plans Apply loop passes the tree's resolved target (first living enemy
otherwise) and still flick-falls-back on a miss.

**Round 4 — the cast WORKS; the commit SIGNAL was wrong (user run 23:10).**
An Apply-once with an A2 node reported "SelectSkill did not select (neither
type id nor index)" and fell back to the flick — but the user watched **A2
actually fire on the correct target**. Two engine timing facts explain it:

- **`_currentTurns` is a LAGGING signal**: it increments when the turn
  FINISHES (after the cast animation), not when the command is accepted. The
  4 s poll expired mid-animation, so a successful cast read as a failure —
  and the subsequent flick then "observed" that same increment and took
  credit for it.
- **`_isWaitingForUserInput` is the IMMEDIATE signal**: it flips false the
  moment the engine accepts a command. `cast_skill` now polls it (120 ms ×
  24) and treats `waiting == false` OR a turn increment as committed, then
  settles for the animation before reporting turn numbers.
- **`_isSelected` is unreliable after a programmatic select** (the HUD list
  is re-pushed), so it is INFORMATIONAL only and never gates the commit.
- `flick_auto` now refuses to run while `waiting == false` ("a turn is
  already resolving") — that stops it both from mis-crediting a cast and
  from auto-playing the NEXT turn.

Still ambiguous, by accident of the test case: for A2, type id 62502 and list
index 1 BOTH end up selecting A2 (a wrong-space argument is simply ignored),
and round 4 fired both in sequence. `cast_skill` now runs ONE full
select→commit attempt per argument and reports which one committed
(`selectArg`), so the next run names the semantics outright.

Also unexplored but promising for the runner: `SkipTurn(1)`, `GiveUp()`,
`GetAcceptableTargets(1)` (validating a plan's target policy before casting).

## NOT available here: full per-unit state
`BattleHUDContext` holds **no** units/heroes/team list. Its child dictionaries
are tiny (`_collections` count = 1 = just the skills list; `_childContextes` =
UI sub-contexts). All units' live **HP / turn-meter / buffs / debuffs** are
ECS/visual-rendered, not queryable model objects — so a live all-unit HP/buff
snapshot is not a clean context read. Opponent champion intel (stats/gear/sets/
relics/ascension) is a separate source: the arena opponent's defence-team
`Heroes` on the meta model.

## Doom Tower — full drive VALIDATED live (hard floor 1)

The prep screen (after picking a floor on the DT map) is
`[DV] DoomTowerHeroesSelectionDialog` / `HeroesSelectionDoomTowerDialogContext`:
zero-arg `StartBattle` launches with the currently selected squad (a
`StartBattle(Int32[])` overload exists for explicit hero ids — untested).
Useful zero-arg reads: `get_StageId`, `SelectedHeroIds`, `get_StartPrice`
(already-cleared floors replay FREE — "No Reward", no key cost, which makes
DT hard floor 1 the sanctioned scratch battle for bundle warms and probes).
Mind the prep screen's **auto-battle checkbox**:
many prep screens carry it, and with it ON the fight starts and runs itself —
7s for an overpowered squad. Turn it OFF to watch/record turn data
(`PrepareAutoBattle` / `OpenAutoBattleSettingsOverlay` on the same context are
the probe-side handles; not yet driven). The result screen is
`[DV] BattleFinishDoomTowerDialog` / `BattleFinishDoomTowerDialogContext` —
zero-arg `Close` returns to the DT map; `OnQuickRestartPressed` /
`OnNextStagePressed` exist for repeat loops. Scene names: the DT map reports
`DoomTowerMap` (the selection screens sit in scene `VoidTower`).
