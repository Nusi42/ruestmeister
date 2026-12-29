//! Optimizer commands. The frontend sends only (account, champion, its
//! persisted settings JSON) — everything else happens here: the store
//! families are decoded, the pool is built and reduced, and the exact search
//! runs off the UI thread with progress events and cooperative cancel
//! (pool building lives in Rust, one implementation).
//! `optimizer_gear_bonus` stays as the gear-math parity helper the Champion
//! tab uses against the game's own `CalcArtifactsBonus`.

use appconfig::{app_messages, err_msg, UiMsg};
use gamelink::surface::surface;
use optimizer::pool::{self, GameRules, PoolReport, UiSettings};
use optimizer::{
    EhpCurve, MasteryDef, Outcome, Piece, Progress, SearchPhase, SetDef, SlotReduction, SLOTS,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{Emitter, Manager, State};

use crate::store::{now_ms, Store};

use crate::app_events::{
    OPTIMIZER_DONE_EVENT as DONE_EVENT, OPTIMIZER_PROGRESS_EVENT as PROGRESS_EVENT,
    OPTIMIZER_TOP_EVENT as TOP_EVENT,
};

/// The distilled set corpus (docs/reference/data) — set stat bonuses incl.
/// variable tiers; embedded at build like the hero corpus in damage.rs —
/// stripped of annotation keys by build.rs (`__type` is data and survives).
pub(crate) const SETS_JSON: &str = include_str!(concat!(env!("OUT_DIR"), "/artifact-sets.json"));

/// The distilled mastery corpus — stat-node bonuses + the Lore-of-Steel
/// set-bonus amplifier (the record whose `bonus.stat` is null).
const MASTERIES_JSON: &str = include_str!(concat!(env!("OUT_DIR"), "/mastery-tree.json"));
const STAT_RANGES_JSON: &str = include_str!(concat!(env!("OUT_DIR"), "/artifact-stat-ranges.json"));

/// Cancel/busy flags plus the reattach snapshot, shared between
/// `optimizer_run_account`, `optimizer_cancel` and `optimizer_status`.
#[derive(Default)]
pub struct OptimizerState {
    cancel: Arc<AtomicBool>,
    /// Soft pause: the search thread parks at its next
    /// progress poll and resumes in place — "very soon", not exact.
    paused: Arc<AtomicBool>,
    running: Arc<AtomicBool>,
    snapshot: Arc<Mutex<RunSnapshot>>,
    /// Generation tag for `optimizer_stat_ceilings`' "stats" tier: every
    /// new request — and every run start — bumps it, so stale ceiling
    /// workers die at their next bound check.
    ceilings_gen: Arc<AtomicU64>,
    /// The same tag for the "ehp" tier, and deliberately its OWN counter.
    /// The UI chains the two tiers (cheap stats first, then the time-capped
    /// eHP ghost) against one command, so a shared counter made the chain
    /// preempt ITSELF: the eHP leg of one visit bumped the tag the stats
    /// leg of the next visit was already running under, that scan returned
    /// `complete: false`, and the Reachable column stuck on "…" with nothing
    /// to retry it (re-entering the Stats tab). Same
    /// reasoning as `roster_damage_gen`: two tiers, two counters, neither
    /// cancels the other — both still yield to a starting run.
    ceilings_ehp_gen: Arc<AtomicU64>,
    /// The same tag for the roster-wide best-skill damage sweep
    /// (`optimizer_roster_damage`). Its own counter, not the ceilings' —
    /// the two answer different screens and neither should cancel the
    /// other; both yield to a starting run.
    roster_damage_gen: Arc<AtomicU64>,
}

/// Everything a (possibly freshly reloaded) UI needs to reattach to the
/// optimizer: whether a run is active, whose it is, its latest progress, and
/// the last finished result (kept until the next run starts). The search
/// itself lives on a native thread — a webview reload never touches it.
#[derive(Debug, Default, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunSnapshot {
    pub running: bool,
    pub account_id: Option<String>,
    pub champion_id: Option<i64>,
    pub started_ms: Option<i64>,
    pub evaluated: u64,
    /// Candidate bound checks — the search's true work rate.
    pub checked: u64,
    pub best: f64,
    pub covered: f64,
    /// Which walk the run is in (None before the first report).
    pub phase: Option<SearchPhase>,
    /// Soft pause is up — the search thread is parked (or about to park).
    pub paused: bool,
    pub result: Option<RunResult>,
}

#[derive(Debug, Clone, Serialize)]
struct ProgressEvent {
    evaluated: u64,
    /// Candidate bound checks — what "per second" honestly measures.
    checked: u64,
    best: f64,
    /// Share of the search space settled (explored or provably cut), 0..1 —
    /// PER WALK: it restarts whenever `phase` advances.
    covered: f64,
    /// The walk this report belongs to — the UI's "stage x of y".
    phase: SearchPhase,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct TopEvent {
    account_id: String,
    champion_id: i64,
    evaluated: u64,
    checked: u64,
    builds: Vec<optimizer::Build>,
    /// Same reference-row damage as `RunResult` — the interim table shows the
    /// current sheet from the first refresh, not only when the run finishes.
    current_damage: Option<f64>,
    /// Same reference-row score as `RunResult`.
    current_score: f64,
    /// Same as `RunResult::current_set_axes`.
    current_set_axes: (f64, f64),
    /// Same divisors as `RunResult` — the interim table can re-derive the
    /// reference row too, so equipping mid-run does not strand it either.
    potentials: optimizer::Potentials,
    /// The tie tolerance the search ranks with (fraction of best, 0 = none)
    /// — so the interim table orders a stack's done + live builds the way
    /// the finished one will.
    tie_tolerance: f64,
}

/// Game constants for the pool, read once from the SSOT.
pub(crate) fn game_rules() -> &'static GameRules {
    // Rebuilt when a champion is learned from the client: her kit lives here.
    static RULES: crate::learned::Cached<GameRules> = crate::learned::Cached::new();
    RULES.get(|| GameRules::from_surface(crate::learned::heroes_json(), stat_ranges_json()))
}

fn stat_ranges_json() -> &'static Value {
    static V: OnceLock<Value> = OnceLock::new();
    V.get_or_init(|| serde_json::from_str(STAT_RANGES_JSON).unwrap_or(Value::Null))
}

fn ehp_curve() -> EhpCurve {
    let c = &surface().battle.combat;
    EhpCurve {
        max_mitigation: c.ehp_max_mitigation,
        def_exp_factor: c.ehp_def_exp_factor,
        def_exp_divisor: c.ehp_def_exp_divisor,
    }
}

/// Corpora + SSOT slices for the damage compile — corpus and vocab are the
/// same statics the battle estimates run on.
fn sets_json() -> &'static Value {
    static SETS: OnceLock<Value> = OnceLock::new();
    SETS.get_or_init(|| serde_json::from_str(SETS_JSON).unwrap_or(Value::Null))
}

/// Every gear set's id, from the one parse of the set corpus.
pub(crate) fn set_kind_ids() -> Vec<i64> {
    sets_json()["sets"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|s| s.get("setKindId")?.as_i64())
        .collect()
}

/// Every relic's id, from the relic corpus as the stat fold reads it.
pub(crate) fn relic_ids() -> Vec<i64> {
    relic_defs().stats.keys().copied().collect()
}

/// Every blessing's id, from the blessing corpus.
pub(crate) fn blessing_ids() -> Vec<i64> {
    serde_json::from_str::<Value>(crate::damage::BLESSINGS_JSON)
        .ok()
        .and_then(|v| v.get("blessings").and_then(Value::as_array).cloned())
        .unwrap_or_default()
        .iter()
        .filter_map(|r| r.get("id")?.as_i64())
        .collect()
}

/// SSOT `areas.bonusTracks`, resolved once into solver units — the optimizer
/// crate stays surface-free, so the track table is assembled here.
fn area_tracks() -> &'static HashMap<String, pool::AreaTrackDef> {
    static MAP: OnceLock<HashMap<String, pool::AreaTrackDef>> = OnceLock::new();
    MAP.get_or_init(|| {
        surface()
            .areas
            .bonus_tracks
            .iter()
            .map(|(key, t)| {
                (
                    key.clone(),
                    pool::AreaTrackDef {
                        // Through the ONE id↔axis door. `None` here means "no
                        // sheet stat at all" (Ignore DEF), so an id the axis
                        // space does not cover must NOT collapse to None — it
                        // becomes an out-of-range axis, which `context_bonus`
                        // drops. `(id - 1)` would have folded ids 11..18 onto
                        // the anomalous axes instead.
                        axis: t.stat.map(|id| optimizer::stat_id_to_axis(id).unwrap_or(usize::MAX)),
                        percent: t.percent,
                    },
                )
            })
            .collect()
    })
}

/// The scenario's gear-independent bonuses for one settings document.
fn context_bonus(ui: &pool::UiSettings) -> pool::ContextBonus {
    pool::context_bonus(&ui.context, area_tracks())
}

fn damage_ctx(area_ignore_def: f64) -> pool::DamageCompileCtx<'static> {
    let s = surface();
    pool::DamageCompileCtx {
        area_ignore_def,
        corpus: crate::damage::corpus(),
        vocab: &s.battle.formula,
        rules: game_rules(),
        crit_cap: s.battle.combat.crit_chance_cap,
        sets_json: sets_json(),
        battle: pool::default_battle(s.battle.combat.turn_meter_max),
        // SSOT chances the static data lacks (Helmsmasher & co.).
        chance_overrides: s
            .battle
            .effect_chance_overrides
            .iter()
            .filter_map(|(k, v)| k.parse().ok().map(|k: i64| (k, *v)))
            .collect(),
        blessing_skill_of: blessing_skills().clone(),
        relic_skill_of: relic_skills().clone(),
        stone_skill_of: stone_skills().clone(),
        relic_defs: relic_defs().clone(),
        status_folds: status_folds().clone(),
    }
}

/// SSOT `battle.statusEffects` reduced to its per-side damage folds
/// (entries without a channel on a side stay UI-only there).
fn status_folds() -> &'static pool::StatusFolds {
    static MAP: OnceLock<pool::StatusFolds> = OnceLock::new();
    MAP.get_or_init(pool::StatusFolds::from_surface)
}

/// BlessingTypeId → 600xxx grant skill, name-joined once between the two
/// embedded corpora (see `pool::blessing_skill_map`). Also served to the UI:
/// a blessing's ART is its grant skill's sprite (id-named in the
/// `BlessingsSkills` bundle), so the roster surfaces need this map to draw
/// blessing icons — the 13 MB skill corpus itself never ships to the web side.
#[tauri::command]
pub fn blessing_skills() -> &'static HashMap<i64, i64> {
    static MAP: OnceLock<HashMap<i64, i64>> = OnceLock::new();
    MAP.get_or_init(|| {
        pool::blessing_skill_map(
            crate::damage::BLESSINGS_JSON,
            crate::damage::corpus(),
            gamelink::surface::surface().battle.skill_kit.blessing_id_range,
        )
    })
}

/// Relic id → its 3000xxx grant skills. Exact by construction (the static
/// record states the link — see `pool::relic_skill_map`), unlike the
/// blessings' name join. Served to the UI for the same reason: a relic's ART
/// is its grant skill's sprite, and the skill corpus never ships web-side.
#[tauri::command]
pub fn relic_skills() -> &'static HashMap<i64, Vec<i64>> {
    static MAP: OnceLock<HashMap<i64, Vec<i64>>> = OnceLock::new();
    MAP.get_or_init(|| pool::relic_skill_map(crate::damage::RELICS_JSON))
}

/// Gemstone kind → its 4000xxx grant skills and its Live Arena mark
/// (`pool::stone_skill_map`).
fn stone_skills() -> &'static HashMap<i64, pool::StoneDef> {
    static MAP: OnceLock<HashMap<i64, pool::StoneDef>> = OnceLock::new();
    MAP.get_or_init(|| {
        pool::stone_skill_map(crate::damage::RELICS_JSON, &surface().relics.live_arena_stone_group)
    })
}

/// The relic corpus as the STAT fold prices it — each relic's named stats
/// resolved to axes against the SSOT stat names, plus the level ladders
/// (`pool::relic_defs`). One parse, shared by every command that scores a
/// relic pick; the effect half is `relic_skills` above.
fn relic_defs() -> &'static pool::RelicDefs {
    static DEFS: OnceLock<pool::RelicDefs> = OnceLock::new();
    DEFS.get_or_init(|| pool::relic_defs(crate::damage::RELICS_JSON, &game_rules().stat_axes))
}

/// The level a relic at `level` runs its skill at.
pub(crate) fn relic_skill_level(level: i64) -> f64 {
    pool::relic_skill_level(relic_defs(), level)
}

/// The awakening rank table (`pool::awakening_defs`) — what a rank is worth
/// per rarity; one parse, shared by every command that scores a rank pick.
fn awakening_defs() -> &'static pool::AwakeningDefs {
    static DEFS: OnceLock<pool::AwakeningDefs> = OnceLock::new();
    DEFS.get_or_init(|| {
        pool::awakening_defs(crate::damage::BLESSINGS_JSON, &game_rules().stat_axes)
    })
}

/// The theorycraft picks that change a champion's SHEET — a relic (its stat
/// lines at the level it is read at) and an awakening rank — folded into her
/// context the way `apply_context_bonus` folds aura and area. Every scoring
/// command calls this ONE function right after the context fold, so the run,
/// the preview, the ceilings, the sell candidates and the effect rows score
/// the same sheet by construction; a pick added here lands everywhere.
fn apply_grant_picks(
    ctx: &mut optimizer::ChampionCtx,
    acct: &optimizer::pool::DecodedAccount,
    champion_id: i64,
    relic_id: Option<i64>,
    relic_level: Option<i64>,
    blessing_grade: Option<i64>,
) {
    pool::apply_relic_pick(ctx, acct, champion_id, relic_defs(), relic_id, relic_level);
    pool::apply_awakening_pick(ctx, acct, champion_id, awakening_defs(), blessing_grade);
}

/// The champion's context and current sheet exactly as a run scores them:
/// her capture with the settings' masteries and form, aura + area folded in
/// (BEFORE the search, where the mastery nodes land), the theorycraft picks
/// ([`apply_grant_picks`]) and what the scored blessing and relic add to her
/// own sheet at each row's Never / % / Always weight (`pool::apply_grant_stats`
/// — Sinners' Cloak's DEF, Infernosphere's RES …). Every command that scores
/// a `UiSettings` builds its context HERE, so the run, the preview, the
/// ceilings, the sell candidates, the retotal and the worn score read one
/// sheet, and so does the skill picker. None without a stat capture for
/// that form.
fn scored_ctx(
    ui: &UiSettings,
    acct: &pool::DecodedAccount,
    champion_id: i64,
) -> Option<(optimizer::ChampionCtx, [f64; optimizer::STATS])> {
    let (mut ctx, current) = grant_ctx(ui, acct, champion_id)?;
    pool::apply_grant_stats(
        &damage_ctx(context_bonus(ui).ignore_def),
        acct,
        champion_id,
        &mut ctx,
        ui,
    );
    // Her captured sheet takes the same grants every build does — her own
    // stat shares, then their constants — so the reference row reads on the
    // builds' scale.
    let current = ctx.sheet(current);
    Some((ctx, current))
}

/// A command's settings, decoded — serde's reason rides inside the message.
fn read_settings(settings: Value) -> Result<UiSettings, String> {
    serde_json::from_value(settings).map_err(|e| {
        UiMsg::new(app_messages::OPT_SETTINGS_UNREADABLE).with("error", e).into_rejection()
    })
}

fn no_damage_scenario() -> String {
    err_msg(app_messages::OPT_NO_DAMAGE_SCENARIO)
}

/// The rejection for a champion with no stat capture of the form `ui` scores.
fn no_capture(ui: &UiSettings) -> String {
    let key =
        if ui.form >= 2 { app_messages::OPT_NO_ALT_CAPTURE } else { app_messages::OPT_NO_CAPTURE };
    err_msg(key)
}

/// [`scored_ctx`] short of the grant stat fold — the sheet the grants
/// themselves are read on (the effect rows), so a grant never reads itself.
fn grant_ctx(
    ui: &UiSettings,
    acct: &pool::DecodedAccount,
    champion_id: i64,
) -> Option<(optimizer::ChampionCtx, [f64; optimizer::STATS])> {
    let (mut ctx, mut current) =
        pool::champion_ctx(acct, champion_id, mastery_defs(), ui.masteries.as_deref(), ui.form)?;
    pool::apply_context_bonus(&mut ctx, &mut current, &context_bonus(ui));
    apply_grant_picks(&mut ctx, acct, champion_id, ui.relic_id, ui.relic_level, ui.blessing_grade);
    Some((ctx, current))
}

/// The settings' damage config, compiled (None = unset, or tie-break-only
/// and not compilable). A SCORED share that fails to compile is a hard
/// error — running without it would silently answer a different question.
fn compiled_damage(
    ui: &UiSettings,
    acct: &pool::DecodedAccount,
    champion_id: i64,
    ctx: &optimizer::ChampionCtx,
) -> Result<Option<optimizer::DamageObjective>, String> {
    let Some(cfg) = &ui.damage else { return Ok(None) };
    match pool::compile_damage(
        cfg,
        &damage_ctx(context_bonus(ui).ignore_def),
        acct,
        champion_id,
        ctx,
        ui.form,
        ui.masteries.as_deref(),
        ui.blessing_id,
        ui.relic_id,
        ui.relic_level,
        ui.stone_picks.as_deref(),
    ) {
        Ok(d) => Ok(Some(d)),
        Err(e) if pool::priority_share(cfg.priority) > 0.0 => Err(e.into_rejection()),
        Err(_) => Ok(None),
    }
}

/// Her own grants folded into eHP (`pool::apply_grant_ehp`), read once in
/// the fight the run scores: the settings with the enemy's ignore-DEF
/// lowered by the share they cancel, and the taken multiplier for
/// `pool::solver_settings` (1 with no Scenario).
fn grant_ehp(
    mut ui: UiSettings,
    acct: &pool::DecodedAccount,
    champion_id: i64,
    ctx: &optimizer::ChampionCtx,
) -> (UiSettings, f64) {
    let cc = damage_ctx(context_bonus(&ui).ignore_def);
    let taken = pool::apply_grant_ehp(&cc, acct, champion_id, ctx, &mut ui);
    (ui, taken)
}

/// The solver settings a search of `ui` scores with: her grants folded in
/// ([`grant_ehp`]) and `damage` beside them. The one door every reader of
/// the scored fight builds them through, so the run, its input digest, the
/// pool preview, the sell sweep and the worn-score re-derivation cannot
/// score the same fight two ways.
fn scored_solver(
    ui: UiSettings,
    acct: &pool::DecodedAccount,
    champion_id: i64,
    ctx: &optimizer::ChampionCtx,
    damage: Option<optimizer::DamageObjective>,
) -> optimizer::Settings {
    let (ui, taken) = grant_ehp(ui, acct, champion_id, ctx);
    pool::solver_settings(&ui, ehp_curve(), damage, status_folds(), taken)
}

/// [`scored_solver`] for a reader that must not fail on the damage share:
/// an uncompilable damage config scores without it. Only the run (and what
/// re-scores its rows) errors loudly on one.
fn tolerant_solver(
    ui: UiSettings,
    acct: &pool::DecodedAccount,
    champion_id: i64,
    ctx: &optimizer::ChampionCtx,
) -> optimizer::Settings {
    let damage = compiled_damage(&ui, acct, champion_id, ctx).ok().flatten();
    scored_solver(ui, acct, champion_id, ctx, damage)
}

/// Solver set definitions from the corpus (engine stat names → axes).
fn set_defs() -> &'static Vec<SetDef> {
    static DEFS: OnceLock<Vec<SetDef>> = OnceLock::new();
    DEFS.get_or_init(|| pool::set_defs(SETS_JSON, &game_rules().stat_axes))
}

/// Solver mastery definitions from the corpus (engine stat names → axes).
pub(crate) fn mastery_defs() -> &'static Vec<MasteryDef> {
    static DEFS: OnceLock<Vec<MasteryDef>> = OnceLock::new();
    DEFS.get_or_init(|| pool::mastery_defs(MASTERIES_JSON, &game_rules().stat_axes))
}

/// Everything a run/preview needs, loaded from the store in one go.
struct AccountInputs {
    account_id: String,
    /// Shared with the decode cache (see [`load_account`]); a command that
    /// changes it (`raise_to_max`) takes its own copy via `Arc::make_mut`.
    acct: Arc<pool::DecodedAccount>,
}

/// The champion's HeroFraction enum value: hero corpus (typeId → faction
/// NAME, the bridge stringifies enums) joined with the SSOT faction table
/// (name → value). 0 when unresolved — the pool then drops every
/// faction-locked accessory rather than offering unwearable gear.
fn champion_faction(acct: &pool::DecodedAccount, champion_id: i64) -> i64 {
    static BY_NAME: OnceLock<HashMap<String, i64>> = OnceLock::new();
    let by_name = BY_NAME.get_or_init(|| {
        surface()
            .artifacts
            .factions
            .iter()
            .filter_map(|(id, name)| id.parse::<i64>().ok().map(|v| (name.clone(), v)))
            .collect()
    });
    let Some(type_id) = acct.champions.iter().find(|c| c.id == champion_id).map(|c| c.type_id)
    else {
        return 0;
    };
    crate::damage::hero_rows()
        .iter()
        .find(|h| h.id == type_id)
        .and_then(|h| h.faction.as_deref())
        .and_then(|name| by_name.get(name).copied())
        .unwrap_or(0)
}

/// The champion's accessory-slot gates (star rank + ascension) and faction,
/// read from the synced roster — what the equipper needs to refuse a piece the
/// champion cannot wear. Errors when the champion is not in the snapshot,
/// since equipping blind is worse than refusing.
pub fn equip_gates(
    store: &Store,
    account_id: Option<String>,
    champion_id: i64,
) -> Result<gamelink::EquipGates, String> {
    let inputs = load_account(store, account_id)?;
    gates_of(&inputs.acct, champion_id)
}

/// The same gates for MANY champions, decoding the account snapshot ONCE —
/// the per-member `equip_gates` decodes the whole vault per call, which at
/// 340 selected champions was 340 full decodes before the bridge was even
/// asked. A champion missing from the roster yields
/// an Err ENTRY, not a failed batch.
pub fn equip_gates_many(
    store: &Store,
    account_id: Option<String>,
    champion_ids: &[i64],
) -> Result<Vec<Result<gamelink::EquipGates, String>>, String> {
    let inputs = load_account(store, account_id)?;
    Ok(champion_ids.iter().map(|&id| gates_of(&inputs.acct, id)).collect())
}

fn gates_of(acct: &pool::DecodedAccount, champion_id: i64) -> Result<gamelink::EquipGates, String> {
    let champ = acct
        .champions
        .iter()
        .find(|c| c.id == champion_id)
        .ok_or_else(|| err_msg(app_messages::OPT_NOT_IN_ROSTER))?;
    Ok(gamelink::EquipGates {
        rank: champ.rank,
        ascension: champ.ascension,
        faction: champion_faction(acct, champion_id),
    })
}

/// The last decoded account and the stamps of the four families it was
/// decoded from. One click on the Scenario tab fires three reads (pool
/// preview, skill profiles, effect rows), and each one used to pull the
/// vault and roster JSON out of SQLite, parse them and decode the account:
/// three full decodes per click, for data that changes only on a sync.
/// A stamp that moved means a write landed, and the next read decodes again.
type DecodeKey = (String, [(i64, i64); 4]);
static DECODED: Mutex<Option<(DecodeKey, Arc<pool::DecodedAccount>)>> = Mutex::new(None);

/// Runs a store reader on a blocking thread. The optimizer's read commands
/// decode the account (on a cache miss) and score whole pools; done inline in
/// an async command, that work holds one of the runtime's few worker threads
/// for its whole length, and three of them per Scenario click can stall the
/// bridge polling and the event forwarding behind them.
async fn on_store<T: Send + 'static>(
    app: tauri::AppHandle,
    read: impl FnOnce(&Store) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || read(&app.state::<Store>()))
        .await
        .map_err(appconfig::internal)?
}

fn load_account(store: &Store, account_id: Option<String>) -> Result<AccountInputs, String> {
    let account_id = account_id
        .or_else(|| store.most_recent_account())
        .ok_or_else(|| err_msg(app_messages::OPT_NO_ACCOUNT))?;
    let stamps = [
        crate::store::VAULT_FAMILY,
        crate::store::ROSTER_FAMILY,
        crate::store::BONUSES_FAMILY,
        crate::store::TAGS_FAMILY,
    ]
    .map(|f| store.family_stamp(&account_id, f));
    let key: DecodeKey = (account_id.clone(), stamps);
    if let Some((k, acct)) = DECODED.lock().map_err(appconfig::internal)?.as_ref() {
        if *k == key {
            return Ok(AccountInputs { account_id, acct: acct.clone() });
        }
    }
    let inputs = decode_account_from(store, account_id)?;
    *DECODED.lock().map_err(appconfig::internal)? = Some((key, inputs.acct.clone()));
    Ok(inputs)
}

/// [`load_account`]'s uncached half: the store read and the decode.
fn decode_account_from(store: &Store, account_id: String) -> Result<AccountInputs, String> {
    let artifacts = store.family_value(&account_id, crate::store::VAULT_FAMILY);
    let champions = store.family_value(&account_id, crate::store::ROSTER_FAMILY);
    if artifacts.is_null() || champions.is_null() {
        return Err(err_msg(app_messages::OPT_NO_VAULT));
    }
    // Every family is named once, by `store`'s consts — a literal here is what
    // let the key drift out from under a rename (`stamps` → `tags`)
    // with nothing failing to say so.
    let bonuses = store.family_value(&account_id, crate::store::BONUSES_FAMILY);
    let tags = store.family_value(&account_id, crate::store::TAGS_FAMILY);
    let acct = pool::decode_account(&artifacts, &champions, &bonuses, &tags, game_rules());
    Ok(AccountInputs { account_id, acct: Arc::new(acct) })
}

/// [`load_account`] with the champion raised to max level, rank and
/// ascension when `max_ascended` (settings.maxAscended) asks — done on the
/// ACCOUNT, so every command that scores her reads the same champion: her
/// sheet, her slot gates, her kit by variant.
fn load_account_for(
    store: &Store,
    account_id: Option<String>,
    champion_id: i64,
    ascended: Option<pool::Raise>,
) -> Result<AccountInputs, String> {
    let mut inputs = load_account(store, account_id)?;
    if let Some(raise) = ascended {
        raise_to_max(Arc::make_mut(&mut inputs.acct), champion_id, raise);
    }
    Ok(inputs)
}

/// One champion of the decoded account raised to the level, rank and
/// ascension of `raise` (`pool::apply_max_ascended`), the top of each where
/// it names none, inside the game's caps (`Raise::resolve`); the others
/// stay as synced. An ascension above her top falls back to the top; one the
/// corpus lacks, to the highest variant below it (`pool::ascended_variant`).
fn raise_to_max(acct: &mut pool::DecodedAccount, champion_id: i64, raise: pool::Raise) {
    let rules = game_rules();
    let div = rules.hero_id_divisor.max(1);
    let Some(ch) = acct.champions.iter().find(|c| c.id == champion_id) else { return };
    let ids: Vec<i64> = crate::damage::hero_rows().iter().map(|h| h.id).collect();
    let (ty, level, rank) = raise.resolve(rules, &ids, ch.type_id, ch.rarity);
    let target = pool::RaiseTarget { type_id: ty, ascension: ty % div, level, rank };
    let flats = pool::FlatLineDefs {
        relics: relic_defs(),
        awakening: awakening_defs(),
        masteries: mastery_defs(),
    };
    pool::apply_max_ascended(acct, champion_id, &target, &flats, |t, form| {
        crate::damage::hero_sheet_at_any_level(t, form, level, rank)
    });
}

// ---------------------------------------------------------------------------
// commands
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunResult {
    pub account_id: String,
    pub champion_id: i64,
    /// Wall-clock of the search itself, measured Rust-side.
    pub elapsed_ms: i64,
    pub outcome: Outcome,
    pub pool: PoolReport,
    /// Expected damage of the CURRENTLY equipped gear (damage runs only) —
    /// the oracle-exact current sheet + worn sets, the Results reference row.
    pub current_damage: Option<f64>,
    /// The same reference row's score, from the very function the search
    /// maximizes — so "100%" builds read against what the champion wears now.
    /// Only after the ghost runs: the potentials are its divisors.
    pub current_score: f64,
    /// The worn sets' damage-taken cut and shield share (cut, shield) — what
    /// the reference row's eHP adds to her captured sheet, as the ranked
    /// builds carry theirs in their totals.
    pub current_set_axes: (f64, f64),
    /// THE DIVISORS THEMSELVES. The score above
    /// describes the gear worn when the run finished, and equipping a build
    /// changes exactly that — so the frontend keeps these and asks
    /// `optimizer_score_worn` to re-derive the row when her gear moves.
    /// Without them the number could only be recomputed by running again.
    pub potentials: optimizer::Potentials,
    /// What the search was computed FROM, as a digest ([`input_digest`]).
    /// The Results tab asks for the same digest later
    /// (`optimizer_input_digest`): a different answer means the run no
    /// longer describes the account.
    pub input_digest: Option<String>,
}

/// A fingerprint of everything a search reads from the ACCOUNT: the
/// candidate pieces and the kept ones, the champion's sheet (masteries, area
/// and arena bonuses, blessing, relic and their grants fold into it) and the
/// compiled scoring settings (her skill books, the enemy's sheet). None
/// without a stat capture.
///
/// It replaces "has the vault changed at all?": a
/// piece upgraded on another champion, or a build put on this one, changes
/// the vault but not one candidate. A `Piece` names no wearer, so putting a
/// build on moves nothing here — unless a wearer rule (an excluded champion,
/// a protected team) adds or drops a piece, which IS a changed candidate.
///
/// Left out on purpose: the queue's reservation (queue state, not the
/// account's — `reserved_pieces`) and the result count (`top_n`, a display
/// size). The settings document itself is compared by the frontend.
///
/// Through `serde_json::Value` because its maps are sorted (no
/// `preserve_order`), so a `HashMap` anywhere inside cannot reorder the
/// digest between two calls.
fn input_digest(ui: &UiSettings, acct: &pool::DecodedAccount, champion_id: i64) -> Option<String> {
    let mut ui = ui.clone();
    ui.pool.reserved_pieces.clear();
    let (ctx, _) = scored_ctx(&ui, acct, champion_id)?;
    let faction = champion_faction(acct, champion_id);
    let (pieces, fixed, _) = pool::build_pool(acct, champion_id, faction, &ui, game_rules());
    let mut solver = tolerant_solver(ui, acct, champion_id, &ctx);
    solver.top_n = 0;
    let value = serde_json::to_value((&pieces, &fixed, &ctx, &solver)).ok()?;
    Some(format!("{:016x}", appconfig::fnv1a64(value.to_string().as_bytes())))
}

/// The digest a run of `settings` would carry against the account as it
/// stands NOW — what the Results tab compares a stored run's digest with.
#[tauri::command]
pub async fn optimizer_input_digest(
    app: tauri::AppHandle,
    account_id: Option<String>,
    champion_id: i64,
    settings: Value,
) -> Result<Option<String>, String> {
    on_store(app, move |store| {
        let ui = read_settings(settings)?;
        let inputs = load_account_for(store, account_id, champion_id, ui.ascended())?;
        Ok(input_digest(&ui, &inputs.acct, champion_id))
    })
    .await
}

/// Runs the exact search for one champion straight off the account store.
/// One run at a time; progress lands on `PROGRESS_EVENT` (throttled), the
/// full outcome is the return value. Cancelling returns the best-so-far with
/// `complete: false`.
#[tauri::command]
pub async fn optimizer_run_account(
    window: tauri::Webview,
    state: crate::games::OfWindow<OptimizerState>,
    store: State<'_, Store>,
    cfg: State<'_, crate::ConfigState>,
    account_id: Option<String>,
    champion_id: i64,
    settings: Value,
) -> Result<RunResult, String> {
    // How many cores the exhaustive pass may split across (auto = all but
    // one). Read ONCE at run start: a mid-run settings edit must not resize
    // a live search.
    let threads = cfg.config.lock().map(|c| c.optimizer.effective_threads()).unwrap_or(1);
    let ui = read_settings(settings)?;
    let inputs = load_account_for(&store, account_id, champion_id, ui.ascended())?;
    let input_digest = input_digest(&ui, &inputs.acct, champion_id);
    let (ctx, current) =
        scored_ctx(&ui, &inputs.acct, champion_id).ok_or_else(|| no_capture(&ui))?;
    let faction = champion_faction(&inputs.acct, champion_id);
    let (pieces, fixed, report) =
        pool::build_pool(&inputs.acct, champion_id, faction, &ui, game_rules());
    let damage = compiled_damage(&ui, &inputs.acct, champion_id, &ctx)?;
    // The reference row's sets: what the champion actually wears right now.
    let worn_now = worn_sets_of(&inputs.acct, champion_id);
    let current_damage = worn_damage(damage.as_ref(), &worn_now, &current);
    pool::validate_damage_run(&ui, damage.as_ref()).map_err(UiMsg::into_rejection)?;
    let solver = scored_solver(ui, &inputs.acct, champion_id, &ctx, damage);

    if state.running.swap(true, Ordering::SeqCst) {
        return Err(err_msg(app_messages::OPT_RUN_ACTIVE));
    }
    state.cancel.store(false, Ordering::SeqCst);
    state.paused.store(false, Ordering::SeqCst);
    // A starting run outranks any background ceiling scan — kill them NOW
    // (they also poll `running`, this just closes the startup race). BOTH
    // tiers: they carry separate tags so the chain cannot preempt itself,
    // which means neither one bump reaches the other's scan.
    state.ceilings_gen.fetch_add(1, Ordering::SeqCst);
    state.ceilings_ehp_gen.fetch_add(1, Ordering::SeqCst);
    if let Ok(mut snap) = state.snapshot.lock() {
        *snap = RunSnapshot {
            running: true,
            account_id: Some(inputs.account_id.clone()),
            champion_id: Some(champion_id),
            started_ms: Some(now_ms()),
            phase: Some(SearchPhase::Prepare),
            ..Default::default()
        };
    }

    let cancel = state.cancel.clone();
    let paused = state.paused.clone();
    let running = state.running.clone();
    let snapshot = state.snapshot.clone();
    let account_id = inputs.account_id.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        let started = std::time::Instant::now();
        // Wall-clock the soft pause parked, in ms — subtracted from the
        // reported elapsed time so a paused hour doesn't read as search work.
        let paused_ms = AtomicU64::new(0);
        // The Prepare stage's bar: the ghost roster is known up front, so
        // ghosts-finished ÷ ghosts-planned is an honest per-stage fraction
        // (announced immediately so the pre-search work never reads as a
        // silent hang).
        let mut last_prep = std::time::Instant::now();
        let mut prep_emit = |done: usize, total: usize, force: bool| {
            if !force && last_prep.elapsed().as_millis() < 500 {
                return;
            }
            last_prep = std::time::Instant::now();
            let covered = if total > 0 { done as f64 / total as f64 } else { 0.0 };
            let _ = window.emit_to(
                window.label(),
                PROGRESS_EVENT,
                ProgressEvent {
                    evaluated: 0,
                    checked: 0,
                    best: 0.0,
                    covered,
                    phase: SearchPhase::Prepare,
                },
            );
            if let Ok(mut snap) = snapshot.lock() {
                snap.covered = covered;
                snap.phase = Some(SearchPhase::Prepare);
            }
        };
        prep_emit(0, 1, true);
        // Ghost runs first: each weighted stat's achievable max becomes its
        // score divisor, so the balanced score reads "fraction of potential"
        // (always-on). Single-axis searches prune
        // hard — this is cheap next to the real run.
        let mut solver = solver;
        let potentials = optimizer::stat_potentials(
            &pieces,
            &fixed,
            set_defs(),
            &ctx,
            &solver,
            threads,
            |done, total| {
                paused_ms.fetch_add(
                    block_while_paused(&paused, &cancel).as_millis() as u64,
                    Ordering::SeqCst,
                );
                prep_emit(done, total, false);
                !cancel.load(Ordering::SeqCst)
            },
        );
        potentials.apply_to(&mut solver);
        log::debug!("optimizer potentials: {potentials:?}");
        log::info!("optimizer search: {threads} thread(s) for the exhaustive pass");
        // Prepare ends HERE — announce the next stage immediately. Without
        // this, a config with zero ghosts (pure damage) sat labeled
        // "Preparing" through the search's whole setup + warm start.
        let _ = window.emit_to(
            window.label(),
            PROGRESS_EVENT,
            ProgressEvent {
                evaluated: 0,
                checked: 0,
                best: 0.0,
                covered: 0.0,
                phase: SearchPhase::Seed,
            },
        );
        if let Ok(mut snap) = snapshot.lock() {
            snap.covered = 0.0;
            snap.phase = Some(SearchPhase::Seed);
        }
        // The reference row's score, on the same divisors the ranked builds
        // use — so it is directly comparable with them.
        let current_score = optimizer::score_worn_sheet(&current, &solver, &worn_now);
        // The worn sets' cut and shield, for the reference row's eHP cell.
        let current_set_axes = optimizer::worn_set_axes(&solver, &worn_now);
        let mut last_emit = std::time::Instant::now();
        let mut last_top = std::time::Instant::now();
        let out = optimizer::optimize_with(
            &pieces,
            &fixed,
            set_defs(),
            &ctx,
            &solver,
            threads,
            |p: Progress<'_>| {
                // Soft pause parks HERE — the search simply doesn't get its
                // callback answer until resume (or cancel). Poll granularity
                // is the search's progress cadence (~16k nodes): "very soon,
                // not exact", which is the contract.
                paused_ms.fetch_add(
                    block_while_paused(&paused, &cancel).as_millis() as u64,
                    Ordering::SeqCst,
                );
                // Once a second is plenty for a progress line
                // — more just makes the ETA text jitter.
                if last_emit.elapsed().as_millis() >= 1000 {
                    last_emit = std::time::Instant::now();
                    let _ = window.emit_to(
                        window.label(),
                        PROGRESS_EVENT,
                        ProgressEvent {
                            evaluated: p.evaluated,
                            checked: p.checked,
                            best: p.best,
                            covered: p.covered,
                            phase: p.phase,
                        },
                    );
                    if let Ok(mut snap) = snapshot.lock() {
                        snap.evaluated = p.evaluated;
                        snap.checked = p.checked;
                        snap.best = p.best;
                        snap.covered = p.covered;
                        snap.phase = Some(p.phase);
                    }
                }
                // Interim best-so-far, throttled hard — materializing builds
                // costs gear math, so only every ~5 s.
                if last_top.elapsed().as_secs() >= 5 {
                    let builds = (p.top)();
                    // Keep-alive polls (the warm start's) materialize no
                    // builds — an empty interim must not clear the Results
                    // list an earlier interim filled.
                    if !builds.is_empty() {
                        last_top = std::time::Instant::now();
                        let _ = window.emit_to(
                            window.label(),
                            TOP_EVENT,
                            TopEvent {
                                account_id: account_id.clone(),
                                champion_id,
                                evaluated: p.evaluated,
                                checked: p.checked,
                                builds,
                                current_damage,
                                current_score,
                                current_set_axes,
                                potentials,
                                tie_tolerance: optimizer::effective_tie_tolerance(&solver),
                            },
                        );
                    }
                }
                !cancel.load(Ordering::SeqCst)
            },
        );
        let result = RunResult {
            account_id,
            champion_id,
            // Search wall-clock minus parked pause time — a paused hour must
            // not read as an hour of searching.
            elapsed_ms: (started.elapsed().as_millis() as i64
                - paused_ms.load(Ordering::SeqCst) as i64)
                .max(0),
            outcome: out,
            pool: report,
            current_damage,
            current_score,
            current_set_axes,
            potentials,
            input_digest,
        };
        // Snapshot BEFORE the flags flip, so a reloaded UI polling
        // optimizer_status never sees "not running, no result".
        if let Ok(mut snap) = snapshot.lock() {
            snap.running = false;
            snap.paused = false;
            snap.result = Some(result.clone());
        }
        // A cancel while paused ends the run — the flag must not leak into
        // the next one.
        paused.store(false, Ordering::SeqCst);
        running.store(false, Ordering::SeqCst);
        // The invoke reply dies with a reloaded webview — the event is the
        // reattach path.
        let _ = window.emit_to(window.label(), DONE_EVENT, &result);
        result
    })
    .await
    .map_err(|e| {
        state.running.store(false, Ordering::SeqCst);
        if let Ok(mut snap) = state.snapshot.lock() {
            snap.running = false;
        }
        UiMsg::new(app_messages::OPT_RUN_CRASHED).with("error", e).into_rejection()
    })?;

    log::info!(
        "optimizer run: account {}, champion {}, pool {}/{} — {} builds, {} evaluated, {} checked in {} ms, complete={}",
        result.account_id,
        result.champion_id,
        result.pool.total,
        result.pool.owned,
        result.outcome.builds.len(),
        result.outcome.evaluated,
        result.outcome.checked,
        result.elapsed_ms,
        result.outcome.complete
    );
    Ok(result)
}

/// The optimizer's reattach surface: whether a run is active (and whose),
/// its progress, and the last finished result — a freshly reloaded UI calls
/// this on mount to pick up where the old one left off.
#[tauri::command]
pub fn optimizer_status(state: crate::games::OfWindow<OptimizerState>) -> RunSnapshot {
    state.snapshot.lock().map(|s| s.clone()).unwrap_or_default()
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PoolPreview {
    pub report: PoolReport,
    /// Per-slot dominance counts — None until the champion has a capture
    /// (reduction needs the champion's base sheet).
    pub reduction: Option<Vec<SlotReduction>>,
    /// Per-piece dominance verdicts (worth searching / beaten by whom) for
    /// the piece inspector — None until the champion has a capture, like
    /// `reduction`.
    pub verdicts: Option<Vec<optimizer::DominanceVerdict>>,
    /// Combinations the search will actually branch over (dominance-kept
    /// counts when available, plain pool counts otherwise). f64 — this can
    /// dwarf u64 on big vaults before reduction.
    pub combinations: f64,
}

/// The pool as the next run would build it — the Pool tab readout.
#[tauri::command]
pub async fn optimizer_pool_preview(
    app: tauri::AppHandle,
    account_id: Option<String>,
    champion_id: i64,
    settings: Value,
) -> Result<PoolPreview, String> {
    on_store(app, move |store| {
        let ui = read_settings(settings)?;
        let inputs = load_account_for(store, account_id, champion_id, ui.ascended())?;
        let faction = champion_faction(&inputs.acct, champion_id);
        let (pieces, fixed, report) =
            pool::build_pool(&inputs.acct, champion_id, faction, &ui, game_rules());

        let reduced = scored_ctx(&ui, &inputs.acct, champion_id).map(|(ctx, _)| {
            // Preview stays tolerant: an uncompilable damage config just
            // previews without it (the run itself errors loudly).
            let solver = tolerant_solver(ui, &inputs.acct, champion_id, &ctx);
            (
                optimizer::reduction_stats(&pieces, &fixed, set_defs(), &ctx, &solver),
                optimizer::dominance_verdicts(&pieces, &fixed, set_defs(), &ctx, &solver),
            )
        });
        let (reduction, verdicts) = match reduced {
            Some((r, v)) => (Some(r), Some(v)),
            None => (None, None),
        };
        // Branching factor the search will face: dominance-kept counts when the
        // capture allows reduction, plain pool counts otherwise.
        let mut combinations = 1.0f64;
        for &(slot, filtered) in &report.per_slot {
            let n = match &reduction {
                Some(red) => red.iter().find(|r| r.slot == slot).map(|r| r.kept).unwrap_or(0),
                None => filtered,
            };
            if n > 0 {
                combinations *= n as f64;
            }
        }
        Ok(PoolPreview { report, reduction, verdicts, combinations })
    })
    .await
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SellCandidates {
    /// Champions whose stored run config produced verdicts (settings row +
    /// stat capture) — the number of lenses that judged the vault.
    pub configs: usize,
    /// Pieces beaten under EVERY configured lens that considered them —
    /// kept by no config, worn by nobody, wanted by no locked build. The
    /// honest never-sell inverse (backlog F1d): a piece some config keeps,
    /// or that no config even judged, never reads as a sell candidate.
    pub candidates: Vec<i64>,
    /// Pieces a locked (target) build wants — the never-sell set (F5).
    pub never_sell: Vec<i64>,
}

/// The account-wide sell lens: every champion with stored optimizer
/// settings judges the vault through its own run config (same pool build +
/// dominance pass as the Pool tab), and only pieces that lose everywhere
/// qualify. Read-only; selling stays a manual, in-game act.
#[tauri::command]
pub async fn optimizer_sell_candidates(
    app: tauri::AppHandle,
    account_id: Option<String>,
) -> Result<SellCandidates, String> {
    on_store(app, move |store| {
        let mut inputs = load_account(store, account_id)?;
        let mut kept: HashSet<i64> = HashSet::new();
        let mut beaten: HashSet<i64> = HashSet::new();
        let mut configs = 0usize;
        for (champion_id, raw) in store.champion_settings(&inputs.account_id) {
            let Ok(ui) = serde_json::from_value::<UiSettings>(raw) else { continue };
            if let Some(raise) = ui.ascended() {
                raise_to_max(Arc::make_mut(&mut inputs.acct), champion_id, raise);
            }
            let Some((ctx, _)) = scored_ctx(&ui, &inputs.acct, champion_id) else {
                continue; // no stat capture — this config can't judge anything
            };
            let faction = champion_faction(&inputs.acct, champion_id);
            let (pieces, fixed, _report) =
                pool::build_pool(&inputs.acct, champion_id, faction, &ui, game_rules());
            // Tolerant like the pool preview: an uncompilable damage config
            // judges without its damage share rather than erroring the sweep.
            let solver = tolerant_solver(ui, &inputs.acct, champion_id, &ctx);
            configs += 1;
            // Kept-slot pieces are in every build this config produces.
            kept.extend(fixed.iter().map(|p| p.id));
            for v in optimizer::dominance_verdicts(&pieces, &fixed, set_defs(), &ctx, &solver) {
                match v.beaten_by {
                    Some(_) => {
                        beaten.insert(v.id);
                    }
                    None => {
                        kept.insert(v.id);
                    }
                }
            }
        }
        let worn: HashSet<i64> =
            inputs.acct.pieces.iter().filter(|p| p.owner.is_some()).map(|p| p.piece.id).collect();
        let never_sell = store.locked_build_piece_ids(&inputs.account_id);
        let never: HashSet<i64> = never_sell.iter().copied().collect();
        let mut candidates: Vec<i64> = beaten
            .iter()
            .filter(|id| !kept.contains(id) && !worn.contains(id) && !never.contains(id))
            .copied()
            .collect();
        candidates.sort_unstable();
        Ok(SellCandidates { configs, candidates, never_sell })
    })
    .await
}

/// Stops the active run (it returns its best-so-far, marked incomplete).
#[tauri::command]
pub fn optimizer_cancel(state: crate::games::OfWindow<OptimizerState>) {
    state.cancel.store(true, Ordering::SeqCst);
}

/// Parks the calling search thread while the soft-pause flag is up; a cancel
/// breaks the park (the run then ends normally). Returns the parked duration
/// so wall-clock accounting stays honest.
fn block_while_paused(paused: &AtomicBool, cancel: &AtomicBool) -> std::time::Duration {
    if !paused.load(Ordering::SeqCst) {
        return std::time::Duration::ZERO;
    }
    let parked = std::time::Instant::now();
    while paused.load(Ordering::SeqCst) && !cancel.load(Ordering::SeqCst) {
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
    parked.elapsed()
}

/// Soft-pauses (true) or resumes (false) the active run: the search thread
/// parks at its next progress poll — within moments, not instantly — and
/// resumes exactly where it stopped. No-op when nothing runs.
#[tauri::command]
pub fn optimizer_set_paused(state: crate::games::OfWindow<OptimizerState>, paused: bool) {
    state.paused.store(paused, Ordering::SeqCst);
    if let Ok(mut snap) = state.snapshot.lock() {
        snap.paused = paused && snap.running;
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StatCeilings {
    /// Per axis: the best (capped) total a single-stat run could reach, or
    /// null when the axis is infeasible / the scan was killed before it.
    pub values: [Option<f64>; optimizer::STATS],
    /// The best raw eHP an eHP-only run could reach (the pseudo-stat row).
    /// NO damage ceiling anymore: current gear
    /// rarely satisfies the scored reading (crit-hit presumes 100% C.RATE),
    /// so a damage Reachable/Current pair misleads — the Results tab's
    /// reference row is the honest comparison.
    pub ehp: Option<f64>,
    /// The eHP ghost hit its time budget: `ehp` is its best FOUND build —
    /// a true "reachable at least this" witness, not the proven ceiling
    /// (floored configs make the proof hours-hard; the UI renders "≥").
    pub ehp_lower_bound: bool,
    /// False when superseded or preempted by a run — discard, don't render.
    pub complete: bool,
}

/// The Stats tab's ceiling column: for EVERY axis, the maximum (capped)
/// total a build from the current pool can reach when only that stat is
/// scored — same slots, floors, required sets and mastery theorycraft as a
/// real run (`stat_potentials`' ghosts, surfaced). Runs on a blocking
/// thread; a newer request OR a starting Optimize run bumps the generation
/// and the scan dies at its next bound check.
#[tauri::command]
pub async fn optimizer_stat_ceilings(
    state: crate::games::OfWindow<OptimizerState>,
    app: tauri::AppHandle,
    account_id: Option<String>,
    champion_id: i64,
    settings: Value,
    // Which tier to compute: "stats" | "ehp" | None = both. The UI chains
    // stats first so the instant cells never wait
    // behind the time-capped eHP ghost. There is NO damage tier (same day — see StatCeilings).
    part: Option<String>,
) -> Result<StatCeilings, String> {
    let part = part.unwrap_or_default();
    let (run_stats, run_ehp) = match part.as_str() {
        "stats" => (true, false),
        "ehp" => (false, true),
        _ => (true, true),
    };
    let ui = read_settings(settings)?;
    // One counter per tier (see `OptimizerState`): the "ehp" leg is chained
    // AFTER the "stats" leg by the same caller, so sharing a tag would let
    // it cancel the scan it was chained behind. A both-tiers call ("" / None)
    // owns both tags, since it performs both scans.
    let gen = if run_stats { state.ceilings_gen.clone() } else { state.ceilings_ehp_gen.clone() };
    let my_gen = gen.fetch_add(1, Ordering::SeqCst) + 1;
    // A combined call still supersedes any lone eHP scan it is about to redo.
    if run_stats && run_ehp {
        state.ceilings_ehp_gen.fetch_add(1, Ordering::SeqCst);
    }
    let running = state.running.clone();
    // The decode (on a cache miss) and the pool build go to the blocking
    // thread with the scan (`on_store`): inline they held a runtime worker.
    on_store(app, move |store| {
        let inputs = load_account_for(store, account_id, champion_id, ui.ascended())?;
        // Reachable ceilings must be read in the SAME fight the run scores, or
        // the Stats tab's "Reachable" column disagrees with every build.
        let Some((ctx, _)) = scored_ctx(&ui, &inputs.acct, champion_id) else {
            // No capture — nothing to compute, and that IS the final answer.
            return Ok(StatCeilings {
                values: [None; optimizer::STATS],
                ehp: None,
                ehp_lower_bound: false,
                complete: true,
            });
        };
        let faction = champion_faction(&inputs.acct, champion_id);
        let (pieces, fixed, _report) =
            pool::build_pool(&inputs.acct, champion_id, faction, &ui, game_rules());
        let solver = scored_solver(ui, &inputs.acct, champion_id, &ctx, None);
        let scan = move || {
            let keep = || gen.load(Ordering::SeqCst) == my_gen && !running.load(Ordering::SeqCst);
            let mut out = StatCeilings {
                values: [None; optimizer::STATS],
                ehp: None,
                ehp_lower_bound: false,
                complete: false,
            };
            let base_ghost = {
                let mut g = solver.clone();
                g.ehp_weight = 0.0;
                g.damage = None;
                g.potentials = [1.0; optimizer::STATS];
                g.ehp_potential = 1.0;
                g.tie_breakers = Vec::new();
                g.top_n = 1;
                for rule in g.rules.iter_mut() {
                    rule.weight = 0.0;
                }
                g
            };
            if run_stats {
                // Anomalous axes no pool piece carries can't move — their ceiling
                // is honestly 0 without paying a ghost search each (the axis-space
                // widening must not double the Reachable column's cost; classic
                // axes always run, the champion's own sheet contributes there).
                let mut anom_supported = [false; optimizer::STATS];
                for p in pieces.iter().chain(fixed.iter()) {
                    for l in &p.lines {
                        anom_supported[l.stat] = true;
                    }
                }
                for s in 0..optimizer::STATS {
                    if s >= optimizer::ANOM && !anom_supported[s] {
                        out.values[s] = Some(0.0);
                        continue;
                    }
                    if !keep() {
                        return out;
                    }
                    let mut ghost = base_ghost.clone();
                    ghost.rules[s].weight = 1.0;
                    // One ghost on a floored config is the hard exact search (hours):
                    // an unbounded one held the whole column for minutes, and its
                    // scan ran on past every re-request until the next bound check.
                    // Time-capped like the eHP ghost below, on the same 5 s
                    // panel budget (the run's own ghosts have none: 18 slow axes
                    // held one Stats tab for minutes). A
                    // capped axis leaves its own cell empty, a cancel still
                    // discards the scan.
                    let started = std::time::Instant::now();
                    let ghost_out = optimizer::optimize_ghost(
                        &pieces,
                        &fixed,
                        set_defs(),
                        &ctx,
                        &ghost,
                        |_| keep() && started.elapsed() < optimizer::CURVE_GHOST_BUDGET,
                    );
                    if !ghost_out.complete {
                        if !keep() {
                            return out;
                        }
                        continue; // capped: no proven ceiling, the cell stays empty
                    }
                    // Single unit weight over unit divisors: the score IS the
                    // capped achievable total on this axis.
                    out.values[s] = ghost_out.builds.first().map(|b| b.score);
                }
            }
            // The curved pseudo-stat rows are TIME-capped: with floors + a
            // damage share those ghosts ARE the hard exact search (the
            // Siegfrund double floor proves in hours), and one intractable
            // ghost must not discard the whole Reachable column
            // ("Reachable isn't calculated"). A capped ghost
            // leaves its own cell empty; a generation-bump cancel still
            // discards the scan. The budget itself lives with the optimizer's
            // other ghost wall (`optimizer::CURVE_GHOST_BUDGET`), shared with
            // ceilings_bench so the bench measures the wall the panel has.
            use optimizer::CURVE_GHOST_BUDGET;
            // The eHP pseudo-stat's row: best raw eHP an eHP-only run reaches.
            if run_ehp {
                if !keep() {
                    return out;
                }
                let mut ghost = base_ghost.clone();
                ghost.ehp_weight = 1.0;
                let started = std::time::Instant::now();
                let ghost_out =
                    optimizer::optimize_ghost(&pieces, &fixed, set_defs(), &ctx, &ghost, |_| {
                        keep() && started.elapsed() < CURVE_GHOST_BUDGET
                    });
                if !ghost_out.complete {
                    if !keep() {
                        return out; // cancelled — discard
                    }
                    // Capped: the best FOUND build is still a true achievability
                    // witness — report it as a lower bound (UI shows "≥").
                    out.ehp = ghost_out.builds.first().map(|b| b.score);
                    out.ehp_lower_bound = out.ehp.is_some();
                } else {
                    out.ehp = ghost_out.builds.first().map(|b| b.score);
                }
            }
            out.complete = true;
            out
        };
        Ok(scan())
    })
    .await
}

/// setKindId → ignore-DEF fraction per REPORTED set count (the ONE grant
/// evaluation lives in `pool::set_damage_grants` — the damage compile reads
/// the same numbers per skill). Builds report classic sets by COMPLETIONS
/// and variable sets by worn pieces, so the array here is indexed the same
/// way; the UI adds the champion's own IgnoreDefence stat. Display reading:
/// AoE-conditional grants (Monster Hunter) count as if the cast were AoE.
#[tauri::command]
pub fn optimizer_set_ignore_def() -> HashMap<i64, Vec<f64>> {
    let s = surface();
    let grants = pool::set_damage_grants(
        sets_json(),
        &s.battle.stat_roles.ignore_defence,
        crate::damage::corpus(),
        &s.battle.formula,
        true,
        // A display of what a set CAN grant: a full-HP stand-in fight.
        None,
    );
    let pieces_of: HashMap<i64, usize> = sets_json()
        .get("sets")
        .and_then(Value::as_array)
        .map(|arr| {
            arr.iter()
                .filter_map(|x| {
                    Some((
                        x.get("setKindId")?.as_i64()?,
                        x.get("pieces").and_then(Value::as_i64).unwrap_or(0).max(0) as usize,
                    ))
                })
                .collect()
        })
        .unwrap_or_default();
    grants
        .into_iter()
        .map(|g| {
            let per = pieces_of.get(&g.set).copied().unwrap_or(0);
            let arr: Vec<f64> = if per > 0 {
                // Classic set: reported count = completions → worn = c·per.
                (0..=SLOTS / per).map(|c| g.ig[(c * per).min(SLOTS)]).collect()
            } else {
                g.ig.to_vec() // variable set: reported count = worn pieces
            };
            (g.set, arr)
        })
        .collect()
}

/// The setKindIds whose SET SKILL the damage model actually resolved — the
/// grant contributes ignore-DEF or a damage multiplier at some worn count.
/// A proc set NOT listed here is one the score genuinely cannot read yet
/// (only its stat pieces count), which is what the Sets tooltip warns about.
/// Same single evaluation as `optimizer_set_ignore_def`, read for both
/// channels; AoE-conditional grants count as if the cast were AoE.
#[tauri::command]
pub fn optimizer_scored_proc_sets() -> Vec<i64> {
    let s = surface();
    pool::set_damage_grants(
        sets_json(),
        &s.battle.stat_roles.ignore_defence,
        crate::damage::corpus(),
        &s.battle.formula,
        true,
        None,
    )
    .into_iter()
    // `set_damage_grants` already drops all-zero rows, but a set can land
    // here on its STAT ignore-DEF alone — the skill channel is what the
    // tooltip claims, so re-check both explicitly rather than assume.
    .filter(|g| g.ig.iter().any(|&v| v > 0.0) || g.dmg_mul.iter().any(|&v| v > 0.0))
    .map(|g| g.set)
    .collect()
}

/// Damage profiles of the champion's damaging active skills in the given
/// Scenario, in A1/A2/… order — the Damage row's skill picker: per skill
/// its formulas, the gear axes its damage owns, whether the estimate is
/// partial, and (when not scoreable) the user-language reason.
#[tauri::command]
pub async fn optimizer_skill_profile(
    app: tauri::AppHandle,
    account_id: Option<String>,
    champion_id: i64,
    // The run's own settings — the picker reads the SAME fight and sheet the
    // run scores, grant stat fold included.
    settings: Value,
) -> Result<Vec<pool::SkillProfileRow>, String> {
    on_store(app, move |store| {
        let ui = read_settings(settings)?;
        let damage = ui.damage.clone().ok_or_else(no_damage_scenario)?;
        let inputs = load_account_for(store, account_id, champion_id, ui.ascended())?;
        // The picker lists BOTH forms, so it needs both sheets. A sync captures
        // form 2 for every Mythical whether or not she has ever transformed
        // (`capture_oracle_forms` — one extra read-only oracle call per Mythical),
        // so a missing alt sheet means an account last synced by the code that
        // predates that, not a champion who never changed shape. A form without a
        // capture is still not an error here (it was, while the picker showed one
        // form): its rows are listed, and each says why it carries no number.
        let ctx_of = |f: u32| {
            let ui = UiSettings { form: f, ..ui.clone() };
            scored_ctx(&ui, &inputs.acct, champion_id).map(|(ctx, _)| ctx)
        };
        // The form ON SCREEN must have a capture, though — the whole Damage row
        // is scored against it, and the alert the page shows says exactly this.
        if ctx_of(ui.form).is_none() {
            return Err(no_capture(&ui));
        }
        Ok(pool::skill_profiles(
            &damage_ctx(context_bonus(&ui).ignore_def),
            &inputs.acct,
            champion_id,
            &ctx_of,
            &damage,
            pool::NOT_SCOREABLE_NO_ALT_CAPTURE,
            ui.form,
        ))
    })
    .await
}

/// One champion's best damaging skill against the roster-wide enemy.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RosterDamageRow {
    pub champion_id: i64,
    /// Expected damage of the champion's STRONGEST damaging skill, on the
    /// gear she wears now.
    pub damage: f64,
    /// Which skill that was — the strongest, not A1 (the app's usual
    /// fallback), so the number can be explained.
    pub skill_type_id: i64,
    /// The winning skill's kit position (0 = A1) — the label the UI shows.
    pub kit_index: usize,
    /// The estimate misses a contribution the probe could not resolve, so
    /// it is a FLOOR. Carried per champion because the honest thing to do
    /// with a floor is mark it, not hide the row.
    pub partial: bool,
}

/// The roster-wide damage sweep's answer.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RosterDamage {
    pub rows: Vec<RosterDamageRow>,
    /// False when a newer request or a starting run preempted the sweep —
    /// `rows` is then a partial answer. Same contract as `StatCeilings`:
    /// discard rather than render a half-roster as if it were the roster.
    pub complete: bool,
}

/// EVERY champion's strongest damaging skill, as expected damage on the gear
/// she wears — the number the roster surfaces show beside her stats.
///
/// Three deliberate choices, all of them the caller's:
///  - **Strongest, not A1.** `compile_damage`'s own fallback is positional,
///    and A1 is very often not the hit that matters. Every damaging skill in
///    the champion's kit is compiled and the best `value()` wins. Crit,
///    mitigation, set grants and the AoE gate are all per-skill, so ranking
///    on anything cheaper than a full compile would rank the wrong skill.
///  - **`CritMode::Avg`.** "What she would actually do" is the expected hit
///    at her real C.RATE — not the optimizer's default `crit` reading, which
///    presumes the crit and reads no C.RATE at all. These two numbers
///    therefore disagree on purpose; this one answers "how hard does she
///    hit", the Results column answers "how good is this gear".
///  - **The caller's enemy.** One enemy for the whole roster, so the column
///    compares champions rather than each champion's own scenario. The
///    frontend passes the Settings-screen defaults over `DEFAULT_ENEMY`
///    (`enemyDefaults`), which keeps that overlay in one place.
///
/// Cost is real — one probe sweep per damaging skill per champion — so this
/// runs on a blocking thread and dies at the next champion when a newer
/// request lands or a run starts, exactly like `optimizer_stat_ceilings`.
///
/// It is also why `champion_ids` exists. Equipping gear changes ONE champion's
/// number, and re-sweeping a 1600-champion roster to learn that was seconds of
/// native work per equip. The caller names who actually
/// changed and pays for those alone.
#[tauri::command]
pub async fn optimizer_roster_damage(
    state: crate::games::OfWindow<OptimizerState>,
    store: State<'_, Store>,
    account_id: Option<String>,
    // The fight every champion is measured in. The skill pick and crit mode
    // inside it are overridden per champion (see above); everything else —
    // the enemy, the shields, the HP at cast, the board counts — is the
    // caller's scenario and is used as given.
    damage: pool::UiDamageConfig,
    // Aura + area, so the sheet reads the same fight the number claims.
    context: Option<pool::UiContext>,
    // WHICH champions to sweep. `None` = the whole roster (a first read, or a
    // change to the enemy, which moves every number). `Some(ids)` = only these
    // — the champions whose own damage inputs actually moved since the last
    // answer, which after equipping one champion is exactly one of them.
    //
    // The caller decides that, because the caller is what holds the previous
    // answer: the store cannot tell "her gear changed" from "the sync ran".
    // An empty list is honest and cheap — nothing to recompute, no rows.
    champion_ids: Option<Vec<i64>>,
) -> Result<RosterDamage, String> {
    let my_gen = state.roster_damage_gen.fetch_add(1, Ordering::SeqCst) + 1;
    let gen = state.roster_damage_gen.clone();
    let running = state.running.clone();
    let inputs = load_account(&store, account_id)?;
    let bonus = pool::context_bonus(&context.unwrap_or_default(), area_tracks());
    tauri::async_runtime::spawn_blocking(move || {
        let cc = damage_ctx(bonus.ignore_def);
        let curve = ehp_curve();
        // A newer request supersedes this one, and a starting search outranks
        // it outright — a roster sweep must never compete with the run the
        // user is actually waiting on.
        let keep = || gen.load(Ordering::SeqCst) == my_gen && !running.load(Ordering::SeqCst);
        let mut rows = Vec::new();
        let mut complete = true;
        let only: Option<std::collections::HashSet<i64>> =
            champion_ids.map(|ids| ids.into_iter().collect());
        for ch in &inputs.acct.champions {
            if only.as_ref().is_some_and(|set| !set.contains(&ch.id)) {
                continue;
            }
            if !keep() {
                complete = false;
                break;
            }
            // Her own form and masteries: this is a reading of the champion
            // as she IS, so nothing is theorycrafted here.
            let Some((mut ctx, mut current)) =
                pool::champion_ctx(&inputs.acct, ch.id, mastery_defs(), None, 1)
            else {
                continue; // no stat capture — no honest number to give
            };
            pool::apply_context_bonus(&mut ctx, &mut current, &bonus);
            let worn = worn_sets_of(&inputs.acct, ch.id);
            let mut best: Option<RosterDamageRow> = None;
            // Only the base form's scoreable casts compete: the sweep ranks
            // champions as they stand, and the picker's other rows (passives,
            // non-damaging casts, the alt form) carry no number by design.
            let ctx_of = |f: u32| (f == 1).then(|| ctx.clone());
            for row in pool::skill_profiles(&cc, &inputs.acct, ch.id, &ctx_of, &damage, "", 1)
                .iter()
                .filter(|r| r.form == 1 && r.active && r.profile.linear.is_some())
            {
                let mut cfg = damage.clone();
                cfg.skill_type_id = Some(row.profile.skill_id);
                cfg.crit_mode = optimizer::CritMode::Avg;
                // A skill the probe cannot linearize simply does not compete;
                // one that fails to compile is not an error for the sweep —
                // the champion's OTHER skills may still answer.
                let Ok(d) = pool::compile_damage(
                    &cfg,
                    &cc,
                    &inputs.acct,
                    ch.id,
                    &ctx,
                    1,
                    None,
                    None,
                    None,
                    None,
                    None,
                ) else {
                    continue;
                };
                let (ig, amp) = d.mods_at(&worn, &current);
                let value = d.value(&current, ig, amp, &curve);
                if !value.is_finite() {
                    continue;
                }
                if best.as_ref().is_none_or(|b| value > b.damage) {
                    best = Some(RosterDamageRow {
                        champion_id: ch.id,
                        damage: value,
                        skill_type_id: row.profile.skill_id,
                        kit_index: row.kit_index,
                        partial: row.profile.partial,
                    });
                }
            }
            if let Some(b) = best {
                rows.push(b);
            }
        }
        Ok(RosterDamage { rows, complete })
    })
    .await
    .map_err(appconfig::internal)?
}

/// The Scenario tab's Combat-effects rows (proposal §3): the champion's
/// battle-proc mastery grants with their damage channels, flat riders vs
/// the given enemy, and the chance that seeds each Never/%/Always control
/// (SSOT override over decoded corpus chance).
#[tauri::command]
pub async fn optimizer_effect_rows(
    app: tauri::AppHandle,
    account_id: Option<String>,
    champion_id: i64,
    // The run's own settings — the rows read the same fight the run scores
    // and the blessing and relic it will SCORE, not the ones she wears.
    settings: Value,
) -> Result<Vec<pool::ChampionEffectRow>, String> {
    on_store(app, move |store| {
        let ui = read_settings(settings)?;
        let damage = ui.damage.as_ref().ok_or_else(no_damage_scenario)?;
        let inputs = load_account_for(store, account_id, champion_id, ui.ascended())?;
        let (ctx, _) = grant_ctx(&ui, &inputs.acct, champion_id).ok_or_else(|| no_capture(&ui))?;
        Ok(pool::effect_rows_for_ui(
            &damage_ctx(context_bonus(&ui).ignore_def),
            &inputs.acct,
            champion_id,
            &ctx,
            damage,
            ui.masteries.as_deref(),
            ui.blessing_id,
            ui.relic_id,
            ui.relic_level,
            ui.stone_picks.as_deref(),
            ui.form,
        ))
    })
    .await
}

#[derive(Debug, Deserialize)]
pub struct ParityInput {
    pub pieces: Vec<Piece>,
    pub base: [f64; optimizer::STATS],
    #[serde(default = "default_amplifier")]
    pub set_amplifier: f64,
}
fn default_amplifier() -> f64 {
    1.0
}

/// Our gear model over a concrete piece list — the number the Champion tab
/// holds against the stored oracle `CalcArtifactsBonus` capture (0.0-error
/// bar per stat). Set definitions come from the embedded corpus, same as a
/// run.
#[tauri::command]
pub fn optimizer_gear_bonus(input: ParityInput) -> [f64; optimizer::STATS] {
    let refs: Vec<&Piece> = input.pieces.iter().collect();
    optimizer::gear_bonus(&refs, set_defs(), &input.base, input.set_amplifier)
}

/// One finished build as the frontend hands it back for re-derivation: the
/// gear it names (with the theorycraft tags the run chose) and its score,
/// which travels through untouched.
// No `rename_all`: this IS the wire `Build` (snake_case fields), coming back.
#[derive(Debug, Clone, Deserialize)]
pub struct RetotalBuild {
    pub score: f64,
    pub piece_ids: Vec<i64>,
    #[serde(default)]
    pub ascends: Vec<Option<String>>,
    #[serde(default)]
    pub shapes: Vec<Option<optimizer::PieceShape>>,
    /// Which alternative produced it — carried through, the solver knows
    /// nothing of either stack.
    #[serde(default)]
    pub setup: Option<u32>,
    #[serde(default)]
    pub grant: Option<u32>,
}

/// A build re-derived on another champion sheet: same gear, the
/// sheet-dependent numbers recomputed, the score the run's own (or read
/// against its potentials, when those are handed in).
// Serialized exactly like the solver's `Build`, so the frontend renders it
// with the same code.
#[derive(Debug, Clone, Serialize)]
pub struct RetotaledBuild {
    pub score: f64,
    pub piece_ids: Vec<i64>,
    pub ascends: Vec<Option<String>>,
    pub shapes: Vec<Option<optimizer::PieceShape>>,
    pub totals: [f64; optimizer::STATS],
    pub gear: [f64; optimizer::STATS],
    pub sets: Vec<(i64, u32)>,
    pub damage: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub setup: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub grant: Option<u32>,
}

/// What `optimizer_retotal_builds` hands back: the builds on the new sheet,
/// and the reference row's expected damage on it (the row's stat totals the
/// frontend reads off the captured sheets itself, as it always has).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RetotalResult {
    pub builds: Vec<RetotaledBuild>,
    pub current_damage: Option<f64>,
}

/// The builds of a finished run, RE-DERIVED on the champion sheet the settings
/// name now — the metamorph form above all (switching
/// forms changes the base stats, and that is what the Results table stands
/// on). Same gear, same ranking; totals, gear bonus, sets and expected damage
/// come out of the very functions the search used, on the new sheet. Percent
/// lines multiply the base, so this cannot be a frontend shift of the numbers.
///
/// A piece the run scored as a theorycraft variant is looked up in the pool
/// as the settings build it now (same tags); a piece no longer in the pool at
/// all — worn by someone else since, filtered out — falls back to its real
/// state, so a build never loses a slot. A piece the account no longer holds
/// at all (sold since a team saved it) is read from `gone`, the caller's
/// snapshot of it (`TeamGearEntry.pieces`). A score reads against a run's own
/// potentials, which only a full run establishes: handed those (the team's
/// saved gear beside that run's builds), each build is scored on them, the way
/// [`optimizer_score_worn`] scores the worn gear; without them the scores
/// travel through untouched.
#[tauri::command]
pub async fn optimizer_retotal_builds(
    app: tauri::AppHandle,
    account_id: Option<String>,
    champion_id: i64,
    settings: Value,
    builds: Vec<RetotalBuild>,
    gone: Vec<Piece>,
    potentials: Option<optimizer::Potentials>,
) -> Result<RetotalResult, String> {
    on_store(app, move |store| {
        let ui = read_settings(settings)?;
        let inputs = load_account_for(store, account_id, champion_id, ui.ascended())?;
        let (ctx, current) =
            scored_ctx(&ui, &inputs.acct, champion_id).ok_or_else(|| no_capture(&ui))?;
        let faction = champion_faction(&inputs.acct, champion_id);
        let (pool_pieces, fixed, _report) =
            pool::build_pool(&inputs.acct, champion_id, faction, &ui, game_rules());
        let damage = compiled_damage(&ui, &inputs.acct, champion_id, &ctx)?;
        let curve = ehp_curve();
        let mut solver = scored_solver(ui, &inputs.acct, champion_id, &ctx, damage.clone());
        if let Some(p) = &potentials {
            p.apply_to(&mut solver);
        }
        // The run's own set definitions: a set's damage-taken cut and shield
        // are part of the totals, as on the builds the search reported.
        let sets = optimizer::sets_for_run(set_defs(), &solver, &ctx);
        let candidates: Vec<&Piece> = pool_pieces.iter().chain(fixed.iter()).collect();
        // The vault wins over a snapshot: it is the later word on the same piece.
        let real: HashMap<i64, &Piece> = gone
            .iter()
            .map(|p| (p.id, p))
            .chain(inputs.acct.pieces.iter().map(|p| (p.piece.id, &p.piece)))
            .collect();
        // The reference row's damage on this sheet (as the run reports it).
        let worn_now = worn_sets_of(&inputs.acct, champion_id);
        let current_damage = worn_damage(damage.as_ref(), &worn_now, &current);
        let builds = builds
            .into_iter()
            .map(|b| {
                let picked: Vec<&Piece> = b
                    .piece_ids
                    .iter()
                    .enumerate()
                    .filter_map(|(i, id)| {
                        let asc = b.ascends.get(i).cloned().flatten();
                        let shape = b.shapes.get(i).copied().flatten();
                        candidates
                            .iter()
                            .copied()
                            .find(|p| p.id == *id && p.ascend_variant == asc && p.shape == shape)
                            .or_else(|| real.get(id).copied())
                    })
                    .collect();
                // Reported the way the search reports a build.
                let (totals, gear) = optimizer::reported_sheet(&picked, &sets, &ctx);
                let worn = optimizer::worn_sets(&picked);
                let damage = damage.as_ref().map(|d| {
                    let (ig, amp) = d.mods_at(&worn, &totals);
                    d.value(&totals, ig, amp, &curve)
                });
                RetotaledBuild {
                    score: match potentials {
                        Some(_) => optimizer::score_sheet(&totals, &solver, &worn),
                        None => b.score,
                    },
                    piece_ids: picked.iter().map(|p| p.id).collect(),
                    ascends: picked.iter().map(|p| p.ascend_variant.clone()).collect(),
                    shapes: picked.iter().map(|p| p.shape).collect(),
                    totals,
                    gear,
                    sets: optimizer::completed_sets(&picked, &sets),
                    damage,
                    setup: b.setup,
                    grant: b.grant,
                }
            })
            .collect();
        Ok(RetotalResult { builds, current_damage })
    })
    .await
}

/// The CURRENTLY WORN gear's score, re-derived against a finished run's own
/// divisors.
///
/// The reference row's score is a FRACTION OF WHAT IS REACHABLE, and only a
/// run's ghost pass establishes that divisor — which is why `RunResult`
/// carries it and `optimizer_retotal_builds` refuses to re-derive scores.
/// But the row describes gear that MOVES: equipping a build (from the Results
/// card, the queue rail, or the queue's own auto-equip) changes the very
/// loadout the row is about, and the stored number then describes gear the
/// champion no longer wears — while the headline and the gain go on dividing
/// by it.
///
/// So the potentials ride out of the run, and this scores one sheet against
/// them: the same `score_sheet` the search maximizes, on the oracle-exact
/// current sheet plus the sets she wears NOW. Same settings in, same divisors
/// installed, so the answer is directly comparable with the builds beside it.
///
/// The caller owns the question of WHEN that is honest: potentials measure
/// one pool under one set of rules, so a caller whose settings have moved
/// past the run's must not ask (the frontend shows the dash instead). This
/// command only promises to score the sheet it is given against the divisors
/// it is handed.
#[tauri::command]
pub async fn optimizer_score_worn(
    app: tauri::AppHandle,
    account_id: Option<String>,
    champion_id: i64,
    settings: Value,
    potentials: optimizer::Potentials,
) -> Result<f64, String> {
    on_store(app, move |store| {
        let ui = read_settings(settings)?;
        let inputs = load_account_for(store, account_id, champion_id, ui.ascended())?;
        let (ctx, current) =
            scored_ctx(&ui, &inputs.acct, champion_id).ok_or_else(|| no_capture(&ui))?;
        let damage = compiled_damage(&ui, &inputs.acct, champion_id, &ctx)?;
        let mut solver = scored_solver(ui, &inputs.acct, champion_id, &ctx, damage);
        // The run's own divisors, not a fresh ghost pass: re-ghosting here would
        // measure a DIFFERENT pool (her new gear is worn now, and worn gear moves
        // in and out of the searched pool), so the row would stop being
        // comparable with the builds listed beside it — which is the one thing
        // the reference row exists to be.
        potentials.apply_to(&mut solver);
        // What she wears RIGHT NOW — the whole point of the call.
        let worn_now = worn_sets_of(&inputs.acct, champion_id);
        Ok(optimizer::score_worn_sheet(&current, &solver, &worn_now))
    })
    .await
}

/// The set counts of the gear a champion is WEARING, as the account stands.
///
/// Spelled ONCE because four readings depend on describing the same loadout:
/// the reference row's score and its expected damage in a run, the re-totalled
/// row after a form switch, the re-scored row when her gear moves, and the
/// roster damage sweep. A change to what counts as worn applied to one copy
/// and not the others makes a row's score and its damage describe different
/// gear, with nothing failing to compile to say so.
fn worn_sets_of(acct: &pool::DecodedAccount, champion_id: i64) -> Vec<(i64, u32)> {
    optimizer::worn_sets(
        &acct
            .pieces
            .iter()
            .filter(|p| p.owner == Some(champion_id))
            .map(|p| &p.piece)
            .collect::<Vec<_>>(),
    )
}

/// The reference row's damage: the oracle-exact current sheet under the sets
/// she wears; None where the run scores no damage.
fn worn_damage(
    damage: Option<&optimizer::DamageObjective>,
    worn: &[(i64, u32)],
    current: &[f64; optimizer::STATS],
) -> Option<f64> {
    let d = damage?;
    let (ig, amp) = d.mods_at(worn, current);
    Some(d.value(current, ig, amp, &ehp_curve()))
}

#[cfg(test)]
mod tests {
    use gamelink::surface::surface;
    use optimizer::pool::{AnomDirection, EnemyKind, UiEnemy};

    fn enemy(kind: Option<EnemyKind>, dungeon: bool) -> UiEnemy {
        UiEnemy {
            live_arena: false,
            hp: 100_000.0,
            def: 3000.0,
            level: 60,
            atk: 0.0,
            spd: 0.0,
            res: 0.0,
            acc: 0.0,
            hits_aoe: false,
            kind,
            dungeon,
            def_destroyed: 0.0,
            cruelty: 0.0,
            ignore_def: 0.0,
            hp_frac: 1.0,
            max_hp_cap: None,
            max_hp_cap_flat: None,
            max_hp_cap_flat_is_initial: false,
        }
    }

    /// `UiEnemy::anom_axes` transcribes the SSOT's content/direction table
    /// as id arithmetic (the optimizer crate parses no surface), so that
    /// assumption is pinned HERE, where the surface IS parsed: for every
    /// anomalous stat, the axis the solver would fold must be the axis the
    /// SSOT's own id maps to. A game update that renumbers or reorders
    /// `anomalousStatKinds` fails this instead of silently folding the
    /// wrong stat.
    #[test]
    fn anom_axes_match_the_ssot_content_direction_table() {
        let kinds = &surface().artifacts.anomalous_stat_kinds;
        assert_eq!(kinds.len(), 8, "SSOT must still carry all eight");
        // Every (kind, dungeon) scenario, against the SSOT read directly.
        for kind in [None, Some(EnemyKind::Boss), Some(EnemyKind::Wave), Some(EnemyKind::Pvp)] {
            for dungeon in [false, true] {
                let e = enemy(kind, dungeon);
                let contents: Vec<&str> = match kind {
                    None => vec![],
                    Some(EnemyKind::Boss) => vec!["pve", "boss"],
                    Some(EnemyKind::Wave) => vec!["pve"],
                    Some(EnemyKind::Pvp) => vec!["pvp"],
                };
                // No kind chosen folds nothing, dungeon flag or not.
                let contents: Vec<&str> = if contents.is_empty() {
                    contents
                } else if dungeon {
                    [contents, vec!["dungeon"]].concat()
                } else {
                    contents
                };
                for (direction, dir) in
                    [("dealt", AnomDirection::Dealt), ("taken", AnomDirection::Taken)]
                {
                    let mut want: Vec<usize> = kinds
                        .iter()
                        .filter(|(_, k)| {
                            k.direction == direction && contents.contains(&k.content.as_str())
                        })
                        .filter_map(|(id, _)| {
                            id.parse::<i64>().ok().and_then(optimizer::stat_id_to_axis)
                        })
                        .collect();
                    want.sort_unstable();
                    assert_eq!(
                        e.anom_axes(dir),
                        want,
                        "kind {kind:?} dungeon={dungeon} direction={direction}"
                    );
                }
            }
        }
    }

    /// A gemstone moves the numbers a run scores, on the relic she wears and
    /// on a theorycrafted one alike: a damage gemstone the skill's form, a
    /// damage-taken one eHP, a stat one her sheet, a boss one only against a
    /// boss and a Live Arena one only there. Ids are made up; kinds are the
    /// corpus's (relics.json `stones`).
    #[test]
    fn gemstones_move_the_score_on_any_relic() {
        use optimizer::pool;
        use serde_json::json;
        // Gemstone kinds: Foekiller (+5% damage), Boss Slayer (+10% against
        // a boss), Weakening Resolve (10% less damage taken), Self Control
        // (+100 RES, Live Arena).
        let (foekiller, boss_slayer, weakening, self_control) = (37, 80, 51, 95);
        let account = |relic: serde_json::Value| {
            pool::decode_account(
                &json!({ "artifacts": [] }),
                &json!({ "champions": [{ "id": 1, "typeId": 1516, "grade": 6, "level": 60,
                                         "rarity": 4, "relic": relic }] }),
                &json!({ "heroes": { "1": {
                    "base": { "Attack": 1000.0, "Health": 15000.0, "Defence": 1000.0, "Speed": 100.0 },
                    "total": { "Attack": 0.0 },
                    "artifacts": { "Attack": 0.0 },
                } } }),
                &json!({}),
                super::game_rules(),
            )
        };
        let bare = account(serde_json::Value::Null);
        // She wears relic kind 1 with a Foekiller in its Circle slot.
        let worn = account(json!({ "id": 7, "typeId": 1, "level": 0, "activated": true,
            "stones": [{ "shape": "Circle", "typeId": foekiller }, { "shape": "Square" }] }));
        let cfg = |enemy: serde_json::Value| -> pool::UiDamageConfig {
            serde_json::from_value(
                json!({ "priority": 100.0, "skillTypeId": 15101, "enemy": enemy }),
            )
            .unwrap()
        };
        let wave = json!({ "hp": 100000.0, "def": 3000.0, "level": 60, "atk": 0.0 });
        let boss =
            json!({ "hp": 100000.0, "def": 3000.0, "level": 60, "atk": 0.0, "kind": "boss" });
        let cc = super::damage_ctx(0.0);
        let score = |acct: &pool::DecodedAccount,
                     enemy: &serde_json::Value,
                     relic: Option<i64>,
                     picks: Option<&[Option<i64>]>| {
            let (ctx, _) = pool::champion_ctx(acct, 1, &[], None, 1).unwrap();
            pool::compile_damage(
                &cfg(enemy.clone()),
                &cc,
                acct,
                1,
                &ctx,
                1,
                None,
                None,
                relic,
                None,
                picks,
            )
            .unwrap()
            .coeff[1]
        };
        let near = |a: f64, b: f64| (a - b).abs() < 1e-9 * b.abs().max(1.0);
        let base = score(&bare, &wave, None, None);
        assert!(base > 0.0);
        // Worn: the Foekiller she wears counts, and emptying its slot drops it.
        let wearing = score(&worn, &wave, None, None);
        let relic_alone = score(&worn, &wave, None, Some(&[Some(0)]));
        assert!(near(wearing, relic_alone * 1.05), "{wearing} vs {relic_alone}");
        // A picked relic she does not wear: only its picks count.
        let picked = score(&bare, &wave, Some(2), None);
        let two = score(&bare, &wave, Some(2), Some(&[Some(foekiller), Some(foekiller)]));
        assert!(near(two, picked * 1.10), "two of a kind add up: {two} vs {picked}");
        // Boss Slayer: only against a boss.
        let slayer = [Some(boss_slayer)];
        assert!(near(score(&bare, &wave, Some(2), Some(&slayer)), picked));
        let boss_picked = score(&bare, &boss, Some(2), None);
        assert!(near(score(&bare, &boss, Some(2), Some(&slayer)), boss_picked * 1.10));

        // eHP and the sheet read the same rows.
        let ui = |picks: serde_json::Value, place: serde_json::Value| -> pool::UiSettings {
            serde_json::from_value(json!({
                "stats": [],
                "slots": {},
                "pool": { "othersGear": false, "excludedChampions": [], "excludedTags": [] },
                "search": { "topN": 10 },
                "damage": { "priority": 100.0, "skillTypeId": 15101,
                            // Self Control ramps with her cooldowns: a row the
                            // Scenario sets to Always counts its top.
                            "effects": { "4000094": { "mode": "always" } },
                            "enemy": { "hp": 100000.0, "def": 3000.0, "level": 60, "atk": 0.0, "place": place } },
                "relicId": 2,
                "stonePicks": picks,
            }))
            .unwrap()
        };
        let (ctx, _) = pool::champion_ctx(&bare, 1, &[], None, 1).unwrap();
        let taken = |picks: serde_json::Value| {
            pool::apply_grant_ehp(&cc, &bare, 1, &ctx, &mut ui(picks, serde_json::Value::Null))
        };
        assert!(near(taken(json!(null)), 1.0));
        assert!(near(taken(json!([weakening])), 0.9), "{}", taken(json!([weakening])));
        let added = |place: serde_json::Value| {
            let (mut ctx, _) = pool::champion_ctx(&bare, 1, &[], None, 1).unwrap();
            let before: f64 = ctx.grant_points.iter().sum();
            pool::apply_grant_stats(&cc, &bare, 1, &mut ctx, &ui(json!([self_control]), place));
            ctx.grant_points.iter().sum::<f64>() - before
        };
        assert!(
            near(added(json!({ "t": "liveArena" })), 100.0),
            "{}",
            added(json!({ "t": "liveArena" }))
        );
        assert!(near(added(serde_json::Value::Null), 0.0));
    }

    /// The rotation's default reading on real kits: a skill with a cooldown
    /// is cast as soon as it is ready, A1 takes the turns left over, and a
    /// cast that deals no damage still uses its turns. A Mythical's two forms
    /// share her turns. A rotation scores the casts-weighted sum of the
    /// skills' linear forms.
    #[test]
    fn a_rotation_reads_cooldowns_and_sums_the_skills() {
        use optimizer::pool;
        use serde_json::json;
        let champ = |type_id: i64| {
            pool::decode_account(
                &json!({ "artifacts": [] }),
                &json!({ "champions": [{ "id": 1, "typeId": type_id, "grade": 6, "level": 60, "rarity": 4 }] }),
                &json!({ "heroes": { "1": {
                    "base": { "Attack": 1000.0, "Health": 15000.0, "Defence": 1000.0, "Speed": 100.0 },
                    "total": { "Attack": 0.0 },
                    "artifacts": { "Attack": 0.0 },
                } } }),
                &json!({}),
                super::game_rules(),
            )
        };
        let cfg = |rotation: serde_json::Value| -> pool::UiDamageConfig {
            serde_json::from_value(json!({
                "priority": 100.0,
                "enemy": { "hp": 100000.0, "def": 3000.0, "level": 60, "atk": 0.0 },
                "rotation": rotation,
            }))
            .unwrap()
        };
        let cc = super::damage_ctx(0.0);
        let near = |a: f64, b: f64| (a - b).abs() < 1e-9;

        // Kael 1516, every book read: Acid Rain every 3 turns, Disintegrate
        // every 4 (5 less its cooldown book), Dark Bolt the rest = 5/12.
        let kael = champ(1516);
        let ch = &kael.champions[0];
        let casts = pool::rotation_casts(&cc, ch, &cfg(json!({})), 1);
        let of = |id: i64| casts.iter().find(|c| c.skill_id == id).unwrap().casts;
        assert!(near(of(15104), 1.0 / 3.0) && near(of(15103), 0.25), "{casts:?}");
        assert!(near(of(15101), 5.0 / 12.0), "{casts:?}");
        // A typed number replaces the reading for that skill alone.
        let casts = pool::rotation_casts(&cc, ch, &cfg(json!({ "casts": { "15103": 0.0 } })), 1);
        assert!(casts.iter().any(|c| c.skill_id == 15103 && c.casts == 0.0));

        // The score is the casts-weighted sum of each skill's own form.
        let (ctx, _) = pool::champion_ctx(&kael, 1, &[], None, 1).unwrap();
        let compile = |c: &pool::UiDamageConfig| {
            pool::compile_damage(c, &cc, &kael, 1, &ctx, 1, None, None, None, None, None).unwrap()
        };
        let single = |id: i64| {
            let mut c = cfg(serde_json::Value::Null);
            c.skill_type_id = Some(id);
            compile(&c).coeff[1]
        };
        let blended = compile(&cfg(json!({}))).coeff[1];
        let want = 5.0 / 12.0 * single(15101) + single(15104) / 3.0 + single(15103) / 4.0;
        assert!((blended - want).abs() < 1e-6 * want.max(1.0), "{blended} vs {want}");

        // Alaz the Sunbearer 8636 (Mythical) alternating: half her turns in
        // each form, the non-damaging casts (Searing Glare, Metamorph,
        // Revitalizing Ray) included.
        let alaz = champ(8636);
        let a = &alaz.champions[0];
        let casts = pool::rotation_casts(&cc, a, &cfg(json!({ "bothForms": true })), 1);
        for form in [1, 2] {
            let sum: f64 = casts.iter().filter(|c| c.form == form).map(|c| c.casts).sum();
            assert!(near(sum, 0.5), "form {form}: {casts:?}");
        }
        assert!(casts.iter().any(|c| c.skill_id == 86304 && !c.damaging && c.casts > 0.0));
        // Staying in her first form: the second scores nothing, Metamorph is
        // never cast, and its quarter of the turns goes to Photon Ax (A1):
        // 1 - 1/3 (Rolling Thunder) - 1/3 (Searing Glare) = 1/3.
        let casts = pool::rotation_casts(&cc, a, &cfg(json!({})), 1);
        assert!(casts.iter().filter(|c| c.form == 2).all(|c| c.casts == 0.0));
        let of = |id: i64| casts.iter().find(|c| c.skill_id == id).unwrap().casts;
        assert!(near(of(86304), 0.0) && near(of(86301), 1.0 / 3.0), "{casts:?}");
    }
}
