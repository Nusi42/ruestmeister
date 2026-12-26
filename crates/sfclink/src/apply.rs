//! The gear wire shapes and the decision shapes the UI reads.
//!
//! The DECIDING is SFC's, not ours: `crate::decide` loads the decision
//! library SFC builds and hands it the account's gear plus a `.sfc` recipe
//! document, and `server::decide_gear` fills the types below from its answer.
//! That is the whole arrangement — the normalization rules that decide
//! whether a threshold matches live in SFC's repo, where SFC can test them,
//! instead of being re-implemented here where SFC cannot.
//!
//! Flow: read artifacts (ArtifactLog rows from the bridge) → hand them to the
//! decision library verbatim → per-artifact keep/sell/safeguarded.

use serde::{Deserialize, Serialize};

// ---- bridge /artifacts wire shapes ----

#[derive(Debug, Deserialize)]
pub struct ArtifactsResponse {
    #[serde(default)]
    pub artifacts: Vec<ArtifactRow>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactRow {
    pub id: i64,
    pub kind_id: i64,
    pub rank_id: i64,
    pub rarity_id: i64,
    pub set_kind_id: i64,
    #[serde(default)]
    pub required_fraction: i64,
    #[serde(default)]
    pub level: i64,
    /// Chaos-ore rework counter (`rerollsCount`). The engine gates its
    /// `if_reworked` / `if_not_reworked` recipe tags on it; the game sends
    /// null for a never-reworked piece, which reads the same as 0.
    #[serde(default)]
    pub rerolls_count: Option<i64>,
    #[serde(default)]
    pub read_only: bool,
    pub primary: Option<StatBlock>,
    #[serde(default)]
    pub secondary: Vec<StatBlock>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatBlock {
    pub id: i64,
    #[serde(default)]
    pub is_absolute: i64,
    #[serde(default)]
    pub stat_value: f64,
    #[serde(default)]
    pub m_value: f64,
    /// Glyph share. Mirrored from the wire but NOT part of the value a rule
    /// sees: SFC's importer builds its `subValues` from base + mythical
    /// bonus only (`gearDbNormalizer.ts`, `buildSubValueMap`: "pre-glyph",
    /// glyphs ride along as preview extras), so counting it here made a
    /// piece pass a threshold in our verdict that SFC's preview of the same
    /// sellfile failed — the one thing the two must never disagree on.
    #[serde(default)]
    pub glyph_value: f64,
    /// `RarityBasedPowerUpValue` — the LIVE mythical substat bonus (the
    /// bridge's `mValue`, the game's `MythicalValue`, measures dead).
    #[serde(default)]
    pub r_value: f64,
}

// ---- decisions ----

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Verdict {
    Keep,
    Sell,
}

#[derive(Debug, Clone, Serialize)]
pub struct ItemVerdict {
    pub id: i64,
    /// The name of the rule that decided this piece, when the sellfile gave
    /// it one (`RecipeName`). `None` for an unnamed rule — the field is
    /// optional in the format, and real exports leave it empty as often as
    /// not — and for a piece NO rule matched (which is kept by default).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rule: Option<String>,
    /// Whether any rule matched the piece at all.
    ///
    /// An UNMATCHED piece is kept — never sell what the sellfile didn't call
    /// out — but it is kept by DEFAULT, not by a decision, and the two are
    /// worth telling apart on screen: "no rule covers this" is a gap in the
    /// sellfile, while "a rule keeps this" is an answer.
    pub matched: bool,
    pub slot: i64,
    pub set: i64,
    pub rank: i64,
    pub rarity: i64,
    pub locked: bool,
    pub verdict: Verdict,
    /// Kept, and a safeguard decided it — the same test as SFC's preview
    /// (`verdicts::PieceVerdict::safeguarded` says when).
    ///
    /// Always `false` on the `.hsf` route and that is a property of the
    /// FORMAT, not a shortcut: `cleanHsfForExport` strips the
    /// `__source: "safeguards"` marker, so an injected rule is
    /// indistinguishable from an ordinary keep once exported. Only the
    /// `.sfc` route (the decision library) can see it.
    pub safeguarded: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct SellPreview {
    pub total: usize,
    pub sell: usize,
    pub keep: usize,
    /// How many rules the sellfile carries. Surfaced so the Gear screen can
    /// say WHICH sellfile is judging — a file name alone does not tell the
    /// user whether the export they just pushed actually arrived, and "0
    /// rules" is the clearest possible signal that something is wrong with
    /// the file rather than with their gear.
    pub rule_count: usize,
    /// Locked-in-game items that the sellfile marks sell (surfaced so the
    /// user can see the game will refuse to sell them).
    pub locked_conflicts: usize,
    pub items: Vec<ItemVerdict>,
}
