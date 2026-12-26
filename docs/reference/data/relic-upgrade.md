# Relics — levelling, ranking up, gems, selling

Captured live on game 11.95.0. Every write below was sent on cheap
Standard Rares (Mask of Rage) and read back afterwards. The constants the code
uses live in `shared/game-surface.json` (`relics`); this file keeps the
evidence and the behaviour behind them.

## Owned relics and gems

- `Relics.RelicsData` (session root) holds `Relics` (List<Relic>), `Stones`
  (List<RelicStone>) and `RelicDataByHeroId` (hero id → `RelicIds`).
- A `Relic` is `Id, TypeId, Rank (RelicRank name "RankN"), Level,
  IsActivated (Nullable<bool>), Sockets (List<RelicStoneSocket {ShapeKindId,
  StoneId: Nullable<int>}>), StoneIds`.
- **Equipped ⇔ `IsActivated == true`.** Every hero entry in
  `RelicDataByHeroId` holds exactly one relic, and the number of entries equals
  the number of relics flagged true. `false` marks a relic that was equipped
  once and taken off; `null` one that never was.
- A `RelicStone` is `Id, TypeId, IsActivated`; its kind (`Type`) carries
  `Rarity, Shape, SuperGroup (Default | LiveArena), Name, Description,
  SkillIds`. 120 kinds. A gem in a relic reads `IsActivated == true`.
- Reading every relic's five fields plus each socket's stone id through
  `/probe-many` in batches takes ~0.4 s for ~450 relics.

## Storage

- `StaticRelicData.MaxStorageRelicsCount` (300) and `MaxStorageStonesCount`
  (400) count what is NOT equipped: relics with `IsActivated != true`, loose
  gems. The game's own `RelicExtensions.RelicsInStorageCount` and
  `GetFreeInventorySlotsCount` agree with that reading. The in-game storage
  header shows the same pair ("296/300", "328/400").

## Levelling

- `RelicLevelUpCmd(RelicUpgradeLevelRequestDto {RelicId, LevelsCount})`.
  `LevelsCount` levels go in ONE dispatch; levelling never fails.
- Price: `StaticRelicData.RelicLevelUpgradePrices`, Dictionary<int, Resources>
  keyed by the level being REACHED, Starstones (`Meteor`) only, the same
  ladder for every relic: 10, 13, 16, 20, 24, 31, 38, 48, 60, 75, 93, 116,
  146, 182, 227, 284, 355, 444 for levels 1..18 (0 → 18 = 2,182). Measured:
  0→1 cost 10, 1→3 cost 29, 3→6 cost 75 — the ladder to the point.
- Asking past the rank's top level is refused in the client:
  `ClientLogicException "Relics_CanNotUpgradeRelicLevel"`.

## Ranking up

- `RankUpRelicCmd(RelicUpgradeRankRequestDto {RelicId, MaterialRelicIds
  (List<int>), CarbonCount})`. The list is built through the bridge's `new:`
  spec with the assembly-qualified `List<System.Int32>`.
- A rank-N relic needs **N items of rank N**: relics of that exact rank, or
  Basalt of that rank (`Carbon_RankN`, a black-market item:
  `StaticRelicData.RelicRankUpgradeBmiByRank`), mixed freely. Rank 1 took one
  relic; rank 2 refused one Basalt
  (`Relics_InsufficientAmountOfRelicRankUpMaterialsPassed`) and took one relic
  plus one Basalt. Basalt only also works (rank 1, one `Carbon_Rank1`).
- A rank-up costs no Starstones, adds no gem slot, and **keeps the level**
  (3 stayed 3, 6 stayed 6; the account also holds rank-5 relics at level 12,
  which can only come from a rank-4 relic ranked up at its top level).
- The game's own checks (`RelicExtensions.Assert*`, client side): the relic is
  at its rank's top level and below rank 6; food relics exist, are NOT
  equipped, have exactly the target's rank, and appear once.
  `IsValidRankUpMaterial(Relic, BlackMarketItemId)` holds Basalt to the same
  rank. No check limits the food's level.
- Basalt counts: `BlackMarket.BlackMarketData.Items` (Dictionary keyed by
  `BlackMarketItemId`) → `BmiBox.Count`.
- **A food relic's gems are destroyed** when the command is sent directly.
  The game's own screen asks first (`SacrificeRelicWithStonesGuard`: take the
  gems off at `RelicStonesDeactivationPrices` — 40/80/160/320 Starstones by
  gem rarity, needs free gem storage — or sacrifice with them).

## Refusals

A request the game refuses is stopped in the client: nothing is spent and
nothing reaches the server, but the game raises its blocking ERROR box
("GameCmd [ ClientLogicException … ]", Continue / Support), and the bridge's
`/command` still answers `dispatched`. So a caller checks every request
against the rules above BEFORE sending it, and reads the account back after.

## Gems

- `ActivateRelicStoneCmd(relicId, stoneId, socketIndex)` puts a loose gem in
  a slot of its shape; free.
- Gems sell for 20/40/80/160 Starstones (`RelicStonesSellingPrices`), relics
  for 40/80/160/320 (`RelicSellingPrices`); unequipping a relic costs
  80/160/320/640 (`RelicDeactivationPrices`), all by rarity.
- Gem art is per kind, in the `RelicStones` bundle, which loads with the
  storage screen; the `Relics` bundle holds only the generic shape sprites
  (`UI/Relics/StoneIcons/StonesWhite/1..5`) and frames.

## The sell screen (tick in the game, the player sells)

The relic storage is part of the champion screen (`[OV] HeroesInfoOverlay`).
Verified live, nothing sold:

1. `_relics.ChangeStorageState(true, <tab>)` opens the storage
   (`RelicsStorageTab`: Relics 0, Stones 1); while it is open,
   `_relics/_storageContext/_tabsContext.SwitchTab(<tab>)` switches.
2. Sell mode: `_storageContext/_displayMode.EnterSellMode(true)`, then
   `_storageContext.UpdateSellMode()` — the first only lights the button.
3. Tick by id, on screen or not: `<tab>/SelectionHolder.TrySelectItem(id,
   ForSell = 2, true)` (`<tab>` = `_storageContext/_relicsTab` or
   `/_stonesTab`), then `<tab>.OnItemSelectionChanged(id, ForSell = 2)` (or
   `None = 0` after an untick) so the TILE shows its tick — the holder call
   alone changes the selection and the panel but leaves every tile blank, and
   its third argument does not notify reliably either — then
   `<tab>.InvokeSellSelectionChange()` so the sell panel follows. A tile is
   `<tab>/_foldingGroups/Groups/_list/#g/_relics/_list/#i`; its
   `_selectedForSell` is what the tick mark binds to. The same call again unticks; it returns true when it ticked.
   `BatchSelect(ids, state, bool)` exists for many.
   A gemstone in a relic is listed (the storage filter shows it, with the
   wearer) and the holder takes its tick, but the sell panel's price throws
   `ClientLogicException: Relic stone is already activated`
   (`GetStonesSellingPrice`): the game sells only loose gemstones.
   The holder is a generic `MultiSelectionHolderWithState<Int32,
   RelicStorageSelectionType>`; the bridge can call it since it closes
   generic types on wrap.
4. What is ticked: `_storageContext/_sell/_selectedItems`, a `List<Int32>`:
   its `_size` counts the live ids, its `_items` array (read the array's dump,
   never `#N`) holds them first and keeps STALE ids past `_size` after an
   untick; the panel shows the
   price ("TOTAL 40 · Relics selected: 1").
5. `_storageContext/_sell.Cancel()` leaves sell mode.

Dead ends: `RelicStorageTabContext.ChangeSelection` and the group's
`OnRelicClicked(item)` return ok and tick nothing; `OnItemSelectionChanged`
ticks nothing either — it only repaints the tile (step 3).
