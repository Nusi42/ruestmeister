//! CLR-hosting injection payload.
//!
//! Injected into a running `Raid.exe`, this replaces what the BepInEx *doorstop*
//! (`winhttp.dll` + `doorstop_config.ini`) normally does at process startup — but
//! from our own folder, on demand, with no files sitting next to the game:
//!
//!  1. set the five `DOORSTOP_*` environment variables BepInEx reads
//!     (`EnvVars.LoadVars`), using the exact contract captured live from the
//!     real doorstop;
//!  2. host CoreCLR via the raw `coreclr.dll` API (`coreclr_initialize` +
//!     `coreclr_create_delegate`) with a TPA list built from `dotnet\` + `core\`
//!     — the install ships `coreclr.dll` but no `nethost`/`hostfxr`, so this is
//!     the same path Doorstop takes;
//!  3. `create_delegate` to `BepInEx.Unity.IL2CPP!Doorstop.Entrypoint.Start`
//!     (public static `void Start()`) and call it.
//!
//! `Start()` then runs BepInEx's full preloader + Il2CppInterop init + chainloader,
//! which loads our existing managed bridge plugin unchanged. Every step is logged
//! to `%TEMP%\ruestmeister-payload.log` so a live injection is diagnosable.
//!
//! All heavy work runs on a spawned thread — never under the loader lock in
//! `DllMain` (CoreCLR startup loads assemblies and spins threads, which would
//! deadlock there).

// `[lib] name = "ruestmeister_Payload"` in Cargo.toml is the SHIPPED DLL's file name
// — branded like every other artifact we install, not a Rust identifier anyone
// writes. Renaming it to satisfy the lint would rename the file the injector
// looks for, so the lint is the thing that gives way.
#![allow(non_snake_case)]

use std::ffi::{c_void, CString};
use std::fs::OpenOptions;
use std::io::Write;
use std::path::{Path, PathBuf};

const DLL_PROCESS_ATTACH: u32 = 1;

// ---- minimal Win32 FFI (avoid pulling a whole binding crate into the game) ----
type Handle = *mut c_void;
type Hmodule = *mut c_void;
type ThreadStart = extern "system" fn(*mut c_void) -> u32;

extern "system" {
    fn CreateThread(
        attrs: *mut c_void,
        stack: usize,
        start: ThreadStart,
        param: *mut c_void,
        flags: u32,
        thread_id: *mut u32,
    ) -> Handle;
    fn LoadLibraryW(name: *const u16) -> Hmodule;
    fn GetProcAddress(module: Hmodule, name: *const u8) -> *const c_void;
    fn SetEnvironmentVariableW(name: *const u16, value: *const u16) -> i32;
}

// ---- CoreCLR host API (coreclrhost.h); UTF-8 char* on all platforms) ----
type CoreclrInitialize = unsafe extern "C" fn(
    exe_path: *const i8,
    app_domain_name: *const i8,
    property_count: i32,
    property_keys: *const *const i8,
    property_values: *const *const i8,
    host_handle: *mut *mut c_void,
    domain_id: *mut u32,
) -> i32;

type CoreclrCreateDelegate = unsafe extern "C" fn(
    host_handle: *mut c_void,
    domain_id: u32,
    assembly_name: *const i8,
    type_name: *const i8,
    method_name: *const i8,
    delegate: *mut *mut c_void,
) -> i32;

/// `Doorstop.Entrypoint.Start()` — public static, `void`, no args.
type DoorstopStart = unsafe extern "system" fn();

#[no_mangle]
pub extern "system" fn DllMain(_module: *mut c_void, reason: u32, _reserved: *mut c_void) -> i32 {
    if reason == DLL_PROCESS_ATTACH {
        unsafe {
            // Hand off to a real thread; do nothing heavy under the loader lock.
            CreateThread(
                std::ptr::null_mut(),
                0,
                bootstrap_thread,
                std::ptr::null_mut(),
                0,
                std::ptr::null_mut(),
            );
        }
    }
    1
}

extern "system" fn bootstrap_thread(_: *mut c_void) -> u32 {
    match bootstrap() {
        Ok(()) => log("bootstrap: Start() returned"),
        Err(e) => log(&format!("bootstrap ERROR: {e}")),
    }
    0
}

/// Release builds write nothing: this DLL is injected into the user's game, and
/// a shipped build must not leave a trace file in their `%TEMP%`. Dev builds
/// keep the full trace — when an injection fails there is no other evidence,
/// since by definition the bridge never came up to report it.
fn log(msg: &str) {
    if !cfg!(debug_assertions) {
        let _ = msg;
        return;
    }
    let path = std::env::temp_dir().join("ruestmeister-payload.log");
    trim_log(&path);
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(f, "[pid {}] {msg}", std::process::id());
    }
}

/// The trace's ceiling. It is appended on every injection and nothing else
/// ever removes it, so it grew for good (64 KB).
const LOG_CAP: u64 = 64 * 1024;

/// Past [`LOG_CAP`], keep the newest half, cut at a line start — the last few
/// dozen injections stay readable, which is all a failed one ever needs.
fn trim_log(path: &Path) {
    let over = std::fs::metadata(path).is_ok_and(|m| m.len() > LOG_CAP);
    if !over {
        return;
    }
    let Ok(bytes) = std::fs::read(path) else {
        return;
    };
    let from = bytes.len().saturating_sub((LOG_CAP / 2) as usize);
    let start =
        bytes[from..].iter().position(|&b| b == b'\n').map_or(bytes.len(), |i| from + i + 1);
    let _ = std::fs::write(path, &bytes[start..]);
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// The game install's `build` folder. Read from `%TEMP%\ruestmeister-gamedir.txt`
/// (one line), falling back to the known default install path.
fn game_dir() -> PathBuf {
    let cfg = std::env::temp_dir().join("ruestmeister-gamedir.txt");
    if let Ok(s) = std::fs::read_to_string(&cfg) {
        let trimmed = s.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    // Fallback (the launcher normally writes the config file above): derive from
    // LOCALAPPDATA rather than hardcoding a user-specific path.
    let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
    PathBuf::from(local)
        .join("PlariumPlay")
        .join("StandAloneApps")
        .join("raid-shadow-legends")
        .join("build")
}

/// Our own BepInEx runtime bundle — `dotnet\` + `BepInEx\{core,interop,unity-libs,
/// plugins,config}` — living outside the game folder. Read from
/// `%TEMP%\ruestmeister-bepinexdir.txt`, falling back to the app data folder.
/// Hosting BepInEx from here is what makes the game-folder doorstop unnecessary.
fn bepinex_dir() -> PathBuf {
    let cfg = std::env::temp_dir().join("ruestmeister-bepinexdir.txt");
    if let Ok(s) = std::fs::read_to_string(&cfg) {
        let t = s.trim();
        if !t.is_empty() {
            return PathBuf::from(t);
        }
    }
    // No hardcoded absolute fallback: this DLL ships, so a developer's own
    // user folder must never be baked into it. With LOCALAPPDATA unset there is
    // no sane guess — bootstrap() then fails on the missing coreclr.dll and says
    // where it looked.
    let local = std::env::var("LOCALAPPDATA").unwrap_or_default();
    PathBuf::from(local).join("ruestmeister").join("bridge-runtime")
}

/// The bridge port the plugin should listen on, from
/// `%TEMP%\ruestmeister-port.txt` (written by the launcher from config).
fn bridge_port() -> Option<String> {
    let cfg = std::env::temp_dir().join("ruestmeister-port.txt");
    let s = std::fs::read_to_string(&cfg).ok()?;
    let t = s.trim();
    if t.is_empty() {
        None
    } else {
        Some(t.to_string())
    }
}

/// Directory holding our managed loader shim (`ruestmeister_Loader.dll`), read from
/// `%TEMP%\ruestmeister-loaderdir.txt`. When present, its assemblies are added to the
/// CoreCLR TPA and `RuestmeisterLoader.LateTrigger.TriggerLoad` is invoked after
/// `Start()` to fire the plugin load that late injection otherwise misses.
fn loader_dir() -> Option<PathBuf> {
    let cfg = std::env::temp_dir().join("ruestmeister-loaderdir.txt");
    let s = std::fs::read_to_string(&cfg).ok()?;
    let t = s.trim();
    if t.is_empty() {
        None
    } else {
        Some(PathBuf::from(t))
    }
}

/// All `*.dll` paths in `dir`, for the CoreCLR TPA list.
fn dlls_in(dir: &Path) -> Vec<String> {
    let mut out = Vec::new();
    if let Ok(rd) = std::fs::read_dir(dir) {
        for entry in rd.flatten() {
            let p = entry.path();
            if p.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("dll"))
                == Some(true)
            {
                out.push(p.to_string_lossy().into_owned());
            }
        }
    }
    out
}

fn bootstrap() -> Result<(), String> {
    log("bootstrap: start");

    // The BepInEx runtime lives in OUR bundle folder; only the game's own data
    // (GameAssembly, il2cpp metadata) is read from the install, via PROCESS_PATH.
    let bep = bepinex_dir();
    let game = game_dir();
    let dotnet = bep.join("dotnet");
    let core = bep.join("BepInEx").join("core");
    let invoke_dll = core.join("BepInEx.Unity.IL2CPP.dll");
    let process_path = game.join("Raid.exe");
    let coreclr = dotnet.join("coreclr.dll");

    if !coreclr.exists() {
        return Err(format!("coreclr.dll not found at {}", coreclr.display()));
    }
    if !invoke_dll.exists() {
        return Err(format!("entrypoint dll not found at {}", invoke_dll.display()));
    }
    log(&format!("bepinex bundle: {}", bep.display()));
    log(&format!("game install: {}", game.display()));
    let loader = loader_dir();
    if let Some(ref d) = loader {
        log(&format!("loader dir: {}", d.display()));
    }

    // 1) Doorstop env-var contract (exact names from EnvVars.LoadVars, values
    //    captured live from the real doorstop).
    let search_dirs = format!("{};{}", dotnet.display(), core.display());
    let set_env = |k: &str, v: &str| unsafe {
        SetEnvironmentVariableW(wide(k).as_ptr(), wide(v).as_ptr());
    };
    set_env("DOORSTOP_INITIALIZED", "TRUE");
    set_env("DOORSTOP_INVOKE_DLL_PATH", &invoke_dll.to_string_lossy());
    set_env("DOORSTOP_MANAGED_FOLDER_DIR", &dotnet.to_string_lossy());
    set_env("DOORSTOP_PROCESS_PATH", &process_path.to_string_lossy());
    set_env("DOORSTOP_DLL_SEARCH_DIRS", &search_dirs);
    // Bridge port from config (the launcher writes it); the plugin reads it.
    if let Some(port) = bridge_port() {
        set_env("RUESTMEISTER_BRIDGE_PORT", &port);
    }
    log("env vars set");

    // 2) Load coreclr.dll and resolve the host API.
    let coreclr_mod = unsafe { LoadLibraryW(wide(&coreclr.to_string_lossy()).as_ptr()) };
    if coreclr_mod.is_null() {
        return Err("LoadLibraryW(coreclr.dll) failed".into());
    }
    let init: CoreclrInitialize = unsafe {
        let p = GetProcAddress(coreclr_mod, c"coreclr_initialize".as_ptr().cast());
        if p.is_null() {
            return Err("coreclr_initialize not exported".into());
        }
        std::mem::transmute(p)
    };
    let create_delegate: CoreclrCreateDelegate = unsafe {
        let p = GetProcAddress(coreclr_mod, c"coreclr_create_delegate".as_ptr().cast());
        if p.is_null() {
            return Err("coreclr_create_delegate not exported".into());
        }
        std::mem::transmute(p)
    };
    log("coreclr host API resolved");

    // 3) TPA list = every dll in dotnet\ + core\ (+ our loader dir, if any).
    let mut tpa_entries = dlls_in(&dotnet);
    tpa_entries.extend(dlls_in(&core));
    if let Some(ref d) = loader {
        // The loader dir is for the SHIM, never the plugin. The app points it
        // at its own resources folder, which also carries a copy of the
        // plugin DLL for deployment — and a TPA entry wins assembly
        // resolution by simple name over BepInEx's `plugins\` file, so the
        // game silently ran the app's STALE copy after every rebuild that
        // only touched the bundle (a freshly injected hook
        // answered "unknown endpoint" while the bundle held it).
        tpa_entries.extend(
            dlls_in(d)
                .into_iter()
                .filter(|p| !p.to_lowercase().ends_with("ruestmeister_gamebridge.dll")),
        );
    }
    let tpa = tpa_entries.join(";");
    log(&format!("TPA entries: {}", tpa_entries.len()));

    // App paths cover the loader dir too so its assemblies resolve.
    let app_paths = match &loader {
        Some(d) => format!("{};{}", search_dirs, d.display()),
        None => search_dirs.clone(),
    };

    // Build property key/value C-string arrays.
    let cstr = |s: &str| CString::new(s).map_err(|_| "interior NUL in property".to_string());
    let keys_s = [
        "TRUSTED_PLATFORM_ASSEMBLIES",
        "APP_PATHS",
        "APP_NI_PATHS",
        "NATIVE_DLL_SEARCH_DIRECTORIES",
        "PLATFORM_RESOURCE_ROOTS",
    ];
    let vals_s = [
        tpa.as_str(),
        app_paths.as_str(),
        app_paths.as_str(),
        app_paths.as_str(),
        app_paths.as_str(),
    ];
    let keys_c: Vec<CString> = keys_s.iter().map(|s| cstr(s)).collect::<Result<_, _>>()?;
    let vals_c: Vec<CString> = vals_s.iter().map(|s| cstr(s)).collect::<Result<_, _>>()?;
    let key_ptrs: Vec<*const i8> = keys_c.iter().map(|c| c.as_ptr()).collect();
    let val_ptrs: Vec<*const i8> = vals_c.iter().map(|c| c.as_ptr()).collect();

    let exe_c = cstr(&process_path.to_string_lossy())?;
    let domain_name_c = cstr("ruestmeister-payload")?;

    // 4) coreclr_initialize.
    let mut host: *mut c_void = std::ptr::null_mut();
    let mut domain_id: u32 = 0;
    let hr = unsafe {
        init(
            exe_c.as_ptr(),
            domain_name_c.as_ptr(),
            key_ptrs.len() as i32,
            key_ptrs.as_ptr(),
            val_ptrs.as_ptr(),
            &mut host,
            &mut domain_id,
        )
    };
    if hr != 0 {
        return Err(format!("coreclr_initialize failed hr=0x{hr:08x}"));
    }
    log(&format!("coreclr_initialize ok, domain_id={domain_id}"));

    // 5) create_delegate to Doorstop.Entrypoint.Start and call it.
    let asm_c = cstr("BepInEx.Unity.IL2CPP")?;
    let type_c = cstr("Doorstop.Entrypoint")?;
    let method_c = cstr("Start")?;
    let mut start_ptr: *mut c_void = std::ptr::null_mut();
    let hr = unsafe {
        create_delegate(
            host,
            domain_id,
            asm_c.as_ptr(),
            type_c.as_ptr(),
            method_c.as_ptr(),
            &mut start_ptr,
        )
    };
    if hr != 0 {
        return Err(format!("create_delegate(Start) failed hr=0x{hr:08x}"));
    }
    if start_ptr.is_null() {
        return Err("create_delegate returned null delegate".into());
    }
    log("delegate created; invoking Doorstop.Entrypoint.Start()");

    let start: DoorstopStart = unsafe { std::mem::transmute(start_ptr) };
    unsafe { start() };
    log("Start() returned");

    // 6) On late injection, BepInEx's plugin-load trigger (a one-shot detour that
    //    fires on the first Internal_ActiveSceneChanged) has already been missed.
    //    Our loader shim installs a fresh one-shot trigger that fires on the next
    //    main-thread invoke and calls IL2CPPChainloader.Instance.Execute().
    if loader.is_some() {
        // Assembly name (the DLL) and type name (its namespace) differ: the file
        // is branded, the C# namespace is not.
        let asm_c = cstr("ruestmeister_Loader")?;
        let type_c = cstr("RuestmeisterLoader.LateTrigger")?;
        let method_c = cstr("TriggerLoad")?;
        let mut trigger_ptr: *mut c_void = std::ptr::null_mut();
        let hr = unsafe {
            create_delegate(
                host,
                domain_id,
                asm_c.as_ptr(),
                type_c.as_ptr(),
                method_c.as_ptr(),
                &mut trigger_ptr,
            )
        };
        if hr != 0 || trigger_ptr.is_null() {
            return Err(format!("create_delegate(TriggerLoad) failed hr=0x{hr:08x}"));
        }
        log("invoking RuestmeisterLoader.LateTrigger.TriggerLoad()");
        let trigger: DoorstopStart = unsafe { std::mem::transmute(trigger_ptr) };
        unsafe { trigger() };
        log("TriggerLoad() returned");
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_trace_keeps_its_newest_half_from_a_line_start() {
        let path =
            std::env::temp_dir().join(format!("ruestmeister-trim-test-{}.log", std::process::id()));
        let lines: String = (0..4000).map(|i| format!("[pid 1] line {i}\n")).collect();
        std::fs::write(&path, &lines).unwrap();
        trim_log(&path);
        let kept = std::fs::read_to_string(&path).unwrap();
        let _ = std::fs::remove_file(&path);
        assert!(kept.len() as u64 <= LOG_CAP / 2, "trimmed to about half the cap");
        assert!(kept.starts_with("[pid 1] line "), "starts on a whole line");
        assert!(kept.ends_with("line 3999\n"), "the newest line is kept");
    }

    #[test]
    fn a_trace_under_the_cap_is_left_alone() {
        let path = std::env::temp_dir()
            .join(format!("ruestmeister-trim-small-{}.log", std::process::id()));
        std::fs::write(&path, "[pid 1] short\n").unwrap();
        trim_log(&path);
        let kept = std::fs::read_to_string(&path).unwrap();
        let _ = std::fs::remove_file(&path);
        assert_eq!(kept, "[pid 1] short\n");
    }
}
