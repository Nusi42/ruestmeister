//! WHAT A MOVE PLAYED AHEAD COSTS, by kind — the timing rig behind "play ahead
//! by the plan is slow". Plays the RUNNING fight's shadow ahead `N` moves
//! (default 20) the way the app's stepped shadow does, and times each part
//! on its own:
//!
//!   • `ai`    — a move the game's own AI plays (`step_ai`): the enemy's, and
//!     ours when no plan drives.
//!   • `board` — the full snapshot the plan decides on
//!     (`battle_shadow::snapshot`), read before every move of OURS.
//!   • `input` — the plan's pick applied (`apply_input`): here the acting
//!     unit's first kit skill that is off cooldown, at the first living enemy.
//!
//! The closing lines are the two totals that matter: the fight played by the
//! AI alone, against the same moves with a snapshot and an input per move of
//! ours. READ-ONLY for the fight: everything runs on the shadow, and every
//! held object is released at the end. As with `battle_shadow`, run it with
//! the app closed — the app's own ask drops this rig's objects.
//!
//! With `-v` every bridge request is printed with its own time (the link's
//! debug log), which is how a slow part is broken down into its hops.
//!
//!   cargo run -p autopilot --example shadow_cost [N] [-v]

use autopilot::battle_shadow as sh;
use gamelink::GameLink;
use std::time::Instant;

/// The link's debug lines on stderr — one per bridge request.
struct Hops;

impl log::Log for Hops {
    fn enabled(&self, m: &log::Metadata) -> bool {
        m.target().starts_with("gamelink")
    }
    fn log(&self, r: &log::Record) {
        if self.enabled(r.metadata()) {
            eprintln!("    {}", r.args());
        }
    }
    fn flush(&self) {}
}

fn main() {
    if std::env::args().any(|a| a == "-v") {
        log::set_logger(&Hops).expect("no logger is set yet");
        log::set_max_level(log::LevelFilter::Trace);
    }
    let moves: usize = std::env::args().nth(1).and_then(|a| a.parse().ok()).unwrap_or(20);
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("building a tokio runtime");
    runtime.block_on(run(moves));
    runtime.block_on(async {
        sh::drop_all(&GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT)).await;
    });
}

#[derive(Default)]
struct Cost {
    n: u32,
    ms: u128,
}

impl Cost {
    fn add(&mut self, t: Instant) {
        self.n += 1;
        self.ms += t.elapsed().as_millis();
    }
    fn avg(&self) -> u128 {
        if self.n == 0 {
            0
        } else {
            self.ms / self.n as u128
        }
    }
}

async fn run(moves: usize) {
    let link = GameLink::localhost(appconfig::DEFAULT_BRIDGE_PORT);
    if let Err(e) = link.status().await {
        eprintln!("bridge unreachable: {e}");
        return;
    }
    let t0 = Instant::now();
    let shadow = match sh::cast(&link, None).await {
        Ok(s) => s,
        Err(e) => {
            eprintln!("cast: {e}");
            return;
        }
    };
    println!("cast: replayed {} commands in {} ms", shadow.replayed, t0.elapsed().as_millis());
    let mut board = match sh::board(&link).await {
        Ok(b) => b,
        Err(e) => {
            eprintln!("board: {e}");
            return;
        }
    };
    // One read before the clock starts: the first snapshot of a process also
    // fetches the game's name tables (skills, champions, effects) — a cost the
    // app pays once per session, not per move.
    let _ = sh::snapshot(&link).await;
    let dead_flag = &gamelink::surface::surface().battle.hero_state.dead_flag;
    let mut ai = sh::Ai::default();
    let (mut c_ai, mut c_board, mut c_input) = (Cost::default(), Cost::default(), Cost::default());
    let mut ours = 0u32;
    for n in 0..moves {
        if board.over() {
            println!("the shadow fight is over after {n} moves: won={:?}", board.verdict());
            break;
        }
        let Some(up) = board.active().cloned() else { break };
        let step = if up.is_player {
            ours += 1;
            let t = Instant::now();
            let snap = match sh::snapshot(&link).await {
                Ok(s) => s,
                Err(e) => {
                    eprintln!("read_at: {e}");
                    break;
                }
            };
            c_board.add(t);
            let unit = snap
                .teams
                .iter()
                .flat_map(|t| t.units.iter())
                .find(|u| u.id == up.id && u.owner_id == up.owner_id);
            let skill = unit
                .and_then(|u| u.skills.iter().find(|s| s.cooldown == 0 && !s.disabled))
                .map(|s| s.type_id);
            // As the app's session does: the skill's place comes off the
            // board just read, so the cast spends no request finding it.
            let place = skill.and_then(|id| unit.and_then(|u| u.skill_index(id)));
            let alive = |id: i64, owner: i64| {
                snap.teams.iter().flat_map(|t| t.units.iter()).any(|u| {
                    u.id == id && u.owner_id == owner && !u.status.iter().any(|s| s == dead_flag)
                })
            };
            let target = board
                .units
                .iter()
                .find(|u| !u.is_player && !u.dead && alive(u.id, u.owner_id))
                .cloned();
            let t = Instant::now();
            let played = match (skill, target) {
                (Some(skill), Some(target)) => {
                    sh::apply_input(&link, &up, &target, skill, place, None).await.ok().flatten()
                }
                _ => None,
            };
            match played {
                Some(step) if step.event.is_some() => {
                    c_input.add(t);
                    Some(step)
                }
                // Refused (an ally skill aimed at an enemy): the AI plays it,
                // as the app's session does.
                _ => sh::step_ai(&link, &up, &mut ai, None).await.ok().flatten(),
            }
        } else {
            let t = Instant::now();
            let step = sh::step_ai(&link, &up, &mut ai, None).await.ok().flatten();
            c_ai.add(t);
            step
        };
        let Some(step) = step else {
            eprintln!("move {}: unit {} cannot move", n + 1, up.id);
            break;
        };
        board = step.board;
    }
    println!("ai     {:>3} moves, {:>5} ms each", c_ai.n, c_ai.avg());
    println!("board  {:>3} reads, {:>5} ms each", c_board.n, c_board.avg());
    println!("input  {:>3} moves, {:>5} ms each", c_input.n, c_input.avg());
    let played = c_ai.n + ours;
    println!(
        "{played} moves, {ours} of ours: by the AI alone ~{} ms, by a plan ~{} ms",
        played as u128 * c_ai.avg(),
        c_ai.ms + c_board.ms + c_input.ms
    );
}
