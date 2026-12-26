//! Daily collection tasks — free, idempotent claims fired through the
//! game's own command layer.
//!
//! Every task states a precondition and is skipped unless it holds.
//! Dispatching a command for a feature the account has not unlocked (no
//! clan, mine not producing) raises a client-side exception that pops an
//! error dialog in game, so "try it and see" is not acceptable.
//!
//! All game type/path/command names come from the SSOT
//! (`gamelink::surface`) — never string literals here.

use appconfig::{app_messages, UiMsg};
use gamelink::surface::surface;
use gamelink::{Account, GameLink};
use serde::Serialize;

/// Why a task cannot run right now, or `None` when it can.
type Precondition = fn(&Account) -> Option<&'static str>;

struct CollectTask {
    label: &'static str,
    /// Full type name of the game's zero-argument command object.
    command: &'static str,
    blocked_because: Precondition,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum TaskStatus {
    /// Command accepted by the game's pipeline.
    Dispatched,
    /// Precondition not met — deliberately not attempted.
    Skipped,
    Failed,
}

#[derive(Debug, Clone, Serialize)]
pub struct TaskReport {
    pub task: String,
    pub status: TaskStatus,
    pub detail: Option<String>,
}

#[derive(Debug, thiserror::Error)]
pub enum DailyError {
    #[error("cannot read account state: {0}")]
    Account(#[from] gamelink::LinkError),
}

impl DailyError {
    /// The error as a command rejection the UI translates.
    pub fn rejection(self) -> String {
        match self {
            DailyError::Account(e) => appconfig::link_rejection(e),
        }
    }
}

/// Runs every collection task whose precondition holds, then the stateful
/// claims (quests, inbox).
///
/// `Dispatched` means the command entered the game's pipeline; the server
/// may still decline asynchronously, which surfaces in the bridge log.
pub async fn run_daily_collect(link: &GameLink) -> Result<Vec<TaskReport>, DailyError> {
    let account = link.account().await?;
    let cmds = &surface().commands;

    // Collection commands, each individually verified safe to dispatch. Grow
    // deliberately: parameterless commands only, each with a genuinely
    // sufficient precondition (a defaulted parameterized command crashes the
    // game).
    let tasks = [
        CollectTask {
            label: "Clan check-in",
            command: cmds.alliance_check_in.as_str(),
            blocked_because: |account| (!account.has_alliance).then_some("no clan joined"),
        },
        CollectTask {
            label: "Gem mine",
            command: cmds.collect_gems_from_mine.as_str(),
            blocked_because: |account| (account.pending_mine_gems == 0).then_some("no gems ready"),
        },
    ];

    let mut reports = Vec::with_capacity(tasks.len() + 2);
    for task in &tasks {
        if let Some(reason) = (task.blocked_because)(&account) {
            log::info!("daily-collect: skipping {} ({reason})", task.label);
            reports.push(TaskReport {
                task: task.label.to_owned(),
                status: TaskStatus::Skipped,
                detail: Some(reason.to_owned()),
            });
            continue;
        }

        log::info!("daily-collect: {}", task.label);
        reports.push(match link.game_command(task.command).await {
            Ok(()) => TaskReport {
                task: task.label.to_owned(),
                status: TaskStatus::Dispatched,
                detail: None,
            },
            Err(err) => TaskReport {
                task: task.label.to_owned(),
                status: TaskStatus::Failed,
                detail: Some(appconfig::link_rejection(err)),
            },
        });
    }

    reports.push(claim_quests(link).await);
    reports.push(collect_inbox(link).await);
    Ok(reports)
}

// ---------------------------------------------------------------------------
// Quest claims
// ---------------------------------------------------------------------------

/// Claims every completed-but-unclaimed quest (regular + daily/weekly).
async fn claim_quests(link: &GameLink) -> TaskReport {
    let quests = &surface().quests;

    // Live quest states (templates in the game's quest dict are stubs).
    let states = match link.inspect_items(&surface().paths.quest_states).await {
        Ok(items) => items,
        Err(err) => return failed("Quest claims", appconfig::link_rejection(err)),
    };

    let mut claimed = 0u32;
    let mut errors = 0u32;
    for quest in &states {
        if !quest_completed(quest) || prize_given(quest) {
            continue;
        }
        let Some(quest_id) = as_i64(quest.get(&quests.id_field)).filter(|id| *id > 0) else {
            continue;
        };
        match claim_state(link, quest, quest_id).await {
            Ok(()) => claimed += 1,
            Err(err) => {
                log::warn!("quest claim {quest_id} failed: {err}");
                errors += 1;
            }
        }
    }
    counted_report("Quest claims", claimed, errors, states.len())
}

/// A live quest state whose QuestStateId means "completed, prize pending".
/// Interop renders enums as names now but rendered numbers on older versions.
fn quest_completed(quest: &serde_json::Map<String, serde_json::Value>) -> bool {
    let quests = &surface().quests;
    enum_matches(
        quest.get(&quests.state_field),
        &quests.completed_state_name,
        quests.completed_state_number,
    )
}

/// A live quest state whose prize was already taken.
fn prize_given(quest: &serde_json::Map<String, serde_json::Value>) -> bool {
    quest.get(&surface().quests.prize_given_field).and_then(|v| v.as_bool()) == Some(true)
}

/// Claims one completed quest by the command its kind takes.
async fn claim_state(
    link: &GameLink,
    quest: &serde_json::Map<String, serde_json::Value>,
    quest_id: i64,
) -> gamelink::LinkResult<()> {
    let quests = &surface().quests;
    let cmds = &surface().commands;
    let proto = as_i64(quest.get(&quests.prototype_field)).unwrap_or(0);
    let periodic = as_i64(quest.get(&quests.periodic_group_field)).unwrap_or(0) > 0
        || (quests.periodic_proto_start..quests.periodic_proto_end).contains(&proto);
    // Periodic quests need their OWN claim command — the regular one is
    // silently rejected and the quest stays claimable forever.
    if periodic {
        link.game_command_with(&cmds.claim_periodic_quest_reward, &[quest_id], false).await
    } else if proto != 0 {
        link.game_command_with(&cmds.claim_quest_reward, &[quest_id, proto], false).await
    } else {
        link.game_command_with(&cmds.claim_quest_reward, &[quest_id], false).await
    }
}

/// WRITE — claims the completed advanced daily quests whose prize holds the
/// black-market `item` (SSOT `keyLegs.tagTeamKey`: the key to every open
/// crypt that 5 Tag Team Arena battles earn). Found by its prize, never by
/// id: the quest's prototype rotates. Answers how many were claimed, and
/// whether one is still in progress (its battles not all played yet).
pub async fn claim_quests_with_item(link: &GameLink, item: &str) -> Result<ItemQuests, String> {
    let quests = &surface().quests;
    let k = &surface().key_legs.tag_team_key;
    let states = link
        .inspect_items(&surface().paths.quest_states)
        .await
        .map_err(appconfig::link_rejection)?;
    let mut out = ItemQuests { claimed: 0, pending: false };
    for quest in &states {
        if quest.get(&k.advanced_field).is_none_or(|v| v.is_null()) || prize_given(quest) {
            continue;
        }
        let Some(quest_id) = as_i64(quest.get(&quests.id_field)).filter(|id| *id > 0) else {
            continue;
        };
        // Most quests' prize holds no items at all: a miss is routine.
        let prize = link
            .inspect_entries_quiet(&format!("{}.{quest_id}.{}", k.definitions, k.prize_items))
            .await
            .unwrap_or_default();
        if !prize.iter().any(|(key, _)| key == item) {
            continue;
        }
        if !quest_completed(quest) {
            out.pending = true;
            continue;
        }
        claim_state(link, quest, quest_id).await.map_err(appconfig::link_rejection)?;
        out.claimed += 1;
    }
    Ok(out)
}

/// What [`claim_quests_with_item`] found.
#[derive(Debug, Clone, Copy, Serialize)]
pub struct ItemQuests {
    pub claimed: u32,
    /// A quest with the item is not complete yet.
    pub pending: bool,
}

// ---------------------------------------------------------------------------
// Inbox collection
// ---------------------------------------------------------------------------

/// Collects every inbox item that can carry a prize. Per-item dispatch:
/// a single rejection (e.g. a capped resource) doesn't kill the batch —
/// the server rejects invalid items individually.
async fn collect_inbox(link: &GameLink) -> TaskReport {
    let ib = &surface().inbox;
    let items = match link.inspect_items(&ib.items_path).await {
        Ok(items) => items,
        Err(err) => return failed("Inbox", appconfig::link_rejection(err)),
    };

    // Managed construction of the collect command yields a broken native
    // object (silent no-op) — hence native construction (the `true`).
    let collect_cmd = &surface().commands.collect_reward_item;
    let notice_types = &ib.notice_types;

    let mut collected = 0u32;
    let mut errors = 0u32;
    for item in &items {
        let Some(id) = as_i64(item.get(&ib.id_field)).filter(|id| *id > 0) else {
            continue;
        };
        let type_id = item.get(&ib.type_id_field).and_then(|v| v.as_str()).unwrap_or_default();
        // Skip pure notices with no prize attached.
        if notice_types.iter().any(|t| t == type_id) {
            continue;
        }
        match link.game_command_with(collect_cmd, &[id], true).await {
            Ok(()) => collected += 1,
            Err(err) => {
                log::warn!("inbox collect {id} ({type_id}) failed: {err}");
                errors += 1;
            }
        }
    }
    counted_report("Inbox", collected, errors, items.len())
}

/// WRITE — claims the ONE inbox item giving `resource` (an account Resources
/// member name, SSOT `inbox._resourceClaimComment`) that runs out first, and
/// only if it runs out within `within` (None = any). Waits until the account
/// shows it; answers how much it gave, 0 when no item qualifies.
pub async fn claim_inbox_resource(
    link: &GameLink,
    resource: &str,
    within: Option<std::time::Duration>,
) -> Result<u32, String> {
    let held = inbox_resource(link, resource).await.map_err(appconfig::link_rejection)?;
    match held {
        Some(h) if lasts_within(h.till, within, appconfig::now_ms()) => {
            collect_and_wait(link, h.id, resource).await
        }
        _ => Ok(0),
    }
}

/// Whether what runs out at `till` (unix ms) does so within `within`
/// (None = any time).
pub(crate) fn lasts_within(till: i64, within: Option<std::time::Duration>, now: i64) -> bool {
    within.is_none_or(|w| till.saturating_sub(now) <= w.as_millis() as i64)
}

/// One inbox item as a claim reads it: what its Prize.Resources gives of one
/// resource, the first black-market item of its prize (item, count, kinds of
/// item), and when it runs out (raw ticks).
pub(crate) struct InboxRow {
    pub id: i64,
    pub resource: Option<f64>,
    pub item: Option<(String, i64, i64)>,
    pub ticks: Option<i64>,
}

/// Items per request: the paths travel in the request line.
const CHUNK: usize = 20;

/// READ — every inbox item with an id, with what it gives of `resource`.
/// Both prize shapes (SSOT `inbox._refillItemsComment`, `energy._comment`).
pub(crate) async fn inbox_rows(
    link: &GameLink,
    resource: &str,
) -> gamelink::LinkResult<Vec<InboxRow>> {
    let s = surface();
    let (e, ib) = (&s.energy, &s.inbox);
    let count = link.inspect_items(&ib.items_path).await?.len();
    let mut out = Vec::new();
    for from in (0..count).step_by(CHUNK) {
        let rows: Vec<[String; 6]> = (from..count.min(from + CHUNK))
            .map(|i| {
                let at = format!("{}.#{i}", ib.items_path);
                let prize = format!("{at}.{}", ib.prize_field);
                let bmi = format!("{prize}.{}", e.prize_items_field);
                [
                    format!("{at}.{}", ib.id_field),
                    format!("{prize}.{}.{resource}", ib.prize_resources_field),
                    format!("{bmi}.{}", e.first_key),
                    format!("{bmi}.{}", e.first_value),
                    format!("{bmi}.{}", e.entry_count),
                    format!("{at}.{}.{}", ib.valid_till_field, ib.ticks_field),
                ]
            })
            .collect();
        let got = link.probe_many(&rows.concat().join(",")).await?;
        let val = |p: &str| got.get(p).filter(|x| x.resolved).and_then(|x| x.value.as_ref());
        for [id, res, key, value, kinds, ticks] in &rows {
            let int = |p: &str| as_i64(val(p));
            let Some(id) = int(id).filter(|id| *id > 0) else { continue };
            let item = val(key)
                .and_then(|v| v.as_str())
                .and_then(|k| Some((k.to_string(), int(value)?, int(kinds)?)));
            let resource = val(res).and_then(serde_json::Value::as_f64);
            out.push(InboxRow { id, resource, item, ticks: int(ticks) });
        }
    }
    Ok(out)
}

/// Whether `row` gives `resource`: Some(false) on its Prize.Resources,
/// Some(true) as `refill_item` (a black-market item), None not at all.
fn gives(row: &InboxRow, refill_item: Option<&str>) -> Option<bool> {
    if row.resource.is_some_and(|r| r > 0.0) {
        return Some(false);
    }
    let (key, count, _) = row.item.as_ref()?;
    (Some(key.as_str()) == refill_item && *count > 0).then_some(true)
}

/// An inbox item that gives a resource.
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct HeldItem {
    /// When it runs out (unix ms; i64::MAX when the date did not read).
    pub till: i64,
    pub id: i64,
    /// Held as a black-market refill item, not on Prize.Resources.
    pub item: bool,
}

/// READ — the inbox item giving `resource` that runs out first, on its
/// Prize.Resources or as the resource's refill item (SSOT
/// `inbox.refillItems`). None when the inbox holds none.
pub(crate) async fn inbox_resource(
    link: &GameLink,
    resource: &str,
) -> gamelink::LinkResult<Option<HeldItem>> {
    let refill_item = surface().inbox.refill_items.get(resource).map(String::as_str);
    let rows = inbox_rows(link, resource).await?;
    Ok(first_to_run_out(&rows, refill_item, appconfig::now_ms()))
}

fn first_to_run_out(rows: &[InboxRow], refill_item: Option<&str>, now: i64) -> Option<HeldItem> {
    let mut best: Option<HeldItem> = None;
    for row in rows {
        let Some(item) = gives(row, refill_item) else { continue };
        // Unread expiry: treated as lasting, so a window keeps it.
        let till = row.ticks.map(crate::arena::ticks_to_unix_ms).unwrap_or(i64::MAX);
        if till <= now {
            continue;
        }
        if best.is_none_or(|b| till < b.till) {
            best = Some(HeldItem { till, id: row.id, item });
        }
    }
    best
}

/// WRITE — collects the one inbox item `id` and waits until the account shows
/// at least one `resource` more; answers how much came.
pub(crate) async fn collect_and_wait(
    link: &GameLink,
    id: i64,
    resource: &str,
) -> Result<u32, String> {
    let held = || async { link.resources().await.ok().and_then(|m| m.get(resource).copied()) };
    // Unreadable before the claim = nothing to measure the gain against.
    let before = held().await.ok_or_else(|| {
        UiMsg::new(app_messages::INBOX_RESOURCE_UNREADABLE)
            .with("resource", resource)
            .into_rejection()
    })?;
    link.game_command_with(&surface().commands.collect_reward_item, &[id], true)
        .await
        .map_err(appconfig::link_rejection)?;
    for _ in 0..20 {
        tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        // A whole unit: energy refills by itself in fractions.
        if let Some(after) = held().await.filter(|&a| a >= before + 1.0) {
            return Ok((after - before).round() as u32);
        }
    }
    Err(appconfig::err_msg(app_messages::INBOX_CLAIM_NOTHING_CAME))
}

/// WRITE — collects every clan boss chest still waiting for `boss` (an SSOT
/// `clanBoss.bosses` key), SSOT `keyLegs.clanBoss._pendingRewardsComment`.
/// Nothing waiting = no screen opens. Otherwise on the boss screen, for each
/// difficulty with a chest: select it, claim, and close the chest overlay
/// until it is gone (how many pages is not fixed). Answers how many
/// difficulties left the waiting list.
pub async fn collect_clan_boss_rewards(link: &GameLink, boss: &str) -> Result<u32, String> {
    use crate::arena::{get_bool, wait_gone, wait_open};
    use std::time::Duration;
    let s = &surface().key_legs.clan_boss;
    let cb = &surface().clan_boss;
    // With no chest waiting the game holds no dictionary at all: the field
    // is null. That reads as none waiting — but only while the parent still
    // names the field, so a renamed one keeps failing out loud.
    let waiting = || async {
        match link.inspect_entries(&s.pending).await {
            Ok(e) => Ok(e.len()),
            Err(err) => {
                let Some((parent, field)) = s.pending.rsplit_once('.') else { return Err(err) };
                match link.inspect_members(parent).await {
                    Ok(m) if m.get(field).is_some_and(serde_json::Value::is_null) => Ok(0),
                    _ => Err(err),
                }
            }
        }
    };
    let before = waiting().await.map_err(appconfig::link_rejection)?;
    if before == 0 {
        return Ok(0);
    }
    let entry = cb.bosses.get(boss).ok_or_else(|| {
        UiMsg::new(app_messages::CLAN_BOSS_UNKNOWN).with("boss", boss).into_rejection()
    })?;
    let dialog = &cb.enemies_dialog;
    let shown = || async {
        link.context_inspect_quiet(dialog, Some(&cb.screen.battle_path))
            .await
            .ok()
            .and_then(|d| crate::dump::field_i32(&d, &cb.screen.enemy_type))
    };
    // A screen open for another boss stays on it: close it first.
    if shown().await.is_some_and(|t| t != entry.enemy_type) {
        let _ = link.context_call(dialog, None, &cb.screen.close, None).await;
        wait_gone(link, dialog).await;
    }
    link.navigate(&entry.transition).await.map_err(appconfig::link_rejection)?;
    if !crate::dungeon::wait_for_dialog(link, dialog).await
        || shown().await != Some(entry.enemy_type)
    {
        return Err(appconfig::err_msg(app_messages::CLAN_BOSS_SCREEN_NOT_OPEN));
    }
    let rows = format!("{}/{}", s.battle_context, s.enemies);
    // Bounded: one claim per difficulty that was waiting, and a spare.
    for _ in 0..=before {
        let list =
            link.context_inspect_many(dialog, &[format!("{rows}/#*")]).await.unwrap_or_default();
        let mut next = None;
        for (path, d) in &list {
            if get_bool(link, dialog, &format!("{path}/{}", s.has_prizes)).await == Some(true) {
                next = crate::dump::field_i64(d, &cb.screen.row_id);
                break;
            }
        }
        let Some(id) = next else { break };
        link.context_call_args(
            dialog,
            Some(&s.battle_context),
            &s.select,
            &format!("l:{id}"),
            None,
        )
        .await
        .map_err(appconfig::link_rejection)?;
        let enabled = format!("{}/{}", s.battle_context, s.claim_enabled);
        let mut ready = false;
        for _ in 0..10 {
            if get_bool(link, dialog, &enabled).await == Some(true) {
                ready = true;
                break;
            }
            tokio::time::sleep(Duration::from_millis(300)).await;
        }
        if !ready {
            return Err(appconfig::err_msg(app_messages::CLAN_BOSS_CLAIM_NOT_READY));
        }
        link.context_call(dialog, Some(&s.battle_context), &s.claim, None)
            .await
            .map_err(appconfig::link_rejection)?;
        if !wait_open(link, &s.reward_overlay, Duration::from_secs(5)).await {
            return Err(appconfig::err_msg(app_messages::CLAN_BOSS_CHEST_NOT_OPEN));
        }
        // One page per chest, and a boss killed when the chest was earned
        // gives it twice: close until gone, never a counted number.
        for _ in 0..10 {
            if link.context_inspect_quiet(&s.reward_overlay, None).await.is_err() {
                break;
            }
            let _ = link.context_call(&s.reward_overlay, None, &s.reward_close, None).await;
            tokio::time::sleep(Duration::from_millis(600)).await;
        }
        if link.context_inspect_quiet(&s.reward_overlay, None).await.is_ok() {
            return Err(appconfig::err_msg(app_messages::CLAN_BOSS_CHEST_STAYED));
        }
    }
    let after = waiting().await.map_err(appconfig::link_rejection)?;
    Ok(before.saturating_sub(after) as u32)
}

// ---------------------------------------------------------------------------

/// True when an enum-valued field matches, however interop rendered it
/// (name string, numeric string, or number).
fn enum_matches(value: Option<&serde_json::Value>, name: &str, number: i64) -> bool {
    match value {
        Some(serde_json::Value::String(s)) => s == name || s.parse() == Ok(number),
        Some(serde_json::Value::Number(n)) => n.as_i64() == Some(number),
        _ => false,
    }
}

fn as_i64(value: Option<&serde_json::Value>) -> Option<i64> {
    match value? {
        serde_json::Value::Number(n) => n.as_i64(),
        // Interop renders some enums as their numeric string.
        serde_json::Value::String(s) => s.parse().ok(),
        _ => None,
    }
}

fn failed(task: &str, detail: String) -> TaskReport {
    TaskReport { task: task.to_owned(), status: TaskStatus::Failed, detail: Some(detail) }
}

fn counted_report(task: &str, done: u32, errors: u32, total: usize) -> TaskReport {
    let status = if errors > 0 && done == 0 {
        TaskStatus::Failed
    } else if done == 0 {
        TaskStatus::Skipped
    } else {
        TaskStatus::Dispatched
    };
    TaskReport {
        task: task.to_owned(),
        status,
        detail: Some(format!("{done} claimed, {errors} errors, {total} listed")),
    }
}

#[cfg(test)]
mod tests {
    use super::{first_to_run_out, lasts_within, HeldItem, InboxRow};
    use gamelink::surface::surface;
    use std::time::Duration;

    /// Raw .NET ticks for a unix ms.
    fn ticks(ms: i64) -> Option<i64> {
        Some(ms * 10_000 + 621_355_968_000_000_000)
    }

    fn row(id: i64, resource: Option<f64>, item: Option<(&str, i64)>, till: i64) -> InboxRow {
        let item = item.map(|(k, n)| (k.to_string(), n, 1));
        InboxRow { id, resource, item, ticks: ticks(till) }
    }

    #[test]
    fn a_refill_is_found_on_prize_resources_and_as_an_item() {
        let items = &surface().inbox.refill_items;
        for kind in ["Tokens", "Arena3X3Tokens", "LiveArenaTokens", "FortressKeys"] {
            let item = items.get(kind).map(String::as_str);
            assert!(item.is_some(), "{kind} has a refill item");
            // As the Tag Team refill was read live: Prize.Resources null, one item.
            let rows = [
                row(1, None, Some(("OtherItem", 1)), 5_000),
                row(2, None, Some((item.unwrap(), 1)), 9_000),
            ];
            assert_eq!(
                first_to_run_out(&rows, item, 0),
                Some(HeldItem { till: 9_000, id: 2, item: true }),
                "{kind}"
            );
            // On Prize.Resources, the first to run out wins; a run-out one does not count.
            let rows = [
                row(2, None, Some((item.unwrap(), 1)), 9_000),
                row(3, Some(5.0), None, 7_000),
                row(4, Some(5.0), None, 100),
            ];
            assert_eq!(
                first_to_run_out(&rows, item, 1_000),
                Some(HeldItem { till: 7_000, id: 3, item: false })
            );
        }
        // A resource with no refill item (clan boss keys) sees Prize.Resources only.
        let rows = [row(5, None, Some(("ResourceArena3X3TokensMax", 1)), 9_000)];
        assert_eq!(first_to_run_out(&rows, None, 0), None);
        assert_eq!(first_to_run_out(&[row(6, None, None, 9_000)], None, 0), None);
    }

    #[test]
    fn an_item_counts_only_when_it_runs_out_in_time() {
        let hour = Some(Duration::from_secs(3600));
        assert!(lasts_within(3_600_000, hour, 0));
        assert!(!lasts_within(3_600_001, hour, 0));
        // An unread expiry reads as lasting: a window keeps it, "any" uses it.
        assert!(!lasts_within(i64::MAX, hour, -1));
        assert!(lasts_within(i64::MAX, None, 0));
    }
}
