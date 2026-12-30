mod account_start;
mod account_windows;
mod accountfile;
mod agent;
mod app_events;
mod ascend;
mod boardfeatures;
mod brew_up;
mod damage;
mod dropfile;
mod feed;
mod fightarchive;
mod filepick;
mod game_names;
mod games;
mod hero_lock;
#[cfg(windows)]
mod launcher_page;
mod learned;
mod leveling;
mod migrations;
mod model3d;
mod modules;
mod optimizer_cmd;
mod pace_window;
mod pictures;
mod profile;
mod rank_up;
#[cfg(test)]
mod recorder_cost_tests;
mod relics;
mod roster;
mod runner;
mod search_tree;
mod sellfile_shelf;
mod session_once;
mod sfc_reset;
#[cfg(windows)]
mod shutdown;
mod souls;
mod stage_drops;
/// Public for the headless tools (`examples/sync.rs`) — the app and the
/// tools share ONE sync implementation.
pub mod store;
mod stored_file;
mod summons;
mod takeover;
mod teamfile;
mod trackers;
mod updates;
mod usage;
#[cfg(windows)]
mod window_shot;
mod zpack;

use crate::app_events::{
    CONFIG_SAVED_EVENT, FIGHT_CHANGED_EVENT, SFC_RESET_EVENT, SFC_SELECT_EVENT, SFC_SELLFILE_EVENT,
};
use agent::MAIN_WINDOW;
use appconfig::{app_messages, err_msg, UiMsg, ICON_KIND_ART};
use gamelink::GameLink;
use serde::Serialize;
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};
use tauri_plugin_log::{RotationStrategy, Target, TargetKind, TimezoneStrategy};

/// UI-facing health snapshot of the in-game bridge.
#[derive(Debug, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
enum BridgeHealth {
    /// Bridge unreachable — game not running or plugin not attached.
    Offline {
        /// A MESSAGE, not a sentence: this reaches the Home screen, and the
        /// transport's own `error sending request for url …` was reaching it
        /// in English with a URL in it. The reason still goes to the log.
        detail: UiMsg,
    },
    Online {
        logged_in: bool,
        scene: String,
        /// One port is one game: the page reads the account again when its
        /// window shows another.
        port: Option<u16>,
    },
}

/// Remembers the last probe outcome so only state *transitions* are
/// logged, not one line per poll tick.
#[derive(Default)]
struct BridgeWatch {
    last_online: Mutex<Option<bool>>,
}

#[tauri::command]
async fn bridge_health(
    link: games::Link,
    watch: games::OfGame<BridgeWatch>,
    cfg: State<'_, ConfigState>,
) -> Result<BridgeHealth, String> {
    let outcome = link.status().await;
    let online = outcome.is_ok();
    let previous = watch.last_online.lock().unwrap().replace(online);
    if previous != Some(online) {
        match &outcome {
            Ok(s) => log::info!(
                "bridge online at {}: scene={} logged_in={}",
                link.base_url(),
                s.scene,
                s.logged_in
            ),
            Err(e) => log::info!("bridge offline ({}): {e}", link.base_url()),
        }
    }
    Ok(match outcome {
        Ok(status) => BridgeHealth::Online {
            logged_in: status.logged_in,
            scene: status.scene,
            port: link.port(),
        },
        // Offline is usually "no game". When the port is owned by something
        // that is NOT our bridge, say so — a port clash is otherwise
        // indistinguishable from a missing game and near-impossible to
        // diagnose from the UI.
        // `err` itself is NOT carried to the screen: it is a transport error
        // whose text is an English sentence with a URL in it, which no user
        // can act on and no catalog can translate. It is logged above, where
        // a bug report can still find it.
        Err(_) => BridgeHealth::Offline {
            detail: match bridge_port(&cfg) {
                Some(port)
                    if gamelink::ports::occupant(port).await
                        == gamelink::ports::Occupant::Foreign =>
                {
                    UiMsg::new(app_messages::BRIDGE_PORT_TAKEN).with("port", port)
                }
                _ => UiMsg::new(app_messages::BRIDGE_UNREACHABLE),
            },
        },
    })
}

/// The bridge port the app is currently configured for.
fn bridge_port(cfg: &State<'_, ConfigState>) -> Option<u16> {
    cfg.config.lock().ok().map(|c| c.ports.bridge)
}

/// Current account resources (energy, silver, gems, keys, …), keyed by the
/// game's internal resource names.
#[tauri::command]
async fn resource_snapshot(
    link: games::Link,
) -> Result<std::collections::BTreeMap<String, f64>, String> {
    link.resources().await.map_err(appconfig::link_rejection)
}

/// The account's resources keyed by the GAME'S resource ids — the keys its
/// own icon and name lookups take (docs/reference/data/resource-icons.json),
/// read off the Resources object's raw dictionary. The Home board reads this;
/// everything that prices a run keeps [`resource_snapshot`]'s property names.
pub(crate) async fn resource_ids_of(
    link: &GameLink,
) -> Result<std::collections::BTreeMap<String, f64>, String> {
    let path = gamelink::surface::surface().raw_values_path();
    let entries = link.inspect_entries(&path).await.map_err(appconfig::link_rejection)?;
    Ok(entries.into_iter().filter_map(|(k, v)| v.as_f64().map(|v| (k, v))).collect())
}

/// READ — the account's resources keyed by the game's resource ids
/// ([`resource_ids_of`]): one bridge read. A Faction Wars leg checks a
/// crypt's keys with it before each battle.
#[tauri::command]
async fn resource_ids(
    link: games::Link,
) -> Result<std::collections::BTreeMap<String, f64>, String> {
    resource_ids_of(&link).await
}

/// The account's summoning shards by kind (the game's `ShardTypeId` names) —
/// their own list, since shards are not resources — plus the black-market
/// items the board shows, by item name: the summon currencies (Prism
/// Crystals, the Shards group), the leveling items (brews, the XP Barrel,
/// chickens; Home draws them as their own group) and Basalt (with the relic
/// materials).
async fn shard_counts(link: &GameLink) -> Result<std::collections::BTreeMap<String, f64>, String> {
    let s = &gamelink::surface::surface().shards;
    let items = link.inspect_items(&s.list_path).await.map_err(appconfig::link_rejection)?;
    let mut out: std::collections::BTreeMap<String, f64> = items
        .iter()
        .filter_map(|i| {
            let kind = i.get(&s.type_field)?.as_str()?.to_owned();
            Some((kind, i.get(&s.count_field)?.as_f64()?))
        })
        .collect();
    let l = &gamelink::surface::surface().leveling;
    let shown = s
        .summon_items
        .iter()
        .chain(l.brew_items.values())
        .chain(std::iter::once(&l.xp_barrel_item))
        .chain(l.chicken_items.values())
        .chain(relics::basalt_items());
    for id in shown {
        // A lost bridge is an error, not a tile quietly gone.
        if let Some(count) = link.held_item(id).await.map_err(appconfig::link_rejection)? {
            out.insert(id.clone(), count as f64);
        }
    }
    Ok(out)
}

/// Home's board: who the account is and everything it holds, as last read.
/// Kept per account ([`store::BOARD_FAMILY`]) so Home shows it before the
/// game connects, and for an account the game is not running.
#[derive(Serialize, serde::Deserialize)]
struct AccountBoard {
    account: AccountView,
    resources: std::collections::BTreeMap<String, f64>,
    shards: std::collections::BTreeMap<String, f64>,
    /// When the game was asked.
    read_ms: i64,
}

/// Reads the board from the game and keeps it under the account it came
/// from — the game's own id, not the one the app views, so an in-game
/// account switch can never file one account's counters under another.
#[tauri::command]
async fn account_board(
    link: games::Link,
    store: State<'_, store::Store>,
) -> Result<AccountBoard, String> {
    let (account, resources, shards) = tokio::try_join!(
        async { read_account_view(&link).await.map_err(appconfig::link_rejection) },
        resource_ids_of(&link),
        shard_counts(&link),
    )?;
    let board = AccountBoard { account, resources, shards, read_ms: store::now_ms() };
    if let Some(id) = &board.account.social_id {
        let json = serde_json::to_string(&board).map_err(appconfig::internal)?;
        if let Err(e) = store.put_family(id, store::BOARD_FAMILY, &json) {
            log::warn!("home board not kept: {e}");
        }
    }
    Ok(board)
}

/// The board as last read for `account_id`, or None when it never was.
#[tauri::command]
fn stored_account_board(
    store: State<'_, store::Store>,
    account_id: String,
) -> Option<AccountBoard> {
    serde_json::from_value(store.family_value(&account_id, store::BOARD_FAMILY)).ok()
}

/// Per-install configuration (paths, launch mode, account) + where it lives.
/// Crate-visible: the optimizer command reads the CPU-count setting from it.
/// The config is SHARED (`Arc`) with the battle recorder loop, which reads
/// its fight cap live at every new fight rather than once at boot — a
/// lowered "Keep the last" applies to the next fight, not the next app start.
pub(crate) struct ConfigState {
    path: std::path::PathBuf,
    pub(crate) config: std::sync::Arc<Mutex<appconfig::Config>>,
}

/// The checkout this binary was compiled in, for the dev fallbacks below
/// (`src-tauri`'s parent). A release build has none: the path would name the
/// build machine in a file every user downloads (docs/releasing.md, "No
/// build-machine paths"), and an installed app finds everything bundled.
#[cfg(debug_assertions)]
fn dev_repo_root() -> Option<std::path::PathBuf> {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).parent().map(Into::into)
}

#[cfg(not(debug_assertions))]
fn dev_repo_root() -> Option<std::path::PathBuf> {
    None
}

/// Assembles the injection parameters. In a release build the payload + loader
/// ship bundled under `resources/`; in `tauri dev` nothing is bundled, so fall
/// back to the cargo build outputs — the payload next to the running exe
/// (`<target>/debug`), the loader shim in `clrhost-loader/out` at the repo root.
fn build_inject_config(
    app: &tauri::AppHandle,
    config: &appconfig::Config,
) -> Result<autopilot::launcher::InjectConfig, String> {
    use std::path::PathBuf;
    use tauri::path::BaseDirectory;
    use tauri::Manager;

    // The bundled (release) location, only if it actually exists.
    let bundled = |file: &str| -> Option<PathBuf> {
        app.path()
            .resolve(format!("resources/{file}"), BaseDirectory::Resource)
            .ok()
            .filter(|p| p.exists())
    };
    let exe_dir = std::env::current_exe().ok().and_then(|p| p.parent().map(|d| d.to_path_buf()));
    let repo_root = dev_repo_root();
    let existing = |p: PathBuf| -> Option<PathBuf> { p.exists().then_some(p) };

    let payload_dll = bundled("ruestmeister_Payload.dll")
        .or_else(|| exe_dir.as_ref().and_then(|d| existing(d.join("ruestmeister_Payload.dll"))))
        .ok_or_else(|| {
            "ruestmeister_Payload.dll not found. In dev, build it once with \
             `npm run bridge:inject` (or `cargo build -p clrhost-payload`)."
                .to_string()
        })?;
    let loader_dll = bundled("ruestmeister_Loader.dll")
        .or_else(|| {
            repo_root
                .as_ref()
                .and_then(|r| existing(r.join("clrhost-loader/out/ruestmeister_Loader.dll")))
        })
        .ok_or_else(|| {
            "ruestmeister_Loader.dll not found. In dev, build it once with \
             `npm run bridge:inject`."
                .to_string()
        })?;
    let loader_dir = loader_dll
        .parent()
        .ok_or_else(|| appconfig::internal("loader dll has no parent dir"))?
        .to_path_buf();
    let game_dir =
        config.effective_game_dir().ok_or_else(|| err_msg(app_messages::GAME_FOLDER_UNSET))?;

    Ok(autopilot::launcher::InjectConfig {
        payload_dll,
        loader_dir,
        bundle_dir: config.effective_bundle_dir(),
        game_dir,
        launcher_exe: config.effective_launcher_exe(),
        bridge_port: config.ports.bridge,
    })
}

/// Points the injection and `window` at the game `door` leads to, and answers
/// that game's link.
///
/// `Door::Bridge` adopts a bridge that is already listening: a game can outlive
/// the app, on a port this run would not have picked. `Door::New` reserves a
/// free port, preferring the configured one: a clash with some other program on
/// a user's machine then costs a neighbouring port instead of a bridge that
/// silently never comes up. The port is picked BEFORE a new game is listed: a
/// link on a running game's port would record that game twice.
fn enter(
    app: &tauri::AppHandle,
    window: &str,
    account: Option<&str>,
    open: &[games::OpenGame],
    door: games::Door,
    inject: &mut autopilot::launcher::InjectConfig,
) -> Result<GameLink, String> {
    let preferred = inject.bridge_port;
    let games = app.state::<games::Games>();
    let (port, link) = match door {
        games::Door::Bridge(running) => {
            if running != preferred {
                log::info!("found a running bridge on {running} (configured {preferred})");
            }
            (running, games.at_port(running))
        }
        games::Door::New | games::Door::Choose => {
            let (link, cfg) = link_for_start(app, window, account, open, inject)?;
            *inject = cfg;
            show_game(app, window, &link);
            return Ok(link);
        }
    };
    let link = link.unwrap_or_else(|| games::add(app, port));
    inject.bridge_port = port;
    link.set_port(port);
    show_game(app, window, &link);
    Ok(link)
}

/// The link a new game for `account` gets, and the injection on its free port.
pub(crate) fn link_for_start(
    app: &tauri::AppHandle,
    window: &str,
    account: Option<&str>,
    open: &[games::OpenGame],
    inject: &autopilot::launcher::InjectConfig,
) -> Result<(GameLink, autopilot::launcher::InjectConfig), String> {
    let preferred = inject.bridge_port;
    let games = app.state::<games::Games>();
    let link = games.link_to_start(window, account, open);
    let kept = games.ports_but(link.as_ref());
    let port = gamelink::ports::pick_free(preferred, &kept).ok_or_else(|| {
        UiMsg::new(app_messages::NO_FREE_PORT)
            .with("from", preferred)
            .with("to", preferred.saturating_add(gamelink::ports::RANGE - 1))
            .into_rejection()
    })?;
    if port != preferred {
        log::info!("bridge port {preferred} is taken — using {port} instead");
    }
    let link = link.unwrap_or_else(|| games::add(app, port));
    link.set_port(port);
    Ok((link, autopilot::launcher::InjectConfig { bridge_port: port, ..inject.clone() }))
}

/// Makes `window` show `link`'s game. The creator's feed follows the main
/// window.
fn show_game(app: &tauri::AppHandle, window: &str, link: &GameLink) {
    app.state::<games::Games>().show(window, link);
}

/// Starts what runs beside every game: its summon counter and its battle
/// recorder.
pub(crate) fn watch_game(app: &tauri::AppHandle, link: &GameLink) {
    let battle = link.memory::<BattleFlag>();
    tauri::async_runtime::spawn(summons::watch_loop(link.clone(), app.clone(), battle.clone()));
    tauri::async_runtime::spawn(battle_recorder_loop(
        link.clone(),
        link.memory::<RecorderStore>().0.clone(),
        app.state::<ConfigState>().config.clone(),
        app.state::<std::sync::Arc<IconCache>>().inner().clone(),
        app.clone(),
        // `None` (no app-data dir) means no archive: a capture must never
        // fail a fight.
        app.state::<FightArchive>().get(),
        battle,
    ));
}

/// Every running game, with its port and the account logged into it.
#[tauri::command]
async fn games_open(
    app: tauri::AppHandle,
    link: games::Link,
    cfg: State<'_, ConfigState>,
) -> Result<Vec<games::OpenGame>, String> {
    let preferred = cfg.config.lock().unwrap().ports.bridge;
    Ok(games::look(&app, &link, preferred).await)
}

/// Brings the game up (cold-starting the launcher chain if needed) and returns
/// once the bridge answers. Honours the configured launch mode: **inject** (the
/// default, and the only mode in release builds) or the dev-only **doorstop**.
#[tauri::command]
async fn game_launch(
    app: tauri::AppHandle,
    window: tauri::Webview,
    link: games::Link,
    cfg: State<'_, ConfigState>,
    account: Option<String>,
) -> Result<autopilot::launcher::LaunchOutcome, String> {
    let config = cfg.config.lock().unwrap().clone();
    match config.effective_launch_mode() {
        appconfig::LaunchMode::Inject => {
            // Ours goes in place, even over another checkout's newer one: the
            // game is (re)started here and takes the plugin it finds.
            // Replacing it closes EVERY game (they share the file), so with
            // more than one open, or another account's, it only happens when
            // the file is free.
            let mut open = games::look(&app, &link, config.ports.bridge).await;
            let may_close = autopilot::launcher::running_games().len() <= 1
                && games::may_close_for(&open, account.as_deref());
            refresh_bundle(&app, &config, true, may_close).await;
            let mut inject_cfg = build_inject_config(&app, &config)?;
            if may_close && !open.is_empty() {
                // The refresh may have closed it.
                open = games::look(&app, &link, inject_cfg.bridge_port).await;
            }
            let door =
                games::door_to_start(&open, account.as_deref(), autopilot::launcher::can_attach());
            if door == games::Door::Choose {
                return start_beside(&app, window.label(), account.as_deref()).await;
            }
            let link =
                enter(&app, window.label(), account.as_deref(), &open, door, &mut inject_cfg)?;
            let _starting = games::Starting::new(&link);
            autopilot::launcher::ensure_game_running_injected(&link, &inject_cfg)
                .await
                .map_err(|e| e.rejection())
        }
        appconfig::LaunchMode::Doorstop => {
            autopilot::launcher::ensure_game_running(&link, &config.effective_launcher_exe())
                .await
                .map_err(|e| e.rejection())
        }
    }
}

/// Starts `account`'s game beside the others and makes `window` show it.
async fn start_beside(
    app: &tauri::AppHandle,
    window: &str,
    account: Option<&str>,
) -> Result<autopilot::launcher::LaunchOutcome, String> {
    let since = std::time::Instant::now();
    let Some((link, _)) = account_start::start(app, window, account).await? else {
        return Err(err_msg(app_messages::START_STOPPED));
    };
    show_game(app, window, &link);
    Ok(autopilot::launcher::LaunchOutcome::Started { seconds: since.elapsed().as_secs() })
}

/// Makes sure the bundle carries THIS app's bridge before an injection: a
/// fast no-op when it does. A failure is a warning, since the bundle there may
/// still work.
pub(crate) async fn refresh_bundle(
    app: &tauri::AppHandle,
    config: &appconfig::Config,
    over_newer: bool,
    may_close: bool,
) {
    let kit = match bridge_kit(app) {
        Ok(kit) => kit,
        Err(e) => return log::warn!("bundled bridge kit unavailable (going on anyway): {e}"),
    };
    let dir = config.effective_bundle_dir();
    if let Err(e) = autopilot::setup::install_bridge_bundle(dir, kit, over_newer, may_close).await {
        log::warn!("bridge bundle refresh failed (going on anyway): {e}");
    }
}

/// Shuts the PC down now: a routine or a farm set to shut down when it ends
/// (`shutdownOn`), after its last question timed out or was answered yes.
/// `force_if_locked` is its `shutdownLocked` (`shutdown::shut_down`).
#[tauri::command]
fn shutdown_pc(force_if_locked: bool) -> Result<(), String> {
    #[cfg(windows)]
    return shutdown::shut_down(force_if_locked).map_err(shutdown::refusal);
    #[cfg(not(windows))]
    {
        let _ = force_if_locked;
        Err(appconfig::internal("shutting down the PC is a Windows-only route"))
    }
}

/// WRITE PATH — CLOSES the game and starts it again with the bridge: Stop at
/// the Demon Lord (docs/battle-runs.md). Win, lose or give up, a Demon Lord
/// battle that ENDS takes its key; one cut short by closing the game does
/// not (account owner, MEMORY.md). The next login may ask whether to report
/// the unfinished battle — it is answered No; the report and support
/// buttons are never pressed (`message_box`'s forbidden list).
#[tauri::command]
async fn game_restart(
    app: tauri::AppHandle,
    window: tauri::Webview,
    link: games::Link,
    cfg: State<'_, ConfigState>,
) -> Result<autopilot::launcher::LaunchOutcome, String> {
    autopilot::launcher::stop_own_game(&link).await.map_err(|e| e.rejection())?;
    // The launcher starts the account it was last used with, and the start
    // below adopts any bridge it finds: with another game open, both could put
    // this session on the other account.
    let outcome = if autopilot::launcher::game_is_running() {
        let account = games::account_of(&link);
        start_beside(&app, window.label(), account.as_deref()).await?
    } else {
        game_launch(app, window, link.clone(), cfg, None).await?
    };
    for _ in 0..UNFINISHED_BOX_TRIES {
        match autopilot::message_box::decline_forbidden_offer(&link).await {
            Ok(Some(label)) => {
                log::info!("after the restart: answered the game's question with \"{label}\"");
                break;
            }
            Ok(None) => {}
            Err(e) => {
                log::warn!("after the restart: a box the app will not answer ({e})");
                break;
            }
        }
        tokio::time::sleep(std::time::Duration::from_secs(1)).await;
    }
    Ok(outcome)
}

/// Seconds the restart watches for the unfinished-battle question.
const UNFINISHED_BOX_TRIES: usize = 30;

/// Injects the bridge into a game that is **already running** — no restart,
/// so the live session survives. Inject mode only: the doorstop loads at the
/// game's own startup and has nothing to attach to afterwards.
#[tauri::command]
async fn game_attach(
    app: tauri::AppHandle,
    window: tauri::Webview,
    link: games::Link,
    cfg: State<'_, ConfigState>,
    account: Option<String>,
) -> Result<autopilot::launcher::LaunchOutcome, String> {
    let config = cfg.config.lock().unwrap().clone();
    if config.effective_launch_mode() != appconfig::LaunchMode::Inject {
        return Err(err_msg(app_messages::ATTACH_NEEDS_NORMAL_START));
    }
    // The running game is never closed for it, and another checkout's newer
    // bridge stays.
    refresh_bundle(&app, &config, false, false).await;
    let mut inject_cfg = build_inject_config(&app, &config)?;
    let open = games::look(&app, &link, inject_cfg.bridge_port).await;
    let door = games::door_to_attach(&open, account.as_deref(), autopilot::launcher::can_attach());
    let link = enter(&app, window.label(), account.as_deref(), &open, door, &mut inject_cfg)?;
    let _starting = games::Starting::new(&link);
    autopilot::launcher::attach_running_injected(&link, &inject_cfg)
        .await
        .map_err(|e| e.rejection())
}

/// The app-bundled bridge kit (BepInEx runtime zip + plugin DLL resources).
fn bridge_kit(app: &tauri::AppHandle) -> Result<autopilot::setup::BridgeKit, String> {
    use tauri::path::BaseDirectory;
    use tauri::Manager;
    let resolve = |file: &str| {
        app.path().resolve(format!("resources/{file}"), BaseDirectory::Resource).map_err(|e| {
            UiMsg::new(app_messages::BUNDLE_MISSING)
                .with("file", file)
                .with("error", e)
                .into_rejection()
        })
    };
    Ok(autopilot::setup::BridgeKit {
        loader_zip: resolve("bepinex.zip")?,
        plugin_dll: resolve("ruestmeister_GameBridge.dll")?,
    })
}

/// Returns the current config for the settings UI.
#[tauri::command]
fn get_config(cfg: State<'_, ConfigState>) -> appconfig::Config {
    cfg.config.lock().unwrap().clone()
}

/// The factory defaults, for the settings screen's Reset. Comes from the same
/// `Config::default()` the first-run file is written from, so the UI never
/// carries a second copy of what a default is.
#[tauri::command]
fn default_config() -> appconfig::Config {
    appconfig::Config::default()
}

/// Persists the config from the settings UI (writes the file + updates state).
#[tauri::command]
async fn save_config(
    app: tauri::AppHandle,
    cfg: State<'_, ConfigState>,
    config: appconfig::Config,
) -> Result<(), String> {
    config.save(&cfg.path).map_err(appconfig::cannot_save)?;
    *cfg.config.lock().unwrap() = config;
    let _ = app.emit(CONFIG_SAVED_EVENT, ());
    // The creator's feed follows the setting LIVE — switched off, the socket
    // closes; a new port rebinds. Awaited, so the UI's next probe of the
    // feed sees the result rather than racing it.
    sfc_feed_apply(&app).await;
    // The agent endpoint follows the same rule: off closes it, on binds it,
    // a moved port rebinds it.
    agent::apply(&app).await;
    Ok(())
}

/// Where the two configured install paths actually land, for the settings
/// UI's live readout. Takes the DRAFT paths rather than reading saved state,
/// so a field being typed into is checked as it is typed — including the empty
/// case, which reports what auto-detection found.
///
/// `async`, and therefore OFF the main thread: this touches the disk on every
/// keystroke, and a typed path can be arbitrarily slow to stat — a UNC share
/// or a dead mapped drive blocks for the mount timeout, which as a sync
/// command would freeze the window mid-word. The empty case scans the
/// launcher's app folders, which is not free either.
#[tauri::command]
async fn path_status(game_dir: String, launcher_exe: String) -> PathReport {
    let probe = appconfig::Config {
        paths: appconfig::Paths { game_dir, launcher_exe, ..Default::default() },
        ..Default::default()
    };
    PathReport { game_dir: probe.game_dir_status(), launcher_exe: probe.launcher_exe_status() }
}

/// Both path readouts in one round trip — the settings card shows them
/// together, so one command answers for the whole card.
#[derive(serde::Serialize)]
struct PathReport {
    game_dir: appconfig::PathStatus,
    launcher_exe: appconfig::PathStatus,
}

/// Whether this is a dev build (doorstop mode is only offered when true).
#[tauri::command]
fn is_dev_build() -> bool {
    cfg!(debug_assertions)
}

/// The product name this build ships under, as every surface that NAMES us
/// to something else must spell it (the creator's launch URL, the socket's
/// `capabilities` packet).
///
/// Comes from `package_info().name`, which Tauri fills from `productName` in
/// src-tauri/tauri.conf.json (falling back to the crate name only when that
/// is absent) — so the one place the product name lives. Reading it through
/// here rather than at each call site keeps the two surfaces from ever
/// announcing different names to the same creator.
pub(crate) fn app_product_name(app: &tauri::AppHandle) -> String {
    app.package_info().name.clone()
}

/// Shows a window that is open already, in front and with the focus.
pub(crate) fn bring_forward(w: &tauri::WebviewWindow) -> Result<(), String> {
    let _ = w.show();
    let _ = w.unminimize();
    w.set_focus().map_err(appconfig::internal)
}

/// What every webview of the app is started with: the same for all, since they
/// share one browser process. The first and the last are wry's own defaults,
/// which these replace. The others keep a page's timers running at full speed while its
/// window is hidden, minimized or covered: a routine plays on there.
const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection \
     --disable-background-timer-throttling --disable-renderer-backgrounding \
     --disable-backgrounding-occluded-windows \
     --autoplay-policy=no-user-gesture-required";

/// Opens one of the app's windows beside the main one, at `page` of the same
/// bundle and on the same webview cache.
pub(crate) fn open_second_window(
    app: &tauri::AppHandle,
    label: &str,
    page: String,
    size: (f64, f64),
    min_size: (f64, f64),
) -> Result<(), String> {
    let mut builder =
        tauri::WebviewWindowBuilder::new(app, label, tauri::WebviewUrl::App(page.into()))
            // The product name only: the window names itself in the user's language
            // once its page is up (a title is UI text, and Rust holds no catalog).
            .title(app_product_name(app))
            .inner_size(size.0, size.1)
            .min_inner_size(min_size.0, min_size.1);
    builder = builder.additional_browser_args(BROWSER_ARGS);
    if let Some(dir) = webview_data_dir() {
        builder = builder.data_directory(dir);
    }
    builder.build().map_err(appconfig::internal)?;
    Ok(())
}

/// The running build's version, for the About screen.
///
/// Comes from `package_info()`, which Tauri fills from src-tauri/Cargo.toml —
/// i.e. from `[workspace.package]` in the root Cargo.toml, the one place the
/// version lives. Reading it here rather than baking it into the web bundle
/// keeps that single source of truth intact.
#[tauri::command]
fn app_version(app: tauri::AppHandle) -> String {
    app.package_info().version.to_string()
}

/// Cores this machine reports — the CEILING the optimizer's CPU-count setting
/// offers. No longer also what "Auto" resolves to: auto holds one core back
/// so the two numbers have parted and the settings
/// screen needs both — the ceiling to clamp what is typed, and
/// [`cpu_cores_auto`] to SHOW what auto actually chose.
#[tauri::command]
fn cpu_cores() -> usize {
    appconfig::available_cores()
}

/// What the optimizer's "Auto" resolves to on this machine: every core but
/// one. Asked rather than computed in the UI so the answer has ONE definition
/// (`appconfig::auto_cores`) — a `cores - 1` in TypeScript would be a second
/// one, and the two would part on the day the rule changes.
#[tauri::command]
fn cpu_cores_auto() -> usize {
    appconfig::auto_cores()
}

/// Runs the daily collection tasks; per-task report including any skipped
/// because their precondition did not hold.
#[tauri::command]
async fn daily_collect(link: games::Link) -> Result<Vec<autopilot::daily::TaskReport>, String> {
    autopilot::daily::run_daily_collect(&link).await.map_err(|e| e.rejection())
}

/// READ — what a routine's key legs plan from: the Demon Lord's keys and
/// today's damage, the crypt keys and the highest stage won on each ladder
/// asked, today's open crypts, the Doom Tower's keys and floors
/// (`autopilot::key_state`). `forest_map` also opens the Grim Forest map of
/// that difficulty to read its slots.
#[tauri::command]
async fn key_leg_state(
    link: games::Link,
    ladders: Vec<autopilot::key_state::LadderAsk>,
    secret: Vec<i64>,
    forest_map: Option<String>,
) -> Result<autopilot::key_state::KeyState, String> {
    Ok(autopilot::key_state::read_key_state(&link, &ladders, &secret, forest_map.as_deref()).await)
}

/// READ — the highest stage won on each ladder asked (campaign, dungeons):
/// what the Farm's place picker offers (`autopilot::key_state::stages_won`).
/// None when the game does not answer.
#[tauri::command]
async fn stages_won(
    link: games::Link,
    ladders: Vec<autopilot::key_state::LadderAsk>,
) -> Result<Option<Vec<autopilot::key_state::LadderBest>>, String> {
    Ok(autopilot::key_state::stages_won(&link, &ladders).await)
}

/// WRITE — stops a background run that is going, the no-loss way: the
/// battle under way finishes and no more start. Answers whether one was
/// going.
#[tauri::command]
async fn background_stop(link: games::Link) -> Result<bool, String> {
    autopilot::background::stop_runs(&link).await
}

/// WRITE (the picker only) — loads the game's saved teams `ids` onto the open
/// champion picker the game's way, so their skill instructions come along.
/// Answers the squad the picker then holds.
#[tauri::command]
async fn picker_select_presets(link: games::Link, ids: Vec<i64>) -> Result<Vec<i64>, String> {
    let dialog = autopilot::heroes_selection::open_dialog(&link)
        .await
        .ok_or_else(|| err_msg(app_messages::PICKER_NOT_OPEN))?;
    autopilot::heroes_selection::select_presets(&link, &dialog, &ids)
        .await
        .map_err(appconfig::link_rejection)
}

/// WRITE (a screen, nothing spent) — sees an ended background run's results,
/// which the game wants seen before any other start. Answers whether there
/// were any.
#[tauri::command]
async fn background_see_results(link: games::Link) -> Result<bool, String> {
    Ok(autopilot::background::see_results(&link).await)
}

/// WRITE — starts a background run (a tower climb, or a stage repeated as
/// often as the keys allow) on the open champion picker, with `hero_ids` on
/// it and the Super Raids box set to `super_raid`, and the "continue on
/// defeat" box to `on_defeat` (null = as the player set it); on an Iron
/// Twins keep (`fortress_keys`) the gem key-purchase box is unticked. It
/// spends keys as the game plays. Answers the squad the run plays with,
/// which the usage record keeps as its pending run (`usage::begin_run`).
#[tauri::command]
async fn background_start(
    link: games::Link,
    store: State<'_, store::Store>,
    kind: autopilot::background::BackgroundKind,
    hero_ids: Vec<i64>,
    super_raid: bool,
    on_defeat: Option<bool>,
    fortress_keys: bool,
) -> Result<Vec<i64>, String> {
    let squad =
        autopilot::background::start(&link, kind, &hero_ids, super_raid, on_defeat, fortress_keys)
            .await?;
    if let Some(account) = games::account_or_recent(&link, &store) {
        let stage_id = autopilot::background::state(&link).await.map_or(0, |s| s.stage_id);
        usage::begin_run(&store, &account, now_ms(), stage_id, &squad);
    }
    Ok(squad)
}

/// Store only — counts the pending background run's battles the game has
/// played since the last count (`usage::settle_run`), on the game's own
/// account. Seeing a run's results settles it too ([`settle_usage`]).
#[tauri::command]
async fn usage_settle_run(link: games::Link, store: State<'_, store::Store>) -> Result<(), String> {
    let run = autopilot::background::state(&link).await?;
    // A list that would not read is no answer: the pending run waits.
    if let Some(heroes) = autopilot::background::heroes_in_run(&link).await {
        settle_usage(&link, &store, &run, &heroes);
    }
    Ok(())
}

/// [`usage::settle_run`] on the account in `link`'s game.
fn settle_usage(
    link: &GameLink,
    store: &store::Store,
    run: &autopilot::background::BackgroundState,
    heroes: &[i64],
) {
    if let Some(account) = games::account_or_recent(link, store) {
        usage::settle_run(store, &account, run, heroes);
    }
}

/// Store only — counts battles the app played that no recording holds (a
/// quick battle; a background run's count through [`usage_settle_run`]) as
/// a use of `hero_ids` and the gear they wear (`usage::record_unrecorded`),
/// on the game's own account.
#[tauri::command]
fn usage_record_unrecorded(
    link: games::Link,
    store: State<'_, store::Store>,
    hero_ids: Vec<i64>,
    stage_id: Option<i64>,
    fights: u32,
) {
    if let Some(account) = games::account_or_recent(&link, &store) {
        usage::record_unrecorded(
            &store,
            &account,
            now_ms(),
            stage_id.unwrap_or(0),
            &hero_ids,
            fights,
        );
    }
}

/// READ — whether a background run is going, and its battles and wins.
#[tauri::command]
async fn background_state(
    link: games::Link,
) -> Result<autopilot::background::BackgroundState, String> {
    autopilot::background::state(&link).await
}

/// The game's saved teams a key leg's picker lists (`clanBoss`,
/// `factionWars`, `doomTower`: each place has its own group, SSOT
/// `keyLegs.presetTypes`). A read.
#[tauri::command]
async fn key_leg_saved_teams(
    link: games::Link,
    leg: String,
) -> Result<Vec<autopilot::arena::SavedTeam>, String> {
    reach_game(&link).await?;
    let kind = gamelink::surface::surface()
        .key_legs
        .preset_types
        .get(&leg)
        .ok_or_else(|| appconfig::internal(format!("no saved-team group for '{leg}'")))?;
    autopilot::arena::saved_teams_of(&link, kind).await.map_err(appconfig::link_rejection)
}

/// WRITE — claims the crypt key the day's Tag Team Arena quest gives, when it
/// is complete and unclaimed; answers how many quests were claimed and
/// whether the quest is still in progress.
#[tauri::command]
async fn claim_tag_team_key(link: games::Link) -> Result<autopilot::daily::ItemQuests, String> {
    let item = &gamelink::surface::surface().key_legs.tag_team_key.item;
    autopilot::daily::claim_quests_with_item(&link, item).await
}

/// An hours window the UI sends (null = any) as the backend's duration.
fn hours(h: Option<u64>) -> Option<std::time::Duration> {
    h.map(|h| std::time::Duration::from_secs(h.saturating_mul(3600)))
}

fn minutes(m: Option<u64>) -> Option<std::time::Duration> {
    m.map(|m| std::time::Duration::from_secs(m.saturating_mul(60)))
}

/// WRITE — claims the inbox's clan boss keys that run out first, if they run
/// out within `within_hours` (null = any); answers how many keys came.
#[tauri::command]
async fn claim_inbox_clan_boss_keys(
    link: games::Link,
    within_hours: Option<u64>,
) -> Result<u32, String> {
    reach_game(&link).await?;
    let keys = &gamelink::surface::surface().key_legs.clan_boss.keys;
    autopilot::daily::claim_inbox_resource(&link, keys, hours(within_hours)).await
}

/// The energy the inbox holds, item by item. A read.
#[tauri::command]
async fn energy_stock(link: games::Link) -> Result<Vec<autopilot::energy::EnergyItem>, String> {
    reach_game(&link).await?;
    autopilot::energy::stock(&link).await
}

/// WRITE — claims one inbox item of energy; answers how much came.
#[tauri::command]
async fn energy_claim(link: games::Link, id: i64) -> Result<u32, String> {
    reach_game(&link).await?;
    autopilot::energy::claim(&link, id).await
}

/// WRITE — buys one flask of energy for at most `max_gems` gems.
#[tauri::command]
async fn energy_buy(
    link: games::Link,
    max_gems: i64,
) -> Result<autopilot::energy::EnergyBought, String> {
    reach_game(&link).await?;
    autopilot::energy::buy(&link, max_gems).await
}

/// WRITE — collects every chest still waiting at a clan boss (`boss`, an
/// SSOT `clanBoss.bosses` key); answers how many difficulties were collected.
/// Nothing waiting = no screen opens.
#[tauri::command]
async fn collect_clan_boss_rewards(link: games::Link, boss: String) -> Result<u32, String> {
    reach_game(&link).await?;
    autopilot::daily::collect_clan_boss_rewards(&link, &boss).await
}

/// Account identity, level, power, clan membership, and the modes those unlock.
#[derive(Serialize, serde::Deserialize)]
struct AccountView {
    level: u32,
    total_power: f64,
    has_alliance: bool,
    /// Display name (the game shows "ID#<id>" when unset).
    name: Option<String>,
    /// The um/im-style Plarium social id.
    social_id: Option<String>,
    /// Clan tag — lazy-loaded by the game, None until the clan screen has
    /// been shown once this session.
    alliance_tag: Option<String>,
}

/// What the app found and did about the installed bridge at startup.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct BridgeCheck {
    /// How the installed bundle compared BEFORE anything was written.
    state: autopilot::bridge_stamp::BridgeState,
    /// One line for the user, or `None` when there was nothing worth saying —
    /// the overwhelmingly common "already current" case stays silent. A
    /// message KEY plus its values, never a finished sentence: this side
    /// cannot reach the UI's catalog (see `appconfig::UiMsg`).
    note: Option<UiMsg>,
    /// An update is ready but was NOT installed, because installing stops the
    /// running game. The UI asks (`useConfirm`) and calls `bridge_install`
    /// when the user agrees; `note` already reads correctly if they decline.
    deferred: bool,
}

/// The startup bridge check: compares the installed bundle against the one
/// this build carries and brings it up to date if ours is newer.
///
/// This replaces the old "Set up game bridge" button. It costs a small file
/// read in the common case (see `autopilot::setup::inspect_bundle`), needs no
/// running game and no bridge round trip, so it can simply happen — a user
/// should never have to know that a bridge needs installing, let alone press
/// a button for it.
///
/// On a machine running several clones of this repo the check is deliberately
/// conservative: a bundle a SIBLING deployed more recently is reported and
/// left alone, never overwritten.
#[tauri::command]
async fn bridge_check(
    app: tauri::AppHandle,
    cfg: State<'_, ConfigState>,
) -> Result<BridgeCheck, String> {
    use autopilot::bridge_stamp::BridgeState;

    let config = cfg.config.lock().unwrap().clone();
    // Doorstop is a dev-only mode that installs into the game folder; it has
    // no bundle to compare and is driven by its own script, not by this check.
    if config.effective_launch_mode() != appconfig::LaunchMode::Inject {
        return Ok(BridgeCheck { state: BridgeState::Current, note: None, deferred: false });
    }

    let kit = bridge_kit(&app)?;
    let dir = config.effective_bundle_dir();
    let before = autopilot::setup::inspect_bundle(&dir, &kit);

    // A build with no plugin resource to deploy (dev, before the plugin is
    // built) must say so rather than reporting a phantom install.
    if let Some(detail) = before.detail {
        return Ok(BridgeCheck { state: before.state, note: Some(detail), deferred: false });
    }

    let mut deferred = false;
    let note = match before.state {
        // Silent: the normal case, and a line saying "nothing happened" on
        // every start is noise the user would learn to ignore.
        BridgeState::Current => None,
        // Two keys, not one with a blank placeholder: an install whose tag
        // could not be read has no version to name, and "( )" is not a
        // sentence in any language.
        BridgeState::Newer => Some(match before.installed.as_ref() {
            Some(s) => UiMsg::new(app_messages::BRIDGE_NEWER_KNOWN).with("version", &s.version),
            None => UiMsg::new(app_messages::BRIDGE_NEWER_UNKNOWN),
        }),
        BridgeState::Missing | BridgeState::Outdated => {
            // `install_bridge_bundle` stops the game first — the plugin DLL is
            // locked while it runs. That is an acceptable cost for an action
            // the user asked for, but this check runs BY ITSELF, so it must
            // never `taskkill` a live session out from under them. So it
            // reports instead, and the UI ASKS (the app's one confirm dialog,
            // like every other consequential action); `bridge_install` is what
            // the answer calls. Declining costs nothing: the next cold start
            // stops the game as part of launching it and deploys then.
            if autopilot::launcher::game_is_running() {
                deferred = true;
                Some(UiMsg::new(app_messages::BRIDGE_DEFERRED))
            } else {
                autopilot::setup::install_bridge_bundle(dir, kit, false, true)
                    .await
                    .map_err(|e| e.rejection())?;
                Some(installed_note(before.state, &before.ours_version))
            }
        }
    };
    if let Some(ref n) = note {
        log::info!("bridge check: {} {:?}", n.key, n.params);
    }
    Ok(BridgeCheck { state: before.state, note, deferred })
}

/// What a deferred update says when the game is up. It is written BEFORE the
/// user is asked and is deliberately the line a "no" leaves standing — the UI
/// keeps this whole result on a decline, so nothing has to re-word it.
/// The line for an install that just happened.
fn installed_note(before: autopilot::bridge_stamp::BridgeState, version: &str) -> UiMsg {
    let key = match before {
        autopilot::bridge_stamp::BridgeState::Missing => app_messages::BRIDGE_INSTALLED,
        _ => app_messages::BRIDGE_UPDATED,
    };
    UiMsg::new(key).with("version", version)
}

/// Installs the bundled bridge, **stopping the game** to unlock the plugin DLL.
///
/// The other half of `bridge_check`: that check refuses to kill a live session
/// on its own and reports `deferred` instead, so this is only ever reached
/// through the user answering the question it raised.
#[tauri::command]
async fn bridge_install(
    app: tauri::AppHandle,
    cfg: State<'_, ConfigState>,
) -> Result<BridgeCheck, String> {
    let config = cfg.config.lock().unwrap().clone();
    let kit = bridge_kit(&app)?;
    let dir = config.effective_bundle_dir();
    let before = autopilot::setup::inspect_bundle(&dir, &kit);
    if let Some(detail) = before.detail {
        // This arm rejects the invoke rather than returning a BridgeCheck, and
        // a rejection is a MACHINE error the UI shows as evidence — so the key
        // and its values travel as json rather than as an English sentence
        // this side would otherwise have had to compose.
        return Err(detail.into_rejection());
    }
    autopilot::setup::install_bridge_bundle(dir, kit, false, true)
        .await
        .map_err(|e| e.rejection())?;
    let note = installed_note(before.state, &before.ours_version);
    // The LOG stays machine-readable — a key and its values, not prose. A log
    // line is read by whoever is debugging, in whatever language the catalog
    // is in, so the key is the more useful thing to record.
    log::info!("bridge install: {} {:?}", note.key, note.params);
    Ok(BridgeCheck { state: before.state, note: Some(note), deferred: false })
}

/// Re-verifies every assumption we make about the game's internals.
/// Run after a game update to see what drifted.
#[tauri::command]
async fn verify_game_truth(link: games::Link) -> Result<Vec<autopilot::truth::TruthCheck>, String> {
    autopilot::truth::verify(&link).await.map_err(appconfig::link_rejection)
}

#[tauri::command]
async fn account_view(link: games::Link) -> Result<AccountView, String> {
    read_account_view(&link).await.map_err(appconfig::link_rejection)
}

async fn read_account_view(link: &GameLink) -> gamelink::LinkResult<AccountView> {
    let account = link.account().await?;
    // Identity via the generic probe (paths in the SSOT) — best-effort, the
    // view stays useful without it.
    let paths = &gamelink::surface::surface().paths;
    let mut probed = link
        .probe_strings(&[&paths.account_name, &paths.account_social_id, &paths.alliance_tag])
        .await;
    Ok(AccountView {
        level: account.level,
        total_power: account.total_power,
        has_alliance: account.has_alliance,
        name: probed.remove(&paths.account_name),
        social_id: probed.remove(&paths.account_social_id),
        alliance_tag: probed.remove(&paths.alliance_tag),
    })
}

/// Sells the given artifact ids in-game (irreversible). Meant to be called
/// only after a preview + explicit user confirm; the bridge still re-validates
/// each id (equipped/locked/unknown are skipped, not sold).
/// Refuses unless the game plays `account`, whose stored data a change was
/// planned on: piece and champion ids repeat between accounts, so the same ids
/// would name another account's. Asked right before every change.
pub(crate) async fn playing(link: &GameLink, account: &str) -> Result<(), String> {
    if link.live_identity().await.social_id.as_deref() == Some(account) {
        return Ok(());
    }
    Err(err_msg(app_messages::OTHER_ACCOUNT))
}

#[tauri::command]
async fn execute_sell(
    link: games::Link,
    account: String,
    ids: Vec<i64>,
) -> Result<gamelink::SellOutcome, String> {
    if ids.is_empty() {
        return Err(err_msg(app_messages::SELL_NOTHING));
    }
    playing(&link, &account).await?;
    let outcome = link.sell_artifacts(&ids).await.map_err(appconfig::link_rejection)?;
    log::info!("sell: {} sold, {} skipped", outcome.sold.len(), outcome.skipped.len());
    Ok(outcome)
}

/// One champion's slice of a batch preview request.
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct EquipBatchTargetIn {
    hero_id: i64,
    ids: Vec<i64>,
}

/// One champion's slice of the answer: her plan, or why she has none. A
/// member whose gates can't resolve (not in the synced roster) gets an error
/// ROW rather than failing the whole batch.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct EquipBatchPlanOut {
    hero_id: i64,
    outcome: Option<gamelink::EquipOutcome>,
    error: Option<String>,
}

/// An equip refusal as a command rejection. A full vault is worded for the
/// user (the UI reads it with `uiMsgFromError`) — the bridge's own sentence
/// is a log line; anything else is evidence and passes through as text.
/// Shared by the preview and the real equip: both run the same capacity check.
fn equip_rejection(e: gamelink::LinkError) -> String {
    match e {
        gamelink::LinkError::VaultFull { pool, free, .. } => {
            let key = if pool == appconfig::VAULT_POOL_ACCESSORY {
                app_messages::EQUIP_NO_ROOM_ACCESSORIES
            } else {
                app_messages::EQUIP_NO_ROOM_ARTIFACTS
            };
            UiMsg::new(key).with("free", free).into_rejection()
        }
        e => appconfig::link_rejection(e),
    }
}

/// Computes the per-slot plans for equipping several champions in ONE bridge
/// call, without changing anything — what would activate and which pieces
/// have to come off another champion. Drives the confirm dialog; one call
/// per member made a real batch spend minutes in "Checking…",
/// since every call re-walked the whole account bridge-side.
#[tauri::command]
async fn preview_equip_batch(
    store: State<'_, store::Store>,
    link: games::Link,
    targets: Vec<EquipBatchTargetIn>,
    // Net vault growth (per pool) from the caller's earlier chunks of the
    // same logical batch — see gamelink::plan_equip_batch.
    gear_bias: i64,
    acc_bias: i64,
) -> Result<Vec<EquipBatchPlanOut>, String> {
    if targets.is_empty() {
        return Err(err_msg(app_messages::EQUIP_NO_CHAMPIONS));
    }
    let (mut rows, send) = batch_targets(&store, &targets)?;
    if !send.is_empty() {
        let plans =
            link.plan_equip_batch(&send, gear_bias, acc_bias).await.map_err(equip_rejection)?;
        rows.extend(plans.into_iter().map(batch_row));
    }
    Ok(rows)
}

/// A batch's targets with their gates, and an error row for each member
/// that cannot go: no pieces, or not in the synced roster. ONE account
/// decode for every member's gates — per-member lookups each decoded the
/// whole vault (340 selected = 340 decodes, the slow half of a batch
/// "Checking…").
fn batch_targets(
    store: &store::Store,
    targets: &[EquipBatchTargetIn],
) -> Result<(Vec<EquipBatchPlanOut>, Vec<gamelink::EquipPlanTarget>), String> {
    let mut rows: Vec<EquipBatchPlanOut> = Vec::with_capacity(targets.len());
    let mut send: Vec<gamelink::EquipPlanTarget> = Vec::new();
    let ids: Vec<i64> = targets.iter().map(|t| t.hero_id).collect();
    let gates = optimizer_cmd::equip_gates_many(store, None, &ids)?;
    for (t, gate) in targets.iter().zip(gates) {
        if t.ids.is_empty() {
            rows.push(EquipBatchPlanOut {
                hero_id: t.hero_id,
                outcome: None,
                error: Some(err_msg(app_messages::EQUIP_NO_PIECES)),
            });
            continue;
        }
        match gate {
            Ok(gates) => send.push(gamelink::EquipPlanTarget {
                hero_id: t.hero_id,
                ids: t.ids.clone(),
                gates,
            }),
            Err(e) => {
                rows.push(EquipBatchPlanOut { hero_id: t.hero_id, outcome: None, error: Some(e) })
            }
        }
    }
    Ok((rows, send))
}

/// One bridge batch row as the UI reads it: her outcome, or — a member the
/// vault could not take even slot by slot — her refusal, worded like
/// `execute_equip`'s.
fn batch_row(p: gamelink::EquipPlanRow) -> EquipBatchPlanOut {
    match p.refusal() {
        Some(e) => {
            EquipBatchPlanOut { hero_id: p.hero_id, outcome: None, error: Some(equip_rejection(e)) }
        }
        None => EquipBatchPlanOut { hero_id: p.hero_id, outcome: Some(p.outcome), error: None },
    }
}

/// What the background battles hold, so the game would refuse an equip
/// touching it (SSOT `keyLegs.background._heldComment`): their champions
/// (an ended run's are freed first) and every piece those wear — taking a
/// piece off a held champion throws in the game the same as equipping her.
/// The ONE gate both equip commands ask.
struct HeldGear {
    heroes: Vec<i64>,
    pieces: std::collections::HashSet<i64>,
}

impl HeldGear {
    /// No held champion, no champion read; a read the bridge refuses holds
    /// no piece back.
    async fn read(link: &GameLink) -> Self {
        let heroes = autopilot::background::free_held_heroes(link).await;
        let pieces = if heroes.is_empty() {
            Default::default()
        } else {
            match link.champions_raw().await {
                Ok(raw) => worn_pieces(&raw, &heroes),
                Err(e) => {
                    log::warn!(
                        "equip: who wears what could not be read, held pieces not checked: {e}"
                    );
                    Default::default()
                }
            }
        };
        Self { heroes, pieces }
    }

    /// An equip of `ids` on `hero_id` touches something held.
    fn blocks(&self, hero_id: i64, ids: &[i64]) -> bool {
        self.heroes.contains(&hero_id) || ids.iter().any(|id| self.pieces.contains(id))
    }
}

/// The pieces `heroes` wear in a bridge champion read
/// (`{champions: [{id, artifacts: {slot: id}}]}`); an empty slot (0) holds none.
fn worn_pieces(raw: &serde_json::Value, heroes: &[i64]) -> std::collections::HashSet<i64> {
    use serde_json::Value;
    raw.get("champions")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|row| row.get("id").and_then(Value::as_i64).is_some_and(|id| heroes.contains(&id)))
        .flat_map(roster::worn_ids)
        .collect()
}

/// Equips SEVERAL champions in-game in one bridge call — after a preview and
/// an explicit confirm, like `execute_equip`. The bridge runs them in waves
/// the vault can hold, each piece coming off in one command per champion
/// losing pieces and one activate per member; the game runs commands one
/// after another, so a team equipped this way pays for far fewer of them
/// than member by member. One row per target: her outcome, or why she got
/// none.
#[tauri::command]
async fn execute_equip_batch(
    store: State<'_, store::Store>,
    link: games::Link,
    account: String,
    targets: Vec<EquipBatchTargetIn>,
) -> Result<Vec<EquipBatchPlanOut>, String> {
    if targets.is_empty() {
        return Err(err_msg(app_messages::EQUIP_NO_CHAMPIONS));
    }
    playing(&link, &account).await?;
    let (mut rows, mut send) = batch_targets(&store, &targets)?;
    // The game refuses gear the background battles hold, in its own error
    // box: those targets are left out (`HeldGear`).
    let held = HeldGear::read(&link).await;
    send.retain(|t| {
        let free = !held.blocks(t.hero_id, &t.ids);
        if !free {
            rows.push(EquipBatchPlanOut {
                hero_id: t.hero_id,
                outcome: None,
                error: Some(err_msg(app_messages::EQUIP_IN_BACKGROUND)),
            });
        }
        free
    });
    if !send.is_empty() {
        let out = link.equip_batch(&send).await.map_err(equip_rejection)?;
        let applied: usize = out.iter().map(|r| r.outcome.applied()).sum();
        log::info!("equip batch: {} champion(s), {applied} applied", out.len());
        rows.extend(out.into_iter().map(batch_row));
    }
    Ok(rows)
}

/// Equips the given artifacts on `hero_id` in-game. Meant to be called only
/// after a preview + explicit user confirm. The bridge sends the whole build
/// as two commands when the vault can absorb it, and walks piece by piece
/// otherwise (or for whatever those two did not land), confirming each move
/// against the game's own equip map.
#[tauri::command]
async fn execute_equip(
    store: State<'_, store::Store>,
    link: games::Link,
    account: String,
    hero_id: i64,
    ids: Vec<i64>,
) -> Result<gamelink::EquipOutcome, String> {
    if ids.is_empty() {
        return Err(err_msg(app_messages::EQUIP_NO_PIECES));
    }
    playing(&link, &account).await?;
    let gates = optimizer_cmd::equip_gates(&store, None, hero_id)?;
    // Gear the background battles hold: the game would refuse the change.
    if HeldGear::read(&link).await.blocks(hero_id, &ids) {
        return Err(err_msg(app_messages::EQUIP_IN_BACKGROUND));
    }
    let outcome =
        link.equip_artifacts(hero_id, &ids, false, gates).await.map_err(equip_rejection)?;
    match outcome.failure() {
        Some(step) => log::warn!(
            "equip hero {hero_id}: {} applied, stopped at slot {} ({})",
            outcome.applied(),
            step.slot,
            step.error.as_deref().unwrap_or("unknown")
        ),
        None => {
            log::info!("equip hero {hero_id}: {} applied via {}", outcome.applied(), outcome.route)
        }
    }
    Ok(outcome)
}

/// READ — when an arena's list last changed and when its free one comes
/// back, off the model: opens nothing, so a wait for the free list can look
/// without leaving the screen it is on. None when the model will not read.
#[tauri::command]
async fn arena_free_refresh(
    link: games::Link,
    kind: autopilot::arena::ArenaKind,
) -> Result<Option<autopilot::arena::FreeRefresh>, String> {
    reach_game(&link).await?;
    Ok(autopilot::arena::free_refresh_state(&link, kind).await)
}

/// An arena's enemy list as the game shows it — names, exact powers, their
/// champions, how our last battle on this list went — plus the new-list
/// price and the tokens held. Opens the screen; spends nothing.
#[tauri::command]
async fn arena_board(
    link: games::Link,
    kind: autopilot::arena::ArenaKind,
) -> Result<autopilot::arena::ArenaBoard, String> {
    reach_game(&link).await?;
    autopilot::arena::read_board(&link, kind).await.map_err(appconfig::link_rejection)
}

/// WRITE (navigation) — opens the arena's screen in the game unless it is up
/// already: the player's own press on Arena stats' Chances, never a poll.
/// Spends nothing.
#[tauri::command]
async fn arena_open(link: games::Link, kind: autopilot::arena::ArenaKind) -> Result<(), String> {
    reach_game(&link).await?;
    autopilot::arena::ensure_open(&link, kind).await.map_err(appconfig::link_rejection)
}

/// READ — whether the arena's enemy list is on the game's screen now.
/// Opens nothing.
#[tauri::command]
async fn arena_shown(link: games::Link, kind: autopilot::arena::ArenaKind) -> Result<bool, String> {
    reach_game(&link).await?;
    Ok(autopilot::arena::is_open(&link, kind).await)
}

/// READ — the arena's enemy list as `arena_board` reads it, but only while
/// the player has that screen open in the game; None while it is not open.
/// Opens nothing.
#[tauri::command]
async fn arena_board_shown(
    link: games::Link,
    kind: autopilot::arena::ArenaKind,
) -> Result<Option<autopilot::arena::ArenaBoard>, String> {
    reach_game(&link).await?;
    autopilot::arena::read_board_shown(&link, kind).await.map_err(appconfig::link_rejection)
}

/// Asks for a new enemy list. Free while the free one is ready; otherwise it
/// SPENDS the shown gem price at once (the game asks nothing), and refuses
/// when that price is over `max_gems`.
#[tauri::command]
async fn arena_refresh(
    link: games::Link,
    kind: autopilot::arena::ArenaKind,
    max_gems: i64,
) -> Result<autopilot::arena::RefreshOutcome, String> {
    reach_game(&link).await?;
    autopilot::arena::refresh(&link, kind, max_gems).await.map_err(appconfig::link_rejection)
}

/// Refills the arena's tokens while none is left: a held refill first, else
/// one bought for at most `max_gems` (0 = held refills only). A held refill
/// that runs out later than `held_within_minutes` is kept (null = use any).
#[tauri::command]
async fn arena_refill(
    link: games::Link,
    kind: autopilot::arena::ArenaKind,
    max_gems: i64,
    held_within_minutes: Option<u64>,
) -> Result<autopilot::arena::RefillOutcome, String> {
    reach_game(&link).await?;
    autopilot::arena::refill(&link, kind, max_gems, minutes(held_within_minutes))
        .await
        .map_err(appconfig::link_rejection)
}

/// Live Arena as its screen shows it: open or not, the countdown, tokens,
/// the quests. Opens the screen; spends nothing.
#[tauri::command]
async fn live_arena_state(
    link: games::Link,
) -> Result<autopilot::live_arena::LiveArenaState, String> {
    reach_game(&link).await?;
    autopilot::live_arena::state(&link).await.map_err(appconfig::link_rejection)
}

/// Collects every Live Arena quest reward that is ready, and with `season`
/// the season's milestone rewards and chest. The number collected.
#[tauri::command]
async fn live_arena_claim(link: games::Link, season: bool) -> Result<u32, String> {
    reach_game(&link).await?;
    autopilot::live_arena::claim(&link, season).await.map_err(appconfig::link_rejection)
}

/// Refills Live Arena tokens while none is left — `arena_refill`'s rules.
#[tauri::command]
async fn live_arena_refill(
    link: games::Link,
    max_gems: i64,
    held_within_minutes: Option<u64>,
) -> Result<autopilot::arena::RefillOutcome, String> {
    reach_game(&link).await?;
    autopilot::live_arena::refill(&link, max_gems, minutes(held_within_minutes))
        .await
        .map_err(appconfig::link_rejection)
}

/// WRITE (spends gems) — the day's Fortress Key refill on `region`'s Iron
/// Twins screen (the corpus region key), for at most `max_gems`; refused
/// while a key is left.
#[tauri::command]
async fn iron_twins_refill(
    link: games::Link,
    region: String,
    max_gems: i64,
) -> Result<autopilot::arena::RefillOutcome, String> {
    reach_game(&link).await?;
    autopilot::iron_twins::refill(&link, &region, max_gems).await.map_err(appconfig::link_rejection)
}

/// Searches for an opponent (SPENDS A TOKEN) and waits for the draft;
/// `sign_up` takes the Win Streak sign-up (one ticket) where the game asks.
#[tauri::command]
async fn live_arena_find(
    link: games::Link,
    wait_ms: u64,
    sign_up: bool,
) -> Result<autopilot::live_arena::FindOutcome, String> {
    reach_game(&link).await?;
    autopilot::live_arena::find(&link, std::time::Duration::from_millis(wait_ms), sign_up)
        .await
        .map_err(appconfig::link_rejection)
}

/// Calls off a Live Arena search under way; false when none was up.
#[tauri::command]
async fn live_arena_cancel_search(link: games::Link) -> Result<bool, String> {
    reach_game(&link).await?;
    autopilot::live_arena::cancel_search(&link).await.map_err(appconfig::link_rejection)
}

/// Plays the open draft to its end from the leg's plan.
#[tauri::command]
async fn live_arena_draft(
    link: games::Link,
    plan: autopilot::live_arena::DraftPlan,
    limit_ms: u64,
) -> Result<autopilot::live_arena::DraftOutcome, String> {
    reach_game(&link).await?;
    autopilot::live_arena::draft(&link, &plan, std::time::Duration::from_millis(limit_ms))
        .await
        .map_err(appconfig::link_rejection)
}

/// Hands the Live Arena draft to the player, or back to the plan.
#[tauri::command]
fn live_arena_hold(link: games::Link, on: bool) {
    autopilot::live_arena::hold(&link, on);
}

/// One look at the Live Arena battle (Auto kept on unless `auto` is false);
/// its result once shown.
#[tauri::command]
async fn live_arena_finish(
    link: games::Link,
    look_ms: u64,
    auto: bool,
) -> Result<Option<autopilot::live_arena::LiveResult>, String> {
    reach_game(&link).await?;
    autopilot::live_arena::finish(&link, std::time::Duration::from_millis(look_ms), auto)
        .await
        .map_err(appconfig::link_rejection)
}

/// Opens the champion picker against one enemy, found by account id. Free.
#[tauri::command]
async fn arena_open_enemy(
    link: games::Link,
    kind: autopilot::arena::ArenaKind,
    user_id: i64,
) -> Result<(), String> {
    reach_game(&link).await?;
    autopilot::arena::open_enemy(&link, kind, user_id).await.map_err(appconfig::link_rejection)
}

/// The game's saved PvP teams (the group both arenas field from). A read.
#[tauri::command]
async fn arena_saved_teams(link: games::Link) -> Result<Vec<autopilot::arena::SavedTeam>, String> {
    reach_game(&link).await?;
    autopilot::arena::saved_teams(&link).await.map_err(appconfig::link_rejection)
}

/// The game's own arena log — battles started against our defence and
/// (`mine`) our own attacks — and our defence as it stands now. A read: no screen opens, nothing is spent.
#[tauri::command]
async fn arena_defence_log(
    link: games::Link,
    kind: autopilot::arena::ArenaKind,
) -> Result<DefenceLog, String> {
    reach_game(&link).await?;
    let rows =
        autopilot::arena::defence_log(&link, kind).await.map_err(appconfig::link_rejection)?;
    let defence = autopilot::arena::defence_now(&link, kind).await;
    Ok(DefenceLog { rows, defence })
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DefenceLog {
    rows: Vec<autopilot::arena::DefenceRow>,
    defence: Vec<Vec<i64>>,
}

/// Loads saved teams onto the open arena picker the game's way (their skill
/// instructions come along) and answers the squad it then holds.
#[tauri::command]
async fn arena_select_teams(
    link: games::Link,
    kind: autopilot::arena::ArenaKind,
    ids: Vec<i64>,
) -> Result<Vec<i64>, String> {
    autopilot::arena::select_saved_teams(&link, kind, &ids).await.map_err(appconfig::link_rejection)
}

/// Fields our own champions on the open arena picker, in order (an app
/// team); answers the squad it then holds.
#[tauri::command]
async fn arena_select_heroes(
    link: games::Link,
    kind: autopilot::arena::ArenaKind,
    hero_ids: Vec<i64>,
) -> Result<Vec<i64>, String> {
    autopilot::arena::select_heroes(&link, kind, &hero_ids).await.map_err(appconfig::link_rejection)
}

/// Waits up to `waitMs` for the arena's result, reads it (points, the enemy,
/// both teams' power; Tag Team each battle) and leaves the result screens
/// for the enemy list. Null when none came up.
#[tauri::command]
async fn arena_finish(
    link: games::Link,
    kind: autopilot::arena::ArenaKind,
    wait_ms: u64,
) -> Result<Option<autopilot::arena::ArenaResult>, String> {
    autopilot::arena::finish(&link, kind, std::time::Duration::from_millis(wait_ms))
        .await
        .map_err(appconfig::link_rejection)
}

/// Hangs a build on the champion's in-game FITTING ROOM rack so the game
/// shows its own sheet for it. Changes NOTHING: no gear moves, no slot is
/// emptied, and the panel's Equip button is deliberately never pressed — that
/// stays the user's, in game. Equipping from the app is `execute_equip`.
///
/// The champion must already be open on the game's champion screen; the flow
/// drives commands, not the champion list.
/// `worn` is what the champion already has on. Those pieces are never staged:
/// an empty rack slot shows her own piece through it, so the rack ends up
/// holding exactly what the build would CHANGE. The caller supplies it because
/// the frontend already has the champion's slot map on screen — the decoded
/// account keeps only the pooled pieces, not the per-champion mapping.
#[tauri::command]
async fn try_fitting(
    link: games::Link,
    hero_id: i64,
    ids: Vec<i64>,
    worn: Vec<i64>,
) -> Result<autopilot::checkroom::FittingReport, String> {
    // The empty-build refusal (and its wording) is `try_fit`'s own — repeating
    // it here would put the same message in two places to drift apart.
    autopilot::checkroom::try_fit(&link, hero_id, &ids, &worn)
        .await
        .map_err(appconfig::link_rejection)
}

/// Makes the in-game SELL MODE's ticks for one gear family equal `ids` —
/// the staging half of selling. Sells NOTHING: the game's own Sell button
/// and its "Are you sure" box stay the user's, exactly as the fitting room's
/// Equip does. A piece ticked in game that `ids` no longer names is unticked,
/// so the app's selection is the one truth and the Mirror toggle is this
/// same call, repeated.
#[tauri::command]
async fn sell_stage(
    link: games::Link,
    tab: games::OfGame<SellTab>,
    account: String,
    family: autopilot::sell_stage::Family,
    ids: Vec<i64>,
    hints: std::collections::HashMap<i64, autopilot::sell_stage::GroupHint>,
) -> Result<autopilot::sell_stage::SellStageReport, String> {
    let mut cache = tab.0.lock().await;
    playing(&link, &account).await?;
    autopilot::sell_stage::sync(&link, family, &ids, &hints, &mut cache)
        .await
        .map_err(appconfig::link_rejection)
}

/// The sell tab as the last staging round left it (`sell_stage::TabCache`)
/// — what lets the next round click a difference instead of walking the
/// tab. One per game: a game has one gear panel.
#[derive(Default)]
pub(crate) struct SellTab(pub(crate) tokio::sync::Mutex<Option<autopilot::sell_stage::TabCache>>);

/// Brings the game to `family`'s sell screen without touching a tick and
/// reports what is ticked there — Mirror finding the player in sell mode
/// with nothing selected in the app takes their own ticks over.
#[tauri::command]
async fn sell_adopt(
    link: games::Link,
    tab: games::OfGame<SellTab>,
    family: autopilot::sell_stage::Family,
) -> Result<Vec<i64>, String> {
    let mut cache = tab.0.lock().await;
    autopilot::sell_stage::adopt(&link, family, &mut cache).await.map_err(appconfig::link_rejection)
}

/// Takes ONE piece up to `target` — one command, no UI, from anywhere.
///
/// **This spends silver and cannot be undone.** Reaching a level is however
/// many attempts the game needs, every one paid for whether it lands or not,
/// so a run's cost is not knowable in advance — only measured. The caller has
/// already shown the user the plan.
///
/// The outcome is measured rather than returned: the command is
/// fire-and-forget through the game's queue, so `autopilot::upgrade` reads the
/// piece and the account's silver either side. `inbox` names where the piece
/// lies — unclaimed gear is levelled in the inbox.
#[tauri::command]
async fn upgrade_piece(
    link: games::Link,
    account: String,
    artifact_id: i64,
    target: i64,
    inbox: bool,
) -> Result<autopilot::upgrade::LevelOutcome, String> {
    playing(&link, &account).await?;
    autopilot::upgrade::to_level(&link, artifact_id, target, inbox)
        .await
        .map_err(appconfig::link_rejection)
}

/// The FULL vault rows of a few pieces, in `/artifacts` shape — for refreshing
/// what an upgrade run just changed without the 3.2 s whole-vault walk. A
/// level alone cannot redraw a card: every stat on it scales with the level.
#[tauri::command]
async fn artifact_rows(link: games::Link, ids: Vec<i64>) -> Result<serde_json::Value, String> {
    link.artifact_rows(&ids).await.map_err(appconfig::link_rejection)
}

/// The in-game sell panel's Cancel: every tick off, nothing sold.
#[tauri::command]
async fn sell_unstage(link: games::Link, tab: games::OfGame<SellTab>) -> Result<(), String> {
    let mut cache = tab.0.lock().await;
    autopilot::sell_stage::cancel(&link, &mut cache).await.map_err(appconfig::link_rejection)
}

/// Opens one piece's info panel in the game's gear panel — Mirror's app →
/// game half outside sell mode. Refuses in sell mode, where the same click
/// would tick the piece.
#[tauri::command]
async fn sell_show(
    link: games::Link,
    family: autopilot::sell_stage::Family,
    artifact_id: i64,
    hint: Option<autopilot::sell_stage::GroupHint>,
) -> Result<(), String> {
    autopilot::sell_stage::show(&link, family, artifact_id, hint)
        .await
        .map_err(appconfig::link_rejection)
}

/// Where the game's sell mode stands, read-only — what Mirror polls to notice
/// the user pressing Sell or Cancel in game.
#[tauri::command]
async fn sell_status(link: games::Link) -> Result<autopilot::sell_stage::SellStatus, String> {
    Ok(autopilot::sell_stage::status(&link).await)
}

/// Dismisses all open overlays/dialogs (e.g. a battle-finish dialog).
#[tauri::command]
async fn overlay_close_all(link: games::Link) -> Result<(), String> {
    link.overlay_close_all().await.map_err(appconfig::link_rejection)
}

/// Navigates to a game screen. `target` is a key from the SSOT
/// (`navigation.targets`), e.g. "arena" or "dungeons".
#[tauri::command]
async fn navigate(link: games::Link, target: String) -> Result<(), String> {
    link.navigate(&target).await.map_err(appconfig::link_rejection)
}

/// Opens a dungeon screen. `region` is a key from the SSOT
/// (`navigation.dungeonRegions`), e.g. "dragon".
#[tauri::command]
async fn open_dungeon(link: games::Link, region: String) -> Result<(), String> {
    link.open_dungeon(&region).await.map_err(appconfig::link_rejection)
}

/// What a team test did — the frontend reports this verbatim.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleTestReport {
    /// The dialog the fight was started from, or empty when a fight was
    /// already running and this only attached to it.
    pub dialog: String,
    /// Champion instance ids actually fielded (empty when already fighting —
    /// the team on the field is whatever was picked when it started).
    pub hero_ids: Vec<i64>,
    /// Champions the account does not own a copy of (skipped).
    pub missing: Vec<String>,
    /// True when a battle was ALREADY in progress: nothing was fielded and
    /// nothing started, the caller just drives the turns from here.
    pub joined_running_fight: bool,
}

/// CHAMPION TYPE (what a team stores) → the owned INSTANCE id the picker
/// speaks. Returns the ids resolved and the names of those that could not be.
///
/// One rule, because two commands need it and a second copy is a second set
/// of tie-breaks: `test_battle` fields a squad and starts it, `picker_select`
/// fields one and leaves it standing.
///
/// The team's OWN copy first, when it names one; else the next copy of the
/// type not fielded yet (a squad may hold one champion twice — two Gnuts:
/// the first copy was found twice, the second dropped
/// as a duplicate, and the game refused the short array with
/// `HeroesAiPreset_InvalidHeroIds`); else the base type, since ascension
/// changes the type id.
///
/// A copy in the Vault or the reserve still counts — the picker shows her
/// once its box for that vault is ticked, which the caller does with the
/// third value, `(vault, reserve)`: which of the two the squad draws on.
/// Choosing BY TYPE, a copy in the active collection is preferred, so a box
/// is ticked only when the team needs it. The team's own copy is taken only
/// while it is still that champion — an instance id is per account, so a
/// team made on another account names an unrelated champion here.
async fn resolve_champs(
    link: &GameLink,
    champs: &[(i64, String, Option<i64>)],
) -> Result<(Vec<i64>, Vec<String>, (bool, bool)), String> {
    let raw = link.champions_raw().await.map_err(appconfig::link_rejection)?;
    let kit = &gamelink::surface::surface().battle.skill_kit;
    let rows = raw
        .get("champions")
        .and_then(serde_json::Value::as_array)
        .ok_or_else(|| appconfig::internal("champions payload has no rows"))?;
    // (type, id, in the Vault, in the reserve), the active collection first.
    let mut owned: Vec<(i64, i64, bool, bool)> = rows
        .iter()
        .map(|r| {
            let vault = roster::boolean(r, "inStorage");
            (roster::int(r, "typeId"), roster::int(r, "id"), vault, roster::boolean(r, "inReserve"))
        })
        .filter(|(t, i, ..)| *t != 0 && *i != 0)
        .collect();
    owned.sort_by_key(|(_, _, vault, reserve)| *vault || *reserve);

    let mut hero_ids: Vec<i64> = Vec::new();
    let mut missing = Vec::new();
    for (type_id, name, hero_id) in champs {
        let unused = |pred: &dyn Fn(i64) -> bool| {
            owned.iter().find(|(t, id, ..)| pred(*t) && !hero_ids.contains(id)).map(|o| o.1)
        };
        let want_base = kit.base_type(*type_id);
        let pick = hero_id
            .filter(|id| {
                owned.iter().any(|(t, i, ..)| i == id && kit.base_type(*t) == want_base)
                    && !hero_ids.contains(id)
            })
            .or_else(|| unused(&|t| t == *type_id))
            .or_else(|| unused(&|t| kit.base_type(t) == want_base));
        match pick {
            Some(id) => hero_ids.push(id),
            None => missing.push(name.clone()),
        }
    }
    let fielded = owned.iter().filter(|o| hero_ids.contains(&o.1));
    let vaults = fielded.fold((false, false), |(v, r), o| (v || o.2, r || o.3));
    Ok((hero_ids, missing, vaults))
}

/// Separates "cannot see the game" from "wrong screen": both used to report
/// the same thing, which sent the user hunting a UI problem while the bridge
/// was simply down.
async fn reach_game(link: &GameLink) -> Result<(), String> {
    link.status().await.map(|_| ()).map_err(appconfig::link_rejection)
}

/// THE OPEN PICKER and the squad resolved for it — what both picker commands
/// need before they differ, including the Vault / reserve box ticked when the
/// squad draws on one. No picker open is a refusal, never a hunt for one, and
/// a squad none of whose champions resolve is one too.
///
/// "no champion picker is open" is a machine reason, short: the UI says what
/// to do about it in its own words (`battleRun.noPicker`).
async fn open_picker_squad(
    link: &GameLink,
    champs: &[(i64, String, Option<i64>)],
) -> Result<(String, Vec<i64>, Vec<String>), String> {
    let Some(dialog) = autopilot::heroes_selection::open_dialog(link).await else {
        return Err(err_msg(app_messages::PICKER_NOT_OPEN));
    };
    let (hero_ids, missing, (vault, reserve)) = resolve_champs(link, champs).await?;
    if hero_ids.is_empty() {
        return Err(UiMsg::new(app_messages::TEAM_NONE_ON_ACCOUNT)
            .with("names", missing.join(", "))
            .into_rejection());
    }
    // A champion kept in a vault is off the picker, and refused by the
    // start, until that vault's box is ticked.
    autopilot::heroes_selection::show_vaults(link, &dialog, vault, reserve)
        .await
        .map_err(appconfig::link_rejection)?;
    Ok((dialog, hero_ids, missing))
}

/// FIELDS A SQUAD in the picker the user has open, and leaves it there.
///
/// The quiet half of `test_battle`: same ids, same picker, no start. It is
/// what the subject dialog's **Pick** press does — "put these champions on
/// the board and let me look at them" — so the user keeps the decision to
/// fight.
///
/// A WRITE into a live account, and deliberately the narrowest one: no fight
/// switch is touched (only the Vault / reserve box a vaulted champion needs,
/// `open_picker_squad`), nothing is navigated, and no picker open is a
/// refusal rather than a hunt for one.
///
/// With `size`, `champs` is a POOL in rank order: the first `size` of them
/// the picker lets in are fielded, the rest passed over (`select_pool`).
#[tauri::command]
async fn picker_select(
    link: games::Link,
    champs: Vec<(i64, String, Option<i64>)>,
    size: Option<usize>,
) -> Result<BattleTestReport, String> {
    reach_game(&link).await?;
    let (dialog, hero_ids, missing) = open_picker_squad(&link, &champs).await?;
    // What the GAME says it holds afterwards, not what was asked for: a row
    // the mode locks out refuses its pick without failing the call.
    let standing = match size {
        Some(n) => autopilot::heroes_selection::select_pool(&link, &dialog, &hero_ids, n).await,
        None => autopilot::heroes_selection::select_squad(&link, &dialog, &hero_ids).await,
    }
    .map_err(appconfig::link_rejection)?;
    Ok(BattleTestReport { dialog, hero_ids: standing, missing, joined_running_fight: false })
}

/// Fields a team on the fight the game ALREADY has open and starts it.
///
/// Deliberately navigates nowhere: the champion-selection dialog on screen is
/// the target: a team is a set of champions, never a place to travel to.
/// `champs` is the team's slots as (type_id, name, hero_id) triples; each is
/// resolved to an owned champion INSTANCE id (`resolve_champs`), which is the
/// id space `StartBattle` takes.
///
/// With `size`, `champs` is a POOL in rank order: the first `size` of them
/// the picker lets in are fielded (`pool_ids`), the rest passed over.
#[tauri::command]
async fn test_battle(
    link: games::Link,
    champs: Vec<(i64, String, Option<i64>)>,
    switches: autopilot::heroes_selection::FightSwitches,
    size: Option<usize>,
) -> Result<BattleTestReport, String> {
    reach_game(&link).await?;

    // A fight already in progress needs no picker and no start — the team is
    // on the field. Testing then means "drive this one", which the caller does
    // with the turn runner once this returns.
    if autopilot::battle_drive::hud_input(&link).await.map(|h| h.open).unwrap_or(false) {
        return Ok(BattleTestReport {
            dialog: String::new(),
            hero_ids: Vec::new(),
            missing: Vec::new(),
            joined_running_fight: true,
        });
    }

    let (dialog, hero_ids, missing) = open_picker_squad(&link, &champs).await?;
    let hero_ids = match size {
        Some(n) => autopilot::heroes_selection::pool_ids(&link, &dialog, &hero_ids, n)
            .await
            .map_err(appconfig::link_rejection)?,
        None => hero_ids,
    };

    autopilot::heroes_selection::start_with(&link, &dialog, &hero_ids, switches)
        .await
        .map_err(appconfig::link_rejection)?;

    Ok(BattleTestReport { dialog, hero_ids, missing, joined_running_fight: false })
}

/// Whether a champion picker the app can field a team on is open — what the
/// Battle page's Play waits for after opening a fight's place, before it
/// fields the team with `test_battle`. A read; nothing is touched.
#[tauri::command]
async fn picker_open(link: games::Link) -> Result<bool, String> {
    Ok(autopilot::heroes_selection::open_dialog(&link).await.is_some())
}

/// The champions (hero instance ids) who fought the Hydra this rotation, on
/// any difficulty — the game takes each once. None when it will not read.
/// A read; nothing is opened.
#[tauri::command]
async fn hydra_used_heroes(link: games::Link) -> Result<Option<Vec<i64>>, String> {
    Ok(autopilot::heroes_selection::hydra_used_heroes(&link).await)
}

/// Why the Hydra would refuse these champions (hero instance ids) — some
/// fought there this rotation — or None when it takes them. The same rule the
/// start itself applies. A read; nothing is opened.
#[tauri::command]
async fn hydra_refusal(link: games::Link, hero_ids: Vec<i64>) -> Result<Option<UiMsg>, String> {
    Ok(autopilot::heroes_selection::hydra_refusal(&link, &hero_ids).await)
}

/// The squad the OPEN champion picker holds right now, by hero instance id —
/// `None` when no picker is on screen.
///
/// A live read with no memory: the ids are the game's own answer this instant,
/// and they stop existing the moment the player closes the picker. Anything
/// showing them must treat `None` as "nothing to offer" rather than as an
/// error, which is why a failed read answers `None` too — a picker that is
/// open but unreadable offers exactly as much as one that is closed.
#[tauri::command]
async fn picker_squad(link: games::Link) -> Result<Option<Vec<i64>>, String> {
    let Some(dialog) = autopilot::heroes_selection::open_dialog(&link).await else {
        return Ok(None);
    };
    Ok(autopilot::heroes_selection::selected_ids(&link, &dialog).await.ok())
}

/// The game's Saved Teams the OPEN champion picker holds selected, by preset
/// id — empty when it holds none, `None` when no picker is on screen or the
/// read fails. Read before a run leaves the picker: reopening the stage shows
/// the team last PLAYED there and forgets a Saved Team chosen but not played
/// (SSOT `arena.savedTeams._selectedComment`), so the run puts it back.
#[tauri::command]
async fn picker_presets(link: games::Link) -> Result<Option<Vec<i64>>, String> {
    let Some(dialog) = autopilot::heroes_selection::open_dialog(&link).await else {
        return Ok(None);
    };
    Ok(autopilot::heroes_selection::selected_presets(&link, &dialog).await)
}

/// WHERE the open champion picker's fight is, as the game's own stage id —
/// `None` when no picker is on screen, or one is but does not carry the getter.
///
/// The stage id is the handle because it is the only one that ANSWERS: the
/// picker's `get_RegionTypeId`/`get_AreaTypeId` return opaque enum boxes, and
/// the dialog's own name cannot tell Dragon's Lair from Spider's Den — one
/// dungeon picker serves six Observatory bonus rows (SSOT
/// `heroesSelection._stageIdComment`). A caller wanting the region resolves it
/// from the id.
///
/// A live read with no memory, exactly like [`picker_squad`]: an unreadable
/// picker answers `None` rather than erroring, because a picker that will not
/// say where it is offers as much as one that is closed.
#[tauri::command]
async fn picker_stage(link: games::Link) -> Result<Option<i64>, String> {
    let Some(dialog) = autopilot::heroes_selection::open_dialog(&link).await else {
        return Ok(None);
    };
    let hs = &gamelink::surface::surface().heroes_selection;
    let Ok(read) = link.context_call_read(&dialog, None, &hs.stage_id).await else {
        return Ok(None);
    };
    // The bridge renders a zero-arg call's return under `returned`; an int
    // lands as `{"int": …}`. A stage id of 0 is "no stage", not a stage.
    Ok(read
        .get("returned")
        .and_then(|r| r.get("int").or_else(|| r.get("long")))
        .and_then(serde_json::Value::as_i64)
        .filter(|id| *id > 0))
}

/// The open picker's fight switches as the game shows them — `None` when no
/// picker is on screen. A live read like [`picker_stage`]: the Battle screen
/// seeds its team-in-the-game from it, so Play sets each box to what the
/// user already chose in the game rather than to a default.
#[tauri::command]
async fn picker_switches(
    link: games::Link,
) -> Result<Option<autopilot::heroes_selection::FightSwitches>, String> {
    let Some(dialog) = autopilot::heroes_selection::open_dialog(&link).await else {
        return Ok(None);
    };
    Ok(Some(autopilot::heroes_selection::read_switches(&link, &dialog).await))
}

/// The full champion roster (raw bridge payload) — team pickers and the
/// battle-plan builder read names/ids from it.
#[tauri::command]
async fn champions_list(link: games::Link) -> Result<serde_json::Value, String> {
    link.champions_raw().await.map_err(appconfig::link_rejection)
}

/// Where every exported file goes: `Downloads/Rüstmeister`.
pub(crate) fn export_dir(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    use tauri::Manager;
    Ok(app.path().download_dir().map_err(appconfig::internal)?.join("Rüstmeister"))
}

/// Saves an exported file (e.g. a rendered replay video) under
/// `Downloads/Rüstmeister/` and returns the full path.
#[tauri::command]
async fn save_export(
    app: tauri::AppHandle,
    file_name: String,
    data_b64: String,
) -> Result<String, String> {
    use base64::Engine;
    let bytes =
        base64::engine::general_purpose::STANDARD.decode(data_b64).map_err(appconfig::internal)?;
    // Keep the name a plain file name — no path separators.
    let safe: String =
        file_name.chars().map(|c| if matches!(c, '/' | '\\' | ':') { '_' } else { c }).collect();
    let path = export_dir(&app)?.join(safe);
    appconfig::write_atomic(&path, &bytes).map_err(appconfig::cannot_save)?;
    Ok(path.display().to_string())
}

/// Live battle snapshot (mode-agnostic): both teams' units with identity, HP,
/// turn meter, stats, skills+cooldowns, status, and buffs/debuffs. Returns
/// `in_battle: false` when no fight is active. Read-only; poll for updates.
#[tauri::command]
async fn battle_state(link: games::Link) -> Result<autopilot::battle::BattleSnapshot, String> {
    let mut snap = autopilot::battle::read(&link).await.map_err(appconfig::link_rejection)?;
    let builds = snap.setup.as_ref().map(|s| s.builds.clone()).unwrap_or_default();
    trackers::decorate(&mut snap, &builds, damage::corpus());
    Ok(snap)
}

/// The Chimera trials, read off the boss. Empty in every other mode (and
/// before the boss carries them). Read-only, and NOT folded into
/// `battle_state`: it is 27+ extra reads that only Chimera has any use for,
/// and the snapshot is polled every turn.
#[tauri::command]
async fn battle_trials(link: games::Link) -> Result<Vec<autopilot::battle::TrialView>, String> {
    Ok(autopilot::battle::read_trials(&link).await)
}

/// The Chimera trials' wording, by trial id, as the game's Trials panel shows
/// it (markup kept). Static text: it answers outside a fight too.
#[tauri::command]
async fn trial_texts(
    link: games::Link,
    ids: Vec<i64>,
) -> Result<std::collections::HashMap<i64, String>, String> {
    Ok(autopilot::battle::trial_texts(&link, &ids).await.into_iter().collect())
}

/// The battle HUD's driver-facing state: dialog open, waiting for input,
/// in-game Auto flag, turn counter, the acting champ's castable skills.
/// Read-only — the half-auto loop polls this.
#[tauri::command]
async fn battle_hud_input(link: games::Link) -> Result<autopilot::battle_drive::HudInput, String> {
    autopilot::battle_drive::hud_input(&link).await.map_err(appconfig::link_rejection)
}

/// Whether a battle is on screen (its HUD answers) — ONE read, where
/// `battle_hud_input` reads the whole skill bar. What a wait for a battle to
/// come or go polls. Read-only. An error when the game did not answer, so a
/// wait for the battle to GO can tell a freeze from an ending.
#[tauri::command]
async fn battle_on_screen(link: games::Link) -> Result<bool, String> {
    link.battle_on_screen_read().await.map_err(appconfig::link_rejection)
}

/// Whether the player is in a match the app must not pull the game out of:
/// a battle on screen, or a Live Arena search or draft
/// (`GameLink::match_on_screen_read`). What a routine waits on before it
/// touches the screen. Read-only. An error when the game did not answer.
#[tauri::command]
async fn match_on_screen(link: games::Link) -> Result<bool, String> {
    link.match_on_screen_read().await.map_err(appconfig::link_rejection)
}

/// Whether a result screen is up, whatever its mode — how a QUICK battle is
/// known to be over: it has no HUD, and some (the Demon Lord's) play an
/// overlay on their own timers before the result comes. Read-only.
#[tauri::command]
async fn battle_result_up(link: games::Link) -> Result<bool, String> {
    Ok(autopilot::dungeon::finish_up(&link).await
        || autopilot::dungeon::quick_result_up(&link).await)
}

/// WRITE PATH: turns the running fight's Auto OFF, so the next turn waits
/// for the player — the Run card's Pause during a battle fought by hand.
/// True when Auto had to be turned off. Only ever
/// called from an explicit user action.
#[tauri::command]
async fn battle_auto_off(link: games::Link) -> Result<bool, String> {
    autopilot::battle_drive::ensure_manual(&link).await.map_err(appconfig::link_rejection)
}

/// WRITE PATH: turns the running fight's Auto back ON — Resume of a run
/// whose Auto battle Pause handed to the player. True when it had to.
#[tauri::command]
async fn battle_auto_on(link: games::Link) -> Result<bool, String> {
    autopilot::battle_drive::ensure_auto(&link).await.map_err(appconfig::link_rejection)
}

/// WRITE PATH: presses Continue on the pause the game raises itself near its
/// turn cap — the battle runner, while it drives the fight. `false` when
/// that pause is not up; the player's own pause is never pressed.
#[tauri::command]
async fn battle_resume_turn_limit(link: games::Link) -> Result<bool, String> {
    autopilot::battle_drive::resume_turn_limit(&link).await.map_err(appconfig::link_rejection)
}

/// WRITE PATH: one-turn in-game-auto flick (Auto ON → one allied action →
/// Auto OFF). Only ever called from an explicit user action (Apply buttons).
#[tauri::command]
async fn battle_flick_auto(
    link: games::Link,
) -> Result<autopilot::battle_drive::FlickReport, String> {
    autopilot::battle_drive::flick_auto(&link).await.map_err(appconfig::link_rejection)
}

/// WRITE PATH: casts a KIT skill (index in `kit_skill_ids` order) on a chosen
/// target (battle-instance id) — the engine's own manual-cast path, solved
/// live: build the command, then let the battle loop execute it. The report
/// says what actually happened; callers fall back to the flick on a miss.
#[tauri::command]
async fn battle_cast(
    link: games::Link,
    kit_index: i64,
    skill_type_id: i64,
    target_hero_id: i64,
    target_label: Option<String>,
) -> Result<autopilot::battle_drive::CastReport, String> {
    autopilot::battle_drive::cast_skill(
        &link,
        kit_index,
        skill_type_id,
        target_hero_id,
        target_label.as_deref().unwrap_or("target"),
    )
    .await
    .map_err(appconfig::link_rejection)
}

/// WRITE PATH: gives the running fight up (`ClientBattleMode.GiveUp()`) —
/// the plan tree's END skill priority. Ends the battle for the whole team, so it only
/// ever runs off a skill priority the user authored.
#[tauri::command]
async fn battle_give_up(
    link: games::Link,
) -> Result<autopilot::battle_drive::GiveUpReport, String> {
    autopilot::battle_drive::give_up(&link).await.map_err(appconfig::link_rejection)
}

/// The complete recorded action timeline of the current fight (every turn's
/// action: caster, skill, target). Read on demand, not per poll.
#[tauri::command]
async fn battle_log(link: games::Link) -> Result<Vec<autopilot::battle::BattleAction>, String> {
    autopilot::battle::read_log(&link).await.map_err(appconfig::link_rejection)
}

/// The engine's per-source stat breakdown (leader aura / artifacts / arena /
/// relic / blessing / empower / …) for one live-battle unit. On-demand read
/// for the detail panel's Loadout tab.
#[tauri::command]
async fn battle_bonuses(
    link: games::Link,
    team_index: usize,
    slot: usize,
) -> Result<std::collections::BTreeMap<String, autopilot::battle::BonusContribution>, String> {
    autopilot::battle::read_bonuses(&link, team_index, slot)
        .await
        .map_err(appconfig::link_rejection)
}

/// Caches resolved icon data-URIs by `"kind:id"`, in memory AND as PNG files
/// in the app-data icon index. The real PNGs come from the game at runtime and
/// never change once resolved — persisting them means imported recordings
/// render full art with NO bridge/game running (names are already baked into
/// exports; icons were the only live dependency). Unavailable icons aren't
/// cached, so a later request retries once the game has loaded that bundle.
///
/// Minimum spacing between BRIDGE icon fetches. Every miss costs the game a
/// main-thread bundle scan, and an unpaced roster-wide warmup (1,600 ids)
/// has crashed the client before — the gate below serializes all bridge
/// icon traffic app-wide and paces it; memory/disk hits never wait.
const ICON_BRIDGE_GAP: std::time::Duration = std::time::Duration::from_millis(150);

/// How many ids one batched bridge call may ask for. The pacing gate bounds
/// how OFTEN the game is asked; this bounds how much each ask costs it, so a
/// vault-sized request can still never hand the client one enormous job.
const ICON_BATCH_MAX: usize = 48;

/// Icon kinds the boot warm pulls into memory wholesale (see
/// [`IconCache::warm_from_disk`]).
///
/// These are the SMALL, DENSELY-REUSED corpora: a few hundred sprites that one
/// screen can ask for all at once (a gear grid draws hundreds of pieces from a
/// few dozen images; an effect picker shows the whole set). Holding them costs
/// a handful of MB and removes them from the per-icon path entirely.
///
/// `hero` is deliberately NOT here. Avatars are the biggest corpus by far
/// (~1,080 files, ~70 MB as base64 — more than everything else combined) and
/// they have none of the problem this fixes: a roster row shows ONE avatar,
/// resolved once and memoised, never hundreds of a shared sprite at once.
/// Warming them would trade a large permanent memory cost for no latency win,
/// so they keep resolving through the ordinary per-key disk path.
const ICON_WARM_KINDS: &[&str] = &[
    appconfig::ICON_KIND_ARTIFACT,
    appconfig::ICON_KIND_EFFECT,
    appconfig::ICON_KIND_SKILL,
    appconfig::ICON_KIND_MARKER,
    appconfig::ICON_KIND_RESOURCE,
];

#[derive(Default)]
struct IconCache {
    mem: Mutex<std::collections::HashMap<String, String>>,
    /// The on-disk index directory (`<app-data>/icon-index`); None if app-data
    /// could not be resolved (memory-only fallback).
    dir: Option<std::path::PathBuf>,
    /// Every `"kind:id"` the index directory holds a file for — the sidecar
    /// [`IconCache::KEYS_FILE`] made readable (see [`IconCache::remember_key`]).
    known: Mutex<std::collections::HashSet<String>>,
    /// Set once the boot warm has filled `known` from the index. From then on
    /// `known` is the whole truth about the disk, so [`IconCache::load`] skips
    /// the read for a key it lacks; before then it still has to look.
    indexed: std::sync::atomic::AtomicBool,
    /// artifact id -> sprite name, the map that makes the persisted gear art
    /// REACHABLE offline (see [`IconCache::NAMES_FILE`]). `None` records an id
    /// the game itself has no art for, so we don't re-ask for it every session.
    artifact_names: Mutex<std::collections::HashMap<i64, Option<String>>>,
    /// Serializes bridge fetches (see [`ICON_BRIDGE_GAP`]); holds the time
    /// the last bridge fetch finished.
    bridge_gate: tokio::sync::Mutex<Option<std::time::Instant>>,
    /// The client version area art is kept under ([`resolve_art`]): the
    /// last one the game reported, this session or before
    /// ([`IconCache::ART_VERSION_FILE`]).
    art_version: Mutex<Option<String>>,
}

impl IconCache {
    /// Sidecar listing the keys the index holds, `<kind>\t<id>` per line.
    const KEYS_FILE: &'static str = "keys.tsv";
    /// The client version the area art on disk was fetched under — so art is
    /// found offline, and a game update (a different version) fetches anew.
    const ART_VERSION_FILE: &'static str = "art-version.txt";

    /// The client version area art is keyed by: this session's, else the one
    /// on disk. None before the game has ever answered.
    fn art_version(&self) -> Option<String> {
        if let Some(v) = self.art_version.lock().unwrap().clone() {
            return Some(v);
        }
        let v = std::fs::read_to_string(self.dir.as_ref()?.join(Self::ART_VERSION_FILE)).ok()?;
        let v = v.trim().to_string();
        (!v.is_empty()).then(|| {
            *self.art_version.lock().unwrap() = Some(v.clone());
            v
        })
    }

    /// Records the version the game reports. A new one (a game update)
    /// deletes the art kept under every other version: it is never asked
    /// for again, and each version would otherwise leave its PNGs behind.
    /// `keys.tsv` keeps their lines; a key whose file is gone is a miss.
    fn set_art_version(&self, v: &str) {
        if self.art_version().as_deref() == Some(v) {
            return;
        }
        *self.art_version.lock().unwrap() = Some(v.to_string());
        let Some(dir) = self.dir.as_ref() else { return };
        if let Err(e) = appconfig::write_atomic(&dir.join(Self::ART_VERSION_FILE), v.as_bytes()) {
            log::debug!("icon index: could not record the art version: {e}");
        }
        // `file_for` mangles the whole key, so this version's files end in
        // the mangled `@<version>`, whatever the art's name: `art_@1.2` is
        // `art__1_2.png`, and every `<name>@1.2` ends in `_1_2.png`. (A
        // version that ends another, `0.1.2` after `1.2`, is kept, never
        // the reverse: a miss only leaves a file behind.)
        let probe = Self::file_for(dir, ICON_KIND_ART, &format!("@{v}"));
        let Some(keep) = probe.file_name().and_then(|n| n.to_str()) else { return };
        let keep = &keep[ICON_KIND_ART.len() + 1..];
        let prefix = format!("{ICON_KIND_ART}_");
        for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
            let name = entry.file_name();
            let Some(name) = name.to_str() else { continue };
            if name.starts_with(&prefix) && name.ends_with(".png") && !name.ends_with(keep) {
                if let Err(e) = std::fs::remove_file(entry.path()) {
                    log::debug!("icon index: could not prune {name}: {e}");
                }
            }
        }
    }

    /// The cheap tiers: memory, then the disk index (promoted into memory).
    /// Every resolver asks this before the game is asked anything.
    fn recall(&self, kind: &str, id: &str) -> Option<String> {
        let key = format!("{kind}:{id}");
        if let Some(hit) = self.mem.lock().unwrap().get(&key).cloned() {
            return Some(hit);
        }
        let hit = self.load(kind, id)?;
        self.mem.lock().unwrap().insert(key, hit.clone());
        Some(hit)
    }

    /// Keeps a resolved icon: on disk and in memory.
    fn keep(&self, kind: &str, id: &str, uri: &str) {
        self.store(kind, id, uri);
        self.mem.lock().unwrap().insert(format!("{kind}:{id}"), uri.to_string());
    }

    /// Waits for this caller's turn at the bridge (see [`ICON_BRIDGE_GAP`]).
    /// The caller holds the guard for its whole fetch and writes the time it
    /// finished into it, so the next caller is paced from then.
    async fn bridge_turn(&self) -> tokio::sync::MutexGuard<'_, Option<std::time::Instant>> {
        let gate = self.bridge_gate.lock().await;
        if let Some(last) = *gate {
            let since = last.elapsed();
            if since < ICON_BRIDGE_GAP {
                tokio::time::sleep(ICON_BRIDGE_GAP - since).await;
            }
        }
        gate
    }

    /// Sidecar mapping artifact id -> sprite name, `<id>\t<name>` per line
    /// (an empty name = the game has no art for that piece).
    ///
    /// Gear art is the one kind whose cache key is NOT something our own data
    /// carries: a piece is an id, but its sprite is keyed by NAME, and only the
    /// game knows which. Without this the 344 artifact PNGs in the index are
    /// unreachable with no bridge up — the art is there, nothing can name it —
    /// which is why gear stayed blank offline while champion avatars (keyed by
    /// an id we already hold) appeared instantly. The map never changes once
    /// resolved, exactly like the PNGs it indexes.
    const NAMES_FILE: &'static str = "artifact-names.tsv";

    /// A `"kind:id"` key as a safe PNG filename (`kind_id.png`).
    fn file_for(dir: &std::path::Path, kind: &str, id: &str) -> std::path::PathBuf {
        let safe: String = format!("{kind}_{id}")
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
            .collect();
        dir.join(format!("{safe}.png"))
    }

    /// Disk lookup: the PNG re-encoded as the data URI the frontend uses.
    /// A key the index does not hold is a miss without touching the disk —
    /// every first sight of new art would otherwise cost a failed `fs::read`.
    /// (A pre-sidecar file whose name `file_for` cannot reproduce is not in
    /// `known`; it is fetched again once, which also files it properly.)
    fn load(&self, kind: &str, id: &str) -> Option<String> {
        use base64::Engine;
        let dir = self.dir.as_ref()?;
        if self.indexed.load(std::sync::atomic::Ordering::Acquire)
            && !self.known.lock().unwrap().contains(&format!("{kind}:{id}"))
        {
            return None;
        }
        let bytes = std::fs::read(Self::file_for(dir, kind, id)).ok()?;
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        Some(format!("data:image/png;base64,{b64}"))
    }

    /// Persists a resolved icon; failures only cost offline availability.
    fn store(&self, kind: &str, id: &str, uri: &str) {
        use base64::Engine;
        let Some(dir) = self.dir.as_ref() else { return };
        let Some(b64) = uri.strip_prefix("data:image/png;base64,") else { return };
        let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64) else { return };
        // Atomic, so a crash leaves no torn PNG under a key `known` vouches
        // for. The staging file ends in `.tmp`, never `.png`, so the boot
        // warm's directory scan cannot pick it up.
        if let Err(e) = appconfig::write_atomic(&Self::file_for(dir, kind, id), &bytes) {
            log::debug!("icon index write failed for {kind}:{id}: {e}");
            return;
        }
        self.remember_key(kind, id);
    }

    /// Records that `kind:id` has a file in the index. [`Self::file_for`] is
    /// deliberately lossy (a sprite name like `Speed_Helmet.2` and `Speed_Helmet_2`
    /// share a filename), so the index cannot be read back by parsing filenames —
    /// this sidecar is the only honest way to know which KEYS the directory holds.
    /// One line per key, append-only; duplicates are harmless (the loader dedupes).
    fn remember_key(&self, kind: &str, id: &str) {
        use std::io::Write;
        let Some(dir) = self.dir.as_ref() else { return };
        let mut known = self.known.lock().unwrap();
        if !known.insert(format!("{kind}:{id}")) {
            return; // already recorded this session
        }
        drop(known);
        let path = dir.join(Self::KEYS_FILE);
        match std::fs::OpenOptions::new().create(true).append(true).open(&path) {
            Ok(mut f) => {
                if let Err(e) = writeln!(f, "{kind}\t{id}") {
                    log::debug!("icon key index append failed for {kind}:{id}: {e}");
                }
            }
            Err(e) => log::debug!("icon key index unavailable: {e}"),
        }
    }

    /// Reads the persisted artifact id -> sprite-name map into memory. Called
    /// alongside the icon warm at boot, so gear resolves offline from the very
    /// first render instead of waiting for a bridge that may never come up.
    fn load_artifact_names(&self) -> usize {
        let Some(dir) = self.dir.as_ref() else { return 0 };
        let Ok(text) = std::fs::read_to_string(dir.join(Self::NAMES_FILE)) else { return 0 };
        let mut names = self.artifact_names.lock().unwrap();
        for line in text.lines() {
            let Some((id, name)) = line.split_once('\t') else { continue };
            let Ok(id) = id.trim().parse::<i64>() else { continue };
            // Append-only, so a later line is the fresher answer for that id.
            names.insert(id, if name.is_empty() { None } else { Some(name.to_owned()) });
        }
        names.len()
    }

    /// Records what the game answered for these ids. Append-only like
    /// [`Self::KEYS_FILE`]; only ids whose answer is NEW are written, so a view
    /// re-asking for the same build doesn't grow the file.
    fn remember_artifact_names(
        &self,
        answered: &std::collections::HashMap<String, Option<String>>,
    ) {
        use std::io::Write;
        let mut fresh: Vec<(i64, Option<String>)> = Vec::new();
        {
            let mut names = self.artifact_names.lock().unwrap();
            for (id, name) in answered {
                let Ok(id) = id.parse::<i64>() else { continue };
                if names.get(&id) == Some(name) {
                    continue; // already known, same answer
                }
                names.insert(id, name.clone());
                fresh.push((id, name.clone()));
            }
        }
        if fresh.is_empty() {
            return;
        }
        let Some(dir) = self.dir.as_ref() else { return };
        let path = dir.join(Self::NAMES_FILE);
        match std::fs::OpenOptions::new().create(true).append(true).open(&path) {
            Ok(mut f) => {
                let mut buf = String::new();
                for (id, name) in fresh {
                    buf.push_str(&format!("{id}\t{}\n", name.unwrap_or_default()));
                }
                if let Err(e) = f.write_all(buf.as_bytes()) {
                    log::debug!("artifact name index append failed: {e}");
                }
            }
            Err(e) => log::debug!("artifact name index unavailable: {e}"),
        }
    }

    /// Loads the persisted index for [`ICON_WARM_KINDS`] into memory in ONE
    /// pass at boot.
    ///
    /// Without this every cached icon still cost a Tauri IPC round-trip plus a
    /// `std::fs::read` on its first use in a session — hundreds of them, one at
    /// a time, for art already sitting on disk. Those corpora are small and
    /// static (sprite art never changes once resolved), so reading them up
    /// front turns every later lookup into a map hit and leaves the paced
    /// bridge path for genuinely new art only.
    ///
    /// Best-effort throughout: a missing/corrupt sidecar or unreadable file just
    /// means those keys resolve the old way.
    ///
    /// The locks are taken only to publish, never across the reads. Warming is
    /// hundreds of `fs::read`s plus a base64 encode apiece; holding `mem` for
    /// that would block every icon lookup in the app for the whole warm — the
    /// opposite of the point, and on the exact path this is meant to speed up.
    fn warm_from_disk(&self) -> usize {
        use base64::Engine;
        let Some(dir) = self.dir.as_ref() else { return 0 };

        // Pass 1: which keys the index holds, from the sidecar and (for indexes
        // predating it) from filenames that reproduce EXACTLY — an id is only
        // recoverable when `file_for`'s mangling was a no-op, true for the
        // numeric ids (hero/skill) and underscored sprite names (artifact) that
        // make up the corpus. A file whose key can't be reproduced is skipped:
        // it still resolves through the ordinary per-key disk path, and guessing
        // would risk serving one sprite's art under another's name.
        let text = std::fs::read_to_string(dir.join(Self::KEYS_FILE)).unwrap_or_default();
        let mut keys: Vec<(String, String)> = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for line in text.lines() {
            let Some((kind, id)) = line.split_once('\t') else { continue };
            if kind.is_empty() || id.is_empty() || !seen.insert(format!("{kind}:{id}")) {
                continue;
            }
            keys.push((kind.to_owned(), id.to_owned()));
        }
        if let Ok(entries) = std::fs::read_dir(dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.extension().and_then(|e| e.to_str()) != Some("png") {
                    continue;
                }
                let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else { continue };
                let Some((kind, id)) = stem.split_once('_') else { continue };
                if kind.is_empty() || id.is_empty() {
                    continue;
                }
                // Round-trip guard: only trust names file_for would have produced.
                if Self::file_for(dir, kind, id) != path {
                    continue;
                }
                if seen.insert(format!("{kind}:{id}")) {
                    keys.push((kind.to_owned(), id.to_owned()));
                }
            }
        }

        // Every key the index holds is now knowable, whichever pass found it.
        {
            let mut known = self.known.lock().unwrap();
            known.extend(seen);
        }
        self.indexed.store(true, std::sync::atomic::Ordering::Release);

        // Pass 2: read the warmed kinds OUTSIDE the lock, publishing each icon
        // as it lands so lookups racing the warm see progress instead of a stall.
        let mut loaded = 0usize;
        for (kind, id) in keys {
            if !ICON_WARM_KINDS.contains(&kind.as_str()) {
                continue;
            }
            let key = format!("{kind}:{id}");
            if self.mem.lock().unwrap().contains_key(&key) {
                continue;
            }
            let Ok(bytes) = std::fs::read(Self::file_for(dir, &kind, &id)) else { continue };
            let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
            self.mem.lock().unwrap().insert(key, format!("data:image/png;base64,{b64}"));
            loaded += 1;
        }
        loaded
    }
}

/// Skill id → the sprite the GAME draws it with, read off its own skill
/// records by scripts/sync-bundle-icons.mjs (docs/reference/data/
/// skill-icons.json; "" = the game draws none). The UI's shipped-art lookup
/// reads the same file. Empty only if the embedded file does not parse, and
/// then every skill falls back to the slot guess below.
fn skill_icons() -> &'static std::collections::HashMap<i64, String> {
    static MAP: std::sync::OnceLock<std::collections::HashMap<i64, String>> =
        std::sync::OnceLock::new();
    MAP.get_or_init(|| {
        const RAW: &str = include_str!(concat!(env!("OUT_DIR"), "/skill-icons.json"));
        #[derive(serde::Deserialize)]
        struct File {
            icons: std::collections::HashMap<String, String>,
        }
        serde_json::from_str::<File>(RAW)
            .map(|f| {
                f.icons.into_iter().filter_map(|(k, v)| k.parse().ok().map(|k| (k, v))).collect()
            })
            .unwrap_or_default()
    })
}

/// The icon-cache kind a skill is kept under once [`skill_icons`] names its
/// sprite: keyed by that name, not by the skill id.
const SKILL_SPRITE_KIND: &str = "skill-sprite";

/// The data URI of a bridge icon reply (`{png: <base64>, …}`), or None.
fn png_uri(reply: &serde_json::Value) -> Option<String> {
    reply.get("png").and_then(|p| p.as_str()).map(|b64| format!("data:image/png;base64,{b64}"))
}

/// Skill id → (hero base id, form, slot), GENERATED from the corpora
/// (docs/reference/data/skill-slots.json, `npm run gen:slots`). For a skill
/// [`skill_icons`] lacks (newer than the last sync) it is the GUESS at which
/// atlas sprite draws it. Empty (every skill falls back to the id arithmetic)
/// only if the embedded file does not parse.
fn skill_slots() -> &'static std::collections::HashMap<i64, (i64, i64, i64)> {
    // With the slots of champions learned from the client (`learned.rs`).
    static MAP: learned::Cached<std::collections::HashMap<i64, (i64, i64, i64)>> =
        learned::Cached::new();
    MAP.get(|| {
        const RAW: &str = include_str!(concat!(env!("OUT_DIR"), "/skill-slots.json"));
        #[derive(serde::Deserialize)]
        struct File {
            slots: std::collections::HashMap<String, (i64, i64, i64)>,
        }
        let mut map: std::collections::HashMap<i64, (i64, i64, i64)> =
            serde_json::from_str::<File>(RAW)
                .map(|f| {
                    f.slots
                        .into_iter()
                        .filter_map(|(k, v)| k.parse().ok().map(|k| (k, v)))
                        .collect()
                })
                .unwrap_or_default();
        // A learned kit wins where it reads the same hero's own id space (a
        // skill inserted mid-kit moves the ones after it); the generated
        // file's boss-family and NPC-twin readings, which name another
        // hero's atlas, stand.
        for (id, slot) in learned::skill_slots() {
            match map.get(id) {
                Some(have) if have.0 != slot.0 => {}
                _ => {
                    map.insert(*id, *slot);
                }
            }
        }
        map
    })
}

/// The real game icon for an entity as a `data:image/png;base64,...` URI, or
/// `None` if the game hasn't loaded that art yet (frontend shows a fallback).
/// `kind` is one of the `appconfig::ICON_KIND_*` kinds.
#[tauri::command]
async fn icon(
    link: games::Link,
    cache: State<'_, std::sync::Arc<IconCache>>,
    kind: String,
    id: String,
) -> Result<Option<String>, String> {
    Ok(resolve_icon(&link, &cache, &kind, &id).await)
}

/// The one icon-resolution path (memory → disk index → paced bridge fetch
/// with the per-kind sprite fallbacks) — shared by the `icon` command and
/// the battle-time effect-icon warm.
async fn resolve_icon(link: &GameLink, cache: &IconCache, kind: &str, id: &str) -> Option<String> {
    if kind == ICON_KIND_ART {
        return resolve_art(link, cache, id).await;
    }
    // A skill the game's own records name IS that sprite — exact, and final:
    // an empty name means the game draws no icon, so nothing is guessed. It is
    // cached under the sprite's NAME, so neither a picture guessed for the id
    // before the map existed nor one from a later remap can answer for it.
    let named = (kind == appconfig::ICON_KIND_SKILL)
        .then(|| id.parse::<i64>().ok().and_then(|n| skill_icons().get(&n)))
        .flatten();
    if named.is_some_and(|n| n.is_empty()) {
        return None;
    }
    let (kind, id) = match named {
        Some(name) => (SKILL_SPRITE_KIND, name.as_str()),
        None => (kind, id),
    };
    // The persistent icon index resolves recordings offline (no bridge).
    if let Some(hit) = cache.recall(kind, id) {
        return Some(hit);
    }
    let fetch_png = |id: String| {
        let link = link.clone();
        let kind = kind.to_string();
        async move {
            // Bundle not loaded / no such id — retry later, don't cache.
            link.icon(&kind, &id).await.ok().as_ref().and_then(png_uri)
        }
    };
    // From here on the game gets asked — one caller at a time, paced, so a
    // warmup sweep can never flood the client's main thread (see
    // ICON_BRIDGE_GAP). The gate spans the fallback fetches too.
    let mut gate = cache.bridge_turn().await;
    let mut uri = if named.is_some() {
        link.icon_by_name(id).await.ok().as_ref().and_then(png_uri)
    } else {
        fetch_png(id.to_string()).await
    };
    if uri.is_none() && kind == appconfig::ICON_KIND_HERO {
        // The corpus names the sprite a champion is DRAWN from where it is not
        // her own id (Bystophus 980 → HeroAvatars/21110, a campaign-boss id —
        // SSOT heroType._visualComment). Asked before the id arithmetic below,
        // none of which can reach such a name.
        if let Some(name) = id.parse::<i64>().ok().and_then(crate::damage::hero_avatar_name) {
            uri = fetch_png(name).await;
        }
    }
    if uri.is_none() && kind == appconfig::ICON_KIND_HERO {
        // Double-ascended champions carry variant type ids; their avatar sprite
        // is registered under the variant-0 base form (verified live — see the
        // SSOT icons comment). Same divisor as the skill-kit id rule.
        if let Ok(n) = id.parse::<i64>() {
            let base = gamelink::surface::surface().battle.skill_kit.base_type(n);
            if base != n {
                uri = fetch_png(base.to_string()).await;
            }
            if uri.is_none() {
                // Special-acquisition champions have NO id-named bundle asset —
                // their portrait is an atlas sub-sprite `{id}_avatar`, findable
                // by name once the game has rendered them (SSOT icons comment;
                // Duhr 6480). The normal UI retry then picks it up here.
                let suffix = &gamelink::surface::surface().icons.avatar_sprite_suffix;
                let mut cands = vec![format!("{n}{suffix}")];
                if base != n {
                    cands.push(format!("{base}{suffix}"));
                }
                for cand in cands {
                    uri = link.icon_by_name(&cand).await.ok().as_ref().and_then(png_uri);
                    if uri.is_some() {
                        break;
                    }
                }
            }
        }
    }
    if uri.is_none() && kind == appconfig::ICON_KIND_SKILL {
        // Only a skill newer than the last sync gets here, so this is a
        // GUESS. Champion KIT sprites are atlas entries named {hero}_f{form}_s{slot}
        // (SSOT icons.skillSprite; captured live via the Alaz showcase). The
        // hero base and slot come from the generated skill-slots map — the
        // same file the UI's shipped-art lookup reads — and only a skill it
        // does not know falls back to the kit id arithmetic; non-kit ids
        // (masteries, blessings) simply miss here and keep their id-named
        // resolution.
        let s = gamelink::surface::surface();
        let sp = &s.icons.skill_sprite;
        let kit = &s.battle.skill_kit;
        if let Ok(n) = id.parse::<i64>() {
            // A skill the slot map does not know may be a SHARED NPC passive,
            // whose art is named for its own id rather than a hero and slot
            // (SSOT icons.skillSprite.sharedNameFormats). Tried first and
            // cheaply; the kit arithmetic below still answers a champion
            // newer than the last dump.
            if uri.is_none() && !skill_slots().contains_key(&n) {
                for fmt in &sp.shared_name_formats {
                    let name = fmt.replace("{skill}", &n.to_string());
                    uri = link.icon_by_name(&name).await.ok().as_ref().and_then(png_uri);
                    if uri.is_some() {
                        break;
                    }
                }
            }
            let (hero_base, form, slot) = match skill_slots().get(&n) {
                Some(&(hero, form, slot)) => (hero, form, slot),
                None => {
                    // A Metamorph's second-body kit id wears the SSOT digit
                    // over its base id — same hero base and slot arithmetic,
                    // next sprite form.
                    let (body, base_id) = kit.metamorph_split(n);
                    let form = sp.default_form + i64::from(body) - 1;
                    (
                        (base_id / kit.skill_id_divisor) * kit.hero_id_divisor,
                        form,
                        base_id % sp.skill_slot_modulo,
                    )
                }
            };
            if uri.is_none() && slot > 0 && hero_base > 0 {
                // Plain champions vs form champions differ only in the sprite
                // name shape — try each SSOT format until one resolves. A
                // LATER form skips the formless shapes: the Chimera's four
                // bodies share one hero id, so `26690_s1` would answer for
                // every one of them and each body drew the Ultimate's art.
                let formats = sp
                    .name_formats
                    .iter()
                    .filter(|f| form == sp.default_form || f.contains("{form}"));
                for fmt in formats {
                    let name = fmt
                        .replace("{hero}", &hero_base.to_string())
                        .replace("{form}", &form.to_string())
                        .replace("{slot}", &slot.to_string());
                    uri = link.icon_by_name(&name).await.ok().as_ref().and_then(png_uri);
                    if uri.is_some() {
                        break;
                    }
                }
            }
        }
    }
    *gate = Some(std::time::Instant::now());
    drop(gate);
    if let Some(u) = &uri {
        cache.keep(kind, id, u);
    }
    uri
}

/// One area's key art (fetched from the game on the
/// user's PC, never shipped). Kept in the icon index under the client's
/// version, so it is fetched once per game version: found on disk under the
/// last version the game reported — the game need not even run. The game is
/// asked only on a miss, and then for its version first: an update since
/// the last fetch files the new art under the new version and prunes the
/// old (see [`IconCache::set_art_version`]). A miss of the game's own (the
/// bundle is resident only once the game has shown its battle-mode screen)
/// caches nothing; the UI asks again later.
async fn resolve_art(link: &GameLink, cache: &IconCache, name: &str) -> Option<String> {
    let kept = cache.art_version();
    if let Some(hit) =
        kept.as_ref().and_then(|v| cache.recall(ICON_KIND_ART, &format!("{name}@{v}")))
    {
        return Some(hit);
    }
    // Both calls reach the game's main thread, so both are paced like every
    // other bridge fetch (see ICON_BRIDGE_GAP): a miss retried until the
    // battle-mode screen shows must not send unpaced status calls.
    let mut gate = cache.bridge_turn().await;
    let uri = art_from_game(link, cache, name, kept.as_deref()).await;
    *gate = Some(std::time::Instant::now());
    drop(gate);
    uri
}

/// [`resolve_art`]'s bridge part, run inside its pacing turn. Offline, the
/// status call fails and the icon call is never made.
async fn art_from_game(
    link: &GameLink,
    cache: &IconCache,
    name: &str,
    kept: Option<&str>,
) -> Option<String> {
    let version = link.status().await.ok()?.game?;
    cache.set_art_version(&version);
    let id = format!("{name}@{version}");
    if kept != Some(version.as_str()) {
        if let Some(hit) = cache.recall(ICON_KIND_ART, &id) {
            return Some(hit);
        }
    }
    let uri = link.icon(ICON_KIND_ART, name).await.ok().as_ref().and_then(png_uri)?;
    cache.keep(ICON_KIND_ART, &id, &uri);
    Some(uri)
}

/// [`icon`] for many ids of one kind, answered in ONE reply.
///
/// Same guarantees as the single command — memory, then the disk index, then
/// the paced bridge — but the ids that need the game go in ONE `/icons` call
/// per chunk instead of one call each. That matters twice over: the bridge
/// walks its asset catalogue once per call rather than once per id, and the
/// [`ICON_BRIDGE_GAP`] pacing gate is paid once per chunk rather than once per
/// icon. A gear view needing 60 sprites cost ~9s of pure gate sleep before;
/// now it is two chunks.
///
/// Ids with no art yet are simply absent from the map (routine — the bundle
/// may not be loaded), exactly like [`icon`] returning `None`.
#[tauri::command]
async fn icons(
    link: games::Link,
    cache: State<'_, std::sync::Arc<IconCache>>,
    kind: String,
    ids: Vec<String>,
) -> Result<std::collections::HashMap<String, String>, String> {
    let mut out = std::collections::HashMap::new();
    if ids.is_empty() {
        return Ok(out);
    }
    // Area art is kept under the game's version (`resolve_art`): the batch
    // path below would file it under its bare name, where no update reaches.
    if kind == ICON_KIND_ART {
        for id in ids {
            if let Some(uri) = resolve_art(&link, &cache, &id).await {
                out.insert(id, uri);
            }
        }
        return Ok(out);
    }

    // Cheap tiers first, so the game is only asked about what's genuinely new.
    // Deduped: many gear pieces share one sprite name, which is the whole
    // reason a batch is worth making.
    let mut wanted: Vec<String> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for id in ids {
        if id.is_empty() || !seen.insert(id.clone()) {
            continue;
        }
        if let Some(hit) = cache.recall(&kind, &id) {
            out.insert(id, hit);
            continue;
        }
        wanted.push(id);
    }
    if wanted.is_empty() {
        return Ok(out);
    }

    for chunk in wanted.chunks(ICON_BATCH_MAX) {
        // One gate acquisition per CHUNK — the pacing that protects the game's
        // main thread, now amortised over a whole batch instead of one sprite.
        let mut gate = cache.bridge_turn().await;
        let csv = chunk.join(",");
        let answer = link.icons(&kind, &csv).await;
        *gate = Some(std::time::Instant::now());
        drop(gate);

        let Ok(value) = answer else { continue }; // bridge down — retry later, cache nothing
        let Some(map) = value.get("icons").and_then(|v| v.as_object()) else { continue };
        for (id, entry) in map {
            let Some(uri) = png_uri(entry) else { continue };
            cache.keep(&kind, id, &uri);
            out.insert(id.clone(), uri);
        }
    }
    Ok(out)
}

/// One-time-per-session warm of the Scenario status-effect icons, kicked
/// off when a battle is first seen: the battle UI is what loads the game's
/// `StatusEffectIcons` bundle, so this is the earliest moment the sprites
/// can resolve. Runs through [`resolve_icon`] — same pacing gate, same
/// persistent index — so after one ordinary battle the optimizer's effect
/// pickers render real art forever, game running or not. Misses (a sprite
/// the bundle doesn't carry) aren't cached and simply retry on a later
/// session's first battle.
async fn warm_effect_icons(link: GameLink, cache: std::sync::Arc<IconCache>) {
    // Let the fight settle before adding paced main-thread asset lookups.
    tokio::time::sleep(std::time::Duration::from_secs(5)).await;
    for def in &gamelink::surface::surface().battle.status_effects {
        let _ = resolve_icon(&link, &cache, appconfig::ICON_KIND_EFFECT, &def.icon).await;
    }
}

/// The game's own icon NAME per artifact id (the sprite `icon(kind =
/// "artifact", …)` serves), for the pieces a view actually shows — the
/// optimizer asks for one build's nine, never the whole vault. Ids with no
/// art yet map to `None`; the caller falls back to the set icon.
///
/// Cached and PERSISTED, because this map is what makes the artifact PNGs in
/// the icon index reachable at all: gear art is keyed by sprite name, and a
/// piece is only an id. When this went to the bridge every time, a client with
/// no game up rendered no gear art whatsoever — while champion avatars, keyed
/// by an id our own data carries, came straight off disk. Now the bridge is
/// asked only for ids no session has ever resolved.
#[tauri::command]
async fn artifact_icon_names(
    link: games::Link,
    cache: State<'_, std::sync::Arc<IconCache>>,
    ids: Vec<i64>,
) -> Result<std::collections::HashMap<String, Option<String>>, String> {
    if ids.is_empty() {
        return Ok(Default::default());
    }
    let mut out = std::collections::HashMap::new();
    let mut unknown: Vec<i64> = Vec::new();
    {
        let names = cache.artifact_names.lock().unwrap();
        for id in &ids {
            match names.get(id) {
                Some(name) => {
                    out.insert(id.to_string(), name.clone());
                }
                None => unknown.push(*id),
            }
        }
    }
    if unknown.is_empty() {
        return Ok(out);
    }

    let csv = unknown.iter().map(|i| i.to_string()).collect::<Vec<_>>().join(",");
    // A bridge that isn't there is not an error when the cache answered: the
    // known pieces still render, and the rest resolve once the game is up.
    let value = match link.artifact_icon_urls(&csv).await {
        Ok(v) => v,
        Err(e) => {
            if out.is_empty() {
                return Err(e.to_string());
            }
            log::debug!("artifact icon names: bridge miss for {} id(s): {e}", unknown.len());
            return Ok(out);
        }
    };
    let mut answered = std::collections::HashMap::new();
    if let Some(map) = value.get("icons").and_then(|v| v.as_object()) {
        for (id, url) in map {
            // The url is a full asset path ("UI/Artifacts/Speed_Helmet"); the
            // icon endpoint keys sprites by basename.
            let name = url
                .as_str()
                .and_then(|u| u.rsplit('/').next())
                .filter(|s| !s.is_empty())
                .map(str::to_owned);
            answered.insert(id.clone(), name);
        }
    }
    cache.remember_artifact_names(&answered);
    out.extend(answered);
    Ok(out)
}

/// Champion-tag display names: `marker id -> name` ("Build I", "Arena Build
/// I"). The game's HeroMarker enum carries internal member names only
/// ("First"), so the tag filter's labels and tooltips come from here. Static
/// per game version; the caller caches it for the session.
#[tauri::command]
async fn marker_names(
    link: games::Link,
) -> Result<std::collections::HashMap<String, String>, String> {
    let value = link.marker_names().await.map_err(appconfig::link_rejection)?;
    let mut out = std::collections::HashMap::new();
    if let Some(map) = value.as_object() {
        for (id, entry) in map {
            if let Some(name) = entry.get("name").and_then(|v| v.as_str()) {
                if !name.is_empty() {
                    out.insert(id.clone(), name.to_owned());
                }
            }
        }
    }
    Ok(out)
}

/// Whether the creator's feed is actually reachable, and where.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SfcFeed {
    listening: bool,
    /// Whether the feed is supposed to be running at all (`sfc.serve`) — as
    /// the config reads NOW. Without this, a user who deliberately turned the
    /// feed off would see the badge report a FAILURE — "port is taken" — for
    /// their own choice.
    enabled: bool,
    /// The port the feed is ACTUALLY serving on, or `None` when it is not
    /// running. Differs from `port` when a newly configured port could not
    /// be bound — the feed then stays on the old one, and Settings says so
    /// beside the field.
    bound_port: Option<u16>,
    /// The configured port.
    port: u16,
    /// What SFC's own "RSL Helper" setting must point at.
    endpoint: String,
}

/// Holds the last sellfile SFC uploaded and its verdicts (see `sfclink::verdicts`).
pub(crate) struct SfcVerdictState(pub(crate) sfclink::verdicts::VerdictStore);

/// The running feed, owned here so `sfc_feed_apply` can stop, start or
/// rebind it as Settings change.
pub(crate) struct SfcFeedTask(pub(crate) tokio::sync::Mutex<Option<RunningFeed>>);

/// The feed as it is actually running: the port it BOUND (which the setting
/// may since have moved away from) and the task serving it. Dropping or
/// aborting the task closes the listener and every creator connection.
pub(crate) struct RunningFeed {
    port: u16,
    task: tauri::async_runtime::JoinHandle<()>,
    /// Push side of the same feed — how a store sync tells the connected
    /// creators that gear moved (`sfc_push_update`).
    handle: std::sync::Arc<sfclink::server::SfcServer>,
}

impl RunningFeed {
    /// Whether the serve loop is still alive — one that died (an accept
    /// error) is not running, however the slot reads.
    fn alive(&self) -> bool {
        !self.task.inner().is_finished()
    }

    /// Takes the feed down and WAITS for it: `abort` only schedules the
    /// teardown, and the socket is free only once the task has ended.
    /// Without the await a rebind of the same port hits "address in use"
    /// and the badge blames a port nothing holds. Returns the port freed.
    async fn stop(self) -> u16 {
        self.task.abort();
        let _ = self.task.await;
        self.port
    }
}

/// Builds the feed server the way boot does — one constructor for both the
/// boot-time start and a later Settings change.
fn sfc_server(app: &tauri::AppHandle) -> sfclink::server::SfcServer {
    use tauri::{Emitter, Manager};
    // One feed for every creator: each is served the game of the account it
    // asks for, and the main window's where it names none that is open.
    let game_app = app.clone();
    let game_of: sfclink::server::GameOf = std::sync::Arc::new(move |account| {
        let games = game_app.state::<games::Games>();
        let named = account.and_then(|a| games.open().into_iter().find(|(_, id, _)| id == a));
        named.map_or_else(|| games.of_window(MAIN_WINDOW), |(link, ..)| link)
    });
    let enrich_game = game_of.clone();
    let select_app = app.clone();
    let store_app = app.clone();
    let usage_app = app.clone();
    let upload_app = app.clone();
    let verdicts = app.state::<SfcVerdictState>().0.clone();
    // A sellfile arriving is its own signal — never the sync epoch, which
    // would re-decode the whole account for a change that touched no gear.
    let on_upload: sfclink::server::OnUpload = std::sync::Arc::new(move |_preview| {
        let _ = upload_app.emit(SFC_SELLFILE_EVENT, ());
    });
    let server = sfclink::server::SfcServer::new(game_of, Some(on_upload));
    // Present ⇒ we ask SFC for the `.sfc` document instead of a `.hsf`.
    let server = match sfc_decision_lib(app) {
        Some(lib) => server.decide(lib),
        None => server,
    };
    let config_app = app.clone();
    server
        .outside(move || config_app.state::<ConfigState>().config.lock().unwrap().sfc.outside)
        // What the creator's UI calls us. The EMBEDDED one is named by its
        // launch URL (`sfc_frame`); this reaches the one the user installed
        // separately, which has no launch URL of ours and would otherwise
        // call us "RSL Helper" — a different product they may also run.
        // Same helper as the frame's, so the name is spelled once.
        .client_name(app_product_name(app))
        // The creator lists champions by NAME, and the bridge's row carries
        // only a type id — the join with the hero corpus lives here, not in
        // the feed crate.
        .enrich_champions(std::sync::Arc::new(move |rows: Vec<serde_json::Value>| {
            // Names and rarities: the same in every game.
            let link = enrich_game(None);
            Box::pin(async move { roster::enrich_for_sfc(&link, rows).await })
        }))
        // SFC pushes its gear selection on every click; relay it so the gear
        // page can highlight the same pieces — and, since we announce
        // `autoSellSupported`, act on the sell/view state that rides with it.
        // The creator does not accept a selection in return, so this is
        // deliberately one-way and cannot feed back a loop.
        .on_select(std::sync::Arc::new(move |selection: sfclink::server::SfcSelection| {
            // Every window hears it, and the one showing its account acts.
            let _ = select_app.emit(SFC_SELECT_EVENT, selection);
        }))
        // Uploads land in the store the command layer reads.
        .verdicts(verdicts)
        // When each piece was last used in a recorded fight (`usage.rs`) —
        // what SFC's Last use filter reads.
        .last_used(std::sync::Arc::new(move |wanted: Option<&str>| {
            let Some(store) = usage_app.try_state::<store::Store>() else {
                return serde_json::json!([]);
            };
            match wanted.map(str::to_owned).or_else(|| store.most_recent_account()) {
                Some(account) => usage::sfc_rows(&store, &account),
                None => serde_json::json!([]),
            }
        }))
        // The account store's last sync, for when the game is closed.
        //
        // Account-aware: the creator names the account it is syncing for,
        // and the store keeps every account the sync has seen — so a creator
        // on account A gets A's vault even while the game is logged into B.
        .stored_gear(std::sync::Arc::new(move |wanted: Option<&str>| {
            let store = store_app.try_state::<store::Store>()?;
            let account = match wanted {
                Some(id) => id.to_owned(),
                None => store.most_recent_account()?,
            };
            // Unknown here ⇒ None, which the feed reports as "not synced by
            // Rüstmeister" rather than as no gear.
            let label = store.account_label(&account)?;
            Some(sfclink::server::StoredSnapshot {
                player_id: (!store::Store::is_local_account(&account)).then(|| account.clone()),
                player_name: label,
                artifacts: store.family_value(&account, store::VAULT_FAMILY),
                champions: store.family_value(&account, store::ROSTER_FAMILY),
            })
        }))
}

/// Brings the running feed in line with the config: `sfc.serve` off closes
/// it (listener AND the creator's connections), a changed `ports.sfc`
/// rebinds it, and nothing happens when it already matches.
///
/// The new port is bound BEFORE the old feed is taken down. A port that
/// turns out to be taken then leaves the working feed where it was, on the
/// old port — which the Settings row reports beside the port field — rather
/// than trading a working feed for none.
async fn sfc_feed_apply(app: &tauri::AppHandle) {
    use tauri::Manager;
    let (serve, port) = {
        let cfg = app.state::<ConfigState>();
        let c = cfg.config.lock().unwrap();
        (c.sfc.serve, c.ports.sfc)
    };
    let feeds = app.state::<SfcFeedTask>();
    let mut running = feeds.0.lock().await;
    if !serve {
        if let Some(old) = running.take() {
            let was = old.stop().await;
            log::info!("SFC feed closed — switched off in Settings (was port {was})");
        }
        return;
    }
    let same_port = running.as_ref().is_some_and(|r| r.port == port);
    if same_port && running.as_ref().is_some_and(RunningFeed::alive) {
        return;
    }
    // Same port, dead or just switched off: the listener must be GONE before
    // the bind (`stop` waits for that). A different port binds first, so a
    // taken one leaves the working feed where it was.
    if same_port {
        if let Some(old) = running.take() {
            old.stop().await;
        }
    }
    match sfc_server(app).bind(port).await {
        Ok(bound) => {
            if let Some(old) = running.take() {
                // Waited for here too, so a quick move back to the old port
                // does not race a listener still tearing down.
                let was = old.stop().await;
                log::info!("SFC feed moved from port {was} to {port}");
            }
            // Taken BEFORE serving: `serve` consumes the bound server.
            let handle = bound.handle();
            let task = tauri::async_runtime::spawn(async move {
                if let Err(e) = bound.serve().await {
                    log::warn!("SFC feed stopped: {e}");
                }
            });
            *running = Some(RunningFeed { port, task, handle });
        }
        // Almost always the port being taken. The app is fully usable
        // without the creator, so this warns and the badge reports it.
        Err(e) => log::warn!("SFC feed unavailable on port {port}: {e}"),
    }
}

/// Tells every connected creator that gear or the roster moved.
///
/// The creator is a long-lived client that asks for gear ONCE, when it
/// connects. Without this it kept building sellfiles against the vault as it
/// stood at connect time — a piece levelled, sold or moved to another
/// champion simply never reached it, and the only cure was reconnecting.
/// The app already knows the moment gear changes:
/// `store_sync` writes the vault and roster and wakes its OWN screens on
/// `SYNC_BULK_READY_EVENT`. This is the same signal, sent out of the window.
///
/// Fire-and-forget: SPAWNED, never awaited. The push re-reads gear per
/// connected account, and the writer that found the change must not wait on
/// the creator's behalf — nor fail because of it. With no creator connected
/// it returns without touching game or store, which is what lets every
/// writer call it every time.
///
/// Every caller has just written the store, so the push reads it
/// (`Source::Stored`): the store then holds what the game would answer, and
/// a live read would spend a second full vault walk on the game's main
/// thread to learn the same thing.
pub(crate) fn sfc_push_update(app: &tauri::AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        use tauri::Manager;
        // `try_state` because the sync also runs from the headless tool and
        // from tests, where no feed was ever managed.
        let Some(feeds) = app.try_state::<SfcFeedTask>() else { return };
        // The handle is cloned out and the lock released before pushing: the
        // push awaits a vault read, and holding the feed's slot across that
        // would block a Settings change (`sfc_feed_apply`) for its duration.
        let handle = {
            let running = feeds.0.lock().await;
            running.as_ref().map(|r| r.handle.clone())
        };
        if let Some(handle) = handle {
            handle.push_update(sfclink::server::Source::Stored).await;
        }
    });
}

/// The account whose sellfile judges the Gear page: `account_id` (the one it
/// SHOWS), else the most recently synced. The LOCAL placeholder (a bridge
/// variant that could not probe the account's identity) is nobody's account
/// in particular: whatever sellfile is newest judges its gear, exactly as
/// before the store went per-account.
fn sfc_screen(account: &store::Store, account_id: Option<String>) -> Option<String> {
    account_id
        .or_else(|| account.most_recent_account())
        .filter(|s| !store::Store::is_local_account(s))
}

/// The gear a sellfile judges and the roster it reads equipped state from.
struct SfcGear {
    rows: Vec<serde_json::Value>,
    roster: serde_json::Value,
    /// Read from the store (false: from the live bridge).
    stored: bool,
}

/// The gear the GEAR SCREEN shows — the store's, the live bridge's only when
/// nothing was ever synced; None when neither has any. The decision library
/// needs the artifact rows VERBATIM (it does its own normalization) and the
/// roster for equipped state — safeguard scoring reads it, so a missing
/// roster would quietly change which pieces are protected. Absent, it judges
/// the vault alone rather than failing: gear is what a sellfile is about.
async fn sfc_gear(
    link: &GameLink,
    account: &store::Store,
    screen: Option<&str>,
) -> Option<SfcGear> {
    let stored =
        screen.map(|id| account.family_value(id, store::VAULT_FAMILY)).filter(|v| !v.is_null());
    let from_store = stored.is_some();
    let raw = match stored {
        Some(v) => v,
        None => link.artifacts_raw().await.ok()?,
    };
    let rows = sfclink::server::gear_rows(&raw);
    let roster = sfclink::server::roster_rows(
        &screen.map(|id| account.family_value(id, store::ROSTER_FAMILY)).unwrap_or_default(),
    );
    Some(SfcGear { rows, roster, stored: from_store })
}

/// What the last uploaded sellfile says about each piece of gear, re-evaluated
/// against the gear the screen shows so an upgraded piece gets a current answer.
///
/// `None` means there is no sellfile for THIS account: SFC has never uploaded,
/// or the one it sent was built for another account (its `playerId` tag) —
/// the gear filters show that as unavailable rather than as "nothing sells".
///
/// `account_id` is the account the Gear page SHOWS — passed in rather than
/// guessed from the store's most recent sync, so a stored account picked in
/// the switcher is judged by its own sellfile. `None` (nothing picked yet)
/// falls back to the most recently synced one.
#[tauri::command]
async fn sfc_verdicts(
    app: tauri::AppHandle,
    link: games::Link,
    account: State<'_, store::Store>,
    verdicts: State<'_, SfcVerdictState>,
    account_id: Option<String>,
) -> Result<Option<sfclink::verdicts::SfcVerdicts>, String> {
    let store = verdicts.0.clone();
    // Every account keeps its OWN sellfile, so the account on screen is what
    // selects one — a wrong-account file is simply not the one found, and an
    // account that never exported has nothing retained (the filters then read
    // as "no sellfile yet", which is honest). An UNSTAMPED sellfile — SFC's
    // account not bound yet — answers for whatever is on screen.
    let screen = sfc_screen(&account, account_id);
    // Nothing uploaded for it — say so without touching the game.
    if !store.has(screen.as_deref()) {
        return Ok(None);
    }
    // The gear the GEAR SCREEN shows, which is the store's — so the store is
    // read FIRST, and the live bridge only when nothing was ever synced.
    // Every verdict is then about a piece the user can actually see, the
    // filters keep answering with the game closed, and the screen stops
    // paying for a full live reflection read (seconds over 8,000 pieces) on
    // every refresh when the evaluation itself takes a fraction of that
    // ("just slow"). The sync is what brings the
    // store forward, and the page re-asks on every sync epoch.
    //
    // An account that has never synced its vault has no `artifacts` family,
    // and `family_value` answers Null for it — that is when the bridge is
    // worth a try, and a bridge that is not there either is "no gear to
    // judge", NOT a failure to report (letting serde reject the Null would
    // surface a sellfile retained from another machine as an error string).
    // Names the gear the answer below will be about, so a later read can tell
    // whether re-judging is needed — the vault's CONTENT tag, which moves only
    // when the stored gear actually differs (`Store::family_tag`). A live
    // bridge read carries no such marker and takes 0, which never matches: gear
    // read straight from the game is re-judged every time rather than risk
    // serving an answer about a vault that has since moved.
    //
    // The ROSTER is part of it, not just the vault: the decision reads equipped
    // state for safeguard scoring, so gear moving between champions changes
    // verdicts while the vault's own rows stay identical. Tagging the vault
    // alone would serve a stale answer across exactly that edit. Combined by
    // mixing rather than adding, so two families cannot trade equal offsets and
    // land on the same tag.
    //
    // Read BEFORE the rows, and that order is the whole correctness argument.
    // Each of these takes the store's lock on its own, so a sync can commit
    // between them. Tag first means a write landing mid-read banks an OLDER
    // tag than the rows actually judged: the next read sees a tag that has
    // since moved, misses, and re-judges — a wasted 1.6 s, nothing worse.
    // Rows first would bank a NEWER tag than the gear behind them, and since
    // that tag then matches on every later read, the stale answer would be
    // served for as long as the vault sits still.
    let gear_tag = match screen.as_deref() {
        Some(id) => {
            let vault = account.family_tag(id, store::VAULT_FAMILY);
            let roster = account.family_tag(id, store::ROSTER_FAMILY);
            // 0 is reserved for "cannot name this gear", so a combination that
            // happens to cancel out must not claim it — it would then match
            // every other unnameable read. Forced to 1 instead: a real marker
            // that simply cannot collide with the reserved value.
            match vault.rotate_left(1) ^ roster {
                0 => 1,
                tag => tag,
            }
        }
        None => 0,
    };
    let Some(gear) = sfc_gear(&link, &account, screen.as_deref()).await else {
        return Ok(None);
    };
    // A live bridge read is not the gear any tag names, so it takes 0 and is
    // judged every time.
    let gear_tag = if gear.stored { gear_tag } else { 0 };
    let SfcGear { rows, roster, .. } = gear;
    let lib = sfc_decision_lib(&app);
    // The engine is plain blocking Rust over the whole vault; keep it off the
    // async runtime's worker thread.
    tokio::task::spawn_blocking(move || {
        store
            .verdicts_for(screen.as_deref(), gear_tag, |document| {
                // Retained as a `.sfc` but the library has since gone (an
                // interrupted update, a removed file): say so plainly rather
                // than reporting every piece as unjudged, which reads as a
                // sellfile that covers nothing.
                let lib = lib.ok_or_else(|| err_msg(app_messages::SELLFILE_ENGINE_MISSING))?;
                let document: serde_json::Value =
                    serde_json::from_str(document).map_err(appconfig::internal)?;
                sfclink::server::decide_gear(lib, &document, &rows, &roster)
            })
            .transpose()
    })
    .await
    .map_err(appconfig::internal)?
}

/// Each piece's improvement chance (percent) under the account's retained
/// sellfile, from the same decision library as `sfc_verdicts` with its opt-in
/// flag on — several times the cost of a verdict, so the Gear page asks only
/// while it shows, filters or sorts by the figure. `None` when the account
/// has no sellfile; a missing library is an error, as in `sfc_verdicts`; no
/// gear to judge is an empty map, not "no sellfile".
#[tauri::command]
async fn sfc_improvement_chances(
    app: tauri::AppHandle,
    link: games::Link,
    account: State<'_, store::Store>,
    verdicts: State<'_, SfcVerdictState>,
    account_id: Option<String>,
) -> Result<Option<std::collections::HashMap<i64, f64>>, String> {
    let screen = sfc_screen(&account, account_id);
    let Some((_, document)) = verdicts.0.document(screen.as_deref()) else {
        return Ok(None);
    };
    // Gone library: the same plain error `sfc_verdicts` gives, not "no sellfile".
    let lib =
        sfc_decision_lib(&app).ok_or_else(|| err_msg(app_messages::SELLFILE_ENGINE_MISSING))?;
    // The same gear `sfc_verdicts` judges.
    let Some(SfcGear { rows, roster, .. }) = sfc_gear(&link, &account, screen.as_deref()).await
    else {
        return Ok(Some(std::collections::HashMap::new()));
    };
    tokio::task::spawn_blocking(move || {
        let document: serde_json::Value =
            serde_json::from_str(&document).map_err(appconfig::internal)?;
        sfclink::server::improvement_chances(lib, &document, &rows, &roster)
            .map(Some)
            .map_err(appconfig::internal)
    })
    .await
    .map_err(appconfig::internal)?
}

/// State of the SellfileCreator feed the app serves from boot.
///
/// Answered by CONNECTING to the port rather than reporting a flag we set
/// ourselves: the listener is spawned detached and its bind can fail (a taken
/// port, almost always), so a stored "started" boolean would claim a feed that
/// is not there. A socket that accepts is the only honest evidence.
#[tauri::command]
async fn sfc_feed(
    cfg: State<'_, ConfigState>,
    feeds: State<'_, SfcFeedTask>,
) -> Result<SfcFeed, String> {
    let (port, enabled) = {
        let c = cfg.config.lock().unwrap();
        (c.ports.sfc, c.sfc.serve)
    };
    let bound_port = feeds.0.lock().await.as_ref().map(|r| r.port);
    // Probe the port the feed claims to be on — a claim is not a socket.
    let listening = match bound_port {
        Some(p) => tokio::net::TcpStream::connect(("127.0.0.1", p)).await.is_ok(),
        None => false,
    };
    let endpoint_port = bound_port.unwrap_or(port);
    Ok(SfcFeed { listening, enabled, bound_port, port, endpoint: sfc_endpoint(endpoint_port) })
}

/// Everything the UI needs to frame the creator: the file, and the launch
/// parameters SFC reads from its URL.
///
/// The creator keeps its own per-account workspaces and routes inbound gear
/// by the account tag on it. Launched bare, it opens on whichever account
/// it last had — and with the tag of a *different* account arriving on the
/// feed, it drops the gear with a mismatch toast
/// ("we are not pushing the account information"). Its documented launch
/// shape is `?playerid=um…&playerName=…`, which selects (or creates) that
/// account's workspace, plus `?endpoint=ws://…` which switches its RSL Helper
/// connection on AND adopts the port we name there, `?clientName=…` which
/// makes its UI say our name instead of "RSL Helper", and `?simple` for its
/// streamlined view.
///
/// The identity is the account the window SHOWS: the feed serves each creator
/// the account it asks for, from its game while that is open and from the
/// store otherwise.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SfcFrame {
    /// Absolute path of the creator's HTML, or `None` when it is not there.
    path: Option<String>,
    player_id: Option<String>,
    player_name: Option<String>,
    /// Our feed's address — what `?endpoint` points the creator at. The port
    /// actually BOUND, not the configured one: after a failed port move the
    /// feed stays where it was, and the creator must dial that.
    endpoint: String,
    /// What the creator should CALL us wherever its UI names the application
    /// it talks to ("Connect to …", "Push … Sellfile"). Without it the
    /// creator says "RSL Helper" — a different product, which the user may
    /// also be running.
    client_name: String,
    /// Whether to open the creator in its streamlined view (`[sfc] simple`).
    simple: bool,
}

/// The one spelling of the feed's WebSocket address, for every surface that
/// names it (the badge, the creator's launch URL).
fn sfc_endpoint(port: u16) -> String {
    format!("ws://localhost:{port}/")
}

#[tauri::command]
async fn sfc_frame(
    app: tauri::AppHandle,
    link: games::Link,
    store: State<'_, store::Store>,
    cfg: State<'_, ConfigState>,
    feeds: State<'_, SfcFeedTask>,
    account: Option<String>,
) -> Result<SfcFrame, String> {
    let (port, simple) = {
        let c = cfg.config.lock().unwrap();
        (c.ports.sfc, c.sfc.simple)
    };
    let port = feeds.0.lock().await.as_ref().map(|r| r.port).unwrap_or(port);
    let path = sfc_html_path(&app);

    // The account the window shows. Before it shows one: the running game's
    // (the same probe the sync keys its store by; a closed game fails the
    // batch at once), else the one synced last.
    let stored = |id: String| {
        let label = store.account_label(&id).flatten().or_else(|| {
            // Not synced yet: its game knows the name.
            let open = app.state::<games::Games>().open();
            open.into_iter().find(|(_, a, _)| *a == id).and_then(|(.., name)| name)
        });
        (Some(id), label)
    };
    let live = match &account {
        Some(_) => Default::default(),
        None => link.live_identity().await,
    };
    let (player_id, player_name) = match live.social_id {
        Some(id) => (Some(id), live.name),
        None => match account.or_else(|| store.most_recent_account()) {
            // The local placeholder has gear but no identity to hand over.
            Some(id) if !store::Store::is_local_account(&id) => stored(id),
            _ => (None, None),
        },
    };
    Ok(SfcFrame {
        path,
        player_id,
        player_name,
        endpoint: sfc_endpoint(port),
        // Through the one helper the socket's `capabilities` packet uses
        // too, so the creator hears the same product name on both channels
        // and it is not spelled a second time here.
        client_name: app_product_name(&app),
        simple,
    })
}

/// Clears the embedded creator's own stored data, so it starts as if freshly
/// installed.
///
/// The creator is a FRAME, not a process — see `sfc_reset` for why reaching
/// into it needs the WebView2 DevTools protocol rather than either side's
/// JavaScript or WebView2's own (profile-wide) clear API. Everything specific
/// to that route lives there; this is the plumbing: find the main window, hop
/// onto the UI thread, and tell the module which attached target is ours.
///
/// The target is matched by the SAME path `sfc_frame` frames, rather than by
/// spelling an origin here: the asset protocol rewrites the path into its URL
/// and the file name is what survives, so a build that frames a different
/// creator (a dev tree's newest release) still matches itself.
#[tauri::command]
async fn sfc_reset(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
) -> Result<sfc_reset::SfcResetReport, String> {
    #[cfg(windows)]
    {
        use tauri::Emitter;
        // Every way the reset can fail reads as ONE message, the reason
        // inside as evidence.
        let failed =
            |e: &dyn std::fmt::Display| UiMsg::new(app_messages::SFC_RESET_FAILED).with("error", e);
        // The file the frame actually shows. Matched on its NAME: the asset
        // protocol percent-encodes and re-spells the path, so comparing whole
        // URLs would be comparing two different spellings of one file.
        let framed = sfc_html_path(&app).ok_or_else(|| err_msg(app_messages::SFC_MISSING))?;
        let name = std::path::Path::new(&framed)
            .file_name()
            .map(|n| n.to_string_lossy().to_lowercase())
            .ok_or_else(|| err_msg(app_messages::SFC_MISSING))?;

        // `with_webview` runs on the UI thread and hands nothing back, so the
        // outcome returns over a channel. Blocking here is safe precisely
        // because the wait is on THIS thread while the work happens on that
        // one — the reverse (waiting on the UI thread) is what the module's
        // own message pump exists to avoid.
        let clear = |window: &tauri::WebviewWindow| {
            let (tx, rx) = std::sync::mpsc::channel();
            let prefix = appconfig::SFC_STORAGE_PREFIX;
            let name = name.clone();
            window
                .with_webview(move |webview| {
                    let out = (|| {
                        let core = unsafe { webview.controller().CoreWebView2() }
                            .map_err(|e| failed(&e).into_rejection())?;
                        sfc_reset::reset(&core, prefix, |url| url.to_lowercase().contains(&name))
                            .map_err(|e| failed(&e).into_rejection())
                    })();
                    let _ = tx.send(out);
                })
                .map_err(|e| failed(&e).into_rejection())?;
            rx.recv().map_err(|e| failed(&e).into_rejection())?
        };
        // Every window's creator writes to one storage: an open one that was
        // not sealed would put its data back.
        let mut report = clear(&window)?;
        let mut error = None;
        for (label, other) in account_windows::app_windows(&app) {
            if label == window.label() {
                continue;
            }
            match clear(&other) {
                Ok(there) => {
                    report.removed += there.removed;
                    if there.framed {
                        let _ = app.emit_to(label.as_str(), SFC_RESET_EVENT, ());
                    }
                }
                Err(e) => error = error.or(Some(e)),
            }
        }
        let Some(error) = error else { return Ok(report) };
        // The caller builds a new frame on success only, and its old one is
        // sealed: it would go on without saving anything.
        if report.framed {
            let _ = app.emit_to(window.label(), SFC_RESET_EVENT, ());
        }
        Err(error)
    }
    #[cfg(not(windows))]
    {
        let _ = (app, window);
        // The creator is framed the same way everywhere, but reaching into the
        // frame is a WebView2 route. One shape for the UI to handle, rather
        // than a command that only exists on one platform.
        Err(appconfig::internal("resetting the creator is a Windows-only route"))
    }
}

/// SFC's decision library, loaded once, or `None` when it is not installed.
///
/// Found the same way the embedded creator is (bundled resource first, a dev
/// tree's own build second) because it is the same kind of thing: an artifact
/// SFC builds that we ship.
///
/// Its presence decides which document we ask SFC for. With it we announce
/// `SfcFileAsSellfile` and judge the `.sfc` RECIPE document, which is the
/// only form in which a safeguard rescue survives — `cleanHsfForExport`
/// strips the marker that explains one, so on a `.hsf` a rescued piece reads
/// as SELL (`sfclink::decide` has the measure). Without it the
/// `.hsf` route is used unchanged, because SFC sends one document or the
/// other and never both.
fn sfc_decision_lib(app: &tauri::AppHandle) -> Option<&'static sfclink::decide::DecisionLib> {
    use tauri::path::BaseDirectory;
    use tauri::Manager;

    let bundled = app
        .path()
        .resolve(format!("resources/{}", sfclink::decide::LIB_FILE), BaseDirectory::Resource)
        .ok();
    let path = sfclink::decide::lib_path(bundled, dev_repo_root().as_deref())?;
    // A library that is present but unusable is logged by `shared` and read
    // as absent here: the `.hsf` route still works, so a broken install
    // degrades rather than disarming the Gear filters outright.
    sfclink::decide::shared(&path).ok()
}

/// Absolute path of the embedded SellfileCreator, or `None` when it is not
/// there. The UI (via `sfc_frame`) turns it into a frame URL with Tauri's
/// asset protocol, whose scope allows exactly this one file.
///
/// SFC's app build is a single self-contained HTML file (`dist.app/index.html`
/// in the submodule, shipped as `resources/SellfileCreator.html`) with no
/// external references, so framing it needs nothing but the path. Release
/// builds read the bundled resource; a dev tree falls back to the submodule's
/// own build output, so `npm run tauri dev` shows whatever SFC was last built
/// — the same bundled-then-dev order `build_inject_config` uses.
///
/// A dev tree that never built SFC has a STAND-IN at the bundled path (cargo
/// cannot build without the resource existing — `scripts/dev-bridge.ps1`), so
/// the marker it carries reads as "not installed" here rather than framing a
/// placeholder page.
fn sfc_html_path(app: &tauri::AppHandle) -> Option<String> {
    use std::path::Path;
    use tauri::path::BaseDirectory;
    use tauri::Manager;

    /// First line of the dev stand-in written by `scripts/dev-bridge.ps1`.
    const PLACEHOLDER: &[u8] = b"<!-- ruestmeister:sfc-placeholder -->";
    // The marker is the file's first line, and a real build is ~14 MB — so
    // read just enough to recognise it, never the whole file.
    let is_placeholder = |p: &Path| {
        use std::io::Read;
        let mut head = [0u8; PLACEHOLDER.len()];
        std::fs::File::open(p).and_then(|mut f| f.read_exact(&mut head)).is_ok()
            && head == PLACEHOLDER
    };

    let bundled = app
        .path()
        .resolve("resources/SellfileCreator.html", BaseDirectory::Resource)
        .ok()
        .filter(|p| p.exists() && !is_placeholder(p));
    let dev = dev_repo_root().and_then(|r| dev_sfc_build(&r.join("SellfileCreator")));
    bundled.or(dev).map(|p| p.to_string_lossy().into_owned())
}

/// The SellfileCreator build in a dev tree: `dist.app/index.html`, the one
/// build SFC makes. The submodule checks in no prebuilt creator, so a tree
/// that never built SFC resolves to nothing — `scripts/dev-bridge.ps1` builds
/// `dist.app` when SFC's sources change.
fn dev_sfc_build(sfc_root: &std::path::Path) -> Option<std::path::PathBuf> {
    Some(sfc_root.join("dist.app").join("index.html")).filter(|p| p.is_file())
}

/// One captured turn: the full battle snapshot plus when it happened.
#[derive(Clone, Serialize, serde::Deserialize)]
pub(crate) struct RecordedTurn {
    turn: i64,
    tick: i64,
    round: i64,
    unix_ms: u64,
    pub(crate) snapshot: autopilot::battle::BattleSnapshot,
    /// Exact casts executed since the PREVIOUS snapshot (from the engine's
    /// `_record.Commands`) — who cast which skill on whom. Empty when the log
    /// read failed for the window.
    #[serde(default)]
    pub(crate) actions: Vec<autopilot::battle::BattleAction>,
    /// The engine's OWN results for every command applied in the window
    /// (the plugin's hook, SSOT `battle.events`) — the exact per-command
    /// rows. Empty on recordings made without the hook, which then read as
    /// one diff row per window, as they always did.
    #[serde(default)]
    pub(crate) events: Vec<autopilot::battle_events::BattleEvent>,
    /// The Chimera trials DONE at this step (their ids), read at the turn
    /// boundary that closed it — a trial that is done here and was not at the
    /// step before landed in this window. Empty outside Chimera and on
    /// recordings older than the field.
    #[serde(default)]
    pub(crate) trials_done: Vec<i64>,
}

/// The ids of the Chimera trials done right now, off the live fight.
async fn trial_ids_done(link: &GameLink) -> Vec<i64> {
    autopilot::battle::read_trials(link).await.iter().filter(|t| t.done()).map(|t| t.id).collect()
}

/// One recorded fight — its turns and when it started. Serializable so a fight
/// can be saved to a file and reloaded (on any PC — snapshots are self-contained).
#[derive(Clone, Serialize, serde::Deserialize)]
pub(crate) struct Fight {
    started_ms: u64,
    pub(crate) turns: Vec<RecordedTurn>,
    /// The result screen's per-champion table, read when the finish dialog
    /// came up (SSOT `battle.finish`): the game's OWN damage dealt, damage
    /// taken and healing per fielded champion. Empty when the dialog was not
    /// seen (a fight left before its result, a mode whose finish dialog is
    /// not listed yet) — the move list's derived totals stand in then.
    #[serde(default)]
    pub(crate) result: Vec<HeroResult>,
    /// The opponent's name as the PvP result screen showed it (SSOT
    /// `battle.finish.enemyNamePath`); `None` in PvE and where it was missed.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) enemy_name: Option<String>,
    /// WHICH TEAM fought, when the app started the fight. Empty for a fight
    /// the app only watched (the user played it themselves), which is why it
    /// is an Option and not a required field.
    #[serde(default)]
    pub(crate) team_id: Option<String>,
    /// WHICH FARM RUN played it (`FarmRunState.id`), when a farm did. A farm
    /// swaps champions between battles as they level, so neither the team nor
    /// the squad ties its battles together; this does, and the battle history
    /// folds a farm run into one row by it. `None` for every other fight, and
    /// on every fight recorded before this existed.
    #[serde(default)]
    pub(crate) farm_run_id: Option<String>,
    /// What the plan and the aim DECIDED, per turn — the move list's second
    /// lines. Held only in the running `BattleRun` before this, so a fight
    /// reopened from the archive showed a bare move list and could not even
    /// name the team that fought it: the record design's whole point, missing.
    /// Keyed by the same turn number the move rows carry.
    #[serde(default)]
    pub(crate) decisions: std::collections::BTreeMap<i64, Decision>,
    /// `decisions` are keyed by the row's own turn. A record without the
    /// stamp filed them one turn late; its loader shifts them once
    /// (`decisions_one_turn_late`).
    #[serde(default)]
    pub(crate) decisions_by_row: bool,
    /// The RESULT SCREEN's own verdict (SSOT `battle.finish.resultTypePath`),
    /// read when the finish dialog came up. `None` where it was not seen — a
    /// fight left before its result, or a mode whose finish dialog is not
    /// listed yet. This is the trustworthy outcome; see `outcome_of` for why
    /// the recorded turns cannot answer it.
    #[serde(default)]
    pub(crate) won: Option<bool>,
    /// The OPEN window: the newest state read while the fight is still live,
    /// plus the casts logged since the last pushed turn.
    ///
    /// A move row is a diff between two snapshots, so the champion that just
    /// acted has no row until the NEXT turn boundary closes one — the move
    /// list sat a whole turn behind the fight, and the last champion's skill
    /// was simply missing. This is that unclosed
    /// window, opened at the boundary with the boundary's own snapshot (so
    /// the champion now choosing has a row at once), refreshed every poll
    /// and consumed when the next boundary arrives, so the list can show the
    /// turn being watched.
    ///
    /// Never serialized: it is a live-fight artefact, and by the time a fight
    /// is archived it has been pushed into `turns` as the END row.
    #[serde(skip)]
    pub(crate) pending: Option<RecordedTurn>,
    /// The engine hook was installed for this fight, so its commands are the
    /// rows and a window that saw none is a boundary between rows.
    ///
    /// It is RECORDED rather than inferred. Asking "does any window carry an
    /// event yet?" made the answer change mid-fight: a fight starts before
    /// its first command is captured, so the first snapshots looked unhooked
    /// and every window was a row; the moment the first record landed the
    /// same walk reclassified them and dropped the empty ones, renumbering
    /// rows a reader already held. Row numbering has to be append-only —
    /// the screen appends and cannot shorten — so what decides it may not
    /// depend on how far the fight has got.
    ///
    /// Older records carry no flag; `hooked_of` infers it once, on read.
    #[serde(default)]
    pub(crate) hooked: Option<bool>,
    /// What the player's champions were wearing when this fight opened, by
    /// hero type id (`ally_gear_at_start`). Read ONCE at the start, because
    /// that is the moment the answer is about: gear moved after the fight is
    /// not what fought it.
    ///
    /// Carried on the fight so `digest_of` — which sees only a `Fight` — can
    /// put it in the digest without reaching for the store itself.
    #[serde(default)]
    pub(crate) ally_gear: Vec<RosterCopy>,
    /// The account the fight was played on: the one synced last as it
    /// opened, the same account `ally_gear_at_start` read. `None` on fights
    /// recorded before it was kept, and with no synced account.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) account: Option<String>,
}

/// One owned copy of a champion as the roster had her when a fight opened —
/// her gear, plus the facts that tell two copies of one champion apart.
///
/// The capture keeps EVERY copy rather than one per type id. Two copies share
/// a type id and can be geared completely differently, and the digest is keyed
/// by type id because that is all the battle carries — so collapsing here
/// threw away the answer before anyone could ask for it (a second
/// Nekmo Thaar's gear never showed a change).
#[derive(Clone, Serialize, serde::Deserialize)]
pub(crate) struct RosterCopy {
    /// The roster INSTANCE id — what the fight names directly
    /// (`UnitView.inventory_hero_id`), so the copy that fought is a lookup
    /// rather than a guess.
    pub(crate) id: i64,
    pub(crate) type_id: i64,
    /// Empower, kept as the FALLBACK discriminator for a recording whose
    /// units carry no roster id (made before it was read).
    pub(crate) empower: i64,
    pub(crate) blessing_grade: i64,
    pub(crate) gear: std::collections::BTreeMap<String, i64>,
}

impl Fight {
    /// Every recorded turn, the still-open window last: the committed turns
    /// plus `pending`. This is what an INDEX means everywhere — the move list,
    /// the timeline, the board and the cast log all address a turn by its
    /// position in this sequence, so they must all count it the same way.
    fn steps(&self) -> impl Iterator<Item = &RecordedTurn> {
        self.turns.iter().chain(self.pending.iter())
    }

    /// The turn at `index`, open window included.
    fn step(&self, index: usize) -> Option<&RecordedTurn> {
        self.steps().nth(index)
    }

    /// One side's units as the fight opened, in board order.
    ///
    /// Read off the first turn that saw ANY team, never simply the first turn:
    /// an opening capture can land before the teams are populated, and taking
    /// it literally empties the roster. The archive digest and the fight
    /// picker both ask this, so the rule is stated once.
    fn side(&self, player: bool) -> Vec<&autopilot::battle::UnitView> {
        self.steps()
            .find(|t| !t.snapshot.teams.is_empty())
            .into_iter()
            .flat_map(|t| t.snapshot.teams.iter())
            .filter(|t| t.is_player == player)
            .flat_map(|t| t.units.iter())
            .collect()
    }
}

/// A captured unit's name, falling back to its type id where the capture kept
/// none — evidence, not a name, and the UI says so in words.
fn unit_name(u: &autopilot::battle::UnitView) -> String {
    u.name.clone().unwrap_or_else(|| format!("#{}", u.type_id))
}

/// One turn's decision line: what the plan or the battle goal said, and whether the
/// skill priority it names actually FIRED. Mirrors the TS `Decision`.
#[derive(Clone, Serialize, serde::Deserialize)]
pub(crate) struct Decision {
    #[serde(flatten)]
    pub(crate) said: Said,
    pub(crate) fired: bool,
    /// Where BEST chose the move: how many moves it tried, and the one that
    /// came next. Absent on every other turn.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) best: Option<BestWord>,
}

/// BEST's word on a turn it decided (`Decision::best`). Mirrors the TS
/// `MoveChoice.best`.
#[derive(Clone, Debug, PartialEq, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BestWord {
    tried: u32,
    next: Option<BestNext>,
}

#[derive(Clone, Debug, PartialEq, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BestNext {
    skill: String,
    target: String,
}

/// What was said, as a KIND plus its values — never a sentence: a stored
/// sentence has already chosen its language, and the move list words this in
/// the reader's. `skill` and `target` are names, `detail` the message (a key
/// plus its values) of why a give-up did not land — absent when it did —
/// and `rule` the rule as it read when it fired. Mirrors the TS `DecisionSaid`.
#[derive(Clone, Debug, PartialEq, Serialize, serde::Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub(crate) enum Said {
    Cast {
        skill: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        target: Option<String>,
    },
    PlanGiveUp,
    NothingFired,
    NotInPlan,
    BattleGoalGiveUp {
        rule: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        detail: Option<appconfig::UiMsg>,
    },
    AheadGiveUp {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        detail: Option<appconfig::UiMsg>,
    },
}

/// One row of the result screen's per-champion table — the one reader's row.
pub(crate) use autopilot::battle::FinishRow as HeroResult;

/// Reads the result screen's per-champion table once its dialog is up —
/// polled for a while, since the dialog follows the HUD's close by a beat.
/// Read-only: nothing is touched.
async fn read_finish_table(link: &GameLink) -> (Vec<HeroResult>, Option<bool>, Option<String>) {
    let f = &gamelink::surface::surface().battle.finish;
    // The dialog's OWN verdict is the only trustworthy answer. The recorder's
    // last snapshot is taken before the killing blow lands (snapshot reads
    // stop the instant `BattleFinished` flips, because the engine tears its
    // state down), so the enemy is still standing in every capture and
    // judging the outcome from the board called every win a loss — a dungeon
    // VICTORY reported lost.
    //
    // Finding the dialog and reading the verdict are ONE step: a view that
    // answers `_battleResultType` IS the finish dialog, whatever mode it
    // belongs to. That is what lets a mode nobody has visited work on first
    // contact — matching a list of known names reported every unlisted
    // mode's win as a loss (the arena, same day).
    let mut found: Option<(String, bool)> = None;
    for _ in 0..20 {
        if let Ok(views) = link.views().await {
            for v in views
                .iter()
                .filter(|v| v.context.as_deref().is_some_and(|c| f.is_finish_context(c)))
            {
                if let Some(won) = read_finish_verdict(link, &v.name, f).await {
                    found = Some((v.name.clone(), won));
                    break;
                }
            }
        }
        if found.is_some() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(750)).await;
    }
    // `found` carries the dialog and its verdict together, so the verdict is
    // already decided by the time the row list below is probed — an unknown
    // row-list spelling costs the table, never the outcome.
    let Some((dialog, won)) = found.map(|(d, w)| (d, Some(w))) else {
        return (Vec::new(), None, None);
    };
    let dialog = dialog.as_str();
    // Quiet: a PvE result screen names no opponent.
    let enemy_name = link
        .context_inspect_quiet(dialog, Some(&f.enemy_name_path))
        .await
        .ok()
        .and_then(|d| d.get("string")?.as_str().map(str::to_owned))
        .filter(|n| !n.is_empty());
    // Which spelling this mode uses for the row list. Settled by asking for
    // row #0: an unknown spelling costs the table, never the verdict above.
    let mut list = None;
    for candidate in &f.heroes_stats {
        let probe = format!("{candidate}/#0/{}", f.row.avatar);
        // Quiet: every spelling but this mode's misses, by design.
        if link
            .context_inspect_quiet(dialog, Some(&probe))
            .await
            .is_ok_and(|d| autopilot::dump::has_fields(&d))
        {
            list = Some(candidate);
            break;
        }
    }
    let Some(list) = list else {
        return (Vec::new(), won, enemy_name);
    };
    (autopilot::battle::finish_rows(link, dialog, list).await, won, enemy_name)
}

/// The finish dialog's `_battleResultType`, as a verdict.
///
/// `None` where the property could not be read or carried a value the SSOT
/// does not name — an honest unknown, never a default "lost".
async fn read_finish_verdict(
    link: &GameLink,
    dialog: &str,
    f: &gamelink::surface::BattleFinish,
) -> Option<bool> {
    // An IntProperty wraps its payload: read `_value` off the property's OWN
    // dump, not as a path under it (it is a value type — descending errors).
    // Quiet: the Chimera's and the Hydra's dialogs carry none (their score
    // decides), so a miss there is expected.
    let dump = link.context_inspect_quiet(dialog, Some(&f.result_type_path)).await.ok()?;
    let v = autopilot::dump::field_i32(&dump, &f.value)?;
    // The enum→verdict rule lives on the surface: the dungeon runner reads it
    // from the same place, so there is one answer rather than two.
    f.won_from(v)
}

/// Recorder store: the last `recorder.max_fights` fights (so you can go back
/// through earlier fights, not just the current one). The queue runner also
/// reads it to infer fight outcomes (victory / ally deaths) from the final
/// snapshot. The cap itself is not kept here: the loop reads it off the live
/// config when a fight starts, and that is the ONLY moment older fights are
/// dropped — never when the Settings number is edited (it autosaves per
/// keystroke, so "100" typed digit by digit passes through 1 and 10).
#[derive(Default)]
pub(crate) struct RecorderData {
    pub(crate) fights: Vec<Fight>,
}
#[derive(Default)]
pub(crate) struct RecorderStore(pub(crate) std::sync::Arc<Mutex<RecorderData>>);

/// Whether a fight is running right now, published by the recorder loop (which
/// polls the engine anyway) so anything else can ask WITHOUT its own read.
///
/// It exists so the background sync can stay off the client mid-combat: the
/// sync's bulk reads are the most expensive thing the app asks of the game
/// (`/champions` owned the worst frame of nearly every sample taken during a
/// live fight, up to 39 ms), and a fight is exactly when the
/// player can least afford them. Nothing else may WRITE this — the recorder is
/// the only thing that knows.
/// `pub` rather than `pub(crate)` because it appears in `store_sync`'s
/// signature, which is itself public (the headless sync example links this
/// crate as a library).
#[derive(Default)]
pub struct BattleFlag(pub(crate) std::sync::atomic::AtomicBool);

impl BattleFlag {
    pub fn in_battle(&self) -> bool {
        self.0.load(std::sync::atomic::Ordering::Relaxed)
    }
}

/// Lightweight fight-list entry for the fight selector.
#[derive(Serialize)]
struct FightMeta {
    index: usize,
    /// The archive key (`fightarchive::key_for`) — the handle the past-battle
    /// lists pick by, so a surface holding this row can say which of THEIR
    /// rows is the one on screen.
    key: String,
    started_ms: u64,
    turns: usize,
    /// How many engine records the recorder holds for it — every command's
    /// results, the open window's included. This moves when the RECORD does,
    /// which the live board cannot say: the recorder reads the ring on its
    /// own beat, so a row can land after the board already moved, and a
    /// list refetched on the board alone then trails one move behind.
    moves: usize,
    /// Opponent champ names, for labelling the fight.
    opponent: String,
    /// Where it ran, the game's own stage id — 0 when the capture carried no
    /// setup. The Battle page's picker NAMES a fight by its place, and it
    /// holds this list long before the archive digests are read, so without
    /// it the control said one thing (the enemy champions) and the list it
    /// opened said another (the place) for the same fight.
    /// Derived exactly as `digest_of` derives it.
    stage_id: i64,
    /// The Super Raid factor it ran at (1 = none) — 0 when the capture
    /// carried no setup. The box a run asked for may have been refused, so
    /// a farm counts its energy by this.
    multiplier: i64,
    /// The result screen's per-champion table, when it was read.
    result: Vec<HeroResult>,
    /// The team that fought it, when the app played it.
    team_id: Option<String>,
    /// Did it win? `None` while the fight is still running (nothing has been
    /// decided yet) and for a capture with no enemy to judge against.
    won: Option<bool>,
}

/// Lightweight timeline entry for the turn scrubber (no per-unit payload).
#[derive(Serialize)]
struct TurnMeta {
    index: usize,
    turn: i64,
    tick: i64,
    round: i64,
    unix_ms: u64,
    /// Champions of ours a Hydra took at THIS step: devoured here and not
    /// at the step before. Empty everywhere outside a Hydra.
    devoured: Vec<DevouredUnit>,
}

#[derive(Serialize)]
struct DevouredUnit {
    name: Option<String>,
    type_id: i64,
    owner_id: i64,
    id: i64,
}

/// Cap on stored turns per fight so a long fight can't grow memory unbounded.
const RECORDER_MAX_TURNS: usize = 3000;

/// How often the recorder asks the engine whose turn it is WHILE A FIGHT IS
/// RUNNING. Fast, because this is the resolution the capture is worth: a turn
/// that comes and goes between two polls is a turn the replay never sees.
const RECORDER_FIGHT_POLL: std::time::Duration = std::time::Duration::from_millis(400);

/// …and how often it asks while NO fight is running. Every one of these ticks
/// is a `/context-inspect` that lands on the game's RENDER thread (the bridge
/// pump drains on Unity's main thread), so out of combat the fast rate buys
/// nothing and costs the player frames — the app is usually in the background
/// precisely because they are playing.
///
/// Nothing is missed by idling: entering a fight is itself what restores the
/// fast rate (see the `in_battle` arm below), and the first thing the loop
/// does on that transition is open the fight — which happens on the tick that
/// notices, not on a schedule. The only effect is that a fight is noticed up
/// to this long after it starts, and the engine has not acted a turn by then.
const RECORDER_IDLE_POLL: std::time::Duration = std::time::Duration::from_millis(2000);

/// How long after the game's own pause screen went a missing HUD still reads
/// as "coming back", not as the fight's end (`battle._pauseComment`).
const RECORDER_PAUSE_GRACE: std::time::Duration = std::time::Duration::from_secs(5);

/// [`store::now_ms`], as the fight records spell a time.
fn now_ms() -> u64 {
    store::now_ms() as u64
}

/// The hook's new records into the open window, and each target's damage
/// from their hits into the fight's running sum. The engine's `DamageTaken`
/// read 0 on every board of a whole Hydra fight (the earlier
/// ones read it, about the hits' sum), so a battle goal on "team · damage
/// dealt" judged a 50-billion fight as 0 and retried it.
fn take_events(
    pending: &mut Vec<autopilot::battle_events::BattleEvent>,
    hit_taken: &mut std::collections::HashMap<UnitKey, f64>,
    evs: Vec<autopilot::battle_events::BattleEvent>,
) {
    add_hits(hit_taken, evs.iter().flat_map(|e| &e.hits));
    pending.extend(evs);
}

/// Appends a captured turn to the fight that started at `started_ms` (capped
/// at RECORDER_MAX_TURNS).
///
/// Addressed by START TIME, never by position: importing a replay or opening
/// an archived fight pushes onto the same vector, so `last()` mid-battle can
/// be somebody else's fight. `started_ms` comes from [`now_ms`] behind the
/// 400 ms poll, so no two live fights share one.
///
/// Returns whether this was the fight's FIRST turn — the moment it becomes
/// offerable (before it, `digest_of` knows no champions), and so the one poll
/// that should announce it. Later turns change nothing a seed list shows.
fn push_recorded_turn(store: &Mutex<RecorderData>, started_ms: u64, turn: RecordedTurn) -> bool {
    let mut d = store.lock().unwrap();
    let Some(f) = d.fights.iter_mut().find(|f| f.started_ms == started_ms) else { return false };
    let first = f.turns.is_empty();
    // This window is now CLOSED, so the provisional row for it goes: leaving
    // it would show the same turn twice, once committed and once pending.
    f.pending = None;
    f.turns.push(turn);
    let overflow = f.turns.len().saturating_sub(RECORDER_MAX_TURNS);
    if overflow > 0 {
        f.turns.drain(0..overflow);
    }
    first
}

/// Background loop: watches for a battle and captures a full snapshot on each new
/// turn. Each new fight is appended — earlier fights are kept (up to max_fights).
/// Read-only.
///
/// A snapshot pushed when `CurrentTurn` becomes N shows the state BEFORE turn N
/// acts, and reading battle state after `BattleFinished` flips crashes the game
/// (the engine frees the objects — crash lesson #5). So the killing blow can
/// only be recorded by already holding it: every poll where the engine advanced
/// (`AllTicks` moved) refreshes a ROLLING buffer — snapshot + the casts logged
/// since the last pushed turn — and the fight-end transition pushes that buffer
/// as the final turn. That final state (one team dead) is what the replay and
/// video show as the END step.
async fn battle_recorder_loop(
    link: GameLink,
    store: std::sync::Arc<Mutex<RecorderData>>,
    config: std::sync::Arc<Mutex<appconfig::Config>>,
    icons: std::sync::Arc<IconCache>,
    app: tauri::AppHandle,
    archive_dir: Option<std::path::PathBuf>,
    battle_flag: std::sync::Arc<BattleFlag>,
) {
    let mut last_turn: i64 = -1;
    let mut in_fight = false;
    // The live fight's identity — its start time, set when the fight begins.
    // Turns and the archive hook address the fight BY THIS, never by position:
    // an import or an archive-open mid-battle would otherwise make somebody
    // else's fight `last()` and silently swallow the real one.
    let mut fight_started_ms: u64 = 0;
    let mut icons_warmed = false;
    // Whether THIS fight's stage tuning has been stored — the setup is fixed
    // for the whole battle, so one successful save is the whole job.
    let mut tuning_saved = false;
    // Commands already consumed from the engine's `_record.Commands` — each
    // snapshot stores only the casts of ITS window (exact, incl. A1s).
    let mut log_count: usize = 0;
    let mut rolling: Option<(autopilot::battle::TurnMarker, autopilot::battle::BattleSnapshot)> =
        None;
    let mut pending_actions: Vec<autopilot::battle::BattleAction> = Vec::new();
    // The engine's own results, per command (the hook). `hook_next` is the
    // sequence to read next — None while the plugin has no hook to offer.
    let mut pending_events: Vec<autopilot::battle_events::BattleEvent> = Vec::new();
    // Each unit's damage taken, summed off the hook's hits since the fight
    // began ([`take_events`]): what every board the recorder keeps is lifted
    // to ([`lift_damage`]) where the engine reads less.
    let mut hit_taken: std::collections::HashMap<UnitKey, f64> = Default::default();
    // Which trials were done at the last turn boundary (Chimera; empty
    // elsewhere) — every step between boundaries carries the same list.
    let mut last_trials_done: Vec<i64> = Vec::new();
    let mut hook_next: Option<i64> = None;
    let mut last_roll_tick: i64 = i64::MIN;
    // When the game's own pause screen was last seen over this fight.
    let mut pause_seen: Option<std::time::Instant> = None;
    loop {
        // Paced by what is actually happening: fight cadence while a fight is
        // live, the idle cadence otherwise. `in_fight` is last tick's answer,
        // which is the honest one to sleep on — the current answer is exactly
        // what the read below is about to establish.
        tokio::time::sleep(if in_fight { RECORDER_FIGHT_POLL } else { RECORDER_IDLE_POLL }).await;
        let marker = match autopilot::battle::read_turn(&link).await {
            Ok(m) => m,
            // The read failed — the bridge is down, or the game closed. The
            // fight state is now UNKNOWN, and "unknown" must not read as "a
            // fight is on": the flag gates the background sync and the icon
            // retries, so a stuck `true` silently freezes both for the rest
            // of the session (the game can close mid-fight and never come
            // back, and nothing else ever clears it). `in_fight` stays as it
            // was so an open capture is not torn down by one dropped read;
            // only the published flag falls back to the safe answer.
            Err(_) => {
                battle_flag.0.store(false, std::sync::atomic::Ordering::Relaxed);
                // What they read is the same in every game: over only when
                // the last one is gone, or a closed game would have it read
                // again and again off the one still open.
                if !app.state::<games::Games>().answered(&link, false) {
                    learned::game_gone();
                    game_names::game_gone();
                }
                continue;
            }
        };
        app.state::<games::Games>().answered(&link, true);
        // The game's own pause screen hides the HUD, yet the fight runs on
        // behind it — near its turn cap the game raises it by itself, and
        // Continue resumes the SAME fight. Ending the capture there split
        // one long battle into two logs. Held a beat past the pause too:
        // the HUD answers again a moment after Continue.
        if !marker.in_battle && in_fight {
            if matches!(link.battle_pause_read().await, Ok(true)) {
                pause_seen = Some(std::time::Instant::now());
                continue;
            }
            if pause_seen.is_some_and(|at| at.elapsed() < RECORDER_PAUSE_GRACE) {
                continue;
            }
        }
        if !marker.in_battle {
            // The client is up and not fighting: the moment to learn what
            // this patch added (once per run; `learned.rs`).
            learned::maybe_learn(&link, battle_flag.clone());
            // …and the moment to notice which language the game speaks.
            game_names::maybe_refresh(&link, &app, battle_flag.clone());
        }
        if !marker.in_battle {
            if in_fight {
                in_fight = false;
                battle_flag.0.store(false, std::sync::atomic::Ordering::Relaxed);
                // The battle UI has loaded the status-effect icon bundle by
                // now, so warm the optimizer's effect-picker icons into the
                // persistent index (once per app run) — AFTER the fight, never
                // during it. These are paced main-thread asset lookups, and
                // measured live a warm running mid-combat owned
                // the worst frame of a 30 s window at 53 ms — three dropped
                // frames from one read, while the player was fighting.
                // The bundle stays mounted after the fight, so nothing is lost
                // by waiting; only the moment moves.
                if !icons_warmed {
                    icons_warmed = true;
                    tauri::async_runtime::spawn(warm_effect_icons(link.clone(), icons.clone()));
                }
                // The killing blow's record lands after the last poll that
                // could read it: the engine finishes the fight on the same
                // tick, so no refresh follows. The hook's ring is the plugin's
                // own, rooted apart from the torn-down battle state, and stays
                // readable from the village — so the last command is read HERE
                // (the one engine read this branch makes, and not of the board).
                if let Some(from) = hook_next {
                    if let Ok((evs, next)) = autopilot::battle_events::read_from(&link, from).await
                    {
                        hook_next = Some(next);
                        take_events(&mut pending_events, &mut hit_taken, evs);
                    }
                }
                // A shadow processor never outlives its fight (it roots the
                // engine objects it holds): release whatever one is held.
                autopilot::battle_shadow::drop_all(&link).await;
                // Fight just ended: the rolling buffer holds the newest state
                // read while the battle was still live — push it as the END
                // turn if it advanced past the last pushed one. Never read the
                // board here.
                //
                // No buffer at all when nothing refreshed between the last
                // boundary and the finish: the tick moved only as the fight
                // tore down and that read was dropped — an enemy's cast that
                // set off a passive which killed every enemy
                // ("no move is recorded"). The OPEN window's
                // snapshot, the boundary's own, stands in; the row's board
                // comes off the record read above in any case.
                let captured =
                    rolling.take().map(|(m, s)| (m.turn, m.tick, m.round, s)).or_else(|| {
                        let mut d = store.lock().unwrap();
                        d.fights
                            .iter_mut()
                            .find(|f| f.started_ms == fight_started_ms)
                            .and_then(|f| f.pending.take())
                            .map(|p| (p.turn, p.tick, p.round, p.snapshot))
                    });
                if let Some((turn, tick, round, mut snapshot)) = captured {
                    // The killing blow's hits were read just above.
                    lift_damage(&mut snapshot, &hit_taken);
                    learned::saw(
                        snapshot.teams.iter().flat_map(|t| t.units.iter().map(|u| u.type_id)),
                    );
                    // Push when the engine advanced past the last pushed turn,
                    // OR when casts are still in hand: the killing blow is
                    // logged on the same tick as the turn that landed it, so
                    // gating on the tick alone dropped the fight's last move.
                    // An equal-tick push carries
                    // exactly those casts and is the fight's END row.
                    let newer = {
                        let d = store.lock().unwrap();
                        d.fights
                            .iter()
                            .find(|f| f.started_ms == fight_started_ms)
                            .and_then(|f| f.turns.last())
                            .is_none_or(|t| tick > t.tick)
                    };
                    if newer || !pending_actions.is_empty() || !pending_events.is_empty() {
                        // Never the first turn of anything (the fight has been
                        // recording), so nothing to announce here — the
                        // archive write below is what this transition tells
                        // the UI about.
                        let _ = push_recorded_turn(
                            &store,
                            fight_started_ms,
                            RecordedTurn {
                                turn,
                                tick,
                                round,
                                unix_ms: now_ms(),
                                snapshot,
                                actions: std::mem::take(&mut pending_actions),
                                events: std::mem::take(&mut pending_events),
                                trials_done: last_trials_done.clone(),
                            },
                        );
                    }
                }
                pending_actions.clear();
                pending_events.clear();
                // The fight is OVER, so there is no open window any more —
                // whether or not the push above happened. `push_recorded_turn`
                // clears it as it commits, but both of its gates can be false
                // (the engine did not advance and no cast was left in hand),
                // and then the last provisional row would outlive the fight:
                // a finished capture reporting one extra step that `turns`
                // does not hold, forever, since nothing else ever clears it.
                if let Some(f) = store
                    .lock()
                    .unwrap()
                    .fights
                    .iter_mut()
                    .find(|f| f.started_ms == fight_started_ms)
                {
                    f.pending = None;
                }
                // The fight is complete: archive it. This is the ONE moment a
                // capture is whole (the END turn is pushed above), and the one
                // moment the disk cap is enforced — never on a Settings edit,
                // which autosaves per keystroke.
                let (keep, max_mb) = {
                    let c = config.lock().unwrap();
                    (fightarchive::Keep::of(&c.recorder), c.recorder.max_archive_mb)
                };
                let dir = archive_dir.clone();
                let store = store.clone();
                let started_ms = fight_started_ms;
                let finish_link = link.clone();
                let app_for_archive = app.clone();
                // The result screen follows the HUD's close by a beat: read
                // its per-champion table first (the game's own dealt / taken
                // / healing), THEN archive — so the file carries it. Cloning
                // a long fight is not the polling loop's job either — it must
                // be back at the engine in 400 ms — so the CLONE, not just the
                // serializing, happens off the loop. The store is locked only
                // briefly.
                tauri::async_runtime::spawn(async move {
                    let (table, won, enemy_name) = read_finish_table(&finish_link).await;
                    // By start time, not by position: the memory window may
                    // have dropped this fight, and an import may have landed
                    // after it.
                    let finished = {
                        let mut d = store.lock().unwrap();
                        let at = d.fights.iter().position(|f| f.started_ms == started_ms);
                        match at {
                            Some(i) => {
                                let f = &mut d.fights[i];
                                if !table.is_empty() {
                                    f.result = table;
                                }
                                // Only ever ADD an answer: a dialog that was
                                // missed leaves the verdict unknown rather
                                // than overwriting one already read.
                                if won.is_some() {
                                    f.won = won;
                                }
                                if enemy_name.is_some() {
                                    f.enemy_name = enemy_name;
                                }
                                // Removed here, not filtered on read: a run
                                // of tries would otherwise push the battles
                                // that were played out of the memory window.
                                if is_discarded_try(f) {
                                    log::info!(
                                        "recorder: dropped a try the play-ahead guard gave up \
                                         ({} turns)",
                                        f.turns.len()
                                    );
                                    d.fights.remove(i);
                                    None
                                } else {
                                    (!f.turns.is_empty()).then(|| f.clone())
                                }
                            }
                            None => None,
                        }
                    };
                    match finished {
                        Some(mut f) => {
                            let done = app_for_archive.clone();
                            tauri::async_runtime::spawn_blocking(move || {
                                archive_fight(&done, dir.as_deref(), &mut f, keep, max_mb);
                                // The row moved from memory to disk and grew
                                // its outcome; a list showing either source
                                // re-reads.
                                games::tell(&done, &finish_link, FIGHT_CHANGED_EVENT, ());
                            });
                        }
                        // No archive write will announce it, and a dropped
                        // try must leave the lists drawn from memory.
                        None => {
                            games::tell(&app_for_archive, &finish_link, FIGHT_CHANGED_EVENT, ());
                        }
                    }
                });
            }
            continue;
        }
        let mut just_started = false;
        if !in_fight {
            // MEMORY holds only the recent fights — the scrubber's working
            // set. The archive on disk is the long tail (`recorder.max_fights`,
            // enforced when a fight is written), and anything dropped here is
            // still resolvable by loading its file.
            // BEFORE the lock: this pulls the whole roster family out of
            // SQLite and parses it, and every other holder of the recorder
            // mutex (the fight list, a timeline read, a snapshot) would wait
            // on that parse. The answer is about this instant either way.
            let ally_gear = ally_gear_at_start(&app, &link);
            let account = {
                use tauri::Manager;
                app.try_state::<store::Store>().and_then(|s| games::account_or_recent(&link, &s))
            };
            let mut d = store.lock().unwrap();
            fight_started_ms = now_ms();
            d.fights.push(Fight {
                started_ms: fight_started_ms,
                turns: Vec::new(),
                result: Vec::new(),
                enemy_name: None,
                // Tagged by `recorder_tag` when the APP is the one playing;
                // a fight it merely watched keeps them empty.
                team_id: None,
                farm_run_id: None,
                decisions: Default::default(),
                decisions_by_row: true,
                // Decided at the END, off the result screen.
                won: None,
                pending: None,
                // Settled just below, once the hook has been asked.
                hooked: None,
                // The gear question is about THIS moment, so it is asked here
                // and never again: the build that fought is the one worn as
                // the fight opened, whatever is moved afterwards.
                ally_gear,
                account,
            });
            let overflow = d.fights.len().saturating_sub(fightarchive::MEMORY_FIGHTS);
            if overflow > 0 {
                d.fights.drain(0..overflow);
            }
            last_turn = -1;
            log_count = 0;
            in_fight = true;
            battle_flag.0.store(true, std::sync::atomic::Ordering::Relaxed);
            tuning_saved = false;
            rolling = None;
            pending_actions.clear();
            pending_events.clear();
            hit_taken.clear();
            last_roll_tick = i64::MIN;
            just_started = true;
        }
        if just_started {
            // The hook, installed as the fight starts (idempotent) and read
            // from the first record captured since the recorder noticed the
            // fight — less the idle poll's lag, which is how long a fight can
            // have been running before this tick. Outside the store lock:
            // the loop is a spawned future, and a guard held across an await
            // is what keeps it from being one.
            hook_next = autopilot::battle_events::start(
                &link,
                fight_started_ms as i64 - 2 * RECORDER_IDLE_POLL.as_millis() as i64,
            )
            .await;
            // Settled ONCE, here, and never re-read off the rows: this is
            // what makes row numbering append-only for the whole fight.
            if let Some(f) = store.lock().unwrap().fights.last_mut() {
                f.hooked = Some(hook_next.is_some());
            }
        }
        // The hook's ring is read EVERY poll, not only when the engine's tick
        // moved: the ring's list is one small answer, and an ally attack is
        // one command whose animation plays for seconds while `AllTicks`
        // stands still — its row waited for the next champion's turn.
        // A record lands in the open window at once; the
        // refresh below still attaches whatever it reads to the same window.
        if !just_started {
            if let Some(from) = hook_next {
                if let Ok((evs, next)) = autopilot::battle_events::read_from(&link, from).await {
                    hook_next = Some(next);
                    if !evs.is_empty() {
                        take_events(&mut pending_events, &mut hit_taken, evs);
                        let mut d = store.lock().unwrap();
                        if let Some(p) = d
                            .fights
                            .iter_mut()
                            .find(|f| f.started_ms == fight_started_ms)
                            .and_then(|f| f.pending.as_mut())
                        {
                            p.events = pending_events.clone();
                        }
                    }
                }
            }
        }
        // Refresh the rolling buffer whenever the engine advanced. `read()`
        // re-checks BattleFinished itself and returns not_in_battle instead of
        // walking a torn-down fight; such a read is dropped, keeping the last
        // good state for the END push.
        // …or whenever the TURN moved: an extra turn, or a unit already past
        // 100% TM, starts the next turn with no tick at all, and a refresh
        // keyed on the tick alone pushed that boundary with its casts unread
        // — the move list ran a turn behind on exactly those turns
        // ("I already made the turn for Marius").
        if marker.tick != last_roll_tick || marker.turn != last_turn {
            last_roll_tick = marker.tick;
            if let Ok(mut snapshot) = autopilot::battle::read(&link).await {
                if snapshot.in_battle {
                    // Server-baked enemy tuning, if this stage has any. It is
                    // the fight's own setup, so it never changes mid-battle —
                    // stored once and only for stages whose numbers exist
                    // nowhere else (BACKLOG C13). The recorder keeps just the
                    // last N fights, so this goes to the PERSISTENT store: a
                    // stage learned today must still be known months later.
                    if !tuning_saved {
                        tuning_saved = save_stage_tuning(&app, &snapshot);
                    }
                    let acts = autopilot::battle::read_log_from(&link, log_count)
                        .await
                        .unwrap_or_default();
                    log_count += acts.len();
                    pending_actions.extend(acts);
                    if let Some(from) = hook_next {
                        if let Ok((evs, next)) =
                            autopilot::battle_events::read_from(&link, from).await
                        {
                            hook_next = Some(next);
                            take_events(&mut pending_events, &mut hit_taken, evs);
                        }
                    }
                    lift_damage(&mut snapshot, &hit_taken);
                    // Mirror the open window into the store so the move list
                    // can show the turn being WATCHED. Without this a row only
                    // appears once the next boundary closes it, which put the
                    // list a whole turn behind the fight.
                    {
                        let mut d = store.lock().unwrap();
                        if let Some(f) =
                            d.fights.iter_mut().find(|f| f.started_ms == fight_started_ms)
                        {
                            f.pending = Some(RecordedTurn {
                                turn: marker.turn,
                                tick: marker.tick,
                                round: marker.round,
                                unix_ms: now_ms(),
                                snapshot: snapshot.clone(),
                                actions: pending_actions.clone(),
                                events: pending_events.clone(),
                                trials_done: last_trials_done.clone(),
                            });
                        }
                    }
                    rolling = Some((marker, snapshot));
                }
            }
        }
        if marker.turn != last_turn {
            last_turn = marker.turn;
            // The push below consumes the rolling buffer. Clearing the mark
            // too lets the NEXT poll rebuild it even if the engine has not
            // advanced a tick — otherwise a fight that ends on the tick it
            // last pushed has no buffer left to push as its END row, and the
            // killing blow's cast goes with it.
            last_roll_tick = i64::MIN;
            // Normally the buffer was just refreshed (same poll). If that read
            // failed, fall back to a direct read so the turn isn't lost.
            let captured = match rolling.take() {
                Some((m, snapshot)) => Some((m.tick, snapshot)),
                None => match autopilot::battle::read(&link).await {
                    Ok(mut s) if s.in_battle => {
                        lift_damage(&mut s, &hit_taken);
                        Some((marker.tick, s))
                    }
                    _ => None,
                },
            };
            if let Some((tick, snapshot)) = captured {
                // The FIRST turn is when this fight learns who is in it, and
                // so the moment a seed list can offer it — announced here
                // rather than at fight end, which is minutes later and (for a
                // fight whose result dialog never resolves) up to 15 s later
                // still. Announced once: later turns tell a list nothing.
                // The boundary snapshot is ALSO the opening of the next window:
                // it was read after the turn advanced, so it names the unit
                // whose turn it now is.
                let opening = snapshot.clone();
                // The trials as the boundary leaves them: a few round trips,
                // once per turn, and nothing at all outside Chimera beyond
                // finding no dictionary.
                last_trials_done = trial_ids_done(&link).await;
                let first = push_recorded_turn(
                    &store,
                    fight_started_ms,
                    RecordedTurn {
                        turn: marker.turn,
                        tick,
                        round: marker.round,
                        unix_ms: now_ms(),
                        snapshot,
                        actions: std::mem::take(&mut pending_actions),
                        events: std::mem::take(&mut pending_events),
                        trials_done: last_trials_done.clone(),
                    },
                );
                if first {
                    games::tell(&app, &link, FIGHT_CHANGED_EVENT, ());
                }
                // Open the next window AT ONCE, so the champion whose turn it
                // is has a row while still choosing
                // ("moves has no entry for the current champ's turn"). The
                // refresh that would open it is keyed on the engine's tick,
                // and the tick does not move while the game waits for input.
                if let Some(f) = store
                    .lock()
                    .unwrap()
                    .fights
                    .iter_mut()
                    .find(|f| f.started_ms == fight_started_ms)
                {
                    f.pending = Some(RecordedTurn {
                        turn: marker.turn,
                        tick,
                        round: marker.round,
                        unix_ms: now_ms(),
                        snapshot: opening,
                        actions: Vec::new(),
                        events: Vec::new(),
                        trials_done: last_trials_done.clone(),
                    });
                }
            }
        }
    }
}

/// Every stage whose server-baked enemy tuning has been observed, keyed by
/// stage id — what the stage corpus cannot carry (BACKLOG C13).
///
/// The picker merges these over the corpus so a captured stage shows the
/// numbers you actually meet, and an uncaptured one can say it does not know
/// them rather than printing the champion's own sheet as fact.
#[tauri::command]
fn stage_tuning(
    store: State<'_, store::Store>,
) -> std::collections::HashMap<String, serde_json::Value> {
    // Seed first, observed fights over it — PER CHAMPION, not per stage: a
    // capture is this install's own reading of the live game, so it wins any
    // disagreement for the champions it saw, but it only sees the turn-one
    // board. A Hydra's pooled heads are in the seed and never in a capture,
    // and replacing the whole stage would lose them the moment it is fought.
    let mut out = stage_tuning_seed().clone();
    for (id, raw) in store.stage_tuning() {
        let Ok(captured) = serde_json::from_str::<Vec<serde_json::Value>>(&raw) else {
            continue;
        };
        let merged = out.entry(id.to_string()).or_insert_with(|| serde_json::json!([]));
        let Some(slots) = merged.as_array_mut() else {
            continue;
        };
        let type_of = |v: &serde_json::Value| v.get("type_id").and_then(serde_json::Value::as_i64);
        for slot in captured {
            let type_id = type_of(&slot);
            match slots.iter_mut().find(|s| type_id.is_some() && type_of(s) == type_id) {
                Some(seeded) => *seeded = slot,
                None => slots.push(slot),
            }
        }
    }
    out
}

/// Stages read straight off the game's static data and checked in — the
/// numbers we have without anyone having fought them in THIS install
/// (`stage-tuning.json`, `npm run game:stage-tuning`). Parsed once: every
/// picker asks for it, and the file is a few thousand lines.
fn stage_tuning_seed() -> &'static std::collections::HashMap<String, serde_json::Value> {
    static SEED: std::sync::OnceLock<std::collections::HashMap<String, serde_json::Value>> =
        std::sync::OnceLock::new();
    SEED.get_or_init(|| {
        const RAW: &str = include_str!(concat!(env!("OUT_DIR"), "/stage-tuning.json"));
        #[derive(serde::Deserialize)]
        struct Seed {
            stages: std::collections::HashMap<String, serde_json::Value>,
        }
        serde_json::from_str::<Seed>(RAW)
            .map(|s| s.stages)
            .expect("docs/reference/data/stage-tuning.json matches the stage-tuning schema")
    })
}

/// Stores a fight's server-baked enemy tuning, if it has any.
///
/// Returns whether the job is DONE for this fight — true also when there is
/// nothing to store, since a stage tuned the ordinary way (its rows are in the
/// corpus) will not grow modifiers later in the same battle. False only means
/// "no setup read yet", which is worth retrying on the next turn.
///
/// Deliberately quiet: this is a bonus the recorder collects in passing, and a
/// failure to write it must never disturb a fight being recorded.
fn save_stage_tuning(app: &tauri::AppHandle, snapshot: &autopilot::battle::BattleSnapshot) -> bool {
    use tauri::Manager;
    let Some(setup) = snapshot.setup.as_ref() else {
        return false;
    };
    if setup.enemy_modifiers.is_empty() || setup.stage_id == 0 {
        return true;
    }
    let Some(store) = app.try_state::<store::Store>() else {
        return false;
    };
    let Ok(json) = serde_json::to_string(&setup.enemy_modifiers) else {
        return true;
    };
    match store.put_stage_tuning(setup.stage_id, &json) {
        // Debug: one line per fight; only a failure is worth a release log.
        Ok(()) => log::debug!(
            "stage {} tuning captured ({} enemy slots)",
            setup.stage_id,
            setup.enemy_modifiers.len()
        ),
        Err(e) => log::warn!("stage {} tuning not stored: {e}", setup.stage_id),
    }
    true
}

/// WHICH OWNED COPY a battle unit is, among the copies the capture kept.
///
/// THE ROSTER ID ANSWERS IT. `InventoryHeroId` is on the unit and joins
/// straight to `/champions`, so the copy that fought is a lookup — verified
/// live against a five-champion team, every slot matching its roster row
/// exactly, the empowered one of two Nekmo Thaars included.
///
/// Everything below it is for a recording made before that id was read, where
/// the type id is genuinely all there is. Then the copies are RANKED and the
/// best one stands, because "which of these two is she" has no true answer and
/// a stable, defensible guess beats a coin toss:
///
///  1. the most EMPOWER — the likelier champion to be fielded,
///  2. then the most GEAR — a fuller build is the more useful thing to
///     restore, and an unworn copy is not the one that fought,
///  3. then the LOWEST roster id — the oldest copy, so the same fight always
///     resolves the same way.
///
/// Empower is a RANK here, never a match: requiring it to be equal made an
/// unrecorded copy fall through to whatever came first in the list.
///
/// ONE SIDE AT A TIME, parallel to `units`, and each copy is claimed ONCE: a
/// team fielding two of one champion is two copies, and the ranking alone
/// handed both slots the same one. Recorded ids claim first, so a guess never
/// takes a copy the fight named for another slot.
fn ally_copies<'a>(
    fight: &'a Fight,
    units: &[&autopilot::battle::UnitView],
) -> Vec<Option<&'a RosterCopy>> {
    claim_once(
        units,
        &fight.ally_gear,
        // A NAMED copy is that copy or nobody of ours: in a co-op battle the
        // mates' champions stand on our side too, and a mate's champion took
        // the gear of our own copy of her.
        |u, c| {
            c.type_id == u.type_id
                && (u.inventory_hero_id == 0 || c.id == 0 || c.id == u.inventory_hero_id)
        },
        |u, c| c.id != 0 && c.id == u.inventory_hero_id,
        |_, c| (c.empower, c.gear.len(), std::cmp::Reverse(c.id)),
    )
}

/// Each unit's own candidate, parallel to `units`, and each candidate claimed
/// ONCE: every unit's `named` one first, so a guess never takes a candidate
/// the fight named for another slot; then, for the rest, the best by `rank`
/// of her `same` ones still free.
fn claim_once<'a, U, C, K: Ord>(
    units: &[U],
    cands: &'a [C],
    same: impl Fn(&U, &C) -> bool,
    named: impl Fn(&U, &C) -> bool,
    rank: impl Fn(usize, &C) -> K,
) -> Vec<Option<&'a C>> {
    let mut taken = vec![false; cands.len()];
    let mut out = vec![None; units.len()];
    for by_name in [true, false] {
        for (i, u) in units.iter().enumerate() {
            if out[i].is_some() {
                continue;
            }
            let hit = cands
                .iter()
                .enumerate()
                .filter(|&(j, c)| !taken[j] && same(u, c) && (!by_name || named(u, c)))
                .max_by_key(|&(j, c)| rank(j, c));
            if let Some((j, c)) = hit {
                taken[j] = true;
                out[i] = Some(c);
            }
        }
    }
    out
}

/// EVERY OWNED COPY on the account, as the last sync saw it — her gear plus
/// what tells two copies of one champion apart. `ally_copies` picks the one that
/// fought out of this; `archive_fight` trims it to those champions before the
/// capture is written.
///
/// Read from the STORED roster, not from the battle: `BattleHero` carries no
/// artifact ids (stats, skills and a summed `Bonuses` block, and that is all),
/// so the fight itself cannot answer what its champions wore. The stored
/// roster can, and reading it costs the game nothing — which is the point, at
/// the one moment a fight is opening and the client is busiest.
///
/// It is therefore only as fresh as the last sync. Re-gearing in game and
/// fighting before a sync records the PREVIOUS build; the alternative is a
/// bridge read landing on the render thread exactly as the battle loads, which
/// the poll loop is deliberately thin to avoid.
///
/// Whole-roster rather than only this fight's champions: the teams are not
/// populated yet on the turn a fight starts (`Fight::side` has to skip empty
/// opening captures), so there is nobody to filter by.
///
/// An UNGEARED copy is kept too, with an empty map. She is still one of the
/// copies `ally_copies` has to choose between, and she still carries the
/// blessing grade the battle object cannot state — dropping her drew a
/// fully awakened champion with no red stars and handed her gear to a sibling
/// copy that never fought.
///
/// Quiet, like every bonus the recorder collects in passing: no store, no
/// account, no roster or unparseable rows all mean an empty list, never a
/// disturbed fight.
fn ally_gear_at_start(app: &tauri::AppHandle, link: &GameLink) -> Vec<RosterCopy> {
    use tauri::Manager;
    let mut out = Vec::new();
    let Some(store) = app.try_state::<store::Store>() else {
        return out;
    };
    let Some(account) = games::account_or_recent(link, &store) else {
        return out;
    };
    let roster = sfclink::server::roster_rows(&store.family_value(&account, store::ROSTER_FAMILY));
    let Some(rows) = roster.as_array() else {
        return out;
    };
    for row in rows {
        let Some(type_id) = row.get("typeId").and_then(serde_json::Value::as_i64) else {
            continue;
        };
        // An ABSENT or empty `artifacts` block is an ungeared copy, not a row
        // to skip — see the note above.
        let gear: std::collections::BTreeMap<String, i64> = row
            .get("artifacts")
            .and_then(serde_json::Value::as_object)
            .into_iter()
            .flatten()
            .filter_map(|(slot, id)| id.as_i64().filter(|n| *n > 0).map(|n| (slot.clone(), n)))
            .collect();
        // EVERY copy, with what tells copies apart. Which one fought is
        // decided in `digest_of`, against the unit the battle actually read.
        out.push(RosterCopy {
            id: row.get("id").and_then(serde_json::Value::as_i64).unwrap_or(0),
            type_id,
            empower: row.get("empower").and_then(serde_json::Value::as_i64).unwrap_or(0),
            blessing_grade: row
                .get("doubleAscend")
                .and_then(|d| d.get("grade"))
                .and_then(serde_json::Value::as_i64)
                .unwrap_or(0),
            gear,
        });
    }
    out
}

/// Opponent champ names from a fight's first captured turn (for labelling).
fn opponent_label(fight: &Fight) -> String {
    // `steps`, not `turns`: a fight whose first boundary has not closed yet
    // is known ONLY through its open window, and a label read off `turns`
    // alone left the live fight — the one the picker exists to show — unnamed.
    let Some(first) = fight.steps().next() else {
        return String::new();
    };
    first
        .snapshot
        .teams
        .iter()
        .find(|t| !t.is_player)
        .map(|t| t.units.iter().map(unit_name).collect::<Vec<_>>().join(", "))
        .unwrap_or_default()
}

/// Whether a captured unit is dead. HP alone is not the answer: a unit can sit
/// at 0 HP without the engine having killed it, and a veiled/revived one
/// disagrees the other way — so the engine's own `IsDead` flag is ORed in.
///
/// THE one definition, shared by outcome inference
/// and the archive digest, and mirrored by `isDead` in `src/states.ts`. A
/// second copy is how the digest's "Won" chip came to disagree with the
/// runner's verdict on the same fight.
pub(crate) fn unit_is_dead(unit: &autopilot::battle::UnitView) -> bool {
    unit.hp <= 0.0
        || unit
            .status
            .iter()
            .any(|s| s == &gamelink::surface::surface().battle.hero_state.dead_flag)
}

/// Did the fight WIN?
///
/// THE RESULT SCREEN'S OWN VERDICT WHERE IT WAS READ. The recorded turns
/// cannot answer this: snapshot reads stop the instant `BattleFinished` flips
/// (the engine tears its state down — crash lesson #5), so the last capture
/// is always from BEFORE the killing blow. The enemy is still standing in it,
/// and judging by the board reported every win as a loss (a dungeon VICTORY the app called lost).
///
/// The board is only the FALLBACK, for a capture that never saw a finish
/// dialog — an imported fight, or a mode whose dialog is not listed yet. Even
/// then it asks whether every ENEMY is dead, not whether an ally survived,
/// which would call a timed-out fight a win. `None` stays `None`: an unknown
/// outcome is never drawn as a loss.
///
/// One helper because both surfaces ask: the archive digest and the fight
/// selector's badge. A second copy would be a second answer.
///
/// It answers for a fight that has ENDED. A running fight has no verdict yet
/// — its last recorded turn still has the enemy standing, which the fallback
/// reads as a loss — so a caller showing a live fight must not draw this.
pub(crate) fn outcome_of(fight: &Fight) -> Option<bool> {
    if fight.won.is_some() {
        return fight.won;
    }
    // The LAST step, open window included: it is the newest board there is,
    // and on a capture that never closed a boundary it is the only one.
    //
    // LOST only when OUR side is wiped; WON when every enemy unit is down;
    // otherwise unknown. "Not every enemy is dead" used to read as a loss,
    // and a Spider's Den win ends with the boss down and her spiderlings
    // standing (the log said won, the record lost).
    fight.steps().last().and_then(|t| {
        let side = |player: bool| {
            t.snapshot
                .teams
                .iter()
                .filter(move |tm| tm.is_player == player)
                .flat_map(|tm| tm.units.iter())
        };
        if side(true).next().is_some() && side(true).all(unit_is_dead) {
            return Some(false);
        }
        if side(false).next().is_some() && side(false).all(unit_is_dead) {
            return Some(true);
        }
        None
    })
}

/// Distils a finished fight into its archive digest — the small record the
/// list, the filters and an offline analysis read instead of the full turns.
///
/// Everything here is derived from the capture alone, so an IMPORTED fight
/// digests exactly like a live one.
/// Where a fight ran, as the game's own stage id; 0 when no turn carried a
/// setup at all.
///
/// The FIRST turn that actually carried one, not simply the first turn:
/// `read_setup` is best-effort per snapshot (a failed GameLink read yields
/// `None`), so one transient miss on the opener would file the whole fight
/// under stage 0 — invisible to every stage-filtered query, which is the
/// archive's headline use.
///
/// Shared by `digest_of` and `FightMeta` so the archive and the live fight
/// list can never disagree about where one fight was.
fn stage_id_of(fight: &Fight) -> i64 {
    fight.steps().find_map(|t| t.snapshot.setup.as_ref()).map_or(0, |s| s.stage_id)
}

/// How the engine read one champion at the fight's start — either side.
fn unit_setup(
    u: &autopilot::battle::UnitView,
    blessing_grade: i64,
    build: Option<&autopilot::battle::SlotBuildView>,
    leader: Option<&autopilot::battle::LeaderShareView>,
) -> fightarchive::UnitSetup {
    fightarchive::UnitSetup {
        // Her leader's aura in points: the flat part, plus the percent part
        // of her own sheet before gear (`PureBaseStats`; `BaseStats` on a
        // recording without it). On the crit stats a percent ADDS to the
        // fraction itself, as everywhere (`StatLine::adds_directly`).
        aura: leader.map(|l| {
            let base =
                if u.pure_base_stats.is_empty() { &u.base_stats } else { &u.pure_base_stats };
            let roles = &gamelink::surface::surface().battle.stat_roles;
            let direct = |f: &str| f == roles.crit_chance || f == roles.crit_damage;
            let mut points = l.flat.clone();
            for (field, pct) in &l.percent {
                let add = if direct(field) {
                    *pct
                } else {
                    pct * base.get(field).copied().unwrap_or(0.0)
                };
                *points.entry(field.clone()).or_default() += add;
            }
            points.retain(|_, v| *v != 0.0);
            points
        }),
        stats: u.stats.clone(),
        base_stats: u.base_stats.clone(),
        pure_base_stats: u.pure_base_stats.clone(),
        // The SLOT's own answers where the setup gave them (both sides; an
        // enemy's exist nowhere else) — the unit's fields are side flags.
        relic: build.and_then(|b| b.relic.as_ref()).map_or(u.relic_type, |r| r.type_id),
        relic_rank: build.and_then(|b| b.relic.as_ref()).map_or(0, |r| r.rank),
        relic_level: build.and_then(|b| b.relic.as_ref()).map_or(0, |r| r.level),
        blessing: build.map(|b| b.blessing).filter(|&id| id != 0).unwrap_or(u.blessing_id),
        level: u.level,
        grade: u.grade,
        blessing_grade: build.and_then(|b| b.ascend_grade).unwrap_or(blessing_grade),
        empower: u.empower_level,
        // An old recording without the kit list has no exact answer, and a
        // guessed split would file kit skills as sets: none, then.
        granted: if u.kit_skill_ids.is_empty() {
            Vec::new()
        } else {
            u.skills.iter().map(|s| s.type_id).filter(|id| !u.kit_skill_ids.contains(id)).collect()
        },
        pieces: build.map(|b| b.pieces.clone()).unwrap_or_default(),
        masteries: build.map(|b| b.masteries.clone()).unwrap_or_default(),
    }
}

/// Which setup build is each unit's, parallel to `units` (one side): same
/// side, same champion, the same copy where both name one — and each build
/// claimed ONCE, so two of one champion on a team (an arena twin, either side)
/// get a build each rather than both the first.
fn builds_for<'a>(
    builds: &'a [autopilot::battle::SlotBuildView],
    units: &[&autopilot::battle::UnitView],
    ally: bool,
) -> Vec<Option<&'a autopilot::battle::SlotBuildView>> {
    // The named copy first, then whichever of the champion's builds is left,
    // in board order.
    claim_once(
        units,
        builds,
        |u, b| b.ally == ally && b.type_id == u.type_id,
        |u, b| u.inventory_hero_id != 0 && b.inventory_hero_id == u.inventory_hero_id,
        |j, _| std::cmp::Reverse(j),
    )
}

fn digest_of(fight: &Fight) -> fightarchive::FightDigest {
    // The same first-setup-bearing turn `stage_id_of` reads, kept here because
    // the engine version comes off it too.
    let setup = fight.steps().find_map(|t| t.snapshot.setup.as_ref());
    // Both sides' builds, off the first setup that carried them.
    let builds = trackers::builds_of(fight);
    let stage_id = stage_id_of(fight);
    // Each unit's leader share, off the first setup that carried them.
    let leader = fight
        .steps()
        .find_map(|t| t.snapshot.setup.as_ref().filter(|s| !s.leader.is_empty()))
        .map(|s| s.leader.as_slice())
        .unwrap_or_default();
    let leader_of = |u: &autopilot::battle::UnitView, ally: bool| {
        leader.iter().find(|l| l.ally == ally && l.slot == u.slot)
    };
    // Same reasoning for the rosters: the first turn that saw any team at
    // all, so a thin opening capture does not empty the champion filter.
    let named = |units: &[&autopilot::battle::UnitView]| -> Vec<String> {
        units.iter().copied().map(unit_name).collect()
    };
    let allies = fight.side(true);
    let enemies = fight.side(false);
    let copies = ally_copies(fight, &allies);
    // Every skill anyone cast, and every effect kind that was ever on the
    // board — the two filters that turn "find me a dozen examples" into one
    // query. Both scan ALL turns: a skill cast on the last turn matters as
    // much as the opener.
    let skills_cast =
        fightarchive::tidy(fight.steps().flat_map(|t| t.actions.iter().map(|a| a.skill_type_id)));
    // The KIND ("Stun"), not the icon sprite ("StatusStun"): the doc, the API
    // type and the dialog's Effect box all promise a kind, and `matches`
    // compares the whole string — storing the sprite name made every real
    // search return nothing. `icon` is only the fallback for a capture whose
    // kind never resolved.
    let effects_seen = fightarchive::tidy(fight.steps().flat_map(|t| {
        t.snapshot
            .teams
            .iter()
            .flat_map(|tm| tm.units.iter())
            .flat_map(|u| u.effects.iter())
            .filter_map(|e| e.kind.clone().or_else(|| e.icon.clone()))
    }));
    let victory = outcome_of(fight);
    fightarchive::FightDigest {
        key: fightarchive::key_for(fight.started_ms, stage_id),
        started_ms: fight.started_ms,
        turns: fight.steps().count(),
        stage_id,
        engine_version: setup.map_or(0, |s| s.engine_version),
        allies: named(&allies),
        // Board order, parallel to `allies` — the seed for "plan this team
        // again". TYPE ids, not names: a name is localized and two champions
        // can share one, while the type id is what the corpus and the roster
        // both key on — and NOT `UnitView.id`, the battle-instance id (a
        // board slot), which joins to nothing. Which COPY of a champion a
        // type id means is resolved at seed time against the roster.
        ally_type_ids: allies.iter().map(|u| u.type_id).collect(),
        // WHICH COPY fought each slot, straight off the unit — the fight
        // names it, so nothing downstream has to guess. 0 where the capture
        // carries none, which the seed reads as "match by type id instead".
        ally_hero_ids: allies.iter().map(|u| u.inventory_hero_id).collect(),
        enemies: named(&enemies),
        // Board order, a twin listed twice: every per-slot list below is
        // parallel to it.
        enemy_type_ids: enemies.iter().map(|u| u.type_id).collect(),
        ally_unit_ids: allies.iter().map(|u| u.id).collect(),
        enemy_unit_ids: enemies.iter().map(|u| u.id).collect(),
        // Boss-ness comes from the hero corpus (`BossData` — the only
        // reliable signal; a stage's own slot flag reads false even for the
        // dungeon dragon). Resolved ONCE here so filtering never has to.
        has_boss: enemies.iter().any(|u| damage::is_boss_type(u.type_id)),
        skills_cast,
        effects_seen,
        victory,
        // Captured at the fight's start, kept only for the champions who
        // actually fought it: the roster read is whole-account (the teams are
        // not populated on the opening turn), and an archive row has no reason
        // to carry the gear of champions this fight never saw.
        // WHICH COPY FOUGHT — a LOOKUP, because the fight names it
        // (`ally_copies`), slot by slot: two copies of one champion can be
        // geared completely differently.
        ally_gear: copies.iter().map(|c| c.map(|c| c.gear.clone()).unwrap_or_default()).collect(),
        // How the engine itself read each ally at turn one — the sheet the
        // card shows beside that fight's gear. Taken straight off the capture
        // (`allies` is already the first turn that saw a team), so nothing is
        // reconstructed and nothing can drift from what actually fought.
        ally_setup: allies
            .iter()
            .zip(&copies)
            .zip(builds_for(builds, &allies, true))
            // NOT from `u.ascension`: `DoubleAscendGrade` reads 1 for every
            // ally and 0 for every enemy on this object — a side flag, not a
            // grade. The account's own copy answers it, found the same way
            // her gear was.
            .map(|((u, c), b)| {
                Some(unit_setup(u, c.map_or(0, |c| c.blessing_grade), b, leader_of(u, true)))
            })
            .collect(),
        // The other side off the same turn — no copy of ours to ask for a
        // blessing grade, so 0.
        enemy_setup: enemies
            .iter()
            .zip(builds_for(builds, &enemies, false))
            .map(|(u, b)| Some(unit_setup(u, 0, b, leader_of(u, false))))
            .collect(),
        // Who the APP fielded, where it did — the runner's own tag, so a team
        // can list the battles it fought and no others.
        team_id: fight.team_id.clone(),
        // A PvP fight's opponent and whether it was a Siege test fight, off
        // the first setup that carried them and the result screen.
        friendly: setup.map(|s| s.friendly),
        enemy_user_id: fight.steps().find_map(|t| t.snapshot.setup.as_ref()?.enemy_owner_id),
        enemy_name: fight.enemy_name.clone(),
        enemy_power: fight.steps().find_map(|t| t.snapshot.setup.as_ref()?.enemy_power),
        // The farm run that played it, so the history folds the run.
        farm_run_id: fight.farm_run_id.clone(),
        account: fight.account.clone(),
        // Filled by `fightarchive::archive` from the files it writes; a
        // digest that is not an archive row occupies nothing.
        bytes: 0,
    }
}

/// A try the play-ahead guard GAVE UP — not a battle anybody fought. A long
/// sitting makes hundreds of these 0–2 turn stubs;
/// the run's Record card counts them, the record keeps only what was played.
/// A REFUSED give-up played the fight out, so only a fired one counts.
fn is_discarded_try(fight: &Fight) -> bool {
    fight.decisions.values().any(|d| d.fired && matches!(d.said, Said::AheadGiveUp { .. }))
}

/// Writes a finished fight to the archive (full capture + digest + index),
/// then prunes to the configured cap. Never fails a fight: an unwritable
/// archive is logged and forgotten, exactly like the icon index.
fn archive_fight(
    app: &tauri::AppHandle,
    dir: Option<&std::path::Path>,
    fight: &mut Fight,
    keep: fightarchive::Keep,
    max_mb: u64,
) {
    let Some(dir) = dir else { return };
    // TRIMMED TO WHO FOUGHT, once, here. `ally_gear_at_start` reads the WHOLE
    // roster because the teams are not populated on the opening turn — but by
    // now they are, and an archived fight has no reason to carry (nor to
    // export, nor to be pruned by the size cap for) the gear of a few thousand
    // champions it never saw. `ally_copies` only ever looks at copies of the
    // unit's own type, so keeping those loses nothing it can answer.
    let fought: std::collections::HashSet<i64> =
        fight.side(true).iter().map(|u| u.type_id).collect();
    fight.ally_gear.retain(|c| fought.contains(&c.type_id));
    let fight = &*fight;
    let json = match serde_json::to_string(fight) {
        Ok(j) => j,
        Err(e) => {
            log::warn!("fight archive: could not serialize the fight: {e}");
            return;
        }
    };
    let digest = digest_of(fight);
    match fightarchive::archive(dir, digest.clone(), &json, keep, max_mb) {
        Ok(key) => {
            // The usage record (`usage.rs`), on the account the fight was
            // read from at its start (`Fight.account`); a fight from before
            // that field falls back to the account in use now.
            use tauri::Manager;
            if let Some(store) = app.try_state::<store::Store>() {
                if let Some(account) = fight.account.clone().or_else(|| store.most_recent_account())
                {
                    usage::record(&store, &account, &digest);
                }
            }
            // Debug: one line per fight; the warn below is what a report needs.
            log::debug!("fight archive: stored {key} ({} turns)", fight.turns.len());
            if let Err(e) = boardfeatures::add(dir, &key, boards_of(fight)) {
                log::warn!("fight archive: could not keep the boards of {key}: {e}");
            }
        }
        Err(e) => log::warn!("fight archive: could not store the fight: {e}"),
    }
}

/// Where WebView2 keeps its Chromium profile — deliberately OUTSIDE the
/// install folder (see the window builder in `setup`).
///
/// A sibling of the install rather than a child of it, so that the install
/// folder holds nothing but static files and can live in a synced folder.
/// `None` only when the platform has no LOCALAPPDATA, where the caller falls
/// back to Tauri's default.
pub(crate) fn webview_data_dir() -> Option<std::path::PathBuf> {
    let local = std::env::var("LOCALAPPDATA").ok()?;
    Some(std::path::PathBuf::from(local).join("ruestmeister-webview"))
}

/// Moves an existing `EBWebView` profile out of the install folder, once.
///
/// Nothing here is precious — WebView2 rebuilds a profile from nothing, and
/// what is lost is cache rather than user data — but leaving the old folder
/// behind would mean an install that still cannot be shared, and a user who
/// followed the README would be none the wiser. So it is moved when it can be,
/// and simply left when it cannot (the app is running from it, a permission
/// bites): the new profile is built fresh either way, and the only cost is an
/// orphaned folder.
fn migrate_webview_profile(app: &tauri::AppHandle, to: &std::path::Path) {
    use tauri::Manager;
    // Already migrated (or a fresh install): nothing to do.
    if to.exists() {
        return;
    }
    let Ok(install) = app.path().resolve("", tauri::path::BaseDirectory::LocalData) else {
        return;
    };
    let old = install.join(&app.config().identifier).join("EBWebView");
    if !old.is_dir() {
        return;
    }
    match std::fs::rename(&old, to) {
        Ok(()) => log::info!("webview profile moved out of the install folder to {}", to.display()),
        Err(e) => log::warn!(
            "webview profile left at {} ({e}) — a fresh one is built at {}",
            old.display(),
            to.display()
        ),
    }
}

/// The app's own data folder — `%APPDATA%\ruestmeister` on Windows. The default
/// the backup folder resolves to when the user has named none, so it is asked
/// for through ONE function rather than re-derived per call site.
pub(crate) fn app_data_dir(app: &tauri::AppHandle) -> Option<std::path::PathBuf> {
    use tauri::Manager as _;
    app.path().app_data_dir().ok()
}

/// Where finished fights are archived RIGHT NOW.
///
/// A `Mutex`, not a plain path: fights live in the
/// backup folder with everything else, so changing that folder re-points the
/// archive immediately rather than at the next start. Every reader takes the
/// current value at the moment it acts — the recorder resolves it per fight,
/// so a fight that starts before a change and ends after it is written where
/// the user last said, never to a folder that has gone away.
///
/// `None` when the platform gave us no app-data dir and nothing is configured
/// (the archive then does nothing, exactly as before).
pub(crate) struct FightArchive(pub(crate) std::sync::Mutex<Option<std::path::PathBuf>>);

impl FightArchive {
    /// The archive folder as it stands. Cloned out rather than held: this is
    /// read on the recorder's path and must never keep a lock across IO.
    pub(crate) fn get(&self) -> Option<std::path::PathBuf> {
        self.0.lock().unwrap().clone()
    }

    /// Re-point the archive. Called when the backup folder changes and when
    /// fights are switched on or off.
    pub(crate) fn set(&self, dir: Option<std::path::PathBuf>) {
        *self.0.lock().unwrap() = dir;
        // A re-point may follow a move of the files: nothing held about
        // either folder is trusted past it.
        fightarchive::forget_all();
    }
}

/// The archived fights matching `filter`, NEWEST first — the list a manager
/// view shows. Off the archive's held index (`fightarchive::list`), so a list
/// opens no file at all.
///
/// `offset` / `limit` answer one PAGE of that order: a menu reads the archive
/// a page at a time, so its first rows do not wait for a thousand digests to
/// cross the bridge. Absent = from the newest / to the oldest.
///
/// Prunes to the COUNT cap when it binds: opening the list is one of the two
/// moments retention is enforced (the other is archiving a fight), because
/// those are the only times the result is observable. See the module note.
///
/// Async and off the UI thread anyway: the first list of a session loads and
/// parses the index from disk.
#[tauri::command]
async fn fight_archive_list(
    archive: State<'_, FightArchive>,
    cfg: State<'_, ConfigState>,
    filter: Option<fightarchive::FightFilter>,
    offset: Option<usize>,
    limit: Option<usize>,
) -> Result<Vec<fightarchive::FightDigest>, String> {
    let Some(dir) = archive.get() else {
        return Ok(Vec::new());
    };
    // Read the cap and release the lock — never held across an await.
    let keep = {
        let c = cfg.config.lock().unwrap();
        fightarchive::Keep::of(&c.recorder)
    };
    let filter = filter.unwrap_or_default();
    let (offset, limit) = (offset.unwrap_or(0), limit.unwrap_or(usize::MAX));
    tauri::async_runtime::spawn_blocking(move || {
        fightarchive::list_page(&dir, keep, &filter, offset, limit)
    })
    .await
    .map_err(appconfig::internal)
}

/// Parses one archived capture straight off its file, through the same
/// migration steps as [`load_fight_json`]. Blocking: call it off the async
/// runtime. A capture can be tens of megabytes; read through a buffer rather
/// than into one more copy of the text.
fn read_archived_fight(dir: &std::path::Path, key: &str) -> Result<Fight, String> {
    let file = fightarchive::open_fight(dir, key)
        .ok_or_else(|| err_msg(app_messages::ARCHIVE_BATTLE_GONE))?;
    let raw: serde_json::Value = serde_json::from_reader(file).map_err(appconfig::internal)?;
    load_fight_value(raw).map_err(appconfig::internal)
}

/// A fight's boards as the board model reads them (`autopilot::board_value`).
fn boards_of(fight: &Fight) -> Vec<autopilot::board_value::Board> {
    boardfeatures::sample(fight.turns.iter().map(|t| &t.snapshot))
}

/// Every decided fight of the archive with its boards — what the board model
/// learns from (`src/boardModel.ts`). The first ask after an update reads the
/// boards of every older fight off its capture (once, then they are kept), so
/// it can take a while; the read runs off the async runtime.
#[tauri::command]
async fn board_observations(
    archive: State<'_, FightArchive>,
) -> Result<Vec<boardfeatures::Observation>, String> {
    let dir = archive.get().ok_or_else(|| err_msg(app_messages::ARCHIVE_NONE))?;
    tauri::async_runtime::spawn_blocking(move || {
        boardfeatures::observations(&dir, |key| {
            read_archived_fight(&dir, key).ok().map(|f| boards_of(&f))
        })
    })
    .await
    .map_err(appconfig::internal)?
    .map_err(appconfig::internal)
}

/// One fight's digest derived AFRESH — from memory first, else from its
/// stored capture, never from the archive's index row: a row archived by an
/// older version can lack fields added since (an older fight's
/// `enemy_setup`), which the capture still has. Reads only: the recorder's window is not touched, which is what lets the
/// arena log fill hundreds of past battles without pushing out the fights a
/// user is scrubbing.
#[tauri::command]
async fn fight_archive_digest(
    archive: State<'_, FightArchive>,
    rec: games::OfGame<RecorderStore>,
    key: String,
) -> Result<fightarchive::FightDigest, String> {
    {
        let d = rec.0.lock().unwrap();
        if let Some(f) =
            d.fights.iter().find(|f| fightarchive::key_for(f.started_ms, stage_id_of(f)) == key)
        {
            return Ok(digest_of(f));
        }
    }
    let dir = archive.get().ok_or_else(|| err_msg(app_messages::ARCHIVE_NONE))?;
    // ~1 MB of JSON per call, so the read and the parse stay off the async
    // runtime.
    tauri::async_runtime::spawn_blocking(move || {
        read_archived_fight(&dir, &key).map(|f| digest_of(&f))
    })
    .await
    .map_err(appconfig::internal)?
}

/// Loads one archived fight into the in-memory recorder and returns its index
/// there — how the Battle page opens a fight older than the memory window.
/// Re-loading a fight already in memory just returns where it is.
///
/// Async, the read and parse off the runtime: a capture can be tens of
/// megabytes, and a sync command runs on the main thread.
#[tauri::command]
async fn fight_archive_open(
    archive: State<'_, FightArchive>,
    rec: games::OfGame<RecorderStore>,
    key: String,
) -> Result<usize, String> {
    // MEMORY FIRST, by the key the lists hand out (`fight_digest` builds it the
    // same way). The past-battle list unions the recorder's fights with the
    // archive, and a fight reaches the disk only after its result dialog is
    // read — up to 15 s later, or never. Going to the disk first answered
    // "no longer in the archive" for the fight that had just been fought.
    {
        let d = rec.0.lock().unwrap();
        let held = d
            .fights
            .iter()
            .position(|f| fightarchive::key_for(f.started_ms, stage_id_of(f)) == key);
        if let Some(i) = held {
            return Ok(i);
        }
    }
    let dir = archive.get().ok_or_else(|| err_msg(app_messages::ARCHIVE_NONE))?;
    let fight = tauri::async_runtime::spawn_blocking(move || read_archived_fight(&dir, &key))
        .await
        .map_err(appconfig::internal)??;
    // It may have been opened while this one was being read: `hold_past_fight`
    // answers the copy already held rather than adding a second.
    let mut d = rec.0.lock().unwrap();
    hold_past_fight(&mut d, fight).ok_or_else(|| err_msg(app_messages::BATTLE_NOT_KEPT))
}

/// Puts a PAST fight (opened from the archive, or imported) into memory in
/// start-time order and answers its index. Appending put it after the live
/// fight, and everything that reads "the last fight" as the one being fought
/// (`recorder_tag`, the shadow rows, the Battle page's Live view) then read
/// the old one; stepping back through the archive did it on every press.
///
/// The memory window still applies, so the working set stays bounded: the
/// oldest goes, but never the fight just opened — stepping back through
/// the archive opens the oldest every time. Located AFTER the eviction,
/// which shifts every index down.
///
/// A fight already held (same `started_ms`, the recorder's identity for a
/// fight) is not added again: its index is answered instead, so opening or
/// importing one twice never holds two copies.
fn hold_past_fight(d: &mut RecorderData, fight: Fight) -> Option<usize> {
    let started_ms = fight.started_ms;
    if let Some(i) = d.fights.iter().position(|f| f.started_ms == started_ms) {
        return Some(i);
    }
    let at = d.fights.partition_point(|f| f.started_ms <= started_ms);
    d.fights.insert(at, fight);
    while d.fights.len() > fightarchive::MEMORY_FIGHTS {
        let oldest = usize::from(d.fights[0].started_ms == started_ms);
        d.fights.remove(oldest);
    }
    d.fights.iter().position(|f| f.started_ms == started_ms)
}

/// Whether a fight is running right now, as the recorder last saw it.
///
/// Costs the GAME nothing: it reads the flag the recorder already maintains
/// from its own polling, so the UI can back off during combat without adding
/// the very traffic it is trying to avoid. Cheap enough to ask often.
#[tauri::command]
fn in_battle(battle: games::OfGame<BattleFlag>) -> bool {
    battle.in_battle()
}

/// The recorded fights (oldest first) for the fight selector.
#[tauri::command(async)]
fn recorder_fights(rec: games::OfGame<RecorderStore>) -> Vec<FightMeta> {
    rec.0.lock().unwrap().fights.iter().enumerate().map(|(index, f)| fight_meta(index, f)).collect()
}

/// What the plan and the aim DECIDED in fight `fight`, by turn — the move
/// list's second lines; empty for a fight the app only watched.
///
/// Apart from the fight list on purpose: that list is polled every second by
/// several screens, and a long fight's map (a line per turn, ~250 KB at
/// 2000 turns) rode along on every poll of every fight held.
#[tauri::command(async)]
fn recorder_decisions(
    rec: games::OfGame<RecorderStore>,
    fight: usize,
) -> std::collections::BTreeMap<i64, Decision> {
    rec.0.lock().unwrap().fights.get(fight).map(|f| f.decisions.clone()).unwrap_or_default()
}

/// One fight's row of the fight list.
fn fight_meta(index: usize, f: &Fight) -> FightMeta {
    FightMeta {
        index,
        key: fightarchive::key_for(f.started_ms, stage_id_of(f)),
        started_ms: f.started_ms,
        turns: f.steps().count(),
        moves: f.steps().map(|t| t.events.len()).sum(),
        opponent: opponent_label(f),
        stage_id: stage_id_of(f),
        multiplier: f.steps().find_map(|t| t.snapshot.setup.as_ref()).map_or(0, |s| s.multiplier),
        result: f.result.clone(),
        team_id: f.team_id.clone(),
        won: outcome_of(f),
    }
}

/// The fights the recorder holds in MEMORY, as archive digests — the live
/// fight included, from its very first turn.
///
/// Why this exists beside `fight_archive_list`: a fight only reaches the
/// archive when it ENDS, and then only after the result dialog has been read.
/// Everything a seed needs (who fought, and where) is settled the moment the
/// first turn lands, so a surface that offers "the team you just fought with"
/// should not wait on either. This is the same `FightDigest` shape from the
/// same `digest_of`, so a caller can union the two lists and dedupe by `key`
/// without knowing which side a row came from — the archived row simply
/// replaces the live one once it is written.
///
/// A fight with no turns yet is skipped: it has no champions to offer, so it
/// would be a row that cannot be picked.
#[tauri::command]
fn recorder_digests(rec: games::OfGame<RecorderStore>) -> Vec<fightarchive::FightDigest> {
    recorder_digests_of(&rec)
}

/// [`recorder_digests`]' answer, for a caller holding the store.
pub(crate) fn recorder_digests_of(rec: &RecorderStore) -> Vec<fightarchive::FightDigest> {
    // `steps`, not `turns`: the fight being fought RIGHT NOW may have only
    // its open window so far, and filtering on `turns` hid it from every list
    // that unions memory with the archive.
    rec.0
        .lock()
        .unwrap()
        .fights
        .iter()
        .filter(|f| f.steps().next().is_some())
        .map(digest_of)
        .collect()
}

/// Tags the fight in flight with WHO played it and what was decided.
///
/// The recorder cannot know either: it watches the engine, while the team and
/// the plan's reasoning live in the app that is driving. Before this, both
/// stayed in the running `BattleRun` and died with it — a fight reopened from
/// the archive showed a bare move list and could not name the team that fought
/// it (BACKLOG B0 b+i).
///
/// The target is the fight BEING RECORDED, and only that one — gated on the
/// battle flag, which the recorder raises when it pushes a fight and drops the
/// moment the engine says the battle is over. A tag outside a fight is a
/// no-op rather than an error, because the runner tags as soon as it fields
/// a team and the recorder may not have seen the first turn yet.
///
/// The gate is the whole point. Without it this wrote to `fights.last()`, which
/// between fielding a team and the recorder's next poll is still the PREVIOUS
/// fight: an at-end retry relabelled the fight it had just finished with the
/// new team and — since the runner resets its map before re-entering — wiped
/// that fight's decisions with an empty one. The recorder addresses a fight by
/// `started_ms` and never by position for exactly this reason (see the loop's
/// own note above `fight_started_ms`).
///
/// Decisions REPLACE rather than merge: the runner holds the whole map and
/// resends it, so a retry that restarts the map cannot leave a stale turn
/// behind.
///
/// Returns whether the tag LANDED. The runner fields its team a beat before
/// the recorder opens the fight, so its first tag legitimately arrives too
/// early; the answer is what lets it try again instead of losing the team on a
/// fight that makes no decisions at all.
#[tauri::command]
fn recorder_tag(
    rec: games::OfGame<RecorderStore>,
    battle: games::OfGame<BattleFlag>,
    team_id: Option<String>,
    decisions: Option<std::collections::BTreeMap<i64, Decision>>,
    farm_run_id: Option<String>,
) -> bool {
    if !battle.in_battle() {
        return false;
    }
    let mut d = rec.0.lock().unwrap();
    let Some(f) = d.fights.last_mut() else { return false };
    if let Some(team) = team_id {
        f.team_id = Some(team);
    }
    if let Some(run) = farm_run_id {
        f.farm_run_id = Some(run);
    }
    if let Some(map) = decisions {
        f.decisions = map;
    }
    true
}

/// The captured turn timeline (metadata only) of fight `fight`.
#[tauri::command(async)]
fn recorder_timeline(
    rec: games::OfGame<RecorderStore>,
    fight: usize,
    from: Option<usize>,
) -> Vec<TurnMeta> {
    rec.0
        .lock()
        .unwrap()
        .fights
        .get(fight)
        .map(|f| timeline_of(f, from.unwrap_or(0)))
        .unwrap_or_default()
}

/// A fight's turn timeline (metadata only) from step `from` on, open window
/// included — numbered as in the whole fight. `from` keeps a live fight's
/// poll linear, as `recorder_history`'s does: the page holds the steps it
/// read and asks for the new ones.
fn timeline_of(f: &Fight, from: usize) -> Vec<TurnMeta> {
    // The open window counts as a step: it is the turn being watched,
    // and the board must be reachable at it.
    let flag = &gamelink::surface::surface().battle.hero_state.devoured_flag;
    let eaten = |t: &RecordedTurn| -> Vec<(i64, i64)> {
        t.snapshot
            .teams
            .iter()
            .filter(|tm| tm.is_player)
            .flat_map(|tm| tm.units.iter())
            .filter(|u| u.status.iter().any(|s| s == flag))
            .map(|u| (u.owner_id, u.id))
            .collect()
    };
    // Who was devoured on the step before `from`: a step names only the
    // champions taken IN it.
    let mut before: Vec<(i64, i64)> =
        from.checked_sub(1).and_then(|i| f.step(i)).map(eaten).unwrap_or_default();
    f.steps()
        .enumerate()
        .skip(from)
        .map(|(index, t)| {
            let now = eaten(t);
            let devoured = now
                .iter()
                .filter(|k| !before.contains(k))
                .filter_map(|&(owner_id, id)| {
                    t.snapshot
                        .teams
                        .iter()
                        .flat_map(|tm| tm.units.iter())
                        .find(|u| u.owner_id == owner_id && u.id == id)
                        .map(|u| DevouredUnit {
                            name: u.name.clone(),
                            type_id: u.type_id,
                            owner_id,
                            id,
                        })
                })
                .collect();
            before = now;
            TurnMeta {
                index,
                turn: t.turn,
                tick: t.tick,
                round: t.round,
                unix_ms: t.unix_ms,
                devoured,
            }
        })
        .collect()
}

/// The full snapshot at turn `index` of fight `fight`.
#[tauri::command]
fn recorder_snapshot(
    rec: games::OfGame<RecorderStore>,
    fight: usize,
    index: usize,
) -> Option<autopilot::battle::BattleSnapshot> {
    rec.0.lock().unwrap().fights.get(fight).and_then(|f| f.step(index)).map(|t| t.snapshot.clone())
}

/// The exact casts of turn `index`'s window (engine `_record.Commands`) —
/// who cast which skill on whom since the previous snapshot.
#[tauri::command]
fn recorder_actions(
    rec: games::OfGame<RecorderStore>,
    fight: usize,
    index: usize,
) -> Vec<autopilot::battle::BattleAction> {
    rec.0
        .lock()
        .unwrap()
        .fights
        .get(fight)
        .and_then(|f| f.step(index))
        .map(|t| t.actions.clone())
        .unwrap_or_default()
}

/// One turn's row in the MOVE LIST: who acted, with what, on whom — and what
/// changed on the board because of it, read off the two snapshots around the
/// window. Resolved HERE rather than by shipping every snapshot to the UI —
/// the list needs one row per turn, and a long fight's snapshots are megabytes.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct HistoryEntry {
    index: usize,
    /// The recorded turn (the board) this row is shown against — several
    /// rows share one where the engine applied several commands between two
    /// snapshots (an extra turn, an ally attack's own casts).
    snapshot_index: usize,
    /// Read off the engine's own results (the hook) rather than a snapshot
    /// diff: the numbers are the game's, and a second cast in the window is
    /// its own row.
    exact: bool,
    /// The turn this row IS — the one whose cast and HP movement the row
    /// carries. A snapshot is a BOUNDARY: the one pushed when `CurrentTurn`
    /// becomes N holds the state before turn N acts, so the window that ends
    /// there is turn N-1's. The row is therefore numbered off the PREVIOUS
    /// snapshot's marker, not its own — numbering it off its own marker
    /// labelled every row with the turn that had not happened yet.
    /// `None` on the opening boundary, which is the board before anyone acted
    /// and has no turn of its own.
    turn: Option<i64>,
    round: i64,
    /// Acting champion's TYPE id (icon) — 0 when nobody could be resolved.
    actor_type_id: i64,
    actor_name: Option<String>,
    /// True when the actor is on the player's team.
    actor_is_player: bool,
    /// The actor's battle-instance id and owner — the unit key the totals
    /// are summed under. 0/0 when no actor resolved.
    actor_id: i64,
    actor_owner_id: i64,
    /// Which turn of ITS OWN this was for the actor — the boss's third, a
    /// champion's tenth — beside `turn`, which counts every unit's. 0 when
    /// unknown (no actor, or a recording made before the count was read).
    actor_turn: i64,
    /// The skill cast; 0 when the window recorded none.
    skill_type_id: i64,
    /// The actor's kit, in kit order, as (type id, name) — enough for the UI's
    /// `kitBadges` to produce the SAME "A1"/"P" label the champion card shows.
    /// Sent rather than resolved here so that labelling rule stays in one
    /// place; it is five entries per turn, not a snapshot.
    actor_kit: Vec<(i64, Option<String>)>,
    /// The allies an ally attack called in, with the skill each used — only
    /// an exact row can know them.
    helpers: Vec<Helper>,
    /// Whom the cast named, when it named one unit.
    target_name: Option<String>,
    /// The named target's TYPE id, for its face in the move list; 0 when the
    /// cast named nobody (a sweep, or no cast at all).
    target_type_id: i64,
    /// The actor's turn passed without a cast while crowd-controlled.
    skipped: bool,
    /// What each unit took and was healed for during the window.
    deltas: Vec<UnitDelta>,
    /// Who is CREDITED for the HP that moved: the actor for what its cast did,
    /// an effect's producer for a tick (SSOT `battle.tickFamilies`).
    credits: Vec<Credit>,
    /// Effects that appeared / went away, per unit.
    applied: Vec<EffectChange>,
    expired: Vec<EffectChange>,
    /// Units alive before the window and dead after it.
    deaths: Vec<MovedUnit>,
    /// The cast reached EVERY living unit of each side it touched, the actor
    /// aside — "all" in the hover, the group glyph in the row.
    swept: bool,
    /// The Chimera trials this move landed (their ids). Absent when none.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    trials_done: Vec<i64>,
    /// How far this move walked each trial whose progress changed:
    /// [trial id, progress after minus before]. A damage trial counts raw
    /// damage; a re-armed trial walks back (a negative step). Only a
    /// roll-out knows it. Absent when nothing moved.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    trials_moved: Vec<(i64, f64)>,
    /// Champions of ours a Hydra took in this move. Absent when none.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    devoured: Vec<MovedUnit>,
    /// Units back on the board in this move — a fallen champion revived, a
    /// Hydra head regrown. Absent when none.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    revived: Vec<MovedUnit>,
    /// Units that joined the board in this move — a Hydra head regrown (a new
    /// unit), a summon. Absent when none.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    arrived: Vec<MovedUnit>,
    /// The part of this row that ran before its unit could choose — a poison
    /// tick, a passive at the turn's start — as a row with no cast. The board
    /// the row starts on holds it, so the totals up to that board count it.
    /// Absent when nothing did.
    #[serde(skip_serializing_if = "Option::is_none")]
    opening: Option<Box<HistoryEntry>>,
}

/// A unit a move names — fell, devoured, back, joined — by its battle key,
/// never by its name alone: a mirror fight has two Androcs, and the row must
/// say WHICH one fell. The name is for the words.
#[derive(Clone, Serialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub(crate) struct MovedUnit {
    owner_id: i64,
    id: i64,
    is_player: bool,
    name: String,
    /// The champion's type, so every hover that names the unit can show her
    /// face: a unit that joined, was devoured or came back has no damage
    /// row in the move to say it.
    type_id: i64,
}

fn moved_unit(is_player: bool, u: &autopilot::battle::UnitView) -> MovedUnit {
    MovedUnit { owner_id: u.owner_id, id: u.id, is_player, name: unit_name(u), type_id: u.type_id }
}

/// Adds the units of `more` that `into` does not hold yet — by key, so two
/// units of one name both stay.
fn merge_moved(into: &mut Vec<MovedUnit>, more: &[MovedUnit]) {
    for m in more {
        if !into.iter().any(|x| x.owner_id == m.owner_id && x.id == m.id) {
            into.push(m.clone());
        }
    }
}

/// Whether `deltas` + `applied` cover every living unit of each side they
/// touch (the actor aside), against the board as the window opened.
fn swept(
    w: &Window<'_>,
    actor: Option<UnitKey>,
    deltas: &[UnitDelta],
    applied: &[EffectChange],
) -> bool {
    let touched: std::collections::BTreeSet<UnitKey> = deltas
        .iter()
        .map(|d| (d.owner_id, d.id))
        .chain(applied.iter().map(|c| (c.unit_owner_id, c.unit_id)))
        .filter(|k| Some(*k) != actor)
        .collect();
    if touched.len() < 2 {
        return false;
    }
    let board = if w.before.is_empty() { w.cur } else { w.before };
    let sides: std::collections::BTreeSet<bool> =
        board.iter().filter(|(_, u)| touched.contains(&unit_key(u))).map(|(p, _)| *p).collect();
    board
        .iter()
        .filter(|(p, u)| sides.contains(p) && !unit_dead(u) && Some(unit_key(u)) != actor)
        .all(|(_, u)| touched.contains(&unit_key(u)))
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct UnitDelta {
    owner_id: i64,
    id: i64,
    /// Champion type, for the unit's face in the hover's table.
    type_id: i64,
    name: Option<String>,
    is_player: bool,
    /// The engine's own damage-taken counter, moved — exact, and the only
    /// measure that works on a clan boss, whose HP never moves.
    damage: f64,
    /// HP that came back, net of the damage: what heals restored.
    heal: f64,
    /// Turn meter the cast MOVED, in display percent, signed (a fill is
    /// positive, a reduction negative). The actor's own bar is excluded: it
    /// empties by acting, which is the turn itself and not something the
    /// skill did. Natural filling from speed does not appear here either —
    /// the engine advances bars only between turns, and this window is the
    /// turn, so what is left is the skill's own boosts and reductions.
    turn_meter: f64,
    /// A critical hit landed on it this row (exact rows only).
    crit: bool,
    /// The masteries that fired on it this row (SSOT `battle.events.procSkills`)
    /// and how often: (mastery skill id, times). Exact rows only.
    procs: Vec<(i64, u32)>,
    /// WHO did it — the unit this movement is credited to: the effect's
    /// producer the engine named (an ally an ally attack called in, the owner
    /// of the passive that fired, the poisoner whose effect ticked), else the
    /// actor. 0/0 when nobody is credited (a bar the engine moved itself).
    by_owner_id: i64,
    by_id: i64,
    by_type_id: i64,
    by_name: Option<String>,
}

/// The credited unit's identity for a delta or an effect change.
type By = (i64, i64, i64, Option<String>);

fn by_of(u: Option<&(bool, autopilot::battle::UnitView)>) -> By {
    u.map_or((0, 0, 0, None), |(_, u)| (u.owner_id, u.id, u.type_id, u.name.clone()))
}

/// One ally an ally attack called in.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Helper {
    type_id: i64,
    name: Option<String>,
    skill_type_id: i64,
    skill_name: Option<String>,
    /// The helper's kit, so the UI labels its cast ("A1") the way it labels
    /// the actor's.
    kit: Vec<(i64, Option<String>)>,
}

#[derive(Serialize, Default, Clone)]
#[serde(rename_all = "camelCase")]
struct Credit {
    owner_id: i64,
    id: i64,
    dealt: f64,
    healed: f64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct EffectChange {
    unit_name: Option<String>,
    unit_is_player: bool,
    /// The unit it landed on — its face, and the key its line is grouped by.
    unit_type_id: i64,
    unit_owner_id: i64,
    unit_id: i64,
    kind: Option<String>,
    name: Option<String>,
    /// The sprite name (`StatusEffectIcons`), for the effect's own art.
    icon: Option<String>,
    category: Option<String>,
    type_id: i64,
    turns: i64,
    /// The engine tried and the unit shrugged it off (resisted, blocked) —
    /// exact rows only; a diff cannot see an effect that never landed.
    resisted: bool,
    /// WHO did it — the unit this movement is credited to: the effect's
    /// producer the engine named (an ally an ally attack called in, the owner
    /// of the passive that fired, the poisoner whose effect ticked), else the
    /// actor. 0/0 when nobody is credited (a bar the engine moved itself).
    by_owner_id: i64,
    by_id: i64,
    by_type_id: i64,
    by_name: Option<String>,
}

type UnitKey = (i64, i64);

fn unit_key(u: &autopilot::battle::UnitView) -> UnitKey {
    (u.owner_id, u.id)
}

/// Dead is the engine's own flag — a clan boss reads 0 HP all fight long.
fn unit_dead(u: &autopilot::battle::UnitView) -> bool {
    u.status.iter().any(|s| *s == gamelink::surface::surface().battle.hero_state.dead_flag)
}

/// A Hydra head has eaten it: the flag stays set, and it never acts again.
fn unit_devoured(u: &autopilot::battle::UnitView) -> bool {
    u.status.iter().any(|s| *s == gamelink::surface::surface().battle.hero_state.devoured_flag)
}

/// The effect's producer when the family is one that ticks (poison, burn,
/// continuous heal) — the unit credited for HP that moved on someone else's
/// turn. None for an ordinary effect.
fn tick_producer(e: &autopilot::battle::EffectView, heal: bool) -> Option<i64> {
    let fam = &gamelink::surface::surface().battle.tick_families;
    let prefixes = if heal { &fam.heal } else { &fam.damage };
    let kind = e.kind.as_deref()?;
    prefixes.iter().any(|p| kind.starts_with(p.as_str())).then_some(e.producer_id)
}

/// A fight's move rows, from row `from` onward — one per applied COMMAND
/// where the fight was recorded with the engine's own results (BACKLOG B0(g)
/// closed), one per recorded turn WINDOW where it was not.
///
/// A window is the span between two snapshots. With the hook in, every
/// command the engine applied inside it is a row of its own — the extra turn
/// a champion earned, the ally attack a skill called in, the stunned turn
/// that passed — with the exact damage, heals, effect verdicts and deaths the
/// engine reported. Without it (an older recording, an older plugin) the row
/// is the DIFF between the two snapshots, which cannot see a second cast in
/// the same window at all.
///
/// `from` is what keeps a LIVE fight linear: the move list keeps the rows it
/// holds and asks only for the new ones (BACKLOG D11), and the cost of a call
/// does not grow with them — see `history_rows`.
#[tauri::command(async)]
fn recorder_history(
    rec: games::OfGame<RecorderStore>,
    fight: usize,
    from: Option<usize>,
) -> Vec<HistoryEntry> {
    let d = rec.0.lock().unwrap();
    let Some(f) = d.fights.get(fight) else {
        return Vec::new();
    };
    history_rows(f, from.unwrap_or(0)).into_iter().map(|(r, _)| r).collect()
}

/// The rows of a fight from row `from` on, numbered as in the whole list,
/// each with the engine event it was read off (None for a diff row) — the
/// one walk `recorder_history` and `recorder_board` both count rows by, so a
/// row index means the same thing to the list and to the board it opens.
///
/// A row is read against the window before it and the command before it, so
/// the windows whose rows all come before `from` still pass by — but only
/// their references are kept: no unit is cloned and no row built for them.
/// The cheap `row_sites` walk stays O(fight) per call; the expensive part is
/// O(new rows).
fn history_rows(
    f: &Fight,
    from: usize,
) -> Vec<(HistoryEntry, Option<&autopilot::battle_events::BattleEvent>)> {
    let all = row_sites(f);
    let Some(&(start, _)) = all.get(from) else {
        return Vec::new();
    };
    // The rows of the windows before `start`: they are skipped whole, and
    // the first row built is numbered from here.
    let skipped = all.iter().take_while(|(s, _)| *s < start).count();
    // The command before, across windows: its run-on phases open THIS row's
    // turn (`BattleEvent::own`).
    let mut prev_ev: Option<&autopilot::battle_events::BattleEvent> =
        all[..skipped].iter().rev().find_map(|(_, ev)| *ev);
    let mut prev: Option<&RecordedTurn> = start.checked_sub(1).and_then(|i| f.step(i));
    let mut sites = all[skipped..].iter().copied().peekable();
    let mut rows: Vec<(HistoryEntry, Option<&autopilot::battle_events::BattleEvent>)> = Vec::new();
    for (snapshot_index, t) in f.steps().enumerate().skip(start) {
        // Every row this window owns, in `row_sites` order — the walk that
        // decides WHICH windows are rows, so the list and the board it opens
        // can never number them differently.
        let mine = std::iter::from_fn(|| sites.next_if(|(s, _)| *s == snapshot_index));
        let cur = units_of(&t.snapshot);
        let before: Vec<(bool, autopilot::battle::UnitView)> =
            prev.map(|p| units_of(&p.snapshot)).unwrap_or_default();
        let w = Window { snapshot_index, t, prev, cur: &cur, before: &before };
        let first = rows.len();
        let n = t.events.len();
        for (k, (_, ev)) in mine.enumerate() {
            match ev {
                Some(ev) => {
                    rows.push((command_row(&w, ev, prev_ev, k + 1 == n), Some(ev)));
                    prev_ev = Some(ev);
                }
                None => rows.push((diff_row(&w), None)),
            }
        }
        // A trial done at this step and not at the one before landed in this
        // window — on its last move, the closest the boundary read can say.
        if let Some(p) = prev {
            let newly: Vec<i64> =
                t.trials_done.iter().filter(|id| !p.trials_done.contains(id)).copied().collect();
            if !newly.is_empty() {
                if let Some((r, _)) = rows.get_mut(first..).and_then(<[_]>::last_mut) {
                    r.trials_done = newly;
                }
            }
        }
        prev = Some(t);
    }
    for (i, (r, _)) in rows.iter_mut().enumerate() {
        r.index = skipped + i;
    }
    // `start`'s window may hold rows before `from` (two commands in one
    // window): they were built for their trial patch, and are dropped here.
    rows.drain(..from - skipped);
    rows
}

/// Did anything happen across this window that a row would SHOW — the cheap
/// twin of "the `diff_row` came out empty", without building the row.
///
/// It mirrors `diff_row` exactly, and the two must stay in step: a window is
/// shown when a unit took damage, was healed, had its turn meter moved by
/// something other than its own turn ending, died, gained or lost an effect,
/// or arrived. Loosen one side without the other and rows shift under the
/// board they open.
fn window_moved(f: &Fight, snapshot_index: usize) -> bool {
    let (Some(t), Some(p)) =
        (f.step(snapshot_index), snapshot_index.checked_sub(1).and_then(|i| f.step(i)))
    else {
        return true; // the opening window has no before: always a row
    };
    let before = units_of_ref(&p.snapshot);
    // Whoever was up as the window opened: its own bar emptying IS the turn,
    // not something the window did — `diff_row` drops that delta, so the
    // emptiness test has to drop it too.
    let actor = (p.snapshot.active_hero_id >= 0)
        .then_some((p.snapshot.active_hero_owner_id, p.snapshot.active_hero_id));
    for (_, u) in units_of_ref(&t.snapshot) {
        let Some((_, was)) = before.iter().find(|(_, w)| unit_key(w) == unit_key(u)) else {
            // A unit that ARRIVED is deliberately not a signal here: the row
            // carries `arrived`, but the emptiness test this mirrors has
            // never looked at that field, so a window whose only news is a
            // regrown head is dropped. Matching that is what keeps this
            // refactor behaviour-preserving — see the note on `row_sites`.
            continue;
        };
        let damage = (u.damage_taken - was.damage_taken).max(0.0);
        let heal = (u.hp - was.hp + damage).max(0.0);
        // Owner 0 means the snapshot did not state one, and then the id is
        // all there is to go on — `Window::find_cur`'s rule, matched here.
        let is_actor =
            actor.is_some_and(|(owner, id)| u.id == id && (owner == 0 || u.owner_id == owner));
        let tm = if is_actor { 0.0 } else { u.turn_meter - was.turn_meter };
        if damage > 0.0 || heal > 0.0 || tm != 0.0 {
            return true;
        }
        if unit_dead(u) != unit_dead(was) || unit_devoured(u) != unit_devoured(was) {
            return true;
        }
        let sig = |e: &autopilot::battle::EffectView| (e.type_id, e.producer_id, e.skill_type_id);
        if u.effects.len() != was.effects.len()
            || u.effects.iter().any(|e| !was.effects.iter().any(|o| sig(o) == sig(e)))
        {
            return true;
        }
    }
    false
}

/// The units of a snapshot, BORROWED — `units_of`'s twin for the walks that
/// only look. `units_of` clones every unit because `Window` hands them out;
/// nothing that merely compares two snapshots needs to pay for that.
fn units_of_ref(
    s: &autopilot::battle::BattleSnapshot,
) -> Vec<(bool, &autopilot::battle::UnitView)> {
    s.teams.iter().flat_map(|t| t.units.iter().map(move |u| (t.is_player, u))).collect()
}

/// Whether the hook recorded this fight. Past the loader this is always the
/// recorded flag; the fallback is only for a `Fight` built in a test.
fn hooked_of(f: &Fight) -> bool {
    f.hooked.unwrap_or_else(|| f.steps().any(|t| !t.events.is_empty()))
}

/// WHICH windows are rows, and what each row points at: `(snapshot_index,
/// the engine event it was read off)`, `None` for a diff row. The numbering
/// rule lives HERE and nowhere else — `history_rows` builds its entries on
/// this walk and `board_at` reads one row's site off it, so a row index
/// means the same thing to the list and to the board it opens.
///
/// It stays cheap on purpose: `board_at` is called once per row by the video
/// export, and building every row to read one `snapshot_index` made that
/// export O(n²) in units cloned.
fn row_sites(f: &Fight) -> Vec<(usize, Option<&autopilot::battle_events::BattleEvent>)> {
    // A fight the hook recorded: its commands are the rows, and a window that
    // saw no command (a turn's opening boundary, closed before the champion
    // chose) is a boundary between rows, not a row of its own. Without the
    // hook every window is a row, empty ones included — the dash that says
    // the cast log read nothing.
    let hooked = hooked_of(f);
    let mut sites = Vec::new();
    // The committed turns, then the OPEN window if the fight still has one.
    // It is walked the same way, so a provisional row sits where it will sit
    // once the boundary commits it — the only difference is that it can
    // still change.
    //
    // A row is dropped on what the WINDOW holds, never on where it sits in
    // the fight. Asking "and is it the last step?" made the numbering depend
    // on how far the fight had got: an empty open window was kept as a row
    // (it was last), and the next poll — where it no longer is — dropped it
    // and shifted every row after it down one. The screen appends rows as
    // they arrive and cannot shorten, so a row it already held quietly came
    // to mean a different window: a click opened the neighbour's board, and
    // the card totals ran a move behind for the rest of the fight.
    //
    // The open window is still a row while it is empty — it names whose turn
    // it is right now — and stops being one the moment the hook gives that
    // window a command, which is the same rule every committed window gets.

    for (snapshot_index, t) in f.steps().enumerate() {
        if t.events.is_empty() {
            let empty = t.actions.is_empty() && !window_moved(f, snapshot_index);
            if !(hooked && empty && snapshot_index > 0) {
                sites.push((snapshot_index, None));
            }
        } else {
            sites.extend(t.events.iter().map(|ev| (snapshot_index, Some(ev))));
        }
    }
    sites
}

/// The board ROW `row` of fight `fight` STARTS on — its unit up, about to
/// choose — which is what a turn means everywhere (the page, the video, the
/// agent's `battle.turn`). One past the last row is the end: the board after
/// the last command.
#[tauri::command]
fn recorder_board(
    rec: games::OfGame<RecorderStore>,
    fight: usize,
    row: usize,
) -> Option<autopilot::battle::BattleSnapshot> {
    let store = rec.0.lock().unwrap();
    let f = store.fights.get(fight)?;
    let mut snap = board_at(f, row)?;
    trackers::decorate(&mut snap, trackers::builds_of(f), damage::corpus());
    Some(snap)
}

/// The engine's own board where the command before the row recorded it
/// (`BattleEvent::next`), laid over the poll snapshot nearest to it; else that
/// snapshot, the one its window opened on.
fn board_at(f: &Fight, row: usize) -> Option<autopilot::battle::BattleSnapshot> {
    let sites = row_sites(f);
    if row > sites.len() {
        return None;
    }
    let site = sites.get(row).copied();
    let before = row.checked_sub(1).map(|i| sites[i]);
    // A second command of one window starts inside it.
    let inside = site.zip(before).is_some_and(|((s, _), (p, _))| s == p);
    let engine = before.and_then(|(_, ev)| ev).and_then(|e| e.next.as_ref());
    let opened = match site {
        Some((s, _)) => s.saturating_sub(1),
        None => f.steps().count().checked_sub(1)?,
    };
    let base = match (site, engine) {
        // Which of the window's two snapshots has the board's units: a round
        // that changed inside it replaced the enemies.
        (Some((s, _)), Some(b)) if inside => {
            let known = |i: usize| {
                f.step(i).map_or(0, |t| {
                    units_of_ref(&t.snapshot)
                        .iter()
                        .filter(|(_, u)| b.units.iter().any(|x| (x.owner_id, x.id) == unit_key(u)))
                        .count()
                })
            };
            if known(opened) > known(s) {
                opened
            } else {
                s
            }
        }
        (Some((s, _)), None) if inside => s,
        _ => opened,
    };
    let mut snap = f.step(base)?.snapshot.clone();
    if let Some(b) = engine {
        overlay_board(&mut snap, b);
    }
    // The engine's board has neither counters nor destroyed stats: the poll
    // the window opened on, and what the commands since then recorded.
    // ponytail: a row in the fight's first window has no poll before it and
    // keeps that window's own numbers.
    let window = site.map_or_else(|| f.steps().count(), |(s, _)| s);
    if let Some(anchor) = window.checked_sub(1).and_then(|i| f.step(i)) {
        let since = sites[..row].iter().filter_map(|(_, ev)| *ev);
        let at = site.and_then(|(_, ev)| ev);
        trackers::lay_recorded(&mut snap, &anchor.snapshot, since, at, damage::corpus());
    }
    // No board recorded: the window's snapshot names whoever is up after it.
    if let (true, Some((_, Some(ev))), None) = (inside, site, engine) {
        snap.current_turn = ev.turn;
        snap.active_hero_id = ev.producer_id;
        snap.active_hero_owner_id = ev.producer_owner_id;
    }
    Some(snap)
}

/// THE GAME'S OWN ANSWER for every kit skill of the acting unit on each of
/// `targets` it may be aimed at — enemies, or an ally, a fallen one or the
/// caster for a skill aimed at our side. A shadow processor (autopilot::battle_shadow) casts each
/// candidate and reads the engine's results, so `min == max` is the damage
/// that WILL land. Same shape as `damage_estimates`, so every reader of an
/// estimate takes it unchanged; `exact` and `answer` say what more it knows.
/// Only the ACTING unit can be asked (the shadow stands at the live turn);
/// a skill that hits the whole other side is asked once and answers every
/// target. Every held object is released before returning.
/// `skill_type_ids` narrows the ask to those skills — the screen asks one
/// skill per call so the first answer lands within a second instead of after
/// the whole kit; a skill on cooldown is never asked (the engine refuses the
/// cast, and answers nothing).
#[tauri::command]
async fn shadow_estimates(
    link: games::Link,
    rec: games::OfGame<RecorderStore>,
    attacker: autopilot::battle::UnitView,
    targets: Vec<autopilot::battle::UnitView>,
    skill_type_ids: Option<Vec<i64>>,
) -> Result<Vec<damage::SkillDamage>, String> {
    // An open play-ahead whose moves are the ones that landed holds the live
    // point in its own record: asked there, it stays open to be topped up
    // (BACKLOG B1a) rather than closed on every turn of ours.
    {
        let mine = shadows(&link);
        let mut guard = mine.session.lock().await;
        let point = guard.as_ref().and_then(|s| s.live_point(&rec));
        if let Some(point) = point {
            let r = session_estimates(
                &link,
                &rec,
                &mut guard,
                Some(point),
                &attacker,
                &targets,
                skill_type_ids.clone(),
            )
            .await;
            if r.is_ok() {
                return r;
            }
        }
    }
    let _one = take_shadow(&link).await;
    let res = shadow_estimates_inner(
        &link,
        &rec,
        &attacker,
        &targets,
        skill_type_ids,
        ShadowAt::Live,
        true,
    )
    .await;
    // The live base stays for the next ask (`cast_live`); a failure drops it.
    if res.is_err() {
        autopilot::battle_shadow::drop_all(&link).await;
    } else {
        autopilot::battle_shadow::release(&link).await;
    }
    res
}

/// [`shadow_estimates`] where the open play-ahead `session` stands — its
/// acting unit of ours, a turn the live fight has not reached — so a plan
/// played ahead decides on the numbers the live runner reads. Every aim is
/// cast from the session's own record (`battle_shadow::hold_fork`), and the
/// session is cast back to its point afterwards, as it was.
#[tauri::command]
async fn shadow_session_estimates(
    link: games::Link,
    rec: games::OfGame<RecorderStore>,
    session: u64,
    attacker: autopilot::battle::UnitView,
    targets: Vec<autopilot::battle::UnitView>,
    skill_type_ids: Option<Vec<i64>>,
) -> Result<Vec<damage::SkillDamage>, String> {
    let mine = shadows(&link);
    let mut guard = mine.session.lock().await;
    open_session(&mut guard, session)?;
    session_estimates(&link, &rec, &mut guard, None, &attacker, &targets, skill_type_ids).await
}

/// The estimates on the open session's own record: at its first `point`
/// commands (a point it passed), or where it stands (None). The session is
/// cast back to where it stood afterwards; one that cannot be is closed.
async fn session_estimates(
    link: &GameLink,
    rec: &RecorderStore,
    guard: &mut Option<ShadowSession>,
    point: Option<usize>,
    attacker: &autopilot::battle::UnitView,
    targets: &[autopilot::battle::UnitView],
    skill_type_ids: Option<Vec<i64>>,
) -> Result<Vec<damage::SkillDamage>, String> {
    use autopilot::battle_shadow as sh;
    let Some(open) = guard.as_mut() else {
        return Err(err_msg(app_messages::PLAY_AHEAD_STALE));
    };
    let fork = sh::hold_fork(link).await.map_err(appconfig::link_rejection)?;
    let ask = match point {
        Some(n) => ShadowAt::Fork(sh::Fork { commands: n }),
        None => ShadowAt::Fork(fork),
    };
    let res =
        shadow_estimates_inner(link, rec, attacker, targets, skill_type_ids, ask, point.is_some())
            .await;
    let back = cast_at(link, rec, ShadowAt::Fork(fork)).await;
    sh::drop_fork(link).await;
    // The AI's objects stood on the shadow before; the next move builds them
    // on this one.
    open.ai = sh::Ai::default();
    if let Err(e) = &res {
        log::warn!("shadow session estimates: {e}");
    }
    if let Err(e) = back {
        drop_shadow_session(link, guard.take()).await;
        return Err(e);
    }
    res
}

/// What one move tried on the shadow did (`shadow_moves`): the rows it and
/// the turns after it played, and the board twice — when the first unit of
/// ours was up again, and where the window ended.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct MoveOutcome {
    pick: ShadowPick,
    rows: Vec<HistoryEntry>,
    /// The board once a unit of ours was up again (or the battle ended).
    short: Option<autopilot::board_value::Board>,
    /// The board where the window ended.
    long: Option<autopilot::board_value::Board>,
    /// Our units that deal no more damage there: fallen, eaten or being
    /// eaten (`autopilot::board_value::gone`).
    gone: Vec<i64>,
    /// Why the window ended: `end` (the battle is over), `moves` (the move
    /// cap), `turns` (the actor's own turns asked for were played), `budget`
    /// (this move's share of the time ran out), `beaten` (an earlier move
    /// won in as many moves, so this one can win no sooner), `refused`
    /// (the engine took no such move).
    stop: &'static str,
    /// Who won, when the window played the battle to its end.
    won: Option<bool>,
    /// With replies asked:
    /// the same move against each other answer the enemy up first could
    /// give, the game's AI after it; `pick` is then the enemy's. This
    /// outcome itself is the AI's own answer.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    replies: Vec<MoveOutcome>,
}

impl MoveOutcome {
    /// A pick the engine took no such move for.
    fn refused(pick: &ShadowPick) -> Self {
        MoveOutcome {
            pick: pick.clone(),
            rows: Vec::new(),
            short: None,
            long: None,
            gone: Vec::new(),
            stop: "refused",
            won: None,
            replies: Vec::new(),
        }
    }
}

/// Tries each of `picks` for the unit of ours that is up where the open
/// play-ahead `session` stands: the move, then the game's AI for everyone
/// to the battle's end — or `max_moves` moves, or its share of `budget_ms`
/// (the time left, split evenly over the moves still to try), or, aiming for
/// a win, as many moves as an earlier move won in. Every move is
/// played at least until a unit of ours is up. Every move starts from the
/// same point (`battle_shadow::hold_fork`), and the session is cast back to
/// it afterwards. With `replies`, each move is also played against up to
/// that many other answers of the first enemy up (`MoveOutcome::replies`),
/// all sharing the move's share of the time.
#[tauri::command]
async fn shadow_moves(
    link: games::Link,
    rec: games::OfGame<RecorderStore>,
    session: u64,
    picks: Vec<ShadowPick>,
    max_moves: usize,
    budget_ms: u64,
    own_turns: Option<usize>,
    replies: Option<usize>,
) -> Result<Vec<MoveOutcome>, String> {
    let mine = shadows(&link);
    let mut guard = mine.session.lock().await;
    let open = open_session(&mut guard, session)?;
    let r = open.moves(&link, &rec, &picks, max_moves, budget_ms, own_turns, replies).await;
    // Overtaken: the ask that took over closes the session itself, and
    // keeps the live base doing it.
    let overtaken = mine.gen.load(std::sync::atomic::Ordering::SeqCst) != session;
    if let Err(e) = &r {
        if !overtaken {
            log::warn!("shadow moves: {e}");
            drop_shadow_session(&link, guard.take()).await;
        }
    }
    r
}

/// Shadow events as move-list rows against the live fight's current board
/// — names, kits and sides from there, every number from the shadow. With
/// `chain`, each row follows from the one before (a roll-out); without, each
/// stands alone (one candidate each).
/// `extra` are units the live board does not carry — the next wave's, a
/// summon's — read off the shadow itself once they appeared.
fn shadow_rows(
    rec: &RecorderStore,
    events: &[autopilot::battle_events::BattleEvent],
    chain: bool,
    extra: &[(bool, autopilot::battle::UnitView)],
) -> Vec<HistoryEntry> {
    shadow_rows_from(rec, events, 0, chain, extra)
}

/// [`shadow_rows`] for the events from `from` on, indexed as the whole list
/// would index them. A chained row follows from the ONE event before it and
/// from nothing earlier, so a stepped session that hands over only its new
/// rows builds only those: building all of them on every advance made a
/// play-ahead slower the further it had played (a thousand-move fight
/// built half a million rows to hand over a thousand).
fn shadow_rows_from(
    rec: &RecorderStore,
    events: &[autopilot::battle_events::BattleEvent],
    from: usize,
    chain: bool,
    extra: &[(bool, autopilot::battle::UnitView)],
) -> Vec<HistoryEntry> {
    let d = rec.0.lock().unwrap();
    let Some(t) = d.fights.last().and_then(|f| f.turns.last()) else { return Vec::new() };
    let mut cur = units_of(&t.snapshot);
    cur.extend(extra.iter().cloned());
    let w = Window {
        snapshot_index: d.fights.last().map_or(0, |f| f.turns.len() - 1),
        t,
        prev: None,
        cur: &cur,
        before: &[],
    };
    let from = from.min(events.len());
    let mut prev: Option<&autopilot::battle_events::BattleEvent> =
        if chain { from.checked_sub(1).map(|i| &events[i]) } else { None };
    let mut rows = Vec::with_capacity(events.len() - from);
    for (i, ev) in events.iter().enumerate().skip(from) {
        let mut row = command_row(&w, ev, prev, i + 1 == events.len());
        row.index = i;
        rows.push(row);
        if chain {
            prev = Some(ev);
        }
    }
    rows
}

/// Where the shadow is cast for each aim of an estimate: the live record's
/// turn, or the point a play-ahead session stands at (its fork).
#[derive(Clone, Copy)]
enum ShadowAt {
    Live,
    Fork(autopilot::battle_shadow::Fork),
}

async fn cast_at(link: &GameLink, rec: &RecorderStore, at: ShadowAt) -> Result<(), String> {
    use autopilot::battle_shadow as sh;
    let r = match at {
        ShadowAt::Live => cast_live(link, rec, &|| true).await,
        ShadowAt::Fork(f) => sh::cast_from_fork(link, f, &|| true).await,
    };
    r.map(|_| ()).map_err(appconfig::link_rejection)
}

/// The shadow at the live fight's point: from the live base when one stands
/// for the recorder's fight (only what was recorded since is replayed),
/// else cast from the whole record, which then becomes the live base.
async fn cast_live(
    link: &GameLink,
    rec: &RecorderStore,
    keep: &(dyn Fn() -> bool + Sync),
) -> gamelink::LinkResult<autopilot::battle_shadow::Shadow> {
    use autopilot::battle_shadow as sh;
    let fight = rec.0.lock().unwrap().fights.last().map(|f| f.started_ms);
    if let Some(f) = fight {
        if let Some(shadow) = sh::cast_from_live_base(link, f, keep).await? {
            return Ok(shadow);
        }
    }
    let shadow = sh::cast_while(link, None, keep).await?;
    if let Some(f) = fight {
        if let Err(e) = sh::keep_live_base(link, f, &shadow).await {
            log::warn!("shadow: the live point was not kept ({e})");
        }
    }
    Ok(shadow)
}

/// Where a skill may be AIMED, from the corpus (its cast target, else its
/// effects): a cast at any other unit is a command the engine throws on,
/// which ends the fight. The same rule as the screen's and the plan
/// runner's (`legalTarget`, src/tryMove.ts): a skill that refuses its
/// caster refuses her on every side.
#[derive(Clone, Copy)]
struct AimRule {
    side: combat::vocab::TargetSide,
    excludes_self: bool,
}

impl AimRule {
    fn of(skill_id: i64) -> Self {
        let vocab = &gamelink::surface::surface().battle.formula;
        damage::corpus()
            .by_id
            .get(&skill_id)
            .map_or(AimRule { side: combat::vocab::TargetSide::Enemy, excludes_self: false }, |d| {
                AimRule { side: vocab.target_side(d), excludes_self: vocab.excludes_producer(d) }
            })
    }

    fn legal(
        &self,
        actor: &autopilot::battle_shadow::ShadowUnit,
        u: &autopilot::battle_shadow::ShadowUnit,
    ) -> bool {
        use combat::vocab::TargetSide as S;
        let same = u.id == actor.id && u.owner_id == actor.owner_id;
        let ours = u.is_player == actor.is_player;
        !(self.excludes_self && same)
            && match self.side {
                S::Enemy => !ours && !u.dead,
                S::Ally => ours && !u.dead,
                S::DeadAlly => ours && u.dead,
                S::AnyAlly => ours,
                S::Selfcast => same,
            }
    }
}

/// `cast` false: the shadow already stands where `at` says (a session's own
/// shadow), so the first aim is played on it as it is.
async fn shadow_estimates_inner(
    link: &GameLink,
    rec: &RecorderStore,
    attacker: &autopilot::battle::UnitView,
    targets: &[autopilot::battle::UnitView],
    skill_type_ids: Option<Vec<i64>>,
    at: ShadowAt,
    cast: bool,
) -> Result<Vec<damage::SkillDamage>, String> {
    use autopilot::battle_shadow as sh;
    let err = appconfig::link_rejection;
    if cast {
        cast_at(link, rec, at).await?;
    }
    let mut board = sh::board(link).await.map_err(err)?;
    let actor = board.active().cloned().ok_or_else(|| err_msg(app_messages::PLAY_AHEAD_NO_TURN))?;
    if actor.id != attacker.id || actor.owner_id != attacker.owner_id {
        return Err(err_msg(app_messages::PLAY_AHEAD_NOT_ACTING));
    }
    let ready =
        |id: i64| attacker.skills.iter().find(|s| s.type_id == id).is_none_or(|s| s.cooldown == 0);
    let kit: Vec<i64> = skill_type_ids
        .unwrap_or_else(|| kit_ids(attacker))
        .into_iter()
        .filter(|id| ready(*id))
        .collect();
    // Each column is answered with what the cast does to it, an ally attack
    // it brings included.
    let mut out = Vec::new();
    let mut fresh = true;
    for skill_id in kit {
        let mut per_target: Vec<Option<combat::SkillEstimate>> = vec![None; targets.len()];
        // Which cast answered each target (an index into `events`).
        let mut cast_of: Vec<Option<usize>> = vec![None; targets.len()];
        let mut events: Vec<autopilot::battle_events::BattleEvent> = Vec::new();
        let rule = AimRule::of(skill_id);
        let side = rule.side;
        let legal = |u: &autopilot::battle_shadow::ShadowUnit| rule.legal(&actor, u);
        // The casts to make: one per target the skill may be aimed at (until
        // a cast reaches the rest). An ally skill asked for enemy columns
        // only is cast ONCE on the first legal unit, answering what it does
        // to each of them (an ally attack it brings).
        let mut aims: Vec<(Option<usize>, autopilot::battle_shadow::ShadowUnit)> = targets
            .iter()
            .enumerate()
            .filter_map(|(ti, t)| {
                board.unit_of(t.owner_id, t.id).filter(|u| legal(u)).cloned().map(|u| (Some(ti), u))
            })
            .collect();
        if aims.is_empty() && side != combat::vocab::TargetSide::Enemy {
            aims.extend(board.units.iter().find(|u| legal(u)).map(|u| (None, u.clone())));
        }
        for (ti, tu) in aims {
            if ti.is_some_and(|ti| per_target[ti].is_some()) {
                continue;
            }
            if !fresh {
                cast_at(link, rec, at).await?;
                board = sh::board(link).await.map_err(err)?;
            }
            fresh = false;
            let Ok(Some(sh::Step { event: Some(ev), board: after, .. })) =
                sh::apply_input(link, &actor, &tu, skill_id, None, None).await
            else {
                break;
            };
            // Every enemy the cast reached answers from this one cast — a
            // skill that hits the whole side is not asked five times. A cast
            // aimed at our own side answers every enemy column at once.
            let reached = |t2: &autopilot::battle::UnitView| {
                ti.is_none()
                    || ev.hits.iter().any(|h| {
                        !h.tick
                            && h.target_id == t2.id
                            && (h.target_owner_id == 0 || h.target_owner_id == t2.owner_id)
                    })
            };
            for (tj, t2) in targets.iter().enumerate() {
                if ti != Some(tj) && !reached(t2) {
                    continue;
                }
                let mut est = exact_estimate(&ev, &after, &actor, t2, skill_id);
                if let Some(a) = est.answer.as_mut() {
                    a.aimed = ti == Some(tj);
                }
                per_target[tj] = Some(est);
                cast_of[tj] = Some(events.len());
            }
            events.push(ev);
        }
        if per_target.iter().all(Option::is_none) {
            continue;
        }
        let name =
            attacker.skills.iter().find(|s| s.type_id == skill_id).and_then(|s| s.name.clone());
        let rows = shadow_rows(rec, &events, false, &[]);
        out.push(damage::SkillDamage {
            skill_type_id: skill_id,
            skill_name: name,
            book_multiplier: 1.0,
            per_target: per_target
                .into_iter()
                .zip(targets)
                .map(|(e, t)| e.unwrap_or_else(|| exact_untouched(t, skill_id)))
                .collect(),
            rows: Some(cast_of.iter().map(|c| c.and_then(|i| rows.get(i).cloned())).collect()),
        });
    }
    Ok(out)
}

/// A target the cast did not reach: exact, and zero.
fn exact_untouched(target: &autopilot::battle::UnitView, skill_id: i64) -> combat::SkillEstimate {
    combat::SkillEstimate {
        skill_id,
        min: 0.0,
        max: 0.0,
        partial: false,
        effects: Vec::new(),
        book_multiplier: 1.0,
        affinity: None,
        def_shred: 0.0,
        dmg_amp: 1.0,
        unmodeled: Vec::new(),
        exact: true,
        answer: Some(combat::ExactAnswer { hp_left: target.hp, ..Default::default() }),
    }
}

/// One target's exact estimate off the engine's results for the cast.
fn exact_estimate(
    ev: &autopilot::battle_events::BattleEvent,
    after: &autopilot::battle_shadow::ShadowBoard,
    actor: &autopilot::battle_shadow::ShadowUnit,
    target: &autopilot::battle::UnitView,
    skill_id: i64,
) -> combat::SkillEstimate {
    // THE NET CHANGE on this unit from the whole cast — every producer's hits
    // (an ally attack's helpers included) less any healing the cast did on
    // it, matched by side AND id (ids repeat across the two teams).
    let mine = |owner: i64, id: i64| id == target.id && (owner == 0 || owner == target.owner_id);
    let hit_sum: f64 = ev
        .hits
        .iter()
        .filter(|h| mine(h.target_owner_id, h.target_id) && !h.tick)
        .map(|h| h.damage)
        .sum();
    let heal_sum: f64 = ev
        .heals
        .iter()
        .filter(|h| mine(h.target_owner_id, h.target_id) && !h.tick)
        .map(|h| h.amount)
        .sum();
    let dmg = (hit_sum - heal_sum).max(0.0);
    let lethal = ev.hits.iter().any(|h| mine(h.target_owner_id, h.target_id) && h.lethal)
        || ev.deaths.iter().any(|&(o, i)| mine(o, i))
        || after.unit_of(target.owner_id, target.id).is_some_and(|u| u.dead);
    let hp_left = (target.hp - dmg).max(0.0);
    combat::SkillEstimate {
        skill_id,
        min: dmg,
        max: dmg,
        partial: false,
        effects: Vec::new(),
        book_multiplier: 1.0,
        affinity: None,
        def_shred: 0.0,
        dmg_amp: 1.0,
        unmodeled: Vec::new(),
        exact: true,
        answer: Some(combat::ExactAnswer {
            lethal,
            hp_left: if lethal { 0.0 } else { hp_left },
            // THIS unit's effects only: a cast places its buffs on our side
            // and its debuffs on theirs, and an enemy's column must not list
            // what landed on an ally as if it were on the enemy.
            effects: ev
                .effects
                .iter()
                .filter(|e| !e.removed && mine(e.target_owner_id, e.target_id))
                .map(|e| combat::ExactEffect {
                    effect_type_id: e.effect_type_id,
                    name: autopilot::battle::effect_meta_lookup(e.effect_type_id).map(|m| m.label),
                    target_id: e.target_id,
                    applied: e.applied,
                    fail: e.fail,
                })
                .collect(),
            turn_meter: ev
                .stamina
                .iter()
                .filter(|s| s.target_id == actor.id)
                .map(|s| s.value)
                .sum(),
            extra_turn: after.active_id == actor.id && !after.over(),
            healed: ev.heals.iter().filter(|h| !h.tick).map(|h| h.amount).sum(),
            aimed: false, // the caller knows where it aimed
            total_damage: ev.hits.iter().filter(|h| !h.tick).map(|h| h.damage).sum(),
            helpers: {
                let mut ids: Vec<i64> = ev
                    .hits
                    .iter()
                    .filter(|h| !h.tick && h.producer_id != actor.id && h.producer_id != 0)
                    .map(|h| h.producer_id)
                    .chain(
                        ev.casts
                            .iter()
                            .filter(|c| c.producer_id != actor.id && c.producer_id != 0)
                            .map(|c| c.producer_id),
                    )
                    .collect();
                ids.sort_unstable();
                ids.dedup();
                ids
            },
        }),
    }
}

/// A move of OURS to play first instead of what Auto would: the acting
/// unit's skill on a target named by side and id.
#[derive(Clone, serde::Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct ShadowPick {
    skill_type_id: i64,
    target_id: i64,
    #[serde(default)]
    target_owner_id: i64,
}

/// The shadow asks of ONE game ([`GameLink::memory`]).
#[derive(Default)]
struct Shadows {
    /// Which ask of the shadow is the newest. One that is not stops at its
    /// next command: the screen asks again every time the record grows, and a
    /// fight playing itself grows it faster than a play-ahead takes, so
    /// without this the asks queue up behind answers nobody will show.
    gen: std::sync::atomic::AtomicU64,
    /// Raised by `shadow_stop`: the play-ahead in flight stops at its next
    /// command and answers with what it has. Cleared as every session opens,
    /// so a stop pressed with none running is nothing.
    halt: std::sync::atomic::AtomicBool,
    session: tokio::sync::Mutex<Option<ShadowSession>>,
    /// The live fight's setup kept in the bridge by [`shadow_keep_setup`],
    /// for copies of it opened after the fight is closed.
    kept_setup: Mutex<Option<autopilot::battle_shadow::Kept>>,
}

fn shadows(link: &GameLink) -> std::sync::Arc<Shadows> {
    link.memory::<Shadows>()
}

/// Stops the play-ahead in flight; the moves played so far still answer.
#[tauri::command]
fn shadow_stop(link: games::Link) {
    shadows(&link).halt.store(true, std::sync::atomic::Ordering::SeqCst);
}

/// The state a roll-out starts from once the shadow is cast: the board, the
/// trials as the shadow holds them, and the units the live board carries
/// (so the ones that ARRIVE — the next wave's, a summon's — can be told).
async fn rollout_begin(
    link: &GameLink,
    rec: &RecorderStore,
) -> Result<
    (Rollout, Option<autopilot::battle::TrialsAt>, std::collections::BTreeSet<UnitKey>),
    String,
> {
    use autopilot::battle_shadow as sh;
    let trials_at = sh::find_trials(link).await;
    let mut run = Rollout {
        last: sh::board(link).await.map_err(appconfig::link_rejection)?,
        events: Vec::new(),
        marks: Vec::new(),
        walked: Vec::new(),
        turns: Vec::new(),
        trials_now: match &trials_at {
            Some(at) => sh::read_trial_entries(link, at).await,
            None => Vec::new(),
        },
        trials_done: Vec::new(),
        stash: None,
    };
    run.trials_done = done_ids(&run.trials_now);
    let known: std::collections::BTreeSet<UnitKey> = {
        let d = rec.0.lock().unwrap();
        let units = d
            .fights
            .last()
            .and_then(|f| f.turns.last())
            .map(|t| units_of(&t.snapshot))
            .unwrap_or_default();
        units.iter().map(|(_, u)| unit_key(u)).collect()
    };
    Ok((run, trials_at, known))
}

/// How the first enemy up after a move tried answers it (`ShadowSession::line`).
#[derive(Clone, Copy)]
enum Answer<'a> {
    /// The game's AI decides; with `find`, up to that many of his other
    /// answers are found for later lines.
    Ai { find: Option<usize> },
    /// This answer, the game's AI after it.
    Reply(&'a ShadowPick),
}

/// The answers `up` could give on `board` other than the one the AI gave
/// (`said`). First the AI's own skill on each other unit it may be aimed
/// at.
/// Then up to `cap` more skills — the kit's last first, where the big ones
/// sit — each on every unit it may be aimed at, the AI's target first. A
/// skill that does the same whatever it is aimed at (an area hit, a team
/// buff: not `is_aimed`) is tried once. `every_target` false: each skill on
/// its first target only, for a caller with little time (`shadow_replies`).
fn replies_for(
    up: &autopilot::battle_shadow::ShadowUnit,
    snap: &autopilot::battle::BattleSnapshot,
    board: &autopilot::battle_shadow::ShadowBoard,
    said: Option<&autopilot::battle_events::BattleEvent>,
    cap: usize,
    every_target: bool,
) -> Vec<ShadowPick> {
    let units = units_of_ref(snap);
    let seen = |s: &autopilot::battle_shadow::ShadowUnit| {
        units.iter().map(|(_, u)| *u).find(|u| u.id == s.id && u.owner_id == s.owner_id)
    };
    let Some(unit) = seen(up) else { return Vec::new() };
    let vocab = &gamelink::surface::surface().battle.formula;
    let pick = |id: i64, t: &autopilot::battle_shadow::ShadowUnit| ShadowPick {
        skill_type_id: id,
        target_id: t.id,
        target_owner_id: t.owner_id,
    };
    let is_said = |t: &autopilot::battle_shadow::ShadowUnit| {
        said.is_some_and(|e| t.id == e.target_id && t.owner_id == e.target_owner_id)
    };
    // Every unit `id` may be aimed at, the AI's target first; one where the
    // skill ignores its target.
    let has = |u: &autopilot::battle_shadow::ShadowUnit, family: &str| {
        seen(u).is_some_and(|v| v.effects.iter().any(|e| e.kind.as_deref() == Some(family)))
    };
    let guard = &gamelink::surface::surface().battle.hero_state;
    let targets = |id: i64| {
        let rule = AimRule::of(id);
        let mut legal: Vec<_> = board.units.iter().filter(|u| rule.legal(up, u)).collect();
        // Taunt, then Veil (SSOT `battle.heroState._targetGuardComment`; the
        // screen's `aimable`, src/stats.ts): the engine would play the rest.
        if matches!(rule.side, combat::vocab::TargetSide::Enemy) {
            let sees = damage::corpus().by_id.get(&id).is_some_and(|d| vocab.sees_veil(d));
            if legal.iter().any(|u| has(u, &guard.taunt_family)) {
                legal.retain(|u| has(u, &guard.taunt_family));
            } else if !sees && legal.iter().any(|u| !has(u, &guard.veil_family)) {
                legal.retain(|u| !has(u, &guard.veil_family));
            }
        }
        legal.sort_by_key(|u| !is_said(u));
        let aimed = damage::corpus().by_id.get(&id).is_none_or(|d| vocab.is_aimed(d));
        legal.truncate(if aimed && every_target { legal.len() } else { 1 });
        legal
    };
    let mut out = Vec::new();
    if let Some(e) = said {
        for t in targets(e.skill_type_id).into_iter().filter(|t| !is_said(t)) {
            out.push(pick(e.skill_type_id, t));
        }
    }
    let mut skills = 0;
    for id in kit_ids(unit).into_iter().rev() {
        if skills >= cap {
            break;
        }
        if said.is_some_and(|e| e.skill_type_id == id) {
            continue;
        }
        let Some(s) = unit.skills.iter().find(|s| s.type_id == id) else { continue };
        if s.cooldown > 0 || s.disabled {
            continue;
        }
        if damage::corpus().by_id.get(&id).is_some_and(|d| !d.active) {
            continue;
        }
        let ts = targets(id);
        if !ts.is_empty() {
            skills += 1;
        }
        out.extend(ts.into_iter().map(|t| pick(id, t)));
    }
    out
}

/// A unit's skills in kit order: the engine's kit where it was read, else
/// every skill the board lists.
fn kit_ids(u: &autopilot::battle::UnitView) -> Vec<i64> {
    if u.kit_skill_ids.is_empty() {
        u.skills.iter().map(|s| s.type_id).collect()
    } else {
        u.kit_skill_ids.clone()
    }
}

/// The move the game itself makes for whoever is up — its AI for the enemy,
/// its Auto for ours — with the engine's default command standing in where
/// the AI names none (a guess, and not the crowd-control case: see
/// `battle_shadow::step_ai`). None when the unit cannot move at all: the
/// roll-out breaks off there.
async fn step_by_ai(
    link: &GameLink,
    pipe: &mut autopilot::battle_shadow::Pipe,
    up: &autopilot::battle_shadow::ShadowUnit,
    ai: &mut autopilot::battle_shadow::Ai,
    trials_at: Option<&autopilot::battle::TrialsAt>,
) -> Option<autopilot::battle_shadow::Moved> {
    match autopilot::battle_shadow::step_ai_piped(link, pipe, up, ai, trials_at).await {
        Ok(m) => m.took.then_some(m),
        Err(e) => {
            log::debug!("shadow roll-out: unit {} cannot move: {e}", up.id);
            None
        }
    }
}

/// Units the live board does not carry — the next wave's, a summon's — are
/// read off the shadow once they appear, so their rows carry a face, a name
/// and a kit rather than nothing.
async fn note_arrivals(
    link: &GameLink,
    run: &Rollout,
    known: &mut std::collections::BTreeSet<UnitKey>,
    extra: &mut Vec<(bool, autopilot::battle::UnitView)>,
) {
    use autopilot::battle_shadow as sh;
    if run.last.units.iter().any(|u| !known.contains(&(u.owner_id, u.id))) {
        if let Ok(snap) = sh::snapshot(link).await {
            for (p, u) in units_of(&snap) {
                if known.insert(unit_key(&u)) {
                    extra.push((p, u));
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------
// THE STEPPED SHADOW: a shadow kept OPEN across commands, so the frontend
// can play it BY THE PLAN. The plan's evaluator lives in TypeScript and the
// shadow in here, so the split is: on a unit of OURS the shadow hands the
// board over (a full snapshot) and takes the plan's pick back; on the
// enemy's the game's own AI plays, without a hop to the frontend per move.
// A session holds the shadow LOCK for as long as it is open — a roll-out or
// an estimate asked meanwhile closes it first (`take_shadow`).
// There is ONE session, and more than one caller (the Battle page, the
// Battle plan tab's panel, a play-ahead battle's guard, an agent tool): a
// stand names the session it is of, and advance / close take that name
// back, so a caller whose session was overtaken is told so — it can never
// play a move into, or close, the session that overtook it.
// It is also what lets a play-ahead be TOPPED UP rather than rebuilt: a
// shadow is deterministic and in the live game's state, so while every
// landed move is the one it said, one more move per turn is all it needs.
// ---------------------------------------------------------------------------

struct ShadowSession {
    _lock: tokio::sync::OwnedMutexGuard<()>,
    gen: u64,
    run: Rollout,
    ai: autopilot::battle_shadow::Ai,
    trials_at: Option<autopilot::battle::TrialsAt>,
    known: std::collections::BTreeSet<UnitKey>,
    extra: Vec<(bool, autopilot::battle::UnitView)>,
    game_max: i64,
    replayed: usize,
    /// Every unit's skill list (type ids, in list order) off the board last
    /// handed over — so the plan's pick names its skill's place without a
    /// request to find it. Only ever of the board the pick was decided on.
    skill_places: std::collections::HashMap<UnitKey, Vec<i64>>,
    /// Points to come back to ([`shadow_mark`]), the latest last.
    marks: Vec<Mark>,
    /// Each unit's damage taken as the session opened — what
    /// [`damage_so_far`] adds the hits since to.
    taken0: std::collections::HashMap<UnitKey, f64>,
    /// The `verify:` line of [`ShadowSession::damage_on`] was logged.
    told: bool,
    /// Ops for the front of the next advance's first request: a restore
    /// [`shadow_try`] made, riding with the move it is for.
    before: Vec<(gamelink::BatchOp, Option<&'static str>)>,
    /// Where each try led, by the mark it was tried from and its pick
    /// ([`shadow_try_many`]): what a later call that plays that move FIRST
    /// casts the next turn's moves on, without a read to learn the board.
    after: std::collections::HashMap<(usize, PickKey), AfterTry>,
    /// The lean board the last try read, as the bridge answered it, for
    /// [`Self::learn_after`]; `None` after a clock board or the slow way.
    raw_last: Option<autopilot::battle::BattleSnapshot>,
}

/// EVERY UNIT'S DAMAGE TAKEN on a board the shadow hands over (the
/// recorder lifts its boards to its whole fight's hits the same way,
/// [`lift_damage`]): what it had
/// taken as the session opened (`taken0`) plus every hit the session's
/// moves landed on it — or the engine's own reading, where that is more.
/// The shadow's `DamageTaken` read 0 on the board a Hydra play-ahead ENDED
/// on while its own hits summed far past the goal (log), so a battle goal
/// on "team · damage dealt" — the other side's taken, summed — judged every
/// predicted ending a miss and the guard gave every try up. The hits are
/// what the Record's Damage column already counts (`damageAhead`), so the
/// two now read one number. Answers the board's damage taken, all units
/// summed, as the engine read it and as handed over.
fn damage_so_far<'a>(
    snap: &mut autopilot::battle::BattleSnapshot,
    taken0: &std::collections::HashMap<UnitKey, f64>,
    hits: impl Iterator<Item = &'a autopilot::battle_events::Hit>,
) -> (f64, f64) {
    let mut taken = taken0.clone();
    add_hits(&mut taken, hits);
    lift_damage(snap, &taken)
}

/// Each hit's damage onto its target's running sum of damage taken.
fn add_hits<'a>(
    taken: &mut std::collections::HashMap<UnitKey, f64>,
    hits: impl Iterator<Item = &'a autopilot::battle_events::Hit>,
) {
    for h in hits {
        *taken.entry((h.target_owner_id, h.target_id)).or_default() += h.damage;
    }
}

/// Lifts every unit's damage taken to `taken`'s sum where the engine read
/// less — the board's sums as read and as lifted ([`damage_so_far`]).
fn lift_damage(
    snap: &mut autopilot::battle::BattleSnapshot,
    taken: &std::collections::HashMap<UnitKey, f64>,
) -> (f64, f64) {
    let (mut engine, mut counted) = (0.0, 0.0);
    for u in snap.teams.iter_mut().flat_map(|t| t.units.iter_mut()) {
        if let Some(n) = taken.get(&unit_key(u)) {
            engine += u.damage_taken;
            u.damage_taken = u.damage_taken.max(*n);
            counted += u.damage_taken;
        }
    }
    (engine, counted)
}

/// A point of a session to come back to: the shadow's record that long, and
/// what the session knew there. A later point's record begins with this
/// one's, so the shadow is built here again from whatever record it holds.
struct Mark {
    /// The point kept on the game's heap (`battle_shadow::keep_point_as`):
    /// back in one hop, with no replay — and with no live fight needed,
    /// so a copy of a kept setup can be marked too. Empty once released
    /// ([`shadow_unmark`]): the mark keeps its place, so the later ones keep
    /// their numbers.
    tag: String,
    run: Rollout,
    known: std::collections::BTreeSet<UnitKey>,
    extra: Vec<(bool, autopilot::battle::UnitView)>,
    /// Each unit's kit order where the mark was set: a bare restore reads
    /// no board to take it from.
    skill_places: std::collections::HashMap<UnitKey, Vec<i64>>,
}

/// Drops the open session, if any: its objects go, THEN the lock is
/// released — a shadow cast under a lock freed first could have its objects
/// dropped from under it.
async fn close_shadow_session(link: &GameLink) {
    let taken = shadows(link).session.lock().await.take();
    release_shadow_session(link, taken).await;
}

/// Closes a session that ended well. While a live base is held
/// (`battle_shadow::live_base_held`) the engine stays for the next open,
/// which restores the base in it — only the session's own marks go; any
/// other ask casts afresh and drops it. A session that FAILED goes through
/// [`drop_shadow_session`] instead: nothing of it is trusted again.
async fn release_shadow_session(link: &GameLink, session: Option<ShadowSession>) {
    if let Some(s) = session {
        s.drop_marks(link).await;
        autopilot::battle_shadow::release(link).await;
    }
}

/// How long [`take_shadow`] waits on the lock before it looks for a session
/// to close again.
const SHADOW_LOCK_RETRY: std::time::Duration = std::time::Duration::from_millis(250);

/// THE SHADOW, for a new ask: the open stepped session closed, then the
/// lock. One door for every asker (an estimate, a roll-out, a new session),
/// because the two steps are not one: a session opened BETWEEN the close and
/// the lock holds the lock for as long as it stays open — a paused one for
/// good — and an asker that closed once and then simply waited sat behind it.
/// So the wait is bounded and the close is tried again; a one-shot ask that
/// holds the lock has no session, and is waited out as before.
async fn take_shadow(link: &GameLink) -> tokio::sync::OwnedMutexGuard<()> {
    loop {
        close_shadow_session(link).await;
        let lock = autopilot::battle_shadow::lock(link).lock_owned();
        if let Ok(guard) = tokio::time::timeout(SHADOW_LOCK_RETRY, lock).await {
            return guard;
        }
    }
}

/// The open session `session` names; a caller that was overtaken (another
/// session opened since, or none is open) is told its answer is stale.
fn open_session(
    guard: &mut Option<ShadowSession>,
    session: u64,
) -> Result<&mut ShadowSession, String> {
    guard
        .as_mut()
        .filter(|s| s.gen == session)
        .ok_or_else(|| err_msg(app_messages::PLAY_AHEAD_STALE))
}

async fn drop_shadow_session(link: &GameLink, session: Option<ShadowSession>) {
    if let Some(s) = session {
        s.drop_marks(link).await;
        autopilot::battle_shadow::drop_all(link).await;
    }
}

/// Where the shadow stands after a command: the board's headline, plus the
/// full snapshot when it is OUR move — the plan decides on it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ShadowStand {
    /// The session this stand is of — what `shadow_advance` and
    /// `shadow_close` take back.
    session: u64,
    /// New rows this command played (indexes count from the session's start).
    rows: Vec<HistoryEntry>,
    /// Why it stopped: `ours` = a unit of ours is up and the plan's word is
    /// wanted; `open` = just opened, the enemy up, nothing played; the rest
    /// as `ShadowRollout.stop`.
    stop: &'static str,
    turn: i64,
    finished: bool,
    won: Option<bool>,
    replayed: usize,
    max_turns: i64,
    /// The whole board, when `stop` is `ours` (the plan decides on it) or
    /// the fight ended (the battle goal is judged on it); absent otherwise.
    snapshot: Option<autopilot::battle::BattleSnapshot>,
    /// That board as the board model reads it (`shadow_board`'s answer, off
    /// the snapshot already read — no second read); absent with no snapshot.
    board: Option<autopilot::board_value::Board>,
    trials: Vec<autopilot::battle::TrialView>,
    /// What this stand took the backend, the game's side included — so the
    /// frontend can tell it from the board's way over (`playAhead`'s log).
    ms: u64,
    /// Where `ms` went, for an advance (zero for any other stand): the
    /// damage search's log takes a cast apart by it.
    parts: AdvanceParts,
}

/// Where one advance's time went, in ms of wall clock: our cast (the plan's
/// pick, or the game's Auto for it), the enemy's moves, the arrivals read
/// after each move, the board read at the stop (or the last flush), and
/// building the rows — plus how many moves it played.
#[derive(Serialize, Default, Clone, Copy)]
#[serde(rename_all = "camelCase")]
struct AdvanceParts {
    ours: f64,
    /// Of `ours`, by part (`shadow_try_many` only, the bridge's own time per
    /// part): the put-back's copies, the cast, reading its results and its
    /// payloads; then parsing here, and the rest of the request's wall time
    /// (the wait for the game's frame, the trip, the JSON). `enemy` and
    /// `board` below are the same request's.
    restore: f64,
    cast: f64,
    results: f64,
    payload: f64,
    parse: f64,
    wait: f64,
    /// The reply's bytes, this try's share (`shadow_try_many` only).
    bytes: f64,
    /// Of `restore`, the copy of the state, the statistics, the record.
    copy_state: f64,
    copy_stats: f64,
    copy_record: f64,
    /// This try's reply by part, in bytes (`TryCost::bytes_*`).
    bytes_results: f64,
    bytes_payload: f64,
    bytes_enemy: f64,
    bytes_board: f64,
    enemy: f64,
    arrivals: f64,
    board: f64,
    rows: f64,
    moves: usize,
}

impl Mark {
    /// Released by [`shadow_unmark`]: nothing kept under it any more.
    fn dropped(&self) -> bool {
        self.tag.is_empty()
    }
}

impl ShadowSession {
    /// Releases the points this session marked (`shadow_mark`).
    async fn drop_marks(&self, link: &GameLink) {
        for m in self.marks.iter().filter(|m| !m.dropped()) {
            autopilot::battle_shadow::drop_point_as(link, &m.tag).await;
        }
    }

    /// How many commands of this session's record make the live fight's
    /// point now: every live move since it opened is one it played. None
    /// when a move differed, or the live fight is past what it played.
    fn live_point(&self, rec: &RecorderStore) -> Option<usize> {
        let d = rec.0.lock().unwrap();
        let live: Vec<_> = d.fights.last()?.steps().flat_map(|t| &t.events).collect();
        let since = live.get(self.replayed..)?;
        let key = |e: &autopilot::battle_events::BattleEvent| {
            (
                e.kind,
                e.producer_owner_id,
                e.producer_id,
                e.skill_type_id,
                e.target_owner_id,
                e.target_id,
            )
        };
        let as_said = since.len() <= self.run.events.len()
            && since.iter().zip(&self.run.events).all(|(l, s)| key(l) == key(s));
        as_said.then_some(live.len())
    }

    /// Plays on until a unit of ours is up, the fight ends, `limit` moves
    /// were played (0 = no limit), or the session was overtaken. `first`
    /// is the plan's word on the unit that is up now: a pick to apply, or
    /// none to let the game's Auto play that one move. With `auto_ours` no
    /// unit of ours stops it: the game's Auto plays every one (a play-ahead
    /// with no plan to decide). With `quick` every run of enemy moves is
    /// played in the bridge's repeated batch (`battle_shadow::quick_until`):
    /// many moves a hop, but no rows for them — for a caller that wants
    /// where they lead (the BEST line, `src/bestLine.ts`), not the moves.
    /// `slim` reads the board at the stop without its stats
    /// (`battle::read_at_with`), and hands over no board-model board.
    #[allow(clippy::too_many_arguments)]
    async fn advance(
        &mut self,
        link: &GameLink,
        rec: &RecorderStore,
        first: Option<ShadowPick>,
        limit: usize,
        auto_ours: bool,
        enemy: Option<ShadowPick>,
        quick: bool,
        slim: bool,
    ) -> Result<ShadowStand, String> {
        use autopilot::battle_shadow as sh;
        use std::sync::atomic::Ordering;
        let err = appconfig::link_rejection;
        let began = std::time::Instant::now();
        let from = self.run.events.len();
        let mut enemy = enemy;
        // One request a move: each move's event comes with the next (`Pipe`).
        let mut pipe = sh::Pipe::default();
        // A restore waiting to ride with this advance (`shadow_try`).
        pipe.before(std::mem::take(&mut self.before));
        let limit = if limit == 0 { usize::MAX } else { limit };
        let mut stop = "budget";
        let mut first = first;
        let mut parts = AdvanceParts::default();
        let since = |t: std::time::Instant| t.elapsed().as_secs_f64() * 1000.0;
        loop {
            if self.run.last.over() {
                stop = "end";
                break;
            }
            if self.run.last.turn >= self.game_max {
                stop = "cap";
                break;
            }
            if self.run.moves() - from >= limit {
                break;
            }
            if shadows(link).gen.load(Ordering::SeqCst) != self.gen {
                stop = "overtaken";
                break;
            }
            if shadows(link).halt.load(Ordering::SeqCst) {
                stop = "stopped";
                break;
            }
            let Some(up) = self.run.last.active().cloned() else {
                stop = "error";
                break;
            };
            // Our unit: the first one takes the plan's word (or the game's
            // Auto when the plan left it to the game); any later one is the
            // plan's to decide, so the board goes back over.
            let pick = if up.is_player {
                match first.take() {
                    Some(p) => Some(p),
                    None if auto_ours || self.run.moves() == from => None,
                    None => {
                        stop = "ours";
                        break;
                    }
                }
            } else if quick && enemy.is_none() {
                let t = std::time::Instant::now();
                let ours =
                    self.run.last.units.iter().find(|u| u.is_player).map_or(0, |u| u.owner_id);
                let (_, board, before) =
                    sh::quick_until(link, &mut pipe, &mut self.ai, up.owner_id, ours, QUICK_MAX)
                        .await
                        .map_err(err)?;
                self.run.landed(before);
                self.run.last = board;
                parts.enemy += since(t);
                continue;
            } else {
                // The first enemy up gives `enemy`'s answer, where one is
                // asked; every later one is the game's AI.
                enemy.take()
            };
            let t = std::time::Instant::now();
            let step = match pick {
                Some(p) => {
                    let target = self
                        .run
                        .last
                        .unit_of(p.target_owner_id, p.target_id)
                        .cloned()
                        .ok_or_else(|| err_msg(app_messages::PLAY_AHEAD_NO_TARGET))?;
                    let m = sh::apply_input_piped(
                        link,
                        &mut pipe,
                        &up,
                        &target,
                        p.skill_type_id,
                        self.skill_places
                            .get(&(up.owner_id, up.id))
                            .and_then(|kit| kit.iter().position(|id| *id == p.skill_type_id)),
                        self.trials_at.as_ref(),
                    )
                    .await
                    .map_err(err)?;
                    if m.took {
                        Some(m)
                    } else {
                        // The engine refused the plan's cast (a target it
                        // cannot take): the game's Auto plays the turn, the
                        // way the live runner's flick does — and the game's
                        // AI an enemy's answer it would not take.
                        let trials = self.trials_at.as_ref();
                        step_by_ai(link, &mut pipe, &up, &mut self.ai, trials).await
                    }
                }
                None => {
                    step_by_ai(link, &mut pipe, &up, &mut self.ai, self.trials_at.as_ref()).await
                }
            };
            let Some(m) = step else {
                stop = "error";
                break;
            };
            if m.reheld {
                self.ai = sh::Ai::default();
            }
            self.run.landed(pipe.take());
            self.run.moved(m);
            if up.is_player {
                parts.ours += since(t);
            } else {
                parts.enemy += since(t);
            }
            let t = std::time::Instant::now();
            note_arrivals(link, &self.run, &mut self.known, &mut self.extra).await;
            parts.arrivals += since(t);
        }
        if stop == "budget" && self.run.last.over() {
            stop = "end";
        }
        // The board goes over on our turn (the plan decides on it) and at
        // the fight's end (the battle goal is judged on it) — the last move's event
        // riding in the same request. Without a board, a request of its own.
        let t = std::time::Instant::now();
        let mut snapshot = if stop == "ours" || stop == "end" || stop == "cap" {
            Some(sh::snapshot_piped(link, &mut pipe, slim).await.map_err(err)?)
        } else {
            None
        };
        let last = match snapshot {
            Some(_) => pipe.take(),
            None => pipe.flush(link).await.map_err(err)?,
        };
        self.run.landed(last);
        parts.board += since(t);
        let t = std::time::Instant::now();
        // After `landed`: the last move's hits came with this board.
        if let Some(s) = snapshot.as_mut() {
            self.damage_on(s);
        }
        self.note_skill_places(snapshot.as_ref());
        // Only the rows this command played — see `shadow_rows_from`.
        let mut rows = shadow_rows_from(rec, &self.run.events, from, true, &self.extra);
        self.run.mark(&mut rows, from);
        parts.moves = self.run.moves() - from;
        let mut stand = self.stand_with(rows, stop, snapshot, began.elapsed().as_millis() as u64);
        if slim {
            // A board with no stats is no board for the model.
            stand.board = None;
        }
        parts.rows += since(t);
        stand.parts = parts;
        Ok(stand)
    }
}

/// Keeps the running fight's setup, so [`shadow_open`] with `kept` builds
/// copies of the fight from its first turn once it is closed — no move is
/// played in the fight itself. Answers its turn cap.
#[tauri::command]
async fn shadow_keep_setup(link: games::Link) -> Result<i64, String> {
    let kept =
        autopilot::battle_shadow::keep_setup(&link).await.map_err(appconfig::link_rejection)?;
    *shadows(&link).kept_setup.lock().unwrap() = Some(kept);
    Ok(kept.max_turns)
}

/// Opens a stepped shadow of the running fight: built from the live record,
/// nothing played yet. With `kept`, a copy of the fight whose setup
/// [`shadow_keep_setup`] kept, at its first turn, on the fight's own dice.
/// Answers where it stands — with the board when a unit of ours is
/// up. Any session open before is closed first — unless `if_idle`, which
/// opens only where nothing else holds the shadow.
#[tauri::command]
async fn shadow_open(
    link: games::Link,
    rec: games::OfGame<RecorderStore>,
    kept: Option<bool>,
    if_idle: Option<bool>,
) -> Result<ShadowStand, String> {
    use autopilot::battle_shadow as sh;
    use std::sync::atomic::Ordering;
    let mine = shadows(&link);
    // An ask that must never take the shadow from another (BEST searching
    // ahead): refused while a session is open or an ask holds the shadow —
    // a session busy with an ask counts as held, never waited on.
    if if_idle == Some(true)
        && (mine.session.try_lock().map_or(true, |s| s.is_some())
            || sh::lock(&link).try_lock().is_err())
    {
        return Err(err_msg(app_messages::PLAY_AHEAD_STALE));
    }
    // The generation moves FIRST: an advance in
    // flight on the session before sees it and hands its session back at
    // its next move, rather than this open waiting out a whole play-ahead.
    let gen = mine.gen.fetch_add(1, Ordering::SeqCst) + 1;
    let lock = take_shadow(&link).await;
    if mine.gen.load(Ordering::SeqCst) != gen {
        return Err(err_msg(app_messages::PLAY_AHEAD_STALE));
    }
    mine.halt.store(false, Ordering::SeqCst);
    let keep = || mine.gen.load(Ordering::SeqCst) == gen && !mine.halt.load(Ordering::SeqCst);
    let shadow = if kept == Some(true) {
        let kept = (*shadows(&link).kept_setup.lock().unwrap())
            .ok_or_else(|| err_msg(app_messages::SHADOW_NO_KEPT_SETUP))?;
        sh::cast_kept(&link, kept).await
    } else {
        cast_live(&link, &rec, &keep).await
    }
    .map_err(appconfig::link_rejection)?;
    let (run, trials_at, known) = match rollout_begin(&link, &rec).await {
        Ok(x) => x,
        Err(e) => {
            sh::drop_all(&link).await;
            return Err(e);
        }
    };
    // What each unit had taken where the shadow begins, off its own board:
    // the live recorder's could still be the previous try's fight. A read
    // that fails counts from nothing — the hits since still count.
    let taken0 = match sh::snapshot(&link).await {
        Ok(s) => units_of_ref(&s).iter().map(|(_, u)| (unit_key(u), u.damage_taken)).collect(),
        Err(e) => {
            log::warn!("shadow open: the opening board did not read, damage counts from 0 ({e})");
            Default::default()
        }
    };
    let mut session = ShadowSession {
        _lock: lock,
        gen,
        run,
        ai: sh::Ai::default(),
        trials_at,
        known,
        extra: Vec::new(),
        game_max: shadow.max_turns,
        replayed: shadow.replayed,
        skill_places: Default::default(),
        marks: Vec::new(),
        taken0,
        told: false,
        before: Vec::new(),
        after: Default::default(),
        raw_last: None,
    };
    // Nothing is played yet: an advance with no word would play one move.
    match session.stand(&link).await {
        Ok(stand) => {
            *mine.session.lock().await = Some(session);
            Ok(stand)
        }
        Err(e) => {
            drop_shadow_session(&link, Some(session)).await;
            Err(e)
        }
    }
}

impl ShadowSession {
    /// [`shadow_moves`] on this session.
    async fn moves(
        &mut self,
        link: &GameLink,
        rec: &RecorderStore,
        picks: &[ShadowPick],
        max_moves: usize,
        budget_ms: u64,
        own_turns: Option<usize>,
        replies: Option<usize>,
    ) -> Result<Vec<MoveOutcome>, String> {
        use autopilot::battle_shadow as sh;
        let err = appconfig::link_rejection;
        let deadline = std::time::Instant::now() + std::time::Duration::from_millis(budget_ms);
        let actor = self
            .run
            .last
            .active()
            .cloned()
            .ok_or_else(|| err_msg(app_messages::PLAY_AHEAD_NO_TURN))?;
        // Which step failed goes to the log: a shadow that would not read is
        // otherwise one message for every step. The rejection itself stays a
        // message the screen can read.
        let at_step = |what: &'static str| {
            move |e: gamelink::LinkError| {
                log::warn!("shadow moves: {what}: {e}");
                err(e)
            }
        };
        let fork = sh::hold_fork(link).await.map_err(at_step("keep the point"))?;
        // Every try after the first starts from a copy of this point made on
        // the game's heap in milliseconds; a replay of the record from turn 1
        // (~7 ms a command) is the fallback, for a plugin that cannot copy.
        // Late in a Hydra the replay ate the whole time per turn.
        let kept = match sh::keep_point(link).await {
            Ok(()) => true,
            Err(e) => {
                log::warn!("shadow moves: the point was not kept, every try replays ({e})");
                false
            }
        };
        let at = ShadowAt::Fork(fork);
        // Every way out of the tries releases the point and the fork: neither
        // is in `drop_all`, so one left held outlives the session.
        let tried: Result<Vec<MoveOutcome>, String> = async {
            let mut out = Vec::with_capacity(picks.len());
            // What one rebuild from the fork costs, as measured: the cast back at
            // the end takes one too, and the budget must cover it.
            let mut rebuild = std::time::Duration::ZERO;
            let tries = picks.len();
            // The AI's answer takes the share of `replies + 1` lines: the
            // replies are only known once it was played, and with every target
            // of a single-target hit (`replies_for`) there are often more. The
            // AI's is the likeliest answer, so it
            // keeps the larger share; the replies split the rest.
            let lines_max = replies.map_or(1, |k| k + 1);
            // Aiming for a win, the fewest moves a try has won in: no later
            // try can win sooner past that, so it stops there ("beaten") and
            // its time goes to the tries after it. Not for a damage window
            // (judged by what it dealt) nor with replies (judged by the
            // worst answer, which the AI's line does not show).
            let mut beat = max_moves;
            let prune = own_turns.is_none() && replies.is_none();
            for (i, p) in picks.iter().enumerate() {
                // Found on the AI's line: the enemy's other answers to play.
                let mut found: Vec<ShadowPick> = Vec::new();
                let mut top: Option<MoveOutcome> = None;
                let mut answers = Vec::new();
                let mut b = 0usize;
                while b == 0 || b <= found.len() {
                    let board0 = if i == 0 && b == 0 {
                        self.run.last.clone()
                    } else {
                        let began = std::time::Instant::now();
                        if kept {
                            sh::restore(link).await.map_err(at_step("restore the point"))?;
                        } else {
                            cast_at(link, rec, at).await.inspect_err(|e| {
                                log::warn!("shadow moves: cast from the point: {e}")
                            })?;
                        }
                        rebuild = rebuild.max(began.elapsed());
                        sh::board(link).await.map_err(at_step("the board after casting"))?
                    };
                    // Most battles end within a hundred moves, so a move is judged
                    // by the battle it leads to, not by the next turn: played on to
                    // the end while its share of the time lasts — shared by the
                    // lines it still has to play.
                    let until = {
                        let now = std::time::Instant::now();
                        let left = deadline.saturating_duration_since(now).saturating_sub(rebuild);
                        let lines_left = if b == 0 { lines_max } else { found.len() + 1 - b };
                        now + left / (tries - i) as u32 / lines_left as u32
                    };
                    let answer = if b == 0 {
                        Answer::Ai { find: replies }
                    } else {
                        Answer::Reply(&found[b - 1])
                    };
                    let line = self
                        .line(link, rec, &actor, p, &board0, until, beat, own_turns, answer)
                        .await?;
                    match (line, b) {
                        (Some((mut outcome, more)), 0) => {
                            if outcome.stop == "moves" && beat < max_moves {
                                outcome.stop = "beaten";
                            }
                            // A row is one applied command (a stunned turn
                            // too), so its rows count its moves.
                            if prune && outcome.won == Some(true) {
                                beat = beat.min(outcome.rows.len().max(1));
                            }
                            found = more;
                            top = Some(outcome);
                        }
                        // A reply's pick is the enemy's answer (`MoveOutcome.replies`),
                        // not the move it answers: the search tree names it by that.
                        (Some((outcome, _)), _) => {
                            answers.push(MoveOutcome { pick: found[b - 1].clone(), ..outcome })
                        }
                        // A reply the engine would not take is no answer.
                        (None, _) => {}
                    }
                    b += 1;
                }
                out.push(match top {
                    Some(t) => MoveOutcome { replies: answers, ..t },
                    None => MoveOutcome::refused(p),
                });
            }
            Ok(out)
        }
        .await;
        // Back to the point the session stands at, its AI built afresh there.
        // A failed try closes the session (`shadow_moves`): nothing to go back to.
        let back = match (&tried, kept) {
            (Err(_), _) => Ok(()),
            (Ok(_), true) => sh::restore(link).await.map_err(appconfig::link_rejection),
            (Ok(_), false) => cast_at(link, rec, at).await,
        };
        sh::drop_point(link).await;
        sh::drop_fork(link).await;
        self.ai = sh::Ai::default();
        let out = tried?;
        back?;
        Ok(out)
    }

    /// One line of [`Self::moves`]: `p` played from `board0`, where the
    /// shadow stands, then everyone by the game's AI until the window ends —
    /// except the first enemy up, who gives `answer`. None when the engine
    /// took no such move (ours, or the reply). With `Answer::Ai { find }`,
    /// also the enemy's other answers the later lines play.
    #[allow(clippy::too_many_arguments)]
    async fn line(
        &self,
        link: &GameLink,
        rec: &RecorderStore,
        actor: &autopilot::battle_shadow::ShadowUnit,
        p: &ShadowPick,
        board0: &autopilot::battle_shadow::ShadowBoard,
        until: std::time::Instant,
        max_moves: usize,
        own_turns: Option<usize>,
        answer: Answer<'_>,
    ) -> Result<Option<(MoveOutcome, Vec<ShadowPick>)>, String> {
        use autopilot::battle_shadow as sh;
        let at_step = |what: &'static str| {
            move |e: gamelink::LinkError| {
                log::warn!("shadow moves: {what}: {e}");
                appconfig::link_rejection(e)
            }
        };
        let Some(target) = board0.unit_of(p.target_owner_id, p.target_id).cloned() else {
            return Ok(None);
        };
        let mut pipe = sh::Pipe::default();
        let mut ai = sh::Ai::default();
        let trials = self.trials_at.as_ref();
        let m =
            sh::apply_input_piped(link, &mut pipe, actor, &target, p.skill_type_id, None, trials)
                .await
                .map_err(at_step("the move"))?;
        if m.reheld {
            ai = sh::Ai::default();
        }
        if !m.took {
            return Ok(None);
        }
        let mut board = m.board;
        let mut events = Vec::new();
        let (mut short, mut moves) = (None, 1usize);
        // The short board waits for someone else to have moved: a move
        // that hands its champion another turn at once (Metamorph, an
        // extra turn) is read after that turn, which the game's Auto plays.
        let mut others = false;
        // The actor's own turns played after the move (`own_turns`).
        let mut own = 0usize;
        // The first enemy up has had `answer`.
        let mut answered = false;
        // Where the AI answered, to find the other answers by: the enemy,
        // the board as it stood, and how many events came before.
        let mut enemy_turn = None;
        let stop = loop {
            let up = board.active().cloned();
            // A cleared wave plays on into the next one: what that wave
            // does to us after the move is part of what the move cost,
            // and the board's round says the wave was cleared.
            let ended = board.over();
            let actor_up =
                up.as_ref().is_some_and(|u| u.id == actor.id && u.owner_id == actor.owner_id);
            // A unit of ours up, the actor's own extra turn aside.
            let ours_up = up.as_ref().is_some_and(|u| u.is_player) && (others || !actor_up);
            if short.is_none() && (ended || ours_up) {
                let snap = sh::snapshot_piped(link, &mut pipe, false)
                    .await
                    .map_err(at_step("the short board"))?;
                events.extend(pipe.take());
                short = autopilot::board_value::read(&snap);
            }
            if ended {
                break "end";
            }
            if short.is_some() && std::time::Instant::now() >= until {
                break "budget";
            }
            if moves >= max_moves {
                break "moves";
            }
            // Another ask took the shadow (the live turn came, while BEST
            // searched ahead): it waits on this one, so this one stops.
            if shadows(link).gen.load(std::sync::atomic::Ordering::SeqCst) != self.gen {
                return Err(err_msg(app_messages::PLAY_AHEAD_STALE));
            }
            let Some(up) = up else { break "end" };
            // A window of so many turns of the actor's own (BEST aiming for
            // damage): every move judged once her skills came round again.
            if actor_up {
                if own_turns.is_some_and(|n| own >= n) {
                    break "turns";
                }
                own += 1;
            }
            others |= !actor_up;
            if !up.is_player && !answered {
                answered = true;
                match answer {
                    Answer::Reply(r) => {
                        let Some(t) = board.unit_of(r.target_owner_id, r.target_id).cloned() else {
                            return Ok(None);
                        };
                        let m = sh::apply_input_piped(
                            link,
                            &mut pipe,
                            &up,
                            &t,
                            r.skill_type_id,
                            None,
                            trials,
                        )
                        .await
                        .map_err(at_step("the reply"))?;
                        if !m.took {
                            return Ok(None);
                        }
                        if m.reheld {
                            ai = sh::Ai::default();
                        }
                        events.extend(pipe.take());
                        board = m.board;
                        moves += 1;
                        continue;
                    }
                    Answer::Ai { find: Some(_) } => {
                        let snap = sh::snapshot_piped(link, &mut pipe, false)
                            .await
                            .map_err(at_step("the enemy's board"))?;
                        events.extend(pipe.take());
                        enemy_turn = Some((up.clone(), snap, board.clone(), events.len()));
                    }
                    Answer::Ai { find: None } => {}
                }
            }
            let Some(m) = step_by_ai(link, &mut pipe, &up, &mut ai, trials).await else {
                break "end";
            };
            if m.reheld {
                ai = sh::Ai::default();
            }
            events.extend(pipe.take());
            board = m.board;
            moves += 1;
        };
        let (long, gone) = {
            let snap = sh::snapshot_piped(link, &mut pipe, false)
                .await
                .map_err(at_step("the long board"))?;
            (autopilot::board_value::read(&snap), autopilot::board_value::gone(&snap))
        };
        let won = board.over().then(|| board.verdict()).flatten();
        events.extend(pipe.flush(link).await.map_err(at_step("the last move's results"))?);
        let found = match (answer, enemy_turn) {
            (Answer::Ai { find: Some(cap) }, Some((up, snap, at_board, from))) => {
                // The AI's own answer: the first event of his after that point.
                let said = events
                    .get(from..)
                    .unwrap_or_default()
                    .iter()
                    .find(|e| e.producer_id == up.id && e.producer_owner_id == up.owner_id);
                replies_for(&up, &snap, &at_board, said, cap, true)
            }
            _ => Vec::new(),
        };
        let rows = shadow_rows(rec, &events, true, &self.extra);
        let outcome = MoveOutcome {
            pick: p.clone(),
            rows,
            short,
            long,
            gone,
            stop,
            won,
            replies: Vec::new(),
        };
        Ok(Some((outcome, found)))
    }

    /// The skill lists of the board handed over, or none when no board was.
    fn note_skill_places(&mut self, snap: Option<&autopilot::battle::BattleSnapshot>) {
        self.skill_places = snap
            .map(|s| {
                units_of(s)
                    .iter()
                    .map(|(_, u)| (unit_key(u), u.skills.iter().map(|k| k.type_id).collect()))
                    .collect()
            })
            .unwrap_or_default();
    }

    /// [`damage_so_far`] with this session's opening board and hits.
    fn damage_on(&mut self, snap: &mut autopilot::battle::BattleSnapshot) {
        let hits = self.run.events.iter().flat_map(|e| &e.hits);
        let (engine, counted) = damage_so_far(snap, &self.taken0, hits);
        if !self.told && counted > engine {
            self.told = true;
            log::info!(
                "verify: shadow board damage taken {engine:.0} as the engine read it, \
                 {counted:.0} with the hits counted (turn {})",
                snap.current_turn
            );
        }
    }

    /// The session's own record put back to `mark` (its rollout, the units
    /// it knows, its kit orders) and the AI's held objects forgotten — the
    /// in-memory half of a restore, for [`shadow_restore`] and [`shadow_try`]
    /// alike; the game's copy is put back by the caller. `mark` must exist.
    fn rewind_to(&mut self, mark: usize) {
        let m = &self.marks[mark];
        self.run = m.run.clone();
        self.known = m.known.clone();
        self.extra = m.extra.clone();
        self.skill_places = m.skill_places.clone();
        self.ai = autopilot::battle_shadow::Ai::default();
    }

    /// Where a STOPPED shadow stands: nothing more played, nothing to decide.
    fn halted(&self) -> ShadowStand {
        self.stand_with(Vec::new(), "stopped", None, 0)
    }

    /// The stand as the session holds it now, with what this command adds.
    fn stand_with(
        &self,
        rows: Vec<HistoryEntry>,
        stop: &'static str,
        snapshot: Option<autopilot::battle::BattleSnapshot>,
        ms: u64,
    ) -> ShadowStand {
        ShadowStand {
            session: self.gen,
            rows,
            stop,
            turn: self.run.last.turn,
            finished: self.run.last.over(),
            won: self.run.last.verdict(),
            replayed: self.replayed,
            max_turns: self.game_max,
            board: snapshot.as_ref().and_then(autopilot::board_value::read),
            snapshot,
            trials: self.run.trials_now.clone(),
            ms,
            parts: AdvanceParts::default(),
        }
    }

    /// Where the shadow stands without playing a move.
    async fn stand(&mut self, link: &GameLink) -> Result<ShadowStand, String> {
        use autopilot::battle_shadow as sh;
        let over = self.run.last.over();
        let ours = !over && self.run.last.active().is_some_and(|u| u.is_player);
        let mut snapshot = if ours {
            Some(sh::snapshot(link).await.map_err(appconfig::link_rejection)?)
        } else {
            None
        };
        if let Some(s) = snapshot.as_mut() {
            self.damage_on(s);
        }
        self.note_skill_places(snapshot.as_ref());
        let stop = if over {
            "end"
        } else if ours {
            "ours"
        } else {
            "open"
        };
        Ok(self.stand_with(Vec::new(), stop, snapshot, 0))
    }
}

/// Plays the open shadow on: `pick` is the plan's word on the unit of ours
/// that is up (none = the game's Auto plays that move), then the game's AI
/// for every move after, until a unit of ours is up again, the fight ends
/// or `limit` moves were played (0 = no limit). `session` is the one the
/// caller's last stand named: another's is refused, never played on.
///
/// `resume` CONTINUES a stopped shadow: the stop is lifted and nothing is
/// played — the answer is where the shadow stands (with the board when a unit
/// of ours is up), so the plan decides the next move as it would have. A
/// stopped shadow is a pause: it stays open, in the
/// state it reached, until it is continued, closed, or another ask takes the
/// shadow.
///
/// `auto_ours`: no unit of ours stops the advance — the game's Auto plays
/// them all, as a play-ahead with no plan to decide wants.
///
/// `enemy`: the first enemy up gives this answer instead of the game's AI's
/// (BEST searching ahead, `src/bestAhead.ts`).
/// `quick`: the enemy's moves are played many to a hop, with no rows
/// (`ShadowSession::advance`).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn shadow_advance(
    link: games::Link,
    rec: games::OfGame<RecorderStore>,
    session: u64,
    pick: Option<ShadowPick>,
    limit: usize,
    resume: Option<bool>,
    auto_ours: Option<bool>,
    enemy: Option<ShadowPick>,
    quick: Option<bool>,
) -> Result<ShadowStand, String> {
    let mine = shadows(&link);
    let mut guard = mine.session.lock().await;
    let open = open_session(&mut guard, session)?;
    use std::sync::atomic::Ordering;
    if mine.gen.load(Ordering::SeqCst) != open.gen {
        return Err(err_msg(app_messages::PLAY_AHEAD_STALE));
    }
    if resume == Some(true) {
        mine.halt.store(false, Ordering::SeqCst);
        return open.stand(&link).await;
    }
    // STOPPED is not overtaken: the user's Stop is a pause, and the moves
    // played so far are the answer. The flag usually lands BETWEEN two
    // advances (the plan is deciding in the frontend), and answering that
    // with an error threw the whole list away.
    if mine.halt.load(Ordering::SeqCst) {
        return Ok(open.halted());
    }
    let r = open
        .advance(
            &link,
            &rec,
            pick,
            limit,
            auto_ours == Some(true),
            enemy,
            quick == Some(true),
            false,
        )
        .await;
    if r.is_err() {
        // A shadow that failed part way must not outlive its use.
        drop_shadow_session(&link, guard.take()).await;
    }
    r
}

/// ONE TRY OF THE DAMAGE SEARCH IN ONE REQUEST: the
/// shadow of `session` back at `mark` (kept; every later mark dropped),
/// `pick` played, the enemy's moves played quick, and a SLIM board read at
/// the stop — where [`shadow_restore`] then [`shadow_advance`] took three
/// requests. The restore and the drops ride at the front of the cast's own
/// request (`Pipe::before`); the board at our next turn leaves out the
/// stats (`battle::read_at_with`). Answers the stand, with no board-model
/// board.
#[tauri::command]
async fn shadow_try(
    link: games::Link,
    rec: games::OfGame<RecorderStore>,
    session: u64,
    mark: usize,
    pick: ShadowPick,
) -> Result<ShadowStand, String> {
    let mine = shadows(&link);
    let mut guard = mine.session.lock().await;
    let open = open_session(&mut guard, session)?;
    use std::sync::atomic::Ordering;
    if mine.gen.load(Ordering::SeqCst) != open.gen {
        return Err(err_msg(app_messages::PLAY_AHEAD_STALE));
    }
    if mine.halt.load(Ordering::SeqCst) {
        return Ok(open.halted());
    }
    let Some(m) = open.marks.get(mark).filter(|m| !m.dropped()) else {
        return Err(err_msg(app_messages::PLAY_AHEAD_STALE));
    };
    let mut before = autopilot::battle_shadow::restore_ops(&m.tag);
    open.rewind_to(mark);
    for later in open.marks.drain(mark + 1..).filter(|m| !m.dropped()) {
        before.extend(autopilot::battle_shadow::drop_point_ops(&later.tag));
    }
    open.after.retain(|(m, _), _| *m <= mark);
    open.before = before;
    let r = open.advance(&link, &rec, Some(pick), 0, false, None, true, true).await;
    if r.is_err() {
        drop_shadow_session(&link, guard.take()).await;
    }
    r
}

/// What [`shadow_try_many`] answers: one stand per pick, in order, and the
/// pick the copy stands on now (the last one played). With a leading move
/// (`first`), its stand too and the mark kept after it, the point the picks
/// were tried from.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ShadowTries {
    first: Option<ShadowStand>,
    mark: Option<usize>,
    stands: Vec<ShadowStand>,
    at: usize,
}

/// A pick as a key: the skill and whom it is aimed at.
type PickKey = (i64, i64, i64);
fn pick_key(p: &ShadowPick) -> PickKey {
    (p.skill_type_id, p.target_owner_id, p.target_id)
}

/// Where a try led ([`ShadowSession::after`]): the board after it, the kit
/// order of every unit there, and the board as the bridge read it where it
/// was a lean one (skills and all) — what that move played again FIRST
/// stands on, so its request reads no board (`BoardRead::Skip`).
type AfterTry = (
    autopilot::battle_shadow::ShadowBoard,
    std::collections::HashMap<UnitKey, Vec<i64>>,
    Option<autopilot::battle::BattleSnapshot>,
);

/// A board read with skills (lean or more), not a clock board.
fn has_skills(s: &autopilot::battle::BattleSnapshot) -> bool {
    s.teams.iter().flat_map(|t| &t.units).any(|u| !u.skills.is_empty())
}

/// EVERY TRY AT ONE BOARD IN ONE REQUEST: each of
/// `picks` played from `mark` as [`shadow_try`] plays one, but the casts go
/// in one `/batch` together (`battle_shadow::try_many`), the enemy's moves
/// after each included, so the game's frame is waited for once a board
/// rather than twice a cast.
///
/// With `first`, one of the moves an earlier call tried from `mark`: that
/// move is played from `mark` first, the point it leads to kept as a new
/// mark, and the picks — the next turn's moves — tried from there, all in
/// the same request: a line's next step in one hop.
///
/// A cast the engine refused, an enemy run the batch did not finish, or a
/// batch that failed is played again the [`shadow_try`] way. Where the kit
/// places are not known, every pick goes that way.
#[tauri::command]
async fn shadow_try_many(
    link: games::Link,
    rec: games::OfGame<RecorderStore>,
    session: u64,
    mark: usize,
    picks: Vec<ShadowPick>,
    first: Option<ShadowPick>,
    clock: Option<bool>,
) -> Result<ShadowTries, String> {
    use autopilot::battle_shadow as sh;
    use std::sync::atomic::Ordering;
    let mine = shadows(&link);
    let mut guard = mine.session.lock().await;
    let open = open_session(&mut guard, session)?;
    if mine.gen.load(Ordering::SeqCst) != open.gen {
        return Err(err_msg(app_messages::PLAY_AHEAD_STALE));
    }
    if mine.halt.load(Ordering::SeqCst) {
        let stands = picks.iter().map(|_| open.halted()).collect();
        let first = first.map(|_| open.halted());
        return Ok(ShadowTries { first, mark: None, stands, at: picks.len().saturating_sub(1) });
    }
    let Some(m) = open.marks.get(mark).filter(|m| !m.dropped()) else {
        return Err(err_msg(app_messages::PLAY_AHEAD_STALE));
    };
    let tag = m.tag.clone();
    let mut drops = Vec::new();
    open.rewind_to(mark);
    for later in open.marks.drain(mark + 1..).filter(|m| !m.dropped()) {
        drops.extend(sh::drop_point_ops(&later.tag));
    }
    // What was learned at a mark that is gone no longer describes anything.
    open.after.retain(|(m, _), _| *m <= mark);
    let clock = clock == Some(true);
    let r = open.try_many(&link, &rec, mark, &tag, drops, first.as_ref(), &picks, clock).await;
    if r.is_err() {
        drop_shadow_session(&link, guard.take()).await;
    }
    r
}

impl ShadowSession {
    /// The tag the next mark keeps its point under (`keep_point_as`).
    fn next_mark_tag(&self) -> String {
        format!("-mark{}", self.marks.len())
    }

    /// Where the session stands now, kept as a mark under `tag` (its point
    /// already kept in the game); answers the mark.
    fn push_mark(&mut self, tag: String) -> usize {
        self.marks.push(Mark {
            tag,
            run: self.run.clone(),
            known: self.known.clone(),
            extra: self.extra.clone(),
            skill_places: self.skill_places.clone(),
        });
        self.marks.len() - 1
    }

    /// A try's read played into the session's record, rewound to `mark`
    /// first: its stand where it ended where a stand can be told (a unit of
    /// ours up, the end, the cap), else `None` — the slow way plays it.
    async fn take_read(
        &mut self,
        link: &GameLink,
        rec: &RecorderStore,
        mark: usize,
        read: autopilot::battle_shadow::TryRead,
    ) -> Option<ShadowStand> {
        use autopilot::battle_shadow as sh;
        // Whatever this read ends as, no earlier board stands for it.
        self.raw_last = None;
        self.rewind_to(mark);
        if !read.took {
            return None;
        }
        let from = self.run.events.len();
        self.run.moved(sh::Moved {
            took: true,
            board: read.board,
            trials: read.trials,
            reheld: false,
        });
        note_arrivals(link, &self.run, &mut self.known, &mut self.extra).await;
        self.run.landed(read.event);
        // The enemy up: its moves were played in the same request, the game's
        // AI playing each (the quick step's way, no rows for them).
        if self.run.last.active().is_some_and(|u| !u.is_player) && !self.run.last.over() {
            match read.enemy {
                Some(Some(board)) => self.run.last = board,
                _ => return None,
            }
        }
        let last = &self.run.last;
        let stop = if last.over() {
            "end"
        } else if last.turn >= self.game_max {
            "cap"
        } else if last.active().is_some_and(|u| u.is_player) {
            "ours"
        } else {
            return None;
        };
        let mut snapshot = read.snapshot;
        // A clock board holds no skills: the kit order stays the mark's, and
        // it is no board a move played again can stand on.
        let lean = has_skills(&snapshot);
        self.raw_last = lean.then(|| snapshot.clone());
        self.damage_on(&mut snapshot);
        if lean {
            self.note_skill_places(Some(&snapshot));
        }
        let mut rows = shadow_rows_from(rec, &self.run.events, from, true, &self.extra);
        self.run.mark(&mut rows, from);
        let c = read.cost;
        let total =
            c.restore + c.cast + c.results + c.payload + c.enemy + c.board + c.parse + c.wait;
        let mut stand = self.stand_with(rows, stop, Some(snapshot), total as u64);
        stand.board = None;
        stand.parts = AdvanceParts {
            ours: total,
            restore: c.restore,
            cast: c.cast,
            results: c.results,
            payload: c.payload,
            enemy: c.enemy,
            board: c.board,
            parse: c.parse,
            wait: c.wait,
            bytes: c.bytes,
            copy_state: c.copy_state,
            copy_stats: c.copy_stats,
            copy_record: c.copy_record,
            bytes_results: c.bytes_results,
            bytes_payload: c.bytes_payload,
            bytes_enemy: c.bytes_enemy,
            bytes_board: c.bytes_board,
            moves: 1,
            ..Default::default()
        };
        Some(stand)
    }

    /// Where the session's record stands now, kept as where `pick` led from
    /// `mark` ([`Self::after`]).
    fn learn_after(&mut self, mark: usize, pick: &ShadowPick) {
        let raw = self.raw_last.take();
        self.after.insert(
            (mark, pick_key(pick)),
            (self.run.last.clone(), self.skill_places.clone(), raw),
        );
    }

    /// `picks` as casts on `board` by the ours up there, with the kit order
    /// `places`; `None` where any is not known.
    fn casts_on<'a>(
        board: &'a autopilot::battle_shadow::ShadowBoard,
        places: &std::collections::HashMap<UnitKey, Vec<i64>>,
        picks: &[ShadowPick],
    ) -> Option<Vec<autopilot::battle_shadow::TryCast<'a>>> {
        let up = board.active().filter(|u| u.is_player)?;
        let kit = places.get(&(up.owner_id, up.id))?;
        // The side across from ours: its moves after a cast are played in
        // the same request (`battle_shadow::try_many`).
        let enemy_owner = board.units.iter().find(|u| !u.is_player).map(|u| u.owner_id);
        picks
            .iter()
            .map(|p| {
                Some(autopilot::battle_shadow::TryCast {
                    actor: up,
                    target: board.unit_of(p.target_owner_id, p.target_id)?,
                    skill_type_id: p.skill_type_id,
                    skill_index: kit.iter().position(|id| *id == p.skill_type_id)?,
                    enemy_owner,
                })
            })
            .collect()
    }

    /// [`shadow_try_many`]'s work, the session rewound to `mark`.
    #[allow(clippy::too_many_arguments)]
    async fn try_many(
        &mut self,
        link: &GameLink,
        rec: &RecorderStore,
        mark: usize,
        tag: &str,
        drops: Vec<(gamelink::BatchOp, Option<&'static str>)>,
        first: Option<&ShadowPick>,
        picks: &[ShadowPick],
        clock: bool,
    ) -> Result<ShadowTries, String> {
        use autopilot::battle_shadow as sh;
        let err = appconfig::link_rejection;
        let here = self.run.last.clone();
        let here_places = self.skill_places.clone();
        let keep_tag = self.next_mark_tag();
        // The leading move as a cast, and the board it leads to (an earlier
        // try from this mark learned it) — the picks are cast there.
        let lead = first.and_then(|f| {
            let cast = Self::casts_on(&here, &here_places, std::slice::from_ref(f))?;
            let (next, places, raw) = self.after.get(&(mark, pick_key(f)))?.clone();
            Some((cast, next, places, raw))
        });
        // The leading move's own try read its board already, on these dice:
        // played again, it reads none (`BoardRead::Skip`) and stands on that.
        let lead_raw = lead.as_ref().and_then(|(_, _, _, raw)| raw.clone());
        let lead_read = if lead_raw.is_some() {
            autopilot::battle::BoardRead::Skip
        } else {
            autopilot::battle::BoardRead::Lean
        };
        let tries_on: Option<(&sh::ShadowBoard, &std::collections::HashMap<UnitKey, Vec<i64>>)> =
            match (&lead, first) {
                (Some((_, next, places, _)), Some(_)) => Some((next, places)),
                (None, Some(_)) => None,
                (_, None) => Some((&here, &here_places)),
            };
        let casts = tries_on.and_then(|(board, places)| Self::casts_on(board, places, picks));
        // The drops still go before the slow way plays anything: none ran
        // where no batch was sent, or where the one sent failed.
        let send_drops = |drops: Vec<(gamelink::BatchOp, Option<&'static str>)>| async move {
            if drops.is_empty() {
                return Ok(());
            }
            let ops: Vec<_> = drops.into_iter().map(|(op, _)| op).collect();
            link.batch(&ops).await.map(|_| ())
        };
        let batch = match &casts {
            Some(casts) => {
                let lead_cast = lead.as_ref().map(|(c, _, _, _)| (&c[0], keep_tag.as_str()));
                match sh::try_many(
                    link,
                    tag,
                    drops.clone(),
                    lead_cast,
                    casts,
                    self.trials_at.as_ref(),
                    clock,
                    lead_read,
                )
                .await
                {
                    Ok(b) => Some(b),
                    Err(e) => {
                        log::warn!("shadow: tries in one request failed, played one by one ({e})");
                        send_drops(drops).await.map_err(err)?;
                        None
                    }
                }
            }
            None => {
                send_drops(drops).await.map_err(err)?;
                None
            }
        };
        let (lead_read_back, reads) = match batch {
            Some(b) => (b.first, b.tries),
            None => (None, Vec::new()),
        };
        // The leading move: into the record and kept as the new mark the
        // picks start from — the slow way where the batch did not play it
        // clean (its tries then stood on a point that is not the one meant).
        let (base, base_tag, first_stand) = match first {
            None => (mark, tag.to_owned(), None),
            Some(f) => {
                let taken = match lead_read_back {
                    Some(mut read) => {
                        if let Some(raw) = lead_raw.clone() {
                            read.snapshot = raw;
                        }
                        self.take_read(link, rec, mark, read).await
                    }
                    None => None,
                };
                let (stand, batched) = match taken {
                    Some(s) => (s, true),
                    None => {
                        self.rewind_to(mark);
                        self.before = sh::restore_ops(tag);
                        let s = self
                            .advance(link, rec, Some(f.clone()), 0, false, None, true, true)
                            .await?;
                        // The slow way's board is no lean read to stand on.
                        self.raw_last = None;
                        sh::keep_point_as(link, &keep_tag).await.map_err(err)?;
                        (s, false)
                    }
                };
                self.learn_after(mark, f);
                let base = self.push_mark(keep_tag.clone());
                if !batched {
                    // The batch's tries stood on a point that is not this
                    // one: tried again from the mark just kept, in a batch
                    // of their own now that its board is known.
                    let mut r = Box::pin(self.try_many(
                        link,
                        rec,
                        base,
                        &keep_tag,
                        Vec::new(),
                        None,
                        picks,
                        clock,
                    ))
                    .await?;
                    r.first = Some(stand);
                    r.mark = Some(base);
                    return Ok(r);
                }
                (base, keep_tag.clone(), Some(stand))
            }
        };
        self.tries_from(link, rec, base, &base_tag, picks, reads, first_stand).await
    }

    /// The tries' reads played into the record, the rest the slow way, each
    /// from `mark` — and where each led, learned for a later `first`.
    #[allow(clippy::too_many_arguments)]
    async fn tries_from(
        &mut self,
        link: &GameLink,
        rec: &RecorderStore,
        mark: usize,
        tag: &str,
        picks: &[ShadowPick],
        reads: Vec<autopilot::battle_shadow::TryRead>,
        first: Option<ShadowStand>,
    ) -> Result<ShadowTries, String> {
        use autopilot::battle_shadow as sh;
        let mut stands: Vec<Option<ShadowStand>> = picks.iter().map(|_| None).collect();
        let mut at = reads.len().checked_sub(1);
        for (k, read) in reads.into_iter().enumerate() {
            if let Some(stand) = self.take_read(link, rec, mark, read).await {
                self.learn_after(mark, &picks[k]);
                stands[k] = Some(stand);
            }
        }
        // The rest the slow way: each from the mark, the copy left on it.
        for k in 0..picks.len() {
            if stands[k].is_some() {
                continue;
            }
            self.rewind_to(mark);
            self.before = sh::restore_ops(tag);
            stands[k] = Some(
                self.advance(link, rec, Some(picks[k].clone()), 0, false, None, true, true).await?,
            );
            // The slow way's board is no lean read to stand on.
            self.raw_last = None;
            self.learn_after(mark, &picks[k]);
            at = Some(k);
        }
        // The session's record is the last try played: the last read when
        // no pick went the slow way (each read was rewound to the mark and
        // replayed into the record), else the last slow one.
        let at = at.unwrap_or(0);
        let mark = first.as_ref().map(|_| mark);
        Ok(ShadowTries {
            first,
            mark,
            stands: stands.into_iter().map(Option::unwrap).collect(),
            at,
        })
    }
}

/// Closes the shadow `session` names, if it is still the open one — a
/// caller overtaken meanwhile closes nothing. Safe with none open.
#[tauri::command]
async fn shadow_close(link: games::Link, session: u64) -> Result<(), String> {
    let mine = shadows(&link);
    let mut guard = mine.session.lock().await;
    if guard.as_ref().is_some_and(|s| s.gen == session) {
        release_shadow_session(&link, guard.take()).await;
    }
    Ok(())
}

/// The answers the enemy up where `session` stands could give, at most
/// `cap` (`replies_for`): the enemy's other possible answers besides the game's
/// AI's own. Empty where a unit of ours is up or the fight is over.
#[tauri::command]
async fn shadow_replies(
    link: games::Link,
    session: u64,
    cap: usize,
) -> Result<Vec<ShadowPick>, String> {
    let mine = shadows(&link);
    let mut guard = mine.session.lock().await;
    let open = open_session(&mut guard, session)?;
    let board = open.run.last.clone();
    let Some(up) = board.active().filter(|u| !u.is_player && !board.over()).cloned() else {
        return Ok(Vec::new());
    };
    let snap =
        autopilot::battle_shadow::snapshot(&link).await.map_err(appconfig::link_rejection)?;
    Ok(replies_for(&up, &snap, &board, None, cap, false))
}

/// Shares the engine's buffer pools between a kept point and its copies
/// instead of copying them (`battle_shadow::SHARE_POOLS`): what
/// `battle.copyFight`'s `sharePools` measures.
#[tauri::command]
fn shadow_share_pools(on: bool) {
    autopilot::battle_shadow::SHARE_POOLS.store(on, std::sync::atomic::Ordering::Relaxed);
}

/// Shares the statistics' per-hit records between a kept point and its
/// copies instead of copying them (`battle_shadow::SHARE_TURN_STATISTICS`):
/// what `battle.copyFight`'s `shareTurnStatistics` measures.
#[tauri::command]
fn shadow_share_turn_statistics(on: bool) {
    autopilot::battle_shadow::SHARE_TURN_STATISTICS.store(on, std::sync::atomic::Ordering::Relaxed);
}

/// The game's frame cap lifted for `ms` while BEST searches (0 = given
/// back): see `gamelink::GameLink::frame_cap`.
#[tauri::command]
async fn game_uncap(link: games::Link, ms: u32) -> Result<serde_json::Value, String> {
    link.frame_cap(ms).await.map_err(appconfig::link_rejection)
}

/// Marks where the open play-ahead `session` stands, to come back to with
/// [`shadow_restore`]: BEST plays each move it tries on from here by the
/// plan, and starts the next one from the same point. Answers the mark.
#[tauri::command]
async fn shadow_mark(link: games::Link, session: u64) -> Result<usize, String> {
    let mine = shadows(&link);
    let mut guard = mine.session.lock().await;
    let open = open_session(&mut guard, session)?;
    let tag = open.next_mark_tag();
    autopilot::battle_shadow::keep_point_as(&link, &tag)
        .await
        .map_err(appconfig::link_rejection)?;
    Ok(open.push_mark(tag))
}

/// Builds the shadow of `session` again where `mark` was set, every later
/// mark dropped — and this one too unless `keep`. `keep_later` keeps the
/// later marks too: each is a deep copy never played on, so it still stands
/// for its point on the line it was set on (the line search marks a batch
/// of points in one walk and restores to each in turn). Answers the stand
/// — none with `bare`, which reads no board: the damage search knows where
/// it stands and ignores it, and the read cost a hop and a snapshot on every
/// move it tried.
#[tauri::command]
async fn shadow_restore(
    link: games::Link,
    session: u64,
    mark: usize,
    keep: bool,
    keep_later: bool,
    bare: bool,
) -> Result<Option<ShadowStand>, String> {
    let mine = shadows(&link);
    let mut guard = mine.session.lock().await;
    let open = open_session(&mut guard, session)?;
    let Some(m) = open.marks.get(mark).filter(|m| !m.dropped()) else {
        return Err(err_msg(app_messages::PLAY_AHEAD_STALE));
    };
    let r = autopilot::battle_shadow::restore_to(&link, &m.tag)
        .await
        .map_err(appconfig::link_rejection);
    if let Err(e) = r {
        log::warn!("shadow restore: {e}");
        drop_shadow_session(&link, guard.take()).await;
        return Err(e);
    }
    open.rewind_to(mark);
    if !keep_later {
        let from = if keep { mark + 1 } else { mark };
        for m in open.marks.drain(from..).filter(|m| !m.dropped()) {
            autopilot::battle_shadow::drop_point_as(&link, &m.tag).await;
        }
        // What was learned at a mark that is gone describes nothing now.
        open.after.retain(|(m, _), _| *m < from);
    }
    if bare {
        return Ok(None);
    }
    open.stand(&link).await.map(Some)
}

/// Releases `marks` of `session` on the game's heap, one by one: each is a
/// deep copy of the fight, and the line search marks along its tries and
/// keeps only the marks of the line that stands. The other marks keep their
/// numbers; a released one is stale to [`shadow_restore`]. One not held (or
/// released already) is nothing.
#[tauri::command]
async fn shadow_unmark(link: games::Link, session: u64, marks: Vec<usize>) -> Result<(), String> {
    let mine = shadows(&link);
    let mut guard = mine.session.lock().await;
    let open = open_session(&mut guard, session)?;
    let mut ops = Vec::new();
    for &i in &marks {
        if let Some(m) = open.marks.get_mut(i).filter(|m| !m.dropped()) {
            ops.extend(autopilot::battle_shadow::drop_point_ops(&std::mem::take(&mut m.tag)));
        }
    }
    open.after.retain(|(m, _), _| !marks.contains(m));
    if !ops.is_empty() {
        let ops: Vec<_> = ops.into_iter().map(|(op, _)| op).collect();
        let _ = link.batch(&ops).await;
    }
    Ok(())
}

/// What the board where `session` stands is worth to the board model
/// (`board_value::read`); none between waves.
#[tauri::command]
async fn shadow_board(
    link: games::Link,
    session: u64,
) -> Result<Option<autopilot::board_value::Board>, String> {
    let mine = shadows(&link);
    let mut guard = mine.session.lock().await;
    open_session(&mut guard, session)?;
    let snap =
        autopilot::battle_shadow::snapshot(&link).await.map_err(appconfig::link_rejection)?;
    Ok(autopilot::board_value::read(&snap))
}

/// The most enemy moves one quick run plays (`ShadowSession::advance`): far
/// past any fight's turn cap, a guard against a loop that never meets ours.
const QUICK_MAX: usize = 2000;

/// A roll-out in flight: the moves played, the board after the last, and
/// the Chimera trials as the shadow holds them.
#[derive(Clone)]
struct Rollout {
    last: autopilot::battle_shadow::ShadowBoard,
    events: Vec<autopilot::battle_events::BattleEvent>,
    /// Per event, the trials it landed (their ids).
    marks: Vec<Vec<i64>>,
    /// Per event, how far it walked each trial ([id, progress delta]).
    walked: Vec<Vec<(i64, f64)>>,
    /// Per event, which turn of ITS OWN it was for the unit that was up
    /// (`HistoryEntry::actor_turn`) — the ENGINE's count, read off the board
    /// the step was played from: the engine counts a turn as it starts, so
    /// the unit that is up already reads the turn it is about to play.
    ///
    /// It used to be COUNTED here instead — the unit's count as the
    /// play-ahead began plus the times it was seen up since — and that misses
    /// every turn the engine plays by itself: after a Provoke on five
    /// enemies each of them took a forced turn with no command, and the
    /// rows played ahead then read "2" where the fight's own read "3" (Doom Tower Hard 117;
    /// a frozen or stunned turn
    /// slips the count the same way). The count rides in the board read the
    /// step already makes, so it costs no request.
    turns: Vec<i64>,
    trials_now: Vec<autopilot::battle::TrialView>,
    trials_done: Vec<i64>,
    /// The move whose board is in but whose event is not yet (a piped move,
    /// `battle_shadow::Pipe`): what only its board could tell.
    stash: Option<Stash>,
}

/// What a move's board says about it, kept until its event comes.
#[derive(Clone)]
struct Stash {
    turn: i64,
    devoured: Vec<(i64, i64)>,
    arrived: Vec<(i64, i64)>,
    trials: Vec<autopilot::battle::TrialView>,
}

impl Rollout {
    /// What only the roll-out knows about its rows, from row `from` on: the
    /// trials each landed and which turn of its own it was for its actor.
    fn mark(&self, rows: &mut [HistoryEntry], from: usize) {
        let marks = self.marks.iter().zip(&self.walked).zip(&self.turns).skip(from);
        for (r, ((m, mv), turn)) in rows.iter_mut().zip(marks) {
            r.trials_done = m.clone();
            r.trials_moved = mv.clone();
            r.actor_turn = *turn;
        }
    }

    /// Moves played, the one whose event is still on its way included.
    fn moves(&self) -> usize {
        self.events.len() + usize::from(self.stash.is_some())
    }

    /// A move's BOARD: who played it (whoever was up, a skipped turn too,
    /// whose command names nobody), the champions a Hydra took by it (its
    /// flag flipping since the board before), the units it brought, and the
    /// trials after it — kept for its event (`landed`).
    fn moved(&mut self, m: autopilot::battle_shadow::Moved) {
        if m.took {
            let was = &self.last;
            self.stash = Some(Stash {
                turn: was.active().map_or(0, |u| u.turn_count),
                devoured: m
                    .board
                    .units
                    .iter()
                    .filter(|u| {
                        u.devoured && !was.unit_of(u.owner_id, u.id).is_some_and(|w| w.devoured)
                    })
                    .map(|u| (u.owner_id, u.id))
                    .collect(),
                arrived: m
                    .board
                    .units
                    .iter()
                    .filter(|u| !u.dead && was.unit_of(u.owner_id, u.id).is_none())
                    .map(|u| (u.owner_id, u.id))
                    .collect(),
                trials: m.trials,
            });
        }
        self.last = m.board;
    }

    /// The EVENT of the move `moved` kept: the row is complete. None (a move
    /// the engine answered nothing for) lets the kept board go.
    fn landed(&mut self, event: Option<autopilot::battle_events::BattleEvent>) {
        let (Some(stash), Some(mut ev)) = (self.stash.take(), event) else { return };
        self.turns.push(stash.turn);
        ev.devoured = stash.devoured;
        ev.arrived = stash.arrived;
        self.events.push(ev);
        // A tier done after the move and not before is the move's mark.
        // An empty read (outside Chimera, or a torn one) marks nothing
        // and keeps what was known.
        let moved = stash
            .trials
            .iter()
            .filter_map(|t| {
                let was = self.trials_now.iter().find(|w| w.id == t.id).map_or(0.0, |w| w.progress);
                (t.progress != was).then_some((t.id, t.progress - was))
            })
            .collect();
        self.walked.push(moved);
        let newly = if stash.trials.is_empty() {
            Vec::new()
        } else {
            let now_done = done_ids(&stash.trials);
            let newly =
                now_done.iter().filter(|id| !self.trials_done.contains(id)).copied().collect();
            self.trials_now = stash.trials;
            self.trials_done = now_done;
            newly
        };
        self.marks.push(newly);
    }
}

/// The ids of the trials done.
fn done_ids(trials: &[autopilot::battle::TrialView]) -> Vec<i64> {
    trials.iter().filter(|t| t.done()).map(|t| t.id).collect()
}

/// Lays the engine's per-command board over a poll snapshot: what the
/// snapshot carries per unit that the poll's shape also has. Names, kits
/// and the setup stay the window's — they do not move between two commands
/// of one window. An effect's producer, lifetime and a counter buff's stacks
/// are not in the snapshot either, so they are carried over from the
/// window's effect of the same type where there is one.
fn overlay_board(
    snap: &mut autopilot::battle::BattleSnapshot,
    b: &autopilot::battle_events::Board,
) {
    let dead_flag = &gamelink::surface::surface().battle.hero_state.dead_flag;
    snap.current_turn = b.turn;
    snap.active_hero_id = b.active_hero_id;
    snap.active_hero_owner_id = b.active_hero_owner_id;
    for u in snap.teams.iter_mut().flat_map(|t| t.units.iter_mut()) {
        let Some(bu) = b.units.iter().find(|x| x.id == u.id && x.owner_id == u.owner_id) else {
            continue;
        };
        u.hp = bu.hp;
        u.damage_taken = bu.damage_taken;
        u.destroyed_hp = bu.destroyed_hp;
        u.turn_meter = bu.turn_meter;
        u.turn_count = bu.turn_count;
        if !bu.stats.is_empty() {
            u.stats = bu.stats.clone();
        }
        let mut was = u.effects.clone();
        u.effects = bu
            .effects
            .iter()
            .map(|e| {
                let Some(i) = was.iter().position(|w| w.type_id == e.type_id) else {
                    return e.clone();
                };
                let w = was.remove(i);
                autopilot::battle::EffectView {
                    lifetime: w.lifetime,
                    producer_id: w.producer_id,
                    skill_type_id: w.skill_type_id,
                    ignore_def_value: w.ignore_def_value.or(e.ignore_def_value),
                    counter: w.counter,
                    initial_counter: w.initial_counter,
                    protection: w.protection,
                    ..e.clone()
                }
            })
            .collect();
        for (type_id, cooldown, max_cooldown) in &bu.cooldowns {
            if let Some(s) = u.skills.iter_mut().find(|s| s.type_id == *type_id) {
                s.cooldown = *cooldown;
                s.max_cooldown = *max_cooldown;
            }
        }
        u.status.retain(|s| s != dead_flag);
        if bu.dead {
            u.status.push(dead_flag.clone());
        }
    }
}

/// One recorded window: the snapshot that closes it, the one before, and
/// both boards as flat unit lists.
struct Window<'a> {
    snapshot_index: usize,
    t: &'a RecordedTurn,
    prev: Option<&'a RecordedTurn>,
    cur: &'a [(bool, autopilot::battle::UnitView)],
    before: &'a [(bool, autopilot::battle::UnitView)],
}

impl Window<'_> {
    /// Identity is (owner, id), never the id alone: `UnitView::owner_id`
    /// exists because instance ids CAN repeat across the two sides, and an
    /// id-only match would hand the row the wrong unit's face and credit the
    /// wrong side. Owner 0 means the caller did not state one, and then the
    /// id is all there is to go on.
    fn find_cur(&self, owner: i64, id: i64) -> Option<&(bool, autopilot::battle::UnitView)> {
        self.cur.iter().find(|(_, u)| u.id == id && (owner == 0 || u.owner_id == owner))
    }

    /// The unit as the window closed, else as it opened — a unit that died
    /// mid-window is still on the board, one that was summoned is only after.
    fn find_any(&self, owner: i64, id: i64) -> Option<&(bool, autopilot::battle::UnitView)> {
        self.find_cur(owner, id).or_else(|| {
            self.before.iter().find(|(_, u)| u.id == id && (owner == 0 || u.owner_id == owner))
        })
    }

    /// The actor's kit AS IT CAST `skill` — see [`kit_as_cast`].
    fn cast_kit(
        &self,
        actor: Option<&(bool, autopilot::battle::UnitView)>,
        skill: i64,
    ) -> Vec<(i64, Option<String>)> {
        let Some((_, a)) = actor else { return Vec::new() };
        let before = self
            .before
            .iter()
            .find(|(_, u)| u.id == a.id && u.owner_id == a.owner_id)
            .map(|(_, u)| kit_of(u));
        kit_as_cast(kit_of(a), before, skill)
    }

    /// Which turn of its own `actor` took in this window. The engine counts a
    /// unit's turn as it STARTS (SSOT `_turnCountComment`), so the board the
    /// window OPENED on already holds this turn's number; the closing board
    /// reads one more when the same unit is up again (an extra turn), so it
    /// only stands in for a unit that was not there yet.
    fn actor_turn(&self, actor: Option<&(bool, autopilot::battle::UnitView)>) -> i64 {
        let Some((_, a)) = actor else { return 0 };
        self.before
            .iter()
            .find(|(_, u)| unit_key(u) == unit_key(a))
            .map_or(a.turn_count, |(_, u)| u.turn_count)
    }

    /// The unit that was UP when the window opened, for a row whose command
    /// names nobody (a stunned turn).
    fn active_before(&self) -> Option<&(bool, autopilot::battle::UnitView)> {
        let p = self.prev?;
        let id = p.snapshot.active_hero_id;
        (id >= 0).then_some(()).and_then(|_| self.find_cur(p.snapshot.active_hero_owner_id, id))
    }

    /// What the units of the window took and were healed for, off the
    /// engine's counters — and the effects that came and went, as a multiset
    /// keyed by what they ARE (a re-applied stack reads as gone-and-back,
    /// which is what happened). The window-level facts every row shape
    /// draws on.
    fn diff(&self) -> WindowDiff {
        let mut out = WindowDiff::default();
        for (is_player, u) in self.cur {
            let Some((_, was)) = self.before.iter().find(|(_, w)| unit_key(w) == unit_key(u))
            else {
                if !self.before.is_empty() && !unit_dead(u) {
                    out.arrived.push(moved_unit(*is_player, u));
                }
                continue;
            };
            // Damage from the engine's own running counter (a boss's HP
            // reads 0 all fight; its counter still moves), heals as the
            // HP that came back on top of that damage.
            let damage = (u.damage_taken - was.damage_taken).max(0.0);
            let heal = (u.hp - was.hp + damage).max(0.0);
            let turn_meter = u.turn_meter - was.turn_meter;
            out.moved.push((*is_player, u.clone(), was.clone(), damage, heal, turn_meter));
            if unit_dead(u) && !unit_dead(was) {
                out.deaths.push(moved_unit(*is_player, u));
            }
            if unit_devoured(u) && !unit_devoured(was) {
                out.devoured.push(moved_unit(*is_player, u));
            }
            let sig =
                |e: &autopilot::battle::EffectView| (e.type_id, e.producer_id, e.skill_type_id);
            let mut old: Vec<_> = was.effects.iter().collect();
            for e in &u.effects {
                if let Some(i) = old.iter().position(|o| sig(o) == sig(e)) {
                    old.remove(i);
                } else {
                    let by = by_of(self.find_any(0, e.producer_id));
                    out.applied.push(effect_change(*is_player, u, e, e.turn_left, false, by));
                }
            }
            for e in old {
                let by = by_of(self.find_any(0, e.producer_id));
                out.expired.push(effect_change(*is_player, u, e, 0, false, by));
            }
        }
        out
    }
}

/// The window's snapshot diff: per-unit movement, deaths, effects that
/// appeared and went away.
#[derive(Default)]
struct WindowDiff {
    /// (is_player, now, before, damage, heal, turn meter moved)
    moved: Vec<(bool, autopilot::battle::UnitView, autopilot::battle::UnitView, f64, f64, f64)>,
    deaths: Vec<MovedUnit>,
    /// Champions of ours a Hydra took during the window (SSOT
    /// `battle.heroState.devouredFlag` set now and not before).
    devoured: Vec<MovedUnit>,
    /// Units on the board as the window closed and not as it opened — a
    /// regrown head, a summon. Nothing on the opening window (no before).
    arrived: Vec<MovedUnit>,
    applied: Vec<EffectChange>,
    expired: Vec<EffectChange>,
}

fn effect_change(
    is_player: bool,
    u: &autopilot::battle::UnitView,
    e: &autopilot::battle::EffectView,
    turns: i64,
    resisted: bool,
    by: By,
) -> EffectChange {
    EffectChange {
        by_owner_id: by.0,
        by_id: by.1,
        by_type_id: by.2,
        by_name: by.3,
        unit_name: u.name.clone(),
        unit_is_player: is_player,
        unit_type_id: u.type_id,
        unit_owner_id: u.owner_id,
        unit_id: u.id,
        kind: e.kind.clone(),
        name: e.name.clone(),
        icon: e.icon.clone(),
        category: e.category.clone(),
        type_id: e.type_id,
        turns,
        resisted,
    }
}

/// The actor's kit as (type id, name) pairs, in kit order — what lets the
/// UI label a cast "A3" the way the champion card does.
fn kit_of(u: &autopilot::battle::UnitView) -> Vec<(i64, Option<String>)> {
    u.kit_skill_ids
        .iter()
        .filter_map(|id| {
            u.skills.iter().find(|s| s.type_id == *id).map(|s| (s.type_id, s.name.clone()))
        })
        .collect()
}

/// The kit a cast of `skill` is named from: the actor's kit as the window
/// CLOSED (`after`), unless the cast is in none of it — a Mythical's
/// Metamorph swaps her kit under the same type id (SSOT
/// `battle.hero._kitSkillsComment`), so the board after it lists the other
/// body's skills and the Metamorph she cast is nowhere in them (live,
/// Doom Tower: the row read "#104204"). Then the kit she OPENED
/// the window with (`before`) names it, where that kit knows it.
fn kit_as_cast(
    after: Vec<(i64, Option<String>)>,
    before: Option<Vec<(i64, Option<String>)>>,
    skill: i64,
) -> Vec<(i64, Option<String>)> {
    let has = |kit: &[(i64, Option<String>)]| kit.iter().any(|(id, _)| *id == skill);
    if skill == 0 || has(&after) {
        return after;
    }
    before.filter(|k| has(k)).unwrap_or(after)
}

/// Whether `skill` is in `u`'s own kit — the engine's list when it was read,
/// else the id-arithmetic rule (SSOT `battle.skillKit`).
fn in_kit(u: &autopilot::battle::UnitView, skill: i64) -> bool {
    if !u.kit_skill_ids.is_empty() {
        return u.kit_skill_ids.contains(&skill);
    }
    let k = &gamelink::surface::surface().battle.skill_kit;
    skill / k.skill_id_divisor.max(1) == u.type_id / k.hero_id_divisor.max(1)
}

/// The row of a window recorded WITHOUT engine events: the snapshot diff,
/// credited by whose turn it was.
fn diff_row(w: &Window<'_>) -> HistoryEntry {
    let t = w.t;
    let cc: std::collections::HashSet<&str> = gamelink::surface::surface()
        .battle
        .hero_state
        .cc_flags
        .iter()
        .map(String::as_str)
        .collect();
    // The window's FIRST cast is the turn's action; later casts in the
    // same window are follow-ups and share the row. Without a cast the
    // actor is whoever was up when the window opened.
    let act = t.actions.first();
    let actor = act
        .and_then(|a| w.find_cur(a.producer_player_id, a.producer_hero_id))
        .or_else(|| w.active_before());
    let actor_side = actor.map(|(p, _)| *p);
    let target = act.and_then(|a| w.find_cur(a.target_player_id, a.target_hero_id));
    let skipped = act.is_none()
        && actor.is_some_and(|(_, a)| {
            w.before
                .iter()
                .find(|(_, u)| unit_key(u) == unit_key(a))
                .is_some_and(|(_, u)| u.status.iter().any(|s| cc.contains(s.as_str())))
        });

    let diff = w.diff();
    let mut deltas = Vec::new();
    let mut credits = Credits::default();
    for (is_player, u, was, damage, heal, tm) in &diff.moved {
        // The ACTOR's own bar empties by taking its turn; that is the
        // turn, not the cast, so only everyone else's movement counts.
        let is_actor = actor.is_some_and(|(_, a)| unit_key(a) == unit_key(u));
        let turn_meter = if is_actor { 0.0 } else { *tm };
        if *damage <= 0.0 && *heal <= 0.0 && turn_meter == 0.0 {
            continue;
        }
        // Credit. Damage on the OTHER side during the actor's turn is the
        // actor's doing (its cast, plus whatever that provoked). Damage the
        // actor itself takes at the start of its turn is a tick — poison,
        // burn — and goes to the effect's producer; a heal on the actor
        // with a continuous heal on it is that effect's producer's, any
        // other heal on the actor's side is the actor's own.
        let same_side = actor_side == Some(*is_player);
        let ticker = |heal: bool| {
            was.effects.iter().find_map(|e| tick_producer(e, heal)).and_then(|pid| {
                w.before.iter().find(|(_, x)| x.id == pid).map(|(_, x)| unit_key(x))
            })
        };
        let mut by: Option<UnitKey> = None;
        if *damage > 0.0 {
            by = match actor {
                Some((_, a)) if !same_side => Some(unit_key(a)),
                Some(_) if !is_actor => None,
                _ => ticker(false),
            };
            if let Some(k) = by {
                credits.add(k, *damage, 0.0);
            }
        }
        if *heal > 0.0 {
            let healer = match (ticker(true), actor) {
                (Some(k), _) if is_actor || !same_side || actor.is_none() => Some(k),
                (_, Some((_, a))) if same_side => Some(unit_key(a)),
                _ => None,
            };
            if let Some(k) = healer {
                credits.add(k, 0.0, *heal);
            }
            by = by.or(healer);
        }
        let by = by_of(by.and_then(|(o, i)| w.find_any(o, i)));
        deltas.push(UnitDelta {
            owner_id: u.owner_id,
            id: u.id,
            type_id: u.type_id,
            name: u.name.clone(),
            is_player: *is_player,
            damage: *damage,
            heal: *heal,
            turn_meter,
            crit: false,
            procs: Vec::new(),
            by_owner_id: by.0,
            by_id: by.1,
            by_type_id: by.2,
            by_name: by.3,
        });
    }
    HistoryEntry {
        index: 0,
        snapshot_index: w.snapshot_index,
        exact: false,
        // The window that ends at this snapshot is the PREVIOUS snapshot's
        // turn — see the field's note. The opening boundary has no turn of
        // its own.
        turn: w.prev.map(|p| p.turn),
        round: w.prev.map_or(t.round, |p| p.round),
        actor_type_id: actor.map(|(_, u)| u.type_id).unwrap_or(0),
        actor_name: actor.and_then(|(_, u)| u.name.clone()),
        actor_is_player: actor_side.unwrap_or(false),
        actor_id: actor.map(|(_, u)| u.id).unwrap_or(0),
        actor_owner_id: actor.map(|(_, u)| u.owner_id).unwrap_or(0),
        actor_turn: w.actor_turn(actor),
        skill_type_id: act.map(|a| a.skill_type_id).unwrap_or(0),
        actor_kit: w.cast_kit(actor, act.map(|a| a.skill_type_id).unwrap_or(0)),
        helpers: Vec::new(),
        target_name: target.and_then(|(_, u)| u.name.clone()),
        target_type_id: target.map(|(_, u)| u.type_id).unwrap_or(0),
        skipped,
        swept: swept(w, actor.map(|(_, u)| unit_key(u)), &deltas, &diff.applied),
        trials_done: Vec::new(),
        trials_moved: Vec::new(),
        devoured: diff.devoured,
        revived: Vec::new(),
        arrived: diff.arrived,
        opening: None,
        deltas,
        credits: credits.0,
        applied: diff.applied,
        expired: diff.expired,
        deaths: diff.deaths,
    }
}

/// The row of `ev`, `prev` the command before it: the turn from its start
/// ([`BattleEvent::own`](autopilot::battle_events::BattleEvent::own)), and
/// apart from it what ran before its unit could choose.
fn command_row(
    w: &Window<'_>,
    ev: &autopilot::battle_events::BattleEvent,
    prev: Option<&autopilot::battle_events::BattleEvent>,
    last: bool,
) -> HistoryEntry {
    let start = prev.and_then(|p| p.next.as_ref());
    let mut row = event_row(w, &ev.own(prev), start, last);
    row.opening = prev
        .map(|p| event_row(w, &ev.opening(p), start, false))
        .filter(|o| {
            !(o.deltas.is_empty()
                && o.credits.is_empty()
                && o.applied.is_empty()
                && o.deaths.is_empty()
                && o.revived.is_empty())
        })
        .map(Box::new);
    row
}

/// The row of one applied COMMAND, off the engine's own results. `last`
/// marks the window's final command, which carries what only the snapshot
/// diff can tell: the effects that expired, and deaths the hook did not
/// name.
fn event_row(
    w: &Window<'_>,
    ev: &autopilot::battle_events::BattleEvent,
    start: Option<&autopilot::battle_events::Board>,
    last: bool,
) -> HistoryEntry {
    let b = &gamelink::surface::surface().battle;
    let kinds = &b.events.kinds;
    // The command's producer; a skipped turn names nobody, so the unit that
    // was up when the window opened stands in.
    let actor = (ev.producer_id != 0 || ev.producer_owner_id != 0)
        .then(|| w.find_any(ev.producer_owner_id, ev.producer_id))
        .flatten()
        .or_else(|| w.active_before());
    let actor_key = actor.map(|(_, u)| unit_key(u));
    let target =
        (ev.skill_type_id != 0).then(|| w.find_any(ev.target_owner_id, ev.target_id)).flatten();

    // Per (who did it, unit): what it took, was healed for, and how its bar
    // moved — credited to the effect's producer the engine named (an ally an
    // ally attack called in, a passive's owner, a poisoner), else the actor.
    // The unit is (owner, id): an ally can carry an opponent's id.
    let mut acc: std::collections::BTreeMap<(Option<UnitKey>, (i64, i64)), (f64, f64, f64, bool)> =
        Default::default();
    let mut credits = Credits::default();
    // By (owner, id): ids repeat across the two sides. A record older than
    // the producer's owner names none (0), and is read by id as it was.
    let producer_key =
        |owner: i64, id: i64| w.find_any(owner, id).map(|(_, u)| unit_key(u)).or(actor_key);
    for h in &ev.hits {
        let by = producer_key(h.producer_owner_id, h.producer_id);
        let e = acc.entry((by, (h.target_owner_id, h.target_id))).or_default();
        e.0 += h.damage;
        e.3 |= h.hit_type == kinds.hit_type.critical;
        if let Some(k) = by {
            credits.add(k, h.damage, 0.0);
        }
    }
    for h in &ev.heals {
        let by = producer_key(h.producer_owner_id, h.producer_id);
        acc.entry((by, (h.target_owner_id, h.target_id))).or_default().1 += h.amount;
        if let Some(k) = by {
            credits.add(k, 0.0, h.amount);
        }
    }
    for s in &ev.stamina {
        // The actor's own bar is the turn, not the cast — see `diff_row`.
        // By (owner, id), as the producer is: an enemy sharing the actor's
        // id is someone else's bar. A record older than the owner names 0.
        if actor.is_some_and(|(_, a)| {
            a.id == s.target_id && (s.target_owner_id == 0 || a.owner_id == s.target_owner_id)
        }) {
            continue;
        }
        acc.entry((
            producer_key(s.producer_owner_id, s.producer_id),
            (s.target_owner_id, s.target_id),
        ))
        .or_default()
        .2 += s.value;
    }
    // Which masteries fired on whom: Warmaster and Giant Slayer as damage of
    // their own, Helmsmasher as a mark on the hit it went into.
    let mut procs: std::collections::BTreeMap<
        (Option<UnitKey>, (i64, i64)),
        std::collections::BTreeMap<i64, u32>,
    > = Default::default();
    let fired = ev
        .hits
        .iter()
        .filter(|h| b.events.proc_skills.contains(&h.skill_type_id))
        .map(|h| {
            let by = producer_key(h.producer_owner_id, h.producer_id);
            (by, (h.target_owner_id, h.target_id), h.skill_type_id)
        })
        .chain(ev.procs.iter().map(|p| {
            let by = producer_key(p.producer_owner_id, p.producer_id);
            (by, (p.target_owner_id, p.target_id), p.skill_type_id)
        }));
    for (by, unit, skill) in fired {
        *procs.entry((by, unit)).or_default().entry(skill).or_default() += 1;
    }
    let mut deltas = Vec::new();
    for ((by_key, (owner, id)), (damage, heal, tm, crit)) in acc {
        let Some((is_player, u)) = w.find_any(owner, id) else {
            continue;
        };
        if damage <= 0.0 && heal <= 0.0 && tm == 0.0 {
            continue;
        }
        let by = by_of(by_key.and_then(|(o, i)| w.find_any(o, i)));
        deltas.push(UnitDelta {
            owner_id: u.owner_id,
            id: u.id,
            type_id: u.type_id,
            name: u.name.clone(),
            is_player: *is_player,
            damage,
            heal,
            turn_meter: tm,
            crit,
            procs: procs.remove(&(by_key, (owner, id))).unwrap_or_default().into_iter().collect(),
            by_owner_id: by.0,
            by_id: by.1,
            by_type_id: by.2,
            by_name: by.3,
        });
    }

    // The effects the engine tried to place, with its verdict. The effect's
    // face comes from the unit that wears it when the window closed, else
    // from the static map — a resisted one was never worn.
    let mut applied = Vec::new();
    for eh in ev.effects.iter().filter(|e| !e.removed) {
        let Some((is_player, u)) = w.find_any(eh.target_owner_id, eh.target_id) else {
            continue;
        };
        let worn = u.effects.iter().find(|e| e.type_id == eh.effect_type_id);
        let resisted = !eh.applied;
        let by = by_of(
            producer_key(eh.producer_owner_id, eh.producer_id).and_then(|(o, i)| w.find_any(o, i)),
        );
        let change = match worn {
            Some(e) => effect_change(*is_player, u, e, e.turn_left.max(eh.turns), resisted, by),
            None => {
                let meta = autopilot::battle::effect_meta_lookup(eh.effect_type_id);
                EffectChange {
                    by_owner_id: by.0,
                    by_id: by.1,
                    by_type_id: by.2,
                    by_name: by.3,
                    unit_name: u.name.clone(),
                    unit_is_player: *is_player,
                    unit_type_id: u.type_id,
                    unit_owner_id: u.owner_id,
                    unit_id: u.id,
                    kind: meta.as_ref().map(|m| m.key.clone()),
                    name: meta.as_ref().map(|m| m.label.clone()),
                    icon: meta.as_ref().map(|m| m.icon.clone()),
                    category: meta.as_ref().map(|m| m.category.clone()),
                    type_id: eh.effect_type_id,
                    turns: eh.turns,
                    resisted,
                }
            }
        };
        applied.push(change);
    }
    let diff = if last { Some(w.diff()) } else { None };
    let moved = |owner: i64, id: i64| w.find_any(owner, id).map(|(p, u)| moved_unit(*p, u));
    let mut deaths: Vec<MovedUnit> = ev.deaths.iter().filter_map(|(o, i)| moved(*o, *i)).collect();
    let revived: Vec<MovedUnit> = ev.revives.iter().filter_map(|(o, i)| moved(*o, *i)).collect();
    // A devour a roll-out saw on its board, else one the window's own
    // snapshots show (the live recorder reads the flag off them).
    let mut devoured: Vec<MovedUnit> =
        ev.devoured.iter().filter_map(|(o, i)| moved(*o, *i)).collect();
    let mut arrived: Vec<MovedUnit> =
        ev.arrived.iter().filter_map(|(o, i)| moved(*o, *i)).collect();
    if let Some(d) = &diff {
        merge_moved(&mut deaths, &d.deaths);
        merge_moved(&mut devoured, &d.devoured);
        merge_moved(&mut arrived, &d.arrived);
    }

    // Every KIT skill someone other than the actor ran in the row: the ally
    // an ally attack called in, the passive that fired — what the hover names
    // beside that unit's own block. Set and relic skills are in nobody's kit
    // and go unnamed (their movement is still credited to the unit).
    let helpers: Vec<Helper> = ev
        .casts
        .iter()
        .filter(|c| Some(c.producer_id) != actor.map(|(_, a)| a.id))
        .filter_map(|c| {
            let (_, u) = w.find_any(c.producer_owner_id, c.producer_id)?;
            if !in_kit(u, c.skill_type_id) {
                return None;
            }
            let name =
                u.skills.iter().find(|s| s.type_id == c.skill_type_id).and_then(|s| s.name.clone());
            Some(Helper {
                type_id: u.type_id,
                name: u.name.clone(),
                skill_type_id: c.skill_type_id,
                skill_name: name,
                kit: kit_of(u),
            })
        })
        .collect();

    HistoryEntry {
        index: 0,
        snapshot_index: w.snapshot_index,
        exact: true,
        turn: Some(ev.turn),
        round: ev.round,
        actor_type_id: actor.map(|(_, u)| u.type_id).unwrap_or(0),
        actor_name: actor.and_then(|(_, u)| u.name.clone()),
        actor_is_player: actor.map(|(p, _)| *p).unwrap_or(false),
        actor_id: actor.map(|(_, u)| u.id).unwrap_or(0),
        actor_owner_id: actor.map(|(_, u)| u.owner_id).unwrap_or(0),
        // The engine's own board says it best: the one this turn started on.
        // A row PLAYED AHEAD has none: its event carries no board and its
        // window is the live board the shadow was cast from, so the roll-out
        // counts its own (`Rollout::mark`).
        actor_turn: actor
            .and_then(|(_, a)| {
                start?.units.iter().find(|u| u.id == a.id && u.owner_id == a.owner_id)
            })
            .map_or_else(|| w.actor_turn(actor), |u| u.turn_count),
        skill_type_id: ev.skill_type_id,
        actor_kit: w.cast_kit(actor, ev.skill_type_id),
        helpers,
        target_name: target.and_then(|(_, u)| u.name.clone()),
        target_type_id: target.map(|(_, u)| u.type_id).unwrap_or(0),
        skipped: ev.kind == kinds.command_type.skip_turn,
        swept: swept(w, actor_key, &deltas, &applied),
        trials_done: Vec::new(),
        trials_moved: Vec::new(),
        devoured,
        revived,
        arrived,
        opening: None,
        deltas,
        credits: credits.0,
        applied,
        expired: diff.map(|d| d.expired).unwrap_or_default(),
        deaths,
    }
}

/// Who is credited for what, one entry per unit.
#[derive(Default)]
struct Credits(Vec<Credit>);

impl Credits {
    fn add(&mut self, key: UnitKey, dealt: f64, healed: f64) {
        let c = match self.0.iter_mut().find(|c| (c.owner_id, c.id) == key) {
            Some(c) => c,
            None => {
                self.0.push(Credit { owner_id: key.0, id: key.1, ..Default::default() });
                self.0.last_mut().unwrap()
            }
        };
        c.dealt += dealt;
        c.healed += healed;
    }
}

fn units_of(s: &autopilot::battle::BattleSnapshot) -> Vec<(bool, autopilot::battle::UnitView)> {
    s.teams.iter().flat_map(|t| t.units.iter().map(move |u| (t.is_player, u.clone()))).collect()
}
/// Exports a recorded fight as a self-contained JSON string (reloadable on any
/// PC — snapshots carry their own names/values). The UI downloads it to a file.
#[tauri::command]
fn recorder_export(rec: games::OfGame<RecorderStore>, fight: usize) -> Result<String, String> {
    let d = rec.0.lock().unwrap();
    let f = d.fights.get(fight).ok_or_else(|| err_msg(app_messages::RECORDED_BATTLE_GONE))?;
    serde_json::to_string(f).map_err(appconfig::internal)
}

/// The most a packed battle from a file may unpack to. The largest captures are
/// a few hundred megabytes; a file somebody made could claim a few bytes and
/// unpack until the memory is gone.
const MAX_IMPORTED_FIGHT: u64 = 1 << 30;

/// Imports a fight (from an exported JSON string) into the store, in
/// start-time order (`hold_past_fight`); returns its index — the copy
/// already held, when the same fight is imported twice. Off the main thread:
/// a long battle takes seconds to unpack and read.
#[tauri::command(async)]
fn recorder_import(
    rec: games::OfGame<RecorderStore>,
    data: String,
    packed: Option<bool>,
) -> Result<usize, String> {
    let unreadable = |e: String| {
        UiMsg::new(app_messages::RECORDED_BATTLE_UNREADABLE).with("error", e).into_rejection()
    };
    // `packed`: an archived battle's own file, as an account file holds it.
    let fight = if packed.unwrap_or(false) {
        use base64::Engine;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(data)
            .map_err(|e| unreadable(e.to_string()))?;
        zstd::stream::read::Decoder::new(&bytes[..])
            .map_err(|e| unreadable(e.to_string()))
            .and_then(|r| {
                let r = std::io::Read::take(r, MAX_IMPORTED_FIGHT);
                serde_json::from_reader(std::io::BufReader::new(r))
                    .and_then(load_fight_value)
                    .map_err(|e| unreadable(e.to_string()))
            })?
    } else {
        load_fight_json(&data).map_err(|e| unreadable(e.to_string()))?
    };
    let mut d = rec.0.lock().unwrap();
    hold_past_fight(&mut d, fight).ok_or_else(|| err_msg(app_messages::BATTLE_NOT_KEPT))
}

/// THE loader for a stored fight — the archive's files and an exported replay
/// both come through here, and nothing else decodes a `Fight`. It takes the
/// raw JSON in whatever shape it was written and hands back the LIVE shape,
/// so past this point the app knows exactly one.
///
/// MIGRATION `hooked`: a record written before the flag existed
/// carries none, and its turns are all in hand, so the old inference — did
/// any window capture a command? — is read once, here, and stamped on. That
/// is exactly what the row walk used to compute for itself, and on a
/// finished fight it cannot change; only a LIVE fight ever had the problem
/// the flag solves, and a live fight sets it when it starts.
///
/// MIGRATION `decisions`: a decision was stored as the finished
/// English line the runner wrote (`text`); it is a kind plus values now, so
/// the move list can word it in the reader's language. See
/// `decision_text_becomes_said`.
///
/// MIGRATION `deaths`: who fell or came back was a bare id; it
/// is (owner, id) now. See `fallen_ids_become_unit_keys`.
///
/// MIGRATION `decisions_by_row`: a decision was filed one turn
/// late. See `decisions_one_turn_late`.
///
/// MIGRATION `giveUpDetail`: a give-up decision's `detail` was an English
/// sentence of the backend. It is a message now, and only a give-up that did
/// not land carries one. See `give_up_detail_becomes_message`.
///
/// MIGRATION `battleGoalGiveUp`: a decision's kind `goalGiveUp`
/// is `battleGoalGiveUp` now. See `goal_give_up_becomes_battle_goal_give_up`.
fn load_fight_json(json: &str) -> Result<Fight, serde_json::Error> {
    load_fight_value(serde_json::from_str(json)?)
}

/// [`load_fight_json`] for a capture already parsed (off a file reader).
fn load_fight_value(mut raw: serde_json::Value) -> Result<Fight, serde_json::Error> {
    decision_text_becomes_said(&mut raw);
    fallen_ids_become_unit_keys(&mut raw);
    decisions_one_turn_late(&mut raw);
    goal_give_up_becomes_battle_goal_give_up(&mut raw);
    give_up_detail_becomes_message(&mut raw);
    board_left_becomes_board_next(&mut raw);
    let mut fight: Fight = serde_json::from_value(raw)?;
    // `hooked_of` IS the inference, and it lives once — the row walk's
    // fallback and this migration are the same question.
    fight.hooked = Some(hooked_of(&fight));
    Ok(fight)
}

/// MIGRATION: a give-up decision's `detail` sentence is dropped. The old
/// sentences were free text in the backend's English, so none can be read
/// back into a message; the decision still says the app gave up.
fn give_up_detail_becomes_message(fight: &mut serde_json::Value) {
    let Some(decisions) = fight.get_mut("decisions").and_then(|d| d.as_object_mut()) else {
        return;
    };
    for d in decisions.values_mut().filter_map(|d| d.as_object_mut()) {
        if d.get("detail").is_some_and(|x| x.is_string()) {
            d.remove("detail");
        }
    }
}

/// MIGRATION: `decisions[turn].text` → `kind` + values.
///
/// The runner only ever wrote six lines, so the old text parses back exactly;
/// the literals below are those lines as they were and must not follow a
/// later rewording. A `text` that is none of them is dropped with its entry:
/// a turn with no second line reads true, a guessed one might not.
fn decision_text_becomes_said(fight: &mut serde_json::Value) {
    let Some(decisions) = fight.get_mut("decisions").and_then(|d| d.as_object_mut()) else {
        return;
    };
    decisions.retain(|_, d| {
        let Some(text) = d.get("text").and_then(|t| t.as_str()) else {
            return true; // already the live shape
        };
        let Some(said) = said_of_text(text) else {
            return false;
        };
        let fired = d.get("fired").and_then(|f| f.as_bool()).unwrap_or(false);
        *d = serde_json::to_value(Decision { said, fired, best: None })
            .expect("a decision serializes");
        true
    });
}

/// MIGRATION: the decision kind `goalGiveUp` (the team's goal said
/// give up) is `battleGoalGiveUp`, the goal being the battle goal.
fn goal_give_up_becomes_battle_goal_give_up(fight: &mut serde_json::Value) {
    let Some(decisions) = fight.get_mut("decisions").and_then(|d| d.as_object_mut()) else {
        return;
    };
    for d in decisions.values_mut() {
        if d.get("kind").and_then(|k| k.as_str()) == Some("goalGiveUp") {
            d["kind"] = "battleGoalGiveUp".into();
        }
    }
}

/// MIGRATION: `decisions` were keyed one turn late. The runner
/// filed a decision under the turn AFTER the one that was up — right while
/// a row was numbered by the boundary that closed it, wrong since rows are
/// numbered by the turn they are — so every plan line stood
/// under the next row, an enemy's included. Every record without the stamp
/// was written that way: its keys move down by one, and it is stamped.
fn decisions_one_turn_late(fight: &mut serde_json::Value) {
    let Some(obj) = fight.as_object_mut() else { return };
    if obj.get("decisions_by_row").and_then(|b| b.as_bool()) == Some(true) {
        return;
    }
    if let Some(serde_json::Value::Object(old)) = obj.remove("decisions") {
        let moved: serde_json::Map<String, serde_json::Value> = old
            .into_iter()
            .filter_map(|(k, v)| Some(((k.parse::<i64>().ok()? - 1).to_string(), v)))
            .collect();
        obj.insert("decisions".into(), serde_json::Value::Object(moved));
    }
    obj.insert("decisions_by_row".into(), serde_json::Value::Bool(true));
}

/// MIGRATION: an event's `board` was the board its command LEFT,
/// its actor still up; `next` is the board the next turn starts on. Inside a
/// window the next command names who is up and when, and its own `board` holds
/// the turn count that unit had by then. The window's last `board` goes: the
/// next row starts on a snapshot of its own.
fn board_left_becomes_board_next(fight: &mut serde_json::Value) {
    let Some(turns) = fight.get_mut("turns").and_then(|t| t.as_array_mut()) else { return };
    for events in turns.iter_mut().filter_map(|t| t.get_mut("events")?.as_array_mut()) {
        let left: Vec<_> = events
            .iter_mut()
            .map(|e| e.as_object_mut().and_then(|e| e.remove("board")).filter(|b| b.is_object()))
            .collect();
        for (i, board) in left.iter().enumerate() {
            let (Some(board), Some(up)) = (board, events.get(i + 1)) else { continue };
            let (id, owner) = (up["producer_id"].clone(), up["producer_owner_id"].clone());
            let mut next = board.clone();
            next["turn"] = up["turn"].clone();
            let its = |u: &serde_json::Value| u["id"] == id && u["owner_id"] == owner;
            let units = |b: &serde_json::Value| b["units"].as_array().cloned().unwrap_or_default();
            let count = left[i + 1].as_ref().and_then(|b| units(b).into_iter().find(its));
            if let (Some(count), Some(u)) =
                (count, next["units"].as_array_mut().and_then(|us| us.iter_mut().find(|u| its(u))))
            {
                u["turn_count"] = count["turn_count"].clone();
            }
            next["active_hero_id"] = id;
            next["active_hero_owner_id"] = owner;
            if events[i].get("next").is_none_or(|n| n.is_null()) {
                events[i]["next"] = next;
            }
        }
    }
}

/// MIGRATION: an event's `deaths`, `revives`, `late_deaths` and
/// `late_revives` held bare instance ids, and an id can repeat across the
/// two teams, so a mirror fight's fall was charged to whichever copy came
/// first. They are (owner, id) now. The old record never read the owner, so
/// a bare id becomes owner 0 — "not stated", which the lookups already take
/// to mean the id alone, exactly as they read it before.
fn fallen_ids_become_unit_keys(fight: &mut serde_json::Value) {
    let Some(turns) = fight.get_mut("turns").and_then(|t| t.as_array_mut()) else { return };
    let events = turns
        .iter_mut()
        .filter_map(|t| t.get_mut("events").and_then(|e| e.as_array_mut()))
        .flatten();
    for ev in events {
        for key in ["deaths", "revives", "late_deaths", "late_revives"] {
            let Some(list) = ev.get_mut(key).and_then(|l| l.as_array_mut()) else { continue };
            for unit in list.iter_mut().filter(|u| u.is_i64()) {
                *unit = serde_json::json!([0, unit.take()]);
            }
        }
    }
}

/// One of the runner's six old lines, read back into what it said.
fn said_of_text(text: &str) -> Option<Said> {
    const GAVE_UP: &str = " → give up · ";
    match text {
        "plan: give up" => return Some(Said::PlanGiveUp),
        "plan: nothing fired → auto" => return Some(Said::NothingFired),
        "not in the plan → auto" => return Some(Said::NotInPlan),
        _ => {}
    }
    if let Some(rest) = text.strip_prefix("aim: ") {
        let (rule, _) = rest.split_once(GAVE_UP)?;
        return Some(Said::BattleGoalGiveUp { rule: rule.into(), detail: None });
    }
    if let Some(rest) = text.strip_prefix("played ahead: ") {
        rest.split_once(GAVE_UP)?;
        return Some(Said::AheadGiveUp { detail: None });
    }
    let cast = text.strip_prefix("plan: ")?;
    Some(match cast.split_once(" @ ") {
        Some((skill, target)) => Said::Cast { skill: skill.into(), target: Some(target.into()) },
        None => Said::Cast { skill: cast.into(), target: None },
    })
}

/// What the config's migrations moved out of the file (`Config::load_moving`)
/// goes into the store, and only then is the config saved without it — a
/// store that is not there, or a write that fails, leaves it in the file for
/// the next start.
fn place_moved_config(app: &tauri::AppHandle, moved: appconfig::Moved) {
    use tauri::Manager;
    let Some(filters) = moved.filter_presets else { return };
    let Some(store) = app.try_state::<store::Store>() else { return };
    let presets = serde_json::to_value(&filters).unwrap_or(serde_json::Value::Null);
    // No account yet: the store holds them under its placeholder until the
    // first sync names one (`Store::seed_filter_presets`).
    let accounts = store.all_account_ids();
    match store.seed_filter_presets(accounts.iter().map(String::as_str), &presets) {
        Ok(n) => {
            log::info!("config: saved filters copied into {n} of {} account(s)", accounts.len())
        }
        Err(e) => {
            log::warn!("config: saved filters not moved into the accounts ({e}); kept in the file");
            return;
        }
    }
    let cfg = app.state::<ConfigState>();
    let guard = cfg.config.lock().unwrap();
    if let Err(e) = guard.save(&cfg.path) {
        log::warn!("config: written without the saved filters failed: {e}");
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    // Before anything opens a file: a copy of the old app's data, made by the
    // run before, takes its place (takeover.rs).
    if let Some(places) = takeover::Places::here(&context.config().identifier) {
        takeover::swap(&places);
    }
    gamelink::key::ensure();
    tauri::Builder::default()
        .register_asynchronous_uri_scheme_protocol(
            appconfig::GAME_ART_SCHEME,
            |ctx, request, answer| {
                pictures::serve(ctx.app_handle(), &request, answer);
            },
        )
        // FIRST, so a second start hands over before it opens anything: one
        // app process owns the account store, the config and the bridges, and
        // a second start only brings the running window forward.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            use tauri::Manager;
            if let Some(w) = app.get_webview_window(agent::MAIN_WINDOW) {
                let _ = bring_forward(&w);
            }
        }))
        .plugin(
            // One shared log: Rust and forwarded webview console lines land
            // in <app-log-dir>/ruestmeister.log (plus stdout during `tauri dev`).
            //
            // A RELEASE BUILD WRITES ONE TOO. It used to write nothing at all,
            // which meant a shipped app could not be diagnosed: the sync lag
            // that froze the game every 3 s was found by reading these lines
            // in a dev build, and a user hitting it on a release build had
            // nothing whatever to send. A bug report that cannot say what the
            // app was doing is a bug that gets argued about instead of fixed.
            //
            // The LEVEL is what separates the two, not the existence of a
            // file. Release keeps Info — the phase timings, what a sync
            // decided, what a run cost. The `gamelink` debug lines (a slow or
            // failed request; a fast one that worked says nothing) stay
            // dev-only, or an evening of play would roll the file over and
            // lose the very thing worth keeping.
            //
            // It keeps about a week of play: a dev build writes ~4 MB in ten
            // hours, and `KeepOne` lost yesterday at every roll-over, so the
            // ten files before the current one are kept (ruestmeister_<time>.log
            // beside it, at most 55 MB in all).
            //
            // It stays on this machine: nothing uploads it, the file count and
            // the 5 MB cap per file bound it, and it carries no more about the player than
            // the store beside it already does (the account id, which is what
            // makes a two-account report readable at all). See the Support
            // rule in MEMORY.md — our errors are diagnosed from our own logs,
            // never handed to the vendor.
            {
                let builder = tauri_plugin_log::Builder::new()
                    .level(log::LevelFilter::Info)
                    .rotation_strategy(RotationStrategy::KeepSome(10))
                    .max_file_size(5_000_000)
                    .timezone_strategy(TimezoneStrategy::UseLocal);
                if cfg!(debug_assertions) {
                    builder
                        .level_for("gamelink", log::LevelFilter::Debug)
                        .level_for("ruestmeister_lib", log::LevelFilter::Debug)
                        // autopilot too, and it is not optional: every driver
                        // that decides something quietly logs here at DEBUG
                        // (`force_manual`'s "no battle HUD after the start" is
                        // the one that bit). Without this the module's whole
                        // reasoning is invisible while its HTTP traffic still
                        // shows, so a driver that chose to do nothing reads
                        // exactly like one that never ran — which cost five
                        // wrong diagnoses before anybody noticed
                        // the target was simply filtered out.
                        .level_for("autopilot", log::LevelFilter::Debug)
                        .targets([
                            // Terminal stays readable: info and up only. The
                            // per-request gamelink debug lines go to the file.
                            Target::new(TargetKind::Stdout)
                                .filter(|metadata| metadata.level() <= log::Level::Info),
                            Target::new(TargetKind::LogDir {
                                file_name: Some("ruestmeister".into()),
                            }),
                        ])
                } else {
                    builder.targets([Target::new(TargetKind::LogDir {
                        file_name: Some("ruestmeister".into()),
                    })])
                }
                .build()
            },
        )
        // The Battle screen's picture button copies the cards to the clipboard.
        .plugin(tauri_plugin_clipboard_manager::init())
        // Newer versions of the app (updates.rs).
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updates::Found::default())
        .setup(|app| {
            damage::install_other_body();
            // Load (installing commented defaults on first run, never overwriting)
            // the per-install config: paths, launch mode, account.
            use tauri::Manager;
            let dir = app.path().app_config_dir().unwrap_or_else(|_| std::path::PathBuf::from("."));
            let path = dir.join("config.toml");
            if let Err(e) = appconfig::ensure(&path) {
                log::warn!("could not write default config to {}: {e}", path.display());
            }
            let (config, moved) = appconfig::Config::load_moving(&path);
            log::info!(
                "config loaded from {} (mode={:?}, bridge port {})",
                path.display(),
                config.effective_launch_mode(),
                config.ports.bridge
            );
            let bridge_port = config.ports.bridge;
            // Champions, skills and effects learned from the client on an
            // earlier run — known from the first frame, game open or not.
            learned::load(app_data_dir(app.handle()).as_deref());
            // The game's names in the language it showed last (game_names.rs).
            game_names::load(app_data_dir(app.handle()).as_deref());

            // Bridge client on the configured port. A bridge left running by
            // a previous session may be on a neighbouring port (the
            // configured one having been taken at the time), and more than one
            // may run: `games::look_loop` below finds them.
            let link = GameLink::new(format!("http://localhost:{bridge_port}"));
            app.manage(games::Games::new(link.clone()));
            app.manage(pictures::Pictures::default());
            let config = std::sync::Arc::new(Mutex::new(config));
            app.manage(ConfigState { path, config: config.clone() });

            // Profile sync (the shared folder between two PCs). Seeded from
            // the sync copy already sitting there: if THIS machine wrote it,
            // its timestamp becomes our "last write", so the app never offers
            // to restore its own backup on the next start. Read ONCE: when
            // it is the other PC's and the silent restore will take it, the
            // parsed bundle is handed to `restore_on_boot` below.
            let profile_state = profile::ProfileState::default();
            let (boot_bundle, work_dir) = {
                let cfg = config.lock().unwrap();
                let silent = cfg.profile.restore_mode() == appconfig::RestoreMode::Silent;
                let dir = cfg.profile.effective_dir(app_data_dir(app.handle()).as_deref());
                let bundle =
                    dir.as_deref().and_then(|d| profile::read_at_boot(d, &profile_state, silent));
                (bundle, dir)
            };
            app.manage(profile_state);
            // Old backups are plain JSON: packed off the
            // startup path, safe to cut short at any point.
            if let Some(d) = &work_dir {
                profile::pack_old_backups_in_background(d);
            }

            // Persistent icon index: PNGs fetched from the game accumulate
            // here, so imported recordings render offline (no bridge needed).
            // Created before the recorder loop, which warms the effect icons
            // into it when it sees the session's first battle.
            // Fight archive: every finished fight, written as it ends, so a
            // skill interaction can be studied across a dozen real examples
            // instead of one live fight (docs/reference/data/fight-archive.md).
            // A previous run that died without its exit hook left its
            // throwaway fights behind; clear them before this one starts.
            fightarchive::sweep_temp();

            // The archive lives INSIDE the backup folder,
            // so fights travel with everything else rather than
            // on a channel of their own. Switched off, they go to a temp dir
            // that is wiped when the app closes: the session can still replay
            // what it just recorded, and nothing accumulates.
            let fight_archive_dir = {
                let cfg = config.lock().unwrap();
                fightarchive::resolve(
                    cfg.profile.effective_dir(app_data_dir(app.handle()).as_deref()).as_deref(),
                    cfg.profile.keep_fights,
                )
            };
            match &fight_archive_dir {
                Some(d) => log::info!("fight archive at {}", d.display()),
                None => log::warn!("fight archive unavailable (nowhere to store it)"),
            }
            app.manage(FightArchive(std::sync::Mutex::new(fight_archive_dir.clone())));
            // Old captures are plain JSON:
            // packed off the startup path, safe to cut short at any point.
            if let Some(d) = &fight_archive_dir {
                fightarchive::compress_old_in_background(d);
            }

            let icon_dir = app_data_dir(app.handle()).map(|d| d.join("icon-index"));
            if let Some(d) = &icon_dir {
                if let Err(e) = std::fs::create_dir_all(d) {
                    log::warn!("icon index unavailable at {}: {e}", d.display());
                }
            }
            let icon_cache = std::sync::Arc::new(IconCache {
                mem: Mutex::new(std::collections::HashMap::new()),
                dir: icon_dir,
                ..Default::default()
            });
            // Pull the whole persisted index into memory in one pass, off the
            // boot thread. Every icon it holds then resolves as a map hit, so
            // the paced bridge path is left for art the game has never served
            // us — instead of hundreds of one-at-a-time disk reads, each behind
            // its own IPC round-trip, for images we already have.
            {
                let cache = icon_cache.clone();
                tauri::async_runtime::spawn_blocking(move || {
                    // The gear name map first, and it is the cheap one: without
                    // it the artifact PNGs below are unreachable offline, since
                    // a piece is an id and its art is keyed by sprite name.
                    let named = cache.load_artifact_names();
                    if named > 0 {
                        log::info!("icon index: {named} artifact names loaded from disk");
                    }
                    let n = cache.warm_from_disk();
                    if n > 0 {
                        log::info!("icon index: {n} icons warmed from disk");
                    }
                });
            }
            app.manage(icon_cache.clone());

            // SellfileCreator feed. The creator — embedded in our own window or
            // installed separately — is a WebSocket CLIENT that dials
            // ws://localhost:<ports.sfc> and asks for gear; whoever opens it
            // cannot also be expected to go and start a server first.
            // So the app listens from boot: both copies
            // connect to the same socket and are served identically, and a
            // creator opened at any moment finds someone answering.
            //
            // Costs nothing when unused: a listener with no client does no work
            // and never touches the game — gear is read only on request.
            //
            // `sfc.serve` opts OUT of that (Settings) —
            // for someone who makes no sellfiles and would rather the app bind
            // no port. Read once HERE because a listening socket is opened at
            // boot and never re-bound, which is why the setting says it takes
            // effect at the next start.
            //
            // The verdict store is managed UNCONDITIONALLY, outside that gate:
            // it outlives the socket task so the gear page can read the last
            // uploaded sellfile's answers at any time, and with the feed off it
            // simply stays empty — which the SFC filters read as "no sellfile"
            // rather than as a failure.
            // Kept, not just held: the sellfile is SFC's to give, not ours to
            // reproduce, so losing it on exit would disarm the Gear screen's
            // keep/sell filters until the user exported again. Each account's
            // goes into its store once that is open (`sellfile_shelf.rs`).
            let sfc_verdicts = sfclink::verdicts::VerdictStore::new();
            let sellfile_dir = dir.join("sellfiles");
            app.manage(SfcVerdictState(sfc_verdicts.clone()));
            // The feed task lives here so a Settings change can stop, start
            // or rebind it — `sfc_feed_apply` is the one place that does so,
            // at boot and after every config save alike.
            app.manage(SfcFeedTask(tokio::sync::Mutex::new(None)));
            {
                let handle = app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    // The store is managed after this point; the server only
                    // resolves it lazily on a creator's request, so binding
                    // now is safe.
                    sfc_feed_apply(&handle).await;
                    // The agent endpoint, the same way: bound now if the
                    // config says so, else nothing listens.
                    agent::apply(&handle).await;
                });
            }

            // Per-account store (index.db) — vault, champions, oracle
            // captures, builds and optimizer settings; offline reopen.
            match store::Store::open(&dir.join("index.db")) {
                Ok(s) => {
                    app.manage(s);
                    // Results seen reset the run's tally: its last battles
                    // are counted first, whoever sees them.
                    let handle = app.handle().clone();
                    autopilot::background::on_results(Box::new(move |link, run, heroes| {
                        if let Some(store) = handle.try_state::<store::Store>() {
                            settle_usage(link, &store, run, heroes);
                        }
                    }));
                }
                Err(e) => log::error!("account store unavailable: {e}"),
            }
            // Each game's battle recorder and summon counter; further games
            // get theirs as they are found.
            watch_game(app.handle(), &link);
            tauri::async_runtime::spawn(games::look_loop(app.handle().clone()));
            place_moved_config(app.handle(), moved);
            sfc_verdicts.attach(std::sync::Arc::new(sellfile_shelf::StoreShelf::new(
                app.handle().clone(),
                sellfile_dir,
            )));

            // Silent restore, if the user asked for it — HERE, with the store
            // just opened and nothing yet having read it. The UI mounts after
            // setup returns, so a swap now is invisible; the same swap a
            // moment later would leave every already-mounted screen painting
            // pre-restore state. "prompt" and "never" are the frontend's to
            // handle, since both need a window to ask in.
            if app.try_state::<store::Store>().is_some() {
                // Through the managed state: `config` itself has been moved
                // into the recorder loop by now, and this is the same `Arc`.
                let mode = {
                    let cfg = app.state::<ConfigState>();
                    let mode = cfg.config.lock().unwrap().profile.restore_mode();
                    mode
                };
                if mode == appconfig::RestoreMode::Silent {
                    match profile::restore_on_boot(app.handle(), boot_bundle) {
                        Ok(Some(report)) => log::info!(
                            "profile: silently restored {} row(s) from {}",
                            report.counts.total(),
                            report.machine
                        ),
                        Ok(None) => {}
                        Err(e) => log::warn!("profile: silent restore skipped: {e}"),
                    }
                }
            }

            // Carries the user's work to the shared folder as they work — the
            // `auto_backup` half. Spawned unconditionally and gated inside:
            // the switch and the folder are both re-read per tick, so setting
            // either in Settings takes effect without a restart.
            tauri::async_runtime::spawn(profile::autosave_loop(app.handle().clone()));

            // The window, built HERE rather than by Tauri from the config
            // entry, for exactly one reason: to say where WebView2 keeps its
            // Chromium profile.
            //
            // `tauri.conf.json` still DESCRIBES the window (title, size, the
            // minimums) and this reads it back through `from_config`; its
            // `"create": false` is what hands the actual construction over to
            // this block. That flag is the only trace there, because the
            // config schema rejects unknown keys — a `//` comment beside it
            // fails the build — so the reasoning lives here.
            //
            // Left alone, Tauri parks it in %LOCALAPPDATA%\<identifier> — the
            // INSTALL folder — and that profile is a live browser cache: HTTP
            // and GPU shader caches compiled for one machine's GPU, IndexedDB,
            // a Crashpad database, lock files, all written continuously while
            // the app runs. It is the one thing in the install folder that
            // belongs to a single machine, and with it there the folder cannot
            // safely be put in OneDrive (install once into
            // a synced folder, update from either PC). Moving it out leaves
            // only the exe, its resources and the uninstaller — all identical
            // on both machines.
            //
            // The config file's own `data_directory` cannot express this: it is
            // forced RELATIVE and re-based under LocalData, so it can only ever
            // move the profile within the folder we are trying to empty.
            {
                let cfg = app
                    .config()
                    .app
                    .windows
                    .first()
                    .cloned()
                    .ok_or("tauri.conf.json declares no window — nothing to build the UI in")?;
                let mut builder = tauri::WebviewWindowBuilder::from_config(app.handle(), &cfg)?
                    .additional_browser_args(BROWSER_ARGS);
                match webview_data_dir() {
                    Some(dir) => {
                        migrate_webview_profile(app.handle(), &dir);
                        builder = builder.data_directory(dir);
                    }
                    // No LOCALAPPDATA is not a reason to fail to open: Tauri's
                    // own default still applies, and the app works exactly as
                    // it did before — only the folder stays machine-specific.
                    None => {
                        log::warn!("no LOCALAPPDATA — webview profile stays in the install folder")
                    }
                }
                builder.build()?;
            }

            Ok(())
        })
        .on_window_event(account_windows::on_window_event)
        .manage(agent::AgentState::default())
        .manage(model3d::ModelLibrary::default())
        .manage(std::sync::Arc::new(takeover::Progress::default()))
        .invoke_handler(tauri::generate_handler![
            bridge_health,
            key_leg_state,
            stages_won,
            key_leg_saved_teams,
            claim_tag_team_key,
            claim_inbox_clan_boss_keys,
            energy_stock,
            energy_claim,
            energy_buy,
            collect_clan_boss_rewards,
            background_start,
            background_see_results,
            picker_select_presets,
            background_stop,
            background_state,
            usage_record_unrecorded,
            usage_settle_run,
            resource_snapshot,
            resource_ids,
            account_board,
            stored_account_board,
            summons::summons,
            summons::summons_set_count,
            game_launch,
            game_restart,
            shutdown_pc,
            game_attach,
            games_open,
            daily_collect,
            account_view,
            verify_game_truth,
            bridge_check,
            bridge_install,
            execute_sell,
            preview_equip_batch,
            execute_equip,
            execute_equip_batch,
            try_fitting,
            sell_stage,
            sell_adopt,
            sell_show,
            upgrade_piece,
            artifact_rows,
            sell_unstage,
            sell_status,
            arena_board,
            arena_board_shown,
            arena_open,
            arena_shown,
            arena_free_refresh,
            arena_refresh,
            arena_refill,
            live_arena_state,
            live_arena_claim,
            live_arena_refill,
            iron_twins_refill,
            live_arena_find,
            live_arena_cancel_search,
            live_arena_hold,
            live_arena_draft,
            live_arena_finish,
            arena_open_enemy,
            arena_saved_teams,
            arena_defence_log,
            arena_select_teams,
            arena_select_heroes,
            arena_finish,
            overlay_close_all,
            navigate,
            open_dungeon,
            test_battle,
            picker_select,
            picker_open,
            hydra_used_heroes,
            hydra_refusal,
            picker_squad,
            picker_presets,
            runner::grim_forest_draw,
            runner::grim_forest_goblins,
            runner::grim_forest_redraw,
            runner::grim_forest_cards,
            runner::grim_forest_take_card,
            picker_stage,
            picker_switches,
            champions_list,
            save_export,
            battle_state,
            battle_trials,
            trial_texts,
            battle_log,
            battle_bonuses,
            damage::damage_estimates,
            shadow_estimates,
            shadow_stop,
            shadow_session_estimates,
            board_observations,
            shadow_moves,
            shadow_open,
            shadow_keep_setup,
            shadow_advance,
            shadow_close,
            shadow_replies,
            shadow_mark,
            shadow_unmark,
            shadow_restore,
            shadow_try,
            shadow_try_many,
            shadow_board,
            damage::effect_kinds,
            damage::hero_search,
            damage::hero_stats,
            damage::faction_labels,
            damage::hero_kit,
            damage::hero_effects,
            learned::learned_game_data,
            game_names::game_names,
            game_names::game_names_read,
            damage::hero_summons,
            damage::skill_texts,
            roster::roster,
            leveling::events_now,
            leveling::leveling_now,
            leveling::mastery_scrolls,
            leveling::held_items,
            hero_lock::set_hero_locks,
            store::champions_refresh,
            battle_hud_input,
            battle_on_screen,
            match_on_screen,
            battle_result_up,
            battle_flick_auto,
            battle_resume_turn_limit,
            battle_auto_off,
            battle_auto_on,
            battle_cast,
            battle_give_up,
            recorder_actions,
            icon,
            icons,
            artifact_icon_names,
            marker_names,
            runner::open_place,
            runner::grim_forest_open,
            runner::place_gate,
            runner::restart_place,
            runner::accept_result,
            runner::place_cost,
            runner::picker_price,
            runner::stop_battle,
            in_battle,
            recorder_fights,
            recorder_digests,
            recorder_tag,
            recorder_timeline,
            recorder_decisions,
            recorder_snapshot,
            recorder_board,
            recorder_history,
            fight_archive_list,
            fight_archive_open,
            fight_archive_digest,
            recorder_export,
            recorder_import,
            stage_tuning,
            sfc_feed,
            sfc_verdicts,
            sfc_improvement_chances,
            sfc_frame,
            sfc_reset,
            dropfile::identify,
            accountfile::account_export_preview,
            accountfile::account_export,
            accountfile::account_file_read,
            accountfile::account_import,
            accountfile::account_files_show,
            accountfile::export_show,
            filepick::pick_path,
            filepick::pick_save_path,
            teamfile::team_export,
            teamfile::team_import,
            profile::profile_status,
            profile::profile_backup,
            profile::profile_incoming,
            profile::profile_restore,
            profile::profile_backups,
            profile::profile_folder_size,
            profile::profile_move_folder,
            profile::profile_apply_fight_setting,
            profile::profile_drop_fights,
            get_config,
            default_config,
            save_config,
            path_status,
            is_dev_build,
            modules::module_files,
            app_version,
            takeover::take_over_state,
            takeover::take_over_start,
            takeover::take_over_decline,
            takeover::take_over_finish,
            updates::update_check,
            updates::update_download,
            updates::update_install,
            cpu_cores,
            cpu_cores_auto,
            store::store_sync,
            store::stored_souls,
            souls::select_soul_in_game,
            souls::souls_ticked_in_game,
            souls::set_souls_ticked_in_game,
            souls::select_champ_to_awaken_in_game,
            relics::relic_inventory,
            relics::relic_level_up,
            relics::relic_rank_up,
            rank_up::champion_rank_up,
            brew_up::champion_brew,
            feed::champion_feed,
            ascend::ascend_costs,
            ascend::champion_ascend,
            relics::relic_tick_for_sale,
            relics::relic_ticked_for_sale,
            relics::relic_leave_sell_mode,
            relics::relic_show_in_game,
            store::store_capture_hero,
            store::store_get,
            store::store_accounts,
            store::store_save_build,
            store::store_delete_build,
            store::store_delete_account,
            store::store_save_settings,
            store::store_save_preset,
            store::store_delete_preset,
            store::store_save_run,
            store::store_history_add,
            store::store_history_list,
            store::store_history_get,
            store::store_history_delete,
            store::store_history_set_locked,
            store::store_save_tags,
            store::store_save_gear_stats,
            store::store_relic_plan,
            store::store_save_relic_plan,
            store::store_save_teams,
            store::store_load_family,
            store::store_save_family,
            store::store_patch_family,
            store::store_save_optimizer_queue,
            store::store_save_ui,
            store::store_touch_vault,
            store::store_refresh_after_equip,
            optimizer_cmd::optimizer_run_account,
            optimizer_cmd::optimizer_pool_preview,
            pictures::game_pictures,
            optimizer_cmd::blessing_skills,
            optimizer_cmd::relic_skills,
            optimizer_cmd::optimizer_sell_candidates,
            optimizer_cmd::optimizer_stat_ceilings,
            optimizer_cmd::optimizer_status,
            optimizer_cmd::optimizer_cancel,
            optimizer_cmd::optimizer_set_paused,
            optimizer_cmd::optimizer_set_ignore_def,
            optimizer_cmd::optimizer_scored_proc_sets,
            optimizer_cmd::optimizer_score_worn,
            optimizer_cmd::optimizer_retotal_builds,
            optimizer_cmd::optimizer_skill_profile,
            optimizer_cmd::optimizer_roster_damage,
            optimizer_cmd::optimizer_effect_rows,
            optimizer_cmd::optimizer_input_digest,
            optimizer_cmd::optimizer_gear_bonus,
            agent::agent_reply,
            agent::agent_reply_chunk,
            agent::agent_elicit,
            agent::agent_call,
            agent::agent_set_model,
            agent::agent_status,
            agent::agent_token,
            agent::bridge_inspect,
            agent::llm_request,
            agent::game_screenshot,
            model3d::champion_model,
            model3d::champion_scene,
            agent::chat_open,
            agent::chat_list,
            agent::chat_save,
            agent::chat_delete,
            agent::chat_new_id,
            game_uncap,
            shadow_share_pools,
            shadow_share_turn_statistics,
            search_tree::search_tree_open,
            pace_window::pace_open,
            account_start::account_start,
            account_start::account_start_cancel,
            account_windows::accounts_in_game,
            account_windows::account_show,
            account_windows::account_window_open,
            account_windows::window_busy,
            account_windows::other_windows_busy,
            search_tree::search_tree_save,
            search_tree::search_tree_fights,
            search_tree::search_tree_list,
            search_tree::search_tree_read
        ])
        .build(context)
        .expect("error while building tauri application")
        .run(|app, event| {
            // The autosave loop ticks on a timer, so an edit made between two
            // ticks has NOT reached the shared folder when the app closes —
            // and that is exactly the moment the user walks to the other PC.
            // One last write on the way out closes that window.
            // Self-suppressing (an unchanged profile matches the
            // digest and writes nothing) and time-bounded, so a shared folder
            // that has gone away costs a pause rather than a window that will
            // not close — see `flush_on_exit`.
            if matches!(event, tauri::RunEvent::ExitRequested { .. }) {
                profile::flush_on_exit(app);
                // Fights the user asked NOT to keep live in a temp folder for
                // the session only, so the session's end is when they go.
                fightarchive::sweep_temp();
            }
        });
}

#[cfg(test)]
mod digest_tests {
    use super::{
        board_at, digest_of, history_rows, is_discarded_try, outcome_of, row_sites, units_of,
        Decision, Fight, RecordedTurn, Said,
    };

    /// A fight built from JSON rather than struct literals: the battle views
    /// carry dozens of fields, and a digest test should state only the ones it
    /// is actually about.
    fn fight(turns: serde_json::Value) -> Fight {
        serde_json::from_value(serde_json::json!({
            "started_ms": 1_700_000_000_000u64,
            "turns": turns,
        }))
        .expect("fixture fight")
    }

    /// A past fight opened while the window is full lands in time order —
    /// the live (newest) fight stays LAST — and survives the eviction even
    /// though it is the oldest held.
    #[test]
    fn a_past_fight_is_held_in_time_order_and_not_evicted() {
        let at = |ms: u64| {
            serde_json::from_value::<Fight>(serde_json::json!({ "started_ms": ms, "turns": [] }))
                .expect("fixture fight")
        };
        let n = super::fightarchive::MEMORY_FIGHTS as u64;
        let mut d = super::RecorderData { fights: (1..=n).map(|i| at(i * 100)).collect() };
        assert_eq!(super::hold_past_fight(&mut d, at(5)), Some(0));
        assert_eq!(d.fights.len(), n as usize);
        assert_eq!(d.fights.last().map(|f| f.started_ms), Some(n * 100));
        assert_eq!(d.fights[1].started_ms, 200, "the oldest of the rest went");
        assert_eq!(super::hold_past_fight(&mut d, at(450)), Some(3));
        assert!(d.fights.windows(2).all(|w| w[0].started_ms <= w[1].started_ms));
        assert_eq!(super::hold_past_fight(&mut d, at(450)), Some(3), "held once, not twice");
        assert_eq!(d.fights.iter().filter(|f| f.started_ms == 450).count(), 1);
    }

    /// TWO COPIES OF ONE CHAMPION, GEARED DIFFERENTLY (one of two
    /// Nekmo Thaars never showed its gear change).
    ///
    /// The digest is keyed by TYPE ID because that is what a fight list joins
    /// on, so the copy that actually fought has to be picked when the capture
    /// is written. `InventoryHeroId` names it outright — verified live against
    /// a five-champion team, every slot joining its roster row exactly — and
    /// the empower match is only the fallback for a recording made before that
    /// id was read.
    fn nekmo(id: i64, empower: i64, blessing_grade: i64, piece: i64) -> super::RosterCopy {
        super::RosterCopy {
            id,
            type_id: 7116,
            empower,
            blessing_grade,
            gear: [("1".to_string(), piece)].into_iter().collect(),
        }
    }

    /// The same, wearing several pieces — slot "1" is always the first id, so
    /// a test can read one slot and know which copy it got.
    fn nekmo_gear(id: i64, empower: i64, blessing_grade: i64, pieces: &[i64]) -> super::RosterCopy {
        super::RosterCopy {
            id,
            type_id: 7116,
            empower,
            blessing_grade,
            gear: pieces.iter().enumerate().map(|(i, p)| ((i + 1).to_string(), *p)).collect(),
        }
    }

    /// A one-turn fight whose single ally is the unit described.
    fn one_ally(inventory_hero_id: i64, empower_level: i64) -> Fight {
        fight(serde_json::json!([{
            "turn": 1, "tick": 1, "round": 1, "unix_ms": 1u64,
            "snapshot": { "in_battle": true, "current_round": 1, "current_turn": 1,
                "teams": [{ "index": 0, "is_player": true, "units": [{
                    "slot": 0, "id": 0, "name": "Nekmo Thaar", "short_name": null,
                    "type_id": 7116, "level": 60, "grade": 6, "ascension": 1,
                    "owner_id": 1, "hp": 1.0, "damage_taken": 0.0, "turn_meter": 0.0,
                    "inventory_hero_id": inventory_hero_id, "empower_level": empower_level,
                    "stats": {}, "base_stats": {}, "skills": [], "status": [], "effects": []
                }]}]}
        }]))
    }

    #[test]
    fn the_roster_id_names_the_copy_that_fought() {
        // Both copies at the SAME empower, so only the roster id can decide —
        // exactly the case the old match could not answer.
        let mut f = one_ally(2002, 0);
        f.ally_gear = vec![nekmo(2001, 0, 4, 111), nekmo(2002, 0, 5, 999)];
        let d = digest_of(&f);
        assert_eq!(
            d.ally_gear[0].get("1"),
            Some(&999),
            "the copy the fight named is the one whose gear is kept"
        );
        // …and her blessing grade comes off that same copy's roster row,
        // because the battle object states none.
        assert_eq!(d.ally_setup[0].as_ref().map(|s| s.blessing_grade), Some(5));
    }

    /// THE ENEMY'S SETUP: the other side is read off
    /// the same turn, and `granted` keeps every skill outside the kit — an
    /// enemy's proc set shows only there.
    #[test]
    fn the_enemy_side_is_digested_with_its_granted_skills() {
        let unit = |type_id: i64, skills: serde_json::Value, kit: serde_json::Value| {
            serde_json::json!({
                "slot": 0, "id": 0, "name": null, "short_name": null,
                "type_id": type_id, "level": 60, "grade": 6, "ascension": 0,
                "owner_id": 2, "hp": 1.0, "damage_taken": 0.0, "turn_meter": 0.0,
                "stats": { "Speed": 301.0 }, "base_stats": {}, "pure_base_stats": { "Speed": 100.0 },
                "status": [], "effects": [],
                "skills": skills, "kit_skill_ids": kit
            })
        };
        let skill = |id: i64| {
            serde_json::json!({ "name": null, "type_id": id, "cooldown": 0, "max_cooldown": 0,
                "level": 1, "rank": 1, "priority": 0, "is_starter": false, "disabled": false })
        };
        let f = fight(serde_json::json!([{
            "turn": 1, "tick": 1, "round": 1, "unix_ms": 1u64,
            "snapshot": { "in_battle": true, "current_round": 1, "current_turn": 1,
                // The setup's builds: Joan's pieces and masteries, as read at
                // turn one. Marichka has none, so hers stay empty.
                "setup": { "random_seed": 1, "stage_id": 3019004, "builds": [
                    { "ally": false, "type_id": 9756, "inventory_hero_id": 7003,
                      "pieces": [{ "slot": 1, "set": 50, "rank": 6, "rarity": 4, "ascend": 6 }],
                      "masteries": [500162], "ascend_grade": 6, "blessing": 4201,
                      "relic": { "type_id": 59, "rank": 5, "level": 15 } },
                    // Same champion on OUR side: never handed to the enemy.
                    { "ally": true, "type_id": 9756, "pieces": [{ "slot": 2, "set": 1, "rank": 5, "rarity": 3 }] }
                ],
                // Their leader's share, as the engine splits it: 20% SPD of
                // her own sheet, and +10% C.RATE added straight to the rate.
                "leader": [{ "ally": false, "slot": 0, "flat": {},
                    "percent": { "Speed": 0.2, "CriticalChance": 0.1 } }]},
                "teams": [{ "index": 1, "is_player": false, "units": [
                    unit(9756, serde_json::json!([skill(97501), skill(100038)]), serde_json::json!([97501])),
                    // No kit list (an old recording): no split is guessed.
                    unit(7506, serde_json::json!([skill(75001), skill(100031)]), serde_json::json!([])),
                ]}]}
        }]));
        let d = digest_of(&f);
        let joan = d.enemy_setup[0].as_ref().expect("the enemy is digested");
        assert_eq!(joan.granted, vec![100038]);
        assert_eq!(joan.stats.get("Speed"), Some(&301.0));
        assert_eq!(joan.pieces.iter().map(|p| (p.slot, p.set)).collect::<Vec<_>>(), vec![(1, 50)]);
        assert_eq!(joan.masteries, vec![500162]);
        // Her awakening, blessing and relic come off the setup's slot — the
        // unit's own fields are side flags.
        assert_eq!((joan.blessing_grade, joan.blessing), (6, 4201));
        assert_eq!((joan.relic, joan.relic_rank, joan.relic_level), (59, 5, 15));
        let aura = joan.aura.as_ref().expect("her leader's share is digested");
        assert!((aura["Speed"] - 20.0).abs() < 1e-9, "a percent of her own sheet");
        assert!((aura["CriticalChance"] - 0.1).abs() < 1e-9, "crit adds directly");
        let marichka = d.enemy_setup[1].as_ref().expect("the second enemy");
        assert!(marichka.granted.is_empty() && marichka.pieces.is_empty());
        assert_eq!(
            (marichka.blessing_grade, marichka.relic_level),
            (0, 0),
            "no setup, nothing invented"
        );
        assert!(d.ally_setup.is_empty());
    }

    /// TWO OF ONE CHAMPION are two slots: each ally
    /// keeps her own copy's gear, each enemy her own build — named copies by
    /// id, unnamed ones each a build of their own, never both the first.
    #[test]
    fn twins_keep_a_build_each() {
        let unit = |slot: i64, id: i64, inv: i64| {
            serde_json::json!({
                "slot": slot, "id": id, "name": null, "short_name": null,
                "type_id": 7116, "level": 60, "grade": 6, "ascension": 0,
                "owner_id": 1, "hp": 1.0, "damage_taken": 0.0, "turn_meter": 0.0,
                "inventory_hero_id": inv, "stats": {}, "base_stats": {},
                "skills": [], "status": [], "effects": []
            })
        };
        let build = |ally: bool, inv: i64, set: i64| {
            serde_json::json!({ "ally": ally, "type_id": 7116, "inventory_hero_id": inv,
                "pieces": [{ "slot": 1, "set": set, "rank": 6, "rarity": 4 }] })
        };
        let mut f = fight(serde_json::json!([{
            "turn": 1, "tick": 1, "round": 1, "unix_ms": 1u64,
            "snapshot": { "in_battle": true, "current_round": 1, "current_turn": 1,
                "setup": { "random_seed": 1, "stage_id": 1, "builds": [
                    build(true, 2002, 2), build(true, 2001, 1),
                    build(false, 0, 3), build(false, 0, 4)
                ]},
                "teams": [
                    { "index": 0, "is_player": true,
                      "units": [unit(0, 0, 2001), unit(1, 1, 2002)] },
                    { "index": 1, "is_player": false,
                      "units": [unit(0, 5, 0), unit(1, 6, 0)] }
                ]}
        }]));
        f.ally_gear = vec![nekmo(2001, 0, 4, 111), nekmo(2002, 0, 5, 999)];
        let d = digest_of(&f);
        let gear: Vec<_> = d.ally_gear.iter().map(|g| g.get("1").copied()).collect();
        assert_eq!(gear, [Some(111), Some(999)], "each twin her own copy's gear");
        let set = |s: &Option<crate::fightarchive::UnitSetup>| s.as_ref().map(|s| s.pieces[0].set);
        assert_eq!(d.ally_setup.iter().map(set).collect::<Vec<_>>(), [Some(1), Some(2)]);
        assert_eq!(d.enemy_setup.iter().map(set).collect::<Vec<_>>(), [Some(3), Some(4)]);
        assert_eq!(d.enemy_type_ids, [7116, 7116], "a twin is listed twice");
        assert_eq!(d.enemy_unit_ids, [5, 6]);
    }

    /// A CO-OP BATTLE has the mates' champions on our side. One we own too must
    /// not be given our copy's gear: the fight names a copy that is not ours.
    #[test]
    fn a_mates_champion_takes_nothing_from_our_copy_of_her() {
        let mut f = one_ally(9001, 0);
        f.ally_gear = vec![nekmo(2001, 4, 5, 111)];
        let d = digest_of(&f);
        assert!(d.ally_gear[0].is_empty(), "our copy did not fight");
        assert_eq!(d.ally_setup[0].as_ref().map(|s| s.blessing_grade), Some(0));
    }

    /// A recording made before `InventoryHeroId` was read carries 0, and the
    /// type id is genuinely all there is. The copies are then RANKED — most
    /// empower, then most gear, then the oldest — so the answer is at least
    /// stable and defensible.
    #[test]
    fn without_a_roster_id_the_copies_are_ranked() {
        // EMPOWER FIRST: the likelier champion to be fielded, even though the
        // other copy wears more.
        let mut f = one_ally(0, 0);
        f.ally_gear = vec![nekmo_gear(2001, 0, 4, &[111, 222, 333]), nekmo(2002, 4, 5, 999)];
        assert_eq!(
            digest_of(&f).ally_gear[0].get("1"),
            Some(&999),
            "more empower outranks more gear"
        );

        // THEN GEAR: at equal empower, the fuller build is the more useful
        // thing to restore, and an unworn copy is not the one that fought.
        let mut f = one_ally(0, 0);
        f.ally_gear = vec![nekmo(2001, 2, 4, 111), nekmo_gear(2002, 2, 5, &[999, 888])];
        assert_eq!(
            digest_of(&f).ally_gear[0].get("1"),
            Some(&999),
            "at equal empower the fuller build wins"
        );

        // THEN THE OLDEST: nothing else separates them, so the same fight
        // always resolves the same way rather than on list order.
        let mut f = one_ally(0, 0);
        f.ally_gear = vec![nekmo(2002, 2, 5, 999), nekmo(2001, 2, 4, 111)];
        assert_eq!(
            digest_of(&f).ally_gear[0].get("1"),
            Some(&111),
            "the lowest roster id breaks a tie, whatever the list order"
        );
    }

    /// The copy that fought is CARRIED, not just used for the gear and then
    /// dropped. Seeding reads this instead of deducing a copy from the type
    /// id, which is what let two board slots claim one roster champion.
    #[test]
    fn the_digest_carries_the_copy_that_fought() {
        let f = one_ally(2002, 0);
        let d = digest_of(&f);
        assert_eq!(d.ally_hero_ids, vec![2002], "the roster id the fight named");
        assert_eq!(d.ally_type_ids.len(), d.ally_hero_ids.len(), "parallel to the type ids");

        // A capture whose units carry no roster id says 0 rather than
        // inventing one — the seed reads that as "match by type id instead".
        assert_eq!(digest_of(&one_ally(0, 0)).ally_hero_ids, vec![0], "no id to invent");
    }

    /// The masteries that fired are counted per unit hit, under the champion
    /// whose they are: Giant Slayer off its own damage, Helmsmasher off its
    /// mark. The skill's own hits count for nothing.
    #[test]
    fn a_rows_deltas_count_the_masteries_that_fired() {
        let unit = |id: i64, owner: i64| {
            serde_json::json!({
                "slot": id, "id": id, "name": null, "type_id": 10 + id, "level": 60,
                "grade": 6, "ascension": 0, "owner_id": owner, "hp": 1000.0,
                "damage_taken": 0.0, "turn_meter": 0.0, "stats": {}, "base_stats": {},
                "skills": [], "status": [], "effects": [], "relic_type": 0,
                "empower_level": 0, "blessing_id": 0, "kit_skill_ids": [],
            })
        };
        let hit = |skill: i64, target: i64| {
            serde_json::json!({
                "producer_id": 1, "producer_owner_id": 7, "skill_type_id": skill,
                "target_id": target, "target_owner_id": 8, "damage": 10.0,
                "hit_type": 0, "lethal": false, "tick": false, "turn": 1,
            })
        };
        let fight: super::Fight = serde_json::from_value(serde_json::json!({
            "started_ms": 1,
            "turns": [{
                "turn": 1, "tick": 1, "round": 1, "unix_ms": 0, "actions": [],
                "snapshot": {
                    "in_battle": true, "current_round": 1, "current_turn": 1,
                    "active_hero_id": 1, "active_hero_owner_id": 7,
                    "teams": [
                        { "index": 0, "is_player": true, "units": [unit(1, 7)] },
                        { "index": 1, "is_player": false, "units": [unit(2, 8), unit(3, 8)] },
                    ],
                },
                "events": [{
                    "seq": 1, "unix_ms": 0, "turn": 1, "round": 1, "kind": 0,
                    "producer_id": 1, "producer_owner_id": 7, "target_id": 2,
                    "skill_type_id": 100, "casts": [], "heals": [], "effects": [],
                    "hits": [hit(100, 2), hit(500163, 2), hit(500163, 2), hit(100, 3)],
                    "stamina": [], "deaths": [], "revives": [], "late_deaths": [],
                    "late_revives": [],
                    "procs": [{
                        "producer_id": 1, "producer_owner_id": 7, "skill_type_id": 500162,
                        "target_id": 3, "target_owner_id": 8, "turn": 1,
                    }],
                }],
            }],
        }))
        .expect("a fight");
        let rows = super::history_rows(&fight, 0);
        let deltas = &rows.last().expect("the row").0.deltas;
        let of = |id: i64| deltas.iter().find(|d| d.id == id).expect("a line").procs.clone();
        assert_eq!(of(2), [(500163, 2)]);
        assert_eq!(of(3), [(500162, 1)]);
    }

    /// `row_sites` decides WHICH windows are rows and `history_rows` builds
    /// them; `board_at` trusts the first to agree with the second. They are
    /// two walks over one rule, so this pins them together over the shapes
    /// that made the rule: a hooked fight whose empty windows are dropped, an
    /// unhooked one where every window is a row, and the open window that is
    /// always kept. Let the cheap emptiness test drift from `diff_row`'s and
    /// a click opens the neighbouring move's board.
    #[test]
    fn the_cheap_row_walk_agrees_with_the_built_rows() {
        let dead_flag = &gamelink::surface::surface().battle.hero_state.dead_flag;
        let buffed = |id: i64| {
            serde_json::json!({
                "name": null, "kind": null, "category": null, "type_id": 121,
                "turn_left": 2, "lifetime": 2, "producer_id": id, "skill_type_id": 900,
                "counter": null, "initial_counter": null,
            })
        };
        let unit = |id: i64, hp: f64, tm: f64, taken: f64| {
            serde_json::json!({
                "slot": id, "id": id, "name": null, "type_id": 10 + id, "level": 60,
                "grade": 6, "ascension": 0, "owner_id": 7, "hp": hp, "damage_taken": taken,
                "turn_meter": tm, "stats": {}, "base_stats": {}, "skills": [], "status": [],
                "effects": [], "relic_type": 0, "empower_level": 0, "blessing_id": 0,
                "kit_skill_ids": [],
            })
        };
        // A unit HEALED across the window: HP back up on top of damage the
        // counter already carried, nothing else moved.
        let healed = serde_json::json!({
            "in_battle": true, "current_round": 1, "current_turn": 1,
            "active_hero_id": 1, "active_hero_owner_id": 7,
            "teams": [{ "index": 0, "is_player": true,
                        "units": [unit(1, 1000.0, 0.0, 0.0), unit(2, 600.0, 0.0, 0.0)] }],
        });
        // A THIRD unit on the board that the window before did not carry.
        let arrived = serde_json::json!({
            "in_battle": true, "current_round": 1, "current_turn": 1,
            "active_hero_id": 1, "active_hero_owner_id": 7,
            "teams": [{ "index": 0, "is_player": true, "units": [
                unit(1, 1000.0, 0.0, 0.0), unit(2, 500.0, 0.0, 0.0), unit(3, 800.0, 0.0, 0.0),
            ] }],
        });
        // The same board, one unit now carrying the engine's dead flag:
        // a clan boss reads 0 HP all fight, so death is the FLAG, never the
        // bar — `unit_dead`'s whole reason for existing.
        let died = serde_json::json!({
            "in_battle": true, "current_round": 1, "current_turn": 1,
            "active_hero_id": 1, "active_hero_owner_id": 7,
            "teams": [{ "index": 0, "is_player": true, "units": [
                unit(1, 1000.0, 0.0, 0.0),
                { "slot": 2, "id": 2, "name": null, "type_id": 12, "level": 60,
                  "grade": 6, "ascension": 0, "owner_id": 7, "hp": 500.0,
                  "damage_taken": 0.0, "turn_meter": 0.0, "stats": {}, "base_stats": {},
                  "skills": [], "status": [dead_flag], "effects": [], "relic_type": 0,
                  "empower_level": 0, "blessing_id": 0, "kit_skill_ids": [] },
            ] }],
        });
        // The same board, one unit now carrying a buff: nothing moved, no HP
        // changed — only an effect appeared. Still a row.
        let gained = serde_json::json!({
            "in_battle": true, "current_round": 1, "current_turn": 1,
            "active_hero_id": 1, "active_hero_owner_id": 7,
            "teams": [{ "index": 0, "is_player": true, "units": [
                unit(1, 1000.0, 0.0, 0.0),
                { "slot": 2, "id": 2, "name": null, "type_id": 12, "level": 60,
                  "grade": 6, "ascension": 0, "owner_id": 7, "hp": 500.0,
                  "damage_taken": 0.0, "turn_meter": 0.0, "stats": {}, "base_stats": {},
                  "skills": [], "status": [], "effects": [buffed(1)], "relic_type": 0,
                  "empower_level": 0, "blessing_id": 0, "kit_skill_ids": [] },
            ] }],
        });
        // A window that moved NOTHING but the actor's own bar — the shape the
        // drop exists for: taking a turn is not a row.
        let idle = |active: i64, tm: f64| {
            serde_json::json!({
                "in_battle": true, "current_round": 1, "current_turn": 1,
                "active_hero_id": active, "active_hero_owner_id": 7,
                "teams": [{ "index": 0, "is_player": true,
                            "units": [unit(1, 1000.0, tm, 0.0), unit(2, 500.0, 0.0, 0.0)] }],
            })
        };
        // The same window with a unit hurt: that one IS a row.
        let hurt = serde_json::json!({
            "in_battle": true, "current_round": 1, "current_turn": 1,
            "active_hero_id": 1, "active_hero_owner_id": 7,
            "teams": [{ "index": 0, "is_player": true,
                        "units": [unit(1, 1000.0, 0.0, 0.0), unit(2, 400.0, 0.0, 100.0)] }],
        });
        let event = serde_json::json!({
            "seq": 1, "unix_ms": 0, "turn": 1, "round": 1, "kind": 0,
            "producer_id": 1, "producer_owner_id": 7, "target_id": 2,
            "skill_type_id": 100, "casts": [], "hits": [], "heals": [], "effects": [],
            "stamina": [], "deaths": [], "revives": [], "late_deaths": [],
            "late_revives": [],
        });
        let step = |snapshot: serde_json::Value, events: serde_json::Value| {
            serde_json::json!({ "turn": 1, "tick": 1, "round": 1, "unix_ms": 0u64,
                                "snapshot": snapshot, "actions": [], "events": events })
        };
        let none = || serde_json::json!([]);

        // A LIVE fight grows a step at a time, and the screen appends the rows
        // it has not seen. That only works while row numbering is append-only
        // — so this walks the same fight as it grows and pins that no row a
        // reader already holds ever changes its index or goes away.
        {
            let grown = [
                vec![step(idle(1, 0.0), none())],
                vec![step(idle(1, 0.0), none()), step(idle(1, 0.0), none())],
                vec![
                    step(idle(1, 0.0), none()),
                    step(idle(1, 0.0), none()),
                    step(idle(2, 0.0), serde_json::json!([event])),
                ],
            ];
            let mut prev_rows: Vec<usize> = Vec::new();
            for (n, steps) in grown.iter().enumerate() {
                // A live fight the recorder hooked, which it knows from the
                // start — the flag is what keeps the numbering still while
                // the fight grows into its first captured command.
                let mut f = fight(serde_json::json!(steps));
                f.hooked = Some(true);
                let rows: Vec<usize> = row_sites(&f).iter().map(|(s, _)| *s).collect();
                assert!(
                    rows.len() >= prev_rows.len() && rows.starts_with(&prev_rows),
                    "step {n}: the rows a reader already holds changed — was {prev_rows:?}, now {rows:?}"
                );
                prev_rows = rows;
            }
        }

        let shapes = [
            // Hooked: an idle window between two commands is dropped.
            fight(serde_json::json!([
                step(idle(1, 100.0), none()),
                step(idle(1, 0.0), serde_json::json!([event])),
                step(idle(2, 100.0), none()),
                step(idle(2, 0.0), serde_json::json!([event])),
            ])),
            // Hooked, but the quiet window HURT someone: kept, not dropped.
            // Same bars either side, so the damage is the only signal.
            fight(serde_json::json!([
                step(idle(1, 0.0), none()),
                step(hurt.clone(), none()),
                step(idle(2, 0.0), serde_json::json!([event])),
            ])),
            // Hooked, and the quiet window only handed out a BUFF: no HP, no
            // bar, no death — an effect alone keeps the row. The window
            // before it stands on the SAME bars, so the buff is the only
            // thing that changed and the row lives or dies by it.
            fight(serde_json::json!([
                step(idle(1, 0.0), none()),
                step(gained, none()),
                step(idle(2, 0.0), serde_json::json!([event])),
            ])),
            // Hooked, and the quiet window is where someone was HEALED.
            fight(serde_json::json!([
                step(hurt.clone(), none()),
                step(healed, none()),
                step(idle(2, 0.0), serde_json::json!([event])),
            ])),
            // Hooked, and the quiet window is where someone DIED — a tick
            // finished them between two commands. Same bars, same HP: the
            // engine's dead flag is the only signal.
            fight(serde_json::json!([
                step(idle(1, 0.0), none()),
                step(died, none()),
                step(idle(2, 0.0), serde_json::json!([event])),
            ])),
            // Hooked, and the quiet window is where a head GREW BACK and
            // nothing else moved. Today that row is DROPPED: the emptiness
            // test does not look at `arrived`, so the regrowth goes unsaid.
            // This shape pins the two walks to each other, not to what the
            // list ought to show — see the note in `window_moved`.
            fight(serde_json::json!([
                step(idle(1, 0.0), none()),
                step(arrived, none()),
                step(idle(2, 0.0), serde_json::json!([event])),
            ])),
            // Never hooked: every window is a row, empty ones included.
            fight(serde_json::json!([
                step(idle(1, 100.0), none()),
                step(idle(1, 0.0), none()),
                step(idle(2, 100.0), none()),
            ])),
            // One window only: the open boundary is always kept.
            fight(serde_json::json!([step(idle(1, 100.0), none())])),
        ];

        for (n, f) in shapes.iter().enumerate() {
            // The invariant the refactor rests on: the CHEAP emptiness test
            // answers exactly what building the row and looking at it would.
            // `row_sites` is the only caller, so nothing else can catch a
            // drift here — compare it against `diff_row` itself, window by
            // window, or the two silently agree on the wrong answer.
            let mut prev: Option<&RecordedTurn> = None;
            for (i, t) in f.steps().enumerate() {
                // Only the windows whose emptiness DECIDES anything: the
                // opening boundary and the open window are kept whatever the
                // test says, so a disagreement there changes no row.
                if !t.events.is_empty() || i == 0 {
                    prev = Some(t);
                    continue;
                }
                let cur = units_of(&t.snapshot);
                let before: Vec<(bool, autopilot::battle::UnitView)> =
                    prev.map(|p| units_of(&p.snapshot)).unwrap_or_default();
                let row = super::diff_row(&super::Window {
                    snapshot_index: i,
                    t,
                    prev,
                    cur: &cur,
                    before: &before,
                });
                let built_empty = row.skill_type_id == 0
                    && row.deltas.is_empty()
                    && row.applied.is_empty()
                    && row.expired.is_empty()
                    && row.deaths.is_empty();
                let cheap_empty = t.actions.is_empty() && !super::window_moved(f, i);
                assert_eq!(
                    cheap_empty, built_empty,
                    "shape {n}, window {i}: the cheap emptiness test and `diff_row` disagree"
                );
                prev = Some(t);
            }

            let built: Vec<usize> =
                history_rows(f, 0).iter().map(|(r, _)| r.snapshot_index).collect();
            let cheap: Vec<usize> = row_sites(f).iter().map(|(s, _)| *s).collect();
            assert_eq!(cheap, built, "shape {n}: the two walks disagree on the rows");
            for (i, want) in built.iter().enumerate() {
                let got = board_at(f, i).expect("a board for every row");
                let snap = &f.step(want.saturating_sub(1)).expect("the row's step").snapshot;
                assert_eq!(
                    got.active_hero_id, snap.active_hero_id,
                    "shape {n}: row {i} opened the wrong window's board"
                );
            }
            let end = board_at(f, built.len()).expect("the end's board");
            let last = &f.steps().last().expect("a step").snapshot;
            assert_eq!(end.active_hero_id, last.active_hero_id, "shape {n}: the end");
            assert!(board_at(f, built.len() + 1).is_none(), "shape {n}: a row past the end");
        }

        // `from` skips the windows before it without building their rows, and
        // must answer exactly the tail of the whole list: same rows, same
        // numbers, the command-before and the trial patch carried across the
        // skip. Two commands share a window so `from` can land mid-window.
        let mut done = step(idle(2, 0.0), serde_json::json!([event, event]));
        done["trials_done"] = serde_json::json!([5]);
        let long = fight(serde_json::json!([
            step(idle(1, 100.0), none()),
            step(idle(1, 0.0), serde_json::json!([event])),
            step(hurt.clone(), none()),
            done,
            step(idle(1, 100.0), none()),
            step(idle(1, 0.0), serde_json::json!([event, event])),
            step(idle(2, 0.0), serde_json::json!([event])),
        ]));
        let json =
            |rows: Vec<(super::HistoryEntry, Option<&autopilot::battle_events::BattleEvent>)>| {
                rows.into_iter().map(|(r, _)| serde_json::to_value(r).unwrap()).collect::<Vec<_>>()
            };
        let whole = json(history_rows(&long, 0));
        assert!(whole.len() >= 6, "the fixture holds rows to skip: {}", whole.len());
        for (i, r) in whole.iter().enumerate() {
            assert_eq!(r["index"], serde_json::json!(i), "row {i} numbered");
        }
        for from in [0, 1, 2, 3, 4, whole.len() - 1, whole.len(), whole.len() + 3] {
            let tail = json(history_rows(&long, from));
            assert_eq!(tail, whole.get(from..).unwrap_or(&[]), "from {from}");
        }
    }

    /// A row's board is the one its turn STARTS on: the poll snapshot its
    /// window opened on, or — for the second command of one window (an extra
    /// turn), which no poll saw start — the engine's own, off the command
    /// before it. One past the last row is the end.
    #[test]
    fn a_rows_board_is_the_one_its_turn_starts_on() {
        let unit = |id: i64, hp: f64| {
            serde_json::json!({
                "slot": id, "id": id, "name": null, "type_id": 10 + id, "level": 60,
                "grade": 6, "ascension": 0, "owner_id": 7, "hp": hp, "damage_taken": 0.0,
                "turn_meter": 0.0, "stats": {}, "base_stats": {},
                "skills": [{ "name": null, "type_id": 100, "cooldown": 0, "max_cooldown": 4,
                             "level": 1, "rank": 1, "priority": 0, "is_starter": false,
                             "disabled": false }],
                "status": [],
                "effects": [{ "name": null, "kind": null, "category": null, "type_id": 121,
                              "turn_left": 3, "lifetime": 3, "producer_id": 9,
                              "skill_type_id": 900, "counter": 5, "initial_counter": 5 }],
                "relic_type": 0, "empower_level": 0, "blessing_id": 0, "kit_skill_ids": [],
            })
        };
        let snapshot = |active: i64, hp: f64| {
            serde_json::json!({
                "in_battle": true, "current_round": 1, "current_turn": 2,
                "active_hero_id": active, "active_hero_owner_id": 7,
                "teams": [{ "index": 0, "is_player": true, "units": [unit(1, hp), unit(2, 500.0)] }],
            })
        };
        let event = |producer: i64, key: &str, board: serde_json::Value| {
            let mut e = serde_json::json!({
                "seq": producer, "unix_ms": 0, "turn": producer, "round": 1, "kind": 0,
                "producer_id": producer, "producer_owner_id": 7, "target_id": 2,
                "skill_type_id": 100, "casts": [], "hits": [], "heals": [], "effects": [],
                "stamina": [], "deaths": [], "revives": [], "late_deaths": [],
                "late_revives": [],
            });
            e[key] = board;
            e
        };
        // The engine's effect names no producer and no stacks; the window's
        // effect of the same type carries both.
        let effect = |producer: i64, counter: Option<i64>, turn_left: i64| {
            serde_json::json!({
                "name": null, "kind": null, "category": null, "type_id": 121,
                "turn_left": turn_left, "lifetime": 0, "producer_id": producer,
                "skill_type_id": 0, "counter": counter, "initial_counter": counter,
            })
        };
        let engine_board = serde_json::json!({
            "turn": 2, "active_hero_id": 2, "active_hero_owner_id": 7,
            "units": [{
                "id": 1, "owner_id": 7, "hp": 750.0, "damage_taken": 250.0,
                "destroyed_hp": 0.0, "turn_meter": 12.5, "turn_count": 1, "dead": true,
                "stats": {}, "effects": [effect(0, None, 2)], "cooldowns": [[100, 3, 4]],
            }],
        });
        let fight_of = |key: &str, board: &serde_json::Value| {
            fight(serde_json::json!([
                { "turn": 1, "tick": 1, "round": 1, "unix_ms": 0u64,
                  "snapshot": snapshot(1, 1000.0), "actions": [], "events": [] },
                { "turn": 3, "tick": 2, "round": 1, "unix_ms": 0u64,
                  "snapshot": snapshot(2, 600.0), "actions": [],
                  "events": [event(1, key, board.clone()), event(2, key, serde_json::Value::Null)] },
            ]))
        };
        let f = fight_of("next", &engine_board);
        let dead = &gamelink::surface::surface().battle.hero_state.dead_flag;

        // Row 0 is the opening boundary; rows 1 and 2 are the window's commands.
        let first = board_at(&f, 1).expect("row 1");
        assert_eq!(first.active_hero_id, 1, "its own unit is up");
        assert_eq!(first.teams[0].units[0].hp, 1000.0, "nothing of its move landed");

        let second = board_at(&f, 2).expect("row 2");
        assert_eq!((second.active_hero_id, second.current_turn), (2, 2));
        let u1 = &second.teams[0].units[0];
        assert_eq!((u1.hp, u1.damage_taken, u1.turn_meter, u1.turn_count), (750.0, 250.0, 12.5, 1));
        assert!(u1.status.contains(dead), "the engine's dead flag lands on the status");
        let e = &u1.effects[0];
        assert_eq!((e.turn_left, e.producer_id, e.skill_type_id, e.counter), (2, 9, 900, Some(5)));
        assert_eq!((u1.skills[0].cooldown, u1.skills[0].max_cooldown), (3, 4));
        assert_eq!(
            second.teams[0].units[1].hp, 500.0,
            "a unit the board does not name is left as polled"
        );

        // No board on the last event: the end is the last snapshot.
        let end = board_at(&f, 3).expect("the end");
        assert_eq!(end.teams[0].units[0].hp, 600.0);
        assert!(board_at(&f, 4).is_none());

        // No board recorded inside the window: its snapshot, the row's unit up.
        let bare = board_at(&fight_of("next", &serde_json::Value::Null), 2).expect("row 2");
        assert_eq!((bare.active_hero_id, bare.current_turn), (2, 2));
        assert_eq!(bare.teams[0].units[0].hp, 600.0);
    }

    /// A past turn's counters and destroyed stats: the poll its window opened
    /// on, plus what every command before the row recorded — two commands of
    /// one window, a stat change that destroyed nothing, a round that gives
    /// the stat back while the counter lives on, a unit the poll never saw.
    /// An old recording has neither, and stays that way.
    #[test]
    fn a_rows_board_has_its_turns_counters_and_destroyed_stats() {
        let unit = |id: i64, new: bool| {
            let mut u = serde_json::json!({
                "slot": id, "id": id, "name": null, "type_id": 10 + id, "level": 60,
                "grade": 6, "ascension": 0, "owner_id": 7, "hp": 100.0, "damage_taken": 0.0,
                "turn_meter": 0.0, "stats": {}, "base_stats": { "Defence": 1000.0 },
                "skills": [], "status": [], "effects": [], "relic_type": 0,
                "empower_level": 0, "blessing_id": 0, "kit_skill_ids": [],
            });
            if new {
                u["counters"] = serde_json::json!({ "1": 3.0 });
                u["destroyed_stats"] = serde_json::json!({ "Defence": 100.0 });
            }
            u
        };
        let step =
            |turn: i64, round: i64, units: Vec<serde_json::Value>, events: serde_json::Value| {
                serde_json::json!({
                    "turn": turn, "tick": turn, "round": round, "unix_ms": 0u64, "actions": [],
                    "events": events,
                    "snapshot": {
                        "in_battle": true, "current_round": round, "current_turn": turn,
                        "active_hero_id": 1, "active_hero_owner_id": 7,
                        "teams": [{ "index": 0, "is_player": true, "units": units }],
                    },
                })
            };
        // Harima's A1 destroys DEF; any other effect only moved the stat.
        let destroys = crate::damage::corpus().by_id[&49002]
            .effects
            .iter()
            .find(|e| e.kind == "DestroyStats")
            .expect("a DEF destroying effect")
            .id;
        let event = |turn: i64, round: i64, id: i64, counter: f64, effect: i64| {
            serde_json::json!({
                "seq": turn, "unix_ms": 0, "turn": turn, "round": round, "kind": 0,
                "producer_id": 1, "producer_owner_id": 7, "target_id": 2, "skill_type_id": 100,
                "casts": [{ "producer_id": 1, "producer_owner_id": 7, "skill_type_id": 100,
                            "target_id": 2, "target_owner_id": 7, "turn": turn }],
                "hits": [], "heals": [], "effects": [], "stamina": [],
                "deaths": [], "revives": [], "late_deaths": [], "late_revives": [],
                "counters": [{ "owner_id": 7, "id": id, "counter_id": 1, "value": counter,
                               "turn": turn, "round": round }],
                "stat_losses": [{ "owner_id": 7, "id": id, "effect_id": effect,
                                  "points": { "Defence": 50.0 }, "turn": turn, "round": round }],
            })
        };
        let events = serde_json::json!([
            event(5, 1, 1, 4.0, destroys),
            event(6, 1, 1, 5.0, 1),
            event(7, 2, 3, 1.0, destroys),
            event(8, 2, 1, 0.0, destroys),
        ]);
        let f = |new: bool| {
            fight(serde_json::json!([
                step(5, 1, vec![unit(1, new)], serde_json::json!([])),
                step(9, 2, vec![unit(1, new), unit(3, new)], events.clone()),
            ]))
        };
        let read = |f: &Fight, row: usize, id: i64| {
            let b = board_at(f, row).expect("a board");
            let u = b.teams[0].units.iter().find(|u| u.id == id).cloned();
            u.map(|u| {
                (
                    u.counters.map(|c| c.get(&1).copied().unwrap_or(0.0)),
                    u.destroyed_stats.map(|d| d.get("Defence").copied().unwrap_or(0.0)),
                )
            })
        };
        let now = f(true);
        // Row 0 opens the fight; rows 1 to 4 are the window's commands.
        assert_eq!(read(&now, 1, 1), Some((Some(3.0), Some(100.0))), "as polled");
        assert_eq!(read(&now, 2, 1), Some((Some(4.0), Some(150.0))), "after one command");
        assert_eq!(read(&now, 3, 1), Some((Some(5.0), Some(0.0))), "the round gave it back");
        assert_eq!(read(&now, 4, 1), Some((Some(5.0), Some(0.0))));
        assert_eq!(read(&now, 4, 3), Some((Some(1.0), Some(50.0))), "new this round");
        let old = f(false);
        for row in 0..=5 {
            assert_eq!(read(&old, row, 1), Some((None, None)), "row {row} of an old recording");
        }
        assert!(!serde_json::to_string(&board_at(&old, 1)).unwrap().contains("skill_counters"));
    }

    /// What a card is told: a counter on the skill that keeps it, a shared one
    /// only where it counts, and a destroyed stat with who can do it.
    #[test]
    fn a_board_names_its_counters_and_who_destroys_a_stat() {
        let unit = |owner: i64, id: i64, type_id: i64, skills: &[i64], extra: serde_json::Value| {
            let skills: Vec<_> = skills
                .iter()
                .map(|s| {
                    serde_json::json!({ "name": null, "type_id": s, "cooldown": 0,
                        "max_cooldown": 0, "level": 1, "rank": 1, "priority": 0,
                        "is_starter": false, "disabled": false })
                })
                .collect();
            let mut u = serde_json::json!({
                "slot": id, "id": id, "name": null, "type_id": type_id, "level": 60, "grade": 6,
                "ascension": 0, "owner_id": owner, "hp": 100.0, "damage_taken": 0.0,
                "turn_meter": 0.0, "stats": {}, "base_stats": { "Defence": 1000.0 },
                "skills": skills, "status": [], "effects": [], "counters": {},
            });
            u.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
            u
        };
        // One side: a counting kit skill and Cruelty at rank 6. The other: a
        // boss that lost DEF, with the shared counter of the first side on it.
        let mut snap: autopilot::battle::BattleSnapshot =
            serde_json::from_value(serde_json::json!({
                "in_battle": true, "current_round": 1, "current_turn": 1, "active_hero_id": 1,
                "teams": [
                    { "index": 0, "is_player": true, "units": [
                        unit(7, 1, 4906, &[49002, 91402, 600040], serde_json::json!({})),
                    ]},
                    { "index": 1, "is_player": false, "units": [
                        unit(8, 1, 22106, &[], serde_json::json!({
                            "counters": { "-3": 2.0, "-104": 5.0 },
                            "destroyed_stats": { "Defence": 150.0 } })),
                    ]},
                ],
            }))
            .unwrap();
        let builds: Vec<autopilot::battle::SlotBuildView> = serde_json::from_value(
            serde_json::json!([{ "ally": true, "type_id": 4906, "pieces": [], "ascend_grade": 6 }]),
        )
        .unwrap();
        super::trackers::decorate(&mut snap, &builds, super::damage::corpus());
        let (ours, boss) = (&snap.teams[0].units[0], &snap.teams[1].units[0]);
        let own = ours.skill_counters.as_ref().unwrap();
        assert!(own.iter().any(|c| (c.skill_type_id, c.value, c.limit) == (49002, 0.0, 20.0)));
        assert_eq!(ours.lost_stats, None, "not read is not nothing lost");
        let shared = boss.skill_counters.as_ref().unwrap();
        assert_eq!(shared.len(), 1, "the engine's own counter is nobody's business");
        assert_eq!((shared[0].skill_type_id, shared[0].value), (91402, 2.0));
        let lost = &boss.lost_stats.as_ref().unwrap()[0];
        assert_eq!((lost.stat.as_str(), lost.percent), ("Defence", Some(15.0)));
        let by: Vec<_> = lost.sources.iter().map(|s| (s.skill_type_id, s.limit)).collect();
        assert_eq!(by, [(49002, Some(0.3)), (600040, Some(0.2))]);
    }

    /// A hidden helper's counter stands on the passive that reads it, and the
    /// MAX HP her counters added is named with every skill that adds it.
    #[test]
    fn a_helpers_counter_shows_on_its_passive_and_the_hp_it_grew() {
        let skills: Vec<_> = [105101, 105104, 105105, 4000025]
            .iter()
            .map(|s| {
                serde_json::json!({ "name": null, "type_id": s, "cooldown": 0,
                    "max_cooldown": 0, "level": 1, "rank": 1, "priority": 0,
                    "is_starter": false, "disabled": false })
            })
            .collect();
        let mut snap: autopilot::battle::BattleSnapshot =
            serde_json::from_value(serde_json::json!({
                "in_battle": true, "current_round": 1, "current_turn": 1, "active_hero_id": 1,
                "teams": [{ "index": 0, "is_player": true, "units": [{
                    "slot": 1, "id": 1, "name": null, "type_id": 10516, "level": 60, "grade": 6,
                    "ascension": 0, "owner_id": 7, "hp": 100.0, "damage_taken": 0.0,
                    "turn_meter": 0.0, "stats": {}, "base_stats": { "Health": 70000.0 },
                    "skills": skills, "status": [], "effects": [],
                    "kit_skill_ids": [105101, 105104],
                    "counters": { "1": 4.0, "-204": 3.0 },
                }]}],
            }))
            .unwrap();
        super::trackers::decorate(&mut snap, &[], super::damage::corpus());
        let u = &snap.teams[0].units[0];
        let shown: Vec<_> = u
            .skill_counters
            .as_ref()
            .unwrap()
            .iter()
            .map(|c| (c.skill_type_id, c.value, c.limit))
            .collect();
        assert_eq!(shown, [(105104, 4.0, 20.0), (4000025, 3.0, 10.0)]);
        let grown = u.grown_stats.as_ref().unwrap();
        assert_eq!(grown.len(), 1);
        // 5% a hit four times, and 1% a heal three times, of the base 70,000.
        assert_eq!(grown[0].stat, "Health");
        assert!((grown[0].points - 16_100.0).abs() < 1e-6);
        assert!((grown[0].percent.unwrap() - 23.0).abs() < 1e-9);
        let by: Vec<_> = grown[0].sources.iter().map(|s| (s.skill_type_id, s.limit)).collect();
        assert_eq!(by, [(105104, Some(20.0)), (4000025, Some(10.0))]);
    }

    /// MIGRATION `board`: the board a command left becomes the one
    /// the next command of its window starts on, that command's unit up and
    /// its turn counted; the window's last one goes.
    #[test]
    fn a_fight_archived_with_the_board_a_command_left_starts_the_next_turn_on_it() {
        let board = |active: i64, turns: i64| {
            serde_json::json!({
                "turn": active, "active_hero_id": active, "active_hero_owner_id": 7,
                "units": [{ "id": 2, "owner_id": 7, "hp": 750.0, "turn_count": turns }],
            })
        };
        let event = |id: i64, board: serde_json::Value| {
            serde_json::json!({ "turn": id, "producer_id": id, "producer_owner_id": 7,
                                "board": board })
        };
        let mut raw = serde_json::json!({ "turns": [
            { "events": [event(1, board(1, 4)), event(2, board(2, 5))] },
        ] });
        super::board_left_becomes_board_next(&mut raw);
        let events = &raw["turns"][0]["events"];
        assert_eq!(events[0]["next"], board(2, 5));
        assert!(events[0].get("board").is_none() && events[1].get("board").is_none());
        assert!(events[1].get("next").is_none());
        let live = raw.clone();
        super::board_left_becomes_board_next(&mut raw);
        assert_eq!(raw, live, "the live shape passes through");
    }

    /// A hit is credited to its producer by (owner, id): instance ids repeat
    /// across the two sides, and by id alone the enemy's hit went to the
    /// champion of ours that shares its id. Ids here are made up.
    #[test]
    fn a_hit_is_credited_to_its_producers_side_not_to_a_namesake() {
        let unit = |id: i64, owner: i64| {
            serde_json::json!({
                "slot": id, "id": id, "name": null, "type_id": 10 + owner, "level": 60,
                "grade": 6, "ascension": 0, "owner_id": owner, "hp": 1000.0, "damage_taken": 0.0,
                "turn_meter": 0.0, "turn_count": 1, "stats": {}, "base_stats": {},
                "skills": [], "status": [], "effects": [],
                "relic_type": 0, "empower_level": 0, "blessing_id": 0, "kit_skill_ids": [],
            })
        };
        let snapshot = serde_json::json!({
            "in_battle": true, "current_round": 1, "current_turn": 2,
            "active_hero_id": 1, "active_hero_owner_id": 9,
            "teams": [
                { "index": 0, "is_player": true, "units": [unit(1, 7)] },
                { "index": 1, "is_player": false, "units": [unit(1, 9)] },
            ],
        });
        // The enemy (owner 9, id 1) hits our champion (owner 7, id 1).
        let event = serde_json::json!({
            "seq": 1, "unix_ms": 0, "turn": 1, "round": 1, "kind": 0,
            "producer_id": 1, "producer_owner_id": 9, "target_id": 1, "target_owner_id": 7,
            "skill_type_id": 100, "casts": [],
            "hits": [{ "producer_id": 1, "producer_owner_id": 9, "skill_type_id": 100,
                       "target_id": 1, "target_owner_id": 7, "damage": 300.0,
                       "hit_type": 0, "lethal": false, "tick": false, "turn": 1 }],
            "heals": [], "effects": [], "stamina": [], "deaths": [], "revives": [],
            "late_deaths": [], "late_revives": [],
        });
        let f = fight(serde_json::json!([
            { "turn": 1, "tick": 1, "round": 1, "unix_ms": 0u64,
              "snapshot": snapshot.clone(), "actions": [], "events": [] },
            { "turn": 2, "tick": 2, "round": 1, "unix_ms": 0u64,
              "snapshot": snapshot, "actions": [], "events": [event] },
        ]));
        let rows = history_rows(&f, 0);
        let (row, _) = rows.last().expect("the command's row");
        let dealt = |owner: i64| {
            row.credits
                .iter()
                .filter(|c| c.owner_id == owner && c.id == 1)
                .map(|c| c.dealt)
                .sum::<f64>()
        };
        assert_eq!(dealt(9), 300.0, "the enemy dealt it");
        assert_eq!(dealt(7), 0.0, "not our champion who shares its id");
    }

    /// A row says which turn of ITS OWN the actor took. The engine counts a
    /// turn as it starts, so the board the window OPENED on holds the number;
    /// the closing board already reads one more when the same unit is up
    /// again (an extra turn), and must not be the one read.
    #[test]
    fn a_rows_actor_turn_is_read_off_the_board_the_window_opened_on() {
        let unit = |id: i64, turns: i64| {
            serde_json::json!({
                "slot": id, "id": id, "name": null, "type_id": 10 + id, "level": 60,
                "grade": 6, "ascension": 0, "owner_id": 7, "hp": 1000.0, "damage_taken": 0.0,
                "turn_meter": 0.0, "turn_count": turns, "stats": {}, "base_stats": {},
                "skills": [], "status": [], "effects": [],
                "relic_type": 0, "empower_level": 0, "blessing_id": 0, "kit_skill_ids": [],
            })
        };
        let snapshot = |turns: i64| {
            serde_json::json!({
                "in_battle": true, "current_round": 1, "current_turn": 2,
                "active_hero_id": 1, "active_hero_owner_id": 7,
                "teams": [{ "index": 0, "is_player": true, "units": [unit(1, turns), unit(2, 5)] }],
            })
        };
        let event = serde_json::json!({
            "seq": 1, "unix_ms": 0, "turn": 1, "round": 1, "kind": 0,
            "producer_id": 1, "producer_owner_id": 7, "target_id": 2,
            "skill_type_id": 100, "casts": [], "hits": [], "heals": [], "effects": [],
            "stamina": [], "deaths": [], "revives": [], "late_deaths": [],
            "late_revives": [],
        });
        // Unit 1 opens the window on its third turn and is up again as it
        // closes: the closing board reads four.
        let f = fight(serde_json::json!([
            { "turn": 1, "tick": 1, "round": 1, "unix_ms": 0u64,
              "snapshot": snapshot(3), "actions": [], "events": [] },
            { "turn": 2, "tick": 2, "round": 1, "unix_ms": 0u64,
              "snapshot": snapshot(4), "actions": [], "events": [event.clone()] },
        ]));
        let rows = history_rows(&f, 0);
        let (row, _) = rows.last().expect("the command's row");
        assert_eq!((row.actor_id, row.actor_turn), (1, 3));

        // The second command of a window is read off the board the first led
        // to, and says apart what ran before its unit could choose: a tick
        // the first logged on turn 2.
        let mut led = event.clone();
        led["next"] = serde_json::json!({
            "turn": 1, "active_hero_id": 1, "active_hero_owner_id": 7,
            "units": [{
                "id": 1, "owner_id": 7, "hp": 1000.0, "damage_taken": 0.0,
                "destroyed_hp": 0.0, "turn_meter": 0.0, "turn_count": 9, "dead": false,
                "stats": {}, "effects": [], "cooldowns": [],
            }],
        });
        led["hits"] = serde_json::json!([{
            "producer_id": 2, "producer_owner_id": 7, "skill_type_id": 0, "target_id": 1,
            "target_owner_id": 7, "damage": 40.0, "hit_type": 0, "lethal": false,
            "tick": true, "turn": 2,
        }]);
        let mut again = event.clone();
        again["turn"] = 2.into();
        let f = fight(serde_json::json!([
            { "turn": 1, "tick": 1, "round": 1, "unix_ms": 0u64,
              "snapshot": snapshot(3), "actions": [], "events": [] },
            { "turn": 3, "tick": 2, "round": 1, "unix_ms": 0u64,
              "snapshot": snapshot(4), "actions": [], "events": [led, again] },
        ]));
        let two = history_rows(&f, 0);
        let (last, _) = two.last().expect("the second command");
        assert_eq!(last.actor_turn, 9);
        let opening = last.opening.as_ref().expect("the tick ran before the choice");
        assert_eq!((opening.credits[0].dealt, opening.skill_type_id), (40.0, 0));
        assert!(two[1].0.opening.is_none(), "nothing ran before the first");
        // The opening boundary is nobody's turn.
        assert_eq!(rows[0].0.actor_turn, 0, "the opening row has no actor");
    }

    /// The enemy's possible answers to a move: the AI's own skill on
    /// each other living target, then each other skill on every target it may
    /// be aimed at — an area hit once. The search ahead keeps one target a skill.
    #[test]
    fn replies_try_every_target_of_a_single_target_hit() {
        use autopilot::battle_shadow::{ShadowBoard, ShadowUnit};
        // Corpus skills: 101 hits its target, 201 hits all enemies.
        const ONE: i64 = 101;
        const ALL: i64 = 201;
        let unit = |id: i64, is_player: bool, dead: bool| ShadowUnit {
            id,
            owner_id: if is_player { 7 } else { 8 },
            type_id: 10 + id,
            is_player,
            dead,
            devoured: false,
            turn_count: 0,
            path: String::new(),
        };
        let up = unit(5, false, false);
        let board = ShadowBoard {
            turn: 3,
            finished: false,
            winner: None,
            active_id: 5,
            units: vec![
                unit(1, true, false),
                unit(2, true, false),
                unit(3, true, false),
                unit(4, true, true),
                up.clone(),
            ],
        };
        let skill = |id: i64| {
            serde_json::json!({
                "name": null, "type_id": id, "cooldown": 0, "max_cooldown": 3, "level": 1, "rank": 1
            })
        };
        let snap: autopilot::battle::BattleSnapshot = serde_json::from_value(serde_json::json!({
            "in_battle": true, "current_round": 1, "current_turn": 3,
            "teams": [{ "index": 1, "is_player": false, "units": [{
                "slot": 0, "id": 5, "name": null, "short_name": null, "type_id": 15,
                "level": 60, "grade": 6, "ascension": 0, "owner_id": 8, "hp": 1.0,
                "damage_taken": 0.0, "turn_meter": 0.0, "stats": {}, "base_stats": {},
                "skills": [skill(ONE), skill(ALL)], "kit_skill_ids": [ONE, ALL],
                "status": [], "effects": []
            }]}]
        }))
        .expect("a snapshot");
        // The AI cast the single-target hit on unit 2.
        let said: autopilot::battle_events::BattleEvent =
            serde_json::from_value(serde_json::json!({
                "seq": 1, "unix_ms": 0, "turn": 3, "round": 1, "kind": 0,
                "producer_id": 5, "producer_owner_id": 8, "target_id": 2, "target_owner_id": 7,
                "skill_type_id": ONE, "casts": [], "hits": [], "heals": [], "effects": [],
                "stamina": [], "deaths": [], "revives": [],
            }))
            .expect("an event");
        let picks = |every: bool| {
            super::replies_for(&up, &snap, &board, Some(&said), 3, every)
                .iter()
                .map(|p| (p.skill_type_id, p.target_id))
                .collect::<Vec<_>>()
        };
        assert_eq!(
            picks(true),
            vec![(ONE, 1), (ONE, 3), (ALL, 2)],
            "the AI's hit on the other living targets, the area hit once, aimed where the AI aimed"
        );
        assert_eq!(picks(false), vec![(ALL, 2)], "the search ahead: one target a skill");

        // Our side's guards: `(unit, family)` each.
        let guarded = |on: &[(i64, &str)]| {
            let ours: Vec<_> = on
                .iter()
                .map(|(id, family)| {
                    serde_json::json!({
                        "slot": 0, "id": id, "name": null, "short_name": null, "type_id": 10 + id,
                        "level": 60, "grade": 6, "ascension": 0, "owner_id": 7, "hp": 1.0,
                        "damage_taken": 0.0, "turn_meter": 0.0, "stats": {}, "base_stats": {},
                        "skills": [], "status": [],
                        "effects": [{ "name": null, "kind": family, "type_id": 1,
                            "turn_left": 1, "lifetime": 1, "producer_id": 1, "skill_type_id": 1 }]
                    })
                })
                .collect();
            let mut with = serde_json::to_value(&snap).expect("a snapshot");
            with["teams"].as_array_mut().expect("teams").push(serde_json::json!({
                "index": 0, "is_player": true, "units": ours
            }));
            let snap = serde_json::from_value(with).expect("a snapshot");
            super::replies_for(&up, &snap, &board, Some(&said), 3, true)
                .iter()
                .map(|p| (p.skill_type_id, p.target_id))
                .collect::<Vec<_>>()
        };
        let hs = &gamelink::surface::surface().battle.hero_state;
        assert_eq!(
            guarded(&[(1, &hs.veil_family)]),
            vec![(ONE, 3), (ALL, 2)],
            "nobody aims at a veiled unit while another stands open"
        );
        assert_eq!(
            guarded(&[(3, &hs.taunt_family), (1, &hs.veil_family)]),
            vec![(ONE, 3), (ALL, 3)],
            "Taunt draws every aim"
        );
    }

    /// A row PLAYED AHEAD takes its own turn from the ENGINE's count for the unit that was
    /// up, read off the board the step was played from — so a turn the engine
    /// played by itself (a provoked unit's forced attack, a frozen unit's
    /// lost turn) is counted although no command ever showed it.
    #[test]
    fn a_roll_outs_row_reads_the_engines_own_turn_count() {
        use autopilot::battle_shadow::{Moved, ShadowBoard, ShadowUnit};
        let unit = |id: i64, is_player: bool, turn_count: i64| ShadowUnit {
            id,
            owner_id: if is_player { 7 } else { 8 },
            type_id: 10 + id,
            is_player,
            dead: false,
            devoured: false,
            turn_count,
            path: String::new(),
        };
        // Who is up, and the two units' own counts on that board.
        let board = |active_id: i64, ours: i64, boss: i64| ShadowBoard {
            turn: 1,
            finished: false,
            winner: None,
            active_id,
            units: vec![unit(1, true, ours), unit(5, false, boss)],
        };
        let event: autopilot::battle_events::BattleEvent =
            serde_json::from_value(serde_json::json!({
                "seq": 1, "unix_ms": 0, "turn": 1, "round": 1, "kind": 0,
                "producer_id": 1, "producer_owner_id": 7, "target_id": 5,
                "skill_type_id": 100, "casts": [], "hits": [], "heals": [], "effects": [],
                "stamina": [], "deaths": [], "revives": [], "late_deaths": [],
                "late_revives": [],
            }))
            .expect("an event");
        // Ours is up on its 4th turn as the play-ahead begins; the boss has
        // had 2. Ours provokes: the boss's 3rd turn is FORCED, inside that
        // command, so when the boss is next up for a command it is on its
        // 4th — the row a counted "2 + 1" used to call its 3rd.
        let mut run = super::Rollout {
            last: board(1, 4, 2),
            events: Vec::new(),
            marks: Vec::new(),
            walked: Vec::new(),
            turns: Vec::new(),
            trials_now: Vec::new(),
            trials_done: Vec::new(),
            stash: None,
        };
        // One trial walks 0 -> 2 -> 2 -> 5: each row keeps its own step.
        let trial = |progress: f64| autopilot::battle::TrialView {
            id: 9,
            started: true,
            progress,
            target: 10.0,
            based_on_damage: false,
            completed_on_turn: None,
        };
        for (next, p) in [(board(5, 4, 4), 2.0), (board(1, 5, 4), 2.0), (board(5, 5, 5), 5.0)] {
            run.moved(Moved { took: true, board: next, trials: vec![trial(p)], reheld: false });
            run.landed(Some(event.clone()));
        }
        assert_eq!(run.turns, vec![4, 4, 5]);
        assert_eq!(run.walked, vec![vec![(9, 2.0)], vec![], vec![(9, 3.0)]]);
    }

    /// An ally attack's hits are the ALLY's, a passive's effects the
    /// passive's owner's: the engine names the producer on each result, and
    /// the row keeps that name on every delta and effect change rather than
    /// folding it all onto whose turn it was.
    #[test]
    fn a_rows_movement_is_credited_to_who_did_it() {
        let unit = |id: i64| {
            serde_json::json!({
                "slot": id, "id": id, "name": format!("u{id}"), "type_id": 10 + id,
                "level": 60, "grade": 6, "ascension": 0, "owner_id": 7, "hp": 1000.0,
                "damage_taken": 0.0, "turn_meter": 0.0, "stats": {}, "base_stats": {},
                "skills": [], "status": [], "effects": [], "relic_type": 0,
                "empower_level": 0, "blessing_id": 0, "kit_skill_ids": [],
            })
        };
        let snapshot = serde_json::json!({
            "in_battle": true, "current_round": 1, "current_turn": 1,
            "active_hero_id": 1, "active_hero_owner_id": 7,
            "teams": [
                { "index": 0, "is_player": true, "units": [unit(1), unit(2)] },
                { "index": 1, "is_player": false, "units": [unit(5)] },
            ],
        });
        let hit = |producer: i64, damage: f64| {
            serde_json::json!({ "producer_id": producer, "skill_type_id": 0, "target_id": 5,
                "damage": damage, "hit_type": 0, "lethal": false, "tick": false, "turn": 1 })
        };
        let event = serde_json::json!({
            "seq": 1, "unix_ms": 0, "turn": 1, "round": 1, "kind": 0,
            "producer_id": 1, "producer_owner_id": 7, "target_id": 5, "skill_type_id": 100,
            "casts": [], "hits": [hit(1, 100.0), hit(2, 40.0)], "heals": [],
            "effects": [{ "producer_id": 2, "skill_type_id": 0, "target_id": 5,
                "effect_type_id": 121, "turns": 2, "applied": true, "removed": false,
                "fail": 0, "turn": 1 }],
            "stamina": [], "deaths": [], "revives": [], "late_deaths": [],
            "late_revives": [],
        });
        let f = fight(serde_json::json!([
            { "turn": 1, "tick": 1, "round": 1, "unix_ms": 0u64,
              "snapshot": snapshot, "actions": [], "events": [] },
            { "turn": 2, "tick": 2, "round": 1, "unix_ms": 0u64,
              "snapshot": snapshot, "actions": [], "events": [event] },
        ]));
        let rows = super::history_rows(&f, 0);
        let row = &rows[1].0;
        let mut by: Vec<(i64, f64)> = row.deltas.iter().map(|d| (d.by_id, d.damage)).collect();
        by.sort_by(|a, b| a.partial_cmp(b).unwrap());
        assert_eq!(by, [(1, 100.0), (2, 40.0)], "one delta per (who did it, target)");
        assert_eq!(row.applied[0].by_id, 2, "the effect is its producer's");
        let mut credit: Vec<(i64, f64)> = row.credits.iter().map(|c| (c.id, c.dealt)).collect();
        credit.sort_by(|a, b| a.partial_cmp(b).unwrap());
        assert_eq!(credit, [(1, 100.0), (2, 40.0)]);
    }

    /// The turn being WATCHED is a step like any other.
    ///
    /// A move row is a diff between two snapshots, so the champion that just
    /// acted has no committed row until the next boundary closes one — which
    /// left the last champion's skill missing from the move list for the whole
    /// turn it was being fought. The open window is
    /// carried as `pending` and counted by `steps`, so the list, the timeline
    /// and the board all reach it.
    #[test]
    fn the_open_window_is_a_step_and_the_boundary_does_not_duplicate_it() {
        // A turn stating only what this test is about: its number.
        let at = |n: i64| {
            serde_json::json!({
                "turn": n, "tick": n, "round": 1, "unix_ms": 0u64,
                "snapshot": {
                    "in_battle": true, "current_round": 1, "current_turn": n,
                    "active_hero_id": -1, "teams": [],
                },
                "actions": [],
            })
        };
        let mut f = fight(serde_json::json!([at(1), at(2)]));
        assert_eq!(f.steps().count(), 2, "no open window: the committed turns are the steps");

        // The champion acts: the window is open, not yet closed by a boundary.
        f.pending = Some(serde_json::from_value(at(3)).expect("pending turn"));
        assert_eq!(f.steps().count(), 3, "the turn being watched is reachable");
        assert_eq!(f.step(2).map(|t| t.turn), Some(3), "and it is the LAST step");

        // The boundary arrives and commits it — the same turn, once only.
        f.turns.push(f.pending.take().expect("pending"));
        assert_eq!(f.steps().count(), 3, "committing the window must not double it");
        assert_eq!(f.step(2).map(|t| t.turn), Some(3), "and it kept its position");
    }

    /// A fight FILE written before the tag existed still loads.
    ///
    /// The archive stores the serialized `Fight` verbatim, so every recording
    /// already on a user's disk predates `team_id` and `decisions` — and a
    /// stored shape only ever grows by fields that default (docs/stored-data.md: legacy
    /// is resolved where data is READ). An old fight comes back untagged:
    /// no team, no reasoning, and emphatically not someone else's.
    #[test]
    fn a_fight_recorded_before_the_tag_still_loads() {
        let old = serde_json::json!({
            "started_ms": 1_700_000_000_000u64,
            "turns": [],
            "result": [],
        });
        let f: Fight = serde_json::from_value(old).expect("a pre-tag fight file loads");
        assert!(f.team_id.is_none(), "an untagged fight names no team");
        assert!(f.farm_run_id.is_none(), "nor a farm run: it stays a battle of its own");
        assert!(f.decisions.is_empty(), "an untagged fight invents no decisions");
    }

    /// BEST's word rides a decision; a decision without it keeps the shape
    /// every recorded battle already has.
    #[test]
    fn a_decision_keeps_best_word_and_one_without_it_stays_as_it_was() {
        let raw = serde_json::json!({
            "kind": "cast", "skill": "Astral Storm", "target": "Mavara", "fired": true,
            "best": { "tried": 3, "next": { "skill": "Metamorph", "target": "Galathir" } }
        });
        let d: Decision = serde_json::from_value(raw.clone()).expect("a decision loads");
        assert_eq!(serde_json::to_value(&d).unwrap(), raw);
        let plain = serde_json::json!({ "kind": "nothingFired", "fired": false });
        let d: Decision = serde_json::from_value(plain.clone()).expect("an older one loads");
        assert_eq!(serde_json::to_value(&d).unwrap(), plain);
    }

    /// A try the play-ahead guard GAVE UP leaves the record — the memory
    /// window and the archive alike — and every other fight stays.
    ///
    /// A run retries until the play-ahead likes the fight, so the guard's
    /// give-ups are the overwhelming majority of what a sitting produces —
    /// and each is one or two turns nobody played. The three cases that must
    /// not be swept up with them: a give-up the game REFUSED (the fight was
    /// played out and is real), a battle goal give-up at the end (a decided battle),
    /// and an ordinary fight.
    #[test]
    fn a_try_the_guard_gave_up_is_not_archived() {
        let fight = |said: Said, fired: bool| {
            let mut f: Fight = serde_json::from_value(serde_json::json!({
                "started_ms": 1_700_000_000_000u64, "turns": [], "result": [],
            }))
            .expect("a fight loads");
            f.decisions.insert(1, Decision { said, fired, best: None });
            f
        };
        let skipped = is_discarded_try;

        assert!(
            skipped(&fight(Said::AheadGiveUp { detail: None }, true)),
            "a try the guard gave up is dropped"
        );
        assert!(
            !skipped(&fight(
                Said::AheadGiveUp { detail: Some(appconfig::UiMsg::new("backend.giveUpNoHud")) },
                false
            )),
            "a give-up the game refused played the fight out — it is kept"
        );
        assert!(
            !skipped(&fight(
                Said::BattleGoalGiveUp { rule: "hp < 10%".into(), detail: None },
                true
            )),
            "the goal's own give-up decided the battle — it is kept"
        );
        assert!(
            !skipped(&fight(Said::Cast { skill: "A1".into(), target: None }, true)),
            "an ordinary fight is kept"
        );
    }

    /// MIGRATION `hooked`: a fight archived before the flag
    /// existed carries none, and THE loader settles it once on read — off
    /// the turns it already has, which is what the row walk used to work out
    /// for itself. A finished fight's answer cannot change, so reading it
    /// here is safe; a live one is stamped when it starts.
    #[test]
    fn a_fight_archived_before_the_hook_flag_is_read_with_one() {
        let command = serde_json::json!({
            "seq": 1, "unix_ms": 0, "turn": 1, "round": 1, "kind": 0,
            "producer_id": 1, "producer_owner_id": 7, "target_id": 2,
            "skill_type_id": 100, "casts": [], "hits": [], "heals": [], "effects": [],
            "stamina": [], "deaths": [], "revives": [], "late_deaths": [],
            "late_revives": [],
        });
        let turn = |events: serde_json::Value| {
            serde_json::json!({
                "turn": 1, "tick": 1, "round": 1, "unix_ms": 0u64, "actions": [], "events": events,
                "snapshot": { "in_battle": true, "current_round": 1, "current_turn": 1,
                              "active_hero_id": 1, "active_hero_owner_id": 7, "teams": [] },
            })
        };
        let old = |events: serde_json::Value| {
            serde_json::json!({
                "started_ms": 1_700_000_000_000u64, "result": [], "turns": [turn(events)],
            })
            .to_string()
        };

        let hooked = super::load_fight_json(&old(serde_json::json!([command])))
            .expect("a pre-flag fight file loads");
        assert_eq!(hooked.hooked, Some(true), "a fight with captured commands reads as hooked");

        let bare = super::load_fight_json(&old(serde_json::json!([])))
            .expect("a pre-flag fight file loads");
        assert_eq!(bare.hooked, Some(false), "one with none reads as unhooked");

        // And the flag a record DOES carry is never second-guessed: a hooked
        // fight archived before its first command was captured stays hooked.
        let stamped = serde_json::json!({
            "started_ms": 1_700_000_000_000u64, "result": [], "turns": [turn(serde_json::json!([]))],
            "hooked": true,
        })
        .to_string();
        assert_eq!(
            super::load_fight_json(&stamped).expect("loads").hooked,
            Some(true),
            "the recorded flag wins over the guess"
        );
    }

    /// And a tagged one round-trips through the archive's own serialization.
    #[test]
    fn a_tagged_fight_survives_the_archive_round_trip() {
        let tagged = serde_json::json!({
            "started_ms": 1_700_000_000_000u64,
            "turns": [],
            "result": [],
            "team_id": "team-7",
            "farm_run_id": "run-1",
            "decisions": { "3": { "kind": "cast", "skill": "A1", "target": "Senna", "fired": true } },
        });
        let f: Fight = serde_json::from_value(tagged).expect("a tagged fight loads");
        let round: Fight = serde_json::from_str(&serde_json::to_string(&f).unwrap())
            .expect("re-reads what it wrote");
        assert_eq!(round.team_id.as_deref(), Some("team-7"));
        // The farm run rides into the digest, which the history folds by.
        assert_eq!(digest_of(&round).farm_run_id.as_deref(), Some("run-1"));
        // Keyed by TURN, the same number the move rows carry — a decision that
        // landed on the wrong turn would be worse than none.
        let d = round.decisions.get(&3).expect("turn 3 kept its line");
        assert_eq!(d.said, Said::Cast { skill: "A1".into(), target: Some("Senna".into()) });
        assert!(d.fired);
    }

    /// MIGRATION `decisions`: a fight archived while a decision
    /// was a finished English line is read into kinds, each of the runner's
    /// six lines into its own — and a line that is none of them is dropped
    /// rather than guessed at.
    #[test]
    fn a_fight_archived_with_worded_decisions_is_read_into_kinds() {
        let line = |text: &str, fired: bool| serde_json::json!({ "text": text, "fired": fired });
        let old = serde_json::json!({
            "started_ms": 1_700_000_000_000u64, "turns": [], "result": [],
            "decisions": {
                "1": line("plan: Crumbling Blast @ Fire Knight", true),
                "2": line("plan: A2", true),
                "3": line("plan: nothing fired → auto", false),
                "4": line("not in the plan → auto", false),
                "5": line("plan: give up", true),
                "6": line("aim: turn ≥ 40 → give up · dialog closed", true),
                "7": line("played ahead: the goal would not be met → give up · dialog closed", true),
                "8": line("something nobody ever wrote", true),
            },
        })
        .to_string();
        let f = super::load_fight_json(&old).expect("a worded fight file loads");
        // Filed one turn late back then too (`decisions_one_turn_late`): row
        // N's line was stored under N + 1.
        let said = |turn: i64| f.decisions.get(&(turn - 1)).map(|d| d.said.clone());
        assert_eq!(
            said(1),
            Some(Said::Cast {
                skill: "Crumbling Blast".into(),
                target: Some("Fire Knight".into())
            })
        );
        assert_eq!(said(2), Some(Said::Cast { skill: "A2".into(), target: None }));
        assert_eq!(said(3), Some(Said::NothingFired));
        assert_eq!(said(4), Some(Said::NotInPlan));
        assert_eq!(said(5), Some(Said::PlanGiveUp));
        assert_eq!(
            said(6),
            Some(Said::BattleGoalGiveUp { rule: "turn ≥ 40".into(), detail: None })
        );
        assert_eq!(said(7), Some(Said::AheadGiveUp { detail: None }));
        assert_eq!(said(8), None, "an unreadable line is dropped, not guessed");
        assert!(!f.decisions[&2].fired && f.decisions[&0].fired, "`fired` rides along");

        // The live shape passes through untouched.
        let live = serde_json::to_string(&f).unwrap();
        let again = super::load_fight_json(&live).expect("re-reads what it wrote");
        assert_eq!(again.decisions.len(), 7);
        assert_eq!(
            again.decisions[&5].said, f.decisions[&5].said,
            "a stamped record moves no more"
        );
    }

    /// MIGRATION `battleGoalGiveUp`: a fight archived while the
    /// kind was `goalGiveUp` reads as `battleGoalGiveUp`, and what it writes
    /// back carries the new spelling only.
    #[test]
    fn a_fight_archived_with_goal_give_up_is_read_as_battle_goal_give_up() {
        let old = include_str!("../../tests/fixtures/fight-decisions-goal-give-up.json");
        let f = super::load_fight_json(old).expect("the old fight loads");
        assert_eq!(
            f.decisions[&2].said,
            Said::BattleGoalGiveUp { rule: "hp < 10%".into(), detail: None }
        );
        assert!(f.decisions[&2].fired);
        let live = serde_json::to_string(&f).unwrap();
        assert!(live.contains("battleGoalGiveUp") && !live.contains("\"goalGiveUp\""));
    }

    /// MIGRATION `giveUpDetail`: a stored give-up carried the backend's English
    /// sentence as `detail`; it reads without it, and a message detail (a key
    /// plus values) round-trips.
    #[test]
    fn a_give_up_sentence_is_dropped_from_old_fights() {
        let said = |detail: serde_json::Value| {
            let old = serde_json::json!({
                "started_ms": 1, "turns": [], "result": [],
                "decisions_by_row": true,
                "decisions": { "3": {
                    "kind": "aheadGiveUp", "detail": detail, "fired": true,
                } },
            })
            .to_string();
            super::load_fight_json(&old).expect("the fight loads").decisions[&3].said.clone()
        };
        assert_eq!(
            said(serde_json::json!("gave up — the battle HUD closed")),
            Said::AheadGiveUp { detail: None }
        );
        let why = appconfig::UiMsg::new("backend.giveUpStillUp").with("seconds", 6);
        assert_eq!(
            said(serde_json::to_value(&why).unwrap()),
            Said::AheadGiveUp { detail: Some(why) }
        );
    }

    /// MIGRATION `decisions_by_row`: a record written before the
    /// stamp kept each decision one turn late; it is read onto the row's own
    /// turn, once.
    #[test]
    fn decisions_filed_one_turn_late_move_onto_their_row() {
        let cast =
            serde_json::json!({ "kind": "cast", "skill": "A1", "target": null, "fired": true });
        let old = serde_json::json!({
            "started_ms": 1_700_000_000_000u64, "turns": [], "result": [],
            "decisions": { "5": cast.clone(), "9": { "kind": "notInPlan", "fired": false } },
        })
        .to_string();
        let f = super::load_fight_json(&old).expect("an old fight loads");
        assert!(f.decisions_by_row);
        assert_eq!(f.decisions.keys().copied().collect::<Vec<_>>(), vec![4, 8]);
        let again = super::load_fight_json(&serde_json::to_string(&f).unwrap()).expect("re-reads");
        assert_eq!(again.decisions.keys().copied().collect::<Vec<_>>(), vec![4, 8], "once only");
    }

    /// MIGRATION `deaths`: a fight archived while a fall was a
    /// bare id reads it as (owner 0, id) — the id alone, as it always did —
    /// and a live (owner, id) passes through untouched.
    #[test]
    fn a_fight_archived_with_bare_fallen_ids_reads_them_as_unit_keys() {
        let command = |deaths: serde_json::Value| {
            serde_json::json!({
                "seq": 1, "unix_ms": 0, "turn": 1, "round": 1, "kind": 0,
                "producer_id": 1, "producer_owner_id": 7, "target_id": 2,
                "skill_type_id": 100, "casts": [], "hits": [], "heals": [], "effects": [],
                "stamina": [], "deaths": deaths, "revives": [3], "late_deaths": [4],
                "late_revives": [],
            })
        };
        let fight = |deaths: serde_json::Value| {
            serde_json::json!({
                "started_ms": 1_700_000_000_000u64, "result": [], "turns": [{
                    "turn": 1, "tick": 1, "round": 1, "unix_ms": 0u64, "actions": [],
                    "events": [command(deaths)],
                    "snapshot": { "in_battle": true, "current_round": 1, "current_turn": 1,
                                  "active_hero_id": 1, "active_hero_owner_id": 7, "teams": [] },
                }],
            })
            .to_string()
        };
        let f = super::load_fight_json(&fight(serde_json::json!([2, 5])))
            .expect("a fight with bare ids loads");
        let ev = &f.turns[0].events[0];
        assert_eq!(ev.deaths, [(0, 2), (0, 5)]);
        assert_eq!(ev.revives, [(0, 3)]);
        assert_eq!(ev.late_deaths, [(0, 4)]);

        let live = super::load_fight_json(&fight(serde_json::json!([[7, 2]])))
            .expect("the live shape loads");
        assert_eq!(live.turns[0].events[0].deaths, [(7, 2)], "an owner it carries stays");
    }

    fn unit(hp: f64, status: &[&str], effects: serde_json::Value) -> serde_json::Value {
        serde_json::json!({
            "slot": 0, "name": "Someone", "type_id": 22066, "level": 60,
            "grade": 6, "ascension": 0, "owner_id": 0, "hp": hp,
            "damage_taken": 0.0, "turn_meter": 0.0,
            "stats": {}, "base_stats": {}, "skills": [],
            "status": status, "effects": effects,
        })
    }

    /// One status effect, named the two ways the engine names it: by FAMILY
    /// (`kind`) and by sprite (`icon`). `None` for either is a capture where
    /// that half never resolved.
    fn effect(kind: Option<&str>, icon: Option<&str>) -> serde_json::Value {
        serde_json::json!({
            "name": kind, "kind": kind, "icon": icon, "category": null,
            "type_id": 1, "turn_left": 2, "lifetime": 2,
            "producer_id": 0, "skill_type_id": 0,
        })
    }

    fn turn(setup: serde_json::Value, teams: serde_json::Value) -> serde_json::Value {
        serde_json::json!({
            "turn": 1, "tick": 1, "round": 1, "unix_ms": 0u64,
            "snapshot": {
                "in_battle": true, "current_round": 1, "current_turn": 1,
                "active_hero_id": -1, "setup": setup, "teams": teams,
            },
            "actions": [],
        })
    }

    fn setup(stage_id: i64) -> serde_json::Value {
        serde_json::json!({
            "random_seed": 1, "stage_id": stage_id, "engine_version": 11700,
        })
    }

    fn teams(ally_hp: f64, ally_status: &[&str], enemy_hp: f64) -> serde_json::Value {
        serde_json::json!([
            { "index": 0, "is_player": true,
              "units": [unit(ally_hp, ally_status, serde_json::json!([]))] },
            { "index": 1, "is_player": false,
              "units": [unit(enemy_hp, &[], serde_json::json!([]))] },
        ])
    }

    /// Won means every ENEMY is dead — the same question `infer_outcome` asks.
    /// "An ally is standing" called a timed-out fight a victory.
    #[test]
    fn victory_is_all_enemies_dead_not_an_ally_standing() {
        let won = digest_of(&fight(serde_json::json!([turn(setup(1), teams(100.0, &[], 0.0))])));
        assert_eq!(won.victory, Some(true), "enemy at 0 hp = won");

        // Both sides alive: the timer ran out, or the boss fell while her
        // adds stood (a Spider's Den win). Not a win the board can
        // see — and not a loss either: only the result screen can say.
        let timeout =
            digest_of(&fight(serde_json::json!([turn(setup(1), teams(100.0, &[], 50.0))])));
        assert_eq!(timeout.victory, None, "enemy alive = unknown, never a loss");

        // The engine's IsDead flag counts even at positive hp.
        let flagged = digest_of(&fight(serde_json::json!([turn(
            setup(1),
            serde_json::json!([
                { "index": 0, "is_player": true,
                  "units": [unit(100.0, &[], serde_json::json!([]))] },
                { "index": 1, "is_player": false,
                  "units": [unit(
                      50.0,
                      &[gamelink::surface::surface().battle.hero_state.dead_flag.as_str()],
                      serde_json::json!([]),
                  )] },
            ])
        )])));
        assert_eq!(flagged.victory, Some(true), "IsDead counts, not just hp");

        // Nothing to judge by is an honest unknown, never a guessed loss.
        assert_eq!(digest_of(&fight(serde_json::json!([]))).victory, None);
    }

    /// THE bug: a won fight whose last snapshot still shows a live enemy.
    ///
    /// Snapshot reads stop the moment `BattleFinished` flips, so the final
    /// capture is from before the killing blow and the enemy is standing in
    /// it. Judging by the board called every win a loss (a dungeon
    /// VICTORY). The result screen's verdict wins.
    #[test]
    fn the_result_screens_verdict_beats_the_last_snapshot() {
        // Enemy alive on the last recorded turn — what a WON fight looks like
        // to the recorder, because it never gets to see the final blow.
        let mut f = fight(serde_json::json!([turn(setup(1), teams(100.0, &[], 50.0))]));
        assert_eq!(outcome_of(&f), None, "the board alone cannot call a standing enemy a loss");

        f.won = Some(true); // ...and the result screen said VICTORY.
        assert_eq!(outcome_of(&f), Some(true), "the dialog's verdict is the answer");
        assert_eq!(digest_of(&f).victory, Some(true), "the archive agrees");
    }

    /// No dialog seen (an import, an unlisted mode) still falls back.
    #[test]
    fn the_board_is_the_fallback_when_no_dialog_was_read() {
        let f = fight(serde_json::json!([turn(setup(1), teams(100.0, &[], 0.0))]));
        assert_eq!(f.won, None, "no result screen was read");
        assert_eq!(outcome_of(&f), Some(true), "every enemy down = won");
    }

    /// The fight selector's badge and the archive's chip are ONE answer.
    /// They used to be two questions — the badge did not exist, and the
    /// screen could not say whether a fight was won.
    #[test]
    fn the_badge_and_the_archive_agree() {
        for teams in [teams(100.0, &[], 0.0), teams(100.0, &[], 50.0)] {
            let f = fight(serde_json::json!([turn(setup(1), teams)]));
            assert_eq!(outcome_of(&f), digest_of(&f).victory, "one fight, one verdict");
        }
        // A fight still running has decided nothing.
        assert_eq!(outcome_of(&fight(serde_json::json!([]))), None);
    }

    /// The stage and roster come from the first turn that HAS them: a
    /// transient read failure on the opener used to file the whole fight
    /// under stage 0 with no champions, hiding it from every stage filter.
    #[test]
    fn a_setup_less_first_turn_does_not_lose_the_stage() {
        let d = digest_of(&fight(serde_json::json!([
            turn(serde_json::Value::Null, serde_json::json!([])),
            turn(setup(1250), teams(100.0, &[], 0.0)),
        ])));
        assert_eq!(d.stage_id, 1250, "stage recovered from a later turn");
        assert_eq!(d.engine_version, 11700);
        assert!(d.key.ends_with("-stage1250"), "and the key names it: {}", d.key);
        assert_eq!(d.allies.len(), 1, "roster recovered too");
        assert_eq!(d.enemies.len(), 1);
    }

    /// `effectsSeen` records the effect KIND ("Stun"), which is what the API
    /// type, the docs and the dialog's Effect box all promise — not the icon
    /// sprite ("StatusStun"), which matched nothing a user could type.
    #[test]
    fn effects_seen_records_the_kind_not_the_icon_sprite() {
        let d = digest_of(&fight(serde_json::json!([turn(
            setup(1),
            serde_json::json!([
                { "index": 0, "is_player": true, "units": [unit(
                    100.0, &[],
                    serde_json::json!([effect(Some("Stun"), Some("StatusStun"))]),
                )] },
                { "index": 1, "is_player": false, "units": [unit(
                    0.0, &[],
                    // Kind never resolved: the icon is the only handle left.
                    serde_json::json!([effect(None, Some("StatusFreeze"))]),
                )] },
            ])
        )])));
        assert_eq!(d.effects_seen, vec!["StatusFreeze".to_string(), "Stun".to_string()]);
    }
}

#[cfg(test)]
mod tests {
    use super::{dev_sfc_build, worn_pieces};

    /// Only a held champion's pieces are held; an empty slot holds nothing.
    /// Made-up ids.
    #[test]
    fn a_held_champion_holds_only_the_pieces_she_wears() {
        let raw = serde_json::json!({ "champions": [
            { "id": 1, "artifacts": { "1": 100, "2": 0 } },
            { "id": 2, "artifacts": { "1": 200 } },
            { "id": 3 },
        ]});
        let held = worn_pieces(&raw, &[1, 3]);
        assert_eq!(held, [100].into_iter().collect());
        assert!(worn_pieces(&raw, &[]).is_empty());
    }

    /// A game update prunes the area art kept under every other version,
    /// and only art: the rest of the icon index stays.
    #[test]
    fn a_new_art_version_prunes_the_old_art() {
        use super::{IconCache, ICON_KIND_ART};
        let dir =
            std::env::temp_dir().join(format!("ruestmeister-art-prune-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let cache = IconCache { dir: Some(dir.clone()), ..Default::default() };
        let old = IconCache::file_for(&dir, ICON_KIND_ART, "Area.Key@1.2.3");
        let new = IconCache::file_for(&dir, ICON_KIND_ART, "Area.Key@1.3.0");
        let hero = IconCache::file_for(&dir, appconfig::ICON_KIND_HERO, "1230");
        for p in [&old, &hero] {
            std::fs::write(p, b"png").unwrap();
        }
        cache.set_art_version("1.2.3");
        assert!(old.exists(), "the version's own art stays");
        std::fs::write(&new, b"png").unwrap();
        cache.set_art_version("1.3.0");
        assert!(!old.exists());
        assert!(new.exists() && hero.exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A Mythical's Metamorph is named from the kit she cast it WITH: the
    /// board after it holds her other body's kit, which does not list it.
    #[test]
    fn a_metamorph_is_named_from_the_kit_it_was_cast_with() {
        use super::kit_as_cast;
        let first =
            vec![(104201, Some("Hypnotic Bladework".into())), (104204, Some("Metamorph".into()))];
        let second = vec![
            (8104201, Some("Wrath of Superiority".into())),
            (8104204, Some("Metamorph".into())),
        ];
        // Cast 104204 in the first body; the window closed in the second.
        assert_eq!(kit_as_cast(second.clone(), Some(first.clone()), 104204), first);
        // An ordinary cast is in the closing kit, and that kit stands.
        assert_eq!(kit_as_cast(second.clone(), Some(first.clone()), 8104201), second);
        // No cast at all, or no opening board: the closing kit stands.
        assert_eq!(kit_as_cast(second.clone(), Some(first.clone()), 0), second);
        assert_eq!(kit_as_cast(second.clone(), None, 104204), second);
    }

    /// A mirror fight's two Androcs both falling in one move are two deaths:
    /// the merge keys a unit by owner and id, never by its name.
    #[test]
    fn two_units_of_one_name_both_stay_in_a_moves_list() {
        use super::{merge_moved, MovedUnit};
        let androc = |owner_id, id, is_player| MovedUnit {
            owner_id,
            id,
            is_player,
            name: "Androc the Glorious".into(),
            type_id: 7,
        };
        let mut fell = vec![androc(0, 1, true)];
        merge_moved(&mut fell, &[androc(0, 1, true), androc(1, 6, false)]);
        assert_eq!(fell, [androc(0, 1, true), androc(1, 6, false)]);
    }

    /// A shadow's board carries the damage its moves dealt: what each unit
    /// had taken at the open plus the hits on it, by (owner, id) — a twin id
    /// on the other side takes none of it — and the engine's own reading
    /// where that is more.
    #[test]
    fn a_shadows_board_counts_the_damage_its_hits_dealt() {
        use super::damage_so_far;
        use autopilot::battle_events::Hit;
        let unit = |id: i64, owner: i64, taken: f64| {
            serde_json::json!({
                "slot": id, "id": id, "name": null, "type_id": 10 + id, "level": 60,
                "grade": 6, "ascension": 0, "owner_id": owner, "hp": 1000.0,
                "damage_taken": taken, "turn_meter": 0.0, "stats": {}, "base_stats": {},
                "skills": [], "status": [], "effects": [],
                "relic_type": 0, "empower_level": 0, "blessing_id": 0, "kit_skill_ids": [],
            })
        };
        let mut snap: autopilot::battle::BattleSnapshot =
            serde_json::from_value(serde_json::json!({
                "in_battle": true, "current_round": 1, "current_turn": 9,
                "active_hero_id": 1, "active_hero_owner_id": 7,
                "teams": [
                    { "index": 0, "is_player": true, "units": [unit(1, 7, 0.0)] },
                    { "index": 1, "is_player": false,
                      "units": [unit(1, 2, 0.0), unit(2, 2, 0.0), unit(3, 2, 5000.0)] },
                ],
            }))
            .expect("a snapshot");
        let hit = |target_owner_id: i64, target_id: i64, damage: f64| Hit {
            producer_id: 1,
            producer_owner_id: 7,
            skill_type_id: 0,
            target_id,
            target_owner_id,
            damage,
            hit_type: 0,
            lethal: false,
            tick: false,
            turn: 1,
        };
        let taken0 = [((2, 1), 100.0)].into_iter().collect();
        let hits = [hit(2, 1, 40.0), hit(2, 1, 60.0), hit(2, 2, 7.0), hit(2, 3, 1.0)];
        let (engine, counted) = damage_so_far(&mut snap, &taken0, hits.iter());
        assert_eq!((engine, counted), (5000.0, 5207.0), "the sums as read and as handed over");
        let taken: Vec<f64> = snap.teams[1].units.iter().map(|u| u.damage_taken).collect();
        assert_eq!(taken, [200.0, 7.0, 5000.0], "open + hits, the engine's where more");
        assert_eq!(snap.teams[0].units[0].damage_taken, 0.0, "our twin id took none of it");
    }

    /// A stepped shadow hands over only the rows its command played, and builds
    /// only those: they must be the very rows a build of the whole list gives —
    /// each chained to the event before it, indexed as the whole list indexes.
    #[test]
    fn a_stepped_shadows_new_rows_are_the_whole_lists_rows() {
        use super::{
            shadow_rows, shadow_rows_from, Fight, HistoryEntry, RecordedTurn, RecorderData,
            RecorderStore,
        };
        use autopilot::battle_events::{BattleEvent, Hit};
        use std::sync::Mutex;
        let hit = |turn: i64, damage: f64| Hit {
            producer_id: 1,
            producer_owner_id: 0,
            skill_type_id: 0,
            target_id: 2,
            target_owner_id: 1,
            damage,
            hit_type: 0,
            lethal: false,
            tick: false,
            turn,
        };
        let event = |turn: i64, hits: Vec<Hit>, late_deaths: Vec<(i64, i64)>| BattleEvent {
            seq: turn,
            turn,
            round: 1,
            producer_id: 1,
            target_id: 2,
            target_owner_id: 1,
            skill_type_id: 100,
            hits,
            late_deaths,
            ..Default::default()
        };
        // Row 2 carries what event 1 ran on into (a hit of turn 2, a late
        // death): the chain is what a from-the-middle build could lose.
        let events = vec![
            event(1, vec![hit(1, 10.0), hit(2, 3.0)], vec![(1, 2)]),
            event(2, vec![hit(2, 20.0)], vec![]),
            event(3, vec![hit(3, 30.0)], vec![]),
        ];
        let turn: RecordedTurn = serde_json::from_value(serde_json::json!({
            "turn": 1, "tick": 0, "round": 1, "unix_ms": 0,
            // No board is needed: a row's numbers are the event's own, and a
            // unit the board does not know is named by its id.
            "snapshot": {
                "in_battle": true, "current_round": 1, "current_turn": 1,
                "active_hero_id": 1, "active_hero_owner_id": 0, "teams": [],
            },
        }))
        .expect("a recorded turn");
        let fight: Fight =
            serde_json::from_value(serde_json::json!({ "started_ms": 1, "turns": [turn] }))
                .expect("a fight");
        let rec =
            RecorderStore(std::sync::Arc::new(Mutex::new(RecorderData { fights: vec![fight] })));
        let json = |rows: &[HistoryEntry]| serde_json::to_value(rows).expect("rows");
        let whole = shadow_rows(&rec, &events, true, &[]);
        assert_eq!(whole.len(), 3);
        for from in 0..=3 {
            let tail = shadow_rows_from(&rec, &events, from, true, &[]);
            assert_eq!(json(&tail), json(&whole[from..]), "from {from}");
        }
    }

    use std::fs;
    use std::path::{Path, PathBuf};

    /// A scratch SellfileCreator tree that cleans itself up.
    struct Tree(PathBuf);

    impl Tree {
        fn new(tag: &str) -> Tree {
            let dir = std::env::temp_dir().join(format!("ruestmeister-sfc-test-{tag}"));
            let _ = fs::remove_dir_all(&dir);
            fs::create_dir_all(&dir).expect("scratch tree");
            Tree(dir)
        }

        /// Writes `rel` and tags its mtime `secs` after the epoch baseline,
        /// so "newer" is exact rather than dependent on write order.
        fn file(&self, rel: &str, secs: u64) -> PathBuf {
            let path = self.0.join(rel);
            fs::create_dir_all(path.parent().unwrap()).expect("parent");
            fs::write(&path, "x").expect("write");
            let when = std::time::SystemTime::UNIX_EPOCH + std::time::Duration::from_secs(secs);
            filetime(&path, when);
            path
        }
    }

    impl Drop for Tree {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    /// Sets a file's mtime. `File::set_modified` keeps this dependency-free.
    fn filetime(path: &Path, when: std::time::SystemTime) {
        let f = fs::OpenOptions::new().write(true).open(path).expect("open");
        f.set_modified(when).expect("set mtime");
    }

    #[test]
    fn the_app_build_resolves_and_nothing_else() {
        let t = Tree::new("only-build");
        t.file("dist/index.html", 1_000);
        assert!(dev_sfc_build(&t.0).is_none(), "a dist/ build is not the app build");
        t.file("dist.app/index.html", 2_000);
        let picked = dev_sfc_build(&t.0).expect("the app build");
        assert!(picked.ends_with("dist.app/index.html"), "got {picked:?}");
    }

    /// Against the REAL submodule tree in this clone. Skipped where the
    /// submodule is not checked out or its creator was never built.
    #[test]
    fn resolves_the_real_submodule_tree() {
        // Not `dev_repo_root()`: that is `None` in a release build, and the
        // release gate runs these tests with `--release`.
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../SellfileCreator");
        if !root.join("dist.app/index.html").is_file() {
            eprintln!("SKIPPED: no SellfileCreator build in the submodule");
            return;
        }
        let picked = dev_sfc_build(&root).expect("the submodule's build resolves");
        // Whatever the tree holds, the answer must be a real, sizeable build
        // rather than a stray small file that happened to match the name.
        let size = fs::metadata(&picked).expect("stat").len();
        assert!(size > 1_000_000, "{picked:?} is only {size} bytes");
        eprintln!("real tree resolved: {}", picked.display());
    }

    #[test]
    fn an_empty_tree_resolves_to_nothing() {
        let t = Tree::new("empty");
        assert_eq!(dev_sfc_build(&t.0), None);
        // A missing tree entirely must not panic either.
        assert_eq!(dev_sfc_build(&t.0.join("nope")), None);
    }
}
