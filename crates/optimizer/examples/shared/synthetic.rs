//! The deterministic synthetic pool `search_bench` and `threads_bench` time:
//! a fixed LCG seed, no account data, so their numbers compare across runs,
//! across machines of the same class and with each other.

use optimizer::{Piece, SetDef, StatLine, STATS};

pub fn pool(seed: u64, per_slot: usize, slots: u8) -> Vec<Piece> {
    let mut state = seed;
    let mut next = move || {
        state = state.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        (state >> 33) as f64 / (1u64 << 31) as f64
    };
    let mut out = Vec::new();
    let mut id = 1;
    for slot in 1..=slots {
        for _ in 0..per_slot {
            let mut lines = vec![StatLine {
                stat: (id as usize) % STATS,
                flat: true,
                value: 50.0 + 100.0 * next(),
            }];
            for _ in 0..3 {
                let stat = (next() * STATS as f64) as usize % STATS;
                let flat = next() > 0.5;
                lines.push(StatLine {
                    stat,
                    flat,
                    value: if flat { 20.0 + 40.0 * next() } else { 0.05 + 0.1 * next() },
                });
            }
            out.push(Piece {
                id,
                slot,
                set: 1 + (id % 6),
                lines,
                ascend_variant: None,
                shape: None,
            });
            id += 1;
        }
    }
    out
}

pub fn sets() -> Vec<SetDef> {
    (1..=6)
        .map(|set| SetDef {
            set,
            pieces: if set % 3 == 0 { 4 } else { 2 },
            bonuses: vec![StatLine { stat: (set as usize) % STATS, flat: false, value: 0.12 }],
            tiers: vec![],
        })
        .collect()
}
