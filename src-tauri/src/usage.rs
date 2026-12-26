//! When a piece of gear or a champion was last used in a fight — the "Last
//! used" mark, filter and sort on the Gear and Champions screens, and SFC's
//! `lastUsed` feed.
//!
//! ONE stored document per account, the store family [`USAGE_FAMILY`]: per
//! piece and per champion the last fight's time, place and wearer, and how
//! many fights. It is a summary, not a log, and it is fed by RECORDED fights
//! and by the battles the app itself played without a recording (quick and
//! background battles); an unrecorded auto battle the player started counts
//! as not used.
//!
//! It lives in the store rather than beside the fight archive because the
//! archive prunes old fights: a piece last worn half a year ago would fall
//! back to "never" the day its fight was pruned.
//!
//! Five writers, all through [`update`] under one lock:
//! - [`record`] — a fight was archived.
//! - [`record_unrecorded`] — the app played battles no recording holds (a
//!   quick battle).
//! - [`begin_run`] / [`settle_run`] — a background run the app started, kept
//!   as pending until it reads ended, so battles after a Stop still count.
//! - [`after_sync`] — a sync finished: on the account's first one the record
//!   is filled once from the archive ([`backfill`]), then every entry is
//!   checked against the vault and roster ([`reconcile`]).
//!
//! An entry whose piece or champion a sync no longer finds is only MARKED
//! missing; it is removed after `recorder.usage_keep_days` (a bad
//! read must not wipe history that cannot be rebuilt).

use crate::fightarchive::FightDigest;
use crate::store::{Store, ROSTER_FAMILY, USAGE_FAMILY, VAULT_FAMILY};
use autopilot::background::BackgroundState;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

/// One read-modify-write at a time: the archive thread and a sync may both
/// write the record.
static GATE: std::sync::Mutex<()> = std::sync::Mutex::new(());

const DAY_MS: u64 = appconfig::DAY_MS as u64;

/// One piece's or champion's use.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UsageEntry {
    /// When the last counted fight started (ms since the epoch).
    pub last_ms: u64,
    /// Counted fights (recorded, or played by the app unrecorded) this piece
    /// or champion was in.
    pub fights: u32,
    /// Where the last fight ran (0 = unknown).
    pub stage_id: i64,
    /// Who wore the piece in the last fight (roster id; 0 = unknown). For a
    /// champion's own entry it is the champion.
    pub hero_id: i64,
    /// That champion's type id, so a sold wearer still has a name.
    pub type_id: i64,
    /// The first sync that did not find this piece or champion; `None` while
    /// it is there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub missing_since_ms: Option<u64>,
}

/// The stored document, THE live shape. No older shape exists yet.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Usage {
    /// The one-time fill from the archive has run for this account.
    pub filled: bool,
    /// Piece id → use.
    pub pieces: BTreeMap<String, UsageEntry>,
    /// Champion roster id → use.
    pub champions: BTreeMap<String, UsageEntry>,
    /// The background run the app started last, while some of its battles
    /// may still be uncounted.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pending: Option<PendingRun>,
}

/// A background run the app started whose battles are not all counted yet.
/// It is kept on disk until the run reads ended ([`settle_run`]), so battles
/// played after a Stop, or while the app was closed, still count.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PendingRun {
    /// The squad the run plays (roster ids).
    pub hero_ids: Vec<i64>,
    /// Where it started.
    pub stage_id: i64,
    /// When it started (ms); its battles count at this time.
    pub started_ms: u64,
    /// Battles already counted.
    pub counted: u32,
}

impl Usage {
    /// Counts one fight. A fight older than the entry's last one (the
    /// archive fill, which walks fights in any order) adds to the count but
    /// does not replace the last fight.
    fn add(&mut self, d: &FightDigest) {
        let team = d.ally_type_ids.iter().enumerate().map(|(i, &type_id)| {
            let hero_id = d.ally_hero_ids.get(i).copied().unwrap_or(0);
            let gear = d.ally_gear.get(i).into_iter().flat_map(|g| g.values().copied()).collect();
            (hero_id, type_id, gear)
        });
        self.add_team(d.started_ms, d.stage_id, 1, team);
    }

    /// Counts `fights` fights of one team: per champion (roster id, type id,
    /// worn piece ids).
    fn add_team(
        &mut self,
        started_ms: u64,
        stage_id: i64,
        fights: u32,
        team: impl IntoIterator<Item = (i64, i64, Vec<i64>)>,
    ) {
        for (hero_id, type_id, gear) in team {
            let bump = |e: &mut UsageEntry| {
                e.fights += fights;
                if started_ms >= e.last_ms {
                    e.last_ms = started_ms;
                    e.stage_id = stage_id;
                    e.hero_id = hero_id;
                    e.type_id = type_id;
                }
            };
            if hero_id > 0 {
                bump(self.champions.entry(hero_id.to_string()).or_default());
            }
            for piece in gear.into_iter().filter(|&p| p > 0) {
                bump(self.pieces.entry(piece.to_string()).or_default());
            }
        }
    }
}

/// The record's loader — the one place that reads the stored document. A
/// missing or unreadable one is an empty record.
pub fn load(store: &Store, account: &str) -> Usage {
    serde_json::from_value(store.family_value(account, USAGE_FAMILY)).unwrap_or_default()
}

fn update(store: &Store, account: &str, f: impl FnOnce(&mut Usage)) {
    let _gate = GATE.lock().unwrap_or_else(|e| e.into_inner());
    let mut usage = load(store, account);
    let before = usage.clone();
    f(&mut usage);
    if usage == before {
        return;
    }
    match serde_json::to_string(&usage) {
        Ok(json) => {
            if let Err(e) = store.put_family(account, USAGE_FAMILY, &json) {
                log::warn!("usage record: could not store it: {e}");
            }
        }
        Err(e) => log::warn!("usage record: could not serialize it: {e}"),
    }
}

/// A fight was archived on `account`. Before the one-time fill has run it
/// is left to that fill, which reads it from the archive — counting it here
/// too would count it twice.
pub fn record(store: &Store, account: &str, digest: &FightDigest) {
    update(store, account, |u| {
        if u.filled {
            u.add(digest);
        }
    });
}

/// Battles the app played on `account` that no recording holds — a quick
/// battle (they count as used; a background run's
/// count through [`settle_run`]). The gear is what the stored roster says
/// each champion wears now; a champion the roster does not hold is skipped.
/// Not left to the one-time fill: the archive never sees these battles.
pub fn record_unrecorded(
    store: &Store,
    account: &str,
    started_ms: u64,
    stage_id: i64,
    hero_ids: &[i64],
    fights: u32,
) {
    if fights == 0 || hero_ids.is_empty() {
        return;
    }
    let team = team_of(&store.family_value(account, ROSTER_FAMILY), hero_ids);
    update(store, account, |u| u.add_team(started_ms, stage_id, fights, team));
}

/// The app started a background run on `account`: its battles are counted
/// as [`settle_run`] reads them. A run before it that never read ended is
/// given up.
pub fn begin_run(store: &Store, account: &str, started_ms: u64, stage_id: i64, hero_ids: &[i64]) {
    if hero_ids.is_empty() {
        return;
    }
    let run = PendingRun { hero_ids: hero_ids.to_vec(), stage_id, started_ms, counted: 0 };
    update(store, account, |u| u.pending = Some(run));
}

/// The game's background run as read now (`run`, and the champions the game
/// lists for it): the pending run's battles not yet counted are counted, and
/// once it reads ended it is done. Another squad is another run (results
/// seen in the game itself, or lost to a game restart): the pending run then
/// ends uncounted. An empty list while a run is going is no answer: nothing
/// counts, and the pending run waits. A list that would not read never
/// reaches here (the callers skip it).
pub fn settle_run(store: &Store, account: &str, run: &BackgroundState, heroes: &[i64]) {
    let Some(p) = load(store, account).pending else { return };
    let (fresh, keep) = settle(&p, run, heroes);
    let team = if fresh > 0 {
        team_of(&store.family_value(account, ROSTER_FAMILY), &p.hero_ids)
    } else {
        Vec::new()
    };
    update(store, account, |u| {
        // Replaced meanwhile by a newer run: that one is not this tally's.
        if u.pending.as_ref() != Some(&p) {
            return;
        }
        if fresh > 0 {
            u.add_team(p.started_ms, p.stage_id, fresh, team);
        }
        match &mut u.pending {
            Some(q) if keep => q.counted += fresh,
            _ => u.pending = None,
        }
    });
}

/// [`settle_run`]'s answer: battles to count now, and whether the pending
/// run is kept.
fn settle(p: &PendingRun, run: &BackgroundState, heroes: &[i64]) -> (u32, bool) {
    let same = !heroes.is_empty() && {
        let (mut a, mut b) = (heroes.to_vec(), p.hero_ids.clone());
        a.sort_unstable();
        b.sort_unstable();
        a == b
    };
    let fresh =
        if same { u32::try_from(run.battles).unwrap_or(0).saturating_sub(p.counted) } else { 0 };
    (fresh, run.active && (same || heroes.is_empty()))
}

/// `hero_ids` as (roster id, type id, worn piece ids) off the roster document.
fn team_of(roster: &Value, hero_ids: &[i64]) -> Vec<(i64, i64, Vec<i64>)> {
    let rows = roster.get(ROSTER_FAMILY).and_then(Value::as_array);
    hero_ids
        .iter()
        .filter_map(|&id| {
            let row = rows?.iter().find(|c| c.get("id").and_then(Value::as_i64) == Some(id))?;
            Some((id, crate::roster::int(row, "typeId"), crate::roster::worn_ids(row).collect()))
        })
        .collect()
}

/// The ids a family of `{ "<family>": [ { "id": .. } ] }` holds.
pub(crate) fn ids_of(doc: &Value, family: &str) -> HashSet<i64> {
    doc.get(family)
        .and_then(Value::as_array)
        .map(|a| a.iter().filter_map(|p| p.get("id").and_then(Value::as_i64)).collect())
        .unwrap_or_default()
}

/// Roster id → type id.
fn roster_types(doc: &Value) -> HashMap<i64, i64> {
    doc.get(ROSTER_FAMILY)
        .and_then(Value::as_array)
        .map(|a| {
            a.iter()
                .filter_map(|c| Some((c.get("id")?.as_i64()?, c.get("typeId")?.as_i64()?)))
                .collect()
        })
        .unwrap_or_default()
}

/// Fills the record once from the archive. The archive is shared by every
/// account, so a fight counts only when one of its allies is a champion of
/// THIS account (same roster id, same type id), and only pieces and
/// champions the account still has are kept — long-sold gear does not come
/// back.
fn backfill(
    u: &mut Usage,
    fights: &[FightDigest],
    pieces: &HashSet<i64>,
    roster: &HashMap<i64, i64>,
) {
    for d in fights {
        let ours = d
            .ally_hero_ids
            .iter()
            .zip(&d.ally_type_ids)
            .any(|(h, t)| *h > 0 && roster.get(h) == Some(t));
        if ours {
            u.add(d);
        }
    }
    u.pieces.retain(|id, _| id.parse().is_ok_and(|n: i64| pieces.contains(&n)));
    u.champions.retain(|id, _| id.parse().is_ok_and(|n: i64| roster.contains_key(&n)));
    u.filled = true;
}

/// Marks entries the account no longer has, clears the mark on those found
/// again, and drops those missing for `keep_days` or longer.
fn reconcile(
    u: &mut Usage,
    pieces: &HashSet<i64>,
    roster: &HashSet<i64>,
    now_ms: u64,
    keep_days: u32,
) {
    let keep_ms = u64::from(keep_days) * DAY_MS;
    let sweep = |map: &mut BTreeMap<String, UsageEntry>, have: &HashSet<i64>| {
        map.retain(|id, e| {
            let present = id.parse().is_ok_and(|n: i64| have.contains(&n));
            if present {
                e.missing_since_ms = None;
                return true;
            }
            let since = *e.missing_since_ms.get_or_insert(now_ms);
            now_ms.saturating_sub(since) < keep_ms
        });
    };
    sweep(&mut u.pieces, pieces);
    sweep(&mut u.champions, roster);
}

/// A sync of `account` finished: fill once from the archive, then reconcile.
/// An empty vault or roster is not trusted (a read that came back with
/// nothing) — nothing is marked missing on it.
///
/// Every sync ends here, the quiet poll every few seconds included, and
/// parsing the vault and roster only to find nothing moved cost ~0.2 s a
/// poll on a full account (`store::tests::quiet_poll_cost`). So it runs only
/// when an input moved since the last reconcile: the vault, the roster, the
/// record itself, the keep setting or the day (what a missing entry's expiry
/// counts in).
pub fn after_sync(
    store: &Store,
    account: &str,
    archive: Option<&Path>,
    now_ms: u64,
    keep_days: u32,
) {
    let inputs = || ReconciledFrom {
        stamps: [VAULT_FAMILY, ROSTER_FAMILY, USAGE_FAMILY].map(|f| store.family_stamp(account, f)),
        day: now_ms / DAY_MS,
        keep_days,
    };
    let lock = || store.usage_reconciled.lock().unwrap_or_else(|e| e.into_inner());
    if lock().get(account) == Some(&inputs()) {
        return;
    }
    reconcile_after_sync(store, account, archive, now_ms, keep_days);
    lock().insert(account.to_string(), inputs());
}

/// The inputs [`after_sync`] last reconciled an account against.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ReconciledFrom {
    stamps: [(i64, i64); 3],
    day: u64,
    keep_days: u32,
}

fn reconcile_after_sync(
    store: &Store,
    account: &str,
    archive: Option<&Path>,
    now_ms: u64,
    keep_days: u32,
) {
    let vault = store.family_value(account, VAULT_FAMILY);
    let roster_doc = store.family_value(account, ROSTER_FAMILY);
    let pieces = ids_of(&vault, VAULT_FAMILY);
    let roster = roster_types(&roster_doc);
    if pieces.is_empty() || roster.is_empty() {
        return;
    }
    let fights = match (load(store, account).filled, archive) {
        (false, Some(dir)) => Some(crate::fightarchive::read_index(dir).fights),
        _ => None,
    };
    let roster_ids: HashSet<i64> = roster.keys().copied().collect();
    update(store, account, |u| {
        if let Some(fights) = &fights {
            backfill(u, fights, &pieces, &roster);
        }
        reconcile(u, &pieces, &roster_ids, now_ms, keep_days);
    });
}

/// SFC's `lastUsed` rows for the account: `{ id, lastUse }` per piece, the
/// time as a Julian day number — the shape RSL Helper's own database stores
/// and SFC converts to local time on its side.
pub fn sfc_rows(store: &Store, account: &str) -> Value {
    let rows: Vec<Value> = load(store, account)
        .pieces
        .iter()
        .filter(|(_, e)| e.last_ms > 0)
        .filter_map(|(id, e)| {
            let id: i64 = id.parse().ok()?;
            Some(json!({ "id": id, "lastUse": julian_day(e.last_ms) }))
        })
        .collect();
    Value::Array(rows)
}

/// Unix ms → Julian day number.
fn julian_day(ms: u64) -> f64 {
    ms as f64 / DAY_MS as f64 + 2_440_587.5
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A made-up fight: one ally slot per (hero id, type id, piece ids).
    fn fight(started_ms: u64, stage_id: i64, allies: &[(i64, i64, &[i64])]) -> FightDigest {
        let mut d: FightDigest = serde_json::from_value(json!({
            "key": format!("k{started_ms}"), "startedMs": started_ms, "turns": 1,
            "stageId": stage_id, "engineVersion": 0, "allies": [], "enemies": [],
            "enemyTypeIds": [], "hasBoss": false, "skillsCast": [], "effectsSeen": [],
            "victory": null
        }))
        .expect("a digest");
        for (hero, ty, gear) in allies {
            d.ally_hero_ids.push(*hero);
            d.ally_type_ids.push(*ty);
            d.ally_gear
                .push(gear.iter().enumerate().map(|(i, p)| ((i + 1).to_string(), *p)).collect());
        }
        d
    }

    #[test]
    fn a_pending_run_counts_each_battle_once_and_ends_with_its_run() {
        let p = PendingRun { hero_ids: vec![11, 12], stage_id: 7, started_ms: 1, counted: 3 };
        let run = |active, battles| BackgroundState { active, battles, victories: 0, stage_id: 7 };
        // Going, 5 played: 2 new, kept.
        assert_eq!(settle(&p, &run(true, 5), &[12, 11]), (2, true));
        // Ended at 20 (after a Stop, or while the app was closed): 17, done.
        assert_eq!(settle(&p, &run(false, 20), &[11, 12]), (17, false));
        // Another squad's run (a game restart, results seen in the game): done, uncounted.
        assert_eq!(settle(&p, &run(false, 9), &[]), (0, false));
        assert_eq!(settle(&p, &run(true, 9), &[13]), (0, false));
        // No champions read while going: no answer, kept.
        assert_eq!(settle(&p, &run(true, 9), &[]), (0, true));
    }

    #[test]
    fn a_fight_counts_its_champions_and_their_pieces() {
        let mut u = Usage::default();
        u.add(&fight(1_000, 7, &[(11, 500, &[901, 902])]));
        u.add(&fight(500, 8, &[(11, 500, &[901])]));
        let p = &u.pieces["901"];
        assert_eq!((p.fights, p.last_ms, p.stage_id, p.hero_id), (2, 1_000, 7, 11));
        assert_eq!(u.champions["11"].fights, 2);
        assert_eq!(u.pieces["902"].fights, 1);
    }

    #[test]
    fn backfill_takes_only_this_accounts_fights_and_what_it_still_has() {
        let roster = HashMap::from([(11, 500)]);
        let pieces = HashSet::from([901]);
        let fights = [
            fight(1_000, 7, &[(11, 500, &[901, 999])]),
            // Another account: the same roster id is another champion.
            fight(2_000, 7, &[(11, 777, &[901])]),
        ];
        let mut u = Usage::default();
        backfill(&mut u, &fights, &pieces, &roster);
        assert!(u.filled);
        assert_eq!(u.pieces["901"].fights, 1);
        assert!(!u.pieces.contains_key("999"), "a piece the account no longer has stays out");
    }

    #[test]
    fn a_missing_entry_is_kept_through_the_grace_time_then_dropped() {
        let mut u = Usage::default();
        u.add(&fight(1_000, 7, &[(11, 500, &[901])]));
        let none = HashSet::new();
        let roster = HashSet::from([11]);
        reconcile(&mut u, &none, &roster, 10 * DAY_MS, 28);
        assert_eq!(u.pieces["901"].missing_since_ms, Some(10 * DAY_MS));
        // Found again: the mark is cleared.
        reconcile(&mut u, &HashSet::from([901]), &roster, 20 * DAY_MS, 28);
        assert_eq!(u.pieces["901"].missing_since_ms, None);
        reconcile(&mut u, &none, &roster, 30 * DAY_MS, 28);
        reconcile(&mut u, &none, &roster, 57 * DAY_MS, 28);
        assert!(u.pieces.contains_key("901"), "27 days missing: kept");
        reconcile(&mut u, &none, &roster, 58 * DAY_MS, 28);
        assert!(!u.pieces.contains_key("901"), "28 days missing: dropped");
        assert!(u.champions.contains_key("11"));
    }

    #[test]
    fn an_unrecorded_battle_counts_what_the_roster_says_its_team_wears() {
        let roster = json!({ (ROSTER_FAMILY): [
            { "id": 11, "typeId": 500, "artifacts": { "1": 901, "2": 902 } },
            { "id": 12, "typeId": 600, "artifacts": {} },
        ]});
        let team = team_of(&roster, &[11, 99]);
        assert_eq!(team.len(), 1, "a champion the roster does not hold is skipped");
        let mut u = Usage::default();
        u.add_team(1_000, 7, 3, team);
        let p = &u.pieces["902"];
        assert_eq!((p.fights, p.last_ms, p.stage_id, p.hero_id, p.type_id), (3, 1_000, 7, 11, 500));
        assert_eq!(u.champions["11"].fights, 3);
    }

    #[test]
    fn sfc_time_is_a_julian_day() {
        assert_eq!(julian_day(0), 2_440_587.5);
    }
}
