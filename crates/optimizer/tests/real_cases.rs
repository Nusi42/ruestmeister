//! Real-account fixtures replayed under `cargo test` — the frozen cases in
//! `crates/optimizer/cases/` that prove in about a second, asserted against
//! their recorded outcome exactly as `bench_case` asserts them. The synthetic
//! brute-force tests in `lib.rs` prove the bounds exact on small random
//! pools; these keep a REAL shape honest (a bound that over-cuts on real
//! gear loses a recorded build here). The heavy cases stay with
//! `bench_case`.

#[path = "../examples/shared/case_io.rs"]
mod case_io;

use std::path::Path;
use std::time::{Duration, Instant};

/// Far above the ~1 s these cases take: a regression that stops a case
/// completing fails the test instead of hanging it.
const CAP: Duration = Duration::from_secs(120);

fn replay(name: &str) {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("cases").join(name);
    let (case, pool, fixed) = case_io::load(&path);
    assert!(!case.expected.is_empty(), "{name}: no recorded outcome");
    let mut st = case.settings.clone();
    let pots =
        optimizer::stat_potentials(&pool, &fixed, &case.sets, &case.ctx, &st, 1, |_, _| true);
    pots.apply_to(&mut st);
    let started = Instant::now();
    let out = optimizer::optimize_with(&pool, &fixed, &case.sets, &case.ctx, &st, 1, |_| {
        started.elapsed() < CAP
    });
    assert!(out.complete, "{name}: did not complete");
    if let Err(why) = case_io::verify(&case, &out.builds, &pots) {
        panic!("{name}: {why}");
    }
}

/// Damage + 4× Stone Skin, the other five slots free for any damage set —
/// the shape the required-set profile floor (`floor_pot`) exists for.
#[test]
fn stone_skin_damage_case() {
    replay("torrux-ss4-small.json");
}
