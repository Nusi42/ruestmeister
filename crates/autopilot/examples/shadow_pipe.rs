//! ONE REQUEST A MOVE, checked live: plays the RUNNING fight's shadow ahead
//! by the game's own AI (both sides, as Auto would) `N` moves (default 300)
//! from the same point three times — the two-request step twice, which says
//! whether the shadow is deterministic at all, then through a `Pipe` — and
//! compares the moves each time, field for field (the wall-clock stamp
//! aside), with the time a move took. READ-ONLY for the fight: everything
//! runs on the shadow, and every held object is released at the end. Run it
//! with the app closed — the app's own ask drops this rig's objects.
//!
//!   cargo run -p autopilot --example shadow_pipe [N]

use autopilot::battle_events::BattleEvent;
use autopilot::battle_shadow as sh;
use gamelink::GameLink;
use std::time::Instant;

fn main() {
    let moves: usize = std::env::args().nth(1).and_then(|a| a.parse().ok()).unwrap_or(300);
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("building a tokio runtime");
    runtime.block_on(run(moves));
    runtime.block_on(async {
        sh::drop_all(&GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT)).await;
    });
}

/// A move as compared: everything but when it was read.
fn key(mut ev: BattleEvent) -> String {
    ev.unix_ms = 0;
    serde_json::to_string(&ev).expect("an event serializes")
}

struct Played {
    moves: Vec<String>,
    ms: u128,
}

async fn run(moves: usize) {
    let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
    if let Err(e) = link.status().await {
        eprintln!("bridge unreachable: {e}");
        return;
    }
    // Every pass starts where the record stood for the first: the live fight
    // may move on meanwhile.
    let upto = match sh::cast(&link, None).await {
        Ok(s) => s.replayed,
        Err(e) => {
            eprintln!("cast: {e}");
            return;
        }
    };
    println!("from the record's first {upto} commands, up to {moves} moves");
    let mut passes = Vec::new();
    for (name, piped) in [("two requests", false), ("two requests", false), ("piped", true)] {
        match play(&link, upto, moves, piped).await {
            Ok(p) => {
                println!(
                    "{name:>12}: {} moves in {} ms, {:.1} ms a move",
                    p.moves.len(),
                    p.ms,
                    p.ms as f64 / p.moves.len().max(1) as f64
                );
                passes.push(p);
            }
            Err(e) => {
                eprintln!("{name}: {e}");
                return;
            }
        }
    }
    same("two requests, twice", &passes[0], &passes[1]);
    same("piped against two requests", &passes[0], &passes[2]);
}

fn same(what: &str, a: &Played, b: &Played) {
    let first = a.moves.iter().zip(&b.moves).position(|(x, y)| x != y);
    match (first, a.moves.len() == b.moves.len()) {
        (None, true) => println!("{what}: the same {} moves", a.moves.len()),
        (None, false) => {
            println!("{what}: DIFFER in length, {} against {}", a.moves.len(), b.moves.len())
        }
        (Some(i), _) => {
            println!("{what}: DIFFER at move {}", i + 1);
            println!("  {}", a.moves[i]);
            println!("  {}", b.moves[i]);
        }
    }
}

async fn play(link: &GameLink, upto: usize, moves: usize, piped: bool) -> Result<Played, String> {
    let shadow = sh::cast(link, Some(upto)).await.map_err(|e| format!("cast: {e}"))?;
    let mut board = sh::board(link).await.map_err(|e| format!("board: {e}"))?;
    let trials = sh::find_trials(link).await;
    let mut ai = sh::Ai::default();
    let mut pipe = sh::Pipe::default();
    let mut out = Vec::new();
    let t = Instant::now();
    for _ in 0..moves {
        if board.over() || board.turn >= shadow.max_turns {
            break;
        }
        let Some(up) = board.active().cloned() else { break };
        if piped {
            // As the app's loop does: the AI (the default standing in where it took nothing).
            let moved = sh::step_ai_piped(link, &mut pipe, &up, &mut ai, trials.as_ref())
                .await
                .map_err(|e| e.to_string())?;
            out.extend(pipe.take().map(key));
            if !moved.took {
                break;
            }
            board = moved.board;
        } else {
            let step = sh::step_ai(link, &up, &mut ai, trials.as_ref())
                .await
                .map_err(|e| e.to_string())?;
            let Some(step) = step.filter(|s| s.event.is_some()) else { break };
            out.extend(step.event.map(key));
            board = step.board;
        }
    }
    if piped {
        out.extend(pipe.flush(link).await.map_err(|e| e.to_string())?.map(key));
    }
    Ok(Played { moves: out, ms: t.elapsed().as_millis() })
}
