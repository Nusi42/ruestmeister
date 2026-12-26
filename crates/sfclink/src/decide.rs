//! The decision library: SFC's own keep/sell answer, as a shipped artifact.
//!
//! SFC builds `sfc_engine.dll` and we LOAD it. That is the whole point of the
//! arrangement: the normalization rules that decide whether a threshold
//! matches live in SFC's repo, where SFC can test them, instead of being
//! re-implemented here where SFC cannot. We own the call and nothing else.
//!
//! ## Why the `.sfc` document and not a compiled `.hsf`
//!
//! A `.hsf` is the FLATTENED ruleset SFC exports, and flattening is lossy in
//! one way that spends gear: `cleanHsfForExport` strips the
//! `__source: "safeguards"` marker, so it cannot express that a rule would
//! have sold a piece and a safeguard re-kept it. Measured against the real
//! `lategame.sfc` preset and a captured vault, 4 of 34 pieces (12%) are
//! rescued that way, out of 598 safeguard rules in a 35,505-rule merged set.
//! On a `.hsf` every one of them reads as SELL.
//!
//! Judging the `.sfc` RECIPE DOCUMENT keeps the marker in memory, so the
//! third state is answerable — which is why the app announces
//! `SfcFileAsSellfile` and takes no `.hsf` at all.
//!
//! ## Threading
//!
//! `sfc_decide` is documented thread-safe (the engine state and the safeguard
//! placeholder store are both thread-locals), but one call takes hundreds of
//! milliseconds on a real vault — it is CPU-bound, not IO. Callers run it
//! inside `spawn_blocking`; nothing here spawns for them, because a blocking
//! pool is the caller's to choose.

use std::ffi::{c_char, CStr, CString};
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

/// The JSON contract version this code was written against.
///
/// `sfc_version()` reports the library's own; a mismatch means the shapes
/// below may be read wrong, so it fails LOUDLY at load rather than
/// misparsing a verdict and selling the wrong gear.
const EXPECTED_SCHEMA: i64 = 1;

/// The library's file name, per platform. Only Windows ships today; the
/// others are here so a non-Windows dev tree fails with "not found" rather
/// than looking for a `.dll` that could never exist.
#[cfg(target_os = "windows")]
pub const LIB_FILE: &str = "sfc_engine.dll";
#[cfg(target_os = "macos")]
pub const LIB_FILE: &str = "libsfc_engine.dylib";
#[cfg(all(unix, not(target_os = "macos")))]
pub const LIB_FILE: &str = "libsfc_engine.so";

#[derive(Debug, thiserror::Error)]
pub enum DecideError {
    #[error("the decision library is not installed")]
    NotInstalled,
    #[error("could not load {path}: {reason}")]
    Load { path: String, reason: String },
    /// The library loaded but speaks a different JSON contract. Deliberately
    /// fatal: reading a verdict under the wrong schema is how gear gets sold
    /// by accident.
    #[error("decision library schema {found} is not the expected {EXPECTED_SCHEMA} (library version {version})")]
    Schema { found: i64, version: String },
    #[error("decision library failed: {0}")]
    Failed(String),
}

// ---- the C ABI ----

type DecideFn = unsafe extern "C" fn(*const c_char) -> *mut c_char;
type VersionFn = unsafe extern "C" fn() -> *mut c_char;
type FreeFn = unsafe extern "C" fn(*mut c_char);

/// A loaded decision library.
///
/// The module is never freed: it is loaded once for the app's lifetime and
/// the function pointers below borrow from it, so unloading would dangle
/// them. That is also why this holds no `HMODULE` — there is nothing to do
/// with it.
pub struct DecisionLib {
    decide: DecideFn,
    free: FreeFn,
    /// The library's own crate version, for logs and the UI.
    pub version: String,
}

// The three entry points are documented thread-safe and hold no shared
// mutable state, so a shared reference may cross threads.
unsafe impl Send for DecisionLib {}
unsafe impl Sync for DecisionLib {}

#[cfg(target_os = "windows")]
fn load_module(path: &Path) -> Result<windows::Win32::Foundation::HMODULE, String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::System::LibraryLoader::LoadLibraryW;

    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
    // SAFETY: `wide` is a NUL-terminated UTF-16 path that outlives the call.
    unsafe { LoadLibraryW(PCWSTR(wide.as_ptr())) }.map_err(|e| e.to_string())
}

#[cfg(target_os = "windows")]
fn symbol(module: windows::Win32::Foundation::HMODULE, name: &str) -> Result<*const (), String> {
    use windows::core::PCSTR;
    use windows::Win32::System::LibraryLoader::GetProcAddress;

    let c_name = CString::new(name).map_err(|e| e.to_string())?;
    // SAFETY: `c_name` is NUL-terminated and outlives the call; `module` came
    // from a successful LoadLibraryW above.
    let addr = unsafe { GetProcAddress(module, PCSTR(c_name.as_ptr().cast())) };
    addr.map(|f| f as *const ()).ok_or_else(|| format!("export `{name}` is missing"))
}

impl DecisionLib {
    /// Loads the library at `path` and checks its JSON contract version.
    pub fn load(path: &Path) -> Result<Self, DecideError> {
        if !path.exists() {
            return Err(DecideError::NotInstalled);
        }
        Self::load_inner(path)
            .map_err(|reason| DecideError::Load { path: path.display().to_string(), reason })?
            .check_schema()
    }

    #[cfg(target_os = "windows")]
    fn load_inner(path: &Path) -> Result<Self, String> {
        let module = load_module(path)?;
        let decide = symbol(module, "sfc_decide")?;
        let version = symbol(module, "sfc_version")?;
        let free = symbol(module, "sfc_free")?;
        // SAFETY: each address is a resolved export of the library just
        // loaded, and the signatures match `sfc_decide.h` — the header SFC
        // ships alongside the artifact, checked against `EXPECTED_SCHEMA`
        // immediately after this returns.
        let (decide, version, free): (DecideFn, VersionFn, FreeFn) = unsafe {
            (
                std::mem::transmute::<*const (), DecideFn>(decide),
                std::mem::transmute::<*const (), VersionFn>(version),
                std::mem::transmute::<*const (), FreeFn>(free),
            )
        };
        // SAFETY: `version` takes no arguments and returns an owned C string,
        // released below by the library's own allocator.
        let raw = unsafe { version() };
        let reported = take_string(raw, free).ok_or("sfc_version returned nothing")?;
        Ok(Self { decide, free, version: reported })
    }

    #[cfg(not(target_os = "windows"))]
    fn load_inner(_path: &Path) -> Result<Self, String> {
        Err("the decision library is only built for Windows today".into())
    }

    /// Rejects a library whose JSON contract is not the one this code reads.
    fn check_schema(self) -> Result<Self, DecideError> {
        #[derive(serde::Deserialize)]
        struct Reported {
            #[serde(rename = "crate")]
            krate: String,
            schema: i64,
        }
        let parsed: Reported =
            serde_json::from_str(&self.version).map_err(|e| DecideError::Load {
                path: LIB_FILE.into(),
                reason: format!("sfc_version was not readable: {e}"),
            })?;
        if parsed.schema != EXPECTED_SCHEMA {
            return Err(DecideError::Schema { found: parsed.schema, version: parsed.krate });
        }
        Ok(Self { version: parsed.krate, ..self })
    }

    /// Decides every piece in `input`, which is the library's own request
    /// envelope (`{ sfc, artifacts, champions, … }`).
    ///
    /// CPU-bound and slow enough to matter (~650 ms on a real vault) — call
    /// it inside `spawn_blocking`.
    pub fn decide(&self, input: &str) -> Result<DecideOutput, DecideError> {
        let c_input = CString::new(input).map_err(|e| DecideError::Failed(e.to_string()))?;
        // SAFETY: `c_input` is NUL-terminated and outlives the call; the
        // library copies what it needs and hands back an owned string, which
        // `take_string` releases through the library's own `sfc_free`.
        let raw = unsafe { (self.decide)(c_input.as_ptr()) };
        // Documented never to return null; a null therefore means the library
        // is not the one we think it is, which is worth saying plainly.
        let out = take_string(raw, self.free)
            .ok_or_else(|| DecideError::Failed("the library returned nothing".into()))?;
        // Errors ride in the payload rather than in a return code.
        if let Ok(err) = serde_json::from_str::<ErrorEnvelope>(&out) {
            return Err(DecideError::Failed(err.error));
        }
        serde_json::from_str(&out).map_err(|e| DecideError::Failed(e.to_string()))
    }
}

/// Takes ownership of a string the library allocated, releasing it with the
/// library's own `sfc_free` — never with our allocator, which may differ.
fn take_string(ptr: *mut c_char, free: FreeFn) -> Option<String> {
    if ptr.is_null() {
        return None;
    }
    // SAFETY: a non-null pointer from `sfc_decide` / `sfc_version` is a
    // NUL-terminated UTF-8 string owned by the library. It is copied out
    // before being handed back to the library's deallocator.
    let owned = unsafe { CStr::from_ptr(ptr) }.to_string_lossy().into_owned();
    // SAFETY: the pointer came from the library and is released exactly once.
    unsafe { free(ptr) };
    Some(owned)
}

/// The failure envelope; the library uses it in place of a null return.
#[derive(serde::Deserialize)]
struct ErrorEnvelope {
    error: String,
}

// ---- the decision wire shapes (mirroring `sfc_decide.h`) ----

/// One piece's decision.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DecidedPiece {
    pub artifact_id: i64,
    pub keep: bool,
    /// Whether any rule covered the piece. An unmatched piece is KEPT — never
    /// sell what the sellfile did not call out — but kept by DEFAULT, which
    /// the screen tells apart from a decision.
    pub matched: bool,
    #[serde(default)]
    pub rule_name: Option<String>,
    /// Kept, and a safeguard decided it (`verdicts::PieceVerdict::safeguarded`
    /// says when). The state a compiled `.hsf` cannot express, and the reason
    /// this app asks SFC for the recipe document instead.
    #[serde(default)]
    pub safeguarded: bool,
}

/// What one `decide` call answers.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DecideOutput {
    #[serde(default)]
    pub verdicts: Vec<DecidedPiece>,
    /// Empty unless the request asked (`improvementChances`).
    #[serde(default)]
    pub improvement_chances: Vec<ChancePiece>,
}

/// One piece's keep chance, in percent: how likely a safeguard rule keeps
/// it once it reaches +16 (the best of the rules that cover it).
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChancePiece {
    pub artifact_id: i64,
    pub chance_percent: f64,
    /// False for a piece no safeguard rule covers (or none it can still
    /// meet by +16). The library still lists it, with 0 — a "0%" that means
    /// "no figure", so the reader drops it.
    #[serde(default)]
    pub has_matching_safeguard: bool,
}

/// Where the library lives: the bundled copy, else a dev tree's build.
///
/// Mirrors `sfc_html_path`'s shape deliberately — the creator and the
/// decision library are the same kind of thing (an artifact SFC builds that
/// we ship), so they are found the same way, STAND-IN INCLUDED.
///
/// A dev tree carries an EMPTY `sfc_engine.dll` at the bundled path, because
/// cargo will not build unless the resource exists
/// (`scripts/dev-bridge.ps1`). Treating "it exists" as "it is usable" made
/// that stand-in SHADOW the real build a developer had made in the
/// submodule: the app then announced no capability, SFC kept sending a
/// `.hsf`, and the upload failed outright. Zero
/// bytes is the marker — the creator's HTML uses a comment for the same job,
/// and a library cannot carry one.
///
/// `repo_root` is `None` in a release build, which knows no checkout: the
/// path it was compiled in would name the build machine (docs/releasing.md,
/// "No build-machine paths").
pub fn lib_path(bundled: Option<PathBuf>, repo_root: Option<&Path>) -> Option<PathBuf> {
    let usable = |p: &Path| std::fs::metadata(p).is_ok_and(|m| m.len() > 0);
    let bundled = bundled.filter(|p| usable(p));
    let dev = repo_root.map(|r| {
        r.join("SellfileCreator/wasm/target/x86_64-pc-windows-msvc/release").join(LIB_FILE)
    });
    bundled.or_else(|| dev.filter(|d| usable(d)))
}

/// The process-wide library, loaded at most once.
static LIB: OnceLock<Result<DecisionLib, String>> = OnceLock::new();

/// Loads the library once and keeps it for the process lifetime.
///
/// The outcome — success or the reason it failed — is cached either way: a
/// missing library is a permanent state of the installation, not something
/// worth retrying on every upload, and re-reporting the same reason keeps the
/// UI's message stable.
pub fn shared(path: &Path) -> Result<&'static DecisionLib, String> {
    LIB.get_or_init(|| {
        DecisionLib::load(path)
            .inspect(|lib| {
                log::info!("SFC decision library {} loaded from {}", lib.version, path.display())
            })
            .inspect_err(|e| log::warn!("SFC decision library unavailable: {e}"))
            .map_err(|e| e.to_string())
    })
    .as_ref()
    .map_err(Clone::clone)
}

#[cfg(test)]
mod tests {
    use super::*;

    // The chances ride beside the verdicts in the documented shape, and are
    // simply absent when the request did not ask.
    #[test]
    fn improvement_chances_parse_and_default_to_empty() {
        let asked: DecideOutput = serde_json::from_str(
            r#"{"verdicts":[],"improvementChances":[{"artifactId":7,"chancePercent":72.4,"hasMatchingSafeguard":true},{"artifactId":8,"chancePercent":0,"hasMatchingSafeguard":false}]}"#,
        )
        .expect("documented shape");
        assert_eq!(asked.improvement_chances.len(), 2);
        assert_eq!(asked.improvement_chances[0].artifact_id, 7);
        assert!(asked.improvement_chances[0].has_matching_safeguard);
        assert!(!asked.improvement_chances[1].has_matching_safeguard);
        assert!((asked.improvement_chances[0].chance_percent - 72.4).abs() < 1e-9);
        let plain: DecideOutput = serde_json::from_str(r#"{"verdicts":[]}"#).expect("no chances");
        assert!(plain.improvement_chances.is_empty());
    }

    // A missing file is "not installed" rather than a load failure — the
    // normal state of a dev tree that never built the library, and the UI
    // says so instead of showing a path error.
    #[test]
    fn a_missing_library_reads_as_not_installed() {
        match DecisionLib::load(Path::new("no/such/sfc_engine.dll")) {
            Err(DecideError::NotInstalled) => {}
            Err(other) => panic!("expected NotInstalled, got {other:?}"),
            Ok(_) => panic!("a path that does not exist must not load"),
        }
    }

    // The bundled copy wins when it is REAL, so a release never falls back to
    // whatever a dev tree happens to have built.
    #[test]
    fn a_bundled_library_is_preferred_over_a_dev_build() {
        let dir = std::env::temp_dir().join("ruestmeister-decide-test");
        std::fs::create_dir_all(&dir).expect("temp dir");
        let bundled = dir.join(LIB_FILE);
        std::fs::write(&bundled, b"x").expect("write");
        let found = lib_path(Some(bundled.clone()), None);
        assert_eq!(found.as_deref(), Some(bundled.as_path()));
        std::fs::remove_file(&bundled).ok();
    }

    // The dev stand-in is an EMPTY file (scripts/dev-bridge.ps1 stages one so
    // cargo has the resource it requires). It is found like any other, then
    // fails to LOAD — which must read as "unavailable" rather than panicking
    // or being mistaken for a working library.
    #[test]
    fn an_empty_stand_in_fails_to_load_rather_than_pretending() {
        let dir = std::env::temp_dir().join("ruestmeister-decide-standin");
        std::fs::create_dir_all(&dir).expect("temp dir");
        let stand_in = dir.join(LIB_FILE);
        std::fs::write(&stand_in, b"").expect("write");
        match DecisionLib::load(&stand_in) {
            Err(DecideError::Load { .. }) => {}
            Err(other) => panic!("expected a load failure, got {other:?}"),
            Ok(_) => panic!("an empty file must never load as a library"),
        }
        std::fs::remove_file(&stand_in).ok();
    }

    // THE dev-tree bug: the empty stand-in staged at
    // the bundled path must not SHADOW a real library built in the submodule.
    // It did, so the app announced no capability, SFC kept sending a `.hsf`,
    // and every push failed with "unknown method".
    #[test]
    fn the_empty_stand_in_does_not_shadow_a_real_dev_build() {
        let dir = std::env::temp_dir().join("ruestmeister-decide-shadow");
        let dev_dir = dir.join("SellfileCreator/wasm/target/x86_64-pc-windows-msvc/release");
        std::fs::create_dir_all(&dev_dir).expect("temp dirs");
        let stand_in = dir.join(LIB_FILE);
        std::fs::write(&stand_in, b"").expect("the 0-byte stand-in");
        let real = dev_dir.join(LIB_FILE);
        std::fs::write(&real, b"MZ").expect("a non-empty dev build");

        assert_eq!(
            lib_path(Some(stand_in.clone()), Some(&dir)).as_deref(),
            Some(real.as_path()),
            "an empty bundled file is a stand-in, not a library"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    // A bundled path that does not exist must not be returned — the release
    // check and the dev fallback both depend on "exists" meaning usable.
    #[test]
    fn a_bundled_path_that_is_absent_falls_through() {
        let missing = Path::new("no/such/dir").join(LIB_FILE);
        assert_eq!(lib_path(Some(missing), None), None);
    }
}
