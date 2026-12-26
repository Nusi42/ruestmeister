//! The QUICK STEP against the running fight (`battle_shadow::quick_until`):
//! casts a shadow and plays it to the end twice — once a hop per move (the
//! game's AI for the enemy, its Auto for ours, `step_ai`), once with every
//! run of enemy moves played in the bridge's repeated `/batch` — and prints
//! the moves, the time and the verdict of each. Both play the battle's own
//! dice, so both must end alike. READ-ONLY for the fight: everything runs on
//! the shadow.
//!
//!   cargo run -p autopilot --example quick_step [MAX_MOVES]

use autopilot::battle_shadow as sh;
use gamelink::GameLink;

fn main() {
    let max: usize = std::env::args().nth(1).and_then(|a| a.parse().ok()).unwrap_or(500);
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("building a tokio runtime");
    runtime.block_on(async {
        let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
        for quick in [false, true] {
            if let Err(e) = play(&link, quick, max).await {
                eprintln!("{}: {e}", if quick { "quick" } else { "slow" });
            }
        }
        sh::drop_all(&link).await;
    });
}

async fn play(link: &GameLink, quick: bool, max: usize) -> gamelink::LinkResult<()> {
    let t = std::time::Instant::now();
    sh::cast(link, None).await?;
    let cast_ms = t.elapsed().as_millis();
    let t = std::time::Instant::now();
    let mut ai = sh::Ai::default();
    let mut pipe = sh::Pipe::default();
    let mut moves = 0;
    let mut board = sh::board(link).await?;
    let ours = board.units.iter().find(|u| u.is_player).map_or(0, |u| u.owner_id);
    while !board.over() && moves < max {
        let Some(up) = board.active().cloned() else { break };
        if quick && !up.is_player {
            let (n, b, _) =
                sh::quick_until(link, &mut pipe, &mut ai, up.owner_id, ours, max - moves).await?;
            moves += n.max(1);
            board = b;
        } else {
            board = sh::step_ai_piped(link, &mut pipe, &up, &mut ai, None).await?.board;
            moves += 1;
        }
    }
    println!(
        "{}: {moves} moves in {} ms (cast {cast_ms} ms), turn {}, over {}, won {:?}",
        if quick { "quick" } else { "slow " },
        t.elapsed().as_millis(),
        board.turn,
        board.over(),
        board.verdict()
    );
    Ok(())
}
