<!-- The GitHub front page centres its banner, which only HTML can do; the banner image is the title. -->
<!-- markdownlint-disable MD033 MD041 -->

<p align="center">
  <img src="docs/media/banner.svg" alt="Rüstmeister: a hammer striking a brass anvil, and a herald's endless scroll of titles. For Raid: Shadow Legends." width="100%">
</p>

<p align="center">
  <b>A Windows desktop companion for Raid: Shadow Legends. It reads your account from the running game, finds the best gear for every champion, writes down every battle turn by turn, and plays the battles you ask it to.</b><br>
  Gear optimizer · battle recorder · team plans · routines · farm · arena stats · Shard Tracker · relics · agent access
</p>

<p align="center">
  <a href="#a-tour">Tour</a> ·
  <a href="#what-rüstmeister-does">Features</a> ·
  <a href="#getting-started">Getting started</a> ·
  <a href="#how-it-is-built">Architecture</a> ·
  <a href="userDocs/README.md">Manual</a> ·
  <a href="#license">License</a>
</p>

---

## Nothing changes unless you say so

Rüstmeister reads your account from the game while it runs: champions, gear,
masteries, blessings, relics, resources. Reading is all it does on its own.
Equipping, selling, upgrading and playing happen only when you click a
button that says so, and every move of gear is listed for you to confirm
first, unless you switch on equipping for a routine or an Optimizer run. There is no screen scraping and no simulated mouse: the app talks to
the game itself, so it sees exactly what the game sees.

A synced account stays on your PC and works with the game closed. Only
equipping, selling, upgrading and playing need the game.

## A tour

### Gear that fits the champion, not the average

The Optimizer finds builds for one champion or for a whole team in turn.
Weight the stats you want, set floors and caps, require or ban sets, and
score real damage of one skill against the enemy you will face, with the
aura, area bonuses, masteries, blessing and relic all counted. A queue runs
champion after champion, each one picking from what the ones above left.
**Equip** puts a build on after you confirm the moves; **Try on** puts it in
the game's Fitting Room first.

<img src="docs/media/optimizer.png" alt="The Optimizer's Results for Duchess Lilitu: twelve builds ranked by score, each with its sets and every stat beside the gain or loss against what she wears now." width="100%">

<p>
  <img src="docs/media/optimizer-stats.png" alt="The Optimizer's Stats tab: a priority slider per stat with eHP and Damage, a floor on SPD, her stats now, and what a squishy enemy has." width="32%">
  <img src="docs/media/optimizer-scenario.png" alt="The Optimizer's Scenario tab: her level and ascension, a SPD aura from the leader, the Spider's Den area, the masteries that count in this battle, and the enemy she faces." width="32%">
  <img src="docs/media/optimizer-slots.png" alt="The Optimizer's Slots and Glyphs tab: the main stats allowed per slot, SPD boots and HP% or DEF% gauntlets and chest, ascension per slot, and a glyph floor on SPD." width="32%">
</p>

### Every battle, written down

The Battle page records each battle as it happens: every turn, every
effect, the turn meter, shields, damage and healing per champion. Step
through any recorded battle, export it, or turn it into a video. **Play
ahead** lets the game itself play the next turns in a copy of the battle,
so you see where a fight is going before you commit, and **Try** picks a
different skill for the champion on turn and plays on from there. Neither
is for battles against other players.

<img src="docs/media/battle.png" alt="The Battle page during a Demon Lord battle: the team's cards with buffs, skill cooldowns and stats, the boss under poisons and debuffs, the battle's stats with damage and healing per champion, one champion opened into their skills, and the list of every turn so far." width="100%">

### Teams with a plan

A team is champions with a place, a battle plan, a goal and their saved
gear. A plan says which skill to cast when; the goal says what a result is
worth: accept it, retry it or stop. A condition line is picked from three
columns (the kind of check, what it reads, on whom) with a search across
them, and its number offers the usual values for that check. A line, a group
or a whole condition can be kept as a template, and any team adds a copy of
it from the same columns. Drag champions in from the roster, file teams in
groups, import and export them as files.

<img src="docs/media/battle-plan.png" alt="A Clan Boss team's battle plan: the team's skills on the left, the plan as numbered casts and IF / THEN / ELSE blocks whose lines read: HP %, acting champion, below, 40 %." width="100%">

### Routines

Queue battles and let them play one after another: your teams at their
places, Classic and Tag Team Arena with enemies picked from the game's own
list, keys and energy spent at Clan Boss, Faction Wars, Doom Tower, Cursed
City and Grim Forest, and Live Arena, where **Pause** hands the draft back
to you at any moment. The day's log keeps every battle each step played.
Click one to see it again, with the enemies an arena step chose from.

<img src="docs/media/routine.png" alt="The Routine page after the day's run: six steps from the Demon Lord to Doom Tower, the run's wins, losses and points per step, a Classic Arena battle opened with the enemies the step chose from, and the day's log of every battle." width="100%">

### Arena stats

Every arena battle is kept, the ones you play yourself and the attacks on
your defence too: your season, the champions on
both sides, head to head records, which enemies to avoid, and the chance
each matchup is won, learned from your own past battles. Matchups puts each
enemy champion against each of your teams, so you see which ones beat you.

<img src="docs/media/arena-stats.png" alt="Arena stats, Matchups: each enemy champion met against each of your teams, every cell the share of battles won, colored better or worse than the team's usual, and beside it the champions one team finds hardest." width="100%">

### Farm

The Farm page plays one stage over and over until its first stop rule: a
number of battles, a time, losses in a row, an event's points, or every
leveling goal met. Pick who plays, and food fills the free places. A goal
levels a champion to a rank and level, or keeps a stock of food at one rank.
After each battle the app makes the ready rank-ups, feeds XP food and swaps
a food champion at their top level for the next one. Gear that drops can be
upgraded and sold by your sellfile. Before the run starts, the app lists
every champion it will use up.

<img src="docs/media/farm.png" alt="The Farm page: a Campaign stage with one champion and room for food, a goal to rank a champion up and a food stock goal, the run settings and stop rules, and what the run needs: energy, silver, the food it uses up and the rank-ups it makes." width="100%">

### Shards, relics and everything you hold

The Shard Tracker counts your summons per shard while the game runs and
shows Mercy: the chance your next summon brings each rarity, and how many
summons are left until Mercy starts. The Relics page lists your relics
in the game's groups. Rules mark each one keep, food or sell, and one run
levels a relic and ranks it up as far as you ask, food included. Home shows
the account and everything it holds.

<p>
  <img src="docs/media/shard-tracker.png" alt="The Shard Tracker: a card per shard with a ring per rarity, the summons since the last Legendary or Epic, the chance of the next summon and of the next ten, and the last champions summoned." width="49%">
  <img src="docs/media/relics.png" alt="The Relics page: relics in the game's groups, each card with its rank, level, stats and gemstones, and one relic picked to grow to the next rank." width="49%">
</p>
<p>
  <img src="docs/media/home.png" alt="Home: the account's name, level and power, and what it holds, from shards and leveling items to arena medals, keys and ascension potions." width="49%">
  <img src="docs/media/farm-de.png" alt="The Farm page in German: every label, button and stop rule in German, with the game's own German words." width="49%">
</p>

One run takes a relic all the way. Here a rank 3 Golden Elixir aims at
rank 6, level 18. On the left the run first makes rank 3 food, a Rare ranked
up from 2 with Basalt. Then each rank up uses food relics of other rarities
(Rare, Epic, Legendary) and Basalt, with the levels in between. On the right,
Basalt of rank 4 and 5 is held back, as it is at first: the run gets to rank
4, levels it to 12 and lists the Basalt still missing.

<p>
  <img src="docs/media/relics-enough.png" alt="A rank 3 relic's side panel aimed at rank 6, level 18, with enough: seven steps, a Rare food relic ranked up from 2 to 3 with Basalt, then three rank ups paid with Rare, Epic and Legendary food relics and Basalt, the levels in between with their Starstones, and the Grow button." width="32%">
  <img src="docs/media/relics-short.png" alt="The same panel with Basalt of rank 4 and 5 held back: the run stops at rank 4, level 12, and three rank 4 and four rank 5 Basalt are listed as still needed." width="32%">
</p>

### English and German

The app speaks English and German. German uses the game client's own words
for the game's things, so a German player reads the terms they know.
Champion, skill and place names follow the language the game is set to.

### Your champions and gear, at a glance

The roster as a grid, a table with every stat column (eHP, Ignore DEF,
damage, sets, relics, masteries), or as full cards; saved filters, tags and
the game's own sort order. The Gear page groups every piece by set and
colors it by your sellfile's verdict, ticks pieces in the game's sell
screen for you (the Sell button stays yours) and upgrades a selection to a
level you pick. Its **Sell and upgrade** run sells too, once you confirmed it.

<img src="docs/media/champions.png" alt="The Champions page as a table: portrait, faction, role and every stat column, eHP included." width="100%">

<img src="docs/media/gear.png" alt="The Gear page: pieces grouped by set, each card with its main stat, substats, rolls and glyphs." width="100%">

### Agents and chat

Turn on **Agent access** and AI agents on your PC (Claude Code, Cursor,
VS Code, Codex) can drive the app through the same tools as its buttons. They
read only until you allow more, and every action in the game asks you
first. A **Chat** window brings a model of its own: one that runs on your
graphics card, or any OpenAI-shaped API.

## What Rüstmeister does

- **Account**: Syncs champions, gear, masteries, blessings, relics and resources from the running game; several accounts side by side; works with the game closed once synced
- **Champions**: Grid, table and card views, every stat column, saved filters, tags, alt forms of Mythicals, the game's own sort order
- **Gear**: Pieces by set, sellfile verdicts, sell-screen ticks that mirror your selection, upgrades to a target level, never-sell and never-upgrade tags, upgrade statistics
- **Optimizer**: Stat weights and limits, set rules with alternatives, skill damage against a named enemy, aura and area bonuses, upgrade and glyph theorycraft, a run queue that shares gear between champions and teams, run history
- **Battle**: Turn-by-turn records of every battle, play ahead in a copy of the game, damage and healing stats, videos and export
- **Teams and routines**: Battle plans, goals and retries, saved gear per team, routines across arenas, keys and energy
- **Arena stats**: Seasons, matchups, head to head, avoided enemies, win chances learned from your battles
- **Farm**: One stage over and over until a stop rule, food that levels in the free places, leveling goals, rank-ups and XP food between battles, gear upgraded and sold by your sellfile
- **Shard Tracker**: Summons counted per shard while the game runs, Mercy for every rarity, the chance of the next summon and of all you hold
- **Relics**: Relics and gemstones in the game's groups, keep, food and sell rules, one run that levels and ranks a relic up, ticks for sale in the game
- **Places**: The game's areas and stages, who fights in each round with the stats they have there, the Accuracy and Resistance you need against them, and a button that opens the stage's team selection in the game
- **Sellfile Creator**: The sell-rule editor for RSL Helper on its own page, fed with your gear
- **Agents**: Agent access for Claude Code, Cursor, VS Code and Codex with read-only as the default, and a chat window with a local or remote model
- **Your work**: Teams, configs, tags, settings and recorded battles backed up to a folder you pick; a shared folder carries them to your second PC
- **Languages**: English and German; German uses the game client's own words

## Getting started

Rüstmeister runs on Windows 10 and 11 with Raid: Shadow Legends installed
through Plarium Play. Download the installer from the
[releases page](https://github.com/Nusi42/ruestmeister/releases), start the app,
open **Home** and click **Start game**. The first start takes longer. Sign
in to the game; the **game** light at the top right turns green and the
account syncs. Already playing? Click **Attach to running game**.
The installer is not signed with a paid certificate, so Windows may warn
about an unknown publisher: click **More info**, then **Run anyway**.

The manual, page by page, is [`userDocs/README.md`](userDocs/README.md);
the same text opens from the app's **About** dialog and the **?** beside each page's name.

### Building from source

Prerequisites: Rust (stable, MSVC, installed with rustup), a .NET 6+ SDK and
Node 22.13+ or 24+. The first `npm ci` takes a few minutes: it also installs
the Sellfile Creator with its WebAssembly tools and test browsers (about
1.3 GB).

The game's pictures are not in this repository, apart from the screenshots. `npm run art:sync` takes them
out of your own installed game (it needs Python with `pip install UnityPy`, not
a running game). Without them the app works too: it cuts each picture out of
the installed game when it first shows it, or a plain symbol stands in.

The game connection compiles against libraries made from your own installed
game: install a released Rüstmeister and click **Start game** once, and the
build copies them. Without them everything but the game connection works, but
no installer can be built.

A dev start closes a running game when the game connection has to be built
anew, and it uses the same data as an installed Rüstmeister: close that one
first, and make a backup.

```sh
git clone --recurse-submodules https://github.com/Nusi42/ruestmeister.git
cd ruestmeister
npm ci
npm run art:sync        # optional: the game's pictures, from your game
npm run tauri dev       # the desktop app with hot reload
npx playwright install chromium   # once: the browser of the page tests
npm run test:e2e        # the whole UI against a mocked game
npm run release:win-dev # an installer of your own in releases/
```

Every command, the layout of the repository and the release tooling are in
[`docs/TECHNICAL.md`](docs/TECHNICAL.md); how the tests work is
[`docs/testing.md`](docs/testing.md).

## How it is built

```mermaid
flowchart LR
  subgraph app [Rüstmeister]
    ui["React UI<br/>(Tauri 2, WebView2)"]
    core["Rust core<br/>optimizer · combat formulas ·<br/>recorder · routines · backup"]
    agents["AI agents and chat<br/>(MCP tools)"]
  end
  surface[("game-surface.json<br/>every game constant, once")]
  bridge["C# game connection<br/>(BepInEx plug-in,<br/>reflection walker)"]
  game["Raid: Shadow Legends"]
  sfc["Sellfile Creator<br/>(submodule)"]
  ui -- Tauri commands --> core
  agents --> core
  core -- HTTP on localhost --> bridge
  bridge --> game
  surface -.-> core
  surface -.-> bridge
  core <--> sfc
```

The Rust core owns the account, the optimizer and the skill-formula engine
that estimates damage the way the game computes it. It reaches the game
through a small C# plug-in loaded into the game's process, which serves
requests over HTTP on the local machine. The plug-in is a generic
reflection walker: every game type, field and path it reads comes from one
file, `shared/game-surface.json`, so when the game updates, the fix is that
file, not a code hunt. Everything a button can do is also a tool in one
registry, which agents and the chat window drive under the permissions you
gave them.

Where the code lives: [`docs/TECHNICAL.md`](docs/TECHNICAL.md); how we
build here: [`CLAUDE.md`](CLAUDE.md); agent access:
[`docs/agent-access.md`](docs/agent-access.md); the gear optimizer:
[`docs/gear-optimizer-spec.md`](docs/gear-optimizer-spec.md); what is still
to come: [`docs/BACKLOG.md`](docs/BACKLOG.md).

The pictures on this page are taken on a made-up demo account against the
mocked backend with `npm run readme:media`; no real account is in them.

## License

Rüstmeister is licensed under the
[GNU Affero General Public License v3.0 or later](LICENSE): you may use,
change and share it, also commercially; if you distribute a changed Rüstmeister
or offer it to others over a network, you make its source available under
the same license. Other license terms are available from the maintainer.

Copyright (C) 2026 the Rüstmeister authors.

The license covers Rüstmeister's own code. The game's names, artwork and data
stay their owners' (see below); the vendored components in `vendor/` and
the submodules SellfileCreator and plaCast keep their own licenses, and the installer
lists every third-party component in `THIRD_PARTY_NOTICES.txt`.

Contributions are welcome under the contributor license agreement in
[`CONTRIBUTING.md`](CONTRIBUTING.md).

## Disclaimer

Rüstmeister is personal software. It is not a product of Plarium Games Ltd. and
is not affiliated with, endorsed by or supported by Plarium. "Raid: Shadow
Legends" and all related names, artwork and game data are the property of
their respective owners.

Using third-party software alongside an online game may be against that
game's terms of service; the decision to do so is yours alone. Rüstmeister comes
with no warranty of any kind, including for loss of account access, items or
progress. The full text ships beside the program as
[`DISCLAIMER.txt`](userDocs/DISCLAIMER.txt).

Security problems: see [`SECURITY.md`](SECURITY.md).
