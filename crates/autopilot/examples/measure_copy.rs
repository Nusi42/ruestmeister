//! MEASURES a copy of the running fight two ways, before pre-play and
//! BEST lean on the quick step (docs/best-step.md, "Measuring a
//! change"). The copy is played to battle turn `TURN` (a unit of ours up)
//! twice — every move a request of its own with its results read (what
//! pre-play does), and the enemy's runs quick (`battle_shadow::quick_until`)
//! — the game's AI for the enemy and its Auto for ours both times, on the
//! battle's own dice. Each run says its moves and time, the damage our side
//! dealt as the moves' hits add it up, and as the board's damage taken says
//! it. Then a full board read is timed against the board-only read. READ-ONLY
//! for the fight: everything runs on the copy.
//!
//!   cargo run -p autopilot --example measure_copy [TURN]

use autopilot::battle_shadow as sh;
use gamelink::GameLink;
use std::time::Instant;

fn main() {
    let turn: i64 = std::env::args().nth(1).and_then(|a| a.parse().ok()).unwrap_or(60);
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("building a tokio runtime");
    runtime.block_on(async {
        let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
        for quick in [false, true] {
            if let Err(e) = play(&link, quick, turn).await {
                eprintln!("{}: {e}", if quick { "quick" } else { "slow" });
            }
        }
        if let Err(e) = reads(&link).await {
            eprintln!("reads: {e}");
        }
        sh::drop_all(&link).await;
    });
}

/// Our side's damage on the copy's board: every enemy unit's damage taken.
fn board_dealt(snap: &autopilot::battle::BattleSnapshot) -> f64 {
    snap.teams.iter().filter(|t| !t.is_player).flat_map(|t| &t.units).map(|u| u.damage_taken).sum()
}

async fn play(link: &GameLink, quick: bool, to_turn: i64) -> gamelink::LinkResult<()> {
    sh::cast(link, None).await?;
    let before = board_dealt(&sh::snapshot(link).await?);
    let t = Instant::now();
    let mut ai = sh::Ai::default();
    let mut pipe = sh::Pipe::default();
    let (mut moves, mut hits) = (0usize, 0.0f64);
    let mut board = sh::board(link).await?;
    let ours = board.units.iter().find(|u| u.is_player).map_or(0, |u| u.owner_id);
    let mut add = |ev: Option<autopilot::battle_events::BattleEvent>| {
        for h in ev.iter().flat_map(|e| &e.hits) {
            if h.target_owner_id != ours {
                hits += h.damage;
            }
        }
    };
    while !board.over() {
        let Some(up) = board.active().cloned() else { break };
        if up.is_player && board.turn >= to_turn {
            break;
        }
        if quick && !up.is_player {
            let (n, b, ev) =
                sh::quick_until(link, &mut pipe, &mut ai, up.owner_id, ours, 5000).await?;
            add(ev);
            moves += n.max(1);
            board = b;
        } else {
            let m = sh::step_ai_piped(link, &mut pipe, &up, &mut ai, None).await?;
            add(pipe.take());
            moves += 1;
            board = m.board;
        }
    }
    add(pipe.flush(link).await?);
    let ms = t.elapsed().as_millis();
    let after = board_dealt(&sh::snapshot(link).await?);
    println!(
        "{}: {moves} moves to turn {} in {ms} ms ({:.1} ms a move) · dealt by hits {:.0} · by the board {:.0}",
        if quick { "quick" } else { "slow " },
        board.turn,
        ms as f64 / moves.max(1) as f64,
        hits,
        after - before,
    );
    Ok(())
}

/// A full board read (what a try's stop reads) against the board-only one.
async fn reads(link: &GameLink) -> gamelink::LinkResult<()> {
    sh::cast(link, None).await?;
    let t = Instant::now();
    for _ in 0..10 {
        sh::snapshot(link).await?;
    }
    let full = t.elapsed().as_millis() as f64 / 10.0;
    let t = Instant::now();
    for _ in 0..10 {
        sh::board(link).await?;
    }
    let lean = t.elapsed().as_millis() as f64 / 10.0;
    println!("a full board read {full:.1} ms · the board-only read {lean:.1} ms");
    Ok(())
}
