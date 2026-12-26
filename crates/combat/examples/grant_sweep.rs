//! Grant sweep — how the damage reading scores EVERY blessing (600xxx),
//! relic (relics.json `skillIds`) and gemstone (relics.json `stones[]
//! .skillIds`) grant, at awakening rank 6 / relic skill level 6 (a gemstone
//! has no level: 1), for a single-target cast.
//!
//!   cargo run -p combat --example grant_sweep [-- --all]
//!
//! Prints one line per grant that the fight scores BADLY: a channel read per
//! unit (no limit found), tokens left unresolved, or nothing scored at all —
//! with the effect kinds the grant carries, so a grant whose value is
//! something the damage/eHP reading never looks at (a heal, a shield, a
//! turn-meter fill) shows what it IS. `--all` prints the well-read ones too.
//! Run after a corpus refresh or a change to the grant reading.

use combat::damage::{grant_reading, stat_reading, Corpus};
use combat::vocab::Vocab;
use combat::{BattleCtx, UnitCtx};
use std::collections::BTreeSet;

const SURFACE: &str = include_str!("../../../shared/game-surface.json");
const CORPUS: &str = include_str!("../../../docs/reference/data/skill-formulas.json");
const RELICS: &str = include_str!("../../../docs/reference/data/relics.json");

fn main() {
    let all = std::env::args().any(|a| a == "--all");
    let surface: serde_json::Value = serde_json::from_str(SURFACE).unwrap();
    let vocab: Vocab = serde_json::from_value(surface["battle"]["formula"].clone()).unwrap();
    let corpus = Corpus::from_json(CORPUS).unwrap();
    let w = &surface["battle"]["skillKit"]["blessingIdRange"];
    let blessing = (w[0].as_i64().unwrap(), w[1].as_i64().unwrap());
    let relics: serde_json::Value = serde_json::from_str(RELICS).unwrap();

    let mut ids: Vec<(i64, String, f64)> = corpus
        .by_id
        .values()
        .filter(|s| (blessing.0..blessing.1).contains(&s.id))
        .map(|s| (s.id, format!("blessing {}", s.name.clone().unwrap_or_default()), 6.0))
        .collect();
    for (list, what, level) in [("relics", "relic", 6.0), ("stones", "gemstone", 1.0)] {
        for r in relics[list].as_array().into_iter().flatten() {
            for id in r["skillIds"].as_array().into_iter().flatten().filter_map(|v| v.as_i64()) {
                ids.push((id, format!("{what} {}", r["name"].as_str().unwrap_or("")), level));
            }
        }
    }
    ids.sort_by_key(|(id, _, _)| *id);

    let battle = BattleCtx { max_stamina: 100.0, ..BattleCtx::default() };
    // A plausible sheet, so a stat grant (a share of B_DEF, B_RES, ...)
    // reads as points.
    let attacker = UnitCtx {
        max_hp: 15_000.0,
        cur_hp: 15_000.0,
        base_max_hp: 15_000.0,
        defence: 1_000.0,
        base_defence: 1_000.0,
        attack: 1_000.0,
        base_attack: 1_000.0,
        resistance: 200.0,
        accuracy: 200.0,
        speed: 100.0,
        double_ascend: 6.0,
        ..Default::default()
    };
    let target = UnitCtx { max_hp: 100_000.0, cur_hp: 100_000.0, ..Default::default() };
    let scored = [&vocab.damage_kind, &vocab.damage_mul_kind, &vocab.defence_mod_kind];

    for (id, who, level) in ids {
        let Some(skill) = corpus.by_id.get(&id) else {
            println!("{id:>8}  {who}: NOT IN CORPUS");
            continue;
        };
        let r = grant_reading(&corpus, &vocab, id, false, &attacker, &target, &battle, level);
        let (stats, stat_units) =
            stat_reading(&corpus, &vocab, id, &attacker, &target, &battle, level);
        let nothing =
            r.ig == 0.0 && r.dmul == 0.0 && r.rider == 0.0 && r.taken == 0.0 && stats.is_empty();
        let bad = nothing || !r.per_unit.is_empty() || !r.unresolved.is_empty();
        if !bad && !all {
            continue;
        }
        let kinds: BTreeSet<&str> = skill
            .effects
            .iter()
            .map(|e| e.kind.as_str())
            .filter(|k| !scored.iter().any(|s| s.as_str() == *k))
            .collect();
        println!(
            "{id:>8}  {who}: ig {:.3} dmul {:.3} rider {:.0} taken {:.3} cut {:.3}{}{}{} stats {:?}{}  other kinds: {:?}",
            r.ig,
            r.dmul,
            r.rider,
            r.taken,
            r.ig_cut,
            if r.active { "" } else { " (when it applies)" },
            if r.per_unit.is_empty() { String::new() } else { format!(" PER {:?}", r.per_unit) },
            if r.unresolved.is_empty() {
                String::new()
            } else {
                format!(" UNRESOLVED {:?}", r.unresolved)
            },
            stats,
            if stat_units.is_empty() { String::new() } else { format!(" PER {stat_units:?}") },
            kinds,
        );
    }
}
