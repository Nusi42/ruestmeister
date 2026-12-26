//! Prints what a routine's key legs read (`autopilot::key_state`) from an
//! injected, logged-in client — a READ, nothing is set:
//!
//! ```text
//! cargo run -p autopilot --example key_state -- [<region> <difficulty> <id,id,…>]… [--secret <id,id,…>] [--forest <difficulty>] [--hydra]
//! ```
//!
//! Each `<region> <difficulty> <ids>` triple is one Faction Wars ladder to
//! look at (the stage corpus's region key, ladder key and its stage ids in
//! order); `--secret` lists Doom Tower stage ids whose wins this rotation are
//! wanted; `--forest Hard` reads every Grim Forest slot of
//! that difficulty, which OPENS its map and may switch its difficulty
//! dropdown (a screen, nothing spent); `--hydra` prints only the champions who
//! fought the Hydra this rotation (`heroes_selection::hydra_used_heroes`). Kept as an example: it needs the real game and must never run in
//! `cargo test`.

use autopilot::key_state::{read_key_state, LadderAsk};
use gamelink::GameLink;

fn ids(s: &str) -> Vec<i64> {
    s.split(',').filter_map(|x| x.trim().parse().ok()).collect()
}

fn main() {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("building a tokio runtime")
        .block_on(async {
            let args: Vec<String> = std::env::args().skip(1).collect();
            let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
            if args.iter().any(|a| a == "--hydra") {
                let used = autopilot::heroes_selection::hydra_used_heroes(&link).await;
                println!("{}", serde_json::to_string(&used).unwrap_or_default());
                return;
            }
            let (mut ladders, mut secret) = (Vec::new(), Vec::new());
            let forest = args.iter().position(|a| a == "--forest").and_then(|i| args.get(i + 1));
            let mut i = 0;
            while i < args.len() {
                if args[i] == "--forest" {
                    i += 2;
                } else if args[i] == "--secret" {
                    secret = args.get(i + 1).map(|s| ids(s)).unwrap_or_default();
                    i += 2;
                } else if i + 2 < args.len() {
                    ladders.push(LadderAsk {
                        region: args[i].clone(),
                        difficulty: args[i + 1].clone(),
                        ids: ids(&args[i + 2]),
                    });
                    i += 3;
                } else {
                    break;
                }
            }
            let state = read_key_state(&link, &ladders, &secret, forest.map(String::as_str)).await;
            println!("{}", serde_json::to_string_pretty(&state).unwrap_or_default());
        });
}
