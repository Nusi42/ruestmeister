//! Live rig for Live Arena, against an injected, logged-in client:
//!
//! ```text
//! cargo run -p autopilot --example live_arena_smoke -- state
//! cargo run -p autopilot --example live_arena_smoke -- claim --yes
//! cargo run -p autopilot --example live_arena_smoke -- refill <max gems> --yes
//! cargo run -p autopilot --example live_arena_smoke -- play <pool ids> [ban type ids] [leader ids] --yes
//! ```
//!
//! Ids are comma lists. `play` SPENDS A TOKEN and fights a real player: it
//! searches, drafts from the pool in order (bans the first of the type ids
//! they hold, leads with the first leader still in play), plays the battle
//! on Auto and prints each step with its time. `claim`, `refill` and `play`
//! change the account, so they run only with `--yes` (as `confirmWrite` asks
//! in `scripts/bridge-port.mjs`). Kept as an example: it needs the real game
//! and must never run in `cargo test`.

use autopilot::live_arena::{self, DraftPlan, FindOutcome};
use gamelink::GameLink;
use std::time::{Duration, Instant};

fn main() {
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("building a tokio runtime")
        .block_on(run());
}

fn ids(s: Option<String>) -> Vec<i64> {
    s.unwrap_or_default().split(',').filter_map(|x| x.trim().parse().ok()).collect()
}

async fn run() {
    let all: Vec<String> = std::env::args().skip(1).collect();
    let yes = all.iter().any(|a| a == "--yes");
    let mut args = all.into_iter().filter(|a| a != "--yes");
    let cmd = args.next().unwrap_or_default();
    if matches!(cmd.as_str(), "claim" | "refill" | "play") && !yes {
        eprintln!("`{cmd}` changes the account — add --yes to run it");
        return;
    }
    let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
    if let Err(e) = link.status().await {
        eprintln!("bridge not reachable: {e}");
        return;
    }
    let t0 = Instant::now();
    let at = || format!("{:>6.1}s", t0.elapsed().as_secs_f64());
    match cmd.as_str() {
        "state" => match live_arena::state(&link).await {
            Ok(s) => println!("{}", serde_json::to_string_pretty(&s).unwrap_or_default()),
            Err(e) => eprintln!("state: {e}"),
        },
        "claim" => println!("{:?}", live_arena::claim(&link, true).await),
        "refill" => {
            let gems = args.next().and_then(|g| g.parse().ok()).unwrap_or(0);
            match live_arena::refill(&link, gems, None).await {
                Ok(r) => println!("{}", serde_json::to_string_pretty(&r).unwrap_or_default()),
                Err(e) => eprintln!("refill: {e}"),
            }
        }
        "play" => {
            let plan = DraftPlan {
                pool: ids(args.next()),
                bans: ids(args.next()),
                leaders: ids(args.next()),
                calls: Vec::new(),
                roles: Vec::new(),
                roles_each: false,
            };
            match live_arena::find(&link, Duration::from_secs(180), false).await {
                Ok(FindOutcome::Draft) => println!("{} draft open", at()),
                other => {
                    println!("{} find: {other:?}", at());
                    return;
                }
            }
            match live_arena::draft(&link, &plan, Duration::from_secs(600)).await {
                Ok(d) => {
                    println!("{} draft: {}", at(), serde_json::to_string(&d).unwrap_or_default())
                }
                Err(e) => eprintln!("{} draft: {e}", at()),
            }
            loop {
                match live_arena::finish(&link, Duration::from_secs(5), true).await {
                    Ok(Some(r)) => {
                        println!(
                            "{} result: {}",
                            at(),
                            serde_json::to_string(&r).unwrap_or_default()
                        );
                        break;
                    }
                    Ok(None) if t0.elapsed() < Duration::from_secs(45 * 60) => {}
                    other => {
                        println!("{} finish: {other:?}", at());
                        break;
                    }
                }
            }
        }
        _ => {
            eprintln!("usage: state | claim | refill <gems> | play <pool> [bans] [leaders] (--yes)")
        }
    }
}
