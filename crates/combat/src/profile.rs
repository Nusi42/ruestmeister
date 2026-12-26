//! Damage profile of a skill for the gear optimizer: which GEAR STAT AXES its
//! damage actually depends on, and — when the dependence is exactly linear —
//! the coefficients the solver can score with.
//!
//! The solver needs `L(stats) = Σ resolved damage effects` as a closed form
//! it can evaluate millions of times and bound admissibly. Rather than
//! reimplementing the formula language (the estimate pipeline stays the ONE
//! damage implementation), this module evaluates the same expressions through
//! the same [`Ctx`] resolver at probe points and extracts the linear form by
//! finite differences, then VERIFIES linearity at independent points across
//! the reachable stat box. Anything that fails — a non-linear stat term, a
//! negative coefficient (non-monotone), an unresolvable formula — makes the
//! skill honestly non-scoreable instead of silently mis-ranked.
//!
//! What `L` folds in per damage effect: hit count, the booked damage
//! multiplier, and the effect's proc chance (EXPECTED damage — the optimizer
//! scores the mean, unlike the estimate range which never averages chance).
//! What it deliberately leaves out: mitigation and crit (the solver applies
//! them analytically over its own axes), affinity (custom enemies carry no
//! element → neutral), amplifier grants and the ±variance roll (a symmetric
//! spread's mean is the base).

use crate::damage::{book_multiplier, BattleCtx, Ctx, SkillDef, UnitCtx};
use crate::expr::{Expr, Resolver};
use crate::vocab::{Slot, Vocab};
use serde::Serialize;
use std::collections::BTreeSet;

/// Gear stat axis order — mirrors the SSOT `artifacts.statKinds` ids 1..8
/// (the optimizer crate re-exports these as its own `HP..CD`).
pub const AXES: usize = 8;
pub const HP: usize = 0;
pub const ATK: usize = 1;
pub const DEF: usize = 2;
pub const SPD: usize = 3;
pub const RES: usize = 4;
pub const ACC: usize = 5;
pub const CR: usize = 6;
pub const CD: usize = 7;

/// The axes' short names, in axis order — for dev tools that print a form.
pub const AXIS_LABELS: [&str; AXES] = ["HP", "ATK", "DEF", "SPD", "RES", "ACC", "CR", "CD"];

/// The gear axis one of HER stat slots moves with — exactly the mapping
/// [`at_point`] writes (a pre-buff `B_*` twin counts as its axis) — or None
/// for a slot gear does not set.
pub fn gear_axis(slot: Slot) -> Option<usize> {
    match slot {
        Slot::MaxHp | Slot::BaseMaxHp => Some(HP),
        Slot::Attack | Slot::BaseAttack => Some(ATK),
        Slot::Defence | Slot::BaseDefence => Some(DEF),
        Slot::Speed => Some(SPD),
        Slot::Resistance => Some(RES),
        Slot::Accuracy => Some(ACC),
        _ => None,
    }
}

/// One bilinear cross term `q·t[a]·t[b]` (q > 0, a < b) — the corpus's
/// product family (`ATK×(x+SPD/y)`, `HP×(x+ACC/y)`, `ATK×(x+RES/y)`): damage
/// that multiplies two gear axes. At most ONE such pair per skill; anything
/// wilder fails the probe's verification and stays honestly non-scoreable.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrossTerm {
    pub a: usize,
    pub b: usize,
    pub q: f64,
}

/// The closed form `L(t) = c0 + Σ coeff[s]·t[s] (+ q·t[a]·t[b])` of a skill's
/// summed damage formulas over the gear axes (crit axes always 0 — the
/// formula language has no crit slots; the solver applies crit itself).
/// Monotone non-decreasing: coeff ≥ 0 and any cross term has q > 0.
///
/// With a FLAT shield configured, damage may additionally carry the verified
/// dilution factor `× (1 + S/HP)` (`dilution` = S): the one sanctioned
/// DECREASING dependence — the solver treats HP as a harming axis for it and
/// bounds the factor at running HP (admissible because HP only grows along
/// a search path).
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinearDamage {
    pub c0: f64,
    pub coeff: [f64; AXES],
    /// The single bilinear product term, when the skill has one.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cross: Option<CrossTerm>,
    /// Flat shield S of the verified `L(t)·(1+S/HP)` factorization.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dilution: Option<f64>,
}

/// Why a skill's damage has no closed form the search can rank.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Unscoreable {
    /// No damage effect could be computed (unresolved formula tokens).
    Unresolved,
    /// Damage would SHRINK as a stat grows — non-monotone, unrankable.
    Sinks,
    /// Grows with stats, but fits neither the linear nor the one-product model.
    Nonlinear,
    /// Damage reads as zero against this enemy.
    Zero,
    /// All damage is fixed: no gear moves it and it cannot crit.
    Fixed,
}

/// One skill's damage profile for the optimizer UI and the solver compile.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DamageProfile {
    pub skill_id: i64,
    pub name: Option<String>,
    /// Localized skill description (may be a corpus placeholder — the UI
    /// filters those before showing).
    pub description: Option<String>,
    /// Damage formula display strings (one per damage effect, hit count
    /// prefixed) — the picker's compact summary.
    pub formulas: Vec<String>,
    /// Gear axes the EXPECTED damage depends on: probed formula axes plus
    /// the crit axes (crit applies to every damage formula). Empty when the
    /// skill is not scoreable.
    pub axes: Vec<usize>,
    /// Some damage contribution is missing from `linear` (unresolved formula
    /// tokens, unresolvable condition) — the score is a floor.
    pub partial: bool,
    /// The scoreable closed form; `None` = this skill can't be scored (see
    /// `reason`).
    pub linear: Option<LinearDamage>,
    /// Why `linear` is None. Not serialized: the optimizer turns it into
    /// the marker the UI translates (shared/app-consts.json) — this crate
    /// has neither the markers nor a catalog.
    #[serde(skip)]
    pub reason: Option<Unscoreable>,
    /// Tokens missing from damage FORMULAS at the probe origin — each blocks
    /// its effect's number entirely (drives `partial`/`reason`; the sweep
    /// tool and the picker's "not modeled" detail read these).
    pub unresolved_formula: Vec<String>,
    /// Tokens missing from damage effect CONDITIONS — each leaves its effect
    /// situational (excluded from the score as a floor).
    pub unresolved_condition: Vec<String>,
    /// How many HITS of this skill's summed damage scale on the TARGET'S MAX
    /// HP — the boss cap passives clamp exactly those, per hit
    /// (docs/reference/data/max-hp-damage-caps.md). 0 = the cap cannot bind
    /// and the solver ignores it.
    ///
    /// A count, not a flag, because the clamp is per hit: a 3-hit Gnut A3
    /// may deal 3 × cap, not 1 × cap. It is only meaningful when EVERY
    /// scoring hit is max-HP-scaled (`max_hp_only`) — a mixed skill would
    /// need per-effect forms the linear profile deliberately does not keep.
    #[serde(default)]
    pub max_hp_hits: i64,
    /// Whether ALL of this skill's scoring damage is max-HP-scaled. False
    /// with `max_hp_hits > 0` means the skill MIXES capped and uncapped
    /// effects, and the solver leaves the cap off rather than clamping
    /// damage the boss would have let through (a ceiling, never a phantom
    /// floor).
    #[serde(default)]
    pub max_hp_only: bool,
    /// The skill's own extra crit chance (SSOT `critBonus`; Heartseeker
    /// 0.3) — the smallest any of its damage effects states, so every hit
    /// it scores has at least that much. 0 = none.
    #[serde(default)]
    pub crit_bonus: f64,
}

/// Per-axis probe step, in stat points — large enough that finite differences
/// sit far above FP noise on formula-scale values.
pub(crate) const PROBE_STEP: [f64; AXES] = [4096.0, 1024.0, 1024.0, 128.0, 128.0, 128.0, 0.0, 0.0];
/// Reachable-box far corner offset per axis (generous ceiling on what gear
/// could ever add) — linearity must hold across the WHOLE box, not near x0.
pub(crate) const PROBE_FAR: [f64; AXES] =
    [80000.0, 12000.0, 12000.0, 800.0, 800.0, 800.0, 0.0, 0.0];
/// Relative tolerance of the linearity verification.
const PROBE_TOL: f64 = 1e-6;

/// Whether a probed value sits on the fitted prediction — the ONE tolerance
/// every linearity verification reads.
pub(crate) fn on_line(v: f64, predicted: f64) -> bool {
    (v - predicted).abs() <= PROBE_TOL * v.abs().max(1.0)
}

/// The reachable box's all-axes mid and far corners from `x0` — the two
/// points every linearity verification includes.
pub(crate) fn box_corners(x0: &[f64; AXES]) -> [[f64; AXES]; 2] {
    let (mut mid, mut far) = (*x0, *x0);
    for s in 0..AXES {
        mid[s] += PROBE_FAR[s] * 0.5;
        far[s] += PROBE_FAR[s];
    }
    [mid, far]
}

/// The FLAT-shield dilution fit: with a flat shield S configured, a skill
/// whose damage is exactly `L0(t) × (1 + S/HP)` — L0 linear WITHOUT any
/// intrinsic HP term (the factor must own ALL HP dependence, otherwise
/// increasing and decreasing HP effects would mix and no bound could rank
/// them admissibly) — is scoreable with S as a verified dilution factor.
/// Both readings are verified across the whole box: the shieldless probe
/// must be linear, and the real context must equal L0 × the factor at
/// every verification point.
fn dilution_fit(
    skill: &SkillDef,
    vocab: &Vocab,
    attacker0: &UnitCtx,
    target: &UnitCtx,
    battle: &BattleCtx,
    skill_level: i64,
    x0: &[f64; AXES],
) -> Option<LinearDamage> {
    let s_flat = attacker0.shield_flat.filter(|&s| s > 0.0)?;
    let mut a0 = attacker0.clone();
    a0.shield_flat = Some(0.0);
    // Each reading freezes its gates against its OWN origin context: the
    // shieldless probe and the real one differ in exactly the shield slot a
    // gate may read.
    let fs0 = freeze_skill(skill, vocab, &a0, target, battle, skill_level, x0);
    let eval0 = |x: &[f64; AXES]| eval_l(&fs0, vocab, &a0, target, battle, skill_level, x).0;
    let l0 = eval0(x0)?;
    let mut coeff = [0.0; AXES];
    for s in 0..AXES {
        if PROBE_STEP[s] <= 0.0 {
            continue;
        }
        let mut x = *x0;
        x[s] += PROBE_STEP[s];
        let v = eval0(&x)?;
        let c = (v - l0) / PROBE_STEP[s];
        if c < -1e-9 {
            return None;
        }
        coeff[s] = if c.abs() < 1e-12 { 0.0 } else { c };
    }
    if coeff[HP] != 0.0 {
        return None;
    }
    let c0 = l0 - (0..AXES).map(|s| coeff[s] * x0[s]).sum::<f64>();
    let fs_s = freeze_skill(skill, vocab, attacker0, target, battle, skill_level, x0);
    let eval_s =
        |x: &[f64; AXES]| eval_l(&fs_s, vocab, attacker0, target, battle, skill_level, x).0;
    let predict0 = |x: &[f64; AXES]| c0 + (0..AXES).map(|s| coeff[s] * x[s]).sum::<f64>();
    let mut points: Vec<[f64; AXES]> = Vec::new();
    for s in 0..AXES {
        if PROBE_STEP[s] > 0.0 && (coeff[s] != 0.0 || s == HP) {
            let mut x = *x0;
            x[s] += 2.0 * PROBE_STEP[s];
            points.push(x);
        }
    }
    points.extend(box_corners(x0));
    for x in &points {
        let p0 = predict0(x);
        if !on_line(eval0(x)?, p0) {
            return None;
        }
        if !on_line(eval_s(x)?, p0 * (1.0 + s_flat / x[HP].max(1.0))) {
            return None;
        }
    }
    if c0 <= 0.0 && coeff.iter().all(|&c| c == 0.0) {
        return None;
    }
    Some(LinearDamage { c0, coeff, cross: None, dilution: Some(s_flat) })
}

/// The gear axes a formula token reads — the axes the probe SWEEPS. A gate
/// comparing one of these is what [`freeze_gates`] may freeze; a gate on
/// anything else (the enemy's sheet, the battle board) is already constant
/// across the sweep and needs no help.
fn reads_swept_axis(e: &Expr, vocab: &Vocab) -> bool {
    let mut names = BTreeSet::new();
    e.free_names(&mut names);
    names.iter().any(|n| {
        // Only the ATTACKER's own reads move with the probe: `at_point`
        // rewrites her six point-valued slots (and their B_* twins) and the
        // HP-derived reads, and nothing else. A `TRG_*` read is the
        // configured enemy — a constant.
        matches!(
            vocab.lookup(n),
            Some((slot, false)) if gear_axis(slot).is_some()
                || matches!(slot, Slot::CurHp | Slot::HpPercent | Slot::ShieldsSum)
        )
    })
}

/// Rewrites a damage formula so the STAT-COMPARISON GATES inside it are the
/// constants they are for this champion against this enemy, instead of step
/// functions the linearity probe would trip over.
///
/// The kit pattern this exists for:
/// `((B_ATK<=TRG_B_ATK*0.7)+(B_ATK>TRG_B_ATK*0.35))*B_HP` — Taras A2, "deals
/// double damage to enemies whose ATK is at least this Champion's". The
/// damage SCALES on HP, cleanly linear; the ATK comparison only picks ×1 or
/// ×2. Probing it raw sweeps ATK 12,000 points up, the comparison flips
/// partway, the whole-box verification fails, and a perfectly rankable
/// HP-scaling skill is refused — for one Taras and not another, because a
/// rank or a blessing moved her gearless ATK nearer the flip.
///
/// Freezing is sound because the SEARCH cannot cross the gate in any way
/// that matters. The comparison is decided by the champion's sheet against
/// the configured enemy — the scenario the user set up — and its whole
/// contribution is a bounded multiplicative factor. Two builds ranked under
/// the frozen branch keep their order: a constant cannot reorder them.
///
/// What is deliberately NOT frozen:
/// - a comparison that reads no swept axis — already constant, leave it be;
/// - a comparison that does not RESOLVE here (an unknown token) — it must
///   stay unresolved so the effect reads honestly situational;
/// - anything that is not a comparison or a logical connective. Genuine
///   curvature (`0.001*ATK^2`, a second product pair) is untouched and still
///   fails verification, which is exactly right.
///
/// The frozen reading is the one at the probe ORIGIN — the champion as she
/// is now, gearless. That is the same sheet every other constant in the
/// profile is read at, so the profile stays internally consistent.
fn freeze_gates(e: &Expr, ctx: &Ctx, vocab: &Vocab) -> Expr {
    use crate::expr::BinOp as B;
    let rec = |x: &Expr| Box::new(freeze_gates(x, ctx, vocab));
    match e {
        Expr::Bin(op, a, b) => {
            let is_gate =
                matches!(op, B::Eq | B::Ne | B::Lt | B::Le | B::Gt | B::Ge | B::And | B::Or);
            // A gate that moves with the probe AND resolves right now
            // collapses to the 1.0/0.0 it is worth for this fight.
            if is_gate && reads_swept_axis(e, vocab) {
                let mut un = BTreeSet::new();
                if let Some(v) = e.eval(ctx, &mut un) {
                    if un.is_empty() {
                        return Expr::Num(v);
                    }
                }
            }
            // Otherwise recurse: an outer `&&` may still hide a freezable
            // comparison in one of its arms.
            Expr::Bin(*op, rec(a), rec(b))
        }
        Expr::Neg(x) => Expr::Neg(rec(x)),
        // `!C` over a freezable comparison is itself a gate — freeze through it.
        Expr::Not(x) => Expr::Not(rec(x)),
        Expr::Call(n, args) => {
            Expr::Call(n.clone(), args.iter().map(|a| freeze_gates(a, ctx, vocab)).collect())
        }
        Expr::Num(_) | Expr::Var(_) => e.clone(),
    }
}

/// The probe origin: the unit's six point-valued axes as it carries them
/// (the crit axes stay 0 — no formula reads them).
pub(crate) fn origin(attacker0: &UnitCtx) -> [f64; AXES] {
    let mut x0 = [0.0; AXES];
    x0[HP] = attacker0.max_hp;
    x0[ATK] = attacker0.attack;
    x0[DEF] = attacker0.defence;
    x0[SPD] = attacker0.speed;
    x0[RES] = attacker0.resistance;
    x0[ACC] = attacker0.accuracy;
    x0
}

/// Attacker context at a gear-axis point: the six point-valued axes replace
/// the unit's totals, everything else stays as the no-gear attacker carries
/// it. `cur_hp` keeps the caller's HP-at-cast FRACTION (the Scenario's "HP at
/// cast" knob; 1 = full, which is what a bare sheet carries) rather than
/// snapping back to full — a fraction of `x[HP]` stays LINEAR in gear HP, so
/// CUR_HP-scaled forms and the HP-gated grants read the configured fight at
/// every probe point instead of a full-HP one. The B_* slots TRACK the axes
/// too: in the battle engine `BaseStats` is the pre-buff sheet INCLUDING
/// gear (what the live battle page reads from the engine), and out of
/// battle no buffs exist — so sheet = totals short of the grants' own points
/// (`UnitCtx::grant_points`), and `0.26*B_HP` nukers (Taras) scale with gear
/// HP exactly like the game says they do.
///
/// `stat_mults` (Scenario status effects) multiply the LIVE reads only —
/// exactly the game's buff semantics (a buff scales the current stat, the
/// pre-buff B_* sheet keeps the raw totals). Probing THROUGH the multiplied
/// reads makes the derived linear form exact by construction: coefficients,
/// cross terms and the linearity verification all see the buffed function.
pub(crate) fn at_point(attacker0: &UnitCtx, x: &[f64; AXES]) -> UnitCtx {
    let m = attacker0.stat_mults.unwrap_or([1.0; AXES]);
    let mut u = attacker0.clone();
    // The fraction the caller configured, read off its own sheet (a bare
    // sheet carries cur_hp == max_hp, so this is 1 and nothing moves).
    let hp_frac = if attacker0.max_hp > 0.0 {
        (attacker0.cur_hp / attacker0.max_hp).clamp(0.0, 1.0)
    } else {
        1.0
    };
    u.max_hp = x[HP].max(1.0);
    u.cur_hp = u.max_hp * hp_frac;
    u.attack = x[ATK] * m[ATK];
    u.defence = x[DEF] * m[DEF];
    u.speed = x[SPD] * m[SPD];
    u.resistance = x[RES] * m[RES];
    u.accuracy = x[ACC] * m[ACC];
    // The pre-buff sheet is the totals short of the grants' own points.
    let g = attacker0.grant_points.unwrap_or([0.0; AXES]);
    u.base_max_hp = (x[HP] - g[HP]).max(1.0);
    u.base_attack = x[ATK] - g[ATK];
    u.base_defence = x[DEF] - g[DEF];
    u
}

/// A resolver that answers every name the fight leaves open from an
/// [`OpenFill`] — how an unknown counter ("+20% per cooldown on the target")
/// still yields a floor instead of blocking the whole effect.
struct Filled<'a> {
    inner: &'a dyn Resolver,
    fill: &'a OpenFill,
}

impl Resolver for Filled<'_> {
    fn var(&self, name: &str) -> Option<f64> {
        Some(self.inner.var(name).unwrap_or_else(|| self.fill.value(name)))
    }
    fn call(&self, name: &str, args: &[f64]) -> Option<f64> {
        Some(self.inner.call(name, args).unwrap_or_else(|| self.fill.value(name)))
    }
}

/// One reading of a formula's open names: all 0 (`scale` 0), or each a
/// DISTINCT positive value (`scale × (1 + its index)`). Distinct, because a
/// gate comparing two open names (`targetRole==Attack_Role`) reads true for
/// every branch at once when both are 0.
#[derive(Clone)]
struct OpenFill {
    names: Vec<String>,
    scale: f64,
}

impl OpenFill {
    fn value(&self, name: &str) -> f64 {
        let at = self.names.iter().position(|m| m == name).unwrap_or(self.names.len());
        self.scale * (1.0 + at as f64)
    }
}

fn eval_filled(e: &Expr, r: &dyn Resolver, fill: &OpenFill) -> Option<f64> {
    e.eval(&Filled { inner: r, fill }, &mut BTreeSet::new())
}

/// The FLOOR reading of a formula with open names: of the readings tried (all
/// 0, distinct small, distinct large), the one dealing the LEAST damage. It
/// is kept only when that least is still damage — when some reading deals
/// none (Odin's role branches, a shield count of 0), there is no floor above
/// zero and the effect stays unscored. Chosen ONCE at the origin and kept for
/// every probe point, so the reading never switches mid-sweep.
fn floor_fill(e: &Expr, r: &dyn Resolver) -> Option<OpenFill> {
    let mut open = BTreeSet::new();
    if e.eval(r, &mut open).is_some() {
        return None;
    }
    // Calls are recorded as `name()`; the resolver is asked by bare name.
    let names: Vec<String> =
        open.into_iter().map(|n| n.trim_end_matches("()").to_string()).collect();
    let mut best: Option<(f64, OpenFill)> = None;
    for scale in [0.0, 1.0, 10.0] {
        let fill = OpenFill { names: names.clone(), scale };
        let v = eval_filled(e, r, &fill)?;
        if !v.is_finite() || v <= 0.0 {
            return None;
        }
        if best.as_ref().is_none_or(|(b, _)| v < *b) {
            best = Some((v, fill));
        }
    }
    best.map(|(_, f)| f)
}

/// One damage effect's formulas, parsed ONCE and with its stat-comparison
/// gates frozen at the probe origin ([`freeze_gates`]). `None` for either
/// AST means it did not parse — the effect contributes nothing and marks the
/// profile partial, exactly as re-parsing per point used to.
struct FrozenEffect {
    /// A FIXED amount (`is_fixed_damage`): no DEF, no crit, no gear.
    fixed: bool,
    condition: Option<Option<Expr>>,
    mult: Option<Expr>,
    count: i64,
    chance: f64,
    /// How the formula's open names are read ([`floor_fill`]) — the effect
    /// then scores that floor.
    fill: Option<OpenFill>,
    /// Its condition cannot be decided, and it is the LOWER branch taken
    /// when every damage effect hangs on such a condition
    /// — counted as if the condition held.
    assume: bool,
}

/// The skill's damage effects prepared for probing: parsed once, gates
/// frozen once, then evaluated at every probe point. Parsing per point was
/// both wasteful and — for a gated formula — wrong, since the gate would
/// re-decide itself as the probe swept past it.
struct FrozenSkill {
    effects: Vec<FrozenEffect>,
    books: f64,
}

/// Parses the skill's damage formulas and freezes their gates against the
/// ORIGIN context — the champion as she is, against the configured enemy.
fn freeze_skill(
    skill: &SkillDef,
    vocab: &Vocab,
    attacker0: &UnitCtx,
    target: &UnitCtx,
    battle: &BattleCtx,
    skill_level: i64,
    x0: &[f64; AXES],
) -> FrozenSkill {
    let attacker = at_point(attacker0, x0);
    let ctx = Ctx { vocab, attacker: &attacker, target, battle, skill_level: skill_level as f64 };
    let mut effects: Vec<FrozenEffect> = skill
        .effects
        .iter()
        .filter(|e| e.kind == vocab.damage_kind)
        .map(|e| {
            let mult = e
                .mult
                .as_deref()
                .and_then(|m| Expr::parse_lenient(m).ok())
                .map(|ast| freeze_gates(&ast, &ctx, vocab));
            let fill = mult.as_ref().and_then(|ast| floor_fill(ast, &ctx));
            FrozenEffect {
                fixed: crate::damage::is_fixed_damage(e, vocab),
                condition: e.condition.as_deref().map(|c| {
                    Expr::parse_lenient(c).ok().map(|ast| freeze_gates(&ast, &ctx, vocab))
                }),
                mult,
                count: e.count.max(1),
                chance: e.chance.unwrap_or(1.0).clamp(0.0, 1.0),
                fill,
                assume: false,
            }
        })
        .collect();
    let books = book_multiplier(skill, skill_level);

    // THE LOWER BRANCH. When no damage effect counts without an open
    // condition, the skill would read "nothing computable" — so the effects
    // sharing one open condition form a branch, and the cheapest branch that
    // deals damage is scored as the floor. An effect whose condition does
    // not parse is no branch: nothing says when it fires.
    let value = |e: &FrozenEffect| -> Option<f64> {
        let ast = e.mult.as_ref()?;
        let v = if let Some(fill) = &e.fill {
            eval_filled(ast, &ctx, fill)
        } else {
            ast.eval(&ctx, &mut BTreeSet::new())
        }?;
        Some(v.max(0.0) * e.count as f64 * books * e.chance)
    };
    let counts_already = effects.iter().any(|e| {
        let holds = match &e.condition {
            None => true,
            Some(Some(ast)) => ast.eval(&ctx, &mut BTreeSet::new()).is_some_and(|v| v != 0.0),
            Some(None) => false,
        };
        holds && value(e).is_some()
    });
    if !counts_already {
        let mut branches: Vec<(Expr, Vec<usize>, f64)> = Vec::new();
        for (i, e) in effects.iter().enumerate() {
            let Some(Some(cond)) = &e.condition else { continue };
            if cond.eval(&ctx, &mut BTreeSet::new()).is_some() {
                continue;
            }
            let Some(v) = value(e) else { continue };
            match branches.iter_mut().find(|b| b.0 == *cond) {
                Some(b) => {
                    b.1.push(i);
                    b.2 += v;
                }
                None => branches.push((cond.clone(), vec![i], v)),
            }
        }
        let lowest = branches.into_iter().filter(|b| b.2 > 0.0).min_by(|a, b| a.2.total_cmp(&b.2));
        if let Some((_, members, _)) = lowest {
            for i in members {
                effects[i].assume = true;
            }
        }
    }
    FrozenSkill { effects, books }
}

/// Whether every damage effect that counts at `x` is FIXED — and at least
/// one counts. The test behind "the same for every build".
fn only_fixed_hits(
    fs: &FrozenSkill,
    vocab: &Vocab,
    attacker0: &UnitCtx,
    target: &UnitCtx,
    battle: &BattleCtx,
    skill_level: i64,
    x: &[f64; AXES],
) -> bool {
    let attacker = at_point(attacker0, x);
    let ctx = Ctx { vocab, attacker: &attacker, target, battle, skill_level: skill_level as f64 };
    let counts = |e: &FrozenEffect| match &e.condition {
        None => true,
        Some(Some(ast)) => match ast.eval(&ctx, &mut BTreeSet::new()) {
            Some(v) => v != 0.0,
            None => e.assume,
        },
        Some(None) => false,
    };
    let live: Vec<&FrozenEffect> = fs.effects.iter().filter(|e| counts(e)).collect();
    !live.is_empty() && live.iter().all(|e| e.fixed)
}

/// Evaluates `L(x)`: the sum over damage effects of
/// `formula(x) · hits · book_mult · chance`, skipping effects whose condition
/// resolves false. Returns `(value, partial)` — partial marks skipped
/// contributions (unresolved condition or formula). `None` when NO damage
/// effect resolved at all.
fn eval_l(
    fs: &FrozenSkill,
    vocab: &Vocab,
    attacker0: &UnitCtx,
    target: &UnitCtx,
    battle: &BattleCtx,
    skill_level: i64,
    x: &[f64; AXES],
) -> (Option<f64>, bool) {
    let attacker = at_point(attacker0, x);
    let ctx = Ctx { vocab, attacker: &attacker, target, battle, skill_level: skill_level as f64 };
    let mut sum = 0.0;
    let mut any = false;
    let mut partial = false;
    for e in &fs.effects {
        if let Some(cond) = &e.condition {
            match cond {
                Some(ast) => {
                    let mut un = BTreeSet::new();
                    match ast.eval(&ctx, &mut un) {
                        Some(v) if v == 0.0 => continue,
                        Some(_) => {}
                        None if e.assume => partial = true,
                        None => {
                            partial = true;
                            continue;
                        }
                    }
                }
                None => {
                    partial = true;
                    continue;
                }
            }
        }
        let base = e.mult.as_ref().and_then(|ast| {
            if let Some(fill) = &e.fill {
                partial = true;
                return eval_filled(ast, &ctx, fill);
            }
            let mut un = BTreeSet::new();
            ast.eval(&ctx, &mut un)
        });
        match base {
            Some(b) => {
                sum += b.max(0.0) * e.count as f64 * fs.books * e.chance;
                any = true;
            }
            None => partial = true,
        }
    }
    (any.then_some(sum), partial)
}

/// Probes one skill's damage for the linear form and builds its profile.
/// `attacker0` is the champion WITHOUT gear (base + non-gear bonuses), whose
/// six point-valued stats define the probe origin; `target` is the configured
/// enemy (level/HP/DEF as constants inside the formulas).
pub fn damage_profile(
    skill: &SkillDef,
    vocab: &Vocab,
    attacker0: &UnitCtx,
    target: &UnitCtx,
    battle: &BattleCtx,
    skill_level: i64,
) -> DamageProfile {
    // Complementary "with X / without X" damage branches fire exactly once
    // whatever X is — fold them before probing (and before the display
    // list, which otherwise repeats the identical formula).
    let skill = &crate::damage::fold_complementary_damage(skill, &vocab.damage_kind);
    let formulas: Vec<String> = skill
        .effects
        .iter()
        .filter(|e| e.kind == vocab.damage_kind)
        .filter_map(|e| {
            e.mult.as_ref().map(|m| {
                if e.count > 1 {
                    format!("{}× {}", e.count, m)
                } else {
                    m.clone()
                }
            })
        })
        .collect();
    // Which of the damage effects the boss cap passives would clamp, and how
    // many hits they carry — decided structurally (the same detector the
    // estimate pipeline uses), never by matching formula text.
    let dmg_effects = || skill.effects.iter().filter(|e| e.kind == vocab.damage_kind);
    let is_capped = |e: &crate::damage::EffectDef| {
        e.mult.as_deref().is_some_and(|src| crate::damage::scales_by_target_max_hp(src, vocab))
    };
    let max_hp_hits: i64 = dmg_effects().filter(|e| is_capped(e)).map(|e| e.count.max(1)).sum();
    let max_hp_only = max_hp_hits > 0 && dmg_effects().all(is_capped);
    let crit_bonus = vocab.crit_bonus.as_ref().map_or(0.0, |f| {
        dmg_effects()
            .map(|e| {
                e.params
                    .as_ref()
                    .and_then(|p| p.get(&f.container)?.get(&f.field)?.as_f64())
                    .unwrap_or(0.0)
            })
            .fold(f64::INFINITY, f64::min)
    });
    let crit_bonus = if crit_bonus.is_finite() { crit_bonus.max(0.0) } else { 0.0 };
    let mut profile = DamageProfile {
        skill_id: skill.id,
        name: skill.name.clone(),
        description: skill.description.clone(),
        formulas,
        axes: Vec::new(),
        partial: false,
        linear: None,
        reason: None,
        unresolved_formula: Vec::new(),
        unresolved_condition: Vec::new(),
        max_hp_hits,
        max_hp_only,
        crit_bonus,
    };

    let x0 = origin(attacker0);

    // Blocker attribution at the probe origin (resolvability never depends on
    // the probe point — stat slots always resolve): an unresolved CONDITION
    // leaves its effect situational, so its formula never gets to block;
    // a false condition excludes the effect and blocks nothing.
    {
        let attacker = at_point(attacker0, &x0);
        let ctx =
            Ctx { vocab, attacker: &attacker, target, battle, skill_level: skill_level as f64 };
        let mut form = BTreeSet::new();
        let mut cond = BTreeSet::new();
        for e in &skill.effects {
            if e.kind != vocab.damage_kind {
                continue;
            }
            if let Some(c) = &e.condition {
                match Expr::parse_lenient(c) {
                    Ok(ast) => {
                        let mut un = BTreeSet::new();
                        match ast.eval(&ctx, &mut un) {
                            Some(v) if v == 0.0 => continue,
                            Some(_) => {}
                            None => {
                                cond.extend(un);
                                continue;
                            }
                        }
                    }
                    Err(_) => {
                        cond.insert(format!("unparsed: {c}"));
                        continue;
                    }
                }
            }
            if let Some(m) = &e.mult {
                match Expr::parse_lenient(m) {
                    Ok(ast) => {
                        let mut un = BTreeSet::new();
                        ast.eval(&ctx, &mut un);
                        form.extend(un);
                    }
                    Err(_) => {
                        form.insert(format!("unparsed: {m}"));
                    }
                }
            }
        }
        profile.unresolved_formula = form.into_iter().collect();
        profile.unresolved_condition = cond.into_iter().collect();
    }

    // Gates frozen ONCE against the origin — see `freeze_gates`. Every probe
    // point below then reads the same branch, so a stat comparison inside a
    // formula cannot flip mid-sweep and fail the linearity verification.
    let fs = freeze_skill(skill, vocab, attacker0, target, battle, skill_level, &x0);
    let eval = |x: &[f64; AXES]| eval_l(&fs, vocab, attacker0, target, battle, skill_level, x);
    let (l0, partial) = eval(&x0);
    profile.partial = partial;
    let Some(l0) = l0 else {
        profile.reason = Some(Unscoreable::Unresolved);
        return profile;
    };

    // Every reject path below first offers the flat-shield dilution fit
    // (no-op without a flat shield configured) — a diluted formula shows up
    // as a NEGATIVE HP slope right here, long before the model attempts.
    let with_dilution = |profile: &mut DamageProfile| -> bool {
        let Some(lin) = dilution_fit(skill, vocab, attacker0, target, battle, skill_level, &x0)
        else {
            return false;
        };
        profile.axes = (0..AXES).filter(|&s| lin.coeff[s] > 0.0 || s == HP).collect();
        profile.axes.push(CR);
        profile.axes.push(CD);
        profile.linear = Some(lin);
        true
    };

    // Finite-difference slopes on the six point-valued axes; the single-step
    // values are kept for the cross-curvature pass below.
    let mut slope = [0.0; AXES];
    let mut f_step = [0.0; AXES];
    for s in 0..AXES {
        if PROBE_STEP[s] <= 0.0 {
            continue;
        }
        let mut x = x0;
        x[s] += PROBE_STEP[s];
        let Some(v) = eval(&x).0 else {
            profile.reason = Some(Unscoreable::Unresolved);
            return profile;
        };
        f_step[s] = v;
        let c = (v - l0) / PROBE_STEP[s];
        if c < -1e-9 {
            if with_dilution(&mut profile) {
                return profile;
            }
            profile.reason = Some(Unscoreable::Sinks);
            return profile;
        }
        slope[s] = if c.abs() < 1e-12 { 0.0 } else { c };
    }

    // Verification points shared by both model fits: per-axis double steps,
    // the interacting-pair corner (bilinear only), the all-axes mid corner,
    // and the far corner — the model must hold across the WHOLE reachable
    // box, not just near x0.
    let verify = |c0: f64, coeff: &[f64; AXES], cross: Option<CrossTerm>| -> bool {
        let predict = |x: &[f64; AXES]| {
            c0 + (0..AXES).map(|s| coeff[s] * x[s]).sum::<f64>()
                + cross.map_or(0.0, |x2| x2.q * x[x2.a] * x[x2.b])
        };
        let check = |x: &[f64; AXES]| -> bool { eval(x).0.is_some_and(|v| on_line(v, predict(x))) };
        let mut points: Vec<[f64; AXES]> = Vec::new();
        for s in 0..AXES {
            let involved = coeff[s] != 0.0 || cross.is_some_and(|x2| x2.a == s || x2.b == s);
            if PROBE_STEP[s] > 0.0 && involved {
                let mut x = x0;
                x[s] += 2.0 * PROBE_STEP[s];
                points.push(x);
            }
        }
        if let Some(x2) = cross {
            let mut x = x0;
            x[x2.a] += 2.0 * PROBE_STEP[x2.a];
            x[x2.b] += 2.0 * PROBE_STEP[x2.b];
            points.push(x);
        }
        points.extend(box_corners(&x0));
        points.iter().all(check)
    };

    // Model 1: pure linear (the 96% path — coefficients are the slopes).
    let lin_c0 = l0 - (0..AXES).map(|s| slope[s] * x0[s]).sum::<f64>();
    if verify(lin_c0, &slope, None) {
        // Zero damage everywhere (all effects excluded / formulas constant 0)
        // stays honest: nothing to score.
        if lin_c0 <= 0.0 && slope.iter().all(|&c| c == 0.0) {
            profile.reason = Some(Unscoreable::Zero);
            return profile;
        }
        // Damage that is all FIXED here (Cut Wide Open's pure damage down to
        // half the target's HP): no gear axis moves it and it cannot crit,
        // so every build scores the same — said, not scored.
        if slope.iter().all(|&c| c == 0.0)
            && only_fixed_hits(&fs, vocab, attacker0, target, battle, skill_level, &x0)
        {
            profile.reason = Some(Unscoreable::Fixed);
            return profile;
        }
        profile.axes = (0..AXES).filter(|&s| slope[s] > 0.0).collect();
        // Crit applies to every damage formula — the crit axes always matter.
        profile.axes.push(CR);
        profile.axes.push(CD);
        profile.linear =
            Some(LinearDamage { c0: lin_c0, coeff: slope, cross: None, dilution: None });
        return profile;
    }

    // Model 2: linear + ONE bilinear pair — the corpus's `ATK×(x+SPD/y)`
    // family. Cross-curvature scan: mixed second differences over every axis
    // pair; exactly one significant pair may carry the product.
    let mut cross: Option<CrossTerm> = None;
    let mut ambiguous = false;
    for a in 0..AXES {
        if PROBE_STEP[a] <= 0.0 {
            continue;
        }
        for b in (a + 1)..AXES {
            if PROBE_STEP[b] <= 0.0 {
                continue;
            }
            let mut x = x0;
            x[a] += PROBE_STEP[a];
            x[b] += PROBE_STEP[b];
            let Some(fab) = eval(&x).0 else {
                profile.reason = Some(Unscoreable::Unresolved);
                return profile;
            };
            let d2 = fab - f_step[a] - f_step[b] + l0;
            // Significance is relative to the values the difference came
            // from — far above FP noise, far below any real product term.
            if d2.abs() > 1e-6 * fab.abs().max(l0.abs()).max(1.0) {
                let q = d2 / (PROBE_STEP[a] * PROBE_STEP[b]);
                if cross.is_some() {
                    ambiguous = true;
                }
                cross = Some(CrossTerm { a, b, q });
            }
        }
    }
    let Some(x2) = cross else {
        // No product pair, yet not linear (own-axis curvature, FLOOR steps).
        if with_dilution(&mut profile) {
            return profile;
        }
        profile.reason = Some(Unscoreable::Nonlinear);
        return profile;
    };
    if ambiguous {
        // Several pairs — a multi-axis L0 under the dilution factor shows
        // (axis, HP) curvature for EVERY L0 axis; the factorization check
        // is what decides.
        if with_dilution(&mut profile) {
            return profile;
        }
        profile.reason = Some(Unscoreable::Nonlinear);
        return profile;
    }
    if x2.q <= 0.0 {
        // The product SHRINKS as its axes grow: either a flat shield's
        // (L0 axis, HP) dilution curvature — scoreable — or genuinely
        // non-monotone damage, which is not.
        if with_dilution(&mut profile) {
            return profile;
        }
        profile.reason = Some(Unscoreable::Sinks);
        return profile;
    }
    // Fit: the slopes at x0 carry the partner axis's share of the product.
    let mut coeff = [0.0; AXES];
    for s in 0..AXES {
        if PROBE_STEP[s] <= 0.0 {
            continue;
        }
        let mut c = slope[s];
        if s == x2.a {
            c -= x2.q * x0[x2.b];
        }
        if s == x2.b {
            c -= x2.q * x0[x2.a];
        }
        if c < -1e-6 * slope[s].abs().max(1.0) {
            profile.reason = Some(Unscoreable::Sinks);
            return profile;
        }
        coeff[s] = if c.abs() < 1e-9 { 0.0 } else { c.max(0.0) };
    }
    let c0 = l0 - (0..AXES).map(|s| coeff[s] * x0[s]).sum::<f64>() - x2.q * x0[x2.a] * x0[x2.b];
    if !verify(c0, &coeff, Some(x2)) {
        if with_dilution(&mut profile) {
            return profile;
        }
        profile.reason = Some(Unscoreable::Nonlinear);
        return profile;
    }
    profile.axes = (0..AXES).filter(|&s| coeff[s] > 0.0 || s == x2.a || s == x2.b).collect();
    profile.axes.push(CR);
    profile.axes.push(CD);
    profile.linear = Some(LinearDamage { c0, coeff, cross: Some(x2), dilution: None });
    profile
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::damage::EffectDef;

    fn vocab() -> Vocab {
        let surface: serde_json::Value =
            serde_json::from_str(include_str!("../../../shared/game-surface.json")).unwrap();
        serde_json::from_value(surface["battle"]["formula"].clone()).unwrap()
    }

    fn skill(effects: Vec<EffectDef>) -> SkillDef {
        SkillDef {
            id: 1,
            name: None,
            description: None,
            active: true,
            targets: None,
            visible: true,
            cooldown: 0,
            max_level: 1,
            books: vec![],
            effects,
        }
    }

    fn dmg_effect(mult: &str) -> EffectDef {
        EffectDef {
            id: 10,
            kind: "Damage".into(),
            condition: None,
            chance: None,
            count: 1,
            mult: Some(mult.into()),
            target_type: None,
            params: None,
        }
    }

    fn attacker() -> UnitCtx {
        UnitCtx {
            attack: 1500.0,
            defence: 900.0,
            max_hp: 20000.0,
            cur_hp: 20000.0,
            speed: 100.0,
            level: 60.0,
            // The optimizer compile pins the shield knob (0 = none).
            shield_frac: Some(0.0),
            ..Default::default()
        }
    }

    fn target() -> UnitCtx {
        UnitCtx {
            defence: 3000.0,
            max_hp: 100000.0,
            cur_hp: 100000.0,
            level: 60.0,
            shield_frac: Some(0.0),
            ..Default::default()
        }
    }

    /// The Scenario's "HP at cast" survives the probe: a champion at 40% is
    /// at 40% at EVERY gear point, so a CUR_HP-scaled form keeps its
    /// fraction of gear HP (linear, coefficient 0.4×0.1) and an HP_PERC gate
    /// reads the configured fight instead of a full-HP one. Snapping cur_hp
    /// back to max here made the knob score as if it were never set.
    #[test]
    fn the_probe_keeps_the_configured_hp_fraction() {
        let wounded = UnitCtx { cur_hp: 8_000.0, ..attacker() }; // 40% of 20k
        let s = skill(vec![dmg_effect("0.1*CUR_HP")]);
        let p = damage_profile(&s, &vocab(), &wounded, &target(), &BattleCtx::default(), 1);
        let lin = p.linear.expect("scoreable");
        assert!((lin.coeff[HP] - 0.04).abs() < 1e-9, "coeff = {}", lin.coeff[HP]);
        // The gate reads 0.4, not 1 — a full-HP-only rider stays off.
        let gated =
            skill(vec![EffectDef { condition: Some("HP_PERC>0.5".into()), ..dmg_effect("2*ATK") }]);
        let p = damage_profile(&gated, &vocab(), &wounded, &target(), &BattleCtx::default(), 1);
        assert!(p.linear.is_none(), "the condition is false at 40% HP");
        // A full sheet is unchanged: cur_hp == max_hp means fraction 1.
        let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 1);
        assert!((p.linear.expect("scoreable").coeff[HP] - 0.1).abs() < 1e-9);
    }

    /// A damage effect's own extra crit chance (SSOT `critBonus`) reaches
    /// the profile — the smallest over the skill's damage effects, 0 when
    /// none states one.
    #[test]
    fn the_profile_carries_a_skills_own_crit_bonus() {
        let crit = |x: f64| EffectDef {
            params: Some(serde_json::json!({ "DamageParams": { "IncreaseCriticalHitChance": x } })),
            ..dmg_effect("2*ATK")
        };
        let p = |s: SkillDef| {
            damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 1)
        };
        assert!((p(skill(vec![crit(0.3)])).crit_bonus - 0.3).abs() < 1e-9);
        assert!((p(skill(vec![crit(0.3), crit(0.1)])).crit_bonus - 0.1).abs() < 1e-9);
        assert_eq!(p(skill(vec![crit(0.3), dmg_effect("ATK")])).crit_bonus, 0.0);
        assert_eq!(p(skill(vec![dmg_effect("ATK")])).crit_bonus, 0.0);
    }

    #[test]
    fn plain_atk_multiplier_is_linear_in_atk() {
        let s = skill(vec![dmg_effect("4.65*ATK")]);
        let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 1);
        let lin = p.linear.expect("scoreable");
        assert!((lin.coeff[ATK] - 4.65).abs() < 1e-9);
        assert!(lin.c0.abs() < 1e-6);
        assert_eq!(p.axes, vec![ATK, CR, CD]);
        assert!(!p.partial);
    }

    #[test]
    fn mixed_and_target_scaling() {
        // Own-HP + ATK mix, plus a pure enemy-max-HP effect (constant term).
        let s = skill(vec![dmg_effect("0.1*HP+2*ATK"), dmg_effect("0.03*TRG_HP")]);
        let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 1);
        let lin = p.linear.expect("scoreable");
        assert!((lin.coeff[HP] - 0.1).abs() < 1e-9);
        assert!((lin.coeff[ATK] - 2.0).abs() < 1e-9);
        assert!((lin.c0 - 0.03 * 100000.0).abs() < 1e-6);
        assert_eq!(p.axes, vec![HP, ATK, CR, CD]);
    }

    #[test]
    fn hits_books_and_chance_fold_in() {
        let mut s = skill(vec![EffectDef { count: 2, chance: Some(0.5), ..dmg_effect("1.0*ATK") }]);
        s.max_level = 3;
        s.books = vec![
            crate::damage::Book { kind: None, damage: true, value: 0.05 },
            crate::damage::Book { kind: None, damage: true, value: 0.10 },
        ];
        let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 3);
        let lin = p.linear.expect("scoreable");
        // 2 hits × 1.15 books × 0.5 chance = 1.15× ATK expected.
        assert!((lin.coeff[ATK] - 2.0 * 1.15 * 0.5).abs() < 1e-9);
    }

    /// Scenario status effects (`stat_mults`): the probe runs THROUGH the
    /// buffed live reads, so the derived form IS the buffed function —
    /// live-ATK coefficients scale, B_ATK (pre-buff sheet) reads don't,
    /// and a cross term picks the multiplier up in `q`.
    #[test]
    fn stat_mults_scale_live_reads_not_sheet_reads() {
        let mut m = [1.0; AXES];
        m[ATK] = 1.5;
        let buffed = UnitCtx { stat_mults: Some(m), ..attacker() };
        let s = skill(vec![dmg_effect("4.65*ATK")]);
        let p = damage_profile(&s, &vocab(), &buffed, &target(), &BattleCtx::default(), 1);
        let lin = p.linear.expect("scoreable");
        assert!((lin.coeff[ATK] - 4.65 * 1.5).abs() < 1e-9);
        assert!(lin.c0.abs() < 1e-6);
        let s = skill(vec![dmg_effect("1.0*B_ATK")]);
        let p = damage_profile(&s, &vocab(), &buffed, &target(), &BattleCtx::default(), 1);
        let lin = p.linear.expect("scoreable");
        assert!((lin.coeff[ATK] - 1.0).abs() < 1e-9);
        let s = skill(vec![dmg_effect("0.01*SPD*ATK")]);
        let p = damage_profile(&s, &vocab(), &buffed, &target(), &BattleCtx::default(), 1);
        let x = p.linear.expect("scoreable").cross.expect("cross term");
        assert!((x.q - 0.015).abs() < 1e-9);
    }

    /// Another grant's own points (`grant_points`) sit on the live sheet
    /// and not on the pre-buff one: a `B_ATK` hit loses them as a constant,
    /// an `ATK` hit keeps them, and both still scale one-for-one with gear.
    #[test]
    fn grant_points_stay_off_the_sheet_reads() {
        let mut g = [0.0; AXES];
        g[ATK] = 200.0;
        let granted = UnitCtx { grant_points: Some(g), ..attacker() };
        let at = |f: &str| {
            let s = skill(vec![dmg_effect(f)]);
            let p = damage_profile(&s, &vocab(), &granted, &target(), &BattleCtx::default(), 1);
            p.linear.expect("scoreable")
        };
        let live = at("1.0*ATK");
        let sheet = at("1.0*B_ATK");
        assert!((live.coeff[ATK] - 1.0).abs() < 1e-9);
        assert!((sheet.coeff[ATK] - 1.0).abs() < 1e-9);
        assert!(live.c0.abs() < 1e-6);
        assert!((sheet.c0 + 200.0).abs() < 1e-6);
    }

    /// The corpus's product family compiles to ONE cross term: a pure
    /// `SPD×ATK` product has zero linear coefficients on both axes.
    #[test]
    fn bilinear_product_is_extracted() {
        let s = skill(vec![dmg_effect("0.01*SPD*ATK")]);
        let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 1);
        let lin = p.linear.expect("scoreable");
        let x = lin.cross.expect("cross term");
        assert_eq!((x.a, x.b), (ATK, SPD));
        assert!((x.q - 0.01).abs() < 1e-9);
        assert!(lin.coeff[ATK].abs() < 1e-9);
        assert!(lin.coeff[SPD].abs() < 1e-9);
        assert!(lin.c0.abs() < 1e-6);
        assert_eq!(p.axes, vec![ATK, SPD, CR, CD]);
    }

    /// Rowan's A1 shape `ATK*(1.9+SPD/100)`: linear ATK share + the product,
    /// multi-hit and books folding into both.
    #[test]
    fn atk_times_affine_spd() {
        let mut s = skill(vec![EffectDef { count: 2, ..dmg_effect("ATK*(1.9+SPD/100)") }]);
        s.max_level = 2;
        s.books = vec![crate::damage::Book { kind: None, damage: true, value: 0.10 }];
        let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 2);
        let lin = p.linear.expect("scoreable");
        let x = lin.cross.expect("cross term");
        // 2 hits × 1.10 books = 2.2× the formula.
        assert_eq!((x.a, x.b), (ATK, SPD));
        assert!((x.q - 2.2 * 0.01).abs() < 1e-9);
        assert!((lin.coeff[ATK] - 2.2 * 1.9).abs() < 1e-9);
        assert!(lin.coeff[SPD].abs() < 1e-9);
        assert!(lin.c0.abs() < 1e-6);
        assert_eq!(p.axes, vec![ATK, SPD, CR, CD]);
        assert!(!p.partial);
    }

    /// Joan's `ATK*(x+RES/y)` and Embrys' `HP*(x+ACC/y)` — the other two
    /// corpus pairs — extract the same way.
    #[test]
    fn other_bilinear_pairs() {
        let s = skill(vec![dmg_effect("ATK*(6+RES/1000)")]);
        let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 1);
        let x = p.linear.expect("scoreable").cross.expect("cross");
        assert_eq!((x.a, x.b), (ATK, RES));

        let s = skill(vec![dmg_effect("HP*(0.25+ACC/10000)")]);
        let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 1);
        let x = p.linear.expect("scoreable").cross.expect("cross");
        assert_eq!((x.a, x.b), (HP, ACC));
    }

    /// Titus A2 end to end: complementary shield branches fold, the shield
    /// sum pins to 0, and the profile comes out LINEAR in DEF (the /HP term
    /// vanishes with the pin — no phantom HP axis).
    #[test]
    fn titus_a2_scores_linear_def() {
        let branch = |cond: &str| EffectDef {
            id: 92,
            kind: "Damage".into(),
            condition: Some(cond.into()),
            chance: None,
            count: 1,
            mult: Some("5.5*DEF*(1+SHIELDS_SUM_VALUE/HP)".into()),
            target_type: Some("Target".into()),
            params: None,
        };
        let s = skill(vec![
            branch("OwnerHasEffectOfKind(Shield_KindId)"),
            branch("!OwnerHasEffectOfKind(Shield_KindId)"),
        ]);
        let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 1);
        let lin = p.linear.expect("scoreable");
        assert!(!p.partial);
        assert!(lin.cross.is_none());
        assert!((lin.coeff[DEF] - 5.5).abs() < 1e-9);
        assert!(lin.coeff[HP].abs() < 1e-12);
        assert_eq!(p.axes, vec![DEF, CR, CD]);
        // The picker shows the formula ONCE, not per branch.
        assert_eq!(p.formulas.len(), 1);

        // With the Battle tab's shield knob at 30% of Max HP, the /HP still
        // cancels (shield scales WITH HP): 5.5×1.3 per DEF point, exact,
        // and STILL no HP axis — the monotonicity argument in the SSOT's
        // `_shieldsComment`, verified.
        let shielded = UnitCtx { shield_frac: Some(0.3), ..attacker() };
        let p = damage_profile(&s, &vocab(), &shielded, &target(), &BattleCtx::default(), 1);
        let lin = p.linear.expect("scoreable with shield");
        assert!(!p.partial);
        assert!((lin.coeff[DEF] - 5.5 * 1.3).abs() < 1e-9);
        assert!(lin.coeff[HP].abs() < 1e-12);
        assert_eq!(p.axes, vec![DEF, CR, CD]);
    }

    /// Titus A2 under a FLAT shield: the probe extracts the verified
    /// `L0 × (1 + S/HP)` dilution — L0 stays 5.5·DEF, S rides along, and
    /// HP joins the axes (the solver's harming axis). A formula with an
    /// intrinsic HP term must refuse (the factor wouldn't own all HP
    /// dependence).
    #[test]
    fn flat_shield_extracts_dilution() {
        let branch = |cond: &str| EffectDef {
            id: 93,
            kind: "Damage".into(),
            condition: Some(cond.into()),
            chance: None,
            count: 1,
            mult: Some("5.5*DEF*(1+SHIELDS_SUM_VALUE/HP)".into()),
            target_type: Some("Target".into()),
            params: None,
        };
        let s = skill(vec![
            branch("OwnerHasEffectOfKind(Shield_KindId)"),
            branch("!OwnerHasEffectOfKind(Shield_KindId)"),
        ]);
        let flat = UnitCtx { shield_flat: Some(15_000.0), ..attacker() };
        let p = damage_profile(&s, &vocab(), &flat, &target(), &BattleCtx::default(), 1);
        let lin = p.linear.expect("scoreable with flat shield");
        assert!((lin.dilution.unwrap() - 15_000.0).abs() < 1e-9);
        assert!((lin.coeff[DEF] - 5.5).abs() < 1e-9);
        assert!(lin.coeff[HP].abs() < 1e-12);
        assert!(lin.cross.is_none());
        assert_eq!(p.axes, vec![HP, DEF, CR, CD]);

        // Own-HP damage under the same factor: the factor no longer owns
        // all HP dependence — honestly not scoreable.
        let mixed = skill(vec![EffectDef {
            id: 94,
            kind: "Damage".into(),
            condition: None,
            chance: None,
            count: 1,
            mult: Some("(0.1*HP+2*DEF)*(1+SHIELDS_SUM_VALUE/HP)".into()),
            target_type: None,
            params: None,
        }]);
        let p = damage_profile(&mixed, &vocab(), &flat, &target(), &BattleCtx::default(), 1);
        assert!(p.linear.is_none());
    }

    /// B_* reads the pre-buff SHEET (incl. gear) — a `0.26*B_HP` nuker
    /// (Taras A3) scales with gear HP exactly like plain HP scaling.
    #[test]
    fn base_stat_formulas_track_gear() {
        let s = skill(vec![dmg_effect("0.26*B_HP")]);
        let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 1);
        let lin = p.linear.expect("scoreable");
        assert!((lin.coeff[HP] - 0.26).abs() < 1e-9);
        assert!(lin.c0.abs() < 1e-6);
        assert_eq!(p.axes, vec![HP, CR, CD]);
    }

    /// Taras A2's in-formula ATK-comparison gates (`double when the enemy's
    /// sheet ATK is at least this champion's`) are FROZEN at the probe
    /// origin: the comparison is decided by her sheet against the configured
    /// enemy, and its whole contribution is a ×1/×2 constant that cannot
    /// reorder builds. So the skill scores linear-in-HP whatever the enemy's
    /// ATK — including the window that used to make the probe sweep straight
    /// through the flip and refuse a perfectly rankable skill.
    #[test]
    fn taras_atk_gate_freezes_and_scores() {
        let s = skill(vec![dmg_effect("((B_ATK<=TRG_B_ATK*0.7)+(B_ATK>TRG_B_ATK*0.35))*B_HP")]);
        let run = |enemy_atk: f64| {
            let t = UnitCtx { base_attack: enemy_atk, ..target() };
            damage_profile(&s, &vocab(), &attacker(), &t, &BattleCtx::default(), 1)
        };
        // Her ATK is 1500. Unset enemy ATK → only the `>` half fires: ×1.
        let p = run(0.0);
        let lin = p.linear.expect("scoreable at enemy ATK 0");
        assert!((lin.coeff[HP] - 1.0).abs() < 1e-9);
        assert_eq!(p.axes, vec![HP, CR, CD]);
        // Enemy ATK far above the window → ×1 again (1500 > 60000·0.35 is
        // false, 1500 <= 60000·0.7 is true).
        let p = run(60_000.0);
        assert!((p.linear.expect("scoreable far above the window").coeff[HP] - 1.0).abs() < 1e-9);
        // The window itself: BOTH halves fire → ×2, and the skill scores at
        // double the HP slope instead of being refused (it used to be, which
        // is what made one Taras scoreable and another not).
        let p = run(3000.0);
        let lin = p.linear.expect("the frozen ×2 branch is scoreable");
        assert!((lin.coeff[HP] - 2.0).abs() < 1e-9);
        assert_eq!(p.axes, vec![HP, CR, CD]);
        // Freezing must not smuggle ATK in as a scoring axis: the gate is a
        // constant, so gear ATK buys nothing on this skill.
        assert!(lin.coeff[ATK] == 0.0);
    }

    /// A skill's SCOREABILITY must not depend on the configured enemy's ATK.
    /// The whole corpus, probed against a spread of enemy ATK values: any
    /// skill that scores at one and refuses at another is an in-formula stat
    /// gate the probe swept straight through — the Taras A2 bug, which made
    /// one copy of a champion scoreable and another not for no reason the
    /// user could act on. `freeze_gates` is what keeps this at zero.
    ///
    /// The corpus-wide `profile_sweep` example CANNOT catch this: it pins one
    /// enemy (ATK 0), so the gate never flips and the counts read identical
    /// before and after the fix. Varying the enemy is the whole point.
    #[test]
    fn scoreability_does_not_depend_on_enemy_atk() {
        let json = include_str!("../../../docs/reference/data/skill-formulas.json");
        let corpus = crate::damage::Corpus::from_json(json).unwrap();
        let v = vocab();
        let mut flaky: Vec<String> = Vec::new();
        for s in corpus.by_id.values() {
            if !s.active || !s.effects.iter().any(|e| e.kind == v.damage_kind) {
                continue;
            }
            let seen: Vec<bool> = [0.0, 1000.0, 2000.0, 3000.0, 5000.0, 8000.0, 20_000.0]
                .into_iter()
                .map(|atk| {
                    let t = UnitCtx { attack: atk, base_attack: atk, ..target() };
                    damage_profile(
                        s,
                        &v,
                        &attacker(),
                        &t,
                        &BattleCtx::default(),
                        s.max_level.max(1),
                    )
                    .linear
                    .is_some()
                })
                .collect();
            if seen.iter().any(|&x| x) && seen.iter().any(|&x| !x) {
                flaky.push(format!("{} #{} {seen:?}", s.name.clone().unwrap_or_default(), s.id));
            }
        }
        assert!(flaky.is_empty(), "scoreability flips with the enemy's ATK: {flaky:#?}");
    }

    /// Freezing is scoped to stat-comparison GATES. Genuine curvature in a
    /// swept axis is untouched and still refused — a step function that only
    /// picks a multiplier is rankable, a curve is not.
    #[test]
    fn freezing_does_not_rescue_real_curvature() {
        let s = skill(vec![dmg_effect("0.001*ATK^2")]);
        let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 1);
        assert!(p.linear.is_none());
        assert!(p.reason.is_some());
    }

    /// A gate the origin cannot DECIDE stays unfrozen: an unresolved token
    /// must keep reading as situational rather than collapse to a number the
    /// scenario never established.
    #[test]
    fn an_unresolved_gate_is_not_frozen() {
        // `targetIsBoss` is unknown on a bare sheet (is_boss: None).
        let s = skill(vec![
            dmg_effect("3.0*ATK"),
            EffectDef { condition: Some("targetIsBoss".into()), ..dmg_effect("(ATK>1)*5.0*ATK") },
        ]);
        let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 1);
        let lin = p.linear.expect("the unconditional half still scores");
        assert!(p.partial, "the undecidable branch is excluded, not invented");
        assert!((lin.coeff[ATK] - 3.0).abs() < 1e-9);
    }

    /// An open counter in a formula is read at its floor: "+20% per cooldown
    /// on the target" scores the plain 5×ATK, marked as a floor.
    #[test]
    fn an_open_counter_scores_its_floor() {
        let s = skill(vec![dmg_effect("5*ATK+(0.2*ATK*someOpenCounter)")]);
        let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 1);
        let lin = p.linear.expect("the floor scores");
        assert!(p.partial);
        assert!((lin.coeff[ATK] - 5.0).abs() < 1e-9);
    }

    /// A reading that deals no damage means there is no floor to score:
    /// gates comparing two open names (Odin's roles) and a count that may be
    /// 0 stay unscored rather than summing every branch.
    #[test]
    fn an_open_gate_with_no_floor_stays_unscored() {
        for f in ["((role==RoleA)*(5*ATK))+((role==RoleB)*(3*ATK))", "someOpenCount*0.05*ATK"] {
            let s = skill(vec![dmg_effect(f)]);
            let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 1);
            assert!(p.linear.is_none(), "{f} must not score");
        }
    }

    /// When every damage effect hangs on an open condition, the cheapest
    /// branch is scored as the floor.
    #[test]
    fn all_open_conditions_score_the_lower_branch() {
        let s = skill(vec![
            EffectDef { condition: Some("openFlag".into()), ..dmg_effect("3.5*ATK") },
            EffectDef { condition: Some("!openFlag".into()), ..dmg_effect("2.3*ATK") },
            EffectDef { condition: Some("!openFlag".into()), ..dmg_effect("2.3*ATK") },
        ]);
        let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 1);
        let lin = p.linear.expect("the lower branch scores");
        assert!(p.partial);
        assert!((lin.coeff[ATK] - 3.5).abs() < 1e-9, "3.5 < 2×2.3: {:?}", lin.coeff);
    }

    /// Cut Wide Open (Tolf the Maimed) hands a non-boss target above 50% HP
    /// to a hidden kit skill that deals FIXED damage (down to half its HP):
    /// followed, that branch reads "the same for every build" — not zero —
    /// while a target at 50% or less and a boss score on HP.
    #[test]
    fn a_triggered_fixed_branch_is_the_same_for_every_build() {
        let json = include_str!("../../../docs/reference/data/skill-formulas.json");
        let corpus = crate::damage::Corpus::from_json(json).unwrap();
        let v = vocab();
        let kit: Vec<&SkillDef> =
            [63701, 63702, 63703].iter().map(|id| corpus.by_id.get(id).unwrap()).collect();
        let cut = crate::damage::with_triggered_skills(kit[1], &kit, &v);
        let foe = |hp_frac: f64, boss: bool| UnitCtx {
            cur_hp: 100000.0 * hp_frac,
            is_boss: Some(boss),
            ..target()
        };
        let full =
            damage_profile(&cut, &v, &attacker(), &foe(1.0, false), &BattleCtx::default(), 1);
        assert!(full.linear.is_none());
        assert_eq!(full.reason, Some(Unscoreable::Fixed));
        let low = damage_profile(&cut, &v, &attacker(), &foe(0.4, false), &BattleCtx::default(), 1);
        assert!((low.linear.expect("HP-scaled").coeff[HP] - 0.32).abs() < 1e-9);
        let boss = damage_profile(&cut, &v, &attacker(), &foe(1.0, true), &BattleCtx::default(), 1);
        assert!((boss.linear.expect("HP-scaled").coeff[HP] - 1.0).abs() < 1e-9);
    }

    /// A second product pair and own-axis curvature both stay honestly
    /// non-scoreable.
    #[test]
    fn wilder_nonlinearity_is_rejected() {
        let s = skill(vec![dmg_effect("0.01*SPD*ATK+0.0001*HP*ACC")]);
        let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 1);
        assert!(p.linear.is_none());
        assert!(p.reason.is_some());

        let s = skill(vec![dmg_effect("0.001*ATK^2")]);
        let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 1);
        assert!(p.linear.is_none());
        assert!(p.reason.is_some());
    }

    #[test]
    fn unresolved_condition_marks_partial_but_scores_the_rest() {
        let s = skill(vec![
            dmg_effect("3.0*ATK"),
            EffectDef { condition: Some("killedThisBattle>0".into()), ..dmg_effect("1.0*ATK") },
        ]);
        let p = damage_profile(&s, &vocab(), &attacker(), &target(), &BattleCtx::default(), 1);
        let lin = p.linear.expect("scoreable");
        assert!(p.partial);
        assert!((lin.coeff[ATK] - 3.0).abs() < 1e-9);
    }
}
