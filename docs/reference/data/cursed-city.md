# Cursed City — live capture

How the Cursed City is shaped and where each fact a routine needs is read.
Read-only probes on the open map and one open picker; nothing was fought.

## Shape

- 4 districts (CursedCityDistrict1..4 = Cobblemarket, Deadrise, Plagueholme,
  Soulcross) × 25 stages, per difficulty (Normal, Hard), plus Amius
  (CursedCityMainBoss, 10051001 Normal / 10052001 Hard). Stage id =
  `<region><difficulty 1|2><nnn>`.
- **A map, not a ladder.** Static `Stage.CursedCity.RelatedStageIds` lists each
  stage's neighbours (Cobblemarket 5 → 4, 6, 15). A stage is OPEN exactly when
  it is not passed and one of its neighbours is passed — checked against every
  tile's own state on the live map, zero mismatches. So the plan needs no map
  read: the links (static) plus `IsPassed` (below).
- Static `Stage.HasBoss` / `HasDoubleBoss`, per district the same on both
  difficulties — bosses Cobblemarket 5 8 22 · Deadrise 9 17 21 ·
  Plagueholme 5 7 22 · Soulcross 5 9 17; double bosses Cobblemarket 13 18 20 ·
  Deadrise 10 14 15 · Plagueholme 10 12 16 · Soulcross 11 15 22. Every double
  boss carries `CursedCity.IsBarrierStage = true`.
- Awakened stages: `StartCondition.DoubleAscendCondition.TotalGrades` (the
  team's awakening total, e.g. 5 on Cobblemarket 23).

## The three keys

- Amius needs `CursedCity.Stages.MainBossKeysRequired()` = 3.
  `CursedCity.Stages.BossesWithKeyPassed`, `HasRequiredMainBossKeysCount`,
  `IsMainBossOpened`, `IsMainBossPassed` read the progress.
- WHICH stages hold the keys is per rotation AND per difficulty: three of the
  double bosses, one each in the first three districts — the same day Normal
  and Hard held them on different stages. The read that names them is the
  map tile:
  `SceneView/Canvas/Levels/<C|D|P|S><n>` (CursedCityMapItemContext),
  `/ui-invoke?object=Levels/C18&probe=1&path=_mainKey/_enable` → `_value` 1 on
  the key stages only, still 1 after they are passed. Nested probe paths use
  `/`, not `.`. Tiles scrolled out of view (seen: C24, MainBossLevel) answer
  "no active object". The tile also has `_type` (CursedCityLevelType:
  Common 0, DoubleAscend 1, Boss 2, DoubleBoss 3, MainBoss 4) and `_state`
  (CursedCityLevelState: Closed 0, Opened 1, Completed 2).
- The rotation's own list (`SharedModel.Meta.Stages.Entities.CursedCityData`:
  `ActiveConditionByStageId`, `ActiveBarrierStageIds`, `IsFirstRotation`) is
  `CursedCityStagesWrapper.StagesDynamicData` — a STATIC property, which is
  why the instance walker reads null there. Read from any screen
  (on the Village, no map open):
  `/call-static?type=Client.Model.Gameplay.CursedCity.InnerWrappers.CursedCityStagesWrapper&method=get_StagesDynamicData&hold=NAME`,
  then `/context-inspect?dialog=@held:NAME&path=ActiveBarrierStageIds`
  (`values`), and `/held?drop=NAME`. Its `Revision` equals the account's
  `UserCursedCityData.Revision`. `ActiveBarrierStageIds` held six ids: three
  per difficulty, one in each of the first three districts (the stage id's
  difficulty digit telling Normal from Hard) — and they ARE the key stages:
  the map's `_mainKey` scan, run right after on both difficulties, named the
  same six, per difficulty. The same holder type
  (`SharedModel.Meta.Stages.DynamicStageData`) also carries `FractionWarData`
  (`ActiveFractions(DateTime)`: the open crypts) and `FoggyForestData`; no
  static getter for those found yet.

## Passed / keys / difficulty

- `/call?path=CursedCity.Stages&method=IsPassed&arg=<stage id>` → True/False,
  this rotation, either difficulty; agrees with every tile's Completed.
  `StagesPassedCount()` counts the current difficulty.
- `CursedCity.SelectedDifficulty`, `CursedCity.Stages.CurrentDifficulty`.
  Stage keys are resource `CursedCityKeys`; a lost fight does not spend one
  (`Stage.OnlyVictorySubtractPrice = true`).

## Restrictions

- Every stage (Amius too) carries FIVE fixed sets in static
  `StartCondition.HeroConditions` (`Id` 1..5); the rotation picks one per
  stage. Index a list with `.#N` (`HeroConditions.#1`) — the list summary
  drops the nullable fields that carry the restriction. A set is
  `Fractions` (Normal: 5 factions, Hard: 3), sometimes with `Role`/`Roles`,
  `Element`/`Elements`, `Rarity`/`Rarities` or `Race`; early stages have none.
- The rotation's pick: the open picker's
  `get_ActiveConditionByStageId` (all 202 stages) and `get_HeroConditions`
  (this stage's one active set). The bridge's call-result serializer does
  not decode Int32 dictionary entries (`decoded:false`) and `/call-held`
  cannot wrap the generic Dictionary, so the table is not yet readable as
  values — a bridge serializer fix.
- `CursedCity.Data.BattleResultsByStageId.<id>.#<set>.BattleResults` holds
  Victory/Defeat counts per restriction set — not a team.

## Picker

- `/ui-invoke?object=Levels/<tile>&method=OpenSelectionDialog` →
  `[DV] CursedCityHeroesSelectionDialog` (HeroesSelectionCursedCityDialogContext):
  `get_StageId`, `SelectedHeroIds` (the team the game pre-fills — the "last
  team"; can be short, `FilledHeroesSelection` false), `HeroPicked`,
  `StartBattle(Int32[])`, `Close`.
- Map: `CursedCityTransition.Action(null)` → `[DV] CursedCityHUD`
  (`OnDifficultyChanged`, `DifficultyDropdownOptions`; no switch wired yet).
