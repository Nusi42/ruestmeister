//! Builds slot by slot.
//!
//! The plain walk ([`super::run_exhaustive`]) goes through builds one at a
//! time and never notices that two half-finished ones compare: one with less
//! of every stat and the same set pieces can never overtake the other,
//! whatever the open slots add. Here every half-finished build gets its next
//! slot at the same time, and only those no other one beats go on. Each step
//! reuses the plain walk's node, so every bound cuts here too. Two uses:
//!
//! - [`walk`] proves the maximum of one score: one build, no floors, no
//!   ceilings, no live stat gate ([`Search::layers_fit`]). Measured on an
//!   ATK × SPD goal without a required set: 250 s by the plain walk, 5 s by
//!   layers, on 24 cores.
//! - [`scout`] proves nothing: it takes only the most promising ones along,
//!   to find good builds before the plain walk of ANY run starts.

use super::{relevance, score_at_opt, Progress, Search, STATS};
use std::collections::HashMap;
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

/// How many half-finished builds a scout takes from slot to slot. Measured on
/// ten 4-piece Stone Skin builds, 6 cores: 20 000 beat the search without a
/// scout on three of them, 50 000 on a fourth, by 14%. The whole seeding stage
/// then takes 2 to 30 s, instead of 2 to 9 s.
const SCOUT_WIDTH: usize = 50_000;

/// How many times [`SCOUT_WIDTH`] are compared with each other: the beaten
/// ones among them make room for others.
const SCOUT_POOL: usize = 2;

/// A scout picks its builds evenly from this many steps of what they still
/// owe to the hardest floor: the highest scores alone all owe too much.
const SCOUT_BANDS: usize = 24;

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
        let mut axes: Vec<(usize, f64)> =
            search.score_axes.iter().map(|&s| (s, f64::INFINITY)).collect();
        let harms = relevance(st).1;
        let less: Vec<usize> = (0..STATS).filter(|&s| harms[s]).collect();
        for s in 0..STATS {
            if let Some(min) = st.rules[s].min.filter(|_| !search.score_axes.contains(&s)) {
                axes.push((s, min));
            }
        }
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

/// The builds of one group no other one beats. Equal ones count once.
fn unbeaten(ids: &[u32], points: &[f64], dims: usize, watch: &Watch<'_>) -> Vec<u32> {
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
        if !kept.iter().any(|&k| point(k).iter().zip(p).all(|(a, b)| a >= b)) {
            kept.push(i);
        }
    }
    kept
}

impl Search<'_> {
    /// Whether [`walk`] answers this run: one build, scored by damage alone,
    /// where more of every stat it reads is never worse.
    pub(super) fn layers_fit(&self) -> bool {
        let st = self.st;
        st.top_n == 1
            && st.tie_breakers.is_empty()
            && st.ehp_weight == 0.0
            && st.rules.iter().all(|r| r.weight == 0.0 && r.min.is_none() && r.max.is_none())
            && self.scout_fits()
            && st.damage.as_ref().is_some_and(|d| {
                // A flat shield is worth less the more HP she has.
                d.weight > 0.0 && d.dilution.is_none() && d.gates.iter().all(|g| g.settled())
            })
    }

    /// Whether [`scout`] can hold this run's half-finished builds.
    pub(super) fn scout_fits(&self) -> bool {
        self.nonneg
            && !self.count_no_set
            && (2..=SLOTS).contains(&self.slots.len())
            && self.slots.iter().all(|(_, c)| c.len() <= usize::from(u16::MAX))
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
    let done = by_layers(search, from, None, on_progress);
    if done {
        search.stats.layers = search.slots.len();
    }
    done
}

/// Offers the incumbent the builds the most promising half-finished ones lead
/// to. The bar runs from `bar` to its end.
pub(super) fn scout(
    search: &mut Search<'_>,
    from: From<'_>,
    bar: f64,
    on_progress: &mut dyn FnMut(Progress<'_>) -> bool,
) {
    let width = if cfg!(test) { 40 } else { SCOUT_WIDTH };
    by_layers(search, from, Some(width), &mut |p| {
        on_progress(Progress { covered: bar + (1.0 - bar) * p.covered, ..p })
    });
}

fn by_layers(
    search: &mut Search<'_>,
    from: From<'_>,
    width: Option<usize>,
    on_progress: &mut dyn FnMut(Progress<'_>) -> bool,
) -> bool {
    let n = search.slots.len();
    let stop = search.cancelled;
    let mut layer: Vec<Path> = vec![[0; SLOTS]];
    for depth in 0..n {
        let last = depth + 1 == n;
        let next = AtomicUsize::new(0);
        let mut held: Vec<Path> = Vec::new();
        while next.load(Relaxed) < layer.len() {
            let made = AtomicUsize::new(0);
            let proto: &Search<'_> = search;
            // The bar: whole slots, and the share of this one's builds opened.
            let covered = || {
                let share = next.load(Relaxed) as f64 / layer.len() as f64;
                (depth as f64 + share.min(1.0)) / n as f64
            };
            let mut ask = || proto.report(covered(), on_progress);
            let opened = team(from.threads, stop, &mut ask, |watch| {
                let mut w = proto.fork();
                // The last slot ends in finished builds, which the node rates.
                w.collect = (!last).then(|| (depth + 1, Vec::new()));
                let mut had = 0;
                while made.load(Relaxed) <= BATCH && watch.go_on() {
                    let first = next.fetch_add(CHUNK, Relaxed);
                    if first >= layer.len() {
                        break;
                    }
                    for path in &layer[first..(first + CHUNK).min(layer.len())] {
                        let (run, amort, mut picks) =
                            w.stand_at(&path[..depth], from.start, from.start_amort);
                        w.dfs(depth, run, amort, &mut picks, &mut |_| true, u32::MAX);
                    }
                    let has = w.collect.as_ref().map_or(0, |c| c.1.len());
                    made.fetch_add(has - had, Relaxed);
                    had = has;
                }
                (w.collect.take().map_or(Vec::new(), |c| c.1), w.checked, w.evaluated)
            });
            for (paths, checked, evaluated) in opened {
                held.extend(paths);
                search.checked += checked;
                search.evaluated += evaluated;
            }
            // Cancelled workers leave builds unopened: the loop would never end.
            if search.is_cancelled() {
                return false;
            }
            if last {
                continue;
            }
            let at = covered();
            let seen: &Search<'_> = search;
            let mut ask = || seen.report(at, on_progress);
            if let Some(width) = width {
                held = strongest(search, depth + 1, held, width * SCOUT_POOL, from, &mut ask);
            }
            held = keep_unbeaten(search, depth + 1, &held, from, &mut ask);
            match width {
                Some(width) => held = strongest(search, depth + 1, held, width, from, &mut ask),
                None if held.len() > LAYER_MAX => return false,
                None => {}
            }
        }
        if search.is_cancelled() {
            return false;
        }
        layer = held;
    }
    true
}

/// The `width` most promising builds of a layer: the highest score still in
/// reach, taken evenly from every step of what is owed to the hardest floor.
fn strongest(
    search: &Search<'_>,
    filled: usize,
    paths: Vec<Path>,
    width: usize,
    from: From<'_>,
    ask: &mut dyn FnMut() -> bool,
) -> Vec<Path> {
    if paths.len() <= width {
        return paths;
    }
    let st = search.st;
    // What a floor still needs, as a share of what the open slots can add.
    let owed = |min: f64, has: f64, reach: f64| (min - has).max(0.0) / (reach - has).max(1e-9);
    let top = search.best_reach(from.start, from.start_amort, 0);
    let hardest = (0..STATS)
        .filter_map(|s| st.rules[s].min.map(|m| (s, m, owed(m, from.start[s], top[s]))))
        .max_by(|a, b| a.2.total_cmp(&b.2));
    let next = AtomicUsize::new(0);
    const PART: usize = 4096;
    let rated = team(from.threads, search.cancelled, ask, |watch| {
        let mut w = search.fork();
        let mut rated: Vec<(usize, f64, u32)> = Vec::new();
        while watch.go_on() {
            let first = next.fetch_add(PART, Relaxed);
            if first >= paths.len() {
                break;
            }
            for (i, path) in paths.iter().enumerate().skip(first).take(PART) {
                let (run, amort, _) = w.stand_at(&path[..filled], from.start, from.start_amort);
                let reach = w.best_reach(&run, &amort, filled);
                let through = st
                    .damage
                    .as_ref()
                    .map_or(1.0, |d| d.through(w.ig_amort_now() + w.ig_suffix[filled], &st.ehp));
                let score = score_at_opt(&reach, st, through, w.amp_ceiling(filled));
                let band = hardest.map_or(0, |(s, m, _)| {
                    let step = owed(m, run[s], reach[s]) * SCOUT_BANDS as f64;
                    (step as usize).min(SCOUT_BANDS - 1)
                });
                rated.push((band, score, i as u32));
            }
        }
        rated
    });
    let mut bands: Vec<Vec<(f64, u32)>> = vec![Vec::new(); SCOUT_BANDS];
    for (band, score, i) in rated.into_iter().flatten() {
        bands[band].push((score, i));
    }
    // The smallest band first: what it leaves of its share goes to the others.
    bands.sort_by_key(Vec::len);
    let mut left = width;
    let mut kept = Vec::with_capacity(width);
    for (n, band) in bands.iter_mut().enumerate() {
        band.sort_unstable_by(|a, b| b.0.total_cmp(&a.0).then(a.1.cmp(&b.1)));
        let share = (left / (SCOUT_BANDS - n)).min(band.len());
        left -= share;
        kept.extend(band[..share].iter().map(|&(_, i)| paths[i as usize]));
    }
    kept
}

/// One layer without the builds another one beats. What a cancelled run
/// returns means nothing.
fn keep_unbeaten(
    search: &Search<'_>,
    filled: usize,
    paths: &[Path],
    from: From<'_>,
    ask: &mut dyn FnMut() -> bool,
) -> Vec<Path> {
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
            kept.extend(unbeaten(ids, &points, dims, watch));
        }
        kept
    });
    if search.is_cancelled() {
        return Vec::new();
    }
    kept.into_iter().flatten().map(|i| paths[i as usize]).collect()
}
