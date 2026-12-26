# Raid: Shadow Legends — Game Surface

IL2CPP navigation RECIPES for the game surface — *what to reach and how* to
drive each feature. FQNs, MVVM context-call paths, and game command type
names. These are research notes, NOT implementation status: what the bridge
actually serves is the routing table in `gamebridge/src/GameBridgePlugin.cs`,
and what the app drives lives in `crates/autopilot` + the SSOT
(`shared/game-surface.json`). Many recipes below have no consumer yet — they
are the map for future features (see `docs/BACKLOG.md`).

> Endpoint names in older revisions of this doc (`/navigate`,
> `/battle-state`, `/invoke-context`, `/dismiss`, …) never existed here;
> the bridge exposes generic primitives instead (`/context-inspect`,
> `/context-call`, `/call-static`, `/command`, `/overlay-close-all`) with
> feature logic on the Rust side.
> Known name drift where code is right and old notes were wrong:
> `StartBattleClick` (not `StartBattle`), `FirstTeam`/`SecondTeam` (not
> `PlayerTeam`/`EnemyTeam`), `SkillTypes` (not `SkillTypeById`), `TypeId`
> (not `BaseTypeId`), list indexing `#N` (not `[n]`), nav keys
> `clanBoss`/`liveArena`/`dungeons`/`factionWars`.

> Stability: method/command FQNs survive game updates (reflection looks up
> by name). RVAs and any direct field offsets MOVE per patch — everything in
> code reads by field NAME via the walker, never by offset.

**Two universal primitives** everything is built on:
- **Navigate** → invoke a static parameterless method on
  `WebViewInGameTransition` (SSOT `navigation.targets`; Tauri `navigate`).
- **Context-call** → BFS the Unity dialog tree, find a MonoBehaviour
  exposing `get_Context`, invoke a method on that MVVM context
  (`/context-inspect` to read parameter types FIRST, `/context-call` to
  invoke). Method names are discoverable from the not-found error payload.
- **Game commands** → `FindType("<FQN>")` → construct → enqueue on the
  client command queue (main thread only; `/command`). Every `*Cmd` below.

Fixed-point everywhere is **32.32** (`value = raw >> 32`).

---

## 1. Navigation

Tauri `navigate(target)` → `/call-static` on `WebViewInGameTransition`
(the SSOT `navigation.targets` keys are `arena`, `arena3x3`, `clanBoss`,
`campaign`, `dungeons`, `factionWars`, `liveArena`, `siege`, `village`,
`alliance`):

| target (SSOT key) | method |
|---|---|
| `arena` | `OpenArenaDialog` |
| `arena3x3` | `OpenArena3x3Dialog` |
| `clanBoss` | `OpenClanBossDialog` |
| `campaign` | `OpenBattleMode` |
| `dungeons` | `OpenDungeonsHUD` |
| `factionWars` | `OpenFactionWarsDialog` |
| `liveArena` | `OpenLiveArena` |
| `siege` | `OpenSiege` |
| `village` | `MoveToVillage` |
| `alliance` | `OpenAlliance` |

Type resolves across namespaces: `Client.ViewModel.InGameTransition`,
`Client.ViewModel.Contextes.InGameTransition`, `…Contextes.GlobalEvents.
InGameTransition`, or an assembly scan for `WebViewInGameTransition`.

**Context-call** searches (when no explicit path) the active children of
`UIManager/Canvas (Ui Root)/{Dialogs,OverlayDialogs,MessageBoxes}` (BFS
depth 6). Arg forms: none · int/bool · object-by-walker-path · two ints ·
int+object — read `/context-inspect`'s parameter types BEFORE calling.
Arbitrary statics: `/call-static`.

---

## 2. Classic Arena

- Nav: `target=arena` → `OpenArenaDialog`.
- Opponents: `UserWrapper.Arena.ArenaData.Opponents` — per opponent
  `{UserId, Status, ArenaPoints, TotalPower, Name}`. **Status is OUR side
  (measured): 0=None (not played on this list), 1=Defeated (they
  beat us — still playable, a rematch is allowed), 2=Won (we beat them —
  locked until a new list).** The list the arena legs read is the dialog's
  view-model, which also carries each enemy's champions and exact team power:
  SSOT `arena.boards` / `arena._boardsComment`.
- New list: the battle tab's `OnRefreshClick` — free while the free one is
  ready, else 5 gems with NO confirmation; either kind restarts the 15-minute
  free timer. (`RefreshArenaOpponentsCmd` is the command under it.)
- Auto or manual: both start from the picker (measured). Auto =
  the auto box ticked (or the saved team loaded with `SelectPresetsForBattle`)
  then the start; manual = `StartBattle(Int32[])` with the box off, after which
  the battle waits for our input as long as it takes (held 40 s, then put on
  Auto, and the game finished it). A strong team can finish an auto battle in
  ~11 s from the start.
- Start: `StartBattle` on the open `ArenaHeroesSelectionDialog`.

## 3. Tag Team / 3x3 Arena

- Nav: `target=arena3x3` → `OpenArena3x3Dialog`. Token resource id **6**
  (`Arena3X3Tokens`), 10 handed out at 00:00 UTC.
- The list, the new list (15 gems paid) and the picker: SSOT `arena.boards.tagTeam`.
  The row's `OpenHeroesSelectionDialog` takes the row's own `ArenaOpponent`;
  `OnStartBattleClick` checks tokens first and opens the refill window at 0.
- A series is three battles, won on two (won-won-lost is a WIN), points per
  battle. Normal = one HUD for all three; quick = no HUD. Both end in a reward
  dialog then a per-battle summary: SSOT `arena.tagTeamResult` /
  `_tagTeamResultComment`.

## 4. Live Arena

Driven end to end (`autopilot::live_arena`, the paths in SSOT
`liveArena`, the probe notes in `_liveArenaComment`). Rig:
`cargo run -p autopilot --example live_arena_smoke -- state | claim | refill <gems> | play <pool> [bans] [leaders] --yes`.

- Nav: `target=live_arena` → `LiveArenaTransition`. Tokens resource id **7**.
- Season read: `UserWrapper.LiveArena.{CurrentPhaseEndTime, SeasonPhase
  (Nullable<LiveArenaSeasonsPhaseTypeId>), SeasonNumber}`.
- The screen's battle tab: open now (`_liveArenaSchedule/_active`), Find
  Opponent (`MatchMakingClick`, spends a token), the quests (`_dailyQuest`
  5 battles → a refill item, `_regularQuest` wins → a chest, the three
  daily-wins stages) — each claimed by its own zero-arg click.
- The draft is ONE dialog with three phases (pick, ban, leader) and a clock
  per turn; a turn left alone is filled by the game. Rows are the usual
  picker rows (`AddToSquad`); ban and leader are `TrySelectSlot(squad,
  heroId)` with the squad passed by dialog path (`dp:` arg spec).
- The battle is a normal BattleHUD (Auto via `ChangeModeHit`); the result is
  `BattleFinishLiveArenaDialog`.

## 5. Clan Boss

- Nav: `target=cb` → `OpenClanBossDialog`. Difficulty enum
  `AllianceBossTypeId`: Easy=0 Normal=1 Hard=2 Brutal=3 Nightmare=4
  **UltraNightmare=5**.
- **Direct start (preferred):** `CreateAllianceBossBattleCmd(
  AllianceBossTypeId boss, int[] heroIds, Nullable<int> presetId,
  Nullable<bool> isQuickBattle)`. `heroIds` = 5 owned instance ids, built
  as `Il2CppStructArray<int>`. **`isQuickBattle` must be false** for a
  readable foreground battle (`true` → `Battle_ParallelInvalidRegion`).
- UI flow alternative: `AllianceEnemiesBattlesContext.OnStartClick` then
  `StartBattle` on the heroes-selection dialog.
- Quick-battle: **disable before StartBattle to record it** — when on,
  `StartBattle` dispatches `PlayQuickBattleCmd` (instant, no BattleScene).
- Claim chests: `TakeAllianceBossRewardCmd(AllianceBossTypeId)` per
  difficulty.
- **Chimera prep screen captured live**:
  `[DV] AllianceChimeraHeroesSelectionDialog` /
  `HeroesSelectionChimeraDialogContext`, reached from the boss's own
  transition. It carries `StartBattle(System.Int32[])` (plus the zero-arg
  overload and `StartBattleClick`), `SelectedHeroIds()`, `HasSelectedHeroes`,
  and BOTH checkboxes: `_autoBattleCheckbox` (`AutoBattleCheckboxContext`,
  `Set(System.Boolean)`) and `_quickBattleCheckbox`
  (`ChimeraQuickBattleCheckboxContext` — its `Set` takes
  `(UserReadGuard, State)`, so drive `OnToggleClicked()` and read
  `get_Active()` back). Demon Lord and Hydra are presumed to have the same
  shape under their own dialog names; capture them the same way.

## 6. Dungeons & Campaign

- **Super Raids** on a dungeon picker is the picker's `MultiRun` child
  context, not a checkbox: `MultiRun/_active` + `get_Value` reads the box,
  `MultiRun/_multiplier` + `get_Value` the factor (2 = Double), `CanToggle()`
  says whether it may flip and `OnToggle()` flips it. `get_BattleMultiplier`
  answers an opaque enum box — read the property. SSOT
  `heroesSelection.superRaid`, notes in `_superRaidComment`.

- Open dungeon: `WebViewInGameTransition.OpenDungeonOfType(RegionTypeId)`
  — **RegionTypeId enum, not an index**: void_keep=201 spirit_keep=202
  magic_keep=203 force_keep=204 arcane_keep=205 **dragon=206 ice_golem=207
  fire_knight=208 spider=209 minotaur=210**.
- Difficulty: `DungeonsDialog/…/Dropdown.set_value(N)` (0=Normal, 1=Hard).
- Stage start: `HeroesSelectionPveDialogContext.StartBattle`.
- **A start short of energy opens the energy refill window, not a battle**
  (dungeon picker): `/views` then lists
  `[OV] ResourceMultiRefillOverlay` (container OverlayDialogs, context
  `ResourceMultiRefillOverlayContext`) beside the picker, whose
  `CurrentState` reads ResourceTypeId 1 (Energy). That entry in `/views`
  is the detection (`autopilot::energy::refill_asked`). Its Cancel and ✕
  have no method of their own: the buttons context
  (`_buttons`, `ResourceMultiRefillButtonsContext`) carries only
  `Purchase`/`ApplyItem`/`Claim`, and the overlay context's zero-arg
  `Close` is the only way out the bridge sees. Called once on this window
  (via `/context-call`), `Close` answered ok and set `_closing` to true, but
  the window stayed on screen and in `/views` for 10 s and more; nothing
  was spent. So no safe close is known here — a run that meets it ends and
  asks the player to press Cancel. The app's price check before every start
  (`payNext`, `src/placeCost.ts`) keeps it from opening at all.
- Campaign: `target=campaign` → `OpenBattleMode`; `/open-chapter?n=1..12`;
  `/open-region-tile?id=<RegionTypeId>` (finds `MapRegionItemContext` where
  `_regionType==N`, calls `OnClick()`); `/open-stage-tile?id=N` (finds
  `StageContext` where `_stage.Id==N`, calls `OpenSelectionDialog`).
  `OpenStageCmd` is retired — use the tile path.

## 7. Battle start + recording — SHIPPED (different design)

Battle reading is IMPLEMENTED via polling, not hooks: the BattleHUD
context's `SelectSkill` delegate target reaches the processor (SSOT
`battle.record.processorPath` / `battle.statePath`); `battle_state` walks
`State.{FirstTeam,SecondTeam}` by field NAME (never offsets). Per hero:
`Health` (current), `DamageTaken`, `<DestroyedHealth>`, `<Stamina>` (TM),
`<Stats>`/`BaseStats` blocks, `Skills` + `_heroSkills` (exact kit),
`_heroState` (flags + `AppliedEffects` with `TurnLeft`/`Counter`). Exact
casts come from `_record.Commands`. Manual casting is the player's two taps:
`TrySelectSkill(SkillData)` on the HUD, then `TrySelectTarget(heroId)` on
`ClientBattleMode` (SSOT `battle.hud.methods._castComment`). Details: `docs/reference/data/battle-engine.md` +
`battle-hud-context.md`. Finish dialogs: `/overlay-close-all`.
Still-unread engine surfaces (Dictionaries): `StatImpactByEffects`,
`AppliedEffectsByKindId`, `Challenges`, `_skillsQueue` — BACKLOG A1.

## 8. Presets (15 saved teams)

- Read: `UserWrapper.Heroes.HeroData.HeroesAiPresets` — per preset `{Id,
  Name, IsEmpty, Type, SkillPrioritiesSetups[]}`; per slot `{HeroId,
  StarterSkillId, PriorityBySkillId, Sequences[] (per-round StarterSkillIds
  + PriorityBySkillId)}`. (IL2CPP `Nullable.Value` marshals garbage — read
  native pointer.)
- Commands (`Client.Model.Gameplay.Heroes.Commands`): `SaveAiPresetCmd`
  (modify the ORIGINAL preset object in the live list, then save — a fresh
  object doesn't persist), `RemoveAiPresetCmd`. `ApplyPreset` checks the
  preset box to populate battle slots. Endpoints `/save-preset`,
  `/update-preset` (starters CSV 1-indexed per round, `0`=unchanged),
  `/apply-preset`, `/set-preset-team`.

## 9. Artifacts (equip / swap / sell / upgrade)

`Client.Model.Gameplay.Artifacts.Commands.*`:
- **Equip** (SSOT `equip`; the flow is `/equip`, `ArtifactEquipper.cs`).
  **Plain int constructors**, confirmed by `/probe-type` (which
  now reports ctor signatures — added after guessing this wrong cost a
  cycle): `ActivateArtifactCmd(heroId, artifactId)` ·
  `SwapArtifactCmd(heroId, ownerId, fromId, toId)` ·
  `DeactivateArtifactCmd(heroId, artifactId)`. **Trap:** each also exposes
  `Validate(UserReadGuard, dto)` / `PreEdit(UserEditGuard, dto)` over a
  `*RequestDto` and holds `_hero`/`_artifact` object fields — that is the
  internal server-request path, NOT the construction interface. Building
  `cmd(dto)` from it fails with "ctor not found". Only **sell** is genuinely
  DTO-constructed.
  Verb per slot: already worn → nothing; vault→empty slot = activate;
  vault→occupied = swap (net vault delta 0); on another champion into an
  occupied slot = ONE swap (it carries `ownerId`); into an empty slot =
  deactivate there, then activate.
  **Vault capacity bounds the ORDER** (2200 gear + 2200 accessories,
  equipped excluded): move ONE piece at a time and never batch the
  deactivations — a steal into an occupied slot transiently needs 2 free
  slots. `BulkActivateArtifactCmd(BulkActivateRequestDto{HeroId,
  ActivateOrSwapDtos, ActivatedPresetIds, IsAutoEquip})` exists and applies
  a whole loadout in one call, but is deliberately unused for that reason.
  The older "vault equip unreliable — prefer swap" caution is why every
  step is re-read against the live equip map before the next one runs.
  **Confirmation is asynchronous**: the command reaches the server and the
  local model updates frames later, so a step is confirmed by POLLING the
  equip map, sleeping off the main thread between reads (`/equip` is
  deliberately not wrapped in `OnMainThread` — a loop there blocks the very
  Update that applies the change). A single immediate read-back reports a
  false failure on a command that succeeded. Proven live:
  6-piece build applied in 1.1 s, every slot verified.
- **Accessory slots need star RANK and ascension, both** (SSOT
  `artifacts.slotUnlockRank` / `slotUnlockAscension`): Ring rank 4 · Amulet
  rank 5 + ascension 5 · Banner rank 6 + ascension 6. Plus the per-piece
  faction lock (`RequiredFraction`). The optimizer drops candidates for
  locked slots and the equipper refuses them, so a build can never name gear
  the champion cannot wear. Vocabulary (rank vs level vs ascension vs
  awakening vs empowerment) is in `data/meta-model.md`.
- **Sell:** `SellArtifactsWithEquippedCmd` (plain `SellArtifactsCmd` is
  deprecated → 404). Arg `ArtifactsToSellDto{ ArtifactsFromStorage:
  Il2CppSystem.List<int> ids, ArtifactsOnHeroes: empty dict (non-null) }`.
  Skips equipped/locked ids. That command sells OUTRIGHT, no in-game
  confirmation — the staging route is the gear panel's **sell mode**
  (`sellScreen` in the SSOT; probed live, one ring sold through
  it): the app ticks pieces the way a click does
  (`OnInventoryItemClicked`, a toggle), the player presses the game's Sell
  and answers its "Are you sure" box. Per tab, and a tab switch drops the
  ticks; the SSOT comment lists the rest.
- Upgrade: `InstantUpgradeArtifactCmd(dto)` with `UpgradeLevelLimit` — one
  call walks a piece to a target (`/upgrade`; SSOT `upgrade`). SPENDS SILVER.

## 10. Hero progression

`Client.Model.Gameplay.Heroes.Commands.*` (mind the deprecated variants):
- **Rank up:** `MultiRankUpHeroesCmd` (NOT `RankUpHeroCmd` — that's a
  client-side validator that never reaches the server). Arg
  `MultiRankUpHeroRequestDto{ RankUpItems:[{HeroId, MaterialHeroIds[],
  BmiTypeIds[]}], DeactivateMaterialsHeroArtifacts, VaultFilterUsed }`.
  Driven live (SSOT `leveling.rankUp`, how the list is built).
- **Skill up:** `LevelUpSkillCmd` arg `{HeroId, HeroFormId=0,
  HeroInventoryIds[] (dup fodder), BmiCountByTypeIds (tomes)}`.
- **Level up:** `LevelUpHeroCmd(heroId, int[] materials)`, at most six
  champions, driven live (SSOT `leveling.feed`). Brews: `MultiLevelUpHeroCmd(Dictionary<int,
  Dictionary<BlackMarketItemId,int>>)`, roster id → brew → count, driven
  live (SSOT `leveling.brewUp`).
- **Masteries:** `OpenHeroMasteryCmd{MasteryId, HeroId}` per click (set
  field AND property); `ResetHeroMasteriesCmd`. Id format `500XYZ`
  (Warmaster=500161, Lore of Steel=500343).
- **Blessing:** `SetBlessingCmd(heroId, BlessingTypeId)` (int enum).
- **Summon:** `SummonHeroesCmd(ShardTypeId, count)`.

## 11. Daily claims (command FQNs)

- Gem mine: `Village.Commands.CollectGemsFromMineCmd` (0-arg).
- Clan check-in: `Alliance.Commands.AllianceCheckInCmd` (0-arg).
- Quests: `Quests.Commands.ClaimQuestRewardCmd` (regular) /
  `ClaimPeriodicQuestRewardCmd` (daily/weekly/monthly — **must branch;
  regular cmd is silently ignored for periodic**).
- Inbox: `MarkInboxItemsReadCmd(int[])` then per-item
  `Inbox.Commands.CollectRewardItemCmd(itemId)` (or
  `CollectMultipleItemsCmd(List<int>)`).
- Session/playtime chests: `SessionChests.Commands.
  TakeAllSessionChestRewardsCmd` (3-arg, last-claim minutes).
- 14-day: `DailyRewards.Commands.DailyProgram14Days.
  CollectAllAvailableRewards14DaysProgramsCmd(programId)`.
- Loyalty: `DailyRewards.Commands.CollectLoyaltyProgramRewardCmd` (0-arg).
- Free shop offers: `Bank.Payments.Commands.PurchaseStaticOfferCmd` (ctor
  quirky — construct via field-walk); give-offers `PurchaseGiveOfferCmd
  {Id}`.
- Magic shop: `MagicShop.Commands.BuyMagicShopItemCmd(id)` (direct dispatch
  can fail → buy-via-UI / buy-cheapest fallbacks).
- Resource ids: 1=Energy 2=Silver 3=ArenaToken 4=Gem 6=Arena3x3
  7=LiveArena 300=CBKey 400=AutoTicket.

## 12. Static-data export

- Generic walker: `AppModel.StaticData` via dot-path; segments are property
  names, `Item[key]` typed indexer, `[n]` list index; depth-limited with
  cycle detection.
- Roots: `HeroData.HeroTypes` (8100 rows; `Forms[0].Element`),
  `SkillData.SkillTypeById`, `EffectsData`, `ArtifactData` (+ `ForgeData.
  ForgeArtifactRecipes`), `MasteryData`, `DoubleAscendData` (blessings),
  `StageData`, `AllianceData` (CB bosses + Modifiers), `GameplayData`
  (CrushingHitCoef/GlancingHitCoef/ElementDisadvantageCoef).
- **Element enum (game-truth): 1=Magic 2=Force 3=Spirit 4=Void.**

---

### Cross-cutting gotchas

- Listener host must be `localhost` (not `127.0.0.1`).
- `RegionTypeId` / `AllianceBossTypeId` are **enum values, not indices**.
- Deprecated command variants (`RankUpHeroCmd`, `SellArtifactsCmd`,
  `OpenStageCmd`) return ok/404 but never reach the server — use
  `Multi*` / `*WithEquipped` / tile variants.
- IL2CPP `Nullable<T>.Value` marshals to garbage — read the native pointer
  or `_value` byte.
- CB: disable quick-battle before StartBattle to record it.
- Direct field offsets move per patch — re-confirm; FQNs are stable.
