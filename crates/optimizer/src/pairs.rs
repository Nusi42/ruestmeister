//! The best swap of two pieces at once, out of ALL pieces of both slots.
//!
//! The pieces of a slot are split by set and then, again and again, in halves.
//! A bundle knows the most and the least of every stat its pieces have, so one
//! look at two bundles tells whether any two pieces of theirs can win: if not,
//! all of them are settled at once. Nothing is left out by a guess.

use super::{score_at_opt, Cand, Search, FLOOR_EPS, HP, SLOTS, STATS};

/// Pieces of one slot and one set.
pub(super) struct Bundle {
    most: [f64; STATS],
    least: [f64; STATS],
    /// How far its pieces differ where they differ most.
    wide: f64,
    /// The piece, where it is only one.
    one: usize,
    halves: Option<Box<(Bundle, Bundle)>>,
}

impl Bundle {
    /// Splits where the pieces differ most, measured by `scale`.
    fn of(cands: &[Cand], pieces: &mut [usize], scale: &[f64; STATS]) -> Self {
        let (mut most, mut least) = ([f64::MIN; STATS], [f64::MAX; STATS]);
        for &i in pieces.iter() {
            for s in 0..STATS {
                most[s] = most[s].max(cands[i].eff[s]);
                least[s] = least[s].min(cands[i].eff[s]);
            }
        }
        let wide = |s: usize| (most[s] - least[s]) / scale[s];
        let axis = (0..STATS).max_by(|&a, &b| wide(a).total_cmp(&wide(b))).unwrap_or(0);
        let halves = (pieces.len() > 1).then(|| {
            pieces.sort_by(|&a, &b| cands[b].eff[axis].total_cmp(&cands[a].eff[axis]));
            let (high, low) = pieces.split_at_mut(pieces.len() / 2);
            Box::new((Self::of(cands, high, scale), Self::of(cands, low, scale)))
        });
        Self { most, least, wide: wide(axis), one: pieces[0], halves }
    }
}

/// Per slot the bundle of each set in it.
pub(super) type Bundles = Vec<Vec<(usize, Bundle)>>;

pub(super) fn bundles(slots: &[(u8, Vec<Cand>)]) -> Bundles {
    let mut scale = [1e-12f64; STATS];
    for c in slots.iter().flat_map(|(_, cands)| cands) {
        for s in 0..STATS {
            scale[s] = scale[s].max(c.eff[s].abs());
        }
    }
    let of_slot = |(_, cands): &(u8, Vec<Cand>)| {
        let mut sets: Vec<(usize, Vec<usize>)> = Vec::new();
        for (i, c) in cands.iter().enumerate() {
            match sets.iter_mut().find(|s| s.0 == c.set_idx) {
                Some(s) => s.1.push(i),
                None => sets.push((c.set_idx, vec![i])),
            }
        }
        sets.into_iter().map(|(set, mut p)| (set, Bundle::of(cands, &mut p, &scale))).collect()
    };
    slots.iter().map(of_slot).collect()
}

/// What a swap is after: the lowest `strict` times what the build lacks to be
/// allowed plus the share of `goal` it misses. Infinitely strict takes only
/// allowed builds.
#[derive(Clone, Copy)]
pub(super) struct Aim {
    pub goal: f64,
    pub strict: f64,
}

impl Aim {
    pub fn miss(&self, lacks: f64, score: f64) -> f64 {
        let lacks = if lacks > 0.0 { self.strict * lacks } else { 0.0 };
        lacks + (self.goal - score) / self.goal.abs().max(1e-9)
    }

    pub fn of(&self, w: &Search<'_>, idx: &[usize]) -> f64 {
        let (totals, counts) = w.sheet_of(idx);
        self.miss(w.legality_deficit(&totals, &counts), w.score_of(&counts, &totals))
    }
}

/// The sheet of a build without two of its pieces, with the bonuses the sets
/// of the two bring.
struct Rest {
    totals: [f64; STATS],
    lacks: f64,
    through: f64,
    amp: f64,
}

struct Pairs<'a, 'b> {
    w: &'a Search<'b>,
    aim: Aim,
    /// The slots swapped.
    d: usize,
    e: usize,
    idx: Vec<usize>,
    best: f64,
    found: Option<Vec<usize>>,
}

impl Pairs<'_, '_> {
    /// The least any two pieces of the bundles can miss.
    fn least_miss(&self, rest: &Rest, a: &Bundle, b: &Bundle) -> f64 {
        let st = self.w.st;
        let mut top = rest.totals;
        let mut lacks = rest.lacks;
        for s in 0..STATS {
            let low = rest.totals[s] + a.least[s] + b.least[s];
            top[s] += a.most[s] + b.most[s];
            let rule = &st.rules[s];
            if let Some(m) = rule.min.filter(|m| top[s] < m - FLOOR_EPS) {
                lacks += (m - top[s]) / m.abs().max(1e-9);
            }
            if let Some(m) = rule.max.filter(|m| low > m + FLOOR_EPS) {
                lacks += (low - m) / m.abs().max(1e-9);
            }
        }
        let mut score = score_at_opt(&top, st, rest.through, rest.amp);
        // A flat shield is worth more the less HP she has.
        if let Some(shield) = st.damage.as_ref().and_then(|d| d.dilution) {
            let low = rest.totals[HP] + a.least[HP] + b.least[HP];
            let with = |hp: f64| 1.0 + shield.max(0.0) / hp.max(1.0);
            score *= (with(low) / with(top[HP])).max(1.0);
        }
        self.aim.miss(lacks, score) - 1e-9
    }

    fn look(&mut self, rest: &Rest, a: &Bundle, b: &Bundle) {
        // The wider of the two is split.
        let parts = match (&a.halves, &b.halves) {
            (None, None) => {
                let was = (self.idx[self.d], self.idx[self.e]);
                (self.idx[self.d], self.idx[self.e]) = (a.one, b.one);
                let miss = self.aim.of(self.w, &self.idx);
                if miss < self.best {
                    self.best = miss;
                    self.found = Some(self.idx.clone());
                }
                (self.idx[self.d], self.idx[self.e]) = was;
                return;
            }
            (Some(h), None) => [(&h.0, b), (&h.1, b)],
            (None, Some(h)) => [(a, &h.0), (a, &h.1)],
            (Some(h), Some(_)) if a.wide >= b.wide => [(&h.0, b), (&h.1, b)],
            (Some(_), Some(h)) => [(a, &h.0), (a, &h.1)],
        };
        let mut parts = parts.map(|(a, b)| (self.least_miss(rest, a, b), a, b));
        if parts[1].0 < parts[0].0 {
            parts.swap(0, 1);
        }
        for (miss, a, b) in parts {
            if miss < self.best {
                self.look(rest, a, b);
            }
        }
    }
}

/// The swap of two pieces that misses `aim` least, if it misses less than the
/// build itself. A slot of `held` keeps to the set it names.
pub(super) fn best_pair(
    w: &Search<'_>,
    idx: &[usize],
    aim: Aim,
    held: impl Fn(usize) -> Option<usize>,
) -> Option<Vec<usize>> {
    let n = w.slots.len();
    let mut p = Pairs { w, aim, d: 0, e: 0, idx: idx.to_vec(), best: aim.of(w, idx), found: None };
    let (ig_hi, amp_hi) = (w.ig_gate_hi, w.amp_gate_hi);
    for d in 0..n {
        for e in d + 1..n {
            (p.d, p.e) = (d, e);
            // The rest of the build, its set bonuses at the counts it has.
            let (mut own, mut counts) = (w.start, w.counts.clone());
            for (k, &i) in idx.iter().enumerate().filter(|(k, _)| *k != d && *k != e) {
                let c = &w.slots[k].1[i];
                (0..STATS).for_each(|s| own[s] += c.eff[s]);
                if c.set_idx != 0 || w.count_no_set {
                    counts[c.set_idx] += 1;
                }
            }
            for (set, &n) in counts.iter().enumerate() {
                for k in w.counts[set] + 1..=n {
                    let bonus = &w.set_deltas[set][k.min(SLOTS as u32) as usize];
                    (0..STATS).for_each(|s| own[s] += bonus[s]);
                }
            }
            let mut open: Vec<(f64, Rest, &Bundle, &Bundle)> = Vec::new();
            for (sa, a) in &w.bundles[d] {
                if held(d).is_some_and(|h| h != *sa) {
                    continue;
                }
                for (sb, b) in &w.bundles[e] {
                    if held(e).is_some_and(|h| h != *sb) {
                        continue;
                    }
                    let mut rest = Rest { totals: own, lacks: 0.0, through: 1.0, amp: 1.0 };
                    let took = [*sa, *sb];
                    for set in took {
                        if set != 0 || w.count_no_set {
                            counts[set] += 1;
                            let bonus = &w.set_deltas[set][counts[set].min(SLOTS as u32) as usize];
                            (0..STATS).for_each(|s| rest.totals[s] += bonus[s]);
                        }
                    }
                    for &(set, need) in &w.required_dense {
                        rest.lacks += f64::from(need.saturating_sub(counts[set]));
                    }
                    if let Some(damage) = &w.st.damage {
                        let (ig, amp) = w.mods_sets(&counts);
                        rest.through = damage.through(ig + ig_hi, &w.st.ehp);
                        rest.amp = amp * amp_hi;
                    }
                    for set in took {
                        if set != 0 || w.count_no_set {
                            counts[set] -= 1;
                        }
                    }
                    let miss = p.least_miss(&rest, a, b);
                    if miss < p.best {
                        open.push((miss, rest, a, b));
                    }
                }
            }
            open.sort_by(|x, y| x.0.total_cmp(&y.0));
            for (miss, rest, a, b) in open {
                if miss < p.best {
                    p.look(&rest, a, b);
                }
            }
        }
    }
    p.found
}

#[cfg(test)]
pub(super) fn check(w: &Search<'_>) {
    let n = w.slots.len();
    // Builds from all over the space, allowed ones and others.
    for seed in 0..12usize {
        let idx: Vec<usize> = (0..n).map(|d| (seed * 7 + d * 3) % w.slots[d].1.len()).collect();
        let (totals, counts) = w.sheet_of(&idx);
        for strict in [1.0, 64.0, f64::INFINITY] {
            let aim = Aim { goal: w.score_of(&counts, &totals), strict };
            let own = aim.of(w, &idx);
            let mut tried = own;
            let mut one = idx.clone();
            for d in 0..n {
                for e in d + 1..n {
                    for i in 0..w.slots[d].1.len() {
                        for j in 0..w.slots[e].1.len() {
                            (one[d], one[e]) = (i, j);
                            tried = tried.min(aim.of(w, &one));
                        }
                    }
                    (one[d], one[e]) = (idx[d], idx[e]);
                }
            }
            let found = best_pair(w, &idx, aim, |_| None).map_or(own, |b| aim.of(w, &b));
            assert!(
                found == tried || (found - tried).abs() < 1e-8,
                "{strict}: {found} for {tried}, itself {own}"
            );
        }
    }
}
