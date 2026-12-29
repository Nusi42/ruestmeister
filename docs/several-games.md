# Several games at once

How two or more Raid clients run side by side on one PC, and how the app keeps
them apart. What is still to build is in `docs/BACKLOG.md`.

## What the game and its launcher do

- **Only the launcher refuses a second game.** Raid has no lock of its own.
  Plarium Play runs once, and will not start a game it started already.
- **A game outlives its launcher.** Close `PlariumPlay.exe` and
  `PlariumPlay.NetHost.exe` and the game plays on. A fresh launcher does not
  know it and starts another one.
- **The account is not in the game's start arguments.** They are the same for
  every account but for `-salt`. The game connects to the launcher on
  `127.0.0.1:5200` and gets its login there. A game whose launcher was closed
  has no such connection any more; what that costs over hours (the shop, a new
  login) is not known yet.
- **`-gameid=101` starts the account the launcher was last used with.** Without
  it the launcher only opens, and the account can be switched first.
- **A game started by a program that runs as administrator runs as one too.**
  An app that does not can neither inject nor close it (`injector::can_open`).

## Switching the account in Plarium Play from outside

Proven by hand, not in the app yet:

- Its page is empty to Windows' accessibility interface unless the launcher is
  started with `--force-renderer-accessibility`. Then the Play button can be
  found and pressed by name, without the mouse.
- The side bar and the account menu stay hidden there even so. The account
  button is at the bottom left; a click posted to the window
  (`Chrome_RenderWidgetHostHWND`) opens the menu.
- The other accounts are pictures only. A name shows while the REAL mouse rests
  on its picture (a posted move does not hold), and Windows' text recognition
  reads it. Click only on an exact match: the launcher may hold accounts that
  are someone else's.
- With the menu open, "add account" sits where the account button was. Check
  what is on screen before every click.

## How the app keeps them apart

- **`Games` (`src-tauri/src/games.rs`) holds one `GameLink` per game**, found
  by its account. A game stays listed after it closes, so its account's calls
  find it closed and never reach another account's game. The ports are looked
  through every 15 s for games that came up on their own.
- **A window shows one game**, and every command reaches that one: a command
  takes `games::Link`, never a managed link. A page names no game.
- **What is remembered about a fight, a run or a shadow hangs off the link**
  (`GameLink::memory`; `games::OfGame<T>` in a command), never in a `static`.
  Only what is the same in every game (names, static data) is shared.
- **Each game has its own battle recorder and summon counter** (`watch_game`).
- **An event about a game goes to the windows that show it** (`games::tell`).
  The page hears it with `listenHere`: a plain `listen` hears every window's.
- **There is one Sellfile Creator feed.** It serves the main window's game.
- **One bridge port is one game.** `/status` names the process it runs in
  (`pid`), and `GameLink::game_pid` remembers it after the bridge falls silent.
- **A start is for an account**: it adopts that
  account's game, never another's. When only another's is open, the launcher is
  opened for the user to choose, since it would start its last account.
- **Closing means one process**: `launcher::own_game` and `stop_own_game`. A
  game that cannot be told apart is never closed. A start closes the launcher
  only.
- **The payload's config is one set of files in `%TEMP%`**, so injections take
  turns (`INJECTING` in `launcher.rs`).
- **All games load one plugin file.** Replacing it closes every game, so a
  start does that only while at most one runs.

Try it without the app: `cargo run -p autopilot --example attach -- start
42791` (also `attach`, `stop`).
