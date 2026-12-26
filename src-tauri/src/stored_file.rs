//! The JSON files in the app data folder that hold what was read off the game
//! (`learned`, `game_names`): one way to read, decode and save them. A file
//! that cannot be read is nothing stored yet, said in the log and never an
//! error. `what` names the file's content in that log line.

use std::path::Path;

use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;

/// The file's document; None for a missing file or one that is not JSON.
pub(crate) fn read(path: &Path, what: &str) -> Option<Value> {
    let text = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&text)
        .map_err(|_| log::warn!("{what} at {}: not JSON, ignored", path.display()))
        .ok()
}

/// The document in its live shape, `version`; None for any other version or
/// a document that does not fit the shape.
pub(crate) fn decode<T: DeserializeOwned>(raw: Value, version: u32, what: &str) -> Option<T> {
    match raw.get("version").and_then(Value::as_u64) {
        Some(v) if v == u64::from(version) => serde_json::from_value(raw)
            .map_err(|e| log::warn!("{what} unreadable, starting empty: {e}"))
            .ok(),
        v => {
            log::warn!("{what}: unknown version {v:?}, starting empty");
            None
        }
    }
}

pub(crate) fn save(path: &Path, what: &str, doc: &impl Serialize) {
    match serde_json::to_vec(doc) {
        Ok(bytes) => {
            if let Err(e) = appconfig::write_atomic(path, &bytes) {
                log::warn!("could not save {what} to {}: {e}", path.display());
            }
        }
        Err(e) => log::warn!("could not encode {what}: {e}"),
    }
}
