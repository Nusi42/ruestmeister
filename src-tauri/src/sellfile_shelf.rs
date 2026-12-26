//! Where the retained SFC sellfiles live: each account's in ITS store
//! ([`SELLFILE_FAMILY`]), so the profile bundle carries it to the other PC
//! with the rest of the account's work. A sellfile SFC sent without a
//! `playerId` stamp belongs to no account and stays a file in the folder.

use crate::store::{Store, SELLFILE_FAMILY};
use sfclink::verdicts::{stamp_of, DirShelf, SellfileShelf};
use std::path::PathBuf;
use tauri::Manager;

pub(crate) struct StoreShelf {
    app: tauri::AppHandle,
    /// The old home of every sellfile, and still the unstamped one's.
    dir: DirShelf,
}

impl StoreShelf {
    /// The shelf, with every stamped sellfile still a file moved into its
    /// account first.
    pub(crate) fn new(app: tauri::AppHandle, dir: PathBuf) -> Self {
        let shelf = Self { app, dir: DirShelf(dir) };
        if let Some(store) = shelf.app.try_state::<Store>() {
            move_files_into_store(&store, &shelf.dir);
        }
        shelf
    }
}

/// The stamped sellfiles leave `sellfiles/sfc_<id>.json` for
/// their account's store, so they travel between PCs. An account that
/// already has one keeps it unless the file was received later (a save the
/// store refused, kept as a file by [`StoreShelf`]); the file goes once it
/// is in the store (or the store's is newer), and stays when the write
/// fails, for the next start.
pub(crate) fn move_files_into_store(store: &Store, dir: &DirShelf) {
    let received = |v: &serde_json::Value| v["received_ms"].as_i64().unwrap_or(0);
    for (path, json) in dir.files() {
        let Some(account) = stamp_of(&json) else { continue };
        let held = store.family_value(&account, SELLFILE_FAMILY);
        let newer = held.is_null()
            || serde_json::from_str(&json)
                .is_ok_and(|f: serde_json::Value| received(&f) > received(&held));
        let placed = if newer {
            store.authored_write(|| store.put_family(&account, SELLFILE_FAMILY, &json))
        } else {
            Ok(())
        };
        match placed {
            Ok(()) => {
                if let Err(e) = std::fs::remove_file(&path) {
                    log::warn!("SFC: sellfile moved into the store, file not removed: {e}");
                }
            }
            Err(e) => log::warn!("SFC: sellfile not moved into the store ({e}); kept as a file"),
        }
    }
}

impl SellfileShelf for StoreShelf {
    /// The account's sellfile from its store, else its file (the unstamped
    /// one, or a stamped one whose move has not happened yet).
    fn load(&self, account: Option<&str>) -> Option<String> {
        let held = account.zip(self.app.try_state::<Store>()).and_then(|(id, store)| {
            let v = store.family_value(id, SELLFILE_FAMILY);
            (!v.is_null()).then(|| v.to_string())
        });
        held.or_else(|| self.dir.load(account))
    }

    /// The store's sellfiles, plus every file the store does not hold: the
    /// unstamped one, and a stamped one whose move has not happened yet (no
    /// store, or a write that failed) — still this run's sellfile.
    fn load_all(&self) -> Vec<String> {
        let store = self.app.try_state::<Store>();
        let in_store = |id: &str| {
            store.as_ref().is_some_and(|s| !s.family_value(id, SELLFILE_FAMILY).is_null())
        };
        let mut out: Vec<String> = self
            .dir
            .load_all()
            .into_iter()
            .filter(|json| stamp_of(json).is_none_or(|id| !in_store(&id)))
            .collect();
        if let Some(store) = &store {
            out.extend(store.all_account_ids().iter().filter_map(|id| {
                let v = store.family_value(id, SELLFILE_FAMILY);
                (!v.is_null()).then(|| v.to_string())
            }));
        }
        out
    }

    /// Into the account's store; where that cannot be, into the folder, so
    /// a sellfile SFC will not send again is never dropped (the next start
    /// moves it in).
    fn save(&self, account: Option<&str>, json: &str) {
        let Some(account) = account else { return self.dir.save(None, json) };
        let Some(store) = self.app.try_state::<Store>() else {
            return self.dir.save(Some(account), json);
        };
        if let Err(e) = store.authored_write(|| store.put_family(account, SELLFILE_FAMILY, json)) {
            log::warn!("SFC: sellfile not kept in the store ({e}); kept as a file");
            self.dir.save(Some(account), json);
        }
    }
}
