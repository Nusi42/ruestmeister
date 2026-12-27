//! Traces a run's SearchPhase transitions and measures cancel latency:
//!
//!   cargo run -p optimizer --release --example phase_trace -- <case.json> [cancel=<secs>]
//!
//! Prints every phase change with its wall-clock offset, then (with cancel=)
//! returns `false` from the progress callback at that offset and reports how
//! long the search took to actually return — the number the Cancel button
//! lives or dies by.

use optimizer::{Progress, SearchPhase};
use std::time::Instant;

#[path = "shared/case_io.rs"]
mod case_io;

fn main() {
    let mut path = None;
    let mut cancel_at: Option<f64> = None;
    for a in std::env::args().skip(1) {
        if let Some(v) = a.strip_prefix("cancel=") {
            cancel_at = Some(v.parse().expect("cancel=<secs>"));
        } else {
            path = Some(a);
        }
    }
    let path = path.expect("usage: phase_trace <case.json> [cancel=<secs>]");
    let (case, pool, fixed) = case_io::load(std::path::Path::new(&path));

    let started = Instant::now();
    let mut st = case.settings.clone();
    let mut last_done = None;
    let potentials =
        optimizer::stat_potentials(&pool, &fixed, &case.sets, &case.ctx, &st, 1, |done, total| {
            if last_done.replace(done) != Some(done) {
                println!("[{:7.2}s] prepare ghost {done}/{total}", started.elapsed().as_secs_f64());
            }
            cancel_at.is_none_or(|c| started.elapsed().as_secs_f64() < c)
        });
    potentials.apply_to(&mut st);
    println!("[{:7.2}s] ghosts done", started.elapsed().as_secs_f64());

    let mut last_phase: Option<SearchPhase> = None;
    let mut cancel_signaled: Option<Instant> = None;
    let out = optimizer::optimize(&pool, &fixed, &case.sets, &case.ctx, &st, |p: Progress<'_>| {
        if last_phase != Some(p.phase) {
            last_phase = Some(p.phase);
            println!(
                "[{:7.2}s] phase {:?} (covered {:.3}, best {:.0})",
                started.elapsed().as_secs_f64(),
                p.phase,
                p.covered,
                p.best
            );
        }
        match cancel_at {
            Some(c) if started.elapsed().as_secs_f64() >= c => {
                if cancel_signaled.is_none() {
                    cancel_signaled = Some(Instant::now());
                    println!("[{:7.2}s] CANCEL signaled", started.elapsed().as_secs_f64());
                }
                false
            }
            _ => true,
        }
    });
    let total = started.elapsed().as_secs_f64();
    println!(
        "[{total:7.2}s] returned: complete={}, builds={}, evaluated={}, checked={}",
        out.complete,
        out.builds.len(),
        out.evaluated,
        out.checked
    );
    if let Some(sig) = cancel_signaled {
        println!("cancel latency: {:.3}s (signal -> return)", sig.elapsed().as_secs_f64());
    }
}
