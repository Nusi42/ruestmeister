//! A SHADOW of the running fight: a second engine instance built from a clone
//! of the live Setup and replayed through the live record, so a candidate move
//! can be applied to IT and the engine's own results read — without touching
//! the fight (SSOT `battle._shadowComment`; the probe rig is
//! `scripts/battle-shadow.mjs`, this is the same recipe for the app).
//!
//! Every object the bridge keeps for us is held under a name (`Held`): the
//! set below. A cast drops them first and a caller drops them when done —
//! holding roots the il2cpp object, and a shadow must never outlive its use.
//! The one exception is the live base (`LiveBase`): a shadow of the running
//! fight kept between asks until anything else casts, the fight ends or an
//! ask fails.
//! The battle-event hook skips a held processor, so nothing here reaches the
//! recorder's ring.
//!
//! COST. Every bridge request is a hop onto the game's render thread, and a
//! hop waits for the next frame, so the shadow speaks in BATCHES
//! (`GameLink::batch`): a step — the AI's pick, the command, its apply, the
//! results tree, the board after it — is one hop, the move before's payloads
//! riding at its front (`Pipe`); the replay that builds a shadow runs
//! `REPLAY_CHUNK` commands per hop. The engine's own work is a few milliseconds a command; the waits
//! were the cost.

use crate::battle::{TrialView, TrialsAt};
use crate::battle_events::{self, BattleEvent};
use crate::dump::{field_bool, field_i32, field_i64, has_fields, list_len};
use gamelink::surface::surface;
use gamelink::{many_results, reply, take_results, BatchOp, GameLink, LinkError, LinkResult};
use serde::Serialize;
use serde_json::Value;
use std::sync::Arc;

const N_SETUP: &str = "rm-shadow-setup";
const N_PROC: &str = "rm-shadow";
const N_START: &str = "rm-shadow-start";
const N_CTX: &str = "rm-shadow-ctx";
const N_STATE: &str = "rm-shadow-state";
const N_CMD: &str = "rm-shadow-cmd";
const N_RES: &str = "rm-shadow-results";
const N_DM: &str = "rm-shadow-dm";
const N_GEN: &str = "rm-shadow-gen";
const N_ACT: &str = "rm-shadow-action";
const ALL: [&str; 10] =
    [N_SETUP, N_PROC, N_START, N_CTX, N_STATE, N_CMD, N_RES, N_DM, N_GEN, N_ACT];
/// A shadow's RECORD kept past the shadow itself ([`hold_fork`]): every
/// command it applied, so [`cast_from_fork`] builds it again at the point it
/// reached. Not in [`ALL`] — a cast drops the shadow, never the point it is
/// cast back to; [`drop_fork`] releases it.
const N_FORK: &str = "rm-shadow-fork";
/// The point a shadow is restored to without a replay ([`keep_point`]): its
/// state, statistics and record as they were, never played on — each
/// [`restore`] plays on fresh copies of them.
const N_SNAP_STATE: &str = "rm-snap-state";
const N_SNAP_STATS: &str = "rm-snap-stats";
const N_SNAP_RECORD: &str = "rm-snap-record";
const N_LIVE_STATS: &str = "rm-shadow-stats";
const N_LIVE_RECORD: &str = "rm-shadow-record";
/// The live fight's setup kept past the fight ([`keep_setup`]): every copy
/// [`cast_kept`] builds starts from a clone of it, with no fight on screen.
/// Not in [`ALL`]: a cast never drops it. Held until the next
/// [`keep_setup`] replaces it or the game restarts.
const N_KEPT: &str = "rm-kept-setup";

/// Recorded commands replayed per hop while a shadow is built. The engine
/// takes ~5 ms a command, so this is ~20 ms of one frame. It was 16 (~80 ms),
/// and a long fight's replay then held the game near 12 fps for seconds
/// (Hydra at turn ~1000). Smaller chunks cost one
/// frame's wait per hop, which only a replay of a long record feels; a run's
/// guard asks on a try's first turn, where the record is short. A replay is
/// checked for being overtaken between chunks, so a stale ask stops within one.
const REPLAY_CHUNK: usize = 4;

/// The message a replay stops with when its caller no longer wants it
/// (`cast_while`) — a caller matches on it to say "overtaken", not "error".
pub const OVERTAKEN: &str = "the replay was overtaken";

/// What is kept about one game's shadow ([`GameLink::memory`]).
#[derive(Default)]
struct Kit {
    lock: Arc<tokio::sync::Mutex<()>>,
    live_base: std::sync::Mutex<Option<LiveBase>>,
}

/// ONE shadow at a time in a game: every user holds the same names, so an
/// estimate and a roll-out running together would drop each other's objects
/// mid-flight. Callers take this for the whole of their work.
pub fn lock(link: &GameLink) -> Arc<tokio::sync::Mutex<()>> {
    link.memory::<Kit>().lock.clone()
}

fn held(name: &str) -> String {
    format!("@held:{name}")
}
fn dp(root: &str, path: &str) -> String {
    format!("dp:{root}|{path}")
}
fn rejected(message: impl Into<String>) -> LinkError {
    LinkError::Rejected { endpoint: "shadow".into(), message: message.into() }
}

/// Releases every object the shadow holds, the live base with them — and the
/// live statistics and record a kept point held to copy them, which root the
/// fight's own objects (every point is restored into fresh ones). Safe to
/// call with nothing held.
pub async fn drop_all(link: &GameLink) {
    link.memory::<Kit>().live_base.lock().unwrap().take();
    let (state, stats, record) = point_names(LIVE_TAG);
    let mut names: Vec<&str> = ALL.to_vec();
    names.extend([state.as_str(), stats.as_str(), record.as_str(), N_LIVE_STATS, N_LIVE_RECORD]);
    drop_held(link, &names).await;
}

/// An ask that ended well lets go of the shadow: everything goes, except
/// while a live base is held — then the engine stays for the next ask
/// ([`cast_from_live_base`]). A FAILED ask calls [`drop_all`] instead.
pub async fn release(link: &GameLink) {
    if !live_base_held(link) {
        drop_all(link).await;
    }
}

/// The tag the live base's point is kept under ([`keep_live_base`]).
const LIVE_TAG: &str = "-live";

/// A shadow of the live fight kept between asks: the point it was cast to
/// is kept on the game's heap, and the engine it stands in stays held, so
/// the next ask restores that point and replays only the commands recorded
/// since, instead of the whole fight from its first turn (a live BEST asks
/// on every turn).
///
/// THE ONE SHADOW THAT OUTLIVES ITS ASK, and only while nothing else
/// touched the shadow: every cast drops it first, and so do the fight's end
/// and any failure — all through [`drop_all`], which is what keeps it
/// honest. Its fight is the recorder's, named by when it began.
#[derive(Debug, Clone, Copy)]
struct LiveBase {
    fight: u64,
    commands: usize,
    max_turns: i64,
}

/// Whether a live base is held: a closing session then leaves the engine
/// standing for the next ask ([`cast_from_live_base`]).
pub fn live_base_held(link: &GameLink) -> bool {
    link.memory::<Kit>().live_base.lock().unwrap().is_some()
}

/// Keeps where `shadow`, cast from the live record of the recorder's fight
/// `fight`, stands as the live base. An error leaves none kept: the next
/// ask casts afresh.
pub async fn keep_live_base(link: &GameLink, fight: u64, shadow: &Shadow) -> LinkResult<()> {
    link.memory::<Kit>().live_base.lock().unwrap().take();
    keep_point_as(link, LIVE_TAG).await?;
    *link.memory::<Kit>().live_base.lock().unwrap() =
        Some(LiveBase { fight, commands: shadow.replayed, max_turns: shadow.max_turns });
    Ok(())
}

/// The shadow at the live fight's point, from the live base: its point
/// restored, then only the commands recorded since replayed, and the base
/// moved up to here. None when no base is held for `fight`, or the live
/// record is shorter than the base — the caller casts afresh, which drops
/// the base. An error drops the shadow, base and all.
pub async fn cast_from_live_base(
    link: &GameLink,
    fight: u64,
    keep: &(dyn Fn() -> bool + Sync),
) -> LinkResult<Option<Shadow>> {
    let Some(base) = *link.memory::<Kit>().live_base.lock().unwrap() else { return Ok(None) };
    if base.fight != fight {
        return Ok(None);
    }
    let r = catch_up(link, fight, base, keep).await;
    if r.is_err() {
        drop_all(link).await;
    }
    r
}

async fn catch_up(
    link: &GameLink,
    fight: u64,
    base: LiveBase,
    keep: &(dyn Fn() -> bool + Sync),
) -> LinkResult<Option<Shadow>> {
    let root = surface().battle.dialog.clone();
    let commands = commands_path();
    let r = link.batch(&[BatchOp::inspect(&root, Some(&commands))]).await?;
    let recorded = list_len(&reply("/context-inspect", &r[0])?).max(0) as usize;
    if recorded < base.commands {
        return Ok(None);
    }
    restore_to(link, LIVE_TAG).await?;
    let shadow = Shadow { replayed: recorded, recorded, max_turns: base.max_turns };
    // Nothing new (an estimate's every aim, a BEST asked again): the base
    // already stands here, and a copy of the state costs up to ~90 ms. Only
    // a replay that played something is a line.
    if recorded > base.commands {
        log::debug!(
            "shadow: from the live base, {} new commands replayed",
            recorded - base.commands
        );
        replay_range(link, &root, &commands, base.commands, recorded, None, keep).await?;
        keep_live_base(link, fight, &shadow).await?;
    }
    Ok(Some(shadow))
}

/// A point a shadow reached, kept by [`hold_fork`]: its record and how many
/// of the record's commands make the point. The record is the shadow's own
/// LIST, and a move tried on the shadow afterwards is appended to it, so the
/// count is taken when the point is kept.
#[derive(Debug, Clone, Copy)]
pub struct Fork {
    pub commands: usize,
}

/// Keeps the shadow's record — the point it has reached, live commands and
/// the moves played on it since — so [`cast_from_fork`] can build the shadow
/// there again after a move was tried on it.
pub async fn hold_fork(link: &GameLink) -> LinkResult<Fork> {
    let r = &surface().battle.record;
    let replies = link
        .batch(&[
            BatchOp::call_held(N_PROC, Some(&r.record_getter), None, Some(N_FORK), None),
            BatchOp::inspect(&held(N_FORK), Some(&r.commands_field)),
        ])
        .await?;
    reply("/call-held", &replies[0])?;
    Ok(Fork { commands: list_len(&reply("/context-inspect", &replies[1])?).max(0) as usize })
}

/// Takes the shadow's context afresh from its processor, the board read
/// through it after: what a board that would not read says once the context
/// held at the build may no longer be the processor's own.
pub async fn rehold_context(link: &GameLink) -> LinkResult<ShadowBoard> {
    let sh = &surface().battle.shadow;
    let r = link
        .batch(&[BatchOp::call_held(N_PROC, Some(&sh.context_getter), None, Some(N_CTX), None)])
        .await?;
    reply("/call-held", &r[0])?;
    board(link).await
}

/// The engine's buffer pools are SHARED between a kept point and the
/// copies made of it, not copied (SSOT `battle.shadow.snapshot.pool`;
/// proved live: the same copy played either way came out identical).
/// `battle.copyFight`'s `sharePools: false` copies them again, to check.
pub static SHARE_POOLS: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);

/// The statistics' per-hit records shared between a kept point and its
/// copies instead of copied (SSOT `battle.shadow.snapshot.turnStatistics`):
/// a try files new ones into copied lists and, if the engine never edits an
/// old one, needs no copy of them. Copied until proved:
/// `battle.copyFight`'s `shareTurnStatistics: true` shares them, to check.
pub static SHARE_TURN_STATISTICS: std::sync::atomic::AtomicBool =
    std::sync::atomic::AtomicBool::new(false);

fn graph_clone(from: &str, hold: &str) -> BatchOp {
    let snap = &surface().battle.shadow.snapshot;
    let mut prefixes: Vec<&str> = snap.copy.iter().map(String::as_str).collect();
    if !SHARE_POOLS.load(std::sync::atomic::Ordering::Relaxed) {
        prefixes.push(&snap.pool);
    }
    let copy = prefixes.join(",");
    let mut shared: Vec<&str> = snap.share.iter().map(String::as_str).collect();
    if SHARE_TURN_STATISTICS.load(std::sync::atomic::Ordering::Relaxed) {
        shared.push(&snap.turn_statistics);
    }
    let share = shared.join(",");
    BatchOp::new(
        "/graph-clone",
        &[("from", from), ("hold", hold), ("copy", &copy), ("share", &share)],
    )
}

/// Keeps the point the shadow stands at for [`restore`]: deep copies of its
/// state, statistics and record (SSOT `battle.shadow._snapshotComment`),
/// made on the game's heap in milliseconds, where a replay of the record
/// costs ~7 ms a command. An error (a plugin without `/graph-clone`) leaves
/// the caller to cast from a fork instead.
pub async fn keep_point(link: &GameLink) -> LinkResult<()> {
    keep_point_as(link, "").await
}

/// [`keep_point`] under its own `tag`: several points kept at once, each
/// restored with [`restore_to`] and released with [`drop_point_as`] (a
/// session's marks, beside the point BEST's tries start from).
pub async fn keep_point_as(link: &GameLink, tag: &str) -> LinkResult<()> {
    let ops = keep_point_ops(tag);
    let r = link.batch(&ops.iter().map(|(op, _)| op.clone()).collect::<Vec<_>>()).await?;
    check_ops(&ops, &r)
}

/// Puts the shadow back where [`keep_point`] kept it: fresh copies of the kept
/// state, statistics and record go into its context and processor, so the
/// kept ones are never played on. One hop, no replay.
pub async fn restore(link: &GameLink) -> LinkResult<()> {
    restore_to(link, "").await
}

/// [`restore`] to the point kept under `tag` ([`keep_point_as`]).
pub async fn restore_to(link: &GameLink, tag: &str) -> LinkResult<()> {
    let ops = restore_ops(tag);
    let r = link.batch(&ops.iter().map(|(op, _)| op.clone()).collect::<Vec<_>>()).await?;
    check_ops(&ops, &r)
}

/// The ops of [`restore_to`], each with the label its reply is checked
/// under — for a restore that rides at the front of a move's own request
/// ([`Pipe::before`]).
pub fn restore_ops(tag: &str) -> Vec<(BatchOp, Option<&'static str>)> {
    let (state, stats, record) = point_names(tag);
    let b = &surface().battle;
    let sh = &b.shadow;
    let set_state = format!("{}={}", sh.context_state, dp(&held(N_STATE), ""));
    let set_stats = format!("{}={}", sh.statistics, dp(&held(N_LIVE_STATS), ""));
    let set_record = format!("{}={}", b.record.record_field, dp(&held(N_LIVE_RECORD), ""));
    vec![
        (graph_clone(&state, N_STATE), Some("/graph-clone")),
        (graph_clone(&stats, N_LIVE_STATS), Some("/graph-clone")),
        (graph_clone(&record, N_LIVE_RECORD), Some("/graph-clone")),
        (BatchOp::call_held(N_CTX, None, None, None, Some(&set_state)), Some("/call-held")),
        (BatchOp::call_held(N_CTX, None, None, None, Some(&set_stats)), Some("/call-held")),
        (BatchOp::call_held(N_PROC, None, None, None, Some(&set_record)), Some("/call-held")),
    ]
}

/// The ops of [`drop_point_as`]: their replies are not checked — one not
/// held is nothing.
pub fn drop_point_ops(tag: &str) -> Vec<(BatchOp, Option<&'static str>)> {
    let (state, stats, record) = point_names(tag);
    [state, stats, record]
        .iter()
        .map(|n| (BatchOp::new("/held", &[("drop", n.as_str())]), None))
        .collect()
}

/// Each reply of `ops` checked under its label; an unlabelled one is not.
fn check_ops(ops: &[(BatchOp, Option<&'static str>)], replies: &[Value]) -> LinkResult<()> {
    for ((_, label), r) in ops.iter().zip(replies) {
        if let Some(label) = label {
            reply(label, r)?;
        }
    }
    Ok(())
}

/// Releases what [`keep_point`] kept, and the live statistics and record
/// it held to copy them. Safe with none held.
pub async fn drop_point(link: &GameLink) {
    let (state, stats, record) = point_names("");
    drop_held(link, &[&state, &stats, &record, N_LIVE_STATS, N_LIVE_RECORD]).await;
}

/// Releases the point kept under `tag`. Safe with none held.
pub async fn drop_point_as(link: &GameLink, tag: &str) {
    let (state, stats, record) = point_names(tag);
    drop_held(link, &[&state, &stats, &record]).await;
}

/// Releases each of `names` from the bridge's held objects; one not held is
/// nothing.
async fn drop_held(link: &GameLink, names: &[&str]) {
    let ops: Vec<BatchOp> = names.iter().map(|n| BatchOp::new("/held", &[("drop", n)])).collect();
    let _ = link.batch(&ops).await;
}

/// The held names of the point kept under `tag`: state, statistics, record.
fn point_names(tag: &str) -> (String, String, String) {
    (
        format!("{N_SNAP_STATE}{tag}"),
        format!("{N_SNAP_STATS}{tag}"),
        format!("{N_SNAP_RECORD}{tag}"),
    )
}

/// Releases the record [`hold_fork`] kept. Safe with none held.
pub async fn drop_fork(link: &GameLink) {
    drop_held(link, &[N_FORK]).await;
}

/// One unit of the shadow's board, addressed relative to the held context.
#[derive(Debug, Clone, Serialize)]
pub struct ShadowUnit {
    pub id: i64,
    pub owner_id: i64,
    pub type_id: i64,
    pub is_player: bool,
    pub dead: bool,
    /// A Hydra head has eaten it (SSOT `battle.heroState.devouredFlag`).
    pub devoured: bool,
    /// Turns THIS unit has taken, by the engine's own count (SSOT
    /// `battle.hero.turnCount`) — counted as a turn STARTS, so the unit that
    /// is up already reads the turn it is about to play. It counts the turns
    /// the engine plays by itself too (a provoked unit's forced attack, a
    /// frozen unit's lost turn), which no command ever shows.
    pub turn_count: i64,
    /// `State/<team>/Heroes/#i` — the walker path under the held context.
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct ShadowBoard {
    pub turn: i64,
    pub finished: bool,
    /// The engine's winner once it finished the fight (SSOT
    /// `battle.state.finishWinner`): the winning side's owner id.
    pub winner: Option<i64>,
    pub active_id: i64,
    pub units: Vec<ShadowUnit>,
}

impl ShadowBoard {
    /// Whether the fight is over: the engine raises `finished` itself when
    /// a side is defeated (a boss floor: when the boss falls, its other
    /// units standing), but not at the turn cap, which the CLIENT sends —
    /// and a side having fallen ends it here too.
    pub fn over(&self) -> bool {
        self.finished || self.verdict().is_some()
    }

    pub fn active(&self) -> Option<&ShadowUnit> {
        self.units.iter().find(|u| u.id == self.active_id)
    }
    pub fn unit(&self, id: i64) -> Option<&ShadowUnit> {
        self.units.iter().find(|u| u.id == id)
    }
    /// A unit by side AND id — instance ids repeat across the two teams.
    /// Owner 0 means whichever side has it (a record older than the field).
    pub fn unit_of(&self, owner_id: i64, id: i64) -> Option<&ShadowUnit> {
        self.units.iter().find(|u| u.id == id && (owner_id == 0 || u.owner_id == owner_id))
    }
    /// Who won: the engine's own winner where it finished the fight, else
    /// which side has fallen entirely — `Some(true)` the enemy (won),
    /// `Some(false)` the player, `None` neither.
    pub fn verdict(&self) -> Option<bool> {
        if let Some(w) = self.winner.filter(|_| self.finished) {
            return Some(self.units.iter().any(|u| u.is_player && u.owner_id == w));
        }
        let alive = |player: bool| self.units.iter().any(|u| u.is_player == player && !u.dead);
        if !alive(false) {
            Some(true)
        } else if !alive(true) {
            Some(false)
        } else {
            None
        }
    }
}

/// A cast shadow: built, replayed through the first `replayed` of the live
/// record's `recorded` commands.
#[derive(Debug, Clone, Serialize)]
pub struct Shadow {
    pub replayed: usize,
    pub recorded: usize,
    /// The fight's own turn cap, off the setup — where a roll-out must stop,
    /// since the engine itself never does (the client sends the timeout).
    pub max_turns: i64,
}

/// One move applied to the shadow: the engine's answer (None when it
/// refused the command — an illegal target), the board it left, and the
/// Chimera trials as it holds them now (empty outside Chimera, or unasked).
pub struct Step {
    pub event: Option<BattleEvent>,
    pub board: ShadowBoard,
    pub trials: Vec<TrialView>,
}

/// The AI's objects, built once per shadow on the first move asked of it.
#[derive(Default)]
pub struct Ai {
    built: bool,
}

fn commands_path() -> String {
    let r = &surface().battle.record;
    format!("{}/{}/{}", r.processor_path, r.record_field, r.commands_field)
}

/// A setup kept past its fight: which team is the player's (the live
/// state's own mark, which a copy built later has nobody to read off) and
/// the fight's turn cap.
#[derive(Debug, Clone, Copy, Serialize)]
pub struct Kept {
    pub player_first: bool,
    pub max_turns: i64,
}

/// Keeps a clone of the live fight's setup in the bridge, so copies of the
/// fight can be built from turn 1 after it is closed
/// (a fight is started only to be copied, never played or accepted).
pub async fn keep_setup(link: &GameLink) -> LinkResult<Kept> {
    let b = &surface().battle;
    let sh = &b.shadow;
    let r = link
        .batch(&[
            BatchOp::context_call_hold(&b.dialog, &b.setup.path, &sh.setup_clone, N_KEPT),
            BatchOp::inspect(&b.dialog, Some(&b.state_path)),
            BatchOp::call_held(N_KEPT, Some(&sh.max_turns_getter), None, None, None),
        ])
        .await?;
    reply("/context-call", &r[0])?;
    let live = reply("/context-inspect", &r[1])?;
    Ok(Kept {
        player_first: field_bool(&live, &b.state.is_player_team_first).unwrap_or(true),
        max_turns: turn_cap(&r[2])?,
    })
}

/// Builds a copy of the kept fight at its start, on the fight's own dice:
/// a battle meets one set, so a copy on others would show a battle that
/// never comes. Drops any earlier shadow first.
/// Nothing is replayed.
pub async fn cast_kept(link: &GameLink, kept: Kept) -> LinkResult<Shadow> {
    let b = &surface().battle;
    let sh = &b.shadow;
    drop_all(link).await;
    let mut ops =
        vec![BatchOp::call_held(N_KEPT, Some(&sh.setup_clone), None, Some(N_SETUP), None)];
    let set = format!("{}=b:{}", b.state.is_player_team_first, kept.player_first);
    ops.extend(processor_ops());
    ops.push(BatchOp::call_held(N_STATE, None, None, None, Some(&set)));
    let built = async {
        for r in link.batch(&ops).await? {
            reply("/call-held", &r)?;
        }
        Ok(())
    };
    if let Err(e) = built.await {
        drop_all(link).await;
        return Err(e);
    }
    Ok(Shadow { replayed: 0, recorded: 0, max_turns: kept.max_turns })
}

/// The processor built on the setup held as `N_SETUP`, and its context and
/// state held.
fn processor_ops() -> [BatchOp; 3] {
    let b = &surface().battle;
    let sh = &b.shadow;
    let ctor = format!("{};new:{}();b:false", dp(&held(N_SETUP), ""), sh.journal_type);
    [
        BatchOp::call_new(
            &b.events.hook_type,
            Some(&ctor),
            Some(&sh.start_battle),
            None,
            Some(N_PROC),
            Some(N_START),
        ),
        BatchOp::call_held(N_PROC, Some(&sh.context_getter), None, Some(N_CTX), None),
        BatchOp::call_held(N_CTX, Some(&sh.state_getter), None, Some(N_STATE), None),
    ]
}

/// The setup's turn cap off its getter's reply — an error rather than a
/// guess: a Hydra caps at 1000, and a wrong cap plays turns the real fight
/// can never reach.
fn turn_cap(answer: &Value) -> LinkResult<i64> {
    let r = reply("/call-held", answer)?;
    let r = &r["returned"];
    r.as_i64()
        .or_else(|| r.get("int").and_then(|x| x.as_i64()))
        .ok_or_else(|| rejected("the shadow's setup did not answer its turn cap"))
}

/// Builds the shadow from a clone of the live Setup and replays the record
/// (all of it, or the first `upto` commands). Drops any earlier shadow first.
pub async fn cast(link: &GameLink, upto: Option<usize>) -> LinkResult<Shadow> {
    cast_while(link, upto, &|| true).await
}

/// [`cast`], stopping between replay chunks once `keep` says the caller no
/// longer wants it (a newer ask took over) — with [`OVERTAKEN`].
///
/// A shadow that fails PART WAY has already rooted some of its five held
/// objects — a whole second engine and its board — and a caller that gets an
/// error is exactly the caller who never asks again, so nothing would come
/// along to drop them. Every way out but the successful one releases them
/// here; the module's rule is that a shadow never outlives its use.
pub async fn cast_while(
    link: &GameLink,
    upto: Option<usize>,
    keep: &(dyn Fn() -> bool + Sync),
) -> LinkResult<Shadow> {
    cast_guarded(link, upto, keep, None).await
}

/// [`cast_while`] from the record [`hold_fork`] kept instead of the live one:
/// the shadow again, at the point it had reached.
pub async fn cast_from_fork(
    link: &GameLink,
    fork: Fork,
    keep: &(dyn Fn() -> bool + Sync),
) -> LinkResult<Shadow> {
    let r = &surface().battle.record;
    let from = Some((held(N_FORK), r.commands_field.clone()));
    cast_guarded(link, Some(fork.commands), keep, from).await
}

async fn cast_guarded(
    link: &GameLink,
    upto: Option<usize>,
    keep: &(dyn Fn() -> bool + Sync),
    from: Option<(String, String)>,
) -> LinkResult<Shadow> {
    match cast_while_inner(link, upto, keep, from).await {
        Ok(shadow) => Ok(shadow),
        Err(e) => {
            drop_all(link).await;
            Err(e)
        }
    }
}

/// `from` is the commands list to replay, as a root and a path: the live
/// record when absent.
async fn cast_while_inner(
    link: &GameLink,
    upto: Option<usize>,
    keep: &(dyn Fn() -> bool + Sync),
    from: Option<(String, String)>,
) -> LinkResult<Shadow> {
    let b = &surface().battle;
    let sh = &b.shadow;
    drop_all(link).await;
    let (root, commands) = from.unwrap_or_else(|| (b.dialog.clone(), commands_path()));
    let mut ops =
        vec![BatchOp::context_call_hold(&b.dialog, &b.setup.path, &sh.setup_clone, N_SETUP)];
    ops.extend(processor_ops());
    ops.extend([
        BatchOp::inspect(&b.dialog, Some(&b.state_path)),
        BatchOp::inspect(&root, Some(&commands)),
        BatchOp::call_held(N_SETUP, Some(&sh.max_turns_getter), None, None, None),
    ]);
    let built = link.batch(&ops).await?;
    for (i, route) in ["/context-call", "/call-new", "/call-held", "/call-held"].iter().enumerate()
    {
        reply(route, &built[i])?;
    }
    // The client marks which team is the player's on the live state; the
    // pure engine leaves it false and its AI then looks for brains on the
    // player's units (battle-engine.md "Shadow processor"). Mirror it.
    let live = reply("/context-inspect", &built[4])?;
    let first = field_bool(&live, &b.state.is_player_team_first).unwrap_or(true);
    let set = format!("{}=b:{first}", b.state.is_player_team_first);
    let recorded = list_len(&reply("/context-inspect", &built[5])?).max(0) as usize;
    // The fight's OWN cap, off the setup — asked like its six siblings, so a
    // getter that no longer binds is an error rather than a number. Guessing
    // here is expensive and invisible: a Hydra caps at 1000 and the old
    // fallback said 1500, so the roll-out would play 500 turns the real fight
    // can never reach and present them as the game's own answer.
    let max_turns = turn_cap(&built[6])?;
    let replayed = upto.map_or(recorded, |n| n.min(recorded));
    let mark = BatchOp::call_held(N_STATE, None, None, None, Some(&set));
    replay_range(link, &root, &commands, 0, replayed, Some(mark), keep).await?;
    Ok(Shadow { replayed, recorded, max_turns })
}

/// Replays the commands `from..to` of the list at `root`/`commands` into
/// the shadow's processor, `REPLAY_CHUNK` a hop; `lead` rides at the front
/// of the first hop, which is sent even with nothing to replay.
async fn replay_range(
    link: &GameLink,
    root: &str,
    commands: &str,
    from: usize,
    to: usize,
    mut lead: Option<BatchOp>,
    keep: &(dyn Fn() -> bool + Sync),
) -> LinkResult<()> {
    let e = &surface().battle.events;
    let mut done = from;
    while lead.is_some() || done < to {
        if !keep() {
            return Err(rejected(OVERTAKEN));
        }
        let mut ops = Vec::with_capacity(REPLAY_CHUNK + 1);
        ops.extend(lead.take());
        let end = (done + REPLAY_CHUNK).min(to);
        for i in done..end {
            let arg = dp(root, &format!("{commands}/#{i}"));
            ops.push(BatchOp::call_held(N_PROC, Some(&e.hook_method), Some(&arg), None, None));
        }
        for r in link.batch(&ops).await? {
            reply("/call-held", &r)?;
        }
        done = end;
    }
    Ok(())
}

/// The one request that reads the board: the state, who is up, and every
/// unit of both teams with its state flags.
fn board_op() -> BatchOp {
    let b = &surface().battle;
    let state = &b.shadow.context_state;
    let mut paths = vec![
        state.clone(),
        format!("{state}/{}", b.state.active_hero),
        format!("{state}/{}", b.state.finish_info),
    ];
    for team in &b.state.teams {
        let list = format!("{state}/{team}/{}", b.state.heroes_field);
        paths.push(format!("{list}/#*"));
        paths.push(format!("{list}/#*/{}", b.hero.hero_state));
    }
    BatchOp::inspect_many_fields(
        &held(N_CTX),
        &paths,
        &[
            &b.state.is_player_team_first,
            &b.state.current_turn,
            &b.state.battle_finished,
            &b.state.finish_winner,
            &b.hero.id,
            &b.hero.owner_id,
            &b.hero.type_id,
            &b.hero.turn_count,
            &b.hero_state.dead_flag,
            &b.hero_state.devoured_flag,
        ],
    )
}

fn parse_board(v: &Value) -> LinkResult<ShadowBoard> {
    let b = &surface().battle;
    let m = many_results(v);
    let state = &b.shadow.context_state;
    let st = m.get(state).filter(|d| has_fields(d)).ok_or_else(|| {
        // What the bridge said instead says why: a held object gone, a walk
        // the state refused.
        let said = m.get(state).map_or_else(|| v.to_string(), Value::to_string);
        rejected(format!("no shadow state ({})", said.chars().take(300).collect::<String>()))
    })?;
    let active_id = m
        .get(&format!("{state}/{}", b.state.active_hero))
        .filter(|d| has_fields(d))
        .and_then(|d| field_i32(d, &b.hero.id));
    let player_first = field_bool(st, &b.state.is_player_team_first).unwrap_or(true);
    let mut units = Vec::new();
    for (ti, team) in b.state.teams.iter().enumerate() {
        let list = format!("{state}/{team}/{}", b.state.heroes_field);
        // Every unit the list holds — the engine keeps the dead ones, and a
        // Hydra's regrown heads run a side past sixty (65 at turn 900 live;
        // a cap of 64 here hid the newest head and the roll-out
        // stopped when it was up). The wildcard answered them all.
        //
        // The list ends where the WILDCARD stopped answering; a slot it did
        // answer but could not walk (the walker's crash guard hands back an
        // error object rather than fields) is refused outright, never
        // skipped and never a stop. `verdict` reads "no enemy alive" off
        // this list, so a side that quietly lost a unit is a roll-out that
        // announces a win while that unit is still standing — the worst
        // answer this feature can give. Better no board than a wrong one.
        for i in 0..1024 {
            let path = format!("{list}/#{i}");
            // The list ends where the wildcard stopped ANSWERING.
            let Some(slot) = m.get(&path) else { break };
            // A slot it did answer but could not walk is refused outright.
            let h = has_fields(slot)
                .then_some(slot)
                .ok_or_else(|| rejected("the shadow's board did not read a unit"))?;
            let hs = m.get(&format!("{path}/{}", b.hero.hero_state));
            units.push(ShadowUnit {
                id: field_i32(h, &b.hero.id).unwrap_or(0),
                owner_id: field_i64(h, &b.hero.owner_id).unwrap_or(0),
                type_id: field_i32(h, &b.hero.type_id).unwrap_or(0),
                is_player: (ti == 0) == player_first,
                dead: hs.and_then(|s| field_bool(s, &b.hero_state.dead_flag)).unwrap_or(false),
                devoured: hs
                    .and_then(|s| field_bool(s, &b.hero_state.devoured_flag))
                    .unwrap_or(false),
                turn_count: field_i32(h, &b.hero.turn_count).unwrap_or(0),
                path,
            });
        }
    }
    Ok(ShadowBoard {
        turn: field_i32(st, &b.state.current_turn).unwrap_or(0),
        finished: field_bool(st, &b.state.battle_finished).unwrap_or(false),
        // Null until the fight is over: no fields, no winner.
        winner: m
            .get(&format!("{state}/{}", b.state.finish_info))
            .filter(|d| has_fields(d))
            .and_then(|d| field_i64(d, &b.state.finish_winner)),
        active_id: active_id.unwrap_or(-1),
        units,
    })
}

/// The shadow's board: every unit with its side and life, and who is up.
pub async fn board(link: &GameLink) -> LinkResult<ShadowBoard> {
    let r = link.batch(&[board_op()]).await?;
    parse_board(&r[0])
}

/// Where the shadow's trials are (`battle::find_trials`), to read them after
/// every move for the cost of one request. None outside Chimera.
pub async fn find_trials(link: &GameLink) -> Option<TrialsAt> {
    crate::battle::find_trials(link, &held(N_CTX), &surface().battle.shadow.context_state).await
}

/// The shadow's WHOLE board, as a live snapshot is read (`battle::read_at`):
/// what a plan decides a move of ours on, and where a unit the live board
/// never carried (the next wave's, a summon's) gets its face and kit from.
pub async fn snapshot(link: &GameLink) -> LinkResult<crate::battle::BattleSnapshot> {
    let state = &surface().battle.shadow.context_state;
    crate::battle::read_at(link, &held(N_CTX), state, false).await
}

/// [`snapshot`] with the pipe's pending move read at the front of the same
/// request: the board a plan decides on and the move before it, one hop.
/// The move's event is then the pipe's to [`Pipe::take`].
pub async fn snapshot_piped(
    link: &GameLink,
    pipe: &mut Pipe,
    slim: bool,
) -> LinkResult<crate::battle::BattleSnapshot> {
    let state = &surface().battle.shadow.context_state;
    let (snap, lead) =
        crate::battle::read_at_with(link, &held(N_CTX), state, false, slim, pipe.lead_ops())
            .await?;
    pipe.settle(lead)?;
    Ok(snap)
}

/// The shadow's trials off a location `find_trials` gave.
pub async fn read_trial_entries(link: &GameLink, at: &TrialsAt) -> Vec<TrialView> {
    crate::battle::read_trial_entries(link, &held(N_CTX), at).await
}

/// A move applied whose event is not assembled yet: the result tree it
/// answered, its payloads still to be read.
struct Pending {
    wave: battle_events::ResultsWave,
    now: i64,
}

/// ONE REQUEST A MOVE. A move's payloads (its damage, heals, effects) are
/// picked out of its result tree, so reading them took a second request
/// after the apply, and that request was mostly a wait for the next frame
/// (Doom Tower 89: ~4 of a move's ~13 ms). A pipe carries the
/// tree on to the next move instead, whose request reads those payloads
/// FIRST, before its own command goes in, so nothing the engine does next
/// can touch them. A move's event therefore comes out one move late
/// (`take`), and `flush` reads the last one.
#[derive(Default)]
pub struct Pipe {
    pending: Option<Pending>,
    ready: Option<BattleEvent>,
    /// Ops for the very front of the next request, each with the label its
    /// reply is checked under — a restore and the drops it makes, riding
    /// with the move they are for instead of a request of their own.
    before: Vec<(BatchOp, Option<&'static str>)>,
    /// The `before` ops the last request sent, to check their replies.
    sent: Vec<(BatchOp, Option<&'static str>)>,
}

impl Pipe {
    /// The event of the move before the last, once a request read it.
    pub fn take(&mut self) -> Option<BattleEvent> {
        self.ready.take()
    }

    /// Reads the last move's payloads and hands its event over: one
    /// request, or none when nothing waits.
    pub async fn flush(&mut self, link: &GameLink) -> LinkResult<Option<BattleEvent>> {
        let ops = self.lead_ops();
        let replies = if ops.is_empty() { Vec::new() } else { link.batch(&ops).await? };
        self.settle(replies)?;
        Ok(self.ready.take())
    }

    /// Puts `ops` at the front of the next request (`before`).
    pub fn before(&mut self, ops: Vec<(BatchOp, Option<&'static str>)>) {
        self.before.extend(ops);
    }

    /// The request's leading ops: what waits in `before`, then the pending
    /// move's payloads, if it has any worth reading.
    fn lead_ops(&mut self) -> Vec<BatchOp> {
        self.sent = std::mem::take(&mut self.before);
        let mut ops: Vec<BatchOp> = self.sent.iter().map(|(op, _)| op.clone()).collect();
        ops.extend(
            self.pending.as_ref().and_then(|p| battle_events::payload_op(&held(N_RES), &p.wave)),
        );
        ops
    }

    /// Checks the `before` replies and assembles the pending move off the
    /// rest of `replies`, the answers to `lead_ops`.
    fn settle(&mut self, mut replies: Vec<Value>) -> LinkResult<()> {
        let sent = std::mem::take(&mut self.sent);
        let rest = replies.split_off(sent.len().min(replies.len()));
        check_ops(&sent, &replies)?;
        let mut replies = rest;
        if let Some(p) = self.pending.take() {
            let payloads =
                replies.first_mut().map(|r| take_results(std::mem::take(r))).unwrap_or_default();
            // No board on the event: the candidate's numbers are in its
            // hits, effects and stamina moves, and the board wave is what
            // made a read slow.
            self.ready = battle_events::assemble(&p.wave, &payloads, 0, p.now);
        }
        Ok(())
    }
}

/// A move applied through a [`Pipe`]: the board and trials it left, and
/// whether the engine took it at all (`false`: it answered nothing, an
/// illegal target or a unit that cannot act, and the board is as it was).
pub struct Moved {
    pub took: bool,
    pub board: ShadowBoard,
    pub trials: Vec<TrialView>,
    /// The move swapped the processor's context (see [`apply_piped`]): the
    /// AI's objects stood on the old one, and a caller builds them afresh.
    pub reheld: bool,
}

/// Applies the command held as `N_CMD` in ONE request: the pipe's pending
/// payloads first, then `lead` (the command's own construction, the AI's
/// pick), the apply, the results tree, the board and the trials. `check`
/// reads the lead's replies before anything else is believed, which is how
/// a caller that ASSUMED something about the shadow (a skill's place)
/// proves it.
async fn apply_piped(
    link: &GameLink,
    pipe: &mut Pipe,
    lead: Vec<BatchOp>,
    trials: Option<&TrialsAt>,
    check: impl FnOnce(&[Value]) -> LinkResult<()>,
) -> LinkResult<Moved> {
    let e = &surface().battle.events;
    let mut ops = pipe.lead_ops();
    let n_pre = ops.len();
    let n_lead = lead.len();
    ops.extend(lead);
    let arg = dp(&held(N_CMD), "");
    ops.push(BatchOp::call_held(N_PROC, Some(&e.hook_method), Some(&arg), Some(N_RES), None));
    let results = battle_events::results_ops(&held(N_RES), &held(N_CMD));
    let n_res = results.len();
    ops.extend(results);
    ops.push(board_op());
    if let Some(at) = trials {
        ops.push(crate::battle::trials_op(&held(N_CTX), at));
    }
    let mut replies = link.batch(&ops).await?;
    pipe.settle(replies.drain(..n_pre).collect())?;
    for r in &replies[..n_lead] {
        reply("shadow", r)?;
    }
    check(&replies[..n_lead])?;
    // The engine answering NOTHING (an illegal target, a unit that cannot
    // act) is a refusal, not a failure: no results to read, the board as
    // it was.
    let refused = replies[n_lead].get("holdError").is_some();
    if !refused {
        reply("/call-held", &replies[n_lead])?;
    }
    let mut tree = replies.split_off(n_lead + 1);
    let rest = tree.split_off(n_res);
    let wave = if refused { None } else { battle_events::parse_results(tree) };
    // A move can SWAP the processor's context (seen live: a
    // second-form skill of Galathir's, on a shadow whose record replayed his
    // Metamorph): the context held at the build then reads a null state while
    // the processor's own reads the board. Taken afresh, the board reads.
    let (board, trials, reheld) = match parse_board(&rest[0]) {
        Ok(board) => {
            let trials = match trials {
                Some(at) => crate::battle::parse_trial_entries(&rest[1], at),
                None => Vec::new(),
            };
            (board, trials, false)
        }
        Err(_) => (rehold_context(link).await?, Vec::new(), true),
    };
    let now = appconfig::now_ms();
    // A tree with no phase is no move: `assemble` makes no event of it, and
    // nothing is left pending — a caller that then plays the default in its
    // place must not have this one's emptiness overwrite the event before.
    let wave = wave.filter(|w| w.n_phases > 0);
    let took = wave.is_some();
    pipe.pending = wave.map(|wave| Pending { wave, now });
    Ok(Moved { took, board, trials, reheld })
}

/// A piped move with its event, for a caller that plays a single one (an
/// exact estimate, a probe): the move and its flush, two requests.
async fn unpiped(link: &GameLink, mut pipe: Pipe, moved: Moved) -> LinkResult<Option<Step>> {
    let event = pipe.flush(link).await?;
    Ok(Some(Step { event, board: moved.board, trials: moved.trials }))
}

/// A candidate: `actor` casts `skill_type_id` on `target` — built the way the
/// game builds a manual cast, from the SHADOW's own objects. `None` when the
/// engine refuses the command (a target the skill cannot take).
///
/// `skill_index` is the skill's place in the unit's skill list, when a
/// snapshot of THIS shadow read for this very move says it
/// (`UnitView::skill_index`): the cast then costs no request of its own to
/// find it. The place is checked in the hop that casts — a skill of another
/// type there is an error, never a quietly different cast. `None` looks the
/// skill up first, for one more hop.
pub async fn apply_input(
    link: &GameLink,
    actor: &ShadowUnit,
    target: &ShadowUnit,
    skill_type_id: i64,
    skill_index: Option<usize>,
    trials: Option<&TrialsAt>,
) -> LinkResult<Option<Step>> {
    let mut pipe = Pipe::default();
    let moved =
        apply_input_piped(link, &mut pipe, actor, target, skill_type_id, skill_index, trials)
            .await?;
    unpiped(link, pipe, moved).await
}

/// [`apply_input`] through a [`Pipe`]: one request.
pub async fn apply_input_piped(
    link: &GameLink,
    pipe: &mut Pipe,
    actor: &ShadowUnit,
    target: &ShadowUnit,
    skill_type_id: i64,
    skill_index: Option<usize>,
    trials: Option<&TrialsAt>,
) -> LinkResult<Moved> {
    let b = &surface().battle;
    let sh = &b.shadow;
    let ctx = held(N_CTX);
    let list = format!("{}/{}", actor.path, b.hero.skills);
    let skill = match skill_index {
        Some(i) => format!("{list}/#{i}"),
        // The skill's path in the unit's full skill list: one request, every
        // entry at once.
        None => {
            let r = link
                .batch(&[BatchOp::inspect_many_fields(
                    &ctx,
                    &[format!("{list}/#*")],
                    &[&b.skill.type_id],
                )])
                .await?;
            many_results(&r[0])
                .into_iter()
                .find(|(_, d)| field_i32(d, &b.skill.type_id) == Some(skill_type_id))
                .map(|(p, _)| p)
                .ok_or_else(|| {
                    rejected(format!("unit {} has no skill {skill_type_id}", actor.id))
                })?
        }
    };
    let ctor = format!(
        "l:{};c:{}.{}({};{};{};b:true;n:);n:",
        actor.owner_id,
        sh.skill_command_type,
        sh.skill_command_from_input,
        dp(&ctx, &format!("{skill}/{}", b.skill.type_ref)),
        dp(&ctx, &actor.path),
        dp(&ctx, &target.path),
    );
    let lead = vec![
        BatchOp::inspect_fields(&ctx, Some(&skill), &[&b.skill.type_id]),
        BatchOp::call_new(&sh.command_type, Some(&ctor), None, None, Some(N_CMD), None),
    ];
    apply_piped(link, pipe, lead, trials, |lead| {
        if field_i32(&lead[0], &b.skill.type_id) == Some(skill_type_id) {
            Ok(())
        } else {
            Err(rejected(format!(
                "unit {} does not hold skill {skill_type_id} at {skill}",
                actor.id
            )))
        }
    })
    .await
}

/// The most ops one `/batch` may carry (SSOT `BRIDGE_MAX_BATCH_OPS`, which
/// the bridge enforces).
const MAX_BATCH_OPS: usize = appconfig::BRIDGE_MAX_BATCH_OPS as usize;
/// The most enemy moves one try plays inside its request, and how long they
/// may take there (a block runs inside one game frame): a longer run is
/// played the slow way.
const ENEMY_BLOCK_MAX: usize = 50;
const ENEMY_BLOCK_SLICE_MS: u32 = 50;

/// The enemy block's answer (`#repeat`): the board after its last move,
/// `Some(None)` where no enemy was up, `None` unless it ended where it was
/// meant to.
fn enemy_of(v: &Value) -> Option<Option<ShadowBoard>> {
    let rounds = v.get("rounds").and_then(Value::as_u64)? as usize;
    let met = v.get("met").and_then(Value::as_bool)?;
    let stopped = v.get("stopped").and_then(Value::as_i64)?;
    if !met || stopped >= 0 {
        return None;
    }
    if rounds == 0 {
        return Some(None);
    }
    let last = v.get("results")?.as_array()?.last()?;
    parse_board(last).ok().map(Some)
}

/// One cast of [`try_many`]: `actor` casts the skill at `skill_index` of her
/// list (`skill_type_id`, checked in the same hop) on `target`.
pub struct TryCast<'a> {
    pub actor: &'a ShadowUnit,
    pub target: &'a ShadowUnit,
    pub skill_type_id: i64,
    pub skill_index: usize,
    /// The enemy side's owner: its moves after the cast are the game's AI's,
    /// played in the same request until a unit of the actor's side is up or
    /// the fight ends (`None`: no enemy moves are played).
    pub enemy_owner: Option<i64>,
}

/// Where one try's time went, in ms: the bridge's own time per part (each
/// line's `ms` from `/batch`) — the put-back's copies, the cast, reading
/// its results and its payloads, the enemy's moves, the board — then this
/// side's parsing, and the rest of the request's wall time shared out (the
/// wait for the game's frame, the trip, the JSON).
#[derive(Debug, Clone, Copy, Default, Serialize)]
pub struct TryCost {
    pub restore: f64,
    pub cast: f64,
    pub results: f64,
    pub payload: f64,
    pub enemy: f64,
    pub board: f64,
    pub parse: f64,
    pub wait: f64,
    /// The request's reply shared out, in bytes.
    pub bytes: f64,
    /// Of `restore`, each of the put-back's three copies (`restore_ops`
    /// order): the state, the statistics, the record.
    pub copy_state: f64,
    pub copy_stats: f64,
    pub copy_record: f64,
    /// This try's reply by part, in bytes: the results tree, the payloads,
    /// the enemy block, the board.
    pub bytes_results: f64,
    pub bytes_payload: f64,
    pub bytes_enemy: f64,
    pub bytes_board: f64,
}

/// What one cast of [`try_many`] did: whether the engine took it, the board
/// and trials it left, its event, and the whole board after it (slim: no
/// stats) — after the enemy's moves where those were played.
pub struct TryRead {
    pub took: bool,
    pub board: ShadowBoard,
    pub trials: Vec<TrialView>,
    pub event: Option<BattleEvent>,
    pub snapshot: crate::battle::BattleSnapshot,
    /// The enemy's moves after the cast, played in the same request: the
    /// board they left (`Some(None)`: no enemy was up). `None` where they did
    /// not end where they were meant to (a move the AI had none for, the
    /// time slice) — the caller plays that try the slow way.
    pub enemy: Option<Option<ShadowBoard>>,
    pub cost: TryCost,
}

/// What [`try_many`] read: the leading move's read where one was asked
/// (`None`: its board did not read), and the tries after it. Where the
/// leading move did not end clean, no try is answered.
pub struct TryBatch {
    pub first: Option<TryRead>,
    pub tries: Vec<TryRead>,
}

/// The ops of [`keep_point_as`], with the label each reply is checked under.
pub fn keep_point_ops(tag: &str) -> Vec<(BatchOp, Option<&'static str>)> {
    let (state, stats, record) = point_names(tag);
    let b = &surface().battle;
    let sh = &b.shadow;
    vec![
        (
            BatchOp::call_held(N_CTX, Some(&sh.state_getter), None, Some(N_STATE), None),
            Some("/call-held"),
        ),
        (
            BatchOp::call_held(N_CTX, Some(&sh.statistics_getter), None, Some(N_LIVE_STATS), None),
            Some("/call-held"),
        ),
        (
            BatchOp::call_held(
                N_PROC,
                Some(&b.record.record_getter),
                None,
                Some(N_LIVE_RECORD),
                None,
            ),
            Some("/call-held"),
        ),
        (graph_clone(N_STATE, &state), Some("/graph-clone")),
        (graph_clone(N_LIVE_STATS, &stats), Some("/graph-clone")),
        (graph_clone(N_LIVE_RECORD, &record), Some("/graph-clone")),
    ]
}

/// One cast's ops in a [`try_many`] request, and where each part's replies
/// begin.
struct Parts {
    ops: Vec<(BatchOp, Option<&'static str>)>,
    n_restore: usize,
    n_res: usize,
    n_trials: usize,
    /// 1 where the enemy block rides (it answers as one reply), else 0.
    n_block: usize,
    n_board: usize,
    /// The replies this cast's ops answer with: one per line, but ONE for a
    /// whole `#repeat … #end` block.
    n_replies: usize,
    /// How much of the board after it is read.
    read: crate::battle::BoardRead,
}

/// A cast's ops: the copy put back at `tag`'s point, the cast, its results,
/// the board and trials, its payloads, the enemy block, the slim board.
fn parts_of(
    c: &TryCast<'_>,
    tag: &str,
    trials: Option<&TrialsAt>,
    read: crate::battle::BoardRead,
) -> Parts {
    let b = &surface().battle;
    let sh = &b.shadow;
    let e = &b.events;
    let ctx = held(N_CTX);
    let arg = dp(&held(N_CMD), "");
    let mut ops = restore_ops(tag);
    let n_restore = ops.len();
    let list = format!("{}/{}", c.actor.path, b.hero.skills);
    let skill = format!("{list}/#{}", c.skill_index);
    let ctor = format!(
        "l:{};c:{}.{}({};{};{};b:true;n:);n:",
        c.actor.owner_id,
        sh.skill_command_type,
        sh.skill_command_from_input,
        dp(&ctx, &format!("{skill}/{}", b.skill.type_ref)),
        dp(&ctx, &c.actor.path),
        dp(&ctx, &c.target.path),
    );
    ops.push((BatchOp::inspect_fields(&ctx, Some(&skill), &[&b.skill.type_id]), None));
    ops.push((
        BatchOp::call_new(&sh.command_type, Some(&ctor), None, None, Some(N_CMD), None),
        None,
    ));
    ops.push((
        BatchOp::call_held(N_PROC, Some(&e.hook_method), Some(&arg), Some(N_RES), None),
        None,
    ));
    // The tries' reads are compact (`BatchOp::compact`): most of a reply was
    // each field's offset, type and doubled value.
    let results = battle_events::results_ops(&held(N_RES), &held(N_CMD));
    let n_res = results.len();
    ops.extend(results.into_iter().map(|op| (op.compact(), None)));
    ops.push((board_op().compact(), None));
    let n_trials = match trials {
        Some(at) => {
            ops.push((crate::battle::trials_op(&ctx, at), None));
            1
        }
        None => 0,
    };
    ops.push((battle_events::payload_all_op(&held(N_RES)).compact(), None));
    // The enemy's moves, the game's AI playing each, until a unit of ours is
    // up or the fight ends — none at all when that is already so. Its brain
    // is built afresh in every round: the put-back gave the context a new
    // state.
    let before_block = ops.len();
    let n_block = match c.enemy_owner {
        Some(enemy) => {
            let st = format!("{}|{}", ctx, sh.context_state);
            let until = [
                format!("{st}/{}/{}={}", b.state.active_hero, b.hero.owner_id, c.actor.owner_id),
                format!("{st}/{}=true", b.state.battle_finished),
            ]
            .join("\n");
            let max = ENEMY_BLOCK_MAX.to_string();
            let slice = ENEMY_BLOCK_SLICE_MS.to_string();
            ops.push((
                BatchOp::new(
                    "#repeat",
                    &[
                        ("max", max.as_str()),
                        ("until", until.as_str()),
                        ("sliceMs", slice.as_str()),
                    ],
                ),
                None,
            ));
            ops.extend(ai_build_ops().into_iter().map(|op| (op, None)));
            ops.extend(ai_lead(enemy).into_iter().map(|op| (op, None)));
            ops.push((
                BatchOp::call_held(N_PROC, Some(&e.hook_method), Some(&arg), Some(N_RES), None),
                None,
            ));
            ops.push((board_op().compact(), None));
            ops.push((BatchOp::new("#end", &[]), None));
            1
        }
        None => 0,
    };
    let block_lines = ops.len() - before_block;
    // Lean: the board a next move is decided on, and no more — or, for a
    // try nothing is cast after, the clock board (`BoardRead::Clock`).
    let board = crate::battle::board_ops(&ctx, &sh.context_state, read);
    let n_board = board.len();
    let read_mode = read;
    ops.extend(board.into_iter().map(|op| (op.compact(), None)));
    let n_replies = ops.len() - block_lines + n_block;
    Parts { ops, n_restore, n_res, n_trials, n_block, n_board, n_replies, read: read_mode }
}

/// One cast's read off its replies and the bridge's time per reply. `None`
/// where its board would not read: the cast swapped the processor's context
/// (see [`apply_piped`]), and every read after it in the request is of a
/// context that is gone.
async fn read_try(
    link: &GameLink,
    c: &TryCast<'_>,
    p: &Parts,
    replies: Vec<Value>,
    ms: &[f64],
    trials: Option<&TrialsAt>,
) -> LinkResult<Option<TryRead>> {
    let b = &surface().battle;
    let ctx = held(N_CTX);
    let mut cost = TryCost::default();
    // The bridge's time for the next `n` replies.
    let mut at = 0;
    let mut take_ms = |n: usize| -> f64 {
        let s: f64 =
            ms.get(at.min(ms.len())..(at + n).min(ms.len())).map_or(0.0, |x| x.iter().sum());
        at += n;
        s
    };
    // The put-back's first three lines are its copies (`restore_ops`).
    let part = |i: usize| ms.get(i).copied().unwrap_or(0.0);
    cost.copy_state = part(0);
    cost.copy_stats = part(1);
    cost.copy_record = part(2);
    cost.restore = take_ms(p.n_restore);
    cost.cast = take_ms(3);
    cost.results = take_ms(p.n_res + 1 + p.n_trials);
    cost.payload = take_ms(1);
    cost.enemy = take_ms(p.n_block);
    cost.board = take_ms(p.n_board);
    // Each part's share of the reply (`TryCost::bytes_*`), measured before
    // the parse so it is not counted in it.
    let size = |v: &[Value]| v.iter().map(|x| x.to_string().len()).sum::<usize>() as f64;
    let mut cut = p.n_restore + 3;
    let mut span = |n: usize| {
        let s =
            size(replies.get(cut.min(replies.len())..(cut + n).min(replies.len())).unwrap_or(&[]));
        cut += n;
        s
    };
    cost.bytes_results = span(p.n_res + 1 + p.n_trials);
    cost.bytes_payload = span(1);
    cost.bytes_enemy = span(p.n_block);
    cost.bytes_board = span(p.n_board);
    let parse_began = std::time::Instant::now();
    let mut r = replies;
    let n = p.n_restore.min(r.len());
    check_ops(&p.ops[..n], &r[..n])?;
    let mut r = r.split_off(n).into_iter();
    let check = r.next().unwrap_or_default();
    reply("shadow", &check)?;
    if field_i32(&check, &b.skill.type_id) != Some(c.skill_type_id) {
        return Err(rejected(format!(
            "unit {} does not hold skill {} at #{}",
            c.actor.id, c.skill_type_id, c.skill_index
        )));
    }
    reply("shadow", &r.next().unwrap_or_default())?;
    let applied = r.next().unwrap_or_default();
    let refused = applied.get("holdError").is_some();
    if !refused {
        reply("/call-held", &applied)?;
    }
    let tree: Vec<Value> = r.by_ref().take(p.n_res).collect();
    let wave = if refused { None } else { battle_events::parse_results(tree) };
    let wave = wave.filter(|w| w.n_phases > 0);
    let Ok(board) = parse_board(&r.next().unwrap_or_default()) else {
        return Ok(None);
    };
    let trials = match trials {
        Some(at) => crate::battle::parse_trial_entries(&r.next().unwrap_or_default(), at),
        None => Vec::new(),
    };
    let payloads = take_results(r.next().unwrap_or_default());
    let now = appconfig::now_ms();
    let event = wave.as_ref().and_then(|w| battle_events::assemble(w, &payloads, 0, now));
    // Without a block, no enemy move was played here: `Some(None)`, and a
    // caller that finds the enemy up plays the try the slow way.
    let enemy = if p.n_block == 1 { enemy_of(&r.next().unwrap_or_default()) } else { Some(None) };
    let board_replies: Vec<Value> = r.by_ref().take(p.n_board).collect();
    let state = &surface().battle.shadow.context_state;
    let snapshot = crate::battle::board_from(link, &ctx, state, false, p.read, board_replies).await;
    cost.parse = parse_began.elapsed().as_secs_f64() * 1000.0;
    Ok(Some(TryRead { took: wave.is_some(), board, trials, event, snapshot, enemy, cost }))
}

/// EVERY TRY AT ONE BOARD IN AS FEW REQUESTS AS FIT:
/// each cast is the copy put back at a kept point, the cast,
/// its results and their payloads read by wildcard
/// ([`battle_events::payload_all_op`]), the enemy's moves (a `#repeat`
/// block), and the slim board after — all in one `/batch` with the casts
/// before and after it, so a request waits for one game frame per batch
/// rather than two per cast. The copy ends where the last cast left it.
/// `drops` (the later points a caller forgets) ride at the front.
///
/// With `first` (a cast and a tag), the request first plays that cast from
/// `tag`'s point and keeps the point it leads to under the new tag, and the
/// tries go from THERE: a line's next move and every
/// try of the turn after it, one request. Where `first` did not end clean
/// (refused, its board unread, the enemy's moves not finished) no try is
/// answered — they stood on a point that is not the one meant.
///
/// With `clock`, the tries (not a leading move) read the clock board
/// (`BoardRead::Clock`): for the tries nothing is cast after. `lead_read` is
/// the leading move's board: `Lean`, or `Skip` where the caller holds it.
///
/// Answers the reads in order, up to the first whose board would not read
/// (`read_try`): the caller plays the rest the slow way.
pub async fn try_many(
    link: &GameLink,
    tag: &str,
    drops: Vec<(BatchOp, Option<&'static str>)>,
    first: Option<(&TryCast<'_>, &str)>,
    casts: &[TryCast<'_>],
    trials: Option<&TrialsAt>,
    clock: bool,
    lead_read: crate::battle::BoardRead,
) -> LinkResult<TryBatch> {
    use crate::battle::BoardRead;
    let from = first.map_or(tag, |(_, keep)| keep);
    // The leading move's board decides the next turn: lean — or none at all
    // where the caller holds it from the move's own try (`BoardRead::Skip`).
    let mut lead = first.map(|(c, _)| parts_of(c, tag, trials, lead_read));
    let mut keep = first.map(|(_, keep)| keep_point_ops(keep)).unwrap_or_default();
    let read = if clock { BoardRead::Clock } else { BoardRead::Lean };
    let all: Vec<Parts> = casts.iter().map(|c| parts_of(c, from, trials, read)).collect();
    let mut out = TryBatch { first: None, tries: Vec::with_capacity(casts.len()) };
    let mut next = 0;
    let mut drops = drops;
    loop {
        // The leading move and its keep ride in the first request only.
        let head = lead.take();
        let kept = std::mem::take(&mut keep);
        let mut ops = std::mem::take(&mut drops);
        let n_drops = ops.len();
        if let Some(h) = &head {
            ops.extend(h.ops.iter().cloned());
        }
        let n_keep = kept.len();
        ops.extend(kept.iter().cloned());
        let start = next;
        while next < all.len()
            && ((next == start && head.is_none())
                || ops.len() + all[next].ops.len() <= MAX_BATCH_OPS)
        {
            ops.extend(all[next].ops.iter().cloned());
            next += 1;
        }
        if ops.is_empty() {
            break;
        }
        let plain: Vec<BatchOp> = ops.iter().map(|(op, _)| op.clone()).collect();
        let began = std::time::Instant::now();
        let (replies, ms, bytes) = link.batch_timed(&plain).await?;
        let wall = began.elapsed().as_secs_f64() * 1000.0;
        let bridge: f64 = ms.iter().sum();
        let tries_here = (next - start) + usize::from(head.is_some());
        let wait = (wall - bridge).max(0.0) / tries_here.max(1) as f64;
        let bytes = bytes as f64 / tries_here.max(1) as f64;
        let mut replies = replies.into_iter();
        let mut ms = ms.into_iter();
        let _ = replies.by_ref().take(n_drops).count();
        let _ = ms.by_ref().take(n_drops).count();
        let mut clean = true;
        if let (Some(h), Some((c, _))) = (&head, first) {
            let r: Vec<Value> = replies.by_ref().take(h.n_replies).collect();
            let t: Vec<f64> = ms.by_ref().take(h.n_replies).collect();
            let mut read = read_try(link, c, h, r, &t, trials).await?;
            let k: Vec<Value> = replies.by_ref().take(n_keep).collect();
            let kt: f64 = ms.by_ref().take(n_keep).sum();
            check_ops(&kept, &k)?;
            if let Some(read) = read.as_mut() {
                read.cost.restore += kt;
                read.cost.wait = wait;
                read.cost.bytes = bytes;
            }
            clean = read.as_ref().is_some_and(|r| r.took && r.enemy.is_some());
            out.first = read;
        }
        if !clean {
            return Ok(out);
        }
        for (k, p) in all[start..next].iter().enumerate() {
            let r: Vec<Value> = replies.by_ref().take(p.n_replies).collect();
            let t: Vec<f64> = ms.by_ref().take(p.n_replies).collect();
            match read_try(link, &casts[start + k], p, r, &t, trials).await? {
                Some(mut read) => {
                    read.cost.wait = wait;
                    read.cost.bytes = bytes;
                    out.tries.push(read);
                }
                None => return Ok(out),
            }
        }
        if next >= all.len() {
            break;
        }
    }
    Ok(out)
}

/// The engine's default command for whoever is up: the FIRST kit skill,
/// every time. NOT what the game plays on Auto (that is [`step_ai`]), and
/// NOT a skipped turn either — a crowd-controlled unit needs no command at
/// all (see [`step_ai`]). It is what a roll-out plays where the AI names no
/// move, so that it does not break off there. Through a [`Pipe`]: one request.
pub async fn step_default_piped(
    link: &GameLink,
    pipe: &mut Pipe,
    trials: Option<&TrialsAt>,
) -> LinkResult<Moved> {
    let sh = &surface().battle.shadow;
    let lead = vec![BatchOp::call_held(N_PROC, Some(&sh.default_command), None, Some(N_CMD), None)];
    apply_piped(link, pipe, lead, trials, |_| Ok(())).await
}

/// The move the game's own AI makes for WHOEVER is up: the enemy's brain,
/// and for a unit of ours exactly what the game's Auto mode plays — the
/// client's own turn-action generator is this same class (verified live,
/// battle-engine.md "The enemy's move").
///
/// WHERE THE AI NAMES NO ACTION the engine's default command stands in, so a
/// roll-out does not end there (one of 1,500 moves broke off at 1,017
/// without an ending before this). WHY the AI comes back empty is
/// NOT KNOWN, and the default skill is a guess at what the game plays then.
/// It is not the crowd-control case this was first written up as: a unit
/// that is stunned, frozen or asleep is passed over by the ENGINE, inside the
/// command of whoever acted before, and is never the unit that is up —
/// measured over 300 archived fights, 358 such turns and not one
/// command with them, no `SkipTurn` among 11,649 commands
/// (battle-engine.md, "A crowd-controlled turn needs no command at all").
pub async fn step_ai(
    link: &GameLink,
    actor: &ShadowUnit,
    ai: &mut Ai,
    trials: Option<&TrialsAt>,
) -> LinkResult<Option<Step>> {
    let mut pipe = Pipe::default();
    let moved = step_ai_piped(link, &mut pipe, actor, ai, trials).await?;
    unpiped(link, pipe, moved).await
}

/// [`step_ai`] through a [`Pipe`]: one request a move.
pub async fn step_ai_piped(
    link: &GameLink,
    pipe: &mut Pipe,
    actor: &ShadowUnit,
    ai: &mut Ai,
    trials: Option<&TrialsAt>,
) -> LinkResult<Moved> {
    ensure_ai(link, ai).await?;
    match apply_piped(link, pipe, ai_lead(actor.owner_id), trials, |_| Ok(())).await {
        Ok(moved) if moved.took => Ok(moved),
        other => {
            // The AI has nothing for this unit, or the engine refused what it
            // named: the engine's default command stands in (a guess — see
            // above; it is NOT a crowd-controlled turn, which never gets
            // here). The brain itself is already up by here, so this really
            // is "no move", not "no AI".
            if let Err(e) = other {
                log::debug!("shadow: no AI move for unit {}: {e}", actor.id);
            }
            step_default_piped(link, pipe, trials).await
        }
    }
}

/// Builds the game's AI on the shadow once (`step_ai_piped`).
async fn ensure_ai(link: &GameLink, ai: &mut Ai) -> LinkResult<()> {
    // The brain is BUILT in a batch of its own, and its failure is an error
    // — never the "no move for this unit" fallback below. Building it and
    // asking it together would let a ctor that no longer binds (a renamed
    // type after a game patch) read as "this unit cannot act": the roll-out
    // would then play the engine's default skill for EVERY turn, mark the AI
    // built, and answer with full confidence that the game would play a kit
    // it never chose.
    if !ai.built {
        let build = ai_build_ops();
        // The middle op is a `call_held`, so the route is named per op —
        // a failure that says the wrong endpoint sends the next reader to
        // the wrong route.
        for (r, route) in
            link.batch(&build).await?.iter().zip(["/call-new", "/call-held", "/call-new"])
        {
            gamelink::reply(route, r)?;
        }
        ai.built = true;
    }
    Ok(())
}

/// The ops that build the game's AI on the shadow ([`ensure_ai`]).
fn ai_build_ops() -> Vec<BatchOp> {
    let sh = &surface().battle.shadow;
    let ctx_arg = dp(&held(N_CTX), "");
    let pair = format!("{ctx_arg};{ctx_arg}");
    let dm = dp(&held(N_DM), "");
    let gen_ctor = format!("{ctx_arg};{dm}");
    vec![
        BatchOp::call_new(&sh.decision_maker_type, Some(&pair), None, None, Some(N_DM), None),
        BatchOp::call_held(N_CTX, Some(&sh.set_decision_maker), Some(&dm), None, None),
        BatchOp::call_new(&sh.enemy_generator_type, Some(&gen_ctor), None, None, Some(N_GEN), None),
    ]
}

/// The AI's pick for the unit up and the command built from it, for a unit
/// of `owner_id`'s side — what `apply_piped` then applies.
fn ai_lead(owner_id: i64) -> Vec<BatchOp> {
    let b = &surface().battle;
    let sh = &b.shadow;
    let ctx_arg = dp(&held(N_CTX), "");
    let mut lead = Vec::with_capacity(2);
    let args = format!("{ctx_arg};n:");
    lead.push(BatchOp::call_held(N_GEN, Some(&sh.generate_next), Some(&args), Some(N_ACT), None));
    let act = held(N_ACT);
    let ta = &sh.turn_action;
    let ctor = format!(
        "l:{};c:{}.{}({};{};{};b:true;n:);n:",
        owner_id,
        sh.skill_command_type,
        sh.skill_command_from_input,
        dp(&act, &format!("{}/{}", ta.skill, b.skill.type_ref)),
        dp(&act, &ta.producer),
        dp(&act, &ta.target),
    );
    lead.push(BatchOp::call_new(&sh.command_type, Some(&ctor), None, None, Some(N_CMD), None));
    lead
}

/// THE QUICK STEP (the game's own quick battle plays
/// a thousand moves in seconds, and so should a shadow). The game's AI plays
/// every unit of `side_owner`'s side, MANY MOVES IN ONE HOP (the bridge's
/// repeated `/batch`), until a unit of `stop_owner`'s side is up, the fight
/// is over, or `max` moves were played. No move's results are read — only
/// the board where it stopped — so it is for a caller that needs where the
/// moves lead, not their rows. A move the AI has no pick for is played as
/// `step_ai_piped` plays it, one hop, and the quick loop goes on after it.
/// Answers how many moves were played, the board, and the event of the move
/// played before it (the pipe's, read on the way in).
pub async fn quick_until(
    link: &GameLink,
    pipe: &mut Pipe,
    ai: &mut Ai,
    side_owner: i64,
    stop_owner: i64,
    max: usize,
) -> LinkResult<(usize, ShadowBoard, Option<BattleEvent>)> {
    let b = &surface().battle;
    let state = format!("{}|{}", held(N_CTX), b.shadow.context_state);
    let until = [
        format!("{state}/{}/{}={stop_owner}", b.state.active_hero, b.hero.owner_id),
        format!("{state}/{}=true", b.state.battle_finished),
    ];
    // The move before this one is read before the results are reused.
    let before = pipe.flush(link).await?;
    ensure_ai(link, ai).await?;
    let mut ops = ai_lead(side_owner);
    let arg = dp(&held(N_CMD), "");
    let e = &surface().battle.events;
    ops.push(BatchOp::call_held(N_PROC, Some(&e.hook_method), Some(&arg), Some(N_RES), None));
    // The board rides in every round, so the last round's answer is the
    // board where the run stopped: no request of its own for it (measured
    // at the Hydra: runs of one or two enemy moves, where the
    // three requests a run cost more than a request a move).
    ops.push(board_op());
    let mut played = 0;
    let mut last: Option<ShadowBoard> = None;
    while played < max {
        let r = link.batch_repeat(&ops, max - played, &until, QUICK_SLICE_MS).await?;
        played += r.rounds;
        last = (r.rounds > 0 && r.stopped.is_none())
            .then(|| r.replies.last().and_then(|v| parse_board(v).ok()))
            .flatten();
        if r.met {
            break;
        }
        if r.stopped.is_some() {
            // That round's move never landed: the slow step plays it.
            played -= 1;
            let b = board(link).await?;
            if b.over() {
                break;
            }
            let Some(up) = b.active().cloned() else { break };
            step_ai_piped(link, pipe, &up, ai, None).await?;
            pipe.flush(link).await?;
            played += 1;
        }
    }
    let board = match last {
        Some(b) => b,
        None => match board(link).await {
            Ok(b) => b,
            Err(_) => rehold_context(link).await?,
        },
    };
    Ok((played, board, before))
}

/// How much of one game frame a quick step may take before it hands the
/// frame back (`quick_until`); the caller asks again at once.
const QUICK_SLICE_MS: u32 = 20;

#[cfg(test)]
mod tests {
    use super::*;

    fn unit(id: i64, is_player: bool, dead: bool) -> ShadowUnit {
        ShadowUnit {
            id,
            owner_id: if is_player { 7 } else { -1 },
            type_id: id,
            is_player,
            dead,
            devoured: false,
            turn_count: 0,
            path: String::new(),
        }
    }

    /// A boss floor: the boss falls, the fight is over as a WIN with one of
    /// its units still standing — the engine's winner decides, not a count.
    #[test]
    fn the_engines_winner_decides_a_finished_fight() {
        let mut b = ShadowBoard {
            turn: 5,
            finished: true,
            winner: Some(7),
            active_id: -1,
            units: vec![unit(0, true, false), unit(12, false, true), unit(13, false, false)],
        };
        assert_eq!(b.verdict(), Some(true));
        b.winner = Some(-1);
        assert_eq!(b.verdict(), Some(false));
        // Not finished: the winner is not read, the units decide.
        b.finished = false;
        assert_eq!(b.verdict(), None);
    }

    /// The per-hit statistics records are copied by default and shared when
    /// the switch is on; the SSOT's own share list stays either way.
    #[test]
    fn turn_statistics_are_shared_only_when_switched_on() {
        use std::sync::atomic::Ordering::Relaxed;
        let snap = &surface().battle.shadow.snapshot;
        let share = |op: BatchOp| {
            op.query.into_iter().find(|(k, _)| *k == "share").map(|(_, v)| v).unwrap()
        };
        let off = share(graph_clone("a", "b"));
        assert!(!off.split(',').any(|n| n == snap.turn_statistics));
        assert_eq!(off, snap.share.join(","));
        SHARE_TURN_STATISTICS.store(true, Relaxed);
        let on = share(graph_clone("a", "b"));
        SHARE_TURN_STATISTICS.store(false, Relaxed);
        assert!(on.split(',').any(|n| n == snap.turn_statistics));
        assert!(snap.share.iter().all(|n| on.split(',').any(|m| m == n)));
    }
}

#[cfg(test)]
mod enemy_block_tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_block_that_never_ran_is_no_enemy_move() {
        let v = json!({"rounds": 0, "met": true, "stopped": -1, "results": []});
        assert!(matches!(enemy_of(&v), Some(None)));
    }

    #[test]
    fn a_block_that_did_not_end_where_meant_is_played_the_slow_way() {
        let cut = json!({"rounds": 3, "met": false, "stopped": -1, "results": []});
        assert!(enemy_of(&cut).is_none());
        let failed =
            json!({"rounds": 1, "met": false, "stopped": 2, "results": [{}, {}, {"error": "x"}]});
        assert!(enemy_of(&failed).is_none());
    }
}
