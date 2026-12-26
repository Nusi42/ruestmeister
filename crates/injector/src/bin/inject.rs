//! CLI to inject a DLL into a running process — used to validate the
//! runtime-injection route.
//!
//! Usage: inject <process.exe> <path-to-dll>

use std::path::PathBuf;

fn main() {
    let mut args = std::env::args().skip(1);
    let process = args.next().unwrap_or_else(|| "Raid.exe".to_string());
    let dll = match args.next() {
        Some(p) => PathBuf::from(p),
        None => {
            eprintln!("usage: inject <process.exe> <path-to-dll>");
            std::process::exit(2);
        }
    };

    match injector::inject_into_process(&process, &dll) {
        Ok(()) => println!("injected {} into {process}", dll.display()),
        Err(e) => {
            eprintln!("inject failed: {e}");
            std::process::exit(1);
        }
    }
}
