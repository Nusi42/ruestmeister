//! The Classic and Tag Team arenas: the enemy list as the game shows it, a
//! new list, the game's own saved teams, opening one enemy's champion picker,
//! and the result screen's arena fields.
//!
//! Both lists are ONE recipe with per-kind paths (SSOT `arena.boards`, the
//! reasoning in `arena._boardsComment`). Picking WHICH enemy and WHICH team is
//! not here: that is the arena step's decision (`src/arenaPlan.ts`), made on
//! what this reads. Fielding the team and playing the battle is the same
//! picker start every other place uses (`heroes_selection::start_with`).

use crate::dump::{field_i32, field_i64, has_fields, member};
use appconfig::{app_messages, UiMsg};
use gamelink::surface::{surface, ArenaBoardPaths};
use gamelink::{GameLink, LinkError, LinkResult};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;
use tokio::time::sleep;

/// Which enemy list. The wire spelling is camelCase, as the TS side writes it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ArenaKind {
    Classic,
    TagTeam,
}

impl ArenaKind {
    fn paths(self) -> &'static ArenaBoardPaths {
        let b = &surface().arena.boards;
        match self {
            ArenaKind::Classic => &b.classic,
            ArenaKind::TagTeam => &b.tag_team,
        }
    }

    /// The kind's champion picker dialog.
    pub fn picker(self) -> &'static str {
        &self.paths().picker
    }
}

/// How the last battle against this enemy on THIS list went.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum EnemyStatus {
    /// Not played on this list.
    None,
    /// They beat us; the game still lets us play them again.
    Lost,
    /// We beat them; the row is locked until a new list.
    Won,
}

/// One enemy as the list shows them.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArenaEnemy {
    pub row: usize,
    pub user_id: i64,
    pub name: String,
    /// The enemy's clan tag; empty when they have none or it is not read.
    pub clan: String,
    /// Their clan's full name, read with the tag; empty without one.
    pub clan_name: String,
    /// Exact power of the defence (Tag Team: all three teams together).
    pub team_power: i64,
    /// The whole account's power.
    pub account_power: i64,
    pub status: EnemyStatus,
    pub playable: bool,
    /// Their defence teams, champions by grade-free type id, in field order
    /// (Classic one team, Tag Team three).
    pub teams: Vec<Vec<i64>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArenaBoard {
    pub kind: ArenaKind,
    pub enemies: Vec<ArenaEnemy>,
    /// A new list costs nothing right now.
    pub free_refresh: bool,
    /// The game's own countdown text to the next free list.
    pub free_refresh_in: String,
    /// Seconds until the free list comes back (negative = overdue), off the
    /// model; None when it would not read.
    pub free_refresh_secs: Option<i64>,
    /// When the list last changed (unix ms), off the model; None when unread.
    pub refreshed_ms: Option<i64>,
    /// What a paid new list costs in gems (shown even while free).
    pub refresh_gems: Option<i64>,
    /// The tokens a battle here spends, as the account holds them.
    pub tokens: Option<f64>,
}

/// READ — whether the kind's enemy list is on the game's screen now: its
/// dialog answers. Opens nothing.
pub async fn is_open(link: &GameLink, kind: ArenaKind) -> bool {
    link.context_inspect_quiet(&kind.paths().list, None).await.is_ok()
}

/// Opens the kind's screen unless it is already up.
pub async fn ensure_open(link: &GameLink, kind: ArenaKind) -> LinkResult<()> {
    if is_open(link, kind).await {
        return Ok(());
    }
    let p = kind.paths();
    link.navigate(&p.screen).await?;
    sleep(Duration::from_millis(500)).await;
    if wait_open(link, &p.list, Duration::from_secs(10)).await {
        return Ok(());
    }
    Err(rejected(UiMsg::new(app_messages::ARENA_DID_NOT_OPEN)))
}

/// Row `i`: its path, its model record's path, and that record. None past
/// the last row (the walk stops at the first row that does not answer).
async fn row_at(link: &GameLink, p: &ArenaBoardPaths, i: usize) -> Option<(String, String, Value)> {
    let row = format!("{}/{}/#{i}", p.tab, p.rows);
    let model_path = format!("{row}/{}", p.row_model);
    let model = link.context_inspect_quiet(&p.list, Some(&model_path)).await.ok()?;
    Some((row, model_path, model))
}

/// Whether the free new list is ready now.
async fn free_refresh(link: &GameLink, p: &ArenaBoardPaths) -> bool {
    let f = &surface().arena.board;
    get_bool(link, &p.list, &format!("{}/{}", p.tab, f.free_refresh_available))
        .await
        .unwrap_or(false)
}

/// What a paid new list costs in gems, as the tab shows it.
async fn refresh_price(link: &GameLink, p: &ArenaBoardPaths) -> Option<i64> {
    let f = &surface().arena.board;
    get_string(link, &p.list, &format!("{}/{}", p.tab, f.refresh_price_count))
        .await
        .and_then(|s| gamelink::shown::count(&s))
        .and_then(|n| i64::try_from(n).ok())
}

/// Reads a property's value through its getter (`{"returned": {...}}`).
pub(crate) async fn getter(link: &GameLink, dialog: &str, path: &str) -> Option<Value> {
    let g = &surface().arena.board.getter;
    link.context_call_read(dialog, Some(path), g).await.ok()?.get("returned").cloned()
}

pub(crate) async fn get_string(link: &GameLink, dialog: &str, path: &str) -> Option<String> {
    getter(link, dialog, path).await?.get("string")?.as_str().map(str::to_owned)
}

pub(crate) async fn get_bool(link: &GameLink, dialog: &str, path: &str) -> Option<bool> {
    getter(link, dialog, path).await?.get("bool")?.as_bool()
}

/// How long a list just opened may wait for its enemies' clans: two of the
/// game's 5 s fetch rounds and their answers (SSOT `arena._clansComment`),
/// `CLAN_WAIT_TRIES` looks `CLAN_WAIT_POLL` apart.
const CLAN_WAIT_TRIES: usize = 60;
const CLAN_WAIT_POLL: Duration = Duration::from_millis(250);

/// An enemy's clan as the game's notes name it.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct EnemyClan {
    pub tag: String,
    pub name: String,
}

/// A player's clan off the game's notes, by user id (SSOT
/// `arena._clansComment`): `Some(None)` they have none, `Some(Some(_))`
/// theirs, `None` while the game has not fetched their notes yet. One look,
/// no wait; reads only.
pub async fn clan_of(link: &GameLink, user_id: i64) -> Option<Option<EnemyClan>> {
    let c = &surface().arena.clans;
    let user = link.appmodel_inspect_quiet(&format!("{}.{user_id}", c.user_notes)).await.ok()?;
    let Some(id) = member(&user, &c.user_alliance_id)?.as_i64() else {
        return Some(None);
    };
    let clan = link.appmodel_inspect_quiet(&format!("{}.{id}", c.alliance_notes)).await.ok()?;
    let tag = member(&clan, &c.alliance_tag)?.as_str()?.to_owned();
    let name = member(&clan, &c.alliance_name).and_then(Value::as_str).unwrap_or_default();
    Some(Some(EnemyClan { tag, name: name.to_owned() }))
}

/// Every row's clan, waited for while the game fetches the notes: `read(i)`
/// is row i's look (`clan_of`). Only rows still unknown are looked at again,
/// and the wait ends once every row is known (a player without a clan is
/// known at once) or after `CLAN_WAIT_TRIES` looks; a row unknown then has
/// none read.
// ponytail: a game gone mid-wait costs the whole wait; end it on an
// unreachable bridge if that ever shows.
async fn clans_once_known<F, Fut>(rows: usize, read: F) -> Vec<Option<EnemyClan>>
where
    F: Fn(usize) -> Fut,
    Fut: std::future::Future<Output = Option<Option<EnemyClan>>>,
{
    let mut known: Vec<Option<Option<EnemyClan>>> = vec![None; rows];
    for look in 0..CLAN_WAIT_TRIES {
        let pending: Vec<usize> = (0..rows).filter(|&i| known[i].is_none()).collect();
        if pending.is_empty() {
            break;
        }
        if look > 0 {
            sleep(CLAN_WAIT_POLL).await;
        }
        let now = futures_util::future::join_all(pending.iter().map(|&i| read(i))).await;
        for (i, k) in pending.into_iter().zip(now) {
            known[i] = k;
        }
    }
    known.into_iter().map(Option::flatten).collect()
}

/// The list as the game shows it now. Opens the screen first if needed.
pub async fn read_board(link: &GameLink, kind: ArenaKind) -> LinkResult<ArenaBoard> {
    ensure_open(link, kind).await?;
    read_open_board(link, kind).await
}

/// READ — the list as the game shows it now, only while the player has the
/// kind's screen open themselves; None while it is not open. Opens nothing:
/// opening a screen is a write.
pub async fn read_board_shown(link: &GameLink, kind: ArenaKind) -> LinkResult<Option<ArenaBoard>> {
    if !is_open(link, kind).await {
        return Ok(None);
    }
    read_open_board(link, kind).await.map(Some)
}

/// The list off a screen that is open.
async fn read_open_board(link: &GameLink, kind: ArenaKind) -> LinkResult<ArenaBoard> {
    let p = kind.paths();
    let f = &surface().arena.board;
    // Before the rows: a new list taken while they are read then has a later
    // time than this board's, so a reader comparing the two reads it again.
    let free = free_refresh_state(link, kind).await;
    // Walk rows until one stops answering — the list is short (10 here).
    let mut rows = Vec::new();
    for i in 0..MAX_ROWS {
        let Some((row, model_path, model)) = row_at(link, p, i).await else {
            break;
        };
        let Some(user_id) = field_i64(&model, &f.user_id) else {
            break;
        };
        rows.push((i, row, model_path, model, user_id));
    }
    // The clans off the game's notes, not the row's text: the row shows them
    // only once the same notes arrive (SSOT `arena._clansComment`).
    let users: Vec<i64> = rows.iter().map(|r| r.4).collect();
    let clans = clans_once_known(users.len(), |i| clan_of(link, users[i]));
    // Each row's reads go out together: every request is a hop onto the
    // game's frame, and the bridge serves the ones queued in one frame
    // together — one row after another was ~200 frames, 3 s a list (Tag Team).
    let enemies = futures_util::future::join_all(rows.into_iter().map(
        |(i, row, model_path, model, user_id)| async move {
            let (status, playable) = if p.team_status.is_empty() {
                let status = status_of(field_i32(&model, &f.status));
                let playable = get_bool(link, &p.list, &format!("{row}/{}", p.row_playable))
                    .await
                    .unwrap_or(false);
                (status, playable)
            } else {
                // Tag Team: the enemy's own status stays None; each defence team
                // says how its battle went, and two decide the series.
                let mut won = 0;
                let mut lost = 0;
                let reads = futures_util::future::join_all((0..p.teams_per_battle).map(|t| {
                    let path = format!("{row}/{}/#{t}/{}", p.teams, p.team_status);
                    async move {
                        getter(link, &p.list, &path).await.and_then(|v| v.get("int")?.as_i64())
                    }
                }))
                .await;
                for v in reads {
                    match status_of(v) {
                        EnemyStatus::Won => won += 1,
                        EnemyStatus::Lost => lost += 1,
                        EnemyStatus::None => {}
                    }
                }
                let majority = p.teams_per_battle / 2 + 1;
                let status = if won >= majority {
                    EnemyStatus::Won
                } else if lost >= majority {
                    EnemyStatus::Lost
                } else {
                    EnemyStatus::None
                };
                // One series per enemy per list: a played enemy is done.
                (status, won + lost == 0)
            };
            ArenaEnemy {
                row: i,
                user_id,
                name: match link
                    .context_inspect_quiet(&p.list, Some(&format!("{model_path}/{}", f.name)))
                    .await
                    .ok()
                    .and_then(|d| d.get("string").and_then(Value::as_str).map(str::to_owned))
                {
                    Some(n) if !n.is_empty() => n,
                    _ => get_string(link, &p.list, &format!("{row}/{}", p.row_name))
                        .await
                        .unwrap_or_default(),
                },
                clan: String::new(),
                clan_name: String::new(),
                team_power: team_power(link, p, &model_path).await,
                account_power: field_i64(&model, &f.account_power).unwrap_or(0),
                status,
                playable,
                teams: enemy_teams(link, p, &row).await,
            }
        },
    ));
    let (mut enemies, clans) = futures_util::future::join(enemies, clans).await;
    for (enemy, clan) in enemies.iter_mut().zip(clans) {
        let clan = clan.unwrap_or_default();
        enemy.clan = clan.tag;
        enemy.clan_name = clan.name;
    }
    let free_refresh_in =
        get_string(link, &p.list, &format!("{}/{}", p.tab, f.free_refresh_time_left))
            .await
            .unwrap_or_default();
    Ok(ArenaBoard {
        kind,
        enemies,
        free_refresh: free_refresh(link, p).await,
        free_refresh_secs: free.map(|f| f.secs),
        refreshed_ms: free.map(|f| f.refreshed_ms),
        free_refresh_in,
        refresh_gems: refresh_price(link, p).await,
        tokens: link.resources().await.ok().and_then(|r| r.get(&p.tokens).copied()),
    })
}

/// When the list last changed and when the free one comes back — a model
/// read, no screen (`board._freeEveryComment`). Any new list, free or paid,
/// by the app or by hand, moves `refreshed_ms`.
#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FreeRefresh {
    /// The last new list (unix ms).
    pub refreshed_ms: i64,
    /// Seconds until the free list comes back (negative = overdue).
    pub secs: i64,
}

/// READ — [`FreeRefresh`] for `kind`; None when the model will not read.
pub async fn free_refresh_state(link: &GameLink, kind: ArenaKind) -> Option<FreeRefresh> {
    let p = kind.paths();
    let f = &surface().arena.board;
    let (path, field) = p.free_every.rsplit_once('.')?;
    let (last, every) = futures_util::future::join(
        link.inspect_members(&p.last_refresh),
        link.appmodel_inspect(path),
    )
    .await;
    let last_ms = ticks_to_unix_ms(last.ok()?.get(&f.ticks)?.as_i64()?);
    let every = member(&every.ok()?, field)?.as_i64()?;
    Some(FreeRefresh {
        refreshed_ms: last_ms,
        secs: free_secs_left(last_ms, every, appconfig::now_ms()),
    })
}

/// Seconds from `now_ms` until `last_ms` + `every_secs`.
fn free_secs_left(last_ms: i64, every_secs: i64, now_ms: i64) -> i64 {
    (last_ms + every_secs * 1000 - now_ms).div_euclid(1000)
}

/// The game's countdown text ('14m 57s', '-3d -11h') in seconds: every part
/// a number and a unit letter of `units`, else None.
pub(crate) fn countdown_secs(
    text: &str,
    units: &std::collections::HashMap<String, i64>,
) -> Option<i64> {
    let mut total = 0;
    let mut parts = 0;
    for part in text.split_whitespace() {
        let at = part.find(|c: char| c.is_alphabetic())?;
        let (n, unit) = part.split_at(at);
        total += n.parse::<i64>().ok()? * units.get(unit)?;
        parts += 1;
    }
    (parts > 0).then_some(total)
}

fn status_of(v: Option<i64>) -> EnemyStatus {
    let f = &surface().arena.board;
    match v {
        Some(s) if s == f.status_we_won => EnemyStatus::Won,
        Some(s) if s == f.status_we_lost => EnemyStatus::Lost,
        _ => EnemyStatus::None,
    }
}

const MAX_ROWS: usize = 32;
/// Champions per defence team, at most — the walk stops at the first gap.
const MAX_HEROES: usize = 6;

/// Exact defence power: the model's setup(s), summed over Tag Team's three.
async fn team_power(link: &GameLink, p: &ArenaBoardPaths, model_path: &str) -> i64 {
    let f = &surface().arena.board;
    let setups: Vec<String> = if p.setups_is_list {
        (0..p.teams_per_battle).map(|t| format!("{model_path}/{}/#{t}", p.setups)).collect()
    } else {
        vec![format!("{model_path}/{}", p.setups)]
    };
    let mut total = 0;
    for s in setups {
        if let Ok(d) = link.context_inspect_quiet(&p.list, Some(&s)).await {
            total += field_i32(&d, &f.combat_power).unwrap_or(0);
        }
    }
    total
}

/// The defence teams, each a list of grade-free champion type ids.
async fn enemy_teams(link: &GameLink, p: &ArenaBoardPaths, row: &str) -> Vec<Vec<i64>> {
    let f = &surface().arena.board;
    let team_roots: Vec<String> = if p.teams.is_empty() {
        vec![row.to_owned()]
    } else {
        (0..p.teams_per_battle).map(|t| format!("{row}/{}/#{t}", p.teams)).collect()
    };
    futures_util::future::join_all(team_roots.into_iter().map(|root| async move {
        // Every slot asked at once; the team ends at the first that does not
        // answer, as it did when they were asked one by one.
        let reads = futures_util::future::join_all((0..MAX_HEROES).map(|h| {
            let mut path = format!("{root}/{}/#{h}", p.heroes);
            if !p.hero_avatar.is_empty() {
                path = format!("{path}/{}", p.hero_avatar);
            }
            async move { link.context_inspect_quiet(&p.list, Some(&path)).await }
        }))
        .await;
        reads
            .into_iter()
            .map_while(Result::ok)
            .filter_map(|d| field_i32(&d, &f.hero_base_type).filter(|id| *id > 0))
            .collect::<Vec<_>>()
    }))
    .await
}

/// What asking for a new list did.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RefreshOutcome {
    /// It cost nothing.
    pub free: bool,
    /// Gems it cost (0 when free).
    pub gems: i64,
}

/// Asks the game for a new list. Free while the free one is ready, else it
/// spends the shown gem price AT ONCE — the game asks nothing. `max_gems` is
/// the caller's ceiling for a paid one: above it, nothing is pressed.
pub async fn refresh(
    link: &GameLink,
    kind: ArenaKind,
    max_gems: i64,
) -> LinkResult<RefreshOutcome> {
    ensure_open(link, kind).await?;
    let p = kind.paths();
    let free = free_refresh(link, p).await;
    let gems = if free {
        0
    } else {
        let Some(price) = refresh_price(link, p).await else {
            return Err(rejected(UiMsg::new(app_messages::ARENA_LIST_PRICE_UNREAD)));
        };
        if price > max_gems {
            return Err(rejected(
                UiMsg::new(app_messages::ARENA_LIST_TOO_DEAR)
                    .with("max", max_gems)
                    .with("price", price),
            ));
        }
        price
    };
    link.context_call(&p.list, Some(&p.tab), &p.refresh, None).await?;
    // The list re-reads itself a beat after the press.
    sleep(Duration::from_millis(1500)).await;
    Ok(RefreshOutcome { free, gems })
}

/// What a token refill did.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RefillOutcome {
    /// A held refill was used — no gems.
    pub item: bool,
    /// Gems it cost (0 for a held refill).
    pub gems: i64,
    pub tokens_before: f64,
    pub tokens_after: f64,
    /// When the held refill would have run out (unix ms); None for a bought one.
    pub item_valid_till_ms: Option<i64>,
}

/// .NET DateTime ticks (100 ns since 0001-01-01, the Kind bits masked off)
/// as unix milliseconds.
pub fn ticks_to_unix_ms(raw: i64) -> i64 {
    const KIND_MASK: i64 = 0x3FFF_FFFF_FFFF_FFFF;
    const UNIX_EPOCH_TICKS: i64 = 621_355_968_000_000_000;
    ((raw & KIND_MASK) - UNIX_EPOCH_TICKS) / 10_000
}

/// Refills the kind's tokens: a held refill first, else one bought for at
/// most `max_gems` (0 = held refills only). Refuses while a token is left —
/// tokens over the cap are lost (SSOT `arena._refillComment`). `held_within`:
/// a held refill is used only when it runs out within that span, and kept
/// otherwise; None uses any.
pub async fn refill(
    link: &GameLink,
    kind: ArenaKind,
    max_gems: i64,
    held_within: Option<Duration>,
) -> LinkResult<RefillOutcome> {
    ensure_open(link, kind).await?;
    let p = kind.paths();
    let counters = &surface().arena.refill.counters;
    refill_at(link, &p.list, counters, &p.tokens, p.token_resource, max_gems, held_within).await
}

/// Why a held refill that runs out at `till` (unix ms, `i64::MAX` = unread)
/// is kept for later; None when it may be used now.
fn refill_kept(till: i64, within: Option<Duration>, now: i64) -> Option<UiMsg> {
    if crate::daily::lasts_within(till, within, now) {
        return None;
    }
    Some(if till == i64::MAX {
        UiMsg::new(app_messages::ARENA_REFILL_KEPT_UNREAD)
    } else {
        UiMsg::new(app_messages::ARENA_REFILL_KEPT).with("hours", (till - now) / 3_600_000)
    })
}

/// [`refill`] on a screen already open: `list` the dialog whose resource
/// counters (the list at `counters`) hold the token counter
/// (`token_resource`), `tokens` the
/// resource key the account's tokens read under. Live Arena's screen has
/// the same counters (SSOT `_liveArenaComment`).
pub(crate) async fn refill_at(
    link: &GameLink,
    list: &str,
    counters: &str,
    tokens_key: &str,
    token_resource: i64,
    max_gems: i64,
    held_within: Option<Duration>,
) -> LinkResult<RefillOutcome> {
    let r = &surface().arena.refill;
    let tokens = || async { link.resources().await.ok().and_then(|m| m.get(tokens_key).copied()) };
    // Unread is refused like full: a refill applied over the cap is lost.
    let Some(before) = tokens().await else {
        return Err(rejected(UiMsg::new(app_messages::ARENA_TOKENS_UNREAD)));
    };
    if before >= 1.0 {
        return Err(rejected(UiMsg::new(app_messages::ARENA_TOKENS_LEFT)));
    }
    // A held refill is an inbox item. With nothing to spend only one can
    // help: opening the refill window just to close it again looks like a
    // purchase that failed. An unread inbox still asks the window.
    let held = crate::daily::inbox_resource(link, tokens_key).await.ok();
    if let Some(held) = held {
        match held {
            None if max_gems <= 0 => {
                return Err(rejected(UiMsg::new(app_messages::ARENA_REFILL_NONE_HELD)));
            }
            Some(h) if max_gems <= 0 || h.item => {
                if let Some(kept) = refill_kept(h.till, held_within, appconfig::now_ms()) {
                    return Err(rejected(kept));
                }
            }
            _ => {}
        }
    }
    // One held as a black-market item is collected (SSOT
    // `inbox._refillItemsComment`): the flask's way. Should nothing come, the
    // window below is asked, where it then shows as held — and nothing is
    // bought over it.
    let tried_item = held.flatten().filter(|h| h.item);
    if let Some(h) = tried_item {
        match crate::daily::collect_and_wait(link, h.id, tokens_key).await {
            Ok(n) => {
                return Ok(RefillOutcome {
                    item: true,
                    gems: 0,
                    tokens_before: before,
                    tokens_after: before + f64::from(n),
                    item_valid_till_ms: (h.till < i64::MAX).then_some(h.till),
                })
            }
            Err(err) => log::warn!("refill item {} gave no {tokens_key}: {err}", h.id),
        }
    }
    let mut counter = None;
    for i in 0..MAX_COUNTERS {
        let path = format!("{counters}/#{i}");
        let Ok(d) = link.context_inspect_quiet(list, Some(&path)).await else {
            break;
        };
        if field_i32(&d, &r.resource_type) == Some(token_resource) {
            counter = Some(path);
            break;
        }
    }
    let Some(counter) = counter else {
        return Err(rejected(UiMsg::new(app_messages::ARENA_NO_TOKEN_COUNTER)));
    };
    link.context_call(list, Some(&counter), &r.open_refill, None).await?;
    if !wait_open(link, &r.overlay, Duration::from_secs(5)).await {
        return Err(rejected(UiMsg::new(app_messages::ARENA_REFILL_DID_NOT_OPEN)));
    }
    let close = || async {
        let _ = link.context_call(&r.overlay, None, &r.close, None).await;
        wait_gone(link, &r.overlay).await;
    };
    let item = get_bool(link, &r.overlay, &r.owned).await.unwrap_or(false);
    let valid_till = if item {
        link.context_inspect_quiet(&r.overlay, Some(&r.owned_item))
            .await
            .ok()
            .and_then(|d| field_i64(&d, &r.valid_till))
            .map(ticks_to_unix_ms)
    } else {
        None
    };
    if let Some(kept) =
        valid_till.and_then(|till| refill_kept(till, held_within, appconfig::now_ms()))
    {
        close().await;
        return Err(rejected(kept));
    }
    let gems = if item {
        0
    } else {
        if tried_item.is_some() {
            close().await;
            return Err(rejected(UiMsg::new(app_messages::ARENA_REFILL_NO_TOKENS)));
        }
        if get_bool(link, &r.overlay, &r.can_purchase).await == Some(false) {
            close().await;
            return Err(rejected(UiMsg::new(app_messages::ARENA_REFILL_NOT_SOLD)));
        }
        let price = get_string(link, &r.overlay, &r.price)
            .await
            .and_then(|s| gamelink::shown::count(&s))
            .and_then(|n| i64::try_from(n).ok());
        match price {
            Some(price) if price <= max_gems => price,
            Some(price) => {
                close().await;
                return Err(rejected(
                    UiMsg::new(app_messages::ARENA_REFILL_TOO_DEAR)
                        .with("max", max_gems)
                        .with("price", price),
                ));
            }
            None => {
                close().await;
                return Err(rejected(UiMsg::new(app_messages::ARENA_REFILL_PRICE_UNREAD)));
            }
        }
    };
    link.context_call(&r.overlay, None, if item { &r.apply_item } else { &r.purchase }, None)
        .await?;
    let mut after = None;
    for _ in 0..20 {
        sleep(Duration::from_millis(500)).await;
        after = tokens().await.filter(|&a| a > before);
        if after.is_some() {
            break;
        }
    }
    // A held refill closes the window itself; anything still up is left.
    let still_up = link.context_inspect_quiet(&r.overlay, None).await.is_ok();
    if still_up {
        close().await;
    }
    if !item {
        verify!(
            "arena refill bought for {gems:?} gems — tokens {before} -> {after:?}, window still up {still_up}"
        );
    }
    let Some(after) = after else {
        return Err(rejected(UiMsg::new(app_messages::ARENA_REFILL_NO_TOKENS)));
    };
    Ok(RefillOutcome {
        item,
        gems,
        tokens_before: before,
        tokens_after: after,
        item_valid_till_ms: valid_till,
    })
}

/// Resource counters on a screen, at most.
pub(crate) const MAX_COUNTERS: usize = 8;

/// Opens the champion picker for the enemy with `user_id`. Rows reorder
/// after every new list, so the enemy is found by id, never by row number.
/// Free: the token goes at the start, not here.
pub async fn open_enemy(link: &GameLink, kind: ArenaKind, user_id: i64) -> LinkResult<()> {
    ensure_open(link, kind).await?;
    let p = kind.paths();
    let f = &surface().arena.board;
    let mut found = None;
    for i in 0..MAX_ROWS {
        let Some((row, model_path, model)) = row_at(link, p, i).await else {
            break;
        };
        if field_i64(&model, &f.user_id) == Some(user_id) {
            found = Some((row, model_path));
            break;
        }
    }
    let Some((row, model_path)) = found else {
        return Err(rejected(UiMsg::new(app_messages::ARENA_ENEMY_GONE)));
    };
    if p.open_picker_takes_model {
        link.context_call_obj(&p.list, Some(&row), &p.open_picker, &model_path).await?;
    } else {
        link.context_call(&p.list, Some(&row), &p.open_picker, None).await?;
    }
    sleep(Duration::from_millis(250)).await;
    if wait_open(link, &p.picker, Duration::from_secs(6)).await {
        return Ok(());
    }
    Err(rejected(UiMsg::new(app_messages::PICKER_DID_NOT_OPEN)))
}

/// One of the game's saved teams.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedTeam {
    pub id: i64,
    pub name: String,
    /// Where the game lists it (1-based).
    pub position: i64,
    /// Owned champion ids, in field order.
    pub hero_ids: Vec<i64>,
}

/// The game's saved PvP teams, in the game's order. Empty slots are left out.
pub async fn saved_teams(link: &GameLink) -> LinkResult<Vec<SavedTeam>> {
    saved_teams_of(link, &surface().arena.saved_teams.kind).await
}

/// The game's saved teams of one group (a `HeroesAiPresetType` name — each
/// place's picker lists only its own, SSOT `keyLegs._presetTypesComment`),
/// in the game's order. Empty slots are left out.
pub async fn saved_teams_of(link: &GameLink, kind: &str) -> LinkResult<Vec<SavedTeam>> {
    let s = &surface().arena.saved_teams;
    let items = link.inspect_items(&s.path).await?;
    let mut out = Vec::new();
    for (i, it) in items.iter().enumerate() {
        if it.get(&s.type_field).and_then(Value::as_str) != Some(kind) {
            continue;
        }
        if it.get(&s.empty_field).and_then(Value::as_bool) == Some(true) {
            continue;
        }
        let hero_ids = saved_team_heroes(link, i).await?;
        if hero_ids.is_empty() {
            continue;
        }
        out.push(SavedTeam {
            id: it.get(&s.id_field).and_then(Value::as_i64).unwrap_or(0),
            name: it.get(&s.name_field).and_then(Value::as_str).unwrap_or_default().to_owned(),
            position: it.get(&s.position_field).and_then(Value::as_i64).unwrap_or(0),
            hero_ids,
        });
    }
    out.sort_by_key(|t| t.position);
    Ok(out)
}

/// The champion ids of the saved team at `index` of the game's whole
/// saved-team list (every group, not only the arenas'), in field order.
pub(crate) async fn saved_team_heroes(link: &GameLink, index: usize) -> LinkResult<Vec<i64>> {
    let s = &surface().arena.saved_teams;
    let heroes = link.inspect_items(&format!("{}.#{index}.{}", s.path, s.heroes)).await?;
    Ok(heroes.iter().filter_map(|h| h.get(&s.hero_id).and_then(Value::as_i64)).collect())
}

/// Loads saved teams onto the open picker the GAME's way, so their skill
/// instructions come along (1 id for Classic, 3 for Tag Team). Returns the
/// squad the picker then holds.
pub async fn select_saved_teams(
    link: &GameLink,
    kind: ArenaKind,
    ids: &[i64],
) -> LinkResult<Vec<i64>> {
    crate::heroes_selection::select_presets(link, kind.picker(), ids).await
}

/// Fields OUR champions on the open picker, one by one and in order (Tag
/// Team: battle 1's four, then 2's, then 3's) — an app team rather than a
/// saved one, and the only way below the level saved teams need. Returns the
/// squad the picker then holds.
///
/// The saved teams the picker remembers are dropped first: a start is
/// checked against them, and refused with another squad (SSOT
/// `arena.savedTeams._selectedComment`). Then the squad is emptied — Tag
/// Team's own call, Classic row by row — since picking fills slots in click
/// order (`_savedTeamsComment`), the leader first.
///
/// Classic with NO saved team on the picker skips both:
/// [`select_squad`] already keeps the champions standing in
/// the order asked and swaps only the rest, so the same team twice in a row
/// is left as it stands instead of being taken out and put back — and a
/// team sharing only its leader keeps her while the new picks fill the empty
/// slots in click order (verified live, `arena_smoke play …
/// heroes`). A saved team on the picker — or one that will not read —
/// still gets the full reset: its skill instructions must not ride on an
/// app team.
///
/// A Tag Team squad the picker did not take whole is REFUSED: the three teams
/// are cut from one list of twelve, so a champion short puts everyone behind
/// her in the wrong battle. Classic plays on, one champion short.
///
/// [`select_squad`]: crate::heroes_selection::select_squad
pub async fn select_heroes(
    link: &GameLink,
    kind: ArenaKind,
    hero_ids: &[i64],
) -> LinkResult<Vec<i64>> {
    // Refused before the reset below writes anything (select_squad refuses
    // too, but only after the picker was emptied).
    if hero_ids.is_empty() {
        return Err(rejected(UiMsg::new(app_messages::NO_CHAMPIONS_TO_FIELD)));
    }
    let p = kind.paths();
    // Only Classic asks: Tag Team always takes its own one-call reset.
    if p.clear_teams.is_empty()
        && crate::heroes_selection::selected_presets(link, &p.picker)
            .await
            .is_some_and(|ids| ids.is_empty())
    {
        return crate::heroes_selection::select_squad(link, &p.picker, hero_ids).await;
    }
    let s = &surface().arena.saved_teams;
    link.context_call_ints(&p.picker, None, &s.select, &[], None).await?;
    if p.clear_teams.is_empty() {
        crate::heroes_selection::clear_squad(link, &p.picker).await?;
    } else {
        link.context_call(&p.picker, None, &p.clear_teams, None).await?;
        sleep(Duration::from_millis(300)).await;
    }
    let squad = crate::heroes_selection::select_squad(link, &p.picker, hero_ids).await?;
    match (kind, not_taken(hero_ids, &squad)) {
        (ArenaKind::TagTeam, count) if count > 0 => {
            Err(rejected(UiMsg::new(app_messages::TAG_TEAM_CANT_PICK).with("count", count)))
        }
        _ => Ok(squad),
    }
}

/// How many of the champions asked for the picker does not hold.
fn not_taken(asked: &[i64], squad: &[i64]) -> usize {
    asked.iter().filter(|id| !squad.contains(id)).count()
}

/// One battle of a Tag Team series (Classic has the one).
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArenaRound {
    pub won: Option<bool>,
    pub points: Option<i64>,
    /// Both teams' power as the screen rounds it ('837.13K' read as 837130).
    pub player_power: Option<i64>,
    pub enemy_power: Option<i64>,
    /// The round's champion tables, ours then theirs — what a QUICK series
    /// leaves, since it records no fight.
    pub heroes: Vec<ArenaHero>,
}

/// What the result screens said, read on the way out of them.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArenaResult {
    /// The battle (Tag Team: the series).
    pub won: Option<bool>,
    /// Arena points it gave, net (negative for a loss).
    pub points: Option<i64>,
    pub enemy_name: Option<String>,
    pub enemy_power: Option<i64>,
    pub player_power: Option<i64>,
    pub quick: bool,
    /// Tag Team: each battle in order. Classic: empty.
    pub rounds: Vec<ArenaRound>,
    /// Classic: the result screen's champion tables, ours then theirs —
    /// what a QUICK battle leaves, since it records no fight. Tag Team: empty.
    pub heroes: Vec<ArenaHero>,
}

/// One champion off the result screen.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArenaHero {
    pub type_id: i64,
    pub ally: bool,
    pub dealt: i64,
    pub taken: i64,
    pub healed: i64,
}

/// Reads the result and LEAVES it, back to the enemy list — `None` when no
/// result came up within `wait`. Classic has one screen; Tag Team two in a
/// row (SSOT `arena._tagTeamResultComment`), after a quick battle's overlay.
pub async fn finish(
    link: &GameLink,
    kind: ArenaKind,
    wait: Duration,
) -> LinkResult<Option<ArenaResult>> {
    match kind {
        ArenaKind::Classic => finish_classic(link, wait).await,
        ArenaKind::TagTeam => finish_tag_team(link, wait).await,
    }
}

pub(crate) async fn wait_open(link: &GameLink, dialog: &str, wait: Duration) -> bool {
    let until = std::time::Instant::now() + wait;
    loop {
        if link.context_inspect_quiet(dialog, None).await.is_ok() {
            return true;
        }
        if std::time::Instant::now() >= until {
            return false;
        }
        sleep(Duration::from_millis(300)).await;
    }
}

pub(crate) async fn wait_gone(link: &GameLink, dialog: &str) {
    for _ in 0..20 {
        sleep(Duration::from_millis(250)).await;
        if link.context_inspect_quiet(dialog, None).await.is_err() {
            return;
        }
    }
}

pub(crate) fn int_of(v: Option<Value>) -> Option<i64> {
    v.and_then(|v| v.get("int").and_then(Value::as_i64))
}

async fn finish_classic(link: &GameLink, wait: Duration) -> LinkResult<Option<ArenaResult>> {
    let dialog = &surface().arena.dialogs.battle_finish;
    if !wait_open(link, dialog, wait).await {
        return Ok(None);
    }
    let r = &surface().arena.result;
    let fin = &surface().battle.finish;
    let root = link.context_inspect_quiet(dialog, None).await.ok();
    let won =
        int_of(getter(link, dialog, &fin.result_type_path).await).and_then(|v| fin.won_from(v));
    let out = ArenaResult {
        won,
        // A value-type FIELD on the root, never a path (SSOT `_resultComment`).
        points: root.as_ref().filter(|d| has_fields(d)).and_then(|d| field_i64(d, &r.points)),
        enemy_name: get_string(link, dialog, &r.enemy_name).await,
        enemy_power: int_of(getter(link, dialog, &r.enemy_power).await),
        player_power: int_of(getter(link, dialog, &r.player_power).await),
        quick: false,
        rounds: Vec::new(),
        heroes: both_tables(link, dialog, &r.player_hero_stats, &r.enemy_hero_stats).await,
    };
    link.context_call(dialog, None, &r.close, None).await?;
    wait_gone(link, dialog).await;
    Ok(Some(out))
}

/// A result screen's two champion tables, ours then theirs. Read-only.
async fn both_tables(link: &GameLink, dialog: &str, ours: &str, theirs: &str) -> Vec<ArenaHero> {
    let mut out = Vec::new();
    for (list, ally) in [(ours, true), (theirs, false)] {
        for row in crate::battle::finish_rows(link, dialog, list).await {
            // A row with no champion (type 0): a Tag Team quick match's
            // table leaves some of theirs blank. It names nobody.
            if row.base_type_id <= 0 {
                continue;
            }
            out.push(ArenaHero {
                type_id: row.base_type_id,
                ally,
                dealt: row.dealt,
                taken: row.taken,
                healed: row.healed,
            });
        }
    }
    out
}

/// '837.13K' → 837130; a plain grouped number as is.
fn shown_power(s: &str) -> Option<i64> {
    let s = s.trim();
    let mult = match s.chars().last()? {
        'K' | 'k' => 1e3,
        'M' | 'm' => 1e6,
        'B' | 'b' => 1e9,
        _ => return gamelink::shown::count(s).and_then(|n| i64::try_from(n).ok()),
    };
    let num = &s[..s.len() - 1];
    num.replace(',', ".").parse::<f64>().ok().map(|v| (v * mult).round() as i64)
}

async fn finish_tag_team(link: &GameLink, wait: Duration) -> LinkResult<Option<ArenaResult>> {
    let t = &surface().arena.tag_team_result;
    let fin = &surface().battle.finish;
    // A quick series' overlay closes itself; the reward dialog follows it.
    if !wait_open(link, &t.reward_dialog, wait).await {
        return Ok(None);
    }
    let mut out = ArenaResult {
        won: get_bool(link, &t.reward_dialog, &t.series_won).await,
        points: int_of(getter(link, &t.reward_dialog, &t.net_points).await),
        quick: get_bool(link, &t.reward_dialog, &t.is_quick).await.unwrap_or(false),
        ..Default::default()
    };
    link.context_call(&t.reward_dialog, None, &t.close, None).await?;
    wait_gone(link, &t.reward_dialog).await;
    let d = &t.summary_dialog;
    if wait_open(link, d, Duration::from_secs(8)).await {
        out.enemy_name = get_string(link, d, &t.enemy_name).await;
        for i in 0..ArenaKind::TagTeam.paths().teams_per_battle {
            let row = format!("{}/#{i}", t.rounds);
            let Some(result) = int_of(getter(link, d, &format!("{row}/{}", t.round_result)).await)
            else {
                break;
            };
            let power = |field: String| async move {
                get_string(link, d, &field).await.and_then(|s| shown_power(&s))
            };
            out.rounds.push(ArenaRound {
                won: fin.won_from(result),
                points: int_of(getter(link, d, &format!("{row}/{}", t.round_points)).await),
                player_power: power(format!("{row}/{}", t.round_player_power)).await,
                enemy_power: power(format!("{row}/{}", t.round_enemy_power)).await,
                heroes: both_tables(
                    link,
                    d,
                    &format!("{row}/{}", t.round_player_hero_stats),
                    &format!("{row}/{}", t.round_enemy_hero_stats),
                )
                .await,
            });
        }
        out.player_power = out.rounds.iter().map(|r| r.player_power).sum();
        out.enemy_power = out.rounds.iter().map(|r| r.enemy_power).sum();
        link.context_call(d, None, &t.close, None).await?;
        wait_gone(link, d).await;
    }
    Ok(Some(out))
}

fn rejected(m: UiMsg) -> LinkError {
    crate::refused("arena", m)
}

/// One row of the game's arena log (SSOT `arena._defenceLogComment`): a
/// battle someone else STARTED against our defence, or (`mine`) one WE
/// started — played by a routine or by hand alike. Ids are GRADED type ids,
/// as the log names them.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DefenceRow {
    pub user_id: i64,
    pub name: String,
    pub at_ms: i64,
    /// We started it: our attack on their defence.
    pub mine: bool,
    /// From OUR side: true = the defence held (`mine`: we won).
    pub won: Option<bool>,
    pub points: Option<i64>,
    /// Their teams (Tag Team three), champions by graded type id — the
    /// attackers, or (`mine`) the defence we attacked.
    pub attackers: Vec<Vec<i64>>,
    /// Tag Team: each round from our side; Classic empty.
    pub rounds: Vec<Option<bool>>,
    /// The other side's exact power, summed over Tag Team's three; `None`
    /// where the row's setup carried none.
    pub power: Option<i64>,
    /// Their clan's tag and full name as the game's notes hold them now
    /// (`clan_of`, one look); empty when none is known.
    pub clan: String,
    pub clan_name: String,
}

/// The kind's log paths.
fn defence_paths(kind: ArenaKind) -> &'static gamelink::surface::DefenceLogPaths {
    let d = &surface().arena.defence_log;
    match kind {
        ArenaKind::Classic => &d.classic,
        ArenaKind::TagTeam => &d.tag_team,
    }
}

/// The exact power of a setup (`TeamSetup`), or of a list of them summed;
/// `None` where any of them did not answer: a part of the sum is no exact
/// power, and a try is counted by it.
async fn setup_power(link: &GameLink, path: &str, is_list: bool) -> Option<i64> {
    let d = &surface().arena.defence_log;
    let one = |p: String| async move {
        link.inspect_members(&p).await.ok()?.get(&d.power).and_then(Value::as_i64)
    };
    if !is_list {
        return one(path.to_owned()).await.filter(|&p| p > 0);
    }
    let n = link.inspect_items(path).await.ok()?.len();
    let mut total = 0;
    for i in 0..n {
        total += one(format!("{path}.#{i}")).await?;
    }
    Some(total).filter(|&p| p > 0)
}

/// The champions of a setup (`TeamSetup`), or of each setup in a list of
/// them, by graded type id.
async fn setup_teams(link: &GameLink, path: &str, is_list: bool) -> Vec<Vec<i64>> {
    let d = &surface().arena.defence_log;
    let team = |p: String| async move {
        link.inspect_items(&format!("{p}.{}", d.slots))
            .await
            .unwrap_or_default()
            .iter()
            .filter_map(|h| h.get(&d.hero_type).and_then(Value::as_i64))
            .collect::<Vec<i64>>()
    };
    if !is_list {
        let t = team(path.to_owned()).await;
        return if t.is_empty() { Vec::new() } else { vec![t] };
    }
    let n = link.inspect_items(path).await.map(|v| v.len()).unwrap_or(0);
    let mut out = Vec::new();
    for i in 0..n {
        out.push(team(format!("{path}.#{i}")).await);
    }
    out
}

/// A round's status as the walker renders an enum element: its name, one
/// character per key ("Won" → {"0":"W","1":"o","2":"n"}), or a plain string.
fn enum_name(v: &Value) -> String {
    if let Some(s) = v.as_str() {
        return s.to_owned();
    }
    let Some(m) = v.as_object() else { return String::new() };
    let mut keys: Vec<(usize, &str)> =
        m.iter().filter_map(|(k, c)| Some((k.parse().ok()?, c.as_str()?))).collect();
    keys.sort_by_key(|(i, _)| *i);
    keys.into_iter().map(|(_, c)| c).collect()
}

/// Whether a log row is OUR attack (`Some(true)`), someone else's on our
/// defence (`Some(false)`), or unreadable (`None`, left out).
fn started_by_us(r: &serde_json::Map<String, Value>) -> Option<bool> {
    r.get(&surface().arena.defence_log.initiated).and_then(Value::as_bool).map(|theirs| !theirs)
}

/// The game's log rows, both sides, in the order the game keeps them.
/// Reads only. A row it cannot date or side is left out — the merges key
/// on the time.
pub async fn defence_log(link: &GameLink, kind: ArenaKind) -> LinkResult<Vec<DefenceRow>> {
    let d = &surface().arena.defence_log;
    let p = defence_paths(kind);
    let rows = link.inspect_items(&p.logs).await?;
    // Each row's reads go out together, as the board's do (`read_board`):
    // one row after another was ~150 frames, 3.5-6.5 s a look.
    let out = futures_util::future::join_all(rows.iter().enumerate().map(|(i, r)| async move {
        let mine = started_by_us(r)?;
        let row = format!("{}.#{i}", p.logs);
        let time = link.inspect_members(&format!("{row}.{}", d.time)).await.unwrap_or_default();
        let ticks = time.get(&d.ticks).and_then(Value::as_i64)?;
        let rounds = if p.attackers_is_list {
            link.inspect_values(&format!("{row}.{}", d.rounds))
                .await
                .unwrap_or_default()
                .iter()
                .map(|o| {
                    let name = enum_name(o);
                    if name == d.round_won {
                        Some(true)
                    } else if name == d.round_lost {
                        Some(false)
                    } else {
                        None
                    }
                })
                .collect()
        } else {
            Vec::new()
        };
        let user_id = r.get(&d.user_id).and_then(Value::as_i64).unwrap_or(0);
        let clan = clan_of(link, user_id).await.flatten().unwrap_or_default();
        Some(DefenceRow {
            user_id,
            name: r.get(&d.name).and_then(Value::as_str).unwrap_or_default().to_owned(),
            at_ms: ticks_to_unix_ms(ticks),
            mine,
            won: r.get(&d.won).and_then(Value::as_bool),
            points: r.get(&d.points).and_then(Value::as_i64),
            attackers: setup_teams(link, &format!("{row}.{}", p.attackers), p.attackers_is_list)
                .await,
            rounds,
            power: setup_power(link, &format!("{row}.{}", p.attackers), p.attackers_is_list).await,
            clan: clan.tag,
            clan_name: clan.name,
        })
    }))
    .await
    .into_iter()
    .flatten()
    .collect();
    Ok(out)
}

/// Our defence as it stands NOW (the log keeps no copy of what defended
/// back then), by graded type id.
pub async fn defence_now(link: &GameLink, kind: ArenaKind) -> Vec<Vec<i64>> {
    let p = defence_paths(kind);
    setup_teams(link, &p.defence, p.defence_is_list).await
}

#[cfg(test)]
mod tests {
    use super::{
        clans_once_known, refill_kept, shown_power, ticks_to_unix_ms, EnemyClan, CLAN_WAIT_TRIES,
    };
    use appconfig::app_messages;
    use std::cell::Cell;
    use std::time::Duration;

    #[test]
    fn a_kept_refill_says_its_hours_only_when_they_were_read() {
        let hour = Some(Duration::from_secs(3600));
        assert!(refill_kept(3_600_000, hour, 0).is_none());
        let key = |till: i64| refill_kept(till, hour, 0).map(|m| m.key);
        assert_eq!(key(7_200_000).as_deref(), Some(app_messages::ARENA_REFILL_KEPT));
        assert_eq!(key(i64::MAX).as_deref(), Some(app_messages::ARENA_REFILL_KEPT_UNREAD));
    }

    /// The clans read off rows whose notes show `looks[row]` one look after
    /// another (the last one from then on; None, not fetched yet; Some(""),
    /// no clan), and how many looks went to each row.
    async fn clans_of(looks: &[&[Option<&str>]]) -> (Vec<Option<String>>, Vec<usize>) {
        let n: Vec<Cell<usize>> = looks.iter().map(|_| Cell::new(0)).collect();
        let clans = clans_once_known(looks.len(), |i| {
            let at = n[i].get();
            n[i].set(at + 1);
            let look = looks[i][at.min(looks[i].len() - 1)];
            std::future::ready(look.map(|t| {
                (!t.is_empty()).then(|| EnemyClan { tag: t.to_owned(), name: format!("{t} clan") })
            }))
        })
        .await;
        (clans.into_iter().map(|c| c.map(|c| c.tag)).collect(), n.iter().map(Cell::get).collect())
    }

    #[tokio::test(start_paused = true)]
    async fn clans_known_at_once_take_one_look() {
        let (clans, looks) = clans_of(&[&[Some("A")], &[Some("")]]).await;
        assert_eq!(clans, [Some("A".to_owned()), None]);
        assert_eq!(looks, [1, 1]);
    }

    #[tokio::test(start_paused = true)]
    async fn a_row_whose_notes_come_late_is_waited_for_alone() {
        let late: &[Option<&str>] = &[None, None, None, Some("B")];
        let (clans, looks) = clans_of(&[&[Some("A")], late]).await;
        assert_eq!(clans, [Some("A".to_owned()), Some("B".to_owned())]);
        assert_eq!(looks, [1, 4]);
    }

    #[tokio::test(start_paused = true)]
    async fn nobody_with_a_clan_costs_no_wait() {
        let (clans, looks) = clans_of(&[&[Some("")], &[Some("")]]).await;
        assert_eq!(clans, [None, None]);
        assert_eq!(looks, [1, 1]);
    }

    #[tokio::test(start_paused = true)]
    async fn notes_that_never_come_end_the_wait_at_the_cap() {
        let start = tokio::time::Instant::now();
        let (clans, looks) = clans_of(&[&[Some("A")], &[None]]).await;
        assert_eq!(clans, [Some("A".to_owned()), None]);
        assert_eq!(looks, [1, CLAN_WAIT_TRIES]);
        assert!(start.elapsed() < Duration::from_secs(16));
    }

    #[test]
    fn reads_a_held_refills_expiry() {
        // ValidTill of the Classic refill read live.
        assert_eq!(ticks_to_unix_ms(639_267_876_829_130_000), 1_791_190_882_913);
    }

    #[test]
    fn reads_the_rounded_power_the_summary_shows() {
        assert_eq!(shown_power("837.13K"), Some(837_130));
        assert_eq!(shown_power("2.64M"), Some(2_640_000));
        assert_eq!(shown_power("69,770"), Some(69_770));
        assert_eq!(shown_power(""), None);
    }

    #[test]
    fn a_round_status_reads_whether_the_walker_spells_it_or_names_it() {
        let spelled = serde_json::json!({"0": "W", "1": "o", "2": "n"});
        assert_eq!(super::enum_name(&spelled), "Won");
        assert_eq!(super::enum_name(&serde_json::json!("Defeated")), "Defeated");
        assert_eq!(super::enum_name(&serde_json::json!(null)), "");
    }

    #[test]
    fn a_log_row_is_ours_or_theirs_by_who_started_it() {
        let field = &gamelink::surface::surface().arena.defence_log.initiated;
        let row = |v: serde_json::Value| {
            let mut m = serde_json::Map::new();
            m.insert(field.clone(), v);
            m
        };
        assert_eq!(super::started_by_us(&row(serde_json::json!(false))), Some(true));
        assert_eq!(super::started_by_us(&row(serde_json::json!(true))), Some(false));
        assert_eq!(super::started_by_us(&row(serde_json::json!(null))), None);
    }
}

#[cfg(test)]
mod countdown_tests {
    use super::countdown_secs;

    #[test]
    fn free_list_deadline() {
        use super::free_secs_left;
        // Refreshed at t=0, free every 900 s.
        assert_eq!(free_secs_left(0, 900, 0), 900);
        assert_eq!(free_secs_left(0, 900, 897_500), 2);
        assert_eq!(free_secs_left(0, 900, 900_000), 0);
        assert_eq!(free_secs_left(0, 900, 903_000), -3);
    }

    #[test]
    fn reads_the_games_countdown() {
        let units = gamelink::surface::surface().arena.board.countdown_units.clone();
        assert_eq!(countdown_secs("2s", &units), Some(2));
        assert_eq!(countdown_secs("14m 57s", &units), Some(897));
        assert_eq!(countdown_secs("-3d -11h", &units), Some(-3 * 86400 - 11 * 3600));
        assert_eq!(countdown_secs("", &units), None);
        assert_eq!(countdown_secs("bald", &units), None);
        assert_eq!(countdown_secs("5x", &units), None);
    }
}
