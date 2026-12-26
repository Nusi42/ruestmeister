//! Combat math shared by the battle UI and the (future) gear optimizer.
//!
//! The game expresses every skill effect's strength as a formula string in its
//! static data (`EffectType.MultiplierFormula`, e.g. `4.65*ATK` or
//! `0.03*TRG_HP`), optionally gated by a boolean `Condition` string. This crate
//! implements that expression language (parser + evaluator, [`expr`]), the
//! vocabulary that maps the game's variable tokens to semantic slots
//! ([`vocab`], deserialized from the SSOT's `battle.formula`), and the damage
//! pipeline ([`damage`]) that turns a distilled skill record plus attacker /
//! target stat blocks into a min–max damage estimate.
//!
//! Honesty rule: any token the vocabulary doesn't cover makes the affected
//! effect **unresolved** — reported as such, never silently guessed. The
//! distilled skill corpus lives in `docs/reference/data/skill-formulas.json`
//! (regenerate with `scripts/dump-skills.mjs`; the test suite re-parses the
//! whole corpus so a game update that changes the formula grammar fails loudly).

pub mod damage;
pub mod expr;
pub mod profile;
pub mod trackers;
pub mod vocab;

pub use damage::{
    BattleCtx, Book, Corpus, EffectDef, EffectEstimate, ExactAnswer, ExactEffect, Mitigation,
    SkillDef, SkillEstimate, UnitCtx,
};
pub use expr::Expr;
pub use profile::{CrossTerm, DamageProfile, LinearDamage, Unscoreable};
pub use vocab::{Slot, Vocab};
