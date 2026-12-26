//! Dungeon run driver.
//!
//! The start flow, validated live against the game (Dragon stage 1):
//! open the region → click a stage row → fill the squad through the game's OWN
//! champion picker → optionally auto-battle → `StartBattleClick` → dismiss the
//! optional pre-battle confirmation → the fight runs → read the finish dialog.
//!
//! Two things cost a killed game / a long stall before this shape was found,
//! and both are load-bearing here:
//! - **The squad must be COMPLETE or the start button silently no-ops.** That,
//!   not argument marshalling, was the real A4 blocker.
//! - **The picker's zero-arg cursor commands fill a squad but cannot AIM.**
//!   They take whatever the cursor lands on. To field a NAMED team, pass the
//!   ids to `StartBattle(Int32[])` — see [`start_battle_with`] — or address the
//!   rows directly (SSOT `heroesSelection.picking`, measured).
//! - **A squad loaded from a Saved Team warns on its first edit, and the picker
//!   ignores every hero click until that box is answered.** Unanswered, this
//!   loop would spend its whole step budget on clicks the game drops and then
//!   report a squad it could not fill.
//!
//! All game-derived strings come from the SSOT (`shared/game-surface.json`).

use crate::dump::{as_bool, field_bool, field_i32};
use crate::heroes_selection::{self, clear_saved_team_warning};
use appconfig::{app_messages, UiMsg};
use gamelink::surface::surface;
use gamelink::{GameLink, LinkError, LinkResult};
use serde::Serialize;
use std::time::Duration;
use tokio::time::sleep;

/// The outcome the accept policy judges a run by.
#[derive(Debug, Clone, Serialize)]
pub struct DungeonResult {
    /// Stars earned (0–3).
    pub stars: i64,
    /// The game's own result enum (SSOT `battle.finish.wonResultType` /
    /// `lostResultType`). THE outcome, never `stars`: stars grade the run
    /// against the stage's best time and turn count, so a slow win earns none
    /// of them (observed live — a Foggy Forest victory read
    /// stars=0). Read it as a verdict with `BattleFinish::won_from`.
    pub result_type: i64,
    pub max_turns_reached: bool,
}

fn rejected(m: UiMsg) -> LinkError {
    crate::refused("dungeon", m)
}

/// Opens the dungeon region for `region` (SSOT key: dragon, spider, …) and
/// waits for its stage list.
///
/// `stage_id` is REQUIRED for the stage-routed regions (Proving Grounds, the
/// Event Dungeon): their screen opens per stage rather than per region, and
/// the opener the others use would drive a costless-looking screen the game
/// never opens. Ignored everywhere else.
pub async fn open_region_stage(
    link: &GameLink,
    region: &str,
    stage_id: Option<i64>,
) -> LinkResult<()> {
    let d = &surface().dungeon;
    if link.context_inspect(&d.dialogs.list, None).await.is_ok() {
        return Ok(());
    }
    link.open_dungeon_stage(region, stage_id).await?;
    if wait_for_dialog(link, &d.dialogs.list).await {
        return Ok(());
    }
    Err(rejected(UiMsg::new(app_messages::DUNGEON_DID_NOT_OPEN).with("region", region)))
}

/// [`open_region_stage`] for the regions that need no stage.
pub async fn open_region(link: &GameLink, region: &str) -> LinkResult<()> {
    open_region_stage(link, region, None).await
}

/// Waits for a dialog to register, up to [`DIALOG_WAIT`]. False when it never
/// did.
///
/// Every door returns the moment the game ACCEPTS it, not when its screen is
/// up, so a read fired straight after one gets "dialog not open" and the
/// caller mistakes a slow screen for a missing one.
pub async fn wait_for_dialog(link: &GameLink, dialog: &str) -> bool {
    wait_for(|| async { link.context_inspect(dialog, None).await.is_ok() }).await
}

/// Brings up the screen whose HUD dialog is `hud` — navigating to `target`
/// (a `navigation` target) only when it is not up already — and waits for it.
/// Answers whether it is up.
pub async fn open_screen(link: &GameLink, target: &str, hud: &str) -> LinkResult<bool> {
    if link.context_inspect_quiet(hud, None).await.is_ok() {
        return Ok(true);
    }
    link.navigate(target).await?;
    Ok(wait_for_dialog(link, hud).await)
}

/// WRITE (a screen) — puts the difficulty dropdown of the map HUD `hud`
/// (its member at `selected`, read through `read`, set through `set`) on
/// `want` unless it reads it already. Answers whether it had to set it — the
/// caller then raises its own change event and waits for its own sign.
pub async fn set_dropdown(
    link: &GameLink,
    hud: &str,
    selected: &str,
    read: &str,
    set: &str,
    want: i64,
) -> LinkResult<bool> {
    if link.context_read_int(hud, Some(selected), read).await == Some(want) {
        return Ok(false);
    }
    link.context_call_args(hud, Some(selected), set, &format!("i:{want};n:"), None).await?;
    Ok(true)
}

/// Polls of [`DIALOG_WAIT`] until `ready`, or [`DIALOG_TRIES`] have passed.
/// The one place the dungeon path's allowance for a screen is spelled, so
/// widening it widens every wait that shares it.
pub async fn wait_for<F, Fut>(mut ready: F) -> bool
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = bool>,
{
    for _ in 0..DIALOG_TRIES {
        if ready().await {
            return true;
        }
        sleep(DIALOG_WAIT).await;
    }
    false
}

/// One poll of [`wait_for`] — [`DIALOG_TRIES`] of them is the 10s the dungeon
/// path has always allowed a screen.
const DIALOG_WAIT: Duration = Duration::from_millis(500);
const DIALOG_TRIES: usize = 20;

/// The game's own id for rung `stage` of the dungeon list ALREADY on
/// screen, or None.
///
/// Read from the LIVE dungeon list rather than derived: the ids look like a
/// simple family (region 219 -> 2199001…) but inventing the game's numbering
/// is precisely what the SSOT rule exists to prevent. Best-effort — None
/// where the list is not open or the rung is past its end, and the caller
/// then simply has no id to offer.
pub async fn stage_id_at(link: &GameLink, stage: i64) -> Option<i64> {
    stage_id_at_on(link, &surface().dungeon.dialogs.list, stage).await
}

/// [`stage_id_at`] on any screen that lists stages. A region screen's rung is
/// read off ITS list, never off the dungeon's — asking the wrong dialog is how
/// a place resolves to a stage id from another mode entirely.
pub async fn stage_id_at_on(link: &GameLink, dialog: &str, stage: i64) -> Option<i64> {
    if stage < 1 {
        return None;
    }
    let s = &surface().areas.stage_list;
    // Read only what is ALREADY on screen. Opening the list to find the id
    // would be circular for the very regions that need one — open_region
    // without an id falls back to the opener those regions must not use —
    // so a closed list simply yields None here.
    if link.context_inspect(dialog, None).await.is_err() {
        return None;
    }
    let path = format!("{}/#{}/{}", s.stages_path, stage - 1, s.row_id);
    let dump = link.context_inspect(dialog, Some(&path)).await.ok()?;
    // An IntProperty wraps its payload in the SSOT's `propertyValue` field —
    // the same reader the finish dialog's stars use.
    let v = field_i32(&dump, &s.property_value)?;
    (v > 0).then_some(v)
}

/// The row index whose stage `_id` is `stage_id`, or None when the open list
/// does not carry that stage.
///
/// A restart re-enters BY ID rather than by rung, because the list the game
/// shows is the one difficulty it is currently filtered to: clicking "row 6"
/// on a screen that came back up on Normal would silently fight a different
/// stage than the one that was given up (probed — the Spider's Den
/// Hard list is 10 rows of `2092001..2092010`, and Normal's rows sit at the
/// same indexes with different ids). A list on another difficulty than the
/// stage's is switched to it first.
pub async fn row_of_stage(link: &GameLink, stage_id: i64) -> Option<usize> {
    row_of_stage_on(link, &surface().dungeon.dialogs.list, stage_id).await
}

/// [`row_of_stage`] on any screen that lists stages — the dungeon's dialog or
/// a region's (SSOT `areas.regionScreens`). The ROW SHAPE is one spelling for
/// all of them (`areas.stageList`); only the dialog differs, which is why it
/// is the parameter.
pub async fn row_of_stage_on(link: &GameLink, dialog: &str, stage_id: i64) -> Option<usize> {
    // WAIT for the list first. Every door returns the moment the game accepts
    // it, the dialog registers a beat later, and a row read in between finds
    // no dialog at all — which reported Spider's Den 2099020 as "not in its
    // open list" on a run's second battle while the list held it at row 19.
    // Both re-entry paths read rows straight after
    // the door, so the wait lives here, where every caller passes.
    if !wait_for_dialog(link, dialog).await {
        return None;
    }
    // The door selects the region, not the difficulty: the list comes back on
    // whatever the game last showed, so a stage of another one is not on it
    // (Ice Golem Normal 20 asked over an open Hard list).
    // Switch the list to the stage's difficulty first and wait
    // for its rows (SSOT `areas.stageList._difficultyComment`).
    if show_difficulty_of(link, dialog, stage_id).await {
        let found = std::sync::Mutex::new(None);
        wait_for(|| async {
            let row = scan_rows(link, dialog, stage_id).await;
            *found.lock().unwrap() = row;
            row.is_some()
        })
        .await;
        return found.into_inner().unwrap();
    }
    scan_rows(link, dialog, stage_id).await
}

/// WRITE (a screen) — puts the stage list `dialog` on the difficulty of
/// `stage_id` when it shows another one. Answers whether it switched; false
/// also where either side cannot be read (a list without the member, such as
/// Faction Wars', is left as it is).
async fn show_difficulty_of(link: &GameLink, dialog: &str, stage_id: i64) -> bool {
    let s = &surface().areas.stage_list;
    let path = format!("{}.{stage_id}", surface().navigation.stage_transition.stage_path);
    let Ok(stage) = link.appmodel_members(&path).await else { return false };
    let Some(name) = stage.get(&s.stage_difficulty).and_then(|v| v.as_str()) else {
        return false;
    };
    let Ok(probe) = link.probe_type(&s.difficulty_enum).await else { return false };
    let shown = link.context_read_int(dialog, Some(&s.difficulty), &s.property_read_method).await;
    let Some(want) = switch_to(name, &probe, shown) else { return false };
    link.context_call_args(
        dialog,
        Some(&s.difficulty),
        &s.set_difficulty,
        &format!("i:{want};n:"),
        None,
    )
    .await
    .is_ok()
}

/// The difficulty value to switch a list showing `shown` to, for a stage of
/// difficulty `name` (a member of the enum `probe`) — None when it already
/// shows it or either side is unknown.
fn switch_to(name: &str, probe: &gamelink::TypeProbe, shown: Option<i64>) -> Option<i64> {
    let want = probe.enum_value(name)?;
    (shown? != want).then_some(want)
}

/// The row of `stage_id` on the list `dialog` shows now, or None.
async fn scan_rows(link: &GameLink, dialog: &str, stage_id: i64) -> Option<usize> {
    let s = &surface().areas.stage_list;
    let count = returned_int(
        &link.context_call_read(dialog, Some(&s.stages_path), COUNT_METHOD).await.ok()?,
    )?;
    for row in 0..count.max(0) as usize {
        let path = format!("{}/#{row}/{}", s.stages_path, s.row_id);
        let read = link.context_call_read(dialog, Some(&path), &s.property_read_method).await;
        if read.ok().as_ref().and_then(returned_int) == Some(stage_id) {
            return Some(row);
        }
    }
    None
}

/// The int a `/context-call` handed back (`{"returned":{"int":N}}`).
fn returned_int(v: &serde_json::Value) -> Option<i64> {
    v.get("returned")?.get("int")?.as_i64()
}

/// `List<T>.get_Count` — the collection's own reader, not a game string.
// ssot-allow: a BCL method name, not a game constant.
const COUNT_METHOD: &str = "get_Count";

/// Clicks stage row `row` and waits for the champion-selection dialog.
///
/// WHICHEVER picker comes up, found by shape ([`heroes_selection::open_dialog`])
/// — the one dungeon list serves regions with pickers of their own. Probed
/// live: a Champion Proving Grounds row opens
/// `[DV] ChampionJourneyHeroesSelectionDialog`, so waiting on the dungeon's
/// name ran out its ten seconds with the right picker on screen and failed
/// the run there (Teams → Play).
pub async fn open_stage(link: &GameLink, row: usize) -> LinkResult<()> {
    click_stage_row(link, &surface().dungeon.dialogs.list, row).await?;
    if wait_for(|| async { heroes_selection::open_dialog(link).await.is_some() }).await {
        return Ok(());
    }
    Err(rejected(UiMsg::new(app_messages::PICKER_DID_NOT_OPEN)))
}

/// [`open_stage`] on any screen that lists stages: clicks the row and waits
/// for THAT screen's picker (SSOT `areas.regionScreens`).
///
/// The wait is the point. A door opens the region and the picker appears only
/// once a row is clicked, so a caller that skipped this left Play polling for
/// a picker that could never come (Play's 180s timeout).
pub async fn open_stage_on(
    link: &GameLink,
    dialog: &str,
    picker: &str,
    row: usize,
) -> LinkResult<()> {
    click_stage_row(link, dialog, row).await?;
    if wait_for_dialog(link, picker).await {
        return Ok(());
    }
    Err(rejected(UiMsg::new(app_messages::PICKER_DID_NOT_OPEN)))
}

/// Presses rung `row` of a stage list (SSOT `areas.stageList`) — the one
/// spelling of the press, whichever list is on screen.
async fn click_stage_row(link: &GameLink, dialog: &str, row: usize) -> LinkResult<()> {
    let s = &surface().areas.stage_list;
    let path = format!("{}/#{row}", s.stages_path);
    link.context_call(dialog, Some(&path), &s.row_click, None).await?;
    // Results from before a restart read unstarted and show only as the
    // answer to the press (SSOT `keyLegs.background._resultsComment`): seen,
    // and pressed again.
    if crate::background::see_results_after_start(link, 5).await {
        link.context_call(dialog, Some(&path), &s.row_click, None).await?;
    }
    Ok(())
}

/// The hero ids the dungeon picker currently holds selected — the shared read
/// ([`heroes_selection::selected_ids`]) aimed at THIS mode's dialog.
async fn selected_ids(link: &GameLink) -> LinkResult<Vec<i64>> {
    heroes_selection::selected_ids(link, &surface().dungeon.dialogs.heroes_selection).await
}

/// Whether the picker considers the squad complete — the gate the start button
/// silently enforces.
async fn squad_completed(link: &GameLink) -> LinkResult<bool> {
    let d = &surface().dungeon;
    let dump = link.context_inspect(&d.dialogs.heroes_selection, Some(&d.picking.path)).await?;
    Ok(field_bool(&dump, &d.picking.squad_completed).unwrap_or(false))
}

/// Fills the squad using the picker's own cursor commands, stopping as soon as
/// the game reports it complete. Returns the selected ids.
///
/// `max_steps` bounds the walk: the cursor can land on an already-picked
/// champion (which toggles it back off), so progress is verified against the
/// game's own state after every step rather than assumed.
pub async fn fill_squad(link: &GameLink, max_steps: usize) -> LinkResult<Vec<i64>> {
    let d = &surface().dungeon;
    let dialog = d.dialogs.heroes_selection.as_str();

    // The picker starts on a champion, so try adding before moving.
    link.context_call(dialog, Some(&d.picking.path), &d.picking.add, None).await?;
    clear_saved_team_warning(link).await;

    for _ in 0..max_steps {
        if squad_completed(link).await? {
            return selected_ids(link).await;
        }
        link.context_call(dialog, Some(&d.picking.path), &d.picking.move_right, None).await?;
        link.context_call(dialog, Some(&d.picking.path), &d.picking.add, None).await?;
        clear_saved_team_warning(link).await;
    }

    if squad_completed(link).await? {
        return selected_ids(link).await;
    }
    let picked = selected_ids(link).await?;
    Err(rejected(UiMsg::new(app_messages::TEAM_NOT_FILLED).with("count", picked.len())))
}

/// Starts the fight: every play-itself box cleared, the start button, then the
/// optional pre-battle confirmation overlay (dismissed with the game's own
/// Continue — never a support/report command).
///
/// `auto_battle: false` is a GUARANTEE, not a default, and it goes through the
/// ONE place that knows every such box
/// ([`crate::heroes_selection::apply_run_mode`]) rather than a per-mode list:
/// the boxes differ by picker, and a fight started with any of them ticked
/// plays itself and can finish before the caller reads anything.
/// They are driven in BOTH directions because a picker remembers
/// the last run's choice, so "do nothing when false" would inherit a tick
/// nobody asked for here.
///
/// The in-battle Auto flag is a SEPARATE, remembered setting and is the one
/// that decides, so this clears it too — `heroes_selection::force_manual`,
/// shared with every other mode's start. `auto_battle: true` no longer buys a
/// self-playing fight ("always manual for now"); it still
/// settles the picker's boxes, which is what the flag on the screen shows.
pub async fn start_battle(
    link: &GameLink,
    sw: crate::heroes_selection::FightSwitches,
) -> LinkResult<()> {
    let d = &surface().dungeon;
    // The picker that is OPEN, not the dungeon's by name: a stage-routed
    // region brings its own (see `open_stage`).
    let open = heroes_selection::open_dialog(link).await;
    let dialog = open.as_deref().unwrap_or(d.dialogs.heroes_selection.as_str());

    crate::heroes_selection::apply_switches(link, dialog, sw).await;

    let start = d.methods.get("start").ok_or_else(|| {
        rejected(
            UiMsg::new(app_messages::APP_INTERNAL)
                .with("error", "SSOT dungeon.methods.start missing"),
        )
    })?;
    link.context_call(dialog, None, start, None).await?;

    // The confirmation overlay is optional (it appears e.g. when no champion
    // has an Aura skill); a miss here is the normal case, not an error. It is
    // checked WITHOUT a fixed sleep in front of it, because a two-second wait
    // here is two seconds of a fight that may already be auto-playing.
    if link.context_inspect(&d.confirm.no_aura, None).await.is_ok() {
        link.context_call(&d.confirm.no_aura, None, &d.confirm.continue_method, None).await?;
    }
    // A start the account cannot pay for opens the energy refill window, not
    // a battle: said, and nothing more is pressed (the run checks the price
    // first, so this is the net under that check).
    if crate::energy::refill_asked(link).await {
        return Err(rejected(UiMsg::new(app_messages::ENERGY_REFILL_ASKED)));
    }

    // "Turn to manual immediately", now "always manual for
    // now": the in-battle Auto flag is remembered from the last
    // fight whatever the picker said, so clearing the boxes above is not
    // enough. The sequence lives in `heroes_selection::force_manual` so every
    // mode's start shares one guarantee — this arm used to be the only place
    // that had it.
    if sw.quick {
        return Ok(());
    }
    if sw.auto {
        crate::heroes_selection::ensure_auto(link).await;
    } else {
        crate::heroes_selection::force_manual(link).await;
    }
    Ok(())
}

/// The finish dialog that is open, or None.
///
/// EVERY MODE HAS ITS OWN finish dialog class (the game carries 21 of them),
/// so the dungeon's is not a stand-in for the rest: waiting on that one name
/// through a Foggy Forest run waits out the full timeout while a perfectly
/// readable VICTORY sits on screen. Recognised by SHAPE, not by a list of
/// names — an open view whose context looks like a finish dialog's and which
/// answers `_battleResultType`. A list could only ever hold the modes someone
/// had already walked into, and every mode missing from it read its win as a
/// loss.
pub async fn open_finish(link: &GameLink) -> Option<String> {
    let f = &surface().battle.finish;
    for v in link.views().await.ok()? {
        if !v.context.as_deref().is_some_and(|c| f.is_finish_context(c)) {
            continue;
        }
        // Quiet: a probe over every finish view; a miss is an answer.
        if link.context_inspect_quiet(&v.name, Some(&f.result_type_path)).await.is_ok() {
            return Some(v.name);
        }
    }
    None
}

/// Waits for the battle-finish dialog and reads the run's result.
///
/// Never walks battle state — the finish dialog is read AFTER the fight, which
/// is exactly when battle-state paths become unsafe (crash lesson #5).
pub async fn wait_for_finish(link: &GameLink, timeout: Duration) -> LinkResult<DungeonResult> {
    let deadline = std::time::Instant::now() + timeout;
    while std::time::Instant::now() < deadline {
        sleep(Duration::from_secs(2)).await;
        if let Some(dialog) = open_finish(link).await {
            return read_result(link, &dialog).await;
        }
    }
    Err(rejected(UiMsg::new(app_messages::BATTLE_NO_FINISH)))
}

async fn read_result(link: &GameLink, dialog: &str) -> LinkResult<DungeonResult> {
    let d = &surface().dungeon;
    let read = |path: String| async move {
        let dump = link.context_inspect(dialog, Some(&path)).await.ok()?;
        field_i32(&dump, &d.finish.property_value)
    };
    Ok(DungeonResult {
        stars: read(d.finish.stars_path.clone()).await.unwrap_or(0),
        result_type: read(surface().battle.finish.result_type_path.clone()).await.unwrap_or(-1),
        max_turns_reached: as_bool(
            read(d.finish.max_turns_reached_path.clone()).await.unwrap_or(0),
        ),
    })
}

/// Fights the SAME stage again from the RESULT SCREEN, the way a player does
/// — its own "fight again" press — rather than re-entering the region from
/// the top (the after-battle screen is also where gear
/// will be sold and upgraded between battles, so a run stays on it).
///
/// `Ok(false)` when there is nothing to press and the caller takes the long
/// way round: no result screen is open, or it was a SAVED clan-boss result,
/// which is closed (see below). `Ok(true)` once the fight is running again, or
/// the picker came up and was started from. The press's landing is not
/// verified (SSOT `dungeon.finish._restartComment`), so BOTH are accepted:
/// the battle HUD, or the champion picker — which still holds the squad,
/// so `start_battle` on it is the same fight again.
pub async fn fight_again(
    link: &GameLink,
    sw: crate::heroes_selection::FightSwitches,
) -> LinkResult<bool> {
    // BY SHAPE ([`finish_on_screen`]), never by [`open_finish`]: that one
    // also wants the dialog to answer `_battleResultType`, which the Chimera's
    // result screen does not have — so this press never happened for a clan
    // boss, the run re-entered the place the long way, and THAT is what the
    // game refuses. Measured live on the Chimera, each twice: a
    // result screen left by `Close`, by `OnExitPressed` or by
    // `OnLobbyPressed`, and the boss then opened and started again, draws
    // "An error has occurred when trying to start a battle" and a re-log —
    // after the app's bare `GiveUp` and after the pause menu's own give-up
    // alike, and after a 25 s wait too. Left by THIS press (the button the
    // game labels "Edit team" there) the picker comes up with the squad
    // still on it and the start is taken, every time.
    let Some(dialog) = finish_on_screen(link).await else {
        return Ok(false);
    };
    // A SAVED clan-boss result has no fight again: the press there throws
    // the game's error box `AllianceChimera_LastBattleSetupIsNull` (Chimera, the second
    // of two battles). The game itself
    // only offers Exit then, and the price is settled — so the screen is
    // closed and the caller opens the place the long way.
    if finish_state(link, &dialog).await? == FinishState::Saved {
        close_finish(link).await?;
        verify!("saved clan-boss result closed on {dialog}; the place opens again");
        return Ok(false);
    }
    let d = &surface().dungeon;
    link.context_call(&dialog, None, &d.finish.restart, None).await?;
    // A background run that ended meanwhile turns the press into the game's
    // "check the results first" overlay, as for every start: seen, pressed
    // again.
    if crate::background::see_results_after_start(link, 5).await {
        link.context_call(&dialog, None, &d.finish.restart, None).await?;
    }
    if sw.quick {
        // No scene to wait for: the result screen simply comes back.
        return Ok(true);
    }
    for _ in 0..FIGHT_AGAIN_TRIES {
        if link.battle_hud().await.is_some() {
            // The in-fight Auto flag is remembered from the last fight; set
            // it to what the team says, exactly as a fresh start does.
            if sw.auto {
                crate::heroes_selection::ensure_auto(link).await;
            } else {
                crate::heroes_selection::force_manual(link).await;
            }
            return Ok(true);
        }
        // The optional pre-battle confirmation ("no champion with an Aura
        // ability") can sit between the press and the HUD.
        if link.context_inspect_quiet(&d.confirm.no_aura, None).await.is_ok() {
            let _ =
                link.context_call(&d.confirm.no_aura, None, &d.confirm.continue_method, None).await;
        }
        if crate::heroes_selection::open_dialog(link).await.is_some() {
            start_battle(link, sw).await?;
            return Ok(true);
        }
        sleep(DIALOG_WAIT).await;
    }
    Err(rejected(UiMsg::new(app_messages::RESTART_PRESS_FAILED)))
}

/// Polls of [`DIALOG_WAIT`] a fight-again press is given to land — the 10s
/// every screen on this path gets.
const FIGHT_AGAIN_TRIES: usize = 20;

/// Closes the finish dialog (and any level-up overlay riding on it) so the next
/// run can start.
pub async fn close_finish(link: &GameLink) -> LinkResult<()> {
    let d = &surface().dungeon;
    let o = &d.overlays;
    if link.context_inspect(&o.level_up, None).await.is_ok() {
        let _ = link.context_call(&o.level_up, None, &o.close_method, None).await;
        sleep(Duration::from_millis(500)).await;
    }
    // Nothing open is nothing to close: firing `Close` at a dialog that just
    // failed to answer only turns a finished run into a bridge error.
    //
    // BY SHAPE ALONE, not by [`open_finish`]: that one also wants the dialog
    // to answer `_battleResultType`, which is how a VERDICT is read — and the
    // Chimera's result screen has no such field (`no field
    // '_battleResultType' on BattleFinishAllianceChimeraDialogContext`, live),
    // so it was never recognised. Closing needs no verdict.
    // (Closing is NOT how a fight is re-entered: see [`fight_again`].)
    close_quick_result(link).await?;
    let Some(dialog) = finish_on_screen(link).await else { return Ok(()) };
    link.context_call(&dialog, None, &d.finish.close, None).await?;
    // Gone before the caller navigates: the close returns as the game
    // accepts it, and a door opened under a result screen still closing is
    // the very thing this exists to prevent.
    for _ in 0..FINISH_GONE_TRIES {
        if finish_on_screen(link).await.is_none() {
            break;
        }
        sleep(DIALOG_WAIT).await;
    }
    Ok(())
}

/// Polls of [`DIALOG_WAIT`] a closed result screen is given to go away.
const FINISH_GONE_TRIES: usize = 10;

/// ACCEPTS the result on screen: the game counts it. `Ok(true)` once the
/// press landed, `Ok(false)` when there was nothing to press.
///
/// Only a result the game lets you REFUSE has a press — Hydra's and
/// Chimera's "Save result", which is when their key is spent (measured live:
/// keys 1 → 0 about 3.5 s after it). Every place whose price is
/// paid at the start has no such method: the game counted that result when
/// the battle ended, and there is nothing to do. The screen STAYS UP after
/// an accept — leaving it is the caller's next step, as after any battle.
pub async fn accept_finish(link: &GameLink) -> LinkResult<bool> {
    let Some(dialog) = finish_on_screen(link).await else { return Ok(false) };
    let d = &surface().dungeon;
    if !refusable(link, &dialog).await? {
        return Ok(false);
    }
    link.context_call(&dialog, None, &d.finish.accept, None).await?;
    // The press returns as the game takes it; the server round trip that
    // spends the key comes after. `ReadyToExit` turning true is its landing.
    for _ in 0..ACCEPT_TRIES {
        if accepted(link, &dialog).await {
            return Ok(true);
        }
        sleep(DIALOG_WAIT).await;
    }
    Err(rejected(UiMsg::new(app_messages::RESULT_ACCEPT_FAILED)))
}

/// Polls of [`DIALOG_WAIT`] an accept is given to land — 15 s, against the
/// 3.5 s measured.
const ACCEPT_TRIES: usize = 30;

/// Whether the result screen `dialog` was accepted: its `ReadyToExit` turns
/// true once the press lands while the screen stays up (the Chimera) — or
/// the screen is gone, which is how the Hydra's lands (closed
/// itself after the press, the champions entered the used list).
async fn accepted(link: &GameLink, dialog: &str) -> bool {
    let f = &surface().dungeon.finish;
    match link.context_inspect_quiet(dialog, Some(&f.ready_to_exit_path)).await {
        Ok(v) => field_bool(&v, &f.property_value) == Some(true),
        // A game that cannot be asked is no proof of anything.
        Err(_) => matches!(finish_up_checked(link).await, Ok(false)),
    }
}

/// Whether the result screen's context carries the accept press — a result
/// the game lets you refuse (the Hydra, the Chimera).
async fn refusable(link: &GameLink, dialog: &str) -> LinkResult<bool> {
    let accept = surface().dungeon.finish.accept.as_str();
    let dump = link.context_inspect(dialog, None).await?;
    Ok(dump.get("methods").and_then(serde_json::Value::as_array).is_some_and(|ms| {
        ms.iter().any(|m| m.get("name").and_then(serde_json::Value::as_str) == Some(accept))
    }))
}

/// What the result screen up asks of whoever leaves it — read ONE way, for
/// every caller that has to tell a saved result from an unsaved one.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FinishState {
    /// No accept press: the price was settled when the battle ended.
    Paid,
    /// A result the game lets you refuse (the Hydra, the Chimera), not yet
    /// accepted — leaving it any way but Edit team throws it away badly.
    Unsaved,
    /// The same, after Save result: its Edit team is gone, only Close is left.
    Saved,
}

async fn finish_state(link: &GameLink, dialog: &str) -> LinkResult<FinishState> {
    Ok(if !refusable(link, dialog).await? {
        FinishState::Paid
    } else if accepted(link, dialog).await {
        FinishState::Saved
    } else {
        FinishState::Unsaved
    })
}

/// LEAVES the result screen WITHOUT accepting it (docs/battle-runs.md,
/// Stop). `Ok(false)` when none was up.
///
/// A result the game lets you refuse is left through its "fight again"
/// press, which the game labels Edit team there: it throws the unsaved
/// result away — the key stays — and lands on the boss's picker with the
/// squad still on it. Every other way off that screen makes the next start
/// fail with the game's error box and a re-log (measured, see
/// [`fight_again`]). Any other result screen — an ACCEPTED one too, whose
/// Edit team is gone (see [`fight_again`]) — is simply closed: its price was
/// settled.
pub async fn leave_finish(link: &GameLink) -> LinkResult<bool> {
    // A quick battle's counted result is simply closed: there is nothing
    // to refuse.
    if close_quick_result(link).await? {
        return Ok(true);
    }
    let Some(dialog) = finish_on_screen(link).await else { return Ok(false) };
    if finish_state(link, &dialog).await? != FinishState::Unsaved {
        close_finish(link).await?;
        return Ok(true);
    }
    link.context_call(&dialog, None, &surface().dungeon.finish.restart, None).await?;
    for _ in 0..FIGHT_AGAIN_TRIES {
        if crate::heroes_selection::open_dialog(link).await.is_some() {
            return Ok(true);
        }
        sleep(DIALOG_WAIT).await;
    }
    Err(rejected(UiMsg::new(app_messages::EDIT_TEAM_NO_PICKER)))
}

/// STOP: gives the running battle up — a give-up is no win, and nothing is
/// accepted — and STAYS on its result screen (Stop
/// lands nowhere else). The next start leaves that screen
/// ([`leave_finish`]). `Ok(false)` when no battle was running.
///
/// Not for the Demon Lord: a give-up there ends the battle, and an ended
/// battle takes the key. Only closing the game keeps it — the caller's
/// decision, after asking.
pub async fn stop_battle(link: &GameLink) -> LinkResult<bool> {
    if !crate::battle_drive::hud_input(link).await.is_ok_and(|h| h.open) {
        return Ok(false);
    }
    let report = crate::battle_drive::give_up(link).await?;
    if !report.ended {
        return Err(rejected(
            report.detail.unwrap_or_else(|| UiMsg::new(app_messages::GIVE_UP_FAILED)),
        ));
    }
    // Returns once the result screen is up (or after the wait): the caller
    // reads the screen the Stop left.
    let mut screen = None;
    for _ in 0..FINISH_WAIT_TRIES {
        screen = finish_on_screen(link).await;
        if screen.is_some() {
            break;
        }
        sleep(DIALOG_WAIT).await;
    }
    verify!("battle stopped by a give-up — result screen {screen:?}");
    Ok(true)
}

/// Polls of [`DIALOG_WAIT`] a given-up battle's result screen is given to
/// come up.
const FINISH_WAIT_TRIES: usize = 20;

/// Whether a result the game lets you refuse (the Hydra, the Chimera) is up
/// and not yet accepted — a result [`leave_finish`] would throw away.
/// An ACCEPTED one (the screen stays up after the press) is not.
/// A game that could not be asked is an error, never "none is up": the
/// caller would go on to leave whatever screen is there.
pub async fn unsaved_finish_up(link: &GameLink) -> LinkResult<bool> {
    let Some(dialog) = finish_on_screen_checked(link).await? else { return Ok(false) };
    let state = finish_state(link, &dialog).await.unwrap_or(FinishState::Unsaved);
    Ok(state == FinishState::Unsaved)
}

/// Whether a result screen is up, whatever its mode.
pub async fn finish_up(link: &GameLink) -> bool {
    finish_on_screen(link).await.is_some()
}

/// [`finish_up`], with a game that could not be asked kept apart from
/// "none is up".
pub async fn finish_up_checked(link: &GameLink) -> LinkResult<bool> {
    Ok(finish_on_screen_checked(link).await?.is_some())
}

/// The result screen that is up, whatever its mode — by the SHAPE of its
/// context's name alone. For leaving one; reading a verdict off it is
/// [`open_finish`]'s, which asks for more.
async fn finish_on_screen(link: &GameLink) -> Option<String> {
    finish_on_screen_checked(link).await.ok().flatten()
}

/// [`finish_on_screen`], with a failed ask kept apart from "none is up".
async fn finish_on_screen_checked(link: &GameLink) -> LinkResult<Option<String>> {
    let f = &surface().battle.finish;
    view_whose_context(link, |c| f.is_finish_context(c)).await
}

/// The first open view whose context NAME passes `is`.
pub async fn view_whose_context(
    link: &GameLink,
    is: impl Fn(&str) -> bool,
) -> LinkResult<Option<String>> {
    Ok(link
        .views()
        .await?
        .into_iter()
        .find(|v| v.context.as_deref().is_some_and(&is))
        .map(|v| v.name))
}

/// A quick battle's result overlay that is up, by its context's shape (SSOT
/// `battle.finish._quickOverlayComment`).
async fn quick_overlay(link: &GameLink) -> Option<String> {
    let q = &surface().battle.finish.quick_overlay;
    view_whose_context(link, |c| q.is_overlay_context(c)).await.ok().flatten()
}

/// Whether a quick battle's result is ON SCREEN: the overlay is up and its
/// result is shown — up, it is still counting turns.
pub async fn quick_result_up(link: &GameLink) -> bool {
    let q = &surface().battle.finish.quick_overlay;
    let Some(overlay) = quick_overlay(link).await else { return false };
    link.context_call_read(&overlay, Some(&q.result_ready), &q.read_value)
        .await
        .ok()
        .and_then(|d| d.get("returned")?.get("bool")?.as_bool())
        .unwrap_or(false)
}

/// Closes a quick battle's result overlay the game will not let anyone
/// discard — counted already, so closing loses nothing — and waits until it
/// is gone. `Ok(false)` when none is up; one that MAY be discarded is left
/// alone (what closing does there is unverified) and is an error, so no door
/// is opened under it.
async fn close_quick_result(link: &GameLink) -> LinkResult<bool> {
    let q = &surface().battle.finish.quick_overlay;
    let Some(overlay) = quick_overlay(link).await else { return Ok(false) };
    let root = link.context_inspect(&overlay, None).await?;
    if field_bool(&root, &q.discard_allowed) != Some(false) {
        return Err(rejected(UiMsg::new(app_messages::RESULT_ON_SCREEN)));
    }
    link.context_call(&overlay, None, &q.close, None).await?;
    for _ in 0..FINISH_GONE_TRIES {
        if quick_overlay(link).await.is_none() {
            break;
        }
        sleep(DIALOG_WAIT).await;
    }
    Ok(true)
}

/// One full run: region → stage → squad → start → result → close.
pub async fn run_once(
    link: &GameLink,
    region: &str,
    row: usize,
    auto_battle: bool,
    timeout: Duration,
) -> LinkResult<DungeonResult> {
    open_region(link, region).await?;
    open_stage(link, row).await?;
    fill_squad(link, 12).await?;
    start_battle(
        link,
        crate::heroes_selection::FightSwitches { auto: auto_battle, ..Default::default() },
    )
    .await?;
    let result = wait_for_finish(link, timeout).await?;
    close_finish(link).await?;
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A list on Hard switches for a Normal-ladder dungeon stage (`None`),
    /// one already on it does not, and an unreadable side never switches.
    #[test]
    fn a_list_switches_only_to_another_known_difficulty() {
        let values: gamelink::TypeProbe = serde_json::from_value(serde_json::json!({
            "exists": true, "enum": true,
            "values": [{"name": "Normal", "value": 1}, {"name": "Hard", "value": 2},
                       {"name": "None", "value": 9}],
        }))
        .unwrap();
        assert_eq!(switch_to("None", &values, Some(2)), Some(9));
        assert_eq!(switch_to("Hard", &values, Some(2)), None);
        assert_eq!(switch_to("None", &values, None), None);
        assert_eq!(switch_to("Ultra", &values, Some(2)), None);
    }

    /// The bug this fixes: a Foggy Forest VICTORY read stars=0 (a slow win
    /// scores no stars), so judging the outcome by stars called a win a loss.
    /// Probed live — stage E22, 10 turns, resultType=1.
    #[test]
    fn outcome_is_the_result_enum_not_the_stars() {
        let f = &surface().battle.finish;
        assert_eq!(f.won_from(f.won_result_type), Some(true), "resultType 1 is the live VICTORY");
        assert_eq!(f.won_from(f.lost_result_type), Some(false));
        // An unreadable property leaves -1, which is not a verdict.
        assert_eq!(f.won_from(-1), None, "unknown stays unknown, never a default loss");
    }

    /// A finish dialog is recognised by SHAPE, so a mode nobody has visited
    /// is matched too — the list this replaced could only hold modes someone
    /// had already walked into, and each one missing from it reported its
    /// win as a loss (the dungeon, then the arena, both).
    #[test]
    fn any_mode_s_finish_dialog_is_recognised() {
        let f = &surface().battle.finish;
        // Read live (Dungeon, FoggyForest, Arena = CLASSIC arena), plus modes
        // we have never opened — Arena3x3 and LiveArena are their OWN dialogs,
        // not spellings of "Arena", and each would have needed its own list
        // entry under the old scheme.
        for mode in
            ["Dungeon", "FoggyForest", "Arena", "Arena3x3", "LiveArena", "DoomTower", "Siege"]
        {
            let ctx = format!("{}{mode}{}", f.context_prefix, f.context_suffix);
            assert!(f.is_finish_context(&ctx), "{ctx} is a finish dialog");
        }
        // A prefilter that matches everything would send every open view to
        // the probe, and a stray answer would become a verdict.
        assert!(!f.is_finish_context("BattleHUDContext"));
        assert!(!f.is_finish_context("ArenaDialogContext"));
        assert!(
            !f.is_finish_context("BattleFinishDungeonDialog"),
            "the VIEW name is not a context"
        );
    }

    /// The row list is the one field spelled per mode, so both live spellings
    /// are carried. Unlike the dialog, a miss here costs only the table.
    #[test]
    fn both_live_row_list_spellings_are_carried() {
        let stats = &surface().battle.finish.heroes_stats;
        assert!(stats.len() > 1, "the dungeon and the arena spell it differently");
    }
}
