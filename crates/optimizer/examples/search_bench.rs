//! Synthetic search benchmark — REUSABLE tooling, no account data. Mirrors
//! the run shape the direction bounds were built for: score on one axis
//! (SPD), hard floors on axes the score ignores (RES, ACC), a realistic
//! per-slot candidate count. Prints elapsed, checked (bound checks) and
//! evaluated (leaves) so a bounds change can be judged in seconds:
//!
//!   cargo run -p optimizer --example search_bench --release
//!
//! The pool is deterministic (fixed LCG seed) — numbers are comparable
//! across runs and machines of the same class.

use optimizer::{optimize, ChampionCtx, EhpCurve, Settings, StatRule, ACC, RES, SLOTS, SPD, STATS};

#[path = "shared/synthetic.rs"]
mod synthetic;
use synthetic::{pool, sets};

fn main() {
    let pieces = pool(20260802, 120, SLOTS as u8);
    let ctx = ChampionCtx {
        base: optimizer::core_sheet([15000.0, 1200.0, 900.0, 100.0, 30.0, 60.0, 0.15, 0.5]),
        other: optimizer::core_sheet([500.0, 50.0, 40.0, 5.0, 0.0, 0.0, 0.0, 0.0]),
        set_amplifier: 1.0,
        los_amp: 0.0,
        awakening_grade: None,
        coupling: Vec::new(),
        grant_points: [0.0; optimizer::STATS],
    };
    let mut rules = [StatRule::default(); STATS];
    rules[SPD].weight = 1.0;
    rules[RES].min = Some(250.0);
    rules[ACC].min = Some(280.0);
    let st = Settings {
        ehp_weight: 0.0,
        taken_axes: Vec::new(),
        set_taken: Vec::new(),
        taken_gates: Vec::new(),
        rules,
        // Unit divisors — a constant per-axis scale never changes pruning,
        // so the bench needs no ghost runs.
        potentials: [1.0; STATS],
        ehp_potential: 1.0,
        required_sets: vec![],
        slot_enabled: [true; SLOTS],
        tie_breakers: vec![],
        tie_tolerance: 0.0,
        top_n: 10,
        ehp: EhpCurve { max_mitigation: 0.85, def_exp_factor: 2.0, def_exp_divisor: 3000.0 },
        ehp_def_scale: 1.0,
        ehp_taken_mult: 1.0,
        damage: None,
    };
    let started = std::time::Instant::now();
    let out = optimize(&pieces, &[], &sets(), &ctx, &st, |_| true);
    let secs = started.elapsed().as_secs_f64();
    println!(
        "pool {} pieces over 9 slots · {} checked · {} evaluated · {} builds · {:.2}s · {:.1}M checks/s",
        pieces.len(),
        out.checked,
        out.evaluated,
        out.builds.len(),
        secs,
        out.checked as f64 / secs / 1e6,
    );
    assert!(out.complete);
}
