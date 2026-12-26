//! The in-game FITTING ROOM — the client calls it the **checkroom**.
//!
//! Try-fitting hangs a build on the champion's rack so the game recomputes the
//! sheet beside it. Nothing moves: the pieces stay where they are, no slot is
//! emptied, and no server-side equip happens. That is the whole point — it is
//! the cheap way to see a build on a champion, and it is why this flow needs
//! none of the vault-capacity care the equipper does.
//!
//! **This flow never commits.** `CheckroomContext` also carries `OnApplyClick`
//! / `SwapArtifacts` / `ConfirmArtifactsSwap` (the panel's own Equip button —
//! a real server write, through `ActivateOrSwapRequestDto`) and `SavePreset`.
//! None of them is called from here, deliberately: the user presses Equip in
//! game, or nothing is equipped. Equipping from the app stays `execute_equip`,
//! which takes the audited clear/free/activate route instead.
//!
//! Every step READS the live state and acts only when it disagrees, so the
//! whole flow is idempotent — running it twice stages the same build once, and
//! a half-finished run is repaired by re-running it. Same read-then-act shape
//! as [`crate::heroes_selection::apply_run_mode`].
//!
//! All names come from the SSOT (`checkroom.*`).

use crate::dump::{field, field_bool, field_i32, field_i64};
use appconfig::{app_messages, UiMsg};
use gamelink::surface::surface;
use gamelink::{GameLink, LinkError, LinkResult};
use std::collections::HashSet;
use std::time::Duration;
use tokio::time::sleep;

fn rejected(m: UiMsg) -> LinkError {
    crate::refused("checkroom", m)
}

/// What a try-fitting run did — the frontend reports this verbatim.
#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FittingReport {
    /// Champion whose rack was used.
    pub hero_id: i64,
    /// Pieces the game confirmed on the rack.
    pub staged: Vec<i64>,
    /// Pieces the build names that the champion ALREADY wears, so their rack
    /// slot was deliberately left clear — her own piece shows through it. Not a
    /// failure: the rack is showing exactly what the build would CHANGE.
    pub kept: Vec<i64>,
    /// Pieces that did not land, each with its reason. Staging is best-effort:
    /// a piece the game refuses does not abort the
    /// rest, because a partial rack still answers "how does this look".
    pub skipped: Vec<SkippedPiece>,
    /// True when the fitting room had to be switched on (it was off).
    pub opened_checkroom: bool,
    /// True when the preset manager was on and had to give way.
    pub closed_preset_manager: bool,
}

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SkippedPiece {
    pub artifact_id: i64,
    pub reason: UiMsg,
}

/// How long a toggle may take to show in the model, and the poll step. These
/// are server round trips like every other game command, so reading one back
/// in the beat it was sent shows the OLD value — the same trap documented at
/// length on the equipper.
pub(crate) const CONFIRM_TIMEOUT: Duration = Duration::from_secs(6);
pub(crate) const POLL: Duration = Duration::from_millis(150);

/// Breathing room between commands, for the reason spelled out in
/// `ArtifactEquipper.SettleMs`: the confirm fires on the first frame the local
/// model updates, but the client runs follow-up bookkeeping after that, and a
/// command fired into that window can be dropped.
pub(crate) const SETTLE: Duration = Duration::from_millis(200);

/// Reads a `BoolProperty` payload. `None` when the path does not resolve —
/// which is how "the gear panel is not open yet" is told from "it is off".
pub(crate) async fn read_bool(link: &GameLink, path: &str) -> Option<bool> {
    let ck = &surface().checkroom;
    let dump = link.context_inspect(&ck.dialog, Some(path)).await.ok()?;
    field_bool(&dump, &ck.property_value_field)
}

/// Polls `probe` every [`POLL`] until it answers true, or `timeout` runs out
/// — the one shape behind every "did the game do it yet" wait.
pub(crate) async fn await_until<F, Fut>(timeout: Duration, mut probe: F) -> bool
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = bool>,
{
    let deadline = std::time::Instant::now() + timeout;
    loop {
        if probe().await {
            return true;
        }
        if std::time::Instant::now() >= deadline {
            return false;
        }
        sleep(POLL).await;
    }
}

/// Polls until `path` reads `want`, or the timeout runs out.
pub(crate) async fn await_bool(link: &GameLink, path: &str, want: bool) -> bool {
    await_until(CONFIRM_TIMEOUT, || async { read_bool(link, path).await == Some(want) }).await
}

/// Polls until the champion overlay answers, or the timeout runs out. A scene
/// transition takes far longer than a model write, so this gets its own,
/// longer ceiling than [`CONFIRM_TIMEOUT`].
pub(crate) async fn await_champion_screen(link: &GameLink) -> bool {
    await_until(NAVIGATE_TIMEOUT, || async { selected_hero(link).await.is_some() }).await
}

/// How long the champion screen may take to come up. Generous because this
/// covers a scene load (the champion screens are their own Unity scenes —
/// `HeroShowcase*`), not just a dialog opening.
const NAVIGATE_TIMEOUT: Duration = Duration::from_secs(20);

/// The champion the screen currently has selected, if it can be read.
pub async fn selected_hero(link: &GameLink) -> Option<i64> {
    let ck = &surface().checkroom;
    let dump = link.context_inspect(&ck.dialog, None).await.ok()?;
    field(&dump, &ck.selected_hero_id_field)?.get("value")?.as_i64()
}

/// Puts `hero_id` on the champion screen by pressing her row in the list.
///
/// `OnHeroPressed` takes a `HeroSlotContext` OBJECT, so the row is addressed by
/// path — which means finding the row that carries this id. The list is
/// VIRTUALISED: it only holds the rows currently rendered, so a champion
/// further down is not there until the list is scrolled to her, which
/// `scrollFocus` asks for.
///
/// Not used: `HeroesListContext.Set(Nullable<Int64>)`, which looks like the
/// obvious route and is accepted without doing anything (verified live:
/// the call returned ok and the screen stayed on the old
/// champion) — it sets the list's own state, not the screen's selection.
pub(crate) async fn select_hero(link: &GameLink, hero_id: i64) -> LinkResult<()> {
    let ck = &surface().checkroom;

    // Ask the list to bring her into view first; harmless when she is already
    // rendered, and the difference between working and not for a long roster.
    let _ = link
        .context_call(
            &ck.dialog,
            Some(&ck.heroes_list_path),
            &ck.scroll_focus_method,
            Some(&hero_id.to_string()),
        )
        .await;
    sleep(SETTLE).await;

    let Some(index) = hero_slot_index(link, hero_id).await else {
        return Err(rejected(UiMsg::new(app_messages::CHAMPION_NOT_IN_GAME_LIST)));
    };

    let row = format!("{}/#{index}", ck.hero_slots_path);
    link.context_call_obj(&ck.dialog, Some(&ck.heroes_list_path), &ck.hero_press_method, &row)
        .await?;

    let switched =
        await_until(CONFIRM_TIMEOUT, || async { selected_hero(link).await == Some(hero_id) }).await;
    if !switched {
        return Err(rejected(UiMsg::new(app_messages::CHAMPION_WOULD_NOT_SWITCH)));
    }
    sleep(SETTLE).await;
    Ok(())
}

/// Which rendered row carries `hero_id`, if any.
///
/// A row's `_heroId` is a property OBJECT, so the id is its `_value` — reading
/// the row's own field yields a pointer, not an id.
async fn hero_slot_index(link: &GameLink, hero_id: i64) -> Option<usize> {
    let ck = &surface().checkroom;
    for index in 0..MAX_RENDERED_SLOTS {
        let path = format!("{}/#{index}/{}", ck.hero_slots_path, ck.hero_slot_id_path);
        let Ok(dump) = link.context_inspect(&ck.dialog, Some(&path)).await else {
            // Past the end of the rendered rows.
            return None;
        };
        // Hero ids are Int64 game-wide (`SetScrollFocusTo(Int64)`).
        if field_i64(&dump, &ck.property_value_field) == Some(hero_id) {
            return Some(index);
        }
    }
    None
}

/// How far to walk the rendered champion rows. The list is virtualised, so this
/// bounds the scan rather than describing the roster — a champion beyond it is
/// reached by scrolling to her first.
const MAX_RENDERED_SLOTS: usize = 60;

/// Opens the gear panel if it is not already open.
///
/// The checkroom button only EXISTS once this panel is up, so this is a
/// precondition, not a nicety. Clicking a slot also selects that slot's piece
/// and puts its detail card where the filter panel wants to be, so the card is
/// dismissed again right after.
pub async fn ensure_gear_panel(link: &GameLink) -> LinkResult<()> {
    let ck = &surface().checkroom;
    if read_bool(link, &ck.inventory_visible_path).await == Some(true) {
        return Ok(());
    }

    // OnSlotClick takes an EquipmentArtifactSlotContext OBJECT — the argPath
    // form, since an int cannot name a reference parameter.
    let slot_path = format!("{}/{}", ck.equipment_slots_path, ck.equipment_slot_field);
    link.context_call_obj(
        &ck.dialog,
        Some(&ck.equipment_slots_path),
        &ck.equipment_slot_click,
        &slot_path,
    )
    .await?;

    if !await_bool(link, &ck.inventory_visible_path, true).await {
        return Err(rejected(UiMsg::new(app_messages::GEAR_PANEL_DID_NOT_OPEN)));
    }
    sleep(SETTLE).await;

    // Dismiss the piece-detail card the slot click raised. Best-effort: it is
    // in the way of the filter panel, not of the staging itself.
    let _ = link
        .context_call(&ck.dialog, Some(&ck.item_card_path), &ck.item_card_hide_command, None)
        .await;
    Ok(())
}

/// Switches the fitting room on/off, only when it disagrees with `want`.
/// Returns whether it had to act.
pub(crate) async fn set_checkroom(link: &GameLink, want: bool) -> LinkResult<bool> {
    let ck = &surface().checkroom;
    if read_bool(link, &ck.button_active_path).await == Some(want) {
        return Ok(false);
    }
    if read_bool(link, &ck.button_enabled_path).await == Some(false) {
        return Err(rejected(UiMsg::new(app_messages::FITTING_ROOM_LOCKED)));
    }

    link.game_command_raw(&ck.active_command, &[if want { "true" } else { "false" }]).await?;
    if !await_bool(link, &ck.button_active_path, want).await {
        return Err(rejected(UiMsg::new(if want {
            app_messages::FITTING_ROOM_DID_NOT_OPEN
        } else {
            app_messages::FITTING_ROOM_DID_NOT_CLOSE
        })));
    }
    sleep(SETTLE).await;
    Ok(true)
}

/// Whether the preset manager is currently up.
///
/// It and the fitting room are mutually exclusive ON SCREEN but are SEPARATE
/// flags in the model, so wanting the fitting room does not by itself clear
/// this one — the caller reports what it found. There is no "close presets"
/// command of its own: switching the checkroom on is what takes it down, and
/// `SavePreset` is deliberately never called from here.
async fn preset_manager_active(link: &GameLink) -> bool {
    let ck = &surface().checkroom;
    read_bool(link, &ck.preset_manager_active_path).await == Some(true)
}

/// The ids currently hanging on the rack.
///
/// The rack is a VIEW-layer `ContextList`, so it is walked with
/// `/context-inspect` per row (`#N`) rather than `/inspect` — the model-path
/// reader cannot see a dialog's contexts at all. The list has one cell PER SLOT
/// (nine, empty ones included), so the walk is a fixed nine rather than
/// "until it stops resolving".
///
/// A cell carries no artifact id of its own: it holds an `ArtifactAvatarContext`
/// whose `<Artifact>k__BackingField` is the real model object, and the id lives
/// there. Reading a made-up `_artifactId` off the cell is what made every
/// staged piece report as missing — the pieces were on the rack
/// the whole time.
pub async fn staged_ids(link: &GameLink) -> Vec<i64> {
    let ck = &surface().checkroom;
    let mut ids = Vec::new();
    for index in 0..slot_count() {
        // Occupancy FIRST. An emptied cell keeps the last avatar it rendered,
        // so its backing Artifact still reports the id of the piece that was
        // taken off (verified live: after an unstage the flag went
        // to 0 while the id stayed). Reading the id alone therefore reports
        // phantom pieces — and would make an unstage look like it failed.
        let flag_path =
            format!("{}/#{index}/{}", ck.staged_list_path, ck.staged_item_has_artifact_field);
        let occupied = read_bool(link, &flag_path).await == Some(true);
        if !occupied {
            continue;
        }

        let path = format!(
            "{}/#{index}/{}/{}",
            ck.staged_list_path, ck.staged_item_artifact_path, ck.artifact_id_field_parent
        );
        let Ok(dump) = link.context_inspect(&ck.dialog, Some(&path)).await else {
            continue;
        };
        ids.extend(field_i32(&dump, &ck.artifact_id_field).filter(|&id| id > 0));
    }
    ids
}

/// One rack cell per gear slot, always — empty slots included.
///
/// The gear slots are the SSOT's own `artifacts.slots` (kindId 1..9), so the
/// rack walk follows the game surface rather than a literal nine that would
/// silently truncate — dropping the last staged piece and reporting it as
/// "the game did not put it on the rack" — if the game ever grew a slot.
fn slot_count() -> usize {
    surface().artifacts.slots.len()
}

/// Hangs `artifact_ids` on `hero_id`'s rack.
///
/// The champion must already be the one on screen: selecting a different one is
/// a UI walk through the champion list, and this flow drives commands only —
/// the same reason `test_battle` acts on the fight the user already opened
/// rather than navigating to one.
///
/// `worn` is what the champion ALREADY has on, and those pieces are never
/// staged. Hanging a champion's own gear on her rack is
/// a no-op that fills a slot for nothing — and leaving that slot CLEAR is
/// strictly better, because an empty rack slot shows her real piece through it.
/// So the rack ends up holding exactly the DIFFERENCE between the build and
/// what she wears, which is the useful comparison. Same principle the equipper
/// follows: a piece already on the champion is never touched.
///
/// The rest are ADDED to whatever already hangs there:
/// the rack is a workspace, and clearing someone's in-progress fitting to make
/// room would be the ruder default. `CheckroomArtifactCmd` takes a second
/// argument for removal, so a "clear first" variant is a small change if it is
/// ever wanted.
pub async fn try_fit(
    link: &GameLink,
    hero_id: i64,
    artifact_ids: &[i64],
    worn: &[i64],
) -> LinkResult<FittingReport> {
    if artifact_ids.is_empty() {
        return Err(rejected(UiMsg::new(app_messages::TRY_ON_NOTHING)));
    }
    let ck = &surface().checkroom;

    // Get the game to the champion screen ourselves rather than telling the
    // user to: an error that names a step the app could
    // simply take is a worse answer than taking it.
    if selected_hero(link).await.is_none() {
        link.navigate(&surface().checkroom.navigation_target).await?;
        // The scene load is a real transition, not a model write — poll for
        // the overlay rather than assuming a fixed delay is enough.
        if !await_champion_screen(link).await {
            return Err(rejected(UiMsg::new(app_messages::CHAMPION_SCREEN_DID_NOT_OPEN)));
        }
    }

    // And put the RIGHT champion on screen. Pressing
    // her row in the champion list is what a player does, and it is drivable,
    // so the flow does it rather than refusing.
    let on_screen = selected_hero(link)
        .await
        .ok_or_else(|| rejected(UiMsg::new(app_messages::CHAMPION_SCREEN_EMPTY)))?;
    if on_screen != hero_id {
        select_hero(link, hero_id).await?;
    }

    ensure_gear_panel(link).await?;
    let had_preset_manager = preset_manager_active(link).await;
    let opened_checkroom = set_checkroom(link, true).await?;

    // The preset manager has no "close" command of its own: switching the
    // checkroom on is what the game uses to take it down. So this is a CHECK,
    // not an action — and it has to be a real one, because a preset manager
    // still up means the rack is not the panel on screen and every staged
    // piece would land somewhere the user cannot see.
    let closed_preset_manager = if had_preset_manager {
        if preset_manager_active(link).await {
            return Err(rejected(UiMsg::new(app_messages::PRESET_MANAGER_OPEN)));
        }
        true
    } else {
        false
    };

    // Already on the rack from an earlier run (or the user's own fitting):
    // re-adding is a wasted round trip and a fresh chance to drop a command.
    //
    // Read ONCE, then kept current as pieces land: a rack walk is one
    // `/context-inspect` per cell for the occupancy flag plus another for the
    // id, so re-reading the whole rack after every piece turned a nine-piece
    // build into ~160 round trips. A `CheckroomArtifactCmd` that the game
    // accepted is the piece being on the rack, so the set can be advanced
    // locally and verified once at the end.
    let mut already: HashSet<i64> = staged_ids(link).await.into_iter().collect();

    let mut staged = Vec::new();
    let mut skipped = Vec::new();
    let mut kept = Vec::new();
    let mut dispatched = Vec::new();
    for &id in artifact_ids {
        // Hers already — leave the slot clear so her own piece shows through.
        if worn.contains(&id) {
            kept.push(id);
            continue;
        }
        // Already up there — including a piece named TWICE by the same build:
        // `CheckroomArtifactCmd`'s add is a toggle, so re-dispatching it would
        // take the piece back off again.
        if already.contains(&id) {
            staged.push(id);
            continue;
        }
        // CheckroomArtifactCmd(add, remove) — the empty nullable for "remove
        // nothing".
        match link
            .game_command_raw(&ck.artifact_command, &[&id.to_string(), gamelink::EMPTY_NULLABLE])
            .await
        {
            Ok(()) => {
                sleep(SETTLE).await;
                already.insert(id);
                dispatched.push(id);
            }
            Err(e) => {
                skipped.push(SkippedPiece { artifact_id: id, reason: appconfig::link_msg(&e) })
            }
        }
    }

    // ONE verification walk for everything that was dispatched. The game is the
    // authority on what actually hangs there — an accepted command is not yet a
    // staged piece (a refusal can still surface asynchronously) — but asking it
    // once at the end answers for every piece at the same cost as asking for one.
    if !dispatched.is_empty() {
        let on_rack: HashSet<i64> = staged_ids(link).await.into_iter().collect();
        for id in dispatched {
            if on_rack.contains(&id) {
                staged.push(id);
            } else {
                skipped.push(SkippedPiece {
                    artifact_id: id,
                    reason: UiMsg::new(app_messages::TRY_ON_NOT_PLACED),
                });
            }
        }
    }

    Ok(FittingReport { hero_id, staged, kept, skipped, opened_checkroom, closed_preset_manager })
}
