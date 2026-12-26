//! What a skill keeps count of on a champion, read off its formulas: its
//! COUNTERS (an attack that gets stronger each use and fires on the ninth),
//! the stats it DESTROYS and the stats a counter GROWS, each with the ceiling
//! it stops at. No list of champions: the effect parameters and the names of
//! the SSOT's `battle.formula.heroCounter` / `destroyStats` / `changeStats`
//! decide.

use std::collections::{BTreeMap, BTreeSet};

use crate::damage::{EffectDef, SkillDef};
use crate::expr::{BinOp, Expr, Resolver};
use crate::vocab::{HeroCounterNames, RelationVar, Slot, Vocab};

/// What the formulas may ask about the skill's owner. `None` = not known, and
/// then every formula that branches on it stays open.
#[derive(Debug, Clone, Copy, Default)]
pub struct Owner {
    /// The level of the relic (or blessing) skill itself.
    pub grant_level: Option<f64>,
    pub awakening: Option<f64>,
}

/// One counter worth showing.
#[derive(Debug, Clone, PartialEq)]
pub struct CounterRule {
    pub counter_id: i64,
    pub limit: f64,
    /// Something happens when the limit is reached; false = it only stops.
    pub fires: bool,
    /// Kept on the skill's own owner; false = on the units it is used on.
    pub own: bool,
}

/// One stat a skill destroys: the ceiling is a share of the base stat, or
/// points when `flat`. `None` = its formula asks something not known here.
#[derive(Debug, Clone, PartialEq)]
pub struct DestroyRule {
    pub stat: String,
    pub flat: bool,
    pub ceiling: Option<f64>,
}

/// One stat a skill raises on its own owner by a counter: `per` each count
/// (a share of the base stat, or points when `flat`), up to `ceiling` in the
/// same unit. `None` = no ceiling of its own: the counter's limit is it.
#[derive(Debug, Clone, PartialEq)]
pub struct GrowRule {
    pub stat: String,
    pub counter_id: i64,
    pub per: f64,
    pub flat: bool,
    pub ceiling: Option<f64>,
}

struct Known<'a> {
    vocab: &'a Vocab,
    owner: Owner,
    /// Token → 1/0 for what is known about the unit that loses the stat.
    victim_boss: Option<bool>,
}

impl Resolver for Known<'_> {
    fn var(&self, name: &str) -> Option<f64> {
        if let Some(d) = &self.vocab.destroy_stats {
            if d.boss_vars.iter().any(|v| v == name) {
                return self.victim_boss.map(|b| if b { 1.0 } else { 0.0 });
            }
            if self.victim_boss.is_some() && d.ally_vars.iter().any(|v| v == name) {
                return Some(0.0);
            }
        }
        let slot = match self.vocab.relation_vars.get(name) {
            Some(RelationVar::Slot { slot, .. }) => slot,
            _ => self.vocab.vars.get(name)?,
        };
        match slot {
            Slot::GrantLevel => self.owner.grant_level,
            Slot::DoubleAscend => self.owner.awakening,
            _ => None,
        }
    }
}

impl Known<'_> {
    fn value(&self, e: &Expr) -> Option<f64> {
        e.eval(self, &mut BTreeSet::new())
    }

    /// The effect's condition is not known to be false.
    fn possible(&self, e: &EffectDef) -> bool {
        parsed(&e.condition).and_then(|c| self.value(&c)) != Some(0.0)
    }
}

fn parsed(src: &Option<String>) -> Option<Expr> {
    Expr::parse_lenient(src.as_deref()?).ok()
}

fn walk(e: &Expr, f: &mut dyn FnMut(&Expr)) {
    f(e);
    match e {
        Expr::Call(_, args) => args.iter().for_each(|a| walk(a, f)),
        Expr::Neg(a) | Expr::Not(a) => walk(a, f),
        Expr::Bin(_, a, b) => {
            walk(a, f);
            walk(b, f);
        }
        Expr::Num(_) | Expr::Var(_) => {}
    }
}

/// Reads of counters: a call by `readSuffix`, on an id or on the game's name
/// for a shared counter (`names`: name → id, learned from the setters).
struct Reads<'a> {
    names: &'a HeroCounterNames,
    ids: BTreeMap<String, i64>,
}

impl Reads<'_> {
    fn arg<'e>(&self, e: &'e Expr) -> Option<&'e Expr> {
        match e {
            Expr::Call(name, args) if name.ends_with(&self.names.read_suffix) => args.first(),
            _ => None,
        }
    }

    /// The counter `e` reads, when it is a read and its counter is known.
    fn id(&self, e: &Expr) -> Option<i64> {
        match self.arg(e)? {
            Expr::Num(n) => Some(*n as i64),
            Expr::Neg(n) => match **n {
                Expr::Num(n) => Some(-n as i64),
                _ => None,
            },
            Expr::Var(name) => self.ids.get(name).copied(),
            _ => None,
        }
    }

    fn is(&self, e: &Expr, id: i64) -> bool {
        self.id(e) == Some(id)
    }

    /// The whole numbers `e` compares the counter with: as "below this" (the
    /// filler's guard) or as "from this on" (what fires).
    fn compared(&self, e: &Expr, id: i64, below: bool, known: &Known) -> Vec<f64> {
        let mut out = Vec::new();
        walk(e, &mut |x| {
            let Expr::Bin(op, a, b) = x else { return };
            let (op, value) = if self.is(a, id) {
                (*op, known.value(b))
            } else if self.is(b, id) {
                let mirrored = match op {
                    BinOp::Lt => BinOp::Gt,
                    BinOp::Le => BinOp::Ge,
                    BinOp::Gt => BinOp::Lt,
                    BinOp::Ge => BinOp::Le,
                    other => *other,
                };
                (mirrored, known.value(a))
            } else {
                return;
            };
            let Some(v) = value.filter(|v| *v > 0.0) else { return };
            match (op, below) {
                (BinOp::Lt, true) | (BinOp::Eq | BinOp::Ge, false) => out.push(v),
                (BinOp::Le, true) | (BinOp::Gt, false) => out.push(v + 1.0),
                _ => {}
            }
        });
        out
    }
}

fn setter<'e>(e: &'e EffectDef, n: &HeroCounterNames) -> Option<(&'e serde_json::Value, i64)> {
    let p = e.params.as_ref()?.get(&n.container)?;
    Some((p, p.get(&n.id)?.as_i64()?))
}

fn max(values: impl IntoIterator<Item = f64>) -> Option<f64> {
    values.into_iter().reduce(f64::max)
}

/// The counters of `skill` a player should see: something raises them and
/// they have a limit of 2 or more (a counter without one, or with 1, is a
/// flag of the game's own). A limit that cannot be read hides the counter.
pub fn counters(skill: &SkillDef, vocab: &Vocab, owner: Owner) -> Vec<CounterRule> {
    let Some(n) = &vocab.hero_counter else { return Vec::new() };
    let setters: Vec<(&EffectDef, &serde_json::Value, i64)> =
        skill.effects.iter().filter_map(|e| setter(e, n).map(|(p, id)| (e, p, id))).collect();
    if setters.is_empty() {
        return Vec::new();
    }
    let known = Known { vocab, owner, victim_boss: None };
    let reads = Reads { names: n, ids: counter_names(skill, vocab) };
    let ids: BTreeSet<i64> = setters.iter().map(|s| s.2).collect();
    let by_itself =
        |p: &serde_json::Value, f: &String| p.get(f).and_then(|v| v.as_bool()) == Some(true);
    ids.into_iter()
        .filter_map(|id| {
            let raises = |e: &EffectDef, p: &serde_json::Value| {
                let mut adds = by_itself(p, &n.by_unique) || by_itself(p, &n.by_producer);
                if let Some(mult) = parsed(&e.mult) {
                    walk(&mult, &mut |x| {
                        if let Expr::Bin(BinOp::Add, a, b) = x {
                            adds |= reads.is(a, id) || reads.is(b, id);
                        }
                    });
                }
                adds
            };
            let up: Vec<_> =
                setters.iter().filter(|(e, p, set)| *set == id && raises(e, p)).collect();
            if up.is_empty() {
                return None;
            }
            // Everything the skill asks about the counter apart from its
            // raising: the uses and the setters that put it back.
            let uses: Vec<Expr> = skill
                .effects
                .iter()
                .filter(|e| !up.iter().any(|u| std::ptr::eq(u.0, *e)))
                .flat_map(|e| [parsed(&e.condition), parsed(&e.mult)])
                .flatten()
                .collect();
            let fire_points: Vec<f64> =
                uses.iter().flat_map(|u| reads.compared(u, id, false, &known)).collect();
            let caps: Vec<Expr> = up
                .iter()
                .filter(|(e, _, _)| known.possible(e))
                .filter_map(|(e, _, _)| {
                    let max = e.params.as_ref()?.get(&vocab.value_range.as_ref()?.container)?;
                    let src = max.get(&vocab.value_range.as_ref()?.max)?;
                    Expr::parse_lenient(src.as_str()?).ok()
                })
                .collect();
            let limit = if !caps.is_empty() {
                max(caps.iter().filter_map(|c| known.value(c)))
            } else {
                max(up
                    .iter()
                    .filter_map(|(e, _, _)| parsed(&e.condition))
                    .flat_map(|c| reads.compared(&c, id, true, &known)))
                .or_else(|| max(fire_points.iter().copied()))
            }?;
            let own = up
                .iter()
                .any(|(e, _, _)| e.target_type.as_ref().is_some_and(|t| n.own_targets.contains(t)));
            (limit >= 2.0).then(|| CounterRule {
                counter_id: id,
                limit,
                fires: fire_points.contains(&limit),
                own,
            })
        })
        .collect()
}

/// The game's names for the counters `skill` sets (`Stone26Counter_Counter`):
/// a setter's own `CounterId` beside the name its mult reads.
pub fn counter_names(skill: &SkillDef, vocab: &Vocab) -> BTreeMap<String, i64> {
    let Some(n) = &vocab.hero_counter else { return BTreeMap::new() };
    let reads = Reads { names: n, ids: BTreeMap::new() };
    let mut out = BTreeMap::new();
    for e in &skill.effects {
        let (Some((_, id)), Some(mult)) = (setter(e, n), parsed(&e.mult)) else { continue };
        walk(&mult, &mut |x| {
            if let Some(Expr::Var(name)) = reads.arg(x) {
                out.insert(name.clone(), id);
            }
        });
    }
    out
}

/// Whether `skill` asks about counter `id` anywhere, by the id or by one of
/// the game's `names` for it: how a hidden helper that keeps a counter is
/// tied to the skill a player sees.
pub fn reads_counter(
    skill: &SkillDef,
    vocab: &Vocab,
    id: i64,
    names: &BTreeMap<String, i64>,
) -> bool {
    let Some(n) = &vocab.hero_counter else { return false };
    let reads = Reads { names: n, ids: names.clone() };
    skill.effects.iter().flat_map(|e| [parsed(&e.condition), parsed(&e.mult)]).flatten().any(|f| {
        let mut hit = false;
        walk(&f, &mut |x| hit |= reads.is(x, id));
        hit
    })
}

/// Reads a grower's formula at `stacks` counts, every name it asks that the
/// owner does not answer taken as `base`: the base stat it scales on (or a
/// count of copies, read as one).
struct Stacks<'a> {
    known: &'a Known<'a>,
    suffix: &'a str,
    base: f64,
    stacks: f64,
}

impl Resolver for Stacks<'_> {
    fn var(&self, name: &str) -> Option<f64> {
        self.known.var(name).or(Some(self.base))
    }

    fn call(&self, name: &str, _args: &[f64]) -> Option<f64> {
        name.ends_with(self.suffix).then_some(self.stacks)
    }
}

/// The stats `skill` raises on its own owner by a counter, each count adding
/// a share of the base stat (or flat points where the formula names no stat),
/// up to the effect's own ceiling. `names`: the game's names for the unit's
/// counters ([`counter_names`] of all her skills).
pub fn grows(
    skill: &SkillDef,
    vocab: &Vocab,
    owner: Owner,
    names: &BTreeMap<String, i64>,
) -> Vec<GrowRule> {
    let (Some(c), Some(n)) = (&vocab.change_stats, &vocab.hero_counter) else {
        return Vec::new();
    };
    let known = Known { vocab, owner, victim_boss: None };
    let reads = Reads { names: n, ids: names.clone() };
    let at = |f: &Expr, base: f64| {
        let r = Stacks { known: &known, suffix: &n.read_suffix, base, stacks: 1.0 };
        f.eval(&r, &mut BTreeSet::new())
    };
    skill
        .effects
        .iter()
        .filter(|e| {
            e.kind == c.kind
                && e.target_type.as_ref().is_some_and(|t| c.self_targets.contains(t))
                && known.possible(e)
        })
        .filter_map(|e| {
            let stat = e.params.as_ref()?.get(&c.container)?.get(&c.param)?.as_str()?;
            let mult = parsed(&e.mult)?;
            let mut ids = BTreeSet::new();
            walk(&mult, &mut |x| ids.extend(reads.id(x)));
            // One counter, or the stat does not follow a count shown anywhere.
            let [counter_id] = ids.into_iter().collect::<Vec<_>>()[..] else { return None };
            let per = at(&mult, 1.0).filter(|v| *v > 0.0)?;
            let ceiling = e
                .params
                .as_ref()
                .and_then(|p| p.get(&vocab.value_range.as_ref()?.container))
                .and_then(|r| r.get(&vocab.value_range.as_ref()?.max)?.as_str())
                .and_then(|s| Expr::parse_lenient(s).ok())
                .and_then(|f| at(&f, 1.0))
                .filter(|v| *v > 0.0);
            Some(GrowRule {
                stat: stat.to_string(),
                counter_id,
                per,
                flat: at(&mult, 2.0) == Some(per),
                ceiling,
            })
        })
        .collect()
}

/// The stats `skill` can destroy of an enemy, each with the highest ceiling
/// of its effects. An effect whose condition is known to fail (another
/// awakening rank, only on a boss) does not count.
pub fn destroys(
    skill: &SkillDef,
    vocab: &Vocab,
    owner: Owner,
    victim_boss: bool,
) -> Vec<DestroyRule> {
    let Some(n) = &vocab.destroy_stats else { return Vec::new() };
    let known = Known { vocab, owner, victim_boss: Some(victim_boss) };
    let mut out: Vec<DestroyRule> = Vec::new();
    for e in skill.effects.iter().filter(|e| e.kind == n.kind && known.possible(e)) {
        let Some(p) = e.params.as_ref().and_then(|p| p.get(&n.container)) else { continue };
        let Some(stat) = p.get(&n.stat).and_then(|v| v.as_str()) else { continue };
        let flat = p.get(&n.flat).and_then(|v| v.as_bool()) == Some(true);
        let ceiling = p
            .get(&n.max)
            .and_then(|v| v.as_str())
            .and_then(|s| Expr::parse_lenient(s).ok())
            .and_then(|f| known.value(&f))
            .filter(|v| *v > 0.0);
        match out.iter_mut().find(|r| r.stat == stat && r.flat == flat) {
            Some(r) => r.ceiling = max(r.ceiling.into_iter().chain(ceiling)),
            None => out.push(DestroyRule { stat: stat.to_string(), flat, ceiling }),
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vocab() -> Vocab {
        let surface: serde_json::Value =
            serde_json::from_str(include_str!("../../../shared/game-surface.json")).unwrap();
        serde_json::from_value(surface["battle"]["formula"].clone()).unwrap()
    }

    fn corpus() -> crate::Corpus {
        crate::Corpus::from_json(include_str!("../../../docs/reference/data/skill-formulas.json"))
            .unwrap()
    }

    fn skill(effects: serde_json::Value) -> SkillDef {
        serde_json::from_value(serde_json::json!({ "id": 1, "effects": effects })).unwrap()
    }

    fn set(cond: &str, mult: &str, extra: serde_json::Value) -> serde_json::Value {
        let mut params = serde_json::json!({ "SetHeroCounterParams": { "CounterId": 1 } });
        params.as_object_mut().unwrap().extend(extra.as_object().unwrap().clone());
        serde_json::json!({ "id": 1, "kind": "SetHeroCounter", "condition": cond, "mult": mult,
            "targetType": "Producer", "params": params })
    }

    fn one(effects: serde_json::Value, owner: Owner) -> Option<CounterRule> {
        let mut all = counters(&skill(effects), &vocab(), owner);
        assert!(all.len() <= 1);
        all.pop()
    }

    #[test]
    fn limit_comes_from_the_cap_then_the_guard_then_what_fires() {
        let no = || serde_json::json!({});
        let cap = |m: &str| serde_json::json!({ "ValueRange": { "MaxFormula": m } });
        let up = "HeroCounterWithId(1)+1";
        let limit = |e, o| one(e, o).map(|c| (c.limit, c.fires));
        let nobody = Owner::default();
        assert_eq!(limit(serde_json::json!([set("", up, cap("9"))]), nobody), Some((9.0, false)));
        assert_eq!(
            limit(serde_json::json!([set("HeroCounterWithId(1)<4", up, no())]), nobody),
            Some((4.0, false))
        );
        assert_eq!(
            limit(
                serde_json::json!([set("", up, no()), set("HeroCounterWithId(1)==6", "0", no())]),
                nobody
            ),
            Some((6.0, true))
        );
        // A cap of 1 is a flag, no limit is the game's own bookkeeping, and a
        // counter nothing raises is not one.
        assert_eq!(limit(serde_json::json!([set("", up, cap("1"))]), nobody), None);
        assert_eq!(limit(serde_json::json!([set("", up, no())]), nobody), None);
        assert_eq!(limit(serde_json::json!([set("", "5", cap("9"))]), nobody), None);
        // A limit that depends on the relic's level needs the level.
        let relic = serde_json::json!([set("", up, cap("2+relicSkillLevel"))]);
        assert_eq!(limit(relic.clone(), nobody), None);
        let level = Owner { grant_level: Some(3.0), ..nobody };
        assert_eq!(limit(relic, level), Some((5.0, false)));
    }

    /// The rule over the whole corpus, against what a careful reading of it
    /// found: the counters shown, and the awkward ones by name.
    #[test]
    fn the_corpus_shows_only_counters_with_a_limit() {
        let (corpus, vocab) = (corpus(), vocab());
        let owner = Owner { grant_level: Some(1.0), awakening: Some(1.0) };
        let mut shown = Vec::new();
        for s in corpus.by_id.values() {
            for c in counters(s, &vocab, owner) {
                shown.push((s.id, c.counter_id, c.limit, c.fires, c.own));
            }
        }
        shown.sort_by_key(|s| (s.0, s.1));
        assert!(shown.len() > 100, "only {} counters", shown.len());
        let rule = |skill, id| shown.iter().find(|s| (s.0, s.1) == (skill, id)).copied();
        // Two counters on one skill, one on another unit named by the game.
        assert!(rule(91402, -3).is_some_and(|c| !c.4) && rule(91402, -2).is_some());
        // A relic's limit by its level, on the wearer.
        assert_eq!(rule(3000088, -111).map(|c| (c.2, c.4)), Some((20.0, true)));
        // No limit anywhere: the game's own bookkeeping.
        assert!(shown.iter().all(|s| s.1 != -104));
    }

    #[test]
    fn a_ceiling_follows_the_awakening_and_the_boss() {
        let (corpus, vocab) = (corpus(), vocab());
        // Cruelty: one effect per pair of awakening ranks, half on a boss.
        let cruelty = &corpus.by_id[&600040];
        let at = |rank, boss| {
            let owner = Owner { awakening: Some(rank), ..Owner::default() };
            let mut r = destroys(cruelty, &vocab, owner, boss);
            assert_eq!(r.len(), 1);
            r.pop().unwrap().ceiling.unwrap()
        };
        assert!((at(1.0, false) - 0.1).abs() < 1e-9);
        assert!((at(6.0, false) - 0.4).abs() < 1e-9);
        assert!((at(6.0, true) - 0.2).abs() < 1e-9);
        // One skill, all five stats, never on a boss.
        assert_eq!(destroys(&corpus.by_id[&88403], &vocab, Owner::default(), false).len(), 5);
        assert!(destroys(&corpus.by_id[&88403], &vocab, Owner::default(), true).is_empty());
        // Flat points are not a share.
        let flat = destroys(&corpus.by_id[&90004], &vocab, Owner::default(), false);
        assert!(flat.iter().all(|r| r.flat && r.ceiling == Some(100.0)));
    }

    /// A hidden helper keeps the count; the skill a player sees reads it. The
    /// rule over the corpus: most hidden helpers that raise a counter have a
    /// visible skill of their champion that reads it, by id or by name.
    #[test]
    fn a_hidden_helpers_counter_is_read_by_a_visible_skill() {
        let (corpus, vocab) = (corpus(), vocab());
        // Sulfurous Breath: the hits are counted by 105105, read by the passive.
        let helper = &corpus.by_id[&105105];
        let passive = &corpus.by_id[&105104];
        assert!(!helper.visible && passive.visible);
        let rule = counters(helper, &vocab, Owner::default());
        assert_eq!(rule.iter().map(|r| (r.counter_id, r.limit)).collect::<Vec<_>>(), [(1, 20.0)]);
        let names = counter_names(helper, &vocab);
        assert!(reads_counter(passive, &vocab, 1, &names));
        assert!(!reads_counter(&corpus.by_id[&105101], &vocab, 1, &names));
        // Over the corpus, a champion's skills share the id but its last two
        // digits — here only to find her kit, the app reads the unit's own.
        // A grant (a gemstone, a blessing) has no kit and keeps its own tile.
        let (mut kept, mut untied) = (0, Vec::new());
        for s in corpus.by_id.values().filter(|s| !s.visible) {
            let kin: Vec<&SkillDef> = corpus
                .by_id
                .values()
                .filter(|k| k.visible && k.id / 100 == s.id / 100 && k.id != s.id)
                .collect();
            let names = counter_names(s, &vocab);
            for r in counters(s, &vocab, Owner { grant_level: Some(1.0), awakening: Some(1.0) }) {
                if kin.is_empty() {
                    continue;
                }
                kept += 1;
                if !kin.iter().any(|k| reads_counter(k, &vocab, r.counter_id, &names)) {
                    untied.push(s.id);
                }
            }
        }
        assert!(kept >= 25 && untied.len() <= 3, "{} of {kept} untied: {untied:?}", untied.len());
    }

    #[test]
    fn a_counter_grows_a_stat_by_a_share_or_by_points() {
        let (corpus, vocab) = (corpus(), vocab());
        let grow = |id: i64, names: &BTreeMap<String, i64>| {
            grows(&corpus.by_id[&id], &vocab, Owner::default(), names)
        };
        let names = counter_names(&corpus.by_id[&105105], &vocab);
        // Sulfurous Breath: 5% of the base HP a hit, up to 100%.
        assert_eq!(
            grow(105104, &names),
            [GrowRule {
                stat: "Health".into(),
                counter_id: 1,
                per: 0.05,
                flat: false,
                ceiling: Some(1.0)
            }]
        );
        // Energy Expansion keeps its counter under the game's name for it.
        let stone = counter_names(&corpus.by_id[&4000025], &vocab);
        let r = grow(4000025, &stone);
        assert_eq!(r.len(), 1);
        assert_eq!((r[0].counter_id, r[0].flat), (-204, false));
        assert!((r[0].per - 0.01).abs() < 1e-9 && (r[0].ceiling.unwrap() - 0.1).abs() < 1e-9);
        // Without the name the counter is not known, and nothing is read.
        assert!(grow(4000025, &BTreeMap::new()).is_empty());
        // Built For Speed: flat points, its ceiling in points.
        let speed = grow(78504, &BTreeMap::new());
        assert_eq!((speed[0].per, speed[0].flat, speed[0].ceiling), (5.0, true, Some(100.0)));
        // A destroyer grows nothing.
        assert!(grow(600040, &BTreeMap::new()).is_empty());
    }
}
