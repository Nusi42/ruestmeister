# Leveling, farming and event goals — live capture

Game build 11.95, read live through the injected bridge, READ
ONLY (`/inspect`, `/appmodel-inspect`, `/probe-many`, `/probe-type`,
`/static-list`, `/localize-debug`, and two pure localization helpers through
`/call-static`). Nothing here was written to the account. Paths are
session-rooted (`/inspect`, root `UserWrapper`) unless marked **app**
(`/appmodel-inspect`, root `AppModel`). `#N` is a list index, `#<key>` a
dictionary key for `/probe`; `/inspect` also walks a dictionary entry by
its key's text (`HeroById.<id>`, `Items.HeroRankUpItemGrade3`).

Feeds `docs/farm-spec.md` ("Reads, points and places"). The keys the app reads are in
`shared/game-surface.json`, block `leveling` (its `_levelingComment` and
`_eventsComment`); "What the app reads" at the end says how.

---

## 1. Events and tournaments

### Where they live

Three session wrappers share ONE data set:

| path | what |
|---|---|
| `GlobalEvents` (`Client.Model.Gameplay.GlobalEvents.GlobalEventsWrapper`) | the owner. `HasSoloEvents`, `HasTournaments`, `HasCvc`, `HasWithoutCompletionEvents` (bool) |
| `GlobalEvents.EventsData.Events` | `List<SharedModel.Meta.GlobalEvents.Entities.GlobalEvent>` — every event the client knows: running, teaser and rewarding ones, solo events and tournaments alike |
| `GlobalEvents.EventsData.{SoloEvents,Tournaments,CvcTournaments,WithoutCompletionEvents}` | the same events split by kind (`ICollection`; the walker does not index them — use `Events`) |
| `GlobalEvents.DataJson` (also `Tournaments.DataJson`) | the server's raw JSON of the same events, single-letter keys. The ONLY place the dates are readable (below) |
| `Tournaments` / `SoloEvents` | per-kind wrappers; their `QuestData` is the player's progress (below) |
| `Tournaments.PositionByStateId` | `Dictionary<int questStateId, int position>` — the player's leaderboard place per tournament |

`/inspect` of `GlobalEvents.EventsData.Events` lists each event's scalars as
`items` (`Id`, `StateId`, `IsFull`, `InterfaceSettingsJson`, …) in one call.

### One event (`GlobalEvent`)

| member | type | meaning |
|---|---|---|
| `Id` | Int32 | the event id; joins to the quest by `Quest.PrototypeId` (below) |
| `StateId` | Nullable enum | `Teaser` (announced, not running), `Running`, `Rewarding` (over, prizes still claimable) |
| `IsFull` | bool | when false, rules and milestones are NOT sent yet (a teaser's `Brackets[*].ProgressionReward` is null). A teaser can also arrive full, rules and milestones included |
| `Finished` | bool | |
| `DateCondition` | `GlobalRatingDateCondition` | `TeaserStart`, `Start`, `End`, `TakePrizeDeadline` — **all read null** on every event. Not a marshalling trap (other Nullables on these objects read fine); the client keeps the dates only in `DataJson` |
| `InterfaceSettings` | `GlobalEventInterfaceSettingsDto` | `TitleId`, `DescriptionId`, `PreviewImageId`, … — numeric text ids, localized by the game helper below |
| `QuestData.Quest` | `SharedModel.Meta.Quests.Data.Quest` | the definition: kind, rules, milestones |

**Title and description.** `Quest.Name.DefaultValue` is the publisher's
internal admin name (with dates and reward notes), NOT player text, and its
`Key` is null. The player's title comes from a static helper, a pure read:

```
/call-static?type=Client.ViewModel.Contextes.Extensions.GlobalEventInterfaceSettingsDtoExtensions
            &method=LocalizeTitle&args=p:GlobalEvents.EventsData.Events.#<i>.InterfaceSettings;s:
  -> {"ok":true,"returned":"Champion Training Tournament"}
…&method=EventDescription&args=p:GlobalEvents.EventsData.Events.#<i>.InterfaceSettings
  -> "Earn Points by ascending Champions, levelling them up, upgrading their Ranks, and using Skill Tomes!"
```

(Also on that type, unprobed: `LocalizeCta`, `LocalizePointsName`,
`EventLabel`, `LocalizeLore`, image URL helpers.)

**Dates.** From `DataJson`: `{"d": <server ms now>, "e": [ {"x": <event id>,
"d": {"t": teaser start, "s": start, "e": end, "p": prize deadline}, …} ] }`,
all Unix milliseconds (UTC). `t` is absent when the event has no teaser.
`QuestState.TimeDeadline` on the player's state is a `Nullable<DateTime>`
and reads as garbage (`Ticks` of year 1) — the Nullable trap; do not use it.

### What kind of event it is

| member (on `Quest` / `Quest.GlobalEventInfo`) | values seen |
|---|---|
| `Quest.CategoryId` (`QuestCategoryId`) | `CommonTournament`, `GlobalEventSolo`, `Cvc`, `GlobalEventWithoutCompletion` |
| `GlobalEventInfo.TournamentKindId` (tournaments) | `Hero` (= "Champion Training Tournament"), `HeroAcquire`, `Dragon`, `AscendMaterialsTournament`, `ArenaPoints`, `SpiderTurnAttack` |
| `GlobalEventInfo.GlobalEventSoloTypeId` (solo events) | `PointBased`, `Universal`, `ThreeLine`, `LimitedHeroSummon`, `LimitedSoulSummon` |
| `GlobalEventInfo.Rules` keys (`GlobalEventAction`) | the honest "what earns points": `Hero_LevelUp`, `Hero_RankUp`, `Hero_Ascend`, `Hero_SkillLevelUp`, `Hero_Summon`, `Hero_Fuse`, `Hero_Receive`, `Hero_Assemble`, `Battle_DungeonReward`, `Battle_DungeonTurn`, `Battle_Arena`, `Artifact_Upgrade`, `Artifact_Collect`, `Shards_Open`, `BlackMarketItemReceive` |

A leveling run should pick events by their **rule keys**, not by
`TournamentKindId`: a solo `PointBased` event can carry `Hero_LevelUp` too.

Cvc (`CategoryId Cvc`) and without-completion events have no `GlobalEventInfo`
(reading it fails "null or missing").

### Point rules (`GlobalEventInfo.Rules`)

`Dictionary<GlobalEventAction, List<GlobalEventRule>>`. A rule
(`GlobalEventRule`) has `Points` (Int32) and ONE non-null condition object
named after its subject: `Hero`, `Artifact`, `Shard`, `Resource`, `Arena`,
`Arena3X3`, `Story`, `Dungeon`, `Battle`, `AllianceBoss`, `BlackMarketItem`,
`HeroSoul`, `SoulStone`, `Relic`; dungeon turn events add
`TurnAttackParameters`.

`GlobalEventHeroRule`: `Grade` (HeroGrade), `Rarity`, `AscendLevel`,
`Elements`, `Level`, `ActivityKind` — null = any.

The Champion Training Tournament captured (Rules by action, `Hero.<cond>` →
points):

| action | rule shape | points |
|---|---|---|
| `Hero_LevelUp` | `Grade` = the champion's rank at the level-up | ★1 1 · ★2 1 · ★3 2 · ★4 3 · ★5 6 · ★6 8 |
| `Hero_RankUp` | `Grade` = the rank REACHED (★1 is listed at 0, which only makes sense as "reached") | ★2 5 · ★3 15 · ★4 50 · ★5 100 · ★6 300 |
| `Hero_Ascend` | `Rarity` × `AscendLevel` | 30 rules, 1 (Uncommon, ascension 1) … 35 (Legendary, ascension 6) |
| `Hero_SkillLevelUp` | `BlackMarketItem` = the tome used | 25 / 75 / 200 / 500 for items 5001..5004 |

These numbers are this event's, not a constant: every tournament instance
ships its own table, so read them per event.

Per level, not per battle: one battle that lifts a ★1 three levels scores
three times. A ★1 food leveled 1 → 10 is 9 level-ups (9 points here), and
ranking it to ★2 adds the rank-up points.

### What a rule pays for (read, 11.95, read only)

A rule may set SEVERAL condition objects at once; all must hold. Read off
running and rewarding events through `/inspect` and the types through
`/probe-type`:

| action (`GlobalEventAction`) | condition objects seen | what scores |
|---|---|---|
| `Hero_LevelUp`, `Hero_RankUp` | `Hero` | per level-up / per rank-up of a champion matching it |
| `Hero_Ascend` | `Hero` (`Rarity` × `AscendLevel`) | per ascension |
| `Hero_SkillLevelUp` | `BlackMarketItem` (`BlackMarketItemId`, the tome) | per tome used |
| `Battle_DungeonReward` | `Artifact` (`Rank` or `Rarity`) + `Dungeon` (`RegionTypeId`) — a Dragon tournament; or `Resource` (`TypeId`, an orb) alone — an ascension-materials tournament | per DROP: the piece's rank and its rarity are separate rules, so one piece meets two. Luck per battle: the Farm counts its average from the stage's drop table (`gearDrops` in `stage-potions.json`), the rank and rarity shares taken as drawn apart |
| `Battle_DungeonTurn` | `Dungeon` (`RegionTypeId`, `Difficulty`, `MinNumber`..`MaxNumber` or `Number`) + `TurnAttackParameters` (`X`, `Y`, `S`, `MinPoints`, `MaxPoints`) | `Points` reads 0; the turns taken pay between `MinPoints` and `MaxPoints` by a formula not worked out. Stage ranges are disjoint per difficulty |
| `Battle_Arena` | `Arena` (`LeagueId`) | per battle, by league |
| `Artifact_Upgrade` | `Artifact` (`Rank`, `Level`) | per upgrade level reached (most levels pay 0, every 4th pays) |
| `Artifact_Collect`, `Shards_Open` | `Artifact` (`Rank`, `Rarity`) / `Shard` (`TypeId`) | per piece / per shard |
| `BlackMarketItemReceive` | `BlackMarketItem` | per item received |

Not seen running: `Battle_Dungeon` (a Dungeon Divers-style event; its
condition would be `Dungeon`, so its points are taken as per battle at the
matching stage — read from the action and its fixed points, not watched),
`Battle_Story` (`GlobalEventStoryRule`: `RegionTypeId`, `DifficultyId`,
`IsBoss`, the last two not Nullable), `Battle_Arena3X3` (`LeagueId`),
`AllianceBoss` (`RewardTypeId`), `HeroSoul`, `SoulStone`, `Relic`, and
`GlobalEventBattleRule` (`DifficultyId`, `RegionTypeIds`, `AreaTypeId`,
`StageMin`, `StageMax`) — no action was seen carrying it. The full action
enum: `Hero_LevelUp`=1 … `Hero_Assemble`=8, `Artifact_Collect`=21,
`Artifact_Upgrade`=22, `Shards_Open`=31, `ResourceReceive_ArenaMedals`=41,
`Battle_Story`=50, `Battle_Dungeon`=51, `Battle_Arena`=52,
`Battle_DungeonReward`=53, `Battle_Arena3X3`=54, `Battle_DungeonTurn`=55,
`BlackMarketItemReceive`=61, `DoubleAscend_HeroSoulReceive`=71,
`DoubleAscend_SoulStoneOpen`=72, `CompleteCooperationEventMinionQuest`=73.

Condition fields:

- `GlobalEventHeroRule`: `Grade`, `Rarity`, `Elements` (a list), `AscendLevel`,
  `Level`, `ActivityKind`. `Level` and `ActivityKind` were never seen set; what
  they mean is not known.
- `GlobalEventDungeonRule`: `RegionTypeId` (the game's region name, the
  stage corpus key: `DragonsLair`, `SpiderCave`, `FireGolemCave`),
  `Difficulty`, `Number` or `MinNumber`/`MaxNumber` (the stage's 1-based
  number). A rule with no `Difficulty` holds on every ladder.
- **A dungeon's first ladder is `None` in the stage data and `Normal` in the
  rules.** `StaticData.StageData.StagesById.<id>.Difficulty` reads `None`
  for every stage of a dungeon's 25-stage ladder and `Hard` for the 10-stage
  one (`DifficultyId`: Normal 1, Hard 2, Brutal 3, Insane 4, None 9), while
  a turn-attack table names exactly Normal 1..25 and Hard 1..10. So a rule's
  `Normal` means the `None` ladder.
- `GlobalEventArtifactRule`: `ActivityKind`, `Kind`, `SetKind`, `Rank`,
  `Ranks`, `Rarity`, `Rarities`, `Level`, `AscendLevels`.
- Each condition object is a reference member of the rule (`Hero`,
  `Artifact`, `Shard`, `Resource`, `Arena`, `Arena3X3`, `Story`, `Dungeon`,
  `Battle`, `AllianceBoss`, `BlackMarketItem`, `HeroSoul`, `SoulStone`,
  `Relic`, `TurnAttackParameters`), null when unset; inside one, an unset
  Nullable field means "any".

`GlobalEventInfo.MaxPointsPerDay` — 0 = no daily cap.

### Milestones (`GlobalEventInfo.Brackets`)

`List<BracketDto>`, one per account-level band: `MinLevel`, `MaxLevel` (both
`Nullable<int>`: a plain integer read misses them and finds no band),
`Size` (leaderboard bracket size), `ProgressionReward`, `PositionRewards`,
`TopRewards`. The player's band is the one whose `MinLevel..MaxLevel`
holds `Account.Level` (inferred; `GlobalEventInfo.SuggestedBracketIndex`
read null). Bands differ: the captured tournament's top band starts its
milestones at 1000 points where the lowest starts at 250.

**A solo event has no bands.** A `PointBased` solo event's `Brackets` is an
empty list and its milestones are `GlobalEventInfo.Reward.ProgressionReward`
(the same element type, one ladder for every account level). A `ThreeLine`
solo event has no `Brackets` at all and no `ProgressionReward` (its rewards
are `Reward.ThreeLineRewards`); the limited-summon events seen (rules on
`BlackMarketItemReceive` only) had no milestones either.

`ProgressionReward` = the milestones, `List<GlobalEventRewardItem>` in
ascending order: `Id` (1..n), `Points` (the threshold), `Taken` (reads false
on the definition), `Prize` (`UserPrize`). A prize names its contents
through `Has*` flags (`HasBmis`, `HasResources`, …) and the matching member,
e.g. `Prize.BlackMarketItems` = `Dictionary<BlackMarketItemId, int>`, and
`Prize.Resources`, a `Resources` whose `RawValues` dictionary holds resource
id → amount (both dictionaries' keys read as the enum's numbers). In
`DataJson` the same prize is `r.v` (resource id → amount) and `b` (item id →
count).

### The player's progress — readable without opening a screen

`Tournaments.QuestData.OpenedStates` (= `SoloEvents.QuestData.OpenedStates`
= `Quests.QuestData.OpenedStates`: the same list the daily-quest code reads,
SSOT `paths.questStates`, which the app reads them from) holds one
`QuestState` per running event:

| member | meaning |
|---|---|
| `PrototypeId` | equals the event's `Quest.PrototypeId` — the join. Observed shapes: tournament `3360000 + event id`, solo `360000 + event id`, Cvc `6360000 + event id`, without-completion `9410000 + event id`; join on equality, do not compute |
| `QuestId` | the state id; key of `Tournaments.PositionByStateId` |
| `GlobalEventTotalPoints` | **points so far** (Int32). On solo events `TotalPoints` (Nullable) also exists and can differ (it counted the solo event's own currency) |
| `StateId` | `InProgress` while running |
| `GlobalEventTakenRewardIds` | solo events: milestone ids already claimed; null on tournaments |

**Next milestone** = the first `ProgressionReward[k].Points` greater than
`GlobalEventTotalPoints` in the player's band. **Ends** = `DataJson` `e[].d.e`.
Both are pure reads; nothing needs the event screen open.

Not verified: whether a tournament milestone is paid on reaching it or
claimed by hand.

`GlobalEventTotalPoints` already holds a battle's points when the battle's
result is up. A Super Raid pays the points of two battles.

---

## 2. Champion XP

Session hero `Heroes.HeroData.HeroById.<id>` (`SharedModel.Meta.Heroes.Hero`):

| member | type | meaning |
|---|---|---|
| `Level` | Int32 | 1..rank×10 |
| `Grade` | HeroGrade enum | `Stars1`..`Stars6` (the rank) |
| `Experience` | Int32 | XP gathered INSIDE the current level; 0 at a level's start and at max level |
| `FullExperience` | Int32 | lifetime XP since the champion was obtained — NOT reset on rank-up. A champion ranked up from ★4 max sits at ★5 level 1 with exactly the ★4 level total (449,082); a ★6 level 60 that started at ★6 holds exactly the ★6 total (2,010,669) |

Checked over a whole roster: every champion's `Experience` is
below the table's step for her rank and level, and 0 at her rank's max
level. The app reads it as the roster row's `xp`.

XP still needed to the rank's max level = Σ table(rank, L) for L from
`Level` to rank×10 − 1, minus `Experience`.

**XP table** — **app** `StaticData.HeroData.HeroExperienceByKey`,
`Dictionary<int,int>`, key = `rank × 1000 + level`, value = XP from that
level to the next. 204 entries (ranks 1..6, levels 1..rank×10−1). Totals per
rank (level 1 → max):

| rank | max level | XP to max |
|---|---|---|
| ★1 | 10 | 22,761 |
| ★2 | 20 | 81,326 |
| ★3 | 30 | 200,681 |
| ★4 | 40 | 449,082 |
| ★5 | 50 | 963,806 |
| ★6 | 60 | 2,010,669 |

**XP a champion gives as Tavern food** — **app**
`StaticData.HeroData.SacrificeExperienceByKey`, same key shape (210 entries,
includes each rank's max level). The food's OWN rank and level pick the
value; nothing else counts:

| food rank | L1 | L10 | L20 | L30 | L40 | L50 | L60 |
|---|---|---|---|---|---|---|---|
| ★1 | 1,600 | 2,096 | | | | | |
| ★2 | 3,520 | 4,611 | | | | | |
| ★3 | 6,400 | 8,384 | | 15,276 | | | |
| ★4 | 13,440 | 17,606 | | 32,080 | 43,302 | | |
| ★5 | 32,000 | 41,920 | | 76,380 | 103,100 | 139,180 | |
| ★6 | 88,000 | 115,280 | | 210,045 | 283,525 | 382,745 | 516,615 |

Each level is ≈ ×1.0305 the one before. Checked against two Tavern screens
(11.95), a ★6 target and six food each: every food's shown XP
is the table value for its rank and level, and the screen's "Total" is the
plain sum. Rarity and affinity add nothing (food of four rarities and several
affinities, all on the table; a third screen fed food of the target's own
affinity, also exactly on the table). The target's new level is the XP
table walked from her own level: a ★2 level 1 fed 7,154 XP shows level 5
with 1,744 of 1,831, which is 7,154 minus the steps for levels 1 to 4.
XP past the target's max level is lost: the Tavern still takes the food
and still shows the full "Total" (a ★1 level 9 fed two ★2 level 1, 7,040
XP), and the target stops at her rank's max level. Waste = Total minus the
XP still needed to that level.

A LOCKED champion is refused as food (driven live, a locked ★1 fed
to another ★1): the client raises its error box with `Hero_Locked`, and neither
champion changes.

Feeding is `LevelUpHeroCmd` (SSOT `leveling.feed`). Driven live:
seven ★1 and a ★2 fed to a ★3 level 1 in two commands gave the tables' sum
to the point and took the silver of each food's rank; the server kept it.

**Rank-up** — **app** `StaticData.HeroData`:

| member | key → value |
|---|---|
| `RankHeroCountByGrade` | rank REACHED → materials needed: ★2 1 · ★3 2 · ★4 3 · ★5 4 · ★6 5 |
| `RankSilverByGrade` | rank REACHED → silver: ★2 1,500 · ★3 4,000 · ★4 9,600 · ★5 22,400 · ★6 35,200 |
| `LevelUpPriceByGrade` | FOOD rank → `Resources` (Silver: 900 / 1,500 / 2,400 / 3,900 / 6,300 / 6,800) — the Tavern's silver per food champion fed. Confirmed: three ★4 and three ★5 cost 30,600; four ★3 and two ★4 cost 17,400 |
| `MaxHeroGrade` | `Stars6` |
| `MaxRankUpSilverCost` | 1,000,000 |

Max level per rank is rank × 10 (the table's key range says so too).

---

## 3. Chickens are ITEMS, not champions

There is no chicken champion type and no hero flag: no `HeroType` member
marks one, and no localized champion name contains "chicken". The rank-up
food is a **black-market item**, `SharedModel.Meta.BlackMarket.BlackMarketItemId`:

| id | enum name | game name (`l10n:bmi/name?id=<id>#static`) | static data |
|---|---|---|---|
| 6501 | `HeroRankUpItemGrade2` | Rank 2 Chicken | `HeroRankUpData.Grade` = `Stars2` |
| 6502 | `HeroRankUpItemGrade3` | Rank 3 Chicken | `Stars3` |
| 6503 | `HeroRankUpItemGrade4` | Rank 4 Chicken | `Stars4` |
| 6504 | `HeroRankUpItemGrade5` | Rank 5 Chicken | `Stars5` |
| 6505 | `HeroRankUpItemMax` | Feast — "Instantly takes a Champion to Rank 6." | `HeroRankUpData` with no grade |

Held count: `BlackMarket.BlackMarketData.Items.<enum name>.Count`
(`BmiBox`; `Empty` true at 0). Static definition: **app**
`StaticData.BlackMarketData.ItemById.<enum name>` (`Name`, `Description`,
`HeroRankUpData`). The game's own rank-up filter lists them as a material
kind: `Heroes.HeroData.RankUpHeroFilterByRankId.<rank>.RankUpHeroPriorities`
keys `RankUpItem, Common, Uncommon, Rare, Epic, Legendary` (enum
`RankUpFilterHeroPriority`). Chickens take no roster slot.

`MultiRankUpHeroesCmd` takes chickens beside champions: each rank-up item
(`RankUpHeroRequestDto`) carries `MaterialHeroIds` AND `BmiTypeIds`, a
`BlackMarketItemId[]` (SSOT `leveling.rankUp`). Driven live: three ★3
chickens and no champion took a ★3 at level 30 to ★4, and the server kept
it. So does a mix: two ★4 chickens and two ★4 champions took a ★4 at level 40
to ★5. A champion that wears gear is refused as a material
(`Hero_HasArtifactsOn`, the error box, nothing used up), also with
`DeactivateMaterialsHeroArtifacts` true, so its gear comes off first.

---

## 4. Masteries and booked skills

- **Masteries:** `HeroById.<id>.MasteryData` (`HeroMasteryData`) is null
  until a mastery is learned; `MasteryData.Masteries` (`List<int>`) is the
  learned list; `ResetCount` counts resets. "Has masteries" =
  `MasteryData != null && Masteries.Count > 0` (after a reset the object
  can stay with an empty list).
- **Booked skills:** `HeroById.<id>.Skills` (`List<SharedModel.Meta.Skills.Skill>`,
  `{Id: slot, TypeId, Level}`); "booked" = any `Level > 1`. Already in the
  SSOT (`heroSkillsField`, `heroSkillLevelField`).
- Also on the hero: `Locked` (the in-game lock), `Marker` (tag), `EmpowerLevel`,
  `DoubleAscendData` (awakening), `InStorage` / `InBathhouse`. Ascension is
  in the TYPE id (`TypeId mod 10`; `HeroType.AscendLevel`).

## 4b. Fusion recipes (read, 11.95, read only)

`StaticData.FuseData` (app model, `StaticFuseData`): `HeroRecipes`
(`List<FuseHeroRecipe>`), `ResourceRecipes`, `BlackMarketItemRecipes`,
`HeroPartsInfoByHeroType`, `HeroSwapTiers`, and the private indexes
`_recipesByHeroId`, `_heroPartsNeededByHeroType`.

A `FuseHeroRecipe`: `ActualOutputHeroId` (a hero TYPE id; `InitialOutputHeroId`
before a swap), `OutputHeroGrade`, `UsageLimit` (Nullable: 1 = one fusion
only, unset = repeatable), `AvailableFrom` / `AvailableTo` (Nullable; unset
on every recipe read = always open), `Price`, `ParentRecipes`, and
`HeroMaterials` (`List<FuseHeroMaterial>`: `HeroTypeId`, `Grade`, `Level`).
A material is a champion of that type at that rank AND level, so it is
leveled and ranked before it is used up: ★3 at 30, ★4 at 40, ★5 at 50,
★6 at 60.

Fifteen recipes were read: three to ★6, three to ★5 (each `UsageLimit` 1),
and nine repeatable ones to ★3/★4 that take four champions each. These are
the champions a food rule must keep.

Event fusions are different: a running "Fuse …" event pays HERO PARTS (the
milestone reward's `d` map, hero type → parts count) and uses up no
champion, so it adds nothing to protect.

---

## 5. XP Boost

Active account effects: `UserEffect.Effects`
(`List<SharedModel.Meta.Effects.UserEffect>`), also
`UserEffect.EffectData.Effects`.

| member | type | meaning |
|---|---|---|
| `TypeId` | `UserEffectTypeId` | `BoostHeroesExperience` = XP Boost |
| `Source` | `UserEffectSource` | `BlackMarketItem` when from an item |
| `Power` | Double | percent added: 100 = +100 % (×2), 200 = +200 % (×3) |
| `Start` / `Finish` | DateTime (NOT Nullable) | readable as `Finish.Ticks` (.NET ticks, `Kind` Unspecified — treat as UTC). Active while `Finish` is after server now |

No effect of that type = no boost. Activating more boost items of the same
power appears to extend `Finish` (a `Finish` years ahead was seen); not
measured.

Boost items still held: `BlackMarket.BlackMarketData.Items.<name>.Count` for
`HeroXpBooster100P_1Day` (3001), `HeroXpBooster100P_3Days` (3002),
`HeroXpBooster200P_6Hours` (3003), `HeroXpBooster200P_3Days` (3004). Their
static `UserEffectInfo` gives `TypeId`, `Power`, `Stacked`.

### The forge pass XP boost (read, 11.95, read only)

A second XP boost comes from the forge pass, which is a battle pass:
`StaticData.BattlePassData` (app model) holds `BattlePasses`
(`Dictionary<int, BattlePass>`) and `LastPasses` (`List<BattlePass>`, the
latest pass of each kind). A `BattlePass` carries `Id`, `Season`
(`BattlePassSeasonTypeId`: `ForgePassSeason<N>`, `HeroPassSeason<N>`,
`NoviceChampionPass<N>`, `ApprenticePass<N>`), `CategoryId`, `IsActive`,
`Start`/`End`, `DurationDays` (28 for a forge pass) and `Levels`
(`List<BattlePassLevel>`: `Id`, `Points`, `FreeReward`, `GoldReward`,
`PlatinumReward`, each a `UserPrize`).

The boost is a `UserPrize.Effects` entry (a `UserEffect`) on the GOLD track:
`TypeId` `BoostHeroesExperienceByBattlePass`, `Source` `GoldBattlePass`,
`Power` 10, `Stacked` true, no `Duration`. A forge pass season seen paid it
at levels 1, 19, 29, 41 and 48 of its 50, so +10 % per step up to +50 %.
Each of those levels also pays `BoostSilverByBattlePass` +10 %. The free
track had no boost.

The pass effects land in `UserEffect.Effects` beside the item boost, one
entry per step reached (`Finish` the pass season's end). The app reads them
there (SSOT `leveling.passXpBoostEffect`, every active step summed) and ADDS
them to the XP Boost's power.

Measured (12.00): an item boost of +100 % and three pass steps (+30 %) on,
Spider's Den stage 20 (14,997 team XP over 5 places), nearly every battle a
Super Raid. Food from level 1 or 10 to rank 3's top, without brews, needed
14 to 16 battles: 13,100 to 14,100 XP per champion per battle. Added powers
give 2,999 × 2 × 2.3 = 13,797; multiplied ones 2,999 × 2 × 2 × 1.3 = 15,597,
more than any battle gave. So the powers add, the boost counts in a dungeon,
a Super Raid doubles the XP, and the even split over the stage's places
holds. Read from the level each run logged at a swap and a rank-up, and the
battles between (`gearBattle` lines).

---

## 6. Roster capacity

`Heroes.HeroData`:

| member | meaning |
|---|---|
| `InventorySlotsCount` / `InventoryHeroesCount` | collection slots owned / used — the limit a run that GAINS champions hits |
| `StorageSlotsCount` / `StorageHeroesCount` | vault |
| `BathhouseSlotsCount` / `BathhouseHeroesCount` | reserve vault |
| `HeroesCountByRarity` | Dictionary rarity → count |

Ceilings: **app** `StaticData.HeroData.MaxInventorySlotsCount` (500),
`MaxStorageSlotsCount` (400), `MaxBathhouseSlotsCount` (1,200).
`LevelUpSlotsLimit` = 6 (Tavern food slots per level-up).

---

## 7. Brews

`BlackMarket.BlackMarketData.Items.<name>.Count`:

| id | name | game name | XP (`HeroLevelUpData`) |
|---|---|---|---|
| 5501..5504 | `HeroLevelUpItemMagic/Force/Spirit/Void` | Magic/Force/Spirit/Void Brew | `Xp` 12,500, `XpOnCorrectElement` 18,750 (same affinity) |
| 5505 | `HeroLevelUpItemRandom` | | no `HeroLevelUpData` (a box that turns into a brew) |
| 5506 | `HeroLevelUpItemMax` | XP Barrel — "Instantly increases a Champion's Level to the highest possible Level for their Rank." | `Xp` 2,010,669 (the whole ★6 curve) |

Static: **app** `StaticData.BlackMarketData.ItemById.<name>.HeroLevelUpData`
(`Element`, `Xp`, `XpOnCorrectElement`, `Price`).

Brewing is `MultiLevelUpHeroCmd(Dictionary<int, Dictionary<BlackMarketItemId,int>>)`:
roster id → brew → count (SSOT `leveling.brewUp`, how it is built). Driven
live: one brew of her own affinity took a ★3 from level 29 to 30; the XP
past the rank's top level is lost, and the server kept it.

---

## 8. Campaign stage XP, energy, difficulty

**app** `StaticData.StageData.StagesById.<stageId>` (`SharedModel.Meta.Stages.Stage`;
the record itself is safe to inspect — `scripts/dump-areas.mjs` reads it;
never its `Formations.#N`):

| member | meaning |
|---|---|
| `RewardHeroXp` | champion XP of one win for the whole team; per champion = ÷ `UserHeroesCount` (12-3 Brutal: 17,304 → 4,326, the figure players quote) — the split holds on a dungeon battle (§5) |
| `UserHeroesCount` | team size (4 from mid-campaign; 2 on 1-1) |
| `StartCondition.StartPrice.Energy` | energy per battle (SSOT `price.startPrice`) |
| `Difficulty`, `Number` | `Brutal`, 3 |

Samples: 12-3 Brutal (1123003) 17,304 XP / 8 energy; 12-3 Nightmare (1124003)
38,415 / 16; 12-7 Normal (1121007) 6,072 / 5. Stage ids per region and
difficulty: `docs/reference/data/stages.json`.

**Story difficulty without a screen:** `Stages.SelectedDifficulty`
(`DifficultyId`, also `Stages.StageData.SelectedDifficulty`) — the
difficulty the campaign map opens on. `Stages.StageData.MaxSeenDifficultyId`
is the highest unlocked one seen; `Stages.LocalSelectedDifficulty`
(Nullable) read null. `RegionDialog._selectedDifficulty` was not read (no
campaign screen was open); `SelectedDifficulty` makes it unnecessary for
the read. Setting it is a separate (write) question.

---

## What the app reads

Live-verified on 11.95, read only:

- **The roster row** carries `xp` (`Experience`). `/champions?ids=a,b,…`
  reads only the named heroes in the same row shape; a hero the account no
  longer holds is absent from the answer. The app's forced re-read
  (`champions_refresh`) puts those rows into the stored roster and drops an
  asked-for hero who is gone.
- **`/events?level=<account level>`** walks every event in one main-thread
  hop: its id, its quest's `PrototypeId`, every point rule as {action,
  points, conditions} — each condition object the rule sets, under its
  member name, with every set field (an enum by its name, a list as an
  array). The walk is generic, so a condition kind the app does not judge
  still arrives; live-verified on every rule kind in the table
  above. Then the milestones of the band
  holding the level (or the solo event's one ladder), and the raw
  `DataJson`. The app joins the state and the points (`paths.questStates`),
  the end date (`DataJson`) and the title (`LocalizeTitle`), and lists the
  running events that have milestones.
- **The tables** read as the probe above found them: the XP table's rank
  totals match the table in §2 exactly, rank-up materials and silver match
  §2, a stage's `RewardHeroXp`, `UserHeroesCount` and start-price energy
  match §8. Chicken, brew and barrel counts read per item; XP Boost's end
  reads from `Finish.InternalTicks`.

Not read: tournament milestones paid or claimed, whether a solo
event's milestones count `GlobalEventTotalPoints` or `TotalPoints` (the two
can differ on a solo event; the app shows `GlobalEventTotalPoints`), and
prize kinds other than items and resources.
