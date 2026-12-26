//! SYNTHETIC damage benchmark — the generality check for the damage-run
//! speed work ("is the improvement genuine or
//! specific to my account?"). The `cases/` fixtures all draw from ONE real
//! vault; this generates pools with deliberately DIFFERENT statistics
//! (grant-set density, C.DMG spread, floor tightness, pool size) so a lever
//! tuned to that vault's shape shows up as a pool where nothing improves.
//!
//!   cargo run -p optimizer --release --example damage_bench -- [cap=SECONDS]
//!
//! Per scenario: coverage at the cap, time to the final incumbent, and
//! whether it completed. Deterministic (fixed LCG seeds) — comparable
//! across builds, which is the whole point.

use optimizer::{
    optimize, ChampionCtx, DamageObjective, EhpCurve, Piece, SearchPhase, SetDef, Settings,
    StatLine, StatRule, ACC, ATK, CD, CR, DEF, HP, RES, SPD, STATS,
};
use std::time::{Duration, Instant};

struct Lcg(u64);
impl Lcg {
    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (self.0 >> 33) as f64 / (1u64 << 31) as f64
    }
}

/// Pool knobs that decide the search's SHAPE — each scenario moves them
/// away from the real vault's profile.
struct PoolSpec {
    seed: u64,
    per_slot: usize,
    /// How many distinct sets the pieces spread over.
    sets: i64,
    /// Share of pieces carrying a C.DMG substat (the damage curve axis).
    cd_share: f64,
    /// Share carrying SPD (the usual floor axis).
    spd_share: f64,
}

fn pool(spec: &PoolSpec) -> Vec<Piece> {
    let mut r = Lcg(spec.seed);
    let mut out = Vec::new();
    let mut id = 1i64;
    for slot in 1..=9u8 {
        for _ in 0..spec.per_slot {
            let mut lines = vec![StatLine {
                stat: ATK,
                flat: r.next() > 0.5,
                value: if r.next() > 0.5 { 150.0 + 100.0 * r.next() } else { 0.2 + 0.4 * r.next() },
            }];
            if r.next() < spec.cd_share {
                lines.push(StatLine { stat: CD, flat: false, value: 0.1 + 0.5 * r.next() });
            }
            if r.next() < spec.spd_share {
                lines.push(StatLine { stat: SPD, flat: true, value: 4.0 + 25.0 * r.next() });
            }
            if r.next() < 0.35 {
                lines.push(StatLine { stat: CR, flat: false, value: 0.05 + 0.2 * r.next() });
            }
            for _ in 0..2 {
                let stat = [HP, DEF, RES, ACC][(r.next() * 4.0) as usize % 4];
                lines.push(StatLine { stat, flat: true, value: 20.0 + 120.0 * r.next() });
            }
            out.push(Piece {
                id,
                slot,
                set: 1 + (id % spec.sets),
                lines,
                ascend_variant: None,
                shape: None,
            });
            id += 1;
        }
    }
    out
}

/// Sets with ignore-DEF / damage-amp ladders on a configurable share —
/// the channel the exact-arm ceilings and grant-aware ordering target.
fn sets_and_grants(
    n: i64,
    grant_share: f64,
) -> (Vec<SetDef>, Vec<optimizer::pool::SetDamageGrant>) {
    let mut defs = Vec::new();
    let mut grants = Vec::new();
    let mut r = Lcg(99);
    for set in 1..=n {
        let pieces = if set % 3 == 0 { 4 } else { 2 };
        let axis = [ATK, CD, SPD, CR, HP][(set as usize) % 5];
        defs.push(SetDef {
            set,
            pieces,
            bonuses: vec![StatLine {
                stat: axis,
                flat: axis == SPD,
                value: if axis == SPD { 8.0 } else { 0.1 + 0.1 * r.next() },
            }],
            tiers: vec![],
        });
        if r.next() < grant_share {
            let mut ig = [0.0; 10];
            let mut dmg = [0.0; 10];
            let step = 0.08 + 0.12 * r.next();
            let amp = if r.next() > 0.5 { 0.06 + 0.1 * r.next() } else { 0.0 };
            for k in 1..10usize {
                let comps = (k as u32 / pieces.max(1)) as f64;
                ig[k] = step * comps;
                dmg[k] = amp * comps;
            }
            grants.push(optimizer::pool::SetDamageGrant { set, ig, dmg_mul: dmg });
        }
    }
    (defs, grants)
}

fn ctx() -> ChampionCtx {
    ChampionCtx {
        base: optimizer::core_sheet([14000.0, 1500.0, 1000.0, 100.0, 30.0, 60.0, 0.15, 0.5]),
        other: optimizer::core_sheet([1500.0, 200.0, 100.0, 8.0, 10.0, 20.0, 0.0, 0.0]),
        set_amplifier: 1.0,
        los_amp: 0.0,
        awakening_grade: None,
        coupling: Vec::new(),
        grant_points: [0.0; optimizer::STATS],
    }
}

fn curve() -> EhpCurve {
    EhpCurve { max_mitigation: 0.85, def_exp_factor: 2.0, def_exp_divisor: 3000.0 }
}

struct Scenario {
    name: &'static str,
    spec: PoolSpec,
    sets: i64,
    grant_share: f64,
    enemy_def: f64,
    /// (axis, min) floors — the config shape that made runs expensive.
    floors: Vec<(usize, f64)>,
}

fn main() {
    let cap = std::env::args()
        .find_map(|a| a.strip_prefix("cap=").map(|v| v.parse::<u64>().expect("cap seconds")))
        .map(Duration::from_secs)
        .unwrap_or(Duration::from_secs(120));

    let scenarios = vec![
        Scenario {
            name: "dense-grants/high-DEF (vault-like)",
            spec: PoolSpec { seed: 5, per_slot: 240, sets: 14, cd_share: 0.45, spd_share: 0.5 },
            sets: 14,
            grant_share: 0.5,
            enemy_def: 4600.0,
            floors: vec![(SPD, 260.0), (CR, 1.0)],
        },
        Scenario {
            name: "NO grant sets (ig/amp levers idle)",
            spec: PoolSpec { seed: 17, per_slot: 240, sets: 14, cd_share: 0.45, spd_share: 0.5 },
            sets: 14,
            grant_share: 0.0,
            enemy_def: 4600.0,
            floors: vec![(SPD, 260.0), (CR, 1.0)],
        },
        Scenario {
            name: "low enemy DEF (mitigation nearly flat)",
            spec: PoolSpec { seed: 23, per_slot: 240, sets: 14, cd_share: 0.45, spd_share: 0.5 },
            sets: 14,
            grant_share: 0.5,
            enemy_def: 800.0,
            floors: vec![(SPD, 260.0), (CR, 1.0)],
        },
        Scenario {
            name: "no floors (bucketed-floor frontiers idle)",
            spec: PoolSpec { seed: 31, per_slot: 240, sets: 14, cd_share: 0.45, spd_share: 0.5 },
            sets: 14,
            grant_share: 0.5,
            enemy_def: 4600.0,
            floors: vec![],
        },
        Scenario {
            name: "C.DMG-poor pool (curve axis scarce)",
            spec: PoolSpec { seed: 43, per_slot: 240, sets: 14, cd_share: 0.08, spd_share: 0.5 },
            sets: 14,
            grant_share: 0.5,
            enemy_def: 4600.0,
            floors: vec![(SPD, 260.0), (CR, 1.0)],
        },
        Scenario {
            name: "few sets (dominance groups collapse)",
            spec: PoolSpec { seed: 57, per_slot: 240, sets: 3, cd_share: 0.45, spd_share: 0.5 },
            sets: 3,
            grant_share: 0.67,
            enemy_def: 4600.0,
            floors: vec![(SPD, 260.0), (CR, 1.0)],
        },
        Scenario {
            name: "BIG pool (2x per slot)",
            spec: PoolSpec { seed: 71, per_slot: 500, sets: 14, cd_share: 0.45, spd_share: 0.5 },
            sets: 14,
            grant_share: 0.5,
            enemy_def: 4600.0,
            floors: vec![(SPD, 260.0), (CR, 1.0)],
        },
    ];

    // `only=<substring>` runs one scenario (diagnosing a single shape).
    let only = std::env::args().find_map(|a| a.strip_prefix("only=").map(str::to_owned));
    for sc in &scenarios {
        if let Some(pat) = &only {
            if !sc.name.contains(pat.as_str()) {
                continue;
            }
        }
        let pieces = pool(&sc.spec);
        let (defs, grants) = sets_and_grants(sc.sets, sc.grant_share);
        let mut st = Settings {
            ehp_weight: 0.0,
            taken_axes: Vec::new(),
            set_taken: Vec::new(),
            taken_gates: Vec::new(),
            rules: [StatRule::default(); STATS],
            potentials: [1.0; STATS],
            ehp_potential: 1.0,
            required_sets: vec![],
            slot_enabled: [true; 9],
            tie_breakers: vec![],
            tie_tolerance: 0.0,
            top_n: 10,
            ehp: curve(),
            ehp_def_scale: 1.0,
            ehp_taken_mult: 1.0,
            damage: Some(DamageObjective {
                weight: 1.0,
                potential: 1.0,
                c0: 0.0,
                coeff: {
                    let mut c = [0.0; STATS];
                    c[ATK] = 6.5;
                    c
                },
                cross: None,
                dilution: None,
                dealt_axes: vec![],
                crit_mode: optimizer::CritMode::Crit,
                crit_cap: 1.0,
                crit_chance_delta: 0.0,
                crit_damage_delta: 0.0,
                enemy_def: sc.enemy_def,
                ignore_def_own: 0.0,
                max_hp_hit_cap: None,
                max_hp_final_cap: None,
                gates: vec![],
                rider: None,
                set_grants: grants,
            }),
        };
        for &(axis, min) in &sc.floors {
            st.rules[axis].min = Some(min);
            if axis == CR {
                st.rules[axis].cap = Some(1.0);
            }
        }

        let started = Instant::now();
        let mut best_seen = f64::MIN;
        let mut best_at = Duration::ZERO;
        // EXHAUSTIVE-phase coverage only. The seed and wave stages report
        // stage-local fractions (budget share / wave rings), and a wave's
        // frontier position saturates toward 1.0 as its restricted walk
        // drains — max'ing those in reads "covered ~100%" off a run whose
        // proof pass barely started. Same instrument-error class as the
        // `optimize_sub` shortlist-coverage bug: only the
        // exhaustive walk's own frontier measures PROOF.
        let mut covered = 0.0f64;
        let mut exhaustive_at: Option<Duration> = None;
        // FINDING curve: the incumbent at each checkpoint. Coverage says how
        // much was PROVED; this says how good an answer a user who cancels
        // at that moment actually walks away with — which is what a run too
        // long to finish is really judged on.
        let marks = [1u64, 5, 15, 30, 60, 120];
        let mut curve: Vec<(u64, f64)> = Vec::new();
        let out = optimize(&pieces, &[], &defs, &ctx(), &st, |p| {
            if p.phase == SearchPhase::Exhaustive {
                exhaustive_at.get_or_insert_with(|| started.elapsed());
                covered = covered.max(p.covered);
            }
            if p.best > best_seen {
                best_seen = p.best;
                best_at = started.elapsed();
            }
            let secs = started.elapsed().as_secs();
            while curve.len() < marks.len() && secs >= marks[curve.len()] {
                curve.push((marks[curve.len()], best_seen));
            }
            started.elapsed() < cap
        });
        while curve.len() < marks.len() {
            curve.push((marks[curve.len()], best_seen));
        }
        let total = started.elapsed();
        let kept: usize = out.reduction.iter().map(|r| r.kept).sum();
        let cands: usize = out.reduction.iter().map(|r| r.candidates).sum();
        // A COMPLETE run proved everything by definition (the last progress
        // tick undershoots); a capped run's proof is what the exhaustive
        // walk actually covered — 0% + "capped" honestly reads "the proof
        // pass never started".
        let proof = if out.complete { 1.0 } else { covered };
        println!(
            "{:<40} {:>5} pieces · {:>7.2}s · covered {:>7.3}% (exh @{}) · best {:>12.1} @{:>6.2}s · {}",
            sc.name,
            pieces.len(),
            total.as_secs_f64(),
            proof * 100.0,
            exhaustive_at.map_or("never".into(), |d| format!("{:.2}s", d.as_secs_f64())),
            out.builds.first().map(|b| b.score).unwrap_or(0.0),
            best_at.as_secs_f64(),
            if out.complete { "COMPLETE" } else { "capped" },
        );
        // ABSOLUTE incumbent at each mark. Deliberately not a share of this
        // run's own best: two binaries that each reach "100% of their own
        // best" can still differ by a wide margin in the build they hand
        // over, which is precisely the comparison being made here.
        let curve_str: Vec<String> = curve
            .iter()
            .map(|&(t, v)| if v > f64::MIN { format!("{t}s {:.0}", v) } else { format!("{t}s -") })
            .collect();
        println!("      finding: {}", curve_str.join(" · "));
        if std::env::args().any(|a| a == "stats=on") {
            let s = &out.stats;
            println!(
                "      dominance {cands}→{kept} · warm {:.2}s (best {:.0}) · checked {} · leaves {}",
                s.warm_secs,
                s.warm_best,
                out.checked,
                out.evaluated,
            );
            println!(
                "      {:>5} {:>9} {:>9} {:>9} {:>13} {:>13}",
                "depth", "nodes", "profKO", "profpts", "sfxbrk(skip)", "scorebrk(skip)"
            );
            for d in 0..10 {
                if s.nodes[d] == 0 {
                    continue;
                }
                let ko: u64 = s.kill_profile.iter().map(|p| p[d]).sum();
                let pts: u64 = s.profile_points.iter().map(|p| p[d]).sum();
                println!(
                    "      {:>5} {:>9} {:>9} {:>9} {:>13} {:>13}",
                    d,
                    s.nodes[d],
                    ko,
                    pts,
                    format!("{}({})", s.sfx_break[d], s.sfx_break_skipped[d]),
                    format!("{}({})", s.score_break[d], s.score_break_skipped[d]),
                );
            }
        }
    }
}
