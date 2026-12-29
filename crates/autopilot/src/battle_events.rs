//! The engine's OWN results for every command it applied — the exact per-hit
//! damage, heals, effect applications (with the game's resist/block verdict),
//! turn-meter moves, deaths, and the ally attacks and extra turns a snapshot
//! diff can only guess at. Read off the plugin's hook (SSOT `battle.events`,
//! `docs/reference/data/battle-engine.md`).
//!
//! Each captured record is walked through the ordinary context routes under
//! its two roots — the command the engine was handed and the list of phase
//! results it returned — in batched waves, exactly as the snapshot is read:
//! the phases first, then every action of every phase, then the payloads of
//! the actions the recorder uses. A record the plugin no longer holds (the
//! ring is capped) simply yields nothing.

use crate::battle::{effect_meta_lookup, nullable_num, EffectView};
use crate::dump::battle::{field_bool, field_i32, field_i64, list_len};
use crate::dump::has_fields;
use gamelink::surface::surface;
use gamelink::{take_results, BatchOp, GameLink, LinkResult};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};

/// One applied command and what the engine did for it.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct BattleEvent {
    pub seq: i64,
    pub unix_ms: i64,
    /// The turn the command's own cast ran in (its apply-skill phase; the
    /// record's phases roll over into the next turn's start).
    pub turn: i64,
    pub round: i64,
    /// `BattleCommandType` — a skipped (stunned) turn carries no skill.
    pub kind: i64,
    pub producer_id: i64,
    pub producer_owner_id: i64,
    pub target_id: i64,
    /// The target's side: instance ids can repeat across the two teams (an
    /// ally with an opponent's id), so a target is (owner, id) — never the
    /// id alone. 0 on records older than the field.
    #[serde(default)]
    pub target_owner_id: i64,
    pub skill_type_id: i64,
    /// Every skill the command RAN, one per apply-skill phase: the cast
    /// itself, the allies an ally attack called in, passives that fired.
    pub casts: Vec<Cast>,
    pub hits: Vec<Hit>,
    pub heals: Vec<Heal>,
    pub effects: Vec<EffectHit>,
    pub stamina: Vec<StaminaHit>,
    /// The masteries that fired without damage of their own (Helmsmasher).
    /// Empty on records older than the field.
    #[serde(default)]
    pub procs: Vec<Proc>,
    /// The units that died, and that were revived — (owner, id), since an id
    /// can repeat across the two teams; owner 0 on records older than it —
    /// in the record's own turn; `late_*` hold the ones its run-on phases
    /// reported (a poison kill at the start of the next turn).
    pub deaths: Vec<(i64, i64)>,
    pub revives: Vec<(i64, i64)>,
    #[serde(default)]
    pub late_deaths: Vec<(i64, i64)>,
    #[serde(default)]
    pub late_revives: Vec<(i64, i64)>,
    /// The board the NEXT turn starts on — the engine's own snapshot off the
    /// record's last phase (SSOT `battle.events._snapshotComment`): the bars
    /// filled, that turn's opening effects ran, its unit is up and may choose.
    /// After the last command it is the board the battle ended on. None on
    /// recordings made before it was read, and when the record held none.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub next: Option<Board>,
    /// Every counter the record moved (SSOT `battle.events.payload.
    /// _counterComment`), run-on phases included: a past turn's board is the
    /// nearest poll with these laid over it. Empty on records older than it.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub counters: Vec<CounterChange>,
    /// Every stat the record's applied stat changes LOWERED; which of them
    /// destroyed it is the skill effect's kind (the caller's corpus).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub stat_losses: Vec<StatLoss>,
    /// Champions of ours a Hydra took by this command — (owner, id), read
    /// off the board's flag flipping between two steps of a roll-out. A live
    /// record leaves it empty; the recorder reads the flag off its own
    /// snapshots. Empty everywhere outside a Hydra.
    #[serde(default)]
    pub devoured: Vec<(i64, i64)>,
    /// Units that JOINED the board by this command — a Hydra head regrown
    /// (a new unit, not a revive: verified live, ten heads fell
    /// and ten new ids took their place), a summon — (owner, id), read off
    /// a roll-out's board between two steps. A live record leaves it
    /// empty; the recorder reads its own snapshots.
    #[serde(default)]
    pub arrived: Vec<(i64, i64)>,
}

/// The engine's board between two commands: only what moves in a turn, laid
/// over a poll snapshot per row.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Board {
    /// The turn the board stands in: the one its active unit takes.
    pub turn: i64,
    /// `ActiveHeroId`: who is up. −1 when nobody is (the battle ended).
    pub active_hero_id: i64,
    /// The active unit's owner; 0 where the id alone could not say.
    pub active_hero_owner_id: i64,
    pub units: Vec<BoardUnit>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BoardUnit {
    pub id: i64,
    pub owner_id: i64,
    pub hp: f64,
    pub damage_taken: f64,
    pub destroyed_hp: f64,
    pub turn_meter: f64,
    pub turn_count: i64,
    pub dead: bool,
    pub stats: BTreeMap<String, f64>,
    /// The effects worn, named and drawn the way the poll's are; the
    /// snapshot carries no producer or lifetime, so those read 0.
    pub effects: Vec<EffectView>,
    /// The kit's cooldowns: (skill type id, cooldown, max cooldown).
    #[serde(default)]
    pub cooldowns: Vec<(i64, i64, i64)>,
}

/// A unit's counter at its new value.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CounterChange {
    pub owner_id: i64,
    pub id: i64,
    pub counter_id: i64,
    pub value: f64,
    pub turn: i64,
    pub round: i64,
}

/// The points one skill effect took off a unit's stats.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StatLoss {
    pub owner_id: i64,
    pub id: i64,
    /// `EffectType.Id`, as the skill corpus names it.
    pub effect_id: i64,
    /// Stat -> points lost, positive.
    pub points: BTreeMap<String, f64>,
    pub turn: i64,
    pub round: i64,
}

/// One apply-skill phase: who ran which skill at whom.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Cast {
    pub producer_id: i64,
    pub producer_owner_id: i64,
    pub skill_type_id: i64,
    pub target_id: i64,
    /// The target's side: instance ids can repeat across the two teams (an
    /// ally with an opponent's id), so a target is (owner, id) — never the
    /// id alone. 0 on records older than the field.
    #[serde(default)]
    pub target_owner_id: i64,
    /// The turn of the phase it landed in — a record runs on into the next
    /// turn's opening, and `BattleEvent::own` hands those results to that
    /// turn's row. 0 on records read before this was tracked.
    #[serde(default)]
    pub turn: i64,
}

impl BattleEvent {
    /// What this command's ROW carries: the record's own turn, plus what the
    /// previous record logged past ITS turn. A record runs on into the next
    /// turn's opening phases — the bar fills, a poison tick, a passive firing
    /// at the start of the turn — and those belong to the turn they opened,
    /// not to the cast that was ending. So a row is one turn, start to end.
    /// The battle's last command keeps what it ran on into (a poison tick that
    /// ended it): no later row takes it.
    pub fn own(&self, prev: Option<&BattleEvent>) -> BattleEvent {
        fn carried<T: Clone>(
            mine: &[T],
            turn: i64,
            prev: Option<(&[T], i64)>,
            of: impl Fn(&T) -> i64,
        ) -> Vec<T> {
            let mut out: Vec<T> = prev
                .map(|(p, pt)| p.iter().filter(|x| of(x) > pt).cloned().collect())
                .unwrap_or_default();
            out.extend(mine.iter().filter(|x| of(x) <= turn).cloned());
            out
        }
        let prev = prev.filter(|p| !p.ended_battle());
        let t = if self.ended_battle() { i64::MAX } else { self.turn };
        let mut own = self.clone();
        own.casts = carried(&self.casts, t, prev.map(|p| (p.casts.as_slice(), p.turn)), |x| x.turn);
        own.hits = carried(&self.hits, t, prev.map(|p| (p.hits.as_slice(), p.turn)), |x| x.turn);
        own.heals = carried(&self.heals, t, prev.map(|p| (p.heals.as_slice(), p.turn)), |x| x.turn);
        own.effects =
            carried(&self.effects, t, prev.map(|p| (p.effects.as_slice(), p.turn)), |x| x.turn);
        own.stamina =
            carried(&self.stamina, t, prev.map(|p| (p.stamina.as_slice(), p.turn)), |x| x.turn);
        own.procs = carried(&self.procs, t, prev.map(|p| (p.procs.as_slice(), p.turn)), |x| x.turn);
        own.deaths = prev.map(|p| p.late_deaths.clone()).unwrap_or_default();
        own.deaths.extend(&self.deaths);
        own.revives = prev.map(|p| p.late_revives.clone()).unwrap_or_default();
        own.revives.extend(&self.revives);
        if self.ended_battle() {
            own.deaths.extend(&self.late_deaths);
            own.revives.extend(&self.late_revives);
        }
        // Only boards are built from these, off the raw records.
        own.counters.clear();
        own.stat_losses.clear();
        own.late_deaths.clear();
        own.late_revives.clear();
        own
    }

    /// Whether the battle ended by this command: nobody is up after it.
    fn ended_battle(&self) -> bool {
        self.next.as_ref().is_some_and(|b| b.active_hero_id < 0)
    }

    /// The part of this row that ran before its unit could choose: what
    /// `prev` logged past its own turn, and no cast. The board the row starts
    /// on (`prev.next`) holds it already.
    pub fn opening(&self, prev: &BattleEvent) -> BattleEvent {
        BattleEvent {
            seq: self.seq,
            unix_ms: self.unix_ms,
            turn: self.turn,
            round: self.round,
            kind: self.kind,
            producer_id: self.producer_id,
            producer_owner_id: self.producer_owner_id,
            target_id: self.target_id,
            target_owner_id: self.target_owner_id,
            ..Default::default()
        }
        .own(Some(prev))
    }
}

/// One damage result: the applied value, credited to the effect's producer.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Hit {
    pub producer_id: i64,
    /// The producer's side: instance ids repeat across the two teams, so a
    /// producer is (owner, id) as a target is — by id alone a head's hit was
    /// credited to the champion of ours sharing its id. Read off the same
    /// hero object as the id (live). 0 on records older than it.
    #[serde(default)]
    pub producer_owner_id: i64,
    pub skill_type_id: i64,
    pub target_id: i64,
    /// The target's side: instance ids can repeat across the two teams (an
    /// ally with an opponent's id), so a target is (owner, id) — never the
    /// id alone. 0 on records older than the field.
    #[serde(default)]
    pub target_owner_id: i64,
    pub damage: f64,
    /// `HitType` (SSOT `kinds.hitType`): normal, crushing, critical, glancing.
    pub hit_type: i64,
    pub lethal: bool,
    /// Landed outside the command's own apply-skill phases — a poison or HP
    /// burn tick at a turn boundary, credited to the effect's producer.
    pub tick: bool,
    /// The turn of the phase it landed in — a record runs on into the next
    /// turn's opening, and `BattleEvent::own` hands those results to that
    /// turn's row. 0 on records read before this was tracked.
    #[serde(default)]
    pub turn: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Heal {
    pub producer_id: i64,
    /// The producer's side: instance ids repeat across the two teams, so a
    /// producer is (owner, id) as a target is — by id alone a head's hit was
    /// credited to the champion of ours sharing its id. Read off the same
    /// hero object as the id (live). 0 on records older than it.
    #[serde(default)]
    pub producer_owner_id: i64,
    pub skill_type_id: i64,
    pub target_id: i64,
    /// The target's side: instance ids can repeat across the two teams (an
    /// ally with an opponent's id), so a target is (owner, id) — never the
    /// id alone. 0 on records older than the field.
    #[serde(default)]
    pub target_owner_id: i64,
    pub amount: f64,
    pub tick: bool,
    /// The turn of the phase it landed in — a record runs on into the next
    /// turn's opening, and `BattleEvent::own` hands those results to that
    /// turn's row. 0 on records read before this was tracked.
    #[serde(default)]
    pub turn: i64,
}

/// An effect the engine tried to place (`applied` says whether it landed,
/// `fail` why not: the game's own resisted/blocked verdict) or removed.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EffectHit {
    pub producer_id: i64,
    /// The producer's side: instance ids repeat across the two teams, so a
    /// producer is (owner, id) as a target is — by id alone a head's hit was
    /// credited to the champion of ours sharing its id. Read off the same
    /// hero object as the id (live). 0 on records older than it.
    #[serde(default)]
    pub producer_owner_id: i64,
    pub skill_type_id: i64,
    pub target_id: i64,
    /// The target's side: instance ids can repeat across the two teams (an
    /// ally with an opponent's id), so a target is (owner, id) — never the
    /// id alone. 0 on records older than the field.
    #[serde(default)]
    pub target_owner_id: i64,
    pub effect_type_id: i64,
    /// The turns it was placed for, as the skill effect states them.
    pub turns: i64,
    pub applied: bool,
    pub removed: bool,
    /// `ApplyFailReason`; 0 when it landed.
    pub fail: i64,
    /// The turn of the phase it landed in — a record runs on into the next
    /// turn's opening, and `BattleEvent::own` hands those results to that
    /// turn's row. 0 on records read before this was tracked.
    #[serde(default)]
    pub turn: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StaminaHit {
    pub producer_id: i64,
    /// The producer's side: instance ids repeat across the two teams, so a
    /// producer is (owner, id) as a target is — by id alone a head's hit was
    /// credited to the champion of ours sharing its id. Read off the same
    /// hero object as the id (live). 0 on records older than it.
    #[serde(default)]
    pub producer_owner_id: i64,
    pub skill_type_id: i64,
    pub target_id: i64,
    /// The target's side: instance ids can repeat across the two teams (an
    /// ally with an opponent's id), so a target is (owner, id) — never the
    /// id alone. 0 on records older than the field.
    #[serde(default)]
    pub target_owner_id: i64,
    /// Display percent, signed.
    pub value: f64,
    /// The turn of the phase it landed in — a record runs on into the next
    /// turn's opening, and `BattleEvent::own` hands those results to that
    /// turn's row. 0 on records read before this was tracked.
    #[serde(default)]
    pub turn: i64,
}

/// Installs the hook (idempotent) as a fight starts and answers the sequence
/// to read THIS fight's records from: the plugin's ring outlives a fight, so
/// the first record taken is the first captured since `since_ms` — the
/// moment the recorder noticed the fight, less the idle poll's lag.
///
/// `None` when the hook is not there — an older plugin has no such route,
/// and the recorder then records the way it always did. Quiet for the same
/// reason.
pub async fn start(link: &GameLink, since_ms: i64) -> Option<i64> {
    match link.battle_events(true, 0).await {
        Ok(list) => {
            if let Some(err) = list.error.as_deref() {
                log::warn!("battle events hook: {err}");
            }
            list.hooked.as_ref()?;
            Some(list.events.iter().find(|e| e.unix_ms >= since_ms).map_or(list.next, |e| e.seq))
        }
        Err(e) => {
            log::debug!("battle events hook not available: {e}");
            None
        }
    }
}

/// How many polls a record that will not read is asked for before the walk
/// steps over it. A dropped hop is back next poll; a shape the walker refuses
/// never is, and the fight must not stop for it.
const READ_TRIES: u32 = 3;

/// Records that would not read, and how often each has been asked. Keyed by
/// sequence, and emptied as the cursor passes them.
#[derive(Default)]
struct FailedReads(std::sync::Mutex<std::collections::BTreeMap<i64, u32>>);

/// Count one failed read of `seq`: true to ask again (the cursor holds), false
/// to give up and step over it (the tally is cleared, so a later failure of the
/// same sequence starts fresh).
fn retry_or_skip(failed: &mut std::collections::BTreeMap<i64, u32>, seq: i64) -> bool {
    let n = failed.entry(seq).or_insert(0);
    *n += 1;
    if *n < READ_TRIES {
        return true;
    }
    failed.remove(&seq);
    false
}

/// The captured records from sequence `from` on, each fully read. Returns the
/// events and the sequence to ask for next.
pub async fn read_from(link: &GameLink, from: i64) -> LinkResult<(Vec<BattleEvent>, i64)> {
    let list = link.battle_events(false, from).await?;
    let failed = link.memory::<FailedReads>();
    let mut out = Vec::with_capacity(list.events.len());
    // A record that would not read STOPS the walk, and the cursor stays on
    // it so the next poll asks again — the plugin's ring still holds it for
    // ~96 commands. Stepping straight past would lose it for good (the seq
    // is never re-asked), and losing one is worse than a missing row:
    // `own(prev)` chains each command's run-on results onto the one before,
    // so the NEXT record would take the dropped one's place in that chain
    // and wear the hits of a turn it never played.
    //
    // A dropped hop reads again next poll; a record whose SHAPE the walker
    // will not take never would, so it is given `READ_TRIES` polls and then
    // stepped over. Retrying it for ever would wedge the move list on a
    // fight that is still going — the one failure worse than a wrong row.
    let mut next = from.max(list.events.first().map_or(from, |r| r.seq));
    for r in &list.events {
        match read_one(link, r.seq, r.unix_ms).await {
            Some(ev) => {
                out.push(ev);
                next = r.seq + 1;
                failed.0.lock().unwrap().remove(&r.seq);
            }
            None => {
                if retry_or_skip(&mut failed.0.lock().unwrap(), r.seq) {
                    log::warn!("battle-events: record {} would not read — asking again", r.seq);
                    return Ok((out, next));
                }
                // Given up on: step over it so the fight keeps moving, and
                // say so — every row after this one is now chained to the
                // record BEFORE it, so its run-on results may be off.
                log::error!(
                    "battle-events: record {} would not read in {READ_TRIES} tries — skipping it; \
                     the next row's carried results may be wrong",
                    r.seq
                );
                next = r.seq + 1;
            }
        }
    }
    // Every record of this batch was dealt with (read, or given up on), so
    // the cursor is the list's own — and nothing at or below it is left to
    // retry.
    failed.0.lock().unwrap().retain(|seq, _| *seq >= list.next);
    Ok((out, list.next))
}

/// One id off a `BattleHero` dump — the walker resolves the reference for us.
fn hero_id(v: Option<&Value>) -> i64 {
    v.filter(|d| has_fields(d)).map_or(0, |d| field_i32(d, &surface().battle.hero.id))
}

fn hero_owner(v: Option<&Value>) -> i64 {
    v.filter(|d| has_fields(d)).map_or(0, |d| field_i64(d, &surface().battle.hero.owner_id))
}

async fn read_one(link: &GameLink, seq: i64, unix_ms: i64) -> Option<BattleEvent> {
    let e = &surface().battle.events;
    let root = format!("{}{}", e.root_prefix, seq);
    let cmd_root = format!("{}{}", e.command_root_prefix, seq);
    read_roots(link, &root, &cmd_root, seq, unix_ms).await
}

/// A mastery that fired on one hit and changed it, dealing nothing itself.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Proc {
    pub producer_id: i64,
    pub producer_owner_id: i64,
    pub skill_type_id: i64,
    pub target_id: i64,
    pub target_owner_id: i64,
    pub turn: i64,
}

/// One applied command read off ANY pair of walker roots — the ring's
/// (`read_one`) or a held shadow's (`battle_shadow`): `root` is the
/// List<ProcessorResult> the engine returned, `cmd_root` the command.
pub async fn read_roots(
    link: &GameLink,
    root: &str,
    cmd_root: &str,
    seq: i64,
    unix_ms: i64,
) -> Option<BattleEvent> {
    read_roots_opt(link, root, cmd_root, seq, unix_ms, true).await
}

/// [`read_roots`] with the choice of skipping the next turn's BOARD — the most
/// expensive wave of the read (every unit, effect and skill of the snapshot),
/// which a shadow candidate does not need: its board is the shadow's own.
pub async fn read_roots_opt(
    link: &GameLink,
    root: &str,
    cmd_root: &str,
    seq: i64,
    unix_ms: i64,
    with_board: bool,
) -> Option<BattleEvent> {
    // Two hops: the command and the whole phase tree, then the payloads of
    // the actions the recorder reads (which kinds they are is only known
    // once the tree is).
    let replies = link.batch(&results_ops(root, cmd_root)).await.ok()?;
    let wave = parse_results(replies)?;
    // What only a recorded board needs rides along in the same request.
    let trackers = with_board.then(|| tracker_op(root, &wave)).flatten();
    let payload = payload_op(root, &wave);
    let n_payloads = usize::from(payload.is_some());
    let ops: Vec<BatchOp> = payload.into_iter().chain(trackers).collect();
    let mut replies =
        if ops.is_empty() { Vec::new() } else { link.batch(&ops).await.unwrap_or_default() };
    let trackers = replies.drain(n_payloads.min(replies.len())..).next().map(take_results);
    let payloads = replies.pop().map(take_results).unwrap_or_default();
    let mut ev = assemble(&wave, &payloads, seq, unix_ms)?;
    if !with_board {
        return Some(ev);
    }
    read_trackers(&wave, &trackers.unwrap_or_default(), &mut ev);
    // A record runs on into the next turn's opening, up to the moment its
    // unit may choose: its last phase is the board that turn starts on.
    if let Some((i, (_, turn))) = wave.phase_kinds().into_iter().enumerate().next_back() {
        ev.next = read_board(link, root, i, turn).await;
    }
    Some(ev)
}

/// The batch ops that read a record's COMMAND (kind, producer, target) and
/// its whole phase tree — every phase, its skill info, every action with
/// its target. Nothing here depends on a count: `#*` stands for every
/// element of the list before it, so the tree is ONE request however deep
/// it runs. Answered in the order given; [`parse_results`] reads them.
pub fn results_ops(root: &str, cmd_root: &str) -> Vec<BatchOp> {
    let b = &surface().battle;
    let e = &b.events;
    let r = &b.record;
    let p = &e.phase;
    let si = &e.skill_info;
    let a = &e.action;
    let sc = &r.skill_command;
    let cmd_paths = vec![
        format!("{sc}/{}", r.command.producer),
        format!("{sc}/{}", r.command.target),
        sc.clone(),
    ];
    let tree = vec![
        "#*".to_owned(),
        format!("#*/{}/{}", p.skill_info, si.producer),
        format!("#*/{}/{}", p.skill_info, si.skill),
        format!("#*/{}/{}", p.skill_info, si.target),
        format!("#*/{}", p.actions),
        format!("#*/{}/#*", p.actions),
        format!("#*/{}/#*/{}", p.actions, a.target),
    ];
    // Lean dumps: exactly the fields [`assemble`] reads off each object.
    vec![
        BatchOp::inspect_fields(cmd_root, None, &[&r.command.kind]),
        BatchOp::inspect_many_fields(
            cmd_root,
            &cmd_paths,
            &[&r.target.hero_id, &r.target.player_id, &r.command.skill_type_id],
        ),
        BatchOp::inspect_many_fields(
            root,
            &tree,
            &[
                &p.result_type,
                &p.turn,
                &p.round,
                &b.hero.id,
                &b.hero.owner_id,
                &b.skill.type_id,
                crate::dump::SIZE,
                &a.result_type,
                &a.effect_applied,
                &a.apply_fail_reason,
            ],
        ),
    ]
}

/// What [`results_ops`] answered: the command, its parts and the phase tree
/// keyed by concrete path (`#3/Results/#7/Target`), the way a numbered read
/// would have keyed it.
pub struct ResultsWave {
    pub cmd: Value,
    pub cmd_parts: HashMap<String, Value>,
    pub phases: HashMap<String, Value>,
    pub n_phases: usize,
}

impl ResultsWave {
    /// (kind, turn) per phase, in order — what places the row's board.
    pub fn phase_kinds(&self) -> Vec<(i64, i64)> {
        let p = &surface().battle.events.phase;
        (0..self.n_phases)
            .filter_map(|i| self.phases.get(&format!("#{i}")))
            .map(|ph| (field_i32(ph, &p.result_type), field_i32(ph, &p.turn)))
            .collect()
    }
}

/// `None` when the command did not resolve — a record the plugin no longer
/// holds, or an apply that answered nothing.
pub fn parse_results(replies: Vec<Value>) -> Option<ResultsWave> {
    let mut it = replies.into_iter();
    let cmd = gamelink::reply("/context-inspect", &it.next()?).ok()?;
    if !has_fields(&cmd) {
        return None;
    }
    let cmd_parts = take_results(it.next()?);
    let phases = take_results(it.next()?);
    let n_phases =
        phases.keys().filter(|k| k.starts_with('#') && !k.contains('/')).count().min(256);
    Some(ResultsWave { cmd, cmd_parts, phases, n_phases })
}

/// The kinds of action the recorder reads payloads for.
fn wanted_kind(kind: i64) -> bool {
    let k = &surface().battle.events.kinds.action;
    kind == k.calculated_damage
        || kind == k.calculated_heal
        || kind == k.applied_effect
        || kind == k.unapplied_effect
        || kind == k.stamina_change
        || kind == k.hero_dead
        || kind == k.hero_revived
        || kind == k.change_defence_modifier
}

/// Every (phase, action) of the tree, in order.
fn actions_of(w: &ResultsWave) -> Vec<(usize, usize)> {
    let p = &surface().battle.events.phase;
    let mut out = Vec::new();
    for i in 0..w.n_phases {
        let n = w.phases.get(&format!("#{i}/{}", p.actions)).map_or(0, list_len).clamp(0, 512);
        out.extend((0..n as usize).map(|j| (i, j)));
    }
    out
}

/// The members an event's payload is read by.
fn payload_fields() -> [&'static str; 11] {
    let b = &surface().battle;
    let pay = &b.events.payload;
    let d = &b.events.description;
    [
        &pay.damage_value,
        &pay.hit_type,
        &pay.lethal,
        &pay.heal_value,
        &pay.heal_excess,
        &pay.stamina_value,
        &b.hero.id,
        &b.hero.owner_id,
        &b.skill.type_id,
        &d.status_type_id,
        &d.status_duration,
    ]
}

/// The payloads of the actions the recorder reads — only for those kinds,
/// plus the description naming who caused each. Everything else (stat
/// recomputes, cooldown ticks) is skipped; it is most of
/// the list. `None` when nothing is worth a read.
pub fn payload_op(root: &str, w: &ResultsWave) -> Option<BatchOp> {
    let e = &surface().battle.events;
    let p = &e.phase;
    let a = &e.action;
    let k = &e.kinds.action;
    let d = &e.description;
    let mut payload_paths = Vec::new();
    for (i, j) in actions_of(w) {
        let ap = format!("#{i}/{}/#{j}", p.actions);
        let Some(act) = w.phases.get(&ap) else { continue };
        if !wanted_kind(field_i32(act, &a.result_type)) {
            continue;
        }
        // Only WHOSE it is matters: which mastery, of which champion.
        if field_i32(act, &a.result_type) == k.change_defence_modifier {
            payload_paths.push(format!("{ap}/{}/{}", a.description, d.producer));
            payload_paths.push(format!("{ap}/{}/{}", a.description, d.skill));
            continue;
        }
        payload_paths.push(format!("{ap}/{}", a.result));
        // A heal's overheal is only on the APPLIED result of the same action.
        if field_i32(act, &a.result_type) == k.calculated_heal {
            payload_paths.push(format!("{ap}/{}", a.optional_result));
        }
        payload_paths.push(format!("{ap}/{}/{}", a.description, d.producer));
        payload_paths.push(format!("{ap}/{}/{}", a.description, d.skill));
        // The STATUS an effect action placed — one level under the skill
        // effect (SSOT `_descriptionComment`).
        payload_paths.push(format!(
            "{ap}/{}/{}/{}/{}/#0",
            a.description, d.effect, d.status_params, d.status_infos
        ));
    }
    (!payload_paths.is_empty())
        .then(|| BatchOp::inspect_many_fields(root, &payload_paths, &payload_fields()))
}

/// The payloads of the counters a record moved and of its applied stat
/// changes. Most of those are recomputes of passives and masteries: which one
/// destroyed a stat shows in the effect behind it alone.
pub fn tracker_op(root: &str, w: &ResultsWave) -> Option<BatchOp> {
    let b = &surface().battle;
    let e = &b.events;
    let (a, d, pay) = (&e.action, &e.description, &e.payload);
    let mut paths = Vec::new();
    for (_, _, ap, kind) in tracker_actions(w) {
        if kind == e.kinds.action.change_hero_counter {
            paths.push(format!("{ap}/{}", a.result));
        } else {
            paths.push(format!("{ap}/{}/{}", a.result, pay.stats_difference));
            paths.push(format!("{ap}/{}/{}", a.description, d.effect));
        }
    }
    let mut fields: Vec<&str> = b.stat_fields.iter().map(String::as_str).collect();
    fields.extend([pay.counter_id.as_str(), &pay.counter_new, &surface().static_data.id_field]);
    (!paths.is_empty()).then(|| BatchOp::inspect_many_fields(root, &paths, &fields))
}

/// The (turn, round, path, kind) of every action [`tracker_op`] reads.
fn tracker_actions(w: &ResultsWave) -> Vec<(i64, i64, String, i64)> {
    let e = &surface().battle.events;
    let (p, a, k) = (&e.phase, &e.action, &e.kinds.action);
    actions_of(w)
        .into_iter()
        .filter_map(|(i, j)| {
            let phase = w.phases.get(&format!("#{i}"))?;
            let ap = format!("#{i}/{}/#{j}", p.actions);
            let act = w.phases.get(&ap)?;
            let kind = field_i32(act, &a.result_type);
            let wanted = kind == k.change_hero_counter
                || kind == k.stats_change && field_bool(act, &a.effect_applied);
            wanted.then(|| (field_i32(phase, &p.turn), field_i32(phase, &p.round), ap, kind))
        })
        .collect()
}

/// [`tracker_op`]'s answers into `ev`.
pub fn read_trackers(w: &ResultsWave, got: &HashMap<String, Value>, ev: &mut BattleEvent) {
    let b = &surface().battle;
    let e = &b.events;
    let (a, d, pay) = (&e.action, &e.description, &e.payload);
    for (turn, round, ap, kind) in tracker_actions(w) {
        let target = w.phases.get(&format!("{ap}/{}", a.target));
        let (owner_id, id) = (hero_owner(target), hero_id(target));
        let fixed = |v: &Value, field: &str| field_i64(v, field) as f64 / b.fixed_scale;
        let result = format!("{ap}/{}", a.result);
        if kind == e.kinds.action.change_hero_counter {
            let Some(res) = got.get(&result).filter(|v| has_fields(v)) else { continue };
            ev.counters.push(CounterChange {
                owner_id,
                id,
                counter_id: field_i32(res, &pay.counter_id),
                value: fixed(res, &pay.counter_new),
                turn,
                round,
            });
        } else {
            let Some(diff) = got.get(&format!("{result}/{}", pay.stats_difference)) else {
                continue;
            };
            let points: BTreeMap<String, f64> = b
                .stat_fields
                .iter()
                .map(|s| (s.clone(), -fixed(diff, s)))
                .filter(|(_, lost)| *lost > 0.0)
                .collect();
            let effect = got.get(&format!("{ap}/{}/{}", a.description, d.effect));
            let effect_id = effect.map_or(0, |v| field_i32(v, &surface().static_data.id_field));
            if !points.is_empty() && effect_id != 0 {
                ev.stat_losses.push(StatLoss { owner_id, id, effect_id, points, turn, round });
            }
        }
    }
}

/// [`payload_op`] for a tree not read yet: every action's payload paths by
/// wildcard, so the read can ride in the same request as the move that
/// made the tree (`battle_shadow::try_many`). Answers more than
/// [`payload_op`] — the kinds it leaves out, and an optional result on
/// every action — under the same concrete paths, which [`assemble`] looks
/// up by name, so the extra entries are never read.
pub fn payload_all_op(root: &str) -> BatchOp {
    let e = &surface().battle.events;
    let p = &e.phase;
    let a = &e.action;
    let d = &e.description;
    let ap = format!("#*/{}/#*", p.actions);
    let paths = [
        format!("{ap}/{}", a.result),
        format!("{ap}/{}", a.optional_result),
        format!("{ap}/{}/{}", a.description, d.producer),
        format!("{ap}/{}/{}", a.description, d.skill),
        format!("{ap}/{}/{}/{}/{}/#0", a.description, d.effect, d.status_params, d.status_infos),
    ];
    BatchOp::inspect_many_fields(root, &paths, &payload_fields())
}

/// The event off a tree and its payloads. `None` for a record with no
/// phase at all.
pub fn assemble(
    w: &ResultsWave,
    payloads: &HashMap<String, Value>,
    seq: i64,
    unix_ms: i64,
) -> Option<BattleEvent> {
    let b = &surface().battle;
    let e = &b.events;
    let r = &b.record;
    let p = &e.phase;
    let si = &e.skill_info;
    let a = &e.action;
    let k = &e.kinds.action;
    let d = &e.description;
    let pay = &e.payload;
    let sc = &r.skill_command;
    let skill_cmd = w.cmd_parts.get(sc);
    let producer = w.cmd_parts.get(&format!("{sc}/{}", r.command.producer));
    let target = w.cmd_parts.get(&format!("{sc}/{}", r.command.target));
    let phases = &w.phases;

    let mut ev = BattleEvent {
        seq,
        unix_ms,
        kind: field_i32(&w.cmd, &r.command.kind),
        producer_id: hero_id_of_target(producer, &r.target.hero_id),
        producer_owner_id: producer.map_or(0, |d| field_i64(d, &r.target.player_id)),
        target_id: hero_id_of_target(target, &r.target.hero_id),
        target_owner_id: target.map_or(0, |d| field_i64(d, &r.target.player_id)),
        skill_type_id: skill_cmd.map_or(0, |d| field_i32(d, &r.command.skill_type_id)),
        ..Default::default()
    };
    // (turn, (owner, id)) — split by the record's own turn once that is known.
    let mut deaths: Vec<(i64, (i64, i64))> = Vec::new();
    let mut revives: Vec<(i64, (i64, i64))> = Vec::new();

    let mut first_turn: Option<(i64, i64)> = None;
    for i in 0..w.n_phases {
        let Some(ph) = phases.get(&format!("#{i}")) else { continue };
        let phase_kind = field_i32(ph, &p.result_type);
        let is_apply = phase_kind == e.kinds.phase.apply_skill;
        let turn = field_i32(ph, &p.turn);
        let round = field_i32(ph, &p.round);
        if is_apply && first_turn.is_none() {
            first_turn = Some((turn, round));
        }
        if is_apply {
            let producer = phases.get(&format!("#{i}/{}/{}", p.skill_info, si.producer));
            let skill = phases.get(&format!("#{i}/{}/{}", p.skill_info, si.skill));
            ev.casts.push(Cast {
                producer_id: hero_id(producer),
                producer_owner_id: hero_owner(producer),
                skill_type_id: skill
                    .filter(|d| has_fields(d))
                    .map_or(0, |d| field_i32(d, &b.skill.type_id)),
                target_id: hero_id(phases.get(&format!("#{i}/{}/{}", p.skill_info, si.target))),
                target_owner_id: hero_owner(
                    phases.get(&format!("#{i}/{}/{}", p.skill_info, si.target)),
                ),
                turn,
            });
        }
        let n = phases.get(&format!("#{i}/{}", p.actions)).map_or(0, list_len).clamp(0, 512);
        for j in 0..n as usize {
            let ap = format!("#{i}/{}/#{j}", p.actions);
            let Some(act) = phases.get(&ap) else { continue };
            let kind = field_i32(act, &a.result_type);
            if !wanted_kind(kind) {
                continue;
            }
            let target_id = hero_id(phases.get(&format!("{ap}/{}", a.target)));
            let target_owner_id = hero_owner(phases.get(&format!("{ap}/{}", a.target)));
            let result = payloads.get(&format!("{ap}/{}", a.result));
            let by = payloads;
            let producer_ref = by.get(&format!("{ap}/{}/{}", a.description, d.producer));
            let producer_id = hero_id(producer_ref);
            let producer_owner_id = hero_owner(producer_ref);
            let skill_type_id = by
                .get(&format!("{ap}/{}/{}", a.description, d.skill))
                .filter(|v| has_fields(v))
                .map_or(0, |v| field_i32(v, &b.skill.type_id));
            let status = by
                .get(&format!(
                    "{ap}/{}/{}/{}/{}/#0",
                    a.description, d.effect, d.status_params, d.status_infos
                ))
                .filter(|v| has_fields(v));
            let effect_type_id = status.map_or(0, |v| field_i32(v, &d.status_type_id));
            if kind == k.calculated_damage {
                let Some(res) = result else { continue };
                ev.hits.push(Hit {
                    producer_id,
                    producer_owner_id,
                    skill_type_id,
                    target_id,
                    target_owner_id,
                    damage: field_i64(res, &pay.damage_value) as f64 / b.fixed_scale,
                    hit_type: field_i32(res, &pay.hit_type),
                    lethal: field_bool(res, &pay.lethal),
                    tick: !is_apply,
                    turn,
                });
            } else if kind == k.calculated_heal {
                let Some(res) = result else { continue };
                // HP actually restored: the applied result's roll less what
                // found no missing HP; the calculated roll when the applied
                // one did not resolve.
                let applied = payloads
                    .get(&format!("{ap}/{}", a.optional_result))
                    .filter(|v| has_fields(v))
                    .unwrap_or(res);
                let amount =
                    field_i64(applied, &pay.heal_value) - field_i64(applied, &pay.heal_excess);
                ev.heals.push(Heal {
                    producer_id,
                    producer_owner_id,
                    skill_type_id,
                    target_id,
                    target_owner_id,
                    amount: amount.max(0) as f64 / b.fixed_scale,
                    tick: !is_apply,
                    turn,
                });
            } else if kind == k.applied_effect || kind == k.unapplied_effect {
                // A skill effect with no status behind it (a counter, a
                // hero-form change) reports as an applied effect too; nothing
                // on the board draws it, so it is not a row's business.
                if effect_type_id == 0 {
                    continue;
                }
                ev.effects.push(EffectHit {
                    producer_id,
                    producer_owner_id,
                    skill_type_id,
                    target_id,
                    target_owner_id,
                    effect_type_id,
                    turns: status.map_or(0, |v| field_i32(v, &d.status_duration)),
                    applied: kind == k.applied_effect && field_bool(act, &a.effect_applied),
                    removed: kind == k.unapplied_effect,
                    fail: field_i32(act, &a.apply_fail_reason),
                    turn,
                });
            } else if kind == k.stamina_change {
                // The engine's own bar-filling between turns and the actor's
                // reset are system results with no producer; only a skill's or
                // effect's move is the row's business.
                if producer_id == 0 {
                    continue;
                }
                let Some(res) = result else { continue };
                ev.stamina.push(StaminaHit {
                    producer_id,
                    producer_owner_id,
                    skill_type_id,
                    target_id,
                    target_owner_id,
                    value: field_i64(res, &pay.stamina_value) as f64 / b.fixed_scale,
                    turn,
                });
            } else if kind == k.change_defence_modifier {
                if e.proc_skills.contains(&skill_type_id) {
                    ev.procs.push(Proc {
                        producer_id,
                        producer_owner_id,
                        skill_type_id,
                        target_id,
                        target_owner_id,
                        turn,
                    });
                }
            } else if kind == k.hero_dead {
                deaths.push((turn, (target_owner_id, target_id)));
            } else if kind == k.hero_revived {
                revives.push((turn, (target_owner_id, target_id)));
            }
        }
    }
    // A command without an apply-skill phase (a skipped turn) is dated by its
    // first phase.
    let (turn, round) = first_turn
        .or_else(|| phases.get("#0").map(|ph| (field_i32(ph, &p.turn), field_i32(ph, &p.round))))?;
    ev.turn = turn;
    ev.round = round;
    for (t, unit) in deaths {
        if t > turn { &mut ev.late_deaths } else { &mut ev.deaths }.push(unit);
    }
    for (t, unit) in revives {
        if t > turn { &mut ev.late_revives } else { &mut ev.revives }.push(unit);
    }
    Some(ev)
}

/// Walks phase `i`'s `BattleStateSnapshot` (SSOT `battle.events.snapshot`)
/// in the recorder's batched waves: the snapshot and its two team lists,
/// then every hero with its stat block and effect list, then the effects.
async fn read_board(link: &GameLink, root: &str, i: usize, turn: i64) -> Option<Board> {
    let b = &surface().battle;
    let e = &b.events;
    let sn = &e.snapshot;
    let h = &sn.hero;
    let base = format!("#{i}/{}", e.phase.snapshot);
    let teams = [format!("{base}/{}", sn.first_team), format!("{base}/{}", sn.second_team)];
    let head = link
        .context_inspect_many(root, &[base.clone(), teams[0].clone(), teams[1].clone()])
        .await
        .ok()?;
    let snap = head.get(&base).filter(|v| has_fields(v))?;
    let active_hero_id = nullable_num(snap, &sn.active_hero_id).map_or(-1, |v| v as i64);

    let mut hero_paths: Vec<String> = Vec::new();
    for t in &teams {
        // The engine keeps every dead unit in its team list, and a Hydra's
        // regrown heads run a side past sixty — a cap of 32 here dropped the
        // newest heads off a row's board.
        let n = head.get(t).map_or(0, list_len).clamp(0, 256);
        hero_paths.extend((0..n).map(|k| format!("{t}/#{k}")));
    }
    let mut wave: Vec<String> = Vec::with_capacity(hero_paths.len() * 4);
    for hp in &hero_paths {
        wave.push(hp.clone());
        wave.push(format!("{hp}/{}", h.stats));
        wave.push(format!("{hp}/{}", h.applied_effects));
        wave.push(format!("{hp}/{}", h.skills));
    }
    let heroes = link.context_inspect_many(root, &wave).await.unwrap_or_default();

    // The effects, and every skill entry — the kit's are told apart only
    // once read (`heroSkill`), and their type is one more hop.
    let mut effect_paths: Vec<String> = Vec::new();
    for hp in &hero_paths {
        let list = format!("{hp}/{}", h.applied_effects);
        let n = heroes.get(&list).map_or(0, list_len).clamp(0, 64);
        effect_paths.extend((0..n).map(|j| format!("{list}/#{j}")));
        let list = format!("{hp}/{}", h.skills);
        let n = heroes.get(&list).map_or(0, list_len).clamp(0, 64);
        effect_paths.extend((0..n).map(|j| format!("{list}/#{j}")));
    }
    let effects = link.context_inspect_many(root, &effect_paths).await.unwrap_or_default();
    let sk = &sn.skill;
    let kit_type_paths: Vec<String> = effect_paths
        .iter()
        .filter(|k| k.contains(&format!("/{}/#", h.skills)))
        .filter(|k| effects.get(*k).is_some_and(|v| field_bool(v, &sk.hero_skill)))
        .map(|k| format!("{k}/{}", sk.kind))
        .collect();
    let kit_types = link.context_inspect_many(root, &kit_type_paths).await.unwrap_or_default();
    let id_field = &surface().static_data.id_field;

    let ef = &sn.effect;
    let mut units = Vec::with_capacity(hero_paths.len());
    for hp in &hero_paths {
        let Some(hero) = heroes.get(hp).filter(|v| has_fields(v)) else { continue };
        let stats = heroes
            .get(&format!("{hp}/{}", h.stats))
            .map(|sd| {
                b.stat_fields
                    .iter()
                    .map(|name| (name.clone(), field_i64(sd, name) as f64 / b.fixed_scale))
                    .collect()
            })
            .unwrap_or_default();
        let list = format!("{hp}/{}/#", h.applied_effects);
        let worn = effects
            .iter()
            .filter(|(k, _)| k.starts_with(&list))
            .map(|(_, v)| {
                let type_id = field_i32(v, &ef.type_id);
                let meta = effect_meta_lookup(type_id);
                EffectView {
                    name: meta.as_ref().map(|m| m.label.clone()),
                    kind: meta.as_ref().map(|m| m.key.clone()),
                    icon: meta.as_ref().map(|m| m.icon.clone()),
                    category: meta.as_ref().map(|m| m.category.clone()),
                    type_id,
                    turn_left: field_i32(v, &ef.turn_left),
                    lifetime: 0,
                    producer_id: 0,
                    skill_type_id: 0,
                    shield_value: nullable_num(v, &ef.shield_value),
                    ignore_def_value: None,
                    counter: None,
                    initial_counter: None,
                    protection: None,
                }
            })
            .collect();
        let skills = format!("{hp}/{}/#", h.skills);
        let cooldowns = kit_types
            .iter()
            .filter(|(k, v)| k.starts_with(&skills) && has_fields(v))
            .filter_map(|(k, ty)| {
                let entry = effects.get(k.strip_suffix(&format!("/{}", sk.kind))?)?;
                Some((
                    field_i32(ty, id_field),
                    field_i32(entry, &sk.cooldown),
                    field_i32(entry, &sk.max_cooldown),
                ))
            })
            .collect();
        units.push(BoardUnit {
            id: field_i32(hero, &h.id),
            owner_id: field_i64(hero, &h.owner_id),
            hp: field_i64(hero, &h.health) as f64 / b.fixed_scale,
            // Whole damage, not Fixed (SSOT `snapshot.hero._damageTakenComment`).
            damage_taken: field_i64(hero, &h.damage_taken) as f64,
            destroyed_hp: field_i64(hero, &h.destroyed_health) as f64 / b.fixed_scale,
            turn_meter: field_i64(hero, &h.stamina) as f64 / b.fixed_scale,
            turn_count: field_i32(hero, &h.turn_count),
            dead: field_bool(hero, &h.dead),
            stats,
            effects: worn,
            cooldowns,
        });
    }
    // The snapshot names the active unit by id alone, and ids CAN repeat
    // across the two sides. A unit's bar empties as it comes up, so of two
    // the emptier one is up; 0 (any owner) where nobody is.
    let active_hero_owner_id = units
        .iter()
        .filter(|u| u.id == active_hero_id)
        .min_by(|a, b| a.turn_meter.total_cmp(&b.turn_meter))
        .map_or(0, |u| u.owner_id);
    Some(Board { turn, active_hero_id, active_hero_owner_id, units })
}

/// A `BattleTarget`'s hero id (the command names its units this way).
fn hero_id_of_target(v: Option<&Value>, field: &str) -> i64 {
    v.filter(|d| has_fields(d)).map_or(0, |d| field_i32(d, field))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The reader keys on enum VALUES read live (SSOT `battle.events.kinds`);
    /// the members it branches on must be distinct, or two kinds fold into
    /// one and a heal reads as damage.
    #[test]
    fn the_action_kinds_are_distinct() {
        let k = &surface().battle.events.kinds.action;
        let all = [
            k.activate_skill,
            k.hero_dead,
            k.hero_revived,
            k.applied_effect,
            k.unapplied_effect,
            k.stamina_change,
            k.calculated_damage,
            k.calculated_heal,
            k.change_defence_modifier,
            k.stats_change,
            k.change_hero_counter,
        ];
        let set: std::collections::HashSet<i64> = all.iter().copied().collect();
        assert_eq!(set.len(), all.len());
    }

    /// A counter's new value and the points a stat change took, off a record
    /// shaped as the engine answers it; a change that was not applied and one
    /// that only raised a stat are neither.
    #[test]
    fn trackers_read_counters_and_lost_stats() {
        let s = surface();
        let (b, e) = (&s.battle, &s.battle.events);
        let (p, a, k, d) = (&e.phase, &e.action, &e.kinds.action, &e.description);
        let obj = |fields: &[(&str, i64)]| {
            let f: Vec<Value> = fields
                .iter()
                .map(|(n, v)| serde_json::json!({ "name": n, "i32": v, "i64": v }))
                .collect();
            serde_json::json!({ "fields": f })
        };
        let one = b.fixed_scale as i64;
        let defence = b.stat_fields[2].as_str();
        let mut w = ResultsWave {
            cmd: Value::Null,
            cmd_parts: HashMap::new(),
            phases: HashMap::new(),
            n_phases: 1,
        };
        let mut got = HashMap::new();
        w.phases.insert("#0".into(), obj(&[(&p.turn, 14), (&p.round, 2)]));
        w.phases.insert(format!("#0/{}", p.actions), obj(&[(crate::dump::SIZE, 4)]));
        let act = |j: usize| format!("#0/{}/#{j}", p.actions);
        for (j, (kind, applied)) in [
            (k.change_hero_counter, 0),
            (k.stats_change, 1),
            (k.stats_change, 0),
            (k.stats_change, 1),
        ]
        .into_iter()
        .enumerate()
        {
            w.phases.insert(act(j), obj(&[(&a.result_type, kind), (&a.effect_applied, applied)]));
            w.phases.insert(
                format!("{}/{}", act(j), a.target),
                obj(&[(&b.hero.id, 5), (&b.hero.owner_id, 7)]),
            );
            let diff = if j == 3 { 50 } else { -397 };
            let diff_path = format!("{}/{}/{}", act(j), a.result, e.payload.stats_difference);
            got.insert(diff_path, obj(&[(defence, diff * one)]));
            let effect = format!("{}/{}/{}", act(j), a.description, d.effect);
            got.insert(effect, obj(&[(&s.static_data.id_field, 4900203)]));
        }
        got.insert(
            format!("{}/{}", act(0), a.result),
            obj(&[(&e.payload.counter_id, 1), (&e.payload.counter_new, 6 * one)]),
        );
        let mut ev = BattleEvent::default();
        read_trackers(&w, &got, &mut ev);
        let c: Vec<_> =
            ev.counters.iter().map(|c| (c.owner_id, c.id, c.counter_id, c.value)).collect();
        assert_eq!(c, [(7, 5, 1, 6.0)]);
        assert_eq!(ev.stat_losses.len(), 1);
        let l = &ev.stat_losses[0];
        assert_eq!((l.effect_id, l.turn, l.round), (4900203, 14, 2));
        assert_eq!(l.points, BTreeMap::from([(defence.to_owned(), 397.0)]));
    }

    /// A record's run-on phases belong to the next row: the poison tick the
    /// engine logged at the start of turn 15 inside turn 14's record is turn
    /// 15's, and turn 14's row keeps only its own.
    #[test]
    fn a_rows_results_are_its_turns_own_plus_what_the_last_record_ran_on_into() {
        let hit = |turn: i64, damage: f64| Hit {
            producer_id: 1,
            producer_owner_id: 0,
            skill_type_id: 0,
            target_id: 2,
            target_owner_id: 0,
            damage,
            hit_type: 0,
            lethal: false,
            tick: turn == 15,
            turn,
        };
        let event = |turn: i64,
                     hits: Vec<Hit>,
                     deaths: Vec<(i64, i64)>,
                     late_deaths: Vec<(i64, i64)>| BattleEvent {
            seq: turn,
            turn,
            round: 1,
            producer_id: 1,
            target_id: 2,
            skill_type_id: 100,
            hits,
            deaths,
            late_deaths,
            ..Default::default()
        };
        let first = event(14, vec![hit(14, 100.0), hit(15, 7.0)], vec![], vec![(1, 9)]);
        let second = event(15, vec![hit(15, 200.0)], vec![(0, 3)], vec![]);
        let own14 = first.own(None);
        assert_eq!(own14.hits.iter().map(|h| h.damage).collect::<Vec<_>>(), [100.0]);
        assert!(own14.deaths.is_empty() && own14.late_deaths.is_empty());
        let own15 = second.own(Some(&first));
        assert_eq!(own15.hits.iter().map(|h| h.damage).collect::<Vec<_>>(), [7.0, 200.0]);
        assert_eq!(own15.deaths, [(1, 9), (0, 3)]);
        // What of it ran before the unit could choose: the run-on part alone.
        let opening = second.opening(&first);
        assert_eq!(opening.hits.iter().map(|h| h.damage).collect::<Vec<_>>(), [7.0]);
        assert_eq!((opening.deaths, opening.skill_type_id), (vec![(1, 9)], 0));
        // The battle's last command keeps the tick that ended it.
        let up = |active_hero_id: i64| {
            Some(Board { turn: 15, active_hero_id, active_hero_owner_id: 0, units: vec![] })
        };
        let last = BattleEvent { next: up(-1), ..first.clone() }.own(None);
        assert_eq!(last.hits.iter().map(|h| h.damage).collect::<Vec<_>>(), [100.0, 7.0]);
        assert_eq!(last.deaths, [(1, 9)]);
        let more = BattleEvent { next: up(1), ..first.clone() }.own(None);
        assert_eq!(more.hits.len(), 1, "someone is up: the next row takes the tick");
        // A record read before phase turns were tracked (every turn 0) reads whole.
        let old = event(14, vec![hit(0, 5.0)], vec![(0, 4)], vec![]);
        assert_eq!(old.own(Some(&first)).hits.len(), 2, "the run-on hit, then its own");
    }
}

#[cfg(test)]
mod retry_tests {
    use super::{retry_or_skip, READ_TRIES};
    use std::collections::BTreeMap;

    /// A record that will not read is asked for again — but not for ever.
    /// Holding the cursor on it keeps the move list honest (every row after
    /// it chains onto the one before); holding it for ever would wedge a
    /// fight that is still being played, which is worse than a wrong row.
    #[test]
    fn a_record_that_will_not_read_is_retried_then_given_up_on() {
        let mut failed = BTreeMap::new();
        for try_n in 1..READ_TRIES {
            assert!(retry_or_skip(&mut failed, 7), "try {try_n} should ask again");
        }
        assert!(!retry_or_skip(&mut failed, 7), "the last try gives up");
        assert!(failed.is_empty(), "giving up forgets the record");

        // Each sequence is counted on its own — one bad record does not
        // spend another's tries.
        let mut failed = BTreeMap::new();
        assert!(retry_or_skip(&mut failed, 1));
        assert!(retry_or_skip(&mut failed, 2));
        assert_eq!(failed.get(&1), Some(&1));
        assert_eq!(failed.get(&2), Some(&1));

        // And a record that reads after a stumble starts fresh next time.
        let mut failed = BTreeMap::new();
        assert!(retry_or_skip(&mut failed, 3));
        failed.remove(&3);
        assert!(retry_or_skip(&mut failed, 3), "a cleared record is asked the full count again");
    }
}
