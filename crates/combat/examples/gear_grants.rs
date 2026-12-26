//! Gear-scaled grants — every mastery, blessing and relic grant whose score
//! effect reads the OWNER's own gear stats, and what the optimizer's
//! per-build readings make of it. Masteries and relic grants are the SSOT's
//! `battle.skillKit` id windows; blessings the 600xxx window the optimizer
//! reads them from.
//!
//!   cargo run -p combat --example gear_grants [-- --all]
//!
//! A grant is listed when one of its effects of a scored kind (damage
//! multiplier, DEF modifier, ignore-DEF modifier, finished-hit change, flat
//! damage, a stat change or a buff) reads one of her stats — `ATK DEF HP SPD
//! ACC RES`, their `B_*` twins, `CUR_HP` or her shields — in its condition
//! or formula. Each line then says how the build reaches it:
//!
//! - `GATE`  a stat comparison the optimizer turns on per build
//!   (`combat::damage::gated_grant_reading`);
//! - `RIDER` flat damage scored as a linear term of the build's stats
//!   (`rider_form`);
//! - `SHARE` a stat grant scored as a share of the build's own total
//!   (`stat_line_forms`);
//! - `--`    read once on the gearless sheet (a heal, a revive, a shield, a
//!   counter trigger — or a shape no reading handles yet).
//!
//! The count of `--` lines is the measure of what is still left; `--all`
//! also prints the effect formulas behind each line. Run it after a corpus
//! refresh or a change to the grant readings.

use combat::damage::{
    gated_grant_reading, rider_form, stat_line_forms, stat_reading, Corpus, SkillDef,
};
use combat::expr::Expr;
use combat::profile::{gear_axis, AXIS_LABELS as AXIS};
use combat::vocab::Vocab;
use combat::{BattleCtx, Slot, UnitCtx};
use std::collections::BTreeSet;

const SURFACE: &str = include_str!("../../../shared/game-surface.json");
const CORPUS: &str = include_str!("../../../docs/reference/data/skill-formulas.json");

/// Whether a formula reads one of the owner's own stats.
fn reads_own_stat(src: &str, vocab: &Vocab) -> bool {
    let Ok(e) = Expr::parse_lenient(src) else { return false };
    let mut names = BTreeSet::new();
    e.free_names(&mut names);
    names.iter().any(|n| {
        matches!(
            vocab.lookup(n),
            Some((slot, false))
                if gear_axis(slot).is_some() || matches!(slot, Slot::CurHp | Slot::ShieldsSum)
        )
    })
}

fn main() {
    let all = std::env::args().any(|a| a == "--all");
    let surface: serde_json::Value = serde_json::from_str(SURFACE).unwrap();
    let vocab: Vocab = serde_json::from_value(surface["battle"]["formula"].clone()).unwrap();
    let corpus = Corpus::from_json(CORPUS).unwrap();
    let scored: Vec<&str> = [
        Some(vocab.damage_kind.as_str()),
        Some(vocab.damage_mul_kind.as_str()),
        Some(vocab.defence_mod_kind.as_str()),
        vocab.ignore_defence_mod_kind.as_deref(),
        vocab.calculated_damage.as_ref().map(|c| c.kind.as_str()),
        vocab.change_stats.as_ref().map(|c| c.kind.as_str()),
        // A buff a grant applies to its owner can carry a stat-scaled value
        // (a shield's share of HP) — the same effect kind as a set's shield.
        vocab.set_shield.as_ref().map(|c| c.kind.as_str()),
    ]
    .into_iter()
    .flatten()
    .collect();

    // The SSOT's windows: masteries closed, relic and blessing grants half-open.
    let window = |key: &str| {
        let w = &surface["battle"]["skillKit"][key];
        (w[0].as_i64().unwrap(), w[1].as_i64().unwrap())
    };
    let (mastery, relic, blessing) =
        (window("masteryIdRange"), window("relicIdRange"), window("blessingIdRange"));
    let is_relic = |id: i64| (relic.0..relic.1).contains(&id);
    let in_scope = |id: i64| {
        (mastery.0..=mastery.1).contains(&id)
            || is_relic(id)
            || (blessing.0..blessing.1).contains(&id)
    };
    let mut skills: Vec<&SkillDef> = corpus.by_id.values().filter(|s| in_scope(s.id)).collect();
    skills.sort_by_key(|s| s.id);

    let battle = BattleCtx { max_stamina: 100.0, ..BattleCtx::default() };
    // A plausible gearless sheet with HP lost (an HP-scaled grant opens) and
    // an enemy far above her, so a comparison with the enemy has a side to
    // be on.
    let attacker = UnitCtx {
        max_hp: 15_000.0,
        cur_hp: 9_000.0,
        base_max_hp: 15_000.0,
        defence: 1_000.0,
        base_defence: 1_000.0,
        attack: 1_000.0,
        base_attack: 1_000.0,
        resistance: 200.0,
        accuracy: 200.0,
        speed: 100.0,
        double_ascend: 6.0,
        effects: Some(BTreeSet::new()),
        shield_frac: Some(0.0),
        ..Default::default()
    };
    let target = UnitCtx {
        max_hp: 100_000.0,
        cur_hp: 100_000.0,
        attack: 1_500.0,
        base_attack: 1_500.0,
        defence: 1_500.0,
        base_defence: 1_500.0,
        effects: Some(BTreeSet::new()),
        ..Default::default()
    };

    let (mut handled, mut left) = (0, 0);
    for skill in skills {
        let hits: Vec<_> = skill
            .effects
            .iter()
            .filter(|e| scored.contains(&e.kind.as_str()))
            .filter(|e| {
                e.condition.as_deref().is_some_and(|c| reads_own_stat(c, &vocab))
                    || e.mult.as_deref().is_some_and(|m| reads_own_stat(m, &vocab))
            })
            .collect();
        if hits.is_empty() {
            continue;
        }
        let id = skill.id;
        // A relic grant at its top level; nothing else has a level ladder.
        let level = if is_relic(id) { 6.0 } else { 1.0 };
        let g = gated_grant_reading(&corpus, &vocab, id, false, &attacker, &target, &battle, level);
        let rider = rider_form(&corpus, &vocab, id, false, &attacker, &target, &battle, level);
        let shares = stat_line_forms(&corpus, &vocab, id, &attacker, &target, &battle, level);
        let (lines, _) = stat_reading(&corpus, &vocab, id, &attacker, &target, &battle, level);
        let mut how = Vec::new();
        for gate in &g.gates {
            how.push(format!(
                "GATE {} {}{} {:.0} → ig {:.3} dmul {:.3} taken {:.3}",
                AXIS[gate.axis],
                if gate.above { ">" } else { "<" },
                if gate.strict { "" } else { "=" },
                gate.threshold,
                gate.ig,
                gate.dmul,
                gate.taken,
            ));
        }
        if let Some(r) = rider {
            let terms: Vec<String> = (0..6)
                .filter(|&s| r.coeff[s] != 0.0)
                .map(|s| format!("{:.3}×{}", r.coeff[s], AXIS[s]))
                .collect();
            // `+ 0.0` prints a fitted -0 as 0.
            how.push(format!("RIDER {:.0} + {}", r.c0 + 0.0, terms.join(" + ")));
        }
        for share in shares.iter().filter(|s| s.form.scales()) {
            let f = &share.form;
            let terms: Vec<String> = (0..6)
                .filter(|&s| f.coeff[s] != 0.0)
                .map(|s| format!("{:.4}×{}", f.coeff[s], AXIS[s]))
                .collect();
            // A per-unit form is one unit's worth — the optimizer reads its
            // one reading, not a share.
            let unit = if share.per_unit.is_empty() {
                String::new()
            } else {
                format!(" (per {})", share.per_unit.join(", "))
            };
            how.push(format!(
                "SHARE {} = {:.1} + {}{unit}",
                share.stat,
                f.c0 + 0.0,
                terms.join(" + ")
            ));
        }
        let done = !how.is_empty();
        if done {
            handled += 1;
        } else {
            left += 1;
            let kinds: BTreeSet<&str> = hits.iter().map(|e| e.kind.as_str()).collect();
            how.push(format!(
                "-- ({kinds:?}; one reading: ig {:.3} dmul {:.3} rider {:.0} taken {:.3} stats {lines:?})",
                g.base.ig, g.base.dmul, g.base.rider, g.base.taken,
            ));
        }
        println!("{id:>8}  {}", how.join("  |  "));
        if all {
            for e in hits {
                println!(
                    "            {} c: {} m: {}",
                    e.kind,
                    e.condition.as_deref().unwrap_or("-"),
                    e.mult.as_deref().unwrap_or("-")
                );
            }
        }
    }
    println!("\n{handled} grants scored per build, {left} read once on the gearless sheet");
}
