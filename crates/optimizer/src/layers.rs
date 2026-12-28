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
//! - the rounds of [`super::turns`] open the most promising half-finished
//!   builds first and leave the others for later.

use super::{relevance, GearGate, Progress, Search, SearchStats, BY_COUNT, SLOTS, STATS};
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::Relaxed};
use std::time::Duration;

/// A half-finished build: the candidate picked in each filled slot. Its sheet
/// is summed again when needed, because millions of these are held at once.
pub(super) type Path = [u16; SLOTS];

/// The most half-finished builds one layer may hold, about 700 MB with what
/// is compared. A wider layer hands the run back to the plain walk.
const LAYER_MAX: usize = 8_000_000;

/// How many new half-finished builds may wait before the beaten ones go.
const BATCH: usize = 4_000_000;

/// The most builds a worker takes at a time.
const CHUNK: usize = 64;

/// What the workers of one step watch.
pub(super) struct Watch<'a> {
    stop: &'a AtomicBool,
    /// The caller is being asked; it parks there while the run is paused.
    hold: AtomicBool,
}

impl Watch<'_> {
    /// Waits out a pause; false once the run is cancelled.
    pub(super) fn go_on(&self) -> bool {
        while self.hold.load(Relaxed) && !self.stop.load(Relaxed) {
            std::thread::sleep(Duration::from_micros(200));
        }
        !self.stop.load(Relaxed)
    }
}

/// `ids` by the sum of their points' shares of the top of each axis, the most
/// first; equal ones by id.
fn strongest_first<'a, I: Copy + Ord>(
    ids: impl Iterator<Item = I> + Clone,
    dims: usize,
    point: impl Fn(I) -> &'a [f64],
) -> Vec<I> {
    let mut top = vec![1e-12f64; dims];
    for i in ids.clone() {
        for (t, x) in top.iter_mut().zip(point(i)) {
            *t = t.max(x.abs());
        }
    }
    let mut order: Vec<(f64, I)> =
        ids.map(|i| (point(i).iter().zip(&top).map(|(x, t)| x / t).sum(), i)).collect();
    order.sort_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
    order.into_iter().map(|(_, i)| i).collect()
}

/// Runs `work` on every worker and returns what each made. The caller's
/// callback is not `Send`, so this thread only asks it, and works nothing.
pub(super) fn team<T: Send>(
    threads: usize,
    stop: &AtomicBool,
    ask: &mut dyn FnMut() -> bool,
    work: impl Fn(&Watch<'_>) -> T + Sync,
) -> Vec<T> {
    let watch = Watch { stop, hold: AtomicBool::new(false) };
    std::thread::scope(|scope| {
        // The caller's callback may panic while the workers wait for it.
        let _over = super::StopOnPanic(stop);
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
    /// off. Each with the total below which it can no longer do harm: the open
    /// slots cannot add enough to cross the limit from there.
    less: Vec<(usize, f64)>,
    /// `granted[set][count]`: ignore-DEF and ln(damage amp) at that count.
    granted: Vec<[[f64; 2]; BY_COUNT]>,
    /// `class[set][count]`: the first count from which every number of
    /// further pieces adds the same. Builds of one class in every set gain
    /// the same from the same open slots.
    class: Vec<[u8; BY_COUNT]>,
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
        let less: Vec<(usize, f64)> = (0..STATS)
            .filter(|&s| harms[s])
            .map(|s| {
                let gate = |g: &&GearGate| g.axis == s && g.axis_harms();
                let gates = st
                    .taken_gates
                    .iter()
                    .filter(gate)
                    .chain(st.damage.iter().flat_map(|d| d.gates.iter()).filter(gate));
                let limit =
                    gates.map(|g| g.threshold).chain(st.rules[s].max).fold(f64::INFINITY, f64::min);
                // A flat shield has no limit: every point of HP costs.
                let shield =
                    s == super::HP && st.damage.as_ref().is_some_and(|d| d.dilution.is_some());
                let safe = if shield {
                    f64::NEG_INFINITY
                } else {
                    limit - search.slot_suffix_unit[filled][s] - 1.0
                };
                (s, safe)
            })
            .collect();
        let n = search.counts.len();
        let mut granted = vec![[[0.0; 2]; BY_COUNT]; n];
        let mut class = vec![[0u8; BY_COUNT]; n];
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
                for more in c + 1..=(c + open).min(SLOTS) {
                    let step = &search.set_deltas[si][more];
                    v.extend(axes.iter().map(|&(s, _)| step[s]));
                    v.extend(less.iter().map(|&(s, _)| step[s]));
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
        out.extend(self.less.iter().map(|&(s, safe)| -sheet[s].max(safe)));
        for i in 0..2 {
            out.push(
                (1..counts.len())
                    .map(|si| self.granted[si][(counts[si] as usize).min(SLOTS)][i])
                    .sum(),
            );
        }
    }

    fn key(&self, counts: &[u32]) -> Box<[u8]> {
        self.live.iter().map(|&si| self.class[si][(counts[si] as usize).min(SLOTS)]).collect()
    }
}

/// How hard a layer is thinned out.
#[derive(Clone, Copy)]
pub(super) struct Thin {
    /// A build goes once this many beat or equal it: the length of the list.
    pub places: usize,
    /// How many of the strongest it is compared with.
    pub rivals: usize,
    /// How many of a group later rounds still compare with.
    pub memory: usize,
}

/// The builds of one group that enough others do not beat.
fn unbeaten(
    ids: &[u32],
    points: &[f64],
    dims: usize,
    thin: Thin,
    known: &[f64],
    watch: &Watch<'_>,
) -> Vec<u32> {
    let point = |i: u32| &points[i as usize * dims..(i as usize + 1) * dims];
    // Nothing is beaten by one that comes later in this order, so the kept
    // list never needs a second look.
    let mut kept: Vec<u32> = Vec::new();
    for (n, i) in strongest_first(ids.iter().copied(), dims, point).into_iter().enumerate() {
        if n % 256 == 0 && !watch.go_on() {
            break;
        }
        let p = point(i);
        let beaten = |&&k: &&u32| point(k).iter().zip(p).all(|(a, b)| a >= b);
        let before = known
            .chunks_exact(dims)
            .filter(|k| k.iter().zip(p).all(|(a, b)| a >= b))
            .take(thin.places)
            .count();
        if before + kept.iter().take(thin.rivals).filter(beaten).take(thin.places - before).count()
            < thin.places
        {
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

    /// Whether the rounds ([`super::turns`]) can hold this run's half-finished builds.
    pub(super) fn rounds_fit(&self) -> bool {
        self.nonneg
            && !self.count_no_set
            && (2..=SLOTS).contains(&self.slots.len())
            && self.slots.iter().all(|(_, c)| c.len() <= usize::from(u16::MAX))
    }

    /// Whether empty piles prove the list. A gate reads the sheet as the game
    /// rounds it, and under Lore of Steel that is not quite what is compared.
    pub(super) fn rounds_prove(&self) -> bool {
        let live = |g: &GearGate| !g.settled();
        self.ctx.los_amp == 0.0
            || !(self.st.taken_gates.iter().any(live)
                || self.st.damage.as_ref().is_some_and(|d| d.gates.iter().any(live)))
    }

    /// The best sheet a half-finished build could still reach, per axis.
    pub(super) fn best_reach(
        &self,
        run: &[f64; STATS],
        amort: &[f64; STATS],
        filled: usize,
    ) -> [f64; STATS] {
        let (unit, pot) = (&self.slot_suffix_unit[filled], &self.slot_suffix_pot[filled]);
        std::array::from_fn(|s| (run[s] + unit[s]).min(amort[s] + pot[s]))
    }

    /// Tells the caller how far the walk is; false when it asks to stop.
    pub(super) fn report(
        &self,
        covered: f64,
        on_progress: &mut dyn FnMut(Progress<'_>) -> bool,
    ) -> bool {
        on_progress(Progress {
            evaluated: self.evaluated,
            checked: self.checked,
            best: self.inc.shown_best(),
            covered,
            phase: self.phase,
            top: &|| self.top_builds(),
        })
    }

    /// Puts the walk at the end of `path`, the way the plain walk gets there,
    /// and returns the running sheet, the amortized one and the picks.
    pub(super) fn stand_at(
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
                let step =
                    &self.set_deltas[c.set_idx][(self.counts[c.set_idx] as usize).min(SLOTS)];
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
    let thin = Thin { places: search.st.top_n, rivals: usize::MAX, memory: 0 };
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
            let kept =
                keep_unbeaten(search, depth + 1, &held, thin, &mut Known::new(), from, &mut ask);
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
pub(super) struct Made {
    /// How many were opened, from the front.
    pub opened: usize,
    pub paths: Vec<Path>,
    /// Which opened one each path came from.
    pub parents: Vec<u32>,
}

/// Gives half-finished builds with `depth` filled slots their next one, until
/// `enough` new ones are made. The last slot ends in finished builds, which
/// go to the incumbent.
pub(super) fn open(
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
    let chunk = (waiting.len() / (from.threads.max(1) * CHUNK)).clamp(1, CHUNK);
    let proto: &Search<'_> = search;
    let mut ask = || proto.report(covered, on_progress);
    let hands = team(from.threads, proto.cancelled, &mut ask, |watch| {
        let mut w = proto.fork();
        w.collect = (!last).then(|| (depth + 1, Vec::new()));
        let mut parents: Vec<u32> = Vec::new();
        while made.load(Relaxed) < enough && watch.go_on() {
            let first = next.fetch_add(chunk, Relaxed);
            if first >= waiting.len() {
                break;
            }
            let had = parents.len();
            for (i, path) in waiting.iter().enumerate().skip(first).take(chunk) {
                let (run, amort, mut picks) =
                    w.stand_at(&path[..depth], from.start, from.start_amort);
                w.dfs(depth, run, amort, &mut picks, &mut |_| true);
                parents.resize(w.collect.as_ref().map_or(0, |c| c.1.len()), i as u32);
            }
            made.fetch_add(parents.len() - had, Relaxed);
        }
        let paths = w.collect.take().map_or(Vec::new(), |c| c.1);
        let stats = std::mem::replace(&mut w.stats, SearchStats::new(0));
        (paths, parents, w.checked, w.evaluated, stats, w.raised)
    });
    let opened = next.into_inner().min(waiting.len());
    let mut out = Made { opened, paths: Vec::new(), parents: Vec::new() };
    for (paths, parents, checked, evaluated, stats, raised) in hands {
        search.raised += raised;
        out.paths.extend(paths);
        out.parents.extend(parents);
        search.checked += checked;
        search.evaluated += evaluated;
        search.stats.merge(&stats);
    }
    out
}

/// The strongest half-finished builds of each set group so far, as points.
pub(super) type Known = HashMap<Box<[u8]>, Vec<f64>>;

/// Cuts a list of points down to the `most` strongest.
fn strongest_points(list: &mut Vec<f64>, dims: usize, most: usize) {
    let point = |i: usize| &list[i * dims..(i + 1) * dims];
    let order = strongest_first(0..list.len() / dims, dims, point);
    *list = order.into_iter().take(most).flat_map(|i| point(i).iter().copied()).collect();
}

/// Which builds of a layer enough others do not beat. What a cancelled run
/// returns means nothing.
pub(super) fn keep_unbeaten(
    search: &Search<'_>,
    filled: usize,
    paths: &[Path],
    thin: Thin,
    known: &mut Known,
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
    let mut groups: Vec<(Box<[u8]>, Vec<u32>)> = groups.into_iter().collect();
    groups.sort_unstable_by_key(|g| std::cmp::Reverse(g.1.len()));
    let old: &Known = known;
    let next = AtomicUsize::new(0);
    let kept = team(from.threads, stop, ask, |watch| {
        let mut kept: Vec<(usize, Vec<u32>)> = Vec::new();
        while watch.go_on() {
            let g = next.fetch_add(1, Relaxed);
            let Some((key, ids)) = groups.get(g) else { break };
            let seen = old.get(key).map_or(&[][..], |k| k);
            kept.push((g, unbeaten(ids, &points, dims, thin, seen, watch)));
        }
        kept
    });
    if search.is_cancelled() {
        return Vec::new();
    }
    let mut all = Vec::new();
    for (g, ids) in kept.into_iter().flatten() {
        if thin.memory > 0 {
            let list = known.entry(groups[g].0.clone()).or_default();
            for &i in ids.iter().take(thin.memory) {
                list.extend_from_slice(&points[i as usize * dims..(i as usize + 1) * dims]);
            }
            if list.len() > thin.memory * dims {
                strongest_points(list, dims, thin.memory);
            }
        }
        all.extend(ids);
    }
    all
}
