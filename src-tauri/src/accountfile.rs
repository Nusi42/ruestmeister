//! One account in one zip, for someone who helps: exported here, imported on
//! another PC beside the accounts already there.
//!
//! # Why this is not the profile bundle
//!
//! A bundle (`profile.rs`) is the user's own work on its way to the user's
//! own other PC, and leaves out what the game can be asked for again. This is
//! one account on its way to somebody else, who can never ask the game for
//! it: it carries the vault and the roster too, and lands as an account of
//! its own ([`Store::import_whole`]), never over the reader's work.
//!
//! # What must never be in it
//!
//! Access keys, chats, folder paths and the other accounts on this PC. So the
//! settings go through a list of what MAY travel ([`SETTINGS_THAT_TRAVEL`]),
//! where a section added later stays home until someone lists it, and every
//! log line goes through [`Scrub`].
//!
//! # Reading a file somebody sent
//!
//! The zip is a stranger's. Nothing in it names a place on this disk: only
//! the entries known here are read, each up to a limit, and what is written
//! goes to names made here ([`files_dir`], a log's and a battle's own checked
//! name). Its settings are shown and kept beside its logs, never applied.

use std::io::{Read, Seek, Write};
use std::path::{Path, PathBuf};

use appconfig::{app_messages, err_msg, UiMsg, ARENA_LOG_FAMILY, BRIDGE_KEY_FILE};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::Manager;
use zip::write::SimpleFileOptions;

use crate::store::{now_ms, StageTuning, Store, WholeAccount, TEAMS_FAMILY};
use crate::zpack::PACKED_EXT;

/// The file's format version.
pub const FORMAT: u32 = 1;
/// What an account file answers [`crate::dropfile::Envelope::kind`] with.
pub const KIND: &str = appconfig::ACCOUNT_FILE_KIND;

/// The entry read before anything else: small, and first in the zip.
const MANIFEST: &str = "account.json";
const DATA: &str = "data.json";
const SETTINGS: &str = "settings.json";
const LOGS: &str = "logs/";
const FIGHTS: &str = "battles/";

/// The most each entry may unpack to: a zip can claim a few bytes and
/// unpack to a full disk.
const MAX_MANIFEST: u64 = 1 << 20;
const MAX_SETTINGS: u64 = 8 << 20;
const MAX_DATA: u64 = 2 << 30;
const MAX_LOG: u64 = 16 << 20;
const MAX_LOGS: usize = 40;
const MAX_FIGHT: u64 = 256 << 20;
const MAX_FIGHTS_TOTAL: u64 = 8 << 30;

/// How much smaller the account's text and the logs get in the zip, for the
/// size shown before exporting.
const PACKS_TO: u64 = 10;

/// The settings an account file carries. A list of what MAY go, not of what
/// may not: `agent` holds keys, `paths` and `profile` folders, and an
/// add-on's settings (`ext`) could hold anything.
const SETTINGS_THAT_TRAVEL: [&str; 16] = [
    "launch",
    "recorder",
    "optimizer",
    "stats",
    "arena",
    "battle_model",
    "enemy",
    "enemies",
    "roster",
    "gear",
    "nav",
    "appearance",
    "selection",
    "battles",
    "sfc",
    "updates",
];

/// What the file says about itself: read alone, before anything is imported.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Manifest {
    pub kind: String,
    pub format: u32,
    pub app_version: String,
    pub written_ms: i64,
    pub account_id: String,
    /// The in-game name.
    pub label: Option<String>,
    pub last_sync_ms: i64,
    pub champions: usize,
    pub pieces: usize,
    pub teams: usize,
    pub cpu: String,
    pub cpu_cores: usize,
    /// How the Optimizer ran there: what a run is replayed with.
    pub optimizer_cores: usize,
    pub auto_finish: bool,
    pub converge_seconds: u32,
    pub arena: bool,
    pub logs: usize,
    pub fights: usize,
    pub note: String,
}

/// Which parts the user ticked.
#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Parts {
    pub arena: bool,
    pub logs: bool,
    pub fights: bool,
}

/// What each part would weigh in the zip, about.
#[derive(Debug, Clone, Serialize)]
pub struct Preview {
    pub account_bytes: u64,
    pub arena_bytes: u64,
    pub log_bytes: u64,
    pub fights: usize,
    pub fight_bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
pub struct Exported {
    pub path: String,
    pub name: String,
    pub bytes: u64,
}

/// An account file as the import dialog shows it.
#[derive(Debug, Clone, Serialize)]
pub struct Peek {
    #[serde(flatten)]
    pub manifest: Manifest,
    /// The name an earlier import of this account has here.
    pub imported_as: Option<String>,
}

/// The account's rows and the stages' enemies seen in its battles.
#[derive(Serialize, Deserialize)]
struct Data {
    account: WholeAccount,
    /// The game's own numbers, learned by fighting a stage: a damage run
    /// reads differently without them.
    #[serde(default)]
    stage_tuning: Vec<StageTuning>,
}

// ---------------------------------------------------------------------------
// what may leave
// ---------------------------------------------------------------------------

fn settings_that_travel(cfg: &appconfig::Config) -> Value {
    let mut v = serde_json::to_value(cfg).unwrap_or(Value::Null);
    if let Some(map) = v.as_object_mut() {
        map.retain(|k, _| SETTINGS_THAT_TRAVEL.contains(&k.as_str()));
    }
    v
}

/// Takes out of a log what an account file promises not to hold.
struct Scrub {
    /// Exact words and what stands in their place, longest first.
    words: Vec<(String, &'static str)>,
}

impl Scrub {
    fn new(
        cfg: &appconfig::Config,
        others: &[String],
        extra: &[String],
        home: Option<&Path>,
    ) -> Self {
        let mut words: Vec<(String, &'static str)> = Vec::new();
        // Spelled with "/" a path ends at a blank (`without_folders`), and a
        // user's name may hold one.
        if let Some(home) = home.and_then(Path::to_str) {
            words.push((home.replace('\\', "/"), "C:/home"));
        }
        for key in [&cfg.agent.token, &cfg.agent.api_key].into_iter().chain(extra) {
            words.push((key.trim().to_string(), "[key]"));
        }
        words.push((cfg.agent.api_url.trim().to_string(), "[address]"));
        words.extend(others.iter().map(|w| (w.trim().to_string(), "[other account]")));
        // A word of one or two letters would tear up every line, and tells
        // nobody anything.
        words.retain(|(w, _)| w.chars().count() > 2);
        words.sort_by_key(|(w, _)| std::cmp::Reverse(w.len()));
        Self { words }
    }

    fn text(&self, text: &str) -> String {
        let mut out = String::with_capacity(text.len());
        for line in text.split_inclusive('\n') {
            let mut line = line.to_string();
            for (word, stand_in) in &self.words {
                if line.contains(word.as_str()) {
                    line = line.replace(word.as_str(), stand_in);
                }
            }
            out.push_str(&without_long_hex(&without_folders(&line)));
        }
        out
    }
}

/// Every folder of a path in `line` replaced by "…", the file's name kept:
/// `C:\Users\someone\x\config.toml` reads `…\config.toml`. A path may hold
/// blanks, so it runs on to the last backslash before a character no path
/// has; taking a word too many is the safe side.
fn without_folders(line: &str) -> String {
    let chars: Vec<char> = line.chars().collect();
    let sep = |c: char| c == '\\' || c == '/';
    let mut out = String::with_capacity(line.len());
    let mut i = 0;
    while i < chars.len() {
        let at = |n: usize| chars.get(i + n).copied().unwrap_or('\0');
        let boundary = i == 0 || !chars[i - 1].is_alphanumeric();
        let drive = boundary && at(0).is_ascii_alphabetic() && at(1) == ':' && sep(at(2));
        let share = at(0) == '\\' && at(1) == '\\' && at(2).is_alphanumeric();
        if !drive && !share {
            out.push(chars[i]);
            i += 1;
            continue;
        }
        let from = i + 2;
        let end = (from..chars.len())
            .find(|&n| matches!(chars[n], ':' | '"' | '<' | '>' | '|' | '?' | '*' | '\r' | '\n'))
            .unwrap_or(chars.len());
        // A path spelled with "/" ends at a blank: "/" is ordinary text too.
        let backslashes = share || chars[from] == '\\';
        let blank_after = |n: usize| (n..end).find(|&n| chars[n].is_whitespace()).unwrap_or(end);
        let last_sep = |to: usize| (from..to).rev().find(|&n| sep(chars[n]));
        let last = if backslashes {
            // One spelled with both ("C:\\Users\\x/y") runs on past the "/" too.
            let slash = (from..end).rev().find(|&n| chars[n] == '\\').unwrap_or(from);
            last_sep(blank_after(slash))
        } else {
            last_sep(blank_after(from))
        };
        out.push('…');
        // A share with nothing under it is all folder.
        i = last.unwrap_or(end);
    }
    out
}

/// A run of 32 hex digits or more is a key or a token, never a game id.
fn without_long_hex(line: &str) -> String {
    let mut out = String::with_capacity(line.len());
    let mut run = String::new();
    for c in line.chars().chain(std::iter::once('\0')) {
        if c.is_ascii_hexdigit() {
            run.push(c);
            continue;
        }
        out.push_str(if run.len() >= 32 { "[key]" } else { &run });
        run.clear();
        if c != '\0' {
            out.push(c);
        }
    }
    out
}

// ---------------------------------------------------------------------------
// writing
// ---------------------------------------------------------------------------

/// Everything an export reads that is not in the store.
struct Source {
    cfg: appconfig::Config,
    logs: Vec<PathBuf>,
    archive: Option<PathBuf>,
    /// Keys kept outside the settings (the game connection's).
    keys: Vec<String>,
    /// The user's own folder: its name is often the user's.
    home: Option<PathBuf>,
}

fn source(app: &tauri::AppHandle) -> Source {
    let cfg = app.state::<crate::ConfigState>().config.lock().unwrap().clone();
    let work = cfg.profile.effective_dir(crate::app_data_dir(app).as_deref());
    let archive = crate::fightarchive::resolve(work.as_deref(), cfg.profile.keep_fights);
    let mut logs: Vec<PathBuf> = app
        .path()
        .app_log_dir()
        .ok()
        .and_then(|d| std::fs::read_dir(d).ok())
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "log"))
        .collect();
    logs.sort();
    let keys = app
        .path()
        .app_local_data_dir()
        .ok()
        .and_then(|d| std::fs::read_to_string(d.join(BRIDGE_KEY_FILE)).ok())
        .into_iter()
        .collect();
    Source { cfg, logs, archive, keys, home: app.path().home_dir().ok() }
}

/// The recorded battles of one account. A battle from before the account was
/// kept with it could be anyone's on this PC, so it stays home.
fn fights_of(archive: Option<&Path>, account_id: &str) -> Vec<PathBuf> {
    let Some(dir) = archive else { return Vec::new() };
    crate::fightarchive::read_index(dir)
        .fights
        .iter()
        .filter(|f| f.account.as_deref() == Some(account_id))
        .map(|f| dir.join(format!("{}{PACKED_EXT}", f.key)))
        .filter(|p| p.is_file())
        .collect()
}

fn size_of(paths: &[PathBuf]) -> u64 {
    paths.iter().filter_map(|p| p.metadata().ok()).map(|m| m.len()).sum()
}

fn preview(store: &Store, src: &Source, account_id: &str) -> Result<Preview, String> {
    let weight = |a: &WholeAccount| -> Result<u64, String> {
        Ok(serde_json::to_vec(a).map_err(appconfig::internal)?.len() as u64)
    };
    let with = weight(&store.export_whole(account_id, &[])?)?;
    let without = weight(&store.export_whole(account_id, &[ARENA_LOG_FAMILY])?)?;
    let fights = fights_of(src.archive.as_deref(), account_id);
    Ok(Preview {
        account_bytes: without / PACKS_TO,
        arena_bytes: with.saturating_sub(without) / PACKS_TO,
        log_bytes: size_of(&src.logs) / PACKS_TO,
        fight_bytes: size_of(&fights),
        fights: fights.len(),
    })
}

/// How many entries `family`'s own list holds.
fn count(store: &Store, account_id: &str, family: &str) -> usize {
    match &store.family_value(account_id, family)[family] {
        Value::Array(rows) => rows.len(),
        Value::Object(rows) => rows.len(),
        _ => 0,
    }
}

fn write_zip(
    store: &Store,
    src: &Source,
    account_id: &str,
    parts: Parts,
    note: &str,
    out: impl Write + Seek,
) -> Result<(), String> {
    let without: &[&str] = if parts.arena { &[] } else { &[ARENA_LOG_FAMILY] };
    let account = store.export_whole(account_id, without)?;
    let logs = if parts.logs { src.logs.as_slice() } else { &[] };
    let fights =
        if parts.fights { fights_of(src.archive.as_deref(), account_id) } else { Vec::new() };
    let optimizer = &src.cfg.optimizer;
    let manifest = Manifest {
        kind: KIND.into(),
        format: FORMAT,
        app_version: env!("CARGO_PKG_VERSION").into(),
        written_ms: now_ms(),
        account_id: account_id.into(),
        label: account.label.clone(),
        last_sync_ms: account.last_sync_ms,
        champions: count(store, account_id, crate::store::ROSTER_FAMILY),
        pieces: count(store, account_id, crate::store::VAULT_FAMILY),
        teams: count(store, account_id, TEAMS_FAMILY),
        cpu: cpu_name(),
        cpu_cores: appconfig::available_cores(),
        optimizer_cores: optimizer.effective_threads(),
        auto_finish: optimizer.auto_finish,
        converge_seconds: optimizer.converge_seconds,
        arena: parts.arena,
        logs: logs.len(),
        fights: fights.len(),
        note: note.trim().into(),
    };
    let mut zip = zip::ZipWriter::new(out);
    let text = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    // Packed already: a second pass costs time and saves nothing.
    let as_is = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    let mut put = |name: &str, options, bytes: &[u8]| -> Result<(), String> {
        zip.start_file(name, options).map_err(appconfig::cannot_save)?;
        zip.write_all(bytes).map_err(appconfig::cannot_save)
    };
    let json = |v: &dyn erased::Json| v.bytes();
    put(MANIFEST, text, &json(&manifest)?)?;
    put(SETTINGS, text, &json(&settings_that_travel(&src.cfg))?)?;
    put(DATA, text, &json(&Data { account, stage_tuning: store.stage_tuning_rows() })?)?;
    let others: Vec<_> = store
        .all_account_ids()
        .into_iter()
        .filter(|id| id != account_id && !Store::is_local_account(id))
        .flat_map(|id| {
            let mut words = store.account_names(&id);
            words.push(id);
            words
        })
        .collect();
    let scrub = Scrub::new(&src.cfg, &others, &src.keys, src.home.as_deref());
    for (path, name) in logs.iter().filter_map(|p| Some((p, p.file_name()?.to_str()?))) {
        // The log being written to right now may end mid-character.
        let bytes = std::fs::read(path).map_err(|e| crate::profile::unreadable(path, e))?;
        let clean = scrub.text(&String::from_utf8_lossy(&bytes));
        put(&format!("{LOGS}{name}"), text, clean.as_bytes())?;
    }
    for (path, name) in fights.iter().filter_map(|p| Some((p, p.file_name()?.to_str()?))) {
        // Pruned since it was listed: the rest still goes.
        let Ok(bytes) = std::fs::read(path) else { continue };
        put(&format!("{FIGHTS}{name}"), as_is, &bytes)?;
    }
    zip.finish().map_err(appconfig::cannot_save)?;
    Ok(())
}

/// Serializing behind one signature, so the entries above read as a list.
mod erased {
    pub trait Json {
        fn bytes(&self) -> Result<Vec<u8>, String>;
    }
    impl<T: serde::Serialize> Json for T {
        fn bytes(&self) -> Result<Vec<u8>, String> {
            serde_json::to_vec(self).map_err(appconfig::internal)
        }
    }
}

/// `ruestmeister_<name>_<day>.zip`, the name without what a file cannot carry.
fn file_name(label: Option<&str>) -> String {
    let name: String =
        label.unwrap_or("account").chars().filter(|c| c.is_alphanumeric() || *c == '-').collect();
    let name = if name.is_empty() { "account" } else { &name };
    format!("ruestmeister_{name}_{}.zip", chrono::Local::now().format("%Y-%m-%d"))
}

/// The CPU by its own name ("Intel(R) Core(TM) i9 …").
fn cpu_name() -> String {
    #[cfg(windows)]
    {
        use windows::core::w;
        use windows::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};
        let mut buf = [0u16; 128];
        let mut size = std::mem::size_of_val(&buf) as u32;
        // SAFETY: `buf` outlives the call and `size` is its length in bytes.
        let read = unsafe {
            RegGetValueW(
                HKEY_LOCAL_MACHINE,
                w!("HARDWARE\\DESCRIPTION\\System\\CentralProcessor\\0"),
                w!("ProcessorNameString"),
                RRF_RT_REG_SZ,
                None,
                Some(buf.as_mut_ptr().cast()),
                Some(&raw mut size),
            )
        };
        if read.is_ok() {
            let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
            return String::from_utf16_lossy(&buf[..len]).trim().to_string();
        }
    }
    String::new()
}

// ---------------------------------------------------------------------------
// reading
// ---------------------------------------------------------------------------

type Zip = zip::ZipArchive<std::io::BufReader<std::fs::File>>;

fn not_ours(error: impl std::fmt::Display) -> String {
    UiMsg::new(app_messages::FILE_NOT_ACCOUNT).with("error", error).into_rejection()
}

/// An account file whose content does not hold together: cut short, packed
/// wrong, or put together by hand. What is wrong inside goes to the log.
fn damaged(what: &str) -> String {
    log::warn!("account file: refused, {what}");
    err_msg(app_messages::ACCOUNT_FILE_DAMAGED)
}

fn open(path: &Path) -> Result<Zip, String> {
    let f = std::fs::File::open(path).map_err(|e| crate::profile::unreadable(path, e))?;
    zip::ZipArchive::new(std::io::BufReader::new(f)).map_err(not_ours)
}

/// Every entry's name; one that is not text is none of ours.
fn names(zip: &Zip) -> Vec<String> {
    zip.file_names().filter_map(|n| Some(n.ok()?.into_owned())).collect()
}

/// One entry's bytes, refused past `max` whatever size the zip claims.
fn entry(zip: &mut Zip, name: &str, max: u64) -> Result<Vec<u8>, String> {
    let mut bytes = Vec::new();
    let f = zip.by_name(name).map_err(not_ours)?;
    f.take(max + 1).read_to_end(&mut bytes).map_err(not_ours)?;
    if bytes.len() as u64 > max {
        return Err(damaged(&format!("{name} is too big")));
    }
    Ok(bytes)
}

/// The manifest of a zip, `None` for one that is not ours: what a dropped
/// file is recognised by.
pub fn envelope(path: &Path) -> Option<crate::dropfile::Envelope> {
    serde_json::from_slice(&entry(&mut open(path).ok()?, MANIFEST, MAX_MANIFEST).ok()?).ok()
}

/// An account id names a folder here ([`files_dir`]), so one that could name
/// any other place is refused.
fn plain_id(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

fn manifest(zip: &mut Zip) -> Result<Manifest, String> {
    let bytes = entry(zip, MANIFEST, MAX_MANIFEST)?;
    // The envelope alone first: a newer file's manifest may not parse here,
    // and "too new" is the answer that helps.
    let head: crate::dropfile::Envelope = serde_json::from_slice(&bytes).map_err(not_ours)?;
    if head.kind.as_deref() != Some(KIND) {
        return Err(not_ours(format!("kind {}", head.kind.as_deref().unwrap_or("?"))));
    }
    if let Some(found) = head.format.filter(|f| *f > FORMAT) {
        return Err(crate::profile::refusal_too_new(found, FORMAT));
    }
    let m: Manifest = serde_json::from_slice(&bytes).map_err(not_ours)?;
    if !plain_id(&m.account_id) || Store::is_local_account(&m.account_id) {
        return Err(damaged("no account in it"));
    }
    Ok(m)
}

fn peek(store: &Store, path: &Path) -> Result<Peek, String> {
    let manifest = manifest(&mut open(path)?)?;
    let imported_as = match store.imported(&manifest.account_id) {
        Some(0) => return Err(err_msg(app_messages::ACCOUNT_ALREADY_HERE)),
        Some(_) => store.account_label(&manifest.account_id).flatten(),
        None => None,
    };
    Ok(Peek { manifest, imported_as })
}

/// Lands the account and puts its settings, logs and battles into `files`.
/// The files are unpacked beside the ones of an earlier import first, so a
/// refused or damaged file changes neither them nor the store.
fn import(store: &Store, path: &Path, name: &str, files: &Path) -> Result<String, String> {
    let mut zip = open(path)?;
    let m = manifest(&mut zip)?;
    if store.imported(&m.account_id) == Some(0) {
        return Err(err_msg(app_messages::ACCOUNT_ALREADY_HERE));
    }
    let data: Data = serde_json::from_slice(&entry(&mut zip, DATA, MAX_DATA)?).map_err(not_ours)?;
    if data.account.account_id != m.account_id {
        return Err(damaged("two accounts in it"));
    }
    let settings: Value =
        serde_json::from_slice(&entry(&mut zip, SETTINGS, MAX_SETTINGS)?).map_err(not_ours)?;
    let name = name.trim();
    let name = if name.is_empty() { m.label.as_deref().unwrap_or(&m.account_id) } else { name };
    let dir = files.join(&m.account_id);
    // No account id holds a dot (`plain_id`), so this is nobody's folder.
    let fresh = files.join(format!("{}.new", m.account_id));
    let before = files.join(format!("{}.old", m.account_id));
    clear_dir(&fresh)?;
    clear_dir(&before)?;
    let landed = unpack(&mut zip, &m, &settings, &fresh)
        // A file of the earlier import that is open elsewhere stops the swap
        // here, while the store still holds that import.
        .and_then(|()| swap_dirs(&dir, &before, &fresh))
        .and_then(|()| {
            store.import_whole(&data.account, name).inspect_err(|_| {
                let _ = std::fs::remove_dir_all(&dir);
                let _ = std::fs::rename(&before, &dir);
            })
        });
    if let Err(e) = landed {
        let _ = std::fs::remove_dir_all(&fresh);
        return Err(e);
    }
    // Left behind, it is cleared by the next import.
    let _ = clear_dir(&before);
    let known: std::collections::HashSet<i64> =
        store.stage_tuning().into_iter().map(|(id, _)| id).collect();
    for row in data.stage_tuning.iter().filter(|r| !known.contains(&r.stage_id)) {
        // Only a stage never fought here: what this PC saw itself stands.
        if serde_json::from_str::<serde::de::IgnoredAny>(&row.json).is_ok() {
            store.merge_stage_tuning(row)?;
        }
    }
    Ok(m.account_id)
}

/// Moves `dir` to `before`, if there is one, and `fresh` into its place.
/// Refused, it leaves `dir` as it was.
fn swap_dirs(dir: &Path, before: &Path, fresh: &Path) -> Result<(), String> {
    if dir.exists() {
        std::fs::rename(dir, before).map_err(appconfig::cannot_save)?;
    }
    std::fs::rename(fresh, dir).map_err(|e| {
        let _ = std::fs::rename(before, dir);
        appconfig::cannot_save(e)
    })
}

/// Removes what an earlier import left in `dir`.
fn clear_dir(dir: &Path) -> Result<(), String> {
    if dir.exists() {
        std::fs::remove_dir_all(dir).map_err(appconfig::cannot_save)?;
    }
    Ok(())
}

/// Writes what the store does not hold into `dir`: the manifest, the
/// settings, the logs and the battles.
fn unpack(zip: &mut Zip, m: &Manifest, settings: &Value, dir: &Path) -> Result<(), String> {
    let pretty = |v: &Value| serde_json::to_vec_pretty(v).map_err(appconfig::internal);
    crate::profile::write_atomic(&dir.join(SETTINGS), pretty(settings)?)?;
    let about = serde_json::to_value(m).map_err(appconfig::internal)?;
    crate::profile::write_atomic(&dir.join(MANIFEST), pretty(&about)?)?;
    let names = names(zip);
    let mut logs = 0;
    let mut battles = 0u64;
    for full in names {
        if let Some(log) = full.strip_prefix(LOGS).filter(|n| is_log_name(n)) {
            logs += 1;
            if logs <= MAX_LOGS {
                let bytes = entry(zip, &full, MAX_LOG)?;
                crate::profile::write_atomic(&dir.join(LOGS).join(log), bytes)?;
            }
        } else if let Some(fight) = full.strip_prefix(FIGHTS).filter(|n| is_fight_name(n)) {
            let bytes = entry(zip, &full, MAX_FIGHT)?;
            battles += bytes.len() as u64;
            if battles > MAX_FIGHTS_TOTAL {
                return Err(damaged("the battles are too big"));
            }
            crate::profile::write_atomic(&dir.join(FIGHTS).join(fight), bytes)?;
        }
    }
    Ok(())
}

fn is_log_name(name: &str) -> bool {
    name.strip_suffix(".log").is_some_and(|stem| {
        !stem.is_empty()
            && stem.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    })
}

fn is_fight_name(name: &str) -> bool {
    name.strip_suffix(PACKED_EXT).is_some_and(crate::fightarchive::is_fight_key)
}

/// Where imported accounts keep what the store does not hold.
fn files_dir(app: &tauri::AppHandle) -> Option<PathBuf> {
    Some(crate::app_data_dir(app)?.join("imported"))
}

/// Deletes what an account's import put beside the store; the user's own
/// account has nothing there.
pub fn forget_files(app: &tauri::AppHandle, account_id: &str) {
    let Some(dir) = files_dir(app).filter(|_| plain_id(account_id)) else { return };
    // An import that was cut short leaves its two folders beside it.
    for name in [account_id.to_owned(), format!("{account_id}.new"), format!("{account_id}.old")] {
        let dir = dir.join(name);
        if dir.is_dir() {
            if let Err(e) = std::fs::remove_dir_all(&dir) {
                log::warn!("account file: the files of {account_id} not deleted: {e}");
            }
        }
    }
}

// ---------------------------------------------------------------------------
// commands
// ---------------------------------------------------------------------------

/// Runs `f` off the main thread: an account is tens of megabytes to pack.
async fn aside<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(appconfig::internal)?
}

/// What an export of this account would weigh, part by part.
#[tauri::command]
pub async fn account_export_preview(
    app: tauri::AppHandle,
    account_id: String,
) -> Result<Preview, String> {
    aside(move || preview(&app.state::<Store>(), &source(&app), &account_id)).await
}

/// Writes the account file into `Downloads/Rüstmeister`.
#[tauri::command]
pub async fn account_export(
    app: tauri::AppHandle,
    account_id: String,
    parts: Parts,
    note: String,
) -> Result<Exported, String> {
    aside(move || {
        let store = app.state::<Store>();
        let name = file_name(store.account_label(&account_id).flatten().as_deref());
        let dir = crate::export_dir(&app)?;
        std::fs::create_dir_all(&dir).map_err(appconfig::cannot_save)?;
        let path = dir.join(&name);
        // Under another name until it is whole, so nobody sends half a file.
        let part = dir.join(format!("{name}.part"));
        let written = std::fs::File::create(&part)
            .map_err(appconfig::cannot_save)
            .and_then(|f| write_zip(&store, &source(&app), &account_id, parts, &note, f))
            .and_then(|()| std::fs::rename(&part, &path).map_err(appconfig::cannot_save));
        if let Err(e) = written {
            let _ = std::fs::remove_file(&part);
            return Err(e);
        }
        let bytes = path.metadata().map_or(0, |m| m.len());
        log::info!("account file: exported, {bytes} bytes");
        Ok(Exported { path: path.display().to_string(), name, bytes })
    })
    .await
}

/// What an account file holds; nothing is imported.
#[tauri::command]
pub async fn account_file_read(app: tauri::AppHandle, path: String) -> Result<Peek, String> {
    aside(move || peek(&app.state::<Store>(), Path::new(&path))).await
}

/// Imports an account file under `name`; answers with the account's id.
#[tauri::command]
pub async fn account_import(
    app: tauri::AppHandle,
    path: String,
    name: String,
) -> Result<String, String> {
    aside(move || {
        let files = files_dir(&app).ok_or_else(|| appconfig::cannot_save("no app data folder"))?;
        let id = import(&app.state::<Store>(), Path::new(&path), &name, &files)?;
        log::info!("account file: imported {id}");
        Ok(id)
    })
    .await
}

/// Opens the folder with an imported account's logs, settings and battles.
#[tauri::command]
pub fn account_files_show(app: tauri::AppHandle, account_id: String) -> Result<(), String> {
    let dir = files_dir(&app)
        .filter(|_| plain_id(&account_id))
        .map(|d| d.join(&account_id))
        .filter(|d| d.is_dir())
        .ok_or_else(|| err_msg(app_messages::ACCOUNT_FILES_GONE))?;
    explorer(dir.as_os_str(), false)
}

/// Shows a file of the export folder in Explorer. By name: the window never
/// says which folder to open.
#[tauri::command]
pub fn export_show(app: tauri::AppHandle, name: String) -> Result<(), String> {
    let name = Path::new(&name)
        .file_name()
        .ok_or_else(|| err_msg(app_messages::ACCOUNT_FILES_GONE))?
        .to_owned();
    let path = crate::export_dir(&app)?.join(name);
    if !path.is_file() {
        return Err(err_msg(app_messages::ACCOUNT_FILES_GONE));
    }
    explorer(path.as_os_str(), true)
}

/// Explorer reads its own command line, where only the path is quoted.
#[cfg(windows)]
fn explorer(path: &std::ffi::OsStr, select: bool) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    let mut arg = std::ffi::OsString::from(if select { "/select,\"" } else { "\"" });
    arg.push(path);
    arg.push("\"");
    std::process::Command::new("explorer.exe")
        .raw_arg(arg)
        .spawn()
        .map(|_| ())
        .map_err(appconfig::internal)
}

#[cfg(not(windows))]
fn explorer(_path: &std::ffi::OsStr, _select: bool) -> Result<(), String> {
    Err(appconfig::internal("no Explorer here"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn dir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("accountfile-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    /// A store with one played account, one of the user's others, and work.
    fn played(d: &Path) -> Store {
        let store = Store::open(&d.join("from.db")).unwrap();
        let vault = json!({ "artifacts": [{ "id": 1 }, { "id": 2 }] });
        let whole = |id: &str, label: &str| WholeAccount {
            account_id: id.into(),
            label: Some(label.into()),
            last_sync_ms: 5,
            store_version: crate::migrations::CURRENT,
            authored: json!({
                "settings": [[7, "{\"a\":1}", 3]],
                "snapshots": [
                    [ARENA_LOG_FAMILY, "{\"battles\":[]}", 4],
                    [TEAMS_FAMILY, "{\"teams\":{}}", 4],
                ],
            }),
            synced: vec![crate::store::SyncedFamily {
                family: crate::store::VAULT_FAMILY.into(),
                json: vault.to_string(),
                updated_ms: 9,
            }],
        };
        store.import_whole(&whole("acc-played", "Played"), "Played").unwrap();
        store.import_whole(&whole("acc-other", "Second One"), "Nickname").unwrap();
        store
    }

    fn cfg() -> appconfig::Config {
        let mut c = appconfig::Config::default();
        c.agent.token = "tok-secret".into();
        c.agent.api_key = "api-secret".into();
        c.agent.api_url = "https://chat.example/v1".into();
        c.paths.game_dir = "D:\\Games\\Raid".into();
        c.profile.dir = "E:\\Cloud\\me".into();
        c.ext = serde_json::from_value(json!({ "addon": "ext-secret" })).unwrap();
        c
    }

    fn export(store: &Store, d: &Path, parts: Parts) -> PathBuf {
        let log = d.join("ruestmeister.log");
        std::fs::write(
            &log,
            "read C:\\Users\\someone\\App Data\\config.toml (mode=Inject)\n\
             synced acc-other Second One (Nickname) and acc-played\n\
             page C:/Users/some one/x/f.txt 3/5\n\
             key tok-secret api-secret bridge-secret at https://chat.example/v1/x\n",
        )
        .unwrap();
        let src = Source {
            cfg: cfg(),
            logs: vec![log],
            archive: None,
            keys: vec!["bridge-secret\n".into()],
            home: Some("C:\\Users\\some one".into()),
        };
        let path = d.join("out.zip");
        let f = std::fs::File::create(&path).unwrap();
        write_zip(store, &src, "acc-played", parts, " a note ", f).unwrap();
        path
    }

    const ALL: Parts = Parts { arena: true, logs: true, fights: true };

    fn everything(path: &Path) -> String {
        let mut zip = open(path).unwrap();
        let names = names(&zip);
        names
            .iter()
            .map(|n| String::from_utf8(entry(&mut zip, n, MAX_DATA).unwrap()).unwrap())
            .collect()
    }

    #[test]
    fn a_file_holds_no_key_no_folder_and_no_other_account() {
        let d = dir("secrets");
        let text = everything(&export(&played(&d), &d, ALL));
        for secret in [
            "tok-secret",
            "api-secret",
            "bridge-secret",
            "ext-secret",
            "chat.example",
            "someone",
            "some one",
            " one/",
            "App Data",
            "Games",
            "Cloud",
            "acc-other",
            "Second One",
            "Nickname",
        ] {
            assert!(!text.contains(secret), "{secret} left this PC");
        }
        assert!(text.contains("read …\\config.toml (mode=Inject)"), "the line stays readable");
        assert!(text.contains("acc-played"));
    }

    #[test]
    fn what_travels_of_the_settings_is_a_list() {
        let v = settings_that_travel(&cfg());
        let mut keys: Vec<&str> = v.as_object().unwrap().keys().map(String::as_str).collect();
        let mut want = SETTINGS_THAT_TRAVEL.to_vec();
        keys.sort_unstable();
        want.sort_unstable();
        assert_eq!(keys, want, "a name on the list that no section has");
    }

    #[test]
    fn paths_lose_their_folders() {
        for (line, want) in [
            ("a C:\\Users\\x y\\f.db b", "a …\\f.db b"),
            ("\\\\?\\C:\\Users\\x\\f.dll", "\\\\?\\…\\f.dll"),
            ("\\\\nas\\me\\f.zst done", "…\\f.zst done"),
            ("D:/a/me/f.txt 3/5 done", "…/f.txt 3/5 done"),
            ("C:\\Users\\me/x/f.txt 3/5 done", "…/f.txt 3/5 done"),
            ("C:\\a\\f.txt 3/5 done", "…\\f.txt 3/5 done"),
            ("\"C:\\\\Users\\\\x\\\\f\" C:\\b\\g", "\"…\\f\" …\\g"),
            ("https://tauri.localhost/a 12:30", "https://tauri.localhost/a 12:30"),
        ] {
            assert_eq!(without_folders(line), want);
        }
        assert_eq!(without_long_hex(&format!("a {} 1234", "ab".repeat(20))), "a [key] 1234");
    }

    #[test]
    fn an_account_arrives_whole_under_its_new_name() {
        let d = dir("whole");
        let file = export(&played(&d), &d, ALL);
        assert_eq!(envelope(&file).unwrap().kind.as_deref(), Some(KIND));

        let here = Store::open(&d.join("to.db")).unwrap();
        let p = peek(&here, &file).unwrap();
        assert_eq!((p.manifest.pieces, p.manifest.note.as_str()), (2, "a note"));
        assert_eq!(p.imported_as, None);

        let id = import(&here, &file, " Clan mate ", &d.join("files")).unwrap();
        assert_eq!(here.account_label(&id).flatten().as_deref(), Some("Clan mate"));
        assert_eq!(here.family_value(&id, "artifacts")["artifacts"].as_array().unwrap().len(), 2);
        assert!(here.family_value(&id, ARENA_LOG_FAMILY).is_object());
        assert!(d.join("files/acc-played/logs/ruestmeister.log").is_file());
        assert!(here.own_account_ids().is_empty(), "a backup leaves it out");

        // Again, without the arena: the file's state, the given name known.
        let file = export(&played(&dir("whole2")), &d, Parts { arena: false, ..ALL });
        assert_eq!(peek(&here, &file).unwrap().imported_as.as_deref(), Some("Clan mate"));
        import(&here, &file, "Clan mate", &d.join("files")).unwrap();
        assert!(here.family_value(&id, ARENA_LOG_FAMILY).is_null());
    }

    #[test]
    fn a_file_never_replaces_the_users_own_account() {
        let d = dir("own");
        let file = export(&played(&d), &d, ALL);
        let here = Store::open(&d.join("to.db")).unwrap();
        here.import_account("acc-played", &json!({}), crate::store::ImportMode::Merge).unwrap();
        for refused in [peek(&here, &file).err(), import(&here, &file, "x", &d.join("files")).err()]
        {
            assert!(refused.unwrap().contains(app_messages::ACCOUNT_ALREADY_HERE));
        }
        assert!(!d.join("files").exists());
    }

    /// A log past its limit is refused after the account parsed: the store and
    /// the files of the earlier import stay as they were.
    #[test]
    fn a_refused_file_changes_nothing() {
        let d = dir("refused");
        let good = export(&played(&d), &d, ALL);
        let here = Store::open(&d.join("to.db")).unwrap();
        let files = d.join("files");
        import(&here, &good, "Clan mate", &files).unwrap();

        let bad = d.join("bad.zip");
        let mut from = open(&good).unwrap();
        let mut to = zip::ZipWriter::new(std::fs::File::create(&bad).unwrap());
        for name in names(&from) {
            to.start_file(&name, SimpleFileOptions::default()).unwrap();
            let bytes = if name.starts_with(LOGS) {
                vec![b'x'; MAX_LOG as usize + 1]
            } else {
                entry(&mut from, &name, MAX_DATA).unwrap()
            };
            to.write_all(&bytes).unwrap();
        }
        to.finish().unwrap();
        let refused = import(&here, &bad, "Other name", &files).unwrap_err();
        assert!(refused.contains(app_messages::ACCOUNT_FILE_DAMAGED));
        assert_eq!(here.account_label("acc-played").flatten().as_deref(), Some("Clan mate"));
        assert!(files.join("acc-played/logs/ruestmeister.log").is_file());
        assert_eq!(std::fs::read_dir(&files).unwrap().count(), 1, "nothing half unpacked");
    }

    /// Windows moves no folder with an open file in it: the import is refused
    /// before the store changes, not after.
    #[cfg(windows)]
    #[test]
    fn a_file_open_elsewhere_stops_the_import_before_the_store_changes() {
        let d = dir("open");
        let file = export(&played(&d), &d, ALL);
        let here = Store::open(&d.join("to.db")).unwrap();
        let files = d.join("files");
        import(&here, &file, "Clan mate", &files).unwrap();

        let log = files.join("acc-played/logs/ruestmeister.log");
        let held = std::fs::File::open(&log).unwrap();
        import(&here, &file, "Other name", &files).unwrap_err();
        assert_eq!(here.account_label("acc-played").flatten().as_deref(), Some("Clan mate"));
        assert!(log.is_file());
        assert_eq!(std::fs::read_dir(&files).unwrap().count(), 1, "nothing half unpacked");

        drop(held);
        import(&here, &file, "Other name", &files).unwrap();
        assert_eq!(std::fs::read_dir(&files).unwrap().count(), 1, "the earlier files are gone");
    }

    #[test]
    fn names_that_could_leave_the_folder_are_refused() {
        for id in ["", "..", "a/b", "a\\b", "C:", "a.b"] {
            assert!(!plain_id(id), "{id}");
        }
        for name in ["../x.log", "a/b.log", ".log", "..\\x.log", "C:x.log", "x.exe"] {
            assert!(!is_log_name(name), "{name}");
        }
        assert!(is_log_name("ruestmeister_2026-12-26_00-14-13.log"));
        assert!(is_fight_name("1798000000000-stage123.json.zst"));
        assert!(!is_fight_name("../1-stage1.json.zst"));
    }

    #[test]
    fn an_entry_past_its_limit_is_refused() {
        let d = dir("bomb");
        let path = d.join("b.zip");
        let mut w = zip::ZipWriter::new(std::fs::File::create(&path).unwrap());
        w.start_file(MANIFEST, SimpleFileOptions::default()).unwrap();
        w.write_all(&vec![b' '; MAX_MANIFEST as usize + 10]).unwrap();
        w.finish().unwrap();
        assert!(peek(&Store::open(&d.join("to.db")).unwrap(), &path).is_err());
        assert!(envelope(&path).is_none());
    }
}
