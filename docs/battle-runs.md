# How a Play accepts, retries and ends

The rules every battle-playing loop obeys: the Play button, and a routine's
legs played one after another. The code is the run
loop in `src/state.tsx` (`startBattleRun`), the goal in `src/plans.ts`
(`BattleRules`), the routine in `src/routineRun.tsx`, the game side in
`autopilot::dungeon`, `autopilot::arena` and `src-tauri/src/runner.rs`.

## Four levels, one handoff each

| Level | Ends when | Hands up |
|---|---|---|
| **Try** — one battle played in the game | played out, or given up (a during-rule, the plan's GIVE UP step, the play-ahead) | the result screen that is now up |
| **Battle** — what the run wants counted; the same battle across retries | the goal's answer: **accept** or **stop, don't accept** (a retry keeps it open) | accepted or not, won/lost, `missed` |
| **Play** — one team at one place, ×N (`BattleRun`) | one of the four endings below | its ending |
| **Routine** — an ordered list of legs (a team's Play, an arena leg, or a key leg) | every leg over, you, or a leg that failed | each leg's ending |

A level only asks the one inside it how it ended. Nothing reaches past its
own level: a try never stops a routine directly.

## Every result screen gets one answer

A **try** is one go at a battle, ending on a result screen; a retry starts
the next try. At every result screen the goal gives ONE answer
(`atEndVerdict`): the first at-end rule that holds, else the lane's
**Otherwise** — the user's pick, stored as `rules.otherwise`.
A new goal starts at accept; a goal saved before the pick
existed is loaded as **stop, don't accept** (store migration 9, and every
imported team file), so an old goal never spends a key on a result its
rules did not speak for. A
lane with no rule that counts answers by the result: a win is accepted, a
loss retried. `rules.retry` is the budget — "retry at most N times" is N
retries, N + 1 tries; a retry wanted with none left takes the budget's
*then*.

| Answer | The result | A key charged on accept (Hydra, Chimera) | The Play |
|---|---|---|---|
| **accept** | the game counts it | spent | the next battle, or done |
| **retry** | thrown away | kept | the same battle again, one retry used |
| **stop, don't accept** | left on screen, not counted | kept | ends (`limit`, `goalStop`), whatever **Times** says; not a miss |

**Stop never accepts, and accept always does.** The app accepts by itself
(*the goal decides*); the price drawn on the Play
press is what the user agrees to by pressing it. "90 bn or more → stop,
don't accept · Otherwise → retry" plays until a result is worth keeping and
leaves it for the user, with no key spent.

**A give-up is judged like any ending**: a during
rule or the plan's GIVE UP step gives the battle up, and the at-end rules
answer the result it left as a battle lost — a Hydra fight given up has
still dealt its damage.

**Otherwise answers a result the rules did not match, never one nobody
read**. Where the at-end lane has a rule that
counts, a result the run could not read — no result at all, or no trials
for a goal that reads them — is retried, and no key is spent; the Record
card names its cause "Result not read". Only an ended battle is judged:
when the game says the same battle is still on (at or past the last turn
seen, no result screen), the run plays on instead. A battle
read that does not get through (the game froze) is not an ending either:
the run waits it out, and a game silent for a minute (`LOST_MS`) ends the
Play `failed`, with nothing judged or accepted. The recorder keeps its
capture through the same silence, so a freeze does not split a battle.

**Pre-play only saves time; it never answers on its own.** Pre-play
(`FightHow.prePlay` on, `src/aheadGuard.ts`) asks ONCE a try, before the
first turn of ours: it plays the battle to its end
by the plan and asks the goal what the result screen would say. Only a
predicted **retry** is given up there, and that try is retried outright. A
predicted accept or stop is played out, and the real result screen answers.
Later turns ask nothing new; they still read the one held play-ahead
(`src/playAheadStore.ts`) while it stands — the moves that landed are the
ones it said — and a newer one the Moves card asked for, so a verdict there
gives up then. A play-ahead that broke off or ran out of reach decides
nothing: the first turn is held and asked again, and after a few asks with
no verdict the Play ends `failed` rather than play blind. The run
switches the Moves card's "pre-play after each turn" off as it starts and
locks its press, so nothing overtakes the run's own ask.

**Pre-play is a setting of every start**: `off`,
`on` or `search` ("Find better skill casts") beside the battle mode — the
Play menu (picked per team for the sitting, `pickPlay`), every leg dialog,
the Farm page. It is never hidden; an option that cannot play is greyed
with its reason (`prePlayDeadKey`, `searchDeadKey`): Quick battle, by hand,
Background and every PvP battle take none; the search needs the battle
plan's way, a plan, and turns above 0 on it, and Best move never searches
(it already looks every turn). What a start PLAYS is `runPrePlay`: a dead
search plays On, a dead pre-play Off. New starts default to Off, except a
team at a clan boss with free retries (the Hydra, the Chimera:
`defaultPick`): On there, or "Find better skill casts" where the team's
battle plan has its "Better skill casts" set (turns above 0,
`searchDeadKey`).

**With the game's Auto** (`AUTO_PLAN`): the battle starts with the Auto
box off, the run drives one auto-rest step, the guard asks its verdict
before our first turn, and the step then turns the game's Auto on
(`battleAutoOn`) — the copy plays that step with the shadow's own Auto.
Played live on a Faction Wars crypt (game 12.00.0): the copy ended in 58
and 41 moves, the game's own Auto won in 59 and 40 turns. Whether a team
whose game skill instructions differ from the default reaches the copy
the same way is not measured.

**Pre-play is the start's for the whole try**: nothing switches it off or
on while a try plays. Every try starts as its start set it.

**Looking for better skill casts** (`src/lineSearch.ts`). Its settings
belong to ONE team and live only on that team's battle plan, its tab
"Better skill casts" on the Teams page (`TeamBattle.search`: `turns`,
`from`, `notBefore`, `skipSkills`), where the team's champions are fixed.
Everywhere else — a routine step, a leg dialog, the Play menu, the Farm
page — a start picks only Off, On or "Find better skill casts", for a set
of teams at once; it never carries search settings of its own, since one
team's skills and slots mean nothing for another. `turns` 0 is the switch
off. `skipSkills` holds, per team slot, the skills the search may not try
(`allowedMoves`): it filters the tries, never the plan's own line, and a
champion with every skill off is left to the plan. Where
the plan alone misses the goal, copies of the fight are searched at the
`turns` moves of ours before the place the battle goal asks for a retry —
where a during rule or the plan's GIVE UP gives the line up, else its end, the
result screen. A kept line moves that place on, and the search follows: an
early give-up rule (a trial, a devour counter, a damage mark) is a waypoint,
so a goal that retries early gives the search more to work with. The try at work holds ONE live row atop
Last tries: its pre-play's streamed rows (`partial`), then the search (the
point's turn, how far back), then the live fight. The try's own row then
keeps a `SearchNote`: where the plan's line was retried, the turns
changed, the skill priorities overruled, the furthest change of the
reach — at the reach, more may find more — and the plan's own damage and
turn (`plan`), what a better line's gain is shown against. A kept line (the
search's own "better": closer to the goal, or more damage) that still
misses the goal gives the try up all the same, but the verdict is that
line's — its live play-ahead where `enough` asked one, else the copy's —
judged whole, and only where it too gives the try up. There is no clock: a time limit meant more or less with how often the goal judges
in a battle and how fast the machine is, so the reach alone sets the work.
The first line the goal accepts is played. Where the copy of a kept line says
the goal is met, the live fight starts at once on the copy's word
(`trustedCopy`) — a verifying play-ahead cost minutes for the same dice. The
live safety net covers a wrong copy: each turn follows the answer
(`playedAheadTurn`), and where the live fight leaves it the plan decides and
a play-ahead is asked again; that is logged as
`[line search] trusted line left at turn N: …`. A kept line with no verdict
on the goal is still confirmed by a play-ahead (`enough`). None at any point in reach, the
try is given up and retried. **Play the best so far**
(`playBestSoFar`, `game.playBest`) cuts the look short and plays the best
line as it stands. A key leg judges results itself (`withoutRetries`), so a
lost battle is what makes it look; the Clan Boss leg has nothing to lose,
so it always looks, at every point in reach, and plays the best line
(`AheadSearch.most`).

**How the look spends its time** (`searchLine`). The plan's own line is
the one its play-ahead played, judged as the copy judges one (`playedOf`):
the copy is not played through it again, only walked to the first point. At each point every move
is tried but the one the line itself played there: on the same dice it
plays the line again and can never be better (`newPicks`). Once a move meets
the goal the point's other moves are still tried, for more damage, unless
the plan's **Stop once the goal is met** (`AheadSearch.firstMet`, under
"More settings") is on: then the first move that meets it is played. Off by
default: the extra tries cost up to about a minute at the point that meets
the goal (a Hydra point's later tries took 60-70 s), and what they gain
was never logged before the per-try line below. Every try is
put back from the point's mark, a deep copy of the fight on the game's heap
(~0.4 s late in a Hydra fight); a point is marked when the search reaches
it, from the mark before it (`markFrom`), never ahead, so a kept move throws
no marks away. A try marks its way every `MARK_EVERY` (50) moves of ours from
the line's first point on; only the best try's marks are held, the rest are
released at once (`shadowUnmark`), and a kept try's marks are where the next
point is walked from — not the kept point, hundreds of moves back. A copy
holds the last mark before the line's first point and then one every 50
moves at most (`marksToDrop`). The dev log has one `[line search] point P move N try i/k`
line a try (the skill and target ids, its time, what it dealt, its goal,
"best so far") before the point's own line.

## The time between battles

Every start a Play presses waits for **Time between battles** (Settings,
`battles.gap_seconds`), counted from the last battle's start: the first
battle, a retry and every next battle alike (`keepGap`, `src/state.tsx`). The
last start is kept over every Play, so a farm's team swap or a routine's next
step waits too. A battle that took longer starts the next one at once. While
it waits, the Record card's Now line says so; Stop and Finish end the wait,
and nothing more starts. A battle the game starts itself (a Doom Tower climb
after a win) does not wait.

## The time left

The Record card's **Time left** is the whole run at the pace it plays now.
After a battle it is the run's own pace: start to the last battle's end over
the battles done, so the time between battles, pre-play and the searches
count. Inside a battle with no battle done yet, it is the turns the
play-ahead says are left at the pace of the latest `PACE_RECENT_TURNS`
turns (`src/runPace.ts`), wall-clock, so the play-ahead's wait and the
searches of those turns count in it. A long fight's turns slow as it goes, and
the pace from its first turn said far less than a long Hydra took.
While a search looks, the row is the search's own time left.

## A Live Arena turn in the log

A Live Arena battle the app plays writes `[la turn]` lines into
`ruestmeister.log` (`src/laTurnLog.ts`), and no other place does. All times are
seconds after the battle began, which for the app is the run's start: the
anchor of the turn clock it assumes (`liveTurnClockS`, SSOT
`liveArena.turnClock`). One line when the first turn of ours comes up:

    [la turn] start · HUD +1.2s · first turn of ours 1 seen +16.8s

`HUD` is when the battle screen first answered. One line per turn of ours,
written once the recording has that turn's row (a few seconds later; `used ?`
when it never came):

    [la turn] turn 3 · seen +21.4s · clock 15s · sent A2 +12.5s · used A2 · landed

`seen` is the poll that found the turn waiting; `clock` the turn clock the
app assumed then; `refused N` the moves
the game refused before; `sent` the skill (live kit A-number) and when, after
`seen`; `used` what the recording shows the champion used. The last part is
how the turn ended: `landed` (applied, and the recording shows the skill
sent), `NOT landed` (something was applied, but the recording shows another
skill: the game played the turn before ours came), `applied` (no row to
compare), `refused` or `missed` with the cast report's reason (the game's
Auto then played the turn), `auto` (the plan left it to the game's
Auto), `giveup`. A `sent` near or past the clock, or a `NOT landed`, is a
turn the game's timer ran out on. The game's own timer is not read: where
its count starts against `seen` is still to be measured live.

## What a battle costs: five rules

`place_cost` reads the price from static data (SSOT `price`): a stage's
start price, its FIRST-win price and its LATER-win price, and whether it
charges only a victory; a clan boss's from `AllianceData`. Every difficulty,
floor and secret room is its own stage, so per-difficulty and per-floor keys
need nothing extra. Whether a stage was won before is account state: while
a champion picker is open its own price (`picker_price`, the game's figure
for THIS battle, Super Raid included) wins over the static one
(`src/placeCost.ts`, `priceNow`).

| `charged` | Places (measured) | Accept in the game | A retry costs | **Stop** |
|---|---|---|---|---|
| `start` | dungeons, Campaign: energy | nothing to press | the price again | already spent |
| `win` | Proving Grounds (key, then rerun key), Doom Tower floors (gold, then silver) and secret rooms (silver, first win only), Grim Forest (energy), Faction Wars (key — only the picker shows which), Iron Twins Fortress (key; its energy is `spent` at every start, SSOT `price.spentAnyway`) | nothing to press | nothing after a loss — at Iron Twins, the energy | **kept**: a give-up is no win |
| `accept` | Hydra, Chimera | `OnSaveResultPressed` — the key is spent; the Chimera's `ReadyToExit` turns true, the Hydra's screen closes itself — either is a landed accept | nothing: Edit team throws the unsaved result away | **kept**: nothing is accepted |
| `finish` | Demon Lord | already done: win, lose or give up, an ended battle takes the key | a key | **kept only by closing the game** before the battle ends — asked first |
| — | arenas, and any place with no price read | — | — | says nothing about the price |

**Retries at a key place never spend a key** —
except the Demon Lord, where the game itself charges every battle, and the
Play press's hover says so.

`autopilot::dungeon::accept_finish` presses only where the result screen's
context carries the accept method, so one call serves every place.

## Three presses while a run plays

| Press | Does | The price |
|---|---|---|
| **Pause** / **Resume** | holds here and now: the app presses nothing in the game — no turn, no give-up, no accept, no fight again, no open or start — until Resume, whoever plays the battle; the play-ahead may go on thinking. A battle on Auto is handed over: Auto off once, back on at Resume; a quick battle or a background run plays on. A battle that ends while paused holds the run before its accept, retry or next battle; Resume goes on from there | untouched |
| **Finish** | this battle plays out WITHOUT retries, is accepted only if its goal is met (with no goal: a win), then the run stops (`you`) | spent only as its rule says |
| **Stop** | the run ends now: the battle is given up and its result screen STAYS UP, not accepted (`autopilot::dungeon::stop_battle`). The next start leaves it first (`open_place` — at the Hydra and the Chimera through Edit team, the one exit after which a start works) | the table's Stop column |

At the Demon Lord Stop asks "Close the game to keep the key?" and then
`game_restart` closes the game and starts it again with the bridge,
answering the game's "unfinished battle" question with No. That closing
keeps the key is the account owner's observation (MEMORY.md), not yet
measured by the app.

A ROUTINE has the same three presses, the same component (`RunningPresses`)
and the same meaning, for the routine as a whole:
Finish plays the battle under way out and ends the routine; Stop ends it now,
out of the battle. A leg waiting (a free list, a picker, a battle by hand)
ends at once. A background run of the game goes on after Stop. In Live Arena:

| Phase | Stop | Finish | Pause (the player takes over) |
|---|---|---|---|
| looking for an enemy | asks the game to stop looking (`live_arena_cancel_search`); both presses are dead until it answers. Stopped looking: the routine ends, nothing spent. An enemy found first: the Stop is DROPPED, the draft is played as normal, and Stop must be pressed again | the same ask; an enemy found first keeps it, and the battle is played out | the search goes on; the player may call it off in the game, and that does not count as a search that found nobody. An enemy found: the draft is the player's |
| the draft | gives the battle up the moment it comes up: a loss. No way out of a draft itself is known | plays the draft and the battle | the draft answers none of our turns (`live_arena_hold`); Resume answers from the picks the player left |
| the battle | gives it up (`stop_battle`): a loss, recorded | waits for the result and records it | the leg's own way is held. By plan: the run holds our turns (paused before the battle, it starts held, `RunOptions.paused`), and Resume drives again. On Auto: Auto is turned off once, then left as the player sets it, and Resume puts it back on. The result is still read and recorded |

Every arena plays beside a background run: its battle never asks to stop
one (`playableBesideRun`).

In Classic and Tag Team Arena, Finish plays the battle under way out and
records it with its result. Stop records a battle that began with its
result unknown; the game's own arena log fills the result in later
(`fillResults`). A battle that never began is not recorded.

A routine NEVER TAKES THE SCREEN FROM A MATCH.
A match is a battle on screen or a Live Arena search or draft
(`match_on_screen`; the last two show no battle HUD, and leaving a draft
forfeits it). Every leg's round (`ctx.hold`), every key leg's screen change
(`openPicker`) and a background run's results (seen once the run ends) wait
for it, and count it over only after `MATCH_GONE_MS` of nothing, as a draft
closes seconds before its battle comes up. A hold within `HOLD_FRESH_MS`
of one that read the screen clear does not read it again (a key leg holds
at the top of its round and again before its open). Underneath, the game
side refuses every screen change (`refuse_over_battle`, `openPlace`) and
never raises the background status overlay during one; an open refused
over a match holds, reading afresh, and asks again.

## Four endings, at every level

`BattleRun.endReason` is one of these, and a limit carries which
(`BattleRun.limit`):

| Ending | Means | Game left | A routine then |
|---|---|---|---|
| `done` | did what it was asked (×N battles) | the last result, accepted | next entry |
| `you` | Stop, or Finish | whatever was up; the card says if the last result was not accepted | **stops the routine**; skipping an entry is its own control |
| `limit` | an end the team or the sitting asked for: `goalStop`, `retriesUsed`, `misses` (N missed goals in a row), `outOf` (not enough of the price) | known: a result not accepted, or nothing started | next entry, unless the entry says stop the routine |
| `failed` | something nobody asked for: no picker, a refused start, a message box, the game connection lost, no play-ahead verdict, a restart that did not start | unknown | **always stops the routine**: the next entry would start on top of an unknown screen |

**A short outage is not an ending.** The game stops answering the bridge for
seconds while a fight loads. A re-entry (`restart_place`) that meets this
returns the bridge-unreachable error, and `reenter` (`src/state.tsx`) waits
for the bridge (90 s), then looks for a battle (20 s: the press may have gone
through) and otherwise presses again, twice at most. A bridge that stays
silent, or a restart the game refuses, is a `failed` as before.

**The game's own pause is not an ending.** Near its turn cap the game
pauses itself ("Turns Left: 50"); the battle is still on, and the turn
runner presses Continue unless the run is paused (`resume_turn_limit`,
SSOT `battle.pause`). The player's own pause is never pressed. Continue
resumes the same fight, so the HUD's absence while the pause is up, and for
a beat after it, ends neither the drive nor the fight's log. The wait for a fight the GAME
plays (Auto, Quick battle: `waitForGame` in `state.tsx`) presses it the same
way, and ends as `failed` after `STALL_MS` (10 minutes) in which neither the
turn count nor the screen changed (`stallWatch`; a paused run restarts the
wait). Routine steps, their endings, the routine's end and the shutdown
question write one `[routine]` line each to the app log.

**A leg's equip that fails passes the leg**. Every
leg kind has `gear`: before each battle the routine equips saved gear on the
champions that fight it (`wear` in `routineRun.tsx`; a key leg's battles get
it through `KeyLegCtx.play`, a background run and Live Arena — once, before
its first search — call `KeyLegCtx.wear` themselves). WHOSE gear:
the battle plan's team where the leg names one (a Cursed City
stage the game's squad plays, a Grim Forest difficulty or boss row), only on
its members in this battle; else the row's own team (`rowTeam`); else the
app team with exactly those champions. The dialogs and the leg cards show
the same team's gear on the faces. An equip refused (no room for unequipped gear) or
with a slot that did not land writes a leg-log line, puts every champion
back in the gear they wore when the routine started (`putBack`), and the leg
ends `cantStart` — mid-arena too, never as a lost battle or a retry with the
next team. The routine's **When a step cannot start** then decides. A put-back
that fails gets its own line; nothing more is tried. `restoreGear` runs the
same `putBack` when the routine ends, however it ends.

A **miss** is a battle whose goal was not met: the retries ran out, or — for
a team with no goal — it was lost (`BattleRecord.missed`). "Stop after N
missed goals in a row" counts these, so a Chimera team that always falls in
the end is not stopped for it.

Before EVERY start — the first try, a retry and each next battle, also the
ones fought again from the result screen or re-entered, which start the
battle themselves — the run reads the account's resources against the price
that applies now (`payNext`, `src/placeCost.ts`) and ends with the `outOf`
limit when it is short — never on the game's own refusal box. A start short
of energy opens the game's energy refill window in place of a battle
(the check ran only before the first try). Should
the window come up anyway, the start answers `ENERGY_REFILL_ASKED` and the
run ends `failed`, the window left alone: no safe close is known
(`docs/reference/game-surface.md`, Dungeons).

With Super Raid asked, the price is the static one at that factor (the
picker's own follows its box, which the start sets afterwards). A run with
no count — until the energy runs out — plays its last battle as a normal one
where the energy pays for that but not for a Super Raid (`raidTimes`, the
rule the Farm's run uses), so the energy ends closer to 0.

A battle already running is joined only when the team's champions are the
ones fighting it (else the run ends `failed`, said); its retries and next
battles are fought at the joined battle's place. The plan is read each turn
as last edited (`noteEditedPlan`); the goal stays the one the run started
with.

One run at a time: a start while a run plays is refused, and the plan
toolbar's **Drive** is dimmed meanwhile.

## Drive

Drive plays the plan turn by turn and nothing else: no goal, no retry, no
accept — a result screen it reaches is left as it is. With no battle running
it starts the team's RUN instead (a battle we start is
a run) — on the open picker, else at the team's place, in manual whatever
the team's plan — and the run pauses before its first turn of ours
(`RunOptions.pauseOnStart`). So the Teams page and the Run card show that
run's Resume · Finish · Stop, and Drive steps it as any paused run. For
"one turn" the start is the step; a longer drive steps the held run from
its first turn. A team with no place and no picker open: dimmed, and says
why (`useDriveGround`).

## An arena leg

An arena leg is a loop of Plays of ONE battle each, against an enemy it
picked itself (`src/arenaPlan.ts`), with the saved team(s) it picked. Each
battle goes through `startBattleRun` with `useHere` (the leg has opened that
enemy's picker and loaded the saved team), so auto, the battle plan, Pause,
Finish and Stop are the Battle page's own. The team's at-end rules and its retries are
switched off for it (`NO_RETRY`): a retry re-opens the SAME enemy, which only the leg
knows. After each battle the leg reads the result screens and leaves them
(`arena_finish`), records the battle, and moves the avoid list. A retry
after a loss is picked again with that loss learned (`retryPick`): another
team, or for Tag Team another order.

The teams a leg may field are the game's saved teams AND ours
(`appArenaTeams`): a team placed at Classic is one team of four in either
arena, a team placed at Tag Team gives each of its three rows as one battle's
team. Below account level 30 the game has no saved teams for Classic, so ours
are all there is. Ours carry ids below zero, so the log and the model keep
them apart from the game's. A pick with any of ours is fielded champion by
champion (`arena_select_heroes`: the remembered saved teams dropped, the squad
emptied — Tag Team's three battles at once, Classic row by row — then picked
in battle order, the first pick the leader), so the game's
skill instructions do not come along; a pick of saved teams alone loads them
as saved.

A Tag Team series is ONE battle screen for its three battles (SSOT
`tagTeamResult.betweenRounds`), so a driven series is one run: each turn
plays the way of the team whose champions are on the board (`seriesPlanOf`)
— its app team's plan, or the game's Auto (a plan team
without one too). A match is the game's quick battle only when all three
teams are on quick (`matchIsQuick`); otherwise a team on quick plays the
game's Auto (`tagBattleWay`). No pre-play there.

A battle (Tag Team: a series) still on after the leg's minutes is given up
— every battle HUD that comes up after the limit, so a series that goes on
to its next battle is given up there too. The limit watches until the result
is read, because the battle run itself ends where the HUD first closes.

## A key leg

A key leg — Clan Boss (the Demon Lord), Faction Wars, Doom Tower, Cursed
City (`src/keyLegRun.ts`) — reads the game before EVERY battle
(`key_leg_state`: keys, today's damage per tier, stages won, floors climbed)
and plans that one battle from it, so a key spent or a chest won is seen at
once. Each battle is one Play: the leg opens the place itself, waits for the
picker, and plays ×1 with `useHere`, the team's retries off (`NO_RETRY`). A
place that does not come up on that fight — a closed crypt, a tower map on
another difficulty — is not played, and its words are the leg's note.

- **Clan Boss**: the key plan (`planClanBossKeys`) gives each key of the day
  a difficulty: "every day" first, each until its top chest (one that cannot
  make it today with the keys left gets none), then the left-over keys, which
  wait until every "every day" difficulty has a battle today to estimate
  from. Quick battle where the game offers it. Never more battles than the
  keys held when it began, plus any it claimed: every Demon Lord battle
  spends its key. With **inbox keys** on, a leg with no key left that a key
  would have a chest for claims the inbox item of keys that runs out first
  (`claim_inbox_clan_boss_keys`; only one running out within its hours, 48 by
  default), once per key run out — only at 0 keys, like an arena refill.
  With **collect waiting chests** on, it first collects every chest still
  waiting (`collect_clan_boss_rewards`): nothing waiting opens no screen;
  otherwise each difficulty with a chest is selected and claimed, and the
  chest window is closed until it is gone — a boss the clan killed when the
  chest was earned gives it twice, so the pages are never counted.
- **Faction Wars**: claims the Tag Team quest's crypt key first and reads
  which crypts are open today off the Faction Wars map, then each open
  ticked crypt with keys: the stage above the highest won once (a push), then
  the stage to farm. A loss keeps its key, so one loss ends that crypt.
- **Doom Tower**: climbs the first ticked difficulty with floors left; a map
  on another difficulty is switched first. At every boss floor, in this
  order (account owner): the secret rooms not yet won, the boss, the boss
  FARM, the secret rooms again, then the climb goes on; a stuck climb (out
  of gold keys, a loss, a boss with no team, the top) ends with the secret
  rooms and the farm. Silver keys "never" skips all of it but the boss.
  A boss floor or a secret room is played by OUR team that plays there
  (`appTeamsAt`: the team whose place is that floor, a tie to the team
  higher in the list), else by the squad the GAME
  keeps on that floor's picker (read once the picker is
  up; none there stops the climb, or passes the room). The farm is the
  leg's pick for the rotation, or the highest won (`farmFloor`), on its
  highest floor won, Hard first, by our team set at that very floor, else
  one set at another floor of the same boss this rotation, else the game's
  squad. In the background it runs at x2 (the Multi-Battle settings' own
  Super Raids, two keys a battle) while two keys are left, then at x1 for
  an odd one; else battle by battle until the keys run out or one is lost.
  The highest floor won is read off the stage results, never the game's
  StageIndicator (it follows the floor played last).
- **Cursed City**: per ticked difficulty, by default the first stage on the
  shortest path to a key stage of Amius not won, Amius once the three keys
  are won, then every stage left, the highest district and its top stage
  first (`nextCityStage`). **Easiest first** turns that order round;
  **Amius last** plays every other stage before him. A stage is open when
  a stage it links to is won (the stage corpus carries the map); the key
  stages are read off the map once per run. A stage plays OUR team that
  plays there (`appTeamsAt`, as for a tower floor) when the picker takes a
  full field of it. Each stage has its own rotation, so several teams may be
  placed at one stage: they are tried in the Teams list's order and the
  first whose champions can all enter plays (`firstThatFits`); with more
  than one placed, the leg log names the team that played: a team bigger than the field is a POOL, and its first
  champions in team order the picker lets in are fielded (`select_pool`:
  a row the stage's rule locks is passed over — checked by picking, never
  by the start). Else the squad the GAME keeps on its picker; an Awakened stage the team falls short of is passed.
  A loss keeps its key: the stage is tried again up to the retries, then
  passed for the rest of the UTC day (`lostToday`, kept in the account's leg log: a later run
  starts past it, across an app restart too) and the next stage tried. A map that will not come up
  on the difficulty ends that difficulty. Between two stages, an arena leg
  that stepped aside for its free list plays as soon as the list is due,
  and the city goes on after it (not beside a background run: a leg that
  stepped aside waits for the first lane; one not begun yet plays in the
  second lane in its turn).
- **Grim Forest**: per ticked difficulty, the map read afresh before every
  tap (`nextForestSlot`): zone by zone, easy first and Nightmare last, a
  zone's stages, chests and altars before its bosses; an empty stage is
  only walked through, on the cheapest way to the next one, and nothing is
  started that the energy left cannot pay for. Before a difficulty's
  first tap the game's decks are confirmed when
  full (never filled by the app). A fight draws its champions (the
  picker's own draw, free), then fields them in the order of the DECK TEAM —
  the team the app keeps in step with that difficulty's committed deck —
  but only the groups of the leg (a champion tag and a count) are fielded,
  even short of a full field; the deck team's order fills the field only
  when the groups field nobody. A boss
  with a row brings its own groups and may play another team's plan. A
  draw short of a pinned (**Must have**) group, or a fight lost the leg's
  **Redraw after** times in a row, redraws while the run's tokens last; an
  unpinned group short of its count plays on with fewer. A loss keeps its energy, is
  tried again up to the retries, then the slot is passed for the rest of the
  UTC day (`lostToday`; a Golden Goblin short of its top tier too). The
  energy is shared, so running out ends the leg. It plays beside a
  background run like the city, and lets a waiting arena leg in between
  two taps.

A Faction Wars or Doom Tower leg set to play **in the background** hands the
stage to the game instead (`autopilot::background`): a crypt's stage is
repeated as often as its keys allow, the tower climbs on its own until a
boss floor, a loss or the keys. The leg then WAITS until the game says the
run is over, counting its battles and wins as they come — a background run
holds every place with quick or background battles. Its leg then lends the
game's screen to a SECOND LANE (`routineRun.tsx`):
every leg not played yet whose battles the run leaves free
(`playableBesideRun`: a Cursed City or Grim Forest leg — SSOT
`keyLegs.background.freeAreas` — an arena or Live Arena leg, a team placed
at any of them), in the routine's order, each to its end; they are not
played again in their turn. The screen is one lock: a city or forest leg
takes it per stage (its read, its battle, its retries), an arena leg for
its whole run but each wait for a free list, a team leg for its whole Play,
so when the run ends its leg gets the screen back after at most the stage
under way, sees the results and goes on — the next run, the
next leg — while the second lane keeps going between. Every other leg waits
its turn in the first lane; when its turn comes while a background run is
still going, the legs left that can play beside the run play first, and only
then is the user asked to stop the run. The routine ends once both lanes have; a leg
that halts the first lane halts the second. Stop ends the leg but not the
game's run.

**Gear beside a background run** (after the live
probe in SSOT `keyLegs.background._heldComment`). The game locks the gear
of the champions a run HOLDS, not everyone's: the backend leaves a held
champion out of an equip batch (`EQUIP_IN_BACKGROUND`) and equips the rest.
Waiting is the LAST resort — it would make the two lanes serial — so, in
this order:

1. Before the run starts (its team just wore its saved gear), every later
   leg's team goes into its saved gear (`freeFor` → `gearToFree`), but for
   a piece the run's team has saved or an equip on a run champion. Later
   legs are those with gear on that can play beside the run; their teams
   are the ones known before they play (a team leg's, Live Arena's, an
   arena leg's ticked, a city or forest leg's gear team —
   one team named up front, so it is freed like the rest). Two
   teams wanting one piece: the first in order gets it.
2. An arena leg equips whoever is free; a champion the run holds fights
   the arena in what she wears (she may fight
   there), with a line saying so (`heldFights`).
3. Any other leg that needs a held champion puts itself off (`GearHeld`):
   it is not begun, so the first lane plays it in its turn once the run is
   over.

**The leg order is a default, not a promise**: the
routine may play a leg before or after its place whenever that avoids a
clash, as the second lane and the put-off legs already do. The closing
put-back changes nothing while a run is still going.

A key leg with nothing to play ends `done` with its reason, never
`cantStart`: the same routine is meant to be played every few hours.

BEFORE ANY BATTLE STARTS — a Play, a routine leg, a background run, a plan
Drive — the app looks whether the game is already fighting
(`src/battleGate.ts`). A background run that holds
the place (every place but SSOT `keyLegs.background.freeAreas`) asks, in
the confirmation dialog with a 30 s countdown, to stop it the no-loss way:
the battle under way finishes, the start waits for it and sees its
results. A battle on screen that is not this team's asks to give it up
(the Demon Lord's by closing the game). No answer in 30 s, or no, and the
start fails with its reason. A battle on screen that IS this team's is
joined, as before. A background run that has ENDED, whoever started it,
blocks every press until its results are seen: opening a place sees them
first, and a stage or floor tap answered by the game's results overlay sees
them and taps again (`autopilot::background::see_pending_results`).

Before ANY leg starts, team or arena, the routine asks the game whether its
place can be played now (`place_gate`: the area's door, SSOT
`areas.areaGates`, or a clan boss's own). A locked one — the account's level,
or no clan for a clan boss — ends `cantStart` with the level in its note,
and is never opened. An unread gate goes ahead.

It ends `done` when its count is played, or when tokens run out or nobody is
left after it played at least once; `cantStart` when that happens before its
first battle (the routine then skips it or stops, as it says); `you` on Stop
or Finish; `failed` on a game read that broke. Out of tokens, it ends — or
uses a held refill, or buys one, as the leg says (`arena_refill`, only at 0
tokens: tokens over the cap are lost). A refill you hold is used only when
it runs out within the leg's hours (7 days by default); one that lasts longer
is kept, and the leg ends as out of tokens. A bought refill and a bought enemy
list both come out of the leg's and the routine's gems a day.

