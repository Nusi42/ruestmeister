//! Live battle-state reader — mode-agnostic (arena / campaign / dungeon), since
//! every battle runs on the same engine (`ClientBattleMode` → `BattleProcessor`
//! → `BattleContext` → `BattleState`). Reached via the BattleHUD context; all
//! paths + field names come from the SSOT (`shared/game-surface.json` → battle).
//! See `docs/reference/data/battle-engine.md`.
//!
//! It returns a snapshot of both teams' units: identity, HP, turn meter, full
//! stats, skills + cooldowns, status flags, and active buffs/debuffs. Fixed-point
//! numbers are decoded as `i64 / fixed_scale`. A fight can run up to ~1500 turns
//! with everything changing, so callers poll this for a fresh snapshot.

use crate::dump::battle::{field_bool, field_i32, field_i64, list_len};
use crate::dump::{self, has_fields};
use gamelink::surface::surface;
use gamelink::{BatchOp, GameLink, LinkResult};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::sync::{Mutex, OnceLock};

/// One row of a result screen's per-champion table (SSOT `battle._finishComment`).
/// The app's own fight capture stores it as is (snake_case on disk).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FinishRow {
    /// The owned champion instance (the picker's hero id); 0 for an enemy.
    pub entity_id: i64,
    pub base_type_id: i64,
    pub dealt: i64,
    pub taken: i64,
    pub healed: i64,
    pub dead: bool,
}

/// The rows of the table at `list` on an open finish `dialog`. Read-only;
/// empty when the list is not there.
pub async fn finish_rows(link: &GameLink, dialog: &str, list: &str) -> Vec<FinishRow> {
    let f = &surface().battle.finish;
    let mut rows = Vec::new();
    for i in 0..10 {
        let row = format!("{list}/#{i}");
        let stat = |m: &str| format!("{row}/{m}/{}", f.absolute_value);
        let paths = vec![
            stat(&f.row.attack),
            stat(&f.row.defence),
            stat(&f.row.heal),
            format!("{row}/{}", f.row.dead),
            format!("{row}/{}", f.row.avatar),
        ];
        let Ok(got) = link.context_inspect_many(dialog, &paths).await else {
            break;
        };
        let Some(avatar) = got.get(&paths[4]).filter(|a| has_fields(a)) else {
            break; // past the last row
        };
        let int = |p: &str| got.get(p).map_or(0, |d| field_i64(d, &f.value));
        rows.push(FinishRow {
            entity_id: field_i32(avatar, &f.avatar.entity_id),
            base_type_id: field_i32(avatar, &f.avatar.base_type_id),
            dealt: int(&paths[0]),
            taken: int(&paths[1]),
            healed: int(&paths[2]),
            // A C# bool is ONE BYTE (dump.rs): masked, or every survivor reads as dead.
            dead: got.get(&paths[3]).and_then(|d| dump::field_bool(d, &f.value)).unwrap_or(false),
        });
    }
    rows
}

/// Cache of resolved display names, keyed `"h{typeId}"` (champion) / `"s{typeId}"`
/// (skill). Names are static per type, so each is read from the game once.
fn name_cache() -> &'static Mutex<HashMap<String, String>> {
    static CACHE: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
    CACHE.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Resolves `{type_path}/{leaf}` (e.g. `Name/DefaultValue`) to a display
/// string, cached by `key`.
async fn resolve_name(
    link: &GameLink,
    dialog: &str,
    type_path: &str,
    leaf: &str,
    key: &str,
) -> Option<String> {
    if let Some(n) = name_cache().lock().unwrap().get(key) {
        return Some(n.clone());
    }
    let path = format!("{}/{}", type_path, leaf);
    let v = link.context_inspect(dialog, Some(&path)).await.ok()?;
    let name = clean_name(v.get("string").and_then(Value::as_str)?);
    name_cache().lock().unwrap().insert(key.to_string(), name.clone());
    Some(name)
}

/// Cache of the static effect map: `EffectTypeId -> (kind, name, category)`.
/// `kind` is the effect's `StatusEffectFamily` when it has one, else the raw
/// `KindId` — that is the key the game's icon atlas uses; `name` is the
/// readable label derived from it.
/// One effect type's static identity. `key` and `icon` are deliberately
/// separate: the game LABELS an effect by its family and DRAWS it by its kind,
/// and for every standard stat effect those are different strings.
#[derive(Clone)]
struct EffectMeta {
    /// Family where the game gives one, else the kind — the label's source.
    key: String,
    label: String,
    category: String,
    /// The KindId, which is also the sprite name in `StatusEffectIcons`.
    icon: String,
}

fn effect_meta() -> &'static Mutex<HashMap<i64, EffectMeta>> {
    static META: OnceLock<Mutex<HashMap<i64, EffectMeta>>> = OnceLock::new();
    META.get_or_init(|| Mutex::new(HashMap::new()))
}

/// An effect type's identity as the board names and draws it, for a caller
/// holding only the type id (an effect the engine reported RESISTED is worn
/// by nobody, so no unit carries its name). Empty until a snapshot has been
/// read this session — the map is loaded from the game on first use.
#[derive(Debug, Clone)]
pub struct EffectMetaView {
    pub key: String,
    pub label: String,
    pub category: String,
    pub icon: String,
}

pub fn effect_meta_lookup(type_id: i64) -> Option<EffectMetaView> {
    effect_meta().lock().unwrap().get(&type_id).map(|m| EffectMetaView {
        key: m.key.clone(),
        label: m.label.clone(),
        category: m.category.clone(),
        icon: m.icon.clone(),
    })
}

/// Cache of the static skill-name map: `SkillTypeId -> display name`.
fn skill_names() -> &'static Mutex<HashMap<i64, String>> {
    static NAMES: OnceLock<Mutex<HashMap<i64, String>>> = OnceLock::new();
    NAMES.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Cache of each unit's exact kit list (`_heroSkills` type ids), keyed by
/// (instance id, type id) — checked against the skill list on every read
/// (`kit_still_holds`): a metamorph swaps the kit under one type id.
fn kit_cache() -> &'static Mutex<HashMap<(i64, i64), Vec<i64>>> {
    static KITS: OnceLock<Mutex<HashMap<(i64, i64), Vec<i64>>>> = OnceLock::new();
    KITS.get_or_init(|| Mutex::new(HashMap::new()))
}

/// Drops every name cache the board keeps — the champion and skill names it
/// read from the game, and the effect labels — so the next read follows the
/// game's language. Called when the shown language changes and when the
/// game goes away (`src-tauri/src/game_names.rs`).
pub fn forget_names() {
    hero_names().lock().unwrap_or_else(|p| p.into_inner()).clear();
    skill_names().lock().unwrap_or_else(|p| p.into_inner()).clear();
    effect_meta().lock().unwrap_or_else(|p| p.into_inner()).clear();
}

/// An effect's name in the game's language (`gamelink::names`): a named
/// tier's own kind key (`fear2`), a family the game names by itself, then the
/// kind, then the sprite (`duel` for both Duel marks) — the same lookup as
/// TS `gameEffectName` (`src/plans.ts`). None
/// where the store has nothing, and the English rule below answers.
fn game_effect_name(
    family: &str,
    f: Option<&gamelink::surface::StatusFamilyDef>,
    at: Option<usize>,
) -> Option<String> {
    let gn = &surface().game_names;
    let kind = f.map_or(family, |f| f.kind.as_str()).to_lowercase();
    if let (Some(f), Some(i)) = (f, at) {
        if f.tier_names.is_some() {
            let id = if i == 0 { kind.clone() } else { format!("{kind}{}", i + 1) };
            return gamelink::names::text(&gn.key("effectKind", id)?);
        }
    }
    gn.key("effectType", family.to_lowercase())
        .and_then(|k| gamelink::names::text(&k))
        .or_else(|| gamelink::names::text(&gn.key("effectKind", kind)?))
        .or_else(|| {
            let icon = f?.icon.as_ref()?.to_lowercase();
            gamelink::names::text(&gn.key("effectKind", icon)?)
        })
}

/// An effect's display name — the SAME rule as TS `effectLabel(family, tier)`
/// (`src/plans.ts`), so one effect reads one way on every screen: a named tier
/// ("True Fear") is the name; else the family's own `name`, else its kind's
/// name (the `statusEffects` catalogue, then `effectKindNames`), else the
/// family split into words with its trailing magnitude dropped — plus the
/// tier's percentage where the family has one.
fn effect_label(family: &str, type_id: i64) -> String {
    let b = &surface().battle;
    let kind_name = |k: &str| {
        b.status_effects
            .iter()
            .find(|e| e.icon == k)
            .map(|e| e.name.clone())
            .or_else(|| b.effect_kind_names.get(k).cloned())
    };
    let f = b.status_families.get(family);
    let at = f.and_then(|f| f.ids.iter().position(|&i| i == type_id));
    let local = game_effect_name(family, f, at);
    if let (Some(f), Some(i)) = (f, at) {
        if let Some(named) = f.tier_names.as_ref().and_then(|n| n.get(i)) {
            return local.unwrap_or_else(|| named.clone());
        }
    }
    let base = local
        .or_else(|| match f {
            Some(f) => f.name.clone().or_else(|| kind_name(&f.kind)),
            None => kind_name(family),
        })
        .unwrap_or_else(|| split_words(family, &b.set_effect_family_prefix));
    match f.zip(at).and_then(|(f, i)| f.tiers.as_ref()?.get(i).copied()) {
        Some(pct) => format!("{base} {pct}%"),
        None => base,
    }
}

/// "BoneShield" → "Bone Shield"; "IncreaseDamageTaken25" → "Increase Damage
/// Taken" (TS `splitWords`): the trailing magnitude and a set prefix drop.
fn split_words(s: &str, set_prefix: &str) -> String {
    let t = s
        .strip_suffix(['p', 'P'])
        .filter(|t| t.ends_with(|c: char| c.is_ascii_digit()))
        .unwrap_or(s);
    let t = t.trim_end_matches(|c: char| c.is_ascii_digit());
    let t = t.strip_prefix(set_prefix).unwrap_or(t);
    let chars: Vec<char> = t.chars().collect();
    let mut out = String::with_capacity(t.len() + 4);
    for (i, &c) in chars.iter().enumerate() {
        // Space before an uppercase that starts a new word: either it follows a
        // lowercase/digit, or it's the last capital of an acronym before a word
        // (e.g. the "S" in "AoESomething"). Never before the first char.
        if i > 0 && c.is_uppercase() {
            let prev = chars[i - 1];
            let next_lower = chars.get(i + 1).is_some_and(|n| n.is_lowercase());
            if !prev.is_uppercase() || next_lower {
                out.push(' ');
            }
        }
        out.push(c);
    }
    out
}

/// Loads the effect-name map once (static data; unchanged at runtime). The raw
/// `KindId` enum from the bridge is mapped to a readable label via [`effect_label`].
async fn ensure_effect_meta(link: &GameLink) {
    if !effect_meta().lock().unwrap().is_empty() {
        return;
    }
    if let Ok(v) = link.effect_names().await {
        if let Some(obj) = v.as_object() {
            let mut g = effect_meta().lock().unwrap();
            for (k, val) in obj {
                if let Ok(id) = k.parse::<i64>() {
                    let kind = val.get("name").and_then(Value::as_str).unwrap_or_default();
                    // The FAMILY is the more specific LABEL (relic shield: kind
                    // "Shield", family "MagmaShield"); effects without one fall
                    // back to the kind. A family that reads as a bare number is
                    // an unresolved enum (the static corpus shows numeric
                    // StatusEffectFamily hashes), so the kind wins there too.
                    let key = val
                        .get("family")
                        .and_then(Value::as_str)
                        .filter(|f| !f.is_empty() && f.parse::<i64>().is_err())
                        .unwrap_or(kind);
                    // …but the SPRITE is named after the KIND, not the family,
                    // and the two differ on every standard stat effect: family
                    // `IncreaseAttack25` is drawn by `StatusIncreaseAttack`,
                    // and the stat DEbuffs are spelled `Reduce…` where their
                    // family says `Decrease…`. Asking for art by family is why
                    // the battle board letter-fell-back on the commonest
                    // effects in the game while the Scenario pickers — which
                    // already ask by this name — showed real icons.
                    let cat =
                        val.get("category").and_then(Value::as_str).unwrap_or_default().to_string();
                    g.insert(
                        id,
                        EffectMeta {
                            key: key.to_string(),
                            label: effect_label(key, id),
                            category: cat,
                            icon: kind.to_string(),
                        },
                    );
                }
            }
        }
    }
}

/// Loads the complete skill-name map once (5.5k skills from static data). This
/// replaces fragile per-skill battle reads, which only resolved a handful.
async fn ensure_skill_names(link: &GameLink) {
    if !skill_names().lock().unwrap().is_empty() {
        return;
    }
    if let Ok(v) = link.skill_names().await {
        if let Some(obj) = v.as_object() {
            let mut g = skill_names().lock().unwrap();
            for (k, val) in obj {
                if let (Ok(id), Some(name)) = (k.parse::<i64>(), val.as_str()) {
                    g.insert(id, clean_name(name));
                }
            }
        }
    }
}

/// Strips the game's embedded wrap marker (`HasBreakSymbol` strings, hero
/// short names like `Archmage●Hellmut`) — displayed as a plain space: the
/// marker is where the game may wrap, and a non-breaking space glued
/// "Catacomb Councilor" into one word that a two-line tile broke inside.
pub fn clean_name(s: &str) -> String {
    s.replace(&surface().static_data.localization.break_symbol, " ")
}

/// Cache of the LOCALIZED hero-name map: `HeroTypeId -> (name, short_name)`.
/// The walker's baked `DefaultValue` reads are placeholders for many
/// champions, so these win whenever the bridge offers /hero-names.
fn hero_names() -> &'static Mutex<HashMap<i64, (Option<String>, Option<String>)>> {
    static NAMES: OnceLock<Mutex<HashMap<i64, (Option<String>, Option<String>)>>> = OnceLock::new();
    NAMES.get_or_init(|| Mutex::new(HashMap::new()))
}

/// The localized hero-name map (`type id -> (name, short)`), loading it on
/// first use — the roster view joins its champions against this.
pub async fn localized_hero_names(
    link: &GameLink,
) -> HashMap<i64, (Option<String>, Option<String>)> {
    ensure_hero_names(link).await;
    hero_names().lock().unwrap().clone()
}

async fn ensure_hero_names(link: &GameLink) {
    if !hero_names().lock().unwrap().is_empty() {
        return;
    }
    // Older plugins lack the endpoint — walker names remain the fallback.
    if let Ok(v) = link.hero_names().await {
        if let Some(obj) = v.as_object() {
            let mut g = hero_names().lock().unwrap();
            for (k, val) in obj {
                if let Ok(id) = k.parse::<i64>() {
                    let name = val.get("name").and_then(Value::as_str).map(clean_name);
                    let short = val.get("short").and_then(Value::as_str).map(clean_name);
                    g.insert(id, (name, short));
                }
            }
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BattleSnapshot {
    /// False when no battle is active (BattleHUD closed / not reachable) —
    /// or already FINISHED: the engine tears the battle objects down after
    /// `BattleFinished`, and reads of the torn state return garbage (wrong
    /// type ids, mixed names), so a finished battle reports not-in-battle.
    pub in_battle: bool,
    pub current_round: i64,
    pub current_turn: i64,
    /// The battle-instance id (`<Id>`) of the unit whose turn it is (engine
    /// truth, not a projection). **0 is a VALID id** (the first unit) — the
    /// unresolved marker is −1.
    #[serde(default = "unresolved_id")]
    pub active_hero_id: i64,
    /// Owner of the active unit, for disambiguation in modes where instance
    /// ids might repeat; 0 when unresolved.
    #[serde(default)]
    pub active_hero_owner_id: i64,
    /// What the fight IS, as the server settled it before turn one — constant
    /// for the whole battle, and the part a recording needs to be replayable
    /// rather than merely watchable. Absent on recordings made before this was
    /// captured.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub setup: Option<BattleSetupView>,
    pub teams: Vec<TeamView>,
}

/// The battle's identity: its RNG seed and the rules that seed runs under.
///
/// A seed alone does NOT reproduce a fight — the engine advances its RNG a
/// fixed number of draws before turn one (`warmup_random_count`), and a
/// different `engine_version` is a different rulebook. All three travel
/// together for that reason.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BattleSetupView {
    /// The fight's RNG seed.
    pub random_seed: i64,
    pub stage_id: i64,
    /// Super-raid factor: None 1, Double 2, Triple 3 — cost and reward scale.
    #[serde(default)]
    pub multiplier: i64,
    /// The engine build this fight ran under (e.g. 11700).
    #[serde(default)]
    pub engine_version: i64,
    /// RNG draws taken before turn one; null when the engine did not say.
    #[serde(default)]
    pub warmup_random_count: Option<i64>,
    /// SERVER-BAKED per-enemy tuning, in board-slot order — the half of a
    /// stage's enemy sheet static data cannot see (BACKLOG C13).
    ///
    /// Empty when the stage tunes its enemies the ordinary way (its own
    /// `Modifiers`, already in the stage corpus): the two mechanisms are
    /// mutually exclusive. Non-empty means this stage's real numbers exist
    /// only here, so a recording of it is the only way the app ever learns
    /// them — they are deterministic per stage, so one fight pins it forever.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub enemy_modifiers: Vec<SlotModifiersView>,
    /// Every champion's build, both sides, as the setup handed it over — the
    /// ONLY place an enemy's gear exists (SSOT `battle.setup._buildComment`).
    /// Empty on recordings made before this was read, and where the setup
    /// carries none (a PvE stage's enemies wear no gear).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub builds: Vec<SlotBuildView>,
    /// Each champion's share of her LEADER's aura, both sides, as the engine
    /// splits her stats by source (`BattleHero.Bonuses`, source `Leader`) —
    /// a team's bonus, not hers: a single champion's numbers leave it out.
    /// Read once per battle; empty on recordings
    /// made before it was read.
    #[serde(default)]
    pub leader: Vec<LeaderShareView>,
    /// A test fight against a clan mate's Siege defence (SSOT
    /// `battle.setup.friendly`). False on recordings made before it was read.
    #[serde(default)]
    pub friendly: bool,
    /// The enemy team's owner, the game's user id; `None` where the setup
    /// names none (PvE) and on recordings made before it was read.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enemy_owner_id: Option<i64>,
    /// The enemy team's exact power, as the opponent list shows it; `None`
    /// where the setup names none and on recordings made before it was read.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enemy_power: Option<i64>,
}

/// One champion's build as the battle's setup holds it — either side.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SlotBuildView {
    /// On the player's team.
    pub ally: bool,
    pub type_id: i64,
    /// Which owned copy fought (ours); the enemy's own id on their side.
    #[serde(default)]
    pub inventory_hero_id: i64,
    pub pieces: Vec<PieceView>,
    #[serde(default)]
    pub masteries: Vec<i64>,
    /// The awakening grade 0–6 (the red stars), either side; None where the
    /// setup did not say.
    #[serde(default)]
    pub ascend_grade: Option<i64>,
    /// Blessing type id; 0 = none.
    #[serde(default)]
    pub blessing: i64,
    /// The worn relic; None without one.
    #[serde(default)]
    pub relic: Option<RelicView>,
}

/// A worn relic as the battle's setup holds it — an enemy's level exists
/// nowhere else in a battle.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RelicView {
    pub type_id: i64,
    /// RelicRank's number (4 = Rank4).
    pub rank: i64,
    pub level: i64,
}

/// One champion's leader-aura share: flat points and percent fractions, by
/// the engine's stat field names. Which unit: her side and board slot.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LeaderShareView {
    pub ally: bool,
    pub slot: usize,
    #[serde(default)]
    pub flat: BTreeMap<String, f64>,
    #[serde(default)]
    pub percent: BTreeMap<String, f64>,
}

/// One worn piece: where, which set, how good. Its stats are not kept — the
/// unit's assembled stats already hold them.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PieceView {
    /// ArtifactKindId, 1–9.
    pub slot: i64,
    pub set: i64,
    pub rank: i64,
    pub rarity: i64,
    #[serde(default)]
    pub ascend: i64,
}

/// One enemy slot's server-baked tuning. Both blocks carry the same axes as a
/// unit's stat block; the engine composes them `own * (1 + percent) + flat`,
/// which is what the stage corpus rows already mean.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SlotModifiersView {
    /// Board slot this tunes, matching `UnitView::slot` on the enemy team.
    pub slot: usize,
    /// Champion type in that slot — what pins the tuning to a champion when
    /// the capture is replayed against a stage's corpus line-up.
    pub type_id: i64,
    /// Fractions of the champion's own stat (0.65 = +65%).
    pub percent: BTreeMap<String, f64>,
    /// Flat points added after the percentage.
    pub flat: BTreeMap<String, f64>,
}

fn unresolved_id() -> i64 {
    -1
}

impl BattleSnapshot {
    fn not_in_battle() -> Self {
        BattleSnapshot {
            in_battle: false,
            current_round: 0,
            current_turn: 0,
            active_hero_id: -1,
            active_hero_owner_id: 0,
            setup: None,
            teams: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TeamView {
    pub index: usize,
    /// True for the player's team (`IsPlayerTeamFirst` resolves this).
    pub is_player: bool,
    pub units: Vec<UnitView>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UnitView {
    pub slot: usize,
    /// Battle-instance id (`<Id>`) — matches `active_hero_id` on the snapshot.
    #[serde(default)]
    pub id: i64,
    /// Champion display name (e.g. "Sabrael the Distant"), if resolved.
    pub name: Option<String>,
    /// The game's explicit short name (`HeroType.ShortName`), if resolved.
    #[serde(default)]
    pub short_name: Option<String>,
    pub type_id: i64,
    pub level: i64,
    pub grade: i64,
    pub ascension: i64,
    pub owner_id: i64,
    pub hp: f64,
    pub damage_taken: f64,
    /// Max HP destroyed off this unit (`<DestroyedHealth>`): effective max =
    /// stats Health − this (never below current hp). Grows on Destroy-Max-HP
    /// hits, shrinks on Restore-Destroyed-HP; 0 on old recordings.
    #[serde(default)]
    pub destroyed_hp: f64,
    pub turn_meter: f64,
    /// Turns THIS unit has taken. Distinct from the snapshot's `current_turn`,
    /// which counts every unit's turns on both teams — a rule about "the
    /// enemy's turns" wants this one. 0 on old recordings.
    #[serde(default)]
    pub turn_count: i64,
    /// Decoded current stat block (Attack/Defence/Speed/…); crit stats are
    /// fractions. This is the engine's own assembled value (gear, aura, relic,
    /// masteries, arena — everything the engine folds in).
    pub stats: BTreeMap<String, f64>,
    /// The engine's `BaseStats` block, same shape — the "sheet" side of the
    /// Live-stats toggle. Empty when the field doesn't resolve.
    pub base_stats: BTreeMap<String, f64>,
    /// The champion's OWN sheet before the fight tunes it (`PureBaseStats`).
    /// `base_stats` is already composed, so on a server-tuned stage these two
    /// differ by exactly the setup's per-slot modifiers — which is what lets a
    /// capture be verified rather than trusted. Empty on old recordings.
    #[serde(default)]
    pub pure_base_stats: BTreeMap<String, f64>,
    pub skills: Vec<SkillView>,
    /// Active status flags (only the true ones).
    pub status: Vec<String>,
    /// Active buffs/debuffs.
    pub effects: Vec<EffectView>,
    /// The ROSTER instance id — which OWNED COPY of this champion fought.
    /// Joins to `/champions` `id`; 0 on recordings made before it was read.
    /// The only field that separates two copies of one champion: `id` is the
    /// board slot and `owner_id` is the account.
    #[serde(default)]
    pub inventory_hero_id: i64,
    /// Relic type id (0 = none) — first slice of the loadout surface; masteries
    /// and full relic data need new bridge paths (roadmap).
    #[serde(default)]
    pub relic_type: i64,
    #[serde(default)]
    pub empower_level: i64,
    /// Equipped blessing id (0 = none). Displayed once the id→name static
    /// data is mapped — raw ids are not shown in the UI.
    #[serde(default)]
    pub blessing_id: i64,
    /// The unit's skill counters as the engine holds them: counter id ->
    /// value (SSOT `battle.hero._countersComment`). What they count and up to
    /// where is the skill's (`combat::trackers`). None = not read: a slim
    /// board, or a recording older than the field.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub counters: Option<BTreeMap<i64, f64>>,
    /// What has been destroyed of each stat in this round, in points; a stat
    /// that lost nothing is left out. None = not read, as above.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub destroyed_stats: Option<BTreeMap<String, f64>>,
    /// `counters` as a card shows them, by the skill that counts. Filled when
    /// a board is ANSWERED, never stored: the limits are the corpus's.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skill_counters: Option<Vec<SkillCounter>>,
    /// `destroyed_stats` as a card shows them; filled like the counters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub lost_stats: Option<Vec<LostStat>>,
    /// The stats her own counters have raised in this fight (a passive that
    /// adds MAX HP each hit taken); filled like the counters.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub grown_stats: Option<Vec<GrownStat>>,
    /// EXACT kit skill ids in kit order (the engine's own `_heroSkills`
    /// kit-only list, verified live). Empty on old recordings —
    /// consumers fall back to the id-arithmetic rule.
    #[serde(default)]
    pub kit_skill_ids: Vec<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkillView {
    pub name: Option<String>,
    pub type_id: i64,
    pub cooldown: i64,
    pub max_cooldown: i64,
    pub level: i64,
    pub rank: i64,
    /// Raw engine metadata — the battle skill list mixes the champion's kit
    /// with granted entries (masteries, relic skills, arena passives); these
    /// fields exist to find the kit discriminator live (see the UI's
    /// `isKitSkill`). Emitted as-is, semantics unverified.
    #[serde(default)]
    pub priority: i64,
    #[serde(default)]
    pub is_starter: bool,
    /// The game will not take a cast of it now: its own `Disabled`, or a
    /// secret skill it has not unlocked yet (SSOT
    /// `battle.skill._isHiddenSecretSkillComment`).
    #[serde(default)]
    pub disabled: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EffectView {
    /// Readable effect name (e.g. "Stun", "Increase DEF"), if resolved.
    pub name: Option<String>,
    /// The effect's FAMILY where it has one (e.g. "IncreaseAttack25",
    /// "MagmaShield"), else its `KindId` — the most specific name for it.
    /// NOT the icon key; see `icon`.
    pub kind: Option<String>,
    /// The sprite name in `StatusEffectIcons` (the `KindId`, e.g.
    /// "StatusIncreaseAttack"). Separate from `kind` because the game labels
    /// an effect by family and draws it by kind, and those disagree on every
    /// standard stat effect. Absent on recordings made before this existed —
    /// consumers fall back to `kind`, which is what they used to send.
    #[serde(default)]
    pub icon: Option<String>,
    /// "StatusBuff" / "StatusDebuff" (for colouring), if resolved.
    pub category: Option<String>,
    pub type_id: i64,
    pub turn_left: i64,
    pub lifetime: i64,
    pub producer_id: i64,
    pub skill_type_id: i64,
    /// Remaining shield strength for shield-type effects (HP-bar segments).
    #[serde(default)]
    pub shield_value: Option<f64>,
    /// Ignore-DEF this effect grants (fraction), when it carries one.
    #[serde(default)]
    pub ignore_def_value: Option<f64>,
    /// Remaining stacks/uses for counter-based buffs (On Guard, Bone Shield,
    /// hit shields) — these show a COUNT in game, not a turn timer, and their
    /// `turn_left` reads −1 (permanent).
    #[serde(default)]
    pub counter: Option<i64>,
    /// The counter's starting value (for "3/5"-style display).
    #[serde(default)]
    pub initial_counter: Option<i64>,
    /// Set when the effect is PROTECTED — it cannot be removed, stolen or
    /// transferred (the game's yellow border). Absent on recordings made
    /// before this was read.
    #[serde(default)]
    pub protection: Option<EffectProtection>,
}

/// How an effect is protected (SSOT `battle.effect._protectionComment`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EffectProtection {
    /// The game's `ProtectionMode` name: "ProtectedFromEnemies" (an ally may
    /// still remove it) or "FullyProtected".
    pub mode: String,
    /// The chance the protection holds (0..1); None = it always holds.
    pub chance: Option<f64>,
}

impl EffectProtection {
    /// The protection read off one effect's `Protection` dump — None when the
    /// walker answered no object (the reference was null).
    pub(crate) fn read(dump: Option<&Value>) -> Option<Self> {
        let d = dump.filter(|v| has_fields(v))?;
        let ef = &surface().battle.effect;
        let mode = field_i32(d, &ef.protection_mode);
        Some(Self {
            mode: usize::try_from(mode)
                .ok()
                .and_then(|i| ef.protection_modes.get(i).cloned())
                .unwrap_or_else(|| mode.to_string()),
            chance: nullable_num(d, &ef.protection_chance),
        })
    }
}

/// A cheap turn marker (one call) — for a recorder to watch without doing a full
/// snapshot every tick.
#[derive(Debug, Clone, Copy, Serialize)]
pub struct TurnMarker {
    pub in_battle: bool,
    pub turn: i64,
    pub tick: i64,
    pub round: i64,
}

/// Reads just the current turn/tick/round (one call), or `in_battle: false`.
pub async fn read_turn(link: &GameLink) -> LinkResult<TurnMarker> {
    let b = &surface().battle;
    // Quiet: the recorder polls this every 400 ms, and "dialog not open" is
    // simply "no battle running" — the normal case, not a problem to report.
    // A request that never got through is NOT "no battle": the game froze or
    // closed, and the recorder keeps its open capture through an error (a
    // 7 s freeze once split one Chimera battle into two archived halves).
    let Some(state) = link.context_inspect_present(&b.dialog, Some(&b.state_path)).await? else {
        return Ok(TurnMarker { in_battle: false, turn: 0, tick: 0, round: 0 });
    };
    Ok(TurnMarker {
        // A finished battle counts as over: the engine tears the objects down
        // and further reads are garbage (the recorder must not capture them).
        in_battle: !field_bool(&state, &b.state.battle_finished),
        turn: field_i32(&state, &b.state.current_turn),
        tick: field_i32(&state, &b.record.ticks_field),
        round: field_i32(&state, &b.state.current_round),
    })
}

/// The fight's identity — seed, stage, multiplier, and the engine rules it
/// runs under. Two reads (the setup and the record beside it), both optional:
/// this is worth having and never worth failing a snapshot over, so anything
/// unreadable yields `None` and the recording is simply not replayable.
/// `started`: the fight has had a turn, so the setup is filled in.
async fn read_setup(link: &GameLink, player_first: bool, started: bool) -> Option<BattleSetupView> {
    let b = &surface().battle;
    let s = &b.setup;
    let dump = link.context_inspect_quiet(&b.dialog, Some(&s.path)).await.ok()?;
    if !has_fields(&dump) {
        return None;
    }
    // The engine version and the RNG warm-up live on the RECORD, not the
    // setup — but they are meaningless apart from the seed, so they are read
    // together and travel as one thing.
    let record_path = format!("{}/{}", b.record.processor_path, b.record.record_field);
    let record = link.context_inspect_quiet(&b.dialog, Some(&record_path)).await.ok();
    let random_seed = field_i32(&dump, &s.random_seed);
    let stage_id = field_i32(&dump, &s.stage_id);
    let kept = link.memory::<SetupReads>();
    let enemy = once_per_fight(
        &kept.enemy,
        (stage_id, random_seed),
        |got| keep_enemy(got, started),
        read_enemy_team(link, b, player_first),
    )
    .await
    .first()
    .copied()
    .filter(|&(owner, _)| owner > 0);
    Some(BattleSetupView {
        random_seed,
        stage_id,
        multiplier: field_i32(&dump, &s.multiplier),
        engine_version: record
            .as_ref()
            .map(|r| field_i32(r, &b.record.engine_version_field))
            .unwrap_or(0),
        warmup_random_count: record
            .as_ref()
            .and_then(|r| nullable_num(r, &b.record.warmup_random_count_field))
            .map(|v| v as i64),
        enemy_modifiers: once_per_fight(
            &kept.modifiers,
            (stage_id, random_seed),
            |_| true,
            read_enemy_modifiers(link, b),
        )
        .await,
        // An empty builds or leader read is not kept: a setup asked a moment
        // too early is asked again on the next snapshot.
        builds: once_per_fight(
            &kept.builds,
            (stage_id, random_seed),
            |got| !got.is_empty(),
            read_builds(link, b, player_first),
        )
        .await,
        leader: once_per_fight(
            &kept.leader,
            (stage_id, random_seed),
            |got| !got.is_empty(),
            read_leader(link, b, player_first),
        )
        .await,
        friendly: field_bool(&dump, &s.friendly),
        enemy_owner_id: enemy.map(|t| t.0),
        enemy_power: enemy.map(|t| t.1).filter(|&p| p > 0),
    })
}

/// The enemy team's owner and power, read off the setup's team that is not
/// ours: one pair, owner 0 when it names none (PvE); empty when the read
/// failed.
async fn read_enemy_team(
    link: &GameLink,
    b: &gamelink::surface::Battle,
    player_first: bool,
) -> Vec<(i64, i64)> {
    let s = &b.setup;
    let Some(team) = s.build.teams.get(usize::from(player_first)) else {
        return Vec::new();
    };
    let path = format!("{}/{team}", s.path);
    let Ok(dump) = link.context_inspect_quiet(&b.dialog, Some(&path)).await else {
        return Vec::new();
    };
    vec![(field_i64(&dump, &s.enemy_owner_id), field_i32(&dump, &s.enemy_power))]
}

/// Whether an enemy-team read is the fight's answer: an owner always; no
/// owner (PvE) only once the fight has had a turn, as a setup asked too early
/// names none yet; a failed read (empty) never.
fn keep_enemy(got: &[(i64, i64)], started: bool) -> bool {
    got.iter().any(|&(owner, _)| owner > 0) || (started && !got.is_empty())
}

/// The last fight's read of one setup block, keyed by (stage, seed) — the
/// fight's own identity. The setup is fixed for the whole battle, and reading
/// it costs round trips, so every snapshot after the first (the recorder's
/// per-turn read AND the live view's polls) answers from here.
type FightCache<T> = Mutex<Option<((i64, i64), Vec<T>)>>;

/// One game's setup reads ([`GameLink::memory`]).
#[derive(Default)]
struct SetupReads {
    modifiers: FightCache<SlotModifiersView>,
    builds: FightCache<SlotBuildView>,
    leader: FightCache<LeaderShareView>,
    enemy: FightCache<(i64, i64)>,
}

/// `read`, once per fight. `keep`: whether an answer is the fight's answer
/// (a stage tuned the ordinary way has no modifiers, so an empty one can
/// be), rather than a read made too early or one that failed.
async fn once_per_fight<T: Clone>(
    cache: &FightCache<T>,
    fight: (i64, i64),
    keep: impl FnOnce(&[T]) -> bool,
    read: impl std::future::Future<Output = Vec<T>>,
) -> Vec<T> {
    if let Some((key, got)) = cache.lock().unwrap().as_ref() {
        if *key == fight {
            return got.clone();
        }
    }
    let got = read.await;
    if keep(&got) {
        *cache.lock().unwrap() = Some((fight, got.clone()));
    }
    got
}

/// Every champion's `Leader` bonus pair in ONE request: the flat block and
/// the percent block, both teams. Best-effort, like the rest of the setup.
async fn read_leader(
    link: &GameLink,
    b: &gamelink::surface::Battle,
    player_first: bool,
) -> Vec<LeaderShareView> {
    let heroes: Vec<String> = b
        .state
        .teams
        .iter()
        .map(|team| format!("{}/{team}/{}", b.state_path, b.state.heroes_field))
        .collect();
    let block = |suffix: &str| {
        heroes
            .iter()
            .map(|h| format!("{h}/#*/{}/{}{suffix}", b.hero.bonuses, b.bonus_leader_source))
            .collect::<Vec<_>>()
    };
    let fields: Vec<&str> = b.stat_fields.iter().map(String::as_str).collect();
    let ops = vec![
        BatchOp::inspect_many_fields(&b.dialog, &block(&b.bonus_suffixes.flat), &fields),
        BatchOp::inspect_many_fields(&b.dialog, &block(&b.bonus_suffixes.percent), &fields),
    ];
    let Ok(replies) = link.batch(&ops).await else {
        return Vec::new();
    };
    let got: HashMap<String, Value> =
        replies.into_iter().flat_map(gamelink::take_results).collect();
    leader_from(&got, &heroes, player_first, b)
}

/// The leader shares out of a batch's answers. Pure, so a test pins it.
fn leader_from(
    got: &HashMap<String, Value>,
    heroes: &[String],
    player_first: bool,
    b: &gamelink::surface::Battle,
) -> Vec<LeaderShareView> {
    let mut out = Vec::new();
    for (ti, list) in heroes.iter().enumerate() {
        for slot in 0..LIST_SANITY_CAP {
            let at = |suffix: &str| {
                format!("{list}/#{slot}/{}/{}{suffix}", b.hero.bonuses, b.bonus_leader_source)
            };
            let (flat, percent) =
                (got.get(&at(&b.bonus_suffixes.flat)), got.get(&at(&b.bonus_suffixes.percent)));
            if flat.is_none() && percent.is_none() {
                break;
            }
            let read = |d: Option<&Value>| -> BTreeMap<String, f64> {
                d.map(|d| {
                    b.stat_fields
                        .iter()
                        .map(|f| (f.clone(), field_i64(d, f) as f64 / b.fixed_scale))
                        .filter(|(_, v)| *v != 0.0)
                        .collect()
                })
                .unwrap_or_default()
            };
            out.push(LeaderShareView {
                // FirstTeam (index 0) is the player's iff IsPlayerTeamFirst.
                ally: (ti == 0) == player_first,
                slot,
                flat: read(flat),
                percent: read(percent),
            });
        }
    }
    out
}

/// The setup's slot lists, one per team, in the state's team order.
fn build_team_paths(b: &gamelink::surface::Battle) -> Vec<String> {
    let s = &b.setup;
    s.build.teams.iter().map(|t| format!("{}/{}/{}", s.path, t, s.slots_field)).collect()
}

/// Both teams' builds in ONE request: each slot's champion, its awakening,
/// blessing and relic, its pieces and its masteries. Best-effort like the rest of the setup — nothing here may
/// sink a snapshot.
async fn read_builds(
    link: &GameLink,
    b: &gamelink::surface::Battle,
    player_first: bool,
) -> Vec<SlotBuildView> {
    let (s, f) = (&b.setup, &b.setup.build);
    let teams = build_team_paths(b);
    let slots: Vec<String> = teams.iter().map(|t| format!("{t}/#*")).collect();
    let ops = vec![
        BatchOp::inspect_many_fields(
            &b.dialog,
            &slots,
            &[&s.slot_hero_type_id, &f.inventory_hero_id, &f.ascend_grade],
        ),
        BatchOp::inspect_many_fields(
            &b.dialog,
            &slots.iter().map(|p| format!("{p}/{}", f.blessing)).collect::<Vec<_>>(),
            &[&f.blessing_id],
        ),
        BatchOp::inspect_many_fields(
            &b.dialog,
            &slots.iter().map(|p| format!("{p}/{}", f.relic)).collect::<Vec<_>>(),
            &[&f.relic_type, &f.relic_rank, &f.relic_level],
        ),
        BatchOp::inspect_many_fields(
            &b.dialog,
            &slots.iter().map(|p| format!("{p}/{}/#*", f.pieces)).collect::<Vec<_>>(),
            &[&f.piece_slot, &f.piece_set, &f.piece_rank, &f.piece_rarity, &f.piece_ascend],
        ),
        // A List<int>: its elements come back as the dump's own `values`,
        // so the list is asked for whole and never indexed.
        BatchOp::inspect_many_fields(
            &b.dialog,
            &slots.iter().map(|p| format!("{p}/{}", f.masteries)).collect::<Vec<_>>(),
            &[crate::dump::SIZE],
        ),
    ];
    let Ok(replies) = link.batch(&ops).await else {
        return Vec::new();
    };
    let got: HashMap<String, Value> =
        replies.into_iter().flat_map(gamelink::take_results).collect();
    builds_from(&got, &teams, player_first, b)
}

/// The builds out of a batch's answers, keyed by concrete path. Pure, so the
/// shape is pinned by a test without a game.
fn builds_from(
    got: &HashMap<String, Value>,
    teams: &[String],
    player_first: bool,
    b: &gamelink::surface::Battle,
) -> Vec<SlotBuildView> {
    let (s, f) = (&b.setup, &b.setup.build);
    let mut out = Vec::new();
    for (ti, team) in teams.iter().enumerate() {
        for slot in 0..answered(got, team, LIST_SANITY_CAP) {
            let slot_path = format!("{team}/#{slot}");
            let Some(hero) = got.get(&slot_path).filter(|d| has_fields(d)) else { continue };
            let type_id = field_i32(hero, &s.slot_hero_type_id);
            if type_id == 0 {
                continue;
            }
            let pieces_path = format!("{slot_path}/{}", f.pieces);
            let pieces = (0..answered(got, &pieces_path, LIST_SANITY_CAP))
                .filter_map(|i| got.get(&format!("{pieces_path}/#{i}")).filter(|d| has_fields(d)))
                .map(|p| PieceView {
                    slot: field_i32(p, &f.piece_slot),
                    set: field_i32(p, &f.piece_set),
                    rank: field_i32(p, &f.piece_rank),
                    rarity: field_i32(p, &f.piece_rarity),
                    ascend: nullable_num(p, &f.piece_ascend).map_or(0, |v| v as i64),
                })
                .collect();
            let masteries = got
                .get(&format!("{slot_path}/{}", f.masteries))
                .map(dump::int_values)
                .unwrap_or_default();
            out.push(SlotBuildView {
                // FirstTeam (index 0) is the player's iff IsPlayerTeamFirst —
                // the same rule the state's teams follow.
                ally: (ti == 0) == player_first,
                type_id,
                inventory_hero_id: field_i32(hero, &f.inventory_hero_id),
                pieces,
                masteries,
                ascend_grade: nullable_num(hero, &f.ascend_grade).map(|v| v as i64),
                blessing: got
                    .get(&format!("{slot_path}/{}", f.blessing))
                    .filter(|d| has_fields(d))
                    .map_or(0, |d| field_i32(d, &f.blessing_id)),
                relic: got
                    .get(&format!("{slot_path}/{}", f.relic))
                    .filter(|d| has_fields(d))
                    .map(|d| RelicView {
                        type_id: field_i32(d, &f.relic_type),
                        rank: field_i32(d, &f.relic_rank),
                        level: field_i32(d, &f.relic_level),
                    })
                    .filter(|r| r.type_id != 0),
            });
        }
    }
    out
}

/// The enemy team's server-baked per-slot tuning, in slot order.
///
/// Best-effort like the rest of the setup read: a stage tuned the ordinary way
/// simply has none (every `ModifiersSetup` is null), which is indistinguishable
/// here from an unreadable one and equally harmless — the corpus already
/// carries those stages' rows. Slots whose blocks are all-zero are dropped, so
/// "non-empty" means the server really did tune this fight.
async fn read_enemy_modifiers(
    link: &GameLink,
    b: &gamelink::surface::Battle,
) -> Vec<SlotModifiersView> {
    let s = &b.setup;
    let m = &s.slot_modifiers;
    let slots_path = format!("{}/{}/{}", s.path, s.team_path, s.slots_field);
    let Ok(list) = link.context_inspect_quiet(&b.dialog, Some(&slots_path)).await else {
        return Vec::new();
    };
    let size = list_len(&list);

    let mut out = Vec::new();
    for slot in 0..size as usize {
        let slot_path = format!("{}/#{}", slots_path, slot);
        // The champion in the slot, so a capture can be matched to a line-up.
        // A setup slot names it differently from the live hero — see the SSOT.
        let type_id = match link.context_inspect_quiet(&b.dialog, Some(&slot_path)).await {
            Ok(d) => field_i32(&d, &s.slot_hero_type_id),
            Err(_) => continue,
        };
        let mods_path = format!("{}/{}", slot_path, m.path);
        // Read both halves; a null `ModifiersSetup` fails here, which is the
        // ordinary-stage case and not worth reporting.
        let block = |field: &str| {
            let path = format!("{}/{}", mods_path, field);
            async move {
                let mut out = BTreeMap::new();
                if let Ok(d) = link.context_inspect_quiet(&b.dialog, Some(&path)).await {
                    for name in &b.stat_fields {
                        out.insert(name.clone(), field_i64(&d, name) as f64 / b.fixed_scale);
                    }
                }
                out
            }
        };
        let percent = block(&m.percent).await;
        let flat = block(&m.flat).await;
        // An all-zero slot tunes nothing — carrying it would make an untuned
        // stage look captured.
        if percent.values().chain(flat.values()).all(|v| *v == 0.0) {
            continue;
        }
        out.push(SlotModifiersView { slot, type_id, percent, flat });
    }
    out
}

/// Reads a snapshot of the current battle, or `in_battle: false` if none.
pub async fn read(link: &GameLink) -> LinkResult<BattleSnapshot> {
    let b = &surface().battle;
    read_at(link, &b.dialog, &b.state_path, true).await
}

/// The same read off ANY root that holds a battle state — the live HUD, or
/// a shadow's held context (`battle_shadow::snapshot`), whose units a roll-out that crosses into the next wave has to
/// name. `with_setup` reads the LIVE setup (seed, stage, tuning), which a
/// shadow shares with the fight it mirrors and need not read again.
pub async fn read_at(
    link: &GameLink,
    dialog: &str,
    state_path: &str,
    with_setup: bool,
) -> LinkResult<BattleSnapshot> {
    Ok(read_at_with(link, dialog, state_path, with_setup, false, Vec::new()).await?.0)
}

/// [`read_at`] with `lead` run at the front of its one request, and their
/// answers handed back — a caller with a read of its own due at the same
/// moment (a piped move's payloads, `battle_shadow::snapshot_piped`) spends
/// no request of its own on it. With a lead, a failed request is an error,
/// never "not in battle": the lead's answers would be lost without a word.
///
/// `slim` leaves out the stat blocks and each effect's protection: the
/// board a search decides a move on (who is up, the kits and cooldowns,
/// who is down) and nothing else — its units' stats read zero (the whole board was the dearest part of a tried cast).
pub async fn read_at_with(
    link: &GameLink,
    dialog: &str,
    state_path: &str,
    with_setup: bool,
    slim: bool,
    lead: Vec<BatchOp>,
) -> LinkResult<(BattleSnapshot, Vec<Value>)> {
    // THE WHOLE BOARD IN ONE HOP. A snapshot was five requests — the state,
    // who is up, both list sizes, then two waves chunked under the GET
    // request line — each answering with WHOLE objects, method lists and
    // all. Measured on a shadow (examples/shadow_cost.rs), that read was 80 %
    // of a play-ahead played by the plan. `#*` answers every element of a
    // list under its concrete path, so nothing here waits on a size read
    // first; the body is a POST, so nothing is chunked; and every op names
    // the fields its reader takes, so nothing else is walked or sent.
    let n_lead = lead.len();
    let mut ops = lead;
    ops.extend(board_ops(dialog, state_path, if slim { BoardRead::Slim } else { BoardRead::Full }));
    let replies = match link.batch(&ops).await {
        Ok(r) => r,
        Err(e) if n_lead > 0 => return Err(e),
        // No game, or no bridge: "not in battle", as a failed read always was.
        Err(_) => return Ok((BattleSnapshot::not_in_battle(), Vec::new())),
    };
    let mut replies = replies.into_iter();
    let lead: Vec<Value> = replies.by_ref().take(n_lead).collect();
    let read = if slim { BoardRead::Slim } else { BoardRead::Full };
    let snap = board_from(link, dialog, state_path, with_setup, read, replies.collect()).await;
    Ok((snap, lead))
}

/// The ops of one board read ([`read_at_with`]), for a caller that sends
/// them inside a request of its own (`battle_shadow::try_many`); their
/// replies go to [`board_from`].
///
/// `lean` (implies `slim`): only what a battle's NEXT
/// move is decided and judged on — who is up, each unit's HP, damage taken,
/// turn meter, turn count and flags, each skill's id, cooldowns and blocked
/// flag, the kit's ids, each effect's kind and turns left. Not what is the
/// same on every board of one fight (a unit's level, grade, ascension,
/// relic, blessing, empower; a skill's level, rank, priority) nor an
/// effect's producer, shield and counters: the board after every try of a
/// search is read, and those fields were most of its size. A lean unit
/// reads 0 for what it left out.
pub fn board_ops(dialog: &str, state_path: &str, read: BoardRead) -> Vec<BatchOp> {
    let b = &surface().battle;
    BoardPaths::new(state_path, b).ops(dialog, b, read)
}

/// How much of a board is read ([`board_ops`]).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BoardRead {
    /// Everything, stats and effect protections included.
    Full,
    /// No stats (a plan's own reads).
    Slim,
    /// What a NEXT move is decided and judged on (`board_ops`).
    Lean,
    /// What a line's END is judged on and no more:
    /// who is up, each unit's HP, damage taken, turn meter, turn count and
    /// flags — no skills, kit or effects. The damage search's deepest tries
    /// read this: nothing is cast after them, so only the battle's clocks
    /// and who still stands are asked of their board. A clock unit has no
    /// skills or effects, and keeps the kit the cache knew.
    Clock,
    /// No board at all: the caller already holds this very board (a move
    /// played again on the same dice, `battle_shadow::try_many`'s leading
    /// move). [`board_from`] answers "not in battle" off no replies.
    Skip,
}

/// The board off the replies to [`board_ops`].
pub async fn board_from(
    link: &GameLink,
    dialog: &str,
    state_path: &str,
    with_setup: bool,
    read: BoardRead,
    replies: Vec<Value>,
) -> BattleSnapshot {
    let b = &surface().battle;
    let mut replies = replies.into_iter();
    // Reach BattleState. If the BattleHUD isn't open (no battle) this errors —
    // report "not in battle" rather than surfacing it.
    let state = match replies.next() {
        Some(v) if has_fields(&v) => v,
        _ => return BattleSnapshot::not_in_battle(),
    };
    if field_bool(&state, &b.state.battle_finished) {
        // Torn-down engine state after the fight — see BattleSnapshot docs.
        return BattleSnapshot::not_in_battle();
    }

    let player_first = field_bool(&state, &b.state.is_player_team_first);
    // The engine's own "whose turn is it" (a BattleHero ref → its <Id> +
    // owner). Id 0 is valid; −1 marks "could not resolve".
    let (active_hero_id, active_hero_owner_id) = match replies.next() {
        Some(d) if has_fields(&d) => (field_i32(&d, &b.hero.id), field_i64(&d, &b.hero.owner_id)),
        _ => (-1, 0),
    };
    // Every list op's answers, under their concrete paths, in one map.
    let got: HashMap<String, Value> = replies.flat_map(gamelink::take_results).collect();

    ensure_effect_meta(link).await;
    ensure_skill_names(link).await;
    ensure_hero_names(link).await;
    let setup = if with_setup {
        read_setup(link, player_first, field_i32(&state, &b.state.current_turn) > 0).await
    } else {
        None
    };
    let mut teams = Vec::new();

    let mut slots: Vec<(usize, usize, UnitPaths)> = Vec::new();
    for (ti, team) in b.state.teams.iter().enumerate() {
        let heroes_path = format!("{}/{}/{}", state_path, team, b.state.heroes_field);
        // A list the wildcard answered nothing for is an empty team, exactly
        // as a failed size read was before.
        for slot in 0..answered(&got, &heroes_path, LIST_SANITY_CAP) {
            slots.push((ti, slot, UnitPaths::new(&format!("{heroes_path}/#{slot}"), b)));
        }
    }
    let plans: Vec<Option<UnitPlan>> =
        slots.iter().map(|(_, _, p)| UnitPlan::new(p, &got, b)).collect();

    let mut by_team: Vec<Vec<UnitView>> = b.state.teams.iter().map(|_| Vec::new()).collect();
    for ((ti, slot, paths), plan) in slots.iter().zip(plans) {
        let Some(plan) = plan else { continue };
        let unit = assemble_unit(link, dialog, paths, &plan, *slot, &got, b, read).await;
        by_team[*ti].push(unit);
    }

    for (ti, units) in by_team.into_iter().enumerate() {
        teams.push(TeamView {
            index: ti,
            // FirstTeam (index 0) is the player's team iff IsPlayerTeamFirst.
            is_player: (ti == 0) == player_first,
            units,
        });
    }

    BattleSnapshot {
        in_battle: true,
        current_round: field_i32(&state, &b.state.current_round),
        current_turn: field_i32(&state, &b.state.current_turn),
        active_hero_id,
        active_hero_owner_id,
        setup,
        teams,
    }
}

/// How many elements of `list` the wildcard answered: the list ends where
/// `#i` stops being a key. `cap` guards against a torn read, high enough
/// that no real champion or buff stack reaches it.
fn answered(got: &HashMap<String, Value>, list: &str, cap: usize) -> usize {
    (0..cap).take_while(|i| got.contains_key(&format!("{list}/#{i}"))).count()
}

/// The board's one request: every path of a snapshot, with `#*` where a
/// list's elements are wanted, and per op the fields its reader takes.
struct BoardPaths {
    state: String,
    /// `<state>/<team>/<heroes>/#*`, one per team.
    heroes: Vec<String>,
}

impl BoardPaths {
    fn new(state_path: &str, b: &gamelink::surface::Battle) -> Self {
        Self {
            state: state_path.to_owned(),
            heroes: b
                .state
                .teams
                .iter()
                .map(|team| format!("{state_path}/{team}/{}/#*", b.state.heroes_field))
                .collect(),
        }
    }

    /// The ops, in the order `read_at` takes their replies: the state, who
    /// is up, then the lists — every unit of both teams (a `UnitPaths` of
    /// the wildcard slot names what hangs off one).
    fn ops(&self, dialog: &str, b: &gamelink::surface::Battle, read: BoardRead) -> Vec<BatchOp> {
        if read == BoardRead::Skip {
            return Vec::new();
        }
        let slim = read != BoardRead::Full;
        let lean = matches!(read, BoardRead::Lean | BoardRead::Clock);
        let clock = read == BoardRead::Clock;
        let of = |pick: fn(&UnitPaths) -> &String| -> Vec<String> {
            self.heroes.iter().map(|h| pick(&UnitPaths::new(h, b)).clone()).collect()
        };
        let elements = |pick: fn(&UnitPaths) -> &String| -> Vec<String> {
            of(pick).into_iter().map(|l| format!("{l}/#*")).collect()
        };
        let (h, st, sk, ef) = (&b.hero, &b.state, &b.skill, &b.effect);
        let stat_blocks =
            [of(|p| &p.stats), of(|p| &p.base), of(|p| &p.pure), of(|p| &p.destroyed)].concat();
        fn all(fields: &[String]) -> Vec<&str> {
            fields.iter().map(String::as_str).collect()
        }
        // A lean read's fields (see `board_ops`); a full or slim one's.
        let heroes: Vec<&str> = if lean {
            vec![
                &h.type_id,
                &h.id,
                &h.owner_id,
                &h.health,
                &h.damage_taken,
                &h.destroyed_health,
                &h.stamina,
                &h.turn_count,
            ]
        } else {
            vec![
                &h.type_id,
                &h.id,
                &h.owner_id,
                &h.level,
                &h.grade,
                &h.ascension,
                &h.health,
                &h.damage_taken,
                &h.destroyed_health,
                &h.stamina,
                &h.turn_count,
                &h.inventory_hero_id,
                &h.relic_type,
                &h.empower_level,
                &h.blessing_id,
            ]
        };
        let skills: Vec<&str> = if lean {
            vec![&sk.type_id, &sk.is_hero_skill, &sk.cooldown, &sk.max_cooldown, &sk.disabled]
        } else {
            vec![
                &sk.type_id,
                &sk.is_hero_skill,
                &sk.cooldown,
                &sk.max_cooldown,
                &sk.level,
                &sk.rank,
                &sk.priority,
                &sk.is_starter,
                &sk.disabled,
                &sk.is_hidden_secret_skill,
            ]
        };
        let effects: Vec<&str> = if lean {
            vec![&ef.type_id, &ef.turn_left]
        } else {
            vec![
                &ef.type_id,
                &ef.turn_left,
                &ef.lifetime,
                &ef.producer_id,
                &ef.skill_type_id,
                &ef.shield_value,
                &ef.ignore_def_value,
                &ef.counter,
                &ef.initial_counter,
            ]
        };
        let mut ops = vec![
            BatchOp::inspect_fields(
                dialog,
                Some(&self.state),
                &[
                    &st.battle_finished,
                    &st.is_player_team_first,
                    &st.current_round,
                    &st.current_turn,
                ],
            ),
            BatchOp::inspect_fields(
                dialog,
                Some(&format!("{}/{}", self.state, st.active_hero)),
                &[&h.id, &h.owner_id],
            ),
            BatchOp::inspect_many_fields(dialog, &self.heroes, &heroes),
            BatchOp::inspect_many_fields(dialog, &of(|p| &p.hero_state), &all(&b.hero_state.flags)),
        ];
        // A clock board reads no lists a next move is decided on.
        if !clock {
            ops.push(BatchOp::inspect_many_fields(dialog, &elements(|p| &p.skills), &skills));
            ops.push(BatchOp::inspect_many_fields(dialog, &elements(|p| &p.kit), &[&sk.type_id]));
            ops.push(BatchOp::inspect_many_fields(dialog, &elements(|p| &p.effects), &effects));
        }
        if !slim {
            ops.push(BatchOp::inspect_many_fields(dialog, &stat_blocks, &all(&b.stat_fields)));
            // Each effect's protection: an object only on a protected one,
            // "resolved to null" on the rest (SSOT `_protectionComment`).
            ops.push(BatchOp::inspect_many_fields(
                dialog,
                &elements(|p| &p.effects)
                    .into_iter()
                    .map(|e| format!("{e}/{}", ef.protection))
                    .collect::<Vec<_>>(),
                &[&ef.protection_mode, &ef.protection_chance],
            ));
            ops.push(BatchOp::inspect_many_cells(dialog, &of(|p| &p.counters), dump::SIZE));
        }
        ops
    }
}

/// The paths of ONE unit — everything that hangs off a hero. Built off a
/// concrete slot to read the answers, and off the wildcard slot to ask.
struct UnitPaths {
    hero: String,
    stats: String,
    base: String,
    pure: String,
    destroyed: String,
    counters: String,
    skills: String,
    kit: String,
    hero_state: String,
    effects: String,
}

impl UnitPaths {
    fn new(hero_path: &str, b: &gamelink::surface::Battle) -> Self {
        let hero_state = format!("{}/{}", hero_path, b.hero.hero_state);
        Self {
            stats: format!("{}/{}", hero_path, b.hero.stats),
            base: format!("{}/{}", hero_path, b.hero.stats_base),
            pure: format!("{}/{}", hero_path, b.hero.stats_pure),
            destroyed: format!("{}/{}", hero_path, b.hero.destroyed_stats),
            counters: format!("{}/{}", hero_path, b.hero.counters),
            skills: format!("{}/{}", hero_path, b.hero.skills),
            kit: format!("{}/{}", hero_path, b.hero.kit_skills),
            effects: format!("{}/{}", hero_state, b.hero_state.applied_effects),
            hero_state,
            hero: hero_path.to_string(),
        }
    }
}

/// What the board's answers establish about one unit: it resolved, and how
/// many elements each of its lists was answered with. A slot whose hero does
/// not resolve yields `None` and is not a unit — exactly as a failed read was
/// before batching.
struct UnitPlan {
    hero: Value,
    type_id: i64,
    unit_id: i64,
    n_skills: usize,
    n_kit: usize,
    n_effects: usize,
    /// The cached kit for this (instance, type), when there is one.
    kit_hit: Option<Vec<i64>>,
}

/// The ceiling on any one list of a snapshot (`answered`). A side's hero list
/// is the long one: a Hydra's regrown heads run it past sixty.
const LIST_SANITY_CAP: usize = 256;

impl UnitPlan {
    fn new(
        p: &UnitPaths,
        got: &HashMap<String, Value>,
        b: &gamelink::surface::Battle,
    ) -> Option<Self> {
        // The hero itself is the one read a unit cannot do without.
        let hero = got.get(&p.hero).filter(|v| has_fields(v))?.clone();
        let type_id = field_i32(&hero, &b.hero.type_id);
        let unit_id = field_i32(&hero, &b.hero.id);
        // A cached kit is not read again — `assemble_unit` checks it against
        // this snapshot's skill list and drops it once a metamorph swaps it.
        let kit_hit = kit_cache().lock().unwrap().get(&(unit_id, type_id)).cloned();
        Some(Self {
            n_skills: answered(got, &p.skills, LIST_SANITY_CAP),
            n_kit: if kit_hit.is_some() { 0 } else { answered(got, &p.kit, 16) },
            n_effects: answered(got, &p.effects, LIST_SANITY_CAP),
            kit_hit,
            hero,
            type_id,
            unit_id,
        })
    }
}

async fn assemble_unit(
    link: &GameLink,
    dialog: &str,
    p: &UnitPaths,
    plan: &UnitPlan,
    slot: usize,
    got: &HashMap<String, Value>,
    b: &gamelink::surface::Battle,
    read: BoardRead,
) -> UnitView {
    let scale = b.fixed_scale;
    let hero = &plan.hero;
    let type_id = plan.type_id;
    let type_path = format!("{}/{}", p.hero, b.hero.type_ref);
    // Localized static map first (/hero-names); the walker's baked
    // `DefaultValue` reads are placeholder-prone and only a fallback.
    let (map_name, map_short) =
        hero_names().lock().unwrap().get(&type_id).cloned().unwrap_or((None, None));
    let name = match map_name {
        Some(n) => Some(n),
        None => resolve_name(link, dialog, &type_path, &b.name_path, &format!("h{type_id}")).await,
    };
    // The game's explicit short name (`HeroType.ShortName`) — for cards/video.
    let short_name = match map_short {
        Some(n) => Some(n),
        None => {
            resolve_name(link, dialog, &type_path, &b.short_name_path, &format!("hs{type_id}"))
                .await
        }
    };

    // Stat blocks (references; their fields are Fixed structs). `stats` is the
    // engine's assembled current block, `base_stats` the pre-bonus BaseStats.
    // All three came back in wave 1; an unresolved block yields the same empty
    // map a failed read did before.
    let stat_block = |path: &str| {
        let mut out = BTreeMap::new();
        if let Some(sd) = got.get(path) {
            for name in &b.stat_fields {
                out.insert(name.clone(), field_i64(sd, name) as f64 / scale);
            }
        }
        out
    };
    let stats = stat_block(&p.stats);
    let base_stats = stat_block(&p.base);
    let pure_base_stats = stat_block(&p.pure);
    // Null = nothing destroyed, nothing counted: an answer, unlike no answer.
    let destroyed_stats = got
        .get(&p.destroyed)
        .map(|_| stat_block(&p.destroyed).into_iter().filter(|(_, v)| *v != 0.0).collect());
    let counters = got.get(&p.counters).map(|d| counters_from(d, b));

    // Skills + cooldowns — and, in list order, the ones the engine flags as
    // the champion's OWN (SSOT `battle.skill.isHeroSkill`): the kit as the
    // engine knows it, for a unit whose kit cache is empty (below).
    let mut skills = Vec::new();
    let mut flagged_kit = Vec::new();
    for i in 0..plan.n_skills {
        let sp = format!("{}/#{}", p.skills, i);
        if let Some(sk) = got.get(&sp) {
            let stid = field_i32(sk, &b.skill.type_id);
            if field_bool(sk, &b.skill.is_hero_skill) {
                flagged_kit.push(stid);
            }
            // Prefer the complete static skill-name map; fall back to a
            // per-skill read only if the map is unavailable. Bind the lookup
            // first so the mutex guard drops before any await.
            let cached = skill_names().lock().unwrap().get(&stid).cloned();
            let sname = match cached {
                Some(n) => Some(n),
                None => {
                    resolve_name(
                        link,
                        dialog,
                        &format!("{}/{}", sp, b.skill.type_ref),
                        &b.name_path,
                        &format!("s{stid}"),
                    )
                    .await
                }
            };
            skills.push(SkillView {
                name: sname,
                type_id: stid,
                cooldown: field_i32(sk, &b.skill.cooldown),
                max_cooldown: field_i32(sk, &b.skill.max_cooldown),
                level: field_i32(sk, &b.skill.level),
                rank: field_i32(sk, &b.skill.rank),
                priority: field_i32(sk, &b.skill.priority),
                is_starter: field_bool(sk, &b.skill.is_starter),
                // A secret skill the game has not unlocked yet is as blocked
                // as a disabled one: not on the bar, not castable (SSOT
                // `battle.skill._isHiddenSecretSkillComment`).
                disabled: field_bool(sk, &b.skill.disabled)
                    || field_bool(sk, &b.skill.is_hidden_secret_skill),
            });
        }
    }

    // Exact kit membership: the engine's `_heroSkills` list holds ONLY the
    // kit (verified live — 5 entries for a 5-skill champion vs the 25+ mixed
    // `Skills` list). Cached per (instance id, type id) — but a METAMORPH
    // swaps the kit under the SAME type id (Androc stays 8576 in both forms,
    // live), so a hit stands only while `Skills`, read every
    // snapshot, still holds it. A stale one pinned his first form's kit,
    // which his second form's skill list no longer holds: the plan saw an
    // empty kit and called every skill "not in this form".
    let unit_id = plan.unit_id;
    let kit_skill_ids = match plan.kit_hit.clone() {
        // The lookup happened before wave 2 (which is why its elements were
        // only requested on a miss); reuse that answer rather than asking the
        // cache twice.
        // A clock board read no skills to hold it against: the cache stands.
        Some(ids) if read == BoardRead::Clock || kit_still_holds(&ids, &skills) => ids,
        // Stale: this snapshot did not request `_heroSkills` (it trusted the
        // hit), so the engine's own flag stands in; the next one re-reads.
        Some(_) => {
            kit_cache().lock().unwrap().remove(&(unit_id, type_id));
            flagged_kit
        }
        None => {
            let mut ids = Vec::new();
            for i in 0..plan.n_kit {
                if let Some(sk) = got.get(&format!("{}/#{}", p.kit, i)) {
                    ids.push(field_i32(sk, &b.skill.type_id));
                }
            }
            // `_heroSkills` is a CLIENT cache: null on a unit that has not
            // acted yet, and on every unit of a pure-engine shadow (a regrown
            // Hydra head, the next wave). The engine's own flag on the full
            // skill list says the same thing, in the same order.
            if ids.is_empty() {
                ids = flagged_kit;
            }
            // A failed/absent read must NOT be cached: an empty entry would
            // pin the unit to the id-arithmetic fallback for the whole fight.
            // Leave it uncached so the next snapshot retries.
            if !ids.is_empty() {
                kit_cache().lock().unwrap().insert((unit_id, type_id), ids.clone());
            }
            ids
        }
    };

    // Status flags + active effects (both on _heroState) — the state came back
    // in wave 1, its effect elements in wave 2.
    let (mut status, mut effects) = (Vec::new(), Vec::new());
    if let Some(hs) = got.get(&p.hero_state) {
        for flag in &b.hero_state.flags {
            if field_bool(hs, flag) {
                status.push(flag.clone());
            }
        }
        for i in 0..plan.n_effects {
            let ep = format!("{}/#{}", p.effects, i);
            if let Some(e) = got.get(&ep) {
                let etid = field_i32(e, &b.effect.type_id);
                let meta = effect_meta().lock().unwrap().get(&etid).cloned();
                let (ekind, ename, ecat, eicon) = match meta {
                    Some(m) => (Some(m.key), Some(m.label), Some(m.category), Some(m.icon)),
                    None => (None, None, None, None),
                };
                effects.push(EffectView {
                    name: ename,
                    kind: ekind,
                    icon: eicon,
                    category: ecat,
                    type_id: etid,
                    turn_left: field_i32(e, &b.effect.turn_left),
                    lifetime: field_i32(e, &b.effect.lifetime),
                    producer_id: field_i32(e, &b.effect.producer_id),
                    skill_type_id: field_i32(e, &b.effect.skill_type_id),
                    shield_value: nullable_num(e, &b.effect.shield_value),
                    ignore_def_value: nullable_num(e, &b.effect.ignore_def_value),
                    counter: nullable_num(e, &b.effect.counter).map(|v| v as i64),
                    initial_counter: nullable_num(e, &b.effect.initial_counter).map(|v| v as i64),
                    protection: EffectProtection::read(
                        got.get(&format!("{ep}/{}", b.effect.protection)),
                    ),
                });
            }
        }
    }

    fold_active_skills_blocked(&mut skills, &kit_skill_ids, &status);

    UnitView {
        slot,
        id: unit_id,
        name,
        short_name,
        type_id,
        level: field_i32(hero, &b.hero.level),
        grade: field_i32(hero, &b.hero.grade),
        ascension: field_i32(hero, &b.hero.ascension),
        owner_id: field_i32(hero, &b.hero.owner_id),
        hp: field_i64(hero, &b.hero.health) as f64 / scale,
        damage_taken: field_i64(hero, &b.hero.damage_taken) as f64 / scale,
        destroyed_hp: field_i64(hero, &b.hero.destroyed_health) as f64 / scale,
        turn_meter: field_i64(hero, &b.hero.stamina) as f64 / scale,
        turn_count: field_i32(hero, &b.hero.turn_count),
        stats,
        base_stats,
        pure_base_stats,
        skills,
        status,
        effects,
        inventory_hero_id: field_i32(hero, &b.hero.inventory_hero_id),
        relic_type: field_i32(hero, &b.hero.relic_type),
        empower_level: field_i32(hero, &b.hero.empower_level),
        blessing_id: nullable_num(hero, &b.hero.blessing_id).map_or(0, |v| v as i64),
        counters,
        destroyed_stats,
        skill_counters: None,
        lost_stats: None,
        grown_stats: None,
        kit_skill_ids,
    }
}

/// A counter of one skill, on the unit that carries it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SkillCounter {
    pub skill_type_id: i64,
    pub value: f64,
    pub limit: f64,
    /// Something happens at the limit; false = it stops there.
    pub fires: bool,
}

/// A stat of which a part is destroyed until the round ends.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LostStat {
    pub stat: String,
    pub points: f64,
    /// Share of the base stat, in percent; None where the base is 0.
    pub percent: Option<f64>,
    /// The other side's skills that can destroy this stat.
    pub sources: Vec<LossSource>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LossSource {
    pub owner_id: i64,
    pub id: i64,
    pub skill_type_id: i64,
    /// The total at which this skill stops adding: a share of the base stat,
    /// or points when `flat`. None = its rule asks something not known here.
    pub limit: Option<f64>,
    pub flat: bool,
}

/// A stat her own counters have raised, for the rest of the fight.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GrownStat {
    pub stat: String,
    pub points: f64,
    /// Share of the base stat, in percent; None where the base is 0.
    pub percent: Option<f64>,
    /// Her skills that raise this stat by a counter, at 0 counts too.
    pub sources: Vec<GrowSource>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GrowSource {
    pub skill_type_id: i64,
    /// The counter's value now, and the value it stops at (None = no limit
    /// of its own known).
    pub value: f64,
    pub limit: Option<f64>,
    /// What one count adds and the most this skill adds: a share of the
    /// base stat, or points when `flat`. `ceiling` None = only the limit.
    pub per: f64,
    pub ceiling: Option<f64>,
    pub flat: bool,
}

/// A unit's `Counters` dictionary (cells decoded): counter id -> value.
fn counters_from(dump: &Value, b: &gamelink::surface::Battle) -> BTreeMap<i64, f64> {
    dump.pointer("/dict/entries")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|e| {
            let id = e.get("key")?.get(&b.dict_cell_value)?.as_i64()?;
            Some((id, e.get("value")?.as_i64()? as f64 / b.fixed_scale))
        })
        .collect()
}

/// Block Active Skills lets only the first skill be cast, and the engine says
/// so on the HERO alone (SSOT `battle.heroState._activeSkillsBlockedComment`):
/// every skill's own disabled flag stays off while the HUD marks every other
/// active blocked. Folded in here, where the unit is read, so every reader —
/// the UI's kit, the plan, agent tools, the recorder — agrees with the bar.
/// Needs the exact kit order; an unknown kit folds nothing.
fn fold_active_skills_blocked(skills: &mut [SkillView], kit: &[i64], status: &[String]) {
    let s = surface();
    if !status.contains(&s.battle.hero_state.active_skills_blocked_flag) {
        return;
    }
    let passive = &s.static_data.localization.passive_marker;
    for id in kit.iter().skip(1) {
        if let Some(sk) = skills.iter_mut().find(|sk| sk.type_id == *id) {
            if !sk.name.as_deref().is_some_and(|n| n.trim_end().ends_with(passive.as_str())) {
                sk.disabled = true;
            }
        }
    }
}

/// Whether a cached kit still belongs to the unit: every id of it is in the
/// skill list read off THIS board. An unread list (empty) judges nothing.
fn kit_still_holds(kit: &[i64], skills: &[SkillView]) -> bool {
    skills.is_empty() || kit.iter().all(|id| skills.iter().any(|s| s.type_id == *id))
}

impl UnitView {
    /// The place of a skill in the unit's skill LIST on the board this view
    /// was read off — `skills` keeps the list's order, so it is the index a
    /// walker path takes (`battle_shadow::apply_input`).
    pub fn skill_index(&self, skill_type_id: i64) -> Option<usize> {
        self.skills.iter().position(|s| s.type_id == skill_type_id)
    }
}

/// One recorded action (a `BattleCommand`'s `SkillCommand`): who cast which
/// skill on whom. `producer`/`target` are `{player_id, hero_id}`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BattleAction {
    pub index: usize,
    pub skill_type_id: i64,
    pub producer_player_id: i64,
    pub producer_hero_id: i64,
    pub target_player_id: i64,
    pub target_hero_id: i64,
}

/// Reads the complete recorded action timeline (every turn's action) from
/// `BattleProcessor._record.Commands`. Kept separate from [`read`] because it
/// grows with the fight and must not be re-fetched on every live poll.
pub async fn read_log(link: &GameLink) -> LinkResult<Vec<BattleAction>> {
    read_log_from(link, 0).await
}

/// [`read_log`] from a start index — the recorder reads only the commands
/// appended since its previous snapshot (exact per-turn casts, incl. A1s and
/// cooldown-reset casts that leave no cooldown trace).
pub async fn read_log_from(link: &GameLink, start: usize) -> LinkResult<Vec<BattleAction>> {
    let b = &surface().battle;
    let r = &b.record;
    let dialog = &b.dialog;
    let commands_path = format!("{}/{}/{}", r.processor_path, r.record_field, r.commands_field);

    let size = match link.context_inspect(dialog, Some(&commands_path)).await {
        Ok(list) if has_fields(&list) => list_len(&list),
        _ => return Ok(Vec::new()),
    };

    let mut actions = Vec::new();
    for i in start..size as usize {
        let sc_path = format!("{}/#{}/{}", commands_path, i, r.skill_command);
        let sc = match link.context_inspect(dialog, Some(&sc_path)).await {
            Ok(v) if has_fields(&v) => v,
            _ => continue,
        };
        let (pp, ph) =
            read_target(link, dialog, &format!("{}/{}", sc_path, r.command.producer)).await;
        let (tp, th) =
            read_target(link, dialog, &format!("{}/{}", sc_path, r.command.target)).await;
        actions.push(BattleAction {
            index: i,
            skill_type_id: field_i32(&sc, &r.command.skill_type_id),
            producer_player_id: pp,
            producer_hero_id: ph,
            target_player_id: tp,
            target_hero_id: th,
        });
    }
    Ok(actions)
}

/// One bonus source's contribution: flat stat points + percent (as fraction).
#[derive(Debug, Clone, Default, Serialize)]
pub struct BonusContribution {
    pub flat: BTreeMap<String, f64>,
    pub percent: BTreeMap<String, f64>,
}

/// Reads the engine's own per-source stat breakdown for one unit
/// (`BattleHero.Bonuses`: `{source}{Flat,Percent}` BattleStats pairs — leader
/// aura, artifacts, arena, relic, blessing, empower, …). ~22 inspects, so this
/// is fetched on demand (Loadout tab), never in the poll loop. Sources with no
/// non-zero field are omitted.
pub async fn read_bonuses(
    link: &GameLink,
    team_index: usize,
    slot: usize,
) -> LinkResult<BTreeMap<String, BonusContribution>> {
    let b = &surface().battle;
    let dialog = &b.dialog;
    let Some(team) = b.state.teams.get(team_index) else {
        return Ok(BTreeMap::new());
    };
    let hero_path = format!("{}/{}/{}/#{}", b.state_path, team, b.state.heroes_field, slot);
    let mut out: BTreeMap<String, BonusContribution> = BTreeMap::new();
    for source in &b.bonus_sources {
        let mut contrib = BonusContribution::default();
        for (suffix, bucket) in [
            (&b.bonus_suffixes.flat, &mut contrib.flat),
            (&b.bonus_suffixes.percent, &mut contrib.percent),
        ] {
            let path = format!("{}/{}/{}{}", hero_path, b.hero.bonuses, source, suffix);
            // Quiet: sources legitimately vary by battle mode.
            if let Ok(sd) = link.context_inspect_quiet(dialog, Some(&path)).await {
                for name in &b.stat_fields {
                    let v = field_i64(&sd, name) as f64 / b.fixed_scale;
                    if v != 0.0 {
                        bucket.insert(name.clone(), v);
                    }
                }
            }
        }
        if !contrib.flat.is_empty() || !contrib.percent.is_empty() {
            out.insert(source.clone(), contrib);
        }
    }
    // Single-block sources (e.g. Arena): one BattleStats of percent fractions.
    for source in &b.bonus_percent_blocks {
        let path = format!("{}/{}/{}", hero_path, b.hero.bonuses, source);
        if let Ok(sd) = link.context_inspect_quiet(dialog, Some(&path)).await {
            let mut contrib = BonusContribution::default();
            for name in &b.stat_fields {
                let v = field_i64(&sd, name) as f64 / b.fixed_scale;
                if v != 0.0 {
                    contrib.percent.insert(name.clone(), v);
                }
            }
            if !contrib.percent.is_empty() {
                out.insert(source.clone(), contrib);
            }
        }
    }
    Ok(out)
}

/// Reads a `BattleTarget` → `(player_id, hero_id)`.
async fn read_target(link: &GameLink, dialog: &str, path: &str) -> (i64, i64) {
    let t = &surface().battle.record.target;
    match link.context_inspect(dialog, Some(path)).await {
        Ok(v) => (field_i64(&v, &t.player_id), field_i32(&v, &t.hero_id)),
        Err(_) => (0, 0),
    }
}

/// A `Nullable<T>` field: `None` when the engine has no value, else the
/// decoded number. The walker emits `has` + `value` + `valueType` (it reads
/// the Nullable struct's own layout — `int` payloads sit at +4, `Fixed` at
/// +8); only `Fixed` needs the fixed-point division.
pub(crate) fn nullable_num(dump: &Value, name: &str) -> Option<f64> {
    let b = &surface().battle;
    let e = &b.effect;
    let field = dump::field(dump, name)?;
    if !field.get(&e.nullable_has).and_then(Value::as_bool).unwrap_or(false) {
        return None;
    }
    let raw = field.get(&e.nullable_value).and_then(Value::as_i64)?;
    let fixed = field
        .get(&e.nullable_value_type)
        .and_then(Value::as_str)
        .is_some_and(|t| t == e.fixed_type);
    Some(if fixed { raw as f64 / b.fixed_scale } else { raw as f64 })
}

#[cfg(test)]
mod tests {
    use super::{
        build_team_paths, builds_from, clean_name, effect_label, fold_active_skills_blocked,
        keep_enemy, kit_still_holds, leader_from, once_per_fight, BoardPaths, FightCache,
        PieceView, RelicView, SkillView, TrialView,
    };
    use gamelink::surface::surface;

    #[test]
    fn counters_decode_and_a_null_is_none_of_them() {
        let b = &surface().battle;
        let one = b.fixed_scale as i64;
        let cell = |id: i64, v: i64| {
            let key = serde_json::json!({ "decoded": true, b.dict_cell_value.as_str(): id });
            serde_json::json!({ "key": key, "value": v * one })
        };
        let dump = serde_json::json!({ "dict": { "entries": [cell(1, 6), cell(-104, 2)] } });
        let got = super::counters_from(&dump, b);
        assert_eq!(got.into_iter().collect::<Vec<_>>(), [(-104, 2.0), (1, 6.0)]);
        let null = serde_json::json!({ "error": "resolved to null" });
        assert!(super::counters_from(&null, b).is_empty());
    }

    /// The game's wrap marker reads as a plain space: a two-line tile
    /// breaks between the words, never inside one.
    #[test]
    fn a_wrap_marker_is_a_plain_space() {
        let mark = &surface().static_data.localization.break_symbol;
        assert_eq!(clean_name(&format!("Catacomb{mark}Councilor")), "Catacomb Councilor");
    }

    /// THE ENEMY OWNER, read once per fight: an owner is kept at once; no
    /// owner (PvE) only once the fight has had a turn; a failed read never,
    /// so the next snapshot asks again.
    #[tokio::test]
    async fn an_enemy_read_is_kept_once_it_is_the_fights_answer() {
        let cache: FightCache<(i64, i64)> = std::sync::Mutex::new(None);
        let ask = |started: bool, got: Vec<(i64, i64)>| {
            once_per_fight(&cache, (1, 2), move |g| keep_enemy(g, started), async move { got })
        };
        ask(true, vec![]).await;
        assert!(cache.lock().unwrap().is_none(), "a failed read is not kept");
        ask(false, vec![(0, 0)]).await;
        assert!(cache.lock().unwrap().is_none(), "no owner before the first turn is not kept");
        ask(true, vec![(0, 0)]).await;
        assert_eq!(ask(true, vec![]).await, vec![(0, 0)], "no owner once started is kept");
        *cache.lock().unwrap() = None;
        ask(false, vec![(7, 500)]).await;
        assert_eq!(ask(false, vec![]).await, vec![(7, 500)], "an owner is kept at once");
    }

    /// BOTH SIDES' BUILDS out of one batch (live shape, a Classic
    /// Arena battle): pieces with their slot, set, rank, rarity and ascension
    /// (a Nullable<int>), masteries from the list's own `values`, and the side
    /// from IsPlayerTeamFirst — FirstTeam is ours when the player goes first.
    #[test]
    fn a_setup_batch_reads_into_both_sides_builds() {
        let b = &surface().battle;
        let f = &b.setup.build;
        let teams = build_team_paths(b);
        let field = |name: &str, v: i64| serde_json::json!({ "name": name, "i32": v, "i64": v });
        let mut got = std::collections::HashMap::new();
        // Our champion in FirstTeam, one piece; Joan in SecondTeam, two.
        got.insert(
            format!("{}/#0", teams[0]),
            serde_json::json!({ "fields": [field(&b.setup.slot_hero_type_id, 10246), field(&f.inventory_hero_id, 7002)] }),
        );
        got.insert(
            format!("{}/#0/{}/#0", teams[0], f.pieces),
            serde_json::json!({ "fields": [field(&f.piece_slot, 4), field(&f.piece_set, 1003), field(&f.piece_rank, 6), field(&f.piece_rarity, 5)] }),
        );
        // Her awakening (a Nullable on the SLOT), blessing and relic — the
        // shapes read live.
        let grade = serde_json::json!({ "name": f.ascend_grade, "i32": 1, "i64": 1, "has": true, "value": 6, "valueType": "DoubleAscendGrade" });
        got.insert(
            format!("{}/#0", teams[1]),
            serde_json::json!({ "fields": [field(&b.setup.slot_hero_type_id, 9756), field(&f.inventory_hero_id, 7003), grade] }),
        );
        got.insert(
            format!("{}/#0/{}", teams[1], f.blessing),
            serde_json::json!({ "fields": [field(&f.blessing_id, 4201)] }),
        );
        got.insert(
            format!("{}/#0/{}", teams[1], f.relic),
            serde_json::json!({ "fields": [field(&f.relic_type, 59), field(&f.relic_rank, 5), field(&f.relic_level, 15)] }),
        );
        for (i, (slot, set)) in [(1, 50), (9, 61)].into_iter().enumerate() {
            let ascend = serde_json::json!({ "name": f.piece_ascend, "i32": 1, "i64": 1, "has": true, "value": 6, "valueType": "Int32" });
            got.insert(
                format!("{}/#0/{}/#{i}", teams[1], f.pieces),
                serde_json::json!({ "fields": [field(&f.piece_slot, slot), field(&f.piece_set, set), field(&f.piece_rank, 6), field(&f.piece_rarity, 4), ascend] }),
            );
        }
        got.insert(
            format!("{}/#0/{}", teams[1], f.masteries),
            serde_json::json!({ "fields": [field("_size", 2)], "values": [500162, 500252] }),
        );

        let builds = builds_from(&got, &teams, true, b);
        assert_eq!(builds.len(), 2);
        let (ours, joan) = (&builds[0], &builds[1]);
        assert!(ours.ally && ours.type_id == 10246 && ours.inventory_hero_id == 7002);
        assert_eq!(
            ours.pieces,
            vec![PieceView { slot: 4, set: 1003, rank: 6, rarity: 5, ascend: 0 }]
        );
        assert!(ours.masteries.is_empty());
        assert!(!joan.ally && joan.type_id == 9756);
        assert_eq!(
            joan.pieces.iter().map(|p| (p.slot, p.set, p.ascend)).collect::<Vec<_>>(),
            vec![(1, 50, 6), (9, 61, 6)]
        );
        assert_eq!(joan.masteries, vec![500162, 500252]);
        assert_eq!((joan.ascend_grade, joan.blessing), (Some(6), 4201));
        assert_eq!(joan.relic, Some(RelicView { type_id: 59, rank: 5, level: 15 }));
        assert_eq!(
            (ours.ascend_grade, ours.blessing, &ours.relic),
            (None, 0, &None),
            "unsaid stays unsaid"
        );

        // The player second: FirstTeam is theirs.
        assert!(!builds_from(&got, &teams, false, b)[0].ally);
    }

    /// THE LEADER'S SHARE out of one batch: each champion's `Leader` flat and
    /// percent blocks, by side and board slot; zeros dropped, a list ends
    /// where its slots stop answering.
    #[test]
    fn a_leader_batch_reads_into_each_units_share() {
        let b = &surface().battle;
        let heroes: Vec<String> = b
            .state
            .teams
            .iter()
            .map(|t| format!("{}/{t}/{}", b.state_path, b.state.heroes_field))
            .collect();
        let at = |team: usize, slot: usize, suffix: &str| {
            format!("{}/#{slot}/{}/{}{suffix}", heroes[team], b.hero.bonuses, b.bonus_leader_source)
        };
        let speed = &b.stat_roles.speed;
        // 0.33 in the engine's fixed point.
        let pct = serde_json::json!({ "fields": [{ "name": speed, "i32": 0, "i64": (0.33 * b.fixed_scale) as i64 }] });
        let none = serde_json::json!({ "fields": [{ "name": speed, "i32": 0, "i64": 0 }] });
        let mut got = std::collections::HashMap::new();
        for slot in 0..2 {
            got.insert(at(1, slot, &b.bonus_suffixes.flat), none.clone());
            got.insert(at(1, slot, &b.bonus_suffixes.percent), pct.clone());
        }
        let shares = leader_from(&got, &heroes, true, b);
        assert_eq!(shares.len(), 2, "the enemy team's two slots");
        assert!(shares.iter().all(|s| !s.ally), "SecondTeam is theirs when we go first");
        assert_eq!(shares[1].slot, 1);
        assert!((shares[0].percent[speed] - 0.33).abs() < 1e-9);
        assert!(shares[0].flat.is_empty(), "zeros are no bonus");
    }

    /// Androc's metamorph keeps his type id and swaps his kit: the first
    /// form's cached kit is not his second form's (live).
    #[test]
    fn a_cached_kit_is_dropped_once_the_skill_list_no_longer_holds_it() {
        let list = |ids: &[i64]| -> Vec<SkillView> {
            ids.iter()
                .map(|&type_id| SkillView {
                    name: None,
                    type_id,
                    cooldown: 0,
                    max_cooldown: 0,
                    level: 1,
                    rank: 0,
                    priority: 0,
                    is_starter: false,
                    disabled: false,
                })
                .collect()
        };
        let first = [85701, 85702, 85703, 85704, 85705];
        let second = list(&[885701, 885702, 885703, 885704, 885705, 500113, 600040]);
        assert!(!kit_still_holds(&first, &second), "his second form's list drops the first kit");
        assert!(kit_still_holds(&first, &list(&[85701, 85702, 85703, 85704, 85705, 500113])));
        assert!(kit_still_holds(&first, &[]), "an unread list judges nothing");
    }

    /// Block Active Skills is a flag on the HERO; the unit read folds it in so
    /// A2 and A3 read blocked while A1 and the passive stay as they are.
    #[test]
    fn block_active_skills_blocks_every_active_but_the_first() {
        let s = surface();
        let passive = &s.static_data.localization.passive_marker;
        let kit = [100501, 100502, 100503, 100504];
        let mut skills: Vec<SkillView> = kit
            .iter()
            .map(|&type_id| SkillView {
                name: Some(if type_id == 100504 {
                    format!("Stonefaced {passive}")
                } else {
                    "Strike".into()
                }),
                type_id,
                cooldown: 0,
                max_cooldown: 0,
                level: 1,
                rank: 0,
                priority: 0,
                is_starter: false,
                disabled: false,
            })
            .collect();
        fold_active_skills_blocked(&mut skills, &kit, &[]);
        assert!(skills.iter().all(|s| !s.disabled), "a free champion casts every skill");
        let flag = s.battle.hero_state.active_skills_blocked_flag.clone();
        fold_active_skills_blocked(&mut skills, &kit, &[flag]);
        let got: Vec<bool> = skills.iter().map(|s| s.disabled).collect();
        assert_eq!(got, [false, true, true, false], "only A2 and A3 read blocked");
    }

    fn trial(progress: f64, target: f64, completed: Option<i64>) -> TrialView {
        TrialView {
            id: 8000601,
            started: true,
            progress,
            target,
            based_on_damage: true,
            completed_on_turn: completed,
        }
    }

    /// The trial ids are value-type dictionary CELLS, so they only decode
    /// with the cell decoder on — `read_trials` must ask for the dictionary
    /// with `context_inspect_decoded`, never the plain batch. Live,
    /// the plain read returned `{"decoded":false}` for all 27 keys, which
    /// bails the whole read and looks exactly like "this mode has no trials".
    #[test]
    fn a_trial_id_only_decodes_as_a_cell_payload() {
        let b = &surface().battle;
        let undecoded: serde_json::Value = serde_json::json!({"type": "Int32", "decoded": false});
        assert!(
            undecoded.get(&b.dict_cell_value).is_none(),
            "an undecoded key carries no payload — the reader must not treat it as id 0"
        );
        let decoded: serde_json::Value =
            serde_json::json!({"type": "Int32", "decoded": true, "m_value": 8000601});
        assert_eq!(
            decoded.get(&b.dict_cell_value).and_then(serde_json::Value::as_i64),
            Some(8_000_601)
        );
    }

    /// The 27 trials arrive form-major — 9 per form, 3 chains per form, and a
    /// chain's three TIERS consecutively — which is what lets the UI fold the
    /// flat list back into the game's own panel. Verified live
    /// against all three form tabs: with entries 3,4 (chain 1 Easy+Normal),
    /// 6 (chain 2 Easy) and 12 done, the panel showed Ram Trial#2 on Hard,
    /// Ram Trial#3 on Normal and Lion Trial#2 on Normal — exactly this
    /// arithmetic. `read_trials` must therefore preserve DICTIONARY ORDER.
    #[test]
    fn trials_are_form_major_with_consecutive_tiers() {
        let chain_of = |i: usize| (i / 3 % 3, i % 3);
        let form_of = |i: usize| i / 9;
        // The four completions of the live capture.
        assert_eq!((form_of(3), chain_of(3)), (0, (1, 0)), "Ram trial#2 Easy");
        assert_eq!((form_of(4), chain_of(4)), (0, (1, 1)), "Ram trial#2 Normal");
        assert_eq!((form_of(6), chain_of(6)), (0, (2, 0)), "Ram trial#3 Easy");
        assert_eq!((form_of(12), chain_of(12)), (1, (1, 0)), "Lion trial#2 Easy");
        // 3 forms x 3 chains x 3 tiers, and every slot distinct.
        let mut seen = std::collections::HashSet::new();
        for i in 0..27 {
            assert!(seen.insert((form_of(i), chain_of(i))), "slot {i} is not unique");
        }
        assert_eq!(seen.len(), 27);
    }

    /// A trial is done on the engine's stamp, or on progress reaching a real
    /// target — and an un-armed trial (target 0) is never "done", which a bare
    /// `progress >= target` would call complete for all 27 at turn one.
    #[test]
    fn trial_done_needs_a_real_target_or_the_stamp() {
        assert!(!trial(0.0, 0.0, None).done(), "un-armed trial is not complete");
        assert!(!trial(0.0, 2_000_000.0, None).done());
        assert!(!trial(1_999_999.0, 2_000_000.0, None).done());
        assert!(trial(2_000_000.0, 2_000_000.0, None).done());
        // The stamp wins even after a re-arm walks progress back down.
        assert!(trial(0.0, 750_000.0, Some(12)).done());
    }

    /// A snapshot is ONE request whatever the board holds: no path of it
    /// names a slot, so a Hydra's sixty heads cost the op count a 1v1 does.
    /// And it is a LEAN one — an op that names no fields answers with whole
    /// objects, method lists and all, which is what made the read slow.
    #[test]
    fn the_board_is_asked_for_by_wildcard_and_by_field() {
        let b = &surface().battle;
        let ops = BoardPaths::new("State", b).ops("dialog", b, super::BoardRead::Full);
        assert_eq!(ops.len(), 10);
        // A slim board leaves out the stat blocks and the protections.
        let slim = BoardPaths::new("State", b).ops("dialog", b, super::BoardRead::Slim);
        assert_eq!(slim.len(), 7);
        let of = |op: &gamelink::BatchOp, key: &str| {
            op.query.iter().find(|(k, _)| *k == key).map(|(_, v)| v.clone()).unwrap_or_default()
        };
        for op in &ops {
            assert!(!of(op, "fields").is_empty(), "{} asks for whole objects", op.route);
            assert!(!of(op, "paths").contains("/#0"), "a path names a slot");
        }
    }

    #[test]
    fn effect_label_uses_ssot_overrides() {
        // Stat effects take the game's abbreviated form from the SSOT map.
        assert_eq!(effect_label("StatusIncreaseAttack", 0), "Increase ATK");
        assert_eq!(effect_label("StatusReduceDefence", 0), "Decrease DEF");
        assert_eq!(effect_label("AoEContinuousDamage", 0), "HP Burn");
    }

    #[test]
    fn effect_label_prettifies_unknown_kinds() {
        // Kinds absent from the override map are split on CamelCase boundaries.
        assert_eq!(effect_label("BoneShield", 0), "Bone Shield");
        assert_eq!(effect_label("ContinuousHeal", 0), "Continuous Heal");
        assert_eq!(effect_label("Stun", 0), "Stun");
        assert_eq!(effect_label("BlockActiveSkills", 0), "Block Active Skills");
    }

    #[test]
    fn effect_label_reads_families_like_the_board() {
        // The family's own name, its kind's name, a tier's percentage — the
        // TS `effectLabel(family, typeId)` rule, so one effect reads one way.
        assert_eq!(effect_label("Mark", 440), "Hex");
        assert_eq!(effect_label("Polymorph", 770), "Sheep");
        assert_eq!(effect_label("Burn", 470), "HP Burn");
        assert_eq!(effect_label("IncreaseAttack25", 120), "Increase ATK 25%");
        assert_eq!(effect_label("UnlistedBoneArmor15p", 0), "Unlisted Bone Armor");
    }
}

/// One Chimera trial, as the engine holds it on the boss.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrialView {
    /// The trial's own id (the dictionary key), 8000601..8000627 live.
    pub id: i64,
    pub started: bool,
    /// Progress toward `target`. Both are `Fixed`, and for a damage trial they
    /// are raw damage — the targets run into the millions.
    pub progress: f64,
    pub target: f64,
    /// True = a damage threshold, false = a plain count (7, 12, 3, 20…).
    pub based_on_damage: bool,
    /// The turn it completed on, when the engine has recorded one. This is the
    /// engine's OWN completion witness, so `done` prefers it.
    pub completed_on_turn: Option<i64>,
}

impl TrialView {
    /// Complete when the engine stamped a completion turn, else when progress
    /// has reached a real target. The stamp is the authority: a trial can be
    /// re-armed for the next chain, which walks `progress` back down.
    pub fn done(&self) -> bool {
        self.completed_on_turn.is_some() || (self.target > 0.0 && self.progress >= self.target)
    }
}

/// The Chimera trials, read off whichever unit actually carries them.
///
/// They live on the BOSS hero only — a champion's `Challenges` dictionary is
/// empty — but `IsHeroBoss` is not a reliable marker (it read 0 on the live
/// Chimera, exactly as the SSOT's `_bossDataComment` warns for stages), so the
/// owner is found by asking who has a non-empty dictionary rather than by the
/// flag. Returns an empty vec outside Chimera, which is every other mode.
pub async fn read_trials(link: &GameLink) -> Vec<TrialView> {
    let b = &surface().battle;
    read_trials_at(link, &b.dialog, &b.state_path).await
}

/// The same read off any root that holds a battle state — the live HUD, or
/// a shadow's held context (`autopilot::battle_shadow::find_trials`), whose
/// engine stamps the trials exactly as the live one does (verified
/// on a 251-command replay: identical to the live fight, entry for entry).
pub async fn read_trials_at(link: &GameLink, dialog: &str, state_path: &str) -> Vec<TrialView> {
    match find_trials(link, dialog, state_path).await {
        Some(at) => read_trial_entries(link, dialog, &at).await,
        None => Vec::new(),
    }
}

/// WHERE the trials are: the walker path of the populated `Challenges`
/// dictionary, and its entry keys (the trial ids, in the engine's order).
pub type TrialsAt = (String, Vec<i64>);

/// WHERE the trials are: the walker path of the one populated `Challenges`
/// dictionary under `state_path`, with its entry keys (the trial ids, in
/// the engine's order). None outside Chimera. Found once per fight; the
/// entries are then read off it as often as wanted (`read_trial_entries`).
pub async fn find_trials(link: &GameLink, dialog: &str, state_path: &str) -> Option<TrialsAt> {
    let b = &surface().battle;
    // Whose dictionary is populated? Both teams' units in ONE batch — the same
    // discipline as the snapshot's waves, since each hop costs a render-thread
    // round trip.
    let hero_lists: Vec<String> = b
        .state
        .teams
        .iter()
        .map(|team| format!("{state_path}/{team}/{}", b.state.heroes_field))
        .collect();
    let sizes = link.context_inspect_many(dialog, &hero_lists).await.unwrap_or_default();

    let mut dict_paths = Vec::new();
    for list in &hero_lists {
        for slot in 0..sizes.get(list).map_or(0, list_len) {
            dict_paths.push(format!("{list}/#{slot}/{}", b.hero.challenges));
        }
    }
    // The dictionary's own dump carries the entry KEYS (the trial ids), and
    // they only decode with the CELL DECODER ON: an `i32` key is a value-type
    // cell, so without it every id reads `{"decoded":false}` and the whole
    // read bails (verified live). The values stay bare markers
    // either way — `Challenge` is a reference type the decoder skips — which
    // is what the `#N` hops below are for. Every unit's dictionary in ONE
    // hop — each is its own request of the batch.
    let ops: Vec<BatchOp> = dict_paths
        .iter()
        .map(|p| {
            BatchOp::new(
                "/context-inspect",
                &[("dialog", dialog), ("path", p), ("decodeCells", "1")],
            )
        })
        .collect();
    let dumps = link.batch(&ops).await.unwrap_or_default();
    for (p, dump) in dict_paths.iter().zip(&dumps) {
        let Some(entries) =
            dump.get("dict").and_then(|d| d.get("entries")).and_then(Value::as_array)
        else {
            continue;
        };
        if entries.is_empty() {
            continue;
        }
        let keys: Option<Vec<i64>> = entries
            .iter()
            .map(|e| e.get("key").and_then(|k| k.get(&b.dict_cell_value)).and_then(Value::as_i64))
            .collect();
        if let Some(keys) = keys {
            return Some((p.clone(), keys));
        }
    }
    None
}

/// The trials off a dictionary `find_trials` located: one request.
pub async fn read_trial_entries(link: &GameLink, dialog: &str, at: &TrialsAt) -> Vec<TrialView> {
    match link.batch(&[trials_op(dialog, at)]).await {
        Ok(r) => parse_trial_entries(&r[0], at),
        Err(_) => Vec::new(),
    }
}

/// The request that reads every trial entry — each is a REFERENCE, so it
/// needs its own `#N` hop, all of them in one inspect-many — so a caller can
/// ride it in a batch of its own (a shadow step reads them with the board).
pub fn trials_op(dialog: &str, (owner, keys): &TrialsAt) -> BatchOp {
    let c = &surface().battle.challenge;
    let entry_paths: Vec<String> = (0..keys.len()).map(|i| format!("{owner}/#{i}")).collect();
    BatchOp::inspect_many_fields(
        dialog,
        &entry_paths,
        &[
            &c.is_started,
            &c.current_progress,
            &c.target_progress,
            &c.based_on_damage,
            &c.completed_on_turn,
        ],
    )
}

/// The trials off what [`trials_op`] answered.
pub fn parse_trial_entries(reply: &Value, (owner, keys): &TrialsAt) -> Vec<TrialView> {
    let b = &surface().battle;
    let entry_paths: Vec<String> = (0..keys.len()).map(|i| format!("{owner}/#{i}")).collect();
    let entries = gamelink::many_results(reply);

    // POSITION IS MEANING: the UI folds this flat list back into the panel by
    // index (form-major, 3 tiers per chain), so a dropped entry would not lose
    // one trial — it would shift every later one into the wrong chain. So a
    // read that did not come back whole yields NOTHING rather than a list that
    // is quietly misaligned.
    let c = &b.challenge;
    let mut out = Vec::with_capacity(keys.len());
    for (&id, path) in keys.iter().zip(&entry_paths) {
        let Some(d) = entries.get(path).filter(|d| has_fields(d)) else { return Vec::new() };
        out.push(TrialView {
            id,
            started: field_bool(d, &c.is_started),
            progress: field_i64(d, &c.current_progress) as f64 / b.fixed_scale,
            target: field_i64(d, &c.target_progress) as f64 / b.fixed_scale,
            based_on_damage: field_bool(d, &c.based_on_damage),
            completed_on_turn: nullable_num(d, &c.completed_on_turn).map(|v| v as i64),
        });
    }
    out
}

/// The Chimera trials' wording as the game's Trials panel shows it, by trial
/// id — the game's markup kept, an id the game has no text for left out.
/// Static text (SSOT `battle.challenge.descriptionKey`), so it answers before
/// a fight as well as during one. One localize per id: the bridge's
/// localizer route is not batchable, and 27 reads are quick.
pub async fn trial_texts(link: &GameLink, ids: &[i64]) -> Vec<(i64, String)> {
    let template = &surface().battle.challenge.description_key;
    let mut out = Vec::with_capacity(ids.len());
    for id in ids {
        let key = gamelink::surface::fill_id(template, id);
        let Ok(r) = link.fetch_raw("/localize-debug", &[("key", key.as_str())]).await else {
            continue;
        };
        let text = r
            .get("results")
            .and_then(Value::as_object)
            .and_then(|m| m.values().find_map(Value::as_str));
        // The localizer hands the key back for an id it has no text for.
        if let Some(text) = text.filter(|t| *t != key) {
            out.push((*id, text.to_string()));
        }
    }
    out
}
