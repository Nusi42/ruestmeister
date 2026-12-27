//! Gear-build search. Pure math — no bridge, no I/O: the caller assembles the
//! candidate pool (see [`pool`]) and gets back the top-N builds.
//!
//! ONE search path: exact branch-and-bound (the old
//! Exact/Balanced/Fast precision tiers are gone; speed comes from the
//! algorithm, never from dropping candidates). The machinery, in the order it
//! pays off:
//!  - every piece collapses ONCE to an effective per-champion stat vector
//!    (flat + pct × base; crit adds directly), so the hot loop is pure adds;
//!  - set bonuses fold into the running totals incrementally the moment a
//!    piece count crosses a completion/tier threshold — leaves cost nothing
//!    (set ids are remapped to dense indices, so the hot loop indexes arrays,
//!    never hashes);
//!  - group dominance: within a slot, a piece whose relevant effective
//!    stats are all ≤ another piece of the same dominance GROUP is dropped.
//!    A set the run can see (bonus on a scored/min/max/tie-break axis, or
//!    required) is its own group; every INERT set and set-less piece shares
//!    one group, since swapping among them changes nothing the run measures.
//!    Every dropped piece's build has a counterpart (swap in the dominator)
//!    that scores ≥ it and stays feasible, so rank 1 is still the true
//!    optimum; later ranks only lose strictly-worse near-duplicate variants.
//!    Tie-breaker axes count as relevant here, so reduction never eats a
//!    tie-winner;
//!  - candidates sort best-first (own score gain + pro-rata set potential +
//!    the amortized ignore-DEF/amp share of the piece's own grant set — a
//!    damage run values Savage & co. by their ladder, not their raw stats),
//!    and the per-candidate suffix maxima are monotone in the candidate
//!    index, so one failed bound BREAKS the rest of the slot's loop; the
//!    damage ceilings (mitigation, amp) refine per candidate index the same
//!    way (suffix maxima of the slot's grant shares), and each node takes
//!    the MIN of two ceiling arms — the amortized bank and the EXACT arm
//!    (worn ladder totals + each grant set's best jump through slots that
//!    can still supply it): the bank's phantom shares for partial sets
//!    vanish once the ladder's slots are behind the search;
//!  - the candidate loop additionally re-evaluates the CHILD's joint
//!    profile frontier at the slot-restricted optimistic child (per-axis
//!    suffix maxima over candidates i.. only — the completion stays joint
//!    via the depth+1 frontier), single-curve runs only: without it the
//!    loop's per-axis corner spawned ~159 children per surviving node that
//!    the child's entry check then killed one by one (measured: 2.55G of 2.56G depth-6
//!    entries dead on arrival);
//!  - the set-bonus upper bound is depth-aware: per axis
//!    min(every set fully stacked, remaining picks × best single-piece set
//!    gain) — tight where it matters, deep in the tree;
//!  - GENERIC direction bounds (any number of active axes): for a set of non-negative axis combinations λ — each floor
//!    axis alone, floor pairs, all floors, and score+floors couplings — the
//!    per-slot suffix maxima of λ·pot bound what the remaining picks can add
//!    IN THAT DIRECTION. Per-axis independence is the classic leak (no piece
//!    is best on every axis at once); a dotted maximum charges each candidate
//!    for its whole trade-off, so floors on unscored axes prune near the
//!    root instead of at the leaves. Survival joins via an affine upper
//!    envelope of eHP over the root HP×DEF box
//!    (survival prunes like a balanced HP/DEF run), constant carried as a
//!    score-floor offset;
//!  - warm start: greedy dives along those same directions seed the top-N
//!    heap before the search, so the score floor cuts from the first node
//!    (seed combos are remembered and never double-inserted); floored
//!    damage runs additionally run capped mini-searches on a per-slot
//!    shortlist — one open, plus one per top ignore-DEF/amp GRANT-SET
//!    family with that set required (probe the
//!    ignore-DEF level the optimum needs and go straight there);
//!  - optional lexicographic tie breakers (both modes): equal-score builds
//!    rank by an ordered list of axes (eHP allowed where it isn't already the
//!    score). Exact — bound cuts keep score-ties alive (< instead of ≤), so
//!    the tie-winner is provably found.
//!
//! Kept-slot support: `optimize` takes `fixed` pieces (slots the user keeps
//! at their current gear) — they fold into the start totals and seed the set
//! counts; the search never branches over them but every bound, requirement
//! and reported build accounts for them.
//!
//! Scores are monotone non-decreasing in every stat (weights ≥ 0, caps clamp,
//! eHP rises with HP and DEF), which is what makes the per-stat optimistic
//! completion an admissible bound; direction bounds additionally need λ ≥ 0,
//! which every built direction satisfies.

use serde::{Deserialize, Serialize};
use std::cmp::Ordering;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering as AtomicOrdering};
use std::sync::{Arc, Mutex};

mod layers;
pub mod pool;

/// Stat axis order — index into every `[f64; STATS]` sheet. Axes 0..8 are
/// the classic gear stats (SSOT `artifacts.statKinds` ids 1..8, axis =
/// id − 1); axes 8..16 are the anomalous-accessory substats (SSOT
/// `artifacts.anomalousStatKinds` ids 11..18, axis = id − 3 — ids 9/10 are
/// CriticalHeal/IgnoreDefence, outside the gear axes).
pub const STATS: usize = 18;
/// INTERNAL axis: the worn sets' damage-TAKEN cut (Stalwart 30% against
/// hits on the whole team, Defiant 15% per set) — the game sums these into
/// one modifier, so the axis sums them too, and eHP divides by `1 − Σ` with
/// the folded anomalous taken axes. No piece carries
/// it; only set lines do ([`sets_for_run`]).
pub const SET_CUT: usize = 16;
/// INTERNAL axis: the worn sets' SHIELD as a share of HP (Shield and
/// Bolster 30%, each Divine set 15%) — all of them add into ONE shield in
/// the game, so the axis adds them, and eHP is multiplied by `1 + share`.
/// Only set lines carry it, and only while the Scenario counts set shields.
pub const SET_SHIELD: usize = 17;
/// The classic 8-axis slice. Champion BattleStats sheets, set bonuses and
/// the CalcArtifactsBonus parity check speak ONLY these — anomalous stats
/// never appear on a champion sheet, so their sheet axes stay 0.
pub const CORE_STATS: usize = 8;
/// First anomalous axis (stat id 11 — PvE DMG dealt).
pub const ANOM: usize = 8;
// The combat probe's gear axes (`combat::profile::AXES` — the linear damage
// form, a grant's stat gate, its rider and stat-share forms) index the first
// axes of THIS sheet unconverted: one order, defined there.
pub use combat::profile::{ACC, ATK, CD, CR, DEF, HP, RES, SPD};
const _: () = assert!(combat::profile::AXES <= CORE_STATS);

/// Stat-block id → axis (classic 1..8, anomalous 11..18; None otherwise).
pub fn stat_id_to_axis(id: i64) -> Option<usize> {
    match id {
        1..=8 => Some((id - 1) as usize),
        11..=18 => Some((id - 3) as usize),
        _ => None,
    }
}

/// Axis → stat-block id (inverse of [`stat_id_to_axis`]).
pub fn axis_to_stat_id(axis: usize) -> i64 {
    if axis < ANOM {
        axis as i64 + 1
    } else {
        axis as i64 + 3
    }
}

/// Widens a classic 8-axis sheet into the full axis space (anomalous axes
/// zero) — champion base sheets and oracle captures are core-wide by nature.
pub fn core_sheet(core: [f64; CORE_STATS]) -> [f64; STATS] {
    let mut out = [0.0; STATS];
    out[..CORE_STATS].copy_from_slice(&core);
    out
}

/// Per-axis labels for bench/diagnostic output (the UI speaks its own
/// vocabulary) — one table so every example prints the same columns.
pub const AXIS_DEBUG_LABELS: [&str; STATS] = [
    "HP",
    "ATK",
    "DEF",
    "SPD",
    "RES",
    "ACC",
    "CR",
    "CD",
    "PVE+",
    "PVP+",
    "BOSS+",
    "DNG+",
    "PVE-",
    "PVP-",
    "BOSS-",
    "DNG-",
    "SETCUT",
    "SETSHIELD",
];

/// One decoded stat contribution of a piece (glyph + mythical already summed
/// in by the caller). `stat` is the 0-based axis; percent values are fractions.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct StatLine {
    pub stat: usize,
    pub flat: bool,
    pub value: f64,
}

impl StatLine {
    /// Whether this line adds directly to the stat (points, or a fraction on
    /// a fraction-valued axis). C.RATE/C.DMG gear values are encoded as
    /// "percent" but are ABSOLUTE additions to the crit fraction — never a
    /// share of the base value (verified against the game's own
    /// `CalcArtifactsBonus`, parity sweep). Anomalous substats
    /// (axes ≥ [`ANOM`]) are the same shape: percent-encoded fractions that
    /// add directly — a champion has no base value on those axes.
    pub fn adds_directly(&self) -> bool {
        self.flat || self.stat == CR || self.stat == CD || self.stat >= ANOM
    }
}

/// One artifact in the candidate pool, fully decoded.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Piece {
    pub id: i64,
    /// Slot 1..9 (SSOT `artifacts.slots`).
    pub slot: u8,
    /// setKindId (0 = no set).
    pub set: i64,
    /// All stat contributions: primary + substats + ascension.
    pub lines: Vec<StatLine>,
    /// Ascension theorycraft variant tag ("statId:flat|pct") when this piece
    /// is one of several candidate-ascension copies of the same physical
    /// artifact — the winning tag surfaces on the build so the UI can show
    /// which ascension the optimizer chose. None = the real ascension.
    #[serde(default)]
    pub ascend_variant: Option<String>,
    /// Upgrade theorycraft tag: the (level, ascend level) this candidate was
    /// scored at when a pool transform raised it — surfaces on the build like
    /// `ascend_variant`. None = the piece's real level and ascension level.
    #[serde(default)]
    pub shape: Option<PieceShape>,
}

/// The upgrade state a theorycrafted candidate was scored at.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PieceShape {
    /// Artifact level the primary stat was valued at (a milestone, 0..16).
    pub level: i64,
    /// Artifact-ascension level the bonus stat was valued at (0..6).
    pub ascend: i64,
}

/// One tier of a VARIABLE set: the TOTAL bonuses at exactly `pieces` worn
/// pieces (game `ArtifactSubSetInfo` — lookup by count, not increments;
/// verified live: Supersonic tier1 RES+20, tier2 RES+20 + HP15%).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SetTier {
    pub pieces: u32,
    pub bonuses: Vec<StatLine>,
}

/// One set's damage-TAKEN cut by worn count (`Settings::set_taken`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetTaken {
    pub set: i64,
    /// The damage-taken cut at each worn count (→ [`SET_CUT`]).
    pub by_count: [f64; 10],
    /// The shield's share of HP at each worn count (→ [`SET_SHIELD`]).
    #[serde(default)]
    pub shield: [f64; 10],
}

/// The run's set definitions with the worn sets' damage-TAKEN cuts and
/// shields folded in as stat lines on the two internal axes ([`SET_CUT`],
/// [`SET_SHIELD`]) — so they reach the totals, the score, the exact model
/// and every set bound the way any set stat does. A classic set whose values
/// grow by one share per completion (Defiant, a Divine shield) takes them as
/// one line each; any other (Stalwart's single cut, Shield's one 4-piece
/// shield) becomes a ladder of completions holding each count's exact value;
/// a variable set takes its values per tier. Lines are divided by the set
/// amplifier the search multiplies every set line by (Lore of Steel), so
/// what lands is the value itself. Borrowed untouched when there is nothing
/// to fold.
pub fn sets_for_run<'a>(
    sets: &'a [SetDef],
    st: &Settings,
    ctx: &ChampionCtx,
) -> std::borrow::Cow<'a, [SetDef]> {
    let live = |t: &SetTaken| t.by_count.iter().chain(t.shield.iter()).any(|&v| v > 0.0);
    if !st.set_taken.iter().any(live) {
        return std::borrow::Cow::Borrowed(sets);
    }
    let amp = ctx.set_amplifier.max(1e-9);
    let mut out = sets.to_vec();
    for t in st.set_taken.iter().filter(|t| live(t)) {
        let Some(def) = out.iter_mut().find(|d| d.set == t.set) else { continue };
        let channels = [(SET_CUT, &t.by_count), (SET_SHIELD, &t.shield)];
        let lines_at = |n: usize| -> Vec<StatLine> {
            channels
                .iter()
                .filter(|(_, v)| v[n.min(9)] > 0.0)
                .map(|(axis, v)| StatLine { stat: *axis, flat: true, value: v[n.min(9)] / amp })
                .collect()
        };
        if def.tiers.is_empty() {
            let per = def.pieces.max(1) as usize;
            let comps = 9 / per;
            let linear = channels
                .iter()
                .all(|(_, v)| (1..=comps).all(|c| (v[c * per] - c as f64 * v[per]).abs() <= 1e-9));
            if linear {
                def.bonuses.extend(lines_at(per));
            } else {
                def.tiers = (1..=comps)
                    .map(|c| {
                        let mut bonuses: Vec<StatLine> = def
                            .bonuses
                            .iter()
                            .map(|l| StatLine { value: l.value * c as f64, ..*l })
                            .collect();
                        bonuses.extend(lines_at(c * per));
                        SetTier { pieces: (c * per) as u32, bonuses }
                    })
                    .collect();
            }
        } else {
            for tier in &mut def.tiers {
                let add = lines_at(tier.pieces as usize);
                tier.bonuses.extend(add);
            }
        }
    }
    std::borrow::Cow::Owned(out)
}

/// A set-bonus definition. Classic sets: `bonuses` × completions
/// (`pieces` per completion). Variable sets: `tiers` — the highest tier with
/// `pieces ≤ worn` applies once, `bonuses` stays empty.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SetDef {
    pub set: i64,
    /// Pieces per completion (2/4/9) — classic sets.
    pub pieces: u32,
    /// Percent bonuses are fractions of BASE; flat are points.
    pub bonuses: Vec<StatLine>,
    /// Per-piece-count totals — variable sets.
    #[serde(default)]
    pub tiers: Vec<SetTier>,
}

/// Champion context: base sheet plus the oracle-captured non-artifact bonus.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChampionCtx {
    pub base: [f64; STATS],
    /// Gear-independent bonus, per stat (flat points): total oracle bonus −
    /// artifacts oracle bonus, and when the masteries sheet is captured the
    /// caller further swaps it for the PICKED masteries' stat nodes
    /// (see [`pool::champion_ctx`]).
    pub other: [f64; STATS],
    /// LINEAR multiplier on set bonuses used inside the search (1 + los_amp
    /// when Lore of Steel is picked). The search's running totals apply it
    /// multiplicatively — the game's own rounding (see
    /// [`lore_of_steel_bonus`]) diverges from this by at most ±0.5 point per
    /// percent axis, which reported builds correct via the exact model.
    #[serde(default = "one")]
    pub set_amplifier: f64,
    /// Lore-of-Steel amplifier fraction (0.15 when picked, 0 otherwise) —
    /// feeds the EXACT set-bonus amplification of reported builds.
    #[serde(default)]
    pub los_amp: f64,
    /// The awakening rank this sheet was folded FOR — a theorycraft
    /// (`pool::apply_awakening_pick`); None = the champion's own. The effect
    /// reading takes its `ownersDoubleAscendLevel` from here, so a blessing's
    /// rank ladder and the rank's stat lines move together.
    #[serde(default)]
    pub awakening_grade: Option<i64>,
    /// Her own grants that are a SHARE of her pre-buff sheet — the relic's
    /// "+1% DEF per …" (`0.01*B_DEF*n`, and the B_* sheet holds her gear):
    /// each axis `to` gains `k × total[from]` per build. Linear, so it is
    /// applied to every PART of a sheet — each piece's contribution, each
    /// set bonus, the gearless sheet — and the search sees the coupled
    /// vectors everywhere: the exact score, every bound and the dominance
    /// filter alike, with nothing of its own to bound (`k ≥ 0` keeps every
    /// contribution non-negative). Read off the grants by
    /// `pool::apply_grant_stats`; empty = no such grant.
    #[serde(default)]
    pub coupling: Vec<Coupling>,
    /// Her grants' CONSTANT stat points (flat points per stat, at each
    /// row's weight): a blessing's or relic's grant line that is not a
    /// share, and a share's constant part. Added AFTER the couplings
    /// ([`ChampionCtx::sheet`]): a grant's stat change is a passive buff,
    /// not part of her pre-buff B_* sheet, so no share reads it. Folded by
    /// `pool::apply_grant_stats`; zero = no such grant.
    #[serde(default)]
    pub grant_points: [f64; STATS],
}

/// One linear coupling between two sheet axes: `to` gains `k × total[from]`
/// (see [`ChampionCtx::coupling`]). `k ≥ 0`.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Coupling {
    pub to: usize,
    pub from: usize,
    pub k: f64,
}

impl ChampionCtx {
    /// A sheet contribution with her couplings applied — every `from`
    /// value read BEFORE any coupling lands (the B_* sheet is pre-buff, so
    /// one share never feeds another, nor a grant's constant —
    /// [`ChampionCtx::grant_points`] rides outside).
    pub fn coupled(&self, v: [f64; STATS]) -> [f64; STATS] {
        let mut out = v;
        for c in &self.coupling {
            out[c.to] += c.k * v[c.from];
        }
        out
    }

    /// Her finished totals from a pre-buff sheet (base, the non-gear
    /// bonus, gear): coupled, then her grants' constants on top.
    pub fn sheet(&self, pre_buff: [f64; STATS]) -> [f64; STATS] {
        let mut out = self.coupled(pre_buff);
        for s in 0..STATS {
            out[s] += self.grant_points[s];
        }
        out
    }

    /// Her sheet without gear: base, the non-gear bonus, coupled, plus her
    /// grants' constants.
    pub fn gearless(&self) -> [f64; STATS] {
        let mut v = [0.0; STATS];
        for s in 0..STATS {
            v[s] = self.base[s] + self.other[s];
        }
        self.sheet(v)
    }
}
pub(crate) fn one() -> f64 {
    1.0
}

/// One mastery's out-of-battle contribution (distilled `bonus` records of
/// mastery-tree.json). Battle-proc masteries carry neither field.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MasteryDef {
    pub id: i64,
    /// Plain stat node — same axis/fraction semantics as gear stat lines.
    #[serde(default)]
    pub line: Option<StatLine>,
    /// Lore of Steel: the set-bonus amplifier fraction (0.15).
    #[serde(default)]
    pub set_amplifier: Option<f64>,
}

/// Stat-node contribution of a mastery pick list (flat points per stat).
/// Every current node is flat or a crit fraction (adds directly); percent
/// nodes would apply to base, mirroring set bonuses.
pub fn mastery_stat_bonus(picks: &[i64], defs: &[MasteryDef], base: &[f64; STATS]) -> [f64; STATS] {
    let mut out = [0.0; STATS];
    for def in defs {
        if !picks.contains(&def.id) {
            continue;
        }
        if let Some(l) = &def.line {
            out[l.stat] += if l.adds_directly() { l.value } else { l.value * base[l.stat] };
        }
    }
    out
}

/// Set-bonus amplifier fraction of a pick list (0.0 without Lore of Steel).
pub fn mastery_set_amplifier(picks: &[i64], defs: &[MasteryDef]) -> f64 {
    defs.iter().filter(|d| picks.contains(&d.id)).filter_map(|d| d.set_amplifier).sum()
}

/// Whether LoS treats a set bonus on this axis as a DIRECT addition — the
/// game's `IsFlatBonusForArtifactSet` (probed live): RES/ACC and
/// the crit fractions. The other four axes take the percent branch.
fn los_flat_kind(stat: usize) -> bool {
    // Anomalous axes are fractions (a set's damage-taken cut, `sets_for_run`)
    // — rounding them to a whole point would erase them.
    stat == RES || stat == ACC || stat == CR || stat == CD || stat >= ANOM
}

/// The EXACT Lore-of-Steel term (flat points per stat) for a concrete piece
/// list — our model of the amplifier part of the game's
/// `CalcMasteriesBonus`/`GetMasteryBonusValue`, pinned by live probes:
///  - percent-kind axes (HP/ATK/DEF/SPD): base-relative points are summed
///    ACROSS ALL completed sets, multiplied by the amplifier and then rounded
///    to the nearest whole point ONCE per stat (two Perception pairs on base
///    SPD 99 → round(0.15·2·0.05·99) = 1, never 2·round(0.74));
///  - flat-kind axes (RES/ACC/C.RATE/C.DMG): a raw multiply, never rounded
///    (the amplifier itself is the game's truncated Fixed 0.15, which the
///    distilled defs carry verbatim — that is why oracle RES reads 2.9999…).
pub fn lore_of_steel_bonus(
    pieces: &[&Piece],
    sets: &[SetDef],
    base: &[f64; STATS],
    amp: f64,
) -> [f64; STATS] {
    if amp == 0.0 {
        return [0.0; STATS];
    }
    let mut pts = [0.0; STATS];
    for (set, n) in worn_sets(pieces) {
        if let Some(def) = sets.iter().find(|d| d.set == set) {
            let p = set_points_at(def, n, base);
            for s in 0..STATS {
                pts[s] += p[s];
            }
        }
    }
    los_term(&pts, amp)
}

/// A set's bonus at a worn count as RAW points: base-resolved, before any
/// amplifier and any coupling — what Lore of Steel amplifies.
fn set_points_at(def: &SetDef, n: u32, base: &[f64; STATS]) -> [f64; STATS] {
    let mut out = [0.0; STATS];
    let mut apply = |lines: &[StatLine], mult: f64| {
        for b in lines {
            out[b.stat] +=
                if b.adds_directly() { b.value * mult } else { b.value * mult * base[b.stat] };
        }
    };
    if !def.tiers.is_empty() {
        if let Some(tier) = def.tiers.iter().filter(|t| t.pieces <= n).max_by_key(|t| t.pieces) {
            apply(&tier.bonuses, 1.0);
        }
    } else {
        let comps = (n / def.pieces.max(1)) as f64;
        if comps > 0.0 {
            apply(&def.bonuses, comps);
        }
    }
    out
}

/// The EXACT Lore-of-Steel term of a sheet's summed raw set points
/// ([`set_points_at`] over every worn set) — [`lore_of_steel_bonus`]'s rule:
/// a flat-kind axis is a raw multiply, a percent-kind one rounds ONCE.
fn los_term(pts: &[f64; STATS], amp: f64) -> [f64; STATS] {
    let mut out = [0.0; STATS];
    for s in 0..STATS {
        out[s] = if los_flat_kind(s) { amp * pts[s] } else { (amp * pts[s]).round() };
    }
    out
}

/// What the game-exact sheet ([`reported_sheet`]) adds to the search's
/// linear one for the same worn sets, given their summed raw points: the
/// exact LoS term minus the linear amplifier's share of the set bonuses,
/// coupled. A function of the worn COUNTS alone — the pieces' own lines are
/// identical on both sheets. Within ±0.5 (coupled) on a percent-kind axis
/// and 0 on a flat-kind one while `set_amplifier = 1 + los_amp`
/// (`pool::champion_ctx`); see [`los_divergence`].
fn los_correction(pts: &[f64; STATS], ctx: &ChampionCtx) -> [f64; STATS] {
    let exact = los_term(pts, ctx.los_amp);
    let mut d = [0.0; STATS];
    for s in 0..STATS {
        d[s] = exact[s] - (ctx.set_amplifier - 1.0) * pts[s];
    }
    ctx.coupled(d)
}

/// The most [`los_correction`] can move each axis, either way: half a
/// point on every percent-kind axis (the rounding), coupled — zero without
/// Lore of Steel.
fn los_divergence(ctx: &ChampionCtx) -> [f64; STATS] {
    let mut half = [0.0; STATS];
    if ctx.los_amp != 0.0 {
        for (s, h) in half.iter_mut().enumerate() {
            if !los_flat_kind(s) {
                *h = 0.5;
            }
        }
    }
    ctx.coupled(half)
}
fn unit_potentials() -> [f64; STATS] {
    [1.0; STATS]
}

#[derive(Debug, Clone, Copy, Default, Serialize, Deserialize)]
pub struct StatRule {
    /// Balanced-mode weight (0 = ignored).
    #[serde(default)]
    pub weight: f64,
    #[serde(default)]
    pub min: Option<f64>,
    #[serde(default)]
    pub max: Option<f64>,
    /// Surplus above the cap scores zero.
    #[serde(default)]
    pub cap: Option<f64>,
}

/// One tie-breaker key: a plain stat axis, the eHP curve (the survival
/// score), or the expected damage of the configured skill — compared
/// lexicographically, in list order, on exact score ties.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TieBreak {
    Ehp,
    Damage,
    Stat(usize),
}

/// eHP curve constants (SSOT `battle.combat`), passed in so this crate stays
/// free of surface parsing.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct EhpCurve {
    pub max_mitigation: f64,
    pub def_exp_factor: f64,
    pub def_exp_divisor: f64,
}

/// The expected-damage pseudo-stat: one skill's damage against one enemy,
/// compiled by the caller (crates/combat linear probe — the estimate pipeline
/// stays the one damage implementation) into a closed form this crate can
/// score exactly and bound admissibly:
///
/// ```text
/// damage(t, ig) = L(t) · crit(t) · through(enemy_def · (1 − ig))
/// L(t)     = c0 + Σ coeff[s]·t[s]        (hits, books, proc chance folded)
/// crit(t)  = 1 + CD          (crit guaranteed — the default)
///          = 1 + min(CR, cap)·CD          (average hit)
/// through  = the mitigation curve (same constants as eHP)
/// ig       = own ignore-DEF + set-granted ignore-DEF of the build
/// ```
///
/// Monotone non-decreasing in every axis (coeff ≥ 0 verified by the probe,
/// crit axes clamp, more ignore-DEF only helps) — exactly the property every
/// bound in this crate rests on.
///
/// Amplifier grants ARE folded: `pool::compile_damage` reads the champion's
/// masteries, her blessing and the relic she WEARS — the sync resolves that
/// one (SSOT `_heroRelicComment`: `RelicDataByHeroId` → the ACTIVATED
/// instance, at its own level and rank), and a theorycraft pick replaces it
/// — through `pool::champion_effect_rows`, and scales `c0`/`coeff`/`cross`
/// by the weighted damage-multiplier while the weighted ignore-DEF joins
/// `ignore_def_own`. Exact, because the compiled form is linear in the gear
/// axes and a grant rides no gear axis. (The relic's STAT half rides the
/// sheet instead, through [`pool::apply_relic_pick`].) What stays OUT — so a
/// score is still a FLOOR for a champion leaning on any of it:
///
/// - **Flat riders** (Warmaster, Giant Slayer). Un-mitigated, and this form
///   is pre-mitigation. Deliberate: a constant added to every build cannot
///   reorder them, so the row shows the value instead. Their proc chance is
///   undecodable today anyway (corpus `chance` is `-1` where a real one
///   exists — BACKLOG A2).
/// - **Ramp masteries** (Kill Streak, Methodical, Ruthless Ambush, Delay
///   Death). Their `BattleCtx` counters are not read off the live board yet
///   (C3), so they resolve at zero.
/// - **Crit-granting effects.** `collect_amplifiers` carries a def-shred and
///   a damage-multiplier channel only; every other effect kind on a granted
///   skill is skipped.
/// - **Board-state counters inside a skill's OWN formula** — the SSOT's
///   `castVars` pins (`unappliedStatusEffectsCountByCurrentSkill` & co.) hold
///   them at zero to keep the estimate a floor. Seer's Karma Burn
///   (`0.1*TRG_HP + 0.03*TRG_HP*unapplied…`) scores its 10% baseline, and a
///   live 6-buff cast measured 3.1–5.3× that (Dark Fae 119).
///   Like the riders, a pure scalar on a formula carrying no gear axis: it
///   cannot reorder builds, only the magnitude shown.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DamageObjective {
    /// Pool share (0..1, normalized alongside stat weights and eHP by
    /// `solver_settings`). 0 = tie-break-only (the objective still carries
    /// the compiled form for `TieBreak::Damage`).
    #[serde(default)]
    pub weight: f64,
    /// Ghost divisor: the maximum expected damage achievable from this pool
    /// (an extra [`stat_potentials`] ghost). 1.0 until the ghosts ran — and
    /// permanently in a PURE damage run, which scores raw expected damage.
    #[serde(default = "one")]
    pub potential: f64,
    /// L's constant term (pure enemy-side scalers land entirely here).
    pub c0: f64,
    /// L's per-axis coefficients (crit axes are always 0).
    pub coeff: [f64; STATS],
    /// L's single bilinear product term `q·t[a]·t[b]` (q > 0) — the corpus's
    /// `ATK×(x+SPD/y)` family. Monotone like everything else, so the
    /// per-axis-optimism bounds stay admissible (product of per-axis maxima
    /// ≥ the max product); the direction envelopes over-approximate it with
    /// a McCormick plane and the damage PROFILES simply don't arm (they are
    /// accelerators built on per-candidate-additive L gains, which a product
    /// is not).
    #[serde(default)]
    pub cross: Option<combat::CrossTerm>,
    /// FLAT-shield dilution: damage carries the verified factor
    /// `× (1 + S/HP)` (S = this value) — the ONE sanctioned DECREASING
    /// dependence. Admissibility without new machinery: HP only grows along
    /// a search path, so evaluating the factor at a node's RUNNING HP
    /// upper-bounds every completion — and HP is deliberately NOT a score
    /// axis (the probe guarantees `coeff[HP] == 0`), so the score bound's
    /// `opt[HP]` IS the running value. Dominance flips HP to a HARMING axis
    /// (see [`relevance`]) so the prefilter keeps low-HP variants; the
    /// direction planes fold the factor's ceiling (at gearless HP) into
    /// their constant; the damage profiles stand down. Runs that ALSO score
    /// HP upward (eHP share, HP weight) are refused by
    /// [`pool::validate_damage_run`] — opposite pulls on one axis would
    /// need per-share optimism this crate doesn't carry.
    #[serde(default)]
    pub dilution: Option<f64>,
    /// Which hit the crit multiplier scores — see [`CritMode`].
    #[serde(default)]
    pub crit_mode: CritMode,
    /// Crit-chance cap (fraction, SSOT `battle.combat`).
    pub crit_cap: f64,
    /// Flat C.RATE delta from Scenario crit-stat effects (Increase/Decrease
    /// C.RATE — game semantics: percentage points, not a multiplier). Read
    /// in [`CritMode::Avg`] only; the crit-hit reading presumes the crit.
    #[serde(default)]
    pub crit_chance_delta: f64,
    /// Flat C.DMG delta (Increase/Decrease C.DMG), same semantics — shifts
    /// the C.DMG total inside the crit multiplier, clamped at 0 as a whole.
    #[serde(default)]
    pub crit_damage_delta: f64,
    /// The configured enemy's DEF (the mitigation curve's input).
    pub enemy_def: f64,
    /// The champion's own (non-gear) ignore-DEF fraction.
    #[serde(default)]
    pub ignore_def_own: f64,
    /// Per-set damage grants at every WORN count (ignore-DEF fraction +
    /// damage-multiplier delta) — evaluated for THIS skill's cast (AoE-only
    /// grants are already resolved in or out); the search folds worn counts
    /// exactly at every leaf.
    #[serde(default)]
    pub set_grants: Vec<pool::SetDamageGrant>,
    /// ANOMALOUS dealt-damage axes folded into this run (enemy-kind aware:
    /// boss → PvE+Boss, wave → PvE, PvP → PvP; empty = no kind chosen or no
    /// fold). Damage carries the factor `× (1 + Σ t[axis])` — additive
    /// stacking within the factor (JUDGED: matches SFC's "bonuses of the
    /// same kind stack" note; at 1.25%-grid magnitudes the additive-vs-
    /// multiplicative gap is noise — verify live when a fight allows).
    /// Monotone non-decreasing, and the axes' totals only GROW along a
    /// search path (anomalous lines are non-negative and no set grants
    /// them), so: exact evaluations read the factor from their totals via
    /// [`Self::value_at`]; the direction plane and the damage profiles fold
    /// the factor's CEILING (at optimistic reach) as a constant, exactly
    /// like the dilution/mitigation ceilings.
    #[serde(default)]
    pub dealt_axes: Vec<usize>,
    /// The ceiling one max-HP-scaled HIT may deal against this enemy, in
    /// damage points — `cap × enemyMaxHp` already multiplied out, because the
    /// enemy is a constant of the run. `None` = this skill's damage does not
    /// scale on the target's max HP, or the enemy carries no cap passive.
    ///
    /// Applied to the FINISHED hit (after crit, mitigation, amps) — that is
    /// what the game's `CALCULATED_DMG` is. `min(L·…, cap)` is still monotone
    /// non-decreasing in every axis, so every bound in this crate stays
    /// admissible; it merely FLATTENS once the cap binds, which is exactly
    /// the truth the optimizer was missing (gear stops buying damage there).
    /// See docs/reference/data/max-hp-damage-caps.md.
    #[serde(default)]
    pub max_hp_hit_cap: Option<f64>,
    /// The ceiling on the FINISHED max-HP-scaled damage of one cast, in
    /// damage points — the fractional family (`-(CALCULATED_DMG - cap*HP)`,
    /// every "Almighty …" boss) and the Demon Lords' flat shape, which both
    /// clamp the hit AFTER crit, mitigation and amps, × the cast's hits.
    /// `None` = no such cap binds this skill against this enemy.
    /// Marius' A2 scored ~2M against a Proving Grounds boss whose
    /// 5% passive holds every hit at 250k in the fight.
    #[serde(default)]
    pub max_hp_final_cap: Option<f64>,
    /// Her grants whose damage channels only apply on one side of a stat
    /// threshold the target sets (Bring It Down while her MAX HP is below
    /// the enemy's) — see [`GearGate`]. The exact score turns each on from
    /// the build's own total ([`Self::mods_at`]); every bound takes its best
    /// case ([`Self::gate_ceiling`]), and a gate whose best side is the LOW
    /// one makes its axis harming for dominance ([`relevance`]).
    #[serde(default)]
    pub gates: Vec<GearGate>,
    /// Flat rider damage of her grants that scales with her own stats
    /// (Phantom Touch's `3.5×ATK`, at its row's weight): added to the
    /// finished hit as `R(t) = c0 + Σ coeff[s]·t[s]` — un-mitigated, never
    /// crits, outside every amp and cap. `coeff ≥ 0`, so the share stays
    /// monotone and the per-axis bounds stay admissible; the direction
    /// planes take R exactly (it IS affine), the damage profiles stand
    /// down (their accounting is of `L`'s gains alone). None = no rider
    /// moves with gear; a constant rider cannot reorder builds and stays
    /// out, as ever.
    #[serde(default)]
    pub rider: Option<RiderForm>,
}

/// One grant channel that applies only while a sheet total stands on one
/// side of a threshold — a step in one axis (`combat::damage::StatGate`, at
/// its row's weight). On a [`DamageObjective`] it carries ignore-DEF and a
/// damage-multiplier delta; on [`Settings::taken_gates`] a damage-taken cut.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GearGate {
    pub axis: usize,
    /// The axis TOTAL where the gate flips (±∞ once the run has settled it
    /// for good — [`settle_gates`]).
    pub threshold: f64,
    /// On above the threshold, else below.
    pub above: bool,
    /// The threshold itself is off.
    pub strict: bool,
    /// Ignore-DEF added while on.
    #[serde(default)]
    pub ig: f64,
    /// Damage-multiplier delta while on (`× (1 + dmul)`).
    #[serde(default)]
    pub dmul: f64,
    /// Damage-taken cut while on (`× (1 − taken)` on what she takes).
    #[serde(default)]
    pub taken: f64,
}

impl GearGate {
    /// Whether the gate is on for this sheet.
    pub fn on(&self, totals: &[f64; STATS]) -> bool {
        self.on_at(totals[self.axis])
    }

    /// Whether the gate is on at this axis total.
    fn on_at(&self, t: f64) -> bool {
        combat::damage::gate_on(t, self.threshold, self.above, self.strict)
    }

    /// A grant's stat gate at its row's weight, carrying the given channels
    /// (a damage gate carries ig/dmul, an eHP gate the taken cut).
    pub fn of(g: &combat::damage::StatGate, ig: f64, dmul: f64, taken: f64) -> Self {
        Self {
            axis: g.axis,
            threshold: g.threshold,
            above: g.above,
            strict: g.strict,
            ig,
            dmul,
            taken,
        }
    }

    /// Whether two gates flip at the same step (axis, threshold, side and
    /// strictness) — one gate's channels can then be summed into the other.
    pub fn same_step(&self, o: &Self) -> bool {
        self.axis == o.axis
            && self.threshold == o.threshold
            && self.above == o.above
            && self.strict == o.strict
    }

    /// Settled for good by [`settle_gates`] (threshold ±∞): on at every
    /// sheet the run can build, so its value IS its ceiling and its axis
    /// means nothing.
    fn settled(&self) -> bool {
        !self.threshold.is_finite()
    }

    /// The damage-amp factor while on.
    fn amp_on(&self) -> f64 {
        (1.0 + self.dmul).max(0.0)
    }

    /// The damage-taken factor while on.
    fn taken_on(&self) -> f64 {
        (1.0 - self.taken).max(0.0)
    }

    /// The bounds' view of the gate — whichever side is better, or the
    /// settled value: ignore-DEF ≥, amp factor ≥ and taken factor ≤ what
    /// the gate gives at ANY sheet the run can build.
    fn ig_ceiling(&self) -> f64 {
        if self.settled() {
            self.ig
        } else {
            self.ig.max(0.0)
        }
    }
    fn amp_ceiling(&self) -> f64 {
        if self.settled() {
            self.amp_on()
        } else {
            self.amp_on().max(1.0)
        }
    }
    fn taken_floor(&self) -> f64 {
        if self.settled() {
            self.taken_on()
        } else {
            self.taken_on().min(1.0)
        }
    }

    /// Being ON can beat being off / off can beat on.
    fn on_helps(&self) -> bool {
        self.ig > 0.0 || self.dmul > 0.0 || self.taken > 0.0
    }
    fn off_helps(&self) -> bool {
        self.ig < 0.0 || self.dmul < 0.0 || self.taken < 0.0
    }

    /// Settles the gate at its better side whatever the sheet (the
    /// yardstick's reading, [`stat_potentials`]); false drops it, off being
    /// better. One that both helps and costs stays live.
    fn settle_best(&mut self) -> bool {
        if self.settled() || (self.on_helps() && self.off_helps()) {
            return true;
        }
        self.threshold = if self.above { f64::NEG_INFINITY } else { f64::INFINITY };
        self.strict = false;
        self.on_helps()
    }

    /// What the gate's axis means to dominance: more of it may RAISE the
    /// score (on above, and on helps) or LOWER it (on below, and on helps
    /// — more of the axis switches the bonus off), mirrored for a gate
    /// whose on side costs. A settled gate is a constant: its axis means
    /// nothing.
    fn axis_helps(&self) -> bool {
        !self.settled() && if self.above { self.on_helps() } else { self.off_helps() }
    }
    fn axis_harms(&self) -> bool {
        !self.settled() && if self.above { self.off_helps() } else { self.on_helps() }
    }
}

/// The affine rider form `c0 + Σ coeff[s]·t[s]` ([`DamageObjective::rider`]).
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RiderForm {
    pub c0: f64,
    pub coeff: [f64; STATS],
}

impl RiderForm {
    fn at(&self, totals: &[f64; STATS]) -> f64 {
        self.c0 + (0..STATS).map(|s| self.coeff[s] * totals[s]).sum::<f64>()
    }

    /// Adds `w ×` another affine form (`c0 + Σ coeff[s]·t[s]`, its axes a
    /// prefix of the sheet's) — riders sum by casts and by row weight.
    pub fn add_scaled(acc: &mut Option<Self>, w: f64, c0: f64, coeff: &[f64]) {
        let out = acc.get_or_insert(Self { c0: 0.0, coeff: [0.0; STATS] });
        out.c0 += w * c0;
        for (s, c) in coeff.iter().enumerate() {
            out.coeff[s] += w * c;
        }
    }
}

/// Which hit the Damage pseudo-stat scores. `Crit` (default) presumes the
/// crit and never reads C.RATE; `Avg` weighs the crit in at the (capped)
/// effective chance; `Never` scores the uncritted hit — neither crit stat is
/// read (a champion that cannot crit).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CritMode {
    #[default]
    Crit,
    Avg,
    Never,
}

impl DamageObjective {
    /// The sets whose grant moves her damage: an ignore-DEF share or a
    /// damage amp at some worn count.
    fn damage_grant_sets(&self) -> Vec<i64> {
        self.set_grants
            .iter()
            .filter(|g| g.ig.iter().any(|&v| v != 0.0) || g.dmg_mul.iter().any(|&v| v != 0.0))
            .map(|g| g.set)
            .collect()
    }

    /// crit(t) — the crit multiplier this objective applies. The Scenario
    /// crit deltas shift the totals INSIDE it (flat game semantics); the
    /// C.DMG sum clamps at 0 as a whole, so the multiplier stays monotone
    /// non-decreasing in both crit axes — the property every bound needs.
    fn crit(&self, totals: &[f64; STATS]) -> f64 {
        let cd = (totals[CD] + self.crit_damage_delta).max(0.0);
        match self.crit_mode {
            CritMode::Crit => 1.0 + cd,
            CritMode::Avg => {
                1.0 + (totals[CR] + self.crit_chance_delta).clamp(0.0, self.crit_cap) * cd
            }
            CritMode::Never => 1.0,
        }
    }

    /// κ — the admissible slope of the crit multiplier along the C.DMG axis
    /// (1 when the crit is presumed, the chance cap when averaged — the
    /// clamp can never exceed it — and 0 when crits never land). Every
    /// bound composes crit as `≤ 1 + κ·(shifted C.DMG)`.
    fn kappa(&self) -> f64 {
        match self.crit_mode {
            CritMode::Crit => 1.0,
            CritMode::Avg => self.crit_cap.max(0.0),
            CritMode::Never => 0.0,
        }
    }

    /// Additive covers of an L that multiplies two stats. With
    /// `L = q·X·Y + c` (X and Y the two stats, each shifted by the other's own
    /// coefficient), any scale k gives `X·Y ≤ ((k·X + Y/k) / 2)²`: the
    /// `M = √q/2·(k·X + Y/k)` adds up piece by piece and `L ≤ M² + c`. Exact
    /// where `k²·X = Y`, 1% loose where the two sides differ by a fifth, so k
    /// sits in the middle of the Y/X the pool can reach. Empty when a third
    /// stat scales the damage too. Returns (M's constant, M's coefficients, c).
    fn product_covers(
        &self,
        x: combat::CrossTerm,
        start: &[f64; STATS],
        reach: impl Fn(usize) -> f64,
    ) -> Vec<(f64, [f64; STATS], Option<f64>)> {
        let third = (0..STATS).any(|s| s != x.a && s != x.b && self.coeff[s] != 0.0);
        if third || x.q <= 0.0 {
            return Vec::new();
        }
        let (shift_a, shift_b) = (self.coeff[x.b] / x.q, self.coeff[x.a] / x.q);
        let c = self.c0 - self.coeff[x.a] * self.coeff[x.b] / x.q;
        let top = |s: usize| reach(s).max(start[s]);
        let lo = (start[x.b] + shift_b).max(1e-9) / (top(x.a) + shift_a).max(1e-9);
        let hi = (top(x.b) + shift_b).max(1e-9) / (start[x.a] + shift_a).max(1e-9);
        let half = x.q.sqrt() / 2.0;
        (0..PRODUCT_COVERS)
            .map(|i| {
                let at = (i as f64 + 0.5) / PRODUCT_COVERS as f64;
                let k = (lo * (hi / lo).powf(at)).sqrt();
                let mut coeff = [0.0; STATS];
                coeff[x.a] = half * k;
                coeff[x.b] = half / k;
                (half * (k * shift_a + shift_b / k), coeff, Some(c))
            })
            .collect()
    }

    /// A crit axis the objective actually reads: C.DMG unless crits never
    /// land, C.RATE only in average-hit mode (the crit-hit reading presumes
    /// the crit — min floors keep it relevant there).
    pub fn reads_axis(&self, s: usize) -> bool {
        match self.crit_mode {
            CritMode::Crit => s == CD,
            CritMode::Avg => s == CD || s == CR,
            CritMode::Never => false,
        }
    }

    /// Fraction of raw damage that gets through the enemy at `ig` ignore-DEF
    /// (the same clamp window the estimate pipeline applies).
    fn through(&self, ig: f64, c: &EhpCurve) -> f64 {
        let def_eff = self.enemy_def * (1.0 - ig).clamp(0.0, 2.0);
        1.0 - c.max_mitigation * (1.0 - (-c.def_exp_factor * def_eff / c.def_exp_divisor).exp())
    }

    /// Expected damage of a sheet at concrete ignore-DEF and set-amp values.
    pub fn value(&self, totals: &[f64; STATS], ig: f64, amp: f64, curve: &EhpCurve) -> f64 {
        self.value_at(totals, self.through(ig, curve), amp)
    }

    /// The anomalous dealt-damage factor of a sheet (1 with no fold).
    fn anom_factor(&self, totals: &[f64; STATS]) -> f64 {
        1.0 + self.dealt_axes.iter().map(|&s| totals[s].max(0.0)).sum::<f64>()
    }

    /// The dealt factor's CEILING at an optimistic per-axis reach — the ONE
    /// constant every linearized bound folds (both direction planes, the
    /// profile-arm node ceiling); a fix here reaches them all.
    fn dealt_ceiling(&self, reach: impl Fn(usize) -> f64) -> f64 {
        1.0 + self.dealt_axes.iter().map(|&s| reach(s).max(0.0)).sum::<f64>()
    }

    /// [`value`] with the mitigation factor precomputed — the hot bound
    /// hoists `through` (an exp) out of its per-candidate loop.
    fn value_at(&self, totals: &[f64; STATS], through: f64, amp: f64) -> f64 {
        let mut l: f64 = self.c0 + (0..STATS).map(|s| self.coeff[s] * totals[s]).sum::<f64>();
        if let Some(x) = &self.cross {
            l += x.q * totals[x.a] * totals[x.b];
        }
        if let Some(s) = self.dilution {
            l *= 1.0 + s.max(0.0) / totals[HP].max(1.0);
        }
        let finished = self.capped(l.max(0.0))
            * self.crit(totals)
            * through
            * amp.max(0.0)
            * self.anom_factor(totals);
        // The fractional / Demon Lord cap binds the FINISHED hit: `min` with a
        // constant keeps every axis monotone, so the bounds stay admissible
        // (they simply over-estimate once it binds).
        let finished = match self.max_hp_final_cap {
            Some(cap) => finished.min(cap.max(0.0)),
            None => finished,
        };
        finished + self.rider.map_or(0.0, |r| r.at(totals).max(0.0))
    }

    /// The FORMULA value after the target's max-HP cap passive — the clamp
    /// binds the INITIAL damage, and crit, mitigation, amps and the anomalous
    /// fold then scale that capped base (measured live; Plarium:
    /// "the restriction applies to the initial amount of damage before all the
    /// contributing factors get calculated"). See
    /// docs/reference/data/max-hp-damage-caps.md.
    ///
    /// `min` with a constant is still monotone non-decreasing in every axis,
    /// so every bound in this crate stays admissible. What changed is WHERE it
    /// flattens: the FORMULA axes stop buying damage once the cap binds, while
    /// crit, mitigation and amp axes keep their full value — the opposite of
    /// what the earlier model told the user.
    fn capped(&self, l: f64) -> f64 {
        match self.max_hp_hit_cap {
            Some(cap) => l.min(cap.max(0.0)),
            None => l,
        }
    }

    /// Whether `s` is one of L's formula axes (linear coefficient, a side
    /// of the product term, or a folded anomalous dealt axis) — the axis
    /// masks, score-bound optimism, cover fills and slider parking must all
    /// see the SAME set.
    pub fn formula_axis(&self, s: usize) -> bool {
        self.coeff[s] > 0.0
            || self.cross.is_some_and(|x| x.a == s || x.b == s)
            || self.dealt_axes.contains(&s)
            || self.rider.is_some_and(|r| r.coeff[s] > 0.0)
    }

    /// The build's (ignore-DEF, damage-amp) from its WORN set counts and
    /// its sheet (the stat gates read its totals).
    pub fn mods_at(&self, worn: &[(i64, u32)], totals: &[f64; STATS]) -> (f64, f64) {
        let mut ig = self.ignore_def_own;
        let mut amp = 1.0;
        for (set, n) in worn {
            if let Some(g) = self.set_grants.iter().find(|g| g.set == *set) {
                let i = (*n as usize).min(9);
                ig += g.ig[i];
                amp *= 1.0 + g.dmg_mul[i];
            }
        }
        let (gi, ga) = self.gate_mods(totals);
        (ig + gi, amp * ga)
    }

    /// What the stat gates add at this sheet: (ignore-DEF, amp factor).
    fn gate_mods(&self, totals: &[f64; STATS]) -> (f64, f64) {
        let mut ig = 0.0;
        let mut amp = 1.0;
        for g in self.gates.iter().filter(|g| g.on(totals)) {
            ig += g.ig;
            amp *= g.amp_on();
        }
        (ig, amp)
    }

    /// The gates' best case, whichever side each is on: (ignore-DEF, amp
    /// factor) ≥ [`Self::gate_mods`] at EVERY sheet — what every bound
    /// folds into its ignore-DEF and amp ceilings.
    fn gate_ceiling(&self) -> (f64, f64) {
        let ig = self.gates.iter().map(GearGate::ig_ceiling).sum();
        let amp = self.gates.iter().map(GearGate::amp_ceiling).product();
        (ig, amp)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Settings {
    /// eHP's pool share (0..1, normalized alongside the stat weights by
    /// `solver_settings`). ONE mode (the old
    /// balanced/survival split merged): 0 = the classic weighted-stats
    /// score; > 0 = the eHP curve joins the pool as a pseudo-stat, scored
    /// as a fraction of [`Settings::ehp_potential`]. eHP and the raw
    /// HP/DEF weights are mutually exclusive — the mapping parks HP/DEF
    /// (and every folded [`Settings::taken_axes`]) whenever eHP is scored.
    #[serde(default)]
    pub ehp_weight: f64,
    /// ANOMALOUS damage-TAKEN axes folded into eHP (enemy-kind aware, the
    /// defensive mirror of [`DamageObjective::dealt_axes`]: boss → PvE+Boss,
    /// wave → PvE, PvP → PvP, plus Dungeon when the scenario says dungeon
    /// content; empty = no kind chosen or no fold).
    ///
    /// SSOT `artifacts._anomalousFoldComment`: a damage-taken modifier is
    /// its own factor in the hit's product, beside DEF mitigation — so eHP
    /// carries `/ (1 − Σ t[axis])`. Unlike the dealt factor's affine
    /// `1 + Σ`, this one is CONVEX WITH A POLE at Σ = 1; every consumer
    /// clamps through [`TAKEN_FLOOR`], and nothing else in the crate may
    /// divide by the raw denominator.
    ///
    /// The axes are non-negative and only GROW along a search path (the
    /// lines fold to magnitude and no set grants them), so the factor is
    /// monotone non-decreasing — exactly the property the bound needs:
    /// exact evaluations read it from their totals, while the direction
    /// planes, the corner cover and the profile arms fold its CEILING at
    /// optimistic reach ([`Settings::taken_ceiling`]).
    #[serde(default)]
    pub taken_axes: Vec<usize>,
    /// Damage-TAKEN cuts a worn SET gives (Stalwart's 30% and Defiant's 15%
    /// per set against AoE hits), per worn count, in
    /// the fight this run scores. They join eHP on the first folded taken
    /// axis as set stat lines ([`sets_for_run`]), so every bound that already
    /// counts set gains on that axis covers them. Empty = none worn here, or
    /// eHP not read.
    #[serde(default)]
    pub set_taken: Vec<SetTaken>,
    /// Her grants' damage-TAKEN cuts that only apply on one side of a stat
    /// threshold the enemy sets (Hatter's Reserve while her ATK beats the
    /// enemy's, Sigil of the Akar while the enemy's MAX HP is at least
    /// double hers) — the eHP twin of [`DamageObjective::gates`]: exact at
    /// a sheet, their best case in every ceiling.
    #[serde(default)]
    pub taken_gates: Vec<GearGate>,
    pub rules: [StatRule; STATS],
    /// Per-stat score divisors: each weighted stat's achievable (capped)
    /// maximum from this pool — the yardstick ignores min floors and max
    /// ceilings (see [`stat_potentials`]) — found by ghost runs. The
    /// balanced score is then a fraction-of-potential per axis — a SPD point
    /// and an HP point compare fairly, and the total score lands in 0..1. 1.0 on unweighted axes (and
    /// everywhere until the ghosts ran).
    #[serde(default = "unit_potentials")]
    pub potentials: [f64; STATS],
    /// Survival's eHP divisor: the maximum achievable eHP from this pool
    /// (an extra [`stat_potentials`] ghost), so the eHP pool share reads as
    /// a fraction of potential, comparable with the weighted stats sharing
    /// the pool. 1.0 until the ghosts ran — and permanently in balanced
    /// mode and in PURE survival (no weighted stat), where the raw-eHP
    /// score needs no divisor.
    #[serde(default = "one")]
    pub ehp_potential: f64,
    /// (setKindId, minimum piece count) — all must hold.
    #[serde(default)]
    pub required_sets: Vec<(i64, u32)>,
    /// Per-slot include flags, index 0 = slot 1 (searched slots only — kept
    /// slots arrive as `fixed` pieces, empty slots as neither).
    pub slot_enabled: [bool; 9],
    /// Ordered lexicographic tie breakers for equal-score builds — both
    /// modes (survival breaks exact eHP ties; an Ehp key there is redundant
    /// and `solver_settings` drops it). Empty = ties rank arbitrarily (and
    /// bounds may cut them).
    #[serde(default)]
    pub tie_breakers: Vec<TieBreak>,
    /// Tie TOLERANCE, a fraction of the best score (0 = exact ties only):
    /// builds scoring in [best (1 - tol), best] form the TIE ZONE and rank
    /// by `tie_breakers` (raw score only breaks key ties); outside the zone
    /// raw score ranks as ever. The zone is anchored at the best score SEEN,
    /// which RISES during the search — so an eviction made under a low zone
    /// can be invalidated by a later anchor (the evictors drop below the
    /// zone where raw score should rank them). The incumbent's shadow slot
    /// re-ranks the best evictee back in at read-out, so the raw-best build
    /// SEEN is never lost; for the rest an exact answer would need the raw
    /// order of every build the zone ever held (unbounded memory), so a
    /// key-strong list under a late-rising best is best-effort below its
    /// top entries. The incumbent publishes
    /// the zone edge as its pruning floor, which keeps every bound
    /// admissible with no per-site change. Ignored while `tie_breakers` is
    /// empty: without keys a wider "tie" ranks nothing.
    #[serde(default)]
    pub tie_tolerance: f64,
    pub top_n: usize,
    /// The DEF mitigation curve — read by the DAMAGE objective for the
    /// enemy's mitigation as is, and by eHP through [`Settings::ehp_curve`],
    /// which folds the attacker-relative scale below.
    pub ehp: EhpCurve,
    /// Scale on the champion's DEF as eHP reads it: `(1 − attacker's Ignore
    /// DEF) × (1 ± own DEF buff/debuff)` — the Scenario's "rate eHP
    /// against this attacker". Both are fractions of the sheet, so they
    /// ride the curve's rate (`def_exp_factor × scale`), which keeps every
    /// eHP bound (the direction planes, the profile arms) exact under them.
    /// 1 = a naked, un-debuffed sheet against an attacker without Ignore
    /// DEF.
    #[serde(default = "one")]
    pub ehp_def_scale: f64,
    /// Constant damage-TAKEN multiplier on the champion — Weaken (> 1) or
    /// Strengthen (< 1) picked on the OWN side of the Scenario. eHP divides
    /// by it beside the anomalous taken axes; a constant, so it never
    /// reorders builds on its own, but it keeps eHP's magnitude honest where
    /// it shares a pool with Damage.
    #[serde(default = "one")]
    pub ehp_taken_mult: f64,
    /// The expected-damage pseudo-stat (None = no damage in this run; Some
    /// with weight 0 = compiled for `TieBreak::Damage` only).
    #[serde(default)]
    pub damage: Option<DamageObjective>,
}

/// The smallest damage-taken denominator `1 − Σ taken` any consumer divides
/// by. The taken factor has a pole at Σ = 1 that the affine dealt factor has
/// no analogue for: real accessories sit on the 1.25%-grid and cannot come
/// close, but a ceiling taken at optimistic reach sums every slot's best
/// line and CAN, and an unclamped division there would hand the bound an
/// infinite score — pruning everything. Clamping keeps the ceiling finite
/// and, being an upper bound on the true factor, keeps it admissible.
const TAKEN_FLOOR: f64 = 0.05;

impl Settings {
    /// Whether eHP's score reads axis `s` — HP and DEF through the curve,
    /// plus every folded damage-taken axis. The eHP twin of
    /// [`DamageObjective::formula_axis`]: the axis masks, score-bound
    /// optimism, cover fills and slider parking must all see the SAME set,
    /// so they all ask here.
    pub fn ehp_axis(&self, s: usize) -> bool {
        s == HP
            || s == DEF
            || self.taken_axes.contains(&s)
            || ((s == SET_CUT || s == SET_SHIELD) && !self.set_taken.is_empty())
    }

    /// The damage-taken factor of a sheet (1 with no fold) — the multiplier
    /// eHP divides by: the anomalous axes' `1 − Σ` times the Scenario's own
    /// Weaken/Strengthen constant, clamped off its pole. The taken gates
    /// read `gates` (the sheet itself, or the build's game-exact one).
    fn taken_factor(&self, totals: &[f64; STATS], gates: &[f64; STATS]) -> f64 {
        self.taken_at(|s| totals[s], Some(gates))
    }

    /// The factor at any per-axis reading — the exact sheet or an optimistic
    /// reach: the anomalous axes' and the sets' cuts sum into `1 − Σ` (the
    /// game's one modifier), times the Scenario's constant, clamped off its
    /// pole, then divided by the set shield's `1 + share`.
    /// `sheet` = the exact sheet the taken gates read; None = a ceiling,
    /// where each gate takes its best case.
    fn taken_at(&self, read: impl Fn(usize) -> f64, sheet: Option<&[f64; STATS]>) -> f64 {
        // The set axes are read only where the run folds set cuts — the same
        // condition `ehp_axis` arms them under, so the score and its bounds
        // always agree on what eHP reads.
        let sets = !self.set_taken.is_empty();
        let set = |s: usize| if sets { read(s).max(0.0) } else { 0.0 };
        let sum: f64 =
            self.taken_axes.iter().map(|&s| read(s).max(0.0)).sum::<f64>() + set(SET_CUT);
        let gates: f64 = self
            .taken_gates
            .iter()
            .map(|g| match sheet {
                Some(t) if g.on(t) => g.taken_on(),
                Some(_) => 1.0,
                None => g.taken_floor(),
            })
            .product();
        ((1.0 - sum) * self.ehp_taken_mult * gates).max(TAKEN_FLOOR) / (1.0 + set(SET_SHIELD))
    }

    /// The DEF curve as eHP reads it: the run's curve with the
    /// attacker-relative DEF scale folded into its rate. The Damage
    /// objective's mitigation keeps reading `self.ehp` raw — that curve is
    /// the ENEMY's, and this scale is ours.
    fn ehp_curve(&self) -> EhpCurve {
        EhpCurve {
            def_exp_factor: self.ehp.def_exp_factor * self.ehp_def_scale.max(0.0),
            ..self.ehp
        }
    }

    /// The taken factor's CEILING at an optimistic per-axis reach — i.e. the
    /// SMALLEST denominator, since eHP divides by it. The one constant every
    /// linearized eHP bound folds (both direction planes, the corner cover,
    /// the profile arms); a fix here reaches them all. Mirrors
    /// [`DamageObjective::dealt_ceiling`].
    fn taken_ceiling(&self, reach: impl Fn(usize) -> f64) -> f64 {
        self.taken_at(reach, None)
    }
}

/// A frozen benchmark fixture — one run's complete [`optimize`] inputs plus
/// the expected findings, reproducible after the account's gear moves on.
/// Captured by `store_run` (`dump=<file>`), replayed and asserted by
/// `bench_case`. Piece data lives once per capture epoch in a shared
/// [`GearFile`] (several may coexist); the case references pieces by id, so
/// a fixture stays small. `settings.potentials` are stored as captured (unit
/// before ghosts); the bench re-runs the ghost potentials so a case times
/// the same ghosts-then-search pipeline the app's Optimize button runs.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Case {
    /// Free-form provenance (account, champion, capture context) — never read
    /// by the solver.
    #[serde(default)]
    pub meta: serde_json::Value,
    /// Path of the shared [`GearFile`], relative to this case file's folder.
    pub gear: String,
    /// Candidate-pool piece refs, resolved against the gear file: `"<id>"`
    /// for the real piece, `"<id>@<ascend_variant>"` for a theorycraft
    /// variant (the same id carries both).
    pub pool: Vec<String>,
    /// Kept-slot piece refs (in every build, never branched over).
    pub fixed: Vec<String>,
    pub sets: Vec<SetDef>,
    pub ctx: ChampionCtx,
    pub settings: Settings,
    /// Today's verified findings — score, pieces and the shown stat sheet per
    /// rank. Written by `bench_case record=on`; any later drift is a solver
    /// regression, not a speedup.
    #[serde(default)]
    pub expected: Vec<ExpectedBuild>,
    /// The ghost-run stat potentials the findings were recorded under —
    /// asserted separately, so a potentials regression is named as such
    /// instead of surfacing as mysterious score drift (scores divide by
    /// these). None until first recorded.
    #[serde(default)]
    pub expected_potentials: Option<[f64; STATS]>,
    /// The eHP-ghost potential (survival with weighted stats) — asserted
    /// like `expected_potentials`. None elsewhere.
    #[serde(default)]
    pub expected_ehp_potential: Option<f64>,
    /// The damage-ghost potential (damage sharing the pool) — asserted like
    /// `expected_potentials`. None elsewhere.
    #[serde(default)]
    pub expected_damage_potential: Option<f64>,
}

/// One asserted build of a [`Case`]: the score, the picked piece ids (sorted
/// by slot, as reported) and the full shown stat sheet.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExpectedBuild {
    pub score: f64,
    pub piece_ids: Vec<i64>,
    pub totals: [f64; STATS],
}

/// A capture epoch's decoded artifact pool, shared by every [`Case`] that
/// references it — piece stats live ONCE here, not per fixture. `store_run`
/// merges each dump into the named gear file and refuses a content mismatch
/// (upgraded gear belongs in a NEW gear file; parallel files are fine).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GearFile {
    #[serde(default)]
    pub meta: serde_json::Value,
    pub pieces: Vec<Piece>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Build {
    pub score: f64,
    /// Chosen piece id per enabled slot (slot order 1..9, disabled slots absent).
    pub piece_ids: Vec<i64>,
    /// Chosen ascension theorycraft variant per piece, aligned with
    /// `piece_ids` — Some("statId:flat|pct") when the search picked a
    /// theorycrafted ascension for that piece, None for the real one. Absent
    /// alignment (all None) means no ascension theorycraft was in play.
    pub ascends: Vec<Option<String>>,
    /// Chosen upgrade shape per piece, aligned with `piece_ids` —
    /// Some((level, ascend level)) when a pool transform scored the piece
    /// upgraded, None where its real state was kept.
    pub shapes: Vec<Option<PieceShape>>,
    pub totals: [f64; STATS],
    /// The artifacts-only contribution (our model's CalcArtifactsBonus).
    pub gear: [f64; STATS],
    /// (setKindId, completions) for completed sets.
    pub sets: Vec<(i64, u32)>,
    /// Expected damage of this sheet (runs with a damage objective only) —
    /// set-granted ignore-DEF folded exactly.
    pub damage: Option<f64>,
    /// Tie-break key values, best-high, in the run's breaker order — the
    /// solver's own in-zone ranking data, carried out so the frontend can
    /// re-rank a MERGED stack (set setups × grant variants) under the
    /// merged best instead of falling back to raw score. Empty without
    /// breakers.
    pub keys: Vec<f64>,
}

/// Per-slot dominance accounting: how many candidates entered vs. survived.
#[derive(Debug, Clone, Serialize)]
pub struct SlotReduction {
    pub slot: u8,
    pub candidates: usize,
    pub kept: usize,
}

/// Per-depth cut accounting — profiling counters (cheap u64 adds, always
/// on, same spirit as `checked`/`evaluated`). Depth d = the node about to
/// fill slot d (slots ordered widest-first); a 9-slot run's leaves land at
/// depth 9. Which bound kills WHERE (and what each scan costs) is the map
/// that tells a pruning change where to aim.
#[derive(Debug, Clone, Serialize)]
pub struct SearchStats {
    /// dfs entries per depth.
    pub nodes: [u64; 10],
    /// Node kills: required-set feasibility shortfall / max-cap overshoot.
    pub kill_feasibility: [u64; 10],
    pub kill_maxcap: [u64; 10],
    /// Node kills by a curve-profile frontier, per profile per depth.
    pub kill_profile: Vec<[u64; 10]>,
    /// Frontier runs / points scanned per profile per depth — the profile
    /// check's cost proxy (each point is a handful of float ops).
    pub profile_runs: Vec<[u64; 10]>,
    pub profile_points: Vec<[u64; 10]>,
    /// Direction-bound evaluations (innermost cost proxy) per depth.
    pub dir_evals: [u64; 10],
    /// Slot-breaks by a dead direction / by the nonlinear score bound, and
    /// how many not-yet-tried candidates each break skipped.
    pub dir_break: [u64; 10],
    pub dir_break_skipped: [u64; 10],
    pub score_break: [u64; 10],
    pub score_break_skipped: [u64; 10],
    /// Slot-breaks by the slot-restricted joint completion bound (the
    /// depth+1 profile frontier at the candidate-suffix optimistic child).
    pub sfx_break: [u64; 10],
    pub sfx_break_skipped: [u64; 10],
    /// Leaves rejected by the exact min/max floor check.
    pub leaf_infeasible: u64,
    /// Incumbent score right after the warm start (f64::MIN if none) and
    /// the warm start's wall-clock cost — how much of "finding" the dives
    /// actually deliver before the DFS starts.
    pub warm_best: f64,
    pub warm_secs: f64,
    /// The PRUNING floor after the warm start: the incumbent's published
    /// admission bound — its worst kept raw score, lowered to the tie
    /// zone's edge under a tolerance; f64::MIN until the list is full.
    /// Bounds cut against this, not against `warm_best`.
    pub warm_floor: f64,
    /// Slots walked by layers ([`layers::walk`]); 0 for the plain walk.
    pub layers: usize,
    /// Rounds of the full sweep ([`layers::rounds`]); 0 for the plain walk.
    pub rounds: usize,
}

impl SearchStats {
    fn new(profiles: usize) -> Self {
        SearchStats {
            nodes: [0; 10],
            kill_feasibility: [0; 10],
            kill_maxcap: [0; 10],
            kill_profile: vec![[0; 10]; profiles],
            profile_runs: vec![[0; 10]; profiles],
            profile_points: vec![[0; 10]; profiles],
            dir_evals: [0; 10],
            dir_break: [0; 10],
            dir_break_skipped: [0; 10],
            score_break: [0; 10],
            score_break_skipped: [0; 10],
            sfx_break: [0; 10],
            sfx_break_skipped: [0; 10],
            leaf_infeasible: 0,
            warm_best: f64::MIN,
            warm_secs: 0.0,
            warm_floor: f64::MIN,
            layers: 0,
            rounds: 0,
        }
    }

    /// Folds a parallel worker's counters into this one, so a run reports
    /// ONE cut accounting whatever it ran on. The per-profile vectors are
    /// added position-wise (every worker forks the same profile list, so
    /// the lengths match; a short one is tolerated rather than panicking —
    /// these are diagnostics, they must never take a finished run down).
    /// The warm-start fields are NOT summed: they describe the single
    /// sequential warm start that ran before the split.
    fn merge(&mut self, other: &SearchStats) {
        for d in 0..10 {
            self.nodes[d] += other.nodes[d];
            self.kill_feasibility[d] += other.kill_feasibility[d];
            self.kill_maxcap[d] += other.kill_maxcap[d];
            self.dir_evals[d] += other.dir_evals[d];
            self.dir_break[d] += other.dir_break[d];
            self.dir_break_skipped[d] += other.dir_break_skipped[d];
            self.score_break[d] += other.score_break[d];
            self.score_break_skipped[d] += other.score_break_skipped[d];
            self.sfx_break[d] += other.sfx_break[d];
            self.sfx_break_skipped[d] += other.sfx_break_skipped[d];
        }
        let fold = |dst: &mut [[u64; 10]], src: &[[u64; 10]]| {
            for (a, b) in dst.iter_mut().zip(src.iter()) {
                for d in 0..10 {
                    a[d] += b[d];
                }
            }
        };
        fold(&mut self.kill_profile, &other.kill_profile);
        fold(&mut self.profile_runs, &other.profile_runs);
        fold(&mut self.profile_points, &other.profile_points);
        self.leaf_infeasible += other.leaf_infeasible;
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct Outcome {
    pub builds: Vec<Build>,
    /// Leaves (complete builds) evaluated.
    pub evaluated: u64,
    /// Candidate bound checks — the search's true work rate (a leaf is rare
    /// by design; this is what "per second" honestly measures).
    pub checked: u64,
    /// False when the search was cancelled (builds = best so far).
    pub complete: bool,
    /// Share of the whole space the EXHAUSTIVE pass settled (explored or
    /// provably cut) when the run ended — 1.0 whenever `complete`. On a run
    /// that stopped early this is the honest measure of how much the answer
    /// is worth: a cancelled damage run routinely lands under a percent, and
    /// without the number "best so far" reads like "very nearly the best".
    /// 0.0 when the run never reached that pass, which
    /// is itself the truth: nothing was proved at all.
    pub covered: f64,
    /// Dominance-reduction stats per active slot.
    pub reduction: Vec<SlotReduction>,
    /// Cut accounting for this run (see [`SearchStats`]).
    pub stats: SearchStats,
    /// The tie tolerance the run actually RANKED with (fraction of best,
    /// 0.0 = plain raw-score ranking, incl. when breakers were absent) —
    /// carried on the result so a consumer merging several searches of one
    /// stack can re-rank the union the same way without re-deriving which
    /// settings produced it (after a webview reload nobody else remembers).
    pub tie_tolerance: f64,
}

/// Which walk of a run is currently reporting. One run performs SEVERAL
/// sequential tree walks (seed minis → discrepancy waves → the exhaustive
/// pass), and each walk legitimately restarts `covered` at 0 — without a
/// phase tag the UI's progress bar looked broken.
/// `Prepare` is reserved for the caller's pre-search ghost runs (the search
/// itself never reports it).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SearchPhase {
    /// Ghost potentials / score divisors before the real search.
    Prepare,
    /// Bounded mini-searches over a shortlist seed the incumbent heap
    /// (their `covered` is forced to 0 — see [`optimize_sub`]).
    Seed,
    /// Near-greedy discrepancy waves (see [`LDS_WAVES`]) — each wave
    /// re-walks the tree, so `covered` restarts per wave.
    Waves,
    /// The exhaustive pass — the only walk whose `covered` honestly means
    /// "this share of the whole space is settled".
    Exhaustive,
}

pub struct Progress<'a> {
    pub evaluated: u64,
    /// Candidate bound checks so far (see [`Outcome::checked`]).
    pub checked: u64,
    pub best: f64,
    /// Fraction (0..1) of the search space fully dispatched — explored or
    /// PROVABLY cut. Monotone WITHIN one walk; jumps forward whenever a
    /// bound kills a branch. Honest progress for an exact search (evaluated
    /// ÷ raw combinations would sit at ~0 forever, since pruning's whole job
    /// is to never visit them). Restarts when `phase` advances.
    pub covered: f64,
    /// The walk this report belongs to — lets a UI explain restarts of
    /// `covered` instead of looking broken.
    pub phase: SearchPhase,
    /// Materializes the CURRENT top builds, best-first, on demand. Costs a
    /// little (gear math per kept build) — call it only when actually
    /// showing interim results, not on every callback.
    pub top: &'a dyn Fn() -> Vec<Build>,
}

/// Zero-count keep-alive report for the precompute/warm-start cancel polls
/// (no search counters exist yet at those points; the `top` fn reference is
/// rvalue-promoted, so this is constructible anywhere).
fn keepalive<'a>() -> Progress<'a> {
    Progress {
        evaluated: 0,
        checked: 0,
        best: 0.0,
        covered: 0.0,
        phase: SearchPhase::Seed,
        top: &Vec::new,
    }
}

// ---------------------------------------------------------------------------
// gear math (the one implementation — parity-checked against the game oracle)
// ---------------------------------------------------------------------------

/// The artifacts-only bonus (flat points per stat) of a concrete piece list —
/// our model of the game's `CalcArtifactsBonus`.
pub fn gear_bonus(
    pieces: &[&Piece],
    sets: &[SetDef],
    base: &[f64; STATS],
    set_amplifier: f64,
) -> [f64; STATS] {
    let mut flat = [0.0; STATS];
    let mut pct = [0.0; STATS];
    for p in pieces {
        for l in &p.lines {
            if l.adds_directly() {
                flat[l.stat] += l.value;
            } else {
                pct[l.stat] += l.value;
            }
        }
    }
    for (set, n) in &worn_sets(pieces) {
        if let Some(def) = sets.iter().find(|d| d.set == *set) {
            if !def.tiers.is_empty() {
                // Variable set: the highest tier with pieces ≤ worn applies
                // ONCE (tiers are totals, not increments — verified live).
                if let Some(tier) =
                    def.tiers.iter().filter(|t| t.pieces <= *n).max_by_key(|t| t.pieces)
                {
                    for b in &tier.bonuses {
                        let v = b.value * set_amplifier;
                        if b.adds_directly() {
                            flat[b.stat] += v;
                        } else {
                            pct[b.stat] += v;
                        }
                    }
                }
                continue;
            }
            let comps = (*n / def.pieces.max(1)) as f64;
            if comps > 0.0 {
                for b in &def.bonuses {
                    let v = b.value * comps * set_amplifier;
                    if b.adds_directly() {
                        flat[b.stat] += v;
                    } else {
                        pct[b.stat] += v;
                    }
                }
            }
        }
    }
    let mut out = [0.0; STATS];
    for s in 0..STATS {
        out[s] = flat[s] + pct[s] * base[s];
    }
    out
}

/// Completed sets of a piece list: (setKindId, completions).
pub fn completed_sets(pieces: &[&Piece], sets: &[SetDef]) -> Vec<(i64, u32)> {
    let mut out: Vec<(i64, u32)> = worn_sets(pieces)
        .into_iter()
        .filter_map(|(set, n)| {
            let def = sets.iter().find(|d| d.set == set)?;
            let comps = n / def.pieces.max(1);
            (comps > 0).then_some((set, comps))
        })
        .collect();
    // Most completions first, ties by set id. The accumulation above is in
    // SLOT order, which is arbitrary from a reader's point of view — and the
    // results table shows only as many set icons as its column fits, putting
    // the rest behind a "+N". Leading with the biggest set means the trim
    // hides the least significant ones, and it matches the rule the worn-gear
    // row already sorts by (`setsOfPieces`, TS) so the two rows in that
    // column cannot disagree.
    out.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    out
}

// ---------------------------------------------------------------------------
// scoring
// ---------------------------------------------------------------------------

/// Raw eHP from the DEF curve alone — the survival value BEFORE any
/// anomalous damage-taken layer. Callers that have a whole sheet want
/// [`ehp_at`]; this stays split out because the bound's envelopes
/// linearize exactly this two-variable form and fold the taken factor as a
/// separate scalar.
fn ehp(hp: f64, def: f64, c: &EhpCurve) -> f64 {
    let mitigation = c.max_mitigation * (1.0 - (-c.def_exp_factor * def / c.def_exp_divisor).exp());
    hp / (1.0 - mitigation)
}

/// eHP of a full sheet: the DEF curve with the anomalous damage-taken layer
/// folded in. A taken bonus is its own factor on damage taken beside DEF
/// mitigation (SSOT `artifacts._anomalousFoldComment`), so it divides the
/// same way mitigation does. The taken gates read `gates`: the sheet
/// itself, or the build's game-exact one where the search scores a linear
/// one (see [`Search::gate_sheet`]).
fn ehp_at(totals: &[f64; STATS], gates: &[f64; STATS], st: &Settings) -> f64 {
    ehp(totals[HP], totals[DEF], &st.ehp_curve()) / st.taken_factor(totals, gates)
}

/// [`ehp_at`] for an OPTIMISTIC sheet (a bound's per-axis reach): the taken
/// gates take their best case — a gate that is on only below a threshold
/// must not be read off at a reach above it.
fn ehp_at_opt(totals: &[f64; STATS], st: &Settings) -> f64 {
    ehp(totals[HP], totals[DEF], &st.ehp_curve()) / st.taken_ceiling(|s| totals[s])
}

/// Score of a stat sheet under the settings. Monotone non-decreasing in every
/// stat (weights ≥ 0, cap clamps, eHP rises with HP and DEF) — the bound
/// relies on this.
///
/// ONE pool score: every weighted stat contributes
/// its share × fraction-of-potential, and eHP — a pseudo-stat with its own
/// share — contributes the same way. An eHP-only run (`ehp_weight` 1.0,
/// nothing else weighted, unit `ehp_potential`) degenerates to raw eHP,
/// the classic survival objective.
fn score(totals: &[f64; STATS], st: &Settings, ig: f64, amp: f64) -> f64 {
    score_gated(totals, totals, st, ig, amp)
}

/// [`score`] with the taken gates read off `gates` (the damage gates ride
/// `ig`/`amp`, which the caller decided on the same sheet).
fn score_gated(
    totals: &[f64; STATS],
    gates: &[f64; STATS],
    st: &Settings,
    ig: f64,
    amp: f64,
) -> f64 {
    let m = match &st.damage {
        Some(d) if d.weight > 0.0 => d.through(ig, &st.ehp),
        _ => 1.0,
    };
    score_at_as(totals, st, m, amp, Some(gates))
}

/// [`score`] on an OPTIMISTIC sheet with the damage share's mitigation
/// factor precomputed (the search's candidate loop hoists the exp out of
/// its innermost bound) — the score bound's. The damage
/// gates already ride `through`/`amp` (the caller's ceilings); the eHP
/// gates take their best case here ([`ehp_at_opt`]).
fn score_at_opt(totals: &[f64; STATS], st: &Settings, through: f64, amp: f64) -> f64 {
    score_at_as(totals, st, through, amp, None)
}

/// `gates`: the exact sheet the taken gates read; None = an optimistic
/// sheet, where each takes its best case.
fn score_at_as(
    totals: &[f64; STATS],
    st: &Settings,
    through: f64,
    amp: f64,
    gates: Option<&[f64; STATS]>,
) -> f64 {
    let mut sum = 0.0;
    for s in 0..STATS {
        let r = &st.rules[s];
        if r.weight <= 0.0 {
            continue;
        }
        let mut v = totals[s];
        if let Some(cap) = r.cap {
            v = v.min(cap);
        }
        sum += r.weight * v / st.potentials[s].max(1e-9);
    }
    if st.ehp_weight > 0.0 {
        let e = match gates {
            Some(g) => ehp_at(totals, g, st),
            None => ehp_at_opt(totals, st),
        };
        sum += st.ehp_weight * e / st.ehp_potential.max(1e-9);
    }
    if let Some(d) = &st.damage {
        if d.weight > 0.0 {
            sum += d.weight * d.value_at(totals, through, amp) / d.potential.max(1e-9);
        }
    }
    sum
}

/// Score of a stat sheet under the settings — the exact function the search
/// maximizes. `worn` names the sheet's WORN set counts ((setKindId,
/// pieces)) so a damage share folds its set grants (ignore-DEF + damage
/// multipliers) the way the search does at a leaf. Public so harnesses and
/// "score this sheet" displays never reimplement it.
pub fn score_sheet(totals: &[f64; STATS], st: &Settings, worn: &[(i64, u32)]) -> f64 {
    let (ig, amp) = st.damage.as_ref().map_or((0.0, 1.0), |d| d.mods_at(worn, totals));
    score(totals, st, ig, amp)
}

/// The worn sets' damage-taken cut and shield share (the internal
/// [`SET_CUT`] / [`SET_SHIELD`] axes) for a sheet that does not carry them —
/// the reference row's: her captured sheet holds what the game computed,
/// and these never show there. Each set's value at its worn count, summed
/// the way the axes sum them. (0, 0) when the run folds none.
pub fn worn_set_axes(st: &Settings, worn: &[(i64, u32)]) -> (f64, f64) {
    let mut cut = 0.0;
    let mut shield = 0.0;
    for t in &st.set_taken {
        if let Some((_, n)) = worn.iter().find(|(set, _)| *set == t.set) {
            let i = (*n as usize).min(9);
            cut += t.by_count[i];
            shield += t.shield[i];
        }
    }
    (cut, shield)
}

/// [`score_sheet`] for a sheet WITHOUT the set axes (the reference row's):
/// the worn sets' cut and shield are added first, so it reads on the very
/// scale the ranked builds do.
pub fn score_worn_sheet(totals: &[f64; STATS], st: &Settings, worn: &[(i64, u32)]) -> f64 {
    let (cut, shield) = worn_set_axes(st, worn);
    let mut t = *totals;
    t[SET_CUT] += cut;
    t[SET_SHIELD] += shield;
    score_sheet(&t, st, worn)
}

/// WORN pieces per set of a piece list: (setKindId, count).
pub fn worn_sets(pieces: &[&Piece]) -> Vec<(i64, u32)> {
    let mut counts: Vec<(i64, u32)> = Vec::new();
    for p in pieces {
        if p.set != 0 {
            match counts.iter_mut().find(|(s, _)| *s == p.set) {
                Some((_, n)) => *n += 1,
                None => counts.push((p.set, 1)),
            }
        }
    }
    counts
}

/// Whether a sheet passes every min/max rule — public for the same reason.
pub fn passes_min_max(totals: &[f64; STATS], st: &Settings) -> bool {
    within_min_max(totals, st)
}

/// Slack on every min-floor / max-ceiling comparison, in the rule's own units.
///
/// A sheet's total is a SUM of decoded stat lines, so a champion sitting
/// exactly on a round floor can land an ULP under it: Bellower at 100% C.RATE
/// totals `0.99999999999999988898` against `min = 1.0`. Without slack that
/// build is illegal at the leaf AND unreachable to every bound above it — she
/// lost her own worn gear, the best build in the run, at depth 8.
///
/// Decode-time snapping (`pool::snap_fixed`) cleans each LINE; this covers
/// what the summation then reintroduces. One ULP of a floor is far below any
/// value the game can express, so admitting it can only accept sheets the
/// player already reads as meeting the floor.
///
/// ABSOLUTE, not relative — asked and answered, so it does not
/// get re-opened. Summation error grows with the running total, so the test is
/// whether one constant covers the WORST axis. Against a ~18-line sum it does,
/// everywhere:
///
/// ```text
///   floor        ULP        worst sum error   margin
///   CR      1    2.2e-16    2.0e-15           5e5×
///   SPD   260    5.7e-14    5.1e-13           2e3×
///   DEF  4000    4.5e-13    4.1e-12           240×
///   HP  60000    7.3e-12    6.5e-11            15×
///   HP 200000    2.9e-11    2.6e-10             4×
/// ```
///
/// So the slack is nearly SNUG at the top of the range and merely generous at
/// the bottom — generous costing nothing, since 1e-9 of a crit rate is 1e-7 of
/// a percentage point, which the game cannot express. A per-axis (relative)
/// tolerance would buy no correctness and would cost the property that matters
/// most: the leaf's [`within_min_max`] and the eleven bound/repair sites above
/// it applying ONE identical rule. Let those diverge and a bound cuts what the
/// leaf would have accepted — the exact bug this constant was added to kill.
///
/// (`legality_deficit`'s `m.abs().max(1e-9)` is NOT a precedent for a relative
/// form: that divisor normalizes the deficit MAGNITUDE so shortfalls on
/// different axes rank comparably in the repair heuristic. Its comparison uses
/// this constant like every other.)
const FLOOR_EPS: f64 = 1e-9;

fn within_min_max(totals: &[f64; STATS], st: &Settings) -> bool {
    for s in 0..STATS {
        let r = &st.rules[s];
        if let Some(min) = r.min {
            if totals[s] < min - FLOOR_EPS {
                return false;
            }
        }
        if let Some(max) = r.max {
            if totals[s] > max + FLOOR_EPS {
                return false;
            }
        }
    }
    true
}

/// Drops min floors the champion already meets with NO gear at all
/// (base + other): every gear contribution is ≥ 0 (stat values and set
/// bonus totals are non-negative), so such a floor can never bind — keeping
/// it would spend bound directions and dominance width on nothing.
fn effective_settings(st: &Settings, ctx: &ChampionCtx) -> Settings {
    let mut out = st.clone();
    let gearless = ctx.gearless();
    for s in 0..STATS {
        if let Some(min) = out.rules[s].min {
            if min <= gearless[s] {
                out.rules[s].min = None;
            }
        }
    }
    out
}

/// The settings and set table a run over this pool actually searches under:
/// vacuous floors dropped ([`effective_settings`]), set-taken channels folded
/// ([`sets_for_run`]), and every gate the pool cannot move settled
/// ([`settle_gates`], which needs the kept-slot pieces). ONE definition for
/// the search and every preview of it ([`reduced_pool`], [`reduction_stats`],
/// [`dominance_verdicts`]): a settled gate drops an axis from dominance, so a
/// preview that skipped it would count candidates the run never branches over.
fn run_settings<'a>(
    st: &Settings,
    pool: &[Piece],
    fixed: &[Piece],
    sets: &'a [SetDef],
    ctx: &ChampionCtx,
) -> (Settings, std::borrow::Cow<'a, [SetDef]>) {
    let mut run = effective_settings(st, ctx);
    let sets = sets_for_run(sets, &run, ctx);
    settle_gates(&mut run, pool, fixed, &sets, ctx);
    (run, sets)
}

/// Settles every stat gate this pool cannot move. Each axis's reachable
/// range `[lo, hi]` is the gearless sheet plus the fixed pieces, plus the
/// least and the most each searched slot's pieces and each set can add; a
/// gate on across the whole range becomes a constant (threshold ±∞ — its
/// axis stops harming dominance, and the bounds' best case is its real
/// case), one off across it drops out. Exact: no sheet the search can build
/// reads any gate differently (the range is widened by a rounding margin,
/// so a sum taken in another order can never land across a threshold the
/// range ends on). This is the root's "can the optimistic reach even cross
/// the threshold?" — a Bring It Down against a boss whose MAX HP no build
/// can reach is simply on.
fn settle_gates(
    st: &mut Settings,
    pool: &[Piece],
    fixed: &[Piece],
    sets: &[SetDef],
    ctx: &ChampionCtx,
) {
    if st.taken_gates.is_empty() && st.damage.as_ref().is_none_or(|d| d.gates.is_empty()) {
        return;
    }
    let mut lo = ctx.gearless();
    let mut hi = lo;
    for p in fixed {
        let e = piece_vec(&p.lines, ctx);
        for s in 0..STATS {
            lo[s] += e[s];
            hi[s] += e[s];
        }
    }
    for slot in 1..=9u8 {
        if !st.slot_enabled[(slot - 1) as usize] {
            continue;
        }
        // An empty slot adds nothing; a filled one adds exactly one piece.
        let mut range: Option<([f64; STATS], [f64; STATS])> = None;
        for p in pool.iter().filter(|p| p.slot == slot) {
            let e = piece_vec(&p.lines, ctx);
            let (mn, mx) = range.get_or_insert((e, e));
            for s in 0..STATS {
                mn[s] = mn[s].min(e[s]);
                mx[s] = mx[s].max(e[s]);
            }
        }
        if let Some((mn, mx)) = range {
            for s in 0..STATS {
                lo[s] += mn[s];
                hi[s] += mx[s];
            }
        }
    }
    for d in sets {
        let at: Vec<[f64; STATS]> = (0..=9u32).map(|n| set_bonus_at(d, n, ctx)).collect();
        for s in 0..STATS {
            lo[s] += at.iter().map(|b| b[s]).fold(0.0, f64::min);
            hi[s] += at.iter().map(|b| b[s]).fold(0.0, f64::max);
        }
    }
    // The gates read each build's game-exact sheet (`Search::gate_sheet`),
    // up to Lore of Steel's rounding off the linear one summed here.
    let los = los_divergence(ctx);
    for s in 0..STATS {
        let margin = 1e-9 * lo[s].abs().max(hi[s].abs()).max(1.0) + los[s];
        lo[s] -= margin;
        hi[s] += margin;
    }
    let settle = |gates: &mut Vec<GearGate>| {
        gates.retain_mut(|g| match (g.on_at(lo[g.axis]), g.on_at(hi[g.axis])) {
            (true, true) => {
                g.threshold = if g.above { f64::NEG_INFINITY } else { f64::INFINITY };
                g.strict = false;
                true
            }
            (false, false) => false,
            _ => true,
        });
    };
    settle(&mut st.taken_gates);
    if let Some(d) = st.damage.as_mut() {
        settle(&mut d.gates);
    }
}

/// The ordered tie-breaker key vector of a sheet (empty when no breakers).
fn tie_keys(
    totals: &[f64; STATS],
    gates: &[f64; STATS],
    st: &Settings,
    ig: f64,
    amp: f64,
) -> Vec<f64> {
    st.tie_breakers
        .iter()
        .map(|t| match t {
            // The same value the score reads — a tie key that ignored the
            // taken layer would rank ties by a different eHP than the one
            // that produced them.
            TieBreak::Ehp => ehp_at(totals, gates, st),
            TieBreak::Damage => {
                st.damage.as_ref().map_or(0.0, |d| d.value(totals, ig, amp, &st.ehp))
            }
            TieBreak::Stat(s) => totals[(*s).min(STATS - 1)],
        })
        .collect()
}

// ---------------------------------------------------------------------------
// search preparation: effective vectors, set tables, dominance, ordering
// ---------------------------------------------------------------------------

/// A piece's stat lines collapsed to flat points for THIS champion.
fn effective(lines: &[StatLine], base: &[f64; STATS]) -> [f64; STATS] {
    let mut e = [0.0; STATS];
    for l in lines {
        e[l.stat] += if l.adds_directly() { l.value } else { l.value * base[l.stat] };
    }
    e
}

/// A piece's contribution to THIS champion's sheet: its lines collapsed to
/// points ([`effective`]) with her couplings applied.
fn piece_vec(lines: &[StatLine], ctx: &ChampionCtx) -> [f64; STATS] {
    ctx.coupled(effective(lines, &ctx.base))
}

/// A set's TOTAL effective bonus at a worn count (couplings applied).
fn set_bonus_at(def: &SetDef, n: u32, ctx: &ChampionCtx) -> [f64; STATS] {
    let mut out = [0.0; STATS];
    let apply = |out: &mut [f64; STATS], lines: &[StatLine], mult: f64| {
        for b in lines {
            let v = b.value * mult;
            out[b.stat] += if b.adds_directly() { v } else { v * ctx.base[b.stat] };
        }
    };
    if !def.tiers.is_empty() {
        if let Some(t) = def.tiers.iter().filter(|t| t.pieces <= n).max_by_key(|t| t.pieces) {
            apply(&mut out, &t.bonuses, ctx.set_amplifier);
        }
        return ctx.coupled(out);
    }
    let comps = (n / def.pieces.max(1)) as f64;
    if comps > 0.0 {
        apply(&mut out, &def.bonuses, comps * ctx.set_amplifier);
    }
    ctx.coupled(out)
}

/// Per-set incremental deltas plus the depth-aware upper bound on additional
/// set gains from k remaining picks.
struct SetTables {
    /// set id → delta of the TOTAL bonus when the worn count reaches n (1..=9).
    deltas: HashMap<i64, [[f64; STATS]; 10]>,
    /// set id → per-axis worst-case single-piece jump (max delta over
    /// counts) — a piece can never unlock more of its own set than this.
    /// Phantom lives in the SUFFIX (shrinks with depth): the deep arm.
    unit_by_set: HashMap<i64, [f64; STATS]>,
    /// set id → per-axis AMORTIZED attribution: max over counts n of
    /// total(n)/n. A set's total bonus never exceeds the sum of its worn
    /// pieces' amortized shares (total(c) ≤ c·max_n(total(n)/n)), so this
    /// is an admissible per-piece attribution — ~pieces-per-completion
    /// tighter per piece than the unit jump, but the bank rides the PATH
    /// (grows with depth): the shallow arm. Bounds take the min of both.
    amort_by_set: HashMap<i64, [f64; STATS]>,
    /// ub_by_remaining[k][s]: additional set gains reachable with k more picks.
    ub_by_remaining: [[f64; STATS]; 10],
    /// Every piece/set contribution is ≥ 0 (enables the max-exceeded cut).
    nonneg: bool,
}

fn set_tables(sets: &[SetDef], ctx: &ChampionCtx, active_slots: u32) -> SetTables {
    let mut deltas = HashMap::new();
    let mut unit_by_set = HashMap::new();
    let mut amort_by_set = HashMap::new();
    let mut unit = [0.0f64; STATS];
    let mut full = [0.0f64; STATS];
    let mut nonneg = true;
    for d in sets {
        let mut at = [[0.0; STATS]; 10];
        for n in 0..=9u32 {
            at[n as usize] = set_bonus_at(d, n, ctx);
        }
        let mut dl = [[0.0; STATS]; 10];
        let mut amort = [0.0f64; STATS];
        let mut set_unit = [0.0f64; STATS];
        for n in 1..=9usize {
            for s in 0..STATS {
                let v = at[n][s] - at[n - 1][s];
                dl[n][s] = v;
                if v < -1e-9 {
                    nonneg = false;
                }
                amort[s] = amort[s].max(at[n][s] / n as f64);
                set_unit[s] = set_unit[s].max(v.max(0.0));
                unit[s] = unit[s].max(v);
            }
        }
        // Per-axis max this set alone can contribute with ≤ active pieces
        // (max over counts, not the final count — tier axes are not monotone).
        for s in 0..STATS {
            let mut m = 0.0f64;
            for n in 0..=active_slots.min(9) {
                m = m.max(at[n as usize][s]);
            }
            full[s] += m;
        }
        deltas.insert(d.set, dl);
        unit_by_set.insert(d.set, set_unit);
        amort_by_set.insert(d.set, amort);
    }
    let mut ub = [[0.0; STATS]; 10];
    for (k, row) in ub.iter_mut().enumerate() {
        for s in 0..STATS {
            row[s] = full[s].min(k as f64 * unit[s].max(0.0));
        }
    }
    SetTables { deltas, unit_by_set, amort_by_set, ub_by_remaining: ub, nonneg }
}

/// Which axes can help a build (score, a min floor, or a tie breaker) and
/// which can hurt it (a max ceiling) — the dominance masks. Tie-breaker axes
/// must count as helping, or reduction could drop the tie-winning variant.
fn relevance(st: &Settings) -> ([bool; STATS], [bool; STATS]) {
    let mut help = [false; STATS];
    let mut harm = [false; STATS];
    for s in 0..STATS {
        let r = &st.rules[s];
        // A scored eHP share makes every axis it reads matter alongside the
        // explicitly weighted ones — HP and DEF through the curve, plus the
        // folded damage-taken axes.
        help[s] = r.min.is_some() || r.weight > 0.0 || (st.ehp_weight > 0.0 && st.ehp_axis(s));
        harm[s] = r.max.is_some();
    }
    // A damage share (or a Damage tie breaker) makes its formula axes and
    // the crit axes it actually reads matter (`reads_axis`: C.DMG unless
    // crits never land, C.RATE only averaged — min floors keep them
    // relevant where the reading skips them).
    let mut damage_axes = |d: &DamageObjective| {
        for s in 0..STATS {
            if d.formula_axis(s) {
                help[s] = true;
            }
        }
        for s in [CR, CD] {
            if d.reads_axis(s) {
                help[s] = true;
            }
        }
        // A flat-shield dilution makes HP actively HARMFUL — the prefilter
        // must keep low-HP variants (a high-HP piece may never absorb a
        // low-HP one), and HP-granting set ladders stop being benevolent
        // (the existing monotone-ladder check picks that up via this mask).
        if d.dilution.is_some() {
            harm[HP] = true;
        }
        // A stat gate makes its axis matter in the direction(s) it can pay:
        // more of the axis may switch a bonus ON (helping) or OFF (harming
        // — the prefilter must keep the low variants, like dilution's HP).
        for g in &d.gates {
            help[g.axis] |= g.axis_helps();
            harm[g.axis] |= g.axis_harms();
        }
    };
    if let Some(d) = &st.damage {
        if d.weight > 0.0 || st.tie_breakers.contains(&TieBreak::Damage) {
            damage_axes(d);
        }
    }
    // The eHP twin: a taken gate's axis, wherever eHP is read.
    if st.ehp_weight > 0.0 || st.tie_breakers.contains(&TieBreak::Ehp) {
        for g in &st.taken_gates {
            help[g.axis] |= g.axis_helps();
            harm[g.axis] |= g.axis_harms();
        }
    }
    for t in &st.tie_breakers {
        match t {
            // Every axis the eHP key reads, folded taken axes included —
            // the key is `ehp_at`, so dominance must not drop a variant
            // that wins only on one of them.
            TieBreak::Ehp => {
                for (s, h) in help.iter_mut().enumerate() {
                    if st.ehp_axis(s) {
                        *h = true;
                    }
                }
            }
            TieBreak::Damage => {} // folded above (needs the objective)
            TieBreak::Stat(s) => help[(*s).min(STATS - 1)] = true,
        }
    }
    (help, harm)
}

/// Sets the run can SEE: their bonus moves a helping/harming axis, or a
/// requirement counts their pieces. Only these need their own dominance
/// group — every other set is INERT for this run, and swapping one inert
/// piece for a same-slot piece of any other inert set (or no set) changes
/// nothing the run measures. Pooling them into one shared group collapses
/// near-duplicate variants across cosmetic sets
/// (per-set groups kept the 50/50 plateau alive for minutes).
/// Required ids are included even without a def — dropping a required-set
/// piece for a plain dominator would kill feasibility.
fn relevant_sets(
    sets: &[SetDef],
    st: &Settings,
    ctx: &ChampionCtx,
) -> std::collections::HashSet<i64> {
    let (help, harm) = relevance(st);
    // An axis the run sees directly, or through one of her couplings.
    let seen = |s: usize| {
        help[s]
            || harm[s]
            || ctx.coupling.iter().any(|c| c.from == s && c.k != 0.0 && (help[c.to] || harm[c.to]))
    };
    let touches = |lines: &[StatLine]| lines.iter().any(|l| l.value != 0.0 && seen(l.stat));
    // Ignore-DEF grants live outside the 8 axes — a damage run SEES those
    // sets (Savage & co.) through the mitigation term, so dominance must
    // keep their identity even when they carry no stat bonus at all.
    let ig_sets: Vec<i64> = match &st.damage {
        Some(d) if d.weight > 0.0 || st.tie_breakers.contains(&TieBreak::Damage) => {
            d.damage_grant_sets()
        }
        _ => Vec::new(),
    };
    sets.iter()
        .filter(|d| touches(&d.bonuses) || d.tiers.iter().any(|t| touches(&t.bonuses)))
        .map(|d| d.set)
        .chain(st.required_sets.iter().map(|&(set, _)| set))
        .chain(ig_sets)
        .collect()
}

/// Relevant sets that can ONLY help as their worn count rises:
/// every help-axis total is non-decreasing count over count, no
/// harm (max-capped) axis ever moves up, and — when damage is scored — the
/// set's ignore-DEF and damage-amp ladders are non-decreasing. A piece of
/// such a set that stat-dominates an INERT-group piece makes the inert piece
/// redundant one-directionally: swap it in and every measured quantity stays
/// ≥ at EVERY worn count (the inert set's counts are invisible by
/// definition, the benevolent set's extra count never hurts), so the
/// counterpart build scores ≥ and stays feasible. The reverse swap is NOT
/// safe — dropping the set piece could lose its grants — so inert pieces
/// never absorb set pieces.
fn benevolent_sets(
    sets: &[SetDef],
    st: &Settings,
    ctx: &ChampionCtx,
    relevant: &std::collections::HashSet<i64>,
    help: &[bool; STATS],
    harm: &[bool; STATS],
) -> std::collections::HashSet<i64> {
    const EPS: f64 = 1e-9;
    let damage_active = st
        .damage
        .as_ref()
        .is_some_and(|d| d.weight > 0.0 || st.tie_breakers.contains(&TieBreak::Damage));
    relevant
        .iter()
        .copied()
        .filter(|&set| {
            if let Some(def) = sets.iter().find(|d| d.set == set) {
                let mut prev = set_bonus_at(def, 0, ctx);
                for n in 1..=9u32 {
                    let cur = set_bonus_at(def, n, ctx);
                    for s in 0..STATS {
                        if help[s] && cur[s] < prev[s] - EPS {
                            return false;
                        }
                        if harm[s] && cur[s] > prev[s] + EPS {
                            return false;
                        }
                    }
                    prev = cur;
                }
            }
            if damage_active {
                if let Some(g) =
                    st.damage.as_ref().and_then(|d| d.set_grants.iter().find(|g| g.set == set))
                {
                    let ladder_ok = |l: &[f64; 10]| l.windows(2).all(|w| w[1] >= w[0] - EPS);
                    if !ladder_ok(&g.ig) || !ladder_ok(&g.dmg_mul) {
                        return false;
                    }
                }
            }
            true
        })
        .collect()
}

/// a dominates b: at least as good on every helping axis, no worse (higher)
/// on any max-capped axis. Ties dominate, so exact duplicates collapse.
fn dominates(
    a: &[f64; STATS],
    b: &[f64; STATS],
    help: &[bool; STATS],
    harm: &[bool; STATS],
) -> bool {
    const EPS: f64 = 1e-9;
    for s in 0..STATS {
        if help[s] && a[s] < b[s] - EPS {
            return false;
        }
        if harm[s] && a[s] > b[s] + EPS {
            return false;
        }
    }
    true
}

struct Cand {
    pool_idx: usize,
    set: i64,
    /// Dense set index (0 = no set) — assigned in `optimize` once the set
    /// universe is known; the hot loop indexes arrays with it, never hashes.
    set_idx: usize,
    eff: [f64; STATS],
    /// eff + the AMORTIZED share of the piece's OWN set (max over counts of
    /// total(n)/n). A set's total bonus never exceeds the sum of its worn
    /// pieces' amortized shares, so per-slot maxima over pot are an
    /// admissible bound on stats-plus-sets when paired with the AMORTIZED
    /// running (which banks every picked piece's share) — a set-less piece
    /// carries ZERO set optimism, which is what lets a slot's candidate
    /// loop break as soon as the remaining pieces can't contribute enough
    /// either directly or through their set.
    pot: [f64; STATS],
    /// eff + the worst-case single-piece jump of the piece's OWN set — the
    /// classic attribution, admissible against the EXACT running. Amort's
    /// bank rides the path (loose deep), unit's phantom rides the suffix
    /// (loose shallow); every aware bound takes the min of both arms.
    pot_unit: [f64; STATS],
}

/// The INERT dominance group. Not a set id: set 0 is "no set", which is a
/// real, requirable identity (setless pieces count for a `(0, n)` rule like
/// Refresh pieces count for theirs), so the sentinel must be a value no set
/// can take or a required-setless piece would be absorbed as if inert.
const INERT_GROUP: i64 = -1;

/// Enabled slots → dominance-reduced candidate lists. Pareto keep per
/// dominance GROUP: a relevant set is its own group, every inert set shares
/// [`INERT_GROUP`] — see [`relevant_sets`]. A set-less piece is inert too
/// UNLESS the run requires set 0, which makes "no set" relevant like any
/// other set. The third return records every absorption as (beaten pool
/// idx, dominator pool idx) — the piece inspector's raw material; the
/// search ignores it.
fn slot_candidates(
    pool: &[Piece],
    ctx: &ChampionCtx,
    st: &Settings,
    sets: &[SetDef],
) -> (Vec<(u8, Vec<Cand>)>, Vec<SlotReduction>, Vec<(usize, usize)>) {
    let (help, harm) = relevance(st);
    let relevant = relevant_sets(sets, st, ctx);
    let benef = benevolent_sets(sets, st, ctx, &relevant, &help, &harm);
    let group_of = |set: i64| if relevant.contains(&set) { set } else { INERT_GROUP };
    // One-directional cross-group absorption: a benevolent-set piece may
    // drop a stat-dominated INERT piece (see `benevolent_sets`); never the
    // other way around, and never across two relevant sets.
    let absorbs = |g_dom: i64, g_sub: i64| {
        g_dom == g_sub || (g_sub == INERT_GROUP && g_dom != INERT_GROUP && benef.contains(&g_dom))
    };
    let mut slots = Vec::new();
    let mut reduction = Vec::new();
    let mut beaten: Vec<(usize, usize)> = Vec::new();
    for slot in 1..=9u8 {
        if !st.slot_enabled[(slot - 1) as usize] {
            continue;
        }
        let mut kept: Vec<(i64, Cand)> = Vec::new();
        let mut before = 0usize;
        for (i, p) in pool.iter().enumerate() {
            if p.slot != slot {
                continue;
            }
            before += 1;
            let eff = piece_vec(&p.lines, ctx);
            let group = group_of(p.set);
            let c = Cand {
                pool_idx: i,
                set: p.set,
                set_idx: 0, // dense id assigned in optimize()
                eff,
                pot: eff,      // own-set amortized share folded in later
                pot_unit: eff, // own-set unit jump folded in later
            };
            if let Some((_, k)) = kept
                .iter()
                .find(|(g, k)| absorbs(*g, group) && dominates(&k.eff, &c.eff, &help, &harm))
            {
                beaten.push((c.pool_idx, k.pool_idx));
                continue;
            }
            let mut j = 0;
            while j < kept.len() {
                let (g, k) = &kept[j];
                if absorbs(group, *g) && dominates(&c.eff, &k.eff, &help, &harm) {
                    beaten.push((k.pool_idx, c.pool_idx));
                    kept.remove(j);
                } else {
                    j += 1;
                }
            }
            kept.push((group, c));
        }
        let kept: Vec<Cand> = kept.into_iter().map(|(_, c)| c).collect();
        if before == 0 {
            continue; // an empty slot never blocks the others
        }
        reduction.push(SlotReduction { slot, candidates: before, kept: kept.len() });
        slots.push((slot, kept));
    }
    (slots, reduction, beaten)
}

/// One counted stat axis of a beaten-piece verdict — the WHY behind
/// `beaten_by`. Values are EFFECTIVE totals: the
/// piece's lines resolved against the champion's base sheet (percent rolls
/// become points), exactly what the dominance comparator saw. `own` ≤
/// `dominator` on every listed axis (up to float dust); the axes not
/// listed are the ones this run config ignores.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VerdictAxis {
    /// Stat axis index (SSOT statKinds order, 0-based).
    pub stat: usize,
    /// The beaten piece's effective total on this axis.
    pub own: f64,
    /// The named dominator's effective total on this axis.
    pub dominator: f64,
}

/// One pool piece's dominance verdict for the piece inspector: worth
/// searching (`beaten_by` None), or absorbed by a piece at least as good
/// on every axis THIS run measures. Absorption chains resolve to a
/// SURVIVOR, so the UI always points at gear the search actually
/// considers. Pieces of disabled slots are absent (they never reach the
/// solver pool).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DominanceVerdict {
    pub id: i64,
    pub beaten_by: Option<i64>,
    /// For beaten pieces: the axes this run counts, with both sides'
    /// effective totals (vs the RESOLVED survivor — dominance is
    /// transitive over the same axis set, so the comparison stays valid
    /// across absorption chains). None on surviving pieces.
    pub axes: Option<Vec<VerdictAxis>>,
}

/// Per-piece dominance verdicts under the run's settings — the "worth
/// checking" view. Same reduction the search runs;
/// only the bookkeeping differs.
pub fn dominance_verdicts(
    pool: &[Piece],
    fixed: &[Piece],
    sets: &[SetDef],
    ctx: &ChampionCtx,
    st: &Settings,
) -> Vec<DominanceVerdict> {
    let (st, sets) = run_settings(st, pool, fixed, sets, ctx);
    let (slots, _, beaten) = slot_candidates(pool, ctx, &st, &sets);
    let dom: HashMap<usize, usize> = beaten.iter().copied().collect();
    // A dominator may itself have fallen later — follow the chain to the
    // survivor (each hop moves to a strictly later drop, so it terminates;
    // the guard is belt-and-braces).
    let resolve = |mut i: usize| {
        let mut hops = 0;
        while let Some(&d) = dom.get(&i) {
            i = d;
            hops += 1;
            if hops > pool.len() {
                break;
            }
        }
        i
    };
    let mut out = Vec::with_capacity(pool.len());
    for (_, cands) in &slots {
        for c in cands {
            out.push(DominanceVerdict { id: pool[c.pool_idx].id, beaten_by: None, axes: None });
        }
    }
    // The WHY per beaten piece: both sides' effective totals on every axis
    // the run counts — the same `help` mask and `effective` resolution the
    // comparator used, recomputed here (bookkeeping path, not the search).
    let (help, _harm) = relevance(&st);
    for &(b, d) in &beaten {
        let d = resolve(d);
        let own = piece_vec(&pool[b].lines, ctx);
        let dom = piece_vec(&pool[d].lines, ctx);
        let axes = (0..STATS)
            .filter(|&s| help[s])
            .map(|s| VerdictAxis { stat: s, own: own[s], dominator: dom[s] })
            .collect();
        out.push(DominanceVerdict {
            id: pool[b].id,
            beaten_by: Some(pool[d].id),
            axes: Some(axes),
        });
    }
    // Ascension theorycraft expands a physical piece into several same-id
    // variants; the inspector wants ONE verdict per physical piece — worth
    // searching if ANY variant survives. Collapse by id, a surviving verdict
    // (beaten_by = None) winning over a beaten one.
    let mut by_id: std::collections::BTreeMap<i64, DominanceVerdict> =
        std::collections::BTreeMap::new();
    for v in out {
        match by_id.get(&v.id) {
            Some(prev) if prev.beaten_by.is_none() => {} // already survives
            _ => {
                by_id.insert(v.id, v);
            }
        }
    }
    by_id.into_values().collect()
}

/// The pool after dominance reduction — what the search actually explores.
/// Public so callers can show "X of Y candidates survive" before a run.
pub fn reduced_pool(
    pool: &[Piece],
    fixed: &[Piece],
    sets: &[SetDef],
    ctx: &ChampionCtx,
    st: &Settings,
) -> Vec<Piece> {
    let (st, sets) = run_settings(st, pool, fixed, sets, ctx);
    let (slots, _, _) = slot_candidates(pool, ctx, &st, &sets);
    let mut out = Vec::new();
    for (_, cands) in slots {
        for c in cands {
            out.push(pool[c.pool_idx].clone());
        }
    }
    out
}

/// Dominance accounting only (per-slot candidates vs. kept) — the Pool tab's
/// "worth searching" preview, without running the search.
pub fn reduction_stats(
    pool: &[Piece],
    fixed: &[Piece],
    sets: &[SetDef],
    ctx: &ChampionCtx,
    st: &Settings,
) -> Vec<SlotReduction> {
    let (st, sets) = run_settings(st, pool, fixed, sets, ctx);
    slot_candidates(pool, ctx, &st, &sets).1
}

// `reduction_stats` keeps returning only the counts — the piece inspector
// calls [`dominance_verdicts`] for the per-piece view.

/// Sort each slot's candidates best-first by their full potential (own stats
/// plus own-set jump) — the same scalar the per-candidate bound uses, so the
/// in-loop break fires as early as possible. Ordering only steers the
/// search — correctness never depends on it. `start` includes any fixed
/// (kept-slot) contributions, so caps bite where they will in the search.
fn order_candidates(slots: &mut [(u8, Vec<Cand>)], start: &[f64; STATS], st: &Settings) {
    let bt = *start;
    // Ordering only steers — the champion's own ignore-DEF anchors the
    // heuristic, and a grant-set piece adds its own AMORTIZED ignore-DEF /
    // amp share on top (without it, the pieces a damage run values most —
    // Savage & co. against high enemy DEF — sorted by their raw stats and
    // landed at the tail, where every suffix bound stays loose longest).
    let ig = st.damage.as_ref().map_or(0.0, |d| d.ignore_def_own);
    let base_score = score(&bt, st, ig, 1.0);
    let grants: HashMap<i64, (f64, f64)> = match &st.damage {
        Some(d) if d.weight > 0.0 => d
            .set_grants
            .iter()
            .map(|g| {
                let mut share = 0.0f64;
                let mut ampf = 1.0f64;
                for n in 1..=9usize {
                    share = share.max(g.ig[n] / n as f64);
                    ampf = ampf.max((1.0 + g.dmg_mul[n].max(0.0)).powf(1.0 / n as f64));
                }
                (g.set, (share, ampf))
            })
            .collect(),
        _ => HashMap::new(),
    };
    let gain = |c: &Cand| {
        let mut t = bt;
        for s in 0..STATS {
            t[s] += c.pot[s];
        }
        let (gi, ga) = grants.get(&c.set).copied().unwrap_or((0.0, 1.0));
        score(&t, st, ig + gi, ga) - base_score
    };
    for (_, cands) in slots.iter_mut() {
        let mut keyed: Vec<(f64, Cand)> = cands.drain(..).map(|c| (gain(&c), c)).collect();
        keyed.sort_by(|a, b| b.0.total_cmp(&a.0));
        *cands = keyed.into_iter().map(|(_, c)| c).collect();
    }
}

// ---------------------------------------------------------------------------
// search
// ---------------------------------------------------------------------------

#[derive(Clone)]
struct Ranked {
    score: f64,
    /// Tie-breaker key vector (empty when no breakers configured).
    keys: Vec<f64>,
    /// Pool indices of the picked pieces.
    picks: Vec<usize>,
}
/// Best-first comparator (`Less` = `a` ranks above `b`). Builds at or above
/// `zone_edge` are IN THE TIE ZONE and rank by keys, raw score breaking key
/// ties; everything else ranks by raw score, keys breaking exact ties,
/// which is also the whole rule when no tolerance is set (`zone_edge` is
/// +inf then, so the zone is empty). A zone build always outranks a
/// below-zone one through the score branch (its score is >= the edge), so
/// the relation stays a total order for any fixed edge.
fn rank_cmp(a: &Ranked, b: &Ranked, zone_edge: f64) -> Ordering {
    let keys = |x: &Ranked, y: &Ranked| {
        for (xk, yk) in x.keys.iter().zip(y.keys.iter()) {
            let o = yk.total_cmp(xk);
            if o != Ordering::Equal {
                return o;
            }
        }
        Ordering::Equal
    };
    if a.score >= zone_edge && b.score >= zone_edge {
        return keys(a, b).then_with(|| b.score.total_cmp(&a.score));
    }
    b.score.total_cmp(&a.score).then_with(|| keys(a, b))
}

/// The tie tolerance a run RANKS with: [`Settings::tie_tolerance`] clamped
/// defensively to the ONE shipped cap (`solver_settings` already clamps,
/// but raw `Settings` — frozen case files, `store_run` — enter the search
/// directly), and 0.0 while `tie_breakers` is empty: without keys a wider
/// "tie" has nothing to rank by. The one derivation, shared by the search
/// itself and the reporting layer (the interim top event).
pub fn effective_tie_tolerance(st: &Settings) -> f64 {
    if st.tie_breakers.is_empty() {
        0.0
    } else {
        st.tie_tolerance.clamp(0.0, appconfig::TIE_TOLERANCE_MAX_PCT / 100.0)
    }
}

/// The tie zone's lower edge for a given best-seen score: +inf (an empty
/// zone) without a tolerance or before anything scored.
fn zone_edge(best: f64, tol: f64) -> f64 {
    if tol > 0.0 && best > f64::MIN {
        best * (1.0 - tol)
    } else {
        f64::INFINITY
    }
}

/// The top-N list plus the pruning floor it publishes — SHARED by every
/// worker of a parallel root split, so a build found in one root subtree
/// prunes all the others (a per-worker list would prune ~as badly as N
/// independent searches; sharing the floor is the whole reason the split
/// scales).
///
/// The floor is read on nearly every candidate and written only when a
/// build is accepted, so the two live apart: `floor` is a lock-free atomic
/// the hot path reads with no contention, and the mutex is taken only on
/// the rare accept path (and by the interim-results snapshot).
///
/// `floor` is the ADMISSION bound once the list is full, `f64::MIN` until
/// then: the worst kept raw score, lowered to the tie zone's edge when a
/// tolerance is set (an in-zone build below every kept score can still
/// displace on keys). It is published AFTER the list mutation, so a racing
/// reader either sees the old (lower, still admissible) floor or the new
/// one; never a higher floor than the list justifies. A momentarily stale
/// floor costs a few nodes that a tighter one would have cut — it can never
/// cut a live branch, which is what keeps the parallel search exact.
struct Incumbent {
    /// Kept builds plus the raw-best shadow, behind ONE mutex (see [`Kept`]).
    kept: Mutex<Kept>,
    /// The pruning floor as bits (`f64::to_bits`): the worst kept score —
    /// lowered to the tie zone's edge when a tolerance is set — or
    /// `f64::MIN`'s bits while the list is short of `top_n`.
    floor: AtomicU64,
    /// Best score SEEN (only ever rises) — the progress reports' `best` and
    /// the tie zone's anchor. Under a tolerance a key-weak build can lose
    /// its place while still having raised this: the zone anchors at the
    /// true maximum found, kept or not.
    best: AtomicU64,
    /// How many builds are kept (`top_n`), so the floor's "is it full
    /// yet" question needs no lock.
    len: AtomicUsize,
    cap: usize,
    /// [`Settings::tie_tolerance`], already gated on tie mode by the
    /// caller — like the tie KEYS themselves, which reach `offer` only in
    /// tie mode, so the list needs no tie flag of its own.
    tol: f64,
}

/// What [`Incumbent`]'s mutex guards.
struct Kept {
    /// Kept builds, SORTED best-first under [`rank_cmp`] — a Vec, not a
    /// BinaryHeap: the tie-tolerance ranking is anchored at the best score,
    /// which moves, so order is re-derived on the (rare) accept path rather
    /// than baked into a heap invariant. N <= top_n, so a sort here is
    /// noise next to one bound check.
    list: Vec<Ranked>,
    /// The highest-raw-score build ever EVICTED. Under a tolerance the zone
    /// is anchored at the running best, so a key-weak build can be evicted
    /// while the zone is low and deserve its place back once the anchor
    /// rises past its evictors — the read-out merges this shadow back in
    /// under the edge as it stands THEN (see `merge_shadow`). The raw-best
    /// SEEN is thereby never lost: it is in the list, or it was evicted and
    /// no evictee outscores it. Lesser evictees enjoy no such net; that
    /// residual is bounded-memory arithmetic, documented at
    /// [`Settings::tie_tolerance`].
    shadow: Option<Ranked>,
}

impl Incumbent {
    fn new(cap: usize, tol: f64) -> Self {
        Incumbent {
            kept: Mutex::new(Kept { list: Vec::new(), shadow: None }),
            floor: AtomicU64::new(f64::MIN.to_bits()),
            best: AtomicU64::new(f64::MIN.to_bits()),
            len: AtomicUsize::new(0),
            cap,
            tol,
        }
    }

    /// The pruning floor: the admission bound once the list is full (worst
    /// kept raw score, lowered to the zone edge under a tolerance), else
    /// `None` (nothing to prune against yet). One relaxed atomic read.
    fn floor(&self) -> Option<f64> {
        if self.len.load(AtomicOrdering::Relaxed) < self.cap {
            return None;
        }
        Some(f64::from_bits(self.floor.load(AtomicOrdering::Relaxed)))
    }

    /// Best score so far (`f64::MIN` while nothing was accepted).
    fn best(&self) -> f64 {
        f64::from_bits(self.best.load(AtomicOrdering::Relaxed))
    }

    fn is_empty(&self) -> bool {
        self.len.load(AtomicOrdering::Relaxed) == 0
    }

    /// Republishes `floor`/`len` — called with the lock held, right after
    /// every mutation. The floor is the worst kept RAW score, lowered to
    /// the tie zone's edge when a tolerance is set: an in-zone build below
    /// the worst kept score can still displace on keys, so the bounds must
    /// keep the whole zone alive — folding that into the ONE published
    /// number leaves every bound site untouched.
    fn publish(&self, kept: &[Ranked], best: f64) {
        let floor = if kept.len() >= self.cap {
            let min_raw = kept.iter().map(|r| r.score).fold(f64::INFINITY, f64::min);
            // An empty zone's edge is +inf, which min() ignores by itself.
            min_raw.min(zone_edge(best, self.tol))
        } else {
            f64::MIN
        };
        self.floor.store(floor.to_bits(), AtomicOrdering::Relaxed);
        self.len.store(kept.len(), AtomicOrdering::Release);
    }

    /// Offers a scored build. Returns true when it RAISED the best score
    /// (the caller then runs the incumbent descent). The dedupe scan and
    /// the ranking both happen under the lock, so two workers offering at
    /// once can't both displace the same build.
    fn offer(&self, sc: f64, keys: impl FnOnce() -> Vec<f64>, picks: &[usize]) -> bool {
        let mut kept = match self.kept.lock() {
            Ok(h) => h,
            // A poisoned lock means another worker panicked mid-offer; the
            // Vec is a plain container and stays structurally sound, so the
            // run keeps its results rather than taking the panic with it.
            Err(p) => p.into_inner(),
        };
        // Cheap gate off the published floor (read under the same lock
        // that writes it): below it nothing can enter; AT it a tie still
        // competes on keys.
        if kept.list.len() >= self.cap {
            let admission = f64::from_bits(self.floor.load(AtomicOrdering::Relaxed));
            if sc < admission {
                return false;
            }
        }
        let prev = f64::from_bits(self.best.load(AtomicOrdering::Relaxed));
        let full = kept.list.len() >= self.cap;
        // A full list and a best (so an edge) that stands: the list's order
        // is still valid, and a newcomer ranking at-or-below the worst kept
        // entry is exactly the one the stable sort would truncate — so it
        // can be answered without the dedupe scan, the picks copy, the sort
        // and the republish. Under a tolerance the admission gate lets in
        // the whole zone, which made this the COMMON exit, not a rare one.
        // (A best-RAISING offer moves the edge, which can re-rank the
        // sitting entries — it always takes the full path below.)
        if full && sc <= prev {
            let last = kept.list.last().expect("cap is at least 1");
            let edge = zone_edge(prev, self.tol);
            // Below the zone the score branch alone settles it: strictly
            // below the worst kept raw score, or tied with it with no keys
            // to consult — the old one-comparison reject, no key math.
            if sc < edge && (sc < last.score || (sc == last.score && last.keys.is_empty())) {
                return false;
            }
        }
        // Two walks of one run fill the slots in different orders: a build is
        // its pieces, whatever order they came in.
        let mut picks = picks.to_vec();
        picks.sort_unstable();
        if kept.list.iter().any(|r| r.picks == picks) {
            return false;
        }
        let mut cand = Ranked { score: sc, keys: keys(), picks: Vec::new() };
        if full && sc <= prev {
            let last = kept.list.last().expect("cap is at least 1");
            let edge = zone_edge(prev, self.tol);
            if rank_cmp(&cand, last, edge) != Ordering::Less {
                return false;
            }
        }
        cand.picks = picks;
        let best = prev.max(sc);
        let raised = sc > prev;
        kept.list.push(cand);
        // Stable sort: among rank-equal builds the sitting ones keep their
        // places and the newcomer (pushed last) is the one truncated — an
        // exact no-keys tie rejects the offer, as it always did.
        let edge = zone_edge(best, self.tol);
        kept.list.sort_by(|a, b| rank_cmp(a, b, edge));
        if kept.list.len() > self.cap {
            let evicted = kept.list.pop().expect("just pushed past cap");
            // The best evictee is remembered OUTSIDE the capped list: a
            // key-weak build evicted while the zone was low deserves its
            // place back once the anchor rises past its evictors, and the
            // read-out merge gives it exactly that (see `Kept::shadow`).
            if kept.shadow.as_ref().is_none_or(|s| evicted.score > s.score) {
                kept.shadow = Some(evicted);
            }
        }
        if raised {
            self.best.store(best.to_bits(), AtomicOrdering::Relaxed);
        }
        self.publish(&kept.list, best);
        raised
    }

    /// The kept builds, best-first (the list's own order), with the raw-best
    /// shadow folded back in. Takes the lock, so it is for snapshots and the
    /// final result, never the hot path.
    fn snapshot(&self) -> Vec<Ranked> {
        let kept = match self.kept.lock() {
            Ok(h) => h,
            Err(p) => p.into_inner(),
        };
        merge_shadow(kept.list.clone(), kept.shadow.clone(), self.best(), self.tol, self.cap)
    }

    /// An empty list for a run's settings.
    fn for_run(st: &Settings) -> Self {
        Self::new(st.top_n.max(1), effective_tie_tolerance(st))
    }

    /// Best-first, like [`Incumbent::snapshot`] — the shadow-merged list.
    fn into_sorted_vec(self) -> Vec<Ranked> {
        let best = self.best();
        let kept = match self.kept.into_inner() {
            Ok(h) => h,
            Err(p) => p.into_inner(),
        };
        merge_shadow(kept.list, kept.shadow, best, self.tol, self.cap)
    }
}

/// Folds the best-evictee shadow back into the kept list under the zone
/// edge as it stands NOW — at read-out time, so an eviction the moving
/// anchor has since invalidated is undone (the shadow re-loses on the spot
/// when the anchor has not moved, which is what keeps the shipped eviction
/// semantics for a still-low zone). Duplicate picks mean the same combo was
/// re-offered and re-admitted after its eviction — the list's copy stands.
/// No shadow at all is the common case: nothing was ever evicted.
fn merge_shadow(
    mut list: Vec<Ranked>,
    shadow: Option<Ranked>,
    best: f64,
    tol: f64,
    cap: usize,
) -> Vec<Ranked> {
    if let Some(s) = shadow {
        if !list.iter().any(|r| r.picks == s.picks) {
            list.push(s);
            let edge = zone_edge(best, tol);
            list.sort_by(|a, b| rank_cmp(a, b, edge));
            list.truncate(cap);
        }
    }
    list
}

/// One admissible pruning direction: a non-negative axis combination λ.
/// Per-axis bounds leak because no piece is best on every axis at once; a
/// dotted (λ·pot) suffix maximum charges each candidate for its whole
/// trade-off, so correlated requirements (floors on unscored axes, score
/// vs. floors) cut far earlier.
struct Direction {
    /// Sparse λ: (axis, coefficient > 0).
    terms: Vec<(usize, f64)>,
    /// Σ λ_f · min_f over the floor axes folded into this direction.
    floor_need: f64,
    /// Adds the top-N score floor (+ this direction's `score_offset`, ÷
    /// score_scale) to the requirement once the heap is full. Valid because
    /// λ·t (+ offset) ≥ score(t) for every reachable sheet: caps only ever
    /// LOWER a weighted term, and survival's eHP share is replaced by an
    /// affine upper envelope — so λ·t + off ≥ score(t) ≥ floor is a
    /// necessary chain.
    with_score: bool,
    /// The affine constant of this direction's score over-approximation
    /// (survival's envelope/tangent lines; 0 for exact-linear balanced).
    score_offset: f64,
}

fn sparse_dot(terms: &[(usize, f64)], v: &[f64; STATS]) -> f64 {
    terms.iter().map(|&(s, c)| c * v[s]).sum()
}

/// Quantization granularity of a [`CurveProfile`]'s curved axis — fine
/// enough that the per-piece ceil rounding (≤ 9 buckets over a build) moves
/// the curve well under the score plateaus the bound must separate.
const EHP_PROFILE_BUCKETS: usize = 1024;
/// Damage profiles quantize C.DMG coarser — their curve factor is affine,
/// so bucket rounding costs only a few % of slack while the 3D point sets
/// keep the frontier build cheap.
const DMG_PROFILE_BUCKETS: usize = 256;
/// The 2D damage frontier (bucketed constraint floor): curve buckets ×
/// constraint levels × small per-cell point sets. Resolution is a BOUND
/// TIGHTNESS knob with a price on BOTH ends: finer buckets shrink the
/// per-piece ceil overclaim, while the DP build cost and the per-node scan
/// traffic grow with buckets × slot width. ONE resolution, deliberately
/// the coarse one: a 192×24 "fine grid for hard runs" lived here once; its
/// justification ("at 96 buckets the tail never
/// separates", coverage figures like "94.5% in 600 s") traced back to the
/// pre-610a14a mini-search coverage artifact, and re-measured with the
/// honest instrument the fine grid LOST on every shape: same-or-less
/// proof coverage and a 3.5-5.4× later optimum on both real fixtures and
/// every synthetic pool (at kept width ~1400 its DP alone cost 15-33 s of
/// prep before the seeds could run). F1e bisect, `damage_bench` +
/// `bench_case` — re-raise the resolution only with a
/// measured witness on the fixed instruments.
const DMG2_PROFILE_BUCKETS: usize = 96;
const DMG_CFLOOR_BUCKETS: usize = 12;
const DMG2_POINTS: usize = 12;
/// Per-bucket Pareto set cap — oversized sets merge adjacent points into
/// their pointwise max (dominates both, so the bound only loosens, never
/// under-counts).
const EHP_PROFILE_POINTS: usize = 12;

/// Consecutive break-less direction sweeps at a depth before that depth's
/// sweep drops to stride sampling (see the dfs candidate loop).
const DIR_QUIET_AFTER: u64 = 4096;

/// The same throttle for the slot-restricted joint break, far tighter: one
/// attempt costs a whole frontier scan (vs a handful of dot products), and
/// near the root those point sets are widest.
const SFX_QUIET_AFTER: u64 = 64;

/// Limited-discrepancy wave budgets, run before the exhaustive pass: wave
/// B explores exactly the paths whose per-slot candidate-index sum stays
/// ≤ B (slots are ordered best-first, so the sum measures distance from
/// the greedy spine). The near-greedy rings hold the likely-better builds;
/// pure DFS instead commits to one root candidate's ENTIRE subtree before
/// trying the next, so a cancelled run's best-so-far missed neighbors the
/// warm start almost reached (cancelling early
/// should still yield one of the better combinations). Waves only seed
/// the top-N heap — the unbounded pass afterwards is the exactness proof,
/// and it starts with every wave find already armed as its floor.
const LDS_WAVES: &[u32] = &[4, 16, 64];

/// Multiple of the run's own PREPARATION cost that the preliminaries
/// (warm-start seeding, discrepancy waves) may spend before the exhaustive
/// pass starts.
///
/// Absolute budgets ("20 s", "10¹² combinations") are the wrong shape:
/// they bake in one machine's speed and one account's pool, so the same
/// number is generous on a laptop's small vault and stingy on a fast box's
/// big one. The portable form is a ratio against work THIS run already did
/// on THIS hardware — building the profile frontiers, whose cost scales
/// with slot widths, bucket resolution and how many profiles the config
/// armed.
///
/// Sizing it took three attempts, and the failures are the documentation
/// (synthetic sweep):
///  - unbounded: a 3-set pool spent 141 s of a 150 s run seeding and never
///    finished, where unseeded it COMPLETEd in 132 s;
///  - 4× flat: fixed every easy shape but starved the hard ones — the
///    vault-shaped pool fell from 98.5% coverage to 15%, because profile
///    building is FAST there relative to a search that runs for minutes;
///  - 40× when `damage_hard`: restored the hard shapes exactly, but at a
///    45 s cap those runs showed `checked = 0` — the preliminaries had
///    eaten the ENTIRE run and the exhaustive pass never started. A budget
///    that large is not a budget.
///
/// So the ratio stays modest, ONE deadline (`warm_started + budget`) covers
/// seeding and waves TOGETHER, and the caller's cancel bridges through every
/// stage's progress callback — a "share of the run" guard is not expressible
/// here because the run's length only exists in the caller's callback.
/// Seeding exists to arm the search, and a seed that replaces the search
/// cannot prove anything.
const PREP_BUDGET_RATIO: f64 = 8.0;

/// Floor under the preliminaries budget: profile building can be so fast
/// that a pure ratio would round the seed away on runs that still benefit.
/// Small enough to be imperceptible on an easy run, never the binding term
/// on an expensive one.
const PREP_BUDGET_MIN: std::time::Duration = std::time::Duration::from_millis(250);

/// Share of the preliminaries budget the seed minis may consume — the rest
/// is the discrepancy waves' guaranteed slice. Before this split the minis'
/// deadline WAS the whole budget, and on damage-hard shapes they are
/// APPETITE-bound (they can eat any budget without finishing), so the waves
/// — nominally "whatever seeding left over" — got exactly nothing:
/// `phase_trace` on harima showed Seed → Exhaustive with the
/// wave loop never walking, and the first stage-4 seconds then delivered
/// the near-greedy finds the waves exist to surface early (user
/// observation). The minis run on a SHORTLIST, so a build with one piece
/// outside it stays invisible to seeding at any budget (measured: 3.4× the
/// budget, identical find time) — only the waves sweep the FULL pool's
/// near-greedy rings before the exhaustive pass. 2/3 keeps every measured
/// seed find with margin (harima's optimum lands at 3.7 s of an ~8.8 s
/// budget, sieg's at 1.9 s).
const SEED_BUDGET_SHARE: f64 = 2.0 / 3.0;

/// Share of the SEEDING slice the open (no required grant set) mini may
/// spend before the per-family minis get their turn. Both are appetite-bound
/// on damage-hard shapes, and the open one runs first, so without a split of
/// its own it takes everything: measured on the Nais 4× Stone
/// Skin case, not one family mini ran. The families are the cheap, targeted
/// probes — a required set prunes far harder than the open search — so half
/// the slice is plenty for the open one and buys every family a real look.
const OPEN_MINI_SHARE: f64 = 0.5;

/// Environment override for the preliminaries budget, in seconds (`0`
/// disables seeding and waves entirely) — a bench knob for judging what the
/// preliminaries are worth on a given shape, never set by the app.
fn prep_budget(prep_cost: std::time::Duration) -> std::time::Duration {
    if let Some(secs) =
        std::env::var("RUESTMEISTER_SEED_BUDGET").ok().and_then(|v| v.parse::<u64>().ok())
    {
        return std::time::Duration::from_secs(secs);
    }
    prep_cost.mul_f64(PREP_BUDGET_RATIO).max(PREP_BUDGET_MIN)
}

/// Cover-set size for the slot-restricted joint break: per candidate index,
/// the slot's TAIL is covered by ≤ this many representative profiles (every
/// tail candidate coordinate-wise ≤ some representative). A single
/// pointwise-max representative mixes one candidate's formula stats with
/// another's C.DMG and a third's ignore-DEF share — exactly the corner the
/// joint frontier kills across slots, re-created inside the slot (measured:
/// depth-4/5 loops averaged 40-80 dead children before the
/// 1-point bound finally broke).
const COVER_PTS: usize = 4;

/// One cover representative: an upper bound on a candidate's contribution —
/// per-axis stats (the arm's pot vector), amortized ignore-DEF share, and
/// amortized amp factor.
type CoverPt = ([f64; STATS], f64, f64);

/// Floor axes a profile folds into its points (further floors ride the
/// classic direction bounds). Four covers the canonical damage-dealer
/// config — min SPD, C.RATE at the cap, plus optional ACC and RES floors.
const PROFILE_FLOORS: usize = 4;

/// A profile floor's per-candidate contribution. Axes below [`STATS`] are
/// stat floors (the candidate's pot on that axis); `STATS + si` is a
/// REQUIRED SET's piece count (dense set index `si`, 0 = setless pieces for
/// a `(0, n)` rule), 1 for a candidate of that set. Folding the count in is
/// what makes the damage frontier charge "these slots still owe 4 Stone
/// Skin pieces" jointly with the damage those slots could otherwise carry —
/// as a bare feasibility count the bound kept assuming every remaining slot
/// takes its best (damage-set) piece, and on a 4× Stone Skin damage run the
/// search lived at depths 5-6 where those slots were finally fixed.
fn floor_pot(c: &Cand, pot: &[f64; STATS], axis: usize) -> f64 {
    match floor_set(axis) {
        None => pot[axis].max(0.0),
        Some(si) => f64::from(u8::from(c.set_idx == si)),
    }
}

/// The dense set index a profile floor axis counts, None for a stat floor —
/// the ONE reading of the `STATS + si` encoding (see [`floor_pot`]).
fn floor_set(axis: usize) -> Option<usize> {
    axis.checked_sub(STATS)
}

/// A remaining-picks trade point: (Σ gain-axis pot, Σ EXTRA curve input,
/// Σ linear score gain, Σ folded floor-axis pots). `extra` is the damage
/// profile's amortized ignore-DEF share — mitigation charged per completion
/// class instead of through a blanket per-depth ceiling. The floor pots
/// let the check SKIP completion classes that cannot reach a folded min
/// floor — a floor on an unscored axis otherwise decouples from the score
/// entirely (measured: Siegfrund A3 + SPD≥300 walked 2.5G
/// checks capped; without the floor the same run proves in 0.15 s).
type ProfilePoint = (f64, f64, f64, f64, [f64; PROFILE_FLOORS]);

/// How much harder the merge metric resists collapsing points that differ
/// on a FLOOR coordinate: a merge takes the pointwise max, and a phantom
/// that is simultaneously floor-rich and score-rich re-creates exactly the
/// corner optimism the joint frontier exists to kill — floor-similar points
/// merge first (measured: the double-floor damage case's bound
/// drifted to the unconstrained optimum without this).
const FLOOR_MERGE_WEIGHT: f64 = 8.0;
/// Same protection for the damage profiles' MULTIPLICATIVE coordinates
/// (amortized ignore-DEF share, banked amp factor): at high enemy DEF the
/// mitigation term spans ~5×, so a merge phantom that pairs the best
/// stat-gain with the best ignore-DEF share is the single worst corner the
/// joint frontier can re-create — ig/amp-similar points merge first.
const EXTRA_MERGE_WEIGHT: f64 = 8.0;

/// N-coordinate Pareto keep with a hard cap: dominated points drop
/// (lossless — the check is monotone in every coordinate: more floor pot
/// only ever helps feasibility), and once over the cap the nearest pair
/// merges into its pointwise max (dominates both — the bound only loosens,
/// never under-counts).
fn pareto_points_nd(pts: Vec<ProfilePoint>, cap: usize) -> Vec<ProfilePoint> {
    let dominates = |a: &ProfilePoint, b: &ProfilePoint| {
        a.0 >= b.0
            && a.1 >= b.1
            && a.2 >= b.2
            && a.3 >= b.3
            && a.4.iter().zip(b.4.iter()).all(|(x, y)| x >= y)
    };
    let mut scale = [1e-12f64; 4 + PROFILE_FLOORS];
    for p in &pts {
        scale[0] = scale[0].max(p.0.abs());
        scale[1] = scale[1].max(p.1.abs());
        scale[2] = scale[2].max(p.2.abs());
        scale[3] = scale[3].max(p.3.abs());
        for (k, f) in p.4.iter().enumerate() {
            scale[4 + k] = scale[4 + k].max(f.abs());
        }
    }
    let dist = |a: &ProfilePoint, b: &ProfilePoint| {
        ((a.0 - b.0) / scale[0]).abs()
            + EXTRA_MERGE_WEIGHT * ((a.1 - b.1) / scale[1]).abs()
            + EXTRA_MERGE_WEIGHT * ((a.2 - b.2) / scale[2]).abs()
            + ((a.3 - b.3) / scale[3]).abs()
            + a.4
                .iter()
                .zip(b.4.iter())
                .enumerate()
                .map(|(k, (x, y))| FLOOR_MERGE_WEIGHT * ((x - y) / scale[4 + k]).abs())
                .sum::<f64>()
    };
    let merge = |a: &ProfilePoint, b: &ProfilePoint| -> ProfilePoint {
        let mut floors = [0.0; PROFILE_FLOORS];
        for (k, f) in floors.iter_mut().enumerate() {
            *f = a.4[k].max(b.4[k]);
        }
        (a.0.max(b.0), a.1.max(b.1), a.2.max(b.2), a.3.max(b.3), floors)
    };
    let mut front: Vec<ProfilePoint> = Vec::new();
    'insert: for p in pts {
        let mut i = 0;
        while i < front.len() {
            if dominates(&front[i], &p) {
                continue 'insert;
            }
            if dominates(&p, &front[i]) {
                front.swap_remove(i);
            } else {
                i += 1;
            }
        }
        front.push(p);
        if front.len() > cap {
            // Merge the nearest pair (normalized L1, floor coords weighted)
            // into their pointwise max, keeping the set capped as it grows.
            let (mut bi, mut bj, mut best) = (0, 1, f64::INFINITY);
            for i in 0..front.len() {
                for j in (i + 1)..front.len() {
                    let d = dist(&front[i], &front[j]);
                    if d < best {
                        (bi, bj, best) = (i, j, d);
                    }
                }
            }
            front[bi] = merge(&front[bi], &front[bj]);
            front.swap_remove(bj);
        }
    }
    front
}

/// O(1) per-run rejection data: independent per-coordinate maxima over a
/// run's Pareto points. The node check is monotone in every coordinate, so
/// "gate fails ⇒ every point fails" — a doomed run is skipped without
/// scanning its points (the common case: kills must otherwise prove every
/// point dead; measured: 51.5G point scans at one depth alone).
#[derive(Clone, PartialEq)]
struct RunGate {
    gain: f64,
    lin: f64,
    floors: [f64; PROFILE_FLOORS],
}

fn gate_of(points: &[ProfilePoint]) -> RunGate {
    let mut g = RunGate { gain: 0.0, lin: 0.0, floors: [0.0; PROFILE_FLOORS] };
    for &(gain, _, _, lin, fl) in points {
        g.gain = g.gain.max(gain);
        g.lin = g.lin.max(lin);
        for (k, f) in fl.iter().enumerate() {
            g.floors[k] = g.floors[k].max(*f);
        }
    }
    g
}

fn gate_max(a: &RunGate, b: &RunGate) -> RunGate {
    let mut floors = [0.0; PROFILE_FLOORS];
    for (k, f) in floors.iter_mut().enumerate() {
        *f = a.floors[k].max(b.floors[k]);
    }
    RunGate { gain: a.gain.max(b.gain), lin: a.lin.max(b.lin), floors }
}

/// How many covers a damage that multiplies two stats gets
/// ([`DamageObjective::product_covers`]): each doubles as a full set of
/// profiles every node may scan.
const PRODUCT_COVERS: usize = 1;

/// Which multiplicative (curved) score share a [`CurveProfile`] bounds.
/// Both have the shape `scale · (gain0 + gain) · g(curve0 + bΔ)` with g
/// non-decreasing — which is exactly what the shared frontier DP needs.
enum ProfileKind {
    /// Survival: we · (hp0 + hp) · g(def0 + bΔ), g the mitigation gain.
    Ehp {
        we_scale: f64,
        rate: f64,
        max_mitigation: f64,
        /// exp(−rate·b·Δ) at bucket edges 0..=K.
        edge_decay: Vec<f64>,
    },
    /// Expected damage: wm · (L(t) + l) · (1 + κ·(cd0 + bΔ)) — wm folds the
    /// share weight, the potential divisor and the OPTIMISTIC mitigation
    /// constant (ignore-DEF ceiling); κ = [`DamageObjective::kappa`]
    /// (crit ≤ 1 + κ·cd in every mode). `cd_delta` is the Scenario C.DMG
    /// shift — folded into the RUNNING cd (clamped at 0) before the
    /// non-negative completion buckets add on, which upper-bounds the true
    /// clamped multiplier.
    ///
    /// `square` = Some(c): L multiplies two stats, and the gain axis is the
    /// additive M of a cover `L ≤ M² + c` ([`DamageObjective::product_covers`]).
    Damage {
        wm: f64,
        kappa: f64,
        c0: f64,
        coeff: [f64; STATS],
        delta: f64,
        cd_delta: f64,
        square: Option<f64>,
    },
}

/// A JOINT completion bound over (gain axis) × (curved axis) × the linear
/// score rest. Per depth, a DP over the remaining slots yields, for every
/// curve bucket b, the Pareto set of (Σ gain_pot, Σ linear gain) among
/// completions whose Σ curve_pot (each piece ceil-quantized to Δ-buckets,
/// so the claimed curve value is ≥ the true one) reaches at least b·Δ. The
/// node bound
///   max_b max_(gain,lin) [ lin + scale·(gain0 + gain)·g(curve0 + bΔ) ]
/// charges the WHOLE trade-off of the remaining picks jointly. Per-axis
/// corner optimism (best gain plus best curve plus best SPD counted
/// independently) is the cross-axis leak that kept pure survival ~10⁴×
/// slower than a balanced HP/DEF run on the same pool,
/// and pure DAMAGE walking its entire reduced space (1.5G
/// leaves, capped incomplete — measured): a curve's growth
/// leaves any LINEAR direction several % slack, far wider than the
/// plateaus. Frontier runs are stored at their run-END bucket (g rises
/// within a constant run, so the end edge is the run's admissible
/// maximum). With nothing else scored every Pareto set is a single point
/// and this degenerates to the pure two-axis frontier.
///
/// When BOTH curved shares are scored (nuker-with-survivability), each
/// profile covers the OTHER share by its node-refined CORNER value (the
/// other curve at the node's per-arm optimistic reach) — root-loose, exact
/// near the leaves, mirroring the mitigation ceiling that makes pure damage
/// cut. A root-level affine cover was measured too slack (the
/// damage+eHP combo capped at 300 s where singles prove in seconds).
struct CurveProfile {
    /// Amortized attribution (banked running) or unit-jump (exact running):
    /// amort cuts shallow, unit cuts deep — the search checks BOTH and
    /// prunes when either fails (each is admissible on its own running).
    amort: bool,
    /// Per depth: (run-end bucket, Pareto points gain-descending, O(1) run
    /// gate) with b ascending and the point set weakening as b climbs.
    frontier: Vec<Vec<(u32, Vec<ProfilePoint>, RunGate)>>,
    /// The 2D JOINT frontier (damage runs with a bucketed constraint
    /// floor): per depth, curve-bucket runs each carrying, for every
    /// constraint level k, the Pareto points of completion classes that
    /// claim ≥ k·Δ₂ on the constraint axis — the check indexes straight at
    /// the node's remaining deficit, so "max damage GIVEN the floor still
    /// owed" is charged jointly. Empty when `cfloor` is None. Run gates per
    /// constraint level.
    frontier2: Vec<Vec<(u32, Vec<Vec<ProfilePoint>>, Vec<RunGate>)>>,
    /// (axis, min, Δ₂) of the bucketed constraint floor.
    cfloor: Option<(usize, f64, f64)>,
    /// Constraint-level count of `frontier2` — the check clamps its
    /// requested level to this (resolution is per profile: hard runs build
    /// the fine grid, easy ones the coarse one).
    cfloor_levels: usize,
    /// Per depth: ONE gate over the whole frontier (per-coordinate maxima
    /// across every run's points) + the last run's end bucket. Fails ⇒ no
    /// point at any bucket passes ⇒ the node dies in O(1) — kills are the
    /// common case (93% of depth-6 traffic, measured), and
    /// without this every kill walks every run.
    fgate: Vec<(RunGate, u32)>,
    kind: ProfileKind,
    /// Folded floor axes (axis, min): the check skips completion classes
    /// whose floor pots can't lift the running over these minima — the
    /// coupling that keeps floors on unscored axes from decoupling the
    /// bound entirely. Excludes the `cfloor` axis (bucketed instead).
    floor_axes: Vec<(usize, f64)>,
    /// Index into `floor_axes` of the first REQUIRED-SET floor (see
    /// [`floor_pot`]), whose coordinate every stored point list is sorted
    /// by, highest first — so the scan stops at the first point that owes
    /// too many pieces instead of rejecting the rest one by one. Measured:
    /// 85% of all point scans on a 4× Stone Skin damage run
    /// (1.07G of 1.26G) were rejected by that count alone.
    req_k: Option<usize>,
}

/// The first required-set floor among a profile's folded floors.
fn req_floor_index(floor_axes: &[(usize, f64)]) -> Option<usize> {
    floor_axes.iter().position(|&(axis, _)| floor_set(axis).is_some())
}

impl CurveProfile {
    /// Orders every stored point list by the required-set coordinate
    /// `req_k`, highest first (see [`CurveProfile::req_k`]). Order is free
    /// otherwise: the scan returns on the first point that passes.
    fn sort_by_req(mut self) -> Self {
        if let Some(k) = self.req_k {
            let lists = self.frontier.iter_mut().flatten().map(|(_, points, _)| points).chain(
                self.frontier2.iter_mut().flatten().flat_map(|(_, per_k, _)| per_k.iter_mut()),
            );
            for points in lists {
                points.sort_by(|a, b| b.4[k].total_cmp(&a.4[k]));
            }
        }
        self
    }
}

/// Pareto keep for a bucket's points. When every point shares one `extra`
/// and one floor vector (no-floor eHP profiles: all zero), the set is
/// effectively 2D and reduces to the UPPER CONVEX hull — the node bound
/// then maximizes the linear form lin + c·gain (c > 0), for which non-hull
/// points can never win, so that prune is LOSSLESS. Mixed extras/floors
/// (damage ignore-DEF shares, folded floor pots) take the capped N-D keep.
fn pareto_points(mut pts: Vec<ProfilePoint>, cap: usize) -> Vec<ProfilePoint> {
    if pts.iter().any(|p| p.1 != pts[0].1 || p.2 != pts[0].2 || p.4 != pts[0].4) {
        return pareto_points_nd(pts, cap);
    }
    let extra = pts.first().map_or(0.0, |p| p.1);
    let pamp = pts.first().map_or(1.0, |p| p.2);
    let floors = pts.first().map_or([0.0; PROFILE_FLOORS], |p| p.4);
    pts.sort_by(|a, b| b.0.total_cmp(&a.0).then(b.3.total_cmp(&a.3)));
    let mut front: Vec<ProfilePoint> = Vec::new();
    let mut best_lin = f64::NEG_INFINITY;
    for (gain, _, _, lin, _) in pts {
        if lin > best_lin {
            best_lin = lin;
            // Convex prune: q between a and the incoming p is beatable for
            // every c unless the lin-per-gain trade rate strictly falls
            // from (a→q) to (q→p).
            let rate = |a: &ProfilePoint, b: &ProfilePoint| (b.3 - a.3) / (a.0 - b.0).max(1e-12);
            while front.len() >= 2 {
                let a = front[front.len() - 2];
                let q = front[front.len() - 1];
                if rate(&a, &q) <= rate(&q, &(gain, extra, pamp, lin, floors)) {
                    front.pop();
                } else {
                    break;
                }
            }
            front.push((gain, extra, pamp, lin, floors));
        }
    }
    while front.len() > cap {
        // Rare fallback; merge the neighbor pair spanning the least AREA
        // (unit-free) into their pointwise max.
        let mut best = 0;
        let mut best_loss = f64::INFINITY;
        for i in 0..front.len() - 1 {
            let loss = (front[i].0 - front[i + 1].0) * (front[i + 1].3 - front[i].3);
            if loss < best_loss {
                best_loss = loss;
                best = i;
            }
        }
        front[best] = (
            front[best].0.max(front[best + 1].0),
            front[best].1.max(front[best + 1].1),
            front[best].2.max(front[best + 1].2),
            front[best].3.max(front[best + 1].3),
            front[best].4,
        );
        front.remove(best + 1);
    }
    front
}

impl CurveProfile {
    /// Builds the per-depth frontiers over the (ordered) slot candidates.
    /// `curve_axis`/`gain_of` pick the profile's two joint dimensions;
    /// `curve_total` is the root reach on the curved axis for this arm;
    /// `extra_of` a candidate's second curve input (damage: the amortized
    /// ignore-DEF share of its set); candidates' linear gains are the
    /// weighted stats (the other curved share rides the node-refined corner
    /// cover at check time).
    #[allow(clippy::too_many_arguments)]
    /// `keep` is polled once per depth row of the DP — a frontier build is
    /// the longest indivisible precompute block (~2 s on hard configs), and
    /// a cancel must not wait a whole one out.
    /// Returning false aborts with None; the caller's next checkpoint turns
    /// that into the cancelled outcome.
    #[allow(clippy::too_many_arguments)]
    fn build(
        slots: &[(u8, Vec<Cand>)],
        buckets: usize,
        curve_axis: usize,
        curve_total: f64,
        kind: impl FnOnce(f64) -> ProfileKind,
        gain_of: impl Fn(&[f64; STATS]) -> f64,
        extra_of: impl Fn(&Cand) -> f64,
        amp_of: impl Fn(&Cand) -> f64,
        // The rider's score per stat point (all 0 without one).
        rider: &[f64; STATS],
        floor_axes: &[(usize, f64)],
        st: &Settings,
        amort: bool,
        keep: &mut dyn FnMut() -> bool,
    ) -> Option<Self> {
        let n = slots.len();
        if n == 0 || curve_total <= 1e-9 {
            return None;
        }
        let kb = buckets;
        let delta = curve_total / kb as f64;
        let pot_of = |c: &Cand| -> [f64; STATS] {
            if amort {
                c.pot
            } else {
                c.pot_unit
            }
        };
        let lin_of = |c: &Cand| -> f64 {
            let pot = pot_of(c);
            (0..STATS)
                .filter(|&s| st.rules[s].weight > 0.0)
                .map(|s| st.rules[s].weight * pot[s].max(0.0) / st.potentials[s].max(1e-9))
                .sum::<f64>()
                + (0..STATS).map(|s| rider[s] * pot[s].max(0.0)).sum::<f64>()
        };
        // Floor pots CLAMP at the floor's own threshold — running totals are
        // never negative, so "pot ≥ min" and "pot = min" pass the check
        // identically. Lossless, and it collapses every saturated
        // completion class onto one point: the capped Pareto budget is
        // spent entirely on the tight boundary where feasibility actually
        // trades against score.
        let clamp_floor = |k: usize, v: f64| v.min(floor_axes.get(k).map_or(f64::MAX, |&(_, m)| m));
        let floors_of = |c: &Cand| -> [f64; PROFILE_FLOORS] {
            let pot = pot_of(c);
            let mut out = [0.0; PROFILE_FLOORS];
            for (k, &(axis, _)) in floor_axes.iter().take(PROFILE_FLOORS).enumerate() {
                out[k] = clamp_floor(k, floor_pot(c, &pot, axis));
            }
            out
        };
        let cap = if floor_axes.is_empty() { EHP_PROFILE_POINTS } else { EHP_PROFILE_POINTS * 2 };
        let zero: ProfilePoint = (0.0, 0.0, 1.0, 0.0, [0.0; PROFILE_FLOORS]);
        let mut frontier = vec![Vec::new(); n + 1];
        // f_next[b]: Pareto points of the suffix below; empty = unreachable.
        let mut f_next: Vec<Vec<ProfilePoint>> = vec![Vec::new(); kb + 1];
        f_next[0] = vec![zero];
        frontier[n] = vec![(0, vec![zero], gate_of(&[zero]))];
        let mut fgate = vec![(gate_of(&[]), 0u32); n + 1];
        fgate[n] = (gate_of(&[zero]), 0);
        for d in (0..n).rev() {
            if !keep() {
                return None;
            }
            let quant: Vec<(usize, ProfilePoint)> = slots[d]
                .1
                .iter()
                .map(|c| {
                    (
                        ((pot_of(c)[curve_axis].max(0.0) / delta).ceil() as usize).min(kb),
                        (
                            gain_of(&pot_of(c)).max(0.0),
                            extra_of(c).max(0.0),
                            amp_of(c).max(1.0),
                            lin_of(c),
                            floors_of(c),
                        ),
                    )
                })
                .collect();
            let mut f: Vec<Vec<ProfilePoint>> = vec![Vec::new(); kb + 1];
            for (b, bucket) in f.iter_mut().enumerate() {
                let mut pts: Vec<ProfilePoint> = Vec::new();
                for &(q, (gain, extra, pamp, lin, fl)) in &quant {
                    for &(cg, cx, cp, clin, cf) in &f_next[b.saturating_sub(q)] {
                        let mut nf = [0.0; PROFILE_FLOORS];
                        for (k, v) in nf.iter_mut().enumerate() {
                            // min(clamp(x)+y, m) = min(x+y, m): clamping is
                            // idempotent under non-negative sums.
                            *v = clamp_floor(k, fl[k] + cf[k]);
                        }
                        pts.push((gain + cg, extra + cx, pamp * cp, lin + clin, nf));
                    }
                }
                *bucket = pareto_points(pts, cap);
            }
            // Compress to runs, keyed by run-END bucket (the admissible edge).
            let mut runs: Vec<(u32, Vec<ProfilePoint>, RunGate)> = Vec::new();
            for (b, points) in f.iter().enumerate() {
                if points.is_empty() {
                    break; // reachability shrinks as b climbs — nothing beyond
                }
                match runs.last_mut() {
                    Some((end, last, _)) if last == points => *end = b as u32,
                    _ => runs.push((b as u32, points.clone(), gate_of(points))),
                }
            }
            fgate[d] = (
                runs.iter().fold(gate_of(&[]), |acc, (_, _, g)| gate_max(&acc, g)),
                runs.last().map_or(0, |(b, _, _)| *b),
            );
            frontier[d] = runs;
            f_next = f;
        }
        let floor_axes: Vec<(usize, f64)> =
            floor_axes.iter().take(PROFILE_FLOORS).copied().collect();
        let req_k = req_floor_index(&floor_axes);
        Some(
            CurveProfile {
                amort,
                frontier,
                frontier2: Vec::new(),
                cfloor: None,
                cfloor_levels: 0,
                kind: kind(delta),
                floor_axes,
                fgate,
                req_k,
            }
            .sort_by_req(),
        )
    }

    /// The 2D build: like [`build`], but one floor axis becomes a SECOND
    /// bucket dimension with suffix-collapse over its levels. Constraint
    /// pots ceil-quantize per piece (claims ≥ truth — a feasible class is
    /// never excluded) and clamp at the floor itself (running totals are
    /// non-negative, so anything past the threshold is equivalent).
    /// `res` = (curve buckets, constraint levels) — one resolution for
    /// every run (see [`DMG2_PROFILE_BUCKETS`]).
    #[allow(clippy::too_many_arguments)]
    /// See [`CurveProfile::build`] on `keep` — same per-depth cancel poll.
    #[allow(clippy::too_many_arguments)]
    fn build2(
        slots: &[(u8, Vec<Cand>)],
        curve_axis: usize,
        curve_total: f64,
        kind: impl FnOnce(f64) -> ProfileKind,
        gain_of: impl Fn(&[f64; STATS]) -> f64,
        extra_of: impl Fn(&Cand) -> f64,
        amp_of: impl Fn(&Cand) -> f64,
        // The rider's score per stat point (all 0 without one).
        rider: &[f64; STATS],
        cfloor: (usize, f64),
        floor_axes: &[(usize, f64)],
        st: &Settings,
        amort: bool,
        res: (usize, usize),
        keep: &mut dyn FnMut() -> bool,
    ) -> Option<Self> {
        let n = slots.len();
        let (caxis, cmin) = cfloor;
        if n == 0 || curve_total <= 1e-9 || cmin <= 1e-9 {
            return None;
        }
        let (kb, kb2) = res;
        let delta = curve_total / kb as f64;
        let delta2 = cmin / kb2 as f64;
        let pot_of = |c: &Cand| -> [f64; STATS] {
            if amort {
                c.pot
            } else {
                c.pot_unit
            }
        };
        let lin_of = |c: &Cand| -> f64 {
            let pot = pot_of(c);
            (0..STATS)
                .filter(|&s| st.rules[s].weight > 0.0)
                .map(|s| st.rules[s].weight * pot[s].max(0.0) / st.potentials[s].max(1e-9))
                .sum::<f64>()
                + (0..STATS).map(|s| rider[s] * pot[s].max(0.0)).sum::<f64>()
        };
        let side_floors: Vec<(usize, f64)> =
            floor_axes.iter().filter(|&&(a, _)| a != caxis).take(PROFILE_FLOORS).copied().collect();
        let clamp_floor =
            |k: usize, v: f64| v.min(side_floors.get(k).map_or(f64::MAX, |&(_, m)| m));
        let floors_of = |c: &Cand| -> [f64; PROFILE_FLOORS] {
            let pot = pot_of(c);
            let mut out = [0.0; PROFILE_FLOORS];
            for (k, &(axis, _)) in side_floors.iter().enumerate() {
                out[k] = clamp_floor(k, floor_pot(c, &pot, axis));
            }
            out
        };
        let zero: ProfilePoint = (0.0, 0.0, 1.0, 0.0, [0.0; PROFILE_FLOORS]);
        let mut frontier2 = vec![Vec::new(); n + 1];
        frontier2[n] = vec![{
            // Base: only level 0 is reachable with no picks left.
            let mut per_k = vec![Vec::new(); kb2 + 1];
            per_k[0] = vec![zero];
            let gates = per_k.iter().map(|p| gate_of(p)).collect();
            (0u32, per_k, gates)
        }];
        let mut fgate = vec![(gate_of(&[]), 0u32); n + 1];
        fgate[n] = (gate_of(&[zero]), 0);
        // f_next[b1][b2]: Pareto points of the suffix below (NOT yet
        // suffix-collapsed over b2 — that happens per stored depth).
        let mut f_next: Vec<Vec<Vec<ProfilePoint>>> = vec![vec![Vec::new(); kb2 + 1]; kb + 1];
        f_next[0][0] = vec![zero];
        for d in (0..n).rev() {
            if !keep() {
                return None;
            }
            let quant: Vec<(usize, usize, ProfilePoint)> = slots[d]
                .1
                .iter()
                .map(|c| {
                    let pot = pot_of(c);
                    (
                        ((pot[curve_axis].max(0.0) / delta).ceil() as usize).min(kb),
                        ((pot[caxis].max(0.0).min(cmin) / delta2).ceil() as usize).min(kb2),
                        (
                            gain_of(&pot).max(0.0),
                            extra_of(c).max(0.0),
                            amp_of(c).max(1.0),
                            lin_of(c),
                            floors_of(c),
                        ),
                    )
                })
                .collect();
            let mut f: Vec<Vec<Vec<ProfilePoint>>> = vec![vec![Vec::new(); kb2 + 1]; kb + 1];
            for b1 in 0..=kb {
                for b2 in 0..=kb2 {
                    let mut pts: Vec<ProfilePoint> = Vec::new();
                    for &(q1, q2, (gain, extra, pamp, lin, fl)) in &quant {
                        // Levels SATURATE upward (over-claiming — admissible).
                        let p2 = b2.saturating_sub(q2);
                        for &(cg, cx, cp, clin, cf) in &f_next[b1.saturating_sub(q1)][p2] {
                            let mut nf = [0.0; PROFILE_FLOORS];
                            for (k, v) in nf.iter_mut().enumerate() {
                                *v = clamp_floor(k, fl[k] + cf[k]);
                            }
                            pts.push((gain + cg, extra + cx, pamp * cp, lin + clin, nf));
                        }
                    }
                    f[b1][b2] = pareto_points(pts, DMG2_POINTS);
                }
            }
            // Stored form: per b1 a suffix-collapse over levels — entry k
            // holds the Pareto union of every cell claiming ≥ k — then
            // run-compression on b1.
            let mut runs: Vec<(u32, Vec<Vec<ProfilePoint>>, Vec<RunGate>)> = Vec::new();
            for b1 in 0..=kb {
                let mut per_k: Vec<Vec<ProfilePoint>> = vec![Vec::new(); kb2 + 1];
                let mut acc: Vec<ProfilePoint> = Vec::new();
                for k in (0..=kb2).rev() {
                    if !f[b1][k].is_empty() {
                        let mut merged = acc.clone();
                        merged.extend(f[b1][k].iter().copied());
                        acc = pareto_points_nd(merged, DMG2_POINTS);
                    }
                    per_k[k] = acc.clone();
                }
                if per_k[0].is_empty() {
                    break; // b1 reachability shrinks upward — nothing beyond
                }
                match runs.last_mut() {
                    Some((end, last, _)) if *last == per_k => *end = b1 as u32,
                    _ => {
                        let gates = per_k.iter().map(|p| gate_of(p)).collect();
                        runs.push((b1 as u32, per_k, gates))
                    }
                }
            }
            // Level-0 gates cover every level (per_k[k] ⊆ per_k[0] — the
            // suffix-collapse accumulates downward), so the frontier gate
            // folds those.
            fgate[d] = (
                runs.iter().fold(gate_of(&[]), |acc, (_, _, g)| {
                    g.first().map_or(acc.clone(), |g0| gate_max(&acc, g0))
                }),
                runs.last().map_or(0, |(b, _, _)| *b),
            );
            frontier2[d] = runs;
            f_next = f;
        }
        let req_k = req_floor_index(&side_floors);
        Some(
            CurveProfile {
                amort,
                frontier: Vec::new(),
                frontier2,
                cfloor: Some((caxis, cmin, delta2)),
                cfloor_levels: kb2,
                kind: kind(delta),
                floor_axes: side_floors,
                fgate,
                req_k,
            }
            .sort_by_req(),
        )
    }
}

/// The direction set for the active constraints, generic over ANY number of
/// floor/score axes: every floor axis alone (exactly
/// the classic per-axis min check), score coupled with all floors, the
/// all-floors budget, floor pairs, and score+single-floor couplings —
/// combined axes are scaled to piece units so they compare. Units come
/// first; the cap only ever trims the extra cutting power, never exactness.
fn build_directions(
    st: &Settings,
    w: Option<&[f64; STATS]>,
    axis_scale: &[f64; STATS],
    score_scale: f64,
    score_offset: f64,
) -> Vec<Direction> {
    const MAX_DIRS: usize = 24;
    let floors: Vec<(usize, f64)> =
        (0..STATS).filter_map(|s| st.rules[s].min.map(|m| (s, m))).collect();
    let mut dirs: Vec<Direction> = Vec::new();
    for &(f, m) in &floors {
        dirs.push(Direction {
            terms: vec![(f, 1.0)],
            floor_need: m,
            with_score: false,
            score_offset: 0.0,
        });
    }
    let scaled_terms: Vec<(usize, f64)> =
        floors.iter().map(|&(f, _)| (f, 1.0 / axis_scale[f])).collect();
    let scaled_need: f64 = floors.iter().map(|&(f, m)| m / axis_scale[f]).sum();
    let with_score = |extra: &[(usize, f64)], extra_need: f64| -> Option<Direction> {
        let wv = w?;
        let mut terms: Vec<(usize, f64)> =
            (0..STATS).filter(|&s| wv[s] > 0.0).map(|s| (s, wv[s] / score_scale)).collect();
        for &(a, c) in extra {
            match terms.iter_mut().find(|(s, _)| *s == a) {
                Some((_, tc)) => *tc += c,
                None => terms.push((a, c)),
            }
        }
        Some(Direction { terms, floor_need: extra_need, with_score: true, score_offset })
    };
    // The PURE score direction, always: once the
    // heap is full, w·t ≥ score(t) ≥ floor is a necessary chain (caps only
    // ever LOWER the balanced score), so the dotted suffix maxima bound the
    // score plateau itself. Without it, a floor-less multi-axis run had NO
    // direction at all and fell back to the per-axis score bound — the
    // classic leak (best-ATK plus best-ACC counted independently per slot
    // kept a two-axis run proving for minutes after the last improvement).
    dirs.extend(with_score(&[], 0.0));
    if !floors.is_empty() {
        dirs.extend(with_score(&scaled_terms, scaled_need));
    }
    if floors.len() >= 3 {
        dirs.push(Direction {
            terms: scaled_terms.clone(),
            floor_need: scaled_need,
            with_score: false,
            score_offset: 0.0,
        });
    }
    if floors.len() >= 2 {
        for i in 0..floors.len() {
            for j in (i + 1)..floors.len() {
                if dirs.len() >= MAX_DIRS {
                    break;
                }
                let (fa, ma) = floors[i];
                let (fb, mb) = floors[j];
                dirs.push(Direction {
                    terms: vec![(fa, 1.0 / axis_scale[fa]), (fb, 1.0 / axis_scale[fb])],
                    floor_need: ma / axis_scale[fa] + mb / axis_scale[fb],
                    with_score: false,
                    score_offset: 0.0,
                });
            }
        }
        for &(f, m) in &floors {
            if dirs.len() >= MAX_DIRS {
                break;
            }
            dirs.extend(with_score(&[(f, 1.0 / axis_scale[f])], m / axis_scale[f]));
        }
    }
    dirs.truncate(MAX_DIRS);
    dirs
}

/// A worn piece list's REPORTED sheet: (totals, gear). Game-exact: `gear`
/// is the pure artifacts source (the game's CalcArtifactsBonus never
/// contains Lore of Steel) and the amplifier term rides the mastery source
/// with its own rounding; her own stat shares ([`ChampionCtx::coupling`])
/// read the whole pre-buff sheet, her grants' constants land after. The search's internal linear amplifier diverges
/// from this by at most ±0.5 point per percent axis (see
/// [`ChampionCtx::set_amplifier`]). The one assembly of a reported sheet —
/// a build's, a re-totalled one's.
pub fn reported_sheet(
    picked: &[&Piece],
    sets: &[SetDef],
    ctx: &ChampionCtx,
) -> ([f64; STATS], [f64; STATS]) {
    let gear = gear_bonus(picked, sets, &ctx.base, 1.0);
    let los = lore_of_steel_bonus(picked, sets, &ctx.base, ctx.los_amp);
    let mut totals = [0.0; STATS];
    for s in 0..STATS {
        totals[s] = ctx.base[s] + ctx.other[s] + gear[s] + los[s];
    }
    (ctx.sheet(totals), gear)
}

/// The candidates a small search looks at first: the best `top` of the
/// slot's order, plus the `per_floor` strongest on each floored axis.
fn top_and_per_floor(cands: &[Cand], top: usize, per_floor: usize, floors: &[usize]) -> Vec<usize> {
    let mut keep: Vec<usize> = (0..cands.len().min(top)).collect();
    for &a in floors {
        let mut by_axis: Vec<usize> = (0..cands.len()).collect();
        by_axis.sort_by(|&i, &j| cands[j].pot_unit[a].total_cmp(&cands[i].pot_unit[a]));
        for &i in by_axis.iter().take(per_floor) {
            if !keep.contains(&i) {
                keep.push(i);
            }
        }
    }
    keep
}

/// An incumbent's list as reported builds, best-first, each with the
/// solver's own tie keys.
fn ranked_builds(
    ranked: Vec<Ranked>,
    pool: &[Piece],
    fixed: &[Piece],
    sets: &[SetDef],
    ctx: &ChampionCtx,
    st: &Settings,
) -> Vec<Build> {
    ranked
        .into_iter()
        .map(|r| {
            let mut b = build_from(&r.picks, r.score, pool, fixed, sets, ctx, st);
            b.keys = r.keys;
            b
        })
        .collect()
}

/// Whether two builds wear the same pieces in the same state — the id alone
/// is not the piece: theorycraft lists one artifact several times under its
/// own id (ascension variants, upgrade shapes).
fn same_pieces(a: &Build, b: &Build) -> bool {
    a.piece_ids == b.piece_ids && a.ascends == b.ascends && a.shapes == b.shapes
}

/// One kept combination → a presentable Build (shared by the final ranking
/// and the interim `Progress::top` snapshots). Fixed (kept-slot) pieces are
/// part of every build: totals, gear, sets and ids all include them.
fn build_from(
    picks: &[usize],
    score: f64,
    pool: &[Piece],
    fixed: &[Piece],
    sets: &[SetDef],
    ctx: &ChampionCtx,
    st: &Settings,
) -> Build {
    let mut picked: Vec<&Piece> = picks.iter().map(|&i| &pool[i]).collect();
    picked.extend(fixed.iter());
    let (totals, gear) = reported_sheet(&picked, sets, ctx);
    // (slot, id, chosen ascension variant, chosen shape) per picked piece,
    // ordered by slot — so piece_ids, ascends and shapes stay aligned (a
    // theorycrafted variant carries its tags; the real state is None).
    let mut by_slot: Vec<(u8, i64, Option<String>, Option<PieceShape>)> =
        picked.iter().map(|p| (p.slot, p.id, p.ascend_variant.clone(), p.shape)).collect();
    by_slot.sort_by_key(|(slot, _, _, _)| *slot);
    let ids: Vec<i64> = by_slot.iter().map(|(_, id, _, _)| *id).collect();
    let ascends: Vec<Option<String>> = by_slot.iter().map(|(_, _, a, _)| a.clone()).collect();
    let shapes: Vec<Option<PieceShape>> = by_slot.into_iter().map(|(_, _, _, s)| s).collect();
    let damage = st.damage.as_ref().map(|d| {
        let (ig, amp) = d.mods_at(&worn_sets(&picked), &totals);
        d.value(&totals, ig, amp, &st.ehp)
    });
    Build {
        score,
        piece_ids: ids,
        ascends,
        shapes,
        totals,
        gear,
        sets: completed_sets(&picked, sets),
        damage,
        // The caller attaches the solver's own keys (`Ranked::keys`) — this
        // function only knows the sheet.
        keys: Vec::new(),
    }
}

/// Warm-start dive heuristic: a fixed linear direction, or the actual score
/// gain at the running sheet (survival — eHP's curvature makes any fixed λ
/// mis-rank candidates, which left the incumbent far below the optimum for
/// most of the search).
#[derive(Clone, Copy)]
enum DiveRule {
    Lambda([f64; STATS]),
    Score,
}

struct Search<'a> {
    pool: &'a [Piece],
    /// Kept-slot pieces — in every build, never branched over.
    fixed: &'a [Piece],
    sets: &'a [SetDef],
    ctx: &'a ChampionCtx,
    /// (slot id, candidates) in visit order — widest first, smallest
    /// innermost (see the sort in [`optimize`]). Borrowed: it is fixed once
    /// the search starts, and a parallel worker must not copy it.
    slots: &'a [(u8, Vec<Cand>)],
    /// Totals before any searched pick: champion sheet + fixed pieces +
    /// their set bonuses at the seeded counts.
    start: [f64; STATS],
    /// slot_suffix[d][s]: sum of per-slot per-axis eff maxima over slots d.. .
    slot_suffix: Arc<Vec<[f64; STATS]>>,
    /// cand_suffix[d][i][s]: per-axis eff max over slot d's candidates i.. .
    /// Shared (`Arc`), see `cover_pot` — candidates × 8 floats per slot,
    /// read-only after prep.
    cand_suffix: Arc<Vec<Vec<[f64; STATS]>>>,
    /// Same two tables over `pot` (amortized arm) and `pot_unit` (unit-jump
    /// arm) — the set-aware bounds.
    slot_suffix_pot: Arc<Vec<[f64; STATS]>>,
    cand_suffix_pot: Arc<Vec<Vec<[f64; STATS]>>>,
    slot_suffix_unit: Arc<Vec<[f64; STATS]>>,
    cand_suffix_unit: Arc<Vec<Vec<[f64; STATS]>>>,
    /// Slots still to fill from depth d (required-set feasibility).
    suffix_slots: Vec<u32>,
    /// Per required set (same order as `required_dense`): how many of the
    /// slots from depth d down can actually SUPPLY it. Sharper than
    /// `suffix_slots`, which counts every remaining slot as a supplier — see
    /// where it is built. Shared, never mutated during the walk.
    required_supply: Arc<Vec<Vec<u32>>>,
    /// (current candidate index, candidate count) per depth along the active
    /// path — everything left of the index is fully dispatched (explored or
    /// cut), which is what the coverage fraction folds up.
    frontier: Vec<(u32, u32)>,
    /// Dense set idx → delta of the TOTAL bonus when the count reaches n —
    /// the hot loop indexes arrays, never hashes.
    set_deltas: Vec<[[f64; STATS]; 10]>,
    /// Dense set idx → live worn count (seeded with the fixed pieces).
    counts: Vec<u32>,
    /// Dense set idx → the set's RAW points at a worn count
    /// ([`set_points_at`]) — what [`Search::gate_sheet`] sums into the Lore
    /// of Steel correction. Empty (the gate sheet is then the plain sheet)
    /// without Lore of Steel or without a live gate. Dominance stays sound
    /// on the corrected sheet: a set's points only grow with its count and
    /// the rounding is monotone, and the only count changes dominance makes
    /// are same-group swaps (counts equal, correction equal), an inert set
    /// (no points on a counted axis) or a benevolent one replacing an inert
    /// one (no points on a harming axis).
    los_pts: Vec<[[f64; STATS]; 10]>,
    /// The seed counts (fixed pieces only) — `sheet_of` and the whole
    /// polish/pair machinery assume `counts` sits at this base; the
    /// incumbent descent restores it around its mid-DFS use.
    seed_counts: Vec<u32>,
    /// (dense set idx, minimum count) — the required-set rules.
    required_dense: Vec<(usize, u32)>,
    /// Whether bucket 0 — "no set" — has to be TALLIED. Normally it doesn't:
    /// its delta row is all zeros, so the hot loop skips `set_idx == 0`
    /// entirely rather than pay for an increment nothing reads. A `(0, n)`
    /// rule reads it, though, so requiring setless pieces turns counting
    /// back on. Deltas stay skipped either way — there are none.
    count_no_set: bool,
    /// Every piece/set contribution is ≥ 0 (enables the max-exceeded cut).
    nonneg: bool,
    /// ub_by_remaining[k][s]: additional set gains reachable with k picks.
    ub_by_remaining: [[f64; STATS]; 10],
    /// Generic direction bounds (see [`Direction`]) — borrowed, see `slots`.
    dirs: &'a [Direction],
    /// [dir][depth][i]: suffix max over candidates i.. of λ·eff / λ·pot /
    /// λ·pot_unit. Shared (`Arc`), see `cover_pot`: three tables of
    /// directions × depth × candidates, read-only after prep.
    dir_cand_eff: Arc<Vec<Vec<Vec<f64>>>>,
    dir_cand_pot: Arc<Vec<Vec<Vec<f64>>>>,
    dir_cand_unit: Arc<Vec<Vec<Vec<f64>>>>,
    /// [dir][depth]: Σ of later slots' per-slot dotted maxima (index n = 0).
    dir_slot_eff: Vec<Vec<f64>>,
    dir_slot_pot: Vec<Vec<f64>>,
    dir_slot_unit: Vec<Vec<f64>>,
    /// [dir][k]: λ · ub_by_remaining[k] (global set optimism, dotted).
    dir_ub: Vec<[f64; 10]>,
    /// [depth][dir]: λ·running (exact) and λ·running_amort along the active
    /// path — preallocated scratch, the hot loop never allocates. The
    /// AMORTIZED running (each picked set piece banks its amortized share
    /// immediately, so it is ≥ the exact total at every node) is what makes
    /// the amortized pot suffixes admissible mid-tree: a piece completing an
    /// already-started pair truly adds the whole bonus, but its missing half
    /// was banked when the partial piece was picked.
    dir_running: Vec<Vec<f64>>,
    dir_running_amort: Vec<Vec<f64>>,
    /// Axes the (nonlinear, cap/eHP-aware) score bound needs optimism for.
    score_axes: Vec<usize>,
    /// max over candidates of w·pot — normalizes the score component inside
    /// mixed directions.
    score_scale: f64,
    /// Dense set idx → TOTAL ignore-DEF fraction at a worn count (damage
    /// runs; all-zero rows otherwise). Index 0 (no set) stays zero.
    ig_by_count: Vec<[f64; 10]>,
    /// Dense set idx → damage-multiplier DELTA at a worn count.
    amp_by_count: Vec<[f64; 10]>,
    /// Dense set idx → amortized PER-PIECE amp factor a (a^n ≥ 1+delta[n]
    /// at every count) — the multiplicative twin of `ig_amort_share`.
    amp_amort_share: Vec<f64>,
    /// amp_suffix[d]: Π over slots d.. of the best per-piece amp factor any
    /// candidate there carries — the depth-refined amp headroom (a CONSTANT
    /// root ceiling of ~1.6× killed every cut on plateau-separated damage
    /// scores; measured).
    amp_suffix: Vec<f64>,
    /// Root amp ceiling — for the static direction envelopes and warm-start
    /// steering only.
    amp_cap: f64,
    /// Dense set idx → AMORTIZED ignore-DEF share per worn piece
    /// (frac ÷ pieces-per-completion): Σ counts·share ≥ the exact granted
    /// fraction at every count, so it upper-bounds the running.
    ig_amort_share: Vec<f64>,
    /// ig_suffix[d]: Σ over slots d.. of the best amortized ignore-DEF
    /// share any candidate there can add — the depth-refined headroom that
    /// makes the mitigation ceiling tighten where most nodes live (deep).
    ig_suffix: Vec<f64>,
    /// cand_ig_sfx[d][i]: max amortized ignore-DEF share over slot d's
    /// candidates i.. — the candidate loop's refinement of `ig_suffix`'s
    /// slot-d term: past the slot's last grant-set candidate the mitigation
    /// ceiling drops to what the LATER slots alone can add (grant pieces
    /// rank late in stat order, so the node-level ceiling stayed maximally
    /// loose exactly where the loop should break).
    /// Shared (`Arc`), see `cover_pot`.
    cand_ig_sfx: Arc<Vec<Vec<f64>>>,
    /// cand_amp_sfx[d][i]: the multiplicative twin (amortized per-piece amp
    /// factors, suffix max over candidates i..). Shared, see `cover_pot`.
    cand_amp_sfx: Arc<Vec<Vec<f64>>>,
    /// cover_pot[d][i] / cover_unit[d][i]: Pareto COVER (≤ [`COVER_PTS`])
    /// of slot d's tail candidates i.. — per arm, every tail candidate's
    /// (pot, ig share, amp factor) is coordinate-wise ≤ some cover point,
    /// so "the joint frontier kills every cover point" proves the whole
    /// tail dead (the slot-restricted break's tightened optimistic child).
    ///
    /// SHARED (`Arc`), not cloned per worker: these are the fattest tables
    /// in the search (~candidates × [`COVER_PTS`] × 80 B, twice) and are
    /// read-only once prep is done. Deep-copying them per worker multiplied
    /// the parallel pass's memory footprint and cost measurable per-core
    /// throughput (see the BACKLOG's bandwidth note).
    cover_pot: Arc<Vec<Vec<Vec<CoverPt>>>>,
    cover_unit: Arc<Vec<Vec<Vec<CoverPt>>>>,
    /// Dense set indices with a nonzero ignore-DEF/amp ladder.
    grant_dense: Vec<usize>,
    /// Set while [`layers::walk`] opens a layer: a node alive at that depth is
    /// noted by its path instead of walked.
    collect: Option<(usize, Vec<layers::Path>)>,
    /// set_slot_avail[d][set_idx]: how many slots ≥ d stock ≥ 1 candidate
    /// of the set — the EXACT-arm ceiling's extension cap (an armor set
    /// cannot extend through accessory slots; the amortized bank kept
    /// charging its phantom shares there).
    set_slot_avail: Vec<Vec<u8>>,
    /// ig_reach[set_idx][n][e]: max over x ≤ e of the set's TOTAL
    /// ignore-DEF at worn count n+x (clamped at 9) — the exact-arm ceiling
    /// contribution of a set worn n times with ≤ e placeable extensions.
    ig_reach: Vec<[[f64; 10]; 10]>,
    /// The multiplicative twin over (1 + dmg_mul).
    amp_reach: Vec<[[f64; 10]; 10]>,
    /// The champion's own (non-gear) ignore-DEF fraction (damage runs).
    ig_own: f64,
    /// The damage gates' best case ([`DamageObjective::gate_ceiling`]) —
    /// folded into every ignore-DEF / amp CEILING; the exact `mods_of`
    /// turns each gate on from the sheet instead.
    ig_gate_hi: f64,
    amp_gate_hi: f64,
    /// The curved shares' joint completion bounds — unit and amortized
    /// attributions per scored curve (empty in balanced, or when the pool
    /// carries nothing on a curve's quantized axis). Borrowed, see `slots`.
    profiles: &'a [CurveProfile],
    /// Per profile per depth: frontier index that last beat the floor — the
    /// scan starts there (strong locality makes "no cut" O(1)).
    profile_hints: Vec<Vec<usize>>,
    /// Per depth, per dense set: one past the LAST candidate index of that
    /// set in the slot (0 = none) — the joint break's tail test for a
    /// required-set profile floor (see `profile_alive`).
    set_last: Arc<Vec<Vec<usize>>>,
    /// Per depth: direction that last killed a candidate there — checked
    /// first (kills cluster; the killer is usually the same handful of
    /// directions, and one hit skips the whole rest of the list).
    dir_hint: Vec<usize>,
    /// Per depth: consecutive direction sweeps without a break. Past a
    /// quiet threshold the sweep runs on every 8th candidate only (stride
    /// sampling — a delayed break costs a few extra descends, a dead
    /// region's sweeps cost gigaevals; measured: 13G dir evals
    /// at one depth with ~zero breaks). Any break re-arms every candidate.
    dir_quiet: Vec<u64>,
    /// Per depth: profile that last killed a node there — checked first
    /// (same clustering as `dir_hint`; the second arm otherwise pays its
    /// full scan on every node the first arm already cleared).
    prof_hint: Vec<usize>,
    /// Per depth: consecutive slot-restricted joint checks that found no
    /// break (see [`SFX_QUIET_AFTER`]).
    sfx_quiet: Vec<u64>,
    tie_mode: bool,
    /// pool idx → (depth, candidate idx) of the surviving candidate — the
    /// incumbent-descent bridge from a leaf's picks back to per-depth
    /// indices (u32::MAX = not a searched candidate).
    pool_ci: Vec<(u32, u32)>,
    st: &'a Settings,
    /// The shared top-N heap + pruning floor (see [`Incumbent`]). Borrowed,
    /// not owned: every worker of a parallel root split holds the SAME one,
    /// so their bounds cut against each other's finds.
    inc: &'a Incumbent,
    /// Set by any worker that is cancelled or hits its deadline — read by
    /// all of them, so one cancel stops the whole split.
    cancelled: &'a AtomicBool,
    evaluated: u64,
    checked: u64,
    visited: u64,
    /// Which walk this search is currently doing — stamped into every
    /// progress report (the driver flips it between waves and the
    /// exhaustive pass; nested mini-searches get overridden to `Seed` by
    /// the bridge in [`optimize_sub`]).
    phase: SearchPhase,
    stats: SearchStats,
}

/// A sheet's exact rating ([`Search::rate`]).
struct Rated {
    score: f64,
    /// Exact ignore-DEF and damage-amp (set grants + the gates on).
    ig: f64,
    amp: f64,
    /// The sheet its stat gates read ([`Search::gate_sheet`]).
    gates: [f64; STATS],
}

impl Search<'_> {
    /// The sheet a build's stat gates read: its GAME-EXACT sheet — the one
    /// [`build_from`] reports and `Build::damage` reads — not the search's
    /// linear one. The two differ only by Lore of Steel's rounding
    /// ([`los_correction`], a function of the worn counts alone), so the
    /// score reads the linear sheet everywhere else and only the on/off
    /// decision moves: a gate at its threshold is then on in the score
    /// exactly when it is on in the readout. Every bound takes the gates'
    /// best case (`DamageObjective::gate_ceiling`, the taken floor), so no
    /// bound reads this decision; [`settle_gates`] widens its range by
    /// [`los_divergence`], and dominance keeps holding (see
    /// [`Search::los_pts`]). The plain sheet without Lore of Steel or
    /// without a live gate.
    fn gate_sheet(&self, counts: &[u32], totals: &[f64; STATS]) -> [f64; STATS] {
        if self.los_pts.is_empty() {
            return *totals;
        }
        let mut pts = [0.0; STATS];
        for (row, &n) in self.los_pts.iter().zip(counts) {
            if n > 0 {
                let p = &row[(n as usize).min(9)];
                for s in 0..STATS {
                    pts[s] += p[s];
                }
            }
        }
        let fix = los_correction(&pts, self.ctx);
        let mut out = *totals;
        for s in 0..STATS {
            out[s] += fix[s];
        }
        out
    }

    /// A complete sheet's exact score with its (ignore-DEF, damage-amp):
    /// the worn counts' set grants, and the stat gates its
    /// [`Self::gate_sheet`] turns on.
    fn rate(&self, counts: &[u32], totals: &[f64; STATS]) -> Rated {
        let gates = self.gate_sheet(counts, totals);
        let (mut ig, mut amp) = self.mods_sets(counts);
        if let Some(d) = self.st.damage.as_ref().filter(|d| !d.gates.is_empty()) {
            let (gi, ga) = d.gate_mods(&gates);
            ig += gi;
            amp *= ga;
        }
        let score = score_gated(totals, &gates, self.st, ig, amp);
        Rated { score, ig, amp, gates }
    }

    /// [`Self::rate`]'s score alone.
    fn score_of(&self, counts: &[u32], totals: &[f64; STATS]) -> f64 {
        self.rate(counts, totals).score
    }

    /// The worn counts' set grants alone (on her own ignore-DEF).
    fn mods_sets(&self, counts: &[u32]) -> (f64, f64) {
        let mut ig = self.ig_own;
        let mut amp = 1.0;
        for (si, &n) in counts.iter().enumerate() {
            if n > 0 {
                let i = (n as usize).min(9);
                ig += self.ig_by_count[si][i];
                amp *= 1.0 + self.amp_by_count[si][i];
            }
        }
        (ig, amp)
    }

    /// The AMORTIZED running ignore-DEF (each worn ignore-DEF piece banks
    /// its share — ≥ the exact granted fraction at every count), the base
    /// every profile point's own share extends.
    fn ig_amort_now(&self) -> f64 {
        let mut ig = self.ig_own + self.ig_gate_hi;
        for (si, &n) in self.counts.iter().enumerate() {
            if n > 0 {
                ig += n as f64 * self.ig_amort_share[si];
            }
        }
        ig
    }

    /// Admissible set-amp ceiling at a node — the multiplicative twin of
    /// the ignore-DEF ceiling (`ig_amort_now() + ig_suffix[depth]`, which
    /// the dfs assembles inline from its hoisted parts): banked per-piece
    /// factors on the worn counts times the remaining slots' best factors.
    fn amp_ceiling(&self, depth: usize) -> f64 {
        let mut amp = self.amp_suffix[depth] * self.amp_gate_hi;
        for (si, &n) in self.counts.iter().enumerate() {
            if n > 0 {
                amp *= self.amp_amort_share[si].powi(n as i32);
            }
        }
        amp
    }

    /// Whether this run is stopping (any worker's cancel stops them all).
    fn is_cancelled(&self) -> bool {
        self.cancelled.load(AtomicOrdering::Relaxed)
    }

    /// Stops this run — every worker sees it on its next node.
    fn cancel(&self) {
        self.cancelled.store(true, AtomicOrdering::Relaxed);
    }

    /// A worker's own copy for the parallel root split: fresh PATH scratch,
    /// the same borrowed tables, the same shared incumbent and stop flag.
    ///
    /// Only the per-path state is deep-copied (counts/frontier/running
    /// dots/hints — vectors sized by depth and direction count). The tables
    /// that cost real memory are either borrowed (`slots`, `dirs`,
    /// `profiles`) or behind an `Arc` (the per-candidate suffix/cover
    /// tables), so a `.clone()` on them is a refcount bump and every worker
    /// reads ONE copy — which is what keeps the parallel pass off the
    /// memory bus. Counters and stats start at zero and are folded back
    /// when the worker finishes, so no two workers double-count a node.
    ///
    /// `counts` is cloned from `seed_counts`, NOT from the prototype's live
    /// `counts`: a fork happens between walks, where the prototype sits at
    /// the fixed-piece base, and a worker starts every root subtree from
    /// exactly that base.
    fn fork(&self) -> Search<'_> {
        Search {
            pool: self.pool,
            fixed: self.fixed,
            sets: self.sets,
            ctx: self.ctx,
            slots: self.slots,
            start: self.start,
            slot_suffix: self.slot_suffix.clone(),
            cand_suffix: self.cand_suffix.clone(),
            slot_suffix_pot: self.slot_suffix_pot.clone(),
            cand_suffix_pot: self.cand_suffix_pot.clone(),
            slot_suffix_unit: self.slot_suffix_unit.clone(),
            cand_suffix_unit: self.cand_suffix_unit.clone(),
            suffix_slots: self.suffix_slots.clone(),
            required_supply: self.required_supply.clone(),
            frontier: self.frontier.clone(),
            set_deltas: self.set_deltas.clone(),
            seed_counts: self.seed_counts.clone(),
            counts: self.seed_counts.clone(),
            los_pts: self.los_pts.clone(),
            count_no_set: self.count_no_set,
            required_dense: self.required_dense.clone(),
            nonneg: self.nonneg,
            ub_by_remaining: self.ub_by_remaining,
            dirs: self.dirs,
            dir_cand_eff: self.dir_cand_eff.clone(),
            dir_cand_pot: self.dir_cand_pot.clone(),
            dir_cand_unit: self.dir_cand_unit.clone(),
            dir_slot_eff: self.dir_slot_eff.clone(),
            dir_slot_pot: self.dir_slot_pot.clone(),
            dir_slot_unit: self.dir_slot_unit.clone(),
            dir_ub: self.dir_ub.clone(),
            dir_running: self.dir_running.clone(),
            dir_running_amort: self.dir_running_amort.clone(),
            score_axes: self.score_axes.clone(),
            score_scale: self.score_scale,
            ig_by_count: self.ig_by_count.clone(),
            amp_by_count: self.amp_by_count.clone(),
            amp_amort_share: self.amp_amort_share.clone(),
            amp_suffix: self.amp_suffix.clone(),
            amp_cap: self.amp_cap,
            ig_amort_share: self.ig_amort_share.clone(),
            ig_suffix: self.ig_suffix.clone(),
            cand_ig_sfx: self.cand_ig_sfx.clone(),
            cand_amp_sfx: self.cand_amp_sfx.clone(),
            cover_pot: self.cover_pot.clone(),
            cover_unit: self.cover_unit.clone(),
            grant_dense: self.grant_dense.clone(),
            collect: None,
            set_slot_avail: self.set_slot_avail.clone(),
            ig_reach: self.ig_reach.clone(),
            amp_reach: self.amp_reach.clone(),
            ig_own: self.ig_own,
            ig_gate_hi: self.ig_gate_hi,
            amp_gate_hi: self.amp_gate_hi,
            profiles: self.profiles,
            profile_hints: self.profile_hints.clone(),
            set_last: self.set_last.clone(),
            dir_hint: self.dir_hint.clone(),
            dir_quiet: self.dir_quiet.clone(),
            prof_hint: self.prof_hint.clone(),
            sfx_quiet: self.sfx_quiet.clone(),
            stats: SearchStats::new(self.profiles.len()),
            tie_mode: self.tie_mode,
            pool_ci: self.pool_ci.clone(),
            st: self.st,
            inc: self.inc,
            cancelled: self.cancelled,
            evaluated: 0,
            checked: 0,
            visited: 0,
            phase: self.phase,
        }
    }

    /// Walks ONE root candidate's subtree — the parallel split's unit of
    /// work. This is the body of `dfs`'s candidate loop for a single index
    /// `i` at depth 0: apply the pick (stat deltas, set count, the set's
    /// bonus delta), recurse, then undo it.
    ///
    /// The root's own node-entry bounds are deliberately NOT re-checked
    /// here: the root node is entered once per run, its feasibility/max-cap
    /// checks pass trivially at the fixed-piece base, and every bound that
    /// matters is re-evaluated at depth 1 on entry. What a sequential run
    /// would additionally get at the root is the candidate-loop BREAK — one
    /// dead candidate ending the slot. A parallel split cannot honor that
    /// (candidate i+1 may already be running on another core), so root
    /// candidates are each walked and cut at their own entry instead. That
    /// costs the root's break and nothing else: no branch is skipped that a
    /// sequential run would have explored, and none is explored that it
    /// would have proved dead — the bounds at depth 1 are the same bounds.
    /// Walk ONE work unit: the subtree under a fixed prefix of candidate
    /// indices (`prefix[d]` is the candidate taken at depth d). A one-element
    /// prefix is a whole root subtree; a two-element one is a root paired
    /// with a single depth-1 candidate, which is the finer unit the split
    /// actually needs (see [`split_prefixes`]).
    ///
    /// Returns false when the prefix is not walkable — an index past its
    /// slot, or a required-set rule the prefix already makes infeasible.
    fn unit_subtree(
        &mut self,
        prefix: &[usize],
        running: [f64; STATS],
        running_amort: [f64; STATS],
        picks: &mut Vec<usize>,
        on_progress: &mut dyn FnMut(Progress<'_>) -> bool,
    ) -> bool {
        let mut next = running;
        let mut next_amort = running_amort;
        // Sets banked by the prefix, unwound in reverse on the way out.
        // Inline, never heap: this runs once per work UNIT and there are
        // thousands of them, so a Vec here is a per-unit allocation on the
        // pass's outermost loop (measured ~6% at 8 threads on titus).
        // `MAX_SPLIT_DEPTH` bounds the prefix, so the array always fits.
        let mut banked = [usize::MAX; MAX_SPLIT_DEPTH];
        let mut nbanked = 0usize;
        let mut ok = true;
        for (d, &i) in prefix.iter().enumerate() {
            let m = self.slots[d].1.len();
            if i >= m {
                ok = false;
                break;
            }
            // Coverage inside this unit reads the frontier, so point every
            // prefix depth at the candidate being walked.
            self.frontier[d] = (i as u32, m as u32);
            let (pool_idx, si, eff, pot) = {
                let c = &self.slots[d].1[i];
                (c.pool_idx, c.set_idx, c.eff, c.pot)
            };
            for s in 0..STATS {
                next[s] += eff[s];
                next_amort[s] += pot[s];
            }
            if si != 0 {
                self.counts[si] += 1;
                let dl = &self.set_deltas[si][(self.counts[si] as usize).min(9)];
                for s in 0..STATS {
                    next[s] += dl[s];
                }
                banked[nbanked] = si;
                nbanked += 1;
            } else if self.count_no_set {
                self.counts[0] += 1;
                banked[nbanked] = 0;
                nbanked += 1;
            } else {
                banked[nbanked] = usize::MAX; // nothing counted for this depth
                nbanked += 1;
            }
            picks.push(pool_idx);
        }
        if ok {
            self.dfs(prefix.len(), next, next_amort, picks, on_progress, u32::MAX);
        }
        for si in banked[..nbanked].iter().rev() {
            picks.pop();
            if *si != usize::MAX {
                self.counts[*si] -= 1;
            }
        }
        ok
    }

    /// Share of the root space settled, folded along the active path: at each
    /// ancestor depth, candidates left of the current index are done, and one
    /// candidate at depth d spans 1/(m_0·…·m_{d−1}) of the whole space.
    fn coverage(&self, depth: usize) -> f64 {
        let mut frac = 0.0;
        let mut scale = 1.0;
        for d in 0..depth.min(self.frontier.len()) {
            let (i, m) = self.frontier[d];
            if m == 0 {
                break;
            }
            frac += scale * (i as f64 / m as f64);
            scale /= m as f64;
        }
        frac
    }

    /// The current top builds (incumbent snapshot, already best-first).
    fn top_builds(&self) -> Vec<Build> {
        ranked_builds(self.inc.snapshot(), self.pool, self.fixed, self.sets, self.ctx, self.st)
    }

    /// Offers a complete sheet to the top-N list (`ig` = the sheet's exact
    /// ignore-DEF, for damage tie keys). Accepted offers first scan the
    /// live list for the same combo — the warm start, the discrepancy
    /// waves and the exhaustive pass all re-visit combos, and a re-offer
    /// competes against the WORST kept build, not its own copy. The scan
    /// blocks LIVE duplicates only: an evicted combo lost to a better
    /// ranking under the zone edge of its moment, and under a tolerance a
    /// later, higher anchor can invalidate that verdict — the raw-best is
    /// re-instated by the incumbent's shadow slot; the rest is the
    /// bounded-memory residual documented at [`Settings::tie_tolerance`].
    /// Costs ≤ top-N compares, and only on the accept path.
    /// Returns true when the offer RAISED the best score — the leaf path's
    /// trigger for the incumbent descent.
    fn offer(&mut self, r: &Rated, totals: &[f64; STATS], picks: &[usize]) -> bool {
        let tie_mode = self.tie_mode;
        let st = self.st;
        // Tie keys cost real math and are only ever read on the accept path,
        // so they are computed lazily INSIDE the lock's decision.
        self.inc.offer(
            r.score,
            || if tie_mode { tie_keys(totals, &r.gates, st, r.ig, r.amp) } else { Vec::new() },
            picks,
        )
    }

    /// One greedy dive: root slot takes its `root_rank`-th candidate (for
    /// variety), deeper slots the best ACTUAL incremental gain under the
    /// rule (set deltas included) among candidates that keep every min
    /// floor REACHABLE (floor-blind greed left the strong incumbent
    /// hundreds of seconds out on floored damage runs — measured;
    /// with no candidate feasible the filter stands down and
    /// the final min/max check rejects). Feasible completions seed the heap
    /// so the score floor cuts from the first searched node.
    fn dive(&mut self, rule: &DiveRule, root_rank: usize) -> Option<Vec<usize>> {
        let n = self.slots.len();
        let floors: Vec<(usize, f64)> =
            (0..STATS).filter_map(|s| self.st.rules[s].min.map(|m| (s, m))).collect();
        let mut counts = self.counts.clone();
        let mut running = self.start;
        let mut picks = Vec::with_capacity(n);
        for depth in 0..n {
            let cands = &self.slots[depth].1;
            if cands.is_empty() {
                return None;
            }
            // A pick keeps a floor reachable when the pick itself plus the
            // remaining slots' set-aware maxima can still lift it over min.
            let reachable = |c: &Cand| {
                floors.iter().all(|&(a, m)| {
                    running[a] + c.pot_unit[a] + self.slot_suffix_unit[depth + 1][a]
                        >= m - FLOOR_EPS
                })
            };
            let any_reachable = !floors.is_empty() && cands.iter().any(reachable);
            let allowed = |c: &Cand| !any_reachable || reachable(c);
            let choose = if depth == 0 {
                root_rank.min(cands.len() - 1)
            } else {
                let mut best_i = 0;
                let mut best_g = f64::MIN;
                for (i, c) in cands.iter().enumerate() {
                    if !allowed(c) {
                        continue;
                    }
                    let g = match rule {
                        DiveRule::Lambda(lambda) => {
                            let mut g = 0.0;
                            for s in 0..STATS {
                                g += lambda[s] * c.eff[s];
                            }
                            if c.set_idx != 0 {
                                let d = &self.set_deltas[c.set_idx]
                                    [((counts[c.set_idx] + 1) as usize).min(9)];
                                for s in 0..STATS {
                                    g += lambda[s] * d[s];
                                }
                            }
                            g
                        }
                        // The true objective at the running sheet — a fixed
                        // λ mis-ranks candidates under eHP's curvature.
                        DiveRule::Score => {
                            let mut t = running;
                            for s in 0..STATS {
                                t[s] += c.eff[s];
                            }
                            let mut next_counts = counts.clone();
                            if c.set_idx != 0 {
                                next_counts[c.set_idx] += 1;
                                let n = (next_counts[c.set_idx] as usize).min(9);
                                let d = &self.set_deltas[c.set_idx][n];
                                for s in 0..STATS {
                                    t[s] += d[s];
                                }
                            } else if self.count_no_set {
                                next_counts[0] += 1; // no deltas — the tally is the point
                            }
                            self.score_of(&next_counts, &t)
                        }
                    };
                    if g > best_g {
                        best_g = g;
                        best_i = i;
                    }
                }
                best_i
            };
            let c = &cands[choose];
            for s in 0..STATS {
                running[s] += c.eff[s];
            }
            if c.set_idx != 0 {
                counts[c.set_idx] += 1;
                let d = &self.set_deltas[c.set_idx][(counts[c.set_idx] as usize).min(9)];
                for s in 0..STATS {
                    running[s] += d[s];
                }
            } else if self.count_no_set {
                counts[0] += 1; // no deltas — the tally is the point
            }
            picks.push(choose);
        }
        // Greedy completions are only the STARTING point — the polish pass
        // repairs floor/required-set deficits and hill-climbs the score, so
        // the heap opens with a near-optimal incumbent (floored damage runs
        // spent hundreds of seconds finding one otherwise, and every
        // with_score/profile cut idled against a weak floor meanwhile).
        self.polish(picks)
    }

    /// Exact sheet of a complete per-depth pick vector (same semantics as a
    /// DFS leaf: linear amplifier, incremental set deltas above the fixed
    /// seed counts) + the dense worn counts.
    fn sheet_of(&self, idx: &[usize]) -> ([f64; STATS], Vec<u32>) {
        let mut totals = self.start;
        let mut counts = self.counts.clone();
        for (d, &ci) in idx.iter().enumerate() {
            let c = &self.slots[d].1[ci];
            for s in 0..STATS {
                totals[s] += c.eff[s];
            }
            if c.set_idx != 0 || self.count_no_set {
                counts[c.set_idx] += 1;
            }
        }
        for (si, &cnt) in counts.iter().enumerate() {
            for n in (self.counts[si] + 1)..=cnt {
                let d = &self.set_deltas[si][(n as usize).min(9)];
                for s in 0..STATS {
                    totals[s] += d[s];
                }
            }
        }
        (totals, counts)
    }

    /// How far a sheet is from legality: relative min-floor shortfalls,
    /// relative max-ceiling overshoots, and required-set piece deficits.
    fn legality_deficit(&self, t: &[f64; STATS], counts: &[u32]) -> f64 {
        let mut d = 0.0;
        for s in 0..STATS {
            if let Some(m) = self.st.rules[s].min {
                if t[s] < m - FLOOR_EPS {
                    d += (m - t[s]) / m.abs().max(1e-9);
                }
            }
            if let Some(m) = self.st.rules[s].max {
                if t[s] > m + FLOOR_EPS {
                    d += (t[s] - m) / m.abs().max(1e-9);
                }
            }
        }
        for &(si, need) in &self.required_dense {
            d += need.saturating_sub(counts[si]) as f64;
        }
        d
    }

    /// Legality-checked offer of a complete pick vector — the shared tail
    /// of every warm-start path (polish, neighborhood fill). Returns the
    /// exact score when the build is legal (whether or not it was new).
    fn offer_idx(&mut self, idx: &[usize]) -> Option<f64> {
        let (totals, counts) = self.sheet_of(idx);
        if self.legality_deficit(&totals, &counts) > 0.0 || !within_min_max(&totals, self.st) {
            return None;
        }
        let picks: Vec<usize> =
            idx.iter().enumerate().map(|(d, &ci)| self.slots[d].1[ci].pool_idx).collect();
        let r = self.rate(&counts, &totals);
        self.offer(&r, &totals, &picks);
        Some(r.score)
    }

    /// Hill-climb polish of a completed dive (per-depth candidate indices):
    /// per-slot swaps, first driving the legality deficit to zero, then
    /// improving the score; a legal result seeds the top-N heap and is
    /// returned for further descent.
    fn polish(&mut self, mut idx: Vec<usize>) -> Option<Vec<usize>> {
        let n = self.slots.len();
        if idx.len() != n {
            return None;
        }
        let (mut totals, mut counts) = self.sheet_of(&idx);
        let mut cur =
            { (self.legality_deficit(&totals, &counts), -self.score_of(&counts, &totals)) };
        for _pass in 0..8 {
            let mut improved = false;
            for d in 0..n {
                let keep = idx[d];
                let mut best = (keep, cur, totals, counts.clone());
                for ci in 0..self.slots[d].1.len() {
                    if ci == keep {
                        continue;
                    }
                    idx[d] = ci;
                    let (t, c) = self.sheet_of(&idx);
                    let key = (self.legality_deficit(&t, &c), -self.score_of(&c, &t));
                    if key < best.1 {
                        best = (ci, key, t, c);
                    }
                }
                idx[d] = best.0;
                if best.0 != keep {
                    improved = true;
                    cur = best.1;
                    totals = best.2;
                    counts = best.3;
                }
            }
            if !improved {
                break;
            }
        }
        if cur.0 > 0.0 {
            return None;
        }
        if !self.required_dense.iter().all(|&(si, need)| counts[si] >= need) {
            return None;
        }
        self.offer_idx(&idx)?;
        Some(idx)
    }

    /// Per-slot candidate shortlist for the PAIR neighborhood: the head of
    /// the slot's own (score-potential) order plus the top donors per floor
    /// axis — floor donors rank low in score order yet are exactly what a
    /// pair move must reach for.
    fn pair_shortlists(&self) -> Vec<Vec<usize>> {
        const K: usize = 24;
        const PER_FLOOR: usize = 8;
        let floors: Vec<usize> = (0..STATS).filter(|&s| self.st.rules[s].min.is_some()).collect();
        self.slots
            .iter()
            .map(|(_, cands)| top_and_per_floor(cands, K, PER_FLOOR, &floors))
            .collect()
    }

    /// One best-improvement PAIR move over the shortlists — single swaps
    /// cannot bridge floor-coupled slots (the boots that break SPD only pay
    /// off with the gloves that restore C.RATE; polish rejects each half on
    /// its own), the pair neighborhood can. Returns the improved pick
    /// vector, or None at a pair-local optimum.
    fn pair_improve(&self, idx: &[usize], shortlists: &[Vec<usize>]) -> Option<Vec<usize>> {
        let n = self.slots.len();
        let (t, c) = self.sheet_of(idx);
        let mut best = (self.legality_deficit(&t, &c), -self.score_of(&c, &t));
        let mut out = None;
        let mut cand = idx.to_vec();
        for d1 in 0..n {
            for d2 in (d1 + 1)..n {
                for &c1 in &shortlists[d1] {
                    cand[d1] = c1;
                    for &c2 in &shortlists[d2] {
                        if c1 == idx[d1] && c2 == idx[d2] {
                            continue;
                        }
                        cand[d2] = c2;
                        let (t, cc) = self.sheet_of(&cand);
                        let key = (self.legality_deficit(&t, &cc), -self.score_of(&cc, &t));
                        if key < best {
                            best = key;
                            out = Some(cand.clone());
                        }
                    }
                    cand[d2] = idx[d2];
                }
                cand[d1] = idx[d1];
            }
        }
        out
    }

    /// Fill the top-N heap from a strong build's single-swap neighborhood:
    /// legal near-variants score close to the incumbent, so the heap's
    /// WORST kept score — the floor every bound cuts against — arms high
    /// from node one instead of drifting up over minutes.
    fn fill_heap_from(&mut self, idx: &[usize]) {
        let cap = self.st.top_n.max(1);
        let mut variants: Vec<(f64, Vec<usize>)> = Vec::new();
        for d in 0..self.slots.len() {
            for ci in 0..self.slots[d].1.len() {
                if ci == idx[d] {
                    continue;
                }
                let mut v = idx.to_vec();
                v[d] = ci;
                let (t, c) = self.sheet_of(&v);
                if self.legality_deficit(&t, &c) > 0.0 {
                    continue;
                }
                variants.push((self.score_of(&c, &t), v));
            }
        }
        variants.sort_by(|a, b| b.0.total_cmp(&a.0));
        for (_, v) in variants.into_iter().take(3 * cap) {
            self.offer_idx(&v);
        }
    }

    /// Beam completion: keeps the `width` most promising partial builds per
    /// depth, ranked by the score of their corner-optimistic completion,
    /// dropping states that lose a min floor's reachability. The best
    /// completions feed the polisher. Greedy dives get trapped exactly
    /// where floors couple slots (a better piece here breaks a floor
    /// another slot must then cover) — the beam carries enough parallel
    /// hypotheses to thread tight floors (measured: dive+polish
    /// seeded 15% under the double-floor optimum; every bound idled).
    fn beam(&mut self, width: usize) -> Vec<Vec<usize>> {
        let n = self.slots.len();
        if n == 0 {
            return Vec::new();
        }
        struct State {
            idx: Vec<usize>,
            running: [f64; STATS],
            counts: Vec<u32>,
        }
        let floors: Vec<(usize, f64)> =
            (0..STATS).filter_map(|s| self.st.rules[s].min.map(|m| (s, m))).collect();
        let mut states = vec![State {
            idx: Vec::with_capacity(n),
            running: self.start,
            counts: self.counts.clone(),
        }];
        for depth in 0..n {
            let mut next: Vec<(f64, State)> = Vec::with_capacity(states.len() * 8);
            for state in &states {
                for (ci, c) in self.slots[depth].1.iter().enumerate() {
                    let mut running = state.running;
                    for s in 0..STATS {
                        running[s] += c.eff[s];
                    }
                    let mut counts = state.counts.clone();
                    if c.set_idx != 0 {
                        counts[c.set_idx] += 1;
                        let d = &self.set_deltas[c.set_idx][(counts[c.set_idx] as usize).min(9)];
                        for s in 0..STATS {
                            running[s] += d[s];
                        }
                    } else if self.count_no_set {
                        counts[0] += 1; // no deltas — the tally is the point
                    }
                    if !floors.iter().all(|&(a, m)| {
                        running[a] + self.slot_suffix_unit[depth + 1][a] >= m - FLOOR_EPS
                    }) {
                        continue;
                    }
                    let mut opt = running;
                    for s in 0..STATS {
                        opt[s] += self.slot_suffix_unit[depth + 1][s];
                    }
                    let key = {
                        // A beam KEY (ordering only): the set grants, the
                        // suffix's ignore-DEF and the run's amp ceiling —
                        // which already holds the gates' best case.
                        let (ig, amp) = self.mods_sets(&counts);
                        score(&opt, self.st, ig + self.ig_suffix[depth + 1], amp * self.amp_cap)
                    };
                    let mut idx = state.idx.clone();
                    idx.push(ci);
                    next.push((key, State { idx, running, counts }));
                }
            }
            next.sort_by(|a, b| b.0.total_cmp(&a.0));
            if floors.is_empty() {
                next.truncate(width);
            } else {
                // STRATIFY by floor progress: pure score-optimism starves
                // floor-heavy hypotheses (per-axis max suffixes keep
                // reachability non-binding until the last slots — the beam
                // then degenerates into the greedy dive it was meant to
                // beat). Each progress level keeps its own best states, so
                // floor-first and score-first lineages both reach the end.
                const LEVELS: usize = 8;
                let progress = |s: &State| -> usize {
                    let p: f64 =
                        floors.iter().map(|&(a, m)| (s.running[a] / m.max(1e-9)).min(1.0)).sum();
                    (((p / floors.len() as f64) * (LEVELS - 1) as f64) as usize).min(LEVELS - 1)
                };
                let per = (width / LEVELS).max(4);
                let mut kept: Vec<(f64, State)> = Vec::with_capacity(width);
                let mut level_counts = [0usize; LEVELS];
                for (key, s) in next {
                    let l = progress(&s);
                    if level_counts[l] < per {
                        level_counts[l] += 1;
                        kept.push((key, s));
                    }
                }
                next = kept;
            }
            states = next.into_iter().map(|(_, s)| s).collect();
            if states.is_empty() {
                return Vec::new(); // no floor-reachable continuation at all
            }
        }
        // The best completions BY EXACT SCORE are polish starting points —
        // different beam survivors polish into different local shapes. Rank
        // legal finishers ahead of floor-breakers (a legal build seeds the
        // heap directly; a broken one must first be repaired), and polish
        // enough of them to FILL the top-N heap — bounds cut against the
        // heap's worst kept score, so a half-empty heap arms nothing.
        let mut done: Vec<(f64, f64, Vec<usize>)> = states
            .into_iter()
            .map(|s| {
                (
                    self.legality_deficit(&s.running, &s.counts),
                    self.score_of(&s.counts, &s.running),
                    s.idx,
                )
            })
            .collect();
        done.sort_by(|a, b| a.0.total_cmp(&b.0).then(b.1.total_cmp(&a.1)));
        let starts = (3 * self.st.top_n.max(1)).clamp(8, 48);
        done.into_iter().take(starts).filter_map(|(_, _, idx)| self.polish(idx)).collect()
    }

    /// Greedy dives along the given rules with root-slot variety —
    /// roughly 2×top-N attempts spread over the rule list.
    /// `keep` is polled between the warm start's work units (beam, each
    /// dive rule, each descent candidate) — the dives/beam/pair machinery
    /// runs seconds on hard configs with no dfs callback, and a cancel
    /// must not wait it out. Returning false sets
    /// `cancelled`; the heap keeps whatever was already offered.
    fn warm_start(&mut self, rules: &[DiveRule], keep: &mut dyn FnMut() -> bool) {
        if rules.is_empty() || self.slots.is_empty() {
            return;
        }
        if !keep() {
            self.cancel();
            return;
        }
        // Floored runs get a wider beam: floors couple slots, and a thin
        // beam degenerates into the greedy dive (measured: the
        // double-floor damage case seeded 33% under the optimum with the
        // top-N heap not even FULL — every bound idled for minutes). The
        // beam is a one-off costing well under a second; the bounds it arms
        // save minutes.
        let floored = (0..STATS).any(|s| self.st.rules[s].min.is_some());
        let mut legal: Vec<Vec<usize>> = self.beam(if floored { 512 } else { 128 });
        let cap = self.st.top_n.max(1);
        let target = (2 * cap).clamp(4, 32);
        let per = (target / rules.len()).max(1);
        let root = self.slots[0].1.len();
        for rule in rules {
            if !keep() {
                self.cancel();
                return;
            }
            for r in 0..per.min(root) {
                legal.extend(self.dive(rule, r));
            }
        }
        // Pair-swap descent from the strongest polished builds (single
        // swaps can't bridge floor-coupled slots — polish alone stalled 33%
        // under the double-floor optimum), then fill
        // the top-N heap from the best build's swap neighborhood so every
        // bound cuts against a strong floor from node one.
        let exact = |s: &Self, idx: &[usize]| -> f64 {
            let (t, c) = s.sheet_of(idx);
            s.score_of(&c, &t)
        };
        let mut ranked: Vec<(f64, Vec<usize>)> =
            legal.into_iter().map(|idx| (exact(self, &idx), idx)).collect();
        ranked.sort_by(|a, b| b.0.total_cmp(&a.0));
        ranked.dedup_by(|a, b| a.1 == b.1);
        let shortlists = self.pair_shortlists();
        let mut best: Option<(f64, Vec<usize>)> = None;
        for (_, mut cur) in ranked.into_iter().take(5) {
            if !keep() {
                self.cancel();
                return;
            }
            for _round in 0..6 {
                let Some(imp) = self.pair_improve(&cur, &shortlists) else { break };
                match self.polish(imp) {
                    Some(p) => cur = p,
                    None => break,
                }
            }
            let sc = exact(self, &cur);
            if best.as_ref().is_none_or(|(b, _)| sc > *b) {
                best = Some((sc, cur));
            }
        }
        if let Some((_, b)) = best {
            self.fill_heap_from(&b);
        }
    }

    /// One profile's joint completion check against the `fdepth` frontier
    /// for an ADMISSIBLE running sheet `run` — the node's own running at
    /// entry, or the candidate loop's slot-restricted optimistic child
    /// (running + per-axis suffix maxima over candidates i.. of the current
    /// slot). Returns false when no completion class can lift `run` over
    /// `thr` (the caller prunes). `lin_cover` carries the OTHER curved
    /// share's corner value (both-curves runs; 0 otherwise); the ig/amp
    /// parameters are the sheet's banked values and ceilings, each an upper
    /// bound on every completion the caller's sheet stands for. Scan
    /// traffic is charged to `dstat`.
    #[allow(clippy::too_many_arguments)]
    fn profile_alive(
        &mut self,
        pi: usize,
        fdepth: usize,
        dstat: usize,
        run: &[f64; STATS],
        lin_cover: f64,
        ig_amort: f64,
        amp_banked: f64,
        m_cap: f64,
        amp_node: f64,
        // Dilution-factor ceiling at the node's EXACT running HP (1.0
        // without a flat shield) — completions only add HP, so the factor
        // only shrinks below this; multiplied into the damage arms like
        // the mitigation ceiling. Callers pass their node's value even for
        // child sheets (a child's HP ≥ the node's → still admissible).
        dil_node: f64,
        // Anomalous damage-taken DENOMINATOR ceiling at the node's
        // optimistic reach (1.0 with no fold) — the eHP mirror of
        // `dil_node`: completions only ADD taken bonuses, so the
        // denominator only shrinks toward this, and dividing the eHP arms
        // by it can never undercount them.
        taken_node: f64,
        thr: f64,
        // The joint break's (depth, candidate index): its child stands for
        // EVERY candidate from that index on, so a required-set count
        // credits one more piece when the slot's tail still holds the set.
        // None at a node's own entry check, where `counts` is the path.
        tail: Option<(usize, usize)>,
    ) -> bool {
        let p = &self.profiles[pi];
        // Each folded floor's running value (see [`floor_pot`]).
        let mut fl_run = [0.0f64; PROFILE_FLOORS];
        for (k, &(axis, _)) in p.floor_axes.iter().enumerate() {
            fl_run[k] = match floor_set(axis) {
                None => run[axis],
                Some(si) => {
                    let more = tail.is_some_and(|(d, i)| self.set_last[d][si] > i);
                    f64::from(self.counts[si] + u32::from(more))
                }
            };
        }
        // The ceiling (`m_cap`, ≥ every point's true factor since a class's
        // shares never exceed the depth suffix) gates a CHEAP first pass;
        // the exact per-point exp() only runs to confirm a survivor — the
        // always-exact variant priced every scanned point at an exp() and
        // dragged checks to ~1M/s (20× under the balanced rate).
        let dmg_through =
            |ig: f64| self.st.damage.as_ref().map_or(1.0, |d| d.through(ig, &self.st.ehp));
        // The running linear share (weighted stats capped) plus the other
        // curved share's corner; the remaining picks' linear gains ride the
        // profile points, charged jointly with their gain/curve pots.
        let mut lin_run = lin_cover;
        for s in 0..STATS {
            let wgt = self.st.rules[s].weight;
            if wgt <= 0.0 {
                continue;
            }
            let mut v = run[s];
            if let Some(c) = self.st.rules[s].cap {
                v = v.min(c);
            }
            lin_run += wgt * v / self.st.potentials[s].max(1e-9);
        }
        // The rider is additive and outside every factor of the hit, so it is
        // a linear share like a weighted stat; the points carry its gains.
        if let (ProfileKind::Damage { wm, .. }, Some(r)) =
            (&p.kind, self.st.damage.as_ref().and_then(|d| d.rider))
        {
            lin_run += wm * r.at(run).max(0.0);
        }
        // Per-kind run constants, hoisted out of the frontier scan.
        let (gain_run, curve_run) = match &p.kind {
            ProfileKind::Ehp { rate, .. } => (run[HP], (-rate * run[DEF]).exp()),
            ProfileKind::Damage { c0, coeff, cd_delta, .. } => {
                let mut l = *c0;
                for s in 0..STATS {
                    if coeff[s] > 0.0 {
                        l += coeff[s] * run[s];
                    }
                }
                (l, (run[CD] + cd_delta).max(0.0))
            }
        };
        // The gain total as the curve multiplies it. A square is convex and
        // rising, so the hull points the DP keeps still hold its maximum; the
        // hair on top covers its rounding.
        let square = match &p.kind {
            ProfileKind::Damage { square, .. } => *square,
            ProfileKind::Ehp { .. } => None,
        };
        let lift = |m: f64| square.map_or(m, |c| m.max(0.0).powi(2) * (1.0 + 1e-12) + c);
        // O(1) frontier gate first: per-coordinate maxima over EVERY run's
        // points at the top bucket — fails ⇒ no completion class at any
        // bucket can lift this sheet over the floor (or a folded min
        // floor), so it dies without scanning a single run. Kills are the
        // common case; this is their fast path.
        {
            let (fg, b_end) = &p.fgate[fdepth];
            let is_damage = matches!(&p.kind, ProfileKind::Damage { .. });
            let g_end = match &p.kind {
                ProfileKind::Ehp { max_mitigation, edge_decay, we_scale, .. } => {
                    let mit = max_mitigation * (1.0 - curve_run * edge_decay[*b_end as usize]);
                    we_scale / (1.0 - mit).max(1e-9)
                }
                ProfileKind::Damage { wm, kappa, delta, .. } => {
                    wm * amp_node * dil_node * (1.0 + kappa * (curve_run + *b_end as f64 * delta))
                }
            };
            // eHP's arms carry the taken ceiling the way damage's carry the
            // mitigation ceiling — dividing by the smallest denominator the
            // node can reach keeps the arm an over-estimate.
            let m0 = if is_damage { m_cap } else { 1.0 / taken_node };
            let mut dead = false;
            for (k, &(_, min)) in p.floor_axes.iter().enumerate() {
                if fl_run[k] + fg.floors[k] < min - FLOOR_EPS {
                    dead = true;
                    break;
                }
            }
            if dead || lin_run + fg.lin + lift(gain_run + fg.gain) * g_end * m0 <= thr {
                return false;
            }
        }
        // The 2D frontier indexes straight at the sheet's remaining
        // constraint deficit: only completion classes that can still cover
        // it count toward the bound.
        if let Some((caxis, cmin, delta2)) = p.cfloor {
            let need = (cmin - run[caxis]).max(0.0);
            // Floor-rounded: optimistic level, never excludes a feasible
            // class.
            let k_req = ((need / delta2) as usize).min(p.cfloor_levels);
            let front = &p.frontier2[fdepth];
            let start = self.profile_hints[pi][fdepth].min(front.len().saturating_sub(1));
            'runs2: for step in 0..front.len() {
                let i = (start + step) % front.len();
                self.stats.profile_runs[pi][dstat] += 1;
                let (b, per_k, gates) = &front[i];
                let g = match &p.kind {
                    ProfileKind::Ehp { .. } => unreachable!("2D is damage-only"),
                    ProfileKind::Damage { wm, kappa, delta, .. } => {
                        wm * amp_node * dil_node * (1.0 + kappa * (curve_run + *b as f64 * delta))
                    }
                };
                // O(1) run gate: per-coordinate maxima — gate fails ⇒ every
                // point in the run fails (2D is damage-only, so the ceiling
                // pass uses m_cap).
                let gate = &gates[k_req];
                for (k, &(_, min)) in p.floor_axes.iter().enumerate() {
                    if fl_run[k] + gate.floors[k] < min - FLOOR_EPS {
                        continue 'runs2;
                    }
                }
                if lin_run + gate.lin + lift(gain_run + gate.gain) * g * m_cap <= thr {
                    continue 'runs2;
                }
                'points2: for &(gain, extra, pamp, lin, floors) in &per_k[k_req] {
                    self.stats.profile_points[pi][dstat] += 1;
                    // Sorted by this count: every later point owes as much.
                    if let Some(kr) = p.req_k {
                        if fl_run[kr] + floors[kr] < p.floor_axes[kr].1 - FLOOR_EPS {
                            break 'points2;
                        }
                    }
                    for (k, &(_, min)) in p.floor_axes.iter().enumerate() {
                        if fl_run[k] + floors[k] < min - FLOOR_EPS {
                            continue 'points2;
                        }
                    }
                    // g carries the NODE amp ceiling; the confirm pass
                    // swaps in this class's banked amp.
                    let curve_part = lift(gain_run + gain) * g;
                    if lin_run + lin + curve_part * m_cap <= thr {
                        continue 'points2;
                    }
                    let m_exact =
                        dmg_through(ig_amort + extra) * amp_banked * pamp / amp_node.max(1e-9);
                    if lin_run + lin + curve_part * m_exact <= thr {
                        continue 'points2;
                    }
                    self.profile_hints[pi][fdepth] = i;
                    return true;
                }
            }
            return false;
        }
        let front = &p.frontier[fdepth];
        let start = self.profile_hints[pi][fdepth].min(front.len().saturating_sub(1));
        let is_damage = matches!(&p.kind, ProfileKind::Damage { .. });
        // eHP's arms carry the taken ceiling (see the fgate pass above).
        let m0 = if is_damage { m_cap } else { 1.0 / taken_node };
        'runs: for step in 0..front.len() {
            let i = (start + step) % front.len();
            self.stats.profile_runs[pi][dstat] += 1;
            let (b, points, gate) = &front[i];
            // Everything but the per-point mitigation, per bucket.
            let g = match &p.kind {
                ProfileKind::Ehp { max_mitigation, edge_decay, we_scale, .. } => {
                    let mit = max_mitigation * (1.0 - curve_run * edge_decay[*b as usize]);
                    we_scale / (1.0 - mit).max(1e-9)
                }
                ProfileKind::Damage { wm, kappa, delta, .. } => {
                    wm * amp_node * dil_node * (1.0 + kappa * (curve_run + *b as f64 * delta))
                }
            };
            // O(1) run gate first: per-coordinate maxima — gate fails ⇒
            // every point fails, skip without scanning.
            for (k, &(_, min)) in p.floor_axes.iter().enumerate() {
                if fl_run[k] + gate.floors[k] < min - FLOOR_EPS {
                    continue 'runs;
                }
            }
            if lin_run + gate.lin + lift(gain_run + gate.gain) * g * m0 <= thr {
                continue 'runs;
            }
            'points: for &(gain, extra, pamp, lin, floors) in points {
                self.stats.profile_points[pi][dstat] += 1;
                // Sorted by this count: every later point owes as much.
                if let Some(kr) = p.req_k {
                    if fl_run[kr] + floors[kr] < p.floor_axes[kr].1 - FLOOR_EPS {
                        break 'points;
                    }
                }
                // A completion class that can't lift the running over a
                // folded min floor is infeasible — its score must not keep
                // the node alive.
                for (k, &(_, min)) in p.floor_axes.iter().enumerate() {
                    if fl_run[k] + floors[k] < min - FLOOR_EPS {
                        continue 'points;
                    }
                }
                // Cheap ceiling pass first (mitigation scales only the
                // curve term); failing it, the exact per-class factors
                // can't pass either.
                let curve_part = lift(gain_run + gain) * g;
                if lin_run + lin + curve_part * m0 <= thr {
                    continue 'points;
                }
                // Damage: confirm with the exact class factors — amortized
                // running ig/amp PLUS this class's own banked shares,
                // charged jointly (g carries the node amp ceiling; swap it
                // for the class value).
                if is_damage {
                    let m_exact =
                        dmg_through(ig_amort + extra) * amp_banked * pamp / amp_node.max(1e-9);
                    if lin_run + lin + curve_part * m_exact <= thr {
                        continue 'points;
                    }
                }
                self.profile_hints[pi][fdepth] = i;
                return true;
            }
        }
        false
    }

    /// Local descent around a NEW rank-1 the DFS just found: polish +
    /// pair-swap rounds, exactly the warm start's finisher, applied to
    /// every mid-run discovery. A dense plateau hides the incumbent's
    /// local optimum a few swaps away — the search otherwise only reaches
    /// it by exploration order, hundreds of seconds later (measured:
    /// 58261 at 18 s, its 59023 neighborhood only at 407 s),
    /// and every bound prunes against the weaker floor meanwhile.
    /// Improvements are rare; each descent costs milliseconds.
    fn improve_incumbent(&mut self, picks: &[usize]) {
        let n = self.slots.len();
        let mut idx = vec![usize::MAX; n];
        for &pi in picks {
            let (d, ci) = match self.pool_ci.get(pi) {
                Some(&(d, ci)) if d != u32::MAX => (d as usize, ci as usize),
                _ => return,
            };
            idx[d] = ci;
        }
        if idx.contains(&usize::MAX) {
            return;
        }
        // sheet_of (under polish/pair) builds sheets from the SEED counts —
        // mid-DFS, `counts` holds the active path's worn counts and must be
        // parked for the descent's duration.
        let path_counts = std::mem::replace(&mut self.counts, self.seed_counts.clone());
        let shortlists = self.pair_shortlists();
        let mut cur = self.polish(idx);
        for _round in 0..6 {
            let Some(c) = cur.as_ref() else { break };
            let Some(imp) = self.pair_improve(c, &shortlists) else { break };
            match self.polish(imp) {
                Some(p) => cur = Some(p),
                None => break,
            }
        }
        self.counts = path_counts;
    }

    /// Returns true when this node died AT ENTRY on a profile bound — the
    /// parent's candidate loop uses it as the trigger for its own
    /// slot-restricted joint check (a corpse means the loop has left the
    /// slot's carrying region; running the joint check on every candidate
    /// while children were still alive was measured as pure
    /// scan cost).
    /// `budget` is the remaining discrepancy allowance (see [`LDS_WAVES`]);
    /// `u32::MAX` = the unbounded exhaustive pass. A candidate at index i
    /// costs i, so a wave visits exactly the paths whose index sum fits.
    fn dfs(
        &mut self,
        depth: usize,
        running: [f64; STATS],
        running_amort: [f64; STATS],
        picks: &mut Vec<usize>,
        on_progress: &mut dyn FnMut(Progress<'_>) -> bool,
        budget: u32,
    ) -> bool {
        if self.is_cancelled() {
            return false;
        }
        self.visited += 1;
        if self.visited & 0x3FFF == 0 {
            let keep = on_progress(Progress {
                evaluated: self.evaluated,
                checked: self.checked,
                best: if self.inc.is_empty() { 0.0 } else { self.inc.best() },
                covered: self.coverage(depth),
                phase: self.phase,
                top: &|| self.top_builds(),
            });
            if !keep {
                self.cancel();
                return false;
            }
        }

        let dstat = depth.min(9);
        self.stats.nodes[dstat] += 1;

        // Required-set feasibility: enough placeable pieces left?
        let mut deficit: u32 = 0;
        for (r, &(si, need)) in self.required_dense.iter().enumerate() {
            let short = need.saturating_sub(self.counts[si]);
            // Per-set first: a set with no supplier left below is hopeless
            // however many slots remain, and that is the cut `suffix_slots`
            // cannot make (see `required_supply`).
            if short > self.required_supply[r][depth] {
                self.stats.kill_feasibility[dstat] += 1;
                return false;
            }
            deficit += short;
        }
        // Across all of them the slots still have to add up.
        if deficit > self.suffix_slots[depth] {
            self.stats.kill_feasibility[dstat] += 1;
            return false;
        }

        // A max ceiling already exceeded can never recover when every
        // remaining contribution is non-negative.
        if self.nonneg {
            for s in 0..STATS {
                if let Some(max) = self.st.rules[s].max {
                    if running[s] > max + FLOOR_EPS {
                        self.stats.kill_maxcap[dstat] += 1;
                        return false;
                    }
                }
            }
        }

        if depth == self.slots.len() {
            // `running` includes the incremental set deltas — it IS the sheet.
            self.evaluated += 1;
            if !within_min_max(&running, self.st) {
                self.stats.leaf_infeasible += 1;
                return false;
            }
            let r = self.rate(&self.counts, &running);
            // `offer` reports whether it RAISED the best score, decided under
            // the incumbent's lock — reading a `best` snapshot before and
            // after would race with the other workers' accepts.
            let raised = self.offer(&r, &running, &picks[..]);
            if raised && self.inc.floor().is_some() {
                self.improve_incumbent(&picks[..]);
            }
            return false;
        }

        let remaining = self.slots.len() - depth; // picks left, incl. this slot
        let k = remaining.min(9);

        // The joint curved-share bounds: when even the profile frontier
        // can't lift the composite score over the floor, the whole node
        // dies. This is the cut that gives pure survival — and pure damage —
        // balanced-like pruning: a curve's growth leaves the per-axis and
        // direction bounds several percent slack, far wider than the
        // plateaus they must separate.
        // Depth-refined ignore-DEF and set-amp ceilings for the damage
        // bounds at this node (root-loose, exact near the leaves — where
        // the nodes are). The banked parts (amortized running ig, worn-count
        // amp factors) are hoisted once per node; the candidate loop refines
        // the slot-d suffix term per candidate index.
        let damage_node = self.st.damage.as_ref().is_some_and(|d| d.weight > 0.0);
        let (ig_amort, amp_banked) = if damage_node {
            (self.ig_amort_now(), self.amp_ceiling(depth) / self.amp_suffix[depth].max(1e-9))
        } else {
            (0.0, 1.0)
        };
        let (mut ig_cap, mut amp_node) = if damage_node {
            (ig_amort + self.ig_suffix[depth], amp_banked * self.amp_suffix[depth])
        } else {
            (0.0, 1.0)
        };
        if damage_node {
            // EXACT-arm ceilings: worn ladder totals as they stand plus each
            // grant set's best reachable jump through slots that can still
            // supply it, extensions capped by the picks left. Beats the
            // amortized bank exactly where the bank pays phantom shares —
            // partially worn ladders whose slots are already behind us.
            let (mut ig_x, mut amp_x) = (self.ig_own + self.ig_gate_hi, self.amp_gate_hi);
            for &si in &self.grant_dense {
                let nw = (self.counts[si] as usize).min(9);
                let e = (self.set_slot_avail[depth][si] as usize).min(k);
                ig_x += self.ig_reach[si][nw][e];
                amp_x *= self.amp_reach[si][nw][e];
            }
            ig_cap = ig_cap.min(ig_x);
            amp_node = amp_node.min(amp_x);
        }
        // Mitigation ceiling at this node — one exp, shared by the profile
        // gates and (as the candidate-loop cache seed) the score bound.
        let m_cap = match &self.st.damage {
            Some(d) if d.weight > 0.0 => d.through(ig_cap, &self.st.ehp),
            _ => 1.0,
        };
        // Flat-shield dilution ceiling at the node's EXACT running HP —
        // multiplied into the profile arms only (the score bound computes
        // its own factor from opt[HP] inside value_at). Without the nonneg
        // guarantee HP could shrink below running → global ceiling instead.
        // The anomalous dealt factor rides the SAME parameter as its own
        // node ceiling (running + optimistic suffix on the folded axes —
        // those totals only grow, no set ever grants them): both are
        // multiplicative ceilings on the damage arms, so their product is
        // the joint ceiling.
        let dil_node = match &self.st.damage {
            Some(d) if d.weight > 0.0 => {
                let dil = d.dilution.map_or(1.0, |s| {
                    if self.nonneg {
                        1.0 + s.max(0.0) / running[HP].max(1.0)
                    } else {
                        1.0 + s.max(0.0)
                    }
                });
                let anom = d.dealt_ceiling(|s| {
                    running[s] + self.cand_suffix[depth][0][s] + self.slot_suffix[depth + 1][s]
                });
                dil * anom
            }
            _ => 1.0,
        };
        // The eHP mirror: the SMALLEST damage-taken denominator this node
        // can reach (running + optimistic suffix on the folded axes, plus
        // what sets may still add there — a set's damage-taken cut rides
        // those axes, `sets_for_run`), so the eHP arms divide by it.
        let taken_node = if self.st.ehp_weight > 0.0 {
            self.st.taken_ceiling(|s| {
                (running[s]
                    + self.cand_suffix[depth][0][s]
                    + self.slot_suffix[depth + 1][s]
                    + self.ub_by_remaining[k][s])
                    .min(
                        running[s]
                            + self.cand_suffix_unit[depth][0][s]
                            + self.slot_suffix_unit[depth + 1][s],
                    )
            })
        } else {
            1.0
        };
        // The OTHER curved share's corner covers only exist when both
        // curves are scored — that config keeps the classic node-entry-only
        // check; single-curve runs additionally arm the candidate loop's
        // slot-restricted joint break below.
        let both = self.st.ehp_weight > 0.0 && self.st.damage.is_some();
        if let Some(floor) = self.inc.floor().filter(|_| !self.profiles.is_empty()) {
            // NO-cut threshold mirrors the score bound: tie mode keeps
            // exact score ties alive.
            let thr = if self.tie_mode { floor - 1e-9 } else { floor };
            // The OTHER curved share at this node's corner, per arm — what a
            // damage profile adds for a scored eHP and vice versa. Root-
            // loose, exact near the leaves (mirrors the mitigation ceiling).
            // Fixed-size buffer: ≤ 2 eHP arms + 2 arms × 2 bucketed floors
            // by construction (a short buffer would silently zero a cover
            // and cut live branches).
            let mut covers = [0.0f64; 8];
            debug_assert!(self.profiles.len() <= covers.len());
            if both {
                // Per-arm optimistic reach on one axis at THIS node
                // (candidate loop not yet entered — index 0 spans the slot).
                let reach_exact = |s: usize| {
                    (running[s]
                        + self.cand_suffix[depth][0][s]
                        + self.slot_suffix[depth + 1][s]
                        + self.ub_by_remaining[k][s])
                        .min(
                            running[s]
                                + self.cand_suffix_unit[depth][0][s]
                                + self.slot_suffix_unit[depth + 1][s],
                        )
                };
                let reach_amort = |s: usize| {
                    running_amort[s]
                        + self.cand_suffix_pot[depth][0][s]
                        + self.slot_suffix_pot[depth + 1][s]
                };
                // Fills the sheet from `reach` over the axes eHP reads —
                // HP/DEF plus the folded taken axes — so `ehp_at` picks the
                // taken factor up at its node-optimistic value, exactly as
                // `dmg_cover` below feeds `anom_factor`.
                let ehp_cover = |reach: &dyn Fn(usize) -> f64| -> f64 {
                    let mut t = [0.0; STATS];
                    for s in 0..STATS {
                        if self.st.ehp_axis(s) {
                            t[s] = reach(s);
                        }
                    }
                    self.st.ehp_weight * ehp_at_opt(&t, self.st) / self.st.ehp_potential.max(1e-9)
                };
                let dmg_cover = |reach: &dyn Fn(usize) -> f64| -> f64 {
                    let Some(d) = &self.st.damage else { return 0.0 };
                    if d.weight <= 0.0 {
                        return 0.0;
                    }
                    let mut t = [0.0; STATS];
                    for s in 0..STATS {
                        if d.formula_axis(s) || s == CD || s == CR {
                            t[s] = reach(s);
                        }
                    }
                    d.weight * d.value(&t, ig_cap, amp_node, &self.st.ehp) / d.potential.max(1e-9)
                };
                for (pi, p) in self.profiles.iter().enumerate().take(covers.len()) {
                    let reach: &dyn Fn(usize) -> f64 =
                        if p.amort { &reach_amort } else { &reach_exact };
                    covers[pi] = match &p.kind {
                        ProfileKind::Ehp { .. } => dmg_cover(reach),
                        ProfileKind::Damage { .. } => ehp_cover(reach),
                    };
                }
            }
            // Last-killing profile first — kills cluster, and the second
            // arm otherwise pays its full scan on nodes the first already
            // cleared.
            let np = self.profiles.len();
            let ph = self.prof_hint[depth].min(np - 1);
            for step in 0..np {
                let pi = if step == 0 {
                    ph
                } else if step - 1 < ph {
                    step - 1
                } else {
                    step
                };
                // Each profile is admissible against its own running: the
                // amortized frontier extends the banked totals, the
                // unit-jump frontier the exact ones.
                let run = if self.profiles[pi].amort { running_amort } else { running };
                if !self.profile_alive(
                    pi,
                    depth,
                    dstat,
                    &run,
                    covers.get(pi).copied().unwrap_or(0.0),
                    ig_amort,
                    amp_banked,
                    m_cap,
                    amp_node,
                    dil_node,
                    taken_node,
                    thr,
                    None,
                ) {
                    self.prof_hint[depth] = pi;
                    self.stats.kill_profile[pi][dstat] += 1;
                    return true;
                }
            }
        }

        if let Some((at, out)) = &mut self.collect {
            if *at == depth {
                let mut path = [0; layers::SLOTS];
                for (p, f) in path.iter_mut().zip(&self.frontier[..depth]) {
                    *p = f.0 as u16;
                }
                out.push(path);
                return false;
            }
        }

        // λ·running per direction (both arms), once per node — the path is
        // fixed here.
        for d in 0..self.dirs.len() {
            self.dir_running[depth][d] = sparse_dot(&self.dirs[d].terms, &running);
            self.dir_running_amort[depth][d] = sparse_dot(&self.dirs[d].terms, &running_amort);
        }
        let m = self.slots[depth].1.len();
        // Per-candidate mitigation/amp ceilings for the score bound: the
        // slot-d suffix term refines as i moves past the slot's grant-set
        // candidates. The suffix is a step function of i — through() (an
        // exp) recomputes only when the step drops.
        let mut ig_sfx_cache = self.cand_ig_sfx[depth].first().copied().unwrap_or(0.0);
        let mut m_i = m_cap;
        // Whether the previous candidate's child died AT ENTRY on a profile
        // bound — the trigger for the slot-restricted joint check below.
        let mut last_corpse = false;
        for i in 0..m {
            if self.is_cancelled() {
                return false;
            }
            // Discrepancy budget: best-first order makes index i the
            // path's distance from the greedy spine at this slot.
            if (i as u32) > budget {
                break;
            }
            // Required-set feasibility, BEFORE this candidate pays for
            // anything. The same test runs at the child's entry, but by then
            // the candidate has cost a direction sweep (the run's dominant
            // cost — gigaevals), a sheet update and a push/pop. On a floored
            // run over a wide pool that is where the whole search lives:
            // 986M of 1.01G node entries at depths 3-6 were entries this test
            // immediately rejected, each behind a full sweep (measured,
            // Talenna).
            //
            // Cheap enough to sit in front of the sweep: one pass over the
            // required rules, which is almost always one or two.
            if !self.required_dense.is_empty() {
                let si = self.slots[depth].1[i].set_idx;
                let mut infeasible = false;
                let mut deficit: u32 = 0;
                for (r, &(rsi, need)) in self.required_dense.iter().enumerate() {
                    // Bucket 0 counts too when a rule asks for setless pieces
                    // (`count_no_set`) — the descent tallies it, so the
                    // look-ahead must, or it would under-count and cut a
                    // branch that could still satisfy the rule.
                    let banked = rsi == si && (si != 0 || self.count_no_set);
                    let have = self.counts[rsi] + u32::from(banked);
                    let short = need.saturating_sub(have);
                    // `[depth + 1]`: taking this candidate is what the child
                    // banks, so what remains is the supply BELOW it.
                    if short > self.required_supply[r][depth + 1] {
                        infeasible = true;
                        break;
                    }
                    deficit += short;
                }
                if infeasible || deficit > self.suffix_slots[depth + 1] {
                    continue;
                }
            }
            self.checked += 1;
            self.frontier[depth] = (i as u32, m as u32);

            // Direction cuts, cheapest first: per direction the tighter of
            //  - set-blind: dotted eff maxima + dotted global set optimism;
            //  - set-aware: dotted pot maxima (own stats + own-set jump).
            // Every suffix table is monotone non-increasing in i, so one
            // dead direction kills the rest of this slot's candidates too.
            // The depth's last-killing direction goes first: kills cluster,
            // and one hit skips the whole rest of the list. Depths whose
            // sweeps stay quiet drop to stride sampling (every 8th
            // candidate) — a delayed break costs a few extra descends, a
            // dead region's sweeps cost gigaevals.
            let ndirs = self.dirs.len();
            let quiet = self.dir_quiet[depth];
            if quiet < DIR_QUIET_AFTER || (i & 7) == 0 {
                let mut dead = false;
                let hint = self.dir_hint[depth].min(ndirs.saturating_sub(1));
                for step in 0..ndirs {
                    let d = if step == 0 {
                        hint
                    } else if step - 1 < hint {
                        step - 1
                    } else {
                        step
                    };
                    self.stats.dir_evals[dstat] += 1;
                    let dir = &self.dirs[d];
                    let mut req = dir.floor_need;
                    if dir.with_score {
                        match self.inc.floor() {
                            Some(floor) => {
                                req += (floor + dir.score_offset) / self.score_scale;
                            }
                            // no incumbent floor yet — nothing to couple
                            None => continue,
                        }
                    }
                    // Each arm upper-bounds λ·final on its own running: blind
                    // and unit-jump from the exact totals, amortized from the
                    // banked ones. Amort cuts shallow, unit cuts deep.
                    let blind = self.dir_running[depth][d]
                        + self.dir_cand_eff[d][depth][i]
                        + self.dir_slot_eff[d][depth + 1]
                        + self.dir_ub[d][k];
                    let unit = self.dir_running[depth][d]
                        + self.dir_cand_unit[d][depth][i]
                        + self.dir_slot_unit[d][depth + 1];
                    let amort = self.dir_running_amort[depth][d]
                        + self.dir_cand_pot[d][depth][i]
                        + self.dir_slot_pot[d][depth + 1];
                    // The SAME slack every other floor check uses: a per-axis
                    // direction IS the classic min check (`build_directions`
                    // emits `terms: [(f, 1.0)], floor_need: m` in native
                    // units), so a literal here would re-introduce the strict
                    // comparison on this one bound the moment FLOOR_EPS moves.
                    if blind.min(unit).min(amort) < req - FLOOR_EPS {
                        self.dir_hint[depth] = d;
                        dead = true;
                        break;
                    }
                }
                if dead {
                    self.dir_quiet[depth] = 0;
                    self.stats.dir_break[dstat] += 1;
                    self.stats.dir_break_skipped[dstat] += (m - i) as u64;
                    break;
                }
                self.dir_quiet[depth] = quiet + 1;
            }

            // Nonlinear score bound (caps, eHP): optimistic completion on
            // the score axes, per axis the tighter of the set-blind and
            // set-aware views; monotone in i, so failure breaks the slot.
            // ONE floor read for the whole block (the gate and the threshold
            // used to peek separately — under a shared incumbent they could
            // otherwise straddle another worker's accept).
            if let Some(floor) = self.inc.floor() {
                let mut opt = running;
                {
                    let cs = &self.cand_suffix[depth][i];
                    let ss = &self.slot_suffix[depth + 1];
                    let csp = &self.cand_suffix_pot[depth][i];
                    let ssp = &self.slot_suffix_pot[depth + 1];
                    let csu = &self.cand_suffix_unit[depth][i];
                    let ssu = &self.slot_suffix_unit[depth + 1];
                    let ub = &self.ub_by_remaining[k];
                    for &s in &self.score_axes {
                        let blind = running[s] + cs[s] + ss[s] + ub[s];
                        let unit = running[s] + csu[s] + ssu[s];
                        let amort = running_amort[s] + csp[s] + ssp[s];
                        opt[s] = blind.min(unit).min(amort);
                    }
                    // A dilution factor reads opt[HP] = the RUNNING total
                    // (HP is never a score axis then) — admissible because
                    // HP only grows along a path. Without the nonneg
                    // guarantee that direction flips: pin to the global
                    // factor ceiling (HP → max(0,·)·…/max(1) = 1 + S).
                    if !self.nonneg
                        && self
                            .st
                            .damage
                            .as_ref()
                            .is_some_and(|d| d.weight > 0.0 && d.dilution.is_some())
                    {
                        opt[HP] = 0.0;
                    }
                }
                // Refine the mitigation/amp ceilings to candidates i.. of
                // this slot (suffix maxima — monotone in i, so the break
                // below stays valid).
                if damage_node {
                    let igs = self.cand_ig_sfx[depth][i];
                    if igs < ig_sfx_cache {
                        ig_sfx_cache = igs;
                        if let Some(d) = &self.st.damage {
                            // The amort refinement can sit above the node's
                            // exact-arm ceiling — each is admissible alone,
                            // the min is the tighter ceiling.
                            m_i = d
                                .through(ig_amort + igs + self.ig_suffix[depth + 1], &self.st.ehp)
                                .min(m_cap);
                        }
                    }
                }
                let amp_i = if damage_node {
                    (amp_banked * self.cand_amp_sfx[depth][i] * self.amp_suffix[depth + 1])
                        .min(amp_node)
                } else {
                    1.0
                };
                // NO-cut threshold, shared by the score bound and the joint
                // break below: tie mode keeps exact score ties alive.
                let thr_sfx = if self.tie_mode { floor - 1e-9 } else { floor };
                let sc_opt = score_at_opt(&opt, self.st, m_i, amp_i);
                // Tie mode keeps score-ties alive — a tied branch can still
                // win on the breaker keys.
                let cut = if self.tie_mode { sc_opt < floor - 1e-9 } else { sc_opt <= floor };
                if cut {
                    self.stats.score_break[dstat] += 1;
                    self.stats.score_break_skipped[dstat] += (m - i) as u64;
                    break;
                }

                // Slot-restricted JOINT completion bound: the score bound
                // above corners every remaining slot per axis — the child's
                // entry check then re-does the completion JOINTLY (frontier
                // at depth+1) and kills almost every spawned child one by
                // one (measured: 2.56G depth-6 entries, 2.55G
                // dead at entry, ~159 children per surviving parent). This
                // evaluates that same frontier HERE, at the optimistic
                // child over candidates i.. of THIS slot (per-axis suffix
                // maxima, each arm against its own running; ig/amp ceilings
                // candidate-refined). Every input is monotone non-increasing
                // in i and the check is monotone in each, so one failure
                // breaks the whole slot instead of spawning its corpses.
                // CORPSE-TRIGGERED: it runs only after a child died at
                // entry — while children are alive the loop is still in the
                // slot's carrying region and the scan would be pure cost
                // (measured: per-candidate scans quadrupled the
                // point traffic for breaks that only matter past the
                // carrying region). Both-curves runs keep entry-only
                // checks (their corner covers are node-shaped).
                // The joint break's cost is its frontier scan, and near the
                // root the point sets are widest (measured: 661G
                // point scans at depths 3-4 on the double-floor case). It
                // pays only where it actually fires, so each depth watches
                // its own hit rate: after a run of fruitless attempts the
                // check drops to stride sampling, and any hit re-arms it.
                // Purely a work throttle — skipping it never changes what
                // the search proves, only how early a doomed slot breaks.
                let sfx_quiet = self.sfx_quiet[depth];
                if last_corpse
                    && !both
                    && !self.profiles.is_empty()
                    && (sfx_quiet < SFX_QUIET_AFTER || (i & 15) == 0)
                {
                    let thr = thr_sfx;
                    let mut alive = true;
                    'profiles: for pi in 0..self.profiles.len() {
                        // The tail's COVER: every candidate j ≥ i is
                        // coordinate-wise ≤ some cover point, so the
                        // profile survives the break only if SOME cover
                        // point's child passes its frontier — all points
                        // dead proves the whole tail dead for this arm.
                        let npts = if self.profiles[pi].amort {
                            self.cover_pot[depth][i].len()
                        } else {
                            self.cover_unit[depth][i].len()
                        };
                        for pt in 0..npts {
                            let (stats, igs, ampf) = if self.profiles[pi].amort {
                                self.cover_pot[depth][i][pt]
                            } else {
                                self.cover_unit[depth][i][pt]
                            };
                            let base =
                                if self.profiles[pi].amort { &running_amort } else { &running };
                            let mut child = *base;
                            for s in 0..STATS {
                                child[s] += stats[s];
                            }
                            if self.profile_alive(
                                pi,
                                depth + 1,
                                dstat,
                                &child,
                                0.0,
                                ig_amort + igs,
                                amp_banked * ampf,
                                m_i,
                                amp_i,
                                dil_node,
                                taken_node,
                                thr,
                                Some((depth, i)),
                            ) {
                                continue 'profiles; // this arm stays alive
                            }
                        }
                        alive = false;
                        break;
                    }
                    if !alive {
                        self.sfx_quiet[depth] = 0;
                        self.stats.sfx_break[dstat] += 1;
                        self.stats.sfx_break_skipped[dstat] += (m - i) as u64;
                        break;
                    }
                    self.sfx_quiet[depth] = sfx_quiet + 1;
                }
            }

            let (pool_idx, si, eff, pot) = {
                let c = &self.slots[depth].1[i];
                (c.pool_idx, c.set_idx, c.eff, c.pot)
            };
            let mut next = running;
            let mut next_amort = running_amort;
            for s in 0..STATS {
                next[s] += eff[s];
                // pot = eff + amortized own-set share: the amortized running
                // banks every piece's share up front.
                next_amort[s] += pot[s];
            }
            if si != 0 {
                self.counts[si] += 1;
                let d = &self.set_deltas[si][(self.counts[si] as usize).min(9)];
                for s in 0..STATS {
                    next[s] += d[s];
                }
            } else if self.count_no_set {
                self.counts[0] += 1; // no deltas — the tally is the point
            }
            picks.push(pool_idx);
            let child_budget = if budget == u32::MAX { u32::MAX } else { budget - i as u32 };
            last_corpse = self.dfs(depth + 1, next, next_amort, picks, on_progress, child_budget);
            picks.pop();
            if si != 0 || self.count_no_set {
                self.counts[si] -= 1;
            }
        }
        false
    }
}

/// Work-capped inner search behind a CONCRETE closure type — the
/// mini-search warm start recurses through this so each generic
/// instantiation of the search doesn't mint a fresh closure type for its
/// own recursive call (infinite monomorphization otherwise). The caller's
/// progress callback is BRIDGED in: the mini's interim builds stream to
/// the app (its piece ids are real pool ids) and a cancel propagates —
/// without this the UI sat silent for the mini's whole budget
/// ("takes a long time to find even the first
/// matches"). `mini: false` also stops ghost runs from paying a hidden
/// mini-search each (the damage ghost keeps the floors that arm it).
fn optimize_sub(
    pool: &[Piece],
    fixed: &[Piece],
    sets: &[SetDef],
    ctx: &ChampionCtx,
    st: &Settings,
    max_checked: u64,
    deadline: std::time::Instant,
    on_progress: &mut dyn FnMut(Progress<'_>) -> bool,
) -> Outcome {
    // A mini runs INSIDE the parent's seeding phase, on the parent's
    // thread — splitting it would fight the parent for the same cores over
    // a shortlist that finishes in seconds anyway.
    optimize_impl(
        pool,
        fixed,
        sets,
        ctx,
        st,
        Purpose::Ghost,
        1,
        &Incumbent::for_run(st),
        &mut |p: Progress<'_>| {
            // The mini searches a SHORTLIST, so its `covered` is a fraction of
            // that narrow space — forwarding it would report the real run as
            // nearly done while the true search has not started (it misled the
            // bench's own measurements). Interim builds and the
            // cancel signal still bridge; coverage is reported as 0, and the
            // phase reads Seed no matter which walk the NESTED run is doing.
            let bridged = Progress { covered: 0.0, phase: SearchPhase::Seed, ..p };
            p.checked < max_checked && std::time::Instant::now() < deadline && on_progress(bridged)
        },
    )
}

/// [`optimize`] without the mini-search warm start — for GHOST probes
/// (potentials, the Reachable ceilings): a ghost is itself a bounded
/// single-objective run, and a hidden mini-search inside every damage
/// ghost turned the ceilings scan from seconds into minutes
/// ("Reachable seems to be not calculated anymore").
pub fn optimize_ghost(
    pool: &[Piece],
    fixed: &[Piece],
    sets: &[SetDef],
    ctx: &ChampionCtx,
    st: &Settings,
    mut on_progress: impl FnMut(Progress<'_>) -> bool,
) -> Outcome {
    // A ghost is a bounded single-objective probe that the caller runs many
    // of, back to back — it stays on one thread so a ceilings scan doesn't
    // spawn a fleet per probe.
    optimize_impl(
        pool,
        fixed,
        sets,
        ctx,
        st,
        Purpose::Ghost,
        1,
        &Incumbent::for_run(st),
        &mut on_progress,
    )
}

/// Runs the exact search on ONE thread. `fixed` are kept-slot pieces (in
/// every build, never branched over). `on_progress` is called periodically;
/// returning `false` cancels (the outcome then carries the best-so-far with
/// `complete: false`).
///
/// [`optimize_with`] is the same search across several cores.
pub fn optimize(
    pool: &[Piece],
    fixed: &[Piece],
    sets: &[SetDef],
    ctx: &ChampionCtx,
    st: &Settings,
    on_progress: impl FnMut(Progress<'_>) -> bool,
) -> Outcome {
    optimize_with(pool, fixed, sets, ctx, st, 1, on_progress)
}

/// [`optimize`] with the exhaustive pass split across `threads` workers
/// (see [`run_exhaustive`]). `threads <= 1` is exactly [`optimize`].
///
/// The split changes only HOW FAST a run proves, never what it proves: the
/// workers share one incumbent, so they prune against each other's finds,
/// and every bound is evaluated on the same tables. Two runs of the same
/// config return the same OPTIMUM; what can differ is the order equal-
/// scoring builds land in the top-N list, and — for a run stopped early —
/// how far each root subtree got.
pub fn optimize_with(
    pool: &[Piece],
    fixed: &[Piece],
    sets: &[SetDef],
    ctx: &ChampionCtx,
    st: &Settings,
    threads: usize,
    mut on_progress: impl FnMut(Progress<'_>) -> bool,
) -> Outcome {
    if threads < 2 {
        let list = Incumbent::for_run(st);
        return optimize_impl(
            pool,
            fixed,
            sets,
            ctx,
            st,
            Purpose::Search,
            threads,
            &list,
            &mut on_progress,
        );
    }
    // Two walks of the same space share one list. The plain one seeds, sweeps
    // and reports; the rounds beside it take the slots in another order and
    // open the most promising builds first. Each finds builds the other needs
    // minutes for, and each prunes with what the other found. The first to
    // come to its end proves the list for both.
    let list = Incumbent::for_run(st);
    let (stop, hold, proven) =
        (AtomicBool::new(false), AtomicBool::new(false), AtomicBool::new(false));
    let beside = threads / 2;
    let mut out = std::thread::scope(|scope| {
        let rounds = scope.spawn(|| {
            let mut go_on = |_: Progress<'_>| {
                // The caller parks a paused run inside its report.
                while hold.load(AtomicOrdering::Relaxed) && !stop.load(AtomicOrdering::Relaxed) {
                    std::thread::sleep(std::time::Duration::from_millis(1));
                }
                !stop.load(AtomicOrdering::Relaxed)
            };
            let out = optimize_impl(
                pool,
                fixed,
                sets,
                ctx,
                st,
                Purpose::Rounds,
                beside,
                &list,
                &mut go_on,
            );
            proven.store(out.complete, AtomicOrdering::Release);
            out
        });
        let mut out = optimize_impl(
            pool,
            fixed,
            sets,
            ctx,
            st,
            Purpose::Search,
            threads - beside,
            &list,
            &mut |p| {
                hold.store(true, AtomicOrdering::Relaxed);
                let go_on = on_progress(p);
                hold.store(false, AtomicOrdering::Relaxed);
                go_on && !proven.load(AtomicOrdering::Acquire)
            },
        );
        stop.store(true, AtomicOrdering::Relaxed);
        let rounds = rounds.join().unwrap_or_else(|p| std::panic::resume_unwind(p));
        out.evaluated += rounds.evaluated;
        out.checked += rounds.checked;
        out.stats.rounds = rounds.stats.rounds;
        if rounds.complete {
            out.complete = true;
            out.covered = 1.0;
        }
        out
    });
    // The list as both left it: the plain walk may have been stopped before
    // it could read it.
    let (run, run_sets) = run_settings(st, pool, fixed, sets, ctx);
    out.builds = ranked_builds(list.into_sorted_vec(), pool, fixed, &run_sets, ctx, &run);
    out.tie_tolerance = effective_tie_tolerance(&run);
    out
}

/// What a run is for.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Purpose {
    /// The TOP-LEVEL search: mini searches seed it.
    Search,
    /// The rounds beside a search ([`layers::rounds`]), and nothing else: the
    /// search does the seeding.
    Rounds,
    /// A ghost or a mini: no mini searches of its own.
    Ghost,
    /// A ghost whose one best score must be proven: walked by layers where
    /// that is possible ([`Search::layers_fit`]).
    Maximum,
}

/// [`optimize`] body.
/// `threads` splits the exhaustive pass (1 = sequential).
fn optimize_impl(
    pool: &[Piece],
    fixed: &[Piece],
    sets: &[SetDef],
    ctx: &ChampionCtx,
    st: &Settings,
    purpose: Purpose,
    threads: usize,
    // The list the run fills; another run may fill it too.
    incumbent: &Incumbent,
    // Not generic: this body is large, and every caller would compile its own.
    mut on_progress: &mut dyn FnMut(Progress<'_>) -> bool,
) -> Outcome {
    // Vacuous min floors (met with zero gear) drop before anything else —
    // they'd cost directions, dominance width and leaf checks for nothing.
    let (run, sets) = run_settings(st, pool, fixed, sets, ctx);
    let (st, sets) = (&run, &*sets);
    let (mut slots, reduction, _) = slot_candidates(pool, ctx, st, sets);
    // Precompute checkpoints: the table/direction/profile construction below
    // runs seconds on wide pools with no dfs callback, and a cancel must not
    // wait it out (measured via `phase_trace`).
    // Each expansion polls once and, on cancel, returns an empty incomplete
    // outcome.
    macro_rules! ckpt {
        () => {
            if !on_progress(keepalive()) {
                return Outcome {
                    builds: Vec::new(),
                    evaluated: 0,
                    checked: 0,
                    complete: false,
                    covered: 0.0,
                    reduction,
                    stats: SearchStats::new(0),
                    // No builds were ranked at all.
                    tie_tolerance: 0.0,
                };
            }
        };
    }
    ckpt!();
    // Worn-count ceiling for the set bound: searched AND fixed pieces can
    // stack a set, so the "fully stacked" arm must reach that high.
    let worn = (slots.len() + fixed.len()).min(9) as u32;
    let tables = set_tables(sets, ctx, worn);
    // Fold each candidate's own-set optimism into its potential vectors
    // (amortized and unit-jump arms), THEN order best-first (the bound and
    // the ordering share the scalar).
    for (_, cands) in slots.iter_mut() {
        for c in cands.iter_mut() {
            if let Some(a) = tables.amort_by_set.get(&c.set) {
                for s in 0..STATS {
                    c.pot[s] += a[s];
                }
            }
            if let Some(u) = tables.unit_by_set.get(&c.set) {
                for s in 0..STATS {
                    c.pot_unit[s] += u[s];
                }
            }
        }
    }

    // Start totals: champion sheet + fixed pieces + their set bonuses at the
    // seeded counts (the incremental deltas continue from those counts).
    let mut start = ctx.gearless();
    let mut fixed_counts: Vec<(i64, u32)> = Vec::new();
    for p in fixed {
        let e = piece_vec(&p.lines, ctx);
        for s in 0..STATS {
            start[s] += e[s];
        }
        if p.set != 0 {
            match fixed_counts.iter_mut().find(|(id, _)| *id == p.set) {
                Some((_, n)) => *n += 1,
                None => fixed_counts.push((p.set, 1)),
            }
        }
    }
    // A KEPT setless piece counts toward a `(0, n)` rule exactly as a kept
    // Refresh piece counts toward its own. It is tallied SEPARATELY from
    // `fixed_counts` because that vec also drives the set-bonus, amortized
    // and damage-amp ceilings — bucket 0 has no bonus and must not touch
    // them; only the live count reads this.
    let fixed_no_set = fixed.iter().filter(|p| p.set == 0).count() as u32;
    for (set, count) in &fixed_counts {
        if let Some(def) = sets.iter().find(|d| d.set == *set) {
            let b = set_bonus_at(def, *count, ctx);
            for s in 0..STATS {
                start[s] += b[s];
            }
        }
    }
    // Amortized start: every fixed set piece banks its amortized share —
    // ≥ the exact seeded bonuses at every count (see the dir_running docs).
    let mut start_amort = ctx.gearless();
    for p in fixed {
        let e = piece_vec(&p.lines, ctx);
        for s in 0..STATS {
            start_amort[s] += e[s];
        }
        if let Some(a) = tables.amort_by_set.get(&p.set) {
            for s in 0..STATS {
                start_amort[s] += a[s];
            }
        }
    }

    order_candidates(&mut slots, &start, st);
    // Widest slots first, SMALLEST innermost
    // (benchmarked 2-5× on every fixture): the suffix bounds cut the root's
    // wide fan early anyway, while near the leaves — where most nodes live —
    // a small slot makes the per-node candidate loop and its break cheap.
    slots.sort_by_key(|(_, c)| std::cmp::Reverse(c.len()));
    let by_rounds = purpose == Purpose::Rounds;
    if by_rounds {
        order_by_hardest_floor(&mut slots, st, ctx);
    }
    let n = slots.len();

    // Dense set universe: every set a candidate, fixed piece or required-set
    // rule mentions (0 stays "no set") — the hot loop indexes, never hashes.
    let mut set_ids: Vec<i64> = Vec::new();
    {
        let mut note = |set: i64| {
            if set != 0 && !set_ids.contains(&set) {
                set_ids.push(set);
            }
        };
        for (_, cands) in &slots {
            for c in cands {
                note(c.set);
            }
        }
        for p in fixed {
            note(p.set);
        }
        for (set, _) in &st.required_sets {
            note(*set);
        }
    }
    let dense_idx = |set: i64| -> usize {
        if set == 0 {
            0
        } else {
            set_ids.iter().position(|&x| x == set).map(|p| p + 1).unwrap_or(0)
        }
    };
    for (_, cands) in slots.iter_mut() {
        for c in cands.iter_mut() {
            c.set_idx = dense_idx(c.set);
        }
    }
    let mut set_deltas = vec![[[0.0f64; STATS]; 10]; set_ids.len() + 1];
    for (i, set) in set_ids.iter().enumerate() {
        if let Some(dl) = tables.deltas.get(set) {
            set_deltas[i + 1] = *dl;
        }
    }
    // The Lore of Steel correction's tables — armed only where a gate can
    // still flip (see `Search::gate_sheet`).
    let gates_live =
        !st.taken_gates.is_empty() || st.damage.as_ref().is_some_and(|d| !d.gates.is_empty());
    let los_pts: Vec<[[f64; STATS]; 10]> = if ctx.los_amp != 0.0 && gates_live {
        std::iter::once([[0.0; STATS]; 10])
            .chain(set_ids.iter().map(|id| {
                let mut rows = [[0.0; STATS]; 10];
                if let Some(def) = sets.iter().find(|d| d.set == *id) {
                    for (n, row) in rows.iter_mut().enumerate() {
                        *row = set_points_at(def, n as u32, &ctx.base);
                    }
                }
                rows
            }))
            .collect()
    } else {
        Vec::new()
    };
    let mut counts = vec![0u32; set_ids.len() + 1];
    for (set, count) in &fixed_counts {
        counts[dense_idx(*set)] = *count;
    }
    counts[0] = fixed_no_set;
    // Dense set-grant tables (damage runs; zero rows keep `mods_of` and
    // `ig_ceiling` no-op otherwise): exact ignore-DEF and damage-amp by
    // worn count, plus the amortized per-piece ignore-DEF share the
    // depth-refined ceiling banks.
    let mut ig_by_count = vec![[0.0f64; 10]; set_ids.len() + 1];
    let mut amp_by_count = vec![[0.0f64; 10]; set_ids.len() + 1];
    let mut ig_amort_share = vec![0.0f64; set_ids.len() + 1];
    if let Some(d) = &st.damage {
        for (i, set) in set_ids.iter().enumerate() {
            let Some(g) = d.set_grants.iter().find(|g| g.set == *set) else {
                continue;
            };
            ig_by_count[i + 1] = g.ig;
            amp_by_count[i + 1] = g.dmg_mul;
            let mut share = 0.0f64;
            let mut best_mul = 0.0f64;
            for n in 1..=9usize {
                share = share.max(g.ig[n] / n as f64);
                best_mul = best_mul.max(g.dmg_mul[n]);
            }
            ig_amort_share[i + 1] = share;
            let _ = best_mul;
        }
    }
    // Amortized per-piece amp factors: a^n ≥ 1 + delta[n] at every count.
    let mut amp_amort_share = vec![1.0f64; set_ids.len() + 1];
    for (i, row) in amp_by_count.iter().enumerate().skip(1) {
        let mut a = 1.0f64;
        for n in 1..=9usize {
            a = a.max((1.0 + row[n].max(0.0)).powf(1.0 / n as f64));
        }
        amp_amort_share[i] = a;
    }
    // EXACT-arm grant ceilings: which sets carry a ladder at all, how many
    // remaining slots can still supply each (an armor set cannot extend
    // through accessories), and each set's best reachable ladder total from
    // a worn count with a bounded number of extensions. Together they give
    // the node an ignore-DEF/amp ceiling of "exact now + placeable jumps" —
    // the amortized bank's phantom shares for PARTIAL sets vanish exactly
    // where most nodes live (deep, the ladder slots already filled).
    let grant_dense: Vec<usize> = (1..=set_ids.len())
        .filter(|&si| {
            ig_by_count[si].iter().any(|&v| v != 0.0) || amp_by_count[si].iter().any(|&v| v != 0.0)
        })
        .collect();
    let mut set_slot_avail = vec![vec![0u8; set_ids.len() + 1]; n + 1];
    for d in (0..n).rev() {
        let mut here = vec![false; set_ids.len() + 1];
        for c in &slots[d].1 {
            here[c.set_idx] = true;
        }
        for si in 0..=set_ids.len() {
            set_slot_avail[d][si] = set_slot_avail[d + 1][si].saturating_add(here[si] as u8);
        }
    }
    let reach_table = |ladder: &[f64; 10], mult: bool| -> [[f64; 10]; 10] {
        let mut out = [[0.0; 10]; 10];
        for n in 0..10usize {
            for e in 0..10usize {
                let mut best = f64::MIN;
                for x in 0..=e {
                    let v = ladder[(n + x).min(9)];
                    best = best.max(if mult { 1.0 + v.max(0.0) } else { v });
                }
                out[n][e] = best;
            }
        }
        out
    };
    let mut ig_reach = vec![[[0.0; 10]; 10]; set_ids.len() + 1];
    let mut amp_reach = vec![[[1.0; 10]; 10]; set_ids.len() + 1];
    for &si in &grant_dense {
        ig_reach[si] = reach_table(&ig_by_count[si], false);
        amp_reach[si] = reach_table(&amp_by_count[si], true);
    }

    // Per-depth ignore-DEF and amp headroom: the best amortized share /
    // factor any candidate of each remaining slot can add — plus the
    // per-candidate suffix maxima inside each slot (the candidate loop's
    // step-function refinement of the slot-d term).
    let mut ig_suffix = vec![0.0f64; n + 1];
    let mut amp_suffix = vec![1.0f64; n + 1];
    let mut cand_ig_sfx: Vec<Vec<f64>> = Vec::with_capacity(n);
    let mut cand_amp_sfx: Vec<Vec<f64>> = Vec::with_capacity(n);
    for (_, cands) in &slots {
        let mlen = cands.len();
        let mut igs = vec![0.0f64; mlen];
        let mut amps = vec![1.0f64; mlen];
        for i in (0..mlen).rev() {
            let (next_ig, next_amp) =
                if i + 1 < mlen { (igs[i + 1], amps[i + 1]) } else { (0.0, 1.0) };
            igs[i] = next_ig.max(ig_amort_share[cands[i].set_idx]);
            amps[i] = next_amp.max(amp_amort_share[cands[i].set_idx]);
        }
        cand_ig_sfx.push(igs);
        cand_amp_sfx.push(amps);
    }
    for k in (0..n).rev() {
        ig_suffix[k] = ig_suffix[k + 1] + cand_ig_sfx[k].first().copied().unwrap_or(0.0);
        amp_suffix[k] = amp_suffix[k + 1] * cand_amp_sfx[k].first().copied().unwrap_or(1.0);
    }
    // Tail cover sets per slot per candidate index (see [`COVER_PTS`]):
    // built back-to-front — insert candidate i's profile, drop dominated
    // points (the dominator still covers them), merge the nearest pair
    // into its pointwise max while over the cap (a max covers both).
    // Strongest-first order lets the alive-exit hit on the first point.
    // HOW HARD is this run? The heavy damage machinery (a second bucketed
    // floor's frontier pair, multi-point cover sets; the fine-quantization
    // lever that used to sit here died — see
    // [`DMG2_PROFILE_BUCKETS`]) only repays its build + scan cost where the
    // plateau is dense and the bounds must separate near-ties. On easy
    // configs it is pure overhead —
    // measured on the synthetic sweep (`damage_bench`): a
    // no-floor pool went 8 s → 53 s and a 3-set pool regressed from
    // COMPLETE to capped, while the hard shapes gained 20-50×.
    //
    // A run is HARD when BOTH channels that create dense plateaus are
    // live: binding floors (they decouple the score from feasibility, so
    // feasible-but-mediocre and infeasible-but-strong builds interleave)
    // AND a nonlinear mitigation term (high enemy DEF × reachable
    // ignore-DEF — near-ties proliferate because two builds can trade raw
    // damage against penetration). Either alone leaves a search the plain
    // bounds already finish (measured): the no-floor and
    // low-enemy-DEF pools complete in seconds on the coarse machinery,
    // while the vault-shaped runs (2 floors + 5× mitigation span) are the
    // ones that used to walk for hours.
    //
    // Deliberately a CONJUNCTION: the disjunction called every synthetic
    // pool hard (they all carry grant sets), which left the easy configs
    // paying 2-3× for machinery that never fired. Nothing here affects
    // WHAT is proved — every gated lever is an optional tightening.
    let binding_floors =
        (0..STATS).filter(|&s| st.rules[s].min.is_some_and(|m| m > start[s])).count();
    let damage_hard = st.damage.as_ref().is_some_and(|d| {
        if d.weight <= 0.0 {
            return false;
        }
        // Mitigation SPAN over the reachable ignore-DEF range: 1.0 = flat
        // (ignore-DEF buys nothing, so the curve can't create near-ties).
        let span = d.through(d.ignore_def_own + ig_suffix[0], &st.ehp)
            / d.through(d.ignore_def_own, &st.ehp).max(1e-9);
        span > 1.5 && binding_floors >= 2
    });
    // A multi-point cover charges each tail candidate its own trade-off;
    // one merged point is the cheap corner. Easy runs take the corner (the
    // joint break rarely fires there, so the extra points are pure build +
    // scan cost — synthetic sweep).
    let cover_cap = if damage_hard { COVER_PTS } else { 1 };
    let build_cover = |arm_pot: fn(&Cand) -> [f64; STATS],
                       ig_share: &[f64],
                       amp_share: &[f64]|
     -> Vec<Vec<Vec<CoverPt>>> {
        let dominates = |a: &CoverPt, b: &CoverPt| {
            a.1 >= b.1 && a.2 >= b.2 && (0..STATS).all(|s| a.0[s] >= b.0[s])
        };
        let merge = |a: &CoverPt, b: &CoverPt| -> CoverPt {
            let mut st = [0.0; STATS];
            for (s, v) in st.iter_mut().enumerate() {
                *v = a.0[s].max(b.0[s]);
            }
            (st, a.1.max(b.1), a.2.max(b.2))
        };
        slots
            .iter()
            .map(|(_, cands)| {
                let mlen = cands.len();
                // Per-coordinate scale for the merge metric.
                let mut scale = [1e-12f64; STATS + 2];
                for c in cands {
                    let p = arm_pot(c);
                    for s in 0..STATS {
                        scale[s] = scale[s].max(p[s].abs());
                    }
                    scale[STATS] = scale[STATS].max(ig_share[c.set_idx].abs());
                    scale[STATS + 1] = scale[STATS + 1].max(amp_share[c.set_idx].abs());
                }
                let dist = |a: &CoverPt, b: &CoverPt| {
                    (0..STATS).map(|s| ((a.0[s] - b.0[s]) / scale[s]).abs()).sum::<f64>()
                        + ((a.1 - b.1) / scale[STATS]).abs()
                        + ((a.2 - b.2) / scale[STATS + 1]).abs()
                };
                let mut out: Vec<Vec<CoverPt>> = vec![Vec::new(); mlen];
                let mut cur: Vec<CoverPt> = Vec::new();
                for i in (0..mlen).rev() {
                    let c = &cands[i];
                    let pt: CoverPt = (arm_pot(c), ig_share[c.set_idx], amp_share[c.set_idx]);
                    if !cur.iter().any(|q| dominates(q, &pt)) {
                        cur.retain(|q| !dominates(&pt, q));
                        cur.push(pt);
                        while cur.len() > cover_cap {
                            let (mut bi, mut bj, mut best) = (0, 1, f64::INFINITY);
                            for a in 0..cur.len() {
                                for b in (a + 1)..cur.len() {
                                    let d = dist(&cur[a], &cur[b]);
                                    if d < best {
                                        (bi, bj, best) = (a, b, d);
                                    }
                                }
                            }
                            cur[bi] = merge(&cur[bi], &cur[bj]);
                            cur.swap_remove(bj);
                        }
                    }
                    out[i] = cur.clone();
                }
                out
            })
            .collect()
    };
    let cover_pot = build_cover(|c| c.pot, &ig_amort_share, &amp_amort_share);
    let cover_unit = build_cover(|c| c.pot_unit, &ig_amort_share, &amp_amort_share);
    // The damage gates' best case — every ceiling below folds it.
    let (ig_gate_hi, amp_gate_hi) = st.damage.as_ref().map_or((0.0, 1.0), |d| d.gate_ceiling());
    // Root amp ceiling: banked fixed counts × the full suffix × the gates.
    let mut amp_cap = amp_suffix[0] * amp_gate_hi;
    for (set, count) in &fixed_counts {
        amp_cap *= amp_amort_share[dense_idx(*set)].powi(*count as i32);
    }
    let required_dense: Vec<(usize, u32)> = st
        .required_sets
        .iter()
        .filter(|&&(_, need)| need > 0)
        .map(|&(set, need)| (dense_idx(set), need))
        .collect();
    // A required set no piece can supply makes the whole search infeasible —
    // the dense tables can't express it. `dense_idx` returns 0 for BOTH the
    // absent set and "no set", so the id decides, not the index: requiring
    // setless pieces is legal (they count at bucket 0 like any other set,
    // with an all-zero delta row) and only a NON-zero id landing on 0 is the
    // unsatisfiable case.
    if st.required_sets.iter().any(|&(set, need)| need > 0 && set != 0 && dense_idx(set) == 0) {
        return Outcome {
            builds: Vec::new(),
            evaluated: 0,
            checked: 0,
            complete: true,
            // Nothing to search: proven empty, so the space IS settled.
            covered: 1.0,
            reduction,
            stats: SearchStats::new(0),
            // No builds were ranked at all.
            tie_tolerance: 0.0,
        };
    }

    let suffixes = |field: fn(&Cand) -> [f64; STATS]| {
        let mut cand: Vec<Vec<[f64; STATS]>> = Vec::with_capacity(n);
        for (_, cands) in &slots {
            let m = cands.len();
            let mut cs = vec![[0.0f64; STATS]; m];
            for i in (0..m).rev() {
                let mut v = if i + 1 < m { cs[i + 1] } else { [f64::MIN; STATS] };
                for s in 0..STATS {
                    v[s] = v[s].max(field(&cands[i])[s]);
                }
                cs[i] = v;
            }
            cand.push(cs);
        }
        let mut slot = vec![[0.0; STATS]; n + 1];
        for k in (0..n).rev() {
            let top = cand[k][0];
            for s in 0..STATS {
                slot[k][s] = slot[k + 1][s] + top[s];
            }
        }
        (cand, slot)
    };
    let (cand_suffix, slot_suffix) = suffixes(|c| c.eff);
    let (cand_suffix_pot, slot_suffix_pot) = suffixes(|c| c.pot);
    let (cand_suffix_unit, slot_suffix_unit) = suffixes(|c| c.pot_unit);
    let mut suffix_slots = vec![0u32; n + 1];
    for k in (0..n).rev() {
        suffix_slots[k] = suffix_slots[k + 1] + 1;
    }
    // Per-REQUIRED-SET availability: from depth d, how many of the slots
    // below can actually supply that set. `suffix_slots` alone counts every
    // remaining slot as a possible supplier, which is only true when the set
    // spans every slot — and a set that does not is the common shape. On a
    // 4990-piece pool asking for 4× a set living in slots 1..6 (measured,
    // Talenna), the walk reached slot 6 still short and then
    // explored the whole of slots 7-9 before failing at the leaves: the
    // subtree was doomed the moment the suppliers ran out, and the bound
    // could not see it. Counting per set kills it there instead.
    //
    // One row per required set, `n + 1` deep so the bound reads it at every
    // depth including the leaf. Exact — a slot is counted only if some
    // candidate in it carries the set — so this changes how FAST the search
    // proves, never what it proves.
    let required_supply: Vec<Vec<u32>> = required_dense
        .iter()
        .map(|&(si, _)| {
            let mut supply = vec![0u32; n + 1];
            for k in (0..n).rev() {
                let here = u32::from(slots[k].1.iter().any(|c| c.set_idx == si));
                supply[k] = supply[k + 1] + here;
            }
            supply
        })
        .collect();

    // Linear score direction: the weighted axes' balanced coefficients, and
    // in survival ADDITIONALLY a linear upper envelope of the eHP term over
    // the root reachable box [hp0,hp1]×[def0,def1]
    // (survival must prune like the equivalent balanced run). With
    // g(d) = 1/(1 − mitigation(d)) and any line ℓ(d) ≥ g(d) on [d0,d1]:
    //
    //   ehp(hp,def) = hp·g(def) ≤ hp·ℓ(def) ≤ ℓ(d0)·hp + s·h1·(def−d0)
    //
    // (s = ℓ's slope; hp ≤ h1, def ≥ d0) — affine in (hp,def), so the
    // dotted suffix maxima charge every candidate its whole HP/DEF
    // trade-off instead of counting best-HP and best-DEF independently.
    // ONE line can't be tight across the whole box (eHP's curvature), so a
    // FAMILY of tangent lines to g's concave hull joins the direction set
    // below — each globally valid, each tight in its own def region, which
    // is what restores balanced-grade per-candidate breaks. The affine
    // constants ride along as per-direction `score_offset`s.
    // Per-axis optimistic reach at the root — all three arms, each against
    // its own start; the lower edge of every envelope box is the exact
    // start (contributions are non-negative where the families arm).
    let k_root = n.min(9);
    let reach = |s: usize| {
        (start[s]
            + (slot_suffix[0][s] + tables.ub_by_remaining[k_root][s]).min(slot_suffix_unit[0][s]))
        .min(start_amort[s] + slot_suffix_pot[0][s])
    };
    // Optimistic ignore-DEF ceiling at the root: own + every slot's best
    // amortized share (tighter than "every granting set fully stacked" —
    // with several ignore-DEF sets in the corpus that read ≥ 100% and made
    // the direction envelope's mitigation constant pure slack).
    let ig_own = st.damage.as_ref().map_or(0.0, |d| d.ignore_def_own);
    let ig_upper = ig_own + ig_gate_hi + ig_suffix[0];

    // McCormick-affine view of L for the direction envelopes: the product
    // term q·ta·tb ≤ q·(b_hi·ta + a_lo·tb − a_lo·b_hi), valid for
    // ta ≥ start[a] (nonneg contributions) and tb ≤ reach(b) (the root
    // ceiling). Identity when no cross term; agrees with the TRUE L at both
    // anchor corners, so `l_max` (at reach) and `l_start` (at start)
    // computed from it are exact bilinear values.
    let dmg_env: Option<(f64, [f64; STATS])> = st.damage.as_ref().map(|d| {
        let mut c0e = d.c0;
        let mut coeffe = d.coeff;
        if let Some(x) = &d.cross {
            let a_lo = start[x.a].max(0.0);
            let b_hi = reach(x.b).max(0.0);
            coeffe[x.a] += x.q * b_hi;
            coeffe[x.b] += x.q * a_lo;
            c0e -= x.q * a_lo * b_hi;
        }
        (c0e, coeffe)
    });

    let mut score_offset = 0.0;
    // (slope s, line-at-d0 ℓ0) per family member + the box, kept for the
    // direction family after `w` is built.
    let mut env_family: Vec<(f64, f64)> = Vec::new();
    let mut env_box = (0.0f64, 0.0f64, 0.0f64); // (d0, h1, we)
                                                // The damage share's affine-envelope terms (axis, coefficient) + its
                                                // offset — folded into `w` AND into every eHP-family direction (each
                                                // with_score direction must over-approximate the WHOLE score), and into
                                                // the eHP profiles' cover terms.
    let mut dmg_terms: Vec<(usize, f64)> = Vec::new();
    let mut dmg_offset = 0.0;
    // The eHP steep line's own terms (for directions that must cover the
    // whole score but anchor a DIFFERENT damage plane than `w`).
    let mut ehp_terms: Vec<(usize, f64)> = Vec::new();
    let mut ehp_offset = 0.0;
    let w: Option<[f64; STATS]> = {
        let mut v = [0.0; STATS];
        let mut any = false;
        for s in 0..STATS {
            let r = &st.rules[s];
            if r.weight > 0.0 {
                v[s] = r.weight / st.potentials[s].max(1e-9);
                any = true;
            }
        }
        if st.ehp_weight > 0.0 {
            // The anomalous taken factor only ever SHRINKS the denominator
            // with its axes, so eHP is largest at the root's optimistic
            // reach — fold that ceiling as a scalar on `we`, the way the
            // damage planes fold `anom_cap` into `wd`. Scaling `we` reaches
            // the steep line, `ehp_terms`/`ehp_offset`, `env_box` and the
            // whole tangent family at once, so every eHP direction keeps
            // covering the WHOLE score.
            let taken_cap = st.taken_ceiling(reach);
            let we = st.ehp_weight / st.ehp_potential.max(1e-9) / taken_cap;
            let c = st.ehp_curve();
            let rate = c.def_exp_factor / c.def_exp_divisor.max(1e-9);
            let g = |d: f64| 1.0 / (1.0 - c.max_mitigation * (1.0 - (-rate * d).exp())).max(1e-9);
            let gp = |d: f64| {
                let e = (-rate * d).exp();
                let denom = (1.0 - c.max_mitigation * (1.0 - e)).max(1e-9);
                c.max_mitigation * rate * e / (denom * denom)
            };
            let d0 = start[DEF];
            let d1 = reach(DEF).max(d0);
            let h1 = reach(HP).max(0.0);
            // g' is unimodal (rises to the inflection, falls after), so its
            // max on [d0,d1] sits at the clamped inflection point.
            let d_infl = if c.max_mitigation > 0.5 {
                (c.max_mitigation / (1.0 - c.max_mitigation)).ln() / rate
            } else {
                d0
            };
            let beta = gp(d_infl.clamp(d0, d1)).max(0.0);
            if we > 0.0 && h1 > 0.0 && tables.nonneg {
                // The steepest line anchors `w` itself (exact at d0).
                v[HP] += we * g(d0);
                v[DEF] += we * beta * h1;
                score_offset = we * beta * h1 * d0;
                ehp_terms = vec![(HP, we * g(d0)), (DEF, we * beta * h1)];
                ehp_offset = we * beta * h1 * d0;
                any = true;
                env_box = (d0, h1, we);
                // Tangent family: slopes spread geometrically from g'(d1)
                // (tight at the deep-def end) up to β. Each line needs the
                // smallest intercept keeping it ≥ g on the WHOLE box —
                // sampled with a Lipschitz guard, so validity never rests
                // on the grid.
                let s_min = gp(d1).max(1e-12);
                if beta > s_min * 1.0001 && d1 > d0 + 1.0 {
                    const FAMILY: usize = 6;
                    const SAMPLES: usize = 64;
                    let step = (d1 - d0) / SAMPLES as f64;
                    for i in 0..FAMILY {
                        let t = i as f64 / (FAMILY - 1) as f64;
                        let s = s_min * (beta / s_min).powf(t);
                        let mut a = f64::MIN;
                        for j in 0..=SAMPLES {
                            let d = d0 + j as f64 * step;
                            a = a.max(g(d) - s * d);
                        }
                        a += (beta.max(s)) * step * 0.5; // Lipschitz guard
                        env_family.push((s, a + s * d0));
                    }
                }
            }
        }
        if let Some(d) = &st.damage {
            // The cd0 edge of the bilinear envelope needs non-negative
            // future CD contributions — same gate as the eHP family.
            if d.weight > 0.0 && tables.nonneg {
                // Damage's affine envelope over the root box: with
                // crit(t) ≤ 1 + κ·cd (κ = 1 guaranteed, crit cap averaged —
                // exact resp. tight at capped C.RATE) and the bilinear bound
                // L·(1+κ·cd) ≤ (1+κ·cd0)·L + L_max·κ·(cd−cd0) for L ≤ L_max,
                // cd ≥ cd0, the whole share is ≤ an affine form in (L axes,
                // CD) — the dotted suffix maxima then charge each candidate
                // its full formula-vs-crit trade-off, like eHP's HP×DEF
                // lines. Mitigation rides the optimistic constant.
                // A dilution factor only ever SHRINKS as HP grows — its
                // value at the gearless start is the plane's admissible
                // ceiling, folded like the amp/mitigation constants.
                let dil_cap = d.dilution.map_or(1.0, |s| 1.0 + s.max(0.0) / start[HP].max(1.0));
                // The anomalous dealt factor only ever GROWS with its axes —
                // its value at the root's optimistic reach is the ceiling.
                let anom_cap = d.dealt_ceiling(reach);
                let wd = d.weight * amp_cap * dil_cap * anom_cap / d.potential.max(1e-9);
                let m_max = d.through(ig_upper, &st.ehp);
                let kappa = d.kappa();
                let cd0 = start[CD].max(0.0);
                // A cross term rides its McCormick plane (`dmg_env`) — L's
                // affine over-approximation — through the SAME algebra.
                let (c0e, coeffe) = dmg_env.expect("damage scored ⇒ envelope built");
                let l_max =
                    (c0e + (0..STATS).map(|s| coeffe[s] * reach(s).max(0.0)).sum::<f64>()).max(0.0);
                // A Scenario C.DMG delta shifts the crit base point; the
                // clamp keeps it admissible (crit ≤ crit0 + κ·(cd − cd0):
                // max(0,·) is 1-Lipschitz and cd only grows past cd0).
                let crit0 = 1.0 + kappa * (cd0 + d.crit_damage_delta).max(0.0);
                for s in 0..STATS {
                    if coeffe[s] > 0.0 {
                        let c = wd * m_max * crit0 * coeffe[s];
                        v[s] += c;
                        dmg_terms.push((s, c));
                        any = true;
                    }
                }
                if l_max > 0.0 && kappa > 0.0 {
                    let c = wd * m_max * l_max * kappa;
                    v[CD] += c;
                    dmg_terms.push((CD, c));
                    any = true;
                }
                // score ≤ terms·t + wd·m_max·(crit0·c0e − L_max·κ·cd0) — the
                // direction offset is the negation (v·t ≥ score + offset).
                dmg_offset = wd * m_max * (l_max * kappa * cd0 - crit0 * c0e);
                // The rider IS affine: its exact terms at the share's bare
                // weight (no amp, crit, mitigation or dealt factor touches
                // it); `max(0, R) ≤ max(0, c0) + coeff·t` on t ≥ 0.
                if let Some(r) = &d.rider {
                    let wr = d.weight / d.potential.max(1e-9);
                    for s in 0..STATS {
                        if r.coeff[s] > 0.0 {
                            let c = wr * r.coeff[s];
                            v[s] += c;
                            dmg_terms.push((s, c));
                            any = true;
                        }
                    }
                    dmg_offset -= wr * r.c0.max(0.0);
                }
                score_offset += dmg_offset;
            }
        }
        any.then_some(v)
    };
    let mut axis_scale = [0.0f64; STATS];
    let mut score_scale = 0.0f64;
    for (_, cands) in &slots {
        for c in cands {
            for s in 0..STATS {
                axis_scale[s] = axis_scale[s].max(c.pot[s]);
            }
            if let Some(wv) = &w {
                let mut g = 0.0;
                for s in 0..STATS {
                    g += wv[s] * c.pot[s];
                }
                score_scale = score_scale.max(g);
            }
        }
    }
    for v in axis_scale.iter_mut() {
        if *v <= 1e-9 {
            *v = 1.0;
        }
    }
    if score_scale <= 1e-9 {
        score_scale = 1.0;
    }
    ckpt!();
    let mut dirs = build_directions(st, w.as_ref(), &axis_scale, score_scale, score_offset);
    // Survival's tangent family — each line is its own with_score direction:
    // the weighted axes' exact terms plus the line's eHP coefficients.
    {
        let (d0, h1, we) = env_box;
        for &(s, l0) in &env_family {
            let mut terms: Vec<(usize, f64)> = (0..STATS)
                .filter(|&x| st.rules[x].weight > 0.0)
                .map(|x| (x, st.rules[x].weight / st.potentials[x].max(1e-9) / score_scale))
                .collect();
            // Every with_score direction must cover the WHOLE score: the
            // family line covers eHP, the weighted terms the stats, and a
            // scored damage share rides its own envelope terms.
            let dmg = dmg_terms.iter().map(|&(a, c)| (a, c));
            for (axis, c) in [(HP, we * l0), (DEF, we * s * h1)].into_iter().chain(dmg) {
                match terms.iter_mut().find(|(x, _)| *x == axis) {
                    Some((_, tc)) => *tc += c / score_scale,
                    None => terms.push((axis, c / score_scale)),
                }
            }
            dirs.push(Direction {
                terms,
                floor_need: 0.0,
                with_score: true,
                score_offset: we * s * h1 * d0 + dmg_offset,
            });
        }
    }
    // The crit bilinear's SECOND envelope plane. Its concave envelope is
    // the min of exactly two planes: `w` carries (L_max, cd0) — tight for
    // low-crit sheets — and this one carries (L_start, cd_max):
    //   L·(1+κ·cd) ≤ (1+κ·cd_max)·L + L_start·κ·(cd − cd_max)
    // valid for L ≥ L_start (coeff ≥ 0: gear only adds) and cd ≤ cd_max —
    // tight for crit-capped sheets, which is what every crit-floored
    // damage build IS (C.RATE at the cap is the
    // canonical damage config).
    // A Scenario C.DMG delta shifts the whole cd range; the plane's algebra
    // needs the shifted range clamp-free (cd0 + δ ≥ 0 — below that the
    // Lipschitz argument only bounds plane 1), so the rare deep-negative
    // delta simply stands this tightener down. κ = 0 has no cd slope at all
    // and stays valid regardless.
    if let Some(d) = &st.damage {
        if d.weight > 0.0
            && tables.nonneg
            && (d.kappa() == 0.0 || start[CD].max(0.0) + d.crit_damage_delta >= 0.0)
        {
            let dil_cap = d.dilution.map_or(1.0, |s| 1.0 + s.max(0.0) / start[HP].max(1.0));
            // The anomalous dealt factor's ceiling at root reach, same as
            // plane 1 — both planes must cover the whole factored share.
            let anom_cap = d.dealt_ceiling(reach);
            let wd = d.weight * amp_cap * dil_cap * anom_cap / d.potential.max(1e-9);
            let m_max = d.through(ig_upper, &st.ehp);
            let kappa = d.kappa();
            let cd_max = reach(CD).max(start[CD]).max(0.0);
            // Same McCormick-affine L as plane 1 — exact at start, so
            // `l_start` is the true (bilinear) L of the gearless sheet.
            let (c0e, coeffe) = dmg_env.expect("damage scored ⇒ envelope built");
            let l_start = (c0e + (0..STATS).map(|s| coeffe[s] * start[s]).sum::<f64>()).max(0.0);
            let h_max = 1.0 + kappa * (cd_max + d.crit_damage_delta).max(0.0);
            let mut terms: Vec<(usize, f64)> = (0..STATS)
                .filter(|&x| st.rules[x].weight > 0.0)
                .map(|x| (x, st.rules[x].weight / st.potentials[x].max(1e-9) / score_scale))
                .collect();
            let wr = d.weight / d.potential.max(1e-9);
            let rider = d.rider.map_or([0.0; STATS], |r| r.coeff);
            let plane: Vec<(usize, f64)> = (0..STATS)
                .filter(|&x| coeffe[x] > 0.0)
                .map(|x| (x, wd * m_max * h_max * coeffe[x]))
                .chain((kappa > 0.0 && l_start > 0.0).then_some((CD, wd * m_max * l_start * kappa)))
                // The rider's exact affine terms, as on plane 1.
                .chain((0..STATS).filter(|&x| rider[x] > 0.0).map(|x| (x, wr * rider[x])))
                .collect();
            for (axis, c) in ehp_terms.iter().copied().chain(plane) {
                match terms.iter_mut().find(|(x, _)| *x == axis) {
                    Some((_, tc)) => *tc += c / score_scale,
                    None => terms.push((axis, c / score_scale)),
                }
            }
            let offset = ehp_offset + wd * m_max * (l_start * kappa * cd_max - h_max * c0e)
                - wr * d.rider.map_or(0.0, |r| r.c0.max(0.0));
            dirs.push(Direction {
                terms: terms.clone(),
                floor_need: 0.0,
                with_score: true,
                score_offset: offset,
            });
            // Plane-1 × floor couplings, mirroring what build_directions
            // gives the `w` plane: crit-capped damage builds are exactly
            // where plane 1 is tight, and their floors are exactly what
            // must be charged jointly with the score.
            let floors: Vec<(usize, f64)> =
                (0..STATS).filter_map(|s| st.rules[s].min.map(|m| (s, m))).collect();
            let coupled = |extra: &[(usize, f64)], need: f64| -> Direction {
                let mut t = terms.clone();
                for &(a, c) in extra {
                    match t.iter_mut().find(|(x, _)| *x == a) {
                        Some((_, tc)) => *tc += c,
                        None => t.push((a, c)),
                    }
                }
                Direction { terms: t, floor_need: need, with_score: true, score_offset: offset }
            };
            if !floors.is_empty() {
                let scaled: Vec<(usize, f64)> =
                    floors.iter().map(|&(f, _)| (f, 1.0 / axis_scale[f])).collect();
                let need: f64 = floors.iter().map(|&(f, m)| m / axis_scale[f]).sum();
                dirs.push(coupled(&scaled, need));
                for &(f, m) in &floors {
                    dirs.push(coupled(&[(f, 1.0 / axis_scale[f])], m / axis_scale[f]));
                }
            }
        }
    }

    // Dotted suffix tables per direction (see the Search field docs).
    let mut dir_cand_eff = Vec::with_capacity(dirs.len());
    let mut dir_cand_pot = Vec::with_capacity(dirs.len());
    let mut dir_cand_unit = Vec::with_capacity(dirs.len());
    let mut dir_slot_eff = Vec::with_capacity(dirs.len());
    let mut dir_slot_pot = Vec::with_capacity(dirs.len());
    let mut dir_slot_unit = Vec::with_capacity(dirs.len());
    let mut dir_ub = Vec::with_capacity(dirs.len());
    for dir in &dirs {
        let dot = |v: &[f64; STATS]| sparse_dot(&dir.terms, v);
        let mut cand_eff: Vec<Vec<f64>> = Vec::with_capacity(n);
        let mut cand_pot: Vec<Vec<f64>> = Vec::with_capacity(n);
        let mut cand_unit: Vec<Vec<f64>> = Vec::with_capacity(n);
        for (_, cands) in &slots {
            let m = cands.len();
            let mut ce = vec![0.0f64; m];
            let mut cp = vec![0.0f64; m];
            let mut cu = vec![0.0f64; m];
            for i in (0..m).rev() {
                let (mut e, mut p, mut u) = if i + 1 < m {
                    (ce[i + 1], cp[i + 1], cu[i + 1])
                } else {
                    (f64::MIN, f64::MIN, f64::MIN)
                };
                e = e.max(dot(&cands[i].eff));
                p = p.max(dot(&cands[i].pot));
                u = u.max(dot(&cands[i].pot_unit));
                ce[i] = e;
                cp[i] = p;
                cu[i] = u;
            }
            cand_eff.push(ce);
            cand_pot.push(cp);
            cand_unit.push(cu);
        }
        let mut slot_eff = vec![0.0f64; n + 1];
        let mut slot_pot = vec![0.0f64; n + 1];
        let mut slot_unit = vec![0.0f64; n + 1];
        for k in (0..n).rev() {
            slot_eff[k] = slot_eff[k + 1] + cand_eff[k][0];
            slot_pot[k] = slot_pot[k + 1] + cand_pot[k][0];
            slot_unit[k] = slot_unit[k + 1] + cand_unit[k][0];
        }
        let mut ub = [0.0f64; 10];
        for (k, u) in ub.iter_mut().enumerate() {
            *u = dot(&tables.ub_by_remaining[k]);
        }
        dir_cand_eff.push(cand_eff);
        dir_cand_pot.push(cand_pot);
        dir_cand_unit.push(cand_unit);
        dir_slot_eff.push(slot_eff);
        dir_slot_pot.push(slot_pot);
        dir_slot_unit.push(slot_unit);
        dir_ub.push(ub);
    }

    let mut score_axes: Vec<usize> = (0..STATS).filter(|&s| st.rules[s].weight > 0.0).collect();
    if st.ehp_weight > 0.0 {
        // HP/DEF through the curve AND every folded taken axis: an axis the
        // score reads but this list omits never gets an optimistic value in
        // the `opt` fill, so the score bound would read its RUNNING total
        // and UNDER-estimate — an inadmissible bound that silently prunes
        // true optima.
        for s in 0..STATS {
            if st.ehp_axis(s) && !score_axes.contains(&s) {
                score_axes.push(s);
            }
        }
    }
    if let Some(d) = &st.damage {
        if d.weight > 0.0 {
            for s in 0..STATS {
                let crit_axis = d.reads_axis(s);
                if (d.formula_axis(s) || crit_axis) && !score_axes.contains(&s) {
                    score_axes.push(s);
                }
            }
        }
    }
    // The joint curved-share profiles. When both curves are scored, each
    // profile covers the OTHER share at check time by its node-refined
    // corner value — never an undercount, so both stay armed.
    let damage_scored = st.damage.as_ref().is_some_and(|d| d.weight > 0.0);
    // Floor axes folded into the profile points — prefer floors the score
    // does NOT drive (they decouple hardest from a score-only bound), up
    // to PROFILE_FLOORS; the rest ride the classic direction bounds.
    // Required sets go FIRST (see [`floor_pot`]): their count is the one
    // coupling no direction bound can express.
    // The bucketed constraint floors below pick from `stat_floors`, not
    // from this list: a required set taking a fold slot must not cost a
    // stat floor its own 2D frontier.
    let stat_floors: Vec<(usize, f64)> = {
        let mut fl: Vec<(usize, f64)> =
            (0..STATS).filter_map(|s| st.rules[s].min.map(|m| (s, m))).collect();
        fl.sort_by_key(|&(s, _)| score_axes.contains(&s));
        fl.truncate(PROFILE_FLOORS);
        fl
    };
    let profile_floors: Vec<(usize, f64)> = required_dense
        .iter()
        .map(|&(si, need)| (STATS + si, f64::from(need)))
        .chain(stat_floors.iter().copied())
        .take(PROFILE_FLOORS)
        .collect();
    // Profile building is the run's own calibration sample: its cost scales
    // with everything that makes a search expensive (slot widths, bucket
    // resolution, armed profile count) and it is measured on THIS machine,
    // so the preliminaries budget derived from it needs no absolute number.
    let prep_started = std::time::Instant::now();
    // The profile DP is the longest callback-free stretch on damage_hard
    // configs (~4 s total on the sieg fixture, `phase_trace`) —
    // checkpoint before it and between the individual frontier builds.
    ckpt!();
    let mut profiles: Vec<CurveProfile> = Vec::new();
    if st.ehp_weight > 0.0 {
        let we_scale = st.ehp_weight / st.ehp_potential.max(1e-9);
        let c = st.ehp_curve();
        let rate = c.def_exp_factor / c.def_exp_divisor.max(1e-9);
        let mm = c.max_mitigation;
        for (amort, def_total) in
            [(false, slot_suffix_unit[0][DEF]), (true, slot_suffix_pot[0][DEF])]
        {
            profiles.extend(CurveProfile::build(
                &slots,
                EHP_PROFILE_BUCKETS,
                DEF,
                def_total,
                |delta| ProfileKind::Ehp {
                    we_scale,
                    rate,
                    max_mitigation: mm,
                    edge_decay: (0..=EHP_PROFILE_BUCKETS)
                        .map(|b| (-rate * b as f64 * delta).exp())
                        .collect(),
                },
                |pot| pot[HP],
                |_| 0.0,
                |_| 1.0,
                &[0.0; STATS],
                &profile_floors,
                st,
                amort,
                &mut || on_progress(keepalive()),
            ));
        }
    }
    if let Some(d) = &st.damage {
        // A DILUTION rides fine: its node-level ceiling (`dil_node`, at exact
        // running HP) multiplies the damage arms like the mitigation ceiling
        // — root-loose, admissible, and it tightens exactly where the nodes
        // are. A cross-term L is not per-candidate additive, so its profiles
        // walk an additive cover of it instead.
        let forms = match d.cross {
            None => vec![(d.c0, d.coeff, None)],
            Some(x) => d.product_covers(x, &start, reach),
        };
        for (c0, coeff, square) in forms {
            if d.weight <= 0.0 {
                break;
            }
            // Mitigation is NOT folded here — the node check multiplies the
            // per-class/depth-refined factor in, which is what makes the
            // damage profile actually cut (the root-level ig ceiling alone
            // left the bound several × above every floor).
            let wm = d.weight / d.potential.max(1e-9);
            let kappa = d.kappa();
            let cd_delta = d.crit_damage_delta;
            let rider = d.rider.map_or([0.0; STATS], |r| r.coeff.map(|c| wm * c.max(0.0)));
            // The BUCKETED constraint floors, hardest-first by relative
            // gear need at the root: EACH binding floor gets its own 2D
            // frontier per arm (that axis bucketed, the others folded).
            // With two hard floors (Siegfrund SPD≥300 + C.RATE≥100%) a
            // single bucketed axis left the other floor's trade-off to the
            // folded point floors — that corner kept the double-floor case
            // flat while the single-floor case flew (measured).
            // The per-depth profile hint orders the killers first, so the
            // extra arms cost one O(1) gate each when they don't cut.
            let rel = |&(ax, m): &(usize, f64)| -> f64 {
                (m - start[ax]) / (reach(ax) - start[ax]).max(1e-9)
            };
            let mut cfls: Vec<(usize, f64)> =
                stat_floors.iter().filter(|&&(a, m)| m > start[a]).copied().collect();
            cfls.sort_by(|x, y| rel(y).total_cmp(&rel(x)));
            // A SECOND bucketed floor doubles the profile count (build time
            // and per-node scans) — worth it only on hard runs, where the
            // two floors' trade-off against damage is what the folded point
            // floors can't charge jointly.
            cfls.truncate(if damage_hard { 2 } else { 1 });
            let gain = |pot: &[f64; STATS]| -> f64 {
                (0..STATS).map(|s| coeff[s] * pot[s].max(0.0)).sum()
            };
            let extra = |c: &Cand| ig_amort_share[c.set_idx];
            let ampf = |c: &Cand| amp_amort_share[c.set_idx];
            for (amort, cd_total) in
                [(false, slot_suffix_unit[0][CD]), (true, slot_suffix_pot[0][CD])]
            {
                ckpt!();
                if cfls.is_empty() {
                    profiles.extend(CurveProfile::build(
                        &slots,
                        DMG_PROFILE_BUCKETS,
                        CD,
                        cd_total,
                        |delta| ProfileKind::Damage {
                            wm,
                            kappa,
                            c0,
                            coeff,
                            delta,
                            cd_delta,
                            square,
                        },
                        gain,
                        extra,
                        ampf,
                        &rider,
                        &profile_floors,
                        st,
                        amort,
                        &mut || on_progress(keepalive()),
                    ));
                } else {
                    // One resolution for every run — the hard/easy split
                    // died with the fine grid (see [`DMG2_PROFILE_BUCKETS`]).
                    let res = (DMG2_PROFILE_BUCKETS, DMG_CFLOOR_BUCKETS);
                    for &cf in &cfls {
                        ckpt!();
                        profiles.extend(CurveProfile::build2(
                            &slots,
                            CD,
                            cd_total,
                            |delta| ProfileKind::Damage {
                                wm,
                                kappa,
                                c0,
                                coeff,
                                delta,
                                cd_delta,
                                square,
                            },
                            gain,
                            extra,
                            ampf,
                            &rider,
                            cf,
                            &profile_floors,
                            st,
                            amort,
                            res,
                            &mut || on_progress(keepalive()),
                        ));
                    }
                }
            }
        }
    }
    let prep_cost = prep_started.elapsed();
    let ndirs = dirs.len();
    let floor_axes: Vec<usize> = (0..STATS).filter(|&s| st.rules[s].min.is_some()).collect();
    // Leaf picks (pool indices) → per-depth candidate indices, for the
    // incumbent descent.
    let mut pool_ci = vec![(u32::MAX, u32::MAX); pool.len()];
    for (d, (_, cands)) in slots.iter().enumerate() {
        for (ci, c) in cands.iter().enumerate() {
            pool_ci[c.pool_idx] = (d as u32, ci as u32);
        }
    }

    // The incumbent and the stop flag outlive every worker of the parallel
    // root split below (they are what the workers SHARE), so they are owned
    // by this frame and only borrowed by the searches.
    let tie_mode = !st.tie_breakers.is_empty();
    let tie_tol = effective_tie_tolerance(st);
    let cancelled = AtomicBool::new(false);

    let mut search = Search {
        pool,
        fixed,
        sets,
        ctx,
        slots: &slots,
        start,
        // The per-candidate tables go behind Arcs HERE, once, so every
        // parallel worker shares this single copy (see `fork`).
        slot_suffix: Arc::new(slot_suffix),
        cand_suffix: Arc::new(cand_suffix),
        slot_suffix_pot: Arc::new(slot_suffix_pot),
        cand_suffix_pot: Arc::new(cand_suffix_pot),
        slot_suffix_unit: Arc::new(slot_suffix_unit),
        cand_suffix_unit: Arc::new(cand_suffix_unit),
        suffix_slots,
        required_supply: Arc::new(required_supply),
        frontier: vec![(0, 1); n],
        set_deltas,
        seed_counts: counts.clone(),
        counts,
        los_pts,
        count_no_set: required_dense.iter().any(|&(si, _)| si == 0),
        required_dense,
        nonneg: tables.nonneg,
        ub_by_remaining: tables.ub_by_remaining,
        dirs: &dirs,
        dir_cand_eff: Arc::new(dir_cand_eff),
        dir_cand_pot: Arc::new(dir_cand_pot),
        dir_cand_unit: Arc::new(dir_cand_unit),
        dir_slot_eff,
        dir_slot_pot,
        dir_slot_unit,
        dir_ub,
        dir_running: vec![vec![0.0; ndirs]; n + 1],
        dir_running_amort: vec![vec![0.0; ndirs]; n + 1],
        score_axes,
        score_scale,
        ig_by_count,
        amp_by_count,
        amp_amort_share,
        amp_suffix,
        amp_cap,
        ig_amort_share,
        ig_suffix,
        cand_ig_sfx: Arc::new(cand_ig_sfx),
        cand_amp_sfx: Arc::new(cand_amp_sfx),
        cover_pot: Arc::new(cover_pot),
        cover_unit: Arc::new(cover_unit),
        grant_dense,
        collect: None,
        set_slot_avail,
        ig_reach,
        amp_reach,
        ig_own,
        ig_gate_hi,
        amp_gate_hi,
        profile_hints: vec![vec![0; n + 1]; profiles.len()],
        set_last: Arc::new(
            slots
                .iter()
                .map(|(_, cands)| {
                    let mut last = vec![0usize; set_ids.len() + 1];
                    for (i, c) in cands.iter().enumerate() {
                        last[c.set_idx] = i + 1;
                    }
                    last
                })
                .collect(),
        ),
        dir_hint: vec![0; n + 1],
        dir_quiet: vec![0; n + 1],
        prof_hint: vec![0; n + 1],
        sfx_quiet: vec![0; n + 1],
        stats: SearchStats::new(profiles.len()),
        profiles: &profiles,
        tie_mode,
        pool_ci,
        st,
        inc: incumbent,
        cancelled: &cancelled,
        evaluated: 0,
        checked: 0,
        visited: 0,
        // Seed until the driver flips it: everything before the wave loop
        // (entry poll, warm start, minis) is the finding-fast stage.
        phase: SearchPhase::Seed,
    };

    // One more poll before the warm start (its own polls take over inside).
    ckpt!();

    // Warm start: greedy dives — an eHP-scored run by the true score first
    // (fixed λs mis-rank under eHP's curvature), then the score direction,
    // each floor axis, and their scaled couplings — the score floor cuts
    // from node one.
    let mut dive_rules: Vec<DiveRule> = Vec::new();
    if st.ehp_weight > 0.0 || damage_scored {
        dive_rules.push(DiveRule::Score);
    }
    if let Some(wv) = &w {
        dive_rules.push(DiveRule::Lambda(*wv));
    }
    for &f in &floor_axes {
        let mut v = [0.0; STATS];
        v[f] = 1.0;
        dive_rules.push(DiveRule::Lambda(v));
    }
    if !floor_axes.is_empty() {
        let mut fl = [0.0; STATS];
        for &f in &floor_axes {
            fl[f] = 1.0 / axis_scale[f];
        }
        if let Some(wv) = &w {
            let mut c = fl;
            for s in 0..STATS {
                c[s] += wv[s] / score_scale;
            }
            dive_rules.push(DiveRule::Lambda(c));
        }
        if floor_axes.len() > 1 {
            dive_rules.push(DiveRule::Lambda(fl));
        }
    }
    let warm_started = std::time::Instant::now();
    // Mini-search seeding (floored damage runs on big pools): the exact
    // machinery re-run on a per-slot SHORTLIST — the head of each slot's
    // order, the top floor donors per floor axis, and the best pieces of
    // every grant set (ig/amp sets couple through the mitigation term, so
    // the order's own-gain key under-ranks them). Bounds prune a narrow
    // pool orders of magnitude harder, so a bounded-work recursive call
    // lands a near-optimal top-N that the local-search warm start provably
    // can't reach (pair descent stalled 23% under the double-floor optimum,
    // measured); its builds seed the heap, and the main search
    // then cuts against a strong floor from node one. Work-capped by
    // CHECKED count (deterministic), recursion-guarded by pool size, and
    // additionally by WALL CLOCK: per-check cost swings ~40× with the
    // profile machinery, so a check budget alone bounds nothing a user
    // feels. Measured (synthetic `few sets` pool): the seeding
    // phase ate 141.8 s of a 150 s run and left the search 8 s — the same
    // pool the pre-speedup solver PROVED COMPLETE in 115 s. The seed only
    // has to arm the bounds; past that it is competing with the search it
    // exists to help.
    let budget = prep_budget(prep_cost);
    let mini_seed = purpose == Purpose::Search
        && !budget.is_zero()
        && st.damage.as_ref().is_some_and(|d| d.weight > 0.0)
        && (0..STATS).any(|s| st.rules[s].min.is_some());
    if mini_seed {
        const TOP: usize = 24;
        const PER_FLOOR: usize = 8;
        // 3 per slot per grant set: the family minis below FORCE a grant
        // set — two per slot starved their required-count builds of stat
        // choice.
        const PER_GRANT_SET: usize = 3;
        const MINI_CHECKS: u64 = 40_000_000;
        let grant_sets: Vec<i64> =
            st.damage.as_ref().map_or(Vec::new(), DamageObjective::damage_grant_sets);
        let floor_axes_all: Vec<usize> =
            (0..STATS).filter(|&s| st.rules[s].min.is_some()).collect();
        let mut sub_idx: Vec<usize> = Vec::new();
        for (_, cands) in search.slots {
            let mut keep = top_and_per_floor(cands, TOP, PER_FLOOR, &floor_axes_all);
            for &gs in &grant_sets {
                // Slot order is best-first, so the first PER_GRANT_SET
                // members seen (kept or not) are the set's best here.
                let mut seen = 0;
                for (i, c) in cands.iter().enumerate() {
                    if c.set != gs {
                        continue;
                    }
                    if !keep.contains(&i) {
                        keep.push(i);
                    }
                    seen += 1;
                    if seen >= PER_GRANT_SET {
                        break;
                    }
                }
            }
            sub_idx.extend(keep.iter().map(|&i| cands[i].pool_idx));
        }
        // The minis' own deadline is a SHARE of the budget, not all of it
        // (see [`SEED_BUDGET_SHARE`]) — seeding is appetite-bound on
        // damage-hard shapes and would otherwise starve the waves to zero.
        let seed_deadline = warm_started + budget.mul_f64(SEED_BUDGET_SHARE);
        // ...and the OPEN mini is appetite-bound in exactly the same way, so
        // it gets its own earlier deadline: it would otherwise spend the
        // whole seeding slice and leave the per-family minis — the ones that
        // go straight at a grant set's ladder — with nothing (the family
        // minis never ran at all on a 4× Stone Skin
        // damage run, and the 4-Lethal optimum surfaced only when the
        // exhaustive pass reached it ~130 s in; given a slice, the Lethal
        // family mini finds it in seconds).
        let open_deadline = warm_started + budget.mul_f64(SEED_BUDGET_SHARE * OPEN_MINI_SHARE);
        if sub_idx.len() * 2 < pool.len() {
            let sub_pool: Vec<Piece> = sub_idx.iter().map(|&i| pool[i].clone()).collect();
            // Each mini's builds go into the RUN's list the moment that mini
            // ends — they are legal builds of the open run (a required set
            // only narrows; offer_idx re-checks legality).
            // Keyed by the piece's full identity (see [`same_pieces`]): by id
            // alone, a theorycrafted artifact's last-listed variant stood in
            // for the one the mini actually picked.
            let fixed_ids: std::collections::HashSet<i64> = fixed.iter().map(|p| p.id).collect();
            type PieceKey = (i64, Option<String>, Option<PieceShape>);
            let mut by_id: HashMap<PieceKey, (usize, usize)> = HashMap::new();
            for (d, (_, cands)) in slots.iter().enumerate() {
                for (ci, c) in cands.iter().enumerate() {
                    let p = &pool[c.pool_idx];
                    by_id.insert((p.id, p.ascend_variant.clone(), p.shape), (d, ci));
                }
            }
            let offer_builds = |search: &mut Search<'_>, builds: &[Build]| {
                for b in builds {
                    let mut idx = vec![usize::MAX; search.slots.len()];
                    let mut ok = true;
                    for (k, &pid) in b.piece_ids.iter().enumerate() {
                        if fixed_ids.contains(&pid) {
                            continue;
                        }
                        let key = (
                            pid,
                            b.ascends.get(k).cloned().flatten(),
                            b.shapes.get(k).copied().flatten(),
                        );
                        match by_id.get(&key) {
                            Some(&(d, ci)) => idx[d] = ci,
                            None => {
                                ok = false;
                                break;
                            }
                        }
                    }
                    if ok && idx.iter().all(|&v| v != usize::MAX) {
                        search.offer_idx(&idx);
                    }
                }
            };
            // Stage-local progress for the Seed walks: share of the seeding
            // BUDGET spent (wall clock) — the check caps can end a mini
            // earlier; the bar then simply jumps ahead with the phase.
            let seed_started = std::time::Instant::now();
            let seed_secs =
                seed_deadline.saturating_duration_since(seed_started).as_secs_f64().max(1e-9);
            // A mini's own report knows only ITS list: a family mini forced
            // onto one grant set streamed builds far below what the run had
            // already found, and Results showed them as the top rows until
            // the next mini or the search took over (a weaker set
            // "jumping up" in Results). The report
            // therefore carries the run's list merged with the mini's.
            let mut seed_progress = |p: Progress<'_>| {
                let frac = (seed_started.elapsed().as_secs_f64() / seed_secs).min(1.0);
                let mini_top = p.top;
                let top = || {
                    let mut all = ranked_builds(incumbent.snapshot(), pool, fixed, sets, ctx, st);
                    for b in mini_top() {
                        if !all.iter().any(|a| same_pieces(a, &b)) {
                            all.push(b);
                        }
                    }
                    all.sort_by(|a, b| b.score.total_cmp(&a.score));
                    all.truncate(st.top_n.max(1));
                    all
                };
                let best = if incumbent.is_empty() { p.best } else { p.best.max(incumbent.best()) };
                on_progress(Progress { covered: frac, best, top: &top, ..p })
            };
            let sub_out = optimize_sub(
                &sub_pool,
                fixed,
                sets,
                ctx,
                st,
                MINI_CHECKS,
                open_deadline,
                &mut seed_progress,
            );
            if !sub_out.complete
                && sub_out.checked < MINI_CHECKS
                && std::time::Instant::now() < open_deadline
            {
                // Cancelled from outside (not the work cap, and not its own
                // earlier deadline) — bail out with what we have; the caller
                // is done with this run.
                search.cancel();
            }
            offer_builds(&mut search, &sub_out.builds);
            // Per-grant-set FAMILY minis (derive
            // the ignore-DEF level the optimum needs and go straight
            // there): the strongest damage builds stack ONE grant set's
            // ladder, and a required-set mini prunes orders harder than
            // the open search — each family's near-best lands in seconds.
            // Families ranked by their best reachable mitigation × amp
            // factor at a worn count the slots can actually supply.
            const GRANT_MINIS: usize = 3;
            const GRANT_MINI_CHECKS: u64 = 8_000_000;
            if !search.is_cancelled() {
                if let Some(d) = &st.damage {
                    let mut per_set_slots: HashMap<i64, u32> = HashMap::new();
                    for (_, cands) in search.slots {
                        let mut seen: Vec<i64> = Vec::new();
                        for c in cands {
                            if c.set != 0 && !seen.contains(&c.set) {
                                seen.push(c.set);
                            }
                        }
                        for s in seen {
                            *per_set_slots.entry(s).or_insert(0) += 1;
                        }
                    }
                    // Slots the run's OWN required sets already claim. A
                    // family needing more than what is left over cannot be
                    // worn beside them, so ranking it at that count picks a
                    // mini that can only come back empty — and the minis are
                    // a top-N list, so an unreachable family does not merely
                    // waste its own probe, it EVICTS a reachable one (a run
                    // requiring 4× Stone Skin never
                    // probed Lethal or Savage — both feasible at 4 — because
                    // three families ranked above them at counts of 6 and 9
                    // that the four committed slots had already ruled out;
                    // the 4-Lethal optimum then waited for the exhaustive
                    // pass and arrived ~130 s in).
                    let searched_slots = search.slots.len() as u32;
                    let claimed: u32 = st.required_sets.iter().map(|&(_, n)| n).sum();
                    let free = searched_slots.saturating_sub(claimed);
                    let mut families: Vec<(f64, i64, u32)> = d
                        .set_grants
                        .iter()
                        .filter_map(|g| {
                            // Never more than the slots that can supply it,
                            // and never more than the run has left to give.
                            let avail = per_set_slots
                                .get(&g.set)
                                .copied()
                                .unwrap_or(0)
                                .min(9)
                                .min(free.max(1));
                            let mut best = (0.0f64, 0u32);
                            for n in 1..=avail as usize {
                                let v = d.through(d.ignore_def_own + g.ig[n], &st.ehp)
                                    * (1.0 + g.dmg_mul[n].max(0.0));
                                if v > best.0 {
                                    best = (v, n as u32);
                                }
                            }
                            (best.1 > 0).then_some((best.0, g.set, best.1))
                        })
                        .collect();
                    families.sort_by(|a, b| b.0.total_cmp(&a.0));
                    for &(_, set, need) in families.iter().take(GRANT_MINIS) {
                        if std::time::Instant::now() >= seed_deadline {
                            break; // seeding budget spent — let the search run
                        }
                        let mut st_g = st.clone();
                        st_g.required_sets.push((set, need));
                        let g_out = optimize_sub(
                            &sub_pool,
                            fixed,
                            sets,
                            ctx,
                            &st_g,
                            GRANT_MINI_CHECKS,
                            seed_deadline,
                            &mut seed_progress,
                        );
                        if !g_out.complete
                            && g_out.checked < GRANT_MINI_CHECKS
                            && std::time::Instant::now() < seed_deadline
                        {
                            search.cancel();
                            break;
                        }
                        offer_builds(&mut search, &g_out.builds);
                    }
                }
            }
        }
    }
    // A test of the sweep must not pass on what the seeding found.
    let bare = by_rounds || cfg!(test) && purpose == Purpose::Maximum;
    if !search.is_cancelled() && !bare {
        // The warm start polls between its work units so a cancel lands in
        // moments; its reports carry no counts (evaluated/best would need
        // &search, which warm_start holds mutably).
        let mut warm_keep = || on_progress(keepalive());
        search.warm_start(&dive_rules, &mut warm_keep);
    }
    let from = layers::From { threads, start: &start, start_amort: &start_amort };
    search.stats.warm_secs = warm_started.elapsed().as_secs_f64();
    search.stats.warm_best = if incumbent.is_empty() { f64::MIN } else { incumbent.best() };
    search.stats.warm_floor = incumbent.floor().unwrap_or(f64::MIN);

    let mut picks = Vec::new();
    // Near-greedy discrepancy waves first (see [`LDS_WAVES`]): a cancelled
    // run's best-so-far then comes from the promising rings around the
    // greedy spine instead of one root subtree's depths — and the finds
    // arm the exhaustive pass's floor before its expensive regions.
    //
    // Each wave RE-WALKS the tree, so they only pay off when the exhaustive
    // pass is long enough that a user might cancel it. On a search the plain
    // bounds finish in seconds the re-walks ARE the runtime (measured:
    // a 3-set synthetic pool went from COMPLETE in 100 s to
    // capped). Rather than guess that from a static size estimate — raw
    // combination counts say nothing about how hard a pool PRUNES — the
    // waves get the preliminaries budget's tail: at least the slice the
    // seed minis may not touch (see [`SEED_BUDGET_SHARE`]), more when
    // seeding finished early. A run that finishes fast never reaches an
    // expensive wave; a run that would walk for minutes gets its
    // near-greedy rings covered early, which is exactly when a cancelled
    // run needs them.
    let wave_deadline = warm_started + budget;
    // The waves' own clock, for the stage bar: this stage ends when the
    // budget does, so its progress is elapsed-over-budget (see the callback).
    let wave_started = std::time::Instant::now();
    let wave_secs = wave_deadline.saturating_duration_since(wave_started).as_secs_f64().max(1e-9);
    search.phase = SearchPhase::Waves;
    for &wave in LDS_WAVES.iter() {
        if bare || search.is_cancelled() || std::time::Instant::now() >= wave_deadline {
            break;
        }
        // The deadline binds INSIDE a wave too — one ring on a wide pool can
        // outlast the whole budget on its own. Budget expiry and a real
        // cancel both surface as `cancelled`, so track which happened:
        // only a user cancel may stop the exhaustive pass.
        let mut user_cancelled = false;
        search.dfs(
            0,
            start,
            start_amort,
            &mut picks,
            &mut |p: Progress<'_>| {
                // Stage-local progress: share of the wave BUDGET spent, not of
                // the waves walked.
                //
                // "Wave index + this wave's sweep" described the work, and the
                // work is not what ends this stage — the deadline is. A run whose
                // budget expired during wave 1 of 3 abandoned the stage at ~33%
                // and jumped to stage 4, so the bar promised a completion the
                // stage never intended. Time is the
                // thing that actually runs out here, so time is what the bar
                // shows: it reaches 100% exactly when the stage hands over.
                //
                // The waves can still finish EARLY (all three rings swept inside
                // the budget), and then the bar jumps to full with the phase —
                // the honest direction for a surprise, unlike stalling short.
                let frac = wave_started.elapsed().as_secs_f64() / wave_secs;
                if !on_progress(Progress { covered: frac.min(1.0), ..p }) {
                    user_cancelled = true;
                    return false;
                }
                std::time::Instant::now() < wave_deadline
            },
            wave,
        );
        if search.is_cancelled() {
            // A wave that stopped on the BUDGET must not stop the exhaustive
            // pass — only a real user cancel does. Re-arm the shared flag
            // accordingly (it is the same flag every worker will read).
            cancelled.store(user_cancelled, AtomicOrdering::Relaxed);
            break;
        }
    }
    search.phase = SearchPhase::Exhaustive;
    // 0.0 when the run never got here: the preliminaries prove nothing, so
    // "no coverage" is the honest reading of a run cancelled before this.
    let mut covered = 0.0;
    if !search.is_cancelled() {
        // A ghost or a mini keeps the plain walk: it runs on a budget and
        // over a shortlist.
        let (proven, settled) = if purpose == Purpose::Maximum && search.layers_fit() {
            let proven = layers::walk(&mut search, from, &mut on_progress);
            (proven, f64::from(u8::from(proven)))
        } else if by_rounds && search.rounds_fit() {
            layers::rounds(&mut search, from, &mut on_progress)
        } else {
            (false, 0.0)
        };
        covered = if proven || search.is_cancelled() {
            settled
        } else if by_rounds {
            // Nothing to prove with: the plain walk beside it goes on.
            search.cancel();
            settled
        } else {
            run_exhaustive(&mut search, threads, start, start_amort, &mut picks, &mut on_progress)
        };
    }

    let evaluated = search.evaluated;
    let checked = search.checked;
    let stats = std::mem::replace(&mut search.stats, SearchStats::new(0));
    let complete = !search.is_cancelled();
    drop(search);

    // The incumbent keeps its list best-first.
    let builds = ranked_builds(incumbent.snapshot(), pool, fixed, sets, ctx, st);

    Outcome {
        builds,
        evaluated,
        checked,
        complete,
        covered,
        reduction,
        stats,
        tie_tolerance: tie_tol,
    }
}

/// Puts the slots that can add most to the hardest floor first, so a build that
/// cannot reach it shows early. The hardest is the one that needs the largest
/// share of all the slots can add. Without a floor the order stays. Measured on
/// ten 4-piece Stone Skin builds: with an SPD floor the best known build came
/// within seconds, for some up to 14% above what the widest slot first found.
fn order_by_hardest_floor(slots: &mut [(u8, Vec<Cand>)], st: &Settings, ctx: &ChampionCtx) {
    let most = |c: &[Cand], s: usize| c.iter().map(|c| c.eff[s]).fold(0.0, f64::max);
    let has = ctx.gearless();
    let hardest = (0..STATS)
        .filter_map(|s| {
            let owes = st.rules[s].min? - has[s];
            let all: f64 = slots.iter().map(|(_, c)| most(c, s)).sum();
            (owes > 0.0).then(|| (s, owes / all.max(1e-9)))
        })
        .max_by(|a, b| a.1.total_cmp(&b.1));
    if let Some((s, _)) = hardest {
        slots.sort_by(|a, b| most(&b.1, s).total_cmp(&most(&a.1, s)));
    }
}

/// How many work units per worker the split aims for. One unit is
/// indivisible, so the pass can never beat `total_work / longest_unit` —
/// splitting on ROOT candidates alone made that ceiling the wall on the runs
/// that matter. Measured: the Nais case completed exactly ONE of
/// its 347 root subtrees in 120 s at 32 threads (the other 31 workers were
/// each still inside their first), so coverage sat at 1/347 and more cores
/// bought nothing they could prove. Titus, which does complete, showed the
/// same wall more mildly: 226 roots, longest 18.9 s of 180.5 s total — a
/// 9.6× ceiling against a measured 5.8-6.0×.
///
/// Enough units that the tail is small; not so many that the per-unit setup
/// (a prefix re-walk) shows up. The planner grows the prefix one depth at a
/// time until it clears this, so an easy run keeps whole-root units.
const UNITS_PER_WORKER: usize = 24;

/// Floor on the unit count, whatever the worker count asks for. The root
/// slot is wide enough (hundreds of candidates) that `UNITS_PER_WORKER`
/// alone is satisfied WITHOUT splitting deeper — and those units are then
/// whole root subtrees, which is exactly the wall this exists to clear.
///
/// It is not free: a finer unit re-walks its prefix, and the last worker's
/// straggler is a smaller share of a bigger pile. Measured on
/// titus (completes, so wall clock is honest), old root-only split vs this
/// one: 32 threads 25.0 s → 19.3 s (+30%), but 8 threads 44.3 s → 47.6 s
/// (−7%). So the floor applies only where the ceiling actually binds — many
/// workers — and a small split keeps the coarse units that suit it.
const MIN_UNITS: usize = 4096;

/// Deepest a split prefix may go (see [`split_prefixes`]) — also the inline
/// bookkeeping array size in `unit_subtree`.
const MAX_SPLIT_DEPTH: usize = 3;

/// Worker count from which [`MIN_UNITS`] applies. Below it the critical path
/// is not what limits the pass (there are more root subtrees than workers by
/// a wide margin), so the extra prefix walks are pure cost.
const FINE_SPLIT_WORKERS: usize = 12;

/// Candidate-index prefixes that partition the space, sized for `workers`.
/// Depth 0 alone is the classic root split; each extra depth multiplies the
/// unit count by that slot's width, so the loop stops as soon as there are
/// enough. Every prefix is a distinct subtree and together they cover the
/// whole space exactly once, which is what keeps the split exact.
///
/// Returned FLAT (`stride` indices per unit, unit u at `[u*stride..]`): the
/// dispatch loop reads one of these per work unit, and a `Vec<Vec<usize>>`
/// makes that a pointer chase into a separate allocation each time.
fn split_prefixes_flat(slots: &[(u8, Vec<Cand>)], workers: usize) -> (Vec<usize>, usize) {
    let prefixes = split_prefixes(slots, workers);
    let stride = prefixes.first().map_or(1, |p| p.len());
    let mut flat = Vec::with_capacity(prefixes.len() * stride);
    for p in &prefixes {
        flat.extend_from_slice(p);
    }
    (flat, stride)
}

fn split_prefixes(slots: &[(u8, Vec<Cand>)], workers: usize) -> Vec<Vec<usize>> {
    let floor = if workers >= FINE_SPLIT_WORKERS { MIN_UNITS } else { 1 };
    let want = workers.saturating_mul(UNITS_PER_WORKER).max(floor);
    let mut prefixes: Vec<Vec<usize>> =
        (0..slots.first().map_or(0, |(_, c)| c.len())).map(|i| vec![i]).collect();
    // Never split so deep that a unit is a leaf's worth of work: the prefix
    // re-walk is per unit, and the last slots are the small ones.
    let max_depth = slots.len().saturating_sub(1).min(MAX_SPLIT_DEPTH);
    let mut depth = 1;
    while prefixes.len() < want && depth < max_depth {
        let w = slots[depth].1.len();
        if w <= 1 {
            break;
        }
        prefixes = prefixes
            .into_iter()
            .flat_map(|p| {
                (0..w).map(move |j| {
                    let mut q = p.clone();
                    q.push(j);
                    q
                })
            })
            .collect();
        depth += 1;
    }
    prefixes
}

/// The exhaustive pass, split across `threads` workers over the ROOT slot's
/// candidates.
///
/// Why the root, and why only this pass: the preliminaries (seed minis,
/// warm start, discrepancy waves) are budget-bounded and exist to ARM the
/// incumbent — they finish in the seconds a user waits anyway, and their
/// value is sequential (each arms the next). The exhaustive pass is where
/// the mass is, and its root candidates are independent subtrees: the only
/// thing they must share is the incumbent, which they do (see
/// [`Incumbent`]).
///
/// Work is handed out ONE root candidate at a time from an atomic cursor
/// rather than sliced up front, because root subtrees are wildly uneven —
/// a single candidate can hold more nodes than all the others together, so
/// any static split leaves workers idle while one grinds. A worker that
/// finishes its subtree immediately takes the next unclaimed one.
///
/// `threads <= 1` runs the pass inline on this thread — same code path as
/// before this existed, no threads spawned, no scratch cloned.
///
/// Returns the share of the space this pass SETTLED — 1.0 when it ran to the
/// end, the fraction of work UNITS finished when it was stopped (see
/// [`split_prefixes`]: a unit is a candidate-index prefix, finer than a whole
/// root subtree). That number is what tells a cancelled run's builds apart
/// from a proven answer (see [`Outcome::covered`]).
fn run_exhaustive(
    search: &mut Search<'_>,
    threads: usize,
    start: [f64; STATS],
    start_amort: [f64; STATS],
    picks: &mut Vec<usize>,
    on_progress: &mut dyn FnMut(Progress<'_>) -> bool,
) -> f64 {
    let m = search.slots.first().map_or(0, |(_, c)| c.len());
    // One worker, or nothing to split over: the plain sequential walk. Its
    // own frontier is the coverage, read at FULL depth — the same number the
    // progress stream reports. (Depth 1 alone counts only whole root
    // candidates, which stays 0 for the entire first one and reported 0.000%
    // against a stream saying 0.049%.)
    if threads <= 1 || m <= 1 {
        search.dfs(0, start, start_amort, picks, on_progress, u32::MAX);
        return if search.is_cancelled() { search.coverage(usize::MAX) } else { 1.0 };
    }
    let workers = threads.min(m);
    // The root node itself is entered once, here, rather than once per
    // worker — the workers start below it.
    search.stats.nodes[0] += 1;

    // The work units, finer than one root candidate each (see
    // [`split_prefixes`]).
    let (units, stride) = split_prefixes_flat(search.slots, workers);
    let m = units.len() / stride.max(1);

    // Next unclaimed unit.
    let cursor = AtomicUsize::new(0);
    // Units fully dispatched — the parallel pass's coverage. A worker's own
    // `coverage()` describes its SUBTREE, not the run, so the settled-unit
    // fraction is what the progress bar can honestly report: finished units
    // plus the reporting worker's progress through its current one.
    let done = AtomicUsize::new(0);
    // Counters the spawned workers hand back (the main thread's stay in
    // `search`).
    let results: Mutex<Vec<(u64, u64, SearchStats)>> = Mutex::new(Vec::new());
    // Spawned workers that are through.
    let home = AtomicUsize::new(0);
    // Live [checked, evaluated] per spawned worker, republished on the
    // worker's own progress cadence. Without these the stream the app
    // renders carried only the reporting fork's counters — at 32 threads
    // the rail showed ~1/32 of the work, reading SLOWER than one core.
    // Display-only: the exact totals still come
    // from the fold below.
    let live: Vec<[AtomicU64; 2]> =
        (1..workers).map(|_| [AtomicU64::new(0), AtomicU64::new(0)]).collect();

    // The caller's `on_progress` is a plain `&mut dyn FnMut` — not `Send`,
    // and it owns the app's emit state — so it never leaves this thread.
    // The MAIN thread therefore takes a full share of the work AND does all
    // the reporting; the spawned workers walk silently and communicate only
    // through the shared incumbent, the cursor and the stop flag. That also
    // means `threads: 4` spawns 3 and keeps this one busy, rather than
    // leaving a core idle holding a callback.
    // This thread walks a FORK too, so the prototype is only ever borrowed
    // immutably inside the scope (its counters are folded back with the
    // others afterwards).
    let mut mine = search.fork();
    let proto: &Search<'_> = search;
    std::thread::scope(|scope| {
        for w in 1..workers {
            let cursor = &cursor;
            let done = &done;
            let results = &results;
            let home = &home;
            let slot = &live[w - 1];
            let units = &units;
            scope.spawn(move || {
                let mut local = proto.fork();
                let stop = local.cancelled;
                let mut picks: Vec<usize> = Vec::new();
                // A silent worker's callback keeps the walk alive and
                // republishes the worker's counters for the reporting
                // thread; the shared flag (also read inside the dfs) is
                // what ends it.
                let mut keep = |p: Progress<'_>| {
                    slot[0].store(p.checked, AtomicOrdering::Relaxed);
                    slot[1].store(p.evaluated, AtomicOrdering::Relaxed);
                    !stop.load(AtomicOrdering::Relaxed)
                };
                loop {
                    if stop.load(AtomicOrdering::Relaxed) {
                        break;
                    }
                    let i = cursor.fetch_add(1, AtomicOrdering::Relaxed);
                    if i >= m {
                        break;
                    }
                    local.unit_subtree(
                        &units[i * stride..(i + 1) * stride],
                        start,
                        start_amort,
                        &mut picks,
                        &mut keep,
                    );
                    // Only a unit that ran to its END is settled. A
                    // cancelled walk returns the same way a finished one
                    // does, and counting it made coverage report work it
                    // had abandoned: 32 of 347 root subtrees "done" on a
                    // cancelled 32-thread run where exactly ONE had
                    // finished (measured).
                    if !stop.load(AtomicOrdering::Relaxed) {
                        done.fetch_add(1, AtomicOrdering::Relaxed);
                    }
                }
                slot[0].store(local.checked, AtomicOrdering::Relaxed);
                slot[1].store(local.evaluated, AtomicOrdering::Relaxed);
                let mut out = match results.lock() {
                    Ok(r) => r,
                    Err(p) => p.into_inner(),
                };
                out.push((local.evaluated, local.checked, local.stats));
                home.fetch_add(1, AtomicOrdering::Relaxed);
            });
        }

        // This thread's share, with the reporting.
        let mut picks: Vec<usize> = Vec::new();
        loop {
            if mine.is_cancelled() {
                break;
            }
            let i = cursor.fetch_add(1, AtomicOrdering::Relaxed);
            if i >= m {
                break;
            }
            let mut report = |p: Progress<'_>| {
                let frac =
                    (done.load(AtomicOrdering::Relaxed) as f64 + p.covered.min(1.0)) / m as f64;
                // `p` carries this fork's counters; add every silent
                // worker's last-published pair so the stream reports the
                // fleet.
                let (mut checked, mut evaluated) = (p.checked, p.evaluated);
                for s in &live {
                    checked += s[0].load(AtomicOrdering::Relaxed);
                    evaluated += s[1].load(AtomicOrdering::Relaxed);
                }
                on_progress(Progress { covered: frac.min(1.0), checked, evaluated, ..p })
            };
            mine.unit_subtree(
                &units[i * stride..(i + 1) * stride],
                start,
                start_amort,
                &mut picks,
                &mut report,
            );
            if !mine.is_cancelled() {
                done.fetch_add(1, AtomicOrdering::Relaxed);
            }
        }
        // Out of units while others still walk theirs: keep answering the
        // caller, or a cancel would wait for the longest one.
        while home.load(AtomicOrdering::Relaxed) < workers - 1 && !mine.is_cancelled() {
            let sum =
                |i: usize| live.iter().map(|s| s[i].load(AtomicOrdering::Relaxed)).sum::<u64>();
            let go_on = on_progress(Progress {
                evaluated: mine.evaluated + sum(1),
                checked: mine.checked + sum(0),
                best: if mine.inc.is_empty() { 0.0 } else { mine.inc.best() },
                covered: done.load(AtomicOrdering::Relaxed) as f64 / m.max(1) as f64,
                phase: mine.phase,
                top: &|| mine.top_builds(),
            });
            if !go_on {
                mine.cancel();
            }
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
    });

    // Fold every worker's counters in — this thread's fork included — so the
    // run reports ONE evaluated/checked/stats total, whether it ran on 1
    // core or 16.
    let mut collected = match results.into_inner() {
        Ok(r) => r,
        Err(p) => p.into_inner(),
    };
    collected.push((
        mine.evaluated,
        mine.checked,
        std::mem::replace(&mut mine.stats, SearchStats::new(0)),
    ));
    drop(mine);
    for (evaluated, checked, stats) in collected {
        search.evaluated += evaluated;
        search.checked += checked;
        search.stats.merge(&stats);
    }
    // Root candidates fully settled over the total. The part-done ones the
    // workers were inside are NOT counted — each worker's own frontier
    // describes its subtree, not the run, so there is no honest way to add
    // them here; the number is a floor, which is the safe direction for a
    // claim about how much was proved.
    if m == 0 {
        1.0
    } else {
        (done.load(AtomicOrdering::Relaxed) as f64 / m as f64).min(1.0)
    }
}

/// Ghost-run score divisors (see [`Settings::potentials`] and
/// [`Settings::ehp_potential`]), with a helper to install them.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Potentials {
    pub stats: [f64; STATS],
    /// Max achievable eHP (survival with weighted stats only; 1.0 otherwise).
    pub ehp: f64,
    /// Max achievable expected damage (damage sharing the pool; 1.0 in a
    /// pure damage run — raw damage needs no normalizer).
    #[serde(default = "one")]
    pub damage: f64,
}

impl Potentials {
    pub fn apply_to(&self, st: &mut Settings) {
        st.potentials = self.stats;
        st.ehp_potential = self.ehp;
        if let Some(d) = st.damage.as_mut() {
            d.potential = self.damage;
        }
    }
}

/// Wall-clock budget per Reachable-panel ghost: each stat axis and the eHP
/// row. Time, not checks: a
/// floored eHP ghost burned 239 s to reach a 30M-check cap (profile scans
/// dominate per-node cost there — measured via `ceilings_bench`,
/// "Reachable isn't calculated"). A capped eHP ghost leaves its cell as a
/// ">=" floor and a capped stat axis leaves its cell empty, which is why
/// the panel may cut any ghost off and the run's own ([`stat_potentials`]),
/// whose value scales every score, may not. Lives HERE so the panel (src-tauri) and
/// `ceilings_bench` measure the same wall — the bench used to carry a
/// hand-copied mirror.
pub const CURVE_GHOST_BUDGET: std::time::Duration = std::time::Duration::from_secs(5);

/// Which ghosts [`stat_potentials`] arms for these settings. Public so the
/// `ghost_probe` regression guard asserts against the arming rules the code
/// actually runs — it used to hand-copy them, and a copy of the very rules
/// under guard drifts silently.
pub struct GhostRoster {
    /// Weighted stat axes — one ghost each.
    pub n_weighted: usize,
    /// A pure-eHP ghost (eHP shares the pool with something else).
    pub ehp: bool,
    /// A pure-damage ghost (damage shares the pool with something else).
    pub damage: bool,
}

impl GhostRoster {
    pub fn total(&self) -> usize {
        self.n_weighted + usize::from(self.ehp) + usize::from(self.damage)
    }
}

/// See [`GhostRoster`].
pub fn ghost_roster(st: &Settings) -> GhostRoster {
    let damage_scored = st.damage.as_ref().is_some_and(|d| d.weight > 0.0);
    let n_weighted = (0..STATS).filter(|&s| st.rules[s].weight > 0.0).count();
    let any_weighted = n_weighted > 0;
    GhostRoster {
        n_weighted,
        ehp: st.ehp_weight > 0.0 && (any_weighted || damage_scored),
        damage: damage_scored && (any_weighted || st.ehp_weight > 0.0),
    }
}

/// Ghost runs feeding [`Settings::potentials`]: for each weighted stat
/// (both modes), the maximum capped total a build from THIS pool can
/// reach when only that stat is scored — same slots, fixed pieces and
/// required sets as the real run, but IGNORING min floors, max ceilings and
/// the condition of a stat-gated bonus.
/// The floors constrain the RUN, not the yardstick:
/// honoring them made every damage/eHP ghost the hard exact search itself —
/// on all four captured vaults a floored damage ghost outran any budget
/// (sieg 90 s+ against 1 s floor-free, even titus's single 190-SPD floor),
/// found NOTHING best-so-far (a cold ghost has no warm start), and left the
/// 1.0 fallback, which un-normalizes the whole blend. A floor-free maximum
/// is still an upper bound on the floored one (gear is non-negative), so
/// each term's fraction stays ≤ 1; the blend's calibration shifts only by the
/// floors' compression (measured ~0.78 on sieg's damage axis).
/// Dividing the pool score by these makes
/// it "fraction of each stat's potential" (always-on,
/// raw points let big axes drown small ones, and the champion's current
/// sheet mismeasures what the pool can actually deliver). Unweighted axes
/// stay 1.0. When eHP shares the pool with weighted stats, a PURE-eHP ghost
/// runs the same way — its best raw eHP becomes the eHP share's divisor
/// (an eHP-only run skips it: raw eHP needs no normalizer, and the ghost
/// would be the whole run twice). Floor-free single-objective searches
/// prune hard, so most ghosts are far cheaper than the real search.
///
/// Ceilings and gates go the way of the floors, for the same reason: each
/// made a ghost outrun any budget. Under a ceiling on the scored axis the
/// walk hunts for the sum that lands exactly on it, and countless builds
/// come within a hair; the maximum without it, clamped to it, is the same
/// yardstick at once. A live gate ("+6% damage while the enemy has more MAX
/// HP than her") makes more of a stat harmful, so dominance keeps several
/// times the pieces; its bonus counts at its best case, which puts the
/// divisor at most that bonus too high.
///
/// Every ghost runs to its end: a divisor cut off early depends on how fast
/// the PC is, and so would the ranking. `threads` splits each ghost's walk and
/// never changes its divisor.
///
/// `keep_going(done, total)`
/// is polled between bound checks with the ghost count finished so far and
/// the total planned — the caller's per-stage progress bar — and returning
/// false cancels (remaining axes then keep the 1.0 fallback).
pub fn stat_potentials(
    pool: &[Piece],
    fixed: &[Piece],
    sets: &[SetDef],
    ctx: &ChampionCtx,
    st: &Settings,
    threads: usize,
    mut keep_going: impl FnMut(usize, usize) -> bool,
) -> Potentials {
    let mut out = Potentials { stats: [1.0; STATS], ehp: 1.0, damage: 1.0 };
    // The ghost roster is knowable up front — that is what makes the
    // Prepare stage's progress bar honest.
    let armed = ghost_roster(st);
    let (ehp_ghost, dmg_ghost) = (armed.ehp, armed.damage);
    let total = armed.total();
    if total == 0 {
        return out;
    }

    /// Which divisor a ghost answers — the roster is built first so the
    /// ghosts can run in any order, on any thread.
    enum Ghost {
        Stat(usize),
        Ehp,
        Damage,
    }

    // The shared ghost base: the run's settings without the rules the
    // yardstick ignores (see the doc above).
    let base = {
        let mut b = st.clone();
        for r in b.rules.iter_mut() {
            r.min = None;
            r.max = None;
        }
        // Gates no build can switch on drop out first: their bonus is not a
        // best case, it never happens.
        let (mut b, _) = run_settings(&b, pool, fixed, sets, ctx);
        b.taken_gates.retain_mut(GearGate::settle_best);
        if let Some(d) = b.damage.as_mut() {
            d.gates.retain_mut(GearGate::settle_best);
        }
        b
    };
    let mut roster: Vec<(Ghost, Settings)> = Vec::with_capacity(total);
    for s in 0..STATS {
        if st.rules[s].weight <= 0.0 {
            continue;
        }
        let mut ghost = base.clone();
        // A stat ghost scores that single axis alone — the eHP and damage
        // shares must not leak into an axis maximum.
        ghost.ehp_weight = 0.0;
        ghost.damage = None;
        ghost.potentials = [1.0; STATS];
        ghost.ehp_potential = 1.0;
        ghost.tie_breakers = Vec::new();
        ghost.top_n = 1;
        for (axis, rule) in ghost.rules.iter_mut().enumerate() {
            rule.weight = if axis == s { 1.0 } else { 0.0 };
        }
        roster.push((Ghost::Stat(s), ghost));
    }
    if ehp_ghost {
        let mut ghost = base.clone();
        ghost.ehp_weight = 1.0;
        ghost.damage = None;
        ghost.potentials = [1.0; STATS];
        ghost.ehp_potential = 1.0;
        ghost.tie_breakers = Vec::new();
        ghost.top_n = 1;
        for rule in ghost.rules.iter_mut() {
            rule.weight = 0.0; // eHP alone: the score IS raw eHP
        }
        roster.push((Ghost::Ehp, ghost));
    }
    if dmg_ghost {
        let mut ghost = base.clone();
        ghost.ehp_weight = 0.0;
        ghost.potentials = [1.0; STATS];
        ghost.ehp_potential = 1.0;
        ghost.tie_breakers = Vec::new();
        ghost.top_n = 1;
        for rule in ghost.rules.iter_mut() {
            rule.weight = 0.0;
        }
        if let Some(d) = ghost.damage.as_mut() {
            d.weight = 1.0; // damage alone: the score IS raw expected damage
            d.potential = 1.0;
        }
        roster.push((Ghost::Damage, ghost));
    }

    // One ghost after another, each split across every core the run may use:
    // the stage is as slow as its hardest ghost, and that one alone is nearly
    // all of the work. The caller is answered from inside each walk, so a
    // pause or a cancel lands there like in the main search.
    for (done, (goal, ghost)) in roster.iter().enumerate() {
        let started = std::time::Instant::now();
        // By layers, every one: the plain walk takes minutes to prove the
        // maximum of a product of two stats, and on some vaults never came to
        // the end of an eHP one.
        let run = optimize_impl(
            pool,
            fixed,
            sets,
            ctx,
            ghost,
            Purpose::Maximum,
            threads,
            &Incumbent::for_run(ghost),
            &mut |_| keep_going(done, total),
        );
        // The run is dying: a half-measured divisor must never score a build.
        if !run.complete {
            return Potentials { stats: [1.0; STATS], ehp: 1.0, damage: 1.0 };
        }
        let name = match goal {
            Ghost::Stat(s) => AXIS_DEBUG_LABELS[*s],
            Ghost::Ehp => "eHP",
            Ghost::Damage => "damage",
        };
        log::info!(
            "optimizer prepare: {name} measured after {:.1} s on {threads} thread(s)",
            started.elapsed().as_secs_f64()
        );
        // A ghost that finds nothing leaves the 1.0 fallback in place.
        let Some(v) = run.builds.first().map(|b| b.score).filter(|v| *v > 1e-9) else {
            continue;
        };
        match goal {
            // No build of the run scores more than the axis's own maximum.
            Ghost::Stat(s) => out.stats[*s] = st.rules[*s].max.map_or(v, |m| v.min(m)),
            Ghost::Ehp => out.ehp = v,
            Ghost::Damage => out.damage = v,
        }
    }
    out
}

// ---------------------------------------------------------------------------
// tests
// ---------------------------------------------------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    fn curve() -> EhpCurve {
        EhpCurve { max_mitigation: 0.85, def_exp_factor: 2.0, def_exp_divisor: 3000.0 }
    }

    /// Every axis weighted, no eHP share — the classic weighted score.
    fn balanced_settings() -> Settings {
        Settings {
            ehp_weight: 0.0,
            taken_axes: Vec::new(),
            set_taken: Vec::new(),
            taken_gates: Vec::new(),
            rules: [StatRule { weight: 1.0, ..Default::default() }; STATS],
            potentials: [1.0; STATS],
            ehp_potential: 1.0,
            required_sets: vec![],
            slot_enabled: [true; 9],
            tie_breakers: vec![],
            tie_tolerance: 0.0,
            top_n: 5,
            ehp: curve(),
            ehp_def_scale: 1.0,
            ehp_taken_mult: 1.0,
            damage: None,
        }
    }

    /// eHP alone — the classic survival objective (raw eHP score).
    fn survival_settings() -> Settings {
        let mut st = balanced_settings();
        st.ehp_weight = 1.0;
        for r in st.rules.iter_mut() {
            r.weight = 0.0;
        }
        st
    }

    /// Lore-of-Steel model — the exact live-confirmed cases:
    /// percent kinds sum ACROSS sets before ONE round-to-nearest; flat kinds
    /// multiply raw. Speed set = SPD+12% (2pc), Perception = ACC+40 flat +
    /// SPD+5% (2pc).
    #[test]
    fn lore_of_steel_matches_live_probes() {
        let speed = SetDef {
            set: 4,
            pieces: 2,
            bonuses: vec![StatLine { stat: SPD, flat: false, value: 0.12 }],
            tiers: vec![],
        };
        let perception = SetDef {
            set: 38,
            pieces: 2,
            bonuses: vec![
                StatLine { stat: ACC, flat: true, value: 40.0 },
                StatLine { stat: SPD, flat: false, value: 0.05 },
            ],
            tiers: vec![],
        };
        let defs = vec![speed, perception];
        let piece = |id: i64, slot: u8, set: i64| Piece {
            id,
            slot,
            set,
            lines: vec![],
            ascend_variant: None,
            shape: None,
        };
        let amp = 0.15;

        // A champion in a Speed pair + Perception pair, base SPD 95 → the game
        // says SPD +2 (global sum round(0.15·0.17·95)=2; per-kind would be 3)
        // and ACC 0.15·80 = 12 raw.
        let worn = [
            piece(1, 1, 4),
            piece(2, 2, 4),
            piece(3, 3, 38),
            piece(4, 4, 38),
            piece(5, 5, 7),
            piece(6, 6, 7),
        ];
        let refs: Vec<&Piece> = worn.iter().collect();
        let mut base = [0.0; STATS];
        base[SPD] = 95.0;
        let los = lore_of_steel_bonus(&refs, &defs, &base, amp);
        assert_eq!(los[SPD], 2.0);
        assert!((los[ACC] - 0.15 * 40.0).abs() < 1e-9);

        // Another in TWO Perception completions, base SPD 99 → SPD +1
        // (round(0.15·0.10·99) = 1; per-completion rounding would say 2).
        let worn2 = [piece(1, 1, 38), piece(2, 2, 38), piece(3, 3, 38), piece(4, 4, 38)];
        let refs2: Vec<&Piece> = worn2.iter().collect();
        let mut base2 = [0.0; STATS];
        base2[SPD] = 99.0;
        let los2 = lore_of_steel_bonus(&refs2, &defs, &base2, amp);
        assert_eq!(los2[SPD], 1.0);
        assert!((los2[ACC] - 0.15 * 80.0).abs() < 1e-9);

        // No amplifier picked → no term at all.
        assert_eq!(lore_of_steel_bonus(&refs, &defs, &base, 0.0), [0.0; STATS]);
    }

    /// Mastery stat nodes fold flats and crit fractions directly; the
    /// amplifier comes only from the set-amplifier mastery.
    #[test]
    fn mastery_nodes_and_amplifier() {
        let defs = vec![
            MasteryDef {
                id: 1,
                line: Some(StatLine { stat: ATK, flat: true, value: 75.0 }),
                set_amplifier: None,
            },
            MasteryDef {
                id: 2,
                line: Some(StatLine { stat: CR, flat: false, value: 0.05 }),
                set_amplifier: None,
            },
            MasteryDef { id: 3, line: None, set_amplifier: Some(0.15) },
        ];
        let base = [0.0; STATS];
        let bonus = mastery_stat_bonus(&[1, 2], &defs, &base);
        assert_eq!(bonus[ATK], 75.0);
        assert!((bonus[CR] - 0.05).abs() < 1e-12);
        assert_eq!(mastery_set_amplifier(&[1, 2], &defs), 0.0);
        assert_eq!(mastery_set_amplifier(&[1, 3], &defs), 0.15);
    }

    /// Deterministic pseudo-random pool.
    fn pool(seed: u64, per_slot: usize, slots: u8) -> Vec<Piece> {
        let mut state = seed;
        let mut next = move || {
            state = state.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            (state >> 33) as f64 / (1u64 << 31) as f64
        };
        let mut out = Vec::new();
        let mut id = 1;
        for slot in 1..=slots {
            for _ in 0..per_slot {
                let mut lines = vec![StatLine {
                    stat: (id as usize) % STATS,
                    flat: true,
                    value: 50.0 + 100.0 * next(),
                }];
                for _ in 0..3 {
                    let stat = (next() * STATS as f64) as usize % STATS;
                    let flat = next() > 0.5;
                    lines.push(StatLine {
                        stat,
                        flat,
                        value: if flat { 20.0 + 40.0 * next() } else { 0.05 + 0.1 * next() },
                    });
                }
                out.push(Piece {
                    id,
                    slot,
                    set: 1 + (id % 3),
                    lines,
                    ascend_variant: None,
                    shape: None,
                });
                id += 1;
            }
        }
        out
    }

    fn sets() -> Vec<SetDef> {
        vec![
            SetDef {
                set: 1,
                pieces: 2,
                bonuses: vec![StatLine { stat: HP, flat: false, value: 0.15 }],
                tiers: vec![],
            },
            SetDef {
                set: 2,
                pieces: 2,
                bonuses: vec![StatLine { stat: SPD, flat: false, value: 0.12 }],
                tiers: vec![],
            },
            SetDef {
                set: 3,
                pieces: 4,
                bonuses: vec![StatLine { stat: CD, flat: false, value: 0.2 }],
                tiers: vec![],
            },
        ]
    }

    /// Set defs including a variable (tiered) set for set id 1.
    fn sets_with_tiers() -> Vec<SetDef> {
        let mut defs = sets();
        defs[0] = SetDef {
            set: 1,
            pieces: 0,
            bonuses: vec![],
            tiers: vec![
                SetTier {
                    pieces: 1,
                    bonuses: vec![StatLine { stat: RES, flat: true, value: 20.0 }],
                },
                SetTier {
                    pieces: 3,
                    bonuses: vec![
                        StatLine { stat: RES, flat: true, value: 20.0 },
                        StatLine { stat: HP, flat: false, value: 0.15 },
                    ],
                },
            ],
        };
        defs
    }

    fn ctx() -> ChampionCtx {
        ChampionCtx {
            base: core_sheet([15000.0, 1200.0, 900.0, 100.0, 30.0, 60.0, 0.15, 0.5]),
            other: core_sheet([500.0, 50.0, 40.0, 5.0, 0.0, 0.0, 0.0, 0.0]),
            set_amplifier: 1.0,
            los_amp: 0.0,
            awakening_grade: None,
            coupling: Vec::new(),
            grant_points: [0.0; STATS],
        }
    }

    /// Exhaustive reference: every combination, no pruning.
    fn brute_force(pool: &[Piece], defs: &[SetDef], c: &ChampionCtx, st: &Settings) -> Vec<f64> {
        let mut slots: Vec<Vec<&Piece>> = Vec::new();
        for slot in 1..=9u8 {
            if !st.slot_enabled[(slot - 1) as usize] {
                continue;
            }
            let cands: Vec<&Piece> = pool.iter().filter(|p| p.slot == slot).collect();
            if !cands.is_empty() {
                slots.push(cands);
            }
        }
        let mut scores = Vec::new();
        if slots.is_empty() {
            return scores;
        }
        let mut idx = vec![0usize; slots.len()];
        'outer: loop {
            let picked: Vec<&Piece> = idx.iter().enumerate().map(|(d, &i)| slots[d][i]).collect();
            let ok_sets = st
                .required_sets
                .iter()
                .all(|(set, need)| picked.iter().filter(|p| p.set == *set).count() as u32 >= *need);
            if ok_sets {
                let gear = gear_bonus(&picked, defs, &c.base, c.set_amplifier);
                let mut totals = [0.0; STATS];
                for s in 0..STATS {
                    totals[s] = c.base[s] + c.other[s] + gear[s];
                }
                // Her couplings read the WHOLE sheet — the reference applies
                // them once, to the finished sum.
                let totals = c.sheet(totals);
                if within_min_max(&totals, st) {
                    // The stat gates read the game-exact sheet (Lore of
                    // Steel's rounding — `Search::gate_sheet`); the score
                    // the linear one. Set grants fold from the WORN counts.
                    let exact = reported_sheet(&picked, defs, c).0;
                    let (ig, amp) = st
                        .damage
                        .as_ref()
                        .map_or((0.0, 1.0), |d| d.mods_at(&worn_sets(&picked), &exact));
                    scores.push(score_gated(&totals, &exact, st, ig, amp));
                }
            }
            for d in (0..slots.len()).rev() {
                idx[d] += 1;
                if idx[d] < slots[d].len() {
                    continue 'outer;
                }
                idx[d] = 0;
                if d == 0 {
                    break 'outer;
                }
            }
        }
        scores.sort_by(|a, b| b.total_cmp(a));
        scores
    }

    /// optimize() == brute force over the dominance-reduced pool, and its
    /// rank 1 == brute force over the FULL pool (the true optimum).
    fn assert_exact(pool: &[Piece], defs: &[SetDef], st: &Settings) {
        assert_exact_in(pool, defs, &ctx(), st);
    }

    /// [`assert_exact`] for a champion context of the test's own.
    fn assert_exact_in(pool: &[Piece], defs: &[SetDef], c: &ChampionCtx, st: &Settings) {
        let full = brute_force(pool, defs, c, st);
        let reduced = reduced_pool(pool, &[], defs, c, st);
        let red = brute_force(&reduced, defs, c, st);
        let out = optimize(pool, &[], defs, c, st, |_| true);
        assert!(out.complete);
        let got: Vec<f64> = out.builds.iter().map(|b| b.score).collect();
        if let (Some(g), Some(f)) = (got.first(), full.first()) {
            assert!((g - f).abs() < 1e-6, "rank-1 {g} != full-pool optimum {f}");
        } else {
            assert_eq!(got.is_empty(), full.is_empty());
        }
        assert_eq!(got.len(), st.top_n.min(red.len()));
        for (g, r) in got.iter().zip(red.iter()) {
            assert!((g - r).abs() < 1e-6, "top-N {g} != reduced brute {r}");
        }
        // No combo may appear twice (warm-start seeds must dedupe).
        let mut seen: Vec<&Vec<i64>> = Vec::new();
        for b in &out.builds {
            assert!(!seen.contains(&&b.piece_ids), "duplicate build in top-N");
            seen.push(&b.piece_ids);
        }
        // The SAME search across several cores must prove the same thing:
        // every brute-force assertion above re-run on a root split. This is
        // what keeps the parallel pass honest — the workers share one
        // incumbent, so a split that dropped or double-counted a subtree
        // would show up here as a wrong rank-1 or a short top-N.
        assert_exact_threaded_in(pool, defs, c, st, &got);
    }

    /// [`assert_exact`]'s multi-threaded half: the top-N scores of a
    /// 4-worker run must equal the sequential run's, and no build may
    /// repeat (two workers offering the same combo must dedupe under the
    /// shared lock).
    fn assert_exact_threaded_in(
        pool: &[Piece],
        defs: &[SetDef],
        c: &ChampionCtx,
        st: &Settings,
        want: &[f64],
    ) {
        let out = optimize_with(pool, &[], defs, c, st, 4, |_| true);
        assert!(out.complete, "threaded run must prove complete");
        let got: Vec<f64> = out.builds.iter().map(|b| b.score).collect();
        assert_eq!(got.len(), want.len(), "threaded top-N length differs");
        for (g, w) in got.iter().zip(want.iter()) {
            assert!((g - w).abs() < 1e-6, "threaded top-N {g} != sequential {w}");
        }
        let mut seen: Vec<&Vec<i64>> = Vec::new();
        for b in &out.builds {
            assert!(!seen.contains(&&b.piece_ids), "duplicate build in threaded top-N");
            seen.push(&b.piece_ids);
        }
    }

    #[test]
    fn exact_matches_brute_force_balanced() {
        assert_exact(&pool(42, 4, 5), &sets(), &balanced_settings());
    }

    /// Anomalous axes (≥ ANOM) behave like every other axis: weighted
    /// scoring, a min floor and a max ceiling on them all match brute
    /// force. The pool generator already rolls lines on all 16 axes;
    /// weighting SPD alongside two anomalous axes decides builds by both.
    #[test]
    fn exact_matches_brute_force_anomalous_axes() {
        let pool = pool(4242, 4, 5);
        let mut st = balanced_settings();
        for r in st.rules.iter_mut() {
            r.weight = 0.0;
        }
        st.rules[SPD].weight = 40.0;
        st.rules[ANOM].weight = 30.0; // PvE DMG dealt
        st.rules[ANOM + 6].weight = 30.0; // Boss DMG taken (a defensive bonus)
        st.rules[ANOM + 1].min = Some(0.05);
        st.rules[ANOM + 2].max = Some(120.0);
        assert_exact(&pool, &sets(), &st);
    }

    /// A worn set's damage-TAKEN cut (Stalwart against AoE)
    /// joins eHP on the folded taken axis: the search's optimum
    /// equals brute force over the sets WITH the cut folded in, and the cut
    /// never lowers the best eHP.
    #[test]
    fn set_taken_cut_joins_ehp_exactly() {
        let pool = pool(77, 3, 5);
        let mut st = survival_settings();
        st.taken_axes = vec![ANOM + 5];
        let mut by_count = [0.0; 10];
        for n in 4..=9 {
            by_count[n] = 0.3;
        }
        st.set_taken = vec![SetTaken { set: 3, by_count, shield: [0.0; 10] }];
        let defs = sets();
        let folded = sets_for_run(&defs, &st, &ctx()).into_owned();
        let full = brute_force(&pool, &folded, &ctx(), &st);
        let out = optimize(&pool, &[], &defs, &ctx(), &st, |_| true);
        assert!(out.complete);
        let best = out.builds.first().expect("a build");
        assert!((best.score - full[0]).abs() <= 1e-9 * full[0].abs().max(1.0));
        // The cut only ever helps: never below the same run without it.
        let mut plain = st.clone();
        plain.set_taken.clear();
        let without = optimize(&pool, &[], &defs, &ctx(), &plain, |_| true);
        assert!(best.score >= without.builds[0].score - 1e-12);
        // No enemy kind folds an anomalous axis — the cut still lands (its
        // own axis), and with nothing worn to fold the sets come back as is.
        st.taken_axes.clear();
        assert!(matches!(sets_for_run(&defs, &st, &ctx()), std::borrow::Cow::Owned(_)));
        st.set_taken.clear();
        assert!(matches!(sets_for_run(&defs, &st, &ctx()), std::borrow::Cow::Borrowed(_)));
    }

    /// A cut that does NOT grow by one share per completion (a Divine
    /// shield's 1 − 1/(1 + 0.15·n)) lands EXACTLY at every worn count — the
    /// set becomes a ladder of completions — and keeps its stat lines.
    #[test]
    fn a_non_linear_set_cut_lands_exactly_per_count() {
        let mut st = survival_settings();
        st.taken_axes = vec![ANOM + 5];
        let f = |n: f64| 1.0 - 1.0 / (1.0 + 0.15 * n);
        let mut by_count = [0.0; 10];
        for c in 1..=4 {
            by_count[c * 2] = f(c as f64);
            by_count[c * 2 + 1] = f(c as f64);
        }
        st.set_taken = vec![SetTaken { set: 1, by_count, shield: [0.0; 10] }];
        let defs = sets_for_run(&sets(), &st, &ctx()).into_owned();
        let hp_set = defs.iter().find(|d| d.set == 1).unwrap();
        for (worn, comps) in [(2u32, 1.0), (4, 2.0), (6, 3.0)] {
            let at = set_bonus_at(hp_set, worn, &ctx());
            assert!((at[SET_CUT] - f(comps)).abs() < 1e-12, "{worn} worn");
            assert!((at[HP] - 0.15 * comps * ctx().base[HP]).abs() < 1e-9, "HP% kept");
        }
        assert_eq!(set_bonus_at(hp_set, 1, &ctx())[SET_CUT], 0.0);
    }

    /// Set SHIELDS from different sets add into one shield (the game sums
    /// them), eHP × (1 + share): two 2-piece sets at 15% each read 30%, and
    /// the search's optimum equals brute force with them folded in — no
    /// enemy kind needed (their own axis).
    #[test]
    fn set_shields_add_into_one_and_stay_exact() {
        let pool = pool(91, 3, 6);
        let mut st = survival_settings();
        let mut shield = [0.0; 10];
        for n in 2..=9 {
            shield[n] = 0.15 * (n / 2) as f64;
        }
        st.set_taken = vec![
            SetTaken { set: 1, by_count: [0.0; 10], shield },
            SetTaken { set: 2, by_count: [0.0; 10], shield },
        ];
        let defs = sets();
        let folded = sets_for_run(&defs, &st, &ctx()).into_owned();
        let one = set_bonus_at(folded.iter().find(|d| d.set == 1).unwrap(), 2, &ctx());
        let two = set_bonus_at(folded.iter().find(|d| d.set == 2).unwrap(), 2, &ctx());
        assert!((one[SET_SHIELD] + two[SET_SHIELD] - 0.30).abs() < 1e-12);
        let mut t = [0.0; STATS];
        t[SET_SHIELD] = 0.30;
        assert!((st.taken_factor(&t, &t) - 1.0 / 1.3).abs() < 1e-12);
        // The reference row's sheet carries no set axes: the worn sets add
        // theirs (two pairs worn → 30%), a single piece adds nothing.
        assert_eq!(worn_set_axes(&st, &[(1, 2), (2, 2)]), (0.0, 0.30));
        assert_eq!(worn_set_axes(&st, &[(1, 1)]), (0.0, 0.0));
        let full = brute_force(&pool, &folded, &ctx(), &st);
        let out = optimize(&pool, &[], &defs, &ctx(), &st, |_| true);
        assert!(out.complete);
        assert!((out.builds[0].score - full[0]).abs() <= 1e-9 * full[0].abs().max(1.0));
    }

    /// A grant that is a share of her own sheet ("+12% DEF", "+1% of HP as
    /// ATK") couples the axes per build: the search scores the coupled
    /// sheet everywhere and still proves the brute-force optimum — across
    /// weighted stats, eHP and damage.
    #[test]
    fn own_stat_shares_couple_axes_and_stay_exact() {
        let mut c = ctx();
        c.coupling =
            vec![Coupling { to: DEF, from: DEF, k: 0.12 }, Coupling { to: ATK, from: HP, k: 0.01 }];
        // The gearless sheet reads the shares off the PRE-coupling values.
        let g = c.gearless();
        assert!((g[DEF] - 940.0 * 1.12).abs() < 1e-9);
        assert!((g[ATK] - (1250.0 + 0.01 * 15500.0)).abs() < 1e-9);
        for st in [balanced_settings(), survival_settings(), damage_settings()] {
            assert_exact_in(&pool(77, 4, 5), &sets(), &c, &st);
        }
    }

    /// A share of her own stat reads her PRE-BUFF sheet: another grant's
    /// constant (`grant_points`) lands after the couplings and is never
    /// scaled by a share. Every build of a full sweep reads
    /// `(1 + k)·(base + other + gear) + grant` on the shared axis — summed
    /// here by hand, not through the context — and the run stays exact
    /// against brute force.
    #[test]
    fn a_share_never_scales_another_grants_constant() {
        let mut c = ctx();
        c.coupling = vec![Coupling { to: DEF, from: DEF, k: 0.12 }];
        c.grant_points[DEF] = 500.0;
        assert!((c.gearless()[DEF] - (940.0 * 1.12 + 500.0)).abs() < 1e-9);
        let pool = pool(31, 3, 4);
        let defs = sets();
        let mut st = balanced_settings();
        st.top_n = 81;
        let out = optimize(&pool, &[], &defs, &c, &st, |_| true);
        assert_eq!(out.builds.len(), 81, "every build is checked");
        for b in &out.builds {
            let picked: Vec<&Piece> = pool.iter().filter(|p| b.piece_ids.contains(&p.id)).collect();
            let gear = gear_bonus(&picked, &defs, &c.base, c.set_amplifier);
            let pre = c.base[DEF] + c.other[DEF] + gear[DEF];
            let want = 1.12 * pre + 500.0;
            assert!((b.totals[DEF] - want).abs() < 1e-6, "{} != {want}", b.totals[DEF]);
        }
        for st in [balanced_settings(), survival_settings(), damage_settings()] {
            assert_exact_in(&pool, &defs, &c, &st);
        }
    }

    /// Tolerance widens the tie: builds within best (1 - tol) rank by
    /// KEYS — a key-weak build holding the best raw score loses its place —
    /// and the published pruning floor drops to the zone edge so the bounds
    /// keep the whole zone alive. tol = 0 keeps the classic exact-tie rule.
    #[test]
    fn tie_tolerance_zone_ranks_by_keys() {
        // 5% zone: 99 and 98 sit within it of best-seen 100.
        let inc = Incumbent::new(2, 0.05);
        assert!(inc.offer(100.0, || vec![1.0], &[1]));
        assert!(!inc.offer(99.0, || vec![5.0], &[2])); // kept, but no raise
        assert!(!inc.offer(98.0, || vec![9.0], &[3]));
        assert_eq!(inc.floor(), Some(95.0)); // the zone edge, not 98
        assert_eq!(inc.best(), 100.0); // best SEEN, kept or not
        let kept = inc.into_sorted_vec();
        assert_eq!(kept.len(), 2);
        assert_eq!(kept[0].picks, vec![3]); // best keys first
        assert_eq!(kept[1].picks, vec![2]);

        // tol = 0 keeps the classic rule: raw score ranks, floor = worst
        // kept, the third offer bounces off the admission gate.
        let inc = Incumbent::new(2, 0.0);
        inc.offer(100.0, || vec![1.0], &[1]);
        inc.offer(99.0, || vec![5.0], &[2]);
        inc.offer(98.0, || vec![9.0], &[3]);
        assert_eq!(inc.floor(), Some(99.0));
        let kept = inc.into_sorted_vec();
        assert_eq!(kept[0].picks, vec![1]);
        assert_eq!(kept[1].picks, vec![2]);
    }

    /// The zone's anchor MOVES: a key-weak build evicted under an early low
    /// zone must get its place back once a later best pushes its evictors
    /// below the zone, where raw score ranks again. The shadow slot carries
    /// it to the read-out merge — without it the run's one-time best score
    /// silently vanished from the results.
    #[test]
    fn tie_tolerance_shadow_restores_evicted_best() {
        let inc = Incumbent::new(2, 0.05);
        assert!(inc.offer(100.0, || vec![1.0], &[1])); // raw best, weak keys
        assert!(!inc.offer(96.0, || vec![5.0], &[2]));
        assert!(!inc.offer(95.5, || vec![9.0], &[3])); // zone full: evicts the 100
                                                       // The anchor jumps: 96 and 95.5 fall below the new zone [190, 200]
                                                       // and rank by raw score — where the evicted 100 beats them both.
        assert!(inc.offer(200.0, || vec![0.5], &[4]));
        let kept = inc.into_sorted_vec();
        assert_eq!(kept.len(), 2);
        assert_eq!(kept[0].picks, vec![4]);
        assert_eq!(kept[1].picks, vec![1]); // restored over the key-strong 96
    }

    /// Ghost potentials equal the brute-force max capped total per weighted
    /// axis — under the run's caps and sets but IGNORING its min floors
    /// (the yardstick decision, see [`stat_potentials`]; the
    /// ACC floor below pins that it does NOT lower any divisor) — and stay
    /// 1.0 on unweighted axes.
    #[test]
    fn stat_potentials_match_brute_force() {
        let pool = pool(7, 4, 5);
        let mut st = balanced_settings();
        for s in 0..STATS {
            st.rules[s].weight = 0.0;
        }
        st.rules[HP].weight = 60.0;
        st.rules[SPD].weight = 40.0;
        st.rules[SPD].cap = Some(140.0);
        st.rules[ACC].min = Some(70.0);
        let got = stat_potentials(&pool, &[], &sets(), &ctx(), &st, 1, |_, _| true).stats;
        for &axis in &[HP, SPD] {
            let mut ghost = st.clone();
            for (a, r) in ghost.rules.iter_mut().enumerate() {
                r.weight = if a == axis { 1.0 } else { 0.0 };
                r.min = None; // the yardstick ignores floors
            }
            match brute_force(&pool, &sets(), &ctx(), &ghost).first() {
                Some(want) => {
                    assert!((got[axis] - want).abs() < 1e-6, "axis {axis}: {} != {want}", got[axis])
                }
                None => assert_eq!(got[axis], 1.0, "infeasible axis {axis} must fall back to 1.0"),
            }
        }
        for s in 0..STATS {
            if s != HP && s != SPD {
                assert_eq!(got[s], 1.0, "unweighted axis {s} must stay 1.0");
            }
        }
    }

    /// The yardstick ignores max ceilings and counts a stat gate at its best
    /// case: every divisor is the plain maximum, a stat's clamped to its own
    /// ceiling, the damage as if the bonus were on for every build.
    #[test]
    fn stat_potentials_ignore_ceilings_and_gate_conditions() {
        let pool = pool(29, 3, 6);
        let defs = sets();
        let measure =
            |st: &Settings| stat_potentials(&pool, &[], &defs, &ctx(), st, 1, |_, _| true);
        let mut plain = damage_settings();
        plain.damage.as_mut().unwrap().weight = 0.5;
        plain.rules[SPD].weight = 0.5;
        let want = measure(&plain);
        assert!(want.stats[SPD] > 1.0 && want.damage > 1.0);

        let hp_mid = median_of(&all_sheets(&pool, &defs, &ctx()), HP);
        let gate = |dmul: f64, threshold: f64, above: bool| GearGate {
            axis: HP,
            threshold,
            above,
            strict: true,
            ig: 0.0,
            dmul,
            taken: 0.0,
        };
        let mut st = plain.clone();
        st.rules[SPD].max = Some(want.stats[SPD] - 5.0);
        st.rules[ATK].max = Some(1.0);
        st.damage.as_mut().unwrap().gates = vec![
            gate(0.5, hp_mid, false), // a bonus some builds have: counted for all
            gate(-0.4, hp_mid, true), // a cost some builds have: counted for none
            gate(9.0, 1e9, true),     // a bonus no build can have: not counted
        ];
        let got = measure(&st);
        assert_eq!(got.stats[SPD], want.stats[SPD] - 5.0);
        assert!((got.damage / want.damage - 1.5).abs() < 1e-9, "{} vs {}", got.damage, want.damage);
    }

    /// Fraction-of-potential scoring: with equal shares, the build realizing
    /// more of its axes' achievable range wins even when its raw points are
    /// tiny — and every score lands in 0..1.
    #[test]
    fn potentials_make_axes_comparable() {
        let pool = vec![
            Piece {
                id: 1,
                slot: 1,
                set: 0,
                lines: vec![StatLine { stat: HP, flat: true, value: 1000.0 }],
                ascend_variant: None,
                shape: None,
            },
            Piece {
                id: 2,
                slot: 1,
                set: 0,
                lines: vec![StatLine { stat: SPD, flat: true, value: 50.0 }],
                ascend_variant: None,
                shape: None,
            },
        ];
        let mut st = balanced_settings();
        for s in 0..STATS {
            st.rules[s].weight = 0.0;
        }
        st.rules[HP].weight = 0.5;
        st.rules[SPD].weight = 0.5;
        st.top_n = 2;
        stat_potentials(&pool, &[], &sets(), &ctx(), &st, 1, |_, _| true).apply_to(&mut st);
        // Ghost maxima: base + other + the best single piece per axis.
        assert!((st.potentials[HP] - 16500.0).abs() < 1e-6);
        assert!((st.potentials[SPD] - 155.0).abs() < 1e-6);
        let out = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
        // Raw points would pick the +1000 HP piece; relative to potential the
        // +50 SPD piece realizes far more (SPD 105→155 vs HP 15500→16500).
        assert_eq!(out.builds[0].piece_ids, vec![2]);
        for b in &out.builds {
            assert!(b.score > 0.0 && b.score <= 1.0 + 1e-9, "score {} outside 0..1", b.score);
        }
    }

    /// A required set that lives in only SOME slots still finds the true
    /// optimum — the per-slot supply bound (`required_supply`) cuts the
    /// subtrees where the suppliers have run out, and cutting them must not
    /// cut the answer. On the real shape this came from (a 4-set present in
    /// slots 1..6 of a 4990-piece pool) the walk went from not finishing in
    /// four minutes to a tenth of a second; here it is the exactness that
    /// matters, checked against brute force.
    #[test]
    fn exact_matches_brute_force_required_set_in_early_slots_only() {
        // Set 2 exists in slots 1 and 2 only; slots 3+ can never supply it,
        // which is what the slot-count bound alone cannot see.
        let p = |id: i64, slot: u8, set: i64, hp: f64, spd: f64| Piece {
            id,
            slot,
            set,
            lines: vec![
                StatLine { stat: HP, flat: true, value: hp },
                StatLine { stat: SPD, flat: true, value: spd },
            ],
            ascend_variant: None,
            shape: None,
        };
        let pool = vec![
            p(1, 1, 2, 100.0, 10.0),
            p(2, 1, 1, 900.0, 40.0),
            p(3, 2, 2, 120.0, 12.0),
            p(4, 2, 1, 800.0, 35.0),
            p(5, 3, 1, 700.0, 30.0),
            p(6, 3, 3, 650.0, 33.0),
            p(7, 4, 1, 600.0, 25.0),
            p(8, 4, 3, 580.0, 28.0),
        ];
        let mut st = balanced_settings();
        for s in 0..STATS {
            st.rules[s].weight = 0.0;
        }
        st.rules[HP].weight = 0.5;
        st.rules[SPD].weight = 0.5;
        st.top_n = 3;
        // Two of a set only slots 1-2 carry: satisfiable, and only there.
        st.required_sets = vec![(2, 2)];
        assert_exact(&pool, &sets(), &st);

        // Asking for more of it than the pool can place is infeasible, and
        // the bound must say so rather than walk the whole tree to find out.
        st.required_sets = vec![(2, 3)];
        let out = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
        assert!(out.complete);
        assert!(out.builds.is_empty(), "impossible requirement returned {:?}", out.builds);
    }

    #[test]
    fn exact_matches_brute_force_survival() {
        assert_exact(&pool(7, 3, 6), &sets(), &survival_settings());
    }

    /// eHP sharing the pool with a weighted stat stays exact — the envelope
    /// directions and the composite score bounds must never cut the true
    /// optimum.
    #[test]
    fn exact_matches_brute_force_weighted_survival() {
        let pool = pool(21, 3, 6);
        let mut st = survival_settings();
        st.ehp_weight = 2.0 / 3.0;
        st.rules[SPD].weight = 1.0 / 3.0; // pool shares eHP 100 / SPD 50
        stat_potentials(&pool, &[], &sets(), &ctx(), &st, 1, |_, _| true).apply_to(&mut st);
        assert!(st.ehp_potential > 1.0, "eHP ghost must have run");
        assert!(st.potentials[SPD] > 1.0, "SPD ghost must have run");
        assert_exact(&pool, &sets(), &st);
        // The eHP ghost's maximum is the pure-survival optimum by definition.
        let pure = optimize(&pool, &[], &sets(), &ctx(), &survival_settings(), |_| true);
        assert!((pure.builds[0].score - st.ehp_potential).abs() < 1e-6);
    }

    /// Pure survival needs no normalizers — running the eHP ghost there
    /// would be the whole search twice.
    #[test]
    fn pure_survival_skips_all_ghosts() {
        let p = stat_potentials(
            &pool(3, 2, 3),
            &[],
            &sets(),
            &ctx(),
            &survival_settings(),
            1,
            |_, _| true,
        );
        assert_eq!(p.ehp, 1.0);
        assert!(p.stats.iter().all(|&v| v == 1.0));
    }

    #[test]
    fn exact_matches_brute_force_with_tiered_set() {
        assert_exact(&pool(13, 4, 5), &sets_with_tiers(), &balanced_settings());
    }

    #[test]
    fn exact_matches_with_sparse_weights() {
        // Few relevant axes → aggressive dominance; equality must survive it.
        let mut st = balanced_settings();
        for s in 0..STATS {
            st.rules[s].weight = 0.0;
        }
        st.rules[SPD].weight = 8.0;
        st.rules[HP].weight = 1.0;
        assert_exact(&pool(99, 6, 5), &sets(), &st);
    }

    #[test]
    fn min_constraint_filters_and_matches_brute_force() {
        let pool = pool(99, 4, 4);
        let mut st = balanced_settings();
        st.rules[SPD].min = Some(120.0);
        assert_exact(&pool, &sets(), &st);
        let out = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
        for b in &out.builds {
            assert!(b.totals[SPD] >= 120.0);
        }
    }

    #[test]
    fn max_axis_disables_dominance_on_it() {
        // Two same-set pieces in one slot: A strictly better on SPD, but SPD
        // has a ceiling only B fits under. B must survive reduction and win.
        let a = Piece {
            id: 1,
            slot: 1,
            set: 1,
            lines: vec![StatLine { stat: SPD, flat: true, value: 50.0 }],
            ascend_variant: None,
            shape: None,
        };
        let b = Piece {
            id: 2,
            slot: 1,
            set: 1,
            lines: vec![StatLine { stat: SPD, flat: true, value: 10.0 }],
            ascend_variant: None,
            shape: None,
        };
        let mut st = balanced_settings();
        st.rules[SPD].max = Some(120.0); // base 100 + other 5 + 50 busts it
        let out = optimize(&[a, b], &[], &sets(), &ctx(), &st, |_| true);
        assert_eq!(out.builds.len(), 1);
        assert_eq!(out.builds[0].piece_ids, vec![2]);
    }

    /// The parallel split must not change the ANSWER, only how fast it
    /// arrives. Units are candidate-index prefixes now (`split_prefixes`),
    /// finer than a whole root subtree, and a prefix banks set counts and
    /// pushes picks that must unwind exactly — get that wrong and a build
    /// scores against the wrong set totals. Checked against the sequential
    /// walk on a run that COMPLETES, so both sides prove the whole space.
    #[test]
    fn parallel_split_finds_the_sequential_optimum() {
        let pool = pool(23, 8, 6);
        let mut st = balanced_settings();
        st.required_sets = vec![(3, 4)];
        st.top_n = 5;
        let seq = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
        assert!(seq.complete, "sequential run must finish for this to mean anything");
        for threads in [2usize, 3, 8] {
            let par = optimize_with(&pool, &[], &sets(), &ctx(), &st, threads, |_| true);
            assert!(par.complete, "{threads}-thread run did not finish");
            assert_eq!(
                par.builds.len(),
                seq.builds.len(),
                "{threads} threads returned a different build count"
            );
            for (i, (p, s)) in par.builds.iter().zip(seq.builds.iter()).enumerate() {
                assert!(
                    (p.score - s.score).abs() < 1e-9,
                    "{threads} threads: rank {i} scored {} vs {}",
                    p.score,
                    s.score
                );
            }
        }
    }

    /// Every work unit is walked exactly once and together they cover the
    /// whole space — the property that makes the split exact. Checked on the
    /// index arithmetic directly, because a duplicate prefix would silently
    /// double-count work and a missing one would drop builds.
    #[test]
    fn split_prefixes_partition_the_space() {
        let pool = pool(5, 6, 6);
        let st = balanced_settings();
        // Any slot list with known widths does; take the search's own.
        let out = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
        assert!(out.complete);
        // The planner is pure index maths over slot widths, so exercise it
        // against synthetic widths rather than reaching into the search.
        for workers in [2usize, 4, 16, 32] {
            let slots: Vec<(u8, Vec<Cand>)> = [40usize, 30, 20, 10]
                .iter()
                .enumerate()
                .map(|(d, &w)| {
                    (
                        d as u8 + 1,
                        (0..w)
                            .map(|_| Cand {
                                pool_idx: 0,
                                set: 0,
                                set_idx: 0,
                                eff: [0.0; STATS],
                                pot: [0.0; STATS],
                                pot_unit: [0.0; STATS],
                            })
                            .collect(),
                    )
                })
                .collect();
            let prefixes = split_prefixes(&slots, workers);
            let stride = prefixes[0].len();
            assert!(prefixes.iter().all(|p| p.len() == stride), "ragged prefixes");
            let mut seen: std::collections::HashSet<Vec<usize>> = std::collections::HashSet::new();
            for p in &prefixes {
                assert!(seen.insert(p.clone()), "duplicate unit {p:?}");
            }
            // Exactly the cartesian product of the split depths' widths.
            let expect: usize = slots[..stride].iter().map(|(_, c)| c.len()).product();
            assert_eq!(prefixes.len(), expect, "{workers} workers: units do not tile the space");
        }
    }

    /// A sheet landing EXACTLY on a min floor must be found, even when the
    /// f64 sum of its lines lands an ULP under it.
    ///
    /// Bellower: base C.RATE 0.15 plus six gear lines totals
    /// 0.99999999999999988898 against `min CR = 1.0`. The leaf refused her,
    /// and — worse — every profile bound above concluded no completion could
    /// reach the floor, so an exhaustive complete=true run pruned the subtree
    /// holding the best build in the pool and returned a worse one.
    ///
    /// The pool here is built so the ONLY sheet meeting the floor is that
    /// exact ULP-low sum, and it also carries the top score: a search that
    /// re-introduces a strict comparison anywhere returns nothing at all.
    #[test]
    fn a_floor_met_exactly_survives_ulp_summation() {
        // base[CR] is 0.15 (see `ctx`); these five sum with it to
        // 0.9999999999999999 — an ULP below 1.0, not 1.0.
        let cr = [0.18, 0.25, 0.07, 0.12, 0.23];
        let mut sum = ctx().base[CR];
        for v in cr {
            sum += v;
        }
        assert!(sum < 1.0, "test premise: the f64 sum must land UNDER the floor");
        assert!((sum - 1.0).abs() < 1e-12, "test premise: it must be one ULP, not a real miss");

        let mut pool = Vec::new();
        for (i, v) in cr.iter().enumerate() {
            let slot = (i + 1) as u8;
            // The floor-meeting piece, and a decoy with more HP but no C.RATE
            // — the decoy scores better on eHP, so only the floor keeps it out.
            pool.push(Piece {
                id: 100 + i as i64,
                slot,
                set: 0,
                lines: vec![StatLine { stat: CR, flat: false, value: *v }],
                ascend_variant: None,
                shape: None,
            });
            pool.push(Piece {
                id: 200 + i as i64,
                slot,
                set: 0,
                lines: vec![StatLine { stat: HP, flat: true, value: 5000.0 }],
                ascend_variant: None,
                shape: None,
            });
        }
        let mut st = survival_settings();
        st.rules[CR].min = Some(1.0);
        st.slot_enabled = [true, true, true, true, true, false, false, false, false];
        st.top_n = 1;

        let out = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
        assert!(out.complete, "the run must prove completeness");
        assert_eq!(out.builds.len(), 1, "the exactly-on-floor sheet is legal and must be returned");
        let ids = &out.builds[0].piece_ids;
        assert!(
            ids.iter().all(|id| (100..105).contains(id)),
            "must pick the C.RATE pieces, got {ids:?}"
        );
    }

    #[test]
    fn required_set_respected() {
        let pool = pool(5, 4, 6);
        let mut st = balanced_settings();
        st.required_sets = vec![(3, 4)];
        assert_exact(&pool, &sets(), &st);
        let out = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
        for b in &out.builds {
            let comp = b.sets.iter().find(|(s, _)| *s == 3).map(|(_, n)| *n).unwrap_or(0);
            assert!(comp >= 1, "build lacks required 4-piece set");
        }
    }

    /// A required set is a count of PIECES, and the reported build must wear
    /// that many. `build.sets` reports COMPLETIONS (pieces / def.pieces), so
    /// it cannot answer this on its own — the piece list is the evidence
    /// (a run requiring 4× Stone Skin and 4× Savage
    /// showed builds whose set line read "Savage 1", which is one COMPLETION
    /// of a 4-piece set — i.e. the requirement WAS met and the display is
    /// what misleads).
    #[test]
    fn required_set_piece_count_is_honoured() {
        for need in 1..=4u32 {
            let pool = pool(11, 5, 6);
            let mut st = balanced_settings();
            st.required_sets = vec![(3, need)];
            let out = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
            assert!(!out.builds.is_empty(), "no build for a {need}-piece requirement");
            for b in &out.builds {
                let worn = b
                    .piece_ids
                    .iter()
                    .filter_map(|id| pool.iter().find(|p| p.id == *id))
                    .filter(|p| p.set == 3)
                    .count() as u32;
                assert!(worn >= need, "required {need} pieces of set 3, build wears {worn}");
            }
        }
    }

    /// TWO required sets at once — the shape the user authored (4× Stone Skin
    /// plus 4× Savage). Both PIECE counts must hold in every reported build.
    #[test]
    fn two_required_sets_both_hold() {
        let pool = pool(7, 6, 6);
        let mut st = balanced_settings();
        st.required_sets = vec![(2, 2), (3, 2)];
        let out = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
        assert!(!out.builds.is_empty(), "no build for two 2-piece requirements");
        for b in &out.builds {
            for &(set, need) in &[(2i64, 2u32), (3, 2)] {
                let worn = b
                    .piece_ids
                    .iter()
                    .filter_map(|id| pool.iter().find(|p| p.id == *id))
                    .filter(|p| p.set == set)
                    .count() as u32;
                assert!(worn >= need, "required {need} pieces of set {set}, build wears {worn}");
            }
        }
    }

    #[test]
    fn infeasible_required_set_yields_empty() {
        let pool = pool(3, 3, 3);
        let mut st = balanced_settings();
        st.required_sets = vec![(2, 30)];
        let out = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
        assert!(out.builds.is_empty());
        assert!(out.complete);
    }

    /// "No set" (id 0) is requirable like a one-piece accessory set: it grants
    /// nothing, exactly as the proc accessories (Refresh & co.) grant nothing,
    /// and the counting path never special-cased it — `p.set == set` counts
    /// setless pieces like any other. The trap is `dense_idx`, which maps BOTH
    /// set 0 and an absent set to bucket 0; the feasibility guard must read the
    /// ID, not the index, or requiring setless silently returns no builds.
    #[test]
    fn required_no_set_is_searchable() {
        // Half the pieces in each slot are setless, so the requirement is
        // satisfiable but not free — the solver must actually choose them.
        let mut pool = pool(9, 4, 6);
        for p in pool.iter_mut() {
            if p.id % 2 == 0 {
                p.set = 0;
            }
        }
        let mut st = balanced_settings();
        st.required_sets = vec![(0, 3)];

        // The fast path agrees with brute force — the whole point.
        assert_exact(&pool, &sets(), &st);

        let out = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
        assert!(!out.builds.is_empty(), "requiring setless pieces found nothing");
        for b in &out.builds {
            let setless = b
                .piece_ids
                .iter()
                .filter(|id| pool.iter().find(|p| p.id == **id).unwrap().set == 0)
                .count();
            assert!(setless >= 3, "build has {setless} setless pieces, needed 3");
        }

        // Still infeasible when the pool cannot supply enough.
        let mut st_much = balanced_settings();
        st_much.required_sets = vec![(0, 30)];
        let none = optimize(&pool, &[], &sets(), &ctx(), &st_much, |_| true);
        assert!(none.builds.is_empty());
        assert!(none.complete);
    }

    #[test]
    fn dominance_reduction_reported() {
        // Piece 2 is a strict copy of piece 1 with worse values — must fall.
        let strong = Piece {
            id: 1,
            slot: 1,
            set: 1,
            lines: vec![StatLine { stat: HP, flat: true, value: 500.0 }],
            ascend_variant: None,
            shape: None,
        };
        let weak = Piece {
            id: 2,
            slot: 1,
            set: 1,
            lines: vec![StatLine { stat: HP, flat: true, value: 100.0 }],
            ascend_variant: None,
            shape: None,
        };
        let st = balanced_settings();
        let out = optimize(&[strong, weak], &[], &sets(), &ctx(), &st, |_| true);
        assert_eq!(out.reduction.len(), 1);
        assert_eq!(out.reduction[0].candidates, 2);
        assert_eq!(out.reduction[0].kept, 1);
        assert_eq!(out.builds[0].piece_ids, vec![1]);
    }

    /// Sets the run cannot see share one dominance group: under ATK-only
    /// scoring, a weaker piece of the HP set (set 1) falls to a plain
    /// stronger piece — but survives when its set is required, and when an
    /// eHP tie breaker makes HP relevant again.
    #[test]
    fn inert_sets_share_a_dominance_group() {
        let hp_set_piece = Piece {
            id: 1,
            slot: 1,
            set: 1, // 2-piece HP15% set — invisible to an ATK-only run
            lines: vec![StatLine { stat: ATK, flat: true, value: 50.0 }],
            ascend_variant: None,
            shape: None,
        };
        let plain = Piece {
            id: 2,
            slot: 1,
            set: 0,
            lines: vec![StatLine { stat: ATK, flat: true, value: 100.0 }],
            ascend_variant: None,
            shape: None,
        };
        let pool = vec![hp_set_piece, plain];
        let mut st = balanced_settings();
        for s in 0..STATS {
            st.rules[s].weight = 0.0;
        }
        st.rules[ATK].weight = 1.0;

        // Inert: cross-set dominance drops the set piece.
        assert_eq!(reduced_pool(&pool, &[], &sets(), &ctx(), &st).len(), 1);
        assert_exact(&pool, &sets(), &st);

        // Required: its pieces count toward the requirement — must survive.
        let mut required = st.clone();
        required.required_sets = vec![(1, 1)];
        assert_eq!(reduced_pool(&pool, &[], &sets(), &ctx(), &required).len(), 2);

        // eHP tie breaker sees HP — the HP set is relevant again.
        let mut tie = st.clone();
        tie.tie_breakers = vec![TieBreak::Ehp];
        assert_eq!(reduced_pool(&pool, &[], &sets(), &ctx(), &tie).len(), 2);
    }

    /// The run shape the direction bounds were built for: score on ONE axis,
    /// hard floors on two axes the score ignores — exactness must survive
    /// the coupled cuts and the warm start.
    #[test]
    fn floors_on_unscored_axes_stay_exact() {
        let mut st = balanced_settings();
        for s in 0..STATS {
            st.rules[s].weight = 0.0;
        }
        st.rules[SPD].weight = 1.0;
        st.rules[RES].min = Some(120.0);
        st.rules[ACC].min = Some(100.0);
        assert_exact(&pool(4242, 6, 5), &sets(), &st);
        // And with a floor high enough that most of the tree is infeasible.
        st.rules[RES].min = Some(220.0);
        assert_exact(&pool(4242, 6, 5), &sets(), &st);
    }

    /// A min floor the champion meets with zero gear is vacuous — the run
    /// must behave exactly as if it were not set.
    #[test]
    fn vacuous_min_floor_is_ignored() {
        let pool = pool(7, 4, 4);
        let mut st = balanced_settings();
        // Base SPD 100 + other 5 — a floor at 90 can never bind.
        st.rules[SPD].min = Some(90.0);
        let with = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
        st.rules[SPD].min = None;
        let without = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
        assert_eq!(with.builds.len(), without.builds.len());
        for (a, b) in with.builds.iter().zip(without.builds.iter()) {
            assert!((a.score - b.score).abs() < 1e-9);
        }
    }

    /// Equal-score builds rank by the tie-breaker keys, lexicographically —
    /// and the bound must keep tied branches alive to find the winner.
    #[test]
    fn tie_breakers_rank_equal_scores() {
        // Slot 1: two same-set pieces with EQUAL SPD, different HP. Slot 2:
        // one neutral piece. Score = SPD only → both builds tie exactly.
        let p = |id, slot, hp, spd| Piece {
            id,
            slot,
            set: 1,
            lines: vec![
                StatLine { stat: SPD, flat: true, value: spd },
                StatLine { stat: HP, flat: true, value: hp },
            ],
            ascend_variant: None,
            shape: None,
        };
        let pool = vec![p(1, 1, 100.0, 40.0), p(2, 1, 900.0, 40.0), p(3, 2, 0.0, 0.0)];
        let mut st = balanced_settings();
        for s in 0..STATS {
            st.rules[s].weight = 0.0;
        }
        st.rules[SPD].weight = 1.0;
        st.top_n = 1;
        st.tie_breakers = vec![TieBreak::Stat(HP)];
        let out = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
        assert!(out.complete);
        assert_eq!(out.builds.len(), 1);
        // The HP-richer piece 2 must win the tie.
        assert!(
            out.builds[0].piece_ids.contains(&2),
            "tie breaker lost: {:?}",
            out.builds[0].piece_ids
        );

        // eHP as a breaker prefers the same piece (more HP = more eHP).
        st.tie_breakers = vec![TieBreak::Ehp];
        let out = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
        assert!(out.builds[0].piece_ids.contains(&2));
    }

    /// Kept-slot pieces fold into totals, complete sets ACROSS the boundary
    /// (fixed + searched), appear in the build ids, and never branch.
    #[test]
    fn fixed_pieces_fold_into_builds() {
        // Fixed: slot 1 piece of set 1 (2-piece HP15% set). Searched: slot 2
        // offers a set-1 piece (completes the set) and a plain stronger one.
        let fixed = vec![Piece {
            id: 90,
            slot: 1,
            set: 1,
            lines: vec![StatLine { stat: HP, flat: true, value: 200.0 }],
            ascend_variant: None,
            shape: None,
        }];
        let completes = Piece {
            id: 91,
            slot: 2,
            set: 1,
            lines: vec![StatLine { stat: HP, flat: true, value: 100.0 }],
            ascend_variant: None,
            shape: None,
        };
        let plain = Piece {
            id: 92,
            slot: 2,
            set: 0,
            lines: vec![StatLine { stat: HP, flat: true, value: 1000.0 }],
            ascend_variant: None,
            shape: None,
        };
        let mut st = balanced_settings();
        for s in 0..STATS {
            st.rules[s].weight = 0.0;
        }
        st.rules[HP].weight = 1.0;
        st.top_n = 2;
        // Only slot 2 is searched; slot 1 is the kept slot.
        st.slot_enabled = [false; 9];
        st.slot_enabled[1] = true;
        let c = ctx();
        let out = optimize(&[completes.clone(), plain.clone()], &fixed, &sets(), &c, &st, |_| true);
        assert!(out.complete);
        assert_eq!(out.builds.len(), 2);
        for b in &out.builds {
            assert!(b.piece_ids.contains(&90), "fixed piece missing from build ids");
            // Totals must equal the full gear math over fixed + picked.
            let picked: Vec<&Piece> = [&fixed[0]]
                .into_iter()
                .chain([&completes, &plain].into_iter().filter(|p| b.piece_ids.contains(&p.id)))
                .collect();
            let gear = gear_bonus(&picked, &sets(), &c.base, 1.0);
            for s in 0..STATS {
                let want = c.base[s] + c.other[s] + gear[s];
                assert!((b.totals[s] - want).abs() < 1e-6, "axis {s}: {} != {want}", b.totals[s]);
            }
        }
        // Set completion across the fixed boundary: the set-1 build carries
        // the completed set even though only ONE of its pieces was searched.
        let set_build = out.builds.iter().find(|b| b.piece_ids.contains(&91)).unwrap();
        assert_eq!(set_build.sets, vec![(1, 1)]);
        // Rank 1 is the completing piece: 100 flat + 15% of 15000 base HP
        // (2250) beats the plain 1000 flat — only possible if the search
        // credits the set completion across the fixed boundary.
        assert!(out.builds[0].piece_ids.contains(&91));
    }

    /// A required set satisfiable only WITH the fixed pieces counts them.
    #[test]
    fn required_set_counts_fixed_pieces() {
        let fixed = vec![
            Piece { id: 80, slot: 1, set: 3, lines: vec![], ascend_variant: None, shape: None },
            Piece { id: 81, slot: 2, set: 3, lines: vec![], ascend_variant: None, shape: None },
            Piece { id: 82, slot: 3, set: 3, lines: vec![], ascend_variant: None, shape: None },
        ];
        let searched = vec![
            Piece { id: 83, slot: 4, set: 3, lines: vec![], ascend_variant: None, shape: None },
            Piece {
                id: 84,
                slot: 4,
                set: 0,
                lines: vec![StatLine { stat: HP, flat: true, value: 500.0 }],
                ascend_variant: None,
                shape: None,
            },
        ];
        let mut st = balanced_settings();
        st.required_sets = vec![(3, 4)]; // 4-piece set: 3 fixed + 1 searched
        st.slot_enabled = [false; 9];
        st.slot_enabled[3] = true;
        let out = optimize(&searched, &fixed, &sets(), &ctx(), &st, |_| true);
        assert!(out.complete);
        // Only the completing piece 83 satisfies the requirement — the
        // stat-richer 84 must be rejected.
        assert_eq!(out.builds.len(), 1);
        assert!(out.builds[0].piece_ids.contains(&83));
    }

    #[test]
    fn cancel_returns_partial() {
        let pool = pool(11, 8, 9);
        let st = balanced_settings();
        let mut calls = 0;
        let out = optimize(&pool, &[], &sets(), &ctx(), &st, |_| {
            calls += 1;
            calls < 2
        });
        assert!(!out.complete || calls < 2);
    }

    #[test]
    fn gear_bonus_matches_hand_computation() {
        let base = core_sheet([10000.0, 1000.0, 800.0, 100.0, 30.0, 60.0, 0.15, 0.5]);
        let p1 = Piece {
            id: 1,
            slot: 1,
            set: 1,
            lines: vec![
                StatLine { stat: ATK, flat: true, value: 100.0 },
                StatLine { stat: HP, flat: false, value: 0.1 },
            ],
            ascend_variant: None,
            shape: None,
        };
        let p2 = Piece {
            id: 2,
            slot: 2,
            set: 1,
            lines: vec![
                StatLine { stat: HP, flat: true, value: 500.0 },
                // Crit lines are "percent"-encoded but add directly.
                StatLine { stat: CR, flat: false, value: 0.12 },
                StatLine { stat: CD, flat: false, value: 0.6 },
            ],
            ascend_variant: None,
            shape: None,
        };
        let defs = vec![SetDef {
            set: 1,
            pieces: 2,
            bonuses: vec![StatLine { stat: HP, flat: false, value: 0.15 }],
            tiers: vec![],
        }];
        let out = gear_bonus(&[&p1, &p2], &defs, &base, 1.0);
        // HP: 500 flat + (0.10 + 0.15) × 10000 = 3000
        assert!((out[HP] - 3000.0).abs() < 1e-9);
        assert!((out[ATK] - 100.0).abs() < 1e-9);
        assert!((out[DEF] - 0.0).abs() < 1e-9);
        // Crit adds the fraction directly (never × base 0.15/0.5).
        assert!((out[CR] - 0.12).abs() < 1e-9);
        assert!((out[CD] - 0.6).abs() < 1e-9);
    }

    #[test]
    fn variable_set_applies_highest_tier_once() {
        let base = core_sheet([10000.0, 1000.0, 800.0, 100.0, 30.0, 60.0, 0.15, 0.5]);
        let tiered = SetDef {
            set: 58,
            pieces: 0,
            bonuses: vec![],
            tiers: vec![
                SetTier {
                    pieces: 1,
                    bonuses: vec![StatLine { stat: RES, flat: true, value: 20.0 }],
                },
                SetTier {
                    pieces: 2,
                    bonuses: vec![
                        StatLine { stat: RES, flat: true, value: 20.0 },
                        StatLine { stat: HP, flat: false, value: 0.15 },
                    ],
                },
            ],
        };
        let piece = |id: i64, slot: u8| Piece {
            id,
            slot,
            set: 58,
            lines: vec![],
            ascend_variant: None,
            shape: None,
        };
        let one = piece(1, 1);
        let two = piece(2, 2);

        let single = gear_bonus(&[&one], std::slice::from_ref(&tiered), &base, 1.0);
        assert!((single[RES] - 20.0).abs() < 1e-9);
        assert!((single[HP] - 0.0).abs() < 1e-9);

        // Two pieces: tier 2 REPLACES tier 1 (totals, not increments).
        let both = gear_bonus(&[&one, &two], &[tiered], &base, 1.0);
        assert!((both[RES] - 20.0).abs() < 1e-9);
        assert!((both[HP] - 1500.0).abs() < 1e-9);
    }

    // ----------------------------- damage objective -----------------------------

    /// A 4.65×ATK + small own-HP scaler vs a 3000-DEF enemy, guaranteed crit,
    /// own ignore-DEF 5% and the 2-piece SPD set granting 10% per completion —
    /// exercises every damage term (L axes, crit, mitigation, set ignore-DEF).
    fn damage_objective() -> DamageObjective {
        DamageObjective {
            weight: 1.0,
            potential: 1.0,
            c0: 500.0,
            coeff: {
                let mut c = [0.0; STATS];
                c[ATK] = 4.65;
                c[HP] = 0.02;
                c
            },
            cross: None,
            dilution: None,
            dealt_axes: vec![],
            max_hp_hit_cap: None,
            max_hp_final_cap: None,
            crit_mode: CritMode::Crit,
            crit_cap: 1.0,
            crit_chance_delta: 0.0,
            crit_damage_delta: 0.0,
            enemy_def: 3000.0,
            ignore_def_own: 0.05,
            // A 2pc set granting 10% ignore-DEF per completion.
            set_grants: vec![pool::SetDamageGrant {
                set: 2,
                ig: [0.0, 0.0, 0.1, 0.1, 0.2, 0.2, 0.3, 0.3, 0.4, 0.4],
                dmg_mul: [0.0; 10],
            }],
            gates: vec![],
            rider: None,
        }
    }

    fn damage_settings() -> Settings {
        let mut st = balanced_settings();
        for r in st.rules.iter_mut() {
            r.weight = 0.0;
        }
        st.damage = Some(damage_objective());
        st
    }

    #[test]
    fn exact_matches_brute_force_pure_damage() {
        assert_exact(&pool(11, 3, 6), &sets(), &damage_settings());
    }

    /// The anomalous damage-TAKEN fold, alone: eHP carries
    /// `/ (1 − Σ t[axis])` and every bound folding that ceiling — the
    /// direction plane's `we`, the profile arms' `m0`, the `opt` optimism
    /// via `score_axes` — still proves the brute-force optimum. The random
    /// pool rolls lines on all 16 axes, so the folded axes really move
    /// between builds.
    #[test]
    fn exact_matches_brute_force_ehp_taken_fold() {
        let mut st = survival_settings();
        st.taken_axes = vec![ANOM + 4, ANOM + 6]; // boss enemy: PvE + Boss taken
        assert_exact(&pool(2027, 3, 6), &sets(), &st);
    }

    /// The taken fold with a weighted stat sharing the pool — the
    /// multi-objective path, where the eHP direction plane and its tangent
    /// family are armed and each must cover the WHOLE (factored) score.
    #[test]
    fn exact_matches_brute_force_ehp_taken_fold_weighted() {
        let mut st = survival_settings();
        st.ehp_weight = 0.6;
        st.taken_axes = vec![ANOM + 5]; // PvP enemy: PvP taken
        st.rules[SPD].weight = 0.4;
        assert_exact(&pool(2028, 3, 6), &sets(), &st);
    }

    /// BOTH curves scored with both folds live: the corner covers
    /// (`ehp_cover` filling from `ehp_axis`, `dmg_cover` from
    /// `formula_axis`) and both profile arms' ceilings must stay
    /// over-estimates, or a true optimum gets pruned.
    #[test]
    fn exact_matches_brute_force_both_curves_anomalous_folds() {
        let mut st = damage_settings();
        st.ehp_weight = 0.5;
        st.taken_axes = vec![ANOM + 4, ANOM + 6];
        if let Some(d) = st.damage.as_mut() {
            d.weight = 0.5;
            d.dealt_axes = vec![ANOM, ANOM + 2];
        }
        assert_exact(&pool(2029, 3, 6), &sets(), &st);
    }

    /// An eHP TIE BREAKER reads the same factored eHP the score does, so
    /// dominance must keep variants that win only on a taken axis.
    #[test]
    fn exact_matches_brute_force_ehp_taken_tie_breaker() {
        let mut st = balanced_settings();
        for r in st.rules.iter_mut() {
            r.weight = 0.0;
        }
        st.rules[SPD].weight = 1.0;
        st.taken_axes = vec![ANOM + 5];
        st.tie_breakers = vec![TieBreak::Ehp];
        assert_exact(&pool(2030, 3, 6), &sets(), &st);
    }

    /// The taken factor never divides by a denominator at or past its pole:
    /// even an absurd sum clamps at [`TAKEN_FLOOR`], so eHP stays finite
    /// and the ceiling stays a usable (admissible) constant.
    #[test]
    fn taken_factor_clamps_at_its_pole() {
        let mut st = survival_settings();
        st.taken_axes = vec![ANOM + 4, ANOM + 5];
        let mut totals = [0.0; STATS];
        totals[HP] = 20_000.0;
        totals[DEF] = 1_000.0;
        // Σ = 3.0 — far past the pole at 1.0.
        totals[ANOM + 4] = 1.5;
        totals[ANOM + 5] = 1.5;
        let v = ehp_at(&totals, &totals, &st);
        assert!(v.is_finite(), "eHP must stay finite past the pole");
        let raw = ehp(totals[HP], totals[DEF], &st.ehp_curve());
        assert!((v - raw / TAKEN_FLOOR).abs() < 1e-6, "clamped at TAKEN_FLOOR");
        // The ceiling clamps identically.
        assert!((st.taken_ceiling(|s| totals[s]) - TAKEN_FLOOR).abs() < 1e-12);
    }

    /// The two rules the FRONTEND has to mirror, pinned so changing one here
    /// fails until its twin moves too.
    ///
    /// The UI prints eHP beside the solver's own (the Stats tab's Current
    /// against Reachable, a build's column against the reference row), and it
    /// folds the same axes through `takenReduction` in `src/optimizer/model.ts`
    /// — which needs this exact floor. `StatLine::adds_directly` has the same
    /// twin there (`addsDirectly`), which the scenario's aura and area bonuses
    /// ask before scaling a percent value by the champion's base. A number that
    /// disagrees is not a crash; it is a column that quietly contradicts the
    /// ranking beside it.
    #[test]
    fn the_frontend_mirrors_pin_the_taken_floor_and_the_direct_axes() {
        assert!(
            (TAKEN_FLOOR - 0.05).abs() < 1e-12,
            "TAKEN_FLOOR moved — update `TAKEN_FLOOR` in src/optimizer/model.ts too"
        );
        // `addsDirectly(axis, flat)` in model.ts: flat, the crit axes, and
        // every anomalous axis — and nothing else.
        for s in 0..STATS {
            let pct = StatLine { stat: s, flat: false, value: 1.0 };
            let flat = StatLine { stat: s, flat: true, value: 1.0 };
            assert!(flat.adds_directly(), "points always add directly");
            assert_eq!(
                pct.adds_directly(),
                s == CR || s == CD || s >= ANOM,
                "axis {s} disagrees with `addsDirectly` in src/optimizer/model.ts"
            );
        }
    }

    /// A taken bonus raises eHP by exactly the documented layer — the
    /// formula, pinned against a hand-computed value so a refactor cannot
    /// silently turn the divide into a multiply.
    #[test]
    fn taken_fold_divides_the_ehp_curve() {
        let mut st = survival_settings();
        st.taken_axes = vec![ANOM + 5];
        let mut totals = [0.0; STATS];
        totals[HP] = 40_000.0;
        totals[DEF] = 2_000.0;
        let plain = ehp_at(&totals, &totals, &st);
        totals[ANOM + 5] = 0.05; // 5% PvP damage taken down
        let folded = ehp_at(&totals, &totals, &st);
        assert!((folded - plain / 0.95).abs() < 1e-6);
        // ...which is MORE than a naive +5% of eHP.
        assert!(folded > plain * 1.05);
    }

    /// The anomalous dealt-damage fold (enemy-kind aware `dealt_axes`):
    /// damage carries the `× (1 + Σ t[axis])` factor, and every bound — the
    /// direction planes and profile arms fold its ceiling as a constant —
    /// still proves the brute-force optimum. The random pool rolls lines on
    /// all 16 axes, so the folded axes really move between builds; a second
    /// weighted stat keeps the run multi-objective (planes armed).
    #[test]
    fn exact_matches_brute_force_damage_anomalous_fold() {
        let mut st = damage_settings();
        if let Some(d) = st.damage.as_mut() {
            d.dealt_axes = vec![ANOM, ANOM + 2]; // boss enemy: PvE + Boss dealt
        }
        st.rules[SPD].weight = 0.3;
        assert_exact(&pool(1113, 3, 6), &sets(), &st);
    }

    /// A piece of a benevolent set (monotone ignore-DEF ladder, nothing on
    /// a harming axis) absorbs a stat-dominated INERT piece
    /// — one-directionally, and only while the ladder is
    /// monotone.
    #[test]
    fn benevolent_set_piece_absorbs_dominated_inert() {
        let ig_piece = |id: i64, atk: f64| Piece {
            id,
            slot: 1,
            set: 2, // ignore-DEF grant set (see damage_objective)
            lines: vec![StatLine { stat: ATK, flat: true, value: atk }],
            ascend_variant: None,
            shape: None,
        };
        let plain = |id: i64, atk: f64| Piece {
            id,
            slot: 1,
            set: 0,
            lines: vec![StatLine { stat: ATK, flat: true, value: atk }],
            ascend_variant: None,
            shape: None,
        };
        let st = damage_settings();

        // Set piece ≥ on every helping axis → the inert piece falls.
        let pool = vec![ig_piece(1, 100.0), plain(2, 50.0)];
        assert_eq!(reduced_pool(&pool, &[], &sets(), &ctx(), &st).len(), 1);
        assert_exact(&pool, &sets(), &st);

        // Never the other way: a STRONGER plain piece must not absorb the
        // set piece — dropping it could lose the grant.
        let pool = vec![ig_piece(1, 50.0), plain(2, 100.0)];
        assert_eq!(reduced_pool(&pool, &[], &sets(), &ctx(), &st).len(), 2);

        // A non-monotone ladder disables the absorption.
        let mut dip = damage_settings();
        if let Some(d) = dip.damage.as_mut() {
            d.set_grants[0].ig = [0.0, 0.0, 0.2, 0.2, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1];
        }
        let pool = vec![ig_piece(1, 100.0), plain(2, 50.0)];
        assert_eq!(reduced_pool(&pool, &[], &sets(), &ctx(), &dip).len(), 2);
    }

    /// Set-granted DAMAGE MULTIPLIERS (Fury/Zeal-style) join the objective:
    /// the amp folds exactly at leaves and rides an admissible ceiling in
    /// every bound.
    #[test]
    fn exact_matches_brute_force_damage_with_set_amp() {
        let mut st = damage_settings();
        if let Some(d) = st.damage.as_mut() {
            // Set 1 (2pc): +8% damage per completion; set 2 keeps its
            // ignore-DEF ladder — both channels active at once.
            d.set_grants.push(pool::SetDamageGrant {
                set: 1,
                ig: [0.0; 10],
                dmg_mul: [0.0, 0.0, 0.08, 0.08, 0.16, 0.16, 0.24, 0.24, 0.32, 0.32],
            });
        }
        assert_exact(&pool(77, 3, 6), &sets(), &st);
    }

    #[test]
    fn exact_matches_brute_force_damage_average_crit() {
        let mut st = damage_settings();
        if let Some(d) = st.damage.as_mut() {
            d.crit_mode = CritMode::Avg;
        }
        assert_exact(&pool(23, 3, 6), &sets(), &st);
    }

    /// "Never crits" reads NEITHER crit stat — the crit multiplier pins to
    /// 1 and every bound's κ is 0. Exactness must hold with crit-heavy
    /// pieces in the pool (they compete on their other lines only).
    #[test]
    fn exact_matches_brute_force_damage_never_crit() {
        let mut st = damage_settings();
        if let Some(d) = st.damage.as_mut() {
            d.crit_mode = CritMode::Never;
        }
        assert_exact(&pool(29, 3, 6), &sets(), &st);
    }

    /// Scenario crit-stat effects (flat C.RATE/C.DMG deltas): the shifted
    /// crit composition must stay exact in both crit modes — including a
    /// C.DMG debuff big enough to clamp low-CD sheets at 0, the corner
    /// where the second envelope plane stands down.
    #[test]
    fn exact_matches_brute_force_damage_crit_deltas() {
        for (mode, cr_d, cd_d) in [
            (CritMode::Crit, 0.0, 0.30),
            (CritMode::Avg, 0.30, 0.15),
            (CritMode::Avg, -0.15, -0.30),
            (CritMode::Crit, 0.0, -2.0), // clamp engages: plane 2 must stand down
        ] {
            let mut st = damage_settings();
            if let Some(d) = st.damage.as_mut() {
                d.crit_mode = mode;
                d.crit_chance_delta = cr_d;
                d.crit_damage_delta = cd_d;
            }
            assert_exact(&pool(37, 3, 6), &sets(), &st);
        }
    }

    /// Damage sharing the pool with a weighted stat stays exact — the damage
    /// envelope direction and the composite corner bound must never cut the
    /// true optimum.
    #[test]
    fn exact_matches_brute_force_weighted_damage() {
        let pool = pool(31, 3, 6);
        let mut st = damage_settings();
        if let Some(d) = st.damage.as_mut() {
            d.weight = 2.0 / 3.0;
        }
        st.rules[SPD].weight = 1.0 / 3.0;
        stat_potentials(&pool, &[], &sets(), &ctx(), &st, 1, |_, _| true).apply_to(&mut st);
        assert!(st.damage.as_ref().unwrap().potential > 1.0, "damage ghost must have run");
        assert!(st.potentials[SPD] > 1.0, "SPD ghost must have run");
        assert_exact(&pool, &sets(), &st);
        // The damage ghost's maximum is the pure-damage optimum by definition.
        let pure = optimize(&pool, &[], &sets(), &ctx(), &damage_settings(), |_| true);
        assert!((pure.builds[0].score - st.damage.as_ref().unwrap().potential).abs() < 1e-6);
    }

    /// Damage + eHP sharing one pool (the nuker-with-survivability run): the
    /// eHP profile bound must stand down and everything stays exact.
    #[test]
    fn exact_matches_brute_force_damage_plus_ehp() {
        let pool = pool(47, 3, 5);
        let mut st = damage_settings();
        if let Some(d) = st.damage.as_mut() {
            d.weight = 0.5;
        }
        st.ehp_weight = 0.5;
        stat_potentials(&pool, &[], &sets(), &ctx(), &st, 1, |_, _| true).apply_to(&mut st);
        assert_exact(&pool, &sets(), &st);
    }

    // ------------------- grants that move with her own gear -------------------

    /// Every sheet the pool can build — the brute-force walk, unfiltered.
    fn all_sheets(pool: &[Piece], defs: &[SetDef], c: &ChampionCtx) -> Vec<[f64; STATS]> {
        let slots: Vec<Vec<&Piece>> = (1..=9u8)
            .map(|slot| pool.iter().filter(|p| p.slot == slot).collect::<Vec<_>>())
            .filter(|v| !v.is_empty())
            .collect();
        let mut out = Vec::new();
        let mut idx = vec![0usize; slots.len()];
        'outer: loop {
            let picked: Vec<&Piece> = idx.iter().enumerate().map(|(d, &i)| slots[d][i]).collect();
            let gear = gear_bonus(&picked, defs, &c.base, c.set_amplifier);
            let mut t = [0.0; STATS];
            for s in 0..STATS {
                t[s] = c.base[s] + c.other[s] + gear[s];
            }
            out.push(c.sheet(t));
            for d in (0..slots.len()).rev() {
                idx[d] += 1;
                if idx[d] < slots[d].len() {
                    continue 'outer;
                }
                idx[d] = 0;
                if d == 0 {
                    break 'outer;
                }
            }
        }
        out
    }

    /// The median of one axis over sheets — a threshold both sides of which
    /// are buildable.
    fn median_of(sheets: &[[f64; STATS]], axis: usize) -> f64 {
        let mut v: Vec<f64> = sheets.iter().map(|t| t[axis]).collect();
        v.sort_by(f64::total_cmp);
        v[v.len() / 2]
    }

    /// A build's WORN pieces per set ([`worn_sets`] over its picks) — what
    /// the readout's grant ladders read, not `Build::sets`' completions.
    fn worn_of(pool: &[Piece], b: &Build) -> Vec<(i64, u32)> {
        let picked: Vec<&Piece> = pool.iter().filter(|p| b.piece_ids.contains(&p.id)).collect();
        worn_sets(&picked)
    }

    fn gate(axis: usize, threshold: f64, above: bool) -> GearGate {
        GearGate { axis, threshold, above, strict: true, ig: 0.0, dmul: 0.0, taken: 0.0 }
    }

    /// A grant the build's OWN stat switches on against the enemy's — a
    /// damage multiplier while her MAX HP is BELOW a threshold (Bring It
    /// Down's shape: more HP can switch it off, so HP harms dominance), an
    /// ignore-DEF while her ATK is above one, and the eHP twins (a
    /// damage-taken cut on each side). Exact per build, bounded at each
    /// gate's best case — brute force agrees for damage, eHP, both in one
    /// pool, and on a coupled sheet.
    #[test]
    fn stat_gates_flip_per_build_and_stay_exact() {
        let pool = pool(29, 3, 6);
        let defs = sets();
        let sheets = all_sheets(&pool, &defs, &ctx());
        let (hp_mid, atk_mid, def_mid) =
            (median_of(&sheets, HP), median_of(&sheets, ATK), median_of(&sheets, DEF));
        let below = GearGate { dmul: 0.5, ..gate(HP, hp_mid, false) };
        let above = GearGate { ig: 0.2, strict: false, ..gate(ATK, atk_mid, true) };
        // Both sides of every gate are buildable — or the test proves nothing.
        for g in [below, above] {
            assert!(sheets.iter().any(|t| g.on(t)) && sheets.iter().any(|t| !g.on(t)));
        }
        let mut st = damage_settings();
        st.damage.as_mut().unwrap().gates = vec![below, above];
        assert_exact(&pool, &defs, &st);
        // The low side is worth taking here: the winner sits under the HP
        // threshold even though the objective itself scales with HP.
        let out = optimize(&pool, &[], &defs, &ctx(), &st, |_| true);
        assert!(out.builds[0].totals[HP] < hp_mid);
        // The readout turns the gates on from the build's own sheet.
        let d = st.damage.as_ref().unwrap();
        for b in &out.builds {
            let worn = worn_of(&pool, b);
            let (ig, amp) = d.mods_at(&worn, &b.totals);
            assert!((b.damage.unwrap() - d.value(&b.totals, ig, amp, &st.ehp)).abs() < 1e-6);
        }

        let mut se = survival_settings();
        se.taken_gates = vec![
            GearGate { taken: 0.4, strict: false, ..gate(HP, hp_mid, false) },
            GearGate { taken: 0.2, ..gate(DEF, def_mid, true) },
        ];
        assert_exact(&pool, &defs, &se);

        let mut both = st.clone();
        both.damage.as_mut().unwrap().weight = 0.5;
        both.ehp_weight = 0.5;
        both.taken_gates = se.taken_gates.clone();
        stat_potentials(&pool, &[], &defs, &ctx(), &both, 1, |_, _| true).apply_to(&mut both);
        assert_exact(&pool, &defs, &both);

        // On a coupled sheet the gates read the coupled totals.
        let mut c = ctx();
        c.coupling = vec![Coupling { to: HP, from: HP, k: 0.1 }];
        let hp_mid = median_of(&all_sheets(&pool, &defs, &c), HP);
        let mut sc = damage_settings();
        sc.damage.as_mut().unwrap().gates = vec![GearGate { dmul: 0.5, ..gate(HP, hp_mid, false) }];
        assert_exact_in(&pool, &defs, &c, &sc);
    }

    /// A gate no build can cross is settled before the search: one on
    /// across the whole reachable range becomes a constant (its axis stops
    /// harming dominance), one off across it drops out — same answer.
    #[test]
    fn unreachable_gates_settle_to_constants() {
        let pool = pool(29, 3, 6);
        let defs = sets();
        let mut st = damage_settings();
        st.damage.as_mut().unwrap().gates = vec![
            GearGate { dmul: 0.3, ..gate(HP, 1e9, false) }, // always on
            GearGate { dmul: 0.7, ..gate(HP, 1e9, true) },  // never on
        ];
        let mut settled = st.clone();
        settle_gates(&mut settled, &pool, &[], &defs, &ctx());
        let g = &settled.damage.as_ref().unwrap().gates;
        assert_eq!(g.len(), 1);
        assert_eq!(g[0].threshold, f64::INFINITY);
        assert!(!relevance(&settled).1[HP], "a settled gate no longer harms HP");
        assert_exact(&pool, &defs, &st);
        let mut plain = damage_settings();
        let d = plain.damage.as_mut().unwrap();
        d.c0 *= 1.3;
        for c in d.coeff.iter_mut() {
            *c *= 1.3;
        }
        let a = optimize(&pool, &[], &defs, &ctx(), &st, |_| true);
        let b = optimize(&pool, &[], &defs, &ctx(), &plain, |_| true);
        assert!((a.builds[0].score - b.builds[0].score).abs() < 1e-6 * b.builds[0].score);
    }

    /// A gate whose threshold sits EXACTLY on the edge of what the pool can
    /// reach is not settled away (the reachable range carries a rounding
    /// margin), and a settled gate that COSTS (always on, a damage cut) is
    /// bounded at its real value — both stay exact.
    #[test]
    fn edge_and_costly_gates_settle_exactly() {
        let pool = pool(29, 3, 6);
        let defs = sets();
        let sheets = all_sheets(&pool, &defs, &ctx());
        let hp_max = sheets.iter().map(|t| t[HP]).fold(f64::NEG_INFINITY, f64::max);
        let edge = GearGate { dmul: 0.4, strict: false, ..gate(HP, hp_max, true) };
        let mut st = damage_settings();
        st.damage.as_mut().unwrap().gates = vec![edge];
        let mut settled = st.clone();
        settle_gates(&mut settled, &pool, &[], &defs, &ctx());
        assert_eq!(settled.damage.as_ref().unwrap().gates, vec![edge], "the edge gate stays live");
        assert_exact(&pool, &defs, &st);

        let mut costly = damage_settings();
        costly.damage.as_mut().unwrap().gates =
            vec![GearGate { dmul: -0.3, ..gate(HP, 1e9, false) }];
        let mut settled = costly.clone();
        settle_gates(&mut settled, &pool, &[], &defs, &ctx());
        let d = settled.damage.as_ref().unwrap();
        assert_eq!(d.gate_ceiling(), (0.0, 0.7), "a settled gate's ceiling is its value");
        assert_exact(&pool, &defs, &costly);
    }

    /// The "X of Y candidates" preview settles gates by the run's own
    /// function, KEPT pieces included: a gate the searched pool alone could
    /// cross, which a kept piece pushes out of reach, settles in both — so
    /// the preview counts exactly the candidates the run branches over.
    #[test]
    fn preview_settles_gates_with_the_kept_pieces() {
        let pool = pool(29, 12, 6);
        let defs = sets();
        // An ACC gate: the damage formula never reads ACC, so only the live
        // gate makes it an axis dominance must keep.
        let acc_mid = median_of(&all_sheets(&pool, &defs, &ctx()), ACC);
        let mut st = damage_settings();
        st.damage.as_mut().unwrap().gates = vec![GearGate { ig: 0.2, ..gate(ACC, acc_mid, true) }];
        // A kept slot-7 piece lifts every sheet over the threshold: the gate
        // is on for every build the run can make.
        let fixed = vec![Piece {
            id: 900,
            slot: 7,
            set: 0,
            lines: vec![StatLine { stat: ACC, flat: true, value: 1e6 }],
            ascend_variant: None,
            shape: None,
        }];
        let kept = |r: &[SlotReduction]| r.iter().map(|r| r.kept).sum::<usize>();
        let run = optimize(&pool, &fixed, &defs, &ctx(), &st, |_| true);
        assert!(run.complete);
        let preview = reduction_stats(&pool, &fixed, &defs, &ctx(), &st);
        assert_eq!(kept(&preview), kept(&run.reduction));
        assert_eq!(reduced_pool(&pool, &fixed, &defs, &ctx(), &st).len(), kept(&run.reduction));
        let worth = dominance_verdicts(&pool, &fixed, &defs, &ctx(), &st);
        assert_eq!(worth.iter().filter(|v| v.beaten_by.is_none()).count(), kept(&run.reduction));
        // Without the kept piece the gate stays live and ACC counts in
        // dominance: more pieces survive — the count a preview blind to them showed.
        let blind = reduction_stats(&pool, &[], &defs, &ctx(), &st);
        assert!(kept(&blind) > kept(&preview), "the settled gate must change the count");
    }

    /// Under Lore of Steel the search sums a LINEAR set amplifier while the
    /// readout rounds it the game's way; a gate whose threshold sits between
    /// the two sheets of a build is decided on the game-exact one in both —
    /// so the score and `Build::damage` never disagree on it — and the run
    /// stays exact against brute force.
    #[test]
    fn gates_read_the_game_exact_sheet_under_lore_of_steel() {
        let pool = pool(5, 3, 4);
        let defs = sets();
        let mut c = ctx();
        c.los_amp = 0.15;
        c.set_amplifier = 1.15;
        // A build whose SPD rounds AWAY from the linear sheet: the gate's
        // threshold goes between its two readings.
        let mut straddle = None;
        let slots: Vec<Vec<&Piece>> =
            (1..=4u8).map(|s| pool.iter().filter(|p| p.slot == s).collect()).collect();
        'find: for a in &slots[0] {
            for b in &slots[1] {
                for x in &slots[2] {
                    for y in &slots[3] {
                        let picked = [*a, *b, *x, *y];
                        let gear = gear_bonus(&picked, &defs, &c.base, c.set_amplifier);
                        let linear = c.base[SPD] + c.other[SPD] + gear[SPD];
                        let exact = reported_sheet(&picked, &defs, &c).0[SPD];
                        if (exact - linear).abs() > 0.1 {
                            straddle = Some((linear, exact));
                            break 'find;
                        }
                    }
                }
            }
        }
        let (linear, exact) = straddle.expect("the pool must round some build's SPD");
        let threshold = (linear + exact) / 2.0;
        let mut st = damage_settings();
        st.damage.as_mut().unwrap().gates =
            vec![GearGate { dmul: 0.5, ..gate(SPD, threshold, exact > linear) }];
        st.top_n = 81; // every build, the straddling one included
        assert_exact_in(&pool, &defs, &c, &st);
        let out = optimize(&pool, &[], &defs, &c, &st, |_| true);
        assert_eq!(out.builds.len(), 81);
        for b in &out.builds {
            // Pure damage: the score is the damage on the linear sheet, the
            // readout the same on the exact one — a fraction of a point
            // apart, never a gate's 50%.
            let d = b.damage.unwrap();
            assert!((b.score - d).abs() < 1e-3 * d, "score {} vs readout {d}", b.score);
        }
    }

    /// The additive cover of a product of two stats never reads below it, on
    /// any sheet the search can meet, and is close where the two sides balance.
    #[test]
    fn a_product_cover_never_reads_below_the_product() {
        let d = bilinear_settings().damage.unwrap();
        let x = d.cross.unwrap();
        let (mut start, mut top) = ([0.0; STATS], [0.0; STATS]);
        (start[ATK], start[SPD], top[ATK], top[SPD]) = (1500.0, 100.0, 9000.0, 400.0);
        let covers = d.product_covers(x, &start, |s| top[s]);
        assert_eq!(covers.len(), PRODUCT_COVERS);
        for (m0, coeff, c) in covers {
            let mut closest = f64::INFINITY;
            for a in 0..=50 {
                for b in 0..=50 {
                    let mut t = start;
                    t[ATK] += (top[ATK] - start[ATK]) * f64::from(a) / 50.0;
                    t[SPD] += (top[SPD] - start[SPD]) * f64::from(b) / 50.0;
                    let l = d.c0
                        + (0..STATS).map(|s| d.coeff[s] * t[s]).sum::<f64>()
                        + x.q * t[x.a] * t[x.b];
                    let m = m0 + (0..STATS).map(|s| coeff[s] * t[s]).sum::<f64>();
                    let cover = m * m + c.unwrap();
                    assert!(cover >= l * (1.0 - 1e-12), "{cover} below {l} at {t:?}");
                    closest = closest.min(cover / l);
                }
            }
            assert!(closest < 1.01, "the cover is {closest}x at its best");
        }
        // A third stat in the formula has no cover.
        let mut third = d.clone();
        third.coeff[DEF] = 1.0;
        assert!(third.product_covers(x, &start, |s| top[s]).is_empty());
    }

    /// Flat rider damage that scales with her stats (`3.5×ATK`): added to
    /// the finished hit outside crit, mitigation and amps. Exact alone, under
    /// floors, beside a cross term and beside eHP.
    #[test]
    fn a_rider_that_scales_with_her_stats_stays_exact() {
        let mut coeff = [0.0; STATS];
        coeff[ATK] = 3.5;
        coeff[HP] = 0.05;
        let rider = Some(RiderForm { c0: 200.0, coeff });
        let mut st = damage_settings();
        st.damage.as_mut().unwrap().rider = rider;
        assert_exact(&pool(11, 3, 6), &sets(), &st);
        let mut floors = st.clone();
        floors.rules[SPD].min = Some(130.0);
        floors.rules[CR].min = Some(0.3);
        assert_exact(&pool(63, 3, 6), &sets(), &floors);
        let mut cross = bilinear_settings();
        cross.damage.as_mut().unwrap().rider = rider;
        assert_exact(&pool(5, 3, 6), &sets(), &cross);
        let pool = pool(47, 3, 5);
        let mut mix = st.clone();
        mix.damage.as_mut().unwrap().weight = 0.5;
        mix.ehp_weight = 0.5;
        stat_potentials(&pool, &[], &sets(), &ctx(), &mix, 1, |_, _| true).apply_to(&mut mix);
        assert_exact(&pool, &sets(), &mix);
        // The rider is in the readout, outside every factor.
        let d = st.damage.as_ref().unwrap();
        let mut t = [0.0; STATS];
        t[ATK] = 1000.0;
        let bare = DamageObjective { rider: None, ..d.clone() };
        let with = d.value(&t, 0.0, 1.0, &st.ehp) - bare.value(&t, 0.0, 1.0, &st.ehp);
        assert!((with - 3700.0).abs() < 1e-9);
    }

    // ----------------------- bilinear (cross-term) damage -----------------------

    /// Rowan's A1 shape `ATK×(1.9+SPD/100)` compiled: linear ATK share plus
    /// the q·ATK·SPD product (crates/combat probe emits exactly this form).
    fn bilinear_damage() -> DamageObjective {
        let mut d = damage_objective();
        d.c0 = 0.0;
        d.coeff = [0.0; STATS];
        d.coeff[ATK] = 1.9;
        d.cross = Some(combat::CrossTerm { a: ATK, b: SPD, q: 0.01 });
        d
    }

    fn bilinear_settings() -> Settings {
        let mut st = balanced_settings();
        for r in st.rules.iter_mut() {
            r.weight = 0.0;
        }
        st.damage = Some(bilinear_damage());
        st
    }

    #[test]
    fn exact_matches_brute_force_bilinear_damage() {
        assert_exact(&pool(13, 3, 6), &sets(), &bilinear_settings());
    }

    /// The layers find the brute-force maximum with nothing found before them:
    /// products, riders, stacking and tiered sets, ignore-DEF and amp ladders
    /// (one that falls with more pieces), a required set, kept pieces, on one
    /// worker and on several.
    #[test]
    fn layers_match_brute_force() {
        let mut walked = 0;
        for seed in 0..24u64 {
            for defs in [sets(), sets_with_tiers()] {
                let mut st = bilinear_settings();
                st.top_n = 1;
                let d = st.damage.as_mut().unwrap();
                if seed % 2 == 0 {
                    d.set_grants.push(pool::SetDamageGrant {
                        set: 1,
                        ig: [0.0, 0.0, 0.2, 0.2, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1],
                        dmg_mul: [0.0, 0.0, 0.08, 0.08, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3],
                    });
                }
                if seed % 3 == 0 {
                    let mut coeff = [0.0; STATS];
                    coeff[ATK] = 3.5;
                    d.rider = Some(RiderForm { c0: 200.0, coeff });
                }
                if seed % 4 == 0 {
                    st.required_sets = vec![(2, 2)];
                }
                // The other goals of a run: one stat, and eHP.
                if seed % 6 == 1 {
                    st = balanced_settings();
                    st.top_n = 1;
                    for (s, r) in st.rules.iter_mut().enumerate() {
                        r.weight = if s == HP { 1.0 } else { 0.0 };
                    }
                } else if seed % 6 == 2 {
                    st = survival_settings();
                    st.top_n = 1;
                }
                let pool = pool(100 + seed, 5, 5);
                let want = brute_force(&pool, &defs, &ctx(), &st);
                for threads in [1, 3] {
                    let out = optimize_impl(
                        &pool,
                        &[],
                        &defs,
                        &ctx(),
                        &st,
                        Purpose::Maximum,
                        threads,
                        &Incumbent::for_run(&st),
                        &mut |_| true,
                    );
                    assert!(out.complete);
                    walked += usize::from(out.stats.layers > 0);
                    match (want.first(), out.builds.first()) {
                        (Some(w), Some(b)) => {
                            assert!(
                                (b.score - w).abs() < 1e-6 * w,
                                "seed {seed}: {} vs {w}",
                                b.score
                            )
                        }
                        (w, b) => assert!(w.is_none() && b.is_none(), "seed {seed}"),
                    }
                }
            }
        }
        assert_eq!(walked, 96, "every run goes by layers");
    }

    /// Every kind of score the rounds must rank: floors, required sets, set
    /// ladders, ceilings, eHP, mixes, products, riders, live gates on either
    /// side and on both shares, a shield worth less with more HP, tie breakers.
    fn round_cases() -> Vec<(&'static str, Settings)> {
        let gate = |axis: usize, threshold: f64, above: bool, dmul: f64, taken: f64| GearGate {
            axis,
            threshold,
            above,
            strict: true,
            ig: 0.0,
            dmul,
            taken,
        };
        let mut floors = damage_settings();
        floors.rules[SPD].min = Some(125.0);
        floors.required_sets = vec![(2, 2)];
        let mut two_floors = damage_settings();
        two_floors.rules[SPD].min = Some(120.0);
        two_floors.rules[ACC].min = Some(40.0);
        two_floors.damage.as_mut().unwrap().set_grants.push(pool::SetDamageGrant {
            set: 1,
            ig: [0.0, 0.0, 0.2, 0.2, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1],
            dmg_mul: [0.0, 0.0, 0.08, 0.08, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3],
        });
        let mut ceiling = balanced_settings();
        ceiling.rules[HP].max = Some(17_000.0);
        ceiling.rules[SPD].cap = Some(130.0);
        let mut mix = damage_settings();
        mix.damage.as_mut().unwrap().weight = 0.5;
        mix.damage.as_mut().unwrap().potential = 5_000.0;
        mix.ehp_weight = 0.3;
        mix.ehp_potential = 40_000.0;
        mix.rules[SPD].weight = 0.2;
        mix.potentials[SPD] = 150.0;
        let mut gated = floors.clone();
        gated.damage.as_mut().unwrap().gates =
            vec![gate(HP, 16_500.0, false, 0.2, 0.0), gate(ATK, 1_700.0, true, 0.1, 0.0)];
        let mut taken = survival_settings();
        taken.taken_gates =
            vec![gate(HP, 16_500.0, false, 0.0, 0.3), gate(SPD, 125.0, true, 0.0, 0.1)];
        let shield = dilution_settings();
        let mut ties = balanced_settings();
        for r in ties.rules.iter_mut() {
            r.weight = 0.0;
        }
        ties.rules[SPD].weight = 1.0;
        ties.rules[SPD].cap = Some(125.0);
        ties.tie_breakers = vec![TieBreak::Stat(HP), TieBreak::Stat(ACC)];
        let mut rider = bilinear_settings();
        let mut coeff = [0.0; STATS];
        coeff[ATK] = 3.5;
        rider.damage.as_mut().unwrap().rider = Some(RiderForm { c0: 200.0, coeff });
        rider.rules[SPD].min = Some(120.0);
        vec![
            ("balanced", balanced_settings()),
            ("floors", floors),
            ("two floors", two_floors),
            ("ceiling", ceiling),
            ("eHP", survival_settings()),
            ("mix", mix),
            ("gates", gated),
            ("taken gates", taken),
            ("shield", shield),
            ("ties", ties),
            ("product", bilinear_settings()),
            ("rider", rider),
        ]
    }

    /// The rounds find the brute-force list, every place of it, with nothing
    /// found ahead of them: for every kind of score, on one worker and several.
    #[test]
    fn rounds_match_brute_force() {
        for (name, mut st) in round_cases() {
            st.top_n = 5;
            for seed in 0..6u64 {
                let pool = pool(300 + seed, 5, 5);
                for defs in [sets(), sets_with_tiers()] {
                    // The run searches the pool without the pieces another one
                    // replaces, so its lower places are this pool's.
                    let kept = reduced_pool(&pool, &[], &defs, &ctx(), &st);
                    let want = brute_force(&kept, &defs, &ctx(), &st);
                    for threads in [1, 3] {
                        let out = optimize_impl(
                            &pool,
                            &[],
                            &defs,
                            &ctx(),
                            &st,
                            Purpose::Rounds,
                            threads,
                            &Incumbent::for_run(&st),
                            &mut |_| true,
                        );
                        assert!(out.complete && out.covered == 1.0, "{name} {seed}");
                        assert!(out.stats.rounds > 0, "{name}: swept by rounds");
                        let got: Vec<f64> = out.builds.iter().map(|b| b.score).collect();
                        assert_eq!(got.len(), want.len().min(5), "{name} {seed}");
                        for (g, w) in got.iter().zip(&want) {
                            let near = (g - w).abs() < 1e-9 * w.abs().max(1.0);
                            assert!(near, "{name} {seed}: {got:?} vs {:?}", &want[..got.len()]);
                        }
                    }
                }
            }
        }
    }

    /// The plain walk still answers the same on several workers: it takes over
    /// where the rounds cannot run or cannot prove.
    #[test]
    fn the_plain_walk_matches_the_rounds() {
        for (name, mut st) in round_cases() {
            st.top_n = 3;
            let pool = pool(77, 6, 5);
            let run = |purpose: Purpose| {
                optimize_impl(
                    &pool,
                    &[],
                    &sets(),
                    &ctx(),
                    &st,
                    purpose,
                    3,
                    &Incumbent::for_run(&st),
                    &mut |_| true,
                )
            };
            let (rounds, plain) = (run(Purpose::Rounds), run(Purpose::Ghost));
            assert!(rounds.stats.rounds > 0 && plain.stats.rounds == 0, "{name}");
            assert_eq!(rounds.builds.len(), plain.builds.len(), "{name}");
            for (a, b) in rounds.builds.iter().zip(&plain.builds) {
                assert!(
                    (a.score - b.score).abs() < 1e-9 * b.score.abs().max(1.0),
                    "{name}: {} vs {} plain",
                    a.score,
                    b.score
                );
            }
        }
    }

    /// The sweep's bar only moves forwards, and a cancel at any moment of it
    /// ends the run.
    #[test]
    fn rounds_report_forwards_and_stop() {
        let (_, st) = round_cases().swap_remove(1);
        let pool = pool(92, 9, 7);
        let run = |stop_after: usize| {
            let mut seen: Vec<f64> = Vec::new();
            let out = optimize_impl(
                &pool,
                &[],
                &sets(),
                &ctx(),
                &st,
                Purpose::Rounds,
                2,
                &Incumbent::for_run(&st),
                &mut |p| {
                    if p.phase == SearchPhase::Exhaustive {
                        seen.push(p.covered);
                    }
                    seen.len() < stop_after
                },
            );
            (out, seen)
        };
        let (out, seen) = run(usize::MAX);
        assert!(out.complete);
        assert!(seen.windows(2).all(|w| w[0] <= w[1]), "the bar went back: {seen:?}");
        assert!(seen.iter().all(|c| (0.0..=1.0).contains(c)));
        for after in 1..60 {
            let (out, seen) = run(after);
            assert!(!out.complete || seen.len() < after, "cancelled at report {after}");
        }
    }

    /// A run stopped at any moment keeps what it has shown, on one core and with
    /// both walks.
    #[test]
    fn a_stopped_run_keeps_its_best_build() {
        let (_, st) = round_cases().swap_remove(1);
        let pool = pool(92, 9, 7);
        for threads in [1, 2, 4] {
            for after in 1..60 {
                let (mut polls, mut shown) = (0, 0.0f64);
                let out = optimize_with(&pool, &[], &sets(), &ctx(), &st, threads, |p| {
                    polls += 1;
                    shown = shown.max(p.best);
                    polls < after
                });
                let best = out.builds.first().map_or(0.0, |b| b.score);
                assert!(best >= shown * (1.0 - 1e-9), "stopped at {after}: {best} after {shown}");
            }
        }
    }

    /// The two walks of a run share one list and prove it together: every kind
    /// of score, every place, no build twice, whichever is through first.
    #[test]
    fn both_walks_agree_with_brute_force() {
        for (name, mut st) in round_cases() {
            st.top_n = 5;
            for seed in 0..4u64 {
                let pool = pool(500 + seed, 6, 5);
                let kept = reduced_pool(&pool, &[], &sets(), &ctx(), &st);
                let want = brute_force(&kept, &sets(), &ctx(), &st);
                for threads in [2, 5] {
                    let out = optimize_with(&pool, &[], &sets(), &ctx(), &st, threads, |_| true);
                    assert!(out.complete && out.covered == 1.0, "{name} {seed}");
                    assert_eq!(out.builds.len(), want.len().min(5), "{name} {seed}");
                    for (b, w) in out.builds.iter().zip(&want) {
                        let near = (b.score - w).abs() < 1e-9 * w.abs().max(1.0);
                        assert!(near, "{name} {seed}: {} vs {w}", b.score);
                    }
                    for (n, b) in out.builds.iter().enumerate() {
                        let twice = out.builds[..n].iter().any(|a| same_pieces(a, b));
                        assert!(!twice, "{name} {seed}: a build is listed twice");
                    }
                }
            }
        }
    }

    /// A cancel reaches the layers, and what they cannot answer goes to the
    /// plain walk.
    #[test]
    fn layers_stop_and_step_aside() {
        let pool = pool(7, 6, 6);
        let mut st = bilinear_settings();
        st.top_n = 1;
        let run = |st: &Settings, go: bool| {
            let mut polls = 0;
            optimize_impl(
                &pool,
                &[],
                &sets(),
                &ctx(),
                st,
                Purpose::Maximum,
                2,
                &Incumbent::for_run(st),
                &mut |p| {
                    polls += usize::from(p.phase == SearchPhase::Seed);
                    go || polls < 12
                },
            )
        };
        assert!(!run(&st, false).complete);
        st.rules[SPD].min = Some(120.0);
        let out = run(&st, true);
        assert!(out.complete && out.stats.layers == 0);
        let want = brute_force(&pool, &sets(), &ctx(), &st);
        assert!((out.builds[0].score - want[0]).abs() < 1e-6 * want[0]);
    }

    /// The PURE product (Razelvarg's `3×ATK×(0.45·SPD/100)`: no linear part
    /// at all) — the axis masks must still see ATK and SPD, or the prefilter
    /// would drop every speed piece from the pool.
    #[test]
    fn exact_matches_brute_force_pure_product_damage() {
        let mut st = bilinear_settings();
        if let Some(d) = st.damage.as_mut() {
            d.coeff = [0.0; STATS];
            d.cross = Some(combat::CrossTerm { a: ATK, b: SPD, q: 3.0 * 0.0045 });
        }
        assert_exact(&pool(19, 3, 6), &sets(), &st);
    }

    /// Cross-term damage under binding floors (the damage-hard shape): the
    /// damage PROFILES stand down, the McCormick direction planes and the
    /// score bound carry the cuts — everything stays exact.
    #[test]
    fn exact_matches_brute_force_bilinear_with_floors() {
        let mut st = bilinear_settings();
        st.rules[SPD].min = Some(160.0);
        st.rules[CR].min = Some(0.3);
        assert_exact(&pool(29, 3, 6), &sets(), &st);
    }

    /// Bilinear damage sharing the pool with a weighted stat (arms the
    /// with_score directions over the envelope plane) and the ghosts.
    #[test]
    fn exact_matches_brute_force_bilinear_weighted() {
        let pool = pool(37, 3, 6);
        let mut st = bilinear_settings();
        if let Some(d) = st.damage.as_mut() {
            d.weight = 2.0 / 3.0;
        }
        st.rules[ACC].weight = 1.0 / 3.0;
        stat_potentials(&pool, &[], &sets(), &ctx(), &st, 1, |_, _| true).apply_to(&mut st);
        assert!(st.damage.as_ref().unwrap().potential > 1.0, "damage ghost must have run");
        assert_exact(&pool, &sets(), &st);
    }

    /// Bilinear damage + eHP sharing one pool: the eHP profiles stay armed
    /// and their damage COVER must fill the cross axes, or the corner value
    /// undercounts and cuts the true optimum.
    #[test]
    fn exact_matches_brute_force_bilinear_plus_ehp() {
        let pool = pool(53, 3, 5);
        let mut st = bilinear_settings();
        if let Some(d) = st.damage.as_mut() {
            d.weight = 0.5;
        }
        st.ehp_weight = 0.5;
        stat_potentials(&pool, &[], &sets(), &ctx(), &st, 1, |_, _| true).apply_to(&mut st);
        assert_exact(&pool, &sets(), &st);
    }

    // ------------------------- flat-shield dilution -------------------------

    /// Titus A2 under a FLAT shield: `5.5·DEF × (1 + S/HP)` — HP actively
    /// hurts. Exactness rests on the running-HP factor bound, the HP harm
    /// mask and the direction-plane ceiling; brute force is the judge.
    fn dilution_damage() -> DamageObjective {
        let mut d = damage_objective();
        d.c0 = 0.0;
        d.coeff = [0.0; STATS];
        d.coeff[DEF] = 5.5;
        d.dilution = Some(20_000.0);
        d
    }

    fn dilution_settings() -> Settings {
        let mut st = balanced_settings();
        for r in st.rules.iter_mut() {
            r.weight = 0.0;
        }
        st.damage = Some(dilution_damage());
        st
    }

    #[test]
    fn exact_matches_brute_force_dilution_damage() {
        assert_exact(&pool(59, 3, 6), &sets(), &dilution_settings());
    }

    /// The user's Titus setup shape: pure damage, SPD floor,
    /// C.RATE floor+cap — with the dilution active.
    #[test]
    fn exact_matches_brute_force_dilution_with_floors() {
        let mut st = dilution_settings();
        st.rules[SPD].min = Some(160.0);
        st.rules[CR].min = Some(0.3);
        st.rules[CR].cap = Some(1.0);
        assert_exact(&pool(67, 3, 6), &sets(), &st);
    }

    #[test]
    fn exact_dilution_seed_sweep() {
        for seed in [5, 23, 39, 51, 73] {
            let mut st = dilution_settings();
            if let Some(d) = st.damage.as_mut() {
                d.enemy_def = 4600.0;
            }
            st.rules[SPD].min = Some(125.0);
            assert_exact(&pool(seed, 4, 5), &sets(), &st);
        }
    }

    /// The user's rule: the FILTER must not ignore negative
    /// effects. Under dilution a higher-HP piece may never absorb a
    /// lower-HP twin — the low-HP variant IS the better damage piece.
    #[test]
    fn dilution_filter_keeps_low_hp_variants() {
        let piece = |id: i64, def: f64, hp: f64| Piece {
            id,
            slot: 1,
            set: 0,
            lines: vec![
                StatLine { stat: DEF, flat: true, value: def },
                StatLine { stat: HP, flat: true, value: hp },
            ],
            ascend_variant: None,
            shape: None,
        };
        let st = dilution_settings();
        // Equal DEF, different HP: without the harm mask the high-HP piece
        // absorbs the low-HP one (more of a "helping" stat) — WRONG here.
        let pool = vec![piece(1, 100.0, 500.0), piece(2, 100.0, 0.0)];
        let kept = reduced_pool(&pool, &[], &sets(), &ctx(), &st);
        assert!(kept.iter().any(|p| p.id == 2), "the low-HP variant must survive the filter");
        // And the search must actually PICK it.
        let out = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
        assert_eq!(out.builds[0].piece_ids, vec![2]);

        // Sanity inverse: with the %-of-HP model (no dilution) HP is inert
        // for this formula and either variant may absorb the other.
        let mut pct = dilution_settings();
        if let Some(d) = pct.damage.as_mut() {
            d.dilution = None;
        }
        let out = optimize(&pool, &[], &sets(), &ctx(), &pct, |_| true);
        assert!(
            (out.builds[0].score - {
                let d = pct.damage.as_ref().unwrap();
                let mut t = ctx().base;
                for (s, v) in t.iter_mut().enumerate() {
                    *v += ctx().other[s];
                }
                t[DEF] += 100.0;
                d.value(&t, d.ignore_def_own, 1.0, &pct.ehp)
            })
            .abs()
                < 1e-6
        );
    }

    /// The reported per-build damage equals the objective evaluated on the
    /// build's own sheet and completed sets — including set ignore-DEF.
    #[test]
    fn build_damage_readout_is_exact() {
        let st = damage_settings();
        let pool = pool(11, 3, 6);
        let out = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
        let d = st.damage.as_ref().unwrap();
        for b in &out.builds {
            let worn = worn_of(&pool, b);
            let (ig, amp) = d.mods_at(&worn, &b.totals);
            let want = d.value(&b.totals, ig, amp, &st.ehp);
            assert!((b.damage.unwrap() - want).abs() < 1e-6);
            // Pure damage run: the score IS the raw expected damage.
            assert!((b.damage.unwrap() - b.score).abs() < 1e-6);
        }
    }

    /// A damage tie breaker ranks equal-score builds by expected damage, and
    /// keeps the damage-relevant sets/axes alive through dominance.
    #[test]
    fn damage_tie_breaker_ranks_equal_scores() {
        // Two same-set pieces with EQUAL SPD, different ATK; score = SPD.
        let p = |id, slot, atk, spd| Piece {
            id,
            slot,
            set: 1,
            lines: vec![
                StatLine { stat: SPD, flat: true, value: spd },
                StatLine { stat: ATK, flat: true, value: atk },
            ],
            ascend_variant: None,
            shape: None,
        };
        let pool = vec![p(1, 1, 50.0, 40.0), p(2, 1, 400.0, 40.0), p(3, 2, 0.0, 0.0)];
        let mut st = balanced_settings();
        for s in 0..STATS {
            st.rules[s].weight = 0.0;
        }
        st.rules[SPD].weight = 1.0;
        st.top_n = 1;
        st.damage = Some(DamageObjective { weight: 0.0, ..damage_objective() });
        st.tie_breakers = vec![TieBreak::Damage];
        let out = optimize(&pool, &[], &sets(), &ctx(), &st, |_| true);
        assert!(out.complete);
        assert!(
            out.builds[0].piece_ids.contains(&2),
            "damage tie breaker lost: {:?}",
            out.builds[0].piece_ids
        );
    }

    /// The boss max-HP cap clamps the FINISHED hit and, once it binds, more
    /// gear buys nothing — the whole point of modelling it. Uncapped, the
    /// same sheet keeps scaling. `min` with a constant stays monotone
    /// non-decreasing, so the search's admissibility is untouched.
    ///
    /// The cap binds the FORMULA value, not the finished hit (measured live;
    /// docs/reference/data/max-hp-damage-caps.md), so what
    /// flattens is the formula axes alone — crit, mitigation and amp axes keep
    /// their full value and the score exceeds the bare cap.
    #[test]
    fn the_max_hp_cap_flattens_the_formula_axes_only() {
        let curve = EhpCurve { max_mitigation: 0.85, def_exp_factor: 2.0, def_exp_divisor: 3000.0 };
        let uncapped = damage_objective();
        // A cap well under what either sheet deals after mitigation, so it
        // binds for both and the flattening is unambiguous.
        const CAP: f64 = 1_000.0;
        let capped = DamageObjective { max_hp_hit_cap: Some(CAP), ..damage_objective() };
        let sheet = |atk: f64| {
            let mut t = [0.0; STATS];
            t[ATK] = atk;
            t
        };
        let lo = sheet(2_000.0);
        let hi = sheet(6_000.0);
        // Uncapped, tripling ATK genuinely raises damage.
        let (u_lo, u_hi) =
            (uncapped.value(&lo, 0.0, 1.0, &curve), uncapped.value(&hi, 0.0, 1.0, &curve));
        assert!(u_hi > u_lo * 2.0, "uncapped damage should scale with ATK");
        // Capped, both sheets are already past the cap IN FORMULA SPACE, so
        // the FORMULA axis (ATK) stops buying damage — the two sheets score
        // the same despite 3x the ATK.
        let (c_lo, c_hi) =
            (capped.value(&lo, 0.0, 1.0, &curve), capped.value(&hi, 0.0, 1.0, &curve));
        assert!((c_hi - c_lo).abs() < 1e-6, "formula axis must flatten: {c_lo} vs {c_hi}");
        // The cap binds the BASE, not the finished hit: the score is the cap
        // TIMES the chain, so it is NOT pegged at CAP. Here the chain happens
        // to be < 1 (mitigation dominates this fixture), which is exactly why
        // "score == CAP" was the wrong assertion — clamping the finished hit
        // would peg it at CAP whatever the chain did. That was the
        // earlier bug.
        let chain = c_lo / CAP;
        assert!(
            (chain - 1.0).abs() > 1e-6,
            "score must be cap x chain, not the bare cap; got factor {chain}"
        );
        // Doubling the AMP axis still pays in full — it is downstream.
        let amped = capped.value(&lo, 0.0, 2.0, &curve);
        assert!(
            (amped - c_lo * 2.0).abs() < 1e-6,
            "amp is downstream of the cap and must pay in full: {amped} vs {}",
            c_lo * 2.0
        );
        // Never above the uncapped reading, and still monotone.
        assert!(c_hi <= u_hi + 1e-9 && c_hi >= c_lo - 1e-9);
    }

    /// The fractional family's cap binds the FINISHED hit
    /// (a 5% Proving Grounds boss holds Marius' A2 at 250k a hit
    /// where the solver read ~2M): the score pegs at the cap once it binds,
    /// and nothing downstream — not the amp — lifts it past.
    #[test]
    fn the_final_cap_pegs_the_finished_hit() {
        let curve = EhpCurve { max_mitigation: 0.85, def_exp_factor: 2.0, def_exp_divisor: 3000.0 };
        const CAP: f64 = 1_000.0;
        let capped = DamageObjective { max_hp_final_cap: Some(CAP), ..damage_objective() };
        let uncapped = damage_objective();
        let mut t = [0.0; STATS];
        t[ATK] = 6_000.0;
        assert!(uncapped.value(&t, 0.0, 1.0, &curve) > CAP, "fixture must exceed the cap");
        assert!((capped.value(&t, 0.0, 1.0, &curve) - CAP).abs() < 1e-9);
        assert!((capped.value(&t, 0.0, 2.0, &curve) - CAP).abs() < 1e-9, "amp is upstream: pegged");
        // Under the cap the reading is untouched.
        t[ATK] = 100.0;
        assert!(
            (capped.value(&t, 0.0, 1.0, &curve) - uncapped.value(&t, 0.0, 1.0, &curve)).abs()
                < 1e-9
        );
    }

    /// The canonical damage-dealer shape: damage
    /// objective + min floors on axes the score never touches (SPD, C.RATE
    /// at the cap, ACC, RES). The folded-floor profiles, floor-aware dives
    /// and envelope planes must never cut the true floored optimum.
    #[test]
    fn exact_matches_brute_force_damage_with_floors() {
        let pool = pool(63, 3, 6);
        let mut st = damage_settings();
        st.rules[SPD].min = Some(130.0);
        st.rules[CR].min = Some(0.3);
        assert_exact(&pool, &sets(), &st);
        // All four canonical floors at once.
        let mut st4 = damage_settings();
        st4.rules[SPD].min = Some(120.0);
        st4.rules[CR].min = Some(0.25);
        st4.rules[ACC].min = Some(100.0);
        st4.rules[RES].min = Some(80.0);
        assert_exact(&pool, &sets(), &st4);
        let out = optimize(&pool, &[], &sets(), &ctx(), &st4, |_| true);
        for b in &out.builds {
            assert!(b.totals[SPD] >= 120.0 && b.totals[CR] >= 0.25);
            assert!(b.totals[ACC] >= 100.0 && b.totals[RES] >= 80.0);
        }
    }

    /// The inspector's per-piece verdicts: kept pieces read worth-searching,
    /// beaten pieces name a SURVIVING dominator (absorption chains resolve —
    /// pointing at a piece that itself fell would send the user hunting a
    /// ghost).
    #[test]
    fn dominance_verdicts_name_survivors() {
        let p = |id: i64, atk: f64| Piece {
            id,
            slot: 1,
            set: 0,
            lines: vec![StatLine { stat: ATK, flat: true, value: atk }],
            ascend_variant: None,
            shape: None,
        };
        // Insertion order builds the chain: 75 absorbs 50, then 100 absorbs 75.
        let pool = vec![p(1, 50.0), p(2, 75.0), p(3, 100.0)];
        let st = balanced_settings();
        let v = dominance_verdicts(&pool, &[], &sets(), &ctx(), &st);
        let of = |id: i64| v.iter().find(|x| x.id == id).expect("verdict");
        assert_eq!(of(3).beaten_by, None);
        assert_eq!(of(2).beaten_by, Some(3));
        assert_eq!(of(1).beaten_by, Some(3), "chain must resolve to the survivor");
        assert_eq!(v.len(), pool.len());
    }

    /// Seed sweep of the canonical damage shape (floors + ignore-DEF/amp
    /// grants, high enemy DEF) — the config every in-loop joint break and
    /// ceiling refinement targets. Broader than the single-seed tests: a
    /// bound that only leaks on rare pool geometry still gets caught.
    #[test]
    fn exact_damage_with_floors_seed_sweep() {
        for seed in [3, 9, 17, 29, 55] {
            let pool = pool(seed, 4, 5);
            let mut st = damage_settings();
            if let Some(d) = st.damage.as_mut() {
                d.enemy_def = 4600.0;
                d.set_grants.push(pool::SetDamageGrant {
                    set: 3,
                    ig: [0.0; 10],
                    dmg_mul: [0.0, 0.0, 0.0, 0.0, 0.12, 0.12, 0.12, 0.12, 0.24, 0.24],
                });
            }
            st.rules[SPD].min = Some(125.0);
            st.rules[CR].min = Some(0.3);
            st.rules[CR].cap = Some(1.0);
            assert_exact(&pool, &sets(), &st);
        }
    }

    /// The same canonical damage shape with a REQUIRED set — the count the
    /// damage profiles fold as a floor coordinate (`floor_pot`). Set 1 is
    /// the HP set the objective barely scores (the Stone Skin shape) and set
    /// 3 carries the damage grant, so the requirement fights the grant for
    /// slots; a count that over-cut would lose the true optimum here.
    #[test]
    fn exact_damage_with_required_set_seed_sweep() {
        for seed in 1..20u64 {
            let need = 2 + (seed % 3) as u32;
            let pool = pool(seed, 7, 6);
            let mut st = damage_settings();
            if let Some(d) = st.damage.as_mut() {
                d.enemy_def = 4600.0;
                d.set_grants.push(pool::SetDamageGrant {
                    set: 3,
                    ig: [0.0, 0.0, 0.1, 0.1, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25],
                    dmg_mul: [0.0; 10],
                });
            }
            st.rules[SPD].min = Some(125.0);
            st.rules[CR].min = Some(0.3);
            st.rules[CR].cap = Some(1.0);
            st.required_sets = vec![(1, need)];
            assert_exact(&pool, &sets(), &st);
        }
    }

    /// Seed sweep of the BILINEAR shape under the same canonical hard config
    /// (floors + ignore-DEF/amp grants, high enemy DEF) — the damage
    /// profiles stand down here, so this exercises the fallback bounds
    /// across pool geometries.
    #[test]
    fn exact_bilinear_with_floors_seed_sweep() {
        for seed in [7, 21, 33, 41, 61] {
            let pool = pool(seed, 4, 5);
            let mut st = bilinear_settings();
            if let Some(d) = st.damage.as_mut() {
                d.enemy_def = 4600.0;
                d.set_grants.push(pool::SetDamageGrant {
                    set: 3,
                    ig: [0.0; 10],
                    dmg_mul: [0.0, 0.0, 0.0, 0.0, 0.12, 0.12, 0.12, 0.12, 0.24, 0.24],
                });
            }
            st.rules[SPD].min = Some(125.0);
            st.rules[CR].min = Some(0.3);
            st.rules[CR].cap = Some(1.0);
            assert_exact(&pool, &sets(), &st);
        }
    }

    /// Ignore-DEF sets matter to a damage run even without stat bonuses on
    /// scored axes: vs a high-DEF enemy, completing the ignore-DEF pair must
    /// beat a slightly larger raw-ATK piece (mitigation is nonlinear).
    #[test]
    fn ignore_def_set_wins_where_it_should() {
        let ig_a = Piece {
            id: 1,
            slot: 1,
            set: 9, // pure effect set — no stat bonus at all
            lines: vec![StatLine { stat: ATK, flat: true, value: 100.0 }],
            ascend_variant: None,
            shape: None,
        };
        let ig_b = Piece {
            id: 2,
            slot: 2,
            set: 9,
            lines: vec![StatLine { stat: ATK, flat: true, value: 100.0 }],
            ascend_variant: None,
            shape: None,
        };
        let plain_b = Piece {
            id: 3,
            slot: 2,
            set: 0,
            lines: vec![StatLine { stat: ATK, flat: true, value: 130.0 }],
            ascend_variant: None,
            shape: None,
        };
        let defs = vec![SetDef { set: 9, pieces: 2, bonuses: vec![], tiers: vec![] }];
        let mut st = damage_settings();
        if let Some(d) = st.damage.as_mut() {
            // 2pc effect set: 25% ignore-DEF once completed.
            d.set_grants = vec![pool::SetDamageGrant {
                set: 9,
                ig: [0.0, 0.0, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25, 0.25],
                dmg_mul: [0.0; 10],
            }];
            d.ignore_def_own = 0.0;
        }
        let out = optimize(&[ig_a, ig_b, plain_b], &[], &defs, &ctx(), &st, |_| true);
        assert!(out.complete);
        // Brute the two candidate builds through the public scorer:
        let d = st.damage.as_ref().unwrap();
        let c = ctx();
        let sheet = |atk_total: f64| {
            let mut t = [0.0; STATS];
            for s in 0..STATS {
                t[s] = c.base[s] + c.other[s];
            }
            t[ATK] += atk_total;
            t
        };
        let with_set = d.value(&sheet(200.0), 0.25, 1.0, &st.ehp);
        let plain = d.value(&sheet(230.0), 0.0, 1.0, &st.ehp);
        assert!(with_set > plain, "test premise: the ignore-DEF pair must be worth more");
        assert!(
            out.builds[0].piece_ids == vec![1, 2],
            "search missed the ignore-DEF completion: {:?}",
            out.builds[0].piece_ids
        );
        assert!((out.builds[0].score - with_set).abs() < 1e-6);
    }

    /// CANCEL STOPS THE RUN ("the cancel button seems
    /// to not cancel on stage 4/4"). The app's Cancel sets a flag its
    /// `on_progress` reports by returning false; the only thing that carries
    /// that answer into the walk is `dfs`, which cancels the SHARED flag and
    /// unwinds. Pinned on the split pass too — there the reporting thread is
    /// the only worker holding the callback, and the rest must stop on that
    /// shared flag alone or keep walking after the user has left.
    ///
    /// A refusal on the FIRST callback, whichever stage owns it: the contract
    /// is "the next progress poll ends the run", not "the run ends once it
    /// reaches a particular phase" — and a pool that prunes to nothing in
    /// milliseconds must honour it exactly like one that would walk for
    /// minutes.
    #[test]
    fn a_cancel_ends_the_run() {
        let pool = pool(7, 40, 9);
        let mut st = balanced_settings();
        st.top_n = 5;
        for threads in [1usize, 4] {
            let calls = std::sync::atomic::AtomicUsize::new(0);
            let out = optimize_with(&pool, &[], &sets(), &ctx(), &st, threads, |_| {
                calls.fetch_add(1, AtomicOrdering::Relaxed) < 1
            });
            assert!(
                calls.load(AtomicOrdering::Relaxed) > 0,
                "{threads} thread(s): the run never polled progress, so this proves nothing",
            );
            assert!(
                !out.complete,
                "{threads} thread(s): a cancelled run must report itself incomplete",
            );
        }
    }
}
