//! The app's shadow driver against the RUNNING fight — the live check of
//! `autopilot::battle_shadow` (the probe rig is scripts/battle-shadow.mjs):
//! casts a shadow, applies the acting unit's kit skill `SKILL` (a type id,
//! or the first kit skill of the acting unit when omitted) on the first
//! living enemy, prints the engine's hits, then rolls `N` more turns
//! (default 3) as the game itself would play them — its AI for the enemy,
//! its Auto pick for ours — and prints each, then every unit a full snapshot
//! read off the shadow finds (what a roll-out names a regrown head or the
//! next wave by) and the shadow's own board count. READ-ONLY for the fight:
//! everything runs on the shadow, and every held object is released at the
//! end.
//!
//! The app holds the SAME names: with the app following the fight, its own
//! ask at the start of a turn drops this rig's objects mid-flight ("nothing
//! held as 'rm-shadow'"). Run it a few seconds into a turn, or with the
//! app closed.
//!
//!   cargo run -p autopilot --example battle_shadow [SKILL] [N]

use autopilot::battle_shadow as sh;
use gamelink::GameLink;

fn main() {
    let skill: Option<i64> = std::env::args().nth(1).and_then(|a| a.parse().ok());
    let turns: usize = std::env::args().nth(2).and_then(|a| a.parse().ok()).unwrap_or(3);
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("building a tokio runtime");
    runtime.block_on(run(skill, turns));
    runtime.block_on(async {
        sh::drop_all(&GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT)).await;
    });
}

async fn run(skill: Option<i64>, turns: usize) {
    let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
    if let Err(e) = link.status().await {
        eprintln!("bridge unreachable: {e}");
        return;
    }
    let t0 = std::time::Instant::now();
    let shadow = match sh::cast(&link, None).await {
        Ok(s) => s,
        Err(e) => {
            eprintln!("cast: {e}");
            return;
        }
    };
    let board = match sh::board(&link).await {
        Ok(b) => b,
        Err(e) => {
            eprintln!("board: {e}");
            return;
        }
    };
    println!(
        "shadow: replayed {} of {} commands in {} ms; turn {}, active {}, {} units",
        shadow.replayed,
        shadow.recorded,
        t0.elapsed().as_millis(),
        board.turn,
        board.active_id,
        board.units.len()
    );
    let Some(actor) = board.active().cloned() else {
        eprintln!("no acting unit");
        return;
    };
    let Some(target) = board.units.iter().find(|u| u.is_player != actor.is_player && !u.dead)
    else {
        eprintln!("no living enemy of the acting unit");
        return;
    };
    let skill = match skill {
        Some(s) => s,
        None => {
            // The live snapshot names the acting unit's kit; the shadow's
            // objects carry only ids.
            let snap = match autopilot::battle::read(&link).await {
                Ok(s) => s,
                Err(e) => {
                    eprintln!("battle state: {e}");
                    return;
                }
            };
            let Some(unit) = snap
                .teams
                .iter()
                .flat_map(|t| t.units.iter())
                .find(|u| u.id == actor.id && u.owner_id == actor.owner_id)
            else {
                eprintln!("the acting unit is not on the live board");
                return;
            };
            match unit.kit_skill_ids.first().or_else(|| unit.skills.first().map(|s| &s.type_id)) {
                Some(id) => *id,
                None => {
                    eprintln!("the acting unit has no skills");
                    return;
                }
            }
        }
    };
    let t1 = std::time::Instant::now();
    match sh::apply_input(&link, &actor, target, skill, None, None).await {
        Ok(Some(sh::Step { event: Some(ev), .. })) => {
            println!(
                "candidate: unit {} skill {} on unit {} — {} phases-worth of results in {} ms",
                actor.id,
                skill,
                target.id,
                ev.casts.len(),
                t1.elapsed().as_millis()
            );
            for h in &ev.hits {
                println!(
                    "  hit unit {} for {:.2}{}{}",
                    h.target_id,
                    h.damage,
                    if h.lethal { " (lethal)" } else { "" },
                    if h.tick { " (tick)" } else { "" }
                );
            }
            for e in &ev.effects {
                println!(
                    "  effect {} on unit {}: {}",
                    e.effect_type_id,
                    e.target_id,
                    if e.applied { "landed" } else { "missed" }
                );
            }
        }
        Ok(_) => println!("candidate: the engine refused it"),
        Err(e) => {
            eprintln!("candidate: {e}");
            return;
        }
    }
    let mut ai = sh::Ai::default();
    for n in 0..turns {
        let board = match sh::board(&link).await {
            Ok(b) => b,
            Err(e) => {
                eprintln!("board: {e}");
                return;
            }
        };
        if board.over() {
            println!("the shadow fight is over: won={:?}", board.verdict());
            for u in &board.units {
                println!(
                    "  unit {} type {} player {} dead {}",
                    u.id, u.type_id, u.is_player, u.dead
                );
            }
            return;
        }
        let Some(up) = board.active().cloned() else { return };
        let t = std::time::Instant::now();
        let ev = sh::step_ai(&link, &up, &mut ai, None).await;
        match ev {
            Ok(Some(sh::Step { event: Some(ev), .. })) => println!(
                "turn +{}: {} unit {} skill {} on unit {} — {} hit(s), {:.0} damage, {} ms",
                n + 1,
                if up.is_player { "ours (Auto)" } else { "AI" },
                ev.producer_id,
                ev.skill_type_id,
                ev.target_id,
                ev.hits.len(),
                ev.hits.iter().map(|h| h.damage).sum::<f64>(),
                t.elapsed().as_millis()
            ),
            Ok(_) => println!("turn +{}: the engine refused the move", n + 1),
            Err(e) => {
                eprintln!("turn +{}: {e}", n + 1);
                break;
            }
        }
    }
    // The shadow's units as a full snapshot read off its held context — what
    // a roll-out names the next wave's (or a regrown head's) rows by.
    match sh::snapshot(&link).await {
        Ok(snap) => {
            for t in &snap.teams {
                for u in &t.units {
                    println!(
                        "  {} unit {}:{} type {} {:?} dead={} kit={}",
                        if t.is_player { "ours" } else { "enemy" },
                        u.owner_id,
                        u.id,
                        u.type_id,
                        u.name,
                        u.status.iter().any(|s| s == "IsDead"),
                        u.kit_skill_ids.len()
                    );
                }
            }
        }
        Err(e) => eprintln!("read_at: {e}"),
    }
    match sh::board(&link).await {
        Ok(b) => println!("board: {} units, active {}", b.units.len(), b.active_id),
        Err(e) => eprintln!("board: {e}"),
    }
}
