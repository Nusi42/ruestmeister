//! The champion picker, whichever mode it belongs to.
//!
//! Every fight mode has its own `*HeroesSelectionDialog`, but they share one
//! shape: `StartBattle(Int32[])` takes the squad by hero INSTANCE id and
//! `SelectedHeroIds()` reads the picks back. That is what lets a caller act on
//! "the fight the user already opened" — probe the dialogs, use the one that
//! answers, and never navigate.
//!
//! Why the id array rather than the picker's cursor commands
//! (`autopilot::dungeon::fill_squad`): the cursor takes whatever it lands on,
//! so it can fill a squad but cannot field a CHOSEN team.
//!
//! The two checkboxes are the game's own and behave differently:
//! - **auto battle** ("Start on Auto") — `Set(bool)`, directly drivable.
//! - **quick battle** — resolves instantly with no battle scene, so the recorder
//!   is impossible while it is on. Its `Set` wants a `UserReadGuard`, which IS
//!   constructible (the bridge's `new:` arg spec); the
//!   toggle-and-read-back below predates that and still works, so it stands
//!   until something needs the setter itself.
//!
//! All dialog/method names come from the SSOT (`heroesSelection.*`).

use crate::dump::as_bool;
use appconfig::{app_messages, UiMsg};
use gamelink::surface::surface;
use gamelink::{BatchOp, GameLink, LinkError, LinkResult};
use serde_json::Value;
use std::time::Duration;
use tokio::time::sleep;

fn rejected(m: UiMsg) -> LinkError {
    crate::refused("heroesSelection", m)
}

/// Every picker we know, for probing and for error messages.
pub fn known_dialogs() -> Vec<&'static str> {
    let mut names: Vec<&'static str> =
        surface().heroes_selection.dialogs.values().map(String::as_str).collect();
    // HashMap order is arbitrary; a stable list keeps messages reproducible.
    names.sort_unstable();
    names
}

/// The picker currently on screen, if any — by the SHAPE of its name, from
/// the game's own open-view list, so a mode nobody captured (Grim Forest,
/// Cursed City, Siege) is found the same as a listed one. One bridge hop,
/// where probing the list was one per name per poll.
pub async fn open_dialog(link: &GameLink) -> Option<String> {
    let suffixes = &surface().heroes_selection.dialog_suffixes;
    link.views()
        .await
        .ok()?
        .into_iter()
        .map(|v| v.name)
        .find(|n| suffixes.iter().any(|s| n.ends_with(s.as_str())))
}

/// WRITE (the picker only) — loads the game's saved teams `ids` onto the
/// open picker the game's way, so their skill instructions come along; a
/// start with the same champions keeps them ([`settle_saved_teams`]).
/// Answers the squad the picker then holds.
pub async fn select_presets(link: &GameLink, dialog: &str, ids: &[i64]) -> LinkResult<Vec<i64>> {
    let s = &surface().arena.saved_teams;
    link.context_call_ints(dialog, None, &s.select, ids, None).await?;
    sleep(TOGGLE_SETTLE).await;
    selected_ids(link, dialog).await
}

/// The ids the picker holds right now — the game's own view of the squad, and
/// the id space [`start_with`] expects.
pub async fn selected_ids(link: &GameLink, dialog: &str) -> LinkResult<Vec<i64>> {
    let hs = &surface().heroes_selection;
    // The fallback only on a miss: `.or(x.await)` sent it on EVERY read and
    // logged its failure each poll on a picker without that field. The
    // first read is quiet for the same reason: a picker without IT misses
    // on every poll too, and the fallback's own failure still warns.
    let dump = match link
        .context_inspect_quiet(dialog, Some(&surface().dungeon.picking.selected_ids_path))
        .await
    {
        Ok(d) => d,
        Err(_) => link.context_inspect(dialog, Some(&hs.selected_hero_ids)).await?,
    };
    Ok(crate::dump::int_values(&dump))
}

/// One row of the open picker's hero list, as the game reports it.
struct PickRow {
    index: usize,
    hero_id: i64,
    /// None when the row's state would not read. NEVER a guessed number: the
    /// row press is a toggle, so a champion already standing whose state was
    /// assumed "idle" would be pressed OUT of the squad she was wanted in.
    state: Option<i64>,
}

/// Every row the picker is showing, with the account hero id each carries.
///
/// The two ids are value-type FIELDS on the avatar, so they come out of a
/// DUMP of the avatar rather than a leaf path — the walker refuses to descend
/// into a primitive (SSOT `_pickingPathComment`).
async fn pick_rows(link: &GameLink, dialog: &str) -> LinkResult<Vec<PickRow>> {
    let p = &surface().heroes_selection.picking;
    // ONE hop for every row: each row's state and its avatar's id, lean. Two
    // reads per row took about 13 s on a full roster, twice per squad.
    let avatars = format!("{}/#*/{}", p.rows, p.row_avatar_path);
    let states = format!("{}/#*", p.rows);
    let fields = [p.row_hero_id_field.as_str(), p.row_state_field.as_str()];
    let op = BatchOp::inspect_many_fields(dialog, &[avatars, states.clone()], &fields);
    // A refused op or a missing reply is the link error the caller must see —
    // never "no rows", which would toggle nothing and pass as success.
    let reply = link.batch(std::slice::from_ref(&op)).await?.into_iter().next().unwrap_or_default();
    let got = gamelink::take_results(gamelink::reply(op.route, &reply)?);
    // A rows list that will not expand answers ONE error under the wildcard
    // as written; only an expanded-but-empty list means zero rows.
    if let Some(e) = got.get(&states).and_then(|v| v.get("error")).and_then(|e| e.as_str()) {
        return Err(gamelink::LinkError::Rejected {
            endpoint: op.route.to_owned(),
            message: e.to_owned(),
        });
    }
    let mut rows = Vec::new();
    for index in 0.. {
        let at = format!("{}/#{index}", p.rows);
        let Some(row) = got.get(&at) else { break };
        // A row that will not read is skipped, not fatal: the caller
        // verifies the squad against the game afterwards either way.
        let Some(hero_id) = got
            .get(&format!("{at}/{}", p.row_avatar_path))
            .and_then(|a| crate::dump::field_i32(a, &p.row_hero_id_field))
        else {
            continue;
        };
        let state = crate::dump::field_i32(row, &p.row_state_field);
        rows.push(PickRow { index, hero_id, state });
    }
    Ok(rows)
}

/// FIELDS A CHOSEN SQUAD in the picker the user already has open, WITHOUT
/// starting the fight.
///
/// This is `start_with`'s quiet half: the same id space, the same picker, but
/// the squad is assembled by toggling rows and then left standing for the
/// user to look at and start themselves. `StartBattle` cannot serve it — it
/// selects and starts in one call.
///
/// A WRITE into a live account, and the only one this module makes that the
/// user did not ask a fight for, so it changes nothing else: no switches are
/// touched, no navigation happens, and a picker that is not open is a refusal
/// rather than a search.
///
/// Two traps, both from the SSOT and both load-bearing:
///
///  - **A full squad reports every unpicked row as `disabled`**, so the order
///    is REMOVE-THEN-ADD: everything unwanted comes out before anything goes
///    in, or the adds land on dead rows and the squad silently keeps its old
///    members.
///  - **Editing a squad loaded from a Saved Team raises a modal**, and while
///    it is up the picker ignores every click. It is answered with Confirm
///    after the first edit (never the cross, which discards the edit and
///    leaves the box ready to reappear); the unlink is local to the picker
///    and the stored team is untouched.
///
/// Returns what the game says it holds afterwards — read back, never assumed,
/// because a locked row refuses a pick without failing the call.
pub async fn select_squad(link: &GameLink, dialog: &str, hero_ids: &[i64]) -> LinkResult<Vec<i64>> {
    if hero_ids.is_empty() {
        return Err(rejected(UiMsg::new(app_messages::NO_CHAMPIONS_TO_FIELD)));
    }
    let selected = Some(surface().heroes_selection.picking.states.selected);

    // OUT FIRST — everyone past the part of the squad that already stands in
    // the order asked (a pick fields the team in ITS
    // order, never merely into the empty slots around who was there). The
    // standing prefix stays put: toggling her off and on again is two writes
    // and one more chance for the modal.
    let standing: Vec<i64> =
        selected_ids(link, dialog).await?.into_iter().filter(|&id| id > 0).collect();
    let keep: std::collections::HashSet<i64> =
        standing.iter().zip(hero_ids).take_while(|(a, b)| a == b).map(|(a, _)| *a).collect();
    take_out(link, dialog, |id| !keep.contains(&id)).await?;

    // THEN IN, in the order asked: the picker fills slots in click order, so
    // this is what puts the squad on the board the way the team names it.
    // Re-read between the passes — every removal moved a row's state.
    let mut rows = pick_rows(link, dialog).await?;
    // A champion kept in a vault has NO ROW until that vault's box is ticked.
    // Passing her over is worst in Tag Team: its slots fill in click order, so
    // everyone behind her moved up into the team before theirs.
    let absent: Vec<i64> =
        hero_ids.iter().copied().filter(|id| !rows.iter().any(|r| r.hero_id == *id)).collect();
    if !absent.is_empty() {
        let (master, reserve) = vaults_of(&link.champions_rows(&absent).await?);
        if master || reserve {
            show_vaults(link, dialog, master, reserve).await?;
            sleep(TOGGLE_SETTLE).await;
            rows = pick_rows(link, dialog).await?;
        }
    }
    for id in hero_ids {
        let Some(row) = rows.iter().find(|r| r.hero_id == *id) else {
            // Not on the picker at all: a champion this mode locks out, or
            // one sold since the team was made. The read-back reports it.
            continue;
        };
        match row.state {
            s if s == selected => continue,
            // Unreadable: pressing blind could take her OUT. Left alone, and
            // the read-back below says whether she stands.
            None => {
                log::debug!("row {} would not say its state — not pressed", row.index);
                continue;
            }
            Some(_) => toggle_row(link, dialog, row, "go into").await,
        }
    }

    selected_ids(link, dialog).await
}

/// FIELDS A POOL: the first `size` of `ranked` — a
/// team in its own order — that the picker lets in, through [`select_squad`].
/// A champion whose row is missing or locked (a Cursed City stage's rule, a
/// Grim Forest draw, the Hydra's or a deck's own lock) is passed over, so a
/// team bigger than the field plays the best of it the fight takes. A row
/// whose state will not read is passed over too: it may not go in.
pub async fn select_pool(
    link: &GameLink,
    dialog: &str,
    ranked: &[i64],
    size: usize,
) -> LinkResult<Vec<i64>> {
    let take = pool_ids(link, dialog, ranked, size).await?;
    select_squad(link, dialog, &take).await
}

/// The first `size` of `ranked` the open picker lets in — [`select_pool`]'s
/// choice, read only; a start fields them itself.
pub async fn pool_ids(
    link: &GameLink,
    dialog: &str,
    ranked: &[i64],
    size: usize,
) -> LinkResult<Vec<i64>> {
    let states = &surface().heroes_selection.picking.states;
    let rows = pick_rows(link, dialog).await?;
    let open = |id: &i64| {
        rows.iter().any(|r| {
            r.hero_id == *id && (r.state == Some(states.idle) || r.state == Some(states.selected))
        })
    };
    Ok(ranked.iter().filter(|id| open(id)).copied().take(size).collect())
}

/// Takes every champion out of the open picker's squad, row by row — for a
/// picker with no empty-all call of its own (Classic arena), so the next
/// picks land in click order and the leader stands first. A write, like
/// [`select_squad`], which reads the squad back afterwards.
pub async fn clear_squad(link: &GameLink, dialog: &str) -> LinkResult<()> {
    take_out(link, dialog, |_| true).await
}

/// Toggles OFF every selected row whose champion `out` names.
async fn take_out(link: &GameLink, dialog: &str, out: impl Fn(i64) -> bool) -> LinkResult<()> {
    let selected = Some(surface().heroes_selection.picking.states.selected);
    for row in pick_rows(link, dialog).await? {
        if row.state == selected && out(row.hero_id) {
            toggle_row(link, dialog, &row, "come out of").await;
        }
    }
    Ok(())
}

/// Which vaults these `/champions` rows are kept in: (the Vault, the reserve).
fn vaults_of(rows: &[serde_json::Value]) -> (bool, bool) {
    let any = |key: &str| {
        rows.iter().any(|r| r.get(key).and_then(serde_json::Value::as_bool).unwrap_or(false))
    };
    (any("inStorage"), any("inReserve"))
}

/// Ticks the picker's Vault and/or reserve include box, so a champion kept
/// there is on the picker the way the team means her
/// (a champion in a vault is still the team's). Only ever turns a box ON; one
/// already on is left alone.
///
/// Through the filter's own snapshot (SSOT `_vaultFilterComment`): read it,
/// tick the bools, hand it back through the typed `Set`.
pub async fn show_vaults(
    link: &GameLink,
    dialog: &str,
    master: bool,
    reserve: bool,
) -> LinkResult<()> {
    if !master && !reserve {
        return Ok(());
    }
    const HOLD: &str = "rm.pickerFilter";
    let f = &surface().heroes_selection.vault_filter;
    let ticks: Vec<String> =
        [(master, &f.include_master_vault), (reserve, &f.include_reserve_vault)]
            .into_iter()
            .filter(|(on, _)| *on)
            .map(|(_, field)| format!("{field}=b:true"))
            .collect();
    // One hop: read, tick, hand back. A hold that came back empty reads as
    // an error through `reply`, which a plain request would let pass.
    let ops = [
        BatchOp::context_call_hold(dialog, &f.path, &f.selection_state, HOLD),
        BatchOp::call_held(HOLD, None, None, None, Some(&ticks.join(";"))),
        BatchOp::context_call_args(dialog, &f.path, &f.set, &format!("dp:@held:{HOLD}")),
    ];
    let done = link.batch(&ops).await;
    // Released either way — a held object stays rooted until dropped.
    let _ = link.held_drop(HOLD).await;
    for (op, r) in ops.iter().zip(done?) {
        gamelink::reply(op.route, &r)?;
    }
    Ok(())
}

/// One press on a picker row, then the Saved-Team modal it may have raised.
async fn toggle_row(link: &GameLink, dialog: &str, row: &PickRow, verb: &str) {
    let p = &surface().heroes_selection.picking;
    let at = format!("{}/#{}", p.rows, row.index);
    if let Err(e) = link.context_call(dialog, Some(&at), &p.row_toggle, None).await {
        log::debug!("a champion would not {verb} the squad ({e})");
    }
    clear_saved_team_warning(link).await;
}

/// Answers the Saved-Team modal, which BLOCKS every pick while it is up — the
/// ONE copy, for the aimed picks here and the cursor walk in `dungeon.rs`.
///
/// AFTER A BEAT (`TOGGLE_SETTLE`): the box arrives a frame or more behind the
/// press that raised it, and `answer_if_open` looks exactly once. Asked at
/// once it saw no box, the next press landed under the modal and was ignored,
/// and the squad came back a champion short with nothing to say why.
///
/// Confirm, never the cross: dismissing throws the edit away and leaves the
/// box ready to appear again, which reads from the outside as a picker that
/// quietly ignores everything. Confirming unlinks the squad from its Saved
/// Team for this picker session only — the saved team itself is untouched —
/// and no later edit in the same session raises the box again.
///
/// Best effort by design: a box that is not this one, or a press that fails,
/// must not abort a run the player asked for. It is logged and the caller's
/// own read-back decides.
pub(crate) async fn clear_saved_team_warning(link: &GameLink) {
    sleep(TOGGLE_SETTLE).await;
    match crate::message_box::answer_if_open(link, crate::message_box::Answer::Confirm).await {
        Ok(Some(label)) => log::debug!("saved-team warning answered with \"{label}\""),
        Ok(None) => {}
        Err(e) => {
            log::warn!("a message box is open and was not answered ({e}) — picks are being dropped")
        }
    }
}

/// HOW A TEAM FIGHTS — the game's own picker boxes, each set to what the
/// team says (the switches replace the old two-way
/// full/half run mode, which had drifted to "the boxes were ticked").
///
/// | switch | the game's box | what it costs |
/// |--------|----------------|---------------|
/// | `quick` | Quick Battle | resolves instantly, no scene, nothing to record |
/// | `auto` | Start on Auto + the in-fight Auto flag | the game picks every move; the plan is not used |
/// | `climb` | Auto-climb | after a win the next stage starts by itself |
/// | `background` | (no box found yet — SSOT `_switchesComment`) | drawn as "coming later" |
/// | `super_raid` | Super Raids (`MultiRun`, SSOT `_superRaidComment`) | one fight at double cost for double loot |
///
/// Mirrors the TS `FightSwitches` (`src/plans.ts`); the wire spelling is
/// camelCase on both sides.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FightSwitches {
    pub quick: bool,
    pub auto: bool,
    pub climb: bool,
    pub background: bool,
    pub super_raid: bool,
}

/// Sets every play-itself box on the open picker to what the team says.
///
/// Walked before ANY driven start (the boxes are never
/// left to whatever the last fight set). Each box is READ before it is
/// written, so a picker that does not carry one is skipped rather than
/// crashed at, and the setters are absolute, never toggles — a re-run cannot
/// flip a box back.
pub async fn apply_switches(link: &GameLink, dialog: &str, sw: FightSwitches) {
    let hs = &surface().heroes_selection;

    // Quick battle FIRST: it decides whether a battle scene exists at all, so
    // getting it wrong silently ruins a fight we meant to watch. It has no
    // drivable setter here (its Set wants a UserReadGuard, constructible via the
    // bridge's `new:` spec but not wired through this path), hence toggle-and-verify.
    let want_quick = sw.quick;
    match quick_battle_active(link, dialog).await {
        Some(active) if active != want_quick => {
            let _ = link
                .context_call(dialog, Some(&hs.quick_battle.path), &hs.quick_battle.toggle, None)
                .await;
            if quick_battle_active(link, dialog).await == Some(!want_quick) {
                log::warn!(
                    "quick battle would not toggle {} — the fight may not match the run mode",
                    if want_quick { "on" } else { "off" }
                );
            }
        }
        Some(_) => {}
        None => log::debug!("{dialog} exposes no quick-battle checkbox"),
    }

    // Super Raids: the same toggle-and-verify (`set_super_raid`). Skipped
    // where the picker has no such box (arena, bosses, the Doom Tower).
    set_super_raid(link, dialog, &hs.super_raid, sw.super_raid).await;

    let word = |on: bool| if on { "true" } else { "false" };
    if let Err(e) = link
        .context_call(dialog, Some(&hs.auto_battle.path), &hs.auto_battle.set, Some(word(sw.auto)))
        .await
    {
        log::debug!("{dialog} auto-battle checkbox not set ({e})");
    }

    // The boxes whose SHAPE differs from the two above — auto-climb, and the
    // pickers that spell the same box with SetSelected. Each is skipped when
    // this picker does not carry it, which is the normal case: measured,
    // the Spider's Den picker has auto-climb ONLY and no
    // auto-battle box at all, while Hydra has auto-battle and quick-battle.
    for box_ in &hs.unattended {
        if link.context_call_read_quiet(dialog, Some(&box_.path), &box_.read).await.is_err() {
            continue;
        }
        // The box's ROLE says which switch it is; a box with none is cleared.
        // Auto-climb is hidden in the app for now and
        // always cleared — `sw.climb` is never on, and this is the backstop.
        let want = match box_.role.as_str() {
            "auto" => sw.auto,
            _ => false,
        };
        if let Err(e) =
            link.context_call(dialog, Some(&box_.path), &box_.set, Some(word(want))).await
        {
            log::debug!("{dialog} {} not set ({e})", box_.path);
        }
    }
}

/// How long a pressed box is given to show its new state before it is read
/// back — the picker's contexts refresh on their own queue.
const TOGGLE_SETTLE: Duration = Duration::from_millis(400);

/// A zero-arg bool read's answer. A one-byte C# bool arrives inside the
/// walker's wider hint, or as `{"bool": …}` from a property getter.
pub(crate) fn returned_bool(dump: &Value) -> Option<bool> {
    let r = dump.get("returned")?;
    r.as_i64()
        .or_else(|| r.as_bool().map(i64::from))
        .or_else(|| r.get("bool").and_then(Value::as_bool).map(i64::from))
        .map(as_bool)
}

/// One box's state — `None` when this picker has no such box.
///
/// Quiet: every picker lacks some of the boxes (SSOT
/// `heroesSelection._unattendedComment`), so a miss is the normal answer,
/// and the Battle screen reads them all on every poll (`read_switches`) —
/// a warn per miss filled the user's log with ~1000 lines a session.
async fn box_active(link: &GameLink, dialog: &str, path: &str, read: &str) -> Option<bool> {
    let dump = link.context_call_read_quiet(dialog, Some(path), read).await.ok()?;
    returned_bool(&dump)
}

/// Whether quick battle is on — `None` when this picker has no such checkbox.
async fn quick_battle_active(link: &GameLink, dialog: &str) -> Option<bool> {
    let qb = &surface().heroes_selection.quick_battle;
    box_active(link, dialog, &qb.path, &qb.read).await
}

/// Sets a Super Raids box (`sr`: a picker's, or the Multi-Battle settings')
/// to `on`: toggle-and-verify, gated on the game's own `CanToggle` — it
/// refuses on an unpassed stage or without the keys, and a refused toggle
/// is not worth a warning. Nothing happens where there is no such box.
pub(crate) async fn set_super_raid(
    link: &GameLink,
    dialog: &str,
    sr: &gamelink::surface::SuperRaidToggle,
    on: bool,
) {
    match super_raid_on(link, dialog, sr).await {
        Some(active) if active != on => {
            let can = link
                .context_call_read(dialog, Some(&sr.path), &sr.can_toggle)
                .await
                .ok()
                .and_then(|d| returned_bool(&d))
                .unwrap_or(false);
            if !can {
                log::debug!("{dialog} super raid cannot be toggled now");
                return;
            }
            let _ = link.context_call(dialog, Some(&sr.path), &sr.toggle, None).await;
            // The box is a refreshable context: its state follows the press a
            // beat later, and an immediate read still saw the old value
            // ("would not toggle off" logged three runs running).
            // One settle, then verify.
            sleep(TOGGLE_SETTLE).await;
            let now = super_raid_on(link, dialog, sr).await;
            let word = if on { "on" } else { "off" };
            if now == Some(!on) {
                log::warn!("super raid would not toggle {word} (still {now:?})");
            } else {
                log::info!("super raid toggled {word}");
            }
        }
        Some(_) => {}
        None => log::debug!("{dialog} exposes no super raid box"),
    }
}

/// Whether Super Raids is on — `None` when this picker has no such box.
/// The picker ROOT's multiplier field is the tick (above "none" = on);
/// nothing on the box's own context flips with it (SSOT `_superRaidComment`).
async fn super_raid_active(link: &GameLink, dialog: &str) -> Option<bool> {
    super_raid_on(link, dialog, &surface().heroes_selection.super_raid).await
}

/// [`super_raid_active`] for any Super Raids box `sr` on `dialog`.
async fn super_raid_on(
    link: &GameLink,
    dialog: &str,
    sr: &gamelink::surface::SuperRaidToggle,
) -> Option<bool> {
    // The box exists only where its context does.
    link.context_inspect_quiet(dialog, Some(&sr.path)).await.ok()?;
    let dump = link.context_inspect(dialog, None).await.ok()?;
    let n = crate::dump::field_i32(&dump, &sr.multiplier_field)?;
    Some(n > sr.none_multiplier)
}

/// The picker's boxes AS THE GAME SHOWS THEM — what the Battle screen's
/// team-in-the-game starts from, so a press does not silently untick what
/// the user set by hand (Super Raids on in the game,
/// off in the app). A box this picker lacks reads as off; `background` has
/// no box to read.
pub async fn read_switches(link: &GameLink, dialog: &str) -> FightSwitches {
    let hs = &surface().heroes_selection;
    let mut sw = FightSwitches {
        quick: quick_battle_active(link, dialog).await.unwrap_or(false),
        super_raid: super_raid_active(link, dialog).await.unwrap_or(false),
        ..Default::default()
    };
    for box_ in &hs.unattended {
        let Some(on) = box_active(link, dialog, &box_.path, &box_.read).await else {
            continue;
        };
        match box_.role.as_str() {
            "auto" => sw.auto = on,
            "climb" => sw.climb = on,
            _ => {}
        }
    }
    sw
}

/// Starts the fight with a NAMED squad, and leaves it in MANUAL.
///
/// `hero_ids` are hero instance ids. The switches are applied first so the
/// picker's boxes are settled before the battle starts, and the in-fight Auto
/// flag is set to match once the HUD is up (see the tail).
///
/// It lives HERE rather than in each caller because that is what makes the
/// guarantee real: `dungeon::start_battle` had this tail and every other mode
/// did not, so a Faction Wars start cleared the boxes and then inherited
/// whatever Auto the last fight left — the failure is invisible, reading
/// exactly like a driver that never ran.
pub async fn start_with(
    link: &GameLink,
    dialog: &str,
    hero_ids: &[i64],
    sw: FightSwitches,
) -> LinkResult<()> {
    if hero_ids.is_empty() {
        return Err(rejected(UiMsg::new(app_messages::NO_CHAMPIONS_TO_FIELD)));
    }
    if surface().heroes_selection.dialogs.get("hydra").is_some_and(|d| d == dialog) {
        if let Some(why) = hydra_refusal(link, hero_ids).await {
            return Err(rejected(why));
        }
    }
    apply_switches(link, dialog, sw).await;
    let hero_ids = &settle_saved_teams(link, dialog, hero_ids, sw.auto || sw.quick).await[..];

    let hs = &surface().heroes_selection;
    // A QUICK battle starts from the picker's own button, the squad fielded
    // first — the game's own path, verified live at the Demon Lord (SSOT
    // `heroesSelection._startClickComment`).
    if sw.quick {
        let standing = select_squad(link, dialog, hero_ids).await?;
        log::info!(
            "quick start on {dialog}: asked {hero_ids:?}, standing {standing:?}, quick {:?}, auto {:?}",
            quick_battle_active(link, dialog).await,
            box_active(link, dialog, &hs.auto_battle.path, &hs.auto_battle.read).await,
        );
        link.context_call(dialog, None, &hs.start_click, None).await?;
        // A finished background run nobody looked at turns the press into
        // the game's "check the results first" overlay: seen, pressed again.
        if crate::background::see_results_after_start(link, 5).await {
            link.context_call(dialog, None, &hs.start_click, None).await?;
        }
        return Ok(());
    }
    link.context_call_ints(dialog, None, &hs.start_battle_with, hero_ids, None).await?;

    // NO BLIND SLEEP HERE. A fixed two-second wait used to sit between the
    // start and the manual switch, and on a short stage the fight was mostly
    // over by the time it elapsed: measured on Kaerok Castle 1 —
    // turn 1 at +47ms, turn 2 at +473ms, the whole fight 7s — so Auto played
    // it while we slept, and the switch arrived to an empty screen. The HUD
    // shows up in a few hundred milliseconds and `force_manual` polls at
    // 100ms, so waiting buys nothing and costs the fight.
    //
    // The pre-battle confirmation ("no champion with an Aura ability") is what
    // genuinely delays the HUD, so it is dismissed INSIDE the race rather than
    // ahead of it: whichever appears first is handled, and a start that raises
    // no overlay (the normal case) goes straight to the switch.
    if settle_start(link).await? {
        link.context_call_ints(dialog, None, &hs.start_battle_with, hero_ids, None).await?;
        settle_start(link).await?;
    }

    // THE IN-FIGHT AUTO FLAG IS SET TO WHAT THE TEAM SAYS. It is a separate,
    // REMEMBERED client setting that survives from the previous fight
    // whatever the picker's boxes said (SSOT `battle.hud._autoComment`), so
    // settling the boxes is never enough on its own: a team that wants the
    // game to play is put on Auto, and every other team is put on manual.
    if sw.auto {
        ensure_auto(link).await;
    } else {
        force_manual(link).await;
    }
    Ok(())
}

/// Every champion (hero instance id) who fought the Hydra this rotation, on
/// ANY difficulty — one list locks her on all of them (SSOT
/// `clanBoss._hydraUsedHeroesComment`). A read, no screen needed; None when
/// it will not read.
pub async fn hydra_used_heroes(link: &GameLink) -> Option<Vec<i64>> {
    let path = &surface().clan_boss.hydra_used_heroes;
    let mut used = Vec::new();
    for (difficulty, _) in link.inspect_entries(path).await.ok()? {
        let list = link.inspect_values(&format!("{path}.{difficulty}")).await.ok()?;
        used.extend(list.iter().filter_map(Value::as_i64));
    }
    Some(used)
}

/// Why the Hydra would refuse these champions (hero instance ids), or None
/// when it takes them. It takes each champion once per rotation, so a squad
/// holding one who fought there already is never sent. An unread list goes
/// ahead — the game refuses on its own. THE one rule: the start above and a
/// routine deciding to pass the key on both ask here.
pub async fn hydra_refusal(link: &GameLink, hero_ids: &[i64]) -> Option<UiMsg> {
    let used = hydra_used_heroes(link).await.unwrap_or_default();
    let count = hero_ids.iter().filter(|id| used.contains(id)).count();
    (count > 0).then(|| UiMsg::new(app_messages::HYDRA_CHAMPIONS_USED).with("count", count))
}

/// The game's Saved Teams the open picker holds (`selected`, SSOT
/// `arena.savedTeams._selectedComment`) — empty when it holds none, `None`
/// when that will not read.
pub async fn selected_presets(link: &GameLink, dialog: &str) -> Option<Vec<i64>> {
    let s = &surface().arena.saved_teams;
    let v = link.context_inspect_quiet(dialog, Some(&s.selected)).await.ok()?;
    Some(crate::dump::int_values(&v))
}

/// Settles the game's Saved Teams on the picker against the squad about to
/// start, and answers the ids to start with. The picker remembers the Saved
/// Team(s) last chosen for the mode (`selected`, e.g. Chimera keeping "Right
/// Side"), and `StartBattle(Int32[])` is checked against them IN ORDER: other
/// champions, or the same ones in another order, are refused with
/// `HeroesAiPreset_InvalidHeroIds`.
/// What is kept and what is taken off: [`saved_team_order`]. Local to the
/// picker; the Saved Teams themselves are untouched (SSOT
/// `arena.savedTeams._selectedComment`).
///
/// Best effort: a picker with nothing selected is the normal case. A team
/// that will not read keeps the selection — clearing on a failed read would
/// silently drop the arena's skill instructions, where keeping it costs at
/// worst a refusal the user sees.
async fn settle_saved_teams(
    link: &GameLink,
    dialog: &str,
    hero_ids: &[i64],
    game_plays: bool,
) -> Vec<i64> {
    let s = &surface().arena.saved_teams;
    let squad = hero_ids.to_vec();
    let Some(selected) = selected_presets(link, dialog).await else { return squad };
    if selected.is_empty() {
        return squad;
    }
    let teams = async {
        let items = link.inspect_items(&s.path).await?;
        let mut teams = Vec::new();
        // In the order SELECTED, not the list's: Tag Team's first is battle 1.
        for id in &selected {
            let at = |it: &serde_json::Map<String, Value>| {
                it.get(&s.id_field).and_then(Value::as_i64) == Some(*id)
            };
            if let Some(i) = items.iter().position(at) {
                let mut team = crate::arena::saved_team_heroes(link, i).await?;
                // The game leaves a team's empty slots out of its check.
                team.retain(|&hero| hero > 0);
                teams.push(team);
            }
        }
        LinkResult::Ok(teams)
    }
    .await;
    let teams = match teams {
        Ok(t) => t,
        Err(e) => {
            log::warn!("Saved Teams {selected:?} would not read ({e}) — left on the picker, the start may be refused");
            return squad;
        }
    };
    if let Some(order) = saved_team_order(&teams, hero_ids, game_plays) {
        if order != squad {
            log::info!(
                "Saved Teams {selected:?} kept: starting in their order {order:?}, not {squad:?}"
            );
        }
        return order;
    }
    match link.context_call_ints(dialog, None, &s.select, &[], None).await {
        Ok(_) => log::info!("Saved Teams {selected:?} taken off the picker ({teams:?} is not {squad:?})"),
        Err(e) => log::warn!("could not take Saved Teams {selected:?} off the picker ({e}) — the start may be refused"),
    }
    squad
}

/// The ids a start keeps the selected Saved Teams (`teams`) with, or None
/// when they must come off the picker.
///
/// The same champions in the same order keep them, and with them their skill
/// instructions. Where the GAME plays the battle those instructions are what
/// it plays by, so one Saved Team that differs only in the order BEHIND THE
/// LEADER is kept too, and the battle starts in its order. Another leader is
/// another aura, and a battle we play ourselves uses no instructions: there
/// the squad asked for wins.
fn saved_team_order(teams: &[Vec<i64>], squad: &[i64], game_plays: bool) -> Option<Vec<i64>> {
    if teams.concat() == squad {
        return Some(squad.to_vec());
    }
    let [team] = teams else { return None };
    let sorted = |ids: &[i64]| {
        let mut ids = ids.to_vec();
        ids.sort_unstable();
        ids
    };
    (game_plays && team.first() == squad.first() && sorted(team) == sorted(squad))
        .then(|| team.clone())
}

/// Clears the optional pre-battle confirmation, without delaying the fight.
///
/// Polls briefly for the overlay and returns the moment the battle HUD is up
/// instead — the overlay is the exception, and every millisecond spent here is
/// a millisecond Auto may be playing the fight.
///
/// The one other thing a start can raise is the game's ERROR box — the server
/// refusing the start (`Battle_ParallelInvalidRegion` after a given-up fight
/// of another boss, SSOT `clanBoss._giveUpComment`; or a team the stage will
/// not take, such as six champions on a stage that fields five). EVERY box
/// fails the start, because a box means the fight did not begin: the Re-log
/// one is answered first (never Support) and the client comes back at the
/// village, while any other is reported with its own words and left on screen
/// for the user to answer.
///
/// Failing here is what keeps a refused start from being waited out: a box
/// takes no input underneath it and every bridge call still answers `ok`, so
/// a caller that treats this as success goes on to wait the full HUD timeout
/// for a fight that will never start.
async fn settle_start(link: &GameLink) -> LinkResult<bool> {
    let d = &surface().dungeon;
    for _ in 0..OVERLAY_TRIES {
        // The HUD winning the race is the common case and means there was no
        // overlay to clear.
        if link.battle_hud().await.is_some() {
            return Ok(false);
        }
        if link.context_inspect_quiet(&d.confirm.no_aura, None).await.is_ok() {
            if let Err(e) =
                link.context_call(&d.confirm.no_aura, None, &d.confirm.continue_method, None).await
            {
                log::debug!("the pre-battle confirmation would not close ({e})");
            }
            return Ok(false);
        }
        // A finished background run nobody looked at: the game's "check the
        // results first" overlay instead of the battle. Seen; start again.
        if crate::background::see_results_after_start(link, 1).await {
            return Ok(true);
        }
        // A BOX AT ALL means the start did not take. Read it before deciding
        // what to do with it: the Re-log one is answered and recovers the
        // client, and every OTHER box is reported as-is.
        //
        // The `Err` used to be dropped here, which made "a box I cannot
        // answer" look exactly like "no box" — so a start the game had
        // already refused was reported as success, and the caller then waited
        // out the full HUD timeout for a fight that was never going to begin
        // (an oversized team left Stop dead ~16 s).
        // Detection is by the box's PRESENCE, which is language-independent;
        // only answering needs a label.
        if let Some(modal) = crate::message_box::open(link).await {
            // The game's own reason, kept before the box is answered away.
            log::warn!("start refused: {} {}", modal.title.trim(), modal.message.trim());
            return match crate::message_box::answer(link, crate::message_box::Answer::Relog).await {
                Ok(_) => Err(rejected(UiMsg::new(app_messages::START_REFUSED_RELOGGED))),
                // Left standing on purpose: this code does not know which of
                // its buttons is safe, and the cross is a real answer, not a
                // dismissal. The user reads the game's own words and presses.
                Err(_) => Err(rejected(
                    UiMsg::new(app_messages::START_REFUSED)
                        .with("title", modal.title.trim())
                        .with("text", modal.message.trim()),
                )),
            };
        }
        sleep(OVERLAY_POLL).await;
    }
    Ok(false)
}

/// Ten polls of [`OVERLAY_POLL`] — a second in total, which is longer than the
/// HUD has ever taken and far short of a fight.
const OVERLAY_TRIES: usize = 10;
const OVERLAY_POLL: Duration = Duration::from_millis(100);

/// How long a start is given to produce a battle HUD before we stop waiting.
const HUD_WAIT: Duration = Duration::from_secs(15);

/// Turns the in-fight Auto flag ON, the moment the HUD is up — the mirror of
/// [`force_manual`], for a team whose `auto` switch is set.
pub async fn ensure_auto(link: &GameLink) {
    match crate::battle_drive::wait_for_hud(link, HUD_WAIT).await {
        Ok(true) => {
            if let Err(e) = crate::battle_drive::ensure_auto(link).await {
                log::warn!("could not put the fight on auto: {e}");
            }
        }
        _ => log::debug!("no battle HUD after the start — nothing to set auto"),
    }
}

/// Turns the in-fight Auto flag OFF, the moment the HUD is up.
///
/// Best-effort by design: a start that produced no battle (quick battle, or a
/// squad the game refused) must not turn into an error from here. But a
/// refusal is NOT nothing — Auto staying on means the fight plays itself, so
/// it is warned about rather than dropped.
pub async fn force_manual(link: &GameLink) {
    match crate::battle_drive::wait_for_hud(link, HUD_WAIT).await {
        Ok(true) => {
            if let Err(e) = crate::battle_drive::ensure_manual(link).await {
                log::warn!("could not force the fight to manual: {e}");
            }
        }
        _ => log::debug!("no battle HUD after the start — nothing to set manual"),
    }
}

#[cfg(test)]
mod tests {
    use super::{saved_team_order, vaults_of};
    use serde_json::json;

    #[test]
    fn a_champion_off_the_picker_names_the_vault_she_is_kept_in() {
        let active = json!({ "id": 1, "inStorage": false, "inReserve": false });
        let vault = json!({ "id": 2, "inStorage": true, "inReserve": false });
        let reserve = json!({ "id": 3, "inStorage": false, "inReserve": true });
        assert_eq!(vaults_of(&[active.clone(), vault.clone()]), (true, false));
        assert_eq!(vaults_of(&[vault, reserve]), (true, true));
        // Locked out by the place, or sold since: no box brings her back.
        assert_eq!(vaults_of(&[active]), (false, false));
        assert_eq!(vaults_of(&[]), (false, false));
    }

    #[test]
    fn a_saved_team_is_kept_only_in_an_order_the_game_takes() {
        let team = vec![vec![1, 2, 5, 3, 4]];
        // The same order stays, whoever plays.
        assert_eq!(saved_team_order(&team, &[1, 2, 5, 3, 4], false), Some(team[0].clone()));
        // Another order behind the leader: the game's battle takes the Saved
        // Team's, ours takes the Saved Team off.
        assert_eq!(saved_team_order(&team, &[1, 2, 3, 4, 5], true), Some(team[0].clone()));
        assert_eq!(saved_team_order(&team, &[1, 2, 3, 4, 5], false), None);
        // Another leader, or other champions.
        assert_eq!(saved_team_order(&team, &[2, 1, 5, 3, 4], true), None);
        assert_eq!(saved_team_order(&team, &[1, 2, 5, 3, 6], true), None);
        // Tag Team: the battles in the order selected, never reordered.
        let three = vec![vec![7, 8], vec![1, 2], vec![3, 4]];
        assert_eq!(
            saved_team_order(&three, &[7, 8, 1, 2, 3, 4], true),
            Some(vec![7, 8, 1, 2, 3, 4])
        );
        assert_eq!(saved_team_order(&three, &[1, 2, 7, 8, 3, 4], true), None);
    }
}
