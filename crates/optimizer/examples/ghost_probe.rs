//! Times the PREPARE stage (the `stat_potentials` ghosts) of frozen cases,
//! and asserts it terminates with real divisors — the regression instrument
//! for the Prepare hang (floored damage/eHP ghosts outran any
//! budget on every captured vault; the yardstick now ignores min floors, max
//! ceilings and the conditions of stat-gated bonuses).
//!
//!   cargo run -p optimizer --release --example ghost_probe -- <case.json>... [cap=SECONDS] [threads=N]
//!
//! Per case: the ghost roster implied by the settings, the stage's wall
//! time, and the resulting divisors. FAIL (non-zero exit) when a case that
//! arms ghosts still holds unit divisors at the cap, or blows the cap —
//! that is the hang coming back. A case arming NO ghosts (pure single
//! objective) reports as such and passes vacuously.

use optimizer::STATS;
use std::path::PathBuf;
use std::time::Instant;

#[path = "shared/case_io.rs"]
mod case_io;

/// Prints the engine's own lines: how long each goal took.
struct Print;
impl log::Log for Print {
    fn enabled(&self, _: &log::Metadata) -> bool {
        true
    }
    fn log(&self, record: &log::Record) {
        println!("  {}", record.args());
    }
    fn flush(&self) {}
}

fn main() {
    let mut files: Vec<PathBuf> = Vec::new();
    log::set_logger(&Print).expect("no other logger");
    log::set_max_level(log::LevelFilter::Info);
    let mut cap_secs: u64 = 120;
    let mut threads = std::thread::available_parallelism().map_or(1, |n| n.get());
    for a in std::env::args().skip(1) {
        match a.split_once('=') {
            Some(("cap", v)) => cap_secs = v.parse().expect("cap is seconds"),
            Some(("threads", v)) => threads = v.parse().expect("threads is a number"),
            _ => files.push(PathBuf::from(a)),
        }
    }
    assert!(!files.is_empty(), "usage: ghost_probe <case.json>... [cap=SECONDS] [threads=N]");

    let mut failed = false;
    for path in &files {
        let (case, pool, fixed) = case_io::load(path);
        let st = &case.settings;
        // The roster the stage itself arms — the guard must never re-derive
        // these rules, or it drifts from the code it guards.
        let armed = optimizer::ghost_roster(st);
        let (n_weighted, ehp_ghost, dmg_ghost) = (armed.n_weighted, armed.ehp, armed.damage);
        println!(
            "{}: {} pool + {} fixed · ghosts: {n_weighted} stat + {} eHP + {} damage",
            path.display(),
            pool.len(),
            fixed.len(),
            u8::from(ehp_ghost),
            u8::from(dmg_ghost)
        );
        if armed.total() == 0 {
            println!("  no ghosts armed — Prepare is free for this shape, PASS");
            continue;
        }

        let started = Instant::now();
        let deadline = started + std::time::Duration::from_secs(cap_secs);
        let p = optimizer::stat_potentials(
            &pool,
            &fixed,
            &case.sets,
            &case.ctx,
            st,
            threads,
            |_, _| Instant::now() < deadline,
        );
        let elapsed = started.elapsed();

        let stats_missing: Vec<usize> =
            (0..STATS).filter(|&s| st.rules[s].weight > 0.0 && p.stats[s] == 1.0).collect();
        let ehp_missing = ehp_ghost && p.ehp == 1.0;
        let dmg_missing = dmg_ghost && p.damage == 1.0;
        let capped = elapsed.as_secs() >= cap_secs;
        println!(
            "  prepare {elapsed:?} · ehp_pot={:.2} dmg_pot={:.2} · unit stat divisors {stats_missing:?}",
            p.ehp, p.damage
        );
        if capped || !stats_missing.is_empty() || ehp_missing || dmg_missing {
            println!(
                "  FAIL — {}an armed ghost left its 1.0 fallback (the Prepare hang shape)",
                if capped { "hit the cap; " } else { "" }
            );
            failed = true;
        } else {
            println!("  PASS");
        }
    }
    if failed {
        std::process::exit(1);
    }
}
