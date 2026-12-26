//! What a champion card shows of its unit's counters, destroyed stats and
//! the stats her counters grew: the engine's raw numbers
//! (`UnitView::counters` / `destroyed_stats`) read against the skills on the
//! board (`combat::trackers`), and the same numbers for a past turn, off the
//! nearest poll and the changes recorded since.

use std::collections::{BTreeMap, HashMap, HashSet};

use autopilot::battle::{
    BattleSnapshot, GrowSource, GrownStat, LossSource, LostStat, SkillCounter, UnitView,
};
use autopilot::battle_events::BattleEvent;
use combat::trackers::{
    counter_names, counters, destroys, grows, reads_counter, CounterRule, Owner,
};
use gamelink::surface::surface;

use crate::{builds_for, unit_key, units_of_ref, Fight, UnitKey};

/// What a unit's formulas may ask about it, off its setup build.
fn owner_of(build: Option<&autopilot::battle::SlotBuildView>) -> Owner {
    Owner {
        awakening: build.and_then(|b| b.ascend_grade).map(|g| g as f64),
        grant_level: build
            .and_then(|b| b.relic.as_ref())
            .map(|r| crate::optimizer_cmd::relic_skill_level(r.level)),
    }
}

/// Fills `skill_counters`, `lost_stats` and `grown_stats` of every unit.
/// `builds` are the battle's setup builds (a relic's level, an awakening
/// rank); without them a limit that depends on one is not known, and its
/// counter not shown.
pub(crate) fn decorate(
    snap: &mut BattleSnapshot,
    builds: &[autopilot::battle::SlotBuildView],
    corpus: &combat::Corpus,
) {
    let vocab = &surface().battle.formula;
    let mut owners: HashMap<UnitKey, Owner> = HashMap::new();
    for t in &snap.teams {
        let units: Vec<&UnitView> = t.units.iter().collect();
        for (u, b) in units.iter().zip(builds_for(builds, &units, t.is_player)) {
            owners.insert(unit_key(u), owner_of(b));
        }
    }
    let skill = |id: i64| corpus.by_id.get(&id);
    let mut rules: Vec<(UnitKey, i64, CounterRule)> = Vec::new();
    // The game's names for each unit's counters, off all her skills.
    let mut names: HashMap<UnitKey, BTreeMap<String, i64>> = HashMap::new();
    for (_, u) in units_of_ref(snap) {
        // The kit first: a counter two skills keep shows on the first.
        let mut ids: Vec<i64> = u.skills.iter().map(|s| s.type_id).collect();
        ids.sort_by_key(|id| u.kit_skill_ids.iter().position(|k| k == id).unwrap_or(usize::MAX));
        let kit: Vec<&combat::SkillDef> = ids.into_iter().filter_map(skill).collect();
        let (key, owner) = (unit_key(u), owners[&unit_key(u)]);
        for s in &kit {
            for r in counters(s, vocab, owner) {
                // A hidden helper's count stands on the skill a player sees
                // that reads it (a passive whose bonus grows with it).
                let on = if s.visible || !r.own {
                    s.id
                } else {
                    let n = counter_names(s, vocab);
                    kit.iter()
                        .find(|k| k.visible && reads_counter(k, vocab, r.counter_id, &n))
                        .map_or(s.id, |k| k.id)
                };
                rules.push((key, on, r));
            }
        }
        names.insert(key, kit.iter().flat_map(|s| counter_names(s, vocab)).collect());
    }
    let of_unit = |u: &UnitView| -> Option<Vec<SkillCounter>> {
        let values = u.counters.as_ref()?;
        let mut seen = HashSet::new();
        Some(
            rules
                .iter()
                .filter_map(|(key, skill_type_id, r)| {
                    let value = values.get(&r.counter_id).copied().unwrap_or(0.0);
                    // On its own skill a counter stands from the first turn on,
                    // at 0; one put on somebody else shows once it counts.
                    let here = if r.own { *key == unit_key(u) } else { value > 0.0 };
                    (here && seen.insert(r.counter_id)).then_some(SkillCounter {
                        skill_type_id: *skill_type_id,
                        value,
                        limit: r.limit,
                        fires: r.fires,
                    })
                })
                .collect(),
        )
    };
    let lost = |u: &UnitView, player: bool| -> Option<Vec<LostStat>> {
        let points = u.destroyed_stats.as_ref()?;
        let boss = crate::damage::is_boss_type(u.type_id);
        let stats = surface().battle.stat_fields.iter();
        Some(
            stats
                .filter_map(|stat| Some((stat, *points.get(stat)?)))
                .map(|(stat, points)| LostStat {
                    stat: stat.clone(),
                    points,
                    percent: u
                        .base_stats
                        .get(stat)
                        .filter(|b| **b > 0.0)
                        .map(|b| points / b * 100.0),
                    sources: snap
                        .teams
                        .iter()
                        .filter(|t| t.is_player != player)
                        .flat_map(|t| &t.units)
                        .flat_map(|by| by.skills.iter().map(move |s| (by, s.type_id)))
                        .filter_map(|(by, id)| Some((by, skill(id)?)))
                        .flat_map(|(by, s)| {
                            destroys(s, vocab, owners[&unit_key(by)], boss)
                                .into_iter()
                                .filter(|r| r.stat == *stat)
                                .map(move |r| LossSource {
                                    owner_id: by.owner_id,
                                    id: by.id,
                                    skill_type_id: s.id,
                                    limit: r.ceiling,
                                    flat: r.flat,
                                })
                        })
                        .collect(),
                })
                .collect(),
        )
    };
    let grown = |u: &UnitView| -> Option<Vec<GrownStat>> {
        let values = u.counters.as_ref()?;
        let key = unit_key(u);
        let base = |stat: &str| u.base_stats.get(stat).copied().filter(|b| *b > 0.0);
        let mut out: Vec<GrownStat> = Vec::new();
        for s in u.skills.iter().filter_map(|k| skill(k.type_id)) {
            for g in grows(s, vocab, owners[&key], &names[&key]) {
                let value = values.get(&g.counter_id).copied().unwrap_or(0.0);
                let share = (g.per * value).min(g.ceiling.unwrap_or(f64::INFINITY));
                let Some(points) =
                    (if g.flat { Some(share) } else { base(&g.stat).map(|b| share * b) })
                else {
                    continue;
                };
                let source = GrowSource {
                    skill_type_id: s.id,
                    value,
                    limit: rules
                        .iter()
                        .find(|(k, _, r)| *k == key && r.own && r.counter_id == g.counter_id)
                        .map(|(_, _, r)| r.limit),
                    per: g.per,
                    ceiling: g.ceiling,
                    flat: g.flat,
                };
                match out.iter_mut().find(|o| o.stat == g.stat) {
                    Some(o) => {
                        o.points += points;
                        o.sources.push(source);
                    }
                    None => out.push(GrownStat {
                        stat: g.stat,
                        points,
                        percent: None,
                        sources: vec![source],
                    }),
                }
            }
        }
        out.retain(|o| o.points > 0.0);
        for o in &mut out {
            o.percent = base(&o.stat).map(|b| o.points / b * 100.0);
        }
        Some(out)
    };
    let filled: Vec<_> = units_of_ref(snap)
        .iter()
        .map(|(player, u)| (of_unit(u), lost(u, *player), grown(u)))
        .collect();
    for (u, (c, l, g)) in snap.teams.iter_mut().flat_map(|t| &mut t.units).zip(filled) {
        u.skill_counters = c;
        u.lost_stats = l;
        u.grown_stats = g;
    }
}

/// Counters and destroyed stats as the shown turn STARTS: the poll `anchor`
/// (the window's opening one) and every change recorded since, in order, up to
/// that turn's own command `at`. A new round gives every destroyed stat back.
/// A recording without the numbers keeps saying so.
pub(crate) fn lay_recorded<'a>(
    snap: &mut BattleSnapshot,
    anchor: &BattleSnapshot,
    since: impl Iterator<Item = &'a BattleEvent>,
    at: Option<&BattleEvent>,
    corpus: &combat::Corpus,
) {
    type Raw = (Option<BTreeMap<i64, f64>>, Option<BTreeMap<String, f64>>);
    let mut raw: HashMap<UnitKey, Raw> = units_of_ref(anchor)
        .iter()
        .map(|(_, u)| (unit_key(u), (u.counters.clone(), u.destroyed_stats.clone())))
        .collect();
    // A unit the anchor did not have yet comes in clean.
    for (_, u) in units_of_ref(snap) {
        raw.entry(unit_key(u)).or_insert_with(|| {
            (
                u.counters.as_ref().map(|_| BTreeMap::new()),
                u.destroyed_stats.as_ref().map(|_| BTreeMap::new()),
            )
        });
    }
    let mut round = anchor.current_round;
    let mut enter = |to: i64, raw: &mut HashMap<UnitKey, Raw>| {
        if to > round {
            round = to;
            raw.values_mut().filter_map(|r| r.1.as_mut()).for_each(BTreeMap::clear);
        }
    };
    let mut destroying: Option<HashSet<i64>> = None;
    for ev in since.filter(|e| (e.round, e.turn) >= (anchor.current_round, anchor.current_turn)) {
        for c in &ev.counters {
            if let Some(m) = raw.get_mut(&(c.owner_id, c.id)).and_then(|r| r.0.as_mut()) {
                m.insert(c.counter_id, c.value);
            }
        }
        for l in &ev.stat_losses {
            enter(l.round, &mut raw);
            let ids = destroying.get_or_insert_with(|| destroy_effects(corpus));
            if !ids.contains(&l.effect_id) {
                continue;
            }
            if let Some(m) = raw.get_mut(&(l.owner_id, l.id)).and_then(|r| r.1.as_mut()) {
                for (stat, points) in &l.points {
                    *m.entry(stat.clone()).or_default() += points;
                }
            }
        }
        enter(ev.round, &mut raw);
    }
    if let Some(ev) = at {
        enter(ev.round, &mut raw);
    }
    for u in snap.teams.iter_mut().flat_map(|t| &mut t.units) {
        if let Some((c, d)) = raw.remove(&unit_key(u)) {
            u.counters = c;
            u.destroyed_stats = d;
        }
    }
}

/// The ids of every skill effect that destroys a stat.
fn destroy_effects(corpus: &combat::Corpus) -> HashSet<i64> {
    let Some(n) = &surface().battle.formula.destroy_stats else { return HashSet::new() };
    corpus
        .by_id
        .values()
        .flat_map(|s| &s.effects)
        .filter(|e| e.kind == n.kind)
        .map(|e| e.id)
        .collect()
}

/// The builds of a recorded battle: the first setup that carried them (it is
/// fixed for the battle, and an early snapshot may predate the read).
pub(crate) fn builds_of(f: &Fight) -> &[autopilot::battle::SlotBuildView] {
    f.steps()
        .find_map(|t| t.snapshot.setup.as_ref().filter(|s| !s.builds.is_empty()))
        .map(|s| s.builds.as_slice())
        .unwrap_or_default()
}
