//! The board numbers of every archived fight (`autopilot::board_value`), kept
//! beside the archive in ONE small file, [`FILE_NAME`]: what the board model
//! learns from (`src/boardModel.ts`) without opening a capture. Not in the
//! archive's index — every list parses that one whole.
//!
//! A fight's boards are written as it is archived ([`add`]). A fight archived
//! before this file existed is read from its capture the first time the model
//! asks ([`observations`]), and the file is written back with it, so the next
//! ask has nothing to read. A fight the archive pruned leaves the file then too.
//!
//! To fill the file for an archive without the app (what the board model's
//! shipped defaults are fitted from, `scripts/board-fit.mjs`):
//!
//!   RUESTMEISTER_ARCHIVE=<archive folder> cargo test -p ruestmeister --lib boardfeatures::tests::fill -- --ignored

use autopilot::battle::BattleSnapshot;
use autopilot::board_value::{self, Board};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::Path;

pub const FILE_NAME: &str = "board-features.json";

/// Boards kept per fight at most, spread evenly over it: a Hydra fight runs
/// to hundreds of turns, and the model wants each fight to count about once.
const PER_FIGHT: usize = 40;

/// One lock for the file: the recorder adds a fight while the model may be
/// filling the file in.
static GATE: std::sync::Mutex<()> = std::sync::Mutex::new(());

#[derive(Debug, Default, Serialize, Deserialize)]
struct BoardFile {
    /// The reader that read these boards (`board_value::VERSION`). Boards
    /// are what a reader made of a capture, never a fact of their own: a
    /// file of another version is read again from the captures, not
    /// migrated.
    #[serde(default)]
    version: u32,
    /// Archive key → the fight's boards, in turn order.
    #[serde(default)]
    fights: BTreeMap<String, Vec<Board>>,
}

/// One decided fight as the model learns it: where and when it was fought,
/// whether we won, and its boards.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Observation {
    pub key: String,
    pub stage_id: i64,
    pub started_ms: u64,
    pub victory: bool,
    pub boards: Vec<Board>,
}

/// A fight's boards, at most [`PER_FIGHT`] spread evenly over its turns.
pub fn sample<'a>(snapshots: impl ExactSizeIterator<Item = &'a BattleSnapshot>) -> Vec<Board> {
    let n = snapshots.len();
    let step = n.div_ceil(PER_FIGHT).max(1);
    snapshots
        .enumerate()
        .filter(|(i, _)| i % step == 0)
        .filter_map(|(_, s)| board_value::read(s))
        .collect()
}

fn load(dir: &Path) -> BoardFile {
    std::fs::read(dir.join(FILE_NAME))
        .ok()
        .and_then(|b| serde_json::from_slice::<BoardFile>(&b).ok())
        .filter(|f| f.version == board_value::VERSION)
        .unwrap_or(BoardFile { version: board_value::VERSION, ..Default::default() })
}

fn save(dir: &Path, file: &BoardFile) -> std::io::Result<()> {
    let json = serde_json::to_vec(file).map_err(std::io::Error::other)?;
    appconfig::write_atomic(&dir.join(FILE_NAME), &json)
}

/// Keeps one archived fight's boards.
pub fn add(dir: &Path, key: &str, boards: Vec<Board>) -> std::io::Result<()> {
    let _g = GATE.lock().unwrap();
    let mut file = load(dir);
    file.fights.insert(key.to_owned(), boards);
    save(dir, &file)
}

/// Every DECIDED fight of the archive with its boards. A fight the file does
/// not hold yet is read off its capture (`capture`, which answers None for
/// one that cannot be read), and the file is written back once, with those
/// added and the fights the archive no longer holds dropped.
///
/// The captures are read WITHOUT the lock — the first fill after an update
/// reads every older fight and can take a minute, and [`add`] (a fight being
/// archived) must not wait on it. The lock is taken again to merge, over the
/// file as it is then: a fight added meanwhile is kept, never overwritten.
pub fn observations(
    dir: &Path,
    capture: impl Fn(&str) -> Option<Vec<Board>>,
) -> std::io::Result<Vec<Observation>> {
    let index = crate::fightarchive::outcomes(dir);
    let kept: std::collections::BTreeSet<&str> = index.iter().map(|f| f.key.as_str()).collect();
    let (stale, missing): (Vec<String>, Vec<&str>) = {
        let _g = GATE.lock().unwrap();
        let file = load(dir);
        let stale = file.fights.keys().filter(|k| !kept.contains(k.as_str())).cloned().collect();
        let missing = index
            .iter()
            .filter(|f| f.victory.is_some() && !file.fights.contains_key(&f.key))
            .map(|f| f.key.as_str())
            .collect();
        (stale, missing)
    };
    let read: Vec<(&str, Vec<Board>)> =
        missing.into_iter().filter_map(|k| capture(k).map(|b| (k, b))).collect();

    let _g = GATE.lock().unwrap();
    let mut file = load(dir);
    let mut changed = false;
    for k in &stale {
        changed |= file.fights.remove(k).is_some();
    }
    for (k, boards) in read {
        if !file.fights.contains_key(k) {
            file.fights.insert(k.to_owned(), boards);
            changed = true;
        }
    }
    if changed {
        save(dir, &file)?;
    }
    Ok(index
        .iter()
        .filter_map(|f| {
            Some(Observation {
                key: f.key.clone(),
                stage_id: f.stage_id,
                started_ms: f.started_ms,
                victory: f.victory?,
                boards: file.fights.get(&f.key)?.clone(),
            })
        })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A folder of this test's own: tests run side by side.
    fn temp(name: &str) -> std::path::PathBuf {
        let d =
            std::env::temp_dir().join(format!("ruestmeister-boards-{}-{name}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn a_fight_is_read_from_its_capture_once_and_one_pruned_is_dropped() {
        use crate::fightarchive::{archive, test_digest, Keep};
        let dir = temp("fill");
        let keep = Keep { fights: 100, arena: 100 };
        archive(&dir, test_digest("won", 1), "{}", keep, 0).unwrap();
        let mut open = test_digest("open", 2);
        open.victory = None;
        archive(&dir, open, "{}", keep, 0).unwrap();
        add(&dir, "pruned", vec![Board::default()]).unwrap();

        let board = Board {
            ours: board_value::Side { alive: 1.0, ..Default::default() },
            ..Default::default()
        };
        let read = std::cell::Cell::new(0);
        let seen = observations(&dir, |_| {
            read.set(read.get() + 1);
            Some(vec![board])
        })
        .unwrap();
        assert_eq!(seen.len(), 1, "an undecided fight teaches nothing");
        assert_eq!((seen[0].key.as_str(), seen[0].victory), ("won", true));
        assert_eq!(seen[0].boards, vec![board]);
        assert_eq!(read.get(), 1, "only the decided fight's capture is read");

        let again = observations(&dir, |_| panic!("the file holds it now")).unwrap();
        assert_eq!(again[0].boards, vec![board]);
        assert!(!load(&dir).fights.contains_key("pruned"), "the file follows the archive");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_fight_archived_while_captures_are_read_is_kept() {
        use crate::fightarchive::{archive, test_digest, Keep};
        let dir = temp("meanwhile");
        let keep = Keep { fights: 100, arena: 100 };
        archive(&dir, test_digest("old", 1), "{}", keep, 0).unwrap();
        let fresh = Board {
            ours: board_value::Side { alive: 1.0, ..Default::default() },
            ..Default::default()
        };
        // Under the lock this `add` would wait forever.
        observations(&dir, |_| {
            add(&dir, "new", vec![fresh]).unwrap();
            Some(vec![Board::default()])
        })
        .unwrap();
        let file = load(&dir);
        assert_eq!(file.fights["new"], vec![fresh], "the merge keeps what was added meanwhile");
        assert!(file.fights.contains_key("old"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn boards_an_older_reader_kept_are_read_again() {
        let dir = temp("older");
        std::fs::write(dir.join(FILE_NAME), r#"{"version":1,"fights":{"a":[]}}"#).unwrap();
        assert!(load(&dir).fights.is_empty(), "another reader's boards are not trusted");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// Fills [`FILE_NAME`] for the archive `RUESTMEISTER_ARCHIVE` names — see the
    /// module's doc.
    #[test]
    #[ignore]
    fn fill() {
        let dir = std::path::PathBuf::from(
            std::env::var("RUESTMEISTER_ARCHIVE").expect("RUESTMEISTER_ARCHIVE"),
        );
        let seen = observations(&dir, |key| {
            crate::read_archived_fight(&dir, key).ok().map(|f| crate::boards_of(&f))
        })
        .unwrap();
        let boards: usize = seen.iter().map(|o| o.boards.len()).sum();
        println!("{} decided fights, {boards} boards", seen.len());
    }
}
