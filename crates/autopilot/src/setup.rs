//! One-click game-bridge installation.
//!
//! The installer bundles the loader (BepInEx) and our plugin as resources;
//! this module puts them into the game so a fresh machine needs no manual
//! bootstrap. The loader regenerates its interop layer from the local game
//! on the next launch, so nothing here is game-version-specific.

use crate::bridge_stamp;
use crate::launcher;
use appconfig::UiMsg;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

/// Resource files resolved by the caller (they live in the app bundle;
/// only the desktop app knows where that is).
pub struct BridgeKit {
    /// BepInEx distribution zip (IL2CPP win-x64).
    pub loader_zip: PathBuf,
    /// Our compiled plugin.
    pub plugin_dll: PathBuf,
}

#[derive(Debug, Clone, Serialize)]
pub struct SetupReport {
    pub game_dir: String,
    /// "installed" on first setup, "already present" thereafter.
    pub loader: String,
    pub plugin: String,
}

/// What the app knows about the installed bundle WITHOUT touching the game —
/// the answer the startup check reports, and the decision `install_bridge_bundle`
/// acts on.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BundleStatus {
    /// How the installed bundle relates to the one this app carries.
    pub state: bridge_stamp::BridgeState,
    /// The installed bundle's stamp, when there is one to read. `None` for a
    /// bundle that was never deployed.
    pub installed: Option<bridge_stamp::BridgeStamp>,
    /// The version this app would deploy.
    pub ours_version: String,
    /// Why no comparison was possible, when that is the case (a dev build
    /// whose plugin has not been compiled yet) — a message KEY plus its
    /// values, never a finished sentence (see `appconfig::UiMsg`).
    pub detail: Option<UiMsg>,
}

/// Release builds ship SILENT: no loader console window, and no log files
/// written into the user's machine. Both are BepInEx defaults we have to turn
/// off ourselves — `[Logging.Console] Enabled` and `[Logging.Disk] Enabled` are
/// both `true` out of the box, and the vendored zip carries no config file at
/// all (BepInEx writes one from the defaults on first run). So seed it here,
/// BEFORE that first run; BepInEx parses this file, keeps the values, and
/// regenerates the rest (comments, every other setting) itself.
///
/// DEV BUILDS KEEP BOTH — the console is where bridge plugin logging is read
/// while working on it, and `LogOutput.log` is the record afterwards.
///
/// Seeding alone would only ever fix a FRESH install, and these are loudest on
/// machines that already have a bundle: every earlier build wrote a config with
/// both enabled, and an existing tree is deliberately never re-extracted. So a
/// release build also rewrites those lines in a config that is already there.
/// Dev builds only seed, and leave an existing file completely alone — whatever
/// a developer set by hand survives.
fn seed_loader_config(dir: &Path) -> std::io::Result<()> {
    let cfg = dir.join("BepInEx").join("config").join("BepInEx.cfg");

    if !cfg.exists() {
        let on = cfg!(debug_assertions);
        appconfig::write_atomic(
            &cfg,
            format!("[Logging.Console]\n\nEnabled = {on}\n\n[Logging.Disk]\n\nEnabled = {on}\n")
                .as_bytes(),
        )?;
        log::info!(
            "seeded {} (loader logging {})",
            cfg.display(),
            if on { "on — dev build" } else { "off" }
        );
        return Ok(());
    }

    if cfg!(debug_assertions) {
        return Ok(());
    }
    let before = fs::read_to_string(&cfg)?;
    let after = logging_disabled(&before);
    if after != before {
        appconfig::write_atomic(&cfg, after.as_bytes())?;
        log::info!("turned the loader console + log file off in {}", cfg.display());
    }
    Ok(())
}

/// The loader's two log sinks: the console window, and `LogOutput.log` on disk.
const LOG_SINKS: [&str; 2] = ["[Logging.Console]", "[Logging.Disk]"];

/// Sets `Enabled = false` in each of `LOG_SINKS`, leaving every other section,
/// value and comment untouched. Section-aware on purpose: `Enabled` appears in
/// several sections, so a blanket replace would silently reconfigure unrelated
/// ones. A sink whose section is absent gets stated explicitly — BepInEx would
/// otherwise fill it back in from the default, which is `true`.
///
/// EVERY occurrence in a sink section is rewritten, not just the first: BepInEx
/// keeps the value it parses LAST, so a config that names a section twice would
/// otherwise keep logging on via the copy we skipped.
///
/// The file's own line ending is preserved. BepInEx writes CRLF on Windows, and
/// normalising to LF would make this a no-op rewrite of the entire file (plus a
/// log line) on every single launch.
fn logging_disabled(text: &str) -> String {
    // Match the dominant existing ending so an already-silent file comes back
    // byte-identical. An empty/ending-less file falls to LF, matching what the
    // seed path writes; BepInEx parses either and rewrites the file its own way.
    let crlf = text.matches("\r\n").count();
    let eol = if crlf * 2 >= text.lines().count().max(1) { "\r\n" } else { "\n" };

    let mut out = String::with_capacity(text.len() + 64);
    let mut section = String::new();
    let mut seen = [false; LOG_SINKS.len()];

    for line in text.lines() {
        let t = line.trim();
        if t.starts_with('[') && t.ends_with(']') {
            section = t.to_owned();
        } else if let Some(i) = LOG_SINKS.iter().position(|s| *s == section) {
            // `Enabled = true`, with any spacing around the `=`.
            if t.split_once('=').is_some_and(|(k, _)| k.trim() == "Enabled") {
                out.push_str("Enabled = false");
                out.push_str(eol);
                seen[i] = true;
                continue;
            }
        }
        out.push_str(line);
        out.push_str(eol);
    }

    for (i, sink) in LOG_SINKS.iter().enumerate() {
        if !seen[i] {
            out.push_str(&format!("{eol}{sink}{eol}{eol}Enabled = false{eol}"));
        }
    }
    out
}

#[derive(Debug, thiserror::Error)]
pub enum SetupError {
    #[error("bundled {0} missing at {1} — rebuild via the release script")]
    KitMissing(&'static str, String),
    #[error("extracting loader: {0}")]
    Extract(#[from] zip::result::ZipError),
    #[error("{0}")]
    Io(#[from] std::io::Error),
}

impl SetupError {
    /// The error as a command rejection the UI translates: which file and
    /// why ride inside as evidence.
    pub fn rejection(self) -> String {
        appconfig::UiMsg::new(appconfig::app_messages::CONNECTION_FILES_BROKEN)
            .with("error", self)
            .into_rejection()
    }
}

/// A read-only look at the installed bundle: what is deployed, and how it
/// relates to what this app carries. Costs one small file read (the stamp)
/// plus a fingerprint of OUR own plugin resource — never a byte-compare of
/// the installed DLL, and never a bridge round trip. Cheap enough to run at
/// every app start, which is the point: the "Set up game bridge" button
/// existed only because nothing answered this question automatically.
pub fn inspect_bundle(dir: &Path, kit: &BridgeKit) -> BundleStatus {
    let ours = match ours_stamp(&kit.plugin_dll) {
        Ok(s) => s,
        // No plugin resource to compare against (a dev build before the
        // plugin was built). Nothing can be concluded, and nothing should be
        // deployed: say so rather than guessing.
        Err(e) => {
            return BundleStatus {
                state: bridge_stamp::BridgeState::Missing,
                installed: None,
                ours_version: env!("CARGO_PKG_VERSION").to_owned(),
                detail: Some(
                    UiMsg::new(appconfig::app_messages::BRIDGE_NO_PLUGIN)
                        .with("error", e.to_string()),
                ),
            }
        }
    };

    // A bundle with no BepInEx core is not installed, whatever a leftover
    // stamp claims: the runtime is what the payload actually hosts.
    if !dir.join("BepInEx").join("core").exists() {
        return BundleStatus {
            state: bridge_stamp::BridgeState::Missing,
            installed: None,
            ours_version: ours.version,
            detail: None,
        };
    }

    // The stamp when it still describes the installed file, else the
    // installed file hashed (see `bridge_stamp::installed_stamp`).
    let installed = bridge_stamp::installed_stamp(dir);

    BundleStatus {
        state: bridge_stamp::compare(installed.as_ref(), &ours),
        installed,
        ours_version: ours.version,
        detail: None,
    }
}

/// The stamp of OUR plugin resource, hashed once per process and reused while
/// the file keeps its length and write time.
///
/// Stamping means reading and hashing a multi-megabyte DLL, and both
/// `inspect_bundle` and the deploy after it need it, so "already current"
/// costs a stamp read rather than a hash. The mark guard is for dev: a
/// plugin rebuilt while the app runs (the resource is synced by the dev
/// scripts) is hashed again instead of being masked by the first answer. An
/// error is never cached, so a plugin built after startup is picked up.
fn ours_stamp(plugin_dll: &Path) -> std::io::Result<bridge_stamp::BridgeStamp> {
    use std::sync::Mutex;
    static OURS: Mutex<Option<(PathBuf, bridge_stamp::BridgeStamp)>> = Mutex::new(None);

    let mark = bridge_stamp::FileMark::of(plugin_dll)?;
    let mut cached = OURS.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((path, stamp)) = cached.as_ref() {
        if path == plugin_dll && stamp.deployed == mark {
            return Ok(stamp.clone());
        }
    }
    let stamp = bridge_stamp::stamp_of(plugin_dll, source_label())?;
    *cached = Some((plugin_dll.to_path_buf(), stamp.clone()));
    Ok(stamp)
}

/// Which checkout is deploying — recorded in the stamp so a machine running
/// several clones can be diagnosed from the file alone. A release build
/// names its version instead: the checkout's path would name the build
/// machine in a file every user downloads (docs/releasing.md, "No
/// build-machine paths").
#[cfg(debug_assertions)]
fn source_label() -> &'static str {
    env!("CARGO_MANIFEST_DIR")
}

#[cfg(not(debug_assertions))]
fn source_label() -> &'static str {
    concat!("release ", env!("CARGO_PKG_VERSION"))
}

/// Installs the BepInEx runtime + plugin into OUR bundle `dir` (not the game
/// folder), for the injection route. The interop layer regenerates from the
/// local game on the first injected launch, so nothing here is game-version
/// specific. `dir` comes from config (`Config::effective_bundle_dir`).
///
/// Decides what to do from [`inspect_bundle`], so the common "already
/// current" case costs a stamp read instead of hashing a multi-megabyte DLL.
///
/// A bundle a SIBLING CLONE deployed more recently is replaced only with
/// `replace_newer`: the game takes its plugin when it is injected, so the
/// app that starts the game must put its OWN plugin there, or it injects the
/// other checkout's — whose plugin then fails to load ("Assembly with same
/// name is already loaded"). A start replaces it; an
/// attach, which keeps the running game, leaves it (see
/// [`bridge_stamp::compare`]).
///
/// `stop_game`: a running game that loaded the plugin holds its file, so it is
/// closed first. An attach never closes the game it is about to join: a file
/// that is held then stays as it is, as an error.
pub async fn install_bridge_bundle(
    dir: PathBuf,
    kit: BridgeKit,
    replace_newer: bool,
    stop_game: bool,
) -> Result<SetupReport, SetupError> {
    for (label, file) in [("loader zip", &kit.loader_zip), ("plugin DLL", &kit.plugin_dll)] {
        if !file.exists() {
            return Err(SetupError::KitMissing(label, file.display().to_string()));
        }
    }

    log::info!("setting up bridge runtime bundle in {}", dir.display());

    // Before the no-op returns below — an existing bundle is precisely where a
    // logging-enabled config already sits, and the loader reads it at the next
    // launch, so this must not be skipped just because the plugin is current.
    // A text file needs no game stop.
    if dir.exists() {
        seed_loader_config(&dir)?;
    }

    let status = inspect_bundle(&dir, &kit);
    match status.state {
        // Nothing to do → say so and DON'T touch the running game. Reaching
        // setup on an already-current machine must be harmless.
        bridge_stamp::BridgeState::Current => {
            return Ok(SetupReport {
                game_dir: dir.display().to_string(),
                loader: "already present".to_owned(),
                plugin: "already current".to_owned(),
            })
        }
        // Another clone (or a newer app) deployed a fresher bridge. Replacing
        // it would silently revert their work, and on a machine where several
        // checkouts run at once that is a bug that looks like a game problem.
        bridge_stamp::BridgeState::Newer if !replace_newer => {
            let from = status
                .installed
                .as_ref()
                .map(|s| format!(" (from {})", s.source))
                .unwrap_or_default();
            return Ok(SetupReport {
                game_dir: dir.display().to_string(),
                loader: "already present".to_owned(),
                plugin: format!("a newer bridge is installed{from} — left untouched"),
            });
        }
        bridge_stamp::BridgeState::Missing
        | bridge_stamp::BridgeState::Outdated
        | bridge_stamp::BridgeState::Newer => {}
    }

    // The plugin DLL is locked while the game runs with it; stop it first.
    if stop_game {
        launcher::stop_game_processes();
        tokio::time::sleep(Duration::from_secs(2)).await;
    }

    let report = tokio::task::spawn_blocking(move || -> Result<SetupReport, SetupError> {
        fs::create_dir_all(&dir)?;
        let loader = match unpack_missing(&kit.loader_zip, &dir)? {
            0 => "already present",
            _ => "installed",
        };

        let plugins = dir.join("BepInEx").join("plugins");
        fs::create_dir_all(&plugins)?;
        let deployed = plugins.join(bridge_stamp::PLUGIN_DLL);
        fs::copy(&kit.plugin_dll, &deployed)?;
        // Version, fingerprint and `built_ms` come from the SOURCE we just
        // deployed, never from the copy: where a copy is stamped with the
        // time of the copy, recording that would make every future
        // `inspect_bundle` (which stamps its own side from the source) see
        // the installed bundle as newer than itself and refuse to ever
        // update. `deployed` is the COPY's mark, because that is the file
        // the next look checks the stamp against.
        let stamp = ours_stamp(&kit.plugin_dll).and_then(|ours| {
            Ok(bridge_stamp::BridgeStamp {
                deployed: bridge_stamp::FileMark::of(&deployed)?,
                ..ours
            })
        });
        match stamp {
            Ok(stamp) => bridge_stamp::write_stamp(&dir, &stamp),
            Err(e) => log::warn!("could not fingerprint the deployed plugin: {e}"),
        }

        Ok(SetupReport {
            game_dir: dir.display().to_string(),
            loader: loader.to_owned(),
            plugin: "deployed".to_owned(),
        })
    })
    .await
    .expect("setup task panicked")?;

    log::info!("bridge bundle setup done (loader {}, plugin {})", report.loader, report.plugin);
    Ok(report)
}

/// Unpacks what `dir` lacks of the zip, and answers how many files that was. A
/// file cut short (the app closed, a full disk) has another size and is written
/// anew; the config already there, and what the runtime made beside, stay.
fn unpack_missing(zip: &Path, dir: &Path) -> Result<usize, SetupError> {
    let mut archive = zip::ZipArchive::new(fs::File::open(zip)?)?;
    let mut written = 0;
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i)?;
        let Some(name) = entry.enclosed_name() else { continue };
        let to = dir.join(&name);
        if entry.is_dir() {
            fs::create_dir_all(&to)?;
            continue;
        }
        let there = fs::metadata(&to).ok().map(|m| m.len());
        let config = name.starts_with(Path::new("BepInEx").join("config"));
        if there == Some(entry.size()) || (config && there.is_some()) {
            continue;
        }
        if let Some(parent) = to.parent() {
            fs::create_dir_all(parent)?;
        }
        let mut file = fs::File::create(&to)?;
        std::io::copy(&mut entry, &mut file)?;
        written += 1;
    }
    Ok(written)
}

#[cfg(test)]
mod tests {
    #[test]
    fn an_interrupted_unpack_is_finished_and_nothing_else_touched() {
        use std::io::Write;
        let base = std::env::temp_dir().join(format!("rm-unpack-{}", std::process::id()));
        std::fs::create_dir_all(&base).unwrap();
        let zip = base.join("kit.zip");
        let mut w = zip::ZipWriter::new(std::fs::File::create(&zip).unwrap());
        let o = zip::write::SimpleFileOptions::default();
        for (name, text) in
            [("BepInEx/core/a.dll", "aaaa"), ("BepInEx/config/b.cfg", "shipped"), ("dotnet/c", "c")]
        {
            w.start_file(name, o).unwrap();
            w.write_all(text.as_bytes()).unwrap();
        }
        w.finish().unwrap();
        let dir = base.join("bundle");
        for (name, text) in [("BepInEx/core/a.dll", "aa"), ("BepInEx/config/b.cfg", "mine")] {
            let to = dir.join(name);
            std::fs::create_dir_all(to.parent().unwrap()).unwrap();
            std::fs::write(to, text).unwrap();
        }
        assert_eq!(super::unpack_missing(&zip, &dir).unwrap(), 2);
        let read = |n: &str| std::fs::read_to_string(dir.join(n)).unwrap();
        assert_eq!(
            (read("BepInEx/core/a.dll"), read("BepInEx/config/b.cfg"), read("dotnet/c")),
            ("aaaa".into(), "mine".into(), "c".into())
        );
        assert_eq!(super::unpack_missing(&zip, &dir).unwrap(), 0);
        std::fs::remove_dir_all(&base).unwrap();
    }

    use super::{logging_disabled, LOG_SINKS};

    /// Reads back `Enabled` per section, the way BepInEx's own parser does —
    /// so the assertions below test the resulting CONFIG, not the text layout.
    fn enabled_by_section(cfg: &str) -> Vec<(String, String)> {
        let mut section = String::new();
        let mut out = Vec::new();
        for line in cfg.lines() {
            let t = line.trim();
            if t.starts_with('[') && t.ends_with(']') {
                section = t.to_owned();
            } else if let Some((k, v)) = t.split_once('=') {
                if k.trim() == "Enabled" {
                    out.push((section.clone(), v.trim().to_owned()));
                }
            }
        }
        out
    }

    /// Both sinks off, and each named exactly once — a duplicate section would
    /// leave BepInEx reading whichever it saw last.
    #[test]
    fn both_log_sinks_end_up_off() {
        let cfg = "\
[Logging.Console]

## Enables showing a console for log output.
Enabled = true

[Logging.Disk]

Enabled = true
WriteUnityLog = false
";
        let out = logging_disabled(cfg);
        assert_eq!(
            enabled_by_section(&out),
            vec![
                ("[Logging.Console]".to_owned(), "false".to_owned()),
                ("[Logging.Disk]".to_owned(), "false".to_owned()),
            ]
        );
        // Untouched neighbours keep their values and comments.
        assert!(out.contains("WriteUnityLog = false"));
        assert!(out.contains("## Enables showing a console for log output."));
    }

    /// Sections we do NOT own must survive verbatim: `Enabled` is a common key
    /// name, and a blanket replace would silently reconfigure unrelated ones.
    #[test]
    fn unrelated_sections_are_untouched() {
        let out = logging_disabled(
            "[Harmony.Logger]\n\nEnabled = true\n\n[Logging.Console]\n\nEnabled = true\n",
        );
        assert!(out.contains("[Harmony.Logger]\n\nEnabled = true"));
        assert_eq!(out.matches("Enabled = false").count(), LOG_SINKS.len());
    }

    #[test]
    fn an_already_silent_config_is_left_byte_identical() {
        let cfg = "[Logging.Console]\n\nEnabled = false\n\n[Logging.Disk]\n\nEnabled = false\n";
        assert_eq!(logging_disabled(cfg), cfg);
    }

    #[test]
    fn spacing_around_the_equals_is_tolerated() {
        let out = logging_disabled(
            "[Logging.Console]\nEnabled=true\n[Logging.Disk]\nEnabled   =   true\n",
        );
        assert_eq!(
            enabled_by_section(&out),
            vec![
                ("[Logging.Console]".to_owned(), "false".to_owned()),
                ("[Logging.Disk]".to_owned(), "false".to_owned()),
            ],
            "{out}"
        );
    }

    /// BepInEx keeps the value it parses LAST, so a section named twice must
    /// have EVERY copy turned off — silencing only the first leaves the loader
    /// console on.
    #[test]
    fn a_repeated_sink_section_is_silenced_in_every_copy() {
        let out = logging_disabled(
            "[Logging.Console]\nEnabled = true\n[Other]\nx=1\n[Logging.Console]\nEnabled = true\n",
        );
        assert!(enabled_by_section(&out).iter().all(|(_, v)| v == "false"), "{out}");
        assert!(out.contains("x=1"));
    }

    /// BepInEx writes CRLF on Windows. Normalising to LF would rewrite the
    /// whole file — and log that it did — on every single launch.
    #[test]
    fn a_crlf_config_keeps_its_line_endings() {
        let silent = "[Logging.Console]\r\n\r\nEnabled = false\r\n\r\n[Logging.Disk]\r\n\r\nEnabled = false\r\n";
        assert_eq!(logging_disabled(silent), silent);

        let loud = "[Logging.Console]\r\nEnabled = true\r\n[Logging.Disk]\r\nEnabled = true\r\n";
        let out = logging_disabled(loud);
        assert!(!out.contains('\n') || out.contains("\r\n"), "{out:?}");
        assert!(!out.replace("\r\n", "\n").contains("Enabled = true"), "{out}");
        assert_eq!(logging_disabled(&out), out, "not idempotent");
    }

    /// A config BepInEx has not written these into yet (or a hand-trimmed one)
    /// must still end up off — the default for both is `true`.
    #[test]
    fn a_missing_section_or_key_is_appended() {
        for cfg in [
            "[Caching]\n\nEnableAssemblyCache = true\n",
            "[Logging.Console]\n\nPreventClose = false\n",
            "",
        ] {
            let out = logging_disabled(cfg);
            assert_eq!(
                enabled_by_section(&out),
                vec![
                    ("[Logging.Console]".to_owned(), "false".to_owned()),
                    ("[Logging.Disk]".to_owned(), "false".to_owned()),
                ],
                "for {cfg:?} -> {out}"
            );
        }
    }

    /// Rewriting is idempotent — setup runs on every launch of the app.
    #[test]
    fn rewriting_twice_changes_nothing_further() {
        let once = logging_disabled("[Caching]\n\nEnableAssemblyCache = true\n");
        assert_eq!(logging_disabled(&once), once);
    }
}
