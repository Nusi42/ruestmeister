//! The game's own names in the CLIENT's language, as the app last read them
//! (`src-tauri/src/game_names.rs` reads, stores and installs them here; the
//! surfaces that show a game name ask here first and fall back to the
//! built-in English corpora). One table is active at a time: the language
//! the game showed last.

use std::collections::BTreeMap;
use std::sync::{Arc, RwLock};

use serde::{Deserialize, Serialize};

/// One language's names — the live table and, as is, one language's entry of
/// the stored `game-names.json` (`src-tauri/src/game_names.rs`).
#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Names {
    /// The client's culture as the game reports it (`de-DE`). Not stored:
    /// the store keys each entry by it.
    #[serde(skip)]
    pub lang: String,
    /// The client version the names were read from; another version reads
    /// them again (a patch adds champions and renames things).
    #[serde(default)]
    pub game_version: Option<String>,
    /// A fingerprint of the keys the app wanted when it read them; an app
    /// that wants other keys (an update added a family) reads them again.
    /// Absent in an older store: 0, which no key set has, so it reads once.
    #[serde(default)]
    pub keys_mark: u64,
    #[serde(default)]
    pub read_at_ms: u64,
    /// Champion type id -> (name, short name).
    #[serde(default)]
    pub heroes: BTreeMap<i64, (Option<String>, Option<String>)>,
    /// Skill type id -> name (masteries included: their ids are skill ids).
    #[serde(default)]
    pub skills: BTreeMap<i64, String>,
    /// Skill type id -> description, the game's markup kept.
    #[serde(default)]
    pub skill_texts: BTreeMap<i64, String>,
    /// l10n key -> text.
    #[serde(default)]
    pub texts: BTreeMap<String, String>,
}

static ACTIVE: RwLock<Option<Arc<Names>>> = RwLock::new(None);

/// Makes `names` the active table (None = the built-in English only).
pub fn install(names: Option<Arc<Names>>) {
    *ACTIVE.write().unwrap_or_else(|p| p.into_inner()) = names;
}

/// The active table, if any.
pub fn active() -> Option<Arc<Names>> {
    ACTIVE.read().unwrap_or_else(|p| p.into_inner()).clone()
}

/// The text the active table holds for an l10n key.
pub fn text(key: &str) -> Option<String> {
    active()?.texts.get(key).cloned()
}

/// A skill's name in the active table.
pub fn skill(id: i64) -> Option<String> {
    active()?.skills.get(&id).cloned()
}

/// A skill's description in the active table.
pub fn skill_text(id: i64) -> Option<String> {
    active()?.skill_texts.get(&id).cloned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn install_replaces_the_table() {
        let mut n = Names { lang: "xx-XX".into(), ..Names::default() };
        n.texts.insert("test:k".into(), "Wort".into());
        n.skills.insert(101, "Stich".into());
        install(Some(Arc::new(n)));
        assert_eq!(text("test:k").as_deref(), Some("Wort"));
        assert_eq!(skill(101).as_deref(), Some("Stich"));
        assert_eq!(text("test:other"), None);
        install(None);
        assert_eq!(text("test:k"), None);
    }
}
