//! What the bridge asks of a caller.
//!
//! It listens on this PC's own port, which every web page a browser shows can
//! send requests to. So each request carries a secret only this Windows user
//! can read: a random value in `%LOCALAPPDATA%\ruestmeister\bridge.key`, made
//! once by the app ([`ensure`]) and read by the plugin (`BridgeKey.cs`), this
//! client and the scripts (`scripts/bridge-port.mjs`).

use std::path::{Path, PathBuf};

/// As `shared/app-consts.json` spells them for the plugin and the scripts
/// (`BRIDGE_KEY_FILE`, `BRIDGE_KEY_HEADER`; held equal by a test in appconfig).
pub const FILE: &str = "bridge.key";
pub const HEADER: &str = "X-Ruestmeister-Key";

const BYTES: usize = 32;

fn path() -> Option<PathBuf> {
    let local = std::env::var_os("LOCALAPPDATA").filter(|l| !l.is_empty())?;
    Some(PathBuf::from(local).join("ruestmeister").join(FILE))
}

fn read_at(path: &Path) -> Option<String> {
    let text = std::fs::read_to_string(path).ok()?;
    let key = text.trim();
    let whole = key.len() == BYTES * 2 && key.bytes().all(|b| b.is_ascii_hexdigit());
    whole.then(|| key.to_owned())
}

fn ensure_at(path: &Path) -> std::io::Result<()> {
    if read_at(path).is_some() {
        return Ok(());
    }
    let mut bytes = [0u8; BYTES];
    getrandom::fill(&mut bytes).map_err(|e| std::io::Error::other(e.to_string()))?;
    let key: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    // Whole or not at all: the plugin may be reading.
    let part = path.with_extension("key.part");
    std::fs::write(&part, key)?;
    std::fs::rename(&part, path)
}

/// Makes the key where there is none: once, before the first [`crate::GameLink`].
pub fn ensure() {
    if let Some(Err(e)) = path().map(|p| ensure_at(&p)) {
        log::warn!("the game connection's key was not written: {e}");
    }
}

/// The key as a request header; none before the app ever ran here.
pub(crate) fn headers() -> reqwest::header::HeaderMap {
    let mut out = reqwest::header::HeaderMap::new();
    if let Some(mut value) = path()
        .and_then(|p| read_at(&p))
        .and_then(|k| reqwest::header::HeaderValue::from_str(&k).ok())
    {
        value.set_sensitive(true);
        out.insert(HEADER, value);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_key_is_made_once_and_a_broken_one_anew() {
        let dir = std::env::temp_dir().join(format!("rm-key-{}", std::process::id()));
        let file = dir.join("in").join(FILE);
        ensure_at(&file).unwrap();
        let first = read_at(&file).unwrap();
        ensure_at(&file).unwrap();
        assert_eq!(read_at(&file).unwrap(), first);
        std::fs::write(&file, "half").unwrap();
        assert_eq!(read_at(&file), None);
        ensure_at(&file).unwrap();
        assert_ne!(read_at(&file).unwrap(), first);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
