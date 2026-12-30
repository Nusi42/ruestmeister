//! The search-tree window: every search Best move makes on a live turn
//! while Settings › Best move › "Record Best move trees" is on is
//! kept with the fight it was made in — the fight's third file beside its
//! capture and digest, `<when it began>.trees.zst` (`fightarchive::trees_path`), one
//! zstd frame per searched turn. So a fight's trees live where it does (the
//! work folder when fights are kept, the throwaway temp folder when they are
//! not), count toward the archive's size, move with it and are removed with
//! it (`fightarchive::fight_files`). The window draws them
//! (`src/searchTree/`).

use crate::app_events::{SEARCH_TREE_SAVED_EVENT, SEARCH_TREE_SHOW_EVENT};
use crate::fightarchive::{self, FightDigest};
use crate::{FightArchive, RecorderStore};
use appconfig::{app_messages, err_msg};
use std::path::{Path, PathBuf};
use tauri::{Emitter, Manager, State};

use appconfig::{FIGHT_PARAM, SEARCH_TREE_WINDOW, WINDOW_PARAM};

fn archive(arch: &FightArchive) -> Result<PathBuf, String> {
    arch.get().ok_or_else(|| err_msg(app_messages::PROFILE_NO_STORAGE))
}

fn checked(key: &str) -> Result<&str, String> {
    if fightarchive::is_fight_key(key) {
        Ok(key)
    } else {
        Err(appconfig::internal("bad fight key"))
    }
}

/// When a tree was searched (`SearchTreeDoc.at`): its name in the window.
fn name_of(line: &str) -> Option<String> {
    #[derive(serde::Deserialize)]
    struct Head {
        at: u64,
    }
    // A tree nests one object and one array per cast it searched deep, past
    // serde_json's default limit of 128: the limit is lifted, `Head` keeps
    // nothing of the rest.
    let mut de = serde_json::Deserializer::from_str(line);
    de.disable_recursion_limit();
    serde::Deserialize::deserialize(&mut de).ok().map(|h: Head| h.at.to_string())
}

/// Adds a tree to the fight being fought: the newest fight the recorder
/// holds (a tree is recorded on a live turn only, `src/bestMove.ts`). `doc` is
/// the tree's JSON as text, `at` its name: the IPC layer parses a JSON value
/// with a nesting limit of 128, which a deep search's tree passes (500 on
/// every save), so the tree never travels as a value.
#[tauri::command]
pub(crate) fn search_tree_save(
    app: tauri::AppHandle,
    arch: State<'_, FightArchive>,
    rec: crate::games::OfGame<RecorderStore>,
    at: u64,
    doc: String,
) -> Result<(), String> {
    let key = rec
        .0
        .lock()
        .unwrap()
        .fights
        .iter()
        .max_by_key(|f| f.started_ms)
        .map(|f| fightarchive::key_for(f.started_ms, crate::stage_id_of(f)))
        .ok_or_else(|| appconfig::internal("no fight recorded to keep the tree with"))?;
    fightarchive::append_tree(&archive(&arch)?, &key, &at.to_string(), &doc)
        .map_err(appconfig::cannot_save)?;
    let _ = app.emit_to(SEARCH_TREE_WINDOW, SEARCH_TREE_SAVED_EVENT, &key);
    Ok(())
}

/// Every fight that has search trees, the newest first: the archive's rows
/// and the recorder's (the fight still being fought is not archived yet).
/// A trees file whose fight is in neither is from a fight that never
/// reached the archive (the app closed mid-fight): it is removed here.
#[tauri::command]
pub(crate) fn search_tree_fights(
    arch: State<'_, FightArchive>,
    games: State<'_, crate::games::Games>,
) -> Result<Vec<FightDigest>, String> {
    let dir = archive(&arch)?;
    let mut known: std::collections::HashMap<String, FightDigest> =
        fightarchive::read_index(&dir).fights.into_iter().map(|d| (d.key.clone(), d)).collect();
    // Every game's recorder: a fight still being fought in another game would
    // read as one that never reached the archive, and lose its trees.
    for game in games.links() {
        for d in crate::recorder_digests_of(&game.memory::<RecorderStore>()) {
            known.entry(d.key.clone()).or_insert(d);
        }
    }
    Ok(with_trees(&dir, known))
}

fn with_trees(
    dir: &Path,
    known: std::collections::HashMap<String, FightDigest>,
) -> Vec<FightDigest> {
    // A trees file is named by when its fight began (`trees_path`).
    let mut by_start: std::collections::HashMap<String, FightDigest> =
        known.into_values().map(|d| (fightarchive::started_of(&d.key).to_owned(), d)).collect();
    let mut out = Vec::new();
    for started in fightarchive::trees_started(dir) {
        match by_start.remove(&started) {
            Some(d) => out.push(d),
            None => {
                let _ = std::fs::remove_file(fightarchive::trees_path(dir, &started));
            }
        }
    }
    out.sort_by(|a, b| b.started_ms.cmp(&a.started_ms));
    out
}

/// One fight's trees by name, the newest first.
#[tauri::command]
pub(crate) fn search_tree_list(
    arch: State<'_, FightArchive>,
    fight: String,
) -> Result<Vec<String>, String> {
    let dir = archive(&arch)?;
    let key = checked(&fight)?;
    // Off the frames' headers; a file of the first builds is read whole.
    let names = fightarchive::tree_names(&dir, key).unwrap_or_else(|| {
        fightarchive::read_trees(&dir, key).iter().filter_map(|l| name_of(l)).collect()
    });
    Ok(names.into_iter().rev().collect())
}

#[tauri::command]
pub(crate) fn search_tree_read(
    arch: State<'_, FightArchive>,
    fight: String,
    name: String,
) -> Result<String, String> {
    fightarchive::read_trees(&archive(&arch)?, checked(&fight)?)
        .into_iter()
        .rev()
        .find(|l| name_of(l).as_deref() == Some(name.as_str()))
        .ok_or_else(|| appconfig::internal("no such search tree"))
}

/// Opens the window, or brings the open one forward — on `fight`'s trees
/// where one is named (the Battle page's button): the open window is told
/// (`SEARCH_TREE_SHOW_EVENT`), a new one reads it from its address. `async`
/// for the same reason as `agent::chat_open`: a sync command would block
/// the event loop the webview's creation waits on.
#[tauri::command]
pub(crate) async fn search_tree_open(
    app: tauri::AppHandle,
    fight: Option<String>,
) -> Result<(), String> {
    let fight = fight.as_deref().map(checked).transpose()?;
    if let Some(w) = app.get_webview_window(SEARCH_TREE_WINDOW) {
        if let Some(key) = fight {
            let _ = app.emit_to(SEARCH_TREE_WINDOW, SEARCH_TREE_SHOW_EVENT, key);
        }
        return crate::bring_forward(&w);
    }
    // A fight key is digits, a dash and a stage id (`is_fight_key`): safe in
    // an address as it is.
    let page = match fight {
        Some(key) => format!("index.html?{WINDOW_PARAM}={SEARCH_TREE_WINDOW}&{FIGHT_PARAM}={key}"),
        None => "index.html".to_string(),
    };
    crate::open_second_window(&app, SEARCH_TREE_WINDOW, page, (1200.0, 800.0), (640.0, 480.0))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(tag: &str) -> PathBuf {
        let d =
            std::env::temp_dir().join(format!("ruestmeister-trees-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    const KEY: &str = "0000000001000-stage7";

    #[test]
    fn trees_append_read_back_and_survive_a_cut_last_frame() {
        let dir = tmp("append");
        fightarchive::append_tree(&dir, KEY, "1", r#"{"at":1}"#).unwrap();
        fightarchive::append_tree(&dir, KEY, "2", r#"{"at":2}"#).unwrap();
        let lines = fightarchive::read_trees(&dir, KEY);
        assert_eq!(lines.iter().filter_map(|l| name_of(l)).collect::<Vec<_>>(), ["1", "2"]);
        // Named off the frames' headers alone.
        assert_eq!(fightarchive::tree_names(&dir, KEY).unwrap(), ["1", "2"]);
        // A crash mid-write leaves half a frame at the end.
        let path = fightarchive::trees_path(&dir, KEY);
        let mut bytes = std::fs::read(&path).unwrap();
        let half = fightarchive::append_tree(&dir, KEY, "3", r#"{"at":3}"#);
        assert!(half.is_ok());
        let full = std::fs::read(&path).unwrap();
        bytes.extend_from_slice(&full[bytes.len()..full.len() - 3]);
        std::fs::write(&path, bytes).unwrap();
        assert_eq!(fightarchive::read_trees(&dir, KEY).len(), 2);
        assert_eq!(fightarchive::tree_names(&dir, KEY).unwrap(), ["1", "2"]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_tree_saved_before_the_stage_was_known_stays_with_its_fight() {
        let dir = tmp("stage");
        // Saved while the fight's key still read stage 0.
        fightarchive::append_tree(&dir, "0000000001000-stage0", "1", r#"{"at":1}"#).unwrap();
        let mut known = std::collections::HashMap::new();
        let d = fightarchive::test_digest(KEY, 1000);
        known.insert(KEY.to_owned(), d);
        assert_eq!(with_trees(&dir, known).len(), 1);
        assert_eq!(fightarchive::tree_names(&dir, KEY).unwrap(), ["1"]);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_trees_file_of_the_first_builds_is_renamed_and_read_whole() {
        let dir = tmp("old");
        // Named by the whole key, no name frames.
        let old = dir.join(format!("{KEY}.trees.zst"));
        let frame = crate::zpack::pack(b"{\"at\":5}\n").unwrap();
        std::fs::write(&old, frame).unwrap();
        assert_eq!(fightarchive::trees_started(&dir), ["0000000001000"]);
        assert!(!old.exists());
        assert!(fightarchive::tree_names(&dir, KEY).is_none());
        assert_eq!(fightarchive::read_trees(&dir, KEY).len(), 1);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn removing_a_fight_removes_its_trees() {
        let dir = tmp("remove");
        fightarchive::append_tree(&dir, KEY, "1", r#"{"at":1}"#).unwrap();
        fightarchive::remove_fight_files(&dir, KEY);
        assert!(!fightarchive::trees_path(&dir, KEY).exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn trees_of_a_fight_nobody_knows_are_removed() {
        let dir = tmp("orphan");
        fightarchive::append_tree(&dir, KEY, "1", r#"{"at":1}"#).unwrap();
        assert!(with_trees(&dir, Default::default()).is_empty());
        assert!(!fightarchive::trees_path(&dir, KEY).exists());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_tree_nested_past_the_json_limit_is_named_and_read_back() {
        // 300 casts deep: 600 levels of JSON, where serde_json stops at 128.
        let deep = format!(r#"{{"at":7,"k":{}1{}}}"#, "[{\"k\":".repeat(300), "}]".repeat(300));
        assert!(serde_json::from_str::<serde_json::Value>(&deep).is_err());
        assert_eq!(name_of(&deep).as_deref(), Some("7"));
        let dir = tmp("deep");
        fightarchive::append_tree(&dir, KEY, "7", &deep).unwrap();
        assert_eq!(fightarchive::read_trees(&dir, KEY), vec![deep]);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
