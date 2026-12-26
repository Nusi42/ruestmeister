//! Fixture ids that name nothing real — `store_run` writes every capture
//! through this. `scripts/anonymize-optimizer-cases.mjs` rewrote the fixtures
//! captured before it existed and wrote the same `real-ids.local` shape.
//!
//! A committed fixture never carries an account's own ids: a piece or a
//! champion instance id is evidence about one account, so the repository
//! and its history must not hold it. Each real id becomes a small fixture id
//! instead, in the same order as the real ones — anything that orders by id
//! orders a fixture exactly as it ordered the capture.
//!
//! The mapping itself holds the real ids, so it lives ONLY on the capturing
//! machine, in `real-ids.local` beside the fixtures (`*.local` is ignored by
//! git). It is what lets a later capture merge into an existing gear file: the
//! same real piece maps to the same fixture id again. A clone without the
//! file still captures safely — new ids start above every id already in the
//! folder, so they can never collide; a piece it does not recognise is only
//! filed a second time under a new id.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// The local, never-committed file holding real id → fixture id.
pub const MAP_FILE: &str = "real-ids.local";

#[derive(Debug, Default, Serialize, Deserialize)]
pub struct IdMap {
    /// Real artifact id → fixture piece id.
    #[serde(default)]
    pub pieces: BTreeMap<i64, i64>,
    /// Real champion instance id → fixture champion id.
    #[serde(default)]
    pub champions: BTreeMap<i64, i64>,
    /// The next free fixture ids — above every id the folder already holds.
    #[serde(skip)]
    next_piece: i64,
    #[serde(skip)]
    next_champion: i64,
}

pub fn map_path(dir: &Path) -> PathBuf {
    dir.join(MAP_FILE)
}

impl IdMap {
    /// The folder's map, or an empty one; fresh ids start above both the
    /// map's and every id already written into the folder's fixtures.
    pub fn load(dir: &Path) -> IdMap {
        let path = map_path(dir);
        let mut map: IdMap = match std::fs::read_to_string(&path) {
            Ok(s) => serde_json::from_str(&s).unwrap_or_else(|e| panic!("{}: {e}", path.display())),
            Err(_) => IdMap::default(),
        };
        let (pieces, champions) = ids_in_folder(dir);
        map.next_piece = 1 + map.pieces.values().copied().chain(pieces).max().unwrap_or(0);
        map.next_champion = 1 + map.champions.values().copied().chain(champions).max().unwrap_or(0);
        map
    }

    /// Gives every id in `real` not mapped yet a fresh fixture id, in their
    /// real order — so one capture's new pieces keep their order too.
    pub fn admit_pieces(&mut self, real: impl IntoIterator<Item = i64>) {
        let mut new: Vec<i64> =
            real.into_iter().filter(|id| !self.pieces.contains_key(id)).collect();
        new.sort_unstable();
        new.dedup();
        for id in new {
            self.pieces.insert(id, self.next_piece);
            self.next_piece += 1;
        }
    }

    pub fn piece(&mut self, real: i64) -> i64 {
        self.admit_pieces([real]);
        self.pieces[&real]
    }

    pub fn champion(&mut self, real: i64) -> i64 {
        if let Some(&id) = self.champions.get(&real) {
            return id;
        }
        let id = self.next_champion;
        self.champions.insert(real, id);
        self.next_champion += 1;
        id
    }

    pub fn save(&self, dir: &Path) {
        let path = map_path(dir);
        std::fs::write(&path, serde_json::to_string_pretty(self).expect("map serializes"))
            .unwrap_or_else(|e| panic!("{}: {e}", path.display()));
    }
}

/// Every piece id in the folder's gear files and every champion id in its
/// cases' provenance — what a fresh id has to stay above.
fn ids_in_folder(dir: &Path) -> (Vec<i64>, Vec<i64>) {
    let (mut pieces, mut champions) = (Vec::new(), Vec::new());
    let Ok(entries) = std::fs::read_dir(dir) else {
        return (pieces, champions);
    };
    for e in entries.flatten() {
        let path = e.path();
        if path.extension().and_then(|x| x.to_str()) != Some("json") {
            continue;
        }
        let Ok(v) = std::fs::read_to_string(&path)
            .map_err(|_| ())
            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).map_err(|_| ()))
        else {
            continue;
        };
        if let Some(list) = v.get("pieces").and_then(|p| p.as_array()) {
            pieces.extend(list.iter().filter_map(|p| p.get("id").and_then(|i| i.as_i64())));
        }
        if let Some(id) = v.pointer("/meta/championInstanceId").and_then(|i| i.as_i64()) {
            champions.push(id);
        }
    }
    (pieces, champions)
}
