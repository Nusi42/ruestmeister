//! Live smoke test for the sell-staging driver. Runs against an injected,
//! logged-in client and SELLS NOTHING — it ticks pieces in the game's sell
//! screen, prints the report, then (unless `--keep`) presses the panel's
//! Cancel so the game is left as found.
//!
//! ```text
//! cargo run -p autopilot --example sell_stage_smoke -- artifacts 31,29
//! cargo run -p autopilot --example sell_stage_smoke -- accessories 77 --keep
//! cargo run -p autopilot --example sell_stage_smoke -- status
//! cargo run -p autopilot --example sell_stage_smoke -- show accessories 77 61 10
//! cargo run -p autopilot --example sell_stage_smoke -- list accessories
//! ```
//!
//! `show` is Mirror's app → game half OUTSIDE sell mode: it opens the piece's
//! info panel (refused in sell mode, where the same click ticks) and prints
//! how long that took and the status read back — the live check for
//! `sell_stage::show`. `list` prints what the tab lists, group by group, with
//! the filter flags — the first thing to run when a piece is reported "not
//! in this tab's list".
//!
//! Kept as an example rather than a test: it needs the real game.

use autopilot::sell_stage::{self, Family, GroupHint};
use gamelink::GameLink;

fn main() {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("building a tokio runtime");
    runtime.block_on(run());
}

async fn run() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
    match link.status().await {
        Ok(s) => println!("bridge up: {s:?}"),
        Err(e) => {
            eprintln!("bridge not reachable: {e}");
            return;
        }
    }

    let verb = args.first().map(String::as_str).unwrap_or("status");
    if verb == "status" {
        println!("{:?}", sell_stage::status(&link).await);
        return;
    }
    if verb == "cancel" {
        println!("cancel: {:?}", sell_stage::cancel(&link, &mut None).await);
        println!("{:?}", sell_stage::status(&link).await);
        return;
    }
    // A family is spelled the way the wire spells it — `Family::from_str`.
    let family_arg = |i: usize| args.get(i).and_then(|s| s.parse::<Family>().ok());
    if verb == "list" {
        let Some(family) = family_arg(1) else {
            eprintln!("list <artifacts|accessories>");
            return;
        };
        match sell_stage::listing(&link, family).await {
            Ok(listing) => {
                println!(
                    "{:?}: equipped filter {:?}, storage filter {:?}",
                    listing.family, listing.equipped_filter, listing.storage_filter
                );
                for (group, ids) in &listing.groups {
                    println!("  {group}: {} item(s) {ids:?}", ids.len());
                }
            }
            Err(e) => println!("listing failed: {e}"),
        }
        return;
    }
    if verb == "show" {
        let int = |i: usize| args.get(i).and_then(|s| s.trim().parse::<i64>().ok());
        let (Some(family), Some(id)) = (family_arg(1), int(2)) else {
            eprintln!("show <artifacts|accessories> <id> [<set> [<faction>]]");
            return;
        };
        // The app passes the piece's set and faction so the walk starts at
        // its group; here they are optional, to time both ways.
        let hint = int(3).map(|set| GroupHint { set, faction: int(4).unwrap_or(0) });
        let started = std::time::Instant::now();
        match sell_stage::show(&link, family, id, hint).await {
            Ok(()) => println!("shown in {:?}", started.elapsed()),
            Err(e) => println!("show failed: {e}"),
        }
        println!("status: {:?}", sell_stage::status(&link).await);
        return;
    }
    let Some(family) = family_arg(0) else {
        eprintln!(
            "unknown verb '{verb}' — artifacts | accessories | status | cancel | list | show"
        );
        return;
    };
    let ids: Vec<i64> = args
        .get(1)
        .map(|s| s.split(',').filter_map(|p| p.trim().parse().ok()).collect())
        .unwrap_or_default();
    let keep = args.iter().any(|a| a == "--keep");

    // Run twice on purpose: the first round walks the tab, the second finds
    // it remembered (the app keeps `TabCache` between rounds the same way)
    // and should only re-read the cells it would click — none.
    let mut cache = None;
    for round in ["walk", "remembered"] {
        let started = std::time::Instant::now();
        match sell_stage::sync(&link, family, &ids, &std::collections::HashMap::new(), &mut cache)
            .await
        {
            Ok(report) => println!("{round} round ({:?}): {report:#?}", started.elapsed()),
            Err(e) => println!("sync failed: {e}"),
        }
    }
    println!("status: {:?}", sell_stage::status(&link).await);
    if !keep {
        println!("cancel: {:?}", sell_stage::cancel(&link, &mut cache).await);
        println!("status after cancel: {:?}", sell_stage::status(&link).await);
    }
}
