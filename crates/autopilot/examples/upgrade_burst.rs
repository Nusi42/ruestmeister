//! Steps one piece through upgrade targets, the way a player clicks
//! "Upgrade 1 Level" a few times in the game — the load the background sync has to absorb. Used to
//! measure what the app costs the game while gear changes (`/pump-stats`
//! `slowFrames` / `worstGapMs`, and the app log's `store sync phases` lines).
//!
//! **Spends silver and cannot be undone.** Pick cheap pieces: low rank and
//! rarity, a low target (0 -> 4 costs a few thousand silver on a rank-1 piece).
//!
//! ```text
//! cargo run -p autopilot --example upgrade_burst -- <id> <gap-seconds> <target> [<target> …] --yes
//! ```
//!
//! e.g. `<id> 3 1 2 3 4` takes the piece 0 -> 1 -> 2 -> 3 -> 4, 3 s apart.

use std::time::Duration;

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if !args.iter().any(|a| a == "--yes") {
        eprintln!("refusing: upgrading spends silver on the live account.\nAdd --yes to go ahead.");
        std::process::exit(2);
    }
    let nums: Vec<i64> = args.iter().filter_map(|a| a.parse().ok()).collect();
    let [id, gap, targets @ ..] = nums.as_slice() else {
        eprintln!("usage: upgrade_burst <id> <gap-seconds> <target> [<target> …] --yes");
        std::process::exit(2);
    };
    if targets.is_empty() {
        eprintln!("usage: upgrade_burst <id> <gap-seconds> <target> [<target> …] --yes");
        std::process::exit(2);
    }
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("building a tokio runtime");
    runtime.block_on(async {
        let link = gamelink::GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
        for (i, target) in targets.iter().enumerate() {
            if i > 0 {
                tokio::time::sleep(Duration::from_secs(*gap as u64)).await;
            }
            match autopilot::upgrade::to_level(&link, *id, *target, false).await {
                Ok(o) => println!(
                    "piece {id}: level {} -> {}, {:.0} silver",
                    o.level_before, o.level_after, o.silver
                ),
                Err(e) => println!("piece {id}: {e}"),
            }
        }
    });
}
