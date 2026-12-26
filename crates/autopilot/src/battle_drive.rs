//! Manual-battle DRIVER: the one-turn Auto flick and skill-click primitives
//! for half-auto plan execution. Every entry point here MUTATES a running
//! fight — callers gate on explicit user intent (the Apply buttons), never on
//! a poll loop's own initiative.
//!
//! Validated live (docs/reference/data/battle-hud-context.md):
//! `ChangeModeHit` toggles the in-game Auto button; `State.IsAutoBattle` is
//! the readable truth; with Auto ON the pending allied action executes within
//! ~500 ms; OFF halts at the next allied turn. Enemy turns play regardless.
//! A cast is the player's two taps (`cast_skill`, SSOT
//! `battle.hud.methods._castComment`).

use crate::dump::battle::{field_bool, field_i32, list_len};
use crate::dump::has_fields;
use appconfig::{app_messages, UiMsg};
use gamelink::surface::surface;
use gamelink::{GameLink, LinkError, LinkResult};
use serde::Serialize;
use std::time::Duration;
use tokio::time::sleep;

/// This module's refusal, named after the surface it drives — the same shape
/// every other autopilot module builds its own.
fn rejected(m: UiMsg) -> LinkError {
    crate::refused("battleHud", m)
}

#[derive(Debug, Clone, Serialize)]
pub struct HudSkill {
    pub type_id: i64,
    pub selected: bool,
}

/// What the HUD driver can see right now (all reads, no writes).
#[derive(Debug, Clone, Serialize)]
pub struct HudInput {
    /// BattleHUD dialog is open (a fight is running).
    pub open: bool,
    /// An allied champ is waiting for manual input and the game takes a
    /// command now ([`read_waiting`]).
    pub waiting: bool,
    /// In-game Auto is ON.
    pub auto: bool,
    /// Total turns taken (all units).
    pub turns: i64,
    /// The acting champ's castable skills in HUD order.
    pub skills: Vec<HudSkill>,
    /// The game paused ITSELF near its turn cap ([`game_pause`]): the fight
    /// waits for Continue ([`resume_turn_limit`]).
    pub turn_limit_pause: bool,
}

/// Reads the HUD input state. `open: false` when no battle HUD is up; an
/// error when the game did not answer — the caller's "battle over" must
/// not fire on a freeze ([`GameLink::battle_hud_read`]).
pub async fn hud_input(link: &GameLink) -> LinkResult<HudInput> {
    let b = &surface().battle;
    let hud = &b.hud;
    let root = match link.battle_hud_read().await? {
        Some(v) => v,
        None => {
            // The game's own pause screen hides the HUD; the fight runs on.
            let pause = game_pause(link).await?;
            return Ok(HudInput {
                open: pause.is_some(),
                waiting: false,
                auto: false,
                turns: 0,
                skills: Vec::new(),
                turn_limit_pause: pause == Some(true),
            });
        }
    };
    let waiting = field_bool(&root, &hud.waiting_for_input) && can_handle(link).await;
    let auto = read_auto(link).await;
    let turns = read_turns(link).await;
    let mut skills = Vec::new();
    if let Ok(list) = link.context_inspect_quiet(&b.dialog, Some(&hud.active_skills_path)).await {
        let size = list_len(&list);
        for i in 0..size {
            let path = format!("{}/#{}", hud.active_skills_path, i);
            let Ok(dump) = link.context_inspect_quiet(&b.dialog, Some(&path)).await else {
                continue;
            };
            if !has_fields(&dump) {
                continue;
            }
            let type_id = field_i32(&dump, &hud.skill_type_id);
            // ContextProperty<bool>: the value lives on the property's own dump.
            let sel_path = format!("{}/{}", path, hud.skill_selected);
            let selected = match link.context_inspect_quiet(&b.dialog, Some(&sel_path)).await {
                Ok(v) if has_fields(&v) => field_bool(&v, &hud.property_value),
                _ => false,
            };
            skills.push(HudSkill { type_id, selected });
        }
    }
    Ok(HudInput { open: true, waiting, auto, turns, skills, turn_limit_pause: false })
}

/// The game's own pause screen (SSOT `battle._pauseComment`): None when it
/// is not up, else whether it is the turn-cap warning the game raised itself.
/// An error only when the game did not answer.
async fn game_pause(link: &GameLink) -> LinkResult<Option<bool>> {
    let p = &surface().battle.pause;
    if !link.battle_pause_read().await? {
        return Ok(None);
    }
    let warning = link
        .context_inspect_present(&p.dialog, Some(&p.turns_left_warning))
        .await?
        .is_some_and(|v| field_bool(&v, &surface().battle.hud.property_value));
    Ok(Some(warning))
}

/// WRITE: presses Continue on the pause the game raised itself near its
/// turn cap — and on nothing else: the player's own pause stays theirs.
/// `Ok(false)` when that pause is not up.
pub async fn resume_turn_limit(link: &GameLink) -> LinkResult<bool> {
    if game_pause(link).await? != Some(true) {
        return Ok(false);
    }
    let p = &surface().battle.pause;
    link.context_call(&p.dialog, None, &p.resume, None).await?;
    Ok(true)
}

async fn read_auto(link: &GameLink) -> bool {
    let b = &surface().battle;
    match link.context_inspect_quiet(&b.dialog, Some(&b.hud.state_path)).await {
        Ok(v) if has_fields(&v) => field_bool(&v, &b.hud.is_auto_battle),
        _ => false,
    }
}

async fn read_turns(link: &GameLink) -> i64 {
    let b = &surface().battle;
    match link.context_inspect_quiet(&b.dialog, Some(&b.hud.turns_path)).await {
        Ok(v) if has_fields(&v) => field_i32(&v, &b.hud.current_turns),
        _ => 0,
    }
}

/// "An allied champ is waiting for manual input, and the game takes a command
/// NOW." The waiting flag alone is NOT that: it is the HUD's own word, which
/// drops when a cast goes the HUD's way (`cast_skill`) but stays up through
/// Auto's turn, and when the next turn is ours again (the next ally, or an
/// extra turn) it is back up before the animation ends (measured live,
/// Doom Tower). So it is read together with [`can_handle`], and
/// [`wait_taken`] reads the applied-command capture instead; this is that
/// wait's fallback, and the "a turn is resolving" check before a cast or a
/// flick.
async fn read_waiting(link: &GameLink) -> bool {
    let flag = &surface().battle.hud.waiting_for_input;
    link.battle_hud().await.is_some_and(|v| field_bool(&v, flag)) && can_handle(link).await
}

/// Whether the generator takes a command NOW — its own gate (SSOT
/// `battle.hud._generatorCanHandleComment`): false from the moment a command
/// is applied until its turn has played out (~0.5 s for an A1), and a command
/// sent in that window is dropped without a trace, while every other flag
/// reads "ready" straight through. False when it cannot be read — no
/// generator, no battle to drive.
async fn can_handle(link: &GameLink) -> bool {
    let b = &surface().battle;
    link.context_call_read(&b.dialog, Some(&b.hud.generator_path), &b.hud.generator_can_handle)
        .await
        .ok()
        .and_then(|v| v.get("returned")?.get("bool")?.as_bool())
        .unwrap_or(false)
}

/// Where the engine's applied-command capture stands before an action is
/// sent (SSOT `battle.events`, installed here if it is not yet) — what
/// [`wait_taken`] measures from. None: the capture cannot be read.
async fn applied_mark(link: &GameLink) -> Option<i64> {
    link.battle_events(true, i64::MAX).await.ok().filter(|l| l.hooked.is_some()).map(|l| l.next)
}

/// Whether the pending action is taken within `limit_ms` of wall time, read
/// every `poll_ms`: the battle on screen applied a command since `mark`
/// ([`applied_mark`]). The engine applies ours the moment it is requested
/// (live: within 4 ms, in Doom Tower and Live Arena alike), and
/// nothing else can be applied while the game waits for our input. Neither
/// the turn counter (it never moves in Live Arena) nor the waiting flag (back
/// up before the animation ends when the next turn is ours) can say this on
/// its own: a cast reported as not taken got a second command for the same
/// turn — the one-turn Auto flick — and Live Arena scores two commands for
/// one turn as leaving the battle. Without a mark, the HUD stopping to wait
/// is the fallback.
async fn wait_taken(link: &GameLink, mark: Option<i64>, limit_ms: u64, poll_ms: u64) -> bool {
    let start = std::time::Instant::now();
    let mut last = String::new();
    while start.elapsed() < Duration::from_millis(limit_ms) {
        sleep(Duration::from_millis(poll_ms)).await;
        let taken = match mark {
            Some(m) => match link.battle_events(false, m).await {
                Ok(l) => l.events.iter().any(|e| e.seq >= m),
                Err(e) => {
                    last = e.to_string();
                    false
                }
            },
            None => !read_waiting(link).await,
        };
        if taken {
            return true;
        }
    }
    // The one case worth a trace: a "not taken" sends the fallback flick.
    log::debug!("wait_taken: nothing applied in {limit_ms} ms (mark {mark:?}) {last}");
    false
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FlickReport {
    /// The pending allied action was taken (the HUD stopped waiting for input).
    pub acted: bool,
    pub turns_before: i64,
    pub turns_after: i64,
    /// Auto is OFF again (manual restored).
    pub manual_restored: bool,
    pub detail: String,
}

/// Waits for the battle HUD's STATE to carry the Auto flag, so the caller can
/// turn Auto off before the fight plays itself.
///
/// Waiting for the dialog alone is not enough, and the difference is not
/// theoretical: measured, the HUD answered a dump 150 ms after the
/// start while `IsAutoBattle` was not on the state object yet, so a read there
/// says "auto is off" about a fight that is already playing itself — and
/// Spider's Den Hard 6 then finished (3 turns, 11 s) before the toggle landed.
/// So this returns only once the flag is actually READABLE.
///
/// `Ok(false)` = the window closed without one appearing (the fight was over,
/// or never started); the caller should not assume a running battle.
pub async fn wait_for_hud(link: &GameLink, timeout: Duration) -> LinkResult<bool> {
    const POLL: Duration = Duration::from_millis(100);
    let b = &surface().battle;
    let deadline = std::time::Instant::now() + timeout;
    loop {
        if let Ok(v) = link.context_inspect_quiet(&b.dialog, Some(&b.hud.state_path)).await {
            if has_fields(&v) && crate::dump::field_bool(&v, &b.hud.is_auto_battle).is_some() {
                return Ok(true);
            }
        }
        if std::time::Instant::now() >= deadline {
            return Ok(false);
        }
        sleep(POLL).await;
    }
}

/// Sets the in-fight Auto flag to `want`, returning whether it had to be
/// changed. The one loop behind [`ensure_auto`] and [`ensure_manual`].
///
/// The in-battle Auto flag is a REMEMBERED client setting: it survives from the
/// previous fight regardless of the selection dialog's auto checkbox, so a
/// battle started with `auto_battle = false` can still come up on Auto.
///
/// Toggle, then VERIFY — and keep correcting while the fight is still up.
/// One toggle plus one corrective read was not enough in practice: every
/// read is a bridge round-trip, and with Auto on the fight is spending that
/// time playing itself (measured — a Spider's Den stage finished
/// inside the window more than once). Re-reading in a short loop costs
/// nothing when the first toggle worked, which is the common case.
async fn ensure_auto_flag(link: &GameLink, want: bool) -> LinkResult<bool> {
    let b = &surface().battle;
    if read_auto(link).await == want {
        return Ok(false);
    }
    const TRIES: usize = 4;
    for _ in 0..TRIES {
        link.context_call(&b.dialog, None, &b.hud.methods.change_mode, None).await?;
        sleep(Duration::from_millis(250)).await;
        if read_auto(link).await == want {
            return Ok(true);
        }
        // The HUD going away means the fight ended under us; nothing left to
        // set, and another toggle would land on whatever screen replaced it.
        if matches!(link.battle_hud_read().await, Ok(None)) {
            return Ok(true);
        }
    }
    // Every toggle ran and the flag is STILL wrong, with the HUD still up.
    // Saying "set it" here would be the exact silent failure this function
    // exists to end: a caller told the fight is manual then steps turns on a
    // fight that is playing itself, and the only symptom is a driver that
    // looks like it never ran.
    Err(rejected(UiMsg::new(if want {
        app_messages::AUTO_STAYED_OFF
    } else {
        app_messages::AUTO_STAYED_ON
    })))
}

/// Turns the in-fight Auto flag ON and verifies it, the way [`ensure_manual`]
/// turns it off. `Ok(false)` when it already was.
pub async fn ensure_auto(link: &GameLink) -> LinkResult<bool> {
    ensure_auto_flag(link, true).await
}

/// Forces the fight into MANUAL mode, returning whether Auto had to be turned
/// off. **Call once after a battle starts, before driving turns.**
///
/// Without this, [`flick_auto`] correctly refuses to act ("Auto already ON —
/// left untouched") and the whole fight auto-plays while the caller believes
/// it is stepping turn by turn.
pub async fn ensure_manual(link: &GameLink) -> LinkResult<bool> {
    ensure_auto_flag(link, false).await
}

/// How long Auto is left on at most before the flick turns it off again.
const FLICK_OFF_MS: u64 = 150;
/// How often the "waiting for input" flag is read while Auto is on.
const FLICK_POLL_MS: u64 = 30;
/// How long after OFF a flick still looks for its action to be taken.
const FLICK_TAKEN_MS: u64 = 1_000;

/// One-turn Auto flick: toggle Auto ON, toggle it OFF again almost at once,
/// then wait for the one action to register.
///
/// OFF is NOT held back until the turn counter moves: the counter is polled,
/// and a champion with a fast animation finished her turn and let the NEXT
/// allied turn start under Auto before a 250 ms poll saw the first one — a
/// "drive once" that drove twice. The action Auto
/// commits survives Auto going off a tenth of a second later (user
/// observation, same day), so OFF lands as soon as the action is applied, or
/// after [`FLICK_OFF_MS`] at the latest. Whether the action happened is the
/// applied-command capture ([`wait_taken`]), never the counter.
pub async fn flick_auto(link: &GameLink) -> LinkResult<FlickReport> {
    let b = &surface().battle;
    let toggle = &b.hud.methods.change_mode;

    if read_auto(link).await {
        // Already auto — someone enabled it in game. Leave it alone; flicking
        // would DISABLE auto mid-fight, the opposite of what the caller wants.
        let turns = read_turns(link).await;
        return Ok(FlickReport {
            acted: false,
            turns_before: turns,
            turns_after: turns,
            manual_restored: false,
            detail: "in-game Auto already ON — left untouched".into(),
        });
    }
    if !read_waiting(link).await {
        // A turn is already resolving (e.g. a cast we just committed, still
        // animating). Flicking here would both misreport that turn as ours
        // AND risk auto-playing the NEXT one. Do nothing.
        let turns = read_turns(link).await;
        return Ok(FlickReport {
            acted: false,
            turns_before: turns,
            turns_after: turns,
            manual_restored: true,
            detail: "a turn is already resolving — no flick needed".into(),
        });
    }
    let turns_before = read_turns(link).await;
    let mark = applied_mark(link).await;

    link.context_call(&b.dialog, None, toggle, None).await?;
    // Auto commits its action within ~100 ms of going on. OFF goes the
    // moment the action is applied, or at FLICK_OFF_MS at the latest —
    // never later.
    let mut taken = wait_taken(link, mark, FLICK_OFF_MS, FLICK_POLL_MS).await;
    link.context_call(&b.dialog, None, toggle, None).await?;
    // Applied just as OFF went.
    if !taken {
        taken = wait_taken(link, mark, FLICK_TAKEN_MS, FLICK_POLL_MS).await;
    }
    let turns_after = read_turns(link).await;
    sleep(Duration::from_millis(300)).await;
    let mut manual_restored = !read_auto(link).await;
    if !manual_restored {
        // The two toggles raced the engine — one corrective toggle.
        link.context_call(&b.dialog, None, toggle, None).await?;
        sleep(Duration::from_millis(300)).await;
        manual_restored = !read_auto(link).await;
    }
    Ok(FlickReport {
        acted: taken,
        turns_before,
        turns_after,
        manual_restored,
        detail: if taken {
            "acted".into()
        } else {
            format!("auto toggled but no action was taken within {FLICK_TAKEN_MS} ms")
        },
    })
}

/// The held name the target query keeps its answer under, for one read.
const ACCEPTABLE_HOLD: &str = "acceptableTargets";

/// How long a cast waits to be applied: a turn's animation can hold it back
/// for seconds (see `cast_skill`).
const CAST_WAIT_MS: u64 = 10_000;

/// The acting champion's skill as the battle sees it now.
pub struct SkillNow {
    /// The battle hero ids the game accepts as its target.
    pub targets: Vec<i64>,
    /// Turns until it can be used again; 0 = ready.
    pub cooldown: i64,
    /// The HUD's own word that it cannot be pressed now.
    pub blocked: bool,
    /// The bar item's `SkillData` path — what the cast selects.
    pub data_path: String,
}

/// The acting champion's skill `skill_type_id` now: the targets the game
/// itself accepts for it — `GetAcceptableTargets` on the battle mode (SSOT
/// `battle.hud.methods._acceptableTargetsComment`) — and its cooldown. None:
/// the skill is not among the acting champion's, or the game could not be
/// asked.
pub async fn skill_now(link: &GameLink, skill_type_id: i64) -> Option<SkillNow> {
    let b = &surface().battle;
    let hud = &b.hud;
    let list = link.context_inspect_quiet(&b.dialog, Some(&hud.active_skills_path)).await.ok()?;
    for i in 0..list_len(&list) {
        let item = format!("{}/#{i}", hud.active_skills_path);
        let skill = link.context_inspect_quiet(&b.dialog, Some(&item)).await.ok()?;
        if field_i32(&skill, &hud.skill_type_id) != skill_type_id {
            continue;
        }
        let data_path = format!("{item}/{}", hud.skill_data);
        let data = link.context_inspect_quiet(&b.dialog, Some(&data_path)).await.ok()?;
        let cooldown = field_i32(&data, &hud.skill_data_cooldown);
        let blocked = field_bool(&data, &hud.skill_data_blocked);
        let args = format!("dp:{}|{data_path}", b.dialog);
        let asked = link
            .context_call_args(
                &b.dialog,
                Some(&hud.mode_path),
                &hud.methods.acceptable_targets,
                &args,
                Some(ACCEPTABLE_HOLD),
            )
            .await;
        let read = match asked {
            Ok(_) => link.context_inspect_decoded(&format!("@held:{ACCEPTABLE_HOLD}"), None).await,
            Err(e) => Err(e),
        };
        let _ = link.held_drop(ACCEPTABLE_HOLD).await;
        let dict = read.ok()?;
        let entries = dict.get("dict")?.get("entries")?.as_array()?;
        let targets =
            entries.iter().filter_map(|e| e.get("key")?.get("m_value")?.as_i64()).collect();
        return Some(SkillNow { targets, cooldown, blocked, data_path });
    }
    None
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CastReport {
    /// The battle on screen applied the cast ([`wait_taken`]).
    pub acted: bool,
    /// The game does not take this skill on this target now, and nothing was
    /// sent: another move can still be cast this turn.
    pub refused: bool,
    pub turns_before: i64,
    pub turns_after: i64,
    pub detail: String,
}

/// Casts the acting champion's skill `skill_type_id` (kit slot `kit_index`,
/// for the report's wording) at the battle-instance id `target_hero_id` the
/// way the player's taps do (SSOT `battle.hud.methods._castComment`). Nothing
/// is sent for a skill the bar does not list, the game blocks, is on cooldown,
/// or a target the game does not accept — callers fall back to
/// [`flick_auto`] when `acted` is false, so a miss never strands the fight.
pub async fn cast_skill(
    link: &GameLink,
    kit_index: i64,
    skill_type_id: i64,
    target_hero_id: i64,
    target_label: &str,
) -> LinkResult<CastReport> {
    let b = &surface().battle;
    let hud = &b.hud;
    let turns_before = read_turns(link).await;
    let report = |acted: bool, detail: String, turns_after: i64| CastReport {
        acted,
        refused: false,
        turns_before,
        turns_after,
        detail,
    };

    let refuse =
        |detail: String| CastReport { refused: true, ..report(false, detail, turns_before) };

    if !read_waiting(link).await {
        return Ok(report(false, "not waiting for input — no cast attempted".into(), turns_before));
    }
    // The game's own word on the skill decides (Taunt, a blocked revive, a
    // hidden unit, a cooldown, …): a command it will not take is never sent.
    // A skill the bar does not list is not sent either: a secret skill the
    // game has not unlocked is absent from the bar while the engine would
    // still apply it (SSOT `battle.skill._isHiddenSecretSkillComment`), and
    // a bar that cannot be read is no licence to cast blind — the caller's
    // fallback plays that turn instead.
    let Some(now) = skill_now(link, skill_type_id).await else {
        let detail = format!(
            "A{} is not on the skill bar (hidden, or the bar could not be read) — no cast sent",
            kit_index + 1
        );
        return Ok(report(false, detail, turns_before));
    };
    if now.blocked {
        let detail = format!("the game blocks A{} now — no cast sent", kit_index + 1);
        return Ok(refuse(detail));
    }
    if now.cooldown > 0 {
        let detail = format!("A{} is on cooldown ({}) — no cast sent", kit_index + 1, now.cooldown);
        return Ok(refuse(detail));
    }
    if !now.targets.contains(&target_hero_id) {
        let detail = format!(
            "the game does not accept {target_label} for this skill (it takes {:?}) — no cast sent",
            now.targets
        );
        return Ok(refuse(detail));
    }

    // THE TWO TAPS (SSOT `battle.hud.methods._castComment`): the HUD's own
    // `TrySelectSkill(SkillData)` — its bool is the game taking the skill,
    // and a refusal sends nothing more — then the mode's
    // `TrySelectTarget(heroId)`, which IS the cast. Only this way does the
    // HUD do its bookkeeping (the bar empties, the waiting flag drops): the
    // generator's own build-and-request applied the same command but left
    // the bar drawn and the skill selected through the animation, and the
    // two ways mixed in one fight wedged it (live). Then wait for
    // the engine to APPLY it (`wait_taken`), the mark taken first. ONE send,
    // never a second: a command sent while the generator cannot take one
    // (`can_handle`, checked by `read_waiting` above) is dropped without a
    // trace, and a resend after a late one ended a battle in the game's
    // error box. So the wait is long, and only nothing at all in that time
    // hands the turn on.
    let mark = applied_mark(link).await;
    let taken = link
        .context_call_args(
            &b.dialog,
            None,
            &hud.methods.try_select_skill,
            &format!("dp:{}|{}", b.dialog, now.data_path),
            None,
        )
        .await?;
    if taken.get("returned").and_then(|v| v.as_bool()) != Some(true) {
        let detail = format!("the game did not take A{} — no cast sent", kit_index + 1);
        return Ok(refuse(detail));
    }
    link.context_call(
        &b.dialog,
        Some(&hud.mode_path),
        &hud.methods.try_select_target,
        Some(&target_hero_id.to_string()),
    )
    .await?;
    let acted = wait_taken(link, mark, CAST_WAIT_MS, 50).await;
    let turns_after = read_turns(link).await;
    let detail = if acted {
        format!("cast A{} at {target_label}", kit_index + 1)
    } else {
        format!("A{} at {target_label} was not applied within {CAST_WAIT_MS} ms", kit_index + 1)
    };
    Ok(report(acted, detail, turns_after))
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GiveUpReport {
    /// The battle HUD went away after the call — the fight actually ended.
    pub ended: bool,
    /// Why it did not: no HUD was up, or it stayed up. Absent when it ended.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub detail: Option<UiMsg>,
}

/// Gives the running fight up — `ClientBattleMode.GiveUp()`, the mode-level
/// half of the game's own retreat button. Ends the battle for the WHOLE team,
/// so it only ever runs off a plan skill priority the user authored (the tree's END).
///
/// Verified live (SSOT `battle._giveUpComment`): the bare call bypasses the
/// in-game confirm dialog. `ended` still reports whether the HUD went away:
/// staying up after the call means the game wants more than the bare invoke.
pub async fn give_up(link: &GameLink) -> LinkResult<GiveUpReport> {
    let b = &surface().battle;
    let hud = &b.hud;
    if link.battle_hud().await.is_none() {
        return Ok(GiveUpReport {
            ended: false,
            detail: Some(UiMsg::new(app_messages::GIVE_UP_NO_HUD)),
        });
    }
    link.context_call(&b.dialog, Some(&hud.mode_path), &hud.methods.give_up, None).await?;
    // The result screen replaces the HUD; give the scene a few seconds.
    const GIVE_UP_POLLS: u64 = 20;
    const GIVE_UP_POLL_MS: u64 = 300;
    let mut ended = false;
    for _ in 0..GIVE_UP_POLLS {
        sleep(Duration::from_millis(GIVE_UP_POLL_MS)).await;
        // Only a HUD that ANSWERED as gone ended the fight: a read the
        // frozen game never took is not a landed give-up.
        ended = matches!(link.battle_hud_read().await, Ok(None));
        if ended {
            break;
        }
    }
    Ok(GiveUpReport {
        ended,
        detail: (!ended).then(|| {
            UiMsg::new(app_messages::GIVE_UP_STILL_UP)
                .with("seconds", GIVE_UP_POLLS * GIVE_UP_POLL_MS / 1000)
        }),
    })
}
