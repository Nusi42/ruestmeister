# Siege — rules, numbers and read paths (live capture, game 12.00.0)

How the clan-against-clan Siege works and where each fact is read. Everything
marked *(web)* comes from Plarium's forum guide, its patch notes or fan
mirrors of them and was not checked in the client; the rest was read live in
the middle of a Battle Phase. Read-only: no slot was booked, nothing fought.
What we want to build from it: `docs/BACKLOG.md`, "Siege page".

## The cycle

One cycle is 14 days. `Siege.CurrentState` (`SiegeStateId`) names the phase:
`DefenseSetup` and `Battle` were read; the names of the other two were not.

| Phase | Length | What a player does |
|---|---|---|
| Preparation (`DefenseSetup`) | 12 days *(web)* | set defence teams and a reserve team, give Florins (upgrade, repair, traps) and Mana Orbs, choose Bonuses, Conditions and traps, test fights against clan mates' defences |
| Matchmaking | about 3 h (see below) | nothing: buildings and teams are locked |
| Battle | 48 h | attack, rematch, refight Mana Shrines |
| Results | under a day *(web)* | the winner is named, the Victory Chest opens |

**The times.** The setup timer put the end of Preparation at about 09:00 UTC on
a Tuesday; the battle timer read "21h 6m" at 14:53 UTC on the Wednesday, so
the battle ends at 12:00 UTC on the Thursday. With 48 h of battle it began at
12:00, three hours after Preparation ended. The SSOT's `arena.seasons.siege`
says 09:00 to 09:00. No cycle time was found in the user model
(`CurrentCycleStartTime` and `LastMatchmakingStartTime` are null); the HUD's
`_timer` holds the text of the countdown.

To be matched *(web)*: 15 members at level 45, 50 Clan Activity Stars in the
last 7 days, 15 defence teams set. Whoever joins the clan after
matchmaking gets no scrolls, milestones or chest.

## The fortress

One layer (`Layer1`), 30 places. Names in the static data: `Bastion` =
Stronghold, `Def1..5` = Defense Tower, `Magic1..4` = Magic Tower,
`Shrine1..2` = Mana Shrine, `Spot1..18` = Post.

| | Stronghold | Mana Shrine | Magic Tower | Defense Tower | Post |
|---|---|---|---|---|---|
| Count | 1 | 2 | 4 | 5 | 18 |
| Teams at level 1..6 | 12 16 18 22 25 30 | 6 7 9 13 16 18 | 2 3 4 5 7 9 | 2 3 4 6 9 12 | 1 |
| Medals, destroyed | 1300 | 550 | 275 | 150 | 50 |
| Medals, still standing | 1200 | 450 | 275 | 150 | 50 |
| Florins to level 2..6 (thousands) | 10 20 30 40 50 | 5 10 15 20 25 | 3 6 9 12 15 | 2.5 5 7 9 12 | – |
| Florins to repair at level 1..6 | 350 500 600 750 900 1000 | 100 200 250 300 350 400 | 125 150 175 225 270 300 | 70 100 140 175 200 225 | – |
| Florins per won attack | 50 120 160 160 160 160 | 60 | 30 | 30 | 30 |
| Florins per team unbeaten at the end | 30 70 100 100 100 100 | 40 | 20 | 20 | 20 |
| Mana Orbs, destroyed or held | 75 150 250 275 300 325 | 130 150 170 200 230 250 | – | – | – |
| Mana Orbs per shrine refight | – | 4 6 7 9 12 15 | – | – | – |

- No building goes above the Stronghold's level *(web)*.
- All medals of one side add up to 10000 (`MedalsMaxValue`): 5150 for
  destroying everything, 4850 for losing nothing. **During the battle the
  score counts destroyed buildings only.** What still stands is
  added at the end *(web)*, so the score on screen is not the score to expect.
- A building is teams in **groups** (`Gates`) of up to 3. Teams in one group
  fall in order; the attacker picks the group *(web)*.
- A destroyed building keeps its level but loses its Bonus until repaired
  in the next Preparation *(web)*.

### Paths

An enemy building can be attacked when a neighbour is captured, or when it is
a start (Post 2, 3, 5). Checked against every building the client listed: no
mismatch. The links go both ways (P = Post, DT/MT = Defense/Magic Tower, MS =
Mana Shrine):

- Stronghold: DT4 DT5 MT4
- DT1: P5 P6 · DT2: P9 P10 P11 P15 P16 MT2 · DT3: P14 P15 P17 DT5 MT3 ·
  DT4: P17 MT4 Stronghold · DT5: P15 DT3 MT3 MT4 Stronghold
- MT1: P12 P13 · MT2: P10 P11 P15 DT2 · MT3: P15 DT3 DT5 ·
  MT4: DT4 DT5 Stronghold
- MS1: P18 · MS2: P16
- Posts: P1–P9 · P2–P8 · P3–P7 · P4–P6 · P6–P12 · P7–P8 · P7–P11 · P8–P10 ·
  P10–P11 · P10–P15 · P11–P12 · P11–P14 · P11–P15 · P13–P17 · P17–P18

The shortest way in is Post 3, 7, 11, 15, Defense Tower 5, Stronghold.
The shrines lie at the ends: MS1 behind P17 and P18, MS2 behind DT2 and P16.

## Teams and scrolls

- Four champions a team. A scroll of the matching kind per team, attack and
  rematch (`SetTeamSetupPrice`, `AttackPrice`, `RematchPrice`: 1 each).
- Attack scrolls are a base for everyone (`BaseBattleScrolls`) plus extra ones
  per member (`AdditionBattleScrollsByUser`; 1 or 2 were seen). Rematch
  scrolls equal the member's attack scrolls. The counts follow clan size and
  building levels *(web)*; the formula is unknown.
- An attack scroll is spent whatever the result, also when a clan mate beats
  the team first *(web, 11.90)*. An empty team slot costs one too *(web)*.
- A champion attacks **at most twice** per Siege *(web)*, rematches and shrine
  refights included. `SiegeData.UsedTimesByHeroId` counts per champion.
- A champion stands in one defence team only, and may attack as well *(web)*.
- Setting a team or opening an attack **books** the slot for 3 minutes, at most
  5 at a time *(web)*. Never book in a probe: it locks a clan mate out.
- A captured shrine's teams can be fought once more by every member,
  without a scroll and without Victory Points *(web)*.
- Auras that say "Arena" do not work in Siege (SSOT `areas._auraAreaOfComment`).

## Winning

Destroy the enemy Stronghold **and** have more medals *(web)*. When both
Strongholds fell and medals are equal, the guide and the 10.40 notes differ
(more captured slots, or more own slots held), then fewer turns in won
battles. The client keeps all three per side: `CapturedSlotCount`,
`UndefeatedSlotCount`, `TurnCount`, and the report shows "Total Defended
Slots" and "Victory Turn Count".

### Tiers (`Siege.SiegeTierInfos`)

| Tier | Points needed | Won battle | Lost battle | Won Siege |
|---|---|---|---|---|
| 1 | 0 | +1 | 0 | +15 |
| 2 | 170 | +2 | −1 | +20 |
| 3 | 380 | +3 | −2 | +25 |
| 4 | 630 | +4 | −3 | +30 |
| 5 | 1200 | +5 | −4 | +35 |
| 6 | 2100 | +6 | −6 | +40 |
| 7 | 5000 | +7 | −8 | 0 |
| 8 | 5000 | +8 | −10 | 0 |

A battle counts for both clans: a held defence gives the points, a beaten one
takes them. Tier 8 takes a won Siege in tier 7 with at least 30 attack scrolls
used; a loss or fewer attacks drops a tier *(web, 10.55)*.

### Rewards (static, per tier)

- **Milestones** at 1000, 3000, 5000 and 7000 medals, won or lost: Feral
  pieces (set 61), 6★. One Epic in tier 1, two in tier 2; two Legendary in
  tier 3, three from tier 5 (tier 4: two, then three from 5000); three
  Mythical from tier 6. They are claimed by hand.
- **Victory Chest** in tiers 1..8: 250 300 350 400 450 500 600 700 clan coins,
  25 40 50 60 75 100 100 100 mythical dust, 5 6 7 8 10 12 15 15 Authoratrix
  Lamasu fragments (hero 9000, named by *web*), a reroll item (Epic,
  Legendary from tier 3, Mythical from 6), Feral accessories, avatars.
  Only for members who set a team, won an attack or captured a slot *(web)*.

## Conditions, Bonuses, traps

The game's own text of each: `l10n:siege-modifier/description?id=<id>#static`,
`l10n:siege-bonus/description?id=<id>#static`, `l10n:siege-trap/name?id=<id>#static`
and `…/description?…`, all answered by `/localize-many`.

**Conditions** (`Modifiers`, 36; one per Post, from its own three). Paid by the
member whose team stands there *(web)*. They bind both sides.

| Category | Mana Orbs | What |
|---|---|---|
| 1 (710001–710015) | 165 | only one alliance, role, affinity, or rarity (Rare, Epic or Legendary) |
| 2 (710016–710030) | 230 | only one faction (15 of them) |
| 3 (710031–710036) | 300 | nobody can lower Turn Meters / fill them / lengthen cooldowns / shorten them / place Sheep / revive |

`HeroCondition` holds the restriction as lists (`Fractions`, `Rarities`,
`Elements`, `Roles`, `Races`), so which champions may enter needs no text.

**Bonuses** (`Bonuses`, 99; set by the leader or a deputy from the clan's Mana
Orbs). Category 1 reaches part of the champions (two alliances, two
affinities, two roles or two rarities), category 3 all of them, same strength.

- Stronghold, for the whole fortress, 7500 / 10500 / 15000: reflect 30%
  damage · bombs +50%, poison and burn +100% · destroy MAX HP by 30% of the
  damage · +5% damage per buff on the target · +20% damage below 50% HP ·
  ignore 20% RES.
- Magic Tower, for itself and its neighbours, 675 / 950 / 1250: C. DMG +20% ·
  RES +60 · ACC +60 · no weak hits on Hex · Turn Meter fill +50% · Fear 20%
  weaker · Ignore DEF +15% · immune to Decrease DEF · immune to Decrease ATK.
- Defense Tower, for itself, 360 / 500 / 800, each as a gain for the defence
  (7010xxx) or a loss for the attack (7020xxx, `ForEnemy`): C. DMG 15% · RES
  50 · ACC 50 · team-up damage 20% · Turn Meter fill 40% · Increase DEF stolen
  or halved · counterattacks · extra turns · Ignore DEF 10%.

**Traps** (`Traps`, 16; Defense and Magic Towers, 500 Florins and 250 Mana Orbs
each). A tower offers three (`Siege.Defense.AllTrapsPools`) and holds two
*(web)*. The whole fortress holds 2 4 6 8 12 18 at Stronghold level 1..6. A trap
hits **only the first attacker** of a team (`TrappedUserId`): 0 hides one
defender, 1 Decrease SPD on the fastest, 2 Turn Meter +15% when an enemy is
revived, 3 Decrease ACC on the best, 4 first heal also hurts, 5 cooldown
increases a turn shorter, 6 first hit ignores half the DEF, 7 Decrease C. RATE
and C. DMG on all, 8 bomb on Stone Skin, 9 first skill −20% damage, 10 three
poisons on all, 11 burn on Stone Skin, 12 buffs two turns shorter after the
first attack, 13 first shields halved, 14 MAX HP lost per buff placed, 15 DEF
−30% until the first turn. Skills 700401–700415 (`skill-formulas.json`).

## Where to read it

All on `/inspect` (root: the user model) unless noted; none needs the
Siege map open.

| What | Path |
|---|---|
| Phase, medals, turns, slots, points, scrolls | `Siege` (scalars) |
| Clan scrolls left, at the start | `CurrentBattleScrollsCountForClan`, `StartedBattleScrollsCountForClan` |
| Scrolls spent per member | `BattleScrollsSpentByUserId`, `PreviousBattleScrollsSpentByUserId` |
| Per member: Florins, Mana Orbs, attacks and defences won | `Stats.CurrentStatsByUserId` / `AllTimeStatsByUserId` → `StatCounters` |
| Who was reminded, in which phase | `PingByUserId` |
| The leader's orders (High/Medium per building) | `Attack.AttackPriorities` |
| Our fortress, the enemy's | `Defense.Buildings` / `Attack.Buildings` → `._entries.#0.value` |
| One building | `Level`, `IsCaptured`, `IsDamaged`, `StonesForUpgrade`, `StonesForRebuild`, `BonusId`, `ModifierId`, `ActiveBonuses`, flags, `Gates.#g.Slots` |
| One team slot | `CapturedByUserId`, `BookedByUserId`, `DefensesCount`, `AttackerTurnCount`, `TrapId`, `TrappedUserId`, `Setup.TeamSetup`, `Logs` |
| Our champions on defence | `Defense.LockedHeroesSlots`, reserve teams `Defense.ReservePackHeroesByUserId` |
| Opponent clan | `OpponentAllianceNote` (name, level, power, Siege wins) |
| Static tables | `/appmodel-inspect` `StaticData.SiegeData` |

**What the client does not have.** An enemy building appears only once it is
open. Its teams arrive when somebody looks at it: until then a slot
shows its owner and power 0. `/ui-invoke?object=<n>&method=Focus` on the map
opens one, `<n>` the place's index in `Layers.#0.BuildingTypes` (0 Stronghold,
1–5 Defense Towers, 6–9 Magic Towers, 10–11 Shrines, 12–29 Posts). After that:

- **Enemy teams**: champion, rank, level, awakening, power. Gear, masteries,
  skills and relics are null, as in the arena lists.
- **Clan mates' defences** (our own fortress): complete, gear included.
- **Logs**, per slot: both teams, who won, Victory Points, seconds, trap. The
  attackers' gear is null. So every look at a building brings a set
  of recorded match-ups fought by others.

**When a clan mate attacked** is on no log. `StatCounters.<kind>.LastUpdate`
(UTC) is the time of a member's latest won attack and latest held defence. A
lost attack leaves only a spent scroll (`BattleScrollsSpentByUserId`) and its
log. To date every attack, note the change between two reads while the
game runs.

The map is the scene `SiegeMap` with `[DV] SiegeHUD`; a building is
`[OV] SiegeEnemyBuildingOverlay`, the report `[OV] SiegeBattleReportOverlay`.
Opened by `SiegeActivityTransition`; `/invoke` `Close` on the HUD leads to the
mode screen.

**Commands seen, none fired** (each changes the account or the clan):
`SetDefenseTeamCmd`, `SetReserveTeamCmd`, `BookSlotCmd`,
`CreateSiegeBattleCmd`, `CreateSiegeFriendlyBattleCmd`, `SiegeCaptureSlotCmd`,
`SetSiegeModifierCmd`, `SetSiegeBonusCmd`, `SetSiegeTrapCmd`,
`UpgradeBuildingCmd`, `RebuildBuildingCmd`, `DonateManaCmd`,
`SiegeSetAttackFlagCmd`, `SiegePingUsersCmd`,
`ClaimSiegeMilestoneRewardCmd`, `ClaimSiegeResourceRewardCmd`,
`ClaimSiegeVictoryChestCmd`.

## Sources of the *(web)* facts

- Plarium's guide: https://forum.plarium.com/raid-shadow-legends/673_guides-and-tutorials/1714524_siege
- 10.55 (levels 4–6, traps, tiers 7 and 8): https://forum.plarium.com/raid-shadow-legends/843_news/43330_update-highlights-10-55
- Patch notes 2025 and 2026, partly read: https://ayumilove.net/raid-shadow-legends-patch-notes-2025/ and https://ayumilove.net/raid-shadow-legends-patch-notes-2026/
