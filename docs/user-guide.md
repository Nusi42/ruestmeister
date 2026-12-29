<!-- source: the user guide without its page chapters. `npm run gen:guide`
     writes userDocs/README.md from this file and fills each "manual" line
     with that page's in-app help (src/manuals/, words in the catalog). A
     fact about one page goes into its manual, never here. -->

# Rüstmeister

Rüstmeister is a desktop app for Raid: Shadow Legends on Windows. It reads your
account from the running game. Nothing in your account changes unless you
click a button that says so.

In the app, the question mark beside a page's name opens that page's help. It
is the same text as here, with pictures.

## What you need

- Windows 10 or 11.
- Raid: Shadow Legends installed through Plarium Play.
- About 500 MB of free disk space.

## First start

1. Start Rüstmeister and open **Home**.
2. Click **Start game**. The first start takes longer.
3. Sign in to the game. The **Game** light at the top right turns green.

If Raid is already open, click **Attach to running game**. The account is
synced when the game connects and every few seconds after. **Sync from
game** in the top bar reads everything again.

Rüstmeister runs once. Starting it again brings the open window to the front.

A synced account works without the game. Only equipping, selling, upgrading
and playing need it.

The app learns new and changed champions while the game is open, outside battle.
The app reads their name, affinity, faction, rarity, skills and damage.
After a game update it checks the skills of your champions again, in small steps.
It keeps what it learned. The next start knows it with the game closed.

The app shows the game's own pictures. It takes them from the files of the
game on your PC, so the game can stay closed. Pictures of new champions still
come from the open game.

## The top bar

- **Update**: shows while a newer version of the app is out. Click it to see
  the new version on Home.
- **Game**: green while connected. Click to pause every read of the game.
- **Creator**: green while gear is fed to the Sellfile Creator. Click to
  pause the feed.
- **Reading your account**: a bar with a percentage, there while the app reads
  the whole account. That is the first time and after **Sync from game**.
- **Routine**: shows once you have a routine. Green while one plays. Click
  to pause it. Click again to resume. Gray while none plays. Click to play
  the routine picked on the Routine page.
- **Optimizer**: green while a run is going. Click to pause the run.
- **Sync from game** shows the synced champions and pieces with the time
  of the last sync. Click it to read everything from the game again. It
  works only while the account shown is the one logged in to the game.
- The account button shows which account you see. Its menu lists every synced
  account. A green dot marks each account in game. It can also forget an
  account.

Click the app's name in the sidebar for **About**: version, **What's new**,
this text.

Under the pages, the sidebar shows the resources a routine spends. It
shows energy, silver, gems and Multi-Battle attempts. It shows the tokens
of the three arenas. It shows the keys of the clan bosses, the dungeons and the Abyss
Devourer.
All crypt keys show as one number. Point at one for its name. Big numbers
read short: 91.7M. Right-click one and pick **Hide** to take it away.
Right-click the resources and pick **Show all** to bring every one back.

In a narrower window the sidebar is a column of icons. It leaves the
resources out: Home shows them all. In a window as narrow as a phone, the
pages are a bar at the bottom. **More** holds the rest.

## Home

- The game card: **Start game** and **Attach to running game**.
- The account card: name, level and power.
- The resources card: energy, silver, gems, keys and the other counters.
  Basalt shows with the relic materials, one count per rank.

A newer version of the app gets a card at the top, with what is new in it.
**Install and restart** loads it. The app then closes, installs it and starts
again. It waits while a battle, a routine, a farm or the Optimizer is
running. **Later** hides the card until the next start. **Skip this
version** hides it until an even newer one is out.

The app asks before it closes the game to update the game connection.
Decline and the update waits for the next game start.

## Champions

Every champion on the account.

<!-- manual: champions -->

## Gear

Every piece on the account as a card, grouped by set.

<!-- manual: gear -->

## Relics

Your relics and gemstones, synced from the game. The game has to run.

<!-- manual: relics -->

## Teams

A team is champions with a place, a battle plan, a goal and their saved gear.

<!-- manual: teams -->

## Battle plan

A team's battle plan says what its champions cast. Its battle goal says what
the app does with the result.

<!-- manual: plan -->

### Keys

| Key | Does |
| --- | --- |
| Enter | adds a skill priority below |
| Tab, Shift+Tab | nests and unnests the skill priority |
| Alt+Up, Alt+Down | moves the skill priority or the condition line |
| Alt+Right, Alt+Left | moves the condition line in or out |
| N | puts NOT on the condition line or takes it off |
| Delete | removes it |
| Space | opens the focused condition line |
| Ctrl+C, Ctrl+X, Ctrl+V | copies, cuts and pastes the skill priority |

## Optimizer

Finds gear for a champion or for every member of a team in turn. Works
without the game.

<!-- manual: optimizer -->

## Battle

The battle as a record, written down as it happens.

<!-- manual: battle -->

## Routine

Battles in a queue. A routine is a list of steps, played one after another.

<!-- manual: routine -->

## Farm

Energy spent toward a goal. The farm is a place, a team and stop rules.

<!-- manual: farm -->

## Shard Tracker

The Shard Tracker counts your summons from each shard. The game never shows
how far along you are.

<!-- manual: summons -->

## Arena stats

The battles your arena steps played. The app adds the Classic and Tag Team
battles you played by hand and the attacks on your defence.

<!-- manual: arena -->

## Index

Every champion an account can own, to look one up. Bosses and the enemies
of a stage are not in it.

<!-- manual: index -->

## Places

The places of the game, to look one up.

<!-- manual: places -->

## Sellfile Creator

The sell-rule editor for RSL Helper, on its own page. **Show in the
sidebar** in Settings turns the page on.

<!-- manual: sfc -->

## Chat

**Chat** in the sidebar opens a second window with a model that drives the
app.

- **New chat** and **Search chats**. Per chat **Rename**, **Duplicate** and
  **Delete**.
- **Pick a model** opens the model dialog. **A model on this PC** lists
  models that run on your graphics card. **Download and load** fetches one.
  **Or an API** takes an OpenAI-shaped API: OpenAI, OpenRouter, Ollama or LM
  Studio. The key stays on this PC.
- **Focus** narrows the tools the model sees to one area.

What the chat may do follows the switches under **Agent access**.

## Agent access

Off by default. The first switch under **Agent access** opens the app to
agents on this PC. Known agents: Claude Code, Cursor, VS Code, Codex. They
read only until you allow more:

- **Change my work**: teams, configs, tags and settings. A backup undoes it.
- **Act in the game**: sell, equip, open screens, start battles. Every
  action asks you first.
- **Read the game directly**: read inside the running game.

**Copy settings for** copies what each agent needs, password included.

### Example: let an agent build a Chimera or Hydra plan

An agent can write a team's battle plan and battle goal. It tries them on
copies of a real battle and changes them until they work. Paste a request
like this one and fill in the brackets:

> My team "[team name]" plays the Chimera on [difficulty]. Build a battle
> plan and a battle goal for these trials: [for example: Ram, Lion, Viper
> Trial #2, #3]. Read the team, the champions' skills and every trial's
> text first. Start one battle at the Chimera and keep it for copies. Then
> give it up. Never accept a result: accepting spends the key. Try plans on
> copies of that battle. After each try, say which trials it finished and
> which it missed. The Chimera takes each form twice. Finish most of a
> form's trials the first time and the rest the second time. Put a note
> on every step and every rule. The note says which trial it is for. The battle goal gives a
> battle up once it can no longer finish the trials. It stops without
> accepting once all of them are done. I accept it myself. Change the gear
> only if I say so. At the end, take out every step that does not help.

For the Hydra, ask for the most damage instead of trials. A Hydra result
also spends its key only when it is accepted.

Copies cost nothing. With pre-play, a battle that cannot meet its goal is
given up early. The next battle starts at once. Plan for many tries: the
battle's luck decides which trials a plan finishes.

## Settings

Settings save as you change them. **Reset** at the top resets every setting.
It asks first. The settings stand on four tabs: **App**, **Features**,
**Battle AI** and **Lists & views**. **Search settings…** beside **Reset**
looks through all four. It shows only the cards the words are on and marks
the words where they stand.
A setting counts for every account. Only the **Tags** card is kept for each
account. Its head shows the account's name.

**Game & start**

- **How the game starts**: **Normal (default)** writes nothing to the game
  folder. The other one is for development only.
- **Game folder** and **Plarium Play**: where the game and its launcher are.
  Empty finds them.
- **Connection files**: where the game connection's files live.
- **Start the game with the app**: a running game is attached to. When a newer
  version of the app is out, the start waits up to a minute for your answer.

**Updates**: with **Look for new versions** the app looks when it starts and
every 6 hours. It sends nothing about you or your account. **Check now** looks
right then. It also shows a version you skipped.

**Language & appearance**: **Language** for the app's own text.
**Clock** and **Numbers** start **As the language**. **Clock** picks
**12-hour** or **24-hour** for every time in the app. In English, 12-hour
dates put the month first and 24-hour dates the day first. **Numbers** picks
how every number is written: 1,234.5, 1.234,5 or 1 234,5.
**Theme** picks the app's look: **Navy**, **Dusk**, **Parchment** or **Mist**.
It is on at once. The color-blind colors work in each theme. The Sellfile
Creator page and exported videos keep their own look.
**Color-blind colors** changes the colors that tell better from worse:
**Usual**, **Red-green** or **Blue-yellow**. **Hide the sidebar** never, on
the creator's page or on every page. Hover the app name to bring it back.
**Show resources in the sidebar** shows or hides the
resources under the pages. It starts off. These stay on this PC.

**Game connection**: **Connection port**. It takes effect after a restart.

**Game names** says which language the game's own names are in. Champion,
skill, gear set, effect, stat and place names follow the game's language.
The app's **Language** does not change them. The app reads the names from
the game once per language and again after a game update. Until then it
shows English names. **Read names again** reads them now.

**Sellfile Creator**: **Show in the sidebar**, **Open it simplified** (pick
a preset, get a sellfile) and **Load it at startup**. **Feed the
creator** with its **Feed port**. **Reset the creator** clears everything
the creator saved.

**Agent access**: the switches above, **Port**, **Password** with **Make a
new one** and **Chat window**. With the chat window on, **Chat** opens it
from the sidebar.

**Champion stats**: **Show eHP against** is the attacker's Ignore DEF that
eHP assumes. **ACC shown for** and **RES shown for** are the
chance the shown number is for. **Extra souls after**
is how many days back a copy's battle keeps the **Souls** view from calling a
soul extra.

**Arena**: how the arena steps learn their win chance from past battles.
**Old battles count less** halves a battle's weight after that many days.
**Learn from** stops older battles counting. The **Arena stats** page still
shows them. Outside that page, an enemy's hover and the optimizer's
**Arena** column read the battles the same way.
**New gear at** is the power change that says an enemy has new gear, 5% at
first. An enemy you avoid is then tried again at once. A win against them is
no longer remembered.
**Meta changed on** is the day the arena meta last changed, 2026-12-09 at
first. Battles before it count the share **Older battles count** sets, 25% at
first. At 0% they stop counting. Wins you remember, enemy gear and Live Arena
bans count the same way, so nothing starts over. Empty the day to count every
battle in full.
**Count test battles** lets the Siege test battles teach the win chance. When
it is off, they stay out. The **Arena stats** page takes a change when it opens
next.

**Best move**: how a BEST skill priority picks its skill cast. It looks for
none against another player. **Time per turn in PvE** is how long it may try
skill casts, from 3 s to 120 s. It counts for every aim but the most damage.
Time left over lets it look a few turns further. The Abyss Devourer has a 10 s turn clock. Best move stops 3.5 s
short of it. There it aims for the most damage. Past the time it looks
only one turn ahead: **Least depth** does not hold there. More time lets the
battle plan play the rest of each battle instead of the game's Auto. Aiming
for the fastest win, Best move keeps the skill casts it saw ahead. It plays
them without trying again while the battle goes as it saw. If time ran out
before the battle's end, it plays only the first half of them. Then it tries
again from there.

The table below counts only when Best move aims for the most damage. Each
column is one way to look for damage, with its own **Time per turn**. Two
come with the app, **Quick** and **Deep**. You can't change them. **Best
move plays by** picks the column in use. The brain's menu on the **Battle**
page picks it too. **Add a copy** beside it adds a copy of that column for
you to change. Rename your own in its heading. **In the menu** leaves a
column out of the brain's menu. **Remove** takes one of your own away. Best
move tries every skill cast of your champions one turn deep, then two, then
three. **Least depth** is how deep it always looks, even past **Time per
turn**. Each turn more takes about four times as long. **Most depth** stops
it earlier, even with time left. **Look further with** plays a few more turns
after the last one it looks at. Their damage counts too, so a buff or debuff
that pays off later still counts. **Best skill** plays your turns with the
most damaging skill cast. **Auto battle** lets the game's Auto play them.
**Look further by** says how many turns. **Rank by** picks what wins.
**Damage dealt** counts the turns looked at. **Damage by the end**
adds what the same pace would deal until the battle's turn limit. A team that
falls deals nothing more. **Casts per search** is how many skill casts Best
move plays before it looks again. With **from the end** it plays all but
that many of what it found, at least one. **Skip hopeless casts** drops skill casts
that can't catch the best one found. It can drop a buff or debuff that pays
off late. A higher number drops fewer of them. It works only with **Damage
dealt**.

**Record Best move trees** keeps, with each battle, every skill cast Best
move tried on each of its turns. **Best move trees** on the **Battle** page
opens them in their own window, one turn at a time. Each row is a skill
cast, with the casts tried after it under it. The line Best move played is
open and marked. Click another row to see its line beside the played one.
A turn aimed at the most damage shows one tab per depth. Each row says
what the cast dealt, the line so far and what the line is worth. A turn aimed at a win
shows the lines played to the battle's end and how each one ended. The
trees count toward the space your recorded battles take. They go when
their battle goes. **Look deeper for trees** makes Best move look for
damage again without **Time per turn**, one depth further. Turns then take
much longer. The trees show what the time cut off. The move played is the
same.

Below, what a battle state is worth to Best move. This part counts when it
aims for the fastest win. The app learns each weight from your recorded
battles. The weight says how much it counts. A number you enter replaces the learned one. **Use the learned
weight** goes back. **Old battles count less** and **Learn from** work as on
**Arena**.

**Champion lists**: **Show by default** (Collection, Vault, Reserve Vault)
and the view each list opens with: **Champions page**, **Champion picker**,
**Teams page**. **Tell copies apart** gives copies of one champion a number,
such as Kael II. **Reset** numbers them all again.

**Optimizer runs**: **Keep top** builds per run. **Auto-finish after**
seconds without a better build. **Processor cores** only changes speed.
**Keep history** runs. **Keep unnamed teams**.

**Enemies**: the named enemies the Optimizer offers. **Defaults** is what a
new Enemy card starts with. Unstated stats fall back to it. **Starts at**
fills it from an enemy. **Show** hides an enemy. **Remove** deletes one you
added. **Add an enemy** adds one. The three shipped enemies are fixed.

**Tags**: **Auto-tag** makes a finished run tag its best builds' pieces. 0
is off. **Never sell** and **Never upgrade** list the tags that hold a piece
back. **Manage** opens the tag editor. Tags belong to the account.

**Gear lists**: **Artifacts / Accessories** makes the Gear page's family
buttons work **Together** or **One at a time**. **Sellfile rule** shows the
rule's name on each card. **Protect saved gear** asks before a piece from a
team's saved gear is ticked for sale. **Mirror** and a farm run then never sell
such a piece. It is on at first. **Selected only keeps unticked** sets how many
seconds an unticked row stays, from 0 to 10. 0 removes it at once.

**Battles**: **Time between battles** sets the seconds from one battle's start
to the next one's start, from 0 to 600. A farm, a routine, the Battle page and
a retry all keep it. A battle that took longer starts the next one at once. It
is 5 at first.

**Backup**: see below.

## Backup and two PCs

The **Backup** card keeps your work in one folder. That is teams, configs,
presets, tags, saved filters, the sellfile, settings, history and recorded
battles. Champions and gear stay with the game.

- **Backup folder**: where your work is kept. Empty is the app's own folder.
  A shared folder (OneDrive, Dropbox, a network share) reaches your other
  PC. Set the same folder there. Changing the folder offers to move your
  work.
- **Save my work there** keeps the folder up to date. **Back up now** writes
  a backup at once.
- **Newer work waiting**: **Ask me**, **Load it automatically**
  (after a backup of now) or **Ignore it**.
- **Restore…** puts your work back from the folder, an earlier backup or a
  file. A backup of now is saved first. Dropping a backup file on the window
  asks the same.
- **Recorded battles**: **Keep them** keeps them in the backup folder. Off
  deletes them when you close the app. **Keep the last** says how many.
  **Using at most** caps the disk space. The oldest go first.
  **Forget what is gone after**: when the game no longer has a piece or
  champion, its last use stays this many days.
  **Keep what routines did for**: what each step of a routine said is
  deleted after this many days, a year at first. Arena battles stay.
  **Keep farm runs for**: a run in the Farm page's History is deleted after
  this many days, 60 at first. Its gear list goes too.

Play on one PC at a time. Whoever saves last wins. If both PCs worked since
the last handoff the newer version of each thing is kept. Older backups are
thinned. The last day is kept whole. Then one a day for two weeks. Then one
a week for two months. Then one a month.

## Several accounts at once

Two or more games can be open side by side. The app plays and reads each on
its own.

1. Open the account menu. Click the start button beside an account that is
   not in game. For one the app does not know yet, click
   **Start another account**.
2. Plarium Play closes and opens again. The games that are open go on.
3. The first time, pick the account in Plarium Play and start the game there.
   The app remembers its picture and does this step for you from then on.

When the app cannot find the account, it asks you to pick it. That happens
when its picture has changed. It also happens when two accounts have the same
picture.
To pick the account yourself every time, use **Start another account**.

When the game is open, the app shows its account. The account menu has a green
dot at each account in game.

- One window: click an account to move the window to its game.
- A window for each: the first button beside an account in game opens it
  in its own window. Both windows play and search at the same time.

While something runs in a window, that window stays with its account. The
other account then opens in its own window. If you close a window while
something runs in it, it goes on out of sight. Click its account in the menu
to bring it back. The game stays open when you close a window.

Each window has its own Sellfile Creator for its account. Agents work with the
account of the main window.

## Send an account to someone

Someone who helps you can look at your account in their own app. Open the
account menu at the top right. The arrow beside an account opens **Export**.
It saves one zip file in `Downloads\Rüstmeister`.

- **Account** and **App settings** are always in the file. That is champions,
  gear, teams, configs, tags and optimizer runs.
- **Arena record** holds the names of your enemies. Untick it to leave them
  out.
- **What happened** is a text of what the app did in the last days.
- **Recorded battles** are large. Tick them only for a problem in a battle.
- **Note**: write what is wrong and with which champion.

Access keys, chats, folder paths and your other accounts are never in the
file. Send it only to someone you trust.

To open such a file, click **Import an account…** in the same menu. You can
also drop the file on the window. The app shows what is in the file first.
**Name here** is the name the account gets in your app. Your own accounts and
settings stay as they are. An imported account is not in your backups. The
folder button beside it opens its texts and battles. On the Battle page
**Import from file…** opens such a battle. The bin removes the account and its files.

## A champion's portrait

Hover any champion's portrait for the champion card. Every card opens with
the same header: picture, element, role, name and faction. What follows
is what the app knows about the champion where the portrait stands:

- A portrait from one battle shows what that battle recorded: gear, stats,
  masteries, blessing and relic.
  A battle that kept only the sets shows empty gear slots with the sets.
  A battle that kept only stats shows the stats.
- In a running battle, the board shows each champion as the battle began.
  The turn order shows them as they are now.
- Where the portrait belongs to one of your teams, the card shows the team's
  saved gear beside the gear now. Once the champion wears the saved gear,
  the card shows the gear now only.
- A routine step shows the gear its champions fight in. A step that puts
  saved gear on shows the saved gear beside the gear now. A step that keeps
  the gear shows the gear now.
- An enemy in the arena shows the average of that champion over all your
  battles. A battle joins it a day after it was played. A Live Arena portrait counts Live Arena battles only. In a group of
  champions, each value that differs also shows the usual one. A row for
  one build shows that build only. The card shows the days of the first
  and the last of those battles.
- A saved arena battle of the last day shows the arena's average. So does one
  that kept no numbers.
- A stage's champion shows as the stage has them.
- Anyone else shows the header only.

Words about where the portrait stands sit above the card. Right-click a portrait
of your own for its menu.

## One gesture for "all of them"

Ctrl-click a control that has siblings. Every sibling gets the same state.
A right-click opens its menu with **This one** and **All of them**. Set
headers, run-queue ticks, stat pickers and filter rows do this. The hover
says so.

## Names

A new team, group, saved filter, config, routine, tag, enemy or named
condition gets a made-up name at once. The die in its name field rolls
another. Its words fit the thing: a saved filter is a "Sieve", a routine
"Rounds". Some rolls are silly on purpose. The field glows for those. A
rare one ends in ㊷. The ✕ empties the field for a name of your own.

## Where your files are

| What | Where |
| --- | --- |
| Settings | `%APPDATA%\ruestmeister\config.toml` |
| Account data, recorded battles, champions and names learned from the game | `%APPDATA%\ruestmeister\` |
| The program itself | `%LOCALAPPDATA%\Rüstmeister\` |
| Game connection files | `%LOCALAPPDATA%\ruestmeister\bridge-runtime\` |
| Pictures from the game | `%LOCALAPPDATA%\ruestmeister\pictures\` |
| Chats | `%APPDATA%\ruestmeister\chats\` |
| Window data, downloaded chat models | `%LOCALAPPDATA%\ruestmeister-webview\` |
| Exported videos and accounts | `Downloads\Rüstmeister\` |
| Files of imported accounts | `%APPDATA%\ruestmeister\imported\` |

Uninstalling removes the program. Delete the folders above to remove your
work too.

## If something does not work

- The **Game** light stays red: close Raid completely and click **Start
  game** again.
- Raid opens on an offer or ad: close it in the game. The app waits.
- Something looks stale: the game is on a loading screen. Wait for it.
- Which version do I have: click the app's name at the top of the sidebar.

## What this is

Rüstmeister is personal software. It is not a Plarium product and Plarium has
not endorsed it. It comes with no warranty. See `DISCLAIMER.txt` beside the
program.
