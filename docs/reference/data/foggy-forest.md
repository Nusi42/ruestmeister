# Grim Forest — the mode that is a board, not a stage list

Captured live (Hard rotation).
The data half is `foggy-forest-map.json`, dumped by
`scripts/dump-foggy-forest.mjs`.

Every other place in the game is a ladder: pick a region, pick stage 7, fight.
The Grim Forest is not, which is why the SSOT already marks it
`areas.stageShapes.FoggyForest = "roguelike"` and why `stages.json` cannot
describe it — **a stage number there means nothing**. This file is what it is
instead.

## The board is fixed; the content and the path are not

Three separate things, on three different schedules:

| | what | where | changes |
|---|---|---|---|
| **the board** | 403 slots, their zone, and which slots touch which | `StaticFoggyForestMapData` → `foggy-forest-map.json` | game updates only |
| **the content** | what sits on a slot this rotation | rolled per account, read live | every rotation |
| **the path** | which links are actually open | `FoggyForestSlotData.DynamicConnections` | every rotation |

The account owner put it exactly right: *the stages are always positioned
identically, only their content and path differ.* That is the shape of the
model too.

### Slot ids name a zone, never an order

403 slots, one per `FoggyForestStageSlot` member:

| family | count | zone |
|---|---|---|
| `ST1`, `ST2` | 2 | the two starts (Easy, Nightmare) |
| `E`, `EE` | 23 + 43 | `FoggyForestEasyZone` |
| `M`, `EMA`/`EMB`/`EMC`/`EMD` | 99 + 153 | `FoggyForestMiddleZone`, sub-zones `Middle1..4` |
| `H`, `EH` | 25 + 45 | `FoggyForestHardZone` |
| `X`, `EX` | 5 + 8 | `FoggyForestExtraHardZone` |

**Consecutive numbers are not neighbours.** Only 1 of 22 `E` pairs and 8 of 98
`M` pairs are linked at all, so `E7` tells you nothing about where E7 sits.
Do not sort by it and do not present it as progress.

The shape is **rooms and corridors**. Numbered slots almost never touch each
other — `E` slots have 52 `EE` neighbours against 2 `E` ones, `M` slots have
176 `EM*` neighbours against 22 `M` ones — and are joined by chains of one or
more E-prefixed slots. That is precisely the player's "a stage, then one or
more steps, then the next stage". The connecting slots are ordinary slots:
they carry content and are fought/opened like any other.

### The static graph is deliberately disconnected

956 directed links, perfectly symmetric, so **478 undirected edges**. But they
fall into **12 components**, and from `ST1` only 74 of 403 slots are reachable.
That is not a dump bug: `ConnectedStages` is the skeleton every rotation shares,
and each rotation wires the islands together through `DynamicConnections`.
The components are roughly one per sub-zone, plus five Hard-zone fragments and
one isolated slot (`M98`).

So a rotation's real graph = static skeleton + that rotation's dynamic links.
Anything drawing "the map" from the corpus alone is drawing the skeleton.

### Two adjacency lists, two meanings

- **`ConnectedStages`** — where you may MOVE from here.
- **`VisibleStages`** — what you can SEE from here, which is *not* the same set.
  `ST1` connects to `EE18`/`EE29` and reveals `EE17`, `EE19`, `EE28`, `EE30` —
  its neighbours' other neighbours. This is the fog of war; combined with
  `FoggyForestSlotState` (`Hidden → Visible → Opened → Passed`) it is why the
  map uncovers as you walk.

## Not everything on the board is a fight

`FoggyForestMapElementType` — 19 real members plus two aggregates (`Chest` 100,
`Altar` 101) that are category values, never a slot's content:

- **fights** — `SimpleEnemy`, `SideBoss`, `SkullEnemy`, `SkullBoss`,
  `MythicalBoss`, `MainBoss`, `Minion`, `GoldenGoblin`, `Mimic`
- **not fights** — `EmptyStage`, `SmallChest`, `MediumChest`, `BigChest`,
  `CurioChest`, `CurioAltar`, `HeroAltar`, `RefreshAltar`, `Hidden`

The non-fights are opened by their own commands — `OpenFoggyForestEmptyStageCmd`,
`OpenFoggyForestChestStageCmd`, `OpenFoggyForestAltarStageCmd` — and have no
stage id at all. **So yes: a slot can be a step with nothing to fight**, and any
model that assumes "slot ⇒ stage ⇒ lineup" will be wrong for roughly half the
board.

### A chest and a mimic are the same picture

`MapElementByRandomElement` is the trap, stated in data:

```
SmallMimicChest  -> SmallChest      SmallRandomChest  -> SmallChest
MediumMimicChest -> MediumChest     MediumRandomChest -> MediumChest
BigMimicChest    -> BigChest        BigRandomChest    -> BigChest
SimpleEnemy      -> SimpleEnemy     SideBoss          -> SideBoss
```

A mimic renders as an ordinary chest until it is opened. Never promise a player
that a chest is safe — the client itself cannot tell.

Randomised slots are governed per `(zone, sub-zone)` by
`UserFoggyForestRandomElementsData`: a `RandomElementsAmount` quota plus
`Cooldown` and `OpensWithoutElement` counters — a pity timer, so the rolls are
not independent. One live rotation (Hard) produced 34 random
elements: 8 `SimpleEnemy`, 3 `SideBoss`, 9 `TreasureHunt`, 8 real chests and
**6 mimics**.

### Every stage says what kind of node it is

`Stage.FoggyForestElementType` — dumped for all 422 Grim Forest stages into
`foggy-forest-map.json.stageElementTypes`. The id itself encodes it too (the
hundreds digit of the last three: `x001..x020` SimpleEnemy, `x101..` SideBoss,
`x201` GoldenGoblin, `x301..` SkullEnemy, `x401` Mimic, per region), but read
the field, not the digit.

Live catalogue: 164 SimpleEnemy · 116 SideBoss · 34 SkullEnemy · 32 SkullBoss ·
32 MythicalBoss · 22 Mimic · 12 GoldenGoblin · 8 Minion · 2 MainBoss.

## Fielding a squad: you play a deck, not your roster

This is the part that makes Grim Forest unlike every other fight target, and it
is why the optimizer cannot simply "build the best champion" for it.

1. **Per rotation you commit two decks of 20 champions** —
   `UserFoggyForestDecksData.Decks`, verified live as 2 × 20 hero *instance*
   ids. `FoggyForestSetDeckCmd` sets them. Outside those 40, nothing else can
   be fielded all rotation.
2. **Each stage DRAWS from the decks.** `Stage.FoggyForest.HeroesFromDeckCount`
   is a per-deck count — `[8, 8]` on the stage measured, so 16 champions are
   offered. `RollHeroesCmd` (the "Draw Champions" button; context command
   `TryRollHeroes`) performs the draw.
3. **You then pick up to `Stage.UserHeroesCount`** (5 on the stage measured)
   from what you drew.
4. **A redraw costs a token.** `UserFoggyForestDecksData.AdditionalDailyRollRefreshes`
   is the "Redraw Token n" count on screen;
   `FoggyForestDecksSettings.RollRefreshesLimit` caps them.
5. **Drawn champions are held.** `GetRolledHeroesFromActiveStages` /
   `RemoveRolledHeroesFromActiveStages` — a champion committed to an open stage
   is not available elsewhere, so the deck drains as the run goes.

`HeroAltar` slots grant an extra draw (`ActivatedAdditionalHeroAltar`),
`RefreshAltar` slots restore redraws, `CurioAltar`/`CurioChest` give curios
(`FoggyForestCurioType` = Battle / Xp / Coins) — the run-scoped power-ups.

Consequences worth stating plainly:

- **A build is only as good as the draw.** Scoring one champion against one
  stage is much weaker advice here than in a dungeon, because you may not be
  offered her.
- **The fight carries run-scoped bonuses.** `FoggyForestFlat` / `FoggyForestPercent`
  are their own source in `BattleHero.Bonuses` (SSOT `battle.bonusSources`), so
  a Grim Forest enemy or ally is not the sheet the corpus alone predicts.

### The first champion clicked leads, and only unscoped auras work

Read off 509 recorded Grim Forest fights (the battle setup's
`Leader` bonus source). The champion in board slot 0 leads: every leader
share matched slot 0's aura, never another's alone. Slot 0 is the first one
clicked on the picker: the picker's order and the board's matched. Only an
aura with no area scope works here: each fight led by an `Arena`-scoped aura
carried no leader share at all. `areas.auraAreaOf` names no scope for
`FoggyForest`, so `auraAreaWorks` already answers this. The enemy side has
leaders too.

## Reaching it programmatically

- **Navigation in:** SSOT `navigation.transitions.foggyForest` =
  `FoggyForestTransition`. That reaches the MAP.
- **A node is tapped through the map's own context** (read live;
  the tap itself not yet fired from the app). The scene root `SceneView`
  carries `FoggyForestMapContext`, whose `_items/_list` holds ALL 403 slot
  contexts (`FoggyForestMapItemContext`), on screen or not — the scene
  objects under `SceneView/Canvas/Levels/<slot>` are only the ones near the
  camera (a fraction of the map), so they are never the read. Each item has a zero-arg `OnClick` (it dispatches on its own to
  `OnBattleSlotClick` → the picker, or `OnEmptySlotClick` /
  `OnChestSlotClick` / `OnAltarSlotClick`), `_slot`, `_mapElementType`,
  `_state`, and `_stage` for a fight. SSOT `keyLegs.grimForest`; the read is
  `autopilot::grim_forest`, and `cargo run -p autopilot --example key_state
  -- --forest Hard` prints it. There is still no
  `Create…FoggyForestBattleCmd`, and none is needed.
- **Probing a null member stops a `/batch`**: an item's `_dynamicData` is
  null on a slot this rotation keeps no record for, so the read probes the
  item, then `_stage` only where its pointer is set. Hops are kept at 40
  probes. (The game died twice while this was read — both times right after
  an SSOT edit under a running `tauri dev`, which kills it by itself:
  battle-engine.md, safety rule 7.)
- **A slot with nothing to fight grants its prize when it opens**, then
  shows it in a pop-up (`OverlayDialogs`), one per slot, queued: a curio
  chest `[OV] CuriosCongratulationsOverlay` (its "Collect & Equip" is
  `Close`), a chest `[OV] GachaChestOverlay` (its "Claim" is `OnClose`). A
  tap behind a pop-up still opens the slot, so the leg clears them before
  every tap (SSOT `keyLegs.grimForest.popups`).
- **The decks come before a difficulty's first tap of a rotation** (account
  owner; the setup seen live on Normal, pre-filled with last
  rotation's 10 + 10): `FoggyForestDeckSetupIntroOverlayContext` →
  `OpenDeckSetupOverlay()` → `FoggyForestDeckSetupOverlayContext`. Its
  `_heroIdsInSquad1` / `_heroIdsInSquad2` lists against `_maxHeroCountInSquad`
  (10 on Normal) say whether both decks are full — NOT `_squad2HeroCount`
  (read 0), `_maxSquadHeroCount` (read 2) or `_isSetButtonActive` (read off
  with Set lit). `OnConfirmClick()` sets them and raises a confirm message box. The
  leg confirms full decks and never fills one (SSOT `keyLegs.grimForest.decks`).
- **A fight's picker opens with nothing drawn.** `_hadRolledHeroes` is off
  until its `TryRollHeroes()` ("Draw Champions", free the first time) runs;
  the draw then shows in `[OV] FoggyForestRollHeroesOverlay` (Confirm =
  `Close`; its own TryRollHeroes is the token-costing redraw). The champions
  drawn are the picker's `_rolledHeroes` (8 + 8 + an altar's bonus one).
  The picker's row list is the whole deck, undrawn ones locked — never the
  draw. `autopilot::grim_forest::draw`.
- **The difficulty** is the HUD's `_difficultyDropdown`: `_selectedDifficulty`
  plus `OnDifficultyChanged()`, the Cursed City's shape.
- **Everything after that drives fine.** The champion-selection screen is
  `[DV] FoggyForestHeroesSelectionDialog` /
  `HeroesSelectionFoggyForestDialogContext`, and it carries
  `StartBattle(System.Int32[])` — the named-squad start — plus `_forestSlotId`,
  `_stage`, `_refreshCount`, `_heroesIdsInDeck`, `_rolledHeroes` and its own
  `_autoBattleCheckbox`.

**The map's own screen coordinates are NOT readable.** They live in the scene,
not the model and not the canvas, so a pixel-faithful copy of the game's map is
out of reach with the current bridge surface. Any map we draw is a layout we
derive from the topology.

## What the account's progress is

The goals a player chases each rotation are QUESTS, category `FoggyForest`
(`_userWrapper.Quests.Quests`, 13 per difficulty, their state and counter in
`Quests.QuestData.OpenedStates.#i.Completions.#0`):

- **`ByFoggyForest`** counts slots opened, filtered by `SlotTypes` — the
  chest quests count `SmallChest`/`MediumChest`/`BigChest` only (a Mimic,
  a curio chest and a goblin do not), the altar quests the three altars.
  `CountRequired` / `CountCollected` / `Difficulty`.
- **`ByBattle`** counts wins of different stages (`IfDifferentStages`), by
  `AreaTypeId` and `Difficulty`, some narrowed to a `FoggyForestSlotType`
  (Minion, MainBoss, GoldenGoblin) or a `RegionTypeId` (the Nightmare zone).
  A completed one reads `CountCollected` -1.
- **Charms** are the TreasureHunt pieces: random content
  `ElementType: TreasureHunt` on a slot, counted as the resource
  `FoggyForest<Difficulty>TreasureHuntParts`. Redraw tokens are
  `FoggyForest<Difficulty>RollRefreshes`; the energy is one resource,
  `FoggyForestEnergy`, for both difficulties.
- **Grim Crowns** unlock the final boss (`MainBoss`): the resource
  `FoggyForest<Difficulty>MainBossKeys`, 3 needed. Short of them a tap on the
  boss brings no picker, only `[OV] FoggyForestMainBossKeysAcquiredOverlay`
  ("Grim Crowns acquired: n/3"); nothing is spent (live, Normal).
  The same overlay shows after a win that takes a crown.
- `_userWrapper.FoggyForest.Stages` answers `/call` getters taking a
  DifficultyId as its int (Normal 1, Hard 2): `CompletedMimicsCount`,
  `IsMainBossPassed`, `UserCanGetMimicChest`.
- **Squad level** ("Squad Progress" on the HUD) is per difficulty, in
  `…DifficultyDatas.#N.ProgressionData`: `Level`, `Experience` (the TOTAL
  XP, not the XP into the level) and `LevelUpCards` (the trait cards on
  offer, null when none is). The XP a level needs is static,
  `StaticData.StageData.FoggyForestData.ProgressionData`: `MaxLevel` 30,
  `MaxXp` 11650, and `InfoByLevel` (a Dictionary keyed by level 2..30, its
  `_entries.#i.value` a StaticFoggyForestLevelInfo) with `RequiredXp` — the
  total to reach that level, 100 at 2 rising to 11650 at 30 — and
  `CardCount`, the cards a level-up offers (3; 2 at levels 10, 20, 30). The
  bar is full when `Experience` ≥ `RequiredXp` of `Level`+1 while `Level` is
  under 30; read live on Hard with the bar not full, `Level`
  matching the HUD and `LevelUpCards` null. XP can run ahead of `Level`: it
  rises by one per card collected, each level with its own `LevelUpCards`
  (live: several levels owed came as one offer after another).
  How a pop-up is lost and brought back: SSOT
  `keyLegs.grimForest.cards._waitingComment`.
- A difficulty's committed decks are `…DifficultyDatas.#N.DecksData.Decks`;
  null until the player sets them up (the game then offers `SuggestedDecks`).

## Reading it live

```
_userWrapper.FoggyForest                       .SelectedDifficulty, .Active, .Enabled
_userWrapper.FoggyForest.Data.DifficultyDatas  one entry per DifficultyId (Normal, Hard)
   .#N.StageData.LastActivitySlotId            where the account stands
   .#N.StageSlots                              slot -> { Completed, RandomElement, ... }
   .#N.DecksData.Decks                         2 x 20 hero instance ids
StaticData.StageData.FoggyForestData.MapData   the board
StaticData.StageData.StagesById.#<id>          .FoggyForestElementType, .FoggyForest.HeroesFromDeckCount
```

Two walker traps, both cost a probe here:

- **`StageSlots` is keyed by the slot ENUM and cannot be indexed.** `#ST1` is
  not a number and `#1` is not the boxed enum. Zip the dictionary's rendered
  `entries` (correct keys, in order) against `_entries.#i.value`.
- **Reading the `Entry` struct directly mis-renders the key** — `_entries.#0.key`
  came back `-1562124560` for `ST1`. Its `hashCode` happens to be the enum
  value, but use the dictionary's own rendering rather than relying on that.

## The Golden Goblin is scored by damage, not by a win

Measured live on both difficulties; the paths are SSOT
`keyLegs.grimForest.goblins`.

- **One fight's damage passes up to four thresholds**, the same four for
  every goblin of a zone and difficulty
  (`StaticFoggyForestRewardsData.GoldenGoblinRewardData`: `Zone` →
  `PrizeByDamage`):

  | | Easy zone | Middle zone | Hard zone |
  |---|---|---|---|
  | Normal | 140k / 190k / 380k / 600k | 450k / 600k / 1.2M / 1.8M | 1.4M / 1.9M / 3.8M / 5.6M |
  | Hard | 2M / 4M / 7M / 10M | 4M / 7M / 13M / 20M | 8M / 12M / 23M / 35M |

- **Nothing adds up over visits.** Each fight starts from zero; the best
  single fight decides which prizes are won. A revisit spends no energy
  (only the first win does).
- **The result screen reads Defeat** (`BattleResultType` 2) whatever the
  damage — the team falls in the end. `IsGoldenGoblinWithCompletedMilestones`
  on that screen is true only once all four are won.
- **Two "done" flags disagree.** The account's `UserFoggyForestStageSlot`
  turns `Completed` from the first prize, and lists the thresholds passed
  in `GoldenGoblinCompletedMilestones`. The MAP's slot state stays
  **Opened until all four are won** and only then reads Passed — so the
  walk offers a goblin again until it is done.
- **The damage is the goblin's `LimitedDamageTaken`**, which keeps counting
  while his Health reads 0 (1.8M passed by turn 6 on Normal Middle).
- **Giving the fight up keeps what it reached**: given up in the game at
  turn 20, the slot held all four; nine starts after give-ups were all
  taken. So the leg ends a goblin fight once the top threshold is passed.

## The absolute/relative flag anomaly (22 stages, settled)

**Settled** on a Normal Golden Goblin (stage 14021202): its
`Bonuses/ModifiersFlat` held `Health 1 / Attack -0.5 / Defence -0.3` beside
`Speed 50 / Resistance 150 / Accuracy 175`, and `ModifiersPercent` held
nothing. The engine honours the absolute flag, so our card is right for
those 22 stages. The narrowing that led there:

Some stage modifier rows carry a **fraction-shaped value on HP/ATK/DEF while
flagged absolute**. Our decode is faithful — read straight off
`StagesById.14011201.Modifiers`, the game itself says `Health 1 / Attack -0.5 /
Defence -0.3`, all `IsAbsolute: true`, beside `RES 100 / ACC 125 / SPD 25`
which are sensible flat points.

Narrowed to one sentence from static data alone, once
`Stage.FoggyForestElementType` was found (now dumped for all 422 Grim Forest
stages into `foggy-forest-map.json`): the anomaly is EXACTLY the **Normal**
difficulty rows of the four bonus/trap node kinds — GoldenGoblin, Mimic,
Minion, MainBoss — and nothing else in the game. 22 stages.

| element type | Normal | Hard |
|---|---|---|
| GoldenGoblin (6/6) · Mimic (11/11) · Minion (4/4) · MainBoss (1/1) | `HP 1 / 0.5 / 0.1` **absolute** | `HP 2 / 1` relative |
| SideBoss (116) · SkullBoss (32) · MythicalBoss (32) | relative | relative |

So the earlier "two templates of 12+ each" was not zone or boss tier: it is one
difficulty tier of one small family. That reads as a data-entry slip on the
Normal tier — `HP 0.1` as an ABSOLUTE is +0.1 HP, which no designer authors —
but the engine question is unchanged, because "a Normal-tier goblin/mimic
simply gets no HP/ATK/DEF scaling" is also coherent for a burst-it-fast piñata.
