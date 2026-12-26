//! Brings the game up autonomously.
//!
//! The launcher (PlariumPlay) auto-starts the game only on a COLD start
//! with `-gameid`: its web layer then receives an `action=startGame`
//! launch query. If it is already running, the same arguments merely open
//! the game's page and wait for a manual click — so a full stop of the
//! launcher processes first is not cleanup, it is the mechanism.

use gamelink::GameLink;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

/// The launcher's id for Raid: Shadow Legends.
const GAME_ID_ARG: &str = "-gameid=101";
const TRAY_START_ARG: &str = "-tray-start";

/// VS Code's extension host exports this; an Electron app spawned with it
/// runs as plain Node and breaks the launcher. Strip it defensively —
/// whoever our parent process is.
const ELECTRON_RUN_AS_NODE: &str = "ELECTRON_RUN_AS_NODE";

/// Processes of the game + launcher chain, kill order. The launcher's
/// Windows service (PlariumPlayClientService) stays untouched.
const GAME_PROCESSES: [&str; 3] = [GAME_EXE, "PlariumPlay.exe", "PlariumPlay.NetHost.exe"];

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
    //
    // Unless the payload is ALREADY in that process — then attaching cannot
    // work at all (see `attach_running_injected`), and this is the one command
    // that has another move available: restart the game. Falling through to the
    // cold start below is exactly what "Start game" promises, so it does that
    // instead of surfacing an error the user would have to act on by hand.
    if let Some(pid) = injector::find_process(GAME_EXE) {
        if injector::has_module(pid, PAYLOAD_MODULE) {
            log::warn!(
                "{GAME_EXE} (pid {pid}) already carries {PAYLOAD_MODULE} but the bridge is silent — restarting the game, since re-injecting would do nothing"
            );
        } else {
            log::info!(
                "bridge offline but {GAME_EXE} is running — attaching instead of restarting"
            );
            return attach_running_injected(link, cfg).await;
        }
    }

    log::info!("bridge offline — cold-starting the game to inject the bridge");
    write_payload_config(cfg)?;
    stop_game().await;
    spawn_launcher(&cfg.launcher_exe)?;

    // Cold start by construction: we just killed whatever was there and asked
    // the launcher for a fresh process, so the window we wait for is one we
    // watch appear and needs the full settle.
    let seconds = inject_and_await_bridge(link, cfg, false).await?;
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
    let Some(pid) = injector::find_process(GAME_EXE) else {
        return Err(LaunchError::GameNotRunning);
    };

    // THE case that made attaching look broken. The payload stays loaded for
    // the life of the game process, so a game that was injected once — by an
    // earlier run of this app, or by an attempt whose bridge later died — can
    // never be injected again: `LoadLibraryW` just bumps a refcount and
    // `DllMain` does not re-run. Every such attach used to inject nothing,
    // then poll a dead port for the full 150 s before failing with a timeout
    // that blamed the bridge. Detect it and say what actually has to happen.
    if injector::has_module(pid, PAYLOAD_MODULE) {
        log::warn!(
            "{PAYLOAD_MODULE} is already loaded in {GAME_EXE} (pid {pid}) but the bridge is not answering — a re-injection would be a no-op, so the game needs a restart"
        );
        return Err(LaunchError::AlreadyInjected);
    }

    log::info!("attaching the bridge to the running {GAME_EXE} (pid {pid})");
    write_payload_config(cfg)?;
    // Warm only when the game is already RENDERING. A process that exists but
    // has not put a window up yet is still initializing il2cpp and must take
    // the cold-start settle like any other.
    let warm = injector::has_visible_window(pid);
    let seconds = inject_and_await_bridge(link, cfg, warm).await?;
    Ok(LaunchOutcome::Attached { seconds })
}

/// Waits for the game window (Unity/il2cpp initialized), settles, injects the
/// CLR-host payload, then polls until the bridge answers. Returns the seconds
/// spent waiting for the bridge.
///
/// `warm` says whether the caller is injecting into a game that was ALREADY
/// running before it looked, and it decides the settle. Only the caller can
/// answer it: this function cannot tell a window that has been up for an hour
/// from one that appeared this frame, and probing for one here would also see
/// the process a cold start is in the middle of killing. A cold start must
/// take [`INJECT_SETTLE`] — hosting a CLR in a half-initialized il2cpp process
/// kills the game.
async fn inject_and_await_bridge(
    link: &GameLink,
    cfg: &InjectConfig,
    warm: bool,
) -> Result<u64, LaunchError> {
    // Both Win32 calls block — keep them off the async runtime.
    let payload = cfg.payload_dll.clone();
    tokio::task::spawn_blocking(move || -> Result<(), LaunchError> {
        let pid = injector::wait_for_main_window(GAME_EXE, WINDOW_TIMEOUT)
            .ok_or(LaunchError::WindowTimeout(WINDOW_TIMEOUT.as_secs()))?;
        let settle = if warm { ATTACHED_SETTLE } else { INJECT_SETTLE };
        log::info!(
            "{GAME_EXE} (pid {pid}) window {} — settling {}s before injecting",
            if warm { "was already up" } else { "just appeared" },
            settle.as_secs()
        );
        std::thread::sleep(settle);
        injector::inject_dll(pid, &payload)?;
        log::info!("CLR-host payload injected into {GAME_EXE} (pid {pid})");
        Ok(())
    })
    .await
    .expect("inject task panicked")?;

    let mut waited = Duration::ZERO;
    loop {
        // Poll FIRST — an instantly-ready bridge must not pay a sleep.
        if link.status().await.is_ok() {
            log::info!("injected bridge answering after {}s", waited.as_secs());
            return Ok(waited.as_secs());
        }
        if waited >= LAUNCH_TIMEOUT {
            return Err(LaunchError::Timeout(LAUNCH_TIMEOUT.as_secs()));
        }
        tokio::time::sleep(POLL_INTERVAL).await;
        waited += POLL_INTERVAL;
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

/// Whether the game itself is up right now.
///
/// The question anything that would `taskkill` needs to ask first when it was
/// not the user who asked for it: setup locks on the plugin DLL and stops the
/// game to get it, which is fine for a button press and never fine for an
/// automatic check.
pub fn game_is_running() -> bool {
    injector::find_process(GAME_EXE).is_some()
}

/// [`stop_game_processes`], then the settle a kill needs before the game is
/// started again (file locks, the port) — none when nothing was running.
pub async fn stop_game() {
    if stop_game_processes() {
        tokio::time::sleep(SETTLE_AFTER_KILL).await;
    }
}

/// Stops the game + launcher chain (the launcher's Windows service stays).
/// Also used by bridge setup, which must not have the plugin DLL locked.
/// Returns whether anything was actually killed — only then do file locks
/// and the port need a settle; a no-op kill needs none (a cold start with
/// nothing running paid a flat 5 s for nothing).
pub fn stop_game_processes() -> bool {
    #[cfg(windows)]
    use std::os::windows::process::CommandExt;

    let mut killed = false;
    for name in GAME_PROCESSES {
        let mut kill = Command::new("taskkill");
        kill.args(["/F", "/IM", name]);
        #[cfg(windows)]
        kill.creation_flags(CREATE_NO_WINDOW);
        // taskkill exits 0 only when it terminated something; "not found"
        // is a non-zero status and needs no settle.
        killed |= kill.output().map(|o| o.status.success()).unwrap_or(false);
    }
    killed
}

fn spawn_launcher(exe: &Path) -> Result<(), LaunchError> {
    if !exe.exists() {
        return Err(LaunchError::LauncherMissing(exe.display().to_string()));
    }
    #[cfg(windows)]
    use std::os::windows::process::CommandExt;

    let mut launch = Command::new(exe);
    launch.args([GAME_ID_ARG, TRAY_START_ARG]).env_remove(ELECTRON_RUN_AS_NODE);
    #[cfg(windows)]
    launch.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    launch.spawn()?;
    Ok(())
}
