# The BEST step — how it searches, and how to measure it

`src/bestMove.ts`. A BEST skill priority, and the Battle page's brain
(`src/bestDrive.ts`), ask it on a turn of ours: every move the champion can
make is played on a copy of the battle (the shadow,
`crates/autopilot/src/battle_shadow.rs`), and the best one is cast.

## Not in PvP

Against another player the app looks for no move (`MoveAdvisor.offered`,
`src/providers.ts`): a BEST skill priority is the game's Auto there, Best move
is not listed, and nothing is played ahead.

## A copy is exact

A copy plays the battle's own dice, and the game's AI answers a battle state
one way. So a copy shows what the battle does if the same skill casts are
made — nothing in it is a guess except who plays OUR later turns. That is
the whole difference between the ways below.

## Whom a move may be aimed at

The copy is laxer than the game: the engine plays a cast at an enemy the live
HUD refuses for Taunt or Veil. So every move tried is aimed by `aimable`
(`src/stats.ts`) first, the battle plan's targets too (`resolveTarget`). The
rule and its measure: SSOT `battle.heroState._targetGuardComment`; the skills Veil
does not stop: `castTargets.seesVeil`. The Keen Sight buff (`TrueStrike`) lifts
neither: it only counters evasion, as Predator has.

The live cast still asks the game (`battle_drive::cast_skill`). A move it
refuses (`CastReport.refused`: nothing was sent) drops the line it was part of
and BEST searches the turn again without it, at most `REFUSED_TRIES` times;
then the game's Auto plays the turn.

## What it aims for

The BEST step's own aim, else what the battle goal reads (`goalAimOf`), else
the place (`aimOf`: SSOT `areas.damageAim` lists the places scored by
damage; everywhere else is a win).

The time per turn is `turnBudgetMs`'s: a place's turn clock (SSOT
`areas.turnClocks`: the Abyss Devourer's 10 s; the Devourer is scored by
damage, so its search is the damage search) cuts it `CLOCK_MARGIN_MS` short.
The clock runs from when the turn was seen (`FightContext.turnAt`, `turnDue`),
not from when the search began: reading the board and the plan is on it too.
Under it the damage search plays only its first level past the time
(`clockedSearch`): a preset's least depth of 4 was played whole at the
Devourer whatever the clock said (8.6-9.1 s of its 8.5 s), and the game's Auto
took the turn. The margin is measured: the app sees a turn after the game's
clock began, and a cast sent within the clock as the app counts it missed.

**Win fastest: the BEST line.** One chain of moves, a move for every turn
of ours to the battle's end, searched once with the time per turn (Settings ›
BEST step) and then followed live without a search while the battle meets
it (`followTree`). Every turn of ours in the copy is BEST's own, never the
game's Auto (`searchChain`).

First the greedy line: on each turn of ours every move is tried, the game's
AI answering in one quick run to the next turn of ours or the end
(`shadowAdvance`'s `quick`: the bridge's repeated `/batch`), and the move
that brings the end nearest is kept (`battleProgressOf`): the waves cleared, plus
the share of the HP gone off the enemies a win needs dead. Those are the
stage's line-up (the stage book, `stage-lineups.json`), never what they summon, less
any enemy a won line left standing (the engine's verdict). The board model
(`src/boardModel.ts`) only tells apart moves that bring the end equally
near. The game's own boss flags do not tell it: `IsMainBoss` is set on two
stages of 2,886 (the Grim Forest boss), and Agreth carries none. Then the chain is
walked from its first turn on: at each turn of ours every other move is
played to the battle's end, the greedy step after it, and one that wins
sooner becomes the chain from there. Two lines that end alike (both lost at
the turn cap) are told apart by what our side dealt on them (`sooner`), and
on one turn the tries that tie on how near the end they came by the same
(`turnTryOrder`), before the shorter cooldown: by the cooldown alone an A1 won
every such tie. A chain that loses is walked too, with
all the time there is: that every first move loses only says the greedy step
after it loses, never that the battle is lost. Once the chain wins on turn T, every
other line is cut at turn T: only a sooner win is still looked for.
Measured on Cursed City's Agreth: ranked by the board model
alone, every enemy an equal share and a skill kept ready worth more, the
greedy line won on turn 15, its nukes held back and its first hit on a
spiderling; the walk found turn 7 in 72 s. Ranked by the end's nearness, the
first line already won on turn 5 (another fight's dice), the rest cut there:
32 s, and live as the copy said.

How the chain is followed: a win, to its end; a loss, to its end too where
the walk reached the chain's last turn in time and no other move turned it;
any other chain, a loss the time cut short included,
for three quarters of its turns of ours (at least one), then the next
search. The turns list calls such a chain "Undecided" (`bestLineEnding`);
"Lost" is only for a walk that finished. A battle won reads the engine's own verdict
(`BattleFinishInfo.WinnerId`), so a boss floor won with an enemy still
standing counts as won.

The board model's `ready` counts a Mythical's both bodies, the one off the
board as ready (`board_value::set_other_body`; no recorded battle brought a
body back with a skill on cooldown). Read from the body in use alone, a
Metamorph looked like a cooldown reset worth about an enemy's death.

**Most damage** (and the Chimera's trials): the damage search
(`damageSearch`), no turn of ours the game's Auto's.
Every move of the champion up — each skill on each target — is played;
from each board a unit of ours is up on, every move of THAT champion, and so
on: the same number of casts of ours deep under every move, the game's AI
answering in between. It deepens one level at a
time while the time per turn lasts, each level played whole from the turn
in hand; a level the time cut is dropped and the deepest one played whole
answers. Levels up to the least depth (`minDepth`, at least 1: the move
played now) are played whole whatever the time; `maxDepth` stops it
earlier. Every setting here, with the time per turn, is a Best move PRESET
(`src/bestSetups.ts`): two ship and cannot be
edited, the user's own are `battle_model.setups`, the one in use
(`setupInUse`, app-wide; Settings › Best move or the brain button's menu)
is read by `damageSearchOf`. The time per turn and the damage search were
one setting each before; they were dropped unread, no migration;
`battle.damageSearch` stands in for them until the app restarts. A move is worth the
best line under it (`foundOrder`): a win first, the sooner, else what our
side dealt (`dealtIn`; a trial landed outweighs any damage). Past a line's
last cast, `DamageSearch.leaf` adds nothing (`none`), what our side deals
while the game's AI plays everyone `leafN` more moves (`ai`), or `leafN` more
turns of ours each the move that dealt the most to the next (`greedy`, the
default with 2 turns: it dealt the most, below). The search runs again on
every turn (`follow` 1).

What a line is scored by (`DamageSearch.score`): what it dealt (`dealt`), or
what it is expected to deal by the battle's end (`expected`, the default:
it chose better watched live). A line is worth its damage times
how many lines like it fit before the battle ends at its pace
(`projectedWorth`), and only what it dealt where the team fell. The battle
ends on whichever clock runs out first: the engine's cap on ALL units'
turns (1500, the Hydra 1000), and where a stage ends at its boss's own
turns too (SSOT `areas.bossTurnCaps`: the Tainted Demon Lord, 75), that
one. Each clock counts turn meter as fractional turns (`battleClock`,
`bossClock`): a turn taken moves one whole bar into the count,
time passing fills the bars, and a turn meter boost or drain moves the
clock by what it gave or took — so of two lines that dealt the same in the
same turns, the one that left the boss less bar used less of the battle,
with no weight chosen. A line that hands the enemy more turns, or loses the
team, scores less; nothing is cut under it.

`pace` (the default; `expected` above stays to compare):
every line of a search is measured against ONE pace, the team's damage per
battle time in this battle so far (what the enemy has taken over the clock
since the start; before `PACE_MIN_TURNS` of it, the first level's lines). A
line is worth what it dealt less the rest of the battle at that pace times
the share of the rest it used up (`paceWorth`): the damage it gained over
playing as the team plays. The same damage in less battle time gains that
time at the pace — a turn meter drain priced, not weighted — and a cast
that sets up costs the time it took, not its slow start stretched over the
battle as a line's own pace would. A fall loses the whole rest.

Branch and bound: a line is played no deeper where its bound
(`damageBound`: what it dealt, plus the casts of ours left each dealing the
most one cast has dealt anywhere in the search, plus the most a leaf added,
that part times `slack`) is no more than the best whole line of the level
so far. At every board each move is played once first and the search goes
under the one that dealt the most first; the moves of the turn in hand go
in the order the level before ranked them. A move is gone under by playing
it again from the board before it, so the game holds one copy per level.
The bound is a guess, not a proof: a cast dealing more than any seen yet
(a nuke behind a Decrease DEF first met deep down) can make a cut line the
better one — `slack` above 1 is the margin, 0 cuts nothing. It is OFF by
default: the search goes under the most damaging move
first, so a team that sets up for several casts had its setup lines cut
before their payoff was ever seen, and the bound only knows casts seen so
far. A sound bound would take an upper estimate of each champion's best
cast, setup debuffs included.

What it costs: a tried cast is about 60 ms (Clan Boss), and a
level without cuts costs the moves per turn to the power of its depth: at
30 s a turn and about three moves a turn, 480 casts reached four casts
deep, the fifth level dropped.

Every bridge request waits for the game's next frame (`BridgePump`), so at
the game's 60 fps a cast and its board read cost about a frame each, ~17 ms,
whatever the engine spends (Clan Boss: 16 ms and 18 ms a cast).
While a search runs the frame cap is lifted (`/frame-cap`, `FrameCap` in the
bridge): no target frame rate, no vsync, on a lease the bridge ends by
itself.

Where that search finds nothing to play, each move is played on by the game's
Auto for the champion's longest cooldown plus two of her own turns
(`rankDamage`).

## Measuring a change

`battle.keepSetup` in a running battle keeps its setup and dice;
`battle.copyFight` then plays copies of it from its first turn, nothing
live:

- `moves` stops a copy after that many moves; no `teamId` plays the game's
  Auto for our side, `best` plays BEST on every turn of ours.
- `leaf` and `leafN` judge each damage line past its last cast; `maxDepth`
  caps the depth; `follow` plays that many casts of the line chosen before
  the next search (with `followFromEnd`, all but that many of the line,
  at least 1: `followOf`); `slack` sets the cut (0 = none); `score` what a line is
  scored by.

One copy per setting is enough: the same dice give the same battle.

What a put-back copies as the fight grows: `node scripts/shadow-census.mjs
<out.jsonl>` beside a copy with `best: true` walks every point it keeps
(`/graph-clone` census, nothing copied) and writes, per record length, the
objects of the state, statistics and record copies by class.

## The search tree

Settings › Best move › **Record Best move trees** (`appconfig::BestTrees`,
`src/searchTree/`; a user feature): the search of every
live turn is kept: the turn's own search, or the one made ahead for it
while the enemy acted (`src/bestAhead.ts`, `BestOpts.record`) — that tree
rides on its answer (`BestAnswer.tree`) and is kept only when the live turn
plays it, so a turn's tree is the search that decided it. Any other copy's
search (a play-ahead, `battle.copyFight`) is not kept: it is no turn of the
fight. A damage search is kept as it ran: the
levels it finished. A search that tries each move alone (the plan's
levels) is kept as one level one cast deep (`flatLevel`), its `search` null
like a search to win's. Where the moves were also played against what-if
answers of the enemy's (`shadowMoves`' `replies`), those are the move's
children, marked `reply`. Kept only while
recording, from
lines in hand: no extra call, and the search's time is untouched. **Look deeper for trees** (`deeper`) plays it with no
time cut instead, as below. The trees are the fight's third file beside its
capture and digest, `<when it began>.trees.zst` (`search_tree.rs`,
`fightarchive::trees_path`; not the whole key — a fight's stage can be
learned after its first tree was kept): one zstd frame per
turn, appended as the fight is played, each after a skippable frame holding
the tree's name, so listing a fight's trees reads frame headers and unpacks
nothing (`tree_names`). So they live where the fight does (the work folder, or the
throwaway temp folder when fights are not kept), count toward the archive's
size, and go wherever the fight goes, pruning included. The search-tree
window picks a fight from the same rows as the Battle screen's past battles
and draws its trees; each records the Settings it ran with. The Battle
page's **Best move trees** button opens it on the fight on screen
(`search_tree_open` with the fight: a new window reads the key from its
address, an open one is told by `SEARCH_TREE_SHOW_EVENT`); the agent reads
them with `battle.searchTrees`. With `deeper`, each level is
played whole from the same board on the same dice, so the untimed run passes
through exactly the levels the timed one plays: `timedLevel` marks the one the time per turn
answers from (the move played is still that one), and the run goes
`SEARCH_TREE_EXTRA` levels past it to show what the time cut off. A node
carries what its cast dealt, the line so far, what the look past the depth
added, its worth, and how the line ended — `stopped` (the copy stopped short
of a turn of ours, no leaf added), `cut`, `refused`. A turn takes about the
moves per turn times longer per extra level.

A search to win (`searchLine`) is recorded too, but as
it ran, with the time per turn: no level is replayed. Its tree is ONE level
(`lineTree`), every line it played merged where the lines share their first
casts — the line played, and at each turn of it every other move with the
greedy line after it. A move tried but never played on before the time ran
out is a `time` node; a line stopped because another won sooner is `cut`.
Its `search` is null, and the window ranks its lines as the search does
(`endRank`): a win, the sooner first; a line that saw no end, by what it
dealt; a loss, the later first.

**What a search tree shows the analysis** (format 3). Every unit is named by
its battle id and owner besides its type, so a tree joins the recorded battle
exactly: our cast is the event of the tree's caster on its turn. Of the
enemy's answers under a move, the game AI's own is marked `ai`. `passes` lists
each pass of the search (depth, ms, moves seen to the end, kept) and `cut` says
the time cut a line of it short.

Every try at one board goes in ONE request (`shadow_try_many`,
`battle_shadow::try_many`): for each move the copy put back at
the board, the cast, its results and their payloads (read by wildcard, so
they need no request after the cast), and a board without stats — up to
the bridge's 256 ops a request. A request waits for one game frame, so a
board of five moves costs a frame rather than ten. A cast that hands the
turn to the enemy has the enemy's moves played in the same request: a
`#repeat … #end` block of the batch (the bridge's `Batch`) runs the game's
AI move after move until a unit of ours is up or the fight ends. A move the
engine refused, or an enemy run the block did not finish (no AI move, past
its 50 moves or 50 ms), is played again alone (`shadow_try`).

A request can also LEAD with a move (`first`): that move played
from its mark, the point it leads to kept as a new mark, and the next
turn's moves tried from there. A move's board came with its own try, so the
moves under it are known before it is played: each greedy turn of the look
past the depth, and each inner node of the tree, is one request (the move,
the keep and every try under it) rather than a replay, a mark and a batch.
The session learns where each try led (`ShadowSession::after`, by mark and
pick) to cast those moves on; a mark dropped forgets what was learned at it.

The board after each try is read LEAN (`battle::board_ops`):
who is up, HP, damage taken, turn meter, flags, skill ids and cooldowns, the
kit, effect kinds and turns left — not what is the same on every board of a
fight (levels, grades, relics, a skill's rank) nor an effect's producer and
counters. A lean unit reads 0 for what it left out. A line's LAST cast, with
nothing looked at past it (leaf `none`), reads less still: the CLOCK board
(`BoardRead::Clock`) — who is up, each unit's HP, damage taken, turn meter,
turn count and flags, what the line is scored on — and no skills, kit or
effects, as nothing is cast after it (about 80% of a search's tries). A
LEADING move reads no board at all (`BoardRead::Skip`): it is a move tried a
moment before from the same point on the same dice, and that try's lean board
is kept with where it led (`ShadowSession::after`) and stands for it. A clock
board keeps the kit order the mark knew and is never such a board. Every read of a try is
COMPACT (`BatchOp::compact`, the bridge's `Il2CppUi.Compact`): a field is its
name and value, its 64-bit value only where it differs, and a missing path
keeps its key but not its error text — offsets, types and doubled values
were most of a ~200 KB reply.

The log line takes the backend's time per cast apart, from the bridge's own
time per line (`batch_timed`): the copies, the casts, reading results and
payloads, the enemy, the board, the parsing here, and the waiting (the rest
of each request's wall time: the frame, the trip, the JSON), the reply's
size a cast, and each of the put-back's three copies.

The put-back is three deep copies (`/graph-clone`: the state, the
statistics, the record): the engine changes them in place, so the kept
point cannot be shared with the try — il2cpp's collector counts no
references, and a shared object would carry one try's changes into the
next. The log line says what the copies took (`copies`). The engine's
buffer pools are the exception (SSOT `battle.shadow.snapshot.pool`): they
were 29,700 of a late fight's 30,944 state objects, and are SHARED between
a point and its copies — a copy played with them shared came out byte for
byte the same as one with them copied. The statistics are NOT
like that: left out of the put-back, every try writing into one statistics
object, the same copy chose another first move and dealt half the damage
(Tainted Demon Lord) — the game's logic reads them back, so they
are copied with every point (4,490 objects late in that fight, 3,844 of them
per-turn records; sharing the finished turns' records is the one way left). The `greedy` leaf plays its tries the same
way; it reads the board model's board only for the moves tied at the top on
what they dealt, which it needs to break that tie, so it keeps the move a full
read would pick. Its `[best damage]` dev log line says where
the time went (`DamageSpent`): the casts (of it the backend's own time,
game included, taken apart into our cast with its put-back, the enemy, the
arrivals, the board read and the rows), keeping points, and the leaves.

## Damage searches, measured

Demon Lord, five champions of one team that spends its first casts setting
up, one kept setup (one set of dice), 10 s a turn, damage after 60 moves


| Our side played by | Cut (`slack` 1) | Nothing cut |
|---|---|---|
| the game's Auto | 21.8M | |
| leaf `none` (~4 casts deep) | 73.0M | 70.5M |
| leaf `ai`, 30 moves (~2 deep) | 67.9M | 56.6M |
| leaf `greedy`, 2 turns (~1.6 deep) | 57.8M | 80.7M |

Scored by what each line is expected to deal by the battle's end
(`score` `expected`, nothing cut), the same setup: leaf `none` 77.1M,
leaf `greedy` 2 turns 67.2M. One copy each over 60 moves, so the two
scorings are not yet told apart.

The `greedy` leaf playing its tries in one request each, the board model's
board read only for the moves tied at the top, same setup,
leaf `greedy` 2 turns, `score` `expected`, nothing cut:

| Leaf tries | Damage | Depth a turn | Casts tried a turn | Leaf time a turn |
|---|---|---|---|---|
| restore, then cast with a full board | 67.3M | 1.28 | 57 | 4150 ms |
| one request each, slim board | 90.9M | 1.58 | 76 | 3782 ms |

With `maxDepth` 1 the time never runs out, and the two played the same 60
moves for the same 72.7M; the leaf time per turn fell from 1408 ms to 1075 ms.

A look past the depth by BEST's own quick play beat depth; the cut took the
setup lines with it; the game's Auto as the look past the depth plays a
setup as carelessly as it plays the battle.


A tree that kept only the `width` lines that dealt the most at
each level, with `tail` moves of the game's AI after each line, against the
window above:

World Boss, five champions, one battle, damage after 150 moves:

| Our side played by | Damage | Thinking a turn |
|---|---|---|
| window, 6 own turns, Auto after each move | 116M | ~2.5 s |
| window, 12 own turns | 113M | ~3.5 s |
| window, 24 own turns | 122M | ~7.8 s |
| tree 1 deep, tail 30 | 114M | ~2.0 s |
| tree 2 deep, tail 30 | 98M | ~8.3 s |
| tree 10 deep, width 3, no tail | 87M | ~2.9 s |

A longer window bought nothing there, and a deeper tree lost: with no tail a
level drops a cast that sets something up before it pays, and with one the
choice among more lines goes to whichever fits one more big skill inside the
tail. Over 300 moves the window dealt 276M, the tree 10 deep 191M.
