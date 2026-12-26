//! The damage pipeline: distilled skill record + attacker/target stat blocks →
//! per-effect and per-skill min–max damage.
//!
//! Model (docs/reference/data/damage-formula.md — see "The full modifier
//! chain" there for the factors this pipeline does and doesn't cover yet):
//!
//! ```text
//! base   = MultiplierFormula(stats…)          // the stat is INSIDE the formula
//! base  *= hits (effect Count) × book damage bonus (1 + Σ per-level "Damage +x%")
//! min    = base × mitigation(target DEF × (1 − attacker Ignore DEF))
//! max    = base × (1 + attacker C.DMG) × mitigation(…)
//! ```
//!
//! Mitigation reuses the observation-verified eHP curve (SSOT `battle.combat`):
//! `mult = 1 − max·(1 − e^(−factor·DEF_eff/divisor))`. Assumption documented in
//! the reference doc: enemy-max-HP damage (`TRG_HP` formulas) runs through the
//! same curve; verify against a live hit when the corpus analysis lands.
//!
//! Affinity, masteries, and Weaken-style debuff amplifiers are NOT folded in
//! yet — estimates are affinity-neutral sheet numbers. Anything the evaluation
//! context can't resolve marks the effect (and the skill total) as partial.

use crate::expr::{Expr, Resolver};
use crate::vocab::{Slot, Vocab};
use serde::{Deserialize, Serialize};
use std::cell::RefCell;
use std::collections::{BTreeSet, HashMap};

// ------------------------------- corpus model -------------------------------

/// One skill from the distilled corpus (docs/reference/data/skill-formulas.json,
/// OUR schema — produced by scripts/dump-skills.mjs from the raw /skill-types
/// dump; game field names never reach this crate).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillDef {
    pub id: i64,
    #[serde(default)]
    pub name: Option<String>,
    /// Localized skill description (corpus `description`; placeholder text
    /// for skills the dump's language pack hadn't localized).
    #[serde(default)]
    pub description: Option<String>,
    /// True for Active-group skills (the castable kit).
    #[serde(default)]
    pub active: bool,
    /// False for a skill the game keeps off the champion screen (corpus
    /// `visible`, from `SkillType.Visibility`): a hidden helper such as the
    /// counterattack Taras fires when Marichka is hit. Still a skill for
    /// every engine purpose — only kit LISTINGS a player reads filter on it.
    /// Absent in older corpora and hand-built tests, which reads as visible.
    #[serde(default = "default_true")]
    pub visible: bool,
    /// The skill's own cast-target token (corpus `targets`, from
    /// `SkillType.Targets`: `AliveEnemies`, `AliveAllies`, `Producer`, …).
    /// Absent on ~1,700 skills, mostly passives.
    #[serde(default)]
    pub targets: Option<String>,
    #[serde(default)]
    pub cooldown: i64,
    #[serde(default)]
    pub max_level: i64,
    /// Per-book-level bonuses, in order (first entry = skill level 2).
    #[serde(default)]
    pub books: Vec<Book>,
    #[serde(default)]
    pub effects: Vec<EffectDef>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Book {
    /// The game's SkillBonusType name (corpus `type`: Attack, EffectChance,
    /// CooltimeTurn, …) — what the UI labels the level with, through the
    /// captured label table (skill-books.json). None on hand-built tests.
    #[serde(default, rename = "type", skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    /// True when this entry raises skill damage (in-game "Damage +x%").
    pub damage: bool,
    pub value: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectDef {
    pub id: i64,
    /// `EffectType.KindId` string ("Damage", "Heal", "Stun", …).
    pub kind: String,
    #[serde(default)]
    pub condition: Option<String>,
    #[serde(default)]
    pub chance: Option<f64>,
    /// Hit count (multi-hit skills repeat the formula).
    #[serde(default = "one")]
    pub count: i64,
    #[serde(default)]
    pub mult: Option<String>,
    #[serde(default)]
    pub target_type: Option<String>,
    /// The effect's raw parameter blocks as dumped (`…Params`, `Relation`,
    /// `ValueRange`) — read by field names the SSOT provides (the ramp
    /// ceiling, `Vocab::value_range`); everything else rides along unread.
    #[serde(default)]
    pub params: Option<serde_json::Value>,
}

impl EffectDef {
    /// The ramp ceiling formula (max for a growing multiplier, min for a
    /// shrinking one), if the effect carries one.
    fn cap_formulas(&self, v: &Vocab) -> Vec<&str> {
        let (Some(p), Some(f)) = (&self.params, &v.value_range) else { return Vec::new() };
        let Some(range) = p.get(&f.container) else { return Vec::new() };
        [&f.max, &f.min]
            .into_iter()
            .filter_map(|k| range.get(k).and_then(serde_json::Value::as_str))
            .collect()
    }

    /// Whether the effect can touch a skill's hit: its relation fires on the
    /// damage kind, or names no event kinds at all. Barbed Defense (reflected
    /// damage), Lethal Dose (poison ticks) and Hunker Down (bombs) amplify
    /// another kind of damage and leave a cast, and a hit on her, alone.
    fn fires_on_hits(&self, v: &Vocab) -> bool {
        let (Some(p), Some(f)) = (&self.params, &v.relation_kinds) else { return true };
        let Some(kinds) = p.get(&f.container).and_then(|r| r.get(&f.kinds)) else { return true };
        let Some(kinds) = kinds.as_array().filter(|k| !k.is_empty()) else { return true };
        kinds.iter().any(|k| k.as_str() == Some(v.damage_kind.as_str()))
    }

    /// The ValueRange MAX formula alone, if the effect states one.
    fn cap_max(&self, v: &Vocab) -> Option<&str> {
        let f = v.value_range.as_ref()?;
        self.params.as_ref()?.get(&f.container)?.get(&f.max)?.as_str()
    }
}

fn one() -> i64 {
    1
}

/// The whole distilled corpus, indexed by skill type id.
pub struct Corpus {
    pub by_id: HashMap<i64, SkillDef>,
}

impl Corpus {
    pub fn from_json(json: &str) -> Result<Self, serde_json::Error> {
        #[derive(Deserialize)]
        struct File {
            skills: Vec<SkillDef>,
        }
        let f: File = serde_json::from_str(json)?;
        Ok(Corpus { by_id: f.skills.into_iter().map(|s| (s.id, s)).collect() })
    }

    /// A hero's kit by the game's OWN list (`HeroType.AllSkillTypeIds`, the
    /// corpus's per-variant `kit`): the skills named, in the order named —
    /// which is the in-game A1/A2/… order — dropping an id the corpus does
    /// not know. The exact answer; [`full_kit`] is the arithmetic fallback.
    pub fn kit_by_ids(&self, ids: &[i64]) -> Vec<&SkillDef> {
        ids.iter().filter_map(|id| self.by_id.get(id)).collect()
    }

    /// A hero's castable kit by id arithmetic (the SSOT `battle.skillKit`
    /// rule): active skills whose id maps onto the hero key, in id order.
    /// A FALLBACK for a type the hero corpus does not list: the rule
    /// over-collects wherever an ascension swaps a skill for an upgraded
    /// twin (Kael 1510 casts 15102, Kael 1513+ casts 15104 — the rule
    /// lists both), so the exact kit is preferred.
    pub fn kit(&self, type_id: i64, hero_id_divisor: i64, skill_id_divisor: i64) -> Vec<&SkillDef> {
        self.full_kit(type_id, hero_id_divisor, skill_id_divisor)
            .into_iter()
            .filter(|s| s.active)
            .collect()
    }

    /// The hero's WHOLE book — [`kit`] plus the passives, same id order.
    /// The skill picker lists these: a passive is never castable, so it can
    /// never be scored, but the player still knows it as part of the kit and
    /// looks for it there (its row explains itself instead of being absent).
    pub fn full_kit(
        &self,
        type_id: i64,
        hero_id_divisor: i64,
        skill_id_divisor: i64,
    ) -> Vec<&SkillDef> {
        let hero_key = type_id / hero_id_divisor.max(1);
        let mut skills: Vec<&SkillDef> =
            self.by_id.values().filter(|s| s.id / skill_id_divisor.max(1) == hero_key).collect();
        skills.sort_by_key(|s| s.id);
        skills
    }
}

/// A skill id's body and base id. A Mythical's second-form id is her
/// first-form id wearing `digit` in front — one digit longer than the five-
/// or six-digit first-form id (a three- or four-digit hero key × 100 + slot),
/// so Alaz 86301 ↔ 886301 and Sabrael 104204 ↔ 8104204 (SSOT
/// `battle.skillKit._metamorphComment`). `(1, id)` for any other id: a
/// five-digit id is always a first body, and a seven-digit Chimera id leads
/// with its form, 1 to 4.
pub fn metamorph_split(digit: i64, skill_id: i64) -> (u32, i64) {
    let digits = skill_id.checked_ilog10().map_or(0, |d| d + 1);
    if !(6..=7).contains(&digits) {
        return (1, skill_id);
    }
    let lead = 10_i64.pow(digits - 1);
    if skill_id / lead == digit {
        (2, skill_id - digit * lead)
    } else {
        (1, skill_id)
    }
}

/// The second body's synthetic TYPE id for a champion the corpus does not
/// know: her hero key wearing `digit`, over her own variant digit — Sabrael
/// 10426 (key 1042) → 810426, whose kit ids 81042xx [`Corpus::full_kit`]
/// then finds.
pub fn metamorph_type(digit: i64, hero_id_divisor: i64, type_id: i64) -> i64 {
    let div = hero_id_divisor.max(1);
    let key = type_id / div;
    let digits = key.checked_ilog10().map_or(0, |d| d + 1);
    (digit * 10_i64.pow(digits) + key) * div + type_id % div
}

/// Whether a skill's damage is an AoE cast (grant conditions branch on it —
/// the same test [`estimate_skill_with_grants`] applies).
pub fn skill_is_aoe(skill: &SkillDef, vocab: &Vocab) -> bool {
    skill.effects.iter().any(|e| {
        e.kind == vocab.damage_kind && e.target_type.as_deref() == Some(&vocab.aoe_target_type)
    })
}

/// Damage-relevant modifiers a SET-GRANT skill contributes to a direct cast
/// under the pinned relation reading (attacker-produced, enemy target, FULL
/// HP): (ignore-DEF fraction, damage-multiplier delta ≥ 0). This runs the
/// grant through the SAME amplifier collector the battle estimates use —
/// conditions evaluate for real, so Monster-Hunter-style AoE-only grants
/// count exactly when `is_aoe`, defensive grants (owner-is-target) drop
/// out, and a constant modifier applies ONCE however many copies exist
/// (the engine de-duplicates same-skill grants; `sameSkillCount` formulas
/// scale by `copies`). Anything unresolvable contributes 0 — a floor.
pub fn set_skill_mods(
    corpus: &Corpus,
    vocab: &Vocab,
    skill_id: i64,
    copies: f64,
    is_aoe: bool,
    // The fight the set is worn in — the Scenario's own units and counts in
    // a damage compile, read through [`scenario_only`] like every grant (the
    // wearer's HP at cast for Zeal, the target's boss flag, HP and effects,
    // the buff/debuff counts, PvP). `None` = a full-HP stand-in fight, where
    // only "does this set do anything" is asked.
    fight: Option<(&UnitCtx, &UnitCtx, &BattleCtx)>,
) -> (f64, f64) {
    let Some(skill) = corpus.by_id.get(&skill_id) else {
        return (0.0, 0.0);
    };
    let stand_in = UnitCtx { max_hp: 1.0, cur_hp: 1.0, ..Default::default() };
    let default_battle = BattleCtx::default();
    let (attacker, target, battle) = match fight {
        Some((a, t, b)) => (scenario_only(a), scenario_only(t), b),
        None => (stand_in.clone(), stand_in, &default_battle),
    };
    let ctx = Ctx { vocab, attacker: &attacker, target: &target, battle, skill_level: 1.0 };
    let grants = [Grant { skill, level: 1.0, copies }];
    let amps = collect_amplifiers(&grants, &ctx, is_aoe);
    ((-amps.def_mod).max(0.0), (amps.dmg_mul - 1.0).max(0.0))
}

/// The damage-TAKEN cut a set skill gives its wearer — Stalwart's 30%
/// against AoE hits, Defiant's 15% per set — read with the relation flipped
/// (the enemy hits her) in the Scenario's fight, as [`set_skill_mods`] reads
/// the dealt side. Whether the enemy's hit is AoE is the board's
/// `enemy_hits_aoe`; unknown reads `is_aoe`, the scored cast's shape — the
/// rule her own grants follow ([`BattleCtx::enemy_hits_aoe`]). A fraction ≥ 0.
#[allow(clippy::too_many_arguments)]
pub fn set_skill_taken(
    corpus: &Corpus,
    vocab: &Vocab,
    skill_id: i64,
    copies: f64,
    is_aoe: bool,
    attacker: &UnitCtx,
    target: &UnitCtx,
    battle: &BattleCtx,
) -> f64 {
    let Some(skill) = corpus.by_id.get(&skill_id) else {
        return 0.0;
    };
    let (me, foe) = (scenario_only(attacker), scenario_only(target));
    let ctx = Ctx { vocab, attacker: &me, target: &foe, battle, skill_level: 1.0 };
    let grants = [Grant { skill, level: 1.0, copies }];
    let aoe = battle.enemy_hits_aoe.unwrap_or(is_aoe);
    let defensive = collect_amplifiers_as(&grants, &ctx, aoe, true);
    (1.0 - defensive.dmg_mul).max(0.0)
}

/// The skill with the damage of every kit skill it CASTS folded in (SSOT
/// `activateSkill`): each triggered damage effect is appended under both
/// conditions — the trigger's and its own — so a branch that hands the hit
/// to a hidden skill (Cut Wide Open → 63703) is read instead of reading as
/// zero. `kit` is the owner's kit in kit order (the SkillIndex it names).
/// One level deep: a triggered skill's own triggers are not followed.
pub fn with_triggered_skills(skill: &SkillDef, kit: &[&SkillDef], vocab: &Vocab) -> SkillDef {
    let mut out = skill.clone();
    let Some(names) = vocab.activate_skill.as_ref() else { return out };
    let join = |a: &Option<String>, b: &Option<String>| match (a, b) {
        (Some(a), Some(b)) => Some(format!("({a})&&({b})")),
        (Some(a), None) | (None, Some(a)) => Some(a.clone()),
        (None, None) => None,
    };
    for e in skill.effects.iter().filter(|e| e.kind == names.kind) {
        let Some(p) = e.params.as_ref().and_then(|p| p.get(&names.container)) else { continue };
        if p.get(&names.owner).and_then(|v| v.as_str()) != Some(names.owner_self.as_str()) {
            continue;
        }
        let Some(target) = p
            .get(&names.index)
            .and_then(|v| v.as_u64())
            .and_then(|i| kit.get(i as usize))
            .filter(|t| t.id != skill.id)
        else {
            continue;
        };
        for te in target.effects.iter().filter(|te| te.kind == vocab.damage_kind) {
            out.effects
                .push(EffectDef { condition: join(&e.condition, &te.condition), ..te.clone() });
        }
    }
    out
}

/// Whether a damage effect deals a FIXED amount (SSOT `fixedDamage`): it
/// ignores DEF and cannot crit, so no gear moves it.
pub fn is_fixed_damage(e: &EffectDef, vocab: &Vocab) -> bool {
    vocab.fixed_damage.as_ref().is_some_and(|f| {
        e.params
            .as_ref()
            .and_then(|p| p.get(&f.container)?.get(&f.field)?.as_bool())
            .unwrap_or(false)
    })
}

/// The shield a set skill places on its wearer, as a share of her HP —
/// the Divine sets' `B_HP × 0.15 × sameSkillCount` (SSOT `setShield`). Read
/// with a 1-HP wearer, so the multiplier IS the share. 0 = no shield.
pub fn set_skill_shield(corpus: &Corpus, vocab: &Vocab, skill_id: i64, copies: f64) -> f64 {
    let (Some(skill), Some(names)) = (corpus.by_id.get(&skill_id), vocab.set_shield.as_ref())
    else {
        return 0.0;
    };
    let unit = UnitCtx { max_hp: 1.0, cur_hp: 1.0, base_max_hp: 1.0, ..Default::default() };
    let battle = BattleCtx::default();
    let ctx = Ctx { vocab, attacker: &unit, target: &unit, battle: &battle, skill_level: 1.0 };
    let gctx = GrantCtx {
        base: &ctx,
        grant_level: 1.0,
        grant_copies: copies,
        is_aoe: 0.0,
        defensive: false,
    };
    let places_shield = |e: &EffectDef| {
        e.kind == names.kind
            && e.params
                .as_ref()
                .and_then(|p| p.get(&names.container)?.get(&names.infos)?.as_array().cloned())
                .is_some_and(|infos| {
                    infos.iter().any(|i| {
                        i.get(&names.type_field)
                            .and_then(|v| v.as_i64())
                            .is_some_and(|id| names.status_type_ids.contains(&id))
                    })
                })
    };
    skill
        .effects
        .iter()
        .filter(|e| places_shield(e))
        .filter_map(|e| {
            let ast = Expr::parse_lenient(e.mult.as_deref()?).ok()?;
            ast.eval(&gctx, &mut BTreeSet::new())
        })
        .fold(0.0f64, f64::max)
        .max(0.0)
}

/// A unit as a GRANT reads it: everything the Scenario states — level,
/// awakening rank, boss/minion flags, HP and its fraction at cast, the shield
/// carried, the buff/debuff counts and the effects worn — and no gear-scaled
/// stat. Masteries, blessings, relics and set skills all read their channels
/// on this, so a scenario-gated grant (Grim Resolve's HP_PERC, Single Out's
/// TRG_HP_PERC, Opportunist's effect check, Zeal's HP_PERC) resolves exactly
/// while a stat-scaled one drops honestly — a floor (no grant multiplier in
/// the corpus scales with a stat, checked).
pub fn scenario_only(u: &UnitCtx) -> UnitCtx {
    UnitCtx {
        max_hp: u.max_hp.max(1.0),
        cur_hp: u.cur_hp.clamp(0.0, u.max_hp.max(1.0)),
        base_max_hp: u.base_max_hp.max(1.0),
        level: u.level,
        double_ascend: u.double_ascend,
        is_boss: u.is_boss,
        is_minion: u.is_minion,
        buff_count: u.buff_count,
        debuff_count: u.debuff_count,
        effects: u.effects.clone(),
        // The shield at cast is the Scenario's too (a shield-gated grant).
        shield_frac: u.shield_frac,
        shield_flat: u.shield_flat,
        ..Default::default()
    }
}

/// A champion-level grant's damage-relevant reading for the optimizer
/// (proposal §3): the same two amplifier channels as [`set_skill_mods`]
/// (full-HP dummy contexts — stat-scaled grant formulas honestly drop, a
/// floor), plus the grant's flat `Damage` riders evaluated against the
/// CONFIGURED units (enemy-max-HP riders like Warmaster resolve exactly,
/// boss branches follow the target's flag), and the decoded trigger chance
/// of the damage-relevant part. Build-independent by construction — the
/// optimizer folds the result as constants, weighted by the user's
/// Never/%/Always choice.
#[derive(Debug, Clone, Default)]
pub struct GrantReading {
    /// Ignore-DEF fraction the grant adds (additive channel).
    pub ig: f64,
    /// Damage-multiplier delta ≥ 0 (multiplicative channel).
    pub dmul: f64,
    /// Flat un-mitigated rider damage per cast vs the configured target.
    pub rider: f64,
    /// Whether the scenario actually TURNS THE GRANT ON right now: some
    /// channel read non-zero from the real conditions and counters. False
    /// with non-zero channels = the channels are the grant's POTENTIAL —
    /// what it does when its scenario-controlled condition holds (Single
    /// Out's 8% under 40%, Wrath of the Slain's 10% cap) — for the caller to
    /// weight by how often that is (the Never / % / Always control); a
    /// grant the READING itself rules out (an ally-side relation) reports
    /// zero channels, not a potential.
    pub active: bool,
    /// Damage-TAKEN reduction the grant gives its owner (fraction ≥ 0) under
    /// the defensive reading — the owner is the relation's target and the
    /// configured enemy the producer (Improved Parry 8%, Blastproof 5%,
    /// Mighty Endurance 10% while the owner is stunned/frozen/…). Reads the
    /// owner's OWN effect list and the cast's shape; feeds eHP. NEGATIVE when
    /// the grant makes her take more (The Deathdealer).
    pub taken: f64,
    /// Decoded trigger chance of the first damage-relevant effect that
    /// carries one. `None` = the static record has no chance — which is
    /// NOT "always fires" by itself (Helmsmasher's record is null yet its
    /// 50% is fact): the SSOT chance-override table has the final word.
    pub chance: Option<f64>,
    /// What the context could NOT say that the grant needed — the semantic
    /// slot name where the token is one of ours (`isBoss` when the target's
    /// kind is unset), else the game's raw token (a battle counter the app
    /// cannot read). Empty = every condition and formula resolved; a zero
    /// reading is then the scenario's answer, not a gap.
    pub unresolved: Vec<String>,
    /// When the channels are a POTENTIAL read PER UNIT: the tokens pinned
    /// to one to get there — a Scenario counter at zero (`debuffCount`), a
    /// per-relic stack counter, the enemy's cooldown turns — named the way
    /// `unresolved` names them. "+3% damage per stack" instead of nothing.
    /// Empty when the reading needed no such pin.
    pub per_unit: Vec<String>,
    /// The channels count a stacking bonus at its FULL stacks — the limit
    /// read off the effect that fills the counter — so the row can say so.
    pub full_stacks: bool,
    /// What the grant adds to its OWNER's stats, at its best — stat name
    /// (the sheet's own) and flat amount ([`stat_reading`]). Filled only on
    /// request: a mastery's stat nodes are already in the captured sheet.
    pub stats: Vec<(String, f64)>,
    /// Share of the attacker's ignore-DEF the owner cancels when hit (The
    /// Towerhelm, Bloatshield Totem) — feeds eHP's ignore-DEF term.
    pub ig_cut: f64,
}

/// A grant's own stat changes (SSOT `changeStats`): every effect aimed at
/// its owner, at its best — its real value, else the ValueRange max it
/// states, else at full stacks, else one unit (the units land in the
/// returned list, as `GrantReading::per_unit` names them). An effect the
/// reading rules out (another relic level's ladder rung, a condition on
/// something that is not the Scenario's) adds nothing. [`stat_lines`] keeps
/// each line's own units.
pub fn stat_reading(
    corpus: &Corpus,
    vocab: &Vocab,
    skill_id: i64,
    attacker: &UnitCtx,
    target: &UnitCtx,
    battle: &BattleCtx,
    level: impl Into<GrantAt>,
) -> (Vec<(String, f64)>, Vec<String>) {
    let lines = stat_lines(corpus, vocab, skill_id, attacker, target, battle, level);
    let units: BTreeSet<String> = lines.iter().flat_map(|l| l.per_unit.iter().cloned()).collect();
    (lines.into_iter().map(|l| (l.stat, l.value)).collect(), units.into_iter().collect())
}

/// One stat line of a grant ([`stat_lines`]).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatLine {
    /// The sheet's own stat name.
    pub stat: String,
    /// Flat amount, at its best.
    pub value: f64,
    /// The tokens pinned to ONE to read this line (named the way
    /// `GrantReading::per_unit` names them): non-empty means `value` is the
    /// worth of one unit of a counter the app cannot read, not a real total.
    pub per_unit: Vec<String>,
}

/// [`stat_reading`] line by line, each line with the units ITS effects were
/// read through — so a line read per unit is told apart from a real one
/// beside it.
pub fn stat_lines(
    corpus: &Corpus,
    vocab: &Vocab,
    skill_id: i64,
    attacker: &UnitCtx,
    target: &UnitCtx,
    battle: &BattleCtx,
    level: impl Into<GrantAt>,
) -> Vec<StatLine> {
    let (Some(skill), Some(names)) = (corpus.by_id.get(&skill_id), vocab.change_stats.as_ref())
    else {
        return Vec::new();
    };
    let at = level.into();
    let ctx = Ctx { vocab, attacker, target, battle, skill_level: 1.0 };
    let gctx = GrantCtx {
        base: &ctx,
        grant_level: at.level,
        grant_copies: at.copies,
        is_aoe: 0.0,
        defensive: false,
    };
    let hypo = Hypothetical { inner: &gctx };
    let eval = |f: &str, r: &dyn Resolver| {
        Expr::parse_lenient(f).ok()?.eval(r, &mut BTreeSet::new()).filter(|v| *v != 0.0)
    };
    let mut out: Vec<(String, f64, BTreeSet<String>)> = Vec::new();
    for e in &skill.effects {
        if e.kind != names.kind
            || !e.target_type.as_deref().is_some_and(|t| names.self_targets.iter().any(|s| s == t))
        {
            continue;
        }
        let Some(stat) =
            e.params.as_ref().and_then(|p| p.get(&names.container)?.get(&names.param)?.as_str())
        else {
            continue;
        };
        if let Some(c) = &e.condition {
            let read =
                Expr::parse_lenient(c).ok().and_then(|a| a.eval(&hypo, &mut BTreeSet::new()));
            // Open unless the reading rules it out: unknown is the
            // Scenario's (HP lost, a count), which the % of the row weighs.
            let open = match read {
                Some(x) => x != 0.0,
                None => at_full_stacks(&gctx, c, &skill.effects).is_none_or(|x| x != 0.0),
            };
            if !open {
                continue;
            }
        }
        let Some(mult) = &e.mult else { continue };
        let mut units = BTreeSet::new();
        let value = eval(mult, &gctx)
            .or_else(|| e.cap_max(vocab).and_then(|m| eval(m, &gctx)))
            .or_else(|| at_full_stacks(&gctx, mult, &skill.effects).filter(|v| *v != 0.0))
            .or_else(|| {
                let per = PerUnit { inner: &hypo, pinned: RefCell::new(BTreeSet::new()) };
                let v = eval(mult, &per);
                if v.is_some() {
                    units = per.pinned.into_inner();
                }
                v
            });
        let Some(value) = value.filter(|v| *v > 0.0) else { continue };
        let units = units.into_iter().map(|t| slot_name_of(vocab, &t).unwrap_or(t));
        match out.iter_mut().find(|(s, _, _)| s == stat) {
            Some((_, v, u)) => {
                *v += value;
                u.extend(units);
            }
            None => out.push((stat.to_string(), value, units.collect())),
        }
    }
    out.into_iter()
        .map(|(stat, value, u)| StatLine { stat, value, per_unit: u.into_iter().collect() })
        .collect()
}

// Eight arguments: the reading IS the fight (both units, the board, the
// grant's level) — a struct here would be built once per call and read once.
#[allow(clippy::too_many_arguments)]
pub fn grant_reading(
    corpus: &Corpus,
    vocab: &Vocab,
    skill_id: i64,
    is_aoe: bool,
    attacker: &UnitCtx,
    target: &UnitCtx,
    battle: &BattleCtx,
    // The grant's own level — what a relic grant's `relicSkillLevel` ladder
    // reads (the relic's level maps to it). Masteries, set skills and
    // blessings have no such ladder: 1 is their whole reading. A bare level
    // reads one copy; a gemstone worn twice passes its copies ([`GrantAt`]).
    level: impl Into<GrantAt>,
) -> GrantReading {
    let Some(skill) = corpus.by_id.get(&skill_id) else {
        return GrantReading::default();
    };
    grant_reading_of(vocab, skill, is_aoe, attacker, target, battle, level.into())
}

/// [`grant_reading`] of a skill in hand — the gate reading
/// ([`gated_grant_reading`]) reads rewritten copies of a grant.
fn grant_reading_of(
    vocab: &Vocab,
    skill: &SkillDef,
    is_aoe: bool,
    attacker: &UnitCtx,
    target: &UnitCtx,
    battle: &BattleCtx,
    at: GrantAt,
) -> GrantReading {
    let grants = [Grant { skill, level: at.level, copies: at.copies }];
    // Amp channels on dummies that carry the SCENARIO but no gear stat:
    // level, awakening rank, boss flags, HP and its fraction at cast, the
    // buff/debuff counts and the effects each side wears — so rank ladders
    // (Crushing Rend's ownersDoubleAscendLevel × target level) and the
    // scenario-gated masteries (Grim Resolve's HP_PERC, Single Out's
    // TRG_HP_PERC, Opportunist's TargetHasEffectOfKind, Stoked to Fury's
    // DEBUFF_COUNT, Bring It Down's HP compare) resolve exactly, while every
    // gear-scaled STAT stays zero and drops honestly (a floor, the
    // set_skill_mods rule; no grant multiplier in the corpus scales with a
    // stat, checked).
    let amp_attacker = scenario_only(attacker);
    let amp_target = scenario_only(target);
    let amp_ctx =
        Ctx { vocab, attacker: &amp_attacker, target: &amp_target, battle, skill_level: 1.0 };
    let amps0 = collect_amplifiers(&grants, &amp_ctx, is_aoe);
    let (mut ig, mut dmul) = ((-amps0.def_mod).max(0.0), (amps0.dmg_mul - 1.0).max(0.0));
    // The owner's own damage-TAKEN grants: the same skill read with the
    // relation flipped — the enemy hits her.
    // AoE here is the ENEMY's hit, not ours — where the Scenario says.
    let taken_aoe = battle.enemy_hits_aoe.unwrap_or(is_aoe);
    let defensive = collect_amplifiers_as(&grants, &amp_ctx, taken_aoe, true);
    // Negative = she takes MORE (The Deathdealer's price for its crits).
    let mut taken = 1.0 - defensive.dmg_mul;
    let mut ig_cut = defensive.ig_cut.max(0.0);
    let mut unresolved: BTreeSet<String> = amps0.unresolved;
    unresolved.extend(defensive.unresolved);
    // On right now?  Else the channels carry the POTENTIAL — what the grant
    // does when the Scenario's condition holds — for the caller to weight.
    let active = ig > 0.0 || dmul > 0.0 || taken != 0.0 || ig_cut > 0.0;
    if !active {
        ig = (-amps0.potential_def_mod).max(0.0);
        dmul = (amps0.potential_dmg_mul - 1.0).max(0.0);
        taken = 1.0 - defensive.potential_dmg_mul;
        ig_cut = defensive.potential_ig_cut.max(0.0);
    }
    // Riders against the REAL configured units: conditions resolve with the
    // target's boss flag and the cast-constant attacker (no gear, full HP) —
    // attacker-stat-scaled riders fold at the no-gear sheet, a floor.
    let ctx = Ctx { vocab, attacker, target, battle, skill_level: 1.0 };
    let amps = collect_amplifiers(&grants, &ctx, is_aoe);
    unresolved.extend(amps.unresolved.iter().cloned());
    let mut rider = 0.0;
    for (e, level, copies) in &amps.bonus_damage {
        let gctx = GrantCtx {
            base: &ctx,
            grant_level: *level,
            grant_copies: *copies,
            is_aoe: if is_aoe { 1.0 } else { 0.0 },
            defensive: false,
        };
        let Some(mult) = &e.mult else { continue };
        let mut un = BTreeSet::new();
        if let Some(v) = Expr::parse_lenient(mult).ok().and_then(|a| a.eval(&gctx, &mut un)) {
            rider += v.max(0.0) * e.count.max(1) as f64;
        }
    }
    let chance = grant_chance(vocab, skill);
    // Name each gap by OUR slot where the token is one of ours (a UI can say
    // "pick what the target is"), else by the game's token.
    let unresolved = unresolved
        .into_iter()
        .map(|tok| slot_name_of(vocab, &tok).unwrap_or(tok))
        .collect::<BTreeSet<String>>()
        .into_iter()
        .collect();
    // A rider that lands (Warmaster's flat hit) makes the grant active too.
    let active = active || rider > 0.0;
    // The units only mean something for a potential — an active reading
    // was read against the real counters.
    let per_unit = if active {
        Vec::new()
    } else {
        amps0
            .per_unit
            .iter()
            .chain(defensive.per_unit.iter())
            .map(|tok| slot_name_of(vocab, tok).unwrap_or_else(|| tok.clone()))
            .collect::<BTreeSet<String>>()
            .into_iter()
            .collect()
    };
    let full_stacks = !active && (amps0.full_stacks || defensive.full_stacks);
    GrantReading {
        ig,
        dmul,
        rider,
        active,
        taken,
        chance,
        unresolved,
        per_unit,
        full_stacks,
        stats: Vec::new(),
        ig_cut,
    }
}

/// [`GrantReading::chance`]: the decoded trigger chance of the grant's first
/// damage-relevant effect that carries one.
fn grant_chance(vocab: &Vocab, skill: &SkillDef) -> Option<f64> {
    skill
        .effects
        .iter()
        .filter(|e| {
            e.kind == vocab.damage_kind
                || e.kind == vocab.defence_mod_kind
                || e.kind == vocab.damage_mul_kind
        })
        .find_map(|e| e.chance)
}

// ----------------------- grants that move with her gear -----------------------
//
// `grant_reading` reads a grant ONCE, on the sheet it is handed — for the
// optimizer, her sheet WITHOUT gear. Three shapes of grant move with the
// build's own stats instead, and the optimizer scores each per build from a
// closed form these readings hand it (docs/gear-optimizer-spec.md §11,
// "Grants that move with her own gear"):
//
// - a GATE comparing one of her stats with the target's on an amplifier
//   effect (Bring It Down's `REL_TRG_HP>HP`) — a step in one gear axis:
//   [`gated_grant_reading`];
// - a flat RIDER that scales with her stats (Phantom Touch's `3.5*ATK`) —
//   linear: [`rider_form`];
// - a STAT grant that is a share of her own sheet (`0.01*B_DEF*n`) —
//   linear: [`stat_line_forms`].
//
// The two linear ones are found the way the damage profile finds a skill's
// form: read at probe points across the reachable stat box, fitted, then
// VERIFIED — a cap or a FLOOR of a stat fails, and the caller keeps the one
// reading it always had.

/// A closed form `c0 + Σ coeff[s]·x[s]` over the gear axes
/// ([`crate::profile::AXES`] order; the crit axes are always 0).
#[derive(Debug, Clone, Copy, PartialEq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GearForm {
    pub c0: f64,
    pub coeff: [f64; crate::profile::AXES],
}

impl GearForm {
    /// The form's value at a gear point.
    pub fn at(&self, x: &[f64; crate::profile::AXES]) -> f64 {
        self.c0 + self.coeff.iter().zip(x).map(|(c, v)| c * v).sum::<f64>()
    }

    /// Whether the form moves with any gear axis at all.
    pub fn scales(&self) -> bool {
        self.coeff.iter().any(|&c| c != 0.0)
    }

    /// Whether the form moves with her gear and only ever GROWS with it —
    /// the forms the optimizer scores per build (`k ≥ 0` keeps every bound
    /// admissible).
    pub fn grows(&self) -> bool {
        self.scales() && self.coeff.iter().all(|&c| c >= 0.0)
    }
}

/// The gear points a linear grant form is read at: the origin, one step up
/// each point-valued axis (the slopes), then the box's mid and far corners
/// and each axis's far end (the verification). [`fit_form`] reads its values
/// in exactly this order — read them through [`read_form_points`].
fn form_points(x0: &[f64; crate::profile::AXES]) -> Vec<[f64; crate::profile::AXES]> {
    use crate::profile::{box_corners, AXES, PROBE_FAR, PROBE_STEP};
    let mut out = vec![*x0];
    for s in (0..AXES).filter(|&s| PROBE_STEP[s] > 0.0) {
        let mut x = *x0;
        x[s] += PROBE_STEP[s];
        out.push(x);
    }
    out.extend(box_corners(x0));
    for s in (0..AXES).filter(|&s| PROBE_FAR[s] > 0.0) {
        let mut x = *x0;
        x[s] += PROBE_FAR[s];
        out.push(x);
    }
    out
}

/// `read` at every [`form_points`] point from `x0`, in order — a reading
/// that yields several lines is taken once per point.
fn read_form_points<T>(
    x0: &[f64; crate::profile::AXES],
    read: impl FnMut(&[f64; crate::profile::AXES]) -> T,
) -> Vec<T> {
    form_points(x0).iter().map(read).collect()
}

/// The linear form through `values` read at [`form_points`] from `x0`, or
/// None when a verification point strays from it.
fn fit_form(x0: &[f64; crate::profile::AXES], values: &[f64]) -> Option<GearForm> {
    use crate::profile::{on_line, AXES, PROBE_STEP};
    let points = form_points(x0);
    debug_assert_eq!(points.len(), values.len(), "values are read at form_points(x0)");
    let v0 = values[0];
    let mut coeff = [0.0; AXES];
    let mut i = 1;
    for s in (0..AXES).filter(|&s| PROBE_STEP[s] > 0.0) {
        let c = (values[i] - v0) / PROBE_STEP[s];
        // Float dust from a formula that does not read this axis.
        coeff[s] = if c.abs() < 1e-9 { 0.0 } else { c };
        i += 1;
    }
    let form = GearForm { c0: v0 - (0..AXES).map(|s| coeff[s] * x0[s]).sum::<f64>(), coeff };
    points.iter().zip(values).skip(i).all(|(x, &v)| on_line(v, form.at(x))).then_some(form)
}

/// A grant's flat rider damage ([`GrantReading::rider`]) as a linear form of
/// her gear — `3.5*ATK` for Phantom Touch — or None when it reads no gear
/// axis, does not resolve, or is not linear (a rider capped against the
/// target's HP). The probe moves her live AND pre-buff stats together, the
/// way gear does; a Scenario buff scales the live reads.
#[allow(clippy::too_many_arguments)]
pub fn rider_form(
    corpus: &Corpus,
    vocab: &Vocab,
    skill_id: i64,
    is_aoe: bool,
    attacker: &UnitCtx,
    target: &UnitCtx,
    battle: &BattleCtx,
    level: impl Into<GrantAt>,
) -> Option<GearForm> {
    use crate::profile::{at_point, origin};
    let skill = corpus.by_id.get(&skill_id)?;
    let at = level.into();
    let x0 = origin(attacker);
    let values = read_form_points(&x0, |x| {
        grant_reading_of(vocab, skill, is_aoe, &at_point(attacker, x), target, battle, at).rider
    });
    fit_form(&x0, &values).filter(GearForm::grows)
}

/// A stat line of a grant as a linear form of her gear ([`stat_line_forms`]).
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatForm {
    /// The sheet's own stat name.
    pub stat: String,
    pub form: GearForm,
    /// The units the line was read through at ANY probe point
    /// ([`StatLine::per_unit`]): non-empty means the form is one unit's
    /// worth (a counter the app cannot read, pinned to one), not her real
    /// share — scored as a total it over-counts.
    pub per_unit: Vec<String>,
}

/// Every stat line of [`stat_lines`] that is a linear form of her gear —
/// `0.01*B_DEF*(allies − 1)` reads as `coeff[DEF] = 0.01·(allies − 1)` —
/// with the units it was read through. A line missing here was not linear
/// across the box (or read nothing at the origin); its single reading stands.
pub fn stat_line_forms(
    corpus: &Corpus,
    vocab: &Vocab,
    skill_id: i64,
    attacker: &UnitCtx,
    target: &UnitCtx,
    battle: &BattleCtx,
    level: impl Into<GrantAt>,
) -> Vec<StatForm> {
    use crate::profile::{at_point, origin};
    let at = level.into();
    let x0 = origin(attacker);
    let reads = read_form_points(&x0, |x| {
        stat_lines(corpus, vocab, skill_id, &at_point(attacker, x), target, battle, at)
    });
    reads[0]
        .iter()
        .filter_map(|first| {
            let at: Vec<Option<&StatLine>> =
                reads.iter().map(|r| r.iter().find(|l| l.stat == first.stat)).collect();
            let values: Vec<f64> = at.iter().map(|l| l.map_or(0.0, |l| l.value)).collect();
            let per_unit: BTreeSet<String> =
                at.iter().flatten().flat_map(|l| l.per_unit.iter().cloned()).collect();
            Some(StatForm {
                stat: first.stat.clone(),
                form: fit_form(&x0, &values)?,
                per_unit: per_unit.into_iter().collect(),
            })
        })
        .collect()
}

/// One amplifier effect of a grant that only applies while one of HER stats
/// stands on one side of a threshold the TARGET sets — Bring It Down's
/// `REL_TRG_HP>HP`, Hatter's Reserve's `ATK>TRG_ATK`. A step in one gear
/// axis: the optimizer turns it on per build.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatGate {
    /// The gear axis compared ([`crate::profile::AXES`] order, HP..ACC).
    pub axis: usize,
    /// The axis TOTAL at which the comparison flips.
    pub threshold: f64,
    /// On above the threshold (else below it).
    pub above: bool,
    /// The threshold itself reads off (`>`/`<`), else on (`>=`/`<=`).
    pub strict: bool,
    /// What the effect adds while on, in the reading's own channels: the
    /// ignore-DEF fraction (added), the damage-multiplier delta and the
    /// damage-taken cut (both multiplied in, `(1 + dmul)` / `(1 − taken)`).
    pub ig: f64,
    pub dmul: f64,
    pub taken: f64,
    /// The gated effect's OWN condition — the rest of its `&&` chain — holds
    /// in this Scenario, so the effect is live wherever the gate is on; else
    /// its channels are a potential, like an inactive [`GrantReading`]. The
    /// rest of the grant being live says nothing about it.
    pub active: bool,
}

impl StatGate {
    /// Whether the gate is on at this axis total.
    pub fn on(&self, total: f64) -> bool {
        gate_on(total, self.threshold, self.above, self.strict)
    }
}

/// Whether a one-axis gate is on at `total`: above (or below) `threshold`,
/// the threshold itself off when `strict`. The ONE reading of a gate — the
/// optimizer's per-build gates ask it too.
pub fn gate_on(total: f64, threshold: f64, above: bool, strict: bool) -> bool {
    match (above, strict) {
        (true, true) => total > threshold,
        (true, false) => total >= threshold,
        (false, true) => total < threshold,
        (false, false) => total <= threshold,
    }
}

/// A grant read with its stat gates split out: `base` is the grant WITHOUT
/// the gated effects (everything else exactly as [`grant_reading`] reads
/// it), and each gate says what its effect adds on top while it is on.
#[derive(Debug, Clone, Default)]
pub struct GatedReading {
    pub base: GrantReading,
    pub gates: Vec<StatGate>,
}

/// The gear axis a stat comparison reads on HER side — exactly one of the
/// six point-valued axes (a base twin counts as its axis), or None: two
/// axes, a read of her HP fraction or shield (the Scenario's, not gear's),
/// or no read of hers at all.
fn own_gate_axis(e: &Expr, vocab: &Vocab) -> Option<usize> {
    let mut names = BTreeSet::new();
    e.free_names(&mut names);
    let mut axis = None;
    for n in &names {
        let Some((slot, false)) = vocab.lookup(n) else {
            continue;
        };
        if matches!(slot, Slot::CurHp | Slot::HpPercent | Slot::ShieldsSum) {
            return None;
        }
        let Some(a) = crate::profile::gear_axis(slot) else {
            continue;
        };
        if axis.is_some_and(|x| x != a) {
            return None;
        }
        axis = Some(a);
    }
    axis
}

/// The top-level `&&` chain of a condition, as its conjuncts.
fn conjuncts(e: &Expr) -> Vec<Expr> {
    match e {
        Expr::Bin(crate::expr::BinOp::And, a, b) => {
            let mut out = conjuncts(a);
            out.extend(conjuncts(b));
            out
        }
        other => vec![other.clone()],
    }
}

/// Where the gate `cmp` flips along `axis`, and which side is on: the
/// comparison's two sides read on her sheet along the axis (the rest at the
/// origin) with the configured enemy as the target, their difference fitted
/// as a line through the origin and one step up, and verified at the axis's
/// mid and far end. None when it does not resolve or is not a straight
/// line in the axis.
#[allow(clippy::too_many_arguments)]
fn gate_threshold(
    cmp: &Expr,
    axis: usize,
    vocab: &Vocab,
    attacker: &UnitCtx,
    target: &UnitCtx,
    battle: &BattleCtx,
    at: GrantAt,
    is_aoe: bool,
) -> Option<(f64, bool, bool)> {
    use crate::expr::BinOp as B;
    use crate::profile::{at_point, on_line, origin, PROBE_FAR, PROBE_STEP};
    let Expr::Bin(op, a, b) = cmp else {
        return None;
    };
    let x0 = origin(attacker);
    let diff = |v: f64| -> Option<f64> {
        let mut x = x0;
        x[axis] = v;
        let unit = at_point(attacker, &x);
        let ctx = Ctx { vocab, attacker: &unit, target, battle, skill_level: 1.0 };
        let gctx = GrantCtx {
            base: &ctx,
            grant_level: at.level,
            grant_copies: at.copies,
            is_aoe: if is_aoe { 1.0 } else { 0.0 },
            // The target's side is the configured enemy in BOTH of the
            // grant's relations: Sigil of the Akar's `TRG_HP>=(2*HP)` is
            // the enemy that hits her (the relic's own text says so).
            defensive: false,
        };
        let mut un = BTreeSet::new();
        Some(a.eval(&gctx, &mut un)? - b.eval(&gctx, &mut un)?)
    };
    let (v0, v1) = (x0[axis], x0[axis] + PROBE_STEP[axis]);
    let (g0, g1) = (diff(v0)?, diff(v1)?);
    let slope = (g1 - g0) / (v1 - v0);
    if slope.abs() < 1e-12 {
        return None;
    }
    for v in [v0 + PROBE_FAR[axis] * 0.5, v0 + PROBE_FAR[axis]] {
        if !on_line(diff(v)?, g0 + slope * (v - v0)) {
            return None;
        }
    }
    let threshold = v0 - g0 / slope;
    // The difference is positive above the threshold when it rises with
    // the axis.
    let rising = slope > 0.0;
    match op {
        B::Gt => Some((threshold, rising, true)),
        B::Ge => Some((threshold, rising, false)),
        B::Lt => Some((threshold, !rising, true)),
        B::Le => Some((threshold, !rising, false)),
        _ => None,
    }
}

/// [`grant_reading`] with every stat-comparison GATE split out (see
/// [`StatGate`]). A gated effect is an amplifier (damage multiplier, DEF
/// modifier, finished-hit change) whose condition is an `&&` chain with
/// exactly ONE conjunct comparing one of her stats with something that is
/// not hers. Its gate is read by dropping that conjunct — the effect as it
/// reads while the comparison holds — on its OWN, beside none of the
/// grant's other scored effects: what it adds is then its channels, and
/// whether it is live is its own condition's call, not the rest of the
/// grant's. Any other shape (the comparison under an `||`, two of her stats
/// in one comparison) stays inside `base`, read on the sheet as before.
#[allow(clippy::too_many_arguments)]
pub fn gated_grant_reading(
    corpus: &Corpus,
    vocab: &Vocab,
    skill_id: i64,
    is_aoe: bool,
    attacker: &UnitCtx,
    target: &UnitCtx,
    battle: &BattleCtx,
    level: impl Into<GrantAt>,
) -> GatedReading {
    use crate::expr::BinOp as B;
    let Some(skill) = corpus.by_id.get(&skill_id) else {
        return GatedReading::default();
    };
    let at = level.into();
    let read = |s: &SkillDef| grant_reading_of(vocab, s, is_aoe, attacker, target, battle, at);
    let amp = |e: &EffectDef| {
        e.kind == vocab.damage_mul_kind
            || e.kind == vocab.defence_mod_kind
            || vocab.calculated_damage.as_ref().is_some_and(|c| c.kind == e.kind)
    };
    // Every kind a reading scores (`collect_amplifiers_as`): what a gated
    // effect is read WITHOUT. The rest — stack fillers above all — stays,
    // for the effect's counters to read their limits off.
    let scored = |e: &EffectDef| {
        amp(e)
            || e.kind == vocab.damage_kind
            || vocab.ignore_defence_mod_kind.as_deref() == Some(e.kind.as_str())
    };
    let is_cmp = |x: &Expr| matches!(x, Expr::Bin(B::Lt | B::Le | B::Gt | B::Ge, _, _));
    // (effect index, the condition without its gate, the gate's axis, and
    // where and which way it flips). A comparison whose flip does not
    // resolve is no gate: its effect stays in `base`, read on the sheet.
    let mut found: Vec<(usize, Option<Expr>, usize, (f64, bool, bool))> = Vec::new();
    for (i, e) in skill.effects.iter().enumerate() {
        if !amp(e) {
            continue;
        }
        let Some(cond) = e.condition.as_deref().and_then(|c| Expr::parse_lenient(c).ok()) else {
            continue;
        };
        let parts = conjuncts(&cond);
        let gates: Vec<(usize, usize)> = parts
            .iter()
            .enumerate()
            .filter(|(_, p)| is_cmp(p))
            .filter_map(|(j, p)| Some((j, own_gate_axis(p, vocab)?)))
            .collect();
        let [(j, axis)] = gates[..] else { continue };
        let Some(flip) =
            gate_threshold(&parts[j], axis, vocab, attacker, target, battle, at, is_aoe)
        else {
            continue;
        };
        let rest = parts
            .iter()
            .enumerate()
            .filter(|(k, _)| *k != j)
            .map(|(_, p)| p.clone())
            .reduce(|a, b| Expr::Bin(B::And, Box::new(a), Box::new(b)));
        found.push((i, rest, axis, flip));
    }
    if found.is_empty() {
        return GatedReading { base: read(skill), gates: Vec::new() };
    }
    let mut without = skill.clone();
    without.effects = skill
        .effects
        .iter()
        .enumerate()
        .filter(|(i, _)| !found.iter().any(|f| f.0 == *i))
        .map(|(_, e)| e.clone())
        .collect();
    let mut base = read(&without);
    let mut gates = Vec::new();
    let mut unresolved: BTreeSet<String> = base.unresolved.iter().cloned().collect();
    for (i, rest, axis, (threshold, above, strict)) in &found {
        // The gated effect alone, its gate dropped: live exactly when the
        // rest of its own condition holds, its channels then what it adds
        // (amplifiers compose — added ig, multiplied dmul and taken — so
        // alone is what it adds on top of any base), else its potential.
        let mut alone = skill.clone();
        alone.effects = skill
            .effects
            .iter()
            .enumerate()
            .filter(|(k, e)| *k == *i || !scored(e))
            .map(|(k, e)| {
                let mut e = e.clone();
                if k == *i {
                    e.condition = rest.as_ref().map(|r| r.to_string());
                }
                e
            })
            .collect();
        let on = read(&alone);
        unresolved.extend(on.unresolved.iter().cloned());
        let gate = StatGate {
            axis: *axis,
            threshold: *threshold,
            above: *above,
            strict: *strict,
            ig: on.ig,
            dmul: on.dmul,
            taken: on.taken,
            active: on.active,
        };
        if gate.ig.abs() > 1e-12 || gate.dmul.abs() > 1e-12 || gate.taken.abs() > 1e-12 {
            gates.push(gate);
        }
    }
    // Same rule for the row: a live gate wins over a base potential, which
    // would otherwise be weighed as if it were live too.
    if gates.iter().any(|g| g.active) && !base.active {
        (base.ig, base.dmul, base.taken) = (0.0, 0.0, 0.0);
    }
    base.active |= gates.iter().any(|g| g.active);
    base.chance = grant_chance(vocab, skill);
    base.unresolved = unresolved.into_iter().collect();
    GatedReading { base, gates }
}

/// The semantic slot a formula token reads (through `vars`, the target
/// prefix, or a slot-typed relation var), as its SSOT name — `None` for
/// tokens outside our vocabulary.
fn slot_name_of(vocab: &Vocab, token: &str) -> Option<String> {
    let slot =
        vocab.lookup(token).map(|(s, _)| s).or_else(|| match vocab.relation_vars.get(token) {
            Some(crate::vocab::RelationVar::Slot { slot, .. }) => Some(*slot),
            _ => None,
        })?;
    serde_json::to_value(slot).ok()?.as_str().map(str::to_owned)
}

// ----------------------------- evaluation context ----------------------------

/// One unit's numbers, engine units (stats as the engine reports them; crit
/// stats as fractions). Fill from a live battle snapshot or from a hypothetical
/// build (gear optimizer) — the pipeline doesn't care where they come from.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnitCtx {
    pub attack: f64,
    pub defence: f64,
    pub max_hp: f64,
    pub cur_hp: f64,
    pub speed: f64,
    pub accuracy: f64,
    pub resistance: f64,
    /// The B_* slots: the battle engine's `BaseStats` — the PRE-BUFF sheet
    /// INCLUDING gear, not the champion's naked base. Live snapshots fill
    /// them from the engine's own block; the optimizer probe tracks them
    /// with the gear axes (out of battle, sheet = totals).
    pub base_attack: f64,
    pub base_defence: f64,
    pub base_max_hp: f64,
    /// Capped fraction (1.0 = always crits → the minimum is a crit too).
    pub crit_chance: f64,
    pub crit_damage: f64,
    pub ignore_defence: f64,
    pub stamina: f64,
    pub buff_count: f64,
    pub debuff_count: f64,
    pub level: f64,
    /// `None` = unknown → formulas gated on boss/minion checks stay partial.
    #[serde(default)]
    pub is_boss: Option<bool>,
    #[serde(default)]
    pub is_minion: Option<bool>,
    /// The unit's element (`HeroType.DefaultElement` string, from the
    /// hero-affinity corpus). `None` = unknown → affinity-neutral estimate.
    #[serde(default)]
    pub affinity: Option<String>,
    /// Double-ascension rank (blessing formulas scale on it).
    #[serde(default)]
    pub double_ascend: f64,
    /// Shields on the unit at cast, as a FRACTION of max HP. `None` =
    /// unknown → `SHIELDS_SUM_VALUE` stays honestly unresolved (live battle
    /// snapshots don't value shields yet); the optimizer pins it to its
    /// Battle-tab knob (0 = none, the floor). Reads as `frac × max_hp`; the
    /// fraction form keeps shield-scaled formulas (Titus A2's
    /// `DEF×(1+SHIELDS/HP)`) monotone under HP gear — see `Slot::ShieldsSum`.
    #[serde(default)]
    pub shield_frac: Option<f64>,
    /// FLAT shield value at cast (ally-cast shields that do NOT scale with
    /// this unit's HP). Takes precedence over `shield_frac` when set. Gear
    /// HP then genuinely DILUTES `SHIELDS/HP` formulas — the profile probe
    /// extracts that as a verified dilution factor the solver treats as a
    /// harming axis (never as a formula the bounds could mis-rank).
    #[serde(default)]
    pub shield_flat: Option<f64>,
    /// LIVE-stat multipliers per gear axis (Increase/Decrease ATK & co.,
    /// Scenario status effects) — read ONLY by the optimizer's linear-form
    /// probe, which applies them at the live stat reads while the B_* sheet
    /// slots stay pre-buff (that IS the game's buff semantics, so the probe
    /// derives an exact buffed form). Live battle snapshots never set this:
    /// their engine stats already include the live buffs. `None` = no
    /// effects configured.
    #[serde(default)]
    pub stat_mults: Option<[f64; 8]>,
    /// Points per gear axis that the LIVE sheet carries and the pre-buff
    /// B_* sheet does not: another grant's passive stat change (the
    /// optimizer's `ChampionCtx::grant_points`). Read ONLY by the linear-form
    /// probe, which re-points the B_* slots at each gear point and leaves
    /// these out. Live battle snapshots never set it: the engine already
    /// keeps the two sheets apart. `None` = nothing to leave out.
    #[serde(default)]
    pub grant_points: Option<[f64; 8]>,
    /// The status effects ON this unit, by the game's effect KindId
    /// (`Stun`, `Freeze`, `StatusReduceDefence`, …) — what the
    /// `TargetHasEffectOfKind(X_KindId)` family of conditions reads. `None`
    /// = unknown → those conditions stay honestly unresolved; `Some(empty)`
    /// = known to carry nothing. The optimizer fills it from the Scenario's
    /// picks (the picks ARE the scenario).
    #[serde(default)]
    pub effects: Option<BTreeSet<String>>,
}

/// A KindId token's numeric stand-in inside the expression language:
/// `Stun_KindId` evaluates to `kind_code("Stun")`, and the presence helpers
/// compare codes. FNV-1a over the name — stable, collision-free for the
/// game's ~130 kinds, exact in an f64.
fn kind_code(name: &str) -> f64 {
    let mut h: u32 = 0x811c_9dc5;
    for b in name.bytes() {
        h ^= u32::from(b);
        h = h.wrapping_mul(0x0100_0193);
    }
    f64::from(h)
}

/// Whether `unit` carries the effect whose KindId hashes to `code`; `None`
/// while the unit's effect list is unknown.
fn has_effect(unit: &UnitCtx, code: f64) -> Option<f64> {
    let set = unit.effects.as_ref()?;
    Some(f64::from(set.iter().any(|k| kind_code(k) == code)))
}

/// How a grant is read: its own level and how many copies of it the unit
/// carries (`sameSkillCount` — two of one gemstone in a relic). A bare level
/// is one copy, so every caller that reads a single grant passes just that.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct GrantAt {
    pub level: f64,
    pub copies: f64,
}

impl From<f64> for GrantAt {
    fn from(level: f64) -> Self {
        Self { level, copies: 1.0 }
    }
}

/// One granted amplifier skill on a unit (mastery, set skill, relic bonus,
/// blessing) — resolved against the corpus by the caller.
pub struct Grant<'a> {
    pub skill: &'a SkillDef,
    /// The grant's own level (`relicSkillLevel` ladders).
    pub level: f64,
    /// Copies of this grant in the unit's list (`sameSkillCount`).
    pub copies: f64,
}

/// Battle-level counters, from the attacker's perspective.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleCtx {
    pub alive_allies: f64,
    pub dead_allies: f64,
    pub alive_enemies: f64,
    /// TM act threshold in engine units (SSOT `battle.combat.turnMeterMax`).
    pub max_stamina: f64,
    /// The battle-so-far counters the ramp masteries read (Kill Streak,
    /// Methodical, Ruthless Ambush, Delay Death). The "counters assumed zero"
    /// convention is the DEFAULT — the start of the fight — and a Scenario
    /// may set them; a live estimate fills what the board tells it.
    /// Enemies killed by the owner this battle.
    #[serde(default)]
    pub kills: f64,
    /// Times the estimated skill was used this battle before this cast.
    #[serde(default)]
    pub skill_uses: f64,
    /// Hits the owner has already landed on THIS target (0 = first hit).
    #[serde(default)]
    pub hits_on_target: f64,
    /// Hits the owner has taken from THIS enemy so far.
    #[serde(default)]
    pub hits_taken: f64,
    /// Whether the fight is a PvP battle (arena, siege) — the game gates a
    /// few grants on it. `None` = unknown → those stay unresolved.
    #[serde(default)]
    pub is_pvp: Option<bool>,
    /// Whether the estimated cast is the owner's DEFAULT skill (A1) —
    /// Methodical ramps only that one. `None` = unknown.
    #[serde(default)]
    pub is_default_skill: Option<bool>,
    /// Whether the ENEMY's hits land on the whole team
    /// — what the owner's AoE-only damage-TAKEN grants read
    /// (Blastproof, the Stalwart and Defiant sets). `None` = unknown: those
    /// read the scored cast's shape, as before.
    #[serde(default)]
    pub enemy_hits_aoe: Option<bool>,
}

/// eHP mitigation curve constants + the built-in damage-roll spread
/// (SSOT `battle.combat`).
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Mitigation {
    pub max: f64,
    pub factor: f64,
    pub divisor: f64,
    /// Every hit rolls ±variance on final damage — applied to both bounds,
    /// so even a guaranteed-crit fixed formula shows a real range.
    #[serde(default)]
    pub variance: f64,
    /// Clamp on damage that SCALES ON THE TARGET'S MAX HP, as a fraction of
    /// the target's max HP — the boss "Almighty …" passives
    /// (`ChangeCalculatedDamage`, gated on the engine's
    /// `reletionEffectScalesByTargetHp` flag). `None` = the target carries no
    /// such passive (wave enemies, PvP champions) OR its kind is unknown, and
    /// max-HP damage then lands in full. Caller picks it per enemy kind from
    /// the SSOT; see docs/reference/data/max-hp-damage-caps.md.
    #[serde(default)]
    pub max_hp_damage_cap: Option<f64>,
    /// The same clamp stated as an ABSOLUTE number of HP instead of a
    /// fraction — the second shape the game uses (`ChangeDamageMultiplier`,
    /// `-(DMG_MUL-<constant>)`, gated on the same flag): the Demon Lord's
    /// 75,000, the Tainted Demon Lord's 100,000. Applied to the FINISHED hit,
    /// like the fractional shape. `None` = the target states no such cap.
    ///
    /// The CHIMERA's flat cap is [`Self::max_hp_damage_cap_initial`] instead —
    /// same shape, different point in the chain. Both are honoured when set
    /// and each binds at its own point.
    #[serde(default)]
    pub max_hp_damage_cap_flat: Option<f64>,
    /// The absolute clamp that binds the INITIAL formula value, before crit,
    /// books, amps, affinity and mitigation — the Chimera's 100,000–200,000
    /// by difficulty. The multiplier chain then scales the capped base, so a
    /// real hit EXCEEDS this number and two identical casts differ.
    ///
    /// Only the Chimera family sets it: its passives are the only ones whose
    /// description says "Initial incoming damage" (SSOT `capsInitialDamage`),
    /// and Plarium states the rule outright. Measured live — four
    /// Husk `12102` casts across two difficulties reconcile to 0.6939
    /// predicted vs observed. See docs/reference/data/max-hp-damage-caps.md.
    #[serde(default)]
    pub max_hp_damage_cap_initial: Option<f64>,
}

impl Mitigation {
    /// Fraction of raw damage that gets THROUGH a defender with `def_eff`
    /// effective DEF (after Ignore DEF).
    pub fn through(&self, def_eff: f64) -> f64 {
        1.0 - self.max * (1.0 - (-self.factor * def_eff.max(0.0) / self.divisor).exp())
    }

    /// The FRACTIONAL cap applied to a finished hit: `min(dmg, cap ×
    /// targetMaxHp)`, the game's `-(CALCULATED_DMG - cap*HP)` subtraction.
    /// `CALCULATED_DMG` reads as the finished hit, so this shape stays at the
    /// end of the chain. Unmeasured live — see the caveat in
    /// docs/reference/data/max-hp-damage-caps.md before trusting the point at
    /// which it lands.
    fn capped(&self, dmg: f64, target_max_hp: f64) -> f64 {
        let mut out = dmg;
        if let Some(cap) = self.max_hp_damage_cap {
            if target_max_hp > 0.0 {
                out = out.min(cap * target_max_hp);
            }
        }
        // The Demon Lords' flat cap shares this point in the chain: their
        // descriptions say plainly "damage ... cannot exceed", with none of
        // the Chimera's "initial".
        if let Some(flat) = self.max_hp_damage_cap_flat {
            out = out.min(flat.max(0.0));
        }
        out
    }

    /// The ABSOLUTE cap applied to the RAW FORMULA VALUE, before crit, books,
    /// amps, affinity and mitigation — `min(raw, flat)`. The Chimera's
    /// `-(DMG_MUL - <constant>)` clamps the initial damage and the multiplier
    /// chain then scales that capped base, so a real hit exceeds the stated
    /// cap and two identical casts differ. Measured live (four Husk
    /// `12102` casts across two difficulties) and stated by Plarium:
    /// "the restriction applies to the initial amount of damage before all the
    /// contributing factors get calculated". See
    /// docs/reference/data/max-hp-damage-caps.md.
    fn capped_base(&self, raw: f64) -> f64 {
        match self.max_hp_damage_cap_initial {
            Some(flat) => raw.min(flat.max(0.0)),
            None => raw,
        }
    }
}

pub(crate) struct Ctx<'a> {
    pub(crate) vocab: &'a Vocab,
    pub(crate) attacker: &'a UnitCtx,
    pub(crate) target: &'a UnitCtx,
    pub(crate) battle: &'a BattleCtx,
    pub(crate) skill_level: f64,
}

/// Damage effects with complementary-condition twins folded into ONE
/// unconditional effect: two effects identical in formula, hit count and proc
/// chance whose conditions are STRUCTURAL negations (`C` vs `!C`,
/// or a comparison vs its dual — [`negates`], verified on the parsed ASTs,
/// never on strings) fire exactly once
/// whatever `C` says. The kit pattern behind it: "with shield / without
/// shield" branches that deal the same damage either way (Titus A2 & co.) —
/// without the fold both branches read situational and the skill can't be
/// scored at all. Non-damage effects pass through untouched.
pub(crate) fn fold_complementary_damage(skill: &SkillDef, damage_kind: &str) -> SkillDef {
    let mut folded = skill.clone();
    let n = folded.effects.len();
    let mut drop = vec![false; n];
    let mut unconditional = vec![false; n];
    for i in 0..n {
        if drop[i] || unconditional[i] || folded.effects[i].kind != damage_kind {
            continue;
        }
        let a = &folded.effects[i];
        let Some(ca) = &a.condition else { continue };
        let Ok(ast_a) = Expr::parse_lenient(ca) else { continue };
        for j in (i + 1)..n {
            if drop[j] {
                continue;
            }
            let b = &folded.effects[j];
            // The TARGET may differ: Anaxia's twins hit one enemy, or all of
            // them once her counter is full — every enemy hit still takes the
            // same damage, which is what a profile scores. The first twin's
            // target is kept.
            let same = b.kind == damage_kind
                && b.mult == a.mult
                && b.count == a.count
                && b.chance == a.chance;
            if !same {
                continue;
            }
            let Some(cb) = &b.condition else { continue };
            let Ok(ast_b) = Expr::parse_lenient(cb) else { continue };
            if negates(&ast_a, &ast_b) {
                drop[j] = true;
                unconditional[i] = true;
                break; // one partner per effect — a third branch stays as-is
            }
        }
    }
    let mut idx = 0;
    folded.effects.retain(|_| {
        let keep = !drop[idx];
        idx += 1;
        keep
    });
    let mut idx = 0;
    for (i, keep_unconditional) in unconditional.iter().enumerate() {
        if drop[i] {
            continue;
        }
        if *keep_unconditional {
            folded.effects[idx].condition = None;
        }
        idx += 1;
    }
    folded
}

/// Whether `b` is the structural negation of `a`: `C` vs `!C`, or one
/// comparison against its dual over the SAME operands (`X==2` vs `X!=2`,
/// `X<k` vs `X>=k`, `X>k` vs `X<=k`). Anaxia's kit writes its "with / without
/// the counter" twins the second way — read as two unrelated conditions,
/// every one of her skills went unscorable.
fn negates(a: &Expr, b: &Expr) -> bool {
    use crate::expr::BinOp as B;
    if *b == Expr::Not(Box::new(a.clone())) || *a == Expr::Not(Box::new(b.clone())) {
        return true;
    }
    let (Expr::Bin(oa, la, ra), Expr::Bin(ob, lb, rb)) = (a, b) else { return false };
    let dual = matches!(
        (oa, ob),
        (B::Eq, B::Ne)
            | (B::Ne, B::Eq)
            | (B::Lt, B::Ge)
            | (B::Ge, B::Lt)
            | (B::Gt, B::Le)
            | (B::Le, B::Gt)
    );
    dual && la == lb && ra == rb
}

/// Whether a damage formula SCALES ON THE TARGET'S MAX HP — the engine's own
/// `reletionEffectScalesByTargetHp` flag, decided structurally instead of by
/// matching formula text: a free name of the parsed expression resolves,
/// through the SSOT vocabulary, to the TARGET's `MaxHp` or `BaseMaxHp` slot.
///
/// Reading the vocabulary (rather than listing `TRG_HP`/`TRG_B_HP`) is what
/// keeps a future patch's new token working the moment the SSOT maps it, and
/// what keeps the game strings out of this crate.
pub(crate) fn scales_by_target_max_hp(formula: &str, vocab: &Vocab) -> bool {
    let Ok(ast) = Expr::parse_lenient(formula) else { return false };
    let mut names = BTreeSet::new();
    ast.free_names(&mut names);
    names.iter().any(|n| {
        // A plain vocabulary read (`TRG_HP`), or a slot-typed relation var
        // aimed at the target — both are the target's HP to the engine.
        let slot =
            vocab.lookup(n).filter(|(_, from_target)| *from_target).map(|(s, _)| s).or_else(|| {
                match vocab.relation_vars.get(n.as_str()) {
                    Some(crate::vocab::RelationVar::Slot { slot, target: true, .. }) => Some(*slot),
                    _ => None,
                }
            });
        matches!(slot, Some(Slot::MaxHp | Slot::BaseMaxHp))
    })
}

/// The booked damage multiplier at a skill level (1 + the damage books up to
/// `level − 1`) — the same fold [`estimate_skill_with_grants`] applies.
pub fn book_multiplier(skill: &SkillDef, skill_level: i64) -> f64 {
    let booked = (skill_level - 1).clamp(0, skill.books.len() as i64) as usize;
    1.0 + skill.books[..booked].iter().filter(|b| b.damage).map(|b| b.value).sum::<f64>()
}

impl Ctx<'_> {
    fn slot(&self, unit: &UnitCtx, slot: Slot) -> Option<f64> {
        Some(match slot {
            Slot::Attack => unit.attack,
            Slot::Defence => unit.defence,
            Slot::MaxHp => unit.max_hp,
            Slot::Speed => unit.speed,
            Slot::Accuracy => unit.accuracy,
            Slot::Resistance => unit.resistance,
            Slot::BaseAttack => unit.base_attack,
            Slot::BaseDefence => unit.base_defence,
            Slot::BaseMaxHp => unit.base_max_hp,
            Slot::CurHp => unit.cur_hp,
            Slot::HpPercent => {
                if unit.max_hp > 0.0 {
                    unit.cur_hp / unit.max_hp
                } else {
                    return None;
                }
            }
            Slot::MaxStamina => self.battle.max_stamina,
            Slot::Stamina => unit.stamina,
            Slot::BuffCount => unit.buff_count,
            Slot::DebuffCount => unit.debuff_count,
            Slot::Level => unit.level,
            Slot::SkillLevel => self.skill_level,
            Slot::IsBoss => f64::from(unit.is_boss?),
            Slot::IsMinion => f64::from(unit.is_minion?),
            Slot::AliveAllies => self.battle.alive_allies,
            Slot::DeadAllies => self.battle.dead_allies,
            Slot::AliveEnemies => self.battle.alive_enemies,
            Slot::Kills => self.battle.kills,
            Slot::SkillUses => self.battle.skill_uses,
            Slot::HitsOnTarget => self.battle.hits_on_target,
            Slot::HitsTaken => self.battle.hits_taken,
            Slot::IsPvp => f64::from(self.battle.is_pvp?),
            Slot::IsDefaultSkill => f64::from(self.battle.is_default_skill?),
            Slot::DoubleAscend => unit.double_ascend,
            Slot::ShieldsSum => match unit.shield_flat {
                Some(flat) => flat.max(0.0),
                None => unit.shield_frac?.max(0.0) * unit.max_hp,
            },
            // Grant-scoped slots only exist inside a GrantCtx.
            Slot::GrantLevel | Slot::GrantCopies | Slot::IsAoe => return None,
        })
    }
}

impl Ctx<'_> {
    /// `X_KindId` → the kind's code, for the effect-presence helpers.
    fn kind_id_token(&self, name: &str) -> Option<f64> {
        let suffix = self.vocab.effect_kind_id_suffix.as_str();
        if suffix.is_empty() {
            return None;
        }
        name.strip_suffix(suffix).map(kind_code)
    }

    /// An effect-presence helper under the direct-cast reading: owner and
    /// producer are the attacker, the target is the target.
    fn presence(&self, name: &str, args: &[f64], defensive: bool) -> Option<f64> {
        let role = *self.vocab.effect_presence_fns.get(name)?;
        let [code] = args else { return None };
        let unit = match (role, defensive) {
            // Direct cast: the champion casts at the enemy.
            (crate::vocab::EffectRole::Target, false) => self.target,
            (_, false) => self.attacker,
            // Defensive: the enemy hits the champion, who is owner AND target.
            (crate::vocab::EffectRole::Producer, true) => self.target,
            (_, true) => self.attacker,
        };
        has_effect(unit, *code)
    }
}

impl Resolver for Ctx<'_> {
    fn var(&self, name: &str) -> Option<f64> {
        if let Some((slot, from_target)) = self.vocab.lookup(name) {
            let unit = if from_target { self.target } else { self.attacker };
            return self.slot(unit, slot);
        }
        if let Some(code) = self.kind_id_token(name) {
            return Some(code);
        }
        // Slot-typed relation vars with an explicit side (targetIsBoss,
        // targetLevel, …) are meaningful in plain skill formulas too; the
        // pinned relation CONSTANTS are relation-only and stay unresolved
        // here — but the curated CAST constants (SSOT `castVars`: event
        // counters at zero, cast-state flags) hold for a planned direct
        // cast and resolve last, so a real slot always wins.
        if let Some(crate::vocab::RelationVar::Slot { slot, target, .. }) =
            self.vocab.relation_vars.get(name)
        {
            let unit = if *target { self.target } else { self.attacker };
            return self.slot(unit, *slot);
        }
        self.vocab.cast_vars.get(name).copied()
    }

    fn call(&self, name: &str, args: &[f64]) -> Option<f64> {
        self.presence(name, args, false)
    }
}

/// Resolver for a GRANT's formulas/conditions under the direct-cast relation
/// reading: relation tokens pin to the SSOT `relationVars` table, `REL_TRG_*`
/// collapses onto the target, `DMG_MUL` evaluates as 1 so multiplier formulas
/// yield their delta fraction.
///
/// `defensive` flips the relation around: the OWNER is the relation's target
/// and the enemy produced the effect — the reading of a champion's own
/// damage-taken grants (Improved Parry, Blastproof, Mighty Endurance). Every
/// target-side token then reads the owner, and the SSOT `defensiveReading`
/// constants override the direct-cast pins.
struct GrantCtx<'a> {
    base: &'a Ctx<'a>,
    grant_level: f64,
    grant_copies: f64,
    is_aoe: f64,
    defensive: bool,
}

impl GrantCtx<'_> {
    fn slot(&self, slot: Slot, from_target: bool) -> Option<f64> {
        // Defensive: the relation's target IS the owner, so a target-side
        // read lands on the attacker unit (our champion).
        let unit =
            if from_target && !self.defensive { self.base.target } else { self.base.attacker };
        match slot {
            Slot::DoubleAscend => Some(unit.double_ascend),
            Slot::GrantLevel => Some(self.grant_level),
            Slot::GrantCopies => Some(self.grant_copies),
            Slot::IsAoe => Some(self.is_aoe),
            other => self.base.slot(unit, other),
        }
    }
}

impl Resolver for GrantCtx<'_> {
    fn var(&self, name: &str) -> Option<f64> {
        let v = self.base.vocab;
        if name == v.damage_mul_var || v.calculated_damage.as_ref().is_some_and(|c| c.var == name) {
            return Some(1.0);
        }
        if self.defensive {
            if let Some(x) = v.defensive_reading.get(name) {
                return Some(*x);
            }
        }
        if let Some(code) = self.base.kind_id_token(name) {
            return Some(code);
        }
        // Relation-target tokens ARE the cast's target under this reading.
        let (token, rel_target) = match name.strip_prefix(&v.relation_target_prefix) {
            Some(rest) => (rest, true),
            None => (name, false),
        };
        if let Some(rv) = v.relation_vars.get(token) {
            return match rv {
                crate::vocab::RelationVar::Value { value } => Some(*value),
                // The producer is the champion casting, or the enemy hitting
                // her when read defensively.
                crate::vocab::RelationVar::Slot { slot, producer: true, .. } => {
                    let unit = if self.defensive { self.base.target } else { self.base.attacker };
                    self.base.slot(unit, *slot)
                }
                crate::vocab::RelationVar::Slot { slot, target, .. } => {
                    self.slot(*slot, *target || rel_target)
                }
            };
        }
        if let Some(rest) = token.strip_prefix(&v.target_prefix) {
            let slot = v.vars.get(rest)?;
            return self.slot(*slot, true);
        }
        let slot = v.vars.get(token)?;
        self.slot(*slot, rel_target)
    }

    fn call(&self, name: &str, args: &[f64]) -> Option<f64> {
        self.base.presence(name, args, self.defensive)
    }
}

/// The amplifier stack a set of grants contributes to one cast.
struct Amplifiers<'a> {
    /// Σ of target-DEF modifiers (negative = shred), additive.
    def_mod: f64,
    /// Π of (1 + damage-multiplier deltas).
    dmg_mul: f64,
    /// Grant Damage effects that ride on the cast (Warmaster/Giant Slayer).
    bonus_damage: Vec<(&'a EffectDef, f64, f64)>, // (effect, grant_level, grant_copies)
    /// Grant skills skipped because a formula/condition stayed unresolved.
    unmodeled: Vec<String>,
    /// The tokens those skips could not resolve (raw names, deduplicated) —
    /// what the scenario would have to say for the grant to read.
    unresolved: BTreeSet<String>,
    /// The channels' POTENTIAL: what the effects the scenario currently
    /// leaves at zero (condition false on a scenario slot, or a ramp at a
    /// zero counter) would give when on — the def/mul twins of the actual
    /// channels, evaluated with the scenario's own knobs wildcarded and the
    /// ramp caps read where a formula needs a counter. Excludes effects the
    /// READING decides against (relation pins) and effects already counted.
    potential_def_mod: f64,
    potential_dmg_mul: f64,
    /// The tokens the potential had to read as ONE UNIT to resolve at all
    /// (see [`PerUnit`]) — raw names, for the reading to phrase.
    per_unit: BTreeSet<String>,
    /// A potential was read at a stack counter's full limit.
    full_stacks: bool,
    /// Share of the attacker's ignore-DEF the owner cancels (defensive
    /// reading), and its potential twin.
    ig_cut: f64,
    potential_ig_cut: f64,
}

/// A [`GrantCtx`] with the SCENARIO'S OWN knobs unknown — HP at cast, the
/// counts, the counters, the effect lists, the cast's AoE shape — while the
/// identity of the fight (target kind, PvP, which skill) and the relation
/// pins stay. Evaluating a condition here asks "could the Scenario turn this
/// on?": decided-false means the reading rules it out; open means yes.
struct Hypothetical<'a> {
    inner: &'a GrantCtx<'a>,
}

impl Hypothetical<'_> {
    fn scenario_slot(slot: Slot) -> bool {
        matches!(
            slot,
            Slot::CurHp
                | Slot::HpPercent
                | Slot::BuffCount
                | Slot::DebuffCount
                | Slot::AliveAllies
                | Slot::DeadAllies
                | Slot::AliveEnemies
                | Slot::Kills
                | Slot::SkillUses
                | Slot::HitsOnTarget
                | Slot::HitsTaken
                | Slot::IsAoe
                | Slot::ShieldsSum
        )
    }
}

impl Resolver for Hypothetical<'_> {
    fn var(&self, name: &str) -> Option<f64> {
        let v = self.inner.base.vocab;
        let token = name.strip_prefix(&v.relation_target_prefix).unwrap_or(name);
        let slot = v.lookup(token).map(|(s, _)| s).or_else(|| match v.relation_vars.get(token) {
            Some(crate::vocab::RelationVar::Slot { slot, .. }) => Some(*slot),
            _ => None,
        });
        if slot.is_some_and(Self::scenario_slot) {
            return None;
        }
        self.inner.var(name)
    }

    fn call(&self, name: &str, _args: &[f64]) -> Option<f64> {
        // Effect presence is the Scenario's to set — unknown here.
        let _ = name;
        None
    }
}

/// The hypothetical reading with every token it cannot answer read as ONE
/// UNIT and remembered — a Scenario counter at zero, a per-relic stack
/// counter, the enemy's cooldown turns — so a formula that scales on a
/// counter yields its per-unit worth with the unit named. An effect-presence
/// helper pins to "present" without being a unit: that is "when it
/// applies", which the row already says.
struct PerUnit<'a> {
    inner: &'a Hypothetical<'a>,
    pinned: RefCell<BTreeSet<String>>,
}

impl Resolver for PerUnit<'_> {
    fn var(&self, name: &str) -> Option<f64> {
        self.inner.var(name).or_else(|| {
            self.pinned.borrow_mut().insert(name.to_string());
            Some(1.0)
        })
    }

    fn call(&self, name: &str, args: &[f64]) -> Option<f64> {
        self.inner.call(name, args).or_else(|| {
            if !self.inner.inner.base.vocab.effect_presence_fns.contains_key(name) {
                self.pinned.borrow_mut().insert(format!("{name}()"));
            }
            Some(1.0)
        })
    }
}

fn collect_amplifiers<'a>(grants: &[Grant<'a>], ctx: &Ctx<'_>, is_aoe: bool) -> Amplifiers<'a> {
    collect_amplifiers_as(grants, ctx, is_aoe, false)
}

/// [`collect_amplifiers`] under either relation reading — `defensive` reads
/// the grants as the OWNER being hit (see [`GrantCtx`]).
fn collect_amplifiers_as<'a>(
    grants: &[Grant<'a>],
    ctx: &Ctx<'_>,
    is_aoe: bool,
    defensive: bool,
) -> Amplifiers<'a> {
    let v = ctx.vocab;
    let mut out = Amplifiers {
        def_mod: 0.0,
        dmg_mul: 1.0,
        bonus_damage: Vec::new(),
        unmodeled: Vec::new(),
        unresolved: BTreeSet::new(),
        potential_def_mod: 0.0,
        potential_dmg_mul: 1.0,
        per_unit: BTreeSet::new(),
        full_stacks: false,
        ig_cut: 0.0,
        potential_ig_cut: 0.0,
    };
    for g in grants {
        let gctx = GrantCtx {
            base: ctx,
            grant_level: g.level,
            grant_copies: g.copies,
            is_aoe: if is_aoe { 1.0 } else { 0.0 },
            defensive,
        };
        let mut skipped = false;
        for e in &g.skill.effects {
            let is_def = e.kind == v.defence_mod_kind;
            // A change to the finished hit reads like a multiplier on it.
            let is_mul = e.kind == v.damage_mul_kind
                || v.calculated_damage.as_ref().is_some_and(|c| c.kind == e.kind);
            let is_dmg = e.kind == v.damage_kind;
            // A cut to the attacker's ignore-DEF only means something when
            // the owner is the one being hit.
            let is_cut = defensive && v.ignore_defence_mod_kind.as_deref() == Some(e.kind.as_str());
            if !is_def && !is_mul && !is_dmg && !is_cut {
                continue;
            }
            if !is_dmg && !e.fires_on_hits(v) {
                continue;
            }
            let chan = if is_def {
                Chan::Def
            } else if is_cut {
                Chan::Cut
            } else {
                Chan::Mul
            };
            // Condition first — false or unresolved both leave the effect out;
            // unresolved additionally flags the grant as not-fully-modeled.
            if let Some(cond) = &e.condition {
                match Expr::parse_lenient(cond) {
                    Ok(ast) => {
                        let mut un = BTreeSet::new();
                        match ast.eval(&gctx, &mut un) {
                            Some(x) if x == 0.0 => {
                                // Off in THIS scenario — but is it the
                                // scenario's call? Then its value is the
                                // grant's potential.
                                if !is_dmg {
                                    potential(
                                        &gctx,
                                        e,
                                        &g.skill.effects,
                                        Some(&ast),
                                        chan,
                                        &mut out,
                                    );
                                }
                                continue;
                            }
                            Some(_) => {}
                            None => {
                                // A gate on a stack counter (Gorecrescent:
                                // `counter >= 1` after a kill) is not battle
                                // data to wait for: read at its limit, and if
                                // the gate then opens the effect is a
                                // potential like any other — Never / % /
                                // Always say how often it holds.
                                let opens = at_full_stacks(&gctx, cond, &g.skill.effects)
                                    .is_some_and(|x| x != 0.0);
                                if opens {
                                    if !is_dmg {
                                        potential(&gctx, e, &g.skill.effects, None, chan, &mut out);
                                    }
                                    continue;
                                }
                                skipped = true;
                                out.unresolved.extend(un);
                                continue;
                            }
                        }
                    }
                    Err(_) => {
                        skipped = true;
                        continue;
                    }
                }
            }
            if is_dmg {
                out.bonus_damage.push((e, g.level, g.copies));
                continue;
            }
            let Some(mult) = &e.mult else { continue };
            let mut un = BTreeSet::new();
            match Expr::parse_lenient(mult).ok().and_then(|a| a.eval(&gctx, &mut un)) {
                Some(delta) if delta != 0.0 => match chan {
                    Chan::Def => out.def_mod += delta,
                    Chan::Mul => out.dmg_mul *= 1.0 + delta,
                    Chan::Cut => out.ig_cut += delta,
                },
                // A ramp at a zero counter: on, but nothing yet — its cap is
                // the potential.
                Some(_) => {
                    potential(&gctx, e, &g.skill.effects, None, chan, &mut out);
                }
                None => {
                    skipped = true;
                    // The estimate stays a floor (the grant is unmodeled),
                    // but the row can still say what one unit of the
                    // counter is worth — see `potential`'s last pass. Read
                    // in full (its ceiling, its full stacks), THIS effect's
                    // tokens are no longer unknown.
                    if !potential(&gctx, e, &g.skill.effects, None, chan, &mut out) {
                        out.unresolved.extend(un);
                    }
                }
            }
        }
        if skipped {
            out.unmodeled.push(g.skill.name.clone().unwrap_or_else(|| format!("#{}", g.skill.id)));
        }
    }
    out
}

/// `mult` with every stack counter it reads replaced by that counter's limit
/// — taken from the sibling filler effect whose condition the reading does
/// not rule out (one filler per awakening rank / relic level). None when the
/// formula reads no counter with a known limit.
fn full_stacks(gctx: &GrantCtx<'_>, mult: &str, siblings: &[EffectDef]) -> Option<String> {
    let v = gctx.base.vocab;
    let names = v.stack_counter.as_ref()?;
    let hypo = Hypothetical { inner: gctx };
    let prefix = format!("{}(", names.read_fn);
    let mut out = mult.to_string();
    for f in siblings.iter().filter(|f| f.kind == names.setter_kind) {
        if let Some(c) = &f.condition {
            let ruled_out = Expr::parse_lenient(c)
                .ok()
                .and_then(|a| a.eval(&hypo, &mut BTreeSet::new()))
                .is_some_and(|x| x == 0.0);
            if ruled_out {
                continue;
            }
        }
        let Some(fill) = &f.mult else { continue };
        let Some(token) = fill.find(&prefix).and_then(|i| {
            let rest = &fill[i + prefix.len()..];
            rest.find(')').map(|j| &rest[..j])
        }) else {
            continue;
        };
        // The limit: the filler's ValueRange max, else the guard its own
        // condition puts on the counter (`HeroCounterWithId(X)<30` — Scroll
        // of the Unseen states its 30 only there).
        let read = format!("{prefix}{token})");
        let guard = || {
            let c = f.condition.as_deref()?;
            let rest = c[c.find(&read)? + read.len()..].trim_start();
            let rest = rest.strip_prefix("<=").or_else(|| rest.strip_prefix('<'))?;
            let n: String = rest
                .trim_start()
                .chars()
                .take_while(|ch| ch.is_ascii_digit() || *ch == '.')
                .collect();
            n.parse::<f64>().ok()
        };
        let Some(limit) = f
            .cap_max(v)
            .and_then(|m| Expr::parse_lenient(m).ok()?.eval(gctx, &mut BTreeSet::new()))
            .or_else(guard)
        else {
            continue;
        };
        out = out.replace(&read, &format!("({limit})"));
    }
    (out != mult).then_some(out)
}

/// `f` read at full stacks ([`full_stacks`]) under the hypothetical reading;
/// None when it reads no counter with a known limit, or still cannot resolve.
fn at_full_stacks(gctx: &GrantCtx<'_>, f: &str, siblings: &[EffectDef]) -> Option<f64> {
    let full = full_stacks(gctx, f, siblings)?;
    Expr::parse_lenient(&full).ok()?.eval(&Hypothetical { inner: gctx }, &mut BTreeSet::new())
}

/// Adds one zero-reading effect's POTENTIAL to the amplifier stack: skipped
/// when the reading itself decides the condition false with the Scenario's
/// knobs unknown (a relation pin, an identity flag — not the Scenario's to
/// change); otherwise the multiplier under that hypothetical, else the ramp
/// cap the effect declares. Nothing added when neither resolves. True when
/// the effect was read IN FULL — its ceiling or its full stacks — so the
/// tokens its plain reading missed are no longer unknown.
fn potential(
    gctx: &GrantCtx<'_>,
    e: &EffectDef,
    siblings: &[EffectDef],
    cond: Option<&Expr>,
    chan: Chan,
    out: &mut Amplifiers<'_>,
) -> bool {
    let hypo = Hypothetical { inner: gctx };
    let mut un = BTreeSet::new();
    if let Some(c) = cond {
        if c.eval(&hypo, &mut un) == Some(0.0) {
            return false;
        }
    }
    let Some(mult) = &e.mult else { return false };
    let Ok(ast) = Expr::parse_lenient(mult) else { return false };
    let mut delta = ast.eval(&hypo, &mut un).filter(|d| *d != 0.0);
    let mut in_full = false;
    if delta.is_none() {
        // The formula needs a counter: read the ceiling the effect declares
        // (evaluated in the REAL context — caps are plain constants).
        delta = e
            .cap_formulas(gctx.base.vocab)
            .into_iter()
            .filter_map(|f| Expr::parse_lenient(f).ok()?.eval(gctx, &mut BTreeSet::new()))
            .find(|d| *d != 0.0);
        in_full = delta.is_some();
    }
    if delta.is_none() {
        // A per-hero stack counter: its limit sits on the sibling effect that
        // FILLS it (SSOT `_stackCounterComment`), so read it at full stacks.
        delta = at_full_stacks(gctx, mult, siblings).filter(|d| *d != 0.0);
        in_full = delta.is_some();
        out.full_stacks |= in_full;
    }
    if delta.is_none() {
        // Neither: the formula scales on a counter the app cannot read (a
        // per-relic stack, the enemy's cooldown turns) or a Scenario count
        // left at zero with no cap declared. Read it PER UNIT — every such
        // token one — and remember which, so the row prints "+3% damage
        // per stack" rather than nothing.
        let per_unit = PerUnit { inner: &hypo, pinned: RefCell::new(BTreeSet::new()) };
        if let Some(d) = ast.eval(&per_unit, &mut BTreeSet::new()).filter(|d| *d != 0.0) {
            delta = Some(d);
            out.per_unit.extend(per_unit.pinned.into_inner());
        }
    }
    let Some(delta) = delta else { return false };
    match chan {
        Chan::Def => out.potential_def_mod += delta,
        Chan::Mul => out.potential_dmg_mul *= 1.0 + delta,
        Chan::Cut => out.potential_ig_cut += delta,
    }
    in_full
}

/// Which amplifier channel an effect feeds.
#[derive(Clone, Copy)]
enum Chan {
    /// The target's DEF modifier (negative = ignore).
    Def,
    /// The hit's multiplier.
    Mul,
    /// The share of the attacker's ignore-DEF the OWNER cancels when hit
    /// (SSOT `ignoreDefenceModKind`; defensive reading only).
    Cut,
}

// --------------------------------- estimates ---------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EffectEstimate {
    pub effect_id: i64,
    pub kind: String,
    pub hits: i64,
    /// Non-crit / crit totals across all hits, post-mitigation. `None` when the
    /// formula didn't fully resolve.
    pub min: Option<f64>,
    pub max: Option<f64>,
    /// The effect's Condition didn't resolve → numbers are situational
    /// ("only when …"), excluded from the skill total.
    pub situational: bool,
    /// The condition resolved to FALSE in this context → excluded entirely.
    pub excluded: bool,
    pub condition: Option<String>,
    pub chance: Option<f64>,
    /// Tokens the context couldn't fill (empty = exact).
    pub unresolved: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillEstimate {
    pub skill_id: i64,
    /// Sum over resolved, non-situational damage effects.
    pub min: f64,
    pub max: f64,
    /// True when any damage effect stayed unresolved or situational — the
    /// total is a floor, not the whole story.
    pub partial: bool,
    pub effects: Vec<EffectEstimate>,
    /// Book damage multiplier that was applied (1.0 = unbooked).
    pub book_multiplier: f64,
    /// Affinity relation applied: "strong" / "weak" / "neutral"; `None` when
    /// either side's affinity is unknown (estimate is then affinity-neutral).
    pub affinity: Option<&'static str>,
    /// Σ of applied target-DEF modifiers from grants (negative = shred).
    pub def_shred: f64,
    /// Π of applied damage-multiplier grants (1.0 = none).
    pub dmg_amp: f64,
    /// Grant skills whose formulas/conditions stayed unresolved — their
    /// contribution is missing from the numbers (the estimate is a floor).
    pub unmodeled: Vec<String>,
    /// The game's OWN answer (a shadow processor ran the cast): `min == max`
    /// is the damage that WILL land, and `answer` carries what else the cast
    /// does. False on a formula estimate.
    #[serde(default)]
    pub exact: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub answer: Option<ExactAnswer>,
}

/// What an exact cast does beyond its damage on the target.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExactAnswer {
    /// The target dies to this cast.
    pub lethal: bool,
    /// The target's HP after it, as the engine left it.
    pub hp_left: f64,
    /// Every status the cast placed or failed to place, on any unit.
    pub effects: Vec<ExactEffect>,
    /// The actor's own turn-meter change from the cast (an A1's +25%).
    pub turn_meter: f64,
    /// The actor is up again right after — an extra turn.
    pub extra_turn: bool,
    /// Healing the cast did, summed over every unit.
    pub healed: f64,
    /// Damage across EVERY unit the cast reached (a skill that hits the whole
    /// side answers more than its target's number).
    #[serde(default)]
    pub total_damage: f64,
    /// Units other than the actor whose casts the engine ran inside this one
    /// — an ally attack's helpers, a counter — by battle id.
    #[serde(default)]
    pub helpers: Vec<i64>,
    /// The cast was AIMED at this target. False where a cast aimed at
    /// another one reached it too (a skill that hits the whole side, asked
    /// once): what it does aimed here may differ — a skill with a bonus on
    /// its own target — and is asked when this target is pointed at.
    #[serde(default)]
    pub aimed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExactEffect {
    pub effect_type_id: i64,
    /// The effect's label as the board names it (`None` when unknown).
    #[serde(default)]
    pub name: Option<String>,
    pub target_id: i64,
    pub applied: bool,
    /// The engine's fail reason when not applied (0 = none).
    pub fail: i64,
}

/// [`estimate_skill_with_grants`] without any amplifier grants. Tests only.
#[cfg(test)]
fn estimate_skill(
    skill: &SkillDef,
    vocab: &Vocab,
    mitigation: Mitigation,
    attacker: &UnitCtx,
    target: &UnitCtx,
    battle: &BattleCtx,
    skill_level: i64,
) -> SkillEstimate {
    estimate_skill_with_grants(skill, vocab, mitigation, attacker, target, battle, skill_level, &[])
}

/// Estimates one skill cast by `attacker` against `target`, applying the
/// attacker's granted amplifiers (masteries, set skills, relic bonuses,
/// blessings — DEF shred, damage multipliers, Warmaster-style riders).
///
/// `skill_level` is the skill's CURRENT level (books applied = level − 1
/// entries of `books`, the game's own per-level list). Target-side DEFENSIVE
/// grants (damage reduction the victim carries) are not folded in yet.
#[allow(clippy::too_many_arguments)]
pub fn estimate_skill_with_grants(
    skill: &SkillDef,
    vocab: &Vocab,
    mitigation: Mitigation,
    attacker: &UnitCtx,
    target: &UnitCtx,
    battle: &BattleCtx,
    skill_level: i64,
    attacker_grants: &[Grant<'_>],
) -> SkillEstimate {
    // "Fires either way" branch pairs collapse before anything else — see
    // [`fold_complementary_damage`].
    let skill = &fold_complementary_damage(skill, &vocab.damage_kind);
    let ctx = Ctx { vocab, attacker, target, battle, skill_level: skill_level as f64 };
    let is_aoe = skill.effects.iter().any(|e| {
        e.kind == vocab.damage_kind && e.target_type.as_deref() == Some(&vocab.aoe_target_type)
    });
    let amps = collect_amplifiers(attacker_grants, &ctx, is_aoe);
    let book_multiplier = book_multiplier(skill, skill_level);

    // Effective DEF: the Ignore-DEF stat and grant DEF-modifiers (Helmsmasher,
    // Savage-style sets, Crushing Rend, relic shreds) stack additively on the
    // same channel; the result can't go below zero.
    let def_factor = (1.0 - attacker.ignore_defence + amps.def_mod).clamp(0.0, 2.0);
    let def_eff = target.defence * def_factor;
    let through = mitigation.through(def_eff);

    // Affinity (SSOT rules; both sides unknown → neutral, reported as None).
    use crate::vocab::AffinityRel;
    let rules = &vocab.affinity;
    let rel = rules.relation(attacker.affinity.as_deref(), target.affinity.as_deref());
    let affinity = match (&attacker.affinity, &target.affinity) {
        (Some(_), Some(_)) => Some(match rel {
            AffinityRel::Strong => "strong",
            AffinityRel::Weak => "weak",
            AffinityRel::Neutral => "neutral",
        }),
        _ => None,
    };
    // Strong affinity raises effective crit rate; weak multiplies everything,
    // and its glancing chance drags the floor down further.
    let crit_eff =
        attacker.crit_chance + if rel == AffinityRel::Strong { rules.crit_rate_bonus } else { 0.0 };
    let (aff_all, aff_floor, aff_ceil) = match rel {
        AffinityRel::Strong => (1.0, 1.0, 1.0 + rules.strong_hit_bonus),
        AffinityRel::Weak => (1.0 - rules.weak_damage_penalty, 1.0 - rules.weak_hit_penalty, 1.0),
        AffinityRel::Neutral => (1.0, 1.0, 1.0),
    };

    let mut effects = Vec::new();
    let (mut total_min, mut total_max) = (0.0, 0.0);
    let mut partial = false;

    for e in &skill.effects {
        if e.kind != vocab.damage_kind {
            continue;
        }
        let mut unresolved = BTreeSet::new();

        let (mut situational, mut excluded) = (false, false);
        if let Some(cond) = &e.condition {
            match Expr::parse_lenient(cond) {
                Ok(ast) => {
                    let mut cond_un = BTreeSet::new();
                    match ast.eval(&ctx, &mut cond_un) {
                        Some(v) if v == 0.0 => excluded = true,
                        Some(_) => {}
                        None => situational = true,
                    }
                }
                Err(_) => situational = true,
            }
        }

        let base = e.mult.as_deref().and_then(|src| match Expr::parse_lenient(src) {
            Ok(ast) => ast.eval(&ctx, &mut unresolved),
            Err(_) => {
                unresolved.insert(format!("unparsed: {src}"));
                None
            }
        });

        // Max-HP-scaled hits are clamped by the target's own cap passive, and
        // the two cap SHAPES land at different points in the chain:
        //
        // - the ABSOLUTE shape (Chimera, `-(DMG_MUL - <constant>)`) clamps the
        //   INITIAL formula value; crit, books, amps, affinity and mitigation
        //   then scale that capped base, so a real hit exceeds the stated cap
        //   and two identical casts differ. Measured live.
        // - the FRACTIONAL shape (`-(CALCULATED_DMG - cap*HP)`) reads as the
        //   finished hit and stays at the end. Unmeasured; left as it was.
        //
        // Both are per HIT, so the per-hit value is what `Count` multiplies.
        // See docs/reference/data/max-hp-damage-caps.md.
        let hits = e.count.max(1) as f64;
        let capped_hit = |v: f64| mitigation.capped(v / hits, target.max_hp) * hits;
        let by_max_hp = e.mult.as_deref().is_some_and(|src| scales_by_target_max_hp(src, vocab));

        let (min, max) = match base {
            Some(b) => {
                // The flat cap binds the raw formula value, per hit, before
                // anything downstream multiplies it.
                let b = if by_max_hp { mitigation.capped_base(b.max(0.0)) } else { b.max(0.0) };
                let raw = b * hits * book_multiplier * aff_all * amps.dmg_mul;
                let crit = raw * (1.0 + attacker.crit_damage.max(0.0)) * through;
                // At the (affinity-adjusted) crit cap every hit crits — the
                // floor is a crit; a weak matchup's glancing chance still
                // drags it down, a strong hit only ever raises the ceiling.
                let floor = if crit_eff >= 1.0 - 1e-9 { crit } else { raw * through };
                let lo = floor * aff_floor * (1.0 - mitigation.variance);
                let hi = crit * aff_ceil * (1.0 + mitigation.variance);
                if by_max_hp {
                    (Some(capped_hit(lo)), Some(capped_hit(hi)))
                } else {
                    (Some(lo), Some(hi))
                }
            }
            None => (None, None),
        };

        if !excluded && !situational {
            match (min, max) {
                (Some(lo), Some(hi)) => {
                    // A proc chance below certainty widens the range: the
                    // effect may simply not happen (min), or land fully (max)
                    // — never averaged into a number no real hit shows.
                    if e.chance.is_none_or(|c| c >= 1.0) {
                        total_min += lo;
                    }
                    total_max += hi;
                }
                _ => partial = true,
            }
        } else if situational {
            partial = true;
        }

        effects.push(EffectEstimate {
            effect_id: e.id,
            kind: e.kind.clone(),
            hits: e.count.max(1),
            min,
            max,
            situational,
            excluded,
            condition: e.condition.clone(),
            chance: e.chance,
            unresolved: unresolved.into_iter().collect(),
        });
    }

    // Grant damage riders (Warmaster / Giant Slayer): flat target-max-HP hits,
    // conventionally unaffected by DEF/crit/books. Their proc chances are
    // undecodable today, so they raise only the ceiling (counted once per
    // cast — multi-hit Giant Slayer procs make the true ceiling higher still).
    for (e, level, copies) in &amps.bonus_damage {
        let gctx = GrantCtx {
            base: &ctx,
            grant_level: *level,
            grant_copies: *copies,
            is_aoe: if is_aoe { 1.0 } else { 0.0 },
            defensive: false,
        };
        let mut un = BTreeSet::new();
        let bonus = e
            .mult
            .as_deref()
            .and_then(|src| Expr::parse_lenient(src).ok())
            .and_then(|a| a.eval(&gctx, &mut un))
            .map(|b| b.max(0.0));
        // A rider that scales on the target's max HP is a max-HP-scaled effect
        // like any other — the boss passive does not care who produced it.
        let bonus = bonus.map(|b| {
            if e.mult.as_deref().is_some_and(|src| scales_by_target_max_hp(src, vocab)) {
                // A rider carries NO multiplier chain — no crit, no books, no
                // DEF — so its formula value IS its finished hit and both cap
                // shapes land on the same number. Running it through the
                // initial clamp too is what keeps the Chimera clamping riders
                // at all: her cap lives in `max_hp_damage_cap_initial`, which
                // `capped` alone never reads.
                mitigation.capped(mitigation.capped_base(b), target.max_hp)
            } else {
                b
            }
        });
        if let Some(b) = bonus {
            total_max += b;
            effects.push(EffectEstimate {
                effect_id: e.id,
                kind: e.kind.clone(),
                hits: 1,
                min: None,
                max: Some(b),
                situational: false,
                excluded: false,
                condition: e.condition.clone(),
                chance: e.chance,
                unresolved: Vec::new(),
            });
        }
    }
    partial |= !amps.unmodeled.is_empty();

    SkillEstimate {
        skill_id: skill.id,
        min: total_min,
        max: total_max,
        partial,
        effects,
        book_multiplier,
        affinity,
        def_shred: amps.def_mod,
        dmg_amp: amps.dmg_mul,
        unmodeled: amps.unmodeled,
        exact: false,
        answer: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Alaz (key 863) and Sabrael (key 1042) both wear the digit over their
    /// own first-form id — not one fixed offset.
    #[test]
    fn a_second_body_wears_the_digit_over_the_first_bodys_id() {
        assert_eq!(metamorph_split(8, 86301), (1, 86301));
        assert_eq!(metamorph_split(8, 886301), (2, 86301));
        assert_eq!(metamorph_split(8, 104204), (1, 104204));
        assert_eq!(metamorph_split(8, 8104204), (2, 104204));
        // A Chimera form, and a plain kit at slot 10: no second body.
        assert_eq!(metamorph_split(8, 2214010), (1, 2214010));
        assert_eq!(metamorph_type(8, 10, 8220), 88220);
        assert_eq!(metamorph_type(8, 10, 10426), 810426);
    }

    fn vocab() -> Vocab {
        // The real vocabulary, from the embedded SSOT — the schema test that
        // this parses IS the guarantee gamelink relies on.
        let surface: serde_json::Value =
            serde_json::from_str(include_str!("../../../shared/game-surface.json")).unwrap();
        serde_json::from_value(surface["battle"]["formula"].clone()).unwrap()
    }

    /// The skill's own cast target beats the effect rule: a skill that
    /// lowers ally cooldowns and raises enemy ones (Dance of Time) reads as
    /// enemy from its effects, but casts on an ally. Without a token the
    /// effect rule still decides.
    #[test]
    fn cast_target_token_decides_the_side() {
        use crate::vocab::TargetSide;
        let v = vocab();
        let enemy_effect = EffectDef {
            id: 1,
            kind: "Damage".into(),
            condition: None,
            chance: None,
            count: 1,
            mult: None,
            target_type: Some("AllEnemies".into()),
            params: None,
        };
        let mut skill = SkillDef {
            id: 69003,
            name: None,
            description: None,
            active: true,
            visible: true,
            targets: Some("AliveAllies".into()),
            cooldown: 0,
            max_level: 1,
            books: vec![],
            effects: vec![enemy_effect],
        };
        assert_eq!(v.target_side(&skill), TargetSide::Ally);
        skill.targets = None;
        assert_eq!(v.target_side(&skill), TargetSide::Enemy);
        skill.targets = Some("Producer".into());
        assert_eq!(v.target_side(&skill), TargetSide::Selfcast);
        // A REVIVE is its own side: Edge of Death carries a MostInjuredEnemy
        // effect, so both the plain ally bucket and the effect fallback would
        // hand it a living target — the command builds and the battle loop
        // then throws on it, ending the fight.
        skill.targets = Some("DeadAllies".into());
        assert_eq!(v.target_side(&skill), TargetSide::DeadAlly);
        // AllAllies is a living-ally token — until the skill revives the ally
        // it is aimed at (The Webs Whisper): then the fallen are legal too.
        skill.targets = Some("AllAllies".into());
        assert_eq!(v.target_side(&skill), TargetSide::Ally);
        let aimed_revive = EffectDef {
            kind: "Revive".into(),
            target_type: Some("Target".into()),
            ..skill.effects[0].clone()
        };
        skill.effects.push(aimed_revive);
        assert_eq!(v.target_side(&skill), TargetSide::AnyAlly);
        skill.effects.pop();
        // Self-exclusion is its OWN axis, not a fifth side: an except-producer
        // skill is still an ally skill, it just refuses the caster.
        assert!(!v.excludes_producer(&skill));
        skill.targets = Some("AliveAlliesExceptProducer".into());
        assert_eq!(v.target_side(&skill), TargetSide::Ally);
        assert!(v.excludes_producer(&skill));
        // Death's Bargain: any ally, living or fallen, but never the caster.
        skill.targets = Some("AllAlliesExceptProducer".into());
        assert_eq!(v.target_side(&skill), TargetSide::AnyAlly);
        assert!(v.excludes_producer(&skill));
        // Veil hides a target from an enemy skill unless its token says so.
        skill.targets = Some("AliveEnemies".into());
        assert!(!v.sees_veil(&skill));
        skill.targets = Some("AliveEnemiesIncludeInvisible".into());
        assert_eq!(v.target_side(&skill), TargetSide::Enemy);
        assert!(v.sees_veil(&skill));
    }

    fn mitigation() -> Mitigation {
        // Variance 0 keeps the arithmetic cases exact; it gets its own test.
        Mitigation {
            max: 0.85,
            factor: 2.0,
            divisor: 3000.0,
            variance: 0.0,
            max_hp_damage_cap: None,
            max_hp_damage_cap_flat: None,
            max_hp_damage_cap_initial: None,
        }
    }

    /// The max-HP-scaling detector reads the SSOT vocabulary, not the
    /// formula text: the TARGET's HP tokens count, the attacker's own HP
    /// never does (a `HP`-scaled nuker is not what the boss passive clamps),
    /// and a mixed formula counts as soon as ANY term reads the target's.
    #[test]
    fn max_hp_scaling_is_detected_structurally() {
        let v = vocab();
        let by = |f: &str| scales_by_target_max_hp(f, &v);
        // The target's max HP, plain and in the base variant.
        assert!(by("0.4*TRG_HP"), "TRG_HP");
        assert!(by("0.1TRG_B_HP"), "TRG_B_HP (implicit multiplication)");
        // Mixed formulas: Coldheart A3 and Royal Guard are capped hits too.
        assert!(by("TRG_HP*0.1+ATK*1.7"), "Coldheart A3");
        assert!(by("2*ATK+0.1*TRG_HP"), "Royal Guard");
        // The ATTACKER's own HP is a different slot — not this cap.
        assert!(!by("0.26*B_HP"), "own base HP (Taras-style nuker)");
        assert!(!by("4.65*ATK"), "Kael A2");
        assert!(!by("0.3*TRG_DEF"), "target DEF, not HP");
        // The target's CURRENT HP is not its MAX HP.
        assert!(!by("0.5*TRG_CUR_HP"), "target current HP");
    }

    /// The cap clamps a max-HP hit to `cap × target max HP` and leaves
    /// everything else alone — the game's `-(CALCULATED_DMG - cap*HP)`.
    #[test]
    fn the_boss_cap_clamps_only_max_hp_damage() {
        let v = vocab();
        let capped = Mitigation { max_hp_damage_cap: Some(0.1), ..mitigation() };
        // A 40%-of-max-HP hit against a 1,000,000 HP boss: 400k raw, capped
        // to 10% = 100k. Zero DEF so mitigation is a no-op and the
        // arithmetic is the cap's alone.
        let target = UnitCtx {
            max_hp: 1_000_000.0,
            cur_hp: 1_000_000.0,
            defence: 0.0,
            ..Default::default()
        };
        let attacker = UnitCtx { attack: 3000.0, crit_damage: 0.0, ..Default::default() };
        let battle = BattleCtx::default();
        let skill = |mult: &str, count: i64| SkillDef {
            id: 1,
            name: None,
            description: None,
            active: true,
            visible: true,
            targets: None,
            cooldown: 0,
            max_level: 1,
            books: Vec::new(),
            effects: vec![EffectDef {
                id: 1,
                kind: v.damage_kind.clone(),
                condition: None,
                chance: None,
                count,
                mult: Some(mult.to_string()),
                target_type: None,
                params: None,
            }],
        };
        let est = |m: Mitigation, f: &str, n: i64| {
            estimate_skill(&skill(f, n), &v, m, &attacker, &target, &battle, 1).max
        };
        // Uncapped reads the full 400k; capped reads exactly 100k.
        assert!((est(mitigation(), "0.4*TRG_HP", 1) - 400_000.0).abs() < 1e-6);
        assert!((est(capped, "0.4*TRG_HP", 1) - 100_000.0).abs() < 1e-6);
        // A hit already under the cap is untouched (5% < 10%).
        assert!((est(capped, "0.05*TRG_HP", 1) - 50_000.0).abs() < 1e-6);
        // ATK-scaled damage never sees the clamp, however large.
        assert!((est(capped, "500*ATK", 1) - 1_500_000.0).abs() < 1e-6);
        // The clamp is PER HIT: 3 hits of a 40% formula give 3 × the cap,
        // not one — the game clamps each CALCULATED_DMG separately.
        assert!((est(capped, "0.4*TRG_HP", 3) - 300_000.0).abs() < 1e-6);

        // THE ABSOLUTE SHAPE — the Chimera/Demon Lord passives, which state
        // the clamp in HP rather than as a share of the boss's own bar
        // (`-(DMG_MUL - <constant>)`). Against this 1,000,000 HP target a
        // 180,000 cap binds well below the fractional one would.
        let flat = Mitigation { max_hp_damage_cap_flat: Some(180_000.0), ..mitigation() };
        assert!((est(flat, "0.4*TRG_HP", 1) - 180_000.0).abs() < 1e-6);
        // Still only max-HP damage, and still per hit.
        assert!((est(flat, "500*ATK", 1) - 1_500_000.0).abs() < 1e-6);
        assert!((est(flat, "0.4*TRG_HP", 3) - 540_000.0).abs() < 1e-6);
        // A hit under the flat cap is untouched.
        assert!((est(flat, "0.1*TRG_HP", 1) - 100_000.0).abs() < 1e-6);
        // With BOTH set each shape binds at its own point in the chain — the
        // flat one on the formula value, the fractional one on the finished
        // hit — and a hit clears both. These fixtures have a neutral chain
        // (zero crit, zero DEF), so the two land on the same number and the
        // stricter is what shows; `the_flat_cap_binds_the_base_then_the_chain_
        // scales_it` is the case that tells the orderings apart.
        let both = Mitigation {
            max_hp_damage_cap: Some(0.1),
            max_hp_damage_cap_flat: Some(180_000.0),
            ..mitigation()
        };
        assert!((est(both, "0.4*TRG_HP", 1) - 100_000.0).abs() < 1e-6);
        let both_flat_tighter = Mitigation {
            max_hp_damage_cap: Some(0.5),
            max_hp_damage_cap_flat: Some(180_000.0),
            ..mitigation()
        };
        assert!((est(both_flat_tighter, "0.9*TRG_HP", 1) - 180_000.0).abs() < 1e-6);
    }

    /// WHERE the flat cap binds, not just that it binds. The Chimera's
    /// `-(DMG_MUL - <constant>)` clamps the INITIAL formula value and the
    /// multiplier chain then scales that capped base, so a real hit EXCEEDS
    /// the stated cap. Measured live across two difficulties;
    /// Plarium: "the restriction applies to the initial amount of damage
    /// before all the contributing factors get calculated, like critical DMG,
    /// buffs, debuffs, passives".
    ///
    /// The fixtures above cannot see this — zero crit and zero DEF make the
    /// chain a no-op, so both orderings agree. This one gives the chain teeth.
    #[test]
    fn the_flat_cap_binds_the_base_then_the_chain_scales_it() {
        let v = vocab();
        let target = UnitCtx {
            max_hp: 1_000_000.0,
            cur_hp: 1_000_000.0,
            defence: 0.0,
            ..Default::default()
        };
        // A real chain: 2.5x crit multiplier (C.DMG 150%).
        let attacker = UnitCtx { attack: 3000.0, crit_damage: 1.5, ..Default::default() };
        let battle = BattleCtx::default();
        let skill = |mult: &str| SkillDef {
            id: 1,
            name: None,
            description: None,
            active: true,
            visible: true,
            targets: None,
            cooldown: 0,
            max_level: 1,
            books: Vec::new(),
            effects: vec![EffectDef {
                id: 1,
                kind: v.damage_kind.clone(),
                condition: None,
                chance: None,
                count: 1,
                mult: Some(mult.to_string()),
                target_type: None,
                params: None,
            }],
        };
        let flat = Mitigation { max_hp_damage_cap_initial: Some(100_000.0), ..mitigation() };
        let hit =
            estimate_skill(&skill("0.4*TRG_HP"), &v, flat, &attacker, &target, &battle, 1).max;
        // Raw formula 400_000 clamps to the 100_000 base, and the 2.5x crit
        // then scales it: 250_000. The hit EXCEEDS the stated cap, which is
        // the whole point — clamping the finished hit would read 100_000.
        assert!(
            (hit - 250_000.0).abs() < 1e-6,
            "flat cap must bind the base, then the chain scales it; got {hit}"
        );
        // A hit already under the cap keeps its full chain untouched.
        let under =
            estimate_skill(&skill("0.05*TRG_HP"), &v, flat, &attacker, &target, &battle, 1).max;
        assert!((under - 125_000.0).abs() < 1e-6, "under-cap hit unchanged; got {under}");
        // The FRACTIONAL shape is unmeasured and deliberately still clamps the
        // finished hit — a fractional cap of 10% reads 100_000 flat, chain and
        // all. If someone ever measures one, this is the assertion to revisit.
        let frac = Mitigation { max_hp_damage_cap: Some(0.1), ..mitigation() };
        let f = estimate_skill(&skill("0.4*TRG_HP"), &v, frac, &attacker, &target, &battle, 1).max;
        assert!((f - 100_000.0).abs() < 1e-6, "fractional shape unchanged; got {f}");
        // The DEMON LORDS share the flat SHAPE but not the ordering — their
        // descriptions say plainly "damage ... cannot exceed", with none of
        // the Chimera's "initial" — so their number clamps the finished hit
        // and reads the bare cap, chain and all.
        let dl = Mitigation { max_hp_damage_cap_flat: Some(100_000.0), ..mitigation() };
        let d = estimate_skill(&skill("0.4*TRG_HP"), &v, dl, &attacker, &target, &battle, 1).max;
        assert!((d - 100_000.0).abs() < 1e-6, "demon-lord flat shape clamps the hit; got {d}");
    }

    /// Set-grant modifiers against the REAL corpus, via the same amplifier
    /// collector the battle estimates use: constants apply once (engine
    /// dedup), `sameSkillCount` formulas scale by copies, AoE-only guards
    /// follow the cast, defensive grants drop out, damage multipliers
    /// evaluate at full HP.
    #[test]
    fn set_skill_mods_cover_the_grant_families() {
        let corpus =
            Corpus::from_json(include_str!("../../../docs/reference/data/skill-formulas.json"))
                .unwrap();
        let v = vocab();
        // Savage/Lethal: constant −0.25, once, AoE-independent.
        assert!((set_skill_mods(&corpus, &v, 100010, 1.0, false, None).0 - 0.25).abs() < 1e-9);
        assert!((set_skill_mods(&corpus, &v, 100010, 2.0, true, None).0 - 0.25).abs() < 1e-9);
        // Cruel: −0.05 × copies.
        assert!((set_skill_mods(&corpus, &v, 100019, 3.0, false, None).0 - 0.15).abs() < 1e-9);
        // Gnadenlos tier 6 (Extra-Savage 6): −0.35.
        assert!((set_skill_mods(&corpus, &v, 100049, 1.0, false, None).0 - 0.35).abs() < 1e-9);
        // Monster Hunter 6: AoE casts only.
        assert!((set_skill_mods(&corpus, &v, 100052, 1.0, true, None).0 - 0.30).abs() < 1e-9);
        assert_eq!(set_skill_mods(&corpus, &v, 100052, 1.0, false, None).0, 0.0);
        // Fury: +10% damage at full HP; Zeal: +12% per copy at full HP.
        assert!((set_skill_mods(&corpus, &v, 100001, 1.0, false, None).1 - 0.10).abs() < 1e-9);
        assert!((set_skill_mods(&corpus, &v, 100042, 2.0, false, None).1 - 0.24).abs() < 1e-9);
        // The TAKEN side: Stalwart cuts AoE hits by 30% (once, however many
        // sets), Defiant 15% per set — and neither touches a single-target hit.
        let me = UnitCtx { max_hp: 1000.0, cur_hp: 1000.0, ..Default::default() };
        let aoe = BattleCtx { enemy_hits_aoe: Some(true), ..Default::default() };
        let single = BattleCtx { enemy_hits_aoe: Some(false), ..Default::default() };
        let taken = |id: i64, copies: f64, b: &BattleCtx| {
            set_skill_taken(&corpus, &v, id, copies, false, &me, &me, b)
        };
        assert!((taken(100018, 1.0, &aoe) - 0.30).abs() < 1e-9);
        assert!((taken(100018, 2.0, &aoe) - 0.30).abs() < 1e-9);
        assert!((taken(100040, 2.0, &aoe) - 0.30).abs() < 1e-9);
        assert_eq!(taken(100018, 1.0, &single), 0.0);
        assert_eq!(taken(100040, 1.0, &single), 0.0);
        // Unknown: the scored cast's shape decides, as for her own grants.
        let unknown = BattleCtx::default();
        assert!(
            (set_skill_taken(&corpus, &v, 100018, 1.0, true, &me, &me, &unknown) - 0.30).abs()
                < 1e-9
        );
        assert_eq!(set_skill_taken(&corpus, &v, 100018, 1.0, false, &me, &me, &unknown), 0.0);
        // Divine Offense: a shield of 15% of the wearer's HP per set.
        assert!((set_skill_shield(&corpus, &v, 100021, 1.0) - 0.15).abs() < 1e-9);
        assert!((set_skill_shield(&corpus, &v, 100021, 2.0) - 0.30).abs() < 1e-9);
        assert_eq!(set_skill_shield(&corpus, &v, 100042, 1.0), 0.0); // Zeal: none
                                                                     // Zeal reads the wearer's HP at cast: half HP, half the bonus.
        let at =
            |frac: f64| UnitCtx { max_hp: 1000.0, cur_hp: 1000.0 * frac, ..Default::default() };
        let (half, quarter, foe, board) = (at(0.5), at(0.25), at(1.0), BattleCtx::default());
        let zeal = |me: &UnitCtx, copies: f64| {
            set_skill_mods(&corpus, &v, 100042, copies, false, Some((me, &foe, &board))).1
        };
        assert!((zeal(&half, 2.0) - 0.12).abs() < 1e-9);
        assert!((zeal(&quarter, 1.0) - 0.03).abs() < 1e-9);
        // Unkillable 9: the attacker-side −0.5 counts, its defensive AoE
        // reduction (owner-is-target) does not.
        assert!((set_skill_mods(&corpus, &v, 100073, 1.0, false, None).0 - 0.5).abs() < 1e-9);
        assert_eq!(set_skill_mods(&corpus, &v, 999_999_999, 1.0, false, None), (0.0, 0.0));
    }

    /// The scenario-gated masteries resolve from the SCENARIO the units
    /// carry, not from a full-HP vacuum: Grim Resolve on the owner's HP
    /// fraction, Single Out on the target's, Opportunist on the target's
    /// effect list, Wrath of the Slain on dead allies, Stoked to Fury on the
    /// owner's debuff count, Bring It Down on the HP compare — and the
    /// DEFENSIVE reading gives Improved Parry / Blastproof / Mighty Endurance
    /// their damage-taken share (Mighty Endurance only while the OWNER is
    /// stunned & co., read off her own list).
    /// A damage term the fight cannot score reads PER UNIT of what it
    /// scales on (Diabolical Dice: +3% per turn of cooldown left on the
    /// enemy) — so the row still says what one unit is worth where the
    /// fight values nothing.
    #[test]
    fn grant_reading_reads_per_unit_potentials() {
        let corpus =
            Corpus::from_json(include_str!("../../../docs/reference/data/skill-formulas.json"))
                .unwrap();
        let v = vocab();
        let battle = BattleCtx { max_stamina: 100.0, ..BattleCtx::default() };
        let attacker = UnitCtx { max_hp: 30_000.0, cur_hp: 30_000.0, ..Default::default() };
        let target = UnitCtx { max_hp: 100_000.0, cur_hp: 100_000.0, ..Default::default() };
        let read = |id: i64, level: f64| {
            grant_reading(&corpus, &v, id, false, &attacker, &target, &battle, level)
        };
        let dice = read(3000086, 5.0);
        assert!(!dice.active);
        assert!(
            (dice.dmul - 0.03).abs() < 1e-9,
            "per unit of the enemy's cooldown turns: {dice:?}"
        );
        assert_eq!(dice.per_unit, vec!["relationTargetCooldownsSum".to_string()]);
    }

    /// A relic's own stat change reads off its ValueRange at its best:
    /// Sinners' Cloak at skill level 6 tops out at 30% of her DEF sheet.
    /// Effects aimed at the target (Temporal Chains slows the ENEMY) and
    /// ladder rungs of other levels add nothing.
    #[test]
    fn stat_reading_reads_a_relics_own_stat_at_its_best() {
        let corpus =
            Corpus::from_json(include_str!("../../../docs/reference/data/skill-formulas.json"))
                .unwrap();
        let v = vocab();
        let battle = BattleCtx::default();
        let me = UnitCtx {
            max_hp: 15_000.0,
            cur_hp: 15_000.0,
            defence: 1_000.0,
            base_defence: 1_000.0,
            resistance: 200.0,
            double_ascend: 6.0,
            ..Default::default()
        };
        let enemy = UnitCtx { max_hp: 100_000.0, cur_hp: 100_000.0, ..Default::default() };
        let (stats, units) = stat_reading(&corpus, &v, 3000049, &me, &enemy, &battle, 6.0);
        assert_eq!(stats.len(), 1, "{stats:?}");
        assert_eq!(stats[0].0, "Defence");
        assert!((stats[0].1 - 300.0).abs() < 1e-6 && units.is_empty(), "{stats:?}");
        // At skill level 1 the rung is 5%.
        let (stats, _) = stat_reading(&corpus, &v, 3000049, &me, &enemy, &battle, 1.0);
        assert!((stats[0].1 - 50.0).abs() < 1e-6, "{stats:?}");
        // Temporal Chains (blessing) changes the TARGET's speed: not hers.
        assert!(stat_reading(&corpus, &v, 600020, &me, &enemy, &battle, 1.0).0.is_empty());
    }

    /// A comparison of her stat whose flip does not resolve as a line (here
    /// a square of her HP) is no gate: its effect stays in the base reading,
    /// exactly as `grant_reading` reads it — it is not dropped from both.
    #[test]
    fn a_gate_that_does_not_resolve_stays_in_the_base() {
        let v = vocab();
        let effect = |id: i64, condition: &str| {
            serde_json::json!({
                "id": id, "kind": v.damage_mul_kind, "condition": condition,
                "mult": format!("0.06*{}", v.damage_mul_var),
            })
        };
        let corpus = Corpus::from_json(
            &serde_json::json!({ "skills": [
                { "id": 1, "effects": [effect(1, "HP*HP>TRG_HP")] },
                { "id": 2, "effects": [effect(1, "HP<TRG_HP")] },
            ]})
            .to_string(),
        )
        .unwrap();
        let battle = BattleCtx::default();
        let me = UnitCtx { max_hp: 15_000.0, cur_hp: 15_000.0, ..Default::default() };
        let enemy = UnitCtx { max_hp: 100_000.0, cur_hp: 100_000.0, ..Default::default() };
        let full = grant_reading(&corpus, &v, 1, false, &me, &enemy, &battle, 1.0);
        assert!(full.active && full.dmul > 0.0, "{full:?}");
        let g = gated_grant_reading(&corpus, &v, 1, false, &me, &enemy, &battle, 1.0);
        assert!(g.gates.is_empty(), "{g:?}");
        assert_eq!(
            (g.base.ig, g.base.dmul, g.base.taken, g.base.active),
            (full.ig, full.dmul, full.taken, full.active)
        );
        // The linear twin of the same comparison does split out.
        let g = gated_grant_reading(&corpus, &v, 2, false, &me, &enemy, &battle, 1.0);
        assert_eq!(g.gates.len(), 1, "{g:?}");
    }

    /// A gate is live by its OWN effect's condition, not the grant's: with
    /// an unconditional amplifier live beside it and the rest of the gated
    /// effect's chain off in this Scenario (her HP is full, it wants it
    /// below half), the gate is a potential at its full worth — not live,
    /// and not lost. With the rest on, the same gate is live.
    #[test]
    fn a_gate_is_live_by_its_own_condition() {
        let v = vocab();
        // Relation-pinned the way the corpus pins them (Bring It Down): her
        // own hit, not the enemy's.
        let effect = |id: i64, condition: Option<&str>, share: f64| {
            serde_json::json!({
                "id": id, "kind": v.damage_mul_kind, "condition": condition,
                "mult": format!("{share}*{}", v.damage_mul_var),
            })
        };
        let corpus = Corpus::from_json(
            &serde_json::json!({ "skills": [{ "id": 1, "effects": [
                effect(1, Some("isOwnerProduceRelatedEffect&&!relationTargetIsAlly"), 0.1),
                effect(
                    2,
                    Some("REL_TRG_HP>HP&&isOwnerProduceRelatedEffect&&!relationTargetIsAlly&&HP_PERC<0.5"),
                    0.06,
                ),
            ]}]})
            .to_string(),
        )
        .unwrap();
        let battle = BattleCtx::default();
        let enemy = UnitCtx { max_hp: 100_000.0, cur_hp: 100_000.0, ..Default::default() };
        let read = |cur_hp: f64| {
            let me = UnitCtx { max_hp: 15_000.0, cur_hp, ..Default::default() };
            gated_grant_reading(&corpus, &v, 1, false, &me, &enemy, &battle, 1.0)
        };
        let full = read(15_000.0);
        assert!(full.base.active && (full.base.dmul - 0.1).abs() < 1e-9, "{full:?}");
        let [g] = full.gates[..] else { panic!("{full:?}") };
        assert!(!g.active && (g.dmul - 0.06).abs() < 1e-9, "{g:?}");
        let low = read(6_000.0);
        let [g] = low.gates[..] else { panic!("{low:?}") };
        assert!(g.active && (g.dmul - 0.06).abs() < 1e-9, "{g:?}");
    }

    /// A stat line read through a counter pinned to one says so, line by
    /// line and as a form — a real share beside it carries no unit.
    #[test]
    fn a_per_unit_stat_line_is_marked() {
        let v = vocab();
        let names = v.change_stats.as_ref().expect("SSOT changeStats");
        let line = |id: i64, stat: &str, mult: &str| {
            let mut params = serde_json::Map::new();
            params
                .insert(names.container.clone(), serde_json::json!({ names.param.clone(): stat }));
            serde_json::json!({
                "id": id, "kind": names.kind, "targetType": names.self_targets[0],
                "params": params, "mult": mult,
            })
        };
        let corpus = Corpus::from_json(
            &serde_json::json!({ "skills": [{ "id": 1, "effects": [
                line(1, "Defence", "0.1*B_DEF"),
                line(2, "Attack", "0.02*B_ATK*NOT_A_TOKEN"),
            ]}]})
            .to_string(),
        )
        .unwrap();
        let battle = BattleCtx::default();
        let me = UnitCtx {
            max_hp: 15_000.0,
            cur_hp: 15_000.0,
            attack: 1_000.0,
            base_attack: 1_000.0,
            defence: 1_000.0,
            base_defence: 1_000.0,
            ..Default::default()
        };
        let enemy = UnitCtx { max_hp: 100_000.0, cur_hp: 100_000.0, ..Default::default() };
        let lines = stat_lines(&corpus, &v, 1, &me, &enemy, &battle, 1.0);
        let by = |s: &str| lines.iter().find(|l| l.stat == s).expect(s);
        assert!(by("Defence").per_unit.is_empty(), "{lines:?}");
        assert_eq!(by("Attack").per_unit, vec!["NOT_A_TOKEN".to_string()]);
        let forms = stat_line_forms(&corpus, &v, 1, &me, &enemy, &battle, 1.0);
        let form = |s: &str| forms.iter().find(|f| f.stat == s).expect(s);
        assert!(form("Defence").per_unit.is_empty(), "{forms:?}");
        assert_eq!(form("Attack").per_unit, vec!["NOT_A_TOKEN".to_string()]);
        // The old reading keeps its shape and units.
        let (all, units) = stat_reading(&corpus, &v, 1, &me, &enemy, &battle, 1.0);
        assert_eq!((all.len(), units), (2, vec!["NOT_A_TOKEN".to_string()]));
    }

    /// The grants that read her own gear, as the forms the optimizer scores
    /// per build: Bring It Down's comparison splits out as a gate at the
    /// enemy's MAX HP, Hatter's Reserve as two (ATK for the cut, HP for the
    /// bonus), Phantom Touch's rider as 3.5×ATK and Sinners' Cloak's DEF as
    /// a share of her DEF (6% per 15% of HP lost, 40% lost here).
    #[test]
    fn gear_scaled_grants_read_as_forms() {
        use crate::profile::{ATK, DEF, HP};
        let corpus =
            Corpus::from_json(include_str!("../../../docs/reference/data/skill-formulas.json"))
                .unwrap();
        let v = vocab();
        let battle = BattleCtx { max_stamina: 100.0, ..BattleCtx::default() };
        let me = UnitCtx {
            max_hp: 15_000.0,
            cur_hp: 9_000.0,
            base_max_hp: 15_000.0,
            attack: 1_000.0,
            base_attack: 1_000.0,
            defence: 1_000.0,
            base_defence: 1_000.0,
            double_ascend: 6.0,
            effects: Some(BTreeSet::new()),
            ..Default::default()
        };
        let enemy = UnitCtx {
            max_hp: 100_000.0,
            cur_hp: 100_000.0,
            attack: 1_500.0,
            base_attack: 1_500.0,
            effects: Some(BTreeSet::new()),
            ..Default::default()
        };
        let gated = |id: i64, level: f64| {
            gated_grant_reading(&corpus, &v, id, false, &me, &enemy, &battle, level)
        };
        let bid = gated(500141, 1.0);
        assert!(bid.base.active && bid.base.dmul == 0.0, "{bid:?}");
        let [g] = bid.gates[..] else { panic!("{bid:?}") };
        assert_eq!((g.axis, g.above, g.strict), (HP, false, true));
        assert!((g.threshold - 100_000.0).abs() < 1e-6 && (g.dmul - 0.06).abs() < 1e-9);
        assert!(g.on(99_999.0) && !g.on(100_000.0));
        let hatter = gated(3000022, 6.0);
        let cut = hatter.gates.iter().find(|g| g.axis == ATK).expect("ATK gate");
        assert!(
            cut.above && (cut.threshold - 1_500.0).abs() < 1e-6 && (cut.taken - 0.1).abs() < 1e-9
        );
        let amp = hatter.gates.iter().find(|g| g.axis == HP).expect("HP gate");
        assert!(amp.above && (amp.dmul - 0.1).abs() < 1e-9);

        let rider = rider_form(&corpus, &v, 600050, false, &me, &enemy, &battle, 1.0).unwrap();
        assert!((rider.coeff[ATK] - 3.5).abs() < 1e-9 && rider.c0.abs() < 1e-6, "{rider:?}");
        assert!((0..crate::profile::AXES).all(|s| s == ATK || rider.coeff[s] == 0.0));

        let shares = stat_line_forms(&corpus, &v, 3000049, &me, &enemy, &battle, 6.0);
        let cloak = &shares.iter().find(|f| f.form.coeff[DEF] > 0.0).expect("a DEF share").form;
        assert!((cloak.coeff[DEF] - 0.12).abs() < 1e-9 && cloak.c0.abs() < 1e-6, "{cloak:?}");
    }

    /// The defensive channels that eHP reads: The Towerhelm and Bloatshield
    /// Totem cancel part of the enemy's ignore-DEF (Towerhelm only below
    /// 50% HP — a potential), and The Deathdealer makes her take MORE: 200%
    /// more at skill level 1, 100% at 6 — a NEGATIVE taken.
    #[test]
    fn grant_reading_reads_ignore_cuts_and_extra_damage_taken() {
        let corpus =
            Corpus::from_json(include_str!("../../../docs/reference/data/skill-formulas.json"))
                .unwrap();
        let v = vocab();
        let battle = BattleCtx { max_stamina: 100.0, ..BattleCtx::default() };
        let me = UnitCtx { max_hp: 15_000.0, cur_hp: 15_000.0, ..Default::default() };
        let enemy = UnitCtx { max_hp: 100_000.0, cur_hp: 100_000.0, ..Default::default() };
        let read = |id: i64, level: f64| {
            grant_reading(&corpus, &v, id, false, &me, &enemy, &battle, level)
        };
        let tower = read(3000087, 6.0);
        assert!(!tower.active && (tower.ig_cut - 0.5).abs() < 1e-9, "{tower:?}");
        assert!((read(3000087, 1.0).ig_cut - 0.1).abs() < 1e-9);
        assert!(read(3000090, 6.0).ig_cut > 0.0, "Bloatshield Totem");
        let dd = read(3000039, 1.0);
        assert!(dd.active && (dd.taken + 2.0).abs() < 1e-9, "{dd:?}");
        assert!((read(3000039, 6.0).taken + 1.0).abs() < 1e-9);
    }

    /// Two of one gemstone add up: its formulas read `sameSkillCount`, so a
    /// reading at two copies is twice one copy's (the damage and the
    /// ignore-DEF gemstone alike).
    #[test]
    fn grant_reading_counts_gemstone_copies() {
        let corpus =
            Corpus::from_json(include_str!("../../../docs/reference/data/skill-formulas.json"))
                .unwrap();
        let v = vocab();
        let battle = BattleCtx { max_stamina: 100.0, ..BattleCtx::default() };
        let me = UnitCtx { max_hp: 15_000.0, cur_hp: 15_000.0, ..Default::default() };
        let enemy = UnitCtx { max_hp: 100_000.0, cur_hp: 100_000.0, ..Default::default() };
        let read = |id: i64, copies: f64| {
            let at = GrantAt { level: 1.0, copies };
            grant_reading(&corpus, &v, id, false, &me, &enemy, &battle, at)
        };
        let (one, two) = (read(4000036, 1.0), read(4000036, 2.0));
        assert!(one.dmul > 0.0 && (two.dmul - 2.0 * one.dmul).abs() < 1e-9, "{one:?} {two:?}");
        let (one, two) = (read(4000002, 1.0), read(4000002, 2.0));
        assert!(one.ig > 0.0 && (two.ig - 2.0 * one.ig).abs() < 1e-9, "{one:?} {two:?}");
        // A bare level is one copy.
        let bare = grant_reading(&corpus, &v, 4000002, false, &me, &enemy, &battle, 1.0);
        assert_eq!(bare.ig, one.ig);
    }

    /// A stack counter reads at FULL stacks — the limit taken from the
    /// effect that fills it, picked by the awakening rank / relic level —
    /// matching the game's own "up to" text.
    #[test]
    fn grant_reading_reads_stack_counters_full() {
        let corpus =
            Corpus::from_json(include_str!("../../../docs/reference/data/skill-formulas.json"))
                .unwrap();
        let v = vocab();
        let battle = BattleCtx { max_stamina: 100.0, ..BattleCtx::default() };
        let target = UnitCtx { max_hp: 100_000.0, cur_hp: 100_000.0, ..Default::default() };
        let at_rank = |rank: f64, id: i64, level: f64| {
            let attacker = UnitCtx {
                max_hp: 30_000.0,
                cur_hp: 30_000.0,
                double_ascend: rank,
                ..Default::default()
            };
            grant_reading(&corpus, &v, id, false, &attacker, &target, &battle, level)
        };
        // Nature's Wrath: up to 6% / 8% / 15% / 30% by awakening rank.
        for (rank, full) in [(1.0, 0.06), (3.0, 0.08), (5.0, 0.15), (6.0, 0.30)] {
            let r = at_rank(rank, 600270, 1.0);
            assert!((r.dmul - full).abs() < 1e-9, "rank {rank}: {r:?}");
            assert!(r.per_unit.is_empty() && r.unresolved.is_empty(), "rank {rank}: {r:?}");
            assert!(r.full_stacks, "rank {rank}: {r:?}");
        }
        // Irethi Coronet: stacks up to 30%.
        let r = at_rank(0.0, 3000008, 4.0);
        assert!((r.dmul - 0.30).abs() < 1e-9, "{r:?}");
        // Scroll of the Unseen: its 30 is only in the filler's own guard
        // (`HeroCounterWithId(…)<30`), not in a ValueRange.
        let r = at_rank(0.0, 3000012, 5.0);
        assert!((r.dmul - 0.30).abs() < 1e-9 && r.per_unit.is_empty(), "{r:?}");
        // Gorecrescent: the counter gates the CONDITION (`>= 1` after a
        // kill), not the formula — read at its limit, the gate opens and
        // the bonus is a potential: 20% at skill level 1, 30% at 3.
        let r = at_rank(0.0, 3000014, 3.0);
        assert!((r.dmul - 0.30).abs() < 1e-9 && r.unresolved.is_empty(), "{r:?}");
        // Blackshroud Fan cuts only the damage Ally Protection shares with
        // her (its relation fires on ShareDamage): no hit on her is cut.
        let r = at_rank(0.0, 3000025, 1.0);
        assert!(r.taken == 0.0 && r.dmul == 0.0, "{r:?}");
    }

    /// A grant whose relation fires on another kind of damage than a hit
    /// amplifies neither a cast nor a hit on her: Barbed Defense (reflected
    /// damage), Hunker Down (bombs), Skull of Treason (HP Burn ticks). One
    /// that fires on hits still reads, and the boss flags read the side the
    /// relation names: Boss Slayer the target, Unflinching (read
    /// defensively) the enemy hitting her.
    #[test]
    fn grants_read_only_the_hits_their_relation_fires_on() {
        let corpus =
            Corpus::from_json(include_str!("../../../docs/reference/data/skill-formulas.json"))
                .unwrap();
        let v = vocab();
        let battle = BattleCtx { max_stamina: 100.0, ..BattleCtx::default() };
        let me = UnitCtx {
            max_hp: 15_000.0,
            cur_hp: 15_000.0,
            is_boss: Some(false),
            ..Default::default()
        };
        let enemy = |boss: bool| UnitCtx {
            max_hp: 100_000.0,
            cur_hp: 100_000.0,
            is_boss: Some(boss),
            ..Default::default()
        };
        let read = |id: i64, level: f64, boss: bool| {
            grant_reading(&corpus, &v, id, false, &me, &enemy(boss), &battle, level)
        };
        for (id, level) in [(4000011, 1.0), (4000104, 1.0), (3000052, 6.0)] {
            let r = read(id, level, false);
            assert!(r.dmul == 0.0 && r.taken == 0.0 && r.ig == 0.0, "{id}: {r:?}");
        }
        // Foekiller: +5% on every hit.
        assert!((read(4000036, 1.0, false).dmul - 0.05).abs() < 1e-9);
        // Boss Slayer: +10% against a boss only.
        assert!((read(4000079, 1.0, true).dmul - 0.10).abs() < 1e-9);
        assert_eq!(read(4000079, 1.0, false).dmul, 0.0);
        // Unflinching: 5% less damage from a boss.
        let r = read(4000039, 1.0, true);
        assert!((r.taken - 0.05).abs() < 1e-9 && r.unresolved.is_empty(), "{r:?}");
        assert_eq!(read(4000039, 1.0, false).taken, 0.0);
    }

    #[test]
    fn grant_reading_follows_the_scenario() {
        let corpus =
            Corpus::from_json(include_str!("../../../docs/reference/data/skill-formulas.json"))
                .unwrap();
        let v = vocab();
        let battle = BattleCtx { dead_allies: 2.0, ..BattleCtx::default() };
        let attacker = UnitCtx {
            max_hp: 30_000.0,
            cur_hp: 12_000.0, // 40%
            debuff_count: 2.0,
            effects: Some(["Stun".to_string()].into_iter().collect()),
            ..Default::default()
        };
        let target = UnitCtx {
            max_hp: 100_000.0,
            cur_hp: 30_000.0, // 30%
            base_max_hp: 100_000.0,
            defence: 3000.0,
            is_boss: Some(true),
            is_minion: Some(false),
            effects: Some(["Freeze".to_string()].into_iter().collect()),
            ..Default::default()
        };
        let read =
            |id: i64| grant_reading(&corpus, &v, id, false, &attacker, &target, &battle, 1.0);
        assert!((read(500124).dmul - 0.05).abs() < 1e-9, "Grim Resolve at 40% HP");
        assert!((read(500131).dmul - 0.08).abs() < 1e-9, "Single Out vs 30% target");
        assert!((read(500144).dmul - 0.12).abs() < 1e-9, "Opportunist vs a frozen target");
        assert!((read(500142).dmul - 0.10).abs() < 1e-9, "Wrath of the Slain, 2 dead");
        assert!((read(500154).dmul - 0.08).abs() < 1e-9, "Stoked to Fury, 2 debuffs");
        assert!((read(500141).dmul - 0.06).abs() < 1e-9, "Bring It Down vs a bigger target");
        // Defensive reads: the owner's own damage-taken grants.
        assert!((read(500224).taken - 0.08).abs() < 1e-9, "Improved Parry");
        assert!((read(500223).taken - 0.10).abs() < 1e-9, "Mighty Endurance while stunned");
        assert_eq!(read(500224).dmul, 0.0, "a defensive grant never amps our damage");
        assert_eq!(read(500144).taken, 0.0, "an offensive grant never shields us");
        // The battle-so-far counters: zero is the fight's start (Ruthless
        // Ambush's first hit fires, the ramps read nothing) and a set counter
        // ramps them — Kill Streak on the PvP flag, Methodical on the default
        // skill only, Delay Death as taken.
        assert!((read(500134).dmul - 0.08).abs() < 1e-9, "Ruthless Ambush: first hit");
        assert!(read(500134).active);
        // A ramp at zero is OFF but carries its cap as potential — the
        // Never / % / Always control is what scales it.
        let ks = read(500152);
        assert!(!ks.active && ks.dmul == 0.0, "Kill Streak: which battle is unknown here");
        assert_eq!(ks.unresolved, vec!["isPvp".to_string()]);
        let pve0 = BattleCtx { is_pvp: Some(false), ..BattleCtx::default() };
        let ks = grant_reading(&corpus, &v, 500152, false, &attacker, &target, &pve0, 1.0);
        assert!(!ks.active, "Kill Streak with no kills is off");
        assert!((ks.dmul - 0.12).abs() < 1e-9, "…and its potential is the 12% cap: {ks:?}");
        let ramped = BattleCtx {
            kills: 2.0,
            skill_uses: 3.0,
            hits_on_target: 1.0,
            hits_taken: 4.0,
            is_pvp: Some(true),
            is_default_skill: Some(true),
            ..BattleCtx::default()
        };
        let read2 =
            |id: i64| grant_reading(&corpus, &v, id, false, &attacker, &target, &ramped, 1.0);
        assert!((read2(500152).dmul - 0.12).abs() < 1e-9, "Kill Streak 2 kills in PvP = cap 12%");
        assert!((read2(500151).dmul - 0.06).abs() < 1e-9, "Methodical 3 uses");
        let ra = read2(500134);
        assert!(!ra.active, "Ruthless Ambush: not the first hit");
        assert!((ra.dmul - 0.08).abs() < 1e-9, "…potential 8% for the % control");
        assert!((read2(500242).taken - 0.03).abs() < 1e-9, "Delay Death 4 hits taken");
        let pve =
            BattleCtx { is_pvp: Some(false), is_default_skill: Some(false), ..ramped.clone() };
        let read3 = |id: i64| grant_reading(&corpus, &v, id, false, &attacker, &target, &pve, 1.0);
        assert!((read3(500152).dmul - 0.06).abs() < 1e-9, "Kill Streak 2 kills in PvE = 6%");
        // Off a non-default skill Methodical is ruled out by the READING (the
        // scored skill is what it is), so no potential either.
        let me = read3(500151);
        assert!(!me.active && me.dmul == 0.0, "Methodical off a non-default skill: {me:?}");
        // A gap is NAMED: Warmaster branches on the target's kind, so an
        // unset kind reads as "isBoss" wanted (our slot name), while a set
        // kind resolves and the list is empty — a zero is then the answer.
        let no_kind = UnitCtx { is_boss: None, is_minion: None, ..target.clone() };
        let r = grant_reading(&corpus, &v, 500161, false, &attacker, &no_kind, &battle, 1.0);
        assert_eq!(r.rider, 0.0);
        assert_eq!(r.unresolved, vec!["isBoss".to_string()]);
        let r = grant_reading(&corpus, &v, 500161, false, &attacker, &target, &battle, 1.0);
        assert!(r.rider > 0.0);
        assert!(r.unresolved.is_empty(), "{:?}", r.unresolved);
        assert!(read(500131).unresolved.is_empty(), "Single Out resolved, just gated by HP");
        // Blastproof only against AoE casts — off for a single-target cast,
        // its 5% carried as potential ("how many hits are AoE" is the %).
        let bp = read(500221);
        assert!(!bp.active && (bp.taken - 0.05).abs() < 1e-9, "{bp:?}");
        let aoe = grant_reading(&corpus, &v, 500221, true, &attacker, &target, &battle, 1.0);
        assert!(aoe.active && (aoe.taken - 0.05).abs() < 1e-9, "Blastproof vs an AoE");
        // Unknown effect lists leave the presence conditions unresolved (0, not
        // a guess); a healthy owner turns Grim Resolve off.
        let blank = UnitCtx { max_hp: 30_000.0, cur_hp: 30_000.0, ..Default::default() };
        let r = grant_reading(
            &corpus,
            &v,
            500144,
            false,
            &blank,
            &UnitCtx { max_hp: 1.0, cur_hp: 1.0, ..Default::default() },
            &battle,
            1.0,
        );
        assert_eq!(r.dmul, 0.0);
        let r = grant_reading(&corpus, &v, 500124, false, &blank, &target, &battle, 1.0);
        assert!(
            !r.active && (r.dmul - 0.05).abs() < 1e-9,
            "Grim Resolve at full HP: off, 5% potential"
        );
        // Selfless Defender is an ALLY-side relation: the reading rules it
        // out, so it has no potential to weight — not the champion's eHP.
        let sd = read(500251);
        assert!(!sd.active && sd.taken == 0.0 && sd.dmul == 0.0, "{sd:?}");
    }

    /// Champion-level grant reading against the REAL corpus (proposal §3):
    /// Helmsmasher's DEF shred is a plain always-on modifier IN DATA — its
    /// 50% trigger is the SSOT override table's job, so `chance` must come
    /// back None here; Warmaster's decoded 60% rides along, and its
    /// enemy-max-HP rider resolves against the configured target.
    #[test]
    fn grant_reading_covers_mastery_grants() {
        let corpus =
            Corpus::from_json(include_str!("../../../docs/reference/data/skill-formulas.json"))
                .unwrap();
        let v = vocab();
        let attacker = UnitCtx { max_hp: 1000.0, cur_hp: 1000.0, ..Default::default() };
        let target = UnitCtx {
            max_hp: 100_000.0,
            cur_hp: 100_000.0,
            base_max_hp: 100_000.0,
            defence: 3000.0,
            is_boss: Some(true),
            is_minion: Some(false),
            ..Default::default()
        };
        let battle = BattleCtx::default();
        let helms = grant_reading(&corpus, &v, 500162, false, &attacker, &target, &battle, 1.0);
        assert!((helms.ig - 0.25).abs() < 1e-9, "Helmsmasher ig = {}", helms.ig);
        assert_eq!(helms.chance, None, "Helmsmasher carries no chance in data");
        let warm = grant_reading(&corpus, &v, 500161, false, &attacker, &target, &battle, 1.0);
        assert_eq!(warm.chance, Some(0.6), "Warmaster chance decodes");
        assert_eq!(warm.ig, 0.0);
        // Unknown skill: an all-zero reading, never a panic.
        let none = grant_reading(&corpus, &v, 999_999_999, false, &attacker, &target, &battle, 1.0);
        assert_eq!((none.ig, none.dmul, none.rider), (0.0, 0.0, 0.0));
    }

    /// The built-in ±10% damage roll: even an always-crit fixed formula must
    /// show a real range (19.2k–19.2k was nonsense).
    #[test]
    fn damage_variance_spreads_the_range() {
        let skill = SkillDef {
            id: 5,
            name: None,
            description: None,
            active: true,
            visible: true,
            targets: None,
            cooldown: 0,
            max_level: 1,
            books: vec![],
            effects: vec![EffectDef {
                id: 51,
                kind: "Damage".into(),
                condition: None,
                chance: None,
                count: 1,
                mult: Some("2*ATK".into()),
                target_type: None,
                params: None,
            }],
        };
        let attacker =
            UnitCtx { attack: 1000.0, crit_chance: 1.0, crit_damage: 1.0, ..Default::default() };
        let mit = Mitigation { variance: 0.1, ..mitigation() };
        let est = estimate_skill(
            &skill,
            &vocab(),
            mit,
            &attacker,
            &UnitCtx::default(),
            &BattleCtx::default(),
            1,
        );
        // Always-crit 2×ATK ×(1+CD) = 4000; ±10% → 3600–4400 (DEF 0).
        assert!((est.min - 3600.0).abs() < 1e-6);
        assert!((est.max - 4400.0).abs() < 1e-6);
    }

    /// Kael A2 vs a 1200-DEF target: 3000 ATK, 4 damage books of +5% — the
    /// worked example from docs/reference/data/damage-formula.md
    /// (3000 × 2.8 × 4.65 × 1.2 = 46 872 pre-mitigation on crit).
    #[test]
    fn kael_a2_reference_case() {
        let skill = SkillDef {
            id: 15102,
            name: Some("Acid Rain".into()),
            description: None,
            active: true,
            visible: true,
            targets: None,
            cooldown: 3,
            max_level: 5,
            books: vec![
                Book { kind: None, damage: true, value: 0.05 },
                Book { kind: None, damage: true, value: 0.05 },
                Book { kind: None, damage: true, value: 0.05 },
                Book { kind: None, damage: true, value: 0.05 },
            ],
            effects: vec![EffectDef {
                id: 151021,
                kind: "Damage".into(),
                condition: None,
                chance: None,
                count: 1,
                mult: Some("4.65*ATK".into()),
                target_type: Some("AllEnemies".into()),
                params: None,
            }],
        };
        let attacker = UnitCtx { attack: 3000.0, crit_damage: 1.8, ..Default::default() };
        let target = UnitCtx { defence: 1200.0, ..Default::default() };
        let est = estimate_skill(
            &skill,
            &vocab(),
            mitigation(),
            &attacker,
            &target,
            &BattleCtx::default(),
            5,
        );
        assert!(!est.partial);
        assert!((est.book_multiplier - 1.2).abs() < 1e-9);
        let through = mitigation().through(1200.0);
        let pre_mit_crit = 3000.0 * 4.65 * 1.2 * 2.8;
        assert!((est.max - pre_mit_crit * through).abs() < 1e-6);
        assert!((est.min - 3000.0 * 4.65 * 1.2 * through).abs() < 1e-6);
    }

    /// A TRG_HP formula reads the TARGET's max HP; an unresolvable second
    /// effect must flag the skill partial without poisoning the total.
    #[test]
    fn target_hp_and_partial_flag() {
        let skill = SkillDef {
            id: 1,
            name: None,
            description: None,
            active: true,
            visible: true,
            targets: None,
            cooldown: 0,
            max_level: 1,
            books: vec![],
            effects: vec![
                EffectDef {
                    id: 11,
                    kind: "Damage".into(),
                    condition: None,
                    chance: None,
                    count: 1,
                    mult: Some("0.4*TRG_HP".into()),
                    target_type: None,
                    params: None,
                },
                EffectDef {
                    id: 12,
                    kind: "Damage".into(),
                    condition: None,
                    chance: None,
                    count: 1,
                    mult: Some("0.3*DEALT_DMG".into()),
                    target_type: None,
                    params: None,
                },
            ],
        };
        let target = UnitCtx { max_hp: 50_000.0, defence: 0.0, ..Default::default() };
        let est = estimate_skill(
            &skill,
            &vocab(),
            mitigation(),
            &UnitCtx::default(),
            &target,
            &BattleCtx::default(),
            1,
        );
        assert!(est.partial);
        // DEF 0 → mitigation lets everything through.
        assert!((est.min - 20_000.0).abs() < 1e-6);
        assert_eq!(est.effects[1].min, None);
        assert_eq!(est.effects[1].unresolved, vec!["DEALT_DMG".to_string()]);
    }

    /// Conditions that resolve gate effects in/out; unresolvable ones mark the
    /// effect situational and keep it out of the total.
    #[test]
    fn condition_gating() {
        let mk = |cond: &str| SkillDef {
            id: 2,
            name: None,
            description: None,
            active: true,
            visible: true,
            targets: None,
            cooldown: 0,
            max_level: 1,
            books: vec![],
            effects: vec![EffectDef {
                id: 21,
                kind: "Damage".into(),
                condition: Some(cond.into()),
                chance: None,
                count: 2,
                mult: Some("1.5*ATK".into()),
                target_type: None,
                params: None,
            }],
        };
        let attacker = UnitCtx { attack: 1000.0, ..Default::default() };
        let battle = BattleCtx { alive_allies: 3.0, ..Default::default() };
        let run = |cond: &str| {
            estimate_skill(
                &mk(cond),
                &vocab(),
                mitigation(),
                &attacker,
                &UnitCtx::default(),
                &battle,
                1,
            )
        };

        let on = run("aliveAlliesCount>=2");
        assert!(!on.partial);
        assert!((on.min - 3000.0).abs() < 1e-6); // 2 hits × 1.5 × 1000, DEF 0

        let off = run("aliveAlliesCount<2");
        assert!(off.effects[0].excluded);
        assert_eq!(off.min, 0.0);

        let unknown = run("OwnerHasEffectOfKind(Freeze_KindId)");
        assert!(unknown.effects[0].situational);
        assert!(unknown.partial);
        assert_eq!(unknown.min, 0.0);
    }

    /// Complementary `C` / `!C` damage twins (Titus A2's with/without-shield
    /// branches) fold to ONE unconditional effect — counted once, exact.
    /// Pairs that differ in formula, or whose conditions are not structural
    /// negations, must NOT fold.
    #[test]
    fn complementary_damage_branches_fold() {
        let branch = |cond: &str, mult: &str| EffectDef {
            id: 91,
            kind: "Damage".into(),
            condition: Some(cond.into()),
            chance: None,
            count: 1,
            mult: Some(mult.into()),
            target_type: Some("Target".into()),
            params: None,
        };
        let titus = SkillDef {
            id: 99002,
            name: Some("Kriegsgelehrter".into()),
            description: None,
            active: true,
            visible: true,
            targets: None,
            cooldown: 5,
            max_level: 1,
            books: vec![],
            effects: vec![
                branch("OwnerHasEffectOfKind(Shield_KindId)", "5.5*DEF*(1+SHIELDS_SUM_VALUE/HP)"),
                branch("!OwnerHasEffectOfKind(Shield_KindId)", "5.5*DEF*(1+SHIELDS_SUM_VALUE/HP)"),
            ],
        };
        let attacker = UnitCtx {
            defence: 2000.0,
            max_hp: 30_000.0,
            cur_hp: 30_000.0,
            // The optimizer's reading: shield knob at 0 (no shield).
            shield_frac: Some(0.0),
            ..Default::default()
        };
        let est = estimate_skill(
            &titus,
            &vocab(),
            mitigation(),
            &attacker,
            &UnitCtx::default(),
            &BattleCtx::default(),
            1,
        );
        // One unconditional effect: SHIELDS pin 0 → 5.5×DEF, counted once.
        assert_eq!(est.effects.len(), 1);
        assert!(!est.partial, "fold + shield pin must make this exact: {:?}", est.effects);
        assert!((est.min - 5.5 * 2000.0).abs() < 1e-6);

        // Different formulas: no fold — both branches stay situational.
        let mixed = SkillDef {
            effects: vec![
                branch("OwnerHasEffectOfKind(Shield_KindId)", "5.5*DEF"),
                branch("!OwnerHasEffectOfKind(Shield_KindId)", "3.0*DEF"),
            ],
            ..titus.clone()
        };
        let est = estimate_skill(
            &mixed,
            &vocab(),
            mitigation(),
            &attacker,
            &UnitCtx::default(),
            &BattleCtx::default(),
            1,
        );
        assert_eq!(est.effects.len(), 2);
        assert!(est.partial);

        // "A&&B" vs "!A&&B" is NOT a structural negation (¬(A∧B) ≠ ¬A∧B).
        let sneaky = SkillDef {
            effects: vec![
                branch("OwnerHasEffectOfKind(Shield_KindId)&&targetIsBoss", "5.5*DEF"),
                branch("!OwnerHasEffectOfKind(Shield_KindId)&&targetIsBoss", "5.5*DEF"),
            ],
            ..titus.clone()
        };
        let est = estimate_skill(
            &sneaky,
            &vocab(),
            mitigation(),
            &attacker,
            &UnitCtx::default(),
            &BattleCtx::default(),
            1,
        );
        assert_eq!(est.effects.len(), 2);

        // A comparison and its dual over the same operands ARE a negation
        // (Anaxia's kit): `X!=2` / `X==2`, and `<` / `>=`.
        for (a, b) in [("HeroCounterWithId(2)!=2", "HeroCounterWithId(2)==2"), ("x<3", "x>=3")] {
            let duals = SkillDef {
                effects: vec![branch(a, "5.5*DEF"), branch(b, "5.5*DEF")],
                ..titus.clone()
            };
            let est = estimate_skill(
                &duals,
                &vocab(),
                mitigation(),
                &attacker,
                &UnitCtx::default(),
                &BattleCtx::default(),
                1,
            );
            assert_eq!(est.effects.len(), 1, "{a} / {b} must fold");
            assert!(!est.partial);
        }
        // …but not over different operands.
        let off = SkillDef {
            effects: vec![branch("x<3", "5.5*DEF"), branch("x>=4", "5.5*DEF")],
            ..titus.clone()
        };
        let est = estimate_skill(
            &off,
            &vocab(),
            mitigation(),
            &attacker,
            &UnitCtx::default(),
            &BattleCtx::default(),
            1,
        );
        assert_eq!(est.effects.len(), 2);
    }

    /// SSOT cast constants: event counters/flags with a known start-of-cast
    /// value resolve in plain formulas — a kill-gated rider EXCLUDES cleanly
    /// (floor) instead of going situational, and a ramp formula reads its
    /// first cast. Slot-typed tokens must still win over any same-name pin.
    #[test]
    fn cast_vars_resolve_in_plain_skills() {
        let skill = SkillDef {
            id: 7,
            name: None,
            description: None,
            active: true,
            visible: true,
            targets: None,
            cooldown: 0,
            max_level: 1,
            books: vec![],
            effects: vec![
                EffectDef {
                    id: 71,
                    kind: "Damage".into(),
                    condition: None,
                    chance: None,
                    count: 1,
                    mult: Some("2*ATK*(1+0.3*SKILL_USED_COUNT)".into()),
                    target_type: None,
                    params: None,
                },
                EffectDef {
                    id: 72,
                    kind: "Damage".into(),
                    condition: Some("killedEnemiesCountCurrentTurn>0".into()),
                    chance: None,
                    count: 1,
                    mult: Some("1*ATK".into()),
                    target_type: None,
                    params: None,
                },
            ],
        };
        let attacker = UnitCtx { attack: 1000.0, ..Default::default() };
        let est = estimate_skill(
            &skill,
            &vocab(),
            mitigation(),
            &attacker,
            &UnitCtx::default(),
            &BattleCtx::default(),
            1,
        );
        // Ramp reads first cast (SKILL_USED_COUNT = 0) → 2000; the on-kill
        // rider is excluded, not situational — the estimate is exact.
        assert!(!est.partial, "cast constants must resolve: {:?}", est.effects);
        assert!((est.min - 2000.0).abs() < 1e-6);
        assert!(est.effects[1].excluded);
    }

    /// Crit-cap floor and chance widening: at 100% C.RATE the minimum is a
    /// crit; a 50%-chance effect contributes only to the maximum.
    #[test]
    fn crit_cap_and_chance_widening() {
        let skill = SkillDef {
            id: 3,
            name: None,
            description: None,
            active: true,
            visible: true,
            targets: None,
            cooldown: 0,
            max_level: 1,
            books: vec![],
            effects: vec![
                EffectDef {
                    id: 31,
                    kind: "Damage".into(),
                    condition: None,
                    chance: None,
                    count: 1,
                    mult: Some("2*ATK".into()),
                    target_type: None,
                    params: None,
                },
                EffectDef {
                    id: 32,
                    kind: "Damage".into(),
                    condition: None,
                    chance: Some(0.5),
                    count: 1,
                    mult: Some("1*ATK".into()),
                    target_type: None,
                    params: None,
                },
            ],
        };
        let attacker =
            UnitCtx { attack: 1000.0, crit_chance: 1.0, crit_damage: 0.5, ..Default::default() };
        let est = estimate_skill(
            &skill,
            &vocab(),
            mitigation(),
            &attacker,
            &UnitCtx::default(),
            &BattleCtx::default(),
            1,
        );
        // Always-crit: guaranteed effect floors at 2000 × 1.5; the 50% effect
        // adds only to the ceiling (1000 × 1.5). DEF 0 → no mitigation.
        assert!((est.min - 3000.0).abs() < 1e-6);
        assert!((est.max - 4500.0).abs() < 1e-6);
    }

    /// Affinity: strong raises only the ceiling (+30% strong hit) and the
    /// effective crit rate; weak multiplies everything by 0.8 and drags the
    /// floor by the glancing 0.7; unknown affinities stay neutral.
    #[test]
    fn affinity_modifiers() {
        let mk_units = |a: &str, t: &str| {
            (
                UnitCtx {
                    attack: 1000.0,
                    crit_damage: 1.0,
                    affinity: Some(a.into()),
                    ..Default::default()
                },
                UnitCtx { affinity: Some(t.into()), ..Default::default() },
            )
        };
        let skill = SkillDef {
            id: 4,
            name: None,
            description: None,
            active: true,
            visible: true,
            targets: None,
            cooldown: 0,
            max_level: 1,
            books: vec![],
            effects: vec![EffectDef {
                id: 41,
                kind: "Damage".into(),
                condition: None,
                chance: None,
                count: 1,
                mult: Some("1*ATK".into()),
                target_type: None,
                params: None,
            }],
        };
        let run = |a: &str, t: &str| {
            let (atk, tgt) = mk_units(a, t);
            estimate_skill(&skill, &vocab(), mitigation(), &atk, &tgt, &BattleCtx::default(), 1)
        };
        // SSOT triangle: Magic beats Spirit. DEF 0 → mitigation 1.
        let strong = run("Magic", "Spirit");
        assert_eq!(strong.affinity, Some("strong"));
        assert!((strong.min - 1000.0).abs() < 1e-6);
        assert!((strong.max - 2000.0 * 1.3).abs() < 1e-6);

        let weak = run("Spirit", "Magic");
        assert_eq!(weak.affinity, Some("weak"));
        assert!((weak.min - 1000.0 * 0.8 * 0.7).abs() < 1e-6);
        assert!((weak.max - 2000.0 * 0.8).abs() < 1e-6);

        let neutral = run("Void", "Magic");
        assert_eq!(neutral.affinity, Some("neutral"));
        assert!((neutral.min - 1000.0).abs() < 1e-6);
        assert!((neutral.max - 2000.0).abs() < 1e-6);
    }

    /// Amplifier grants: DEF shred stacks into mitigation, damage multipliers
    /// stack multiplicatively (conditions in relation language resolve under
    /// the direct-cast reading), and max-HP riders raise only the ceiling.
    #[test]
    fn amplifier_grants_apply() {
        let skill = SkillDef {
            id: 6,
            name: None,
            description: None,
            active: true,
            visible: true,
            targets: None,
            cooldown: 0,
            max_level: 1,
            books: vec![],
            effects: vec![EffectDef {
                id: 61,
                kind: "Damage".into(),
                condition: None,
                chance: None,
                count: 1,
                mult: Some("2*ATK".into()),
                target_type: None,
                params: None,
            }],
        };
        // Helmsmasher shape (real corpus formula/condition).
        let helmsmasher = SkillDef {
            id: 500162,
            name: Some("Helmsmasher".into()),
            description: None,
            active: false,
            visible: true,
            targets: None,
            cooldown: 0,
            max_level: 1,
            books: vec![],
            effects: vec![EffectDef {
                id: 1,
                kind: "ChangeDefenceModifier".into(),
                condition: Some("isOwnerProduceRelatedEffect&&!relationTargetIsAlly".into()),
                chance: None,
                count: 1,
                mult: Some("-0.25".into()),
                target_type: None,
                params: None,
            }],
        };
        // Heart of Glory shape: +5% of the running multiplier at full HP.
        let heart = SkillDef {
            id: 500121,
            name: Some("Heart of Glory".into()),
            description: None,
            active: false,
            visible: true,
            targets: None,
            cooldown: 0,
            max_level: 1,
            books: vec![],
            effects: vec![EffectDef {
                id: 2,
                kind: "ChangeDamageMultiplier".into(),
                condition: Some(
                    "HP_PERC==1&&isOwnerProduceRelatedEffect&&!relationTargetIsAlly".into(),
                ),
                chance: None,
                count: 1,
                mult: Some("DMG_MUL*0.05".into()),
                target_type: None,
                params: None,
            }],
        };
        // Warmaster shape: 10% target max HP rider, unknown chance.
        let warmaster = SkillDef {
            id: 500161,
            name: Some("Warmaster".into()),
            description: None,
            active: false,
            visible: true,
            targets: None,
            cooldown: 0,
            max_level: 1,
            books: vec![],
            effects: vec![EffectDef {
                id: 3,
                kind: "Damage".into(),
                condition: Some(
                    "!targetIsBoss&&isOwnerProduceRelatedEffect&&!relationTargetIsAlly&&canUniqueApplyForTargetCurrentTurn&&!targetIsDying"
                        .into(),
                ),
                chance: Some(-1.0),
                count: 1,
                mult: Some("0.1*TRG_HP".into()),
                target_type: None,
                params: None,
            }],
        };
        let attacker =
            UnitCtx { attack: 1000.0, cur_hp: 10_000.0, max_hp: 10_000.0, ..Default::default() };
        let target = UnitCtx {
            defence: 3000.0,
            max_hp: 50_000.0,
            is_boss: Some(false),
            ..Default::default()
        };
        let grants = [
            Grant { skill: &helmsmasher, level: 1.0, copies: 1.0 },
            Grant { skill: &heart, level: 1.0, copies: 1.0 },
            Grant { skill: &warmaster, level: 1.0, copies: 1.0 },
        ];
        let est = estimate_skill_with_grants(
            &skill,
            &vocab(),
            mitigation(),
            &attacker,
            &target,
            &BattleCtx::default(),
            1,
            &grants,
        );
        assert!(est.unmodeled.is_empty(), "unmodeled: {:?}", est.unmodeled);
        assert!((est.def_shred - -0.25).abs() < 1e-9);
        assert!((est.dmg_amp - 1.05).abs() < 1e-9);
        // Base 2000 × 1.05, mitigated at DEF 3000×0.75; ceiling adds the
        // 5000 Warmaster rider (crit_damage 0 → crit == non-crit here).
        let through = mitigation().through(3000.0 * 0.75);
        assert!((est.min - 2000.0 * 1.05 * through).abs() < 1e-6);
        assert!((est.max - (2000.0 * 1.05 * through + 5000.0)).abs() < 1e-6);

        // Not at full HP → Heart of Glory's condition turns false.
        let hurt = UnitCtx { cur_hp: 5000.0, ..attacker.clone() };
        let est2 = estimate_skill_with_grants(
            &skill,
            &vocab(),
            mitigation(),
            &hurt,
            &target,
            &BattleCtx::default(),
            1,
            &grants,
        );
        assert!((est2.dmg_amp - 1.0).abs() < 1e-9);
    }

    /// The SSOT's damage/heal kind names must actually occur in the corpus —
    /// if a game update renames `EffectType.KindId` values, this fails before
    /// the UI silently shows zero damage rows.
    #[test]
    fn corpus_covers_vocab_kinds() {
        let json = include_str!("../../../docs/reference/data/skill-formulas.json");
        let corpus = Corpus::from_json(json).unwrap();
        let v = vocab();
        let kinds: std::collections::BTreeSet<&str> =
            corpus.by_id.values().flat_map(|s| s.effects.iter().map(|e| e.kind.as_str())).collect();
        assert!(kinds.contains(v.damage_kind.as_str()), "no {} effects in corpus", v.damage_kind);
        assert!(kinds.contains(v.heal_kind.as_str()), "no {} effects in corpus", v.heal_kind);
    }

    /// Every formula and condition in the distilled corpus must parse, and
    /// read back from its own `Display` text as the same tree — run
    /// after regenerating docs/reference/data/skill-formulas.json on a game
    /// update; a grammar change fails here first.
    #[test]
    fn corpus_parses() {
        let json = include_str!("../../../docs/reference/data/skill-formulas.json");
        let corpus = Corpus::from_json(json).expect("corpus JSON matches SkillDef schema");
        assert!(!corpus.by_id.is_empty());
        let mut checked = 0;
        let mut failures = Vec::new();
        for skill in corpus.by_id.values() {
            for e in &skill.effects {
                for src in [e.mult.as_ref(), e.condition.as_ref()].into_iter().flatten() {
                    checked += 1;
                    match Expr::parse_lenient(src) {
                        Err(err) => failures.push(format!("skill {}: {err}", skill.id)),
                        // A rewritten condition travels as `Display` text
                        // (the gate reading) — it must read back as itself.
                        Ok(e) if Expr::parse(&e.to_string()).as_ref() != Ok(&e) => {
                            failures.push(format!("skill {}: `{src}` → `{e}`", skill.id))
                        }
                        Ok(_) => {}
                    }
                }
            }
        }
        assert!(checked > 0, "corpus contains no formulas");
        // Report ALL drift in one run — after a game update this is the list
        // of grammar changes to absorb.
        failures.sort();
        assert!(
            failures.is_empty(),
            "{} of {} formulas failed to parse:\n{}",
            failures.len(),
            checked,
            failures[..failures.len().min(25)].join("\n")
        );
    }
}
