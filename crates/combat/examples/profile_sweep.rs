//! Corpus-wide damage-profile sweep: compiles EVERY damaging active skill any
//! champion's kit carries (hero-affinities.json `kit` = the game's own
//! AllSkillTypeIds, both metamorph forms) exactly the way the optimizer's
//! skill picker does, and reports which skills can't be scored and WHY —
//! blocker tokens ranked by how many skills/champions they hold hostage.
//!
//! Run after vocabulary/evaluator changes (or a corpus refresh) to measure
//! coverage:
//!
//! ```text
//! cargo run -p combat --example profile_sweep --release
//! cargo run -p combat --example profile_sweep --release -- --list nonlinear
//! cargo run -p combat --example profile_sweep --release -- --scenario
//! ```
//!
//! `--scenario` measures what the app sees once a Scenario is set: a known
//! non-boss enemy and both sides' effect picks known (empty).
//!
//! `--list <bucket>` additionally prints every skill in one bucket
//! (`nonlinear`, `nonmono`, `none`, `zero`, `partial`, `missing`).
//!
//! The attacker/enemy context mirrors the app's compile (full HP, level-60
//! sheet, boss flags unknown, affinity-neutral, 5v5 board) — numbers differ
//! per real champion, but RESOLVABILITY (what this sweep measures) does not.

use combat::damage::{BattleCtx, Corpus, UnitCtx};
use combat::profile::{damage_profile, Unscoreable};
use combat::vocab::Vocab;
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet, HashMap};

const SKILL_CORPUS: &str = include_str!("../../../docs/reference/data/skill-formulas.json");
const HERO_CORPUS: &str = include_str!("../../../docs/reference/data/hero-affinities.json");
const SURFACE: &str = include_str!("../../../shared/game-surface.json");

#[derive(Deserialize)]
struct HeroFile {
    heroes: Vec<HeroRow>,
}

#[derive(Deserialize)]
struct HeroRow {
    id: i64,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    rarity: Option<String>,
    #[serde(default)]
    kit: Vec<i64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
enum Bucket {
    Exact,
    Partial,
    NoneResolved,
    NonLinear,
    NonMonotone,
    Zero,
    /// Fixed damage only — no gear moves it (honest, nothing to rank).
    Same,
    Missing,
}

impl Bucket {
    fn label(self) -> &'static str {
        match self {
            Bucket::Exact => "exact",
            Bucket::Partial => "partial (floor scored, something missing)",
            Bucket::NoneResolved => "none (no damage computable)",
            Bucket::NonLinear => "nonlinear (search can't rank exactly)",
            Bucket::NonMonotone => "nonmono (damage sinks as a stat grows)",
            Bucket::Zero => "zero (reads as zero vs this enemy)",
            Bucket::Same => "same (fixed damage — the same for every build)",
            Bucket::Missing => "missing (kit id not in skill corpus)",
        }
    }
    fn from_arg(s: &str) -> Option<Bucket> {
        Some(match s {
            "nonlinear" => Bucket::NonLinear,
            "nonmono" => Bucket::NonMonotone,
            "none" => Bucket::NoneResolved,
            "zero" => Bucket::Zero,
            "same" => Bucket::Same,
            "partial" => Bucket::Partial,
            "missing" => Bucket::Missing,
            _ => return None,
        })
    }
}

/// Formula → shape key: numeric literals collapse to `#` so `4.65*ATK` and
/// `2.2*ATK` tally as one shape.
fn shape(formula: &str) -> String {
    let mut out = String::with_capacity(formula.len());
    let mut in_num = false;
    let mut prev_ident = false;
    for c in formula.chars() {
        let is_num_char = c.is_ascii_digit() || (in_num && c == '.');
        if is_num_char && !prev_ident {
            if !in_num {
                out.push('#');
                in_num = true;
            }
            continue;
        }
        in_num = false;
        prev_ident = c.is_ascii_alphanumeric() || c == '_';
        out.push(c);
    }
    out
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    // `--scenario`: the context a configured Scenario hands the app — the
    // enemy is a known non-boss, and both sides carry exactly the picked
    // effects (none), so an effect gate reads false instead of unknown.
    let scenario = args.iter().any(|a| a == "--scenario");
    let list_bucket = {
        args.iter()
            .position(|a| a == "--list")
            .and_then(|i| args.get(i + 1))
            .map(|s| Bucket::from_arg(s).unwrap_or_else(|| panic!("unknown bucket `{s}`")))
    };

    let corpus = Corpus::from_json(SKILL_CORPUS).expect("skill corpus");
    let heroes: HeroFile = serde_json::from_str(HERO_CORPUS).expect("hero corpus");
    let surface: serde_json::Value = serde_json::from_str(SURFACE).expect("surface");
    let vocab: Vocab = serde_json::from_value(surface["battle"]["formula"].clone()).expect("vocab");

    // Mirrors the app's compile context (pool.rs attacker_unit/enemy_unit/
    // default_battle): a level-60 sheet at full HP, unknown boss flags.
    let attacker = UnitCtx {
        attack: 2000.0,
        defence: 1200.0,
        max_hp: 25_000.0,
        cur_hp: 25_000.0,
        speed: 110.0,
        accuracy: 120.0,
        resistance: 60.0,
        // B_* = pre-buff sheet (incl. gear) — out of battle, the totals.
        base_attack: 2000.0,
        base_defence: 1200.0,
        base_max_hp: 25_000.0,
        crit_chance: 0.5,
        crit_damage: 1.0,
        level: 60.0,
        // The compile pins the Battle tab's shield knob (default 0).
        shield_frac: Some(0.0),
        effects: scenario.then(Default::default),
        ..Default::default()
    };
    let target = UnitCtx {
        defence: 3000.0,
        max_hp: 250_000.0,
        cur_hp: 250_000.0,
        base_defence: 3000.0,
        base_max_hp: 250_000.0,
        level: 100.0,
        shield_frac: Some(0.0),
        is_boss: scenario.then_some(false),
        effects: scenario.then(Default::default),
        ..Default::default()
    };
    let max_stamina = surface["battle"]["combat"]["turnMeterMax"].as_f64().expect("turnMeterMax");
    let battle = BattleCtx {
        alive_allies: 5.0,
        dead_allies: 0.0,
        alive_enemies: 5.0,
        max_stamina,
        ..Default::default()
    };

    // skill id → champions carrying it (names for examples, count for weight).
    let mut carriers: HashMap<i64, Vec<&str>> = HashMap::new();
    // Champions' first damaging kit skill (the picker's A1 default).
    let mut default_pick: HashMap<i64, Vec<&str>> = HashMap::new();
    // skill id → a kit it sits in, for the skills it casts (SkillIndex).
    let mut kit_of: HashMap<i64, &Vec<i64>> = HashMap::new();
    for h in &heroes.heroes {
        let name = h.name.as_deref().unwrap_or("?");
        // Rows without rarity are NPC shells; rows without a kit can't fight.
        if h.rarity.is_none() || h.kit.is_empty() {
            continue;
        }
        let mut first_damaging = None;
        for &sid in &h.kit {
            let Some(s) = corpus.by_id.get(&sid) else {
                carriers.entry(sid).or_default().push(name);
                continue;
            };
            if !s.active || !s.effects.iter().any(|e| e.kind == vocab.damage_kind) {
                continue;
            }
            carriers.entry(sid).or_default().push(name);
            kit_of.entry(sid).or_insert(&h.kit);
            first_damaging.get_or_insert(sid);
        }
        if let Some(sid) = first_damaging {
            default_pick.entry(sid).or_default().push(name);
        }
        let _ = h.id;
    }

    let mut by_bucket: BTreeMap<Bucket, Vec<i64>> = BTreeMap::new();
    // token → (skills blocked via formula, via condition, example "skill (hero)")
    #[derive(Default)]
    struct TokenStat<'a> {
        formula_skills: usize,
        cond_skills: usize,
        champs: BTreeSet<&'a str>,
        example: String,
    }
    let mut tokens: BTreeMap<String, TokenStat> = BTreeMap::new();
    let mut shapes: BTreeMap<String, (usize, String)> = BTreeMap::new();
    let mut profiles: HashMap<i64, combat::DamageProfile> = HashMap::new();

    let mut skill_ids: Vec<i64> = carriers.keys().copied().collect();
    skill_ids.sort_unstable();
    for &sid in &skill_ids {
        let champs = &carriers[&sid];
        let Some(skill) = corpus.by_id.get(&sid) else {
            by_bucket.entry(Bucket::Missing).or_default().push(sid);
            continue;
        };
        // The kit skills it casts fold in, as the app's compile does.
        let kit: Vec<&combat::SkillDef> = kit_of
            .get(&sid)
            .map(|k| k.iter().filter_map(|id| corpus.by_id.get(id)).collect())
            .unwrap_or_default();
        let skill = &combat::damage::with_triggered_skills(skill, &kit, &vocab);
        let p = damage_profile(skill, &vocab, &attacker, &target, &battle, skill.max_level.max(1));
        let bucket = match (&p.linear, p.reason) {
            (Some(_), _) if p.partial => Bucket::Partial,
            (Some(_), _) => Bucket::Exact,
            (None, Some(Unscoreable::Fixed)) => Bucket::Same,
            (None, Some(Unscoreable::Sinks)) => Bucket::NonMonotone,
            (None, Some(Unscoreable::Nonlinear)) => Bucket::NonLinear,
            (None, Some(Unscoreable::Zero)) => Bucket::Zero,
            (None, Some(Unscoreable::Unresolved) | None) => Bucket::NoneResolved,
        };
        by_bucket.entry(bucket).or_default().push(sid);

        if bucket != Bucket::Exact {
            let example = format!(
                "{} #{sid} ({})",
                p.name.as_deref().unwrap_or("?"),
                champs.first().copied().unwrap_or("?")
            );
            for t in &p.unresolved_formula {
                let e = tokens.entry(t.clone()).or_default();
                e.formula_skills += 1;
                e.champs.extend(champs.iter().copied());
                if e.example.is_empty() {
                    e.example = example.clone();
                }
            }
            for t in &p.unresolved_condition {
                let e = tokens.entry(t.clone()).or_default();
                e.cond_skills += 1;
                e.champs.extend(champs.iter().copied());
                if e.example.is_empty() {
                    e.example = example.clone();
                }
            }
            if matches!(bucket, Bucket::NonLinear | Bucket::NonMonotone) {
                for f in &p.formulas {
                    let s = shapes.entry(shape(f)).or_insert_with(|| (0, example.clone()));
                    s.0 += 1;
                }
            }
        }
        profiles.insert(sid, p);
    }

    // ---------------- report ----------------
    let total: usize = by_bucket.values().map(Vec::len).sum();
    let n = |b: Bucket| by_bucket.get(&b).map_or(0, Vec::len);
    println!("== damage-profile sweep over champion kits ==");
    println!(
        "{} champions, {} distinct damaging active kit skills\n",
        heroes.heroes.iter().filter(|h| h.rarity.is_some() && !h.kit.is_empty()).count(),
        total
    );
    for (b, ids) in &by_bucket {
        let champs: BTreeSet<&str> =
            ids.iter().flat_map(|id| carriers[id].iter().copied()).collect();
        let defaults: usize = ids.iter().filter_map(|id| default_pick.get(id)).map(Vec::len).sum();
        println!(
            "{:>5}  ({:4.1}%)  {}  [{} champs touched, {} champs' default A1]",
            ids.len(),
            100.0 * ids.len() as f64 / total.max(1) as f64,
            b.label(),
            champs.len(),
            defaults
        );
    }
    let scoreable = n(Bucket::Exact) + n(Bucket::Partial);
    println!(
        "\nscoreable: {} / {} ({:.1}%)\n",
        scoreable,
        total,
        100.0 * scoreable as f64 / total.max(1) as f64
    );

    println!("== blocker tokens (skills where the token stops a damage number) ==");
    println!("{:<52} {:>7} {:>7} {:>7}  example", "token", "formula", "cond", "champs");
    let mut tok: Vec<(&String, &TokenStat)> = tokens.iter().collect();
    tok.sort_by_key(|(_, s)| std::cmp::Reverse(s.formula_skills * 2 + s.cond_skills));
    for (t, s) in tok.iter().take(40) {
        println!(
            "{:<52} {:>7} {:>7} {:>7}  {}",
            t,
            s.formula_skills,
            s.cond_skills,
            s.champs.len(),
            s.example
        );
    }

    println!("\n== non-linear / non-monotone formula shapes ==");
    let mut sh: Vec<(&String, &(usize, String))> = shapes.iter().collect();
    sh.sort_by_key(|(_, (c, _))| std::cmp::Reverse(*c));
    for (s, (c, ex)) in sh.iter().take(30) {
        println!("{c:>5}  {s}   e.g. {ex}");
    }

    if let Some(b) = list_bucket {
        println!("\n== bucket list: {} ==", b.label());
        for sid in by_bucket.get(&b).cloned().unwrap_or_default() {
            let champs = carriers[&sid].join(", ");
            match profiles.get(&sid) {
                Some(p) => {
                    println!(
                        "#{sid} {:<28} [{}]\n    formulas: {}\n    blocked: mult {:?} cond {:?}",
                        p.name.as_deref().unwrap_or("?"),
                        champs,
                        p.formulas.join(" | "),
                        p.unresolved_formula,
                        p.unresolved_condition,
                    );
                }
                None => println!("#{sid} (not in corpus) [{champs}]"),
            }
        }
    }
}
