//! Attaches the bridge to an already-running game from the command line —
//! the headless twin of Home's "Attach to running game" button, for testing
//! the late-injection path without driving the UI:
//!
//!   cargo run -p autopilot --release --example attach
//!
//! With several games open, one bridge port is one game:
//!
//!   … --example attach -- start 42791   the app's Start game, on this port
//!   … --example attach -- attach 42791  the first game without a bridge
//!   … --example attach -- stop 42791    closes the game behind this port only
//!
//! `start` and `stop` close things: Plarium Play, and a game (see
//! `autopilot::launcher`). Resolves the same paths the app does: the runtime bundle and game dir from
//! the app config (`%APPDATA%\ruestmeister\config.toml`), the payload and
//! loader from this repo's dev build output (`npm run bridge:inject` produces
//! both). Requires a running `Raid.exe` WITHOUT a bridge; refuses politely
//! when the bridge already answers.
//!
//! The payload's own side of the story lands in `%TEMP%\ruestmeister-clrhost.log`.

use std::path::{Path, PathBuf};

fn main() {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("runtime builds")
        .block_on(attach());
}

async fn attach() {
    let repo = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .and_then(|p| p.parent())
        .expect("repo root")
        .to_path_buf();
    let config_path = PathBuf::from(std::env::var("APPDATA").expect("APPDATA set"))
        .join("ruestmeister")
        .join("config.toml");
    let config = appconfig::Config::load(&config_path);

    // The dev build output `npm run bridge:inject` produces. This example
    // lives in `<target>/release/examples/`, so its sibling build dir finds
    // the payload whatever the target dir is set to.
    let payload_dll = [
        std::env::current_exe()
            .ok()
            .and_then(|e| e.parent().and_then(|p| p.parent()).map(Path::to_path_buf))
            .map(|d| d.join("ruestmeister_Payload.dll")),
        Some(repo.join("target/release/ruestmeister_Payload.dll")),
    ]
    .into_iter()
    .flatten()
    .find(|p| p.exists())
    .expect("ruestmeister_Payload.dll not built — run `npm run bridge:inject` once");
    let loader_dir = repo.join("clrhost-loader/out");
    assert!(
        loader_dir.join("ruestmeister_Loader.dll").exists(),
        "ruestmeister_Loader.dll not built — run `npm run bridge:inject` once"
    );

    let cfg = autopilot::launcher::InjectConfig {
        payload_dll,
        loader_dir,
        bundle_dir: config.effective_bundle_dir(),
        game_dir: config.effective_game_dir().expect("game installation found"),
        launcher_exe: config.effective_launcher_exe(),
        bridge_port: std::env::args()
            .nth(2)
            .map_or(config.ports.bridge, |p| p.parse().expect("a port number")),
    };
    println!("payload : {}", cfg.payload_dll.display());
    println!("loader  : {}", cfg.loader_dir.display());
    println!("bundle  : {}", cfg.bundle_dir.display());
    println!("game    : {}", cfg.game_dir.display());
    println!("port    : {}\n", cfg.bridge_port);

    let link = gamelink::GameLink::localhost(cfg.bridge_port);
    // Names the game, so `stop` cannot take another one for it.
    let _ = link.status().await;
    println!("games   : {:?}, ours {:?}", autopilot::launcher::running_games(), link.game_pid());
    let done = match std::env::args().nth(1).as_deref() {
        None | Some("attach") => autopilot::launcher::attach_running_injected(&link, &cfg).await,
        Some("start") => autopilot::launcher::ensure_game_running_injected(&link, &cfg).await,
        Some("stop") => {
            println!("stopped : {:?}", autopilot::launcher::stop_own_game(&link).await);
            println!("games   : {:?}", autopilot::launcher::running_games());
            return;
        }
        Some(other) => panic!("start, attach or stop — not {other}"),
    };
    match done {
        Ok(outcome) => {
            let _ = link.status().await;
            println!("\n{outcome:?}, game {:?}", link.game_pid());
        }
        Err(e) => {
            eprintln!("\nfailed: {e}");
            std::process::exit(1);
        }
    }
}
