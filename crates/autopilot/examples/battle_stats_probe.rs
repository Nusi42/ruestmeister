//! Drives ONE dungeon fight turn by turn and dumps `BattleContext.Statistics`
//! after each turn — the hunt for the game's OWN per-champion damage-dealt
//! counter (the result screen shows one per champion, so the engine keeps it
//! somewhere; `BattleHero.DamageTaken` is the only per-unit total found so far).
//!
//! ```text
//! cargo run -p autopilot --example battle_stats_probe -- dragon 0 [turns]
//! ```
//!
//! Same rig as `battle_probe`: the fight starts in MANUAL mode and advances
//! with the one-turn Auto flick, so every read happens against a frozen
//! state. A fight already running is joined instead of started. It prints
//! the BattleContext's field list once, the `Statistics` dump each turn, one
//! level under every member of it that carries structure (a list or
//! dictionary), and the first entries of each dictionary (the `#N` element
//! hop, as the SSOT's Challenges note says reference-type entries need).

use autopilot::{battle_drive, dungeon};
use gamelink::{surface::surface, GameLink};
use serde_json::Value;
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
    let turns: usize = args.next().and_then(|s| s.parse().ok()).unwrap_or(6);
    // Any further argument names a member to dump under each dictionary entry
    // (and that member's own first entry when it is a dictionary itself) —
    // the field names come from the previous run's dump, never from code.
    let members: Vec<String> = args.collect();

    let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
    match link.status().await {
        Ok(s) => println!("bridge up: {s:?}"),
        Err(e) => {
            eprintln!("bridge not reachable: {e}");
            return;
        }
    }

    let b = &surface().battle;
    // Join a fight already running rather than starting one.
    if link.context_inspect(&b.dialog, None).await.is_ok() {
        println!("--- a fight is running; probing it as it stands");
    } else {
        println!("--- region {region} / stage row {row}");
        if let Err(e) = dungeon::open_region(&link, &region).await {
            eprintln!("open_region failed: {e}");
            return;
        }
        if let Err(e) = dungeon::open_stage(&link, row).await {
            eprintln!("open_stage failed: {e}");
            return;
        }
        match dungeon::fill_squad(&link, 12).await {
            Ok(ids) => println!("squad: {ids:?}"),
            Err(e) => {
                eprintln!("fill_squad failed: {e}");
                return;
            }
        }
        println!("--- starting battle in MANUAL mode");
        if let Err(e) = dungeon::start_battle(&link, Default::default()).await {
            eprintln!("start_battle failed: {e}");
            return;
        }
        // The battle scene loads for a few seconds; the HUD context exists
        // only once it is up. Force manual the instant it does.
        let mut forced = None;
        for _ in 0..120 {
            tokio::time::sleep(Duration::from_millis(500)).await;
            match battle_drive::ensure_manual(&link).await {
                Ok(v) => {
                    forced = Some(v);
                    break;
                }
                Err(_) => continue,
            }
        }
        match forced {
            Some(true) => println!("Auto was ON — forced to manual"),
            Some(false) => println!("already manual"),
            None => {
                println!("never reached the battle HUD");
                return;
            }
        }
        // The remembered Auto flag lands a beat AFTER the HUD comes up: a
        // read in that window says "manual" and the fight then runs off on
        // its own (seen, three fights over in seconds). Ask again
        // once the scene has settled.
        tokio::time::sleep(Duration::from_millis(2000)).await;
        match battle_drive::ensure_manual(&link).await {
            Ok(true) => println!("Auto came on after the HUD — forced to manual again"),
            Ok(false) => println!("still manual"),
            Err(e) => println!("second manual check failed: {e}"),
        }
    }

    // The BattleContext is the parent of the state path.
    let ctx_path = b.state_path.rsplit_once('/').map(|(p, _)| p.to_owned()).unwrap_or_default();
    match read_retry(&link, &b.dialog, &ctx_path).await {
        Some(v) => println!("=== BattleContext fields ===\n{}", field_list(&v)),
        None => println!("context dump failed"),
    }
    let stats_path = format!("{ctx_path}/Statistics");
    for turn in 0..=turns {
        if turn > 0 {
            match battle_drive::flick_auto(&link).await {
                Ok(r) => println!("[turn {turn}] flick: acted={} {}", r.acted, r.detail),
                Err(e) => {
                    println!("[turn {turn}] flick failed: {e} (battle likely over)");
                    return;
                }
            }
            tokio::time::sleep(Duration::from_millis(900)).await;
        }
        let Some(v) = read_retry(&link, &b.dialog, &stats_path).await else {
            println!("[turn {turn}] Statistics read failed");
            continue;
        };
        println!("=== [turn {turn}] Statistics ===\n{}", field_list(&v));
        if turn == 0 || turn == turns {
            for name in all_fields(&v) {
                let p = format!("{stats_path}/{name}");
                let Some(c) = read_retry(&link, &b.dialog, &p).await else {
                    println!("--- Statistics/{name}: unreadable");
                    continue;
                };
                println!("--- Statistics/{name}\n{}", clip(&c, 1500));
                // A dictionary of reference-type values: each entry is reached
                // with the `#N` element hop, and its fields are the prize.
                let n = c
                    .get("dict")
                    .and_then(|d| d.get("count"))
                    .and_then(Value::as_i64)
                    .unwrap_or(0)
                    .min(3);
                for i in 0..n {
                    let ep = format!("{p}/#{i}");
                    match read_retry(&link, &b.dialog, &ep).await {
                        Some(e) => println!("--- {ep}\n{}", field_list(&e)),
                        None => println!("--- {ep}: unreadable"),
                    }
                    for m in &members {
                        let mp = format!("{ep}/{m}");
                        let Some(mv) = read_retry(&link, &b.dialog, &mp).await else {
                            println!("--- {mp}: unreadable");
                            continue;
                        };
                        println!("--- {mp}\n{}", field_list(&mv));
                        let entries = mv
                            .get("dict")
                            .and_then(|d| d.get("count"))
                            .and_then(Value::as_i64)
                            .unwrap_or(0);
                        if entries > 0 {
                            println!("--- {mp}: dictionary of {entries}\n{}", clip(&mv, 1200));
                            let e0 = format!("{mp}/#0");
                            match read_retry(&link, &b.dialog, &e0).await {
                                Some(v0) => println!("--- {e0}\n{}", field_list(&v0)),
                                None => println!("--- {e0}: unreadable"),
                            }
                        }
                    }
                }
            }
        }
    }
    println!("--- {turns} turns driven; leaving the fight as it stands");
}

/// A decoded context read, retried a few times: the HUD context is torn
/// down and rebuilt around scene loads, and one miss is not a verdict.
async fn read_retry(link: &GameLink, dialog: &str, path: &str) -> Option<Value> {
    for _ in 0..6 {
        if let Ok(v) = link.context_inspect_decoded(dialog, Some(path)).await {
            return Some(v);
        }
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    None
}

/// The dump's field names, types and scalar values, one per line.
fn field_list(dump: &Value) -> String {
    let Some(fields) = dump.get("fields").and_then(Value::as_array) else {
        return clip(dump, 1500);
    };
    fields
        .iter()
        .map(|f| {
            let scalar = ["i32", "i64", "f64", "bool", "string", "decoded"]
                .iter()
                .filter_map(|k| f.get(k).map(|v| format!("{k}={v}")))
                .collect::<Vec<_>>()
                .join(" ");
            format!(
                "  {} : {}  {scalar}",
                f.get("name").and_then(Value::as_str).unwrap_or("?"),
                f.get("type").and_then(Value::as_str).unwrap_or("?")
            )
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Every member of a dump, by name — each is worth a level more.
fn all_fields(dump: &Value) -> Vec<String> {
    dump.get("fields")
        .and_then(Value::as_array)
        .map(|fs| {
            fs.iter()
                .filter_map(|f| f.get("name").and_then(Value::as_str).map(str::to_owned))
                .collect()
        })
        .unwrap_or_default()
}

fn clip(v: &Value, max: usize) -> String {
    let s = serde_json::to_string_pretty(v).unwrap_or_default();
    if s.len() > max {
        format!("{}… [{} more bytes]", &s[..max], s.len() - max)
    } else {
        s
    }
}
