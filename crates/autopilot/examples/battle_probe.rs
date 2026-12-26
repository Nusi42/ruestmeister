//! Drives ONE dungeon fight **turn by turn** and dumps the battle state after
//! each turn — the probing rig for anything that only exists mid-fight.
//!
//! ```text
//! cargo run -p autopilot --example battle_probe -- dragon 0 [turns]
//! ```
//!
//! Why turn-by-turn: with auto-battle on, a strong account resolves a fight
//! before a probe can sample it — which is exactly how BACKLOG A11's
//! `_statsImpactByEffect` stayed unverified. The fight is started in MANUAL
//! mode and advanced with the one-turn Auto flick
//! ([`autopilot::battle_drive::flick_auto`]): the AI takes exactly one action,
//! then the battle pauses again, so every read happens against a frozen state.
//!
//! After each turn it prints, per living unit, the applied effects and whether
//! the composite `_statsImpactByEffect` cell carries anything — stopping early
//! once a populated one is found (the whole point of the exercise).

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
    let turns: usize = args.next().and_then(|s| s.parse().ok()).unwrap_or(12);

    let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
    match link.status().await {
        Ok(s) => println!("bridge up: {s:?}"),
        Err(e) => {
            eprintln!("bridge not reachable: {e}");
            return;
        }
    }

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
    // The in-battle Auto flag is REMEMBERED from the previous fight, so the
    // battle can come up on Auto even though it was started with auto off.
    // Poll for the HUD and force manual the instant it exists — a fixed sleep
    // here hands Auto several free rounds before the first flick.
    let mut forced = None;
    for _ in 0..60 {
        tokio::time::sleep(Duration::from_millis(250)).await;
        match battle_drive::ensure_manual(&link).await {
            Ok(v) => {
                forced = Some(v);
                break;
            }
            Err(_) => continue, // HUD not up yet
        }
    }
    match forced {
        Some(true) => println!("Auto was ON — forced to manual"),
        Some(false) => println!("already manual"),
        None => println!("WARNING: never reached the battle HUD to force manual"),
    }

    for turn in 1..=turns {
        if sample(&link, turn).await {
            println!("\n*** populated composite cell found on turn {turn} — stopping ***");
            return;
        }
        match battle_drive::flick_auto(&link).await {
            Ok(r) => println!("[turn {turn}] flick: acted={} {}", r.acted, r.detail),
            Err(e) => {
                println!("[turn {turn}] flick failed: {e} (battle likely over)");
                return;
            }
        }
        tokio::time::sleep(Duration::from_millis(800)).await;
    }
    println!("--- {turns} turns driven; leaving the fight as it stands");
}

/// Dumps both teams' units; returns true once a composite stat-impact cell
/// carries entries.
async fn sample(link: &GameLink, turn: usize) -> bool {
    let b = &surface().battle;
    let mut found = false;
    for team in &b.state.teams {
        for i in 0..5 {
            let path = format!("{}/{}/{}/#{i}", b.state_path, team, b.state.heroes_field);
            let dump = match link.context_inspect_decoded(&b.dialog, Some(&path)).await {
                Ok(v) => v,
                Err(_) => continue, // fewer than 5 slots, or the fight ended
            };
            // The composite cell hangs off the unit's StatImpactByEffects
            // member; read it directly rather than guessing from the summary.
            let impact_path = format!("{path}/{}/{}", b.hero.stat_impact, b.hero.stat_impact_dict);
            if let Ok(cell) = link.context_inspect_decoded(&b.dialog, Some(&impact_path)).await {
                let count = cell
                    .get("dict")
                    .and_then(|d| d.get("count"))
                    .and_then(Value::as_i64)
                    .unwrap_or(-1);
                if count > 0 {
                    println!("[turn {turn}] {team}#{i} STAT-IMPACT count={count}");
                    println!("{}", serde_json::to_string_pretty(&cell).unwrap_or_default());
                    found = true;
                } else if count == 0 {
                    println!("[turn {turn}] {team}#{i}: stat-impact dict EMPTY");
                }
            }
            let effects = summarize(&dump);
            if !effects.is_empty() {
                println!("[turn {turn}] {team}#{i}: {effects}");
            }
        }
    }
    found
}

/// One-line summary of a unit dump: which effect-ish members carry data, and
/// whether any decoded dictionary actually has entries.
fn summarize(dump: &Value) -> String {
    let mut parts: Vec<String> = Vec::new();
    walk(dump, "", &mut parts);
    parts.join(" ")
}

fn walk(v: &Value, key: &str, out: &mut Vec<String>) {
    match v {
        Value::Object(map) => {
            if let Some(dict) = map.get("dict") {
                let count = dict.get("count").and_then(Value::as_i64).unwrap_or(0);
                if count > 0 && key.to_lowercase().contains("impact") {
                    out.push(format!("{key}=ENTRIES({count})"));
                }
            }
            for (k, inner) in map {
                walk(inner, k, out);
            }
        }
        Value::Array(items) => {
            if key == "fields" {
                for item in items {
                    let name = item.get("name").and_then(Value::as_str).unwrap_or("");
                    if name.contains("Impact") || name.contains("AppliedEffects") {
                        out.push(format!("{name}?"));
                    }
                }
            }
            for item in items {
                walk(item, key, out);
            }
        }
        _ => {}
    }
}
