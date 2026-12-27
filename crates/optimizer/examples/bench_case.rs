//! Replays frozen benchmark fixtures (see [`optimizer::Case`]) through the
//! same ghost-potentials + exact-search pipeline the app's Optimize button
//! runs — the recurring performance AND regression test over real
//! configurations:
//!
//!   cargo run -p optimizer --release --example bench_case -- <case.json>... [repeat=N] [cap=SECONDS] [ties=off] [record=on] [stats=on] [trace=on] [checks=N] [weights=none|AXIS:PRIO,...]
//!
//! `stats=on` adds the profiling view: the incumbent trajectory (every
//! rank-1 improvement with its elapsed time), the warm-start quality, and
//! the per-depth cut breakdown (which bound kills where, what scans cost).
//!
//! Fixtures are captured with `store_run … dump=<file>` and live in
//! `crates/optimizer/cases/` next to their shared gear file — they freeze a
//! run's complete inputs, so the numbers stay comparable after the account's
//! gear moves on.
//!
//! `weights=` overrides the case's objective for A/B pruning experiments on
//! the same pool — priorities are UI pool shares and the eHP pseudo-stat is
//! an axis like any other (`weights=EHP:100` = the classic survival
//! objective; `weights=EHP:100,SPD:50` a mix; a scored eHP parks HP/DEF,
//! mirroring the app's mapping). Like `ties=off`, an override skips the
//! recorded assertions.
//!
//! `record=on` writes the run's findings (per-rank score, pieces, shown stat
//! sheet) into the fixture as the expected outcome. Every later run asserts
//! against it and exits non-zero on drift: scores/stats must match to 1e-6;
//! builds that differ only within an exact score-and-tie-key tie count as a
//! pass (tie-variant), because rank order inside a perfect tie is not
//! specified. `ties=off` drops the case's tie breakers to isolate their cost
//! (assertions are skipped — the fixture describes the real config).
//!
//! Per repeat: ghost time, search time, total, bound checks, leaves, and the
//! elapsed moment the rank-1 score last improved (how long the search kept
//! FINDING vs. merely PROVING).

use optimizer::{ExpectedBuild, Potentials, DEF, HP, STATS};
use std::path::PathBuf;
use std::time::{Duration, Instant};

#[path = "shared/case_io.rs"]
mod case_io;

const LABELS: [&str; STATS] = optimizer::AXIS_DEBUG_LABELS;
use case_io::{verify, EPS};

/// Compact engineering formatting for the big counters (12.3G, 45.6M, 789k).
fn eng(v: u64) -> String {
    let f = v as f64;
    if f >= 1e9 {
        format!("{:.2}G", f / 1e9)
    } else if f >= 1e6 {
        format!("{:.1}M", f / 1e6)
    } else if f >= 1e3 {
        format!("{:.1}k", f / 1e3)
    } else {
        format!("{v}")
    }
}

/// Per-depth cut breakdown (stats=on): which bound does the work, where,
/// and what the scans cost.
fn print_stats(s: &optimizer::SearchStats) {
    if s.warm_best > f64::MIN {
        println!(
            "  warm start: best {:.4} · floor {} · {:.2}s",
            s.warm_best,
            if s.warm_floor > f64::MIN { format!("{:.4}", s.warm_floor) } else { "-".into() },
            s.warm_secs
        );
    }
    let prof_kill_sum = |d: usize| s.kill_profile.iter().map(|p| p[d]).sum::<u64>();
    let prof_pts_sum = |d: usize| s.profile_points.iter().map(|p| p[d]).sum::<u64>();
    println!(
        "  {:>5} {:>8} {:>8} {:>8} {:>8} {:>14} {:>14} {:>14} {:>10} {:>10}",
        "depth",
        "nodes",
        "feas",
        "maxcap",
        "profKO",
        "dirbrk(skip)",
        "scorebrk(skip)",
        "sfxbrk(skip)",
        "direvals",
        "profpts"
    );
    for d in 0..10 {
        if s.nodes[d] == 0 {
            continue;
        }
        println!(
            "  {:>5} {:>8} {:>8} {:>8} {:>8} {:>14} {:>14} {:>14} {:>10} {:>10}",
            d,
            eng(s.nodes[d]),
            eng(s.kill_feasibility[d]),
            eng(s.kill_maxcap[d]),
            eng(prof_kill_sum(d)),
            format!("{}({})", eng(s.dir_break[d]), eng(s.dir_break_skipped[d])),
            format!("{}({})", eng(s.score_break[d]), eng(s.score_break_skipped[d])),
            format!("{}({})", eng(s.sfx_break[d]), eng(s.sfx_break_skipped[d])),
            eng(s.dir_evals[d]),
            eng(prof_pts_sum(d)),
        );
    }
    for (pi, kills) in s.kill_profile.iter().enumerate() {
        println!(
            "  profile {}: kills {} · runs {} · points {}",
            pi,
            eng(kills.iter().sum()),
            eng(s.profile_runs[pi].iter().sum()),
            eng(s.profile_points[pi].iter().sum()),
        );
    }
    println!("  leaf floor-rejects: {}", eng(s.leaf_infeasible));
}

/// One `trace=on` line per interim snapshot: phase, counters, and the top
/// builds with their stored score, their re-scored sheet and sets.
fn trace_top(
    p: &optimizer::Progress<'_>,
    top: &[optimizer::Build],
    pool: &[optimizer::Piece],
    fixed: &[optimizer::Piece],
    st: &optimizer::Settings,
    at: Duration,
) {
    // The piece in the state the build wore it: theorycraft lists one
    // artifact several times under its own id.
    let piece = |b: &optimizer::Build, k: usize| {
        let (asc, shape) =
            (b.ascends.get(k).cloned().flatten(), b.shapes.get(k).copied().flatten());
        pool.iter()
            .chain(fixed)
            .find(|q| q.id == b.piece_ids[k] && q.ascend_variant == asc && q.shape == shape)
    };
    let sorted = top.windows(2).all(|w| w[0].score >= w[1].score);
    println!(
        "    trace {:?} {:.2}s checked {} best {:.6}{}",
        p.phase,
        at.as_secs_f64(),
        eng(p.checked),
        p.best,
        if sorted { "" } else { " UNSORTED" }
    );
    for (i, b) in top.iter().enumerate() {
        let pieces: Vec<&optimizer::Piece> =
            (0..b.piece_ids.len()).filter_map(|k| piece(b, k)).collect();
        let worn = optimizer::worn_sets(&pieces);
        let again = optimizer::score_sheet(&b.totals, st, &worn);
        println!(
            "      #{} score {:.6} rescored {:.6}{} dmg {:.0} sets {:?}",
            i + 1,
            b.score,
            again,
            if (again - b.score).abs() > EPS { " MISMATCH" } else { "" },
            b.damage.unwrap_or(0.0),
            b.sets
        );
    }
}

fn main() {
    let mut files: Vec<PathBuf> = Vec::new();
    let mut repeat = 1usize;
    let mut cap = Duration::from_secs(600);
    let mut ties = true;
    let mut record = false;
    let mut stats = false;
    // trace=on: on every rank-1 change, snapshot the interim top (what the
    // app's Results table shows) and re-score each build from its pieces —
    // a stored score that disagrees with its own sheet, or an out-of-order
    // list, is printed as MISMATCH / UNSORTED.
    let mut trace = false;
    // checks=N: stop the search after N bound checks — the deterministic
    // budget (single-threaded, with RUESTMEISTER_SEED_BUDGET=0 or a budget the
    // preliminaries never reach), for A/B on a busy machine where a
    // wall-clock cap measures the neighbours.
    let mut max_checks = u64::MAX;
    // Cores for the exhaustive pass. 1 = the sequential search (the default,
    // so recorded timings stay comparable with every earlier measurement);
    // `threads=0` means auto, matching the app's own setting — which is
    // every core but one (`appconfig::auto_cores`), not every core.
    let mut threads = 1usize;
    let mut weights_override: Option<(f64, Vec<(usize, f64)>)> = None;
    for a in std::env::args().skip(1) {
        match a.split_once('=') {
            Some(("repeat", v)) => repeat = v.parse().expect("repeat is a number"),
            Some(("cap", v)) => cap = Duration::from_secs(v.parse().expect("cap is seconds")),
            Some(("threads", v)) => {
                threads = v.parse().expect("threads is a number (0 = auto)");
                if threads == 0 {
                    threads = appconfig::auto_cores();
                }
            }
            Some(("ties", v)) => ties = !v.eq_ignore_ascii_case("off"),
            Some(("record", v)) => record = v.eq_ignore_ascii_case("on"),
            Some(("stats", v)) => stats = v.eq_ignore_ascii_case("on"),
            Some(("trace", v)) => trace = v.eq_ignore_ascii_case("on"),
            Some(("checks", v)) => max_checks = v.parse().expect("checks is a number"),
            Some(("weights", v)) => {
                // Pool shares incl. the eHP pseudo-stat: weights=EHP:100 is
                // the classic survival objective; EHP:50,SPD:100 a mix.
                let mut ehp_p = 0.0;
                let mut stats: Vec<(usize, f64)> = Vec::new();
                if !v.eq_ignore_ascii_case("none") {
                    for pair in v.split(',') {
                        let (axis, prio) =
                            pair.split_once(':').expect("weights=AXIS:PRIO,... (EHP allowed)");
                        let p: f64 = prio.parse().expect("priority is a number");
                        if axis.eq_ignore_ascii_case("ehp") {
                            ehp_p = p;
                        } else {
                            let s = LABELS
                                .iter()
                                .position(|l| l.eq_ignore_ascii_case(axis))
                                .unwrap_or_else(|| panic!("unknown axis {axis}"));
                            stats.push((s, p));
                        }
                    }
                }
                weights_override = Some((ehp_p, stats));
            }
            _ => files.push(PathBuf::from(a)),
        }
    }
    assert!(
        !files.is_empty(),
        "usage: bench_case <case.json>... [repeat=N] [cap=SECONDS] [threads=N|0 (auto: all cores but one)] [ties=off] [record=on] [weights=none|AXIS:PRIO,...] (AXIS incl. EHP)"
    );
    let overridden = weights_override.is_some();
    assert!(
        (ties && !overridden) || !record,
        "record=on needs the real config — drop ties=off / weights="
    );

    let mut failures = 0usize;
    for path in &files {
        let (mut case, pool, fixed) = case_io::load(path);
        let mut settings = case.settings.clone();
        if !ties {
            settings.tie_breakers = Vec::new();
        }
        if let Some((ehp_p, prios)) = &weights_override {
            // UI pool shares → solver weights, mirroring `solver_settings`:
            // a scored eHP parks the raw HP/DEF shares.
            let kept: Vec<(usize, f64)> = prios
                .iter()
                .copied()
                .filter(|&(s, _)| !(*ehp_p > 0.0 && (s == HP || s == DEF)))
                .collect();
            let total: f64 = ehp_p + kept.iter().map(|&(_, p)| p).sum::<f64>();
            for rule in settings.rules.iter_mut() {
                rule.weight = 0.0;
            }
            settings.ehp_weight = if total > 0.0 { ehp_p / total } else { 0.0 };
            for &(s, p) in &kept {
                settings.rules[s].weight = if total > 0.0 { p / total } else { 0.0 };
            }
        }
        let mut weighted: Vec<String> = (0..STATS)
            .filter(|&s| settings.rules[s].weight > 0.0)
            .map(|s| format!("{} {:.2}", LABELS[s], settings.rules[s].weight))
            .collect();
        if settings.ehp_weight > 0.0 {
            weighted.insert(0, format!("eHP {:.2}", settings.ehp_weight));
        }
        println!(
            "{}: {} pool + {} fixed pieces · weights {} · ties {:?} · top {}",
            path.display(),
            pool.len(),
            fixed.len(),
            weighted.join(" / "),
            settings.tie_breakers,
            settings.top_n,
        );

        let mut last_outcome = None;
        let mut last_potentials = Potentials { stats: [1.0; STATS], ehp: 1.0, damage: 1.0 };
        for r in 0..repeat {
            let started = Instant::now();
            let potentials = optimizer::stat_potentials(
                &pool,
                &fixed,
                &case.sets,
                &case.ctx,
                &settings,
                threads,
                |_, _| started.elapsed() < cap,
            );
            let ghost = started.elapsed();
            let mut st = settings.clone();
            potentials.apply_to(&mut st);
            // Elapsed at the last rank-1 improvement — how long the search
            // kept finding, vs. proving nothing better exists.
            let mut best_seen = f64::MIN;
            let mut top_ids: Vec<Vec<i64>> = Vec::new();
            let mut best_at = Duration::ZERO;
            // EXHAUSTIVE-phase coverage only — the seed/wave stages report
            // stage-local fractions that saturate toward 1.0 (same
            // instrument-error class as the `optimize_sub`
            // shortlist-coverage bug; see damage_bench).
            let mut covered_last = 0.0f64;
            // High-water of the STREAMED checked counter — what the app's
            // rail renders live. On a parallel run it must track the fleet
            // (the folded outcome total), not one worker's share; comparing
            // the two in the summary is the regression check for that.
            let mut live_checked = 0u64;
            let out =
                optimizer::optimize_with(&pool, &fixed, &case.sets, &case.ctx, &st, threads, |p| {
                    if p.phase == optimizer::SearchPhase::Exhaustive {
                        covered_last = covered_last.max(p.covered);
                    }
                    live_checked = live_checked.max(p.checked);
                    // Every change of the top list's MEMBERSHIP, not only of
                    // rank 1 — a row that enters and leaves again is what a
                    // user watching Results sees "jump".
                    if trace {
                        let top = (p.top)();
                        let ids: Vec<Vec<i64>> = top.iter().map(|b| b.piece_ids.clone()).collect();
                        if !ids.is_empty() && ids != top_ids {
                            top_ids = ids;
                            trace_top(&p, &top, &pool, &fixed, &st, started.elapsed());
                        }
                    }
                    if p.best > best_seen {
                        best_seen = p.best;
                        best_at = started.elapsed();
                        if stats {
                            // `checked` here is the LIVE stream value — the same
                            // number the app's rail renders — so a parallel run
                            // must show the fleet's count, not one worker's
                            // (that under-report hid the root split for a day).
                            println!(
                                "    best {:.4} at {:.2}s (covered {:.3}% · checked {})",
                                p.best,
                                best_at.as_secs_f64(),
                                p.covered * 100.0,
                                eng(p.checked),
                            );
                        }
                    }
                    started.elapsed() < cap && p.checked < max_checks
                });
            let total = started.elapsed();
            println!(
                "  run {}: ghosts {:.2}s · search {:.2}s · total {:.2}s · {} checked (live {}) · {} evaluated · best from {:.2}s{}",
                r + 1,
                ghost.as_secs_f64(),
                (total - ghost).as_secs_f64(),
                total.as_secs_f64(),
                out.checked,
                eng(live_checked),
                out.evaluated,
                best_at.as_secs_f64(),
                if out.complete {
                    "".into()
                } else {
                    // A capped run's honest A/B metric: how much of the space
                    // was settled when the cap fired. Both readings are
                    // printed — the last progress sample, and the OUTCOME's
                    // own recorded share (what the app shows on Results), so
                    // a drift between them is visible here rather than only
                    // in the UI.
                    format!(
                        " · CAPPED at {:.6}% covered (outcome says {:.6}%) (incomplete!)",
                        covered_last * 100.0,
                        out.covered * 100.0
                    )
                },
            );
            if stats {
                print_stats(&out.stats);
            }
            last_outcome = Some(out);
            last_potentials = potentials;
        }
        let Some(out) = last_outcome else { continue };
        let kept: Vec<String> = out
            .reduction
            .iter()
            .map(|r| format!("s{} {}→{}", r.slot, r.candidates, r.kept))
            .collect();
        println!("  dominance: {}", kept.join(" · "));
        let scores: Vec<String> = out.builds.iter().map(|b| format!("{:.6}", b.score)).collect();
        println!("  top scores: {}", scores.join(" "));

        if !out.complete {
            println!("  NOT VERIFIED — capped before completing");
            failures += 1;
        } else if record {
            case.expected = out
                .builds
                .iter()
                .map(|b| ExpectedBuild {
                    score: b.score,
                    piece_ids: b.piece_ids.clone(),
                    totals: b.totals,
                })
                .collect();
            case.expected_potentials = Some(last_potentials.stats);
            case.expected_ehp_potential = Some(last_potentials.ehp);
            case.expected_damage_potential =
                settings.damage.is_some().then_some(last_potentials.damage);
            case_io::save_case(path, &case);
            println!("  recorded {} expected builds + potentials", case.expected.len());
        } else if !ties || overridden {
            println!("  (overridden config — expectation not asserted)");
        } else if case.expected.is_empty() {
            println!("  no expectation recorded yet — run with record=on");
        } else {
            match verify(&case, &out.builds, &last_potentials) {
                Ok(kind) => println!("  {kind}"),
                Err(why) => {
                    println!("  FAIL: {why}");
                    failures += 1;
                }
            }
        }
    }
    if failures > 0 {
        std::process::exit(1);
    }
}
