//! Pool assembly: decode the per-account store snapshots (raw bridge JSON)
//! and apply the pool policy — THE one implementation
//! (pool building lives in Rust; the TS side only renders what this returns).
//!
//! Pure JSON-in / data-out: no store, no surface parsing. The caller
//! (src-tauri) supplies the game constants via [`GameRules`] and the raw
//! snapshot `Value`s from `index.db`.

use crate::{
    one, ChampionCtx, CritMode, DamageObjective, EhpCurve, MasteryDef, Piece, SetDef, SetTier,
    Settings, StatLine, StatRule, TieBreak, ACC, ATK, BY_COUNT, CD, CR, DEF, HP, RES, SLOTS, SPD,
    STATS,
};
use appconfig::{app_messages, UiMsg};
use gamelink::place::FightPlace;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeSet, HashMap, HashSet};

/// Game constants the pool needs, sourced from the SSOT by the caller.
#[derive(Debug, Clone)]
pub struct GameRules {
    pub fixed_scale: f64,
    /// Grid a decoded `Fixed` snaps to, as a divisor (SSOT
    /// `battle.decodeGrid`; 10000 = 1e-4). See [`snap_fixed`].
    pub decode_grid: f64,
    pub hero_id_divisor: i64,
    /// Skill-kit id arithmetic (SSOT `battle.skillKit`) — the damage compile
    /// resolves a champion's castable kit with it.
    pub skill_id_divisor: i64,
    /// The digit a Mythical's second-form skill id wears in front of her
    /// first-form id (SSOT `battle.skillKit.metamorphFormDigit`).
    pub metamorph_form_digit: i64,
    /// The skill book type that takes a TURN off the cooldown (SSOT
    /// `staticData.skillType.cooldownBonusType`) — the rotation reads a
    /// skill's cooldown at its scored level with it.
    pub cooldown_book: String,
    /// Hero type id → her EXACT kit: the game's `AllSkillTypeIds` in game
    /// order (both metamorph forms for a Mythical), from the hero corpus.
    /// Keyed by type VARIANT, because an ascension can swap a skill for an
    /// upgraded twin (Kael 1510 casts Acid Rain 15102, Kael 1513+ casts
    /// 15104 — same name, another id, three skills either way); the id
    /// arithmetic lists both and showed her a fourth skill.
    /// A type the corpus does not know falls back to that
    /// arithmetic ([`combat::Corpus::full_kit`]).
    pub kits: HashMap<i64, Vec<i64>>,
    /// Axis index → engine stat name (BattleStats sheet fields).
    pub stat_axes: [String; STATS],
    /// Engine field name of the Ignore-DEF stat (outside the 8 gear axes) —
    /// read off the oracle sheets for the damage mitigation.
    pub ignore_def_field: String,
    /// Slot ids present in the game (SSOT `artifacts.slots` keys).
    pub slot_ids: Vec<u8>,
    /// Slot id → legal primary stats as "statId:flat|pct".
    pub main_stats: HashMap<u8, Vec<String>>,
    /// Slot id → champion ascension rank required (absent = always available).
    pub slot_unlock_ascension: HashMap<u8, i64>,
    /// Slot id → champion STAR rank required (Ring 4, Amulet 5, Banner 6).
    /// A second gate: an accessory slot needs rank AND ascension.
    pub slot_unlock_rank: HashMap<u8, i64>,
    /// Artifact-ascension bonus VALUES: slot id → gear rank → variant
    /// ("statId:flat|pct") → max value (fraction for percent kinds). The
    /// ascension theorycraft's legality (which stats a slot allows) AND value
    /// ceiling per slot+rank — distilled reference, no static game table
    /// exists. Empty when the reference file is absent (theorycraft then
    /// finds no candidates).
    pub ascend_values: HashMap<u8, HashMap<i64, HashMap<String, f64>>>,
    /// Real glyph value ceiling: gear rank → glyphable variant → max glyph
    /// value (rare/epic/legendary tiers included). A glyph floor applied to a
    /// piece is capped by its OWN rank's ceiling — a rank-N piece can't carry
    /// a higher-rank glyph. Empty = no cap (falls back to the raw floor).
    pub glyph_max: HashMap<i64, HashMap<String, f64>>,
    /// Primary-stat value AT a milestone level: gear rank → slot id → variant
    /// → level (0/4/8/12/16) → value. Deterministic game values (distilled
    /// reference, validated conflict-free) — the level theorycraft moves the
    /// primary between exactly these steps; a missing step is skipped, never
    /// interpolated. Empty = the level transforms find no targets.
    pub main_by_level: HashMap<i64, HashMap<u8, HashMap<String, HashMap<i64, f64>>>>,
    /// Ascension-bonus value AT an ascend level: slot id → gear rank →
    /// variant → ascend level (1..6) → value. Grows with the level; the cap
    /// is the gear rank. Empty = ascension theorycrafts find no values.
    pub ascend_by_level: HashMap<u8, HashMap<i64, HashMap<String, HashMap<i64, f64>>>>,
    /// The game's upgrade gates (reference `levelRules`): the top artifact
    /// level, and the minimum level ascension requires.
    pub max_level: i64,
    pub ascend_min_level: i64,
    /// A CHAMPION's progress caps (SSOT `staticData.heroType`) — what the
    /// Level and ascension theorycraft stays inside ([`Raise::resolve`]).
    pub raise_caps: RaiseCaps,
}

/// The exact kits of the hero corpus (docs/reference/data/hero-affinities.json
/// `heroes[].kit`), for [`GameRules::kits`]. Tolerant of a hero without one.
pub fn kits_from_hero_corpus(json: &str) -> HashMap<i64, Vec<i64>> {
    #[derive(Deserialize)]
    struct Hero {
        id: i64,
        #[serde(default)]
        kit: Option<Vec<i64>>,
    }
    #[derive(Deserialize)]
    struct File {
        heroes: Vec<Hero>,
    }
    serde_json::from_str::<File>(json)
        .map(|f| f.heroes.into_iter().filter_map(|h| h.kit.map(|k| (h.id, k))).collect())
        .unwrap_or_default()
}

impl GameRules {
    /// The pool's game constants: the SSOT slice it reads, each champion's
    /// kit out of the hero corpus `heroes_json`, and the reference tables
    /// out of artifact-stat-ranges.json (`stat_ranges`). The ONE builder
    /// src-tauri and the store_run tool share, so the tool scores what the
    /// app scores.
    pub fn from_surface(heroes_json: &str, stat_ranges: &Value) -> Self {
        let s = gamelink::surface::surface();
        let a = &s.artifacts;
        let mut slot_ids: Vec<u8> = a.slots.keys().filter_map(|k| k.parse().ok()).collect();
        slot_ids.sort_unstable();
        let mut rules = GameRules {
            fixed_scale: s.battle.fixed_scale,
            decode_grid: s.battle.decode_grid,
            hero_id_divisor: s.battle.skill_kit.hero_id_divisor,
            skill_id_divisor: s.battle.skill_kit.skill_id_divisor,
            metamorph_form_digit: s.battle.skill_kit.metamorph_form_digit,
            cooldown_book: s.static_data.skill_type.cooldown_bonus_type.clone(),
            kits: kits_from_hero_corpus(heroes_json),
            stat_axes: stat_axes_from(|id| {
                a.stat_kinds
                    .get(&id.to_string())
                    .cloned()
                    .or_else(|| a.anomalous_stat_kinds.get(&id.to_string()).map(|k| k.key.clone()))
            }),
            ignore_def_field: s.battle.stat_roles.ignore_defence.clone(),
            slot_ids,
            main_stats: a
                .main_stats
                .iter()
                .filter_map(|(k, v)| k.parse().ok().map(|k| (k, v.clone())))
                .collect(),
            slot_unlock_ascension: a
                .slot_unlock_ascension
                .iter()
                .filter_map(|(k, v)| k.parse().ok().map(|k| (k, *v)))
                .collect(),
            slot_unlock_rank: a
                .slot_unlock_rank
                .iter()
                .filter_map(|(k, v)| k.parse().ok().map(|k| (k, *v)))
                .collect(),
            ascend_values: HashMap::new(),
            glyph_max: HashMap::new(),
            main_by_level: HashMap::new(),
            ascend_by_level: HashMap::new(),
            max_level: 16,
            ascend_min_level: 12,
            raise_caps: RaiseCaps {
                max_level: s.static_data.hero_type.max_level,
                max_grade: s.static_data.hero_type.max_grade,
                ascend_from_grade: s.static_data.hero_type.ascend_from_grade,
            },
        };
        rules.load_stat_ranges(stat_ranges);
        rules
    }

    /// Fills every reference-table slice (ascension values, glyph ceilings,
    /// the by-level tables, level rules) from the distilled
    /// artifact-stat-ranges.json document — the ONE parser every host
    /// (src-tauri, the store_run fixture tool) shares. Absent blocks leave
    /// their slice empty; absent level rules keep the defaults (16 / 12).
    pub fn load_stat_ranges(&mut self, root: &Value) {
        fn leaf(v: &Value) -> Option<f64> {
            v.as_f64()
        }
        fn map3<K1, K2>(
            v: Option<&Value>,
            k1: impl Fn(&str) -> Option<K1>,
            k2: impl Fn(&str) -> Option<K2>,
            leaf: impl Fn(&Value) -> Option<f64> + Copy,
        ) -> HashMap<K1, HashMap<K2, HashMap<String, f64>>>
        where
            K1: std::hash::Hash + Eq,
            K2: std::hash::Hash + Eq,
        {
            let mut out = HashMap::new();
            let Some(o1) = v.and_then(Value::as_object) else { return out };
            for (a, v1) in o1 {
                let (Some(a), Some(o2)) = (k1(a), v1.as_object()) else { continue };
                let mut m1 = HashMap::new();
                for (b, v2) in o2 {
                    let (Some(b), Some(o3)) = (k2(b), v2.as_object()) else { continue };
                    m1.insert(
                        b,
                        o3.iter().filter_map(|(k, v)| leaf(v).map(|v| (k.clone(), v))).collect(),
                    );
                }
                out.insert(a, m1);
            }
            out
        }
        fn map4<K1, K2>(
            v: Option<&Value>,
            k1: impl Fn(&str) -> Option<K1>,
            k2: impl Fn(&str) -> Option<K2>,
        ) -> HashMap<K1, HashMap<K2, HashMap<String, HashMap<i64, f64>>>>
        where
            K1: std::hash::Hash + Eq,
            K2: std::hash::Hash + Eq,
        {
            let mut out = HashMap::new();
            let Some(o1) = v.and_then(Value::as_object) else { return out };
            for (a, v1) in o1 {
                let (Some(a), Some(o2)) = (k1(a), v1.as_object()) else { continue };
                let mut m1 = HashMap::new();
                for (b, v2) in o2 {
                    let (Some(b), Some(o3)) = (k2(b), v2.as_object()) else { continue };
                    let mut m2: HashMap<String, HashMap<i64, f64>> = HashMap::new();
                    for (var, by_step) in o3 {
                        let Some(steps) = by_step.as_object() else { continue };
                        m2.insert(
                            var.clone(),
                            steps
                                .iter()
                                .filter_map(|(k, v)| Some((k.parse::<i64>().ok()?, v.as_f64()?)))
                                .collect(),
                        );
                    }
                    m1.insert(b, m2);
                }
                out.insert(a, m1);
            }
            out
        }
        let slot = |s: &str| s.parse::<u8>().ok();
        let rank = |s: &str| s.parse::<i64>().ok();
        self.ascend_values = map3(root.get("ascend"), slot, rank, leaf);
        self.glyph_max = {
            let mut out: HashMap<i64, HashMap<String, f64>> = HashMap::new();
            if let Some(by_rank) = root.get("glyph").and_then(Value::as_object) {
                for (r, by_var) in by_rank {
                    let (Ok(r), Some(by_var)) = (r.parse::<i64>(), by_var.as_object()) else {
                        continue;
                    };
                    out.insert(
                        r,
                        by_var
                            .iter()
                            .filter_map(|(k, band)| {
                                band.get("realMax").and_then(Value::as_f64).map(|v| (k.clone(), v))
                            })
                            .collect(),
                    );
                }
            }
            out
        };
        self.main_by_level = map4(root.get("mainByLevel"), rank, slot);
        self.ascend_by_level = map4(root.get("ascendByLevel"), slot, rank);
        let rule = |k: &str, dflt: i64| {
            root.get("levelRules").and_then(|r| r.get(k)).and_then(Value::as_i64).unwrap_or(dflt)
        };
        self.max_level = rule("maxLevel", 16);
        self.ascend_min_level = rule("ascendMinLevel", 12);
    }
}

// ---------------------------------------------------------------------------
// decoded account (the slice the optimizer needs — display stays TS-side)
// ---------------------------------------------------------------------------

/// Where one of a piece's stat lines came from — the provenance the
/// theorycraft transforms need (glyph floors touch substats only, the
/// ascension override swaps exactly the ascension bonus line).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LineKind {
    Primary,
    Sub,
    Ascend,
}

#[derive(Debug, Clone)]
pub struct DecodedPiece {
    pub piece: Piece,
    pub level: i64,
    /// Gear rank (rankId, stars 1..6) — the ascension theorycraft's value
    /// ceiling depends on it (and the slot).
    pub rank: i64,
    /// Per-line provenance, aligned with `piece.lines`.
    pub line_kinds: Vec<LineKind>,
    /// Per-line glyph share (same scaled units as the line value), aligned
    /// with `piece.lines` — 0 where no glyph is socketed.
    pub glyphs: Vec<f64>,
    /// Artifact-ascension level (0 = not ascended).
    pub ascend_level: i64,
    /// "statId:flat|pct" of the primary (None when the row had no primary).
    pub main_key: Option<String>,
    /// The primary's PURE stat value (scaled; no mythical/glyph extras) — the
    /// level transform swaps exactly this share of the primary line, keeping
    /// any extras the line carries.
    pub main_stat_value: f64,
    /// Champion instance wearing it (None = vault).
    pub owner: Option<i64>,
    /// HeroFraction enum value an accessory is locked to (0 = unrestricted).
    /// Validated live: every worn faction-locked piece matches its
    /// wearer's faction under SSOT `artifacts.factions`.
    pub required_faction: i64,
    /// UNCLAIMED gear sitting in the inbox — the account does not own it yet,
    /// so it stays out of a run unless `UiPoolConfig::inbox_gear` asks for it.
    pub inbox: bool,
}

#[derive(Debug, Clone)]
pub struct DecodedChampion {
    pub id: i64,
    pub type_id: i64,
    /// Potion-ascension rank (typeId variant offset) — gates accessory slots.
    pub ascension: i64,
    /// Star rank (the game's `Grade`) — gates the Ring slot (rank ≥ 4).
    pub rank: i64,
    /// Champion level (formulas read it; 0 when the row lacked it).
    pub level: i64,
    /// Double-ascension (blessing) grade — blessing formulas scale on it.
    pub blessing: i64,
    /// WHICH blessing (BlessingTypeId; 0 = none/pre-capture) — the effect
    /// rows map it to its 600xxx grant skill via [`blessing_skill_map`].
    pub blessing_id: i64,
    /// HeroRarity enum value (Common 1 … Mythical 6) — the awakening rank
    /// table is keyed by it ([`awakening_lines`]).
    pub rarity: i64,
    pub base: Option<[f64; STATS]>,
    pub total: Option<[f64; STATS]>,
    pub artifacts: Option<[f64; STATS]>,
    /// Non-gear Ignore-DEF fraction (total − artifacts on the SSOT
    /// ignore-DEF sheet field — outside the 8 gear axes).
    pub ignore_def_other: f64,
    /// Learned mastery ids (500xxx) from the sync — empty until captured.
    pub masteries: Vec<i64>,
    /// Oracle CalcMasteriesBonus sheet (stat nodes + Lore-of-Steel term for
    /// the CURRENTLY equipped gear) — None until captured.
    pub masteries_bonus: Option<[f64; STATS]>,
    /// Metamorph form-2 sheets (Mythicals; None until captured with a
    /// form-aware sync) — the alt form has its OWN base stats.
    pub alt: Option<Box<AltFormSheets>>,
    /// The relic she WEARS (the activated one — a hero may hold several),
    /// from the roster row: None when she wears none. Its level is what
    /// turns the corpus's named stats into values ([`relic_stat_lines`]), so
    /// it travels with the type id.
    pub relic: Option<WornRelic>,
    /// The gemstones in the relic she wears, slot by slot in the game's
    /// order (`relic.stones`): empty with no relic, a relic with no slots,
    /// or a roster synced before the reader sent them.
    pub relic_stones: Vec<RelicSlot>,
    /// Her skills' BOOKED levels from the roster row (`skills`, both
    /// metamorph kits) — what the damage track scores at when the Scenario's
    /// "Max booked" is off ([`scored_skill_level`]). A skill not listed
    /// reads at max; a row with no list at all (not a shape the plugin
    /// writes — a resync fills it) is simply empty, never an error.
    pub skills: Vec<SkillLevel>,
}

/// One of a champion's skills at the level she has booked it to.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SkillLevel {
    pub type_id: i64,
    pub level: i64,
}

/// A worn relic as the stat fold needs it: WHICH (joins relics.json) and at
/// what LEVEL — the oracle folded its lines into the captured total at that
/// level, so that is the reading a theorycraft swap must take back out.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct WornRelic {
    pub type_id: i64,
    pub level: i64,
}

/// One gem slot of a worn relic: its shape (the game's enum name) and the
/// KIND of gemstone in it (relics.json `stones[].id`), None when empty.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RelicSlot {
    pub shape: String,
    pub type_id: Option<i64>,
}

/// The form-2 slice of an oracle capture (same semantics as the form-1
/// fields on [`DecodedChampion`]).
#[derive(Debug, Clone)]
pub struct AltFormSheets {
    pub base: Option<[f64; STATS]>,
    pub total: Option<[f64; STATS]>,
    pub artifacts: Option<[f64; STATS]>,
    pub ignore_def_other: f64,
    pub masteries_bonus: Option<[f64; STATS]>,
}

#[derive(Debug, Clone)]
pub struct DecodedAccount {
    pub pieces: Vec<DecodedPiece>,
    pub champions: Vec<DecodedChampion>,
    /// heroId → app-own tag ids the champion carries (the `champions` side
    /// of the tags family; the gear side is the frontend's business).
    pub tag_members: HashMap<i64, Vec<i64>>,
}

fn as_f64(v: &Value) -> f64 {
    v.as_f64().unwrap_or(0.0)
}

/// One decoded `Fixed`, snapped to the SSOT's grid (`battle.decodeGrid`).
///
/// Q32.32 is binary, so a designer's 5% arrives as 0.049999999813735485 —
/// every value a hair LOW, and the shortfall ACCUMULATES over a sum. A
/// champion at exactly 100% C.RATE then reads 0.99999999743886292 and fails
/// her own `min CR = 1.0` floor, which threw out the best build the search
/// had (Bellower). Snapping at the decode boundary fixes the
/// whole class once, rather than an epsilon at every comparison.
///
/// Measured over 41,663 stat lines on three accounts: percent lines land
/// within 9.4e-10 of the 1e-4 grid and absolute lines are exact integers, so
/// this recovers the designer's number with ~6 orders of margin and can never
/// merge two distinct engine values. `grid <= 0` disables it (test fixtures
/// that build rules by hand).
pub fn snap_fixed(v: f64, grid: f64) -> f64 {
    if grid <= 0.0 || !v.is_finite() {
        return v;
    }
    (v * grid).round() / grid
}

/// One bridge stat block → a solver stat line (glyph + mythical + awakening
/// summed in; raw values divide by the fixed scale; zero lines drop) plus
/// the glyph's own share of that value (scaled units) — the theorycraft
/// transforms need it separable.
///
/// Every part is decoded through [`snap_fixed`], and the line's total is
/// snapped ONCE MORE after the glyph joins: two grid-clean values still sum
/// off-grid in binary (`0.1 + 0.2 == 0.30000000000000004`), which is the very
/// class the snap exists to remove.
fn decode_block(block: &Value, scale: f64, grid: f64) -> Option<(StatLine, f64)> {
    let id = block.get("id")?.as_i64()?;
    let axis = crate::stat_id_to_axis(id)?;
    let mut glyph = snap_fixed(block.get("glyphValue").map(as_f64).unwrap_or(0.0) / scale, grid);
    // The three raw parts are ONE number in the game's eyes (a roll plus its
    // upgrades), so they sum before the snap — snapping each would round three
    // times and drift further than the dirt it removes.
    let mut value = snap_fixed(
        snap_fixed(
            (as_f64(block.get("statValue")?)
                + block.get("mValue").map(as_f64).unwrap_or(0.0)
                + block.get("rValue").map(as_f64).unwrap_or(0.0))
                / scale,
            grid,
        ) + glyph,
        grid,
    );
    // The game stores the damage-TAKEN anomalous family (ids 15..18) as
    // negative fractions; every one of the eight is a bonus, direction
    // lives in the stat identity — fold to magnitude (SSOT
    // `artifacts.anomalousStatKinds` comment). The glyph share folds WITH
    // the value: no anomalous glyph has been observed yet, but a negative
    // glyph share against a folded-positive value would double-count in
    // the glyph-floor path the day one ships.
    if axis >= crate::ANOM {
        value = value.abs();
        glyph = glyph.abs();
    }
    if value == 0.0 {
        return None;
    }
    Some((
        StatLine {
            stat: axis,
            flat: block.get("isAbsolute").and_then(Value::as_i64) == Some(1),
            value,
        },
        glyph,
    ))
}

fn main_key_of(primary: &Value) -> Option<String> {
    let id = primary.get("id")?.as_i64()?;
    let flat = primary.get("isAbsolute").and_then(Value::as_i64) == Some(1);
    Some(format!("{id}:{}", if flat { "flat" } else { "pct" }))
}

/// Oracle BattleStats sheet (engine field names) → axis array.
/// Snapped like every other decoded `Fixed` ([`snap_fixed`]) — the sync
/// decodes these, but a store synced BEFORE that snapping existed still holds
/// the raw Q32.32 dirt, and re-snapping a clean value is a no-op. Without it
/// a champion's base C.RATE stays 0.14999999990686774 and drags her total
/// under a 100% floor she actually meets.
fn sheet_to_axes(sheet: Option<&Value>, axes: &[String; STATS], grid: f64) -> Option<[f64; STATS]> {
    let map = sheet?.as_object()?;
    let mut out = [0.0; STATS];
    for (i, name) in axes.iter().enumerate() {
        out[i] = snap_fixed(map.get(name).and_then(Value::as_f64).unwrap_or(0.0), grid);
    }
    Some(out)
}

/// Decodes the four store families into the account slice the pool needs.
pub fn decode_account(
    artifacts: &Value,
    champions: &Value,
    bonuses: &Value,
    tags: &Value,
    rules: &GameRules,
) -> DecodedAccount {
    let empty = Vec::new();
    let artifact_rows = artifacts.get("artifacts").and_then(Value::as_array).unwrap_or(&empty);
    let champion_rows = champions.get("champions").and_then(Value::as_array).unwrap_or(&empty);

    let mut owner_of: HashMap<i64, i64> = HashMap::new();
    for c in champion_rows {
        let Some(cid) = c.get("id").and_then(Value::as_i64) else {
            continue;
        };
        if let Some(equipped) = c.get("artifacts").and_then(Value::as_object) {
            for aid in equipped.values().filter_map(Value::as_i64) {
                if aid > 0 {
                    owner_of.insert(aid, cid);
                }
            }
        }
    }

    let mut pieces = Vec::new();
    for row in artifact_rows {
        let (Some(id), Some(slot), Some(set)) = (
            row.get("id").and_then(Value::as_i64),
            row.get("kindId").and_then(Value::as_i64),
            row.get("setKindId").and_then(Value::as_i64),
        ) else {
            continue;
        };
        let mut lines = Vec::new();
        let mut line_kinds = Vec::new();
        let mut glyphs = Vec::new();
        let mut push = |kind: LineKind, decoded: Option<(StatLine, f64)>| {
            if let Some((line, glyph)) = decoded {
                lines.push(line);
                line_kinds.push(kind);
                glyphs.push(glyph);
            }
        };
        if let Some(p) = row.get("primary").filter(|v| !v.is_null()) {
            push(LineKind::Primary, decode_block(p, rules.fixed_scale, rules.decode_grid));
        }
        for b in row.get("secondary").and_then(Value::as_array).unwrap_or(&empty) {
            push(LineKind::Sub, decode_block(b, rules.fixed_scale, rules.decode_grid));
        }
        if let Some(a) = row.get("ascend").filter(|v| !v.is_null()) {
            push(LineKind::Ascend, decode_block(a, rules.fixed_scale, rules.decode_grid));
        }
        let ascend_level = row.get("ascendLevel").and_then(Value::as_i64).unwrap_or(0);
        pieces.push(DecodedPiece {
            piece: Piece { id, slot: slot as u8, set, lines, ascend_variant: None, shape: None },
            level: row.get("level").and_then(Value::as_i64).unwrap_or(0),
            rank: row.get("rankId").and_then(Value::as_i64).unwrap_or(0),
            line_kinds,
            glyphs,
            ascend_level,
            main_key: row.get("primary").filter(|v| !v.is_null()).and_then(main_key_of),
            main_stat_value: snap_fixed(
                row.get("primary").and_then(|p| p.get("statValue")).map(as_f64).unwrap_or(0.0)
                    / rules.fixed_scale,
                rules.decode_grid,
            ),
            owner: owner_of.get(&id).copied(),
            required_faction: row.get("requiredFraction").and_then(Value::as_i64).unwrap_or(0),
            // Absent on owned pieces — the reader emits it only when true.
            inbox: row.get("inbox").and_then(Value::as_bool).unwrap_or(false),
        });
    }

    let hero_caps = bonuses.get("heroes").and_then(Value::as_object);
    // Snapped exactly like `sheet_to_axes` — this reads the SAME sheets, just
    // one named field instead of the axis array, so leaving it raw would let
    // the Q32.32 dirt back in on the one axis (IgnoreDefence) that rides the
    // damage model's mitigation term, and a difference of two raw values
    // doubles it.
    let sheet_field = |sheet: Option<&Value>, field: &str| -> f64 {
        snap_fixed(
            sheet.and_then(|s| s.get(field)).and_then(Value::as_f64).unwrap_or(0.0),
            rules.decode_grid,
        )
    };
    let champs = champion_rows
        .iter()
        .filter_map(|c| {
            let id = c.get("id").and_then(Value::as_i64)?;
            let type_id = c.get("typeId").and_then(Value::as_i64)?;
            let cap = hero_caps.and_then(|m| m.get(&id.to_string()));
            let divisor = rules.hero_id_divisor.max(1);
            Some(DecodedChampion {
                id,
                type_id,
                ascension: type_id - (type_id / divisor) * divisor,
                rank: c.get("grade").and_then(Value::as_i64).unwrap_or(0),
                level: c.get("level").and_then(Value::as_i64).unwrap_or(0),
                blessing: c
                    .get("doubleAscend")
                    .and_then(|d| d.get("grade"))
                    .and_then(Value::as_i64)
                    .unwrap_or(0),
                blessing_id: c
                    .get("doubleAscend")
                    .and_then(|d| d.get("blessingId"))
                    .and_then(Value::as_i64)
                    .unwrap_or(0),
                rarity: c.get("rarity").and_then(Value::as_i64).unwrap_or(0),
                base: sheet_to_axes(
                    cap.and_then(|c| c.get("base")),
                    &rules.stat_axes,
                    rules.decode_grid,
                ),
                total: sheet_to_axes(
                    cap.and_then(|c| c.get("total")),
                    &rules.stat_axes,
                    rules.decode_grid,
                ),
                artifacts: sheet_to_axes(
                    cap.and_then(|c| c.get("artifacts")),
                    &rules.stat_axes,
                    rules.decode_grid,
                ),
                ignore_def_other: sheet_field(
                    cap.and_then(|c| c.get("total")),
                    &rules.ignore_def_field,
                ) - sheet_field(
                    cap.and_then(|c| c.get("artifacts")),
                    &rules.ignore_def_field,
                ),
                // From the ROSTER ROW, the same source `model.ts` reads: the
                // row is re-read every sync, while a capture is reused until
                // something on the row moves. Reading the capture left a
                // champion whose masteries changed — or who was never
                // captured with any — showing her picks in the card's strip
                // (TS, from the row) and NO "in this battle" rows at all
                // (here, from the stale capture). Two copies of the same
                // champion with identical masteries then disagreed (two
                // Tarases). A row without the list
                // reads as none learned.
                masteries: c
                    .get("masteries")
                    .and_then(Value::as_array)
                    .map(|a| a.iter().filter_map(Value::as_i64).collect())
                    .unwrap_or_default(),
                masteries_bonus: sheet_to_axes(
                    cap.and_then(|c| c.get("masteries")),
                    &rules.stat_axes,
                    rules.decode_grid,
                ),
                alt: cap.and_then(|c| c.get("alt")).map(|a| {
                    Box::new(AltFormSheets {
                        base: sheet_to_axes(a.get("base"), &rules.stat_axes, rules.decode_grid),
                        total: sheet_to_axes(a.get("total"), &rules.stat_axes, rules.decode_grid),
                        artifacts: sheet_to_axes(
                            a.get("artifacts"),
                            &rules.stat_axes,
                            rules.decode_grid,
                        ),
                        ignore_def_other: sheet_field(a.get("total"), &rules.ignore_def_field)
                            - sheet_field(a.get("artifacts"), &rules.ignore_def_field),
                        masteries_bonus: sheet_to_axes(
                            a.get("masteries"),
                            &rules.stat_axes,
                            rules.decode_grid,
                        ),
                    })
                }),
                // The bridge's relic block (ChampionReader): the ACTIVATED
                // one is the worn one, and a block that says it is not
                // activated is a relic she owns but does not wear.
                relic: c.get("relic").and_then(|r| {
                    if r.get("activated").and_then(Value::as_bool) == Some(false) {
                        return None;
                    }
                    Some(WornRelic {
                        type_id: r.get("typeId").and_then(Value::as_i64)?,
                        level: r.get("level").and_then(Value::as_i64).unwrap_or(0),
                    })
                }),
                // The worn relic's slots (ChampionReader `stones`), only for
                // the relic she wears — the same test as above.
                relic_stones: c
                    .get("relic")
                    .filter(|r| r.get("activated").and_then(Value::as_bool) != Some(false))
                    .and_then(|r| r.get("stones"))
                    .and_then(Value::as_array)
                    .map(|list| {
                        list.iter()
                            .map(|s| RelicSlot {
                                shape: s
                                    .get("shape")
                                    .and_then(Value::as_str)
                                    .unwrap_or_default()
                                    .to_owned(),
                                type_id: s.get("typeId").and_then(Value::as_i64).filter(|t| *t > 0),
                            })
                            .collect()
                    })
                    .unwrap_or_default(),
                // The bridge's skill list (ChampionReader): {typeId, level}
                // per kit skill. A malformed entry is skipped, a missing list
                // is empty — garbage never panics, it reads as "at max".
                skills: c
                    .get("skills")
                    .and_then(Value::as_array)
                    .map(|list| {
                        list.iter()
                            .filter_map(|s| {
                                Some(SkillLevel {
                                    type_id: s.get("typeId").and_then(Value::as_i64)?,
                                    level: s.get("level").and_then(Value::as_i64).unwrap_or(1),
                                })
                            })
                            .collect()
                    })
                    .unwrap_or_default(),
            })
        })
        .collect();

    let mut tag_members = HashMap::new();
    if let Some(members) = tags.get("champions").and_then(Value::as_object) {
        for (hero, list) in members {
            if let (Ok(id), Some(arr)) = (hero.parse::<i64>(), list.as_array()) {
                tag_members.insert(id, arr.iter().filter_map(Value::as_i64).collect());
            }
        }
    }

    DecodedAccount { pieces, champions: champs, tag_members }
}

/// The app-wide stat-variant key ("statId:flat|pct") of a line — the same
/// vocabulary slot mains, glyph floors and ascension picks all speak. The
/// id is the stat-block id (anomalous axes map back to ids 11..18).
pub fn stat_variant_key(stat: usize, flat: bool) -> String {
    format!("{}:{}", crate::axis_to_stat_id(stat), if flat { "flat" } else { "pct" })
}

/// The axis → name table from ONE id-resolving closure — the shared
/// constructor every host's `GameRules` uses. Classic axes resolve to the
/// engine stat name (SSOT `artifacts.statKinds`), anomalous axes to their
/// cross-tool key (`artifacts.anomalousStatKinds` — no engine sheet field
/// exists for them, so oracle sheet reads correctly find nothing there).
pub fn stat_axes_from(name_of_id: impl Fn(i64) -> Option<String>) -> [String; STATS] {
    std::array::from_fn(|axis| name_of_id(crate::axis_to_stat_id(axis)).unwrap_or_default())
}

// ---------------------------------------------------------------------------
// UI settings (the per-champion JSON persisted by the frontend)
// ---------------------------------------------------------------------------

/// The priority slider's ceiling (mirrors TS `PRIORITY_MAX`) — also the
/// share a promoted tie-break objective takes (see [`solver_settings`]).
pub const PRIORITY_MAX: f64 = 100.0;

/// Clamped priority share 0..[`PRIORITY_MAX`] (mirrors TS
/// `normalizePriority`; non-finite reads as 0).
pub fn priority_share(v: f64) -> f64 {
    if v.is_finite() {
        v.round().clamp(0.0, PRIORITY_MAX)
    } else {
        0.0
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiStatConfig {
    pub priority: f64,
    #[serde(default)]
    pub min: Option<f64>,
    #[serde(default)]
    pub max: Option<f64>,
    #[serde(default)]
    pub cap: Option<f64>,
    /// Min/Max/Cap read this stat WITH the champion's own picked buffs.
    /// Off: the plain sheet. Damage and eHP count the
    /// picks either way — this decides only what the limits speak.
    #[serde(default)]
    pub with_buffs: bool,
}

/// What a slot contributes to a run: searched (candidates branch over it),
/// kept at its current piece (fixed into every build), or empty (treated as
/// unequipped).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SlotMode {
    Search,
    Current,
    Empty,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiSlotConfig {
    #[serde(default)]
    pub mode: Option<SlotMode>,
    #[serde(default)]
    pub mains: Vec<String>,
    /// Ascension theorycraft: CANDIDATE bonus stats ("statId:flat|pct") the
    /// search may apply to this slot's pieces — it picks the best per piece,
    /// valued at the piece's REAL ascend level from the by-level reference
    /// ([`GameRules::ascend_by_level`]; the max-ascension pool transform
    /// raises the level first). Empty = current ascension stats apply.
    #[serde(default)]
    pub ascend: Vec<String>,
    /// Score this slot's pieces WITHOUT their current ascension:
    /// theorycraft that ignores what is rolled there. The picks
    /// above, if any, are then tried as fresh ascensions (at the transform's
    /// target level when max ascension is on).
    #[serde(default)]
    pub ascend_none: bool,
}

impl UiSlotConfig {
    pub fn mode(&self) -> SlotMode {
        self.mode.unwrap_or(SlotMode::Search)
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiPoolConfig {
    pub others_gear: bool,
    #[serde(default)]
    pub excluded_champions: Vec<i64>,
    /// App-own tags whose champions' gear stays untouched.
    #[serde(default)]
    pub excluded_tags: Vec<i64>,
    /// Upgrade theorycraft: score every piece at level 16 — the primary at
    /// its milestone-16 value — which also makes it ascension-eligible.
    /// Where the primary's axis can HURT the run ([`harming_axes`]) the
    /// milestone steps above the real level all become candidates instead,
    /// and the search picks the level worth stopping at.
    #[serde(default)]
    pub level16: bool,
    /// Upgrade theorycraft: score pieces at their rank's max ascend level
    /// (rank caps ascension; needs level 12 — implied for lower pieces even
    /// without `level16`). The bonus stat is the piece's own, or the slot's
    /// configured "ascension to try" picks — and picks NARROW: with picks
    /// set, only picked stats are raised (an unpicked own stat rests at its
    /// real level). On a harming axis the intermediate ascend levels become
    /// candidates the same way.
    #[serde(default)]
    pub max_ascension: bool,
    /// Search UNCLAIMED inbox gear too. Off by default:
    /// a build made of gear the account does not own yet cannot
    /// be equipped, so it is not an answer to "what should I wear" — but
    /// planning around a reward about to be claimed is legitimate, hence the
    /// switch. Absent in stored settings, which reads as off.
    #[serde(default)]
    pub inbox_gear: bool,
    /// Piece ids barred from the SEARCHED pool. The frontend resolves its
    /// reasons — a protected TEAM's snapshot (worn or in the vault), gear
    /// tagged "never use" — into plain
    /// ids; the pool stays generic and only knows "not these". Kept slots
    /// are untouched: a piece the champion already wears and keeps is an
    /// explicit user choice, not a search candidate.
    #[serde(default)]
    pub excluded_pieces: Vec<i64>,
    /// The run queue's reservation ledger: barred exactly like
    /// `excluded_pieces`, but kept apart because it is QUEUE state, not the
    /// account's — a run's input digest leaves it out, so a result read back
    /// later is not called stale for gear the queue merely held at the time.
    #[serde(default)]
    pub reserved_pieces: Vec<i64>,
    /// If set, ONLY these piece ids may join the searched pool ("use only
    /// gear tagged …", resolved frontend-side). ANDs with every other
    /// filter; `None` = no narrowing.
    #[serde(default)]
    pub included_pieces: Option<Vec<i64>>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiSearchConfig {
    pub top_n: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiRequiredSet {
    pub set: i64,
    pub pieces: u32,
}

fn yes() -> bool {
    true
}

/// The Damage pseudo-stat's persisted config: its pool share, the skill it
/// scores (None = the champion's first damaging active skill, "A1"), the
/// crit reading, and the enemy the mitigation runs against.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiDamageConfig {
    #[serde(default)]
    pub priority: f64,
    #[serde(default)]
    pub skill_type_id: Option<i64>,
    /// The crit reading (default: score the crit hit,
    /// the UI prefills a min C.RATE floor of 100% alongside); "avg"
    /// weighs the crit at its capped chance, "never" scores the uncritted
    /// hit and reads neither crit stat.
    #[serde(default)]
    pub crit_mode: CritMode,
    /// Shields on the champion at cast, as a FRACTION of max HP (0 = none).
    /// Feeds `SHIELDS_SUM_VALUE` formulas (Titus A2); the %-of-HP form is
    /// what keeps them monotone — see the SSOT's `_shieldsComment`.
    #[serde(default)]
    pub own_shield: f64,
    /// FLAT shield value at cast (ally-cast shields that don't scale with
    /// the champion's HP) — when > 0 it replaces the % knob and gear HP
    /// genuinely dilutes shield-scaled damage (the probe's dilution model;
    /// such a run can't share the pool with eHP — `validate_damage_run`).
    #[serde(default)]
    pub own_shield_flat: f64,
    /// Count a worn set's shield (the Divine sets) in eHP, as if it were up.
    /// Off by default: the shield lasts a few turns
    /// and is renewed, so it is not always there.
    #[serde(default)]
    pub set_shields: bool,
    /// The champion's HP at cast as a FRACTION of max HP (1 = full). Reads
    /// into HP_PERC / CUR_HP formulas and the HP-gated masteries (Grim
    /// Resolve); the probe keeps the fraction across gear points, so
    /// CUR_HP-scaled forms stay linear.
    #[serde(default = "one")]
    pub own_hp: f64,
    /// Score every skill with all its books read (the default — a build is
    /// judged on the champion at her best); false = at the level she has
    /// actually booked each skill to ([`scored_skill_level`]).
    #[serde(default = "yes")]
    pub max_booked: bool,
    pub enemy: UiEnemy,
    /// Per-effect Never/%/Always choices (proposal §3), keyed by the grant
    /// skill id as a string. Absent effects take their prefill: the SSOT
    /// chance override, else the decoded corpus chance, else always.
    #[serde(default)]
    pub effects: HashMap<String, UiEffectSetting>,
    /// Scenario status effects ON THE CHAMPION (Increase ATK & co.) —
    /// resolved against the SSOT catalogue by [`fold_status_effects`].
    #[serde(default)]
    pub own_effects: Vec<UiEffectPick>,
    /// Scenario status effects on the configured enemy.
    #[serde(default)]
    pub enemy_effects: Vec<UiEffectPick>,
    /// Battle counts at cast for per-X ramp formulas (BUFF_COUNT,
    /// TRG_DEBUFF_COUNT, dead/alive allies, alive enemies).
    #[serde(default)]
    pub counts: UiCastCounts,
    /// The skill rotation: Some = the score is every
    /// skill's damage weighted by how often it is cast ([`rotation_casts`]);
    /// None = the one skill `skill_type_id` names — the shape every config
    /// saved before the rotation has, so it scores as it always did.
    #[serde(default)]
    pub rotation: Option<UiRotation>,
}

/// What the user changed about the rotation; everything left out takes the
/// default reading ([`rotation_casts`]).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiRotation {
    /// A skill's weight by skill type id, replacing its cooldown reading —
    /// relative, like a Stats priority: a form's casts are scaled to add up
    /// to its share of her turns.
    #[serde(default)]
    pub casts: HashMap<String, f64>,
    /// A Mythical's turns: true = she alternates, half in each form, and
    /// Metamorph is cast; false = she stays in the form being scored, so
    /// Metamorph is never cast and its turns go to her other skills.
    #[serde(default)]
    pub both_forms: bool,
}

/// The Scenario count knobs. Every field is optional — `None` = auto: the
/// buff/debuff counts follow the picked Scenario effects of that kind on
/// that side (the picks ARE the scenario), the board is the compile
/// default (a full 5v5, nobody dead). A number overrides — for buffs the
/// catalogue doesn't carry (Shield, marks) or emptier boards.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiCastCounts {
    #[serde(default)]
    pub own_buffs: Option<f64>,
    #[serde(default)]
    pub own_debuffs: Option<f64>,
    #[serde(default)]
    pub enemy_buffs: Option<f64>,
    #[serde(default)]
    pub enemy_debuffs: Option<f64>,
    #[serde(default)]
    pub alive_allies: Option<f64>,
    #[serde(default)]
    pub dead_allies: Option<f64>,
    #[serde(default)]
    pub alive_enemies: Option<f64>,
    /// Battle so far (None = the start of the fight, zero): enemies this
    /// champion killed, uses of the scored skill before this cast, hits she
    /// took from the target — Kill Streak, Methodical, Delay Death.
    #[serde(default)]
    pub kills: Option<f64>,
    #[serde(default)]
    pub skill_uses: Option<f64>,
    #[serde(default)]
    pub hits_taken: Option<f64>,
    /// Hits she already landed on THIS target (None = 0, the first hit —
    /// Ruthless Ambush).
    #[serde(default)]
    pub hits_on_target: Option<f64>,
}

/// [`UiCastCounts`] resolved to the concrete numbers the compile feeds the
/// evaluation contexts.
#[derive(Debug, Clone)]
pub struct CastCounts {
    pub own_buffs: f64,
    pub own_debuffs: f64,
    pub enemy_buffs: f64,
    pub enemy_debuffs: f64,
    pub battle: combat::BattleCtx,
}

impl UiCastCounts {
    /// The ONE auto-resolution every host shares: overrides win; otherwise
    /// buff/debuff counts count the picked effects of that kind (via the
    /// catalogue's `is_buff`), the board falls back to `base`.
    pub fn resolve(
        &self,
        own_picks: &[UiEffectPick],
        enemy_picks: &[UiEffectPick],
        folds: &StatusFolds,
        base: &combat::BattleCtx,
    ) -> CastCounts {
        let picked = |picks: &[UiEffectPick], buff: bool| -> f64 {
            picks.iter().filter(|p| folds.is_buff.get(&p.key) == Some(&buff)).count() as f64
        };
        CastCounts {
            own_buffs: self.own_buffs.unwrap_or_else(|| picked(own_picks, true)).max(0.0),
            own_debuffs: self.own_debuffs.unwrap_or_else(|| picked(own_picks, false)).max(0.0),
            enemy_buffs: self.enemy_buffs.unwrap_or_else(|| picked(enemy_picks, true)).max(0.0),
            enemy_debuffs: self
                .enemy_debuffs
                .unwrap_or_else(|| picked(enemy_picks, false))
                .max(0.0),
            battle: combat::BattleCtx {
                alive_allies: self.alive_allies.unwrap_or(base.alive_allies).max(1.0),
                dead_allies: self.dead_allies.unwrap_or(base.dead_allies).max(0.0),
                alive_enemies: self.alive_enemies.unwrap_or(base.alive_enemies).max(1.0),
                max_stamina: base.max_stamina,
                kills: self.kills.unwrap_or(base.kills).max(0.0),
                skill_uses: self.skill_uses.unwrap_or(base.skill_uses).max(0.0),
                hits_taken: self.hits_taken.unwrap_or(base.hits_taken).max(0.0),
                hits_on_target: self.hits_on_target.unwrap_or(base.hits_on_target).max(0.0),
                // The flags come from the SCENARIO, not from a knob — the
                // caller (`scenario_units`) pins them.
                is_pvp: base.is_pvp,
                is_default_skill: base.is_default_skill,
                enemy_hits_aoe: base.enemy_hits_aoe,
            },
        }
    }
}

/// One picked Scenario status effect: `key` joins the SSOT catalogue,
/// `tier` is the picked strength as a FRACTION (the catalogue's percent
/// tiers /100 — the model keeps fractions). `None` = the effect has no
/// strength tiers (on/off entries like Stun — never scored, so no fold
/// reads it).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiEffectPick {
    pub key: String,
    #[serde(default)]
    pub tier: Option<f64>,
}

/// One conditional effect's user choice: `mode` "never" | "chance" |
/// "always"; `chance` a fraction, meaningful in "chance" mode (absent =
/// the row's prefill applies).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiEffectSetting {
    pub mode: String,
    #[serde(default)]
    pub chance: Option<f64>,
}

/// The weight a row's channels fold at (0 = never … 1 = always). The
/// C.RATE idiom: the user's stored choice wins; otherwise the prefill —
/// override/decoded chance, else 1 (fires whenever its condition holds).
pub fn effect_weight(cfg: &UiDamageConfig, row: &ChampionEffectRow) -> f64 {
    match cfg.effects.get(&row.skill_id.to_string()) {
        Some(s) => match s.mode.as_str() {
            "never" => 0.0,
            "always" => 1.0,
            _ => s.chance.or(row.chance).unwrap_or(1.0).clamp(0.0, 1.0),
        },
        // Untouched: an INACTIVE row (the Scenario does not turn it on; its
        // channels are potential) counts nothing until the user says how
        // often it applies — the display prefills Never the same way.
        None if !row.active => 0.0,
        None => row.chance.unwrap_or(1.0).clamp(0.0, 1.0),
    }
}
/// What the configured enemy IS — the Scenario tab's three-way choice
/// (replacing the boss/champion boolean). Resolves
/// boss/minion-gated formula branches AND selects which anomalous
/// dealt-damage substats fold into the Damage objective: a boss is PvE
/// content with the boss flag (PvE + Boss dealt apply), a wave enemy is
/// PvE trash (a minion — PvE dealt applies), a PvP enemy is another
/// player's champion (PvP dealt applies).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EnemyKind {
    Boss,
    Wave,
    Pvp,
}

fn wave_kind() -> Option<EnemyKind> {
    Some(EnemyKind::Wave)
}

/// A stored place (null = Nowhere) read as "is it Live Arena". A place this
/// build does not know is no Live Arena, never an error.
fn place_is_live_arena<'de, D: serde::Deserializer<'de>>(d: D) -> Result<bool, D::Error> {
    let place = serde_json::from_value(Value::deserialize(d)?);
    Ok(matches!(place, Ok(FightPlace::LiveArena)))
}

/// A stored enemy kind, null included, read as a Wave enemy when absent.
fn kind_or_wave<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<EnemyKind>, D::Error> {
    Ok(Some(Option::<EnemyKind>::deserialize(d)?.unwrap_or(EnemyKind::Wave)))
}

/// The custom enemy (battle tab slice 1): HP feeds TRG-scaling formulas, DEF
/// the mitigation curve, level any level-reading formula. `kind` is the
/// three-way enemy identity above; absent = unknown, which keeps
/// boss/minion-gated branches honestly situational and folds no anomalous
/// dealt axis. `atk` feeds TRG_ATK/TRG_B_ATK reads — ATK-comparison gates
/// (Taras A2's double-vs-attackers) and target-ATK-scaled formulas; a
/// custom enemy has no gear split, so one value serves both the total and
/// the base read. 0 = unset → those gates take their floor branch, exactly
/// as before.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiEnemy {
    pub hp: f64,
    pub def: f64,
    pub level: i64,
    #[serde(default)]
    pub atk: f64,
    /// The enemy's own SPD, RES and ACC (TS `EnemyConfig`) — what formulas
    /// reading the TARGET's speed, resistance or accuracy see. 0 = not
    /// stated, the floor such a formula already took (the UI sent them and nothing read them).
    #[serde(default)]
    pub spd: f64,
    #[serde(default)]
    pub res: f64,
    #[serde(default)]
    pub acc: f64,
    /// The enemy's hits land on the whole team —
    /// what AoE-only damage-TAKEN cuts read: Blastproof, the Stalwart and
    /// Defiant sets. Off = single-target hits.
    #[serde(default)]
    pub hits_aoe: bool,
    /// Never "none": omitted or null reads as a Wave
    /// enemy, the default a scenario with nothing named fights. `None` is
    /// left for code that builds a unit without a scenario.
    #[serde(default = "wave_kind", deserialize_with = "kind_or_wave")]
    pub kind: Option<EnemyKind>,
    /// The enemy's place (TS `EnemyConfig.place`) is Live Arena — the one
    /// place the Live Arena gemstones count ([`champion_effect_rows`]).
    #[serde(default, rename = "place", deserialize_with = "place_is_live_arena")]
    pub live_arena: bool,
    /// Whether the fight is DUNGEON content — orthogonal to the enemy kind
    /// (a dungeon boss is both), so it rides its own flag and adds the
    /// dungeon anomalous axes on top of the kind's.
    #[serde(default)]
    pub dungeon: bool,
    /// DEF DESTROYED on the enemy at cast, as a fraction of its base DEF
    /// (Harima & co.: 15% of base per landed cast, ceiling per skill —
    /// `combat-rules.md`). Permanent for the fight, so it SUMS with the
    /// Decrease DEF debuff and the Cruelty shred on the base sheet — never a
    /// second multiplier.
    #[serde(default)]
    pub def_destroyed: f64,
    /// The CRUELTY blessing's shred on the enemy at cast, as a fraction of
    /// its base DEF (≈4% per hit, ceiling 40% on a wave enemy / 20% on a
    /// boss). Stat-only in the game — it never shows as an effect row — so
    /// it is its own knob beside the debuff, and it sums like the rest.
    #[serde(default)]
    pub cruelty: f64,
    /// The ENEMY's Ignore DEF as an attacker (Savage & co., a fraction) —
    /// what eHP against THIS attacker discounts our DEF by. Attacker-side
    /// only: it never touches our sheet, exactly as ours never touches the
    /// enemy's.
    #[serde(default)]
    pub ignore_def: f64,
    /// The enemy's HP at cast as a FRACTION of its max HP (1 = full) —
    /// what TRG_HP_PERC / TRG_CUR_HP read (Single Out, execute-style
    /// skills). Max HP itself stays `hp`.
    #[serde(default = "one")]
    pub hp_frac: f64,
    /// The target's clamp on damage that SCALES ON ITS MAX HP, as a fraction
    /// of its max HP — the boss "Almighty …" passives
    /// (docs/reference/data/max-hp-damage-caps.md). `None` = no clamp: wave
    /// enemies and PvP champions carry no such passive, and an unchosen kind
    /// must not invent one. The UI defaults it per kind from the SSOT and
    /// lets the user set the boss's real value (10% legacy / 5% modern).
    #[serde(default)]
    pub max_hp_cap: Option<f64>,
    /// The same clamp stated in HP rather than as a fraction — the second cap
    /// shape (SSOT `_maxHpDamageCapFlatComment`): the Demon Lord's flat
    /// 75,000, the Chimera's 100,000–200,000 by difficulty tier. `None` = the
    /// target states no absolute cap. A boss carries one shape or the other;
    /// when both are set the STRICTER binds, which keeps the estimate a
    /// ceiling either way.
    #[serde(default)]
    pub max_hp_cap_flat: Option<f64>,
    /// Whether [`Self::max_hp_cap_flat`] clamps the INITIAL formula value
    /// rather than the finished hit — true only for the Chimera, the one
    /// family whose description says "Initial incoming damage" (SSOT
    /// `capsInitialDamage`). It decides WHICH solver clamp the number rides:
    /// the formula-value one (`max_hp_hit_cap`) or the finished-hit one
    /// (`max_hp_final_cap`).
    #[serde(default)]
    pub max_hp_cap_flat_is_initial: bool,
}

impl UiEnemy {
    /// The enemy's LIVE DEF at cast: every reduction is a fraction of its
    /// BASE sheet and they SUM (measured — Cruelty 20% + destroyed
    /// 15% read as base × 0.65, not 0.80 × 0.85; `combat-rules.md`).
    /// `debuff_mult` is the folded Decrease/Increase DEF multiplier
    /// (`1 ± tier`, 1 = none); the sum floors at zero.
    pub fn live_def(&self, debuff_mult: f64) -> f64 {
        self.def * (debuff_mult - self.def_destroyed.max(0.0) - self.cruelty.max(0.0)).max(0.0)
    }

    /// The SSOT `content` values this scenario sits in — the enemy kind's
    /// own, plus `dungeon` when the fight is dungeon content. No kind
    /// chosen = no content, so nothing folds (the honest unknown).
    fn contents(&self) -> Vec<&'static str> {
        let mut out = match self.kind {
            Some(k) => k.contents(),
            None => return Vec::new(),
        };
        if self.dungeon {
            out.push("dungeon");
        }
        out
    }

    /// The anomalous SOLVER axes of one direction that this scenario folds
    /// — `Dealt` into the Damage objective, `Taken` into eHP.
    ///
    /// This crate parses no surface (module doc: pure JSON-in / data-out),
    /// so the SSOT's content/direction table is transcribed here as the
    /// id arithmetic below rather than read. The stat ids are contiguous by
    /// construction — `artifacts.anomalousStatKinds` lists the four
    /// contents in the SAME order for both directions (pve, pvp, boss,
    /// dungeon = ids 11..14 dealt, 15..18 taken) — so a content's offset
    /// within its family is all that differs. `ANOM_CONTENT_ORDER` in the
    /// tests pins that assumption against the SSOT.
    pub fn anom_axes(&self, direction: AnomDirection) -> Vec<usize> {
        let base = match direction {
            AnomDirection::Dealt => crate::ANOM,
            AnomDirection::Taken => crate::ANOM + 4,
        };
        let mut out: Vec<usize> = self
            .contents()
            .iter()
            .filter_map(|c| match *c {
                "pve" => Some(base),
                "pvp" => Some(base + 1),
                "boss" => Some(base + 2),
                "dungeon" => Some(base + 3),
                _ => None,
            })
            .collect();
        out.sort_unstable();
        out.dedup();
        out
    }
}

/// Which anomalous family a fold selects — `dealt` multiplies damage DEALT,
/// `taken` divides damage TAKEN (SSOT `artifacts._anomalousFoldComment`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AnomDirection {
    Dealt,
    Taken,
}

impl EnemyKind {
    /// The SSOT `content` values this enemy kind IS — a boss is PvE content
    /// carrying the boss tag, a wave enemy is PvE trash, a PvP enemy is
    /// another player's champion.
    fn contents(self) -> Vec<&'static str> {
        match self {
            EnemyKind::Boss => vec!["pve", "boss"],
            EnemyKind::Wave => vec!["pve"],
            EnemyKind::Pvp => vec!["pvp"],
        }
    }
}

/// The persisted per-champion optimizer settings, exactly as the frontend
/// stores them (unknown/legacy fields are ignored).
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiSettings {
    pub stats: Vec<UiStatConfig>,
    /// The worn sets' damage-TAKEN cuts in this run's fight — never stored,
    /// filled by [`apply_grant_ehp`] from the Scenario and carried into
    /// `Settings::set_taken` by [`solver_settings`].
    #[serde(skip)]
    pub set_taken: Vec<crate::SetTaken>,
    /// Her grants' damage-taken cuts gated on a stat comparison — never
    /// stored, filled by [`apply_grant_ehp`] and carried into
    /// `Settings::taken_gates` by [`solver_settings`].
    #[serde(skip)]
    pub taken_gates: Vec<crate::GearGate>,
    /// eHP's own priority slider (pseudo-stat, 0..PRIORITY_MAX) — ONE mode,
    /// the retired balanced/survival split collapsed into this share.
    #[serde(default)]
    pub ehp_priority: f64,
    /// The Damage pseudo-stat (None = never configured).
    #[serde(default)]
    pub damage: Option<UiDamageConfig>,
    #[serde(default)]
    pub required_sets: Vec<UiRequiredSet>,
    #[serde(default)]
    pub excluded_sets: Vec<i64>,
    /// Ordered tie breakers: "ehp" or a stat axis index (0..7).
    #[serde(default)]
    pub tie_breakers: Vec<Value>,
    /// Tie tolerance in PERCENT of the best score (0..20, the UI's slider):
    /// builds within it of the best rank by the tie breakers. Stored as the
    /// user typed it; [`solver_settings`] converts to the solver's fraction.
    #[serde(default)]
    pub tie_tolerance: f64,
    pub slots: HashMap<String, UiSlotConfig>,
    pub pool: UiPoolConfig,
    pub search: UiSearchConfig,
    /// Glyph theorycraft floors, keyed by glyphable substat kind
    /// ("statId:flat|pct"). Substat lines of that kind score with their
    /// glyph share raised to at least `value` — or set to exactly `value`
    /// under `exact` (0 + exact strips that kind's glyphs). Empty = the
    /// real glyphs apply.
    #[serde(default)]
    pub glyphs: HashMap<String, UiGlyphFloor>,
    /// Mastery theorycraft: None = the champion's real (synced) picks apply;
    /// a list = score with exactly these picks instead.
    #[serde(default)]
    pub masteries: Option<Vec<i64>>,
    /// Blessing theorycraft, same shape as `masteries`: None = the blessing
    /// the champion wears; Some(id) = score that one instead (Some(0) = as if
    /// she wore none). Absent in older stored settings, which is the default.
    #[serde(default)]
    pub blessing_id: Option<i64>,
    /// The awakening RANK to score at — None = her own. A rank is stat lines
    /// (by her rarity, [`awakening_lines`]) AND the `ownersDoubleAscendLevel`
    /// every blessing ladder reads, so both follow ([`apply_awakening_pick`]).
    #[serde(default)]
    pub blessing_grade: Option<i64>,
    /// Relic theorycraft, same shape. A champion wears ONE relic, so this is a
    /// single pick and not a per-piece choice. Scores the pick's combat
    /// effect AND its stat lines ([`apply_relic_pick`]).
    #[serde(default)]
    pub relic_id: Option<i64>,
    /// The level the relic theorycraft is read at — the level is what turns
    /// a relic's named stats into values. None = the pick's drop-rank
    /// ceiling ([`relic_default_level`]), or, with no pick, the worn relic's
    /// own level (i.e. nothing to change). With no pick and a level, the
    /// WORN relic is re-read at that level ("what if I levelled it").
    #[serde(default)]
    pub relic_level: Option<i64>,
    /// Gemstone theorycraft, one entry per gem slot of the scored relic:
    /// None = the slot keeps what it holds, Some(0) = empty, Some(kind) =
    /// that gemstone. The list itself None = every slot as worn
    /// ([`scored_stones`]).
    #[serde(default)]
    pub stone_picks: Option<Vec<Option<i64>>>,
    /// Metamorph form to score (1 = base, 2 = alt — Mythicals only; old
    /// stored settings deserialize to 1).
    #[serde(default = "default_form")]
    pub form: u32,
    /// Score her raised to max level, rank and ascension
    /// ([`apply_max_ascended`]) — her real progress when false.
    #[serde(default)]
    pub max_ascended: bool,
    /// With `max_ascended`: a level to score at instead of the top (None = top).
    #[serde(default)]
    pub ascended_level: Option<i64>,
    /// With `max_ascended`: an ascension to score at instead of the top
    /// (None = top; clamped to her top).
    #[serde(default)]
    pub ascended_ascension: Option<i64>,
    /// With `max_ascended`: a rank to score at instead of the top (None =
    /// top; clamped to her rarity's starting rank and the top).
    #[serde(default)]
    pub ascended_rank: Option<i64>,
    /// Where the fight happens and what the team brings to it — the leader's
    /// aura and the account's area-bonus row. Absent in older stored
    /// settings, and an absent one is bit-identical to before.
    #[serde(default)]
    pub context: UiContext,
}

fn default_form() -> u32 {
    1
}

/// The level, rank and ascension a champion is scored at with
/// `max_ascended` on (settings.ascendedLevel / ascendedRank /
/// ascendedAscension); None = the top of each.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct Raise {
    pub level: Option<i64>,
    pub rank: Option<i64>,
    pub ascension: Option<i64>,
}

/// The game's progress caps a [`Raise`] stays inside (SSOT
/// `staticData.heroType`: `maxLevel`, `maxGrade`, `ascendFromGrade`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct RaiseCaps {
    pub max_level: i64,
    pub max_grade: i64,
    /// The lowest rank a champion ascends at.
    pub ascend_from_grade: i64,
}

impl Raise {
    /// The (level, rank) to score at, inside the game's caps. Rank runs from
    /// `min_grade` (her rarity's starting rank: Common 1 … Mythical 6) to
    /// `max_grade`; the level from 1 to that rank's cap, `max_level` × rank
    /// / `max_grade` (10 a rank). An empty level is the cap: rank 4 alone
    /// scores level 40. The mirror of the UI's `scoredRaise`.
    pub fn level_rank(&self, caps: RaiseCaps, min_grade: i64) -> (i64, i64) {
        let top = caps.max_grade.max(1);
        let rank = self.rank.unwrap_or(top).clamp(min_grade.clamp(1, top), top);
        let cap = (caps.max_level * rank / top).max(1);
        (self.level.unwrap_or(cap).clamp(1, cap), rank)
    }

    /// The ascension to score at, inside the game's caps: no higher than
    /// her type's `top`, nor than her `rank` — a champion ascends only from
    /// `ascend_from_grade`, and only as far as her rank. An empty one is that
    /// cap. The mirror of the UI's `scoredRaise`.
    pub fn ascension_at(&self, caps: RaiseCaps, top: i64, rank: i64) -> i64 {
        let cap = top.min(if rank >= caps.ascend_from_grade { rank } else { 0 }).max(0);
        self.ascension.unwrap_or(cap).clamp(0, cap)
    }

    /// The (type id, level, rank) to raise champion type `type_id` (rarity
    /// `min_grade`) to: her level and rank ([`Self::level_rank`]) and the
    /// variant of her capped ascension ([`Self::ascension_at`],
    /// [`ascended_variant`]) among the hero corpus `ids`. What
    /// [`apply_max_ascended`] takes — src-tauri and the store_run tool both.
    pub fn resolve(
        &self,
        rules: &GameRules,
        ids: &[i64],
        type_id: i64,
        min_grade: i64,
    ) -> (i64, i64, i64) {
        let (caps, div) = (rules.raise_caps, rules.hero_id_divisor.max(1));
        let (level, rank) = self.level_rank(caps, min_grade);
        let top = top_variant(ids.iter().copied(), type_id, div) % div;
        let ty = ascended_variant(ids, type_id, div, Some(self.ascension_at(caps, top, rank)));
        (ty, level, rank)
    }
}

impl UiSettings {
    /// The raise to apply to her; None with the switch off.
    pub fn ascended(&self) -> Option<Raise> {
        self.max_ascended.then_some(Raise {
            level: self.ascended_level,
            rank: self.ascended_rank,
            ascension: self.ascended_ascension,
        })
    }
}

/// Team & account context: gear-INDEPENDENT bonuses that shift the champion's
/// own sheet before a single piece is scored.
///
/// Neither is in the captured oracle sheet, and neither can be: the sheet is
/// computed for the champion ALONE (no leader) and is area-independent (one
/// sheet, not one per area). So these add, and adding them cannot
/// double-count what the capture already holds.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiContext {
    /// The leader-aura clauses that apply to this champion in this fight.
    /// There is no leader-skill read yet, so applicability (area, affinity)
    /// is the user's call when adding a line — a listed line always counts.
    #[serde(default)]
    pub aura: Vec<UiAuraLine>,
    /// SSOT `areas.list` key; None = no area picked, no area bonus folds.
    #[serde(default)]
    pub area: Option<String>,
    /// Hand-typed area-bonus rows per area key (track key -> value), until
    /// the account read lands. Percent tracks store FRACTIONS.
    #[serde(default)]
    pub area_bonuses: HashMap<String, HashMap<String, f64>>,
}

/// One aura clause: a stat axis and how much the leader adds to it.
///
/// What `amount` counts is the AXIS's, as in the game: on ACC and RES it is
/// flat points ([`aura_in_points`]); on every other axis a fraction, which
/// is a share of the champion's base — except on the crit axes, where it adds
/// to the crit fraction outright ([`StatLine::adds_directly`]).
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiAuraLine {
    pub axis: usize,
    pub amount: f64,
}

/// True on the axes whose aura adds flat POINTS: ACC and RES (every ACC and RES aura in the leader corpus is absolute).
/// Mirror of the frontend's `auraInPoints` (`src/optimizer/model.ts`).
pub fn aura_in_points(axis: usize) -> bool {
    axis == ACC || axis == RES
}

/// One glyphable substat kind's theorycraft floor.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiGlyphFloor {
    /// Floor value in solver units (fractions for percent kinds). None with
    /// `exact` = strip the glyphs (exactly 0); None without = untouched.
    #[serde(default)]
    pub value: Option<f64>,
    /// Score the glyph as exactly the floor, even where the real glyph is
    /// better — `exact` with an empty value strips the kind's glyphs (0).
    #[serde(default)]
    pub exact: bool,
}

impl UiGlyphFloor {
    /// The value this floor actually scores to, or None when it changes
    /// nothing. `exact` with no value means exactly 0 (strip the glyphs);
    /// a plain value means `max(real, value)`. Twin of TS
    /// `effectiveGlyphFloor`.
    pub fn effective(&self) -> Option<f64> {
        self.value.or(if self.exact { Some(0.0) } else { None })
    }
}

/// Whether the settings carry any piece-changing theorycraft (glyph floors,
/// an ascension pick, or a pool upgrade transform) — the UI's cue to mark
/// rendered pieces as theorycrafted variants.
pub fn theorycraft_active(ui: &UiSettings) -> bool {
    ui.glyphs.values().any(|f| f.effective().is_some())
        || ui.slots.values().any(|s| !s.ascend.is_empty())
        || ui.pool.level16
        || ui.pool.max_ascension
}

/// Axes where MORE can hurt this run — a stat max ceiling, plus HP under a
/// flat-shield Damage run (the solver's one sanctioned decreasing axis;
/// mirrors `relevance`'s harm mask). On these axes the upgrade transforms
/// must offer the intermediate milestones as candidates instead of jumping
/// straight to the max — a skill hurt by a too-high stat may be better off
/// with a half-leveled piece, and only the search can tell.
pub fn harming_axes(ui: &UiSettings) -> [bool; STATS] {
    let mut harm = [false; STATS];
    for (s, cfg) in ui.stats.iter().enumerate().take(STATS) {
        harm[s] = cfg.max.is_some();
    }
    if ui.damage.as_ref().is_some_and(|d| d.own_shield_flat > 0.0) {
        harm[HP] = true;
    }
    harm
}

/// The base piece with the settings' GLYPH floors applied (substat lines
/// only — ascension is handled by [`theorycraft_variants`]). A floor is
/// capped by what a SAME-RANK glyph can reach on this piece (rank cap from
/// `rules.glyph_max`) — a rank-N piece can't carry a higher-rank glyph. Same
/// shape as the real piece; a plain glyph-floor clone otherwise.
fn glyph_floored(dp: &DecodedPiece, ui: &UiSettings, rules: &GameRules) -> Piece {
    let mut piece = dp.piece.clone();
    // UNCLAIMED gear takes no glyphs — it can be
    // levelled once claimed, but never glyphed while it sits in the inbox. A
    // floor here would promise substats the piece cannot have.
    if dp.inbox {
        return piece;
    }
    for (i, line) in piece.lines.iter_mut().enumerate() {
        if dp.line_kinds.get(i) != Some(&LineKind::Sub) {
            continue;
        }
        let key = stat_variant_key(line.stat, line.flat);
        let Some(floor) = ui.glyphs.get(&key) else {
            continue;
        };
        let Some(v) = floor.effective() else { continue };
        // The rank cap: a glyph on this piece can't exceed its rank's real max.
        let cap =
            rules.glyph_max.get(&dp.rank).and_then(|by_var| by_var.get(&key)).copied().unwrap_or(v);
        let target = v.min(cap);
        let real = dp.glyphs.get(i).copied().unwrap_or(0.0);
        let scored = if floor.exact { target } else { real.max(target) };
        line.value += scored - real;
    }
    piece
}

/// The candidate pieces the run scores for one decoded piece — every copy
/// shares the real piece's id, and the search takes exactly one piece per
/// slot, so same-id variants compete and only the best is chosen. That IS
/// "pick the best upgrade/ascension for this piece". Three theorycrafts
/// compose here, all on top of the glyph-floored base:
///
///  - **Level** (`pool.level16`): the primary moves to its milestone-16
///    value (`GameRules::main_by_level`; extras like the mythical bonus ride
///    along untouched). Substat rolls the leveling would add are unknown and
///    deliberately NOT invented — scores are honest floors.
///  - **Ascension level** (`pool.max_ascension`): the bonus stat is valued
///    at the rank cap (`ascend_by_level`), for the piece's own stat — or the
///    slot's candidate stats where it has none. Ascension needs level 12, so
///    under-leveled pieces level to 12 even without `level16`.
///  - **Ascension stat** (per-slot `ascend` candidates): rerolls the bonus
///    stat, valued at the piece's REAL ascend level (or the transform's
///    target when `max_ascension` is on). Tagged in `ascend_variant`.
///
/// Where a changed axis can HURT the run ([`harming_axes`] — a stat max
/// ceiling, dilution-HP), jumping to the max would assume the wrong answer:
/// the intermediate milestones/ascend levels all become variants instead and
/// the exact search decides which upgrade is worth it. On help-only axes the
/// maxed variant weakly dominates the steps, so only it is emitted.
///
/// A value the reference tables never observed keeps the real state (honest
/// gap, never interpolated). With no theorycraft configured this is just
/// `[base]`. The TS side mirrors the display (`theorycraftPiece`).
pub fn theorycraft_variants(
    dp: &DecodedPiece,
    ui: &UiSettings,
    rules: &GameRules,
    harm: &[bool; STATS],
) -> Vec<Piece> {
    let mut base = glyph_floored(dp, ui, rules);
    let slot = dp.piece.slot;
    let slot_cfg = ui.slots.get(&slot.to_string());
    let candidates = slot_cfg.map(|c| c.ascend.as_slice()).unwrap_or(&[]);
    let cap = dp.rank.clamp(0, 6);
    let real_asc = dp.ascend_level.max(0);
    // "No ascension": the piece scores as never ascended — its ascension
    // line reads 0 (kept in place, so a picked stat replaces it there).
    let ascend_none = slot_cfg.is_some_and(|c| c.ascend_none);
    let cur_asc = if ascend_none { 0 } else { real_asc };

    // ---- level targets ---------------------------------------------------
    // The level the transforms want: 16, or just ascension-eligibility.
    let want_level = if ui.pool.level16 {
        Some(rules.max_level)
    } else if ui.pool.max_ascension && dp.level < rules.ascend_min_level {
        Some(rules.ascend_min_level)
    } else {
        None
    };
    let main_at = dp.line_kinds.iter().position(|k| *k == LineKind::Primary);
    let main_axis = main_at.map(|i| base.lines[i].stat);
    let main_table = dp
        .main_key
        .as_ref()
        .and_then(|key| rules.main_by_level.get(&dp.rank)?.get(&slot)?.get(key));
    // The milestone levels this piece scores at. Always contains the real
    // level; a reachable target adds steps (all of them on a harming main
    // axis, only the top one otherwise).
    let mut levels: Vec<i64> = vec![dp.level];
    if let (Some(target), Some(table), Some(axis)) = (want_level, main_table, main_axis) {
        let mut steps: Vec<i64> =
            table.keys().copied().filter(|&l| l > dp.level && l <= target).collect();
        steps.sort_unstable();
        if !steps.is_empty() {
            if harm[axis] {
                levels.extend(steps);
            } else {
                // The maxed step weakly dominates the rest — and the real level.
                levels = vec![*steps.last().unwrap()];
            }
        }
    }

    // ---- ascension machinery --------------------------------------------
    let ascend_at = dp.line_kinds.iter().position(|k| *k == LineKind::Ascend);
    if ascend_none {
        if let Some(at) = ascend_at {
            base.lines[at].value = 0.0;
        }
    }
    let real_key = if ascend_none {
        None
    } else {
        ascend_at.map(|i| stat_variant_key(base.lines[i].stat, base.lines[i].flat))
    };
    // Bonus value of `key` at ascend level `asc` — the by-level reference,
    // with the per-slot+rank ceiling table as the cap-level fallback (the
    // pre-by-level data may cover pairs the sample missed).
    let value_at = |key: &str, asc: i64| -> Option<f64> {
        let by_level = rules
            .ascend_by_level
            .get(&slot)
            .and_then(|by_rank| by_rank.get(&dp.rank))
            .and_then(|by_var| by_var.get(key))
            .and_then(|m| m.get(&asc));
        if let Some(v) = by_level {
            return Some(*v);
        }
        if asc == cap {
            return rules
                .ascend_values
                .get(&slot)
                .and_then(|by_rank| by_rank.get(&dp.rank))
                .and_then(|by_var| by_var.get(key))
                .copied();
        }
        None
    };
    // The ascend levels a stat on `axis` should be tried at, floored at
    // `from` (you can never un-ascend): the cap alone on a help-only axis,
    // every step on a harming one.
    let asc_targets = |axis: usize, from: i64| -> Vec<i64> {
        if !ui.pool.max_ascension || cap <= from {
            return Vec::new();
        }
        if harm[axis] {
            (from + 1..=cap).collect()
        } else {
            vec![cap]
        }
    };

    // ---- variant assembly ------------------------------------------------
    let mut out: Vec<Piece> = Vec::new();
    let mut push = |lvl: i64, asc: i64, line: Option<(usize, StatLine)>, tag: Option<&String>| {
        let mut v = base.clone();
        if lvl != dp.level {
            if let (Some(at), Some(table)) = (main_at, main_table) {
                if let Some(&pure) = table.get(&lvl) {
                    // Swap the pure stat share; extras (mythical bonus) ride.
                    v.lines[at].value += pure - dp.main_stat_value;
                }
            }
        }
        match line {
            Some((at, l)) if at < v.lines.len() => v.lines[at] = l,
            Some((_, l)) => v.lines.push(l),
            None => {}
        }
        v.ascend_variant = tag.cloned();
        if lvl != dp.level || asc != real_asc {
            v.shape = Some(crate::PieceShape { level: lvl, ascend: asc });
        }
        out.push(v);
    };

    // The slot's picks NARROW which ascension stats may score:
    // with picks configured, the max-ascension transform raises
    // only picked stats — a piece whose own stat isn't picked keeps it at
    // its real level (the resting floor) instead of competing raised.
    let own_pickable =
        candidates.is_empty() || real_key.as_ref().is_some_and(|k| candidates.contains(k));
    for &lvl in &levels {
        let ascendable = lvl >= rules.ascend_min_level;
        // (a) the piece's own ascension, untouched — the resting state at
        // this level. Skipped when a help-only raise of its own stat exists
        // (that variant weakly dominates it).
        let own_raises: Vec<(i64, f64)> = match (&real_key, ascend_at) {
            (Some(key), Some(_)) if ascendable && own_pickable => {
                let (stat, _) = parse_variant_key(key).unwrap_or((0, false));
                asc_targets(stat, cur_asc)
                    .into_iter()
                    .filter_map(|a| value_at(key, a).map(|v| (a, v)))
                    .collect()
            }
            _ => Vec::new(),
        };
        let own_dominated = !own_raises.is_empty()
            && real_key
                .as_ref()
                .and_then(|k| parse_variant_key(k))
                .is_some_and(|(stat, _)| !harm[stat]);
        if !own_dominated {
            push(lvl, cur_asc, None, None);
        }
        // (b) the piece's own stat raised to the target ascend level(s).
        if let (Some(key), Some(at)) = (&real_key, ascend_at) {
            if let Some((stat, flat)) = parse_variant_key(key) {
                for &(asc, value) in &own_raises {
                    push(lvl, asc, Some((at, StatLine { stat, flat, value })), None);
                }
            }
        }
        // (c) candidate ascension stats (the per-slot picks): a reroll at
        // the real ascend level, and/or the transform's target levels.
        for key in candidates {
            if Some(key) == real_key.as_ref() {
                continue; // already this stat — (a)/(b) cover it
            }
            let Some((stat, flat)) = parse_variant_key(key) else { continue };
            let at = ascend_at.unwrap_or(usize::MAX);
            let mut asc_levels: Vec<i64> = Vec::new();
            if cur_asc >= 1 {
                asc_levels.push(cur_asc); // reroll the stat, keep the level
            }
            if ascendable {
                asc_levels.extend(asc_targets(stat, cur_asc));
            }
            asc_levels.dedup();
            for asc in asc_levels {
                let Some(value) = value_at(key, asc) else { continue };
                push(lvl, asc, Some((at, StatLine { stat, flat, value })), Some(key));
            }
        }
    }
    if out.is_empty() {
        out.push(base);
    }
    out
}

/// "statId:flat|pct" → (axis, flat); None on malformed keys.
fn parse_variant_key(key: &str) -> Option<(usize, bool)> {
    let (id, kind) = key.split_once(':')?;
    let axis = crate::stat_id_to_axis(id.parse().ok()?)?;
    Some((axis, kind == "flat"))
}

// ---------------------------------------------------------------------------
// pool building
// ---------------------------------------------------------------------------

/// Why pieces fell out of the pool (counts per reason, for the Pool tab).
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DroppedCounts {
    pub slot_disabled: usize,
    pub ascension_locked: usize,
    /// Accessory locked to another faction — the champion can never wear it.
    pub faction_locked: usize,
    pub set_excluded: usize,
    /// Required sets fill every slot they can occupy — a piece of any other
    /// set could never be worn in those slots.
    pub set_not_required: usize,
    pub owner_excluded: usize,
    pub tag_protected: usize,
    /// Barred by id — a protected team's snapshot piece, "never use" gear
    /// tags, or the run queue's reservation ledger.
    pub piece_protected: usize,
    /// Outside the "use only gear tagged …" narrowing.
    pub tag_filtered: usize,
    pub main_not_allowed: usize,
    pub main_narrowed: usize,
    /// Unclaimed inbox gear, with "search inbox gear" off (the default).
    pub inbox_excluded: usize,
}

/// Why ONE piece fell out of the pool — the piece inspector's per-piece
/// twin of [`DroppedCounts`] (serialized as the camelCase reason name the
/// UI maps to copy).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DropReason {
    SlotDisabled,
    AscensionLocked,
    FactionLocked,
    SetExcluded,
    SetNotRequired,
    OwnerExcluded,
    TagProtected,
    PieceProtected,
    TagFiltered,
    MainNotAllowed,
    MainNarrowed,
    InboxExcluded,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PoolReport {
    /// Pieces the account owns.
    pub owned: usize,
    /// Pieces in the pool after every filter.
    pub total: usize,
    /// (slot id, candidate count) for every slot the game has.
    pub per_slot: Vec<(u8, usize)>,
    pub dropped: DroppedCounts,
    /// (piece id, reason) for every dropped piece — the inspector's
    /// "filtered out" verdicts (the counts above stay the summary).
    pub dropped_pieces: Vec<(i64, DropReason)>,
    /// Ids of the pooled pieces (the UI joins its own decoded rows for display).
    pub piece_ids: Vec<i64>,
    /// Ids of kept-slot (fixed) pieces riding along in every build.
    pub fixed_piece_ids: Vec<i64>,
}

/// The pool policy — a faithful port of the former TS `buildPool` (the TS
/// implementation is gone; this is the only one). Returns the searchable
/// pool, the kept-slot (fixed) pieces, and the report. `champion_faction` is
/// the champion's HeroFraction enum value (0 = unknown → every faction-locked
/// accessory is dropped; it could never be validated as wearable).
pub fn build_pool(
    acct: &DecodedAccount,
    champion_id: i64,
    champion_faction: i64,
    ui: &UiSettings,
    rules: &GameRules,
) -> (Vec<Piece>, Vec<Piece>, PoolReport) {
    let champ = acct.champions.iter().find(|c| c.id == champion_id);
    let ascension = champ.map(|c| c.ascension).unwrap_or(0);
    let rank = champ.map(|c| c.rank).unwrap_or(0);
    let tag_blocked = |owner: i64| {
        acct.tag_members
            .get(&owner)
            .is_some_and(|gs| gs.iter().any(|g| ui.pool.excluded_tags.contains(g)))
    };
    // Piece-id filters, resolved frontend-side (teams, gear tags, the run
    // queue's reservations) — sets, so the per-piece check stays O(1).
    let piece_barred: HashSet<i64> =
        ui.pool.excluded_pieces.iter().chain(&ui.pool.reserved_pieces).copied().collect();
    let piece_allowed: Option<HashSet<i64>> =
        ui.pool.included_pieces.as_ref().map(|only| only.iter().copied().collect());

    let mut pool = Vec::new();
    let mut fixed = Vec::new();
    let mut dropped = DroppedCounts::default();
    let mut dropped_pieces: Vec<(i64, DropReason)> = Vec::new();
    let harm = harming_axes(ui);
    for dp in &acct.pieces {
        let slot = dp.piece.slot;
        let slot_cfg = ui.slots.get(&slot.to_string());
        let mode = slot_cfg.map(|c| c.mode()).unwrap_or(SlotMode::Search);
        let mut note_drop = |d: &mut DroppedCounts, reason: DropReason| {
            match reason {
                DropReason::SlotDisabled => d.slot_disabled += 1,
                DropReason::AscensionLocked => d.ascension_locked += 1,
                DropReason::FactionLocked => d.faction_locked += 1,
                DropReason::SetExcluded => d.set_excluded += 1,
                DropReason::SetNotRequired => d.set_not_required += 1,
                DropReason::OwnerExcluded => d.owner_excluded += 1,
                DropReason::TagProtected => d.tag_protected += 1,
                DropReason::PieceProtected => d.piece_protected += 1,
                DropReason::TagFiltered => d.tag_filtered += 1,
                DropReason::MainNotAllowed => d.main_not_allowed += 1,
                DropReason::MainNarrowed => d.main_narrowed += 1,
                DropReason::InboxExcluded => d.inbox_excluded += 1,
            }
            dropped_pieces.push((dp.piece.id, reason));
        };
        if mode != SlotMode::Search {
            // A kept slot contributes exactly the piece the champion wears —
            // no filters apply to it (it is already on the champion).
            if mode == SlotMode::Current && dp.owner == Some(champion_id) {
                let variants = theorycraft_variants(dp, ui, rules, &harm);
                if variants.len() == 1 {
                    fixed.push(variants.into_iter().next().unwrap());
                } else {
                    // Ascension candidates make the kept piece a one-slot
                    // SEARCH over its variants (same id, differing ascension) —
                    // the solver keeps the piece but picks its best ascension.
                    pool.extend(variants);
                }
            } else {
                note_drop(&mut dropped, DropReason::SlotDisabled);
            }
            continue;
        }
        // Amulet/Banner unlock with the champion's ASCENSION rank, the Ring
        // with its STAR rank — two independent axes, and a locked slot never
        // contributes candidates for this champion. Scoring a ring the game
        // would refuse to equip produces a build that cannot be applied.
        if ascension < rules.slot_unlock_ascension.get(&slot).copied().unwrap_or(0)
            || rank < rules.slot_unlock_rank.get(&slot).copied().unwrap_or(0)
        {
            note_drop(&mut dropped, DropReason::AscensionLocked);
            continue;
        }
        // Faction-locked accessories only ever fit champions of that
        // faction — anything else can never be equipped, whatever its stats.
        if dp.required_faction != 0 && dp.required_faction != champion_faction {
            note_drop(&mut dropped, DropReason::FactionLocked);
            continue;
        }
        // Unclaimed gear: not ownable, not equippable, so out of the pool
        // unless the run explicitly asks to plan around it.
        if dp.inbox && !ui.pool.inbox_gear {
            note_drop(&mut dropped, DropReason::InboxExcluded);
            continue;
        }
        if ui.excluded_sets.contains(&dp.piece.set) {
            note_drop(&mut dropped, DropReason::SetExcluded);
            continue;
        }
        if let Some(owner) = dp.owner {
            if owner != champion_id {
                if !ui.pool.others_gear || ui.pool.excluded_champions.contains(&owner) {
                    note_drop(&mut dropped, DropReason::OwnerExcluded);
                    continue;
                }
                if tag_blocked(owner) {
                    note_drop(&mut dropped, DropReason::TagProtected);
                    continue;
                }
            }
        }
        // Barred by id — a protected team's snapshot piece (worn or in the
        // vault), "never use" gear tags, or a queue reservation. After the
        // owner checks so the report names the more specific reason first.
        if piece_barred.contains(&dp.piece.id) {
            note_drop(&mut dropped, DropReason::PieceProtected);
            continue;
        }
        // "Use only gear tagged …" — a whitelist over the searched pool.
        if piece_allowed.as_ref().is_some_and(|only| !only.contains(&dp.piece.id)) {
            note_drop(&mut dropped, DropReason::TagFiltered);
            continue;
        }
        // Main-stat legality + the user's per-slot narrowing.
        if let Some(main) = &dp.main_key {
            let legal = rules.main_stats.get(&slot);
            if legal.is_some_and(|l| !l.is_empty() && !l.contains(main)) {
                note_drop(&mut dropped, DropReason::MainNotAllowed);
                continue;
            }
            if slot_cfg.is_some_and(|c| !c.mains.is_empty() && !c.mains.contains(main)) {
                note_drop(&mut dropped, DropReason::MainNarrowed);
                continue;
            }
        }
        pool.extend(theorycraft_variants(dp, ui, rules, &harm));
    }

    // Full-cover required sets: when the residual
    // requirement — needed pieces minus what kept slots already wear — is at
    // least the number of searched slots that could supply a required-set
    // piece, every one of those slots MUST hold one, so a piece of any other
    // set there can never be worn, whatever its stats. Nine required pieces
    // over nine open slots is the obvious case; 4+2 over the six set-bearing
    // slots fires it too (accessories keep their candidates — no required
    // set reaches their slots).
    // Entries fold by set at their MAX — the solver checks each entry as an
    // independent ≥, so duplicates never add up (summing them here could
    // over-fire the prune).
    let mut req: Vec<(i64, u32)> = Vec::new();
    for r in &ui.required_sets {
        if r.pieces == 0 {
            continue;
        }
        match req.iter_mut().find(|(s, _)| *s == r.set) {
            Some((_, n)) => *n = (*n).max(r.pieces),
            None => req.push((r.set, r.pieces)),
        }
    }
    let is_req = |set: i64| req.iter().any(|&(s, _)| s == set);
    let residual: u32 = req
        .iter()
        .map(|&(set, need)| {
            let worn = fixed.iter().filter(|p| p.set == set).count() as u32;
            need.saturating_sub(worn)
        })
        .sum();
    if residual > 0 {
        let mut cover_slots: Vec<u8> =
            pool.iter().filter(|p| is_req(p.set)).map(|p| p.slot).collect();
        cover_slots.sort_unstable();
        cover_slots.dedup();
        if residual as usize >= cover_slots.len() {
            pool.retain(|p| {
                let dead = cover_slots.contains(&p.slot) && !is_req(p.set);
                if dead {
                    dropped.set_not_required += 1;
                    dropped_pieces.push((p.id, DropReason::SetNotRequired));
                }
                !dead
            });
        }
    }

    // The report counts PHYSICAL pieces — ascension theorycraft expands some
    // into several same-id variants in the search pool, but the pool tab /
    // inspector speak in real pieces. Dedup by id per slot.
    let mut seen_ids: std::collections::HashSet<i64> = std::collections::HashSet::new();
    let mut unique_ids: Vec<i64> = Vec::new();
    for p in &pool {
        if seen_ids.insert(p.id) {
            unique_ids.push(p.id);
        }
    }
    let per_slot = rules
        .slot_ids
        .iter()
        .map(|&s| {
            let mut ids = std::collections::HashSet::new();
            for p in pool.iter().filter(|p| p.slot == s) {
                ids.insert(p.id);
            }
            (s, ids.len())
        })
        .collect();
    let report = PoolReport {
        owned: acct.pieces.len(),
        total: unique_ids.len(),
        per_slot,
        dropped,
        dropped_pieces,
        piece_ids: unique_ids,
        fixed_piece_ids: fixed.iter().map(|p| p.id).collect(),
    };
    (pool, fixed, report)
}

/// Champion context + current totals from the oracle capture (None until a
/// sync captured all three sheets).
///
/// Masteries: with the masteries sheet captured, its whole contribution
/// (stat nodes + the current gear's Lore-of-Steel term) is REMOVED from
/// `other` and replaced by the PICKED masteries' stat nodes — computed from
/// the distilled defs, so theorycraft picks work — while a picked Lore of Steel
/// arms the set amplifier that the search applies to every CANDIDATE build's
/// sets (that is the fix for the stale current-gear amplification the old
/// `other = total − artifacts` carried). `picks` = None means the champion's
/// real synced picks. Without a masteries capture her real picks stay
/// lumped inside `other` (amplifier off) — unless `picks` names others: then
/// her real picks' stat nodes, computed from her synced list the same way,
/// are swapped for the picked ones, so a team's setup from another account
/// is scored as a whole rather than as its battle effects over her own
/// stats.
pub fn champion_ctx(
    acct: &DecodedAccount,
    champion_id: i64,
    mastery_defs: &[MasteryDef],
    picks: Option<&[i64]>,
    // Metamorph form to score (1 = base; 2 = the alt sheets — Mythicals).
    // Form 2 without a captured alt sheet is honestly "no capture" (None),
    // never a silent fall-back to form-1 stats.
    form: u32,
) -> Option<(ChampionCtx, [f64; STATS])> {
    let c = acct.champions.iter().find(|c| c.id == champion_id)?;
    let alt = (form >= 2).then_some(c.alt.as_deref()).flatten();
    let (base, total, artifacts, masteries_sheet) = if form >= 2 {
        let a = alt?;
        (a.base?, a.total?, a.artifacts?, a.masteries_bonus)
    } else {
        (c.base?, c.total?, c.artifacts?, c.masteries_bonus)
    };
    let mut other = [0.0; STATS];
    let mut current = [0.0; STATS];
    for s in 0..STATS {
        other[s] = total[s] - artifacts[s];
        current[s] = base[s] + total[s];
    }
    let mut los_amp = 0.0;
    // Her own nodes as they sit in `other`: the captured sheet, else — only
    // when `picks` names others to swap in — computed from her synced list.
    let own = masteries_sheet
        .or_else(|| picks.map(|_| crate::mastery_stat_bonus(&c.masteries, mastery_defs, &base)));
    if let Some(own) = own {
        let picked = picks.unwrap_or(&c.masteries);
        let nodes = crate::mastery_stat_bonus(picked, mastery_defs, &base);
        for s in 0..STATS {
            other[s] += nodes[s] - own[s];
        }
        // ponytail: without the sheet her current gear's Lore-of-Steel term
        // cannot be told apart and stays lumped in `other`, so a picked LoS
        // arms the amplifier only where she has none of her own (else it
        // would count twice); a pick that DROPS her LoS keeps its stale term.
        // A sync with the game running captures the sheet and ends this.
        if masteries_sheet.is_some()
            || crate::mastery_set_amplifier(&c.masteries, mastery_defs) == 0.0
        {
            los_amp = crate::mastery_set_amplifier(picked, mastery_defs);
        }
    }
    Some((
        ChampionCtx {
            base,
            other,
            set_amplifier: 1.0 + los_amp,
            los_amp,
            awakening_grade: None,
            coupling: Vec::new(),
            grant_points: [0.0; STATS],
        },
        current,
    ))
}

/// One column of the account's Area Bonuses screen, resolved from the SSOT
/// (`areas.bonusTracks`) by the caller — this module stays surface-free.
#[derive(Debug, Clone, Copy)]
pub struct AreaTrackDef {
    /// Stat axis it adds to, or None for Ignore DEF, which is not a sheet
    /// stat at all and folds into the damage objective instead.
    pub axis: Option<usize>,
    /// True = a fraction of the champion's BASE stat; false = flat points.
    pub percent: bool,
}

/// The scenario's gear-independent bonuses, resolved into solver units.
#[derive(Debug, Clone, Default)]
pub struct ContextBonus {
    /// Fractions of the champion's BASE stat, per axis.
    pub percent: [f64; STATS],
    /// Flat points, per axis.
    pub flat: [f64; STATS],
    /// The area's Ignore DEF — rides `DamageObjective::ignore_def_own`, since
    /// it changes how much of a hit lands rather than what the sheet says.
    pub ignore_def: f64,
}

impl ContextBonus {
    /// True when nothing was configured — the caller can then skip the fold
    /// entirely and stay bit-identical to a run without this feature.
    pub fn is_empty(&self) -> bool {
        self.ignore_def == 0.0
            && self.percent.iter().all(|v| *v == 0.0)
            && self.flat.iter().all(|v| *v == 0.0)
    }
}

/// Resolve the stored context into per-axis bonuses. `tracks` is the SSOT
/// `areas.bonusTracks` table, keyed the same way the stored rows are.
pub fn context_bonus(ui: &UiContext, tracks: &HashMap<String, AreaTrackDef>) -> ContextBonus {
    let mut out = ContextBonus::default();
    for line in &ui.aura {
        if line.axis >= STATS {
            continue;
        }
        if aura_in_points(line.axis) {
            out.flat[line.axis] += line.amount;
        } else {
            out.percent[line.axis] += line.amount;
        }
    }
    // Exactly ONE area's row applies — the one the scenario picked. Rows
    // typed for other areas stay stored (switching back must not lose them)
    // but contribute nothing.
    if let Some(area) = ui.area.as_deref() {
        if let Some(row) = ui.area_bonuses.get(area) {
            for (key, value) in row {
                let Some(track) = tracks.get(key) else { continue };
                match track.axis {
                    Some(axis) if axis < STATS => {
                        if track.percent {
                            out.percent[axis] += value;
                        } else {
                            out.flat[axis] += value;
                        }
                    }
                    // Ignore DEF — the one column with no sheet stat.
                    None => out.ignore_def += value,
                    Some(_) => {}
                }
            }
        }
    }
    out
}

/// Fold a resolved [`ContextBonus`] into a champion context.
///
/// Deliberately NOT a parameter of [`champion_ctx`]: every existing caller
/// keeps its signature, and a scenario that configures neither an aura nor an
/// area never touches the sheet at all.
///
/// Percent lines are fractions of BASE, the same convention gear stat lines
/// and mastery nodes already use — and with the SAME exception, through the
/// same door: on the crit axes a "percent" value is an ABSOLUTE addition to
/// the crit fraction, never a share of the base ([`StatLine::adds_directly`],
/// verified against the game's own `CalcArtifactsBonus`). The Observatory's
/// C.DMG track and a C.RATE aura clause are encoded exactly like a gear crit
/// line, so they add exactly like one; scaling them by base halved them.
/// `current` (the champion's "right now" column, and the reference Min/Max
/// are read against) moves with `other`, because in THIS fight the champion
/// really does have these stats.
pub fn apply_context_bonus(
    ctx: &mut ChampionCtx,
    current: &mut [f64; STATS],
    bonus: &ContextBonus,
) {
    for s in 0..STATS {
        // One door for "does a percent value add directly": the same predicate
        // gear lines, set bonuses and mastery nodes all ask.
        let line = StatLine { stat: s, flat: false, value: bonus.percent[s] };
        let add =
            if line.adds_directly() { bonus.percent[s] } else { ctx.base[s] * bonus.percent[s] }
                + bonus.flat[s];
        ctx.other[s] += add;
        current[s] += add;
    }
}

// ---------------------------------------------------------------------------
// damage compile (UI config + corpora → the solver's DamageObjective)
// ---------------------------------------------------------------------------

/// Corpora + SSOT slices the damage compile needs, assembled by the caller
/// (src-tauri, or the store_run fixture tool) — this module stays free of
/// surface parsing.
pub struct DamageCompileCtx<'a> {
    pub corpus: &'a combat::Corpus,
    pub vocab: &'a combat::Vocab,
    pub rules: &'a GameRules,
    /// Crit-chance cap (fraction, SSOT `battle.combat`).
    pub crit_cap: f64,
    /// The raw distilled set corpus — grants are evaluated per compile
    /// (see [`set_damage_grants`]: AoE-only grants depend on the skill).
    pub sets_json: &'a Value,
    /// Battle counters for count-reading formulas.
    pub battle: combat::BattleCtx,
    /// SSOT `battle.effectChanceOverrides` (skill id → fraction): trigger
    /// chances the static data doesn't carry — `chance: null` is NOT
    /// "always" (Helmsmasher). Wins over the decoded corpus chance.
    pub chance_overrides: HashMap<i64, f64>,
    /// BlessingTypeId → its 600xxx grant skill ([`blessing_skill_map`];
    /// empty = blessing rows stand down).
    pub blessing_skill_of: HashMap<i64, i64>,
    /// Relic id → its 3000xxx grant skills ([`relic_skill_map`]; empty = relic
    /// rows stand down, which is what an account with no relic capture reads).
    pub relic_skill_of: HashMap<i64, Vec<i64>>,
    /// Gemstone kind → its 4000xxx grant skills and whether it counts only
    /// in Live Arena ([`stone_skill_map`]; empty = gemstone rows stand down).
    pub stone_skill_of: HashMap<i64, StoneDef>,
    /// The relic rules ([`relic_defs`]) — which relic a run scores at what
    /// level, and the skill level that relic level maps to.
    pub relic_defs: RelicDefs,
    /// SSOT `battle.statusEffects` catalogue, reduced to its damage folds
    /// (key → channel/invert, per carrying side). Effects without a channel
    /// on a side don't appear in that side's map — the UI lists them as
    /// "not scored yet" there.
    pub status_folds: StatusFolds,
    /// The picked area's Ignore DEF ([`ContextBonus::ignore_def`]). It is the
    /// one Area Bonuses column that is not a sheet stat, so it rides here
    /// rather than through [`apply_context_bonus`] — and it is the one that
    /// can genuinely reorder which gear wins, since it competes with the
    /// ignore-DEF sets.
    #[allow(clippy::struct_field_names)]
    pub area_ignore_def: f64,
}

/// How one Scenario status effect folds into Damage scoring (built from the
/// SSOT catalogue by the host).
#[derive(Debug, Clone, Copy)]
pub struct StatusFold {
    pub channel: StatusChannel,
    /// The tier subtracts (stat debuffs, Strengthen).
    pub invert: bool,
}

/// The catalogue's damage folds split by WHO CARRIES the effect: the same
/// entry folds differently on the champion (live stat reads) than on the
/// enemy (enemy constants / whole-form scaling), and most entries fold on
/// one side only.
#[derive(Debug, Clone, Default)]
pub struct StatusFolds {
    pub own: HashMap<String, StatusFold>,
    pub enemy: HashMap<String, StatusFold>,
    /// key → is a buff (the WHOLE catalogue, channel or not) — drives the
    /// picks-derived buff/debuff counts of [`UiCastCounts::resolve`].
    pub is_buff: HashMap<String, bool>,
    /// key → the game's effect KindId (the WHOLE catalogue) — what a pick
    /// puts on its side's unit for the `TargetHasEffectOfKind` family of
    /// conditions (Opportunist, Mighty Endurance, many champion skills).
    pub kind_id: HashMap<String, String>,
}

/// The effect KindIds one side's picks put on its unit.
pub fn picked_kind_ids(picks: &[UiEffectPick], folds: &StatusFolds) -> BTreeSet<String> {
    picks.iter().filter_map(|p| folds.kind_id.get(&p.key).cloned()).collect()
}

impl StatusFolds {
    /// SSOT `battle.statusEffects` reduced to its per-side damage folds
    /// (entries without a channel on a side stay UI-only there) — the ONE
    /// builder src-tauri and the store_run tool share.
    pub fn from_surface() -> Self {
        let b = &gamelink::surface::surface().battle;
        let mut f = Self::default();
        for e in &b.status_effects {
            f.add_with_kind_id(
                &e.key,
                &e.kind,
                e.own_channel.as_deref(),
                e.enemy_channel.as_deref(),
                e.stat_kind,
                e.invert,
                // The KindId IS the sprite name (SSOT `_effectPresenceComment`),
                // except where the entry says otherwise.
                Some(e.kind_id.as_deref().unwrap_or(&e.icon)),
            );
        }
        // Every status family no entry above covers, keyed by its family
        // name — the Scenario pickers offer the whole
        // catalogue. No fold: picked, such an effect is carried, counted as
        // its category and seen by the effect-presence conditions. The UI
        // builds the same list (`SCENARIO_EFFECTS`).
        let covered: HashSet<&str> =
            b.status_effects.iter().map(|e| e.kind_id.as_deref().unwrap_or(&e.icon)).collect();
        for (family, def) in &b.status_families {
            if covered.contains(def.kind.as_str()) {
                continue;
            }
            f.add_with_kind_id(family, &def.category, None, None, None, false, Some(&def.kind));
        }
        f
    }

    /// Folds ONE catalogue entry into the per-side maps — with
    /// [`status_fold_from`], the one SSOT→fold mapping every host shares.
    pub fn add(
        &mut self,
        key: &str,
        kind: &str,
        own_channel: Option<&str>,
        enemy_channel: Option<&str>,
        stat_kind: Option<i64>,
        invert: bool,
    ) {
        self.add_with_kind_id(key, kind, own_channel, enemy_channel, stat_kind, invert, None);
    }

    /// [`StatusFolds::add`] plus the entry's effect KindId (None = not
    /// known → the pick counts but puts nothing on the unit's effect list).
    #[allow(clippy::too_many_arguments)]
    pub fn add_with_kind_id(
        &mut self,
        key: &str,
        kind: &str,
        own_channel: Option<&str>,
        enemy_channel: Option<&str>,
        stat_kind: Option<i64>,
        invert: bool,
        kind_id: Option<&str>,
    ) {
        // A NEUTRAL effect (a duel mark, Devoured) is neither: it counts
        // toward no buff or debuff total.
        if kind == "buff" || kind == "debuff" {
            self.is_buff.insert(key.to_string(), kind == "buff");
        }
        if let Some(k) = kind_id {
            self.kind_id.insert(key.to_string(), k.to_string());
        }
        if let Some(f) = status_fold_from(own_channel, stat_kind, invert) {
            self.own.insert(key.to_string(), f);
        }
        if let Some(f) = status_fold_from(enemy_channel, stat_kind, invert) {
            self.enemy.insert(key.to_string(), f);
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum StatusChannel {
    /// Multiplies the champion's LIVE stat read on this gear axis inside the
    /// linear-form probe (exact — the game's buff semantics; B_* sheet reads
    /// stay pre-buff).
    OwnStatMult(usize),
    /// Scales the configured enemy's constant on this axis (DEF feeds the
    /// mitigation curve, ATK the TRG_ATK reads).
    EnemyStatMult(usize),
    /// Scales the whole compiled form (Weaken/Strengthen ON THE ENEMY —
    /// damage it takes from us).
    DamageTakenMult,
    /// Scales the damage the CHAMPION takes (Weaken/Strengthen on the own
    /// side): eHP's constant taken multiplier ([`Settings::ehp_taken_mult`]).
    /// Never a damage fold.
    EhpTakenMult,
    /// Adds the tier as a FLAT crit fraction on this axis (CR or CD — game
    /// semantics: crit buffs add percentage points) into the solver's crit
    /// composition. Own side only; the enemy's crit never touches our
    /// damage.
    CritDelta(usize),
}

/// The fold channels the picked Scenario effects resolve to. CORE-wide:
/// status effects speak the classic 8 axes only (they multiply live stat
/// reads inside the combat probe, whose linear form is core-wide too).
#[derive(Debug, Clone)]
pub struct ScenarioEffects {
    pub own_mults: [f64; crate::CORE_STATS],
    pub enemy_mults: [f64; crate::CORE_STATS],
    pub taken_mult: f64,
    /// The damage-taken multiplier on the CHAMPION (own-side Weaken /
    /// Strengthen) — eHP's, not Damage's.
    pub ehp_taken_mult: f64,
    /// Flat crit deltas by axis (only CR/CD ever written — the catalogue's
    /// critDelta channel carries no other statKind).
    pub crit_delta: [f64; crate::CORE_STATS],
}

impl Default for ScenarioEffects {
    fn default() -> Self {
        Self {
            own_mults: [1.0; crate::CORE_STATS],
            enemy_mults: [1.0; crate::CORE_STATS],
            taken_mult: 1.0,
            ehp_taken_mult: 1.0,
            crit_delta: [0.0; crate::CORE_STATS],
        }
    }
}

/// One catalogue entry's fold from its SSOT fields (`channel`, 1-based
/// `statKinds` id, `invert`) — the ONE mapping, shared by every host
/// (src-tauri, the store_run fixture tool). `None` = the entry is UI-only
/// ("not scored yet").
pub fn status_fold_from(
    channel: Option<&str>,
    stat_kind: Option<i64>,
    invert: bool,
) -> Option<StatusFold> {
    let axis = stat_kind.and_then(crate::stat_id_to_axis).filter(|&a| a < crate::CORE_STATS);
    let channel = match channel? {
        "ownStatMult" => StatusChannel::OwnStatMult(axis?),
        "enemyStatMult" => StatusChannel::EnemyStatMult(axis?),
        "damageTakenMult" => StatusChannel::DamageTakenMult,
        "ehpTakenMult" => StatusChannel::EhpTakenMult,
        "critDelta" => StatusChannel::CritDelta(axis.filter(|&a| a == CR || a == CD)?),
        _ => return None,
    };
    Some(StatusFold { channel, invert })
}

/// Resolves the picked effects of ONE side into their channels (pass the
/// matching side's map from [`StatusFolds`]). Unknown keys and effects
/// unscored on this side fold as 1 — the UI already labels those "not
/// scored yet". Tiers are fractions.
///
/// Stat effects are fractions of the BASE sheet that SUM — an Increase ATK
/// and a Decrease ATK of equal strength cancel to exactly base (measured
/// live, `combat-rules.md`) — so per axis the tiers add into one
/// multiplier `1 + Σ(±tier)`, floored at zero; they never chain. The
/// damage-taken channels are genuine multipliers on the hit and compose as
/// such.
pub fn fold_status_effects(
    picks: &[UiEffectPick],
    folds: &HashMap<String, StatusFold>,
) -> ScenarioEffects {
    let mut out = ScenarioEffects::default();
    for pick in picks {
        let Some(f) = folds.get(&pick.key) else { continue };
        let t = pick.tier.unwrap_or(0.0).clamp(0.0, 1.0);
        let delta = if f.invert { -t } else { t };
        match f.channel {
            StatusChannel::OwnStatMult(axis) => out.own_mults[axis] += delta,
            StatusChannel::EnemyStatMult(axis) => out.enemy_mults[axis] += delta,
            StatusChannel::DamageTakenMult => out.taken_mult *= 1.0 + delta,
            StatusChannel::EhpTakenMult => out.ehp_taken_mult *= 1.0 + delta,
            // Flat game semantics: the tier IS the percentage-point delta.
            StatusChannel::CritDelta(axis) => out.crit_delta[axis] += delta,
        }
    }
    for m in out.own_mults.iter_mut().chain(out.enemy_mults.iter_mut()) {
        *m = m.max(0.0);
    }
    out
}

/// BlessingTypeId → grant-skill id, joined by NAME between the two embedded
/// corpora (blessings.json and the skills of skill-formulas.json inside
/// `window`, the SSOT's half-open `battle.skillKit.blessingIdRange`) —
/// both regenerate from the same dump, so the localized names match. The
/// static data itself carries no link field (probed live), and
/// an ORDINAL join would silently MIS-PAIR: the 5xxx blessings sort in a
/// different order than their skills (measured — 4 wrong pairs).
/// One genuine rename exists (blessing "Tadellose Defensive" ↔ skill
/// "Lebende Rüstung"); when exactly one blessing and one skill are left
/// unmatched, that pair is forced by elimination. Anything looser stays
/// unmapped — and the 30/30 guard test fails loudly on the next regen.
pub fn blessing_skill_map(
    blessings_json: &str,
    corpus: &combat::Corpus,
    window: (i64, i64),
) -> HashMap<i64, i64> {
    #[derive(serde::Deserialize)]
    struct Entry {
        id: i64,
        name: Option<String>,
    }
    #[derive(serde::Deserialize)]
    struct File {
        blessings: Vec<Entry>,
    }
    let Ok(f) = serde_json::from_str::<File>(blessings_json) else {
        return HashMap::new();
    };
    let mut by_name: HashMap<&str, i64> = HashMap::new();
    let mut skills: Vec<i64> = Vec::new();
    for s in corpus.by_id.values() {
        if (window.0..window.1).contains(&s.id) {
            skills.push(s.id);
            if let Some(n) = &s.name {
                by_name.insert(n.as_str(), s.id);
            }
        }
    }
    let mut map = HashMap::new();
    let mut unmatched: Vec<i64> = Vec::new();
    for b in &f.blessings {
        match b.name.as_deref().and_then(|n| by_name.get(n)) {
            Some(&skill) => {
                map.insert(b.id, skill);
            }
            None => unmatched.push(b.id),
        }
    }
    let leftover: Vec<i64> = skills.into_iter().filter(|s| !map.values().any(|v| v == s)).collect();
    if let ([blessing], [skill]) = (unmatched.as_slice(), leftover.as_slice()) {
        map.insert(*blessing, *skill);
    }
    map
}

/// The relic corpus as the STAT fold reads it (relics.json `rules` + each
/// relic's StatsBonus, resolved to axes): what a relic's named stats are
/// worth at a level. The game's own shape and the verified reading rule are
/// in the SSOT `staticData.relic._rulesComment`.
#[derive(Debug, Clone, Default)]
pub struct RelicDefs {
    /// Relic id → its stats as axes, in the order they OPEN. A name the axis
    /// table does not know keeps its slot as None, so the stats after it
    /// still open at THEIR levels (the TS mirror `relicStatLines` skips the
    /// name the same way).
    pub stats: HashMap<i64, Vec<Option<usize>>>,
    /// Relic id → rarity name — the default level ceiling reads through it.
    pub rarity: HashMap<i64, String>,
    /// The relic level at which a relic's i-th stat opens.
    pub opening_levels: Vec<i64>,
    /// Axis → its value ladder by relic level (index = level): (value, flat).
    pub ladders: HashMap<usize, Vec<(f64, bool)>>,
    /// Rank name → the level ceiling at that rank.
    pub max_level_by_rank: HashMap<String, i64>,
    /// Rarity name → the rank a relic drops at.
    pub basic_rank_by_rarity: HashMap<String, String>,
    /// Relic level (index) → the level its granted skill is read at — the
    /// formulas' `relicSkillLevel`, asked of the game's own
    /// `GetRelicSkillLevelByRelicLevel` at dump time.
    pub skill_level_by_level: Vec<i64>,
}

/// The axis the engine calls `name` (`GameRules::stat_axes`). An axis the
/// engine has no name for is an empty entry and matches nothing.
fn axis_named(stat_axes: &[String; STATS], name: &str) -> Option<usize> {
    stat_axes.iter().position(|n| !n.is_empty() && n == name)
}

/// Solver set definitions from artifact-sets.json, engine stat names resolved
/// against `stat_axes` (`GameRules::stat_axes`). An effect-only set (Savage
/// & co.) keeps its def: zero stat bonuses are harmless in gear math, but
/// `pieces` is what lets `completed_sets` report the combination — without it
/// the Results sets column silently dropped them.
pub fn set_defs(sets_json: &str, stat_axes: &[String; STATS]) -> Vec<SetDef> {
    let axis_of = |name: &str| axis_named(stat_axes, name);
    let lines = |list: Option<&Value>| -> Vec<StatLine> {
        list.and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|b| {
                Some(StatLine {
                    stat: axis_of(b.get("stat")?.as_str()?)?,
                    flat: b.get("absolute")?.as_bool()?,
                    value: b.get("value")?.as_f64()?,
                })
            })
            .collect()
    };
    let root: Value = serde_json::from_str(sets_json).unwrap_or(Value::Null);
    let mut defs = Vec::new();
    for s in root.get("sets").and_then(Value::as_array).into_iter().flatten() {
        let Some(set) = s.get("setKindId").and_then(Value::as_i64) else {
            continue;
        };
        let bonuses = lines(s.get("statBonuses"));
        let tiers: Vec<SetTier> = s
            .get("subSets")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|t| {
                let pieces = t.get("count")?.as_u64()? as u32;
                let bonuses = lines(t.get("statBonuses"));
                (pieces > 0 && !bonuses.is_empty()).then_some(SetTier { pieces, bonuses })
            })
            .collect();
        let pieces = s.get("pieces").and_then(Value::as_u64).unwrap_or(0) as u32;
        if pieces > 0 || !bonuses.is_empty() || !tiers.is_empty() {
            defs.push(SetDef { set, pieces, bonuses, tiers });
        }
    }
    defs
}

/// Solver mastery definitions from mastery-tree.json (engine stat names
/// resolved against `stat_axes`). A mastery without a `bonus` is a battle
/// proc: no out-of-battle stat share, no def.
pub fn mastery_defs(masteries_json: &str, stat_axes: &[String; STATS]) -> Vec<MasteryDef> {
    let axis_of = |name: &str| axis_named(stat_axes, name);
    let root: Value = serde_json::from_str(masteries_json).unwrap_or(Value::Null);
    let mut defs = Vec::new();
    for m in root.get("masteries").and_then(Value::as_array).into_iter().flatten() {
        let (Some(id), Some(bonus)) = (m.get("id").and_then(Value::as_i64), m.get("bonus")) else {
            continue;
        };
        let value = bonus.get("value").and_then(Value::as_f64).unwrap_or(0.0);
        let flat = bonus.get("absolute").and_then(Value::as_bool).unwrap_or(false);
        match bonus.get("stat").and_then(Value::as_str).and_then(axis_of) {
            Some(stat) => defs.push(MasteryDef {
                id,
                line: Some(StatLine { stat, flat, value }),
                set_amplifier: None,
            }),
            // stat null + percent = the Lore-of-Steel set-bonus amplifier.
            None if !flat && value > 0.0 => {
                defs.push(MasteryDef { id, line: None, set_amplifier: Some(value) })
            }
            None => {}
        }
    }
    defs
}

/// Parses relics.json into [`RelicDefs`]. Stat NAMES resolve against the
/// SSOT engine names (`GameRules::stat_axes`); a name no axis carries (a
/// game update ahead of the corpus) is dropped rather than guessed, so that
/// relic simply prices fewer lines. A corpus without `rules` (an older dump)
/// yields empty ladders: every relic is then worth nothing, which is the
/// pre-rules behaviour, never an error.
pub fn relic_defs(relics_json: &str, stat_axes: &[String; STATS]) -> RelicDefs {
    #[derive(serde::Deserialize)]
    struct Rung {
        value: Option<f64>,
        absolute: Option<bool>,
    }
    #[derive(serde::Deserialize, Default)]
    #[serde(rename_all = "camelCase")]
    struct Rules {
        #[serde(default)]
        stat_opening_levels: Vec<i64>,
        #[serde(default)]
        stat_value_by_level: HashMap<String, Vec<Rung>>,
        #[serde(default)]
        max_level_by_rank: HashMap<String, i64>,
        #[serde(default)]
        basic_rank_by_rarity: HashMap<String, String>,
        #[serde(default)]
        skill_level_by_relic_level: Vec<i64>,
    }
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Entry {
        id: i64,
        rarity: Option<String>,
        #[serde(default)]
        stats_bonus: Vec<String>,
    }
    #[derive(serde::Deserialize)]
    struct File {
        #[serde(default)]
        rules: Option<Rules>,
        relics: Vec<Entry>,
    }
    let Ok(f) = serde_json::from_str::<File>(relics_json) else {
        return RelicDefs::default();
    };
    let axis_of = |name: &str| axis_named(stat_axes, name);
    let rules = f.rules.unwrap_or_default();
    let mut out = RelicDefs {
        opening_levels: rules.stat_opening_levels,
        max_level_by_rank: rules.max_level_by_rank,
        basic_rank_by_rarity: rules.basic_rank_by_rarity,
        skill_level_by_level: rules.skill_level_by_relic_level,
        ..Default::default()
    };
    for (name, rungs) in rules.stat_value_by_level {
        let Some(axis) = axis_of(&name) else { continue };
        out.ladders.insert(
            axis,
            rungs.iter().map(|r| (r.value.unwrap_or(0.0), r.absolute.unwrap_or(true))).collect(),
        );
    }
    for r in f.relics {
        out.stats.insert(r.id, r.stats_bonus.iter().map(|n| axis_of(n)).collect());
        if let Some(rarity) = r.rarity {
            out.rarity.insert(r.id, rarity);
        }
    }
    out
}

/// A relic's stat lines at a level. Its i-th stat is open once the relic
/// has reached `opening_levels[i]`, and is then read that many rungs DOWN
/// its ladder — the game's own rule, verified against a captured sheet
/// (Diabolical Dice Rank 5 L15: Attack[15] 306, Accuracy[15−9] 39,
/// CriticalDamage[15−15] 0.06 — the oracle's total − artifacts to the
/// point). A ladder shorter than the rung reads at its top rung. Every
/// value is flat points except C.DMG, a fraction on the crit axis; both add
/// directly, but each line still says which it is so the fold asks the one
/// door every other line asks ([`StatLine::adds_directly`]).
pub fn relic_stat_lines(defs: &RelicDefs, relic_id: i64, level: i64) -> Vec<StatLine> {
    let Some(stats) = defs.stats.get(&relic_id) else { return Vec::new() };
    stats
        .iter()
        .enumerate()
        .filter_map(|(i, axis)| {
            let axis = (*axis)?;
            let opens = *defs.opening_levels.get(i)?;
            if level < opens {
                return None;
            }
            let ladder = defs.ladders.get(&axis)?;
            let rung = ((level - opens) as usize).min(ladder.len().checked_sub(1)?);
            let (value, flat) = ladder[rung];
            (value != 0.0).then_some(StatLine { stat: axis, flat, value })
        })
        .collect()
}

/// The level a theorycraft pick is read at when the user names none: the
/// ceiling of the rank the relic DROPS at (a Mythical drops at Rank 4, so
/// 12) — where a relic sits without rank-up materials. 0 for a relic the
/// corpus does not know.
pub fn relic_default_level(defs: &RelicDefs, relic_id: i64) -> i64 {
    defs.rarity
        .get(&relic_id)
        .and_then(|r| defs.basic_rank_by_rarity.get(r))
        .and_then(|rank| defs.max_level_by_rank.get(rank))
        .copied()
        .unwrap_or(0)
}

/// The level a relic's GRANT is read at, at a relic level — the ladder the
/// game's own `GetRelicSkillLevelByRelicLevel` gave (0–5 → 1, 6–8 → 2, …,
/// 18 → 6). A relic level past the ladder reads its top rung; a corpus
/// without the ladder reads 1, which is what every other grant reads.
pub fn relic_skill_level(defs: &RelicDefs, level: i64) -> f64 {
    let ladder = &defs.skill_level_by_level;
    match ladder.len().checked_sub(1) {
        Some(top) => ladder[(level.max(0) as usize).min(top)] as f64,
        None => 1.0,
    }
}

/// WHICH relic a run scores and at what LEVEL — the one reading both the
/// stat fold ([`apply_relic_pick`]) and the effect rows take. `pick` None =
/// the worn relic; Some(0) = none; Some(id) = that relic. `level` None = the
/// worn relic's own level, or a pick's drop-rank ceiling; Some(l) reads the
/// scored relic at l. None when nothing is scored.
pub fn scored_relic(
    worn: Option<WornRelic>,
    defs: &RelicDefs,
    pick: Option<i64>,
    level: Option<i64>,
) -> Option<(i64, i64)> {
    match pick {
        None => worn.map(|w| (w.type_id, level.unwrap_or(w.level))),
        Some(id) => (id > 0).then(|| (id, level.unwrap_or_else(|| relic_default_level(defs, id)))),
    }
}

/// The relic theorycraft's STAT half (settings.relicId / relicLevel), folded
/// into the champion context the way the mastery swap is: the worn relic's
/// lines come OUT of `other` — the oracle folded them into the captured
/// total at her relic's own level — and the scored relic's go in.
///
/// `pick` None = the worn relic; Some(0) = scored as wearing none; Some(id)
/// = that relic. `level` None = the pick's drop-rank ceiling, or the worn
/// relic's own level when there is no pick (nothing moves); Some(l) reads
/// the scored relic — the worn one, absent a pick — at level l. Two copies
/// of one champion differing only by relic can so be scored alike (a 1% gap that
/// no theorycraft could close).
///
/// `current` is deliberately not a parameter: it is the champion as she IS,
/// the reference row the builds are read against — the same rule the
/// mastery swap follows.
pub fn apply_relic_pick(
    ctx: &mut ChampionCtx,
    acct: &DecodedAccount,
    champion_id: i64,
    defs: &RelicDefs,
    pick: Option<i64>,
    level: Option<i64>,
) {
    let worn = acct.champions.iter().find(|c| c.id == champion_id).and_then(|c| c.relic);
    // Nothing picked and no level: the worn relic at its own level, which
    // the captured sheet already carries — nothing to move.
    if pick.is_none() && level.is_none() {
        return;
    }
    let scored = scored_relic(worn, defs, pick, level);
    if let Some(w) = worn {
        fold_lines(ctx, &relic_stat_lines(defs, w.type_id, w.level), -1.0);
    }
    if let Some((id, at)) = scored {
        fold_lines(ctx, &relic_stat_lines(defs, id, at), 1.0);
    }
}

/// Adds (`sign` 1) or takes out (`sign` −1) stat lines from the gear-
/// independent sheet, through the one door every line asks
/// ([`StatLine::adds_directly`]).
fn fold_lines(ctx: &mut ChampionCtx, lines: &[StatLine], sign: f64) {
    for l in lines {
        let add = if l.adds_directly() { l.value } else { ctx.base[l.stat] * l.value };
        ctx.other[l.stat] += sign * add;
    }
}

/// The awakening (double ascend) corpus as the stat fold reads it
/// (blessings.json `rules.statsByRarity`): what an awakening RANK grants a
/// champion of a rarity — one line list per rank, each rank's on top of the
/// ranks below it. The oracle's own `CalcBlessingBonus` for a Legendary at
/// rank 6 returns exactly the sum of ranks 1–6 (verified:
/// HP 8,500, ATK 750, DEF 600, C.DMG 38%, ACC 75, RES 75, SPD 15). The
/// blessing itself changes none of it.
#[derive(Debug, Clone, Default)]
pub struct AwakeningDefs {
    /// HeroRarity → rank (index + 1) → that rank's own lines.
    pub by_rarity: HashMap<i64, Vec<Vec<StatLine>>>,
}

/// Parses blessings.json into [`AwakeningDefs`]; stat names resolve against
/// the SSOT engine names, a corpus without `rules` yields nothing (every
/// rank then worth nothing — the pre-rules behaviour, never an error).
pub fn awakening_defs(blessings_json: &str, stat_axes: &[String; STATS]) -> AwakeningDefs {
    #[derive(serde::Deserialize)]
    struct Bonus {
        stat: Option<String>,
        value: Option<f64>,
        absolute: Option<bool>,
    }
    #[derive(serde::Deserialize)]
    struct Grade {
        #[serde(default)]
        bonuses: Vec<Bonus>,
    }
    #[derive(serde::Deserialize)]
    struct Rarity {
        rarity: Option<i64>,
        #[serde(default)]
        grades: Vec<Grade>,
    }
    #[derive(serde::Deserialize, Default)]
    #[serde(rename_all = "camelCase")]
    struct Rules {
        #[serde(default)]
        stats_by_rarity: HashMap<String, Rarity>,
    }
    #[derive(serde::Deserialize)]
    struct File {
        #[serde(default)]
        rules: Option<Rules>,
    }
    let Ok(f) = serde_json::from_str::<File>(blessings_json) else {
        return AwakeningDefs::default();
    };
    let mut out = AwakeningDefs::default();
    for r in f.rules.unwrap_or_default().stats_by_rarity.into_values() {
        let Some(id) = r.rarity else { continue };
        let ranks = r
            .grades
            .iter()
            .map(|g| {
                g.bonuses
                    .iter()
                    .filter_map(|b| {
                        let axis = axis_named(stat_axes, b.stat.as_ref()?)?;
                        let value = b.value?;
                        (value != 0.0).then_some(StatLine {
                            stat: axis,
                            flat: b.absolute.unwrap_or(true),
                            value,
                        })
                    })
                    .collect()
            })
            .collect();
        out.by_rarity.insert(id, ranks);
    }
    out
}

/// Everything an awakening rank grants a champion of a rarity: the lines of
/// every rank up to and including `grade` (0 = not awakened, nothing).
pub fn awakening_lines(defs: &AwakeningDefs, rarity: i64, grade: i64) -> Vec<StatLine> {
    defs.by_rarity
        .get(&rarity)
        .map(|ranks| ranks.iter().take(grade.max(0) as usize).flatten().cloned().collect())
        .unwrap_or_default()
}

/// Where [`apply_max_ascended`] raises her: the variant type, its ascension,
/// the level and the rank.
#[derive(Debug, Clone, Copy)]
pub struct RaiseTarget {
    pub type_id: i64,
    pub ascension: i64,
    pub level: i64,
    pub rank: i64,
}

/// The corpora that name a champion's FLAT stat lines, which a raise must
/// not scale with her base.
pub struct FlatLineDefs<'a> {
    pub relics: &'a RelicDefs,
    pub awakening: &'a AwakeningDefs,
    pub masteries: &'a [MasteryDef],
}

/// The "Max level and ascension" theorycraft (settings.maxAscended): the
/// champion raised to `raise` — a level, a rank and an ascension variant.
/// The decoded ACCOUNT is what changes, so every reader
/// downstream — the sheet, the slot gates, the kit by variant, the booked
/// skills (a skill only the top variant has reads at max) — sees one champion.
///
/// Her base sheets (both forms) are REPLACED by `sheet(raise.type_id, form)` — the
/// type's sheet at the target level and rank; the captured base is that same
/// arithmetic at her own, so nothing else in it is lost. A form `sheet`
/// cannot answer keeps its captured base.
///
/// The bonus sheet (`total`) moves with the base on HP, ATK and DEF: what is
/// left of it once gear (`artifacts`, rebuilt per candidate anyway), the
/// captured masteries sheet (re-derived from the new base by
/// [`champion_ctx`]) and every FLAT line the corpora can name (her worn
/// relic, her awakening rank, her mastery nodes when no masteries sheet was
/// captured) are taken out — Great Hall, guardians, arena, empower and the
/// percent lines — is a share of her base, so it is scaled by new base / old
/// base. Left frozen, two copies of one champion at different levels scored
/// different stats from the same gear at the same theorycrafted level.
pub fn apply_max_ascended(
    acct: &mut DecodedAccount,
    champion_id: i64,
    raise: &RaiseTarget,
    flats: &FlatLineDefs,
    sheet: impl Fn(i64, u32) -> Option<[f64; 8]>,
) {
    let Some(ch) = acct.champions.iter_mut().find(|c| c.id == champion_id) else { return };
    // Her flat lines on each axis: the same for both forms (relic and
    // awakening belong to the champion; mastery picks too).
    let mut lines = awakening_lines(flats.awakening, ch.rarity, ch.blessing);
    if let Some(r) = ch.relic {
        lines.extend(relic_stat_lines(flats.relics, r.type_id, r.level));
    }
    let mastery_lines: Vec<StatLine> = flats
        .masteries
        .iter()
        .filter(|d| ch.masteries.contains(&d.id))
        .filter_map(|d| d.line)
        .collect();
    let flat_of = |with_masteries: bool| {
        let mut out = [0.0; STATS];
        let masteries = if with_masteries { &mastery_lines[..] } else { &[] };
        for l in lines.iter().chain(masteries).filter(|l| l.adds_directly()) {
            out[l.stat] += l.value;
        }
        out
    };
    let put = |base: &mut Option<[f64; STATS]>,
               total: &mut Option<[f64; STATS]>,
               artifacts: Option<[f64; STATS]>,
               masteries: Option<[f64; STATS]>,
               form: u32| {
        let (Some(b), Some(s)) = (base.as_mut(), sheet(raise.type_id, form)) else { return };
        if let Some(t) = total.as_mut() {
            // Without a masteries sheet her nodes sit in the rest: their
            // flats come out with the others, their percents scale.
            let flat = flat_of(masteries.is_none());
            for a in [HP, ATK, DEF] {
                if b[a] > 0.0 {
                    let rest = t[a]
                        - artifacts.map_or(0.0, |x| x[a])
                        - masteries.map_or(0.0, |x| x[a])
                        - flat[a];
                    t[a] += rest * (s[a] / b[a] - 1.0);
                }
            }
        }
        b[..8].copy_from_slice(&s);
    };
    put(&mut ch.base, &mut ch.total, ch.artifacts, ch.masteries_bonus, 1);
    if let Some(alt) = ch.alt.as_deref_mut() {
        put(&mut alt.base, &mut alt.total, alt.artifacts, alt.masteries_bonus, 2);
    }
    ch.type_id = raise.type_id;
    ch.ascension = raise.ascension;
    ch.level = raise.level;
    ch.rank = raise.rank;
}

/// A champion TYPE's sheet from her corpus base (HP ATK DEF SPD RES ACC
/// C.RATE C.DMG, crit in percent) at the (level, grade) multiplier `m` from
/// `hero-stat-scale.json`: HP scaled and rounded in its own unit first,
/// SPD/RES/ACC and crit unscaled, crit as a fraction. The twin of the UI's
/// `heroSheetAt` — both answer to tests/fixtures/hero-sheet-at.json.
pub fn type_sheet_at(base: [f64; 8], m: f64, hp_unit: f64) -> [f64; 8] {
    let [hp, atk, def, spd, res, acc, crit_rate, crit_dmg] = base;
    [
        (hp * m).round() * hp_unit,
        (atk * m).round(),
        (def * m).round(),
        spd,
        res,
        acc,
        crit_rate / 100.0,
        crit_dmg / 100.0,
    ]
}

/// Her top ascension: the highest type VARIANT among the corpus `ids` for
/// her base id (variants share `type_id / divisor`). Her own id when none is
/// higher.
pub fn top_variant(ids: impl IntoIterator<Item = i64>, type_id: i64, divisor: i64) -> i64 {
    let d = divisor.max(1);
    ids.into_iter().filter(|id| id / d == type_id / d).fold(type_id, i64::max)
}

/// The variant for a chosen `ascension` (settings.ascendedAscension): her
/// highest variant in the corpus `ids` (or `type_id` itself) at or below
/// her base id plus it, so a missing variant never scores her ABOVE the
/// chosen ascension; her lowest when none is that low. None = her top.
pub fn ascended_variant(ids: &[i64], type_id: i64, divisor: i64, ascension: Option<i64>) -> i64 {
    let d = divisor.max(1);
    let Some(ascension) = ascension else {
        return top_variant(ids.iter().copied(), type_id, d);
    };
    let want = type_id - type_id % d + ascension;
    let variants = || ids.iter().copied().chain([type_id]).filter(|id| id / d == type_id / d);
    variants().filter(|&v| v <= want).max().or_else(|| variants().min()).unwrap_or(type_id)
}

/// The (level, grade) multiplier of `hero-stat-scale.json`: the table's own
/// entry, else the grade's geometric law through its lowest and highest
/// measured levels. The table holds only the levels stages use (rank 6 starts
/// at 20); within one grade the game multiplies by one constant per level,
/// and the measured entries fit that law to 1e-7 on every grade.
pub fn scale_by_law(table: &HashMap<String, f64>, level: i64, grade: i64) -> Option<f64> {
    if let Some(m) = table.get(&format!("{level}:{grade}")) {
        return Some(*m);
    }
    let mut known: Vec<(i64, f64)> = table
        .iter()
        .filter_map(|(k, &m)| {
            let (l, g) = k.split_once(':')?;
            (g.parse::<i64>().ok()? == grade).then_some((l.parse().ok()?, m))
        })
        .collect();
    known.sort_by_key(|&(l, _)| l);
    let (&(a, ma), &(b, mb)) = (known.first()?, known.last()?);
    if a == b {
        return None;
    }
    let per_level = (mb / ma).powf(1.0 / (b - a) as f64);
    Some(ma * per_level.powf((level - a) as f64))
}

/// The highest awakening rank the corpus knows (6) — the rank field's ceiling.
pub fn awakening_max_grade(defs: &AwakeningDefs) -> i64 {
    defs.by_rarity.values().map(Vec::len).max().unwrap_or(0) as i64
}

/// The awakening-rank theorycraft (settings.blessingGrade): her own rank's
/// lines come OUT of `other` — the oracle folded them into the captured
/// total — the scored rank's go in, and the context remembers the rank so
/// the effect reading's `ownersDoubleAscendLevel` follows (every blessing
/// ladder scales on it). None = her own rank, nothing moves. `current`
/// stays hers, as with every other swap.
pub fn apply_awakening_pick(
    ctx: &mut ChampionCtx,
    acct: &DecodedAccount,
    champion_id: i64,
    defs: &AwakeningDefs,
    grade: Option<i64>,
) {
    let Some(grade) = grade else { return };
    let Some(ch) = acct.champions.iter().find(|c| c.id == champion_id) else { return };
    let grade = grade.clamp(0, awakening_max_grade(defs));
    fold_lines(ctx, &awakening_lines(defs, ch.rarity, ch.blessing), -1.0);
    fold_lines(ctx, &awakening_lines(defs, ch.rarity, grade), 1.0);
    ctx.awakening_grade = Some(grade);
}

/// Relic id → its granted 3000xxx skill ids. Unlike [`blessing_skill_map`]
/// this needs NO name join and no elimination fallback: `RelicType.SkillIds`
/// states the link outright, so the map is exact by construction (94
/// relics captured, every one carrying a skill).
///
/// A relic may list several (the faction relics carry `SkillIdsByFaction` too,
/// which stays out until a champion's faction is threaded through here), so
/// the value is a list rather than the blessing's single id.
pub fn relic_skill_map(relics_json: &str) -> HashMap<i64, Vec<i64>> {
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Entry {
        id: i64,
        #[serde(default)]
        skill_ids: Vec<i64>,
    }
    #[derive(serde::Deserialize)]
    struct File {
        relics: Vec<Entry>,
    }
    match serde_json::from_str::<File>(relics_json) {
        Ok(f) => f
            .relics
            .into_iter()
            .filter(|r| !r.skill_ids.is_empty())
            .map(|r| (r.id, r.skill_ids))
            .collect(),
        Err(_) => HashMap::new(),
    }
}

/// One gemstone kind as the effect rows read it.
#[derive(Debug, Clone, Default)]
pub struct StoneDef {
    pub skill_ids: Vec<i64>,
    /// Counts only where the Scenario's place is Live Arena.
    pub live_arena: bool,
}

/// Gemstone kind → its grant skills (relics.json `stones[].skillIds`, exact
/// like the relics'), each marked Live Arena by its superGroup
/// (`live_arena_group`, SSOT `relics.liveArenaStoneGroup`).
pub fn stone_skill_map(relics_json: &str, live_arena_group: &str) -> HashMap<i64, StoneDef> {
    #[derive(serde::Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Entry {
        id: i64,
        #[serde(default)]
        skill_ids: Vec<i64>,
        super_group: Option<String>,
    }
    #[derive(serde::Deserialize)]
    struct File {
        #[serde(default)]
        stones: Vec<Entry>,
    }
    match serde_json::from_str::<File>(relics_json) {
        Ok(f) => f
            .stones
            .into_iter()
            .filter(|s| !s.skill_ids.is_empty())
            .map(|s| {
                let live_arena = s.super_group.as_deref() == Some(live_arena_group);
                (s.id, StoneDef { skill_ids: s.skill_ids, live_arena })
            })
            .collect(),
        Err(_) => HashMap::new(),
    }
}

/// The gemstones a run scores, one entry per KIND with its copies, in slot
/// order. The worn relic's own slots count when the scored relic IS the one
/// she wears (no pick, or a pick of the same kind); `picks` then replaces a
/// slot (Some(0) empties it). A theorycrafted relic of another kind has no
/// worn gemstones: only its picks count.
pub fn scored_stones(
    ch: &DecodedChampion,
    relic_override: Option<i64>,
    picks: Option<&[Option<i64>]>,
) -> Vec<(i64, u32)> {
    let worn_kind = ch.relic.map(|r| r.type_id);
    let same = match relic_override {
        None => worn_kind.is_some(),
        Some(id) => Some(id) == worn_kind,
    };
    let picks = picks.unwrap_or(&[]);
    let slots: Vec<Option<i64>> = if same {
        let n = ch.relic_stones.len().max(picks.len());
        (0..n)
            .map(|i| match picks.get(i).copied().flatten() {
                Some(p) => Some(p),
                None => ch.relic_stones.get(i).and_then(|s| s.type_id),
            })
            .collect()
    } else if relic_override.is_some_and(|id| id > 0) {
        picks.to_vec()
    } else {
        Vec::new()
    };
    let mut out: Vec<(i64, u32)> = Vec::new();
    for kind in slots.into_iter().flatten().filter(|k| *k > 0) {
        match out.iter_mut().find(|(k, _)| *k == kind) {
            Some((_, n)) => *n += 1,
            None => out.push((kind, 1)),
        }
    }
    out
}

/// Battle counters for the compile: a typical full board (5v5, nobody dead).
/// Count-reading damage formulas are rare; when one matters the battle tab
/// grows the knobs.
pub fn default_battle(max_stamina: f64) -> combat::BattleCtx {
    combat::BattleCtx {
        alive_allies: 5.0,
        dead_allies: 0.0,
        alive_enemies: 5.0,
        max_stamina,
        ..Default::default()
    }
}

/// One set's damage grants at every worn count: the ignore-DEF
/// fraction and the damage-multiplier delta a build wearing `n` pieces
/// gets from it.
#[derive(Debug, Clone, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetDamageGrant {
    pub set: i64,
    pub ig: [f64; BY_COUNT],
    pub dmg_mul: [f64; BY_COUNT],
}

/// What a set grants at `n` worn pieces, in sets.json's two shapes: a
/// VARIABLE set (`subSets`) applies its highest tier with count ≤ n once; a
/// CLASSIC set applies its bonuses once per completion. `None` below the
/// first tier or completion. The one reading [`set_damage_grants`] and
/// [`set_taken_table`] walk the worn counts with.
struct SetGrantAt<'a> {
    stat_bonuses: Option<&'a Value>,
    skill: Option<i64>,
    /// How many times the grant applies: 1 for a tier, completions else.
    copies: f64,
}

fn set_grant_at(s: &Value, n: usize) -> Option<SetGrantAt<'_>> {
    let skill_of = |v: Option<&Value>| v.and_then(|b| b.get("SkillTypeId")).and_then(Value::as_i64);
    if let Some(tiers) = s.get("subSets").and_then(Value::as_array) {
        let tier = tiers
            .iter()
            .filter(|t| t.get("count").and_then(Value::as_i64).unwrap_or(i64::MAX) <= n as i64)
            .max_by_key(|t| t.get("count").and_then(Value::as_i64).unwrap_or(0))?;
        return Some(SetGrantAt {
            stat_bonuses: tier.get("statBonuses"),
            skill: skill_of(tier.get("skillBonus")),
            copies: 1.0,
        });
    }
    let pieces = s.get("pieces").and_then(Value::as_i64).unwrap_or(0).max(0) as usize;
    if pieces == 0 || n < pieces {
        return None;
    }
    Some(SetGrantAt {
        stat_bonuses: s.get("statBonuses"),
        skill: skill_of(s.get("skillBonus")),
        copies: (n / pieces) as f64,
    })
}

/// Every set's damage grants, evaluated for a cast that is (or is not)
/// AoE. Three corpus sources (the old per-completion
/// constant map missed the tiered ladders entirely):
///  - the set-level skill (classic sets): one grant copy per completion,
///    run through the SAME amplifier reading the battle estimates use
///    (constants apply once — engine dedup; `sameSkillCount` formulas
///    scale; AoE-only conditions follow the cast);
///  - per-TIER skills (variable sets — Gnadenlos/Slayer/… ladders): the
///    highest tier at that worn count, one copy;
///  - IgnoreDefence stat bonuses (percent POINTS — values > 1 normalize
///    by /100), stacking per completion / per tier total.
pub fn set_damage_grants(
    sets_json: &Value,
    ignore_def_field: &str,
    corpus: &combat::Corpus,
    vocab: &combat::Vocab,
    is_aoe: bool,
    // The Scenario's fight (attacker, target, board) — see
    // `combat::damage::set_skill_mods`; `None` = a full-HP stand-in.
    fight: Option<(&combat::UnitCtx, &combat::UnitCtx, &combat::BattleCtx)>,
) -> Vec<SetDamageGrant> {
    let empty = Vec::new();
    let ig_points = |bonuses: Option<&Value>| -> f64 {
        bonuses
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter(|b| b.get("stat").and_then(Value::as_str) == Some(ignore_def_field))
                    .map(|b| {
                        let v = b.get("value").and_then(Value::as_f64).unwrap_or(0.0);
                        if v > 1.0 {
                            v / 100.0
                        } else {
                            v
                        }
                    })
                    .sum()
            })
            .unwrap_or(0.0)
    };
    let mut out = Vec::new();
    for s in sets_json.get("sets").and_then(Value::as_array).unwrap_or(&empty) {
        let Some(set) = s.get("setKindId").and_then(Value::as_i64) else {
            continue;
        };
        let mut ig = [0.0; BY_COUNT];
        let mut dmg_mul = [0.0; BY_COUNT];
        for n in 1..=SLOTS {
            let Some(g) = set_grant_at(s, n) else { continue };
            ig[n] += ig_points(g.stat_bonuses) * g.copies;
            if let Some(skill) = g.skill {
                let (i, m) =
                    combat::damage::set_skill_mods(corpus, vocab, skill, g.copies, is_aoe, fight);
                ig[n] += i;
                dmg_mul[n] += m;
            }
        }
        if ig.iter().any(|&v| v > 0.0) || dmg_mul.iter().any(|&v| v > 0.0) {
            out.push(SetDamageGrant { set, ig, dmg_mul });
        }
    }
    out
}

/// One champion-level conditional effect (battle-proc masteries today;
/// blessing/relic rows join once their skill ids are plumbed through the
/// store) with its damage-relevant reading and the chance that seeds the
/// Never/%/Always control (proposal §3).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChampionEffectRow {
    pub skill_id: i64,
    pub name: Option<String>,
    /// The grant skill's own localized description — the row's in-game
    /// tooltip (may be a corpus placeholder; the UI filters those).
    pub description: Option<String>,
    /// Channels at weight 1: ignore-DEF fraction, damage-multiplier delta,
    /// flat un-mitigated rider damage vs the configured enemy.
    pub ig: f64,
    pub dmul: f64,
    pub rider: f64,
    /// Damage-TAKEN reduction the grant gives the champion (fraction) —
    /// Improved Parry, Blastproof, Mighty Endurance & co. Folds into eHP at
    /// the row's weight ([`apply_grant_ehp`]); a constant, so it never
    /// reorders builds, but eHP's magnitude beside Damage stays honest.
    pub taken: f64,
    /// Whether the Scenario turns the grant ON right now. False with non-zero
    /// channels = those are its POTENTIAL (what it does when its condition
    /// holds, or a ramp's cap): the row prefills Never and the % control is
    /// how often the user says it applies over the fight.
    pub active: bool,
    /// What the Scenario does NOT say that this grant needs (semantic slot
    /// names — `isBoss` when the target kind is unset — or the game token of
    /// a counter nobody reads yet). Empty with every channel zero = the
    /// scenario answered NO, not "unknown": the row is inactive, not a gap.
    pub unresolved: Vec<String>,
    /// Prefill fraction: SSOT override, else decoded corpus chance; None =
    /// no chance anywhere → fires whenever its condition holds (weight 1).
    pub chance: Option<f64>,
    /// False when every channel reads zero in this scenario (condition false
    /// — a full-HP Grim Resolve — or an unresolvable shape such as a battle
    /// counter) — the row still lists for honesty, without a live control.
    pub modeled: bool,
    /// The units a potential was read PER (`GrantReading::per_unit`) —
    /// empty for a reading that needed no such pin.
    pub per_unit: Vec<String>,
    /// The channels are a stacking bonus at its FULL stacks
    /// (`GrantReading::full_stacks`) — the row says so.
    pub full_stacks: bool,
    /// What the grant adds to her own sheet, at its best (relics and
    /// blessings only — [`combat::damage::stat_reading`]): folded into the
    /// sheet at the row's weight by [`apply_grant_stats`].
    pub stats: Vec<RowStat>,
    /// Share of the enemy's ignore-DEF the grant cancels on her (The
    /// Towerhelm, Bloatshield Totem) — eHP's ignore-DEF term at the row's
    /// weight ([`apply_grant_ehp`]).
    pub ig_cut: f64,
    /// What the grant adds only while one of her stats stands on one side
    /// of the enemy's (Bring It Down while her MAX HP is below the
    /// enemy's) — on top of `ig`/`dmul`/`taken`, which are the grant
    /// without them. The run turns each on per build
    /// (`DamageObjective::gates`, `Settings::taken_gates`).
    pub gates: Vec<combat::damage::StatGate>,
    /// The rider as a linear form of her stats when it moves with them
    /// (Phantom Touch's `3.5×ATK`) — what the run scores per build; `rider`
    /// stays its value on the gearless sheet. None = a constant rider.
    #[serde(skip)]
    pub rider_form: Option<combat::damage::GearForm>,
    /// The same, when it is a plain share of one stat — what the row says.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rider_share: Option<RowShare>,
    /// A Live Arena gemstone read for another place: listed, scored 0.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub live_arena_only: bool,
}

/// One stat a grant adds to its owner: the sheet axis and the flat points
/// (on the gearless sheet).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RowStat {
    pub axis: usize,
    pub value: f64,
    /// The line as a linear form of her gear when it is a share of her own
    /// stats (`0.1*B_DEF`) — what [`apply_grant_stats`] couples per build.
    #[serde(skip)]
    pub form: Option<combat::damage::GearForm>,
    /// The same, when it is a plain share of one stat — what the row says.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub share: Option<RowShare>,
}

/// A value that is `k ×` one of her stat totals (`from`, a sheet axis).
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RowShare {
    pub from: usize,
    pub k: f64,
}

/// How large a fitted form's constant part may be and still read as NONE,
/// relative to its largest coefficient (at least 1). The form is FITTED at
/// probe points (`combat::damage::fit_form`): `c0 = v0 − Σ coeff·x0` cancels
/// two sums of the stat sheet's size, so a pure share like `0.1*B_DEF` comes
/// back with a few ulps of that sheet as its constant. 1e-6 is far above the
/// dust and far below any constant a real grant carries (the smallest is a
/// whole stat point), so the test only ever rejects a genuine `c0 + k·x`.
const SHARE_C0_DUST: f64 = 1e-6;

/// A form that is a plain share of ONE stat (no constant part).
fn share_of(f: &combat::damage::GearForm) -> Option<RowShare> {
    let mut axes = f.coeff.iter().enumerate().filter(|(_, c)| **c != 0.0);
    let (from, &k) = axes.next()?;
    let scale = f.coeff.iter().map(|c| c.abs()).fold(1.0, f64::max);
    (axes.next().is_none() && k > 0.0 && f.c0.abs() <= SHARE_C0_DUST * scale)
        .then_some(RowShare { from, k })
}

/// The champion's damage-relevant conditional grants — mastery ids run
/// through [`combat::damage::grant_reading`]. Set grants deliberately stay
/// OUT (the solver folds them exactly per build via the ladders); stat-node
/// masteries never appear (their bonus is already in the sheet).
pub fn champion_effect_rows(
    cc: &DamageCompileCtx<'_>,
    ch: &DecodedChampion,
    is_aoe: bool,
    attacker: &combat::UnitCtx,
    target: &combat::UnitCtx,
    // The mastery theorycraft (settings.masteries): rows and folding follow the
    // same picks the stat sheet scores with; None = the synced picks.
    mastery_override: Option<&[i64]>,
    // The blessing theorycraft (settings.blessingId), same shape as the
    // masteries': None = the blessing she wears. Some(0) is a real choice —
    // score her wearing none — so this must never collapse to `unwrap_or(worn)`.
    blessing_override: Option<i64>,
    // The relic theorycraft (settings.relicId): None = the relic she wears,
    // Some(0) = none, Some(id) = that one — and the level its grant is read
    // at (settings.relicLevel; see `scored_relic`).
    relic_override: Option<i64>,
    relic_level: Option<i64>,
    // The gemstone theorycraft (settings.stonePicks; see `scored_stones`).
    stone_picks: Option<&[Option<i64>]>,
    // The Scenario's place is Live Arena: its gemstones count only there.
    live_arena: bool,
    // The scenario's board counts (dead allies & co. — Wrath of the Slain).
    battle: &combat::BattleCtx,
) -> Vec<ChampionEffectRow> {
    let mut out = Vec::new();
    // One row per grant skill, read in this fight — the ONE place a row is
    // built, so a new channel reaches masteries and the blessing together.
    // `level` is the grant's own level: a relic's `relicSkillLevel`, 1 for
    // everything else.
    // `stats`: read what it adds to her sheet too — never for a mastery,
    // whose stat nodes the captured sheet already holds.
    let row = |skill_id: i64,
               skill: &combat::SkillDef,
               level: combat::damage::GrantAt,
               stats: bool|
     -> ChampionEffectRow {
        // Gates split out: `r` is the grant without its stat comparisons.
        let combat::damage::GatedReading { base: mut r, gates } =
            combat::damage::gated_grant_reading(
                cc.corpus, cc.vocab, skill_id, is_aoe, attacker, target, battle, level,
            );
        let rider_form = combat::damage::rider_form(
            cc.corpus, cc.vocab, skill_id, is_aoe, attacker, target, battle, level,
        );
        let mut adds = Vec::new();
        if stats {
            let (lines, units) = combat::damage::stat_reading(
                cc.corpus, cc.vocab, skill_id, attacker, target, battle, level,
            );
            let forms = combat::damage::stat_line_forms(
                cc.corpus, cc.vocab, skill_id, attacker, target, battle, level,
            );
            for (stat, value) in lines {
                if let Some(axis) = axis_named(&cc.rules.stat_axes, &stat) {
                    // A form read through a counter pinned to one unit is
                    // one unit's worth, not her share: no coupling — its one
                    // reading stands, like every per-unit line (the row
                    // carries the units).
                    let form = forms
                        .iter()
                        .find(|f| f.stat == stat && f.per_unit.is_empty())
                        .map(|f| f.form)
                        .filter(combat::damage::GearForm::grows);
                    let share = form.as_ref().and_then(share_of);
                    adds.push(RowStat { axis, value, form, share });
                }
            }
            if !adds.is_empty() {
                r.per_unit.extend(units);
                r.per_unit.sort();
                r.per_unit.dedup();
            }
        }
        ChampionEffectRow {
            skill_id,
            name: skill.name.clone(),
            description: skill.description.clone(),
            ig: r.ig,
            dmul: r.dmul,
            rider: r.rider,
            taken: r.taken,
            active: r.active,
            unresolved: r.unresolved,
            chance: cc.chance_overrides.get(&skill_id).copied().or(r.chance),
            // Modeled = some channel READ something in this scenario, on
            // either side of the fight (damage dealt or damage taken) or on
            // her own sheet.
            modeled: r.ig > 0.0
                || r.dmul > 0.0
                || r.rider > 0.0
                || r.taken != 0.0
                || r.ig_cut > 0.0
                || !adds.is_empty()
                || !gates.is_empty()
                || rider_form.is_some(),
            per_unit: r.per_unit,
            full_stacks: r.full_stacks,
            stats: adds,
            ig_cut: r.ig_cut,
            gates,
            rider_share: rider_form.as_ref().and_then(share_of),
            rider_form,
            live_arena_only: false,
        }
    };
    let picks: &[i64] = mastery_override.unwrap_or(&ch.masteries);
    for &id in picks {
        let Some(skill) = cc.corpus.by_id.get(&id) else { continue };
        let is_proc = skill.effects.iter().any(|e| {
            e.kind == cc.vocab.damage_kind
                || e.kind == cc.vocab.defence_mod_kind
                || e.kind == cc.vocab.damage_mul_kind
        });
        if !is_proc {
            continue;
        }
        out.push(row(id, skill, 1.0.into(), false));
    }
    // The blessing's grant skill — rank ladders resolve through the
    // attacker's double_ascend constant. blessing_id is 0 until a sync
    // with a bridge that emits it; the row then simply appears.
    //
    // A theorycrafted blessing is worn at HER awakening rank (double_ascend is
    // the champion's, untouched): swapping the blessing asks "what if she wore
    // this one", not "what if she were also awakened further".
    let blessing_id = blessing_override.unwrap_or(ch.blessing_id);
    if blessing_id > 0 {
        if let Some(&skill_id) = cc.blessing_skill_of.get(&blessing_id) {
            if let Some(skill) = cc.corpus.by_id.get(&skill_id) {
                out.push(row(skill_id, skill, 1.0.into(), true));
            }
        }
    }
    // The scored relic's grant skills (a relic may carry several) — the one
    // she WEARS unless the theorycraft says otherwise, exactly the blessing's
    // rule now that the sync reads the worn relic — read at the skill level
    // the relic's level maps to, the same level its stat lines were priced
    // at ([`apply_relic_pick`] takes the same `scored_relic`).
    if let Some((relic_id, at)) =
        scored_relic(ch.relic, &cc.relic_defs, relic_override, relic_level)
    {
        let level = relic_skill_level(&cc.relic_defs, at);
        for &skill_id in cc.relic_skill_of.get(&relic_id).into_iter().flatten() {
            if let Some(skill) = cc.corpus.by_id.get(&skill_id) {
                out.push(row(skill_id, skill, level.into(), true));
            }
        }
    }
    // The scored relic's gemstones: one row per kind, its copies read as the
    // game reads them (`sameSkillCount`). A gemstone has no level. A Live
    // Arena one read for another place is listed and scores nothing.
    for (kind, copies) in scored_stones(ch, relic_override, stone_picks) {
        let Some(def) = cc.stone_skill_of.get(&kind) else { continue };
        for &skill_id in &def.skill_ids {
            let Some(skill) = cc.corpus.by_id.get(&skill_id) else { continue };
            let at = combat::damage::GrantAt { level: 1.0, copies: f64::from(copies) };
            let r = row(skill_id, skill, at, true);
            out.push(if def.live_arena && !live_arena {
                ChampionEffectRow {
                    ig: 0.0,
                    dmul: 0.0,
                    rider: 0.0,
                    taken: 0.0,
                    active: false,
                    unresolved: Vec::new(),
                    modeled: false,
                    per_unit: Vec::new(),
                    full_stacks: false,
                    stats: Vec::new(),
                    ig_cut: 0.0,
                    gates: Vec::new(),
                    rider_form: None,
                    rider_share: None,
                    live_arena_only: true,
                    ..r
                }
            } else {
                r
            });
        }
    }
    out
}

/// The champion WITHOUT gear as a combat evaluation context (base + non-gear
/// bonuses on every axis) — the probe origin for the linear damage form.
pub fn attacker_unit(ctx: &ChampionCtx, ch: &DecodedChampion) -> combat::UnitCtx {
    // Her own stat shares (`ChampionCtx::coupling`) are part of the sheet.
    let sheet = ctx.gearless();
    let t = |s: usize| sheet[s];
    combat::UnitCtx {
        attack: t(ATK),
        defence: t(DEF),
        max_hp: t(HP).max(1.0),
        cur_hp: t(HP).max(1.0),
        speed: t(SPD),
        accuracy: t(ACC),
        resistance: t(RES),
        // B_* = the battle engine's pre-buff SHEET (incl. gear), not the
        // naked base — the totals short of the grants' own points, which
        // the probe also leaves out at each gear-axis point (`at_point`).
        base_attack: t(ATK) - ctx.grant_points[ATK],
        base_defence: t(DEF) - ctx.grant_points[DEF],
        base_max_hp: (t(HP) - ctx.grant_points[HP]).max(1.0),
        crit_chance: t(CR),
        crit_damage: t(CD),
        ignore_defence: ch.ignore_def_other,
        stamina: 0.0,
        buff_count: 0.0,
        debuff_count: 0.0,
        level: ch.level as f64,
        // Unknown for an out-of-battle sheet — boss/minion-gated branches
        // honestly report situational instead of picking a side.
        is_boss: None,
        is_minion: None,
        affinity: None,
        // The rank the sheet was folded for (an awakening theorycraft), else
        // hers — the blessing ladders read it as ownersDoubleAscendLevel.
        double_ascend: ctx.awakening_grade.unwrap_or(ch.blessing) as f64,
        // The Battle tab's shield knobs — the damage compile/picker paths
        // pin them; they are not part of the champion sheet.
        shield_frac: None,
        shield_flat: None,
        // Scenario status effects — the damage compile pins them too.
        stat_mults: None,
        // The gear axes lead the solver's stats in combat's order.
        grant_points: Some(std::array::from_fn(|s| ctx.grant_points[s])),
        // Her effect list — the Scenario's own-side picks (pinned by
        // `scenario_units`); unknown for a bare sheet.
        effects: None,
    }
}

/// The configured custom enemy as a combat evaluation context. No element
/// (affinity-neutral); the boss/minion flags follow the Scenario enemy kind
/// (unset = unknown → gated formula branches stay honestly situational).
/// `def_mult` / `atk_mult` are the folded Scenario stat effects on the enemy
/// (`1 ± tier`, 1 = none): the LIVE reads carry them together with the DEF
/// destroyed and Cruelty shares ([`UiEnemy::live_def`]); the B_* reads stay
/// the configured sheet.
pub fn enemy_unit(e: &UiEnemy, def_mult: f64, atk_mult: f64) -> combat::UnitCtx {
    combat::UnitCtx {
        defence: e.live_def(def_mult),
        max_hp: e.hp.max(1.0),
        cur_hp: e.hp.max(1.0),
        attack: (e.atk * atk_mult).max(0.0),
        speed: e.spd.max(0.0),
        resistance: e.res.max(0.0),
        accuracy: e.acc.max(0.0),
        // The enemy's B_* sheet IS its configured stats (TRG_B_HP nukes,
        // TRG_B_DEF reads, Taras-style TRG_B_ATK gates) — before any effect.
        base_attack: e.atk.max(0.0),
        base_defence: e.def,
        base_max_hp: e.hp.max(1.0),
        level: e.level as f64,
        is_boss: e.kind.map(|k| k == EnemyKind::Boss),
        // A wave enemy IS the trash mob the minion-gated branches mean; a
        // configured boss or PvP champion is not.
        is_minion: e.kind.map(|k| k == EnemyKind::Wave),
        affinity: None,
        // The configured enemy carries no shield — target-shield-scaled
        // extras (execute-style skills) score their honest floor.
        shield_frac: Some(0.0),
        ..Default::default()
    }
}

/// One skill-picker row: the damage profile plus the skill's position in
/// the champion's FULL active kit — players know their skills as A1/A2/A3,
/// so labels must follow the kit, not the damaging sublist.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkillProfileRow {
    /// 0-based position among its FORM's skills OF ITS OWN KIND — actives
    /// number A1, A2, … and passives P1, P2, …, each sequence counting on
    /// its own so a passive between two actives never renumbers them.
    pub kit_index: usize,
    /// Metamorph form this skill belongs to (1 = base kit; 2 = the
    /// transformed kit — Mythicals carry both).
    pub form: u32,
    /// False = a passive: listed so the kit reads whole, never selectable
    /// (it is not a cast, so there is no damage to score).
    pub active: bool,
    /// The skill's top level (its books plus one).
    pub max_level: i64,
    /// The level the profile was SCORED at ([`scored_skill_level`]).
    pub level: i64,
    /// The level she has booked it to — its top when the row does not list
    /// the skill (then it scores at max whatever the switch says).
    pub booked: i64,
    /// Its books in order (first = level 2) — the game's level list, which
    /// the UI prints in the game's own words.
    pub books: Vec<combat::damage::Book>,
    /// The rotation's reading of this skill ([`rotation_casts`]) — None for
    /// a passive, which is never cast.
    pub rotation: Option<RotationCast>,
    /// Why the row can't be scored — a `NOT_SCOREABLE_*` marker the UI
    /// translates, never prose. None = scoreable.
    pub reason: Option<String>,
    #[serde(flatten)]
    pub profile: combat::DamageProfile,
}

/// The level a skill is SCORED at: every book read (`max_booked`, the
/// default — a build is judged on the champion at her best), or the level
/// she has actually booked it to, from the roster row. A skill the row does
/// not list reads max.
pub fn scored_skill_level(
    cfg: &UiDamageConfig,
    ch: &DecodedChampion,
    skill: &combat::SkillDef,
) -> i64 {
    let max = skill.max_level.max(1);
    if cfg.max_booked {
        return max;
    }
    booked_level(ch, skill.id).map_or(max, |level| level.clamp(1, max))
}

/// The level the champion has booked a skill to, if the row lists it.
pub fn booked_level(ch: &DecodedChampion, skill_id: i64) -> Option<i64> {
    ch.skills.iter().find(|s| s.type_id == skill_id).map(|s| s.level)
}

/// A champion's WHOLE book across metamorph forms — actives and passives:
/// the base kit, then — Mythicals only, everyone else gets an empty second
/// list — the form-2 kit at the SSOT id offset. Positions restart per form
/// (each form's skills read as A1/A2/… in game) AND per kind: actives
/// number A1, A2, …, passives P1, P2, …, so a passive sitting between two
/// actives never shifts an A-number.
pub fn kit_with_forms<'a>(
    corpus: &'a combat::Corpus,
    rules: &GameRules,
    type_id: i64,
) -> Vec<(u32, usize, &'a combat::SkillDef)> {
    kit_with_forms_inner(corpus, rules, type_id, false)
}

/// The same kit, plus the passives the game flags INVISIBLE — for a kit read
/// to be READ rather than scripted (the stage picker's boss hover).
///
/// `visible` turns out not to mean "the player never sees this": half the
/// Almighty passives a dungeon boss carries are flagged invisible while
/// stating a rule the fight turns on (`Almighty Tolerance` cuts poison damage
/// by 90%, `Grim Fortitude` cuts Smite by 70%), and the Minotaur's ENTIRE
/// damage-resistance profile is invisible. Hiding those told a DoT team the
/// boss had no resistances at all.
///
/// Engine plumbing is told apart by its TEXT instead, by the caller — the
/// game bakes a `Skill {id} name` / `Skill {id} description` placeholder into
/// the entries it never draws, and the caller must apply that test to the
/// hidden ACTIVES too: on 337 champions the hidden entry is an active one, so
/// a caller that waves actives through un-tested gets the very plumbing the
/// `visible` filter exists to hide.
///
/// THE INDEXES THIS RETURNS ARE NOT `kit_with_forms`'s. Both counters run over
/// whatever survives the filter, so a hidden entry shifts every later A- and
/// P-number in its form. Read this for its SKILLS, never for a slot number a
/// plan or a live kit is addressed by — `kit_with_forms` is the numbering.
pub fn kit_with_forms_all<'a>(
    corpus: &'a combat::Corpus,
    rules: &GameRules,
    type_id: i64,
) -> Vec<(u32, usize, &'a combat::SkillDef)> {
    kit_with_forms_inner(corpus, rules, type_id, true)
}

fn kit_with_forms_inner<'a>(
    corpus: &'a combat::Corpus,
    rules: &GameRules,
    type_id: i64,
    keep_hidden: bool,
) -> Vec<(u32, usize, &'a combat::SkillDef)> {
    // The synthetic form-2 TYPE id wears the digit over the hero KEY (8216
    // → 88216, 10426 → 810426), the way its skill ids do — a wrong key
    // (80821 once, from adding a raw offset) is an empty kit, no F2 skill
    // ever detected as damaging.
    let alt_tid =
        combat::damage::metamorph_type(rules.metamorph_form_digit, rules.hero_id_divisor, type_id);
    // The game's own list first — one kit carries both forms, a form-2 id
    // wearing the digit in front — and the arithmetic only for a type the
    // corpus does not know (a champion newer than the last dump).
    let exact = rules.kits.get(&type_id);
    let mut out = Vec::new();
    for (form, tid) in [(1u32, type_id), (2, alt_tid)] {
        let kit = match exact {
            Some(ids) => {
                let of_form: Vec<i64> = ids
                    .iter()
                    .copied()
                    .filter(|&id| {
                        (combat::damage::metamorph_split(rules.metamorph_form_digit, id).0 == 2)
                            == (form == 2)
                    })
                    .collect();
                corpus.kit_by_ids(&of_form)
            }
            None => corpus.full_kit(tid, rules.hero_id_divisor, rules.skill_id_divisor),
        };
        // Two counters, one per kind — see the doc comment.
        let (mut actives, mut passives) = (0, 0);
        for s in kit {
            // The game lists only its Visible skills; a hidden helper (a
            // counterattack trigger with a placeholder name) would otherwise
            // take a P-number and read as "#74906 — passive".
            // It stays in the corpus for every engine purpose.
            if !s.visible && !keep_hidden {
                continue;
            }
            let slot = if s.active { &mut actives } else { &mut passives };
            let index = *slot;
            *slot += 1;
            out.push((form, index, s));
        }
    }
    out
}

/// Damage profiles of the champion's WHOLE book, in kit order — the skill
/// picker's rows. Every skill she has is a row: both metamorph forms (a
/// Mythical's two kits, one list), passives among the actives, and the
/// non-damaging casts as well, each saying why it cannot be scored. The
/// picker is where a player looks up what a champion does, so a missing row
/// reads as a bug in the app rather than as "this one deals no damage".
///
/// Only the rows a form has a STAT CAPTURE for can be compiled: form 2's
/// skills are read against the alt sheet, never form 1's, so the caller
/// passes one context per form (`ctx_of`) and returns `None` for a form it
/// has no capture for — those rows are listed with the honest reason
/// instead of a number from the wrong sheet.
pub fn skill_profiles(
    cc: &DamageCompileCtx<'_>,
    acct: &DecodedAccount,
    champion_id: i64,
    // The champion's stat context for a given form, or None when that form
    // has no capture yet (a Mythical synced before she was ever transformed).
    ctx_of: &dyn Fn(u32) -> Option<ChampionCtx>,
    // The whole Scenario (enemy, shields, HP at cast, effects, counts) — the
    // picker must compile in the SAME fight the run scores.
    cfg: &UiDamageConfig,
    // The marker a form with no capture puts on its rows — the UI turns it
    // into a sentence (see `NOT_SCOREABLE_NO_ALT_CAPTURE`).
    no_capture: &str,
    // The form on screen — a Mythical staying in it never casts Metamorph,
    // which the rotation's shares follow ([`rotation_casts`]).
    form: u32,
) -> Vec<SkillProfileRow> {
    let Some(ch) = acct.champions.iter().find(|c| c.id == champion_id) else {
        return Vec::new();
    };
    // One scenario per form: the units differ (each form has its own base
    // stats), so a form-2 row compiled on form 1's attacker would read a
    // sheet the champion never has while that skill is castable.
    let units = |f: u32| ctx_of(f).map(|ctx| scenario_units(cc, cfg, &ctx, ch, f));
    let scen: Vec<Option<ScenarioUnits>> = vec![units(1), units(2)];
    let casts = rotation_casts(cc, ch, cfg, form);
    kit_with_forms(cc.corpus, cc.rules, ch.type_id)
        .into_iter()
        .map(|(f, kit_index, s)| {
            let damaging = s.effects.iter().any(|e| e.kind == cc.vocab.damage_kind);
            // A passive is not a cast and a non-damaging skill has nothing to
            // score: both are listed for completeness and refuse the pick.
            // Neither is compiled — the profile would be a formula-less shell
            // whose empty `reason` reads as "loading".
            let (profile, reason) = match scen.get((f.max(1) - 1) as usize).and_then(Option::as_ref)
            {
                _ if !s.active => (not_scoreable(s), Some(NOT_SCOREABLE_PASSIVE)),
                _ if !damaging => (not_scoreable(s), Some(NOT_SCOREABLE_NO_DAMAGE)),
                None => (not_scoreable(s), Some(no_capture)),
                Some(ScenarioUnits { attacker, target, counts, .. }) => {
                    // Each row is profiled AS the scored skill, so the flag
                    // Methodical reads is this row's own place in its kit:
                    // the game's default skill is A1, nothing else.
                    let battle = combat::BattleCtx {
                        is_default_skill: Some(kit_index == 0),
                        ..counts.battle.clone()
                    };
                    let p = combat::profile::damage_profile(
                        &with_triggers(cc, ch, f, s),
                        cc.vocab,
                        attacker,
                        target,
                        &battle,
                        scored_skill_level(cfg, ch, s),
                    );
                    let reason = p.reason.map(unscoreable_marker);
                    (p, reason)
                }
            };
            SkillProfileRow {
                kit_index,
                form: f,
                active: s.active,
                max_level: s.max_level.max(1),
                level: scored_skill_level(cfg, ch, s),
                booked: booked_level(ch, s.id).unwrap_or(s.max_level.max(1)),
                books: s.books.clone(),
                rotation: casts.iter().find(|c| c.form == f && c.skill_id == s.id).cloned(),
                reason: reason.map(str::to_string),
                profile,
            }
        })
        .collect()
}

// The reasons a row gives for not being scoreable. NOT user-facing prose —
// the UI matches them and prints its own catalog line (SSOT #3) — and spelled
// on BOTH sides, so they live in shared/app-consts.json (SSOT #2) and are
// generated into this crate and the UI alike.
pub use appconfig::{
    NOT_SCOREABLE_FIXED, NOT_SCOREABLE_NONLINEAR, NOT_SCOREABLE_NO_ALT_CAPTURE,
    NOT_SCOREABLE_NO_DAMAGE, NOT_SCOREABLE_PASSIVE, NOT_SCOREABLE_SINKS, NOT_SCOREABLE_UNRESOLVED,
    NOT_SCOREABLE_ZERO,
};

/// The marker for why combat could not rank a skill — exhaustive, so a new
/// [`combat::Unscoreable`] does not build until it has its marker.
fn unscoreable_marker(u: combat::Unscoreable) -> &'static str {
    match u {
        combat::Unscoreable::Unresolved => NOT_SCOREABLE_UNRESOLVED,
        combat::Unscoreable::Sinks => NOT_SCOREABLE_SINKS,
        combat::Unscoreable::Nonlinear => NOT_SCOREABLE_NONLINEAR,
        combat::Unscoreable::Zero => NOT_SCOREABLE_ZERO,
        combat::Unscoreable::Fixed => NOT_SCOREABLE_FIXED,
    }
}

/// A picker row for a skill that was never compiled: its identity, no
/// formulas and no linear form (so the UI refuses the pick). The row
/// carries its reason.
fn not_scoreable(s: &combat::SkillDef) -> combat::DamageProfile {
    combat::DamageProfile {
        skill_id: s.id,
        name: s.name.clone(),
        description: s.description.clone(),
        reason: None,
        // `linear: None` is what makes the row refuse the pick.
        linear: None,
        formulas: Vec::new(),
        axes: Vec::new(),
        partial: false,
        unresolved_formula: Vec::new(),
        unresolved_condition: Vec::new(),
        max_hp_hits: 0,
        max_hp_only: false,
        crit_bonus: 0.0,
    }
}

fn not_in_roster() -> UiMsg {
    UiMsg::new(app_messages::OPT_NOT_IN_ROSTER)
}

/// Compiles the UI damage config into the solver objective: resolves the
/// skill (explicit pick, or the first damaging active — "A1"), probes its
/// linear form against the configured enemy, and carries the ignore-DEF
/// context. Fully-booked reading until per-champion skill levels sync.
/// Errors are catalog messages (the UI translates them).
pub fn compile_damage(
    cfg: &UiDamageConfig,
    cc: &DamageCompileCtx<'_>,
    acct: &DecodedAccount,
    champion_id: i64,
    ctx: &ChampionCtx,
    form: u32,
    mastery_override: Option<&[i64]>,
    blessing_override: Option<i64>,
    relic_override: Option<i64>,
    relic_level: Option<i64>,
    stone_picks: Option<&[Option<i64>]>,
) -> Result<DamageObjective, UiMsg> {
    if cfg.rotation.is_none() {
        return compile_one_skill(
            cfg,
            cc,
            acct,
            champion_id,
            ctx,
            form,
            mastery_override,
            blessing_override,
            relic_override,
            relic_level,
            stone_picks,
        );
    }
    let ch = acct.champions.iter().find(|c| c.id == champion_id).ok_or_else(not_in_roster)?;
    // Each damaging skill compiled exactly as a single pick would be — its
    // own form, AoE shape, set grants and caps — then blended by casts per
    // turn ([`blend_objectives`]). A skill that cannot be scored adds nothing.
    // ponytail: a form-2 skill reads the run's sheet (`ctx`), not the alt
    // form's own base; its gear terms are exact, only the base share is not.
    let parts: Vec<(f64, DamageObjective)> = rotation_casts(cc, ch, cfg, form)
        .into_iter()
        .filter(|c| c.damaging && c.casts > 0.0)
        .filter_map(|c| {
            let one =
                UiDamageConfig { skill_type_id: Some(c.skill_id), rotation: None, ..cfg.clone() };
            compile_one_skill(
                &one,
                cc,
                acct,
                champion_id,
                ctx,
                c.form,
                mastery_override,
                blessing_override,
                relic_override,
                relic_level,
                stone_picks,
            )
            .ok()
            .map(|o| (c.casts, o))
        })
        .collect();
    blend_objectives(parts).ok_or_else(|| UiMsg::new(app_messages::DAMAGE_NO_ROTATION_SKILL))
}

/// One skill of a rotation as the score reads it: how often it is cast per
/// turn — the default from its cooldown, or the user's own number.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RotationCast {
    pub form: u32,
    pub kit_index: usize,
    pub skill_id: i64,
    /// Turns between casts at the scored level (books read); 0 = none.
    pub cooldown: i64,
    /// False for a cast that deals no damage — it still takes its turns.
    pub damaging: bool,
    /// The default reading: once per cooldown, A1 on the turns left over,
    /// times the form's share of turns.
    pub auto: f64,
    /// What the score uses: the user's number, else `auto`.
    pub casts: f64,
}

/// The rotation's casts per turn, for every active skill of every form she
/// has. Default reading: a skill with a cooldown is cast as soon as it is
/// ready (once per `cooldown` turns), and A1 fills the turns left over. A
/// cast that deals no damage (a buff, a Mythical's form change) still uses
/// its turns. A Mythical either stays in `current` form — Metamorph is then
/// never cast and its turns go to the others — or alternates (`both_forms`),
/// half her turns in each form with Metamorph cast as soon as it is ready.
pub fn rotation_casts(
    cc: &DamageCompileCtx<'_>,
    ch: &DecodedChampion,
    cfg: &UiDamageConfig,
    current: u32,
) -> Vec<RotationCast> {
    let rot = cfg.rotation.clone().unwrap_or_default();
    let kit = kit_with_forms(cc.corpus, cc.rules, ch.type_id);
    let has_form2 = kit.iter().any(|(f, _, s)| *f == 2 && s.active);
    let both = has_form2 && rot.both_forms;
    let current = if has_form2 { current.clamp(1, 2) } else { 1 };
    let mut out = Vec::new();
    for form in [1u32, 2] {
        if form == 2 && !has_form2 {
            continue;
        }
        let share = if both {
            0.5
        } else if form == current {
            1.0
        } else {
            0.0
        };
        let actives: Vec<(usize, &combat::SkillDef, i64)> = kit
            .iter()
            .filter(|(f, _, s)| *f == form && s.active)
            // Staying in one form, the form change is never cast.
            .map(|(_, i, s)| {
                let cd =
                    if !both && cc.vocab.is_metamorph(s) { 0 } else { cooldown_at(cc, ch, cfg, s) };
                (*i, *s, cd)
            })
            .collect();
        let used: f64 =
            actives.iter().filter(|(_, _, cd)| *cd > 0).map(|(_, _, cd)| 1.0 / *cd as f64).sum();
        let first = out.len();
        for (kit_index, s, cooldown) in actives {
            let per_turn = if cooldown > 0 {
                1.0 / cooldown as f64
            } else if kit_index == 0 {
                (1.0 - used).max(0.0)
            } else {
                0.0
            };
            let auto = per_turn * share;
            out.push(RotationCast {
                form,
                kit_index,
                skill_id: s.id,
                cooldown,
                damaging: s.effects.iter().any(|e| e.kind == cc.vocab.damage_kind),
                auto,
                casts: rot.casts.get(&s.id.to_string()).map_or(auto, |v| v.max(0.0)),
            });
        }
        // The user's numbers are WEIGHTS, like the Stats priorities: the
        // form's casts always add up to its share of her turns. The default
        // reading already does; a moved slider takes from the others.
        let sum: f64 = out[first..].iter().map(|c| c.casts).sum();
        if sum > 0.0 {
            for c in &mut out[first..] {
                c.casts *= share / sum;
            }
        }
    }
    out
}

/// A skill's cooldown at the level it is scored at: its base cooldown less
/// one turn per cooldown book read.
fn cooldown_at(
    cc: &DamageCompileCtx<'_>,
    ch: &DecodedChampion,
    cfg: &UiDamageConfig,
    s: &combat::SkillDef,
) -> i64 {
    let level = scored_skill_level(cfg, ch, s);
    let cut: f64 = s
        .books
        .iter()
        .take((level - 1).max(0) as usize)
        .filter(|b| b.kind.as_deref() == Some(cc.rules.cooldown_book.as_str()))
        .map(|b| b.value)
        .sum();
    (s.cooldown - cut.round() as i64).max(0)
}

/// Several skills' objectives as ONE, weighted by casts per turn (blend, not an exact sum). The linear form adds up
/// exactly — damage per turn is the sum of casts times each skill's L, and
/// every L is linear in the same gear axes. What the search keeps ONCE per
/// objective is blended: set grants and own ignore-DEF by cast share, a
/// max-HP cap only when every skill has one. The heaviest skill supplies the
/// rest (crit reading, enemy, dilution). ponytail: a bilinear term on other
/// axes than the heaviest skill's is dropped; an exact sum is the upgrade
/// (user declined it for now).
pub fn blend_objectives(parts: Vec<(f64, DamageObjective)>) -> Option<DamageObjective> {
    let total: f64 = parts.iter().map(|(w, _)| *w).sum();
    if parts.is_empty() || total <= 0.0 {
        return None;
    }
    let mut out = parts.iter().max_by(|a, b| a.0.total_cmp(&b.0)).map(|(_, o)| o.clone())?;
    out.c0 = parts.iter().map(|(w, o)| w * o.c0).sum();
    for s in 0..STATS {
        out.coeff[s] = parts.iter().map(|(w, o)| w * o.coeff[s]).sum();
    }
    out.cross = out.cross.map(|x| {
        let q = parts
            .iter()
            .filter_map(|(w, o)| o.cross.filter(|c| c.a == x.a && c.b == x.b).map(|c| w * c.q))
            .sum();
        combat::CrossTerm { q, ..x }
    });
    let share = |w: f64| w / total;
    out.ignore_def_own = parts.iter().map(|(w, o)| share(*w) * o.ignore_def_own).sum();
    // Each skill's own extra crit chance (Heartseeker) by its cast share.
    out.crit_chance_delta = parts.iter().map(|(w, o)| share(*w) * o.crit_chance_delta).sum();
    let mut sets: Vec<i64> =
        parts.iter().flat_map(|(_, o)| o.set_grants.iter().map(|g| g.set)).collect();
    sets.sort_unstable();
    sets.dedup();
    out.set_grants = sets
        .into_iter()
        .map(|set| {
            let mut g = SetDamageGrant { set, ig: [0.0; BY_COUNT], dmg_mul: [0.0; BY_COUNT] };
            for (w, o) in &parts {
                if let Some(p) = o.set_grants.iter().find(|p| p.set == set) {
                    for n in 0..10 {
                        g.ig[n] += share(*w) * p.ig[n];
                        g.dmg_mul[n] += share(*w) * p.dmg_mul[n];
                    }
                }
            }
            g
        })
        .collect();
    let all_capped = |cap: fn(&DamageObjective) -> Option<f64>| {
        parts
            .iter()
            .map(|(w, o)| cap(o).map(|c| w * c))
            .collect::<Option<Vec<f64>>>()
            .map(|v| v.into_iter().sum())
    };
    out.max_hp_hit_cap = all_capped(|o| o.max_hp_hit_cap);
    out.max_hp_final_cap = all_capped(|o| o.max_hp_final_cap);
    // Her stat gates by cast share, like the set grants (one gate per
    // threshold — a skill's AoE shape can only change what it adds).
    let mut gates: Vec<crate::GearGate> = Vec::new();
    for (w, o) in &parts {
        for g in &o.gates {
            match gates.iter_mut().find(|x| x.same_step(g)) {
                Some(x) => {
                    x.ig += share(*w) * g.ig;
                    x.dmul += share(*w) * g.dmul;
                }
                None => gates.push(crate::GearGate {
                    ig: share(*w) * g.ig,
                    dmul: share(*w) * g.dmul,
                    ..*g
                }),
            }
        }
    }
    out.gates = gates;
    // A rider is damage per cast, like `L`: summed by casts.
    let mut rider = None;
    for (w, r) in parts.iter().filter_map(|(w, o)| o.rider.map(|r| (*w, r))) {
        crate::RiderForm::add_scaled(&mut rider, w, r.c0, &r.coeff);
    }
    out.rider = rider;
    Some(out)
}

/// One skill compiled into the solver objective — see [`compile_damage`].
fn compile_one_skill(
    cfg: &UiDamageConfig,
    cc: &DamageCompileCtx<'_>,
    acct: &DecodedAccount,
    champion_id: i64,
    ctx: &ChampionCtx,
    // Metamorph form being scored — the kit follows it, and so does the
    // champion's own ignore-DEF (the alt sheet carries its own).
    form: u32,
    // The mastery theorycraft (settings.masteries) — the effect fold follows it.
    mastery_override: Option<&[i64]>,
    // The blessing theorycraft (settings.blessingId) — the SCORE must follow a
    // swap, not just the displayed rows, or the run ranks gear against a
    // blessing the user has swapped away from.
    blessing_override: Option<i64>,
    // The relic theorycraft (settings.relicId / relicLevel), same reasoning.
    relic_override: Option<i64>,
    relic_level: Option<i64>,
    // The gemstone theorycraft (settings.stonePicks), same reasoning.
    stone_picks: Option<&[Option<i64>]>,
) -> Result<DamageObjective, UiMsg> {
    let ch = acct.champions.iter().find(|c| c.id == champion_id).ok_or_else(not_in_roster)?;
    let want = form.clamp(1, 2);
    // The SAME list the picker lets you pick from — a skill the picker
    // shows but greys (a passive, a non-damaging cast, the other form's) is
    // deliberately not here, so a stale pick errors rather than scoring
    // something the user cannot see.
    let damaging = damaging_casts(cc, ch, form);
    let skill = match cfg.skill_type_id {
        Some(id) => damaging
            .iter()
            .find(|(_, s)| s.id == id)
            .map(|(_, s)| *s)
            .ok_or_else(|| UiMsg::new(app_messages::DAMAGE_SKILL_GONE))?,
        None => damaging
            .first()
            .map(|(_, s)| *s)
            .ok_or_else(|| UiMsg::new(app_messages::DAMAGE_NO_SKILL))?,
    };
    let ScenarioUnits { attacker, target, counts, own_fx, enemy_fx } =
        scenario_units(cc, cfg, ctx, ch, form);
    let p = combat::profile::damage_profile(
        &with_triggers(cc, ch, form, skill),
        cc.vocab,
        &attacker,
        &target,
        &counts.battle,
        scored_skill_level(cfg, ch, skill),
    );
    let lin = p.linear.ok_or_else(|| UiMsg::new(app_messages::DAMAGE_UNRANKED))?;
    // Set grants for THIS cast: AoE-only grants (Monster Hunter) resolve
    // in or out by the scored skill's own shape.
    let is_aoe = combat::damage::skill_is_aoe(skill, cc.vocab);
    let set_grants = set_damage_grants(
        cc.sets_json,
        &cc.rules.ignore_def_field,
        cc.corpus,
        cc.vocab,
        is_aoe,
        // The SAME fight the skill itself was probed in — HP at cast, the
        // enemy's flags, HP and effects, the counts and PvP.
        Some((&attacker, &target, &counts.battle)),
    );
    // Champion-level conditional grants (battle-proc masteries) fold as
    // CONSTANTS — they ride no gear axis (proposal §3): the weighted
    // ignore-DEF joins the champion's own channel; the weighted multiplier
    // scales the compiled linear form (exact — the form is linear in the
    // gear axes). The chance weighting is the AMP-LEVEL expectation:
    // deterministic and monotone by construction; mitigation's convexity
    // makes damage-level E[] differ slightly for ignore-DEF, but every
    // build rides the same reading. Flat riders (Warmaster & co.) are
    // un-mitigated and the linear form is PRE-mitigation, so they do NOT
    // fold here — they are constants that cannot reorder builds (the UI
    // shows their value on the row instead).
    let rows = champion_effect_rows(
        cc,
        ch,
        is_aoe,
        &attacker,
        &target,
        mastery_override,
        blessing_override,
        relic_override,
        relic_level,
        stone_picks,
        cfg.enemy.live_arena,
        &counts.battle,
    );
    let mut ig_x = 0.0;
    // Weaken/Strengthen start the multiplier: damage TAKEN scales the whole
    // pre-crit form, exactly like a weighted damage-multiplier grant.
    let mut mul_x = enemy_fx.taken_mult * own_fx.taken_mult;
    // What moves with her own gear rides per build instead: the stat gates
    // (on from the build's total) and a rider that scales with her stats.
    let mut gates = Vec::new();
    let mut rider: Option<crate::RiderForm> = None;
    for r in &rows {
        if !r.modeled {
            continue;
        }
        let w = effect_weight(cfg, r);
        ig_x += w * r.ig;
        mul_x *= 1.0 + w * r.dmul;
        if w <= 0.0 {
            continue;
        }
        for g in r.gates.iter().filter(|g| g.ig != 0.0 || g.dmul != 0.0) {
            gates.push(crate::GearGate::of(g, w * g.ig, w * g.dmul, 0.0));
        }
        if let Some(f) = &r.rider_form {
            crate::RiderForm::add_scaled(&mut rider, w, f.c0, &f.coeff);
        }
    }
    // The combat probe's linear form is core-wide (the classic 8 axes);
    // anomalous axes carry no linear coefficient — the enemy-kind-selected
    // dealt axes ride the objective's multiplicative factor instead
    // (`DamageObjective::dealt_axes`), and the rest score through their own
    // weights.
    let mut coeff = [0.0; STATS];
    for (s, c) in lin.coeff.iter().enumerate() {
        coeff[s] = c * mul_x;
    }
    Ok(DamageObjective {
        weight: 0.0,    // solver_settings normalizes the share
        potential: 1.0, // ghost runs fill it
        c0: lin.c0 * mul_x,
        coeff,
        cross: lin.cross.map(|mut x| {
            x.q *= mul_x;
            x
        }),
        dilution: lin.dilution,
        crit_mode: cfg.crit_mode,
        crit_cap: cc.crit_cap,
        // Crit-stat effects ON THE CHAMPION are flat deltas into the crit
        // composition; the enemy's crit stats never read into our damage.
        // The skill's own extra crit chance rides the same flat delta.
        crit_chance_delta: own_fx.crit_delta[CR] + p.crit_bonus,
        crit_damage_delta: own_fx.crit_delta[CD],
        dealt_axes: cfg.enemy.anom_axes(AnomDirection::Dealt),
        // Mitigation runs against the EFFECTIVE enemy (DEF effects folded).
        enemy_def: target.defence,
        ignore_def_own: ig_x
            + cc.area_ignore_def
            + if want >= 2 {
                ch.alt.as_ref().map_or(ch.ignore_def_other, |a| a.ignore_def_other)
            } else {
                ch.ignore_def_other
            },
        set_grants,
        // The boss's max-HP cap passive, as a ceiling on the WHOLE compiled
        // form: `hits × cap`, because the clamp is per hit and `L` sums every
        // hit. Only when EVERY scoring hit is max-HP-scaled — a mixed skill
        // (`2*ATK+0.1*TRG_HP` capped alongside an uncapped effect) would need
        // per-effect forms the linear profile does not keep, and clamping the
        // sum there could cut damage the boss lets through. Leaving it off is
        // the ceiling; over-clamping would be a phantom floor.
        //
        // Two clamps, one per cap shape, each at the point in the chain where
        // its passive binds (docs/reference/data/max-hp-damage-caps.md):
        //
        // - the CHIMERA's `-(DMG_MUL - <constant>)` clamps the FORMULA value
        //   `L`, before crit/mitigation/amps — the one family whose
        //   description says "Initial incoming damage" (measured live)
        //   — so it rides `max_hp_hit_cap`;
        // - the fractional family (`-(CALCULATED_DMG - cap*HP)`, every
        //   "Almighty …" boss) and the Demon Lords' flat shape clamp the
        //   FINISHED hit, so they ride `max_hp_final_cap`, the stricter of
        //   the two when a target states both.
        //
        // Both only when EVERY scoring hit is max-HP-scaled — a mixed skill
        // (`2*ATK+0.1*TRG_HP` capped alongside an uncapped effect) would need
        // per-effect forms the linear profile does not keep, and clamping the
        // sum there could cut damage the boss lets through.
        max_hp_hit_cap: cfg
            .enemy
            .max_hp_cap_flat
            .filter(|_| cfg.enemy.max_hp_cap_flat_is_initial)
            .map(|flat| flat.max(0.0))
            .filter(|_| p.max_hp_only)
            .map(|per_hit| per_hit * p.max_hp_hits.max(1) as f64),
        max_hp_final_cap: {
            let frac = cfg.enemy.max_hp_cap.map(|c| c.max(0.0) * cfg.enemy.hp.max(0.0));
            let flat = cfg.enemy.max_hp_cap_flat.filter(|_| !cfg.enemy.max_hp_cap_flat_is_initial);
            [frac, flat]
                .into_iter()
                .flatten()
                .reduce(f64::min)
                .filter(|_| p.max_hp_only)
                .map(|per_hit| per_hit * p.max_hp_hits.max(1) as f64)
        },
        gates,
        rider,
    })
}

/// The two units and the board of ONE Scenario, as every reader of the
/// scenario builds them — the damage compile, the Scenario tab's effect
/// rows and eHP's defensive fold must all see the same fight. Own-side stat
/// buffs ride the probe's live reads (exact); enemy-side ones scale the
/// enemy constants (the DEF sum of [`UiEnemy::live_def`]); each side's picks
/// become that unit's effect list; HP at cast and the buff/debuff counts
/// are pinned; Weaken/Strengthen come back in the folds for the caller.
pub struct ScenarioUnits {
    pub attacker: combat::UnitCtx,
    pub target: combat::UnitCtx,
    pub counts: CastCounts,
    pub own_fx: ScenarioEffects,
    pub enemy_fx: ScenarioEffects,
}

/// The lowest HP at cast either side can carry — a live unit, never a corpse
/// (TS twin `MIN_HP_FRAC`). Stored configs and the replay example reach the
/// compile without passing the TS door, so the floor is applied here too: a
/// zero would put HP_PERC gates on a dead champion and read nothing anyone
/// scores.
const MIN_HP_FRAC: f64 = 0.01;

pub fn scenario_units(
    cc: &DamageCompileCtx<'_>,
    cfg: &UiDamageConfig,
    ctx: &ChampionCtx,
    ch: &DecodedChampion,
    // Metamorph form — the scored skill's kit position (A1 or not) lives
    // in the form's kit.
    form: u32,
) -> ScenarioUnits {
    let mut attacker = attacker_unit(ctx, ch);
    attacker.shield_frac = Some(cfg.own_shield.max(0.0));
    if cfg.own_shield_flat > 0.0 {
        attacker.shield_flat = Some(cfg.own_shield_flat);
        attacker.shield_frac = Some(0.0);
    }
    // HP at cast — a fraction the probe carries across gear points.
    attacker.cur_hp = attacker.max_hp * cfg.own_hp.clamp(MIN_HP_FRAC, 1.0);
    // Scenario status effects: own-side stat buffs
    // ride the probe's live reads (exact), enemy-side ones scale the enemy
    // constants, Weaken/Strengthen scale the whole form (caller).
    let own_fx = fold_status_effects(&cfg.own_effects, &cc.status_folds.own);
    if own_fx.own_mults.iter().any(|&m| m != 1.0) {
        attacker.stat_mults = Some(own_fx.own_mults);
    }
    let enemy_fx = fold_status_effects(&cfg.enemy_effects, &cc.status_folds.enemy);
    // The enemy's LIVE sheet: the debuff, the destroyed share and the
    // Cruelty shred summed on its base DEF; ATK's debuff on its base ATK.
    let mut target = enemy_unit(&cfg.enemy, enemy_fx.enemy_mults[DEF], enemy_fx.enemy_mults[ATK]);
    target.cur_hp = target.max_hp * cfg.enemy.hp_frac.clamp(MIN_HP_FRAC, 1.0);
    // The picks ARE each side's effect list — what the
    // `TargetHasEffectOfKind` family reads (Opportunist, Mighty Endurance,
    // champion skills gated on the target's Stun/Freeze/…). Known-empty when
    // nothing is picked: the scenario says so.
    attacker.effects = Some(picked_kind_ids(&cfg.own_effects, &cc.status_folds));
    target.effects = Some(picked_kind_ids(&cfg.enemy_effects, &cc.status_folds));
    // Per-X ramp counts (BUFF_COUNT & co.) — constants in the probe, so
    // bounds are untouched; the picks-derived auto keeps the scenario
    // self-consistent (picking Increase ATK makes a per-buff ramp read 1).
    // The board: counts, plus the two flags only the scenario knows — a PvP
    // fight is a PvP target (Kill Streak's 6% vs 3%), and Methodical ramps
    // only when the scored skill IS the champion's default (A1).
    let base = combat::BattleCtx {
        is_pvp: cfg.enemy.kind.map(|k| k == EnemyKind::Pvp),
        enemy_hits_aoe: Some(cfg.enemy.hits_aoe),
        is_default_skill: Some(scored_skill(cc, ch, cfg.skill_type_id, form).1),
        ..cc.battle.clone()
    };
    let counts = cfg.counts.resolve(&cfg.own_effects, &cfg.enemy_effects, &cc.status_folds, &base);
    attacker.buff_count = counts.own_buffs;
    attacker.debuff_count = counts.own_debuffs;
    target.buff_count = counts.enemy_buffs;
    target.debuff_count = counts.enemy_debuffs;
    ScenarioUnits { attacker, target, counts, own_fx, enemy_fx }
}

/// The scored skill's shape (the picked one, else A1): whether it is AoE —
/// gates AoE-only grants both ways (Monster Hunter dealt, Blastproof taken)
/// — and whether it IS the champion's default skill, A1 (Methodical).
fn scored_skill(
    cc: &DamageCompileCtx<'_>,
    ch: &DecodedChampion,
    skill_type_id: Option<i64>,
    form: u32,
) -> (bool, bool) {
    let damaging = damaging_casts(cc, ch, form);
    let skill = skill_type_id
        .and_then(|id| damaging.iter().find(|(_, s)| s.id == id).copied())
        .or_else(|| damaging.first().copied());
    match skill {
        Some((i, s)) => (combat::damage::skill_is_aoe(s, cc.vocab), i == 0),
        None => (false, false),
    }
}

/// The skill with the kit skills it CASTS folded in
/// (`combat::damage::with_triggered_skills`) — over the FULL kit of its form,
/// hidden skills included: the trigger's SkillIndex counts them (Cut Wide
/// Open's pure-damage branch is the hidden 63703).
fn with_triggers(
    cc: &DamageCompileCtx<'_>,
    ch: &DecodedChampion,
    form: u32,
    s: &combat::SkillDef,
) -> combat::SkillDef {
    let want = form.clamp(1, 2);
    let kit: Vec<&combat::SkillDef> = kit_with_forms_all(cc.corpus, cc.rules, ch.type_id)
        .into_iter()
        .filter(|(f, _, _)| *f == want)
        .map(|(_, _, k)| k)
        .collect();
    combat::damage::with_triggered_skills(s, &kit, cc.vocab)
}

/// The skills of one form that can actually be SCORED, in kit order with
/// their A-numbers: active (a passive is never a cast) and damaging (there
/// is nothing else to score). The picker lists far more than this — the
/// whole book, both forms — but only these are pickable, so every place
/// that resolves a pick reads the same list.
fn damaging_casts<'a>(
    cc: &DamageCompileCtx<'a>,
    ch: &DecodedChampion,
    form: u32,
) -> Vec<(usize, &'a combat::SkillDef)> {
    let want = form.clamp(1, 2);
    kit_with_forms(cc.corpus, cc.rules, ch.type_id)
        .into_iter()
        .filter(|(f, _, _)| *f == want)
        .filter(|(_, _, s)| s.active)
        .map(|(_, i, s)| (i, s))
        .filter(|(_, s)| s.effects.iter().any(|e| e.kind == cc.vocab.damage_kind))
        .collect()
}

/// The Scenario tab's Combat-effects rows in the configured fight: resolves
/// the scored skill (its AoE shape gates AoE-only grants; an invalid or
/// absent pick falls back to A1 — the rows must not error where the skill
/// picker still works), builds the SAME cast contexts the compile uses and
/// reads every champion-level grant.
pub fn effect_rows_for_ui(
    cc: &DamageCompileCtx<'_>,
    acct: &DecodedAccount,
    champion_id: i64,
    ctx: &ChampionCtx,
    cfg: &UiDamageConfig,
    mastery_override: Option<&[i64]>,
    blessing_override: Option<i64>,
    relic_override: Option<i64>,
    relic_level: Option<i64>,
    stone_picks: Option<&[Option<i64>]>,
    form: u32,
) -> Vec<ChampionEffectRow> {
    let Some(ch) = acct.champions.iter().find(|c| c.id == champion_id) else {
        return Vec::new();
    };
    let (is_aoe, _) = scored_skill(cc, ch, cfg.skill_type_id, form);
    let u = scenario_units(cc, cfg, ctx, ch, form);
    champion_effect_rows(
        cc,
        ch,
        is_aoe,
        &u.attacker,
        &u.target,
        mastery_override,
        blessing_override,
        relic_override,
        relic_level,
        stone_picks,
        cfg.enemy.live_arena,
        &u.counts.battle,
    )
}

/// The Scenario's effect rows exactly as the run's settings score them
/// ([`effect_rows_for_ui`] with `ui`'s picks) — empty with no Scenario.
fn scored_effect_rows(
    cc: &DamageCompileCtx<'_>,
    acct: &DecodedAccount,
    champion_id: i64,
    ctx: &ChampionCtx,
    ui: &UiSettings,
) -> Vec<ChampionEffectRow> {
    let Some(cfg) = &ui.damage else { return Vec::new() };
    effect_rows_for_ui(
        cc,
        acct,
        champion_id,
        ctx,
        cfg,
        ui.masteries.as_deref(),
        ui.blessing_id,
        ui.relic_id,
        ui.relic_level,
        ui.stone_picks.as_deref(),
        ui.form,
    )
}

/// What the scored blessing and relic add to her own sheet, at each row's
/// weight (Never / % / Always) — so every objective (stats, eHP, damage)
/// reads it. Called before anything is scored; nothing with no Scenario
/// (no rows to weigh).
///
/// A line that is a share of her own stats (`0.01*B_DEF*n`: B_* is her
/// pre-buff sheet WITH gear in battle) becomes a per-build coupling
/// ([`ChampionCtx::coupling`]) plus its constant part; any other line is
/// the constant it is. Constants go to [`ChampionCtx::grant_points`],
/// outside the couplings: a grant's stat change is a buff, not part of the
/// pre-buff sheet another share reads.
pub fn apply_grant_stats(
    cc: &DamageCompileCtx<'_>,
    acct: &DecodedAccount,
    champion_id: i64,
    ctx: &mut ChampionCtx,
    ui: &UiSettings,
) {
    let Some(cfg) = &ui.damage else { return };
    for r in scored_effect_rows(cc, acct, champion_id, ctx, ui) {
        let w = effect_weight(cfg, &r);
        for s in &r.stats {
            match &s.form {
                Some(f) if w > 0.0 => {
                    ctx.grant_points[s.axis] += w * f.c0;
                    for (from, &k) in f.coeff.iter().enumerate().filter(|(_, k)| **k > 0.0) {
                        ctx.coupling.push(crate::Coupling { to: s.axis, from, k: w * k });
                    }
                }
                _ => ctx.grant_points[s.axis] += w * s.value,
            }
        }
    }
}

/// What her OWN grants do to eHP, from one read of the rows in the fight the
/// run scores, each at its row's Never / % / Always weight:
/// - returns the damage-taken multiplier `Π (1 − w·taken)` (Improved Parry,
///   Blastproof, Mighty Endurance & co.) — above 1 when a grant makes her
///   take MORE (The Deathdealer); 1 with nothing to fold;
/// - lowers the Scenario's enemy ignore-DEF in `ui` by the share her grants
///   cancel (The Towerhelm, Bloatshield Totem), so eHP reads them through
///   the one ignore-DEF term it already has.
pub fn apply_grant_ehp(
    cc: &DamageCompileCtx<'_>,
    acct: &DecodedAccount,
    champion_id: i64,
    ctx: &ChampionCtx,
    ui: &mut UiSettings,
) -> f64 {
    let rows = scored_effect_rows(cc, acct, champion_id, ctx, ui);
    ui.set_taken = set_taken_table(cc, acct, champion_id, ctx, ui);
    // The damage-taken cuts that only apply on one side of a stat threshold
    // ride per build (`Settings::taken_gates`), at their row's weight.
    ui.taken_gates = match &ui.damage {
        Some(cfg) => rows
            .iter()
            .filter(|r| r.modeled)
            .flat_map(|r| {
                let w = effect_weight(cfg, r);
                r.gates
                    .iter()
                    .filter(move |g| w > 0.0 && g.taken != 0.0)
                    .map(move |g| crate::GearGate::of(g, 0.0, 0.0, w * g.taken))
            })
            .collect(),
        None => Vec::new(),
    };
    let Some(cfg) = ui.damage.as_mut() else { return 1.0 };
    let modeled = || rows.iter().filter(|r| r.modeled);
    let taken = modeled()
        .filter(|r| r.taken != 0.0)
        .map(|r| 1.0 - effect_weight(cfg, r) * r.taken)
        .product::<f64>()
        .max(0.0);
    let kept: f64 = modeled()
        .filter(|r| r.ig_cut > 0.0)
        .map(|r| 1.0 - (effect_weight(cfg, r) * r.ig_cut).min(1.0))
        .product();
    cfg.enemy.ignore_def *= kept.clamp(0.0, 1.0);
    taken
}

/// Every set's damage-TAKEN cut by worn count, read in the Scenario's fight
/// (`combat::damage::set_skill_taken`) — the defensive twin of
/// [`set_damage_grants`], same completion/tier rules. Empty with no
/// Scenario; sets that cut nothing here are left out.
pub fn set_taken_table(
    cc: &DamageCompileCtx<'_>,
    acct: &DecodedAccount,
    champion_id: i64,
    ctx: &ChampionCtx,
    ui: &UiSettings,
) -> Vec<crate::SetTaken> {
    let Some(cfg) = &ui.damage else { return Vec::new() };
    let Some(ch) = acct.champions.iter().find(|c| c.id == champion_id) else {
        return Vec::new();
    };
    let u = scenario_units(cc, cfg, ctx, ch, ui.form);
    let (is_aoe, _) = scored_skill(cc, ch, cfg.skill_type_id, ui.form);
    // Two channels, each summed across the worn sets the way the game sums
    // them: the damage-taken cut, and — only while the Scenario counts set
    // shields — the shield's share of HP.
    let read = |skill: i64, copies: f64| -> (f64, f64) {
        let cut = combat::damage::set_skill_taken(
            cc.corpus,
            cc.vocab,
            skill,
            copies,
            is_aoe,
            &u.attacker,
            &u.target,
            &u.counts.battle,
        );
        let shield = if cfg.set_shields {
            combat::damage::set_skill_shield(cc.corpus, cc.vocab, skill, copies)
        } else {
            0.0
        };
        (cut, shield)
    };
    let empty = Vec::new();
    let mut out = Vec::new();
    for s in cc.sets_json.get("sets").and_then(Value::as_array).unwrap_or(&empty) {
        let Some(set) = s.get("setKindId").and_then(Value::as_i64) else { continue };
        let mut by_count = [0.0; BY_COUNT];
        let mut shield = [0.0; BY_COUNT];
        for n in 1..=SLOTS {
            if let Some(SetGrantAt { skill: Some(skill), copies, .. }) = set_grant_at(s, n) {
                (by_count[n], shield[n]) = read(skill, copies);
            }
        }
        if by_count.iter().chain(shield.iter()).any(|&v| v > 0.0) {
            out.push(crate::SetTaken { set, by_count, shield });
        }
    }
    out
}

/// Run-level conflicts the compile alone can't see. A flat-shield dilution
/// pulls HP DOWN while an eHP share pulls it UP — one optimism vector can't
/// bound both sides at once, so the run is refused in user language instead
/// of quietly mis-ranked. (An HP priority merely parks, like other
/// damage-owned axes; HP min floors are fine — feasibility runs on its own
/// machinery.)
pub fn validate_damage_run(ui: &UiSettings, damage: Option<&DamageObjective>) -> Result<(), UiMsg> {
    let Some(d) = damage else { return Ok(()) };
    let scored = ui.damage.as_ref().is_some_and(|c| c.priority > 0.0);
    if d.dilution.is_some() && scored && ui.ehp_priority > 0.0 {
        return Err(UiMsg::new(app_messages::DAMAGE_FLAT_SHIELD_EHP));
    }
    Ok(())
}

/// UI settings → solver settings. Priorities are POOL SHARES — eHP and
/// Damage included as pseudo-stats with their own sliders (ONE mode: the balanced/survival split is gone): every weight is
/// its share of the summed priorities, so eHP 50 / SPD 100 weighs ⅓ / ⅔.
/// A scored eHP parks the raw HP/DEF priorities; a scored Damage parks its
/// compiled formula axes plus the crit axes (mutually exclusive — the UI
/// locks their sliders). `damage` is the COMPILED objective (crates/combat
/// linear probe, done by the caller — None when unconfigured or the skill
/// is not scoreable); its weight/potential fields are set here.
/// `potentials`/`ehp_potential` start at 1.0 — the run fills them via
/// `stat_potentials` ghost runs before searching (reduction previews don't
/// need them). `folds` is the SSOT status-effect catalogue's fold table —
/// eHP reads the Scenario's OWN-side picks through it (a Decrease DEF on
/// the champion, a Weaken on her) the way Damage reads them in the compile.
pub fn solver_settings(
    ui: &UiSettings,
    ehp: EhpCurve,
    damage: Option<DamageObjective>,
    folds: &StatusFolds,
    // The champion's own defensive grants' taken multiplier
    // ([`apply_grant_ehp`]; 1 = none) — the caller reads it in the fight
    // it scores, since the compile context is its to build.
    grant_taken: f64,
) -> Settings {
    // eHP against THIS attacker ("rate eHP against this
    // attacker"): the enemy's Ignore DEF discounts our DEF, and our own
    // DEF buff/debuff, Weaken/Strengthen and defensive masteries ride
    // along — all fractions of the sheet, all read from the Scenario the
    // run scores.
    // Two more constants of the fight: a shield at
    // cast, as a share of max HP, soaks that much more before HP moves —
    // eHP × (1 + share); and the ENEMY's ATK buff/debuff scales every hit it
    // lands (its damage reads its ATK), so what she takes moves with it. A
    // FLAT shield is a size, not a share, and is left to Damage.
    let (ehp_def_scale, ehp_taken_mult) = ui.damage.as_ref().map_or((1.0, 1.0), |cfg| {
        let own = fold_status_effects(&cfg.own_effects, &folds.own);
        let enemy = fold_status_effects(&cfg.enemy_effects, &folds.enemy);
        let shield = if cfg.own_shield_flat > 0.0 { 0.0 } else { cfg.own_shield.max(0.0) };
        (
            (1.0 - cfg.enemy.ignore_def.clamp(0.0, 1.0)) * own.own_mults[DEF],
            own.ehp_taken_mult * grant_taken.max(0.0) * enemy.enemy_mults[ATK] / (1.0 + shield),
        )
    });
    let mut ehp_share = priority_share(ui.ehp_priority);
    let mut damage_share = match (&damage, &ui.damage) {
        (Some(_), Some(cfg)) => priority_share(cfg.priority),
        _ => 0.0,
    };
    let mut shares = [0.0f64; STATS];
    for (s, share) in shares.iter_mut().enumerate() {
        if let Some(cfg) = ui.stats.get(s) {
            *share = priority_share(cfg.priority);
        }
    }
    // eHP owns HP and DEF whenever it is scored.
    if ehp_share > 0.0 {
        shares[HP] = 0.0;
        shares[DEF] = 0.0;
    }
    // The anomalous axes are SCENARIO MODIFIERS, not targetable stats:
    // they reach the score only through the Damage and
    // eHP folds, exactly as DEF% and flat DEF reach the score as one DEF.
    // The UI offers them neither a slider nor a min/max, so anything still
    // sitting on them in a STORED settings row is unreachable — park it
    // (here for the share, below for the rule) rather than let an invisible
    // weight or floor decide builds nobody can see or unset.
    for share in shares.iter_mut().skip(crate::ANOM) {
        *share = 0.0;
    }
    // A SATURATED axis (min ≥ cap — e.g. C.RATE min 100% + cap 100%) scores
    // identically on every feasible build: the min floor forces at least
    // the cap, the cap clamps the score there. Its priority is dead weight
    // that only dilutes the other shares' normalization, so it parks
    // (ranking-neutral by construction).
    for (s, share) in shares.iter_mut().enumerate() {
        if let Some(cfg) = ui.stats.get(s) {
            if let (Some(min), Some(cap)) = (cfg.min, cfg.cap) {
                if min >= cap {
                    *share = 0.0;
                }
            }
        }
    }
    // Tie breakers: "ehp", "damage" or a stat axis index — unknown entries
    // drop, and a damage key without a compiled objective drops with them
    // (there is nothing to compute it from).
    let mut tie_breakers: Vec<TieBreak> = ui
        .tie_breakers
        .iter()
        .filter_map(|v| {
            if v.as_str() == Some("ehp") {
                return Some(TieBreak::Ehp);
            }
            if v.as_str() == Some("damage") {
                return damage.is_some().then_some(TieBreak::Damage);
            }
            let axis = v.as_u64()? as usize;
            (axis < STATS).then_some(TieBreak::Stat(axis))
        })
        .collect();
    // Score-less run: the FIRST tie breaker is promoted to the objective —
    // eHP first scores pure eHP, damage first pure expected damage, a stat
    // first scores like that stat at 100% — and the rest keep breaking its
    // ties. Without this every sheet scores 0.0, nothing prunes, and the
    // search is an exhaustive crawl for an arbitrary ranking. The UI
    // mirrors the rule (Optimize disabled when neither a priority nor a
    // tie breaker is set).
    if ehp_share <= 0.0 && damage_share <= 0.0 && shares.iter().sum::<f64>() <= 0.0 {
        match tie_breakers.first().copied() {
            Some(TieBreak::Ehp) => {
                ehp_share = PRIORITY_MAX;
                tie_breakers.remove(0);
            }
            Some(TieBreak::Damage) => {
                damage_share = PRIORITY_MAX;
                tie_breakers.remove(0);
            }
            // Only an axis the RULES can carry. Anomalous axes are parked
            // (the share loop above, the `take(ANOM)` below), so promoting one
            // would leave `total > 0` with every rule weight at 0 — every
            // sheet scoring 0.0, the bound equal to the floor, nothing pruning
            // at all. Such a key stays a tie breaker, which still ranks by it.
            Some(TieBreak::Stat(axis)) if axis < crate::ANOM => {
                shares[axis] = PRIORITY_MAX;
                tie_breakers.remove(0);
            }
            _ => {}
        }
    }
    // The anomalous damage-TAKEN axes eHP folds — computed AFTER the
    // promotion above, because a scoreless run whose first tie breaker is
    // "ehp" has just become an eHP run. An eHP TIE BREAKER that stayed a
    // breaker reads the same factored `ehp_at` as the score does, so it
    // needs the folds too, or ties would rank by a different eHP than the
    // one that produced them.
    //
    // Read from the Scenario's enemy even when Damage is not scored — a
    // survival run still fights a specific enemy, and that is what says
    // whether PvP 🛡 applies.
    let taken_axes: Vec<usize> = if ehp_share > 0.0 || tie_breakers.contains(&TieBreak::Ehp) {
        ui.damage.as_ref().map_or_else(Vec::new, |cfg| cfg.enemy.anom_axes(AnomDirection::Taken))
    } else {
        Vec::new()
    };
    // A scored Damage owns its formula axes plus the crit axes it actually
    // READS (`reads_axis`) — their raw priorities park (the UI locks the
    // sliders; parking here keeps stored values inert exactly like eHP's
    // HP/DEF rule). The crit-hit reading PRESUMES the crit
    // and never reads C.RATE; "never crits" reads neither crit
    // stat — an unread axis stays the user's own signal and scoreable.
    if damage_share > 0.0 {
        if let Some(d) = &damage {
            for (s, share) in shares.iter_mut().enumerate() {
                if d.formula_axis(s) {
                    *share = 0.0;
                }
            }
            for s in [CR, CD] {
                if d.reads_axis(s) {
                    shares[s] = 0.0;
                }
            }
            // A flat-shield dilution OWNS the HP axis (downward) — a stored
            // HP priority parks like the other owned axes; the run-level
            // eHP conflict is a hard error instead (`validate_damage_run`).
            if d.dilution.is_some() {
                shares[HP] = 0.0;
            }
        }
    }
    // A run whose score is ONE objective ranks by that quantity alone, so a
    // tie key on it can never split a score tie — but its mere presence arms
    // tie mode, whose strict-< bound cuts keep every score-tied branch alive.
    // Drop that dead weight, and ONLY that: with anything else in the pool
    // the key stays, because equal composite scores can still differ on it
    // (SPD 100 + ACC 100 ties at one score across different SPD/ACC splits —
    // a SPD key then picks the higher-SPD build). Min/Max never enters this:
    // a bound is not a score. Mirrored by the UI's `tieBlockedTip`, which
    // greys out exactly the keys this drops.
    let weighted_axes = shares.iter().filter(|s| **s > 0.0).count();
    let objectives = weighted_axes + usize::from(ehp_share > 0.0) + usize::from(damage_share > 0.0);
    if objectives == 1 {
        if ehp_share > 0.0 {
            tie_breakers.retain(|t| *t != TieBreak::Ehp);
        } else if damage_share > 0.0 {
            tie_breakers.retain(|t| *t != TieBreak::Damage);
        } else if let Some(sole) = (0..STATS).find(|s| shares[*s] > 0.0) {
            tie_breakers.retain(|t| *t != TieBreak::Stat(sole));
        }
    }
    let total = ehp_share + damage_share + shares.iter().sum::<f64>();
    // A stat whose limits read WITH the champion's own picked buffs
    // (`with_buffs`): "SPD Min 300" under Increase SPD
    // 30% asks for 300 on the buffed sheet. The search speaks gear totals,
    // so each such limit is turned back into one — the stat effects scale
    // the sheet, the crit effects add flat points. Off, the limit is the
    // plain sheet's, as typed.
    let own_fx = ui
        .damage
        .as_ref()
        .map(|cfg| fold_status_effects(&cfg.own_effects, &folds.own))
        .unwrap_or_default();
    let mut rules = [StatRule::default(); STATS];
    for (s, rule) in rules.iter_mut().enumerate().take(crate::ANOM) {
        if let Some(cfg) = ui.stats.get(s) {
            let (m, add) = if s < crate::CORE_STATS && cfg.with_buffs {
                (own_fx.own_mults[s], own_fx.crit_delta[s])
            } else {
                (1.0, 0.0)
            };
            let gear = |x: Option<f64>| x.map(|v| if m > 0.0 { (v - add) / m } else { v });
            *rule = StatRule {
                weight: if total > 0.0 { shares[s] / total } else { 0.0 },
                min: gear(cfg.min),
                max: gear(cfg.max),
                cap: gear(cfg.cap),
            };
        }
    }
    let mut slot_enabled = [true; SLOTS];
    for (slot, item) in slot_enabled.iter_mut().enumerate() {
        if let Some(cfg) = ui.slots.get(&(slot + 1).to_string()) {
            *item = cfg.mode() == SlotMode::Search;
        }
    }
    let damage = damage.map(|mut d| {
        d.weight = if total > 0.0 { damage_share / total } else { 0.0 };
        d.potential = 1.0;
        d
    });
    Settings {
        ehp_weight: if total > 0.0 { ehp_share / total } else { 0.0 },
        // The worn sets' cuts and shields ride their own axes, whatever the
        // enemy kind — read only where eHP is (no eHP read, nothing to fold).
        set_taken: if ehp_share > 0.0 || tie_breakers.contains(&TieBreak::Ehp) {
            ui.set_taken.clone()
        } else {
            Vec::new()
        },
        taken_gates: if ehp_share > 0.0 || tie_breakers.contains(&TieBreak::Ehp) {
            ui.taken_gates.clone()
        } else {
            Vec::new()
        },
        taken_axes,
        rules,
        potentials: [1.0; STATS],
        ehp_potential: 1.0,
        required_sets: ui
            .required_sets
            .iter()
            .filter(|r| r.pieces > 0)
            .map(|r| (r.set, r.pieces))
            .collect(),
        slot_enabled,
        tie_breakers,
        tie_tolerance: (ui.tie_tolerance / 100.0)
            .clamp(0.0, appconfig::TIE_TOLERANCE_MAX_PCT / 100.0),
        top_n: ui.search.top_n.max(1),
        ehp,
        ehp_def_scale,
        ehp_taken_mult,
        damage,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    /// A slot the game adds must reach every table by worn pieces.
    #[test]
    fn the_slots_are_the_games() {
        let mut ids: Vec<usize> = gamelink::surface::surface()
            .artifacts
            .slots
            .keys()
            .filter_map(|k| k.parse().ok())
            .collect();
        ids.sort_unstable();
        assert_eq!(ids, (1..=SLOTS).collect::<Vec<_>>());
    }

    #[test]
    fn ascended_variant_never_scores_above_the_chosen_ascension() {
        // Made-up base 100, divisor 10: the corpus lacks +3.
        let ids = [100, 101, 102, 104, 105, 106];
        assert_eq!(ascended_variant(&ids, 100, 10, Some(3)), 102);
        assert_eq!(ascended_variant(&ids, 100, 10, Some(4)), 104);
        assert_eq!(ascended_variant(&ids, 100, 10, Some(9)), 106);
        assert_eq!(ascended_variant(&ids, 100, 10, None), 106);
        assert_eq!(ascended_variant(&[105, 106], 105, 10, Some(2)), 105);
    }

    /// The decode boundary's contract, pinned: the grid recovers the number a
    /// designer typed, a zero/negative grid disables it, and a non-finite
    /// value passes through untouched rather than becoming NaN-over-grid.
    #[test]
    fn snap_fixed_recovers_the_designers_number() {
        let g = 10000.0;
        // The Q32.32 decode of a designer's 5% / 15% / 30%.
        assert_eq!(snap_fixed(0.049999999813735485, g), 0.05);
        assert_eq!(snap_fixed(0.14999999990686774, g), 0.15);
        assert_eq!(snap_fixed(0.2999999998137355, g), 0.3);
        // Absolute lines are exact integers and must survive as such.
        assert_eq!(snap_fixed(3000.0, g), 3000.0);
        // Disabled: the hand-built fixtures rely on this.
        assert_eq!(snap_fixed(0.123456789, 0.0), 0.123456789);
        assert_eq!(snap_fixed(0.123456789, -1.0), 0.123456789);
        // Non-finite passes through — never `NaN / grid`.
        assert!(snap_fixed(f64::NAN, g).is_nan());
        assert_eq!(snap_fixed(f64::INFINITY, g), f64::INFINITY);
    }

    /// A line's total is on the grid even though its parts are snapped
    /// separately — two grid-clean values still sum off-grid in binary.
    #[test]
    fn decode_block_totals_land_on_the_grid() {
        let r = rules();
        // statValue decodes to 0.1, glyphValue to 0.2 — the classic
        // `0.1 + 0.2 == 0.30000000000000004`.
        let block = json!({
            "id": 1,
            "statValue": (0.1 * r.fixed_scale) as i64,
            "glyphValue": (0.2 * r.fixed_scale) as i64,
        });
        let (line, glyph) =
            decode_block(&block, r.fixed_scale, r.decode_grid).expect("a non-zero block decodes");
        assert_eq!(line.value, 0.3, "the LINE total must be on the grid, not 0.30000000000000004");
        assert_eq!(glyph, 0.2);
    }

    fn rules() -> GameRules {
        GameRules {
            fixed_scale: 4294967296.0,
            decode_grid: 10000.0,
            hero_id_divisor: 10,
            skill_id_divisor: 100,
            metamorph_form_digit: 8,
            cooldown_book: "CooltimeTurn".into(), // ssot-allow: test fixture mirrors the SSOT
            kits: HashMap::new(),
            ignore_def_field: "IgnoreDefence".into(),
            stat_axes: stat_axes_from(|id| {
                [
                    "Health",
                    "Attack",
                    "Defence",
                    "Speed",
                    "Resistance",
                    "Accuracy",
                    "CriticalChance",
                    "CriticalDamage",
                ]
                .get((id - 1) as usize)
                .map(|s| s.to_string())
            }),
            slot_ids: (1..=SLOTS as u8).collect(),
            main_stats: HashMap::from([
                (1u8, vec!["1:flat".to_string()]),
                (5u8, vec!["2:flat".to_string()]),
            ]),
            slot_unlock_ascension: HashMap::from([(8u8, 5), (9u8, 6)]),
            slot_unlock_rank: HashMap::from([(7u8, 4), (8u8, 5), (9u8, 6)]),
            // Weapon (slot 5): SPD and DEF legal at rank 6; HP-flat only at
            // rank 6. Rank 5 has no SPD ascension (legality varies by rank).
            ascend_values: HashMap::from([(
                5u8,
                HashMap::from([
                    (
                        6i64,
                        HashMap::from([
                            ("4:flat".to_string(), 5.0),
                            ("3:flat".to_string(), 80.0),
                            ("1:flat".to_string(), 1224.0),
                        ]),
                    ),
                    (5i64, HashMap::from([("1:flat".to_string(), 870.0)])),
                ]),
            )]),
            // SPD glyph ceiling: 12 at rank 6, 5 at rank 4 — a floor is capped
            // by the piece's own rank.
            glyph_max: HashMap::from([
                (6i64, HashMap::from([("4:flat".to_string(), 12.0)])),
                (4i64, HashMap::from([("4:flat".to_string(), 5.0)])),
            ]),
            // Weapon flat-ATK primary at rank 6 (milestones) and rank 4
            // (sparse: 16 only) — the level-16 transform's lookups.
            main_by_level: HashMap::from([
                (
                    6i64,
                    HashMap::from([(
                        5u8,
                        HashMap::from([(
                            "2:flat".to_string(),
                            HashMap::from([
                                (0i64, 40.0),
                                (4, 90.0),
                                (8, 140.0),
                                (12, 190.0),
                                (16, 265.0),
                            ]),
                        )]),
                    )]),
                ),
                (
                    4i64,
                    HashMap::from([(
                        5u8,
                        HashMap::from([("2:flat".to_string(), HashMap::from([(16i64, 160.0)]))]),
                    )]),
                ),
            ]),
            // Weapon ascension by level at rank 6 — the max-ascension
            // transform's per-level values (cap = rank). SPD/DEF carry the
            // level-3 cells the reroll tests read; HP-flat the full ladder.
            ascend_by_level: HashMap::from([(
                5u8,
                HashMap::from([(
                    6i64,
                    HashMap::from([
                        (
                            "1:flat".to_string(),
                            HashMap::from([
                                (1i64, 150.0),
                                (2, 300.0),
                                (3, 450.0),
                                (4, 600.0),
                                (5, 800.0),
                                (6, 1224.0),
                            ]),
                        ),
                        ("4:flat".to_string(), HashMap::from([(3i64, 3.0), (6, 5.0)])),
                        ("3:flat".to_string(), HashMap::from([(3i64, 40.0), (6, 80.0)])),
                    ]),
                )]),
            )]),
            max_level: 16,
            ascend_min_level: 12,
            raise_caps: RaiseCaps { max_level: 60, max_grade: 6, ascend_from_grade: 2 },
        }
    }

    fn ui() -> UiSettings {
        serde_json::from_value(json!({
            "mode": "balanced",
            "stats": (0..8).map(|_| json!({"priority": 15, "min": null, "max": null, "cap": null})).collect::<Vec<_>>(),
            "requiredSets": [],
            "excludedSets": [],
            "slots": {},
            "pool": {"othersGear": true, "excludedChampions": [], "excludedTags": [0]},
            "search": {"topN": 10}
        }))
        .unwrap()
    }

    fn scale(v: f64) -> f64 {
        v * 4294967296.0
    }

    #[test]
    fn decode_and_pool_end_to_end() {
        let artifacts = json!({"artifacts": [
            // Legal helmet (slot 1, HP flat main) worn by the champion.
            {"id": 11, "kindId": 1, "setKindId": 9, "level": 4, "rankId": 5, "rarityId": 3,
             "primary": {"id": 1, "isAbsolute": 1, "statValue": scale(1044.0), "glyphValue": 0, "mValue": 0},
             "secondary": [{"id": 5, "isAbsolute": 1, "statValue": scale(8.0), "glyphValue": 0, "mValue": 0}]},
            // Illegal main for slot 1 → dropped.
            {"id": 12, "kindId": 1, "setKindId": 9, "level": 4, "rankId": 5, "rarityId": 3,
             "primary": {"id": 2, "isAbsolute": 1, "statValue": scale(64.0), "glyphValue": 0, "mValue": 0},
             "secondary": []},
            // Weapon (slot 5) worn by a tag-protected champion → dropped.
            {"id": 13, "kindId": 5, "setKindId": 2, "level": 4, "rankId": 5, "rarityId": 3,
             "primary": {"id": 2, "isAbsolute": 1, "statValue": scale(64.0), "glyphValue": 0, "mValue": 0},
             "secondary": []},
            // Amulet (slot 8) — champion ascension 0 → locked → dropped.
            {"id": 14, "kindId": 8, "setKindId": 2, "level": 4, "rankId": 5, "rarityId": 3,
             "primary": null, "secondary": []},
            // Ring (slot 7) locked to another faction → dropped.
            {"id": 15, "kindId": 7, "setKindId": 0, "requiredFraction": 11, "level": 4,
             "rankId": 5, "rarityId": 3, "primary": null, "secondary": []},
            // Ring locked to the champion's OWN faction → stays.
            {"id": 16, "kindId": 7, "setKindId": 0, "requiredFraction": 2, "level": 4,
             "rankId": 5, "rarityId": 3, "primary": null, "secondary": []}
        ]});
        // grade 6 = every accessory slot unlocked; this case exercises the
        // faction filter, not the rank/ascension gates.
        let champions = json!({"champions": [
            {"id": 3, "typeId": 6250, "grade": 6, "artifacts": {"1": 11}, "masteries": [500112, 500343]},
            {"id": 7, "typeId": 100, "grade": 6, "artifacts": {"5": 13}}
        ]});
        let bonuses = json!({"heroes": {"3": {
            "base": {"Health": 12795.0, "Attack": 519.0, "Defence": 761.0, "Speed": 101.0,
                     "Resistance": 30.0, "Accuracy": 0.0, "CriticalChance": 0.15, "CriticalDamage": 0.5},
            "total": {"Health": 5518.7, "Speed": 29.0},
            "artifacts": {"Health": 5262.8, "Speed": 29.0},
            // Masteries sheet: one +75 ATK stat node + a LoS term of 0 (no
            // stat sets worn) — exactly what store_sync captures.
            "masteries": {"Attack": 75.0},
            "masteryIds": [500112, 500343]
        }}});
        let tags = json!({"champions": {"7": [0]}});

        let acct = decode_account(&artifacts, &champions, &bonuses, &tags, &rules());
        assert_eq!(acct.pieces.len(), 6);
        assert_eq!(acct.pieces[0].owner, Some(3));
        assert_eq!(acct.pieces[0].piece.lines.len(), 2);
        assert!((acct.pieces[0].piece.lines[0].value - 1044.0).abs() < 1e-9);
        assert_eq!(acct.pieces[4].required_faction, 11);

        // Anomalous decode: ids 11..18 land on axes 8..15; the damage-TAKEN
        // family arrives NEGATIVE from the game and folds to magnitude; ids
        // outside both ranges (9 = CriticalHeal) drop like before.
        let anomalous = json!({"artifacts": [
            {"id": 90, "kindId": 7, "setKindId": 58, "level": 0, "rankId": 5, "rarityId": 5,
             "primary": {"id": 2, "isAbsolute": 1, "statValue": scale(100.0), "glyphValue": 0, "mValue": 0},
             "secondary": [
                {"id": 11, "isAbsolute": 0, "statValue": scale(0.0125), "glyphValue": 0, "mValue": 0},
                {"id": 16, "isAbsolute": 0, "statValue": scale(-0.0125), "glyphValue": 0, "mValue": 0},
                {"id": 9, "isAbsolute": 0, "statValue": scale(0.05), "glyphValue": 0, "mValue": 0}
             ]}
        ]});
        let anom_acct = decode_account(&anomalous, &json!({}), &json!({}), &json!({}), &rules());
        let ring = &anom_acct.pieces[0].piece;
        assert_eq!(ring.lines.len(), 3); // primary + 2 anomalous; CriticalHeal dropped
        assert_eq!(ring.lines[1].stat, crate::ANOM);
        assert!((ring.lines[1].value - 0.0125).abs() < 1e-12);
        assert_eq!(ring.lines[2].stat, crate::ANOM + 5); // pvpDmgMinus, id 16
        assert!(
            (ring.lines[2].value - 0.0125).abs() < 1e-12,
            "taken-family folds to a positive magnitude"
        );
        assert!(ring.lines[2].adds_directly());
        assert_eq!(stat_variant_key(ring.lines[2].stat, ring.lines[2].flat), "16:pct");

        // Champion 3 is HighElves (faction 2): the faction-11 ring drops,
        // its own-faction ring stays.
        let (pool, fixed, report) = build_pool(&acct, 3, 2, &ui(), &rules());
        assert_eq!(pool.len(), 2);
        assert!(pool.iter().any(|p| p.id == 11));
        assert!(pool.iter().any(|p| p.id == 16));
        assert!(fixed.is_empty());
        assert_eq!(report.owned, 6);
        assert_eq!(report.dropped.main_not_allowed, 1);
        assert_eq!(report.dropped.tag_protected, 1);
        assert_eq!(report.dropped.ascension_locked, 1);
        assert_eq!(report.dropped.faction_locked, 1);

        // Unknown champion faction (0): every faction-locked accessory drops.
        let (pool0, _, report0) = build_pool(&acct, 3, 0, &ui(), &rules());
        assert_eq!(report0.dropped.faction_locked, 2);
        assert!(!pool0.iter().any(|p| p.id == 15 || p.id == 16));

        // Set 0 — "no set" — bans like any other set. It is not a game set
        // (the corpus starts at 1) but it IS a real pool filter, and the UI
        // offers it as a tile, so the ban must reach here: ring 16 is the
        // surviving setless piece and excluding 0 must drop it.
        let mut ui_no_set = ui();
        ui_no_set.excluded_sets = vec![0];
        let (pool_ns, _, report_ns) = build_pool(&acct, 3, 2, &ui_no_set, &rules());
        assert!(!pool_ns.iter().any(|p| p.id == 16));
        assert_eq!(report_ns.dropped.set_excluded, 1);
        // The set-bearing helmet is untouched by a no-set ban.
        assert!(pool_ns.iter().any(|p| p.id == 11));

        // Keep-current on slot 1: the worn helmet becomes a fixed piece and
        // slot 1 contributes no candidates.
        let mut ui_keep = ui();
        ui_keep.slots.insert(
            "1".into(),
            serde_json::from_value(json!({"mode": "current", "mains": []})).unwrap(),
        );
        let (pool_keep, fixed_keep, report_keep) = build_pool(&acct, 3, 2, &ui_keep, &rules());
        assert_eq!(fixed_keep.len(), 1);
        assert_eq!(fixed_keep[0].id, 11);
        assert_eq!(report_keep.fixed_piece_ids, vec![11]);
        assert!(!pool_keep.iter().any(|p| p.slot == 1));

        // Empty on slot 1: no fixed piece, and no candidates either. (The
        // retired `enabled: false` spelling is the store's to rewrite on
        // open — `src-tauri/src/migrations.rs` — so it never reaches here.)
        let mut ui_empty = ui();
        ui_empty.slots.insert(
            "1".into(),
            serde_json::from_value(json!({"mode": "empty", "mains": []})).unwrap(),
        );
        let (pool_empty, fixed_empty, _) = build_pool(&acct, 3, 2, &ui_empty, &rules());
        assert!(fixed_empty.is_empty());
        assert!(!pool_empty.iter().any(|p| p.slot == 1));

        // Without mastery defs the captured sheet still strips out of
        // `other` (nodes re-add as zero — defs unknown) and no amplifier.
        let (ctx_nodefs, _) = champion_ctx(&acct, 3, &[], None, 1).expect("capture present");
        assert!((ctx_nodefs.other[1] - (0.0 - 75.0)).abs() < 1e-9);
        assert_eq!(ctx_nodefs.set_amplifier, 1.0);

        // With defs + the real picks: the +75 ATK node re-adds (other's ATK
        // returns to total−artifacts) and the picked LoS arms the amplifier.
        let mastery_defs = vec![
            MasteryDef {
                id: 500112,
                line: Some(StatLine { stat: 1, flat: true, value: 75.0 }),
                set_amplifier: None,
            },
            MasteryDef { id: 500343, line: None, set_amplifier: Some(0.15) },
        ];
        let (ctx, current) =
            champion_ctx(&acct, 3, &mastery_defs, None, 1).expect("capture present");
        assert!((ctx.base[0] - 12795.0).abs() < 1e-9);
        assert!((ctx.other[0] - (5518.7 - 5262.8)).abs() < 1e-6);
        assert!((current[0] - (12795.0 + 5518.7)).abs() < 1e-6);
        assert!((ctx.other[3]).abs() < 1e-9); // SPD: total 29 − artifacts 29
        assert!((ctx.other[1]).abs() < 1e-9); // ATK: −sheet 75 + node 75
        assert!((ctx.set_amplifier - 1.15).abs() < 1e-9);
        assert!((ctx.los_amp - 0.15).abs() < 1e-9);

        // Theorycraft: dropping LoS from the picks disarms the amplifier and
        // keeps only the stat node.
        let (ctx_theorycraft, _) =
            champion_ctx(&acct, 3, &mastery_defs, Some(&[500112]), 1).expect("capture present");
        assert_eq!(ctx_theorycraft.set_amplifier, 1.0);
        assert!((ctx_theorycraft.other[1]).abs() < 1e-9);

        // No masteries capture: her real picks stay lumped in `other`, and
        // picks of a team from elsewhere swap her nodes for theirs rather
        // than being dropped.
        let mut no_sheet = acct.clone();
        no_sheet.champions.iter_mut().find(|c| c.id == 3).unwrap().masteries_bonus = None;
        let lumped = champion_ctx(&no_sheet, 3, &mastery_defs, None, 1).unwrap().0;
        assert!((lumped.other[1]).abs() < 1e-9); // ATK: total − artifacts, untouched
        assert_eq!(lumped.set_amplifier, 1.0);
        let theirs = champion_ctx(&no_sheet, 3, &mastery_defs, Some(&[]), 1).unwrap().0;
        assert!((theirs.other[1] - (0.0 - 75.0)).abs() < 1e-9); // her +75 ATK node out

        // Aura + area (proposal §3/§4): percent lines are fractions of BASE,
        // flat lines add outright, and BOTH `other` and `current` move — in
        // this fight the champion really does have those stats.
        let tracks: HashMap<String, AreaTrackDef> = [
            ("hp".to_string(), AreaTrackDef { axis: Some(0), percent: true }),
            ("res".to_string(), AreaTrackDef { axis: Some(4), percent: false }),
            ("cdmg".to_string(), AreaTrackDef { axis: Some(CD), percent: true }),
            ("ignoreDef".to_string(), AreaTrackDef { axis: None, percent: true }),
            // A stat id the axis space does not cover resolves to an
            // out-of-range axis, never to `None` — `None` means Ignore DEF.
            ("bogus".to_string(), AreaTrackDef { axis: Some(usize::MAX), percent: true }),
        ]
        .into_iter()
        .collect();
        let ui_ctx: UiContext = serde_json::from_value(json!({
            // HP's aura is a share of base; ACC's is flat points.
            "aura": [{ "axis": 0, "amount": 0.33 }, { "axis": ACC, "amount": 30.0 }],
            "area": "dragon",
            "areaBonuses": {
                "dragon": {
                    "hp": 0.2, "res": 80.0, "cdmg": 0.3, "ignoreDef": 0.06, "bogus": 9.0,
                },
                // A row for an area the scenario is NOT set to contributes
                // nothing, but survives the round trip.
                "hydra": { "hp": 0.5 },
            },
        }))
        .unwrap();
        let bonus = context_bonus(&ui_ctx, &tracks);
        assert!(!bonus.is_empty());
        assert!((bonus.percent[0] - (0.33 + 0.2)).abs() < 1e-9);
        assert!((bonus.flat[4] - 80.0).abs() < 1e-9);
        assert!((bonus.flat[ACC] - 30.0).abs() < 1e-9, "an ACC aura is 30 points");
        assert_eq!(bonus.percent[ACC], 0.0, "and never a share of base ACC");
        assert!((bonus.ignore_def - 0.06).abs() < 1e-9);

        let (mut ctx_area, mut current_area) =
            champion_ctx(&acct, 3, &mastery_defs, None, 1).expect("capture present");
        let hp_other = ctx_area.other[0];
        let hp_current = current_area[0];
        apply_context_bonus(&mut ctx_area, &mut current_area, &bonus);
        let added_hp = 12795.0 * 0.53;
        assert!((ctx_area.other[0] - (hp_other + added_hp)).abs() < 1e-6);
        assert!((current_area[0] - (hp_current + added_hp)).abs() < 1e-6);
        assert!((ctx_area.other[4] - (ctx.other[4] + 80.0)).abs() < 1e-9);
        assert!((ctx_area.other[ACC] - (ctx.other[ACC] + 30.0)).abs() < 1e-9);
        // The CRIT axes are the documented exception: a "percent" value there
        // is an ABSOLUTE addition to the crit fraction, exactly as a gear crit
        // line is (`StatLine::adds_directly`). Scaling it by base would give
        // half of what the game's own Area Bonuses screen adds.
        assert!(
            (ctx_area.other[CD] - (ctx.other[CD] + 0.3)).abs() < 1e-9,
            "a C.DMG area track adds its 30 points, not 30% of the base"
        );
        assert!((current_area[CD] - (current[CD] + 0.3)).abs() < 1e-9);
        // The unresolvable track contributed to nothing at all — in particular
        // not to Ignore DEF, which is the `axis: None` column alone.
        assert!((bonus.ignore_def - 0.06).abs() < 1e-9);
        // The base sheet itself is untouched — percent lines READ it.
        assert!((ctx_area.base[0] - 12795.0).abs() < 1e-9);

        // An empty context is bit-identical to no context at all.
        let (mut ctx_none, mut current_none) =
            champion_ctx(&acct, 3, &mastery_defs, None, 1).expect("capture present");
        let empty = context_bonus(&UiContext::default(), &tracks);
        assert!(empty.is_empty());
        apply_context_bonus(&mut ctx_none, &mut current_none, &empty);
        assert_eq!(ctx_none.other, ctx.other);
        assert_eq!(current_none, current);

        let st = solver_settings(
            &ui(),
            EhpCurve { max_mitigation: 0.85, def_exp_factor: 2.0, def_exp_divisor: 3000.0 },
            None,
            &StatusFolds::default(),
            1.0,
        );
        assert_eq!(st.top_n, 10);
        // Eight equal shares → each weighs 1/8 of the pool.
        assert!((st.rules[0].weight - 0.125).abs() < 1e-9);
    }

    #[test]
    fn theorycraft_glyph_floors() {
        let artifacts = json!({"artifacts": [
            // Weapon: SPD substat glyphed +2 (6 rolled), HP% substat
            // unglyphed, HP-flat ascension bonus.
            {"id": 31, "kindId": 5, "setKindId": 2, "level": 16, "rankId": 6, "rarityId": 4,
             "ascendLevel": 3,
             "primary": {"id": 2, "isAbsolute": 1, "statValue": scale(100.0), "glyphValue": 0, "mValue": 0},
             "secondary": [
                {"id": 4, "isAbsolute": 1, "statValue": scale(6.0), "glyphValue": scale(2.0), "mValue": 0},
                {"id": 1, "isAbsolute": 0, "statValue": scale(0.06), "glyphValue": 0, "mValue": 0}
             ],
             "ascend": {"id": 1, "isAbsolute": 1, "statValue": scale(750.0), "glyphValue": 0, "mValue": 0}},
            // A rank-4 weapon: its SPD glyph can't exceed the rank-4 ceiling (5).
            {"id": 35, "kindId": 5, "setKindId": 2, "level": 12, "rankId": 4, "rarityId": 3,
             "primary": {"id": 2, "isAbsolute": 1, "statValue": scale(80.0), "glyphValue": 0, "mValue": 0},
             "secondary": [
                {"id": 4, "isAbsolute": 1, "statValue": scale(4.0), "glyphValue": scale(1.0), "mValue": 0}
             ]}
        ]});
        let acct = decode_account(
            &artifacts,
            &json!({"champions": [{"id": 3, "typeId": 6250, "grade": 6}]}),
            &json!({"heroes": {}}),
            &json!({"members": {}}),
            &rules(),
        );
        let line_of = |p: &Piece, stat: usize, flat: bool| -> StatLine {
            *p.lines.iter().find(|l| l.stat == stat && l.flat == flat).expect("line present")
        };

        assert!(!theorycraft_active(&ui()));

        // Floor SPD glyphs at 5: the +2 glyph rises to +5 (6+2 → 6+5); the
        // untouched HP% substat and the primary stay exact.
        let mut ui_floor = ui();
        ui_floor.glyphs.insert("4:flat".into(), UiGlyphFloor { value: Some(5.0), exact: false });
        assert!(theorycraft_active(&ui_floor));
        let (pool, _, _) = build_pool(&acct, 3, 2, &ui_floor, &rules());
        let p31 = pool.iter().find(|p| p.id == 31).unwrap();
        assert!((line_of(p31, 3, true).value - 11.0).abs() < 1e-9);
        assert!((line_of(p31, 0, false).value - 0.06).abs() < 1e-9);
        assert!((line_of(p31, 1, true).value - 100.0).abs() < 1e-9);

        // A floor below the real glyph changes nothing (max semantics)…
        ui_floor.glyphs.insert("4:flat".into(), UiGlyphFloor { value: Some(1.0), exact: false });
        let (pool, _, _) = build_pool(&acct, 3, 2, &ui_floor, &rules());
        assert!(
            (line_of(pool.iter().find(|p| p.id == 31).unwrap(), 3, true).value - 8.0).abs() < 1e-9
        );
        // …while 0 + exact strips the kind's glyphs entirely.
        ui_floor.glyphs.insert("4:flat".into(), UiGlyphFloor { value: Some(0.0), exact: true });
        let (pool, _, _) = build_pool(&acct, 3, 2, &ui_floor, &rules());
        assert!(
            (line_of(pool.iter().find(|p| p.id == 31).unwrap(), 3, true).value - 6.0).abs() < 1e-9
        );
        // Exact ticked with NO value means the same strip (effective 0) —
        // the UI can toggle exact on an empty row.
        ui_floor.glyphs.insert("4:flat".into(), UiGlyphFloor { value: None, exact: true });
        assert!(theorycraft_active(&ui_floor));
        let (pool, _, _) = build_pool(&acct, 3, 2, &ui_floor, &rules());
        assert!(
            (line_of(pool.iter().find(|p| p.id == 31).unwrap(), 3, true).value - 6.0).abs() < 1e-9
        );
        // Empty + not exact changes nothing.
        ui_floor.glyphs.insert("4:flat".into(), UiGlyphFloor { value: None, exact: false });
        assert!(!theorycraft_active(&ui_floor));
        let (pool, _, _) = build_pool(&acct, 3, 2, &ui_floor, &rules());
        assert!(
            (line_of(pool.iter().find(|p| p.id == 31).unwrap(), 3, true).value - 8.0).abs() < 1e-9
        );

        // The RANK CAP: a floor of 12 lands fully on the rank-6 piece (SPD
        // 4 substat + 12 glyph = 16), but the rank-4 piece caps at its own
        // ceiling 5 (SPD 4 substat + 5 glyph = 9), never 12.
        ui_floor.glyphs.insert("4:flat".into(), UiGlyphFloor { value: Some(12.0), exact: true });
        let (pool, _, _) = build_pool(&acct, 3, 2, &ui_floor, &rules());
        assert!(
            (line_of(pool.iter().find(|p| p.id == 31).unwrap(), 3, true).value - 18.0).abs() < 1e-9
        );
        assert!(
            (line_of(pool.iter().find(|p| p.id == 35).unwrap(), 3, true).value - 9.0).abs() < 1e-9
        );
    }

    #[test]
    fn theorycraft_ascension_variants_expand_the_pool() {
        // Two rank-6 weapons and one rank-5. The rules() ascension table lists
        // SPD (5) and DEF (80) for weapon rank 6, HP-flat only for rank 5.
        let artifacts = json!({"artifacts": [
            {"id": 31, "kindId": 5, "setKindId": 2, "level": 16, "rankId": 6, "rarityId": 4,
             "ascendLevel": 3,
             "primary": {"id": 2, "isAbsolute": 1, "statValue": scale(100.0), "glyphValue": 0, "mValue": 0},
             "secondary": [{"id": 4, "isAbsolute": 1, "statValue": scale(8.0), "glyphValue": 0, "mValue": 0}],
             "ascend": {"id": 1, "isAbsolute": 1, "statValue": scale(750.0), "glyphValue": 0, "mValue": 0}},
            // Rank 5: SPD is NOT a legal ascension there, so a SPD candidate
            // produces no variant — the piece keeps its real ascension only.
            {"id": 34, "kindId": 5, "setKindId": 2, "level": 16, "rankId": 5, "rarityId": 4,
             "ascendLevel": 3,
             "primary": {"id": 2, "isAbsolute": 1, "statValue": scale(100.0), "glyphValue": 0, "mValue": 0},
             "secondary": [],
             "ascend": {"id": 1, "isAbsolute": 1, "statValue": scale(700.0), "glyphValue": 0, "mValue": 0}}
        ]});
        let acct = decode_account(
            &artifacts,
            &json!({"champions": [{"id": 3, "typeId": 6250, "grade": 6}]}),
            &json!({"heroes": {}}),
            &json!({"members": {}}),
            &rules(),
        );

        // Two candidate ascensions (SPD + DEF) for the weapon slot.
        let mut ui_asc = ui();
        ui_asc.slots.insert(
            "5".into(),
            serde_json::from_value(
                json!({"mode": "search", "mains": [], "ascend": ["4:flat", "3:flat"]}),
            )
            .unwrap(),
        );
        assert!(theorycraft_active(&ui_asc));
        let (pool, _, report) = build_pool(&acct, 3, 2, &ui_asc, &rules());

        // Piece 31 (rank 6) expands to 3 variants: base (real HP ascension) +
        // SPD + DEF. Piece 34 (rank 5) stays 1 (neither candidate is legal at
        // rank 5). So four pool entries, but the report counts 2 physical
        // pieces.
        assert_eq!(pool.iter().filter(|p| p.id == 31).count(), 3);
        assert_eq!(pool.iter().filter(|p| p.id == 34).count(), 1);
        assert_eq!(report.total, 2);
        assert_eq!(report.piece_ids, vec![31, 34]);

        // The SPD variant of 31 carries the tag and the by-level table value
        // AT THE PIECE'S REAL ascend level (3) — a reroll never invents
        // levels; its ascension line is SPD 3 (the real HP-flat bonus is
        // gone).
        let spd_variant = pool
            .iter()
            .find(|p| p.id == 31 && p.ascend_variant.as_deref() == Some("4:flat"))
            .expect("SPD variant present");
        let spd: f64 = spd_variant.lines.iter().filter(|l| l.stat == 3).map(|l| l.value).sum();
        assert!((spd - 11.0).abs() < 1e-9); // 8 substat + 3 ascension (level 3)
        assert!(!spd_variant.lines.iter().any(|l| l.stat == 0 && l.flat));
        assert_eq!(spd_variant.shape, None); // stat swapped, state unchanged

        // The base variant keeps the real HP-flat ascension and no tag.
        let base =
            pool.iter().find(|p| p.id == 31 && p.ascend_variant.is_none()).expect("base present");
        assert!(base.lines.iter().any(|l| l.stat == 0 && l.flat && (l.value - 750.0).abs() < 1e-9));

        // "No ascension": the pieces score as never
        // ascended — the HP-flat bonus reads 0 and the shape says ascend 0.
        // Without the max-ascension transform a pick has no level to be
        // rolled at, so it adds no variant.
        let mut ui_none = ui_asc.clone();
        ui_none.slots.get_mut("5").unwrap().ascend_none = true;
        let (pool, _, _) = build_pool(&acct, 3, 2, &ui_none, &rules());
        let only: Vec<_> = pool.iter().filter(|p| p.id == 31).collect();
        assert_eq!(only.len(), 1);
        assert!(!only[0].lines.iter().any(|l| l.stat == 0 && l.flat && l.value > 0.0));
        assert_eq!(only[0].shape.map(|s| s.ascend), Some(0));
    }

    /// Accessory slots gate on star rank AND ascension — Ring 4, Amulet 5+5,
    /// Banner 6+6. A champion short on either axis must not be offered gear it
    /// cannot wear: the optimizer would rank a build the game then refuses to
    /// equip.
    #[test]
    fn accessory_slots_gate_on_rank_and_ascension() {
        let artifacts = json!({"artifacts": [
            {"id": 41, "kindId": 7, "setKindId": 0, "level": 0, "rankId": 5, "rarityId": 3,
             "primary": null, "secondary": []},
            {"id": 42, "kindId": 8, "setKindId": 0, "level": 0, "rankId": 5, "rarityId": 3,
             "primary": null, "secondary": []},
            {"id": 43, "kindId": 9, "setKindId": 0, "level": 0, "rankId": 5, "rarityId": 3,
             "primary": null, "secondary": []}
        ]});
        // typeId 6250 → ascension 0 (6250 − 625×10); grade drives rank.
        let slots_for = |grade: i64| -> Vec<u8> {
            let acct = decode_account(
                &artifacts,
                &json!({"champions": [{"id": 3, "typeId": 6250, "grade": grade}]}),
                &json!({"heroes": {}}),
                &json!({"members": {}}),
                &rules(),
            );
            let (pool, _, _) = build_pool(&acct, 3, 0, &ui(), &rules());
            let mut slots: Vec<u8> = pool.iter().map(|p| p.slot).collect();
            slots.sort_unstable();
            slots.dedup();
            slots
        };
        // Rank 3: no accessory at all.
        assert!(slots_for(3).is_empty(), "rank 3 unlocks no accessory slot");
        // Rank 4: the Ring, and only the Ring — amulet/banner also need
        // ascension 5/6, which this champion does not have.
        assert_eq!(slots_for(4), vec![7], "rank 4 unlocks the Ring only");
        // Rank 6 without ascension still cannot wear amulet/banner.
        assert_eq!(slots_for(6), vec![7], "amulet/banner need ascension too");
    }

    #[test]
    fn pool_transforms_level_and_ascension() {
        let artifacts = json!({"artifacts": [
            // A half-leveled rank-6 weapon (level 8), unascended, with a
            // mythical extra (rValue) on the primary.
            {"id": 41, "kindId": 5, "setKindId": 2, "level": 8, "rankId": 6, "rarityId": 6,
             "primary": {"id": 2, "isAbsolute": 1, "statValue": scale(140.0), "rValue": scale(20.0), "glyphValue": 0, "mValue": 0},
             "secondary": []},
            // A maxed-level rank-6 weapon ascended to 2 (HP-flat bonus 300).
            {"id": 42, "kindId": 5, "setKindId": 2, "level": 16, "rankId": 6, "rarityId": 4,
             "ascendLevel": 2,
             "primary": {"id": 2, "isAbsolute": 1, "statValue": scale(265.0), "glyphValue": 0, "mValue": 0},
             "secondary": [],
             "ascend": {"id": 1, "isAbsolute": 1, "statValue": scale(300.0), "glyphValue": 0, "mValue": 0}}
        ]});
        let acct = decode_account(
            &artifacts,
            &json!({"champions": [{"id": 3, "typeId": 6250}]}),
            &json!({"heroes": {}}),
            &json!({"members": {}}),
            &rules(),
        );
        let main_atk = |p: &Piece| {
            p.lines.iter().find(|l| l.stat == 1 && l.flat).map(|l| l.value).unwrap_or(0.0)
        };

        // Level 16 alone: ONE variant per piece — the primary jumps to its
        // milestone-16 value, extras (the mythical rValue) riding along.
        let mut ui16 = ui();
        ui16.pool.level16 = true;
        assert!(theorycraft_active(&ui16));
        let (pool, _, _) = build_pool(&acct, 3, 2, &ui16, &rules());
        assert_eq!(pool.iter().filter(|p| p.id == 41).count(), 1);
        let p41 = pool.iter().find(|p| p.id == 41).unwrap();
        assert!((main_atk(p41) - 285.0).abs() < 1e-9); // 265 + the 20 extra
        assert_eq!(p41.shape, Some(crate::PieceShape { level: 16, ascend: 0 }));
        // Already level 16 → untouched, no shape tag.
        let p42 = pool.iter().find(|p| p.id == 42).unwrap();
        assert!((main_atk(p42) - 265.0).abs() < 1e-9);
        assert_eq!(p42.shape, None);

        // Max ascension on top: the ascended piece's own bonus rises to the
        // rank-6 cap value; the resting state is dominated and dropped. The
        // unascended piece has no stat to raise (no slot candidates) and
        // keeps its single level-16 variant.
        ui16.pool.max_ascension = true;
        let (pool, _, _) = build_pool(&acct, 3, 2, &ui16, &rules());
        assert_eq!(pool.iter().filter(|p| p.id == 42).count(), 1);
        let p42 = pool.iter().find(|p| p.id == 42).unwrap();
        let hp: f64 = p42.lines.iter().filter(|l| l.stat == 0 && l.flat).map(|l| l.value).sum();
        assert!((hp - 1224.0).abs() < 1e-9);
        assert_eq!(p42.shape, Some(crate::PieceShape { level: 16, ascend: 6 }));
        assert_eq!(p42.ascend_variant, None); // own stat, only the level rose
        assert_eq!(pool.iter().filter(|p| p.id == 41).count(), 1);

        // Max ascension WITHOUT level 16: the level-8 piece levels just to
        // the ascension gate (12), never further.
        let mut ui_asc = ui();
        ui_asc.pool.max_ascension = true;
        let (pool, _, _) = build_pool(&acct, 3, 2, &ui_asc, &rules());
        let p41 = pool.iter().find(|p| p.id == 41).unwrap();
        assert!((main_atk(p41) - 210.0).abs() < 1e-9); // 190 @12 + 20 extra
        assert_eq!(p41.shape, Some(crate::PieceShape { level: 12, ascend: 0 }));

        // A max ceiling on ATK makes the primary's axis HARMING: the level
        // transform now offers every milestone step instead of jumping — the
        // real level, 12 and 16 — and the search decides.
        let mut ui_harm = ui16.clone();
        ui_harm.stats[1].max = Some(5000.0);
        let (pool, _, _) = build_pool(&acct, 3, 2, &ui_harm, &rules());
        let mut mains: Vec<f64> = pool.iter().filter(|p| p.id == 41).map(main_atk).collect();
        mains.sort_by(f64::total_cmp);
        assert_eq!(mains.len(), 3);
        assert!((mains[0] - 160.0).abs() < 1e-9); // stays level 8
        assert!((mains[1] - 210.0).abs() < 1e-9); // level 12
        assert!((mains[2] - 285.0).abs() < 1e-9); // level 16

        // Slot picks NARROW the raise: with SPD
        // picked for the weapon slot, piece 42's own HP-flat stat is NOT
        // raised — it rests at its real level (300) — while SPD variants
        // at the cap compete. The flag must never override the slot config.
        let mut ui_narrow = ui16.clone();
        ui_narrow.slots.insert(
            "5".into(),
            serde_json::from_value(json!({"mode": "search", "mains": [], "ascend": ["4:flat"]}))
                .unwrap(),
        );
        let (pool, _, _) = build_pool(&acct, 3, 2, &ui_narrow, &rules());
        let p42: Vec<&Piece> = pool.iter().filter(|p| p.id == 42).collect();
        assert!(p42.iter().all(|p| {
            let hp: f64 = p.lines.iter().filter(|l| l.stat == 0 && l.flat).map(|l| l.value).sum();
            hp <= 300.0 + 1e-9
        }));
        assert!(p42.iter().any(|p| p.ascend_variant.as_deref() == Some("4:flat")));

        // A flat-shield Damage run makes HP harming: the ascended piece's
        // raise expands into every ascend step (2 kept, 3..6 tried).
        let mut ui_hp = ui16.clone();
        ui_hp.damage = Some(
            serde_json::from_value(json!({
                "priority": 50, "ownShieldFlat": 15000.0,
                "enemy": {"hp": 100000.0, "def": 3000.0, "level": 60}
            }))
            .unwrap(),
        );
        let (pool, _, _) = build_pool(&acct, 3, 2, &ui_hp, &rules());
        let mut hps: Vec<f64> = pool
            .iter()
            .filter(|p| p.id == 42)
            .map(|p| p.lines.iter().filter(|l| l.stat == 0 && l.flat).map(|l| l.value).sum())
            .collect();
        hps.sort_by(f64::total_cmp);
        assert_eq!(hps, vec![300.0, 450.0, 600.0, 800.0, 1224.0]);
    }

    #[test]
    fn full_cover_required_sets_prune_other_sets() {
        let artifacts = json!({"artifacts": [
            // Slot 1: one piece of the required set, one of another set.
            {"id": 21, "kindId": 1, "setKindId": 9, "level": 4, "rankId": 5, "rarityId": 3,
             "primary": {"id": 1, "isAbsolute": 1, "statValue": scale(1044.0), "glyphValue": 0, "mValue": 0},
             "secondary": []},
            {"id": 22, "kindId": 1, "setKindId": 2, "level": 4, "rankId": 5, "rarityId": 3,
             "primary": {"id": 1, "isAbsolute": 1, "statValue": scale(900.0), "glyphValue": 0, "mValue": 0},
             "secondary": []},
            // Slot 5: the same shape.
            {"id": 23, "kindId": 5, "setKindId": 9, "level": 4, "rankId": 5, "rarityId": 3,
             "primary": {"id": 2, "isAbsolute": 1, "statValue": scale(64.0), "glyphValue": 0, "mValue": 0},
             "secondary": []},
            {"id": 24, "kindId": 5, "setKindId": 2, "level": 4, "rankId": 5, "rarityId": 3,
             "primary": {"id": 2, "isAbsolute": 1, "statValue": scale(64.0), "glyphValue": 0, "mValue": 0},
             "secondary": []},
            // Ring (slot 7, no set): required sets never reach its slot, so
            // it survives the prune untouched.
            {"id": 25, "kindId": 7, "setKindId": 0, "level": 4, "rankId": 5, "rarityId": 3,
             "primary": null, "secondary": []}
        ]});
        let champions =
            json!({"champions": [{"id": 3, "typeId": 6250, "grade": 6, "artifacts": {"1": 21}}]});
        let acct = decode_account(
            &artifacts,
            &champions,
            &json!({"heroes": {}}),
            &json!({"members": {}}),
            &rules(),
        );

        // Two required set-9 pieces need BOTH slots that can supply the set —
        // the set-2 pieces there can never be worn; the set-less ring stays.
        let mut ui_req = ui();
        ui_req.required_sets = vec![UiRequiredSet { set: 9, pieces: 2 }];
        let (pool, _, report) = build_pool(&acct, 3, 2, &ui_req, &rules());
        let ids: Vec<i64> = pool.iter().map(|p| p.id).collect();
        assert_eq!(ids, vec![21, 23, 25]);
        assert_eq!(report.dropped.set_not_required, 2);
        assert!(report.dropped_pieces.contains(&(22, DropReason::SetNotRequired)));
        assert!(report.dropped_pieces.contains(&(24, DropReason::SetNotRequired)));

        // One required piece over two supplying slots leaves room for another
        // set — nothing prunes.
        ui_req.required_sets = vec![UiRequiredSet { set: 9, pieces: 1 }];
        let (pool_loose, _, report_loose) = build_pool(&acct, 3, 2, &ui_req, &rules());
        assert_eq!(pool_loose.len(), 5);
        assert_eq!(report_loose.dropped.set_not_required, 0);

        // Duplicate entries for one set are independent ≥ constraints (the
        // solver takes their max, never their sum) — two 1s must not add up
        // to a phantom full cover.
        ui_req.required_sets =
            vec![UiRequiredSet { set: 9, pieces: 1 }, UiRequiredSet { set: 9, pieces: 1 }];
        let (pool_dup, _, report_dup) = build_pool(&acct, 3, 2, &ui_req, &rules());
        assert_eq!(pool_dup.len(), 5);
        assert_eq!(report_dup.dropped.set_not_required, 0);

        // Keep-current on slot 1: the worn set-9 helmet counts toward the
        // requirement, so ONE more piece must come from the one remaining
        // supplying slot — its other-set candidate still prunes.
        ui_req.required_sets = vec![UiRequiredSet { set: 9, pieces: 2 }];
        ui_req.slots.insert(
            "1".into(),
            serde_json::from_value(json!({"mode": "current", "mains": []})).unwrap(),
        );
        let (pool_keep, fixed_keep, report_keep) = build_pool(&acct, 3, 2, &ui_req, &rules());
        assert_eq!(fixed_keep.len(), 1);
        assert_eq!(fixed_keep[0].id, 21);
        let keep_ids: Vec<i64> = pool_keep.iter().map(|p| p.id).collect();
        assert_eq!(keep_ids, vec![23, 25]);
        assert!(report_keep.dropped_pieces.contains(&(24, DropReason::SetNotRequired)));
    }

    #[test]
    fn ui_settings_ignores_unknown_fields_and_clamps_shares() {
        // Unknown keys (like the retired "mode") pass through serde
        // untouched; out-of-range numeric shares clamp to the pool maximum.
        let ui: UiSettings = serde_json::from_value(json!({
            "mode": "survival",
            "stats": [
                {"priority": 250, "min": null, "max": null, "cap": null},
                {"priority": 15, "min": null, "max": null, "cap": null}
            ],
            "ehpPriority": 250,
            "unknownToggle": false,
            "slots": {"1": {"enabled": false, "mains": []}},
            "pool": {"othersGear": false, "excludedChampions": [], "excludedTags": []},
            "search": {"topN": 20}
        }))
        .unwrap();
        assert_eq!(ui.search.top_n, 20);
        assert!((priority_share(ui.stats[0].priority) - 100.0).abs() < 1e-9);
        assert!((priority_share(ui.stats[1].priority) - 15.0).abs() < 1e-9);
        assert!((priority_share(ui.ehp_priority) - 100.0).abs() < 1e-9);
    }

    fn scoreless_ui(tie_breakers: serde_json::Value) -> UiSettings {
        serde_json::from_value(json!({
            "mode": "balanced",
            "stats": (0..8).map(|_| json!({"priority": 0, "min": null, "max": null, "cap": null})).collect::<Vec<_>>(),
            "tieBreakers": tie_breakers,
            "slots": {},
            "pool": {"othersGear": true, "excludedChampions": [], "excludedTags": []},
            "search": {"topN": 10}
        }))
        .unwrap()
    }

    fn curve() -> EhpCurve {
        EhpCurve { max_mitigation: 0.85, def_exp_factor: 2.0, def_exp_divisor: 3000.0 }
    }

    #[test]
    fn scoreless_run_promotes_ehp_tie_breaker_to_the_objective() {
        let st = solver_settings(
            &scoreless_ui(json!(["ehp", 3])),
            curve(),
            None,
            &StatusFolds::default(),
            1.0,
        );
        assert!((st.ehp_weight - 1.0).abs() < 1e-9);
        assert_eq!(st.tie_breakers, vec![TieBreak::Stat(3)]);
        assert!(st.rules.iter().all(|r| r.weight == 0.0));
    }

    #[test]
    fn scoreless_run_promotes_stat_tie_breaker_to_full_weight() {
        let st = solver_settings(
            &scoreless_ui(json!([3, "ehp"])),
            curve(),
            None,
            &StatusFolds::default(),
            1.0,
        );
        assert_eq!(st.ehp_weight, 0.0);
        assert!((st.rules[3].weight - 1.0).abs() < 1e-9);
        assert_eq!(st.tie_breakers, vec![TieBreak::Ehp]);
    }

    #[test]
    fn weighted_run_keeps_tie_breakers_as_breakers() {
        let mut ui = scoreless_ui(json!(["ehp"]));
        ui.stats[2].priority = 50.0;
        let st = solver_settings(&ui, curve(), None, &StatusFolds::default(), 1.0);
        assert_eq!(st.ehp_weight, 0.0);
        assert!((st.rules[2].weight - 1.0).abs() < 1e-9);
        assert_eq!(st.tie_breakers, vec![TieBreak::Ehp]);
    }

    /// A UI carrying a Scenario enemy (the anomalous folds read it) plus a
    /// stored priority/min on a retired anomalous row.
    fn ui_with_enemy(kind: &str, dungeon: bool, ehp_priority: f64) -> UiSettings {
        serde_json::from_value(json!({
            "stats": (0..16)
                .map(|s| json!({
                    // A stored weight and floor on an anomalous row — the
                    // shape older settings could carry.
                    "priority": if s >= 8 { 40 } else { 0 },
                    "min": if s >= 8 { Some(0.05) } else { None::<f64> },
                    "max": null,
                    "cap": null,
                }))
                .collect::<Vec<_>>(),
            "ehpPriority": ehp_priority,
            "damage": {
                "priority": 0,
                "skillTypeId": null,
                "critMode": "crit",
                "enemy": {
                    "hp": 140000, "def": 4600, "level": 60, "atk": 0,
                    "kind": kind, "dungeon": dungeon,
                },
            },
            "tieBreakers": [],
            "slots": {},
            "pool": {"othersGear": true, "excludedChampions": [], "excludedTags": []},
            "search": {"topN": 10}
        }))
        .unwrap()
    }

    /// A scored eHP folds the enemy's damage-TAKEN axes; the Dungeon flag
    /// adds its own on top. PvP: axis ANOM+5 (id 16), +dungeon ANOM+7.
    #[test]
    fn scored_ehp_folds_the_scenario_taken_axes() {
        let st = solver_settings(
            &ui_with_enemy("pvp", false, 100.0),
            curve(),
            None,
            &StatusFolds::default(),
            1.0,
        );
        assert_eq!(st.taken_axes, vec![crate::ANOM + 5]);
        let dung = solver_settings(
            &ui_with_enemy("pvp", true, 100.0),
            curve(),
            None,
            &StatusFolds::default(),
            1.0,
        );
        assert_eq!(dung.taken_axes, vec![crate::ANOM + 5, crate::ANOM + 7]);
        // A boss is PvE content WITH the boss tag.
        let boss = solver_settings(
            &ui_with_enemy("boss", false, 100.0),
            curve(),
            None,
            &StatusFolds::default(),
            1.0,
        );
        assert_eq!(boss.taken_axes, vec![crate::ANOM + 4, crate::ANOM + 6]);
    }

    /// eHP against THIS attacker: the enemy's Ignore DEF and the champion's
    /// own DEF debuff scale the DEF eHP reads, own Weaken scales what she
    /// takes — read from the Scenario through the SSOT folds; a plain
    /// scenario leaves both at 1.
    #[test]
    fn ehp_reads_the_attacker_and_own_effects() {
        let mut folds = StatusFolds::default();
        folds.add("defDown", "debuff", Some("ownStatMult"), Some("enemyStatMult"), Some(3), true);
        folds.add("weaken", "debuff", Some("ehpTakenMult"), Some("damageTakenMult"), None, false);
        let plain =
            solver_settings(&ui_with_enemy("boss", false, 100.0), curve(), None, &folds, 1.0);
        assert_eq!((plain.ehp_def_scale, plain.ehp_taken_mult), (1.0, 1.0));
        let mut ui = ui_with_enemy("boss", false, 100.0);
        let cfg = ui.damage.as_mut().unwrap();
        cfg.enemy.ignore_def = 0.25;
        cfg.own_effects = vec![
            UiEffectPick { key: "defDown".into(), tier: Some(0.6) },
            UiEffectPick { key: "weaken".into(), tier: Some(0.25) },
        ];
        // Same picks on the ENEMY must not leak into eHP.
        cfg.enemy_effects = cfg.own_effects.clone();
        let st = solver_settings(&ui, curve(), None, &folds, 1.0);
        assert!((st.ehp_def_scale - 0.75 * 0.4).abs() < 1e-12);
        assert!((st.ehp_taken_mult - 1.25).abs() < 1e-12);
        // Defensive masteries multiply in beside the picks.
        let st = solver_settings(&ui, curve(), None, &folds, 0.92);
        assert!((st.ehp_taken_mult - 1.25 * 0.92).abs() < 1e-12);
    }

    /// A stat ticked "with buffs" reads its Min/Max/cap on the BUFFED sheet:
    /// under Increase SPD 30% a SPD Min of 260 asks the gear for 200, and
    /// Increase C.RATE 30% takes 30 points off a C.RATE Min. The enemy's
    /// picks never move them, and an unticked stat keeps its plain limit.
    #[test]
    fn limits_count_the_own_buffs() {
        let mut folds = StatusFolds::default();
        folds.add("spdUp", "buff", Some("ownStatMult"), None, Some(4), false);
        folds.add("crateUp", "buff", Some("critDelta"), None, Some(7), false);
        let mut ui = ui_with_enemy("boss", false, 100.0);
        ui.stats[SPD].min = Some(260.0);
        ui.stats[SPD].max = Some(390.0);
        ui.stats[CR].min = Some(1.0);
        ui.stats[SPD].with_buffs = true;
        ui.stats[CR].with_buffs = true;
        let cfg = ui.damage.as_mut().unwrap();
        cfg.enemy_effects = vec![UiEffectPick { key: "spdUp".into(), tier: Some(0.3) }];
        let st = solver_settings(&ui, curve(), None, &folds, 1.0);
        assert_eq!(st.rules[SPD].min, Some(260.0), "enemy picks leave the limits alone");
        let cfg = ui.damage.as_mut().unwrap();
        cfg.own_effects = vec![
            UiEffectPick { key: "spdUp".into(), tier: Some(0.3) },
            UiEffectPick { key: "crateUp".into(), tier: Some(0.3) },
        ];
        let st = solver_settings(&ui, curve(), None, &folds, 1.0);
        assert!((st.rules[SPD].min.unwrap() - 200.0).abs() < 1e-9);
        assert!((st.rules[SPD].max.unwrap() - 300.0).abs() < 1e-9);
        assert!((st.rules[CR].min.unwrap() - 0.7).abs() < 1e-9);
        // Unticked, the limit is the plain sheet's — the buff still counts
        // in Damage, never here.
        ui.stats[SPD].with_buffs = false;
        let st = solver_settings(&ui, curve(), None, &folds, 1.0);
        assert_eq!(st.rules[SPD].min, Some(260.0));
    }

    /// MIGRATION: the enemy kind is never "none" — a stored enemy
    /// that omits it, or holds null, reads as a Wave enemy.
    #[test]
    fn a_missing_enemy_kind_reads_as_wave() {
        let omitted: UiEnemy =
            serde_json::from_value(json!({"hp": 1.0, "def": 1.0, "level": 1})).unwrap();
        assert_eq!(omitted.kind, Some(EnemyKind::Wave));
        let null: UiEnemy =
            serde_json::from_value(json!({"hp": 1.0, "def": 1.0, "level": 1, "kind": null}))
                .unwrap();
        assert_eq!(null.kind, Some(EnemyKind::Wave));
        let boss: UiEnemy =
            serde_json::from_value(json!({"hp": 1.0, "def": 1.0, "level": 1, "kind": "boss"}))
                .unwrap();
        assert_eq!(boss.kind, Some(EnemyKind::Boss));
    }

    /// A % shield at cast soaks that share more (eHP × 1.2 at 20%), and the
    /// ENEMY's ATK debuff shrinks what it lands (× 0.5 taken at Decrease ATK
    /// 50%) — both through the one taken multiplier. Our own ATK never does.
    #[test]
    fn ehp_reads_the_shield_and_the_enemys_atk() {
        let mut folds = StatusFolds::default();
        folds.add("atkDown", "debuff", Some("ownStatMult"), Some("enemyStatMult"), Some(2), true);
        let mut ui = ui_with_enemy("boss", false, 100.0);
        let cfg = ui.damage.as_mut().unwrap();
        cfg.own_shield = 0.2;
        cfg.own_effects = vec![UiEffectPick { key: "atkDown".into(), tier: Some(0.5) }];
        let st = solver_settings(&ui, curve(), None, &folds, 1.0);
        assert!((st.ehp_taken_mult - 1.0 / 1.2).abs() < 1e-12, "own ATK stays out");
        let cfg = ui.damage.as_mut().unwrap();
        cfg.enemy_effects = vec![UiEffectPick { key: "atkDown".into(), tier: Some(0.5) }];
        let st = solver_settings(&ui, curve(), None, &folds, 1.0);
        assert!((st.ehp_taken_mult - 0.5 / 1.2).abs() < 1e-12);
    }

    /// Nothing folds while eHP is unscored and unbroken — the axes cost
    /// bound width, so they only join a run that actually reads them.
    #[test]
    fn unscored_ehp_folds_nothing() {
        let st = solver_settings(
            &ui_with_enemy("pvp", true, 0.0),
            curve(),
            None,
            &StatusFolds::default(),
            1.0,
        );
        assert!(st.taken_axes.is_empty());
    }

    /// An eHP TIE BREAKER reads the same factored eHP the score does, so it
    /// folds too — even with no eHP share at all.
    #[test]
    fn ehp_tie_breaker_folds_the_taken_axes() {
        let mut ui = ui_with_enemy("pvp", false, 0.0);
        ui.stats[3].priority = 50.0; // something else scores, so no promotion
        ui.tie_breakers = vec![json!("ehp")];
        let st = solver_settings(&ui, curve(), None, &StatusFolds::default(), 1.0);
        assert_eq!(st.tie_breakers, vec![TieBreak::Ehp], "stays a breaker");
        assert_eq!(st.ehp_weight, 0.0);
        assert_eq!(st.taken_axes, vec![crate::ANOM + 5]);
    }

    /// A score-less run whose first tie breaker is an ANOMALOUS axis must not
    /// promote it: those axes are parked, so the promoted share would divide
    /// into rules that never carry it — `total > 0` with every weight 0, i.e.
    /// every sheet scoring 0.0 and nothing pruning. The key stays a breaker,
    /// which still ranks by it.
    #[test]
    fn an_anomalous_first_tie_breaker_is_not_promoted() {
        let mut ui = ui_with_enemy("pvp", false, 0.0);
        ui.tie_breakers = vec![json!(crate::ANOM)];
        let st = solver_settings(&ui, curve(), None, &StatusFolds::default(), 1.0);
        assert_eq!(st.tie_breakers, vec![TieBreak::Stat(crate::ANOM)], "stays a breaker");
        assert_eq!(st.ehp_weight, 0.0);
        assert!(st.rules.iter().all(|r| r.weight == 0.0), "no share to divide");
    }

    /// Anomalous axes are scenario modifiers, not targetable stats: a
    /// weight or floor left on one by a STORED settings row is unreachable
    /// from the UI, so the mapping must render it inert rather than let it
    /// silently decide (or prune) builds.
    #[test]
    fn stored_anomalous_weights_and_floors_are_parked() {
        let st = solver_settings(
            &ui_with_enemy("boss", false, 100.0),
            curve(),
            None,
            &StatusFolds::default(),
            1.0,
        );
        for s in crate::ANOM..STATS {
            assert_eq!(st.rules[s].weight, 0.0, "axis {s} weight must park");
            assert_eq!(st.rules[s].min, None, "axis {s} floor must park");
            assert_eq!(st.rules[s].max, None, "axis {s} ceiling must park");
        }
    }

    #[test]
    fn ehp_priority_shares_the_pool_and_parks_hp_def() {
        // eHP 50 / SPD 100 → ⅓ / ⅔ — a share BELOW a stat's is now
        // expressible; scored eHP parks the raw HP/DEF priorities.
        let mut ui = scoreless_ui(json!([]));
        ui.ehp_priority = 50.0;
        ui.stats[3].priority = 100.0;
        ui.stats[HP].priority = 80.0; // parked — eHP owns the axis
        let st = solver_settings(&ui, curve(), None, &StatusFolds::default(), 1.0);
        assert!((st.ehp_weight - 1.0 / 3.0).abs() < 1e-9);
        assert!((st.rules[3].weight - 2.0 / 3.0).abs() < 1e-9);
        assert_eq!(st.rules[HP].weight, 0.0);
    }

    fn compiled_damage() -> DamageObjective {
        DamageObjective {
            weight: 0.0,
            potential: 1.0,
            c0: 0.0,
            coeff: {
                let mut c = [0.0; STATS];
                c[ATK] = 4.65;
                c
            },
            cross: None,
            dilution: None,
            dealt_axes: vec![],
            crit_mode: CritMode::Crit,
            crit_cap: 1.0,
            crit_chance_delta: 0.0,
            crit_damage_delta: 0.0,
            enemy_def: 3000.0,
            ignore_def_own: 0.0,
            set_grants: vec![],
            max_hp_hit_cap: None,
            max_hp_final_cap: None,
            gates: vec![],
            rider: None,
        }
    }

    /// The blessing→skill NAME JOIN must stay complete: both corpora
    /// regenerate from the same dump, so every blessing finds exactly its
    /// 600xxx grant skill. A game update that breaks the join fails HERE,
    /// loudly, instead of silently dropping blessing rows.
    /// The skill picker lists a champion's WHOLE book,
    /// so the numbering has to survive the two things that used to be
    /// filtered out before they could disturb it: passives, and the second
    /// metamorph kit. A1..Ax must keep counting the CASTS in game order with
    /// a passive sitting among them, passives get their own P1..Px, and each
    /// form restarts both — Alaz is the live-verified shape (her 5th skill is
    /// the passive, in both forms).
    /// The kit is the game's own list for HER VARIANT, not every skill
    /// whose id shares her prefix: Kael's Acid Rain is 15102 up to
    /// ascension 2 and its upgraded twin 15104 from ascension 3, and either
    /// Kael has three skills with Acid Rain as A2 — the arithmetic listed
    /// four (the app showed a fourth skill the game
    /// does not).
    #[test]
    fn the_kit_is_the_variants_own_list_not_every_skill_with_her_prefix() {
        let corpus = combat::Corpus::from_json(include_str!(
            "../../../docs/reference/data/skill-formulas.json"
        ))
        .unwrap();
        let mut rules = rules();
        rules.kits = kits_from_hero_corpus(include_str!(
            "../../../docs/reference/data/hero-affinities.json"
        ));
        let ids = |rules: &GameRules, type_id: i64| -> Vec<(usize, i64)> {
            kit_with_forms(&corpus, rules, type_id).iter().map(|(_, i, s)| (*i, s.id)).collect()
        };
        assert_eq!(ids(&rules, 1510), vec![(0, 15101), (1, 15102), (2, 15103)]);
        assert_eq!(ids(&rules, 1516), vec![(0, 15101), (1, 15104), (2, 15103)]);
        // A type the corpus does not list keeps the arithmetic reading.
        rules.kits.clear();
        assert_eq!(ids(&rules, 1516).len(), 4);
    }

    #[test]
    fn whole_kit_numbers_actives_and_passives_per_form() {
        let corpus = combat::Corpus::from_json(include_str!(
            "../../../docs/reference/data/skill-formulas.json"
        ))
        .unwrap();
        // Alaz: hero type 8630, so hero key 863 / form-2 key 8863.
        let kit = kit_with_forms(&corpus, &rules(), 8630);
        let shape: Vec<(u32, usize, bool)> =
            kit.iter().map(|(f, i, s)| (*f, *i, s.active)).collect();
        assert_eq!(
            shape,
            vec![
                // Form 1: four casts A1..A4, then the passive as P1.
                (1, 0, true),
                (1, 1, true),
                (1, 2, true),
                (1, 3, true),
                (1, 0, false),
                // Form 2 restarts BOTH counters — its skills read A1.. in
                // game exactly as the base form's do.
                (2, 0, true),
                (2, 1, true),
                (2, 2, true),
                (2, 3, true),
                (2, 0, false),
            ],
            "both forms, actives and passives numbered on their own sequences"
        );
        // The passive really is the one the counter set apart, and the alt
        // kit really is the OTHER kit — not the base one listed twice.
        let ids: Vec<i64> = kit.iter().map(|(_, _, s)| s.id).collect();
        assert_eq!(
            ids,
            vec![86301, 86302, 86303, 86304, 86305, 886301, 886302, 886303, 886304, 886305]
        );
    }

    #[test]
    fn blessing_skill_map_joins_completely() {
        let corpus = combat::Corpus::from_json(include_str!(
            "../../../docs/reference/data/skill-formulas.json"
        ))
        .unwrap();
        let blessings = include_str!("../../../docs/reference/data/blessings.json");
        let window = gamelink::surface::surface().battle.skill_kit.blessing_id_range;
        let map = blessing_skill_map(blessings, &corpus, window);
        let total = serde_json::from_str::<Value>(blessings).unwrap()["blessings"]
            .as_array()
            .unwrap()
            .len();
        assert_eq!(map.len(), total, "every blessing joins a grant skill by name");
        assert!(map.values().all(|s| (window.0..window.1).contains(s)));
        // The founding examples: Geisterhand (Phantom Touch) and
        // Grausamkeit (Crushing Rend / Cruelty).
        assert_eq!(map.get(&1301), Some(&600050));
        assert_eq!(map.get(&1202), Some(&600040));
    }

    fn relic_defs_from_corpus() -> RelicDefs {
        relic_defs(include_str!("../../../docs/reference/data/relics.json"), &rules().stat_axes)
    }

    /// What a relic's named stats are WORTH — pinned to the sheet the game
    /// itself captured for a champion wearing Diabolical Dice at Rank 5
    /// L15 (her total − artifacts carried exactly +306 ATK,
    /// +39 ACC, +6% C.DMG over her twin without one). The i-th stat opens
    /// at the i-th opening level and is read that many rungs DOWN its
    /// ladder — reading every stat at the relic level over-prices the
    /// later ones (74 ACC and 31% C.DMG instead).
    #[test]
    fn a_relics_named_stats_are_worth_what_the_captured_sheet_says() {
        let defs = relic_defs_from_corpus();
        let at = |level: i64| -> Vec<(usize, bool, f64)> {
            relic_stat_lines(&defs, 87, level)
                .into_iter()
                .map(|l| (l.stat, l.flat, (l.value * 100.0).round() / 100.0))
                .collect()
        };
        assert_eq!(at(15), vec![(ATK, true, 306.0), (ACC, true, 39.0), (CD, false, 0.06)]);
        // Below the third opening level the C.DMG line is not there yet;
        // below the second, neither is Accuracy — a fresh drop has one line.
        assert_eq!(at(12), vec![(ATK, true, 255.0), (ACC, true, 28.0)]);
        assert_eq!(at(0), vec![(ATK, true, 53.0)]);
        // A relic the corpus does not know prices nothing.
        assert!(relic_stat_lines(&defs, 999_999, 15).is_empty());
    }

    /// A relic's GRANT is read at the skill level its relic level maps to —
    /// the ladder the game's own method gave, pinned so a regen that
    /// shifted a threshold is noticed. Past the ladder the top rung holds;
    /// without a ladder every grant reads 1, as masteries and sets do.
    #[test]
    fn a_relics_grant_reads_at_the_skill_level_its_level_maps_to() {
        let defs = relic_defs_from_corpus();
        let at = |level: i64| relic_skill_level(&defs, level);
        assert_eq!(
            (at(0), at(5), at(6), at(9), at(12), at(15), at(18)),
            (1., 1., 2., 3., 4., 5., 6.)
        );
        assert_eq!(at(99), 6.0);
        assert_eq!(relic_skill_level(&RelicDefs::default(), 15), 1.0);
        // Diabolical Dice worn at Rank 5 L15 scores its grant at level 5;
        // the same relic picked with no level named reads at its drop
        // rank's ceiling (12 → 4); a level names itself.
        let worn = Some(WornRelic { type_id: 87, level: 15 });
        assert_eq!(scored_relic(worn, &defs, None, None), Some((87, 15)));
        assert_eq!(scored_relic(worn, &defs, None, Some(18)), Some((87, 18)));
        assert_eq!(scored_relic(None, &defs, Some(87), None), Some((87, 12)));
        assert_eq!(scored_relic(None, &defs, Some(87), Some(15)), Some((87, 15)));
        assert_eq!(scored_relic(worn, &defs, Some(0), None), None);
        assert_eq!(scored_relic(None, &defs, None, Some(15)), None);
    }

    fn awakening_defs_from_corpus() -> AwakeningDefs {
        awakening_defs(
            include_str!("../../../docs/reference/data/blessings.json"),
            &rules().stat_axes,
        )
    }

    /// What an awakening rank is worth — pinned to the game's own
    /// `CalcBlessingBonus` for a Legendary at rank 6, which IS
    /// the sum of ranks 1–6: ranks stack.
    #[test]
    fn an_awakening_rank_is_worth_what_the_oracle_says() {
        let defs = awakening_defs_from_corpus();
        let mut total = [0.0; STATS];
        for l in awakening_lines(&defs, 5, 6) {
            assert!(l.flat || l.stat == CD, "every rank line is flat except C.DMG");
            total[l.stat] += l.value;
        }
        let r2 = |v: f64| (v * 100.0).round() / 100.0;
        assert_eq!(total[HP], 8500.0);
        assert_eq!(total[ATK], 750.0);
        assert_eq!(total[DEF], 600.0);
        assert_eq!(r2(total[CD]), 0.38);
        assert_eq!(total[ACC], 75.0);
        assert_eq!(total[RES], 75.0);
        assert_eq!(total[SPD], 15.0);
        // Rank 4 is where C.DMG and the second HP step arrive; rank 0 is nothing.
        assert_eq!(
            r2(awakening_lines(&defs, 5, 4).iter().map(|l| l.value).sum::<f64>()),
            r2(7500.0 + 750.0 + 600.0 + 1000.0 + 0.38)
        );
        assert!(awakening_lines(&defs, 5, 0).is_empty());
        assert!(awakening_lines(&defs, 99, 6).is_empty());
        assert_eq!(awakening_max_grade(&defs), 6);
    }

    /// The rank swap takes her rank's lines out and the scored rank's in,
    /// and the context carries the rank the blessing ladders then read.
    #[test]
    fn an_awakening_pick_swaps_the_ranks_lines_and_carries_the_rank() {
        let defs = awakening_defs_from_corpus();
        let sheet = |spd: f64, acc: f64| json!({ "Speed": spd, "Accuracy": acc });
        let acct = decode_account(
            &json!({ "artifacts": [] }),
            &json!({ "champions": [
                { "id": 1, "typeId": 7496, "rarity": 5, "doubleAscend": { "grade": 6, "blessingId": 4102 } },
            ] }),
            &json!({ "heroes": {
                "1": { "base": sheet(97.0, 0.0), "total": sheet(25.0, 224.0), "artifacts": sheet(0.0, 0.0) },
            } }),
            &json!({}),
            &rules(),
        );
        assert_eq!(acct.champions[0].rarity, 5);
        let (mut ctx, _) = champion_ctx(&acct, 1, &[], None, 1).unwrap();
        // Rank 6 → 4: the SPD 15 of rank 6 and the ACC 75 of rank 5 come out.
        apply_awakening_pick(&mut ctx, &acct, 1, &defs, Some(4));
        assert_eq!((ctx.other[SPD], ctx.other[ACC]), (10.0, 149.0));
        assert_eq!(ctx.awakening_grade, Some(4));
        // None: nothing moves, and the rank stays hers.
        let (mut ctx, _) = champion_ctx(&acct, 1, &[], None, 1).unwrap();
        apply_awakening_pick(&mut ctx, &acct, 1, &defs, None);
        assert_eq!((ctx.other[SPD], ctx.other[ACC]), (25.0, 224.0));
        assert_eq!(ctx.awakening_grade, None);
        // A rank past the ladder clamps to its top; her own rank is a no-op.
        let (mut ctx, _) = champion_ctx(&acct, 1, &[], None, 1).unwrap();
        apply_awakening_pick(&mut ctx, &acct, 1, &defs, Some(9));
        assert_eq!((ctx.other[SPD], ctx.other[ACC], ctx.awakening_grade), (25.0, 224.0, Some(6)));
    }

    #[test]
    fn a_raise_stays_inside_the_games_caps() {
        let caps = RaiseCaps { max_level: 60, max_grade: 6, ascend_from_grade: 2 };
        let r = |level, rank, floor| Raise { level, rank, ascension: None }.level_rank(caps, floor);
        assert_eq!(r(None, None, 4), (60, 6), "empty: the top");
        assert_eq!(r(None, Some(4), 4), (40, 4), "rank 4 alone: its cap");
        assert_eq!(r(Some(29), Some(4), 4), (29, 4));
        assert_eq!(r(Some(55), Some(4), 4), (40, 4), "above the rank's cap: the cap");
        assert_eq!(r(Some(20), Some(2), 4), (20, 4), "below her starting rank: that rank");
        assert_eq!(r(Some(0), Some(9), 1), (1, 6), "out of range: clamped");
        let a = |ascension, top, rank| {
            Raise { level: None, rank: None, ascension }.ascension_at(caps, top, rank)
        };
        assert_eq!(a(None, 6, 6), 6, "empty: the top");
        assert_eq!(a(None, 6, 4), 4, "empty: no higher than the rank");
        assert_eq!(a(Some(5), 6, 3), 3, "above the rank: the rank");
        assert_eq!(a(Some(2), 3, 6), 2);
        assert_eq!(a(None, 6, 1), 0, "rank 1 cannot ascend");
    }

    /// Max level and ascension: the base sheet becomes the top variant's at
    /// the target, the non-gear bonus scales with it (gear does not), and the
    /// account's champion carries the new type, ascension, level and rank
    /// for every downstream reader.
    #[test]
    fn max_ascended_swaps_the_base_and_raises_the_champion() {
        let sheet = |atk: f64| json!({ "Attack": atk, "Speed": 98.0 });
        let mut acct = decode_account(
            &json!({ "artifacts": [] }),
            &json!({ "champions": [
                { "id": 1, "typeId": 10, "grade": 4, "level": 40, "rarity": 4 },
            ] }),
            &json!({ "heroes": {
                "1": { "base": sheet(500.0), "total": sheet(300.0), "artifacts": sheet(100.0) },
            } }),
            &json!({}),
            &rules(),
        );
        let top = [1.0, 1000.0, 3.0, 4.0, 5.0, 6.0, 0.15, 0.5];
        apply_max_ascended(&mut acct, 1, &RAISE_TOP, &no_flats(), |t, form| {
            (t == 16 && form == 1).then_some(top)
        });
        let ch = &acct.champions[0];
        assert_eq!((ch.type_id, ch.ascension, ch.level, ch.rank), (16, 6, 60, 6));
        assert_eq!(&ch.base.unwrap()[..8], &top);
        // Gear 100 stays; the non-gear 200 (40% of 500) becomes 40% of 1000.
        assert_eq!(ch.total.unwrap()[ATK], 500.0);
        assert_eq!(ch.total.unwrap()[SPD], 98.0, "SPD is no share of base");
    }

    /// Two copies of one champion at different levels, same raise: the
    /// raised sheets agree, whatever level each was captured at.
    #[test]
    fn max_ascended_is_independent_of_her_captured_level() {
        let sheet = |hp: f64| json!({ "Health": hp });
        let raised = |base: f64| {
            let mut acct = decode_account(
                &json!({ "artifacts": [] }),
                &json!({ "champions": [{ "id": 1, "typeId": 10, "rarity": 4 }] }),
                &json!({ "heroes": {
                    "1": { "base": sheet(base), "total": sheet(base * 0.34), "artifacts": sheet(0.0) },
                } }),
                &json!({}),
                &rules(),
            );
            let top = [20000.0, 1.0, 1.0, 1.0, 1.0, 1.0, 0.15, 0.5];
            apply_max_ascended(&mut acct, 1, &RAISE_TOP, &no_flats(), |_, _| Some(top));
            acct.champions[0].total.unwrap()[HP]
        };
        assert!((raised(9000.0) - raised(12000.0)).abs() < 1e-6);
    }

    const RAISE_TOP: RaiseTarget = RaiseTarget { type_id: 16, ascension: 6, level: 60, rank: 6 };

    fn no_flats() -> FlatLineDefs<'static> {
        static RELICS: std::sync::OnceLock<RelicDefs> = std::sync::OnceLock::new();
        static AWAKENING: std::sync::OnceLock<AwakeningDefs> = std::sync::OnceLock::new();
        FlatLineDefs {
            relics: RELICS.get_or_init(RelicDefs::default),
            awakening: AWAKENING.get_or_init(AwakeningDefs::default),
            masteries: &[],
        }
    }

    /// A raise scales her percent bonuses with the base and leaves her flat
    /// lines as they are: an awakening HP flat and a flat mastery node (no
    /// masteries sheet captured) stay put, a percent mastery node scales.
    #[test]
    fn max_ascended_leaves_flat_lines_unscaled() {
        let mut acct = decode_account(
            &json!({ "artifacts": [] }),
            &json!({ "champions": [{ "id": 1, "typeId": 10, "rarity": 4 }] }),
            &json!({ "heroes": {
                // 1000 base: 200 Great Hall (20%), 500 awakening flat,
                // 300 flat node, 100 percent node (10%).
                "1": { "base": { "Health": 1000.0 }, "total": { "Health": 1100.0 },
                       "artifacts": { "Health": 0.0 } },
            } }),
            &json!({}),
            &rules(),
        );
        acct.champions[0].blessing = 1;
        acct.champions[0].masteries = vec![500001, 500002];
        let awakening = AwakeningDefs {
            by_rarity: HashMap::from([(
                4,
                vec![vec![StatLine { stat: HP, flat: true, value: 500.0 }]],
            )]),
        };
        let masteries = [
            MasteryDef {
                id: 500001,
                line: Some(StatLine { stat: HP, flat: true, value: 300.0 }),
                set_amplifier: None,
            },
            MasteryDef {
                id: 500002,
                line: Some(StatLine { stat: HP, flat: false, value: 0.1 }),
                set_amplifier: None,
            },
        ];
        let flats = FlatLineDefs { awakening: &awakening, masteries: &masteries, ..no_flats() };
        let top = [3000.0, 1.0, 1.0, 1.0, 1.0, 1.0, 0.15, 0.5];
        apply_max_ascended(&mut acct, 1, &RAISE_TOP, &flats, |_, _| Some(top));
        // 800 flat stays; the 300 of percents (30%) becomes 900.
        assert!((acct.champions[0].total.unwrap()[HP] - 1700.0).abs() < 1e-6);
    }

    /// The roster row's `skills` decode to her booked levels, and the
    /// scored level follows the switch: max with it on (the default), her
    /// own with it off — clamped to the skill's ladder — and max for a row
    /// that lists none.
    #[test]
    fn a_skill_scores_at_her_booked_level_only_when_asked() {
        let acct = decode_account(
            &json!({ "artifacts": [] }),
            &json!({ "champions": [
                { "id": 1, "typeId": 7496, "skills": [
                    { "typeId": 74901, "level": 4 }, { "typeId": 74902, "level": 9 },
                ] },
                { "id": 2, "typeId": 7496 },
            ] }),
            &json!({ "heroes": {} }),
            &json!({}),
            &rules(),
        );
        let read = &acct.champions[0];
        let unread = &acct.champions[1];
        assert_eq!(
            read.skills,
            vec![SkillLevel { type_id: 74901, level: 4 }, SkillLevel { type_id: 74902, level: 9 }]
        );
        assert_eq!(unread.skills, Vec::new());
        let skill = |id: i64, max_level: i64| combat::SkillDef {
            id,
            name: None,
            description: None,
            active: true,
            visible: true,
            targets: None,
            cooldown: 0,
            max_level,
            books: Vec::new(),
            effects: Vec::new(),
        };
        let mut cfg: UiDamageConfig = serde_json::from_value(
            json!({ "enemy": { "hp": 100_000.0, "def": 3000.0, "level": 60 } }),
        )
        .unwrap();
        assert!(cfg.max_booked, "every book read unless the Scenario says otherwise");
        assert_eq!(scored_skill_level(&cfg, read, &skill(74901, 5)), 5);
        cfg.max_booked = false;
        assert_eq!(scored_skill_level(&cfg, read, &skill(74901, 5)), 4);
        // Booked past the ladder the corpus knows (a game update) clamps.
        assert_eq!(scored_skill_level(&cfg, read, &skill(74902, 5)), 5);
        // A kit skill the row does not list, and a row without the list.
        assert_eq!(scored_skill_level(&cfg, read, &skill(74903, 5)), 5);
        assert_eq!(scored_skill_level(&cfg, unread, &skill(74901, 5)), 5);
        assert_eq!(booked_level(read, 74901), Some(4));
        assert_eq!(booked_level(unread, 74901), None);
    }

    /// A theorycraft pick defaults to the ceiling of the rank the relic
    /// drops at — where it sits without rank-up materials.
    #[test]
    fn a_relic_pick_defaults_to_its_drop_ranks_ceiling() {
        let defs = relic_defs_from_corpus();
        assert_eq!(relic_default_level(&defs, 87), 12); // Mythical → Rank 4
        assert_eq!(relic_default_level(&defs, 1), 3); // Rare → Rank 1
        assert_eq!(relic_default_level(&defs, 999_999), 0);
    }

    /// The swap takes the WORN relic's lines out of the gear-independent
    /// sheet and puts the scored one's in — so a copy wearing none, scored
    /// with her twin's relic at her twin's level, reads the same sheet.
    #[test]
    fn a_relic_pick_swaps_the_worn_relics_lines() {
        let defs = relic_defs_from_corpus();
        let sheet = |atk: f64, acc: f64, cd: f64| json!({ "Attack": atk, "Accuracy": acc, "CriticalDamage": cd });
        let acct = decode_account(
            &json!({ "artifacts": [] }),
            &json!({ "champions": [
                { "id": 1, "typeId": 7496, "relic": { "typeId": 87, "level": 15, "activated": true } },
                { "id": 2, "typeId": 7496 },
                // Owns Diabolical Dice but does not WEAR it.
                { "id": 3, "typeId": 7496, "relic": { "typeId": 87, "level": 15, "activated": false } },
            ] }),
            &json!({ "heroes": {
                "1": { "base": sheet(705.0, 0.0, 0.63), "total": sheet(1422.6, 224.0, 0.69), "artifacts": sheet(0.0, 0.0, 0.0) },
                "2": { "base": sheet(705.0, 0.0, 0.63), "total": sheet(1116.6, 185.0, 0.63), "artifacts": sheet(0.0, 0.0, 0.0) },
                "3": { "base": sheet(705.0, 0.0, 0.63), "total": sheet(1116.6, 185.0, 0.63), "artifacts": sheet(0.0, 0.0, 0.0) },
            } }),
            &json!({}),
            &rules(),
        );
        assert_eq!(acct.champions[0].relic, Some(WornRelic { type_id: 87, level: 15 }));
        assert_eq!(acct.champions[1].relic, None);
        assert_eq!(acct.champions[2].relic, None);
        let r2 = |v: f64| (v * 100.0).round() / 100.0;
        let other = |ctx: &ChampionCtx| (r2(ctx.other[ATK]), r2(ctx.other[ACC]), r2(ctx.other[CD]));

        // The wearer, scored as wearing none: her lines come out.
        let (mut ctx, _) = champion_ctx(&acct, 1, &[], None, 1).unwrap();
        assert_eq!(other(&ctx), (1422.6, 224.0, 0.69));
        apply_relic_pick(&mut ctx, &acct, 1, &defs, Some(0), None);
        assert_eq!(other(&ctx), (1116.6, 185.0, 0.63));
        // …and re-read at a higher level of her own relic: out at 15, in at 18.
        let (mut ctx, _) = champion_ctx(&acct, 1, &[], None, 1).unwrap();
        apply_relic_pick(&mut ctx, &acct, 1, &defs, None, Some(18));
        assert_eq!(other(&ctx), (r2(1116.6 + 398.0), r2(185.0 + 51.0), r2(0.63 + 0.11)));
        // No pick, no level: nothing moves.
        let (mut ctx, _) = champion_ctx(&acct, 1, &[], None, 1).unwrap();
        apply_relic_pick(&mut ctx, &acct, 1, &defs, None, None);
        assert_eq!(other(&ctx), (1422.6, 224.0, 0.69));

        // The twin without one, scored with the wearer's relic at the
        // wearer's level: the same sheet.
        let (mut ctx, _) = champion_ctx(&acct, 2, &[], None, 1).unwrap();
        apply_relic_pick(&mut ctx, &acct, 2, &defs, Some(87), Some(15));
        assert_eq!(other(&ctx), (1422.6, 224.0, 0.69));
        // Level unnamed: the drop rank's ceiling (12) — the C.DMG line is
        // still closed there.
        let (mut ctx, _) = champion_ctx(&acct, 2, &[], None, 1).unwrap();
        apply_relic_pick(&mut ctx, &acct, 2, &defs, Some(87), None);
        assert_eq!(other(&ctx), (r2(1116.6 + 255.0), r2(185.0 + 28.0), 0.63));
        // A level with no pick and nothing worn: nothing to re-read.
        let (mut ctx, _) = champion_ctx(&acct, 2, &[], None, 1).unwrap();
        apply_relic_pick(&mut ctx, &acct, 2, &defs, None, Some(18));
        assert_eq!(other(&ctx), (1116.6, 185.0, 0.63));
    }

    /// Every stat a relic names is one the ladders price, and the ladders
    /// reach every level a rank allows — a regen that renamed a stat or
    /// shortened a ladder would silently drop lines otherwise.
    #[test]
    fn relic_ladders_price_every_stat_the_relics_name() {
        let defs = relic_defs_from_corpus();
        let relics = include_str!("../../../docs/reference/data/relics.json");
        let doc: Value = serde_json::from_str(relics).unwrap();
        let top = defs.max_level_by_rank.values().copied().max().unwrap_or(0);
        assert!(top > 0, "rank ceilings are in the corpus");
        assert_eq!(defs.opening_levels.len(), 3, "three stats open per relic");
        for r in doc["relics"].as_array().unwrap() {
            let id = r["id"].as_i64().unwrap();
            let named = r["statsBonus"].as_array().map(Vec::len).unwrap_or(0);
            let axes = &defs.stats[&id];
            assert_eq!(axes.len(), named, "relic {id}: one slot per named stat");
            assert!(axes.iter().all(Option::is_some), "relic {id}: every named stat is an axis");
            for axis in axes.iter().flatten() {
                let ladder = &defs.ladders[axis];
                assert!(
                    ladder.len() as i64 > top,
                    "axis {axis}: a rung for every level up to {top}"
                );
            }
        }
    }

    /// The relic→skill map is EXACT (the static record states the link), so
    /// this guards a different failure than the blessings' name join: that
    /// every relic still carries a grant skill after a regen, and that those
    /// skills are really in the corpus — an id the corpus lacks would drop the
    /// relic's effect silently, since a missing skill is skipped by design.
    #[test]
    fn relic_skill_map_covers_every_relic() {
        let corpus = combat::Corpus::from_json(include_str!(
            "../../../docs/reference/data/skill-formulas.json"
        ))
        .unwrap();
        let relics = include_str!("../../../docs/reference/data/relics.json");
        let map = relic_skill_map(relics);
        let total =
            serde_json::from_str::<Value>(relics).unwrap()["relics"].as_array().unwrap().len();
        assert_eq!(map.len(), total, "every relic states at least one grant skill");
        // The range is the SSOT's, not a literal: the module stays surface-free
        // in its PRODUCTION path (see the module doc), but a test that restated
        // the window would be a second place for it to drift from.
        let (lo, hi) = gamelink::surface::surface().battle.skill_kit.relic_id_range;
        assert!(map.values().flatten().all(|s| (lo..hi).contains(s)));
        for (relic, skills) in &map {
            for s in skills {
                assert!(
                    corpus.by_id.contains_key(s),
                    "relic {relic}'s grant skill {s} is missing from the skill corpus"
                );
            }
        }
    }

    /// One roster row, decoded.
    fn one_champion(row: Value) -> DecodedChampion {
        let champions = json!({ "champions": [row] });
        decode_account(&json!({}), &champions, &json!({}), &json!({}), &rules()).champions[0]
            .clone()
    }

    #[test]
    fn stone_skill_map_covers_every_gemstone() {
        let corpus = combat::Corpus::from_json(include_str!(
            "../../../docs/reference/data/skill-formulas.json"
        ))
        .unwrap();
        let relics = include_str!("../../../docs/reference/data/relics.json");
        let group = &gamelink::surface::surface().relics.live_arena_stone_group;
        let map = stone_skill_map(relics, group);
        let stones = serde_json::from_str::<Value>(relics).unwrap()["stones"].clone();
        assert_eq!(map.len(), stones.as_array().unwrap().len(), "every gemstone has a skill");
        assert!(map.values().flat_map(|d| &d.skill_ids).all(|s| corpus.by_id.contains_key(s)));
        // Both kinds are there: the Standard ones and the Live Arena ones.
        assert!(map.values().any(|d| d.live_arena) && map.values().any(|d| !d.live_arena));
    }

    /// Which gemstones a run scores: the worn relic's own, slot by slot, a
    /// pick replacing a slot (0 empties it), two of one kind counted as
    /// copies — and none of the worn ones under a relic of another kind.
    #[test]
    fn scored_stones_follow_the_worn_relic_and_the_picks() {
        let slot = |type_id: Option<i64>| RelicSlot { shape: "Triangle".into(), type_id };
        let ch = DecodedChampion {
            relic: Some(WornRelic { type_id: 87, level: 15 }),
            relic_stones: vec![slot(Some(3)), slot(Some(3)), slot(None)],
            ..one_champion(json!({"id": 1, "typeId": 10}))
        };
        assert_eq!(scored_stones(&ch, None, None), vec![(3, 2)]);
        assert_eq!(scored_stones(&ch, Some(87), None), vec![(3, 2)]);
        let picks = [Some(64), None, Some(80)];
        assert_eq!(scored_stones(&ch, None, Some(&picks)), vec![(64, 1), (3, 1), (80, 1)]);
        assert_eq!(scored_stones(&ch, None, Some(&[Some(0), Some(0)])), vec![]);
        // Another relic: only what is picked for its slots.
        assert_eq!(scored_stones(&ch, Some(12), None), vec![]);
        assert_eq!(scored_stones(&ch, Some(12), Some(&[Some(5), Some(5)])), vec![(5, 2)]);
        // Scored as wearing none.
        assert_eq!(scored_stones(&ch, Some(0), Some(&picks)), vec![]);
    }

    /// The roster row's `relic.stones` decode into the worn relic's slots,
    /// an empty slot without a kind.
    #[test]
    fn decoder_reads_the_worn_relics_gemstones() {
        let ch = one_champion(json!({
            "id": 1, "typeId": 10,
            "relic": {"typeId": 87, "level": 15, "activated": true,
                      "stones": [{"shape": "Triangle", "typeId": 3}, {"shape": "Circle"}]}
        }));
        assert_eq!(
            ch.relic_stones,
            vec![
                RelicSlot { shape: "Triangle".into(), type_id: Some(3) },
                RelicSlot { shape: "Circle".into(), type_id: None },
            ]
        );
    }

    /// Only Live Arena reads a Live Arena place.
    #[test]
    fn enemy_place_marks_live_arena() {
        let read = |place: Value| {
            serde_json::from_value::<UiEnemy>(
                json!({"hp": 1.0, "def": 1.0, "level": 1, "place": place}),
            )
            .unwrap()
            .live_arena
        };
        assert!(read(json!({"t": "liveArena"})));
        assert!(!read(json!({"t": "arena", "max_team_power": null})));
        assert!(!read(Value::Null));
    }

    /// The Never/%/Always weight rules (proposal §3): stored choices win;
    /// otherwise the prefill — decoded/override chance, else always.
    #[test]
    fn effect_weight_prefills_and_honors_choices() {
        let row = |chance: Option<f64>| ChampionEffectRow {
            live_arena_only: false,
            skill_id: 500162,
            name: None,
            description: None,
            ig: 0.25,
            dmul: 0.0,
            rider: 0.0,
            taken: 0.0,
            active: true,
            unresolved: Vec::new(),
            chance,
            modeled: true,
            per_unit: Vec::new(),
            full_stacks: false,
            stats: Vec::new(),
            ig_cut: 0.0,
            gates: Vec::new(),
            rider_form: None,
            rider_share: None,
        };
        let mut cfg = UiDamageConfig {
            max_booked: true,
            rotation: None,
            priority: 100.0,
            skill_type_id: None,
            crit_mode: CritMode::Crit,
            own_shield: 0.0,
            own_shield_flat: 0.0,
            set_shields: false,
            own_hp: 1.0,
            enemy: UiEnemy {
                live_arena: false,
                hp: 100_000.0,
                def: 3000.0,
                level: 60,
                atk: 0.0,
                spd: 0.0,
                res: 0.0,
                acc: 0.0,
                hits_aoe: false,
                kind: None,
                dungeon: false,
                def_destroyed: 0.0,
                cruelty: 0.0,
                ignore_def: 0.0,
                hp_frac: 1.0,
                max_hp_cap: None,
                max_hp_cap_flat: None,
                max_hp_cap_flat_is_initial: false,
            },
            effects: Default::default(),
            own_effects: Vec::new(),
            enemy_effects: Vec::new(),
            counts: Default::default(),
        };
        assert_eq!(effect_weight(&cfg, &row(Some(0.5))), 0.5);
        assert_eq!(effect_weight(&cfg, &row(None)), 1.0);
        // An INACTIVE row (potential only) counts nothing untouched, and
        // exactly what the user says once touched.
        let off = ChampionEffectRow { active: false, ..row(None) };
        assert_eq!(effect_weight(&cfg, &off), 0.0);
        cfg.effects
            .insert("500162".into(), UiEffectSetting { mode: "chance".into(), chance: Some(0.4) });
        assert_eq!(effect_weight(&cfg, &off), 0.4);
        cfg.effects.insert("500162".into(), UiEffectSetting { mode: "never".into(), chance: None });
        assert_eq!(effect_weight(&cfg, &row(Some(0.5))), 0.0);
        cfg.effects
            .insert("500162".into(), UiEffectSetting { mode: "chance".into(), chance: Some(0.3) });
        assert_eq!(effect_weight(&cfg, &row(Some(0.5))), 0.3);
        // "chance" with no stored value falls back to the row's prefill.
        cfg.effects
            .insert("500162".into(), UiEffectSetting { mode: "chance".into(), chance: None });
        assert_eq!(effect_weight(&cfg, &row(Some(0.5))), 0.5);
        cfg.effects
            .insert("500162".into(), UiEffectSetting { mode: "always".into(), chance: Some(0.3) });
        assert_eq!(effect_weight(&cfg, &row(Some(0.5))), 1.0);
    }

    /// Scenario status folds: tiers compose
    /// multiplicatively per channel, inverted tiers subtract, unknown keys
    /// fold as 1 — and the SAME side-free key folds per the side that
    /// carries it (Decrease DEF on the champion hits its live reads, on the
    /// enemy the mitigation constant; Weaken only scores on the enemy).
    #[test]
    fn status_effects_fold_into_their_channels() {
        let mut folds = StatusFolds::default();
        folds.add("atkUp", "buff", Some("ownStatMult"), Some("enemyStatMult"), Some(2), false);
        folds.add("spdDown", "debuff", Some("ownStatMult"), None, Some(4), true);
        folds.add("defDown", "debuff", Some("ownStatMult"), Some("enemyStatMult"), Some(3), true);
        folds.add("weaken", "debuff", None, Some("damageTakenMult"), None, false);
        folds.add("crateUp", "buff", Some("critDelta"), None, Some(7), false);
        folds.add("cdmgDown", "debuff", Some("critDelta"), None, Some(8), true);
        let picks = |list: &[(&str, f64)]| {
            list.iter()
                .map(|(k, t)| UiEffectPick { key: k.to_string(), tier: Some(*t) })
                .collect::<Vec<_>>()
        };
        let fx = fold_status_effects(
            &picks(&[("atkUp", 0.5), ("spdDown", 0.3), ("unknownKey", 0.9)]),
            &folds.own,
        );
        assert!((fx.own_mults[ATK] - 1.5).abs() < 1e-12);
        assert!((fx.own_mults[SPD] - 0.7).abs() < 1e-12);
        assert_eq!(fx.taken_mult, 1.0);
        // Crit-stat effects are FLAT deltas (game semantics: percentage
        // points), additive per axis, inverted tiers negative.
        let fx = fold_status_effects(&picks(&[("crateUp", 0.30), ("cdmgDown", 0.15)]), &folds.own);
        assert!((fx.crit_delta[CR] - 0.30).abs() < 1e-12);
        assert!((fx.crit_delta[CD] + 0.15).abs() < 1e-12);
        assert_eq!(fx.own_mults, [1.0; crate::CORE_STATS]);
        // On the enemy the crit stats never read into our damage.
        let fx = fold_status_effects(&picks(&[("crateUp", 0.30)]), &folds.enemy);
        assert_eq!(fx.crit_delta, [0.0; crate::CORE_STATS]);
        let fx = fold_status_effects(&picks(&[("defDown", 0.6), ("weaken", 0.25)]), &folds.enemy);
        assert!((fx.enemy_mults[DEF] - 0.4).abs() < 1e-12);
        assert!((fx.taken_mult - 1.25).abs() < 1e-12);
        assert_eq!(fx.own_mults, [1.0; crate::CORE_STATS]);
        // Weaken picked on the CHAMPION is survival-only — no damage fold —
        // and a tier-less pick (Stun & co.) never reaches a channel at all.
        let fx = fold_status_effects(
            &[
                UiEffectPick { key: "weaken".into(), tier: Some(0.25) },
                UiEffectPick { key: "stun".into(), tier: None },
            ],
            &folds.own,
        );
        assert_eq!(fx.taken_mult, 1.0);
        assert_eq!(fx.own_mults, [1.0; crate::CORE_STATS]);
    }

    /// The live arithmetic (combat-rules.md): stat effects are
    /// fractions of the base sheet that SUM — Increase ATK 50% with Decrease
    /// ATK 50% reads exactly base, where chained multipliers would give
    /// 0.75 — while own-side Weaken/Strengthen reach eHP's taken constant
    /// and nothing else.
    #[test]
    fn stat_effects_sum_on_the_base_sheet() {
        let mut folds = StatusFolds::default();
        folds.add("atkUp", "buff", Some("ownStatMult"), Some("enemyStatMult"), Some(2), false);
        folds.add("atkDown", "debuff", Some("ownStatMult"), Some("enemyStatMult"), Some(2), true);
        folds.add("weaken", "debuff", Some("ehpTakenMult"), Some("damageTakenMult"), None, false);
        folds.add("strengthen", "buff", Some("ehpTakenMult"), Some("damageTakenMult"), None, true);
        let picks = vec![
            UiEffectPick { key: "atkUp".into(), tier: Some(0.5) },
            UiEffectPick { key: "atkDown".into(), tier: Some(0.5) },
            UiEffectPick { key: "weaken".into(), tier: Some(0.25) },
        ];
        let own = fold_status_effects(&picks, &folds.own);
        assert!((own.own_mults[ATK] - 1.0).abs() < 1e-12, "±50% cancel to base");
        assert!((own.ehp_taken_mult - 1.25).abs() < 1e-12);
        assert_eq!(own.taken_mult, 1.0, "own Weaken never scales our damage");
        let enemy = fold_status_effects(&picks, &folds.enemy);
        assert!((enemy.enemy_mults[ATK] - 1.0).abs() < 1e-12);
        assert!((enemy.taken_mult - 1.25).abs() < 1e-12);
        assert_eq!(enemy.ehp_taken_mult, 1.0);
        // A Strengthen on us shrinks what we take.
        let s = fold_status_effects(
            &[UiEffectPick { key: "strengthen".into(), tier: Some(0.15) }],
            &folds.own,
        );
        assert!((s.ehp_taken_mult - 0.85).abs() < 1e-12);
    }

    /// The enemy's live DEF sums the debuff, the destroyed share and the
    /// Cruelty shred on its BASE — the three Doom Tower readings (Angar,
    /// base 9747: Cruelty 4/12/20% + destroyed 15% → 7895/7115/6336).
    #[test]
    fn enemy_live_def_sums_its_reductions() {
        let mut e = UiEnemy {
            live_arena: false,
            hp: 1.0,
            def: 9747.0,
            level: 60,
            atk: 0.0,
            spd: 0.0,
            res: 0.0,
            acc: 0.0,
            hits_aoe: false,
            kind: None,
            dungeon: false,
            def_destroyed: 0.15,
            cruelty: 0.04,
            ignore_def: 0.0,
            hp_frac: 1.0,
            max_hp_cap: None,
            max_hp_cap_flat: None,
            max_hp_cap_flat_is_initial: false,
        };
        assert!((e.live_def(1.0) - 7895.07).abs() < 0.01);
        e.cruelty = 0.12;
        assert!((e.live_def(1.0) - 7115.31).abs() < 0.01);
        e.cruelty = 0.20;
        assert!((e.live_def(1.0) - 6335.55).abs() < 0.01);
        // A 60% Decrease DEF joins the same sum (0.4 − 0.15 − 0.2 = 0.05),
        // and the sum floors at zero rather than going negative.
        assert!((e.live_def(0.4) - 9747.0 * 0.05).abs() < 1e-9);
        e.def_destroyed = 0.3;
        assert_eq!(e.live_def(0.4), 0.0);
    }

    /// Per-X ramp counts: empty fields count the picked effects of that
    /// kind per side (the picks ARE the scenario); numbers override; the
    /// board falls back to the compile default and clamps sane.
    #[test]
    fn cast_counts_resolve_auto_and_override() {
        let mut folds = StatusFolds::default();
        folds.add("atkUp", "buff", Some("ownStatMult"), Some("enemyStatMult"), Some(2), false);
        folds.add("crateUp", "buff", Some("critDelta"), None, Some(7), false);
        folds.add("defDown", "debuff", Some("ownStatMult"), Some("enemyStatMult"), Some(3), true);
        folds.add("stun", "debuff", None, None, None, false);
        let pick = |k: &str| UiEffectPick { key: k.to_string(), tier: Some(0.3) };
        let base = default_battle(150.0);
        let own = [pick("atkUp"), pick("crateUp"), pick("defDown")];
        let enemy = [pick("defDown"), pick("stun")];
        let c = UiCastCounts::default().resolve(&own, &enemy, &folds, &base);
        assert_eq!((c.own_buffs, c.own_debuffs), (2.0, 1.0));
        assert_eq!((c.enemy_buffs, c.enemy_debuffs), (0.0, 2.0));
        assert_eq!(
            (c.battle.alive_allies, c.battle.dead_allies, c.battle.alive_enemies),
            (base.alive_allies, base.dead_allies, base.alive_enemies),
        );
        assert_eq!(c.battle.max_stamina, 150.0);
        // Overrides win; an unknown pick key counts as nothing.
        let ui = UiCastCounts {
            own_buffs: Some(5.0),
            dead_allies: Some(2.0),
            alive_enemies: Some(1.0),
            ..Default::default()
        };
        let c = ui.resolve(&[pick("nobodyKnowsMe")], &enemy, &folds, &base);
        assert_eq!((c.own_buffs, c.own_debuffs), (5.0, 0.0));
        assert_eq!(
            (c.battle.alive_allies, c.battle.dead_allies, c.battle.alive_enemies),
            (base.alive_allies, 2.0, 1.0),
        );
    }

    #[test]
    fn damage_priority_shares_the_pool_and_parks_owned_axes() {
        let mut ui = scoreless_ui(json!([]));
        ui.damage = Some(UiDamageConfig {
            max_booked: true,
            rotation: None,
            priority: 50.0,
            skill_type_id: None,
            crit_mode: CritMode::Crit,
            own_shield: 0.0,
            own_shield_flat: 0.0,
            set_shields: false,
            own_hp: 1.0,
            enemy: UiEnemy {
                live_arena: false,
                hp: 100_000.0,
                def: 3000.0,
                level: 60,
                atk: 0.0,
                spd: 0.0,
                res: 0.0,
                acc: 0.0,
                hits_aoe: false,
                kind: None,
                dungeon: false,
                def_destroyed: 0.0,
                cruelty: 0.0,
                ignore_def: 0.0,
                hp_frac: 1.0,
                max_hp_cap: None,
                max_hp_cap_flat: None,
                max_hp_cap_flat_is_initial: false,
            },
            effects: Default::default(),
            own_effects: Vec::new(),
            enemy_effects: Vec::new(),
            counts: Default::default(),
        });
        ui.stats[3].priority = 100.0;
        ui.stats[ATK].priority = 80.0; // parked — damage owns the axis
        ui.stats[CR].priority = 30.0; // crit hit PRESUMES the crit — C.RATE stays scoreable
        let st =
            solver_settings(&ui, curve(), Some(compiled_damage()), &StatusFolds::default(), 1.0);
        let d = st.damage.as_ref().expect("compiled damage rides along");
        assert!((d.weight - 50.0 / 180.0).abs() < 1e-9);
        assert!((st.rules[3].weight - 100.0 / 180.0).abs() < 1e-9);
        assert_eq!(st.rules[ATK].weight, 0.0);
        assert!((st.rules[CR].weight - 30.0 / 180.0).abs() < 1e-9);
        assert_eq!(st.rules[CD].weight, 0.0);
        // AVERAGE-hit mode reads C.RATE through crit(t) — there it parks.
        let mut avg = compiled_damage();
        avg.crit_mode = CritMode::Avg;
        let st_avg = solver_settings(&ui, curve(), Some(avg), &StatusFolds::default(), 1.0);
        assert!((st_avg.damage.as_ref().unwrap().weight - 1.0 / 3.0).abs() < 1e-9);
        assert!((st_avg.rules[3].weight - 2.0 / 3.0).abs() < 1e-9);
        assert_eq!(st_avg.rules[CR].weight, 0.0);
        // "Never crits" reads NEITHER crit stat — both sliders stay the
        // user's (C.RATE was weighted above; C.DMG had no weight to keep).
        let mut never = compiled_damage();
        never.crit_mode = CritMode::Never;
        let st_never = solver_settings(&ui, curve(), Some(never), &StatusFolds::default(), 1.0);
        assert!((st_never.rules[CR].weight - 30.0 / 180.0).abs() < 1e-9);
        assert_eq!(st_never.rules[CD].weight, 0.0);
        // Without a compiled objective the share is inert (nothing to score).
        let st2 = solver_settings(&ui, curve(), None, &StatusFolds::default(), 1.0);
        assert!(st2.damage.is_none());
        assert!((st2.rules[3].weight - 100.0 / 210.0).abs() < 1e-9);
    }

    #[test]
    fn scoreless_run_promotes_damage_tie_breaker_and_drops_it_without_compile() {
        let ui = scoreless_ui(json!(["damage", 3]));
        let st =
            solver_settings(&ui, curve(), Some(compiled_damage()), &StatusFolds::default(), 1.0);
        assert!((st.damage.as_ref().unwrap().weight - 1.0).abs() < 1e-9);
        assert_eq!(st.tie_breakers, vec![TieBreak::Stat(3)]);
        // No compiled objective → the damage key drops entirely and the NEXT
        // key is promoted instead.
        let st2 = solver_settings(&ui, curve(), None, &StatusFolds::default(), 1.0);
        assert!(st2.damage.is_none());
        assert!((st2.rules[3].weight - 1.0).abs() < 1e-9);
        assert!(st2.tie_breakers.is_empty());
    }

    #[test]
    fn damage_only_run_drops_redundant_damage_tie_key() {
        let mut ui = scoreless_ui(json!(["damage", "ehp"]));
        ui.damage = Some(UiDamageConfig {
            max_booked: true,
            rotation: None,
            priority: 100.0,
            skill_type_id: None,
            crit_mode: CritMode::Crit,
            own_shield: 0.0,
            own_shield_flat: 0.0,
            set_shields: false,
            own_hp: 1.0,
            enemy: UiEnemy {
                live_arena: false,
                hp: 100_000.0,
                def: 3000.0,
                level: 60,
                atk: 0.0,
                spd: 0.0,
                res: 0.0,
                acc: 0.0,
                hits_aoe: false,
                kind: None,
                dungeon: false,
                def_destroyed: 0.0,
                cruelty: 0.0,
                ignore_def: 0.0,
                hp_frac: 1.0,
                max_hp_cap: None,
                max_hp_cap_flat: None,
                max_hp_cap_flat_is_initial: false,
            },
            effects: Default::default(),
            own_effects: Vec::new(),
            enemy_effects: Vec::new(),
            counts: Default::default(),
        });
        let st =
            solver_settings(&ui, curve(), Some(compiled_damage()), &StatusFolds::default(), 1.0);
        assert!((st.damage.as_ref().unwrap().weight - 1.0).abs() < 1e-9);
        // The damage key is redundant with the raw-damage score; eHP stays.
        assert_eq!(st.tie_breakers, vec![TieBreak::Ehp]);
    }

    #[test]
    fn ehp_only_run_drops_redundant_ehp_tie_key_keeps_stats() {
        let mut ui = scoreless_ui(json!(["ehp", 3, 5]));
        ui.ehp_priority = 100.0;
        let st = solver_settings(&ui, curve(), None, &StatusFolds::default(), 1.0);
        assert!((st.ehp_weight - 1.0).abs() < 1e-9);
        assert_eq!(st.tie_breakers, vec![TieBreak::Stat(3), TieBreak::Stat(5)]);
        // With a stat in the pool the eHP key stays: equal composite scores
        // can still differ on eHP.
        let mut mixed = scoreless_ui(json!(["ehp"]));
        mixed.ehp_priority = 100.0;
        mixed.stats[3].priority = 50.0;
        let st2 = solver_settings(&mixed, curve(), None, &StatusFolds::default(), 1.0);
        assert_eq!(st2.tie_breakers, vec![TieBreak::Ehp]);
        // The promotion path lands in the same place: a score-less run led
        // by eHP scores pure eHP, and later keys survive as breakers.
        let promoted = solver_settings(
            &scoreless_ui(json!(["ehp", 5])),
            curve(),
            None,
            &StatusFolds::default(),
            1.0,
        );
        assert!((promoted.ehp_weight - 1.0).abs() < 1e-9);
        assert_eq!(promoted.tie_breakers, vec![TieBreak::Stat(5)]);
    }

    #[test]
    fn sole_weighted_stat_drops_its_own_tie_key() {
        // SPD alone scored → the score IS speed, so a SPD key can never split
        // a tie. Other keys stay.
        let mut ui = scoreless_ui(json!([3, 5]));
        ui.stats[3].priority = 100.0;
        let st = solver_settings(&ui, curve(), None, &StatusFolds::default(), 1.0);
        assert_eq!(st.tie_breakers, vec![TieBreak::Stat(5)]);
    }

    #[test]
    fn two_weighted_stats_keep_both_tie_keys() {
        // SPD 100 + ACC 100: builds tie at one composite score with different
        // SPD/ACC splits, so BOTH keys still carry information (the old rule wrongly greyed these out).
        let mut ui = scoreless_ui(json!([3, 5]));
        ui.stats[3].priority = 100.0;
        ui.stats[5].priority = 100.0;
        let st = solver_settings(&ui, curve(), None, &StatusFolds::default(), 1.0);
        assert_eq!(st.tie_breakers, vec![TieBreak::Stat(3), TieBreak::Stat(5)]);
    }

    #[test]
    fn tie_tolerance_maps_percent_to_fraction() {
        let mut ui = scoreless_ui(json!([3]));
        ui.ehp_priority = 100.0;
        ui.tie_tolerance = 2.5;
        let st = solver_settings(&ui, curve(), None, &StatusFolds::default(), 1.0);
        assert!((st.tie_tolerance - 0.025).abs() < 1e-12);
        // Junk clamps rather than poisons: the solver never sees > 20%.
        ui.tie_tolerance = 4000.0;
        let st = solver_settings(&ui, curve(), None, &StatusFolds::default(), 1.0);
        assert!((st.tie_tolerance - 0.2).abs() < 1e-12);
    }

    #[test]
    fn bounded_stat_keeps_its_tie_key() {
        // A Min is not a score: every build clearing SPD ≥ 200 is equal as far
        // as the (eHP) score cares, so ranking them by real SPD is exactly the
        // work the key exists for.
        let mut ui = scoreless_ui(json!([3]));
        ui.ehp_priority = 100.0;
        ui.stats[3].min = Some(200.0);
        let st = solver_settings(&ui, curve(), None, &StatusFolds::default(), 1.0);
        assert_eq!(st.tie_breakers, vec![TieBreak::Stat(3)]);
    }

    #[test]
    fn ehp_plus_damage_run_keeps_both_pseudo_tie_keys() {
        // Two objectives, so neither pseudo-stat key is redundant — the old
        // `single_objective` test only counted STAT shares and dropped these.
        let mut ui = scoreless_ui(json!(["ehp", "damage"]));
        ui.ehp_priority = 100.0;
        ui.damage = Some(UiDamageConfig {
            max_booked: true,
            rotation: None,
            priority: 100.0,
            skill_type_id: None,
            crit_mode: CritMode::Crit,
            own_shield: 0.0,
            own_shield_flat: 0.0,
            set_shields: false,
            own_hp: 1.0,
            enemy: UiEnemy {
                live_arena: false,
                hp: 100_000.0,
                def: 3000.0,
                level: 60,
                atk: 0.0,
                spd: 0.0,
                res: 0.0,
                acc: 0.0,
                hits_aoe: false,
                kind: None,
                dungeon: false,
                def_destroyed: 0.0,
                cruelty: 0.0,
                ignore_def: 0.0,
                hp_frac: 1.0,
                max_hp_cap: None,
                max_hp_cap_flat: None,
                max_hp_cap_flat_is_initial: false,
            },
            effects: Default::default(),
            own_effects: Vec::new(),
            enemy_effects: Vec::new(),
            counts: Default::default(),
        });
        let st =
            solver_settings(&ui, curve(), Some(compiled_damage()), &StatusFolds::default(), 1.0);
        assert_eq!(st.tie_breakers, vec![TieBreak::Ehp, TieBreak::Damage]);
    }
}
