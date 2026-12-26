//! Reads the running fight's SERVER-BAKED per-enemy tuning and checks it
//! against the live units — the verifier for BACKLOG C13.
//!
//! ```text
//! cargo run -p autopilot --example stage_modifiers
//! ```
//!
//! Some stages carry no `Modifiers` of their own and a per-slot bonus is baked
//! into the battle setup instead (`stage-tuning.json` carries the static-data
//! reading; the recorder captures the live one). This prints what the
//! setup says and recomputes each enemy's sheet as the engine composes it —
//! `own * (1 + percent) + flat` — against the unit's own `PureBaseStats` and
//! its live `Stats`, so a mismatch shows up as a number rather than a theory.
//!
//! A stage tuned the ordinary way prints "no server-baked tuning", which is
//! the expected result nearly everywhere: the corpus already has those rows.

use autopilot::battle;
use gamelink::{surface::surface, GameLink};

fn main() {
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("building a tokio runtime");
    runtime.block_on(run());
}

async fn run() {
    let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
    match link.status().await {
        Ok(s) => println!("bridge up: {s:?}"),
        Err(e) => {
            eprintln!("bridge unreachable: {e}");
            return;
        }
    }

    let snap = match battle::read(&link).await {
        Ok(s) if s.in_battle => s,
        _ => {
            eprintln!("not in a battle — start one and re-run");
            return;
        }
    };
    let Some(setup) = snap.setup.as_ref() else {
        eprintln!("no setup on the snapshot");
        return;
    };
    println!("stage {} seed {}", setup.stage_id, setup.random_seed);

    if setup.enemy_modifiers.is_empty() {
        println!("no server-baked tuning — this stage's rows are the corpus's own");
        return;
    }

    // The enemy team is the one that is not the player's.
    let Some(enemies) = snap.teams.iter().find(|t| !t.is_player) else {
        eprintln!("no enemy team on the snapshot");
        return;
    };
    let roles = &surface().battle.stat_roles;
    let axes = [
        &roles.max_hp,
        &roles.attack,
        &roles.defence,
        &roles.speed,
        &roles.resistance,
        &roles.accuracy,
    ];

    let mut worst: f64 = 0.0;
    for m in &setup.enemy_modifiers {
        println!("\nslot {} (type {})", m.slot, m.type_id);
        let Some(unit) = enemies.units.iter().find(|u| u.slot == m.slot) else {
            println!("  no live unit in this slot");
            continue;
        };
        println!(
            "  {:<12} {:>12} {:>9} {:>8} {:>14} {:>14}",
            "axis", "own", "percent", "flat", "predicted", "engine"
        );
        for axis in axes {
            let pct = m.percent.get(axis).copied().unwrap_or(0.0);
            let flat = m.flat.get(axis).copied().unwrap_or(0.0);
            // The composition under test, against the champion's own sheet.
            let own = unit.pure_base_stats.get(axis).copied().unwrap_or(0.0);
            let predicted = own * (1.0 + pct) + flat;
            // `base_stats` is what the engine actually assembled.
            let engine = unit.base_stats.get(axis).copied().unwrap_or(0.0);
            // Relative, so HP's six figures and SPD's three judge alike.
            let drift = if engine.abs() > f64::EPSILON {
                ((predicted - engine) / engine).abs()
            } else {
                (predicted - engine).abs()
            };
            worst = worst.max(drift);
            println!(
                "  {axis:<12} {own:>12.2} {pct:>+9.3} {flat:>+8.1} {predicted:>14.2} {engine:>14.2}{}",
                if drift > 1e-6 { "   <-- MISMATCH" } else { "" }
            );
        }
    }
    println!(
        "\nworst relative drift {worst:.2e} — {}",
        if worst > 1e-6 { "the composition does NOT hold" } else { "composition holds" }
    );
}
