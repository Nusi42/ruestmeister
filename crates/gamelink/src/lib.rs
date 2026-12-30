//! HTTP bridge to the in-game automation plugin.
//!
//! The plugin runs inside the game process and answers JSON on a local
//! port. Its listener only accepts the literal `localhost` host header
//! (HTTP.sys rejects `127.0.0.1`), so the default base URL is name-based.
//!
//! Failure convention: the plugin often reports problems as HTTP 200 with
//! an `{"error": "..."}` body, so every response is screened for that
//! before it is decoded.

pub mod key;
pub mod names;
pub mod place;
pub mod ports;
pub mod shown;
pub mod surface;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use std::any::{Any, TypeId};
use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, RwLock};
use std::time::Duration;

/// `Clone` (its sources behind `Arc`) so one `/artifacts` read can hand the
/// SAME error to every caller that joined it ([`GameLink::artifacts_raw`]).
#[derive(Debug, Clone, thiserror::Error)]
pub enum LinkError {
    #[error("game bridge unreachable: {0}")]
    Unreachable(#[source] Arc<reqwest::Error>),
    /// `message` is the bridge's own text — or a refusal an autopilot step
    /// raised as a translatable message (appconfig's `UiMsg`, serialized),
    /// which displays as itself so a `to_string()` anywhere still hands the
    /// UI something it translates (`appconfig::link_msg` is the full answer).
    #[error("{}", rejection_text(endpoint, message))]
    Rejected { endpoint: String, message: String },
    /// `/equip` refused because a vault pool ("gear" / "accessory") is
    /// `free` slots short of what the move needs. Its own variant so the
    /// app can word it for the user instead of showing `message`.
    #[error("game bridge rejected {endpoint}: {message}")]
    VaultFull { endpoint: String, message: String, pool: String, free: i64 },
    /// A screen change refused while a battle is on the game's screen
    /// ([`GameLink::battle_hud`]): moving away would leave the battle — one
    /// played by hand, a Live Arena match. Its own variant so a caller can
    /// wait for the battle instead of failing.
    #[error("a battle is on screen: {endpoint} would leave it")]
    BattleOnScreen { endpoint: String },
    #[error("unexpected payload from {endpoint}: {source}")]
    Payload {
        endpoint: String,
        #[source]
        source: Arc<serde_json::Error>,
    },
}

impl From<reqwest::Error> for LinkError {
    fn from(e: reqwest::Error) -> Self {
        Self::Unreachable(Arc::new(e))
    }
}

pub type LinkResult<T> = Result<T, LinkError>;

/// Whether a rejection's `message` is a carried translatable message rather
/// than the bridge's own text: its serialized form opens with its `key`
/// field. The ONE test — the Display below and `appconfig::link_msg` both
/// ask it, so the two can never disagree about what a message is.
pub fn carries_message(message: &str) -> bool {
    message.starts_with("{\"key\":")
}

/// How a rejection reads: a carried message as itself, anything else with
/// where it came from.
fn rejection_text(endpoint: &str, message: &str) -> String {
    if carries_message(message) {
        message.to_string()
    } else {
        format!("game bridge rejected {endpoint}: {message}")
    }
}

/// The bridge's typed-argument spelling for an EMPTY nullable — "this
/// `Nullable<T>` parameter carries no value".
///
/// Part of the bridge's own argument grammar (`i:` int · `l:`/`b:`/`f:`/`s:`
/// · `p:`/`ap:` object paths), not a game constant, so it belongs here rather
/// than in the game surface. It is spelled ONCE on this side: the C# binder
/// recognises the same token, and a change to the grammar must not have to
/// find the literal scattered across call sites.
pub const EMPTY_NULLABLE: &str = "n:";

/// Connection snapshot as reported by `/status`.
#[derive(Debug, Clone, Deserialize)]
pub struct GameStatus {
    #[serde(default)]
    pub logged_in: bool,
    #[serde(default)]
    pub scene: String,
    /// The CLIENT's own version (Unity `Application.version`). Absent from an
    /// older bridge.
    #[serde(default)]
    pub game: Option<String>,
    /// The process id of the Raid.exe this bridge runs in. Absent from an
    /// older bridge.
    #[serde(default)]
    pub pid: Option<u32>,
    /// Remaining fields kept verbatim for forward compatibility.
    #[serde(flatten)]
    pub extra: serde_json::Map<String, serde_json::Value>,
}

/// Account state that decides which tasks are allowed to run.
#[derive(Debug, Clone, Deserialize)]
pub struct Account {
    pub level: u32,
    pub total_power: f64,
    pub has_alliance: bool,
    /// Gems waiting in the mine; zero means nothing to collect.
    pub pending_mine_gems: u32,
}

/// The running game's account identity — see [`GameLink::live_identity`].
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LiveIdentity {
    /// The social id ("um12345678") the account stores key by.
    pub social_id: Option<String>,
    /// The in-game player name (not the Plarium Play login name).
    pub name: Option<String>,
}

/// Result of resolving one property chain against the live game.
#[derive(Debug, Clone, Deserialize)]
pub struct Probe {
    pub resolved: bool,
    #[serde(rename = "type")]
    pub type_name: Option<String>,
    pub value: Option<serde_json::Value>,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct ProbeBatch {
    results: std::collections::BTreeMap<String, Probe>,
}

/// `/artifact-index` — what the sync needs to patch its stored vault: every
/// id the account holds, the unclaimed (inbox) ones, and the ids the client
/// changed (SSOT `artifacts.updatedField`).
#[derive(Debug, Clone, Default, Deserialize)]
pub struct ArtifactIndex {
    /// Which login the `updated` list belongs to — changes with every relog.
    pub session: String,
    /// Pass back as `since` on the next call to get only what changed after
    /// this answer. Empty from a bridge that predates tickets (the game keeps
    /// the plugin it started with); such a bridge always lists everything.
    #[serde(default)]
    pub ticket: String,
    pub ids: Vec<i64>,
    pub inbox: Vec<i64>,
    /// Pieces changed since the `since` ticket — or since login, when the
    /// bridge does not know that ticket (none, stale, another login).
    pub updated: Vec<i64>,
    /// `updated` is relative to the `since` ticket (the bridge knew it).
    /// False from a bridge that predates the flag.
    #[serde(default)]
    pub relative: bool,
    /// The session the `since` ticket belongs to, when the game replaced its
    /// list since (a battle's result does) and the bridge proved the old list
    /// took no write after that ticket: `updated` still covers everything
    /// changed after it. None from a bridge that predates it.
    #[serde(default)]
    pub continues: Option<String>,
}

/// `/artifact-levels` — id (as a JSON object key, so a string) → level.
#[derive(Debug, Clone, Deserialize)]
struct ArtifactLevels {
    levels: HashMap<String, i64>,
}

/// Ceiling on one comma-joined query value (`ids=`, `paths=`), in bytes
/// BEFORE percent-encoding. The bridge's `HttpListener` sits on http.sys,
/// whose default request-line ceiling is 16 KB — past it a request is
/// rejected WHOLESALE with a 400. Encoding inflates a value by up to a third
/// (game paths: `/`, `#`, `<`, `>` all expand — a 151-byte sell-cell path
/// encodes to 189; ids: each comma becomes `%2C`), so 10 KB raw is ~13.3 KB
/// encoded at the worst ratio, under the ceiling with the URL, the other
/// parameters and the headers (a few hundred bytes) added. Measured in bytes,
/// not items, because ids grow with an account's age. Every chunk is a hop,
/// so the budget is spent, not hoarded.
const MAX_JOINED_BYTES: usize = 10_000;

/// `parts` split into runs whose comma-joined length stays within
/// [`MAX_JOINED_BYTES`], one request each. A single part longer than the
/// budget still goes out alone — it is the server's answer to give, not ours
/// to pre-empt, and dropping it would hide the part that needs fixing.
/// Empty for no parts.
fn joined_chunks<S: AsRef<str>>(parts: &[S]) -> Vec<&[S]> {
    let mut chunks = Vec::new();
    let (mut start, mut len) = (0, 0);
    for (i, part) in parts.iter().enumerate() {
        let n = part.as_ref().len();
        // +1 for the joining comma, once there is something to join to.
        if i > start && len + 1 + n > MAX_JOINED_BYTES {
            chunks.push(&parts[start..i]);
            (start, len) = (i, 0);
        }
        len += n + usize::from(i > start);
    }
    if start < parts.len() {
        chunks.push(&parts[start..]);
    }
    chunks
}

/// `ids` as comma-joined [`joined_chunks`], so a long list never outgrows
/// the URL.
fn id_chunks(ids: &[i64]) -> Vec<String> {
    let ids: Vec<String> = ids.iter().map(i64::to_string).collect();
    joined_chunks(&ids).into_iter().map(|c| c.join(",")).collect()
}

#[cfg(test)]
mod id_chunk_tests {
    use super::*;

    #[test]
    fn id_chunks_stay_under_the_url_budget_and_keep_every_id() {
        assert!(id_chunks(&[]).is_empty());
        let ids: Vec<i64> = (0..5_000).map(|i| 1_000_000_000 + i).collect();
        let chunks = id_chunks(&ids);
        assert!(chunks.len() > 1);
        assert!(chunks.iter().all(|c| c.len() <= MAX_JOINED_BYTES));
        let back: Vec<i64> =
            chunks.iter().flat_map(|c| c.split(',').map(|s| s.parse::<i64>().unwrap())).collect();
        assert_eq!(back, ids);
    }

    #[test]
    fn an_oversized_part_still_goes_out_alone() {
        let long = "x".repeat(MAX_JOINED_BYTES + 1);
        let parts = ["a", long.as_str(), "b"];
        assert_eq!(joined_chunks(&parts), vec![&parts[..1], &parts[1..2], &parts[2..]]);
    }
}

/// Whether a game type exists and can be constructed with no arguments,
/// plus its members — enough to verify that named methods (navigation
/// targets, dialog commands) still exist instead of only the type.
#[derive(Debug, Clone, Deserialize)]
pub struct TypeProbe {
    pub exists: bool,
    #[serde(default)]
    pub zero_arg_ctor: bool,
    #[serde(default)]
    pub methods: Vec<TypeMember>,
    #[serde(default)]
    pub props: Vec<TypeMember>,
    /// Constructor signatures — the argument shape a caller has to build.
    #[serde(default)]
    pub ctors: Vec<TypeCtor>,
    /// Whether the type is an enum; its members then arrive in `values`.
    #[serde(default, rename = "enum")]
    pub is_enum: bool,
    /// Enum members (name + numeric value) — how enum surfaces like the
    /// navigation `Destination` are captured/verified without invoking them.
    #[serde(default)]
    pub values: Vec<EnumMember>,
}

/// One member of a probed type (method or property).
#[derive(Debug, Clone, Deserialize)]
pub struct TypeMember {
    pub name: String,
    #[serde(default)]
    pub params: Vec<String>,
}

/// One constructor of a probed type: the parameter type names, in order.
/// il2cpp wrappers always carry an `IntPtr` ctor alongside the real ones.
#[derive(Debug, Clone, Deserialize)]
pub struct TypeCtor {
    #[serde(default)]
    pub params: Vec<String>,
    #[serde(default)]
    pub public: bool,
}

/// One member of a probed ENUM type.
#[derive(Debug, Clone, Deserialize)]
pub struct EnumMember {
    pub name: String,
    pub value: i64,
}

impl TypeProbe {
    /// Whether the type declares a method of this name (any arity).
    pub fn has_method(&self, name: &str) -> bool {
        self.methods.iter().any(|m| m.name == name)
    }

    /// The numeric value of an enum member, if the probed enum has it.
    pub fn enum_value(&self, name: &str) -> Option<i64> {
        self.values.iter().find(|v| v.name == name).map(|v| v.value)
    }
}

/// One artifact the sell primitive refused, with a machine-readable reason
/// (`not_found`, `equipped`, `locked`).
#[derive(Debug, Clone, Deserialize, serde::Serialize)]
pub struct SellSkip {
    pub id: i64,
    pub reason: String,
}

/// Outcome of a `/sell` call: which ids the game actually sold and which it
/// skipped. Selling is server-persistent and irreversible.
#[derive(Debug, Clone, Default, Deserialize, serde::Serialize)]
pub struct SellOutcome {
    #[serde(default)]
    pub sold: Vec<i64>,
    #[serde(default)]
    pub skipped: Vec<SellSkip>,
}

/// One slot's move in an equip plan. `action` is `none` (already worn) or
/// `[clear+][free+]activate` — `clear` when the target slot must be emptied
/// first, `free` when the piece has to come off another champion.
#[derive(Debug, Clone, Deserialize, serde::Serialize)]
pub struct EquipStep {
    pub slot: i64,
    #[serde(rename = "artifactId")]
    pub artifact_id: i64,
    /// The piece this one pushes out of the slot (0 = the slot was empty).
    #[serde(default)]
    pub displaced: i64,
    /// Champion the piece is taken from (0 = it was in the vault).
    #[serde(default, rename = "fromHero")]
    pub from_hero: i64,
    pub action: String,
    /// Confirmed against the game's own equip map after the command ran.
    #[serde(default)]
    pub done: bool,
    #[serde(default)]
    pub error: Option<String>,
}

impl EquipStep {
    /// Whether this step asks the game to change anything.
    pub fn is_move(&self) -> bool {
        self.action != "none" && self.error.is_none()
    }
}

/// The target champion's unlock state. Accessory slots need star rank AND
/// ascension (Ring 4 · Amulet 5+5 · Banner 6+6), and faction-locked
/// accessories only fit their own faction — the bridge refuses a piece the
/// champion cannot wear instead of letting the server reject it mid-plan.
#[derive(Debug, Clone, Copy, Default)]
pub struct EquipGates {
    pub rank: i64,
    pub ascension: i64,
    pub faction: i64,
}

/// Outcome of an `/equip` call. With `planned` the steps are a preview and
/// nothing was changed; otherwise each step reports whether it landed.
#[derive(Debug, Clone, Default, Deserialize, serde::Serialize)]
pub struct EquipOutcome {
    #[serde(default)]
    pub planned: bool,
    /// How the build was applied — or, on a preview, how it would be:
    /// `bulk` the two-command route (one deactivate per champion involved,
    /// then one activate for every slot), `walk` slot by slot, `bulk+walk`
    /// those two commands plus a repair pass over what they did not land. The
    /// answer to "why was that fast/slow", which is otherwise invisible.
    #[serde(default)]
    pub route: String,
    #[serde(default)]
    pub steps: Vec<EquipStep>,
}

/// One champion's share of a batch equip PREVIEW (`plan_equip_batch`): what
/// to put on her, and her own unlock gates.
#[derive(Debug, Clone)]
pub struct EquipPlanTarget {
    pub hero_id: i64,
    pub ids: Vec<i64>,
    pub gates: EquipGates,
}

/// One champion's planned steps out of a batch preview — an [`EquipOutcome`]
/// plus who it belongs to (the bridge emits the outcome's fields flat beside
/// `heroId`, so a field added to the outcome rides along here for free).
#[derive(Debug, Clone, Deserialize, serde::Serialize)]
pub struct EquipPlanRow {
    #[serde(rename = "heroId")]
    pub hero_id: i64,
    #[serde(flatten)]
    pub outcome: EquipOutcome,
    /// Why this member was not equipped at all (a batch EQUIP only — a vault
    /// too full for even her walk); her steps are then empty. Read through
    /// [`EquipPlanRow::refusal`].
    #[serde(default, skip_serializing)]
    error: Option<String>,
    #[serde(default, rename = "vaultFull", skip_serializing)]
    vault_full: Option<String>,
    #[serde(default, skip_serializing)]
    free: i64,
}

impl EquipPlanRow {
    /// The bridge's refusal of this member as the error a single `/equip`
    /// would have raised — [`LinkError::VaultFull`] for a full vault — or
    /// None when she has an outcome.
    pub fn refusal(&self) -> Option<LinkError> {
        let message = self.error.clone()?;
        let endpoint = "/equip".to_string();
        Some(match &self.vault_full {
            Some(pool) => {
                LinkError::VaultFull { endpoint, message, pool: pool.clone(), free: self.free }
            }
            None => LinkError::Rejected { endpoint, message },
        })
    }
}

#[derive(Debug, Deserialize)]
struct EquipPlanBatch {
    #[serde(default)]
    plans: Vec<EquipPlanRow>,
}

/// `heroId,ascension,rank,faction:ids|…` — a batch's targets as the bridge
/// reads them: per-hero gates ride per target; everything game-named travels
/// once, from the SSOT.
fn batch_spec(targets: &[EquipPlanTarget]) -> String {
    targets
        .iter()
        .map(|t| {
            format!(
                "{},{},{},{}:{}",
                t.hero_id,
                t.gates.ascension,
                t.gates.rank,
                t.gates.faction,
                t.ids.iter().map(|i| i.to_string()).collect::<Vec<_>>().join(","),
            )
        })
        .collect::<Vec<_>>()
        .join("|")
}

/// The SSOT-sourced names and tables every `/equip` call carries — the
/// command types, the vault ceilings and the slot-unlock tables travel as
/// VALUES so the plugin stays free of game rules. Owned strings, borrowed
/// into the query by [`EquipNameParams::pairs`].
struct EquipNameParams {
    activate: String,
    deactivate: String,
    capacity: String,
    accessory_capacity: String,
    accessory_slots: String,
    slot_rank: String,
    slot_ascension: String,
    faction_field: String,
    /// The fast route's names (see [`surface::Equip`]). The bridge falls back
    /// to the walk if any of these no longer resolves, so they are names to
    /// carry, not a contract to check here.
    bulk_cmd: String,
    bulk_dto: String,
    deactivate_many_cmd: String,
    bulk_hero_field: String,
    bulk_moves_field: String,
    bulk_preset_ids_field: String,
    bulk_auto_equip_field: String,
    move_to_field: String,
}

impl EquipNameParams {
    fn from_surface() -> Self {
        let s = surface::surface();
        let e = &s.equip;
        // "slot:need" pairs — the unlock tables travel as values, so the
        // plugin stays free of game rules.
        let pairs = |m: &std::collections::HashMap<String, i64>| {
            let mut v: Vec<String> = m.iter().map(|(k, n)| format!("{k}:{n}")).collect();
            v.sort();
            v.join(",")
        };
        Self {
            activate: e.activate_command.clone(),
            deactivate: e.deactivate_command.clone(),
            capacity: e.capacity.to_string(),
            accessory_capacity: e.accessory_capacity.to_string(),
            accessory_slots: s
                .artifacts
                .accessory_slots
                .iter()
                .map(|v| v.to_string())
                .collect::<Vec<_>>()
                .join(","),
            slot_rank: pairs(&s.artifacts.slot_unlock_rank),
            slot_ascension: pairs(&s.artifacts.slot_unlock_ascension),
            faction_field: s.artifacts.required_faction_field.clone(),
            bulk_cmd: e.bulk_command.clone(),
            bulk_dto: e.bulk_request_dto.clone(),
            deactivate_many_cmd: e.deactivate_many_command.clone(),
            bulk_hero_field: e.bulk_hero_field.clone(),
            bulk_moves_field: e.bulk_moves_field.clone(),
            bulk_preset_ids_field: e.bulk_preset_ids_field.clone(),
            bulk_auto_equip_field: e.bulk_auto_equip_field.clone(),
            move_to_field: e.move_to_field.clone(),
        }
    }

    fn pairs(&self) -> [(&'static str, &str); 16] {
        [
            ("activateCmd", self.activate.as_str()),
            ("deactivateCmd", self.deactivate.as_str()),
            ("capacity", self.capacity.as_str()),
            ("accessoryCapacity", self.accessory_capacity.as_str()),
            ("accessorySlots", self.accessory_slots.as_str()),
            ("slotRank", self.slot_rank.as_str()),
            ("slotAscension", self.slot_ascension.as_str()),
            ("factionField", self.faction_field.as_str()),
            ("bulkCmd", self.bulk_cmd.as_str()),
            ("bulkDto", self.bulk_dto.as_str()),
            ("deactivateManyCmd", self.deactivate_many_cmd.as_str()),
            ("bulkHeroField", self.bulk_hero_field.as_str()),
            ("bulkMovesField", self.bulk_moves_field.as_str()),
            ("bulkPresetIdsField", self.bulk_preset_ids_field.as_str()),
            ("bulkAutoEquipField", self.bulk_auto_equip_field.as_str()),
            ("moveToField", self.move_to_field.as_str()),
        ]
    }
}

impl EquipOutcome {
    /// Steps that changed gear.
    pub fn applied(&self) -> usize {
        self.steps.iter().filter(|s| s.done).count()
    }

    /// The first failure, if the walk stopped early.
    pub fn failure(&self) -> Option<&EquipStep> {
        self.steps.iter().find(|s| s.error.is_some())
    }
}

/// What `/battle-events` answers: whether the hook is in, and the captured
/// records' sequence numbers (each walked under `battle.events.rootPrefix`).
#[derive(Debug, Clone, Deserialize)]
pub struct BattleEventsList {
    /// `Type.Method` once the hook is installed; null before.
    pub hooked: Option<String>,
    /// Why the hook is not installed. `hooked` is what settles that — a
    /// capture that threw is `capture_error`, not this, and does not mean
    /// the capture stopped.
    pub error: Option<String>,
    #[serde(default)]
    pub capture_error: Option<String>,
    #[serde(default)]
    pub capture_errors: i64,
    /// The sequence the NEXT capture gets — what a reader asks `from` next.
    pub next: i64,
    pub events: Vec<BattleEventRef>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BattleEventRef {
    pub seq: i64,
    pub unix_ms: i64,
}

/// An active in-game UI view (dialog or overlay) and its MVVM context type.
#[derive(Debug, Clone, Deserialize)]
pub struct GameView {
    pub container: String,
    pub name: String,
    pub context: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct ViewList {
    views: Vec<GameView>,
}

/// Ceiling for the two bulk vault/roster reads. They legitimately outlast the
/// 10 s client default: the plugin serialises them in batches, hopping onto
/// the game's main thread once per batch so Unity can render a frame in
/// between (an 8k-piece account was otherwise one ~3.8 s freeze). That trades
/// a little wall-clock for a responsive client, so the client must not give up
/// mid-read — a timeout here would leave the vault permanently unreadable on a
/// slow or stuttering machine. Matches the plugin's own 30 s per-hop ceiling.
pub const BULK_READ_TIMEOUT: Duration = Duration::from_secs(60);

/// A mode's gate, as the game answers it (`GameLink::gate`).
#[derive(Debug, Clone, Copy, serde::Serialize)]
pub struct Gate {
    pub open: bool,
    /// The account level it needs; None when unread.
    pub level: Option<i64>,
}

/// Async client for the in-game bridge. Cheap to clone.
///
/// The base URL is shared and retargetable ([`GameLink::set_port`]): the
/// bridge port is resolved at runtime (see [`ports`]), so every clone —
/// including ones already handed to long-lived loops — must follow the app
/// onto a port chosen after they were created.
#[derive(Debug, Clone)]
pub struct GameLink {
    http: reqwest::Client,
    base: Arc<RwLock<String>>,
    /// The `/artifacts` read in flight, shared by every clone (see
    /// [`GameLink::artifacts_raw`]).
    artifacts_flight: Arc<Mutex<Option<ArtifactsFlight>>>,
    /// The game process the bridge last said it runs in, 0 while unknown.
    /// Kept when the bridge falls silent: that is when it is needed.
    game_pid: Arc<AtomicU32>,
    /// What the app remembers about this one game ([`GameLink::memory`]).
    memory: Arc<Memory>,
}

/// One value per type, each made empty on the first ask.
#[derive(Debug, Default)]
pub struct Memory(Mutex<HashMap<TypeId, Arc<dyn Any + Send + Sync>>>);

impl Memory {
    pub fn get<T: Default + Send + Sync + 'static>(&self) -> Arc<T> {
        let mut kept = self.0.lock().unwrap_or_else(|p| p.into_inner());
        kept.entry(TypeId::of::<T>())
            .or_insert_with(|| Arc::new(T::default()))
            .clone()
            .downcast()
            .expect("the entry is keyed by its own type")
    }
}

/// One `/artifacts` read: whoever asks while it runs waits for its answer.
type ArtifactsFlight = futures_util::future::Shared<
    futures_util::future::BoxFuture<'static, LinkResult<serde_json::Value>>,
>;

/// A bridge request this slow is logged even when it worked; a faster one
/// that worked says nothing (the per-request lines,
/// several a second, were nine in ten lines of a dev log and rolled a day's
/// file over in minutes).
const SLOW: Duration = Duration::from_millis(250);

/// The line for a request that worked: only where it was `SLOW`.
fn log_slow(verb: &str, endpoint: &str, took: Duration) {
    if took >= SLOW {
        log::debug!("{verb} {endpoint} slow ({took:.0?})");
    }
}

/// The routes that can change the game: their log line carries the query.
const WRITE_ENDPOINTS: &[&str] = &[
    "/context-call",
    "/ui-invoke",
    "/call-new",
    "/call-held",
    "/call-static",
    "/type-call",
    "/command",
    "/invoke",
    "/overlay-close-all",
];

/// The query of a `/context-call` (`context_call`, `context_call_read`).
fn call_query<'a>(
    dialog: &'a str,
    path: Option<&'a str>,
    method: &'a str,
) -> Vec<(&'static str, &'a str)> {
    let mut query = vec![("dialog", dialog), ("method", method)];
    if let Some(p) = path {
        query.push(("path", p));
    }
    query
}

impl GameLink {
    pub fn new(base: impl Into<String>) -> Self {
        Self::with_timeout(base, Duration::from_secs(10))
    }

    /// Like [`GameLink::new`] with an explicit request timeout — port probing
    /// wants to give up quickly rather than wait out a busy game thread.
    pub fn with_timeout(base: impl Into<String>, timeout: Duration) -> Self {
        let http = reqwest::Client::builder()
            .timeout(timeout)
            // Localhost traffic must never be routed through a system proxy.
            .no_proxy()
            .default_headers(key::headers())
            .build()
            .expect("building a proxy-less HTTP client cannot fail");
        Self {
            http,
            base: Arc::new(RwLock::new(base.into())),
            artifacts_flight: Arc::new(Mutex::new(None)),
            game_pid: Arc::new(AtomicU32::new(0)),
            memory: Arc::default(),
        }
    }

    /// The `T` kept for THIS game, made empty on the first ask and shared by
    /// every clone of the link. State about a fight, a run or a shadow lives
    /// here and never in a `static`: several games run side by side
    /// (docs/several-games.md).
    pub fn memory<T: Default + Send + Sync + 'static>(&self) -> Arc<T> {
        self.memory.get()
    }

    /// The process id of the game this link talks to, as its bridge last
    /// reported it — also after that bridge fell silent, so the caller checks
    /// that the process still runs. `None` before the first answer.
    pub fn game_pid(&self) -> Option<u32> {
        match self.game_pid.load(Ordering::Relaxed) {
            0 => None,
            pid => Some(pid),
        }
    }

    /// Retargets this link (and every clone of it) at `port`.
    pub fn set_port(&self, port: u16) {
        let next = format!("http://localhost:{port}");
        let mut base = self.base.write().expect("base url lock");
        if *base != next {
            log::info!("bridge client retargeted to {next}");
            *base = next;
            // Another port is another game.
            self.game_pid.store(0, Ordering::Relaxed);
        }
    }

    /// The local port this link talks to.
    pub fn port(&self) -> Option<u16> {
        self.base_url().rsplit_once(':').and_then(|(_, port)| port.parse().ok())
    }

    /// Whether `other` is a clone of this link: the same game, wherever its
    /// bridge listens.
    pub fn same_game(&self, other: &GameLink) -> bool {
        Arc::ptr_eq(&self.memory, &other.memory)
    }

    /// Bridge on a local port.
    pub fn localhost(port: u16) -> Self {
        Self::new(format!("http://localhost:{port}"))
    }

    pub fn base_url(&self) -> String {
        self.base.read().expect("base url lock").clone()
    }

    /// GET `endpoint` and decode the JSON body into `T`.
    pub async fn fetch<T: DeserializeOwned>(
        &self,
        endpoint: &str,
        query: &[(&str, &str)],
    ) -> LinkResult<T> {
        let value = self.fetch_raw(endpoint, query).await?;
        serde_json::from_value(value).map_err(|source| LinkError::Payload {
            endpoint: endpoint.to_owned(),
            source: Arc::new(source),
        })
    }

    /// GET `endpoint` and return the raw JSON, screening the plugin's
    /// 200-with-`error`-body failure convention. A request logs what is
    /// worth reading later: a press, a slow answer and unreachable at `debug`
    /// (unreachable is the normal state while the game is closed), real API
    /// failures at `warn`. A fast read that worked says nothing (`SLOW`).
    pub async fn fetch_raw(
        &self,
        endpoint: &str,
        query: &[(&str, &str)],
    ) -> LinkResult<serde_json::Value> {
        let started = std::time::Instant::now();
        let outcome = self.request(endpoint, query).await;
        match &outcome {
            // A press names what it pressed: when the game reacts badly (a
            // session reload), the log says to what.
            Ok(_) if WRITE_ENDPOINTS.contains(&endpoint) => {
                log::debug!("GET {endpoint} ok ({:.0?}) {query:?}", started.elapsed())
            }
            Ok(_) => log_slow("GET", endpoint, started.elapsed()),
            Err(LinkError::Unreachable(err)) => log::debug!("GET {endpoint} unreachable: {err}"),
            Err(err) => log::warn!("GET {endpoint} failed: {err}"),
        }
        outcome
    }

    /// Like [`GameLink::fetch_raw`] with a per-request timeout.
    pub async fn fetch_raw_slow(
        &self,
        endpoint: &str,
        query: &[(&str, &str)],
        timeout: Duration,
    ) -> LinkResult<serde_json::Value> {
        let started = std::time::Instant::now();
        let outcome = self.request_with(endpoint, query, Some(timeout)).await;
        match &outcome {
            Ok(_) => log_slow("GET", endpoint, started.elapsed()),
            Err(LinkError::Unreachable(err)) => log::debug!("GET {endpoint} unreachable: {err}"),
            Err(err) => log::warn!("GET {endpoint} failed: {err}"),
        }
        outcome
    }

    /// Like [`GameLink::fetch`] with a per-request timeout, for endpoints that
    /// legitimately outlast the client default — a multi-step write waits for
    /// the game to apply each step.
    pub async fn fetch_slow<T: DeserializeOwned>(
        &self,
        endpoint: &str,
        query: &[(&str, &str)],
        timeout: Duration,
    ) -> LinkResult<T> {
        let value = self.fetch_raw_slow(endpoint, query, timeout).await?;
        serde_json::from_value(value).map_err(|source| LinkError::Payload {
            endpoint: endpoint.to_owned(),
            source: Arc::new(source),
        })
    }

    /// [`Self::fetch_raw`] for a read where a miss is ROUTINE (a member most
    /// objects lack, art whose bundle is not loaded, a list read until its
    /// first missing row): a miss logs nothing — the caller handles it, and
    /// at several a second the lines buried the log.
    async fn fetch_quiet(
        &self,
        endpoint: &str,
        query: &[(&str, &str)],
    ) -> LinkResult<serde_json::Value> {
        self.request(endpoint, query).await
    }

    async fn request(
        &self,
        endpoint: &str,
        query: &[(&str, &str)],
    ) -> LinkResult<serde_json::Value> {
        self.request_with(endpoint, query, None).await
    }

    async fn request_with(
        &self,
        endpoint: &str,
        query: &[(&str, &str)],
        timeout: Option<Duration>,
    ) -> LinkResult<serde_json::Value> {
        let url = format!("{}{endpoint}", self.base_url());
        let mut req = self.http.get(url).query(query);
        if let Some(t) = timeout {
            req = req.timeout(t);
        }
        let value: serde_json::Value = req.send().await?.error_for_status()?.json().await?;
        if let Some(message) = value.get("error").and_then(|e| e.as_str()) {
            let (endpoint, message) = (endpoint.to_owned(), message.to_owned());
            if let (Some(pool), Some(free)) = (
                value.get("vaultFull").and_then(|p| p.as_str()),
                value.get("free").and_then(|f| f.as_i64()),
            ) {
                return Err(LinkError::VaultFull {
                    endpoint,
                    message,
                    pool: pool.to_owned(),
                    free,
                });
            }
            return Err(LinkError::Rejected { endpoint, message });
        }
        Ok(value)
    }

    pub async fn status(&self) -> LinkResult<GameStatus> {
        let status: GameStatus = self.fetch("/status", &[]).await?;
        if let Some(pid) = status.pid {
            self.game_pid.store(pid, Ordering::Relaxed);
        }
        Ok(status)
    }

    /// All account resources as a sorted name→value map (the bridge dumps
    /// every numeric resource the game models; names are game-internal).
    pub async fn resources(&self) -> LinkResult<std::collections::BTreeMap<String, f64>> {
        self.fetch("/resources", &[]).await
    }

    /// Resolves many property chains in one call, keyed by path.
    pub async fn probe_many(
        &self,
        paths: &str,
    ) -> LinkResult<std::collections::BTreeMap<String, Probe>> {
        let batch: ProbeBatch = self.fetch("/probe-many", &[("paths", paths)]).await?;
        Ok(batch.results)
    }

    /// Resolves many property chains and keeps only the ones that came back
    /// as a real STRING: unresolved probes, non-strings and the walker's
    /// `<TypeName>` / `<null>` placeholders (a non-scalar or missing value
    /// renders as a marker, not a value) are absent from the map. A probe
    /// that fails outright yields an empty map — callers treat "unknown"
    /// uniformly, whether the game is closed or a path stopped resolving.
    pub async fn probe_strings(&self, paths: &[&str]) -> HashMap<String, String> {
        let probes = self.probe_many(&paths.join(",")).await.unwrap_or_default();
        probes
            .into_iter()
            .filter(|(_, p)| p.resolved)
            .filter_map(|(path, p)| {
                let s = p.value.as_ref()?.as_str()?;
                (!s.starts_with('<')).then(|| (path, s.to_owned()))
            })
            .collect()
    }

    /// The RUNNING game's account: the social id (what every account store
    /// keys by) and the in-game player name. Either half is `None` when the game is
    /// closed, no account is loaded yet (login screen, a switch in flight) or
    /// the probe does not resolve.
    pub async fn live_identity(&self) -> LiveIdentity {
        let paths = &surface::surface().paths;
        let mut got = self.probe_strings(&[&paths.account_social_id, &paths.account_name]).await;
        LiveIdentity {
            social_id: got.remove(&paths.account_social_id),
            name: got.remove(&paths.account_name),
        }
    }

    /// Like [`Self::probe_many`], but rooted at the AppModel singleton instead
    /// of the user session — where static data lives (the session wrapper
    /// stopped exposing `StaticData` in a game update).
    pub async fn probe_many_app(
        &self,
        paths: &str,
    ) -> LinkResult<std::collections::BTreeMap<String, Probe>> {
        let batch: ProbeBatch =
            self.fetch("/probe-many", &[("paths", paths), ("root", "app")]).await?;
        Ok(batch.results)
    }

    /// Raw member dump of the object at an AppModel-rooted path
    /// (`/appmodel-inspect`); `members[].name` lists its properties.
    pub async fn appmodel_inspect(&self, path: &str) -> LinkResult<serde_json::Value> {
        self.fetch_raw("/appmodel-inspect", &[("path", path)]).await
    }

    /// Items of a list-valued AppModel path, each a flat map of its scalar
    /// members — [`Self::inspect_items`] for static data.
    pub async fn appmodel_items(
        &self,
        path: &str,
    ) -> LinkResult<Vec<serde_json::Map<String, serde_json::Value>>> {
        let raw = self.appmodel_inspect(path).await?;
        Ok(raw
            .get("items")
            .and_then(|v| v.as_array())
            .map(|items| items.iter().filter_map(|i| i.as_object().cloned()).collect())
            .unwrap_or_default())
    }

    /// Like [`Self::appmodel_inspect`], but a miss logs at debug — for a walk
    /// over objects most of which lack the member asked for.
    pub async fn appmodel_inspect_quiet(&self, path: &str) -> LinkResult<serde_json::Value> {
        self.fetch_quiet("/appmodel-inspect", &[("path", path)]).await
    }

    /// Key/value pairs of a DICTIONARY-valued AppModel path —
    /// [`Self::inspect_entries`] for static data.
    pub async fn appmodel_entries(
        &self,
        path: &str,
    ) -> LinkResult<Vec<(String, serde_json::Value)>> {
        let raw = self.appmodel_inspect(path).await?;
        Ok(dict_entries(&raw, |k| k.as_str().map(str::to_owned)))
    }

    /// The scalar members of an AppModel path, by name —
    /// [`Self::inspect_members_quiet`] for static data.
    pub async fn appmodel_members(
        &self,
        path: &str,
    ) -> LinkResult<serde_json::Map<String, serde_json::Value>> {
        Ok(members_of(&self.appmodel_inspect(path).await?))
    }

    /// Existence report for the SSOT dialog containers
    /// (`/view-containers`: `{containers: [{path, found}]}`).
    pub async fn view_containers(&self) -> LinkResult<serde_json::Value> {
        self.fetch_raw("/view-containers", &[]).await
    }

    /// Checks that a game command type exists and is constructible.
    pub async fn probe_type(&self, type_name: &str) -> LinkResult<TypeProbe> {
        self.fetch("/probe-type", &[("name", type_name)]).await
    }

    /// Account state used for task preconditions.
    pub async fn account(&self) -> LinkResult<Account> {
        self.fetch("/account", &[]).await
    }

    /// Raw `/artifacts` payload (`{ "artifacts": [ArtifactLog rows] }`).
    ///
    /// NEVER TWO AT ONCE: the bridge walks the vault
    /// in one time slice per game frame, so two walks share the frames and
    /// each takes twice as long — a minimized game already runs few frames,
    /// and overlapping reads (the store sync, the SFC feed, a sync from a
    /// reloaded window) stretched one read past 50 s. A caller arriving while
    /// a read runs waits for that read and takes its answer; one arriving
    /// after it ended starts a new one.
    pub async fn artifacts_raw(&self) -> LinkResult<serde_json::Value> {
        use futures_util::FutureExt;
        let (flight, joined) = {
            let mut slot = self.artifacts_flight.lock().unwrap_or_else(|p| p.into_inner());
            match slot.as_ref() {
                // Still running: wait for it. (A read whose callers all went
                // away is resumed by the next one rather than started over.)
                Some(f) if f.peek().is_none() => (f.clone(), true),
                _ => {
                    let link = self.clone();
                    let read = async move {
                        link.fetch_raw_slow("/artifacts", &[], BULK_READ_TIMEOUT).await
                    }
                    .boxed()
                    .shared();
                    (slot.insert(read).clone(), false)
                }
            }
        };
        if joined {
            log::debug!("GET /artifacts joined the read already running");
        }
        flight.await
    }

    /// The FULL rows of the named pieces, in `/artifacts` shape
    /// (`{ "artifacts": [...] }`) — for refreshing a handful the caller knows
    /// changed. A level alone cannot redraw a card: the primary stat and every
    /// substat scale with it.
    pub async fn artifact_rows(&self, ids: &[i64]) -> LinkResult<serde_json::Value> {
        let mut rows = Vec::with_capacity(ids.len());
        for joined in id_chunks(ids) {
            // Rendered in time slices on the bridge, so a long list is slow.
            let mut part = self
                .fetch_raw_slow("/artifact-rows", &[("ids", &joined)], BULK_READ_TIMEOUT)
                .await?;
            if let Some(serde_json::Value::Array(a)) =
                part.get_mut("artifacts").map(serde_json::Value::take)
            {
                rows.extend(a);
            }
        }
        Ok(serde_json::json!({ "artifacts": rows }))
    }

    /// `/pump-stats`, read and NEVER reset from here (a reset would cut short
    /// a measurement someone else is scoping). Its counters only grow, so a
    /// caller diffs two reads around the work it wants to time.
    pub async fn pump_stats(&self) -> LinkResult<serde_json::Value> {
        self.fetch("/pump-stats", &[]).await
    }

    /// `/frame-cap`: the game's frame cap lifted for `ms` (0 = given back
    /// now), so a bridge request waits for a shorter frame while BEST
    /// searches. A lease: the bridge restores the cap by itself when it runs
    /// out. Answers the frame settings now in force.
    pub async fn frame_cap(&self, ms: u32) -> LinkResult<serde_json::Value> {
        self.fetch("/frame-cap", &[("uncapMs", &ms.to_string())]).await
    }

    /// Every id the account holds, the inbox ones, and the ids the client
    /// changed since `since` (an earlier answer's `ticket`) — one hop for
    /// the ids plus a fingerprint per piece in the client's change list, no
    /// rows rendered.
    pub async fn artifact_index(&self, since: Option<&str>) -> LinkResult<ArtifactIndex> {
        // Fingerprints are read in time slices on the bridge: a long list
        // outlasts the default timeout.
        let query: &[(&str, &str)] = match since {
            Some(t) => &[("since", t)],
            None => &[],
        };
        self.fetch_slow("/artifact-index", query, BULK_READ_TIMEOUT).await
    }

    /// The LEVEL of the named pieces, by id — an id the account does not hold
    /// is simply absent from the map.
    ///
    /// The cheap answer to "what level is this piece now". [`Self::artifacts_raw`]
    /// costs a full vault serialisation (3.4 s / 5.5 MB on a large
    /// account, measured) because it renders every row; this shares
    /// the same collection and writes two fields per id asked for. The bytes
    /// were never the cost — the reflection and serialisation are — so the win
    /// is in what is NOT built.
    pub async fn artifact_levels(&self, ids: &[i64]) -> LinkResult<HashMap<i64, i64>> {
        let mut levels = HashMap::with_capacity(ids.len());
        for joined in id_chunks(ids) {
            let payload: ArtifactLevels =
                self.fetch("/artifact-levels", &[("ids", &joined)]).await?;
            // The bridge keys the map by id as a STRING (JSON object keys
            // are), so a key that will not parse is dropped rather than
            // guessed at.
            levels.extend(
                payload
                    .levels
                    .into_iter()
                    .filter_map(|(id, level)| id.parse().ok().map(|id| (id, level))),
            );
        }
        Ok(levels)
    }

    /// Raw `/champions` payload (`{ "champions": [rows with equipped map] }`).
    pub async fn champions_raw(&self) -> LinkResult<serde_json::Value> {
        self.fetch_raw_slow("/champions", &[], BULK_READ_TIMEOUT).await
    }

    /// `/champions` for the named heroes only, same row shape — the forced
    /// re-read a level edit needs (no counter moves for one). A hero the
    /// account no longer holds is absent. Never called with no ids: an empty
    /// list would read the whole roster.
    pub async fn champions_rows(&self, ids: &[i64]) -> LinkResult<Vec<serde_json::Value>> {
        let mut rows = Vec::with_capacity(ids.len());
        for joined in id_chunks(ids) {
            let mut part =
                self.fetch_raw_slow("/champions", &[("ids", &joined)], BULK_READ_TIMEOUT).await?;
            if let Some(serde_json::Value::Array(a)) =
                part.get_mut("champions").map(serde_json::Value::take)
            {
                rows.extend(a);
            }
        }
        Ok(rows)
    }

    /// `/events`: every event's id, quest prototype, point rules and the
    /// milestones of the band holding `account_level`, plus the server's raw
    /// event JSON (SSOT `leveling.events`).
    pub async fn events_raw(&self, account_level: u32) -> LinkResult<serde_json::Value> {
        self.fetch_raw("/events", &[("level", &account_level.to_string())]).await
    }

    /// Sells vault artifacts by id (`SellArtifactsWithEquippedCmd`). The bridge
    /// validates each id — equipped/locked/unknown ids are skipped with a
    /// reason rather than sold. **Irreversible**; callers preview + confirm
    /// first.
    pub async fn sell_artifacts(&self, ids: &[i64]) -> LinkResult<SellOutcome> {
        let joined = ids.iter().map(|i| i.to_string()).collect::<Vec<_>>().join(",");
        // The command/DTO/field names come from the SSOT, not the C# plugin.
        let sell = &surface::surface().sell;
        self.fetch(
            "/sell",
            &[
                ("ids", joined.as_str()),
                ("dto", sell.dto.as_str()),
                ("cmd", sell.command.as_str()),
                ("storageField", sell.dto_storage_field.as_str()),
                ("heroesField", sell.dto_heroes_field.as_str()),
            ],
        )
        .await
    }

    /// Takes one artifact up to `target` — ONE call, no UI, from anywhere.
    ///
    /// Drives `InstantUpgradeArtifactCmd`, whose `UpgradeLevelLimit` IS
    /// honoured: the game walks every level to the target, resolving each
    /// level's attempts server-side, and stops exactly there. `None` upgrades
    /// a single level.
    ///
    /// **Spends silver, and every attempt is paid for whether it lands or
    /// not.** The command is fire-and-forget through the game's queue, so it
    /// answers as soon as the dispatch is accepted — the caller measures what
    /// happened by re-reading the piece and the account's silver
    /// (`autopilot::upgrade::to_level`).
    ///
    /// The plain `upgrade.command` is the one-attempt variant and is NOT what
    /// this uses; see `docs/reference/data/gear-upgrade.md`.
    pub async fn upgrade_artifact(
        &self,
        artifact_id: i64,
        target: Option<i64>,
        inbox: bool,
    ) -> LinkResult<serde_json::Value> {
        let up = &surface::surface().upgrade;
        let id = artifact_id.to_string();
        let location = if inbox { up.location_inbox } else { up.location_inventory }.to_string();
        let limit = target.map(|t| t.to_string()).unwrap_or_default();
        self.fetch_raw(
            "/upgrade",
            &[
                ("id", id.as_str()),
                ("location", location.as_str()),
                ("levelLimit", limit.as_str()),
                ("dto", up.dto.as_str()),
                ("cmd", up.instant_command.as_str()),
                ("artifactField", up.dto_artifact_field.as_str()),
                ("locationField", up.dto_location_field.as_str()),
                ("levelLimitField", up.dto_level_limit_field.as_str()),
            ],
        )
        .await
    }

    /// Equips `ids` onto `hero_id`. With `dry_run` the bridge only computes
    /// the per-slot plan (what would be cleared, freed and activated) and
    /// changes nothing — that is the preview the confirm dialog shows.
    ///
    /// A piece already worn by the champion is left alone. The rest goes out
    /// as TWO commands — one bulk deactivate per champion involved, then one
    /// bulk activate for every slot, the machinery the game's own gear presets
    /// use — whenever the vault can hold every displaced and freed piece at
    /// once. When it cannot, or when those calls do not land every slot, the
    /// bridge walks the remainder piece by piece (clear the target slot, free
    /// the piece from its current wearer, activate from the vault), each
    /// command confirmed against the live equip map and given a settle beat
    /// before the next.
    /// [`EquipOutcome::route`] says which road it took. Either way the bridge
    /// refuses the whole plan up front when the vault cannot absorb even the
    /// walk's transient peak.
    /// **Changes are server-persistent**; callers preview + confirm first.
    pub async fn equip_artifacts(
        &self,
        hero_id: i64,
        ids: &[i64],
        dry_run: bool,
        gates: EquipGates,
    ) -> LinkResult<EquipOutcome> {
        let joined = ids.iter().map(|i| i.to_string()).collect::<Vec<_>>().join(",");
        let names = EquipNameParams::from_surface();
        let hero = hero_id.to_string();
        let hero_rank = gates.rank.to_string();
        let hero_ascension = gates.ascension.to_string();
        let hero_faction = gates.faction.to_string();
        let mut params = vec![
            ("heroId", hero.as_str()),
            ("ids", joined.as_str()),
            ("dryRun", if dry_run { "1" } else { "0" }),
            ("heroRank", hero_rank.as_str()),
            ("heroAscension", hero_ascension.as_str()),
            ("heroFaction", hero_faction.as_str()),
        ];
        params.extend(names.pairs());
        // A real walk waits for the game to apply each step (the bridge polls
        // the live equip map), so this outlasts the default client timeout.
        // Worst case: every slot waits out the bridge's per-step confirm
        // window, plus headroom for the round trips.
        //
        // Sized for a SLOW client, which is the only one that gets near it. A
        // nine-piece build is up to 27 commands, and the bridge now scales its
        // confirm windows by how far below 60 FPS the game is actually running
        // (up to 6x) — so a machine at ~5 FPS could spend ~115 s here and used
        // to be cut off by a 120 s ceiling it had no way to see coming.
        //
        // It sits ABOVE the bridge's own walk budget (`WalkBudgetMs`, 480 s),
        // which is what actually stops the walk: the ceiling here only has to
        // outlast it, so the client is still listening when the per-slot
        // report lands. Two numbers, one of which must be the larger — if the
        // walk budget moves, this moves with it.
        self.fetch_slow("/equip", &params, Duration::from_secs(600)).await
    }

    /// Plans equipping for SEVERAL champions in one `/equip?targets=` call —
    /// always a dry run, nothing moves. One call replaces one preview per
    /// champion, each of which walked the whole account's equip map again
    /// (O(members × account) — minutes of "Checking…" on a real batch);
    /// the bridge builds its maps once and checks the
    /// vault ceiling over the batch's concatenated steps in walk order.
    /// `gear_bias`/`acc_bias`: net vault-occupancy growth (per pool) the
    /// caller's EARLIER chunks of the same logical batch would leave behind —
    /// the plugin's capacity census only sees one call, so the caller carries
    /// the running total across its chunks. Zero for a one-call batch.
    pub async fn plan_equip_batch(
        &self,
        targets: &[EquipPlanTarget],
        gear_bias: i64,
        acc_bias: i64,
    ) -> LinkResult<Vec<EquipPlanRow>> {
        let spec = batch_spec(targets);
        let names = EquipNameParams::from_surface();
        let gear_bias = gear_bias.to_string();
        let acc_bias = acc_bias.to_string();
        let mut params = vec![
            ("targets", spec.as_str()),
            ("gearBias", gear_bias.as_str()),
            ("accBias", acc_bias.as_str()),
        ];
        params.extend(names.pairs());
        // Planning issues no commands, but a big batch still walks big maps.
        let out: EquipPlanBatch =
            self.fetch_slow("/equip", &params, Duration::from_secs(120)).await?;
        Ok(out.plans)
    }

    /// Equips SEVERAL champions in one `/equip?targets=&dryRun=0` call. The
    /// bridge runs them in waves sized to the vault's free space: every piece
    /// coming off a wave leaves in one command per champion losing pieces —
    /// once, however many members she gives to — then one activate per
    /// member. The game runs commands one after another (~0.45 s each), so
    /// fewer commands is the whole gain. What a wave does not land, the
    /// bridge walks slot by slot. One row per target, in order, each with its
    /// own route; a member the vault cannot take even slot by slot is an
    /// `error` row. **Changes are server-persistent.**
    pub async fn equip_batch(&self, targets: &[EquipPlanTarget]) -> LinkResult<Vec<EquipPlanRow>> {
        let spec = batch_spec(targets);
        let names = EquipNameParams::from_surface();
        let mut params = vec![("targets", spec.as_str()), ("dryRun", "0")];
        params.extend(names.pairs());
        // Bounded by the bridge's own walk budget (480 s) like `/equip`.
        let out: EquipPlanBatch =
            self.fetch_slow("/equip", &params, Duration::from_secs(600)).await?;
        Ok(out.plans)
    }

    /// The static effect map: `EffectTypeId -> {name, category}` (e.g. 10 ->
    /// {"Stun","StatusDebuff"}). Static data, so the caller caches it.
    pub async fn effect_names(&self) -> LinkResult<serde_json::Value> {
        self.fetch_raw("/effect-names", &[]).await
    }

    /// The static skill-name map: `SkillTypeId -> display name` (e.g. 3101 ->
    /// "Eviscerate"). Complete (every skill in static data); static, so cached.
    pub async fn skill_names(&self) -> LinkResult<serde_json::Value> {
        self.fetch_raw("/skill-names", &[]).await
    }

    /// The champion-TAG name map: `HeroMarker value -> {_key, name}` (100 ->
    /// "Build I"). The enum member names are internal, so display text must
    /// come from here. Static, so the caller caches it.
    pub async fn marker_names(&self) -> LinkResult<serde_json::Value> {
        self.fetch_raw("/marker-names", &[]).await
    }

    /// The LOCALIZED skill-description map: `SkillTypeId -> tooltip text`
    /// (game markup/placeholders preserved). `ids` (comma list) limits the
    /// fetch; empty = every skill. Static, so the caller caches it.
    pub async fn skill_descriptions(&self, ids: &str) -> LinkResult<serde_json::Value> {
        if ids.is_empty() {
            self.fetch_raw("/skill-descriptions", &[]).await
        } else {
            self.fetch_raw("/skill-descriptions", &[("ids", ids)]).await
        }
    }

    /// Bulk skill static-data records (`{"total":N,"items":[…]}`, generic
    /// reflected shape) — `params` are `/skill-types` query pairs (`ids`, or
    /// `from` + `count`). The corpus tool (scripts/dump-skills.mjs) drives the
    /// endpoint directly; this method exists for the game-truth verifier.
    pub async fn skill_types(&self, params: &[(&str, &str)]) -> LinkResult<serde_json::Value> {
        self.fetch_raw("/skill-types", params).await
    }

    /// The LOCALIZED hero-name map: `HeroTypeId -> {name, short}` (the baked
    /// DefaultValues are placeholders for many champions). Static, cached by
    /// the caller. Errors on plugins that predate the endpoint.
    pub async fn hero_names(&self) -> LinkResult<serde_json::Value> {
        self.fetch_raw("/hero-names", &[]).await
    }

    /// An icon by its ASSET name from any loaded bundle (`{name, w, h, png}`) —
    /// used for the kit-skill sprite convention. Misses are routine (lazy
    /// bundles), so failures log at debug like `icon`.
    pub async fn icon_by_name(&self, name: &str) -> LinkResult<serde_json::Value> {
        let outcome = self.request("/icon-by-name", &[("name", name)]).await;
        if let Err(e) = &outcome {
            log::debug!("icon-by-name {name}: {e}");
        }
        outcome
    }

    /// The real game icon for an entity, as a base64 PNG: `{name, w, h, png}`.
    /// `kind` is "hero" (avatar, keyed by hero type id) or "effect" (buff/debuff,
    /// keyed by KindId like "Freeze"); `id` is that key as a string. Resolves only
    /// while the id's art bundle is loaded (see the bridge's `/icon`).
    /// Icon misses are ROUTINE (the art's bundle may simply not be loaded
    /// yet), so failures log at debug — not warn like other endpoints.
    pub async fn icon(&self, kind: &str, id: &str) -> LinkResult<serde_json::Value> {
        self.fetch_quiet("/icon", &[("kind", kind), ("id", id)]).await
    }

    /// [`Self::icon`] for MANY ids of one kind: `{icons: {id: {name,w,h,png}|null}}`.
    ///
    /// The bridge walks its whole asset catalogue once per `/icon` call, so N
    /// separate lookups cost N catalogue scans AND N paced round-trips; this
    /// collapses both to one. Ids whose art isn't loaded come back `null`
    /// (routine — bundles load lazily), so a partial answer is a success.
    pub async fn icons(&self, kind: &str, ids: &str) -> LinkResult<serde_json::Value> {
        self.fetch_quiet("/icons", &[("kind", kind), ("ids", ids)]).await
    }

    /// The game's own icon identity per artifact id: `{icons: {id: url|null}}`
    /// (e.g. `"UI/Artifacts/Speed_Helmet"`). The url's basename is the sprite
    /// name `icon(kind="artifact", …)` serves, so gear shows the art the game
    /// itself would draw. Misses are routine (art bundle not loaded) — debug.
    pub async fn artifact_icon_urls(&self, ids: &str) -> LinkResult<serde_json::Value> {
        self.fetch_quiet("/artifact-icon-urls", &[("ids", ids)]).await
    }

    /// Closes all open overlays/dialogs (e.g. a battle-finish dialog), so a
    /// fight loop can advance.
    pub async fn overlay_close_all(&self) -> LinkResult<()> {
        self.fetch_raw("/overlay-close-all", &[]).await?;
        Ok(())
    }

    /// Active in-game UI views (dialogs/overlays) with their context types.
    pub async fn views(&self) -> LinkResult<Vec<GameView>> {
        let list: ViewList = self.fetch("/views", &[]).await?;
        Ok(list.views)
    }

    /// Names of the currently-open dialogs (convenience over [`views`]).
    pub async fn open_dialogs(&self) -> LinkResult<Vec<String>> {
        Ok(self.views().await?.into_iter().map(|v| v.name).collect())
    }

    /// Names of the client's currently loaded asset bundles (`/bundles`) —
    /// used by the diagnostics to verify the SSOT icon-bundle names.
    pub async fn bundles(&self) -> LinkResult<Vec<String>> {
        #[derive(Deserialize)]
        struct BundleList {
            #[serde(default)]
            bundles: Vec<String>,
        }
        let list: BundleList = self.fetch("/bundles", &[]).await?;
        Ok(list.bundles)
    }

    /// Inspects a dialog's MVVM context, optionally a nested object addressed by
    /// `path` (segments are field names; `#N` indexes a list — e.g.
    /// `"_battle/_value/_opponents/_list/#0"`). Returns the raw bridge JSON:
    /// either a leaf value (`{"string"|"int"|"long"|"bool"|"float": …}`) or a
    /// structure dump (`{"context","methods","fields"}`).
    ///
    /// With no `path` it asks only whether the dialog is open, and "no" is
    /// an answer, not a failure: it logs at debug. Every wait for a screen
    /// polls this way, and each poll before the screen came up wrote a warn
    /// (hundreds of "dialog not open" lines). A `path`
    /// into the dialog still warns — a field gone from an open screen is
    /// what a game update looks like.
    pub async fn context_inspect(
        &self,
        dialog: &str,
        path: Option<&str>,
    ) -> LinkResult<serde_json::Value> {
        match path {
            Some(p) => self.fetch_raw("/context-inspect", &[("dialog", dialog), ("path", p)]).await,
            None => self.context_inspect_quiet(dialog, None).await,
        }
    }

    /// Inspects MANY paths under one dialog context in a single request —
    /// [`Self::context_inspect`] batched.
    ///
    /// One request is ONE hop onto the game's main (render) thread, so a
    /// caller that reads a whole structure field-by-field pays the game a
    /// stutter per field. Composing a battle snapshot this way is 150-250
    /// hops a turn; batching makes it a handful. Prefer this wherever the
    /// paths are known up front.
    ///
    /// Returns the per-path map: `{"<path>": <dump-or-leaf-or-error>}`. A path
    /// that cannot be resolved yields `{"error": …}` in its own slot and does
    /// NOT fail the batch — read each slot on its own merits, exactly as if it
    /// had been fetched alone. An empty `paths` yields an empty map.
    ///
    /// Quiet, like [`Self::context_inspect_quiet`]: batched reads are the hot
    /// path (the recorder polls them during a fight) and a missing field is an
    /// ordinary outcome there, not something to spam the warn log with.
    pub async fn context_inspect_many(
        &self,
        dialog: &str,
        paths: &[String],
    ) -> LinkResult<std::collections::HashMap<String, serde_json::Value>> {
        if paths.is_empty() {
            return Ok(std::collections::HashMap::new());
        }
        // The bridge splits on commas, so a path containing one would be torn
        // into two unresolvable halves. No game path uses commas (segments are
        // field names and `#N` indexes); dropping such a path keeps the batch
        // honest rather than silently returning a value for the wrong field.
        let usable: Vec<&str> =
            paths.iter().filter(|p| !p.contains(',')).map(String::as_str).collect();

        // …and the batch is a GET, so the whole path list rides in the QUERY
        // STRING. `HttpListener` sits on http.sys, whose default request-line
        // ceiling is 16 KB — past it the batch is rejected WHOLESALE with a
        // 400, and the caller's `unwrap_or_default()` turns that into "this
        // champion has no skills and no buffs": a silently wrong recording
        // rather than a visible failure. Battle paths are ~110-180 bytes each
        // once encoded, so the ceiling is around 90 entries — reachable by a
        // heavily buffed champion, and trivially reachable by a torn `_size`.
        //
        // So chunk instead of truncating: every requested path is still asked
        // for, just across as many hops as the budget needs. One extra hop on
        // an extreme turn is worth incomparably more than a lost snapshot,
        // and the common case (well under the budget) is still exactly one
        // request, which is the whole point of batching.
        let mut results = std::collections::HashMap::new();
        for chunk in joined_chunks(&usable) {
            let joined = chunk.join(",");
            let started = std::time::Instant::now();
            let outcome = self
                .request("/context-inspect-many", &[("dialog", dialog), ("paths", &joined)])
                .await;
            // At `trace`, not `debug`: this is the hot path, and the line is
            // only wanted when a slow read is being broken into its hops.
            log::trace!(
                "GET /context-inspect-many {} paths ({:.0?})",
                chunk.len(),
                started.elapsed()
            );
            match outcome {
                Ok(value) => {
                    if let Some(map) = value.get("results").and_then(|r| {
                        serde_json::from_value::<
                                std::collections::HashMap<String, serde_json::Value>,
                            >(r.clone())
                            .ok()
                    }) {
                        results.extend(map);
                    }
                }
                // Per-CHUNK, like the bridge's per-path errors: one failed
                // chunk costs its own paths, never the whole batch.
                Err(e) => log::debug!("GET /context-inspect-many miss: {e}"),
            }
        }
        Ok(results)
    }

    /// Like [`Self::context_inspect`], but failures log at debug — for probes
    /// where a missing field is an expected outcome (e.g. per-mode bonus
    /// sources), so routine misses don't spam the warn log.
    pub async fn context_inspect_quiet(
        &self,
        dialog: &str,
        path: Option<&str>,
    ) -> LinkResult<serde_json::Value> {
        let query: Vec<(&str, &str)> = match path {
            Some(p) => vec![("dialog", dialog), ("path", p)],
            None => vec![("dialog", dialog)],
        };
        self.fetch_quiet("/context-inspect", &query).await
    }

    /// [`Self::context_inspect_quiet`] of a structure that may simply not be
    /// there: its dump when it has fields, `None` when it is absent (a miss,
    /// or no structure) — and an error only when the request never got
    /// through (`Unreachable`: the game froze or closed), which says nothing
    /// about it. A poll that ends something on `None` reads through this.
    pub async fn context_inspect_present(
        &self,
        dialog: &str,
        path: Option<&str>,
    ) -> LinkResult<Option<serde_json::Value>> {
        match self.context_inspect_quiet(dialog, path).await {
            Ok(v) => Ok(v.get("fields").is_some().then_some(v)),
            Err(e @ LinkError::Unreachable(_)) => Err(e),
            Err(_) => Ok(None),
        }
    }

    /// The plugin's battle-event capture (SSOT `battle.events`): with
    /// `install`, hooks the engine's apply-command method (idempotent — the
    /// plugin installs once per game run and answers the same afterwards);
    /// lists the captured records from `from` on. Each record is then walked
    /// through the ordinary context routes under its root prefix.
    ///
    /// Only the records of the engine on screen are listed: the game plays
    /// background battles on engines of their own, through the same hooked
    /// method, and their commands are no moves of this fight. The plugin
    /// resolves the engine from the battle screen's processor path, and
    /// keeps the last one it found for the read after the screen is gone.
    ///
    /// The `install` call (a fight starting) lists EVERY engine: it only
    /// picks the first record past a moment, and the engine kept then may
    /// still be the LAST fight's — filtered by it, this fight's opening
    /// records are hidden and the cursor starts past them for good.
    ///
    /// Quiet on failure: an older plugin has no such route, and that must
    /// read as "no exact rows" for the recorder, not as a fault.
    pub async fn battle_events(&self, install: bool, from: i64) -> LinkResult<BattleEventsList> {
        let b = &surface::surface().battle;
        let e = &b.events;
        let from = from.to_string();
        let mut query: Vec<(&str, &str)> = vec![("from", &from)];
        if install {
            query.push(("install", "1"));
            query.push(("type", &e.hook_type));
            query.push(("method", &e.hook_method));
        } else {
            query.push(("dialog", &b.dialog));
            query.push(("path", &b.record.processor_path));
        }
        let value = self.request("/battle-events", &query).await?;
        serde_json::from_value(value).map_err(|source| LinkError::Payload {
            endpoint: "/battle-events".into(),
            source: Arc::new(source),
        })
    }

    /// `/call-events`: calls of caller-named game methods, captured by hooks
    /// (gamebridge `CallEvents`). With `install`, each `Type:Method` named is
    /// hooked first (once per game run). The listing holds the records from
    /// `from` on; a record's argument N is walked as `@call-event:SEQ:N`.
    ///
    /// Quiet on failure: asked every few seconds, and an older plugin has no
    /// such route — that must read as "no hook", not as a fault in the log.
    pub async fn call_events(
        &self,
        install: Option<&str>,
        from: i64,
    ) -> LinkResult<serde_json::Value> {
        let from = from.to_string();
        let mut query: Vec<(&str, &str)> = vec![("from", &from)];
        if let Some(hooks) = install {
            query.push(("install", "1"));
            query.push(("hooks", hooks));
        }
        self.fetch_quiet("/call-events", &query).await
    }

    /// Invokes a method on a dialog's context (optionally nested via `path`) —
    /// the "press this button" primitive for view-model flows. Pass `arg` for a
    /// one-argument method: `"true"`/`"false"` for bools, any integer for int
    /// parameters (skill ids/indices); `None` for a
    /// zero-arg method.
    pub async fn context_call(
        &self,
        dialog: &str,
        path: Option<&str>,
        method: &str,
        arg: Option<&str>,
    ) -> LinkResult<()> {
        let mut query = call_query(dialog, path, method);
        if let Some(a) = arg {
            query.push(("arg", a));
        }
        self.fetch_raw("/context-call", &query).await?;
        Ok(())
    }

    /// A UI scene object's context (`/ui-invoke`): with `probe` it READS the
    /// member at `path` (answers `context`); without, it calls `method` — a
    /// click is a WRITE. The Doom Tower map's floor slots are reached this way.
    pub async fn ui_invoke(
        &self,
        object: &str,
        method: Option<&str>,
        probe_path: Option<&str>,
    ) -> LinkResult<serde_json::Value> {
        let mut query = vec![("object", object)];
        if let Some(m) = method {
            query.push(("method", m));
        }
        if let Some(p) = probe_path {
            query.push(("probe", "1"));
            query.push(("path", p));
        }
        self.fetch_raw("/ui-invoke", &query).await
    }

    /// WRITE — calls `method` on the context at `path` INSIDE a scene
    /// object's context (`/ui-invoke` with a path): the Cursed City map
    /// context's own Amius item has no scene object that answers it.
    pub async fn ui_invoke_at(
        &self,
        object: &str,
        path: &str,
        method: &str,
    ) -> LinkResult<serde_json::Value> {
        self.fetch_raw("/ui-invoke", &[("object", object), ("path", path), ("method", method)])
            .await
    }

    /// READ — the int of field `field` (an IntProperty's backing value) on
    /// the member at `probe_path` of a UI scene object's context; None when
    /// the object or the field is not there.
    pub async fn ui_probe_int(&self, object: &str, probe_path: &str, field: &str) -> Option<i64> {
        let r = self.ui_invoke(object, None, Some(probe_path)).await.ok()?;
        probe_int_of(&r, field)
    }

    /// Like [`Self::context_call`], but RETURNS the bridge's response — for
    /// zero-arg getters (`get_Active`, `get_AutoBattleSelected`) whose value is
    /// the point. The value lands in the response's `returned` field.
    pub async fn context_call_read(
        &self,
        dialog: &str,
        path: Option<&str>,
        method: &str,
    ) -> LinkResult<serde_json::Value> {
        self.fetch_raw("/context-call", &call_query(dialog, path, method)).await
    }

    /// Like [`Self::context_call_read`], but a failure logs at debug — for a
    /// read where a miss is the expected answer (a list read until its first
    /// missing row), so the poll does not fill the warn log.
    pub async fn context_call_read_quiet(
        &self,
        dialog: &str,
        path: Option<&str>,
        method: &str,
    ) -> LinkResult<serde_json::Value> {
        self.fetch_quiet("/context-call", &call_query(dialog, path, method)).await
    }

    /// [`Self::context_call_read`] of an int getter: its `returned` int.
    pub async fn context_read_int(
        &self,
        dialog: &str,
        path: Option<&str>,
        method: &str,
    ) -> Option<i64> {
        self.context_call_read(dialog, path, method)
            .await
            .ok()?
            .get("returned")?
            .get("int")?
            .as_i64()
    }

    /// `/context-call` with TYPED argument specs (the `/call-held` language,
    /// e.g. `i:2;n:`), bound by parameter type — the way into an overloaded
    /// method or one whose argument is not a plain bool or int. `hold` keeps
    /// the return under that name (`@held:<hold>`) for a later read.
    pub async fn context_call_args(
        &self,
        dialog: &str,
        path: Option<&str>,
        method: &str,
        args: &str,
        hold: Option<&str>,
    ) -> LinkResult<serde_json::Value> {
        let mut query = vec![("dialog", dialog), ("method", method), ("args", args)];
        if let Some(p) = path {
            query.push(("path", p));
        }
        if let Some(h) = hold {
            query.push(("hold", h));
        }
        self.fetch_raw("/context-call", &query).await
    }

    /// Invokes a method taking an `Int32[]` — with `opt` present, the
    /// `(Int32[], Nullable<Int32>)` overload (`Some(Some(v))` passes `v`,
    /// `Some(None)` the empty nullable). The bridge binds by PARAMETER TYPE,
    /// so this can never hit a same-arity overload of a different shape.
    /// The dungeon-start form: `StartBattle(selected_hero_ids)`.
    pub async fn context_call_ints(
        &self,
        dialog: &str,
        path: Option<&str>,
        method: &str,
        ints: &[i64],
        opt: Option<Option<i64>>,
    ) -> LinkResult<()> {
        let joined = ints.iter().map(|v| v.to_string()).collect::<Vec<_>>().join(",");
        let mut query = vec![("dialog", dialog), ("method", method), ("argInts", joined.as_str())];
        if let Some(p) = path {
            query.push(("path", p));
        }
        let opt_text;
        if let Some(o) = opt {
            opt_text = match o {
                Some(v) => v.to_string(),
                None => "null".to_owned(),
            };
            query.push(("argOpt", opt_text.as_str()));
        }
        self.fetch_raw("/context-call", &query).await?;
        Ok(())
    }

    /// Like [`Self::context_call`], but the argument is an OBJECT addressed by
    /// walker path (`arg_path`) — for methods whose parameter is a reference
    /// (e.g. `ClientBattleMode.SelectSkill(SkillData)`), where an int would
    /// only ever pass null.
    pub async fn context_call_obj(
        &self,
        dialog: &str,
        path: Option<&str>,
        method: &str,
        arg_path: &str,
    ) -> LinkResult<()> {
        let mut query = vec![("dialog", dialog), ("method", method), ("argPath", arg_path)];
        if let Some(p) = path {
            query.push(("path", p));
        }
        self.fetch_raw("/context-call", &query).await?;
        Ok(())
    }

    /// Invokes a static method on a game type by full name, with an optional
    /// int argument (e.g. a screen transition, or a dungeon region id).
    pub async fn call_static(
        &self,
        type_name: &str,
        method: &str,
        arg: Option<i64>,
    ) -> LinkResult<()> {
        match arg {
            Some(a) => {
                let a = a.to_string();
                self.fetch_raw(
                    "/call-static",
                    &[("type", type_name), ("method", method), ("arg", a.as_str())],
                )
                .await?
            }
            None => {
                self.fetch_raw("/call-static", &[("type", type_name), ("method", method)]).await?
            }
        };
        Ok(())
    }

    /// The bridge's HELD-OBJECT routes (gamebridge `Held`; meta-model.md
    /// "Objects held across requests"): a zero-arg context call whose return
    /// is kept under `hold`, a constructed object kept under `hold` (with an
    /// optional method call whose return is kept under `hold_result`), a
    /// method call on a held object, and the release. `args`/`ctor`/`set` are
    /// the typed spec language of [`Self::call_static_args`] plus `dp:<root>|<path>`.
    pub async fn context_call_hold(
        &self,
        dialog: &str,
        path: &str,
        method: &str,
        hold: &str,
    ) -> LinkResult<serde_json::Value> {
        self.fetch_raw(
            "/context-call",
            &[("dialog", dialog), ("path", path), ("method", method), ("hold", hold)],
        )
        .await
    }

    pub async fn call_new_held(
        &self,
        type_name: &str,
        ctor: Option<&str>,
        method: Option<&str>,
        args: Option<&str>,
        hold: Option<&str>,
        hold_result: Option<&str>,
    ) -> LinkResult<serde_json::Value> {
        let mut query = vec![("type", type_name)];
        for (k, v) in [
            ("ctor", ctor),
            ("method", method),
            ("args", args),
            ("hold", hold),
            ("holdResult", hold_result),
        ] {
            if let Some(v) = v {
                query.push((k, v));
            }
        }
        self.fetch_raw("/call-new", &query).await
    }

    pub async fn call_held(
        &self,
        name: &str,
        method: Option<&str>,
        args: Option<&str>,
        hold_result: Option<&str>,
        set: Option<&str>,
    ) -> LinkResult<serde_json::Value> {
        let mut query = vec![("name", name)];
        for (k, v) in
            [("method", method), ("args", args), ("holdResult", hold_result), ("set", set)]
        {
            if let Some(v) = v {
                query.push((k, v));
            }
        }
        self.fetch_raw("/call-held", &query).await
    }

    /// A hold name of its own for one read (`prefix` + a counter): two reads
    /// at once must not drop each other's object.
    pub fn hold_name(prefix: &str) -> String {
        static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        format!("{prefix}{}", NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed))
    }

    /// Calls a zero-arg STATIC method (a property getter, say) and keeps its
    /// return under `hold`, for reads through `@held:<hold>`; drop it after
    /// with [`Self::held_drop`].
    pub async fn call_static_hold(
        &self,
        type_name: &str,
        method: &str,
        hold: &str,
    ) -> LinkResult<serde_json::Value> {
        self.fetch_raw("/call-static", &[("type", type_name), ("method", method), ("hold", hold)])
            .await
    }

    /// Releases a held object (its name, or `*` for every one).
    pub async fn held_drop(&self, name: &str) -> LinkResult<()> {
        self.fetch_raw("/held", &[("drop", name)]).await?;
        Ok(())
    }

    /// SEVERAL held-object / context requests in ONE hop onto the game's
    /// render thread (`/batch`; meta-model.md "Objects held across
    /// requests"). Each op is a route of that family with its query; they
    /// run in order and stop at the first that answers an error (a hold that
    /// came back empty does not stop it; [`reply`] reads it as a failure).
    /// The answer holds one raw reply per op that
    /// ran, in order — `Value::Null` for the ones after the stop — so a caller
    /// reads `replies[i]` exactly as it would read that route's own reply.
    ///
    /// Every route is a hop, and a hop waits for the game's next frame: a
    /// shadow battle step was a dozen of them, and the waits, not the work,
    /// were its cost. The body is a POST, so it carries any number of paths
    /// without the request-line ceiling `context_inspect_many` chunks under.
    pub async fn batch(&self, ops: &[BatchOp]) -> LinkResult<Vec<serde_json::Value>> {
        if ops.is_empty() {
            return Ok(Vec::new());
        }
        let started = std::time::Instant::now();
        let value = self.post_batch(ops, &[]).await?;
        let mut replies: Vec<serde_json::Value> =
            value.get("results").and_then(|r| r.as_array()).cloned().unwrap_or_default();
        let took = started.elapsed();
        if took >= SLOW {
            log::debug!(
                "POST /batch {} ops, {} ran ({took:.0?}) ms={}",
                ops.len(),
                replies.len(),
                value.get("ms").map_or(String::new(), |m| m.to_string())
            );
        }
        replies.resize(ops.len(), serde_json::Value::Null);
        Ok(replies)
    }

    /// [`Self::batch`] with the bridge's own time per reply (its `ms`, in
    /// ms, one per reply — a `#repeat` block answers as one): what each part
    /// of a request cost the game, told from the wait around it.
    /// Also answers the reply's size in bytes.
    pub async fn batch_timed(
        &self,
        ops: &[BatchOp],
    ) -> LinkResult<(Vec<serde_json::Value>, Vec<f64>, usize)> {
        if ops.is_empty() {
            return Ok((Vec::new(), Vec::new(), 0));
        }
        let (value, bytes) = self.post_batch_sized(ops, &[]).await?;
        let mut replies: Vec<serde_json::Value> =
            value.get("results").and_then(|r| r.as_array()).cloned().unwrap_or_default();
        let ms: Vec<f64> = value
            .get("ms")
            .and_then(|m| m.as_array())
            .map(|a| a.iter().filter_map(serde_json::Value::as_f64).collect())
            .unwrap_or_default();
        replies.resize(ops.len(), serde_json::Value::Null);
        Ok((replies, ms, bytes))
    }

    /// [`Self::batch`] run again and again in ONE hop (the bridge's repeated
    /// `/batch`): until any of `until` (`root|path=value`, a scalar's value
    /// text) reads true before a round, a line fails, `repeat` rounds ran,
    /// or `slice_ms` of the game's frame was spent — ask again for more.
    /// Answers the last round's replies and how far it went.
    pub async fn batch_repeat(
        &self,
        ops: &[BatchOp],
        repeat: usize,
        until: &[String],
        slice_ms: u32,
    ) -> LinkResult<Repeated> {
        let mut query: Vec<(&str, String)> =
            vec![("repeat", repeat.to_string()), ("sliceMs", slice_ms.to_string())];
        query.extend(until.iter().map(|u| ("until", u.clone())));
        let value = self.post_batch(ops, &query).await?;
        let replies = value.get("results").and_then(|r| r.as_array()).cloned().unwrap_or_default();
        Ok(Repeated {
            replies,
            rounds: value.get("rounds").and_then(|r| r.as_u64()).unwrap_or(0) as usize,
            met: value.get("met").and_then(|m| m.as_bool()).unwrap_or(false),
            stopped: value.get("stopped").and_then(|s| s.as_i64()).filter(|s| *s >= 0),
        })
    }

    /// `ops` POSTed to the bridge's `/batch` with `query`, its JSON answered;
    /// a top-level `error` is a rejection ([`Self::batch`],
    /// [`Self::batch_repeat`]).
    async fn post_batch(
        &self,
        ops: &[BatchOp],
        query: &[(&str, String)],
    ) -> LinkResult<serde_json::Value> {
        self.post_batch_sized(ops, query).await.map(|(value, _)| value)
    }

    /// [`Self::post_batch`] and the reply's size in bytes.
    async fn post_batch_sized(
        &self,
        ops: &[BatchOp],
        query: &[(&str, String)],
    ) -> LinkResult<(serde_json::Value, usize)> {
        let body: String = ops.iter().map(BatchOp::line).collect::<Vec<_>>().join("\n");
        let text = self
            .http
            .post(format!("{}/batch", self.base_url()))
            .query(query)
            .header("content-type", "text/plain; charset=utf-8")
            .body(body)
            .send()
            .await?
            .error_for_status()?
            .text()
            .await?;
        let value: serde_json::Value = serde_json::from_str(&text).map_err(|source| {
            LinkError::Payload { endpoint: "/batch".into(), source: std::sync::Arc::new(source) }
        })?;
        if let Some(message) = value.get("error").and_then(|e| e.as_str()) {
            log::warn!("POST /batch failed: {message}");
            return Err(LinkError::Rejected { endpoint: "/batch".into(), message: message.into() });
        }
        Ok((value, text.len()))
    }
}

/// What a [`GameLink::batch_repeat`] did.
#[derive(Debug, Clone)]
pub struct Repeated {
    /// The last round's replies (none when an `until` held before the first).
    pub replies: Vec<serde_json::Value>,
    /// The rounds that ran, the last one included.
    pub rounds: usize,
    /// An `until` read true.
    pub met: bool,
    /// The line of the last round that failed, if one did.
    pub stopped: Option<i64>,
}

/// One request of a [`GameLink::batch`]: a batchable route and its query.
#[derive(Debug, Clone)]
pub struct BatchOp {
    pub route: &'static str,
    pub query: Vec<(&'static str, String)>,
}

impl BatchOp {
    pub fn new(route: &'static str, query: &[(&'static str, &str)]) -> Self {
        Self { route, query: query.iter().map(|(k, v)| (*k, (*v).to_owned())).collect() }
    }

    /// A read answered COMPACT (the bridge's `Il2CppUi.Compact`): each
    /// field its name and `i32`, its `i64` only where it differs, no
    /// offset or type, a missing path's error without its text. Only a
    /// lean read (`fields` named) is compacted; `dump::field_i64` reads the
    /// `i32` where the `i64` is left out.
    pub fn compact(mut self) -> Self {
        self.query.push(("compact", "1".to_owned()));
        self
    }

    /// `/ui-invoke` as a READ of the member at `path` on a scene object's
    /// context — [`GameLink::ui_probe_int`] in a batch ([`probe_int_of`]).
    pub fn ui_probe(object: &str, path: &str) -> Self {
        Self::new("/ui-invoke", &[("object", object), ("probe", "1"), ("path", path)])
    }

    /// [`Self::ui_probe`] dumping only `fields` — a full dump of a map item
    /// is several times the cost, and a map holds hundreds.
    pub fn ui_probe_fields(object: &str, path: &str, fields: &[&str]) -> Self {
        let f = fields.join(",");
        Self::new(
            "/ui-invoke",
            &[("object", object), ("probe", "1"), ("path", path), ("fields", f.as_str())],
        )
    }

    /// `/call` — a zero- or one-arg method on a session model path.
    pub fn call(path: &str, method: &str, arg: Option<&str>) -> Self {
        let mut q = vec![("path", path), ("method", method)];
        if let Some(a) = arg {
            q.push(("arg", a));
        }
        Self::new("/call", &q)
    }

    /// `/context-inspect-many` under `dialog` — the paths may carry `#*`
    /// (every element of the list before it, answered under its concrete
    /// path), which is what lets a list and its elements ride in one hop.
    pub fn inspect_many(dialog: &str, paths: &[String]) -> Self {
        Self::new("/context-inspect-many", &[("dialog", dialog), ("paths", &paths.join(","))])
    }

    /// [`Self::inspect_many`] as a LEAN dump: no methods, and only the
    /// `fields` named on each object — what a reader that walks hundreds of
    /// objects a step wants (a full results tree was 3 MB a step, most of
    /// it method lists). The names are the caller's, off the SSOT.
    pub fn inspect_many_fields(dialog: &str, paths: &[String], fields: &[&str]) -> Self {
        Self::new(
            "/context-inspect-many",
            &[("dialog", dialog), ("paths", &paths.join(",")), ("fields", &fields.join(","))],
        )
    }

    /// [`Self::inspect_many`] over DICTIONARIES whose keys and values are
    /// plain values: their cells decoded, no fields (`none` is any name the
    /// objects do not carry a value worth reading under).
    pub fn inspect_many_cells(dialog: &str, paths: &[String], none: &str) -> Self {
        let mut op = Self::inspect_many_fields(dialog, paths, &[none]);
        op.query.push(("decodeCells", "1".to_owned()));
        op
    }

    /// [`Self::inspect`] as a lean dump of the `fields` named.
    pub fn inspect_fields(dialog: &str, path: Option<&str>, fields: &[&str]) -> Self {
        let f = fields.join(",");
        let mut q = vec![("dialog", dialog)];
        if let Some(p) = path {
            q.push(("path", p));
        }
        q.push(("fields", &f));
        Self::new("/context-inspect", &q)
    }

    /// `/context-inspect` under `dialog`.
    pub fn inspect(dialog: &str, path: Option<&str>) -> Self {
        let mut q = vec![("dialog", dialog)];
        if let Some(p) = path {
            q.push(("path", p));
        }
        Self::new("/context-inspect", &q)
    }

    /// `/call-held` — the same shape as [`GameLink::call_held`].
    pub fn call_held(
        name: &str,
        method: Option<&str>,
        args: Option<&str>,
        hold_result: Option<&str>,
        set: Option<&str>,
    ) -> Self {
        let mut q = vec![("name", name)];
        for (k, v) in
            [("method", method), ("args", args), ("holdResult", hold_result), ("set", set)]
        {
            if let Some(v) = v {
                q.push((k, v));
            }
        }
        Self::new("/call-held", &q)
    }

    /// `/call-new` — the same shape as [`GameLink::call_new_held`].
    pub fn call_new(
        type_name: &str,
        ctor: Option<&str>,
        method: Option<&str>,
        args: Option<&str>,
        hold: Option<&str>,
        hold_result: Option<&str>,
    ) -> Self {
        let mut q = vec![("type", type_name)];
        for (k, v) in [
            ("ctor", ctor),
            ("method", method),
            ("args", args),
            ("hold", hold),
            ("holdResult", hold_result),
        ] {
            if let Some(v) = v {
                q.push((k, v));
            }
        }
        Self::new("/call-new", &q)
    }

    /// `/context-call` with a held return — [`GameLink::context_call_hold`].
    pub fn context_call_hold(dialog: &str, path: &str, method: &str, hold: &str) -> Self {
        Self::new(
            "/context-call",
            &[("dialog", dialog), ("path", path), ("method", method), ("hold", hold)],
        )
    }

    /// `/context-call` with TYPED argument specs (the `/call-held` language),
    /// bound by parameter type — the way into an overloaded method, where the
    /// arity forms of [`GameLink::context_call`] take whichever overload
    /// comes first.
    pub fn context_call_args(dialog: &str, path: &str, method: &str, args: &str) -> Self {
        Self::new(
            "/context-call",
            &[("dialog", dialog), ("path", path), ("method", method), ("args", args)],
        )
    }

    /// The op as one line of the batch body: the route, then the query
    /// percent-encoded so a path's `/`, `#`, `<`, `>` and `|` travel intact.
    fn line(&self) -> String {
        fn enc(s: &str) -> String {
            let mut out = String::with_capacity(s.len() + 8);
            for b in s.bytes() {
                match b {
                    b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                        out.push(b as char)
                    }
                    _ => out.push_str(&format!("%{b:02X}")),
                }
            }
            out
        }
        let q: Vec<String> =
            self.query.iter().map(|(k, v)| format!("{}={}", enc(k), enc(v))).collect();
        format!("{}?{}", self.route, q.join("&"))
    }
}

/// A batch reply as its route would have answered: `Err` for an error body
/// (or a hold that produced nothing), which is also what an op after the
/// batch's stop reads as.
pub fn reply(route: &str, v: &serde_json::Value) -> LinkResult<serde_json::Value> {
    let err = v
        .get("error")
        .or_else(|| v.get("holdError"))
        .and_then(|e| e.as_str())
        .map(str::to_owned)
        .or_else(|| v.is_null().then(|| "not run (an earlier op of the batch failed)".to_owned()));
    match err {
        Some(message) => Err(LinkError::Rejected { endpoint: route.to_owned(), message }),
        None => Ok(v.clone()),
    }
}

/// A `/call` batch reply's `returned`, as the bridge prints it ("True",
/// "3"); None for an error body or a call that returned nothing.
pub fn call_returned(v: &serde_json::Value) -> Option<String> {
    reply("/call", v).ok()?.get("returned")?.as_str().map(str::to_owned)
}

/// The int of field `field` in a `/ui-invoke` probe reply (an IntProperty's or
/// a BoolProperty's backing value, a struct's Int32); None when it is not there.
pub fn probe_int_of(reply: &serde_json::Value, field: &str) -> Option<i64> {
    reply
        .get("context")?
        .get("fields")?
        .as_array()?
        .iter()
        .find(|f| f.get("name").and_then(|n| n.as_str()) == Some(field))?
        .get("i32")?
        .as_i64()
}

/// A number as the walker prints it: bare, a numeral, or a leaf (`{"int": 3}`).
fn number_of(v: &serde_json::Value) -> Option<i64> {
    v.as_i64()
        .or_else(|| v.as_str()?.trim().parse().ok())
        .or_else(|| ["int", "long", "value"].iter().find_map(|k| number_of(v.get(*k)?)))
}

/// A dictionary dump's `entries` (never `items`) as key/value pairs, each
/// key read by `key`; an entry whose key it cannot read is dropped.
fn dict_entries<K>(
    raw: &serde_json::Value,
    key: impl Fn(&serde_json::Value) -> Option<K>,
) -> Vec<(K, serde_json::Value)> {
    raw.get("entries")
        .and_then(|v| v.as_array())
        .map(|entries| {
            entries
                .iter()
                .filter_map(|e| {
                    Some((
                        key(e.get("key")?)?,
                        e.get("value").cloned().unwrap_or(serde_json::Value::Null),
                    ))
                })
                .collect()
        })
        .unwrap_or_default()
}

/// The number-keyed entries of a dictionary dump.
fn int_entries(raw: &serde_json::Value) -> Vec<(i64, serde_json::Value)> {
    dict_entries(raw, number_of)
}

/// One kind of soul the account holds: its grade and champion, and how many.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Soul {
    /// The game's soul type id — what the Soul Collection's slots carry.
    pub id: i64,
    pub grade: i64,
    /// The game's `HeroRarity` number.
    pub rarity: i64,
    pub base_type_id: i64,
    pub count: i64,
}

/// The held souls from `HeroSoulsCount`'s entries: an id the layout cannot
/// read, or a count of zero, is no soul.
fn souls_of(entries: &[(i64, serde_json::Value)]) -> Vec<Soul> {
    let layout = &surface::surface().altar_of_souls.souls;
    let mut out: Vec<Soul> = entries
        .iter()
        .filter_map(|(id, v)| {
            let count = number_of(v).filter(|n| *n > 0)?;
            let d = layout.decode(*id)?;
            Some(Soul {
                id: *id,
                grade: d.grade,
                rarity: d.rarity,
                base_type_id: d.base_type_id,
                count,
            })
        })
        .collect();
    out.sort_by_key(|s| s.id);
    out
}

#[cfg(test)]
mod soul_tests {
    use super::*;

    /// The walker prints a number-keyed dictionary with number keys; the read
    /// keeps them, names each soul from its id and drops what is not a soul.
    #[test]
    fn souls_read_from_a_number_keyed_dictionary() {
        let raw = serde_json::json!({ "entries": [
            { "key": 15412340, "value": 2 },
            { "key": "16612345", "value": { "int": 1 } },
            { "key": 999, "value": 1 },
            { "key": 13312340, "value": 0 },
        ]});
        let souls = souls_of(&int_entries(&raw));
        assert_eq!(
            souls,
            vec![
                Soul { id: 15412340, grade: 5, rarity: 4, base_type_id: 12340, count: 2 },
                Soul { id: 16612345, grade: 6, rarity: 6, base_type_id: 12345, count: 1 },
            ]
        );
    }
}

/// The `results` map of an inspect-many reply, empty when it answered none.
pub fn many_results(v: &serde_json::Value) -> std::collections::HashMap<String, serde_json::Value> {
    v.get("results").and_then(|r| serde_json::from_value(r.clone()).ok()).unwrap_or_default()
}

/// [`many_results`] taking the reply — no copy of a large tree.
pub fn take_results(v: serde_json::Value) -> std::collections::HashMap<String, serde_json::Value> {
    match v {
        serde_json::Value::Object(mut m) => {
            m.remove("results").and_then(|r| serde_json::from_value(r).ok()).unwrap_or_default()
        }
        _ => Default::default(),
    }
}

impl GameLink {
    /// Multi-arg static invoke: each entry of `args` is one TYPED spec the
    /// bridge parses (`i:5` int/enum · `l:`/`b:`/`f:`/`s:`/`n:` · `p:<path>`
    /// a session-rooted model object · `ap:<path>` app-model-rooted). Returns
    /// the raw response; its `returned` field carries the rendered result
    /// (scalars inline, the game's Fixed as raw i64 — divide by
    /// `battle.fixedScale`). The computed-stats reads (A10) drive the game's
    /// own calculators through this.
    pub async fn call_static_args(
        &self,
        type_name: &str,
        method: &str,
        args: &[&str],
    ) -> LinkResult<serde_json::Value> {
        let joined = args.join(";");
        self.fetch_raw(
            "/call-static",
            &[("type", type_name), ("method", method), ("args", joined.as_str())],
        )
        .await
    }

    /// Like [`Self::call_static_args`], but rejections log at debug — for
    /// calculator ladders where a rejected attempt is an EXPECTED outcome the
    /// caller degrades from (e.g. a per-hero setup source the account lacks),
    /// so routine misses don't spam the warn log.
    pub async fn call_static_args_quiet(
        &self,
        type_name: &str,
        method: &str,
        args: &[&str],
    ) -> LinkResult<serde_json::Value> {
        let joined = args.join(";");
        self.fetch_quiet(
            "/call-static",
            &[("type", type_name), ("method", method), ("args", joined.as_str())],
        )
        .await
    }

    /// Like [`Self::context_inspect`], with the composite collection-cell
    /// decoder ON (A11): dictionary/queue cells holding value-type structs
    /// (e.g. `StatImpactByEffects`' per-effect stat deltas) decode
    /// field-by-field instead of rendering as `{"decoded":false}` markers.
    pub async fn context_inspect_decoded(
        &self,
        dialog: &str,
        path: Option<&str>,
    ) -> LinkResult<serde_json::Value> {
        let mut query = vec![("dialog", dialog), ("decodeCells", "1")];
        if let Some(p) = path {
            query.push(("path", p));
        }
        self.fetch_raw("/context-inspect", &query).await
    }

    /// Calls a method on an object reached from a TYPE's static member — the
    /// static-singleton counterpart to the model-path call (the path's first
    /// segment is the static property/field, the rest instance hops). An int
    /// arg also serves ENUM parameters, e.g. the navigation
    /// `Perform(Destination)`.
    pub async fn type_call(
        &self,
        type_name: &str,
        path: &str,
        method: &str,
        arg: Option<i64>,
    ) -> LinkResult<()> {
        let arg_text;
        let mut query = vec![("type", type_name), ("path", path), ("method", method)];
        if let Some(a) = arg {
            arg_text = a.to_string();
            query.push(("arg", arg_text.as_str()));
        }
        self.fetch_raw("/type-call", &query).await?;
        Ok(())
    }

    /// Constructs a zero-arg type and invokes an instance method on it — the
    /// bridge's `/call-new`. This is how the per-destination transition
    /// classes are driven: each is one small class with an `Action(...)`, and
    /// they are the ONLY route to screens that have no static `Open*` of
    /// their own (Hydra and Chimera, for instance). `args` takes the same
    /// typed specs as [`Self::call_static_args`] — `n:` passes null.
    pub async fn call_new(
        &self,
        type_name: &str,
        method: &str,
        args: &[&str],
    ) -> LinkResult<serde_json::Value> {
        self.call_new_with(type_name, method, args, &[]).await
    }

    /// [`Self::call_new`] plus `name=spec` assignments applied to the fresh
    /// instance BEFORE the call. Some transitions carry their subject on a
    /// property rather than in the action's arguments
    /// (`DungeonRegionTransition._stage`), and without setting it they
    /// construct empty and navigate nowhere.
    pub async fn call_new_with(
        &self,
        type_name: &str,
        method: &str,
        args: &[&str],
        sets: &[String],
    ) -> LinkResult<serde_json::Value> {
        let joined = args.join(";");
        let set = sets.join(";");
        let mut params: Vec<(&str, &str)> =
            vec![("type", type_name), ("method", method), ("args", joined.as_str())];
        if !set.is_empty() {
            params.push(("set", set.as_str()));
        }
        self.fetch_raw("/call-new", &params).await
    }

    /// Whether the account may open `target` now (a key of
    /// `navigation.transitions.targets`), and the level it needs — the game's
    /// own answer, asked before navigating so a locked mode is skipped with a
    /// reason rather than raising the game's error. A read (GuardMode.Read).
    pub async fn gate(&self, target: &str) -> LinkResult<Gate> {
        let tr = &surface::surface().navigation.transitions;
        let Some(class) = tr.targets.get(target) else {
            return Err(LinkError::Rejected {
                endpoint: "/call-new".into(),
                message: format!("no transition for {target}"),
            });
        };
        let full = format!("{}.{}", tr.namespace, class);
        // The session root, no revision, GuardMode.Read (0) — never Edit.
        // `use:`, never `new:`: the guard takes the game's user lock in its
        // ctor and frees it in Dispose, which `use:` calls when the call
        // returns. A `new:` guard held a read lock for good, and every battle
        // start after a routine's gate check hung on it.
        let guard = format!("use:{}(p:;n:;i:0)", tr.guard_type);
        let open = self.call_new(&full, &tr.gating.could_open, &[&guard]).await?;
        let level = self.call_new(&full, &tr.gating.required_level, &[&guard]).await.ok();
        Ok(Gate {
            open: open.get("returned").and_then(serde_json::Value::as_bool).unwrap_or(false),
            level: level.and_then(|v| v.get("returned").and_then(serde_json::Value::as_i64)),
        })
    }

    /// The battle HUD's root dump while a battle is on the game's screen;
    /// None otherwise. A result screen is not one: the HUD closes as a fight
    /// resolves (docs/reference/data/battle-engine.md, safety rule 2). THE
    /// test for "a battle is on screen" — the HUD read and the screen
    /// guard below both go by it.
    pub async fn battle_hud(&self) -> Option<serde_json::Value> {
        self.battle_hud_read().await.ok().flatten()
    }

    /// [`GameLink::battle_hud`] that tells "no HUD" from "the game did not
    /// answer": a request that never got through (`Unreachable` — the game
    /// froze for a few seconds, or closed) is an error, never `None`. A
    /// poll that ends a fight on `None` must use this — a 7 s freeze once
    /// read as the HUD closing, and a Chimera battle still running was
    /// judged and "accepted".
    pub async fn battle_hud_read(&self) -> LinkResult<Option<serde_json::Value>> {
        self.context_inspect_present(&surface::surface().battle.dialog, None).await
    }

    /// Whether a battle is on screen: its HUD answers, or the game's own
    /// pause screen hides it (SSOT `battle._pauseComment`) — the fight is
    /// still on. An error when the game did not answer.
    pub async fn battle_on_screen_read(&self) -> LinkResult<bool> {
        if self.battle_hud_read().await?.is_some() {
            return Ok(true);
        }
        self.battle_pause_read().await
    }

    /// Whether the game's own pause screen is up (SSOT `battle._pauseComment`):
    /// the HUD does not answer behind it, yet the fight runs on. An error
    /// when the game did not answer.
    pub async fn battle_pause_read(&self) -> LinkResult<bool> {
        let pause = &surface::surface().battle.pause.dialog;
        Ok(self.context_inspect_present(pause, None).await?.is_some())
    }

    /// Whether the player is IN a match the app must not pull the game out
    /// of: a battle on screen ([`Self::battle_on_screen_read`]), or a Live Arena
    /// search or draft. Neither of the last two shows the battle HUD, yet
    /// leaving the draft forfeits the match (a
    /// routine's Faction Wars leg, its background run ended, opened the next
    /// crypt in the middle of the player's Live Arena match). An error when
    /// the game did not answer, as `battle_hud_read`.
    pub async fn match_on_screen_read(&self) -> LinkResult<bool> {
        if self.battle_on_screen_read().await? {
            return Ok(true);
        }
        let l = &surface::surface().live_arena;
        for dialog in [&l.matchmaking_dialog, &l.draft_dialog] {
            if self.context_inspect_present(dialog, None).await?.is_some() {
                return Ok(true);
            }
        }
        Ok(false)
    }

    /// Every screen change goes through here first: none leaves a battle on
    /// screen (a routine's Classic leg pulled the
    /// game out of a Live Arena battle), nor a Live Arena search or draft
    /// ([`Self::match_on_screen_read`]). Leaving a battle on purpose is its
    /// own path (`stop_battle`, a game restart), never a screen change.
    pub async fn refuse_over_battle(&self, endpoint: &str) -> LinkResult<()> {
        match self.match_on_screen_read().await {
            Ok(true) => Err(LinkError::BattleOnScreen { endpoint: endpoint.into() }),
            _ => Ok(()),
        }
    }

    /// Navigates to a named screen (village/campaign/arena/clanBoss/…).
    ///
    /// The per-destination TRANSITION classes are tried first — the SSOT calls
    /// them "THE navigation surface", they cover screens the static methods
    /// never had (each clan boss individually, rather than one shared clan-boss
    /// dialog), and they are verified live. Falls back to the dedicated `Open*`
    /// static (SSOT `navigation.targets`), then to the generic
    /// `Transitions.Perform(Destination)` entry point.
    pub async fn navigate(&self, target: &str) -> LinkResult<()> {
        self.refuse_over_battle("navigate").await?;
        let nav = &surface::surface().navigation;
        if let Some(class) = nav.transitions.targets.get(target) {
            let full = format!("{}.{}", nav.transitions.namespace, class);
            // Action(QuestCompletion) performs the navigation; null is the
            // documented argument for "no quest drove this".
            if self.call_new(&full, &nav.transitions.action_method, &[EMPTY_NULLABLE]).await.is_ok()
            {
                return Ok(());
            }
            log::debug!("transition {full} did not navigate — falling back");
        }
        if let Some(method) = nav.targets.get(target) {
            return self.call_static(&nav.transition_type, method, None).await;
        }
        if let Some(dest) = nav.destinations.get(target) {
            let gt = &nav.generic_transition;
            return self
                .type_call(&gt.host_type, &gt.static_path, &gt.method, Some(dest.value))
                .await;
        }
        Err(LinkError::Rejected {
            endpoint: "/call-static".into(),
            message: format!("unknown navigation target '{target}'"),
        })
    }

    /// Opens a dungeon by region key (dragon/spider/…), from the SSOT region map.
    ///
    /// TWO doors, and the SSOT says which. Most regions take
    /// `OpenDungeonOfType(regionId)` — one call, no stage needed. The regions
    /// in `stage_routed_regions` must NOT: for them that opener lists stages
    /// showing no cost where the game really charges, so driving it would
    /// spend a player's keys against a screen the game never opens. Those go
    /// through the stage transition, which needs a concrete stage — hence
    /// `stage_id`, ignored by the common route.
    pub async fn open_dungeon_stage(&self, region: &str, stage_id: Option<i64>) -> LinkResult<()> {
        self.refuse_over_battle("openDungeon").await?;
        let nav = &surface::surface().navigation;
        let region_id = *nav.dungeon_regions.get(region).ok_or_else(|| LinkError::Rejected {
            endpoint: "/call-static".into(),
            message: format!("unknown dungeon region '{region}'"),
        })?;
        // A stage list already open keeps ITS region: the door answers ok and
        // the old dungeon's stages stay (live, Arcane Keep over the
        // Sand Devil). Closed first, the door opens the region asked for. And
        // GONE first: a closing list stays registered for a moment, so a
        // caller waiting for the new list finds the old one and reads rows
        // off a dialog that is about to vanish.
        let dungeon = &surface::surface().dungeon;
        let list = &dungeon.dialogs.list;
        if self.open_dialogs().await?.contains(list) {
            self.context_call(list, None, &dungeon.overlays.close_method, None).await?;
            // No sleep: this crate brings no timer, and each read waits for a
            // game frame anyway.
            let asked = std::time::Instant::now();
            while asked.elapsed() < Duration::from_secs(5)
                && self.open_dialogs().await?.contains(list)
            {}
        }
        if !nav.stage_routed_regions.iter().any(|r| r == region) {
            return self
                .call_static(&nav.transition_type, &nav.dungeon_method, Some(region_id))
                .await;
        }

        let st = &nav.stage_transition;
        let stage_id = stage_id.ok_or_else(|| LinkError::Rejected {
            endpoint: "/call-new".into(),
            message: format!("{region} needs a stage id: its screen opens per stage"),
        })?;
        let class = nav.transitions.targets.get(&st.target).ok_or_else(|| LinkError::Rejected {
            endpoint: "/call-new".into(),
            message: format!("no transition class for '{}'", st.target),
        })?;
        let type_name = format!("{}.{}", nav.transitions.namespace, class);
        let set = format!("{}=ap:{}.{}", st.stage_field, st.stage_path, stage_id);
        self.call_new_with(&type_name, &nav.transitions.action_method, &["n:"], &[set]).await?;
        Ok(())
    }

    /// [`Self::open_dungeon_stage`] for the regions that need no stage.
    pub async fn open_dungeon(&self, region: &str) -> LinkResult<()> {
        self.open_dungeon_stage(region, None).await
    }

    /// Opens one region of a `stages`-shaped area that is NOT a dungeon —
    /// Story, Faction Wars, Cursed City (SSOT `areas.areaDoors`).
    ///
    /// The same construct-set-act shape [`Self::open_dungeon_stage`] drives
    /// for the stage-routed dungeons, and for the same reason: these screens
    /// open per STAGE, so the door carries its subject on a property rather
    /// than in the action's arguments. The door class is looked up by AREA,
    /// so adding an area is a line in the SSOT and nothing here.
    ///
    /// An area with no door in the map is refused by name rather than guessed
    /// at: a wrong door spends a real entry on the wrong screen (Siege and the
    /// coop World Boss are unprobed for exactly this reason).
    pub async fn open_stage_area(&self, area: &str, stage_id: Option<i64>) -> LinkResult<()> {
        self.refuse_over_battle("openStageArea").await?;
        let s = surface::surface();
        let nav = &s.navigation;
        let door = s.areas.area_doors.get(area).ok_or_else(|| LinkError::Rejected {
            endpoint: "/call-new".into(),
            message: format!("no door for area '{area}' — its transition class is not probed yet"),
        })?;
        let stage_id = stage_id.ok_or_else(|| LinkError::Rejected {
            endpoint: "/call-new".into(),
            message: format!("{area} needs a stage id: its screen opens per stage"),
        })?;
        let class = nav.transitions.targets.get(door).ok_or_else(|| LinkError::Rejected {
            endpoint: "/call-new".into(),
            message: format!("no transition class for '{door}'"),
        })?;
        let st = &nav.stage_transition;
        let type_name = format!("{}.{}", nav.transitions.namespace, class);
        let set = format!("{}=ap:{}.{}", st.stage_field, st.stage_path, stage_id);
        self.call_new_with(&type_name, &nav.transitions.action_method, &["n:"], &[set]).await?;
        Ok(())
    }

    /// Dispatches one of the game's zero-arg command objects by full type
    /// name (its client→server action layer, e.g. daily collections).
    pub async fn game_command(&self, type_name: &str) -> LinkResult<()> {
        self.fetch_raw("/command", &[("type", type_name)]).await?;
        Ok(())
    }

    /// Dispatches a game command constructed with real argument values.
    /// `native` uses raw IL2CPP construction — required for commands that
    /// come out broken from managed reflection (silent no-op otherwise).
    pub async fn game_command_with(
        &self,
        type_name: &str,
        args: &[i64],
        native: bool,
    ) -> LinkResult<()> {
        let spelled = args.iter().map(|a| a.to_string()).collect::<Vec<_>>();
        let borrowed = spelled.iter().map(String::as_str).collect::<Vec<_>>();
        self.dispatch_command(type_name, &borrowed, native).await
    }

    /// Dispatches a game command whose arguments are already spelled the way
    /// the bridge's constructor binder wants them.
    ///
    /// [`Self::game_command_with`] covers plain integers; this exists for
    /// commands with a `Nullable<T>` parameter, where "no value" is the
    /// literal `n:` and cannot be expressed as a number. Managed
    /// construction only — the native path takes raw ints and cannot build a
    /// nullable's {hasValue, value} layout (it throws, verified).
    pub async fn game_command_raw(&self, type_name: &str, args: &[&str]) -> LinkResult<()> {
        self.dispatch_command(type_name, args, false).await
    }

    /// Dispatches a game command whose constructor takes OBJECTS — a request
    /// DTO with its members set (`new:Dto(){A=i:1;B=i:2}`), a list
    /// (`new:<List type>(ints:1,2)`): the bridge's typed spec language, the
    /// same one `/call-static` binds. The bridge answers `dispatched` even
    /// when the game refuses the request in its own client checks, so the
    /// caller reads the effect back.
    pub async fn game_command_specs(&self, type_name: &str, specs: &str) -> LinkResult<()> {
        self.fetch_raw("/command", &[("type", type_name), ("specs", specs)]).await?;
        Ok(())
    }

    /// The one place `/command`'s argument encoding lives: the bridge splits
    /// `args` on commas (`GameCommands.Dispatch`), and `native=1` selects raw
    /// IL2CPP construction. Both public forms above funnel through here so the
    /// encoding can never drift between them.
    async fn dispatch_command(
        &self,
        type_name: &str,
        args: &[&str],
        native: bool,
    ) -> LinkResult<()> {
        let joined = args.join(",");
        let mut query = vec![("type", type_name), ("args", joined.as_str())];
        if native {
            query.push(("native", "1"));
        }
        self.fetch_raw("/command", &query).await?;
        Ok(())
    }

    /// Items of a list-valued model path (each item a flat map of its
    /// scalar members, `_type` included). Empty when the path holds no
    /// list or the list is empty.
    pub async fn inspect_items(
        &self,
        path: &str,
    ) -> LinkResult<Vec<serde_json::Map<String, serde_json::Value>>> {
        let raw = self.fetch_raw("/inspect", &[("path", path)]).await?;
        Ok(raw
            .get("items")
            .and_then(|v| v.as_array())
            .map(|items| items.iter().filter_map(|i| i.as_object().cloned()).collect())
            .unwrap_or_default())
    }

    /// Every item of a list-valued model path AS THE WALKER GAVE IT — an
    /// enum element can come back as a plain string or spelled out key by
    /// key, and [`Self::inspect_items`] keeps only objects.
    pub async fn inspect_values(&self, path: &str) -> LinkResult<Vec<serde_json::Value>> {
        let raw = self.fetch_raw("/inspect", &[("path", path)]).await?;
        Ok(raw.get("items").and_then(|v| v.as_array()).cloned().unwrap_or_default())
    }

    /// Scalar members of an OBJECT-valued model path, by name (a nested
    /// object answers as a placeholder string). Empty when the path holds
    /// no object.
    pub async fn inspect_members(
        &self,
        path: &str,
    ) -> LinkResult<serde_json::Map<String, serde_json::Value>> {
        Ok(members_of(&self.fetch_raw("/inspect", &[("path", path)]).await?))
    }

    /// [`Self::inspect_members`] for a path whose last key is ROUTINELY
    /// absent (a stage never won, a boss tier not yet attacked): a miss
    /// logs at debug, never warn.
    pub async fn inspect_members_quiet(
        &self,
        path: &str,
    ) -> LinkResult<serde_json::Map<String, serde_json::Value>> {
        Ok(members_of(&self.fetch_quiet("/inspect", &[("path", path)]).await?))
    }

    /// How many of a black-market item the account holds (SSOT
    /// `shards.itemsPath`). None = it holds none: the item has no entry, the
    /// bridge rejects the path, and nothing is logged. A rejection at any
    /// other step (the path moved with a game update) still warns.
    pub async fn held_item(&self, item: &str) -> LinkResult<Option<i64>> {
        let s = &surface::surface().shards;
        match self.inspect_members_quiet(&format!("{}.{item}", s.items_path)).await {
            Ok(held) => Ok(held.get(&s.item_count_field).and_then(serde_json::Value::as_i64)),
            Err(LinkError::Rejected { message, .. }) => {
                if !message.contains(&format!("'{item}'")) {
                    log::warn!("reading held item {item} failed: {message}");
                }
                Ok(None)
            }
            Err(e) => Err(e),
        }
    }

    /// Key/value pairs of a DICTIONARY-valued model path. The walker emits a
    /// dictionary as `entries` and a list as `items` — the two are not
    /// interchangeable, and reading the wrong one yields a silent empty.
    pub async fn inspect_entries(
        &self,
        path: &str,
    ) -> LinkResult<Vec<(String, serde_json::Value)>> {
        let raw = self.fetch_raw("/inspect", &[("path", path)]).await?;
        Ok(dict_entries(&raw, |k| k.as_str().map(str::to_owned)))
    }

    /// [`Self::inspect_entries`] for a dictionary that may rightly be absent.
    pub async fn inspect_entries_quiet(
        &self,
        path: &str,
    ) -> LinkResult<Vec<(String, serde_json::Value)>> {
        let raw = self.fetch_quiet("/inspect", &[("path", path)]).await?;
        Ok(dict_entries(&raw, |k| k.as_str().map(str::to_owned)))
    }

    /// Key/value pairs of a dictionary keyed by NUMBERS — [`Self::inspect_entries`]
    /// keeps string keys only, and a number-keyed dictionary read through it
    /// comes back empty. A key that is neither a number nor a numeral is
    /// dropped.
    pub async fn inspect_int_entries(
        &self,
        path: &str,
    ) -> LinkResult<Vec<(i64, serde_json::Value)>> {
        let raw = self.fetch_raw("/inspect", &[("path", path)]).await?;
        Ok(int_entries(&raw))
    }

    /// READ — the souls the account holds, one row per soul kind (grade and
    /// champion), named from the soul id itself (SSOT `altarOfSouls.souls`).
    pub async fn souls(&self) -> LinkResult<Vec<Soul>> {
        let s = &surface::surface().altar_of_souls.souls;
        let entries = self.inspect_int_entries(&s.owned_path).await?;
        Ok(souls_of(&entries))
    }

    /// Invokes a method on the MVVM context of an active view — the
    /// "press this button" primitive for UI flows.
    pub async fn invoke_view(&self, view: &str, method: &str, arg: Option<&str>) -> LinkResult<()> {
        let mut query = vec![("view", view), ("method", method)];
        if let Some(value) = arg {
            query.push(("arg", value));
        }
        self.fetch_raw("/invoke", &query).await?;
        Ok(())
    }
}

/// The scalar members of an `/inspect` answer, by name.
fn members_of(raw: &serde_json::Value) -> serde_json::Map<String, serde_json::Value> {
    raw.get("members")
        .and_then(|v| v.as_array())
        .map(|ms| {
            ms.iter()
                .filter_map(|m| {
                    let name = m.get("name")?.as_str()?.to_owned();
                    Some((name, m.get("value").cloned().unwrap_or(serde_json::Value::Null)))
                })
                .collect()
        })
        .unwrap_or_default()
}

#[cfg(test)]
mod batch_tests {
    use super::BatchOp;

    /// A batch equip row is an outcome, or the refusal a single `/equip`
    /// would have raised — a full vault keeps its own variant, so the app
    /// words it the same way for one champion or many.
    #[test]
    fn an_equip_batch_row_carries_its_refusal() {
        use super::{EquipPlanRow, LinkError};
        let row: EquipPlanRow = serde_json::from_str(
            r#"{"heroId":7,"planned":false,"route":"bulk","steps":[{"slot":1,"artifactId":5,"displaced":0,"fromHero":3,"action":"free+activate","done":true,"error":null}]}"#,
        )
        .unwrap();
        assert!(row.refusal().is_none());
        assert_eq!(row.outcome.applied(), 1);

        let full: EquipPlanRow =
            serde_json::from_str(r#"{"heroId":8,"error":"too full","vaultFull":"gear","free":3}"#)
                .unwrap();
        assert!(matches!(
            full.refusal(),
            Some(LinkError::VaultFull { pool, free: 3, .. }) if pool == "gear"
        ));

        let other: EquipPlanRow =
            serde_json::from_str(r#"{"heroId":9,"error":"no active session"}"#).unwrap();
        assert!(matches!(other.refusal(), Some(LinkError::Rejected { .. })));
    }

    #[test]
    fn a_batch_line_keeps_a_path_whole() {
        let op = BatchOp::inspect_many("@held:x", &["a/#*/<Id>k__BackingField|b".into()]);
        assert_eq!(
            op.line(),
            "/context-inspect-many?dialog=%40held%3Ax&paths=a%2F%23%2A%2F%3CId%3Ek__BackingField%7Cb"
        );
    }
}

#[cfg(test)]
mod artifacts_flight_tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::atomic::{AtomicUsize, Ordering};

    /// A bridge stand-in that counts `/artifacts` requests and answers each
    /// slowly, so a second read can arrive while the first is running.
    fn slow_bridge(hits: Arc<AtomicUsize>) -> u16 {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut s) = stream else { continue };
                let hits = hits.clone();
                std::thread::spawn(move || {
                    let mut buf = [0u8; 2048];
                    let _ = s.read(&mut buf);
                    hits.fetch_add(1, Ordering::SeqCst);
                    std::thread::sleep(Duration::from_millis(300));
                    let body = r#"{"artifacts":[]}"#;
                    let _ = write!(
                        s,
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                        body.len()
                    );
                });
            }
        });
        port
    }

    #[test]
    fn overlapping_reads_share_one_walk_and_a_later_read_starts_anew() {
        let hits = Arc::new(AtomicUsize::new(0));
        let port = slow_bridge(hits.clone());
        let link = GameLink::new(format!("http://127.0.0.1:{port}"));
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(async {
            let second = link.clone();
            let (a, b) =
                futures_util::future::join(link.artifacts_raw(), second.artifacts_raw()).await;
            assert_eq!(a.unwrap(), b.unwrap(), "both callers get the one answer");
            assert_eq!(hits.load(Ordering::SeqCst), 1, "two overlapping reads walk the vault once");
            link.artifacts_raw().await.unwrap();
            assert_eq!(hits.load(Ordering::SeqCst), 2, "a read after the first ended is a new one");
        });
    }
}
