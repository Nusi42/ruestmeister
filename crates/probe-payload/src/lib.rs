//! Minimal proof-of-injection payload / environment probe.
//!
//! Loaded into a process (an injected `Raid.exe`), it records one line to a
//! marker file so we can confirm the runtime-injection route works — and dumps
//! the loader-relevant environment variables the real Doorstop set, so the
//! CLR-hosting payload can replicate that contract exactly instead of guessing.
//! Keep the `DllMain` body tiny — running under the loader lock, it only
//! appends to a file.

use std::ffi::c_void;

const DLL_PROCESS_ATTACH: u32 = 1;

#[no_mangle]
pub extern "system" fn DllMain(_module: *mut c_void, reason: u32, _reserved: *mut c_void) -> i32 {
    if reason == DLL_PROCESS_ATTACH {
        record_load();
    }
    1 // TRUE — keep the DLL loaded
}

fn record_load() {
    use std::io::Write;
    let path = std::env::temp_dir().join("ruestmeister-inject-proof.txt");
    let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(path) else {
        return;
    };
    let _ = writeln!(file, "ruestmeister probe-payload loaded into pid {}", std::process::id());

    // Dump the loader contract the real Doorstop established in this process,
    // so the CLR-host payload can reproduce it verbatim.
    let _ = writeln!(file, "--- loader env (ground truth from live doorstop) ---");
    let mut vars: Vec<(String, String)> = std::env::vars()
        .filter(|(k, _)| {
            let u = k.to_ascii_uppercase();
            u.starts_with("DOORSTOP")
                || u.starts_with("BEPINEX")
                || u.starts_with("IL2CPP")
                || u.starts_with("CORECLR")
                || u.starts_with("DOTNET")
        })
        .collect();
    vars.sort();
    for (k, v) in vars {
        let _ = writeln!(file, "{k}={v}");
    }
    let _ = writeln!(file, "--- end loader env ---");
}
