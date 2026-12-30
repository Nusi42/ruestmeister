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

What `src-tauri/src/launcher_page.rs` builds on:

- **The open launcher takes the start command.** Called again with
  `-gameid=101`, it starts the account it shows. So the app never presses its
  Play button, whose word depends on the language. Never close it between the
  switch and the start: it saves the switch seconds later, and would start the
  account before.
- Windows' accessibility interface does not show the side bar or the account
  menu. The account button is at the bottom left; a click posted to the window
  (`Chrome_RenderWidgetHostHWND`) opens the menu.
- The other accounts are profile pictures only. A name shows while the REAL
  mouse rests on one (a posted move does not hold), so the app goes by the
  picture and leaves the mouse alone. Click only on a single clear match: the
  launcher may hold accounts that are someone else's.
- The launcher draws its whole page smaller in a narrow window: 0.8 below
  about 1280 wide (at 100 % scale), 0.9 below about 1440, else 1. The window it
  first opens is of the smallest step. The dark theme changes neither the places nor the dot's green. Check
  after a launcher update: the ignored test `live_launcher` in the same file.
- With the menu open, "add account" sits where the account button was. The
  green dot on the signed-in account's picture tells the two apart: without it
  in that corner, nothing is clicked.
- **All of it works while the PC is locked**: the launcher still draws and takes
  posted clicks, and the game starts and logs in. Not tried: a PC that sleeps.
- A launcher that started a game refuses to switch while that game runs. One
  opened afterwards does not.

## How the app keeps them apart

- **`Games` (`src-tauri/src/games.rs`) holds one `GameLink` per game**, found
  by its account. A game stays listed after it closes, so its account's calls
  find it closed and never reach another account's game. The ports are looked
  through every 15 s for games that came up on their own.
- **A window shows one game**, and every command reaches that one: a command
  takes `games::Link`, never a managed link. A page names no game.
- **An account is in one window at a time** (`account_windows.rs`): the main
  one, or one labelled `ACCOUNT_WINDOW` and a number. `account_show` moves the
  calling window to another game, or brings up the window that has it.
- **A window that plays keeps its game.** A routine, a farm run or a search
  lives in its window's page (`BusyKeeper` tells Rust), so another account
  then opens in its own window, and closing the busy one only hides it. Hidden
  windows keep their timers (`BROWSER_ARGS`). A run set to shut the PC down at
  its end leaves it on while another window is busy (`shutdownAtEnd`). The app quits with the last
  window in sight, unless another one still plays: that one comes up.
- **What the app does once is the main window's** (`isMainWindow`): agent
  calls, updates, the bridge check, the game's automatic start, the first
  start's questions. Closing it hides it while another
  window is open.
- **A page reads the account again when its window's port changes**
  (`BridgeHealth`'s `port`), and forgets what it read of the game before.
- **Settings and the language are one for all windows.** Each window holds a
  copy: `CONFIG_SAVED_EVENT` has all of them read the settings again, and the
  language arrives by the browser's own `storage` event (`onOtherWindow`).
- **A search belongs to its window** (`games::OfWindow<OptimizerState>`), and
  so do its events.
- **What is remembered about a fight, a run or a shadow hangs off the link**
  (`GameLink::memory`; `games::OfGame<T>` in a command), never in a `static`.
  Only what is the same in every game (names, static data) is shared.
- **Each game has its own battle recorder and summon counter** (`watch_game`).
- **An event about a game goes to the windows that show it** (`games::tell`).
  The page hears it with `listenHere`: a plain `listen` hears every window's.
- **One Sellfile Creator feed serves every creator**, each the account it asks
  for: from that account's game while it is open, else from the store. A
  creator that names no account gets the main window's game. Each window frames
  its own creator on the account it shows. A selection carries its account, and
  only the window showing that account takes it (Mirror sells what it names).
  All creators share one storage, so a reset clears and rebuilds every
  window's (`sfc_reset`).
- **One bridge port is one game.** `/status` names the process it runs in
  (`pid`), and `GameLink::game_pid` remembers it after the bridge falls silent.
- **A start is for an account**: it adopts that
  account's game, never another's. Beside other games it goes through
  `account_start.rs`: the launcher opens again, is switched to the account,
  and starts it. Where the app does not know the account's picture there,
  or cannot find it, the user chooses and presses Play, and the app waits for
  the game. Then it looks who logged in; another account's game stays open and is
  shown as what it is.
- **An account's picture in Plarium Play is learned, never asked for**: while
  the user chooses, the app looks at the picture shown until the game starts
  (`launcher-pictures.json` in the app data folder: it is this PC's launcher,
  so it is in no backup). Two accounts with one picture are left to the user.
- **Closing means one process**: `launcher::own_game` and `stop_own_game`. A
  game that cannot be told apart is never closed. A start closes the launcher
  only.
- **The payload's config is one set of files in `%TEMP%`**, so injections take
  turns (`INJECTING` in `launcher.rs`).
- **All games load one plugin file.** Replacing it closes every game, so a
  start does that only while at most one runs, and never while that one is
  another account's (`games::may_close_for`). The app's own copy may then be
  another version than the installed one, so the payload keeps the app's folder
  out of the runtime's search paths.

Try it without the app: `cargo run -p autopilot --example attach -- start
42791` (also `attach`, `stop`).
