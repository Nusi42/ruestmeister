//! What the open slots can still complete of the damage sets TOGETHER. One
//! piece fills one slot, so two sets cannot both be completed in the same
//! slots, and what a required set still lacks takes its slots first.

use super::{Cand, BY_COUNT, SLOTS};
use std::collections::HashMap;

/// The most the sets can bring from the counts worn now.
#[derive(Clone, Copy)]
pub(super) struct Most {
    /// Ignore DEF of the sets alone.
    pub ig: f64,
    /// Their damage factors multiplied.
    pub amp: f64,
    /// What gets through the enemy's DEF times the damage factors, of one and
    /// the same choice of sets.
    pub both: f64,
}

impl Most {
    const OPEN: Self = Self { ig: f64::INFINITY, amp: f64::INFINITY, both: f64::INFINITY };
}

#[derive(Clone)]
struct Set {
    at: usize,
    /// The slots that hold a piece of it, a bit each.
    slots: u32,
    need: usize,
    ig: [f64; BY_COUNT],
    amp: [f64; BY_COUNT],
}

#[derive(Clone)]
pub(super) struct Room {
    sets: Vec<Set>,
    slots: usize,
    known: HashMap<(usize, u128), Most>,
}

/// Four bits of the key per set.
const MOST_SETS: usize = 32;
const _: () = assert!(SLOTS < 16);
const KNOWN: usize = 1 << 16;

impl Room {
    pub fn new(
        slots: &[(u8, Vec<Cand>)],
        grants: &[usize],
        required: &[(usize, u32)],
        ig: &[[f64; BY_COUNT]],
        amp: &[[f64; BY_COUNT]],
    ) -> Self {
        let mut at: Vec<usize> =
            grants.iter().copied().chain(required.iter().map(|r| r.0)).collect();
        at.sort_unstable();
        at.dedup();
        let sets = at.into_iter().map(|at| {
            let holds = |d: &usize| slots[*d].1.iter().any(|c| c.set_idx == at);
            Set {
                at,
                slots: (0..slots.len()).filter(holds).fold(0, |m, d| m | 1 << d),
                need: required
                    .iter()
                    .filter(|r| r.0 == at)
                    .map(|r| r.1 as usize)
                    .max()
                    .unwrap_or(0),
                ig: ig[at],
                amp: amp[at].map(|v| 1.0 + v.max(0.0)),
            }
        });
        Self { sets: sets.collect(), slots: slots.len(), known: HashMap::new() }
    }

    pub fn at(&mut self, depth: usize, counts: &[u32], through: impl Fn(f64) -> f64) -> Most {
        if self.sets.len() > MOST_SETS {
            return Most::OPEN;
        }
        let key = self
            .sets
            .iter()
            .fold(0u128, |k, s| k << 4 | u128::from(counts[s.at].min(SLOTS as u32)));
        if let Some(m) = self.known.get(&(depth, key)) {
            return *m;
        }
        let most = self.work_out(depth, counts, through);
        if self.known.len() >= KNOWN {
            self.known.clear();
        }
        self.known.insert((depth, key), most);
        most
    }

    /// The sets one after another, by how many slots hold them: whatever the
    /// first ones take lies in the slots that hold any of them, so it is no
    /// more than those.
    pub fn work_out(&self, depth: usize, counts: &[u32], through: impl Fn(f64) -> f64) -> Most {
        let open = !((1u32 << depth) - 1) & ((1u32 << self.slots) - 1);
        let mut order: Vec<&Set> = self.sets.iter().collect();
        order.sort_by_key(|s| (s.slots & open).count_ones());
        // Per number of slots taken the choices no other one beats.
        let mut now: Vec<Vec<(f64, f64)>> = vec![Vec::new(); self.slots + 1];
        now[0].push((0.0, 1.0));
        let mut union = 0u32;
        for s in order {
            let worn = counts[s.at].min(SLOTS as u32) as usize;
            let holds = (s.slots & open).count_ones() as usize;
            union |= s.slots & open;
            let room = union.count_ones() as usize;
            let least = s.need.saturating_sub(counts[s.at] as usize);
            let mut next: Vec<Vec<(f64, f64)>> = vec![Vec::new(); self.slots + 1];
            let mut had = (f64::MIN, f64::MIN);
            for more in least..=holds {
                let n = (worn + more).min(SLOTS);
                let step = (s.ig[n], s.amp[n]);
                // More pieces for no more is no choice of its own.
                if step.0 <= had.0 && step.1 <= had.1 {
                    continue;
                }
                had = (had.0.max(step.0), had.1.max(step.1));
                for (taken, list) in now.iter().enumerate() {
                    if taken + more > room {
                        break;
                    }
                    for &(ig, amp) in list {
                        add(&mut next[taken + more], (ig + step.0, amp * step.1));
                    }
                }
            }
            now = next;
        }
        let ends = now.iter().flatten();
        let most = ends.fold(None, |m: Option<Most>, &(ig, amp)| {
            let m = m.unwrap_or(Most { ig: f64::MIN, amp: 0.0, both: 0.0 });
            Some(Most {
                ig: m.ig.max(ig),
                amp: m.amp.max(amp),
                both: m.both.max(through(ig) * amp),
            })
        });
        // No way to complete the required sets: their own check settles it.
        let Some(m) = most else { return Most::OPEN };
        const HAIR: f64 = 1.0 + 1e-12;
        Most { ig: m.ig + 1e-12, amp: m.amp * HAIR, both: m.both * HAIR }
    }
}

fn add(list: &mut Vec<(f64, f64)>, new: (f64, f64)) {
    if !list.iter().any(|o| o.0 >= new.0 && o.1 >= new.1) {
        list.retain(|o| o.0 > new.0 || o.1 > new.1);
        list.push(new);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Slots that hold nested groups of sets, as armour and accessories do:
    /// the answer is what trying every choice finds.
    #[test]
    fn it_is_what_trying_every_choice_finds() {
        let ladder = |steps: &[(usize, f64)]| {
            std::array::from_fn(|n| steps.iter().filter(|s| s.0 <= n).map(|s| s.1).sum())
        };
        let ig = [
            [0.0; BY_COUNT],
            ladder(&[(4, 0.25)]),
            ladder(&[(2, 0.05), (4, 0.05), (6, 0.1)]),
            [0.0; BY_COUNT],
            ladder(&[(1, 0.03), (3, 0.04)]),
        ];
        let amp = [
            [0.0; BY_COUNT],
            [0.0; BY_COUNT],
            ladder(&[(3, 0.08)]),
            ladder(&[(2, 0.1), (5, 0.1)]),
            ladder(&[(4, 0.2)]),
        ];
        // Set 4 also lies in the last two slots, set 0 anywhere.
        let slots = [0u32, 0b001111, 0b001111, 0b001111, 0b111111];
        let through = |ig: f64| 1.0 / (2.0 - ig);
        for (need, worn) in [(0, [0, 0, 0, 0, 0]), (3, [0, 1, 1, 0, 0]), (2, [0, 2, 0, 1, 1])] {
            let set = |at: usize| Set {
                at,
                slots: slots[at],
                need: if at == 3 { need } else { 0 },
                ig: ig[at],
                amp: amp[at].map(|v| 1.0 + v),
            };
            let room = Room { sets: (1..5).map(set).collect(), slots: 6, known: HashMap::new() };
            for depth in 0..=6 {
                let mut best = [f64::MIN; 3];
                for code in 0..5usize.pow(6 - depth as u32) {
                    let (mut counts, mut left, mut fits) = (worn, code, true);
                    for d in depth..6 {
                        let at = left % 5;
                        left /= 5;
                        fits &= at == 0 || slots[at] >> d & 1 == 1;
                        counts[at] += 1;
                    }
                    if !fits || (counts[3] as usize) < need {
                        continue;
                    }
                    let i: f64 = (1..5).map(|s| ig[s][counts[s] as usize]).sum();
                    let a: f64 = (1..5).map(|s| 1.0 + amp[s][counts[s] as usize]).product();
                    for (b, v) in best.iter_mut().zip([i, a, through(i) * a]) {
                        *b = b.max(v);
                    }
                }
                let most = room.work_out(depth, &worn, through);
                if best[1] == f64::MIN {
                    assert!(most.ig.is_infinite());
                    continue;
                }
                for (found, tried) in [most.ig, most.amp, most.both].into_iter().zip(best) {
                    assert!((found - tried).abs() < 1e-9, "{depth} {worn:?}: {found} for {tried}");
                }
            }
        }
    }
}
