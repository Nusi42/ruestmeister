//! Required-set PATTERN probe: how hard is a run once it is told WHICH slots
//! wear the required set?
//!
//!   cargo run -p optimizer --release --example pattern_probe -- <case.json> [cap=SECONDS] [patterns=best|all] [checks=N]
//!
//! For a case with one required set (`set × need`), a "pattern" is the exact
//! set of slots that wear it. Every build has exactly one pattern, so the
//! patterns PARTITION the space: slot in the pattern → only that set's
//! pieces, slot outside → every other piece. `patterns=best` solves the
//! pattern of the case's best known build (a first full run finds it);
//! `patterns=all` walks every pattern and prints per-pattern work. Work is
//! reported as bound CHECKS (deterministic single-threaded), not wall clock.

use optimizer::Piece;
use std::path::PathBuf;
use std::time::{Duration, Instant};

#[path = "shared/case_io.rs"]
mod case_io;

fn main() {
    let mut file: Option<PathBuf> = None;
    let mut cap = Duration::from_secs(120);
    let mut all = false;
    let mut max_checks = u64::MAX;
    for a in std::env::args().skip(1) {
        match a.split_once('=') {
            Some(("cap", v)) => cap = Duration::from_secs(v.parse().expect("cap is seconds")),
            Some(("patterns", v)) => all = v == "all",
            Some(("checks", v)) => max_checks = v.parse().expect("checks is a number"),
            _ => file = Some(PathBuf::from(a)),
        }
    }
    let path =
        file.expect("usage: pattern_probe <case.json> [cap=S] [patterns=best|all] [checks=N]");
    let (case, pool, fixed) = case_io::load(&path);
    // Potentials of the FULL pool, so every pattern's scores compare.
    let mut st = case.settings.clone();
    let pots =
        optimizer::stat_potentials(&pool, &fixed, &case.sets, &case.ctx, &st, 1, |_, _| true);
    pots.apply_to(&mut st);
    let &(req_set, need) = case.settings.required_sets.first().expect("case has a required set");
    let mut slots: Vec<u8> = pool.iter().map(|p| p.slot).collect();
    slots.sort_unstable();
    slots.dedup();
    for &s in &slots {
        let n = pool.iter().filter(|p| p.slot == s).count();
        let r = pool.iter().filter(|p| p.slot == s && p.set == req_set).count();
        println!("slot {s}: {n} pieces, {r} of set {req_set}");
    }
    let supply: Vec<u8> = slots
        .iter()
        .copied()
        .filter(|&s| pool.iter().any(|p| p.slot == s && p.set == req_set))
        .collect();

    // Every subset of the supplying slots with >= need members.
    let mut patterns: Vec<Vec<u8>> = Vec::new();
    for mask in 0u32..(1 << supply.len()) {
        if mask.count_ones() >= need {
            patterns.push(
                (0..supply.len()).filter(|&i| mask & (1 << i) != 0).map(|i| supply[i]).collect(),
            );
        }
    }
    println!("{} patterns over supplying slots {supply:?}", patterns.len());
    if !all {
        let best = case.expected.first().map(|b| b.piece_ids.clone()).unwrap_or_else(|| {
            // No recorded optimum: take the pattern of a short full run's best.
            let t = Instant::now();
            let out =
                optimizer::optimize_with(&pool, &fixed, &case.sets, &case.ctx, &st, 1, |_| {
                    t.elapsed() < Duration::from_secs(15)
                });
            out.builds.first().expect("a build").piece_ids.clone()
        });
        let pat: Vec<u8> = pool
            .iter()
            .filter(|p| best.contains(&p.id) && p.set == req_set)
            .map(|p| p.slot)
            .collect();
        patterns = vec![pat];
    }

    let mut total_checks = 0u64;
    let mut best_overall = f64::MIN;
    for pat in &patterns {
        let sub: Vec<Piece> =
            pool.iter().filter(|p| (p.set == req_set) == pat.contains(&p.slot)).cloned().collect();
        let started = Instant::now();
        let out = optimizer::optimize_with(&sub, &fixed, &case.sets, &case.ctx, &st, 1, |p| {
            started.elapsed() < cap && p.checked < max_checks
        });
        total_checks += out.checked;
        let top = out.builds.first().map_or(f64::MIN, |b| b.score);
        best_overall = best_overall.max(top);
        println!(
            "pattern {pat:?}: {} pieces · complete={} · covered {:.4}% · {} checked · {} evaluated · top {:.6} · {:.1}s{}",
            sub.len(),
            out.complete,
            out.covered * 100.0,
            out.checked,
            out.evaluated,
            top,
            started.elapsed().as_secs_f64(),
            out.builds.first().map(|b| format!(" sets {:?}", b.sets)).unwrap_or_default(),
        );
    }
    println!("total {total_checks} checked · best {best_overall:.6}");
}
