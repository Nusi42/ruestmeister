//! Sanity-checks the piece inspector's data source against a frozen fixture:
//!
//!   cargo run -p optimizer --release --example verdicts_check -- <case.json>
//!
//! Verifies the invariants the dialog relies on — every pool piece gets
//! exactly one verdict, the worth-searching count equals the dominance
//! reduction's `kept` total, and every named dominator is itself a
//! worth-searching piece of the SAME slot (an absorption chain resolved to
//! a piece the search dropped would send the user hunting a ghost).

use optimizer::STATS;
use std::collections::{HashMap, HashSet};

#[path = "shared/case_io.rs"]
mod case_io;

fn main() {
    let path = std::env::args().nth(1).expect("usage: verdicts_check <case.json>");
    let (case, pool, fixed) = case_io::load(std::path::Path::new(&path));

    let verdicts =
        optimizer::dominance_verdicts(&pool, &fixed, &case.sets, &case.ctx, &case.settings);
    let reduction =
        optimizer::reduction_stats(&pool, &fixed, &case.sets, &case.ctx, &case.settings);

    let slot_of: HashMap<i64, u8> = pool.iter().map(|p| (p.id, p.slot)).collect();
    let kept: HashSet<i64> =
        verdicts.iter().filter(|v| v.beaten_by.is_none()).map(|v| v.id).collect();
    let ids: HashSet<i64> = verdicts.iter().map(|v| v.id).collect();

    let searched_slots: HashSet<u8> = reduction.iter().map(|r| r.slot).collect();
    let pool_in_slots = pool.iter().filter(|p| searched_slots.contains(&p.slot)).count();
    assert_eq!(
        verdicts.len(),
        ids.len(),
        "a piece got two verdicts — the dialog would render it twice"
    );
    assert_eq!(
        verdicts.len(),
        pool_in_slots,
        "every pool piece of a searched slot needs exactly one verdict"
    );

    let kept_total: usize = reduction.iter().map(|r| r.kept).sum();
    assert_eq!(
        kept.len(),
        kept_total,
        "worth-searching count must equal the dominance reduction's kept total"
    );

    for v in &verdicts {
        let Some(by) = v.beaten_by else {
            assert!(v.axes.is_none(), "worth-searching piece {} carries why-axes", v.id);
            continue;
        };
        assert!(kept.contains(&by), "dominator {by} is itself beaten — chain not resolved");
        assert_eq!(
            slot_of.get(&by),
            slot_of.get(&v.id),
            "dominator {by} sits in another slot than {}",
            v.id
        );
        // The WHY must back the verdict: axes present, and the resolved
        // dominator at least as good on every one (chain float dust gets a
        // per-hop epsilon's worth of slack).
        let axes = v.axes.as_ref().expect("beaten piece without why-axes");
        assert!(!axes.is_empty(), "beaten piece {} has an empty axis list", v.id);
        for a in axes {
            assert!(
                a.dominator >= a.own - 1e-6,
                "piece {}: dominator {by} is WORSE on axis {} ({} < {})",
                v.id,
                a.stat,
                a.dominator,
                a.own
            );
        }
    }

    let weighted: Vec<String> = (0..STATS)
        .filter(|&s| case.settings.rules[s].weight > 0.0)
        .map(|s| format!("axis{s}"))
        .collect();
    println!(
        "{}: {} pool pieces · {} worth searching · {} beaten · weights [{}]{}",
        path,
        pool.len(),
        kept.len(),
        verdicts.len() - kept.len(),
        weighted.join(" "),
        if case.settings.damage.is_some() { " + damage" } else { "" },
    );
    println!("verdicts_check OK");
}
