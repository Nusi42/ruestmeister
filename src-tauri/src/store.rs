//! Per-account store (`index.db`, BACKLOG G2 first slice) — the durable home
//! for everything account-specific the optimizer needs offline: the artifact
//! vault, champions with equipment, per-champion oracle stat captures, saved
//! and locked builds, and per-champion optimizer settings. Keyed by account
//! (social id) so several accounts sit side by side.
//!
//! `store_sync` is the only bridge-touching path and is strictly READ-ONLY:
//! raw `/artifacts` + `/champions`, plus the game's own stat calculators
//! (BACKLOG A10) per champion — base sheet, total bonus, artifacts-only
//! bonus, and (where learned) the masteries sheet + mastery-id list.
//! `other = total − artifacts` is what makes offline scores exact,
//! `artifacts` is the parity target for our own gear math, and the masteries
//! sheet is what lets the optimizer strip the stat nodes + the current
//! gear's Lore-of-Steel term out of `other` and re-apply them per candidate
//! build (parity target: `mastery_parity` example, 379/379 exact).

use appconfig::fnv1a64;
use appconfig::{app_messages, err_msg};
use gamelink::surface::{surface, SpendSignal};
use gamelink::GameLink;
use rusqlite::Connection;
use serde::Serialize;
use serde_json::value::RawValue;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use tauri::{Emitter, Manager, State};

use crate::app_events::{SYNC_BULK_READY_EVENT, SYNC_PROGRESS_EVENT};

/// Account key when no social id resolves (e.g. bridge variants that predate
/// the identity probe) — still a working single-account store.
const LOCAL_ACCOUNT: &str = "local";

/// How long the change probe may keep saying "skip" before a sync reads the
/// account anyway. The probe covers artifacts only — champion edits move no
/// counter at all (verified live) — so this is what stops a
/// champion change from staying invisible indefinitely. A gear change still
/// shows within one poll; this is the ceiling for everything else.
const FULL_READ_MAX_AGE_MS: i64 = 60_000;

/// Floor between full reads when only SILVER or ENERGY moved. Levelling a
/// champion costs silver (verified live: 7,000 for level 1→10) and an equip
/// that takes a piece off another champion does too — but the same two
/// numbers tick all through ordinary farming, so they earn a read at this
/// cadence rather than on every 3 s poll. Account power (`read_revision`) is
/// the exact signal beside it; spend stays as the net for what power misses.
const SPEND_READ_MIN_AGE_MS: i64 = 10_000;

/// Where the vault cache's reader tag rides (inside the stored `revision`
/// snapshot, beside the game's own counters).
const VAULT_READER_KEY: &str = "readerVersion";

/// The one key `read_revision` produces that is NOT an exact change signal.
///
/// Silver and energy tick all through ordinary play, so they buy a read on
/// the slower `SPEND_READ_MIN_AGE_MS` cadence instead of making every poll
/// look like news. Everything else the probe returns IS exact.
const REVISION_SPEND_KEY: &str = "spend";

/// The three artifact counters `read_revision` stores — the EXACT gear
/// signal the vault cache is keyed on.
const VAULT_COUNTER_KEYS: [&str; 3] = ["version", "count", "revision"];

/// BUMP THIS whenever `/artifacts` starts emitting a field the app reads.
///
/// The vault cache is keyed on the game's three artifact counters, which are
/// an exact signal for GEAR CHANGES and completely blind to changes in the
/// READER: teach it a new field and every stored piece stays without one,
/// while the counters sit still and the cache is reused forever. Inbox gear
/// landed that way — correct on the bridge, absent
/// from every screen, and no amount of re-syncing fixed it.
///
/// 1 = the `inbox` flag on unclaimed gear.
const VAULT_READER_VERSION: i64 = 1;

/// Where a champion's capture fingerprint rides: inside the `bonuses`
/// snapshot, beside the sheets it describes, under this key at the top level.
/// A map of hero id -> the fingerprint that hero's sheets were captured at.
const CAPTURE_FP_KEY: &str = "capturedAt";

/// BUMP THIS whenever [`capture_oracle`] starts emitting something the app
/// reads that it did not before. Same reasoning as [`VAULT_READER_VERSION`],
/// for the same reason: the fingerprint below is a statement about the GAME's
/// state, and is completely blind to a change in the READER. Teach the
/// capture a new field and every stored sheet stays without one while the
/// game-side fingerprint sits perfectly still, so the skip holds forever.
///
/// 1 = base / total / artifacts / masteries + the form-2 `alt` sheets.
const CAPTURE_READER_VERSION: i64 = 1;

/// How long a champion's captured sheets may be reused when the fingerprint
/// says nothing changed, but nothing can PROVE nothing changed either.
///
/// The fingerprint below is exact for gear and for moves, and blind to an
/// in-place edit — a mastery re-spec is the case that matters here, and it
/// moves no counter the game exposes (verified live, see
/// meta-model.md "Change probe"). Silver is the one trace such an edit
/// leaves, and it is in the fingerprint, but it is a proxy: an edit paid for
/// entirely out of scrolls could still slip past.
///
/// So this is NOT the cache's policy — the fingerprint is. It is the ceiling
/// on how long a blind spot may last, exactly like `FULL_READ_MAX_AGE_MS` is
/// for the sync, and it is the only reason a re-pick ever pays the ~9
/// round-trips twice.
const CAPTURE_MAX_AGE_MS: i64 = 300_000;

pub struct Store {
    conn: Mutex<Connection>,
    /// When the user last changed something a profile bundle would carry, and
    /// when that unsaved run of changes began — the two deadlines the autosave
    /// debounce in `profile::autosave_loop` runs on.
    ///
    /// It lives HERE, on the store, rather than being passed down from each
    /// command: every authored write already goes through one of the
    /// `authored_write` calls below, so marking it here cannot be forgotten
    /// when a new command is added, and none of them needs an `AppHandle`
    /// threaded through it to say "something changed".
    ///
    /// Synced data is deliberately NOT marked: the vault and roster are
    /// re-read from the game on the far machine and never travel in a bundle,
    /// so a sync must not trigger a save.
    dirty: Mutex<Option<crate::profile::Dirty>>,
    /// What `write_snapshots` last knew each synced family to hold, so the
    /// every-few-seconds re-read can tell "identical" without pulling
    /// megabytes of stored JSON back out to compare. See [`SnapshotSeen`].
    seen: Mutex<HashMap<(String, String), SnapshotSeen>>,
    /// Where each account's stored vault stands against the game, this run:
    /// the login it was last read WHOLE in, and the last index ticket whose
    /// rows are stored. A vault patch runs only within that login; no entry
    /// (the app just started) means the full read.
    vault_session: Mutex<HashMap<String, VaultLogin>>,
    /// One sync at a time. The background poll and the Farm's gear pass each
    /// call `store_sync`, and two at once each read the counters and the
    /// piece index at their own moment and store them at their own: the one
    /// that read EARLIER could write last, so a game change list reset
    /// between the two reads (a battle's result) was recorded as not yet
    /// seen, and the next sync walked the whole vault again ("a relog",
    /// "another login" — seen in pairs within a second). A
    /// caller arriving while one runs waits, then finds the counters it
    /// left and reads nothing. Every write of the vault and the revision
    /// (the sync, `store_refresh_after_equip`) holds it.
    /// ponytail: one lock for every account; the game plays one at a time.
    sync_lock: tokio::sync::Mutex<()>,
    /// What `usage::after_sync` last reconciled each account's usage record
    /// against (see there).
    pub(crate) usage_reconciled: Mutex<HashMap<String, crate::usage::ReconciledFrom>>,
}

/// See [`Store::vault_session`]. Both come from one `/artifact-index` answer.
#[derive(Debug, Clone)]
struct VaultLogin {
    /// `/artifact-index` `session`.
    session: String,
    /// `/artifact-index` `ticket`, passed back as `since` so the next index
    /// lists only pieces changed after it. Recorded only once the vault
    /// built from that answer is STORED: a lost write keeps the older
    /// ticket, which the bridge no longer knows, so the next answer lists
    /// every changed piece again.
    ticket: String,
}

/// A family as `write_snapshots` last wrote or verified it: its tag, its
/// byte length and a hash of its text. The entry is trusted only while the
/// stored row still carries the same tag AND length — both cheap to ask
/// SQLite for — so a write by any other path (a stat capture, an import, a
/// migration) moves one of them and sends the next compare back to the
/// exact, full-text check.
#[derive(Clone, Copy, PartialEq, Eq)]
struct SnapshotSeen {
    updated_ms: i64,
    len: i64,
    hash: u64,
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS accounts (
  account_id   TEXT PRIMARY KEY,
  label        TEXT,
  last_sync_ms INTEGER NOT NULL DEFAULT 0,
  -- An account that came from someone's account file (`accountfile.rs`):
  -- when it was imported, and the name given to it here. A backup leaves an
  -- imported account out. A sync clears `imported_ms` (the account is played
  -- on this PC, so it is the user's own) and keeps the given name.
  imported_ms  INTEGER NOT NULL DEFAULT 0,
  given_name   TEXT
);
CREATE TABLE IF NOT EXISTS snapshots (
  account_id TEXT NOT NULL,
  family     TEXT NOT NULL,
  json       TEXT NOT NULL,
  updated_ms INTEGER NOT NULL,
  PRIMARY KEY (account_id, family)
);
CREATE TABLE IF NOT EXISTS builds (
  account_id  TEXT NOT NULL,
  id          TEXT NOT NULL,
  champion_id INTEGER NOT NULL,
  name        TEXT NOT NULL,
  locked      INTEGER NOT NULL DEFAULT 0,
  json        TEXT NOT NULL,
  updated_ms  INTEGER NOT NULL,
  PRIMARY KEY (account_id, id)
);
CREATE TABLE IF NOT EXISTS settings (
  account_id  TEXT NOT NULL,
  champion_id INTEGER NOT NULL,
  json        TEXT NOT NULL,
  updated_ms  INTEGER NOT NULL,
  PRIMARY KEY (account_id, champion_id)
);
CREATE TABLE IF NOT EXISTS presets (
  account_id  TEXT NOT NULL,
  id          TEXT NOT NULL,
  name        TEXT NOT NULL,
  champion_id INTEGER,
  json        TEXT NOT NULL,
  updated_ms  INTEGER NOT NULL,
  PRIMARY KEY (account_id, id)
);
CREATE TABLE IF NOT EXISTS runs (
  account_id  TEXT NOT NULL,
  champion_id INTEGER NOT NULL,
  json        TEXT NOT NULL,
  updated_ms  INTEGER NOT NULL,
  PRIMARY KEY (account_id, champion_id)
);
CREATE TABLE IF NOT EXISTS stage_tuning (
  stage_id   INTEGER PRIMARY KEY,
  json       TEXT NOT NULL,
  updated_ms INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS optimizer_history (
  account_id  TEXT NOT NULL,
  id          TEXT NOT NULL,
  champion_id INTEGER NOT NULL,
  setup_key   TEXT NOT NULL,
  meta        TEXT NOT NULL,
  json        TEXT NOT NULL,
  finished_ms INTEGER NOT NULL,
  -- A locked row is one the user pinned: the cap never trims it, Clear all
  -- steps over it, and its ✕ is refused until it is unlocked. Re-running the
  -- SAME setup still replaces the row (fresh results win) — the replacement
  -- inherits the lock, because the lock belongs to the setup slot rather than
  -- to one run of it. See `put_history` / `trim_history` / `drop_history`.
  locked      INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (account_id, id)
);
-- A deletion the profile bundle carries to the other PC. Without it an
-- authored row removed here came straight back from the other machine's
-- bundle on the next restore. `kind` is a `Tombstone` kind; a row edited
-- AFTER its tombstone (on either side) outlives it. Pruned after
-- TOMBSTONE_TTL_MS — a bundle that old is no longer restored.
CREATE TABLE IF NOT EXISTS tombstones (
  account_id TEXT NOT NULL,
  kind       TEXT NOT NULL,
  id         TEXT NOT NULL,
  deleted_ms INTEGER NOT NULL,
  PRIMARY KEY (account_id, kind, id)
);
";

/// What a tombstone can name: the authored tables whose rows the user deletes
/// one by one. The ONE spelling of each kind — `bury`/`unbury` take the
/// variant, so a call site cannot write a kind the purge never matches.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Tombstone {
    Preset,
    Build,
    History,
}

impl Tombstone {
    const ALL: [Self; 3] = [Self::Preset, Self::Build, Self::History];

    /// The `kind` column value — what the bundle carries.
    fn kind(self) -> &'static str {
        match self {
            Self::Preset => "preset",
            Self::Build => "build",
            Self::History => "history",
        }
    }

    /// The table whose row the tombstone names.
    fn table(self) -> &'static str {
        match self {
            Self::Preset => "presets",
            Self::Build => "builds",
            Self::History => "optimizer_history",
        }
    }

    /// The column a tombstone's age is compared against: a row edited after
    /// its deletion outlives it.
    fn age_column(self) -> &'static str {
        match self {
            Self::Preset | Self::Build => "updated_ms",
            Self::History => "finished_ms",
        }
    }

    /// Rows the purge steps over even when buried. Pinned history is outside
    /// every cleanup (see the schema note); a locked BUILD is a stored
    /// thing, not a pin, and travels like any other row.
    fn keeps_locked(self) -> bool {
        matches!(self, Self::History)
    }
}

/// How long a tombstone is kept (and shipped). Longer than any gap between
/// two PCs' handoffs is all it has to be — half a year is well past that.
const TOMBSTONE_TTL_MS: i64 = 180 * 24 * 60 * 60 * 1000;

/// Snapshot family holding the app's own champion + gear tags.
pub(crate) const TAGS_FAMILY: &str = "tags";
/// Snapshot family holding the TEAMS (champion pools + gear snapshots, the
/// Teams page). Its pre-rename key `gearPresets` is moved over by the store's
/// migration on open (`migrations.rs`), so an existing store and an old
/// backup both restore — and nothing past the loader knows the old spelling.
pub const TEAMS_FAMILY: &str = "teams";
/// Snapshot family holding the optimizer page's own UI state.
const OPTIMIZER_UI_FAMILY: &str = "optimizerUi";
/// Snapshot family holding the optimizer's RUN QUEUE (cued single runs and
/// teams, their states and the reservation ledger — opaque JSON,
/// frontend-owned).
const OPTIMIZER_QUEUE_FAMILY: &str = "optimizerQueue";
/// Snapshot family holding what the app's own UPGRADE RUNS did — the
/// account-wide gear statistics (silver spent, and which stat each milestone
/// roll landed on, per slot). AUTHORED: it is a record of this app's actions,
/// not a reading of game state, so no sync can re-derive it and it must
/// travel in a bundle or the history is lost on the other PC.
pub(crate) const GEAR_STATS_FAMILY: &str = "gearStats";
/// The Relics page's own document: relic and gemstone rules, the target
/// rank each planned relic grows to, and what a Grow run may use.
/// Frontend-owned like the other authored families (`src/relicPlan.ts` owns
/// the shape and its one loader).
pub(crate) const RELIC_PLAN_FAMILY: &str = "relicPlan";
/// The Summons page's document (`summons.rs` owns the shape and its one
/// loader): Mercy counts per shard kind and rarity, the summons the app saw,
/// and the game's summon rules as last read. AUTHORED: no sync can read a
/// Mercy count back from the game, so it travels in the bundle.
pub(crate) const SUMMONS_FAMILY: &str = "summons";
// The ROUTINES, the ARENA LOG, the LEG LOG, the SAVED FILTERS, the FARMS and
// the FOOD SETTINGS families are named by the UI too, so their spelling is
// generated (`shared/app-consts.json`). All authored: the two logs record this
// app's own battles and legs, which no sync can re-read.
use appconfig::{
    ARENA_LOG_FAMILY, CONDITION_TEMPLATES_FAMILY, FARMS_FAMILY, FARM_GEAR_FAMILY, FARM_RUNS_FAMILY,
    FILTERS_FAMILY, FOOD_SETTINGS_FAMILY, LEG_LOG_FAMILY, ROUTINES_FAMILY,
};
// The SELLFILE, the VAULT and the ROSTER families are read by the scripts
// too (`index.db` straight off the disk), so their spelling is generated
// (`shared/app-consts.json`), where each one's role is documented.
pub(crate) use appconfig::{ROSTER_FAMILY, SELLFILE_FAMILY, VAULT_FAMILY};
/// Snapshot family holding the souls the account holds (`{"souls": [Soul]}`,
/// gamelink's rows). Synced, like [`VAULT_FAMILY`]: the Index page's Souls
/// view reads it, with the game closed too.
pub(crate) const SOULS_FAMILY: &str = "souls";
/// Snapshot family holding the account-wide bonuses as the game reports them.
/// Synced, like [`VAULT_FAMILY`].
pub(crate) const BONUSES_FAMILY: &str = "bonuses";
/// Snapshot family holding the last probed revision — the game's own change
/// counters, stamped with [`VAULT_READER_KEY`]. Synced, like [`VAULT_FAMILY`],
/// and deliberately NOT part of `write_snapshots`' "something changed" answer.
pub(crate) const REVISION_FAMILY: &str = "revision";
/// Snapshot family holding Home's board — the account's name, level, power,
/// resources and shards, as last read (`AccountBoard` in lib.rs). Synced,
/// like [`VAULT_FAMILY`]: it is what Home shows before the game connects,
/// and a backup does not carry it — the next read replaces it anyway.
pub(crate) const BOARD_FAMILY: &str = "board";
/// When each piece and champion was last used in a recorded fight
/// (`usage.rs`). Derived from the fight archive, never from the game, and
/// not carried by a profile bundle: the archive it is filled from travels
/// on its own, and the first sync on the far machine fills it again.
pub(crate) const USAGE_FAMILY: &str = "usage";

/// One stage's observed enemy tuning as a profile bundle carries it.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct StageTuning {
    pub stage_id: i64,
    pub json: String,
    pub updated_ms: i64,
}

/// One account whole, as an account file carries it ([`Store::export_whole`]).
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct WholeAccount {
    pub account_id: String,
    /// The in-game name, never the name given to an imported account here.
    pub label: Option<String>,
    pub last_sync_ms: i64,
    /// The store version the rows were written at (`migrations::CURRENT`).
    pub store_version: i64,
    /// [`Store::export_account`]'s rows.
    pub authored: Value,
    pub synced: Vec<SyncedFamily>,
}

/// One family read from the game, as stored.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct SyncedFamily {
    pub family: String,
    pub json: String,
    pub updated_ms: i64,
}

/// Whether a snapshot family TRAVELS in a profile bundle — what keeps two
/// PCs on the same app state.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Travels {
    /// The user's own work, or a record of this app's actions: nothing on
    /// the far PC can rebuild it, so the bundle carries it.
    WithBundle,
    /// Read from the game, or derived from what is: the far PC's next sync
    /// rebuilds it, and a carried copy would only plant a staler one.
    FromGame,
}

/// EVERY snapshot family, each saying once whether it travels. Every write
/// refuses a family missing here, and `every_family_const_is_registered`
/// fails on a `*_FAMILY` const not listed — so a new family cannot quietly
/// stay on one PC. One per line, so adding one is a one-line insertion
/// (rustfmt would otherwise pack it).
#[rustfmt::skip]
const FAMILIES: [(&str, Travels); 24] = [
    (TAGS_FAMILY, Travels::WithBundle),
    (TEAMS_FAMILY, Travels::WithBundle),
    (OPTIMIZER_QUEUE_FAMILY, Travels::WithBundle),
    (OPTIMIZER_UI_FAMILY, Travels::WithBundle),
    (GEAR_STATS_FAMILY, Travels::WithBundle),
    (ROUTINES_FAMILY, Travels::WithBundle),
    (ARENA_LOG_FAMILY, Travels::WithBundle),
    (LEG_LOG_FAMILY, Travels::WithBundle),
    (RELIC_PLAN_FAMILY, Travels::WithBundle),
    (SUMMONS_FAMILY, Travels::WithBundle),
    (FILTERS_FAMILY, Travels::WithBundle),
    (FARMS_FAMILY, Travels::WithBundle),
    (FOOD_SETTINGS_FAMILY, Travels::WithBundle),
    (FARM_RUNS_FAMILY, Travels::WithBundle),
    (FARM_GEAR_FAMILY, Travels::WithBundle),
    (CONDITION_TEMPLATES_FAMILY, Travels::WithBundle),
    (SELLFILE_FAMILY, Travels::WithBundle),
    (VAULT_FAMILY, Travels::FromGame),
    (ROSTER_FAMILY, Travels::FromGame),
    (SOULS_FAMILY, Travels::FromGame),
    (BONUSES_FAMILY, Travels::FromGame),
    (REVISION_FAMILY, Travels::FromGame),
    (BOARD_FAMILY, Travels::FromGame),
    (USAGE_FAMILY, Travels::FromGame),
];

/// The families a profile bundle carries ([`Travels::WithBundle`]).
fn authored_families() -> impl Iterator<Item = &'static str> {
    FAMILIES.iter().filter(|(_, t)| *t == Travels::WithBundle).map(|(f, _)| *f)
}

/// `'a', 'b', …` over the families a bundle carries, for an `IN (…)`.
fn authored_in() -> String {
    authored_families().map(|f| format!("'{f}'")).collect::<Vec<_>>().join(", ")
}

/// Whether a family is read from the game ([`Travels::FromGame`]).
fn from_game(family: &str) -> bool {
    FAMILIES.iter().any(|(f, t)| *f == family && *t == Travels::FromGame)
}

/// Refuses a family [`FAMILIES`] does not list — the check every write makes.
fn registered(family: &str) -> Result<(), String> {
    if FAMILIES.iter().any(|(f, _)| *f == family) {
        Ok(())
    } else {
        Err(appconfig::internal(format!("unregistered store family: {family}")))
    }
}

impl Store {
    pub fn open(path: &std::path::Path) -> Result<Store, String> {
        let conn = Connection::open(path).map_err(appconfig::internal)?;
        conn.pragma_update(None, "journal_mode", "WAL").map_err(appconfig::internal)?;
        // In WAL mode NORMAL is still crash-safe for the database (a power
        // cut can lose the last commits, never corrupt the file) and drops
        // the fsync on every commit — the sync writes several times a minute.
        conn.pragma_update(None, "synchronous", "NORMAL").map_err(appconfig::internal)?;
        conn.execute_batch(SCHEMA).map_err(appconfig::internal)?;
        // `CREATE TABLE IF NOT EXISTS` above leaves an already-created table
        // alone, so a column added to it later has to be asked for
        // separately. This is one idempotent widening for databases that
        // predate `locked`; the duplicate-column error is the "already has
        // it" answer.
        let _ = conn.execute(
            "ALTER TABLE optimizer_history ADD COLUMN locked INTEGER NOT NULL DEFAULT 0",
            [],
        );
        // The same widening for the accounts an account file brings in.
        for column in ["imported_ms INTEGER NOT NULL DEFAULT 0", "given_name TEXT"] {
            let _ = conn.execute(&format!("ALTER TABLE accounts ADD COLUMN {column}"), []);
        }
        // THE read boundary for every stored document: an older shape is
        // rewritten in the live one here, once, and nothing past this point
        // meets it (docs/stored-data.md, "Legacy is resolved where data is READ").
        crate::migrations::run(&conn)?;
        Ok(Self::over(conn))
    }

    fn over(conn: Connection) -> Store {
        Store {
            conn: Mutex::new(conn),
            dirty: Mutex::new(None),
            seen: Mutex::default(),
            vault_session: Mutex::default(),
            sync_lock: tokio::sync::Mutex::new(()),
            usage_reconciled: Mutex::default(),
        }
    }

    /// An empty store in memory: a place of its own to bring somebody's rows
    /// to the live shape in, away from the user's.
    fn scratch() -> Result<Store, String> {
        let conn = Connection::open_in_memory().map_err(appconfig::internal)?;
        conn.execute_batch(SCHEMA).map_err(appconfig::internal)?;
        Ok(Self::over(conn))
    }

    /// Runs one authored write and marks the profile dirty if it succeeded.
    ///
    /// Every `store_save_*` / `store_delete_*` command goes through this, so
    /// the autosave debounce learns about a change without each command
    /// having to remember to say so — and a command added later gets it by
    /// writing through the same wrapper.
    ///
    /// A FAILED write marks nothing: there is no change to save, and marking
    /// one would spin the loop against a bundle identical to the last. Nor
    /// does a write that changed no row — the upserts skip a row whose
    /// content is already what they would write, so re-saving an unchanged
    /// setting or config leaves the profile clean. SQLite's running change
    /// count says which it was; a sync committing on another thread in
    /// between can only make this mark when it need not, which costs one
    /// digest check in `profile::write_bundle`, never a lost save.
    pub(crate) fn authored_write<T>(
        &self,
        write: impl FnOnce() -> Result<T, String>,
    ) -> Result<T, String> {
        let before = self.total_changes();
        let out = write()?;
        if self.total_changes() != before {
            self.mark_authored();
        }
        Ok(out)
    }

    /// Rows inserted, updated or deleted on the connection since it opened.
    fn total_changes(&self) -> u64 {
        self.conn.lock().map(|c| c.total_changes()).unwrap_or(0)
    }

    /// Records that the user changed something a profile bundle carries.
    ///
    /// Deliberately trivial — two clock reads under a short lock, no
    /// serialisation and no store access — because every authored write calls
    /// it. Whether the change is actually worth a FILE is decided once per
    /// save, much later, by the digest check in `profile::write_bundle`.
    ///
    /// The quiet period restarts on each call while the ceiling does not, so
    /// a burst of edits saves once when it ends, and continuous work still
    /// saves at the ceiling rather than never.
    pub fn mark_authored(&self) {
        let now = now_ms();
        let mut dirty = self.dirty.lock().unwrap();
        match dirty.as_mut() {
            Some(d) => d.last_ms = now,
            None => {
                *dirty = Some(crate::profile::Dirty { first_ms: now, last_ms: now });
            }
        }
    }

    /// The unsaved run of changes, if any — what the autosave loop checks.
    pub fn pending_changes(&self) -> Option<crate::profile::Dirty> {
        *self.dirty.lock().unwrap()
    }

    /// Clears the pending run once a save has captured it.
    ///
    /// `covered_to` is the `last_ms` the save was built from: an edit made
    /// WHILE the write was in flight is newer than that and stays pending, so
    /// completing a save can never swallow a change it did not include.
    pub fn clear_changes_through(&self, covered_to: i64) {
        let mut dirty = self.dirty.lock().unwrap();
        if let Some(d) = dirty.as_mut() {
            if d.last_ms <= covered_to {
                *dirty = None;
            } else {
                // Only the tail is unsaved, so the ceiling restarts from the
                // first edit this save did not capture. That edit landed some
                // time after `covered_to` and no later than `last_ms`, and
                // only those two tags are kept — so the ceiling counts from
                // the EARLIER of them. Counting from `last_ms` instead would
                // push the forced save out by nearly the whole ceiling every
                // time a burst outran a write.
                d.first_ms = (covered_to + 1).min(d.last_ms);
            }
        }
    }

    /// The saved filters the config held (`appconfig::Moved`), or
    /// an old bundle's config carried, become each account's own: written to
    /// every account in `accounts` that has none yet, as the UI's document
    /// (`{"presets": [...]}`, `decodeSavedFilters`). An account that already
    /// has its own keeps them. Returns how many accounts received a copy.
    /// An authored write: the next bundle carries the copies.
    ///
    /// No account at all (a new store under an old config): they go to the
    /// `local` placeholder, which the first account a sync names takes over
    /// ([`Store::adopt_local`]) — the same road as any work done before an
    /// account was known.
    pub fn seed_filter_presets<'a>(
        &self,
        accounts: impl IntoIterator<Item = &'a str>,
        presets: &Value,
    ) -> Result<usize, String> {
        let doc = serde_json::json!({ "presets": presets }).to_string();
        let mut ids: Vec<&str> = accounts.into_iter().collect();
        self.authored_write(|| {
            if ids.is_empty() {
                self.conn
                    .lock()
                    .unwrap()
                    .execute(
                        "INSERT INTO accounts (account_id, label, last_sync_ms) VALUES (?1, NULL, 0)
                         ON CONFLICT(account_id) DO NOTHING",
                        [LOCAL_ACCOUNT],
                    )
                    .map_err(appconfig::internal)?;
                ids.push(LOCAL_ACCOUNT);
            }
            let mut n = 0;
            for id in ids {
                if self.family_value(id, FILTERS_FAMILY).is_null() {
                    self.put_family(id, FILTERS_FAMILY, &doc)?;
                    n += 1;
                }
            }
            Ok(n)
        })
    }

    /// The most recently synced account id, if any. The user's own come first:
    /// this answers "whose battles and gear are these?", and an account from
    /// someone's file was never played here, however fresh its last sync.
    pub fn most_recent_account(&self) -> Option<String> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT account_id FROM accounts ORDER BY imported_ms > 0, last_sync_ms DESC LIMIT 1",
            [],
            |r| r.get(0),
        )
        .ok()
    }

    /// Every name an account goes by here: the in-game one and the one it was
    /// imported under. What an account file takes out of the logs.
    pub fn account_names(&self, account_id: &str) -> Vec<String> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT label, given_name FROM accounts WHERE account_id = ?1",
            [account_id],
            |r| Ok([r.get::<_, Option<String>>(0)?, r.get(1)?]),
        )
        .map(|names| names.into_iter().flatten().collect())
        .unwrap_or_default()
    }

    /// The name an account shows under: the one it was imported under, else
    /// the in-game player name a sync captured — `None` when
    /// the account is unknown here; `Some(None)` when it is known but the
    /// name probe never resolved. The distinction is what lets a caller tell
    /// "never synced" from "synced, unnamed".
    pub fn account_label(&self, account_id: &str) -> Option<Option<String>> {
        let conn = self.conn.lock().unwrap();
        conn.query_row(
            "SELECT COALESCE(given_name, label) FROM accounts WHERE account_id = ?1",
            [account_id],
            |r| r.get::<_, Option<String>>(0),
        )
        .ok()
    }

    /// The store's placeholder for a game session whose account identity
    /// could not be probed. It has gear but no player id to hand anyone.
    pub fn is_local_account(account_id: &str) -> bool {
        account_id == LOCAL_ACCOUNT
    }

    /// One snapshot family of an account as parsed JSON (Null when absent) —
    /// the optimizer commands read the raw families this way.
    ///
    /// The connection is released BEFORE the parse: a vault parses for a
    /// tenth of a second or more, and every other store command waits on
    /// this one connection — the synchronous ones on the main thread.
    pub fn family_value(&self, account_id: &str, family: &str) -> Value {
        let text = self
            .conn
            .lock()
            .unwrap()
            .query_row(
                "SELECT json FROM snapshots WHERE account_id = ?1 AND family = ?2",
                [account_id, family],
                |r| r.get::<_, String>(0),
            )
            .ok();
        text.and_then(|s| serde_json::from_str(&s).ok()).unwrap_or(Value::Null)
    }

    /// A snapshot family's CONTENT tag: when its JSON last actually differed,
    /// or 0 when the family is absent.
    ///
    /// The sibling of `family_value`, for callers that only need to know
    /// whether the data MOVED and must not pay to pull and compare megabytes
    /// of JSON to find out. It is a content tag rather than a write tag
    /// because `write_snapshots` skips identical families entirely — not even
    /// their `updated_ms` — so this moves only on a real change.
    ///
    /// Two callers rely on exactly that: `store_get`'s heavy-family
    /// `unchanged` markers (the frontend's decode-cache key) and
    /// `sfc_verdicts`, which re-decides ~8,000 pieces in ~1.6 s and so is
    /// worth running when the vault moved and worth skipping when it did not.
    pub fn family_tag(&self, account_id: &str, family: &str) -> i64 {
        self.family_stamp(account_id, family).0
    }

    /// [`family_tag`](Self::family_tag) plus the stored byte length, read
    /// from the record header without loading the text — `(0, 0)` when the
    /// family is absent. The length is there for a decode cache: two writes
    /// inside one millisecond share a tag, and a cache keyed on the tag alone
    /// would then keep the first one's decode.
    pub fn family_stamp(&self, account_id: &str, family: &str) -> (i64, i64) {
        stamp_of(&self.conn.lock().unwrap(), account_id, family).unwrap_or((0, 0))
    }

    /// Every champion's stored optimizer settings for the account (the
    /// frontend-owned JSON rows) — the sell-candidates sweep iterates them.
    pub fn champion_settings(&self, account_id: &str) -> Vec<(i64, Value)> {
        let conn = self.conn.lock().unwrap();
        let Ok(mut stmt) =
            conn.prepare("SELECT champion_id, json FROM settings WHERE account_id = ?1")
        else {
            return Vec::new();
        };
        stmt.query_map([account_id], |r| {
            let id: i64 = r.get(0)?;
            let raw: String = r.get(1)?;
            Ok((id, serde_json::from_str::<Value>(&raw).unwrap_or(Value::Null)))
        })
        .map(|rows| rows.filter_map(Result::ok).collect())
        .unwrap_or_default()
    }

    /// Upserts a named optimizer config (the command's body, callable without
    /// a Tauri `State` so the round-trip is testable).
    pub fn put_preset(
        &self,
        account_id: &str,
        id: &str,
        name: &str,
        champion_id: Option<i64>,
        preset: &Value,
    ) -> Result<(), String> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO presets (account_id, id, name, champion_id, json, updated_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(account_id, id) DO UPDATE SET
               name = ?3, champion_id = ?4, json = ?5, updated_ms = ?6
             WHERE presets.name IS NOT excluded.name
                OR presets.champion_id IS NOT excluded.champion_id
                OR presets.json IS NOT excluded.json",
            rusqlite::params![account_id, id, name, champion_id, preset.to_string(), now_ms()],
        )
        .map_err(appconfig::internal)?;
        unbury(&conn, account_id, Tombstone::Preset, id)
    }

    pub fn drop_preset(&self, account_id: &str, id: &str) -> Result<(), String> {
        let conn = self.conn.lock().unwrap();
        let n = conn
            .execute("DELETE FROM presets WHERE account_id = ?1 AND id = ?2", [account_id, id])
            .map_err(appconfig::internal)?;
        // Only a row that WAS here is buried: a tombstone for an id this
        // machine never held would purge the other PC's copy unasked.
        if n > 0 {
            bury(&conn, account_id, Tombstone::Preset, id)?;
        }
        Ok(())
    }

    /// Upserts a champion's last finished run (see `store_save_run`).
    pub fn put_run(&self, account_id: &str, champion_id: i64, run: &Value) -> Result<(), String> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO runs (account_id, champion_id, json, updated_ms)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(account_id, champion_id) DO UPDATE SET json = ?3, updated_ms = ?4
             WHERE runs.json IS NOT excluded.json",
            rusqlite::params![account_id, champion_id, run.to_string(), now_ms()],
        )
        .map(|_| ())
        .map_err(appconfig::internal)
    }

    /// Adds a finished run to the account's optimizer history (see
    /// `store_history_add`). Two rules, both applied HERE and nowhere else:
    ///
    /// - The same setup on the same champion is listed once — an earlier row
    ///   with the same `setup_key` is dropped before this one goes in, so the
    ///   history reads "what I ran" rather than "how often I re-ran it". If
    ///   that earlier row was LOCKED, the replacement inherits the lock: the
    ///   pin belongs to the setup slot, not to the particular run sitting in
    ///   it, so re-running a pinned setup refreshes its results without
    ///   quietly unpinning it.
    /// - The list keeps at most `cap` UNLOCKED rows: once the new one is in,
    ///   the oldest beyond that go. The cap is applied on ADD (and on read),
    ///   never when the Settings number is edited — that field autosaves per
    ///   keystroke. Locked rows sit outside the cap entirely (see
    ///   `trim_history`).
    #[allow(clippy::too_many_arguments)]
    pub fn put_history(
        &self,
        account_id: &str,
        id: &str,
        champion_id: i64,
        setup: &Value,
        meta: &Value,
        entry: &Value,
        cap: usize,
    ) -> Result<(), String> {
        let key = history_setup_key(champion_id, setup);
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction().map_err(appconfig::internal)?;
        // Read the outgoing row's pin BEFORE dropping it, so the replacement
        // can carry it over (see the doc comment).
        let inherited: bool = tx
            .query_row(
                "SELECT MAX(locked) FROM optimizer_history
                 WHERE account_id = ?1 AND setup_key = ?2",
                rusqlite::params![account_id, key],
                |r| r.get::<_, Option<i64>>(0),
            )
            .ok()
            .flatten()
            .is_some_and(|v| v != 0);
        tx.execute(
            "DELETE FROM optimizer_history WHERE account_id = ?1 AND setup_key = ?2",
            rusqlite::params![account_id, key],
        )
        .map_err(appconfig::internal)?;
        tx.execute(
            "INSERT INTO optimizer_history
               (account_id, id, champion_id, setup_key, meta, json, finished_ms, locked)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(account_id, id) DO UPDATE SET
               champion_id = ?3, setup_key = ?4, meta = ?5, json = ?6, finished_ms = ?7,
               -- MAX, never a plain assignment: this branch fires when the id
               -- already exists, and `?8` is the pin inherited from the
               -- INCOMING setup_key. A row sitting under a DIFFERENT
               -- setup_key was not seen by the delete above, so assigning
               -- would silently clear its pin — a lock lost to an id
               -- collision rather than to a user unlocking it. Taking the
               -- larger keeps a pin that is already there and still lets the
               -- inherited one arrive; unlocking stays `set_history_locked`'s
               -- job, which is the only place that may take a pin off.
               locked = MAX(locked, ?8)",
            rusqlite::params![
                account_id,
                id,
                champion_id,
                key,
                meta.to_string(),
                entry.to_string(),
                now_ms(),
                i64::from(inherited)
            ],
        )
        .map_err(appconfig::internal)?;
        trim_history(&tx, account_id, cap).map_err(appconfig::internal)?;
        tx.commit().map_err(appconfig::internal)
    }

    /// The account's optimizer history, newest first — the row's own columns
    /// plus the small `meta` payload, never the full entry (a thousand runs
    /// with their builds is megabytes the pick list has no use for; see
    /// `history_entry`). Reading applies the cap too: a lowered Settings
    /// number takes effect the next time the list is shown. Only then does a
    /// read write: a count answers "within the cap" first, so the common
    /// read never runs the DELETE.
    pub fn history_rows(&self, account_id: &str, cap: usize) -> Result<Vec<Value>, String> {
        let conn = self.conn.lock().unwrap();
        let unlocked: i64 = conn
            .query_row(
                "SELECT count(*) FROM optimizer_history WHERE account_id = ?1 AND locked = 0",
                [account_id],
                |r| r.get(0),
            )
            .map_err(appconfig::internal)?;
        if unlocked > cap as i64 {
            trim_history(&conn, account_id, cap).map_err(appconfig::internal)?;
        }
        let mut stmt = conn
            .prepare(
                "SELECT id, champion_id, meta, finished_ms, locked FROM optimizer_history
                 WHERE account_id = ?1 ORDER BY finished_ms DESC, rowid DESC",
            )
            .map_err(appconfig::internal)?;
        let rows = stmt
            .query_map([account_id], |r| {
                let meta: String = r.get(2)?;
                Ok(json!({
                    "id": r.get::<_, String>(0)?,
                    "championId": r.get::<_, i64>(1)?,
                    "meta": serde_json::from_str::<Value>(&meta).unwrap_or(Value::Null),
                    "finishedMs": r.get::<_, i64>(3)?,
                    "locked": r.get::<_, i64>(4)? != 0,
                }))
            })
            .map_err(appconfig::internal)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(appconfig::internal)?;
        Ok(rows)
    }

    /// One history entry in full (settings + the run's builds) — fetched when
    /// the user picks it, not with the list.
    pub fn history_entry(&self, account_id: &str, id: &str) -> Result<Option<Value>, String> {
        let conn = self.conn.lock().unwrap();
        let raw = conn
            .query_row(
                "SELECT json FROM optimizer_history WHERE account_id = ?1 AND id = ?2",
                [account_id, id],
                |r| r.get::<_, String>(0),
            )
            .ok();
        Ok(raw.and_then(|s| serde_json::from_str(&s).ok()))
    }

    /// Removes the named history entries — EXCEPT any that are locked, which
    /// are stepped over and left in place. That is what makes the pin mean
    /// something against "Clear all" (which passes every listed id) as well as
    /// against a single row's ✕: one guard, in the store, so no caller can
    /// route around it by assembling its own id list.
    ///
    /// Returns how many rows were actually removed, so the caller can tell the
    /// user what a Clear all left behind.
    pub fn drop_history(&self, account_id: &str, ids: &[String]) -> Result<usize, String> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction().map_err(appconfig::internal)?;
        let mut removed = 0usize;
        for id in ids {
            let n = tx
                .execute(
                    "DELETE FROM optimizer_history
                     WHERE account_id = ?1 AND id = ?2 AND locked = 0",
                    [account_id, id.as_str()],
                )
                .map_err(appconfig::internal)?;
            if n > 0 {
                bury(&tx, account_id, Tombstone::History, id)?;
            }
            removed += n;
        }
        tx.commit().map_err(appconfig::internal)?;
        Ok(removed)
    }

    /// Pins or unpins one history row (see the `locked` column). Unknown ids
    /// are a no-op rather than an error — the row may have been trimmed or
    /// removed from another window in between.
    pub fn set_history_locked(
        &self,
        account_id: &str,
        id: &str,
        locked: bool,
    ) -> Result<(), String> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "UPDATE optimizer_history SET locked = ?3 WHERE account_id = ?1 AND id = ?2",
            rusqlite::params![account_id, id, i64::from(locked)],
        )
        .map(|_| ())
        .map_err(appconfig::internal)
    }

    /// Piece ids named by LOCKED (target) builds — the never-sell set (F5).
    /// Tolerant of the frontend-owned build shape: any numeric values under
    /// a `pieces` key (slot map or plain list) count.
    pub fn locked_build_piece_ids(&self, account_id: &str) -> Vec<i64> {
        let conn = self.conn.lock().unwrap();
        let Ok(mut stmt) =
            conn.prepare("SELECT json FROM builds WHERE account_id = ?1 AND locked != 0")
        else {
            return Vec::new();
        };
        let raws: Vec<String> = stmt
            .query_map([account_id], |r| r.get::<_, String>(0))
            .map(|rows| rows.filter_map(Result::ok).collect())
            .unwrap_or_default();
        let mut ids = Vec::new();
        for raw in raws {
            let Ok(v) = serde_json::from_str::<Value>(&raw) else { continue };
            match v.get("pieces") {
                Some(Value::Array(a)) => ids.extend(a.iter().filter_map(Value::as_i64)),
                Some(Value::Object(o)) => ids.extend(o.values().filter_map(Value::as_i64)),
                _ => {}
            }
        }
        ids.sort_unstable();
        ids.dedup();
        ids
    }

    /// Upserts one account's snapshot document for `family`.
    ///
    /// THE write path for every authored family (see [`FAMILIES`]).
    /// The family is a bound parameter rather than a literal spelled into the
    /// SQL at each call site, so a family is named once, at its const, and
    /// the upsert rule itself exists once instead of four times.
    pub fn put_family(&self, account_id: &str, family: &str, json: &str) -> Result<(), String> {
        registered(family)?;
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO snapshots (account_id, family, json, updated_ms) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(account_id, family) DO UPDATE SET json = ?3, updated_ms = ?4
             WHERE snapshots.json IS NOT excluded.json",
            rusqlite::params![account_id, family, json, now_ms()],
        )
        .map(|_| ())
        .map_err(appconfig::internal)
    }

    /// Every stage whose server-baked enemy tuning has been observed, as
    /// (stage id, raw json of `Vec<SlotModifiersView>`).
    ///
    /// NOT account-keyed, unlike everything else here: a stage's tuning is the
    /// GAME's, identical for every player, and it is deterministic per stage
    /// (three fights on stage 2199013, three different seeds, byte-identical
    /// modifiers — live). So one account's fight teaches all of
    /// them, and re-observing a stage simply confirms what is already stored.
    pub fn stage_tuning(&self) -> Vec<(i64, String)> {
        let conn = self.conn.lock().unwrap();
        let Ok(mut stmt) = conn.prepare("SELECT stage_id, json FROM stage_tuning") else {
            return Vec::new();
        };
        stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
            .map(|rows| rows.filter_map(Result::ok).collect())
            .unwrap_or_default()
    }

    /// Every stage's tuning with when it was read — what a profile bundle
    /// carries ([`Self::merge_stage_tuning`] takes it back).
    pub fn stage_tuning_rows(&self) -> Vec<StageTuning> {
        let conn = self.conn.lock().unwrap();
        let Ok(mut stmt) =
            conn.prepare("SELECT stage_id, json, updated_ms FROM stage_tuning ORDER BY stage_id")
        else {
            return Vec::new();
        };
        stmt.query_map([], |r| {
            Ok(StageTuning { stage_id: r.get(0)?, json: r.get(1)?, updated_ms: r.get(2)? })
        })
        .map(|rows| rows.filter_map(Result::ok).collect())
        .unwrap_or_default()
    }

    /// Takes another PC's reading of a stage: added where this PC has none,
    /// and replacing this PC's only where it was read LATER.
    pub fn merge_stage_tuning(&self, row: &StageTuning) -> Result<(), String> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO stage_tuning (stage_id, json, updated_ms) VALUES (?1, ?2, ?3)
             ON CONFLICT(stage_id) DO UPDATE SET json = ?2, updated_ms = ?3
             WHERE excluded.updated_ms > stage_tuning.updated_ms",
            rusqlite::params![row.stage_id, row.json, row.updated_ms],
        )
        .map(|_| ())
        .map_err(appconfig::internal)
    }

    /// Records one stage's observed tuning, replacing any earlier capture.
    ///
    /// Last write wins deliberately: the modifiers are stable per stage, so a
    /// disagreement means the GAME changed (a rotation, a rebalance) and the
    /// newer reading is the true one.
    pub fn put_stage_tuning(&self, stage_id: i64, json: &str) -> Result<(), String> {
        let conn = self.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO stage_tuning (stage_id, json, updated_ms) VALUES (?1, ?2, ?3)
             ON CONFLICT(stage_id) DO UPDATE SET json = ?2, updated_ms = ?3",
            rusqlite::params![stage_id, json, now_ms()],
        )
        .map(|_| ())
        .map_err(appconfig::internal)
    }

    /// Persists the account's tags (the app's own champion + gear tags).
    /// The ONE write path: the command and the profile prune share it, so a
    /// tag can only ever be written one way.
    pub fn save_tags(&self, account_id: &str, tags: &Value) -> Result<(), String> {
        self.put_family(account_id, TAGS_FAMILY, &tags.to_string())
    }

    /// Persists the account's gear statistics — what the app's own upgrade
    /// runs did. Opaque JSON, frontend-owned like every other authored
    /// family; the shape lives in `src/gearStats.ts`.
    pub fn save_gear_stats(&self, account_id: &str, stats: &Value) -> Result<(), String> {
        self.put_family(account_id, GEAR_STATS_FAMILY, &stats.to_string())
    }

    // -----------------------------------------------------------------------
    // profile bundle (see `profile.rs`)
    // -----------------------------------------------------------------------

    /// Every account id the store holds — including ones that were never
    /// synced, so a profile carries work done against an account whose vault
    /// this machine has not read yet.
    pub fn all_account_ids(&self) -> Vec<String> {
        let conn = self.conn.lock().unwrap();
        let Ok(mut stmt) = conn.prepare("SELECT account_id FROM accounts") else {
            return Vec::new();
        };
        stmt.query_map([], |r| r.get::<_, String>(0))
            .map(|rows| rows.filter_map(Result::ok).collect())
            .unwrap_or_default()
    }

    /// [`Self::all_account_ids`] without the accounts an account file brought
    /// in: what a backup carries. Someone else's account is not the user's
    /// work, and the other PC never asked for it.
    pub fn own_account_ids(&self) -> Vec<String> {
        self.all_account_ids()
            .into_iter()
            .filter(|id| !matches!(self.imported(id), Some(ms) if ms > 0))
            .collect()
    }

    /// When an account came in from an account file: `None` when the store
    /// does not know the account, 0 when it is the user's own.
    pub fn imported(&self, account_id: &str) -> Option<i64> {
        self.conn
            .lock()
            .unwrap()
            .query_row(
                "SELECT imported_ms FROM accounts WHERE account_id = ?1",
                [account_id],
                |r| r.get(0),
            )
            .ok()
    }

    /// One account whole, for an account file (`accountfile.rs`): the rows a
    /// backup carries ([`Self::export_account`]) and beside them what the
    /// game told us, so it reads the same on a PC that never syncs it.
    /// `without` leaves families out.
    pub fn export_whole(&self, account_id: &str, without: &[&str]) -> Result<WholeAccount, String> {
        let mut authored = self.export_account(account_id)?;
        if let Some(rows) = authored.get_mut("snapshots").and_then(Value::as_array_mut) {
            rows.retain(|r| {
                !r.get(0).and_then(Value::as_str).is_some_and(|f| without.contains(&f))
            });
        }
        let conn = self.conn.lock().unwrap();
        let (label, last_sync_ms) = conn
            .query_row(
                "SELECT label, last_sync_ms FROM accounts WHERE account_id = ?1",
                [account_id],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .map_err(appconfig::internal)?;
        let mut stmt = conn
            .prepare("SELECT family, json, updated_ms FROM snapshots WHERE account_id = ?1")
            .map_err(appconfig::internal)?;
        let synced = stmt
            .query_map([account_id], |r| {
                Ok(SyncedFamily { family: r.get(0)?, json: r.get(1)?, updated_ms: r.get(2)? })
            })
            .map_err(appconfig::internal)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(appconfig::internal)?
            .into_iter()
            .filter(|f| from_game(&f.family) && !without.contains(&f.family.as_str()))
            .collect();
        Ok(WholeAccount {
            account_id: account_id.to_string(),
            label,
            last_sync_ms,
            store_version: crate::migrations::CURRENT,
            authored,
            synced,
        })
    }

    /// Lands an account file's account under `name`, marked as imported. An
    /// account imported before is put to what the file holds; the user's own
    /// is refused by the caller and, again, here.
    ///
    /// The rows take the steps from their own store version to this one in a
    /// store of their own. The steps go over every account a store holds, and
    /// the user's rows are not this file's to touch; and rows already at this
    /// version take none, so a setup arrives as it was.
    pub fn import_whole(&self, whole: &WholeAccount, name: &str) -> Result<(), String> {
        let id = whole.account_id.as_str();
        if self.imported(id) == Some(0) {
            return Err(appconfig::err_msg(appconfig::app_messages::ACCOUNT_ALREADY_HERE));
        }
        if whole.store_version > crate::migrations::CURRENT {
            return Err(crate::profile::refusal_too_new(
                u32::try_from(whole.store_version).unwrap_or(u32::MAX),
                crate::migrations::CURRENT as u32,
            ));
        }
        for f in &whole.synced {
            serde_json::from_str::<serde::de::IgnoredAny>(&f.json).map_err(appconfig::internal)?;
        }
        let scratch = Self::scratch()?;
        scratch.put_whole(whole, name)?;
        {
            let conn = scratch.conn.lock().unwrap();
            crate::migrations::starts_at(&conn, whole.store_version)?;
            crate::migrations::run(&conn)?;
        }
        self.put_whole(&scratch.export_whole(id, &[])?, name)
    }

    /// Writes the rows as they are; [`Self::import_whole`] shaped them.
    fn put_whole(&self, whole: &WholeAccount, name: &str) -> Result<(), String> {
        let id = whole.account_id.as_str();
        // The account row first, already marked: from its first moment in the
        // store it is nobody's own, so no backup and no fight picks it up.
        self.conn
            .lock()
            .unwrap()
            .execute(
                "INSERT INTO accounts (account_id, label, last_sync_ms, imported_ms, given_name)
                 VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT(account_id) DO UPDATE SET
                   label = ?2, last_sync_ms = ?3, imported_ms = ?4, given_name = ?5",
                rusqlite::params![id, whole.label, whole.last_sync_ms, now_ms(), name],
            )
            .map_err(appconfig::internal)?;
        self.import_rows(id, &whole.authored, ImportMode::Replace)?;
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction().map_err(appconfig::internal)?;
        for (family, _) in FAMILIES.iter().filter(|(_, t)| *t == Travels::FromGame) {
            tx.execute("DELETE FROM snapshots WHERE account_id = ?1 AND family = ?2", [id, family])
                .map_err(appconfig::internal)?;
        }
        for f in whole.synced.iter().filter(|f| from_game(&f.family)) {
            tx.execute(
                "INSERT INTO snapshots (account_id, family, json, updated_ms)
                 VALUES (?1, ?2, ?3, ?4)",
                rusqlite::params![id, f.family, f.json, f.updated_ms],
            )
            .map_err(appconfig::internal)?;
        }
        tx.commit().map_err(appconfig::internal)?;
        self.seen.lock().map_err(appconfig::internal)?.retain(|(account, _), _| account != id);
        Ok(())
    }

    /// Forgets every tombstone older than [`TOMBSTONE_TTL_MS`], for every
    /// account, in one statement. Run once per bundle build
    /// (`profile::build`), before the accounts are exported — so an export
    /// itself is a pure read and a bundle never carries an expired one.
    pub fn purge_expired_tombstones(&self) -> Result<(), String> {
        let conn = self.conn.lock().unwrap();
        conn.execute("DELETE FROM tombstones WHERE deleted_ms < ?1", [now_ms() - TOMBSTONE_TTL_MS])
            .map(|_| ())
            .map_err(appconfig::internal)
    }

    /// One account's AUTHORED rows, as the profile bundle carries them.
    ///
    /// The families here are exactly the ones the game never tells us: what
    /// the user built, tagged, configured and ran. `artifacts`, `champions`,
    /// `bonuses` and `revision` are deliberately absent — one `store_sync` on
    /// the far machine reads those back from the game, and carrying them would
    /// only plant a staler copy over a fresher one.
    pub fn export_account(&self, account_id: &str) -> Result<Value, String> {
        let conn = self.conn.lock().unwrap();
        // `updated_ms` rides along on every row: the merge on import is
        // per-row newest-wins, so each row has to carry its own age rather
        // than inheriting the bundle's.
        let rows = |sql: &str, cols: usize| -> Result<Vec<Value>, String> {
            let mut stmt = conn.prepare(sql).map_err(appconfig::internal)?;
            let out = stmt
                .query_map([account_id], |r| {
                    let mut vals = Vec::with_capacity(cols);
                    for i in 0..cols {
                        vals.push(json_cell(r, i)?);
                    }
                    Ok(Value::Array(vals))
                })
                .map_err(appconfig::internal)?
                .filter_map(Result::ok)
                .collect();
            Ok(out)
        };

        Ok(json!({
            "presets": rows(
                "SELECT id, name, champion_id, json, updated_ms FROM presets WHERE account_id = ?1",
                5,
            )?,
            "builds": rows(
                "SELECT id, champion_id, name, locked, json, updated_ms FROM builds WHERE account_id = ?1",
                6,
            )?,
            "settings": rows(
                "SELECT champion_id, json, updated_ms FROM settings WHERE account_id = ?1",
                3,
            )?,
            "runs": rows(
                "SELECT champion_id, json, updated_ms FROM runs WHERE account_id = ?1",
                3,
            )?,
            "history": rows(
                "SELECT id, champion_id, setup_key, meta, json, finished_ms, locked
                 FROM optimizer_history WHERE account_id = ?1",
                7,
            )?,
            "snapshots": rows(
                &format!(
                    "SELECT family, json, updated_ms FROM snapshots
                     WHERE account_id = ?1 AND family IN ({})",
                    authored_in()
                ),
                3,
            )?,
            "tombstones": rows(
                "SELECT kind, id, deleted_ms FROM tombstones WHERE account_id = ?1",
                3,
            )?,
        }))
    }

    /// Applies one account's exported rows, reconciled the way `mode` says
    /// (see [`ImportMode`] — the whole of the difference lives there).
    ///
    /// [`ImportMode::Merge`], the two-PC handoff: PER-ROW NEWEST WINS, never
    /// a wholesale replace. The player may have worked on both machines since
    /// the last handoff, and a blanket overwrite would throw away whichever
    /// side happened to import second. Comparing each row's own `updated_ms`
    /// keeps both sides' newer edits and only overwrites what is genuinely
    /// older here. A row this machine has and the bundle does not is NOT
    /// deleted: it is work done since the bundle was written. What the other
    /// machine deleted arrives as a TOMBSTONE, and only a row older than its
    /// tombstone goes — an edit made after the deletion, on either side, is
    /// the newer intent and survives.
    ///
    /// [`ImportMode::Replace`], the rollback: the bundle's rows land whatever
    /// their age, the surplus goes, and the tombstone ledger is the bundle's
    /// too — a row deleted here since the backup comes back with the rest.
    ///
    /// Pinned (locked) history never goes, under either mode.
    pub fn import_account(
        &self,
        account_id: &str,
        doc: &Value,
        mode: ImportMode,
    ) -> Result<ImportCounts, String> {
        let counts = self.import_rows(account_id, doc, mode)?;
        // A bundle is another machine's disk, in whatever shape that machine
        // wrote it: the rows it brought in pass the same read boundary an
        // open does, so the restore is a read like any other.
        crate::migrations::after_restore(&self.conn.lock().unwrap())?;
        Ok(counts)
    }

    /// [`Self::import_account`] without the steps to the live shape.
    fn import_rows(
        &self,
        account_id: &str,
        doc: &Value,
        mode: ImportMode,
    ) -> Result<ImportCounts, String> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction().map_err(appconfig::internal)?;
        let mut counts = ImportCounts::default();

        // The account row itself, so an account this machine has never synced
        // still has somewhere to hang its work.
        tx.execute(
            "INSERT INTO accounts (account_id, label, last_sync_ms) VALUES (?1, NULL, 0)
             ON CONFLICT(account_id) DO NOTHING",
            [account_id],
        )
        .map_err(appconfig::internal)?;

        let arr = |key: &str| -> Vec<Value> {
            doc.get(key).and_then(Value::as_array).cloned().unwrap_or_default()
        };

        for row in arr("presets") {
            let c = cells(&row, 5);
            counts.presets += tx
                .execute(
                    &format!(
                        "INSERT INTO presets (account_id, id, name, champion_id, json, updated_ms)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                         ON CONFLICT(account_id, id) DO UPDATE SET
                           name = ?3, champion_id = ?4, json = ?5, updated_ms = ?6
                         {}",
                        mode.guard("WHERE excluded.updated_ms > presets.updated_ms")
                    ),
                    rusqlite::params![account_id, c[0], c[1], c[2], c[3], c[4]],
                )
                .map_err(appconfig::internal)?;
        }

        for row in arr("builds") {
            let c = cells(&row, 6);
            counts.builds += tx
                .execute(
                    &format!(
                        "INSERT INTO builds
                           (account_id, id, champion_id, name, locked, json, updated_ms)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
                         ON CONFLICT(account_id, id) DO UPDATE SET
                           champion_id = ?3, name = ?4, locked = ?5, json = ?6, updated_ms = ?7
                         {}",
                        mode.guard("WHERE excluded.updated_ms > builds.updated_ms")
                    ),
                    rusqlite::params![account_id, c[0], c[1], c[2], c[3], c[4], c[5]],
                )
                .map_err(appconfig::internal)?;
        }

        for row in arr("settings") {
            let c = cells(&row, 3);
            counts.settings += tx
                .execute(
                    &format!(
                        "INSERT INTO settings (account_id, champion_id, json, updated_ms)
                         VALUES (?1, ?2, ?3, ?4)
                         ON CONFLICT(account_id, champion_id) DO UPDATE SET
                           json = ?3, updated_ms = ?4
                         {}",
                        mode.guard("WHERE excluded.updated_ms > settings.updated_ms")
                    ),
                    rusqlite::params![account_id, c[0], c[1], c[2]],
                )
                .map_err(appconfig::internal)?;
        }

        for row in arr("runs") {
            let c = cells(&row, 3);
            counts.runs += tx
                .execute(
                    &format!(
                        "INSERT INTO runs (account_id, champion_id, json, updated_ms)
                         VALUES (?1, ?2, ?3, ?4)
                         ON CONFLICT(account_id, champion_id) DO UPDATE SET
                           json = ?3, updated_ms = ?4
                         {}",
                        mode.guard("WHERE excluded.updated_ms > runs.updated_ms")
                    ),
                    rusqlite::params![account_id, c[0], c[1], c[2]],
                )
                .map_err(appconfig::internal)?;
        }

        for row in arr("history") {
            let c = cells(&row, 7);
            counts.history += tx
                .execute(
                    &format!(
                        "INSERT INTO optimizer_history
                           (account_id, id, champion_id, setup_key, meta, json, finished_ms, locked)
                         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
                         ON CONFLICT(account_id, id) DO UPDATE SET
                           champion_id = ?3, setup_key = ?4, meta = ?5, json = ?6,
                           finished_ms = ?7, locked = ?8
                         {}",
                        mode.guard("WHERE excluded.finished_ms > optimizer_history.finished_ms")
                    ),
                    rusqlite::params![account_id, c[0], c[1], c[2], c[3], c[4], c[5], c[6]],
                )
                .map_err(appconfig::internal)?;
        }

        for row in arr("snapshots") {
            // Only what travels: a family a bundle should not carry (from the
            // game, or unknown here) is not the bundle's to plant.
            let family = row.get(0).and_then(Value::as_str).unwrap_or_default();
            if !authored_families().any(|f| f == family) {
                continue;
            }
            let c = cells(&row, 3);
            counts.snapshots += tx
                .execute(
                    &format!(
                        "INSERT INTO snapshots (account_id, family, json, updated_ms)
                         VALUES (?1, ?2, ?3, ?4)
                         ON CONFLICT(account_id, family) DO UPDATE SET
                           json = ?3, updated_ms = ?4
                         {}",
                        mode.guard("WHERE excluded.updated_ms > snapshots.updated_ms")
                    ),
                    rusqlite::params![account_id, c[0], c[1], c[2]],
                )
                .map_err(appconfig::internal)?;
        }

        // ROLLBACK's destructive half: a row this machine holds that the
        // bundle does not carry did not exist when the backup was taken, so
        // putting the account back the way the backup found it means it goes.
        // Merge never reaches here — there, an unmentioned row is work done
        // since the handoff and keeping it is the whole point.
        //
        // Driven off the ids the bundle DID carry rather than a blanket
        // delete-then-insert: the rows are already in, so this only has to
        // remove the surplus, and an account the bundle knows nothing about
        // is never touched at all.
        //
        // Pinned history is the one exception, and it is the same exception
        // every other cleanup makes (see the schema note on `locked`): a pin
        // says "never lose this", which outranks the rollback.
        if mode == ImportMode::Replace {
            let keep = |key: &str, col: usize| -> HashSet<String> {
                arr(key).iter().filter_map(|r| r.get(col).map(cell_key)).collect()
            };
            // (table, the ids the bundle carried, whether a pin survives)
            let surplus: [(&str, HashSet<String>, bool); 6] = [
                ("presets", keep("presets", 0), false),
                ("builds", keep("builds", 0), false),
                ("settings", keep("settings", 0), false),
                ("runs", keep("runs", 0), false),
                ("optimizer_history", keep("history", 0), true),
                ("snapshots", keep("snapshots", 0), false),
            ];
            for (table, kept, keeps_locked) in surplus {
                // Which column names a row differs per table, and `snapshots`
                // is keyed by `family` rather than an id. Asked of the schema
                // the same way `forget_account` does, so a table reshaped
                // later cannot leave a stale spelling here.
                let id_col = match table {
                    "snapshots" => "family",
                    "settings" | "runs" => "champion_id",
                    _ => "id",
                };
                // A synced family is NOT the bundle's to delete: the vault and
                // the roster are re-read from the game and were never in a
                // bundle in the first place, so their absence says nothing.
                let scope = if table == "snapshots" {
                    format!(" AND family IN ({})", authored_in())
                } else {
                    String::new()
                };
                let pinned = if keeps_locked { " AND locked = 0" } else { "" };
                let mut stmt = tx
                    .prepare(&format!(
                        "SELECT {id_col} FROM {table} WHERE account_id = ?1{scope}{pinned}"
                    ))
                    .map_err(appconfig::internal)?;
                let here: Vec<String> = stmt
                    .query_map([account_id], |r| json_cell(r, 0).map(|v| cell_key(&v)))
                    .map_err(appconfig::internal)?
                    .filter_map(Result::ok)
                    .collect();
                drop(stmt);
                for id in here.iter().filter(|id| !kept.contains(*id)) {
                    counts.deleted += tx
                        .execute(
                            &format!("DELETE FROM {table} WHERE account_id = ?1 AND {id_col} = ?2"),
                            rusqlite::params![account_id, id],
                        )
                        .map_err(appconfig::internal)?;
                }
            }
        }

        // A ROLLBACK restores the deletion LEDGER too, so this machine's own
        // tombstones go first and the bundle's are what stands.
        //
        // Without this the restore quietly loses the rows it was asked to
        // bring back: a preset deleted here AFTER the backup was taken left a
        // tombstone newer than the backup's copy of the row, the upsert put
        // the row back, and `purge_buried` below immediately removed it again
        // — a "restore last week" that silently could not restore anything
        // deleted since, which is one of the main reasons to reach for one.
        //
        // Merge must NOT do this: there a local tombstone is the other half
        // of the handoff — this PC's deletion, still owed to the other one.
        if mode == ImportMode::Replace {
            tx.execute("DELETE FROM tombstones WHERE account_id = ?1", [account_id])
                .map_err(appconfig::internal)?;
        }

        // The other machine's deletions: merge the tombstones (newest wins,
        // like every row), then purge what is older than its tombstone — the
        // rows just inserted included, so a deleted row the bundle still
        // carries does not come back through the same import.
        for row in arr("tombstones") {
            let c = cells(&row, 3);
            tx.execute(
                "INSERT INTO tombstones (account_id, kind, id, deleted_ms)
                 VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(account_id, kind, id) DO UPDATE SET deleted_ms = ?4
                 WHERE excluded.deleted_ms > tombstones.deleted_ms",
                rusqlite::params![account_id, c[0], c[1], c[2]],
            )
            .map_err(appconfig::internal)?;
        }
        counts.deleted += purge_buried(&tx, account_id)?;

        tx.commit().map_err(appconfig::internal)?;
        Ok(counts)
    }

    /// Forgets an account entirely — its synced snapshots, its authored rows,
    /// its tombstones and the account row. The bundle on the shared folder
    /// is rewritten without it by the next autosave, so the other PC stops
    /// receiving it too; what that PC already holds is its own to remove.
    ///
    /// The tables are read from the schema, not listed here: every table with
    /// an `account_id` column is per-account by definition, so one added later
    /// is swept without anyone remembering this function.
    pub fn delete_account(&self, account_id: &str) -> Result<(), String> {
        let mut conn = self.conn.lock().unwrap();
        let tx = conn.transaction().map_err(appconfig::internal)?;
        for table in account_tables(&tx)? {
            tx.execute(&format!("DELETE FROM {table} WHERE account_id = ?1"), [account_id])
                .map_err(appconfig::internal)?;
        }
        tx.commit().map_err(appconfig::internal)
    }

    /// Moves whatever was authored under the `local` placeholder — work done
    /// before any account was ever identified — into `account_id`, the first
    /// account a sync names, and drops the placeholder. Newest wins where
    /// both have a row. No-op when there is no placeholder.
    pub fn adopt_local(&self, account_id: &str) -> Result<Option<ImportCounts>, String> {
        if account_id == LOCAL_ACCOUNT || self.account_label(LOCAL_ACCOUNT).is_none() {
            return Ok(None);
        }
        // An authored write: the shared bundle must be rewritten without the
        // placeholder, or the other PC restores it as a ghost account.
        let counts = self.authored_write(|| {
            let doc = self.export_account(LOCAL_ACCOUNT)?;
            // Merge: this FOLDS the placeholder's work into an account that
            // may already have its own, so a row the placeholder never had
            // must survive. A rollback here would delete it.
            let counts = self.import_account(account_id, &doc, ImportMode::Merge)?;
            self.delete_account(LOCAL_ACCOUNT)?;
            Ok(counts)
        })?;
        log::info!("store: adopted the local placeholder's work into {account_id}: {counts:?}");
        Ok(Some(counts))
    }
}

/// Every table keyed by account — the ones with an `account_id` column, read
/// from sqlite's own catalogue so the list can never drift from the schema.
fn account_tables(conn: &Connection) -> Result<Vec<String>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT m.name FROM sqlite_master m
             WHERE m.type = 'table'
               AND EXISTS (SELECT 1 FROM pragma_table_info(m.name) c WHERE c.name = 'account_id')
             ORDER BY m.name",
        )
        .map_err(appconfig::internal)?;
    let rows = stmt.query_map([], |r| r.get::<_, String>(0)).map_err(appconfig::internal)?;
    rows.collect::<Result<_, _>>().map_err(appconfig::internal)
}

/// Records that `id` of `kind` was deleted for `account_id`, so the deletion
/// reaches the other PC through the profile bundle.
fn bury(conn: &Connection, account_id: &str, kind: Tombstone, id: &str) -> Result<(), String> {
    conn.execute(
        "INSERT INTO tombstones (account_id, kind, id, deleted_ms) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT(account_id, kind, id) DO UPDATE SET deleted_ms = ?4",
        rusqlite::params![account_id, kind.kind(), id, now_ms()],
    )
    .map(|_| ())
    .map_err(appconfig::internal)
}

/// A row written again under a buried id outlives its tombstone (an edit is
/// newer than the deletion) — the marker goes so the import purge leaves it.
fn unbury(conn: &Connection, account_id: &str, kind: Tombstone, id: &str) -> Result<(), String> {
    conn.execute(
        "DELETE FROM tombstones WHERE account_id = ?1 AND kind = ?2 AND id = ?3",
        [account_id, kind.kind(), id],
    )
    .map(|_| ())
    .map_err(appconfig::internal)
}

/// Removes every row older than its tombstone; pinned history stays. Returns
/// how many rows went.
///
/// The age test is `>=`, not `>`: `updated_ms` and `deleted_ms` both come from
/// a millisecond clock, so a row written and then deleted inside the same
/// millisecond ties, and a tie must fall on the side of the DELETION. Falling
/// the other way resurrects the row on the next handoff — and it is the row
/// the user just deleted, so the resurrection is the visible bug. `unbury`
/// is what keeps a genuine re-creation alive (the tombstone goes when the id
/// is written again), so nothing here depends on the tie going to the edit.
fn purge_buried(conn: &Connection, account_id: &str) -> Result<usize, String> {
    let mut gone = 0;
    for kind in Tombstone::ALL {
        let (table, age) = (kind.table(), kind.age_column());
        let keep_locked = if kind.keeps_locked() { " AND locked = 0" } else { "" };
        gone += conn
            .execute(
                &format!(
                    "DELETE FROM {table} WHERE account_id = ?1{keep_locked} AND EXISTS (
                       SELECT 1 FROM tombstones t
                       WHERE t.account_id = {table}.account_id AND t.kind = ?2
                         AND t.id = {table}.id AND t.deleted_ms >= {table}.{age})"
                ),
                [account_id, kind.kind()],
            )
            .map_err(appconfig::internal)?;
    }
    Ok(gone)
}

/// How an import reconciles the bundle against what this machine already has.
///
/// The two callers want genuinely different things from the same rows, and
/// the difference is not a detail the user should have to know about:
///
/// - [`Self::Merge`] is the two-PC HANDOFF. The player may have worked on
///   both machines since the last bundle, so every row is compared on its own
///   `updated_ms` and only genuinely older local rows are overwritten. A
///   local row the bundle never mentions is work done since it was written,
///   and it stays.
/// - [`Self::Replace`] is "restore this backup", and it means what it says:
///   the account is put back the way the bundle found it. Rows land whatever
///   their age, and rows the bundle does NOT carry are deleted. Restoring
///   last week's backup that way actually gives you last week — which merging
///   cannot do, because every local row is newer than the file by definition.
///
/// The pre-restore snapshot ([`crate::profile::profile_restore`]) is what
/// makes the destructive half safe: it is written before the import and is
/// exempt from thinning.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ImportMode {
    /// Per-row newest-wins; nothing local is deleted.
    Merge,
    /// Point-in-time rollback: the bundle's rows win outright, and rows it
    /// does not carry go.
    Replace,
}

impl ImportMode {
    /// The `WHERE` clause guarding an upsert: the caller's newest-wins
    /// comparison under [`Self::Merge`], and NOTHING under [`Self::Replace`]
    /// so the bundle's row lands however old it is.
    ///
    /// Taken as a fragment rather than writing each statement twice: the six
    /// upserts below differ ONLY in this clause, and duplicating them would
    /// be six more places for the column lists to drift apart.
    fn guard(self, cmp: &str) -> &str {
        match self {
            Self::Merge => cmp,
            Self::Replace => "",
        }
    }
}

/// What one account's import actually changed, per table — what the restore
/// report reads.
#[derive(Debug, Clone, Copy, Default, Serialize)]
pub struct ImportCounts {
    /// Rows the import REMOVED, from either half of the reconciliation: what
    /// the other machine deleted (its tombstones), plus — under
    /// [`ImportMode::Replace`] — the local rows the bundle does not carry,
    /// which did not exist when the backup was taken.
    pub deleted: usize,
    pub presets: usize,
    pub builds: usize,
    pub settings: usize,
    pub runs: usize,
    pub history: usize,
    pub snapshots: usize,
}

impl ImportCounts {
    /// Rows written across every table.
    #[must_use]
    pub fn total(&self) -> usize {
        self.presets + self.builds + self.settings + self.runs + self.history + self.snapshots
    }

    /// Folds another account's counts in, so a whole-bundle import reports one
    /// number per table.
    pub fn add(&mut self, other: ImportCounts) {
        self.deleted += other.deleted;
        self.presets += other.presets;
        self.builds += other.builds;
        self.settings += other.settings;
        self.runs += other.runs;
        self.history += other.history;
        self.snapshots += other.snapshots;
    }
}

/// One sqlite cell as JSON, preserving the type the column actually holds —
/// a row travels as an array and comes back through `cells` below.
fn json_cell(row: &rusqlite::Row<'_>, i: usize) -> rusqlite::Result<Value> {
    Ok(match row.get_ref(i)? {
        rusqlite::types::ValueRef::Null => Value::Null,
        rusqlite::types::ValueRef::Integer(n) => json!(n),
        rusqlite::types::ValueRef::Real(f) => json!(f),
        rusqlite::types::ValueRef::Text(t) => json!(String::from_utf8_lossy(t)),
        // No BLOB column exists in this schema; encode rather than panic so a
        // future one degrades to something readable instead of losing the row.
        rusqlite::types::ValueRef::Blob(b) => json!(String::from_utf8_lossy(b)),
    })
}

/// One id as a comparable key, whatever column type it came from.
///
/// The rollback compares ids the BUNDLE carries (JSON, where `champion_id` is
/// a number and `id` a string) against ids read back from SQLITE, and the two
/// must agree or every row reads as surplus and gets deleted. Numbers are
/// spelled as integers so `7` and `"7"` land on the same key; a string keeps
/// itself, and anything else falls back to its JSON text.
fn cell_key(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.as_i64().map_or_else(|| n.to_string(), |i| i.to_string()),
        other => other.to_string(),
    }
}

/// One exported row back into bindable values, padded to `n` so a bundle
/// written by an older build (a column short) binds NULL rather than failing
/// the whole import.
fn cells(row: &Value, n: usize) -> Vec<rusqlite::types::Value> {
    use rusqlite::types::Value as S;
    let empty = Vec::new();
    let arr = row.as_array().unwrap_or(&empty);
    (0..n)
        .map(|i| match arr.get(i) {
            Some(Value::Null) | None => S::Null,
            Some(Value::Bool(b)) => S::Integer(i64::from(*b)),
            Some(Value::Number(num)) => num
                .as_i64()
                .map(S::Integer)
                .or_else(|| num.as_f64().map(S::Real))
                .unwrap_or(S::Null),
            Some(Value::String(s)) => S::Text(s.clone()),
            Some(other) => S::Text(other.to_string()),
        })
        .collect()
}

/// Resolves the account id of the LIVE game (social-id probe). None when the
/// game is not running or the probe does not resolve — callers use this to
/// guard "run against the account that is actually in game".
pub async fn live_account_id(link: &GameLink) -> Option<String> {
    link.live_identity().await.social_id
}

/// Now, in epoch milliseconds — the one clock every stored row is stamped by.
pub(crate) use appconfig::now_ms;

/// Drops every UNLOCKED history row past the newest `cap` for the account.
/// Called by the two moments the cap is allowed to bite — a run being added,
/// the list being read — and by nothing else.
///
/// Locked rows are outside the cap on both sides: they are never deleted, and
/// they do not consume one of the `cap` places either (the sub-select counts
/// only unlocked rows). So `cap` stays the size of the working history however
/// many runs are pinned — the alternative, counting pins against it, lets a
/// user pin `cap` runs and silently freeze the history so no new run can ever
/// land.
fn trim_history(conn: &Connection, account_id: &str, cap: usize) -> rusqlite::Result<()> {
    conn.execute(
        "DELETE FROM optimizer_history
         WHERE account_id = ?1 AND locked = 0 AND rowid NOT IN (
           SELECT rowid FROM optimizer_history WHERE account_id = ?1 AND locked = 0
           ORDER BY finished_ms DESC, rowid DESC LIMIT ?2
         )",
        rusqlite::params![account_id, cap as i64],
    )
    .map(|_| ())
}

/// A run's identity for the history's "same setup + champion" rule: the
/// champion, and a digest of the settings it scored. The settings are
/// canonicalised first (object keys sorted, no whitespace), so two documents
/// that differ only in key order — the same config saved from two paths — are
/// one setup. FNV-1a because the key is PERSISTED: it must hash the same in
/// every build, which `DefaultHasher` does not promise.
pub fn history_setup_key(champion_id: i64, setup: &Value) -> String {
    let mut canon = String::new();
    canonical_json(setup, &mut canon);
    format!("{champion_id}:{:016x}", fnv1a64(canon.as_bytes()))
}

/// Compact JSON with every object's keys in sorted order — a stable spelling
/// of a document, whatever order it was built in.
fn canonical_json(v: &Value, out: &mut String) {
    match v {
        Value::Object(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            out.push('{');
            for (i, k) in keys.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                out.push_str(&Value::String((*k).clone()).to_string());
                out.push(':');
                canonical_json(&map[*k], out);
            }
            out.push('}');
        }
        Value::Array(items) => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                canonical_json(item, out);
            }
            out.push(']');
        }
        other => out.push_str(&other.to_string()),
    }
}

// ---------------------------------------------------------------------------
// sync (bridge → store)
// ---------------------------------------------------------------------------

/// The BattleStats sheets captured from the game's own calculators for one
/// champion. Values are decoded points/fractions (raw Fixed ÷ fixedScale).
#[derive(Debug, Serialize)]
struct OracleCapture {
    base: Option<Value>,
    total: Option<Value>,
    artifacts: Option<Value>,
    /// CalcMasteriesBonus sheet: stat nodes + the Lore-of-Steel term for the
    /// CURRENT gear — what the optimizer subtracts from `other` so mastery
    /// picks (and the amplifier) can be re-applied per candidate build.
    #[serde(skip_serializing_if = "Option::is_none")]
    masteries: Option<Value>,
    /// The hero's learned mastery ids (500xxx skill ids).
    #[serde(rename = "masteryIds", skip_serializing_if = "Option::is_none")]
    mastery_ids: Option<Vec<i64>>,
    /// First error seen for this champion, for the sync report.
    error: Option<String>,
    /// Metamorph form-2 capture (Mythicals only): the same sheets computed
    /// with `HeroMetamorphForm::Second` — the alt form has its OWN base
    /// stats (probed live: Siegfrund trades ATK for HP/DEF/RES).
    #[serde(skip_serializing_if = "Option::is_none")]
    alt: Option<Box<OracleCapture>>,
}

/// Whether a hero type is Mythical (metamorph) — corpus rarity, variant ids
/// falling back to their base form like the affinity lookup.
fn hero_is_mythical(type_id: i64) -> bool {
    crate::damage::hero_row_of(type_id)
        .and_then(|h| h.rarity.as_deref())
        .is_some_and(|r| r.eq_ignore_ascii_case("Mythical"))
}

#[derive(Debug, Serialize)]
pub struct SyncReport {
    pub account_id: String,
    pub label: Option<String>,
    pub artifacts: usize,
    pub champions: usize,
    /// Champions with a full oracle capture (base + total + artifacts) —
    /// including those whose stored sheets were reused unchanged.
    pub oracle_ok: usize,
    pub oracle_failed: usize,
    /// Of `oracle_ok`, how many kept their stored sheets because the
    /// champion's `/champions` row was unchanged (incremental sync).
    pub oracle_reused: usize,
    pub league: String,
    pub last_sync_ms: i64,
    /// Whether this sync actually wrote different data than the store already
    /// held. FALSE for a skipped probe AND for a bulk read that came back
    /// identical — the frequent case on a quiet account, since silver spend
    /// alone buys a read. The UI reloads its dump only when this is true;
    /// without it every timer tick rebuilt the Champions/Gear screens.
    pub changed: bool,
    /// Set when this sync ALSO cleaned up references a restored profile left
    /// dangling (gear tagged on the other PC and sold since). Only ever
    /// present on the first clean sync after a restore — see
    /// `profile::prune_stale`, which owns the decision and its guards.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pruned: Option<crate::profile::PruneReport>,
}

/// Every numeric member of a rendered BattleStats is the game's `Fixed` as a
/// raw i64 — decode uniformly; `_type` and friends pass through untouched.
///
/// Snapped to the SSOT grid (`battle.decodeGrid`) for the reason spelled out
/// there: Q32.32 lands every value a hair LOW, so a champion sitting exactly
/// on a round number (100% C.RATE) reads just under it and misses a floor set
/// to that same number.
fn decode_sheet(rendered: &Value) -> Value {
    let b = &surface().battle;
    let (scale, grid) = (b.fixed_scale, b.decode_grid);
    match rendered.as_object() {
        Some(map) => Value::Object(
            map.iter()
                .map(|(k, v)| {
                    let decoded = v
                        .as_f64()
                        .map(|raw| json!(optimizer::pool::snap_fixed(raw / scale, grid)))
                        .unwrap_or_else(|| v.clone());
                    (k.clone(), decoded)
                })
                .collect(),
        ),
        None => rendered.clone(),
    }
}

/// `ok`-checked `returned` payload of a /call-static response.
fn returned(v: &Value) -> Result<&Value, String> {
    if v.get("ok").and_then(Value::as_bool) == Some(true) {
        v.get("returned").ok_or_else(|| appconfig::internal("no returned value"))
    } else {
        Err(v.get("error").and_then(Value::as_str).unwrap_or("call failed").to_string())
    }
}

/// Affinity string of a hero type from the embedded corpus (variant ids fall
/// back to their base form, same rule as the roster).
fn hero_affinity(type_id: i64) -> Option<String> {
    crate::damage::hero_row_of(type_id).and_then(|h| h.affinity.clone())
}

/// HeroFraction enum value of a hero type (corpus faction name joined with
/// the SSOT faction table; 0 = unknown). Variant ids fall back to their base
/// form, same rule as the affinity lookup.
fn hero_faction_value(type_id: i64) -> i64 {
    crate::damage::hero_row_of(type_id)
        .and_then(|h| h.faction.as_deref())
        .and_then(|name| {
            surface()
                .artifacts
                .factions
                .iter()
                .find(|(_, n)| n.as_str() == name)
                .and_then(|(id, _)| id.parse().ok())
        })
        .unwrap_or(0)
}

/// Reads the current arena league as (enum name, numeric value) — the name
/// comes from the model, the value from the live enum, never a copied number.
async fn arena_league(link: &GameLink) -> (String, i64) {
    let so = &surface().stat_oracle;
    let name = link
        .probe_many(&so.arena_league_path)
        .await
        .ok()
        .and_then(|probes| {
            probes
                .get(&so.arena_league_path)
                .filter(|p| p.resolved)
                .and_then(|p| p.value.as_ref())
                .and_then(|v| v.as_str().map(str::to_owned))
        })
        .unwrap_or_else(|| so.arena_league_none.clone());
    let value = match link.probe_type(&so.arena_league_enum_type).await {
        Ok(probe) => probe
            .enum_value(&name)
            .or_else(|| probe.enum_value(&so.arena_league_none))
            .unwrap_or_default(),
        Err(_) => Default::default(),
    };
    (name, value)
}

/// The account's AREA BONUSES: bonus row -> stat kind -> level (0..10).
///
/// Account-wide like the arena league, and captured on the same schedule. The
/// per-level VALUES are game data and live in the `area-bonuses` corpus — only
/// the levels are yours, which is why only the levels are read here.
///
/// Best-effort by design: an account with an untouched Observatory simply has
/// no entries, and a game update that moves the path leaves the optimizer
/// scoring without area bonuses rather than failing a whole sync.
async fn observatory_levels(link: &GameLink) -> Value {
    let path = &surface().stat_oracle.paths.observatory_levels;
    let mut out = serde_json::Map::new();
    let Ok(locations) = link.inspect_entries(path).await else {
        return Value::Object(out);
    };
    for (location, _) in locations {
        let Ok(stats) = link.inspect_entries(&format!("{path}.{location}")).await else {
            continue;
        };
        let mut row = serde_json::Map::new();
        for (stat, value) in stats {
            // A zero level is the absence of a bonus, not a bonus of zero.
            if let Some(level) = value.as_i64().filter(|l| *l > 0) {
                row.insert(stat, json!(level));
            }
        }
        if !row.is_empty() {
            out.insert(location, Value::Object(row));
        }
    }
    Value::Object(out)
}

/// One champion's oracle capture: base sheet, total bonus, artifacts bonus.
///
/// `has_gear` shapes the call: `GetHeroArtifacts` returns NULL for a bare
/// champion, which fails every call that nests it (that is why an untouched
/// account logged hundreds of "nested GetHeroArtifacts returned null"
/// rejections) — those pass an explicit null artifact list instead, which the
/// calculators accept as a zero contribution.
/// [`capture_oracle`] at form First, plus — Mythicals only — the form-2
/// (metamorph) sheets under `alt`. One extra oracle round-trip per Mythical
/// (bounded: 238 types, ~13 ms each), same read-only calculators.
#[allow(clippy::too_many_arguments)]
async fn capture_oracle_forms(
    link: &GameLink,
    hero_id: i64,
    type_id: i64,
    league_value: i64,
    has_gear: bool,
    has_relic: bool,
    academy_ok: bool,
    has_masteries: bool,
) -> OracleCapture {
    let so = &surface().stat_oracle;
    let first = so.metamorph_forms.get("First").copied().unwrap_or_default();
    let mut cap = capture_oracle(
        link,
        hero_id,
        type_id,
        league_value,
        has_gear,
        has_relic,
        academy_ok,
        has_masteries,
        first,
    )
    .await;
    if hero_is_mythical(type_id) {
        if let Some(&second) = so.metamorph_forms.get("Second") {
            let alt = capture_oracle(
                link,
                hero_id,
                type_id,
                league_value,
                has_gear,
                has_relic,
                academy_ok,
                has_masteries,
                second,
            )
            .await;
            cap.alt = Some(Box::new(alt));
        }
    }
    cap
}

#[allow(clippy::too_many_arguments)]
async fn capture_oracle(
    link: &GameLink,
    hero_id: i64,
    type_id: i64,
    league_value: i64,
    has_gear: bool,
    // has_relic: hero has an entry in the relic dictionary (probed by the
    // caller) — only then is the relic-list arg built (dead path = bind
    // error). academy_ok: account owns guardians (probed once per sync).
    has_relic: bool,
    academy_ok: bool,
    // Hero's MasteryData resolves (null until masteries are learned — probed
    // by the caller); gates the mastery-id read + CalcMasteriesBonus call.
    has_masteries: bool,
    // HeroMetamorphForm enum value the calculators compute for.
    form: i64,
) -> OracleCapture {
    let so = &surface().stat_oracle;
    let paths = &surface().paths;
    let hero = format!("p:{}.#{}", paths.hero_by_id, hero_id);

    let mut cap = OracleCapture {
        base: None,
        total: None,
        artifacts: None,
        masteries: None,
        mastery_ids: None,
        error: None,
        alt: None,
    };
    let record_err = |e: String, slot: &mut Option<String>| {
        if slot.is_none() {
            *slot = Some(e);
        }
    };

    let form_arg = format!("i:{form}");

    // Base sheet: GetBaseStats(Hero, HeroMetamorphForm) — signature verified
    // live (raw Fixed sheet; hero 1 → 4725 HP after decode).
    match link
        .call_static_args_quiet(&so.extensions_type, &so.base_stats_method, &[&hero, &form_arg])
        .await
    {
        Ok(v) => match returned(&v) {
            Ok(r) => cap.base = Some(decode_sheet(r)),
            Err(e) => record_err(format!("base: {e}"), &mut cap.error),
        },
        Err(e) => record_err(format!("base: {e}"), &mut cap.error),
    }

    // The hero's equipped artifacts as a nested-call spec (shared by both
    // remaining calls); a bare champion passes null (the calculators
    // null-check and contribute zero for that source).
    let hero_artifacts = if has_gear {
        format!(
            "c:{}.{}(p:{};i:{}).Values",
            so.artifact_extensions_type, so.hero_artifacts_method, so.paths.artifact_data, hero_id
        )
    } else {
        "n:".to_string()
    };

    // Capitol (Great Hall) setup needs the hero's element. The factory
    // RETURNS NULL on an account without the building (verified live) and a
    // null nested call is a bind error — so the total call falls back to the
    // explicit null setup (zero contribution) when the capitol spec fails.
    let capitol = hero_affinity(type_id)
        .and_then(|aff| so.elements.get(&aff).copied())
        .map(|element| {
            format!(
                "c:{}.{}(p:{};i:{})",
                so.building_setup_type, so.building_capitol_factory, so.paths.village_data, element
            )
        })
        .unwrap_or_else(|| "n:".to_string());

    // Total bonus: CalcHeroStatBonuses(hero, league, buildings, artifacts,
    // relics, academy, form) — null is a valid "none" for every setup arg.
    // Relics have no hero-scoped accessor in the game, so the list is the
    // by-id lookup mapped over the hero's relic-id list (two-spec map:).
    // Academy = faction guardians: Create(guardians, hero.Type). Missing
    // sources make their spec a bind error (nested null / dead path), so the
    // ladder below degrades one source at a time; a fully-featured hero
    // succeeds on the first attempt. (Verified live on Siphi:
    // guardians +10 SPD, relic +9 SPD — the two sources the old null args
    // dropped, BACKLOG "champ stats not fully correct".)
    let league_arg = format!("i:{league_value}");
    let relics = if has_relic {
        format!(
            "map:{}.{}(p:{};p:{}.#{}.{})",
            so.relic_extensions_type,
            so.relic_by_id_method,
            so.paths.relics_data,
            so.paths.relics_by_hero_id,
            hero_id,
            so.relic_ids_field
        )
    } else {
        "n:".to_string()
    };
    let academy = if academy_ok {
        format!(
            "c:{}.{}(p:{};p:{}.#{}.{})",
            so.academy_setup_type,
            so.academy_setup_factory,
            so.paths.academy_guardians,
            paths.hero_by_id,
            hero_id,
            so.hero_type_field
        )
    } else {
        "n:".to_string()
    };
    let mut attempts: Vec<(&str, &str, &str)> =
        vec![(capitol.as_str(), relics.as_str(), academy.as_str())];
    if academy != "n:" {
        attempts.push((capitol.as_str(), relics.as_str(), "n:"));
    }
    if relics != "n:" {
        attempts.push((capitol.as_str(), "n:", academy.as_str()));
        if academy != "n:" {
            attempts.push((capitol.as_str(), "n:", "n:"));
        }
    }
    if capitol != "n:" {
        attempts.push(("n:", "n:", "n:"));
    }
    for (buildings, relics_arg, academy_arg) in attempts {
        let total_args = [
            hero.as_str(),
            league_arg.as_str(),
            buildings,
            hero_artifacts.as_str(),
            relics_arg,
            academy_arg,
            form_arg.as_str(),
        ];
        match link
            .call_static_args_quiet(
                &so.extensions_type,
                &so.stat_bonuses_method_unrounded,
                &total_args,
            )
            .await
        {
            Ok(v) => match returned(&v) {
                Ok(r) => {
                    cap.total = Some(decode_sheet(r));
                    break;
                }
                Err(e) => record_err(format!("total: {e}"), &mut cap.error),
            },
            Err(e) => record_err(format!("total: {e}"), &mut cap.error),
        }
    }

    // Artifacts-only bonus (the parity target):
    // CalcArtifactsBonus(Hero, List<ArtifactSetup>, HeroMetamorphForm) —
    // signature verified live (hero 1 → 1822.2 HP after decode).
    let setups = if has_gear {
        format!("map:{}.{}({})", so.artifact_setup_type, so.artifact_setup_factory, hero_artifacts)
    } else {
        "n:".to_string()
    };
    let artifacts_method = so.per_source.get("artifacts").map(String::as_str).unwrap_or_default();
    match link
        .call_static_args_quiet(&so.extensions_type, artifacts_method, &[&hero, &setups, &form_arg])
        .await
    {
        Ok(v) => match returned(&v) {
            Ok(r) => cap.artifacts = Some(decode_sheet(r)),
            Err(e) => record_err(format!("artifacts: {e}"), &mut cap.error),
        },
        Err(e) => record_err(format!("artifacts: {e}"), &mut cap.error),
    }

    // Masteries: the learned-id list (the theorycraft UI shows it) plus the
    // game's own CalcMasteriesBonus(Hero, BattleStats, List<ArtifactSetSetup>)
    // sheet — stat nodes + the Lore-of-Steel set-amplifier term (signature +
    // LoS math verified live; see the SSOT _masteriesComment). A
    // bare hero passes null for the set list (zero LoS term, nodes intact).
    if has_masteries {
        let list_path = format!(
            "{}.#{}.{}.{}",
            paths.hero_by_id, hero_id, paths.hero_mastery_field, paths.hero_masteries_list_field
        );
        match link.fetch_raw("/inspect", &[("path", list_path.as_str())]).await {
            Ok(v) => {
                cap.mastery_ids = v
                    .get("items")
                    .and_then(Value::as_array)
                    .map(|a| a.iter().filter_map(Value::as_i64).collect());
            }
            Err(e) => record_err(format!("masteryIds: {e}"), &mut cap.error),
        }
        let base_sheet =
            format!("c:{}.{}({};{})", so.extensions_type, so.base_stats_method, hero, form_arg);
        let set_bonuses = if has_gear {
            format!("c:{}.{}({})", so.artifact_extensions_type, so.set_bonuses_method, setups)
        } else {
            "n:".to_string()
        };
        let masteries_method =
            so.per_source.get("masteries").map(String::as_str).unwrap_or_default();
        match link
            .call_static_args_quiet(
                &so.extensions_type,
                masteries_method,
                &[&hero, &base_sheet, &set_bonuses],
            )
            .await
        {
            Ok(v) => match returned(&v) {
                Ok(r) => cap.masteries = Some(decode_sheet(r)),
                Err(e) => record_err(format!("masteries: {e}"), &mut cap.error),
            },
            Err(e) => record_err(format!("masteries: {e}"), &mut cap.error),
        }
    }

    // A fallback that succeeded may have recorded a transient error first —
    // but a failed mastery capture stays visible.
    let masteries_ok = !has_masteries || (cap.masteries.is_some() && cap.mastery_ids.is_some());
    if cap.base.is_some() && cap.total.is_some() && cap.artifacts.is_some() && masteries_ok {
        cap.error = None;
    }
    cap
}

/// The game's own "has anything changed" signal for the vault + roster.
/// ~27 ms, against ~3.2 s for the full vault read, so it is worth asking
/// before every sync. `None` when the probe did not resolve — the caller
/// treats that as "changed", never as "unchanged".
///
/// `_version` is the one that actually works: it is the .NET modification
/// counter on the pending-push dictionary and bumps on every write, replaces
/// included. `_count` and the server revision are companions — they miss an
/// in-place re-edit (verified live: three upgrades of one piece
/// moved `_version` 4→5→6→7 while both others sat still), but they do catch
/// a server push, so any of them moving means "read".
async fn read_revision(link: &GameLink) -> Option<Value> {
    let paths = &surface().paths;
    let spend_silver = surface().spend_path(SpendSignal::Silver);
    let spend_energy = surface().spend_path(SpendSignal::Energy);
    let joined = format!(
        "{},{},{},{},{},{},{},{},{},{},{}",
        paths.artifact_updated_version,
        paths.artifact_updated_count,
        paths.artifact_revision,
        paths.hero_inventory_count,
        paths.hero_storage_count,
        paths.hero_bathhouse_count,
        paths.hero_global_revision,
        paths.hero_last_id,
        spend_silver,
        spend_energy,
        paths.account_total_power,
    );
    let probes = link.probe_many(&joined).await.ok()?;
    // What a path answered, when it resolved — the one lookup both readers
    // below share.
    let raw = |path: &str| probes.get(path).filter(|p| p.resolved).and_then(|p| p.value.as_ref());
    let value = |path: &str| -> Option<i64> { raw(path).and_then(Value::as_i64) };
    // The resource proxies are floating point in the game, and they are
    // compared for INEQUALITY only — never summed — so the raw f64 is exactly
    // what the gate wants. An unreadable one reads as 0.0 and simply stops
    // being a signal, which is the same fail-safe the counters take.
    let spend = |path: &str| -> f64 { raw(path).and_then(Value::as_f64).unwrap_or_default() };
    // The modification counter is the load-bearing one — without it there is
    // no trustworthy signal at all, so a failure to read it means "changed".
    let version = value(&paths.artifact_updated_version)?;
    Some(json!({
        "version": version,
        "count": value(&paths.artifact_updated_count).unwrap_or_default(),
        "revision": value(&paths.artifact_revision).unwrap_or_default(),
        // Champion side: the per-location tallies catch a move (the one
        // champion change a probe CAN see), the revision is a companion.
        "heroInv": value(&paths.hero_inventory_count).unwrap_or_default(),
        "heroStore": value(&paths.hero_storage_count).unwrap_or_default(),
        "heroBath": value(&paths.hero_bathhouse_count).unwrap_or_default(),
        "heroRev": value(&paths.hero_global_revision).unwrap_or_default(),
        "heroes": value(&paths.hero_last_id).unwrap_or_default(),
        // Account power: the one EXACT signal for an in-place champion edit
        // (level, masteries), which no counter above sees — her power moves
        // with them (live, steady while idle and +631
        // on a free equip). A Double in the game, so read like the spend
        // proxies below.
        "power": spend(&paths.account_total_power),
        // Spend proxies live in their own object: they are deliberately NOT
        // part of the exact-match signal (see the gate), because silver and
        // energy move constantly during ordinary play — farming a campaign
        // would otherwise force a full read every tick.
        //
        // Read as f64, NOT through `value`: both are `Double` in the game
        // (live: silver carries a fraction), and `as_i64` answers None for a
        // JSON float — so `unwrap_or_default()` stored 0 for both, forever.
        // Spend could then never differ, and the one signal that catches an
        // in-place champion edit (levelling costs silver) was dead.
        REVISION_SPEND_KEY: {
            "silver": spend(&spend_silver),
            "energy": spend(&spend_energy),
        },
    }))
}

/// When this account last had a real (bulk-reading) sync.
fn last_sync_ms(store: &Store, account_id: &str) -> Option<i64> {
    let conn = store.conn.lock().ok()?;
    conn.query_row("SELECT last_sync_ms FROM accounts WHERE account_id = ?1", [account_id], |r| {
        r.get::<_, i64>(0)
    })
    .ok()
}

/// ONE champion's "would her sheets come out different?" fingerprint.
///
/// The capture behind it costs ~9 sequential bridge round-trips (~14 for a
/// Mythical, which captures both metamorph forms), and every one of them hops
/// onto Unity's main thread and waits for a frame — so the cost is the
/// round-trip COUNT, not the bytes, and the only way to make it cheap is to
/// not ask. This is what lets the optimizer not ask.
///
/// What actually feeds a champion's sheets, and what each is caught by:
///
/// | Input | Signal |
/// | --- | --- |
/// | worn gear (levels, substats, swaps) | the three artifact counters — EXACT |
/// | which champion, which form | `heroId` / `typeId` (the caller's key) |
/// | arena league (a stat fold) | `league`, probed with the capture |
/// | masteries, level, rank | account `power` — EXACT where power moves; see below |
///
/// No COUNTER sees the last row: `Level` and `MasteryData` are fields on the
/// `Hero` OBJECT, so editing them mutates in place, the dictionary keeps the
/// same reference at the same key, and no .NET modification counter can fire
/// (verified live — levelling one champion 1→10→15 moved
/// `HeroById._version`, `KnownGlobalHeroRevision`, every location tally and
/// every rarity count not at all). Account power does: it follows a
/// champion's stats, so a level or a mastery moves it. For an edit it misses,
/// the same two nets as `store_sync` stay: the SPEND proxy (levelling and
/// mastery scrolls cost silver) and, behind that, [`CAPTURE_MAX_AGE_MS`].
///
/// Deliberately reuses the sync's own probe rather than adding a second set of
/// paths: one description of "what the game has done", so the two cannot
/// disagree about whether something changed.
fn capture_fingerprint(revision: Option<&Value>, league_value: i64, type_id: i64) -> Value {
    // Gear is the exact half — the same three counters the vault cache trusts.
    // The champion-side tallies are deliberately ABSENT: they catch a move
    // between collection and vault, which does not change one stat on the
    // sheet, and including them would re-capture every champion each time the
    // user shuffles the roster.
    let pick =
        |key: &str| -> Value { revision.and_then(|r| r.get(key)).cloned().unwrap_or(Value::Null) };
    json!({
        "version": pick("version"),
        "count": pick("count"),
        "revision": pick("revision"),
        // Account power: the exact signal for an in-place edit (level,
        // masteries) — her power moves with it (see `read_revision`).
        "power": pick("power"),
        // The net for an edit power misses. Silver alone: energy ticks with
        // every battle and would re-capture the champion the user is looking
        // at each time they farm a stage, which is exactly the "we read way
        // too often" complaint this whole change exists to fix.
        "silver": revision
            .and_then(|r| r.get(REVISION_SPEND_KEY))
            .and_then(|s| s.get("silver"))
            .cloned()
            .unwrap_or(Value::Null),
        "league": league_value,
        // The form set depends on the TYPE (Mythicals capture an `alt`), so a
        // stored capture taken under a different answer is not this one.
        "typeId": type_id,
        "readerVersion": CAPTURE_READER_VERSION,
    })
}

/// ONE champion's stamped capture: her stored sheets — exactly what a fresh
/// capture returns, so the skip path and the capture path are
/// indistinguishable to the caller — plus the fingerprint they were taken at
/// and when. `None` when she has never been captured, or was captured before
/// the stamp existed (which reads as "capture her", never as "reuse").
///
/// ONE read, deliberately. The skip path's whole point is to be cheap, and
/// the `bonuses` snapshot holds every champion's sheets — asking for it twice
/// paid two full deserializations of the roster to answer one question, and
/// left a window in which another hero's capture could commit between the two,
/// so the fingerprint and the sheets described different generations.
#[derive(Debug, Clone)]
struct StampedCapture {
    sheets: Value,
    fp: Value,
    at_ms: i64,
    /// The row digest the sheets were taken for (see [`capture_inputs`]);
    /// None on a tag an older build wrote, which answers for no row.
    row: Option<String>,
}

fn read_stamped_capture(store: &Store, account_id: &str, hero_id: i64) -> Option<StampedCapture> {
    let json: String = {
        let conn = store.conn.lock().ok()?;
        conn.query_row(
            "SELECT json FROM snapshots WHERE account_id = ?1 AND family = ?2",
            rusqlite::params![account_id, BONUSES_FAMILY],
            |r| r.get(0),
        )
        .ok()?
    };
    let root: Value = serde_json::from_str(&json).ok()?;
    let key = hero_id.to_string();
    // The sheets themselves must still be there, and must ANSWER: a
    // fingerprint pointing at a hero the bonuses snapshot no longer carries —
    // or at a FAILED capture, which serializes with every sheet null — would
    // skip the capture and leave the page with nothing. Nothing this build
    // writes tags an incomplete capture (see `capture_is_complete`), but a
    // tag left by an older one must not be trusted either.
    let sheets = root.get("heroes")?.get(&key)?;
    if !capture_is_complete(sheets) {
        return None;
    }
    let entry = root.get(CAPTURE_FP_KEY)?.get(&key)?;
    Some(StampedCapture {
        sheets: sheets.clone(),
        fp: entry.get("fp")?.clone(),
        at_ms: entry.get("atMs").and_then(Value::as_i64)?,
        row: entry.get("row").and_then(Value::as_str).map(str::to_owned),
    })
}

/// Whether an [`OracleCapture`] actually ANSWERED — the same three sheets
/// the sync's `reusable_sheets` and `SyncReport.oracle_ok` require.
///
/// A failed capture still serializes (`base`/`total`/`artifacts` all null,
/// plus an `error`), so it is indistinguishable from a good one by presence
/// alone. It must never be stamped: a fingerprint on an empty sheet is a claim
/// that the game was asked and this is the answer, and the skip gate would
/// then hand the optimizer nothing to show — for the whole
/// [`CAPTURE_MAX_AGE_MS`] window, and past it if no counter moves. Unstamped,
/// the next pick simply retries, which is what a failure should cost.
fn capture_is_complete(cap: &Value) -> bool {
    ["base", "total", "artifacts"].iter().all(|k| cap.get(k).is_some_and(|v| !v.is_null()))
}

/// What ONE champion's sheets were computed FROM, as two digests — the diff
/// base of the incremental sweep, stored in her `capturedAt` tag BESIDE
/// the sheets it describes.
///
/// `row` is her whole `/champions` row: level, rank, ascension, awakening,
/// masteries, relic, the ids she wears, location. `worn` is the full content
/// of every piece she wears — the row names pieces by ID only, so a worn
/// piece upgraded or re-rolled in place leaves the row byte-identical while
/// the artifacts and total sheets it produced are stale.
///
/// The digests ride WITH the sheets on purpose. The sweep used to diff the
/// live row against "the previous row" read back from the `champions`
/// family — which its own early write had already replaced with the live
/// rows, so the two never differed, no champion was ever re-captured, and a
/// copy levelled 20→60 after her first capture kept her level-20 sheets for
/// good (two Tarases, same config, one scored on a
/// sheet a third the size). A digest stored next to the sheets cannot be
/// overtaken by a write to another family, and a sync that dies between its
/// early and final writes leaves nothing that claims more than it did.
#[derive(Debug, Clone, PartialEq, Eq)]
struct CaptureInputs {
    row: String,
    worn: String,
}

/// The vault's pieces by id — what [`capture_inputs`] digests worn gear
/// through.
fn pieces_by_id(vault: &Value) -> HashMap<i64, &Value> {
    vault
        .get("artifacts")
        .and_then(Value::as_array)
        .map(|rows| {
            rows.iter().filter_map(|p| Some((p.get("id").and_then(Value::as_i64)?, p))).collect()
        })
        .unwrap_or_default()
}

/// The row half alone — what the pick gate checks without loading the vault.
/// Without `xp`: the XP inside a level moves with every battle and changes
/// no stat, so it must not expire a capture (a farm's champions would be
/// asked again after each battle for the sheet they already have).
fn row_digest(row: &Value) -> String {
    let mut canon = String::new();
    match row.as_object().filter(|o| o.contains_key("xp")) {
        Some(o) => {
            let mut o = o.clone();
            o.remove("xp");
            canonical_json(&Value::Object(o), &mut canon);
        }
        None => canonical_json(row, &mut canon),
    }
    format!("{:016x}", fnv1a64(canon.as_bytes()))
}

fn capture_inputs(row: &Value, pieces: &HashMap<i64, &Value>) -> CaptureInputs {
    // Slot order, so the digest does not depend on the map's key order. A
    // piece the vault does not list (a read racing a sell) digests as
    // nothing, and reads as a change once it appears.
    let mut worn: Vec<(&str, i64)> = row
        .get("artifacts")
        .and_then(Value::as_object)
        .map(|m| m.iter().filter_map(|(slot, id)| Some((slot.as_str(), id.as_i64()?))).collect())
        .unwrap_or_default();
    worn.sort();
    let mut canon = String::new();
    for (slot, id) in worn {
        if let Some(piece) = pieces.get(&id) {
            canon.push_str(slot);
            canon.push('=');
            canonical_json(piece, &mut canon);
            canon.push(';');
        }
    }
    CaptureInputs { row: row_digest(row), worn: format!("{:016x}", fnv1a64(canon.as_bytes())) }
}

/// The stored sheets to hand back for a champion, or None when she must be
/// asked again: her tag must name exactly these inputs, the league must be
/// the one the sheets were folded with, and the sheets must actually answer
/// (`capture_is_complete` — the same predicate the stamp is written on, so
/// nothing can be reused that would not have been stamped). A stamp naming
/// no inputs (an older build's) is not an answer either.
fn reusable_sheets<'a>(
    stamp: Option<&Value>,
    sheets: Option<&'a Value>,
    inputs: &CaptureInputs,
    league_same: bool,
) -> Option<&'a Value> {
    if !league_same {
        return None;
    }
    let stamp = stamp?;
    let named = |key: &str| stamp.get(key).and_then(Value::as_str);
    if named("row") != Some(inputs.row.as_str()) || named("worn") != Some(inputs.worn.as_str()) {
        return None;
    }
    let sheets = sheets?;
    capture_is_complete(sheets).then_some(sheets)
}

/// ONE champion's stamp: the fingerprint and inputs her stored sheets answer
/// for, and WHEN the game was actually asked. Without inputs (a pick of a
/// champion the stored roster does not list yet) the stamp answers the pick
/// gate for nothing and the next sweep asks again — never a silent reuse.
fn capture_stamp(fp: Value, inputs: Option<&CaptureInputs>, at_ms: i64) -> Value {
    let mut tag = json!({ "fp": fp, "atMs": at_ms });
    if let Some(i) = inputs {
        tag["row"] = Value::String(i.row.clone());
        tag["worn"] = Value::String(i.worn.clone());
    }
    tag
}

/// When a sheet's tag says the game was asked. A REUSED sheet keeps its
/// original time: the sweep re-issues every tag on every sync — every few
/// seconds on a live poll — and re-dating reused sheets each time meant they
/// never aged, so `CAPTURE_MAX_AGE_MS`, the one ceiling on what no counter
/// and no row can see (a Great Hall upgrade, a new guardian), could never
/// expire.
fn stamp_time(prev_stamp: Option<&Value>, reused: bool, now: i64) -> i64 {
    if !reused {
        return now;
    }
    prev_stamp.and_then(|s| s.get("atMs")).and_then(Value::as_i64).unwrap_or(now)
}

/// Whether a stamped capture answers a pick: fresh (under the age ceiling),
/// taken at this fingerprint, and for THIS row — the row check is what
/// catches the change no counter sees (a level, a rank, a respec) between
/// this pick and the sync that will re-capture her.
fn stamp_answers(
    stamped: &StampedCapture,
    fingerprint: &Value,
    row_key: Option<&str>,
    now: i64,
) -> bool {
    stamp_current(stamped, fingerprint, now)
        && row_key.is_some()
        && stamped.row.as_deref() == row_key
}

/// The half of [`stamp_answers`] that needs no roster read: fresh, and taken
/// at this fingerprint. A tag failing here is refused before the row is
/// even looked up, which is what keeps the reuse path cheap.
fn stamp_current(stamped: &StampedCapture, fingerprint: &Value, now: i64) -> bool {
    let fresh = now.saturating_sub(stamped.at_ms) < CAPTURE_MAX_AGE_MS;
    fresh && stamped.fp == *fingerprint
}

/// The revision the last sync stored for this account, if any.
fn read_stored_revision(store: &Store, account_id: &str) -> Option<Value> {
    let conn = store.conn.lock().ok()?;
    conn.query_row(
        "SELECT json FROM snapshots WHERE account_id = ?1 AND family = ?2",
        rusqlite::params![account_id, REVISION_FAMILY],
        |r| r.get::<_, String>(0),
    )
    .ok()
    .and_then(|s| serde_json::from_str(&s).ok())
}

/// Whether a freshly probed revision says the same as the stored one, over
/// the counters that are an EXACT signal — everything but
/// [`REVISION_SPEND_KEY`].
///
/// Key by key, never whole-object: the stored copy is not what the probe
/// returned. The write tags [`VAULT_READER_KEY`] into it, so `now == prev`
/// is false however quiet the account is, and comparing that way meant the
/// "nothing changed, read nothing" skip never once fired — a full roster read
/// on the game's main thread every 3 s poll, which is the lag users feel.
///
/// The keys come from the PROBE's own answer rather than a list beside it: a
/// counter added to [`read_revision`] is then a wake-up signal the moment it
/// exists, where a hand-kept list would have to be remembered and would fail
/// silently — no test, no compile error, just a signal that quietly stopped.
///
/// Either side missing reads as CHANGED: with no trustworthy signal the
/// honest answer is to look, because a redundant read is slow while a missed
/// one leaves a stale screen.
fn revisions_agree(now: Option<&Value>, prev: Option<&Value>) -> bool {
    let (Some(now), Some(prev)) = (now.and_then(Value::as_object), prev.and_then(Value::as_object))
    else {
        return false;
    };
    // A probe that answered fewer counters than the stored copy is not the
    // same reading, so the count is compared too — minus the stamp the write
    // adds, which is ours and cannot mean the account moved.
    let exact = |o: &serde_json::Map<String, Value>| {
        o.len()
            - usize::from(o.contains_key(REVISION_SPEND_KEY))
            - usize::from(o.contains_key(VAULT_READER_KEY))
    };
    exact(now) == exact(prev)
        && now
            .iter()
            .filter(|(k, _)| k.as_str() != REVISION_SPEND_KEY && k.as_str() != VAULT_READER_KEY)
            .all(|(k, v)| prev.get(k) == Some(v))
}

/// The report for a sync that found nothing to do — counts come from what is
/// already stored, so the UI sees the same numbers it saw a moment ago.
fn stored_report(
    store: &Store,
    account_id: &str,
    label: Option<String>,
) -> Result<SyncReport, String> {
    // Counts only, so SQLite answers them from the stored text: parsing the
    // vault, the roster and the stat sheets into `Value`s just to take three
    // lengths cost several MB of allocation on every quiet poll.
    let (artifacts, champions, heroes, league) = {
        let conn = store.conn.lock().map_err(appconfig::internal)?;
        // The family's own key holds its array (`{ "artifacts": [ … ] }`);
        // anything else — absent, not an array, unparseable — counts 0, as
        // the `Value` reading did.
        let family = |name: &str| -> usize {
            conn.query_row(
                &format!(
                    "SELECT {} FROM snapshots WHERE account_id = ?1 AND family = ?2",
                    family_len_sql("json", "?2")
                ),
                rusqlite::params![account_id, name],
                |r| r.get::<_, i64>(0),
            )
            .map(|n| n.max(0) as usize)
            .unwrap_or(0)
        };
        // `heroes` is an object keyed by hero id; `league` a string. The
        // column is QUALIFIED inside `json_each`: that table has a hidden
        // column of its own named `json`, which a bare name would bind to.
        let (heroes, league) = conn
            .query_row(
                "SELECT CASE json_type(json, '$.heroes') WHEN 'object'
                     THEN (SELECT count(*) FROM json_each(snapshots.json, '$.heroes')) ELSE 0 END,
                        CASE json_type(json, '$.league') WHEN 'text'
                     THEN json_extract(json, '$.league') END
                 FROM snapshots WHERE account_id = ?1 AND family = ?2",
                rusqlite::params![account_id, BONUSES_FAMILY],
                |r| Ok((r.get::<_, i64>(0)?, r.get::<_, Option<String>>(1)?)),
            )
            .unwrap_or((0, None));
        (family(VAULT_FAMILY), family(ROSTER_FAMILY), heroes.max(0) as usize, league)
    };
    let last_sync_ms = {
        let conn = store.conn.lock().map_err(appconfig::internal)?;
        conn.query_row(
            "SELECT last_sync_ms FROM accounts WHERE account_id = ?1",
            [account_id],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or_else(|_| now_ms())
    };
    // No line: the probe runs every few seconds, and "nothing changed" is
    // most of them — at Info a third of a release log, at Debug still the
    // most of a dev log's own lines. A sync that read
    // something logs its phases.
    Ok(SyncReport {
        account_id: account_id.to_string(),
        label,
        artifacts,
        champions,
        oracle_ok: heroes,
        oracle_failed: 0,
        oracle_reused: heroes,
        league: league.unwrap_or_default(),
        last_sync_ms,
        // The probe said nothing moved, so the vault was NOT re-read: this
        // path knows only what the store already held, which is precisely the
        // stale picture a prune must never judge against. The reconciliation
        // waits for a sync that actually reads.
        pruned: None,
        changed: false,
    })
}

/// A snapshot row's tag and byte length, or None when the family is absent;
/// `octet_length` reads the length from the record header without loading
/// the text. The one spelling of that read: [`Store::family_stamp`] asks it
/// outside a write, `write_snapshots` inside its transaction.
fn stamp_of(conn: &Connection, account_id: &str, family: &str) -> Option<(i64, i64)> {
    conn.query_row(
        "SELECT updated_ms, octet_length(json) FROM snapshots
         WHERE account_id = ?1 AND family = ?2",
        [account_id, family],
        |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)),
    )
    .ok()
}

/// Upserts the account row and the given snapshot families in ONE
/// transaction — shared by the sync's early (vault + roster) and final (adds
/// stat sheets) writes, which differ only in what they carry.
///
/// Returns TRUE when at least one family's JSON actually differs from what was
/// already stored. The expiry paths (`FULL_READ_MAX_AGE_MS`, and the far more
/// frequent `SPEND_READ_MIN_AGE_MS` — silver ticks all through farming) mean a
/// bulk read runs every few seconds on a completely quiet account, and every
/// one of those used to look like "new data" to the UI. Comparing what we are
/// about to write against what is there is the only honest signal: the probe
/// cannot see in-place hero edits, so "we did a read" never implied "something
/// changed". `revision` is deliberately NOT part of the answer — it moves on
/// pure silver spend and would defeat the whole test.
///
/// The compare is answered from [`Store::seen`] when the stored row's tag and
/// length still match it, and by SQLite comparing the text in place
/// otherwise — the stored JSON never crosses into a Rust `String` here.
fn write_snapshots(
    store: &Store,
    account_id: &str,
    label: Option<&str>,
    families: &[(&str, &Value)],
) -> Result<bool, String> {
    let now = now_ms();
    let mut conn = store.conn.lock().map_err(appconfig::internal)?;
    let mut seen = store.seen.lock().map_err(appconfig::internal)?;
    let tx = conn.transaction().map_err(appconfig::internal)?;
    // No name to give keeps the one stored: the equip refresh passes none,
    // and a sync whose name read missed (the game still loading) has none —
    // both used to wipe the account's name until the next good sync.
    tx.execute(
        "INSERT INTO accounts (account_id, label, last_sync_ms) VALUES (?1, ?2, ?3)
         ON CONFLICT(account_id) DO UPDATE SET label = COALESCE(?2, accounts.label),
                                               last_sync_ms = ?3, imported_ms = 0",
        rusqlite::params![account_id, label, now],
    )
    .map_err(appconfig::internal)?;
    let mut changed = false;
    for (family, payload) in families {
        registered(family)?;
        let encoded = payload.to_string();
        let mine = SnapshotSeen {
            updated_ms: 0,
            len: encoded.len() as i64,
            hash: fnv1a64(encoded.as_bytes()),
        };
        let key = (account_id.to_string(), family.to_string());
        let stored = stamp_of(&tx, account_id, family);
        let identical = match stored {
            None => false,
            Some((tag, len)) => match seen.get(&key) {
                // A warm entry that still describes the row answers alone.
                Some(e) if e.updated_ms == tag && e.len == len => {
                    e.len == mine.len && e.hash == mine.hash
                }
                // Cold or stale: the exact compare, done inside SQLite.
                _ => {
                    let same = len == mine.len
                        && tx
                            .query_row(
                                "SELECT json = ?3 FROM snapshots
                                 WHERE account_id = ?1 AND family = ?2",
                                rusqlite::params![account_id, family, encoded],
                                |r| r.get::<_, bool>(0),
                            )
                            .unwrap_or(false);
                    if same {
                        seen.insert(key.clone(), SnapshotSeen { updated_ms: tag, ..mine });
                    }
                    same
                }
            },
        };
        // An identical family is left ALONE — not even its `updated_ms`. The
        // tag is the frontend's decode-cache key (see `store_get`), so
        // touching it on a no-op write would invalidate that cache every few
        // seconds and make the memo useless. It also saves rewriting several
        // MB of unchanged JSON on every quiet re-read.
        if identical {
            continue;
        }
        if *family != REVISION_FAMILY {
            changed = true;
        }
        tx.execute(
            "INSERT INTO snapshots (account_id, family, json, updated_ms) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(account_id, family) DO UPDATE SET json = ?3, updated_ms = ?4",
            rusqlite::params![account_id, family, encoded, now],
        )
        .map_err(appconfig::internal)?;
        seen.insert(key, SnapshotSeen { updated_ms: now, ..mine });
    }
    // A rollback (an error above, or here) leaves rows tagged as before, so
    // an entry this call recorded under `now` simply stops matching them.
    tx.commit().map_err(appconfig::internal)?;
    Ok(changed)
}

/// What a previous sync left in the store for one account, for the
/// incremental pass: the captured hero sheets, the stamps naming what each
/// was computed from (see [`capture_inputs`]), and the league those sheets
/// were captured under. All empty when the account is new — which degrades
/// to the full sweep, as it should.
///
/// Deliberately NOT the stored `/champions` rows. The sweep used to diff the
/// live rows against them — after its own early write had already replaced
/// them with the live rows, so the two never differed (see
/// [`capture_inputs`]).
#[derive(Default)]
struct PrevCapture {
    heroes: serde_json::Map<String, Value>,
    tags: serde_json::Map<String, Value>,
    league: Option<String>,
}
fn read_prev_capture(store: &Store, account_id: &str) -> PrevCapture {
    let bonuses = store.family_value(account_id, BONUSES_FAMILY);
    let map = |key: &str| -> serde_json::Map<String, Value> {
        bonuses.get(key).and_then(Value::as_object).cloned().unwrap_or_default()
    };
    PrevCapture {
        heroes: map("heroes"),
        tags: map(CAPTURE_FP_KEY),
        league: bonuses.get("league").and_then(Value::as_str).map(str::to_owned),
    }
}

/// Reads the account from the bridge into the store (read-only) and returns
/// the sync report. The oracle capture is best-effort per champion.
///
/// INCREMENTAL by default: the two bulk reads are cheap
/// (`/artifacts` + `/champions`, two round-trips for the whole vault and
/// roster), the per-champion oracle sweep is not (~13 ms × N, ~21 s on a
/// 1,597-champion account, sequential by design). So the sweep only runs for
/// champions whose `/champions` row actually CHANGED since the last sync —
/// level, rank, ascension, gear, masteries all live in that row, so a
/// byte-identical row means the stored sheets are still exact. A quiet
/// re-sync after gearing one champion re-captures one champion.
/// A background (`quiet`) sync SKIPS while a fight is running.
///
/// The bulk reads are the most expensive thing the app asks of the game —
/// measured live, `/champions` owned the worst frame of nearly
/// every sample taken during a fight (up to 39 ms, against a 16.7 ms frame),
/// and the poll fires every few seconds all through it. A fight is when the
/// player can least afford that and when there is least to learn: gear,
/// levels and masteries cannot change mid-battle.
///
/// Only the POLL defers. A user pressing Sync is asking, and asking must
/// always work — `quiet` is false there, and this gate never sees it.
/// Nothing is missed either way: the poll resumes the moment the fight ends,
/// which is when the results of it (drops, levels) actually exist.
///
/// `patch` is a sync the app asks for itself, right after a fight (the Farm's
/// gear pass): it is never deferred like the poll, yet patches the vault like
/// it — the Sync button's whole walk took ~8 s over a vault of thousands of
/// pieces, after every battle of a farm.
#[tauri::command]
pub async fn store_sync(
    app: tauri::AppHandle,
    link: State<'_, GameLink>,
    store: State<'_, Store>,
    battle: State<'_, std::sync::Arc<crate::BattleFlag>>,
    quiet: Option<bool>,
    patch: Option<bool>,
) -> Result<SyncReport, String> {
    if quiet.unwrap_or(false) && battle.in_battle() {
        // The client is NOT touched at all — not even for the account id. A
        // deferred poll's report is read for one field (`changed`), so paying
        // the game a probe to fill in the rest would spend exactly what this
        // gate exists to save. No line: it is every poll of every fight.
        return Ok(SyncReport {
            account_id: String::new(),
            label: None,
            artifacts: 0,
            champions: 0,
            oracle_ok: 0,
            oracle_failed: 0,
            oracle_reused: 0,
            league: String::new(),
            last_sync_ms: 0,
            // Nothing was read, so nothing to reconcile either.
            pruned: None,
            // Nothing was read, so nothing moved: the UI keeps what it has and
            // does not rebuild its dump. This is the whole contract of a
            // deferred tick — see the caller in `state.tsx`, which only ever
            // reads this field on a quiet sync.
            changed: false,
        });
    }
    let mut told = false;
    let mut result = sync_account(
        &link,
        &store,
        !quiet.unwrap_or(false) && !patch.unwrap_or(false),
        &mut |p| {
            told = true;
            let _ = app.emit(SYNC_PROGRESS_EVENT, Some(p));
        },
        &mut || announce_gear_moved(&app),
    )
    .await;
    if told {
        let _ = app.emit(SYNC_PROGRESS_EVENT, None::<SyncProgress>);
    }

    // A sync that COMPLETED is the first trustworthy moment to reconcile a
    // profile restored from the other PC against the vault as it really is:
    // gear stamped there and sold since now resolves to nothing, and only here
    // is that a fact rather than an artefact of a store that had not synced.
    // A failed sync falls straight through — pruning against a read that did
    // not finish is exactly what the guards in `profile::prune_stale` exist
    // to prevent.
    if let Ok(report) = &mut result {
        if !report.account_id.is_empty() {
            // The vault and roster are parsed only when a prune is owed —
            // `prune_after_sync` loads them itself after its debt check, so
            // the 3-second live poll does not parse several MB per tick.
            report.pruned = prune_after_sync(&app, &store, &report.account_id);
            usage_after_sync(&app, &store, &report.account_id);
        }
    }
    result
}

/// The souls the last sync read for `account_id` — empty when none were.
#[tauri::command]
pub fn stored_souls(store: State<'_, Store>, account_id: String) -> Vec<gamelink::Soul> {
    souls_in(&store.family_value(&account_id, SOULS_FAMILY))
}

/// The souls family's ONE loader: its rows, or none.
fn souls_in(family: &Value) -> Vec<gamelink::Soul> {
    family.get("souls").and_then(|s| serde_json::from_value(s.clone()).ok()).unwrap_or_default()
}

/// What a long read of the account is reading.
#[derive(Clone, Copy, Debug, PartialEq, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SyncPhase {
    Gear,
    Stats,
}

/// How far a long read of the account is (`SYNC_PROGRESS_EVENT`).
#[derive(Clone, Debug, serde::Serialize)]
pub struct SyncProgress {
    pub phase: SyncPhase,
    pub done: usize,
    pub total: usize,
    /// Of the whole read, 0 to 1.
    pub share: f64,
}

impl SyncProgress {
    /// `done` of `total` in a phase that fills the bar `from` one share `to`
    /// another.
    fn new(phase: SyncPhase, done: usize, total: usize, from: f64, to: f64) -> Self {
        let part = done as f64 / total.max(1) as f64;
        Self { phase, done, total, share: from + (to - from) * part.min(1.0) }
    }
}

/// Fewer champions than this are read before anybody has looked at a bar.
const CAPTURES_WORTH_A_BAR: usize = 25;
/// What a piece and a champion's stats take, measured (ms).
const PIECE_MS: f64 = 1.05;
const CAPTURE_MS: f64 = 13.0;

/// The share of the whole read a walk over `pieces` is, with `unread`
/// champions to capture after it.
fn vault_share_of(pieces: usize, unread: usize) -> f64 {
    let walk = pieces as f64 * PIECE_MS;
    let stats = if unread < CAPTURES_WORTH_A_BAR { 0.0 } else { unread as f64 * CAPTURE_MS };
    if walk + stats > 0.0 {
        walk / (walk + stats)
    } else {
        1.0
    }
}

/// The whole vault, saying how far it is: the bridge answers in one piece, so
/// its counters are asked beside it (`/pump-stats` costs the game no frame).
async fn walk_vault(
    link: &GameLink,
    on_rows: &mut (dyn FnMut(usize, usize) + Send),
) -> Result<Value, String> {
    let walk = link.artifacts_raw();
    tokio::pin!(walk);
    loop {
        tokio::select! {
            read = &mut walk => return read.map_err(appconfig::link_rejection),
            () = tokio::time::sleep(WALK_POLL) => {}
        }
        let Ok(stats) = link.pump_stats().await else { continue };
        let n = |k: &str| stats.get(k).and_then(Value::as_u64).unwrap_or(0) as usize;
        if n("vaultToRead") > 0 {
            on_rows(n("vaultRead"), n("vaultToRead"));
        }
    }
}
const WALK_POLL: std::time::Duration = std::time::Duration::from_millis(300);

/// [`store_sync`]'s engine, free of the tauri runtime — the headless sync
/// tool (`cargo run -p ruestmeister --example sync`) drives the same read-only
/// capture.
pub async fn sync_account(
    link: &GameLink,
    store: &Store,
    // Read the vault WHOLE: the sync someone asked for (the Sync button, the
    // app's first sync of an account). The background poll passes false and
    // patches what changed. The first sync of an account in this run reads
    // whole either way.
    full: bool,
    // Fires while a LONG read runs (`SyncProgress`); a sync that patches a few
    // pieces or captures a few champions says nothing.
    on_progress: &mut (dyn FnMut(SyncProgress) + Send),
    // Fires once the vault + roster have landed in the store, before the stat
    // capture — the UI reloads on it so gear/level changes show immediately.
    on_bulk_ready: &mut (dyn FnMut() + Send),
) -> Result<SyncReport, String> {
    let paths = &surface().paths;
    // Held to the final write: the counters read below and the login the
    // vault is stored under must be this sync's own (see `Store::sync_lock`).
    let _one_sync = store.sync_lock.lock().await;

    // Identity: social id keys the account, the in-game name labels it. No
    // account loaded (login screen, a switch in flight) is nothing to sync —
    // filing the empty read under a placeholder only made a ghost account.
    let live = link.live_identity().await;
    let Some(account_id) = live.social_id else {
        return Err(err_msg(app_messages::GAME_NOT_LOGGED_IN));
    };
    let label = live.name;
    // Work authored before any account was known (first run, game closed)
    // sat under the placeholder; the first account named takes it over.
    store.adopt_local(&account_id)?;

    // CHANGE PROBE before the expensive part ("only
    // triggered by the poll"). ~27 ms against ~3.2 s for the full vault, so
    // an unchanged account leaves the client alone entirely and the poll can
    // run at human reaction time. An unresolved probe counts as CHANGED — a
    // redundant read is merely slow, a missed one leaves a stale screen.
    //
    // The comparison is whole-object INEQUALITY on purpose: the pending-push
    // set clears when the client talks to the server, so `_version` can drop
    // as legitimately as it rises, and a "greater than" test would then read
    // as "nothing happened" forever.
    //
    // The probe only sees ARTIFACTS. Champion edits — moving one between
    // collection and vault, levelling, masteries — mutate the Hero object in
    // place and never touch a dictionary, so no counter moves (verified live;
    // see meta-model.md). Account power catches the ones that
    // move a champion's power (level, masteries); for the rest the skip
    // expires: after FULL_READ_MAX_AGE_MS the next sync reads regardless of
    // what the probe says.
    let revision = read_revision(link).await;
    let stored_revision = read_stored_revision(store, &account_id);
    let age = last_sync_ms(store, &account_id).map(|ms| now_ms().saturating_sub(ms));
    // Silver/energy moved: something happened, but they also tick constantly
    // during ordinary play (farming, auto-battle), so
    // they buy a read on a SLOWER cadence rather than on every tick. Without
    // that separation an afternoon in the campaign would mean a 3.2 s vault
    // read every 3 s.
    let spent = match (&revision, &stored_revision) {
        (Some(now), Some(prev)) => now.get(REVISION_SPEND_KEY) != prev.get(REVISION_SPEND_KEY),
        _ => false,
    };
    let stale =
        age.is_none_or(|ms| ms >= if spent { SPEND_READ_MIN_AGE_MS } else { FULL_READ_MAX_AGE_MS });
    // Everything except `spend` is an EXACT signal — a real gear or champion
    // change — and reads immediately.
    //
    // Compared KEY BY KEY, over the counters the probe actually produces.
    // A whole-object compare is what this used to do, and it never once said
    // "same": the STORED copy carries `readerVersion` (stamped at write, see
    // the final write below) and a fresh probe never has it, so the two could
    // not be equal however quiet the account was. The skip never fired, and
    // every 3 s poll paid a full roster read on the game's main thread —
    // ~355 ms of freeze per tick, measured on a large roster, for
    // data that had not moved (the game lagged while syncing, and
    // far worse on a weaker PC).
    //
    // `vault_same` below always compared by name and was never affected,
    // which is why the vault half of the skip kept working and hid this.
    let exact_same = revisions_agree(revision.as_ref(), stored_revision.as_ref());
    // Does the VAULT specifically need re-reading? `/artifacts` walks 8k
    // pieces on the game's main thread (~3.8 s measured, vs ~0.4 s for
    // `/champions`) and the client is frozen for all of it, so skipping it is
    // the single biggest thing we can do for the running game.
    //
    // The three artifact counters are an EXACT signal for gear: nothing can
    // change a piece without moving one. So when they are identical, the only
    // reason we got here is a champion-side signal or the age/spend expiry —
    // and neither can alter the vault. Read the roster, keep the stored
    // pieces. An unreadable probe stays "read everything": a redundant read is
    // slow, a missed one leaves a stale screen.
    //
    // …with ONE exception the counters cannot see: a READER upGRADE. When the
    // reader learns to emit a new field, every stored piece is missing it
    // while the counters sit perfectly still — so the cache is reused forever
    // and the field never appears. That is exactly what happened when inbox
    // gear landed ("where is my inbox filter?" — the
    // flag was correct on the bridge and absent from the store). Bumping
    // `VAULT_READER_VERSION` invalidates the stored vault once, for everyone,
    // without touching the counter logic.
    let read_whole = full || {
        let seen = store.vault_session.lock().unwrap_or_else(|p| p.into_inner());
        !seen.contains_key(&account_id)
    };
    let vault_same = match (&revision, &stored_revision) {
        _ if read_whole => false,
        (Some(now), Some(prev)) => {
            VAULT_COUNTER_KEYS.iter().all(|k| now.get(k) == prev.get(k))
                && prev.get(VAULT_READER_KEY).and_then(Value::as_i64) == Some(VAULT_READER_VERSION)
        }
        _ => false,
    };
    // No line for "unchanged": it is every quiet poll (see above).
    if revision.is_some() && stored_revision.is_some() && exact_same && !stale && !read_whole {
        return stored_report(store, &account_id, label);
    }

    // Phase timings: a re-sync should be dominated by the two bulk reads, and
    // when it is not, this says which phase actually cost the wall clock
    // (~5 s for a gear level-up).
    //
    // The vault read is CONDITIONAL (see `vault_same`): reusing the stored
    // pieces when no artifact counter moved is what keeps a champion-side or
    // expiry-driven sync off the game's main thread for ~3.8 s. Falls back to
    // reading whenever the stored snapshot is missing or unusable, so a cold
    // store still fills.
    let t_start = std::time::Instant::now();
    let stored_artifacts = if vault_same {
        let cached = store.family_value(&account_id, VAULT_FAMILY);
        cached
            .get("artifacts")
            .and_then(Value::as_array)
            .is_some_and(|a| !a.is_empty())
            .then_some(cached)
    } else {
        None
    };
    let vault_reused = stored_artifacts.is_some();
    // EARLY WRITES ("took 5 seconds"): the vault and
    // roster are what the Gear/Champions screens render, and each is fully
    // known the moment it is read — everything after this only refines
    // per-champion STAT sheets. So each lands as soon as it is read, and the
    // UI (and a connected creator) hears of it only when it actually moved
    // (see `write_snapshots`): a quiet account re-reads on the spend/age
    // timers every few seconds, and firing on every one of those is what made
    // the screens rebuild constantly.
    //
    // The ROSTER first: it carries every champion's slot map, so who wears
    // what is known ~0.25 s in, while the vault walk takes ~7 s (measured
    // on a vault of thousands of pieces). An equip or unequip changes nothing BUT
    // that map, so it reaches the screens and the creator before the walk
    // (the creator heard of an unequip ~10 s late); a
    // piece's row that moved too costs one more push.
    let champions = link.champions_raw().await.map_err(appconfig::link_rejection)?;
    let mut bulk_changed =
        write_snapshots(store, &account_id, label.as_deref(), &[(ROSTER_FAMILY, &champions)])?;
    // The souls ride the roster read: one small dictionary, and the Souls
    // view joins them to the copies just stored. A failed read keeps what
    // was stored — the view shows the last souls rather than none.
    match link.souls().await {
        Ok(souls) => {
            let souls = json!({ "souls": souls });
            bulk_changed |=
                write_snapshots(store, &account_id, label.as_deref(), &[(SOULS_FAMILY, &souls)])?;
        }
        Err(e) => log::debug!("store sync: souls not read: {e}"),
    }
    if bulk_changed {
        on_bulk_ready();
    }
    let mut vault_patched = false;
    // The part of the progress bar the vault walk took; 0 without one.
    let mut vault_share = 0.0;
    // Why this sync walked the whole vault, and what the walk cost the game's
    // frames — one release-log line per whole read (a clan
    // mate's refresh took 40 s, and nothing in the log said whether
    // the patch had been refused, or why the walk was that slow).
    let mut whole_read: Option<String> = None;
    let artifacts = match stored_artifacts {
        Some(cached) => cached,
        None => {
            // Patch the stored vault from the client's changed-piece list when
            // that list is known to be complete; walk every piece only when
            // it is not (see `vault_patchable`).
            //
            // The index is asked ONCE, BEFORE any walk: the patch plans from
            // it, and a full read records its login — a relog during the walk
            // then shows as a different session on the next patch, never as
            // this one.
            let login = {
                let seen = store.vault_session.lock().unwrap_or_else(|p| p.into_inner());
                seen.get(&account_id).cloned()
            };
            let since = login.as_ref().filter(|_| !read_whole).map(|l| l.ticket.as_str());
            // Read once, for the patch and for `settled_index`, and only when
            // a patch can run at all.
            let stored_vault = if since.is_some() {
                store.family_value(&account_id, VAULT_FAMILY)
            } else {
                Value::Null
            };
            let index = settled_index(link, since, &stored_vault).await;
            let patched = match (&revision, &stored_revision, &login, &index) {
                _ if full => Err("the Sync button".to_string()),
                _ if read_whole => {
                    Err("first read since the app started, or since an index read failed"
                        .to_string())
                }
                (Some(now), Some(prev), Some(login), Some(index)) => {
                    if vault_patchable(now, prev, carries_over(index, &login.session)) {
                        patch_vault(link, &stored_vault, &login.session, index).await
                    } else {
                        // The proof's inputs ride along, so a refusal that
                        // was no relog can be told apart in the log (a walk
                        // after an upgrade, seen live).
                        Err(format!(
                            "the game's change list was reset (a relog) [relative {}, continues {:?}, session {} after {}, version {:?} after {:?}, count {:?} after {:?}]",
                            index.relative,
                            index.continues,
                            index.session,
                            login.session,
                            counter(now, "version"),
                            counter(prev, "version"),
                            counter(now, "count"),
                            counter(prev, "count"),
                        ))
                    }
                }
                (None, ..) | (_, None, ..) => Err("the game's counters were not read".to_string()),
                (.., None, _) => Err("no login recorded for this account".to_string()),
                (.., None) => Err("the piece index did not answer".to_string()),
            };
            vault_patched = patched.is_ok();
            let fresh = match patched {
                Ok(v) => v,
                Err(why) => {
                    let before = link.pump_stats().await.ok();
                    let t_walk = std::time::Instant::now();
                    // What the stats will take afterwards, as a guess for the
                    // one bar both share: champions with no stored sheets.
                    let known = read_prev_capture(store, &account_id).heroes;
                    let rows = champions.get("champions").and_then(Value::as_array);
                    let unread = rows.into_iter().flatten().filter(|r| {
                        r.get("id").is_some_and(|id| !known.contains_key(&id.to_string()))
                    });
                    let unread = unread.count();
                    let fresh = walk_vault(link, &mut |done, total| {
                        vault_share = vault_share_of(total, unread);
                        on_progress(SyncProgress::new(
                            SyncPhase::Gear,
                            done,
                            total,
                            0.0,
                            vault_share,
                        ));
                    })
                    .await?;
                    let after = link.pump_stats().await.ok();
                    whole_read = Some(format!(
                        "{why}; {}",
                        pump_cost(before.as_ref(), after.as_ref(), t_walk.elapsed())
                    ));
                    fresh
                }
            };
            if write_snapshots(store, &account_id, label.as_deref(), &[(VAULT_FAMILY, &fresh)])? {
                bulk_changed = true;
                on_bulk_ready();
            }
            // Recorded only now the vault is stored (see `VaultLogin`). A
            // patch keeps the login it ran in; a full read takes the index's.
            let mut seen = store.vault_session.lock().unwrap_or_else(|p| p.into_inner());
            match index {
                Some(index) => {
                    seen.insert(
                        account_id.clone(),
                        VaultLogin { session: index.session, ticket: index.ticket },
                    );
                }
                None => {
                    seen.remove(&account_id);
                }
            }
            drop(seen);
            fresh
        }
    };
    let t_bulk = t_start.elapsed();

    // (hero id, type id, wears any gear) — the gear flag decides how the
    // oracle call is shaped (see capture_oracle).
    let champion_rows: Vec<(i64, i64, bool)> = champions
        .get("champions")
        .and_then(Value::as_array)
        .map(|rows| {
            rows.iter()
                .filter_map(|r| {
                    let id = r.get("id").and_then(Value::as_i64)?;
                    let type_id = r.get("typeId").and_then(Value::as_i64)?;
                    let has_gear = r
                        .get("artifacts")
                        .and_then(Value::as_object)
                        .is_some_and(|m| m.values().any(|v| v.as_i64().unwrap_or(0) > 0));
                    (id > 0 && type_id > 0).then_some((id, type_id, has_gear))
                })
                .collect()
        })
        .unwrap_or_default();
    // The same rows keyed by hero id — the incremental pass digests these
    // (`capture_inputs`). Everything the oracle sheets depend on (level,
    // rank, ascension, awakening, masteries, relic, the ids she wears) is a
    // field of this row; the CONTENT of what she wears is digested from the
    // vault beside it.
    //
    // The masteries were NOT, once (Rhaia the
    // Mourned, 15 masteries in game, an empty list in the app — her capture
    // was taken while she had none, and every sync since found her row
    // byte-identical and skipped her). `/champions` now carries the learned
    // id list, so a respec moves the row and the reuse below re-captures by
    // itself. A plugin older than that emits no `masteries` key; those rows
    // simply keep the previous behaviour rather than thrashing every sync.
    let live_rows: HashMap<i64, &Value> = champions
        .get("champions")
        .and_then(Value::as_array)
        .map(|rows| {
            rows.iter().filter_map(|r| Some((r.get("id").and_then(Value::as_i64)?, r))).collect()
        })
        .unwrap_or_default();

    let t_league = std::time::Instant::now();
    let (league_name, league_value) = arena_league(link).await;
    // Same schedule, same cost class: ~15 probes of account-wide state.
    let area_levels = observatory_levels(link).await;
    let t_league = t_league.elapsed();

    // What the last sync stored, for the incremental pass: each champion's
    // sheets and the stamp naming what they were computed from. She is
    // reusable when her live inputs (`capture_inputs`: the row, the content
    // of her worn pieces) digest to what her tag names AND the arena
    // league is unchanged — the league feeds the arena bonus into every
    // captured sheet, so a promotion invalidates all of them. A stamp naming
    // no inputs (an older build's) reads as "ask again".
    let prev = read_prev_capture(store, &account_id);
    let league_same = prev.league.as_deref() == Some(league_name.as_str());
    let pieces = pieces_by_id(&artifacts);
    let inputs: HashMap<i64, CaptureInputs> =
        live_rows.iter().map(|(id, row)| (*id, capture_inputs(row, &pieces))).collect();
    let reused: HashMap<i64, &Value> = champion_rows
        .iter()
        .filter_map(|(id, ..)| {
            let key = id.to_string();
            let sheets = reusable_sheets(
                prev.tags.get(&key),
                prev.heroes.get(&key),
                inputs.get(id)?,
                league_same,
            )?;
            Some((*id, sheets))
        })
        .collect();

    // Only champions that actually need a capture drive the pre-sweeps below
    // — on a quiet re-sync that is a handful of heroes instead of the whole
    // roster, so the relic/mastery probe batches and the academy Create
    // calls collapse with the capture loop itself.
    let to_capture: Vec<(i64, i64, bool)> =
        champion_rows.iter().filter(|(id, ..)| !reused.contains_key(id)).copied().collect();

    let t_sweeps = std::time::Instant::now();
    // Which heroes own relics — one chunked key-probe sweep instead of a
    // failed calculator call per relic-less hero (most of a big roster).
    let so = &surface().stat_oracle;
    let mut relic_owners: HashSet<i64> = HashSet::new();
    for chunk in to_capture.chunks(60) {
        let joined = chunk
            .iter()
            .map(|(id, ..)| format!("{}.#{}", so.paths.relics_by_hero_id, id))
            .collect::<Vec<_>>()
            .join(",");
        if let Ok(probes) = link.probe_many(&joined).await {
            for (id, ..) in chunk {
                let key = format!("{}.#{}", so.paths.relics_by_hero_id, id);
                if probes.get(&key).is_some_and(|p| p.resolved) {
                    relic_owners.insert(*id);
                }
            }
        }
    }
    // Which heroes have learned masteries — same chunked sweep. Unlike the
    // relic dictionary probe (missing key = unresolved), MasteryData is a
    // MEMBER that RESOLVES with a null value until the hero has any — the
    // "has masteries" signal is a NON-NULL probe value (verified live;
    // the wrong gate flooded the log with expected /inspect
    // rejections).
    let mastery_path =
        |id: i64| format!("{}.#{}.{}", paths.hero_by_id, id, paths.hero_mastery_field);
    let probe_non_null =
        |p: &gamelink::Probe| p.resolved && p.value.as_ref().is_some_and(|v| !v.is_null());
    let mut mastery_owners: HashSet<i64> = HashSet::new();
    for chunk in to_capture.chunks(60) {
        let joined = chunk.iter().map(|(id, ..)| mastery_path(*id)).collect::<Vec<_>>().join(",");
        if let Ok(probes) = link.probe_many(&joined).await {
            for (id, ..) in chunk {
                if probes.get(&mastery_path(*id)).is_some_and(probe_non_null) {
                    mastery_owners.insert(*id);
                }
            }
        }
    }
    // Guardians are account-level; heroes still degrade individually if the
    // setup factory returns null mid-sync (see capture_oracle's ladder).
    let academy_ok = !to_capture.is_empty()
        && link
            .probe_many(&so.paths.academy_guardians)
            .await
            .ok()
            .is_some_and(|m| m.get(&so.paths.academy_guardians).is_some_and(|p| p.resolved));
    // Which FACTIONS actually yield an academy setup: Create returns null
    // for a faction without active guardians, and SlotsByFraction carries
    // ALL 16 faction keys regardless (verified live), so presence
    // probing can't tell — instead ONE quiet Create per distinct faction
    // (via a representative hero) replaces a rejected-then-degraded
    // calculator attempt per hero of that faction (the "nested Create
    // returned null" warn flood).
    let mut academy_factions: HashMap<i64, bool> = HashMap::new();
    if academy_ok {
        let mut representative: HashMap<i64, i64> = HashMap::new();
        for (id, type_id, _) in &to_capture {
            let faction = hero_faction_value(*type_id);
            if faction != 0 {
                representative.entry(faction).or_insert(*id);
            }
        }
        for (faction, hero_id) in representative {
            let guardians = format!("p:{}", so.paths.academy_guardians);
            let hero_type = format!("p:{}.#{}.{}", paths.hero_by_id, hero_id, so.hero_type_field);
            let ok = matches!(
                link.call_static_args_quiet(
                    &so.academy_setup_type,
                    &so.academy_setup_factory,
                    &[&guardians, &hero_type],
                )
                .await,
                Ok(v) if v.get("ok").and_then(Value::as_bool) == Some(true)
                    && v.get("returned").is_some_and(|r| !r.is_null())
            );
            academy_factions.insert(faction, ok);
        }
    }

    // Capture every champion's oracle sheets, so the app never needs a click
    // to know a champion's stats (~13 ms per champion — measured:
    // a 1,597-champion account sweeps in ~21 s). Sequential by design: the
    // calls run inside the game's own calculators and a flood destabilizes
    // the client. Progress is pushed to the UI.
    //
    // Champions whose row and worn gear are unchanged keep their stored
    // sheets (see `reusable_sheets`) — that is what turns a re-sync after
    // gearing one champion into one capture instead of a full sweep.
    let t_sweeps = t_sweeps.elapsed();
    let t_capture = std::time::Instant::now();
    let mut heroes = serde_json::Map::new();
    let mut oracle_ok = 0usize;
    let mut oracle_failed = 0usize;
    let mut oracle_reused = 0usize;
    let total = champion_rows.len();
    let told = to_capture.len() >= CAPTURES_WORTH_A_BAR;
    // A walk that expected no captures filled the bar: it starts over.
    let stats_from = if vault_share < 1.0 { vault_share } else { 0.0 };
    let mut asked = 0usize;
    for (hero_id, type_id, has_gear) in &champion_rows {
        if let Some(sheets) = reused.get(hero_id) {
            heroes.insert(hero_id.to_string(), (*sheets).clone());
            oracle_reused += 1;
            oracle_ok += 1;
            continue;
        }
        // Unknown faction (not in the corpus) keeps the academy arg — the
        // quiet ladder still degrades that one hero if Create nulls.
        let academy_hero = academy_ok
            && academy_factions.get(&hero_faction_value(*type_id)).copied().unwrap_or(true);
        let cap = capture_oracle_forms(
            link,
            *hero_id,
            *type_id,
            league_value,
            *has_gear,
            relic_owners.contains(hero_id),
            academy_hero,
            mastery_owners.contains(hero_id),
        )
        .await;
        // Judged on the SERIALIZED sheet, through the one predicate the skip
        // gate tags on and `reusable` reuses on (`capture_is_complete`) —
        // so the report's count, what gets stamped and what a later sync
        // reuses are three readings of one answer, never three predicates
        // that can drift apart.
        let cap_value = serde_json::to_value(&cap).unwrap_or(Value::Null);
        if capture_is_complete(&cap_value) {
            oracle_ok += 1;
        } else {
            oracle_failed += 1;
            if let Some(e) = &cap.error {
                log::debug!("oracle capture hero {hero_id}: {e}");
            }
        }
        heroes.insert(hero_id.to_string(), cap_value);
        asked += 1;
        // Cheap enough to report often, rare enough not to spam the webview.
        if told && (asked.is_multiple_of(10) || asked == to_capture.len()) {
            let of = to_capture.len();
            on_progress(SyncProgress::new(SyncPhase::Stats, asked, of, stats_from, 1.0));
        }
    }
    let t_capture = t_capture.elapsed();
    // Every hero above now answers for THIS revision, THIS league and the
    // inputs she was digested at, so tag them all — the optimizer's
    // per-champion capture reads these and asks the game nothing on a
    // champion the sync already answered for. Without this the first pick of
    // each champion after a sync would re-do the ~9 round-trips the sweep
    // just paid for.
    //
    // Reused sheets are stamped too, and correctly: `reusable_sheets` hands
    // them back only when the champion's row and worn pieces digest to what
    // her tag names, which is a STRONGER statement than the fingerprint
    // makes (her own state and gear, not the account-wide counters). What
    // they keep is the time the game was actually asked — see `stamp_time`.
    //
    // A capture that FAILED is not stamped — see `capture_is_complete`. The
    // sweep stores the empty sheet either way (the report counts it, and the
    // error is worth keeping), but tagging it would tell the skip gate the
    // game had answered, and every later pick would return that emptiness
    // instead of retrying. Unstamped it simply re-captures, exactly as
    // `reusable_sheets` already refuses to reuse one.
    let capture_stamp_ms = now_ms();
    let hero_tags: serde_json::Map<String, Value> = champion_rows
        .iter()
        .filter(|(hero_id, ..)| heroes.get(&hero_id.to_string()).is_some_and(capture_is_complete))
        .map(|(hero_id, type_id, _)| {
            let key = hero_id.to_string();
            let at_ms =
                stamp_time(prev.tags.get(&key), reused.contains_key(hero_id), capture_stamp_ms);
            let fp = capture_fingerprint(revision.as_ref(), league_value, *type_id);
            (key, capture_stamp(fp, inputs.get(hero_id), at_ms))
        })
        .collect();
    let bonuses = json!({
        "league": league_name,
        "areaBonusLevels": area_levels,
        "heroes": Value::Object(heroes),
        CAPTURE_FP_KEY: Value::Object(hero_tags),
    });

    let t_write = std::time::Instant::now();
    let now = now_ms();
    // The revision lands with the FINAL write, never the early one: it marks
    // "this account is fully captured at this revision", so storing it before
    // the stat sweep would let the next sync skip work that never ran. The
    // vault and roster already landed in the early writes above.
    let mut families: Vec<(&str, &Value)> = vec![(BONUSES_FAMILY, &bonuses)];
    // The revision doubles as the vault cache's stamp: it carries the reader
    // version alongside the game's own counters, so a reader upgrade expires
    // the stored pieces exactly like a gear change does.
    let stamped_revision = revision.as_ref().map(|rev| {
        let mut v = rev.clone();
        if let Some(obj) = v.as_object_mut() {
            obj.insert(VAULT_READER_KEY.into(), Value::from(VAULT_READER_VERSION));
        }
        v
    });
    if let Some(rev) = &stamped_revision {
        families.push((REVISION_FAMILY, rev));
    }
    let changed = write_snapshots(store, &account_id, label.as_deref(), &families)? || bulk_changed;
    let t_write = t_write.elapsed();
    log::info!(
        "store sync phases: bulk reads {:?}{} · league {:?} · sweeps {:?} · capture {:?} ({} captured, {} reused) · db write {:?}",
        t_bulk,
        if vault_reused {
            " (roster only — vault unchanged)".to_string()
        } else if vault_patched {
            " (vault patched from changed pieces)".to_string()
        } else {
            whole_read.map(|w| format!(" (whole vault: {w})")).unwrap_or_default()
        },
        t_league,
        t_sweeps,
        t_capture,
        total - oracle_reused,
        oracle_reused,
        t_write,
    );

    // NO art-bundle warm-up here anymore: the sync
    // used to open the Champions screen to load the artifact-art/mastery
    // atlases, but its "already warmed" gate (a mastery sprite in the disk
    // icon index) never closed on its own — the warm-up loaded atlases
    // without fetching that sprite — so every app start visibly flipped the
    // live game to champion selection. A sync must not drive the game's
    // screen. Cold-atlas icon fallbacks remain the tracked F1c′ problem;
    // the fix direction there is a C#-side load-bundle-by-name helper, not
    // navigation.

    let report = SyncReport {
        // Filled by the `store_sync` COMMAND, which has the app handle this
        // shared implementation deliberately does not: `sync_account` is also
        // what the headless tools call, and they have no profile state.
        pruned: None,
        artifacts: artifacts.get("artifacts").and_then(Value::as_array).map(Vec::len).unwrap_or(0),
        champions: champion_rows.len(),
        oracle_ok,
        oracle_failed,
        oracle_reused,
        league: league_name_of(&bonuses),
        account_id,
        label,
        last_sync_ms: now,
        changed,
    };
    log::info!(
        "store sync: account {} — {} artifacts, {} champions, stats captured {}/{} ({} reused unchanged){}",
        report.account_id,
        report.artifacts,
        report.champions,
        report.oracle_ok,
        report.champions,
        report.oracle_reused,
        if report.changed { "" } else { " · store unchanged, UI not notified" },
    );
    Ok(report)
}

/// Fills and reconciles the usage record (`usage.rs`) after a finished sync.
fn usage_after_sync(app: &tauri::AppHandle, store: &Store, account_id: &str) {
    use tauri::Manager;
    let keep_days = app
        .try_state::<crate::ConfigState>()
        .map(|c| c.config.lock().unwrap().recorder.usage_keep_days)
        .unwrap_or(appconfig::DEFAULT_USAGE_KEEP_DAYS);
    let archive = app.try_state::<crate::FightArchive>().and_then(|a| a.0.lock().unwrap().clone());
    crate::usage::after_sync(store, account_id, archive.as_deref(), now_ms() as u64, keep_days);
}

/// Reconciles a restored profile against a freshly-read vault, ONCE.
///
/// Called only from the tail of a sync that completed. Returns `None` when
/// there is nothing owed — which is every sync except the first one after a
/// restore, so the common path costs one lock and a set lookup. The vault and
/// roster are loaded only past that check: parsing them is the expensive part.
fn prune_after_sync(
    app: &tauri::AppHandle,
    store: &Store,
    account_id: &str,
) -> Option<crate::profile::PruneReport> {
    use tauri::Manager;
    let state = app.try_state::<crate::profile::ProfileState>()?;
    // Drain first: whether the prune runs or refuses, the debt is settled.
    // Leaving it would re-ask on every sync, and a refusal that repeats
    // forever is just noise.
    if !state.awaiting_prune.lock().unwrap().remove(account_id) {
        return None;
    }
    let artifacts = &store.family_value(account_id, VAULT_FAMILY);
    let champions = &store.family_value(account_id, ROSTER_FAMILY);

    let ids = crate::usage::ids_of(artifacts, VAULT_FAMILY);
    let champion_ids = crate::usage::ids_of(champions, ROSTER_FAMILY);

    // The undo, written BEFORE anything is deleted: the cleanup prunes without
    // asking and without a ceiling, so this snapshot is the whole recovery
    // path ("users can restore an older backup"). It
    // is exempt from thinning, so it stays available long after the fact.
    let snapshot = crate::profile::snapshot_before_prune(app);

    let report = crate::profile::prune_stale(store, account_id, &ids, &champion_ids);
    if report.refused {
        // The KEY and its values, not prose: a log is read by whoever is
        // debugging, in whatever language the catalog happens to be in.
        log::warn!("profile: cleanup skipped for {account_id} — {:?}", report.detail);
    } else if report.gear_tags > 0 || report.champion_tags > 0 {
        log::info!(
            "profile: cleaned {} gear and {} champion tag(s) pointing at nothing this account holds{}",
            report.gear_tags,
            report.champion_tags,
            match &snapshot {
                Some(p) => format!(" · undo: {p}"),
                None => String::new(),
            }
        );
    }
    Some(report)
}

/// Captures (or refreshes) ONE champion's oracle sheets just-in-time and
/// merges them into the LIVE account's bonuses snapshot. The optimizer calls
/// this automatically when a champion is selected with the bridge online, so
/// stat context stays current without a full account sweep. Read-only
/// against the game.
///
/// **Asks the game only when the answer could have changed.** The capture is
/// ~9 sequential bridge round-trips (~14 for a Mythical) and each one waits
/// for a Unity frame, so re-running it on every pick made switching champions
/// — or picking the same one twice — cost seconds for sheets that were
/// already correct. [`capture_fingerprint`] states what the sheets depend on;
/// an unchanged fingerprint returns the stored ones and touches the bridge
/// exactly once (the revision probe, which is a single batched `/probe-many`).
///
/// `force` skips the gate — the user asking for a refresh outranks any
/// fingerprint, which is what makes the blind spot (an in-place mastery edit,
/// invisible to every counter the game exposes) recoverable on demand rather
/// than only when [`CAPTURE_MAX_AGE_MS`] expires.
#[tauri::command]
pub async fn store_capture_hero(
    link: State<'_, GameLink>,
    store: State<'_, Store>,
    hero_id: i64,
    type_id: i64,
    force: Option<bool>,
) -> Result<Value, String> {
    // The account on screen when the game cannot name its own: the sheets
    // belong to the champion the user is looking at, never to a placeholder.
    let live = live_account_id(&link).await;
    let Some(account_id) = live.or_else(|| store.most_recent_account()) else {
        return Err(err_msg(app_messages::OPT_NO_ACCOUNT));
    };

    // The change probe FIRST, and once: it is the sync's own batched
    // `/probe-many` (~27 ms for the lot), and everything below either skips on
    // it or tags the capture with it.
    let revision = read_revision(&link).await;
    let (league_name, league_value) = arena_league(&link).await;
    let fingerprint = capture_fingerprint(revision.as_ref(), league_value, type_id);

    // Nothing that feeds this champion's sheets has moved since they were
    // captured — hand back what is stored and leave the game alone. An
    // unreadable probe (`revision` is None → null counters) can never match a
    // stored fingerprint taken from a readable one, so a closed or stuttering
    // bridge falls through to the capture and its own error handling, never
    // to a false skip.
    // Her stored row: the digest her tag must name (see `capture_inputs`)
    // and the gear flag that shapes the oracle call. The stored row is at
    // most one poll behind the game, and a stamp naming an older row than it
    // is a stale answer — the level, rank or respec that moved the row is
    // exactly what no counter in the fingerprint can see. Read ONCE and
    // lazily: the roster family is a parse of every row, and a tag that is
    // stale or taken at another fingerprint is refused before the row is
    // needed — the reuse path stays the one cheap probe.
    // (A plain memo, not a `OnceCell`: this future crosses threads.)
    let read_stored_row = || {
        store
            .family_value(&account_id, ROSTER_FAMILY)
            .get("champions")
            .and_then(Value::as_array)
            .and_then(|rows| {
                rows.iter().find(|r| r.get("id").and_then(Value::as_i64) == Some(hero_id)).cloned()
            })
    };
    let mut stored_row: Option<Option<Value>> = None;

    if !force.unwrap_or(false) {
        if let Some(stamped) = read_stamped_capture(&store, &account_id, hero_id) {
            let now = now_ms();
            let row_key = if stamp_current(&stamped, &fingerprint, now) {
                stored_row.get_or_insert_with(read_stored_row).as_ref().map(row_digest)
            } else {
                None
            };
            if stamp_answers(&stamped, &fingerprint, row_key.as_deref(), now) {
                log::debug!(
                    "capture hero {hero_id}: unchanged (fingerprint {fingerprint}) — reusing stored sheets",
                );
                // The sheets came out of the SAME read as the fingerprint, so
                // they cannot describe a different snapshot generation.
                return Ok(stamped.sheets);
            }
        }
    }
    let stored_row = stored_row.unwrap_or_else(read_stored_row);
    let has_gear = stored_row
        .as_ref()
        .and_then(|row| row.get("artifacts"))
        .and_then(Value::as_object)
        .map(|m| m.values().any(|v| v.as_i64().unwrap_or(0) > 0))
        .unwrap_or(true);
    // Same relic/guardian/mastery presence probes as the full sync, for one
    // hero.
    let so = &surface().stat_oracle;
    let paths = &surface().paths;
    let relic_path = format!("{}.#{}", so.paths.relics_by_hero_id, hero_id);
    let mastery_path = format!("{}.#{}.{}", paths.hero_by_id, hero_id, paths.hero_mastery_field);
    let feature_probes = link
        .probe_many(&format!("{},{},{}", relic_path, so.paths.academy_guardians, mastery_path))
        .await
        .unwrap_or_default();
    let has_relic = feature_probes.get(&relic_path).is_some_and(|p| p.resolved);
    let academy_ok = feature_probes.get(&so.paths.academy_guardians).is_some_and(|p| p.resolved);
    // MasteryData resolves with a NULL value until learned — see store_sync.
    let has_masteries = feature_probes
        .get(&mastery_path)
        .is_some_and(|p| p.resolved && p.value.as_ref().is_some_and(|v| !v.is_null()));
    let cap = capture_oracle_forms(
        &link,
        hero_id,
        type_id,
        league_value,
        has_gear,
        has_relic,
        academy_ok,
        has_masteries,
    )
    .await;
    let cap_value = serde_json::to_value(&cap).map_err(appconfig::internal)?;
    // What the sheets answer for (see `capture_inputs`). The vault (~5 MB of
    // JSON) is read only here, once a capture actually ran and needs
    // tagging — the skip path above stays the one cheap probe. Digested
    // from the STORED row and vault while the sheets came from the live
    // game: at worst one poll apart, and the sweep then simply asks once
    // more rather than reusing what it cannot vouch for.
    let inputs = match (&stored_row, capture_is_complete(&cap_value)) {
        (Some(row), true) => {
            let vault = store.family_value(&account_id, VAULT_FAMILY);
            Some(capture_inputs(row, &pieces_by_id(&vault)))
        }
        _ => None,
    };

    let now = now_ms();
    {
        let conn = store.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO accounts (account_id, last_sync_ms) VALUES (?1, ?2)
             ON CONFLICT(account_id) DO NOTHING",
            rusqlite::params![account_id, now],
        )
        .map_err(appconfig::internal)?;
        let mut root = conn
            .query_row(
                "SELECT json FROM snapshots WHERE account_id = ?1 AND family = ?2",
                rusqlite::params![&account_id, BONUSES_FAMILY],
                |r| r.get::<_, String>(0),
            )
            .ok()
            .and_then(|s| serde_json::from_str::<Value>(&s).ok())
            .and_then(|v| v.as_object().cloned())
            .unwrap_or_default();
        root.insert("league".into(), json!(league_name));
        let heroes = root.entry("heroes".to_string()).or_insert_with(|| json!({}));
        if let Some(map) = heroes.as_object_mut() {
            map.insert(hero_id.to_string(), cap_value.clone());
        }
        // The fingerprint rides WITH the sheets, in the same write: it is a
        // claim about the sheets beside it, so it must never be able to
        // outlive them or land without them.
        //
        // …and only when there ARE sheets. A failed capture is stored (its
        // error is worth keeping) but never stamped: tagging it would pin the
        // emptiness for the whole `CAPTURE_MAX_AGE_MS` window, and the next
        // pick must retry instead. Any stale tag goes with it, or the skip
        // gate would keep answering from a fingerprint older than this write.
        let tags = root.entry(CAPTURE_FP_KEY.to_string()).or_insert_with(|| json!({}));
        if let Some(map) = tags.as_object_mut() {
            if capture_is_complete(&cap_value) {
                map.insert(hero_id.to_string(), capture_stamp(fingerprint, inputs.as_ref(), now));
            } else {
                map.remove(&hero_id.to_string());
            }
        }
        conn.execute(
            "INSERT INTO snapshots (account_id, family, json, updated_ms) VALUES (?1, 'bonuses', ?2, ?3)
             ON CONFLICT(account_id, family) DO UPDATE SET json = ?2, updated_ms = ?3",
            rusqlite::params![account_id, Value::Object(root).to_string(), now],
        )
        .map_err(appconfig::internal)?;
    }
    Ok(cap_value)
}

fn league_name_of(bonuses: &Value) -> String {
    bonuses.get("league").and_then(Value::as_str).unwrap_or_default().to_string()
}

// ---------------------------------------------------------------------------
// reads & writes (store only — no bridge)
// ---------------------------------------------------------------------------

#[derive(Debug, Serialize)]
pub struct AccountRow {
    pub account_id: String,
    pub label: Option<String>,
    pub last_sync_ms: i64,
}

/// One row of the account list: who, when last synced, and how much the
/// store holds for it — the header's sync chip shows the counts.
#[derive(Debug, Serialize)]
pub struct AccountListRow {
    pub account_id: String,
    pub label: Option<String>,
    pub last_sync_ms: i64,
    pub artifacts: i64,
    pub champions: i64,
    /// When the account came in from an account file; 0 for the user's own.
    pub imported_ms: i64,
}

/// SQL for the length of a snapshot's own array — the family's key holds it
/// (`{ "artifacts": [ … ] }`), `family` being the SQL that names the family —
/// and 0 for anything else (absent, not an array, unparseable). SQLite reads
/// the stored text in place, so no JSON crosses into Rust to be counted.
fn family_len_sql(json: &str, family: &str) -> String {
    format!(
        "CASE json_type({json}, '$.\"' || {family} || '\"') WHEN 'array'
             THEN json_array_length({json}, '$.\"' || {family} || '\"') ELSE 0 END"
    )
}

/// All known accounts, the user's own first, most recently synced first.
///
/// The counts come from SQLite reading the stored text in place, as
/// `stored_report` does: ~13 ms for two big accounts, against several MB of
/// parsing per call if the JSON crossed into Rust.
///
/// Off the main thread, on `store_get`'s pattern: a synchronous command runs
/// there, and waiting on the store's connection while a sync writes the
/// vault stalled every other call and the window with it.
#[tauri::command]
pub async fn store_accounts(app: tauri::AppHandle) -> Result<Vec<AccountListRow>, String> {
    tauri::async_runtime::spawn_blocking(move || account_list(&app.state::<Store>()))
        .await
        .map_err(appconfig::internal)?
}

fn account_list(store: &Store) -> Result<Vec<AccountListRow>, String> {
    let conn = store.conn.lock().unwrap();
    let mut stmt = conn
        .prepare(&format!(
            "SELECT a.account_id, COALESCE(a.given_name, a.label), a.last_sync_ms,
                    COALESCE((SELECT {} FROM snapshots s
                      WHERE s.account_id = a.account_id AND s.family = ?1), 0),
                    COALESCE((SELECT {} FROM snapshots s
                      WHERE s.account_id = a.account_id AND s.family = ?2), 0),
                    a.imported_ms
             FROM accounts a ORDER BY a.imported_ms > 0, a.last_sync_ms DESC",
            family_len_sql("s.json", "?1"),
            family_len_sql("s.json", "?2"),
        ))
        .map_err(appconfig::internal)?;
    let rows = stmt
        .query_map(rusqlite::params![VAULT_FAMILY, ROSTER_FAMILY], |r| {
            Ok(AccountListRow {
                account_id: r.get(0)?,
                label: r.get(1)?,
                last_sync_ms: r.get(2)?,
                artifacts: r.get(3)?,
                champions: r.get(4)?,
                imported_ms: r.get(5)?,
            })
        })
        .map_err(appconfig::internal)?
        .collect::<Result<Vec<_>, _>>()
        .map_err(appconfig::internal)?;
    Ok(rows)
}

/// The `familyMs` tags a caller already holds a decode for — see `store_get`.
/// A family absent here (or stamped differently) is sent in full.
#[derive(Debug, Default, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownFamilies {
    #[serde(default)]
    pub account_id: Option<String>,
    #[serde(default)]
    pub artifacts: Option<i64>,
    #[serde(default)]
    pub champions: Option<i64>,
    #[serde(default)]
    pub bonuses: Option<i64>,
}

/// The full store content for one account (`None` → the most recently synced
/// account). Null when the store has no account yet.
///
/// `known` lets a caller that already holds a decode say so: pass the
/// `familyMs` tags it has, and any HEAVY family whose tag still matches is
/// answered with the marker `{"unchanged": true}` instead of its content. The
/// vault alone is most of a 25 MB dump on a full account, and re-sending it on
/// every page mount cost a serialize, an IPC hop and a `JSON.parse` before the
/// frontend's own memo could even look at its (unchanged) key. The tags are
/// already the memo's cache key, so "unchanged" is exactly the question the
/// caller was about to ask itself.
///
/// The light families (builds, settings, presets, runs, ui, tags) are always
/// sent whole: they are small, and several have no tag to compare against.
///
/// Off the IPC thread, on `damage_estimates`' pattern: a miss reads and ships
/// most of the account, and a sync command would hold the one
/// synchronous-command thread for the whole read — stalling every other store
/// command (and a second page's `storeGet`) behind it.
#[tauri::command]
pub async fn store_get(
    app: tauri::AppHandle,
    account_id: Option<String>,
    known: Option<KnownFamilies>,
) -> Result<Option<StoreDumpOut>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<Store>();
        store_get_from(&store, account_id, known)
    })
    .await
    .map_err(appconfig::internal)?
}

/// The dump `store_get` returns. A typed struct rather than `json!` so the
/// heavy families can pass through as `RawValue`: the stored JSON string is
/// embedded verbatim instead of being parsed into a multi-MB `Value` tree the
/// response would only print right back out.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreDumpOut {
    pub account_id: String,
    pub label: Option<String>,
    pub last_sync_ms: i64,
    pub artifacts: Box<RawValue>,
    pub champions: Box<RawValue>,
    pub bonuses: Box<RawValue>,
    pub tags: Box<RawValue>,
    /// What this app's own upgrade runs did (`src/gearStats.ts`).
    pub gear_stats: Box<RawValue>,
    /// The teams (`src/optimizer/model.ts` `Teams`, frontend-shaped).
    pub teams: Box<RawValue>,
    pub optimizer_queue: Box<RawValue>,
    pub family_ms: Value,
    pub builds: Vec<BuildOut>,
    pub settings: std::collections::BTreeMap<String, Box<RawValue>>,
    pub presets: Vec<PresetOut>,
    pub runs: std::collections::BTreeMap<String, Box<RawValue>>,
    pub ui: Box<RawValue>,
    /// The usage record (`usage.rs`).
    pub usage: Box<RawValue>,
}

/// One stored build as `store_get` ships it. The payload is the stored text
/// passed through as `RawValue`, like the heavy families — never parsed into
/// a `Value` only to be printed again.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildOut {
    pub id: String,
    pub champion_id: i64,
    pub name: String,
    pub locked: bool,
    pub build: Box<RawValue>,
    pub updated_ms: i64,
}

/// One named optimizer config as `store_get` ships it (see [`BuildOut`]).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PresetOut {
    pub id: String,
    pub name: String,
    pub champion_id: Option<i64>,
    pub preset: Box<RawValue>,
    pub updated_ms: i64,
}

/// A stored JSON cell, passed through; a corrupt one ships as `null`, as the
/// parse into `Value` used to.
fn raw_cell(s: String) -> Box<RawValue> {
    RawValue::from_string(s)
        .unwrap_or_else(|_| RawValue::from_string("null".into()).expect("null is JSON"))
}

/// The document each champion of an account has in `table` (`settings`,
/// `runs`), keyed by champion id.
fn by_champion(
    conn: &Connection,
    table: &'static str,
    account_id: &str,
) -> Result<std::collections::BTreeMap<String, Box<RawValue>>, String> {
    let mut stmt = conn
        .prepare(&format!("SELECT champion_id, json FROM {table} WHERE account_id = ?1"))
        .map_err(appconfig::internal)?;
    let rows = stmt
        .query_map([account_id], |r| Ok((r.get::<_, i64>(0)?.to_string(), raw_cell(r.get(1)?))))
        .map_err(appconfig::internal)?;
    rows.collect::<Result<_, _>>().map_err(appconfig::internal)
}

/// `store_get`'s body against a plain `&Store`, so the incremental-family
/// logic is reachable from a test without a Tauri `State`.
pub fn store_get_from(
    store: &Store,
    account_id: Option<String>,
    known: Option<KnownFamilies>,
) -> Result<Option<StoreDumpOut>, String> {
    let conn = store.conn.lock().unwrap();
    let account: Option<AccountRow> = match account_id {
        Some(id) => conn
            .query_row(
                "SELECT account_id, COALESCE(given_name, label), last_sync_ms FROM accounts WHERE account_id = ?1",
                [&id],
                |r| {
                    Ok(AccountRow {
                        account_id: r.get(0)?,
                        label: r.get(1)?,
                        last_sync_ms: r.get(2)?,
                    })
                },
            )
            .ok(),
        None => conn
            .query_row(
                "SELECT account_id, COALESCE(given_name, label), last_sync_ms FROM accounts ORDER BY imported_ms > 0, last_sync_ms DESC LIMIT 1",
                [],
                |r| {
                    Ok(AccountRow {
                        account_id: r.get(0)?,
                        label: r.get(1)?,
                        last_sync_ms: r.get(2)?,
                    })
                },
            )
            .ok(),
    };
    let Some(account) = account else {
        return Ok(None);
    };

    // The stored string IS the payload: `RawValue` embeds it verbatim, so a
    // family costs one validation scan instead of a DOM build plus re-print.
    // A missing or corrupt row degrades to `null`, as the parse used to.
    let raw_null = || RawValue::from_string("null".into()).expect("null is JSON");
    let family = |name: &str| -> Box<RawValue> {
        conn.query_row(
            "SELECT json FROM snapshots WHERE account_id = ?1 AND family = ?2",
            [&account.account_id, &name.to_string()],
            |r| r.get::<_, String>(0),
        )
        .ok()
        .and_then(|s| RawValue::from_string(s).ok())
        .unwrap_or_else(raw_null)
    };

    // When each family's content last CHANGED. The dump is rebuilt on every
    // `storeGet`, so nothing in it has stable identity for the frontend to
    // memoize on — these tags are the cheap substitute, letting the decode
    // reuse the previous vault/roster/sheet results when only, say, `runs`
    // changed. This is a content tag, not a write tag: `write_snapshots`
    // skips identical families entirely, so a tag moves only when that
    // family's JSON actually differs.
    //
    // Reads the same row as `Store::family_tag` but through the connection
    // this dump already holds: taking the store's lock again here would
    // deadlock against it.
    let family_ms = |name: &str| -> i64 {
        conn.query_row(
            "SELECT updated_ms FROM snapshots WHERE account_id = ?1 AND family = ?2",
            [&account.account_id, &name.to_string()],
            |r| r.get::<_, i64>(0),
        )
        .unwrap_or(0)
    };

    let builds: Vec<BuildOut> = {
        let mut stmt = conn
            .prepare(
                "SELECT id, champion_id, name, locked, json, updated_ms FROM builds
                 WHERE account_id = ?1 ORDER BY updated_ms DESC",
            )
            .map_err(appconfig::internal)?;
        let collected = stmt
            .query_map([&account.account_id], |r| {
                Ok(BuildOut {
                    id: r.get(0)?,
                    champion_id: r.get(1)?,
                    name: r.get(2)?,
                    locked: r.get::<_, i64>(3)? != 0,
                    build: raw_cell(r.get(4)?),
                    updated_ms: r.get(5)?,
                })
            })
            .map_err(appconfig::internal)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(appconfig::internal)?;
        collected
    };

    let settings = by_champion(&conn, "settings", &account.account_id)?;

    // Named optimizer configs (settings, plus a saved run's results where the
    // user kept them) — account-wide, newest first.
    let presets: Vec<PresetOut> = {
        let mut stmt = conn
            .prepare(
                "SELECT id, name, champion_id, json, updated_ms FROM presets
                 WHERE account_id = ?1 ORDER BY updated_ms DESC",
            )
            .map_err(appconfig::internal)?;
        let collected = stmt
            .query_map([&account.account_id], |r| {
                Ok(PresetOut {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    champion_id: r.get(2)?,
                    preset: raw_cell(r.get(3)?),
                    updated_ms: r.get(4)?,
                })
            })
            .map_err(appconfig::internal)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(appconfig::internal)?;
        collected
    };

    // Each champion's last finished run, keyed by champion id like `settings`.
    let runs = by_champion(&conn, "runs", &account.account_id)?;

    // A heavy family the caller already holds: answer the marker, not the
    // content. Only for THIS account — tags from the one the user just
    // switched away from say nothing about this one, and a tag that happened
    // to collide would otherwise blank the vault.
    let known = known.unwrap_or_default();
    let same_account = known.account_id.as_deref().is_some_and(|id| id == account.account_id);
    // Read each heavy family's tag ONCE: both the `unchanged` decision and
    // the `familyMs` the caller memoizes on ask the same question of the same
    // row, and querying it twice per family is three needless round-trips on
    // a call that runs on every page mount.
    let vault_ms = family_ms(VAULT_FAMILY);
    let roster_ms = family_ms(ROSTER_FAMILY);
    let bonuses_ms = family_ms(BONUSES_FAMILY);
    let heavy = |name: &str, tag: i64, held: Option<i64>| -> Box<RawValue> {
        match held {
            Some(ms) if same_account && ms != 0 && ms == tag => {
                RawValue::from_string(r#"{"unchanged":true}"#.into()).expect("marker is JSON")
            }
            _ => family(name),
        }
    };

    Ok(Some(StoreDumpOut {
        artifacts: heavy(VAULT_FAMILY, vault_ms, known.artifacts),
        champions: heavy(ROSTER_FAMILY, roster_ms, known.champions),
        bonuses: heavy(BONUSES_FAMILY, bonuses_ms, known.bonuses),
        tags: family(TAGS_FAMILY),
        gear_stats: family(GEAR_STATS_FAMILY),
        teams: family(TEAMS_FAMILY),
        optimizer_queue: family(OPTIMIZER_QUEUE_FAMILY),
        // Per-family write tags — the decode memo's cache key (see above).
        family_ms: json!({
            "artifacts": vault_ms,
            "champions": roster_ms,
            "bonuses": bonuses_ms,
        }),
        ui: family(OPTIMIZER_UI_FAMILY),
        usage: family(USAGE_FAMILY),
        account_id: account.account_id,
        label: account.label,
        last_sync_ms: account.last_sync_ms,
        builds,
        settings,
        presets,
        runs,
    }))
}

/// Saves (or overwrites) a build for a champion. `locked` marks it as the
/// champion's target build (never-sell guard + team mode read these later).
#[tauri::command]
pub fn store_save_build(
    store: State<'_, Store>,
    account_id: String,
    id: String,
    champion_id: i64,
    name: String,
    locked: bool,
    build: Value,
) -> Result<(), String> {
    store.authored_write(|| {
        let conn = store.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO builds (account_id, id, champion_id, name, locked, json, updated_ms)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(account_id, id) DO UPDATE SET
               champion_id = ?3, name = ?4, locked = ?5, json = ?6, updated_ms = ?7
             WHERE builds.champion_id IS NOT excluded.champion_id
                OR builds.name IS NOT excluded.name
                OR builds.locked IS NOT excluded.locked
                OR builds.json IS NOT excluded.json",
            rusqlite::params![
                account_id,
                id,
                champion_id,
                name,
                locked,
                build.to_string(),
                now_ms()
            ],
        )
        .map_err(appconfig::internal)?;
        unbury(&conn, &account_id, Tombstone::Build, &id)
    })
}

/// Forgets a stored account — see `Store::delete_account`. An authored write:
/// the bundle on the shared folder is rewritten without the account.
#[tauri::command]
pub fn store_delete_account(
    app: tauri::AppHandle,
    store: State<'_, Store>,
    account_id: String,
) -> Result<(), String> {
    store.authored_write(|| store.delete_account(&account_id))?;
    crate::accountfile::forget_files(&app, &account_id);
    Ok(())
}

#[tauri::command]
pub fn store_delete_build(
    store: State<'_, Store>,
    account_id: String,
    id: String,
) -> Result<(), String> {
    store.authored_write(|| {
        let conn = store.conn.lock().unwrap();
        let n = conn
            .execute("DELETE FROM builds WHERE account_id = ?1 AND id = ?2", [&account_id, &id])
            .map_err(appconfig::internal)?;
        // Only a row that WAS here is buried (see `drop_preset`).
        if n > 0 {
            bury(&conn, &account_id, Tombstone::Build, &id)?;
        }
        Ok(())
    })
}

/// Persists the account's tags (the app-own champion + gear tags; the
/// optimizer's pool filter reads the champion side — opaque JSON,
/// frontend-owned).
#[tauri::command]
pub fn store_save_tags(
    store: State<'_, Store>,
    account_id: String,
    tags: Value,
) -> Result<(), String> {
    store.authored_write(|| store.save_tags(&account_id, &tags))
}

/// Persists the account's gear statistics — the record of what this app's own
/// upgrade runs spent and where the milestone rolls landed. Opaque JSON,
/// frontend-owned (`src/gearStats.ts` owns the shape and the merge).
#[tauri::command]
pub fn store_save_gear_stats(
    store: State<'_, Store>,
    account_id: String,
    stats: Value,
) -> Result<(), String> {
    store.authored_write(|| store.save_gear_stats(&account_id, &stats))
}

/// The Relics page's document for an account, as saved; null when none was.
#[tauri::command]
pub fn store_relic_plan(store: State<'_, Store>, account_id: String) -> Value {
    store.family_value(&account_id, RELIC_PLAN_FAMILY)
}

/// Saves the Relics page's document for an account — rules, plans and Grow
/// defaults (opaque JSON, frontend-owned: `src/relicPlan.ts`).
#[tauri::command]
pub fn store_save_relic_plan(
    store: State<'_, Store>,
    account_id: String,
    plan: Value,
) -> Result<(), String> {
    store.authored_write(|| store.put_family(&account_id, RELIC_PLAN_FAMILY, &plan.to_string()))
}

/// Persists the account's teams (champion pools with their gear snapshots,
/// the Teams page — opaque JSON, frontend-owned). The FAMILY keeps its
/// pre-rename wire name so every existing store and every backup restores.
#[tauri::command]
pub fn store_save_teams(
    store: State<'_, Store>,
    account_id: String,
    teams: Value,
) -> Result<(), String> {
    store.authored_write(|| store.put_family(&account_id, TEAMS_FAMILY, &teams.to_string()))
}

/// The families a page loads on its own rather than through `store_get`'s
/// account dump: read and written whole by the one page that owns each.
const OWN_FAMILIES: [&str; 9] = [
    ROUTINES_FAMILY,
    ARENA_LOG_FAMILY,
    LEG_LOG_FAMILY,
    FILTERS_FAMILY,
    FARMS_FAMILY,
    FOOD_SETTINGS_FAMILY,
    FARM_RUNS_FAMILY,
    FARM_GEAR_FAMILY,
    CONDITION_TEMPLATES_FAMILY,
];

fn own_family(family: &str) -> Result<&'static str, String> {
    OWN_FAMILIES
        .into_iter()
        .find(|f| *f == family)
        .ok_or_else(|| appconfig::internal(format!("no such family: {family}")))
}

/// One of [`OWN_FAMILIES`] as stored (null when never written).
///
/// `async`, as is the save below: a sync command runs on the main thread,
/// and the arena log runs to tens of MB — parsing it there held the window.
#[tauri::command]
pub async fn store_load_family(
    store: State<'_, Store>,
    account_id: String,
    family: String,
) -> Result<Value, String> {
    Ok(store.family_value(&account_id, own_family(&family)?))
}

/// Writes one of [`OWN_FAMILIES`] whole.
#[tauri::command]
pub async fn store_save_family(
    store: State<'_, Store>,
    account_id: String,
    family: String,
    value: Value,
) -> Result<(), String> {
    let family = own_family(&family)?;
    store.authored_write(|| store.put_family(&account_id, family, &value.to_string()))
}

/// Changes one of [`OWN_FAMILIES`] in place, sending only what changed
/// (the arena log is 39 MB, and writing it whole
/// after every battle held the run for seconds). `patch.set` replaces those
/// top-level fields; `patch.lists.<field>` drops the listed indexes of that
/// top-level list (indexes of the stored list) and appends `push` after.
/// Refused when nothing is stored yet or the stored value is no object —
/// the caller then writes the whole document.
#[tauri::command]
pub async fn store_patch_family(
    store: State<'_, Store>,
    account_id: String,
    family: String,
    patch: Value,
) -> Result<(), String> {
    let family = own_family(&family)?;
    let next = patched_family(store.family_value(&account_id, family), &patch)?;
    store.authored_write(|| store.put_family(&account_id, family, &next.to_string()))
}

/// `stored` with `patch` applied ([`store_patch_family`]).
fn patched_family(mut stored: Value, patch: &Value) -> Result<Value, String> {
    let Some(doc) = stored.as_object_mut() else {
        return Err("store_patch_family: nothing stored to patch".into());
    };
    if let Some(set) = patch.get("set").and_then(Value::as_object) {
        for (k, v) in set {
            doc.insert(k.clone(), v.clone());
        }
    }
    if let Some(lists) = patch.get("lists").and_then(Value::as_object) {
        for (k, change) in lists {
            let Some(list) = doc.get_mut(k).and_then(Value::as_array_mut) else {
                return Err(format!("store_patch_family: {k} is no list"));
            };
            let mut drop: Vec<usize> = change
                .get("drop")
                .and_then(Value::as_array)
                .map(|d| d.iter().filter_map(Value::as_u64).map(|i| i as usize).collect())
                .unwrap_or_default();
            drop.sort_unstable();
            for i in drop.into_iter().rev() {
                if i >= list.len() {
                    return Err(format!("store_patch_family: {k}[{i}] is not there"));
                }
                list.remove(i);
            }
            if let Some(push) = change.get("push").and_then(Value::as_array) {
                list.extend(push.iter().cloned());
            }
        }
    }
    Ok(stored)
}

#[cfg(test)]
mod patch_tests {
    use super::patched_family;
    use serde_json::json;

    #[test]
    fn a_patch_drops_appends_and_sets() {
        let stored = json!({"battles": [1, 2, 3, 4], "avoided": [], "gems": 5});
        let patch = json!({
            "set": {"avoided": [9], "gems": 6},
            "lists": {"battles": {"drop": [0, 2], "push": [5]}},
        });
        assert_eq!(
            patched_family(stored, &patch).unwrap(),
            json!({"battles": [2, 4, 5], "avoided": [9], "gems": 6})
        );
    }

    #[test]
    fn nothing_stored_is_refused() {
        assert!(patched_family(serde_json::Value::Null, &json!({})).is_err());
        let bad = json!({"lists": {"battles": {"drop": [3]}}});
        assert!(patched_family(json!({"battles": [1]}), &bad).is_err());
    }
}

/// Persists the optimizer RUN QUEUE (cued single runs and teams, their states
/// and the reservation ledger — opaque JSON, frontend-owned).
#[tauri::command]
pub fn store_save_optimizer_queue(
    store: State<'_, Store>,
    account_id: String,
    queue: Value,
) -> Result<(), String> {
    store.authored_write(|| {
        store.put_family(&account_id, OPTIMIZER_QUEUE_FAMILY, &queue.to_string())
    })
}

/// Persists the account's optimizer UI state (opaque JSON, frontend-owned —
/// today: the last selected champion and the per-form skill picks, so the page
/// restores them across app restarts).
#[tauri::command]
pub fn store_save_ui(store: State<'_, Store>, account_id: String, ui: Value) -> Result<(), String> {
    store.authored_write(|| store.put_family(&account_id, OPTIMIZER_UI_FAMILY, &ui.to_string()))
}

/// Marks the VAULT as moved, without rewriting it.
///
/// Equipping changes the account's gear in the GAME, but the app writes no
/// snapshot for it — the store only learns of it on the next sync. So every
/// reading that keys on the vault's content tag (`AccountData.gearChangedMs`,
/// the Results tab's "your gear changed since this run") stayed silent after
/// an in-app equip: the tag had not moved, because nothing had written the
/// family.
///
/// This is the explicit act that says it did. It touches `updated_ms` ALONE,
/// deliberately: `write_snapshots` leaves an identical family untouched
/// because the tag is the frontend's decode-cache key, and that rule is right
/// — a no-op sync must not invalidate an 8k-piece decode. What it does not
/// cover is a change the store has not seen yet, which is exactly this one.
///
/// The stored JSON is now knowingly STALE (it describes the gear as the last
/// sync read it), and that is the honest state: the pieces really did move,
/// and the next sync brings the detail. Callers bump the tag so the app stops
/// claiming its stored results still describe the account.
///
/// THERE HAS TO BE A VAULT TO TOUCH. An account that has never synced one
/// carries no `artifacts` row, and a bare UPDATE against it matches nothing
/// and reports success — so the caller believes the tag moved while
/// `family_ms(VAULT_FAMILY)` still answers 0 and the stale-gear banner stays
/// silent about gear that really did move. The row count is the difference
/// between "marked" and "there was nothing to mark", and only the second is
/// an honest silence.
#[tauri::command]
pub fn store_touch_vault(store: State<'_, Store>, account_id: String) -> Result<(), String> {
    store.authored_write(|| {
        let now = now_ms();
        let conn = store.conn.lock().map_err(appconfig::internal)?;
        let touched = conn
            .execute(
                "UPDATE snapshots SET updated_ms = ?3 WHERE account_id = ?1 AND family = ?2",
                rusqlite::params![&account_id, VAULT_FAMILY, now],
            )
            .map_err(appconfig::internal)?;
        if touched == 0 {
            return Err(err_msg(app_messages::OPT_NO_VAULT));
        }
        Ok(())
    })
}

/// Brings the store forward after an in-app equip WITHOUT the whole-vault
/// walk ("equipping is very slow").
///
/// [`store_touch_vault`] marks the vault moved and leaves the JSON stale, so
/// the next poll finds the game's artifact counters past the stored ones,
/// `vault_same` fails, and the sync pays `/artifacts` — 3.2-4.1 s of reflection
/// on the game's main thread, per equip (see `docs/reference/sync-performance.md`).
/// Equipping moves at most a loadout's worth of pieces and the app knows every
/// id, so the walk answers a question already answered.
///
/// Both families are READ BACK from the game, never inferred:
///
///   - the vault rows of `ids` via `/artifact-rows`, whose per-row writer is
///     `/artifacts`' own, so a patched row is byte-identical to a walked one;
///   - the roster WHOLE via `/champions` (~0.4-0.7 s against the vault's
///     ~4 s). There is no per-champion equip-map endpoint, and synthesising
///     `champions[].artifacts` from the equip steps would assert an ownership
///     map nothing read — an error the advanced counters below would then
///     make permanent.
///
/// THE COUNTERS ARE THE DANGEROUS PART. Storing the live probe says "the store
/// matches the game", which silences the next sync's read. It is written ONLY
/// when every read above succeeded: a failed row fetch, roster read or probe
/// leaves `revision` alone, the counters stay behind, and the next sync walks
/// exactly as it does today. A refresh that cannot prove itself must degrade to
/// slow, never to wrong — a poisoned vault cache is self-sustaining (no counter
/// moves, so nothing re-reads it), which is how inbox gear stayed invisible
/// through every sync until [`VAULT_READER_VERSION`] landed to break it.
///
/// Called ONCE per batch, with every piece the batch touched: per champion
/// it cost ~4 s each (a roster read, a whole vault rewrite, every screen
/// reloading) against a ~0.6 s equip. The callers
/// in the app tree park the live poll (`EQUIP_SYNC_HOLD`) for the whole walk
/// and lift it after this returns: an unparked 3 s poll beats a saved-up
/// refresh to the vault walk (ten equips, three
/// full vault walks). The agent tools run outside that tree and cannot park
/// it; the worst they pay is one such walk.
#[tauri::command]
pub async fn store_refresh_after_equip(
    app: tauri::AppHandle,
    link: State<'_, GameLink>,
    store: State<'_, Store>,
    account_id: String,
    ids: Vec<i64>,
) -> Result<bool, String> {
    if ids.is_empty() {
        return Ok(false);
    }
    // A sync running now would store its older vault and counters over these.
    let _one_sync = store.sync_lock.lock().await;
    // Nothing stored to patch: a first sync has to read the account whole, and
    // patching rows into an absent vault would invent a partial one.
    let stored_vault = store.family_value(&account_id, VAULT_FAMILY);
    if !stored_vault.get("artifacts").and_then(Value::as_array).is_some_and(|a| !a.is_empty()) {
        return Ok(false);
    }

    // The three reads, all fallible, none of them fatal — a failure here costs
    // the fast path and nothing else, so the caller's equip still stands.
    let Ok(fresh) = link.artifact_rows(&ids).await else {
        return Ok(false);
    };
    let Ok(champions) = link.champions_raw().await else {
        return Ok(false);
    };
    let Some(revision) = read_revision(&link).await else {
        return Ok(false);
    };
    // The league's ENUM VALUE, read live like the sync reads it. It rides in
    // every capture fingerprint and is NOT recoverable from the store: the
    // `bonuses` family keeps the league's NAME (`league_name_of`), while the
    // fingerprint is built from the enum value `arena_league` resolves by
    // probing the game. Reading the name as a number yielded 0 for every real
    // account, so every re-stamped fp named a league the account was not in
    // and could never match the next sync's — the re-stamp silently bought
    // nothing, and every champion paid the full oracle re-capture it exists
    // to save. One probe beside the three reads above is free next to the
    // ~4 s vault walk this whole path avoids.
    let (_, league_value) = arena_league(&link).await;

    let patched = merge_artifact_rows(&stored_vault, &fresh);
    // The probe is the game's word for "this is the account now", and it is
    // stamped exactly as the sync's final write stamps it — the reader version
    // rides along so a reader upgrade expires this patch like any other vault.
    let mut stamped = revision;
    if let Some(obj) = stamped.as_object_mut() {
        obj.insert(VAULT_READER_KEY.into(), Value::from(VAULT_READER_VERSION));
    }
    // THE CAPTURES HAVE TO COME WITH IT. `capture_fingerprint` is built from
    // the same three artifact counters this write advances, so storing the
    // new revision alone leaves every champion's `capturedAt.fp` naming the
    // OLD ones. Nothing repairs that by itself: the next sync sees
    // `exact_same` and returns `stored_report` without re-stamping, so the
    // stale fp survives until `FULL_READ_MAX_AGE_MS` expires — and every
    // champion picked in between misses `stamp_current` and pays the full
    // ~9-round-trip oracle re-capture. A path that exists to save one ~4 s
    // vault walk would have bought a roster's worth of them.
    let bonuses =
        restamp_captures(&store, &account_id, &patched, &champions, &stamped, league_value);
    // ONE write for all of them: the content tags move together, and
    // `write_snapshots` still leaves an identical family alone, so an equip
    // that moved nothing does not churn the frontend's decode cache.
    //
    // NOT through `authored_write`: these are the SYNCED families, which no
    // profile bundle carries (see [`VAULT_FAMILY`]) — the sync's own writes go
    // straight through too. Marking the profile dirty here would arm the
    // autosave for data the far machine re-reads from the game anyway.
    let mut families: Vec<(&str, &Value)> =
        vec![(VAULT_FAMILY, &patched), (ROSTER_FAMILY, &champions), (REVISION_FAMILY, &stamped)];
    if let Some(bonuses) = &bonuses {
        families.push((BONUSES_FAMILY, bonuses));
    }
    let changed = write_snapshots(&store, &account_id, None, &families)?;
    log::info!("store: patched {} vault row(s) + roster after an equip — no vault walk", ids.len());
    // This write IS the sync for an equip: the counters it stores make the
    // next poll find nothing to read, so the poll never reaches the bulk-ready
    // push and a connected Sellfile Creator kept the gear it saw before the
    // equip. Tell it here, exactly as the sync would.
    // The window too: its screens reload on the sync's bulk-ready event, and
    // the sync that follows an equip finds nothing to read, so without this
    // every screen kept the gear as it was before — the Results tab's piece
    // cards still showing the old wearer.
    if changed {
        announce_gear_moved(&app);
    }
    Ok(true)
}

/// Re-reads the named heroes NOW and puts their rows into the stored roster
/// (BACKLOG F11): a level, rank or XP edit moves no counter, so the sync sees
/// it only on its 60 s full read, and a farm run must see it after every
/// battle. A hero asked for whom the game no longer holds (used up as food)
/// leaves the roster. Refused while the game plays another account: its rows
/// would land here and every hero asked for would read as gone. Answers
/// whether the stored roster changed; the screens hear of it as after a sync.
#[tauri::command]
pub async fn champions_refresh(
    app: tauri::AppHandle,
    link: State<'_, GameLink>,
    store: State<'_, Store>,
    account_id: String,
    ids: Vec<i64>,
) -> Result<bool, String> {
    if ids.is_empty() {
        return Ok(false);
    }
    if link.live_identity().await.social_id.is_some_and(|live| live != account_id) {
        return Err(appconfig::internal("the game plays another account"));
    }
    let fresh = link.champions_rows(&ids).await.map_err(appconfig::link_rejection)?;
    let stored = store.family_value(&account_id, ROSTER_FAMILY);
    let Some(merged) = merge_champion_rows(&stored, &ids, &fresh) else {
        return Ok(false);
    };
    let changed = write_snapshots(&store, &account_id, None, &[(ROSTER_FAMILY, &merged)])?;
    if changed {
        let _ = app.emit(SYNC_BULK_READY_EVENT, ());
    }
    Ok(changed)
}

/// The stored roster with the `asked` heroes' rows replaced by `fresh`: an
/// asked hero missing from `fresh` is gone, one the store did not hold yet
/// is added. None when nothing is stored (a first sync reads the roster whole).
fn merge_champion_rows(stored: &Value, asked: &[i64], fresh: &[Value]) -> Option<Value> {
    let id_of = |r: &Value| r.get("id").and_then(Value::as_i64).unwrap_or(0);
    let rows = stored.get("champions")?.as_array()?;
    let asked: HashSet<i64> = asked.iter().copied().collect();
    let mut by_id: HashMap<i64, &Value> = fresh.iter().map(|r| (id_of(r), r)).collect();
    let mut out: Vec<Value> = rows
        .iter()
        .filter_map(|r| {
            let id = id_of(r);
            if !asked.contains(&id) {
                Some(r.clone())
            } else {
                by_id.remove(&id).cloned()
            }
        })
        .collect();
    out.extend(fresh.iter().filter(|r| by_id.contains_key(&id_of(r))).cloned());
    let mut v = stored.clone();
    v["champions"] = Value::Array(out);
    Some(v)
}

/// The news that the synced families moved, told to everyone who keeps a
/// copy: the window's screens reload on `SYNC_BULK_READY_EVENT`, and the same
/// news goes OUT of the window — a connected Sellfile Creator asks for gear
/// once, at connect time, so without it it keeps building sellfiles against
/// the vault as it stood then. One door, so the sync
/// and the equip patch that stands in for it cannot tell one and not the
/// other.
fn announce_gear_moved(app: &tauri::AppHandle) {
    let _ = app.emit(SYNC_BULK_READY_EVENT, ());
    crate::sfc_push_update(app);
}

/// The `bonuses` family with every capture stamp RE-KEYED to `revision`, or
/// None when there is nothing stored to carry forward.
///
/// Only for a champion whose capture still answers: her `/champions` row and
/// the full content of every piece she wears must digest to exactly what her
/// tag already names (`capture_inputs` — the same predicate
/// [`reusable_sheets`] reuses on, and a STRONGER statement than the
/// fingerprint's account-wide counters make). That is the whole point of
/// re-stamping here rather than blanket-bumping: the champion the equip
/// actually re-geared fails the digest, keeps her old fp, and re-captures on
/// her next pick exactly as she should. Her neighbours, whom the equip never
/// touched, keep the skip they had earned.
///
/// The `atMs` is NOT re-dated: `CAPTURE_MAX_AGE_MS` is the one ceiling on
/// what no counter and no row can see (a mastery respec paid in scrolls), and
/// a stamp that renewed its own age on every equip could never expire — the
/// same trap [`stamp_time`] exists to avoid.
fn restamp_captures(
    store: &Store,
    account_id: &str,
    vault: &Value,
    champions: &Value,
    revision: &Value,
    // The arena league's ENUM VALUE, as `arena_league` resolves it — the same
    // number the sync folds into every fingerprint. Passed in rather than read
    // off `bonuses`, which keeps the league's NAME and not this.
    league_value: i64,
) -> Option<Value> {
    let mut bonuses = store.family_value(account_id, BONUSES_FAMILY);
    let tags = bonuses.get(CAPTURE_FP_KEY).and_then(Value::as_object)?;
    if tags.is_empty() {
        return None;
    }
    let pieces = pieces_by_id(vault);
    let rows: HashMap<i64, &Value> = champions
        .get("champions")
        .and_then(Value::as_array)
        .map(|rows| {
            rows.iter().filter_map(|r| Some((r.get("id").and_then(Value::as_i64)?, r))).collect()
        })
        .unwrap_or_default();
    let mut next = serde_json::Map::with_capacity(tags.len());
    for (key, tag) in tags {
        let carried = (|| {
            let hero_id: i64 = key.parse().ok()?;
            let row = rows.get(&hero_id)?;
            let inputs = capture_inputs(row, &pieces);
            let named = |k: &str| tag.get(k).and_then(Value::as_str);
            // A tag naming no inputs (an older build's) answers for nothing,
            // so it is left exactly as it is and re-captures on its own.
            if named("row") != Some(inputs.row.as_str())
                || named("worn") != Some(inputs.worn.as_str())
            {
                return None;
            }
            // The type id rides in the fingerprint (Mythicals capture an
            // `alt` form), and it is hers, not the account's — so it is
            // carried from the stamp she already holds rather than guessed.
            let type_id = tag.get("fp").and_then(|fp| fp.get("typeId")).and_then(Value::as_i64)?;
            let mut fresh = tag.clone();
            fresh["fp"] = capture_fingerprint(Some(revision), league_value, type_id);
            Some(fresh)
        })();
        next.insert(key.clone(), carried.unwrap_or_else(|| tag.clone()));
    }
    bonuses.as_object_mut()?.insert(CAPTURE_FP_KEY.into(), Value::Object(next));
    Some(bonuses)
}

/// Whether the client's changed-piece list (`/artifact-index` `updated`) is
/// known to cover every gear change since the stored vault was read.
///
/// The list is the game's `UpdatedArtifacts` map, and its `_version` IS the
/// change probe's `version`, so every change the probe sees is a write to a
/// key in that map, by construction. It stops being complete when the map is
/// cleared, replaced or shrinks, and each of those drops `version` or
/// `count` (a relog emptied it: both read 0). The server `revision` is NOT a
/// reset signal: it rose by one per sale while the map kept every entry
/// (seen live). A drop, or a reader upgrade, means the full read.
///
/// `carried`: the game REPLACED the map (a battle's result and an upgrade
/// do, and the new one restarts its counters), and the bridge listed every
/// write of both maps since the stored ticket (`carries_over`). The counters then compare
/// two different maps and say nothing; the bridge's proof stands in for them.
fn vault_patchable(now: &Value, prev: &Value, carried: bool) -> bool {
    // A counter missing on EITHER side proves nothing (`Some(_) >= None`
    // would read as "grew"), so it means the full read.
    let grew =
        |k: &str| matches!((counter(now, k), counter(prev, k)), (Some(a), Some(b)) if a >= b);
    prev.get(VAULT_READER_KEY).and_then(Value::as_i64) == Some(VAULT_READER_VERSION)
        && (carried || (grew("version") && grew("count")))
}

/// One of the change probe's counters (`version`, `count`), if it was read.
fn counter(v: &Value, k: &str) -> Option<i64> {
    v.get(k).and_then(Value::as_i64)
}

/// Whether `index` lists every piece changed since the ticket stored for
/// `session`, though the game's list is another one now: the bridge knew the
/// ticket, held the list it belonged to, and listed that list's writes since
/// with the new one's.
fn carries_over(index: &gamelink::ArtifactIndex, session: &str) -> bool {
    index.relative && index.continues.as_deref() == Some(session)
}

/// How many more times, a second apart, an index caught mid-rebuild is asked.
const INDEX_SETTLE_TRIES: usize = 5;

/// The piece index, asked again while it lists far fewer pieces than the
/// store holds: a battle's result rebuilds the game's collection, and an
/// index caught in it listed 7237 of 9092 pieces (seen live). The
/// patch would refuse it, and the walk it falls back to reads the same half
/// collection. Each new ask passes the last answer's ticket, and the answers
/// chain into one (`chain_index`). Still short after the last try, it goes
/// to the patch, which refuses it.
async fn settled_index(
    link: &GameLink,
    since: Option<&str>,
    stored: &Value,
) -> Option<gamelink::ArtifactIndex> {
    let mut index = link.artifact_index(since).await.ok()?;
    let stored_len = stored.get("artifacts").and_then(Value::as_array).map_or(0, Vec::len);
    for _ in 0..INDEX_SETTLE_TRIES {
        if stored_len == 0
            || drop_is_believable(stored_len, plan_vault_patch(stored, &index).drop.len())
        {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_secs(1)).await;
        let Ok(next) = link.artifact_index(Some(&index.ticket)).await else { break };
        index = chain_index(index, next);
    }
    Some(index)
}

/// Two index answers as one: `later` was asked with `earlier`'s ticket. Its
/// pieces, ids and ticket; the changes of both. It is relative to the ticket
/// `earlier` was asked with only when both links were, and it continues the
/// session that ticket belongs to when the game's list changed on the way.
fn chain_index(
    earlier: gamelink::ArtifactIndex,
    later: gamelink::ArtifactIndex,
) -> gamelink::ArtifactIndex {
    let origin = earlier.continues.clone().unwrap_or_else(|| earlier.session.clone());
    let relative = earlier.relative && later.relative;
    let mut updated = earlier.updated;
    updated.extend(later.updated);
    updated.sort_unstable();
    updated.dedup();
    gamelink::ArtifactIndex {
        continues: (relative && origin != later.session).then_some(origin),
        relative,
        updated,
        ..later
    }
}

/// Which rows a vault patch must read, and which stored ids are gone.
#[derive(Debug, PartialEq)]
struct VaultPatchPlan {
    fetch: Vec<i64>,
    drop: HashSet<i64>,
}

/// Plans a patch of `stored` against the live index: re-read every piece the
/// client changed, every piece the store has never seen, and every piece
/// whose inbox flag flipped (claiming one need not touch the change list);
/// drop every stored id the account no longer holds.
fn plan_vault_patch(stored: &Value, index: &gamelink::ArtifactIndex) -> VaultPatchPlan {
    let empty = Vec::new();
    let stored_inbox: HashMap<i64, bool> = stored
        .get("artifacts")
        .and_then(Value::as_array)
        .unwrap_or(&empty)
        .iter()
        .filter_map(|r| {
            let id = r.get("id").and_then(Value::as_i64)?;
            Some((id, r.get("inbox").and_then(Value::as_bool).unwrap_or(false)))
        })
        .collect();
    let live: HashSet<i64> = index.ids.iter().copied().collect();
    let inbox: HashSet<i64> = index.inbox.iter().copied().collect();
    let updated: HashSet<i64> = index.updated.iter().copied().collect();
    let mut fetch: Vec<i64> = index
        .ids
        .iter()
        .copied()
        .filter(|id| match stored_inbox.get(id) {
            None => true,
            Some(was_inbox) => updated.contains(id) || *was_inbox != inbox.contains(id),
        })
        .collect();
    fetch.sort_unstable();
    let drop = stored_inbox.keys().copied().filter(|id| !live.contains(id)).collect();
    VaultPatchPlan { fetch, drop }
}

/// The stored vault patched to match the game, reading only the rows the
/// plan names. An `Err` — why not — whenever anything is off (no stored
/// vault, a failed read, as many rows as the full read) sends the caller to
/// the full read: a patch that cannot prove itself degrades to slow, never
/// to wrong.
async fn patch_vault(
    link: &GameLink,
    stored: &Value,
    session: &str,
    index: &gamelink::ArtifactIndex,
) -> Result<Value, String> {
    let stored_len = stored.get("artifacts").and_then(Value::as_array).map_or(0, Vec::len);
    if stored_len == 0 {
        return Err("no stored vault".into());
    }
    // Another login since the last whole read: the game rebuilt its list, and
    // whatever changed in between (on a phone, say) is in no list at all.
    // A battle's result replaces the list too; that one carries over when
    // the bridge proves nothing went missing (`carries_over`).
    if index.ids.is_empty()
        || index.session.is_empty()
        || (index.session != session && !carries_over(index, session))
    {
        return Err("another login since the last whole read".into());
    }
    let plan = plan_vault_patch(stored, index);
    if !drop_is_believable(stored_len, plan.drop.len()) {
        return Err(format!("the game listed {} of {stored_len} stored pieces", index.ids.len()));
    }
    // A row costs the same either way (~1 ms of reflection on the bridge), so
    // the patch wins while it reads fewer rows than the full read would —
    // one per piece the account holds. At that size the full read is the
    // same work and simpler.
    if plan.fetch.len() >= index.ids.len() {
        return Err(format!("{} changed pieces, as many as a whole read", plan.fetch.len()));
    }
    let fresh =
        link.artifact_rows(&plan.fetch).await.map_err(|e| format!("the row read failed: {e}"))?;
    // Every row asked for must come back. The bridge skips a row it cannot
    // read (or a piece sold since the index), and the index already recorded
    // that piece's new fingerprint: a stale stored row kept here would never
    // be listed again until the Sync button.
    let got: HashSet<i64> = fresh
        .get("artifacts")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|r| r.get("id").and_then(Value::as_i64))
        .collect();
    if let Some(missing) = plan.fetch.iter().find(|id| !got.contains(id)) {
        return Err(format!("piece {missing} did not come back"));
    }
    let mut patched = merge_artifact_rows(stored, &fresh);
    if let Some(rows) = patched.get_mut("artifacts").and_then(Value::as_array_mut) {
        rows.retain(|r| {
            r.get("id").and_then(Value::as_i64).is_none_or(|id| !plan.drop.contains(&id))
        });
    }
    log::info!(
        "store sync: vault patched, {} row(s) read, {} gone",
        plan.fetch.len(),
        plan.drop.len()
    );
    Ok(patched)
}

/// May a patch take this many stored pieces away? Not more than a tenth of
/// the vault. The game's piece list can be caught half rebuilt: a patch read
/// a list of 1825 where the store held 4713, dropped the other 2888 — and a
/// connected Sellfile Creator synced that third of a vault — and the next
/// sync read them all back. The change counters
/// cannot tell that from a sale, so a drop this large goes to the whole
/// read, which reads what the game holds instead of trusting a list of ids.
/// A real sale that big costs one slow sync, never a wrong store.
fn drop_is_believable(stored: usize, dropped: usize) -> bool {
    dropped * 10 <= stored
}

/// What a whole vault walk cost the game's frames, from two `/pump-stats`
/// reads around it: the frames the pump spent work in, the hops that took,
/// and how many such frames a second. The bridge walks one 5 ms slice per
/// frame, so a slow walk is either a low frame rate (few frames a second)
/// or a slow row (many hops for the vault); this says which.
fn pump_cost(before: Option<&Value>, after: Option<&Value>, took: std::time::Duration) -> String {
    let n = |v: Option<&Value>, k: &str| v.and_then(|v| v.get(k)).and_then(Value::as_f64);
    match (n(before, "frames"), n(after, "frames"), n(before, "items"), n(after, "items")) {
        (Some(f0), Some(f1), Some(i0), Some(i1)) => {
            let secs = took.as_secs_f64().max(0.001);
            format!(
                "walk {took:.1?}, {} frames ({:.0}/s), {} hops",
                f1 - f0,
                (f1 - f0) / secs,
                i1 - i0
            )
        }
        _ => format!("walk {took:.1?}, frame counts unread"),
    }
}

/// `stored` with every row `fresh` names REPLACED by its fresh copy, matched on
/// `id`. Rows the refresh did not name keep their stored copy, and a fresh row
/// for a piece the vault does not hold is appended — an equip can claim gear
/// out of the inbox, which the stored walk had filed elsewhere.
///
/// Order is the stored order: the decode keys by id and a reordered vault would
/// look like a changed one to `write_snapshots`, costing the very rewrite (and
/// decode-cache invalidation) this exists to avoid.
fn merge_artifact_rows(stored: &Value, fresh: &Value) -> Value {
    let empty = Vec::new();
    let fresh_rows = fresh.get("artifacts").and_then(Value::as_array).unwrap_or(&empty);
    let by_id: HashMap<i64, &Value> =
        fresh_rows.iter().filter_map(|r| Some((r.get("id").and_then(Value::as_i64)?, r))).collect();
    let stored_rows = stored.get("artifacts").and_then(Value::as_array).unwrap_or(&empty);
    let mut seen: HashSet<i64> = HashSet::new();
    let mut out: Vec<Value> = Vec::with_capacity(stored_rows.len());
    for row in stored_rows {
        match row.get("id").and_then(Value::as_i64) {
            Some(id) => match by_id.get(&id) {
                Some(fresh) => {
                    seen.insert(id);
                    out.push((*fresh).clone());
                }
                None => out.push(row.clone()),
            },
            None => out.push(row.clone()),
        }
    }
    for row in fresh_rows {
        if let Some(id) = row.get("id").and_then(Value::as_i64) {
            if !seen.contains(&id) {
                out.push(row.clone());
            }
        }
    }
    // The vault object keeps whatever else it carries; only the rows change.
    let mut patched = stored.clone();
    match patched.as_object_mut() {
        Some(obj) => {
            obj.insert("artifacts".into(), Value::Array(out));
            patched
        }
        None => json!({ "artifacts": out }),
    }
}

/// Persists one champion's optimizer settings (opaque JSON, frontend-owned).
#[tauri::command]
pub fn store_save_settings(
    store: State<'_, Store>,
    account_id: String,
    champion_id: i64,
    settings: Value,
) -> Result<(), String> {
    store.authored_write(|| {
        let conn = store.conn.lock().unwrap();
        conn.execute(
            "INSERT INTO settings (account_id, champion_id, json, updated_ms)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(account_id, champion_id) DO UPDATE SET json = ?3, updated_ms = ?4
             WHERE settings.json IS NOT excluded.json",
            rusqlite::params![account_id, champion_id, settings.to_string(), now_ms()],
        )
        .map(|_| ())
        .map_err(appconfig::internal)
    })
}

/// Saves (or overwrites) a named optimizer config. `champion_id` is a LABEL,
/// not a pin — a config stays loadable onto any champion;
/// it records which champion it was built for. The payload is
/// opaque frontend JSON carrying the settings AND, when the config was saved
/// from a finished run, that run's results — so a saved config can be
/// re-opened and its builds equipped later without re-searching.
#[tauri::command]
pub fn store_save_preset(
    store: State<'_, Store>,
    account_id: String,
    id: String,
    name: String,
    champion_id: Option<i64>,
    preset: Value,
) -> Result<(), String> {
    store.authored_write(|| store.put_preset(&account_id, &id, &name, champion_id, &preset))
}

#[tauri::command]
pub fn store_delete_preset(
    store: State<'_, Store>,
    account_id: String,
    id: String,
) -> Result<(), String> {
    store.authored_write(|| store.drop_preset(&account_id, &id))
}

/// Persists a champion's LAST finished run (builds + the run's score mode and
/// settings snapshot + when it finished) so the Results tab survives an app
/// restart instead of reading "No results yet". One row per champion — a new
/// run overwrites it. Opaque frontend JSON, same as the settings rows.
#[tauri::command]
pub fn store_save_run(
    store: State<'_, Store>,
    account_id: String,
    champion_id: i64,
    run: Value,
) -> Result<(), String> {
    store.authored_write(|| store.put_run(&account_id, champion_id, &run))
}

/// Adds a finished run to the account's optimizer HISTORY — the list beside
/// the champion picker: every run the user pressed Optimize for and did not
/// cancel within its first seconds, results included, so any of them can be
/// put back on screen later. `setup` is the settings the run scored, and with
/// the champion it IS the run's identity: the same setup on the same champion
/// replaces its earlier row rather than joining it. `meta` is the small
/// frontend-shaped payload the list renders (name, summary, build count);
/// `entry` the full one (settings + the run) fetched on pick. Both are opaque
/// here. The cap comes from the app config and is applied on this write.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub(crate) fn store_history_add(
    store: State<'_, Store>,
    cfg: State<'_, crate::ConfigState>,
    account_id: String,
    id: String,
    champion_id: i64,
    setup: Value,
    meta: Value,
    entry: Value,
) -> Result<(), String> {
    let cap = cfg.config.lock().unwrap().optimizer.history_runs;
    store.authored_write(|| {
        store.put_history(&account_id, &id, champion_id, &setup, &meta, &entry, cap)
    })
}

/// The account's optimizer history, newest first, metadata only (see
/// `store_history_get` for one entry in full). Trimmed to the configured cap
/// on the way, so a lowered Settings number shows the next time the list does.
#[tauri::command]
pub(crate) fn store_history_list(
    store: State<'_, Store>,
    cfg: State<'_, crate::ConfigState>,
    account_id: String,
) -> Result<Vec<Value>, String> {
    let cap = cfg.config.lock().unwrap().optimizer.history_runs;
    store.history_rows(&account_id, cap)
}

/// One history entry in full — its settings and the run's builds.
#[tauri::command]
pub fn store_history_get(
    store: State<'_, Store>,
    account_id: String,
    id: String,
) -> Result<Option<Value>, String> {
    store.history_entry(&account_id, &id)
}

/// Removes history entries (one row's ✕, or the whole list). Locked rows are
/// kept whatever ids arrive — the guard lives in `drop_history`. Answers how
/// many rows actually went, so the caller can say what a Clear all left.
#[tauri::command]
pub fn store_history_delete(
    store: State<'_, Store>,
    account_id: String,
    ids: Vec<String>,
) -> Result<usize, String> {
    store.authored_write(|| store.drop_history(&account_id, &ids))
}

/// Pins or unpins one history row: a locked run survives the cap, Clear all
/// and its own ✕ until it is unlocked again.
#[tauri::command]
pub fn store_history_set_locked(
    store: State<'_, Store>,
    account_id: String,
    id: String,
    locked: bool,
) -> Result<(), String> {
    store.authored_write(|| store.set_history_locked(&account_id, &id, locked))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn store() -> Store {
        Store::scratch().unwrap()
    }

    /// A stamped sellfile file moves into its account's store
    /// and the file goes; an unstamped one stays a file; an account that has
    /// its own keeps it.
    #[test]
    fn sellfile_files_move_into_their_accounts() {
        let dir =
            std::env::temp_dir().join(format!("ruestmeister-sellfiles-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let file = |name: &str, stamp: Option<&str>| {
            let json = json!({ "file_name": name, "document": "x", "player_id": stamp });
            std::fs::write(dir.join(format!("sfc_{name}.json")), json.to_string()).unwrap();
        };
        file("a1", Some("a1"));
        file("a2", Some("a2"));
        file("unstamped", None);
        // A file received after the store's copy (a save the store refused)
        // replaces it.
        let later =
            json!({ "file_name": "later", "document": "x", "player_id": "a3", "received_ms": 9 });
        std::fs::write(dir.join("sfc_a3.json"), later.to_string()).unwrap();
        let s = store();
        s.put_family("a2", SELLFILE_FAMILY, r#"{"file_name":"own"}"#).unwrap();
        s.put_family("a3", SELLFILE_FAMILY, r#"{"file_name":"earlier","received_ms":1}"#).unwrap();
        crate::sellfile_shelf::move_files_into_store(&s, &sfclink::verdicts::DirShelf(dir.clone()));
        assert_eq!(s.family_value("a1", SELLFILE_FAMILY)["file_name"], "a1");
        assert_eq!(s.family_value("a2", SELLFILE_FAMILY)["file_name"], "own");
        assert_eq!(s.family_value("a3", SELLFILE_FAMILY)["file_name"], "later");
        assert!(!dir.join("sfc_a1.json").exists() && !dir.join("sfc_a2.json").exists());
        assert!(dir.join("sfc_unstamped.json").exists(), "no account: stays a file");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Another PC's stage tuning is added, and replaces this PC's only where
    /// it was read later.
    #[test]
    fn stage_tuning_merges_by_when_it_was_read() {
        let s = store();
        let row = |id: i64, json: &str, ms: i64| StageTuning {
            stage_id: id,
            json: json.into(),
            updated_ms: ms,
        };
        s.merge_stage_tuning(&row(1, "old", 10)).unwrap();
        s.merge_stage_tuning(&row(1, "older", 5)).unwrap();
        s.merge_stage_tuning(&row(2, "new", 1)).unwrap();
        let rows = s.stage_tuning_rows();
        let json = |id: i64| rows.iter().find(|r| r.stage_id == id).unwrap().json.clone();
        assert_eq!(json(1), "old", "an earlier reading does not replace a later one");
        assert_eq!(json(2), "new", "a stage this PC never fought is added");
        s.merge_stage_tuning(&row(1, "later", 20)).unwrap();
        assert_eq!(s.stage_tuning_rows().iter().find(|r| r.stage_id == 1).unwrap().json, "later");
    }

    /// A `*_FAMILY` const missing from [`FAMILIES`] would never travel nor be
    /// writable: every one in this crate and in appconfig's generated consts
    /// must be listed.
    #[test]
    fn every_family_const_is_registered() {
        let sources =
            [include_str!("store.rs"), include_str!("../../crates/appconfig/src/app_consts.rs")];
        let mut seen = 0;
        for src in sources {
            for line in src.lines() {
                let line = line.trim_start();
                let Some(rest) = line.split_once("_FAMILY: &str = \"").map(|(_, r)| r) else {
                    continue;
                };
                if !line.starts_with("pub") && !line.starts_with("const") {
                    continue;
                }
                let name = rest.split('"').next().unwrap();
                seen += 1;
                assert!(registered(name).is_ok(), "family {name} is not in FAMILIES");
            }
        }
        assert_eq!(seen, FAMILIES.len(), "every registered family has a const");
    }

    /// The config's saved filters land in every account that
    /// has none; one that has its own keeps them.
    #[test]
    fn saved_filters_seed_only_accounts_without_their_own() {
        let s = store();
        s.put_family("a1", FILTERS_FAMILY, r#"{"presets":[{"id":"own"}]}"#).unwrap();
        let presets = json!([{ "id": "f1", "name": "Speed" }]);
        assert_eq!(s.seed_filter_presets(["a1", "a2"], &presets).unwrap(), 1);
        assert_eq!(s.family_value("a1", FILTERS_FAMILY)["presets"][0]["id"], "own");
        assert_eq!(s.family_value("a2", FILTERS_FAMILY)["presets"][0]["id"], "f1");
    }

    /// With no account yet, the saved filters wait under the placeholder and
    /// the first account a sync names takes them over.
    #[test]
    fn saved_filters_without_an_account_wait_for_the_first_one() {
        let s = store();
        let presets = json!([{ "id": "f1", "name": "Speed" }]);
        assert_eq!(s.seed_filter_presets([], &presets).unwrap(), 1);
        assert!(s.pending_changes().is_some(), "the copy is an authored change");
        s.adopt_local("um1").unwrap().expect("the placeholder held them");
        assert_eq!(s.family_value("um1", FILTERS_FAMILY)["presets"][0]["id"], "f1");
        assert!(s.account_label(LOCAL_ACCOUNT).is_none(), "the placeholder is gone");
    }

    /// A revision shaped like [`read_revision`]'s answer.
    fn revision(version: i64, silver: i64) -> Value {
        json!({
            "version": version,
            "count": 1,
            "revision": 5,
            "heroInv": 10,
            "heroStore": 20,
            "heroBath": 30,
            "heroRev": 40,
            "heroes": 50,
            "power": 123456,
            "spend": { "silver": silver, "energy": 99 },
        })
    }

    #[test]
    fn the_account_list_counts_what_the_store_holds() {
        let store = store();
        let vault = json!({ "artifacts": [{ "id": 1 }, { "id": 2 }, { "id": 3 }] });
        let roster = json!({ "champions": [{ "id": 4 }] });
        write_snapshots(
            &store,
            "a",
            Some("A"),
            &[(VAULT_FAMILY, &vault), (ROSTER_FAMILY, &roster)],
        )
        .unwrap();
        write_snapshots(&store, "b", None, &[]).unwrap();
        let rows = account_list(&store).unwrap();
        let counts: Vec<(&str, i64, i64)> =
            rows.iter().map(|r| (r.account_id.as_str(), r.artifacts, r.champions)).collect();
        assert!(counts.contains(&("a", 3, 1)));
        assert!(counts.contains(&("b", 0, 0)), "an account with nothing stored counts 0");
    }

    /// An imported account keeps its given name, never passes for the one in
    /// use, and becomes the user's own once it is synced here.
    #[test]
    fn an_imported_account_is_nobodys_until_it_is_synced() {
        let store = store();
        write_snapshots(&store, "mine", Some("Mine"), &[]).unwrap();
        let whole = WholeAccount {
            account_id: "theirs".into(),
            label: Some("Theirs".into()),
            last_sync_ms: i64::MAX,
            store_version: crate::migrations::CURRENT,
            authored: json!({}),
            synced: Vec::new(),
        };
        store.import_whole(&whole, "Clan mate").unwrap();
        assert_eq!(store.most_recent_account().as_deref(), Some("mine"));
        assert_eq!(store.own_account_ids(), ["mine"]);
        let rows = account_list(&store).unwrap();
        assert_eq!(rows[1].label.as_deref(), Some("Clan mate"));
        assert!(rows[1].imported_ms > 0);
        assert!(store
            .import_whole(&WholeAccount { account_id: "mine".into(), ..whole }, "x")
            .is_err());

        write_snapshots(&store, "theirs", Some("Theirs"), &[]).unwrap();
        assert_eq!(store.imported("theirs"), Some(0));
        assert_eq!(store.account_label("theirs").flatten().as_deref(), Some("Clan mate"));
        assert_eq!(store.account_names("theirs"), ["Theirs", "Clan mate"]);
    }

    /// A tie breaker somebody picked arrives as picked, and an import leaves
    /// the rows of every other account alone (the restore's steps would clear
    /// it in both).
    #[test]
    fn an_import_changes_no_setup() {
        let store = store();
        let setup = json!({ "teams": { "t": { "plan": { "members": [
            { "settings": { "tieBreakers": ["ehp"] } }
        ] } } } })
        .to_string();
        write_snapshots(&store, "mine", None, &[]).unwrap();
        store.put_family("mine", TEAMS_FAMILY, &setup).unwrap();
        let whole = WholeAccount {
            account_id: "theirs".into(),
            label: None,
            last_sync_ms: 1,
            store_version: crate::migrations::CURRENT,
            authored: json!({ "snapshots": [[TEAMS_FAMILY, setup, 1]] }),
            synced: Vec::new(),
        };
        store.import_whole(&whole, "x").unwrap();
        for id in ["mine", "theirs"] {
            let kept = store.family_value(id, TEAMS_FAMILY).to_string();
            assert!(kept.contains(r#""tieBreakers":["ehp"]"#), "{id}: {kept}");
        }
        let newer = WholeAccount { store_version: crate::migrations::CURRENT + 1, ..whole };
        assert!(store.import_whole(&newer, "x").is_err(), "a newer store is refused");
    }

    #[test]
    fn a_write_without_a_name_keeps_the_stored_name() {
        let store = store();
        write_snapshots(&store, "a", Some("A"), &[]).unwrap();
        // The equip refresh, or a sync whose name read missed.
        write_snapshots(&store, "a", None, &[]).unwrap();
        assert_eq!(store.account_label("a"), Some(Some("A".to_string())));
        // A new name still replaces the old one.
        write_snapshots(&store, "a", Some("B"), &[]).unwrap();
        assert_eq!(store.account_label("a"), Some(Some("B".to_string())));
    }

    #[test]
    fn a_vault_patch_reads_changed_new_and_reclaimed_pieces_and_drops_gone_ones() {
        let stored = json!({ "artifacts": [
            { "id": 1, "level": 0 },
            { "id": 2, "level": 4 },
            { "id": 3, "level": 0, "inbox": true },
            { "id": 4, "level": 0 },
            { "id": 5, "level": 8 },
        ]});
        let index = gamelink::ArtifactIndex {
            session: "1:2".into(),
            ticket: "1:2:3".into(),
            ids: vec![1, 2, 3, 5, 6],
            inbox: vec![],
            updated: vec![2, 9],
            ..Default::default()
        };
        let plan = plan_vault_patch(&stored, &index);
        // 2 changed, 3 left the inbox, 6 is new; 9 is changed but gone.
        assert_eq!(plan.fetch, vec![2, 3, 6]);
        assert_eq!(plan.drop, HashSet::from([4]));
    }

    #[test]
    fn a_vault_patch_only_runs_while_the_change_list_is_complete() {
        let prev = json!({ "version": 4, "count": 2, "revision": 7, VAULT_READER_KEY: VAULT_READER_VERSION });
        let now = |version: i64, count: i64, revision: i64| json!({ "version": version, "count": count, "revision": revision });
        assert!(vault_patchable(&now(5, 3, 7), &prev, false), "an upgrade");
        assert!(vault_patchable(&now(5, 3, 8), &prev, false), "a sale moves the revision only");
        assert!(!vault_patchable(&now(0, 0, 8), &prev, false), "a relog empties the map");
        assert!(!vault_patchable(&now(2, 1, 7), &prev, false), "the map was reset");
        assert!(!vault_patchable(&now(6, 1, 7), &prev, false), "an entry was removed");
        let no_version = json!({ "count": 2, VAULT_READER_KEY: VAULT_READER_VERSION });
        assert!(
            !vault_patchable(&now(5, 3, 7), &no_version, false),
            "a counter the store never had"
        );
        let mut old_reader = prev.clone();
        old_reader[VAULT_READER_KEY] = json!(VAULT_READER_VERSION - 1);
        assert!(!vault_patchable(&now(5, 3, 7), &old_reader, false), "a reader upgrade");
        assert!(vault_patchable(&now(2, 2, 9), &prev, true), "a battle's result replaced the map");
        assert!(!vault_patchable(&now(2, 2, 9), &old_reader, true), "a reader upgrade still walks");
    }

    /// What the bridge stand-in answers: one account, no champions.
    #[derive(Default)]
    struct FakeGame {
        /// The changed-artifact map's counters, as the change probe reads them.
        version: i64,
        count: i64,
        /// The pieces the account holds.
        ids: Vec<i64>,
        /// The `/artifact-index` session when no answer is scripted.
        session: String,
        /// Scripted `/artifact-index` answers, first one first; when none is
        /// left, the bridge knew the ticket and nothing changed.
        answers: std::collections::VecDeque<Value>,
        index_hits: usize,
        walk_hits: usize,
    }

    fn rows(ids: &[i64]) -> Value {
        json!({ "artifacts": ids.iter().map(|id| json!({ "id": id })).collect::<Vec<_>>() })
    }

    /// A bridge stand-in for a sync, answering from `game`.
    fn sync_bridge(game: std::sync::Arc<Mutex<FakeGame>>) -> u16 {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                let Ok(mut s) = stream else { continue };
                let game = game.clone();
                std::thread::spawn(move || {
                    let mut req = Vec::new();
                    let mut buf = [0u8; 4096];
                    while !req.windows(4).any(|w| w == b"\r\n\r\n") {
                        match s.read(&mut buf) {
                            Ok(0) | Err(_) => return,
                            Ok(n) => req.extend_from_slice(&buf[..n]),
                        }
                    }
                    let line = String::from_utf8_lossy(&req);
                    let target = line.split_whitespace().nth(1).unwrap_or("/").to_string();
                    let url = reqwest::Url::parse(&format!("http://bridge{target}")).unwrap();
                    let query = |key: &str| {
                        url.query_pairs()
                            .find(|(k, _)| k == key)
                            .map(|(_, v)| v.into_owned())
                            .unwrap_or_default()
                    };
                    let paths = &surface().paths;
                    let body = match url.path() {
                        "/probe-many" => {
                            let g = game.lock().unwrap();
                            let results: serde_json::Map<String, Value> = query("paths")
                                .split(',')
                                .map(|p| {
                                    let value = if p == paths.account_social_id {
                                        json!("test-account")
                                    } else if p == paths.account_name {
                                        json!("Tester")
                                    } else if p == paths.artifact_updated_version {
                                        json!(g.version)
                                    } else if p == paths.artifact_updated_count {
                                        json!(g.count)
                                    } else {
                                        json!(1)
                                    };
                                    (p.to_string(), json!({ "resolved": true, "value": value }))
                                })
                                .collect();
                            json!({ "results": results })
                        }
                        "/champions" => json!({ "champions": [] }),
                        "/artifact-index" => {
                            let mut g = game.lock().unwrap();
                            g.index_hits += 1;
                            let n = g.index_hits;
                            match g.answers.pop_front() {
                                Some(answer) => answer,
                                None => json!({ "session": g.session,
                                    "ticket": format!("{}:{n}", g.session), "relative": true,
                                    "ids": g.ids, "inbox": [], "updated": [] }),
                            }
                        }
                        "/artifacts" => {
                            let ids = {
                                let mut g = game.lock().unwrap();
                                g.walk_hits += 1;
                                g.ids.clone()
                            };
                            std::thread::sleep(std::time::Duration::from_millis(200));
                            rows(&ids)
                        }
                        "/artifact-rows" => {
                            let asked: Vec<i64> =
                                query("ids").split(',').filter_map(|i| i.parse().ok()).collect();
                            rows(&asked)
                        }
                        _ => {
                            let _ = write!(s, "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
                            return;
                        }
                    };
                    let body = body.to_string();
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

    /// A fake game of `ids` pieces in session "L:8", its link and a store.
    fn fake_game(ids: Vec<i64>) -> (std::sync::Arc<Mutex<FakeGame>>, GameLink, Store) {
        let game = std::sync::Arc::new(Mutex::new(FakeGame {
            version: 4,
            count: 2,
            ids,
            session: "L:8".into(),
            ..Default::default()
        }));
        let link = GameLink::new(format!("http://127.0.0.1:{}", sync_bridge(game.clone())));
        (game, link, store())
    }

    #[test]
    fn a_long_read_fills_one_bar() {
        // A first read: the pieces, then every champion's stats.
        let vault = vault_share_of(9000, 1500);
        assert!((0.3..0.4).contains(&vault), "{vault}");
        let at =
            |phase, done, total, from, to| SyncProgress::new(phase, done, total, from, to).share;
        assert_eq!(at(SyncPhase::Gear, 9000, 9000, 0.0, vault), vault);
        assert_eq!(at(SyncPhase::Stats, 0, 1500, vault, 1.0), vault);
        assert_eq!(at(SyncPhase::Stats, 1500, 1500, vault, 1.0), 1.0);
        // The Sync button on a known account: the pieces are all of it.
        assert_eq!(vault_share_of(9000, 3), 1.0);
    }

    async fn sync_once(link: &GameLink, store: &Store) -> SyncReport {
        sync_account(link, store, false, &mut |_| {}, &mut || {}).await.unwrap()
    }

    /// Two syncs at once (the poll and the Farm's gear pass) each
    /// read the piece index and stored their own reading, so one stored
    /// counters older than the other's walk and the next sync walked again.
    /// Now the second waits, finds the first one's counters and reads nothing;
    /// a gear change after them is patched, not walked.
    #[test]
    fn two_syncs_at_once_walk_the_vault_once_and_the_next_one_patches() {
        let (game, link, store) = fake_game(vec![1, 2]);
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(async {
            let (mut p1, mut p2, mut b1, mut b2) = (|_| {}, |_| {}, || {}, || {});
            let (a, b) = tokio::join!(
                sync_account(&link, &store, false, &mut p1, &mut b1),
                sync_account(&link, &store, false, &mut p2, &mut b2),
            );
            assert_eq!(a.unwrap().artifacts, 2);
            assert_eq!(b.unwrap().artifacts, 2);
            assert_eq!(game.lock().unwrap().index_hits, 1, "the second sync asked nothing");
            assert_eq!(game.lock().unwrap().walk_hits, 1);

            game.lock().unwrap().version = 5;
            sync_once(&link, &store).await;
            assert_eq!(game.lock().unwrap().index_hits, 2);
            assert_eq!(game.lock().unwrap().walk_hits, 1, "a gear change is patched");
        });
    }

    /// As probed live around a farm battle: the result replaces
    /// the game's list (its counters restart, 4 -> 2) and holds only the two
    /// drops; an index caught in the rebuild lists 70 of 100 pieces; the sale
    /// of the drops moves the counter on (2 -> 4). The bridge vouches that
    /// the old list took no write after the stored ticket (`continues`), so
    /// the whole battle is patched — the half index is asked again, not
    /// walked.
    #[test]
    fn a_battle_result_and_its_sale_are_patched_not_walked() {
        let (game, link, store) = fake_game((1..=100).collect());
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(async {
            sync_once(&link, &store).await;
            assert_eq!(game.lock().unwrap().walk_hits, 1, "the first sync reads whole");
            {
                let mut g = game.lock().unwrap();
                g.version = 2;
                g.ids = (1..=102).collect();
                g.session = "L:10".into();
                g.answers.push_back(json!({ "session": "L:9", "ticket": "L:9:2",
                    "relative": true, "continues": "L:8",
                    "ids": (1..=70).collect::<Vec<i64>>(), "inbox": [], "updated": [] }));
                g.answers.push_back(json!({ "session": "L:10", "ticket": "L:10:3",
                    "relative": true, "continues": "L:9",
                    "ids": (1..=102).collect::<Vec<i64>>(), "inbox": [], "updated": [101, 102] }));
            }
            assert_eq!(sync_once(&link, &store).await.artifacts, 102, "the drops are in");
            assert_eq!(game.lock().unwrap().index_hits, 3, "the half index was asked again");
            assert_eq!(game.lock().unwrap().walk_hits, 1, "the result is patched");
            {
                let mut g = game.lock().unwrap();
                g.version = 4;
                g.ids = (1..=100).collect();
            }
            assert_eq!(sync_once(&link, &store).await.artifacts, 100, "the sale is in");
            assert_eq!(game.lock().unwrap().walk_hits, 1, "the sale is patched");
        });
    }

    /// The same result, but the old list took a write after the stored
    /// ticket (an upgrade just before the battle ended): the bridge cannot
    /// vouch for it, and the new list does not hold that piece, so the sync
    /// walks the whole vault.
    #[test]
    fn a_change_hidden_before_the_list_was_replaced_walks_the_vault() {
        let (game, link, store) = fake_game((1..=100).collect());
        let rt = tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap();
        rt.block_on(async {
            sync_once(&link, &store).await;
            {
                let mut g = game.lock().unwrap();
                g.version = 2;
                g.ids = (1..=102).collect();
                g.answers.push_back(json!({ "session": "L:10", "ticket": "L:10:2",
                    "ids": (1..=102).collect::<Vec<i64>>(), "inbox": [], "updated": [101, 102] }));
            }
            assert_eq!(sync_once(&link, &store).await.artifacts, 102);
            assert_eq!(game.lock().unwrap().walk_hits, 2, "the whole vault is read");
        });
    }

    /// Two index answers chain only while each knew the ticket before it.
    #[test]
    fn index_answers_chain_back_to_the_first_ticket() {
        let answer = |session: &str, relative: bool, continues: Option<&str>, updated: Vec<i64>| {
            gamelink::ArtifactIndex {
                session: session.into(),
                ticket: format!("{session}:1"),
                relative,
                continues: continues.map(str::to_owned),
                updated,
                ..Default::default()
            }
        };
        let both = chain_index(
            answer("L:9", true, Some("L:8"), vec![3]),
            answer("L:10", true, Some("L:9"), vec![11, 3]),
        );
        assert_eq!((both.session.as_str(), both.ticket.as_str()), ("L:10", "L:10:1"));
        assert_eq!(both.updated, vec![3, 11]);
        assert!(carries_over(&both, "L:8"));
        let same =
            chain_index(answer("L:8", true, None, vec![]), answer("L:8", true, None, vec![]));
        assert!(same.relative && same.continues.is_none(), "one list all along");
        let broken = chain_index(
            answer("L:9", true, Some("L:8"), vec![]),
            answer("L:10", false, None, vec![]),
        );
        assert!(!carries_over(&broken, "L:8"), "the second answer did not know the ticket");
    }

    /// A half-rebuilt piece list must not empty the store: the patch that
    /// dropped 2888 of 4713 pieces is refused, an ordinary sale is not.
    #[test]
    fn a_patch_never_drops_a_large_share_of_the_vault() {
        assert!(!drop_is_believable(4713, 2888), "the half-rebuilt list");
        assert!(!drop_is_believable(4713, 1063), "a big sale goes to the whole read too");
        assert!(drop_is_believable(4713, 49), "an ordinary sale");
        assert!(drop_is_believable(4713, 0));
    }

    /// The whole-read log line reads the frame rate off two pump reads.
    #[test]
    fn a_whole_read_names_its_frame_rate() {
        let before = json!({ "frames": 100, "items": 100 });
        let after = json!({ "frames": 1060, "items": 1060 });
        let line = pump_cost(Some(&before), Some(&after), std::time::Duration::from_secs(40));
        assert_eq!(line, "walk 40.0s, 960 frames (24/s), 960 hops");
        let unread = pump_cost(None, Some(&after), std::time::Duration::from_secs(40));
        assert_eq!(unread, "walk 40.0s, frame counts unread");
    }

    /// THE lag bug: a stored revision carries `readerVersion`, stamped when
    /// it was written, and a fresh probe never does. Compared as whole
    /// objects the two could never be equal, so "nothing changed" was never
    /// once true and every 3 s poll paid a full roster read on the game's
    /// main thread — ~355 ms of freeze per tick on a 1646-champion account,
    /// and far worse on a weaker PC.
    #[test]
    fn a_stored_revision_still_agrees_with_the_probe_that_made_it() {
        let probed = revision(4, 7000);
        // What the final write actually stores: the probe plus the tag.
        let mut stored = probed.clone();
        stored
            .as_object_mut()
            .unwrap()
            .insert(VAULT_READER_KEY.into(), Value::from(VAULT_READER_VERSION));

        assert!(
            revisions_agree(Some(&probed), Some(&stored)),
            "the reader tag is ours, not the game's — it cannot mean the account moved",
        );
    }

    /// The refresh REPLACES the rows it was given and leaves every other one
    /// exactly where it was — a patched vault has to be what a full walk would
    /// have written, or the counters it then stores assert a lie.
    #[test]
    fn a_refreshed_row_replaces_its_stored_copy_and_nothing_else() {
        let stored = json!({ "artifacts": [
            { "id": 1, "level": 4 },
            { "id": 2, "level": 8 },
            { "id": 3, "level": 12 },
        ]});
        let fresh = json!({ "artifacts": [{ "id": 2, "level": 16 }] });

        let out = merge_artifact_rows(&stored, &fresh);
        let rows = out.get("artifacts").and_then(Value::as_array).unwrap();

        assert_eq!(rows.len(), 3, "a replacement must not add or drop a row");
        assert_eq!(
            rows[1].get("level").and_then(Value::as_i64),
            Some(16),
            "the named row is fresh"
        );
        assert_eq!(rows[0].get("level").and_then(Value::as_i64), Some(4), "its neighbours stand");
        assert_eq!(rows[2].get("level").and_then(Value::as_i64), Some(12));
        // Stored ORDER survives: a reordered vault reads as a changed one to
        // `write_snapshots`, which would rewrite megabytes and drop the
        // frontend's decode cache — the cost this whole path exists to avoid.
        let ids: Vec<i64> =
            rows.iter().filter_map(|r| r.get("id").and_then(Value::as_i64)).collect();
        assert_eq!(ids, vec![1, 2, 3]);
    }

    /// A piece the stored vault never held — gear claimed out of the inbox by
    /// the equip itself — arrives rather than being dropped on the floor.
    #[test]
    fn a_piece_the_vault_did_not_hold_is_added() {
        let stored = json!({ "artifacts": [{ "id": 1, "level": 4 }] });
        let fresh = json!({ "artifacts": [{ "id": 9, "level": 1 }] });

        let out = merge_artifact_rows(&stored, &fresh);
        let ids: Vec<i64> = out
            .get("artifacts")
            .and_then(Value::as_array)
            .unwrap()
            .iter()
            .filter_map(|r| r.get("id").and_then(Value::as_i64))
            .collect();

        assert_eq!(ids, vec![1, 9], "the new piece lands after the stored ones");
    }

    /// The refresh advances the very counters `capture_fingerprint` is built
    /// from, so it has to carry the capture stamps with it — for the
    /// champions it did not re-gear, and ONLY those.
    ///
    /// Left alone, every stamp would name the old counters, nothing would
    /// repair it (the next sync sees `exact_same` and returns
    /// `stored_report` without re-stamping), and every champion picked before
    /// `FULL_READ_MAX_AGE_MS` would pay the full oracle re-capture — a
    /// roster's worth of them, to save one vault walk.
    #[test]
    fn a_refresh_carries_the_captures_of_everyone_it_did_not_re_gear() {
        let s = store();
        let vault = json!({ "artifacts": [
            { "id": 1, "level": 4 },
            { "id": 2, "level": 8 },
        ]});
        // Hero 7 wears piece 1 and is untouched; hero 8's piece 2 is the one
        // the equip just moved onto her.
        let champions = json!({ "champions": [
            { "id": 7, "artifacts": { "1": 1 } },
            { "id": 8, "artifacts": { "1": 2 } },
        ]});
        let old = revision(4, 7000);
        let pieces = pieces_by_id(&vault);
        let rows = champions.get("champions").and_then(Value::as_array).unwrap();
        let stamp_of = |row: &Value, type_id: i64| {
            let fp = capture_fingerprint(Some(&old), 0, type_id);
            capture_stamp(fp, Some(&capture_inputs(row, &pieces)), 1_000)
        };
        let sheets = json!({ "base": {}, "total": {}, "artifacts": {} });
        // The league is stored as the game's NAME, exactly as a sync writes it
        // — the enum VALUE the fingerprint carries is passed in separately. A
        // fixture holding a number here hid that the two are different things.
        let bonuses = json!({
            "league": "Gold",
            "heroes": { "7": sheets, "8": sheets },
            CAPTURE_FP_KEY: {
                "7": stamp_of(&rows[0], 70),
                "8": stamp_of(&rows[1], 80),
            },
        });
        write_snapshots(&s, "acct", None, &[(BONUSES_FAMILY, &bonuses)]).unwrap();

        // Hero 8's piece came back levelled — her worn digest no longer
        // matches, hero 7's is untouched.
        let patched = json!({ "artifacts": [
            { "id": 1, "level": 4 },
            { "id": 2, "level": 16 },
        ]});
        let now = revision(5, 7000);
        let out = restamp_captures(&s, "acct", &patched, &champions, &now, 0).unwrap();
        let tags = out.get(CAPTURE_FP_KEY).unwrap();

        assert_eq!(
            tags.get("7").and_then(|t| t.get("fp")),
            Some(&capture_fingerprint(Some(&now), 0, 70)),
            "an untouched champion keeps her skip: her fp names the new counters",
        );
        assert_eq!(
            tags.get("7").and_then(|t| t.get("atMs")).and_then(Value::as_i64),
            Some(1_000),
            "…without renewing its age — the one ceiling on what no counter sees",
        );
        assert_eq!(
            tags.get("8").and_then(|t| t.get("fp")),
            Some(&capture_fingerprint(Some(&old), 0, 80)),
            "the champion whose gear actually moved keeps the OLD fp and re-captures",
        );
    }

    /// …and `spend` still does not count. Silver and energy tick all through
    /// ordinary play, so they buy a read on the slower cadence rather than
    /// making every poll look like news.
    #[test]
    fn spending_alone_is_not_an_exact_change() {
        assert!(revisions_agree(Some(&revision(4, 7000)), Some(&revision(4, 9999))));
    }

    /// EVERY counter the probe reads is a wake-up signal — read off the probe
    /// itself, so a counter added to `read_revision` is covered here the
    /// moment it exists rather than when someone remembers a list. A missing
    /// side reads as changed: a redundant read is slow, a missed one shows a
    /// stale screen.
    #[test]
    fn any_counter_moving_is_news() {
        let base = revision(4, 7000);
        assert!(!revisions_agree(Some(&revision(5, 7000)), Some(&base)), "gear moved");

        for key in base.as_object().unwrap().keys().filter(|k| k.as_str() != REVISION_SPEND_KEY) {
            let mut moved = base.clone();
            let was = moved.get(key).and_then(Value::as_i64).unwrap();
            moved.as_object_mut().unwrap().insert(key.clone(), json!(was + 1));
            assert!(!revisions_agree(Some(&moved), Some(&base)), "{key} moved and was ignored");
        }

        // A counter the probe stopped answering is not the same reading
        // either — losing a signal must never read as "nothing happened".
        let mut short = base.clone();
        short.as_object_mut().unwrap().remove("heroRev");
        assert!(!revisions_agree(Some(&short), Some(&base)), "a counter went missing");

        assert!(!revisions_agree(None, Some(&base)), "an unreadable probe means read");
        assert!(!revisions_agree(Some(&base), None), "nothing stored means read");
    }

    /// What the per-champion capture is allowed to skip on, and what it must
    /// never skip on. The whole point of the gate is that picking a champion
    /// stops costing ~9 bridge round-trips when her sheets cannot have moved
    /// — so a gate that skips too eagerly shows stale stats, and one that
    /// skips too rarely is the slowness it exists to remove.
    #[test]
    fn a_capture_is_reused_only_while_nothing_it_depends_on_moved() {
        let base = capture_fingerprint(Some(&revision(4, 7000)), 3, 42);

        // The same game state reads the same, so the capture is skipped.
        assert_eq!(base, capture_fingerprint(Some(&revision(4, 7000)), 3, 42));

        // Gear moved: the artifact modification counter is the exact signal,
        // and gear is half of what a sheet IS.
        assert_ne!(base, capture_fingerprint(Some(&revision(5, 7000)), 3, 42));

        // Silver moved: the proxy for the in-place edits no counter can see
        // (levelling, a mastery re-spec — verified live to move
        // nothing else at all). Cheap to re-capture, and the alternative is
        // showing stats the champion no longer has.
        assert_ne!(base, capture_fingerprint(Some(&revision(4, 6000)), 3, 42));

        // Power moved with nothing paid: a level or a mastery the silver
        // proxy alone would have missed.
        let mut levelled = revision(4, 7000);
        levelled["power"] = json!(124087);
        assert_ne!(base, capture_fingerprint(Some(&levelled), 3, 42));

        // A different arena league folds different stats into the sheet.
        assert_ne!(base, capture_fingerprint(Some(&revision(4, 7000)), 4, 42));

        // A different type may capture a different SET of forms (Mythicals
        // add the metamorph `alt` sheets).
        assert_ne!(base, capture_fingerprint(Some(&revision(4, 7000)), 3, 43));

        // An unreadable probe must never match a stored fingerprint taken
        // from a readable one — a closed bridge falls through to the capture,
        // never to a false "nothing changed".
        assert_ne!(base, capture_fingerprint(None, 3, 42));
    }

    /// Energy ticks with every battle and champions MOVE constantly during
    /// ordinary play; neither changes one number on a stat sheet. Including
    /// them would re-capture the champion on screen every few seconds while
    /// the user farms, which is exactly the "we read way too often" this
    /// fingerprint exists to stop.
    #[test]
    fn farming_and_shuffling_the_roster_do_not_invalidate_a_capture() {
        let base = capture_fingerprint(Some(&revision(4, 7000)), 3, 42);

        let mut spent_energy = revision(4, 7000);
        spent_energy["spend"]["energy"] = json!(12);
        assert_eq!(base, capture_fingerprint(Some(&spent_energy), 3, 42));

        // A vault <-> collection move shifts two location tallies and changes
        // no stat.
        let mut moved = revision(4, 7000);
        moved["heroInv"] = json!(9);
        moved["heroStore"] = json!(21);
        assert_eq!(base, capture_fingerprint(Some(&moved), 3, 42));
    }

    /// The fingerprint is a statement about the GAME, and is blind to the
    /// READER changing under it — teach `capture_oracle` a new field and every
    /// stored sheet lacks it while the game-side fingerprint sits still. Same
    /// trap `VAULT_READER_VERSION` exists for (inbox
    /// gear), so the tag must be part of what is compared.
    #[test]
    fn a_capture_reader_upgrade_expires_every_stored_fingerprint() {
        let fp = capture_fingerprint(Some(&revision(4, 7000)), 3, 42);
        assert_eq!(fp.get("readerVersion"), Some(&json!(CAPTURE_READER_VERSION)));

        // A fingerprint stored by an older reader differs, so it re-captures.
        let mut older = fp.clone();
        older["readerVersion"] = json!(CAPTURE_READER_VERSION - 1);
        assert_ne!(fp, older);
    }

    /// The fingerprint must never outlive the sheets it describes: a tag
    /// pointing at a hero the bonuses snapshot no longer carries would skip
    /// the capture and leave the optimizer with nothing to show.
    #[test]
    fn a_fingerprint_without_its_sheets_is_not_an_answer() {
        let s = store();
        let fp = capture_fingerprint(Some(&revision(4, 7000)), 3, 42);
        let bonuses = json!({
            "league": "Gold",
            "heroes": {},
            CAPTURE_FP_KEY: { "7": { "fp": fp, "atMs": 1 } },
        });
        write_snapshots(&s, "acct", None, &[("bonuses", &bonuses)]).unwrap();

        assert!(read_stamped_capture(&s, "acct", 7).is_none());
    }

    /// A capture that FAILED serializes with every sheet null and an `error`,
    /// so presence alone cannot tell it from a real one. Reusing it would show
    /// the optimizer nothing for the whole `CAPTURE_MAX_AGE_MS` window — and
    /// past it, if no counter moves — where NOT reusing it costs one retry.
    /// The sync's own `reusable_sheets` already refuses one; the skip gate
    /// must too.
    #[test]
    fn a_failed_capture_is_never_reused() {
        let s = store();
        let fp = capture_fingerprint(Some(&revision(4, 7000)), 3, 42);
        let failed = json!({
            "base": Value::Null,
            "total": Value::Null,
            "artifacts": Value::Null,
            "error": "calculator returned null",
        });
        assert!(!capture_is_complete(&failed));
        let bonuses = json!({
            "league": "Gold",
            "heroes": { "7": failed },
            // A tag an older build could have left on it.
            CAPTURE_FP_KEY: { "7": { "fp": fp, "atMs": 1 } },
        });
        write_snapshots(&s, "acct", None, &[("bonuses", &bonuses)]).unwrap();

        assert!(read_stamped_capture(&s, "acct", 7).is_none());
    }

    /// The round trip the skip path depends on: stamped sheets read back as
    /// exactly what a fresh capture returns, so the caller cannot tell a
    /// reuse from a capture.
    #[test]
    fn stamped_sheets_read_back_as_a_capture_would() {
        let s = store();
        let fp = capture_fingerprint(Some(&revision(4, 7000)), 3, 42);
        let sheets =
            json!({ "base": [1, 2, 3], "total": [4], "artifacts": [5], "masteryIds": [500001] });
        let bonuses = json!({
            "league": "Gold",
            "heroes": { "7": sheets },
            CAPTURE_FP_KEY: { "7": { "fp": fp, "atMs": 1234 } },
        });
        write_snapshots(&s, "acct", None, &[("bonuses", &bonuses)]).unwrap();

        let stamped = read_stamped_capture(&s, "acct", 7).unwrap();
        assert_eq!(stamped.fp, fp);
        assert_eq!(stamped.at_ms, 1234);
        // The sheets ride out of the SAME read as the stamp, so the skip path
        // cannot pair a fingerprint with a different generation's sheets.
        assert_eq!(stamped.sheets, sheets);

        // A champion who was never captured has no tag to reuse.
        assert!(read_stamped_capture(&s, "acct", 8).is_none());
    }

    /// A `/champions` row as the sweep digests it.
    fn champion_row(level: i64, worn: &[(&str, i64)]) -> Value {
        let mut artifacts = serde_json::Map::new();
        for (slot, id) in worn {
            artifacts.insert((*slot).to_string(), json!(id));
        }
        json!({
            "id": 42,
            "typeId": 7496,
            "level": level,
            "grade": 6,
            "artifacts": artifacts,
            "masteries": [],
        })
    }

    fn vault(pieces: &[Value]) -> Value {
        json!({ "artifacts": pieces })
    }

    /// The sweep's diff base is what the sheets were computed FROM, kept
    /// beside them — not "the previous row" read back from a family the same
    /// sync had already overwritten. That diff never fired: a champion
    /// levelled 20→60 after her first capture kept her level-20 sheets, and
    /// two copies of Taras scored one config a factor of five apart.
    #[test]
    fn sheets_are_reused_only_for_the_row_and_gear_they_were_computed_from() {
        let v = vault(&[json!({ "id": 9, "kindId": 1, "level": 12 })]);
        let then = capture_inputs(&champion_row(20, &[("1", 9)]), &pieces_by_id(&v));
        let sheets = json!({ "base": {}, "total": {}, "artifacts": {} });
        let tag = capture_stamp(json!({}), Some(&then), 1);
        // Same row, same gear: the stored sheets answer.
        assert!(reusable_sheets(Some(&tag), Some(&sheets), &then, true).is_some());
        // She levelled: the row moved, and the sheets describe who she was.
        let levelled = capture_inputs(&champion_row(60, &[("1", 9)]), &pieces_by_id(&v));
        assert!(reusable_sheets(Some(&tag), Some(&sheets), &levelled, true).is_none());
        // Her worn piece was upgraded in place: the row is byte-identical,
        // her gear is not.
        let upgraded = vault(&[json!({ "id": 9, "kindId": 1, "level": 16 })]);
        let regeared = capture_inputs(&champion_row(20, &[("1", 9)]), &pieces_by_id(&upgraded));
        assert_eq!(regeared.row, then.row);
        assert!(reusable_sheets(Some(&tag), Some(&sheets), &regeared, true).is_none());
        // A league promotion folds into every sheet.
        assert!(reusable_sheets(Some(&tag), Some(&sheets), &then, false).is_none());
        // A stamp naming no inputs (an older build's) is not an answer…
        let bare = capture_stamp(json!({}), None, 1);
        assert!(reusable_sheets(Some(&bare), Some(&sheets), &then, true).is_none());
        // …and neither is a failed capture, whatever its stamp says.
        let failed = json!({ "base": null, "total": null, "artifacts": null, "error": "x" });
        assert!(reusable_sheets(Some(&tag), Some(&failed), &then, true).is_none());
    }

    /// A reused sheet keeps the time the game was actually asked, so the pick
    /// path's age ceiling can expire; re-dating it every sync (every few
    /// seconds on a live poll) had kept every blind spot open indefinitely.
    #[test]
    fn a_reused_sheet_keeps_its_original_capture_time() {
        let prev = json!({ "fp": {}, "atMs": 1000 });
        assert_eq!(stamp_time(Some(&prev), true, 5000), 1000);
        assert_eq!(stamp_time(Some(&prev), false, 5000), 5000);
        // Reused with no dated tag to inherit from: now is the honest answer.
        assert_eq!(stamp_time(None, true, 5000), 5000);
    }

    /// The pick gate skips the capture only for the row the sheets were taken
    /// from: a level or a respec moves the row and no counter, and the
    /// tag's fingerprint alone would have said "unchanged".
    #[test]
    fn a_pick_reuses_sheets_only_for_the_row_they_were_taken_from() {
        let fp = capture_fingerprint(Some(&revision(4, 7000)), 3, 42);
        let row = row_digest(&champion_row(60, &[]));
        let stamped = StampedCapture {
            sheets: json!({}),
            fp: fp.clone(),
            at_ms: 1000,
            row: Some(row.clone()),
        };
        assert!(stamp_answers(&stamped, &fp, Some(&row), 1000 + CAPTURE_MAX_AGE_MS - 1));
        // Past the ceiling, a moved fingerprint, or another row: ask the game.
        assert!(!stamp_answers(&stamped, &fp, Some(&row), 1000 + CAPTURE_MAX_AGE_MS));
        let moved = capture_fingerprint(Some(&revision(5, 7000)), 3, 42);
        assert!(!stamp_answers(&stamped, &moved, Some(&row), 1000));
        let other = row_digest(&champion_row(20, &[]));
        assert!(!stamp_answers(&stamped, &fp, Some(&other), 1000));
        // A tag without a row (an older build's), or no stored row to check
        // it against, never skips.
        let bare = StampedCapture { row: None, ..stamped.clone() };
        assert!(!stamp_answers(&bare, &fp, Some(&row), 1000));
        assert!(!stamp_answers(&stamped, &fp, None, 1000));
        // The tag round-trips through the store with its row.
        let s = store();
        let inputs = CaptureInputs { row: row.clone(), worn: "w".into() };
        let bonuses = json!({
            "league": "Gold",
            "heroes": { "7": { "base": [1], "total": [2], "artifacts": [3] } },
            CAPTURE_FP_KEY: { "7": capture_stamp(fp.clone(), Some(&inputs), 1000) },
        });
        write_snapshots(&s, "acct", None, &[("bonuses", &bonuses)]).unwrap();
        let back = read_stamped_capture(&s, "acct", 7).unwrap();
        assert_eq!(back.row.as_deref(), Some(row.as_str()));
    }

    /// Reads the rows back the way `store_get` assembles them.
    fn presets_of(s: &Store, account: &str) -> Vec<(String, String, Option<i64>, Value)> {
        let conn = s.conn.lock().unwrap();
        let mut stmt = conn
            .prepare(
                "SELECT id, name, champion_id, json FROM presets
                 WHERE account_id = ?1 ORDER BY updated_ms DESC",
            )
            .unwrap();
        let rows = stmt
            .query_map([account], |r| {
                let raw: String = r.get(3)?;
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, Option<i64>>(2)?,
                    serde_json::from_str::<Value>(&raw).unwrap_or(Value::Null),
                ))
            })
            .unwrap()
            .collect::<Result<Vec<_>, _>>()
            .unwrap();
        rows
    }

    #[test]
    fn preset_round_trips_with_its_saved_run() {
        let s = store();
        // The payload is opaque frontend JSON — the point of the test is that
        // a config's RESULTS survive the trip, so a saved build can be
        // re-opened and equipped later.
        let payload = json!({
            "championName": "Titus Blackplume",
            "settings": {"ehpPriority": 100},
            "run": {"championId": 7, "builds": [{"score": 1.0, "piece_ids": [11, 12]}]},
        });
        s.put_preset("acc", "cfg-1", "DT tank", Some(7), &payload).unwrap();
        let rows = presets_of(&s, "acc");
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].1, "DT tank");
        assert_eq!(rows[0].2, Some(7));
        assert_eq!(rows[0].3["run"]["builds"][0]["piece_ids"][1], json!(12));
    }

    #[test]
    fn saving_the_same_id_overwrites_instead_of_duplicating() {
        let s = store();
        s.put_preset("acc", "cfg-1", "First", Some(7), &json!({"settings": {}})).unwrap();
        s.put_preset("acc", "cfg-1", "Renamed", None, &json!({"settings": {"form": 2}})).unwrap();
        let rows = presets_of(&s, "acc");
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].1, "Renamed");
        // A portable config drops its champion pin.
        assert_eq!(rows[0].2, None);
        assert_eq!(rows[0].3["settings"]["form"], json!(2));
    }

    #[test]
    fn presets_are_per_account_and_delete_one_at_a_time() {
        let s = store();
        s.put_preset("a", "cfg-1", "Mine", None, &json!({})).unwrap();
        s.put_preset("a", "cfg-2", "Also mine", None, &json!({})).unwrap();
        s.put_preset("b", "cfg-1", "Theirs", None, &json!({})).unwrap();
        s.drop_preset("a", "cfg-1").unwrap();
        assert_eq!(presets_of(&s, "a").len(), 1);
        // Same id under another account is a different config and stays.
        assert_eq!(presets_of(&s, "b").len(), 1);
    }

    #[test]
    fn last_run_is_one_row_per_champion_and_the_newest_wins() {
        let s = store();
        s.put_run("acc", 7, &json!({"builds": [1], "finishedMs": 1})).unwrap();
        s.put_run("acc", 7, &json!({"builds": [1, 2], "finishedMs": 2})).unwrap();
        s.put_run("acc", 9, &json!({"builds": [3], "finishedMs": 3})).unwrap();
        let conn = s.conn.lock().unwrap();
        let n: i64 = conn
            .query_row("SELECT count(*) FROM runs WHERE account_id = 'acc'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 2, "one row per champion");
        let raw: String = conn
            .query_row(
                "SELECT json FROM runs WHERE account_id = 'acc' AND champion_id = 7",
                [],
                |r| r.get(0),
            )
            .unwrap();
        let v: Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(v["finishedMs"], json!(2), "a fresh run replaces the old one");
    }

    #[test]
    fn stage_tuning_is_one_row_per_stage_and_shared_across_accounts() {
        let s = store();
        let first = json!([{"slot": 0, "type_id": 23456, "percent": {"Health": 4.91}, "flat": {}}]);
        s.put_stage_tuning(2199013, &first.to_string()).unwrap();
        // Re-observing the same stage confirms rather than accumulates — the
        // modifiers are stable, so a second fight must not add a second row.
        let again = json!([{"slot": 0, "type_id": 23456, "percent": {"Health": 5.5}, "flat": {}}]);
        s.put_stage_tuning(2199013, &again.to_string()).unwrap();
        s.put_stage_tuning(2199027, &first.to_string()).unwrap();

        let rows = s.stage_tuning();
        assert_eq!(rows.len(), 2, "one row per stage, not per observation");
        let stored = rows.iter().find(|(id, _)| *id == 2199013).unwrap();
        let v: Value = serde_json::from_str(&stored.1).unwrap();
        assert_eq!(
            v[0]["percent"]["Health"],
            json!(5.5),
            "the newer reading wins — a disagreement means the game changed"
        );
    }

    // ---- optimizer history ------------------------------------------------

    /// The ids of the account's history, newest first — what the pick list
    /// shows.
    fn history_ids(s: &Store, account: &str, cap: usize) -> Vec<String> {
        s.history_rows(account, cap)
            .unwrap()
            .iter()
            .map(|r| r["id"].as_str().unwrap().to_owned())
            .collect()
    }

    /// The same run pressed twice is ONE history row (the newer), while a
    /// different setup on the same champion — and the same setup on another
    /// champion — each keep their own.
    #[test]
    fn history_lists_a_setup_once_per_champion() {
        let s = store();
        let ehp = json!({"ehpPriority": 100, "stats": []});
        let dmg = json!({"ehpPriority": 0, "stats": [], "damage": {"priority": 100}});
        s.put_history("acc", "h1", 7, &ehp, &json!({"n": 1}), &json!({}), 1000).unwrap();
        s.put_history("acc", "h2", 7, &dmg, &json!({"n": 2}), &json!({}), 1000).unwrap();
        s.put_history("acc", "h3", 9, &ehp, &json!({"n": 3}), &json!({}), 1000).unwrap();
        // The eHP run on champion 7 again — replaces h1, lands on top.
        s.put_history("acc", "h4", 7, &ehp, &json!({"n": 4}), &json!({}), 1000).unwrap();
        assert_eq!(history_ids(&s, "acc", 1000), vec!["h4", "h3", "h2"]);
        // The full entry and the list's meta are separate payloads.
        assert_eq!(s.history_rows("acc", 1000).unwrap()[0]["meta"]["n"], json!(4));
        assert!(s.history_entry("acc", "h1").unwrap().is_none(), "replaced");
        assert!(s.history_entry("acc", "h4").unwrap().is_some());
    }

    /// The setup key reads the settings' CONTENT: two documents that spell the
    /// same settings with their keys in another order are one setup.
    #[test]
    fn history_setup_key_ignores_key_order() {
        let a: Value =
            serde_json::from_str(r#"{"stats":[{"priority":1,"min":null}],"form":1}"#).unwrap();
        let b: Value =
            serde_json::from_str(r#"{"form":1,"stats":[{"min":null,"priority":1}]}"#).unwrap();
        assert_eq!(history_setup_key(7, &a), history_setup_key(7, &b));
        // …but the champion is part of it, and so is any value.
        assert_ne!(history_setup_key(7, &a), history_setup_key(8, &a));
        let c: Value =
            serde_json::from_str(r#"{"form":2,"stats":[{"min":null,"priority":1}]}"#).unwrap();
        assert_ne!(history_setup_key(7, &a), history_setup_key(7, &c));
    }

    /// The cap drops the OLDEST, and only when a run is added or the list is
    /// read — writing a smaller cap is not one of those moments, so nothing
    /// here simulates it: `history_rows` is the read that applies it.
    #[test]
    fn history_keeps_the_newest_up_to_the_cap() {
        let s = store();
        for i in 0..5 {
            let setup = json!({"stats": [], "ehpPriority": i});
            s.put_history("acc", &format!("h{i}"), 7, &setup, &json!({}), &json!({}), 3).unwrap();
        }
        assert_eq!(history_ids(&s, "acc", 3), vec!["h4", "h3", "h2"], "added under cap 3");
        // Reading with a LOWER cap (the Settings number went down since) trims
        // to it — and to the newest.
        assert_eq!(history_ids(&s, "acc", 2), vec!["h4", "h3"]);
        assert!(s.history_entry("acc", "h2").unwrap().is_none());
        // Deleting by id, and other accounts untouched.
        s.put_history("b", "h1", 7, &json!({}), &json!({}), &json!({}), 10).unwrap();
        s.drop_history("acc", &["h4".to_owned()]).unwrap();
        assert_eq!(history_ids(&s, "acc", 10), vec!["h3"]);
        assert_eq!(history_ids(&s, "b", 10), vec!["h1"]);
    }

    /// A locked row is refused by BOTH shapes of delete — its own ✕ (one id)
    /// and Clear all (every id) — and the answer says how many actually went,
    /// so the UI can report what it left behind.
    #[test]
    fn a_locked_run_survives_every_delete() {
        let s = store();
        for i in 0..3 {
            let setup = json!({"stats": [], "ehpPriority": i});
            s.put_history("acc", &format!("h{i}"), 7, &setup, &json!({}), &json!({}), 10).unwrap();
        }
        s.set_history_locked("acc", "h1", true).unwrap();
        // The row's own ✕ on the locked one: refused, nothing removed.
        assert_eq!(s.drop_history("acc", &["h1".to_owned()]).unwrap(), 0);
        assert!(s.history_entry("acc", "h1").unwrap().is_some());
        // Clear all hands over every id; only the unlocked two go.
        let all: Vec<String> = ["h0", "h1", "h2"].iter().map(|s| (*s).to_owned()).collect();
        assert_eq!(s.drop_history("acc", &all).unwrap(), 2);
        assert_eq!(history_ids(&s, "acc", 10), vec!["h1"]);
        // Unlocking hands it back to the ordinary rules.
        s.set_history_locked("acc", "h1", false).unwrap();
        assert_eq!(s.drop_history("acc", &["h1".to_owned()]).unwrap(), 1);
        assert!(history_ids(&s, "acc", 10).is_empty());
    }

    /// Locked rows sit OUTSIDE the cap: they are never trimmed, and they do
    /// not use up one of its places either — so the cap keeps meaning "this
    /// many working rows" however many runs are pinned.
    #[test]
    fn the_cap_neither_trims_nor_counts_locked_runs() {
        let s = store();
        s.put_history("acc", "keep", 7, &json!({"pin": true}), &json!({}), &json!({}), 10).unwrap();
        s.set_history_locked("acc", "keep", true).unwrap();
        for i in 0..4 {
            let setup = json!({"stats": [], "ehpPriority": i});
            s.put_history("acc", &format!("h{i}"), 7, &setup, &json!({}), &json!({}), 2).unwrap();
        }
        // Cap 2 governs the unlocked rows only; the pin is extra, not one of
        // the two, and the oldest unlocked ones still fell off.
        assert_eq!(history_ids(&s, "acc", 2), vec!["h3", "h2", "keep"]);
        // Even a cap of 1 cannot reach it.
        assert_eq!(history_ids(&s, "acc", 1), vec!["h3", "keep"]);
    }

    /// Re-running a pinned setup REPLACES its row — fresh results win — but
    /// the replacement inherits the pin: the lock belongs to the setup slot,
    /// not to the particular run that was sitting in it.
    #[test]
    fn re_running_a_locked_setup_keeps_it_locked() {
        let s = store();
        let ehp = json!({"ehpPriority": 100, "stats": []});
        s.put_history("acc", "first", 7, &ehp, &json!({"n": 1}), &json!({}), 10).unwrap();
        s.set_history_locked("acc", "first", true).unwrap();
        // The same setup again: one row, the newer entry…
        s.put_history("acc", "second", 7, &ehp, &json!({"n": 2}), &json!({}), 10).unwrap();
        assert_eq!(history_ids(&s, "acc", 10), vec!["second"]);
        assert_eq!(s.history_rows("acc", 10).unwrap()[0]["meta"]["n"], json!(2));
        // …still pinned, so Clear all leaves it.
        assert_eq!(s.history_rows("acc", 10).unwrap()[0]["locked"], json!(true));
        assert_eq!(s.drop_history("acc", &["second".to_owned()]).unwrap(), 0);
        assert_eq!(history_ids(&s, "acc", 10), vec!["second"]);
    }

    /// Re-using an EXISTING id under a different setup takes the row down the
    /// `ON CONFLICT` branch instead of the delete-then-insert one, and that
    /// branch must not drop the pin: the row is not found by the
    /// delete-by-setup_key, so a plain assignment would clear a lock nobody
    /// asked to remove. Ids embed a millisecond, so two runs of the same
    /// champion in one tick collide — and the store API takes a caller's id
    /// regardless.
    #[test]
    fn re_using_a_locked_rows_id_under_another_setup_keeps_the_pin() {
        let s = store();
        let first = json!({"ehpPriority": 100, "stats": []});
        let second = json!({"ehpPriority": 50, "stats": []});
        s.put_history("acc", "same-id", 7, &first, &json!({"n": 1}), &json!({}), 10).unwrap();
        s.set_history_locked("acc", "same-id", true).unwrap();
        // Same id, different setup: the conflict branch, not the replace.
        s.put_history("acc", "same-id", 7, &second, &json!({"n": 2}), &json!({}), 10).unwrap();
        assert_eq!(s.history_rows("acc", 10).unwrap()[0]["meta"]["n"], json!(2), "newer entry");
        assert_eq!(
            s.history_rows("acc", 10).unwrap()[0]["locked"],
            json!(true),
            "the pin survived an id collision"
        );
        assert_eq!(s.drop_history("acc", &["same-id".to_owned()]).unwrap(), 0);
        // And unlocking still works — MAX must not make a pin permanent.
        s.set_history_locked("acc", "same-id", false).unwrap();
        assert_eq!(s.drop_history("acc", &["same-id".to_owned()]).unwrap(), 1);
    }

    /// An UNpinned setup re-run must not pick a pin up from anywhere — the
    /// inheritance is per setup slot, not per champion or account.
    #[test]
    fn re_running_an_unlocked_setup_stays_unlocked() {
        let s = store();
        let pinned = json!({"ehpPriority": 100, "stats": []});
        let other = json!({"ehpPriority": 50, "stats": []});
        s.put_history("acc", "pin", 7, &pinned, &json!({}), &json!({}), 10).unwrap();
        s.set_history_locked("acc", "pin", true).unwrap();
        s.put_history("acc", "a", 7, &other, &json!({}), &json!({}), 10).unwrap();
        s.put_history("acc", "b", 7, &other, &json!({}), &json!({}), 10).unwrap();
        assert_eq!(s.history_rows("acc", 10).unwrap()[0]["locked"], json!(false));
        assert_eq!(s.drop_history("acc", &["b".to_owned()]).unwrap(), 1);
    }

    // -----------------------------------------------------------------------
    // profile bundle round-trip
    // -----------------------------------------------------------------------

    /// An authored write marks the profile dirty; a failed one does not, and
    /// clearing only clears what the save actually captured.
    #[test]
    fn an_authored_write_marks_the_profile_dirty() {
        let s = store();
        assert!(s.pending_changes().is_none(), "a fresh store owes nothing");

        s.authored_write(|| s.put_family("acc", TAGS_FAMILY, r#"{"a":1}"#)).unwrap();
        let first = s.pending_changes().expect("a write is pending");

        // A FAILED write is not a change, so it must not keep the loop busy.
        let s2 = store();
        let _ = s2.authored_write(|| Err::<(), String>("no".into()));
        assert!(s2.pending_changes().is_none(), "a failure marks nothing");

        // A save that covered everything clears the debt outright.
        s.clear_changes_through(first.last_ms);
        assert!(s.pending_changes().is_none());

        // But an edit made WHILE the write was in flight survives it: the
        // save was built before that edit existed and does not contain it.
        s.authored_write(|| s.put_family("acc", TAGS_FAMILY, r#"{"a":2}"#)).unwrap();
        let pending = s.pending_changes().unwrap();
        s.clear_changes_through(pending.last_ms - 1);
        assert!(s.pending_changes().is_some(), "an edit the save did not capture stays pending",);
    }

    /// Re-saving what is already stored changes no row, so it neither marks
    /// the profile dirty nor moves the row's content tag — the autosave has
    /// nothing to write and the frontend's decode cache stays valid.
    #[test]
    fn an_unchanged_authored_write_marks_nothing() {
        let s = store();
        let run = json!({"builds": [1]});
        let preset = json!({"k": 1});
        s.authored_write(|| s.put_family("acc", TAGS_FAMILY, r#"{"a":1}"#)).unwrap();
        s.authored_write(|| s.put_run("acc", 7, &run)).unwrap();
        s.authored_write(|| s.put_preset("acc", "p1", "One", Some(7), &preset)).unwrap();
        s.clear_changes_through(i64::MAX);
        let tag = s.family_tag("acc", TAGS_FAMILY);

        s.authored_write(|| s.put_family("acc", TAGS_FAMILY, r#"{"a":1}"#)).unwrap();
        s.authored_write(|| s.put_run("acc", 7, &run)).unwrap();
        s.authored_write(|| s.put_preset("acc", "p1", "One", Some(7), &preset)).unwrap();
        assert!(s.pending_changes().is_none(), "identical saves owe the profile nothing");
        assert_eq!(s.family_tag("acc", TAGS_FAMILY), tag, "the content tag did not move");

        // Any one column that differs is a change again — a rename included.
        s.authored_write(|| s.put_preset("acc", "p1", "Renamed", Some(7), &preset)).unwrap();
        assert!(s.pending_changes().is_some(), "a renamed config is a change");
    }

    /// The souls a sync wrote read back as rows; an account no sync read
    /// souls for has none.
    #[test]
    fn stored_souls_read_back_what_the_sync_wrote() {
        let s = store();
        assert!(souls_in(&s.family_value("acc", SOULS_FAMILY)).is_empty());
        let souls = json!({"souls": [
            {"id": 15412340, "grade": 5, "rarity": 4, "baseTypeId": 12340, "count": 2}
        ]});
        write_snapshots(&s, "acc", None, &[(SOULS_FAMILY, &souls)]).unwrap();
        let rows = souls_in(&s.family_value("acc", SOULS_FAMILY));
        assert_eq!(rows.len(), 1);
        assert_eq!((rows[0].base_type_id, rows[0].grade, rows[0].count), (12340, 5, 2));
    }

    #[test]
    fn xp_inside_the_level_does_not_expire_a_capture() {
        let row = json!({"id": 1, "level": 5, "grade": 2});
        assert_eq!(
            row_digest(&row),
            row_digest(&json!({"id": 1, "level": 5, "grade": 2, "xp": 70}))
        );
        assert_ne!(
            row_digest(&row),
            row_digest(&json!({"id": 1, "level": 6, "grade": 2, "xp": 0}))
        );
    }

    #[test]
    fn a_forced_reread_replaces_asked_rows_drops_the_gone_and_adds_the_new() {
        let stored = json!({"champions": [
            {"id": 1, "level": 1}, {"id": 2, "level": 5}, {"id": 3, "level": 9}
        ]});
        let fresh = [json!({"id": 2, "level": 6}), json!({"id": 4, "level": 1})];
        let merged = merge_champion_rows(&stored, &[2, 3, 4], &fresh).unwrap();
        assert_eq!(
            merged,
            json!({"champions": [
                {"id": 1, "level": 1}, {"id": 2, "level": 6}, {"id": 4, "level": 1}
            ]})
        );
        assert!(merge_champion_rows(&Value::Null, &[1], &fresh).is_none(), "nothing stored");
    }

    /// The quiet re-read's compare: an identical family is skipped whether
    /// the in-memory entry is warm or cold, and a write by another path
    /// (here a direct UPDATE, as a stat capture or import would do) is never
    /// mistaken for "identical" by a stale entry.
    #[test]
    fn write_snapshots_skips_identical_families_with_a_cold_or_warm_cache() {
        let s = store();
        let vault = json!({"artifacts": [{"id": 1}]});
        assert!(write_snapshots(&s, "acc", None, &[(VAULT_FAMILY, &vault)]).unwrap());
        assert!(!write_snapshots(&s, "acc", None, &[(VAULT_FAMILY, &vault)]).unwrap(), "warm");
        s.seen.lock().unwrap().clear();
        assert!(!write_snapshots(&s, "acc", None, &[(VAULT_FAMILY, &vault)]).unwrap(), "cold");

        let tag = s.family_tag("acc", VAULT_FAMILY);
        s.conn
            .lock()
            .unwrap()
            .execute(
                "UPDATE snapshots SET json = ?3, updated_ms = ?4 WHERE account_id = ?1 AND family = ?2",
                rusqlite::params!["acc", VAULT_FAMILY, r#"{"artifacts":[{"id":2}]}"#, tag + 1],
            )
            .unwrap();
        assert!(
            write_snapshots(&s, "acc", None, &[(VAULT_FAMILY, &vault)]).unwrap(),
            "another writer moved the row: the old content is a change again"
        );
        assert_eq!(s.family_value("acc", VAULT_FAMILY), vault);
    }

    /// A quiet sync's report counts what is stored without parsing it.
    #[test]
    fn stored_report_counts_what_is_stored() {
        let s = store();
        let vault = json!({"artifacts": [{"id": 1}, {"id": 2}, {"id": 3}]});
        let roster = json!({"champions": [{"id": 4}]});
        let bonuses = json!({"league": "gold", "heroes": {"4": {}, "5": {}}});
        write_snapshots(
            &s,
            "acc",
            None,
            &[(VAULT_FAMILY, &vault), (ROSTER_FAMILY, &roster), (BONUSES_FAMILY, &bonuses)],
        )
        .unwrap();
        let r = stored_report(&s, "acc", None).unwrap();
        assert_eq!((r.artifacts, r.champions, r.oracle_ok, r.oracle_reused), (3, 1, 2, 2));
        assert_eq!(r.league, "gold");
        let empty = stored_report(&s, "nobody", None).unwrap();
        assert_eq!((empty.artifacts, empty.champions, empty.oracle_ok), (0, 0, 0));
        assert_eq!(empty.league, "");
    }

    /// Everything the user AUTHORED survives a round-trip into a fresh store —
    /// the whole point of the bundle. Each table is represented, so a column
    /// added to one without updating `export_account` shows up here.
    #[test]
    fn an_export_carries_every_authored_table_into_a_fresh_store() {
        let a = store();
        a.put_preset("acc", "p1", "Speed set", Some(7), &json!({"slots": 6})).unwrap();
        a.put_run("acc", 7, &json!({"score": 42})).unwrap();
        a.put_history(
            "acc",
            "h1",
            7,
            &json!({"ehpPriority": 100, "stats": []}),
            &json!({"meta": 1}),
            &json!({"builds": []}),
            10,
        )
        .unwrap();
        a.set_history_locked("acc", "h1", true).unwrap();
        {
            let conn = a.conn.lock().unwrap();
            conn.execute(
                "INSERT INTO builds (account_id, id, champion_id, name, locked, json, updated_ms)
                 VALUES ('acc', 'b1', 7, 'Best', 1, '{\"pieces\":[1]}', 500)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO settings (account_id, champion_id, json, updated_ms)
                 VALUES ('acc', 7, '{\"pinned\":true}', 500)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO snapshots (account_id, family, json, updated_ms)
                 VALUES ('acc', 'tags', '{\"champs\":{\"7\":[\"keep\"]}}', 500)",
                [],
            )
            .unwrap();
            // A game-read family that must NOT travel.
            conn.execute(
                "INSERT INTO snapshots (account_id, family, json, updated_ms)
                 VALUES ('acc', 'artifacts', '[1,2,3]', 500)",
                [],
            )
            .unwrap();
        }

        let doc = a.export_account("acc").unwrap();
        let b = store();
        let counts = b.import_account("acc", &doc, ImportMode::Merge).unwrap();
        assert!(counts.total() >= 6, "every table wrote: {counts:?}");

        // The authored rows are all there.
        assert_eq!(presets_of(&b, "acc").len(), 1);
        assert_eq!(b.champion_settings("acc").len(), 1);
        assert_eq!(b.family_value("acc", "tags")["champs"]["7"][0], json!("keep"));
        let hist = b.history_rows("acc", 10).unwrap();
        assert_eq!(hist.len(), 1);
        assert_eq!(hist[0]["locked"], json!(true), "a pin travels");
        assert_eq!(b.locked_build_piece_ids("acc"), vec![1], "locked build travels");

        // And the game-read family did not.
        assert_eq!(
            b.family_value("acc", "artifacts"),
            Value::Null,
            "the vault is re-read from the game, never carried"
        );
    }

    /// The merge is PER ROW and newest-wins: work done on this machine since
    /// the bundle was written survives importing it, and the bundle's newer
    /// rows land. This is what makes a two-PC handoff safe in both directions.
    #[test]
    fn importing_keeps_whichever_row_is_newer() {
        let far = store();
        far.put_preset("acc", "shared", "From PC-B", None, &json!({"v": "b"})).unwrap();
        far.put_preset("acc", "only-there", "Theirs", None, &json!({})).unwrap();
        let doc = far.export_account("acc").unwrap();

        let here = store();
        here.put_preset("acc", "shared", "From PC-A", None, &json!({"v": "a"})).unwrap();
        here.put_preset("acc", "only-here", "Mine", None, &json!({})).unwrap();
        // This machine's edit to the shared row is the NEWER one. Both stores
        // tag `now_ms()`, so the local row is pushed a minute into the
        // future rather than given a toy value that would lose to a real one.
        {
            let conn = here.conn.lock().unwrap();
            conn.execute(
                "UPDATE presets SET updated_ms = updated_ms + 60000 WHERE id = 'shared'",
                [],
            )
            .unwrap();
        }

        here.import_account("acc", &doc, ImportMode::Merge).unwrap();
        let names: std::collections::HashMap<String, String> =
            presets_of(&here, "acc").into_iter().map(|(id, name, _, _)| (id, name)).collect();

        assert_eq!(names.len(), 3, "nothing is deleted by an import");
        assert_eq!(names["shared"], "From PC-A", "the newer row wins, whichever side it is on");
        assert_eq!(names["only-here"], "Mine", "local-only work is untouched");
        assert_eq!(names["only-there"], "Theirs", "the bundle's own row lands");
    }

    /// The far machine's newer edit DOES overwrite an older local one —
    /// the other half of newest-wins.
    #[test]
    fn a_newer_bundle_row_overwrites_an_older_local_one() {
        let far = store();
        far.put_preset("acc", "shared", "Newer", None, &json!({})).unwrap();
        {
            let conn = far.conn.lock().unwrap();
            conn.execute("UPDATE presets SET updated_ms = updated_ms + 60000", []).unwrap();
        }
        let doc = far.export_account("acc").unwrap();

        let here = store();
        here.put_preset("acc", "shared", "Older", None, &json!({})).unwrap();

        here.import_account("acc", &doc, ImportMode::Merge).unwrap();
        assert_eq!(presets_of(&here, "acc")[0].1, "Newer");
    }

    /// A bundle carrying an account this machine has never synced still
    /// imports — the work has somewhere to hang even with no vault read yet.
    #[test]
    fn an_unknown_account_is_created_on_import() {
        let far = store();
        far.put_preset("new-acct", "p", "Theirs", None, &json!({})).unwrap();
        {
            // `put_preset` does not create the accounts row; the sync does.
            let conn = far.conn.lock().unwrap();
            conn.execute(
                "INSERT INTO accounts (account_id, label, last_sync_ms) VALUES ('new-acct', NULL, 1)",
                [],
            )
            .unwrap();
        }
        let doc = far.export_account("new-acct").unwrap();

        let here = store();
        assert!(here.all_account_ids().is_empty());
        here.import_account("new-acct", &doc, ImportMode::Merge).unwrap();
        assert_eq!(here.all_account_ids(), vec!["new-acct".to_string()]);
        assert_eq!(presets_of(&here, "new-acct").len(), 1);
    }
    /// A preset deleted on the far machine is gone here after the import —
    /// the deletion travels as a tombstone instead of the row coming back.
    #[test]
    fn a_far_deletion_removes_the_row_here() {
        let far = store();
        far.put_preset("acc", "gone", "Deleted there", None, &json!({})).unwrap();
        far.put_preset("acc", "kept", "Still there", None, &json!({})).unwrap();
        let here = store();
        here.import_account("acc", &far.export_account("acc").unwrap(), ImportMode::Merge).unwrap();
        assert_eq!(presets_of(&here, "acc").len(), 2);

        // Later: deleted on the far machine, bundle rewritten.
        {
            let conn = far.conn.lock().unwrap();
            conn.execute("UPDATE presets SET updated_ms = updated_ms - 60000", []).unwrap();
        }
        far.drop_preset("acc", "gone").unwrap();
        let counts = here
            .import_account("acc", &far.export_account("acc").unwrap(), ImportMode::Merge)
            .unwrap();

        let ids: Vec<String> = presets_of(&here, "acc").into_iter().map(|p| p.0).collect();
        assert_eq!(ids, vec!["kept"], "the deleted row went, the other stayed");
        assert_eq!(counts.deleted, 1);

        // And the tombstone now lives here too: a THIRD import of a bundle
        // that still carries the row does not resurrect it.
        let stale = store();
        stale.put_preset("acc", "gone", "Resurrected?", None, &json!({})).unwrap();
        {
            let conn = stale.conn.lock().unwrap();
            conn.execute("UPDATE presets SET updated_ms = updated_ms - 120000", []).unwrap();
        }
        here.import_account("acc", &stale.export_account("acc").unwrap(), ImportMode::Merge)
            .unwrap();
        assert_eq!(presets_of(&here, "acc").len(), 1, "an older copy stays buried");
    }

    /// A deletion in the SAME millisecond as the row's last edit removes the
    /// row: both stamps come from a millisecond clock, so the two can tie on
    /// a fast machine, and a tie is a clock artifact rather than an intent to
    /// keep. Pinned exactly here because the timing that produces it is not
    /// reproducible — the ordinary deletion test only ties by luck.
    #[test]
    fn a_deletion_tied_with_the_edit_still_removes_the_row() {
        let far = store();
        far.put_preset("acc", "gone", "Deleted there", None, &json!({})).unwrap();
        let here = store();
        here.import_account("acc", &far.export_account("acc").unwrap(), ImportMode::Merge).unwrap();
        far.drop_preset("acc", "gone").unwrap();

        // The tie the clock makes by accident, made on purpose: the tombstone
        // is dated to the exact millisecond the surviving row was last edited.
        let doc = {
            let mut doc = far.export_account("acc").unwrap();
            let conn = here.conn.lock().unwrap();
            let edited: i64 = conn
                .query_row("SELECT updated_ms FROM presets WHERE id = 'gone'", [], |r| r.get(0))
                .unwrap();
            doc["tombstones"][0][2] = json!(edited);
            doc
        };
        here.import_account("acc", &doc, ImportMode::Merge).unwrap();
        assert!(presets_of(&here, "acc").is_empty(), "a tie falls to the deletion");
    }

    /// An edit made AFTER the deletion, on the other side, is the newer
    /// intent: the row survives the tombstone, and writing it again here
    /// lifts the tombstone.
    #[test]
    fn an_edit_newer_than_the_deletion_survives_it() {
        let far = store();
        far.put_preset("acc", "p", "Theirs", None, &json!({})).unwrap();
        far.drop_preset("acc", "p").unwrap();
        let doc = far.export_account("acc").unwrap();

        let here = store();
        here.put_preset("acc", "p", "Edited here, later", None, &json!({})).unwrap();
        {
            let conn = here.conn.lock().unwrap();
            conn.execute("UPDATE presets SET updated_ms = updated_ms + 60000", []).unwrap();
        }
        here.import_account("acc", &doc, ImportMode::Merge).unwrap();
        assert_eq!(presets_of(&here, "acc")[0].1, "Edited here, later");

        // Re-creating a buried id is an edit too: the tombstone is lifted so
        // the next export carries the row, not the deletion.
        far.put_preset("acc", "p", "Back", None, &json!({})).unwrap();
        let doc = far.export_account("acc").unwrap();
        assert!(doc["tombstones"].as_array().unwrap().is_empty());
    }

    /// THE bug this mode exists for: restoring last week's backup has to put
    /// last week's tags back, on gear AND on champions.
    ///
    /// Tags are ONE snapshot row per account, so under newest-wins the
    /// local row is newer than any backup by definition and the restore wrote
    /// nothing while reporting success. Teams (the `teams` family, which carries
    /// the sections), the tasks doc and the run queue are the same shape and
    /// were lost the same way.
    #[test]
    fn restoring_a_backup_puts_the_old_tags_back() {
        let backup = store();
        backup
            .save_tags("acc", &json!({"champs": {"7": ["keeper"]}, "gear": {"42": ["sell"]}}))
            .unwrap();
        backup.put_family("acc", "teams", &json!({"teams": ["last week"]}).to_string()).unwrap();
        let doc = backup.export_account("acc").unwrap();

        // The live store's tags are NEWER — the ordinary case, since the
        // backup is a file written in the past.
        let here = store();
        here.save_tags("acc", &json!({"champs": {"9": ["oops"]}, "gear": {}})).unwrap();
        here.put_family("acc", "teams", &json!({"teams": ["today"]}).to_string()).unwrap();

        // Merge is the two-PC handoff, and it must NOT roll back.
        here.import_account("acc", &doc, ImportMode::Merge).unwrap();
        assert_eq!(
            here.family_value("acc", "tags")["champs"]["9"][0],
            json!("oops"),
            "a handoff keeps this machine's newer tags"
        );

        here.import_account("acc", &doc, ImportMode::Replace).unwrap();
        let tags = here.family_value("acc", "tags");
        assert_eq!(tags["champs"]["7"][0], json!("keeper"), "champion tags come back");
        assert_eq!(tags["gear"]["42"][0], json!("sell"), "gear tags come back");
        assert!(tags["champs"].get("9").is_none(), "the newer tags gave way");
        assert_eq!(
            here.family_value("acc", "teams")["teams"][0],
            json!("last week"),
            "teams (and the sections inside them) come back too"
        );
    }

    /// A rollback is a point in time: a row made AFTER the backup was taken
    /// goes, and one the backup carries lands however much older it is.
    #[test]
    fn restoring_a_backup_undoes_work_done_since() {
        let backup = store();
        backup.put_preset("acc", "old", "As it was", None, &json!({})).unwrap();
        let doc = backup.export_account("acc").unwrap();

        let here = store();
        here.put_preset("acc", "old", "Renamed since", None, &json!({})).unwrap();
        here.put_preset("acc", "new", "Made since", None, &json!({})).unwrap();

        here.import_account("acc", &doc, ImportMode::Replace).unwrap();
        let mut names: Vec<String> = presets_of(&here, "acc").into_iter().map(|p| p.1).collect();
        names.sort();
        assert_eq!(names, vec!["As it was".to_string()], "the account is as the backup left it");
    }

    /// A rollback restores a row DELETED since the backup — the case the
    /// tombstone ledger used to eat.
    ///
    /// The local deletion left a tombstone newer than the backup's copy of
    /// the row, so the row landed and `purge_buried` took it straight back
    /// out: a restore that reported success and restored nothing the user had
    /// deleted, which is half of what "put last week back" means.
    #[test]
    fn restoring_a_backup_brings_back_a_row_deleted_since() {
        let backup = store();
        backup.put_preset("acc", "p", "As it was", None, &json!({})).unwrap();
        let doc = backup.export_account("acc").unwrap();

        let here = store();
        here.put_preset("acc", "p", "As it was", None, &json!({})).unwrap();
        here.drop_preset("acc", "p").unwrap();

        here.import_account("acc", &doc, ImportMode::Replace).unwrap();
        assert_eq!(
            presets_of(&here, "acc").into_iter().map(|p| p.1).collect::<Vec<_>>(),
            vec!["As it was".to_string()],
            "the deletion happened after the backup, so the rollback undoes it too"
        );
    }

    /// …and MERGE still honours a local tombstone: this PC's deletion is
    /// owed to the other one, and the handoff must not resurrect the row.
    #[test]
    fn a_handoff_still_honours_this_machines_deletion() {
        let backup = store();
        backup.put_preset("acc", "p", "As it was", None, &json!({})).unwrap();
        let doc = backup.export_account("acc").unwrap();

        let here = store();
        here.put_preset("acc", "p", "As it was", None, &json!({})).unwrap();
        here.drop_preset("acc", "p").unwrap();

        here.import_account("acc", &doc, ImportMode::Merge).unwrap();
        assert!(presets_of(&here, "acc").is_empty(), "the deletion stands");
    }

    /// The rollback stays inside its lane: a family the GAME owns is re-read
    /// by a sync and was never in a bundle, so its absence must not delete
    /// it. Nor may one account's restore touch another's rows.
    #[test]
    fn a_rollback_spares_synced_families_and_other_accounts() {
        let backup = store();
        backup.save_tags("acc", &json!({"champs": {}})).unwrap();
        let doc = backup.export_account("acc").unwrap();

        let here = store();
        here.put_family("acc", "artifacts", &json!([1, 2, 3]).to_string()).unwrap();
        here.put_preset("other", "p", "Untouched", None, &json!({})).unwrap();

        here.import_account("acc", &doc, ImportMode::Replace).unwrap();
        assert_eq!(
            here.family_value("acc", "artifacts"),
            json!([1, 2, 3]),
            "the vault is the game's, not the bundle's to delete"
        );
        assert_eq!(presets_of(&here, "other").len(), 1, "another account is out of scope");
    }

    /// A pin outranks the rollback, the same way it outranks every other
    /// cleanup: "never lose this" is the stronger statement.
    #[test]
    fn a_rollback_keeps_pinned_history() {
        let backup = store();
        let doc = backup.export_account("acc").unwrap();

        let here = store();
        {
            let conn = here.conn.lock().unwrap();
            conn.execute(
                "INSERT INTO optimizer_history
                   (account_id, id, champion_id, setup_key, meta, json, finished_ms, locked)
                 VALUES ('acc', 'pinned', 7, 'k', '{}', '{}', 900, 1),
                        ('acc', 'loose',  7, 'j', '{}', '{}', 900, 0)",
                [],
            )
            .unwrap();
        }

        here.import_account("acc", &doc, ImportMode::Replace).unwrap();
        let rows = here.history_rows("acc", 10).unwrap();
        assert_eq!(rows.len(), 1, "the loose row went, the pin stayed");
        assert_eq!(rows[0]["locked"], json!(true));
    }

    /// Work done before any account was identified (the `local` placeholder)
    /// is taken over by the first account a sync names, and the placeholder
    /// is gone afterwards.
    #[test]
    fn the_first_named_account_adopts_the_placeholder() {
        let s = store();
        {
            let conn = s.conn.lock().unwrap();
            conn.execute(
                "INSERT INTO accounts (account_id, label, last_sync_ms) VALUES ('local', NULL, 1)",
                [],
            )
            .unwrap();
        }
        s.put_preset("local", "p", "Offline work", None, &json!({})).unwrap();

        assert!(s.adopt_local("local").unwrap().is_none(), "never adopts into itself");
        let counts = s.adopt_local("um1").unwrap().expect("there was something to adopt");
        assert_eq!(counts.presets, 1);
        assert_eq!(presets_of(&s, "um1")[0].1, "Offline work");
        assert!(s.account_label("local").is_none(), "the placeholder is gone");
        assert!(s.adopt_local("um2").unwrap().is_none(), "nothing left for a second account");
    }

    /// Forgetting an account leaves nothing of it behind, in any table.
    #[test]
    fn deleting_an_account_clears_every_table() {
        let s = store();
        {
            let conn = s.conn.lock().unwrap();
            conn.execute(
                "INSERT INTO accounts (account_id, label, last_sync_ms) VALUES ('um1', 'Me', 1)",
                [],
            )
            .unwrap();
        }
        s.put_preset("um1", "p", "Mine", None, &json!({})).unwrap();
        s.drop_preset("um1", "p").unwrap();
        s.put_preset("um1", "q", "Mine too", None, &json!({})).unwrap();
        s.delete_account("um1").unwrap();
        assert!(s.account_label("um1").is_none());
        assert!(presets_of(&s, "um1").is_empty());
        let doc = s.export_account("um1").unwrap();
        assert!(doc["tombstones"].as_array().unwrap().is_empty());
        // The sweep covers every per-account table the schema has — the
        // list is read from sqlite, so a new table is in it the day it exists.
        let conn = s.conn.lock().unwrap();
        let tables = account_tables(&conn).unwrap();
        assert!(tables.contains(&"accounts".into()) && tables.contains(&"tombstones".into()));
        for table in tables {
            let left: i64 = conn
                .query_row(
                    &format!("SELECT count(*) FROM {table} WHERE account_id = 'um1'"),
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(left, 0, "{table} still holds rows of the forgotten account");
        }
    }

    /// The incremental dump: a caller holding the current tags is told
    /// "unchanged" for the heavy families instead of being re-sent the vault,
    /// and anything that makes those tags untrustworthy sends it anyway.
    /// Getting this wrong blanks a real account's gear, so each branch is
    /// pinned rather than assumed.
    #[test]
    fn known_families_are_answered_unchanged_only_when_they_really_are() {
        let s = store();
        let vault = json!({"artifacts": [{"id": 1}]});
        let roster = json!({"champions": [{"id": 2}]});
        let bonuses = json!({"league": "gold"});
        write_snapshots(
            &s,
            "acc",
            Some("main"),
            &[(VAULT_FAMILY, &vault), (ROSTER_FAMILY, &roster), (BONUSES_FAMILY, &bonuses)],
        )
        .unwrap();

        // `store_get_from` hands the heavy families over as `RawValue`; the
        // assertions index a `Value`, so each dump is re-serialized here.
        let dump_value = |d: StoreDumpOut| serde_json::to_value(d).unwrap();
        let full = dump_value(store_get_from(&s, Some("acc".into()), None).unwrap().unwrap());
        let tags = &full["familyMs"];
        assert!(
            full["artifacts"]["artifacts"].is_array(),
            "a caller holding nothing gets the vault"
        );

        let held = |account: &str| KnownFamilies {
            account_id: Some(account.into()),
            artifacts: tags["artifacts"].as_i64(),
            champions: tags["champions"].as_i64(),
            bonuses: tags["bonuses"].as_i64(),
        };

        // Same account, same tags: the marker, and the LIGHT families still
        // arrive whole — the caller re-reads those every time.
        let inc =
            dump_value(store_get_from(&s, Some("acc".into()), Some(held("acc"))).unwrap().unwrap());
        assert_eq!(inc["artifacts"], json!({"unchanged": true}));
        assert_eq!(inc["champions"], json!({"unchanged": true}));
        assert_eq!(inc["bonuses"], json!({"unchanged": true}));
        assert_eq!(inc["accountId"], json!("acc"), "identity is never elided");
        assert_eq!(inc["familyMs"], *tags, "the tags come back either way");

        // Tags from ANOTHER account say nothing about this one.
        let other = dump_value(
            store_get_from(&s, Some("acc".into()), Some(held("someone-else"))).unwrap().unwrap(),
        );
        assert!(
            other["artifacts"]["artifacts"].is_array(),
            "a foreign tag must not elide the vault"
        );

        // A family that actually changed is sent, even though the others did not.
        // The tag is set explicitly: `write_snapshots` tags with `now_ms()`,
        // and a test rewriting within the same millisecond would keep the old
        // tag — which is the honest answer for a same-ms write, but not what
        // this assertion is about.
        {
            let conn = s.conn.lock().unwrap();
            conn.execute(
                "UPDATE snapshots SET json = ?3, updated_ms = ?4
                 WHERE account_id = ?1 AND family = ?2",
                rusqlite::params![
                    "acc",
                    VAULT_FAMILY,
                    r#"{"artifacts":[{"id":1},{"id":9}]}"#,
                    tags["artifacts"].as_i64().unwrap() + 1
                ],
            )
            .unwrap();
        }
        let after =
            dump_value(store_get_from(&s, Some("acc".into()), Some(held("acc"))).unwrap().unwrap());
        assert_eq!(
            after["artifacts"]["artifacts"].as_array().unwrap().len(),
            2,
            "a changed vault is re-sent"
        );
        assert_eq!(after["champions"], json!({"unchanged": true}), "an unchanged one still is not");
    }

    /// The usage reconcile skips a poll whose inputs did not move, and runs
    /// again when one does: a piece gone from the vault, or a new day.
    #[test]
    fn usage_reconcile_reruns_when_an_input_moved() {
        let s = store();
        let put = |ids: &[i64]| {
            let pieces: Vec<Value> = ids.iter().map(|id| json!({"id": id})).collect();
            write_snapshots(
                &s,
                "acc",
                None,
                &[
                    (VAULT_FAMILY, &json!({"artifacts": pieces})),
                    (ROSTER_FAMILY, &json!({"champions": [{"id": 1, "typeId": 2}]})),
                ],
            )
            .unwrap();
        };
        let missing =
            |id: &str| crate::usage::load(&s, "acc").pieces.get(id).map(|e| e.missing_since_ms);
        let day = appconfig::DAY_MS as u64;
        put(&[1, 2]);
        s.put_family(
            "acc",
            USAGE_FAMILY,
            r#"{"filled":true,"pieces":{"1":{"lastMs":5},"2":{"lastMs":5}}}"#,
        )
        .unwrap();
        crate::usage::after_sync(&s, "acc", None, day, 1);
        assert_eq!(missing("2"), Some(None));
        put(&[1]);
        crate::usage::after_sync(&s, "acc", None, day, 1);
        assert_eq!(missing("2"), Some(Some(day)), "the vault moved: reconciled");
        crate::usage::after_sync(&s, "acc", None, 2 * day, 1);
        assert_eq!(missing("2"), None, "a day later, nothing else moved: expired");
        assert_eq!(missing("1"), Some(None));
    }
    /// A made-up account the size of a full one: 8,000 pieces, 1,600
    /// champions. Made-up ids and values only.
    fn big_account(s: &Store) {
        let artifacts: Vec<Value> = (1..=8000)
            .map(|id| {
                json!({"id": id, "setKindId": id % 50, "kindId": id % 9, "rank": 6, "rarity": 5,
                    "level": 16, "faction": 0, "requiredFraction": 0, "isActivated": true,
                    "price": 120000, "sellPrice": 0, "isSeen": true, "failedUpgrades": 3,
                    "primaryBonus": {"kind": 1, "isAbsolute": false, "value": 0.6, "enhancement": 0.0, "level": 0},
                    "secondaryBonuses": (0..4).map(|k| json!({"kind": k + 2, "isAbsolute": k % 2 == 0,
                        "value": 0.05 * k as f64, "enhancement": 0.01, "level": k})).collect::<Vec<_>>()})
            })
            .collect();
        let champions: Vec<Value> = (1..=1600)
            .map(|id| {
                json!({"id": id, "typeId": 1000 + id % 700, "grade": 6, "level": 60, "empowerLevel": 0,
                    "awakenLevel": 0, "locked": false, "inStorage": false,
                    "artifacts": (1..=9).map(|k| (k.to_string(), json!((id * 5 + k) % 8000))).collect::<serde_json::Map<_, _>>(),
                    "masteries": (0..15).map(|k| 500_000 + k).collect::<Vec<_>>()})
            })
            .collect();
        write_snapshots(
            s,
            "acc",
            None,
            &[
                (VAULT_FAMILY, &json!({"artifacts": artifacts})),
                (ROSTER_FAMILY, &json!({"champions": champions})),
            ],
        )
        .unwrap();
    }

    /// The quiet poll's local cost (every few seconds while the game runs):
    /// `cargo test -p ruestmeister --release quiet_poll_cost -- --ignored --nocapture`.
    #[test]
    #[ignore = "a timing, not a check"]
    fn quiet_poll_cost() {
        let s = store();
        big_account(&s);
        let t = std::time::Instant::now();
        let _ = s.family_value("acc", VAULT_FAMILY);
        println!("family_value(vault): {:?}", t.elapsed());
        crate::usage::after_sync(&s, "acc", None, 1, 30);
        for _ in 0..3 {
            let t = std::time::Instant::now();
            stored_report(&s, "acc", None).unwrap();
            println!("stored_report: {:?}", t.elapsed());
            let t = std::time::Instant::now();
            crate::usage::after_sync(&s, "acc", None, 2, 30);
            println!("usage::after_sync: {:?}", t.elapsed());
        }
        // The account list (a synchronous command: the main thread) while
        // another command reads the vault.
        let stop = std::sync::atomic::AtomicBool::new(false);
        std::thread::scope(|sc| {
            sc.spawn(|| {
                while !stop.load(std::sync::atomic::Ordering::Relaxed) {
                    let _ = s.family_value("acc", VAULT_FAMILY);
                }
            });
            let worst = (0..20)
                .map(|_| {
                    std::thread::sleep(std::time::Duration::from_millis(7));
                    let t = std::time::Instant::now();
                    account_list(&s).unwrap();
                    t.elapsed()
                })
                .max();
            stop.store(true, std::sync::atomic::Ordering::Relaxed);
            println!("account_list beside a vault read, worst of 20: {worst:?}");
        });
    }
}
