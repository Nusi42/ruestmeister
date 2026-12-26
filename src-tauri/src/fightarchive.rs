//! The fight archive: every recorded fight, written to disk as it finishes.
//!
//! WHY this exists rather than the in-memory recorder alone. Understanding a
//! skill interaction — a passive that only fires on a boss, a cap that binds,
//! a mastery whose condition nobody can read off static data — takes a DOZEN
//! real examples, not one. Holding them in RAM means they die with the app,
//! and exporting them one click at a time means they never get collected. So
//! fights land in a directory, keyed and indexed, and both the app and an
//! offline analysis (a maintainer, a coding agent) can read them by
//! filtering rather than by remembering which fight was which.
//!
//! The split of duties with the in-memory recorder:
//!
//! - **Memory** holds the last [`MEMORY_FIGHTS`] fights, for the Battle
//!   page's scrubber, which reads them at 400 ms and must never touch disk.
//! - **Disk** holds up to `recorder.max_fights` (default 1 000) — the
//!   archive. Anything older than the memory window resolves by LOADING its
//!   file, so the fight selector still lists a session from last month.
//!
//! One fight is two files, written together:
//!
//! - `<key>.json.zst` — the full [`Fight`], exactly what the recorder held,
//!   so a replay of an archived fight is the same replay it always was.
//!   Zstandard-packed: every turn restates both teams, megabytes apart, and
//!   zstd's long window packs a capture 40–90x where gzip's 32 KB managed
//!   10–17x — and it packs and unpacks faster. The only readers of a capture
//!   open ONE fight at a time (`open_fight`). An archive from before holds
//!   plain captures (`plain_capture_path`); [`compress_old`] packs them in
//!   the background, and until it reaches one the reader takes it as it is.
//! - `<key>.digest.json` — the small derived record: who fought whom, which
//!   skills were cast, which effects came and went. It is the fight's row of
//!   the index, kept beside the capture as the RECOVERY copy: a fight whose
//!   row the index lost is re-indexed from it on the first load
//!   (`recover_orphans`).
//!
//! `index.json` is the whole archive's table of contents (one row per fight),
//! so listing never opens a fight file at all. The process holds ONE parsed
//! copy of it per folder (`CACHE`), behind the lock every read and change
//! goes through, and re-reads the file only when its length or write time
//! moved under us. It is replaced atomically (temp file + rename), never
//! written in place.
//!
//! Retention is enforced at exactly two moments — writing a new fight, and
//! opening the list (the count cap, when a lowered cap now binds) — because
//! those are the only times anyone can observe the result. Editing the
//! number in Settings does NOT prune: the field autosaves per keystroke, so
//! "500" passes through 5 and 50 on its way, and pruning there would delete
//! an archive the user never meant to shrink. This is the same rule the
//! in-memory cap already follows.
//!
//! Besides the two caps, every write also thins a FARM RUN (`farm_surplus`):
//! a hundred near-identical clears of one dungeon keep the fights that answer
//! something — the first, every loss, every new best, the most recent few —
//! and drop the duplicates in the middle.

use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

/// Fights kept in RAM. Small on purpose: the scrubber only ever looks at the
/// recent ones, and everything else is one file read away.
pub const MEMORY_FIGHTS: usize = 10;

/// What a fight's digest records — the questions an analysis actually asks,
/// answered without opening the full turn-by-turn capture.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FightDigest {
    /// Archive key — the file stem both files share.
    pub key: String,
    pub started_ms: u64,
    pub turns: usize,
    /// The stage this fight ran on (`BattleSetupView.stage_id`), when the
    /// capture carried a setup. 0 = unknown (an old recording, or a mode the
    /// engine does not tag).
    pub stage_id: i64,
    /// The engine build the fight ran under — a rulebook version, so a
    /// surprising interaction can be told apart from a patch.
    pub engine_version: i64,
    /// Player-side champions, by name where the capture resolved one.
    pub allies: Vec<String>,
    /// Player-side champions as hero TYPE ids, in board order — the join that
    /// lets a past fight seed a team plan. Parallel to `allies`, so index `i`
    /// is the same champion in both.
    ///
    /// A type id rather than a roster id because it is what every surface
    /// JOINS on — the hero corpus, the name, the gear map are all keyed by
    /// it. `ownerId` is the ACCOUNT (identical for every champion on the
    /// player's side) and `UnitView.id` is the BATTLE-INSTANCE id, the unit's
    /// board slot for that one fight (0..9); neither identifies a champion.
    ///
    /// Two copies of one champion share a type id, so this alone cannot say
    /// WHICH copy fought — that is `ally_hero_ids`, beside it.
    ///
    /// Empty on every fight archived before this field existed (`serde
    /// default`): those digests are on disk and the captures they came from
    /// are pruned on the archive's own schedule, so they cannot offer a team
    /// and the UI does not list them.
    #[serde(default)]
    pub ally_type_ids: Vec<i64>,
    /// WHICH OWNED COPY fought each slot — roster instance ids, parallel to
    /// `ally_type_ids`, `0` where the fight did not name one.
    ///
    /// The battle DOES know this (`UnitView.inventory_hero_id`), and it is
    /// the only field that tells two copies of one champion apart. It used to
    /// be read for the gear map and then dropped, which left seeding to
    /// deduce the copy from the type id alone — and that deduction matches
    /// ascension VARIANTS (`sameChamp` divides the type id), so two different
    /// board slots could both claim one roster champion and a seeded team
    /// came out with a duplicate.
    ///
    /// Recorded, never deduced: which champion the user fielded is a fact the
    /// fight states. The seed falls back to matching only where this cannot
    /// answer — `0` (a capture made before this existed), a copy since sold,
    /// or an id whose roster row is a DIFFERENT champion, which means the
    /// archive is being read on another account.
    #[serde(default)]
    pub ally_hero_ids: Vec<i64>,
    /// Enemy-side champions, same.
    pub enemies: Vec<String>,
    /// Enemy hero TYPE ids in BOARD order, a champion fielded twice listed
    /// twice — the join key into the hero corpus (affinity, boss flag, and
    /// the max-HP damage cap a boss carries).
    pub enemy_type_ids: Vec<i64>,
    /// Each side's BATTLE-INSTANCE ids (`UnitView.id`), parallel to the type
    /// ids — the key the move list sums a unit under (`unitKey`), and so the
    /// one join from a unit's totals to its slot. Empty on fights recorded
    /// before it was kept.
    #[serde(default)]
    pub ally_unit_ids: Vec<i64>,
    #[serde(default)]
    pub enemy_unit_ids: Vec<i64>,
    /// Whether any enemy is a boss, as the capture's own units report it.
    pub has_boss: bool,
    /// Distinct skill type ids cast in this fight, by anyone. THE filter that
    /// makes the archive useful: "show me every fight where 403 was cast" is
    /// how you collect a dozen Coldheart examples.
    pub skills_cast: Vec<i64>,
    /// Distinct status-effect kinds seen on any unit at any turn — the other
    /// half of the same question ("fights where a Stun was on the board").
    pub effects_seen: Vec<String>,
    /// Whether the player's team was still standing at the last turn.
    pub victory: Option<bool>,
    /// WHAT EACH ALLY WORE, per board slot (parallel to `ally_type_ids`):
    /// `{slot: pieceId}`, empty where nothing is known — the same shape a
    /// team's saved gear is (`TeamGearEntry.gear`), so
    /// seeding a team from a fight restores the build rather than whatever the
    /// champion happens to wear now.
    ///
    /// The BATTLE cannot answer this: `BattleHero` carries stats, skills and a
    /// summed `Bonuses` block, but no artifact ids at all. So it is read off
    /// the stored roster when the fight starts (`ally_gear_at_start`) and kept
    /// here, where the seed can reach it without opening the full capture.
    ///
    /// PER SLOT, never per type id: two copies of one champion are two
    /// slots, each with her own gear (`ally_copies` claims each copy once).
    /// Keyed by type id it held one of them (a team
    /// fielding two of one champion drew both in one copy's build).
    ///
    /// Empty on every fight archived before this existed, and on one recorded
    /// with no synced roster to read. A seed then falls back to current gear,
    /// which is exactly what it did before.
    #[serde(default)]
    pub ally_gear: Vec<std::collections::BTreeMap<String, i64>>,
    /// HOW EACH ALLY WAS SET UP, as the ENGINE read them at turn one — per
    /// slot, like `ally_gear`.
    ///
    /// The app's own champion card is drawn from oracle sheets captured at
    /// SYNC time, so it always describes the champion as she is TODAY. Shown
    /// beside a build from last week that is simply the wrong moment, and a
    /// stat is not a thing to be approximately right about.
    ///
    /// The fight is the better witness anyway: `stats` is the engine's own
    /// assembled block, with gear, aura, relic, masteries and arena bonuses
    /// ALREADY folded in — nothing here is reconstructed, so nothing can be
    /// reconstructed wrongly. `relic` and `blessing` ride along because the
    /// card names them, and they move between fights like everything else.
    ///
    /// Read off the first turn that saw any team, the same one `ally_type_ids`
    /// comes from: later turns carry whatever buffs were standing, and a
    /// champion's setup is a fact about the fight's START.
    ///
    /// Empty on every fight archived before this existed; the card then falls
    /// back to the account's own sheets, as it always did.
    #[serde(default)]
    pub ally_setup: Vec<Option<UnitSetup>>,
    /// THE OTHER SIDE, read the same way off the same turn — per slot,
    /// parallel to `enemy_type_ids`. What the arena learns gear needs from:
    /// their speed, accuracy and resistance as the engine had them, and their
    /// proc sets through `granted`. Their awakening,
    /// blessing and relic come off the setup's slot, as ours do.
    ///
    /// Empty on every fight archived before this existed;
    /// `fight_archive_digest` re-derives it from the stored capture.
    #[serde(default)]
    pub enemy_setup: Vec<Option<UnitSetup>>,
    /// The team that fought it, when the APP played it (`Fight::team_id`, set
    /// by `recorder_tag`) — what lets a team's Battle plan tab list ITS OWN
    /// past battles and nobody else's: a plan is previewed against a fight
    /// its own champions fought, or the casts it names belong to nobody on
    /// the board.
    ///
    /// `None` for a fight the app only watched, and on every fight archived
    /// before this existed; neither is listed for any team.
    #[serde(default)]
    pub team_id: Option<String>,
    /// A test fight against a clan mate's Siege defence, as the battle's own
    /// setup said (SSOT `battle.setup.friendly`). `None` on every fight
    /// archived before it was read: the Siege calendar answers those.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub friendly: Option<bool>,
    /// The opponent: the enemy team's owner (a user id) and the name the
    /// result screen showed. `None` in PvE, where the screen was missed, and
    /// on fights archived before they were read.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enemy_user_id: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enemy_name: Option<String>,
    /// The enemy team's exact power, as the opponent list shows it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub enemy_power: Option<i64>,
    /// The farm run that played it (`Fight::farm_run_id`, set by
    /// `recorder_tag`) — what the battle history folds a farm run into one
    /// row by, since a farm swaps champions between battles. `None` for a
    /// fight no farm played, and on every fight archived before this existed.
    #[serde(default)]
    pub farm_run_id: Option<String>,
    /// The account the fight was played on (`Fight::account`): the archive
    /// is one per machine, shared by every account on it, and a reader that
    /// files fights into one account's records keeps only that account's.
    /// `None` on every fight archived before this was kept: who played it
    /// cannot be told afterwards, so no step migrates it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub account: Option<String>,
    /// What this fight occupies on disk — its capture plus its digest file,
    /// in bytes. Counted by [`archive`] from the two strings it writes, so the
    /// byte cap sums the index instead of stating two files per fight on
    /// every write. 0 on a digest that is not an archive row (a live fight,
    /// a digest re-derived from a capture).
    #[serde(default)]
    pub bytes: u64,
}

/// One champion's engine-read setup at the start of a fight
/// (`FightDigest::ally_setup`, `FightDigest::enemy_setup`).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnitSetup {
    /// The engine's assembled stat block — gear, aura, relic, masteries and
    /// arena bonuses folded in. Crit stats are fractions, as everywhere.
    pub stats: std::collections::BTreeMap<String, f64>,
    /// The engine's `BaseStats` — her sheet with GEAR ALREADY IN IT. Verified
    /// live (Doom Tower 98): Siegfrund read ATK 1663 pure against
    /// 8767 here, while `stats` read 8767 too. So `stats` minus this is NOT
    /// gear; it is only what the fight itself added on top (an aura, an arena
    /// bonus, a stage's tuning).
    #[serde(default)]
    pub base_stats: std::collections::BTreeMap<String, f64>,
    /// Her OWN sheet before gear (`PureBaseStats`) — the honest base column,
    /// and the only block that makes "what her gear is worth" answerable:
    /// `base_stats` minus this is the gear's whole contribution.
    #[serde(default)]
    pub pure_base_stats: std::collections::BTreeMap<String, f64>,
    /// Relic type id; 0 = none.
    #[serde(default)]
    pub relic: i64,
    /// Its rank (4 = Rank4) and level as the battle's setup held them; 0 =
    /// not read (an older fight).
    #[serde(default)]
    pub relic_rank: i64,
    #[serde(default)]
    pub relic_level: i64,
    /// Blessing id; 0 = none.
    #[serde(default)]
    pub blessing: i64,
    /// Her level, rank and ascension AT THE FIGHT — a champion levelled since
    /// would otherwise read at today's numbers beside that day's gear.
    #[serde(default)]
    pub level: i64,
    #[serde(default)]
    pub grade: i64,
    /// The blessing/awakening grade 0–6 — the app's own name for the engine's
    /// `DoubleAscendGrade` (`UiChampion.blessingGrade`, `roster.rs`'s
    /// `blessing_grade`), drawn as the red stars. Off the battle setup's SLOT
    /// (both sides); the account's copy answers for ours only on
    /// a fight recorded before the slot was read, and an enemy's is then 0.
    ///
    /// NOT the potion ascension. That one is `typeId - baseId` and is derived
    /// from the type id, never read as a field. The two were conflated once
    /// and every 6-star champion came out with five gold stars and one purple,
    /// so this carries the name the app already
    /// gives the concept rather than the game's spelling for it.
    #[serde(default)]
    pub blessing_grade: i64,
    #[serde(default)]
    pub empower: i64,
    /// Every skill she carried that is NOT her kit (`kit_skill_ids`):
    /// masteries, relic and blessing grants, and the skill a proc set gives —
    /// the only trace of an enemy's sets on a fight recorded before `pieces`.
    #[serde(default)]
    pub granted: Vec<i64>,
    /// Her pieces as the battle's setup handed them over — either side, the
    /// enemy's included. Empty on fights recorded before the setup was read.
    #[serde(default)]
    pub pieces: Vec<autopilot::battle::PieceView>,
    /// Her mastery ids, from the same setup.
    #[serde(default)]
    pub masteries: Vec<i64>,
    /// What her LEADER's aura added, in stat points by the engine's field
    /// names — a team's bonus, which a single champion's numbers leave out.
    /// `None` on a fight recorded before it was read;
    /// empty where the leader's aura gave her nothing.
    #[serde(default)]
    pub aura: Option<std::collections::BTreeMap<String, f64>>,
}

/// One row of `index.json`. Deliberately the digest itself: the index IS the
/// digests concatenated, so listing and filtering read ONE file.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveIndex {
    pub fights: Vec<FightDigest>,
}

/// The archive's folder name inside whichever directory holds it. One
/// spelling, because a move has to find the old one by the same name the
/// writer used.
pub const DIR_NAME: &str = "fight-archive";

/// The archive's directory, created on demand. `None` when there is nowhere
/// to put it — the archive then silently does nothing, exactly as the icon
/// index does, because a capture failure must never break a fight.
pub fn dir(parent: Option<&Path>) -> Option<PathBuf> {
    let d = parent?.join(DIR_NAME);
    std::fs::create_dir_all(&d).ok()?;
    Some(d)
}

/// Where fights go right now, given the backup folder and whether they are
/// being kept.
///
/// - Kept: inside the backup folder, so they travel with everything else.
/// - Not kept: a TEMP directory, wiped when the app closes ([`sweep_temp`]).
///   Recording never stops — the Battle page can still replay what this
///   session just captured — it simply leaves nothing behind.
pub fn resolve(work_dir: Option<&Path>, keep: bool) -> Option<PathBuf> {
    if keep {
        return dir(work_dir);
    }
    let d = std::env::temp_dir().join(TEMP_DIR_NAME);
    std::fs::create_dir_all(&d).ok()?;
    Some(d)
}

/// The throwaway archive's folder, under the OS temp dir. Named, not random,
/// so a session that died without running its cleanup is swept by the next
/// one rather than leaking a folder per crash.
const TEMP_DIR_NAME: &str = "ruestmeister-fights-temp";

/// Deletes the throwaway archive. Called when the app closes and again when
/// it starts, because a crash never gets to run the first one.
pub fn sweep_temp() {
    let d = std::env::temp_dir().join(TEMP_DIR_NAME);
    if d.exists() {
        match std::fs::remove_dir_all(&d) {
            Ok(()) => log::info!("fight archive: swept the temporary folder"),
            Err(e) => log::warn!("fight archive: could not sweep {}: {e}", d.display()),
        }
    }
}

/// What moving an archive (or a whole backup folder) did.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MoveReport {
    /// Files that landed in the new folder.
    pub moved: usize,
    /// Bytes those files hold — what the prompt counted, confirmed.
    pub bytes: u64,
    /// Files that could not be copied. The old folder is then LEFT ALONE:
    /// a partial move must never delete the only remaining copy.
    pub failed: usize,
    /// True when the old folder was removed — only ever after every file was
    /// verified in its new home.
    pub old_removed: bool,
}

/// Moves every file under `from` into `to`: copy, verify, then delete.
///
/// The order is the whole point. A move that deleted as it went would, on a
/// disconnected share or a full disk, leave the user with neither copy. So
/// nothing is removed until every file has been written AND its size checked
/// at the destination, and a single failure cancels the delete pass entirely
/// while keeping whatever did land — the new folder is then a copy, the old
/// one is untouched, and the user has lost nothing.
///
/// Existing files at the destination are skipped rather than overwritten:
/// pointing two PCs at one folder is the normal case, and the newer copy
/// there is not this machine's to discard.
///
/// `scope` names the top-level entries the caller OWNS, and nothing outside
/// them is read, copied or deleted. This is not a nicety: with no folder
/// named, the work folder resolves to the app's own data folder, which also
/// holds `config.toml`, the live `index.db`, the `sellfiles/` folder and
/// `icon-index/`. An unscoped walk would copy a SQLite file the app still has
/// open and then delete the original. `None` moves everything, for a folder
/// the caller knows is the app's alone.
pub fn move_tree(from: &Path, to: &Path, scope: Option<&[&str]>) -> std::io::Result<MoveReport> {
    let mut report = MoveReport::default();
    if !from.exists() {
        return Ok(report);
    }
    std::fs::create_dir_all(to)?;
    // One folder under two spellings (letter case, a mapped drive, a junction)
    // would find every file "already there" and then delete the only copy.
    if std::fs::canonicalize(from)? == std::fs::canonicalize(to)? {
        return Ok(report);
    }
    let mut copied: Vec<PathBuf> = Vec::new();
    for entry in walk_scoped(from, scope) {
        let Ok(rel) = entry.strip_prefix(from) else {
            continue;
        };
        let dest = to.join(rel);
        if let Some(parent) = dest.parent() {
            if std::fs::create_dir_all(parent).is_err() {
                report.failed += 1;
                continue;
            }
        }
        // Already there (the other PC's copy, or a re-run): leave it be and
        // count the source as dealt with, so the delete pass can still run.
        // Another file under the same name is no copy: the source stays.
        if dest.exists() {
            let size = |p: &Path| std::fs::metadata(p).map(|m| m.len()).ok();
            if size(&dest) == size(&entry) {
                copied.push(entry.clone());
            }
            continue;
        }
        match std::fs::copy(&entry, &dest) {
            // Verify by size before trusting it: a copy onto a full disk or a
            // dropped share can report Ok having written less than it read.
            Ok(n)
                if std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(0) == n
                    && std::fs::metadata(&entry).map(|m| m.len()).unwrap_or(u64::MAX) == n =>
            {
                report.moved += 1;
                report.bytes += n;
                copied.push(entry.clone());
            }
            _ => report.failed += 1,
        }
    }
    // ONLY now, and only if everything landed.
    if report.failed == 0 {
        for f in &copied {
            let _ = std::fs::remove_file(f);
        }
        match scope {
            // Scoped: prune only inside the entries we own, and never `from`
            // itself — it is a folder we share with the rest of the app.
            Some(names) => {
                for name in names {
                    let sub = from.join(name);
                    if sub.is_dir() {
                        prune_empty_dirs(&sub);
                    }
                }
                report.old_removed = names.iter().all(|n| !from.join(n).exists());
            }
            None => {
                prune_empty_dirs(from);
                report.old_removed = !from.exists();
            }
        }
    }
    Ok(report)
}

/// Every FILE under `root`, depth first. Its own walker because the archive
/// is a flat-ish tree and pulling a crate in for it is not worth the weight.
///
/// `scope` restricts it to those top-level entries of `root`; anything else
/// under `root` is not even read. `None` walks the lot. See [`move_tree`] for
/// why that distinction matters when `root` is the app's own data folder.
fn walk_scoped(root: &Path, scope: Option<&[&str]>) -> Vec<PathBuf> {
    walk_sized(root, scope).into_iter().map(|(p, _)| p).collect()
}

/// [`walk_scoped`] with each file's size. The kind and size come off the
/// directory listing itself (`DirEntry::file_type` / `metadata`, which on
/// Windows the listing already carries) — not a second stat per file.
fn walk_sized(root: &Path, scope: Option<&[&str]>) -> Vec<(PathBuf, u64)> {
    let mut out = Vec::new();
    let mut stack: Vec<PathBuf> = Vec::new();
    match scope {
        // A scoped entry may be a FILE (the sync copy), which the loop below
        // only ever finds by reading a directory — so take those here.
        Some(names) => {
            for n in names {
                let p = root.join(n);
                match std::fs::metadata(&p) {
                    Ok(m) if m.is_dir() => stack.push(p),
                    Ok(m) => out.push((p, m.len())),
                    Err(_) => {}
                }
            }
        }
        None => stack.push(root.to_path_buf()),
    }
    while let Some(d) = stack.pop() {
        let Ok(rd) = std::fs::read_dir(&d) else {
            continue;
        };
        for e in rd.flatten() {
            let Ok(ft) = e.file_type() else {
                continue;
            };
            let p = e.path();
            // A link to a folder is walked as the folder it names, as before.
            if ft.is_dir() || (ft.is_symlink() && p.is_dir()) {
                stack.push(p);
            } else {
                let len = e.metadata().map(|m| m.len()).unwrap_or(0);
                out.push((p, len));
            }
        }
    }
    out
}

/// Removes the directories a move emptied, deepest first, and `root` itself
/// when nothing is left. Never touches a directory that still holds anything.
fn prune_empty_dirs(root: &Path) {
    let mut dirs = vec![root.to_path_buf()];
    let mut all = Vec::new();
    while let Some(d) = dirs.pop() {
        let Ok(rd) = std::fs::read_dir(&d) else {
            continue;
        };
        for e in rd.flatten() {
            if e.file_type().is_ok_and(|t| t.is_dir()) {
                let p = e.path();
                dirs.push(p.clone());
                all.push(p);
            }
        }
    }
    // Deepest first, so a parent is only tried once its children are gone.
    all.sort_by_key(|p| std::cmp::Reverse(p.components().count()));
    for d in all {
        let _ = std::fs::remove_dir(&d);
    }
    let _ = std::fs::remove_dir(root);
}

/// What a folder holds, for the move prompt: how many files and how big.
/// Counted before asking, because "move 2,140 files (1.4 GB)?" is a different
/// question from "move your work?".
///
/// `scope` is [`move_tree`]'s, and for the same reason: the prompt must count
/// exactly what the move will touch, or it quotes the user a size that
/// includes files nothing is going to move.
pub fn measure_scoped(dir: &Path, scope: Option<&[&str]>) -> (usize, u64) {
    let files = walk_sized(dir, scope);
    let bytes = files.iter().map(|(_, n)| n).sum();
    (files.len(), bytes)
}

/// Everything under `dir`, unscoped — for a folder that is the app's alone
/// (the fight archive itself).
pub fn measure(dir: &Path) -> (usize, u64) {
    measure_scoped(dir, None)
}

/// A fight's archive key: sortable by time, unique per fight, and readable
/// enough that a human scanning the folder can find one. Time first so the
/// directory sorts chronologically without reading any file.
pub fn key_for(started_ms: u64, stage_id: i64) -> String {
    format!("{started_ms:013}-stage{stage_id}")
}

fn index_path(dir: &Path) -> PathBuf {
    dir.join("index.json")
}

/// What `index.json` looked like (length, last write) when this process last
/// read or wrote it. `None` = no file there.
type Stamp = Option<appconfig::FileMark>;

fn stamp_of(dir: &Path) -> Stamp {
    appconfig::FileMark::of(&index_path(dir)).ok()
}

/// One archive's index as this process holds it.
struct Cached {
    index: ArchiveIndex,
    stamp: Stamp,
}

/// THE ONE COPY of each archive's index, by folder, and the lock every read
/// and every change of it goes through.
///
/// WHY it exists. The index is one file of every row (megabytes at the
/// default cap), and two kinds of caller used to read, change and rewrite it
/// on their own: `archive()`, once per fight on a thread of its own, and the
/// list, which prunes. Whichever wrote second wrote back the copy it had read
/// before the other's change — a lost row, and with it a fight whose two
/// files sat on disk that no list would ever show again. Behind one lock the
/// read-modify-write is one step, and a list costs no disk IO at all.
///
/// The file can still change under us — another PC writing through a synced
/// folder, a maintainer editing it. One `metadata()` per access compares its
/// length and write time with what we last saw, and only a difference reloads.
static CACHE: std::sync::Mutex<std::collections::BTreeMap<PathBuf, Cached>> =
    std::sync::Mutex::new(std::collections::BTreeMap::new());

fn cache() -> std::sync::MutexGuard<'static, std::collections::BTreeMap<PathBuf, Cached>> {
    // A panic while holding it leaves a whole map behind; the next reader
    // re-checks the file anyway.
    CACHE.lock().unwrap_or_else(|e| e.into_inner())
}

/// The archive in `dir` as it stands, loaded on first use and whenever the
/// file changed behind our back. The FIRST load in a process also takes back
/// any fight the index lost ([`recover_orphans`]).
fn current<'a>(
    cache: &'a mut std::collections::BTreeMap<PathBuf, Cached>,
    dir: &Path,
) -> &'a mut Cached {
    use std::collections::btree_map::Entry;
    let now = stamp_of(dir);
    match cache.entry(dir.to_path_buf()) {
        Entry::Occupied(e) => {
            let c = e.into_mut();
            if c.stamp != now {
                reload(dir, c, false);
            }
            c
        }
        Entry::Vacant(v) => {
            let c = v.insert(Cached { index: ArchiveIndex::default(), stamp: None });
            reload(dir, c, true);
            c
        }
    }
}

fn reload(dir: &Path, c: &mut Cached, first: bool) {
    let (mut index, mut changed) = load_index(dir);
    if first {
        changed |= recover_orphans(dir, &mut index) > 0;
    }
    c.index = index;
    c.stamp = stamp_of(dir);
    if changed {
        if let Err(e) = persist(dir, c) {
            log::warn!("fight archive: could not write the migrated index: {e}");
        }
    }
}

/// Writes the held index and remembers what the file now looks like. On a
/// failed write the held copy stays the truth — the next write carries it.
fn persist(dir: &Path, c: &mut Cached) -> std::io::Result<()> {
    let written = write_index(dir, &c.index);
    c.stamp = stamp_of(dir);
    written
}

/// Forgets every held index — the archive was re-pointed, or its files moved.
/// The next access loads from disk (and recovers) afresh.
pub fn forget_all() {
    cache().clear();
}

/// Where, when and how each archived fight ended — the rows' few fields the
/// board model joins its boards to, without cloning the whole index.
pub struct Outcome {
    pub key: String,
    pub stage_id: i64,
    pub started_ms: u64,
    pub victory: Option<bool>,
}

pub fn outcomes(dir: &Path) -> Vec<Outcome> {
    let mut cache = cache();
    current(&mut cache, dir)
        .index
        .fights
        .iter()
        .map(|f| Outcome {
            key: f.key.clone(),
            stage_id: f.stage_id,
            started_ms: f.started_ms,
            victory: f.victory,
        })
        .collect()
}

/// A snapshot of the archive's index, through the one held copy — the
/// usage record's one-time fill reads it (`usage.rs`).
pub fn read_index(dir: &Path) -> ArchiveIndex {
    let mut cache = cache();
    current(&mut cache, dir).index.clone()
}

/// Reads the index from disk, or an empty one when it is missing or
/// unreadable — a corrupt index costs the LIST, never the fights themselves:
/// the first load re-indexes them from their digest files
/// ([`recover_orphans`]), and the next write rebuilds the file.
///
/// THE LOADER: the one code that sees an older digest shape. It runs the
/// steps ([`migrate_row`]) on the raw rows and says whether one changed
/// anything, so the caller writes the live shape back and the next read has
/// nothing to do. Only [`current`] calls it.
fn load_index(dir: &Path) -> (ArchiveIndex, bool) {
    let Some(mut raw) = std::fs::read_to_string(index_path(dir))
        .ok()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
    else {
        return (ArchiveIndex::default(), false);
    };
    let mut changed = false;
    if let Some(rows) = raw.get_mut("fights").and_then(|f| f.as_array_mut()) {
        for row in rows {
            changed |= migrate_row(dir, row);
        }
    }
    (serde_json::from_value(raw).unwrap_or_default(), changed)
}

/// Every step, in order, on one raw digest — an index row or a recovered
/// `<key>.digest.json` alike. True if any changed it.
fn migrate_row(dir: &Path, row: &mut serde_json::Value) -> bool {
    let mut changed = builds_per_slot(row);
    changed |= bytes_measured(dir, row);
    changed |= pace_on_the_boss_clock(row);
    changed |= boss_pace_retired(row);
    changed
}

/// Takes back every fight whose two files are on disk but whose row is not
/// in the index: `<key>.digest.json` IS that row, written beside the capture
/// for exactly this. Run once per folder per process (the first load), and
/// returns how many came back.
///
/// Rows went missing when the list and a write could still overwrite each
/// other's index; a corrupt or hand-deleted index loses them all the same
/// way. A capture with no digest beside it has nothing to say who fought, so
/// it stays unlisted.
fn recover_orphans(dir: &Path, index: &mut ArchiveIndex) -> usize {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return 0;
    };
    let mut known: BTreeSet<String> = index.fights.iter().map(|f| f.key.clone()).collect();
    let mut found = Vec::new();
    for e in rd.flatten() {
        let name = e.file_name();
        let Some(name) = name.to_str() else { continue };
        if is_stale_temp(&e, name) {
            let _ = std::fs::remove_file(e.path());
            continue;
        }
        // A capture packed or not; a fight caught mid-pack has both, and
        // `known` takes it once.
        let Some(key) = capture_key(name) else {
            continue;
        };
        if key == "index" || key.ends_with(".digest") || !known.insert(key.to_string()) {
            continue;
        }
        let Some(mut raw) = std::fs::read_to_string(dir.join(format!("{key}.digest.json")))
            .ok()
            .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        else {
            continue;
        };
        migrate_row(dir, &mut raw);
        match serde_json::from_value::<FightDigest>(raw) {
            Ok(d) if d.key == key => found.push(d),
            _ => {}
        }
    }
    let n = found.len();
    if n > 0 {
        log::info!("fight archive: re-indexed {n} fights the index had lost");
        index.fights.extend(found);
        index.fights.sort_by_key(|f| f.started_ms);
    }
    n
}

/// A temp file a crash left behind — the index's ([`write_index`]), a
/// capture's or a digest's ([`archive`], [`compress_old`]): every one is
/// `<file>.json….<pid>.<seq>.tmp` (`appconfig::write_atomic`). Only an OLD
/// one: a young one may be another instance's write in flight.
fn is_stale_temp(e: &std::fs::DirEntry, name: &str) -> bool {
    name.contains(".json.")
        && name.ends_with(".tmp")
        && e.metadata()
            .ok()
            .and_then(|m| m.modified().ok())
            .and_then(|t| t.elapsed().ok())
            .is_some_and(|age| age > std::time::Duration::from_secs(600))
}

// A row carries its own footprint (`bytes`), so the byte cap sums
// the index rather than stating both files of every fight on every write. A
// row from before has none; it is measured once, here, off its two files.
/// Fills a row's missing `bytes` from the files on disk. True if it did.
fn bytes_measured(dir: &Path, row: &mut serde_json::Value) -> bool {
    use serde_json::Value;
    let had = row.get("bytes").and_then(Value::as_u64);
    if had.is_some_and(|b| b > 0) {
        return false;
    }
    let Some(key) = row.get("key").and_then(Value::as_str) else {
        return false;
    };
    let n = fight_bytes(dir, key);
    // A 0 that is still 0 (both files gone) is not a change worth a write.
    if had.is_some() && n == 0 {
        return false;
    }
    let Some(o) = row.as_object_mut() else {
        return false;
    };
    o.insert("bytes".to_string(), Value::from(n));
    true
}
// `pace` counted boss turns as the most turns ANY enemy took, so
// adds that act more often than the boss ran its clock ahead of the live
// graph's (the enemy with the most HP). The digest cannot recount them — the
// HP is in the capture — so the old samples are dropped.
/// Drops one digest row's `pace`. True if it had one.
fn pace_on_the_boss_clock(row: &mut serde_json::Value) -> bool {
    row.as_object_mut().is_some_and(|o| o.remove("pace").is_some())
}

// `bossPace` was kept for a guess that would learn a place's
// shape from past fights; nothing read it, so it is no longer kept.
/// Drops one digest row's `bossPace`. True if it had one.
fn boss_pace_retired(row: &mut serde_json::Value) -> bool {
    row.as_object_mut().is_some_and(|o| o.remove("bossPace").is_some())
}

// A digest's gear and setups were maps keyed by hero TYPE id, so
// two copies of one champion shared one entry. They are lists parallel to the
// board's type ids now. An old row's map entry goes to every slot of its type
// — the one build that row still knows.
/// Turns one digest row's per-type maps into per-slot lists. True if it did.
fn builds_per_slot(row: &mut serde_json::Value) -> bool {
    use serde_json::Value;
    let ids = |k: &str| -> Vec<String> {
        row.get(k)
            .and_then(Value::as_array)
            .map(|a| a.iter().map(|v| v.to_string()).collect())
            .unwrap_or_default()
    };
    let (allies, enemies) = (ids("allyTypeIds"), ids("enemyTypeIds"));
    let Some(o) = row.as_object_mut() else { return false };
    let mut changed = false;
    for (field, slots, none) in [
        ("allyGear", &allies, Value::Object(Default::default())),
        ("allySetup", &allies, Value::Null),
        ("enemySetup", &enemies, Value::Null),
    ] {
        let Some(Value::Object(by_type)) = o.get(field) else { continue };
        let list = if by_type.is_empty() {
            Vec::new()
        } else {
            slots.iter().map(|t| by_type.get(t).cloned().unwrap_or_else(|| none.clone())).collect()
        };
        o.insert(field.to_string(), Value::Array(list));
        changed = true;
    }
    changed
}

/// Writes the index ATOMICALLY (`appconfig::write_atomic`: a temp file of its
/// own beside it, flushed, then renamed over `index.json`). The file is
/// megabytes, written every fight a farm plays, and may sit in a synced
/// folder; written in place, a crash, a full disk or a sync client reading
/// mid-write saw half an index — which reads as an empty one. Compact, because nothing reads it by eye that
/// cannot pretty-print it, and it is the one file rewritten per fight.
fn write_index(dir: &Path, index: &ArchiveIndex) -> std::io::Result<()> {
    let json = serde_json::to_vec(index).map_err(std::io::Error::other)?;
    appconfig::write_atomic(&index_path(dir), &json)
}

/// Drops the oldest fights until the archive fits BOTH caps (`keep` fights and
/// `max_mb` megabytes), deleting both files of each, and returns the surviving
/// index.
///
/// TEST-ONLY: it is how a test drives the full prune — the one `archive()`
/// runs on every write — without archiving a fight to get there.
#[cfg(test)]
pub fn prune_and_read(dir: &Path, keep: Keep, max_mb: u64) -> ArchiveIndex {
    let mut cache = cache();
    let c = current(&mut cache, dir);
    if prune_index_only(dir, &mut c.index, keep, max_mb, None) > 0 {
        let _ = persist(dir, c);
    }
    c.index.clone()
}

/// The archived fights matching `filter`, NEWEST first — off the held index,
/// so a list does no disk IO at all (one `metadata()` to see the file has not
/// changed under us).
///
/// The COUNT caps are applied when one binds — a cap was lowered since the
/// last write — and only then is anything deleted and the index written.
/// Nothing else can be pruned here: the byte cap and a farm run's duplicates
/// are both enforced on every write, the only moment the archive grows, so
/// a read has nothing else to correct.
///
/// One PAGE of them: `limit` fights after the first `offset` (a menu reads
/// the archive a page at a time). Only the page is cloned.
pub fn list_page(
    dir: &Path,
    keep: Keep,
    filter: &FightFilter,
    offset: usize,
    limit: usize,
) -> Vec<FightDigest> {
    let mut cache = cache();
    let c = current(&mut cache, dir);
    if count_overage(&c.index.fights, keep) != [0, 0]
        && prune_index_only(dir, &mut c.index, keep, 0, None) > 0
    {
        if let Err(e) = persist(dir, c) {
            log::warn!("fight archive: could not write the pruned index: {e}");
        }
    }
    let mut rows: Vec<&FightDigest> = c.index.fights.iter().filter(|d| filter.matches(d)).collect();
    rows.sort_by(|a, b| b.started_ms.cmp(&a.started_ms));
    // A page read clones its page only, never the whole archive per page.
    rows.into_iter().skip(offset).take(limit).cloned().collect()
}

/// Every page of [`list_page`] — the tests' whole list.
#[cfg(test)]
fn list(dir: &Path, keep: Keep, filter: &FightFilter) -> Vec<FightDigest> {
    list_page(dir, keep, filter, 0, usize::MAX)
}

/// Per pool, how many fights are over its count cap; `[other, arena]`. The
/// one reading of the count caps: what a list checks before it would prune,
/// and where [`prune_index_only`] starts counting from.
fn count_overage(fights: &[FightDigest], keep: Keep) -> [usize; 2] {
    let arena = fights.iter().filter(|f| gamelink::place::stage_is_pvp(f.stage_id)).count();
    [
        (fights.len() - arena).saturating_sub(keep.fights.max(1)),
        arena.saturating_sub(keep.arena.max(1)),
    ]
}

/// A fight's files: its capture — packed, and plain until [`compress_old`]
/// reaches it — its digest, and its Best move search trees where any were
/// recorded ([`trees_path`]). Everything that removes, measures or moves a
/// fight goes through this list, so a fight's trees go where it goes.
fn fight_files(dir: &Path, key: &str) -> [PathBuf; 4] {
    [
        capture_path(dir, key),
        plain_capture_path(dir, key),
        dir.join(format!("{key}.digest.json")),
        trees_path(dir, key),
    ]
}

/// A fight's Best move search trees (`search_tree.rs`): one zstd frame per
/// searched turn, each one tree as a line of JSON, appended as the fight is
/// played ([`append_tree`]). Named by when the fight began alone, never its
/// stage: a fight's key names the stage its first turn with a setup read,
/// and a tree saved before that turn was recorded would sit under another
/// key than its fight, and be taken for an orphan.
/// Not `.json.zst`: a capture's name, which [`capture_key`] would take it for.
pub fn trees_path(dir: &Path, key: &str) -> PathBuf {
    dir.join(format!("{}{TREES_EXT}", started_of(key)))
}
const TREES_EXT: &str = ".trees.zst";

/// When a fight began, as its key spells it (`key_for`'s first part).
pub fn started_of(key: &str) -> &str {
    key.split_once("-stage").map_or(key, |(ms, _)| ms)
}

/// The zstd skippable frame before each tree that holds its name
/// (`SearchTreeDoc.at`): listing a fight's trees walks the frame headers
/// and unpacks nothing ([`tree_names`]); a decoder skips it unread.
const NAME_FRAME: u32 = 0x184D_2A5E;

/// Adds one tree, named `name`, to its fight's file: a frame of its own, so
/// nothing written before is read or rewritten — after a skippable frame
/// with its name ([`NAME_FRAME`]). A frame cut short by a crash is the
/// file's last; [`read_trees`] keeps every tree before it.
pub fn append_tree(dir: &Path, key: &str, name: &str, tree_json: &str) -> std::io::Result<()> {
    use std::io::Write;
    let mut line = tree_json.to_owned();
    line.push('\n');
    let mut out = Vec::with_capacity(tree_json.len() / 4);
    out.extend_from_slice(&NAME_FRAME.to_le_bytes());
    out.extend_from_slice(&(name.len() as u32).to_le_bytes());
    out.extend_from_slice(name.as_bytes());
    out.extend_from_slice(&pack(line.as_bytes())?);
    std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(trees_path(dir, key))?
        .write_all(&out)
}

/// A fight's trees as lines of JSON, in the order they were written; empty
/// where it has none. Stops at a frame it cannot read (see [`append_tree`]).
pub fn read_trees(dir: &Path, key: &str) -> Vec<String> {
    use std::io::BufRead;
    let Ok(file) = std::fs::File::open(trees_path(dir, key)) else {
        return Vec::new();
    };
    let Ok(dec) = zstd::stream::read::Decoder::new(file) else {
        return Vec::new();
    };
    std::io::BufReader::new(dec).lines().map_while(Result::ok).filter(|l| !l.is_empty()).collect()
}

/// The names of a fight's trees, in the order they were written, off the
/// frames' headers alone ([`NAME_FRAME`]); a frame cut short ends the list.
/// None where a tree has no name frame (a file of the first builds): the
/// caller reads the trees whole for their names.
pub fn tree_names(dir: &Path, key: &str) -> Option<Vec<String>> {
    let Ok(bytes) = std::fs::read(trees_path(dir, key)) else {
        return Some(Vec::new());
    };
    let word = |at: usize| -> Option<u32> {
        Some(u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?))
    };
    let mut names = Vec::new();
    let mut name: Option<String> = None;
    let mut at = 0;
    while let Some(magic) = word(at) {
        if magic & 0xFFFF_FFF0 == 0x184D_2A50 {
            let Some(len) = word(at + 4) else { break };
            let Some(body) = bytes.get(at + 8..at + 8 + len as usize) else { break };
            if magic == NAME_FRAME {
                name = Some(String::from_utf8_lossy(body).into_owned());
            }
            at += 8 + len as usize;
            continue;
        }
        let Ok(size) = zstd::zstd_safe::find_frame_compressed_size(&bytes[at..]) else {
            break;
        };
        names.push(name.take()?);
        at += size;
    }
    Some(names)
}

/// The keys of every fight in `dir` that has a trees file — when it began
/// ([`started_of`]), all a trees file is named by. A file of the first
/// builds, named by the whole key, is renamed to that here.
pub fn trees_started(dir: &Path) -> Vec<String> {
    std::fs::read_dir(dir)
        .map(|rd| {
            rd.flatten()
                .filter_map(|e| {
                    let name = e.file_name().to_string_lossy().into_owned();
                    let stem = name.strip_suffix(TREES_EXT)?;
                    if stem.bytes().all(|b| b.is_ascii_digit()) && !stem.is_empty() {
                        return Some(stem.to_owned());
                    }
                    // Named by the whole key before.
                    if !is_fight_key(stem) {
                        return None;
                    }
                    let started = started_of(stem).to_owned();
                    let to = trees_path(dir, stem);
                    if to.exists() || std::fs::rename(e.path(), &to).is_err() {
                        return None;
                    }
                    Some(started)
                })
                .collect()
        })
        .unwrap_or_default()
}

/// A capture's file name after its key, in each shape it was ever stored:
/// packed (live) and plain (older, until [`compress_old`] packs it).
const CAPTURE_EXT: &str = crate::zpack::PACKED_EXT;
const PLAIN_CAPTURE_EXT: &str = crate::zpack::PLAIN_EXT;

/// The key of a capture still plain, off its file name.
fn old_capture_key(name: &str) -> Option<&str> {
    name.strip_suffix(PLAIN_CAPTURE_EXT)
}

/// The key of a capture in any shape, off its file name. Also matches
/// `index.json` and the digests: a caller tells those apart.
fn capture_key(name: &str) -> Option<&str> {
    name.strip_suffix(CAPTURE_EXT).or_else(|| old_capture_key(name))
}

/// Where a fight's capture is: its JSON, zstd-packed.
fn capture_path(dir: &Path, key: &str) -> PathBuf {
    dir.join(format!("{key}{CAPTURE_EXT}"))
}

use crate::zpack::pack;

// Captures were stored as plain JSON. `compress_old` repacks each
// one in the background; until it does, `open_fight` reads it as it is.
/// Where a capture written before packing is.
fn plain_capture_path(dir: &Path, key: &str) -> PathBuf {
    dir.join(format!("{key}{PLAIN_CAPTURE_EXT}"))
}

pub(crate) fn remove_fight_files(dir: &Path, key: &str) {
    for f in fight_files(dir, key) {
        let _ = std::fs::remove_file(f);
    }
}

/// A fight's footprint on disk (capture + digest + trees), measured. Missing files
/// count as 0. Only the loader's backfill asks; a live row knows its `bytes`.
fn fight_bytes(dir: &Path, key: &str) -> u64 {
    fight_files(dir, key).iter().filter_map(|f| std::fs::metadata(f).ok()).map(|m| m.len()).sum()
}

/// How many of the OLDEST fights must go for the archive to fit `max_mb`.
/// Counts newest-first and stops at the budget, because the newest fights are
/// the ones a question is usually about. `protect` never counts as droppable.
/// Sums the rows' own `bytes` — no file is stated.
fn over_budget_count(index: &ArchiveIndex, max_mb: u64, protect: Option<&str>) -> usize {
    if max_mb == 0 {
        return 0;
    }
    let budget = max_mb.saturating_mul(1024 * 1024);
    let mut used: u64 = 0;
    let mut fits = 0usize;
    for f in index.fights.iter().rev() {
        let bytes = f.bytes;
        // The just-written fight is kept whatever it costs — reporting success
        // for a fight we then deleted is the one outcome worth avoiding.
        if protect == Some(f.key.as_str()) {
            used = used.saturating_add(bytes);
            fits += 1;
            continue;
        }
        if used.saturating_add(bytes) > budget {
            break;
        }
        used = used.saturating_add(bytes);
        fits += 1;
    }
    index.fights.len().saturating_sub(fits)
}

/// The archive's COUNT caps, one per pool: arena battles (SSOT
/// `areas.pvpAreas`: Classic, Tag Team, Live Arena, Siege) and everything
/// else. Apart because an arena evening is dozens of short battles that would
/// otherwise push the dungeon runs out, and the arena model learns from a
/// long history of its own.
#[derive(Clone, Copy, Debug)]
pub struct Keep {
    pub fights: usize,
    pub arena: usize,
}

impl Keep {
    pub fn of(r: &appconfig::Recorder) -> Self {
        Self { fights: r.max_fights, arena: r.max_arena_fights }
    }

    #[cfg(test)]
    pub fn all(n: usize) -> Self {
        Self { fights: n, arena: n }
    }
}

/// Drops the oldest fights from `index` (deleting both files of each) but does
/// NOT write the index — the caller does, so a caller that is about to write
/// anyway writes once. `protect` is a key that must survive regardless of its
/// age; see [`archive`].
///
/// Three caps, whichever binds first: `keep.fights` other fights,
/// `keep.arena` arena battles and `max_mb` megabytes for both — and, before
/// any, a farm run's own duplicates (`farm_surplus`).
fn prune_index_only(
    dir: &Path,
    index: &mut ArchiveIndex,
    keep: Keep,
    max_mb: u64,
    protect: Option<&str>,
) -> usize {
    // Sort before measuring: "the oldest" must mean the same thing to both
    // caps, and the byte walk below counts from the newest end. `farm_surplus`
    // reads runs as consecutive stretches, so it needs this order too.
    index.fights.sort_by_key(|f| f.started_ms);
    // Farm duplicates go BEFORE the caps are measured, so an evening of
    // farming cannot push older, different fights out through the count cap.
    let surplus = farm_surplus(&index.fights);
    let before = index.fights.len();
    index.fights.retain(|f| {
        // `protect` is the run's newest, which the rule keeps anyway; stated
        // so a later rule change cannot make a write delete what it wrote.
        let keep_it = !surplus.contains(&f.key) || protect == Some(f.key.as_str());
        if !keep_it {
            remove_fight_files(dir, &f.key);
        }
        keep_it
    });
    let dropped_farm = before - index.fights.len();
    let by_bytes = over_budget_count(index, max_mb, protect);
    let arena: Vec<bool> =
        index.fights.iter().map(|f| gamelink::place::stage_is_pvp(f.stage_id)).collect();
    // Per pool, how many of its oldest are over its cap; `[other, arena]`.
    let mut over = count_overage(&index.fights, keep);
    // Oldest first: the byte cap takes the oldest overall, and each one taken
    // counts toward its own pool's cap too.
    let mut drop: Vec<bool> = (0..index.fights.len())
        .map(|i| {
            let left = &mut over[arena[i] as usize];
            let d = i < by_bytes || *left > 0;
            if d {
                *left = left.saturating_sub(1);
            }
            d
        })
        .collect();
    // A fight we just wrote is never dropped by its own write: archiving a
    // capture older than everything in a full archive would otherwise delete
    // the two files it had just created and still report success. The victim
    // is instead the oldest of its pool that ISN'T protected.
    if let Some(p) = protect.and_then(|key| index.fights.iter().position(|f| f.key == key)) {
        if drop[p] {
            drop[p] = false;
            if let Some(v) = (0..drop.len()).find(|&i| i != p && !drop[i] && arena[i] == arena[p]) {
                drop[v] = true;
            }
        }
    }
    let mut at = 0;
    let mut dropped = 0;
    index.fights.retain(|f| {
        let d = drop[at];
        at += 1;
        if d {
            remove_fight_files(dir, &f.key);
            dropped += 1;
        }
        !d
    });
    dropped + dropped_farm
}

/// How many of a farm run's newest fights survive whatever they are — what
/// "normal" looks like NOW drifts as an account grows, and the first, the
/// losses and the bests alone read faster than the team is.
const FARM_RECENT_KEPT: usize = 5;

/// ONE FARM RUN: consecutive fights of the same team, place, enemies and gear.
///
/// GEAR is in it because turn counts only compare
/// within one loadout — stricter than the menu's `seedKey`, which leaves gear
/// out so a re-gear does not scatter the picker. ENEMIES are in it because
/// every arena battle shares one stage id; with them an arena fight is a run
/// of one and is never pruned.
///
/// `None` for a capture with no team: it belongs to no run, as in `seedKey`.
fn farm_run_key(d: &FightDigest) -> Option<String> {
    if d.ally_type_ids.is_empty() {
        return None;
    }
    let team = d.ally_type_ids.iter().map(i64::to_string).collect::<Vec<_>>().join(",");
    let foes = d.enemy_type_ids.iter().map(i64::to_string).collect::<Vec<_>>().join(",");
    // Per slot, parallel to `team`; a `BTreeMap` fingerprints the same
    // whatever its key order.
    let gear = d
        .ally_gear
        .iter()
        .map(|slots| {
            let worn =
                slots.iter().map(|(s, id)| format!("{s}={id}")).collect::<Vec<_>>().join(".");
            format!("[{worn}]")
        })
        .collect::<Vec<_>>()
        .join(";");
    Some(format!("{}:{team}:vs{foes}:g{gear}", d.stage_id))
}

/// The keys a farm run does NOT need: all but its FIRST fight, every LOSS or
/// unread outcome, every NEW BEST (strictly fewer turns — the only measure)
/// and the last [`FARM_RECENT_KEPT`].
///
/// `fights` must be sorted oldest-first.
fn farm_surplus(fights: &[FightDigest]) -> BTreeSet<String> {
    let mut drop = BTreeSet::new();
    let mut run: Vec<&FightDigest> = Vec::new();
    let mut key: Option<String> = None;
    let settle = |run: &mut Vec<&FightDigest>, drop: &mut BTreeSet<String>| {
        // Only the stretch before the newest `FARM_RECENT_KEPT` is judged.
        let judged = run.len().saturating_sub(FARM_RECENT_KEPT);
        let mut best = usize::MAX;
        for (i, f) in run[..judged].iter().enumerate() {
            // An unread outcome is no evidence of an ordinary win: kept.
            let odd = f.victory != Some(true);
            let improved = f.turns < best;
            best = best.min(f.turns);
            if i > 0 && !odd && !improved {
                drop.insert(f.key.clone());
            }
        }
        run.clear();
    };
    for f in fights {
        let this = farm_run_key(f);
        // A teamless capture closes the run before it and joins none.
        if this.is_none() {
            settle(&mut run, &mut drop);
            key = None;
            continue;
        }
        if this != key {
            settle(&mut run, &mut drop);
            key = this;
        }
        run.push(f);
    }
    settle(&mut run, &mut drop);
    drop
}

/// Writes one finished fight: the full capture, its digest, and the updated
/// index; then prunes to `keep`. Returns the fight's key.
///
/// `fight_json` is the already-serialized [`crate::Fight`] — passed as a
/// string so this module stays free of the recorder's types and can be tested
/// without constructing a battle.
///
/// The two files are written OUTSIDE the index lock (they are this fight's
/// alone); the row goes in under it, so a list or another fight's write can
/// never write back an index that lacks it.
pub fn archive(
    dir: &Path,
    mut digest: FightDigest,
    fight_json: &str,
    keep: Keep,
    max_mb: u64,
) -> std::io::Result<String> {
    let key = digest.key.clone();
    let packed = pack(fight_json.as_bytes())?;
    // A re-archived key's older capture would otherwise be repacked over
    // this one by `compress_old`. Removed BEFORE the write and under the
    // lock its rename-and-remove holds: a pass that read the old file then
    // either finished before (and this write lands over it) or finds it gone.
    {
        let _held = cache();
        let _ = std::fs::remove_file(plain_capture_path(dir, &key));
    }
    appconfig::write_atomic(&capture_path(dir, &key), &packed)?;
    // The row's footprint, off the bytes in hand rather than a stat: the
    // packed capture's length, plus the digest's own (counted with the
    // capture's length in it, so it is off by at most a digit or two).
    // Its search trees were written as it was fought, so they are on disk
    // already and count as part of it.
    digest.bytes =
        packed.len() as u64 + std::fs::metadata(trees_path(dir, &key)).map_or(0, |m| m.len());
    let to_json = |d: &FightDigest| {
        serde_json::to_string(d)
            .map_err(|e| std::io::Error::new(std::io::ErrorKind::InvalidData, e))
    };
    digest.bytes += to_json(&digest)?.len() as u64;
    // The RECOVERY copy of the row (`recover_orphans`): what puts this fight
    // back in the index should the index ever lose it.
    appconfig::write_atomic(&dir.join(format!("{key}.digest.json")), to_json(&digest)?.as_bytes())?;
    let mut cache = cache();
    let c = current(&mut cache, dir);
    // A re-archived key replaces its row rather than doubling it.
    c.index.fights.retain(|f| f.key != key);
    c.index.fights.push(digest);
    // Prune without writing, then write ONCE — and never prune away the fight
    // this call just wrote. The index is a whole file rewrite, so writing it
    // twice per archived fight was megabytes of pointless IO at the default
    // cap; and unlike the list's own write, this one reports its error.
    prune_index_only(dir, &mut c.index, keep, max_mb, Some(&key));
    persist(dir, c)?;
    Ok(key)
}

/// Loads one archived fight's raw JSON — what a test reads a capture back
/// with. The app opens captures through [`open_fight`].
#[cfg(test)]
pub fn load_fight(dir: &Path, key: &str) -> Option<String> {
    let mut text = String::new();
    std::io::Read::read_to_string(&mut open_fight(dir, key)?, &mut text).ok()?;
    Some(text)
}

/// One archived fight's capture opened as a reader of its JSON — unpacked
/// as it is read, for a caller that parses it straight off the file rather
/// than holding a copy of the text.
pub fn open_fight(dir: &Path, key: &str) -> Option<Box<dyn std::io::Read + Send>> {
    use std::io::BufReader;
    type Reader = Box<dyn std::io::Read + Send>;
    // Outer buffer on the packed one: a JSON parser reads a byte at a time.
    let packed = || -> Option<Reader> {
        let f = std::fs::File::open(capture_path(dir, key)).ok()?;
        Some(Box::new(BufReader::new(zstd::stream::read::Decoder::new(f).ok()?)))
    };
    let plain = || -> Option<Reader> {
        let f = std::fs::File::open(plain_capture_path(dir, key)).ok()?;
        Some(Box::new(BufReader::new(f)))
    };
    // Packed again last: `compress_old` may have repacked it meanwhile.
    packed().or_else(plain).or_else(packed)
}

/// Packs every capture still plain (`<key>.json`, the shape before
/// packing) into `<key>.json.zst`, one file at a time, newest first. Blocking and slow
/// on an old archive (gigabytes): run it on a thread of its own
/// ([`compress_old_in_background`]). One pass per folder at a time; a
/// second call for a folder whose pass runs returns at once, while one for
/// another folder (a re-point) starts its own.
///
/// A close or a crash at ANY point loses nothing, because the old file is
/// removed only once the packed one is complete on disk:
/// - the packed bytes are unpacked again in memory and compared with the
///   original JSON before anything is written;
/// - they are written atomically (temp file, flushed, renamed), so a crash
///   mid-write leaves the old file and a temp file the next load sweeps;
/// - a crash between the rename and the removal leaves both files: the
///   reader takes the packed one, and the next pass packs it again and
///   removes the old one.
///
/// The rename and the removal happen under the archive's lock, after
/// checking the old file is still the one that was read: a prune that ran
/// meanwhile deletes under that same lock, and nothing is written back
/// behind it.
///
/// Last, every row's `bytes` is measured again — packing shrank them, and a
/// pass cut short by a crash is corrected by the next.
pub fn compress_old(dir: &Path) {
    static RUNNING: std::sync::Mutex<BTreeSet<PathBuf>> = std::sync::Mutex::new(BTreeSet::new());
    fn running() -> std::sync::MutexGuard<'static, BTreeSet<PathBuf>> {
        RUNNING.lock().unwrap_or_else(|e| e.into_inner())
    }
    if !running().insert(dir.to_path_buf()) {
        return;
    }
    // Released however the pass ends, a panic included.
    struct Release<'a>(&'a Path);
    impl Drop for Release<'_> {
        fn drop(&mut self) {
            running().remove(self.0);
        }
    }
    let _release = Release(dir);
    let mut old: Vec<(String, PathBuf)> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().into_string().ok()?;
            let key = old_capture_key(&name)?;
            is_fight_key(key).then(|| (key.to_string(), e.path()))
        })
        .collect();
    // Newest first: the fights most likely to be opened next.
    old.sort_unstable_by(|a, b| b.0.cmp(&a.0));
    let (mut packed, mut saved) = (0usize, 0u64);
    for (key, path) in &old {
        match compress_one(dir, key, path) {
            Ok(Some(n)) => {
                packed += 1;
                saved += n;
            }
            Ok(None) => {}
            Err(e) => log::warn!("fight archive: could not pack {key}: {e}"),
        }
    }
    if packed > 0 {
        log::info!("fight archive: packed {packed} captures, {} MB freed", saved >> 20);
    }
    remeasure(dir);
}

/// [`compress_old`] on a thread of its own — what a start and a re-point
/// run on the archive's folder.
pub fn compress_old_in_background(dir: &Path) {
    let dir = dir.to_path_buf();
    std::thread::spawn(move || compress_old(&dir));
}

/// True for a name [`key_for`] makes. The folder holds other JSON beside
/// the fights — `index.json`, the digests, the board model's
/// `boardfeatures::FILE_NAME` — and [`compress_old`] must never take one of
/// them for a capture.
pub(crate) fn is_fight_key(key: &str) -> bool {
    key.split_once("-stage").is_some_and(|(ms, stage)| {
        !ms.is_empty() && ms.bytes().all(|b| b.is_ascii_digit()) && stage.parse::<i64>().is_ok()
    })
}

/// Packs one plain capture at `old` ([`compress_old`]).
/// `Some(bytes freed)` when it did, `None` when that file was gone or
/// changed meanwhile.
fn compress_one(dir: &Path, key: &str, old: &Path) -> std::io::Result<Option<u64>> {
    let size = |p: &Path| std::fs::metadata(p).map(|m| m.len()).ok();
    let Some(was) = size(old) else { return Ok(None) };
    let raw = match std::fs::read(old) {
        Ok(r) => r,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e),
    };
    let packed = crate::zpack::pack_verified(&raw)?;
    let _held = cache();
    if size(old) != Some(was) {
        return Ok(None);
    }
    appconfig::write_atomic(&capture_path(dir, key), &packed)?;
    std::fs::remove_file(old)?;
    Ok(Some(was.saturating_sub(packed.len() as u64)))
}

/// Sets each row's `bytes` to what its files measure now, where the two
/// differ by more than the digest's own rounding (`archive`). The stats run
/// outside the lock; only the rows still there when it is taken back are
/// touched, and the index is written once, only if one changed.
fn remeasure(dir: &Path) {
    let keys: Vec<String> = {
        let mut cache = cache();
        current(&mut cache, dir).index.fights.iter().map(|f| f.key.clone()).collect()
    };
    let measured: std::collections::BTreeMap<String, u64> = keys
        .into_iter()
        .map(|k| {
            let n = fight_bytes(dir, &k);
            (k, n)
        })
        .collect();
    let mut cache = cache();
    let c = current(&mut cache, dir);
    let mut changed = false;
    for f in &mut c.index.fights {
        // 0: its files went meanwhile (a prune); that row is not ours to fix.
        if let Some(&n) = measured.get(&f.key).filter(|&&n| n > 0 && n.abs_diff(f.bytes) > 64) {
            f.bytes = n;
            changed = true;
        }
    }
    if changed {
        if let Err(e) = persist(dir, c) {
            log::warn!("fight archive: could not write the re-measured index: {e}");
        }
    }
}
/// Which fights match a filter. Every field is optional and they AND together;
/// an all-empty filter matches everything, so the list view and a targeted
/// search are the same code path.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FightFilter {
    /// Substring over champion names on either side, case-insensitive. A
    /// number also matches a champion's type id, her kind's base id, or our
    /// copy's instance id — whole ids only, and never a unit id (those run
    /// 0, 1, 2… in every battle, so "3" would match every fight).
    #[serde(default)]
    pub champion: Option<String>,
    /// Only fights where this skill type id was cast.
    #[serde(default)]
    pub skill_id: Option<i64>,
    /// Only fights on this stage.
    #[serde(default)]
    pub stage_id: Option<i64>,
    /// Only fights that did (or did not) field a boss.
    #[serde(default)]
    pub has_boss: Option<bool>,
    /// Only fights where this status-effect kind appeared.
    #[serde(default)]
    pub effect: Option<String>,
}

impl FightFilter {
    pub fn matches(&self, d: &FightDigest) -> bool {
        // Trimmed as the app's own search trims (`champHit`), for names too.
        if let Some(name) = self.champion.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let needle = name.to_lowercase();
            let by_id = name.parse::<i64>().ok().is_some_and(|n| {
                let kit = &gamelink::surface::surface().battle.skill_kit;
                d.ally_type_ids
                    .iter()
                    .chain(d.enemy_type_ids.iter())
                    .any(|&t| t == n || kit.base_type(t) == n)
                    || d.ally_hero_ids.iter().any(|&h| h != 0 && h == n)
            });
            let hit = by_id
                || d.allies
                    .iter()
                    .chain(d.enemies.iter())
                    .any(|n| n.to_lowercase().contains(&needle));
            if !hit {
                return false;
            }
        }
        if let Some(id) = self.skill_id {
            if !d.skills_cast.contains(&id) {
                return false;
            }
        }
        if let Some(id) = self.stage_id {
            if d.stage_id != id {
                return false;
            }
        }
        if let Some(b) = self.has_boss {
            if d.has_boss != b {
                return false;
            }
        }
        if let Some(e) = self.effect.as_deref().filter(|s| !s.is_empty()) {
            let needle = e.to_lowercase();
            if !d.effects_seen.iter().any(|k| k.to_lowercase() == needle) {
                return false;
            }
        }
        true
    }
}

/// Sorted, de-duplicated — the shape every digest list field carries, so a
/// filter can compare them without caring how they were collected.
pub fn tidy<T: Ord>(items: impl IntoIterator<Item = T>) -> Vec<T> {
    items.into_iter().collect::<BTreeSet<T>>().into_iter().collect()
}

/// A won fight's row, for a test elsewhere in the crate.
#[cfg(test)]
pub(crate) fn test_digest(key: &str, started: u64) -> FightDigest {
    tests::digest(key, started)
}

#[cfg(test)]
mod tests {
    use super::*;

    pub(super) fn digest(key: &str, started: u64) -> FightDigest {
        FightDigest {
            key: key.to_string(),
            started_ms: started,
            turns: 3,
            stage_id: 1250,
            engine_version: 11700,
            allies: vec!["Coldheart".into()],
            ally_type_ids: vec![15100],
            ally_hero_ids: vec![0],
            enemies: vec!["Hellrazor".into()],
            enemy_type_ids: vec![22066],
            has_boss: true,
            skills_cast: vec![403],
            effects_seen: vec!["Stun".into()],
            victory: Some(true),
            friendly: None,
            enemy_user_id: None,
            enemy_name: None,
            enemy_power: None,
            ally_unit_ids: vec![],
            enemy_unit_ids: vec![],
            ally_gear: vec![],
            ally_setup: vec![],
            enemy_setup: vec![],
            team_id: None,
            farm_run_id: None,
            account: None,
            bytes: 0,
        }
    }

    /// The account a fight was played on survives the round trip, and a row
    /// archived before it was kept loads with none.
    #[test]
    fn a_row_keeps_its_account_and_an_old_one_has_none() {
        let mut d = digest("k", 1);
        d.account = Some("acc-a".into());
        let json = serde_json::to_value(&d).unwrap();
        assert_eq!(json["account"], "acc-a");
        let back: FightDigest = serde_json::from_value(json.clone()).unwrap();
        assert_eq!(back.account.as_deref(), Some("acc-a"));
        let mut old = json;
        old.as_object_mut().unwrap().remove("account");
        let old: FightDigest = serde_json::from_value(old).unwrap();
        assert_eq!(old.account, None);
        assert!(serde_json::to_value(&old).unwrap().get("account").is_none());
    }

    /// A farm run keeps the fights that answer something and drops the
    /// duplicates in the middle: the first, every loss, every new best, and
    /// the last [`FARM_RECENT_KEPT`].
    #[test]
    fn a_farm_run_keeps_its_first_its_losses_its_bests_and_the_recent_ones() {
        // Turn counts, oldest first. 20 fights of one team at one place in
        // identical gear — one run.
        let turns = [
            9, // 0  the FIRST: the baseline
            9, // 1  ordinary
            8, // 2  a new best
            9, // 3  ordinary
            9, // 4  a LOSS (below)
            7, // 5  a new best
            9, // 6  ordinary
            9, // 7  ordinary
            7, // 8  matches the best but does not beat it — ordinary
            6, // 9  a new best
            9, // 10 ordinary
            9, // 11 ordinary
            9, // 12 ordinary
            9, // 13 ordinary
            9, // 14 ordinary — last one judged
            9, // 15 ┐
            9, // 16 │ the newest five: kept whatever they are
            9, // 17 │
            9, // 18 │
            9, // 19 ┘
        ];
        let run: Vec<FightDigest> = turns
            .iter()
            .enumerate()
            .map(|(i, &t)| {
                let mut d = digest(&format!("f{i:02}"), 1_000 + i as u64);
                d.turns = t;
                if i == 4 {
                    d.victory = Some(false);
                }
                d
            })
            .collect();

        let dropped = farm_surplus(&run);
        let kept = |i: usize| !dropped.contains(&format!("f{i:02}"));

        assert!(kept(0), "the run's first fight is the baseline");
        assert!(kept(4), "a loss is the rare, diagnostic one");
        for i in [2, 5, 9] {
            assert!(kept(i), "fight {i} was a new best");
        }
        for i in 15..20 {
            assert!(kept(i), "fight {i} is among the newest five");
        }
        for i in [1, 3, 6, 7, 10, 11, 12, 13, 14] {
            assert!(!kept(i), "fight {i} is an ordinary duplicate");
        }
        // Fight 8 ties the best (7) without beating it. A tie is a duplicate:
        // "fewer turns" is the measure, and keeping every equal-best clear of
        // a well-farmed dungeon would keep most of the run.
        assert!(!kept(8), "matching the best is not beating it");
    }

    /// A run SHORTER than the recent window loses nothing — every fight in it
    /// is already one of the kept ones.
    #[test]
    fn a_short_run_is_never_thinned() {
        let run: Vec<FightDigest> = (0..=FARM_RECENT_KEPT)
            .map(|i| {
                let mut d = digest(&format!("s{i}"), 1_000 + i as u64);
                d.turns = 9;
                d
            })
            .collect();
        assert!(farm_surplus(&run).is_empty(), "a run this short is all signal");
    }

    /// The rule never reaches ACROSS a run boundary: a re-gear, a different
    /// place and a different opponent each start a fresh run, with its own
    /// baseline and its own best.
    ///
    /// The gear case is the one that matters most — a turn count is only
    /// comparable against the same loadout, so the fight that opens a re-geared
    /// run is a baseline and not an ordinary duplicate of the run before it.
    #[test]
    fn a_regear_a_new_place_and_a_new_opponent_each_start_a_new_run() {
        let long_run = |tag: &str, f: &dyn Fn(&mut FightDigest)| -> Vec<FightDigest> {
            (0..8)
                .map(|i| {
                    let mut d = digest(&format!("{tag}{i}"), 1_000 + i as u64);
                    d.turns = 9;
                    f(&mut d);
                    d
                })
                .collect()
        };
        // Two runs back to back, told apart only by their gear.
        let mut worn = std::collections::BTreeMap::new();
        worn.insert("1".to_string(), 500);
        let gear = vec![worn];
        let mut fights = long_run("a", &|_| {});
        fights.extend(long_run("b", &|d: &mut FightDigest| d.ally_gear = gear.clone()));
        for (i, f) in fights.iter_mut().enumerate() {
            f.started_ms = 1_000 + i as u64;
        }

        let dropped = farm_surplus(&fights);
        assert!(!dropped.contains("a0"), "the first run keeps its baseline");
        assert!(!dropped.contains("b0"), "the re-geared run gets a baseline of its own");
        assert!(dropped.contains("a1"), "and each run is still thinned inside itself");

        // A different PLACE and a different OPPONENT likewise.
        let mut elsewhere = long_run("c", &|d: &mut FightDigest| d.stage_id = 1180);
        elsewhere.extend(long_run("d", &|d: &mut FightDigest| d.enemy_type_ids = vec![99999]));
        for (i, f) in elsewhere.iter_mut().enumerate() {
            f.started_ms = 2_000 + i as u64;
        }
        let dropped = farm_surplus(&elsewhere);
        assert!(!dropped.contains("c0") && !dropped.contains("d0"), "each opens its own run");
    }

    /// AN ARENA EVENING IS NOT A FARM RUN. Every arena battle shares one stage
    /// id, so place + team alone would read a night of arena as one run and
    /// prune fights that were never the same task. The opponents are in the
    /// key, so each arena fight is a run of one and nothing is dropped.
    #[test]
    fn an_arena_evening_is_never_pruned_as_a_farm_run() {
        let arena: Vec<FightDigest> = (0..12)
            .map(|i| {
                let mut d = digest(&format!("a{i:02}"), 1_000 + i as u64);
                d.turns = 9;
                // One arena, a different defence every time.
                d.enemy_type_ids = vec![20000 + i as i64];
                d
            })
            .collect();
        assert!(farm_surplus(&arena).is_empty(), "every arena fight stands on its own");
    }

    /// A capture whose outcome was never read is KEPT. It is not evidence that
    /// the fight was an ordinary win, and the odd ones are what an archive is
    /// for.
    #[test]
    fn a_fight_with_an_unknown_outcome_is_kept() {
        let run: Vec<FightDigest> = (0..12)
            .map(|i| {
                let mut d = digest(&format!("u{i:02}"), 1_000 + i as u64);
                d.turns = 9;
                if i == 3 {
                    d.victory = None;
                }
                d
            })
            .collect();
        let dropped = farm_surplus(&run);
        assert!(!dropped.contains("u03"), "an unresolved fight is never assumed ordinary");
        assert!(dropped.contains("u02"), "while its ordinary neighbours go");
    }

    /// A capture with NO TEAM belongs to no run: it is never dropped, and it
    /// closes the run before it rather than joining it.
    #[test]
    fn a_teamless_capture_belongs_to_no_run() {
        let mut fights: Vec<FightDigest> = (0..8)
            .map(|i| {
                let mut d = digest(&format!("t{i}"), 1_000 + i as u64);
                d.turns = 9;
                d
            })
            .collect();
        fights[3].ally_type_ids = vec![];
        let dropped = farm_surplus(&fights);
        assert!(!dropped.contains("t3"), "a teamless capture is never surplus");
        assert!(!dropped.contains("t4"), "and the run after it starts fresh");
    }

    /// A move COPIES, VERIFIES, then deletes — and leaves the old folder
    /// exactly where it was until every file is confirmed at the far end.
    ///
    /// The order is the point: a move that deleted as it went would, on a
    /// full disk or a dropped share, leave the user with neither copy.
    #[test]
    fn a_move_copies_everything_then_clears_the_old_folder() {
        let root = std::env::temp_dir().join(format!("fa-move-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let from = root.join("old");
        let to = root.join("new");
        std::fs::create_dir_all(from.join("fight-archive")).unwrap();
        std::fs::write(from.join("profile.json"), "work").unwrap();
        std::fs::write(from.join("fight-archive").join("k1.json"), "fight").unwrap();

        let report = move_tree(&from, &to, None).unwrap();

        assert_eq!(report.moved, 2, "both files travelled");
        assert_eq!(report.failed, 0);
        assert_eq!(report.bytes, 9, "\"work\" + \"fight\"");
        // The nesting is preserved, not flattened.
        assert_eq!(std::fs::read_to_string(to.join("profile.json")).unwrap(), "work");
        assert_eq!(
            std::fs::read_to_string(to.join("fight-archive").join("k1.json")).unwrap(),
            "fight"
        );
        // And only NOW is the old one gone — emptied directories included.
        assert!(report.old_removed);
        assert!(!from.exists(), "the old folder is cleared, not left half-full");

        let _ = std::fs::remove_dir_all(&root);
    }

    /// A file already at the destination is left alone rather than
    /// overwritten: pointing two PCs at one folder is the NORMAL case, and
    /// the copy already there is not this machine's to discard.
    #[test]
    fn a_move_never_overwrites_what_the_other_pc_left() {
        let root = std::env::temp_dir().join(format!("fa-keep-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let from = root.join("old");
        let to = root.join("new");
        std::fs::create_dir_all(&from).unwrap();
        std::fs::create_dir_all(&to).unwrap();
        std::fs::write(from.join("profile.json"), "mine").unwrap();
        std::fs::write(to.join("profile.json"), "theirs").unwrap();

        let report = move_tree(&from, &to, None).unwrap();

        assert_eq!(
            std::fs::read_to_string(to.join("profile.json")).unwrap(),
            "theirs",
            "the file already there survives"
        );
        assert_eq!(report.moved, 0, "nothing was copied over it");
        assert_eq!(report.failed, 0, "and that is not a failure");
        assert!(!report.old_removed, "ours is another file: it stays where it was");
        assert_eq!(std::fs::read_to_string(from.join("profile.json")).unwrap(), "mine");
        // The same file on both sides (a re-run): the source goes.
        std::fs::write(from.join("profile.json"), "theirs").unwrap();
        assert!(move_tree(&from, &to, None).unwrap().old_removed);

        let _ = std::fs::remove_dir_all(&root);
    }

    /// Moving a folder onto itself is a no-op, not a delete. The Settings row
    /// can re-save the same path (autosave fires per keystroke), and that must
    /// never be read as "move everything, then remove the source".
    #[test]
    fn moving_a_folder_onto_itself_does_nothing() {
        let root = std::env::temp_dir().join(format!("fa-same-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("profile.json"), "work").unwrap();

        let report = move_tree(&root, &root, None).unwrap();

        assert_eq!(report.moved, 0);
        assert!(!report.old_removed);
        assert!(root.join("profile.json").exists(), "the work is still there");

        let _ = std::fs::remove_dir_all(&root);
    }

    /// A SCOPED move touches only the entries it was given, and leaves the
    /// source folder itself standing.
    ///
    /// This is the case that matters most: with no folder named, the work
    /// folder IS the app's own data folder, which also holds `config.toml`,
    /// the live `index.db` and the icon cache. An unscoped move there would
    /// copy a database the app has open and then delete the original.
    #[test]
    fn a_scoped_move_leaves_everything_it_does_not_own() {
        let root = std::env::temp_dir().join(format!("fa-scope-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let from = root.join("appdata");
        let to = root.join("onedrive");
        std::fs::create_dir_all(from.join("backups")).unwrap();
        std::fs::create_dir_all(from.join("icon-index")).unwrap();
        // Ours.
        std::fs::write(from.join("profile.json"), "work").unwrap();
        std::fs::write(from.join("backups").join("b1.json"), "old").unwrap();
        // The app's, and NOT ours to move.
        std::fs::write(from.join("config.toml"), "cfg").unwrap();
        std::fs::write(from.join("index.db"), "sqlite").unwrap();
        std::fs::write(from.join("icon-index").join("a.png"), "icon").unwrap();

        let report = move_tree(&from, &to, Some(&["profile.json", "backups"])).unwrap();

        assert_eq!(report.moved, 2, "only the two owned files travelled");
        assert_eq!(report.failed, 0);
        assert!(report.old_removed, "and the owned entries are gone from the source");

        // What we own landed, nested as it was.
        assert_eq!(std::fs::read_to_string(to.join("profile.json")).unwrap(), "work");
        assert_eq!(std::fs::read_to_string(to.join("backups").join("b1.json")).unwrap(), "old");
        // What we do NOT own was never read, never copied, never deleted.
        assert!(from.join("config.toml").exists(), "the live config stays put");
        assert!(from.join("index.db").exists(), "the OPEN database stays put");
        assert!(from.join("icon-index").join("a.png").exists());
        assert!(!to.join("index.db").exists(), "and nothing of it leaked across");
        assert!(from.exists(), "the shared folder itself is never removed");

        let _ = std::fs::remove_dir_all(&root);
    }

    /// Fights that are not being kept go to a TEMP folder, and sweeping it
    /// removes them — the whole point of switching them off.
    #[test]
    fn fights_that_are_not_kept_live_in_a_swept_temp_folder() {
        let work = std::env::temp_dir().join(format!("fa-res-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&work);
        std::fs::create_dir_all(&work).unwrap();

        // Kept: inside the work folder, so it travels with everything else.
        let kept = resolve(Some(&work), true).unwrap();
        assert_eq!(kept, work.join(DIR_NAME));

        // Not kept: somewhere else entirely, and sweepable.
        let temp = resolve(Some(&work), false).unwrap();
        assert_ne!(temp, kept);
        assert!(temp.exists());
        std::fs::write(temp.join("k1.json"), "fight").unwrap();
        sweep_temp();
        assert!(!temp.exists(), "closing the app takes the throwaway fights with it");

        let _ = std::fs::remove_dir_all(&work);
    }

    /// Arena battles and the rest are counted apart: a night of arena drops
    /// only older arena battles, never a dungeon run.
    #[test]
    fn arena_battles_and_the_rest_have_their_own_count() {
        let tmp = std::env::temp_dir().join(format!("fa-pools-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        let keep = Keep { fights: 2, arena: 3 };
        for i in 1..=2u64 {
            archive(&tmp, digest(&format!("run{i}"), i), "{}", keep, 0).unwrap();
        }
        // A classic-arena stage, from the corpus ladder; a new defence each time.
        for i in 1..=5u64 {
            let mut d = digest(&format!("arena{i}"), 100 + i);
            d.stage_id = 3019001;
            d.enemy_type_ids = vec![i as i64];
            archive(&tmp, d, "{}", keep, 0).unwrap();
        }
        let keys: Vec<String> = read_index(&tmp).fights.into_iter().map(|f| f.key).collect();
        assert_eq!(keys, ["run1", "run2", "arena3", "arena4", "arena5"]);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// Archiving writes both files and the index, and the cap drops the
    /// OLDEST fights — files and index row together, so nothing is orphaned.
    #[test]
    fn archiving_writes_both_files_and_prunes_the_oldest() {
        let tmp = std::env::temp_dir().join(format!("fa-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();

        for i in 1..=3u64 {
            archive(&tmp, digest(&format!("k{i}"), i * 1000), "{\"turns\":[]}", Keep::all(2), 0)
                .unwrap();
        }
        let index = read_index(&tmp);
        // Capped at 2: the oldest was dropped.
        assert_eq!(index.fights.len(), 2);
        assert_eq!(index.fights[0].key, "k2");
        assert!(load_fight(&tmp, "k1").is_none(), "dropped fight's file is gone");
        assert!(load_fight(&tmp, "k3").is_some(), "kept fight is still readable");
        assert!(!tmp.join("k1.digest.json").exists(), "digest goes with the fight");

        // Lowering the cap prunes on the next explicit call, not before.
        assert_eq!(prune_and_read(&tmp, Keep::all(1), 0).fights.len(), 1);
        assert_eq!(read_index(&tmp).fights.len(), 1);

        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// FARMING ONE DUNGEON, end to end: the surplus fights' FILES go, the
    /// kept ones stay readable, and the index agrees with the disk.
    ///
    /// The unit tests above judge the rule on digests; this one drives it
    /// through `archive()` — the only path that ever deletes anything — with
    /// the count cap left wide open, so what it proves is the farm rule
    /// acting on its own.
    #[test]
    fn farming_one_dungeon_leaves_only_the_fights_worth_keeping() {
        let tmp = std::env::temp_dir().join(format!("fa-farm-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();

        // 20 clears of one place with one team: 9 turns every time, except a
        // loss at #4 and a best at #5. Archived one by one, exactly as a real
        // sitting writes them.
        for i in 0..20u64 {
            let mut d = digest(&format!("f{i:02}"), 1_000 + i);
            d.turns = if i == 5 { 7 } else { 9 };
            if i == 4 {
                d.victory = Some(false);
            }
            // A generous count cap: the farm rule is the only thing pruning.
            archive(&tmp, d, "{\"turns\":[]}", Keep::all(1_000), 0).unwrap();
        }

        let index = read_index(&tmp);
        let keys: Vec<&str> = index.fights.iter().map(|f| f.key.as_str()).collect();
        // The baseline, the loss, the best, and the newest five.
        assert_eq!(keys, ["f00", "f04", "f05", "f15", "f16", "f17", "f18", "f19"]);

        // The INDEX is not the archive: the dropped fights' files must be gone
        // and the kept ones must still open.
        for k in &keys {
            assert!(load_fight(&tmp, k).is_some(), "{k} is still readable");
        }
        for i in [1u64, 2, 3, 6, 10, 14] {
            let k = format!("f{i:02}");
            assert!(load_fight(&tmp, &k).is_none(), "{k}'s capture was deleted");
            assert!(!tmp.join(format!("{k}.digest.json")).exists(), "{k}'s digest went with it");
        }

        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// A fight is never pruned by its OWN write, however old it is. Archiving
    /// a capture older than a full archive used to delete the two files it had
    /// just written and still report success.
    #[test]
    fn archiving_never_prunes_the_fight_it_just_wrote() {
        let tmp = std::env::temp_dir().join(format!("fa-prot-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();

        for i in 5..=6u64 {
            archive(&tmp, digest(&format!("new{i}"), i * 1000), "{\"turns\":[]}", Keep::all(2), 0)
                .unwrap();
        }
        // An OLD fight into a full archive: it survives, and the oldest of the
        // incumbents goes instead.
        let key = archive(&tmp, digest("old", 1), "{\"turns\":[]}", Keep::all(2), 0).unwrap();
        assert_eq!(key, "old");
        assert!(load_fight(&tmp, "old").is_some(), "the fight just written survives");
        let index = read_index(&tmp);
        assert_eq!(index.fights.len(), 2, "still capped");
        assert!(index.fights.iter().any(|f| f.key == "old"), "and it is indexed");
        assert!(load_fight(&tmp, "new5").is_none(), "the oldest incumbent went instead");

        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// Pruning does not write the index behind the caller's back: `archive`
    /// writes it exactly once, so a capped archive is not rewritten twice per
    /// fight (megabytes of pointless IO at the default cap), and the write
    /// that reports failure is the one that happened.
    #[test]
    fn a_capped_archive_writes_its_index_once_per_fight() {
        let tmp = std::env::temp_dir().join(format!("fa-1w-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();

        // Fill to the cap, then archive one more so the prune path runs.
        for i in 1..=2u64 {
            archive(&tmp, digest(&format!("w{i}"), i * 1000), "{\"turns\":[]}", Keep::all(2), 0)
                .unwrap();
        }
        // A read-only index would fail the ONE write `archive` is allowed; the
        // pruner's own (error-swallowing) write must no longer be in play.
        let mut index = read_index(&tmp);
        prune_index_only(&tmp, &mut index, Keep::all(1), 0, None);
        assert_eq!(index.fights.len(), 1, "prune_index_only drops in memory");
        assert_eq!(read_index(&tmp).fights.len(), 2, "and leaves the file to the caller");

        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// The BYTE budget bounds the archive independently of the count: 50 000
    /// fights is an unknown number of gigabytes without it.
    #[test]
    fn the_disk_budget_drops_the_oldest_fights() {
        let tmp = std::env::temp_dir().join(format!("fa-mb-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();

        // ~420 KB each once packed, so three of them exceed a 1 MB budget:
        // captures are stored packed, and random letters pack to about 60%
        // where a run of one letter would pack to nothing.
        let mut seed = 0x2545_f491_4f6c_dd1du64;
        let noise: String = (0..700_000)
            .map(|_| {
                seed ^= seed << 13;
                seed ^= seed >> 7;
                seed ^= seed << 17;
                char::from(b'a' + (seed % 26) as u8)
            })
            .collect();
        let big = format!("{{\"pad\":\"{noise}\"}}");
        for i in 1..=3u64 {
            archive(&tmp, digest(&format!("b{i}"), i * 1000), &big, Keep::all(10_000), 1).unwrap();
        }
        let index = read_index(&tmp);
        assert!(index.fights.len() < 3, "the byte cap bound before the count cap");
        assert!(index.fights.iter().any(|f| f.key == "b3"), "the newest fight is the one kept");
        assert!(load_fight(&tmp, "b1").is_none(), "the oldest was dropped for space");

        // 0 = count-only: the same archive keeps everything.
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        for i in 1..=3u64 {
            archive(&tmp, digest(&format!("b{i}"), i * 1000), &big, Keep::all(10_000), 0).unwrap();
        }
        assert_eq!(read_index(&tmp).fights.len(), 3, "no byte cap");

        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// The filter ANDs its fields, and an empty filter matches everything —
    /// so the plain list and a search share one path.
    #[test]
    fn the_filter_ands_its_fields() {
        let d = digest("k", 1);
        assert!(FightFilter::default().matches(&d), "empty filter matches");
        let f = |mut x: FightFilter| {
            x.champion = x.champion.filter(|s| !s.is_empty());
            x
        };
        assert!(f(FightFilter { champion: Some("cold".into()), ..Default::default() }).matches(&d));
        assert!(
            f(FightFilter { champion: Some("HELLRAZOR".into()), ..Default::default() }).matches(&d)
        );
        assert!(!f(FightFilter { champion: Some("kael".into()), ..Default::default() }).matches(&d));
        // A number finds a champion by her type id or her kind's base id.
        assert!(FightFilter { champion: Some("15100".into()), ..Default::default() }.matches(&d));
        assert!(FightFilter { champion: Some("22060".into()), ..Default::default() }.matches(&d));
        assert!(!FightFilter { champion: Some("0".into()), ..Default::default() }.matches(&d));
        assert!(!FightFilter { champion: Some("151".into()), ..Default::default() }.matches(&d));
        assert!(FightFilter { skill_id: Some(403), ..Default::default() }.matches(&d));
        assert!(!FightFilter { skill_id: Some(404), ..Default::default() }.matches(&d));
        assert!(FightFilter { has_boss: Some(true), ..Default::default() }.matches(&d));
        assert!(!FightFilter { has_boss: Some(false), ..Default::default() }.matches(&d));
        assert!(FightFilter { effect: Some("stun".into()), ..Default::default() }.matches(&d));
        assert!(!FightFilter { effect: Some("freeze".into()), ..Default::default() }.matches(&d));
        // AND, not OR: a matching champion with a non-matching skill fails.
        assert!(!FightFilter {
            champion: Some("cold".into()),
            skill_id: Some(999),
            ..Default::default()
        }
        .matches(&d));
    }

    /// A missing or corrupt index costs the LIST, never the fights.
    #[test]
    fn a_corrupt_index_reads_as_empty() {
        let tmp = std::env::temp_dir().join(format!("fa-bad-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        assert!(read_index(&tmp).fights.is_empty(), "missing index");
        std::fs::write(tmp.join("index.json"), "{ not json").unwrap();
        assert!(read_index(&tmp).fights.is_empty(), "corrupt index");
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// An index written before `ally_type_ids` existed still reads — the
    /// field is `serde(default)`, so an upgrade must not blank the whole
    /// archive. Those rows offer no team seed (empty ids), so the UI leaves
    /// them out of the seed menu rather than guessing a champion by name.
    #[test]
    fn an_index_without_ally_type_ids_still_reads() {
        let tmp = std::env::temp_dir().join(format!("fa-old-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        std::fs::write(
            tmp.join("index.json"),
            r#"{"fights":[{"key":"k","startedMs":1,"turns":2,"stageId":3,
               "engineVersion":4,"allies":["Coldheart"],"enemies":["Hellrazor"],
               "enemyTypeIds":[22066],"hasBoss":false,"skillsCast":[403],
               "effectsSeen":["Stun"],"victory":true}]}"#,
        )
        .unwrap();
        let index = read_index(&tmp);
        assert_eq!(index.fights.len(), 1, "old row survived the upgrade");
        assert_eq!(index.fights[0].allies, vec!["Coldheart".to_string()]);
        assert!(index.fights[0].ally_type_ids.is_empty(), "no ids to invent");
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// AN OLD INDEX kept gear and setups by type id. It
    /// reads as per-slot lists — a twin's one entry on both her slots — and
    /// is written back in the live shape.
    #[test]
    fn an_index_with_per_type_builds_reads_per_slot() {
        let tmp = std::env::temp_dir().join(format!("fa-slots-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        std::fs::write(
            tmp.join("index.json"),
            r#"{"fights":[{"key":"k","startedMs":1,"turns":2,"stageId":3,
               "engineVersion":4,"allies":["A","A","B"],"allyTypeIds":[100,100,200],
               "enemies":["C"],"enemyTypeIds":[300],"hasBoss":false,"skillsCast":[],
               "effectsSeen":[],"victory":true,
               "allyGear":{"100":{"1":11},"200":{"1":22}},
               "allySetup":{"100":{"stats":{},"relic":7}},
               "enemySetup":{}}]}"#,
        )
        .unwrap();
        let d = read_index(&tmp).fights.remove(0);
        assert_eq!(d.ally_gear.len(), 3, "one entry per slot");
        assert_eq!(d.ally_gear[1].get("1"), Some(&11), "the twin keeps the build the row knew");
        assert_eq!(d.ally_gear[2].get("1"), Some(&22));
        assert_eq!(
            d.ally_setup.iter().map(|s| s.as_ref().map(|s| s.relic)).collect::<Vec<_>>(),
            [Some(7), Some(7), None]
        );
        assert!(d.enemy_setup.is_empty(), "nothing known stays nothing");
        let back = std::fs::read_to_string(tmp.join("index.json")).unwrap();
        assert!(back.contains("\"allyGear\":["), "written back in the live shape");
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// A LIST does not walk the disk. The byte cap needs `metadata()` on both
    /// files of every fight, and the list is re-queried per keystroke; the
    /// write path is where growth happens and where that cap is enforced.
    #[test]
    fn reading_the_list_skips_the_byte_walk() {
        let tmp = std::env::temp_dir().join(format!("fa-read-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        let mut index = ArchiveIndex::default();
        for i in 0..4u64 {
            let key = format!("f{i}");
            // Each fight is a megabyte, so a 1 MB budget would drop three of
            // the four if the byte cap were enforced on a read.
            std::fs::write(tmp.join(format!("{key}.json")), vec![b'x'; 1024 * 1024]).unwrap();
            std::fs::write(tmp.join(format!("{key}.digest.json")), "{}").unwrap();
            index.fights.push(digest(&key, 1_000 + i));
        }
        write_index(&tmp, &index).unwrap();

        // The READ keeps all four: the count cap is met and no byte walk runs.
        assert_eq!(
            list(&tmp, Keep::all(10), &FightFilter::default()).len(),
            4,
            "a read enforces the count cap only"
        );
        // …while the WRITE path still holds the byte budget to 1 MB.
        assert!(
            prune_and_read(&tmp, Keep::all(10), 1).fights.len() < 4,
            "the byte cap is still enforced where the archive grows"
        );
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// A fresh, empty archive folder for one test, and the held index for it
    /// forgotten — every test starts as a fresh process would.
    fn fresh(tag: &str) -> PathBuf {
        let tmp = std::env::temp_dir().join(format!("fa-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();
        cache().remove(&tmp);
        tmp
    }

    /// THE INDEX IS REPLACED, never written in place: a temp file beside it,
    /// renamed over it — and none is left behind. Compact, too: it is the one
    /// file rewritten on every fight.
    #[test]
    fn the_index_is_written_atomically_and_leaves_no_temp_file() {
        let tmp = fresh("atomic");
        for i in 1..=3u64 {
            archive(&tmp, digest(&format!("a{i}"), i * 1000), "{\"turns\":[]}", Keep::all(10), 0)
                .unwrap();
        }
        let names: Vec<String> = std::fs::read_dir(&tmp)
            .unwrap()
            .flatten()
            .map(|e| e.file_name().to_string_lossy().into_owned())
            .collect();
        assert!(!names.iter().any(|n| n.ends_with(".tmp")), "no temp file survives: {names:?}");
        let text = std::fs::read_to_string(tmp.join("index.json")).unwrap();
        assert!(!text.contains('\n'), "compact JSON");
        let (index, _) = load_index(&tmp);
        assert_eq!(index.fights.len(), 3, "and it reads back whole");
        let digest_text = std::fs::read_to_string(tmp.join("a1.digest.json")).unwrap();
        assert!(!digest_text.contains('\n'), "the recovery copy is compact too");
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// FIGHTS ARCHIVED WHILE THE LIST IS READ lose no row. Each `archive()`
    /// runs on a thread of its own and the list prunes; before the one held
    /// index, whichever wrote second wrote back a copy without the other's
    /// row.
    #[test]
    fn archiving_while_listing_loses_no_row() {
        let tmp = fresh("race");
        let writers: Vec<_> = (0..16u64)
            .map(|i| {
                let dir = tmp.clone();
                std::thread::spawn(move || {
                    // Different teams: no farm run to thin.
                    let mut d = digest(&format!("r{i:02}"), 1_000 + i);
                    d.ally_type_ids = vec![1_000 + i as i64];
                    archive(&dir, d, "{\"turns\":[]}", Keep::all(1_000), 0).unwrap();
                })
            })
            .collect();
        let readers: Vec<_> = (0..4)
            .map(|_| {
                let dir = tmp.clone();
                std::thread::spawn(move || {
                    for _ in 0..20 {
                        let _ = list(&dir, Keep::all(1_000), &FightFilter::default());
                    }
                })
            })
            .collect();
        for t in writers.into_iter().chain(readers) {
            t.join().unwrap();
        }
        // Off the DISK, not the held copy: what a restart would see.
        let (index, _) = load_index(&tmp);
        assert_eq!(index.fights.len(), 16, "every archived fight has its row");
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// AN OLD INDEX has no `bytes` per row. The loader
    /// measures each row's two files once and writes the live shape back, and
    /// the byte cap then sums the rows.
    #[test]
    fn an_index_without_bytes_is_measured_once_and_written_back() {
        let tmp = fresh("bytes");
        std::fs::write(
            tmp.join("index.json"),
            include_str!("../../tests/fixtures/fight-archive-index-before-bytes.json"),
        )
        .unwrap();
        let old = "0000000001000-stage1250";
        let new = "0000000002000-stage1250";
        std::fs::write(tmp.join(format!("{old}.json")), vec![b'x'; 600 * 1024]).unwrap();
        std::fs::write(tmp.join(format!("{old}.digest.json")), "{}").unwrap();
        std::fs::write(tmp.join(format!("{new}.json")), vec![b'x'; 600 * 1024]).unwrap();
        std::fs::write(tmp.join(format!("{new}.digest.json")), "{}").unwrap();

        let index = read_index(&tmp);
        assert_eq!(index.fights.len(), 2);
        assert!(index.fights.iter().all(|f| f.bytes == 600 * 1024 + 2), "measured off the files");
        let back = std::fs::read_to_string(tmp.join("index.json")).unwrap();
        assert!(back.contains("\"bytes\":614402"), "written back in the live shape");
        let (_, changed) = load_index(&tmp);
        assert!(!changed, "the next read has nothing to do");

        // The budget sums those rows: 1 MB holds one of the two.
        let kept = prune_and_read(&tmp, Keep::all(10), 1);
        assert_eq!(kept.fights.iter().map(|f| f.key.as_str()).collect::<Vec<_>>(), [new]);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// AN OLD INDEX keeps `pace` on the any-enemy
    /// clock. The loader drops it and writes the live shape back.
    #[test]
    fn a_pace_on_the_old_clock_is_dropped() {
        let tmp = fresh("bosspace");
        std::fs::write(
            tmp.join("index.json"),
            include_str!("../../tests/fixtures/fight-archive-index-before-boss-pace.json"),
        )
        .unwrap();
        let (index, changed) = load_index(&tmp);
        assert!(changed, "the old sample was dropped");
        write_index(&tmp, &index).unwrap();
        let back = std::fs::read_to_string(tmp.join("index.json")).unwrap();
        assert!(!back.contains("\"pace\""), "written back in the live shape");
        let (_, changed) = load_index(&tmp);
        assert!(!changed, "the next read has nothing to do");
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// AN OLD INDEX keeps `bossPace`. The loader drops
    /// it and writes the live shape back.
    #[test]
    fn a_boss_pace_is_dropped() {
        let tmp = fresh("bosspace-retired");
        std::fs::write(
            tmp.join("index.json"),
            include_str!("../../tests/fixtures/fight-archive-index-before-boss-pace-retired.json"),
        )
        .unwrap();
        let (index, changed) = load_index(&tmp);
        assert!(changed, "the old samples were dropped");
        write_index(&tmp, &index).unwrap();
        let back = std::fs::read_to_string(tmp.join("index.json")).unwrap();
        assert!(!back.contains("\"bossPace\""), "written back in the live shape");
        let (_, changed) = load_index(&tmp);
        assert!(!changed, "the next read has nothing to do");
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// A FIGHT THE INDEX LOST comes back: its capture and its digest are on
    /// disk, and the first load re-indexes it from the digest — once, and
    /// written so a restart sees it too.
    #[test]
    fn a_fight_missing_from_the_index_is_taken_back_from_its_digest() {
        let tmp = fresh("orphan");
        for i in 1..=3u64 {
            let mut d = digest(&format!("o{i}"), i * 1000);
            d.ally_type_ids = vec![i as i64];
            archive(&tmp, d, "{\"turns\":[]}", Keep::all(10), 0).unwrap();
        }
        // The lost update: an index written back without o2's row.
        let (mut index, _) = load_index(&tmp);
        index.fights.retain(|f| f.key != "o2");
        write_index(&tmp, &index).unwrap();
        // A capture with no digest has nothing to say who fought: not listed.
        std::fs::write(tmp.join("bare.json"), "{\"turns\":[]}").unwrap();

        // A fresh process.
        cache().remove(&tmp);
        let rows = list(&tmp, Keep::all(10), &FightFilter::default());
        let keys: Vec<&str> = rows.iter().map(|f| f.key.as_str()).collect();
        assert_eq!(keys, ["o3", "o2", "o1"], "o2 is back, and nothing else was invented");
        assert!(rows.iter().all(|f| f.bytes > 0), "with its footprint");
        let (on_disk, _) = load_index(&tmp);
        assert_eq!(on_disk.fights.len(), 3, "and the index on disk has it again");
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// A capture is stored packed and reads back as the JSON it was.
    #[test]
    fn a_capture_is_stored_packed_and_reads_back_whole() {
        let tmp = fresh("packed");
        let json = format!("{{\"turns\":[{}]}}", vec!["{\"x\":1}"; 2000].join(","));
        archive(&tmp, digest("p1", 1000), &json, Keep::all(10), 0).unwrap();
        assert!(tmp.join("p1.json.zst").exists() && !tmp.join("p1.json").exists());
        assert_eq!(load_fight(&tmp, "p1").unwrap(), json);
        let row = read_index(&tmp).fights.remove(0);
        assert!(row.bytes < json.len() as u64, "the row counts the packed size");
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// Packing migration: a plain capture from before is read as it is,
    /// then packed by `compress_old` — same content, plain file gone, the
    /// row's footprint measured again. A fight caught with BOTH files (a crash
    /// between rename and removal) lists once and ends packed.
    #[test]
    fn an_old_capture_is_repacked_and_nothing_is_lost() {
        let tmp = fresh("old-shapes");
        let json = format!("{{\"turns\":[{}]}}", vec!["{\"x\":1}"; 2000].join(","));
        for key in ["0000000001000-stage1", "0000000002000-stage1"] {
            archive(&tmp, digest(key, 1000), &json, Keep::all(10), 0).unwrap();
        }
        // The first as an older version left it: plain only.
        std::fs::remove_file(tmp.join("0000000001000-stage1.json.zst")).unwrap();
        std::fs::write(tmp.join("0000000001000-stage1.json"), &json).unwrap();
        // The second as a crash mid-pack left it: both.
        std::fs::write(tmp.join("0000000002000-stage1.json"), &json).unwrap();
        // Every row sized as the plain capture.
        let mut index = read_index(&tmp);
        index.fights.iter_mut().for_each(|f| f.bytes = json.len() as u64);
        write_index(&tmp, &index).unwrap();
        // Not a fight: the board model's file beside them is left alone.
        std::fs::write(tmp.join(crate::boardfeatures::FILE_NAME), "{}").unwrap();
        cache().remove(&tmp);

        assert_eq!(
            load_fight(&tmp, "0000000001000-stage1").unwrap(),
            json,
            "plain reads before the pass"
        );
        assert_eq!(list(&tmp, Keep::all(10), &FightFilter::default()).len(), 2);

        compress_old(&tmp);
        for key in ["0000000001000-stage1", "0000000002000-stage1"] {
            assert!(!tmp.join(format!("{key}.json")).exists(), "{key}: plain removed");
            assert_eq!(load_fight(&tmp, key).unwrap(), json, "{key}: same content");
        }
        assert!(tmp.join(crate::boardfeatures::FILE_NAME).exists(), "board file untouched");
        cache().remove(&tmp);
        let rows = read_index(&tmp).fights;
        assert!(rows.iter().all(|f| f.bytes < json.len() as u64), "re-measured: {rows:?}");
        let _ = std::fs::remove_dir_all(&tmp);
    }

    /// The held index notices the FILE changing under it — another PC
    /// writing through a synced folder — and reads it again.
    #[test]
    fn an_index_changed_on_disk_is_read_again() {
        let tmp = fresh("ext");
        archive(&tmp, digest("e1", 1000), "{\"turns\":[]}", Keep::all(10), 0).unwrap();
        assert_eq!(read_index(&tmp).fights.len(), 1);
        let mut other = ArchiveIndex::default();
        other.fights.push(digest("e1", 1000));
        other.fights.push(digest("e2", 2000));
        other.fights[1].allies = vec!["Someone else's write".into()];
        write_index(&tmp, &other).unwrap();
        assert_eq!(read_index(&tmp).fights.len(), 2, "the other writer's row is seen");
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
