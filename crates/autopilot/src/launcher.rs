//! Brings the game up autonomously.
//!
//! The launcher (PlariumPlay) auto-starts the game only on a COLD start
//! with `-gameid`: its web layer then receives an `action=startGame`
//! launch query. If it is already running, the same arguments merely open
//! the game's page and wait for a manual click — so a full stop of the
//! launcher processes first is not cleanup, it is the mechanism.
//!
//! Only the launcher refuses a second game; Raid itself does not. A game
//! outlives its launcher, and a fresh launcher does not know it, so several
//! games run side by side. Whatever closes a game here therefore names ONE
//! process ([`own_game`]), never "Raid.exe".

use gamelink::GameLink;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::{Duration, Instant};

/// The launcher's id for Raid: Shadow Legends.
const GAME_ID_ARG: &str = "-gameid=101";
const TRAY_START_ARG: &str = "-tray-start";

/// VS Code's extension host exports this; an Electron app spawned with it
/// runs as plain Node and breaks the launcher. Strip it defensively —
/// whoever our parent process is.
const ELECTRON_RUN_AS_NODE: &str = "ELECTRON_RUN_AS_NODE";

/// The launcher's own process, the one with the window.
pub const LAUNCHER_EXE: &str = "PlariumPlay.exe";

/// The launcher's processes, kill order. Its Windows service
/// (PlariumPlayClientService) stays untouched.
const LAUNCHER_PROCESSES: [&str; 2] = [LAUNCHER_EXE, "PlariumPlay.NetHost.exe"];

/// The game's own process — the injection target, and what the screenshot tool
/// captures.
pub use appconfig::GAME_EXE;

const SETTLE_AFTER_KILL: Duration = Duration::from_secs(5);
/// Bridge poll cadence — 1 s so a ready bridge is seen promptly (a local
/// refused connection fails in microseconds; the poll itself is free).
const POLL_INTERVAL: Duration = Duration::from_secs(1);
const LAUNCH_TIMEOUT: Duration = Duration::from_secs(150);

/// Windows process-creation flag suppressing the console window that
/// helper commands (taskkill, the app's `shutdown`) would otherwise flash.
pub const CREATE_NO_WINDOW: u32 = 0x0800_0000;
/// The launcher (and the game it starts) gets its OWN console process group
/// and no console of ours: a console Ctrl+Break sent to the app's group —
/// `tauri dev` restarting the app on a Rust edit does exactly that
/// (`GenerateConsoleCtrlEvent`) — then never reaches the game. Before this,
/// every game the app had cold-started died on the next rebuild (MEMORY.md).
#[cfg(windows)]
const DETACHED_PROCESS: u32 = 0x0000_0008;
#[cfg(windows)]
const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "outcome", rename_all = "snake_case")]
pub enum LaunchOutcome {
    /// Bridge already answered — nothing to do.
    AlreadyRunning,
    /// Cold start performed; bridge came up after this many seconds.
    Started { seconds: u64 },
    /// The game was already running and the bridge was injected into it —
    /// no restart, the session (and whatever was on screen) survives.
    Attached { seconds: u64 },
}

#[derive(Debug, thiserror::Error)]
pub enum LaunchError {
    #[error("game launcher not found at {0}")]
    LauncherMissing(String),
    #[error("failed to spawn game launcher: {0}")]
    Spawn(#[from] std::io::Error),
    #[error("bridge did not come up within {0} seconds of launch")]
    Timeout(u64),
    #[error("game window did not appear within {0} seconds")]
    WindowTimeout(u64),
    #[error("the game is not running — start it first, or use Start game")]
    GameNotRunning,
    #[error("the bridge is already loaded into the running game but is not answering — the game has to be restarted (use Start game) to load it again")]
    AlreadyInjected,
    #[error("several games are running and the bridge never said which one is ours")]
    GameUnclear,
    #[error("injecting the bridge failed: {0}")]
    Inject(#[from] injector::InjectError),
}

impl LaunchError {
    /// The error as a command rejection the UI translates — the Display
    /// above stays for the logs.
    pub fn rejection(self) -> String {
        use appconfig::{app_messages as m, UiMsg};
        match self {
            LaunchError::LauncherMissing(path) => {
                UiMsg::new(m::LAUNCHER_MISSING).with("path", path)
            }
            LaunchError::Spawn(e) => UiMsg::new(m::LAUNCHER_FAILED).with("error", e),
            LaunchError::Timeout(s) => UiMsg::new(m::CONNECTION_TIMEOUT).with("seconds", s),
            LaunchError::WindowTimeout(s) => UiMsg::new(m::GAME_WINDOW_TIMEOUT).with("seconds", s),
            LaunchError::GameNotRunning => UiMsg::new(m::GAME_NOT_STARTED),
            LaunchError::AlreadyInjected => UiMsg::new(m::CONNECTION_STUCK),
            LaunchError::GameUnclear => UiMsg::new(m::GAME_UNCLEAR),
            LaunchError::Inject(e) => UiMsg::new(m::CONNECTION_LOAD_FAILED).with("error", e),
        }
        .into_rejection()
    }
}

/// Everything the CLR-host payload needs, resolved by the caller (the desktop
/// app knows where the bundled resources + runtime bundle live).
#[derive(Debug, Clone)]
pub struct InjectConfig {
    /// The native CLR-host payload DLL (`ruestmeister_Payload.dll`).
    pub payload_dll: PathBuf,
    /// Directory holding the managed loader shim (`ruestmeister_Loader.dll`).
    pub loader_dir: PathBuf,
    /// Our BepInEx runtime bundle (dotnet + BepInEx/…), outside the game folder.
    pub bundle_dir: PathBuf,
    /// The game's `build` directory (for GameAssembly + il2cpp metadata).
    pub game_dir: PathBuf,
    /// The launcher executable a cold start spawns, resolved from config.
    pub launcher_exe: PathBuf,
    /// Bridge HTTP port the plugin should listen on (from config).
    pub bridge_port: u16,
}

/// Max wait for the game's main window to appear after launch.
const WINDOW_TIMEOUT: Duration = Duration::from_secs(160);
/// Settle after a window we just watched APPEAR, so il2cpp is fully up before
/// we host a CLR. Hosting a CLR in a half-initialized il2cpp process kills the
/// game, so this is not a delay to trim on a cold start.
const INJECT_SETTLE: Duration = Duration::from_secs(12);
/// Settle when the window was ALREADY up before we looked. A game that has
/// been rendering since before the app asked about it is initialized by
/// definition, so the cold-start settle is pure latency here — it was the
/// single biggest cost of attaching, and of a launch that found the game
/// already running.
const ATTACHED_SETTLE: Duration = Duration::from_secs(1);

/// File name of the injected CLR-host payload, as it appears in the target's
/// module list. Used to tell "not injected yet" from "already injected", which
/// is what makes a failed attach explainable instead of a 150 s hang.
const PAYLOAD_MODULE: &str = "ruestmeister_Payload.dll";

/// Makes sure the game is running with the bridge answering, cold-starting
/// the whole chain if needed. `launcher_exe` is the configured launcher (see
/// `appconfig::Config::effective_launcher_exe`).
pub async fn ensure_game_running(
    link: &GameLink,
    launcher_exe: &Path,
) -> Result<LaunchOutcome, LaunchError> {
    if link.status().await.is_ok() {
        return Ok(LaunchOutcome::AlreadyRunning);
    }

    log::info!("bridge offline — cold-starting the game");
    stop_game().await;
    spawn_launcher(launcher_exe)?;

    let mut waited = Duration::ZERO;
    loop {
        // Poll FIRST — an instantly-ready bridge must not pay a sleep.
        if link.status().await.is_ok() {
            log::info!("game up, bridge answering after {}s", waited.as_secs());
            return Ok(LaunchOutcome::Started { seconds: waited.as_secs() });
        }
        if waited >= LAUNCH_TIMEOUT {
            return Err(LaunchError::Timeout(LAUNCH_TIMEOUT.as_secs()));
        }
        tokio::time::sleep(POLL_INTERVAL).await;
        waited += POLL_INTERVAL;
    }
}

/// Like [`ensure_game_running`], but brings the bridge up by **injection** —
/// no doorstop in the game folder. Cold-starts the stock game, waits for its
/// window (il2cpp up), then injects the CLR-host payload, which hosts BepInEx
/// from our bundle and loads the plugin.
pub async fn ensure_game_running_injected(
    link: &GameLink,
    cfg: &InjectConfig,
) -> Result<LaunchOutcome, LaunchError> {
    if link.status().await.is_ok() {
        return Ok(LaunchOutcome::AlreadyRunning);
    }

    // A running game without a bridge is the common case after an app restart
    // (or when the game was started by hand): injecting into it beats killing
    // a live session and starting over, so attaching wins whenever it can.
    // A game Windows keeps us out of is no reason to fail: ours starts beside it.
    if let Some(pid) = game_without_bridge().filter(|&pid| injector::can_open(pid)) {
        log::info!("bridge offline but {GAME_EXE} is running — attaching instead of restarting");
        return attach_to(link, cfg, pid).await;
    }

    // Every game left already carries the payload, so attaching cannot work
    // (see `attach_running_injected`). This is the one command that has another
    // move: restart the game — OURS. One we cannot tell is left alone, and the
    // new game starts beside it.
    if let Some(pid) = stuck_game(link, cfg.bridge_port).await {
        log::warn!(
            "{GAME_EXE} (pid {pid}) already carries {PAYLOAD_MODULE} but the bridge is silent — restarting the game, since re-injecting would do nothing"
        );
        stop_process(pid);
    }

    log::info!("bridge offline — cold-starting the game to inject the bridge");
    let _turn = INJECTING.lock().await;
    write_payload_config(cfg)?;
    if stop_launcher() {
        tokio::time::sleep(SETTLE_AFTER_KILL).await;
    }
    let known = running_games();
    spawn_launcher(&cfg.launcher_exe)?;
    let seconds = inject_and_await_bridge(link, cfg, Target::New { known }).await?;
    Ok(LaunchOutcome::Started { seconds })
}

/// Injects the bridge into a game that is **already running**, leaving the
/// session untouched — no kill, no launcher, no restart. This is what late
/// injection was built for: the payload installs its own one-shot plugin-load
/// trigger precisely because BepInEx's has long since fired.
///
/// Errors with [`LaunchError::GameNotRunning`] when there is no game to attach
/// to. A bridge that already answers is reported as
/// [`LaunchOutcome::AlreadyRunning`] rather than injected a second time — a
/// repeat `LoadLibraryW` only bumps the payload's refcount (`DllMain` does not
/// run again), so it would do nothing but cost a timeout.
pub async fn attach_running_injected(
    link: &GameLink,
    cfg: &InjectConfig,
) -> Result<LaunchOutcome, LaunchError> {
    if link.status().await.is_ok() {
        return Ok(LaunchOutcome::AlreadyRunning);
    }
    // THE case that made attaching look broken. The payload stays loaded for
    // the life of the game process, so a game that was injected once — by an
    // earlier run of this app, or by an attempt whose bridge later died — can
    // never be injected again: `LoadLibraryW` just bumps a refcount and
    // `DllMain` does not re-run. Every such attach used to inject nothing,
    // then poll a dead port for the full 150 s before failing with a timeout
    // that blamed the bridge. Detect it and say what actually has to happen.
    let Some(pid) = game_without_bridge() else {
        if !game_is_running() {
            return Err(LaunchError::GameNotRunning);
        }
        log::warn!(
            "{PAYLOAD_MODULE} is already loaded in {GAME_EXE} but the bridge is not answering — a re-injection would be a no-op, so the game needs a restart"
        );
        return Err(LaunchError::AlreadyInjected);
    };
    attach_to(link, cfg, pid).await
}

/// A running game our payload is not in yet, as far as we can see into it.
fn game_without_bridge() -> Option<u32> {
    let mut without: Vec<u32> = running_games()
        .into_iter()
        .filter(|&pid| !injector::has_module(pid, PAYLOAD_MODULE))
        .collect();
    // One we may enter first; one we may not still says why attaching fails.
    without.sort_by_key(|&pid| !injector::can_open(pid));
    without.first().copied()
}

/// Our game, whose bridge fell silent. The only game there is counts as ours
/// just while NO bridge answers: one that answers on another port is another
/// session's, and a second start must not close it.
async fn stuck_game(link: &GameLink, port: u16) -> Option<u32> {
    if link.game_pid().is_none() {
        for from in [appconfig::DEFAULT_BRIDGE_PORT, port] {
            if gamelink::ports::discover(from).await.is_some() {
                return None;
            }
        }
    }
    own_game(link).ok().flatten()
}

/// Whether a game runs that an attach could connect to.
pub fn can_attach() -> bool {
    game_without_bridge().is_some_and(injector::can_open)
}

async fn attach_to(
    link: &GameLink,
    cfg: &InjectConfig,
    pid: u32,
) -> Result<LaunchOutcome, LaunchError> {
    log::info!("attaching the bridge to the running {GAME_EXE} (pid {pid})");
    let _turn = INJECTING.lock().await;
    write_payload_config(cfg)?;
    // Warm only when the game is already RENDERING. A process that exists but
    // has not put a window up yet is still initializing il2cpp and must take
    // the cold-start settle like any other.
    let warm = injector::has_visible_window(pid);
    let seconds = inject_and_await_bridge(link, cfg, Target::Running { pid, warm }).await?;
    Ok(LaunchOutcome::Attached { seconds })
}

/// Held from writing the payload's config until its bridge answers: the files
/// are one set for the PC, so a second injection in between would hand its
/// port to the first game.
static INJECTING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// Which game an injection is for.
enum Target {
    /// One that already runs. `warm` says it was RENDERING before the caller
    /// looked, which decides the settle.
    Running { pid: u32, warm: bool },
    /// The one the launcher is about to start: any but those that ran before.
    New { known: Vec<u32> },
}

/// Waits for the game window (Unity/il2cpp initialized), settles, injects the
/// CLR-host payload, then polls until the bridge answers. Returns the seconds
/// spent waiting for the bridge.
///
/// Only the caller can say whether a running game is `warm`: this function
/// cannot tell a window that has been up for an hour from one that appeared
/// this frame. A cold start must take [`INJECT_SETTLE`] — hosting a CLR in a half-initialized il2cpp process
/// kills the game.
async fn inject_and_await_bridge(
    link: &GameLink,
    cfg: &InjectConfig,
    target: Target,
) -> Result<u64, LaunchError> {
    // Both Win32 calls block — keep them off the async runtime.
    let payload = cfg.payload_dll.clone();
    let game = tokio::task::spawn_blocking(move || -> Result<u32, LaunchError> {
        let (found, warm) = match target {
            Target::Running { pid, warm } => {
                (injector::wait_for_window(pid, WINDOW_TIMEOUT).then_some(pid), warm)
            }
            Target::New { known } => {
                (injector::wait_for_new_window(GAME_EXE, &known, WINDOW_TIMEOUT), false)
            }
        };
        let pid = found.ok_or(LaunchError::WindowTimeout(WINDOW_TIMEOUT.as_secs()))?;
        let settle = if warm { ATTACHED_SETTLE } else { INJECT_SETTLE };
        log::info!(
            "{GAME_EXE} (pid {pid}) window {} — settling {}s before injecting",
            if warm { "was already up" } else { "just appeared" },
            settle.as_secs()
        );
        std::thread::sleep(settle);
        injector::inject_dll(pid, &payload)?;
        log::info!("CLR-host payload injected into {GAME_EXE} (pid {pid})");
        Ok(pid)
    })
    .await
    .expect("inject task panicked")?;

    // By the clock: a poll that nobody answers takes seconds itself.
    let start = Instant::now();
    loop {
        // Poll FIRST — an instantly-ready bridge must not pay a sleep.
        if link.status().await.is_ok() {
            let waited = start.elapsed().as_secs();
            log::info!("injected bridge answering after {waited}s");
            return Ok(waited);
        }
        if !running_games().contains(&game) {
            log::warn!("{GAME_EXE} (pid {game}) closed before its bridge answered");
            return Err(LaunchError::GameNotRunning);
        }
        if start.elapsed() >= LAUNCH_TIMEOUT {
            return Err(LaunchError::Timeout(LAUNCH_TIMEOUT.as_secs()));
        }
        tokio::time::sleep(POLL_INTERVAL).await;
    }
}

/// Drops the payload's config where it reads it (`%TEMP%`): which BepInEx
/// bundle to host, where the loader shim is, and the game's data folder.
fn write_payload_config(cfg: &InjectConfig) -> std::io::Result<()> {
    let tmp = std::env::temp_dir();
    let save = |name: &str, text: &str| appconfig::write_atomic(&tmp.join(name), text.as_bytes());
    save("ruestmeister-bepinexdir.txt", &cfg.bundle_dir.to_string_lossy())?;
    save("ruestmeister-loaderdir.txt", &cfg.loader_dir.to_string_lossy())?;
    save("ruestmeister-gamedir.txt", &cfg.game_dir.to_string_lossy())?;
    save("ruestmeister-port.txt", &cfg.bridge_port.to_string())
}

/// The process id of every game that runs.
pub fn running_games() -> Vec<u32> {
    injector::find_processes(GAME_EXE)
}

/// The game `link` talks to: the process its bridge named, while that runs.
/// `None` when it is gone. A bridge that never named one (an older plugin, or
/// one that never answered) means the only game there is — with several it is
/// unclear, and nobody may guess: the other one is another account's.
pub fn own_game(link: &GameLink) -> Result<Option<u32>, LaunchError> {
    pick_own(link.game_pid(), &running_games())
}

fn pick_own(named: Option<u32>, running: &[u32]) -> Result<Option<u32>, LaunchError> {
    match (named, running) {
        (Some(pid), _) => Ok(running.contains(&pid).then_some(pid)),
        (None, []) => Ok(None),
        (None, [only]) => Ok(Some(*only)),
        (None, _) => Err(LaunchError::GameUnclear),
    }
}

/// Whether any game is up right now.
///
/// The question anything that would `taskkill` needs to ask first when it was
/// not the user who asked for it: setup locks on the plugin DLL and stops the
/// game to get it, which is fine for a button press and never fine for an
/// automatic check.
pub fn game_is_running() -> bool {
    !running_games().is_empty()
}

/// Closes the game `link` talks to and no other, then waits the settle a kill
/// needs (file locks, the port). Returns whether there was one to close.
pub async fn stop_own_game(link: &GameLink) -> Result<bool, LaunchError> {
    let Some(pid) = own_game(link)? else {
        return Ok(false);
    };
    log::info!("closing {GAME_EXE} (pid {pid})");
    stop_process(pid);
    tokio::time::sleep(SETTLE_AFTER_KILL).await;
    Ok(true)
}

/// EVERY game and the launcher, then the settle — for the doorstop start.
async fn stop_game() {
    if stop_game_processes() {
        tokio::time::sleep(SETTLE_AFTER_KILL).await;
    }
}

/// Stops EVERY game and the launcher (its Windows service stays): bridge setup
/// must not have the plugin DLL locked, and all games load the one file.
/// Returns whether anything was actually killed — only then do file locks
/// and the port need a settle; a no-op kill needs none (a cold start with
/// nothing running paid a flat 5 s for nothing).
pub fn stop_game_processes() -> bool {
    let games = taskkill(&["/IM", GAME_EXE]);
    stop_launcher() | games
}

/// Stops the launcher alone; the games it started run on.
fn stop_launcher() -> bool {
    LAUNCHER_PROCESSES.iter().fold(false, |killed, name| taskkill(&["/IM", name]) | killed)
}

fn stop_process(pid: u32) -> bool {
    taskkill(&["/PID", &pid.to_string()])
}

/// Exits 0 only when it terminated something; "not found" is a non-zero
/// status.
fn taskkill(which: &[&str]) -> bool {
    #[cfg(windows)]
    use std::os::windows::process::CommandExt;

    let mut kill = Command::new("taskkill");
    kill.arg("/F").args(which);
    #[cfg(windows)]
    kill.creation_flags(CREATE_NO_WINDOW);
    kill.output().map(|o| o.status.success()).unwrap_or(false)
}

/// Closes the launcher and opens it again WITHOUT a game, for the user to
/// choose an account in: one that started the game still open would refuse to
/// start another. The games run on.
pub async fn reopen_launcher(exe: &Path) -> Result<(), LaunchError> {
    if stop_launcher() {
        tokio::time::sleep(SETTLE_AFTER_KILL).await;
    }
    run_launcher(exe, &[])
}

/// Has the open launcher start the game with the account it shows. It takes
/// the command from a second call of itself. Never close it for this: it
/// saves a switched account seconds later, and would start the one before.
pub fn start_shown_account(exe: &Path) -> Result<(), LaunchError> {
    spawn_launcher(exe)
}

/// Injects the bridge into the game that comes up beside those in `known`,
/// whoever started it.
pub async fn inject_new_game(
    link: &GameLink,
    cfg: &InjectConfig,
    known: Vec<u32>,
) -> Result<LaunchOutcome, LaunchError> {
    let _turn = INJECTING.lock().await;
    write_payload_config(cfg)?;
    let seconds = inject_and_await_bridge(link, cfg, Target::New { known }).await?;
    Ok(LaunchOutcome::Started { seconds })
}

fn spawn_launcher(exe: &Path) -> Result<(), LaunchError> {
    run_launcher(exe, &[GAME_ID_ARG, TRAY_START_ARG])
}

fn run_launcher(exe: &Path, args: &[&str]) -> Result<(), LaunchError> {
    if !exe.exists() {
        return Err(LaunchError::LauncherMissing(exe.display().to_string()));
    }
    #[cfg(windows)]
    use std::os::windows::process::CommandExt;

    let mut launch = Command::new(exe);
    launch.args(args).env_remove(ELECTRON_RUN_AS_NODE);
    #[cfg(windows)]
    launch.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    launch.spawn()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_named_game_is_ours_and_no_other() {
        assert_eq!(pick_own(Some(7), &[5, 7]).unwrap(), Some(7));
        // Ours is gone: the game left over belongs to another account.
        assert_eq!(pick_own(Some(7), &[5]).unwrap(), None);
    }

    #[test]
    fn an_unnamed_game_is_ours_only_when_it_is_the_only_one() {
        assert_eq!(pick_own(None, &[]).unwrap(), None);
        assert_eq!(pick_own(None, &[5]).unwrap(), Some(5));
        assert!(matches!(pick_own(None, &[5, 7]), Err(LaunchError::GameUnclear)));
    }
}
