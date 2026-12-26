//! Times the Reachable-ceilings sequence (the `optimizer_stat_ceilings`
//! command's ghost ladder) against a frozen benchmark fixture:
//!
//!   cargo run -p optimizer --release --example ceilings_bench -- <case.json>
//!
//! Per ghost: the axis, its wall time, and whether it completed or hit the
//! wall-clock budget — the number the Stats tab actually waits on. The DMG
//! row is benched here for PERF work even though the app no longer shows a
//! damage ceiling (misleading without crit context).

use optimizer::STATS;
use std::time::Instant;

#[path = "shared/case_io.rs"]
mod case_io;

const LABELS: [&str; STATS] = optimizer::AXIS_DEBUG_LABELS;
// The panel's own budget — measuring a different wall than the app ships
// would make the bench's numbers fiction.
use optimizer::CURVE_GHOST_BUDGET;

fn main() {
    let path = std::env::args().nth(1).expect("usage: ceilings_bench <case.json>");
    let (case, pool, fixed) = case_io::load(std::path::Path::new(&path));
    let solver = case.settings.clone();

    let base_ghost = {
        let mut g = solver.clone();
        g.ehp_weight = 0.0;
        g.damage = None;
        g.potentials = [1.0; STATS];
        g.ehp_potential = 1.0;
        g.tie_breakers = Vec::new();
        g.top_n = 1;
        for rule in g.rules.iter_mut() {
            rule.weight = 0.0;
        }
        g
    };
    let total = Instant::now();
    for s in 0..STATS {
        let mut ghost = base_ghost.clone();
        ghost.rules[s].weight = 1.0;
        let t = Instant::now();
        let out = optimizer::optimize_ghost(&pool, &fixed, &case.sets, &case.ctx, &ghost, |_| {
            t.elapsed() < CURVE_GHOST_BUDGET
        });
        println!(
            "{:>4}: {:6.2}s · {} checked · {}",
            LABELS[s],
            t.elapsed().as_secs_f64(),
            out.checked,
            if out.complete { "complete" } else { "INCOMPLETE" },
        );
    }
    let mut ghost = base_ghost.clone();
    ghost.ehp_weight = 1.0;
    let t = Instant::now();
    let out = optimizer::optimize_ghost(&pool, &fixed, &case.sets, &case.ctx, &ghost, |_| {
        t.elapsed() < CURVE_GHOST_BUDGET
    });
    println!(
        " eHP: {:6.2}s · {} checked · {}",
        t.elapsed().as_secs_f64(),
        out.checked,
        if out.complete { "complete" } else { "capped" },
    );
    if let Some(d) = &solver.damage {
        let mut ghost = base_ghost.clone();
        ghost.damage =
            Some(optimizer::DamageObjective { weight: 1.0, potential: 1.0, ..d.clone() });
        let t = Instant::now();
        let out = optimizer::optimize_ghost(&pool, &fixed, &case.sets, &case.ctx, &ghost, |_| {
            t.elapsed() < CURVE_GHOST_BUDGET
        });
        println!(
            " DMG: {:6.2}s · {} checked · {}",
            t.elapsed().as_secs_f64(),
            out.checked,
            if out.complete { "complete" } else { "capped" },
        );
    }
    println!("TOTAL {:.2}s", total.elapsed().as_secs_f64());
}
