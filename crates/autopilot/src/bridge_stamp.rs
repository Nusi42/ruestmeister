//! What the *installed* bridge bundle is, decided from files alone.
//!
//! Several clones of this repo run on one machine (`.master`, `.win1`,
//! `.win2`), and they all deploy into the SAME bundle
//! (`%LOCALAPPDATA%\ruestmeister\bridge-runtime`). So "is the installed plugin
//! ours?" cannot be answered from our own build alone — the copy sitting
//! there may have been written by a sibling checkout minutes ago, and may be
//! newer or older than the one this build carries.
//!
//! A stamp file next to the plugin answers it without talking to the game:
//! who wrote it, which app version, which build, and the plugin bytes'
//! fingerprint. Reading it costs one small file read, so the app can do this
//! at startup on every run and skip the byte-compare of a multi-megabyte DLL
//! in the overwhelmingly common "already current" case.
//!
//! Deliberately NOT a bridge round trip: this must answer while the game is
//! closed, which is exactly when the user is looking at the offline card.

use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

// File name of the stamp, written next to the deployed plugin. From
// `shared/app-consts.json`: the dev scripts that copy a plugin in delete it.
use appconfig::BRIDGE_STAMP_FILE as STAMP_FILE;
/// The deployed plugin's file name (also the fingerprint's subject).
pub const PLUGIN_DLL: &str = "ruestmeister_GameBridge.dll";

/// Identity of a bridge build — ours, or the one already installed.
///
/// `version` + `build` order two stamps; `fingerprint` decides equality when
/// they tie, which is the normal case between sibling clones that share a
/// workspace version. Everything here is derived from files, never from a
/// running game.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BridgeStamp {
    /// App version that deployed this bundle (workspace `version`).
    pub version: String,
    /// Plugin bytes' fingerprint: length + FNV-1a over the DLL. Cheap to
    /// compute, and enough to tell two builds of the same version apart.
    pub fingerprint: String,
    /// Milliseconds since the epoch when the plugin file was last written.
    /// This is the tiebreaker ACROSS CLONES: two checkouts at the same
    /// workspace version differ only by when they built.
    pub built_ms: u64,
    /// Which checkout wrote it, for a diagnosable multi-clone machine.
    /// Free-form; never compared, only reported.
    pub source: String,
    /// The file the stamp describes, as it sat on disk when the stamp was
    /// written. The stamp is only believed while the installed plugin still
    /// has exactly this length and write time: a dev script that copies a
    /// fresh build over it (`bridge-inject.ps1`) changes both, and the
    /// stamp would otherwise go on describing bytes that are gone.
    pub deployed: FileMark,
}

/// The installed plugin's mark (`appconfig::FileMark`, the one file mark).
pub use appconfig::FileMark;

/// How the installed bundle compares to the one this app carries.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum BridgeState {
    /// Nothing deployed yet — first run on this machine.
    Missing,
    /// Byte-identical to ours; nothing to do.
    Current,
    /// Ours is newer — deploying is an upgrade.
    Outdated,
    /// The installed one is NEWER than ours: another clone deployed it.
    /// We must NOT overwrite it — that is how a sibling's work gets
    /// silently reverted between two windows.
    Newer,
}

/// Path of the stamp for a bundle directory.
pub fn stamp_path(bundle_dir: &Path) -> PathBuf {
    bundle_dir.join("BepInEx").join("plugins").join(STAMP_FILE)
}

/// Path of the deployed plugin for a bundle directory.
pub fn plugin_path(bundle_dir: &Path) -> PathBuf {
    bundle_dir.join("BepInEx").join("plugins").join(PLUGIN_DLL)
}

/// FNV-1a over the bytes, prefixed with the length — `"<len>-<hash>"`.
///
/// Not a cryptographic hash and does not need to be: it separates builds that
/// differ, and the only cost of an (astronomically unlikely) collision is
/// skipping a redeploy of an identical-length DLL.
fn fingerprint_bytes(bytes: &[u8]) -> String {
    format!("{}-{:016x}", bytes.len(), appconfig::fnv1a64(bytes))
}

/// Reads a plugin DLL and describes it as a stamp. `source` is a label for
/// whoever writes it (this checkout's path, in practice).
///
/// `built_ms` always comes from the SOURCE plugin — the build output or the
/// installer-unpacked resource — never from a deployed copy. The two are not
/// the same clock: `fs::copy` stamps its destination with the time of the
/// copy, so ordering a deployed file against a source file would make the
/// installed side win by construction and the bridge would never update. See
/// [`compare`], whose rung 3 is only meaningful when both sides mean "when was
/// this plugin BUILT".
///
/// `deployed` is the mark of the file that was hashed. The mark is taken
/// BEFORE the read, so a write racing the read leaves a mark that no longer
/// matches and the next look hashes again, never one that vouches for bytes
/// it did not see.
pub fn stamp_of(plugin_dll: &Path, source: &str) -> std::io::Result<BridgeStamp> {
    let mark = FileMark::of(plugin_dll)?;
    let bytes = std::fs::read(plugin_dll)?;
    Ok(BridgeStamp {
        version: env!("CARGO_PKG_VERSION").to_owned(),
        fingerprint: fingerprint_bytes(&bytes),
        built_ms: mark.mtime_ms,
        source: source.to_owned(),
        deployed: mark,
    })
}

/// What the installed bundle's plugin is: the ONE loader of the stamp file.
///
/// `None` only when no plugin is deployed. Otherwise:
///
/// - the recorded stamp, when the installed plugin still has the length and
///   write time it recorded: one small file read plus one `metadata`;
/// - else the installed plugin, hashed. When the hash agrees with the stamp
///   (the file was only touched, or an old stamp is being verified once) the
///   stamp is kept and rewritten with the file's current mark, so the next
///   look is cheap again. When it disagrees, the bytes were replaced outside
///   the app (a dev script copying a fresh build) and the stamp is ignored:
///   it describes a plugin that is no longer there.
///
/// A hashed plugin is ordered by its own write time ([`unstamped_built_ms`]),
/// so a dev build a script just deployed reads as `Newer` than an older one
/// the app carries and is left alone rather than overwritten.
pub fn installed_stamp(bundle_dir: &Path) -> Option<BridgeStamp> {
    let plugin = plugin_path(bundle_dir);
    let on_disk = FileMark::of(&plugin).ok()?;
    let recorded = read_stamp(bundle_dir);
    if let Some(Recorded { stamp, verified: true }) = &recorded {
        if stamp.deployed == on_disk {
            return Some(stamp.clone());
        }
    }
    let hashed = stamp_of(&plugin, "unstamped (deployed outside the app)").ok()?;
    if let Some(Recorded { stamp, .. }) = recorded {
        if stamp.fingerprint == hashed.fingerprint {
            let stamp = BridgeStamp { deployed: hashed.deployed, ..stamp };
            write_stamp(bundle_dir, &stamp);
            return Some(stamp);
        }
    }
    Some(BridgeStamp { built_ms: unstamped_built_ms(hashed.built_ms), ..hashed })
}

/// The build time an installed plugin WITHOUT a believable stamp is ordered by.
///
/// On Windows every copy that puts a plugin into the bundle (`fs::copy`, which
/// is CopyFileExW, and PowerShell's `Copy-Item` alike) keeps the source's last
/// write time, so the installed file's mtime IS its build time and compares
/// honestly with ours. Elsewhere a copy is stamped with the time of the copy,
/// which would outrank the very build it came from (see [`stamp_of`]), so it
/// counts as 0: "ours is at least as new".
fn unstamped_built_ms(installed_mtime_ms: u64) -> u64 {
    if cfg!(windows) {
        installed_mtime_ms
    } else {
        0
    }
}

/// A stamp as read from disk, in the live shape.
struct Recorded {
    stamp: BridgeStamp,
    /// False when a migration had to supply `deployed`: that mark is a
    /// placeholder, and the stamp must be checked against the bytes once.
    verified: bool,
}

/// Reads the stamp file and brings an old shape up to the live one.
/// `None` when there is no stamp, or it cannot be read or parsed.
fn read_stamp(bundle_dir: &Path) -> Option<Recorded> {
    let text = std::fs::read_to_string(stamp_path(bundle_dir)).ok()?;
    let mut raw: serde_json::Value = serde_json::from_str(&text).ok()?;
    let verified = !migrate_add_deployed_2026_10_08(&mut raw);
    let stamp = serde_json::from_value(raw).ok()?;
    Some(Recorded { stamp, verified })
}

/// The stamp gains `deployed` (the installed plugin's length and
/// write time). A stamp written before it cannot tell whether a dev script
/// has since copied other bytes over the plugin it describes. It gets a
/// placeholder mark and is reported as needing one hash; [`installed_stamp`]
/// then keeps it with the real mark (and writes it back) when the bytes
/// agree, or ignores it when they do not. Returns whether it migrated.
fn migrate_add_deployed_2026_10_08(raw: &mut serde_json::Value) -> bool {
    let Some(obj) = raw.as_object_mut() else { return false };
    if obj.contains_key("deployed") {
        return false;
    }
    obj.insert("deployed".to_owned(), serde_json::json!({ "len": 0, "mtime_ms": 0 }));
    true
}

/// Persists `stamp` next to the deployed plugin. Best-effort by design: a
/// bundle whose stamp failed to write still works, it just pays a hash of
/// the installed plugin next time instead of a small file read.
///
/// Through `appconfig::write_atomic`, so a crash mid-write leaves the old
/// stamp or the new one, never a torn file.
pub fn write_stamp(bundle_dir: &Path, stamp: &BridgeStamp) {
    let path = stamp_path(bundle_dir);
    let write = serde_json::to_string_pretty(stamp)
        .map_err(std::io::Error::other)
        .and_then(|text| appconfig::write_atomic(&path, text.as_bytes()));
    if let Err(e) = write {
        log::warn!("could not write the bridge stamp at {}: {e}", path.display());
    }
}

/// Compares the installed bundle against `ours` WITHOUT reading the installed
/// plugin's bytes when a stamp is present — the whole point of stamping.
///
/// Ordering, in priority order, and each rung matters on a multi-clone
/// machine:
///
/// 1. Equal fingerprints → [`BridgeState::Current`], whatever the versions
///    say. Two clones that built identical bytes must not fight over the file.
/// 2. Different semver-ish `version` → the higher one wins. This is what makes
///    an app UPDATE an upgrade rather than a coin flip.
/// 3. Same version → the later `built_ms` wins. Sibling clones share a
///    workspace version, so build time is the only honest ordering left.
///
/// Rung 3 is why this never silently reverts a sibling: a clone that deployed
/// a newer build five minutes ago reads as [`BridgeState::Newer`], and the
/// caller leaves it alone.
pub fn compare(installed: Option<&BridgeStamp>, ours: &BridgeStamp) -> BridgeState {
    let Some(installed) = installed else {
        return BridgeState::Missing;
    };
    if installed.fingerprint == ours.fingerprint {
        return BridgeState::Current;
    }
    match version_key(&installed.version).cmp(&version_key(&ours.version)) {
        std::cmp::Ordering::Less => BridgeState::Outdated,
        std::cmp::Ordering::Greater => BridgeState::Newer,
        std::cmp::Ordering::Equal => {
            if installed.built_ms > ours.built_ms {
                BridgeState::Newer
            } else {
                BridgeState::Outdated
            }
        }
    }
}

/// Orders `1.2.3`-style versions numerically, ignoring any `-dev`/`-rc`
/// suffix. A pre-release suffix is deliberately NOT ranked below the release:
/// every clone here runs `-dev`, so ranking it lower would make a dev build
/// permanently refuse to replace a release-numbered one of the same version,
/// and the build-time tiebreaker below would never be reached.
fn version_key(v: &str) -> [u64; 3] {
    let core = v.split(['-', '+']).next().unwrap_or(v);
    let mut out = [0u64; 3];
    for (i, part) in core.split('.').take(3).enumerate() {
        out[i] = part.parse().unwrap_or(0);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn stamp(version: &str, fingerprint: &str, built_ms: u64) -> BridgeStamp {
        BridgeStamp {
            version: version.to_owned(),
            fingerprint: fingerprint.to_owned(),
            built_ms,
            source: "test".to_owned(),
            deployed: FileMark { len: 0, mtime_ms: 0 },
        }
    }

    #[test]
    fn nothing_installed_reads_as_missing() {
        assert_eq!(compare(None, &stamp("0.1.1", "a", 10)), BridgeState::Missing);
    }

    /// Identical bytes win over every other signal — two clones that built the
    /// same plugin must never take turns rewriting it.
    #[test]
    fn identical_bytes_are_current_even_when_older_and_lower_versioned() {
        let ours = stamp("9.9.9", "same", 999);
        let installed = stamp("0.0.1", "same", 1);
        assert_eq!(compare(Some(&installed), &ours), BridgeState::Current);
    }

    #[test]
    fn a_lower_installed_version_is_an_upgrade() {
        let ours = stamp("0.2.0", "new", 1);
        let installed = stamp("0.1.9", "old", 9_999);
        assert_eq!(compare(Some(&installed), &ours), BridgeState::Outdated);
    }

    /// An app update must not be undone by a bundle a *newer* app deployed.
    #[test]
    fn a_higher_installed_version_is_left_alone() {
        let ours = stamp("0.1.1", "old", 9_999);
        let installed = stamp("0.2.0", "new", 1);
        assert_eq!(compare(Some(&installed), &ours), BridgeState::Newer);
    }

    /// THE multi-clone case: same workspace version, different build times.
    /// A sibling's fresher build must survive; our staler one must deploy.
    #[test]
    fn at_equal_versions_the_later_build_wins() {
        let ours = stamp("0.1.1-dev", "ours", 5_000);
        let sibling_newer = stamp("0.1.1-dev", "theirs", 6_000);
        let sibling_older = stamp("0.1.1-dev", "theirs", 4_000);
        assert_eq!(compare(Some(&sibling_newer), &ours), BridgeState::Newer);
        assert_eq!(compare(Some(&sibling_older), &ours), BridgeState::Outdated);
    }

    /// A `-dev` suffix must not rank below the same release number, or the
    /// build-time tiebreaker (the only ordering clones actually differ by)
    /// would never be consulted.
    #[test]
    fn a_dev_suffix_does_not_rank_below_its_release() {
        assert_eq!(version_key("0.1.1-dev"), version_key("0.1.1"));
        let ours = stamp("0.1.1-dev", "ours", 6_000);
        let installed = stamp("0.1.1", "theirs", 5_000);
        assert_eq!(compare(Some(&installed), &ours), BridgeState::Outdated);
    }

    #[test]
    fn fingerprints_separate_differing_bytes_and_survive_a_reorder() {
        assert_ne!(fingerprint_bytes(b"abc"), fingerprint_bytes(b"abd"));
        assert_ne!(fingerprint_bytes(b"ab"), fingerprint_bytes(b"ba"));
        assert_eq!(fingerprint_bytes(b"abc"), fingerprint_bytes(b"abc"));
        // Length is part of the key, so a prefix can never collide.
        assert_ne!(fingerprint_bytes(b"abc"), fingerprint_bytes(b"abcabc"));
    }

    /// The regression that made the whole mechanism a no-op: a stamp whose
    /// `built_ms` was a COPY's mtime instead of the source plugin's build
    /// time. `fs::copy` always stamps its destination LATER than the file it
    /// read, so an installed bundle recorded that way outranks the very build
    /// it was made from, and the app would refuse to ever update the bridge.
    #[test]
    fn a_deploy_stamp_must_not_outrank_the_build_it_came_from() {
        // What `install_bridge_bundle` records, and what `inspect_bundle`
        // computes on the next run, must be the SAME stamp for the same
        // plugin — not one shifted forward by the time of the copy.
        let source_built = 5_000;
        let ours = stamp("0.1.1-dev", "plugin-v2", source_built);
        let as_deployed = stamp("0.1.1-dev", "plugin-v2", source_built);
        assert_eq!(compare(Some(&as_deployed), &ours), BridgeState::Current);

        // And a genuinely newer build of ours must still deploy over it.
        let newer_build = stamp("0.1.1-dev", "plugin-v3", source_built + 1);
        assert_eq!(compare(Some(&as_deployed), &newer_build), BridgeState::Outdated);
    }

    /// A pre-existing bundle with no stamp has its `built_ms` zeroed by
    /// `setup::inspect_bundle`, because a copy's mtime is not a build time.
    /// That must read as "ours is at least as new", so it gets replaced once
    /// and stamped properly rather than blocking updates forever.
    #[test]
    fn an_unstamped_bundle_does_not_block_our_deploy() {
        let ours = stamp("0.1.1-dev", "ours", 5_000);
        let unstamped = stamp("0.1.1-dev", "theirs", 0);
        assert_eq!(compare(Some(&unstamped), &ours), BridgeState::Outdated);
    }

    /// Unparseable version parts must not panic or silently rank high.
    #[test]
    fn a_malformed_version_degrades_to_zeros() {
        assert_eq!(version_key("what"), [0, 0, 0]);
        assert_eq!(version_key(""), [0, 0, 0]);
        assert_eq!(version_key("1.x.3"), [1, 0, 3]);
    }

    /// A scratch bundle with a deployed plugin. Made-up bytes; a fresh
    /// directory per test so parallel tests never share one.
    fn bundle(tag: &str, plugin: &[u8]) -> PathBuf {
        let dir = std::env::temp_dir()
            .join(format!("ruestmeister-bridge-stamp-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(plugin_path(&dir).parent().unwrap()).unwrap();
        std::fs::write(plugin_path(&dir), plugin).unwrap();
        dir
    }

    fn deployed_stamp(dir: &Path, built_ms: u64) -> BridgeStamp {
        let s = stamp_of(&plugin_path(dir), "test-deploy").unwrap();
        BridgeStamp { built_ms, ..s }
    }

    /// The common case: the plugin is the one the stamp was written for, so
    /// the stamp is returned as recorded (its `built_ms` is the SOURCE's,
    /// not the installed file's).
    #[test]
    fn a_stamp_whose_mark_matches_is_trusted() {
        let dir = bundle("trusted", b"plugin-v1");
        let stamp = deployed_stamp(&dir, 1234);
        write_stamp(&dir, &stamp);
        assert_eq!(installed_stamp(&dir), Some(stamp));
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The stale-stamp bug: a dev script copies other bytes over the plugin
    /// and leaves the stamp alone. The length no longer matches, so the
    /// installed plugin is hashed and the stamp ignored.
    #[test]
    fn a_plugin_replaced_under_its_stamp_is_hashed_instead() {
        let dir = bundle("replaced", b"plugin-v1");
        let stamp = deployed_stamp(&dir, 1234);
        write_stamp(&dir, &stamp);
        std::fs::write(plugin_path(&dir), b"plugin-v2-longer").unwrap();

        let seen = installed_stamp(&dir).unwrap();
        assert_eq!(seen.fingerprint, fingerprint_bytes(b"plugin-v2-longer"));
        assert_ne!(seen.fingerprint, stamp.fingerprint);
        assert_eq!(seen.deployed, FileMark::of(&plugin_path(&dir)).unwrap());
        // Ordered by the installed file's own write time where copies keep it.
        assert_eq!(seen.built_ms, unstamped_built_ms(seen.deployed.mtime_ms));
        // Against OUR identical bytes that now reads as Current, not as the
        // stale stamp's verdict.
        let ours = stamp_of(&plugin_path(&dir), "ours").unwrap();
        assert_eq!(compare(Some(&seen), &ours), BridgeState::Current);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Same bytes, new write time (a touch, or a copy of an identical build):
    /// the stamp still describes the plugin, so it is kept and its mark is
    /// rewritten, and the next read is a plain trusted one again.
    #[test]
    fn a_touched_plugin_keeps_its_stamp_with_a_new_mark() {
        let dir = bundle("touched", b"plugin-v1");
        let mut stamp = deployed_stamp(&dir, 1234);
        stamp.deployed.mtime_ms += 1; // as if the file was written again since
        write_stamp(&dir, &stamp);

        let seen = installed_stamp(&dir).unwrap();
        assert_eq!(seen.built_ms, 1234);
        assert_eq!(seen.fingerprint, stamp.fingerprint);
        assert_eq!(seen.deployed, FileMark::of(&plugin_path(&dir)).unwrap());
        let on_file = read_stamp(&dir).unwrap();
        assert!(on_file.verified);
        assert_eq!(on_file.stamp, seen);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The older stamp shape (no `deployed`) must still load. Its
    /// bytes are verified once by hash and the live shape is written back.
    #[test]
    fn an_old_stamp_without_a_mark_loads_and_is_upgraded() {
        let dir = bundle("legacy", b"plugin-v1");
        let fp = fingerprint_bytes(b"plugin-v1");
        let old = format!(
            r#"{{"version":"0.1.1-dev","fingerprint":"{fp}","built_ms":1234,"source":"old app"}}"#
        );
        std::fs::write(stamp_path(&dir), old).unwrap();

        let migrated = read_stamp(&dir).unwrap();
        assert!(!migrated.verified, "a placeholder mark must not be trusted");

        let seen = installed_stamp(&dir).unwrap();
        assert_eq!(seen.built_ms, 1234);
        assert_eq!(seen.source, "old app");
        assert_eq!(seen.deployed, FileMark::of(&plugin_path(&dir)).unwrap());

        let text = std::fs::read_to_string(stamp_path(&dir)).unwrap();
        assert!(text.contains("\"deployed\""), "the live shape was not written back: {text}");
        assert!(read_stamp(&dir).unwrap().verified);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// An old stamp whose bytes no longer match is ignored, never upgraded:
    /// writing the real mark into it would make a wrong stamp trusted.
    #[test]
    fn an_old_stamp_for_other_bytes_is_ignored() {
        let dir = bundle("legacy-stale", b"plugin-v2");
        let old = r#"{"version":"0.1.1-dev","fingerprint":"9-0","built_ms":1234,"source":"old"}"#;
        std::fs::write(stamp_path(&dir), old).unwrap();

        let seen = installed_stamp(&dir).unwrap();
        assert_eq!(seen.fingerprint, fingerprint_bytes(b"plugin-v2"));
        assert_eq!(std::fs::read_to_string(stamp_path(&dir)).unwrap(), old);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn nothing_deployed_has_no_stamp_whatever_the_file_says() {
        let dir = bundle("none", b"x");
        write_stamp(&dir, &deployed_stamp(&dir, 1));
        std::fs::remove_file(plugin_path(&dir)).unwrap();
        assert_eq!(installed_stamp(&dir), None);
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The write goes through a temp file that does not outlive it.
    #[test]
    fn writing_a_stamp_leaves_no_temp_file() {
        let dir = bundle("atomic", b"x");
        write_stamp(&dir, &deployed_stamp(&dir, 1));
        write_stamp(&dir, &deployed_stamp(&dir, 2));
        let names: Vec<String> = std::fs::read_dir(plugin_path(&dir).parent().unwrap())
            .unwrap()
            .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
            .collect();
        assert_eq!(names.len(), 2, "{names:?}");
        assert_eq!(read_stamp(&dir).unwrap().stamp.built_ms, 2);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
