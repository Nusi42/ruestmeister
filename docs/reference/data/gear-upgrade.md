# Gear upgrade — the silver track

Observations from driving the game's own upgrade command on a test
account. The SSOT (`shared/game-surface.json`, `upgrade`) is what
the code reads; this is the evidence behind it.

Not ascension (oil), not enchant (glyphs), not rework — the **level 0..16
silver track** only.

## The command

`UpgradeArtifactCmd(UpgradeArtifactRequestDto)`. The request carries three
properties:

| Property | Type | Notes |
| --- | --- | --- |
| `ArtifactId` | `Int32` | |
| `ArtifactLocation` | enum | `None=0`, `UserInventory=1`, `UserInbox=2` |
| `UpgradeLevelLimit` | `Nullable<Int32>` | see the warning below |

**Inbox gear is upgradable.** The location enum has a dedicated `UserInbox`
value. This is why the app's upgrade guard allows inbox pieces where the sell
guard cannot — selling one from the champion screen is impossible.

It reaches the game from **anywhere** — the first live upgrade was dispatched
from the Village screen, no gear panel open, no UI emulation. Same class of
route as equip and sell.

### `UpgradeLevelLimit` — it works, on the INSTANT command

**`InstantUpgradeArtifactCmd` honours it. One call walks a piece to the target
and stops there, with no UI open at all.** Measured live:

```
1 -> 8    1.6s     11,300 silver
8 -> 12   2.6s     34,000 silver
12 -> 16  2.6s    593,950 silver
16 -> 16  no-op,        0 silver
0 -> 3    2.4s        670 silver     (non-milestone)
3 -> 7    2.4s      6,600 silver     (non-milestone, crosses 4)
0 -> 13   2.4s    153,520 silver     (crosses 4, 8 and 12)
```

Every one lands **exactly** on the target — milestone or not — in about two
seconds regardless of how many levels or attempts it took. This is the route to
use.

The plain **`UpgradeArtifactCmd` ignores the limit**: it is one attempt at one
level however the limit is set (tested from level 4 with `limit=4` → went to 5;
from level 0 with `limit=4` → went to 1). Same DTO, different command. That
difference is the whole finding, and testing only the plain command is what
made an earlier pass conclude, wrongly, that no target run existed.

### The other routes

| Type | What it is | Used? |
| --- | --- | --- |
| `InstantUpgradeArtifactCmd(dto)` | walks to `UpgradeLevelLimit`, no UI | **yes** |
| `UpgradeArtifactCmd(dto)` | one attempt at one level | only for per-attempt cost |
| `LocalUpgradeArtifactCmd(int, int?)` | client-side single attempt | no |
| `BulkUpgradeArtifactCmd(…)` | posts a journal of attempts | no |

The game's own screen drives an `ArtifactUpgrade` view-model with three modes —
`OneTry`, `ByGradation` ("Upgrade to Level N", animated, ~12 s per level) and
`Instant`. Its target is an `UpgradeLimit { Level, CurrentLevel, Reached }`
compared locally, so the *screen* loops. The instant COMMAND needs none of
that.

**Do not drive the overlay.** An earlier version did, and it failed in practice:
the overlay must be opened per piece, it closes on its own, and a run that lost
it polled a dead context ~40 times per piece and silently did nothing.
The overlay walk stays documented below only because it is
the one way to read the "Upgrade Chance" band.

## Upgrades fail, and a failed attempt still costs

From Plarium's own gear guide: *"The probability of a piece of Gear successfully
being upgraded decreases with each Level. However, the Silver spent on an
attempted upgrade will be lost."* The in-game screen shows an "Upgrade Chance"
per piece, and the Instant Upgrade tooltip confirms each level "will still
happen progressively (attempt by attempt) as usual, with the same Silver cost
per attempt, and the exact same chance of success or failure".

Confirmed live: level 7→7 cost 2,000 silver and changed nothing; level 8 took
**seven** paid attempts before it moved.

## Measured cost ladder

One **rank-1 Common weapon** taken 0→16 — deliberately the most worthless piece
on the account. Silver read from `/resources` around each dispatch.

| Leaving level | Price per attempt | Attempts it took |
| ---: | ---: | ---: |
| 0 | 120 | 1 |
| 1 | 200 | 1 |
| 2–4 | ~550 avg | — |
| 5 | 1,100 | 1 |
| 6 | 1,550 | 1 |
| 7 | 2,000 | 2 |
| 8 | 2,600 | 7 |
| 9 | 3,200 | 1 |
| 10 | 4,000 | 10 |
| 11 | 4,800 | 4 |
| 12 | 5,850 | 2 |
| 13 | 6,900 | 10 |
| 14 | 8,200 | 6 |
| 15 | 9,500 | 6 |

**Total: 276,120 silver** — on the cheapest possible piece. The price climbs
smoothly with level; the *attempts* are noisy, which is the failure chance
biting. This ladder is the rank-1 Common **floor**: how rank, rarity, set and
slot scale it is **not yet measured**.

## Milestones

Levels **4, 8, 12, 16**. At each one the upgrade either raises an existing
substat's roll count or, on a piece not yet carrying four, **unlocks a new
substat**.

Starting substat count is set by rarity: Common 0, Uncommon 1, Rare 2, Epic 3,
Legendary 4, Mythical 4 (one pre-upgraded). Rank drives stat *values*, never
counts; both are innate and never change through upgrading.

Confirmed live: the Common piece held 0 substats at level 0 and gained exactly
one at each milestone, each arriving with `level` (= roll count) **0**. No
existing substat was ever fed, because there were none to feed.

**A before/after diff must therefore handle a line APPEARING**, not just a
count rising — on a Common piece the unlock case is all four milestones.
`rollsLanded` in `src/upgradeStop.ts` reads the rolls off that diff.

## Reading the outcome

`UpgradeArtifactResponseDto` carries `Artifact`, `TotalPrice` (a `Resources` —
read `.Silver`), `TotalFailedUpgrades` and `WasUpgraded`. That is exactly the
data the statistics record wants.

**It could not be captured.** Commands are dispatched fire-and-forget through
the game's queue (`GameCommands.Execute`), and the only hook beside it is
`IfError` — there is no success callback to read a response off. So the app
measures spend as **silver before minus silver after**, which is equivalent and
needs no interception. Whether the response can be reached another way is open.

`failedUpgrades` on the artifact row read `None` throughout — the bridge's
artifact reader does not currently emit it.

## Doing this again

The bridge endpoint is `/upgrade`, and every game string is a query parameter
sourced from the SSOT (the class holds no literal, like `ArtifactSeller`):

```
/upgrade?id=<artifactId>&location=1&levelLimit=<optional>
  &dto=<upgrade.dto>&cmd=<upgrade.command>
  &artifactField=ArtifactId&locationField=ArtifactLocation
  &levelLimitField=UpgradeLevelLimit
```

It answers as soon as the command is queued — it does **not** wait for the
server round trip, so a level read immediately afterwards is the level *before*.
Poll the piece with **`/artifact-levels?ids=<id>[,<id>…]`** — `{"levels":{"<id>":12}}`,
an id the account does not hold simply absent, **12 ms** on a vault of
several thousand pieces. Never `/artifacts` for this: it serialises the whole vault (3.2 s,
5.5 MB, on the game's main thread) to answer with one integer. The bytes are
not the cost — building thousands of rows is — so the fix was to build fewer, not to
compress more.

To REDRAW a piece, take the whole row: **`/artifact-rows?ids=…`** (same shape
as `/artifacts`, 11 ms / 1.3 KB for two pieces). A level alone is not enough —
the primary stat and every substat scale with it, so a refresh that carried
only the level showed the new level beside the old numbers.

**Watch the LEVEL to know a run has finished, not the silver.** The command
walks to `UpgradeLevelLimit` and stops, so the level reaching the target ends
it outright; silver going quiet is a 2 s timeout that every piece paid *after*
the game had already finished. Measured live with the level as the
signal: 0→4 in **1.13 s** (9,750 silver), a no-op call in 383 ms — against
~3.6 s of pure waiting before, on top of two 3.4 s vault reads. The stall wait
still guards the case it is meant for: a run that stops short on silver and
never reaches the target.

Editing `shared/game-surface.json` while the game is running **kills the client**
(the dev-bridge watcher rebuilds on any bridge source change). That happened
twice during this session and looks exactly like a crash from whatever was
probed last — see MEMORY.md, "the game dying is usually the build".
