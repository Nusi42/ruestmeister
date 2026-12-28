//! Several ways of searching, taking turns.
//!
//! Which way finds a champion's best build first cannot be known up front, and
//! no setting of one way suits every goal, vault and computer. So no way has a
//! budget: the one that has worked the least so far is always next
//! (dovetailing), and what the run itself shows decides the rest. A way that
//! only finds builds counts each turn once more for every turn in a row
//! without a better one: it comes up less and less often, but never stops.
//!
//! The ways, beside the plain walk that has cores of its own
//! ([`super::optimize_with`]):
//!
//! - **Rounds** open the most promising half-finished builds of every slot,
//!   the others wait. Nothing is opened twice and nothing is dropped, so empty
//!   piles prove the list. A round opens twice as many as the last one while
//!   nothing better turns up, and few again after a find: small rounds follow
//!   the best builds closely, wide ones compare more and prove faster.
//! - **Finishing** fills up the builds the last round opened at once and
//!   improves them by swaps.
//! - **Set swaps** put a whole set into a listed build and let the other slots
//!   settle around it ([`super::set_swaps`]).
//! - **Small searches** each look at a shortlist of every slot, one of them
//!   freely, the others with one damage set required.

use super::layers::{keep_unbeaten, open, team, From, Known, Path, Thin};
use super::set_swaps::SetSwaps;
use super::{
    optimize_impl, score_at_opt, top_and_per_floor, Build, Incumbent, Piece, PieceShape, Progress,
    Purpose, Search, SetDef, Settings, SLOTS, STATS,
};
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use std::time::{Duration, Instant};

/// Rounds take their builds evenly from this many steps of what they still owe
/// to the hardest floor: the highest scores alone all owe too much.
const BANDS: usize = 24;

/// The smallest round: the best of every band by each of the two bounds.
const UNIT: usize = 2 * BANDS;

/// How many half-finished builds may wait, about 400 MB. Past it only the
/// fullest ones are opened, which adds none: it costs order, never a result.
/// Tests have to run into it.
const WAITING_MAX: usize = if cfg!(test) { 300 } else { 4_000_000 };

/// How many of the strongest a round compares each new build with. One beaten
/// only by a weaker one stays: it costs time, never a result.
const RIVALS: usize = 500;

/// How many of the strongest of each group later rounds still compare with.
const MEMORY: usize = 200;

/// The small searches: a shortlist of every slot and one set of rules each.
/// Bounds cut a narrow pool orders of magnitude harder, so near-best builds come
/// soon, but a build with one piece outside it stays invisible to them.
pub(super) struct Small<'a> {
    pool: Vec<Piece>,
    sets: &'a [SetDef],
    rules: Vec<Settings>,
    /// Where each piece of the pool is a candidate, by its full identity: one
    /// id can stand for several what-if variants.
    at: HashMap<PieceKey, (usize, usize)>,
}

type PieceKey = (i64, Option<String>, Option<PieceShape>);

impl<'a> Small<'a> {
    /// Only for damage goals with a floor, on a pool the shortlist narrows.
    pub(super) fn of(search: &Search<'_>, sets: &'a [SetDef]) -> Self {
        const TOP: usize = 24;
        const PER_FLOOR: usize = 8;
        const PER_GRANT_SET: usize = 3;
        let (st, pool) = (search.st, search.pool);
        let mut small = Self { pool: Vec::new(), sets, rules: Vec::new(), at: HashMap::new() };
        let floors: Vec<usize> = (0..STATS).filter(|&s| st.rules[s].min.is_some()).collect();
        let Some(damage) = st.damage.as_ref().filter(|d| d.weight > 0.0 && !floors.is_empty())
        else {
            return small;
        };
        let grant_sets = damage.damage_grant_sets();
        let mut listed: Vec<usize> = Vec::new();
        for (_, cands) in search.slots {
            let mut keep = top_and_per_floor(cands, TOP, PER_FLOOR, &floors);
            for &set in &grant_sets {
                // A slot's order is best first.
                let best = cands.iter().enumerate().filter(|(_, c)| c.set == set);
                for (i, _) in best.take(PER_GRANT_SET) {
                    if !keep.contains(&i) {
                        keep.push(i);
                    }
                }
            }
            listed.extend(keep.iter().map(|&i| cands[i].pool_idx));
        }
        if listed.len() * 2 >= pool.len() {
            return small;
        }
        small.pool = listed.iter().map(|&i| pool[i].clone()).collect();
        for (d, (_, cands)) in search.slots.iter().enumerate() {
            for (i, c) in cands.iter().enumerate() {
                let p = &pool[c.pool_idx];
                small.at.insert((p.id, p.ascend_variant.clone(), p.shape), (d, i));
            }
        }
        small.rules.push(st.clone());
        // One more per damage set, at the count that multiplies damage most
        // among those the slots can still wear beside the required sets.
        let claimed: u32 = st.required_sets.iter().map(|&(_, n)| n).sum();
        let free = (search.slots.len() as u32).saturating_sub(claimed).max(1);
        for g in &damage.set_grants {
            let stock = |c: &&(u8, Vec<super::Cand>)| c.1.iter().any(|c| c.set == g.set);
            let avail =
                (search.slots.iter().filter(stock).count() as u32).min(SLOTS as u32).min(free);
            let worth = |n: u32| {
                damage.through(damage.ignore_def_own + g.ig[n as usize], &st.ehp)
                    * (1.0 + g.dmg_mul[n as usize].max(0.0))
            };
            let need =
                (1..=avail).fold(0, |a, n| if a == 0 || worth(n) > worth(a) { n } else { a });
            if need > 0 && worth(need) > 0.0 {
                let mut rules = st.clone();
                rules.required_sets.push((g.set, need));
                small.rules.push(rules);
            }
        }
        small
    }

    /// Puts a small search's builds on the run's list: each is a legal build of
    /// the run, a required set only narrows.
    fn offer(&self, search: &mut Search<'_>, builds: &[Build]) {
        for b in builds {
            let mut idx = vec![usize::MAX; search.slots.len()];
            for (k, &id) in b.piece_ids.iter().enumerate() {
                let variant = b.ascends.get(k).cloned().flatten();
                let key = (id, variant, b.shapes.get(k).copied().flatten());
                // A kept piece fills no open slot.
                if let Some(&(d, i)) = self.at.get(&key) {
                    idx[d] = i;
                }
            }
            if !idx.contains(&usize::MAX) {
                search.offer_idx(&idx);
            }
        }
    }
}

/// A half-finished build that waits for its round.
#[derive(Clone, Copy)]
struct Waiting {
    path: Path,
    /// The step of what it owes the hardest floor.
    band: u8,
    waits: bool,
    /// The highest score still in its reach, by every bound there is.
    bound: f32,
    /// The same, each stat taken by itself. Rougher, but it ranks differently,
    /// and each of the two misses builds the other sees.
    rough: f32,
    /// Its share of the whole space: a build's share goes to the ones it opens
    /// into, evenly.
    share: f32,
}

#[derive(Clone, Copy, PartialEq)]
struct Rank(f32);
impl Eq for Rank {}
impl PartialOrd for Rank {
    fn partial_cmp(&self, other: &Self) -> Option<std::cmp::Ordering> {
        Some(self.cmp(other))
    }
}
impl Ord for Rank {
    fn cmp(&self, other: &Self) -> std::cmp::Ordering {
        self.0.total_cmp(&other.0)
    }
}

type Heap = BinaryHeap<(Rank, Reverse<u32>)>;

/// The builds that wait with the same number of filled slots.
#[derive(Default)]
struct Pile {
    held: Vec<Waiting>,
    /// Per band the order by `bound` and the one by `rough`.
    bands: Vec<[Heap; 2]>,
    waits: usize,
    share: f64,
}

impl Pile {
    fn add(&mut self, one: Waiting) {
        self.bands.resize_with(BANDS, Default::default);
        let i = self.held.len() as u32;
        let band = &mut self.bands[usize::from(one.band)];
        band[0].push((Rank(one.bound), Reverse(i)));
        band[1].push((Rank(one.rough), Reverse(i)));
        self.waits += 1;
        self.share += f64::from(one.share);
        // One put back was marked as taken.
        self.held.push(Waiting { waits: true, ..one });
    }

    fn settle(&mut self, i: u32) -> Option<Waiting> {
        let one = &mut self.held[i as usize];
        if !std::mem::replace(&mut one.waits, false) {
            return None;
        }
        self.waits -= 1;
        self.share -= f64::from(one.share);
        Some(*one)
    }

    /// The highest bound of a band.
    fn top(&mut self, band: usize) -> Option<f32> {
        let heap = &mut self.bands.get_mut(band)?[0];
        while heap.peek().is_some_and(|&(_, Reverse(i))| !self.held[i as usize].waits) {
            heap.pop();
        }
        heap.peek().map(|top| top.0 .0)
    }

    /// The highest bound of the pile.
    fn best(&mut self) -> Option<f32> {
        (0..BANDS).filter_map(|b| self.top(b)).max_by(f32::total_cmp)
    }

    /// Settles the bands that can no longer make the list.
    fn cut(&mut self, floor: Option<f64>) {
        let Some(floor) = floor else { return };
        for b in 0..self.bands.len() {
            let Some(top) = self.top(b) else { continue };
            // The bound is kept rounded: a hair of slack never drops one.
            if f64::from(top) + f64::from(top).abs() * 1e-6 < floor {
                self.bands[b][1].clear();
                for (_, Reverse(i)) in std::mem::take(&mut self.bands[b][0]) {
                    self.settle(i);
                }
            }
        }
    }

    /// Takes up to `most` builds: the best of every band by one bound, then
    /// the best by the other, then the second best, and so on.
    fn take(&mut self, most: usize) -> Vec<Waiting> {
        let mut out = Vec::new();
        let mut order = 0;
        while out.len() < most && self.waits > 0 {
            for b in 0..BANDS {
                while let Some((_, Reverse(i))) = self.bands[b][order % 2].pop() {
                    if let Some(one) = self.settle(i) {
                        out.push(one);
                        break;
                    }
                }
                if out.len() == most {
                    break;
                }
            }
            order += 1;
        }
        // Cleaned up once most of it is settled: paid for by what was added.
        if self.held.len() > 2 * self.waits + UNIT {
            let old = std::mem::take(self);
            old.held.into_iter().filter(|w| w.waits).for_each(|w| self.add(w));
        }
        out
    }
}

/// The rounds and what they leave to finish.
struct Rounds {
    piles: Vec<Pile>,
    known: Vec<Known>,
    /// What the last round opened, the most promising last: the filled slots
    /// and the path.
    fresh: Vec<(usize, Path)>,
    covered: f64,
    /// Rounds in a row without a better build.
    calm: u32,
}

impl Rounds {
    fn new(slots: usize) -> Self {
        let mut piles: Vec<Pile> = Vec::new();
        piles.resize_with(slots + 1, Pile::default);
        piles[0].add(Waiting {
            path: [0; SLOTS],
            band: 0,
            waits: true,
            bound: f32::INFINITY,
            rough: f32::INFINITY,
            share: 1.0,
        });
        Self {
            piles,
            known: vec![Known::new(); slots + 1],
            fresh: Vec::new(),
            covered: 0.0,
            calm: 0,
        }
    }

    fn waits(&self) -> usize {
        self.piles.iter().map(|p| p.waits).sum()
    }

    /// One round; what it could not do because of a cancel is lost.
    fn round(
        &mut self,
        search: &mut Search<'_>,
        from: From<'_>,
        on_progress: &mut dyn FnMut(Progress<'_>) -> bool,
    ) {
        let n = search.slots.len();
        search.stats.rounds += 1;
        let most = UNIT << self.calm.min(24);
        let had = search.raised;
        let thin = Thin { places: search.st.top_n.max(1), rivals: RIVALS, memory: MEMORY };
        let first = if self.waits() > WAITING_MAX {
            (0..n).rev().find(|&d| self.piles[d].waits > 0).unwrap_or(0)
        } else {
            0
        };
        let mut fresh: Vec<(usize, usize, Path)> = Vec::new();
        for depth in first..n {
            self.piles[depth].cut(search.inc.floor());
            let batch = self.piles[depth].take(most);
            if batch.is_empty() {
                continue;
            }
            if depth > 0 {
                fresh.extend(batch.iter().enumerate().map(|(k, w)| (k, depth, w.path)));
            }
            let paths: Vec<Path> = batch.iter().map(|w| w.path).collect();
            let covered = self.covered;
            // What finds no room goes back on its pile.
            let room = (2 * WAITING_MAX).saturating_sub(self.waits()).max(1);
            let made = open(search, from, depth, &paths, room, covered, on_progress);
            if search.is_cancelled() {
                return;
            }
            batch[made.opened..].iter().for_each(|&w| self.piles[depth].add(w));
            if made.paths.is_empty() {
                continue;
            }
            let seen: &Search<'_> = search;
            let mut ask = || seen.report(covered, on_progress);
            let known = &mut self.known[depth + 1];
            let kept = keep_unbeaten(search, depth + 1, &made.paths, thin, known, from, &mut ask);
            let mut children = vec![0u32; batch.len()];
            for &p in &made.parents {
                children[p as usize] += 1;
            }
            let kept: Vec<(Path, f32)> = kept
                .into_iter()
                .map(|i| {
                    let parent = made.parents[i as usize] as usize;
                    (made.paths[i as usize], batch[parent].share / children[parent] as f32)
                })
                .collect();
            let rated = rate(search, depth + 1, &kept, from, &mut ask);
            if search.is_cancelled() {
                return;
            }
            rated.into_iter().for_each(|w| self.piles[depth + 1].add(w));
        }
        self.calm = if search.raised > had { 0 } else { self.calm + 1 };
        fresh.sort_by_key(|f| Reverse(f.0));
        self.fresh = fresh.into_iter().map(|(_, filled, path)| (filled, path)).collect();
        let open: f64 = self.piles.iter().map(|p| p.share).sum();
        self.covered = self.covered.max((1.0 - open).clamp(0.0, 1.0));
        if search.rounds_prove() {
            // Every build is waiting inside one of these, listed, or cut
            // because it cannot make the list.
            let top = self.piles.iter_mut().filter_map(Pile::best).max_by(f32::total_cmp);
            let top = top.map_or(f64::MIN, |t| f64::from(t) + f64::from(t).abs() * 1e-6);
            search.inc.limit_to(top.max(search.inc.best()));
        }
    }
}

/// Notes for each new build what [`Pile`] goes by.
fn rate(
    search: &Search<'_>,
    filled: usize,
    made: &[(Path, f32)],
    from: From<'_>,
    ask: &mut dyn FnMut() -> bool,
) -> Vec<Waiting> {
    let st = search.st;
    // What a floor still needs, as a share of what the open slots can add.
    let owed = |min: f64, has: f64, reach: f64| (min - has).max(0.0) / (reach - has).max(1e-9);
    let top = search.best_reach(from.start, from.start_amort, 0);
    let hardest = (0..STATS)
        .filter_map(|s| st.rules[s].min.map(|m| (s, m, owed(m, from.start[s], top[s]))))
        .max_by(|a, b| a.2.total_cmp(&b.2));
    let sets = OpenSets::of(search, filled);
    let floor = hardest.map(|(s, ..)| s).filter(|s| !search.score_axes.contains(s));
    let axes: Vec<usize> = search.score_axes.iter().copied().chain(floor).collect();
    let next = AtomicUsize::new(0);
    const PART: usize = 256;
    let hands = team(from.threads, search.cancelled, ask, |watch| {
        let mut w = search.fork();
        let mut rated = Vec::new();
        while watch.go_on() {
            let first = next.fetch_add(PART, Relaxed);
            if first >= made.len() {
                break;
            }
            for &(path, share) in made.iter().skip(first).take(PART) {
                let (run, amort, _) = w.stand_at(&path[..filled], from.start, from.start_amort);
                let mut reach = w.best_reach(&run, &amort, filled);
                sets.lower(&w, &run, &axes, &mut reach);
                // Only what raises the score gets its best case: a flat shield
                // is worth less the more HP she has.
                let mut best = run;
                for &s in &search.score_axes {
                    best[s] = reach[s];
                }
                let (mut through, mut amp) = (1.0, w.amp_ceiling(filled));
                if let Some(d) = &st.damage {
                    let own = w.ig_own + w.ig_gate_hi;
                    let most = w.room.at(filled, &w.counts, |ig| d.through(own + ig, &st.ehp));
                    let ig = (w.ig_amort_now() + w.ig_suffix[filled]).min(own + most.ig);
                    amp = amp.min(most.amp * w.amp_gate_hi);
                    through = d.through(ig, &st.ehp).min(most.both * w.amp_gate_hi / amp.max(1e-9));
                }
                let rough = score_at_opt(&best, st, through, amp);
                let band = hardest.map_or(0, |(s, m, _)| {
                    let step = owed(m, run[s], reach[s]) * BANDS as f64;
                    (step as usize).min(BANDS - 1) as u8
                });
                let bound = w.joint_bound(filled, run, amort).min(rough) as f32;
                rated.push(Waiting { path, band, waits: true, bound, rough: rough as f32, share });
            }
        }
        rated
    });
    hands.into_iter().flatten().collect()
}

/// Fills up some of the builds the last round opened and improves the best of
/// them, and the listed ones, by swaps.
fn finish(
    search: &mut Search<'_>,
    fresh: &mut Vec<(usize, Path)>,
    from: From<'_>,
    done: &mut HashSet<Vec<usize>>,
    ask: &mut dyn FnMut() -> bool,
) -> bool {
    let some = fresh.split_off(fresh.len().saturating_sub(UNIT));
    let next = AtomicUsize::new(0);
    let proto: &Search<'_> = search;
    let ends = team(from.threads, proto.cancelled, ask, |watch| {
        let mut w = proto.fork();
        w.counts.clone_from(&proto.seed_counts);
        let mut ends: Vec<(f64, Vec<usize>)> = Vec::new();
        while watch.go_on() {
            let Some((filled, path)) = some.get(next.fetch_add(1, Relaxed)) else { break };
            let mut idx: Vec<usize> = path[..*filled].iter().map(|&i| usize::from(i)).collect();
            idx.resize(w.slots.len(), 0);
            if let Some(end) = w.polish(idx) {
                let (totals, counts) = w.sheet_of(&end);
                let picks = end.iter().enumerate().map(|(d, &i)| w.slots[d].1[i].pool_idx);
                ends.push((w.score_of(&counts, &totals), picks.collect()));
            }
        }
        (ends, w.raised)
    });
    let mut raised = ends.iter().any(|e| e.1 > 0);
    let mut ends: Vec<(f64, Vec<usize>)> = ends.into_iter().flat_map(|e| e.0).collect();
    ends.extend(proto.inc.snapshot().into_iter().map(|r| (f64::INFINITY, r.picks)));
    ends.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
    // Two swaps at once cost far more: one build for every worker.
    let mut best: Vec<Vec<usize>> = Vec::new();
    for (_, mut picks) in ends {
        picks.sort_unstable();
        if best.len() < from.threads && done.insert(picks.clone()) {
            best.push(picks);
        }
    }
    let next = AtomicUsize::new(0);
    let swaps = team(from.threads, proto.cancelled, ask, |watch| {
        let mut w = proto.fork();
        while watch.go_on() {
            let Some(picks) = best.get(next.fetch_add(1, Relaxed)) else { break };
            w.improve_incumbent(picks);
        }
        w.raised
    });
    raised |= swaps.iter().any(|&r| r > 0);
    raised
}

/// One small search, which only runs while it is its turn.
struct Hand {
    turn: AtomicBool,
    over: AtomicBool,
    raised: AtomicUsize,
}

/// All ways but the plain walk, until the list is proven or the run is
/// cancelled. Returns whether it is proven and the settled share of the space.
pub(super) fn take_turns(
    search: &mut Search<'_>,
    from: From<'_>,
    small: &Small<'_>,
    on_progress: &mut dyn FnMut(Progress<'_>) -> bool,
) -> (bool, f64) {
    let hands: Vec<Hand> = small
        .rules
        .iter()
        .map(|_| Hand {
            turn: AtomicBool::new(false),
            over: AtomicBool::new(false),
            raised: AtomicUsize::new(0),
        })
        .collect();
    let stop = AtomicBool::new(false);
    std::thread::scope(|scope| {
        let _over = super::StopOnPanic(&stop);
        for (hand, st) in hands.iter().zip(&small.rules) {
            let (mut own, stop) = (search.fork(), &stop);
            let (fixed, ctx) = (search.fixed, search.ctx);
            scope.spawn(move || {
                let mut found = f64::MIN;
                let mut wait = |p: Progress<'_>| {
                    if p.best > found && p.best > 0.0 {
                        found = p.best;
                        small.offer(&mut own, &(p.top)());
                        hand.raised.store(own.raised, Relaxed);
                    }
                    while !hand.turn.load(Relaxed) && !stop.load(Relaxed) {
                        std::thread::sleep(Duration::from_millis(1));
                    }
                    !stop.load(Relaxed)
                };
                if wait(super::keepalive()) {
                    let list = Incumbent::for_run(st);
                    let out = optimize_impl(
                        &small.pool,
                        fixed,
                        small.sets,
                        ctx,
                        st,
                        Purpose::Plain,
                        1,
                        &list,
                        &mut wait,
                    );
                    small.offer(&mut own, &out.builds);
                }
                hand.over.store(true, Relaxed);
            });
        }
        let out = turns(search, from, &hands, on_progress);
        stop.store(true, Relaxed);
        out
    })
}

fn turns(
    search: &mut Search<'_>,
    from: From<'_>,
    hands: &[Hand],
    on_progress: &mut dyn FnMut(Progress<'_>) -> bool,
) -> (bool, f64) {
    let fits = search.rounds_fit();
    let mut rounds = Rounds::new(search.slots.len());
    let mut done: HashSet<Vec<usize>> = HashSet::new();
    let mut worked = vec![Duration::ZERO; hands.len()];
    let mut swaps = SetSwaps::default();
    // What the rounds, the finishing, the small searches and the set swaps have
    // used, and the turns in a row each found nothing better.
    let mut used = [Duration::ZERO; 4];
    let mut calm = [0u32; 4];
    loop {
        if search.is_cancelled() {
            return (false, rounds.covered);
        }
        if fits && rounds.waits() == 0 {
            return (search.rounds_prove(), rounds.covered);
        }
        let mut idle: Vec<usize> =
            (0..hands.len()).filter(|&h| !hands[h].over.load(Relaxed)).collect();
        if !fits && idle.is_empty() {
            return (false, 0.0);
        }
        // One with nothing to do does not save its time up.
        if rounds.fresh.is_empty() {
            used[1] = used[1].max(used[0]);
        }
        if idle.is_empty() {
            used[2] = used[2].max(used[0]);
        }
        if fits && !swaps.ready(search) {
            used[3] = used[3].max(used[0]);
        }
        let turn = if fits { (0..4).min_by_key(|&w| used[w]).unwrap_or(0) } else { 2 };
        let started = Instant::now();
        let mut raised = false;
        match turn {
            0 => rounds.round(search, from, on_progress),
            1 if !rounds.fresh.is_empty() => {
                let (seen, covered) = (search.fork(), rounds.covered);
                let mut ask = || seen.report(covered, on_progress);
                raised = finish(search, &mut rounds.fresh, from, &mut done, &mut ask);
            }
            3 => {
                let (seen, covered) = (search.fork(), rounds.covered);
                let mut ask = || seen.report(covered, on_progress);
                raised = swaps.turn(search, from.threads, &mut ask);
            }
            _ if idle.is_empty() => {
                used[turn] = used[0] + Duration::from_nanos(1);
                continue;
            }
            _ => {
                // The least served go first, until the others are behind.
                idle.sort_by_key(|&h| worked[h]);
                idle.truncate(from.threads);
                let had: usize = hands.iter().map(|h| h.raised.load(Relaxed)).sum();
                idle.iter().for_each(|&h| hands[h].turn.store(true, Relaxed));
                let behind = used[0].min(used[1]).min(used[3]);
                while used[2] + started.elapsed() <= behind
                    && !idle.iter().all(|&h| hands[h].over.load(Relaxed))
                    && !search.is_cancelled()
                {
                    // The caller parks there while the run is paused.
                    idle.iter().for_each(|&h| hands[h].turn.store(false, Relaxed));
                    if !search.report(rounds.covered, on_progress) {
                        search.cancel();
                    }
                    idle.iter().for_each(|&h| hands[h].turn.store(true, Relaxed));
                    std::thread::sleep(Duration::from_millis(1));
                }
                idle.iter().for_each(|&h| {
                    hands[h].turn.store(false, Relaxed);
                    worked[h] += started.elapsed();
                });
                raised = hands.iter().map(|h| h.raised.load(Relaxed)).sum::<usize>() > had;
            }
        }
        calm[turn] = if raised || turn == 0 { 0 } else { calm[turn] + 1 };
        used[turn] += started.elapsed() * (1 + calm[turn]);
    }
}

/// What the open slots can add when a set piece counts by how many of its set
/// are worn already: the last missing piece brings the whole bonus, one more
/// brings nothing before the next step, and a step the open slots cannot fill
/// counts for nothing. The tables of the plain walk give every piece of a set
/// the same value, whatever is worn.
struct OpenSets {
    /// Per open slot and set: the best of each stat a piece has of its own.
    slots: Vec<Vec<(usize, [f64; STATS])>>,
    /// Per set how many open slots hold it.
    supply: Vec<usize>,
}

impl OpenSets {
    fn of(search: &Search<'_>, filled: usize) -> Self {
        let mut supply = vec![0; search.set_deltas.len()];
        let slots = search.slots[filled..]
            .iter()
            .map(|(_, cands)| {
                let mut of: Vec<(usize, [f64; STATS])> = Vec::new();
                for c in cands {
                    let at = of.iter().position(|o| o.0 == c.set_idx).unwrap_or_else(|| {
                        supply[c.set_idx] += 1;
                        of.push((c.set_idx, c.eff));
                        of.len() - 1
                    });
                    for s in 0..STATS {
                        of[at].1[s] = of[at].1[s].max(c.eff[s]);
                    }
                }
                of
            })
            .collect();
        Self { slots, supply }
    }

    /// k more pieces of a set add at most k times the best average any number
    /// of them up to the supply reaches from the count worn now.
    fn lower(&self, w: &Search<'_>, run: &[f64; STATS], axes: &[usize], reach: &mut [f64; STATS]) {
        for &s in axes {
            let share = |set: usize| {
                let worn = w.counts[set] as usize;
                let (mut sum, mut best) = (0.0f64, 0.0f64);
                for k in 1..=self.supply[set].min(SLOTS.saturating_sub(worn)) {
                    sum += w.set_deltas[set][worn + k][s];
                    best = best.max(sum / k as f64);
                }
                best
            };
            let shares: Vec<f64> = (0..self.supply.len()).map(share).collect();
            let mut all = run[s];
            for of in &self.slots {
                let mut most = f64::MIN;
                for (set, eff) in of {
                    most = most.max(eff[s] + shares[*set]);
                }
                all += most;
            }
            reach[s] = reach[s].min(all);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_pile_gives_each_build_once_and_settles_the_hopeless() {
        let one = |i: u16, bound: f32, rough: f32, band: u8| {
            let mut path = [0; SLOTS];
            path[0] = i;
            Waiting { path, band, waits: true, bound, rough, share: 0.01 }
        };
        let mut pile = Pile::default();
        for i in 0..100u16 {
            pile.add(one(i, f32::from(i), f32::from(200 - i), (i % 3) as u8));
        }
        assert_eq!(pile.best(), Some(99.0));
        let first: Vec<u16> = pile.take(6).iter().map(|w| w.path[0]).collect();
        assert_eq!(first, [99, 97, 98, 0, 1, 2]);
        pile.cut(Some(1_000.0));
        assert_eq!((pile.waits, pile.best()), (0, None));
        let mut pile = Pile::default();
        (0..100u16).for_each(|i| pile.add(one(i, f32::from(i), f32::from(i % 7), 0)));
        let mut all: Vec<u16> = Vec::new();
        while pile.waits > 0 {
            all.extend(pile.take(7).iter().map(|w| w.path[0]));
        }
        all.sort_unstable();
        assert_eq!(all, (0..100).collect::<Vec<u16>>());
        assert!(pile.share.abs() < 1e-6);
        // What a full round could not open goes back and comes again.
        pile.add(one(7, 7.0, 7.0, 0));
        let taken = pile.take(1);
        pile.add(taken[0]);
        assert_eq!(pile.waits, 1);
        assert_eq!(pile.take(1)[0].path[0], 7);
    }
}
