//! Add-ons: signed files that join the app at its start (`docs/modules.md`).
//!
//! `%LOCALAPPDATA%\ruestmeister\modules\<name>.rmmod` is text:
//!
//! ```text
//! //sig <signature, as `tauri signer sign` writes it>
//! //module {"name":"…","version":"1.0.0","api":1}
//! <an ES module whose default export takes the app's parts>
//! ```
//!
//! The signature covers everything after its own line and must be the
//! project's: nothing else in the folder is ever run. A file made for another
//! `MODULE_API` is handed over without its code.

use std::path::Path;

use appconfig::MODULE_API;
use base64::Engine;
use minisign_verify::{PublicKey, Signature};
use serde::{Deserialize, Serialize};
use tauri::Manager;

/// The public half of the key add-ons are signed with.
const KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDgxMDA2NzA0RTJDNTA1NTQKUldSVUJjWGlCR2NBZ1pzUUIwYmZlYnpWVVFDZk1uM3BFc0htbzRFWVV0N0dPTlorWHI0MkNyckUK";
const EXTENSION: &str = "rmmod";

#[derive(Debug, Deserialize)]
struct Header {
    name: String,
    version: String,
    api: u32,
}

#[derive(Debug, PartialEq, Serialize)]
pub struct ModuleFile {
    name: String,
    version: String,
    /// The code to run; null where it was made for another app version.
    code: Option<String>,
}

/// The file's header and what the signature covers. `None`: not signed with
/// `key`, or no header.
fn opened<'a>(text: &'a str, key: &str) -> Option<(Header, &'a str)> {
    let plain = |s: &str| {
        let bytes = base64::engine::general_purpose::STANDARD.decode(s.trim()).ok()?;
        String::from_utf8(bytes).ok()
    };
    let (sig, signed) = text.strip_prefix("//sig ")?.split_once('\n')?;
    let key = PublicKey::decode(&plain(key)?).ok()?;
    let sig = Signature::decode(&plain(sig)?).ok()?;
    key.verify(signed.as_bytes(), &sig, false).ok()?;
    let header = signed.lines().next()?.strip_prefix("//module ")?;
    Some((serde_json::from_str(header).ok()?, signed))
}

/// `1.10.0` above `1.9.0`; a part that is no number counts 0.
fn order(version: &str) -> Vec<u32> {
    version.split('.').map(|p| p.parse().unwrap_or(0)).collect()
}

/// The add-ons in `dir`, by name. A name found twice (a download saved beside
/// the old file) counts once: one that fits this app, then the newest.
fn read(dir: &Path, key: &str, api: u32) -> Vec<ModuleFile> {
    let mut found: Vec<ModuleFile> = Vec::new();
    for entry in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        let path = entry.path();
        if path.extension().is_none_or(|e| e != EXTENSION) {
            continue;
        }
        let shown = entry.file_name().to_string_lossy().into_owned();
        let text = match std::fs::read_to_string(&path) {
            Ok(text) => text,
            Err(e) => {
                log::warn!("add-on {shown}: not read: {e}");
                continue;
            }
        };
        let Some((head, signed)) = opened(&text, key).map(|(h, s)| (h, s.to_owned())) else {
            log::warn!("add-on {shown}: not signed by the project, not loaded");
            continue;
        };
        if head.api != api {
            log::warn!("add-on {shown}: made for interface {}, this app has {api}", head.api);
        }
        let fits = head.api == api;
        found.push(ModuleFile {
            name: head.name,
            version: head.version,
            code: fits.then_some(signed),
        });
    }
    found.sort_by(|a, b| {
        a.name
            .cmp(&b.name)
            .then(b.code.is_some().cmp(&a.code.is_some()))
            .then(order(&b.version).cmp(&order(&a.version)))
    });
    found.dedup_by(|next, kept| next.name == kept.name);
    found
}

/// The add-ons on this PC, their signatures checked.
#[tauri::command(async)]
pub fn module_files(app: tauri::AppHandle) -> Vec<ModuleFile> {
    match app.path().app_local_data_dir() {
        Ok(dir) => read(&dir.join("modules"), KEY, MODULE_API),
        Err(_) => Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    // Signed by `tauri signer sign` with a throwaway key.
    const TEST_KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDMzQ0M5MjVGNDNEQkJCQzQKUldURXU5dERYNUxNTTRSR2pjcGwraDJxb2NqenY5UDlGRVFCcUUySHJxOS9LbnJadk0vU3c5QjkK";
    const SIG: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVURXU5dERYNUxNTTBVWHhnTklIbjBURG9WUnJqcmNzNDVZT3pyK0tQWW5ZVHU2d2x1Ris0Wi8wNXRHeWFwSVBjYWlDY0cwTlVnK0ZQTlNLUlF1ZDhYUC9sNFpoQ3pwNGdvPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4MzA2MTQyCWZpbGU6ZGVtby5qcwpqRmpXZU9ZNUEvNE1TUnBXemo3ZGN4QTlUK2dKQjBjSzM4dFF6VkdPVVdrYmhyVmlIeGN2U3dKMitNdEg0b2gvUVpEVVY1SFBvWXZEeVVvZmRDeVlBQT09Cg==";
    const BODY: &str =
        "//module {\"name\":\"demo\",\"version\":\"1.2.0\",\"api\":7}\nexport default () => {};\n";

    fn file() -> String {
        format!("//sig {SIG}\n{BODY}")
    }

    fn in_folder(files: &[(&str, &str)], key: &str, api: u32) -> Vec<ModuleFile> {
        static NEXT: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let n = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!("rm-modules-{}-{n}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for (name, text) in files {
            std::fs::write(dir.join(name), text).unwrap();
        }
        let got = read(&dir, key, api);
        let _ = std::fs::remove_dir_all(&dir);
        got
    }

    #[test]
    fn a_signed_file_is_handed_over() {
        let got = in_folder(&[("demo.rmmod", &file())], TEST_KEY, 7);
        assert_eq!(got.len(), 1);
        assert_eq!((got[0].name.as_str(), got[0].version.as_str()), ("demo", "1.2.0"));
        assert_eq!(got[0].code.as_deref(), Some(BODY));
    }

    #[test]
    fn a_file_for_another_interface_is_named_but_not_handed_over() {
        let got = in_folder(&[("demo.rmmod", &file())], TEST_KEY, 8);
        assert_eq!(got.len(), 1);
        assert_eq!(got[0].code, None);
    }

    #[test]
    fn nothing_else_in_the_folder_is_read() {
        let changed = file().replace("=> {}", "=> 1");
        let bare = BODY.to_owned();
        let all = [("a.rmmod", changed.as_str()), ("b.rmmod", &bare), ("c.js", &file())];
        assert_eq!(in_folder(&all, TEST_KEY, 7), []);
        assert_eq!(in_folder(&[("demo.rmmod", &file())], KEY, 7), [], "another key's");
        assert_eq!(read(Path::new("no such folder"), TEST_KEY, 7), []);
    }

    #[test]
    fn a_file_saved_twice_counts_once() {
        let twice = [("demo.rmmod", file()), ("demo (1).rmmod", file())];
        let twice: Vec<_> = twice.iter().map(|(n, t)| (*n, t.as_str())).collect();
        assert_eq!(in_folder(&twice, TEST_KEY, 7).len(), 1);
        assert!(order("1.10.0") > order("1.9.0"));
    }
}
