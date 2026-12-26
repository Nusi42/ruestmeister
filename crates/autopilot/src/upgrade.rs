//! Upgrading gear — ONE command, no UI, from anywhere.
//!
//! `InstantUpgradeArtifactCmd` takes the same request DTO as the plain
//! upgrade command, and its `UpgradeLevelLimit` IS honoured: one dispatch
//! walks the piece to the target, resolving every attempt of every level
//! server-side, and stops there. Measured live: level 1→8 in 1.6 s,
//! 8→12 in 2.6 s, 12→16 in 2.6 s (593,950 silver), and a call on a piece
//! already at the target spends nothing. Non-milestone targets work too
//! (0→5).
//!
//! # Why not the overlay
//!
//! An earlier version drove the game's upgrade screen (`StartInstant` on
//! `ArtifactUpgrade`). It worked, but it was wrong: the overlay has to be
//! opened per piece, it closes on its own, and a run that lost it polled a
//! dead context forty times per piece and did nothing.
//! A command needs no screen open, cannot lose one, and leaves
//! nothing to close behind it.
//!
//! The overlay route is still documented in
//! `docs/reference/data/gear-upgrade.md` — it is the only way to read the
//! game's own "Upgrade Chance" band, which this route cannot see.
//!
//! # What one call gives back
//!
//! The command is fire-and-forget through the game's queue, so the outcome is
//! MEASURED rather than returned: the piece's level and the account's silver,
//! read either side. That yields the whole run's cost including every failed
//! attempt inside it — which is what the record wants, and the only honest
//! figure since the game bills for failures too.
//!
//! Both measurements are CHEAP reads, and that is load-bearing twice over.
//!
//! The level used to come from `/artifacts` — a full vault
//! serialisation, 3.4 s and 5.5 MB on an 8,365-piece account, on the game's
//! main thread, twice per piece. `/artifact-levels` answers the same question
//! in 12 ms by sharing the collection and rendering two fields instead of 8k
//! rows. The bytes were never the cost — building the rows was — so
//! compressing the big read would have saved ~5 ms of loopback and nothing
//! else.
//!
//! That in turn is what lets the LEVEL end the wait. While a level read cost
//! seconds, the only affordable progress signal was the silver, and "silver
//! has been still for `STALL`" is a timeout: every piece paid ~3 s after the
//! game had already finished. Polling the level
//! instead ends a successful run the moment it lands, and the stall wait is
//! left for the case it is actually needed — a run that stops short and never
//! reaches the target at all.

use appconfig::{app_messages, UiMsg};
use gamelink::surface::{surface, SpendSignal};
use gamelink::{GameLink, LinkError, LinkResult};
use std::time::{Duration, Instant};
use tokio::time::sleep;

fn rejected(m: UiMsg) -> LinkError {
    crate::refused("upgrade", m)
}

/// How often to re-read while a run lands. Both probes are cheap — the level
/// is 12 ms (`/artifact-levels`) and the resources read 3 ms — so the step is
/// set by how promptly a finished run should be noticed, not by what a poll
/// costs. At 150 ms a landed upgrade is seen within a sixth of a second, and
/// a 2 s stall is still only ~13 probes.
const POLL: Duration = Duration::from_millis(150);

/// How long to wait for the target to be reached. Generous against the ~2.6 s
/// a full 12→16 took: a run that has not moved by then has genuinely stopped
/// (out of silver), and saying so beats hanging.
const RUN_TIMEOUT: Duration = Duration::from_secs(30);

/// Silver that has not moved for this long means the run is over — landed,
/// or stopped short (out of silver, a rejected command). Measured live: a
/// full 12→16 took 2.6 s, so one level is well under a second and this is
/// more than two levels' worth of silence.
const STALL: Duration = Duration::from_secs(2);

/// The silver and level settle together but not atomically — reading straight
/// after the level moves understates the cost.
const SETTLE: Duration = Duration::from_millis(600);

/// What one upgrade run did — what the gear-statistics record buckets
/// (`src/gearStats.ts`, `UpgradeOutcome`).
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LevelOutcome {
    pub artifact_id: i64,
    /// The level before, and the level actually reached. Equal when nothing
    /// moved — the attempts still cost silver.
    pub level_before: i64,
    pub level_after: i64,
    /// Silver the whole run cost, measured as the account's silver before
    /// minus after — every attempt of every level, landed or lost.
    pub silver: f64,
    /// Not readable on this route: the game's "Upgrade Chance" band lives on
    /// the upgrade OVERLAY, which a command deliberately never opens. Always
    /// `None` here; the field stays so the record's shape is one thing.
    pub chance: Option<i64>,
    /// False when the level did not move at all.
    pub upgraded: bool,
}

/// The account's silver right now — the measurement both ends of a run use.
///
/// The resource's NAME is a game string, so it comes from the SSOT's resource
/// list rather than being spelled here.
async fn silver(link: &GameLink) -> Option<f64> {
    let res = link.resources().await.ok()?;
    res.get(surface().spend_name(SpendSignal::Silver)).copied()
}

/// The piece's level as the vault reports it — ONE piece, not the whole vault.
///
/// This used to read `/artifacts` and scan it: 3.4 s and 5.5 MB on an
/// 8,365-piece account (measured), on the game's main thread, for
/// a single integer — and a run paid it twice per piece, which was most of
/// what a run spent. The bytes were never the cost; building 8k rows was.
async fn level_of(link: &GameLink, artifact_id: i64) -> LinkResult<i64> {
    link.artifact_levels(&[artifact_id])
        .await?
        .get(&artifact_id)
        .copied()
        .ok_or_else(|| rejected(UiMsg::new(app_messages::PIECE_GONE)))
}

/// Takes one piece up to `target` — one command, no UI, from anywhere.
///
/// **Spends silver and cannot be undone.** Every attempt of every level is
/// paid for whether it lands or not, so a run's cost is not knowable in
/// advance, only measured. The game stops on its own when the account runs
/// dry, which shows up here as a level that did not reach the target.
///
/// A piece already at or above `target` is a no-op that spends nothing, so
/// the caller does not have to pre-filter (though the plan does anyway).
/// `inbox` — the piece is still unclaimed in the inbox; the command names
/// where a piece lies, and a vault location for an inbox piece is silently
/// ignored by the server.
pub async fn to_level(
    link: &GameLink,
    artifact_id: i64,
    target: i64,
    inbox: bool,
) -> LinkResult<LevelOutcome> {
    let before = level_of(link, artifact_id).await?;
    let silver_before = silver(link).await;

    // Nothing to do — and dispatching anyway would burn the run timeout
    // waiting for a level that was never going to move.
    if before >= target {
        return Ok(LevelOutcome {
            artifact_id,
            level_before: before,
            level_after: before,
            silver: 0.0,
            chance: None,
            upgraded: false,
        });
    }

    link.upgrade_artifact(artifact_id, Some(target), inbox).await?;

    // The command is fire-and-forget through the game's queue, so the end of
    // the run has to be OBSERVED. Two signals, and the cheap one is now the
    // definitive one:
    //
    //   · the LEVEL reaching the target ends it outright. The command walks
    //     to `UpgradeLevelLimit` and stops there (see the module header), so
    //     there is nothing after that to wait for. Since `/artifact-levels`
    //     this costs 12 ms, which is what makes it usable as the primary
    //     signal — it used to mean a 3.4 s vault read per poll.
    //   · SILVER going quiet ends it otherwise. A run that stops short (out
    //     of silver, a rejected command) never reaches the target, and the
    //     billing going still for `STALL` is the only sign it has finished.
    //
    // Watching silver ALONE cost every piece the full stall wait plus
    // `SETTLE` — ~3 s after the game had already finished.
    // Now only the failure path pays it.
    let deadline = Instant::now() + RUN_TIMEOUT;
    let mut last_silver = silver_before;
    let mut last_change = Instant::now();
    let mut after = before;
    while Instant::now() < deadline {
        sleep(POLL).await;
        after = level_of(link, artifact_id).await.unwrap_or(after);
        if after >= target {
            break;
        }
        let now = silver(link).await;
        if now != last_silver {
            last_silver = now;
            last_change = Instant::now();
        }
        if last_change.elapsed() > STALL {
            // Stopped short. The level above is this poll's, already read.
            break;
        }
    }
    // The silver settles a moment after the last level does, so the COST is
    // read late even when the level ended the loop early. The level itself
    // needs no second read — the loop exited on it.
    sleep(SETTLE).await;
    let silver_after = silver(link).await;

    Ok(LevelOutcome {
        artifact_id,
        level_before: before,
        level_after: after,
        // Both readings must have worked for the difference to mean anything;
        // an unreadable one reports 0 rather than a fabricated number.
        silver: match (silver_before, silver_after) {
            (Some(a), Some(b)) if a >= b => a - b,
            _ => 0.0,
        },
        chance: None,
        upgraded: after != before,
    })
}
