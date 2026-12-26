//! Taking over what the app kept while it was called rslpLAy.
//!
//! The new name is a new Tauri identifier, so the app installs beside the old
//! one and starts with empty folders. On the first start the UI offers to
//! bring the old data along; this module does it, in three steps:
//!
//! 1. [`stage`], while the dialog shows its progress: COPIES the old folders
//!    beside the new ones. The old app's own files are only read.
//! 2. [`swap`], at the very start of the next run, before anything opens a
//!    file: puts the copies in place by renaming.
//! 3. [`finish`], once that run is up on the copied data: removes the old app,
//!    if the user ticked it.
//!
//! WHAT IS NEVER REMOVED: anything this module did not copy, move or know how
//! to rebuild. The old install folder can hold a user's own files.
//!
//! THE CHAT MODELS ARE MOVED, not copied (`MOVED`): they are gigabytes, and
//! the browser fetches them again if they are missing.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;

use appconfig::app_messages::{self, UiMsg};
use appconfig::OLD_APP_NAME as OLD;
use serde::{Deserialize, Serialize};

/// Kept in the data folder: what the user answered and how far it got.
const RECORD: &str = "take-over.json";

/// Browser caches: rebuilt by the webview, so neither copied nor missed.
const CACHES: &[&str] = &[
    "Cache",
    "Code Cache",
    "GPUCache",
    "GrShaderCache",
    "ShaderCache",
    "GraphiteDawnCache",
    "DawnGraphiteCache",
    "DawnWebGPUCache",
    "Crashpad",
    "component_crx_cache",
];

/// The webview's folder with the downloaded chat models.
const MOVED: &str = "EBWebView/Default/Service Worker";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Step {
    /// "Start fresh": never offered again.
    Declined,
    /// Copied, waiting for the next start to put it in place.
    Staged,
    /// In place; the old app may still be there.
    Taken,
    Done,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Record {
    step: Step,
    remove_old: bool,
}

/// Every folder the take-over touches.
#[derive(Debug, Clone)]
pub(crate) struct Places {
    /// `%APPDATA%\<old>`: config, store, archive.
    old_data: PathBuf,
    /// `%LOCALAPPDATA%\<old>`: the install, its logs and game-connection files.
    old_local: PathBuf,
    old_webview: PathBuf,
    data: PathBuf,
    local: PathBuf,
    webview: PathBuf,
}

impl Places {
    fn under(roaming: &Path, local: &Path, identifier: &str) -> Self {
        Self {
            old_data: roaming.join(OLD),
            old_local: local.join(OLD),
            old_webview: local.join(format!("{OLD}-webview")),
            data: roaming.join(identifier),
            local: local.join(identifier),
            webview: local.join(format!("{identifier}-webview")),
        }
    }

    /// This machine's folders. `None` without APPDATA or LOCALAPPDATA.
    pub(crate) fn here(identifier: &str) -> Option<Self> {
        let var = |k| std::env::var_os(k).map(PathBuf::from);
        Some(Self::under(&var("APPDATA")?, &var("LOCALAPPDATA")?, identifier))
    }

    fn record(&self) -> Option<Record> {
        read_record(&self.data)
    }

    /// Whether there is old data nobody has answered for yet.
    pub(crate) fn offered(&self) -> bool {
        self.available() && self.record().is_none()
    }

    /// Whether there is old data at all.
    pub(crate) fn available(&self) -> bool {
        self.old_data.join("config.toml").is_file()
    }

    pub(crate) fn decline(&self) -> std::io::Result<()> {
        write_record(&self.data, &Record { step: Step::Declined, remove_old: false })
    }
}

fn read_record(dir: &Path) -> Option<Record> {
    serde_json::from_slice(&std::fs::read(dir.join(RECORD)).ok()?).ok()
}

fn write_record(dir: &Path, record: &Record) -> std::io::Result<()> {
    appconfig::write_atomic(&dir.join(RECORD), &serde_json::to_vec(record)?)
}

/// `dir` with `suffix` after its name: a neighbour on the same volume, so
/// putting it in place is a rename.
fn beside(dir: &Path, suffix: &str) -> PathBuf {
    let mut name = dir.file_name().unwrap_or_default().to_os_string();
    name.push(suffix);
    dir.with_file_name(name)
}

fn staged(dir: &Path) -> PathBuf {
    beside(dir, ".taking-over")
}

fn set_aside(dir: &Path) -> PathBuf {
    beside(dir, ".before")
}

// ── 1. Copy ────────────────────────────────────────────────────────────────

/// How far the copy is, for the dialog's bar.
#[derive(Default)]
pub(crate) struct Progress {
    done: AtomicU64,
    total: AtomicU64,
    running: AtomicBool,
}

impl Progress {
    /// 0..=100, or `None` while nothing is copied.
    pub(crate) fn percent(&self) -> Option<u8> {
        if !self.running.load(Ordering::Relaxed) {
            return None;
        }
        let total = self.total.load(Ordering::Relaxed).max(1);
        Some((self.done.load(Ordering::Relaxed).min(total) * 100 / total) as u8)
    }
}

/// Every file under `from` that `skip` lets through, as paths below it.
fn files(from: &Path, skip: &dyn Fn(&Path) -> bool) -> std::io::Result<Vec<(PathBuf, u64)>> {
    let mut out = Vec::new();
    let mut open = vec![PathBuf::new()];
    while let Some(dir) = open.pop() {
        for entry in std::fs::read_dir(from.join(&dir))? {
            let entry = entry?;
            let below = dir.join(entry.file_name());
            if skip(&below) {
                continue;
            }
            // A link is not followed: what it names is not the app's.
            let kind = entry.file_type()?;
            if kind.is_dir() {
                open.push(below);
            } else if kind.is_file() {
                out.push((below, entry.metadata()?.len()));
            }
        }
    }
    Ok(out)
}

fn copy_all(
    from: &Path,
    to: &Path,
    list: &[(PathBuf, u64)],
    progress: &Progress,
) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for (below, size) in list {
        let target = to.join(below);
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let copied = std::fs::copy(from.join(below), &target)?;
        if copied != *size {
            return Err(std::io::Error::other(format!(
                "{} changed while it was copied",
                below.display()
            )));
        }
        progress.done.fetch_add(*size, Ordering::Relaxed);
    }
    Ok(())
}

fn webview_skips(below: &Path) -> bool {
    below == Path::new(MOVED)
        || below.file_name().and_then(|n| n.to_str()).is_some_and(|n| CACHES.contains(&n))
}

/// Copies the old data beside the new folders. Nothing is in place until the
/// next start's [`swap`]; a failed copy is removed and the old app is as it was.
pub(crate) fn stage(p: &Places, remove_old: bool, progress: &Progress) -> Result<(), UiMsg> {
    if old_app_runs() {
        return Err(UiMsg::new(app_messages::TAKE_OVER_OLD_RUNS));
    }
    // One copy at a time: a second press while it runs changes nothing.
    if progress.running.swap(true, Ordering::SeqCst) {
        return Err(UiMsg::new(app_messages::TAKE_OVER_BUSY));
    }
    let result = stage_files(p, remove_old, progress);
    progress.running.store(false, Ordering::SeqCst);
    result.map_err(|e| {
        log::error!("take-over: the copy failed: {e}");
        let _ = std::fs::remove_dir_all(staged(&p.data));
        let _ = std::fs::remove_dir_all(staged(&p.webview));
        if e.kind() == std::io::ErrorKind::StorageFull {
            UiMsg::new(app_messages::TAKE_OVER_DISK_FULL)
        } else {
            UiMsg::new(app_messages::TAKE_OVER_FAILED).with("error", e)
        }
    })
}

fn stage_files(p: &Places, remove_old: bool, progress: &Progress) -> std::io::Result<()> {
    let (data, webview) = (staged(&p.data), staged(&p.webview));
    // Left by a copy that was cut short.
    for dir in [&data, &webview] {
        if dir.exists() {
            std::fs::remove_dir_all(dir)?;
        }
    }
    let data_files = files(&p.old_data, &|_| false)?;
    let web_files =
        if p.old_webview.is_dir() { files(&p.old_webview, &webview_skips)? } else { Vec::new() };
    progress.done.store(0, Ordering::Relaxed);
    progress.total.store(data_files.iter().chain(&web_files).map(|f| f.1).sum(), Ordering::Relaxed);
    if !web_files.is_empty() {
        copy_all(&p.old_webview, &webview, &web_files, progress)?;
    }
    copy_all(&p.old_data, &data, &data_files, progress)?;

    let config = data.join("config.toml");
    let text = std::fs::read_to_string(&config)?;
    let moved = repoint(&text, &[(&p.old_data, &p.data), (&p.old_local, &p.local)]);
    if moved != text {
        appconfig::write_atomic(&config, moved.as_bytes())?;
    }
    // Last: only a whole copy carries the record `swap` looks for.
    write_record(&data, &Record { step: Step::Staged, remove_old })
}

/// `text` (a TOML file) with every path into an old folder naming the new one.
/// A path is found whichever way TOML spells its backslashes and however its
/// letters are cased; a neighbour that only starts alike (`rslpLAy.backup`)
/// is not one.
fn repoint(text: &str, folders: &[(&Path, &Path)]) -> String {
    let mut out = text.to_owned();
    for (old, new) in folders {
        let (old, new) = (old.to_string_lossy(), new.to_string_lossy());
        for (from, to) in [
            (old.replace('\\', "\\\\"), new.replace('\\', "\\\\")),
            (old.into_owned(), new.into_owned()),
        ] {
            out = replace_path(&out, &from, &to);
        }
    }
    out
}

fn replace_path(text: &str, from: &str, to: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(c) = rest.chars().next() {
        let hit = rest.get(..from.len()).is_some_and(|h| h.eq_ignore_ascii_case(from))
            && rest[from.len()..]
                .chars()
                .next()
                .is_none_or(|n| matches!(n, '\\' | '/' | '"' | '\''));
        if hit {
            out.push_str(to);
            rest = &rest[from.len()..];
        } else {
            out.push(c);
            rest = &rest[c.len_utf8()..];
        }
    }
    out
}

// ── 2. Put in place ────────────────────────────────────────────────────────

/// Renames, waiting out a handle the run before (or its browser) still holds.
fn rename_patiently(from: &Path, to: &Path) -> std::io::Result<()> {
    let mut tries = 0;
    loop {
        match std::fs::rename(from, to) {
            Err(e) if tries < 50 && e.kind() != std::io::ErrorKind::NotFound => {
                if tries == 0 {
                    log::info!("take-over: waiting for {}: {e}", from.display());
                }
                tries += 1;
                std::thread::sleep(Duration::from_millis(200));
            }
            other => return other,
        }
    }
}

/// `dir` replaced by its staged copy; what was there is set aside. Put back
/// when the copy cannot take its place.
fn put_in_place(dir: &Path) -> std::io::Result<()> {
    let aside = set_aside(dir);
    if aside.exists() {
        std::fs::remove_dir_all(&aside)?;
    }
    let had = dir.exists();
    if had {
        rename_patiently(dir, &aside)?;
    }
    rename_patiently(&staged(dir), dir).inspect_err(|_| {
        if had {
            let _ = std::fs::rename(&aside, dir);
        }
    })
}

/// Puts a finished copy in place. Called before anything opens a file; without
/// one it costs a single stat. Best effort: a start that cannot swap runs on
/// what is there, and the next start tries again.
pub(crate) fn swap(p: &Places) {
    let Some(record) = read_record(&staged(&p.data)).filter(|r| r.step == Step::Staged) else {
        return;
    };
    // The webview first: the data folder carries the record, so a cut between
    // the two runs both again.
    if staged(&p.webview).exists() {
        if let Err(e) = put_in_place(&p.webview) {
            eprintln!("take-over: the window data stays behind: {e}");
        } else {
            let (from, to) = (p.old_webview.join(MOVED), p.webview.join(MOVED));
            if from.is_dir() && !to.exists() {
                if let Err(e) = std::fs::rename(&from, &to) {
                    eprintln!("take-over: the chat models stay behind: {e}");
                }
            }
        }
    }
    let taken = Record { step: Step::Taken, ..record };
    if let Err(e) = put_in_place(&p.data).and_then(|()| write_record(&p.data, &taken)) {
        eprintln!("take-over: the data is not in place yet: {e}");
    }
}

// ── 3. Remove the old app ──────────────────────────────────────────────────

/// Called once the app is up on the data it took over. Removes the old app if
/// the user asked for it; a second call does nothing.
pub(crate) fn finish(p: &Places, uninstall: impl FnOnce() -> bool) {
    let Some(record) = p.record().filter(|r| r.step == Step::Taken) else { return };
    // Written first: a removal that fails is not tried at every start.
    if let Err(e) = write_record(&p.data, &Record { step: Step::Done, ..record }) {
        log::warn!("take-over: not finished: {e}");
        return;
    }
    // The first start's empty folders, before the copies took their place.
    // One that carries a record is no first start's: the user had worked in it
    // ("Start fresh", or an earlier take-over), so it stays beside.
    if read_record(&set_aside(&p.data)).is_some() {
        log::info!("take-over: the data used before stays in {}", set_aside(&p.data).display());
    } else {
        for dir in [&p.data, &p.webview] {
            remove(&set_aside(dir));
        }
    }
    if !record.remove_old {
        return;
    }
    if !uninstall() {
        log::warn!("take-over: the old app is still installed; its data stays too");
        return;
    }
    remove(&p.old_data);
    // The models did not move: this is their only copy.
    if !p.old_webview.join(MOVED).exists() {
        remove(&p.old_webview);
    }
    for rebuilt in ["bridge-runtime", "logs"] {
        remove(&p.old_local.join(rebuilt));
    }
    // Goes only when it is empty: whatever else is in there is the user's.
    let _ = std::fs::remove_dir(&p.old_local);
    log::info!("take-over: the old app is removed");
}

fn remove(dir: &Path) {
    if !dir.exists() {
        return;
    }
    if let Err(e) = std::fs::remove_dir_all(dir) {
        log::warn!("take-over: {} stays: {e}", dir.display());
    }
}

/// Whether the old app is open: it holds the single-instance plugin's mutex.
#[cfg(windows)]
fn old_app_runs() -> bool {
    use windows::core::HSTRING;
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{OpenMutexW, SYNCHRONIZATION_SYNCHRONIZE};
    let name = HSTRING::from(format!("{OLD}-sim"));
    // SAFETY: `name` outlives the call; the handle is closed at once.
    unsafe {
        match OpenMutexW(SYNCHRONIZATION_SYNCHRONIZE, false, &name) {
            Ok(h) => {
                let _ = CloseHandle(h);
                true
            }
            Err(_) => false,
        }
    }
}

#[cfg(not(windows))]
fn old_app_runs() -> bool {
    false
}

/// Runs the old app's own uninstaller without a window and waits until its
/// entry is gone. True when nothing of it is installed any more.
#[cfg(windows)]
pub(crate) fn uninstall_old() -> bool {
    if old_app_runs() {
        return false;
    }
    let Some(command) = uninstaller(OLD) else { return true };
    // An install in a synced folder, removed on the user's other PC: the program
    // is gone here too, and only this PC's entry and shortcuts are left.
    if !Path::new(&command).is_file() {
        forget_install(OLD);
        return true;
    }
    // `/S`: silent, which also leaves the app data to us.
    if let Err(e) = std::process::Command::new(&command).arg("/S").spawn() {
        log::warn!("take-over: {command} did not start: {e}");
        return false;
    }
    // It copies itself to a temp folder and returns, so its end is its entry's.
    for _ in 0..120 {
        std::thread::sleep(Duration::from_millis(500));
        if uninstaller(OLD).is_none() {
            return true;
        }
    }
    false
}

#[cfg(not(windows))]
pub(crate) fn uninstall_old() -> bool {
    false
}

#[cfg(windows)]
fn uninstall_key(name: &str) -> windows::core::HSTRING {
    format!(r"Software\Microsoft\Windows\CurrentVersion\Uninstall\{name}").into()
}

/// `name`'s `UninstallString`, unquoted. `None` when it is not installed.
#[cfg(windows)]
fn uninstaller(name: &str) -> Option<String> {
    use windows::core::w;
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};
    let mut buf = [0u16; 1024];
    let mut bytes = std::mem::size_of_val(&buf) as u32;
    // SAFETY: `buf` is `bytes` long and both outlive the call.
    let answer = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            &uninstall_key(name),
            w!("UninstallString"),
            RRF_RT_REG_SZ,
            None,
            Some(buf.as_mut_ptr().cast()),
            Some(&mut bytes),
        )
    };
    if answer.is_err() {
        return None;
    }
    let text = String::from_utf16_lossy(&buf[..(bytes as usize / 2).saturating_sub(1)]);
    Some(text.trim().trim_matches('"').to_owned())
}

/// Removes what Windows still shows of a program whose files are gone: its
/// entry under "Installed apps" and its shortcuts.
#[cfg(windows)]
fn forget_install(name: &str) {
    use windows::Win32::System::Registry::{RegDeleteTreeW, HKEY_CURRENT_USER};
    // SAFETY: the key's name outlives the call.
    let answer = unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, &uninstall_key(name)) };
    if answer.is_err() {
        log::warn!("take-over: the old app's entry stays: {answer:?}");
    }
    let shortcuts = [
        ("APPDATA", r"Microsoft\Windows\Start Menu\Programs"),
        ("USERPROFILE", "Desktop"),
        ("OneDrive", "Desktop"),
    ];
    for (var, below) in shortcuts {
        if let Some(root) = std::env::var_os(var) {
            let _ = std::fs::remove_file(Path::new(&root).join(below).join(format!("{name}.lnk")));
        }
    }
}

// ── Commands ───────────────────────────────────────────────────────────────

/// What the first start's dialog reads.
#[derive(Serialize)]
pub(crate) struct TakeOverState {
    /// Old data waits for an answer: show the dialog.
    offered: bool,
    /// There is old data, answered or not.
    available: bool,
    /// The copy's progress, 0 to 100; null while none runs.
    percent: Option<u8>,
}

fn places(app: &tauri::AppHandle) -> Option<Places> {
    Places::here(&app.config().identifier)
}

#[tauri::command]
pub(crate) fn take_over_state(
    app: tauri::AppHandle,
    progress: tauri::State<'_, std::sync::Arc<Progress>>,
) -> TakeOverState {
    let p = places(&app);
    TakeOverState {
        offered: p.as_ref().is_some_and(Places::offered),
        available: p.as_ref().is_some_and(Places::available),
        percent: progress.percent(),
    }
}

/// Copies the old data, then starts the app again on it.
#[tauri::command]
pub(crate) async fn take_over_start(
    app: tauri::AppHandle,
    progress: tauri::State<'_, std::sync::Arc<Progress>>,
    remove_old: bool,
) -> Result<(), String> {
    let progress = progress.inner().clone();
    let p = places(&app)
        .filter(Places::available)
        .ok_or_else(|| appconfig::err_msg(app_messages::TAKE_OVER_NOTHING))?;
    tauri::async_runtime::spawn_blocking(move || stage(&p, remove_old, &progress))
        .await
        .map_err(appconfig::internal)?
        .map_err(UiMsg::into_rejection)?;
    app.request_restart();
    Ok(())
}

/// "Start fresh": the old app stays as it is, and the question is not asked again.
#[tauri::command]
pub(crate) fn take_over_decline(app: tauri::AppHandle) -> Result<(), String> {
    places(&app).map_or(Ok(()), |p| p.decline()).map_err(appconfig::cannot_save)
}

/// The UI is up and has read its settings: the taken-over data works.
#[tauri::command]
pub(crate) async fn take_over_finish(app: tauri::AppHandle) -> Result<(), String> {
    let Some(p) = places(&app) else { return Ok(()) };
    // The old app is removed only once the data taken over opens.
    if tauri::Manager::try_state::<crate::store::Store>(&app).is_none() {
        return Ok(());
    }
    // A dev build never uninstalls: the developer's own release is the old app.
    let uninstall = || !cfg!(debug_assertions) && uninstall_old();
    tauri::async_runtime::spawn_blocking(move || finish(&p, uninstall))
        .await
        .map_err(appconfig::internal)
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Temp(PathBuf);
    impl Drop for Temp {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn put(path: PathBuf, text: &str) {
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    fn read(path: PathBuf) -> String {
        std::fs::read_to_string(path).unwrap()
    }

    /// An old app with data, window data, models and a file of the user's own.
    fn old_app(tag: &str) -> (Temp, Places) {
        let root = std::env::temp_dir()
            .join(format!("ruestmeister-takeover-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let p = Places::under(&root.join("Roaming"), &root.join("Local"), "ruestmeister");
        let bridge = p.old_local.join("bridge-runtime").display().to_string();
        put(p.old_data.join("config.toml"), &format!("dir = '{bridge}'\n"));
        put(p.old_data.join("index.db"), "teams");
        put(p.old_data.join("fight-archive/a.json"), "fight");
        put(p.old_webview.join("EBWebView/Default/Local Storage/leveldb/1.log"), "lang");
        put(p.old_webview.join("EBWebView/Default/Cache/x"), "cache");
        put(p.old_webview.join(MOVED).join("CacheStorage/model"), "model");
        put(p.old_local.join("bridge-runtime/x.dll"), "x");
        put(p.old_local.join("mine/notes.txt"), "mine");
        (Temp(root), p)
    }

    /// As the next start does, over the first start's own folders.
    fn take(p: &Places, remove_old: bool) {
        put(p.data.join("config.toml"), "fresh");
        put(p.webview.join("EBWebView/x"), "fresh");
        stage_files(p, remove_old, &Progress::default()).unwrap();
        assert_eq!(
            read(p.data.join("config.toml")),
            "fresh",
            "nothing is in place before the swap"
        );
        swap(p);
    }

    #[test]
    fn offered_only_for_old_data_nobody_answered_for() {
        let (_t, p) = old_app("offer");
        assert!(p.offered());
        p.decline().unwrap();
        assert!(!p.offered() && p.available());
        std::fs::remove_dir_all(&p.data).unwrap();
        std::fs::remove_dir_all(&p.old_data).unwrap();
        assert!(!p.offered() && !p.available());
    }

    #[test]
    fn the_copy_takes_the_new_folders_place_and_the_old_ones_stay() {
        let (_t, p) = old_app("copy");
        take(&p, false);
        assert_eq!(read(p.data.join("index.db")), "teams");
        assert_eq!(read(p.data.join("fight-archive/a.json")), "fight");
        assert_eq!(
            read(p.data.join("config.toml")),
            format!("dir = '{}'\n", p.local.join("bridge-runtime").display()),
        );
        assert_eq!(read(p.webview.join("EBWebView/Default/Local Storage/leveldb/1.log")), "lang");
        assert!(!p.webview.join("EBWebView/Default/Cache").exists());
        assert_eq!(read(p.webview.join(MOVED).join("CacheStorage/model")), "model");
        assert!(!p.offered());

        finish(&p, || panic!("not asked to remove the old app"));
        assert_eq!(read(p.old_data.join("index.db")), "teams");
        assert!(!set_aside(&p.data).exists() && !set_aside(&p.webview).exists());
    }

    #[test]
    fn the_old_app_goes_only_after_its_uninstaller_and_a_users_file_stays() {
        let (_t, p) = old_app("remove");
        take(&p, true);
        assert!(p.old_data.exists(), "the swap removes nothing");
        finish(&p, || true);
        assert!(!p.old_data.exists() && !p.old_webview.exists());
        assert!(!p.old_local.join("bridge-runtime").exists());
        assert_eq!(read(p.old_local.join("mine/notes.txt")), "mine");
        finish(&p, || panic!("done once"));
    }

    #[test]
    fn a_failed_uninstall_keeps_the_old_data() {
        let (_t, p) = old_app("stuck");
        take(&p, true);
        finish(&p, || false);
        assert_eq!(read(p.old_data.join("index.db")), "teams");
        assert!(p.old_local.join("bridge-runtime").exists());
    }

    #[test]
    fn models_that_did_not_move_keep_the_old_window_data() {
        let (_t, p) = old_app("models");
        take(&p, true);
        std::fs::rename(p.webview.join(MOVED), p.old_webview.join(MOVED)).unwrap();
        finish(&p, || true);
        assert_eq!(read(p.old_webview.join(MOVED).join("CacheStorage/model")), "model");
    }

    /// Removed on the other PC of a synced install: this PC's entry points at
    /// nothing, and goes without an uninstaller to run.
    #[cfg(windows)]
    #[test]
    fn an_entry_whose_program_is_gone_is_forgotten() {
        use windows::core::{w, HSTRING};
        use windows::Win32::System::Registry::{RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};
        let name = format!("ruestmeister-test-{}", std::process::id());
        let value = HSTRING::from(r#""X:\synced\uninstall.exe""#);
        // SAFETY: `value` is NUL-terminated and outlives the call.
        let set = unsafe {
            RegSetKeyValueW(
                HKEY_CURRENT_USER,
                &uninstall_key(&name),
                w!("UninstallString"),
                REG_SZ.0,
                Some(value.as_ptr().cast()),
                (value.len() as u32 + 1) * 2,
            )
        };
        assert!(set.is_ok(), "{set:?}");
        assert_eq!(uninstaller(&name).as_deref(), Some(r"X:\synced\uninstall.exe"));
        forget_install(&name);
        assert_eq!(uninstaller(&name), None);
    }

    #[test]
    fn a_copy_cut_short_is_not_put_in_place() {
        let (_t, p) = old_app("cut");
        put(p.data.join("config.toml"), "fresh");
        put(staged(&p.data).join("config.toml"), "half");
        swap(&p);
        assert_eq!(read(p.data.join("config.toml")), "fresh");
        assert!(p.offered());
    }

    #[test]
    fn paths_into_the_old_folders_are_repointed_and_neighbours_are_not() {
        let old = Path::new(r"C:\U\ü\Roaming\rslpLAy");
        let new = Path::new(r"C:\U\ü\Roaming\ruestmeister");
        let text = r#"
a = 'C:\U\ü\Roaming\rslpLAy\x'
b = "C:\\U\\ü\\Roaming\\RSLPLAY\\y"
c = 'C:\U\ü\Roaming\rslpLAy'
d = 'C:\U\ü\Roaming\rslpLAy.backup'
"#;
        let out = repoint(text, &[(old, new)]);
        assert!(out.contains(r"a = 'C:\U\ü\Roaming\ruestmeister\x'"), "{out}");
        assert!(out.contains(r#"b = "C:\\U\\ü\\Roaming\\ruestmeister\\y""#), "{out}");
        assert!(out.contains(r"c = 'C:\U\ü\Roaming\ruestmeister'"), "{out}");
        assert!(out.contains(r"rslpLAy.backup'"), "{out}");
    }
}
