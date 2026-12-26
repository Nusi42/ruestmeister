//! Reads the plugin's held battle-event records through the recorder's OWN
//! reader and prints each command with the board the next turn starts on — the check
//! that `battle_events::read_from` (rows AND per-row boards) still resolves
//! against the live game. The ring outlives a fight, so this runs from the
//! village after one; no fight needs to be running.
//!
//! ```text
//! cargo run -p autopilot --example battle_events [-- FROM_SEQ]
//! ```
//!
//! Read-only apart from installing the hook once per game run (which the
//! recorder does at every fight start anyway).

use autopilot::battle_events;
use gamelink::GameLink;

fn main() {
    let from: i64 = std::env::args().nth(1).and_then(|a| a.parse().ok()).unwrap_or(1);
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("building a tokio runtime");
    runtime.block_on(run(from));
}

async fn run(from: i64) {
    let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
    if let Err(e) = link.status().await {
        eprintln!("bridge unreachable: {e}");
        return;
    }
    if battle_events::start(&link, 0).await.is_none() {
        eprintln!("the plugin has no battle-events hook");
        return;
    }
    let (events, next) = match battle_events::read_from(&link, from).await {
        Ok(r) => r,
        Err(e) => {
            eprintln!("reading events: {e}");
            return;
        }
    };
    println!("{} record(s) from seq {from}; next seq {next}", events.len());
    for ev in &events {
        println!(
            "seq {} turn {} round {} kind {} producer {}:{} skill {} → {}  hits {} heals {} effects {}",
            ev.seq,
            ev.turn,
            ev.round,
            ev.kind,
            ev.producer_owner_id,
            ev.producer_id,
            ev.skill_type_id,
            ev.target_id,
            ev.hits.len(),
            ev.heals.len(),
            ev.effects.len()
        );
        let procs = &gamelink::surface::surface().battle.events.proc_skills;
        for h in ev.hits.iter().filter(|h| procs.contains(&h.skill_type_id)) {
            println!(
                "  proc {} by {} on {}: {:.0}",
                h.skill_type_id, h.producer_id, h.target_id, h.damage
            );
        }
        for p in &ev.procs {
            println!("  proc {} by {} on {}", p.skill_type_id, p.producer_id, p.target_id);
        }
        let Some(b) = &ev.next else {
            println!("  board: none");
            continue;
        };
        println!("  board: turn {} active {}:{}", b.turn, b.active_hero_owner_id, b.active_hero_id);
        for u in &b.units {
            println!(
                "    {}:{} hp {:.0} taken {:.0} tm {:.1} turns {}{} stats {} effects {:?}",
                u.owner_id,
                u.id,
                u.hp,
                u.damage_taken,
                u.turn_meter,
                u.turn_count,
                if u.dead { " DEAD" } else { "" },
                u.stats.len(),
                u.effects.iter().map(|e| (e.type_id, e.turn_left)).collect::<Vec<_>>()
            );
        }
    }
}
