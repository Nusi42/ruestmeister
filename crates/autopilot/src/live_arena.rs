//! Live Arena: its screen (open or not, tokens, the quests), a refill, the
//! search for an opponent, the draft (pick, ban, leader) and the result.
//!
//! The draft is a PHASE MACHINE against another player's clock (SSOT
//! `_liveArenaComment`): each of our turns is read off the open draft and
//! answered from the leg's [`DraftPlan`]; a turn we cannot answer is left to
//! the game, which picks for us when its timer runs out. The plan is the
//! leg's (`src/liveArenaRun.ts`), handed over before the search: its draft
//! calls, roles, member order, bans and leaders. This module applies it turn
//! by turn to what is still free — so the roles' fill ([`role_pick`]) is
//! decided here, mid-draft, and Grim Forest's `pickFromDraw` holds the same
//! rule in TS (`tests/fixtures/pick-fill-cases.json` keeps them in step).

use crate::arena::{
    countdown_secs, get_bool, get_string, getter, int_of, refill_at, wait_gone, wait_open,
    RefillOutcome,
};
use crate::dump::{field_i32, member};
use appconfig::{app_messages, UiMsg};
use gamelink::surface::surface;
use gamelink::{BatchOp, GameLink, LinkResult};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tokio::time::sleep;

/// THE PLAYER HAS THE DRAFT (the routine's Pause): while set, [`draft`]
/// answers none of our turns — the player picks, bans and leads — and only
/// watches. A draft call is one long wait, so the hold is a flag it reads
/// each turn rather than an argument.
#[derive(Default)]
struct Held(AtomicBool);

/// Hands the draft to the player (`true`) or back to the plan (`false`).
pub fn hold(link: &GameLink, on: bool) {
    link.memory::<Held>().0.store(on, Ordering::SeqCst);
}

/// One quest's line on the screen.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveQuest {
    /// As the screen shows it, '27/35'.
    pub progress: String,
    /// Its reward can be collected now.
    pub ready: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveArenaState {
    /// The window is open: battles can be searched for now.
    pub open: bool,
    /// The game's countdown text — while open, until it closes.
    pub timer: String,
    pub timer_secs: Option<i64>,
    pub tokens: Option<f64>,
    /// Five battles a day: a refill.
    pub daily_battles: LiveQuest,
    /// Wins toward the chest.
    pub wins: LiveQuest,
    /// Rewards ready to collect, all quests together.
    pub ready: u32,
    /// The day's sessions as `[open, close)` minutes of the UTC day; empty
    /// when the schedule could not be read.
    pub periods: Vec<[u32; 2]>,
}

/// How long a read schedule is trusted before it is read again. It is static
/// data: it changes with a game update, which the app may outlive, never
/// between two polls of one leg.
const SCHEDULE_KEPT: Duration = Duration::from_secs(60 * 60);

/// The last schedule read that found sessions, and when. An empty read is
/// never kept, so a game still loading is asked again next time.
static SCHEDULE: std::sync::Mutex<Option<(Instant, Vec<[u32; 2]>)>> = std::sync::Mutex::new(None);

/// The day's sessions off static data (SSOT `liveArena.schedule`), as
/// `[open, close)` minutes of the day. A read; empty when unread. Held for
/// [`SCHEDULE_KEPT`]: a read is up to 16 bridge hops, and `state` is polled
/// on every pass of a Live Arena leg.
async fn schedule(link: &GameLink) -> Vec<[u32; 2]> {
    if let Some((at, kept)) = SCHEDULE.lock().unwrap().as_ref() {
        if at.elapsed() < SCHEDULE_KEPT {
            return kept.clone();
        }
    }
    let out = read_schedule(link).await;
    if !out.is_empty() {
        *SCHEDULE.lock().unwrap() = Some((Instant::now(), out.clone()));
    }
    out
}

/// [`schedule`] off the game, every time.
async fn read_schedule(link: &GameLink) -> Vec<[u32; 2]> {
    let s = &surface().live_arena.schedule;
    let minute_of = |d: &Value| -> Option<u32> {
        let h = member(d, &s.hour)?.as_u64()?;
        let m = member(d, &s.minute)?.as_u64()?;
        u32::try_from(h * 60 + m).ok()
    };
    let mut out = Vec::new();
    for i in 0..8 {
        let at = |f: &str| format!("{}.#{i}.{f}", s.periods);
        // The open and the close of one session together: one wait, not two.
        let (open, close) = (at(&s.open), at(&s.close));
        let (Ok(o), Ok(c)) =
            tokio::join!(link.appmodel_inspect_quiet(&open), link.appmodel_inspect_quiet(&close),)
        else {
            break;
        };
        let (Some(o), Some(c)) = (minute_of(&o), minute_of(&c)) else { break };
        out.push([o, c]);
    }
    out
}

/// Opens the Live Arena screen unless it is up.
pub async fn ensure_open(link: &GameLink) -> LinkResult<()> {
    let l = &surface().live_arena;
    if link.context_inspect_quiet(&l.dialog, None).await.is_ok() {
        return Ok(());
    }
    // An ad or offer over the town shadows the screen it opens.
    let _ = link.overlay_close_all().await;
    link.navigate(&l.screen).await?;
    if wait_open(link, &l.dialog, Duration::from_secs(10)).await {
        // The screen's own contexts fill a moment after the dialog shows.
        sleep(Duration::from_millis(800)).await;
        return Ok(());
    }
    Err(crate::refused("liveArena", UiMsg::new(app_messages::LIVE_ARENA_DID_NOT_OPEN)))
}

async fn quest(link: &GameLink, at: &str) -> LiveQuest {
    let l = &surface().live_arena;
    LiveQuest {
        progress: get_string(link, &l.dialog, &format!("{at}/{}", l.quest_progress))
            .await
            .unwrap_or_default(),
        ready: int_of(getter(link, &l.dialog, &format!("{at}/{}", l.quest_state)).await)
            == Some(l.reward_ready),
    }
}

/// The daily-wins stages' states, in order (1, 3 and 5 wins).
async fn stage_states(link: &GameLink) -> Vec<Option<i64>> {
    let l = &surface().live_arena;
    let mut out = Vec::new();
    for i in 0..8 {
        let at = format!("{}/#{i}", l.daily_wins);
        if link.context_inspect_quiet(&l.dialog, Some(&at)).await.is_err() {
            break;
        }
        out.push(int_of(getter(link, &l.dialog, &format!("{at}/{}", l.stage_state)).await));
    }
    out
}

/// The screen as it stands. Opens it first. A read.
pub async fn state(link: &GameLink) -> LinkResult<LiveArenaState> {
    ensure_open(link).await?;
    let l = &surface().live_arena;
    let timer = get_string(link, &l.dialog, &l.schedule_timer).await.unwrap_or_default();
    let daily_battles = quest(link, &l.daily_quest).await;
    let wins = quest(link, &l.regular_quest).await;
    let stages = stage_states(link).await;
    let ready = [daily_battles.ready, wins.ready].iter().filter(|r| **r).count() as u32
        + stages.iter().filter(|s| **s == Some(l.reward_ready)).count() as u32;
    Ok(LiveArenaState {
        open: get_bool(link, &l.dialog, &l.schedule_active).await.unwrap_or(false),
        timer_secs: countdown_secs(&timer, &surface().arena.board.countdown_units),
        timer,
        tokens: link.resources().await.ok().and_then(|m| m.get(&l.tokens).copied()),
        daily_battles,
        wins,
        ready,
        periods: schedule(link).await,
    })
}

/// Collects every quest reward that is ready — the day's five battles, the
/// wins chest, each daily-wins stage — and with `season` the season's
/// milestone rewards and its repeatable chest. The number collected.
pub async fn claim(link: &GameLink, season: bool) -> LinkResult<u32> {
    ensure_open(link).await?;
    let l = &surface().live_arena;
    let mut n = 0;
    // One reward collected: counted, and a moment for its animation.
    let collect = |at: String, method: &'static str| async move {
        link.context_call(&l.dialog, Some(&at), method, None).await?;
        sleep(Duration::from_millis(1500)).await;
        LinkResult::Ok(())
    };
    for at in [&l.daily_quest, &l.regular_quest] {
        if quest(link, at).await.ready {
            collect(at.clone(), l.quest_claim.as_str()).await?;
            n += 1;
        }
    }
    for (i, s) in stage_states(link).await.into_iter().enumerate() {
        if s == Some(l.reward_ready) {
            collect(format!("{}/#{i}", l.daily_wins), l.stage_claim.as_str()).await?;
            n += 1;
        }
    }
    if season {
        for list in &l.milestones {
            for i in 0..32 {
                let at = format!("{list}/#{i}");
                if link.context_inspect_quiet(&l.dialog, Some(&at)).await.is_err() {
                    break;
                }
                let state = format!("{at}/{}", l.milestone_state);
                if int_of(getter(link, &l.dialog, &state).await) == Some(l.reward_ready) {
                    collect(at.clone(), l.milestone_claim.as_str()).await?;
                    n += 1;
                    let after = int_of(getter(link, &l.dialog, &state).await);
                    verify!("live arena season milestone {at} collected, state now {after:?}");
                }
            }
        }
        let ready = format!("{}/{}", l.season_chest, l.season_chest_ready);
        if get_bool(link, &l.dialog, &ready).await == Some(true) {
            collect(l.season_chest.clone(), l.season_chest_claim.as_str()).await?;
            n += 1;
            let still = get_bool(link, &l.dialog, &ready).await;
            verify!("live arena season chest collected, still ready {still:?}");
        }
    }
    // A chest may show what it gave over the screen.
    if n > 0 {
        let _ = link.overlay_close_all().await;
    }
    Ok(n)
}

/// A refill while no token is left: a held one first, else bought for at
/// most `max_gems` — `arena::refill` on this screen.
pub async fn refill(
    link: &GameLink,
    max_gems: i64,
    held_within: Option<Duration>,
) -> LinkResult<RefillOutcome> {
    ensure_open(link).await?;
    let l = &surface().live_arena;
    let counters = &surface().arena.refill.counters;
    refill_at(link, &l.dialog, counters, &l.tokens, l.token_resource, max_gems, held_within).await
}

/// Presses of Find Opponent before a search that never opens counts as none.
const FIND_PRESSES: usize = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum FindOutcome {
    /// An opponent: the draft is open.
    Draft,
    /// No opponent within the wait; the search was cancelled.
    NoOpponent,
    /// The window is closed, or the search would not start.
    NotOpen,
    /// No token: the press opened the game's refill window (closed again).
    NoTokens,
    /// The press opened the Win Streak sign-up instead (between seasons) and
    /// `sign_up` was off: closed again, nothing spent.
    SignUpNeeded,
    /// Signed up, yet the next press opened the sign-up again (no ticket?).
    SignUpFailed,
}

/// What one press of Find Opponent opened.
enum Press {
    Searching,
    /// The Win Streak sign-up, by its view name.
    SignUp(String),
    Nothing,
}

/// The Win Streak sign-up overlay's view name while it is up. Matched by its
/// context type: the view name itself was never read live.
async fn sign_up_view(link: &GameLink) -> Option<String> {
    let want = &surface().live_arena.win_streak_register_context;
    link.views()
        .await
        .ok()?
        .into_iter()
        .find(|v| v.context.as_deref() == Some(want.as_str()))
        .map(|v| v.name)
}

/// Watches up to `wait` for what a press opened: the search (or the draft
/// straight away), or the Win Streak sign-up.
async fn after_press(link: &GameLink, wait: Duration) -> Press {
    let l = &surface().live_arena;
    let until = Instant::now() + wait;
    loop {
        if link.context_inspect_quiet(&l.matchmaking_dialog, None).await.is_ok()
            || link.context_inspect_quiet(&l.draft_dialog, None).await.is_ok()
        {
            return Press::Searching;
        }
        if let Some(view) = sign_up_view(link).await {
            return Press::SignUp(view);
        }
        if Instant::now() >= until {
            return Press::Nothing;
        }
        sleep(Duration::from_millis(300)).await;
    }
}

/// Presses Find Opponent (spends a token) and waits up to `wait` for the
/// draft. The window must be open and a token held — the caller checks.
/// Where the press opens the Win Streak sign-up, `sign_up` presses its Sign
/// Up (one Win Streak ticket) and searches again; off, the search ends.
pub async fn find(link: &GameLink, wait: Duration, sign_up: bool) -> LinkResult<FindOutcome> {
    ensure_open(link).await?;
    let l = &surface().live_arena;
    if get_bool(link, &l.dialog, &l.schedule_active).await != Some(true) {
        return Ok(FindOutcome::NotOpen);
    }
    // A press right after a result or a collected reward can land while the
    // screen still animates and do nothing (met live: the token
    // stayed). Nothing opened = nothing spent, so it is pressed again.
    // With no token the press opens the game's refill window instead — and
    // the token count reads late right after a battle, so the caller's read
    // cannot be trusted to have caught it (met live).
    let refill_overlay = &surface().arena.refill.overlay;
    let mut searching = false;
    let mut signed_up = false;
    for _ in 0..FIND_PRESSES {
        let _ = link.overlay_close_all().await;
        link.context_call(&l.dialog, Some(&l.battle_tab), &l.find, None).await?;
        match after_press(link, Duration::from_secs(9)).await {
            Press::Searching => {
                searching = true;
                break;
            }
            // Between seasons the game asks for the Win Streak sign-up first
            // (met live) and searches for nobody until it has it.
            Press::SignUp(view) => {
                if !sign_up || signed_up {
                    let _ = link.overlay_close_all().await;
                    return Ok(if signed_up {
                        FindOutcome::SignUpFailed
                    } else {
                        FindOutcome::SignUpNeeded
                    });
                }
                link.context_call(&view, None, &l.win_streak_register, None).await?;
                signed_up = true;
                // The overlay lingers a moment after Register (met live):
                // read at once, it looked like a second ask and
                // the leg ended as "sign-up failed" though the sign-up took.
                for _ in 0..20 {
                    if sign_up_view(link).await.is_none() {
                        break;
                    }
                    sleep(Duration::from_millis(250)).await;
                }
                // Whether the search starts by itself after Sign Up was never
                // seen: a moment to tell, else the next press asks for it.
                let next = after_press(link, Duration::from_secs(3)).await;
                verify!(
                    "live arena win streak signed up — search started on its own: {}",
                    matches!(next, Press::Searching)
                );
                if matches!(next, Press::Searching) {
                    searching = true;
                    break;
                }
                continue;
            }
            Press::Nothing => {}
        }
        if link.context_inspect_quiet(refill_overlay, None).await.is_ok() {
            let _ = link.overlay_close_all().await;
            return Ok(FindOutcome::NoTokens);
        }
    }
    if !searching {
        return Ok(FindOutcome::NotOpen);
    }
    // The draft, or the search called off (`cancel_search`, the routine's
    // Stop): the matchmaking dialog gone with no draft after it. The game
    // can match an opponent while the call-off lands — then the draft opens
    // anyway, and that is the answer.
    let until = Instant::now() + wait;
    while Instant::now() < until {
        if link.context_inspect_quiet(&l.draft_dialog, None).await.is_ok() {
            return Ok(FindOutcome::Draft);
        }
        if link.context_inspect_quiet(&l.matchmaking_dialog, None).await.is_err() {
            if wait_open(link, &l.draft_dialog, Duration::from_secs(3)).await {
                return Ok(FindOutcome::Draft);
            }
            verify!("live arena search ended without a draft (no opponent)");
            return Ok(FindOutcome::NoOpponent);
        }
        sleep(Duration::from_millis(300)).await;
    }
    if cancel_search(link).await? {
        wait_gone(link, &l.matchmaking_dialog).await;
    }
    // ponytail: the game's own "no match found" box is answered with Cancel
    // where it has one; its exact buttons were never met live.
    let answered =
        crate::message_box::answer_if_open(link, crate::message_box::Answer::Cancel).await;
    let screens =
        link.views().await.ok().map(|v| v.into_iter().map(|v| v.name).collect::<Vec<_>>());
    verify!(
        "live arena search timed out — no-match box answered {answered:?}, screens now {screens:?}"
    );
    Ok(FindOutcome::NoOpponent)
}

/// Calls off a search under way (the game's Cancel on the matchmaking
/// dialog); a `find` waiting on it then answers. The game may have matched
/// an opponent already: `find` answers `Draft` then. False when no search
/// was up.
pub async fn cancel_search(link: &GameLink) -> LinkResult<bool> {
    let l = &surface().live_arena;
    if link.context_inspect_quiet(&l.matchmaking_dialog, None).await.is_err() {
        return Ok(false);
    }
    link.context_call(&l.matchmaking_dialog, None, &l.matchmaking_cancel, None).await?;
    Ok(true)
}

/// What the leg decided before the search, in priority order.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftPlan {
    /// Our champions (hero ids) to pick, first first.
    pub pool: Vec<i64>,
    /// Their champions (grade-free type ids) to ban, the first they hold.
    pub bans: Vec<i64>,
    /// Our champions (hero ids) to lead, the first still in play.
    pub leaders: Vec<i64>,
    /// IF … THEN pick, ban or lead: each phase checks its own calls ahead of
    /// its order (`pool`, `bans`, `leaders`).
    #[serde(default)]
    pub calls: Vec<DraftCall>,
    /// A team that picks by ROLES (src/liveRoles.ts): checked after the pick
    /// calls and ahead of `pool`, top role first ([`role_pick`]).
    #[serde(default)]
    pub roles: Vec<DraftRole>,
    /// How the roles share the places: false = the top role takes its whole
    /// count first; true = one of each role first, then a second of each.
    #[serde(default)]
    pub roles_each: bool,
}

/// One role of the team: up to `count` of its members `ids` (hero ids,
/// most wanted first) are picked.
#[derive(Debug, Clone, Deserialize)]
pub struct DraftRole {
    pub count: usize,
    pub ids: Vec<i64>,
}

/// The next pick a team by roles wants, and the role it is for: the roles
/// top to bottom, each owed its count less the champions of it already
/// picked; the first role that is owed one gives its first member `free`
/// allows. A champion counts for one role, never for two: the role that
/// picked her (`role_of`, hero id → role index), else — a draft call's pick
/// or the game's — the first role that lists her and still owes one. With
/// `each`, the roles go round by round instead: every role owed its first
/// gets it before any role gets its second. None: every role has its
/// count, or none that is owed one has a member free — the pool decides.
pub fn role_pick(
    roles: &[DraftRole],
    each: bool,
    picked: &[i64],
    role_of: &HashMap<i64, usize>,
    free: impl Fn(i64) -> bool,
) -> Option<(i64, usize)> {
    let own = |h: &i64| role_of.get(h).filter(|r| **r < roles.len());
    let mut counted: Vec<i64> = picked.iter().copied().filter(|h| own(h).is_some()).collect();
    let mut have: Vec<usize> =
        (0..roles.len()).map(|r| picked.iter().filter(|h| own(h) == Some(&r)).count()).collect();
    for (role, n) in roles.iter().zip(have.iter_mut()) {
        for h in &role.ids {
            if *n < role.count && picked.contains(h) && !counted.contains(h) {
                counted.push(*h);
                *n += 1;
            }
        }
    }
    let first_free = |(r, role): (usize, &DraftRole)| {
        role.ids.iter().copied().find(|h| !picked.contains(h) && free(*h)).map(|h| (h, r))
    };
    if !each {
        return roles
            .iter()
            .enumerate()
            .filter(|(r, role)| have[*r] < role.count)
            .find_map(first_free);
    }
    let rounds = roles.iter().map(|r| r.count).max().unwrap_or(0);
    (0..rounds).find_map(|round| {
        roles
            .iter()
            .enumerate()
            .filter(|(r, role)| have[*r] <= round && round < role.count)
            .find_map(first_free)
    })
}

/// One draft call of the team (`TeamBattle.live.calls`): its lines all hold
/// (`or`: any of them), so in its phase (`then`) the first of `ids` that can
/// be is picked or made leader (hero ids) or banned (grade-free type ids).
#[derive(Debug, Clone, Deserialize)]
pub struct DraftCall {
    #[serde(default)]
    pub or: bool,
    pub lines: Vec<DraftLine>,
    pub then: StepKind,
    pub ids: Vec<i64>,
}

/// A champion a line names; the team's own ref carries more, read here
/// only by its grade-free type id.
#[derive(Debug, Clone, Deserialize)]
pub struct DraftChamp {
    pub type_id: i64,
}

/// One line of a call; a line naming champions holds for any of them.
#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "k", rename_all = "camelCase")]
pub enum DraftLine {
    TheyPicked {
        champs: Vec<DraftChamp>,
        #[serde(default)]
        not: bool,
    },
    WePicked {
        champs: Vec<DraftChamp>,
        #[serde(default)]
        not: bool,
    },
    /// Their ban took one of these of ours out.
    TheyBanned {
        champs: Vec<DraftChamp>,
        #[serde(default)]
        not: bool,
    },
    WeFirst {
        #[serde(default)]
        not: bool,
    },
    TheirPoints {
        cmp: Cmp,
        value: i64,
    },
    PickNo {
        cmp: Cmp,
        value: i64,
    },
}

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Cmp {
    Gt,
    Lt,
    Eq,
}

impl Cmp {
    fn holds(self, a: i64, b: i64) -> bool {
        match self {
            Cmp::Gt => a > b,
            Cmp::Lt => a < b,
            Cmp::Eq => a == b,
        }
    }
}

/// What a call's lines are checked against, at one turn of ours.
struct DraftNow<'a> {
    theirs: &'a [i64],
    /// Our picks so far, grade-free type ids.
    ours: &'a [i64],
    /// Unknown until the first pick turn is seen.
    we_first: Option<bool>,
    their_points: Option<i64>,
    /// Which of our five this pick is, 1-based; None outside a pick turn.
    pick_no: Option<i64>,
    /// The champion of ours they banned (grade-free type id); None until seen.
    their_ban: Option<i64>,
}

impl DraftLine {
    /// None: the draft does not say yet (who picks first, their points,
    /// their ban), or the line does not ask in this phase (a pick number).
    fn holds(&self, now: &DraftNow) -> Option<bool> {
        let any =
            |champs: &[DraftChamp], of: &[i64]| champs.iter().any(|c| of.contains(&c.type_id));
        Some(match self {
            DraftLine::TheyPicked { champs, not } => any(champs, now.theirs) != *not,
            DraftLine::WePicked { champs, not } => any(champs, now.ours) != *not,
            DraftLine::TheyBanned { champs, not } => any(champs, &[now.their_ban?]) != *not,
            DraftLine::WeFirst { not } => now.we_first? != *not,
            DraftLine::TheirPoints { cmp, value } => cmp.holds(now.their_points?, *value),
            DraftLine::PickNo { cmp, value } => cmp.holds(now.pick_no?, *value),
        })
    }
}

impl DraftCall {
    /// A call fires only on lines that read: an unread line never holds.
    fn fires(&self, now: &DraftNow) -> bool {
        if self.lines.is_empty() {
            return false;
        }
        let mut each = self.lines.iter().map(|l| l.holds(now) == Some(true));
        if self.or {
            each.any(|x| x)
        } else {
            each.all(|x| x)
        }
    }
}

/// The calls of `then`'s phase that fire now, with their index, in order.
fn firing<'a>(
    plan: &'a DraftPlan,
    then: StepKind,
    now: &'a DraftNow<'a>,
) -> impl Iterator<Item = (usize, &'a DraftCall)> + 'a {
    plan.calls.iter().enumerate().filter(move |(_, c)| c.then == then && c.fires(now))
}
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftOutcome {
    /// Our five, hero ids, as the draft ended.
    pub ours: Vec<i64>,
    /// Theirs, grade-free type ids.
    pub theirs: Vec<i64>,
    /// The champion of theirs banned (type id) — by us, or the game for us.
    pub banned: Option<i64>,
    /// Our leader (hero id) — ours, or the game's choice.
    pub leader: Option<i64>,
    /// Their ban: the champion of ours (hero id) they took out.
    pub their_ban: Option<i64>,
    /// Their leader (grade-free type id).
    pub their_leader: Option<i64>,
    /// Pick turns the game filled for us (a turn we could not fill).
    pub picks_by_game: u32,
    /// The calls that fired (their index in the plan), in the order they acted.
    pub fired: Vec<usize>,
    /// We picked first; None = never seen.
    pub we_first: Option<bool>,
    /// Every pick, ban and leader of both sides, in the order seen.
    pub steps: Vec<DraftStep>,
    /// Both sides as the draft opened.
    pub us: DraftSide,
    pub them: DraftSide,
    /// The league's id, as the draft names it.
    pub league: Option<i64>,
}

/// One side as the draft opened: who, and the points before the battle.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftSide {
    /// The opponent's user id (ours is left out: the app knows it).
    pub user_id: Option<i64>,
    pub name: Option<String>,
    pub level: Option<i64>,
    /// Live Arena points, and the season's.
    pub points: Option<i64>,
    pub season_points: Option<i64>,
    /// Their clan; None without one (or for us).
    pub clan: Option<DraftClan>,
    /// How often they finished first, ever and this season.
    pub first_places: Option<i64>,
    pub first_places_season: Option<i64>,
    /// Their account's power.
    pub account_power: Option<i64>,
    /// Their Live Arena wins and losses, ever and this season.
    pub wins: Option<i64>,
    pub losses: Option<i64>,
    pub season_wins: Option<i64>,
    pub season_losses: Option<i64>,
}

/// A clan as the draft shows it: power and rank are the game's own display
/// strings ('838.17M', '441').
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftClan {
    pub name: String,
    pub tag: String,
    pub level: Option<i64>,
    pub power: String,
    pub rank: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum StepKind {
    Pick,
    Ban,
    Lead,
}

/// Where a step of OURS came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "k", rename_all = "camelCase")]
pub enum StepBy {
    /// A draft call of the plan fired (its index).
    Call { i: usize },
    /// The plan's order: pool, bans or leaders (its index).
    Order { i: usize },
    /// None of the plan's could: the roster's own (power) order.
    Roster,
    /// The turn ran out and the game chose.
    Game,
}

/// One pick, ban or leader as the draft showed it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftStep {
    pub kind: StepKind,
    /// Our step: our pick, our ban (of theirs), our leader.
    pub ours: bool,
    /// The champion: a hero id where it is ours (picked, led, or banned by
    /// them), else 0.
    pub hero_id: i64,
    /// Grade-free type id.
    pub type_id: Option<i64>,
    /// When it showed, ms after the draft opened.
    pub at_ms: u64,
    /// Ours only.
    pub by: Option<StepBy>,
}

/// One roster row of the draft.
struct Row {
    index: usize,
    hero_id: i64,
    type_id: Option<i64>,
    state: Option<i64>,
}

async fn rows(link: &GameLink) -> LinkResult<Vec<Row>> {
    let l = &surface().live_arena;
    let p = &surface().heroes_selection.picking;
    let avatars = format!("{}/#*/{}", l.rows, p.row_avatar_path);
    let states = format!("{}/#*", l.rows);
    let fields = [
        p.row_hero_id_field.as_str(),
        p.row_hero_type_id_field.as_str(),
        p.row_state_field.as_str(),
    ];
    let op = BatchOp::inspect_many_fields(&l.draft_dialog, &[avatars, states], &fields);
    let reply = link.batch(std::slice::from_ref(&op)).await?.into_iter().next().unwrap_or_default();
    let got = gamelink::take_results(gamelink::reply(op.route, &reply)?);
    let mut out = Vec::new();
    for index in 0.. {
        let at = format!("{}/#{index}", l.rows);
        let Some(row) = got.get(&at) else { break };
        let avatar = got.get(&format!("{at}/{}", p.row_avatar_path));
        let Some(hero_id) = avatar.and_then(|a| field_i32(a, &p.row_hero_id_field)) else {
            continue;
        };
        out.push(Row {
            index,
            hero_id,
            type_id: avatar.and_then(|a| field_i32(a, &p.row_hero_type_id_field)),
            state: field_i32(row, &p.row_state_field),
        });
    }
    Ok(out)
}

/// One squad as the draft shows it.
#[derive(Default)]
struct Squad {
    /// The filled slots: (slot index, hero id, grade-free type id), in slot order.
    slots: Vec<(usize, i64, Option<i64>)>,
    /// The slot that leads, and the one banned.
    leader: Option<usize>,
    banned: Option<usize>,
}

impl Squad {
    fn is_empty(&self) -> bool {
        self.slots.is_empty()
    }
    fn at(&self, slot: Option<usize>) -> Option<(i64, Option<i64>)> {
        let s = slot?;
        self.slots.iter().find(|x| x.0 == s).map(|x| (x.1, x.2))
    }
}

/// A Nullable<Int32> field off a dump: 0 while unset, else 1 | value << 32.
fn nullable_i32(dump: &Value, name: &str) -> Option<usize> {
    let raw = crate::dump::field_i64(dump, name)?;
    (raw & 0xFF != 0).then_some((raw >> 32) as usize)
}

async fn squad(link: &GameLink, squad: &str) -> Squad {
    let l = &surface().live_arena;
    let p = &surface().heroes_selection.picking;
    let base = format!("{squad}/{}", l.slots);
    let paths = [squad.to_owned(), format!("{base}/#*"), format!("{base}/#*/{}", l.slot_avatar)];
    let fields = [
        l.slot_hero_id.as_str(),
        p.row_hero_type_id_field.as_str(),
        l.leader_slot.as_str(),
        l.banned_slot.as_str(),
    ];
    let op = BatchOp::inspect_many_fields(&l.draft_dialog, &paths, &fields);
    let Ok(reply) = link.batch(std::slice::from_ref(&op)).await else { return Squad::default() };
    let Some(reply) = reply.into_iter().next() else { return Squad::default() };
    let got: HashMap<String, Value> = match gamelink::reply(op.route, &reply) {
        Ok(v) => gamelink::take_results(v),
        Err(_) => return Squad::default(),
    };
    let mut out = Squad::default();
    if let Some(s) = got.get(squad) {
        out.leader = nullable_i32(s, &l.leader_slot);
        out.banned = nullable_i32(s, &l.banned_slot);
    }
    for i in 0.. {
        let at = format!("{base}/#{i}");
        let Some(slot) = got.get(&at) else { break };
        let Some(hero) = field_i32(slot, &l.slot_hero_id).filter(|h| *h > 0) else { continue };
        let ty = got
            .get(&format!("{at}/{}", l.slot_avatar))
            .and_then(|a| field_i32(a, &p.row_hero_type_id_field));
        out.slots.push((i, hero, ty));
    }
    out
}

/// A Double field's raw bits (the dump's `i64`) as a whole power; None for
/// none.
fn power_of_bits(bits: i64) -> Option<i64> {
    let p = f64::from_bits(bits as u64);
    (p.is_finite() && p >= 1.0).then(|| p.round() as i64)
}

/// The opponent's clan (`_enemyClanComment`); None when they have none.
async fn clan(link: &GameLink) -> Option<DraftClan> {
    let l = &surface().live_arena;
    let d = &l.draft_dialog;
    let at = |f: &str| format!("{}/{f}", l.enemy_clan);
    let name = get_string(link, d, &at(&l.clan_name)).await.unwrap_or_default();
    if name.is_empty() {
        return None;
    }
    Some(DraftClan {
        name,
        tag: get_string(link, d, &at(&l.clan_tag)).await.unwrap_or_default(),
        level: int_of(getter(link, d, &at(&l.clan_level)).await),
        power: get_string(link, d, &at(&l.clan_power)).await.unwrap_or_default(),
        rank: get_string(link, d, &at(&l.clan_rank)).await.unwrap_or_default(),
    })
}

/// Both sides as the draft opened (`_draftReadComment`). Reads only.
async fn sides(link: &GameLink) -> (DraftSide, DraftSide, Option<i64>) {
    let l = &surface().live_arena;
    let d = &l.draft_dialog;
    let dump = link.context_inspect_quiet(d, None).await.ok();
    let f = |name: &str| dump.as_ref().and_then(|v| crate::dump::field_i64(v, name));
    let us = DraftSide {
        points: f(&l.player_points),
        season_points: f(&l.player_season_points),
        ..Default::default()
    };
    // Their user note: id, account power, Live Arena record (`_enemyNoteComment`).
    let note = link.context_inspect_quiet(d, Some(&l.enemy_user)).await.ok();
    let n32 = |name: &str| note.as_ref().and_then(|v| field_i32(v, name));
    let them = DraftSide {
        user_id: note.as_ref().and_then(|v| crate::dump::field_i64(v, &l.enemy_user_id)),
        account_power: note
            .as_ref()
            .and_then(|v| crate::dump::field_i64(v, &l.note_total_power))
            .and_then(power_of_bits),
        wins: n32(&l.note_la_wins),
        losses: n32(&l.note_la_losses),
        season_wins: n32(&l.note_season_wins),
        season_losses: n32(&l.note_season_losses),
        name: get_string(link, d, &l.enemy_name).await,
        level: int_of(getter(link, d, &l.enemy_level).await),
        points: f(&l.enemy_points),
        season_points: f(&l.enemy_season_points),
        clan: clan(link).await,
        first_places: int_of(getter(link, d, &l.enemy_first_places).await),
        first_places_season: int_of(getter(link, d, &l.enemy_first_places_season).await),
    };
    (us, them, f(&l.league).map(|v| v & 0xFFFF_FFFF))
}

async fn can_confirm(link: &GameLink) -> bool {
    let l = &surface().live_arena;
    get_bool(link, &l.draft_dialog, &l.can_confirm).await == Some(true)
}

async fn confirm(link: &GameLink) -> LinkResult<()> {
    let l = &surface().live_arena;
    link.context_call(&l.draft_dialog, Some(&l.phase_path), &l.confirm, None).await
}

/// How often the draft loop looks again.
const DRAFT_POLL: Duration = Duration::from_millis(400);
/// How long a step that should land (a toggle, a selection) is watched
/// before it counts as refused, and how often it is looked at meanwhile.
const LAND_WATCH: Duration = Duration::from_secs(1);
const LAND_POLL: Duration = Duration::from_millis(150);
/// Refusals of one ban candidate before the ban gives way to the next.
const BAN_REFUSALS: u32 = 3;
/// How long a turn of ours is left to settle before it is answered: the
/// turn flag turns ours before the game takes a pick, a ban or a leader,
/// and a click that early often does nothing.
const TURN_SETTLE: Duration = Duration::from_secs(1);

/// Asks `landed` at once, then every [`LAND_POLL`], until it answers true
/// or [`LAND_WATCH`] has passed.
async fn watch<F: std::future::Future<Output = bool>>(mut landed: impl FnMut() -> F) -> bool {
    let until = Instant::now() + LAND_WATCH;
    loop {
        if landed().await {
            return true;
        }
        if Instant::now() >= until {
            return false;
        }
        sleep(LAND_POLL).await;
    }
}

/// Selects `hero_id` in `squad` (a ban or the leader). Confirm can light a
/// moment after the selection lands, so it is watched.
async fn select(link: &GameLink, squad: &str, hero_id: i64) -> bool {
    let l = &surface().live_arena;
    let args = format!("dp:{}|{squad};i:{hero_id}", l.draft_dialog);
    link.context_call_args(&l.draft_dialog, Some(&l.phase_path), &l.select_slot, &args, None)
        .await
        .is_ok()
        && watch(|| can_confirm(link)).await
}

/// Whether roster row `index` reads selected — that row alone. A read that
/// fails reads as not yet: one bad answer must not end the draft.
async fn row_is_selected(link: &GameLink, index: usize) -> bool {
    let l = &surface().live_arena;
    let p = &surface().heroes_selection.picking;
    let at = format!("{}/#{index}", l.rows);
    let op = BatchOp::inspect_many_fields(
        &l.draft_dialog,
        std::slice::from_ref(&at),
        &[p.row_state_field.as_str()],
    );
    let Ok(reply) = link.batch(std::slice::from_ref(&op)).await else { return false };
    let Some(reply) = reply.into_iter().next() else { return false };
    let Ok(got) = gamelink::reply(op.route, &reply).map(gamelink::take_results) else {
        return false;
    };
    got.get(&at).and_then(|r| field_i32(r, &p.row_state_field)) == Some(p.states.selected)
}

/// A pick toggled but not yet seen to land. `rowToggle` is a TOGGLE (SSOT
/// `heroesSelection._pickingComment`): toggled again after it lands late, it
/// takes the champion back out. So the next try watches it once more before
/// anything is toggled, and only one still idle after that is lost.
#[derive(Clone, Copy)]
struct Pending {
    index: usize,
    hero_id: i64,
    why: StepBy,
    /// The role it was picked for (`role_pick`); None = not by a role.
    role: Option<usize>,
}

/// A pick that took: ours now, a role behind it has her, and a call behind
/// it counts as fired — here, once, so a retried try never counts it twice.
fn took(
    p: Pending,
    picked: &mut Vec<i64>,
    fired: &mut Vec<usize>,
    role_of: &mut HashMap<i64, usize>,
) {
    if let StepBy::Call { i } = p.why {
        fired.push(i);
    }
    if let Some(r) = p.role {
        role_of.insert(p.hero_id, r);
    }
    picked.push(p.hero_id);
}

/// The squad is the truth again — the game filled a turn of ours, or the
/// player had the draft: a pick it does not show is not ours, and a call
/// behind one never fired (the ban's and the leader's, `steps`, stand), and
/// no role has her. An unread squad changes nothing.
fn resync(
    mine: &Squad,
    picked: &mut Vec<i64>,
    by: &mut HashMap<i64, StepBy>,
    role_of: &mut HashMap<i64, usize>,
    steps: (Option<StepBy>, Option<StepBy>),
    fired: &mut Vec<usize>,
) {
    if mine.is_empty() {
        return;
    }
    *picked = mine.slots.iter().map(|x| x.1).collect();
    by.retain(|h, _| picked.contains(h));
    role_of.retain(|h, _| picked.contains(h));
    let (ban_by, lead_by) = steps;
    fired.retain(|i| {
        by.values().chain(&ban_by).chain(&lead_by).any(|b| *b == StepBy::Call { i: *i })
    });
}

/// One pick turn: the pick calls that fire, the plan's pool in order, then
/// the roster's own (power) order, until the turn is full. True when it was confirmed. A toggle that
/// did not land is left in `pending` for the next try ([`Pending`]).
async fn pick_turn(
    link: &GameLink,
    plan: &DraftPlan,
    picked: &mut Vec<i64>,
    now: (&[i64], Option<bool>, Option<i64>),
    fired: &mut Vec<usize>,
    by: &mut HashMap<i64, StepBy>,
    role_of: &mut HashMap<i64, usize>,
    pending: &mut Option<Pending>,
) -> LinkResult<bool> {
    let l = &surface().live_arena;
    let idle = surface().heroes_selection.picking.states.idle;
    // The last try's toggle: landed late, it is a pick; still idle, it is
    // lost, and its row may be chosen again.
    if let Some(p) = pending.take() {
        if watch(|| row_is_selected(link, p.index)).await {
            took(p, picked, fired, role_of);
        } else {
            by.remove(&p.hero_id);
        }
    }
    let rows = rows(link).await?;
    let by_hero: HashMap<i64, &Row> = rows.iter().map(|r| (r.hero_id, r)).collect();
    // A second copy of a champion type would be locked by the duplicates
    // rule — the first copy stands for both.
    let mut types: Vec<i64> =
        picked.iter().filter_map(|h| by_hero.get(h).and_then(|r| r.type_id)).collect();
    let free = |row: &Row, picked: &[i64], types: &[i64]| {
        row.state == Some(idle)
            && !picked.contains(&row.hero_id)
            && !row.type_id.is_some_and(|t| types.contains(&t))
    };
    while !can_confirm(link).await {
        // Asked again before EACH pick: the second pick of a turn sees the
        // first (`pickNo`, `wePicked`).
        let state = DraftNow {
            theirs: now.0,
            ours: &types,
            we_first: now.1,
            their_points: now.2,
            pick_no: Some(picked.len() as i64 + 1),
            their_ban: None,
        };
        // The first call that fires and names a member still free.
        let call = firing(plan, StepKind::Pick, &state).find_map(|(i, c)| {
            c.ids
                .iter()
                .filter_map(|h| by_hero.get(h))
                .find(|row| free(row, picked, &types))
                .map(|row| (i, *row))
        });
        // Then the roles: the first one still owed a champion picks its
        // first member that is free. It stands in the pool too; its place
        // there names it.
        let by_role = || {
            role_pick(&plan.roles, plan.roles_each, picked, role_of, |h| {
                by_hero.get(&h).is_some_and(|r| free(r, picked, &types))
            })
            .and_then(|(h, role)| {
                let i = plan.pool.iter().position(|x| *x == h).unwrap_or(0);
                by_hero.get(&h).map(|r| (*r, StepBy::Order { i }, Some(role)))
            })
        };
        let row = match call {
            Some((i, row)) => Some((row, StepBy::Call { i }, None)),
            None => by_role().or_else(|| {
                plan.pool
                    .iter()
                    .enumerate()
                    .filter_map(|(i, h)| by_hero.get(h).map(|r| (*r, StepBy::Order { i }, None)))
                    .chain(rows.iter().map(|r| (r, StepBy::Roster, None)))
                    .find(|(r, _, _)| free(r, picked, &types))
            }),
        };
        let Some((row, why, role)) = row else { break };
        by.insert(row.hero_id, why);
        let at = format!("{}/#{}", l.rows, row.index);
        link.context_call(
            &l.draft_dialog,
            Some(&at),
            &surface().heroes_selection.picking.row_toggle,
            None,
        )
        .await?;
        // Right after their pick the toggle can land before the rows take
        // one and do nothing: a pick counts once its row reads selected.
        // One that does not ends the try, pending; the caller asks again.
        let p = Pending { index: row.index, hero_id: row.hero_id, why, role };
        if !watch(|| row_is_selected(link, row.index)).await {
            *pending = Some(p);
            return Ok(false);
        }
        took(p, picked, fired, role_of);
        types.extend(row.type_id);
    }
    if !can_confirm(link).await {
        return Ok(false);
    }
    confirm(link).await?;
    Ok(true)
}

/// THE DRAFT, from the moment it opens to the battle: every turn of ours
/// answered from `plan`. Ends when the draft dialog closes (the battle
/// loads, or the match was called off) or after `limit`.
pub async fn draft(link: &GameLink, plan: &DraftPlan, limit: Duration) -> LinkResult<DraftOutcome> {
    let l = &surface().live_arena;
    let d = &l.draft_dialog;
    let t0 = Instant::now();
    let until = t0 + limit;
    let mut out = DraftOutcome::default();
    let mut picked: Vec<i64> = Vec::new();
    // Where each pick, our ban and our leader came from, as answered; a step
    // the draft shows without one was the game's.
    let mut by: HashMap<i64, StepBy> = HashMap::new();
    // The role each pick by a role was for ([`role_pick`]).
    let mut role_of: HashMap<i64, usize> = HashMap::new();
    let mut ban_by: Option<StepBy> = None;
    let mut lead_by: Option<StepBy> = None;
    // Their slots the step log already holds.
    let mut seen_theirs: Vec<usize> = Vec::new();
    // The turn last answered, so one turn is never answered twice.
    let mut answered: Option<(i64, usize)> = None;
    // The turn last left to settle (`TURN_SETTLE`).
    let mut settled: Option<(i64, usize)> = None;
    // A pick turn of ours tried and not yet answered, and the toggle of its
    // last try that has not been seen to land.
    let mut trying = false;
    let mut pending: Option<Pending> = None;
    // How often the game refused each ban candidate (hero id) this ban turn.
    let mut ban_refused: HashMap<i64, u32> = HashMap::new();
    (out.us, out.them, out.league) = sides(link).await;
    let their_points = out.them.points;
    while Instant::now() < until {
        // The draft closes for the battle; an opponent who left puts the
        // finish overlay over it instead, and the draft stays open.
        if link.context_inspect_quiet(d, None).await.is_err()
            || link.context_inspect_quiet(&l.finish_overlay, None).await.is_ok()
        {
            break;
        }
        let phase = int_of(getter(link, d, &l.phase).await);
        let ours = get_bool(link, d, &l.is_player_turn).await == Some(true);
        let mine = squad(link, &l.our_squad).await;
        let theirs = squad(link, &l.their_squad).await;
        if !mine.is_empty() {
            out.ours = mine.slots.iter().map(|x| x.1).collect();
        }
        if !theirs.is_empty() {
            out.theirs = theirs.slots.iter().filter_map(|x| x.2).collect();
        }
        log_steps(&mut out, &mine, &theirs, t0, &by, (ban_by, lead_by), &mut seen_theirs);
        // Who picks first: whoever holds a champion while the other holds
        // none — or, with both empty, whose turn it is.
        if out.we_first.is_none() && phase == Some(l.phases.pick) {
            out.we_first = match (mine.is_empty(), theirs.is_empty()) {
                (true, true) => Some(ours),
                (true, false) => Some(false),
                (false, true) => Some(true),
                (false, false) => None,
            };
        }
        let turn = phase.map(|p| (p, mine.slots.len()));
        // Held: the turn is the player's. Their picks are the squad's truth,
        // so a resume answers from what they left — the turn still open
        // included; the steps they took log as the game's.
        if link.memory::<Held>().0.load(Ordering::SeqCst) {
            trying = false;
            pending = None;
            resync(&mine, &mut picked, &mut by, &mut role_of, (ban_by, lead_by), &mut out.fired);
            sleep(DRAFT_POLL).await;
            continue;
        }
        // A pick turn still being asked that passed to them ran out: the
        // game filled it. (Not the squad's count: a selection may fill a
        // slot before it is confirmed.) Its squad is now the truth: a
        // selection the timer did not keep is not ours, and a call behind
        // it never fired.
        if trying && !ours {
            out.picks_by_game += 1;
            trying = false;
            pending = None;
            resync(&mine, &mut picked, &mut by, &mut role_of, (ban_by, lead_by), &mut out.fired);
        }
        if !ours || phase.is_none() || turn == answered {
            sleep(DRAFT_POLL).await;
            continue;
        }
        // A turn newly ours waits once, then is read again before it is
        // answered; a turn asked again does not wait a second time.
        if settled != turn {
            settled = turn;
            sleep(TURN_SETTLE).await;
            continue;
        }
        let phase = phase.unwrap_or_default();
        // What the ban and leader turns check their calls against: both
        // sides' picks, and their ban once it shows. No pick is made there,
        // so no pick number.
        let ours_now: Vec<i64> = mine.slots.iter().filter_map(|x| x.2).collect();
        let later = DraftNow {
            theirs: &out.theirs,
            ours: &ours_now,
            we_first: out.we_first,
            their_points,
            pick_no: None,
            their_ban: mine.at(mine.banned).and_then(|x| x.1),
        };
        if phase == l.phases.pick {
            let now = (out.theirs.as_slice(), out.we_first, their_points);
            let ok = pick_turn(
                link,
                plan,
                &mut picked,
                now,
                &mut out.fired,
                &mut by,
                &mut role_of,
                &mut pending,
            )
            .await?;
            // The turn flag can turn ours a moment before the rows take a
            // pick — they still read `disabled`, or a toggle does nothing
            // (a second picker met both, right after their pick). The turn
            // is asked again while it is ours, not given up to the game's
            // timer; a pick that took stays selected and is kept.
            if !ok {
                trying = true;
                sleep(DRAFT_POLL).await;
                continue;
            }
            trying = false;
        } else if phase == l.phases.ban {
            // The ban calls that fire, the plan's bans in order, then their
            // first champion. A refusal
            // is asked again, as a pick is, not given up to the game's timer:
            // the turn flag can turn ours before the slots take a selection,
            // and their squad may not have read yet. Only a champion refused
            // BAN_REFUSALS times gives way to the next, so the early turn
            // flag alone never moves the ban off the plan's choice.
            let held = |ty: &i64| theirs.slots.iter().find(|x| x.2 == Some(*ty)).map(|x| x.1);
            let called = firing(plan, StepKind::Ban, &later).flat_map(|(i, c)| {
                c.ids.iter().filter_map(held).map(move |h| (h, StepBy::Call { i }))
            });
            let planned = plan
                .bans
                .iter()
                .enumerate()
                .filter_map(|(i, b)| held(b).map(|h| (h, StepBy::Order { i })));
            let roster = theirs.slots.first().map(|x| (x.1, StepBy::Roster));
            let mut candidates: Vec<(i64, StepBy)> = called.chain(planned).chain(roster).collect();
            let spent =
                |m: &HashMap<i64, u32>, h: &i64| m.get(h).is_some_and(|n| *n >= BAN_REFUSALS);
            if candidates.iter().all(|(h, _)| spent(&ban_refused, h)) {
                ban_refused.clear();
            }
            candidates.retain(|(h, _)| !spent(&ban_refused, h));
            let Some(&(hero, why)) = candidates.first() else {
                sleep(DRAFT_POLL).await;
                continue;
            };
            if !select(link, &l.their_squad, hero).await {
                *ban_refused.entry(hero).or_default() += 1;
                sleep(DRAFT_POLL).await;
                continue;
            }
            ban_refused.clear();
            confirm(link).await?;
            if let StepBy::Call { i } = why {
                out.fired.push(i);
            }
            ban_by = Some(why);
        } else if phase == l.phases.leader {
            // The lead calls that fire, then the plan's leaders: the first
            // of ours still in play — in the squad, and not the one they
            // banned.
            let called: Vec<(i64, StepBy)> = firing(plan, StepKind::Lead, &later)
                .flat_map(|(i, c)| c.ids.iter().map(move |h| (*h, StepBy::Call { i })))
                .collect();
            let planned = plan.leaders.iter().enumerate().map(|(i, h)| (*h, StepBy::Order { i }));
            let banned = mine.at(mine.banned).map(|x| x.0);
            let mut led = false;
            let mut tried = false;
            for (hero, why) in called.into_iter().chain(planned) {
                if !mine.slots.iter().any(|x| x.1 == hero) || banned == Some(hero) {
                    continue;
                }
                tried = true;
                if select(link, &l.our_squad, hero).await {
                    confirm(link).await?;
                    if let StepBy::Call { i } = why {
                        out.fired.push(i);
                    }
                    lead_by = Some(why);
                    led = true;
                    break;
                }
            }
            // A leader of the plan is in play but none took: asked again.
            if tried && !led {
                sleep(DRAFT_POLL).await;
                continue;
            }
        }
        // Answered or not, the turn is the game's now: an unanswered one
        // runs out and the game fills it.
        answered = turn;
        sleep(DRAFT_POLL).await;
    }
    Ok(out)
}

/// What the squads show that the step log does not hold yet goes in, timed
/// now: picks of either side, both bans, both leaders. Ours carry where
/// they came from (`by`, and the ban's and leader's); a step of ours that
/// was never answered was the game's.
fn log_steps(
    out: &mut DraftOutcome,
    mine: &Squad,
    theirs: &Squad,
    t0: Instant,
    by: &HashMap<i64, StepBy>,
    (ban_by, lead_by): (Option<StepBy>, Option<StepBy>),
    seen_theirs: &mut Vec<usize>,
) {
    let at_ms = t0.elapsed().as_millis() as u64;
    let step = |kind, ours, hero_id, type_id, by: Option<StepBy>| DraftStep {
        kind,
        ours,
        hero_id,
        type_id,
        at_ms,
        by: if ours { by.or(Some(StepBy::Game)) } else { None },
    };
    let has =
        |out: &DraftOutcome, kind, ours| out.steps.iter().any(|s| s.kind == kind && s.ours == ours);
    for &(_, hero, ty) in &mine.slots {
        if !out.steps.iter().any(|s| s.ours && s.kind == StepKind::Pick && s.hero_id == hero) {
            out.steps.push(step(StepKind::Pick, true, hero, ty, by.get(&hero).copied()));
        }
    }
    for &(slot, _, ty) in &theirs.slots {
        if !seen_theirs.contains(&slot) {
            seen_theirs.push(slot);
            out.steps.push(step(StepKind::Pick, false, 0, ty, None));
        }
    }
    if let Some((hero, ty)) = mine.at(mine.banned).filter(|_| !has(out, StepKind::Ban, false)) {
        out.their_ban = Some(hero);
        out.steps.push(step(StepKind::Ban, false, hero, ty, None));
    }
    if let Some((_, ty)) = theirs.at(theirs.banned).filter(|_| !has(out, StepKind::Ban, true)) {
        out.banned = ty;
        out.steps.push(step(StepKind::Ban, true, 0, ty, ban_by));
    }
    if let Some((hero, ty)) = mine.at(mine.leader).filter(|_| !has(out, StepKind::Lead, true)) {
        out.leader = Some(hero);
        out.steps.push(step(StepKind::Lead, true, hero, ty, lead_by));
    }
    if let Some((_, ty)) = theirs.at(theirs.leader).filter(|_| !has(out, StepKind::Lead, false)) {
        out.their_leader = ty;
        out.steps.push(step(StepKind::Lead, false, 0, ty, None));
    }
}

/// A Live Arena battle's result, read on the way out of it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveResult {
    /// Out of time is a plain loss (`battle.finish._timeoutComment`).
    pub won: Option<bool>,
    /// Live Arena points it gave, net.
    pub points: Option<i64>,
}

/// '(+9)' / '(-3)' → 9 / -3.
fn points_of(s: &str) -> Option<i64> {
    s.trim().trim_start_matches('(').trim_end_matches(')').replace('+', "").trim().parse().ok()
}

/// The result screen `screen` (dialog or overlay): its points read, then
/// closed.
async fn close_result(link: &GameLink, screen: &str, won: Option<bool>) -> LinkResult<LiveResult> {
    let l = &surface().live_arena;
    let points = get_string(link, screen, &l.points_delta).await.and_then(|s| points_of(&s));
    link.context_call(screen, None, &l.close, None).await?;
    wait_gone(link, screen).await;
    Ok(LiveResult { won, points })
}

/// One look at the battle, up to `look`: while it runs, Auto is kept on
/// unless `auto` is false (the player has it: Auto is left as they set it);
/// once its result shows, it is read and closed. None = still running.
pub async fn finish(link: &GameLink, look: Duration, auto: bool) -> LinkResult<Option<LiveResult>> {
    let l = &surface().live_arena;
    let fin = &surface().battle.finish;
    let until = Instant::now() + look;
    loop {
        if link.context_inspect_quiet(&l.finish_dialog, None).await.is_ok() {
            let rt = int_of(getter(link, &l.finish_dialog, &fin.result_type_path).await);
            let won = rt.and_then(|v| fin.won_from(v));
            return close_result(link, &l.finish_dialog, won).await.map(Some);
        }
        // The enemy left: an overlay instead of the dialog.
        if link.context_inspect_quiet(&l.finish_overlay, None).await.is_ok() {
            let won = get_bool(link, &l.finish_overlay, &l.overlay_victory).await;
            return close_result(link, &l.finish_overlay, won).await.map(Some);
        }
        if auto && link.battle_hud().await.is_some() {
            let _ = crate::battle_drive::ensure_auto(link).await;
        }
        if Instant::now() >= until {
            return Ok(None);
        }
        sleep(Duration::from_millis(500)).await;
    }
}

#[cfg(test)]
mod tests {
    use super::{
        nullable_i32, points_of, power_of_bits, resync, role_pick, DraftCall, DraftNow, DraftRole,
        Squad, StepBy,
    };
    use std::collections::HashMap;

    /// `role_pick` where no pick so far was a role's (a draft call's, the
    /// game's): each counts for the first role that lists her.
    fn unowned(
        roles: &[DraftRole],
        each: bool,
        picked: &[i64],
        free: impl Fn(i64) -> bool,
    ) -> Option<i64> {
        role_pick(roles, each, picked, &HashMap::new(), free).map(|(h, _)| h)
    }

    fn call(json: &str) -> DraftCall {
        serde_json::from_str(json).expect("a draft call as the app sends it")
    }

    #[test]
    fn roles_pick_top_down_and_a_champion_fills_one_place() {
        let role = |count, ids: &[i64]| DraftRole { count, ids: ids.to_vec() };
        // Damage ×2 of 1,2,3,4; Control ×1 of 5,4; Reviver ×1 of 6.
        let roles = [role(2, &[1, 2, 3, 4]), role(1, &[5, 4]), role(1, &[6])];
        let all = |_: i64| true;
        assert_eq!(unowned(&roles, false, &[], all), Some(1));
        assert_eq!(unowned(&roles, false, &[1], all), Some(2));
        assert_eq!(unowned(&roles, false, &[1, 2], all), Some(5), "Damage has its two");
        // 1 is busy: Damage takes 2 and 3.
        assert_eq!(unowned(&roles, false, &[], |h| h != 1), Some(2));
        assert_eq!(unowned(&roles, false, &[2], |h| h != 1), Some(3));
        // 4 picked for Damage does not count for Control as well.
        assert_eq!(unowned(&roles, false, &[1, 4], all), Some(5));
        // Control short (5 and 4 not free): the next role goes on.
        assert_eq!(unowned(&roles, false, &[1, 2], |h| h != 5 && h != 4), Some(6));
        // Every role has its count: the pool decides.
        assert_eq!(unowned(&roles, false, &[1, 2, 5, 6], all), None);
        // No roles: the pool decides from the first pick.
        assert_eq!(unowned(&[], false, &[], all), None);
    }

    #[test]
    fn roles_one_of_each_first() {
        let role = |count, ids: &[i64]| DraftRole { count, ids: ids.to_vec() };
        // Damage ×2 of 1,2; Healer ×2 of 3,4; Lockout ×1 of 5.
        let roles = [role(2, &[1, 2]), role(2, &[3, 4]), role(1, &[5])];
        let all = |_: i64| true;
        let each = |picked: &[i64]| unowned(&roles, true, picked, all);
        assert_eq!(each(&[]), Some(1));
        assert_eq!(each(&[1]), Some(3), "the Healer before a second damage dealer");
        assert_eq!(each(&[1, 3]), Some(5));
        assert_eq!(each(&[1, 3, 5]), Some(2), "round two");
        assert_eq!(each(&[1, 3, 5, 2]), Some(4));
        assert_eq!(each(&[1, 2, 3, 4, 5]), None);
        // A call took 1 and 2: both count for Damage, the rest still go round.
        assert_eq!(each(&[1, 2]), Some(3));
        // No Lockout free: round one moves on to round two.
        assert_eq!(unowned(&roles, true, &[1, 3], |h| h != 5), Some(2));
        // The top role first, as before.
        assert_eq!(unowned(&roles, false, &[1], all), Some(2));
    }

    #[test]
    fn a_pick_counts_for_the_role_that_made_it() {
        let role = |count, ids: &[i64]| DraftRole { count, ids: ids.to_vec() };
        // Damage ×2 of 1,2,3; Debuffer ×1 of 2,4.
        let roles = [role(2, &[1, 2, 3]), role(1, &[2, 4])];
        let all = |_: i64| true;
        // The Debuffer picked 2: Damage still owes its second.
        let mine = HashMap::from([(1, 0), (2, 1)]);
        assert_eq!(role_pick(&roles, true, &[1, 2], &mine, all), Some((3, 0)));
        // A draft call picked 2: she counts for Damage, the first role that
        // lists her, and the Debuffer is still owed.
        let call_took_two = HashMap::from([(1, 0)]);
        assert_eq!(role_pick(&roles, true, &[1, 2], &call_took_two, all), Some((4, 1)));
    }

    /// The Fill rule's shared cases: Grim Forest's `pickFromDraw` runs the
    /// same file, so the two copies of the rule cannot drift.
    #[test]
    fn roles_fill_as_grim_forest_does() {
        #[derive(serde::Deserialize)]
        struct Case {
            name: String,
            fill: String,
            roles: Vec<DraftRole>,
            free: Vec<i64>,
            places: usize,
            picks: Vec<i64>,
        }
        #[derive(serde::Deserialize)]
        struct Cases {
            cases: Vec<Case>,
        }
        let all: Cases =
            serde_json::from_str(include_str!("../../../tests/fixtures/pick-fill-cases.json"))
                .expect("the shared fill cases");
        for c in all.cases {
            let (mut picked, mut role_of) = (Vec::new(), HashMap::new());
            while picked.len() < c.places {
                let free = |h| c.free.contains(&h);
                match role_pick(&c.roles, c.fill == "each", &picked, &role_of, free) {
                    Some((h, r)) => {
                        picked.push(h);
                        role_of.insert(h, r);
                    }
                    None => break,
                }
            }
            assert_eq!(picked, c.picks, "{}", c.name);
        }
    }

    #[test]
    fn a_plan_without_roles_still_reads() {
        let plan: super::DraftPlan =
            serde_json::from_str(r#"{"pool":[1,2],"bans":[],"leaders":[]}"#).expect("plan");
        assert!(plan.roles.is_empty());
        let plan: super::DraftPlan = serde_json::from_str(
            r#"{"pool":[1,2],"bans":[],"leaders":[],"roles":[{"count":1,"ids":[2]}]}"#,
        )
        .expect("plan");
        assert_eq!(plan.roles[0].ids, vec![2]);
    }

    #[test]
    fn a_draft_call_fires_on_its_lines() {
        let now = DraftNow {
            theirs: &[100],
            ours: &[200],
            we_first: None,
            their_points: Some(9500),
            pick_no: Some(2),
            their_ban: None,
        };
        let siphi = call(
            r#"{"lines":[{"k":"theyPicked","champs":[{"type_id":100,"name":"Siphi"}],"not":false}],"then":"pick","ids":[1]}"#,
        );
        assert!(siphi.fires(&now));
        let any_of = call(
            r#"{"lines":[{"k":"theyPicked","champs":[{"type_id":7},{"type_id":100}]}],"then":"ban","ids":[100]}"#,
        );
        assert!(any_of.fires(&now), "a list holds for any of its champions");
        let none_of = call(
            r#"{"lines":[{"k":"theyPicked","champs":[{"type_id":7},{"type_id":100}],"not":true}],"then":"pick","ids":[1]}"#,
        );
        assert!(!none_of.fires(&now), "NOT: none of them");
        let both = call(
            r#"{"lines":[{"k":"theyPicked","champs":[{"type_id":100}]},{"k":"wePicked","champs":[{"type_id":200}],"not":true}],"then":"pick","ids":[1]}"#,
        );
        assert!(!both.fires(&now), "AND: we did pick 200");
        let either = call(
            r#"{"or":true,"lines":[{"k":"theyPicked","champs":[{"type_id":7}]},{"k":"theirPoints","cmp":"gt","value":9000}],"then":"pick","ids":[1]}"#,
        );
        assert!(either.fires(&now), "OR: their points are over");
        let first = call(r#"{"lines":[{"k":"weFirst"}],"then":"pick","ids":[1]}"#);
        assert!(!first.fires(&now), "who picks first is not read yet: no fire");
        let second =
            call(r#"{"lines":[{"k":"pickNo","cmp":"eq","value":2}],"then":"pick","ids":[1]}"#);
        assert!(second.fires(&now));
        assert!(!call(r#"{"lines":[],"then":"pick","ids":[1]}"#).fires(&now), "no line, no fire");

        // The leader turn: no pick number, their ban known.
        let later = DraftNow { pick_no: None, their_ban: Some(200), ..now };
        assert!(!second.fires(&later), "a pick number holds only while we pick");
        let banned = call(
            r#"{"lines":[{"k":"theyBanned","champs":[{"type_id":200}]}],"then":"lead","ids":[2]}"#,
        );
        assert!(banned.fires(&later));
        assert!(!banned.fires(&now), "their ban is not read before it shows");
    }

    #[test]
    fn reads_a_squads_nullable_slot() {
        let l = &gamelink::surface::surface().live_arena;
        // A squad's dump as the bridge hands it (values measured live).
        let dump = serde_json::json!({ "fields": [
            { "name": l.leader_slot, "type": "Nullable`1", "i64": 0 },
            { "name": l.banned_slot, "type": "Nullable`1", "i64": 17179869185_i64 },
        ]});
        assert_eq!(nullable_i32(&dump, &l.leader_slot), None, "unset");
        assert_eq!(nullable_i32(&dump, &l.banned_slot), Some(4));
        let slot0 = serde_json::json!({ "fields": [{ "name": l.leader_slot, "i64": 1 }] });
        assert_eq!(nullable_i32(&slot0, &l.leader_slot), Some(0), "set, slot 0");
    }

    #[test]
    fn reads_a_double_power_off_its_bits() {
        assert_eq!(power_of_bits(5_234_567.4_f64.to_bits() as i64), Some(5_234_567));
        assert_eq!(power_of_bits(0), None, "no power");
    }

    #[test]
    fn reads_the_points_delta() {
        assert_eq!(points_of("(+9)"), Some(9));
        assert_eq!(points_of("(-3)"), Some(-3));
        assert_eq!(points_of(""), None);
    }

    #[test]
    fn a_resync_keeps_what_the_squad_shows_and_ignores_an_unread_one() {
        let mut picked = vec![1, 2];
        let mut by = HashMap::from([(1, StepBy::Call { i: 0 }), (2, StepBy::Call { i: 1 })]);
        let mut fired = vec![0, 1, 2];
        let steps = (Some(StepBy::Call { i: 2 }), None);
        let unread = Squad { slots: vec![], leader: None, banned: None };
        resync(&unread, &mut picked, &mut by, &mut HashMap::new(), steps, &mut fired);
        assert_eq!(
            (picked.len(), by.len(), fired.len()),
            (2, 2, 3),
            "an unread squad wipes nothing"
        );
        // The player took pick 2 back and picked 3: its call never fired;
        // the ban's call stands.
        let mine = Squad { slots: vec![(0, 1, None), (1, 3, None)], leader: None, banned: None };
        resync(&mine, &mut picked, &mut by, &mut HashMap::new(), steps, &mut fired);
        assert_eq!(picked, vec![1, 3]);
        assert!(by.contains_key(&1) && !by.contains_key(&2));
        assert_eq!(fired, vec![0, 2]);
    }
}
