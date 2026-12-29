//! BACKGROUND BATTLES — the game plays a stage on its own while the app
//! waits (SSOT `keyLegs._backgroundComment`): a Doom Tower CLIMB, floor by
//! floor until a boss floor, a loss or the keys, or a REPEAT of one stage
//! (a crypt) as many times as the keys allow. Both run the team on the open
//! champion picker, which [`start`] fields first.

use appconfig::app_messages;
use gamelink::surface::surface;
use gamelink::GameLink;
use serde::{Deserialize, Serialize};

use crate::dungeon::{view_whose_context, wait_for};
use crate::heroes_selection;

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum BackgroundKind {
    Climb,
    Repeat,
}

/// What a background run is doing (the session's AutoBattleWrapper).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackgroundState {
    pub active: bool,
    pub battles: i64,
    pub victories: i64,
    pub stage_id: i64,
}

/// READ — whether a background run is going, and how far it got.
pub async fn state(link: &GameLink) -> Result<BackgroundState, String> {
    let b = &surface().key_legs.background;
    let m = link.inspect_members(&b.state).await.map_err(appconfig::link_rejection)?;
    let int = |k: &str| m.get(k).and_then(|v| v.as_i64()).unwrap_or(0);
    Ok(BackgroundState {
        active: m.get(&b.active).and_then(|v| v.as_bool()).unwrap_or(false),
        battles: int(&b.battles),
        victories: int(&b.victories),
        stage_id: int(&b.stage_id),
    })
}

/// The champions of the run going, or of a finished run of this session (the
/// wrapper's list outlives its run, SSOT `_heldComment`); empty after a game
/// restart. `None` when the list would not read: no answer, not "no run".
pub async fn heroes_in_run(link: &GameLink) -> Option<Vec<i64>> {
    let b = &surface().key_legs.background;
    read_ids(link, &format!("{}.{}", b.state, b.heroes_in_run)).await
}

/// Told the game and a finished run's tally and champions just before its results are
/// seen: seeing them resets the tally, and every path to them comes through
/// [`see_finished_results`].
pub type ResultsHook = Box<dyn Fn(&GameLink, &BackgroundState, &[i64]) + Send + Sync>;

static ON_RESULTS: std::sync::OnceLock<ResultsHook> = std::sync::OnceLock::new();

/// Sets the [`ResultsHook`]; only the first call counts.
pub fn on_results(hook: ResultsHook) {
    let _ = ON_RESULTS.set(hook);
}

/// The open view whose context is `context`.
async fn view_with_context(link: &GameLink, context: &str) -> Option<String> {
    view_whose_context(link, |c| c == context).await.ok().flatten()
}

/// WRITE — STARTS a background run on the open champion picker, with
/// `hero_ids` on it (empty = the squad already there) and the Super Raids
/// box set to `super_raid` (the run plays at the picker's multiplier). It
/// spends keys as the game plays. Answers once the game says the run is going,
/// with the squad the picker held at the start (by hero instance id; the
/// asked `hero_ids` when it will not read) — who plays the run's battles.
/// `fortress_keys`: the run is on an Iron Twins keep, the one overlay with
/// the gem key-purchase box — unticked there, never touched elsewhere.
pub async fn start(
    link: &GameLink,
    kind: BackgroundKind,
    hero_ids: &[i64],
    super_raid: bool,
    on_defeat: Option<bool>,
    fortress_keys: bool,
) -> Result<Vec<i64>, String> {
    let b = &surface().key_legs.background;
    // The wait below reads "going" at once over a run already going: a start
    // the game refuses would answer started.
    if state(link).await?.active {
        return Err(appconfig::err_msg(app_messages::BG_ALREADY_RUNNING));
    }
    let dialog = heroes_selection::open_dialog(link)
        .await
        .ok_or_else(|| appconfig::err_msg(app_messages::PICKER_NOT_OPEN))?;
    if !hero_ids.is_empty() {
        heroes_selection::select_squad(link, &dialog, hero_ids)
            .await
            .map_err(appconfig::link_rejection)?;
    }
    let switches = heroes_selection::FightSwitches { super_raid, ..Default::default() };
    heroes_selection::apply_switches(link, &dialog, switches).await;
    // Read before the start press: the picker is gone once the run goes.
    let squad = heroes_selection::selected_ids(link, &dialog)
        .await
        .ok()
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| hero_ids.to_vec());
    match kind {
        BackgroundKind::Climb => {
            let climb = surface()
                .heroes_selection
                .unattended
                .iter()
                .find(|x| x.role == "climb")
                .ok_or_else(|| appconfig::internal("the SSOT names no climb box"))?;
            link.context_call(&dialog, Some(&climb.path), &climb.set, Some("true"))
                .await
                .map_err(appconfig::link_rejection)?;
            // The picker's own Start, as a player presses it with the box
            // ticked: the game fills in the climb (every gold key, SSOT
            // `_backgroundComment`). A bare StartAutoClimb played the count
            // the game's options last held.
            let start = &surface().heroes_selection.start_click;
            link.context_call(&dialog, None, start, None)
                .await
                .map_err(appconfig::link_rejection)?;
            // An unseen run's results answer the press instead of the climb,
            // as on every start (`heroes_selection::start_with`): seen, and
            // pressed again.
            if see_results_after_start(link, 5).await {
                link.context_call(&dialog, None, start, None)
                    .await
                    .map_err(appconfig::link_rejection)?;
            }
        }
        BackgroundKind::Repeat => {
            // An unseen run's results answer the press instead of the
            // settings: seen, and pressed again.
            let mut overlay = open_settings(link, &dialog).await?;
            if overlay.is_none() && see_finished_results(link).await {
                overlay = open_settings(link, &dialog).await?;
            }
            let overlay = overlay
                .ok_or_else(|| appconfig::err_msg(app_messages::BG_SETTINGS_DID_NOT_OPEN))?;
            // Its own Super Raids box, where the picker has none (the Doom
            // Tower): set before MAX, which counts at the multiplier.
            heroes_selection::set_super_raid(link, &overlay, &b.overlay_super_raid, super_raid)
                .await;
            // The game's own key purchase would spend gems past the
            // routine's limit: off before the run (SSOT `_autoBuyKeysComment`).
            // Only Iron Twins shows the box, so nowhere else is it written.
            if fortress_keys {
                set_box(link, &overlay, &b.auto_buy_keys, false).await?;
            }
            // Go on past a lost battle, where the leg has retries; None
            // leaves the box as the player set it.
            if let Some(on) = on_defeat {
                set_box(link, &overlay, &b.continue_on_defeat, on).await?;
            }
            link.context_call(&overlay, None, &b.max_tickets, None)
                .await
                .map_err(appconfig::link_rejection)?;
            link.context_call(&overlay, None, &b.start_repeat, None)
                .await
                .map_err(appconfig::link_rejection)?;
        }
    }
    if wait_for(|| async { state(link).await.is_ok_and(|s| s.active) }).await {
        Ok(squad)
    } else {
        Err(appconfig::err_msg(app_messages::BG_DID_NOT_START))
    }
}

/// WRITE (a setting, nothing spent) — one of the settings overlay's
/// BoolProperty boxes to `on`, written only when it reads otherwise.
async fn set_box(link: &GameLink, overlay: &str, path: &str, on: bool) -> Result<(), String> {
    let b = &surface().key_legs.background;
    let now = crate::arena::get_bool(link, overlay, &format!("{path}/{}", b.read_bool)).await;
    if now == Some(on) {
        return Ok(());
    }
    let args = if on { &b.bool_set_on } else { &b.bool_set_off };
    link.context_call_args(overlay, Some(path), &b.bool_set, args, None)
        .await
        .map(|_| ())
        .map_err(appconfig::link_rejection)
}

/// Presses the picker's Multi-Battle opener and waits for the settings
/// overlay (its view) or the status overlay that stands in for it (None).
async fn open_settings(link: &GameLink, dialog: &str) -> Result<Option<String>, String> {
    let b = &surface().key_legs.background;
    // The picker declares one of the openers; calling one it lacks does
    // nothing.
    let mut opened = Err(appconfig::internal("the SSOT names no Multi-Battle opener"));
    for m in &b.open_overlay {
        opened = link
            .context_call(dialog, None, m, None)
            .await
            .map(|_| ())
            .map_err(appconfig::link_rejection);
        if opened.is_ok() {
            break;
        }
    }
    opened?;
    let status_up = || async { link.context_inspect_quiet(&b.status_overlay, None).await.is_ok() };
    wait_for(|| async {
        view_with_context(link, &b.overlay_context).await.is_some() || status_up().await
    })
    .await;
    Ok(view_with_context(link, &b.overlay_context).await)
}

/// A battle or a Live Arena search or draft is on screen
/// ([`GameLink::match_on_screen_read`]): the status overlay is not raised
/// over it, nor its results pressed — the results wait for the match to end.
async fn player_in_match(link: &GameLink) -> bool {
    matches!(link.match_on_screen_read().await, Ok(true))
}

/// READ — a run of THIS session has ended and its results were never seen.
/// Not the whole truth: results left over from before the game restarted
/// read UnStarted, so a start never trusts this — it looks for
/// the status overlay after its press ([`see_results_after_start`]).
pub async fn results_pending(link: &GameLink) -> bool {
    let b = &surface().key_legs.background;
    let Ok(m) = link.inspect_members(&b.state).await else { return false };
    let idle = m.get(&b.run_state).and_then(|v| v.as_str()) == Some(b.idle_state.as_str());
    !idle && !m.get(&b.active).and_then(|v| v.as_bool()).unwrap_or(false)
}

/// WRITE (a screen, nothing spent) — a run that has ended has its results
/// seen at once, through the game's own status overlay, so the next start
/// is not refused. Answers whether results were seen.
pub async fn see_results(link: &GameLink) -> bool {
    let b = &surface().key_legs.background;
    if !results_pending(link).await
        || player_in_match(link).await
        || link.call_static_args(&b.show_type, &b.show, &[&b.show_arg]).await.is_err()
    {
        return false;
    }
    see_results_after_start(link, 20).await
}

/// WRITE (a screen, nothing spent) — before a place is opened: a finished
/// run's results, whoever started it, are seen, whether the status overlay
/// already stands or the run only reads finished. Answers whether results
/// were seen.
pub async fn see_pending_results(link: &GameLink) -> bool {
    let b = &surface().key_legs.background;
    if link.context_inspect_quiet(&b.status_overlay, None).await.is_ok() {
        return see_finished_results(link).await;
    }
    see_results(link).await
}

/// After a press that may raise the status overlay: looks `polls` times,
/// 100 ms apart, and sees the results. Answers whether the press must be
/// made again.
pub async fn see_results_after_start(link: &GameLink, polls: usize) -> bool {
    let b = &surface().key_legs.background;
    for i in 0..polls {
        if link.context_inspect_quiet(&b.status_overlay, None).await.is_ok() {
            return see_finished_results(link).await;
        }
        // No wait after the last look: a caller polling in its own loop
        // (`settle_start`, one look a round) keeps its own pace.
        if i + 1 < polls {
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
    }
    false
}

/// WRITE (a screen, nothing spent) — SEES a finished run's results when the
/// game's status overlay stands up asking for it (SSOT
/// `keyLegs.background._resultsComment`): until then the game refuses every
/// start. Answers whether results were seen; an overlay over a run still
/// going is left alone.
pub async fn see_finished_results(link: &GameLink) -> bool {
    let b = &surface().key_legs.background;
    if player_in_match(link).await {
        return false;
    }
    let pending = link
        .context_call_read(&b.status_overlay, Some(&b.results_available), &b.read_bool)
        .await
        .ok()
        .and_then(|d| heroes_selection::returned_bool(&d))
        .unwrap_or(false);
    if !pending {
        return false;
    }
    if let Some(hook) = ON_RESULTS.get() {
        if let (Ok(run), Some(heroes)) = (state(link).await, heroes_in_run(link).await) {
            hook(link, &run, &heroes);
        }
    }
    if link.context_call(&b.status_overlay, None, &b.result_click, None).await.is_err() {
        return false;
    }
    let shown =
        crate::arena::wait_open(link, &b.rewards_overlay, std::time::Duration::from_secs(2)).await;
    if shown {
        let _ = link.context_call(&b.rewards_overlay, None, &b.close, None).await;
        wait_for(|| async { link.context_inspect_quiet(&b.rewards_overlay, None).await.is_err() })
            .await;
        log::info!("a finished background run's results were seen, so the start can go ahead");
    } else {
        // Results from before the game restarted show nothing (SSOT
        // `_staleComment`): cleared instead, or every press meets them again.
        clear_stale_results(link).await;
        log::info!("a stale background run's results were cleared, so the start can go ahead");
    }
    true
}

/// WRITE (nothing spent) — clears the results of a run from before the game
/// restarted, which no screen can show any more (SSOT `_staleComment`).
async fn clear_stale_results(link: &GameLink) {
    let b = &surface().key_legs.background;
    for cmd in [&b.clear_stats, &b.clear_cache] {
        if let Err(e) = link.game_command(cmd).await {
            log::warn!("a stale background run's results would not clear ({e})");
        }
    }
}

/// The ids of an int list at `path`; `None` when it would not read.
async fn read_ids(link: &GameLink, path: &str) -> Option<Vec<i64>> {
    link.inspect_values(path).await.ok().map(|v| v.iter().filter_map(|x| x.as_i64()).collect())
}

/// [`read_ids`], empty when it would not read.
async fn ids_at(link: &GameLink, path: &str) -> Vec<i64> {
    read_ids(link, path).await.unwrap_or_default()
}

/// READ — the champions the game locks for background battles (SSOT
/// `_heldComment`): those of a run going, and those of an ended run whose
/// results are unseen. Gear on them cannot change. The wrapper's list
/// outlives its run (a finished run, results seen, still lists its team),
/// so it counts only while a run is going.
pub async fn held_heroes(link: &GameLink) -> Vec<i64> {
    let b = &surface().key_legs.background;
    let members = link.inspect_members(&b.state).await.ok();
    let flag = |key: &str, default: bool| {
        members.as_ref().and_then(|m| m.get(key).and_then(|v| v.as_bool())).unwrap_or(default)
    };
    let mut ids = if flag(&b.active, true) {
        heroes_in_run(link).await.unwrap_or_default()
    } else {
        Vec::new()
    };
    if !flag(&b.result_seen, true) {
        ids.extend(ids_at(link, &format!("{}.{}.{}", b.state, b.report, b.heroes_in_run)).await);
    }
    ids.sort_unstable();
    ids.dedup();
    ids
}

/// WRITE (a screen, nothing spent) — before an equip: an ended run's unseen
/// results are seen, or cleared when they are from before a restart, so its
/// champions are free again. A run still going keeps its own. Answers the
/// champions still held.
pub async fn free_held_heroes(link: &GameLink) -> Vec<i64> {
    let held = held_heroes(link).await;
    if held.is_empty() || state(link).await.map_or(true, |s| s.active) {
        return held;
    }
    if !see_pending_results(link).await {
        clear_stale_results(link).await;
        log::info!(
            "a stale background run's results were cleared, so its champions can be equipped"
        );
    }
    held_heroes(link).await
}

/// WRITE — stops a background run that is GOING, the no-loss way (SSOT
/// `_stopRunsComment`): the status overlay's "Stop background runs", its
/// double confirmation answered. The battle under way finishes; the caller
/// waits for `state` to go inactive. Answers whether the press was made.
pub async fn stop_runs(link: &GameLink) -> Result<bool, String> {
    let b = &surface().key_legs.background;
    if !state(link).await.is_ok_and(|s| s.active) {
        return Ok(false);
    }
    if link.context_inspect_quiet(&b.status_overlay, None).await.is_err() {
        link.call_static_args(&b.show_type, &b.show, &[&b.show_arg])
            .await
            .map_err(appconfig::link_rejection)?;
        if !wait_for(|| async { link.context_inspect_quiet(&b.status_overlay, None).await.is_ok() })
            .await
        {
            return Err(appconfig::err_msg(app_messages::BG_STATUS_DID_NOT_OPEN));
        }
    }
    // Every way out closes the status overlay opened above: left up, it
    // covers the screen and holds no results to see.
    let stopped = press_stop(link).await;
    let _ = link.context_call(&b.status_overlay, None, &b.close, None).await;
    if stopped.is_ok() {
        log::info!("background runs asked to stop after the battle under way");
    }
    stopped
}

/// The open status overlay's "Stop background runs", its double
/// confirmation answered ([`stop_runs`]).
async fn press_stop(link: &GameLink) -> Result<bool, String> {
    let b = &surface().key_legs.background;
    link.context_call(&b.status_overlay, None, &b.stop_runs, None)
        .await
        .map_err(appconfig::link_rejection)?;
    // The DOUBLE confirmation arrives behind the press, its timing and its
    // number of boxes never seen live: waited for, then answered until no box
    // is left. A box missed is a stop never made, so it is never Ok.
    use crate::message_box::{answer, open, Answer};
    if !wait_for(|| async { open(link).await.is_some() }).await {
        return Err(appconfig::err_msg(app_messages::BACKGROUND_STOP_UNCONFIRMED));
    }
    const MAX_BOXES: usize = 4;
    let mut cleared = false;
    for _ in 0..MAX_BOXES {
        answer(link, Answer::Confirm).await.map_err(appconfig::link_rejection)?;
        // The next box, if there is one, comes up a beat behind this answer.
        let mut next = false;
        for _ in 0..6 {
            tokio::time::sleep(std::time::Duration::from_millis(350)).await;
            if open(link).await.is_some() {
                next = true;
                break;
            }
        }
        if !next {
            cleared = true;
            break;
        }
    }
    if !cleared {
        return Err(appconfig::err_msg(app_messages::BACKGROUND_STOP_STILL_ASKING));
    }
    Ok(true)
}
