//! Case/gear-file I/O shared by the `store_run` (capture) and `bench_case`
//! (replay/assert) examples — kept out of the optimizer lib, which stays
//! pure math with no filesystem.

// Each example includes this file and uses its half of the API.
#![allow(dead_code)]

use optimizer::{Build, Case, GearFile, Piece, Potentials, STATS};
use std::path::{Path, PathBuf};

/// Score / stat / potential tolerance of a replay against its recording.
pub const EPS: f64 = 1e-6;
const LABELS: [&str; STATS] = optimizer::AXIS_DEBUG_LABELS;

/// How a case names one pool entry: the piece id, plus the ascend-variant tag
/// when it is a theorycraft variant rather than the real piece, plus `#k`
/// when it is the k-th VERSION of that entry in the gear file (see
/// [`merge_gear`]; version 0 is written bare, so every older ref still reads
/// as the piece it always named).
pub fn piece_ref(p: &Piece, version: usize) -> String {
    let base = match &p.ascend_variant {
        Some(tag) => format!("{}@{tag}", p.id),
        None => p.id.to_string(),
    };
    if version == 0 {
        base
    } else {
        format!("{base}#{version}")
    }
}

/// The gear file a case references, resolved relative to the case's folder.
pub fn gear_path(case_path: &Path, case: &Case) -> PathBuf {
    case_path.parent().unwrap_or_else(|| Path::new(".")).join(&case.gear)
}

/// Loads a case and materializes its pool/fixed piece lists from the shared
/// gear file. Panics with a pointed message when a referenced piece is
/// missing — that means the case belongs to a different gear epoch.
pub fn load(case_path: &Path) -> (Case, Vec<Piece>, Vec<Piece>) {
    let case: Case = serde_json::from_str(
        &std::fs::read_to_string(case_path)
            .unwrap_or_else(|e| panic!("{}: {e}", case_path.display())),
    )
    .unwrap_or_else(|e| panic!("{}: {e}", case_path.display()));
    let gp = gear_path(case_path, &case);
    let gear: GearFile = serde_json::from_str(
        &std::fs::read_to_string(&gp).unwrap_or_else(|e| panic!("{}: {e}", gp.display())),
    )
    .unwrap_or_else(|e| panic!("{}: {e}", gp.display()));
    // A piece id can appear SEVERAL times: theorycraft emits ascend-stat
    // variants of the same piece under its own id (`ascend_variant`), and the
    // pool holds them beside the real one. A case therefore names an id AND the variant
    // tag: `"17"` is the real piece, `"17@4:flat"` its variant. Ids
    // written before variants existed carry no tag and read as the real
    // piece, so older cases keep loading. A trailing `#k` picks the k-th
    // version of the entry (file order — see `merge_gear`).
    let mut by_key: std::collections::HashMap<(i64, Option<&str>), Vec<&Piece>> =
        std::collections::HashMap::new();
    for p in &gear.pieces {
        by_key.entry((p.id, p.ascend_variant.as_deref())).or_default().push(p);
    }
    let materialize = |refs: &[String]| -> Vec<Piece> {
        refs.iter()
            .map(|full| {
                let (r, version) = match full.split_once('#') {
                    Some((r, k)) => (
                        r,
                        k.parse::<usize>().unwrap_or_else(|e| {
                            panic!("{}: bad piece ref {full:?}: {e}", case_path.display())
                        }),
                    ),
                    None => (full.as_str(), 0),
                };
                let (id_s, tag) = match r.split_once('@') {
                    Some((i, t)) => (i, Some(t)),
                    None => (r, None),
                };
                let id: i64 = id_s.parse().unwrap_or_else(|e| {
                    panic!("{}: bad piece ref {r:?}: {e}", case_path.display())
                });
                (*by_key.get(&(id, tag)).and_then(|v| v.get(version)).unwrap_or_else(|| {
                    panic!(
                        "piece {full} of {} is not in {} — the case was captured against a \
                         different gear epoch",
                        case_path.display(),
                        gp.display()
                    )
                }))
                .clone()
            })
            .collect()
    };
    let pool = materialize(&case.pool);
    let fixed = materialize(&case.fixed);
    (case, pool, fixed)
}

pub fn save_case(case_path: &Path, case: &Case) {
    std::fs::write(case_path, serde_json::to_string_pretty(case).expect("case serializes"))
        .unwrap_or_else(|e| panic!("{}: {e}", case_path.display()));
}

/// Merges pieces into the shared gear file (creating it when absent) and
/// returns, per input piece, the VERSION it is stored under — what
/// [`piece_ref`] writes after `#`.
///
/// One piece id can legitimately carry different lines in two captures:
/// glyph floors rewrite substats per champion, and pool theorycraft (level
/// 16, max ascension) re-values the primary and ascension lines per run. A
/// piece that matches no stored version of its (id, ascend variant) entry is
/// appended as the next version instead of refused, so every capture of one
/// account epoch shares ONE file and stores only the pieces it adds (13 team
/// captures: 57k pieces as separate files, 12k distinct). Stored versions
/// never change or move, which is what keeps an older case's refs pointing
/// at exactly the pieces it was recorded against.
pub fn merge_gear(gp: &Path, pieces: &[&Piece], meta: serde_json::Value) -> (usize, Vec<usize>) {
    let mut gear: GearFile = match std::fs::read_to_string(gp) {
        Ok(s) => serde_json::from_str(&s).unwrap_or_else(|e| panic!("{}: {e}", gp.display())),
        Err(_) => GearFile { meta, pieces: Vec::new() },
    };
    // Keyed by id AND ascend variant: theorycraft emits variants of a piece
    // under its own id, so keying on the id alone read the base piece and its
    // `4:flat` variant as the same entry.
    let key = |p: &Piece| (p.id, p.ascend_variant.clone());
    let mut versions: std::collections::HashMap<(i64, Option<String>), Vec<serde_json::Value>> =
        std::collections::HashMap::new();
    for p in &gear.pieces {
        versions
            .entry(key(p))
            .or_default()
            .push(serde_json::to_value(p).expect("piece serializes"));
    }
    let mut added = 0usize;
    let mut picked = Vec::with_capacity(pieces.len());
    for p in pieces {
        let want = serde_json::to_value(p).expect("piece serializes");
        let have = versions.entry(key(p)).or_default();
        match have.iter().position(|v| *v == want) {
            Some(k) => picked.push(k),
            None => {
                picked.push(have.len());
                have.push(want);
                gear.pieces.push((*p).clone());
                added += 1;
            }
        }
    }
    if added > 0 || !gp.exists() {
        // By id AND variant, STABLE: an entry's versions keep their file
        // order, which is what `#k` indexes.
        gear.pieces
            .sort_by(|a, b| a.id.cmp(&b.id).then_with(|| a.ascend_variant.cmp(&b.ascend_variant)));
        std::fs::write(gp, serde_json::to_string_pretty(&gear).expect("gear serializes"))
            .unwrap_or_else(|e| panic!("{}: {e}", gp.display()));
    }
    (added, picked)
}

/// PASS / tie-variant / FAIL of one replay against the recorded expectation.
pub fn verify(
    case: &Case,
    builds: &[Build],
    potentials: &Potentials,
) -> Result<&'static str, String> {
    if let Some(want) = &case.expected_potentials {
        for s in 0..STATS {
            if (want[s] - potentials.stats[s]).abs() > EPS {
                return Err(format!(
                    "potentials: {} {:.4} != expected {:.4} (ghost-run regression)",
                    LABELS[s], potentials.stats[s], want[s]
                ));
            }
        }
    }
    if let Some(want) = case.expected_ehp_potential {
        if (want - potentials.ehp).abs() > EPS {
            return Err(format!(
                "potentials: eHP {:.4} != expected {want:.4} (ghost-run regression)",
                potentials.ehp
            ));
        }
    }
    if let Some(want) = case.expected_damage_potential {
        if (want - potentials.damage).abs() > EPS {
            return Err(format!(
                "potentials: damage {:.4} != expected {want:.4} (ghost-run regression)",
                potentials.damage
            ));
        }
    }
    if builds.len() != case.expected.len() {
        return Err(format!("expected {} builds, got {}", case.expected.len(), builds.len()));
    }
    let mut tie_variant = false;
    for (rank, (want, got)) in case.expected.iter().zip(builds).enumerate() {
        if (want.score - got.score).abs() > EPS {
            return Err(format!(
                "rank {}: score {:.6} != expected {:.6}",
                rank + 1,
                got.score,
                want.score
            ));
        }
        for s in 0..STATS {
            if (want.totals[s] - got.totals[s]).abs() > EPS {
                return Err(format!(
                    "rank {}: {} {:.2} != expected {:.2}",
                    rank + 1,
                    LABELS[s],
                    got.totals[s],
                    want.totals[s]
                ));
            }
        }
        if want.piece_ids != got.piece_ids {
            // Same score and same sheet — an exact tie can legally reorder
            // or swap stat-identical pieces; anything beyond that already
            // failed the score/totals checks above.
            tie_variant = true;
        }
    }
    Ok(if tie_variant { "PASS (tie-variant)" } else { "PASS" })
}
