//! Builds slot by slot.
//!
//! The plain walk ([`super::run_exhaustive`]) goes through builds one at a
//! time and never notices that two half-finished ones compare: one with less
//! of every stat and the same set pieces can never overtake the other,
//! whatever the open slots add. Here many half-finished builds get their next
//! slot at the same time, and only those no other one beats go on. Each step
//! reuses the plain walk's node, so every bound cuts here too. Two uses:
//!
//! - [`walk`] proves the maximum of one score: one build, no floors, no
//!   ceilings, no live stat gate ([`Search::layers_fit`]). Measured on an
//!   ATK × SPD goal without a required set: 250 s by the plain walk, 5 s by
//!   layers, on 24 cores; on eHP goals the plain walk did not finish, about
//!   1 s on 6.
//! - [`rounds`] walks the space beside a run's plain walk
//!   ([`super::optimize_with`]): the most promising half-finished builds go
//!   first, the others wait in a pile for a later round. Nothing is opened
//!   twice and nothing is dropped, so once every pile is empty the list is
//!   proven.

use super::{relevance, score_at_opt, GearGate, Progress, Search, SearchStats, STATS};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use std::time::Duration;

/// The most slots a build has.
pub(super) const SLOTS: usize = 9;

/// A half-finished build: the candidate picked in each filled slot. Its sheet
/// is summed again when needed, because millions of these are held at once.
pub(super) type Path = [u16; SLOTS];

/// The most half-finished builds one layer may hold, about 700 MB with what
/// is compared. A wider layer hands the run back to the plain walk.
const LAYER_MAX: usize = 8_000_000;

/// How many new half-finished builds may wait before the beaten ones go.
const BATCH: usize = 4_000_000;

/// How many half-finished builds a round opens per slot, at most.
const ROUND_OPENS: usize = 8192;

/// A round stops opening a slot once this many new ones were made.
const ROUND_MAKES: usize = 4_000_000;

/// A slot is opened only while fewer than this wait behind it. With
/// [`ROUND_MAKES`] it bounds every pile, about 130 MB at its widest.
const PILE_ENOUGH: usize = 500_000;

/// How many of the strongest a round compares each new build with. One beaten
/// only by a weaker one stays: it costs time, never a result.
const ROUND_RIVALS: usize = 500;

/// A round takes its builds evenly from this many steps of what they still
/// owe to the hardest floor: the highest scores alone all owe too much.
const BANDS: usize = 24;

/// How many builds a worker takes at a time.
const CHUNK: usize = 64;

/// What the workers of one step watch.
struct Watch<'a> {
    stop: &'a AtomicBool,
    /// The caller is being asked; it parks there while the run is paused.
    hold: AtomicBool,
}

impl Watch<'_> {
    /// Waits out a pause; false once the run is cancelled.
    fn go_on(&self) -> bool {
        while self.hold.load(Relaxed) && !self.stop.load(Relaxed) {
            std::thread::sleep(Duration::from_micros(200));
        }
        !self.stop.load(Relaxed)
    }
}

/// Runs `work` on every worker and returns what each made. The caller's
/// callback is not `Send`, so this thread only asks it, and works nothing.
fn team<T: Send>(
    threads: usize,
    stop: &AtomicBool,
    ask: &mut dyn FnMut() -> bool,
    work: impl Fn(&Watch<'_>) -> T + Sync,
) -> Vec<T> {
    let watch = Watch { stop, hold: AtomicBool::new(false) };
    std::thread::scope(|scope| {
        let hands: Vec<_> = (0..threads.max(1)).map(|_| scope.spawn(|| work(&watch))).collect();
        let mut nap = Duration::from_micros(200);
        while !hands.iter().all(|h| h.is_finished()) {
            watch.hold.store(true, Relaxed);
            if !ask() {
                stop.store(true, Relaxed);
            }
            watch.hold.store(false, Relaxed);
            std::thread::sleep(nap);
            nap = (nap * 2).min(Duration::from_millis(20));
        }
        hands
            .into_iter()
            .map(|h| h.join().unwrap_or_else(|p| std::panic::resume_unwind(p)))
            .collect()
    })
}

/// What the worn sets still mean once the first slots are filled.
struct Sets {
    /// What is compared: an axis and the total from which more of it stops
    /// counting (a floor nothing scores).
    axes: Vec<(usize, f64)>,
    /// The axes where less is better: under a ceiling, or switching a bonus
    /// off.
    less: Vec<usize>,
    /// `granted[set][count]`: ignore-DEF and ln(damage amp) at that count.
    granted: Vec<[[f64; 2]; 10]>,
    /// `class[set][count]`: the first count from which every number of
    /// further pieces adds the same. Builds of one class in every set gain
    /// the same from the same open slots.
    class: Vec<[u8; 10]>,
    /// The sets with more than one class.
    live: Vec<usize>,
}

impl Sets {
    fn after(search: &Search<'_>, filled: usize) -> Self {
        let st = search.st;
        let (helps, harms) = relevance(st);
        // An axis only a floor reads stops counting there; any other reader
        // (the score, a tie breaker, a gate that wants more) counts it all.
        let scored = |s: usize| {
            let wants = |g: &GearGate| g.axis == s && g.axis_helps();
            search.score_axes.contains(&s)
                || st.taken_gates.iter().any(wants)
                || st.damage.as_ref().is_some_and(|d| d.gates.iter().any(wants))
                || !st.tie_breakers.is_empty()
                || st.rules[s].min.is_none()
        };
        let axes: Vec<(usize, f64)> = (0..STATS)
            .filter(|&s| helps[s] || search.score_axes.contains(&s))
            .map(|s| {
                (
                    s,
                    if scored(s) {
                        f64::INFINITY
                    } else {
                        st.rules[s].min.unwrap_or(f64::INFINITY)
                    },
                )
            })
            .collect();
        let less: Vec<usize> = (0..STATS).filter(|&s| harms[s]).collect();
        let n = search.counts.len();
        let mut granted = vec![[[0.0; 2]; 10]; n];
        let mut class = vec![[0u8; 10]; n];
        for si in 1..n {
            for (c, g) in granted[si].iter_mut().enumerate() {
                let amp = 1.0 + search.amp_by_count[si][c];
                *g = [search.ig_by_count[si][c], amp.max(1e-12).ln()];
            }
            let open = usize::from(search.set_slot_avail[filled][si]);
            let need = search.required_dense.iter().find(|r| r.0 == si).map_or(0, |r| r.1 as usize);
            // Everything `c` worn pieces still lead to: what is owed to a
            // requirement, then the gains of each further piece.
            let ahead = |c: usize| -> Vec<f64> {
                let mut v = vec![need.saturating_sub(c) as f64];
                for more in c + 1..=(c + open).min(9) {
                    let step = &search.set_deltas[si][more];
                    v.extend(axes.iter().map(|&(s, _)| step[s]));
                    v.extend(less.iter().map(|&s| step[s]));
                    v.extend((0..2).map(|i| granted[si][more][i] - granted[si][more - 1][i]));
                }
                // Past nine pieces there is nothing left to wear.
                v.resize(1 + open * (axes.len() + less.len() + 2), 0.0);
                v
            };
            let all: Vec<Vec<f64>> = (0..10).map(ahead).collect();
            for c in 0..10 {
                let same = |x: &usize| all[*x].iter().zip(&all[c]).all(|(a, b)| a == b);
                class[si][c] = (0..=c).find(same).unwrap_or(c) as u8;
            }
        }
        let live = (1..n).filter(|&si| class[si].iter().any(|&c| c != class[si][0])).collect();
        Self { axes, less, granted, class, live }
    }

    /// How many numbers [`Self::point`] compares.
    fn dims(&self) -> usize {
        self.axes.len() + self.less.len() + 2
    }

    /// What a half-finished build has for good, more being better in each:
    /// the compared axes, then the sets' ignore-DEF and damage amp.
    fn point(&self, sheet: &[f64; STATS], counts: &[u32], out: &mut Vec<f64>) {
        out.extend(self.axes.iter().map(|&(s, enough)| sheet[s].min(enough)));
        out.extend(self.less.iter().map(|&s| -sheet[s]));
        for i in 0..2 {
            out.push(
                (1..counts.len()).map(|si| self.granted[si][(counts[si] as usize).min(9)][i]).sum(),
            );
        }
    }

    fn key(&self, counts: &[u32]) -> Box<[u8]> {
        self.live.iter().map(|&si| self.class[si][(counts[si] as usize).min(9)]).collect()
    }
}

/// How hard a layer is thinned out.
#[derive(Clone, Copy)]
struct Thin {
    /// A build goes once this many beat or equal it: the length of the list.
    places: usize,
    /// How many of the strongest it is compared with.
    rivals: usize,
}

/// The builds of one group that enough others do not beat.
fn unbeaten(ids: &[u32], points: &[f64], dims: usize, thin: Thin, watch: &Watch<'_>) -> Vec<u32> {
    let point = |i: u32| &points[i as usize * dims..(i as usize + 1) * dims];
    // Strongest first by the sum of shares: nothing is beaten by one that
    // comes later, so the kept list never needs a second look.
    let mut top = vec![1e-12f64; dims];
    for &i in ids.iter() {
        for (t, x) in top.iter_mut().zip(point(i)) {
            *t = t.max(x.abs());
        }
    }
    let mut order: Vec<(f64, u32)> =
        ids.iter().map(|&i| (point(i).iter().zip(&top).map(|(x, t)| x / t).sum(), i)).collect();
    order.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
    let mut kept: Vec<u32> = Vec::new();
    for (n, &(_, i)) in order.iter().enumerate() {
        if n % 256 == 0 && !watch.go_on() {
            break;
        }
        let p = point(i);
        let beaten = |&&k: &&u32| point(k).iter().zip(p).all(|(a, b)| a >= b);
        if kept.iter().take(thin.rivals).filter(beaten).take(thin.places).count() < thin.places {
            kept.push(i);
        }
    }
    kept
}

impl Search<'_> {
    /// Whether [`walk`] answers this run: one build, no floor, no ceiling, and
    /// more of every stat the score reads is never worse.
    pub(super) fn layers_fit(&self) -> bool {
        let st = self.st;
        let settled = |gates: &[GearGate]| gates.iter().all(GearGate::settled);
        st.top_n == 1
            && st.tie_breakers.is_empty()
            && st.rules.iter().all(|r| r.min.is_none() && r.max.is_none())
            && settled(&st.taken_gates)
            && self.rounds_fit()
            // A flat shield is worth less the more HP she has.
            && st.damage.as_ref().is_none_or(|d| d.dilution.is_none() && settled(&d.gates))
    }

    /// Whether [`rounds`] can hold this run's half-finished builds.
    pub(super) fn rounds_fit(&self) -> bool {
        self.nonneg
            && !self.count_no_set
            && (2..=SLOTS).contains(&self.slots.len())
            && self.slots.iter().all(|(_, c)| c.len() <= usize::from(u16::MAX))
    }

    /// Whether empty piles prove the list. A gate reads the sheet as the game
    /// rounds it, and under Lore of Steel that is not quite what is compared.
    fn rounds_prove(&self) -> bool {
        let live = |g: &GearGate| !g.settled();
        self.ctx.los_amp == 0.0
            || !(self.st.taken_gates.iter().any(live)
                || self.st.damage.as_ref().is_some_and(|d| d.gates.iter().any(live)))
    }

    /// The best sheet a half-finished build could still reach, per axis.
    fn best_reach(&self, run: &[f64; STATS], amort: &[f64; STATS], filled: usize) -> [f64; STATS] {
        let (unit, pot) = (&self.slot_suffix_unit[filled], &self.slot_suffix_pot[filled]);
        std::array::from_fn(|s| (run[s] + unit[s]).min(amort[s] + pot[s]))
    }

    /// Tells the caller how far the walk is; false when it asks to stop.
    fn report(&self, covered: f64, on_progress: &mut dyn FnMut(Progress<'_>) -> bool) -> bool {
        on_progress(Progress {
            evaluated: self.evaluated,
            checked: self.checked,
            best: if self.inc.is_empty() { 0.0 } else { self.inc.best() },
            covered,
            phase: self.phase,
            top: &|| self.top_builds(),
        })
    }

    /// Puts the walk at the end of `path`, the way the plain walk gets there,
    /// and returns the running sheet, the amortized one and the picks.
    fn stand_at(
        &mut self,
        path: &[u16],
        start: &[f64; STATS],
        start_amort: &[f64; STATS],
    ) -> ([f64; STATS], [f64; STATS], Vec<usize>) {
        self.counts.clone_from(&self.seed_counts);
        let (mut run, mut amort) = (*start, *start_amort);
        let mut picks = Vec::with_capacity(SLOTS);
        for (d, &i) in path.iter().enumerate() {
            let cands = &self.slots[d].1;
            let c = &cands[usize::from(i)];
            self.frontier[d] = (u32::from(i), cands.len() as u32);
            for s in 0..STATS {
                run[s] += c.eff[s];
                amort[s] += c.pot[s];
            }
            if c.set_idx != 0 {
                self.counts[c.set_idx] += 1;
                let step = &self.set_deltas[c.set_idx][(self.counts[c.set_idx] as usize).min(9)];
                for s in 0..STATS {
                    run[s] += step[s];
                }
            }
            picks.push(c.pool_idx);
        }
        (run, amort, picks)
    }
}

/// Where a walk starts and who does the work.
#[derive(Clone, Copy)]
pub(super) struct From<'a> {
    pub threads: usize,
    pub start: &'a [f64; STATS],
    pub start_amort: &'a [f64; STATS],
}

/// Walks the whole space by layers; the incumbent then holds the maximum.
/// False when a layer grew past [`LAYER_MAX`] or the run was cancelled: the
/// plain walk takes over, with everything found so far.
pub(super) fn walk(
    search: &mut Search<'_>,
    from: From<'_>,
    on_progress: &mut dyn FnMut(Progress<'_>) -> bool,
) -> bool {
    let done = by_layers(search, from, on_progress);
    if done {
        search.stats.layers = search.slots.len();
    }
    done
}

fn by_layers(
    search: &mut Search<'_>,
    from: From<'_>,
    on_progress: &mut dyn FnMut(Progress<'_>) -> bool,
) -> bool {
    let n = search.slots.len();
    let thin = Thin { places: search.st.top_n, rivals: usize::MAX };
    let mut layer: Vec<Path> = vec![[0; SLOTS]];
    for depth in 0..n {
        let last = depth + 1 == n;
        let mut opened = 0;
        let mut held: Vec<Path> = Vec::new();
        while opened < layer.len() {
            let covered = (depth as f64 + opened as f64 / layer.len() as f64) / n as f64;
            let waiting = &layer[opened..];
            let made = open(search, from, depth, waiting, BATCH, covered, on_progress);
            // Cancelled workers leave builds unopened: the loop would never end.
            if search.is_cancelled() {
                return false;
            }
            opened += made.opened;
            held.extend(made.paths);
            if last {
                continue;
            }
            let seen: &Search<'_> = search;
            let mut ask = || seen.report(covered, on_progress);
            let kept = keep_unbeaten(search, depth + 1, &held, thin, from, &mut ask);
            if search.is_cancelled() {
                return false;
            }
            held = kept.into_iter().map(|i| held[i as usize]).collect();
            if held.len() > LAYER_MAX {
                return false;
            }
        }
        layer = held;
    }
    true
}

/// What opening some half-finished builds gave.
struct Made {
    /// How many were opened, from the front.
    opened: usize,
    paths: Vec<Path>,
    /// Which opened one each path came from.
    parents: Vec<u32>,
}

/// Gives half-finished builds with `depth` filled slots their next one, until
/// `enough` new ones are made. The last slot ends in finished builds, which
/// go to the incumbent.
fn open(
    search: &mut Search<'_>,
    from: From<'_>,
    depth: usize,
    waiting: &[Path],
    enough: usize,
    covered: f64,
    on_progress: &mut dyn FnMut(Progress<'_>) -> bool,
) -> Made {
    let last = depth + 1 == search.slots.len();
    let (next, made) = (AtomicUsize::new(0), AtomicUsize::new(0));
    let proto: &Search<'_> = search;
    let mut ask = || proto.report(covered, on_progress);
    let hands = team(from.threads, proto.cancelled, &mut ask, |watch| {
        let mut w = proto.fork();
        w.collect = (!last).then(|| (depth + 1, Vec::new()));
        let mut parents: Vec<u32> = Vec::new();
        while made.load(Relaxed) < enough && watch.go_on() {
            let first = next.fetch_add(CHUNK, Relaxed);
            if first >= waiting.len() {
                break;
            }
            let had = parents.len();
            for (i, path) in waiting.iter().enumerate().skip(first).take(CHUNK) {
                let (run, amort, mut picks) =
                    w.stand_at(&path[..depth], from.start, from.start_amort);
                w.dfs(depth, run, amort, &mut picks, &mut |_| true, u32::MAX);
                parents.resize(w.collect.as_ref().map_or(0, |c| c.1.len()), i as u32);
            }
            made.fetch_add(parents.len() - had, Relaxed);
        }
        let paths = w.collect.take().map_or(Vec::new(), |c| c.1);
        let stats = std::mem::replace(&mut w.stats, SearchStats::new(0));
        (paths, parents, w.checked, w.evaluated, stats)
    });
    let opened = next.into_inner().min(waiting.len());
    let mut out = Made { opened, paths: Vec::new(), parents: Vec::new() };
    for (paths, parents, checked, evaluated, stats) in hands {
        out.paths.extend(paths);
        out.parents.extend(parents);
        search.checked += checked;
        search.evaluated += evaluated;
        search.stats.merge(&stats);
    }
    out
}

/// A half-finished build that waits for its round.
#[derive(Clone, Copy)]
struct Waiting {
    path: Path,
    /// The step of what it owes the hardest floor.
    band: u8,
    /// The highest score still in its reach.
    bound: f32,
    /// Its share of the whole space: a build's share goes to the ones it
    /// opens into, evenly.
    share: f32,
}

/// The whole space, best first. Every round opens the most promising waiting
/// builds of each slot; what they open into waits behind the next one. True
/// once nothing waits any more and that proves the list; the second value is
/// the settled share of the space.
pub(super) fn rounds(
    search: &mut Search<'_>,
    from: From<'_>,
    on_progress: &mut dyn FnMut(Progress<'_>) -> bool,
) -> (bool, f64) {
    let n = search.slots.len();
    let thin = Thin { places: search.st.top_n.max(1), rivals: ROUND_RIVALS };
    let mut piles: Vec<Vec<Waiting>> = vec![Vec::new(); n + 1];
    piles[0].push(Waiting { path: [0; SLOTS], band: 0, bound: f32::INFINITY, share: 1.0 });
    let mut covered = 0.0f64;
    let mut polished: HashSet<Vec<usize>> = HashSet::new();
    while piles.iter().any(|p| !p.is_empty()) {
        search.stats.rounds += 1;
        // A better build is often one or two swaps away from a listed one.
        for listed in search.inc.snapshot() {
            if polished.insert(listed.picks.clone()) {
                search.improve_incumbent(&listed.picks);
            }
        }
        for depth in 0..n {
            if piles[depth + 1].len() >= PILE_ENOUGH {
                continue;
            }
            let batch = take_best(&mut piles[depth], ROUND_OPENS, search.inc.floor());
            if batch.is_empty() {
                continue;
            }
            let paths: Vec<Path> = batch.iter().map(|w| w.path).collect();
            let made = open(search, from, depth, &paths, ROUND_MAKES, covered, on_progress);
            if search.is_cancelled() {
                return (false, covered);
            }
            piles[depth].extend_from_slice(&batch[made.opened..]);
            if made.paths.is_empty() {
                continue;
            }
            let seen: &Search<'_> = search;
            let mut ask = || seen.report(covered, on_progress);
            let kept = keep_unbeaten(search, depth + 1, &made.paths, thin, from, &mut ask);
            let mut children = vec![0u32; made.opened];
            for &p in &made.parents {
                children[p as usize] += 1;
            }
            let share = |i: u32| {
                let parent = made.parents[i as usize] as usize;
                batch[parent].share / children[parent] as f32
            };
            let kept: Vec<(Path, f32)> =
                kept.into_iter().map(|i| (made.paths[i as usize], share(i))).collect();
            let rated = rate(search, depth + 1, &kept, from, &mut ask);
            if search.is_cancelled() {
                return (false, covered);
            }
            piles[depth + 1].extend(rated);
        }
        let open: f64 = piles.iter().flatten().map(|w| f64::from(w.share)).sum();
        covered = covered.max((1.0 - open).clamp(0.0, 1.0));
    }
    (search.rounds_prove(), covered)
}

/// Takes the `most` most promising builds off a pile, evenly over the bands.
/// Those that can no longer make the list are settled.
fn take_best(pile: &mut Vec<Waiting>, most: usize, floor: Option<f64>) -> Vec<Waiting> {
    if let Some(floor) = floor {
        // The bound is kept rounded: a hair of slack never drops a contender.
        pile.retain(|w| f64::from(w.bound) + f64::from(w.bound).abs() * 1e-6 >= floor);
    }
    if pile.len() <= most {
        return std::mem::take(pile);
    }
    let mut bands: Vec<Vec<Waiting>> = vec![Vec::new(); BANDS];
    for w in pile.drain(..) {
        bands[usize::from(w.band)].push(w);
    }
    // The smallest band first: what it leaves of its share goes to the others.
    bands.sort_by_key(Vec::len);
    let mut left = most;
    let mut best = Vec::with_capacity(most);
    for (n, mut band) in bands.into_iter().enumerate() {
        let take = (left / (BANDS - n)).min(band.len());
        left -= take;
        if take > 0 && take < band.len() {
            band.select_nth_unstable_by(take, |a, b| {
                b.bound.total_cmp(&a.bound).then(a.path.cmp(&b.path))
            });
        }
        best.extend_from_slice(&band[..take]);
        pile.extend_from_slice(&band[take..]);
    }
    best
}

/// Notes for each new build what [`take_best`] goes by.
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
    let next = AtomicUsize::new(0);
    const PART: usize = 4096;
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
                let reach = w.best_reach(&run, &amort, filled);
                // Only what raises the score gets its best case: a flat shield
                // is worth less the more HP she has.
                let mut best = run;
                for &s in &search.score_axes {
                    best[s] = reach[s];
                }
                let through = st
                    .damage
                    .as_ref()
                    .map_or(1.0, |d| d.through(w.ig_amort_now() + w.ig_suffix[filled], &st.ehp));
                let bound = score_at_opt(&best, st, through, w.amp_ceiling(filled)) as f32;
                let band = hardest.map_or(0, |(s, m, _)| {
                    let step = owed(m, run[s], reach[s]) * BANDS as f64;
                    (step as usize).min(BANDS - 1) as u8
                });
                rated.push(Waiting { path, band, bound, share });
            }
        }
        rated
    });
    hands.into_iter().flatten().collect()
}

/// Which builds of a layer enough others do not beat. What a cancelled run
/// returns means nothing.
fn keep_unbeaten(
    search: &Search<'_>,
    filled: usize,
    paths: &[Path],
    thin: Thin,
    from: From<'_>,
    ask: &mut dyn FnMut() -> bool,
) -> Vec<u32> {
    let stop = search.cancelled;
    let sets = Sets::after(search, filled);
    let dims = sets.dims();
    const PART: usize = 16_384;
    let next = AtomicUsize::new(0);
    let read = team(from.threads, stop, ask, |watch| {
        let mut w = search.fork();
        let mut parts: Vec<(usize, Vec<f64>)> = Vec::new();
        let mut groups: HashMap<Box<[u8]>, Vec<u32>> = HashMap::new();
        while watch.go_on() {
            let part = next.fetch_add(1, Relaxed);
            let first = part * PART;
            if first >= paths.len() {
                break;
            }
            let chunk = &paths[first..(first + PART).min(paths.len())];
            let mut points = Vec::with_capacity(chunk.len() * dims);
            for (i, path) in chunk.iter().enumerate() {
                let (run, _, _) = w.stand_at(&path[..filled], from.start, from.start_amort);
                sets.point(&run, &w.counts, &mut points);
                groups.entry(sets.key(&w.counts)).or_default().push((first + i) as u32);
            }
            parts.push((part, points));
        }
        (parts, groups)
    });
    if search.is_cancelled() {
        return Vec::new();
    }
    let mut parts = Vec::new();
    let mut groups: HashMap<Box<[u8]>, Vec<u32>> = HashMap::new();
    for (p, g) in read {
        parts.extend(p);
        for (key, ids) in g {
            groups.entry(key).or_default().extend(ids);
        }
    }
    parts.sort_unstable_by_key(|p| p.0);
    let points: Vec<f64> = parts.into_iter().flat_map(|p| p.1).collect();
    // The widest group first: it is the longest single piece of work.
    let mut groups: Vec<Vec<u32>> = groups.into_values().collect();
    groups.sort_unstable_by_key(|g| std::cmp::Reverse(g.len()));
    let next = AtomicUsize::new(0);
    let kept = team(from.threads, stop, ask, |watch| {
        let mut kept: Vec<u32> = Vec::new();
        while watch.go_on() {
            let Some(ids) = groups.get(next.fetch_add(1, Relaxed)) else { break };
            kept.extend(unbeaten(ids, &points, dims, thin, watch));
        }
        kept
    });
    if search.is_cancelled() {
        return Vec::new();
    }
    kept.into_iter().flatten().collect()
}
