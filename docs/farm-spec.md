# Farm — how it works

How the Farm page plans, runs and records a farm. Read "What the user gets",
"The model" and "The cycle" first, then the part you change. Every part obeys
`CLAUDE.md` (SSOT, catalog text, wording, one loader per stored shape, an
agent tool per feature, docs with the feature); this file only points at
where those rules bite.

## What the user gets

A page **Farm** with four tabs: Farm, Food & brews, Events, Runs.

**The one aim of every automatism here is the least energy spent**:
food choice, rank-ups, chickens and brews are each
planned to leave the fewest battles to fight.

- **Farm** — the account's ONE farm (no list of
  farms). The game's running **events and tournaments** have their own
  **Events** tab: points now, every milestone with its points and rewards, points per
  battle. The user PICKS a milestone as the goal, and the farm ends there
  while it scores in the event. The farm is a place, a team, and **stop
  rules**; it runs until its first stop rule is met. The **Run settings** card holds
  the energy limit, what the run may take when energy runs out, the stop rules and **Start
  farm…**.
- There is ONE kind of farm. Its team is a saved team or hand-picked
  champions; a place left empty is either left empty or, with **Fill empty
  places with food** on, taken in turns by whoever still needs levels.
  Goals ("Fayne to ★6 level 60", "6 food at ★3") are optional: their
  champions play whatever fills the empty places ("Goals take a place"),
  and they add the stop rules "all goals met" and "nobody left to level". "Spider 20
  until Dungeon Divers reaches 30,000" is the same farm with no empty
  place. A run starts by hand: the user sets the farm up and presses
  **Start farm…** (now, or whenever they come back).
- **Food & brews** — set ONCE for the account: which ranks and rarities may be
  food, the "never" list, chicken limits, and per-champion marks **Food**
  (always) and **Keep** (never). Every farm that fills places with food uses it unless it
  names its own champions. A "Food now" card in a rail on the right of the
  settings (`FarmRail`, as the Farm tab keeps **The run**) opens with the
  "Your food now" table by level, then lists who is food (it follows every
  change at once) in a list that scrolls inside the card (`FoodNowList`). The
  list takes the champion filter of every champion list, sorts by rank, by
  rarity or in the in-game order, and selects as the champion table does; a
  right-click on one of several selected opens one menu over all of them —
  the in-game lock and the Food marks, the two verbs that take a set. The
  Food and Keep marks are the app's own two tags (`Tags.marks`,
  `src/farm/foodMarks.tsx`): made on the first mark, hidden like any tag,
  never deleted; no setting picks them.
- **Runs** — one row per run: what each farm did, why it ended, what
  is missing with one-press fixes, who was used up, what was spent.

Start shows every champion and chicken the run may use up; nothing outside
that confirmed list is ever used. One exception, off by default: the Run
card's `run.newFood` tick adds, each cycle, the champions that were not on the
account at the start (`champsAtStart`) and pass `isFood` (`newFood` in
`src/farm/food.ts`) to the allowed set. The Food mark, the Never food ticks and
the lock filter apply as for anyone; the confirm dialog says so in one line,
and History names them like the others. A stored run without the field reads
as off (`decodeRun`).

`run.shutdownOn` shuts the PC down once the run's record is stored, through
the routine's own question and call (`shutdownAtEnd`, `src/shutdown.ts`): the
switch names `done` and `limit`, its tick adds `failed`; Stop and Finish
(`you`) never do, nor does an end while another window plays, searches or waits
for a start. `run.shutdownLocked`, off by default: a shutdown Windows
refuses because it is locked is asked again by force (`src-tauri/src/shutdown.rs`).

### Why not a routine

A routine is the daily chore list: fixed steps, keys, a time of day. A farm
is goal-driven energy spending that ends when a goal is met — an event
milestone, a rank, a battle count. Different question, different page. A
routine may end with "run the farm", never the other way.

### Why this shape (research)

- The game already swaps food inside one Multi-Battle session (queue of
  20, swap at max level, stop when all are maxed) and Instant Rank Up skips
  champions with an in-game lock and, since 11.90, maxed ones.
- RSL Helper refills empty slots after each battle and treats maxed
  champions as farmers, with stop rules "until all max / one max / energy
  gone"; RSLTools picks food itself; Unlimited Multi Battles computes the
  battle count. None documents which champions they refuse to eat, and none
  stops on an event or tournament milestone.
- What players still do by hand: choose food, carry it up the ★1→★5 chain,
  count what one ★6 needs, rank up after every cap, watch event points, and
  notice a shortfall too late. The horror story is ranking up the wrong
  champion (no undo).

So the value is **goals instead of runs, event milestones as a stop rule,
food decided once, a confirmed list, and the shortfall before battle one.**

## Game facts the code needs

Read live on 11.95 (read-only probe); paths, types and the
SSOT keys are in `docs/reference/data/leveling.md`.

| Fact | What the game holds | Consequence for the design |
|---|---|---|
| Max level | rank × 10 | `maxLevelFor(grade)` |
| XP | hero `Experience` (in the level) and `FullExperience` (lifetime); static `HeroExperienceByKey` (rank×1000+level) | exact XP left per champion; no estimate needed |
| XP per battle | stage `RewardHeroXp` ÷ `UserHeroesCount`; Brutal 12-3 = 4,326 per champion, 8 energy | battles to max are computed, not measured |
| XP Boost | a `UserEffect` (`BoostHeroesExperience`, power, finish time) | the boost's power counts toward XP; a farm keeps going when it ends |
| Rank-up | `RankHeroCountByGrade` materials, `RankSilverByGrade` silver | the planner's tables come from static data |
| **Chickens** | **black-market ITEMS** ★2–★5 (`HeroRankUpItemGrade2..5`), plus **Feast** (to ★6). No ★1 chicken. No roster slot | chickens are a count, not champions; the confirm dialog shows item counts |
| Brews | `HeroLevelUpItem{Magic,Force,Spirit,Void}` (12,500 XP, 18,750 on the same affinity), **XP Barrel** (to the rank's max level) | brews can replace battles entirely; sent by `champion_brew` |
| Masteries / booked skills | `MasteryData.Masteries.Count > 0` / any skill level > 1 | both "never food" rules are cheap reads |
| Roster capacity | inventory / vault / reserve counts and slots | warn before a farm that adds champions; leveling frees slots |
| Story difficulty | `Stages.SelectedDifficulty`, no screen needed | the run can check the difficulty |
| **Events and tournaments** | `GlobalEvents.EventsData.Events`: state, kind, **per-event point rules** (`Rules`: action → points by rank/rarity/dungeon/stage), **milestones** per account-level band; the player's points on the matching `QuestState.GlobalEventTotalPoints`; dates only in `GlobalEvents.DataJson` | the stop rule reads the real tally, AND the planner can PREDICT points: a Champion Training farm scores exactly Σ level-ups × points per rank + rank-ups × points |

## The model

```ts
// src/farm/model.ts
type HeroId = number;

type StopRule =
  | { kind: "eventPoints"; eventId: number; milestone: number } // events AND tournaments: both are GlobalEvents, one rule; points come from the milestone, read live
  | { kind: "eventTarget"; eventId: number; points: number }   // a pick of the run (Events tab), added to each farm that scores there (`farmStops`)
  | { kind: "goalsMet" }                                         // on while the farm has goals
  | { kind: "battles"; count: number }
  | { kind: "minutes"; count: number }
  | { kind: "lossesInRow"; count: number }
  | { kind: "noPointsInRow"; count: number }                   // battles in a row without a point of any event the farm stops at; ends the run as failed
  | { kind: "silverGained"; count: number }                    // counted from the silver held at the farm's start
  | { kind: "potionsGained"; counts: Record<string, number> }  // potions, oils, extracts and chaos items by the game's id, from the farm's start; met once ALL are
  | { kind: "allMaxLevel" };                                     // nobody left to level: no goal or food gains a level in battle or ranks up next; skipped while the farm levels nobody (`farmStops`)

type LevelingGoal =
  | { kind: "champion"; heroId: HeroId; grade: number; level: number;
      ascension: number | null }               // null: none (default; a stored goal without it reads as none)
  | { kind: "stock"; grade: number; count: number };

interface Farms { farm: Farm | null; run: FarmRun }   // stored ("Stored shapes"); null until a place is picked
interface Farm {                 // the account's one farm, named by its place
  id: string;
  fromGame?: boolean;            // plays the stage and team open in the game ("The game's stage and team"); place and team below stay stored
  stays?: Record<string, boolean>;  // fromGame with a fill: who of the game's team stays; not named = stays at level 60, at the Minotaur only without scrolls to win
  place: FightPlaceRef;          // the existing FightPlace shape (src/api.ts) + stage id
  team: { teamId?: string; members: HeroId[];   // a saved team, or hand-picked (farmers)
          fill: "food" | "goalFood" | "masteries" | "none" };  // what the empty places take; goalFood: only the food the goals' rank-ups need ("Goals take a place"); masteries always and only at the Minotaur (`fillAt`); food with no empty place, or goalFood without a goal, plays as none (`asPlayed`)
  goals: LevelingGoal[];         // optional; goal champions take a place whatever `fill` says ("Goals take a place")
  scrollsFor: HeroId[];          // whom a masteries farm swaps in, in this order
  superRaid: boolean;            // double energy, loot, XP and event points per battle, where one normal battle is not enough; on for a new farm
  way?: "auto" | "best";         // how each battle is played: the game's auto, or the app's Best move (`FightWay`, `src/plans.ts`); missing = auto
  stop: StopRule[];              // first met ends the farm
}

interface FoodSettings {         // stored once per account
  byRank: Record<1|2|3|4|5, {    // "What food is for — by rank"
    use: "rankUp" | "xp" | "none"; // rank-up food · XP food (fed whole, at levelTo) · not food
    levelTo: number | null;        // null = don't level; e.g. 10 for event points. The one
                                   // being ranked up always goes to max (the game requires it)
    rankUp: boolean;               // auto rank-up: every full group of this rank's food ranks one up
    keep: number;                  // food champions of this rank that always stay (the floor)
  }>;
  rarities: string[];
  never: { locked: boolean; inTeam: boolean; guardian: boolean; gear: boolean;   // all on by default (locked: the in-game lock); guardian: in an open faction guardian slot
           masteries: boolean; bookedSkills: boolean;
           empowered: boolean;
           fusion: boolean };   // fusion: the copies a recipe names, the best first
  lastCopy: string[];           // the rarities whose last copy stays (the best copy); default Rare and up
  ignoredFusions: number[];     // fusions (by the hero type they make) the fusion rule ignores
  chickens: { keep: Record<2|3|4|5, number | null>; first: boolean };   // ITEMS, ★2–★5, the count that always stays; null = all; Feast is never used by a farm
  xpWasteMax: number;           // XP food and the last brew: the most XP one may waste, % of what she still needs; over it, lower-rank food; ★1 food never counts (free)
}

interface FarmRun {              // the run's own settings, on the Run settings card
  energy: number | null;         // the most the run spends; null = no limit
  refill: { flasks: number | null; packs: boolean; gems: number | null };   // null = no limit; what it may take when a battle cannot be paid ("Energy")
  gear: {                        // "Gear handling while farming", run-wide: drops are not per farm; a new account sells by the sellfile and upgrades nothing, a stored run that does not say sells nothing
    upgrade: { on: boolean; to: 4 | 8 | 12 | 16; bySellfile: boolean };
    sell: { on: boolean; order: "upgradeThenSell" | "sellThenUpgrade" };
  };
  stepDown: boolean;             // a battle may play a cheaper stage of the place that does the same ("Stepping down"); on for a new account, off for a stored run without it
}
```

Precedence for "may this champion be food": a relic →
never; in an app team, while that rule is on → never; a farmer or a goal champion →
never; Keep mark → never; Food
mark → yes; otherwise the rules, the in-game lock (`never.locked`, on by
default, a document without it reads as on) among them, so a Food mark beats
it like it beats rarity. The game and the rank-up and feed commands refuse
locked material, so the run unlocks (`set_hero_locks`) the locked food of a
rank-up or feed right before it sends it (`unlockFood` in `src/farm/run.tsx`);
a failed unlock makes the use wait.

Planner outputs are computed, never stored: `LevelJob`, `RankJob`,
`Bill { levelJobs, rankJobs, usedUp, shortages, totals, done }` — see "The
leveling planner".

## The cycle

The run keeps no plan between cycles: each cycle re-plans from the live
roster, limited to the confirmed `usedUp` set. A crash, a restart or a
champion locked mid-run needs no special case.

```
for the farm:
  1  re-read the champions on it (forced: level edits are invisible to the 60 s sync)
     and the event points its rules name; every ascension a goal asks for
     that is ready ("Ascension") → back to 1 after each
  2  any stop rule met → the run ends
  3  leveling: bill = planLeveling(...); do every ready rank-up (the
     champion at her rank's top, the food at her rank and done leveling to
     its "level it to"), feed the XP food that is ready, use the brews →
     back to 1 after each
     (with an event target, no more XP than its missing points: below)
  4  team = saved team, or farmers + the next LevelJobs: the goals' first,
     food in the places left ("Goals before food"); a goal champion takes
     a place whatever fill says ("Goals take a place")
     leveling and no LevelJob left → farm ends "short"
  5  team changed → open the place, write the team; else replay
  6  one battle on auto → update counters → new gear → back to 1
the run ends when the farm is done, the run's energy is spent, or the user stops
```

**XP near an event target** (`src/farm/pointsCap.ts`). One command can take a
champion to the top of the rank, so the run limits it before it is sent: the
missing points over the event's points per level-up at that rank are levels,
the XP table makes them XP, and only the brews or food that cover it go. The
nearest target counts. An XP Barrel cannot be split: it goes only where every
level it gives is needed. Where a rule cannot be judged, one brew or one food
champion goes at a time. A ready rank-up is made in any case.

Each look compares the roster with the last one and waits up to 10 s for the
event to count the levels and ranks gained. When points that are certain do
not come, no food or brews go before the next battle. A failed read of the
events is tried three times, then the run ends as failed (`noEvents`): an
event that does not read is not an event that is over.

`noPointsInRow` counts the battles after which no open
event the farm stops at had more points (`noPointsNext`, `src/farm/stop.ts`).
The battle that would end the farm gets the same 10 s for its points to arrive.
While the plan still has level-ups that score, a battle without a point is
normal and is not counted.

End reasons map onto the four endings of `docs/battle-runs.md`: every farm
done → done · Stop → you · run energy, gems → limit · a farm's loss streak, its battles without event points,
a game error, gear storage full → failed with a reason key; a farm short
of food ends that farm and the run moves on.

## The parts

### Reads, points and places

- The roster row carries `xp` (XP inside the level); `RosterChamp` adds
  `masteries` and `bookedSkills`, read off the row's mastery and skill
  lists. `toFarmChamp` takes all three. `xp` is left out of the row digest
  that keeps a champion's stat capture (`row_digest`, `store.rs`): it moves
  every battle and changes no stat.
- `api.championsRefresh(accountId, ids)` (`champions_refresh`, tool
  `champions.refresh`): the bridge's `/champions?ids=` rows go into the
  stored roster; an asked-for hero no longer held leaves it. Refused while
  the game plays another account.
- `api.eventsNow()` (`events_now`, tool `farm.events`): the running events
  that have milestones — `GameEvent` in `src/api.ts`, the bridge's `/events`
  joined with the quest states, `DataJson` and `LocalizeTitle` in
  `src-tauri/src/leveling.rs`. Each rule carries its `conditions`: every
  condition object it sets (`Hero`, `Dungeon`, `Artifact`, …) with its set
  fields, walked generically by the plugin. `farmable` = some farm could
  score: a rule pays for level-ups, rank-ups, a dungeon battle, a drop in a
  dungeon, a turn-attack fight or a campaign battle. Rewards are items and
  resources by the game's id; other prize kinds are not read.
- **Points a farm scores** (`src/farm/points.ts`, shown only): `farmScore`
  judges an event's rules against one farm — its place as the rules name it
  (`placeWhere`: region, difficulty in the rules' spelling, stage number,
  from the stage corpus) and its bill — and answers the points one battle
  scores there, the points the plan's level-ups and rank-ups score, and
  whether the farm scores at all. The ≈ battles to a milestone are the
  forecast's (`eventReach`, "The forecast" under Energy): the battle whose
  points reach it, each battle scoring at the stage it plays and the plan's
  level-ups as their XP comes in; "short" when the points stop below it with
  nothing per battle. `predictStop` does one `eventPoints` stop rule,
  `predictTarget` a picked target; `farmPointsInput` (`roster.ts`) plans a
  farm once for them. UNKNOWN (nothing shown, never a guess): a `Battle_Story` rule, a
  condition kind or field the app does not judge (a hero rule's `Level`,
  `AscendLevel`, `ActivityKind`; a condition beside `Hero` or `Dungeon`), a
  champion the roster does not know, a turn rule without a matching past
  battle. The run never adds these points: it stops on the game's tally,
  read live.
- **Points paid by drops and upgrades** are an AVERAGE:
  `gearDrops` in `stage-potions.json` (the dump's walk of the
  stage's drop table, SSOT `stageDrops`) holds the pieces one win drops and
  their share at each rank and rarity. A `Battle_DungeonReward` rule with an
  `Artifact` condition pays its points times the pieces of its rank and its
  rarity (`artifacts.ranks`, `artifacts.rarities` turn the rule's names into
  the table's numbers; a piece meets a rank rule and a rarity rule apart, the
  two taken as drawn apart). An `Artifact_Upgrade` rule pays per piece that
  reaches its `Level` on the way to the run's upgrade level, or per level
  when it names none; every new piece counts as upgraded (what the sellfile
  stops on the way is not known). A rule on an orb (`Resource`), another
  `Artifact` field, or the Event Dungeon (no static table) stays unknown.
  Artifacts and accessories count alike.
- **Points paid by turns** (`src/farm/refBattles.ts`): the formula over the turns is not worked out, so they are
  measured. A past battle counts ONLY with the very same team (its
  champions, in id order), the same gear on it (every piece's id, level and
  ascension, `gearOf`), the same stage (and so difficulty) and the same turn
  rule (`ruleOf`: two events with one table pay alike). The run keeps them
  on its record (`FarmRunFarm.refs`: normal wins and the points they brought,
  per key), attributing the points read after each battle to the team that
  played it; only a run with an event stop reads the points, so only such a
  run records. The card matches them before the start when the team is
  known (nobody fills its empty slots); without a match it says the battles
  are counted after the first one (`FarmScore.afterFirst`). In the run, one
  normal battle's points (`OneBattle.points`) are the matching references'
  average — past battles and this run's, so it moves after every battle and
  exists from the first — else the run's own average once a battle is won,
  else the estimate (`farmScore` with the stored references).
- `api.levelingNow(stageIds)` (`leveling_now`, tool `farm.leveling`): XP
  table, rank-up materials and silver, each stage's team XP, places and
  energy, chickens, brews, XP barrels, XP Boost and the forge pass's, the
  fusion recipes. `levelTables(farm, now)` and `chickensHeld(now)` in
  `src/farm/roster.ts` turn it into the planner's input — one battle's XP
  times the boosts on now (`xpBoostFactor`, the two added: assumed); the
  Farm page reads both once per account and set of places (`useGameReads`).
- **Place picker reach** (`src/farm/reach.ts`): on a campaign or dungeon
  ladder the picker offers the stages won and the next one
  (`areas.lifetimeResults`). One read of the stage results' keys plus one
  `Passed` per ladder fought on (`key_state::stages_won`); unread = whole ladders.
  No other place is offered. The Event Dungeon is offered only while its event
  runs (`areas.lifetimeResults.eventWindows`, `key_state::event_open`); a farm
  set to it cannot start while it is closed (`eventClosed`). The starred list
  follows the same rule, and so does the picker's jump to the stage open in the game (`picker_stage`).
  No starred place within reach: no menu, the picker opens at once.
- **Drops to gain** (`src/farm/potions.ts`, rule `potionsGained`): which
  ascension potions, oils, extracts, Chaos Dust and Chaos Powder a stage drops
  and how many a win gives on average is a dump of the game's drop tables
  (`docs/reference/data/stage-potions.json`, SSOT `stageDrops`), so it needs
  no game. Only those are offered; the loader and a new place drop the rest
  from the rule. The count held comes from `api.resourceIds()`, the
  chaos items' from `api.heldItems()`. **The run** shows the energy per
  drop and the total, which is the highest of them. A new farm at such a place
  (the Potion Keeps, the Sand Devil, the Phantom Shogun) leaves its empty slots empty. A farm that levels nobody skips
  `allMaxLevel`; one that runs out of food goes on with its own team
  while it has the potion rule, or while it has no goals and `allMaxLevel` is
  off (`playsOn`).
- **Super Raid** (`raidFactor` in `src/farm/roster.ts`): `farmStage` doubles
  the stage's XP and energy, so the bill, the brews and the energy budget
  follow; potion wins and event points per battle take the same factor
  (the game doubles points and rewards everywhere; a Potion Keep's Super
  Raid is two draws from the drop table). It is only the
  faster way: where ONE normal battle ends a level job
  on the team (with `goalsMet` or `allMaxLevel` on) or brings a milestone,
  the silver or the potions (`oneBattleEnds` in `src/farm/stop.ts`, by the
  farm's own average per normal battle, potions by the drop table), or where
  the run's energy has no room for two, the run plays a normal one; the
  bill's energy counts that way. Battles, time and losses never ask for a
  normal battle, so a farm that only counts battles stays on Super Raids. The run ticks
  the picker's box through `how.superRaid` and counts each battle's energy by
  the factor the recorder read off the battle's setup
  (`BattleRecord.multiplier`), because the game refuses the box on a stage
  not won yet and without the energy. "Fight again" keeps the last battle's
  factor, so a change between the two, like the first win at ×1 (once),
  opens the place again.
- **Way**: each battle starts with `how.way = farm.way ?? "auto"`; Best
  move may take longer per battle.
- **Gap**: the battle run's own, not the farm's: `keepGap` in `src/state.tsx`
  waits `battles.gap_seconds` (Settings, 5 at first) from one battle's
  start to the next, for every run (`docs/battle-runs.md`).

### The leveling planner

`src/farm/food.ts`, `src/farm/plan.ts`, tests in `src/farm/plan.test.ts`.

- `isFood(champ, settings, ctx) → { ok: true } | { ok: false; why }` with
  the precedence above; `why` is a stable key.
- `planLeveling(roster, goals, settings, tables, opts) → Bill`, greedy and
  deterministic:
  - a champion goal ★r → ★R: per rank g, a LevelJob to `maxLevelFor(g)`
    then a RankJob needing g of ★g; then a LevelJob to the goal level;
  - `need(g)`: chicken (if `first` and budget) → existing food of ★g
    (lowest rarity, then `readiness`, the XP eating her costs: what she lacks up to
    "Level it to", and on a rank that ranks up what she gained past it; a
    max-level base of such a rank last; then lowest level, lowest id) → chicken (if not `first`) → make one
    from ★g−1 food (recursive); ★1 cannot be made → shortage;
  - a hero is used once across the bill; `opts.allowed` (the confirmed
    set) restricts anything that can be used up;
  - stock goal: count existing eligible ★g food, make the rest;
  - totals from injected tables: battles, energy, silver;
  - a rank-up it cannot make (materials missing, or a material made by
    one) ends the run "short" there: the bill lists and counts no level
    the champion gains after it (`reach` in `planLeveling`), so What the
    run needs, the brews over the whole bill and `allMaxLevel`'s energy
    stop where the run does, and so does the silver: the totals count no
    rank-up the run cannot make. The rank-up and the Missing column stay. A plan that ends the run (nobody of its own plays on,
    `playsOn`) is a stop of its own in `farmNeeds`;
  - `eventPoints(bill, rules)`: the points the bill scores under one
    event's rule table (level-ups by rank, rank-ups by rank reached), so
    "this farm reaches 15,000 after ~174 battles" is computed, not guessed;
  - chickens are a count per rank (★2–★5), not heroes; ★1 has none;
  - levels per champion: a goal champion to its goal; food about to be
    ranked up to max; every other food only to its rank's `levelTo` (null =
    never in a battle place); XP food is fielded only to reach its `levelTo`, then fed. A food
    rank's `levelTo` is where Champion Training points stop paying for the
    XP: `eventPoints` shows the points the cap earns;
  - "none" on a rank keeps the champions the account HAS at that rank;
    food the bill ranks up itself is still eaten;
  - a rank's `keep` is a floor nothing eats below (a stock goal counts
    past it); chickens stay at their `keep`;
  - auto rank-up, after the goals, ★1 up: while a ticked rank's free food
    past its floor holds a base and its materials (chickens count), rank one
    up. The base: the affinity with the most brews held per base it already
    has (evenly spread without brews), then the least XP to max. What it
    makes is food of the next rank, so ranks chain;
  - `brewAdvice(bill, input)`: the brews and XP Barrels that leave the
    least energy to spend. Every champion the bill levels at the rank she
    holds (goal or food) takes whole brews of her own affinity first
    (18,750 XP; 12,500 otherwise), then other affinities' brews to the XP
    still needed, the affinity with most left first; never past the
    rank's top level, never below what always stays (Food & brews tab,
    `FoodSettings.brews`, per affinity and for barrels; empty = all). A
    barrel fills one rank to its top: it goes to the bill's jobs (any
    rank) where it adds the most XP the brews leave; one whose best job is
    a later rank waits for that rank-up; the brews are then re-planned
    without the barreled champions. Silver per brew and barrel is the
    game's (`LevelingNow.brewXp.silver`, `barrelSilver`). Energy saved =
    the XP over (XP per place per energy × the boost's factor × the farm's
    places): one battle levels every place. Leveling goals shows each goal
    champion's part with its own Brew and a Brew all for the whole plan
    (`farmBrews` in `src/farm/roster.ts`); the Run settings card's Brews (off / own
    affinity / any affinity, `FarmRun.brews.use`) has the run send it
    whenever it saves energy, re-planned after each brew and rank-up; the
    first rows are listed in the confirm dialog. A barrel only fills a
    rank whose top level is at least `FoodSettings.brews.barrelFrom` (60).
    What the run needs counts the brews of the whole bill
    (`brewAdviceAll`): `brewAdvice` at each rank, the lowest first, from
    what the ranks below left, since the run brews again after each
    rank-up. Its battles and energy are what those brews and the first
    feeds leave, played battle by battle (`playRun`, "The forecast" under
    Energy): each brew row carries the XP it adds
    (`BrewRow.gained`), never the energy saved turned back into XP (a
    battle's XP is rounded down, and the sliver read as one battle more).
    The card says so when they reach
    every goal (`FarmTake.brewsReach`). The Brew button and the run keep
    `brewAdvice` at the rank held.
    The run levels food the lowest rank first, the affinities taking
    turns (`mixAffinities`), so food leveled part way suits every brew.
  - `Bill.byRank`: per rank, the food the goals need and where it comes
    from (held, chickens, made from the rank below, missing). What it
    takes shows it as a table; a gap shows at the rank it opens, down to ★1.
- The tests (`ok(cond, what)` asserts) hold: a ★5→★6
  tree with exact counts; chickens first vs last; shortage at depth 3;
  lock / gear / team (rules on) / Keep never picked; Food mark beats the rarity rule;
  confirmed set honoured; no hero twice; two goals in order; stock goal;
  farmers excluded; food stops at its rank's `levelTo`, the one being
  ranked up goes to max; XP food without a level never fielded; same input → same bill; brew worth ×1.5 on own affinity and ÷ the boost factor under
  XP Boost; brews never below `keep`; barrels to the biggest rest, a later rank's barrel waits.

### Goals before food

A leveling goal is to be reached before the run ends, where it can be; food
need not finish first, it only waits for a place. So the places a farm leaves
empty go first to every job a goal needs, then to food (`levelOrder`,
`src/farm/plan.ts`). A goal's jobs (`LevelJob.forGoal`) are her own levels
and the levels of each base the bill ranks up to make her rank-up material;
food leveled to its rank's `levelTo` before it is eaten is not one. Each part
keeps the food order: the lowest rank first, the affinities taking turns
(`mixAffinities`). Example: one ★4 goal and three ★1 food on a farm with two
empty places: the goal takes one place every battle, the ★1 food the other
in turns, and once the goal is met all places take food. The run (step 4)
and the forecast (`playRun`) fill places the same way.

### Goals take a place

A goal champion who still needs levels at her rank (`goalSeats`,
`src/farm/roster.ts`) plays every battle, whatever **Swap in** says (Food,
Food for goals or Nobody); a masteries farm stays as it was. She takes an empty place first.
Without one, the farm's own champions step out from the last one back, as
few as the goals need (`battleTeam`): the first one always stays, because the
stage needs someone who wins it and the goals may be low. Nobody steps out for
food: food takes only the places the farm's own leave empty. With **Nobody**
the bill uses no food: a goal's rank-up takes chickens only, so it may end
`short` with `rankUpWaiting`. With **Food for goals** (`fill: "goalFood"`,
`levelFood: "goals"`) the empty places level only what the goals' rank-ups
need, under the food rules: the bases the bill ranks up into materials (to
max), and held or made food below its rank's "Level it to" before it is
eaten. No other food levels and no auto rank-up runs, so the bill, the run's
team, the used-up list and the energy hold only those. The first goal added on Nobody switches to it (`withGoals`). It is offered only
while the farm has a goal and a free place; without a goal it plays as
Nobody (`asPlayed`), and removing the last goal sets it back to Nobody. `levelPlaces` (the goals' places, or the empty
places while food fills them, whichever is more) is what the bill, the feeds,
the brews and the capped plan divide their battles by, and a farm with none
levels nobody in battle (`unplanned` on the card).

### Ascension

A champion goal may ask for an ascension (`LevelingGoal.ascension`, null =
none, the default). The app ascends her itself with potions, one step at a
time (`ascendStep`, `src/farm/plan.ts`, run in step 1 of the cycle, before
any stop rule can end the farm): only
when the step is the goal's, only once her rank allows it (an ascension is
never above her rank, none below rank `ascendFromGrade` 2), never past what
the goal's rank allows nor her type's top, and only when the account holds
every potion the step costs. Short of potions, or with costs that did not
read, the run says so once (`ascendWaiting`, with why) and goes on; such a
goal is never met, and the farm does not wait for it: `allMaxLevel` ends it,
else a farm that has nothing else left to do ends `short` with
`ascendWaiting`, as a rank-up short of food does. A goal is
met only once her ascension is reached too (`goalMet`).

What a step costs is static data on the champion's type variant (SSOT
`leveling.ascend`): `ascend_costs` (`src-tauri/src/ascend.rs`, tool
`champions.ascendCosts`) answers per base type the steps from ascension 0,
their number being her top. The **Leveling** card shows per goal the
potions its ascension still takes against those held (`ascendTotal`), and
warns when they do not cover every step. `champion_ascend` (tool
`champions.ascend`) refuses, nothing sent, a step that is not her next one,
that her rank does not allow, past her type's top, with potions short, and
while SSOT `leveling.ascend.driven` is false: the command has not yet been
driven live once. It then sends the game's ascend command and reads her back.

### Stop rules

`src/farm/stop.ts` + test: `firstMet(rules, counters, events) → StopRule |
null` and `progress(rule, …) → { now, target }` for the bars. Counters:
battles, energy spent, minutes, losses in a row, goals done. An
`eventPoints` rule whose event is gone (ended) counts as met with reason
"ended". Pure, no game.

`goalsMet` and `allMaxLevel` overlap on a farm with goals. `goalsMet` stands
while the farm has goals (`withGoals`, not removable) and waits for every
goal, its ascension included. `allMaxLevel` (`stillLeveling` = who has a job
at the rank held, a ready rank-up or an ascension the potions held pay for)
also ends a farm whose goal is short of rank-up food or potions, and waits for
the food too. The first goal turns it on; it can
be turned on whenever the farm levels anyone (a goal, or food with a free
place) and is skipped otherwise (`farmStops`). With goals and no stop
rule met, a run with nobody left to field ends `short` anyway unless the
potion rule keeps it playing (`playsOn`).

### Rank-up command

`src-tauri/src/rank_up.rs` `champion_rank_up(job, allowed)`: refuse →
command → read back, the write as SSOT `leveling.rankUp` says. Refused
(`shared/app-messages.json` `RANK_UP_*`, Rust tests assert the keys)
before anything is sent: target gone, at ★6, not her next rank, below her
rank's top level, materials plus chickens not the rank's count, a material
that is the target, listed twice, gone, outside `allowed` (the confirm
dialog's list, so app teams and Keep marks are already out), of another
rank, locked or wearing a relic, fewer chickens of the target's rank held than
asked, and silver short. Chickens go in the item's chicken array, each slot
the item's number read from the game's enum (SSOT `leveling.rankUp`). Gear a
material wears goes back to the storage first, with the equipper's own
command (`take_gear_off`): refused while the storage has no room for it, and
nothing is used up until the champion reads without gear. The command
refuses a locked champion, so the run unlocks it first. `api.championRankUp`, agent tool
`champions.rankUp`; the run calls it for each ready job (`rankUp` in
`src/farm/run.tsx`) and says `rankedUp` or `rankUpWaiting` with the reason.

### The run

`src/farm/run.tsx`, a provider like `RoutineProvider`
(`src/routineRun.tsx`), sharing the battle gate (`src/battleGate.ts`).
Battles through `startBattleRun` (`src/state.tsx`) with `times: 0` and
`onBattle`: re-read, evaluate `firstMet`, swap when a leveling place hit
max (`finishBattleRun`, reopen, `picker_select`), else `restart_place`.
Pause / Finish / Stop as `docs/battle-runs.md`. After Finish or Stop nobody
is used up and no battle starts, also where the press comes between two
battles. A run record for the Runs tab. Agent tools `farm.get`,
`farm.save`, `farm.plan` (dry run → Bill), `farm.start` (takes the
confirmed list), `farm.state`, `farm.control`.

### The page

- Page id `farm` (`src/pageIds.ts`), `NAV` entry after Routine
  (`src/App.tsx`), `src/pages/FarmPage.tsx` with `ViewTabs` Farm · Food &
  brews · Events · Runs.
- Events: the events card — per event a points bar with a tick per
  milestone, and the milestones as a row of pickable tiles (points, the
  game's picture and count of each reward — `rewardArt` in
  `src/resourceIcons.ts`, the dump's `items` and `resources` tables —
  reached, ≈ battles to get there). Events without milestones (path events)
  are listed too, with their points. Nothing is picked by default; a pick is
  stored on the run as POINTS (`FarmRun.eventGoals`, one per event): a
  milestone's, or any number typed into **Stop at**; a click on a picked
  milestone drops it. Every run adds the pick as an `eventTarget` stop rule
  to each farm that scores in its running event and names it in no rule of
  its own (`farmStops`), so the
  run card, **The run** and the run itself stop there; an event that
  is over adds nothing. A pick whose points the events' read shows reached
  is dropped from the stored run (`dropReached`, `farmsDropReached`): on the
  Farm page, in a run's reads and in the upgrade dialog. A run under way
  keeps the rules it started with. The card starts collapsed: one short tile per
  milestone (`{n}: {points}` and its rewards); **Show to scale** opens the
  line view. The Run settings card lists the picks (**Stops at**, ✕
  drops one). The page re-reads the events every 30 s while open. The
  milestones hang under a true-scale line of the event (`MilestoneTrack`):
  each tile as near under its mark as room allows, never overlapping
  (`tileSlots`, `src/farm/eventTrack.ts`), joined to it by a line; each
  says its gap to the one before. The battles are
  counted for ONE farm, named under the tiles: the farm whose stop rule
  names the event, else the first farm that scores there; no such farm, or
  an unknown count, and the tile shows none.
- A farm's **Stop when** shows, per event stop rule, the event's title, the
  milestone's number and points, the points so far and "reaches it after
  ≈N battles" — or a warning when this farm scores nothing there, or when
  its plan ends short. **The run** card says the same. Farm rows as `PickMenuRow` with `FaceStrip`,
  ticks (Ctrl-click ticks all), `RowMenu`; the Run settings card. The picked farm
  (else the first) shows its settings on the page under the list: name
  field, then the cards below. Food is the Food tab's for every farm; a
  farm has no food of its own.
- A farm: **Place and team** (the switch **Use the stage and team open in the
  game**, the place, the saved or hand-picked team; teams built for the place
  head the list, **Farm there** takes the place a team is built for),
  **Leveling** (**Swap in**, the optional goals), **Run settings**
  (Super Raid, energy, stop rules) and **The run**: Start, the numbers,
  and everyone the run may use up, scrolling inside the card (`UsedUpRows`).
  No farm yet: the Place and team card alone asks for one.
- Food: rules, chickens, the by-rank grid; the champion menu gains Food /
  Keep / Let the rules decide (also on the Champions page), and **Level
  up…** (adds a goal to a farm).
- Confirm: an `AppDialog` with the counts only (the card behind it has the
  list), both from one calculation (`farmTake`, `src/farm/take.ts`). The
  committing button is `variant="destructive"` while anything is used up.
- Running: no tab of its own. The run that plays is
  the top row of the **Runs** tab, marked Playing; a start
  opens Runs with it picked, the other tabs stay open. Start is dead while
  a run plays. Its cards are the cards of every run (see "Runs" below): the
  farm that plays shows, in its own card, "Battle n of ≈N", the energy
  against the run's budget, "≈ time left", a bar, what the app does now and
  the stop rules with their bars (`LiveFarm` in `src/farm/RunView.tsx`);
  **Champions** (each fielded champion's rank and level with a bar,
  `LiveTeam`) stands under it at its whole height. What happened draws each
  line with the faces of its champions (`FarmLog`; a face wears the rank of
  its line, by `facesAt` in `src/farm/lineWho.ts`, the one the used-up rows
  use too). The presses (`RunningPresses`, `src/runConsole.tsx`) are the run
  strip's alone, beside the tabs. Once the run ends its record is
  the newest row; nothing is left to dismiss.
- The estimates come ONLY from the run so far (`src/farm/pace.ts`): the farm's battles, the time from its start to its last
  battle, the energy spent, and what each stop rule's bar gained since the
  farm's first look (`FarmRunState.first`). Each rule gives the battles it
  still needs at that pace (battles and minutes directly, losses in a row
  none), the run's energy budget too; the fewest win. Nothing is stored and
  no plan is asked, so before the first battle there is no estimate. They
  move when a battle lands, never between. `farm.state` carries them as
  `pace`.
- The run strip (`FarmRunStrip`) stands on the tabs' own line, right of
  them, on every tab while a run plays: ● the farm · Battle n of ≈N · ≈ time
  left · pieces sold, and the run's one combined press (`RunningPresses`), its only one. It never wraps: short of room the tabs
  scroll (`ViewTabs` `trailing`). Each number holds a reserved track in
  tabular digits (`CONTROLS.farmStrip`), so a changing value moves nothing.
  A click opens Runs with the run picked.
- Waiting for an event: a farm whose stop rule, or a pick of the run, names
  an event the game lists as not started yet (`waitingEvent` in
  `src/farm/points.ts`, by `GameEvent.startsAt`) cannot start. **The run**
  card says which event it waits for and when it starts; Start is dead
  with that reason, and `farm.start` answers `eventWaiting`.
- Text: catalog `farm.*`; the terms (**used up**, **farm run**, "leveling
  goal" beside a team's goal) are in `docs/wording.md`.
- Docs: the page manual in `src/manuals/farm.ts` (`npm run gen:guide` carries it into the user guide).
- The specs on the mock hold: set up → confirm → run → history; the card
  lists exactly `usedUp`; a press never moves a control
  (`tests/playwright/optimizer-rail-holds-still.spec.ts` pattern).

### Stored shapes

`src-tauri/src/store.rs`: families `farms` (one farm) and `food_settings`
(one per account), each with ONE loader (v1), in backups, with a
checked-in fixture. A farm names heroes by id; a gone hero shows as a ghost
slot ("Champion no longer here"), never `#id`. Delete asks via `useConfirm`.

### The game's stage and team

`gameFarm` (`src/farm/gameFarm.ts`) lays the game's open team selection over
the stored farm: its stage is the place, its champions the team. With **Swap
in** on food or masteries only those who stay are farmers; level 60 stays
unless the user took the pin off (`Farm.stays`). At the Minotaur
who still lacks scrolls does not stay by default: they are the
farm's `guests`, play ahead of `scrollsFor` and leave once they have every
scroll. If nobody would stay, the strongest does (level, then masteries
learned), so somebody always fights. The app does not know whether that one wins
alone. It cannot start (`scrollsUnread`) until the scrolls of everyone without a
pin set by hand are read; a failed read is tried again. Nothing
moves meanwhile: the bill stays empty, and a champion of the team who turns out
to have every scroll keeps their row. `guests` is worked out on each read and never stored. The page polls the selection
while such a farm shows and no run plays; agent tools read it once
(`readGameFarm`). The dialog freezes the farm as it was at the press, and the
run plays that. What the game has open is never stored (`storedOf`): an edit
keeps the stored place and team, and potions asked for at another stage.

Without a stored farm, an open stage a farm can play makes one with the switch
on and **Swap in** on nobody. The first edit or start stores it. A place picked
in the app makes one with the switch off.

### Mastery scrolls

The Minotaur is farmed for masteries alone: `fitToPlace`
fixes **Swap in** to masteries there and keeps "nobody lacks masteries" on. For
a stage open in the game neither is stored, so another stage keeps its own.
Only who still lacks scrolls can be added: `useScrolls` reads everyone who
lacks a mastery, and nobody is offered until that read is in.

`scrollNeeds` (`src/farm/scrolls.ts`) counts a masteries farm until "nobody
lacks masteries": per champion and kind, the scrolls still lacking over what a
win gives on average (`stage-potions.json` `scrolls`), rounded up. A win gives
ONE champion ONE kind (SSOT `leveling._masteryScrollsComment`), so kinds and
champions add up: from none, about 155 wins at stage 15. Who counts
(`scrollIds`): the team's own champions and, with a free place, everyone on the
farm's list (`Farm.scrollsFor`), not only who plays first. The run swaps them in
in the list's order, each until they have every scroll (`masterySeekers`). A
champion in the Vault is skipped and not counted. Nothing is
counted while anyone's scrolls are unread. A stage that never gives a kind
someone lacks is warned about: the farm would not end by that rule. Losses
are not counted; a Super Raid counts as two wins. A farm whose rule is met
already, or that fields nobody, would end before its first battle: `idleWhy`
(`src/farm/roster.ts`) keeps it from starting and the card counts no battle.

### What a farm brings

**Brings** is the wins times what one gives on average (`givesAt`,
`src/farm/potions.ts`): silver, shards and the counted drops, from
`stage-potions.json`. The Event Dungeon's drops differ per event, so they are
read from the game while it is open (`stage_drops.rs`, with the stage's XP and
energy). No gear and no champions. Under it stands the silver
for selling every piece of gear those wins drop (`gearSaleAt`), by the game's
own sell prices; a silver target does not count it. The wins are those the
forecast plays ("The forecast" under Energy), each at the stage it plays and
by that stage's table, else those that the energy held, the Inbox and the
gems may pay. When an event stop is what cannot be counted (its reach is
unknown, or the farm scores nothing there), the card names the event and its
points above those numbers and says they are the held energy's, not the
target's. A silver target is counted the same way before the start; the
run goes by its own average once a battle is won.

### XP food

`feedAdvice` (`src/farm/plan.ts`) hands the bill's XP food out: goal
champions first, then champions the bill ranks up, then food that only
levels. Each takes the food that gives most while nothing is lost, then at
most one more piece, the smallest that fills the rest, if its waste stays
under `xpWasteMax` (★1 food may always waste). It never plans past the
silver held. What a feed cannot cover is left for brews and battles
(`afterFeeding`).

`brewAdvice` pours whole brews, then at most one more per champion that
passes the top level, the smallest that fills the rest, if the XP it loses
stays under `xpWasteMax` (percent of the XP needed, as for food). The energy
it saves counts only the XP used. An XP Barrel fills a rank to its top and
stays outside the limit.

While a running event pays for level-ups or rank-ups (`levelPoints`,
`src/farm/pointsCap.ts`), the brews of each of the two passes (own affinity,
then others) go one by one to the champion they score the most points on.
Levels of one rank all pay the same and cost more XP the higher they are, so
brews spread over low levels. A rank-up with all its materials, which the
brews held can reach, counts with its points shared over the XP up to it.
The order changes no energy saved. Without such an event the biggest XP need
goes first: spreading would only delay a champion wanted at max.

**0 battles** (`brewsOnly`, `src/farm/model.ts`): a Battles stop rule of 0 is
a farm without a battle. The run makes no rank-up, feeds nobody and takes no
energy; it uses the brews and XP Barrels of the plan, re-planned after each,
then ends on that rule. Another rule that is met first still ends it before.

The run feeds before brews and before the first battle (`src/farm/run.tsx`).
**The run** lists all XP food the plan could feed, and only those
champions may go. `champion_feed` (`src-tauri/src/feed.rs`, tool
`champions.feed`) reads everything again and refuses a champion outside that
list, a locked one, one with a relic, a feed where fewer would reach the top
level, and silver short. It takes gear off first, sends at most six champions
per command, the game's own slot count, and reads the target back after each.

When the run's energy limit or a Battles stop rule ends it before the plan is
done (`playRun` says so, "The forecast" under Energy), the forecast plays
the bill after only the first feeds and brews: a rank-up past the end opens
no more. **The run**, its used-up list and the start dialog then show only
what those battles do, with only the first feeds; a line names the limit.

### Energy

After a cycle decided to play, `paid` (`src/farm/run.tsx`) compares the energy
held with the battle's price. Short of it, the run takes ONE item, reads the
energy again and repeats. Nothing is taken ahead: above the account's cap the
game's own refill (20 an hour) stands still.

Which item (`src/farm/energy.ts`), from what the
settings allow:

1. what runs out within 14 days, the first to run out first;
2. the biggest pack the farm uses up whole: `energyNeeded` counts what the
   first countable stop rule (or the run's limit) still needs. With nothing to
   count by, no pack goes before a flask;
3. a flask, the first to run out first;
4. the smallest pack;
5. gems, once no item the settings allow is left, and within the run's gems.
   What the settings do not allow stays in the inbox and keeps nothing from
   being bought.

A refusal is said once and ends the taking for the run. Without the energy for
a Super Raid a normal battle plays; without any the run ends as "limit". The
game side is `crates/autopilot/src/energy.rs`, the surfaces SSOT `energy`.
`energy_claim` reads the inbox again and refuses an item that gives no energy;
`energy_buy` presses nothing unless the game's window shows gems, one flask
and a price within the limit. What was taken is the farm's `refill` tally.

#### The forecast

`farmTake` (`src/farm/take.ts`) plays the run ahead battle by battle
(`playRun`, `src/farm/forecast.ts`), deciding each battle as the run's look
does, on the bill after the feeds and brews before the first battle:

1. every ready rank-up, as the run's step 3 has it (its champion done at her
   rank, its food at the rank below and done leveling);
2. the stop rules (`firstMet`) on the counters so far: battles, energy,
   silver and drops gained, event points, who still levels, the goals done
   once nobody is left to level and nothing is short. A rule on an event
   that is over counts nothing; time, losses and battles without points
   never end it;
3. the energy limit: no battle the farm's own stage could not pay for;
4. the team: the places in `levelOrder`, the farm's own champions beside them;
5. Super Raid unless a normal battle does it: a job's rest within one normal
   battle's XP (with a goal or "nobody left to level" rule), one battle
   meeting a counting rule, or no room in the limit for two;
6. with the Run card's step down, `stepDown` on those needs and counters;
7. the stage played adds its energy, its XP to each team champion's jobs at
   her rank, its silver, drops and battle points (`StageGives.points`), each
   times the Super Raid factor. The plan's event points (`farmScore`'s plan,
   job by job) come in as each job's XP does, its levels spread over its XP,
   and a rank-up's when it is made. Points not known at a stage leave the
   event unknown from that battle on.

The run ends on the first rule met, the limit, or once nobody is left to
level unless the farm's own play on (without a plan they always play). The
plan plays on past a rule to its own end, the step down then held by the
rules not met yet; the limit and a Battles rule end both, and the bill then
is what those battles get through (`Played.capped`). Past both ends the
forecast plays on for the stop lines while the farm's stage still brings
what an unmet rule counts (event points, silver, drops, battles) or a
milestone of a running event not reached yet; a run whose end no rule
reaches has none (`run` null), and the held energy decides.

Every stop line reads these battles (`reachedAt`, `eventReach` in
`forecast.ts`): the event stop's "≈ N battles" on the Run settings card and
in the start dialog, each milestone's count on the Events tab
(`EventsTab` plays the farm once for them), a drop field's "≈ N wins", and
the energy of each drop and the silver on the card. Each is the battle the
rule is met at, the battles before it each at its stage; one met only after
the run ends adds "The run ends before that." Unknown points, or no
forecast (a masteries farm, the game's tables not read), show no count. A
masteries farm keeps `energyNeeded` with its scroll wins. `farm.plan`
answers the same (`forecastView`): the card's bill, feeds, brews, stop lines
and outlook.

The card and the start dialog say beforehand what that comes to, both from
`farmOutlook` (`src/farm/take.ts`): the battles, the energy (the played
battles', each at its stage), what they bring and their gear's sale (each
stage's own table), and by
`energyUse` (`src/farm/energy.ts`) the flasks, packs and gems the same order
takes for exactly that need, never the whole stock. When what the settings
allow does not pay for every battle, both say how many it pays for. Only a run
nothing counts shows everything it may take. The dialog warns when the count
is an estimate and no energy limit caps it, and in red when nothing ends the
run. The energy that refills by itself meanwhile is left out.

### Stepping down to a cheaper stage

With the Run settings card's `run.stepDown` (on for a new account, off for a run
stored without it, `decodeRun`), a battle may play a lower stage of the farm's place when it
costs less energy and brings everything the stop rules count just the same
(`src/farm/stepDown.ts`). The stages below are the lower stages of the place's
own list and every stage of the lower difficulties of its region
(`lowerStages`): all won, since a list is won in order and a difficulty opens
only once the one below is won to its end. Their XP, places and energy come
from ONE `api.levelingNow` read at the farm's start (static data). Not on a
masteries farm: no rule counts the Minotaur's scrolls.

Each look, after the team and the Super Raid are decided, `stepDown` takes
the cheapest lower stage (of two as cheap, more XP) that:

- takes as many champions;
- gives each team champion who still levels at least the XP they still need
  (or as much as the farm's stage);
- for each rule on event points, silver or drops, brings as much per battle,
  or meets the rule with this battle all the same. Event points per battle
  are the dungeon battle points of `farmScore`; points not known there (drops,
  turns, upgrades) never step down. Battles, time and losses count no gain.

A battle that levels nobody and meets no such rule stays on the farm's stage:
no stop rule counts the drops a stage is played for. The battle's `Next`
carries the stage and its energy, so the energy check, the tally and the
battle run use the stage played; another stage ends the battle run like a
swap, and the next one opens the new place through the door and row path
(`row_of_stage_on`, which switches a list to the stage's difficulty first).
"What happened" says each change of stage (`stage` line). The live run's
energy limits and battle count still use the farm's own stage, which can
only overcount.

The forecast before the start plays every battle the same way ("The
forecast" under Energy), so a stepped-down battle counts with the energy,
XP, silver, drops and event points of the stage it plays. The Farm page and
`farm.forecast` read the lower stages with the farm's own (`forecastStages`).

### Gear handling while farming

`src/farm/gear.ts`, one pass over the pieces that dropped DURING the run (gear
ids now minus those at the run's start; nothing older is ever touched), judged
by the sellfile SellfileCreator last sent:

- Upgrade: each new piece goes to the level picked; **Off** stands among the
  levels (stored as `on` beside `to`). With **By sellfile** on
  (a switch beside the level) only a piece the sellfile
  keeps does, judged again at +4, +8 and +12 on the way. One check a round:
  every piece below it goes to it, then the sellfile judges them all once and
  the sale follows; a piece already past it waits for its own check. The
  Gear page's Sell and upgrade walks the pieces in its panel's order. A `never upgrade` tag
  skips it. Silver running out ends the upgrades.
- Sell: the new pieces the sellfile sells, through `executeSell`, behind the
  Gear page's own guard (`splitSelection`; Rust refuses worn and locked
  pieces again right before the write). **By sellfile** does not change it.
- **By sellfile** is off and disabled while nothing is upgraded, **Order**
  unless both upgrade and sell are on. What was picked stays stored.
- Both run after every battle, the last one too, unless the user pressed
  Stop or the game broke. A pass that failed is made up by the next.
- The pass counts into the farm's `gear` tally (History). It says ONE line
  per battle in What happened (`gearBattle`), said again as the pass goes:
  every piece it handled, each with what happened to it (`PieceThen.did`:
  dropped, upgraded at the level reached, sold), worded "Dropped 2 ·
  Upgraded 1 · Sold 2" with only the parts that happened. The line keeps
  what the icon needs, so a sold piece still shows; `GearThumbs`
  (`src/farm/GearOverview.tsx`) draws each as the Gear page's thumb
  (`PieceThumb`), marked ↑ upgraded or ✕ sold (`SlotMark`), with the Gear
  page's card (`PieceCard`) on hover. The card comes from the run's gear log
  (`FarmRunState.gear` while it plays, the stored log in History), which
  keeps a sold piece whole, else the account's gear; nothing is read for
  it. Without either the icon names the piece. A record from before
  (one line per action, `gearDropped`/`gearUpgraded`/`gearSold`) is
  migrated by the runs' loader to battle lines of one action each.
- The overview (`GearOverview`, from `gearOverview` in `gearLog.ts`): every
  piece the run touched, grouped as kept, upgraded (a line says so) and
  sold, the newest 60 of each group, each thumb with the same card. The
  Dropped card shows it, playing or ended;
  `farm.state` returns it as `gear`.
- The game answers a sale before its silver is there, so the pass reads the
  silver again until it moves.

**An event that pays for upgrades** (`src/upgradeStop.ts`): `upgradeTo` goes
to the next level the event pays for, reads the event's points, and ends at
the goal. The upgrade dialog, the farm run and the tool `game.upgrade` (`stopAt`)
all go through it. Without a points goal a piece goes to its target
in one walk.

No sellfile for the account: both switches are dimmed with that reason.

### Runs

What a run did with the account, so it can be checked.
`src/farm/HistoryTab.tsx` draws it.

- The open run's cards stand in three FIXED columns, the same for every run,
  playing or ended, so picking another run moves no card:
  the run (one card per farm, named after it;
  Champions under it, each who played at their rank and level, live while it
  plays, from the record's `team` once it ended) · Dropped (what else the run brought in, the
  gear by level and its pieces, Show gear…, then the silver) · Used (the
  chickens and brews, who was used up and for whom), What happened. One card
  per question: a card that only split one subject by state is gone. The
  live row reads its record so far (`liveRecord`): the silver lines known so
  far, no Change or Held, and what dropped besides gear as of the last
  read between battles (new champions only at the end). A card with nothing
  to say is not drawn: no Used for a run that used
  nobody, no What happened for a record without lines, no Champions for one
  that kept no team. A window too narrow for three wraps to two, then one,
  in the same order (`cardGrid.minW`). The columns fill the window below the
  run list, which gives way down to `slots.farmHistoryMinH` for a playing
  run and an ended one alike, so picking another run never moves the list's
  foot. A column scrolls as one, and a card never scrolls inside one that
  scrolls: What happened under Used and The team
  take their whole height. A card alone in its column — Dropped, and What
  happened when no Used stands above it — takes the column's height and
  scrolls inside, its head pinned (Dropped's floor
  `slots.farmHistoryLastMinH`). Wrapped onto rows, the columns are one
  flow: the run's box scrolls them all, every card at its whole height
  (`RUN_COLUMNS`, a container query on the tab's width).

- The record (`FarmRunRecord`, family `farmRuns`) keeps each farm's `spent`:
  one entry per rank-up, feed and brew, with the silver it took and every
  champion as they were (kind, rank, level), because one used up is gone from
  the account. It also keeps the silver held at the start and the end; what no
  entry explains is the battles. A feed the game broke off counts the
  champions that are really gone.
- The record also keeps `log`, the lines of What happened (`FarmLine`,
  `src/farm/model.ts`), oldest first; History draws them with the same
  `FarmLog`. A line keeps who its champions were (`who`, as `ChampThen`), so a
  champion eaten a moment after the line still has her name and face there.
  A record from before the log has `log: null`.
- The record keeps `team`: every champion who played (`ChampThen`), in the
  order they first played, at the rank and level last read during the run.
  A record from before it has `team: null`.
- What else the run brought in (`src/farm/gained.ts`): `items`, the Home
  board's stock (and SSOT `stageDrops.chaosItems`) at the end less the stock at the start, plus the chickens,
  brews and barrels the run used; and `champions`, who is new on the account.
  Of the resources only the groups battles fill count: keys and tokens refill
  by the clock. Both are null on a record that did not read them. What each
  place can drop: SSOT `stageDrops`.
- The mastery scrolls (`ScrollLog`, each farm's `scrolls`): per champion, held
  and spent scrolls together now less before their first battle, so learning
  a mastery meanwhile changes nothing. Read after each battle at the Minotaur.
- The gear (`src/farm/gearLog.ts`, family `farmGear`) is every piece the
  account gained during the run, also with gear handling off, at the
  level it was kept or sold at, with the sellfile rule. It is a family of its
  own, one short row per piece: a run can bring thousands.
  `GearLogDialog.tsx` shows them in the Gear page's grid and filters,
  accessories beside the artifacts (the Gear page opens on artifacts alone).
- Runs older than `recorder.farm_history_keep_days` (60) are hidden at once
  and deleted, with their gear, when the next run is saved.
- One run, with its gear, is removed by its row's ✕ (`farmRunRemove`; the
  agent tool is `farm.removeRun`).
