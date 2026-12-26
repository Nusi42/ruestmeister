//! THE GRIM FOREST for a routine's key leg (SSOT `keyLegs._grimForestComment`,
//! docs/reference/data/foggy-forest.md): the energy, every slot of the map
//! as this rotation has it, and opening one slot — a fight's champion
//! picker, or an empty step, a chest or an altar on the spot.
//!
//! The energy is a model read; the slots are the map's own item contexts,
//! so reading them opens the map.

use gamelink::surface::{surface, KeyLegsForestMap, KeyLegsGrimForest};
use gamelink::{call_returned, probe_int_of, reply, BatchOp, GameLink, LinkResult};
use serde::Serialize;

use std::collections::{BTreeMap, HashMap};
use std::time::{Duration, Instant};

use tokio::time::sleep;

use crate::dungeon::{open_screen, set_dropdown, wait_for};

/// One slot of the map as this rotation has it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForestSlot {
    /// The FoggyForestStageSlot value: its index in foggy-forest-map.json + 1.
    pub slot: i64,
    /// FoggyForestMapElementType.
    pub kind: i64,
    /// FoggyForestSlotState (Hidden 1, Visible 2, Opened 3, Passed 4).
    pub state: i64,
    /// The stage a fight here plays; None where there is nothing to fight.
    pub stage_id: Option<i64>,
    /// The slots this one leads to this rotation (`FoggyForestStageSlot`
    /// values), the rotation's own links included; empty where the game holds
    /// no record for the slot.
    pub links: Vec<i64>,
}

/// What one difficulty holds this rotation.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForestDifficulty {
    /// The committed decks, each its owned champion ids; empty until set.
    pub decks: Vec<Vec<i64>>,
    /// The trait cards held, by card id.
    pub cards: Vec<i64>,
    pub redraws: f64,
    pub charms: f64,
    /// The Grim Crowns held; the final boss wants them all.
    pub crowns: f64,
    /// Per (zone, sub-zone), how due each random kind is.
    pub spawns: Vec<ZoneSpawns>,
    /// The chest quest in progress: [collected, required]; None when done
    /// or not read.
    pub chests: Option<[i64; 2]>,
}

/// One (zone, sub-zone)'s random-spawn counters, by random kind
/// (`keyLegs.grimForest.account._spawnsComment`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZoneSpawns {
    pub zone: String,
    pub sub_zone: Option<String>,
    /// Empty steps opened since the kind last spawned here.
    pub since: BTreeMap<String, i64>,
    /// Steps the kind still waits before it may spawn here again.
    pub cooldown: BTreeMap<String, i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ForestState {
    pub energy: f64,
    /// Difficulty (corpus key) → what it holds.
    pub per: BTreeMap<String, ForestDifficulty>,
    /// The difficulty (corpus key) the slots were read on, None when the map
    /// was not asked for or would not show it.
    pub difficulty: Option<String>,
    /// Every slot; empty when the map was not read.
    pub slots: Vec<ForestSlot>,
    /// The charm points the map's chest reward wants, on the difficulty the
    /// map shows; None when the map was not read.
    pub charm_goal: Option<i64>,
}

fn forest() -> &'static KeyLegsGrimForest {
    &surface().key_legs.grim_forest
}

/// The map's item `n`'s path inside the map root's context.
fn item(m: &KeyLegsForestMap, n: usize) -> String {
    format!("{}/#{n}", m.items)
}

/// Whether a pointer field of a probe reply is set (not null).
fn probe_set(reply: &serde_json::Value, field: &str) -> bool {
    reply.get("context").and_then(|c| crate::dump::field_i64(c, field)).is_some_and(|p| p != 0)
}

/// How many slot contexts the map holds; None when the map is not up.
async fn item_count(link: &GameLink, m: &KeyLegsForestMap) -> Option<usize> {
    let n = link.ui_probe_int(&m.root, &m.count, &m.value).await?;
    usize::try_from(n).ok().filter(|&n| n > 0)
}

/// Probes per hop: a hop waits a frame and dumps every item it names, so
/// one frame never carries the whole map (403 items, two probes each).
const PER_HOP: usize = 40;

/// `ops` in hops of [`PER_HOP`], replies in order; None when a hop fails.
async fn batched(link: &GameLink, ops: &[BatchOp]) -> Option<Vec<serde_json::Value>> {
    let mut out = Vec::with_capacity(ops.len());
    for hop in ops.chunks(PER_HOP) {
        out.extend(link.batch(hop).await.ok()?);
    }
    Some(out)
}

/// Every slot of the open map, in the map's own item order: each item and
/// its state, then the stage of the items that hold one — a probe into a
/// null member stops a batch, so only set ones are asked.
async fn read_slots(link: &GameLink) -> Option<Vec<ForestSlot>> {
    let m = &forest().map;
    let count = item_count(link, m).await?;
    let ops: Vec<BatchOp> = (0..count)
        .flat_map(|n| {
            let at = item(m, n);
            [
                BatchOp::ui_probe_fields(&m.root, &at, &[&m.slot, &m.kind, &m.stage, &m.dynamic]),
                BatchOp::ui_probe_fields(&m.root, &format!("{at}/{}", m.state), &[&m.value]),
            ]
        })
        .collect();
    let replies = batched(link, &ops).await?;
    let mut slots = Vec::with_capacity(count);
    let mut fights = Vec::new();
    let mut linked = Vec::new();
    for (n, r) in replies.chunks(2).enumerate() {
        let it = reply("/ui-invoke", &r[0]).ok()?;
        let state = reply("/ui-invoke", &r[1]).ok()?;
        if probe_set(&it, &m.stage) {
            fights.push(n);
        }
        if probe_set(&it, &m.dynamic) {
            linked.push(n);
        }
        slots.push(ForestSlot {
            slot: probe_int_of(&it, &m.slot)?,
            kind: probe_int_of(&it, &m.kind)?,
            state: probe_int_of(&state, &m.value)?,
            stage_id: None,
            links: Vec::new(),
        });
    }
    // The links are a nicety on top of the fixed board: a failed read leaves
    // them empty and the walk uses the board alone.
    let ops: Vec<BatchOp> = linked
        .iter()
        .map(|&n| {
            BatchOp::ui_probe(&m.root, &format!("{}/{}/{}", item(m, n), m.dynamic, m.connections))
        })
        .collect();
    if let Some(replies) = batched(link, &ops).await {
        for (&n, r) in linked.iter().zip(replies) {
            if let Ok(list) = reply("/ui-invoke", &r) {
                slots[n].links =
                    list.get("context").map(crate::dump::int_values).unwrap_or_default();
            }
        }
    }
    let ops: Vec<BatchOp> = fights
        .iter()
        .map(|&n| BatchOp::ui_probe(&m.root, &format!("{}/{}", item(m, n), m.stage)))
        .collect();
    for (&n, r) in fights.iter().zip(batched(link, &ops).await?) {
        slots[n].stage_id =
            reply("/ui-invoke", &r).ok().and_then(|r| probe_int_of(&r, &m.stage_id));
    }
    Some(slots)
}

/// WRITE (a screen) — puts the open map on `difficulty` and waits until the
/// dropdown reads it and the map's items are back. False when it did not take.
async fn set_difficulty(link: &GameLink, difficulty: &str) -> LinkResult<bool> {
    let m = &forest().map;
    let Some(&want) = m.difficulty_of.get(difficulty) else { return Ok(false) };
    let selected = format!("{}/{}", m.dropdown, m.selected);
    if set_dropdown(link, &m.hud, &selected, &m.read, &m.set, want).await? {
        link.context_call(&m.hud, Some(&m.dropdown), &m.changed, None).await?;
    }
    let now = || async { link.context_read_int(&m.hud, Some(&selected), &m.read).await };
    Ok(wait_for(|| async { now().await == Some(want) && item_count(link, m).await.is_some() })
        .await)
}

/// The int values of a model list (`/appmodel-inspect` answers them as its
/// `items`).
fn list_values(v: &serde_json::Value) -> Vec<i64> {
    v.get("items")
        .and_then(serde_json::Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(serde_json::Value::as_i64)
        .collect()
}

/// How many items the model collection at `path` holds (`/appmodel-inspect`
/// answers it as its `count`); 0 when it will not read.
async fn count_at(link: &GameLink, path: &str) -> u64 {
    link.appmodel_inspect(path)
        .await
        .ok()
        .and_then(|v| v.get("count").and_then(serde_json::Value::as_u64))
        .unwrap_or(0)
}

/// The int keys of the model dictionary at `path` (`/appmodel-inspect`
/// answers them as its `entries`); empty when it will not read.
async fn int_keys_at(link: &GameLink, path: &str) -> Vec<i64> {
    link.appmodel_inspect(path)
        .await
        .ok()
        .and_then(|v| v.get("entries").and_then(serde_json::Value::as_array).cloned())
        .unwrap_or_default()
        .iter()
        .filter_map(|e| e.get("key").and_then(serde_json::Value::as_i64))
        .collect()
}

/// Where `difficulty`'s item sits in the model list at `list`, each item
/// naming its difficulty in member `field`; None when it will not read or
/// holds no such item.
async fn difficulty_at(
    link: &GameLink,
    list: &str,
    field: &str,
    difficulty: &str,
) -> Option<usize> {
    let v = link.appmodel_inspect(list).await.ok()?;
    v.get("items")?
        .as_array()?
        .iter()
        .position(|it| it.get(field).and_then(serde_json::Value::as_str) == Some(difficulty))
}

/// What each difficulty holds: its decks, the trait cards held, its redraw
/// tokens and charms (`keyLegs.grimForest.account`).
async fn read_per(
    link: &GameLink,
    res: &serde_json::Map<String, serde_json::Value>,
) -> BTreeMap<String, ForestDifficulty> {
    let a = &forest().account;
    let num = |m: &HashMap<String, String>, d: &str| {
        m.get(d).and_then(|k| res.get(k)).and_then(serde_json::Value::as_f64).unwrap_or(0.0)
    };
    let mut out = BTreeMap::new();
    let Ok(list) = link.appmodel_inspect(&a.data).await else { return out };
    let items =
        list.get("items").and_then(serde_json::Value::as_array).cloned().unwrap_or_default();
    for (i, it) in items.iter().enumerate() {
        let Some(d) = it.get(&a.difficulty).and_then(serde_json::Value::as_str) else { continue };
        let at = format!("{}.#{i}", a.data);
        let decks_at = format!("{at}.{}", a.decks);
        let mut decks = Vec::new();
        for k in 0..count_at(link, &decks_at).await {
            if let Ok(deck) = link.appmodel_inspect(&format!("{decks_at}.#{k}")).await {
                decks.push(list_values(&deck));
            }
        }
        let cards = int_keys_at(link, &format!("{at}.{}", a.cards)).await;
        out.insert(
            d.to_owned(),
            ForestDifficulty {
                decks,
                cards,
                redraws: num(&a.redraws, d),
                charms: num(&a.charms, d),
                crowns: num(&a.crowns, d),
                spawns: read_spawns(link, &format!("{at}.{}", a.spawns)).await,
                chests: None,
            },
        );
    }
    for (d, chests) in read_chest_quests(link).await {
        if let Some(per) = out.get_mut(&d) {
            per.chests = Some(chests);
        }
    }
    out
}

/// A model dictionary of kind → count, as `/appmodel-inspect` answers its
/// `entries`.
fn counts(v: &serde_json::Value) -> BTreeMap<String, i64> {
    v.get("entries")
        .and_then(serde_json::Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|e| Some((e.get("key")?.as_str()?.to_owned(), e.get("value")?.as_i64()?)))
        .collect()
}

/// Every (zone, sub-zone)'s spawn counters of one difficulty, at `list`.
async fn read_spawns(link: &GameLink, list: &str) -> Vec<ZoneSpawns> {
    let a = &forest().account;
    let count = link
        .appmodel_inspect(list)
        .await
        .ok()
        .and_then(|v| v.get("items").and_then(serde_json::Value::as_array).map(Vec::len))
        .unwrap_or(0);
    let mut out = Vec::with_capacity(count);
    for i in 0..count {
        let at = format!("{list}.#{i}");
        let Ok(it) = link.appmodel_inspect(&at).await else { continue };
        let member = |name: &str| {
            crate::dump::member(&it, name).and_then(serde_json::Value::as_str).map(str::to_owned)
        };
        let Some(zone) = member(&a.spawn_zone) else { continue };
        let dict = |field: &str| {
            let path = format!("{at}.{field}");
            async move { link.appmodel_inspect(&path).await.map(|v| counts(&v)).unwrap_or_default() }
        };
        out.push(ZoneSpawns {
            zone,
            sub_zone: member(&a.spawn_sub_zone),
            since: dict(&a.since).await,
            cooldown: dict(&a.cooldown).await,
        });
    }
    out
}

/// Each difficulty's chest quest in progress: difficulty → [collected,
/// required] (`keyLegs.grimForest._goalsComment`).
async fn read_chest_quests(link: &GameLink) -> Vec<(String, [i64; 2])> {
    let g = &forest().goals;
    let Ok(list) = link.appmodel_inspect(&g.states).await else { return Vec::new() };
    let items =
        list.get("items").and_then(serde_json::Value::as_array).cloned().unwrap_or_default();
    let mut out = Vec::new();
    for (i, it) in items.iter().enumerate() {
        if it.get(&g.state_id).and_then(serde_json::Value::as_str) != Some(g.in_progress.as_str()) {
            continue;
        }
        let at = format!("{}.#{i}.{}", g.states, g.by_forest);
        let Ok(by) = link.appmodel_inspect_quiet(&at).await else { continue };
        let member = |name: &str| crate::dump::member(&by, name);
        let (Some(d), Some(required), Some(collected)) = (
            member(&g.difficulty).and_then(|v| v.as_str().map(str::to_owned)),
            member(&g.required).and_then(serde_json::Value::as_i64),
            member(&g.collected).and_then(serde_json::Value::as_i64),
        ) else {
            continue;
        };
        let kinds = link
            .appmodel_inspect(&format!("{at}.{}", g.slot_types))
            .await
            .ok()
            .and_then(|v| v.get("items").and_then(serde_json::Value::as_array).cloned())
            .unwrap_or_default();
        let chests =
            kinds.iter().any(|k| k.as_str().is_some_and(|k| g.chest_kinds.iter().any(|c| c == k)));
        if chests {
            out.push((d, [collected, required]));
        }
    }
    out
}

/// The Golden Goblin's damage tiers on one difficulty
/// (`keyLegs.grimForest._goblinsComment`).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Goblins {
    /// Zone name → its thresholds, lowest first.
    pub tiers: BTreeMap<String, Vec<i64>>,
    /// Slot name → how many of its zone's tiers the account reached; a slot
    /// asked for that holds no record yet reads 0.
    pub reached: BTreeMap<String, i64>,
}

/// The thresholds of every zone of `difficulty`, by zone name.
async fn goblin_tiers(link: &GameLink, difficulty: &str) -> BTreeMap<String, Vec<i64>> {
    let g = &forest().goblins;
    let mut out = BTreeMap::new();
    let Some(d) = difficulty_at(link, &g.tiers, &g.tier_difficulty, difficulty).await else {
        return out;
    };
    let rewards = format!("{}.#{d}.{}", g.tiers, g.rewards);
    for z in 0..count_at(link, &rewards).await {
        let at = format!("{rewards}.#{z}");
        let Ok(it) = link.appmodel_inspect(&at).await else { continue };
        let Some(zone) = crate::dump::member(&it, &g.zone).and_then(serde_json::Value::as_str)
        else {
            continue;
        };
        let mut tiers = int_keys_at(link, &format!("{at}.{}", g.prizes)).await;
        tiers.sort_unstable();
        out.insert(zone.to_owned(), tiers);
    }
    out
}

/// READ — `difficulty`'s goblin tiers by zone, and how many each of the
/// goblin slots `names` reached. Only goblin slots may be named: any other
/// slot's tier list is null, and a null stops the batch. None when the
/// account's forest will not read.
pub async fn goblins(link: &GameLink, difficulty: &str, names: &[String]) -> Option<Goblins> {
    let a = &forest().account;
    let g = &forest().goblins;
    let d = difficulty_at(link, &a.data, &a.difficulty, difficulty).await?;
    // The /call path is the model's own, without the wrapper root the
    // /appmodel-inspect path starts from.
    let data = a.data.split_once('.').map_or(a.data.as_str(), |(_, rest)| rest);
    let slots = format!("{}.#{d}.{}", a.data, g.slots);
    let keys: Vec<String> = link
        .appmodel_inspect(&slots)
        .await
        .ok()?
        .get("entries")
        .and_then(serde_json::Value::as_array)?
        .iter()
        .filter_map(|e| e.get("key").and_then(serde_json::Value::as_str).map(str::to_owned))
        .collect();
    let asked: Vec<(&String, usize)> =
        names.iter().filter_map(|n| keys.iter().position(|k| k == n).map(|i| (n, i))).collect();
    let ops: Vec<BatchOp> = asked
        .iter()
        .map(|(_, i)| {
            let path =
                format!("{data}.#{d}.{}.{}.#{i}.{}.{}", g.slots, g.entries, g.value, g.reached);
            BatchOp::call(&path, &g.count, None)
        })
        .collect();
    let mut reached: BTreeMap<String, i64> = names.iter().map(|n| (n.clone(), 0)).collect();
    if let Some(replies) = batched(link, &ops).await {
        for ((name, _), r) in asked.iter().zip(replies) {
            if let Some(n) = call_returned(&r).and_then(|v| v.parse::<i64>().ok()) {
                reached.insert((*name).clone(), n);
            }
        }
    }
    Some(Goblins { tiers: goblin_tiers(link, difficulty).await, reached })
}

/// READ — the energy, and with `map` = Some(difficulty) every slot of that
/// difficulty's map (which opens the map and leaves it on that difficulty).
pub async fn read(link: &GameLink, map: Option<&str>) -> Option<ForestState> {
    let f = forest();
    let res = link.inspect_members(&surface().paths.resources_root).await.ok()?;
    let energy = res.get(&f.energy).and_then(serde_json::Value::as_f64).unwrap_or(0.0);
    let per = read_per(link, &res).await;
    let mut out =
        ForestState { energy, per, difficulty: None, slots: Vec::new(), charm_goal: None };
    let Some(difficulty) = map else { return Some(out) };
    if !open_screen(link, &f.map.screen, &f.map.hud).await.unwrap_or(false)
        || !set_difficulty(link, difficulty).await.unwrap_or(false)
    {
        return Some(out);
    }
    if let Some(slots) = read_slots(link).await {
        out.difficulty = Some(difficulty.to_owned());
        out.slots = slots;
        out.charm_goal =
            link.context_read_int(&f.map.hud, Some(&f.goals.charm_goal), &f.map.read).await;
    }
    Some(out)
}

/// What opening a slot came to.
pub enum Opened {
    /// The tap went in: a fight's picker is coming, anything else opened
    /// and its pop-ups closed.
    Ready,
    /// Something is up over the map that the leg leaves alone.
    Blocked(Blocked),
    /// The map would not show the difficulty.
    Difficulty,
    /// No item holds the slot (or the stage).
    NoSlot,
    /// The tap on a fight brought the crowns pop-up instead of its picker:
    /// the final boss, short of its Grim Crowns. The pop-up is closed.
    Locked,
    /// The map did not come up.
    NoScreen,
}

/// How long a slot just opened is given to raise its pop-up: the server
/// answers the open first.
const POPUP_WAIT: Duration = Duration::from_secs(4);
/// How long a pop-up queued behind the one just closed is given to show.
const POPUP_NEXT: Duration = Duration::from_secs(1);
const POPUP_POLL: Duration = Duration::from_millis(300);
/// Presses before a pop-up that will not close is given up on.
const POPUP_PRESSES: usize = 12;

/// What keeps the map from being tapped.
pub enum Blocked {
    /// A pop-up not listed (or one that will not close): its view name.
    Popup(String),
    /// The deck setup is up and not every deck is full.
    Decks,
}

/// Whether the open deck setup `view` has every deck full and may be set.
async fn decks_full(link: &GameLink, view: &str) -> bool {
    let d = &forest().decks;
    let Some(size) = link
        .context_inspect(view, None)
        .await
        .ok()
        .and_then(|dump| crate::dump::field_i32(&dump, &d.deck_size))
        .filter(|&n| n > 0)
    else {
        return false;
    };
    for deck in [&d.deck1, &d.deck2] {
        let Ok(list) = link.context_inspect(view, Some(deck)).await else { return false };
        if crate::dump::int_values(&list).len() != size as usize {
            return false;
        }
    }
    true
}

/// WRITE (a screen) — clears whatever is over the map, each pop-up by its own
/// button (SSOT `keyLegs.grimForest.popups`), and a difficulty's deck setup
/// by confirming the decks the game holds when every one is full (`decks`;
/// never picking a champion). With `wait`, a slot just opened is first given
/// time to raise its own. Some = what was left up.
async fn clear_popups(link: &GameLink, wait: bool) -> LinkResult<Option<Blocked>> {
    let f = forest();
    let d = &f.decks;
    let mut quiet_until = Instant::now() + if wait { POPUP_WAIT } else { Duration::ZERO };
    let mut presses = 0;
    // One of the leg's own pop-ups can outlive the screen it belongs to: a
    // game freeze during a draw reloaded the map with the draw pop-up still
    // up, and its Close no longer did anything (seen live). Such
    // a pop-up gets the game's close-all once before the tap is given up.
    let mut closed_all = false;
    loop {
        // A game message box (an error, say) is not the leg's to answer, and
        // a tap behind it still goes in.
        if let Some(mb) =
            link.views().await?.into_iter().find(|v| v.name == surface().ui.message_box.object_name)
        {
            return Ok(Some(Blocked::Popup(mb.name)));
        }
        let up = link.views().await?.into_iter().find(|v| v.container == f.popup_container);
        let Some(view) = up else {
            if Instant::now() >= quiet_until {
                return Ok(None);
            }
            sleep(POPUP_POLL).await;
            continue;
        };
        if presses >= POPUP_PRESSES {
            let ours = f.popups.iter().any(|p| p.view == view.name);
            if !ours || closed_all {
                return Ok(Some(Blocked::Popup(view.name)));
            }
            log::info!("grim forest: {} would not close, closing every overlay", view.name);
            link.overlay_close_all().await?;
            closed_all = true;
            presses = 0;
            quiet_until = Instant::now() + POPUP_NEXT;
            sleep(POPUP_POLL).await;
            continue;
        }
        let context = view.context.as_deref().unwrap_or_default();
        if context == d.intro_context {
            link.context_call(&view.name, None, &d.open_setup, None).await?;
        } else if context == d.setup_context {
            if !decks_full(link, &view.name).await {
                return Ok(Some(Blocked::Decks));
            }
            link.context_call(&view.name, None, &d.confirm, None).await?;
            // The game asks once more in its own message box, after a fuse
            // warning when a deck holds a champion that can be fused
            // (`decks._editComment`): each box that comes is answered.
            for _ in 0..2 {
                if !wait_for(|| async { crate::message_box::open(link).await.is_some() }).await {
                    break;
                }
                crate::message_box::answer(link, crate::message_box::Answer::Confirm).await?;
            }
            // The setup stays up until the server answers; a second Set
            // pressed into that gap is refused with an error box (seen live),
            // so the next look waits for it to go.
            let gone = || async {
                let views = link.views().await.unwrap_or_default();
                !views.iter().any(|v| v.name == view.name)
            };
            if !wait_for(gone).await {
                return Ok(Some(Blocked::Popup(view.name)));
            }
        } else if let Some(p) = f.popups.iter().find(|p| p.view == view.name) {
            link.context_call(&p.view, None, &p.press, None).await?;
        } else {
            return Ok(Some(Blocked::Popup(view.name)));
        }
        presses += 1;
        quiet_until = Instant::now() + POPUP_NEXT;
        sleep(POPUP_POLL).await;
    }
}

/// Which slot to open: by its slot value, or by the stage a fight plays.
pub enum Target {
    Slot(i64),
    Stage(i64),
}

/// WRITE (a screen; a step spends energy) — taps one slot of `difficulty`'s
/// map, as a player does. A fight opens its champion picker (a rotation's
/// first tap confirms the full decks on the way, and taps again); an empty step,
/// a chest or an altar is opened there and then, and the pop-ups it leaves
/// are closed. Never taps while a pop-up is up: a tap behind one still goes
/// in, unseen.
pub async fn open_slot(link: &GameLink, difficulty: &str, target: Target) -> LinkResult<Opened> {
    let m = &forest().map;
    if !open_screen(link, &m.screen, &m.hud).await? {
        return Ok(Opened::NoScreen);
    }
    if let Some(b) = clear_popups(link, false).await? {
        return Ok(Opened::Blocked(b));
    }
    if !set_difficulty(link, difficulty).await? {
        return Ok(Opened::Difficulty);
    }
    let Some(slots) = read_slots(link).await else { return Ok(Opened::NoSlot) };
    let n = slots.iter().position(|s| match target {
        Target::Slot(v) => s.slot == v,
        Target::Stage(id) => s.stage_id == Some(id),
    });
    let Some(n) = n else { return Ok(Opened::NoSlot) };
    link.ui_invoke_at(&m.root, &item(m, n), &m.open).await?;
    if slots[n].stage_id.is_none() {
        if let Some(b) = clear_popups(link, true).await? {
            return Ok(Opened::Blocked(b));
        }
        return Ok(Opened::Ready);
    }
    // A fight brings its picker — or, at a difficulty's first tap of a
    // rotation, the deck setup first (`decks`). That one is confirmed here;
    // left up, the leg waited for a picker that never came.
    let picker = || async { crate::heroes_selection::open_dialog(link).await.is_some() };
    let popup = || async {
        let views = link.views().await.unwrap_or_default();
        views.iter().any(|v| v.container == forest().popup_container)
    };
    wait_for(|| async { picker().await || popup().await }).await;
    if picker().await || !popup().await {
        return Ok(Opened::Ready);
    }
    // The crowns pop-up in place of a picker: the stage is locked. Tapped
    // again it only comes back (`_crownsComment`).
    let locked = link
        .views()
        .await?
        .iter()
        .any(|v| forest().popups.iter().any(|p| p.locks && p.view == v.name));
    if let Some(b) = clear_popups(link, false).await? {
        return Ok(Opened::Blocked(b));
    }
    if locked {
        return Ok(Opened::Locked);
    }
    // Whether the game goes on to the stage after Set is not seen yet: the
    // tap is made again only when no picker follows.
    if !wait_for(picker).await {
        link.ui_invoke_at(&m.root, &item(m, n), &m.open).await?;
    }
    Ok(Opened::Ready)
}

/// What a draw came to.
pub enum Drawn {
    /// The champions drawn for the fight (game hero ids).
    Heroes(Vec<i64>),
    /// No Grim Forest picker is open.
    NoPicker,
    /// Something came up that the leg leaves alone.
    Blocked(Blocked),
}

/// WRITE (the picker; the first draw is free) — the champions drawn for the
/// fight on the open Grim Forest picker, drawing them first when none are:
/// the picker's own Draw Champions, its pop-up confirmed. A draw stands until
/// the stage is won, so a retry keeps it; a redraw costs a token and is never
/// made here.
pub async fn draw(link: &GameLink) -> LinkResult<Drawn> {
    let f = forest();
    let p = &f.picker;
    let Some(dialog) = crate::heroes_selection::open_dialog(link).await else {
        return Ok(Drawn::NoPicker);
    };
    // Only a Grim Forest picker carries the flag.
    let Ok(had) = link.context_inspect(&dialog, Some(&p.had_drawn)).await else {
        return Ok(Drawn::NoPicker);
    };
    if crate::dump::field_bool(&had, &f.map.value) != Some(true) {
        link.context_call(&dialog, None, &p.draw, None).await?;
        if let Some(b) = clear_popups(link, true).await? {
            return Ok(Drawn::Blocked(b));
        }
    }
    drawn_on(link, &dialog).await
}

/// The champions drawn on the open picker `dialog`.
async fn drawn_on(link: &GameLink, dialog: &str) -> LinkResult<Drawn> {
    let list = link.context_inspect(dialog, Some(&forest().picker.drawn)).await?;
    Ok(Drawn::Heroes(crate::dump::int_values(&list)))
}

/// WRITE (SPENDS ONE REDRAW TOKEN) — draws the open Grim Forest picker's
/// champions again: its redraw pop-up, the pop-up's own redraw, confirmed
/// (`keyLegs.grimForest._redrawComment`).
pub async fn redraw(link: &GameLink) -> LinkResult<Drawn> {
    let p = &forest().picker;
    let Some(dialog) = crate::heroes_selection::open_dialog(link).await else {
        return Ok(Drawn::NoPicker);
    };
    if link.context_inspect(&dialog, Some(&p.had_drawn)).await.is_err() {
        return Ok(Drawn::NoPicker);
    }
    link.context_call(&dialog, None, &p.open_redraw, None).await?;
    let up = || async {
        link.views().await.map(|vs| vs.iter().any(|v| v.name == p.draw_popup)).unwrap_or(false)
    };
    if !wait_for(up).await {
        return Ok(Drawn::Blocked(Blocked::Popup(p.draw_popup.clone())));
    }
    link.context_call(&p.draw_popup, None, &p.redraw, None).await?;
    sleep(POPUP_NEXT).await;
    if let Some(b) = clear_popups(link, true).await? {
        return Ok(Drawn::Blocked(b));
    }
    drawn_on(link, &dialog).await
}

/// The open trait card offer's view, if one is up.
async fn card_view(link: &GameLink) -> LinkResult<Option<String>> {
    let f = forest();
    Ok(link.views().await?.into_iter().find_map(|v| {
        (v.container == f.popup_container && v.context.as_deref() == Some(f.cards.context.as_str()))
            .then_some(v.name)
    }))
}

/// What a look for a squad level-up's trait cards came to.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CardOffer {
    /// No offer up, and no card known to wait.
    None,
    /// Cards wait that no pop-up shows.
    Unshown,
    /// An offer is up whose cards do not read.
    Unread,
    /// The offer up, by card id, in its order.
    Cards(Vec<i64>),
}

/// The offer up as `view`; its cards get a moment to load.
async fn read_offer(link: &GameLink, view: &str) -> CardOffer {
    wait_for(|| async { !offer_on(link, view).await.is_empty() }).await;
    let ids = offer_on(link, view).await;
    if ids.is_empty() {
        log::warn!("grim forest: a trait card offer is up whose cards do not read");
        return CardOffer::Unread;
    }
    CardOffer::Cards(ids)
}

/// The card ids the offer up as `view` holds, in its order; empty when they
/// do not read.
async fn offer_on(link: &GameLink, view: &str) -> Vec<i64> {
    let c = &forest().cards;
    let mut ids = Vec::new();
    // ponytail: the 3 seen live, with room; a bigger offer reads short.
    for n in 0..8 {
        let path = format!("{}/#{n}/{}", c.items, c.card);
        let Ok(card) = link.context_inspect_quiet(view, Some(&path)).await else { break };
        let Some(id) = crate::dump::field_i32(&card, &c.id) else { break };
        ids.push(id);
    }
    ids
}

/// WRITE (a screen) — the trait cards a squad level-up offers, by card id
/// (`keyLegs.grimForest._cardsComment`): the pop-ups over the map are closed
/// first, a level-up's own Close bringing its offer up. With `difficulty`,
/// cards its squad has waiting are waited for, and when no pop-up comes the
/// map is left: that brings the offer up over the screen behind it, where it
/// is answered (`_waitingComment`).
pub async fn offered_cards(link: &GameLink, difficulty: Option<&str>) -> LinkResult<CardOffer> {
    let f = forest();
    let on_map = || async { link.context_inspect_quiet(&f.map.hud, None).await.is_ok() };
    if on_map().await {
        clear_popups(link, false).await?;
        if let Some(view) = card_view(link).await? {
            return Ok(read_offer(link, &view).await);
        }
    }
    let Some(d) = difficulty else { return Ok(CardOffer::None) };
    for look in 1..=CARD_LOOKS {
        if cards_waiting(link, d).await.is_empty() {
            return Ok(CardOffer::None);
        }
        // Never navigate before the pop-up had its time: one that opens
        // while the screen changes is swept away unanswered.
        clear_popups(link, true).await?;
        if let Some(view) = card_view(link).await? {
            return Ok(read_offer(link, &view).await);
        }
        if look == CARD_LOOKS {
            break;
        }
        if on_map().await {
            log::info!("grim forest: {d} has trait cards waiting and no offer up; leaving the map");
            link.context_call(&f.map.hud, None, &f.cards.leave, None).await?;
            if !wait_for(|| async { !on_map().await }).await {
                break;
            }
        } else if !open_screen(link, &f.map.screen, &f.map.hud).await?
            || !set_difficulty(link, d).await?
        {
            break;
        }
    }
    log::warn!("grim forest: {d} has trait cards waiting that no pop-up shows");
    Ok(CardOffer::Unshown)
}

/// How many screens a waiting offer is looked for on, the map and the one
/// behind it in turn, before the leg goes on without it.
const CARD_LOOKS: usize = 3;

/// The card ids `difficulty`'s squad has on offer, shown or not; empty when
/// none waits (or it will not read).
async fn cards_waiting(link: &GameLink, difficulty: &str) -> Vec<i64> {
    let a = &forest().account;
    let Some(d) = difficulty_at(link, &a.data, &a.difficulty, difficulty).await else {
        return Vec::new();
    };
    let path = format!("{}.#{d}.{}", a.data, forest().cards.waiting);
    link.appmodel_inspect(&path).await.map(|v| list_values(&v)).unwrap_or_default()
}

/// WRITE (a screen; a card taken is kept for the rotation) — takes `card`
/// from the open offer: its item picked, the pick read back, then collected.
/// Answers whether it was taken; the next level's offer may follow.
pub async fn take_card(link: &GameLink, card: i64) -> LinkResult<bool> {
    let f = forest();
    let c = &f.cards;
    let Some(view) = card_view(link).await? else { return Ok(false) };
    let Some(n) = offer_on(link, &view).await.iter().position(|&id| id == card) else {
        return Ok(false);
    };
    link.context_call(&view, Some(&format!("{}/#{n}", c.items)), &c.pick, None).await?;
    let picked = wait_for(|| async {
        let dump = link.context_inspect(&view, Some(&c.selected)).await.ok();
        dump.and_then(|d| crate::dump::field_bool(&d, &f.map.value)) == Some(true)
    })
    .await;
    if !picked {
        return Ok(false);
    }
    link.context_call(&view, None, &c.collect, None).await?;
    let gone = wait_for(|| async { matches!(card_view(link).await, Ok(None)) }).await;
    // The next level's cards come with the server's answer, its pop-up 0.7 s
    // after Collect (measured): a look before that finds neither.
    sleep(POPUP_NEXT).await;
    Ok(gone)
}

#[cfg(test)]
mod tests {
    use super::CardOffer;

    /// `CardOffer` in src/api.ts spells these shapes.
    #[test]
    fn a_card_offer_is_sent_as_the_app_reads_it() {
        let sent = |o: CardOffer| serde_json::to_string(&o).unwrap();
        assert_eq!(sent(CardOffer::None), r#""none""#);
        assert_eq!(sent(CardOffer::Unshown), r#""unshown""#);
        assert_eq!(sent(CardOffer::Unread), r#""unread""#);
        assert_eq!(sent(CardOffer::Cards(vec![7, 8])), r#"{"cards":[7,8]}"#);
    }
}
