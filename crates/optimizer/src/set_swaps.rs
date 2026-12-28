//! Swaps that complete a set.
//!
//! Swapping one or two pieces cannot leave a build whose better neighbour
//! wears another set: until the set is complete every step looks worse, and
//! its pieces then need other slots to win back what the floors ask for. So
//! this takes a listed build, puts in what a set still misses at once, holds
//! those slots to that set and lets the rest settle around it.
//!
//! What to try first follows from the build itself: every set step goes in once
//! in every choice of slots, with all it adds and all it breaks, and the one
//! that comes closest to the build as it was is settled first.

use super::layers::team;
use super::pairs::{best_pair, Aim};
use super::{Search, SLOTS};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

/// One try: the build it starts from and the slots that take the set.
struct Try {
    /// What the build is short of itself right after the set went in, before
    /// anything settled: the least goes first.
    short: f64,
    /// Pool indices, sorted.
    build: Vec<usize>,
    set: usize,
    /// One bit per slot.
    slots: u32,
}

/// The tries still open for the listed builds.
#[derive(Default)]
pub(super) struct SetSwaps {
    tries: Vec<Try>,
    /// The builds whose tries were made.
    seen: Vec<Vec<usize>>,
}

impl SetSwaps {
    /// Takes the list as it is now; false when nothing is left to try.
    pub(super) fn ready(&mut self, search: &mut Search<'_>) -> bool {
        let listed: Vec<Vec<usize>> = search.inc.snapshot().into_iter().map(|r| r.picks).collect();
        if listed.iter().all(|b| self.seen.contains(b)) {
            return !self.tries.is_empty();
        }
        self.tries.retain(|t| listed.contains(&t.build));
        for build in &listed {
            if !self.seen.contains(build) {
                self.seen.push(build.clone());
                self.tries.extend(tries(search, build));
            }
        }
        // The next one is taken from the end.
        self.tries.sort_by(|a, b| b.short.total_cmp(&a.short));
        !self.tries.is_empty()
    }

    /// Works a few tries off. Returns whether the best score rose.
    pub(super) fn turn(
        &mut self,
        search: &mut Search<'_>,
        threads: usize,
        ask: &mut dyn FnMut() -> bool,
    ) -> bool {
        let some = self.tries.split_off(self.tries.len().saturating_sub(4 * threads.max(1)));
        let next = AtomicUsize::new(0);
        let proto: &Search<'_> = search;
        let raised = team(threads, proto.cancelled, ask, |watch| {
            let mut w = proto.fork();
            w.counts.clone_from(&proto.seed_counts);
            while watch.go_on() {
                let i = next.fetch_add(1, Relaxed);
                let Some(one) = some.len().checked_sub(i + 1).map(|i| &some[i]) else { break };
                settle(&mut w, one);
            }
            w.raised
        });
        raised.iter().any(|&r| r > 0)
    }
}

fn score(w: &Search<'_>, idx: &[usize]) -> f64 {
    let (totals, counts) = w.sheet_of(idx);
    w.score_of(&counts, &totals)
}

/// Every set step a build does not have yet, in every choice of slots.
fn tries(search: &mut Search<'_>, build: &[usize]) -> Vec<Try> {
    let Some(idx) = search.places_of(build) else { return Vec::new() };
    search.counts.clone_from(&search.seed_counts);
    let w: &Search<'_> = search;
    let (_, counts) = w.sheet_of(&idx);
    let aim = Aim { goal: score(w, &idx), strict: 1.0 };
    let mut out = Vec::new();
    for set in 1..counts.len() {
        // The slots that could take the set, each with the piece that costs
        // least there.
        let mut open: Vec<(usize, usize)> = Vec::new();
        let mut one = idx.clone();
        for (d, (_, cands)) in w.slots.iter().enumerate() {
            if cands[idx[d]].set_idx == set {
                continue;
            }
            let of_set = (0..cands.len()).filter(|&i| cands[i].set_idx == set);
            let cost = of_set.map(|i| {
                one[d] = i;
                (aim.of(w, &one), i)
            });
            let least = cost.min_by(|a, b| a.0.total_cmp(&b.0));
            one[d] = idx[d];
            open.extend(least.map(|(_, i)| (d, i)));
        }
        let worn = counts[set] as usize;
        let adds = |n: usize| {
            w.set_deltas[set][n].iter().any(|&v| v > 0.0)
                || w.ig_by_count[set][n] > w.ig_by_count[set][n - 1]
                || w.amp_by_count[set][n] > w.amp_by_count[set][n - 1]
        };
        for taken in 1u32..1 << open.len() {
            let n = worn + taken.count_ones() as usize;
            if n > SLOTS || !adds(n) {
                continue;
            }
            let (mut with, mut slots) = (idx.clone(), 0);
            for (_, &(d, i)) in open.iter().enumerate().filter(|(b, _)| taken & (1 << b) != 0) {
                with[d] = i;
                slots |= 1 << d;
            }
            out.push(Try { short: aim.of(w, &with), build: build.to_vec(), set, slots });
        }
    }
    out
}

/// Puts the set in and lets every slot settle, the taken ones within the set;
/// the result then goes through the usual swaps, which offer it.
fn settle(w: &mut Search<'_>, one: &Try) {
    let Some(mut idx) = w.places_of(&one.build) else { return };
    let goal = score(w, &idx);
    let taken = |d: usize| one.slots & (1 << d) != 0;
    let of_set = |d: usize| -> Vec<usize> {
        let cands = w.slots[d].1.iter().enumerate();
        cands.filter(|(_, c)| c.set_idx == one.set).map(|(i, _)| i).collect()
    };
    let n = idx.len();
    let all: Vec<Vec<usize>> = (0..n)
        .map(|d| if taken(d) { of_set(d) } else { (0..w.slots[d].1.len()).collect() })
        .collect();
    for d in (0..n).filter(|&d| taken(d)) {
        idx[d] = all[d][0];
    }
    // Asking for an allowed build first ends at the next one, however weak; so
    // what is lacking weighs little at first, and twice as much each time the
    // slots have settled on a build that is not allowed.
    let mut aim = Aim { goal, strict: 1.0 };
    loop {
        let mut best = aim.of(w, &idx);
        loop {
            let before = best;
            for d in 0..n {
                let mut keep = idx[d];
                for &i in &all[d] {
                    idx[d] = i;
                    let short = aim.of(w, &idx);
                    if short < best {
                        (best, keep) = (short, i);
                    }
                }
                idx[d] = keep;
            }
            if best < before {
                continue;
            }
            let Some(better) = best_pair(w, &idx, aim, |d| taken(d).then_some(one.set)) else {
                break;
            };
            idx = better;
            best = aim.of(w, &idx);
        }
        let (totals, counts) = w.sheet_of(&idx);
        if w.legality_deficit(&totals, &counts) <= 0.0 || aim.strict > 1e6 {
            break;
        }
        aim.strict *= 2.0;
    }
    w.polish(idx);
}
