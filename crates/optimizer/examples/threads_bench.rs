//! Thread-scaling benchmark for the exhaustive pass — REUSABLE tooling, no
//! account data. Answers one question the fixtures can't right now: how well
//! does [`optimizer::optimize_with`]'s root split actually scale, and where
//! does it stop scaling?
//!
//!   cargo run -p optimizer --release --example threads_bench -- [threads=1,2,4,...] [repeat=N] [per_slot=N] [seed=N]
//!
//! The pool is the same deterministic LCG shape `search_bench` uses (fixed
//! seed), so numbers are comparable across runs and across machines of the
//! same class. Per thread count it prints wall time, speedup vs. the 1-thread
//! run, parallel efficiency, and the work counters — `checked`/`evaluated`
//! must stay IDENTICAL across thread counts on a completed run, which is the
//! correctness check that the split isn't duplicating or dropping work.

use optimizer::{
    optimize_with, ChampionCtx, EhpCurve, Settings, StatRule, ACC, ATK, CD, CR, RES, SLOTS, SPD,
    STATS,
};
use std::time::Instant;

#[path = "shared/synthetic.rs"]
mod synthetic;
use synthetic::{pool, sets};

fn main() {
    let mut thread_list: Vec<usize> = vec![1, 2, 4, 8, 16, 32];
    let mut repeat = 3usize;
    let mut per_slot = 120usize;
    let mut seed = 20260802u64;
    // A single weighted axis prunes so hard the search finishes in
    // milliseconds — no mass to split, and a scaling number off it says
    // nothing. `hard=on` spreads the weight over four axes with floors on
    // two more, which is the dense-plateau shape a real run has.
    let mut hard = false;
    // `tight=<floor>` is the mode that actually loads the exhaustive pass —
    // see the rule construction below.
    let mut tight = false;
    let mut tight_floor = 300.0f64;
    for a in std::env::args().skip(1) {
        match a.split_once('=') {
            Some(("threads", v)) => {
                thread_list = v
                    .split(',')
                    .map(|t| {
                        let n: usize = t.parse().expect("threads is a comma list of numbers");
                        if n == 0 {
                            std::thread::available_parallelism().map_or(1, |c| c.get())
                        } else {
                            n
                        }
                    })
                    .collect();
            }
            Some(("repeat", v)) => repeat = v.parse().expect("repeat is a number"),
            Some(("per_slot", v)) => per_slot = v.parse().expect("per_slot is a number"),
            Some(("seed", v)) => seed = v.parse().expect("seed is a number"),
            Some(("hard", v)) => hard = v.eq_ignore_ascii_case("on"),
            Some(("tight", v)) => {
                tight = true;
                tight_floor = v.parse().expect("tight is the RES/ACC floor");
            }
            _ => panic!(
                "usage: threads_bench [threads=1,2,4] [repeat=N] [per_slot=N] [seed=N] [hard=on] [tight=FLOOR]"
            ),
        }
    }

    let pieces = pool(seed, per_slot, SLOTS as u8);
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
    if tight {
        // The exhaustive pass only has mass when the incumbent the warm start
        // arms is HARD to beat and hard to prove optimal: tight
        // floors on axes the score ignores force the walk to keep descending
        // to check feasibility instead of cutting on score alone.
        rules[SPD].weight = 0.50;
        rules[ATK].weight = 0.50;
        rules[RES].min = Some(tight_floor);
        rules[ACC].min = Some(tight_floor);
        rules[CR].min = Some(0.35);
    } else if hard {
        // Weight spread across four axes: no single axis dominates, so the
        // score bound stays loose and the tree keeps real mass.
        rules[SPD].weight = 0.30;
        rules[ATK].weight = 0.30;
        rules[CR].weight = 0.20;
        rules[CD].weight = 0.20;
        rules[RES].min = Some(150.0);
        rules[ACC].min = Some(180.0);
    } else {
        rules[SPD].weight = 1.0;
        rules[RES].min = Some(250.0);
        rules[ACC].min = Some(280.0);
    }
    let st = Settings {
        ehp_weight: 0.0,
        taken_axes: Vec::new(),
        set_taken: Vec::new(),
        taken_gates: Vec::new(),
        rules,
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

    println!(
        "pool {} pieces over 9 slots · {} cores reported · repeat {} (best of)",
        pieces.len(),
        std::thread::available_parallelism().map_or(0, |c| c.get()),
        repeat,
    );
    println!(
        "{:>7}  {:>9}  {:>8}  {:>7}  {:>14}  {:>14}  {:>8}  {:>9}  {:>6}",
        "threads", "best s", "speedup", "eff", "checked", "evaluated", "xs-work", "exh s", "exh%"
    );

    let mut baseline: Option<f64> = None;
    let mut reference_work: Option<(u64, u64)> = None;
    let mut reference_top: Option<f64> = None;
    for &t in &thread_list {
        let mut best = f64::MAX;
        let mut work = (0u64, 0u64);
        let mut best_exh = f64::MAX;
        let mut top: Option<f64> = None;
        for _ in 0..repeat {
            let started = Instant::now();
            // When the exhaustive pass first reports — everything before it
            // is the sequential prologue (tables, ghost runs, seed),
            // which no threading library can touch.
            let mut exhaustive_from: Option<std::time::Duration> = None;
            let out = optimize_with(&pieces, &[], &sets(), &ctx, &st, t, |p| {
                if p.phase == optimizer::SearchPhase::Exhaustive && exhaustive_from.is_none() {
                    exhaustive_from = Some(started.elapsed());
                }
                true
            });
            let elapsed = started.elapsed();
            let secs = elapsed.as_secs_f64();
            assert!(out.complete, "run must complete for the timing to mean anything");
            if secs < best {
                best = secs;
                best_exh = exhaustive_from.map_or(0.0, |from| (elapsed - from).as_secs_f64());
            }
            work = (out.checked, out.evaluated);
            top = out.builds.first().map(|b| b.score);
        }
        let base = *baseline.get_or_insert(best);
        // The invariant of a completed exact search is the OPTIMUM, not the
        // path taken to prove it. Both counters legitimately move with the
        // thread count: workers race to arm the shared incumbent, so a
        // parallel run both checks and evaluates nodes a sequential walk
        // would already have pruned. That speculative excess is the real
        // cost of the split — the thing a different work-stealing library
        // would change — so it is reported (`xs-work`, on `checked`) rather
        // than asserted away. What must not move is the score.
        //
        // A run that finds NOTHING is rejected rather than tolerated: an
        // over-tight `tight=` floor is infeasible, `complete` is still true
        // (only cancellation clears it), and a `None` here would park the
        // check on its own "first run" arm forever — every later thread count
        // re-takes it and the assertion never runs. The table would then print
        // a clean scaling curve whose one correctness check had never fired.
        let got = top.unwrap_or_else(|| {
            panic!(
                "no build found — the constraints are infeasible, so there is \
                 no optimum to hold fixed and nothing worth timing (lower `tight=`)"
            )
        });
        match reference_top {
            None => reference_top = Some(got),
            Some(want) => assert!(
                (want - got).abs() <= 1e-9 * want.abs().max(1.0),
                "thread count changed the optimum ({t} threads): {got} != {want}"
            ),
        }
        let overhead = match reference_work {
            None => {
                reference_work = Some(work);
                0.0
            }
            Some((base_checked, _)) => (work.0 as f64 / base_checked as f64 - 1.0) * 100.0,
        };
        println!(
            "{t:>7}  {:>9.3}  {:>7.2}x  {:>6.0}%  {:>14}  {:>14}  {overhead:>+7.2}%  {:>9.3}  {:>5.0}%",
            best,
            base / best,
            (base / best) / t as f64 * 100.0,
            work.0,
            work.1,
            best_exh,
            best_exh / best * 100.0,
        );
    }
}
