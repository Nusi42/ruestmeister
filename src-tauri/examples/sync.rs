//! Headless account sync — the app's Sync button without the app:
//!
//!   cargo run -p ruestmeister --example sync -- [db=<path>] [port=<bridge port>]
//!
//! Drives the SAME read-only capture as the UI (`store::sync_account`:
//! vault, champions, oracle sheets incl. Mythical metamorph alt forms)
//! against the app's own `index.db` (default: %APPDATA%\ruestmeister\index.db).
//! Needs the game running with the bridge attached.

fn main() {
    let mut db: Option<std::path::PathBuf> = None;
    let mut port: u16 = 42790;
    for a in std::env::args().skip(1) {
        match a.split_once('=') {
            Some(("db", v)) => db = Some(v.into()),
            Some(("port", v)) => port = v.parse().expect("port is a number"),
            _ => panic!("usage: sync [db=<path>] [port=<bridge port>]"),
        }
    }
    let db = db.unwrap_or_else(|| {
        let appdata = std::env::var("APPDATA").expect("APPDATA is set on Windows");
        std::path::Path::new(&appdata).join("ruestmeister").join("index.db")
    });
    let store = ruestmeister_lib::store::Store::open(&db).expect("index.db opens");
    let link = gamelink::GameLink::new(format!("http://localhost:{port}"));
    let report = tauri::async_runtime::block_on(async {
        ruestmeister_lib::store::sync_account(
            &link,
            &store,
            true,
            &mut |p| println!("  {:?} {}/{} ({:.0}%)", p.phase, p.done, p.total, p.share * 100.0),
            &mut || println!("  vault + roster stored"),
        )
        .await
    })
    .expect("sync succeeds (is the game running with the bridge up?)");
    println!(
        "synced {} ({}): {} artifacts · {} champions · oracle {} ok ({} reused) / {} failed · league {}",
        report.account_id,
        report.label.as_deref().unwrap_or("-"),
        report.artifacts,
        report.champions,
        report.oracle_ok,
        report.oracle_reused,
        report.oracle_failed,
        report.league,
    );
}
