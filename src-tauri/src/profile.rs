//! The profile bundle: carrying the user's own work between two machines
//! (the same player on two PCs, one after the other,
//! sharing a directory in OneDrive).
//!
//! # What travels, and why that is the whole design
//!
//! The app's data splits in two, and the split is what makes this cheap:
//!
//! - **Read from the game** — the artifact vault, the roster, stat bonuses,
//!   champion icons. Hundreds of megabytes here, and every byte of it is
//!   re-read by one `store_sync` on the far machine. Carrying it would only
//!   plant a staler copy over a fresher one, so none of it is in a bundle.
//! - **Authored by the user** — gear presets, saved and locked builds,
//!   per-champion optimizer settings, optimizer history, the tasks/plans
//!   document, the app's own champion and gear tags, the arena log, and the
//!   config. This exists nowhere but on the machine it was made on. It is
//!   the bundle — tens of megabytes of very repetitive JSON (the arena log
//!   restates the same builds in every battle), so every bundle file is
//!   zstd-packed (`write_packed`), about 15x smaller.
//!
//! The fight archive is the exception on both counts — recorded by us (so
//! unreproducible) but the largest thing we store — and it travels on its own
//! opt-in channel, incrementally, never inside the bundle. See [`fights`].
//!
//! # Two files, two jobs — why this does not churn
//!
//! The app autosaves constantly: settings per (debounced) keystroke, presets
//! on every edit, a history row per finished run. An event-driven backup would
//! leave dozens of near-identical files in an evening. So:
//!
//! - `profile.json.zst` is the **sync copy** — overwritten in place, no
//!   history. It is always current, and fifty writes an evening cost one
//!   file.
//! - `backups/` is the **history** — a new file only when the content actually
//!   changed AND the newest one is older than the configured cooldown, then
//!   thinned generationally ([`thin`]).
//!
//! # Safety
//!
//! Every write is atomic (temp file + rename), and the live WAL database is
//! never copied as a file — bundles are built by reading rows. Both matter
//! because the target directory is expected to be OneDrive, which has a
//! history of file-locking trouble in this project (see `MEMORY.md`) and would
//! happily sync a half-written `index.db-wal` into corruption.

use appconfig::{app_messages, err_msg, UiMsg};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashSet;
use std::path::{Path, PathBuf};

use crate::store::{now_ms, ImportCounts, ImportMode, Store};

/// The sync copy's filename — one per shared directory, overwritten in place.
/// Packed like every bundle file ([`write_packed`]).
pub const SYNC_FILE: &str = "profile.json.zst";

// The sync copy and the backups were plain JSON. A plain sync
// copy is read until this machine writes the packed one, then removed
// (`write_bundle`); plain backups are packed in the background
// (`pack_old_backups`). `read` takes either shape, by content.
/// The sync copy's filename before packing.
const PLAIN_SYNC_FILE: &str = "profile.json";

use crate::zpack::{is_packed, PACKED_EXT, PLAIN_EXT};

/// Where the timestamped history lives, under the shared directory.
pub const BACKUP_DIR: &str = "backups";

/// Bundle format version. Bumped when a future shape stops being readable by
/// this one; [`Bundle::compatible`] is what actually refuses.
pub const FORMAT: u32 = 1;

/// The refusal for a file from a NEWER build. One message for every kind of
/// file the app reads (backup, team, …) — each versions on its own, but they
/// must not each invent their own way of saying so. The format numbers are
/// evidence for the log, not words for the user.
pub fn refusal_too_new(found: u32, reads: u32) -> String {
    log::warn!("refused a file in format {found}; this build reads up to {reads}");
    err_msg(app_messages::FILE_TOO_NEW)
}

/// What a profile bundle answers [`crate::dropfile::Envelope::kind`] with.
///
/// Spelled here rather than in the loader so the file's own module owns its
/// name: the loader dispatches on the value, it does not define it.
pub const KIND: &str = appconfig::PROFILE_BUNDLE_KIND;

/// Backups that must survive [`thin`] regardless of age — the ones taken
/// immediately before something destructive, which are precisely the ones
/// worth having later.
const KEEP_PREFIXES: [&str; 2] = ["pre-restore-", "pre-prune-"];

fn default_kind() -> String {
    KIND.to_string()
}

/// One machine's profile, as it sits in the shared directory.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Bundle {
    /// What this file IS — always [`KIND`]. The first thing a dropped file is
    /// asked, and the reason the loader never has to guess from a filename or
    /// sniff for familiar-looking fields.
    ///
    /// Defaulted on read so a bundle written before the envelope existed still
    /// loads: an absent `kind` in a file already parsed as a `Bundle` is one
    /// of ours by construction. It is always WRITTEN, so the shared folder
    /// converts itself on the next save.
    #[serde(default = "default_kind")]
    pub kind: String,
    /// [`FORMAT`] at the time of writing.
    pub format: u32,
    /// Unix ms the bundle was written.
    pub written_ms: i64,
    /// Which machine wrote it. The restore check compares this against the
    /// local hostname so a bundle THIS machine wrote is never offered back to
    /// it as "newer work from the other PC".
    pub machine: String,
    /// The app version that wrote it — diagnostic only.
    pub app_version: String,
    /// The config, minus this machine's own paths and ports (see
    /// [`shareable_config`]).
    pub config: Value,
    /// Authored rows per account id (see `Store::export_account`).
    pub accounts: std::collections::BTreeMap<String, Value>,
    /// Each stage's observed enemy tuning (`Store::stage_tuning_rows`): the
    /// game's own, the same for every account, and only ever learned by
    /// fighting the stage — so the PC that fought it hands it on. Absent in a
    /// bundle written before it travelled.
    #[serde(default)]
    pub stage_tuning: Vec<crate::store::StageTuning>,
}

impl Bundle {
    /// Whether this build can read the bundle. A NEWER format is refused
    /// rather than half-read: importing a shape we do not understand would
    /// write nonsense into the store, and the other machine's app can be
    /// updated instead.
    #[must_use]
    pub fn compatible(&self) -> bool {
        self.format <= FORMAT
    }

    /// [`Self::compatible`] as the refusal the user reads, so both callers
    /// that guard on it word it identically and a change to the wording (or
    /// to what counts as compatible) lands in one place.
    pub fn refuse_if_newer(&self) -> Result<(), String> {
        if self.compatible() {
            return Ok(());
        }
        Err(refusal_too_new(self.format, FORMAT))
    }

    /// A stable fingerprint of everything except the timestamp and the
    /// machine — what decides whether a backup is worth keeping. Two bundles
    /// with the same digest hold the same work, however often the app saved in
    /// between.
    #[must_use]
    pub fn digest(&self) -> u64 {
        use std::hash::{Hash, Hasher};
        let mut h = std::collections::hash_map::DefaultHasher::new();
        // Canonical JSON: `serde_json::Value` orders maps deterministically
        // (BTreeMap for the accounts, and `preserve_order` is not enabled), so
        // the same content hashes the same across runs and machines.
        self.config.to_string().hash(&mut h);
        for (id, doc) in &self.accounts {
            id.hash(&mut h);
            doc.to_string().hash(&mut h);
        }
        for row in &self.stage_tuning {
            (row.stage_id, &row.json, row.updated_ms).hash(&mut h);
        }
        h.finish()
    }
}

/// What a restore did, for the report the UI shows.
#[derive(Debug, Clone, Serialize)]
pub struct RestoreReport {
    /// Where it was read from.
    pub source: String,
    pub written_ms: i64,
    pub machine: String,
    /// Rows written, folded across every account in the bundle.
    pub counts: ImportCounts,
    /// Accounts the bundle carried.
    pub accounts: usize,
    /// The safety snapshot taken before the import, if one was written.
    pub snapshot: Option<String>,
    /// True when the config was applied as well.
    pub config_applied: bool,
    /// Why the config did NOT land, when the store rows did. The restore
    /// still happened — this is the one part that did not, and the UI says so
    /// rather than reporting a clean success or a failure that undoes nothing.
    pub config_error: Option<String>,
}

/// The shared directory's current state, as Settings renders it.
#[derive(Debug, Clone, Serialize, Default)]
pub struct ProfileStatus {
    /// The resolved work directory — the configured folder, else the app's
    /// own data folder. Empty only when this machine can store nothing at all.
    pub dir: String,
    /// True when [`Self::dir`] is the app's own default rather than a folder
    /// the user picked. The Settings row shows the path either way; this is
    /// what tells it to say so.
    pub is_default: bool,
    /// Whether recorded fights are being KEPT. Off = they go to a temp folder
    /// wiped when the app closes, so the card can say what that means.
    pub keep_fights: bool,
    /// Whether that directory exists and is writable.
    pub ok: bool,
    /// Why not — a message KEY plus its values, never a finished sentence
    /// (see `appconfig::UiMsg`). `None` when [`Self::ok`].
    pub detail: Option<UiMsg>,
    /// When the sync copy was last written, and by which machine.
    pub sync_ms: Option<i64>,
    pub sync_machine: Option<String>,
    /// True when the sync copy is newer than this machine's own last write —
    /// i.e. there is work waiting to be picked up.
    pub incoming: bool,
    /// How many backups are kept, and the newest one's time.
    pub backups: usize,
    pub newest_backup_ms: Option<i64>,
    /// How many fights the archive holds, and what they weigh. One pair, not
    /// a local-vs-shared comparison: fights live in this folder with
    /// everything else now, so there is no second copy to be out of step with.
    pub fights: usize,
    pub fight_bytes: u64,
}

/// This machine's name, used to tell "my own bundle" from "the other PC's".
///
/// Falls back to a constant rather than failing: an unnamed machine still
/// syncs correctly, it just cannot claim authorship — and the timestamp
/// comparison, which is what actually gates a restore, does not need the name.
#[must_use]
pub fn machine_name() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "unknown".into())
}

/// The config as it may travel: everything except what describes THIS install.
///
/// `paths` (game dir, launcher, bundle dir) and `ports` are per-machine facts —
/// restoring one PC's game path onto another points the bridge at a folder that
/// is not there, and the failure looks like a broken app rather than a bad
/// restore. `profile` itself is excluded for the same reason plus a sharper
/// one: it holds the shared directory, and a bundle that rewrote it could point
/// the far machine somewhere else, or (worse) switch its restore mode.
#[must_use]
pub fn shareable_config(cfg: &appconfig::Config) -> Value {
    let mut v = serde_json::to_value(cfg).unwrap_or(Value::Null);
    if let Some(map) = v.as_object_mut() {
        map.remove("paths");
        map.remove("ports");
        map.remove("profile");
        // The agent section holds this machine's bearer token, and whether a
        // local port is open is this machine's call too.
        map.remove("agent");
    }
    v
}

/// Applies a bundle's config over the live one, keeping this machine's own
/// paths, ports and profile settings — the inverse of [`shareable_config`].
#[must_use]
pub fn merge_config(current: &appconfig::Config, incoming: &Value) -> appconfig::Config {
    let mut merged = serde_json::to_value(current).unwrap_or(Value::Null);
    let (Some(dst), Some(src)) = (merged.as_object_mut(), incoming.as_object()) else {
        return current.clone();
    };
    for (k, v) in src {
        // Belt and braces: the writer already stripped these, but a
        // hand-edited or foreign bundle must not be able to reach them.
        if matches!(k.as_str(), "paths" | "ports" | "profile" | "agent") {
            continue;
        }
        dst.insert(k.clone(), v.clone());
    }
    // A bundle that fails to deserialize leaves the config exactly as it was:
    // a partial config is worse than an unchanged one.
    serde_json::from_value(merged).unwrap_or_else(|_| current.clone())
}

/// Builds this machine's bundle from the live store and config.
pub fn build(store: &Store, cfg: &appconfig::Config, app_version: &str) -> Bundle {
    // Once per bundle, for every account — not once per account export.
    if let Err(e) = store.purge_expired_tombstones() {
        log::warn!("profile: expired tombstones not purged: {e}");
    }
    let mut accounts = std::collections::BTreeMap::new();
    for id in store.own_account_ids() {
        match store.export_account(&id) {
            Ok(doc) => {
                accounts.insert(id, doc);
            }
            // One unreadable account must not cost the others their backup.
            Err(e) => log::warn!("profile: account {id} not exported: {e}"),
        }
    }
    Bundle {
        kind: default_kind(),
        format: FORMAT,
        written_ms: now_ms(),
        machine: machine_name(),
        app_version: app_version.to_string(),
        config: shareable_config(cfg),
        accounts,
        stage_tuning: store.stage_tuning_rows(),
    }
}

/// Applies a bundle to this machine's store. The config is NOT written here —
/// the caller owns the config file and its lock, and applies
/// [`merge_config`] itself.
///
/// `mode` is what separates the two-PC handoff from a restore; see
/// [`ImportMode`].
pub fn apply(store: &Store, bundle: &Bundle, mode: ImportMode) -> Result<ImportCounts, String> {
    bundle.refuse_if_newer()?;
    let mut total = ImportCounts::default();
    for (id, doc) in &bundle.accounts {
        total.add(store.import_account(id, doc, mode)?);
    }
    Ok(total)
}

// ---------------------------------------------------------------------------
// disk
// ---------------------------------------------------------------------------

/// Writes `text` to `path` atomically (`appconfig::write_atomic`): a temp
/// file beside it, flushed, then a REPLACING rename, the folder made if it is
/// missing.
///
/// The rename is what makes a OneDrive target safe — a reader (the other PC's
/// app, or the sync client itself) sees either the old file or the new one,
/// never a half-written bundle, and never no file at all. The staging name is
/// unique per write, so the sync copy's three writers (the command, the
/// autosave loop and the exit flush) cannot interleave their bytes.
pub fn write_atomic(path: &Path, data: impl AsRef<[u8]>) -> Result<(), String> {
    appconfig::write_atomic(path, data.as_ref())
        .map_err(|e| appconfig::cannot_save(format!("{}: {e}", path.display())))
}

/// A file the user named that would not open: `error` is the OS reason.
pub fn unreadable(path: &Path, error: impl std::fmt::Display) -> String {
    UiMsg::new(app_messages::FILE_UNREADABLE)
        .with("path", path.display())
        .with("error", error)
        .into_rejection()
}

/// Writes a bundle zstd-packed ([`crate::zpack`]), atomically
/// ([`write_atomic`]). A 60 MB bundle packs to ~4 MB in well under a second
/// — and the sync copy is rewritten after every run of edits, each write
/// uploaded again by the sync client.
fn write_packed(path: &Path, bundle: &Bundle) -> Result<(), String> {
    let json = serde_json::to_vec(bundle).map_err(appconfig::internal)?;
    write_atomic(path, crate::zpack::pack(&json).map_err(appconfig::internal)?)
}

/// Where a plain bundle file (`<name>.json`) is once packed: `<name>.json.zst`.
fn packed_twin(plain: &Path) -> PathBuf {
    let mut packed = plain.as_os_str().to_os_string();
    packed.push(&PACKED_EXT[PLAIN_EXT.len()..]);
    PathBuf::from(packed)
}

/// Reads and parses a bundle, packed ([`write_packed`]) or plain — a file
/// from before packing, or one a person unpacked — told apart by its
/// content, not its name. A plain backup the background pass packed while
/// the restore list still showed its old name is found under the new one.
pub fn read(path: &Path) -> Result<Bundle, String> {
    let bytes = match std::fs::read(path) {
        Err(e)
            if e.kind() == std::io::ErrorKind::NotFound
                && path.to_str().is_some_and(|p| p.ends_with(PLAIN_EXT)) =>
        {
            std::fs::read(packed_twin(path)).map_err(|_| unreadable(path, e))?
        }
        other => other.map_err(|e| unreadable(path, e))?,
    };
    let not_a_backup =
        |e: String| UiMsg::new(app_messages::FILE_NOT_BACKUP).with("error", e).into_rejection();
    let json = if is_packed(&bytes) {
        zstd::decode_all(&bytes[..]).map_err(|e| not_a_backup(e.to_string()))?
    } else {
        bytes
    };
    serde_json::from_slice(&json).map_err(|e| not_a_backup(e.to_string()))
}

/// The sync copy's path within a shared directory — where it is WRITTEN.
#[must_use]
pub fn sync_path(dir: &Path) -> PathBuf {
    dir.join(SYNC_FILE)
}

/// Where the sync copy is READ from: the packed one, else a plain one from
/// before packing that no machine has replaced yet.
fn sync_source(dir: &Path) -> PathBuf {
    let packed = sync_path(dir);
    let plain = dir.join(PLAIN_SYNC_FILE);
    if !packed.exists() && plain.exists() {
        plain
    } else {
        packed
    }
}

/// A backup's filename: sortable by time, and naming the machine so a folder
/// listing answers "which PC wrote this" without opening anything.
#[must_use]
pub fn backup_name(written_ms: i64, machine: &str) -> String {
    format!("{}{PACKED_EXT}", backup_stem(written_ms, machine))
}

/// A backup's name without its extension — what a packed backup and the
/// plain one it was packed from share.
fn backup_stem(written_ms: i64, machine: &str) -> String {
    format!("{}-{}", tag(written_ms), sanitize(machine))
}

/// A bundle file's name without its extension, packed or plain; `None` for
/// anything else.
fn bundle_stem(name: &str) -> Option<&str> {
    name.strip_suffix(PACKED_EXT).or_else(|| name.strip_suffix(PLAIN_EXT))
}

/// The safety snapshot taken before a destructive step (`kind` being one of
/// [`KEEP_PREFIXES`], without its trailing dash).
#[must_use]
pub fn snapshot_name(kind: &str, written_ms: i64) -> String {
    format!("{kind}-{}{PACKED_EXT}", tag(written_ms))
}

/// The `strftime` shape of a [`tag`], and so of the one [`untag`] reads.
/// Named once because the two must agree — a name written by one and refused
/// by the other would silently reset the cooldown on every start.
const TAG_FORMAT: &str = "%Y-%m-%dT%H%M%S";

/// `YYYY-MM-DDTHHMMSS`, local time — readable in a folder listing and sortable
/// as a string.
fn tag(ms: i64) -> String {
    use chrono::{Local, TimeZone};
    match Local.timestamp_millis_opt(ms).single() {
        Some(t) => t.format(TAG_FORMAT).to_string(),
        // An out-of-range timestamp still needs a unique, sortable name.
        None => format!("{ms}"),
    }
}

/// The inverse of [`tag`] — the epoch millis a backup filename was written
/// at, by the clock of the machine that wrote it.
///
/// Reading the moment back out of the NAME rather than off the file's mtime
/// is the point: an mtime is retagged by a folder copy or a OneDrive
/// re-download, whereas the name carries what our own `now_ms()` said when we
/// wrote it. `None` for anything not shaped like one of our tags.
fn untag(name: &str) -> Option<i64> {
    use chrono::{Local, NaiveDateTime, TimeZone};
    let head = name.get(..TAG_LEN)?;
    let naive = NaiveDateTime::parse_from_str(head, TAG_FORMAT).ok()?;
    Local.from_local_datetime(&naive).single().map(|t| t.timestamp_millis())
}

/// How many characters a [`tag`] occupies — `YYYY-MM-DDTHHMMSS`.
const TAG_LEN: usize = "YYYY-MM-DDTHHMMSS".len();

/// When this machine last KEPT a backup, read back from the names in
/// `backups/`, or `None` when it has never kept one here.
///
/// What makes `backup_cooldown_minutes` mean something across restarts: the
/// cooldown is measured from an in-memory tag, and without seeding it the
/// first save after every launch would be exempt — a user who opens and
/// closes the app repeatedly would get a backup each time, which is exactly
/// the churn the cooldown exists to prevent.
///
/// Only OUR OWN backups are considered, by the machine name the filename
/// carries. The other PC's sit in the same folder and were tagged by a
/// different clock, so comparing ours against theirs could hold a backup off
/// indefinitely or never hold one at all.
fn last_backup_here(dir: &Path) -> Option<i64> {
    let mine = sanitize(&machine_name());
    list_backups(dir)
        // Matched against the WHOLE name `backup_name` would have produced,
        // never against its tail: a suffix test would also accept the other
        // PC's `…-HOME-PC-A.json.zst` when this machine is `PC-A`, and seeding the
        // cooldown from their clock is exactly what this is here to avoid.
        .iter()
        .filter_map(|b| {
            let at = untag(&b.name)?;
            (bundle_stem(&b.name)? == backup_stem(at, &mine)).then_some(at)
        })
        .max()
}

/// Strips what a filename cannot carry, so a machine named `PC/2` still lands.
fn sanitize(s: &str) -> String {
    let cleaned: String = s
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
        .collect();
    if cleaned.is_empty() {
        "unknown".into()
    } else {
        cleaned
    }
}

/// One file in `backups/`, as [`thin`] sees it.
#[derive(Debug, Clone)]
pub struct BackupFile {
    pub path: PathBuf,
    pub name: String,
    pub modified_ms: i64,
    /// True for a pre-restore/pre-prune snapshot — never auto-thinned.
    pub protected: bool,
}

/// Lists `backups/`, newest first.
pub fn list_backups(dir: &Path) -> Vec<BackupFile> {
    let mut out: Vec<BackupFile> = std::fs::read_dir(dir.join(BACKUP_DIR))
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let path = e.path();
            let name = path.file_name()?.to_str()?.to_string();
            bundle_stem(&name)?;
            let modified_ms = e
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map_or(0, |d| d.as_millis() as i64);
            let protected = KEEP_PREFIXES.iter().any(|p| name.starts_with(p));
            Some(BackupFile { path, name, modified_ms, protected })
        })
        .collect();
    out.sort_by(|a, b| b.modified_ms.cmp(&a.modified_ms));
    out
}

/// Which backups generational thinning would DELETE.
///
/// `files` MUST be newest-first ([`list_backups`] sorts it so): the first file
/// to claim a bucket is the one kept, and the last is the oldest.
///
/// Keeps every backup from the last 24 h, then one per day for 14 days, one
/// per week for 8 weeks, and one per month for ever after. The oldest backup
/// and every protected snapshot are never returned.
///
/// Returning the deletions rather than performing them keeps the policy
/// testable against a fixed clock — the one part of this worth being sure of,
/// since a bug here silently eats history.
#[must_use]
pub fn thin(files: &[BackupFile], now: i64) -> Vec<PathBuf> {
    use chrono::{Datelike, Local, TimeZone};

    const DAY: i64 = appconfig::DAY_MS;
    let mut seen: HashSet<String> = HashSet::new();
    let mut doomed = Vec::new();
    // A plain backup beside its packed twin is ONE backup mid-migration
    // ([`pack_backup`]): judged once, by the packed copy. Judging both could
    // doom the packed one as the bucket's second file just before the pass
    // removes the plain one — and lose that backup entirely.
    let packed: HashSet<&str> =
        files.iter().filter_map(|f| f.name.strip_suffix(PACKED_EXT)).collect();
    let judged: Vec<&BackupFile> = files
        .iter()
        .filter(|f| !f.protected)
        .filter(|f| {
            f.name.ends_with(PACKED_EXT)
                || !bundle_stem(&f.name).is_some_and(|s| packed.contains(s))
        })
        .collect();

    for f in &judged {
        let age = now - f.modified_ms;
        // Everything from the last day is kept outright — that is the window
        // where "undo what I just did" lives.
        if age < DAY {
            continue;
        }
        let Some(t) = Local.timestamp_millis_opt(f.modified_ms).single() else {
            // An unreadable timestamp is left alone rather than deleted: this
            // function must never be the reason work disappears.
            continue;
        };
        // The bucket this file falls in. Files arrive newest-first, so the
        // FIRST file to claim a bucket is the newest in it — the one kept.
        let bucket = if age < 14 * DAY {
            format!("d{}", t.format("%Y-%m-%d"))
        } else if age < 70 * DAY {
            let iso = t.iso_week();
            format!("w{}-{}", iso.year(), iso.week())
        } else {
            format!("m{}", t.format("%Y-%m"))
        };
        if !seen.insert(bucket) {
            doomed.push(f.path.clone());
        }
    }
    // The OLDEST backup is always kept, whatever bucket it shares. It is the
    // deepest restore point there is, and a monthly bucket that happens to
    // hold a newer file would otherwise quietly delete the one file standing
    // between the user and the very beginning of their history.
    if let Some(oldest) = judged.last() {
        doomed.retain(|p| p != &oldest.path);
    }
    doomed
}

/// [`pack_old_backups`] on a thread of its own — what a start and a
/// re-point run on the work folder.
pub fn pack_old_backups_in_background(dir: &Path) {
    let dir = dir.to_path_buf();
    std::thread::spawn(move || pack_old_backups(&dir));
}

/// Packs every plain backup in `backups/` (the shape before packing) into
/// `<name>.zst`, one file at a time. Blocking and slow on an old folder
/// (gigabytes): run it on a thread of its own.
///
/// A close or a crash at ANY point loses nothing: the packed bytes are
/// unpacked again and compared with the original before anything is
/// written, they are written atomically, and the plain file is removed only
/// after — a crash leaves the plain file, or both, and the next pass ends
/// the same way.
///
/// The packed file carries the plain one's modified time: [`thin`] sorts
/// backups into day, week and month by it, and a whole history stamped
/// "today" would be thinned to one file a day later.
fn pack_old_backups(dir: &Path) {
    // One pass at a time: two packing the same file would each see the
    // other's removal as a thinning (`pack_backup`) and drop the packed copy.
    static ONE_PASS: std::sync::Mutex<()> = std::sync::Mutex::new(());
    let _one = ONE_PASS.lock().unwrap_or_else(|e| e.into_inner());
    let plain = list_backups(dir).into_iter().filter(|b| !b.name.ends_with(PACKED_EXT));
    let mut packed = 0;
    for b in plain {
        match pack_backup(&b.path) {
            Ok(true) => packed += 1,
            Ok(false) => {}
            Err(e) => log::warn!("profile: could not pack {}: {e}", b.path.display()),
        }
    }
    if packed > 0 {
        log::info!("profile: packed {packed} old backup(s)");
    }
}

/// Packs one plain backup ([`pack_old_backups`]). False when it was gone
/// (thinned meanwhile) or already packed.
///
/// A plain one thinned while it was being packed takes its packed copy with
/// it: thinning decided that backup goes, and the pass must not bring it
/// back.
fn pack_backup(plain: &Path) -> std::io::Result<bool> {
    let gone = |e: &std::io::Error| e.kind() == std::io::ErrorKind::NotFound;
    let modified = match std::fs::metadata(plain).and_then(|m| m.modified()) {
        Ok(t) => t,
        Err(e) if gone(&e) => return Ok(false),
        Err(e) => return Err(e),
    };
    let raw = match std::fs::read(plain) {
        Ok(r) => r,
        Err(e) if gone(&e) => return Ok(false),
        Err(e) => return Err(e),
    };
    if is_packed(&raw) {
        return Ok(false);
    }
    let packed = crate::zpack::pack_verified(&raw)?;
    let to = packed_twin(plain);
    appconfig::write_atomic(&to, &packed)?;
    std::fs::File::options().write(true).open(&to)?.set_modified(modified)?;
    match std::fs::remove_file(plain) {
        Ok(()) => Ok(true),
        Err(e) if gone(&e) => {
            std::fs::remove_file(&to)?;
            Ok(false)
        }
        Err(e) => Err(e),
    }
}

/// Applies [`thin`], reporting how many files went.
pub fn prune_backups(dir: &Path, now: i64) -> usize {
    let doomed = thin(&list_backups(dir), now);
    let mut gone = 0;
    for p in doomed {
        match std::fs::remove_file(&p) {
            Ok(()) => gone += 1,
            Err(e) => log::warn!("profile: could not thin {}: {e}", p.display()),
        }
    }
    gone
}

// ---------------------------------------------------------------------------
// reconciling a restored profile against a vault that moved on
// ---------------------------------------------------------------------------

/// What a prune would remove, or did (prune
/// automatically after the first clean sync).
///
/// # Why this exists
///
/// A profile restored onto the second PC references game entities BY ID —
/// gear tags by artifact id, presets and builds by the pieces they name. The
/// player may have played without the app in between: gear sold, gear moved,
/// champions ascended. Those ids then point at nothing.
///
/// # What guards it, and what deliberately does not
///
/// A prune runs only after a sync that COMPLETED, and never against an empty
/// vault — an empty read is always a failed read, never a reason to delete.
///
/// Beyond that it simply prunes, with no ceiling on how much.
/// A proportion test was considered and dropped: a player who
/// sold half their vault between sessions and a vault that came back half-read
/// look identical from here, so any threshold either blocks legitimate
/// cleanups or lets bad ones through, and the recovery path is the same
/// either way — the backup history, plus the `pre-prune` snapshot taken
/// before this runs, which thinning never removes.
#[derive(Debug, Clone, Default, Serialize)]
pub struct PruneReport {
    /// Tag memberships dropped, per subject.
    pub gear_tags: usize,
    pub champion_tags: usize,
    /// How many ids were checked, per subject, so the UI can state a
    /// proportion.
    pub gear_checked: usize,
    pub champions_checked: usize,
    /// True when the prune STOPPED rather than ran — an empty vault (always a
    /// failed read) or a write that failed. Nothing was changed in that case.
    pub refused: bool,
    /// Why it refused — a message KEY plus its values, never a finished
    /// sentence (see `appconfig::UiMsg`). `None` when it did not refuse.
    pub detail: Option<UiMsg>,
}

/// The two tag families a prune reconciles, and the key each lives under in
/// the tags document. Named once so the walk below cannot check one family
/// against the other's id set.
const GEAR_FAMILY: &str = "gear";
const CHAMPION_FAMILY: &str = "champions";

/// The keys under `family` in `tags` that name an id `live` no longer holds.
///
/// Only numeric keys are judged: anything else is a shape this build does not
/// recognise, and an unrecognised key is left alone rather than deleted.
fn dangling_keys(tags: &Value, family: &str, live: &HashSet<i64>) -> (Vec<String>, usize) {
    let Some(members) = tags.get(family).and_then(Value::as_object) else {
        return (Vec::new(), 0);
    };
    let dangling = members
        .keys()
        .filter(|k| k.parse::<i64>().map(|id| !live.contains(&id)).unwrap_or(false))
        .cloned()
        .collect();
    (dangling, members.len())
}

/// Removes tag references to gear and champions the account no longer holds.
///
/// Both id sets must come from a sync that COMPLETED — the caller owns that
/// check, because only it knows whether the read finished.
pub fn prune_stale(
    store: &Store,
    account_id: &str,
    vault_ids: &HashSet<i64>,
    champion_ids: &HashSet<i64>,
) -> PruneReport {
    let mut out = PruneReport::default();

    // An empty read is never a reason to delete anything. Either the account
    // genuinely owns nothing (in which case there is nothing to prune anyway)
    // or the read failed — and the second is what this guards. BOTH sets are
    // required: a sync that returned gear but no champions is a partial read,
    // and pruning champion tags against it would delete every one of them.
    if vault_ids.is_empty() || champion_ids.is_empty() {
        out.refused = true;
        out.detail = Some(UiMsg::new(app_messages::PROFILE_ACCOUNT_EMPTY));
        return out;
    }

    let tags = store.family_value(account_id, crate::store::TAGS_FAMILY);
    if !tags.is_object() {
        return out;
    }

    // Count first, act second: the decision to prune is made over the WHOLE
    // picture, never row by row, so a partial read cannot take the first
    // half of the tags before the guard notices.
    let (stale_gear, gear_checked) = dangling_keys(&tags, GEAR_FAMILY, vault_ids);
    let (stale_champs, champs_checked) = dangling_keys(&tags, CHAMPION_FAMILY, champion_ids);

    out.gear_checked = gear_checked;
    out.champions_checked = champs_checked;
    if stale_gear.is_empty() && stale_champs.is_empty() {
        return out;
    }

    let mut next = tags.clone();
    for (family, keys) in [(GEAR_FAMILY, &stale_gear), (CHAMPION_FAMILY, &stale_champs)] {
        if let Some(m) = next.get_mut(family).and_then(Value::as_object_mut) {
            for k in keys {
                m.remove(k);
            }
        }
    }
    match store.save_tags(account_id, &next) {
        Ok(()) => {
            out.gear_tags = stale_gear.len();
            out.champion_tags = stale_champs.len();
        }
        Err(e) => {
            out.refused = true;
            out.detail = Some(UiMsg::new(app_messages::PROFILE_TAGS_WRITE_FAILED).with("error", e));
        }
    }
    out
}

// ---------------------------------------------------------------------------
// commands
// ---------------------------------------------------------------------------

use crate::ConfigState;
use tauri::{Emitter, Manager, State};

/// Remembers what this machine last wrote, so a bundle THIS PC produced is
/// never offered back to it as "newer work from the other one".
///
/// Kept in memory (and re-derived from the sync copy's own `machine` field on
/// boot) rather than persisted: the question it answers — "is the shared copy
/// mine?" — is answerable from the file itself, and a stale marker on disk
/// would be one more thing to get out of step.
#[derive(Default)]
pub struct ProfileState {
    /// Held for the whole of one [`write_bundle`], so the three callers that
    /// can ask for one — the Settings button, the autosave loop and the exit
    /// flush — take their turns rather than overlap.
    ///
    /// Not just about the bytes (`write_atomic` stages under a name unique to
    /// each write, so no two can mix): the digest and cooldown below are
    /// read, decided on, and only then written back, and two writes racing
    /// through that would both see "changed" and keep two backups of the same
    /// state, or publish the OLDER of two bundles last.
    pub writing: std::sync::Mutex<()>,
    /// Digest of the last bundle this machine wrote, so an unchanged profile
    /// does not earn a new backup however often the app saves.
    pub last_digest: std::sync::Mutex<Option<u64>>,
    /// When this machine last wrote the sync copy.
    pub last_write_ms: std::sync::Mutex<i64>,
    /// The sync copy as last written or read here, keyed by the file's size
    /// and mtime — see [`SyncSeen`]. Separate from `last_digest`, which
    /// gates BACKUPS: the two files are written on different rules.
    pub sync_seen: std::sync::Mutex<Option<SyncSeen>>,
    /// When this machine last KEPT a backup, by our own clock — what the
    /// cooldown measures against. `None` until the first write of the run
    /// seeds it from [`last_backup_here`].
    ///
    /// Read back from the backup FILENAMES rather than from mtimes, because
    /// the folder is shared: the other PC's backups sit in it too, and every
    /// file's mtime is retagged by a folder copy or a OneDrive re-download.
    /// The name carries what our own `now_ms()` said, and which machine said
    /// it, so it survives both.
    pub last_backup_ms: std::sync::Mutex<Option<i64>>,
    /// Accounts a restore has landed on but no clean sync has reconciled yet.
    ///
    /// The prune cannot run at restore time — the vault on this machine may be
    /// stale or absent, so "this id is unknown" means nothing yet. It runs on
    /// the first sync that COMPLETES afterwards, which is the first moment the
    /// question is actually answerable. Draining the entry is what makes it
    /// happen once rather than on every sync forever.
    pub awaiting_prune: std::sync::Mutex<HashSet<String>>,
}

/// What the sync copy on disk held the last time this process wrote or read
/// it, valid while the file still has the same size and mtime.
///
/// It answers two questions without re-reading the file: the Settings
/// readout's "who wrote it, when" (`profile_status` polls), and whether a
/// save would only rewrite the same work (`write_bundle`). A file replaced
/// since — by the other PC, a sync client, a hand — has another stamp, and
/// the next look reads it again.
#[derive(Debug, Clone)]
pub struct SyncSeen {
    stamp: appconfig::FileMark,
    written_ms: i64,
    machine: String,
    /// The content digest ([`Bundle::digest`]) — only kept for a copy THIS
    /// machine wrote, the one case a save may skip.
    digest: Option<u64>,
}

/// A file's size and mtime — enough to tell "the same file we last saw"
/// from "something replaced it".
fn file_stamp(path: &Path) -> Option<appconfig::FileMark> {
    appconfig::FileMark::of(path).ok()
}

impl SyncSeen {
    /// What `bundle`, read from or written to `path`, tells about the file.
    fn of(path: &Path, bundle: &Bundle) -> Option<SyncSeen> {
        Some(SyncSeen {
            stamp: file_stamp(path)?,
            written_ms: bundle.written_ms,
            machine: bundle.machine.clone(),
            digest: (bundle.machine == machine_name()).then(|| bundle.digest()),
        })
    }

    /// The entry, while `path` is still the file it describes.
    fn current<'a>(seen: &'a Option<SyncSeen>, path: &Path) -> Option<&'a SyncSeen> {
        seen.as_ref().filter(|s| file_stamp(path) == Some(s.stamp))
    }
}

/// Writes the sync copy unless it already holds this machine's `digest` —
/// an unchanged profile rewrote the whole file on every save before. Returns
/// whether it wrote.
///
/// Packed ([`write_packed`]): read by serde on the other PC, never by a
/// person.
fn write_sync_copy(
    path: &Path,
    bundle: &Bundle,
    digest: u64,
    seen: &std::sync::Mutex<Option<SyncSeen>>,
) -> Result<bool, String> {
    let mut seen = seen.lock().unwrap();
    if SyncSeen::current(&seen, path).is_some_and(|s| s.digest == Some(digest)) {
        return Ok(false);
    }
    write_packed(path, bundle)?;
    *seen = file_stamp(path).map(|stamp| SyncSeen {
        stamp,
        written_ms: bundle.written_ms,
        machine: bundle.machine.clone(),
        digest: Some(digest),
    });
    Ok(true)
}

/// An unsaved run of changes: when it began, and when it was last added to.
///
/// Two tags rather than one because the save waits on whichever comes first
/// — a second of quiet after `last_ms`, or [`AUTOSAVE_MAX_WAIT_MS`] after
/// `first_ms`. One tag could express the debounce or the ceiling, not both.
#[derive(Debug, Clone, Copy)]
pub struct Dirty {
    /// The first change since the last save — what the ceiling counts from.
    pub first_ms: i64,
    /// The most recent change — what the quiet period counts from.
    pub last_ms: i64,
}

impl Dirty {
    /// Whether a save is due now, and why. `None` while the run is still
    /// being added to and the ceiling has not been reached.
    fn due(self, now: i64) -> Option<&'static str> {
        if now - self.last_ms >= AUTOSAVE_QUIET_MS {
            return Some("edits stopped");
        }
        if now - self.first_ms >= AUTOSAVE_MAX_WAIT_MS {
            return Some("max wait reached");
        }
        None
    }
}

/// Where the fight archive is writing right now — inside the work folder
/// when fights are kept, the throwaway temp folder when they are not.
fn local_fights(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.state::<crate::FightArchive>().get()
}

/// Where this machine's work is kept: the configured folder, else the app's
/// own data folder. ONE place resolves it, so every caller agrees.
///
/// It practically always answers: an empty setting is
/// the DEFAULT folder, not "off". `None` means the platform gave us no
/// app-data dir and the user named nothing — a machine that can store nothing
/// at all, which is the only case a caller still has to handle.
pub(crate) fn work_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    let cfg = app.try_state::<ConfigState>()?;
    let dir = cfg.config.lock().unwrap().profile.effective_dir(crate::app_data_dir(app).as_deref());
    dir
}

/// Who wrote the sync copy, and when — from memory while the file is the one
/// last seen, so the readout's poll does not parse the whole bundle.
fn sync_header(dir: &Path, state: &ProfileState) -> Option<(i64, String)> {
    let path = sync_source(dir);
    let mut seen = state.sync_seen.lock().unwrap();
    if let Some(s) = SyncSeen::current(&seen, &path) {
        return Some((s.written_ms, s.machine.clone()));
    }
    let b = read(&path).ok()?;
    *seen = SyncSeen::of(&path, &b);
    Some((b.written_ms, b.machine))
}

/// Whether the sync copy is "incoming": ANOTHER machine's, and newer than what
/// this one last wrote. Both halves matter: the machine check stops a PC from
/// offering to restore its own backup, and the timestamp stops it re-offering
/// one already taken.
fn others_wait(dir: &Path, state: &ProfileState) -> bool {
    let mine = *state.last_write_ms.lock().unwrap();
    sync_header(dir, state).is_some_and(|(ms, machine)| machine != machine_name() && ms > mine)
}

/// The shared directory's state, for the Settings readout.
#[tauri::command]
pub fn profile_status(
    app: tauri::AppHandle,
    cfg: State<'_, ConfigState>,
    state: State<'_, ProfileState>,
) -> ProfileStatus {
    let keep_fights = cfg.config.lock().unwrap().profile.keep_fights;
    let Some(dir) = work_dir(&app) else {
        return ProfileStatus::default();
    };

    let mut out = ProfileStatus {
        dir: dir.display().to_string(),
        is_default: cfg.config.lock().unwrap().profile.dir_is_default(),
        keep_fights,
        ..Default::default()
    };

    // "Writable" is answered by writing, not by reading a permission bit: a
    // OneDrive folder that is present but not yet synced, or a disconnected
    // network share, both stat fine and then fail on write.
    match std::fs::create_dir_all(&dir).and_then(|()| {
        let probe = dir.join(".ruestmeister-write-test");
        std::fs::write(&probe, b"")?;
        std::fs::remove_file(&probe)
    }) {
        Ok(()) => out.ok = true,
        Err(e) => {
            out.detail = Some(UiMsg::new(app_messages::PROFILE_CANNOT_WRITE).with("error", e));
            return out;
        }
    }

    if let Some((written_ms, machine)) = sync_header(&dir, &state) {
        out.incoming = others_wait(&dir, &state);
        out.sync_ms = Some(written_ms);
        out.sync_machine = Some(machine);
    }

    let backups = list_backups(&dir);
    out.backups = backups.len();
    out.newest_backup_ms = backups.first().map(|b| b.modified_ms);

    // What the archive holds. There is no second copy to compare against any
    // more — fights live in this folder with everything else — so the card
    // reports ONE number and its size rather than a local-vs-shared pair.
    if let Some(local) = local_fights(&app) {
        let (n, bytes) = crate::fightarchive::measure(&local);
        out.fights = n;
        out.fight_bytes = bytes;
    }
    out
}

/// Writes the sync copy, and a backup when one is earned.
///
/// Returns whether a backup file was actually kept — the caller shows nothing
/// when it was not, because "saved" is not news the user has to act on.
#[tauri::command]
pub fn profile_backup(
    app: tauri::AppHandle,
    cfg: State<'_, ConfigState>,
    store: State<'_, Store>,
    state: State<'_, ProfileState>,
    force: bool,
) -> Result<bool, String> {
    write_bundle(&app, &cfg, &store, &state, force)
}

/// [`profile_backup`]'s body, callable off a plain `AppHandle` — the autosave
/// loop writes through THIS rather than through a second copy of the rules,
/// so the cooldown, the digest check and the thinning are decided in exactly
/// one place whoever asked.
fn write_bundle(
    app: &tauri::AppHandle,
    cfg: &ConfigState,
    store: &Store,
    state: &ProfileState,
    force: bool,
) -> Result<bool, String> {
    // Held across the whole write: the digest and cooldown below are a
    // check-then-act, and the button, the autosave loop and the exit flush
    // can all arrive here at once.
    let _writing = state.writing.lock().unwrap();

    let Some(dir) = work_dir(app) else {
        return Err(err_msg(app_messages::PROFILE_NO_STORAGE));
    };
    let (bundle, cooldown_ms) = {
        let c = cfg.config.lock().unwrap();
        (build(store, &c, app.package_info().version.to_string().as_str()), c.profile.cooldown_ms())
    };
    let digest = bundle.digest();

    // The sync copy is the handoff channel: written whenever it does not
    // already hold this work — and only then, so a save that changed nothing
    // does not rewrite a file the sync client then re-uploads.
    // Not over another PC's newer work that nobody here has taken yet: where
    // the app asks first, it stays until it was restored (`profile_restore`).
    let asks = cfg.config.lock().unwrap().profile.restore_mode() == appconfig::RestoreMode::Prompt;
    if asks && others_wait(&dir, state) {
        log::info!("profile: another PC's newer work waits in the folder; this PC's stays here");
    } else if write_sync_copy(&sync_path(&dir), &bundle, digest, &state.sync_seen)? {
        *state.last_write_ms.lock().unwrap() = bundle.written_ms;
        // The packed copy now holds everything a plain one from before
        // packing did, and newer: a stale plain one must not be read.
        let _ = std::fs::remove_file(dir.join(PLAIN_SYNC_FILE));
    }

    // A backup, on the other hand, is kept only when it would say something
    // new — the content changed AND the last one is old enough. Without both,
    // an app that autosaves per keystroke would leave dozens an evening.
    let unchanged = *state.last_digest.lock().unwrap() == Some(digest);
    // The cooldown compares THIS machine's clock against the last backup THIS
    // machine kept, both read from `now_ms()`. It deliberately does not look
    // at file mtimes: the shared folder also holds the other PC's backups,
    // whose clock may be minutes off ours (and which a folder copy or a
    // OneDrive re-download retags entirely), so an mtime comparison could
    // block every backup for good or never block one at all.
    //
    // Seeded on first use from the NAMES of our own backups already in the
    // folder, which carry the same clock: without that the tag would start
    // empty on every launch, the first save of each session would be exempt,
    // and `backup_cooldown_minutes` would bound nothing for someone who opens
    // and closes the app repeatedly.
    let too_soon = {
        let mut last = state.last_backup_ms.lock().unwrap();
        if last.is_none() {
            *last = last_backup_here(&dir);
        }
        last.is_some_and(|ms| bundle.written_ms - ms < cooldown_ms)
    };
    if !force && (unchanged || too_soon) {
        return Ok(false);
    }

    let name = backup_name(bundle.written_ms, &bundle.machine);
    write_packed(&dir.join(BACKUP_DIR).join(name), &bundle)?;
    *state.last_digest.lock().unwrap() = Some(digest);
    *state.last_backup_ms.lock().unwrap() = Some(bundle.written_ms);
    let thinned = prune_backups(&dir, bundle.written_ms);
    if thinned > 0 {
        log::info!("profile: thinned {thinned} old backup(s)");
    }
    Ok(true)
}

/// The bundle waiting in the shared directory, when it is another machine's
/// and newer than ours — what the startup prompt asks about. `None` when
/// there is nothing to offer.
#[tauri::command]
pub fn profile_incoming(
    app: tauri::AppHandle,
    cfg: State<'_, ConfigState>,
    state: State<'_, ProfileState>,
) -> Option<ProfileStatus> {
    let s = profile_status(app, cfg, state);
    s.incoming.then_some(s)
}

/// Restores a bundle: from the shared directory by default, or from any file
/// the user picks (`path`) — the manual "restore an old backup" door.
///
/// A safety snapshot of the CURRENT state is written first, always. It is the
/// undo for a restore that turns out to be the wrong one, and it is exempt
/// from thinning, so it is still there weeks later.
///
/// This is a ROLLBACK: the accounts the bundle carries are put back exactly
/// the way it found them ([`ImportMode::Replace`]), because "restore last
/// week's backup" that quietly kept today's newer rows would restore almost
/// nothing — the tags, the teams and the tasks are one row each, and a
/// local row is newer than any backup by definition. The two-PC handoff wants
/// the opposite and goes through [`restore_on_boot`], which merges.
#[tauri::command]
pub fn profile_restore(
    app: tauri::AppHandle,
    cfg: State<'_, ConfigState>,
    store: State<'_, Store>,
    state: State<'_, ProfileState>,
    path: Option<String>,
    apply_config: bool,
) -> Result<RestoreReport, String> {
    // The folder's latest work, when another PC wrote it, is that handoff.
    let other = path.is_none()
        && work_dir(&app)
            .and_then(|dir| sync_header(&dir, &state))
            .is_some_and(|(_, machine)| machine != machine_name());
    let mode = if other { ImportMode::Merge } else { ImportMode::Replace };
    restore_with(&app, &cfg, &store, &state, path, apply_config, mode)
}

/// [`profile_restore`]'s body, with the reconciliation mode spelled out.
///
/// Split from the command because the two doors genuinely differ: a tauri
/// command may not take an `ImportMode`, and the boot sync must not be a
/// rollback. Everything else — the snapshot, the config merge, the taken
/// mark, the prune debt — is identical, so it is written once.
#[allow(clippy::too_many_arguments)]
fn restore_with(
    app: &tauri::AppHandle,
    cfg: &State<'_, ConfigState>,
    store: &State<'_, Store>,
    state: &State<'_, ProfileState>,
    path: Option<String>,
    apply_config: bool,
    mode: ImportMode,
) -> Result<RestoreReport, String> {
    restore_bundle(app, cfg, store, state, path, None, apply_config, mode)
}

/// [`restore_with`], for a caller that has already read and parsed the
/// bundle at `path` (boot) — so it is not read and parsed a second time.
#[allow(clippy::too_many_arguments)]
fn restore_bundle(
    app: &tauri::AppHandle,
    cfg: &State<'_, ConfigState>,
    store: &State<'_, Store>,
    state: &State<'_, ProfileState>,
    path: Option<String>,
    preread: Option<Bundle>,
    apply_config: bool,
    mode: ImportMode,
) -> Result<RestoreReport, String> {
    let dir = work_dir(app);
    let source = match &path {
        Some(p) => PathBuf::from(p),
        None => {
            sync_source(dir.as_ref().ok_or_else(|| err_msg(app_messages::PROFILE_NO_FOLDER_SET))?)
        }
    };
    let bundle = match preread {
        Some(b) => b,
        None => read(&source)?,
    };
    // Refused HERE as well as inside `apply`, and deliberately so: this must
    // fail before the pre-restore snapshot is written, not after.
    bundle.refuse_if_newer()?;

    // Snapshot BEFORE touching anything. Best-effort: a shared folder that has
    // gone away must not block a restore from a file the user picked by hand,
    // which is exactly the situation where they need one most.
    let snapshot = dir.as_ref().and_then(|d| write_snapshot(app, cfg, store, d, "pre-restore"));

    let counts = apply(store, &bundle, mode)?;
    // Stage tuning is the game's: a bundle's reading adds to this PC's, and
    // replaces one only where it was read later (the game changed since).
    for row in &bundle.stage_tuning {
        if let Err(e) = store.merge_stage_tuning(row) {
            log::warn!("profile: stage {} tuning not restored: {e}", row.stage_id);
        }
    }
    // The sellfiles the bundle brought are the ones the Gear screen judges by.
    if let Some(sfc) = app.try_state::<crate::SfcVerdictState>() {
        sfc.0.reload();
    }
    // A bundle written before the saved filters moved into the
    // accounts still carries them in its config: they go to its accounts
    // that have none (`Store::seed_filter_presets`), never back into the config.
    if let Some(presets) =
        bundle.config.get("filter_presets").filter(|p| p.as_array().is_some_and(|a| !a.is_empty()))
    {
        if let Err(e) =
            store.seed_filter_presets(bundle.accounts.keys().map(String::as_str), presets)
        {
            log::warn!("profile: the bundle's saved filters not copied into its accounts: {e}");
        }
    }

    // From here on the store rows are COMMITTED, so nothing below may return
    // early: bailing out now would drop the prune debt and leave the bundle
    // looking untaken, so the next boot would silently apply it a second time.
    // A config write that fails is therefore reported in the result and
    // logged, not raised — the restore itself has already happened, and
    // saying otherwise would be a lie the user cannot act on.
    let mut config_applied = apply_config && !bundle.config.is_null();
    let mut config_error = None;
    if config_applied {
        let mut guard = cfg.config.lock().unwrap();
        let merged = merge_config(&guard, &bundle.config);
        match merged.save(&cfg.path) {
            // In memory only after the file took it, so a failed write leaves
            // both halves on the OLD config rather than disagreeing.
            Ok(()) => *guard = merged,
            Err(e) => {
                log::warn!("profile: settings not written after restore: {e}");
                config_error = Some(e.to_string());
                config_applied = false;
            }
        }
    }
    if config_applied {
        // Every window holds a copy of the settings.
        let _ = app.emit(crate::app_events::CONFIG_SAVED_EVENT, ());
    }

    // Mark the bundle as taken, so the shared copy stops reading as "incoming
    // work" the moment it has been applied — otherwise Settings keeps
    // offering a restore that has already happened, and a silent-mode app
    // would take the same bundle again on the next start.
    {
        let mut last = state.last_write_ms.lock().unwrap();
        *last = (*last).max(bundle.written_ms);
    }

    // Every account this bundle touched now owes a reconciliation, to be done
    // by the first sync that finishes cleanly. NOT here: the vault on this
    // machine may be stale or missing entirely, so nothing about a dangling id
    // can be concluded yet.
    {
        let mut awaiting = state.awaiting_prune.lock().unwrap();
        awaiting.extend(bundle.accounts.keys().cloned());
    }

    log::info!(
        "profile: restored {} row(s) from {} ({})",
        counts.total(),
        source.display(),
        bundle.machine
    );
    Ok(RestoreReport {
        source: source.display().to_string(),
        written_ms: bundle.written_ms,
        machine: bundle.machine,
        counts,
        accounts: bundle.accounts.len(),
        snapshot,
        config_applied,
        config_error,
    })
}

/// Writes a `pre-prune` snapshot of the store as it stands, best-effort.
///
/// Called immediately before the cleanup that follows a restore. That cleanup
/// deletes without asking and without a ceiling, so
/// this file IS the undo — and thinning never touches it, so it is still there
/// weeks later. A missing shared folder means no snapshot and no cleanup:
/// there would be nothing to reconcile against in the first place.
pub fn snapshot_before_prune(app: &tauri::AppHandle) -> Option<String> {
    let dir = work_dir(app)?;
    write_snapshot(app, &app.state::<ConfigState>(), &app.state::<Store>(), &dir, "pre-prune")
}

/// Writes a safety snapshot (`kind` one of [`KEEP_PREFIXES`], without its
/// dash) of the store and config as they stand, best-effort: its path, or
/// `None` with the reason logged.
fn write_snapshot(
    app: &tauri::AppHandle,
    cfg: &ConfigState,
    store: &Store,
    dir: &Path,
    kind: &str,
) -> Option<String> {
    let current = {
        let c = cfg.config.lock().unwrap();
        build(store, &c, app.package_info().version.to_string().as_str())
    };
    let at = dir.join(BACKUP_DIR).join(snapshot_name(kind, now_ms()));
    match write_packed(&at, &current) {
        Ok(()) => Some(at.display().to_string()),
        Err(e) => {
            log::warn!("profile: no {kind} snapshot: {e}");
            None
        }
    }
}

/// How often the autosave loop wakes to check the clock.
///
/// Only the RESOLUTION of the two deadlines below, not a write interval: a
/// tick with nothing due does one atomic load and goes back to sleep.
const AUTOSAVE_TICK: std::time::Duration = std::time::Duration::from_secs(1);

/// How long the edits must stop before a save is taken.
///
/// The app is driven in bursts — a filter dragged, a preset renamed letter by
/// letter, a queue reordered — and the write should land on the FINISHED
/// state, not part-way through one. Waiting for a second of quiet costs
/// nothing anybody notices and turns a burst into a single save.
const AUTOSAVE_QUIET_MS: i64 = 1_000;

/// The longest a change may go unsaved, however busy the user is.
///
/// The quiet period alone is not enough: someone working continuously never
/// produces a second of silence, and their work would sit unwritten for the
/// whole session. This is the ceiling that forces a save regardless — so the
/// debounce decides WHEN within a burst, and this decides that a burst cannot
/// postpone a save indefinitely.
const AUTOSAVE_MAX_WAIT_MS: i64 = 60_000;

/// Writes the profile bundle as the user works — the `auto_backup` half of
/// the two-PC handoff.
///
/// This is what makes naming a folder the only step: without it the shared
/// copy would only ever be as fresh as the last time someone pressed "Back up
/// now", and the other PC would restore stale work while Settings claimed it
/// was being kept up to date.
///
/// # When it writes
///
/// Not on a fixed interval, and not on the first edit of a burst. A save waits
/// for the user to STOP — [`AUTOSAVE_QUIET_MS`] of quiet — so a run of changes
/// becomes one write of the finished state rather than a write of some
/// half-edited moment in the middle of it. [`AUTOSAVE_MAX_WAIT_MS`] is the
/// ceiling that overrides the wait, so continuous work still saves.
///
/// Every decision about WHETHER to write belongs to [`write_bundle`]; this
/// loop only decides WHEN to ask. It re-reads the switch each tick, so
/// turning it off in Settings stops it without a restart.
pub async fn autosave_loop(app: tauri::AppHandle) {
    loop {
        tokio::time::sleep(AUTOSAVE_TICK).await;

        // The store is what a bundle is built from, and what records that
        // anything changed; before it opens there is nothing to write.
        let Some(store) = app.try_state::<Store>() else {
            continue;
        };
        // Nothing pending: the overwhelmingly common tick, and it costs one
        // lock.
        let Some(pending) = store.pending_changes() else {
            continue;
        };
        let Some(why) = pending.due(now_ms()) else {
            continue;
        };

        // Both the switch and the folder, re-read every tick: either can
        // change in Settings while this runs.
        let on = app
            .try_state::<ConfigState>()
            .is_some_and(|cfg| cfg.config.lock().unwrap().profile.auto_backup)
            && work_dir(&app).is_some();
        if !on {
            continue;
        }

        let handle = app.clone();
        // Off the async runtime: this serialises the store and writes to what
        // may be a disconnected network share, and neither is something to do
        // on a runtime thread.
        let wrote = tauri::async_runtime::spawn_blocking(move || {
            let cfg = handle.state::<ConfigState>();
            let store = handle.state::<Store>();
            let state = handle.state::<ProfileState>();
            write_bundle(&handle, &cfg, &store, &state, false)
        })
        .await;

        match wrote {
            Ok(Ok(kept)) => {
                // Cleared only on success, and only of what this save COVERED
                // — an edit made while the write was in flight stays pending.
                if let Some(s) = app.try_state::<Store>() {
                    s.clear_changes_through(pending.last_ms);
                }
                if kept {
                    log::info!("profile: backup kept ({why})");
                }
            }
            // Warn and keep going, LEAVING the change pending so the next tick
            // retries: a share that has gone away comes back, and a loop that
            // gave up on the first failure would stay dead for the rest of the
            // session. Settings shows the same failure on demand.
            Ok(Err(e)) => log::warn!("profile: autosave skipped: {e}"),
            Err(e) => log::warn!("profile: autosave task failed: {e}"),
        }
    }
}

/// The last write on the way out — what makes the handoff whole.
///
/// [`autosave_loop`] ticks on a timer, so work done between two ticks has not
/// reached the shared folder yet. Closing the app is precisely when that
/// matters: the user is getting up to go to the other PC, and the copy waiting
/// there must include what they just did.
///
/// Writes through [`write_bundle`] like everything else, so the SYNC COPY is
/// refreshed unconditionally while a BACKUP is still subject to the digest
/// check and the cooldown. Exit is not a reason to keep a redundant file:
/// closing the app fifty times cannot leave fifty identical backups.
///
/// # Why it is bounded
///
/// This runs on the event loop, inside the `ExitRequested` handler, so
/// whatever it does the user is watching a window that will not close. The
/// write itself is one small file — but its destination may be a network
/// share that has gone away, and a write to a dead SMB path does not fail
/// quickly, it blocks for the mount's timeout (tens of seconds). Swallowing
/// the ERROR is not enough; the wait is the problem.
///
/// So the write goes to a worker and the exit waits [`EXIT_FLUSH_TIMEOUT`]
/// for it. Past that the app closes anyway and the work stays pending — which
/// is the right trade in both directions: an unreachable share was never
/// going to receive this bundle, and the next launch still has the change
/// recorded as unsaved and writes it then.
pub fn flush_on_exit(app: &tauri::AppHandle) {
    let Some(cfg) = app.try_state::<ConfigState>() else {
        return;
    };
    {
        let c = cfg.config.lock().unwrap();
        if !c.profile.auto_backup {
            return;
        }
    }
    if work_dir(app).is_none() {
        return;
    }
    let Some(store) = app.try_state::<Store>() else {
        return;
    };

    // Nothing changed since the last save: the common close, and it writes
    // nothing rather than re-touching the folder on every exit.
    let Some(pending) = store.pending_changes() else {
        return;
    };
    if app.try_state::<ProfileState>().is_none() {
        return;
    }

    // The states are re-fetched INSIDE the worker: a `State<'_, _>` borrows
    // the handle it came from and cannot cross a thread boundary, while the
    // handle itself clones freely.
    let handle = app.clone();
    let (done, wait) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let cfg = handle.state::<ConfigState>();
        let store = handle.state::<Store>();
        let state = handle.state::<ProfileState>();
        let result = write_bundle(&handle, &cfg, &store, &state, false);
        if result.is_ok() {
            store.clear_changes_through(pending.last_ms);
        }
        // A closed receiver means the exit stopped waiting; the write still
        // finished, and saying so into the void is harmless.
        let _ = done.send(result);
    });

    match wait.recv_timeout(EXIT_FLUSH_TIMEOUT) {
        Ok(Ok(kept)) => log::info!("profile: flushed on exit (backup kept: {kept})"),
        // Logged and swallowed: a share that has gone away must not turn
        // closing the app into a crash on the way out.
        Ok(Err(e)) => log::warn!("profile: exit flush skipped: {e}"),
        Err(e) => log::warn!("profile: exit flush not waited out ({e}); change stays pending"),
    }
}

/// The longest closing the app may wait for the final write.
///
/// Long enough for any real write — local disk, or a share that is merely
/// slow — and short enough that a DEAD share costs the user a pause rather
/// than a hang they can only end in Task Manager.
const EXIT_FLUSH_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(3);

/// Reads the sync copy in `dir` ONCE at boot and seeds `state` from it.
///
/// If THIS machine wrote it, its timestamp becomes our "last write" (so the
/// app never offers to restore its own backup), its digest gates the next
/// backup, and [`ProfileState::sync_seen`] lets the first save skip
/// rewriting it unchanged. Returns the bundle when it is ANOTHER machine's
/// and `keep_foreign` asks for it — the input [`restore_on_boot`] takes, so
/// the silent restore does not read the file a second time.
pub fn read_at_boot(dir: &Path, state: &ProfileState, keep_foreign: bool) -> Option<Bundle> {
    let path = sync_source(dir);
    let b = read(&path).ok()?;
    let seen = SyncSeen::of(&path, &b);
    if b.machine == machine_name() {
        *state.last_write_ms.lock().unwrap() = b.written_ms;
        *state.last_digest.lock().unwrap() = seen.as_ref().and_then(|s| s.digest);
        *state.sync_seen.lock().unwrap() = seen;
        return None;
    }
    *state.sync_seen.lock().unwrap() = seen;
    keep_foreign.then_some(b)
}

/// The `auto_restore = "silent"` path, run during setup.
///
/// Not a command: it runs with the store just opened and no window yet, which
/// is the only moment a swap is invisible to the UI. Returns `Ok(None)` when
/// there is nothing to take — no shared folder, no bundle, or the bundle is
/// this machine's own.
///
/// `bundle` is the sync copy as boot already read it (see [`read_at_boot`]),
/// so the file is parsed once per start, not once per question asked of it.
pub fn restore_on_boot(
    app: &tauri::AppHandle,
    bundle: Option<Bundle>,
) -> Result<Option<RestoreReport>, String> {
    let cfg = app.state::<ConfigState>();
    let store = app.state::<Store>();
    let state = app.state::<ProfileState>();

    let Some(dir) = work_dir(app) else {
        return Ok(None);
    };
    let source = sync_source(&dir);
    let Some(bundle) = bundle else {
        return Ok(None);
    };
    // Our own bundle, or one we have already taken: nothing to do.
    if bundle.machine == machine_name() || bundle.written_ms <= *state.last_write_ms.lock().unwrap()
    {
        return Ok(None);
    }

    // MERGE, not the rollback the manual door does: this is the two-PC
    // handoff, and the player may have worked on this machine since the
    // bundle was written. Replacing here would delete that work on every
    // boot — the exact opposite of what the sync copy is for.
    let written_ms = bundle.written_ms;
    let report = restore_bundle(
        app,
        &cfg,
        &store,
        &state,
        Some(source.display().to_string()),
        Some(bundle),
        true,
        ImportMode::Merge,
    )?;
    // Mark it taken, so this boot's own backup does not immediately look like
    // incoming work and the next start does not restore it again.
    *state.last_write_ms.lock().unwrap() = written_ms;
    Ok(Some(report))
}

/// The backups available to restore from, newest first — what the manual
/// restore list shows.
#[tauri::command]
pub fn profile_backups(app: tauri::AppHandle) -> Vec<BackupEntry> {
    let Some(dir) = work_dir(&app) else {
        return Vec::new();
    };
    list_backups(&dir)
        .into_iter()
        .map(|b| BackupEntry {
            path: b.path.display().to_string(),
            name: b.name,
            modified_ms: b.modified_ms,
            protected: b.protected,
        })
        .collect()
}

/// One row of the manual restore list.
#[derive(Debug, Clone, Serialize)]
pub struct BackupEntry {
    pub path: String,
    pub name: String,
    pub modified_ms: i64,
    /// A pre-restore/pre-prune snapshot: shown apart, never auto-thinned.
    pub protected: bool,
}

/// What a folder holds, so the UI can ask "move 2,140 files (1.4 GB)?"
/// rather than "move your work?" — the size is the whole reason someone
/// declines.
#[derive(Debug, Clone, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderSize {
    pub files: usize,
    pub bytes: u64,
}

/// The top-level entries the work folder is OURS to move: the current copy,
/// the backup history, and the fight archive.
///
/// Named explicitly rather than "everything in the folder", because with no
/// folder set the work folder resolves to the app's own data folder — which
/// also holds `config.toml`, the live `index.db`, the `sellfiles/` folder and
/// `icon-index/`. Moving those would copy a database the app has open and
/// then delete the original.
const OWNED: &[&str] = &[SYNC_FILE, PLAIN_SYNC_FILE, BACKUP_DIR, crate::fightarchive::DIR_NAME];

/// How much sits in the CURRENT work folder, for the move prompt. Counts only
/// what a move would actually touch ([`OWNED`]).
#[tauri::command]
pub fn profile_folder_size(app: tauri::AppHandle, of: Option<String>) -> FolderSize {
    // `of`: a folder that is the work folder no longer, measured before the
    // move out of it is offered.
    let Some(dir) = of.map(PathBuf::from).or_else(|| work_dir(&app)) else {
        return FolderSize::default();
    };
    let (files, bytes) = crate::fightarchive::measure_scoped(&dir, Some(OWNED));
    FolderSize { files, bytes }
}

/// Moves everything from the old work folder to the new one: copy, verify,
/// then delete.
///
/// Called AFTER the new folder is saved, with the old path handed in — the
/// config no longer knows it by then. Declining simply never calls this, and
/// the old folder is left exactly as it was.
///
/// Off the UI thread: this is potentially gigabytes onto what may be a network
/// share, and it must not freeze the window.
#[tauri::command]
pub async fn profile_move_folder(
    app: tauri::AppHandle,
    from: String,
) -> Result<crate::fightarchive::MoveReport, String> {
    let Some(to) = work_dir(&app) else {
        return Err(err_msg(app_messages::PROFILE_NO_STORAGE));
    };
    let from = PathBuf::from(from.trim());
    if from.as_os_str().is_empty() || from == to {
        return Ok(crate::fightarchive::MoveReport::default());
    }
    let report = tauri::async_runtime::spawn_blocking(move || {
        crate::fightarchive::move_tree(&from, &to, Some(OWNED))
    })
    .await
    .map_err(appconfig::internal)?
    .map_err(appconfig::cannot_save)?;
    // The archive moved with everything else, so re-point it at its new home
    // before anything writes another fight.
    repoint_archive(&app);
    Ok(report)
}

/// Points the fight archive at wherever it belongs RIGHT NOW — inside the
/// work folder when fights are kept, at the throwaway temp folder when they
/// are not.
///
/// Called whenever either input changes (the folder, the switch), so the
/// change takes effect immediately rather than at the next start.
pub fn repoint_archive(app: &tauri::AppHandle) {
    let keep = app
        .try_state::<ConfigState>()
        .is_some_and(|cfg| cfg.config.lock().unwrap().profile.keep_fights);
    let dir = crate::fightarchive::resolve(work_dir(app).as_deref(), keep);
    match &dir {
        Some(d) => log::info!("fight archive now at {}", d.display()),
        None => log::warn!("fight archive unavailable (nowhere to store it)"),
    }
    app.state::<crate::FightArchive>().set(dir.clone());
    // A folder pointed at may hold plain captures (`compress_old`), and a
    // work folder plain backups (`pack_old_backups`).
    if let Some(d) = &dir {
        crate::fightarchive::compress_old_in_background(d);
    }
    if let Some(w) = work_dir(app) {
        pack_old_backups_in_background(&w);
    }
}

/// Re-points the archive after a Settings change, and answers where it landed
/// so the card can say so without a second round trip.
#[tauri::command]
pub fn profile_apply_fight_setting(app: tauri::AppHandle) -> String {
    repoint_archive(&app);
    app.state::<crate::FightArchive>().get().map(|d| d.display().to_string()).unwrap_or_default()
}

/// Deletes every archived fight in the work folder — what switching fights
/// OFF offers to do with the ones already saved (the house rule: a big
/// removal asks first, and this is the "yes, delete them" arm).
#[tauri::command]
pub async fn profile_drop_fights(app: tauri::AppHandle) -> Result<usize, String> {
    let Some(dir) = work_dir(&app).map(|d| d.join(crate::fightarchive::DIR_NAME)) else {
        return Ok(0);
    };
    let gone = tauri::async_runtime::spawn_blocking(move || {
        let (files, _) = crate::fightarchive::measure(&dir);
        let _ = std::fs::remove_dir_all(&dir);
        files
    })
    .await
    .map_err(appconfig::internal)?;
    // Whatever it writes next needs a folder that exists again.
    repoint_archive(&app);
    Ok(gone)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const DAY: i64 = appconfig::DAY_MS;

    fn file(name: &str, modified_ms: i64) -> BackupFile {
        BackupFile {
            path: PathBuf::from(name),
            name: name.to_string(),
            modified_ms,
            protected: KEEP_PREFIXES.iter().any(|p| name.starts_with(p)),
        }
    }

    /// Mid-packing a backup is a plain file AND its packed twin: one backup,
    /// judged once by the packed copy — never the twin's bucket-mate, which
    /// would doom the packed copy just before the pass removes the plain one.
    #[test]
    fn a_backup_mid_packing_is_judged_once() {
        let now = 1_800_000_000_000;
        let files = vec![
            file("a.json", now - 100 * DAY),
            file("a.json.zst", now - 100 * DAY),
            file("b.json.zst", now - 200 * DAY),
        ];
        assert!(thin(&files, now).is_empty());
    }

    /// The last day is kept in full — that is where "undo what I just did"
    /// lives, and a 15-minute cooldown puts at most ~96 files in it.
    #[test]
    fn everything_from_the_last_day_survives() {
        let now = 1_800_000_000_000;
        let files: Vec<_> =
            (0..20).map(|i| file(&format!("b{i}.json"), now - i * 3_600_000 / 2)).collect();
        assert!(thin(&files, now).is_empty());
    }

    /// Beyond a day, one per day survives for a fortnight — and it is the
    /// NEWEST of each day, not an arbitrary one.
    #[test]
    fn older_backups_thin_to_one_a_day() {
        let now = 1_800_000_000_000;
        // Three on the same day two days back, plus an older anchor so the
        // "always keep the oldest" rule lands on that instead of on one of
        // the three under test.
        let files = vec![
            file("newest.json", now - 2 * DAY),
            file("middle.json", now - 2 * DAY - 3_600_000),
            file("oldest.json", now - 2 * DAY - 7_200_000),
            file("anchor.json", now - 9 * DAY),
        ];
        let doomed = thin(&files, now);
        assert_eq!(doomed.len(), 2, "one of the day's three is kept");
        assert!(
            !doomed.contains(&PathBuf::from("newest.json")),
            "the newest of a day is the survivor"
        );
        assert!(!doomed.contains(&PathBuf::from("anchor.json")), "oldest kept");
    }

    /// The cooldown is measured from a tag read back out of the FILENAME,
    /// so it survives a restart. Held in memory alone it would start empty on
    /// every launch and exempt the first save of each session — someone who
    /// opens and closes the app would collect a backup per launch, which is
    /// the churn the cooldown exists to prevent.
    #[test]
    fn a_backups_own_name_says_when_this_machine_wrote_it() {
        let written = 1_800_000_000_000;
        let name = backup_name(written, &machine_name());

        // Round-tripped through the name, to the second — which is all the
        // tag carries, and all a cooldown measured in minutes needs.
        let read_back = untag(&name).expect("our own name parses");
        assert_eq!(read_back, written - written.rem_euclid(1000));
    }

    /// And only OUR backups are read: the shared folder holds the other PC's
    /// too, tagged by a clock that is not ours, so measuring against one of
    /// theirs could hold a backup off indefinitely or never hold one at all.
    #[test]
    fn the_other_pcs_backups_do_not_set_our_cooldown() {
        let dir =
            std::env::temp_dir().join(format!("ruestmeister-cooldown-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join(BACKUP_DIR)).unwrap();

        let mine = 1_800_000_000_000;
        let theirs = mine + 10 * 60_000; // ten minutes "later", by their clock
        std::fs::write(dir.join(BACKUP_DIR).join(backup_name(mine, &machine_name())), "{}")
            .unwrap();
        std::fs::write(dir.join(BACKUP_DIR).join(backup_name(theirs, "SOME-OTHER-PC")), "{}")
            .unwrap();
        // And the nastier neighbour: a machine whose name ENDS with ours. A
        // tail comparison would read this as one of ours and take its clock.
        std::fs::write(
            dir.join(BACKUP_DIR).join(backup_name(theirs, &format!("HOME-{}", machine_name()))),
            "{}",
        )
        .unwrap();

        let found = last_backup_here(&dir).expect("ours is found");
        assert_eq!(found, mine - mine.rem_euclid(1000), "and theirs is ignored");

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// A pre-restore or pre-prune snapshot is never thinned, however old: it
    /// is the undo for the one operation that can destroy work.
    #[test]
    fn safety_snapshots_are_never_thinned() {
        let now = 1_800_000_000_000;
        // Three ordinary files in one ancient month: the newest claims the
        // bucket, the oldest is spared by the oldest-kept rule, so exactly the
        // middle one goes — and neither snapshot is ever a candidate.
        let files = vec![
            file("pre-restore-2020-01-01T0000.json", now - 900 * DAY),
            file("pre-prune-2020-01-01T0000.json", now - 900 * DAY),
            file("2020-01-03.json", now - 900 * DAY),
            file("2020-01-02.json", now - 901 * DAY),
            file("2020-01-01.json", now - 902 * DAY),
        ];
        let doomed = thin(&files, now);
        assert_eq!(doomed, vec![PathBuf::from("2020-01-02.json")]);
        assert!(doomed.iter().all(|p| !p.to_string_lossy().starts_with("pre-")));
    }

    /// Years of daily backups collapse to a bounded set: a fortnight of days,
    /// eight weeks of weeks, then one a month for ever.
    #[test]
    fn long_histories_stay_bounded_and_keep_a_monthly() {
        let now = 1_800_000_000_000;
        // Two years, one backup a day.
        let files: Vec<_> = (0..730).map(|i| file(&format!("b{i}.json"), now - i * DAY)).collect();
        let kept = files.len() - thin(&files, now).len();
        // 1 (today) + 13 daily + ~8 weekly + ~20 monthly, with bucket edges
        // making the exact count clock-dependent.
        assert!((35..=60).contains(&kept), "two years should thin to a few dozen, got {kept}");
        // The oldest file survives by the explicit rule, even though a newer
        // backup shares its calendar month — it is the deepest restore point.
        assert!(!thin(&files, now).contains(&PathBuf::from("b729.json")));
    }

    /// The oldest backup is kept even when its bucket already has a survivor.
    /// Two files in one month, both ancient: the newest claims the bucket, and
    /// the oldest is spared anyway.
    #[test]
    fn the_oldest_backup_is_always_kept() {
        let now = 1_800_000_000_000;
        let files = vec![
            file("recent.json", now - 400 * DAY),
            file("ancient-a.json", now - 800 * DAY),
            // Same month as ancient-a, one day apart.
            file("ancient-b.json", now - 801 * DAY),
        ];
        let doomed = thin(&files, now);
        assert!(
            !doomed.contains(&PathBuf::from("ancient-b.json")),
            "the oldest survives its bucket losing"
        );
    }

    /// The config that travels carries the user's settings and NOT this
    /// machine's install paths, ports, or the profile settings themselves.
    #[test]
    fn machine_specific_config_never_travels() {
        let mut cfg = appconfig::Config::default();
        cfg.paths.game_dir = "C:\\Games\\Raid".into();
        cfg.profile.dir = "D:\\OneDrive\\ruestmeister".into();
        cfg.optimizer.results_shown = 42;

        let shared = shareable_config(&cfg);
        let obj = shared.as_object().expect("an object");
        assert!(!obj.contains_key("paths"), "install paths stay home");
        assert!(!obj.contains_key("ports"), "so do ports");
        assert!(!obj.contains_key("profile"), "and the sync settings");
        assert!(!obj.contains_key("agent"), "and the agent token");
        assert_eq!(shared["optimizer"]["results_shown"], 42, "real settings travel");
    }

    /// Merging keeps this machine's paths and profile block while taking the
    /// other machine's settings.
    #[test]
    fn merging_keeps_this_machines_paths() {
        let mut here = appconfig::Config::default();
        here.paths.game_dir = "C:\\Here\\Raid".into();
        here.profile.dir = "D:\\Here\\share".into();
        here.optimizer.results_shown = 10;

        let mut there = appconfig::Config::default();
        there.paths.game_dir = "E:\\There\\Raid".into();
        there.optimizer.results_shown = 42;
        there.stats.assumed_ignore_def = 0.25;

        let merged = merge_config(&here, &shareable_config(&there));
        assert_eq!(merged.paths.game_dir, "C:\\Here\\Raid", "path stays");
        assert_eq!(merged.profile.dir, "D:\\Here\\share", "so does the share");
        assert_eq!(merged.optimizer.results_shown, 42, "settings come across");
        assert!((merged.stats.assumed_ignore_def - 0.25).abs() < f64::EPSILON);
    }

    /// A bundle from a NEWER app is refused rather than half-read.
    #[test]
    fn a_newer_format_is_refused() {
        let bundle = Bundle {
            kind: default_kind(),
            format: FORMAT + 1,
            written_ms: 0,
            machine: "PC-B".into(),
            app_version: "9.9.9".into(),
            config: Value::Null,
            accounts: Default::default(),
            stage_tuning: Vec::new(),
        };
        assert!(!bundle.compatible());
    }

    /// The digest ignores when and where a bundle was written, so an app that
    /// saved fifty times without the user changing anything produces one
    /// backup rather than fifty.
    #[test]
    fn the_digest_ignores_time_and_machine() {
        let mk = |ms: i64, machine: &str| Bundle {
            kind: default_kind(),
            format: FORMAT,
            written_ms: ms,
            machine: machine.into(),
            app_version: "1.0.0".into(),
            config: json!({"optimizer": {"results_shown": 10}}),
            accounts: [("acct".to_string(), json!({"presets": []}))].into_iter().collect(),
            stage_tuning: Vec::new(),
        };
        assert_eq!(mk(1, "PC-A").digest(), mk(999, "PC-B").digest());

        let mut changed = mk(1, "PC-A");
        changed.config = json!({"optimizer": {"results_shown": 11}});
        assert_ne!(mk(1, "PC-A").digest(), changed.digest(), "real edits show");
    }

    /// A machine name that cannot be a filename still produces one.
    #[test]
    fn odd_machine_names_still_make_filenames() {
        assert_eq!(sanitize("PC/2"), "PC_2");
        assert_eq!(sanitize(""), "unknown");
        assert!(backup_name(1_800_000_000_000, "PC-A").ends_with("-PC-A.json.zst"));
    }

    /// A burst of edits saves ONCE, when it stops — not on the first one, and
    /// not part-way through.
    #[test]
    fn a_burst_of_edits_waits_for_quiet() {
        let start = 1_800_000_000_000;
        let mut run = Dirty { first_ms: start, last_ms: start };

        // Mid-burst: an edit every 200 ms never reaches a second of quiet, so
        // nothing is written over the half-finished state.
        for step in 1..=4 {
            let now = start + step * 200;
            assert!(run.due(now).is_none(), "still typing at +{}ms", step * 200);
            run.last_ms = now;
        }

        // The moment the edits stop, the quiet period elapses and the save is
        // taken — of the finished state, once.
        let stopped = run.last_ms;
        assert!(run.due(stopped + AUTOSAVE_QUIET_MS - 1).is_none());
        assert!(run.due(stopped + AUTOSAVE_QUIET_MS).is_some());
    }

    /// Continuous work still saves: the quiet period alone would postpone a
    /// save for as long as the user keeps going, so the ceiling forces one.
    #[test]
    fn unbroken_work_still_saves_at_the_ceiling() {
        let start = 1_800_000_000_000;
        let mut run = Dirty { first_ms: start, last_ms: start };
        // An edit every half second, forever — never a second of quiet.
        let mut now = start;
        let mut saved_at = None;
        while now < start + AUTOSAVE_MAX_WAIT_MS * 2 {
            now += 500;
            run.last_ms = now;
            if run.due(now).is_some() {
                saved_at = Some(now);
                break;
            }
        }
        let at = saved_at.expect("the ceiling forces a save");
        assert!(at - start >= AUTOSAVE_MAX_WAIT_MS, "and not before the ceiling");
        assert!(at - start < AUTOSAVE_MAX_WAIT_MS + 1_000, "and not long after it");
    }

    fn scratch(tag: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("ruestmeister-profile-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn bundle_with(accounts: Value) -> Bundle {
        Bundle {
            kind: default_kind(),
            format: FORMAT,
            written_ms: 1,
            machine: machine_name(),
            app_version: "test".into(),
            config: json!({}),
            accounts: serde_json::from_value(accounts).unwrap(),
            stage_tuning: Vec::new(),
        }
    }

    /// A save whose work is already in the sync copy leaves the file alone;
    /// new work, or a file someone else replaced, writes it again — and what
    /// it writes reads back as the same bundle.
    #[test]
    fn the_sync_copy_is_skipped_when_it_already_holds_this_work() {
        let dir = scratch("synccopy");
        let path = dir.join(SYNC_FILE);
        let seen = std::sync::Mutex::new(None);
        let a = bundle_with(json!({"acc": {"presets": []}}));

        assert!(write_sync_copy(&path, &a, a.digest(), &seen).unwrap(), "first save writes");
        let back = read(&path).unwrap();
        assert_eq!(back.digest(), a.digest(), "the compact copy reads back whole");
        assert!(!write_sync_copy(&path, &a, a.digest(), &seen).unwrap(), "unchanged: skipped");

        let b = bundle_with(json!({"acc": {"presets": [1]}}));
        assert!(write_sync_copy(&path, &b, b.digest(), &seen).unwrap(), "new work writes");

        // Replaced from outside (the other PC): the memory no longer
        // describes the file, so even unchanged work is written again.
        std::fs::write(&path, "{}").unwrap();
        assert!(
            write_sync_copy(&path, &b, b.digest(), &seen).unwrap(),
            "a foreign file is replaced"
        );

        // Boot seeds the same memory from the file it finds.
        let state = ProfileState::default();
        assert!(read_at_boot(&dir, &state, true).is_none(), "our own copy is not offered back");
        assert_eq!(*state.last_digest.lock().unwrap(), Some(b.digest()));
        assert!(!write_sync_copy(&path, &b, b.digest(), &state.sync_seen).unwrap());

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The sync copy is what the OTHER PC reads, so it must never be absent:
    /// an overwrite replaces the file in one step rather than removing it and
    /// then renaming into the gap.
    #[test]
    fn overwriting_the_sync_copy_never_removes_it_first() {
        let dir = scratch("atomic");
        let path = dir.join(SYNC_FILE);

        write_atomic(&path, "first").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "first");

        // The overwrite lands whole, over an existing file, on every platform
        // — the case that used to need a remove first.
        write_atomic(&path, "second").unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "second");
        assert!(!path.with_extension("json.tmp").exists(), "no temp left");

        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Every bundle file is packed, and `read` takes a plain one too — by
    /// content, whatever its name says.
    #[test]
    fn a_bundle_is_written_packed_and_read_either_way() {
        let dir = scratch("packed");
        let b = bundle_with(json!({"acc": {"presets": [1, 2, 3]}}));
        let packed = dir.join("a.json.zst");
        write_packed(&packed, &b).unwrap();
        assert!(is_packed(&std::fs::read(&packed).unwrap()), "packed on disk");
        assert_eq!(read(&packed).unwrap().digest(), b.digest());

        let plain = dir.join("b.json");
        std::fs::write(&plain, serde_json::to_string(&b).unwrap()).unwrap();
        assert_eq!(read(&plain).unwrap().digest(), b.digest(), "a plain one still reads");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Packing migration of the sync copy: a plain `profile.json` is read
    /// while it is the only one, and goes once this machine writes the
    /// packed copy — a stale plain one is never read after.
    #[test]
    fn a_plain_sync_copy_is_read_until_the_packed_one_replaces_it() {
        let dir = scratch("plain-sync");
        let old = bundle_with(json!({"acc": {"presets": [1]}}));
        std::fs::write(dir.join(PLAIN_SYNC_FILE), serde_json::to_string(&old).unwrap()).unwrap();
        assert_eq!(sync_source(&dir), dir.join(PLAIN_SYNC_FILE));
        let state = ProfileState::default();
        read_at_boot(&dir, &state, true);
        assert_eq!(*state.last_digest.lock().unwrap(), Some(old.digest()), "read at boot");

        let new = bundle_with(json!({"acc": {"presets": [2]}}));
        assert!(write_sync_copy(&sync_path(&dir), &new, new.digest(), &state.sync_seen).unwrap());
        assert_eq!(sync_source(&dir), sync_path(&dir), "the packed one wins");
        assert_eq!(read(&sync_source(&dir)).unwrap().digest(), new.digest());
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Packing migration of the backups: a plain one is packed, reads back
    /// the same, keeps its modified time (what thinning buckets by) and its
    /// place in the cooldown; a safety snapshot stays protected; anything not
    /// a bundle file is left alone.
    #[test]
    fn an_old_backup_is_packed_and_keeps_its_place_in_history() {
        let dir = scratch("pack-backups");
        let backups = dir.join(BACKUP_DIR);
        std::fs::create_dir_all(&backups).unwrap();
        let b = bundle_with(json!({"acc": {"presets": [7]}}));
        let written = 1_800_000_000_000;
        let plain = backups.join(format!("{}{PLAIN_EXT}", backup_stem(written, &machine_name())));
        std::fs::write(&plain, serde_json::to_string_pretty(&b).unwrap()).unwrap();
        let long_ago = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_700_000_000);
        std::fs::File::options().write(true).open(&plain).unwrap().set_modified(long_ago).unwrap();
        std::fs::write(backups.join("notes.txt"), "mine").unwrap();
        // A safety snapshot as an older version named it.
        let snapshot = backups.join("pre-prune-2026-08-31T182921.json");
        std::fs::write(&snapshot, serde_json::to_string(&b).unwrap()).unwrap();
        let listed: Vec<_> = list_backups(&dir).into_iter().filter(|f| !f.protected).collect();
        assert_eq!(listed.len(), 1, "a plain backup is listed");
        // A restore picked from that list just before the pass still finds it.
        let picked = listed[0].path.clone();

        pack_old_backups(&dir);
        assert!(!plain.exists(), "plain removed");
        let all = list_backups(&dir);
        let kept = all.iter().find(|f| f.protected).expect("the snapshot is still listed");
        assert_eq!(kept.name, "pre-prune-2026-08-31T182921.json.zst", "packed, still protected");
        assert!(!snapshot.exists());
        let after: Vec<_> = all.into_iter().filter(|f| !f.protected).collect();
        assert_eq!(after.len(), 1);
        assert!(after[0].name.ends_with(PACKED_EXT));
        assert_eq!(after[0].modified_ms, 1_700_000_000_000, "modified time kept");
        assert_eq!(read(&after[0].path).unwrap().digest(), b.digest(), "same content");
        assert_eq!(read(&picked).unwrap().digest(), b.digest(), "the old name still reads");
        assert_eq!(last_backup_here(&dir), Some(written - written.rem_euclid(1000)));
        assert!(backups.join("notes.txt").exists(), "not a bundle file: untouched");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
