//! Opening a fight's place, and re-entering it.
//!
//! What is left of the queue runner (B1: the TypeScript
//! runner behind Play is the one driver). Unattended running was the only
//! thing this side could do that the webview cannot, and it was not reachable
//! — the queue could be started by a daily trigger nobody could set any more,
//! and stopped by buttons for a run that could not begin.
//!
//! A team (src/optimizer/model.ts) is authored and interpreted by the
//! frontend; this side is handed the `FightPlace` and drives the game.

use appconfig::{app_messages, err_msg, UiMsg};
use autopilot::dump::{field_i32, field_i64, member};
use gamelink::place::FightPlace;
use gamelink::surface::{surface, Charged};
use gamelink::GameLink;
use serde::Serialize;
use std::sync::atomic::{AtomicU64, Ordering};

/// Opens the screen a fight starts from — the dungeon region, the named clan
/// boss, the arena — and says what is left to do by hand.
///
/// A DUNGEON goes one step further and taps the stage row itself, matched by
/// stage id (see the arm below); the caller still waits for the picker, since
/// a stage the open list does not carry is left for the user. Every other mode
/// stops at the screen: the arena needs an opponent chosen, a clan boss a
/// difficulty, and the rest have no driver at all.
///
/// A result screen is left FIRST (`autopilot::dungeon::leave_finish`): at the
/// Hydra and the Chimera every other way off it makes the next start fail
/// with a re-log. But leaving a result the game lets you refuse THROWS IT
/// AWAY, so that is done only for the one our own [`stop_battle`] left up —
/// a give-up, nothing to keep. Any other unaccepted result refuses the open:
/// accepting or dropping it is the user's call.
pub(crate) async fn open_place_detail(
    link: &GameLink,
    target: &FightPlace,
) -> Result<UiMsg, String> {
    // Nothing below runs over a battle or a Live Arena match: the result
    // and background screens it handles would be pressed over the player's.
    link.refuse_over_battle("openPlace").await.map_err(appconfig::link_rejection)?;
    let mark = link.memory::<StopMark>().left.load(Ordering::SeqCst);
    if mark == 0
        && autopilot::dungeon::unsaved_finish_up(link).await.map_err(appconfig::link_rejection)?
    {
        return Err(err_msg(app_messages::RESULT_NOT_ACCEPTED));
    }
    autopilot::dungeon::leave_finish(link).await.map_err(appconfig::link_rejection)?;
    // Taken only once it is left: a leave that failed keeps the mark, so a
    // second try is not refused over the Stop's own result. Only THIS mark:
    // a Stop that landed meanwhile keeps its own.
    take_stop_mark(link, mark);
    // A finished background run blocks every press until its results are
    // seen (SSOT `keyLegs.background._resultsComment`) — also one the user
    // started.
    autopilot::background::see_pending_results(link).await;
    match target {
        FightPlace::Arena { .. } => {
            link.navigate(ARENA_SCREEN).await.map_err(appconfig::link_rejection)?;
            Ok(UiMsg::new(app_messages::OPEN_ARENA))
        }
        FightPlace::Dungeon { region, stage, stage_id, .. } => {
            // Most regions ignore the stage id; the stage-routed ones (Proving
            // Grounds, the Event Dungeon) cannot open without it. A place
            // carries the game's own id (B0(a)); one written
            // without it still reads the id off the LIVE game rather than
            // deriving it from the rung, which would be inventing the game's
            // numbering.
            let stage_id = match stage_id {
                Some(id) => Some(*id),
                None => autopilot::dungeon::stage_id_at(link, *stage).await,
            };
            link.open_dungeon_stage(region, stage_id).await.map_err(appconfig::link_rejection)?;

            // …and TAP THE STAGE, which used to be the user's job: the run
            // opened the region and then waited for a champion picker that
            // only appears once a stage row is clicked.
            //
            // The row is matched by STAGE ID, never by rung. The list comes
            // back on whatever difficulty the game last showed, so the same
            // index is a different fight — picking by position is how a run
            // spends keys on Brutal when the team said Normal. `row_of_stage`
            // switches the list to the stage's difficulty first.
            //
            // A stage we cannot identify is left to the user rather than
            // guessed at: the caller already waits for a picker, so saying
            // "pick it in game" is a working fallback and a wrong click is
            // not.
            let Some(id) = stage_id else {
                return Ok(UiMsg::new(app_messages::OPEN_DUNGEON_PICK_STAGE)
                    .with("region", region)
                    .with("stage", stage));
            };
            match autopilot::dungeon::row_of_stage(link, id).await {
                Some(row) => {
                    autopilot::dungeon::open_stage(link, row)
                        .await
                        .map_err(appconfig::link_rejection)?;
                    Ok(UiMsg::new(app_messages::OPEN_DUNGEON_READY)
                        .with("region", region)
                        .with("stage", stage))
                }
                None => Ok(UiMsg::new(app_messages::OPEN_DUNGEON_NO_ROW)
                    .with("region", region)
                    .with("stage", stage)),
            }
        }
        FightPlace::ClanBoss { boss, difficulty, .. } => {
            // Each boss has its OWN transition (SSOT clanBoss.bosses[].transition
            // → navigation.transitions.targets), so this opens the boss the
            // team names rather than the shared clan-boss dialog — which
            // always lands on Demon Lord.
            let cb = surface_clan_boss(boss);
            let boss_label = cb.map(|c| c.label.as_str()).unwrap_or(boss.as_str());
            let difficulty_label =
                surface_clan_boss_difficulty(boss, difficulty).unwrap_or(difficulty.as_str());
            let screen = cb.map(|c| c.transition.as_str()).ok_or_else(|| {
                UiMsg::new(app_messages::CLAN_BOSS_UNKNOWN).with("boss", boss).into_rejection()
            })?;
            let boss_msg = |key: &str| {
                UiMsg::new(key).with("boss", boss_label).with("difficulty", difficulty_label)
            };
            let s = &surface().clan_boss;
            // A boss screen left open for ANOTHER boss stays on it — the
            // transition does nothing to an open screen (probed live:
            // the Hydra's over an open Chimera screen kept the
            // Chimera's rows). Close it first, then navigate.
            // WHICH boss the open screen shows, read the one way (SSOT
            // `clanBoss.screen.enemyType`) — asked before navigating and
            // again before clicking a row.
            let shown_boss = || async {
                link.context_inspect_quiet(&s.enemies_dialog, Some(&s.screen.battle_path))
                    .await
                    .ok()
                    .and_then(|d| field_i32(&d, &s.screen.enemy_type))
            };
            if let Some(enemy_type) = cb.map(|c| c.enemy_type) {
                if shown_boss().await.is_some_and(|t| t != enemy_type) {
                    link.context_call(&s.enemies_dialog, None, &s.screen.close, None)
                        .await
                        .map_err(appconfig::link_rejection)?;
                    for _ in 0..20 {
                        if link.context_inspect_quiet(&s.enemies_dialog, None).await.is_err() {
                            break;
                        }
                        tokio::time::sleep(std::time::Duration::from_millis(250)).await;
                    }
                }
            }
            link.navigate(screen).await.map_err(appconfig::link_rejection)?;
            // …then PICK THE TIER: the boss screen lists one row per
            // difficulty, keyed by the boss's own enum value (SSOT
            // `clanBoss.screen`), and its start button opens the picker.
            // Without this a run from the Battle page's console ended in
            // "no champion picker is open" (Chimera).
            let Some(value) = cb.and_then(|c| c.tier(difficulty)).map(|d| d.value) else {
                return Ok(boss_msg(app_messages::OPEN_BOSS_PICK_TIER));
            };
            if !autopilot::dungeon::wait_for_dialog(link, &s.enemies_dialog).await {
                return Ok(boss_msg(app_messages::OPEN_BOSS_PICK_TIER));
            }
            // The close above can fail to land (a screen that will not close,
            // the wait running out), and the transition then leaves the OTHER
            // boss's screen open. Its difficulty ids OVERLAP ours — Hydra
            // Normal and Demon Lord Easy are both 0 — so a row would match and
            // start the wrong fight. Never click a row until the screen says
            // it is this boss's.
            if let Some(want) = cb.map(|c| c.enemy_type) {
                if shown_boss().await != Some(want) {
                    return Ok(boss_msg(app_messages::OPEN_BOSS_OTHER_SCREEN));
                }
            }
            let rows = link
                .context_inspect_many(&s.enemies_dialog, &[format!("{}/#*", s.screen.rows_path)])
                .await
                .unwrap_or_default();
            let Some(row) = rows
                .iter()
                .find(|(_, d)| field_i64(d, &s.screen.row_id) == Some(value))
                .map(|(p, _)| p.clone())
            else {
                return Ok(boss_msg(app_messages::OPEN_BOSS_NO_ROW));
            };
            link.context_call(&s.enemies_dialog, Some(&row), &s.screen.row_click, None)
                .await
                .map_err(appconfig::link_rejection)?;
            link.context_call(
                &s.enemies_dialog,
                Some(&s.screen.battle_path),
                &s.screen.start,
                None,
            )
            .await
            .map_err(appconfig::link_rejection)?;
            Ok(UiMsg::new(app_messages::OPEN_TIER_READY)
                .with("place", boss_label)
                .with("difficulty", difficulty_label))
        }
        // A region of a stage-listing area — Story, Faction Wars, Cursed City.
        // Its door opens the region AT a stage, so unlike a dungeon there is no
        // second "tap the row" step: the screen comes up on the fight itself.
        // The stage id is required (the door sets it), and a place written
        // before the corpus carried ids reads it off the live game rather than
        // composing one, exactly as the dungeon arm does.
        // The Cursed City has no stage list: its stages are tiles on a map
        // (`autopilot::cursed_city`), picked by stage id.
        FightPlace::StageArea { area, region, difficulty, stage_id: Some(id), .. }
            if *area == surface().key_legs.cursed_city.area =>
        {
            use autopilot::cursed_city::{open_stage, Opened};
            let name = gamelink::place::region_name(region);
            let n = gamelink::place::stage_place_of(*id).map_or(0, |p| p.stage);
            let opened = open_stage(link, region, difficulty, usize::try_from(n).unwrap_or(0), *id)
                .await
                .map_err(appconfig::link_rejection)?;
            Ok(match opened {
                Opened::Ready => UiMsg::new(app_messages::OPEN_TIER_READY)
                    .with("place", name)
                    .with("difficulty", difficulty.as_str()),
                Opened::Difficulty => UiMsg::new(app_messages::OPEN_CITY_DIFFICULTY)
                    .with("difficulty", difficulty.as_str()),
                Opened::NoStage => UiMsg::new(app_messages::OPEN_CITY_NO_STAGE)
                    .with("region", name)
                    .with("stage", n),
                Opened::NoScreen => UiMsg::new(app_messages::OPEN_AREA_NO_SCREEN)
                    .with("region", name)
                    .with("difficulty", difficulty.as_str()),
            })
        }
        FightPlace::StageArea { area, region, difficulty, stage, stage_id } => {
            // The door opens the REGION; the picker is one stage row further,
            // exactly as in a dungeon. Stopping at the door left Play polling
            // for a picker that could never come (measured), so
            // this arm ends on the picker or says why it could not.
            let screen = surface().areas.region_screens.get(area);
            let stage_id = match stage_id {
                Some(id) => Some(*id),
                None => match (stage, screen) {
                    (Some(n), Some(s)) => {
                        autopilot::dungeon::stage_id_at_on(link, &s.list, *n).await
                    }
                    _ => None,
                },
            };
            let Some(id) = stage_id else {
                return Ok(UiMsg::new(app_messages::OPEN_AREA_NO_STAGE).with("region", region));
            };
            // A crypt's door opens on whatever difficulty the Faction Wars map
            // shows, so the map is put on the place's first (SSOT
            // `keyLegs.factionWars.map._difficultyComment`); a switch that did
            // not take leaves the row lookup below to say so.
            if *area == surface().key_legs.faction_wars.map.area {
                if let Err(e) = autopilot::key_state::set_crypt_difficulty(link, difficulty).await {
                    log::warn!("faction wars difficulty not set: {e}");
                }
            }
            link.open_stage_area(area, Some(id)).await.map_err(appconfig::link_rejection)?;
            let area_msg =
                |key: &str| UiMsg::new(key).with("region", region).with("difficulty", difficulty);

            // The difficulty is the corpus key as the PLACE spells it, never a
            // claim about the screen: the door selects the region only, and a
            // region screen comes up on whatever difficulty the game last
            // showed (Banner Lord Crypt asked at 5019001 opened on Hard).
            // Matching the row by id is what keeps the right fight, and
            // `row_of_stage_on` switches a Story list to the stage's own
            // difficulty first.
            let Some(screen) = screen else {
                return Ok(area_msg(app_messages::OPEN_AREA_PICK_STAGE));
            };

            // WAIT for the screen before reading its rows. The door's
            // `Action(null)` returns as soon as the game accepts it (~55ms),
            // while the dialog registers a beat later — so asking for the
            // stage list immediately gets "dialog not open or no context
            // found" and the run reports no row rather than a late one. The
            // dungeon path has always waited here (`open_region_stage`); this
            // arm did not, which makes it fail by timing alone.
            if !autopilot::dungeon::wait_for_dialog(link, &screen.list).await {
                return Ok(area_msg(app_messages::OPEN_AREA_NO_SCREEN));
            }
            match autopilot::dungeon::row_of_stage_on(link, &screen.list, id).await {
                Some(row) => {
                    autopilot::dungeon::open_stage_on(
                        link,
                        &screen.list,
                        &screen.heroes_selection,
                        row,
                    )
                    .await
                    .map_err(appconfig::link_rejection)?;
                    Ok(area_msg(app_messages::OPEN_TIER_READY))
                }
                None => Ok(UiMsg::new(app_messages::OPEN_AREA_NO_ROW).with("region", region)),
            }
        }
        // The tower map, then the floor's slot (a regular floor, a boss floor
        // or a secret room — each kind its own list), matched by STAGE ID and
        // clicked: the route `scripts/doom-tower.mjs` walks (SSOT
        // `_doomTowerComment`). The map's difficulty is the game's own state;
        // a map on another one is left to the user rather than switched by a
        // setter nobody has probed.
        FightPlace::DoomTower { difficulty, floor, stage_id } => {
            let t = &surface().doom_tower;
            let tower_msg = |key: &str| {
                UiMsg::new(key).with("difficulty", difficulty.as_str()).with("floor", *floor)
            };
            let Some(id) = *stage_id else {
                return Ok(tower_msg(app_messages::OPEN_TOWER_NO_FLOOR));
            };
            if !autopilot::dungeon::open_screen(link, &t.screen, &t.hud)
                .await
                .map_err(appconfig::link_rejection)?
            {
                return Ok(tower_msg(app_messages::OPEN_TOWER_NO_FLOOR));
            }
            let want = link
                .probe_type(&t.difficulty_enum)
                .await
                .ok()
                .and_then(|p| p.values.into_iter().find(|v| v.name == *difficulty))
                .map(|v| v.value);
            let on_map = || async {
                link.context_read_int(&t.hud, Some(&t.selected_difficulty), &t.property_read).await
            };
            let Some(want) = want else {
                return Ok(tower_msg(app_messages::OPEN_TOWER_DIFFICULTY));
            };
            // ANOTHER DIFFICULTY ON THE MAP: switched as its dropdown does
            // (SSOT `doomTower._setDifficultyComment`), then read back — a
            // switch that did not take is said, never clicked through.
            if on_map().await != Some(want) {
                link.context_call_args(&t.hud, None, &t.set_difficulty, &format!("i:{want}"), None)
                    .await
                    .map_err(appconfig::link_rejection)?;
                link.context_call(&t.hud, None, &t.difficulty_changed, None)
                    .await
                    .map_err(appconfig::link_rejection)?;
                if !autopilot::dungeon::wait_for(|| async { on_map().await == Some(want) }).await {
                    return Ok(tower_msg(app_messages::OPEN_TOWER_DIFFICULTY));
                }
            }
            let Some(slot) = tower_slot(link, u32::try_from(*floor).unwrap_or(0), id).await else {
                return Ok(tower_msg(app_messages::OPEN_TOWER_NO_FLOOR));
            };
            link.ui_invoke(&slot, Some(&t.slot_click), None)
                .await
                .map_err(appconfig::link_rejection)?;
            // Results from before a restart read unstarted and show only as
            // the answer to the tap: seen, and tapped again.
            if autopilot::background::see_results_after_start(link, 5).await {
                link.ui_invoke(&slot, Some(&t.slot_click), None)
                    .await
                    .map_err(appconfig::link_rejection)?;
            }
            Ok(tower_msg(app_messages::OPEN_TOWER_READY))
        }
        // The Grim Forest has no stage list: its fights are slots on a map
        // (`autopilot::grim_forest`), picked by stage id.
        FightPlace::GrimForest { difficulty, stage_id: Some(id), .. } => {
            forest_open(link, difficulty, autopilot::grim_forest::Target::Stage(*id)).await
        }
        FightPlace::Arena3x3
        | FightPlace::LiveArena
        | FightPlace::GrimForest { .. }
        | FightPlace::Stage { .. } => Err(err_msg(app_messages::PLACE_NO_DRIVER)),
    }
}

/// Taps one Grim Forest slot (`autopilot::grim_forest::open_slot`) and says
/// what came of it.
async fn forest_open(
    link: &GameLink,
    difficulty: &str,
    target: autopilot::grim_forest::Target,
) -> Result<UiMsg, String> {
    use autopilot::grim_forest::{open_slot, Opened};
    // A background run that ended meanwhile blocks the tap until its
    // results are seen, as for every other open.
    autopilot::background::see_pending_results(link).await;
    let opened = open_slot(link, difficulty, target).await.map_err(appconfig::link_rejection)?;
    Ok(match opened {
        Opened::Ready => UiMsg::new(app_messages::OPEN_FOREST_READY).with("difficulty", difficulty),
        Opened::Difficulty => {
            UiMsg::new(app_messages::OPEN_FOREST_DIFFICULTY).with("difficulty", difficulty)
        }
        Opened::Blocked(b) => blocked_msg(b, difficulty),
        Opened::NoSlot => UiMsg::new(app_messages::OPEN_FOREST_NO_SLOT),
        Opened::Locked => {
            UiMsg::new(app_messages::OPEN_FOREST_LOCKED).with("difficulty", difficulty)
        }
        Opened::NoScreen => UiMsg::new(app_messages::OPEN_AREA_NO_SCREEN)
            .with("region", surface().key_legs.grim_forest.area.as_str())
            .with("difficulty", difficulty),
    })
}

/// WRITE (the picker; the first draw is free) — the champions drawn for the
/// fight on the open Grim Forest picker, drawing them first when none are
/// (`autopilot::grim_forest::draw`); `difficulty` is the picker's, for the
/// message when something blocks it. None when no Grim Forest picker is open.
#[tauri::command]
pub async fn grim_forest_draw(
    link: crate::games::Link,
    difficulty: String,
) -> Result<Option<Vec<i64>>, String> {
    drawn_reply(autopilot::grim_forest::draw(&link).await, &difficulty)
}

/// READ — `difficulty`'s Golden Goblin tiers by zone, and how many each of
/// the goblin slots `slots` (slot names) reached
/// (`autopilot::grim_forest::goblins`). None when the forest will not read.
#[tauri::command]
pub async fn grim_forest_goblins(
    link: crate::games::Link,
    difficulty: String,
    slots: Vec<String>,
) -> Result<Option<autopilot::grim_forest::Goblins>, String> {
    Ok(autopilot::grim_forest::goblins(&link, &difficulty, &slots).await)
}

/// WRITE (SPENDS ONE REDRAW TOKEN) — draws the open Grim Forest picker's
/// champions again (`autopilot::grim_forest::redraw`) and answers the new
/// draw. None when no Grim Forest picker is open.
#[tauri::command]
pub async fn grim_forest_redraw(
    link: crate::games::Link,
    difficulty: String,
) -> Result<Option<Vec<i64>>, String> {
    drawn_reply(autopilot::grim_forest::redraw(&link).await, &difficulty)
}

/// WRITE (a screen) — the trait cards a Grim Forest squad level-up offers,
/// the level-up's own pop-up closed first
/// (`autopilot::grim_forest::offered_cards`).
#[tauri::command]
pub async fn grim_forest_cards(
    link: crate::games::Link,
    difficulty: Option<String>,
) -> Result<autopilot::grim_forest::CardOffer, String> {
    autopilot::grim_forest::offered_cards(&link, difficulty.as_deref())
        .await
        .map_err(appconfig::link_rejection)
}

/// WRITE (a card taken is kept for the rotation) — takes `card` from the
/// open Grim Forest offer (`autopilot::grim_forest::take_card`); false when
/// it is not offered or would not be taken.
#[tauri::command]
pub async fn grim_forest_take_card(link: crate::games::Link, card: i64) -> Result<bool, String> {
    autopilot::grim_forest::take_card(&link, card).await.map_err(appconfig::link_rejection)
}

/// A draw's or a redraw's answer: the champions drawn, None for no Grim
/// Forest picker, a refusal for what blocks it.
fn drawn_reply(
    drawn: gamelink::LinkResult<autopilot::grim_forest::Drawn>,
    difficulty: &str,
) -> Result<Option<Vec<i64>>, String> {
    use autopilot::grim_forest::Drawn;
    match drawn.map_err(appconfig::link_rejection)? {
        Drawn::Heroes(ids) => Ok(Some(ids)),
        Drawn::NoPicker => Ok(None),
        Drawn::Blocked(b) => Err(blocked_msg(b, difficulty).into_rejection()),
    }
}

/// What a Grim Forest map left up says to the user.
fn blocked_msg(b: autopilot::grim_forest::Blocked, difficulty: &str) -> UiMsg {
    use autopilot::grim_forest::Blocked;
    match b {
        Blocked::Popup(view) => UiMsg::new(app_messages::OPEN_FOREST_POPUP).with("view", view),
        Blocked::Decks => {
            UiMsg::new(app_messages::OPEN_FOREST_DECKS).with("difficulty", difficulty)
        }
    }
}

/// WRITE (a step spends energy) — a Grim Forest leg's tap on one slot of
/// `difficulty`'s map, `slot` the FoggyForestStageSlot value: a fight opens
/// its champion picker, anything else is opened on the spot.
#[tauri::command]
pub async fn grim_forest_open(
    link: crate::games::Link,
    difficulty: String,
    slot: i64,
) -> Result<UiMsg, String> {
    forest_open(&link, &difficulty, autopilot::grim_forest::Target::Slot(slot)).await
}

/// The stage id a tower map slot holds; None for a slot that is not there.
async fn tower_slot_stage(link: &GameLink, object: &str) -> Option<i64> {
    let t = &surface().doom_tower;
    link.ui_probe_int(object, &t.slot_stage, &t.stage_id).await
}

/// The map slot that holds stage `id`: the slot its floor number points at
/// first (a boss every `floorsPerBoss` floors has its own list, a secret room
/// past the last floor too), then every slot — a rotation may move things.
async fn tower_slot(link: &GameLink, floor: u32, id: i64) -> Option<String> {
    let t = &surface().doom_tower;
    let per = t.floors_per_boss.max(1);
    // One boss floor per `per - 1` regular ones; secret rooms as many.
    let bosses = t.map_slot_count / (per - 1).max(1);
    let regular_floors = t.map_slot_count + bosses;
    let guess = if floor > regular_floors {
        format!("{}/{}", t.secret_slots, floor - regular_floors - 1)
    } else if floor.is_multiple_of(per) {
        format!("{}/{}", t.boss_slots, floor / per - 1)
    } else {
        format!("{}/{}", t.map_slots, floor - 1 - (floor - 1) / per)
    };
    if tower_slot_stage(link, &guess).await == Some(id) {
        return Some(guess);
    }
    let lists =
        [(&t.map_slots, t.map_slot_count), (&t.boss_slots, bosses), (&t.secret_slots, bosses)];
    for (list, n) in lists {
        for i in 0..n {
            let object = format!("{list}/{i}");
            if tower_slot_stage(link, &object).await == Some(id) {
                return Some(object);
            }
        }
    }
    None
}

/// What a restart did, and how far it got.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RestartReport {
    /// The fight is running again.
    pub started: bool,
    /// The fight CANNOT be re-entered from here, and the run must not try the
    /// long way either — it ends, saying why (`detail`).
    pub blocked: bool,
    pub detail: UiMsg,
}

/// WRITE PATH — re-enters the place a fight was just given up in, so a rule
/// can retry a mode whose result screen has no restart button.
///
/// This SPENDS the place's energy or keys, exactly as the player pressing the
/// buttons would, so it only ever runs off a rule the user authored.
///
/// The long way round on purpose: navigate → find the row carrying THIS stage
/// id → click it → turn the auto boxes OFF → start. Re-entry is by stage id
/// rather than by rung because the list comes back on whatever difficulty the
/// game last showed (see `dungeon::row_of_stage`).
///
/// Auto is forced OFF in BOTH places, and both are needed:
/// the picker's checkbox before the start, and then the in-battle Auto flag
/// once the HUD is up. The second is the one that actually decides — it is a
/// remembered client setting that survives from the previous fight whatever
/// the checkbox said, so a fight started "manual" still comes up on Auto and
/// plays itself out before the caller reads a single turn.
pub(crate) async fn restart_place_detail(
    link: &GameLink,
    target: &FightPlace,
    sw: autopilot::heroes_selection::FightSwitches,
) -> Result<RestartReport, String> {
    let report = restart_place_inner(link, target, sw).await;
    // THE ENERGY REFILL WINDOW instead of a battle:
    // the run ends there, the window left alone — nothing is navigated or
    // started under it.
    if autopilot::energy::refill_asked(link).await {
        return Ok(refill_asked());
    }
    report
}

/// The re-entry that met the game's energy refill window: blocked, the run ends.
fn refill_asked() -> RestartReport {
    RestartReport {
        started: false,
        blocked: true,
        detail: UiMsg::new(app_messages::ENERGY_REFILL_ASKED),
    }
}

async fn restart_place_inner(
    link: &GameLink,
    target: &FightPlace,
    sw: autopilot::heroes_selection::FightSwitches,
) -> Result<RestartReport, String> {
    // FROM THE RESULT SCREEN FIRST: its own fight-again
    // press is how a player fights the same stage again, and the screen is
    // where gear will be sold and upgraded between battles. Only a screen
    // that is not there, or a press that led nowhere, takes the long way.
    //
    // ABOVE the dungeon guard below, because this half is place-agnostic:
    // `fight_again` finds the finish dialog by shape and presses restart, so
    // a Faction Wars or Story team re-enters from its result screen exactly
    // as a dungeon one does. Only the long way round — navigate, find the
    // row, start — is dungeon-only. Guarding first reported "no driver" for
    // a mode whose result screen would have worked.
    match autopilot::dungeon::fight_again(link, sw).await {
        Ok(true) => {
            return Ok(RestartReport {
                started: true,
                blocked: false,
                detail: UiMsg::new(app_messages::RESTART_FROM_RESULT),
            });
        }
        Ok(false) => {}
        // The game stopped answering (it freezes for seconds while a fight
        // loads): the way back is unknown, not refused. Said as it is, so the
        // run can wait the outage out instead of walking the long way over a
        // screen it cannot see (`reenter` in `src/state.tsx`).
        Err(e @ gamelink::LinkError::Unreachable(_)) => {
            return Err(appconfig::link_rejection(e));
        }
        Err(e) => {
            // Never the long way under the refill window.
            if autopilot::energy::refill_asked(link).await {
                return Ok(refill_asked());
            }
            log::warn!("fight again from the result screen failed ({e}) — re-entering")
        }
    }

    let FightPlace::Dungeon { region, stage, stage_id, .. } = target else {
        // No long way round for this mode, and with an UNSAVED result screen
        // still up there must not be one: the fight-again press above is the
        // only way back the game takes from it (see `dungeon::fight_again` — a
        // result screen left any other way, and the place then opened and
        // started, is refused with the game's error box and a re-log,
        // a Chimera run's second try). So a press that
        // failed ends the run here, said out loud, rather than walking into
        // that. A SAVED one `fight_again` has already closed: the place opens.
        let blocked = autopilot::dungeon::finish_up(link).await;
        return Ok(RestartReport {
            started: false,
            blocked,
            detail: UiMsg::new(if blocked {
                app_messages::RESTART_PRESS_FAILED
            } else {
                app_messages::RESTART_OPENING_PLACE
            }),
        });
    };

    // The RESULT SCREEN is still up when a fight ends, and navigation happens
    // behind it: every re-entry below would open its screen under a dialog the
    // user then has to dismiss by hand, which is what made an at-end retry
    // look like it did nothing. Closing first is safe even when no finish
    // dialog is showing — `close_finish` is a no-op then.
    let _ = autopilot::dungeon::close_finish(link).await;
    let stage_id = match stage_id {
        Some(id) => *id,
        None => autopilot::dungeon::stage_id_at(link, *stage).await.ok_or_else(|| {
            UiMsg::new(app_messages::RESTART_NO_STAGE_ID)
                .with("region", region)
                .with("stage", stage)
                .into_rejection()
        })?,
    };
    link.open_dungeon_stage(region, Some(stage_id)).await.map_err(appconfig::link_rejection)?;
    let row = autopilot::dungeon::row_of_stage(link, stage_id).await.ok_or_else(|| {
        UiMsg::new(app_messages::RESTART_NOT_IN_LIST)
            .with("region", region)
            .with("stage", stage)
            .into_rejection()
    })?;
    autopilot::dungeon::open_stage(link, row).await.map_err(appconfig::link_rejection)?;
    // `start_battle` sets every play-itself box and the in-fight Auto flag to
    // what the team says as part of the start, so there is nothing to repeat.
    autopilot::dungeon::start_battle(link, sw).await.map_err(appconfig::link_rejection)?;
    Ok(RestartReport {
        started: true,
        blocked: false,
        detail: UiMsg::new(app_messages::RESTART_REENTERED)
            .with("region", region)
            .with("stage", stage),
    })
}

/// The arena's navigation target key (SSOT `navigation.targets`).
// ssot-allow: a key INTO the SSOT's navigation map, not a game string.
const ARENA_SCREEN: &str = "arena";

/// Whether `fight` can be played now, as the game answers it: its area's
/// gate (SSOT `areas.areaGates`) or a clan boss's own transition. None for
/// a place with no gate to ask. A read.
#[tauri::command]
pub async fn place_gate(
    link: crate::games::Link,
    fight: FightPlace,
) -> Result<Option<gamelink::Gate>, String> {
    let target = match &fight {
        FightPlace::ClanBoss { boss, .. } => surface_clan_boss(boss).map(|c| c.transition.as_str()),
        place => gamelink::place::area_of_place(place)
            .and_then(|a| surface().areas.area_gates.get(a))
            .map(String::as_str),
    };
    match target {
        Some(t) => link.gate(t).await.map(Some).map_err(appconfig::link_rejection),
        None => Ok(None),
    }
}

/// The Battle page's Play: opens the place the team fights (see
/// `open_place_detail`) and returns what is left to do in game.
#[tauri::command]
pub async fn open_place(link: crate::games::Link, fight: FightPlace) -> Result<UiMsg, String> {
    open_place_detail(&link, &fight).await
}

/// WRITE PATH: re-enters the place and starts the fight again — what an
/// at-end retry does in a mode whose result screen has no restart button.
/// Spends the place's energy or keys (see `restart_place_detail`).
#[tauri::command]
pub async fn restart_place(
    link: crate::games::Link,
    fight: FightPlace,
    switches: autopilot::heroes_selection::FightSwitches,
) -> Result<RestartReport, String> {
    restart_place_detail(&link, &fight, switches).await
}

/// WRITE PATH: ACCEPTS the result on screen, so the game counts it — at the
/// Hydra and the Chimera that spends the key. `false` when the screen had
/// nothing to accept (a place paid at the start). See
/// `autopilot::dungeon::accept_finish`.
#[tauri::command]
pub async fn accept_result(link: crate::games::Link) -> Result<bool, String> {
    autopilot::dungeon::accept_finish(&link).await.map_err(appconfig::link_rejection)
}

/// What one battle at a place costs, and when the game takes it
/// (docs/battle-runs.md, "Five cost rules").
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlaceCost {
    /// When the game takes it. SSOT `price._comment`.
    pub charged: Charged,
    /// The price of the FIRST win — or of every battle, where the game has
    /// one price. Each resource by the key `/resources` answers with.
    pub first: Vec<CostItem>,
    /// The price once the stage has been won before; empty = nothing.
    pub later: Vec<CostItem>,
    /// A price the static read cannot open (Faction Wars' per-faction key):
    /// the amounts above are incomplete, and the open picker's price is the
    /// answer.
    pub unread: bool,
    /// The part of a win-only price taken at every start all the same (the
    /// Iron Twins' energy: a loss keeps the key, not the energy). Empty
    /// unless `charged` is `Win`.
    pub spent: Vec<CostItem>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct CostItem {
    pub resource: String,
    pub amount: f64,
}

/// The non-zero resources of a `Resources` dump: its named `Double` members
/// ARE the resource keys (SSOT `price._comment`).
fn costs_of(dump: &serde_json::Value) -> Vec<CostItem> {
    let Some(members) = dump.get("members").and_then(serde_json::Value::as_array) else {
        return Vec::new();
    };
    members
        .iter()
        .filter_map(|m| {
            if m.get("type")?.as_str()? != "Double" {
                return None;
            }
            let amount = m.get("value")?.as_f64()?;
            let resource = m.get("name")?.as_str()?.to_string();
            (amount > 0.0).then_some(CostItem { resource, amount })
        })
        .collect()
}

/// One `Resources` price at `path`: its items, and whether its dictionary
/// holds more than they show. None when the stage has no such price.
async fn read_price(link: &GameLink, path: &str) -> Option<(Vec<CostItem>, bool)> {
    let p = &surface().price;
    let items = costs_of(&link.appmodel_inspect(path).await.ok()?);
    let raw = link.appmodel_inspect(&format!("{path}.{}", p.raw_values)).await.ok();
    let count = raw.as_ref().and_then(|d| member(d, &p.raw_count)).and_then(|v| v.as_u64());
    let unread = count.is_some_and(|n| n as usize > items.len());
    Some((items, unread))
}

/// A place's price, read from static data — None where there is none to
/// read (an arena: no stage id).
pub(crate) async fn place_cost_detail(
    link: &GameLink,
    target: &FightPlace,
    super_raid: bool,
) -> Option<PlaceCost> {
    let p = &surface().price;
    if let FightPlace::ClanBoss { boss, .. } = target {
        let b = surface_clan_boss(boss)?;
        let items = costs_of(&link.appmodel_inspect(&b.price).await.ok()?);
        if items.is_empty() {
            return None;
        }
        return Some(PlaceCost {
            charged: b.charged,
            first: items.clone(),
            later: items,
            unread: false,
            spent: Vec::new(),
        });
    }
    let id = gamelink::place::complete_place(target.clone()).stage_id()?;
    let stage = format!("{}.{id}", p.stage_path);
    let only_on_win = link
        .appmodel_inspect(&stage)
        .await
        .ok()
        .and_then(|d| member(&d, &p.only_on_win).and_then(serde_json::Value::as_bool))
        .unwrap_or(false);
    let at = |field: &str| format!("{stage}.{field}");
    if let Some((mut items, unread)) = read_price(link, &at(&p.start_price)).await {
        if !items.is_empty() || unread {
            // ponytail: the dungeon's x2 only; Faction Wars may pick x3, which
            // only the open picker's own price knows.
            if super_raid {
                for i in &mut items {
                    i.amount *= p.super_raid_factor;
                }
            }
            let spent = if only_on_win {
                items.iter().filter(|i| p.spent_anyway.contains(&i.resource)).cloned().collect()
            } else {
                Vec::new()
            };
            return Some(PlaceCost {
                charged: if only_on_win { Charged::Win } else { Charged::Start },
                first: items.clone(),
                later: items,
                unread,
                spent,
            });
        }
    }
    let first = read_price(link, &at(&p.first_win_price)).await;
    let later = read_price(link, &at(&p.finish_price)).await;
    let unread = first.as_ref().is_some_and(|f| f.1) || later.as_ref().is_some_and(|l| l.1);
    let later_items = later.map(|l| l.0).unwrap_or_default();
    // No first-win price of its own: every win costs the same.
    let first_items = first.map(|f| f.0).unwrap_or_else(|| later_items.clone());
    // A free stage has no price at all — never an empty one charged at the
    // finish, which would make its Stop close the game.
    if first_items.is_empty() && later_items.is_empty() && !unread {
        return None;
    }
    Some(PlaceCost {
        charged: if only_on_win { Charged::Win } else { Charged::Finish },
        first: first_items,
        later: later_items,
        unread,
        spent: Vec::new(),
    })
}

#[tauri::command]
pub async fn place_cost(
    link: crate::games::Link,
    fight: FightPlace,
    switches: autopilot::heroes_selection::FightSwitches,
) -> Result<Option<PlaceCost>, String> {
    Ok(place_cost_detail(&link, &fight, switches.super_raid).await)
}

/// One row of the OPEN picker's own price: the resource's sprite name (the
/// last segment of its icon path) and the amount.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PickerPriceRow {
    pub sprite: String,
    pub amount: f64,
}

/// The price the open champion picker shows for the battle it would start —
/// the game's own figure (first win or later win, Super Raid included).
/// Empty when the picker has a price with nothing in it — a free battle (a
/// Doom Tower secret room won before); None when no picker is open or it
/// has no price at all. SSOT `heroesSelection._priceComment`.
#[tauri::command]
pub async fn picker_price(link: crate::games::Link) -> Result<Option<Vec<PickerPriceRow>>, String> {
    let Some(dialog) = autopilot::heroes_selection::open_dialog(&link).await else {
        return Ok(None);
    };
    let p = &surface().heroes_selection.price;
    // Quiet: the list is read until its first missing row, so the miss that
    // ends it is the expected answer on every poll, not a warning.
    let text = |path: String| {
        let link = &link;
        let dialog = &dialog;
        async move {
            let v = link.context_call_read_quiet(dialog, Some(&path), &p.getter).await.ok()?;
            v.get("returned")?.get("string")?.as_str().map(str::to_owned)
        }
    };
    let mut rows = Vec::new();
    let mut listed = false;
    for i in 0..PICKER_PRICE_ROWS {
        let row = format!("{}/{}/#{i}", p.path, p.list_path);
        let Some(icon) = text(format!("{row}/{}", p.icon_path)).await else {
            break;
        };
        listed = true;
        let amount = text(format!("{row}/{}", p.count_path))
            .await
            .and_then(|c| gamelink::shown::count(&c))
            .map_or(0.0, |n| n as f64);
        let sprite = icon.rsplit('/').next().unwrap_or(&icon).to_string();
        if amount > 0.0 {
            rows.push(PickerPriceRow { sprite, amount });
        }
    }
    // Free only when the list itself is empty: a row whose count did not
    // read is a price not read, never a free battle.
    if rows.is_empty()
        && (listed || link.context_call_read(&dialog, Some(&p.path), &p.getter).await.is_err())
    {
        return Ok(None);
    }
    Ok(Some(rows))
}

/// Most price rows a picker is read for — the list ends at its first empty row.
const PICKER_PRICE_ROWS: usize = 8;

/// WRITE PATH — STOP: gives the running battle up and leaves its result
/// screen up, NOT accepted (`autopilot::dungeon::stop_battle`); the next
/// `open_place` leaves it — the only unaccepted result it throws away. At the
/// Hydra and the Chimera the key is kept; at a place charged only for a win
/// nothing is spent. Never for the Demon Lord — see `game_restart`.
#[tauri::command]
pub async fn stop_battle(link: crate::games::Link) -> Result<bool, String> {
    let stopped =
        autopilot::dungeon::stop_battle(&link).await.map_err(appconfig::link_rejection)?;
    if stopped {
        let marks = link.memory::<StopMark>();
        let mark = marks.stops.fetch_add(1, Ordering::SeqCst) + 1;
        marks.left.store(mark, Ordering::SeqCst);
        // The mark covers THAT screen only: once it is gone (accepted or
        // left in game), a result that comes up later is someone else's.
        // Gone means the game SAID so — a missed poll is not a left screen.
        // An open that took the mark, or a later Stop's mark, ends the watch
        // too — and a watcher only ever clears its OWN mark.
        // A screen slow to come up is not a gone one: the watch first waits
        // to SEE it, unless a new battle starts first (then it never came,
        // and a later result is that battle's).
        let link = link.inner().clone();
        let held = move || marks.left.load(Ordering::SeqCst) == mark;
        // A watch never outlives the game: the wait to SEE the screen is
        // short (the Stop already waited for it), and once up it is watched
        // only while the game keeps answering. Giving up only drops the mark,
        // and a dropped mark makes the next open REFUSE the result, never
        // throw it away — so every exit errs on the safe side.
        tauri::async_runtime::spawn(async move {
            let seen = tokio::time::timeout(STOP_RESULT_APPEAR, async {
                while held() && !autopilot::dungeon::finish_up(&link).await {
                    if autopilot::battle_drive::hud_input(&link).await.is_ok_and(|h| h.open) {
                        return false;
                    }
                    tokio::time::sleep(STOP_RESULT_POLL).await;
                }
                true
            })
            .await;
            if seen == Ok(true) {
                let mut unanswered = 0;
                while held() && unanswered < STOP_RESULT_UNANSWERED {
                    match autopilot::dungeon::finish_up_checked(&link).await {
                        Ok(true) => unanswered = 0,
                        Ok(false) => break,
                        Err(_) => unanswered += 1,
                    }
                    tokio::time::sleep(STOP_RESULT_POLL).await;
                }
            }
            take_stop_mark(&link, mark);
        });
    }
    Ok(stopped)
}

/// Clears the Stop mark if it is still `mark` — never a later Stop's.
fn take_stop_mark(link: &GameLink, mark: u64) {
    let marks = link.memory::<StopMark>();
    let _ = marks.left.compare_exchange(mark, 0, Ordering::SeqCst, Ordering::SeqCst);
}

/// How often a Stop's result screen is checked for being gone.
const STOP_RESULT_POLL: std::time::Duration = std::time::Duration::from_secs(1);
/// Longest a Stop's result screen is waited for past the Stop's own wait.
const STOP_RESULT_APPEAR: std::time::Duration = std::time::Duration::from_secs(5);
/// Polls in a row the game may leave unanswered before a watch gives up.
const STOP_RESULT_UNANSWERED: u32 = 5;

/// One game's Stops ([`GameLink::memory`]).
#[derive(Default)]
struct StopMark {
    /// Set while the result screen [`stop_battle`] left up is still up: the
    /// one result the next [`open_place_detail`] may throw away. Taken by that
    /// open. Holds the Stop's number (0 = none), so a mark is only ever
    /// cleared by the open or watcher that saw THAT Stop, never by an older
    /// one.
    left: AtomicU64,
    /// Numbers each Stop for `left`.
    stops: AtomicU64,
}

/// Boss entry from the SSOT (`clanBoss.bosses`), or None for an unknown key.
fn surface_clan_boss(key: &str) -> Option<&'static gamelink::surface::ClanBossEntry> {
    surface().clan_boss.bosses.get(key)
}

/// Display name of one of THIS boss's tiers (SSOT
/// `clanBoss.bosses[].difficulties`). The boss is part of the lookup because
/// the three ladders differ: "Easy" names a Chimera tier and no Hydra one.
fn surface_clan_boss_difficulty(boss: &str, key: &str) -> Option<&'static str> {
    surface_clan_boss(boss)?.tier(key).map(|d| d.name.as_str())
}

// ------------------------------ daily trigger -------------------------------

#[cfg(test)]
mod tests {
    use super::*;

    /// A live `/appmodel-inspect` of Dragon's Lair Hard 10's StartPrice
    /// trimmed: the named Doubles are the costs, zeroes and
    /// the dictionaries are not.
    #[test]
    fn a_price_is_its_non_zero_doubles() {
        let dump = serde_json::json!({ "members": [
            { "name": "RawValues", "type": "Dictionary`2", "value": "<Dictionary`2>" },
            { "name": "Energy", "type": "Double", "value": 20 },
            { "name": "Silver", "type": "Double", "value": 0 },
            { "name": "AllianceBossKey", "type": "Double", "value": 1.0 },
            { "name": "WasCollected", "type": "Boolean", "value": false },
        ]});
        assert_eq!(
            costs_of(&dump),
            vec![
                CostItem { resource: "Energy".into(), amount: 20.0 },
                CostItem { resource: "AllianceBossKey".into(), amount: 1.0 },
            ]
        );
        assert!(costs_of(&serde_json::json!({ "error": "null" })).is_empty());
    }
}
