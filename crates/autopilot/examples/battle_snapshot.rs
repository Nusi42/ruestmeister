//! The RUNNING fight's snapshot (`autopilot::battle::read`) as JSON on
//! stdout, and what the read cost on stderr — the check for any change to
//! how a snapshot is read: dump it before and after against one paused
//! fight, and the two files must not differ. READ-ONLY.
//!
//!   cargo run -p autopilot --example battle_snapshot > snapshot.json

use gamelink::GameLink;

fn main() {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("building a tokio runtime");
    runtime.block_on(async {
        let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
        // The first read of a process also fetches the game's name tables;
        // the second is what a poll costs.
        for pass in ["first", "again"] {
            let t = std::time::Instant::now();
            match autopilot::battle::read(&link).await {
                Ok(snap) => {
                    eprintln!("{pass}: {} ms", t.elapsed().as_millis());
                    if pass == "again" {
                        println!("{}", serde_json::to_string_pretty(&snap).unwrap_or_default());
                    }
                }
                Err(e) => eprintln!("battle state: {e}"),
            }
        }
    });
}
