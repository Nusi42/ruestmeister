//! The formula vocabulary: which game token means which semantic slot.
//!
//! Deserialized from the SSOT's `battle.formula` (gamelink embeds this struct
//! in its typed surface, so the mapping exists exactly once). Tokens compose
//! with the target prefix: `TRG_HP` = `targetPrefix` + the `HP` entry, read
//! from the *target's* stat block instead of the attacker's.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Vocab {
    /// `EffectType.KindId` value the damage pipeline computes ranges for.
    pub damage_kind: String,
    /// `EffectType.KindId` value for heals (reported, not damage-estimated).
    pub heal_kind: String,
    /// Prefix marking "read this slot from the effect's target".
    pub target_prefix: String,
    /// Prefix for passive-relation event targets — unresolvable in a direct
    /// cast estimate, so tokens with this prefix always report as unresolved.
    pub relation_target_prefix: String,
    /// Affinity triangle + hit modifiers (see the SSOT's `_affinityComment`).
    pub affinity: AffinityRules,
    /// `EffectType.KindId` of target-DEF modifiers (amplifier grants).
    pub defence_mod_kind: String,
    /// `EffectType.KindId` of damage-multiplier modifiers (amplifier grants).
    pub damage_mul_kind: String,
    /// `EffectType.KindId` values that change a champion's form (the SSOT's
    /// `_metamorphKindsComment`).
    #[serde(default)]
    pub metamorph_kinds: Vec<String>,
    /// The running-multiplier token those formulas are written against;
    /// evaluated as 1 so each formula yields its delta fraction.
    pub damage_mul_var: String,
    /// Where an effect's ramp ceiling lives (`params.ValueRange.MaxFormula`
    /// / `MinFormula` — see the SSOT's `_valueRangeComment`).
    #[serde(default)]
    pub value_range: Option<ValueRangeFields>,
    /// Where an effect names the event kinds its relation fires on
    /// (`params.Relation.EffectKindIds` — see the SSOT's
    /// `_relationKindsComment`).
    #[serde(default)]
    pub relation_kinds: Option<RelationKindsFields>,
    /// Per-hero stack counters: the effect kind that fills one and the
    /// function that reads it (see the SSOT's `_stackCounterComment`).
    #[serde(default)]
    pub stack_counter: Option<StackCounterNames>,
    /// Every counter a skill keeps on a champion (SSOT `_heroCounterComment`).
    #[serde(default)]
    pub hero_counter: Option<HeroCounterNames>,
    /// A skill that destroys a stat (SSOT `_destroyStatsComment`).
    #[serde(default)]
    pub destroy_stats: Option<DestroyStatsNames>,
    /// Grants that change the finished hit (SSOT `_calculatedDamageComment`):
    /// the effect kind and the hit's token, read as 1.
    #[serde(default)]
    pub calculated_damage: Option<CalculatedDamageNames>,
    /// Grants that add to their owner's stat (SSOT `_changeStatsComment`).
    #[serde(default)]
    pub change_stats: Option<ChangeStatsNames>,
    /// `EffectType.KindId` of a grant that makes the attacker's ignore-DEF
    /// less effective on its owner (SSOT `_ignoreDefenceModComment`).
    #[serde(default)]
    pub ignore_defence_mod_kind: Option<String>,
    /// Where a damage effect states its own extra crit chance (SSOT
    /// `_critBonusComment`).
    #[serde(default)]
    pub crit_bonus: Option<CritBonusField>,
    /// How a set skill places a shield on its wearer (SSOT
    /// `_setShieldComment` — the Divine sets).
    #[serde(default)]
    pub set_shield: Option<SetShieldNames>,
    /// What a champion's skills do, for the champion effect filter (SSOT
    /// `_champEffectsComment`).
    #[serde(default)]
    pub champ_effects: Option<ChampEffectNames>,
    /// An effect that casts another skill of its owner's kit (SSOT
    /// `_activateSkillComment` — Cut Wide Open).
    #[serde(default)]
    pub activate_skill: Option<ActivateSkillNames>,
    /// Where a damage effect says it is FIXED (SSOT `_fixedDamageComment`).
    #[serde(default)]
    pub fixed_damage: Option<CritBonusField>,
    /// `TargetParams.TargetType` value marking an AoE cast (grant conditions
    /// branch on `relatedEffectIsAoe`).
    pub aoe_target_type: String,
    /// Effect target types that land on the unit a skill is aimed at (SSOT
    /// `_aimedTargetTypesComment`).
    #[serde(default)]
    pub aimed_target_types: Vec<String>,
    /// Which side a skill's manual target must be on, by effect target type
    /// (see the SSOT's `_targetSideComment`) — aiming an ally-only skill at an
    /// enemy makes the battle engine throw.
    pub target_sides: TargetSides,
    /// A skill's own cast-target token by side (see the SSOT's
    /// `_castTargetsComment`) — preferred over `target_sides`, which reads
    /// the effects and calls a two-sided skill enemy.
    #[serde(default)]
    pub cast_targets: CastTargets,
    /// Relation-language tokens pinned for the direct-cast reading (see the
    /// SSOT's `_amplifiersComment`).
    pub relation_vars: BTreeMap<String, RelationVar>,
    /// Cast-time constants for PLAIN skill formulas/conditions (see the
    /// SSOT's `_castVarsComment`): battle-event counters and cast-state
    /// flags whose value at the start of a planned cast is known — the C3
    /// "counters assumed zero" convention. Every pin must keep the estimate
    /// a FLOOR (never enable damage the cast might not deal).
    #[serde(default)]
    pub cast_vars: BTreeMap<String, f64>,
    /// Game token → semantic slot.
    pub vars: BTreeMap<String, Slot>,
    /// The game's effect-presence helpers (`TargetHasEffectOfKind(X_KindId)`
    /// & co.) → WHOSE effect list they read (see the SSOT's
    /// `_effectPresenceComment`). Empty = none resolvable.
    #[serde(default)]
    pub effect_presence_fns: BTreeMap<String, EffectRole>,
    /// The suffix that turns an effect KindId into the token those helpers
    /// take as argument (`Stun` → `Stun_KindId`). Empty = no such tokens.
    #[serde(default)]
    pub effect_kind_id_suffix: String,
    /// Relation constants re-pinned for the DEFENSIVE reading of a grant —
    /// the owner is the relation's TARGET and an enemy produced the effect
    /// (Improved Parry, Blastproof, …); overrides `relation_vars` there.
    #[serde(default)]
    pub defensive_reading: BTreeMap<String, f64>,
}

/// The champion effect filter's vocabulary (SSOT `_champEffectsComment`).
#[derive(Debug, Clone, Deserialize)]
pub struct ChampEffectNames {
    pub apply: ApplyStatusNames,
    pub tick: TickNames,
    /// Other-effect key → the kinds that are it.
    pub others: BTreeMap<String, OtherEffect>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApplyStatusNames {
    pub kinds: Vec<String>,
    pub container: String,
    pub infos: String,
    pub type_field: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct TickNames {
    pub kind: String,
    pub container: String,
    pub field: String,
    pub groups: BTreeMap<String, TickGroup>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct TickGroup {
    pub prefixes: Vec<String>,
    /// Effect kinds that do the same without a tick list.
    #[serde(default)]
    pub kinds: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct OtherEffect {
    pub kinds: Vec<String>,
}

/// The field names of the event kinds an effect's relation fires on.
#[derive(Debug, Clone, Deserialize)]
pub struct RelationKindsFields {
    pub container: String,
    pub kinds: String,
}

/// The field names of an effect's ramp ceiling.
#[derive(Debug, Clone, Deserialize)]
pub struct ValueRangeFields {
    pub container: String,
    pub max: String,
    pub min: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StackCounterNames {
    pub setter_kind: String,
    pub read_fn: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeroCounterNames {
    pub container: String,
    pub id: String,
    pub by_unique: String,
    pub by_producer: String,
    pub read_suffix: String,
    /// The start of a condition naming the skill whose cast is counted.
    pub of_skill: String,
    pub own_targets: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DestroyStatsNames {
    pub kind: String,
    pub container: String,
    pub stat: String,
    pub flat: String,
    pub max: String,
    pub boss_vars: Vec<String>,
    pub ally_vars: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalculatedDamageNames {
    pub kind: String,
    pub var: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ActivateSkillNames {
    pub kind: String,
    pub container: String,
    pub index: String,
    pub owner: String,
    pub owner_self: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetShieldNames {
    pub kind: String,
    pub status_type_ids: Vec<i64>,
    pub container: String,
    pub infos: String,
    pub type_field: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CritBonusField {
    pub container: String,
    pub field: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangeStatsNames {
    pub kind: String,
    pub container: String,
    pub param: String,
    pub self_targets: Vec<String>,
}

/// Whose effect list an effect-presence helper reads. Under the direct-cast
/// reading owner and producer are both the attacker and the target is the
/// enemy; under the defensive reading owner and target are both the champion
/// and the producer is the enemy.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EffectRole {
    Target,
    Owner,
    Producer,
}

/// Effect target types grouped by the side they aim at.
#[derive(Debug, Clone, Deserialize)]
pub struct TargetSides {
    pub enemy: Vec<String>,
    pub ally: Vec<String>,
}

/// Skill cast-target tokens grouped by the side they aim at.
#[derive(Debug, Clone, Default, Deserialize)]
pub struct CastTargets {
    pub enemy: Vec<String>,
    pub ally: Vec<String>,
    pub selfcast: Vec<String>,
    /// The subset of `ally` that wants a CORPSE (see the SSOT's
    /// `_allyDeadComment`) — checked before `ally`, which holds them too.
    #[serde(default, rename = "allyDead")]
    pub ally_dead: Vec<String>,
    /// Tokens that take the living and the fallen alike, and those that do
    /// when the skill revives its own target (see the SSOT's
    /// `_anyAllyComment`).
    #[serde(default, rename = "anyAlly")]
    pub any_ally: Vec<String>,
    #[serde(default, rename = "aimedRevive")]
    pub aimed_revive: AimedRevive,
    /// Tokens that refuse the CASTER as a target (see the SSOT's
    /// `_excludesProducerComment`) — an axis of its own, crossing both the
    /// living and the fallen ally sides.
    #[serde(default, rename = "excludesProducer")]
    pub excludes_producer: Vec<String>,
    /// Enemy tokens Veil does not hide a target from (see the SSOT's
    /// `_seesVeilComment`).
    #[serde(default, rename = "seesVeil")]
    pub sees_veil: Vec<String>,
}

/// The `aimedRevive` rule: one of `tokens`, with a `kind` effect on the cast
/// target (`effect_target`).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AimedRevive {
    pub tokens: Vec<String>,
    pub kind: String,
    pub effect_target: String,
}

/// Which side a skill must be cast on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum TargetSide {
    Enemy,
    Ally,
    /// A revive: the target must be DEAD. A living one builds a command the
    /// engine throws on mid-execution, which ends the fight.
    #[serde(rename = "deadAlly")]
    DeadAlly,
    /// A living or a fallen ally, the game takes either (The Webs Whisper,
    /// Death's Bargain).
    #[serde(rename = "anyAlly")]
    AnyAlly,
    /// No enemy- or ally-side effect: the caster itself is always legal.
    Selfcast,
}

impl Vocab {
    /// Does this skill refuse the CASTER as its target? Orthogonal to
    /// [`Vocab::target_side`]: an ally skill can be self-excluded whether it
    /// wants the living or the fallen, and aiming one at its own caster is
    /// the same engine throw as the wrong side.
    pub fn excludes_producer(&self, skill: &crate::damage::SkillDef) -> bool {
        skill
            .targets
            .as_deref()
            .is_some_and(|t| self.cast_targets.excludes_producer.iter().any(|x| x == t))
    }

    /// May this skill be aimed at an enemy under Veil?
    pub fn sees_veil(&self, skill: &crate::damage::SkillDef) -> bool {
        skill.targets.as_deref().is_some_and(|t| self.cast_targets.sees_veil.iter().any(|x| x == t))
    }

    /// Whether a skill does anything to the unit it is AIMED at — false for
    /// one that does the same whatever it is aimed at (an area hit, a team
    /// buff).
    pub fn is_aimed(&self, skill: &crate::damage::SkillDef) -> bool {
        skill.effects.iter().any(|e| {
            e.target_type.as_deref().is_some_and(|t| self.aimed_target_types.iter().any(|a| a == t))
        })
    }

    /// Does casting this skill change the champion's form?
    pub fn is_metamorph(&self, skill: &crate::damage::SkillDef) -> bool {
        skill.effects.iter().any(|e| self.metamorph_kinds.contains(&e.kind))
    }

    /// The side this skill's manual target must be on. The skill's own cast
    /// target decides when it carries one (a skill that lowers ally cooldowns
    /// AND raises enemy ones casts on an ally — the effect rule below called
    /// it enemy and the engine refused the cast). Without one, the effects:
    /// an enemy-side effect wins, then ally-side, else self.
    pub fn target_side(&self, skill: &crate::damage::SkillDef) -> TargetSide {
        if let Some(t) = skill.targets.as_deref() {
            let ct = &self.cast_targets;
            if ct.enemy.iter().any(|x| x == t) {
                return TargetSide::Enemy;
            }
            if ct.ally_dead.iter().any(|x| x == t) {
                return TargetSide::DeadAlly;
            }
            let rv = &ct.aimed_revive;
            if ct.any_ally.iter().any(|x| x == t)
                || rv.tokens.iter().any(|x| x == t)
                    && skill.effects.iter().any(|e| {
                        e.kind == rv.kind && e.target_type.as_deref() == Some(&rv.effect_target)
                    })
            {
                return TargetSide::AnyAlly;
            }
            if ct.ally.iter().any(|x| x == t) {
                return TargetSide::Ally;
            }
            if ct.selfcast.iter().any(|x| x == t) {
                return TargetSide::Selfcast;
            }
        }
        let types: Vec<&str> =
            skill.effects.iter().filter_map(|e| e.target_type.as_deref()).collect();
        if types.iter().any(|t| self.target_sides.enemy.iter().any(|x| x == t)) {
            TargetSide::Enemy
        } else if types.iter().any(|t| self.target_sides.ally.iter().any(|x| x == t)) {
            TargetSide::Ally
        } else {
            TargetSide::Selfcast
        }
    }
}

/// One relation-language token's direct-cast meaning: a constant, or a slot
/// read from the evaluation context (optionally on the target's side).
#[derive(Debug, Clone, Deserialize)]
#[serde(untagged)]
pub enum RelationVar {
    Value {
        value: f64,
    },
    Slot {
        slot: Slot,
        #[serde(default)]
        target: bool,
        /// Read on whoever PRODUCED the related effect: the champion on a
        /// direct cast, the enemy hitting her on a defensive reading.
        #[serde(default)]
        producer: bool,
    },
}

/// Affinity model: `strong_against[attacker] == target` → strong; the reverse
/// → weak; anything else (Void, mirror matches, unknowns) → neutral.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AffinityRules {
    pub strong_against: BTreeMap<String, String>,
    pub crit_rate_bonus: f64,
    pub strong_hit_chance: f64,
    pub strong_hit_bonus: f64,
    pub weak_damage_penalty: f64,
    pub weak_hit_chance: f64,
    pub weak_hit_penalty: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AffinityRel {
    Strong,
    Neutral,
    Weak,
}

impl AffinityRules {
    pub fn relation(&self, attacker: Option<&str>, target: Option<&str>) -> AffinityRel {
        let (Some(a), Some(t)) = (attacker, target) else {
            return AffinityRel::Neutral;
        };
        if self.strong_against.get(a).is_some_and(|beats| beats == t) {
            AffinityRel::Strong
        } else if self.strong_against.get(t).is_some_and(|beats| beats == a) {
            AffinityRel::Weak
        } else {
            AffinityRel::Neutral
        }
    }
}

/// Semantic slots the evaluation context can fill. Serde names match the SSOT's
/// `battle.formula.vars` values (camelCase).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Slot {
    Attack,
    Defence,
    MaxHp,
    Speed,
    Accuracy,
    Resistance,
    BaseAttack,
    BaseDefence,
    BaseMaxHp,
    CurHp,
    HpPercent,
    MaxStamina,
    Stamina,
    BuffCount,
    DebuffCount,
    Level,
    SkillLevel,
    IsBoss,
    IsMinion,
    AliveAllies,
    DeadAllies,
    AliveEnemies,
    /// Double-ascension rank (blessing scaling).
    DoubleAscend,
    /// Σ of shield values on the unit — modeled as a FRACTION of max HP
    /// (`UnitCtx::shield_frac`), because the shields that matter for
    /// shield-scaled damage (Shield set & co.) are themselves %-of-HP:
    /// an absolute input would make damage fall as gear adds HP, breaking
    /// the monotonicity every solver bound rests on.
    ShieldsSum,
    /// The GRANT skill's own level (relic ladders).
    GrantLevel,
    /// Copies of the same grant in the unit's list (set-piece counts).
    GrantCopies,
    /// Whether the estimated cast is AoE (grant conditions branch on it).
    IsAoe,
    /// Battle-so-far counters (`BattleCtx`): enemies the owner killed, uses of
    /// the estimated skill, hits already landed on this target, hits taken
    /// from this enemy — the ramp masteries' inputs.
    Kills,
    SkillUses,
    HitsOnTarget,
    HitsTaken,
    /// Whether the fight is PvP (arena/siege) — `BattleCtx::is_pvp`.
    IsPvp,
    /// Whether the estimated cast is the owner's default skill (A1).
    IsDefaultSkill,
}

impl Vocab {
    /// Splits a raw token into (slot, reads-from-target). `None` = not in the
    /// vocabulary → the evaluator reports it unresolved.
    pub fn lookup(&self, token: &str) -> Option<(Slot, bool)> {
        // Relation-target tokens are NEVER resolvable in a direct-cast
        // estimate — checked first because the plain target prefix is a
        // prefix of the relation prefix's tail in some grammars.
        if token.starts_with(&self.relation_target_prefix) {
            return None;
        }
        if let Some(rest) = token.strip_prefix(&self.target_prefix) {
            return self.vars.get(rest).map(|s| (*s, true));
        }
        self.vars.get(token).map(|s| (*s, false))
    }
}
