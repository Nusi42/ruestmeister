//! Per-skill damage estimates for the battle UI, powered by crates/combat and
//! the embedded distilled skill corpus (docs/reference/data/skill-formulas.json,
//! regenerate with scripts/dump-skills.mjs after a game update).
//!
//! Pure computation over snapshot data the frontend already holds — no bridge
//! round trip, so estimates refresh instantly with every snapshot. Skills the
//! corpus doesn't know are simply absent from the answer; the frontend keeps
//! its 1×ATK baseline for those.

use autopilot::battle::UnitView;
use gamelink::surface::surface;
use serde::Serialize;
use std::sync::OnceLock;

// Embedded as the build stripped them (build.rs): annotation keys dropped, data
// untouched. The committed corpora keep their notes.
pub(crate) const CORPUS_JSON: &str = include_str!(concat!(env!("OUT_DIR"), "/skill-formulas.json"));
pub(crate) const HEROES_JSON: &str =
    include_str!(concat!(env!("OUT_DIR"), "/hero-affinities.json"));
pub(crate) const BLESSINGS_JSON: &str = include_str!(concat!(env!("OUT_DIR"), "/blessings.json"));
pub(crate) const RELICS_JSON: &str = include_str!(concat!(env!("OUT_DIR"), "/relics.json"));

/// The skill corpus: the embedded one, with every skill learned from the
/// client laid over it — new ones and reworked ones (`learned.rs`).
pub(crate) fn corpus() -> &'static combat::Corpus {
    static CORPUS: crate::learned::Cached<combat::Corpus> = crate::learned::Cached::new();
    CORPUS.get(|| {
        let mut c = combat::Corpus::from_json(CORPUS_JSON)
            .expect("docs/reference/data/skill-formulas.json matches the SkillDef schema");
        crate::learned::apply_skills(&mut c.by_id);
        c
    })
}

/// Hero type id → affinity (element string), from the distilled hero corpus.
/// Empty until the first `scripts/dump-heroes.mjs` run — estimates are then
/// affinity-neutral, never wrong.
fn affinities() -> &'static std::collections::HashMap<i64, String> {
    static MAP: crate::learned::Cached<std::collections::HashMap<i64, String>> =
        crate::learned::Cached::new();
    MAP.get(|| {
        #[derive(serde::Deserialize)]
        struct Hero {
            id: i64,
            #[serde(default)]
            affinity: Option<String>,
        }
        #[derive(serde::Deserialize)]
        struct File {
            heroes: Vec<Hero>,
        }
        let f: File = serde_json::from_str(crate::learned::heroes_json())
            .expect("docs/reference/data/hero-affinities.json matches the hero schema");
        f.heroes.into_iter().filter_map(|h| h.affinity.map(|a| (h.id, a))).collect()
    })
}

/// [`affinities`] for the UI: every base type, and a variant only where it
/// differs from its base, which [`affinity_of`] falls back to.
pub(crate) fn affinity_table() -> std::collections::BTreeMap<i64, String> {
    let map = affinities();
    let kit = &surface().battle.skill_kit;
    map.iter()
        .filter(|(id, a)| {
            let base = kit.base_type(**id);
            base == **id || map.get(&base) != Some(*a)
        })
        .map(|(id, a)| (*id, a.clone()))
        .collect()
}

/// Affinity is identical across ascension variants, which carry variant ids —
/// fall back to the variant-0 base id like the avatar lookup does.
fn affinity_of(type_id: i64) -> Option<String> {
    let map = affinities();
    map.get(&type_id).or_else(|| map.get(&surface().battle.skill_kit.base_type(type_id))).cloned()
}

/// The `HeroAvatars/` sprite a champion is DRAWN from, where the corpus says
/// it is not her own id (Bystophus 980 → `21110`, a campaign-boss id — see the
/// SSOT `heroType._visualComment`). None for every champion whose sprite IS
/// her id, which is what the icon route assumes anyway. Variants fold onto
/// the base id like the affinity lookup does.
pub(crate) fn hero_avatar_name(type_id: i64) -> Option<String> {
    static MAP: OnceLock<std::collections::HashMap<i64, String>> = OnceLock::new();
    let map = MAP.get_or_init(|| {
        #[derive(serde::Deserialize)]
        struct Hero {
            id: i64,
            #[serde(default)]
            avatar: Option<String>,
        }
        #[derive(serde::Deserialize)]
        struct File {
            heroes: Vec<Hero>,
        }
        let f: File = serde_json::from_str(HEROES_JSON)
            .expect("docs/reference/data/hero-affinities.json matches the hero schema");
        f.heroes.into_iter().filter_map(|h| h.avatar.map(|a| (h.id, a))).collect()
    });
    map.get(&type_id).or_else(|| map.get(&surface().battle.skill_kit.base_type(type_id))).cloned()
}

fn mitigation() -> combat::Mitigation {
    let c = &surface().battle.combat;
    combat::Mitigation {
        max: c.ehp_max_mitigation,
        factor: c.ehp_def_exp_factor,
        divisor: c.ehp_def_exp_divisor,
        variance: c.damage_variance,
        // The BASE curve carries no cap — callers set it per TARGET, since
        // the cap is the target's own passive and every target in a fight can
        // differ (`max_hp_cap_for_type`). A caller that does not set it gets
        // the uncapped ceiling, which is the safe side to err on.
        max_hp_damage_cap: None,
        max_hp_damage_cap_flat: None,
        max_hp_damage_cap_initial: None,
    }
}

/// The usable HP ceiling: Health less what was destroyed, never below
/// current HP (never below 1). The game's own displayed max, and the measure
/// by which the boss is the enemy with the most HP (TS `effectiveMaxHp`).
pub(crate) fn effective_max_hp(u: &UnitView) -> f64 {
    let health = u.stats.get(&surface().battle.stat_roles.max_hp).copied().unwrap_or(0.0);
    (health - u.destroyed_hp).max(u.hp).max(1.0)
}

/// Snapshot unit → evaluation context. Stat lookups go through the SSOT's
/// `battle.statRoles`, buff/debuff counts through `battle.effectCategories`.
fn unit_ctx(u: &UnitView) -> combat::UnitCtx {
    let b = &surface().battle;
    let r = &b.stat_roles;
    let stat = |name: &String| u.stats.get(name).copied().unwrap_or(0.0);
    let base = |name: &String| u.base_stats.get(name).copied().unwrap_or(0.0);
    let cat_count =
        |cat: &String| u.effects.iter().filter(|e| e.category.as_ref() == Some(cat)).count() as f64;
    combat::UnitCtx {
        attack: stat(&r.attack),
        defence: stat(&r.defence),
        // Effective ceiling: Destroy-Max-HP shrinks what TRG_HP/OWN_HP-style
        // formulas scale from (clamped so it never dips below current HP).
        max_hp: effective_max_hp(u),
        cur_hp: u.hp,
        speed: stat(&r.speed),
        accuracy: stat(&r.accuracy),
        resistance: stat(&r.resistance),
        base_attack: base(&r.attack),
        base_defence: base(&r.defence),
        base_max_hp: base(&r.max_hp),
        // A crit PROBABILITY cannot exceed certainty — that is the whole
        // claim, and it stands on its own feet. NOT a pre-debuff clamp (that
        // rule was retracted) and no longer "like the display",
        // which now shows the engine's raw number, overcap and all. 1.0 here
        // means "always crits" → the pipeline floors at the crit value.
        crit_chance: stat(&r.crit_chance).min(b.combat.crit_chance_cap),
        crit_damage: stat(&r.crit_damage),
        ignore_defence: stat(&r.ignore_defence),
        stamina: u.turn_meter,
        buff_count: cat_count(&b.effect_categories.buff),
        debuff_count: cat_count(&b.effect_categories.debuff),
        level: u.level as f64,
        // Unknown from the snapshot — boss/minion-gated formula branches
        // honestly report as situational instead of picking a side.
        is_boss: None,
        is_minion: None,
        affinity: affinity_of(u.type_id),
        double_ascend: u.ascension as f64,
        // Live snapshots don't value shields yet (StatImpactByEffects, C5) —
        // unknown keeps shield-scaled formulas honestly situational.
        shield_frac: None,
        shield_flat: None,
        // Live engine stats already INCLUDE live buffs — the Scenario
        // multipliers are an optimizer-probe concept only.
        stat_mults: None,
        grant_points: None,
        // The unit's live effect list by KindId (`icon` IS the KindId; older
        // recordings only carry the family `kind`, which still matches for
        // the on/off kinds a condition names — Stun, Freeze, Sleep …).
        effects: Some(
            u.effects.iter().filter_map(|e| e.icon.clone().or_else(|| e.kind.clone())).collect(),
        ),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillDamage {
    pub skill_type_id: i64,
    pub skill_name: Option<String>,
    pub book_multiplier: f64,
    /// One estimate per requested target, in input order.
    pub per_target: Vec<combat::SkillEstimate>,
    /// The game's own answer as a MOVE-LIST ROW per target — the cast as the
    /// list would show it — where a shadow ran it; absent on a formula
    /// estimate. A skill that hits the whole side answers every target with
    /// the same row.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rows: Option<Vec<Option<crate::HistoryEntry>>>,
}

/// Damage estimates for every corpus-known damaging skill of `attacker`
/// against each unit in `targets`. `alive_allies` / `dead_allies` /
/// `alive_enemies` are counted from the attacker's side of the board.
/// Off the IPC thread: this walks every damaging skill against every target,
/// and a sync command would hold the one synchronous-command thread for the
/// whole scan — stalling the `storeGet` a page mount is waiting on behind it.
#[tauri::command]
pub async fn damage_estimates(
    attacker: UnitView,
    targets: Vec<UnitView>,
    alive_allies: f64,
    dead_allies: f64,
    alive_enemies: f64,
) -> Result<Vec<SkillDamage>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        damage_estimates_blocking(attacker, targets, alive_allies, dead_allies, alive_enemies)
    })
    .await
    .map_err(appconfig::internal)
}

fn damage_estimates_blocking(
    attacker: UnitView,
    targets: Vec<UnitView>,
    alive_allies: f64,
    dead_allies: f64,
    alive_enemies: f64,
) -> Vec<SkillDamage> {
    let vocab = &surface().battle.formula;
    let battle = combat::BattleCtx {
        alive_allies,
        dead_allies,
        alive_enemies,
        max_stamina: surface().battle.combat.turn_meter_max,
        // The battle-so-far counters and the PvP / default-skill flags are
        // not read off the live board yet (C3): zero / unknown, the floor.
        ..Default::default()
    };
    let atk_ctx = unit_ctx(&attacker);
    let target_ctxs: Vec<combat::UnitCtx> = targets.iter().map(unit_ctx).collect();
    // Each target brings its OWN max-HP damage cap: the snapshot names its
    // hero type, and the corpus says which "Almighty …" passive that exact
    // difficulty variant carries (docs/reference/data/max-hp-damage-caps.md).
    // A target with none — every wave champion, an easier boss tier — keeps
    // the uncapped reading, which is the honest answer there rather than a
    // guess. One Mitigation per target, since the cap rides on it.
    let mits: Vec<combat::Mitigation> = targets
        .iter()
        .map(|t| {
            // ONE corpus lookup for the absolute cap AND where it binds; the
            // two must agree about this hero, and asking twice would let them
            // drift.
            let flat = max_hp_cap_flat_for_type(t.type_id, Some(t.level as f64));
            combat::Mitigation {
                max_hp_damage_cap: max_hp_cap_for_type(t.type_id),
                // The absolute shape (Demon Lord, Chimera) reads the target's
                // LEVEL, which the snapshot states — that is what the Chimera's
                // passive branches on, and it is the difficulty tier by another
                // name (level 100/150/200/250/280/300 = Easy…Ultra-Nightmare).
                // The Chimera's binds the INITIAL formula value and the Demon
                // Lords' the finished hit, so the same number goes to a different
                // field depending on which passive states it.
                max_hp_damage_cap_flat: flat.filter(|&(_, init)| !init).map(|(cap, _)| cap),
                max_hp_damage_cap_initial: flat.filter(|&(_, init)| init).map(|(cap, _)| cap),
                ..mitigation()
            }
        })
        .collect();

    // The attacker's granted amplifiers (masteries, set skills, relic bonuses,
    // blessings — every snapshot lists them per unit). `copies` doubles as the
    // set-piece count (`sameSkillCount`).
    let mut copies = std::collections::HashMap::new();
    for s in &attacker.skills {
        *copies.entry(s.type_id).or_insert(0.0) += 1.0;
    }

    let mut out = Vec::new();
    for skill in &attacker.skills {
        let Some(def) = corpus().by_id.get(&skill.type_id) else {
            continue;
        };
        if !def.effects.iter().any(|e| e.kind == vocab.damage_kind) {
            continue;
        }
        let grants: Vec<combat::damage::Grant<'_>> = attacker
            .skills
            .iter()
            .filter(|s| s.type_id != skill.type_id)
            .filter_map(|s| {
                corpus().by_id.get(&s.type_id).map(|g| combat::damage::Grant {
                    skill: g,
                    level: s.level as f64,
                    copies: copies.get(&s.type_id).copied().unwrap_or(1.0),
                })
            })
            .collect();
        let per_target: Vec<combat::SkillEstimate> = target_ctxs
            .iter()
            .zip(mits.iter())
            .map(|(t, mit)| {
                combat::damage::estimate_skill_with_grants(
                    def,
                    vocab,
                    *mit,
                    &atk_ctx,
                    t,
                    &battle,
                    skill.level,
                    &grants,
                )
            })
            .collect();
        let book_multiplier = per_target.first().map_or(1.0, |e| e.book_multiplier);
        out.push(SkillDamage {
            skill_type_id: skill.type_id,
            skill_name: gamelink::names::skill(skill.type_id).or_else(|| def.name.clone()),
            book_multiplier,
            per_target,
            rows: None,
        });
    }
    out
}

/// Distinct effect kinds across the corpus — feeds the plan editor's effect
/// picker offline. Engine `KindId` strings, the same vocabulary snapshot
/// effects carry in `effects[].kind`, so conditions match live data 1:1.
#[tauri::command]
pub fn effect_kinds() -> Vec<String> {
    let mut kinds: Vec<String> = corpus()
        .by_id
        .values()
        .flat_map(|s| s.effects.iter().map(|e| e.kind.clone()))
        .collect::<std::collections::HashSet<_>>()
        .into_iter()
        .collect();
    kinds.sort();
    kinds
}

#[derive(Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeroRow {
    pub id: i64,
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub short_name: Option<String>,
    #[serde(default)]
    pub affinity: Option<String>,
    #[serde(default)]
    pub faction: Option<String>,
    #[serde(default)]
    pub rarity: Option<String>,
    /// Her ROLE — the game's own word for a champion's type: Attack,
    /// Defense, Health or Support (corpus `role`, SSOT `heroType.roleField`).
    #[serde(default)]
    pub role: Option<String>,
    /// The type's own level-1 sheet. NOT sent with a search — a champion
    /// picker wants names, and a full roster of these is payload nobody reads;
    /// `hero_stats` serves them for the few types that need numbers.
    #[serde(default, skip_serializing)]
    pub stats: Option<HeroBaseStats>,
    /// Her aura. Same reasoning as `stats` — it rides `hero_stats`.
    #[serde(default, skip_serializing)]
    pub aura: Vec<LeaderAura>,
    /// A BOSS champion type. Same reasoning as `stats` — it rides `hero_stats`.
    #[serde(default, skip_serializing)]
    pub boss: bool,
    /// The type's own kit skill ids (corpus `kit`) — read here only to find
    /// her max-HP-damage cap passive; never serialized to the UI.
    #[serde(default, skip_serializing)]
    pub kit: Option<Vec<i64>>,
    /// The champion's OTHER bodies, where she has any: `stats` above is the
    /// first form's alone. A boss that swaps mid-fight carries one entry per
    /// further form, each with its own sheet and affinity (the Chimera's Ram,
    /// Lion and Viper). Rides `hero_stats`, never a search row.
    #[serde(default, skip_serializing)]
    pub forms: Vec<HeroFormRow>,
    /// Her most ascended type id — the corpus lists every ascension as its
    /// own type, and a search row is her base one. Set on every row of her
    /// kind from the variants (`hero_rows`): the ONE reading of her top
    /// variant inside the corpus (`hero_stats` reads it too); the type's own
    /// id where she has none.
    #[serde(default)]
    pub top_type_id: i64,
    /// A champion an account can own: she stands in one of the game's
    /// factions (corpus `factions`) and no form of her carries boss data.
    /// Stage bosses, minions and the campaign's stand-ins fail one of the
    /// two. NOT whether she ascends: a Common has no ascension, one type id
    /// only. Set on the base row alone.
    #[serde(default)]
    pub collectible: bool,
}

/// One further BODY of a champion who has several — its own sheet, and its
/// own affinity where the form changes it.
#[derive(Clone, serde::Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HeroFormRow {
    #[serde(default)]
    pub affinity: Option<String>,
    /// The form's own role — a Mythical's second body can differ from her first.
    #[serde(default)]
    pub role: Option<String>,
    pub stats: HeroBaseStats,
}

/// What `hero_stats` answers per champion type: her base sheet, and whether
/// she is a boss — a stage's boss-only tuning rows apply to exactly those.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HeroTypeSheet {
    #[serde(flatten)]
    pub stats: HeroBaseStats,
    pub boss: bool,
    /// Her AURA, when she has one. Rides here rather than on the search row
    /// for the same reason the sheet does: a picker wants names, and only the
    /// few types in a fight need this. A stage's LEADER grants it to her whole
    /// team, which is the missing term in an enemy's HP (BACKLOG C15).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub aura: Vec<LeaderAura>,
    /// Her OTHER bodies, where she has any — the sheet above is the first
    /// form's. A card per form is what a boss that swaps between them needs.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub forms: Vec<HeroFormRow>,
    /// The fraction of her OWN max HP this champion clamps max-HP-scaled
    /// damage to — her "Almighty …" cap passive, matched from her kit against
    /// the SSOT's `maxHpDamageCapSkills`. `None` = she carries none, so such
    /// damage lands in full (32 bosses are genuinely uncapped). Lets the
    /// Enemy card fill the EXACT value for a picked stage instead of the
    /// kind default. See docs/reference/data/max-hp-damage-caps.md.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_hp_cap: Option<f64>,
    /// The ABSOLUTE clamp in HP, when her cap passive states one instead of a
    /// fraction — the Demon Lord's flat 75,000, the Chimera's level-banded
    /// 100,000–200,000. Mutually exclusive with `max_hp_cap`: a passive
    /// clamps in one unit or the other, never both.
    ///
    /// The BANDS, not one number: a level-banded cap needs the target's
    /// level, and `hero_stats` is keyed by type id alone (its cache must not
    /// depend on which fight is being asked about). `[maxLevel, cap]` pairs
    /// lowest-first — the caller picks the first band whose `maxLevel` is at
    /// least the level it knows, and falls back to the LAST band for a level
    /// past the ladder's top. A flat cap is the single band whose `maxLevel`
    /// covers every level, so one shape serves both without a second field.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_hp_cap_flat: Option<Vec<(f64, f64)>>,
    /// Whether that flat cap clamps the INITIAL formula value rather than the
    /// finished hit — true only for the Chimera (SSOT `capsInitialDamage`,
    /// the one family whose description says "Initial incoming damage").
    /// The Demon Lords share the flat shape but clamp the finished hit, so
    /// the shape alone does not tell the caller which ordering to apply.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub max_hp_cap_flat_is_initial: bool,
    /// The ascension Max level and ascension raises her to: her top variant
    /// in the corpus (`top_variant`), which is what the run scores — 0 for a
    /// Common that has no ascension variant at all.
    pub top_ascension: i64,
}

/// One stat a champion's aura boosts. `absolute` false means `amount` is a
/// FRACTION of the recipient's base stat, and the engine SUMS it with every
/// other percent source rather than multiplying (measured live).
/// `area`/`element`/`faction` are the scope — null meaning unconditional, and
/// 2098 of the corpus's 4602 entries carry one, so they cannot be ignored.
#[derive(Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LeaderAura {
    pub stat: String,
    #[serde(default)]
    pub absolute: bool,
    pub amount: f64,
    #[serde(default)]
    pub area: Option<String>,
    #[serde(default)]
    pub element: Option<String>,
    #[serde(default)]
    pub faction: Option<String>,
}

/// A champion TYPE's base sheet — the numbers every champion of that type
/// starts from, before level and rank scale them (`hero-stat-scale.json`) and
/// before a stage tunes them. Health is the FIFTEENTH the game stores.
#[derive(Clone, Copy, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeroBaseStats {
    pub hp: f64,
    pub atk: f64,
    pub def: f64,
    pub spd: f64,
    pub res: f64,
    pub acc: f64,
    pub crit_rate: f64,
    pub crit_dmg: f64,
}

/// A champion type's max-HP-damage cap: the fraction her own "Almighty …"
/// passive clamps such damage to, found by intersecting her kit with the
/// SSOT's cap-passive table. `None` when she carries none — the honest
/// reading for the 32 bosses that genuinely do not cap, and for every
/// non-boss champion.
///
/// The corpus carries no boss with two DIFFERENT cap values (checked over all
/// 1,052 boss records); should a patch introduce one, the
/// strictest wins, which keeps the estimate a ceiling.
fn max_hp_cap_of(h: &HeroRow) -> Option<f64> {
    let table = &surface().battle.combat.max_hp_damage_cap_skills;
    h.kit
        .as_ref()?
        .iter()
        .filter_map(|id| table.get(&id.to_string()).copied())
        .min_by(|a, b| a.total_cmp(b))
}

/// A champion type's ABSOLUTE max-HP-damage cap in HP, for a target at
/// `level` — the second cap shape (SSOT `_maxHpDamageCapFlatComment`): the
/// Demon Lord's flat 75,000, the Chimera's level-banded 100,000–200,000.
/// `None` when she carries no flat cap passive, which is every champion the
/// fractional table already answers for and every champion that does not cap
/// at all.
///
/// Answered as `[maxLevel, cap]` BANDS rather than one number, because the
/// caller — not this lookup — knows the target's level; see
/// [`HeroTypeSheet::max_hp_cap_flat`]. A flat cap comes back as one band
/// covering every level.
///
/// The strictest wins when a kit somehow carries two, the same rule and for
/// the same reason as the fractional lookup: it keeps the estimate a ceiling.
/// The Chimera's four heads are exactly this case — one hero row carries all
/// four passives, and they state the same ladder.
fn max_hp_cap_flat_of(h: &HeroRow) -> Option<Vec<(f64, f64)>> {
    let table = &surface().battle.combat.max_hp_damage_cap_flat_skills;
    let ladders: Vec<&gamelink::surface::FlatMaxHpCap> =
        h.kit.as_ref()?.iter().filter_map(|id| table.get(&id.to_string())).collect();
    if ladders.is_empty() {
        return None;
    }
    // Every level boundary any of them names, so a merged ladder can answer
    // at the strictest cap on every band the game distinguishes.
    let mut bounds: Vec<f64> = ladders
        .iter()
        .flat_map(|l| {
            if l.flat.is_some() {
                vec![f64::INFINITY]
            } else {
                l.by_level.iter().map(|&(lvl, _)| lvl).collect()
            }
        })
        .collect();
    bounds.sort_by(|a, b| a.total_cmp(b));
    bounds.dedup();
    let merged: Vec<(f64, f64)> = bounds
        .iter()
        .filter_map(|&lvl| {
            ladders
                .iter()
                .filter_map(|l| l.at_level(Some(lvl)))
                .min_by(|a, b| a.total_cmp(b))
                .map(|cap| (lvl, cap))
        })
        .collect();
    (!merged.is_empty()).then_some(merged)
}

/// The corpus row for a hero type id, falling back to the variant-0 base id
/// the way the affinity and avatar lookups do (ascension variants carry their
/// own ids but share the type's identity).
pub(crate) fn hero_row_of(type_id: i64) -> Option<&'static HeroRow> {
    let rows = hero_rows();
    rows.iter().find(|h| h.id == type_id).or_else(|| {
        let base = surface().battle.skill_kit.base_type(type_id);
        rows.iter().find(|h| h.id == base)
    })
}

/// Whether a hero row's flat cap clamps the INITIAL formula value rather than
/// the finished hit — true only for the Chimera, the one passive family whose
/// description says "Initial incoming damage" (SSOT `capsInitialDamage`;
/// measured live). The Demon Lords share the flat SHAPE but not
/// this ordering, so the shape alone is not the tell.
///
/// Read off the SAME row the bands come from, so the number and where it
/// binds can never disagree about one hero.
fn max_hp_cap_flat_is_initial_of(h: &HeroRow) -> bool {
    let table = &surface().battle.combat.max_hp_damage_cap_flat_skills;
    h.kit.as_ref().is_some_and(|kit| {
        kit.iter().any(|id| table.get(&id.to_string()).is_some_and(|c| c.caps_initial_damage))
    })
}

/// The flat cap a hero ROW states at `level`, resolved off its merged ladder.
fn max_hp_cap_flat_at(h: &HeroRow, level: Option<f64>) -> Option<f64> {
    let bands = max_hp_cap_flat_of(h)?;
    // The merged ladder answers by the same rule the SSOT states: the first
    // band that covers this level, else the top band.
    let last = bands.last().map(|&(_, cap)| cap);
    match level {
        Some(level) => bands.iter().find(|&&(max, _)| level <= max).map(|&(_, cap)| cap).or(last),
        // No level: the strictest band, so an unidentified tier is a floor
        // rather than damage the fight may not pay.
        None => bands
            .iter()
            .map(|&(_, cap)| cap)
            .fold(None, |at: Option<f64>, cap| Some(at.map_or(cap, |a: f64| a.min(cap)))),
    }
}

/// The ABSOLUTE max-HP-damage cap a hero type carries at `level`, in HP, and
/// WHERE it binds — the companion to [`max_hp_cap_for_type`] for the second
/// cap shape. Same exact-variant rule and for the same reason: the Chimera's
/// cap is a property of the tier being fought, and the level the caller
/// passes is what the passive itself branches on.
///
/// ONE lookup for one fact. The caller needs both halves, and asking twice
/// would let a second corpus scan answer differently — the flag is meaningless
/// without a cap anyway. `None` when she carries no flat cap passive.
pub(crate) fn max_hp_cap_flat_for_type(type_id: i64, level: Option<f64>) -> Option<(f64, bool)> {
    let h = hero_rows().iter().find(|h| h.id == type_id)?;
    Some((max_hp_cap_flat_at(h, level)?, max_hp_cap_flat_is_initial_of(h)))
}

/// Whether a hero TYPE is a boss (`BossData` in static data — the only
/// reliable signal, per the hero corpus note).
pub(crate) fn is_boss_type(type_id: i64) -> bool {
    hero_row_of(type_id).is_some_and(|h| h.boss)
}

/// The max-HP-damage cap a hero type carries, for a LIVE target whose type id
/// the snapshot names. Exact per difficulty variant, so it resolves the real
/// Klyssus rather than "a boss" — no variant-0 fallback for this one, because
/// the cap is precisely what differs between the variants (22100 caps
/// nothing, 22106 caps at 10%).
pub(crate) fn max_hp_cap_for_type(type_id: i64) -> Option<f64> {
    hero_rows().iter().find(|h| h.id == type_id).and_then(max_hp_cap_of)
}

/// `level:grade` → the multiplier that turns a type's base sheet into her
/// real one (`hero-stat-scale.json`, measured from the game).
fn hero_scale() -> &'static std::collections::HashMap<String, f64> {
    static MAP: OnceLock<std::collections::HashMap<String, f64>> = OnceLock::new();
    MAP.get_or_init(|| {
        #[derive(serde::Deserialize)]
        struct File {
            scale: std::collections::HashMap<String, f64>,
        }
        serde_json::from_str::<File>(include_str!(concat!(
            env!("OUT_DIR"),
            "/hero-stat-scale.json"
        )))
        .expect("docs/reference/data/hero-stat-scale.json matches its schema")
        .scale
    })
}

/// A champion TYPE's sheet at `level` / `grade` in solver axes
/// (`pool::type_sheet_at`). Form 2 is a Mythical's second body. None for an
/// unknown type or a (level, grade) the table never measured. The twin of the
/// UI's `heroSheetAt` (stage champions), pinned by the shared fixture.
#[cfg(test)]
pub(crate) fn hero_sheet_at(type_id: i64, form: u32, level: i64, grade: i64) -> Option<[f64; 8]> {
    sheet_with(type_id, form, *hero_scale().get(&format!("{level}:{grade}"))?)
}

/// `hero_sheet_at` for ANY level of a grade, the table's holes included: an
/// owned champion may stand at a level no stage uses (rank 6 below level 20).
/// Within one grade the game multiplies by one constant per level, so the
/// table's measured entries of that grade give every other level exactly
/// (`pool::scale_by_law`). For a champion the user raises by hand; a stage
/// champion keeps the UI's exact `heroSheetAt`.
pub(crate) fn hero_sheet_at_any_level(
    type_id: i64,
    form: u32,
    level: i64,
    grade: i64,
) -> Option<[f64; 8]> {
    sheet_with(type_id, form, optimizer::pool::scale_by_law(hero_scale(), level, grade)?)
}

fn sheet_with(type_id: i64, form: u32, m: f64) -> Option<[f64; 8]> {
    let h = hero_rows().iter().find(|h| h.id == type_id)?;
    let s = if form >= 2 { h.forms.first()?.stats } else { h.stats? };
    Some(optimizer::pool::type_sheet_at(
        [s.hp, s.atk, s.def, s.spd, s.res, s.acc, s.crit_rate, s.crit_dmg],
        m,
        surface().static_data.hero_type.hp_unit,
    ))
}

/// Her top ascension variant in the hero corpus (`pool::top_variant`).
#[cfg(test)]
pub(crate) fn top_variant(type_id: i64, divisor: i64) -> i64 {
    optimizer::pool::top_variant(hero_rows().iter().map(|h| h.id), type_id, divisor)
}

pub(crate) fn hero_rows() -> &'static Vec<HeroRow> {
    static ROWS: crate::learned::Cached<Vec<HeroRow>> = crate::learned::Cached::new();
    ROWS.get(|| {
        #[derive(serde::Deserialize)]
        struct File {
            heroes: Vec<HeroRow>,
        }
        let f: File = serde_json::from_str(crate::learned::heroes_json())
            .expect("docs/reference/data/hero-affinities.json matches the hero schema");
        // The dump keeps the game's wrap marker inside names ("Archmage●Hellmut");
        // cleaned here, where the corpus is read, so no surface ever shows it.
        let clean = |n: Option<String>| n.map(|n| autopilot::battle::clean_name(&n));
        let mut rows: Vec<HeroRow> = f
            .heroes
            .into_iter()
            .map(|h| HeroRow { name: clean(h.name), short_name: clean(h.short_name), ..h })
            .collect();
        // Per kind: her top variant, and whether any form is a boss.
        let kit = &surface().battle.skill_kit;
        let mut kinds = std::collections::HashMap::<i64, (i64, bool)>::new();
        for h in &rows {
            let k = kinds.entry(kit.base_type(h.id)).or_insert((h.id, false));
            k.0 = k.0.max(h.id);
            k.1 |= h.boss;
        }
        let factions = faction_corpus();
        for h in &mut rows {
            let base = kit.base_type(h.id);
            let (top, boss) = kinds[&base];
            h.top_type_id = top;
            h.collectible = h.id == base
                && !boss
                && h.faction.as_ref().is_some_and(|f| factions.contains_key(f));
        }
        rows
    })
}

/// Faction enum name → the game's display name in the CLIENT's language: the
/// game-names store's text (SSOT `artifacts.factionNameKeys`) over the
/// corpus's English. The UI never derives display text from enum identifiers.
#[tauri::command]
pub fn faction_labels() -> std::collections::HashMap<String, String> {
    faction_corpus()
        .iter()
        .map(|(k, v)| {
            let local = faction_name_key(k).and_then(|key| gamelink::names::text(&key));
            (k.clone(), local.unwrap_or_else(|| v.clone()))
        })
        .collect()
}

/// The l10n key the game names faction `faction` by (SSOT
/// `artifacts.factionNameKeys`, its first template); None where the SSOT
/// has none. The game-names store reads these, and the labels look them up.
pub(crate) fn faction_name_key(faction: &str) -> Option<String> {
    surface().artifacts.faction_name_keys.first().map(|t| t.replace("{faction}", faction))
}

/// Faction enum name → its English display name (corpus `factions`, captured
/// through the game's own Localizer at dump time) — the fallback, and the
/// list of factions an account can own.
pub(crate) fn faction_corpus() -> &'static std::collections::HashMap<String, String> {
    static MAP: OnceLock<std::collections::HashMap<String, String>> = OnceLock::new();
    MAP.get_or_init(|| {
        #[derive(serde::Deserialize)]
        struct File {
            #[serde(default)]
            factions: std::collections::HashMap<String, String>,
        }
        serde_json::from_str::<File>(HEROES_JSON).map(|f| f.factions).unwrap_or_default()
    })
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KitSkill {
    pub type_id: i64,
    pub name: Option<String>,
    pub cooldown: i64,
    /// Metamorph form the skill belongs to: 1 = the base kit, 2 = a
    /// Mythical's second form (ids wear `metamorphFormDigit`).
    pub form: u8,
    /// Which side this skill must be aimed at ("enemy" / "ally" / "deadAlly"
    /// / "anyAlly" / "selfcast"). The cast API takes a target hero id, and an illegal
    /// side makes the battle engine throw — so plans pick their default
    /// target from this.
    pub side: combat::vocab::TargetSide,
    /// This skill refuses its OWN caster (Ally Protection, the HP swaps) —
    /// an axis of its own, so an ally skill can be self-excluded whether it
    /// wants the living or the fallen.
    pub excludes_self: bool,
    /// Veil does not hide a target from this skill (Senobu's A1).
    pub sees_veil: bool,
    /// A passive: it acts on its own and is never cast, so it carries no
    /// cooldown and a plan can never name it. Only ever true when the caller
    /// asked for passives.
    pub passive: bool,
    /// Casting this changes the champion's form — a Mythical's only way into
    /// her `form: 2` kit. Stated per skill because the
    /// slot varies.
    pub metamorph: bool,
    /// The skill does something to the unit it is aimed at. False: it does
    /// the same whatever it is aimed at (an area hit, a team buff), so trying
    /// it on one target answers for all (BEST, `src/bestMove.ts`).
    pub aimed: bool,
    /// The BODY this skill belongs to, for a boss that swaps between several
    /// mid-fight — the Chimera's Ultimate / Ram / Lion / Viper, named as the
    /// game names them. `None` for every ordinary champion, who has one body.
    ///
    /// Deliberately NOT `form` above: that is the Mythical two-kit axis and
    /// it drives A-numbering. These are four separate kits of unequal length
    /// (Lion has six skills where the others have seven), so they are a
    /// grouping, never a positional twin.
    pub body: Option<String>,
}

/// Does this kit belong to a champion who swaps BODIES mid-fight?
///
/// The test is the shared skill KEY, never a bare leading digit: a plain
/// champion whose kit reaches slot 10 also produces an id one digit longer
/// (Fyro 22140 slot 10 = 2214010) and would read as "body 2". It is a
/// multi-body kit only when several leading digits sit over ONE key — 168
/// corpus rows qualify, all Chimera, and no Fyro row does.
///
/// ONE definition, because two surfaces ask it: `hero_kit` names each skill's
/// body, and `hero_stats` decides whether the extra FORMS the corpus carries
/// are bodies at all. They are not always — a Mythical's second form rides
/// the `metamorphFormDigit` axis and the dump records it under `forms` too
/// (245 rows), so a sheet-only test would draw "Ram" on Alaz the Sunbearer.
pub(crate) fn kit_swaps_bodies(ids: impl IntoIterator<Item = i64>) -> bool {
    let kk = &surface().battle.skill_kit;
    let mut bodies = std::collections::BTreeSet::new();
    let mut keys = std::collections::BTreeSet::new();
    for id in ids {
        let body = id / kk.chimera_form_id_factor;
        if body > 0 {
            bodies.insert(body);
            keys.insert((id % kk.chimera_form_id_factor) / kk.skill_id_divisor);
        }
    }
    bodies.len() > 1 && keys.len() == 1
}

/// Tells the board reader where a Mythical's other body is
/// (`autopilot::board_value::set_other_body`): the cooldown skills of the
/// metamorph form a unit's live kit is NOT in, from the corpus, each
/// champion read once.
pub(crate) fn install_other_body() {
    use std::collections::HashMap;
    use std::sync::Mutex;
    let bodies: Mutex<HashMap<i64, Option<[Vec<i64>; 2]>>> = Mutex::default();
    autopilot::board_value::set_other_body(Box::new(move |type_id, kit| {
        // A cache: a panic that poisoned it left nothing half-written worth
        // refusing, so every later board read goes on rather than panicking.
        let mut bodies = bodies.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        let forms = bodies.entry(type_id).or_insert_with(|| {
            let mut forms: [Vec<i64>; 2] = Default::default();
            let all = optimizer::pool::kit_with_forms(
                corpus(),
                crate::optimizer_cmd::game_rules(),
                type_id,
            );
            for (form, _, s) in all {
                if s.active && s.cooldown > 0 && (1..=2).contains(&form) {
                    forms[form as usize - 1].push(s.id);
                }
            }
            (!forms[1].is_empty()).then_some(forms)
        });
        let [one, two] = forms.as_ref()?;
        if kit.iter().any(|id| two.contains(id)) {
            Some(one.len())
        } else if kit.iter().any(|id| one.contains(id)) {
            Some(two.len())
        } else {
            None
        }
    }));
}

/// A hero's castable kit from the corpus, offline — the optimizer's own
/// resolver (`kit_with_forms`: the game's exact per-variant kit, hidden
/// helpers dropped, both Mythical forms), actives only, in kit order. Lets a
/// plan be authored for ANY champion without a fight first; the runner maps
/// a skill to the live kit by type id at cast time.
///
/// `with_passives` additionally returns the champion's PASSIVES — what she
/// does without being told to, which is most of what a boss fight turns on.
/// A plan cannot script a passive, so plan authoring leaves it off and gets
/// the actives-only list it has always had; a kit shown for READING (the
/// stage picker's hover) asks for both.
///
/// What that filters out is PLUMBING, not mechanics — and the corpus's own
/// `visible` flag is the wrong axis for it. Half the Almighty passives a
/// dungeon boss carries are flagged invisible while stating a real rule
/// (`Almighty Tolerance` cuts poison damage by 90%, `Grim Fortitude` cuts
/// Smite by 70%), and those are exactly what a DoT team is planned against.
/// The engine's own internals are told apart by their TEXT instead: the game
/// bakes `Skill {id} name` / `Skill {id} description` into an entry it never
/// draws (Akumori 266406, the hidden twin of the visible 266405), the same
/// untranslated-key tell that marks a nameless champion.
#[tauri::command]
pub async fn hero_kit(type_id: i64, with_passives: Option<bool>) -> Vec<KitSkill> {
    let vocab = &surface().battle.formula;
    let l10n = &surface().static_data.localization;
    let passives = with_passives.unwrap_or(false);
    // The baked placeholder matched by SHAPE, not by this skill's own id: a
    // hidden entry usually quotes SOMEONE ELSE's id (Akumori's 266406 reads
    // "Skill 7000003 description", and 540 of the corpus's 850 placeholders
    // point at an id that is not their own), so substituting `s.id` would
    // recognise barely a third of them.
    let is_baked = |text: &str, format: &str| {
        let (head, tail) = match format.split_once("{id}") {
            Some(parts) => parts,
            // A format with no `{id}` is a literal — compare it as one.
            None => return text == format,
        };
        let t = text.trim();
        t.strip_prefix(head)
            .and_then(|rest| rest.strip_suffix(tail))
            .is_some_and(|id| !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()))
    };
    // A skill worth showing: it says something the game itself would say.
    // Both halves must speak — a placeholder twin can carry the REAL name of
    // the skill it shadows (266406 is "Shroud of the Shogun [P]" too) and
    // gives itself away only in the description.
    let speaks = |s: &combat::SkillDef| {
        s.name.as_deref().is_some_and(|n| !is_baked(n, &l10n.placeholder_skill_name))
            && s.description
                .as_deref()
                .is_some_and(|d| !is_baked(d, &l10n.placeholder_skill_description))
    };
    let kit = if passives {
        optimizer::pool::kit_with_forms_all(corpus(), crate::optimizer_cmd::game_rules(), type_id)
    } else {
        optimizer::pool::kit_with_forms(corpus(), crate::optimizer_cmd::game_rules(), type_id)
    };
    // THE TEXT TEST GUARDS EVERY HIDDEN ENTRY, active ones included. `..._all`
    // keeps what the game flags invisible, and on 337 champions those hidden
    // entries are ACTIVES — the counterattack triggers named "Skill 230805
    // name" that the `visible` filter was added to hide in the first place.
    // A rule that let every active through unguarded
    // put them straight back onto the picker's hover, verbatim.
    //
    // A VISIBLE entry is the game's own listing and is never second-guessed:
    // 111 champions the dump's language pack never localized carry visible
    // actives whose names are placeholders too, and dropping those would empty
    // the hover for exactly the bosses it was built for.
    let shown: Vec<_> = kit
        .into_iter()
        .filter(|(_, _, s)| if s.visible { s.active || passives } else { passives && speaks(s) })
        .collect();
    // Which BODY each skill belongs to, for a boss that swaps between several.
    let kk = &surface().battle.skill_kit;
    let multi_body = kit_swaps_bodies(shown.iter().map(|(_, _, s)| s.id));
    let body_of = |id: i64| -> Option<String> {
        if !multi_body {
            return None;
        }
        let n = id / kk.chimera_form_id_factor;
        // A shared skill (an Almighty passive every body carries) has no body
        // prefix at all, so it belongs to the champion rather than to one of
        // them — and `n` of 0 falls out of the list below on its own.
        kk.chimera_form_names.get(usize::try_from(n).ok()?.checked_sub(1)?).cloned()
    };
    shown
        .into_iter()
        .map(|(form, _, s)| KitSkill {
            type_id: s.id,
            name: gamelink::names::skill(s.id).or_else(|| s.name.clone()),
            cooldown: s.cooldown,
            form: form as u8,
            side: vocab.target_side(s),
            excludes_self: vocab.excludes_producer(s),
            sees_veil: vocab.sees_veil(s),
            passive: !s.active,
            metamorph: vocab.is_metamorph(s),
            aimed: vocab.is_aimed(s),
            body: body_of(s.id),
        })
        .collect()
}

/// A skill's name and description as the corpus has them — for the hover
/// plates of every skill icon the battle board shows: kit skills, and the
/// granted ones (relic, blessing, mastery) a kit lookup never lists.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillText {
    pub name: Option<String>,
    pub description: Option<String>,
    pub cooldown: i64,
    pub targets: Option<String>,
    /// The shown skill a hidden helper's counter belongs to (`counts_for`).
    #[serde(skip_serializing_if = "Option::is_none")]
    pub counts_for: Option<i64>,
}

/// The skill the hero screen shows whose count a hidden helper keeps. Embrys'
/// helper counts the casts of his A3, Falmond's what his passive speaks of. In
/// order: the one a condition of the helper names, the one of the helper's own
/// name, and among the shown skills of its kit block that read a counter the
/// passive, or the only one. None where the data ties it to none.
fn counts_for(skill: &combat::SkillDef) -> Option<i64> {
    if skill.visible {
        return None;
    }
    let names = surface().battle.formula.hero_counter.as_ref()?;
    let keeps = |s: &combat::SkillDef| {
        s.effects.iter().any(|e| e.params.as_ref().is_some_and(|p| !p[&names.container].is_null()))
    };
    if !keeps(skill) {
        return None;
    }
    let by_id = &corpus().by_id;
    let shown = |id: i64| by_id.get(&id).filter(|s| s.visible);
    let conditions = skill.effects.iter().filter_map(|e| e.condition.as_deref());
    for rest in conditions.flat_map(|c| c.split(names.of_skill.as_str()).skip(1)) {
        let end = rest.find(|c: char| !c.is_ascii_digit()).unwrap_or(rest.len());
        if let Some(named) = rest[..end].parse().ok().and_then(shown) {
            return Some(named.id);
        }
    }
    let block = surface().battle.skill_kit.skill_id_divisor;
    let first = skill.id / block * block;
    let siblings: Vec<_> = (first..first + block).filter_map(shown).collect();
    if let Some(twin) = siblings.iter().find(|s| s.name.is_some() && s.name == skill.name) {
        return Some(twin.id);
    }
    let reads = |s: &&combat::SkillDef| {
        keeps(s)
            || s.effects.iter().any(|e| {
                let texts = [e.condition.as_deref(), e.mult.as_deref()];
                texts.into_iter().flatten().any(|t| t.contains(names.read_suffix.as_str()))
            })
    };
    let readers: Vec<_> = siblings.into_iter().filter(reads).collect();
    match readers.iter().find(|s| !s.active) {
        Some(passive) => Some(passive.id),
        None if readers.len() == 1 => Some(readers[0].id),
        None => None,
    }
}

/// Corpus text for the named skill ids, offline; unknown ids are absent.
#[tauri::command]
pub async fn skill_texts(type_ids: Vec<i64>) -> std::collections::HashMap<String, SkillText> {
    let c = corpus();
    type_ids
        .iter()
        .filter_map(|id| {
            c.by_id.get(id).map(|s| {
                (
                    id.to_string(),
                    SkillText {
                        name: gamelink::names::skill(*id).or_else(|| s.name.clone()),
                        description: gamelink::names::skill_text(*id)
                            .or_else(|| s.description.clone()),
                        cooldown: s.cooldown,
                        targets: s.targets.clone(),
                        counts_for: counts_for(s),
                    },
                )
            })
        })
        .collect()
}

/// One unit a champion SUMMONS mid-fight, as the corpus states it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SummonedUnit {
    /// The summoned champion TYPE — a HeroType the corpus knows in full, so
    /// its sheet and kit resolve like any other stage champion's.
    pub type_id: i64,
    /// How many of it can stand at once, where the game caps that.
    pub slots_limit: Option<i64>,
    /// True when the add takes the SUMMONER's level and grade rather than
    /// stating its own — which is how every one of them works today, and what
    /// lets a caller scale the sheet without a fight.
    pub inherits_owner_level: bool,
}

/// What the named champion TYPES bring into a fight that the stage's own
/// line-up never lists: the adds a boss spawns as it fights.
///
/// A stage lists what stands on the board at turn one. Skavag's spiderlings,
/// Iragoth's Eternal Priests and Bommal's Dreadbombs arrive later, so the
/// corpus has no slot for them and the picker had nothing to show — the
/// Spider's Den read as "one Skavag" when it is a Skavag and ten spiderlings.
///
/// The link is STRUCTURED, never parsed out of the description: a skill's
/// effects each carry a `SummonParams` naming the `BaseTypeId` it spawns
/// (SSOT `battle.skillKit._summonComment`). Offline — the shipped corpus
/// already holds it.
#[tauri::command]
pub async fn hero_summons(
    type_ids: Vec<i64>,
) -> std::collections::HashMap<String, Vec<SummonedUnit>> {
    let kk = &surface().battle.skill_kit;
    let rules = crate::optimizer_cmd::game_rules();
    type_ids
        .iter()
        .filter_map(|&type_id| {
            let mut out: Vec<SummonedUnit> = Vec::new();
            // Passives included: a boss's spawner is almost always one
            // (Skavag's "Tainted Brood [P]"), so an actives-only walk finds
            // nothing at all.
            for (_, _, skill) in optimizer::pool::kit_with_forms_all(corpus(), rules, type_id) {
                for effect in &skill.effects {
                    let Some(params) = &effect.params else { continue };
                    let Some(summon) = params.get(&kk.summon_params_field) else { continue };
                    let Some(base) =
                        summon.get(&kk.summon_base_type_field).and_then(serde_json::Value::as_i64)
                    else {
                        continue;
                    };
                    // The same record repeats down an effect's RealEffect
                    // chain, and several skills of one kit spawn the same
                    // unit — one entry per unit is what a card wants.
                    if out.iter().any(|u| u.type_id == base) {
                        continue;
                    }
                    out.push(SummonedUnit {
                        type_id: base,
                        slots_limit: summon
                            .get(&kk.summon_slots_limit_field)
                            .and_then(serde_json::Value::as_i64),
                        inherits_owner_level: summon
                            .get(&kk.summon_level_formula_field)
                            .and_then(serde_json::Value::as_str)
                            .is_some_and(|f| f == kk.summon_owners_level_formula),
                    });
                }
            }
            (!out.is_empty()).then(|| (type_id.to_string(), out))
        })
        .collect()
}

/// What one champion's skills do (the Champions screen's effect filter):
/// the status type ids they place, and the SSOT's Other Effects keys.
#[derive(Debug, Clone, Default, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct HeroEffects {
    pub statuses: Vec<i64>,
    pub others: Vec<String>,
    /// The stat her damage scales with more, as an engine stat name (SSOT
    /// `battle.statRoles`): whichever of ATK, DEF and HP her formulas read
    /// most often, a tie going to ATK, then DEF; None when no formula reads
    /// any (the Grim Forest leader aura).
    pub skill_stat: Option<String>,
}

/// Which stat `kit`'s damage leans on (`HeroEffects::skill_stat`): every
/// damage formula's own-stat tokens counted per stat (ATK, DEF, HP); a tie
/// goes to ATK, then DEF.
fn skill_stat_of_kit<'a>(kit: impl IntoIterator<Item = &'a combat::SkillDef>) -> Option<String> {
    let vocab = &surface().battle.formula;
    let (mut atk, mut def, mut hp) = (0u32, 0u32, 0u32);
    for e in kit.into_iter().flat_map(|s| &s.effects).filter(|e| e.kind == vocab.damage_kind) {
        let Some(expr) = e.mult.as_deref().and_then(|m| combat::Expr::parse_lenient(m).ok()) else {
            continue;
        };
        let mut names = std::collections::BTreeSet::new();
        expr.free_names(&mut names);
        for n in &names {
            match vocab.lookup(n) {
                Some((combat::Slot::Attack | combat::Slot::BaseAttack, false)) => atk += 1,
                Some((combat::Slot::Defence | combat::Slot::BaseDefence, false)) => def += 1,
                Some((combat::Slot::MaxHp | combat::Slot::BaseMaxHp, false)) => hp += 1,
                _ => {}
            }
        }
    }
    let roles = &surface().battle.stat_roles;
    match (atk, def, hp) {
        (0, 0, 0) => None,
        (a, d, h) if h > a && h > d => Some(roles.max_hp.clone()),
        (a, d, _) if d > a => Some(roles.defence.clone()),
        _ => Some(roles.attack.clone()),
    }
}

/// One kit's effects, read through the SSOT vocabulary (`champEffects`).
fn effects_of_kit<'a>(
    kit: impl IntoIterator<Item = &'a combat::SkillDef>,
    names: &combat::vocab::ChampEffectNames,
) -> HeroEffects {
    let mut statuses = std::collections::BTreeSet::new();
    let mut others = std::collections::BTreeSet::new();
    for e in kit.into_iter().flat_map(|s| &s.effects) {
        let params = e.params.as_ref();
        if names.apply.kinds.contains(&e.kind) {
            let infos = params
                .and_then(|p| p.get(&names.apply.container))
                .and_then(|c| c.get(&names.apply.infos))
                .and_then(serde_json::Value::as_array);
            for info in infos.into_iter().flatten() {
                if let Some(id) =
                    info.get(&names.apply.type_field).and_then(serde_json::Value::as_i64)
                {
                    statuses.insert(id);
                }
            }
        }
        if e.kind == names.tick.kind {
            let fired: Vec<&str> = params
                .and_then(|p| p.get(&names.tick.container))
                .and_then(|c| c.get(&names.tick.field))
                .and_then(serde_json::Value::as_array)
                .map(|a| a.iter().filter_map(serde_json::Value::as_str).collect())
                .unwrap_or_default();
            for (key, g) in &names.tick.groups {
                if fired.iter().any(|f| g.prefixes.iter().any(|p| f.starts_with(p.as_str()))) {
                    others.insert(key.clone());
                }
            }
        }
        for (key, g) in &names.tick.groups {
            if g.kinds.contains(&e.kind) {
                others.insert(key.clone());
            }
        }
        for (key, o) in &names.others {
            if o.kinds.contains(&e.kind) {
                others.insert(key.clone());
            }
        }
    }
    HeroEffects {
        statuses: statuses.into_iter().collect(),
        others: others.into_iter().collect(),
        skill_stat: None,
    }
}

/// What each champion's skills do — actives and passives, both forms of a
/// Mythical — keyed by type id. Offline, from the embedded skill corpus.
#[tauri::command]
pub async fn hero_effects(type_ids: Vec<i64>) -> std::collections::HashMap<String, HeroEffects> {
    let Some(names) = surface().battle.formula.champ_effects.as_ref() else {
        return Default::default();
    };
    type_ids
        .into_iter()
        .map(|id| {
            let kit = optimizer::pool::kit_with_forms_all(
                corpus(),
                crate::optimizer_cmd::game_rules(),
                id,
            );
            let mut e = effects_of_kit(kit.iter().map(|&(_, _, s)| s), names);
            e.skill_stat = skill_stat_of_kit(kit.iter().map(|&(_, _, s)| s));
            (id.to_string(), e)
        })
        .collect()
}

/// Base sheets for the named champion TYPES — the exact ids, never a base
/// variant: ascending a champion raises her base stats a point or two (Vergis
/// 10 reads DEF 109, Vergis 11 reads 110), and a stage fields the exact
/// variant. Unknown ids are simply absent from the answer.
///
/// Offline. The caller pairs these with the (level, grade) multiplier table to
/// get what a stage's champions actually have.
#[tauri::command]
pub async fn hero_stats(type_ids: Vec<i64>) -> std::collections::HashMap<String, HeroTypeSheet> {
    static BY_ID: crate::learned::Cached<std::collections::HashMap<i64, HeroTypeSheet>> =
        crate::learned::Cached::new();
    let index = BY_ID.get(|| {
        let div = surface().battle.skill_kit.hero_id_divisor.max(1);
        hero_rows()
            .iter()
            .filter_map(|h| {
                h.stats.map(|stats| {
                    (
                        h.id,
                        HeroTypeSheet {
                            stats,
                            boss: h.boss,
                            aura: h.aura.clone(),
                            // ONLY where the extra forms are BODIES the boss
                            // swaps between mid-fight. The dump records a
                            // form array for every type that has one, and a
                            // Mythical's second form is in there too (245
                            // rows) — but that is the metamorph axis, already
                            // carried by `form: 2` on her kit, and drawing it
                            // as a second body put a Chimera's name ("Ram")
                            // on Alaz the Sunbearer's card.
                            forms: if kit_swaps_bodies(h.kit.iter().flatten().copied()) {
                                h.forms.clone()
                            } else {
                                Vec::new()
                            },
                            max_hp_cap: max_hp_cap_of(h),
                            max_hp_cap_flat: max_hp_cap_flat_of(h),
                            max_hp_cap_flat_is_initial: max_hp_cap_flat_is_initial_of(h),
                            top_ascension: h.top_type_id % div,
                        },
                    )
                })
            })
            .collect()
    });
    type_ids.iter().filter_map(|id| index.get(id).map(|s| (id.to_string(), s.clone()))).collect()
}

/// Hero corpus search for champ pickers (swap rules, bench, plan conditions):
/// case-insensitive name substring, base-variant heroes only (ascension
/// variants share the name), offline.
/// Off the IPC thread: the account screens ask for the WHOLE corpus
/// (`heroSearch("", 20000)`) on every mount, which lowercases and clones
/// every row — long enough to be worth not blocking the store read beside it.
#[tauri::command]
pub async fn hero_search(query: String, limit: Option<usize>) -> Result<Vec<HeroRow>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let div = surface().battle.skill_kit.hero_id_divisor;
        let q = query.to_lowercase();
        let cap = limit.unwrap_or(25);
        // The names the game shows (the client's language), the corpus's
        // English where the store has none; a search finds either.
        let names = gamelink::names::active();
        let shown = |h: &HeroRow| -> HeroRow {
            let local = names.as_ref().and_then(|n| n.heroes.get(&h.id)).cloned();
            let (name, short) = local.unwrap_or((None, None));
            HeroRow {
                name: name.or_else(|| h.name.clone()),
                short_name: short.or_else(|| h.short_name.clone()),
                ..h.clone()
            }
        };
        let hit = |n: Option<&str>| n.is_some_and(|n| n.to_lowercase().contains(&q));
        hero_rows()
            .iter()
            .filter(|h| h.id % div == 0)
            .map(|h| (shown(h), h))
            .filter(|(row, h)| hit(row.name.as_deref()) || hit(h.name.as_deref()))
            .take(cap)
            .map(|(row, _)| row)
            .collect()
    })
    .await
    .map_err(appconfig::internal)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The Index's rows: a champion stands in her top form; a Common, who
    /// never ascends, is collectible too; a stage boss and a minion are not.
    /// A hidden helper's counter stands on the skill it counts for; where the
    /// data ties it to none, nothing is guessed.
    #[test]
    fn a_hidden_counter_finds_its_skill() {
        let home = |id: i64| counts_for(&corpus().by_id[&id]);
        assert_eq!(home(892_006), Some(892_003), "a condition names it");
        assert_eq!(home(91_705), Some(91_704), "the helper has its name");
        assert_eq!(home(87_905), Some(87_904), "the passive reads the counter");
        assert_eq!(home(94_805), None, "two casts read it, and no passive");
        assert_eq!(home(892_003), None, "a shown skill keeps its own");
    }

    #[test]
    fn hero_rows_mark_the_champions_an_account_can_own() {
        let row = |id| hero_rows().iter().find(|h| h.id == id).expect("corpus row");
        let kit = &surface().battle.skill_kit;
        let vergis = row(10);
        assert!(vergis.collectible);
        assert!(vergis.top_type_id > 10 && kit.base_type(vergis.top_type_id) == 10);
        // Lord Champfort as a campaign boss (21010): boss data, one form.
        assert!(!row(21010).collectible);
        // A minion (22620): no faction.
        assert!(!row(22620).collectible);
        // Ranger (50), a Common: one type id, no ascension, still ownable.
        assert!(row(50).collectible && row(50).top_type_id == 50);
        let owned = hero_rows().iter().filter(|h| h.collectible).count();
        assert!((900..1200).contains(&owned), "{owned} collectible kinds");
    }

    /// The effect filter reads a skill's placed statuses and its Other
    /// Effects through the SSOT names: Pierce places Reflect Damage (411);
    /// Chymistry fires HP Burn and poison and extends debuffs.
    #[test]
    fn hero_effects_read_statuses_and_other_effects() {
        let names = surface().battle.formula.champ_effects.as_ref().expect("SSOT champEffects");
        let skill = |id| corpus().by_id.get(&id).expect("corpus skill");
        let skill_named = |name: &str| {
            corpus()
                .by_id
                .values()
                .filter(|s| s.name.as_deref() == Some(name))
                .map(|s| s.id)
                .min()
                .expect("a skill of that name")
        };
        let pierce = effects_of_kit([skill(101)], names);
        assert_eq!(pierce.statuses, vec![411]);
        let chymistry = effects_of_kit([skill(36003)], names);
        for key in ["activateBurn", "activatePoison", "increaseDebuffDuration"] {
            assert!(chymistry.others.iter().any(|o| o == key), "{key} in {:?}", chymistry.others);
        }
        // Past the game's list: Hand of Doom spreads buffs, Thorns ignores DEF.
        assert!(effects_of_kit([skill(skill_named("Hand of Doom"))], names)
            .others
            .iter()
            .any(|o| o == "buffSpread"));
        assert!(effects_of_kit([skill(skill_named("Thorns"))], names)
            .others
            .iter()
            .any(|o| o == "ignoreDef"));
        // Pierce hits by DEF; a skill whose one formula is 3.5×ATK by ATK.
        let roles = &surface().battle.stat_roles;
        assert_eq!(skill_stat_of_kit([skill(101)]), Some(roles.defence.clone()));
        let atk_hit = corpus()
            .by_id
            .values()
            .filter(|s| s.effects.iter().any(|e| e.mult.as_deref().is_some_and(|m| m == "3.5*ATK")))
            .map(|s| s.id)
            .min()
            .expect("an ATK-only skill");
        assert_eq!(skill_stat_of_kit([skill(atk_hit)]), Some(roles.attack.clone()));
        assert_eq!(skill_stat_of_kit(std::iter::empty()), None);
        // Blessed Bash (1.5×DEF + 0.1×target HP): the target's HP is not hers.
        assert_eq!(skill_stat_of_kit([skill(80103)]), Some(roles.defence.clone()));
        // Rot Away activates poison without a tick list.
        let rot_away = effects_of_kit([skill(18103)], names);
        assert!(rot_away.others.iter().any(|o| o == "activatePoison"), "{:?}", rot_away.others);
    }

    /// The game's wrap marker never leaves the corpus loader: every name a
    /// picker, a hover or a list shows is read from here.
    #[test]
    fn corpus_names_carry_no_wrap_marker() {
        let mark = &surface().static_data.localization.break_symbol;
        let names = hero_rows().iter().flat_map(|h| [h.name.as_deref(), h.short_name.as_deref()]);
        assert!(names.flatten().all(|n| !n.contains(mark.as_str())));
    }

    /// Max level and ascension reads the TOP variant's own sheet at 60 / 6:
    /// Vergis 10 tops out at 16 (the variant whose base carries the
    /// ascension bonus), and its sheet scales the way the game's does —
    /// HP rounded in fifteenths, SPD and crit untouched.
    #[test]
    fn max_ascended_reads_the_top_variant_at_level_60() {
        let div = 10;
        assert_eq!(top_variant(10, div), 16);
        assert_eq!(top_variant(13, div), 16);
        let s = hero_sheet_at(16, 1, 60, 6).unwrap();
        assert_eq!(&s[..4], &[16_020.0, 925.0, 1310.0, 98.0]);
        assert_eq!((s[4], s[6], s[7]), (45.0, 0.15, 0.5));
        assert!(hero_sheet_at(16, 1, 9_999, 6).is_none(), "an unmeasured level is no guess");
    }

    #[test]
    fn the_scale_law_fills_the_tables_holes() {
        // Every measured entry inside the grade's span, taken out of the
        // table, comes back from the law within rounding noise.
        let table = hero_scale();
        for (k, &m) in table {
            let (l, g) = k.split_once(':').unwrap();
            let (l, g): (i64, i64) = (l.parse().unwrap(), g.parse().unwrap());
            let mut holed = table.clone();
            holed.remove(k);
            if let Some(got) = optimizer::pool::scale_by_law(&holed, l, g) {
                assert!((got / m - 1.0).abs() < 1e-6, "{k}: law {got}, table {m}");
            }
        }
        // Rank 6, level 1: 0.8 × rank 5's top (the game's rank-up reset).
        let r6l1 = optimizer::pool::scale_by_law(table, 1, 6).unwrap();
        assert!((r6l1 / (0.8 * table["50:5"]) - 1.0).abs() < 1e-6);
    }

    /// The type-sheet formula answers to the SAME fixture as the UI's
    /// `heroSheetAt` (src/heroSheet.test.ts), so the twins cannot drift.
    #[test]
    fn hero_sheet_at_matches_the_shared_fixture() {
        let f: serde_json::Value =
            serde_json::from_str(include_str!("../../tests/fixtures/hero-sheet-at.json")).unwrap();
        for c in f["cases"].as_array().unwrap() {
            let id = c["typeId"].as_i64().unwrap();
            let stats = hero_rows().iter().find(|h| h.id == id).and_then(|h| h.stats).unwrap();
            let base: HeroBaseStats = serde_json::from_value(c["base"].clone()).unwrap();
            let v = |b: HeroBaseStats| serde_json::to_value(b).unwrap();
            assert_eq!(v(stats), v(base), "type {id}: corpus base moved");
            let got =
                hero_sheet_at(id, 1, c["level"].as_i64().unwrap(), c["grade"].as_i64().unwrap());
            let want: Option<Vec<f64>> = serde_json::from_value(c["sheet"].clone()).unwrap();
            assert_eq!(got.map(|s| s.to_vec()), want, "type {id}");
        }
    }

    /// The max-HP-damage caps resolve from the CORPUS per HERO TYPE ID, not
    /// from a table in code (docs/reference/data/max-hp-damage-caps.md).
    ///
    /// The cap is a property of the DIFFICULTY VARIANT, not of the boss's
    /// name: Klyssus 22100–22105 (the easier tiers) carry no cap passive at
    /// all, and only the top variant 22106 does. That is the game being
    /// sensible — a Stage-6 dungeon boss needs no protection — and it is why
    /// the lookup takes the picked id rather than a name. A game update that
    /// re-tunes a boss fails HERE instead of silently scoring uncapped damage.
    #[test]
    fn boss_max_hp_caps_come_from_the_corpus() {
        let cap_of = |id: i64| hero_rows().iter().find(|h| h.id == id).and_then(max_hp_cap_of);
        // The legacy roster caps at 10% — dungeon/Doom-Tower bosses…
        assert_eq!(cap_of(22066), Some(0.1), "Hellrazor, top tier");
        assert_eq!(cap_of(22106), Some(0.1), "Klyssus, top tier");
        // …and every Hydra head.
        assert_eq!(cap_of(26040), Some(0.1), "Head of Decay");
        assert_eq!(cap_of(26240), Some(0.1), "Head of Wrath");
        // The modern roster caps at 5%.
        assert_eq!(cap_of(23300), Some(0.05), "Force Guardian");
        assert_eq!(cap_of(23430), Some(0.05), "Minotaur");
        assert_eq!(cap_of(27020), Some(0.05), "Mimic");
        // Amius carries BOTH 200014 and 200020 — same value, no conflict.
        assert_eq!(cap_of(26680), Some(0.05), "Amius the Lunar Archon");
        // The EASIER tiers of a capping boss cap nothing.
        assert_eq!(cap_of(22100), None, "Klyssus, lowest tier");
        assert_eq!(cap_of(22060), None, "Hellrazor, lowest tier");
        // And some bosses cap nothing at any tier.
        assert_eq!(cap_of(21040), None, "Wyrm");
        // A normal champion never carries one.
        assert_eq!(cap_of(403 / 100 * 10), None, "a plain champion");
    }

    /// The LIVE estimate resolves the cap per TARGET, off the exact hero type
    /// the snapshot names — a top-tier boss caps, its easier tier does not,
    /// and a wave champion never does. This is what closed C2b; before it,
    /// every live max-HP hit read its uncapped ceiling.
    #[test]
    fn the_live_estimate_caps_per_target() {
        // Klyssus: the top tier caps at 10%, the Stage-6 one at nothing.
        assert_eq!(max_hp_cap_for_type(22106), Some(0.1));
        assert_eq!(max_hp_cap_for_type(22100), None);
        // A boss whose passive is the modern 5%.
        assert_eq!(max_hp_cap_for_type(23300), Some(0.05));
        // An ordinary champion carries none, so her fight stays uncapped.
        assert_eq!(max_hp_cap_for_type(10), None);
        // Boss-ness itself reads the corpus, and DOES fall back to the
        // variant-0 base id the way the affinity lookup does.
        assert!(is_boss_type(22106), "a boss type");
        assert!(!is_boss_type(10), "a normal champion");
    }

    /// The ABSOLUTE cap shape, the one the fractional table cannot express.
    /// The Chimera states its clamp in HP and BANDS IT BY LEVEL, so a
    /// fraction of max HP is not a rounding error but the wrong unit: 10% of
    /// a Nightmare Chimera's 1.195 billion HP is ~660x the real 180,000.
    #[test]
    fn the_flat_cap_reads_the_chimeras_difficulty_ladder() {
        // The four heads the stage champions actually fielded, with the level the
        // corpus gives each tier (docs/reference/data/stage-lineups.json).
        // Rotation 1: Easy 26696 @100 … Ultra-Nightmare 26896 @300.
        let at =
            |id: i64, level: f64| max_hp_cap_flat_for_type(id, Some(level)).map(|(cap, _)| cap);
        // WHERE it binds rides with the number, off the same row.
        let init = |id: i64| max_hp_cap_flat_for_type(id, Some(300.0)).map(|(_, i)| i);
        assert_eq!(at(26696, 100.0), Some(100_000.0), "Easy");
        assert_eq!(at(26736, 150.0), Some(120_000.0), "Normal");
        assert_eq!(at(26776, 200.0), Some(140_000.0), "Hard");
        assert_eq!(at(26816, 250.0), Some(160_000.0), "Brutal");
        assert_eq!(at(26856, 280.0), Some(180_000.0), "Nightmare");
        assert_eq!(at(26896, 300.0), Some(200_000.0), "Ultra-Nightmare");
        // The bands are read "first band at or above this level", so a level
        // BETWEEN two boundaries takes the higher band, exactly as the
        // passive's own `ownersLevel>150&&ownersLevel<=200` branch does.
        assert_eq!(at(26896, 175.0), Some(140_000.0), "mid-band");
        // A level past the ladder's top takes the top band, not nothing.
        assert_eq!(at(26896, 400.0), Some(200_000.0), "above the ladder");
        // No level known: the STRICTEST band, so an unidentified tier reads
        // as a floor rather than promising damage the fight may not pay.
        assert_eq!(max_hp_cap_flat_for_type(26896, None).map(|(cap, _)| cap), Some(100_000.0));
        // The Demon Lord's cap does not vary with level at all.
        assert_eq!(at(22290, 60.0), Some(75_000.0), "Demon Lord");
        assert_eq!(at(22296, 185.0), Some(75_000.0), "Demon Lord, top tier");
        assert_eq!(at(28010, 60.0), Some(100_000.0), "Tainted Demon Lord");
        // Only the CHIMERA clamps the INITIAL formula value — the one family
        // whose description says "Initial incoming damage". Both Demon Lords
        // share the flat shape and clamp the finished hit.
        assert_eq!(init(26896), Some(true), "Chimera caps initial damage");
        assert_eq!(init(22296), Some(false), "Demon Lord caps the finished hit");
        assert_eq!(init(28010), Some(false), "Tainted Demon Lord, finished hit");
        // And the two shapes are DISJOINT: a boss that caps by fraction
        // states no flat cap, and vice versa — otherwise the stricter-wins
        // fold would be silently double-counting one boss's clamp.
        assert!(at(26896, 300.0).is_some());
        assert_eq!(max_hp_cap_for_type(26896), None, "Chimera caps flat, not by fraction");
        assert_eq!(at(22106, 60.0), None, "Klyssus caps by fraction, not flat");
        assert_eq!(at(10, 60.0), None, "a plain champion caps neither way");
    }

    /// The flat table, like the fractional one, must name real passives that
    /// real bosses carry — and the two tables must not overlap, since a
    /// passive clamps in one unit or the other.
    #[test]
    fn the_flat_cap_table_matches_the_corpus() {
        let c = &surface().battle.combat;
        let flat = &c.max_hp_damage_cap_flat_skills;
        assert!(!flat.is_empty(), "the SSOT flat cap table must not be empty");
        for (id, cap) in flat {
            let skill: i64 = id.parse().expect("flat cap table keys are skill ids");
            assert!(
                !c.max_hp_damage_cap_skills.contains_key(id),
                "skill {id} states both a fractional and a flat cap"
            );
            // Every band is a positive number of HP, and the ladder rises.
            let bands = &cap.by_level;
            if let Some(f) = cap.flat {
                assert!(f > 0.0, "flat cap {id} must be positive: {f}");
                assert!(bands.is_empty(), "skill {id} states both flat and byLevel");
            } else {
                assert!(!bands.is_empty(), "skill {id} states neither flat nor byLevel");
                for w in bands.windows(2) {
                    assert!(w[0].0 < w[1].0, "cap {id} bands must rise by level");
                }
                assert!(bands.iter().all(|&(_, c)| c > 0.0), "cap {id} has a non-positive band");
            }
            // Somebody must actually carry it, or the row is dead weight.
            assert!(
                hero_rows().iter().any(|h| h.kit.as_ref().is_some_and(|k| k.contains(&skill))),
                "flat cap skill {id} is on no hero record"
            );
        }
    }

    /// Every cap the SSOT table names must still be SOMEBODY'S passive, and
    /// no boss may carry two different values — the two assumptions the
    /// per-boss lookup rests on.
    #[test]
    fn the_cap_table_matches_the_corpus() {
        let table = &surface().battle.combat.max_hp_damage_cap_skills;
        assert!(!table.is_empty(), "the SSOT cap table must not be empty");
        for (id, frac) in table {
            assert!(*frac > 0.0 && *frac <= 1.0, "cap {id} out of range: {frac}");
            let skill: i64 = id.parse().expect("cap table keys are skill ids");
            // Two cap passives are in the SKILL corpus but on no HERO record:
            // 260010 ("Almighty Serpent", the Hydra's shared head passive) and
            // 270206 (the Mimic's own — her hero rows list the generic 200014
            // instead, at the same 5%, so the fight is still capped right).
            // Kept in the table because the estimate pipeline reads them by
            // id; excluded from the ownership check rather than dropped, so a
            // future hero dump that DOES carry them needs no code change.
            const UNOWNED: [i64; 2] = [260010, 270206];
            assert!(
                UNOWNED.contains(&skill)
                    || hero_rows()
                        .iter()
                        .any(|h| h.kit.as_ref().is_some_and(|k| k.contains(&skill))),
                "cap passive {id} belongs to no champion in the corpus",
            );
        }
        // No champion carries two DIFFERENT cap values.
        for h in hero_rows() {
            let Some(kit) = &h.kit else { continue };
            let mut seen: Vec<f64> =
                kit.iter().filter_map(|s| table.get(&s.to_string()).copied()).collect();
            seen.dedup_by(|a, b| a == b);
            seen.sort_by(f64::total_cmp);
            seen.dedup_by(|a, b| a == b);
            assert!(seen.len() <= 1, "{:?} carries conflicting caps {seen:?}", h.name);
        }
    }
}

#[cfg(test)]
mod kit_passive_tests {
    use super::*;

    /// A Mythical's metamorph is found by its effect kind, not its slot:
    /// Blackteeth (9270) carries hers at A6, and her A4 is a passive — a slot
    /// rule would strand her in her first body.
    /// An area hit and a team buff do the same whatever they are aimed at;
    /// a single-target hit does not. BEST tries the first kind once.
    #[tokio::test]
    async fn a_skill_that_lands_on_its_target_is_aimed_and_an_area_one_is_not() {
        // Galathir: Astral Storm hits every enemy, Stellar Embryo buffs the team.
        let galathir = hero_kit(8646, None).await;
        for id in [86401_i64, 86402] {
            assert!(!galathir.iter().find(|s| s.type_id == id).unwrap().aimed, "{id}");
        }
        // Niamhe's Woodspear debuffs the one it hits.
        let niamhe = hero_kit(9796, None).await;
        assert!(niamhe.iter().find(|s| s.type_id == 97901).unwrap().aimed);
    }

    #[tokio::test]
    async fn the_metamorph_skill_is_found_by_what_it_does_not_by_its_slot() {
        // Her metamorph is A4, the ordinary case.
        const AT_A4: i64 = 8220;
        // Hers is A6, and her A4 is a passive that transforms nothing.
        const AT_A6: i64 = 9270;

        // BOTH bodies carry one: the second form's is the way BACK, so a
        // seeded plan that walks each body in turn can change and change
        // again. Slots differ per body as well (8220 goes A4 then alt-A3).
        for (hero, first, back) in [(AT_A4, 82204_i64, 882203_i64), (AT_A6, 92706_i64, 892706_i64)]
        {
            let kit = hero_kit(hero, None).await;
            let morphs: Vec<i64> = kit.iter().filter(|s| s.metamorph).map(|s| s.type_id).collect();
            assert_eq!(morphs, vec![first, back], "hero {hero} changes body both ways");
            // Each is castable — a plan can name it — and each belongs to the
            // body it changes OUT of.
            for (id, form) in [(first, 1_u8), (back, 2_u8)] {
                let m = kit
                    .iter()
                    .find(|s| s.type_id == id)
                    .unwrap_or_else(|| panic!("hero {hero} carries skill {id}"));
                assert!(!m.passive, "skill {id} is cast, not passive");
                assert_eq!(m.form, form, "skill {id} belongs to body {form}");
            }
        }

        // An ordinary champion has none, so nothing about her seeded plan
        // changes.
        const PLAIN: i64 = 26646;
        assert!(
            hero_kit(PLAIN, Some(true)).await.iter().all(|s| !s.metamorph),
            "a champion with one body carries no metamorph",
        );
    }

    /// The stage picker's hover reads a kit for READING, not for scripting: a
    /// boss's passives are most of what a fight turns on, so `with_passives`
    /// must return them — while plan authoring keeps the actives-only list it
    /// has always had.
    ///
    /// The line between a passive and engine plumbing is the game's own baked
    /// placeholder TEXT, never the corpus `visible` flag: half the Almighty
    /// passives a dungeon boss carries are flagged invisible while stating a
    /// real rule, and dropping those hid exactly what a DoT team plans
    /// against.
    #[tokio::test]
    async fn passives_are_opt_in_and_only_plumbing_is_dropped() {
        const AKUMORI: i64 = 26646;
        let actives = hero_kit(AKUMORI, None).await;
        let with_p = hero_kit(AKUMORI, Some(true)).await;

        assert!(actives.iter().all(|s| !s.passive), "actives-only list carries no passive");
        assert_eq!(actives.len(), 4, "Akumori casts four skills");
        assert!(with_p.len() > actives.len(), "passives add to the kit, never replace it");

        // Every active survives the wider ask, in the same order.
        let a: Vec<i64> = actives.iter().map(|s| s.type_id).collect();
        let b: Vec<i64> = with_p.iter().filter(|s| !s.passive).map(|s| s.type_id).collect();
        assert_eq!(a, b, "asking for passives must not disturb the actives");

        let has = |id: i64| with_p.iter().any(|s| s.type_id == id);
        // Her own passives, and the ALMIGHTY ones a boss carries — including
        // the two the corpus flags invisible, which state real rules.
        assert!(has(266405), "the visible passive shows");
        assert!(has(266407), "and the second one");
        assert!(has(200000), "Almighty Immunity");
        assert!(has(200009), "Almighty Strength");
        assert!(has(200003), "Almighty Tolerance is invisible, but cuts poison damage 90%");
        assert!(has(200012), "Grim Fortitude is invisible, but cuts Smite damage 70%");
        // Only the placeholder twin is plumbing: its description is the
        // game's own baked "Skill 7000003 description".
        assert!(!has(266406), "the placeholder twin stays out");

        // A passive is never cast, so it can carry no cooldown.
        assert!(with_p.iter().filter(|s| s.passive).all(|s| s.cooldown == 0));
    }

    /// A HIDDEN ACTIVE is plumbing too, and the text test is what says so.
    ///
    /// `kit_with_forms_all` keeps what the game flags invisible, and on 337
    /// champions those hidden entries are ACTIVE — the counterattack triggers
    /// named "Skill 230805 name" that the `visible` filter exists to hide.
    /// A rule that admitted every active unguarded
    /// put them straight back onto the picker's hover, spelled out.
    ///
    /// The other side of the same line: a VISIBLE entry is the game's own
    /// listing and is never second-guessed. 111 champions the dump's language
    /// pack never localized carry visible actives whose names are placeholders
    /// too, and dropping those would empty the hover for the very bosses it
    /// was built for.
    #[tokio::test]
    async fn a_hidden_active_is_plumbing_and_a_visible_one_is_not() {
        let rules = crate::optimizer_cmd::game_rules();
        let l10n = &surface().static_data.localization;
        let baked = |text: &str, format: &str| {
            let (head, tail) = match format.split_once("{id}") {
                Some(parts) => parts,
                None => return text == format,
            };
            let t = text.trim();
            t.strip_prefix(head)
                .and_then(|rest| rest.strip_suffix(tail))
                .is_some_and(|id| !id.is_empty() && id.bytes().all(|b| b.is_ascii_digit()))
        };

        // A champion whose hidden entry IS an active with a baked name.
        const WITH_HIDDEN_ACTIVE: i64 = 23084;
        let shown = hero_kit(WITH_HIDDEN_ACTIVE, Some(true)).await;
        assert!(
            !shown.iter().any(|s| s.type_id == 230805),
            "the hidden active 230805 is named \"Skill 230805 name\" — plumbing, not a skill"
        );
        // And nothing else it shows spells a placeholder either.
        for s in &shown {
            let name = s.name.as_deref().unwrap_or_default();
            assert!(
                !baked(name, &l10n.placeholder_skill_name),
                "a hidden entry reached the hover as {name:?}"
            );
        }

        // Across the corpus, no hidden entry survives with a baked name.
        for type_id in rules.kits.keys().copied() {
            for s in hero_kit(type_id, Some(true)).await {
                let vis = corpus().by_id.get(&s.type_id).is_some_and(|d| d.visible);
                if vis {
                    continue;
                }
                let name = s.name.as_deref().unwrap_or_default();
                assert!(
                    !baked(name, &l10n.placeholder_skill_name),
                    "hidden {} on champion {type_id} reached the hover as {name:?}",
                    s.type_id
                );
            }
        }
    }

    /// The placeholder a hidden entry carries usually quotes SOMEONE ELSE's
    /// id — Akumori's 266406 reads "Skill 7000003 description" — so the
    /// filter matches the baked format by SHAPE. Substituting the skill's own
    /// id recognises 310 of the corpus's 850 placeholders and lets the rest
    /// through as if they were real passives.
    #[tokio::test]
    async fn a_placeholder_quoting_another_id_is_still_plumbing() {
        // The format is the SSOT's, never a literal here.
        let fmt = &surface().static_data.localization.placeholder_skill_description;
        let (head, tail) = fmt.split_once("{id}").expect("the placeholder format carries {id}");
        let placeholders = corpus()
            .by_id
            .values()
            .filter(|s| {
                s.description
                    .as_deref()
                    .is_some_and(|d| d.trim().starts_with(head) && d.trim().ends_with(tail))
            })
            .count();
        let own_id = corpus()
            .by_id
            .values()
            .filter(|s| {
                s.description
                    .as_deref()
                    .is_some_and(|d| d.trim() == gamelink::surface::fill_id(fmt, s.id))
            })
            .count();
        assert!(
            placeholders > own_id * 2,
            "most placeholders quote a foreign id ({own_id} of {placeholders} quote their own)              — an id-substituting filter would miss them"
        );
    }

    /// The Chimera is FOUR bodies in one row — Ultimate, Ram, Lion, Viper —
    /// swapped mid-fight by its own "Unholy Metamorph". The picker showed all
    /// 27 skills as one undifferentiated list, so each
    /// skill now names the body it belongs to.
    #[tokio::test]
    async fn the_chimera_kit_is_grouped_by_body() {
        // Nightmare, Void — one of the four AFFINITY variants, a different
        // axis from the bodies and already handled by the rotation picker.
        const CHIMERA: i64 = 26856;
        let kit = hero_kit(CHIMERA, Some(true)).await;
        assert!(!kit.is_empty(), "the Chimera has a kit");

        let named: Vec<&str> = kit.iter().filter_map(|s| s.body.as_deref()).collect();
        assert!(!named.is_empty(), "its skills name their body");
        let bodies: std::collections::BTreeSet<&str> = named.iter().copied().collect();
        assert_eq!(
            bodies,
            ["Lion", "Ram", "Ultimate", "Viper"].into_iter().collect(),
            "all four, as the game names them — the base form is Ultimate"
        );

        // The bodies are NOT parallel: Lion carries one skill fewer than the
        // rest, which is why a body is a list and never form 1's twin.
        let count = |b: &str| kit.iter().filter(|s| s.body.as_deref() == Some(b)).count();
        assert_eq!(count("Lion"), 6, "Lion has six");
        for b in ["Ultimate", "Ram", "Viper"] {
            assert_eq!(count(b), 7, "{b} has seven");
        }
    }

    /// The id the UltraNightmare Void stage actually fields — the variant a
    /// user opening the picker on the hardest Chimera tier sees, rather than
    /// the Nightmare one the grouping test uses.
    #[tokio::test]
    async fn the_stage_fielded_chimera_variant_groups_too() {
        let kit = hero_kit(26896, Some(true)).await;
        let bodies: std::collections::BTreeSet<&str> =
            kit.iter().filter_map(|s| s.body.as_deref()).collect();
        assert_eq!(bodies, ["Lion", "Ram", "Ultimate", "Viper"].into_iter().collect());
    }

    /// A stage lists what stands on the board at turn one, so the adds a
    /// boss SPAWNS are invisible to it: the Spider's Den read as "one
    /// Skavag" when it is a Skavag and ten spiderlings.
    /// The link is structured — a skill effect's SummonParams
    /// names the type — and it is already in the shipped corpus.
    #[tokio::test]
    async fn a_boss_states_what_it_spawns() {
        // Tainted Skavag, the Spider's Den Hard boss.
        let got = hero_summons(vec![26606]).await;
        let adds = got.get("26606").expect("she spawns something");
        assert_eq!(adds.len(), 1, "one KIND of add, however many she fields");
        assert_eq!(adds[0].type_id, 25600, "the Tainted Spiderling");
        assert_eq!(adds[0].slots_limit, Some(10), "ten at once");
        assert!(adds[0].inherits_owner_level, "level and grade come from her");

        // The summoned type is a champion the corpus knows in full, which is
        // what lets the picker draw it like any other stage champion.
        let sheet = hero_stats(vec![25600]).await;
        assert!(sheet.contains_key("25600"), "the spiderling has a base sheet");
    }

    /// It is NOT a Spider's Den special case: the same field answers every
    /// add in the game, which is the whole reason to read it structurally.
    #[tokio::test]
    async fn every_summoning_boss_answers_the_same_way() {
        // Iragoth (Eternal Priest + Guard) and Bommal (Dreadbombs).
        let got = hero_summons(vec![22680, 22630]).await;
        let kinds = |id: &str| got.get(id).map(Vec::len).unwrap_or(0);
        assert_eq!(kinds("22680"), 2, "Iragoth brings a Priest AND a Guard");
        assert!(kinds("22630") >= 1, "Bommal brings Dreadbombs");
    }

    /// A champion who summons nothing says nothing — no empty rows to filter.
    #[tokio::test]
    async fn a_champion_who_summons_nothing_is_absent() {
        let got = hero_summons(vec![26646, 21010]).await;
        assert!(got.is_empty(), "neither Akumori nor a campaign champion spawns adds");
    }

    /// Each of the Chimera's four bodies has its OWN sheet, and the corpus
    /// carried only one: `dump-heroes.mjs` read `DefaultBaseStats`
    /// — the FIRST form's — so Lion, a double-ATK glass cannon, was drawn
    /// wearing the tank's numbers.
    ///
    /// The values are the user's own in-game screenshot, worked back to the
    /// level-1 sheet: at UltraNightmare 300 the four read ATK 11,918 / 14,300
    /// / 23,835 / 16,685 over one multiplier, which is exactly x1, x1.2, x2.0
    /// and x1.4 on these bases. A dump that repeats form 1 four times fails
    /// here.
    #[tokio::test]
    async fn every_chimera_body_carries_its_own_sheet() {
        let got = hero_stats(vec![26896]).await;
        let sheet = got.get("26896").expect("the stage-fielded Chimera");
        // Ultimate, then the three it swaps into.
        assert_eq!(sheet.forms.len(), 3, "four bodies = the sheet plus three");
        let atk: Vec<f64> = std::iter::once(sheet.stats.atk)
            .chain(sheet.forms.iter().map(|f| f.stats.atk))
            .collect();
        assert_eq!(atk, vec![50.0, 60.0, 100.0, 70.0], "Ultimate / Ram / Lion / Viper");
        let def: Vec<f64> = std::iter::once(sheet.stats.def)
            .chain(sheet.forms.iter().map(|f| f.stats.def))
            .collect();
        assert_eq!(def, vec![70.0, 85.0, 50.0, 60.0], "Lion trades DEF for that ATK");
        // Lion crits three times as often as the rest — the one axis that
        // makes a form a different fight rather than a different number.
        let crit: Vec<f64> = std::iter::once(sheet.stats.crit_rate)
            .chain(sheet.forms.iter().map(|f| f.stats.crit_rate))
            .collect();
        assert_eq!(crit, vec![15.0, 15.0, 45.0, 15.0]);
        // HP is the one thing they share, which is why a card per form has to
        // state the rest rather than lean on it.
        assert!(sheet.forms.iter().all(|f| f.stats.hp == sheet.stats.hp));
    }

    /// A MYTHICAL is not a multi-bodied boss, however many forms the dump
    /// recorded for her. `dump-heroes.mjs` writes a `forms` entry for every
    /// HeroType with more than one form, and that is 245 Mythical metamorphs
    /// beside the 168 Chimera rows — but a Mythical's second form is the
    /// `metamorphFormDigit` axis, already carried by `form: 2` on her kit.
    /// Handing it to the picker as a second BODY drew a second card on every
    /// stage that fields one (24 for Nell Blackteeth, 18 for Krixia) and
    /// named it with a Chimera's form name, "Ram".
    #[tokio::test]
    async fn a_mythicals_second_form_is_not_a_second_body() {
        // Gharol Bloodmaul — a Mythical the corpus records a second form for.
        let got = hero_stats(vec![8220]).await;
        let sheet = got.get("8220").expect("Gharol has a sheet");
        assert!(sheet.forms.is_empty(), "her second form is a metamorph, not a body");
        // And her kit says the same, from the one shared detector.
        let kit = hero_kit(8220, Some(true)).await;
        assert!(kit.iter().all(|s| s.body.is_none()), "no skill of hers names a body");
        // Both forms are still there, on the axis that owns them.
        assert!(kit.iter().any(|s| s.form == 2), "her metamorph form is still a form");
    }

    /// An ORDINARY champion has one body, so nothing is grouped — and Fyro is
    /// the trap that makes the rule non-obvious: her kit reaches slot 10, so
    /// `2214010` is a digit longer than her other ids and reads as "body 2" to
    /// anything that splits on the leading digit alone.
    #[tokio::test]
    async fn an_ordinary_champion_names_no_body() {
        for id in [26646_i64, 22143, 22256] {
            let kit = hero_kit(id, Some(true)).await;
            assert!(!kit.is_empty(), "{id} has a kit");
            assert!(
                kit.iter().all(|s| s.body.is_none()),
                "{id} has ONE body, so no skill of hers names one"
            );
        }
    }

    /// A boss whose ENTIRE damage-resistance profile is invisible passives:
    /// both of the Minotaur's are flagged invisible, so a `visible`-based
    /// filter drew her as carrying none at all.
    #[tokio::test]
    async fn an_invisible_only_resistance_profile_still_shows() {
        const MINOTAUR: i64 = 22256;
        let kit = hero_kit(MINOTAUR, Some(true)).await;
        let has = |id: i64| kit.iter().any(|s| s.type_id == id);
        assert!(has(200002), "Continuous Damage Resistance II");
        assert!(has(200012), "Grim Fortitude");
        assert!(has(200000), "Almighty Immunity");
    }

    /// The UI's shorter table answers every champion type as the full one does.
    #[test]
    fn the_affinity_table_loses_no_champion() {
        let table = affinity_table();
        let kit = &surface().battle.skill_kit;
        assert!(table.len() < affinities().len());
        for (id, element) in affinities() {
            let got = table.get(id).or_else(|| table.get(&kit.base_type(*id)));
            assert_eq!(got, Some(element), "type {id}");
        }
    }
}
