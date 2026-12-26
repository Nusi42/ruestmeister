//! Live smoke test for the dungeon driver + the truth verifier's navigation
//! section. Runs against an injected, logged-in client:
//!
//! ```text
//! cargo run -p autopilot --example dungeon_smoke -- dragon 0
//! ```
//!
//! It performs ONE dungeon run (energy cost) and prints the result, then the
//! navigation truth checks. Kept as an example rather than a test: it needs the
//! real game, so it must never run in a normal `cargo test`.

use autopilot::dungeon;
use gamelink::GameLink;
use std::time::Duration;

fn main() {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("building a tokio runtime");
    runtime.block_on(run());
}

async fn run() {
    let mut args = std::env::args().skip(1);
    let region = args.next().unwrap_or_else(|| "dragon".to_owned());
    let row: usize = args.next().and_then(|s| s.parse().ok()).unwrap_or(0);

    let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
    match link.status().await {
        Ok(s) => println!("bridge up: {s:?}"),
        Err(e) => {
            eprintln!("bridge not reachable: {e}");
            return;
        }
    }

    println!("--- dungeon run: region={region} row={row}");
    match dungeon::run_once(&link, &region, row, true, Duration::from_secs(240)).await {
        Ok(result) => println!("result: {result:?}"),
        Err(e) => eprintln!("dungeon run failed: {e}"),
    }
}
